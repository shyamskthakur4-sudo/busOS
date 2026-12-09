import { NextRequest, NextResponse } from 'next/server';
import { confirmBooking } from '@/lib/engine';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { getBookingDetailById, searchBookings } from '@/lib/services';
import { isCounterPosRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';
import {
  posConfirmBookingRequestSchema,
  searchBookingsQuerySchema,
} from '@/lib/validation';

export async function GET(request: NextRequest) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }

  try {
    const sp = request.nextUrl.searchParams;
    const parsed = searchBookingsQuerySchema.safeParse({
      pnr: sp.get('pnr')?.trim() || undefined,
      phone: sp.get('phone')?.trim() || undefined,
      travelDate: sp.get('travelDate')?.trim() || undefined,
      status: sp.get('status')?.trim() || undefined,
      tripId: sp.get('tripId')?.trim() || undefined,
      limit: sp.get('limit') ? Number(sp.get('limit')) : undefined,
    });

    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid booking search query',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const bookings = await searchBookings({
      operatorId: session.operatorId,
      query: parsed.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json({ bookings });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }
  if (!isCounterPosRole(session.userRole)) {
    return NextResponse.json(
      {
        error: 'Counter POS booking requires counter or operator staff privileges',
        code: 'FORBIDDEN_ROLE',
      },
      { status: 403 },
    );
  }

  try {
    const body: unknown = await request.json();
    const parsed = posConfirmBookingRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Booking confirmation payload invalid',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const confirmation = await confirmBooking({
      operatorId: session.operatorId,
      tripId: parsed.data.tripId,
      fromStopIndex: parsed.data.fromStopIndex,
      toStopIndex: parsed.data.toStopIndex,
      bookedByUserId: session.userId,
      bookedByUserRole: session.userRole,
      channel: 'COUNTER',
      paymentMode: parsed.data.paymentMode,
      passengers: parsed.data.passengers,
      lockIds: parsed.data.lockIds,
    });

    const bookingDetail = await getBookingDetailById({
      operatorId: session.operatorId,
      bookingId: confirmation.booking.id,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json(
      { confirmation, bookingDetail },
      { status: 201 },
    );
  } catch (err) {
    return apiErrorResponse(err);
  }
}
