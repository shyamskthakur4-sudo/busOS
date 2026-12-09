import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import { ValidationError } from '@/lib/engine/errors';
import { releaseSeatLock } from '@/lib/engine/locking';
import { fromMinorUnits, toMinorUnits } from '@/lib/engine/segment';
import type {
  BookingChannel,
  BookingStatus,
  PassengerGender,
  PassengerStatus,
  TripStatus,
  UserRole,
} from '@/lib/engine/types';
import {
  searchBookingsQuerySchema,
  uuidSchema,
  type SearchBookingsQueryInput,
} from '@/lib/validation';

export interface BookingPassengerDetail {
  id: string;
  seatCode: string;
  name: string;
  age: number;
  gender: PassengerGender;
  phone: string;
  boardingPoint: string;
  droppingPoint: string;
  isBoarded: boolean;
  status: PassengerStatus;
}

export interface BookingLedgerSummary {
  id: string;
  referenceId: string;
  type: 'DEBIT' | 'CREDIT';
  amount: string;
  balanceAfter: string;
  description: string;
  createdAt: Date;
}

export interface BookingDetailRecord {
  id: string;
  operatorId: string;
  pnr: string;
  tripId: string;
  travelDate: string;
  busNumber: string;
  tripStatus: TripStatus;
  routeId: string;
  routeName: string;
  fromStopIndex: number;
  toStopIndex: number;
  fromCity: string;
  toCity: string;
  bookedByUserId: string;
  bookedByUserName: string;
  channel: BookingChannel;
  totalFare: string;
  gstAmount: string;
  netPaidAmount: string;
  commissionAmount: string;
  refundedAmount: string;
  status: BookingStatus;
  createdAt: Date;
  passengers: BookingPassengerDetail[];
  ledgerEntries: BookingLedgerSummary[];
}

export interface DbBookingSearchRow {
  id: string;
  operator_id: string;
  pnr: string;
  trip_id: string;
  travel_date: string;
  bus_number: string;
  trip_status: TripStatus;
  route_id: string;
  route_name: string;
  from_stop_index: number;
  to_stop_index: number;
  from_city: string | null;
  to_city: string | null;
  booked_by_user_id: string;
  booked_by_user_name: string;
  channel: BookingChannel;
  total_fare: string;
  gst_amount: string;
  status: BookingStatus;
  created_at: Date | string;
}

