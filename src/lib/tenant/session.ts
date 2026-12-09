import { cookies } from 'next/headers';
import { connection } from 'next/server';
import { cache } from 'react';
import type { UserRole } from '@/lib/engine/types';
import {
  listOperatorsDirectory,
  verifyOperatorAndResolveActingUser,
  type ActingOperatorUser,
  type OperatorRecord,
} from '@/lib/services/operators';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';

export const ACTIVE_OPERATOR_COOKIE = 'busos_operator_id';

const SESSION_CACHE_TTL_MS = 30_000;
const globalForSessionCache = globalThis as typeof globalThis & {
  __busosTenantSessionCache?: Map<
    string,
    { state: Extract<TenantSessionState, { status: 'ready' }>; expiresAt: number }
  >;
};

function getSessionCache() {
  if (!globalForSessionCache.__busosTenantSessionCache) {
    globalForSessionCache.__busosTenantSessionCache = new Map();
  }
  return globalForSessionCache.__busosTenantSessionCache;
}

export function invalidateTenantSessionCache(): void {
  globalForSessionCache.__busosTenantSessionCache?.clear();
}

export type TenantSessionState =
  | {
      status: 'ready';
      operatorId: string;
      operator: OperatorRecord;
      availableOperators: OperatorRecord[];
      canSwitchOperator: boolean;
      userId: string;
      actingUser: ActingOperatorUser;
      userRole: UserRole;
    }
  | {
      status: 'db_unconfigured';
    }
  | {
      status: 'db_error';
      errorMessage: string;
    }
  | {
      status: 'unauthenticated';
    }
  | {
      status: 'no_operators';
      availableOperators: OperatorRecord[];
    };

function hasDatabaseConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

function hasRealSupabaseConfig(): boolean {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!url || !anonKey) return false;
  if (url === 'https://your-project.supabase.co' || anonKey === 'your-anon-key') {
    return false;
  }
  return url.startsWith('http://') || url.startsWith('https://');
}

const VALID_ROLES = new Set<UserRole>([
  'SUPER_ADMIN',
  'OPERATOR_ADMIN',
  'BRANCH_MANAGER',
  'COUNTER_CLERK',
  'AGENT',
  'CREW',
]);

function normalizeUserRole(raw: unknown, fallback: UserRole = 'OPERATOR_ADMIN'): UserRole {
  if (typeof raw === 'string' && VALID_ROLES.has(raw as UserRole)) {
    return raw as UserRole;
  }
  return fallback;
}

/**
 * Resolves the active multi-tenant operator session on the server.
 * Wrapped in React `cache()` so layouts and pages share a single resolution per HTTP request.
 * Must be called inside a `<Suspense>` boundary (for Cache Components compatibility),
 * Server Action, or Route Handler.
 */
export const resolveTenantSession = cache(
  async (): Promise<TenantSessionState> => {
    await connection();

    if (!hasDatabaseConfigured()) {
      return { status: 'db_unconfigured' };
    }

    const cookieStore = await cookies();
    const rawCookieOpId = cookieStore.get(ACTIVE_OPERATOR_COOKIE)?.value;
    const parsedCookieOpId = uuidSchema.safeParse(rawCookieOpId);
    const cookieOperatorId = parsedCookieOpId.success ? parsedCookieOpId.data : null;

    const envDefaultOpId = uuidSchema.safeParse(
      process.env.BUSOS_DEFAULT_OPERATOR_ID?.trim(),
    );
    const defaultOperatorId = envDefaultOpId.success ? envDefaultOpId.data : null;

    let authUserId: string | undefined;
    let authRole: UserRole | undefined;
    let authOperatorId: string | null = null;
    let supabaseActive = false;

    if (hasRealSupabaseConfig()) {
      try {
        const supabase = await createSupabaseServerClient();
        const { data } = await supabase.auth.getUser();
        if (data.user) {
          supabaseActive = true;
          authUserId = data.user.id;
          authRole = normalizeUserRole(
            data.user.app_metadata?.user_role,
            'OPERATOR_ADMIN',
          );
          const claimOpId = uuidSchema.safeParse(data.user.app_metadata?.operator_id);
          if (claimOpId.success) {
            authOperatorId = claimOpId.data;
          }
        } else if (
          process.env.NODE_ENV === 'production' &&
          process.env.BUSOS_ALLOW_UNAUTHENTICATED_ADMIN !== 'true'
        ) {
          return { status: 'unauthenticated' };
        }
      } catch {
        // Fall through if Supabase client fails in local/offline env
      }
    }

    try {
      const cacheKey = `${cookieOperatorId ?? 'default'}:${authUserId ?? 'anon'}:${authOperatorId ?? 'none'}:${authRole ?? 'none'}`;
      if (process.env.NODE_ENV !== 'test') {
        const cached = getSessionCache().get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          return cached.state;
        }
      }

      // Non-super-admin Supabase authenticated users are strictly locked to their JWT operator_id
      if (supabaseActive && authRole !== 'SUPER_ADMIN' && authOperatorId) {
        const effectiveRole = authRole ?? 'OPERATOR_ADMIN';
        const verified = await verifyOperatorAndResolveActingUser({
          operatorId: authOperatorId,
          preferredUserId: authUserId,
          userRole: effectiveRole,
        });
        if (!verified.operator || !verified.actingUser) {
          return { status: 'unauthenticated' };
        }
        const readyState: Extract<TenantSessionState, { status: 'ready' }> = {
          status: 'ready',
          operatorId: verified.operator.id,
          operator: verified.operator,
          availableOperators: [verified.operator],
          canSwitchOperator: false,
          userId: verified.actingUser.id,
          actingUser: verified.actingUser,
          userRole: effectiveRole,
        };
        if (process.env.NODE_ENV !== 'test') {
          getSessionCache().set(cacheKey, {
            state: readyState,
            expiresAt: Date.now() + SESSION_CACHE_TTL_MS,
          });
        }
        return readyState;
      }

      const availableOperators = await listOperatorsDirectory();
      if (availableOperators.length === 0) {
        return { status: 'no_operators', availableOperators: [] };
      }

      const preferredId =
        cookieOperatorId ??
        (authRole === 'SUPER_ADMIN' ? authOperatorId : null) ??
        defaultOperatorId;

      const matched =
        (preferredId
          ? availableOperators.find((op) => op.id === preferredId)
          : undefined) ?? availableOperators[0];

      const effectiveRole =
        authRole === 'SUPER_ADMIN' ? 'OPERATOR_ADMIN' : (authRole ?? 'OPERATOR_ADMIN');

      // Verify under strict tenant-scoped RLS context & resolve acting user in a single transaction
      const verified = await verifyOperatorAndResolveActingUser({
        operatorId: matched.id,
        preferredUserId: authUserId,
        userRole: effectiveRole,
      });
      if (!verified.operator || !verified.actingUser) {
        return { status: 'no_operators', availableOperators };
      }

      const readyState: Extract<TenantSessionState, { status: 'ready' }> = {
        status: 'ready',
        operatorId: verified.operator.id,
        operator: verified.operator,
        availableOperators,
        canSwitchOperator: true,
        userId: verified.actingUser.id,
        actingUser: verified.actingUser,
        userRole: effectiveRole,
      };
      if (process.env.NODE_ENV !== 'test') {
        getSessionCache().set(cacheKey, {
          state: readyState,
          expiresAt: Date.now() + SESSION_CACHE_TTL_MS,
        });
      }
      return readyState;
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : 'Unable to connect to PostgreSQL database';
      return { status: 'db_error', errorMessage: message };
    }
  },
);
