import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import {
  PassengerNotFoundError,
  SeatAlreadyCancelledError,
  TripNotBookableError,
  TripNotFoundError,
  ValidationError,
} from '@/lib/engine/errors';
import type {
  BoardingPoint,
  BookingChannel,
  BookingStatus,
  PassengerGender,
  TripStatus,
  UserRole,
} from '@/lib/engine/types';
import {
  crewBoardingToggleSchema,
  crewTripsQuerySchema,
  uuidSchema,
  type CrewBoardingToggleInput,
  type CrewTripsQueryInput,
} from '@/lib/validation';
import type { RouteStopRecord } from './routes';

export interface CrewTripSummary {
  id: string;
  travelDate: string;
  busNumber: string;
  driverName: string;
  driverPhone: string;
  status: TripStatus;
  routeId: string;
  routeName: string;
  originCity: string;
  destinationCity: string;
  totalSeats: number;
  confirmedPassengersCount: number;
  boardedCount: number;
  pendingCount: number;
}

export interface CrewPassengerManifestItem {
  passengerId: string;
  bookingId: string;
  pnr: string;
  channel: BookingChannel;
  bookingStatus: BookingStatus;
  seatCode: string;
  name: string;
  age: number;
  gender: PassengerGender;
  phone: string;
  fromStopIndex: number;
  fromCityName: string;
  fromDepartureOffsetMins: number;
  toStopIndex: number;
  toCityName: string;
  boardingPoint: string;
  droppingPoint: string;
  isBoarded: boolean;
}

export interface CrewTripManifest {
  trip: CrewTripSummary & {
    coachLayoutName: string;
    coachBusType: string;
    operatorName: string;
  };
  stops: RouteStopRecord[];
  passengers: CrewPassengerManifestItem[];
  summary: {
    confirmedCount: number;
    boardedCount: number;
    notBoardedCount: number;
  };
}

export interface ToggleBoardingResult {
  passengerId: string;
  bookingId: string;
  tripId: string;
  seatCode: string;
  passengerName: string;
  isBoarded: boolean;
  summary: {
    confirmedCount: number;
    boardedCount: number;
    notBoardedCount: number;
  };
}

interface DbCrewTripRow {
  id: string;
  travel_date: string;
  bus_number: string;
  driver_name: string;
  driver_phone: string;
  status: TripStatus;
  route_id: string;
  route_name: string;
  origin_city: string | null;
  destination_city: string | null;
  total_seats: number;
  confirmed_passengers_count: number;
  boarded_count: number;
}

function mapCrewTripRow(row: DbCrewTripRow): CrewTripSummary {
  const confirmed = Number(row.confirmed_passengers_count ?? 0);
  const boarded = Number(row.boarded_count ?? 0);
  return {
    id: row.id,
    travelDate: row.travel_date,
    busNumber: row.bus_number,
    driverName: row.driver_name,
    driverPhone: row.driver_phone,
    status: row.status,
    routeId: row.route_id,
    routeName: row.route_name,
    originCity: row.origin_city ?? 'Origin',
    destinationCity: row.destination_city ?? 'Destination',
    totalSeats: Number(row.total_seats ?? 0),
    confirmedPassengersCount: confirmed,
    boardedCount: boarded,
    pendingCount: Math.max(0, confirmed - boarded),
  };
}

export function getTodayIsoInTimezone(timezone = 'Asia/Kolkata'): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

