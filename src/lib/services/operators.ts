import { createHash } from 'node:crypto';
import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import { ValidationError } from '@/lib/engine/errors';
import type { BookingChannel, OperatorSettings, UserRole } from '@/lib/engine/types';
import { createOperatorSchema, uuidSchema, type CreateOperatorInput } from '@/lib/validation';
import { DuplicateOperatorSlugError } from './errors';

export interface ActingOperatorUser {
  id: string;
  fullName: string;
  role: UserRole;
}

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
 * Verifies tenant access under strict operator-scoped RLS AND resolves the active
 * staff user in a single `withTenantTransaction` (eliminating extra round-trips).
 */
export async function verifyOperatorAndResolveActingUser(
  context: {
    operatorId: string;
    preferredUserId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<{ operator: OperatorRecord | null; actingUser: ActingOperatorUser | null }> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }

  const preferredParsed = context.preferredUserId
    ? uuidSchema.safeParse(context.preferredUserId)
    : null;
  const preferredId =
    preferredParsed?.success ? preferredParsed.data : '00000000-0000-0000-0000-000000000000';

  const result = await withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: preferredParsed?.success ? preferredParsed.data : undefined,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
      readOnly: true,
    },
    async (client) => {
      const res = await client.query<
        DbOperatorRow & {
          user_id: string | null;
          user_full_name: string | null;
          user_role: UserRole | null;
        }
      >(
        `SELECT
          o.id,
          o.name,
          o.slug,
          o.gst_number,
          o.domain,
          o.settings_json,
          o.created_at,
          u.id AS user_id,
          u.full_name AS user_full_name,
          u.role AS user_role
         FROM operators o
         LEFT JOIN LATERAL (
           SELECT id, full_name, role
           FROM users
           WHERE operator_id = o.id
             AND is_active = true
             AND (
               id = $2::uuid
               OR role IN ('COUNTER_CLERK', 'BRANCH_MANAGER', 'OPERATOR_ADMIN')
             )
           ORDER BY
             CASE
               WHEN id = $2::uuid THEN 0
               WHEN role = 'COUNTER_CLERK' THEN 1
               WHEN role = 'BRANCH_MANAGER' THEN 2
               WHEN role = 'OPERATOR_ADMIN' THEN 3
               ELSE 4
             END,
             created_at ASC
           LIMIT 1
         ) u ON true
         WHERE o.id = $1`,
        [opParsed.data, preferredId],
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        operator: mapOperatorRow(row),
        actingUser:
          row.user_id && row.user_full_name && row.user_role
            ? {
                id: row.user_id,
                fullName: row.user_full_name,
                role: row.user_role,
              }
            : null,
      };
    },
  );

  if (!result) {
    return { operator: null, actingUser: null };
  }
  if (result.actingUser) {
    return { operator: result.operator, actingUser: result.actingUser };
  }
  const actingUser = await resolveActingOperatorUser(context, pool);
  return { operator: result.operator, actingUser };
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

/**
 * Resolves an active staff user inside the operator's tenant RLS boundary
 * (COUNTER_CLERK -> BRANCH_MANAGER -> OPERATOR_ADMIN), provisioning a default
 * COUNTER_CLERK row if a legacy operator has no active staff users yet.
 */
export async function resolveActingOperatorUser(
  context: {
    operatorId: string;
    preferredUserId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<ActingOperatorUser> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }

  const preferredParsed = context.preferredUserId
    ? uuidSchema.safeParse(context.preferredUserId)
    : null;
  const preferredId =
    preferredParsed?.success ? preferredParsed.data : '00000000-0000-0000-0000-000000000000';

  const existing = await withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: preferredParsed?.success ? preferredParsed.data : undefined,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
      readOnly: true,
    },
    async (client) => {
      const res = await client.query<{
        id: string;
        full_name: string;
        role: UserRole;
      }>(
        `SELECT id, full_name, role
         FROM users
         WHERE operator_id = $1
           AND is_active = true
           AND (
             id = $2::uuid
             OR role IN ('COUNTER_CLERK', 'BRANCH_MANAGER', 'OPERATOR_ADMIN')
           )
         ORDER BY
           CASE
             WHEN id = $2::uuid THEN 0
             WHEN role = 'COUNTER_CLERK' THEN 1
             WHEN role = 'BRANCH_MANAGER' THEN 2
             WHEN role = 'OPERATOR_ADMIN' THEN 3
             ELSE 4
           END,
           created_at ASC
         LIMIT 1`,
        [opParsed.data, preferredId],
      );
      return res.rows[0] ?? null;
    },
  );

  if (existing) {
    return {
      id: existing.id,
      fullName: existing.full_name,
      role: existing.role,
    };
  }

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const retryRes = await client.query<{
        id: string;
        full_name: string;
        role: UserRole;
      }>(
        `SELECT id, full_name, role
         FROM users
         WHERE operator_id = $1 AND is_active = true
         ORDER BY created_at ASC
         LIMIT 1`,
        [opParsed.data],
      );
      if (retryRes.rows[0]) {
        return {
          id: retryRes.rows[0].id,
          fullName: retryRes.rows[0].full_name,
          role: retryRes.rows[0].role,
        };
      }

      const inserted = await client.query<{
        id: string;
        full_name: string;
        role: UserRole;
      }>(
        `INSERT INTO users (
          operator_id, role, full_name, phone, wallet_balance, credit_limit, commission_pct, is_active
        ) VALUES ($1, 'COUNTER_CLERK', 'Counter Clerk', '9000000000', 0.00, 0.00, 0.00, true)
        RETURNING id, full_name, role`,
        [opParsed.data],
      );
      return {
        id: inserted.rows[0].id,
        fullName: inserted.rows[0].full_name,
        role: inserted.rows[0].role,
      };
    },
  );
}

