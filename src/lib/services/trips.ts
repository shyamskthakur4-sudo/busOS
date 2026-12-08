import type { Pool, PoolClient } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import { TripNotFoundError, ValidationError } from '@/lib/engine/errors';
import { isWeekendTravelDate } from '@/lib/engine/segment';
import type {
  BoardingPoint,
  CoachGridCell,
  OperatorSettings,
  TripStatus,
  UserRole,
} from '@/lib/engine/types';
import {
  bulkScheduleTripsSchema,
  createTripSchema,
  updateTripSchema,
  uuidSchema,
  type BulkScheduleTripsInput,
  type CreateTripInput,
  type UpdateTripInput,
} from '@/lib/validation';
import { RouteInactiveError, RouteNotFoundError } from './errors';
import type { RouteStopRecord } from './routes';

export interface TripOverviewRow {
  id: string;
  travelDate: string;
  busNumber: string;
  driverName: string;
  driverPhone: string;
  status: TripStatus;
  routeId: string;
  routeName: string;
  coachLayoutName: string;
  totalSeats: number;
}

export interface TripOccupancyRecord extends TripOverviewRow {
  routeIsActive: boolean;
  originCity: string;
  destinationCity: string;
  stopCount: number;
  coachLayoutId: string;
  coachBusType: string;
  bookedSeatsCount: number;
  activePassengerCount: number;
  activeLocksCount: number;
  isWeekend: boolean;
  createdAt: Date;
}

export interface TripFareSegmentRow {
  fromStopIndex: number;
  toStopIndex: number;
  seaterFare: string;
  sleeperFare: string;
  weekendMultiplier: string;
}

export interface TripPosDetail {
  trip: {
    id: string;
    travelDate: string;
    busNumber: string;
    driverName: string;
    driverPhone: string;
    status: TripStatus;
    routeId: string;
    routeName: string;
    coachLayoutId: string;
    coachLayoutName: string;
    coachBusType: string;
    totalSeats: number;
    decks: 1 | 2;
    grid: CoachGridCell[];
  };
  operator: {
    id: string;
    name: string;
    slug: string;
    gstNumber: string | null;
    settings: OperatorSettings;
  };
  stops: RouteStopRecord[];
  fareSegments: TripFareSegmentRow[];
}

interface DbTripOccupancyRow {
  id: string;
  travel_date: string;
  bus_number: string;
  driver_name: string;
  driver_phone: string;
  status: TripStatus;
  route_id: string;
  route_name: string;
  route_is_active: boolean;
  origin_city: string | null;
  destination_city: string | null;
  stop_count: number;
  coach_layout_id: string;
  coach_layout_name: string;
  coach_bus_type: string;
  total_seats: number;
  booked_seats_count: number;
  active_passenger_count: number;
  active_locks_count: number;
  settings_json: OperatorSettings | null;
  created_at: Date | string;
}

