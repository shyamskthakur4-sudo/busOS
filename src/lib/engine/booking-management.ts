import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import {
  BookingAlreadyCancelledError,
  BookingNotFoundError,
  SeatAlreadyCancelledError,
  SeatGenderRestrictedError,
  SeatLockConflictError,
  SeatNotFoundError,
  SeatUnavailableError,
  TripNotBookableError,
  TripNotFoundError,
  ValidationError,
} from './errors';
import { applyBookingRefundLedgerPosting } from './ledger';
import {
  extractBookableSeats,
  fromMinorUnits,
  resolveSeatGenderRestriction,
  toMinorUnits,
  type ActiveSegmentBooking,
} from './segment';
import type {
  BookingChannel,
  BookingStatus,
  CancelBookingInput,
  CancelBookingResult,
  CoachGridCell,
  OperatorSettings,
  PassengerGender,
  PassengerStatus,
  ShiftBookingSeatInput,
  ShiftBookingSeatResult,
  TripStatus,
} from './types';
import { cancelBookingSchema, shiftBookingSeatSchema } from '@/lib/validation';

interface TripLookupRow {
  id: string;
  route_id: string;
  status: TripStatus;
  settings_json: OperatorSettings;
  grid_json: CoachGridCell[];
}

interface BookingRow {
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
}

interface PassengerRow {
  id: string;
  seat_code: string;
  name: string;
  gender: PassengerGender;
  status: PassengerStatus;
}

/**
 * Cancels an entire booking (CANCELLED) or a subset of seats (PARTIAL_CANCEL)
 * inside a single ACID PostgreSQL transaction under tenant RLS:
 *  1. Locks parent `trips` row FIRST (canonical lock order) -> `bookings` -> `booking_passengers`.
 *  2. Marks target passenger rows `CANCELLED` (releasing seats & self-healing Ladies adjacency).
 *  3. Computes proportional/exact refund to the paise/cent and locks `users` (`FOR UPDATE`).
 *  4. Writes an immutable `CREDIT` refund entry (plus balanced `DEBIT` payout for direct counter) to `ledger_entries`.
 */