export async function hydrateBookingsByRows(
  client: import('pg').PoolClient,
  operatorId: string,
  rows: DbBookingSearchRow[],
): Promise<BookingDetailRecord[]> {
  if (rows.length === 0) return [];
  const bookingIds = rows.map((r) => r.id);

  const paxRes = await client.query<{
    id: string;
    booking_id: string;
    seat_code: string;
    name: string;
    age: number;
    gender: PassengerGender;
    phone: string;
    boarding_point: string;
    dropping_point: string;
    is_boarded: boolean;
    status: PassengerStatus;
  }>(
    `SELECT
      id, booking_id, seat_code, name, age, gender, phone,
      boarding_point, dropping_point, is_boarded, status
     FROM booking_passengers
     WHERE operator_id = $1 AND booking_id = ANY($2::uuid[])
     ORDER BY status ASC, seat_code ASC`,
    [operatorId, bookingIds],
  );

  const ledgerRes = await client.query<{
    id: string;
    booking_id: string;
    reference_id: string;
    type: 'DEBIT' | 'CREDIT';
    amount: string;
    balance_after: string;
    description: string;
    created_at: Date | string;
  }>(
    `SELECT
      id, booking_id, reference_id, type, amount::text, balance_after::text,
      description, created_at
     FROM ledger_entries
     WHERE operator_id = $1 AND booking_id = ANY($2::uuid[])
     ORDER BY created_at ASC`,
    [operatorId, bookingIds],
  );

  const paxByBooking = new Map<string, BookingPassengerDetail[]>();
  for (const row of paxRes.rows) {
    const list = paxByBooking.get(row.booking_id) ?? [];
    list.push({
      id: row.id,
      seatCode: row.seat_code,
      name: row.name,
      age: Number(row.age),
      gender: row.gender,
      phone: row.phone,
      boardingPoint: row.boarding_point,
      droppingPoint: row.dropping_point,
      isBoarded: Boolean(row.is_boarded),
      status: row.status,
    });
    paxByBooking.set(row.booking_id, list);
  }

  const ledgerByBooking = new Map<string, BookingLedgerSummary[]>();
  const refundedMinorByBooking = new Map<string, number>();
  const netDebitedMinorByBooking = new Map<string, number>();

  for (const row of ledgerRes.rows) {
    const list = ledgerByBooking.get(row.booking_id) ?? [];
    list.push({
      id: row.id,
      referenceId: row.reference_id,
      type: row.type,
      amount: row.amount,
      balanceAfter: row.balance_after,
      description: row.description,
      createdAt:
        row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
    });
    ledgerByBooking.set(row.booking_id, list);

    if (row.type === 'DEBIT' && row.reference_id.endsWith(':BOOKING')) {
      netDebitedMinorByBooking.set(row.booking_id, toMinorUnits(row.amount));
    }

    if (row.type === 'CREDIT' && row.reference_id.includes(':CANCEL:')) {
      const prev = refundedMinorByBooking.get(row.booking_id) ?? 0;
      refundedMinorByBooking.set(row.booking_id, prev + toMinorUnits(row.amount));
    }
  }

  return rows.map((row) => {
    const grossMinor = toMinorUnits(row.total_fare);
    const netMinor = netDebitedMinorByBooking.get(row.id) ?? grossMinor;
    const commissionMinor =
      row.channel === 'AGENT' ? Math.max(0, grossMinor - netMinor) : 0;

    return {
      id: row.id,
      operatorId: row.operator_id,
      pnr: row.pnr,
      tripId: row.trip_id,
      travelDate: row.travel_date,
      busNumber: row.bus_number,
      tripStatus: row.trip_status,
      routeId: row.route_id,
      routeName: row.route_name,
      fromStopIndex: Number(row.from_stop_index),
      toStopIndex: Number(row.to_stop_index),
      fromCity: row.from_city ?? `Stop ${row.from_stop_index}`,
      toCity: row.to_city ?? `Stop ${row.to_stop_index}`,
      bookedByUserId: row.booked_by_user_id,
      bookedByUserName: row.booked_by_user_name,
      channel: row.channel,
      totalFare: row.total_fare,
      gstAmount: row.gst_amount,
      netPaidAmount: fromMinorUnits(netMinor),
      commissionAmount: fromMinorUnits(commissionMinor),
      refundedAmount: fromMinorUnits(refundedMinorByBooking.get(row.id) ?? 0),
      status: row.status,
      createdAt:
        row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
      passengers: paxByBooking.get(row.id) ?? [],
      ledgerEntries: ledgerByBooking.get(row.id) ?? [],
    };
  });
}

export const BOOKING_SEARCH_SELECT = `
  SELECT
    b.id,
    b.operator_id,
    b.pnr,
    b.trip_id,
    t.travel_date::text AS travel_date,
    t.bus_number,
    t.status AS trip_status,
    t.route_id,
    r.name AS route_name,
    b.from_stop_index,
    b.to_stop_index,
    fs.city_name AS from_city,
    ts.city_name AS to_city,
    b.booked_by_user_id,
    u.full_name AS booked_by_user_name,
    b.channel,
    b.total_fare::text,
    b.gst_amount::text,
    b.status,
    b.created_at
  FROM bookings b
  INNER JOIN trips t ON t.id = b.trip_id AND t.operator_id = b.operator_id
  INNER JOIN routes r ON r.id = t.route_id AND r.operator_id = t.operator_id
  INNER JOIN users u ON u.id = b.booked_by_user_id AND u.operator_id = b.operator_id
  LEFT JOIN route_stops fs
    ON fs.route_id = t.route_id AND fs.operator_id = b.operator_id AND fs.stop_index = b.from_stop_index
  LEFT JOIN route_stops ts
    ON ts.route_id = t.route_id AND ts.operator_id = b.operator_id AND ts.stop_index = b.to_stop_index
`;

