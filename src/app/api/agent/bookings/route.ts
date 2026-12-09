import { NextRequest, NextResponse } from 'next/server';
import { confirmBooking } from '@/lib/engine';
import {
  agentSessionErrorResponse,
  apiErrorResponse,
} from '@/lib/http/api-response';
import {
  getAgentSummaryById,
  getBookingDetailById,
  searchBookings,
} from '@/lib/services';
import { resolveAgentPortalSession } from '@/lib/tenant/agent-session';
import {
  agentConfirmBookingRequestSchema,
  searchBookingsQuerySchema,
} from '@/lib/validation';

export async function GET(request: NextRequest) {
  const agentSession = await resolveAgentPortalSession();
  if (agentSession.status !== 'ready') {
    return agentSessionErrorResponse(agentSession);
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
      operatorId: agentSession.tenant.operatorId,
      query: parsed.data,
      bookedByUserId: agentSession.agent.id,
      userId: agentSession.agent.id,
      userRole: 'AGENT',
    });

    return NextResponse.json({ bookings });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: Request) {
  const agentSession = await resolveAgentPortalSession();
  if (agentSession.status !== 'ready') {
    return agentSessionErrorResponse(agentSession);
  }

  try {
    const body: unknown = await request.json();
    const parsed = agentConfirmBookingRequestSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error:
            parsed.error.issues[0]?.message ?? 'Agent booking confirmation payload invalid',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const confirmation = await confirmBooking({
      operatorId: agentSession.tenant.operatorId,
      tripId: parsed.data.tripId,
      fromStopIndex: parsed.data.fromStopIndex,
      toStopIndex: parsed.data.toStopIndex,
      bookedByUserId: agentSession.agent.id,
      bookedByUserRole: 'AGENT',
      channel: 'AGENT',
      paymentMode: 'WALLET',
      passengers: parsed.data.passengers,
      lockIds: parsed.data.lockIds,
    });

    const [bookingDetail, updatedAgent] = await Promise.all([
      getBookingDetailById({
        operatorId: agentSession.tenant.operatorId,
        bookingId: confirmation.booking.id,
        userId: agentSession.agent.id,
        userRole: 'AGENT',
      }),
      getAgentSummaryById({
        operatorId: agentSession.tenant.operatorId,
        agentId: agentSession.agent.id,
        userId: agentSession.agent.id,
        userRole: 'AGENT',
      }),
    ]);

    return NextResponse.json(
      { confirmation, bookingDetail, agent: updatedAgent ?? agentSession.agent },
      { status: 201 },
    );
  } catch (err) {
    return apiErrorResponse(err);
  }
}
