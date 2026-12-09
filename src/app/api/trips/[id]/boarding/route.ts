import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { getCrewTripManifest, togglePassengerBoarding } from '@/lib/services';
import { isCrewAccessRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';
import { crewBoardingToggleSchema, uuidSchema } from '@/lib/validation';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }
  if (!isCrewAccessRole(session.userRole)) {
    return NextResponse.json(
      { error: 'Crew or operator access required', code: 'FORBIDDEN_ROLE' },
      { status: 403 },
    );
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

    const manifest = await getCrewTripManifest({
      operatorId: session.operatorId,
      tripId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });
    if (!manifest) {
      return NextResponse.json(
        { error: 'Trip not found', code: 'TRIP_NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ manifest });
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
  if (!isCrewAccessRole(session.userRole)) {
    return NextResponse.json(
      { error: 'Crew or operator access required', code: 'FORBIDDEN_ROLE' },
      { status: 403 },
    );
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
    const parsed = crewBoardingToggleSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid boarding toggle payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const boarding = await togglePassengerBoarding({
      operatorId: session.operatorId,
      tripId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    return NextResponse.json({ boarding });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
