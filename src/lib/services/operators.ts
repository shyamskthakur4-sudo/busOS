import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import { ValidationError } from '@/lib/engine/errors';
import type { OperatorSettings } from '@/lib/engine/types';
import { createOperatorSchema, uuidSchema, type CreateOperatorInput } from '@/lib/validation';
import { DuplicateOperatorSlugError } from './errors';

export interface OperatorRecord {
  id: string;
  name: string;
  slug: string;
  gstNumber: string | null;
  domain: string | null;
  settings: OperatorSettings;
  createdAt: Date;
}

interface DbOperatorRow {
  id: string;
  name: string;
  slug: string;
  gst_number: string | null;
  domain: string | null;
  settings_json: OperatorSettings;
  created_at: Date | string;
}

function mapOperatorRow(row: DbOperatorRow): OperatorRecord {
  return {
    id: row.id,
    name: row.name,
    slug: row.slug,
    gstNumber: row.gst_number,
    domain: row.domain,
    settings: row.settings_json ?? {},
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

/**
 * Control-plane directory lookup for tenant switcher (executes under SUPER_ADMIN RLS scope).
 */
export async function listOperatorsDirectory(
  pool: Pool = getPool(),
): Promise<OperatorRecord[]> {
  return withTenantTransaction(
    pool,
    { operatorId: '', userRole: 'SUPER_ADMIN', readOnly: true },
    async (client) => {
      const res = await client.query<DbOperatorRow>(
        `SELECT id, name, slug, gst_number, domain, settings_json, created_at
         FROM operators
         ORDER BY created_at ASC, name ASC
         LIMIT 50`,
      );
      return res.rows.map(mapOperatorRow);
    },
  );
}

/**
 * Fetches a single operator strictly inside its own tenant RLS context.
 */
export async function getOperatorById(
  operatorId: string,
  pool: Pool = getPool(),
): Promise<OperatorRecord | null> {
  const parsed = uuidSchema.safeParse(operatorId);
  if (!parsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }

  return withTenantTransaction(
    pool,
    { operatorId: parsed.data, userRole: 'OPERATOR_ADMIN', readOnly: true },
    async (client) => {
      const res = await client.query<DbOperatorRow>(
        `SELECT id, name, slug, gst_number, domain, settings_json, created_at
         FROM operators
         WHERE id = $1`,
        [parsed.data],
      );
      return res.rows[0] ? mapOperatorRow(res.rows[0]) : null;
    },
  );
}

/**
 * Creates a new operator tenant + initial OPERATOR_ADMIN user atomically.
 */
export async function createOperatorTenant(
  input: CreateOperatorInput,
  pool: Pool = getPool(),
): Promise<OperatorRecord> {
  const parsed = createOperatorSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Invalid operator details', {
      issues: parsed.error.issues,
    });
  }
  const data = parsed.data;
  const defaultSettings: OperatorSettings = {
    gst_rate_pct: 5,
    default_lock_ttl_seconds: 300,
    enforce_male_adjacency: false,
    weekend_days: [0, 6],
    currency: 'INR',
  };

  return withTenantTransaction(
    pool,
    { operatorId: '', userRole: 'SUPER_ADMIN' },
    async (client) => {
      try {
        const res = await client.query<DbOperatorRow>(
          `INSERT INTO operators (name, slug, gst_number, settings_json)
           VALUES ($1, $2, $3, $4::jsonb)
           RETURNING id, name, slug, gst_number, domain, settings_json, created_at`,
          [
            data.name,
            data.slug,
            data.gstNumber ?? null,
            JSON.stringify(defaultSettings),
          ],
        );
        const op = mapOperatorRow(res.rows[0]);

        await client.query(
          `INSERT INTO users (
            operator_id, role, full_name, phone, wallet_balance, credit_limit, commission_pct, is_active
          ) VALUES ($1, 'OPERATOR_ADMIN', $2, '9000000000', 0.00, 0.00, 0.00, true)`,
          [op.id, `${op.name} Admin`],
        );

        return op;
      } catch (err: unknown) {
        const pgCode = (err as { code?: string })?.code;
        if (pgCode === '23505') {
          throw new DuplicateOperatorSlugError(data.slug);
        }
        throw err;
      }
    },
  );
}
