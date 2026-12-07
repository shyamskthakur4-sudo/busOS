import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import {
  deleteCoachLayout,
  getCoachLayoutById,
  saveCoachLayout,
} from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import { saveCoachLayoutSchema, uuidSchema } from '@/lib/validation';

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
        { error: 'Invalid layout ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const layout = await getCoachLayoutById({
      operatorId: session.operatorId,
      layoutId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    if (!layout) {
      return NextResponse.json(
        { error: 'Coach layout not found', code: 'COACH_LAYOUT_NOT_FOUND' },
        { status: 404 },
      );
    }

    return NextResponse.json({ layout });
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
        { error: 'Invalid layout ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const body: unknown = await request.json();
    const parsed = saveCoachLayoutSchema.safeParse({
      ...(typeof body === 'object' && body !== null ? body : {}),
      id: parsedId.data,
    });
    if (!parsed.success) {
      return NextResponse.json(
        {
          error: parsed.error.issues[0]?.message ?? 'Invalid layout payload',
          code: 'VALIDATION_ERROR',
          issues: parsed.error.issues,
        },
        { status: 400 },
      );
    }

    const layout = await saveCoachLayout({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
      payload: parsed.data,
    });

    return NextResponse.json({ layout });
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
        { error: 'Invalid layout ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const result = await deleteCoachLayout({
      operatorId: session.operatorId,
      layoutId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
