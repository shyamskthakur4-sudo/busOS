import { NextRequest, NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import {
  bulkScheduleTrips,
  createTrip,
  listTripsWithOccupancy,
} from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import {
  bulkScheduleTripsSchema,
  createTripSchema,
  isoDateSchema,
  tripStatusSchema,
  uuidSchema,
} from '@/lib/validation';

export async function GET(request: NextRequest) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }

  try {
    const sp = request.nextUrl.searchParams;
    const rawDate = sp.get('travelDate')?.trim() || undefined;
    const rawStatus = sp.get('status')?.trim() || undefined;
    const rawRouteId = sp.get('routeId')?.trim() || undefined;

    let travelDate: string | undefined;
    if (rawDate) {
      const parsedDate = isoDateSchema.safeParse(rawDate);
      if (!parsedDate.success) {
        return NextResponse.json(
          { error: parsedDate.error.issues[0]?.message ?? 'Invalid travelDate', code: 'VALIDATION_ERROR' },
          { status: 400 },
        );
      }
      travelDate = parsedDate.data;
    }

    let status;
    if (rawStatus) {
      const parsedStatus = tripStatusSchema.safeParse(rawStatus);
      if (!parsedStatus.success) {
        return NextResponse.json(
          { error: 'Invalid trip status filter', code: 'VALIDATION_ERROR' },
          { status: 400 },
        );
      }
      status = parsedStatus.data;
    }

    let routeId: string | undefined;
    if (rawRouteId) {
      const parsedRoute = uuidSchema.safeParse(rawRouteId);
      if (!parsedRoute.success) {
        return NextResponse.json(
          { error: 'Invalid routeId filter', code: 'VALIDATION_ERROR' },
          { status: 400 },
        );
      }
      routeId = parsedRoute.data;
    }

    const trips = await listTripsWithOccupancy({
      operatorId: session.operatorId,
      travelDate,
      status,
      routeId,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json({ trips });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }

  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (body?.mode === 'BULK_7_DAYS') {
      const parsed = bulkScheduleTripsSchema.safeParse({
        routeId: body.routeId,
        startDate: body.startDate ?? body.travelDate,
        days: body.days ?? 7,
        busNumber: body.busNumber,
        driverName: body.driverName,
        driverPhone: body.driverPhone,
        status: body.status ?? 'SCHEDULED',
      });
      if (!parsed.success) {
        return NextResponse.json(
          {
            error: parsed.error.issues[0]?.message ?? 'Bulk schedule validation failed',
            code: 'VALIDATION_ERROR',
            issues: parsed.error.issues,
          },
          { status: 400 },
        );
      }

      const result = await bulkScheduleTrips({
        operatorId: session.operatorId,
        userId: session.userId,
        userRole: session.userRole,
        payload: parsed.data,
      });

      return NextResponse.json(result, { status: 201 });
    }

    const parsed = createTripSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Trip validation failed',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const trip = await createTrip({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    return NextResponse.json({ trip }, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
