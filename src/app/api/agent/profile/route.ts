import { NextResponse } from 'next/server';
import {
  agentSessionErrorResponse,
  apiErrorResponse,
} from '@/lib/http/api-response';
import { resolveAgentPortalSession } from '@/lib/tenant/agent-session';

export async function GET() {
  try {
    const agentSession = await resolveAgentPortalSession();
    if (agentSession.status !== 'ready') {
      return agentSessionErrorResponse(agentSession);
    }

    return NextResponse.json({
      agent: agentSession.agent,
      availableAgents: agentSession.availableAgents,
      canSwitchAgent: agentSession.canSwitchAgent,
      operator: agentSession.tenant.operator,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
