import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { apiErrorResponse } from '@/lib/http/api-response';
import { getOperatorById } from '@/lib/services';
import {
  ACTIVE_OPERATOR_COOKIE,
  invalidateTenantSessionCache,
  resolveTenantSession,
} from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

export async function POST(request: Request) {
  const session = await resolveTenantSession();
  if (session.status === 'ready' && !session.canSwitchOperator) {
    return NextResponse.json(
      { error: 'Authenticated tenant session cannot switch operators' },
      { status: 403 },
    );
  }

  try {
    const body = (await request.json()) as { operatorId?: unknown };
    const parsedId = uuidSchema.safeParse(body?.operatorId);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: 'Invalid operatorId UUID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const operator = await getOperatorById(parsedId.data);
    if (!operator) {
      return NextResponse.json(
        { error: 'Operator not found', code: 'NOT_FOUND' },
        { status: 404 },
      );
    }

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_OPERATOR_COOKIE, operator.id, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
    });
    invalidateTenantSessionCache();

    return NextResponse.json({ operator });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
