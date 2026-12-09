import { NextRequest, NextResponse } from 'next/server';
import {
  agentSessionErrorResponse,
  apiErrorResponse,
} from '@/lib/http/api-response';
import {
  formatLedgerStatementCsv,
  getAgentLedgerStatement,
} from '@/lib/services';
import { resolveAgentPortalSession } from '@/lib/tenant/agent-session';
import { agentLedgerQuerySchema } from '@/lib/validation';

export async function GET(request: NextRequest) {
  const agentSession = await resolveAgentPortalSession();
  if (agentSession.status !== 'ready') {
    return agentSessionErrorResponse(agentSession);
  }

  try {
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
      operatorId: agentSession.tenant.operatorId,
      agentId: agentSession.agent.id,
      query: parsedQuery.data,
      userId: agentSession.agent.id,
      userRole: 'AGENT',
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
          'Content-Disposition': `attachment; filename="my-ledger-${safeName || 'agent'}.csv"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    return NextResponse.json(statement);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
