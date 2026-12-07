import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import {
  deleteRoute,
  getRouteWithStops,
  saveRouteWithStops,
} from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import { saveRouteSchema, uuidSchema } from '@/lib/validation';

export async function GET(
  _request: Request,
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
        { error: 'Invalid route ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const route = await getRouteWithStops({
      operatorId: session.operatorId,
      routeId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    if (!route) {
      return NextResponse.json(
        { error: 'Route not found', code: 'ROUTE_NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ route });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PUT(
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
        { error: 'Invalid route ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const body: unknown = await request.json();
    const parsed = saveRouteSchema.safeParse({
      ...(typeof body === 'object' && body !== null ? body : {}),
      id: parsedId.data,
    });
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

    return NextResponse.json({ route });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function DELETE(
  _request: Request,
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
        { error: 'Invalid route ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const result = await deleteRoute({
      operatorId: session.operatorId,
      routeId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
