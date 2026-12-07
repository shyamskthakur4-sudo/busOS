import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import {
  FareNotFoundError,
  TripNotFoundError,
  ValidationError,
} from './errors';
import {
  assertValidSegment,
  extractBookableSeats,
  fromMinorUnitsNumber,
  isWeekendTravelDate,
  resolveSeatGenderRestriction,
  toMinorUnits,
  type ActiveSegmentBooking,
} from './segment';
import type {
  CoachGridCell,
  ComputedSeatAvailability,
  OperatorSettings,
  PassengerGender,
  SeatStatus,
  TripAvailabilityResult,
  UserRole,
} from './types';
import { availabilityQuerySchema } from '@/lib/validation';

export interface GetTripAvailabilityInput {
  operatorId: string;
  tripId: string;
  fromStopIndex: number;
  toStopIndex: number;
  userId?: string;
  userRole?: UserRole;
}

interface TripLayoutRow {
  trip_id: string;
  operator_id: string;
  route_id: string;
  travel_date: string;
  settings_json: OperatorSettings;
  grid_json: CoachGridCell[];
}

interface FareRow {
  seater_fare: string;
  sleeper_fare: string;
  weekend_multiplier: string;
}

interface OverlappingPassengerRow {
  booking_id: string;
  from_stop_index: number;
  to_stop_index: number;
  seat_code: string;
  gender: PassengerGender;
}

interface OverlappingLockRow {
  id: string;
  seat_code: string;
  locked_by_user_id: string;
  expires_at: Date | string;
}

/**
 * Computes real-time seat status per segment [fromStopIndex, toStopIndex),
 * applying:
 *  - Multi-station segment overlap (existing.from < req_to AND existing.to > req_from)
 *  - 5-minute TTL seat lock expiry filtering (expired locks are ignored)
 *  - Ladies Seat Adjacency Rule (FEMALE_ONLY) and optional MALE_ONLY restrictions
 *  - Weekend multiplier + operator GST calculation
 */
