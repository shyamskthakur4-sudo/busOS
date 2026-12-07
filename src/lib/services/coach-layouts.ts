import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import { summarizeCoachGrid } from '@/lib/coach/engine';
import { ValidationError } from '@/lib/engine/errors';
import type { CoachGridCell, UserRole } from '@/lib/engine/types';
import {
  saveCoachLayoutSchema,
  uuidSchema,
  type SaveCoachLayoutInput,
} from '@/lib/validation';
import { CoachLayoutInUseError, CoachLayoutNotFoundError } from './errors';

export interface CoachLayoutRecord {
  id: string;
  operatorId: string;
  name: string;
  busType: string;
  totalSeats: number;
  decks: 1 | 2;
  grid: CoachGridCell[];
  createdAt: Date;
}

interface DbCoachLayoutRow {
  id: string;
  operator_id: string;
  name: string;
  bus_type: string;
  total_seats: number;
  decks: number;
  grid_json: CoachGridCell[];
  created_at: Date | string;
}

function mapCoachLayoutRow(row: DbCoachLayoutRow): CoachLayoutRecord {
  return {
    id: row.id,
    operatorId: row.operator_id,
    name: row.name,
    busType: row.bus_type,
    totalSeats: Number(row.total_seats),
    decks: row.decks === 2 ? 2 : 1,
    grid: Array.isArray(row.grid_json) ? row.grid_json : [],
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

export async function listCoachLayouts(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<CoachLayoutRecord[]> {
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
      const res = await client.query<DbCoachLayoutRow>(
        `SELECT id, operator_id, name, bus_type, total_seats, decks, grid_json, created_at
         FROM coach_layouts
         WHERE operator_id = $1
         ORDER BY created_at DESC, name ASC`,
        [opParsed.data],
      );
      return res.rows.map(mapCoachLayoutRow);
    },
  );
}

export async function getCoachLayoutById(
  context: {
    operatorId: string;
    layoutId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<CoachLayoutRecord | null> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const idParsed = uuidSchema.safeParse(context.layoutId);
  if (!opParsed.success || !idParsed.success) {
    throw new ValidationError('Invalid operatorId or layoutId UUID');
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
      const res = await client.query<DbCoachLayoutRow>(
        `SELECT id, operator_id, name, bus_type, total_seats, decks, grid_json, created_at
         FROM coach_layouts
         WHERE id = $1 AND operator_id = $2`,
        [idParsed.data, opParsed.data],
      );
      return res.rows[0] ? mapCoachLayoutRow(res.rows[0]) : null;
    },
  );
}

export async function saveCoachLayout(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
    payload: SaveCoachLayoutInput;
  },
  pool: Pool = getPool(),
): Promise<CoachLayoutRecord> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }

  const parsed = saveCoachLayoutSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError('Coach layout validation failed', {
      issues: parsed.error.issues,
    });
  }

  const data = parsed.data;
  const normalizedGrid: CoachGridCell[] = data.grid.map((cell) => ({
    seat_code: cell.seat_code ? cell.seat_code.trim() : null,
    deck: cell.deck,
    row: cell.row,
    col: cell.col,
    row_span: cell.row_span,
    col_span: cell.col_span,
    type: cell.type,
    is_window: cell.is_window,
    adjacent_seat_code: cell.adjacent_seat_code
      ? cell.adjacent_seat_code.trim()
      : null,
    gender_quota: cell.gender_quota ?? null,
  }));

  // Compute authoritative total_seats and decks server-side
  const summary = summarizeCoachGrid(normalizedGrid);

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      if (data.id) {
        const res = await client.query<DbCoachLayoutRow>(
          `UPDATE coach_layouts
           SET name = $1,
               bus_type = $2,
               total_seats = $3,
               decks = $4,
               grid_json = $5::jsonb
           WHERE id = $6 AND operator_id = $7
           RETURNING id, operator_id, name, bus_type, total_seats, decks, grid_json, created_at`,
          [
            data.name,
            data.busType,
            summary.totalSeats,
            summary.decks,
            JSON.stringify(normalizedGrid),
            data.id,
            opParsed.data,
          ],
        );

        if (!res.rows[0]) {
          throw new CoachLayoutNotFoundError(data.id);
        }
        return mapCoachLayoutRow(res.rows[0]);
      }

      const res = await client.query<DbCoachLayoutRow>(
        `INSERT INTO coach_layouts (
          operator_id, name, bus_type, total_seats, decks, grid_json
        ) VALUES ($1, $2, $3, $4, $5, $6::jsonb)
        RETURNING id, operator_id, name, bus_type, total_seats, decks, grid_json, created_at`,
        [
          opParsed.data,
          data.name,
          data.busType,
          summary.totalSeats,
          summary.decks,
          JSON.stringify(normalizedGrid),
        ],
      );

      return mapCoachLayoutRow(res.rows[0]);
    },
  );
}

export async function deleteCoachLayout(
  context: {
    operatorId: string;
    layoutId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<{ deletedId: string }> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const idParsed = uuidSchema.safeParse(context.layoutId);
  if (!opParsed.success || !idParsed.success) {
    throw new ValidationError('Invalid operatorId or layoutId UUID');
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
          `DELETE FROM coach_layouts
           WHERE id = $1 AND operator_id = $2
           RETURNING id`,
          [idParsed.data, opParsed.data],
        );
        if (!res.rows[0]) {
          throw new CoachLayoutNotFoundError(idParsed.data);
        }
        return { deletedId: res.rows[0].id };
      } catch (err: unknown) {
        const pgCode = (err as { code?: string })?.code;
        if (pgCode === '23001' || pgCode === '23503') {
          throw new CoachLayoutInUseError(idParsed.data);
        }
        throw err;
      }
    },
  );
}
