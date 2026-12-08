import { NextRequest, NextResponse } from 'next/server';
import { getTripAvailability } from '@/lib/engine';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { resolveTenantSession } from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

export async function GET(
  request: NextRequest,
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

    const sp = request.nextUrl.searchParams;
    const fromStopIndex = Number(sp.get('fromStopIndex') ?? 0);
    const toStopIndex = Number(sp.get('toStopIndex') ?? 1);

    const availability = await getTripAvailability({
      operatorId: session.operatorId,
      tripId: parsedId.data,
      fromStopIndex,
      toStopIndex,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json({
      availability,
      currentUserId: session.userId,
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