export async function listCrewTrips(
  context: {
    operatorId: string;
    query?: CrewTripsQueryInput;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<{ todayDate: string; trips: CrewTripSummary[] }> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }
  const parsedQuery = crewTripsQuerySchema.safeParse(context.query ?? {});
  if (!parsedQuery.success) {
    throw new ValidationError(
      parsedQuery.error.issues[0]?.message ?? 'Invalid crew trips query',
      { issues: parsedQuery.error.issues },
    );
  }
  const q = parsedQuery.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'CREW',
      readOnly: true,
    },
    async (client) => {
      const tzRes = await client.query<{ tz: string }>(
        `SELECT COALESCE(NULLIF(settings_json->>'timezone', ''), 'Asia/Kolkata') AS tz
         FROM operators
         WHERE id = $1`,
        [opParsed.data],
      );
      const todayDate = getTodayIsoInTimezone(tzRes.rows[0]?.tz ?? 'Asia/Kolkata');

      const conditions = [
        't.operator_id = $1',
        "t.status IN ('SCHEDULED', 'DEPARTED')",
      ];
      const params: unknown[] = [opParsed.data];
      let idx = 2;

      if (!q.includeAllDates) {
        const targetDate = q.travelDate ?? todayDate;
        conditions.push(`t.travel_date = $${idx}::date`);
        params.push(targetDate);
        idx += 1;
      }

      const res = await client.query<DbCrewTripRow>(
        `SELECT
          t.id,
          t.travel_date::text AS travel_date,
          t.bus_number,
          t.driver_name,
          t.driver_phone,
          t.status,
          t.route_id,
          r.name AS route_name,
          rs_agg.origin_city,
          rs_agg.destination_city,
          cl.total_seats,
          COALESCE(pax.confirmed_passengers_count, 0)::int AS confirmed_passengers_count,
          COALESCE(pax.boarded_count, 0)::int AS boarded_count
         FROM trips t
         INNER JOIN routes r
           ON r.id = t.route_id AND r.operator_id = t.operator_id
         INNER JOIN coach_layouts cl
           ON cl.id = t.coach_layout_id AND cl.operator_id = t.operator_id
         LEFT JOIN LATERAL (
           SELECT
             (ARRAY_AGG(rs.city_name ORDER BY rs.stop_index ASC))[1] AS origin_city,
             (ARRAY_AGG(rs.city_name ORDER BY rs.stop_index DESC))[1] AS destination_city
           FROM route_stops rs
           WHERE rs.route_id = t.route_id AND rs.operator_id = t.operator_id
         ) rs_agg ON true
         LEFT JOIN LATERAL (
           SELECT
             COUNT(bp.id)::int AS confirmed_passengers_count,
             COUNT(bp.id) FILTER (WHERE bp.is_boarded = true)::int AS boarded_count
           FROM bookings b
           INNER JOIN booking_passengers bp
             ON bp.booking_id = b.id AND bp.operator_id = b.operator_id
           WHERE b.trip_id = t.id
             AND b.operator_id = t.operator_id
             AND b.status IN ('CONFIRMED', 'PARTIAL_CANCEL')
             AND bp.status = 'CONFIRMED'
         ) pax ON true
         WHERE ${conditions.join(' AND ')}
         ORDER BY t.travel_date ASC, t.status DESC, t.created_at ASC
         LIMIT 100`,
        params,
      );

      return {
        todayDate,
        trips: res.rows.map(mapCrewTripRow),
      };
    },
  );
}

