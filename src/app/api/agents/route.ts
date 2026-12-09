import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { createAgent, listAgentsWithSummary } from '@/lib/services';
import { isOperatorManagerRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';
import { createAgentSchema } from '@/lib/validation';

export async function GET() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }
  if (!isOperatorManagerRole(session.userRole)) {
    return NextResponse.json(
      { error: 'Operator admin or branch manager access required', code: 'FORBIDDEN_ROLE' },
      { status: 403 },
    );
  }

  try {
    const agents = await listAgentsWithSummary({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
    });
    return NextResponse.json({ agents });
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
      { error: 'Operator admin or branch manager access required', code: 'FORBIDDEN_ROLE' },
      { status: 403 },
    );
  }

  try {
    const body: unknown = await request.json();
    const parsed = createAgentSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid agent details',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const agent = await createAgent({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    return NextResponse.json({ agent }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
