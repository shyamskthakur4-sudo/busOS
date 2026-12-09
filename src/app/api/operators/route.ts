import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { createOperatorTenant, listOperatorsDirectory } from '@/lib/services';
import {
  ACTIVE_OPERATOR_COOKIE,
  invalidateTenantSessionCache,
  resolveTenantSession,
} from '@/lib/tenant/session';
import { createOperatorSchema } from '@/lib/validation';

export async function GET() {
  const session = await resolveTenantSession();
  if (session.status === 'db_unconfigured' || session.status === 'db_error') {
    return NextResponse.json(
      { error: 'Database unavailable', code: session.status },
      { status: 503 },
    );
  }
  if (session.status === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  try {
    const operators =
      session.status === 'ready'
        ? session.availableOperators
        : await listOperatorsDirectory();
    return NextResponse.json({
      activeOperatorId: session.status === 'ready' ? session.operatorId : null,
      operators,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  const session = await resolveTenantSession();
  if (session.status === 'db_unconfigured' || session.status === 'db_error') {
    return NextResponse.json({ error: 'Database unavailable' }, { status: 503 });
  }
  if (session.status === 'unauthenticated') {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  if (session.status === 'ready' && !session.canSwitchOperator) {
    return NextResponse.json(
      { error: 'Tenant locked session cannot create operators' },
      { status: 403 },
    );
  }

  try {
    const body: unknown = await request.json();
    const parsed = createOperatorSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid operator payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const operator = await createOperatorTenant(parsed.data);
    invalidateTenantSessionCache();
    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_OPERATOR_COOKIE, operator.id, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
    });

    return NextResponse.json({ operator }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