export async function searchBookings(
  context: {
    operatorId: string;
    query?: SearchBookingsQueryInput;
    bookedByUserId?: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<BookingDetailRecord[]> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }
  const parsedQuery = searchBookingsQuerySchema.safeParse(context.query ?? {});
  if (!parsedQuery.success) {
    throw new ValidationError(
      parsedQuery.error.issues[0]?.message ?? 'Invalid booking search query',
      { issues: parsedQuery.error.issues },
    );
  }
  const q = parsedQuery.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
      readOnly: true,
    },
    async (client) => {
      const conditions: string[] = ['b.operator_id = $1'];
      const params: unknown[] = [opParsed.data];
      let idx = 2;

      if (q.pnr?.trim()) {
        conditions.push(`b.pnr ILIKE $${idx}`);
        params.push(`%${q.pnr.trim().toUpperCase()}%`);
        idx += 1;
      }

      if (q.phone?.trim()) {
        conditions.push(
          `EXISTS (
            SELECT 1
            FROM booking_passengers bp_filter
            WHERE bp_filter.booking_id = b.id
              AND bp_filter.operator_id = b.operator_id
              AND bp_filter.phone ILIKE $${idx}
          )`,
        );
        params.push(`%${q.phone.trim()}%`);
        idx += 1;
      }

      if (q.travelDate) {
        conditions.push(`t.travel_date = $${idx}::date`);
        params.push(q.travelDate);
        idx += 1;
      }

      if (q.status) {
        conditions.push(`b.status = $${idx}::booking_status`);
        params.push(q.status);
        idx += 1;
      }

      if (q.tripId) {
        conditions.push(`b.trip_id = $${idx}::uuid`);
        params.push(q.tripId);
        idx += 1;
      }

      if (context.bookedByUserId) {
        const userParsed = uuidSchema.safeParse(context.bookedByUserId);
        if (!userParsed.success) {
          throw new ValidationError('Invalid bookedByUserId filter UUID');
        }
        conditions.push(`b.booked_by_user_id = $${idx}::uuid`);
        params.push(userParsed.data);
        idx += 1;
      }

      params.push(q.limit);

      const res = await client.query<DbBookingSearchRow>(
        `${BOOKING_SEARCH_SELECT}
         WHERE ${conditions.join(' AND ')}
         ORDER BY b.created_at DESC
         LIMIT $${idx}`,
        params,
      );

      return hydrateBookingsByRows(client, opParsed.data, res.rows);
    },
  );
}

export async function getBookingDetailById(
  context: {
    operatorId: string;
    bookingId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<BookingDetailRecord | null> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const idParsed = uuidSchema.safeParse(context.bookingId);
  if (!opParsed.success || !idParsed.success) {
    throw new ValidationError('Invalid operatorId or bookingId UUID');
  }

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
      readOnly: true,
    },
    async (client) => {
      const res = await client.query<DbBookingSearchRow>(
        `${BOOKING_SEARCH_SELECT}
         WHERE b.operator_id = $1 AND b.id = $2`,
        [opParsed.data, idParsed.data],
      );
      if (res.rows.length === 0) return null;
      const hydrated = await hydrateBookingsByRows(client, opParsed.data, res.rows);
      return hydrated[0] ?? null;
    },
  );
}

/**
 * Releases ONLY the current clerk's active locks matching the requested lockIds or
 * trip+seatCodes+segment, ensuring an OPERATOR_ADMIN clerk never inadvertently clears
 * another user's lock from the POS screen.
 */
export async function releaseOwnSeatLocks(
  context: {
    operatorId: string;
    tripId: string;
    userId: string;
    userRole?: UserRole;
    lockIds?: string[];
    seatCodes?: string[];
    fromStopIndex?: number;
    toStopIndex?: number;
  },
  pool: Pool = getPool(),
): Promise<{ releasedCount: number }> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const tripParsed = uuidSchema.safeParse(context.tripId);
  const userParsed = uuidSchema.safeParse(context.userId);
  if (!opParsed.success || !tripParsed.success || !userParsed.success) {
    throw new ValidationError('Invalid operatorId, tripId, or userId UUID');
  }

  const ownedLockIds = await withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: userParsed.data,
      userRole: context.userRole ?? 'COUNTER_CLERK',
      readOnly: true,
    },
    async (client) => {
      const conditions: string[] = [
        'operator_id = $1',
        'trip_id = $2',
        'locked_by_user_id = $3',
      ];
      const params: unknown[] = [opParsed.data, tripParsed.data, userParsed.data];
      let idx = 4;

      if (context.lockIds?.length) {
        conditions.push(`id = ANY($${idx}::uuid[])`);
        params.push(context.lockIds);
        idx += 1;
      }

      if (context.seatCodes?.length) {
        conditions.push(`seat_code = ANY($${idx}::text[])`);
        params.push(context.seatCodes);
        idx += 1;
      }

      if (
        context.fromStopIndex !== undefined &&
        context.toStopIndex !== undefined
      ) {
        conditions.push(`from_stop_index < $${idx + 1} AND to_stop_index > $${idx}`);
        params.push(context.fromStopIndex, context.toStopIndex);
        idx += 2;
      }

      const res = await client.query<{ id: string }>(
        `SELECT id FROM seat_locks WHERE ${conditions.join(' AND ')}`,
        params,
      );
      return res.rows.map((r) => r.id);
    },
  );

  if (ownedLockIds.length === 0) {
    return { releasedCount: 0 };
  }

  return releaseSeatLock(
    {
      operatorId: opParsed.data,
      userId: userParsed.data,
      userRole: 'COUNTER_CLERK',
      lockIds: ownedLockIds,
    },
    pool,
  );
}
