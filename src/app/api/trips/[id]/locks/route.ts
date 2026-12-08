import { NextResponse } from 'next/server';
import { acquireSeatLock } from '@/lib/engine';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { releaseOwnSeatLocks } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import {
  posLockRequestSchema,
  posReleaseLockRequestSchema,
  uuidSchema,
} from '@/lib/validation';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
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
      operatorId: session.operatorId,
      tripId: parsedId.data,
      seatCodes: parsed.data.seatCodes,
      fromStopIndex: parsed.data.fromStopIndex,
      toStopIndex: parsed.data.toStopIndex,
      userId: session.userId,
      userRole: session.userRole,
      passengerGenders: parsed.data.passengerGenders,
    });

    return NextResponse.json(
      { locks, currentUserId: session.userId },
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
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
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
      operatorId: session.operatorId,
      tripId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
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
