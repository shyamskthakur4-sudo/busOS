import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { getTripPosDetail, updateTripDetails } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import { updateTripSchema, uuidSchema } from '@/lib/validation';

export async function GET(
  _request: Request,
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

    const detail = await getTripPosDetail({
      operatorId: session.operatorId,
      tripId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });
    if (!detail) {
      return NextResponse.json(
        { error: 'Trip not found', code: 'TRIP_NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({
      detail,
      currentUserId: session.userId,
      actingUser: session.actingUser,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(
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
    const parsed = updateTripSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid trip update payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const trip = await updateTripDetails({
      operatorId: session.operatorId,
      tripId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    return NextResponse.json({ trip });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
