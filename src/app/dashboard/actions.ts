'use server';

import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { toActionError, type ActionResult } from '@/lib/http/api-response';
import {
  createOperatorTenant,
  deleteCoachLayout,
  deleteRoute,
  getOperatorById,
  saveCoachLayout,
  saveFareMatrix,
  saveRouteWithStops,
  toggleRouteActive,
  type CoachLayoutRecord,
  type OperatorRecord,
  type RouteWithStopsRecord,
  type SavedFareRow,
} from '@/lib/services';
import {
  ACTIVE_OPERATOR_COOKIE,
  invalidateTenantSessionCache,
  resolveTenantSession,
} from '@/lib/tenant/session';
import {
  createOperatorSchema,
  saveCoachLayoutSchema,
  saveFareMatrixSchema,
  saveRouteSchema,
  uuidSchema,
  type CreateOperatorInput,
  type SaveCoachLayoutInput,
  type SaveFareMatrixInput,
  type SaveRouteInput,
} from '@/lib/validation';

async function requireReadySession() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    throw new Error(
      session.status === 'db_unconfigured'
        ? 'Database is not configured (missing DATABASE_URL)'
        : session.status === 'db_error'
          ? session.errorMessage
          : session.status === 'no_operators'
            ? 'No operator tenant found. Create an operator first.'
            : 'Unauthorized session',
    );
  }
  return session;
}

export async function switchActiveOperatorAction(
  operatorId: string,
): Promise<ActionResult<OperatorRecord>> {
  try {
    const parsedId = uuidSchema.safeParse(operatorId);
    if (!parsedId.success) {
      return { ok: false, error: 'Invalid operator ID', code: 'VALIDATION_ERROR' };
    }

    const session = await resolveTenantSession();
    if (session.status === 'ready' && !session.canSwitchOperator) {
      return {
        ok: false,
        error: 'Your authenticated session is locked to a single operator tenant',
        code: 'TENANT_LOCKED',
      };
    }

    const operator = await getOperatorById(parsedId.data);
    if (!operator) {
      return { ok: false, error: 'Operator tenant not found', code: 'NOT_FOUND' };
    }

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_OPERATOR_COOKIE, operator.id, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
    });
    invalidateTenantSessionCache();

    revalidatePath('/dashboard', 'layout');
    return { ok: true, data: operator };
  } catch (err) {
    return toActionError(err);
  }
}

export async function createOperatorAction(
  input: CreateOperatorInput,
): Promise<ActionResult<OperatorRecord>> {
  try {
    const session = await resolveTenantSession();
    if (session.status === 'db_unconfigured' || session.status === 'db_error') {
      return { ok: false, error: 'Database connection is unavailable' };
    }
    if (session.status === 'unauthenticated') {
      return { ok: false, error: 'Authentication required' };
    }
    if (session.status === 'ready' && !session.canSwitchOperator) {
      return { ok: false, error: 'Insufficient permissions to create an operator' };
    }

    const parsed = createOperatorSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Invalid operator details',
        code: 'VALIDATION_ERROR',
        issues: parsed.error.issues,
      };
    }

    const created = await createOperatorTenant(parsed.data);
    invalidateTenantSessionCache();

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_OPERATOR_COOKIE, created.id, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
    });

    revalidatePath('/dashboard', 'layout');
    return { ok: true, data: created };
  } catch (err) {
    return toActionError(err);
  }
}

export async function saveCoachLayoutAction(
  input: SaveCoachLayoutInput,
): Promise<ActionResult<CoachLayoutRecord>> {
  try {
    const session = await requireReadySession();
    const parsed = saveCoachLayoutSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Coach layout validation failed',
        code: 'VALIDATION_ERROR',
        issues: parsed.error.issues,
      };
    }

    const saved = await saveCoachLayout({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    revalidatePath('/dashboard/layouts');
    revalidatePath('/dashboard/routes');
    return { ok: true, data: saved };
  } catch (err) {
    return toActionError(err);
  }
}

export async function deleteCoachLayoutAction(
  layoutId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await requireReadySession();
    const parsed = uuidSchema.safeParse(layoutId);
    if (!parsed.success) {
      return { ok: false, error: 'Invalid layout ID', code: 'VALIDATION_ERROR' };
    }

    const result = await deleteCoachLayout({
      operatorId: session.operatorId,
      layoutId: parsed.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    revalidatePath('/dashboard/layouts');
    revalidatePath('/dashboard/routes');
    return { ok: true, data: result };
  } catch (err) {
    return toActionError(err);
  }
}

export async function saveRouteAction(
  input: SaveRouteInput,
): Promise<ActionResult<RouteWithStopsRecord>> {
  try {
    const session = await requireReadySession();
    const parsed = saveRouteSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Route validation failed',
        code: 'VALIDATION_ERROR',
        issues: parsed.error.issues,
      };
    }

    const saved = await saveRouteWithStops({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    revalidatePath('/dashboard/routes');
    revalidatePath(`/dashboard/routes/${saved.id}/fares`);
    return { ok: true, data: saved };
  } catch (err) {
    return toActionError(err);
  }
}

export async function toggleRouteActiveAction(
  routeId: string,
  isActive: boolean,
): Promise<ActionResult<{ id: string; isActive: boolean }>> {
  try {
    const session = await requireReadySession();
    const parsedId = uuidSchema.safeParse(routeId);
    if (!parsedId.success) {
      return { ok: false, error: 'Invalid route ID', code: 'VALIDATION_ERROR' };
    }

    const updated = await toggleRouteActive({
      operatorId: session.operatorId,
      routeId: parsedId.data,
      isActive: Boolean(isActive),
      userId: session.userId,
      userRole: session.userRole,
    });

    revalidatePath('/dashboard/routes');
    revalidatePath(`/dashboard/routes/${parsedId.data}/fares`);
    return { ok: true, data: updated };
  } catch (err) {
    return toActionError(err);
  }
}

export async function deleteRouteAction(
  routeId: string,
): Promise<ActionResult<{ deletedId: string }>> {
  try {
    const session = await requireReadySession();
    const parsedId = uuidSchema.safeParse(routeId);
    if (!parsedId.success) {
      return { ok: false, error: 'Invalid route ID', code: 'VALIDATION_ERROR' };
    }

    const res = await deleteRoute({
      operatorId: session.operatorId,
      routeId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    revalidatePath('/dashboard/routes');
    return { ok: true, data: res };
  } catch (err) {
    return toActionError(err);
  }
}

export async function saveFareMatrixAction(
  input: SaveFareMatrixInput,
): Promise<ActionResult<SavedFareRow[]>> {
  try {
    const session = await requireReadySession();
    const parsed = saveFareMatrixSchema.safeParse(input);
    if (!parsed.success) {
      return {
        ok: false,
        error: parsed.error.issues[0]?.message ?? 'Fare matrix validation failed',
        code: 'VALIDATION_ERROR',
        issues: parsed.error.issues,
      };
    }

    const saved = await saveFareMatrix({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    revalidatePath(`/dashboard/routes/${parsed.data.routeId}/fares`);
    revalidatePath('/dashboard/routes');
    return { ok: true, data: saved };
  } catch (err) {
    return toActionError(err);
  }
}
