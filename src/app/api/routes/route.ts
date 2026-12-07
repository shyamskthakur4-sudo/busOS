import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { listRoutesWithStops, saveRouteWithStops } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import { saveRouteSchema } from '@/lib/validation';

export async function GET() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }

  try {
    const routes = await listRoutesWithStops({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
    });
    return NextResponse.json({ routes });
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
    const body: unknown = await request.json();
    const parsed = saveRouteSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid route payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const route = await saveRouteWithStops({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    return NextResponse.json({ route }, { status: parsed.data.id ? 200 : 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
