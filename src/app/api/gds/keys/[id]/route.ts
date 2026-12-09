import { NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import { revokeGdsApiKey } from '@/lib/services';
import { isOperatorManagerRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }
  if (!isOperatorManagerRole(session.userRole)) {
    return NextResponse.json(
      { error: 'Operator admin or branch manager role required', code: 'FORBIDDEN_ROLE' },
      { status: 403 },
    );
  }

  try {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: 'Invalid key ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const key = await revokeGdsApiKey({
      operatorId: session.operatorId,
      keyId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    return NextResponse.json({ key });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
