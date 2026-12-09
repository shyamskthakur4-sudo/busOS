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
    max: 10,
    idleTimeoutMillis: 20_000,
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
    await client.query(
      context.readOnly
        ? 'BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY'
        : 'BEGIN ISOLATION LEVEL READ COMMITTED',
    );
    await client.query(
      `SELECT
        set_config('app.current_operator_id', $1, true),
        set_config('app.current_user_id', $2, true),
        set_config('app.current_user_role', $3, true)`,
      [context.operatorId, context.userId ?? '', context.userRole ?? ''],
    );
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
