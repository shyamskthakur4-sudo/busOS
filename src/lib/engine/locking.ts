import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import {
  SeatGenderRestrictedError,
  SeatLockConflictError,
  SeatNotFoundError,
  SeatUnavailableError,
  TripNotBookableError,
  TripNotFoundError,
  UserNotFoundError,
  ValidationError,
} from './errors';
import {
  assertValidSegment,
  extractBookableSeats,
  resolveSeatGenderRestriction,
  type ActiveSegmentBooking,
} from './segment';
import type {
  AcquireSeatLockInput,
  CoachGridCell,
  OperatorSettings,
  PassengerGender,
  ReleaseSeatLockInput,
  SeatLockRecord,
  TripStatus,
} from './types';
import { acquireSeatLockSchema, releaseSeatLockSchema } from '@/lib/validation';

interface TripLockRow {
  id: string;
  operator_id: string;
  route_id: string;
  status: TripStatus;
  settings_json: OperatorSettings;
  grid_json: CoachGridCell[];
}

interface DbSeatLockRow {
  id: string;
  operator_id: string;
  trip_id: string;
  seat_code: string;
  from_stop_index: number;
  to_stop_index: number;
  locked_by_user_id: string;
  expires_at: Date | string;
  created_at: Date | string;
}

interface OverlappingBookingRow {
  booking_id: string;
  from_stop_index: number;
  to_stop_index: number;
  seat_code: string;
  gender: PassengerGender;
}

