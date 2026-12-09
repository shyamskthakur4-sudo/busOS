import { NextResponse } from 'next/server';
import { z } from 'zod';
import { cancelBooking } from '@/lib/engine';
import {
  agentSessionErrorResponse,
  apiErrorResponse,
} from '@/lib/http/api-response';
import { getAgentSummaryById, getBookingDetailById } from '@/lib/services';
import { resolveAgentPortalSession } from '@/lib/tenant/agent-session';
import { uuidSchema } from '@/lib/validation';

const cancelBodySchema = z.object({
  seatCodes: z
    .array(z.string().trim().min(1).max(16))
    .min(1)
    .max(12)
    .refine((codes) => new Set(codes).size === codes.length, {
      message: 'seatCodes must not contain duplicates',
    })
    .optional(),
  reason: z.string().trim().max(240).optional(),
});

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
        { error: 'Invalid booking ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const existing = await getBookingDetailById({
      operatorId: agentSession.tenant.operatorId,
      bookingId: parsedId.data,
      userId: agentSession.agent.id,
      userRole: 'AGENT',
    });
    if (!existing) {
      return NextResponse.json(
        { error: 'Booking not found', code: 'BOOKING_NOT_FOUND' },
        { status: 404 },
      );
    }
    if (
      existing.bookedByUserId !== agentSession.agent.id ||
      existing.channel !== 'AGENT'
    ) {
      return NextResponse.json(
        {
          error: 'Agents can only cancel bookings belonging to their own account',
          code: 'FORBIDDEN_ROLE',
        },
        { status: 403 },
      );
    }

    const body: unknown = await request.json().catch(() => ({}));
    const parsedBody = cancelBodySchema.safeParse(body ?? {});
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error: parsedBody.error.issues[0]?.message ?? 'Invalid cancel payload',
          code: 'VALIDATION_ERROR',
          issues: parsedBody.error.issues,
        },
        { status: 400 },
      );
    }

    const cancellation = await cancelBooking({
      operatorId: agentSession.tenant.operatorId,
      bookingId: parsedId.data,
      seatCodes: parsedBody.data.seatCodes,
      actorUserId: agentSession.agent.id,
      actorUserRole: 'AGENT',
      reason: parsedBody.data.reason,
    });

    const [bookingDetail, updatedAgent] = await Promise.all([
      getBookingDetailById({
        operatorId: agentSession.tenant.operatorId,
        bookingId: parsedId.data,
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

    return NextResponse.json({
      cancellation,
      bookingDetail,
      agent: updatedAgent ?? agentSession.agent,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
