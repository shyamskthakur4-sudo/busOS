import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import { confirmBooking, releaseSeatLock } from '@/lib/engine';
import { ValidationError } from '@/lib/engine/errors';
import {
  extractBookableSeats,
  fromMinorUnits,
  isWeekendTravelDate,
  toMinorUnits,
} from '@/lib/engine/segment';
import type {
  BoardingPoint,
  CoachGridCell,
  ConfirmBookingResult,
  OperatorSettings,
  UserRole,
} from '@/lib/engine/types';
import {
  d2cConfirmBookingRequestSchema,
  d2cTicketLookupQuerySchema,
  d2cTripSearchQuerySchema,
  uuidSchema,
  type D2cConfirmBookingRequestInput,
  type D2cTicketLookupQueryInput,
  type D2cTripSearchQueryInput,
} from '@/lib/validation';
import {
  BOOKING_SEARCH_SELECT,
  getBookingDetailById,
  hydrateBookingsByRows,
  type BookingDetailRecord,
  type DbBookingSearchRow,
} from './bookings';
import {
  getPublicOperatorBySlug,
  resolveChannelActorUser,
  type PublicOperatorProfile,
} from './operators';
import type { RouteStopRecord } from './routes';

export interface SegmentTripFareSummary {
  currency: string;
  isWeekend: boolean;
  weekendMultiplier: number;
  gstRatePct: number;
  seaterBaseFare: string;
  seaterGstAmount: string;
  seaterTotalFare: string;
  sleeperBaseFare: string;
  sleeperGstAmount: string;
  sleeperTotalFare: string;
  startingBaseFare: string;
  startingTotalFare: string;
}

export interface SegmentTripSearchItem {
  tripId: string;
  routeId: string;
  routeName: string;
  travelDate: string;
  busNumber: string;
  coachLayoutName: string;
  coachBusType: string;
  decks: 1 | 2;
  totalSeats: number;
  availableSeatsCount: number;
  fromStopIndex: number;
  toStopIndex: number;
  fromCity: string;
  toCity: string;
  departureOffsetMins: number;
  arrivalOffsetMins: number;
  durationMins: number;
  boardingPoints: BoardingPoint[];
  droppingPoints: BoardingPoint[];
  stops: RouteStopRecord[];
  fares: SegmentTripFareSummary;
}

export interface D2cPopularCorridor {
  fromCity: string;
  toCity: string;
}

export interface D2cStorefrontCatalog {
  operator: PublicOperatorProfile;
  cities: string[];
  popularCorridors: D2cPopularCorridor[];
  upcomingDates: string[];
}

function normalizePhoneDigits(rawPhone: string): string {
  return rawPhone.replace(/\D/g, '');
}

function phonesMatchForTicketLookup(
  inputDigits: string,
  candidateDigits: string,
): boolean {
  if (!inputDigits || !candidateDigits) return false;
  if (inputDigits === candidateDigits) return true;
  if (inputDigits.length >= 10 && candidateDigits.length >= 10) {
    return inputDigits.slice(-10) === candidateDigits.slice(-10);
  }
  return false;
}

/**
 * Shared real-PostgreSQL segment search used by both D2C Storefront and GDS REST API v1.
 * Evaluates half-open `[fromStopIndex, toStopIndex)` occupancy and operator weekend/GST pricing
 * strictly inside `withTenantTransaction`.
 */