function mapSeatLockRow(row: DbSeatLockRow): SeatLockRecord {
  return {
    id: row.id,
    operatorId: row.operator_id,
    tripId: row.trip_id,
    seatCode: row.seat_code,
    fromStopIndex: row.from_stop_index,
    toStopIndex: row.to_stop_index,
    lockedByUserId: row.locked_by_user_id,
    expiresAt: row.expires_at instanceof Date ? row.expires_at : new Date(row.expires_at),
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

/**
 * Acquires 5-minute (default 300s) TTL holds on one or more seats for [fromStopIndex, toStopIndex).
 *
 * Concurrency guarantee:
 * - Executes inside an ACID READ COMMITTED transaction.
 * - Acquires `SELECT ... FROM trips ... FOR UPDATE` FIRST so concurrent transactions
 *   on the same trip serialize deterministically without phantom-insert races.
 * - Automatically purges expired locks (`expires_at <= NOW()`) before conflict evaluation.
 */
export async function acquireSeatLock(
  input: AcquireSeatLockInput,
  pool: Pool = getPool(),
): Promise<SeatLockRecord[]> {
  const parsed = acquireSeatLockSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Invalid acquireSeatLock payload', {
      issues: parsed.error.issues,
    });
  }
  const data = parsed.data;

  return withTenantTransaction(
    pool,
    { operatorId: data.operatorId, userId: data.userId, userRole: data.userRole },
    async (client) => {
      // 1. Pessimistic anchor row lock on trips row (serializes concurrent holds on this trip)
      const tripRes = await client.query<TripLockRow>(
        `SELECT
          t.id,
          t.operator_id,
          t.route_id,
          t.status,
          o.settings_json,
          cl.grid_json
         FROM trips t
         INNER JOIN operators o ON o.id = t.operator_id
         INNER JOIN coach_layouts cl
           ON cl.id = t.coach_layout_id AND cl.operator_id = t.operator_id
         WHERE t.id = $1 AND t.operator_id = $2
         FOR UPDATE OF t`,
        [data.tripId, data.operatorId],
      );

      const trip = tripRes.rows[0];
      if (!trip) {
        throw new TripNotFoundError(data.tripId);
      }
      if (trip.status !== 'SCHEDULED') {
        throw new TripNotBookableError(data.tripId, trip.status);
      }

      // 2. Validate stop indices against route_stops
      const stopRes = await client.query<{ max_stop_index: number | null }>(
        `SELECT MAX(stop_index)::int AS max_stop_index
         FROM route_stops
         WHERE route_id = $1 AND operator_id = $2`,
        [trip.route_id, data.operatorId],
      );
      const maxStopIndex = stopRes.rows[0]?.max_stop_index;
      if (maxStopIndex === null || maxStopIndex === undefined) {
        throw new ValidationError(`Route ${trip.route_id} has no stops configured`);
      }
      assertValidSegment(data.fromStopIndex, data.toStopIndex, maxStopIndex);

      // 3. Validate requested seat codes exist as bookable seats in layout
      const bookableSeats = extractBookableSeats(trip.grid_json);
      for (const seatCode of data.seatCodes) {
        if (!bookableSeats.has(seatCode)) {
          throw new SeatNotFoundError(seatCode);
        }
      }

      // 4. Verify locking user exists and is active
      const userRes = await client.query<{ id: string; is_active: boolean }>(
        `SELECT id, is_active
         FROM users
         WHERE id = $1 AND operator_id = $2`,
        [data.userId, data.operatorId],
      );
      if (!userRes.rows[0] || !userRes.rows[0].is_active) {
        throw new UserNotFoundError(data.userId);
      }

      // 5. Clean up expired seat locks automatically on this trip
      await client.query(
        `DELETE FROM seat_locks
         WHERE trip_id = $1
           AND operator_id = $2
           AND expires_at <= NOW()`,
        [data.tripId, data.operatorId],
      );

      // 6. Lock & inspect any unexpired overlapping locks on requested seats
      const existingLocksRes = await client.query<DbSeatLockRow>(
        `SELECT id, operator_id, trip_id, seat_code, from_stop_index, to_stop_index,
                locked_by_user_id, expires_at, created_at
         FROM seat_locks
         WHERE trip_id = $1
           AND operator_id = $2
           AND seat_code = ANY($3::text[])
           AND expires_at > NOW()
           AND from_stop_index < $5
           AND to_stop_index > $4
         FOR UPDATE`,
        [
          data.tripId,
          data.operatorId,
          data.seatCodes,
          data.fromStopIndex,
          data.toStopIndex,
        ],
      );

      if (existingLocksRes.rows.length > 0) {
        const conflict = existingLocksRes.rows[0];
        throw new SeatLockConflictError(conflict.seat_code, {
          existingLockId: conflict.id,
          lockedByUserId: conflict.locked_by_user_id,
          expiresAt: conflict.expires_at,
        });
      }

      // 7. Lock & inspect overlapping active bookings (and evaluate Ladies Seat Adjacency)
      const activeBookingsRes = await client.query<{ id: string }>(
        `SELECT id
         FROM bookings
         WHERE trip_id = $1
           AND operator_id = $2
           AND status IN ('CONFIRMED', 'PARTIAL_CANCEL')
           AND from_stop_index < $4
           AND to_stop_index > $3
         FOR UPDATE`,
        [data.tripId, data.operatorId, data.fromStopIndex, data.toStopIndex],
      );

      const bookingIds = activeBookingsRes.rows.map((r) => r.id);
      const bookingsById = new Map<string, ActiveSegmentBooking>();
      const bookedSeatCodes = new Set<string>();

      if (bookingIds.length > 0) {
        const passengersRes = await client.query<OverlappingBookingRow>(
          `SELECT
            b.id AS booking_id,
            b.from_stop_index,
            b.to_stop_index,
            bp.seat_code,
            bp.gender
           FROM bookings b
           INNER JOIN booking_passengers bp
             ON bp.booking_id = b.id AND bp.operator_id = b.operator_id
           WHERE b.id = ANY($1::uuid[])
             AND b.operator_id = $2
             AND bp.status = 'CONFIRMED'`,
          [bookingIds, data.operatorId],
        );

        for (const row of passengersRes.rows) {
          bookedSeatCodes.add(row.seat_code);
          let group = bookingsById.get(row.booking_id);
          if (!group) {
            group = {
              bookingId: row.booking_id,
              fromStopIndex: row.from_stop_index,
              toStopIndex: row.to_stop_index,
              passengers: [],
            };
            bookingsById.set(row.booking_id, group);
          }
          (group.passengers as Array<{ seatCode: string; gender: PassengerGender }>).push({
            seatCode: row.seat_code,
            gender: row.gender,
          });
        }
      }

      const activeBookings = Array.from(bookingsById.values());
      const enforceMaleAdjacency = trip.settings_json?.enforce_male_adjacency ?? false;

      for (const seatCode of data.seatCodes) {
        if (bookedSeatCodes.has(seatCode)) {
          throw new SeatUnavailableError(
            seatCode,
            'Seat already has a confirmed booking on an overlapping segment',
          );
        }

        const intendedGender = data.passengerGenders?.[seatCode];
        if (intendedGender) {
          const { restriction } = resolveSeatGenderRestriction({
            targetSeatCode: seatCode,
            bookableSeats,
            activeBookings,
            reqFrom: data.fromStopIndex,
            reqTo: data.toStopIndex,
            enforceMaleAdjacency,
          });

          if (restriction === 'FEMALE_ONLY' && intendedGender !== 'FEMALE') {
            throw new SeatGenderRestrictedError(seatCode, 'FEMALE_ONLY', intendedGender);
          }
          if (restriction === 'MALE_ONLY' && intendedGender !== 'MALE') {
            throw new SeatGenderRestrictedError(seatCode, 'MALE_ONLY', intendedGender);
          }
        }
      }

      // 8. Insert 5-minute TTL holds atomically
      const ttlSeconds =
        data.ttlSeconds ?? trip.settings_json?.default_lock_ttl_seconds ?? 300;
      const insertedLocks: SeatLockRecord[] = [];

      for (const seatCode of data.seatCodes) {
        const insertRes = await client.query<DbSeatLockRow>(
          `INSERT INTO seat_locks (
            operator_id, trip_id, seat_code, from_stop_index, to_stop_index,
            locked_by_user_id, expires_at
          ) VALUES (
            $1, $2, $3, $4, $5, $6, NOW() + make_interval(secs => $7)
          )
          RETURNING id, operator_id, trip_id, seat_code, from_stop_index, to_stop_index,
                    locked_by_user_id, expires_at, created_at`,
          [
            data.operatorId,
            data.tripId,
            seatCode,
            data.fromStopIndex,
            data.toStopIndex,
            data.userId,
            ttlSeconds,
          ],
        );
        insertedLocks.push(mapSeatLockRow(insertRes.rows[0]));
      }

      return insertedLocks;
    },
  );
}

