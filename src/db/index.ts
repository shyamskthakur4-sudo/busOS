import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { Pool, type PoolClient } from 'pg';
import * as schema from './schema';
import type { UserRole } from '@/lib/engine/types';

export type BusOSDatabase = NodePgDatabase<typeof schema>;

export interface TenantSessionContext {
  operatorId: string;
  userId?: string;
  userRole?: UserRole;
  readOnly?: boolean;
}

let singletonPool: Pool | null = null;
const globalForPg = globalThis as typeof globalThis & {
  __busosPgPool?: Pool;
  __busosPgUrl?: string;
};

export function getDatabaseUrl(): string {
  const url = process.env.DATABASE_URL;
  if (!url) {
    throw new Error(
      'DATABASE_URL environment variable is not configured. Set DATABASE_URL to connect to PostgreSQL.',
    );
  }
  return url;
}

export function createPool(connectionString = getDatabaseUrl()): Pool {
  const pool = new Pool({
    connectionString,
    max: 15,
    idleTimeoutMillis: 300_000,
    connectionTimeoutMillis: 15_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  });
  pool.on('error', () => {
    // Prevent unhandled idle socket errors from tearing down the dev server
  });
  return pool;
}

export function getPool(): Pool {
  const currentUrl = getDatabaseUrl();
  if (globalForPg.__busosPgPool && globalForPg.__busosPgUrl === currentUrl) {
    singletonPool = globalForPg.__busosPgPool;
    return singletonPool;
  }
  if (!singletonPool) {
    singletonPool = createPool(currentUrl);
    globalForPg.__busosPgPool = singletonPool;
    globalForPg.__busosPgUrl = currentUrl;
  }
  return singletonPool;
}

export function getDb(pool: Pool = getPool()): BusOSDatabase {
  return drizzle(pool, { schema });
}

const STRICT_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const VALID_TENANT_ROLES = new Set<string>([
  'SUPER_ADMIN',
  'OPERATOR_ADMIN',
  'BRANCH_MANAGER',
  'COUNTER_CLERK',
  'AGENT',
  'CREW',
]);

function isSafeContextToken(
  value: string,
  kind: 'uuid' | 'role',
): boolean {
  if (value === '') return true;
  return kind === 'uuid'
    ? STRICT_UUID_RE.test(value)
    : VALID_TENANT_ROLES.has(value);
}

/**
 * Executes a callback inside an ACID PostgreSQL transaction with transaction-local
 * Row-Level Security (RLS) claims bound via `set_config(..., is_local => true)`.
 *
 * Uses READ COMMITTED isolation so transactions waiting on `SELECT ... FOR UPDATE`
 * always observe freshly committed rows once the row lock is granted.
 */
export async function withTenantTransaction<T>(
  pool: Pool,
  context: TenantSessionContext,
  fn: (client: PoolClient, db: BusOSDatabase) => Promise<T>,
): Promise<T> {
  let client: PoolClient;
  try {
    client = await pool.connect();
  } catch (connectErr) {
    // Retry once when pool hands out/races a stale idle socket
    const msg = connectErr instanceof Error ? connectErr.message : '';
    if (/timeout|terminated|reset|closed/i.test(msg)) {
      client = await pool.connect();
    } else {
      throw connectErr;
    }
  }
  try {
    const beginSql = context.readOnly
      ? 'BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY'
      : 'BEGIN ISOLATION LEVEL READ COMMITTED';
    const opId = context.operatorId;
    const uId = context.userId ?? '';
    const uRole = context.userRole ?? '';

    // Combine BEGIN + transaction-local set_config into a single network round-trip
    // whenever all 3 claims pass strict UUID/enum validation.
    if (
      isSafeContextToken(opId, 'uuid') &&
      isSafeContextToken(uId, 'uuid') &&
      isSafeContextToken(uRole, 'role')
    ) {
      await client.query(
        `${beginSql}; SELECT set_config('app.current_operator_id', '${opId}', true), set_config('app.current_user_id', '${uId}', true), set_config('app.current_user_role', '${uRole}', true);`,
      );
    } else {
      await client.query(beginSql);
      await client.query(
        `SELECT
          set_config('app.current_operator_id', $1, true),
          set_config('app.current_user_id', $2, true),
          set_config('app.current_user_role', $3, true)`,
        [opId, uId, uRole],
      );
    }
    const txDb = drizzle(client, { schema });
    const result = await fn(client, txDb);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      // Ignore secondary rollback error; propagate original failure
    }
    throw error;
  } finally {
    client.release();
  }
}

export { schema };