export async function searchSegmentTrips(
  context: {
    operatorId: string;
    query: D2cTripSearchQueryInput;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<SegmentTripSearchItem[]> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }
  const parsed = d2cTripSearchQuerySchema.safeParse(context.query);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid trip search parameters',
      { issues: parsed.error.issues },
    );
  }
  const { from, to, date } = parsed.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
      readOnly: true,
    },
    async (client) => {
      const candidateRes = await client.query<{
        trip_id: string;
        route_id: string;
        route_name: string;
        travel_date: string;
        bus_number: string;
        coach_layout_name: string;
        coach_bus_type: string;
        decks: number;
        total_seats: number;
        grid_json: CoachGridCell[];
        settings_json: OperatorSettings;
        from_stop_index: number;
        to_stop_index: number;
        from_city: string;
        to_city: string;
        departure_offset_mins: number;
        arrival_offset_mins: number;
        boarding_points_json: BoardingPoint[];
        dropping_points_json: BoardingPoint[];
        seater_fare: string;
        sleeper_fare: string;
        weekend_multiplier: string;
      }>(
        `SELECT
          t.id AS trip_id,
          t.route_id,
          r.name AS route_name,
          t.travel_date::text AS travel_date,
          t.bus_number,
          cl.name AS coach_layout_name,
          cl.bus_type AS coach_bus_type,
          cl.decks,
          cl.total_seats,
          cl.grid_json,
          o.settings_json,
          fs.stop_index AS from_stop_index,
          ts.stop_index AS to_stop_index,
          fs.city_name AS from_city,
          ts.city_name AS to_city,
          fs.departure_offset_mins,
          ts.arrival_offset_mins,
          fs.boarding_points_json,
          ts.boarding_points_json AS dropping_points_json,
          fm.seater_fare::text,
          fm.sleeper_fare::text,
          fm.weekend_multiplier::text
         FROM trips t
         INNER JOIN operators o ON o.id = t.operator_id
         INNER JOIN routes r
           ON r.id = t.route_id AND r.operator_id = t.operator_id AND r.is_active = true
         INNER JOIN coach_layouts cl
           ON cl.id = t.coach_layout_id AND cl.operator_id = t.operator_id
         INNER JOIN route_stops fs
           ON fs.route_id = t.route_id
          AND fs.operator_id = t.operator_id
          AND lower(fs.city_name) = lower($3)
         INNER JOIN route_stops ts
           ON ts.route_id = t.route_id
          AND ts.operator_id = t.operator_id
          AND lower(ts.city_name) = lower($4)
          AND fs.stop_index < ts.stop_index
         INNER JOIN fare_matrix fm
           ON fm.route_id = t.route_id
          AND fm.operator_id = t.operator_id
          AND fm.from_stop_index = fs.stop_index
          AND fm.to_stop_index = ts.stop_index
         WHERE t.operator_id = $1
           AND t.travel_date = $2::date
           AND t.status = 'SCHEDULED'
         ORDER BY fs.departure_offset_mins ASC, r.name ASC, t.created_at ASC`,
        [opParsed.data, date, from, to],
      );

      if (candidateRes.rows.length === 0) {
        return [];
      }

      const tripIds = candidateRes.rows.map((r) => r.trip_id);
      const routeIds = Array.from(new Set(candidateRes.rows.map((r) => r.route_id)));

      const stopsRes = await client.query<{
        id: string;
        route_id: string;
        stop_index: number;
        city_name: string;
        boarding_points_json: BoardingPoint[];
        arrival_offset_mins: number;
        departure_offset_mins: number;
      }>(
        `SELECT id, route_id, stop_index, city_name, boarding_points_json,
                arrival_offset_mins, departure_offset_mins
         FROM route_stops
         WHERE operator_id = $1 AND route_id = ANY($2::uuid[])
         ORDER BY route_id ASC, stop_index ASC`,
        [opParsed.data, routeIds],
      );

      const bookedRes = await client.query<{
        trip_id: string;
        from_stop_index: number;
        to_stop_index: number;
        seat_code: string;
      }>(
        `SELECT b.trip_id, b.from_stop_index, b.to_stop_index, bp.seat_code
         FROM bookings b
         INNER JOIN booking_passengers bp
           ON bp.booking_id = b.id AND bp.operator_id = b.operator_id
         WHERE b.operator_id = $1
           AND b.trip_id = ANY($2::uuid[])
           AND b.status IN ('CONFIRMED', 'PARTIAL_CANCEL')
           AND bp.status = 'CONFIRMED'`,
        [opParsed.data, tripIds],
      );

      const locksRes = await client.query<{
        trip_id: string;
        from_stop_index: number;
        to_stop_index: number;
        seat_code: string;
      }>(
        `SELECT trip_id, from_stop_index, to_stop_index, seat_code
         FROM seat_locks
         WHERE operator_id = $1
           AND trip_id = ANY($2::uuid[])
           AND expires_at > NOW()`,
        [opParsed.data, tripIds],
      );

      const stopsByRoute = new Map<string, RouteStopRecord[]>();
      for (const s of stopsRes.rows) {
        const list = stopsByRoute.get(s.route_id) ?? [];
        list.push({
          id: s.id,
          stopIndex: Number(s.stop_index),
          cityName: s.city_name,
          arrivalOffsetMins: Number(s.arrival_offset_mins),
          departureOffsetMins: Number(s.departure_offset_mins),
          boardingPoints: Array.isArray(s.boarding_points_json)
            ? s.boarding_points_json
            : [],
        });
        stopsByRoute.set(s.route_id, list);
      }

      const bookedByTrip = new Map<
        string,
        Array<{ from: number; to: number; seatCode: string }>
      >();
      for (const row of bookedRes.rows) {
        const list = bookedByTrip.get(row.trip_id) ?? [];
        list.push({
          from: Number(row.from_stop_index),
          to: Number(row.to_stop_index),
          seatCode: row.seat_code,
        });
        bookedByTrip.set(row.trip_id, list);
      }

      const locksByTrip = new Map<
        string,
        Array<{ from: number; to: number; seatCode: string }>
      >();
      for (const row of locksRes.rows) {
        const list = locksByTrip.get(row.trip_id) ?? [];
        list.push({
          from: Number(row.from_stop_index),
          to: Number(row.to_stop_index),
          seatCode: row.seat_code,
        });
        locksByTrip.set(row.trip_id, list);
      }

      return candidateRes.rows.map((row) => {
        const fromIdx = Number(row.from_stop_index);
        const toIdx = Number(row.to_stop_index);
        const bookableSeats = extractBookableSeats(
          Array.isArray(row.grid_json) ? row.grid_json : [],
        );

        const occupiedSeats = new Set<string>();
        for (const item of bookedByTrip.get(row.trip_id) ?? []) {
          if (item.from < toIdx && item.to > fromIdx) {
            occupiedSeats.add(item.seatCode);
          }
        }
        for (const item of locksByTrip.get(row.trip_id) ?? []) {
          if (item.from < toIdx && item.to > fromIdx) {
            occupiedSeats.add(item.seatCode);
          }
        }

        let availableCount = 0;
        let hasSeater = false;
        let hasSleeper = false;
        for (const [seatCode, cell] of bookableSeats.entries()) {
          if (cell.type === 'SEATER') hasSeater = true;
          if (cell.type === 'SLEEPER') hasSleeper = true;
          if (!occupiedSeats.has(seatCode)) {
            availableCount += 1;
          }
        }

        const settings = row.settings_json ?? {};
        const weekendDays = settings.weekend_days ?? [0, 6];
        const isWeekend = isWeekendTravelDate(row.travel_date, weekendDays);
        const weekendMultiplier = isWeekend ? Number(row.weekend_multiplier) : 1;
        const gstRatePct = settings.gst_rate_pct ?? 5;
        const currency = settings.currency ?? 'INR';

        const seaterBaseMinor = Math.round(
          toMinorUnits(row.seater_fare) * weekendMultiplier,
        );
        const seaterGstMinor = Math.round((seaterBaseMinor * gstRatePct) / 100);
        const seaterTotalMinor = seaterBaseMinor + seaterGstMinor;

        const sleeperBaseMinor = Math.round(
          toMinorUnits(row.sleeper_fare) * weekendMultiplier,
        );
        const sleeperGstMinor = Math.round((sleeperBaseMinor * gstRatePct) / 100);
        const sleeperTotalMinor = sleeperBaseMinor + sleeperGstMinor;

        const candidateBases: number[] = [];
        const candidateTotals: number[] = [];
        if (hasSeater) {
          candidateBases.push(seaterBaseMinor);
          candidateTotals.push(seaterTotalMinor);
        }
        if (hasSleeper) {
          candidateBases.push(sleeperBaseMinor);
          candidateTotals.push(sleeperTotalMinor);
        }
        const startingBaseMinor =
          candidateBases.length > 0 ? Math.min(...candidateBases) : seaterBaseMinor;
        const startingTotalMinor =
          candidateTotals.length > 0 ? Math.min(...candidateTotals) : seaterTotalMinor;

        const boardingPoints =
          Array.isArray(row.boarding_points_json) && row.boarding_points_json.length > 0
            ? row.boarding_points_json
            : [{ name: `${row.from_city} Main Stand`, offset_mins: Number(row.departure_offset_mins) }];
        const droppingPoints =
          Array.isArray(row.dropping_points_json) && row.dropping_points_json.length > 0
            ? row.dropping_points_json
            : [{ name: `${row.to_city} Main Stand`, offset_mins: Number(row.arrival_offset_mins) }];

        const depMins = Number(row.departure_offset_mins);
        const arrMins = Number(row.arrival_offset_mins);

        return {
          tripId: row.trip_id,
          routeId: row.route_id,
          routeName: row.route_name,
          travelDate: row.travel_date,
          busNumber: row.bus_number,
          coachLayoutName: row.coach_layout_name,
          coachBusType: row.coach_bus_type,
          decks: row.decks === 2 ? 2 : 1,
          totalSeats: bookableSeats.size || Number(row.total_seats),
          availableSeatsCount: availableCount,
          fromStopIndex: fromIdx,
          toStopIndex: toIdx,
          fromCity: row.from_city,
          toCity: row.to_city,
          departureOffsetMins: depMins,
          arrivalOffsetMins: arrMins,
          durationMins: Math.max(0, arrMins - depMins),
          boardingPoints,
          droppingPoints,
          stops: stopsByRoute.get(row.route_id) ?? [],
          fares: {
            currency,
            isWeekend,
            weekendMultiplier,
            gstRatePct,
            seaterBaseFare: fromMinorUnits(seaterBaseMinor),
            seaterGstAmount: fromMinorUnits(seaterGstMinor),
            seaterTotalFare: fromMinorUnits(seaterTotalMinor),
            sleeperBaseFare: fromMinorUnits(sleeperBaseMinor),
            sleeperGstAmount: fromMinorUnits(sleeperGstMinor),
            sleeperTotalFare: fromMinorUnits(sleeperTotalMinor),
            startingBaseFare: fromMinorUnits(startingBaseMinor),
            startingTotalFare: fromMinorUnits(startingTotalMinor),
          },
        };
      });
    },
  );
}

