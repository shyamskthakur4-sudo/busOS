import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import { summarizeCoachGrid } from '@/lib/coach/engine';
import { ValidationError } from '@/lib/engine/errors';
import type { CoachGridCell, UserRole } from '@/lib/engine/types';
import {
  generateSegmentPairs,
  type EditableFareSegmentRow,
} from '@/lib/fares/pairs';
import {
  saveFareMatrixSchema,
  uuidSchema,
  type SaveFareMatrixInput,
} from '@/lib/validation';
import { RouteNotFoundError } from './errors';
import type { RouteStopRecord } from './routes';

export interface RouteFareMatrixView {
  route: {
    id: string;
    name: string;
    isActive: boolean;
    coachLayoutId: string;
    coachLayoutName: string;
    coachBusType: string;
    totalSeats: number;
    hasSeaters: boolean;
    hasSleepers: boolean;
  };
  stops: RouteStopRecord[];
  segments: EditableFareSegmentRow[];
}

export interface SavedFareRow {
  id: string;
  routeId: string;
  fromStopIndex: number;
  toStopIndex: number;
  seaterFare: string;
  sleeperFare: string;
  weekendMultiplier: string;
}

interface DbFareMatrixRow {
  id: string;
  route_id: string;
  from_stop_index: number;
  to_stop_index: number;
  seater_fare: string;
  sleeper_fare: string;
  weekend_multiplier: string;
}

export async function getRouteFareMatrix(
  context: {
    operatorId: string;
    routeId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<RouteFareMatrixView> {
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
      const routeRes = await client.query<{
        id: string;
        name: string;
        is_active: boolean;
        coach_layout_id: string;
        coach_layout_name: string;
        coach_bus_type: string;
        coach_total_seats: number;
        grid_json: CoachGridCell[];
      }>(
        `SELECT
          r.id,
          r.name,
          r.is_active,
          r.coach_layout_id,
          cl.name AS coach_layout_name,
          cl.bus_type AS coach_bus_type,
          cl.total_seats AS coach_total_seats,
          cl.grid_json
         FROM routes r
         INNER JOIN coach_layouts cl
           ON cl.id = r.coach_layout_id AND cl.operator_id = r.operator_id
         WHERE r.id = $1 AND r.operator_id = $2`,
        [routeParsed.data, opParsed.data],
      );

      const routeRow = routeRes.rows[0];
      if (!routeRow) {
        throw new RouteNotFoundError(routeParsed.data);
      }

      const stopsRes = await client.query<{
        id: string;
        stop_index: number;
        city_name: string;
        boarding_points_json: RouteStopRecord['boardingPoints'];
        arrival_offset_mins: number;
        departure_offset_mins: number;
      }>(
        `SELECT
          id,
          stop_index,
          city_name,
          boarding_points_json,
          arrival_offset_mins,
          departure_offset_mins
         FROM route_stops
         WHERE route_id = $1 AND operator_id = $2
         ORDER BY stop_index ASC`,
        [routeRow.id, opParsed.data],
      );

      const faresRes = await client.query<DbFareMatrixRow>(
        `SELECT
          id,
          route_id,
          from_stop_index,
          to_stop_index,
          seater_fare::text,
          sleeper_fare::text,
          weekend_multiplier::text
         FROM fare_matrix
         WHERE route_id = $1 AND operator_id = $2
         ORDER BY from_stop_index ASC, to_stop_index ASC`,
        [routeRow.id, opParsed.data],
      );

      const stops: RouteStopRecord[] = stopsRes.rows.map((row) => ({
        id: row.id,
        stopIndex: Number(row.stop_index),
        cityName: row.city_name,
        arrivalOffsetMins: Number(row.arrival_offset_mins),
        departureOffsetMins: Number(row.departure_offset_mins),
        boardingPoints: Array.isArray(row.boarding_points_json)
          ? row.boarding_points_json
          : [],
      }));

      const gridSummary = summarizeCoachGrid(
        Array.isArray(routeRow.grid_json) ? routeRow.grid_json : [],
      );

      const segments = generateSegmentPairs(
        stops,
        faresRes.rows.map((f) => ({
          fromStopIndex: Number(f.from_stop_index),
          toStopIndex: Number(f.to_stop_index),
          seaterFare: f.seater_fare,
          sleeperFare: f.sleeper_fare,
          weekendMultiplier: f.weekend_multiplier,
        })),
      );

      return {
        route: {
          id: routeRow.id,
          name: routeRow.name,
          isActive: routeRow.is_active,
          coachLayoutId: routeRow.coach_layout_id,
          coachLayoutName: routeRow.coach_layout_name,
          coachBusType: routeRow.coach_bus_type,
          totalSeats: Number(routeRow.coach_total_seats),
          hasSeaters: gridSummary.seaterCount > 0,
          hasSleepers: gridSummary.sleeperCount > 0,
        },
        stops,
        segments,
      };
    },
  );
}

