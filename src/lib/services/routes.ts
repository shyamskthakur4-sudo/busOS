import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import { ValidationError } from '@/lib/engine/errors';
import type { BoardingPoint, UserRole } from '@/lib/engine/types';
import { saveRouteSchema, uuidSchema, type SaveRouteInput } from '@/lib/validation';
import {
  CoachLayoutNotFoundError,
  RouteInUseError,
  RouteNotFoundError,
} from './errors';

export interface RouteStopRecord {
  id: string;
  stopIndex: number;
  cityName: string;
  arrivalOffsetMins: number;
  departureOffsetMins: number;
  boardingPoints: BoardingPoint[];
}

export interface RouteWithStopsRecord {
  id: string;
  operatorId: string;
  name: string;
  coachLayoutId: string;
  coachLayoutName: string;
  coachBusType: string;
  coachTotalSeats: number;
  isActive: boolean;
  createdAt: Date;
  stops: RouteStopRecord[];
  configuredFarePairs: number;
  expectedFarePairs: number;
}

interface DbRouteRow {
  id: string;
  operator_id: string;
  name: string;
  coach_layout_id: string;
  coach_layout_name: string;
  coach_bus_type: string;
  coach_total_seats: number;
  is_active: boolean;
  created_at: Date | string;
}

interface DbRouteStopRow {
  id: string;
  route_id: string;
  stop_index: number;
  city_name: string;
  boarding_points_json: BoardingPoint[];
  arrival_offset_mins: number;
  departure_offset_mins: number;
}

function mapStopRow(row: DbRouteStopRow): RouteStopRecord {
  return {
    id: row.id,
    stopIndex: Number(row.stop_index),
    cityName: row.city_name,
    arrivalOffsetMins: Number(row.arrival_offset_mins),
    departureOffsetMins: Number(row.departure_offset_mins),
    boardingPoints: Array.isArray(row.boarding_points_json)
      ? row.boarding_points_json
      : [],
  };
}

export async function listRoutesWithStops(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<RouteWithStopsRecord[]> {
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
      const routesRes = await client.query<DbRouteRow>(
        `SELECT
          r.id,
          r.operator_id,
          r.name,
          r.coach_layout_id,
          cl.name AS coach_layout_name,
          cl.bus_type AS coach_bus_type,
          cl.total_seats AS coach_total_seats,
          r.is_active,
          r.created_at
         FROM routes r
         INNER JOIN coach_layouts cl
           ON cl.id = r.coach_layout_id AND cl.operator_id = r.operator_id
         WHERE r.operator_id = $1
         ORDER BY r.created_at DESC, r.name ASC`,
        [opParsed.data],
      );

      if (routesRes.rows.length === 0) {
        return [];
      }

      const routeIds = routesRes.rows.map((r) => r.id);

      const stopsRes = await client.query<DbRouteStopRow>(
        `SELECT
          id,
          route_id,
          stop_index,
          city_name,
          boarding_points_json,
          arrival_offset_mins,
          departure_offset_mins
         FROM route_stops
         WHERE operator_id = $1 AND route_id = ANY($2::uuid[])
         ORDER BY route_id ASC, stop_index ASC`,
        [opParsed.data, routeIds],
      );

      const fareCountsRes = await client.query<{ route_id: string; count: number }>(
        `SELECT route_id, COUNT(*)::int AS count
         FROM fare_matrix
         WHERE operator_id = $1 AND route_id = ANY($2::uuid[])
         GROUP BY route_id`,
        [opParsed.data, routeIds],
      );

      const stopsByRoute = new Map<string, RouteStopRecord[]>();
      for (const row of stopsRes.rows) {
        const list = stopsByRoute.get(row.route_id) ?? [];
        list.push(mapStopRow(row));
        stopsByRoute.set(row.route_id, list);
      }

      const fareCountByRoute = new Map<string, number>();
      for (const row of fareCountsRes.rows) {
        fareCountByRoute.set(row.route_id, Number(row.count));
      }

      return routesRes.rows.map((r) => {
        const stops = stopsByRoute.get(r.id) ?? [];
        const expectedFarePairs =
          stops.length >= 2 ? (stops.length * (stops.length - 1)) / 2 : 0;
        return {
          id: r.id,
          operatorId: r.operator_id,
          name: r.name,
          coachLayoutId: r.coach_layout_id,
          coachLayoutName: r.coach_layout_name,
          coachBusType: r.coach_bus_type,
          coachTotalSeats: Number(r.coach_total_seats),
          isActive: r.is_active,
          createdAt:
            r.created_at instanceof Date ? r.created_at : new Date(r.created_at),
          stops,
          configuredFarePairs: fareCountByRoute.get(r.id) ?? 0,
          expectedFarePairs,
        };
      });
    },
  );
}

