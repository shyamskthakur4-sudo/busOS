import { NextRequest, NextResponse } from 'next/server';
import {
  apiErrorResponse,
  sessionErrorResponse,
} from '@/lib/http/api-response';
import {
  formatLedgerStatementCsv,
  getAgentLedgerStatement,
} from '@/lib/services';
import { isOperatorManagerRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';
import { agentLedgerQuerySchema, uuidSchema } from '@/lib/validation';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return sessionErrorResponse(session);
  }
  if (!isOperatorManagerRole(session.userRole)) {
    return NextResponse.json(
      { error: 'Operator admin or branch manager access required', code: 'FORBIDDEN_ROLE' },
      { status: 403 },
    );
  }

  try {
    const { id } = await params;
    const parsedId = uuidSchema.safeParse(id);
    if (!parsedId.success) {
      return NextResponse.json(
        { error: 'Invalid agent ID', code: 'VALIDATION_ERROR' },
        { status: 400 },
      );
    }

    const sp = request.nextUrl.searchParams;
    const parsedQuery = agentLedgerQuerySchema.safeParse({
      fromDate: sp.get('fromDate')?.trim() || undefined,
      toDate: sp.get('toDate')?.trim() || undefined,
      type: (sp.get('type')?.trim() || 'ALL') as 'ALL' | 'CREDIT' | 'DEBIT',
      search: sp.get('search')?.trim() || undefined,
      limit: sp.get('limit') ? Number(sp.get('limit')) : undefined,
    });
    if (!parsedQuery.success) {
      return NextResponse.json(
        {
          error: parsedQuery.error.issues[0]?.message ?? 'Invalid ledger query filters',
          code: 'VALIDATION_ERROR',
          issues: parsedQuery.error.issues,
        },
        { status: 400 },
      );
    }

    const statement = await getAgentLedgerStatement({
      operatorId: session.operatorId,
      agentId: parsedId.data,
      query: parsedQuery.data,
      userId: session.userId,
      userRole: session.userRole,
    });

    if (sp.get('format') === 'csv') {
      const csv = formatLedgerStatementCsv(statement.agent, statement.entries);
      const safeName = statement.agent.fullName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '');
      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="ledger-${safeName || 'agent'}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return NextResponse.json(statement);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
