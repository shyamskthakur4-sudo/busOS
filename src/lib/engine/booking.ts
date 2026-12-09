import type { Pool, PoolClient } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import {
  FareNotFoundError,
  SeatGenderRestrictedError,
  SeatLockConflictError,
  SeatNotFoundError,
  SeatUnavailableError,
  TripNotBookableError,
  TripNotFoundError,
  ValidationError,
} from './errors';
import { applyBookingLedgerPosting } from './ledger';
import { generatePnr } from './pnr';
import {
  assertValidSegment,
  extractBookableSeats,
  fromMinorUnits,
  isWeekendTravelDate,
  resolveSeatGenderRestriction,
  toMinorUnits,
  type ActiveSegmentBooking,
} from './segment';
import type {
  BookingChannel,
  BookingStatus,
  CoachGridCell,
  ConfirmBookingInput,
  ConfirmBookingResult,
  ConfirmedPassengerRecord,
  OperatorSettings,
  PassengerGender,
  PassengerStatus,
  TripStatus,
  UserRole,
} from './types';
import { confirmBookingSchema } from '@/lib/validation';

interface TripConfirmRow {
  id: string;
  operator_id: string;
  route_id: string;
  travel_date: string;
  status: TripStatus;
  settings_json: OperatorSettings;
  grid_json: CoachGridCell[];
}

interface FareRow {
  seater_fare: string;
  sleeper_fare: string;
  weekend_multiplier: string;
}

interface DbSeatLockRow {
  id: string;
  seat_code: string;
  from_stop_index: number;
  to_stop_index: number;
  locked_by_user_id: string;
  expires_at: Date | string;
}

interface OverlappingPassengerRow {
  booking_id: string;
  from_stop_index: number;
  to_stop_index: number;
  seat_code: string;
  gender: PassengerGender;
}

interface DbBookingRow {
  id: string;
  operator_id: string;
  pnr: string;
  trip_id: string;
  from_stop_index: number;
  to_stop_index: number;
  booked_by_user_id: string;
  channel: BookingChannel;
  total_fare: string;
  gst_amount: string;
  status: BookingStatus;
  created_at: Date | string;
}

interface DbBookingPassengerRow {
  id: string;
  seat_code: string;
  name: string;
  age: number;
  gender: PassengerGender;
  phone: string;
  boarding_point: string;
  dropping_point: string;
  status: PassengerStatus;
}

async function insertBookingWithUniquePnr(
  client: PoolClient,
  params: {
    operatorId: string;
    tripId: string;
    fromStopIndex: number;
    toStopIndex: number;
    bookedByUserId: string;
    channel: BookingChannel;
    totalFare: string;
    gstAmount: string;
  },
): Promise<DbBookingRow> {
  const maxAttempts = 5;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const pnr = generatePnr('BOS', 7);
    await client.query('SAVEPOINT pnr_insert_sp');
    try {
      const res = await client.query<DbBookingRow>(
        `INSERT INTO bookings (
          operator_id, pnr, trip_id, from_stop_index, to_stop_index,
          booked_by_user_id, channel, total_fare, gst_amount, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::numeric, $9::numeric, 'CONFIRMED')
        RETURNING id, operator_id, pnr, trip_id, from_stop_index, to_stop_index,
                  booked_by_user_id, channel, total_fare::text, gst_amount::text, status, created_at`,
        [
          params.operatorId,
          pnr,
          params.tripId,
          params.fromStopIndex,
          params.toStopIndex,
          params.bookedByUserId,
          params.channel,
          params.totalFare,
          params.gstAmount,
        ],
      );
      await client.query('RELEASE SAVEPOINT pnr_insert_sp');
      return res.rows[0];
    } catch (err: unknown) {
      await client.query('ROLLBACK TO SAVEPOINT pnr_insert_sp');
      const pgCode = (err as { code?: string; constraint?: string })?.code;
      const constraint = (err as { constraint?: string })?.constraint;
      if (
        pgCode === '23505' &&
        constraint === 'bookings_operator_pnr_uniq' &&
        attempt < maxAttempts
      ) {
        continue;
      }
      throw err;
    }
  }
  throw new Error('Failed to generate unique PNR after retries');
}

