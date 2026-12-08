import { cookies } from 'next/headers';
import { connection } from 'next/server';
import type { UserRole } from '@/lib/engine/types';
import {
  getOperatorById,
  listOperatorsDirectory,
  resolveActingOperatorUser,
  type ActingOperatorUser,
  type OperatorRecord,
} from '@/lib/services/operators';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { uuidSchema } from '@/lib/validation';

export const ACTIVE_OPERATOR_COOKIE = 'busos_operator_id';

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
 * Must be called inside a `<Suspense>` boundary (for Cache Components compatibility),
 * Server Action, or Route Handler.
 */
export async function resolveTenantSession(): Promise<TenantSessionState> {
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
    // Non-super-admin Supabase authenticated users are strictly locked to their JWT operator_id
    if (supabaseActive && authRole !== 'SUPER_ADMIN' && authOperatorId) {
      const operator = await getOperatorById(authOperatorId);
      if (!operator) {
        return { status: 'unauthenticated' };
      }
      const effectiveRole = authRole ?? 'OPERATOR_ADMIN';
      const actingUser = await resolveActingOperatorUser({
        operatorId: operator.id,
        preferredUserId: authUserId,
        userRole: effectiveRole,
      });
      return {
        status: 'ready',
        operatorId: operator.id,
        operator,
        availableOperators: [operator],
        canSwitchOperator: false,
        userId: actingUser.id,
        actingUser,
        userRole: effectiveRole,
      };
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

    // Verify under strict tenant-scoped RLS context (not SUPER_ADMIN)
    const verifiedOperator = await getOperatorById(matched.id);
    if (!verifiedOperator) {
      return { status: 'no_operators', availableOperators };
    }

    const effectiveRole =
      authRole === 'SUPER_ADMIN' ? 'OPERATOR_ADMIN' : (authRole ?? 'OPERATOR_ADMIN');
    const actingUser = await resolveActingOperatorUser({
      operatorId: verifiedOperator.id,
      preferredUserId: authUserId,
      userRole: effectiveRole,
    });

    return {
      status: 'ready',
      operatorId: verifiedOperator.id,
      operator: verifiedOperator,
      availableOperators,
      canSwitchOperator: true,
      userId: actingUser.id,
      actingUser,
      userRole: effectiveRole,
    };
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : 'Unable to connect to PostgreSQL database';
    return { status: 'db_error', errorMessage: message };
  }
}