export async function getRouteWithStops(
  context: {
    operatorId: string;
    routeId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<RouteWithStopsRecord | null> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const routeParsed = uuidSchema.safeParse(context.routeId);
  if (!opParsed.success || !routeParsed.success) {
    throw new ValidationError('Invalid operatorId or routeId UUID');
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
      const routeRes = await client.query<DbRouteRow>(
        `SELECT
          r.id,
          r.operator_id,
          r.name,
          r.coach_layout_id,
          cl.name AS coach_layout_name,
          cl.bus_type AS coach_bus_type,
          cl.total_seats AS coach_total_seats,
          r.is_active,
          r.created_at
         FROM routes r
         INNER JOIN coach_layouts cl
           ON cl.id = r.coach_layout_id AND cl.operator_id = r.operator_id
         WHERE r.id = $1 AND r.operator_id = $2`,
        [routeParsed.data, opParsed.data],
      );

      const route = routeRes.rows[0];
      if (!route) return null;

      const stopsRes = await client.query<DbRouteStopRow>(
        `SELECT
          id,
          route_id,
          stop_index,
          city_name,
          boarding_points_json,
          arrival_offset_mins,
          departure_offset_mins
         FROM route_stops
         WHERE route_id = $1 AND operator_id = $2
         ORDER BY stop_index ASC`,
        [route.id, opParsed.data],
      );

      const fareCountRes = await client.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM fare_matrix
         WHERE route_id = $1 AND operator_id = $2`,
        [route.id, opParsed.data],
      );

      const stops = stopsRes.rows.map(mapStopRow);
      const expectedFarePairs =
        stops.length >= 2 ? (stops.length * (stops.length - 1)) / 2 : 0;

      return {
        id: route.id,
        operatorId: route.operator_id,
        name: route.name,
        coachLayoutId: route.coach_layout_id,
        coachLayoutName: route.coach_layout_name,
        coachBusType: route.coach_bus_type,
        coachTotalSeats: Number(route.coach_total_seats),
        isActive: route.is_active,
        createdAt:
          route.created_at instanceof Date
            ? route.created_at
            : new Date(route.created_at),
        stops,
        configuredFarePairs: Number(fareCountRes.rows[0]?.count ?? 0),
        expectedFarePairs,
      };
    },
  );
}

export async function saveRouteWithStops(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
    payload: SaveRouteInput;
  },
  pool: Pool = getPool(),
): Promise<RouteWithStopsRecord> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }

  const parsed = saveRouteSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError('Route & stops validation failed', {
      issues: parsed.error.issues,
    });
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
      // Verify coach layout belongs to this tenant
      const layoutRes = await client.query<{
        id: string;
        name: string;
        bus_type: string;
        total_seats: number;
      }>(
        `SELECT id, name, bus_type, total_seats
         FROM coach_layouts
         WHERE id = $1 AND operator_id = $2`,
        [data.coachLayoutId, opParsed.data],
      );

      const layout = layoutRes.rows[0];
      if (!layout) {
        throw new CoachLayoutNotFoundError(data.coachLayoutId);
      }

      let routeRow: {
        id: string;
        operator_id: string;
        name: string;
        coach_layout_id: string;
        is_active: boolean;
        created_at: Date | string;
      };

      if (data.id) {
        const updateRes = await client.query<typeof routeRow>(
          `UPDATE routes
           SET name = $1,
               coach_layout_id = $2,
               is_active = $3
           WHERE id = $4 AND operator_id = $5
           RETURNING id, operator_id, name, coach_layout_id, is_active, created_at`,
          [data.name, data.coachLayoutId, data.isActive, data.id, opParsed.data],
        );
        if (!updateRes.rows[0]) {
          throw new RouteNotFoundError(data.id);
        }
        routeRow = updateRes.rows[0];
      } else {
        const insertRes = await client.query<typeof routeRow>(
          `INSERT INTO routes (operator_id, name, coach_layout_id, is_active)
           VALUES ($1, $2, $3, $4)
           RETURNING id, operator_id, name, coach_layout_id, is_active, created_at`,
          [opParsed.data, data.name, data.coachLayoutId, data.isActive],
        );
        routeRow = insertRes.rows[0];
      }

      // Atomically replace ordered stops (avoids transient UNIQUE (route_id, stop_index) collisions)
      await client.query(
        `DELETE FROM route_stops
         WHERE route_id = $1 AND operator_id = $2`,
        [routeRow.id, opParsed.data],
      );

      const insertedStops: RouteStopRecord[] = [];
      for (let stopIndex = 0; stopIndex < data.stops.length; stopIndex += 1) {
        const stop = data.stops[stopIndex];
        const cleanBoardingPoints: BoardingPoint[] = stop.boardingPoints.map((bp) => ({
          name: bp.name,
          ...(bp.landmark ? { landmark: bp.landmark } : {}),
          offset_mins: bp.offset_mins,
        }));

        const stopRes = await client.query<DbRouteStopRow>(
          `INSERT INTO route_stops (
            operator_id, route_id, stop_index, city_name, boarding_points_json,
            arrival_offset_mins, departure_offset_mins
          ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
          RETURNING id, route_id, stop_index, city_name, boarding_points_json, arrival_offset_mins, departure_offset_mins`,
          [
            opParsed.data,
            routeRow.id,
            stopIndex,
            stop.cityName,
            JSON.stringify(cleanBoardingPoints),
            stop.arrivalOffsetMins,
            stop.departureOffsetMins,
          ],
        );
        insertedStops.push(mapStopRow(stopRes.rows[0]));
      }

      // Prune any fare_matrix rows referencing removed tail stop indices
      await client.query(
        `DELETE FROM fare_matrix
         WHERE route_id = $1
           AND operator_id = $2
           AND to_stop_index >= $3`,
        [routeRow.id, opParsed.data, insertedStops.length],
      );

      const fareCountRes = await client.query<{ count: number }>(
        `SELECT COUNT(*)::int AS count
         FROM fare_matrix
         WHERE route_id = $1 AND operator_id = $2`,
        [routeRow.id, opParsed.data],
      );

      const expectedFarePairs =
        (insertedStops.length * (insertedStops.length - 1)) / 2;

      return {
        id: routeRow.id,
        operatorId: routeRow.operator_id,
        name: routeRow.name,
        coachLayoutId: routeRow.coach_layout_id,
        coachLayoutName: layout.name,
        coachBusType: layout.bus_type,
        coachTotalSeats: Number(layout.total_seats),
        isActive: routeRow.is_active,
        createdAt:
          routeRow.created_at instanceof Date
            ? routeRow.created_at
            : new Date(routeRow.created_at),
        stops: insertedStops,
        configuredFarePairs: Number(fareCountRes.rows[0]?.count ?? 0),
        expectedFarePairs,
      };
    },
  );
}

export async function toggleRouteActive(
  context: {
    operatorId: string;
    routeId: string;
    isActive: boolean;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<{ id: string; isActive: boolean }> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const routeParsed = uuidSchema.safeParse(context.routeId);
  if (!opParsed.success || !routeParsed.success) {
    throw new ValidationError('Invalid operatorId or routeId UUID');
  }

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const res = await client.query<{ id: string; is_active: boolean }>(
        `UPDATE routes
         SET is_active = $1
         WHERE id = $2 AND operator_id = $3
         RETURNING id, is_active`,
        [context.isActive, routeParsed.data, opParsed.data],
      );
      if (!res.rows[0]) {
        throw new RouteNotFoundError(routeParsed.data);
      }
      return { id: res.rows[0].id, isActive: res.rows[0].is_active };
    },
  );
}

export async function deleteRoute(
  context: {
    operatorId: string;
    routeId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<{ deletedId: string }> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const routeParsed = uuidSchema.safeParse(context.routeId);
  if (!opParsed.success || !routeParsed.success) {
    throw new ValidationError('Invalid operatorId or routeId UUID');
  }

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      try {
        const res = await client.query<{ id: string }>(
          `DELETE FROM routes
           WHERE id = $1 AND operator_id = $2
           RETURNING id`,
          [routeParsed.data, opParsed.data],
        );
        if (!res.rows[0]) {
          throw new RouteNotFoundError(routeParsed.data);
        }
        return { deletedId: res.rows[0].id };
      } catch (err: unknown) {
        const pgCode = (err as { code?: string })?.code;
        if (pgCode === '23001' || pgCode === '23503') {
          throw new RouteInUseError(routeParsed.data);
        }
        throw err;
      }
    },
  );
}
