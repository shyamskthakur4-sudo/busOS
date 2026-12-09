import { NextRequest, NextResponse } from 'next/server';
import { getTripAvailability } from '@/lib/engine';
import {
  agentSessionErrorResponse,
  apiErrorResponse,
} from '@/lib/http/api-response';
import { resolveAgentPortalSession } from '@/lib/tenant/agent-session';
import { uuidSchema } from '@/lib/validation';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const agentSession = await resolveAgentPortalSession();
  if (agentSession.status !== 'ready') {
    return agentSessionErrorResponse(agentSession);
  }

  try {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: 'Invalid trip ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const sp = request.nextUrl.searchParams;
    const fromStopIndex = Number(sp.get('fromStopIndex') ?? 0);
    const toStopIndex = Number(sp.get('toStopIndex') ?? 1);

    const availability = await getTripAvailability({
      operatorId: agentSession.tenant.operatorId,
      tripId: parsedId.data,
      fromStopIndex,
      toStopIndex,
      userId: agentSession.agent.id,
      userRole: 'AGENT',
    });

    return NextResponse.json({
      availability,
      currentUserId: agentSession.agent.id,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