export async function getTripAvailability(
  input: GetTripAvailabilityInput,
  pool: Pool = getPool(),
): Promise<TripAvailabilityResult> {
  const parsed = availabilityQuerySchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Invalid availability query parameters', {
      issues: parsed.error.issues,
    });
  }

  const { operatorId, tripId, fromStopIndex, toStopIndex, userId, userRole } = parsed.data;

  return withTenantTransaction(
    pool,
    { operatorId, userId, userRole, readOnly: true },
    async (client) => {
      const tripRes = await client.query<TripLayoutRow>(
        `SELECT
          t.id AS trip_id,
          t.operator_id,
          t.route_id,
          t.travel_date::text AS travel_date,
          o.settings_json,
          cl.grid_json
         FROM trips t
         INNER JOIN operators o ON o.id = t.operator_id
         INNER JOIN coach_layouts cl
           ON cl.id = t.coach_layout_id AND cl.operator_id = t.operator_id
         WHERE t.id = $1 AND t.operator_id = $2`,
        [tripId, operatorId],
      );

      const trip = tripRes.rows[0];
      if (!trip) {
        throw new TripNotFoundError(tripId);
      }

      const stopRes = await client.query<{ max_stop_index: number | null }>(
        `SELECT MAX(stop_index)::int AS max_stop_index
         FROM route_stops
         WHERE route_id = $1 AND operator_id = $2`,
        [trip.route_id, operatorId],
      );

      const maxStopIndex = stopRes.rows[0]?.max_stop_index;
      if (maxStopIndex === null || maxStopIndex === undefined) {
        throw new ValidationError(`Route ${trip.route_id} has no stops configured`, {
          routeId: trip.route_id,
        });
      }
      assertValidSegment(fromStopIndex, toStopIndex, maxStopIndex);

      const fareRes = await client.query<FareRow>(
        `SELECT seater_fare::text, sleeper_fare::text, weekend_multiplier::text
         FROM fare_matrix
         WHERE route_id = $1
           AND operator_id = $2
           AND from_stop_index = $3
           AND to_stop_index = $4`,
        [trip.route_id, operatorId, fromStopIndex, toStopIndex],
      );

      const fare = fareRes.rows[0];
      if (!fare) {
        throw new FareNotFoundError(trip.route_id, fromStopIndex, toStopIndex);
      }

      const bookingsRes = await client.query<OverlappingPassengerRow>(
        `SELECT
          b.id AS booking_id,
          b.from_stop_index,
          b.to_stop_index,
          bp.seat_code,
          bp.gender
         FROM bookings b
         INNER JOIN booking_passengers bp
           ON bp.booking_id = b.id AND bp.operator_id = b.operator_id
         WHERE b.trip_id = $1
           AND b.operator_id = $2
           AND b.status IN ('CONFIRMED', 'PARTIAL_CANCEL')
           AND bp.status = 'CONFIRMED'
           AND b.from_stop_index < $4
           AND b.to_stop_index > $3`,
        [tripId, operatorId, fromStopIndex, toStopIndex],
      );

      const locksRes = await client.query<OverlappingLockRow>(
        `SELECT
          id,
          seat_code,
          locked_by_user_id,
          expires_at
         FROM seat_locks
         WHERE trip_id = $1
           AND operator_id = $2
           AND expires_at > NOW()
           AND from_stop_index < $4
           AND to_stop_index > $3
         ORDER BY created_at ASC`,
        [tripId, operatorId, fromStopIndex, toStopIndex],
      );

      const bookingsById = new Map<string, ActiveSegmentBooking>();
      const bookedSeatCodes = new Set<string>();

      for (const row of bookingsRes.rows) {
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

      const activeLocksBySeat = new Map<
        string,
        { lockedByUserId: string; expiresAt: Date }
      >();
      for (const lock of locksRes.rows) {
        if (!activeLocksBySeat.has(lock.seat_code)) {
          activeLocksBySeat.set(lock.seat_code, {
            lockedByUserId: lock.locked_by_user_id,
            expiresAt:
              lock.expires_at instanceof Date ? lock.expires_at : new Date(lock.expires_at),
          });
        }
      }

      const settings = trip.settings_json ?? {};
      const weekendDays = settings.weekend_days ?? [0, 6];
      const isWeekend = isWeekendTravelDate(trip.travel_date, weekendDays);
      const weekendMultiplier = isWeekend ? Number(fare.weekend_multiplier) : 1;
      const gstRatePct = settings.gst_rate_pct ?? 5;
      const enforceMaleAdjacency = settings.enforce_male_adjacency ?? false;

      const seaterBaseMinor = Math.round(
        toMinorUnits(fare.seater_fare) * weekendMultiplier,
      );
      const sleeperBaseMinor = Math.round(
        toMinorUnits(fare.sleeper_fare) * weekendMultiplier,
      );

      const bookableSeats = extractBookableSeats(trip.grid_json);
      const activeBookings = Array.from(bookingsById.values());

      const seats: ComputedSeatAvailability[] = [];
      let availableCount = 0;
      let bookedCount = 0;
      let lockedCount = 0;
      let femaleOnlyCount = 0;
      let maleOnlyCount = 0;

      const sortedCells = Array.from(bookableSeats.values()).sort((a, b) => {
        if (a.deck !== b.deck) return a.deck === 'LOWER' ? -1 : 1;
        if (a.row !== b.row) return a.row - b.row;
        if (a.col !== b.col) return a.col - b.col;
        return a.seat_code.localeCompare(b.seat_code);
      });

      for (const cell of sortedCells) {
        const seatCode = cell.seat_code;
        const baseMinor = cell.type === 'SLEEPER' ? sleeperBaseMinor : seaterBaseMinor;
        const gstMinor = Math.round((baseMinor * gstRatePct) / 100);
        const totalMinor = baseMinor + gstMinor;

        let status: SeatStatus = 'AVAILABLE';
        let lockedByUserId: string | null = null;
        let lockExpiresAt: Date | null = null;
        let restrictionReason: string | null = null;

        if (bookedSeatCodes.has(seatCode)) {
          status = 'BOOKED';
          bookedCount += 1;
        } else if (activeLocksBySeat.has(seatCode)) {
          const lockInfo = activeLocksBySeat.get(seatCode)!;
          status = 'LOCKED';
          lockedByUserId = lockInfo.lockedByUserId;
          lockExpiresAt = lockInfo.expiresAt;
          lockedCount += 1;
        } else {
          const genderEval = resolveSeatGenderRestriction({
            targetSeatCode: seatCode,
            bookableSeats,
            activeBookings,
            reqFrom: fromStopIndex,
            reqTo: toStopIndex,
            enforceMaleAdjacency,
          });
          if (genderEval.restriction === 'FEMALE_ONLY') {
            status = 'FEMALE_ONLY';
            restrictionReason = genderEval.reason;
            femaleOnlyCount += 1;
          } else if (genderEval.restriction === 'MALE_ONLY') {
            status = 'MALE_ONLY';
            restrictionReason = genderEval.reason;
            maleOnlyCount += 1;
          } else {
            status = 'AVAILABLE';
            availableCount += 1;
          }
        }

        seats.push({
          seatCode,
          deck: cell.deck,
          row: cell.row,
          col: cell.col,
          rowSpan: cell.row_span,
          colSpan: cell.col_span,
          type: cell.type,
          isWindow: cell.is_window,
          adjacentSeatCode: cell.adjacent_seat_code,
          status,
          baseFare: fromMinorUnitsNumber(baseMinor),
          gstAmount: fromMinorUnitsNumber(gstMinor),
          totalFare: fromMinorUnitsNumber(totalMinor),
          lockedByUserId,
          lockExpiresAt,
          restrictionReason,
        });
      }

      return {
        tripId: trip.trip_id,
        operatorId: trip.operator_id,
        routeId: trip.route_id,
        travelDate: trip.travel_date,
        fromStopIndex,
        toStopIndex,
        isWeekend,
        weekendMultiplier,
        gstRatePct,
        seats,
        summary: {
          totalBookableSeats: seats.length,
          availableCount,
          bookedCount,
          lockedCount,
          femaleOnlyCount,
          maleOnlyCount,
        },
      };
    },
  );
}