/**
 * Loads public D2C storefront metadata: operator brand, active cities from `route_stops`,
 * valid searchable corridors, and upcoming scheduled dates.
 */
export async function getD2cStorefrontCatalog(
  operatorSlugOrProfile: string | PublicOperatorProfile,
  pool: Pool = getPool(),
): Promise<D2cStorefrontCatalog | null> {
  const operator =
    typeof operatorSlugOrProfile === 'string'
      ? await getPublicOperatorBySlug(operatorSlugOrProfile, pool)
      : operatorSlugOrProfile;
  if (!operator) return null;

  return withTenantTransaction(
    pool,
    { operatorId: operator.id, userRole: 'OPERATOR_ADMIN', readOnly: true },
    async (client) => {
      const catalogRes = await client.query<{
        cities: string[];
        corridors: D2cPopularCorridor[];
        upcoming_dates: string[];
      }>(
        `SELECT
          COALESCE((
            SELECT json_agg(city_name ORDER BY city_name ASC)
            FROM (
              SELECT DISTINCT rs.city_name
              FROM route_stops rs
              INNER JOIN routes r
                ON r.id = rs.route_id AND r.operator_id = rs.operator_id AND r.is_active = true
              WHERE rs.operator_id = $1
            ) c
          ), '[]'::json) AS cities,
          COALESCE((
            SELECT json_agg(
              json_build_object('fromCity', from_city, 'toCity', to_city)
              ORDER BY from_city ASC, to_city ASC
            )
            FROM (
              SELECT DISTINCT fs.city_name AS from_city, ts.city_name AS to_city
              FROM fare_matrix fm
              INNER JOIN routes r
                ON r.id = fm.route_id AND r.operator_id = fm.operator_id AND r.is_active = true
              INNER JOIN route_stops fs
                ON fs.route_id = fm.route_id AND fs.operator_id = fm.operator_id AND fs.stop_index = fm.from_stop_index
              INNER JOIN route_stops ts
                ON ts.route_id = fm.route_id AND ts.operator_id = fm.operator_id AND ts.stop_index = fm.to_stop_index
              WHERE fm.operator_id = $1
                AND fm.from_stop_index < fm.to_stop_index
              LIMIT 24
            ) cor
          ), '[]'::json) AS corridors,
          COALESCE((
            SELECT json_agg(travel_date ORDER BY travel_date ASC)
            FROM (
              SELECT DISTINCT t.travel_date::text AS travel_date
              FROM trips t
              INNER JOIN routes r
                ON r.id = t.route_id AND r.operator_id = t.operator_id AND r.is_active = true
              WHERE t.operator_id = $1
                AND t.status = 'SCHEDULED'
              ORDER BY travel_date ASC
              LIMIT 14
            ) d
          ), '[]'::json) AS upcoming_dates`,
        [operator.id],
      );

      const row = catalogRes.rows[0];
      return {
        operator,
        cities: Array.isArray(row?.cities) ? row.cities : [],
        popularCorridors: Array.isArray(row?.corridors) ? row.corridors : [],
        upcomingDates: Array.isArray(row?.upcoming_dates) ? row.upcoming_dates : [],
      };
    },
  );
}