export interface PublicOperatorProfile {
  id: string;
  name: string;
  slug: string;
  gstNumber: string | null;
  domain: string | null;
  settings: OperatorSettings;
}

/**
 * Resolves public-facing operator metadata by `slug` (for D2C storefront `/book/[operatorSlug]`).
 */
export async function getPublicOperatorBySlug(
  slug: string,
  pool: Pool = getPool(),
): Promise<PublicOperatorProfile | null> {
  const normalized = slug.trim().toLowerCase();
  if (!/^[a-z0-9-]+$/.test(normalized)) {
    return null;
  }

  return withTenantTransaction(
    pool,
    { operatorId: '', userRole: 'SUPER_ADMIN', readOnly: true },
    async (client) => {
      const res = await client.query<DbOperatorRow>(
        `SELECT id, name, slug, gst_number, domain, settings_json, created_at
         FROM operators
         WHERE lower(slug) = $1
         LIMIT 1`,
        [normalized],
      );
      const row = res.rows[0];
      if (!row) return null;
      return {
        id: row.id,
        name: row.name,
        slug: row.slug,
        gstNumber: row.gst_number,
        domain: row.domain,
        settings: row.settings_json ?? {},
      };
    },
  );
}

/**
 * Resolves (or lazily provisions under tenant RLS) a dedicated channel service actor
 * row in `users` for D2C storefront or GDS REST API reservations & double-entry ledger rows.
 */
export async function resolveChannelActorUser(
  context: {
    operatorId: string;
    channel: Extract<BookingChannel, 'D2C' | 'GDS_API'>;
  },
  pool: Pool = getPool(),
): Promise<ActingOperatorUser> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }

  const actorName =
    context.channel === 'D2C' ? 'D2C Online Storefront' : 'GDS API Gateway';

  const existing = await withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userRole: 'OPERATOR_ADMIN',
      readOnly: true,
    },
    async (client) => {
      const res = await client.query<{
        id: string;
        full_name: string;
        role: UserRole;
      }>(
        `SELECT id, full_name, role
         FROM users
         WHERE operator_id = $1
           AND is_active = true
           AND full_name = $2
           AND role IN ('COUNTER_CLERK', 'BRANCH_MANAGER', 'OPERATOR_ADMIN')
         ORDER BY created_at ASC
         LIMIT 1`,
        [opParsed.data, actorName],
      );
      return res.rows[0] ?? null;
    },
  );

  if (existing) {
    return {
      id: existing.id,
      fullName: existing.full_name,
      role: existing.role,
    };
  }

  const lockDigest = createHash('sha256')
    .update(`channel-actor:${opParsed.data}:${context.channel}`)
    .digest();
  const lockKey1 = lockDigest.readInt32BE(0);
  const lockKey2 = lockDigest.readInt32BE(4);

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userRole: 'OPERATOR_ADMIN',
    },
    async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [lockKey1, lockKey2]);

      const retryRes = await client.query<{
        id: string;
        full_name: string;
        role: UserRole;
      }>(
        `SELECT id, full_name, role
         FROM users
         WHERE operator_id = $1
           AND is_active = true
           AND full_name = $2
           AND role IN ('COUNTER_CLERK', 'BRANCH_MANAGER', 'OPERATOR_ADMIN')
         ORDER BY created_at ASC
         LIMIT 1`,
        [opParsed.data, actorName],
      );
      if (retryRes.rows[0]) {
        return {
          id: retryRes.rows[0].id,
          fullName: retryRes.rows[0].full_name,
          role: retryRes.rows[0].role,
        };
      }

      const inserted = await client.query<{
        id: string;
        full_name: string;
        role: UserRole;
      }>(
        `INSERT INTO users (
          operator_id, role, full_name, phone, wallet_balance, credit_limit, commission_pct, is_active
        ) VALUES ($1, 'COUNTER_CLERK', $2, '9000000000', 0.00, 0.00, 0.00, true)
        RETURNING id, full_name, role`,
        [opParsed.data, actorName],
      );
      return {
        id: inserted.rows[0].id,
        fullName: inserted.rows[0].full_name,
        role: inserted.rows[0].role,
      };
    },
  );
}
