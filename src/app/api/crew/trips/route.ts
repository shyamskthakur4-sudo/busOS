import { NextRequest, NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { listCrewTrips } from '@/lib/services';
import { isCrewAccessRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';
import { crewTripsQuerySchema } from '@/lib/validation';

export async function GET(request: NextRequest) {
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
    const sp = request.nextUrl.searchParams;
    const parsed = crewTripsQuerySchema.safeParse({
      travelDate: sp.get('travelDate')?.trim() || undefined,
      includeAllDates: sp.get('includeAllDates') === 'true',
    });
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid crew trips query',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const result = await listCrewTrips({
      operatorId: session.operatorId,
      query: parsed.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