/**
 * Atomically persists all valid forward fare_matrix segment rows for a route inside a single
 * PostgreSQL transaction under tenant RLS.
 */
export async function saveFareMatrix(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
    payload: SaveFareMatrixInput;
  },
  pool: Pool = getPool(),
): Promise<SavedFareRow[]> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }

  const parsed = saveFareMatrixSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError('Fare matrix validation failed', {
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
      const routeRes = await client.query<{ id: string }>(
        `SELECT id
         FROM routes
         WHERE id = $1 AND operator_id = $2
         FOR UPDATE`,
        [data.routeId, opParsed.data],
      );

      if (!routeRes.rows[0]) {
        throw new RouteNotFoundError(data.routeId);
      }

      const stopsRes = await client.query<{ stop_index: number }>(
        `SELECT stop_index
         FROM route_stops
         WHERE route_id = $1 AND operator_id = $2
         ORDER BY stop_index ASC`,
        [data.routeId, opParsed.data],
      );

      if (stopsRes.rows.length < 2) {
        throw new ValidationError('Route must have at least 2 stops before saving fares');
      }

      const validStopIndices = new Set(stopsRes.rows.map((s) => Number(s.stop_index)));
      for (const entry of data.entries) {
        if (
          !validStopIndices.has(entry.fromStopIndex) ||
          !validStopIndices.has(entry.toStopIndex)
        ) {
          throw new ValidationError(
            `Segment (${entry.fromStopIndex} -> ${entry.toStopIndex}) references non-existent stop index`,
          );
        }
      }

      // Replace fare_matrix entries for this route atomically
      await client.query(
        `DELETE FROM fare_matrix
         WHERE route_id = $1 AND operator_id = $2`,
        [data.routeId, opParsed.data],
      );

      const saved: SavedFareRow[] = [];
      for (const entry of data.entries) {
        const seaterStr = entry.seaterFare.toFixed(2);
        const sleeperStr = entry.sleeperFare.toFixed(2);
        const multStr = entry.weekendMultiplier.toFixed(2);

        const res = await client.query<DbFareMatrixRow>(
          `INSERT INTO fare_matrix (
            operator_id, route_id, from_stop_index, to_stop_index,
            seater_fare, sleeper_fare, weekend_multiplier
          ) VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, $7::numeric)
          RETURNING id, route_id, from_stop_index, to_stop_index,
                    seater_fare::text, sleeper_fare::text, weekend_multiplier::text`,
          [
            opParsed.data,
            data.routeId,
            entry.fromStopIndex,
            entry.toStopIndex,
            seaterStr,
            sleeperStr,
            multStr,
          ],
        );

        const row = res.rows[0];
        saved.push({
          id: row.id,
          routeId: row.route_id,
          fromStopIndex: Number(row.from_stop_index),
          toStopIndex: Number(row.to_stop_index),
          seaterFare: row.seater_fare,
          sleeperFare: row.sleeper_fare,
          weekendMultiplier: row.weekend_multiplier,
        });
      }

      return saved;
    },
  );
}