/**
 * Confirms a public D2C online booking (`channel = 'D2C'`) enforcing lock ownership via `lockIds`.
 */
export async function confirmD2cPublicBooking(
  context: {
    operatorId: string;
    payload: D2cConfirmBookingRequestInput;
  },
  pool: Pool = getPool(),
): Promise<{ confirmation: ConfirmBookingResult; bookingDetail: BookingDetailRecord | null }> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }
  const parsed = d2cConfirmBookingRequestSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid D2C booking payload',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  const actor = await resolveChannelActorUser(
    { operatorId: opParsed.data, channel: 'D2C' },
    pool,
  );

  const confirmation = await confirmBooking(
    {
      operatorId: opParsed.data,
      tripId: data.tripId,
      fromStopIndex: data.fromStopIndex,
      toStopIndex: data.toStopIndex,
      bookedByUserId: actor.id,
      bookedByUserRole: actor.role,
      channel: 'D2C',
      paymentMode: data.paymentMode,
      passengers: data.passengers,
      lockIds: data.lockIds,
      enforceProvidedLockIds: true,
    },
    pool,
  );

  const bookingDetail = await getBookingDetailById(
    {
      operatorId: opParsed.data,
      bookingId: confirmation.booking.id,
      userId: actor.id,
      userRole: actor.role,
    },
    pool,
  );

  return { confirmation, bookingDetail };
}

