import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import { ValidationError } from '@/lib/engine/errors';
import type { TripStatus, UserRole } from '@/lib/engine/types';
import { uuidSchema } from '@/lib/validation';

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

export async function listTripsOverview(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<TripOverviewRow[]> {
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
      const res = await client.query<{
        id: string;
        travel_date: string;
        bus_number: string;
        driver_name: string;
        driver_phone: string;
        status: TripStatus;
        route_id: string;
        route_name: string;
        coach_layout_name: string;
        total_seats: number;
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
          cl.total_seats
         FROM trips t
         INNER JOIN routes r
           ON r.id = t.route_id AND r.operator_id = t.operator_id
         INNER JOIN coach_layouts cl
           ON cl.id = t.coach_layout_id AND cl.operator_id = t.operator_id
         WHERE t.operator_id = $1
         ORDER BY t.travel_date DESC, t.created_at DESC
         LIMIT 50`,
        [opParsed.data],
      );

      return res.rows.map((row) => ({
        id: row.id,
        travelDate: row.travel_date,
        busNumber: row.bus_number,
        driverName: row.driver_name,
        driverPhone: row.driver_phone,
        status: row.status,
        routeId: row.route_id,
        routeName: row.route_name,
        coachLayoutName: row.coach_layout_name,
        totalSeats: Number(row.total_seats),
      }));
    },
  );
}
