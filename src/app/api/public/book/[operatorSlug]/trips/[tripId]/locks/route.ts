import { NextResponse } from 'next/server';
import { acquireSeatLock } from '@/lib/engine';
import { apiErrorResponse } from '@/lib/http/api-response';
import { parseJsonBodyStrict } from '@/lib/http/gds-route';
import {
  getPublicOperatorBySlug,
  releaseD2cLocksByIds,
  resolveChannelActorUser,
} from '@/lib/services';
import {
  d2cAcquireLockRequestSchema,
  d2cReleaseLockRequestSchema,
  uuidSchema,
} from '@/lib/validation';

export async function POST(
  request: Request,
  { params }: { params: Promise<{ operatorSlug: string; tripId: string }> },
) {
  try {
    const { operatorSlug, tripId } = await params;
    const operator = await getPublicOperatorBySlug(operatorSlug);
    if (!operator) {
      return NextResponse.json(
        { error: 'Operator storefront not found', code: 'OPERATOR_NOT_FOUND' },
        { status: 404 },
      );
    }

    const tripParsed = uuidSchema.safeParse(tripId);
    if (!tripParsed.success) {
      return NextResponse.json(
        { error: 'Invalid trip identifier', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const body = await parseJsonBodyStrict(request);
    const parsed = d2cAcquireLockRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid seat lock payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const actor = await resolveChannelActorUser({
      operatorId: operator.id,
      channel: 'D2C',
    });

    const locks = await acquireSeatLock({
      operatorId: operator.id,
      tripId: tripParsed.data,
      seatCodes: parsed.data.seatCodes,
      fromStopIndex: parsed.data.fromStopIndex,
      toStopIndex: parsed.data.toStopIndex,
      userId: actor.id,
      userRole: actor.role,
      ttlSeconds: 300,
      passengerGenders: parsed.data.passengerGenders,
    });

    return NextResponse.json(
      {
        locks: locks.map((lock) => ({
          id: lock.id,
          seatCode: lock.seatCode,
          fromStopIndex: lock.fromStopIndex,
          toStopIndex: lock.toStopIndex,
          expiresAt: lock.expiresAt,
        })),
        expiresInSeconds: 300,
      },
      { status: 201 },
    );
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ operatorSlug: string; tripId: string }> },
) {
  try {
    const { operatorSlug } = await params;
    const operator = await getPublicOperatorBySlug(operatorSlug);
    if (!operator) {
      return NextResponse.json(
        { error: 'Operator storefront not found', code: 'OPERATOR_NOT_FOUND' },
        { status: 404 },
      );
    }

    const body = await parseJsonBodyStrict(request);
    const parsed = d2cReleaseLockRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'lockIds array is required',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const result = await releaseD2cLocksByIds({
      operatorId: operator.id,
      lockIds: parsed.data.lockIds,
    });

    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