/**
 * Releases D2C seat locks strictly by their specific lock UUIDs owned by the customer session.
 */
export async function releaseD2cLocksByIds(
  context: {
    operatorId: string;
    lockIds: string[];
  },
  pool: Pool = getPool(),
): Promise<{ releasedCount: number }> {
  const actor = await resolveChannelActorUser(
    { operatorId: context.operatorId, channel: 'D2C' },
    pool,
  );
  return releaseSeatLock(
    {
      operatorId: context.operatorId,
      userId: actor.id,
      userRole: actor.role,
      lockIds: context.lockIds,
    },
    pool,
  );
}

/**
 * Public PNR + Phone ticket lookup strictly scoped to the storefront's operator tenant.
 */
export async function lookupPublicTicket(
  context: {
    operatorId: string;
    query: D2cTicketLookupQueryInput;
  },
  pool: Pool = getPool(),
): Promise<BookingDetailRecord | null> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }
  const parsed = d2cTicketLookupQuerySchema.safeParse(context.query);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'PNR and phone number are required',
      { issues: parsed.error.issues },
    );
  }

  const normalizedPnr = parsed.data.pnr.trim().toUpperCase();
  const inputDigits = normalizePhoneDigits(parsed.data.phone);
  if (inputDigits.length < 5) {
    throw new ValidationError('Enter a valid phone number (minimum 5 digits)');
  }

  return withTenantTransaction(
    pool,
    { operatorId: opParsed.data, userRole: 'OPERATOR_ADMIN', readOnly: true },
    async (client) => {
      const res = await client.query<DbBookingSearchRow>(
        `${BOOKING_SEARCH_SELECT}
         WHERE b.operator_id = $1 AND UPPER(b.pnr) = $2
         LIMIT 1`,
        [opParsed.data, normalizedPnr],
      );
      if (res.rows.length === 0) {
        return null;
      }

      const hydrated = await hydrateBookingsByRows(client, opParsed.data, res.rows);
      const detail = hydrated[0];
      if (!detail) return null;

      const phoneMatched = detail.passengers.some((pax) =>
        phonesMatchForTicketLookup(inputDigits, normalizePhoneDigits(pax.phone)),
      );

      return phoneMatched ? detail : null;
    },
  );
}
