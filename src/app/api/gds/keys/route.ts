import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { createGdsApiKey, listGdsApiKeys } from '@/lib/services';
import { isOperatorManagerRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';
import { createGdsApiKeySchema } from '@/lib/validation';

export async function GET() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }
  if (!isOperatorManagerRole(session.userRole)) {
    return NextResponse.json(
      { error: 'Operator admin or branch manager role required', code: 'FORBIDDEN_ROLE' },
      { status: 403 },
    );
  }

  try {
    const keys = await listGdsApiKeys({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
    });
    return NextResponse.json({ keys });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }
  if (!isOperatorManagerRole(session.userRole)) {
    return NextResponse.json(
      { error: 'Operator admin or branch manager role required', code: 'FORBIDDEN_ROLE' },
      { status: 403 },
    );
  }

  try {
    const body: unknown = await request.json();
    const parsed = createGdsApiKeySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid API key details',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const result = await createGdsApiKey({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