export async function cancelBooking(
  input: CancelBookingInput,
  pool: Pool = getPool(),
): Promise<CancelBookingResult> {
  const parsed = cancelBookingSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Invalid cancelBooking payload', {
      issues: parsed.error.issues,
    });
  }
  const data = parsed.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: data.operatorId,
      userId: data.actorUserId,
      userRole: data.actorUserRole ?? 'COUNTER_CLERK',
    },
    async (client) => {
      const tripLookupRes = await client.query<{ trip_id: string }>(
        `SELECT trip_id
         FROM bookings
         WHERE id = $1 AND operator_id = $2`,
        [data.bookingId, data.operatorId],
      );
      const tripId = tripLookupRes.rows[0]?.trip_id;
      if (!tripId) {
        throw new BookingNotFoundError(data.bookingId);
      }

      // 1. Canonical lock order: trips -> bookings -> booking_passengers -> users
      const tripRes = await client.query<TripLookupRow>(
        `SELECT
          t.id,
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
        [tripId, data.operatorId],
      );
      const trip = tripRes.rows[0];
      if (!trip) {
        throw new TripNotFoundError(tripId);
      }

      const bookingRes = await client.query<BookingRow>(
        `SELECT id, operator_id, pnr, trip_id, from_stop_index, to_stop_index,
                booked_by_user_id, channel, total_fare::text, gst_amount::text, status
         FROM bookings
         WHERE id = $1 AND operator_id = $2
         FOR UPDATE`,
        [data.bookingId, data.operatorId],
      );
      const booking = bookingRes.rows[0];
      if (!booking) {
        throw new BookingNotFoundError(data.bookingId);
      }
      if (booking.status === 'CANCELLED') {
        throw new BookingAlreadyCancelledError(booking.pnr);
      }

      const paxRes = await client.query<PassengerRow>(
        `SELECT id, seat_code, name, gender, status
         FROM booking_passengers
         WHERE booking_id = $1 AND operator_id = $2
         ORDER BY seat_code ASC
         FOR UPDATE`,
        [booking.id, data.operatorId],
      );

      const activePassengers = paxRes.rows.filter((p) => p.status === 'CONFIRMED');
      if (activePassengers.length === 0) {
        throw new BookingAlreadyCancelledError(booking.pnr);
      }

      const activeBySeat = new Map(activePassengers.map((p) => [p.seat_code, p]));
      const allBySeat = new Map(paxRes.rows.map((p) => [p.seat_code, p]));

      let targetPassengers: PassengerRow[];
      if (!data.seatCodes || data.seatCodes.length === 0) {
        targetPassengers = activePassengers;
      } else {
        targetPassengers = [];
        for (const seatCode of data.seatCodes) {
          const active = activeBySeat.get(seatCode);
          if (active) {
            targetPassengers.push(active);
            continue;
          }
          if (allBySeat.has(seatCode)) {
            throw new SeatAlreadyCancelledError(seatCode);
          }
          throw new SeatNotFoundError(seatCode);
        }
      }

      const targetSeatCodes = targetPassengers.map((p) => p.seat_code);
      const targetSeatSet = new Set(targetSeatCodes);
      const remainingActivePassengers = activePassengers.filter(
        (p) => !targetSeatSet.has(p.seat_code),
      );
      const isFullRemainingCancel = remainingActivePassengers.length === 0;

      // 2. Compute exact refund amount based on original net ledger debit, fare weights & prior refunds
      const origDebitRes = await client.query<{ amount: string }>(
        `SELECT amount::text
         FROM ledger_entries
         WHERE operator_id = $1
           AND booking_id = $2
           AND type = 'DEBIT'
           AND reference_id = $3
         LIMIT 1`,
        [data.operatorId, booking.id, `${booking.pnr}:BOOKING`],
      );

      const priorRefundRes = await client.query<{
        refunded_sum: string;
        refund_count: number;
      }>(
        `SELECT
          COALESCE(SUM(amount), 0)::text AS refunded_sum,
          COUNT(*)::int AS refund_count
         FROM ledger_entries
         WHERE operator_id = $1
           AND booking_id = $2
           AND type = 'CREDIT'
           AND reference_id LIKE $3`,
        [data.operatorId, booking.id, `${booking.pnr}:CANCEL:%`],
      );

      const grossFareMinor = toMinorUnits(booking.total_fare);
      const originalPaidMinor = origDebitRes.rows[0]
        ? toMinorUnits(origDebitRes.rows[0].amount)
        : grossFareMinor;
      const alreadyRefundedMinor = toMinorUnits(priorRefundRes.rows[0]?.refunded_sum ?? '0');
      const remainingRefundableMinor = Math.max(0, originalPaidMinor - alreadyRefundedMinor);
      const cancelSequence = Number(priorRefundRes.rows[0]?.refund_count ?? 0) + 1;

      let refundMinor = remainingRefundableMinor;
      let grossSliceMinor = grossFareMinor;

      if (!isFullRemainingCancel && remainingRefundableMinor > 0) {
        const fareRes = await client.query<{
          seater_fare: string;
          sleeper_fare: string;
        }>(
          `SELECT seater_fare::text, sleeper_fare::text
           FROM fare_matrix
           WHERE route_id = $1
             AND operator_id = $2
             AND from_stop_index = $3
             AND to_stop_index = $4`,
          [trip.route_id, data.operatorId, booking.from_stop_index, booking.to_stop_index],
        );

        const bookableSeats = extractBookableSeats(trip.grid_json);
        const seaterMinor = fareRes.rows[0] ? toMinorUnits(fareRes.rows[0].seater_fare) : 100;
        const sleeperMinor = fareRes.rows[0] ? toMinorUnits(fareRes.rows[0].sleeper_fare) : 100;

        const seatWeight = (seatCode: string) => {
          const cell = bookableSeats.get(seatCode);
          const w = cell?.type === 'SLEEPER' ? sleeperMinor : seaterMinor;
          return w > 0 ? w : 100;
        };

        const activeWeightSum = activePassengers.reduce(
          (sum, p) => sum + seatWeight(p.seat_code),
          0,
        );
        const cancelledWeightSum = targetPassengers.reduce(
          (sum, p) => sum + seatWeight(p.seat_code),
          0,
        );

        const proportional =
          activeWeightSum > 0
            ? Math.round((remainingRefundableMinor * cancelledWeightSum) / activeWeightSum)
            : Math.round((remainingRefundableMinor * targetPassengers.length) / activePassengers.length);

        refundMinor = Math.max(1, Math.min(remainingRefundableMinor, proportional));

        // Compute gross share purely for audit description when commission was deducted
        const totalAllSeats = paxRes.rows.length || 1;
        grossSliceMinor = Math.round((grossFareMinor * targetPassengers.length) / totalAllSeats);
      } else if (isFullRemainingCancel && paxRes.rows.length > 0) {
        grossSliceMinor = Math.round(
          (grossFareMinor * targetPassengers.length) / paxRes.rows.length,
        );
      }

      // 3. Release seats by marking target passengers CANCELLED & updating booking status
      await client.query(
        `UPDATE booking_passengers
         SET status = 'CANCELLED'
         WHERE booking_id = $1
           AND operator_id = $2
           AND seat_code = ANY($3::text[])`,
        [booking.id, data.operatorId, targetSeatCodes],
      );

      const nextStatus: BookingStatus = isFullRemainingCancel ? 'CANCELLED' : 'PARTIAL_CANCEL';
      await client.query(
        `UPDATE bookings
         SET status = $1::booking_status
         WHERE id = $2 AND operator_id = $3`,
        [nextStatus, booking.id, data.operatorId],
      );

      // 4. Write atomic CREDIT refund entry (and balanced payout if direct counter receipt)
      const reasonSuffix = data.reason?.trim() ? ` (${data.reason.trim()})` : '';
      const hasCommissionDiff = booking.channel === 'AGENT' && originalPaidMinor < grossFareMinor;
      const commissionReversedMinor = hasCommissionDiff
        ? Math.max(0, grossSliceMinor - refundMinor)
        : 0;
      const commissionAuditSuffix = hasCommissionDiff
        ? ` | Gross Share: ${fromMinorUnits(grossSliceMinor)} | Comm Reversed: -${fromMinorUnits(commissionReversedMinor)} | Net Credit: ${fromMinorUnits(refundMinor)}`
        : '';

      const ledgerResult = await applyBookingRefundLedgerPosting(client, {
        operatorId: data.operatorId,
        userId: booking.booked_by_user_id,
        bookingId: booking.id,
        pnr: booking.pnr,
        cancelSequence,
        refundMinor,
        description: `Refund for ${isFullRemainingCancel ? 'full cancellation' : 'partial cancellation'} of ${targetSeatCodes.join(', ')} on PNR ${booking.pnr}${reasonSuffix}${commissionAuditSuffix}`,
      });

      return {
        booking: {
          id: booking.id,
          operatorId: booking.operator_id,
          pnr: booking.pnr,
          tripId: booking.trip_id,
          fromStopIndex: Number(booking.from_stop_index),
          toStopIndex: Number(booking.to_stop_index),
          bookedByUserId: booking.booked_by_user_id,
          channel: booking.channel,
          totalFare: booking.total_fare,
          gstAmount: booking.gst_amount,
          status: nextStatus,
        },
        cancelledSeatCodes: targetSeatCodes,
        remainingActiveSeatCodes: remainingActivePassengers.map((p) => p.seat_code),
        refundAmount: fromMinorUnits(refundMinor),
        ledgerEntries: ledgerResult.entries,
        walletBalanceAfter: ledgerResult.walletBalanceAfter,
      };
    },
  );
}

/**
 * Atomically shifts a CONFIRMED passenger from `fromSeatCode` to an available `toSeatCode`
 * on the same trip & segment inside a single PostgreSQL transaction under tenant RLS.
 * Re-validates active bookings, unexpired seat locks, and Ladies Seat Adjacency rules.
 */
export async function shiftBookingSeat(
  input: ShiftBookingSeatInput,
  pool: Pool = getPool(),
): Promise<ShiftBookingSeatResult> {
  const parsed = shiftBookingSeatSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Invalid shiftBookingSeat payload', {
      issues: parsed.error.issues,
    });
  }
  const data = parsed.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: data.operatorId,
      userId: data.actorUserId,
      userRole: data.actorUserRole ?? 'COUNTER_CLERK',
    },
    async (client) => {
      const tripLookupRes = await client.query<{ trip_id: string }>(
        `SELECT trip_id
         FROM bookings
         WHERE id = $1 AND operator_id = $2`,
        [data.bookingId, data.operatorId],
      );
      const tripId = tripLookupRes.rows[0]?.trip_id;
      if (!tripId) {
        throw new BookingNotFoundError(data.bookingId);
      }

      // 1. Canonical lock order: trips -> seat_locks -> bookings -> booking_passengers
      const tripRes = await client.query<TripLookupRow>(
        `SELECT
          t.id,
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
        [tripId, data.operatorId],
      );
      const trip = tripRes.rows[0];
      if (!trip) {
        throw new TripNotFoundError(tripId);
      }
      if (trip.status === 'CANCELLED' || trip.status === 'COMPLETED') {
        throw new TripNotBookableError(tripId, trip.status);
      }

      const bookingRes = await client.query<BookingRow>(
        `SELECT id, operator_id, pnr, trip_id, from_stop_index, to_stop_index,
                booked_by_user_id, channel, total_fare::text, gst_amount::text, status
         FROM bookings
         WHERE id = $1 AND operator_id = $2
         FOR UPDATE`,
        [data.bookingId, data.operatorId],
      );
      const booking = bookingRes.rows[0];
      if (!booking) {
        throw new BookingNotFoundError(data.bookingId);
      }
      if (booking.status === 'CANCELLED') {
        throw new BookingAlreadyCancelledError(booking.pnr);
      }

      const bookableSeats = extractBookableSeats(trip.grid_json);
      if (!bookableSeats.has(data.toSeatCode)) {
        throw new SeatNotFoundError(data.toSeatCode);
      }

      const paxRes = await client.query<PassengerRow>(
        `SELECT id, seat_code, name, gender, status
         FROM booking_passengers
         WHERE booking_id = $1 AND operator_id = $2
         FOR UPDATE`,
        [booking.id, data.operatorId],
      );

      const sourcePassenger = paxRes.rows.find(
        (p) => p.seat_code === data.fromSeatCode,
      );
      if (!sourcePassenger) {
        throw new SeatNotFoundError(data.fromSeatCode);
      }
      if (sourcePassenger.status !== 'CONFIRMED') {
        throw new SeatAlreadyCancelledError(data.fromSeatCode);
      }

      const sameBookingTargetConfirmed = paxRes.rows.find(
        (p) => p.seat_code === data.toSeatCode && p.status === 'CONFIRMED',
      );
      if (sameBookingTargetConfirmed) {
        throw new SeatUnavailableError(
          data.toSeatCode,
          'Target seat is already occupied by another passenger in this booking',
        );
      }

      // 2. Purge expired locks and inspect active overlapping locks on target seat
      await client.query(
        `DELETE FROM seat_locks
         WHERE trip_id = $1 AND operator_id = $2 AND expires_at <= NOW()`,
        [booking.trip_id, data.operatorId],
      );

      const locksRes = await client.query<{
        id: string;
        locked_by_user_id: string;
        expires_at: Date | string;
      }>(
        `SELECT id, locked_by_user_id, expires_at
         FROM seat_locks
         WHERE trip_id = $1
           AND operator_id = $2
           AND seat_code = $3
           AND expires_at > NOW()
           AND from_stop_index < $5
           AND to_stop_index > $4
         FOR UPDATE`,
        [
          booking.trip_id,
          data.operatorId,
          data.toSeatCode,
          booking.from_stop_index,
          booking.to_stop_index,
        ],
      );

      for (const lock of locksRes.rows) {
        if (lock.locked_by_user_id !== data.actorUserId) {
          throw new SeatLockConflictError(data.toSeatCode, {
            existingLockId: lock.id,
            lockedByUserId: lock.locked_by_user_id,
            expiresAt: lock.expires_at,
          });
        }
      }

      // 3. Lock & inspect all overlapping active bookings on this segment
      const activeBookingsRes = await client.query<{ id: string }>(
        `SELECT id
         FROM bookings
         WHERE trip_id = $1
           AND operator_id = $2
           AND status IN ('CONFIRMED', 'PARTIAL_CANCEL')
           AND from_stop_index < $4
           AND to_stop_index > $3
         FOR UPDATE`,
        [
          booking.trip_id,
          data.operatorId,
          booking.from_stop_index,
          booking.to_stop_index,
        ],
      );

      const activeBookingIds = activeBookingsRes.rows.map((r) => r.id);
      const externalBookingsById = new Map<string, ActiveSegmentBooking>();

      if (activeBookingIds.length > 0) {
        const overlappingPaxRes = await client.query<{
          booking_id: string;
          from_stop_index: number;
          to_stop_index: number;
          seat_code: string;
          gender: PassengerGender;
        }>(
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
          [activeBookingIds, data.operatorId],
        );

        for (const row of overlappingPaxRes.rows) {
          if (row.booking_id === booking.id) {
            continue;
          }
          if (row.seat_code === data.toSeatCode) {
            throw new SeatUnavailableError(
              data.toSeatCode,
              'Target seat already has a confirmed booking on an overlapping segment',
            );
          }
          let group = externalBookingsById.get(row.booking_id);
          if (!group) {
            group = {
              bookingId: row.booking_id,
              fromStopIndex: Number(row.from_stop_index),
              toStopIndex: Number(row.to_stop_index),
              passengers: [],
            };
            externalBookingsById.set(row.booking_id, group);
          }
          (group.passengers as Array<{ seatCode: string; gender: PassengerGender }>).push({
            seatCode: row.seat_code,
            gender: row.gender,
          });
        }
      }

      // 4. Re-validate Ladies Seat Adjacency & static quotas on target seat
      const enforceMaleAdjacency = trip.settings_json?.enforce_male_adjacency ?? false;
      const companionSeatsAfterShift = new Set(
        paxRes.rows
          .filter((p) => p.status === 'CONFIRMED' && p.id !== sourcePassenger.id)
          .map((p) => p.seat_code),
      );
      companionSeatsAfterShift.add(data.toSeatCode);

      const { restriction } = resolveSeatGenderRestriction({
        targetSeatCode: data.toSeatCode,
        bookableSeats,
        activeBookings: Array.from(externalBookingsById.values()),
        reqFrom: Number(booking.from_stop_index),
        reqTo: Number(booking.to_stop_index),
        enforceMaleAdjacency,
        companionSeatCodesInSameRequest: companionSeatsAfterShift,
      });

      if (restriction === 'FEMALE_ONLY' && sourcePassenger.gender !== 'FEMALE') {
        throw new SeatGenderRestrictedError(
          data.toSeatCode,
          'FEMALE_ONLY',
          sourcePassenger.gender,
        );
      }
      if (restriction === 'MALE_ONLY' && sourcePassenger.gender !== 'MALE') {
        throw new SeatGenderRestrictedError(
          data.toSeatCode,
          'MALE_ONLY',
          sourcePassenger.gender,
        );
      }

      // 5. Preserve UNIQUE (booking_id, seat_code) if target seat previously had a CANCELLED row
      const staleCancelledRow = paxRes.rows.find(
        (p) => p.seat_code === data.toSeatCode && p.status === 'CANCELLED',
      );
      if (staleCancelledRow) {
        await client.query(
          `UPDATE booking_passengers
           SET seat_code = $1
           WHERE id = $2 AND operator_id = $3`,
          [
            `${data.toSeatCode}#VOID-${staleCancelledRow.id.slice(0, 6)}`,
            staleCancelledRow.id,
            data.operatorId,
          ],
        );
      }

      // 6. Move passenger atomically from Seat A to Seat B
      await client.query(
        `UPDATE booking_passengers
         SET seat_code = $1
         WHERE id = $2 AND operator_id = $3`,
        [data.toSeatCode, sourcePassenger.id, data.operatorId],
      );

      // 7. Consume caller's own lock on target seat if present
      if (locksRes.rows.length > 0) {
        const ownLockIds = locksRes.rows.map((l) => l.id);
        await client.query(
          `DELETE FROM seat_locks
           WHERE id = ANY($1::uuid[]) AND operator_id = $2`,
          [ownLockIds, data.operatorId],
        );
      }

      return {
        bookingId: booking.id,
        pnr: booking.pnr,
        tripId: booking.trip_id,
        fromStopIndex: Number(booking.from_stop_index),
        toStopIndex: Number(booking.to_stop_index),
        passengerId: sourcePassenger.id,
        passengerName: sourcePassenger.name,
        fromSeatCode: data.fromSeatCode,
        toSeatCode: data.toSeatCode,
      };
    },
  );
}
