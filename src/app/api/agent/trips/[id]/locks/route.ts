import { NextResponse } from 'next/server';
import { acquireSeatLock } from '@/lib/engine';
import {
  agentSessionErrorResponse,
  apiErrorResponse,
} from '@/lib/http/api-response';
import { releaseOwnSeatLocks } from '@/lib/services';
import { resolveAgentPortalSession } from '@/lib/tenant/agent-session';
import {
  posLockRequestSchema,
  posReleaseLockRequestSchema,
  uuidSchema,
} from '@/lib/validation';

export async function POST(
  request: Request,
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

    const body: unknown = await request.json();
    const parsed = posLockRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid lock request payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const locks = await acquireSeatLock({
      operatorId: agentSession.tenant.operatorId,
      tripId: parsedId.data,
      seatCodes: parsed.data.seatCodes,
      fromStopIndex: parsed.data.fromStopIndex,
      toStopIndex: parsed.data.toStopIndex,
      userId: agentSession.agent.id,
      userRole: 'AGENT',
      passengerGenders: parsed.data.passengerGenders,
    });

    return NextResponse.json(
      { locks, currentUserId: agentSession.agent.id },
      { status: 201 },
    );
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(
  request: Request,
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

    const body: unknown = await request.json();
    const parsed = posReleaseLockRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid release lock payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const result = await releaseOwnSeatLocks({
      operatorId: agentSession.tenant.operatorId,
      tripId: parsedId.data,
      userId: agentSession.agent.id,
      userRole: 'AGENT',
      lockIds: parsed.data.lockIds,
      seatCodes: parsed.data.seatCodes,
      fromStopIndex: parsed.data.fromStopIndex,
      toStopIndex: parsed.data.toStopIndex,
    });

    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
