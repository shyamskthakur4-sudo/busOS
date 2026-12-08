import { NextResponse } from 'next/server';
import { z } from 'zod';
import { cancelBooking } from '@/lib/engine';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { getBookingDetailById } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

const cancelRequestBodySchema = z.object({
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
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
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

    const body: unknown = await request.json().catch(() => ({}));
    const parsedBody = cancelRequestBodySchema.safeParse(body ?? {});
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error: parsedBody.error.issues[0]?.message ?? 'Invalid cancel booking payload',
          code: 'VALIDATION_ERROR',
          issues: parsedBody.error.issues,
        },
        { status: 400 },
      );
    }

    const cancellation = await cancelBooking({
      operatorId: session.operatorId,
      bookingId: parsedId.data,
      seatCodes: parsedBody.data.seatCodes,
      actorUserId: session.userId,
      actorUserRole: session.userRole,
      reason: parsedBody.data.reason,
    });

    const bookingDetail = await getBookingDetailById({
      operatorId: session.operatorId,
      bookingId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json({ cancellation, bookingDetail });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