function mapTripOccupancyRow(row: DbTripOccupancyRow): TripOccupancyRecord {
  const weekendDays = row.settings_json?.weekend_days ?? [0, 6];
  return {
    id: row.id,
    travelDate: row.travel_date,
    busNumber: row.bus_number,
    driverName: row.driver_name,
    driverPhone: row.driver_phone,
    status: row.status,
    routeId: row.route_id,
    routeName: row.route_name,
    routeIsActive: Boolean(row.route_is_active),
    originCity: row.origin_city ?? 'Origin',
    destinationCity: row.destination_city ?? 'Destination',
    stopCount: Number(row.stop_count ?? 0),
    coachLayoutId: row.coach_layout_id,
    coachLayoutName: row.coach_layout_name,
    coachBusType: row.coach_bus_type,
    totalSeats: Number(row.total_seats),
    bookedSeatsCount: Number(row.booked_seats_count ?? 0),
    activePassengerCount: Number(row.active_passenger_count ?? 0),
    activeLocksCount: Number(row.active_locks_count ?? 0),
    isWeekend: isWeekendTravelDate(row.travel_date, weekendDays),
    createdAt:
      row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

const TRIP_OCCUPANCY_SELECT = `
  SELECT
    t.id,
    t.travel_date::text AS travel_date,
    t.bus_number,
    t.driver_name,
    t.driver_phone,
    t.status,
    t.route_id,
    r.name AS route_name,
    r.is_active AS route_is_active,
    rs_agg.origin_city,
    rs_agg.destination_city,
    COALESCE(rs_agg.stop_count, 0)::int AS stop_count,
    t.coach_layout_id,
    cl.name AS coach_layout_name,
    cl.bus_type AS coach_bus_type,
    cl.total_seats,
    COALESCE(occ.booked_seats_count, 0)::int AS booked_seats_count,
    COALESCE(occ.active_passenger_count, 0)::int AS active_passenger_count,
    COALESCE(lck.active_locks_count, 0)::int AS active_locks_count,
    o.settings_json,
    t.created_at
  FROM trips t
  INNER JOIN operators o
    ON o.id = t.operator_id
  INNER JOIN routes r
    ON r.id = t.route_id AND r.operator_id = t.operator_id
  INNER JOIN coach_layouts cl
    ON cl.id = t.coach_layout_id AND cl.operator_id = t.operator_id
  LEFT JOIN LATERAL (
    SELECT
      (ARRAY_AGG(rs.city_name ORDER BY rs.stop_index ASC))[1] AS origin_city,
      (ARRAY_AGG(rs.city_name ORDER BY rs.stop_index DESC))[1] AS destination_city,
      COUNT(*)::int AS stop_count
    FROM route_stops rs
    WHERE rs.route_id = t.route_id AND rs.operator_id = t.operator_id
  ) rs_agg ON true
  LEFT JOIN LATERAL (
    SELECT
      COUNT(DISTINCT bp.seat_code)::int AS booked_seats_count,
      COUNT(bp.id)::int AS active_passenger_count
    FROM bookings b
    INNER JOIN booking_passengers bp
      ON bp.booking_id = b.id AND bp.operator_id = b.operator_id
    WHERE b.trip_id = t.id
      AND b.operator_id = t.operator_id
      AND b.status IN ('CONFIRMED', 'PARTIAL_CANCEL')
      AND bp.status = 'CONFIRMED'
  ) occ ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(DISTINCT sl.seat_code)::int AS active_locks_count
    FROM seat_locks sl
    WHERE sl.trip_id = t.id
      AND sl.operator_id = t.operator_id
      AND sl.expires_at > NOW()
  ) lck ON true
`;

async function queryTripOccupancyByIds(
  client: PoolClient,
  operatorId: string,
  tripIds: string[],
): Promise<TripOccupancyRecord[]> {
  if (tripIds.length === 0) return [];
  const res = await client.query<DbTripOccupancyRow>(
    `${TRIP_OCCUPANCY_SELECT}
     WHERE t.operator_id = $1 AND t.id = ANY($2::uuid[])
     ORDER BY t.travel_date ASC, t.created_at DESC`,
    [operatorId, tripIds],
  );
  return res.rows.map(mapTripOccupancyRow);
}

export async function listTripsWithOccupancy(
  context: {
    operatorId: string;
    travelDate?: string;
    status?: TripStatus;
    routeId?: string;
    limit?: number;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<TripOccupancyRecord[]> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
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
      const conditions: string[] = ['t.operator_id = $1'];
      const params: unknown[] = [opParsed.data];
      let idx = 2;

      if (context.travelDate?.trim()) {
        conditions.push(`t.travel_date = $${idx}::date`);
        params.push(context.travelDate.trim());
        idx += 1;
      }

      if (context.status) {
        conditions.push(`t.status = $${idx}::trip_status`);
        params.push(context.status);
        idx += 1;
      }

      if (context.routeId) {
        const routeParsed = uuidSchema.safeParse(context.routeId);
        if (!routeParsed.success) {
          throw new ValidationError('Invalid routeId filter UUID');
        }
        conditions.push(`t.route_id = $${idx}::uuid`);
        params.push(routeParsed.data);
        idx += 1;
      }

      const limit = Math.min(200, Math.max(1, context.limit ?? 100));
      params.push(limit);

      const res = await client.query<DbTripOccupancyRow>(
        `${TRIP_OCCUPANCY_SELECT}
         WHERE ${conditions.join(' AND ')}
         ORDER BY t.travel_date DESC, t.created_at DESC
         LIMIT $${idx}`,
        params,
      );

      return res.rows.map(mapTripOccupancyRow);
    },
  );
}

export async function listTripsOverview(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<TripOverviewRow[]> {
  return listTripsWithOccupancy(
    {
      operatorId: context.operatorId,
      userId: context.userId,
      userRole: context.userRole,
      limit: 50,
    },
    pool,
  );
}

export async function getTripPosDetail(
  context: {
    operatorId: string;
    tripId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<TripPosDetail | null> {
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
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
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
        coach_layout_id: string;
        coach_layout_name: string;
        coach_bus_type: string;
        total_seats: number;
        decks: number;
        grid_json: CoachGridCell[];
        op_id: string;
        op_name: string;
        op_slug: string;
        op_gst_number: string | null;
        settings_json: OperatorSettings;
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
          t.coach_layout_id,
          cl.name AS coach_layout_name,
          cl.bus_type AS coach_bus_type,
          cl.total_seats,
          cl.decks,
          cl.grid_json,
          o.id AS op_id,
          o.name AS op_name,
          o.slug AS op_slug,
          o.gst_number AS op_gst_number,
          o.settings_json
         FROM trips t
         INNER JOIN operators o ON o.id = t.operator_id
         INNER JOIN routes r ON r.id = t.route_id AND r.operator_id = t.operator_id
         INNER JOIN coach_layouts cl ON cl.id = t.coach_layout_id AND cl.operator_id = t.operator_id
         WHERE t.id = $1 AND t.operator_id = $2`,
        [tripParsed.data, opParsed.data],
      );

      const row = tripRes.rows[0];
      if (!row) return null;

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
        [row.route_id, opParsed.data],
      );

      const faresRes = await client.query<{
        from_stop_index: number;
        to_stop_index: number;
        seater_fare: string;
        sleeper_fare: string;
        weekend_multiplier: string;
      }>(
        `SELECT
          from_stop_index,
          to_stop_index,
          seater_fare::text,
          sleeper_fare::text,
          weekend_multiplier::text
         FROM fare_matrix
         WHERE route_id = $1 AND operator_id = $2
         ORDER BY from_stop_index ASC, to_stop_index ASC`,
        [row.route_id, opParsed.data],
      );

      return {
        trip: {
          id: row.id,
          travelDate: row.travel_date,
          busNumber: row.bus_number,
          driverName: row.driver_name,
          driverPhone: row.driver_phone,
          status: row.status,
          routeId: row.route_id,
          routeName: row.route_name,
          coachLayoutId: row.coach_layout_id,
          coachLayoutName: row.coach_layout_name,
          coachBusType: row.coach_bus_type,
          totalSeats: Number(row.total_seats),
          decks: row.decks === 2 ? 2 : 1,
          grid: Array.isArray(row.grid_json) ? row.grid_json : [],
        },
        operator: {
          id: row.op_id,
          name: row.op_name,
          slug: row.op_slug,
          gstNumber: row.op_gst_number,
          settings: row.settings_json ?? {},
        },
        stops: stopsRes.rows.map((s) => ({
          id: s.id,
          stopIndex: Number(s.stop_index),
          cityName: s.city_name,
          arrivalOffsetMins: Number(s.arrival_offset_mins),
          departureOffsetMins: Number(s.departure_offset_mins),
          boardingPoints: Array.isArray(s.boarding_points_json)
            ? s.boarding_points_json
            : [],
        })),
        fareSegments: faresRes.rows.map((f) => ({
          fromStopIndex: Number(f.from_stop_index),
          toStopIndex: Number(f.to_stop_index),
          seaterFare: f.seater_fare,
          sleeperFare: f.sleeper_fare,
          weekendMultiplier: f.weekend_multiplier,
        })),
      };
    },
  );
}

function addDaysToIsoDate(isoDate: string, daysToAdd: number): string {
  const [year, month, day] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day + daysToAdd));
  return dt.toISOString().slice(0, 10);
}

async function assertRouteSchedulable(
  client: PoolClient,
  operatorId: string,
  routeId: string,
): Promise<{ coachLayoutId: string }> {
  const routeRes = await client.query<{
    id: string;
    coach_layout_id: string;
    is_active: boolean;
  }>(
    `SELECT id, coach_layout_id, is_active
     FROM routes
     WHERE id = $1 AND operator_id = $2
     FOR UPDATE`,
    [routeId, operatorId],
  );
  const route = routeRes.rows[0];
  if (!route) {
    throw new RouteNotFoundError(routeId);
  }
  if (!route.is_active) {
    throw new RouteInactiveError(routeId);
  }

  const stopCountRes = await client.query<{ count: number }>(
    `SELECT COUNT(*)::int AS count
     FROM route_stops
     WHERE route_id = $1 AND operator_id = $2`,
    [routeId, operatorId],
  );
  if (Number(stopCountRes.rows[0]?.count ?? 0) < 2) {
    throw new ValidationError(
      'Route must have at least 2 stops configured before scheduling trips',
    );
  }

  return { coachLayoutId: route.coach_layout_id };
}

export async function createTrip(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
    payload: CreateTripInput;
  },
  pool: Pool = getPool(),
): Promise<TripOccupancyRecord> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }
  const parsed = createTripSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Trip validation failed',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const { coachLayoutId } = await assertRouteSchedulable(
        client,
        opParsed.data,
        data.routeId,
      );

      const insertRes = await client.query<{ id: string }>(
        `INSERT INTO trips (
          operator_id, route_id, coach_layout_id, travel_date,
          bus_number, driver_name, driver_phone, status
        ) VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8::trip_status)
        RETURNING id`,
        [
          opParsed.data,
          data.routeId,
          coachLayoutId,
          data.travelDate,
          data.busNumber,
          data.driverName,
          data.driverPhone,
          data.status,
        ],
      );

      const rows = await queryTripOccupancyByIds(client, opParsed.data, [
        insertRes.rows[0].id,
      ]);
      return rows[0];
    },
  );
}

export async function bulkScheduleTrips(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
    payload: BulkScheduleTripsInput;
  },
  pool: Pool = getPool(),
): Promise<{ createdTrips: TripOccupancyRecord[]; skippedDates: string[] }> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }
  const parsed = bulkScheduleTripsSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Bulk schedule validation failed',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  const targetDates = Array.from({ length: data.days }, (_, idx) =>
    addDaysToIsoDate(data.startDate, idx),
  );

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const { coachLayoutId } = await assertRouteSchedulable(
        client,
        opParsed.data,
        data.routeId,
      );

      const existingRes = await client.query<{ travel_date: string }>(
        `SELECT travel_date::text AS travel_date
         FROM trips
         WHERE operator_id = $1
           AND route_id = $2
           AND UPPER(bus_number) = UPPER($3)
           AND status <> 'CANCELLED'
           AND travel_date = ANY($4::date[])`,
        [opParsed.data, data.routeId, data.busNumber, targetDates],
      );

      const existingDates = new Set(existingRes.rows.map((r) => r.travel_date));
      const skippedDates: string[] = [];
      const createdIds: string[] = [];

      for (const travelDate of targetDates) {
        if (existingDates.has(travelDate)) {
          skippedDates.push(travelDate);
          continue;
        }
        const res = await client.query<{ id: string }>(
          `INSERT INTO trips (
            operator_id, route_id, coach_layout_id, travel_date,
            bus_number, driver_name, driver_phone, status
          ) VALUES ($1, $2, $3, $4::date, $5, $6, $7, $8::trip_status)
          RETURNING id`,
          [
            opParsed.data,
            data.routeId,
            coachLayoutId,
            travelDate,
            data.busNumber,
            data.driverName,
            data.driverPhone,
            data.status,
          ],
        );
        createdIds.push(res.rows[0].id);
      }

      const createdTrips = await queryTripOccupancyByIds(
        client,
        opParsed.data,
        createdIds,
      );

      return { createdTrips, skippedDates };
    },
  );
}

export async function updateTripDetails(
  context: {
    operatorId: string;
    tripId: string;
    userId?: string;
    userRole?: UserRole;
    payload: UpdateTripInput;
  },
  pool: Pool = getPool(),
): Promise<TripOccupancyRecord> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const tripParsed = uuidSchema.safeParse(context.tripId);
  if (!opParsed.success || !tripParsed.success) {
    throw new ValidationError('Invalid operatorId or tripId UUID');
  }
  const parsed = updateTripSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Trip update validation failed',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const sets: string[] = [];
      const params: unknown[] = [];
      let idx = 1;

      if (data.busNumber !== undefined) {
        sets.push(`bus_number = $${idx}`);
        params.push(data.busNumber);
        idx += 1;
      }
      if (data.driverName !== undefined) {
        sets.push(`driver_name = $${idx}`);
        params.push(data.driverName);
        idx += 1;
      }
      if (data.driverPhone !== undefined) {
        sets.push(`driver_phone = $${idx}`);
        params.push(data.driverPhone);
        idx += 1;
      }
      if (data.status !== undefined) {
        sets.push(`status = $${idx}::trip_status`);
        params.push(data.status);
        idx += 1;
      }

      params.push(tripParsed.data, opParsed.data);

      const updateRes = await client.query<{ id: string }>(
        `UPDATE trips
         SET ${sets.join(', ')}
         WHERE id = $${idx} AND operator_id = $${idx + 1}
         RETURNING id`,
        params,
      );
      if (!updateRes.rows[0]) {
        throw new TripNotFoundError(tripParsed.data);
      }

      const rows = await queryTripOccupancyByIds(client, opParsed.data, [
        updateRes.rows[0].id,
      ]);
      return rows[0];
    },
  );
}
