import { cookies } from 'next/headers';
import { NextResponse } from 'next/server';
import { z } from 'zod';
import {
  agentSessionErrorResponse,
  apiErrorResponse,
} from '@/lib/http/api-response';
import { getAgentSummaryById } from '@/lib/services';
import {
  ACTIVE_AGENT_COOKIE,
  resolveAgentPortalSession,
} from '@/lib/tenant/agent-session';
import { uuidSchema } from '@/lib/validation';

const switchAgentBodySchema = z.object({
  agentId: uuidSchema,
});

export async function POST(request: Request) {
  try {
    const agentSession = await resolveAgentPortalSession();
    if (agentSession.status !== 'ready') {
      return agentSessionErrorResponse(agentSession);
    }
    if (!agentSession.canSwitchAgent) {
      return NextResponse.json(
        {
          error: 'Agent session is locked to your authenticated agent identity',
          code: 'AGENT_LOCKED',
        },
        { status: 403 },
      );
    }

    const body: unknown = await request.json();
    const parsed = switchAgentBodySchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: 'Invalid agentId UUID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const targetAgent = await getAgentSummaryById({
      operatorId: agentSession.tenant.operatorId,
      agentId: parsed.data.agentId,
      userId: agentSession.tenant.userId,
      userRole: agentSession.tenant.userRole,
    });
    if (!targetAgent || !targetAgent.isActive) {
      return NextResponse.json(
        { error: 'Active B2B agent not found for operator', code: 'USER_NOT_FOUND' },
        { status: 404 },
      );
    }

    const cookieStore = await cookies();
    cookieStore.set(ACTIVE_AGENT_COOKIE, targetAgent.id, {
      httpOnly: true,
      sameSite: 'lax',
      path: '/',
      secure: process.env.NODE_ENV === 'production',
    });

    return NextResponse.json({ agent: targetAgent });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