export async function getCrewTripManifest(
  context: {
    operatorId: string;
    tripId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<CrewTripManifest | null> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const tripParsed = uuidSchema.safeParse(context.tripId);
  if (!opParsed.success || !tripParsed.success) {
    throw new ValidationError('Invalid operatorId or tripId UUID');
  }

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'CREW',
      readOnly: true,
    },
    async (client) => {
      const tripRes = await client.query<{
        id: string;
        travel_date: string;
        bus_number: string;
        driver_name: string;
        driver_phone: string;
        status: TripStatus;
        route_id: string;
        route_name: string;
        coach_layout_name: string;
        coach_bus_type: string;
        total_seats: number;
        operator_name: string;
      }>(
        `SELECT
          t.id,
          t.travel_date::text AS travel_date,
          t.bus_number,
          t.driver_name,
          t.driver_phone,
          t.status,
          t.route_id,
          r.name AS route_name,
          cl.name AS coach_layout_name,
          cl.bus_type AS coach_bus_type,
          cl.total_seats,
          o.name AS operator_name
         FROM trips t
         INNER JOIN operators o ON o.id = t.operator_id
         INNER JOIN routes r ON r.id = t.route_id AND r.operator_id = t.operator_id
         INNER JOIN coach_layouts cl ON cl.id = t.coach_layout_id AND cl.operator_id = t.operator_id
         WHERE t.id = $1 AND t.operator_id = $2`,
        [tripParsed.data, opParsed.data],
      );

      const tripRow = tripRes.rows[0];
      if (!tripRow) return null;

      const stopsRes = await client.query<{
        id: string;
        stop_index: number;
        city_name: string;
        boarding_points_json: BoardingPoint[];
        arrival_offset_mins: number;
        departure_offset_mins: number;
      }>(
        `SELECT id, stop_index, city_name, boarding_points_json, arrival_offset_mins, departure_offset_mins
         FROM route_stops
         WHERE route_id = $1 AND operator_id = $2
         ORDER BY stop_index ASC`,
        [tripRow.route_id, opParsed.data],
      );

      const stops: RouteStopRecord[] = stopsRes.rows.map((s) => ({
        id: s.id,
        stopIndex: Number(s.stop_index),
        cityName: s.city_name,
        arrivalOffsetMins: Number(s.arrival_offset_mins),
        departureOffsetMins: Number(s.departure_offset_mins),
        boardingPoints: Array.isArray(s.boarding_points_json)
          ? s.boarding_points_json
          : [],
      }));

      const stopByIndex = new Map(stops.map((s) => [s.stopIndex, s]));

      const paxRes = await client.query<{
        passenger_id: string;
        booking_id: string;
        pnr: string;
        channel: BookingChannel;
        booking_status: BookingStatus;
        seat_code: string;
        name: string;
        age: number;
        gender: PassengerGender;
        phone: string;
        from_stop_index: number;
        to_stop_index: number;
        boarding_point: string;
        dropping_point: string;
        is_boarded: boolean;
      }>(
        `SELECT
          bp.id AS passenger_id,
          b.id AS booking_id,
          b.pnr,
          b.channel,
          b.status AS booking_status,
          bp.seat_code,
          bp.name,
          bp.age,
          bp.gender,
          bp.phone,
          b.from_stop_index,
          b.to_stop_index,
          bp.boarding_point,
          bp.dropping_point,
          bp.is_boarded
         FROM bookings b
         INNER JOIN booking_passengers bp
           ON bp.booking_id = b.id AND bp.operator_id = b.operator_id
         WHERE b.trip_id = $1
           AND b.operator_id = $2
           AND b.status IN ('CONFIRMED', 'PARTIAL_CANCEL')
           AND bp.status = 'CONFIRMED'
         ORDER BY b.from_stop_index ASC, bp.boarding_point ASC, bp.seat_code ASC`,
        [tripParsed.data, opParsed.data],
      );

      const passengers: CrewPassengerManifestItem[] = paxRes.rows.map((row) => {
        const fromIdx = Number(row.from_stop_index);
        const toIdx = Number(row.to_stop_index);
        const fromStop = stopByIndex.get(fromIdx);
        const toStop = stopByIndex.get(toIdx);

        return {
          passengerId: row.passenger_id,
          bookingId: row.booking_id,
          pnr: row.pnr,
          channel: row.channel,
          bookingStatus: row.booking_status,
          seatCode: row.seat_code,
          name: row.name,
          age: Number(row.age),
          gender: row.gender,
          phone: row.phone,
          fromStopIndex: fromIdx,
          fromCityName: fromStop?.cityName ?? `Stop ${fromIdx}`,
          fromDepartureOffsetMins: fromStop?.departureOffsetMins ?? 0,
          toStopIndex: toIdx,
          toCityName: toStop?.cityName ?? `Stop ${toIdx}`,
          boardingPoint: row.boarding_point,
          droppingPoint: row.dropping_point,
          isBoarded: Boolean(row.is_boarded),
        };
      });

      const confirmedCount = passengers.length;
      const boardedCount = passengers.filter((p) => p.isBoarded).length;
      const notBoardedCount = confirmedCount - boardedCount;

      return {
        trip: {
          id: tripRow.id,
          travelDate: tripRow.travel_date,
          busNumber: tripRow.bus_number,
          driverName: tripRow.driver_name,
          driverPhone: tripRow.driver_phone,
          status: tripRow.status,
          routeId: tripRow.route_id,
          routeName: tripRow.route_name,
          originCity: stops[0]?.cityName ?? 'Origin',
          destinationCity: stops[stops.length - 1]?.cityName ?? 'Destination',
          coachLayoutName: tripRow.coach_layout_name,
          coachBusType: tripRow.coach_bus_type,
          totalSeats: Number(tripRow.total_seats),
          operatorName: tripRow.operator_name,
          confirmedPassengersCount: confirmedCount,
          boardedCount,
          pendingCount: notBoardedCount,
        },
        stops,
        passengers,
        summary: {
          confirmedCount,
          boardedCount,
          notBoardedCount,
        },
      };
    },
  );
}

