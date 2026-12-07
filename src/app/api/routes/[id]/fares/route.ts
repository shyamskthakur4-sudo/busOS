import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { getRouteFareMatrix, saveFareMatrix } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import { saveFareMatrixSchema, uuidSchema } from '@/lib/validation';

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

    const matrix = await getRouteFareMatrix({
      operatorId: session.operatorId,
      routeId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json(matrix);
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
    const parsed = saveFareMatrixSchema.safeParse({
      ...(typeof body === 'object' && body !== null ? body : {}),
      routeId: parsedId.data,
    });
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid fare matrix payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const entries = await saveFareMatrix({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    return NextResponse.json({ entries });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
