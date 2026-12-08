import { NextResponse } from 'next/server';
import { z } from 'zod';
import { shiftBookingSeat } from '@/lib/engine';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { getBookingDetailById } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

const shiftSeatBodySchema = z
  .object({
    fromSeatCode: z.string().trim().min(1).max(16),
    toSeatCode: z.string().trim().min(1).max(16),
  })
  .refine((v) => v.fromSeatCode !== v.toSeatCode, {
    message: 'New seat must be different from current seat',
    path: ['toSeatCode'],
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

    const body: unknown = await request.json();
    const parsedBody = shiftSeatBodySchema.safeParse(body);
    if (!parsedBody.success) {
      return NextResponse.json(
        {
          error: parsedBody.error.issues[0]?.message ?? 'Invalid shift seat payload',
          code: 'VALIDATION_ERROR',
          issues: parsedBody.error.issues,
        },
        { status: 400 },
      );
    }

    const shift = await shiftBookingSeat({
      operatorId: session.operatorId,
      bookingId: parsedId.data,
      fromSeatCode: parsedBody.data.fromSeatCode,
      toSeatCode: parsedBody.data.toSeatCode,
      actorUserId: session.userId,
      actorUserRole: session.userRole,
    });

    const bookingDetail = await getBookingDetailById({
      operatorId: session.operatorId,
      bookingId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json({ shift, bookingDetail });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