export async function togglePassengerBoarding(
  context: {
    operatorId: string;
    tripId: string;
    userId?: string;
    userRole?: UserRole;
    payload: CrewBoardingToggleInput;
  },
  pool: Pool = getPool(),
): Promise<ToggleBoardingResult> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const tripParsed = uuidSchema.safeParse(context.tripId);
  if (!opParsed.success || !tripParsed.success) {
    throw new ValidationError('Invalid operatorId or tripId UUID');
  }
  const parsed = crewBoardingToggleSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid boarding toggle payload',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'CREW',
    },
    async (client) => {
      // Canonical lock order: trips -> booking_passengers
      const tripRes = await client.query<{ id: string; status: TripStatus }>(
        `SELECT id, status
         FROM trips
         WHERE id = $1 AND operator_id = $2
         FOR UPDATE`,
        [tripParsed.data, opParsed.data],
      );
      const trip = tripRes.rows[0];
      if (!trip) {
        throw new TripNotFoundError(tripParsed.data);
      }
      if (trip.status === 'CANCELLED') {
        throw new TripNotBookableError(tripParsed.data, trip.status);
      }

      const paxRes = await client.query<{
        id: string;
        booking_id: string;
        seat_code: string;
        name: string;
        passenger_status: 'CONFIRMED' | 'CANCELLED';
        booking_status: BookingStatus;
      }>(
        `SELECT
          bp.id,
          bp.booking_id,
          bp.seat_code,
          bp.name,
          bp.status AS passenger_status,
          b.status AS booking_status
         FROM booking_passengers bp
         INNER JOIN bookings b
           ON b.id = bp.booking_id AND b.operator_id = bp.operator_id
         WHERE bp.id = $1
           AND bp.operator_id = $2
           AND b.trip_id = $3
         FOR UPDATE OF bp`,
        [data.passengerId, opParsed.data, tripParsed.data],
      );

      const pax = paxRes.rows[0];
      if (!pax) {
        throw new PassengerNotFoundError(data.passengerId);
      }
      if (pax.passenger_status !== 'CONFIRMED' || pax.booking_status === 'CANCELLED') {
        throw new SeatAlreadyCancelledError(pax.seat_code);
      }

      await client.query(
        `UPDATE booking_passengers
         SET is_boarded = $1
         WHERE id = $2 AND operator_id = $3`,
        [data.isBoarded, pax.id, opParsed.data],
      );

      const summaryRes = await client.query<{
        confirmed_count: number;
        boarded_count: number;
      }>(
        `SELECT
          COUNT(bp.id)::int AS confirmed_count,
          COUNT(bp.id) FILTER (WHERE bp.is_boarded = true)::int AS boarded_count
         FROM bookings b
         INNER JOIN booking_passengers bp
           ON bp.booking_id = b.id AND bp.operator_id = b.operator_id
         WHERE b.trip_id = $1
           AND b.operator_id = $2
           AND b.status IN ('CONFIRMED', 'PARTIAL_CANCEL')
           AND bp.status = 'CONFIRMED'`,
        [tripParsed.data, opParsed.data],
      );

      const confirmedCount = Number(summaryRes.rows[0]?.confirmed_count ?? 0);
      const boardedCount = Number(summaryRes.rows[0]?.boarded_count ?? 0);

      return {
        passengerId: pax.id,
        bookingId: pax.booking_id,
        tripId: tripParsed.data,
        seatCode: pax.seat_code,
        passengerName: pax.name,
        isBoarded: data.isBoarded,
        summary: {
          confirmedCount,
          boardedCount,
          notBoardedCount: Math.max(0, confirmedCount - boardedCount),
        },
      };
    },
  );
}