/**
 * Confirms a booking transactionally inside PostgreSQL:
 *  1. Locks the `trips` row (`SELECT ... FOR UPDATE`) to serialize concurrent seat mutations.
 *  2. Purges expired locks and verifies active lock ownership / zero segment overlap.
 *  3. Enforces Ladies Seat Adjacency (`FEMALE_ONLY`) and optional `MALE_ONLY` rules.
 *  4. Computes authoritative segment fare (`seater_fare` / `sleeper_fare` * weekend_multiplier + GST).
 *  5. Generates a unique PNR, writes `bookings` + `booking_passengers`, consumes user's locks.
 *  6. Locks `users` (`FOR UPDATE`) and writes immutable double-entry `ledger_entries` inside the same tx.
 */
export async function confirmBooking(
  input: ConfirmBookingInput,
  pool: Pool = getPool(),
): Promise<ConfirmBookingResult> {
  const parsed = confirmBookingSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Invalid confirmBooking payload', {
      issues: parsed.error.issues,
    });
  }
  const data = parsed.data;
  const requestedSeatCodes = data.passengers.map((p) => p.seatCode);

  return withTenantTransaction(
    pool,
    {
      operatorId: data.operatorId,
      userId: data.bookedByUserId,
      userRole: data.bookedByUserRole,
    },
    async (client) => {
      // 1. Pessimistic anchor row lock on trips row (canonical order: trips -> users)
      const tripRes = await client.query<TripConfirmRow>(
        `SELECT
          t.id,
          t.operator_id,
          t.route_id,
          t.travel_date::text AS travel_date,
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

      // 2. Validate stop segment bounds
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

      // 3. Validate requested seat codes against layout
      const bookableSeats = extractBookableSeats(trip.grid_json);
      for (const seatCode of requestedSeatCodes) {
        if (!bookableSeats.has(seatCode)) {
          throw new SeatNotFoundError(seatCode);
        }
      }

      // 4. Fetch authoritative segment fare
      const fareRes = await client.query<FareRow>(
        `SELECT seater_fare::text, sleeper_fare::text, weekend_multiplier::text
         FROM fare_matrix
         WHERE route_id = $1
           AND operator_id = $2
           AND from_stop_index = $3
           AND to_stop_index = $4`,
        [trip.route_id, data.operatorId, data.fromStopIndex, data.toStopIndex],
      );
      const fare = fareRes.rows[0];
      if (!fare) {
        throw new FareNotFoundError(trip.route_id, data.fromStopIndex, data.toStopIndex);
      }

      // 5. Purge expired locks
      await client.query(
        `DELETE FROM seat_locks
         WHERE trip_id = $1
           AND operator_id = $2
           AND expires_at <= NOW()`,
        [data.tripId, data.operatorId],
      );

      // 6. Lock & inspect unexpired overlapping seat locks
      const activeLocksRes = await client.query<DbSeatLockRow>(
        `SELECT id, seat_code, from_stop_index, to_stop_index, locked_by_user_id, expires_at
         FROM seat_locks
         WHERE trip_id = $1
           AND operator_id = $2
           AND expires_at > NOW()
           AND from_stop_index < $4
           AND to_stop_index > $3
         FOR UPDATE`,
        [data.tripId, data.operatorId, data.fromStopIndex, data.toStopIndex],
      );

      if (data.lockIds?.length) {
        const lockMap = new Map(activeLocksRes.rows.map((l) => [l.id, l]));
        for (const lockId of data.lockIds) {
          const lock = lockMap.get(lockId);
          if (!lock || lock.locked_by_user_id !== data.bookedByUserId) {
            throw new SeatLockConflictError('LOCK_ID_INVALID', {
              lockId,
              reason: 'Provided seat lock expired, missing, or owned by another user',
            });
          }
        }
      }

      for (const lock of activeLocksRes.rows) {
        if (
          requestedSeatCodes.includes(lock.seat_code) &&
          lock.locked_by_user_id !== data.bookedByUserId
        ) {
          throw new SeatLockConflictError(lock.seat_code, {
            existingLockId: lock.id,
            lockedByUserId: lock.locked_by_user_id,
            expiresAt: lock.expires_at,
          });
        }
      }

      // 7. Lock & inspect overlapping active bookings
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
        const passengersRes = await client.query<OverlappingPassengerRow>(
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
      const settings = trip.settings_json ?? {};
      const enforceMaleAdjacency = settings.enforce_male_adjacency ?? false;
      const companionSeatSet = new Set(requestedSeatCodes);

      // 8. Validate seat availability + Ladies Seat Adjacency Rule
      for (const passenger of data.passengers) {
        if (bookedSeatCodes.has(passenger.seatCode)) {
          throw new SeatUnavailableError(
            passenger.seatCode,
            'Seat already booked for an overlapping segment',
          );
        }

        const { restriction } = resolveSeatGenderRestriction({
          targetSeatCode: passenger.seatCode,
          bookableSeats,
          activeBookings,
          reqFrom: data.fromStopIndex,
          reqTo: data.toStopIndex,
          enforceMaleAdjacency,
          companionSeatCodesInSameRequest: companionSeatSet,
        });

        if (restriction === 'FEMALE_ONLY' && passenger.gender !== 'FEMALE') {
          throw new SeatGenderRestrictedError(
            passenger.seatCode,
            'FEMALE_ONLY',
            passenger.gender,
          );
        }
        if (restriction === 'MALE_ONLY' && passenger.gender !== 'MALE') {
          throw new SeatGenderRestrictedError(
            passenger.seatCode,
            'MALE_ONLY',
            passenger.gender,
          );
        }
      }

      // 9. Compute authoritative server-side fare & GST
      const weekendDays = settings.weekend_days ?? [0, 6];
      const isWeekend = isWeekendTravelDate(trip.travel_date, weekendDays);
      const weekendMultiplier = isWeekend ? Number(fare.weekend_multiplier) : 1;
      const gstRatePct = settings.gst_rate_pct ?? 5;

      const seaterUnitMinor = Math.round(
        toMinorUnits(fare.seater_fare) * weekendMultiplier,
      );
      const sleeperUnitMinor = Math.round(
        toMinorUnits(fare.sleeper_fare) * weekendMultiplier,
      );

      let baseFareMinor = 0;
      for (const passenger of data.passengers) {
        const cell = bookableSeats.get(passenger.seatCode)!;
        baseFareMinor += cell.type === 'SLEEPER' ? sleeperUnitMinor : seaterUnitMinor;
      }

      const gstMinor = Math.round((baseFareMinor * gstRatePct) / 100);
      const totalFareMinor = baseFareMinor + gstMinor;
      const gstAmountStr = fromMinorUnits(gstMinor);
      const totalFareStr = fromMinorUnits(totalFareMinor);

      // 10. Insert booking with unique PNR + passengers
      const bookingRow = await insertBookingWithUniquePnr(client, {
        operatorId: data.operatorId,
        tripId: data.tripId,
        fromStopIndex: data.fromStopIndex,
        toStopIndex: data.toStopIndex,
        bookedByUserId: data.bookedByUserId,
        channel: data.channel,
        totalFare: totalFareStr,
        gstAmount: gstAmountStr,
      });

      const insertedPassengers: ConfirmedPassengerRecord[] = [];
      for (const passenger of data.passengers) {
        const pRes = await client.query<DbBookingPassengerRow>(
          `INSERT INTO booking_passengers (
            operator_id, booking_id, seat_code, name, age, gender, phone,
            boarding_point, dropping_point, is_boarded, status
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false, 'CONFIRMED')
          RETURNING id, seat_code, name, age, gender, phone, boarding_point, dropping_point, status`,
          [
            data.operatorId,
            bookingRow.id,
            passenger.seatCode,
            passenger.name,
            passenger.age,
            passenger.gender,
            passenger.phone,
            passenger.boardingPoint,
            passenger.droppingPoint,
          ],
        );
        const row = pRes.rows[0];
        insertedPassengers.push({
          id: row.id,
          seatCode: row.seat_code,
          name: row.name,
          age: Number(row.age),
          gender: row.gender,
          phone: row.phone,
          boardingPoint: row.boarding_point,
          droppingPoint: row.dropping_point,
          status: row.status,
        });
      }

      // 11. Consume caller's overlapping locks on these seats
      await client.query(
        `DELETE FROM seat_locks
         WHERE trip_id = $1
           AND operator_id = $2
           AND locked_by_user_id = $3
           AND seat_code = ANY($4::text[])
           AND from_stop_index < $6
           AND to_stop_index > $5`,
        [
          data.tripId,
          data.operatorId,
          data.bookedByUserId,
          requestedSeatCodes,
          data.fromStopIndex,
          data.toStopIndex,
        ],
      );

      // 12. Atomic double-entry ledger debit inside the same transaction
      const ledgerResult = await applyBookingLedgerPosting(client, {
        operatorId: data.operatorId,
        userId: data.bookedByUserId,
        bookingId: bookingRow.id,
        pnr: bookingRow.pnr,
        channel: data.channel,
        paymentMode: data.paymentMode,
        baseFareMinor,
        gstMinor,
        totalFareMinor,
        description: `Booking ${bookingRow.pnr} (${requestedSeatCodes.join(', ')}) [${data.fromStopIndex}->${data.toStopIndex}]`,
      });

      return {
        booking: {
          id: bookingRow.id,
          operatorId: bookingRow.operator_id,
          pnr: bookingRow.pnr,
          tripId: bookingRow.trip_id,
          fromStopIndex: bookingRow.from_stop_index,
          toStopIndex: bookingRow.to_stop_index,
          bookedByUserId: bookingRow.booked_by_user_id,
          channel: bookingRow.channel,
          baseFare: fromMinorUnits(baseFareMinor),
          gstAmount: bookingRow.gst_amount,
          totalFare: bookingRow.total_fare,
          commissionPct: ledgerResult.commissionPct,
          commissionAmount: ledgerResult.commissionAmount,
          netPayable: ledgerResult.netPayable,
          status: bookingRow.status,
          createdAt:
            bookingRow.created_at instanceof Date
              ? bookingRow.created_at
              : new Date(bookingRow.created_at),
        },
        passengers: insertedPassengers,
        ledgerEntries: ledgerResult.entries,
        walletBalanceAfter: ledgerResult.walletBalanceAfter,
      };
    },
  );
}

export async function getBookingByPnr(
  params: {
    operatorId: string;
    pnr: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<{
  booking: DbBookingRow;
  passengers: DbBookingPassengerRow[];
} | null> {
  return withTenantTransaction(
    pool,
    {
      operatorId: params.operatorId,
      userId: params.userId,
      userRole: params.userRole,
      readOnly: true,
    },
    async (client) => {
      const bookingRes = await client.query<DbBookingRow>(
        `SELECT id, operator_id, pnr, trip_id, from_stop_index, to_stop_index,
                booked_by_user_id, channel, total_fare::text, gst_amount::text, status, created_at
         FROM bookings
         WHERE operator_id = $1 AND pnr = $2`,
        [params.operatorId, params.pnr],
      );
      const booking = bookingRes.rows[0];
      if (!booking) return null;

      const passengersRes = await client.query<DbBookingPassengerRow>(
        `SELECT id, seat_code, name, age, gender, phone, boarding_point, dropping_point, status
         FROM booking_passengers
         WHERE operator_id = $1 AND booking_id = $2
         ORDER BY seat_code ASC`,
        [params.operatorId, booking.id],
      );

      return { booking, passengers: passengersRes.rows };
    },
  );
}