/**
 * Releases active seat locks held by the caller (or any lock on the tenant if OPERATOR_ADMIN/SUPER_ADMIN).
 */
export async function releaseSeatLock(
  input: ReleaseSeatLockInput,
  pool: Pool = getPool(),
): Promise<{ releasedCount: number }> {
  const parsed = releaseSeatLockSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Invalid releaseSeatLock payload', {
      issues: parsed.error.issues,
    });
  }
  const data = parsed.data;
  const isAdmin =
    data.userRole === 'OPERATOR_ADMIN' || data.userRole === 'SUPER_ADMIN';

  return withTenantTransaction(
    pool,
    { operatorId: data.operatorId, userId: data.userId, userRole: data.userRole },
    async (client) => {
      const conditions: string[] = ['operator_id = $1'];
      const params: unknown[] = [data.operatorId];
      let idx = 2;

      if (!isAdmin) {
        conditions.push(`locked_by_user_id = $${idx}`);
        params.push(data.userId);
        idx += 1;
      }

      if (data.lockIds?.length) {
        conditions.push(`id = ANY($${idx}::uuid[])`);
        params.push(data.lockIds);
        idx += 1;
      }

      if (data.tripId) {
        conditions.push(`trip_id = $${idx}`);
        params.push(data.tripId);
        idx += 1;
      }

      if (data.seatCodes?.length) {
        conditions.push(`seat_code = ANY($${idx}::text[])`);
        params.push(data.seatCodes);
        idx += 1;
      }

      const res = await client.query(
        `DELETE FROM seat_locks WHERE ${conditions.join(' AND ')}`,
        params,
      );

      return { releasedCount: res.rowCount ?? 0 };
    },
  );
}

/**
 * Cleans up expired locks (`expires_at <= NOW()`).
 * Scoped by `operatorId` when provided, or runs as SUPER_ADMIN sweep if omitted.
 */
export async function cleanupExpiredLocks(
  params: { operatorId?: string; tripId?: string } = {},
  pool: Pool = getPool(),
): Promise<number> {
  const isTenantScoped = Boolean(params.operatorId);
  return withTenantTransaction(
    pool,
    {
      operatorId: params.operatorId ?? '',
      userRole: isTenantScoped ? 'OPERATOR_ADMIN' : 'SUPER_ADMIN',
    },
    async (client) => {
      const conditions: string[] = ['expires_at <= NOW()'];
      const queryParams: unknown[] = [];
      let idx = 1;

      if (params.operatorId) {
        conditions.push(`operator_id = $${idx}`);
        queryParams.push(params.operatorId);
        idx += 1;
      }
      if (params.tripId) {
        conditions.push(`trip_id = $${idx}`);
        queryParams.push(params.tripId);
        idx += 1;
      }

      const res = await client.query(
        `DELETE FROM seat_locks WHERE ${conditions.join(' AND ')}`,
        queryParams,
      );
      return res.rowCount ?? 0;
    },
  );
}
