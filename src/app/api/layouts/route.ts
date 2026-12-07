import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { listCoachLayouts, saveCoachLayout } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import { saveCoachLayoutSchema } from '@/lib/validation';

export async function GET() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }

  try {
    const layouts = await listCoachLayouts({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
    });
    return NextResponse.json({ layouts });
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
    const parsed = saveCoachLayoutSchema.safeParse(body);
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

    return NextResponse.json({ layout }, { status: parsed.data.id ? 200 : 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
