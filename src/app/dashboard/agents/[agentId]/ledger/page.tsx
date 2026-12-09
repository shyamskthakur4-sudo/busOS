import Link from 'next/link';
import { Suspense } from 'react';
import { AgentLedgerStatement } from '@/components/agents/agent-ledger-statement';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { UserNotFoundError } from '@/lib/engine';
import { getAgentLedgerStatement } from '@/lib/services';
import { isOperatorManagerRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

async function AgentLedgerDetailContent({
  params,
}: {
  params: Promise<{ agentId: string }>;
}) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
  }

  if (!isOperatorManagerRole(session.userRole)) {
    return (
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle>Access Restricted</CardTitle>
          <CardDescription>
            Agent ledger statements are restricted to operator administrators and branch managers.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const { agentId } = await params;
  const parsedId = uuidSchema.safeParse(agentId);
  if (!parsedId.success) {
    return (
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle>Invalid Agent Identifier</CardTitle>
          <CardDescription>The requested agent ID is not a valid UUID.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/agents">← Back to Agents</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  let statement;
  try {
    statement = await getAgentLedgerStatement({
      operatorId: session.operatorId,
      agentId: parsedId.data,
      userId: session.userId,
      userRole: session.userRole,
    });
  } catch (err) {
    if (err instanceof UserNotFoundError) {
      return (
        <Card className="mx-auto max-w-lg border-slate-200 bg-white">
          <CardHeader>
            <CardTitle>Agent Not Found</CardTitle>
            <CardDescription>
              This B2B agent does not exist under operator{' '}
              <strong>{session.operator.name}</strong>.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/agents">← Back to Agents</Link>
            </Button>
          </CardContent>
        </Card>
      );
    }
    throw err;
  }

  return (
    <AgentLedgerStatement
      key={`${session.operatorId}:${parsedId.data}`}
      mode="admin"
      operatorId={session.operatorId}
      operatorName={session.operator.name}
      operatorGstNumber={session.operator.gstNumber}
      currency={session.operator.settings.currency ?? 'INR'}
      initialStatement={statement}
      backHref="/dashboard/agents"
      backLabel="Agents"
    />
  );
}

export default function DashboardAgentLedgerPage({
  params,
}: {
  params: Promise<{ agentId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-8 w-72 animate-pulse rounded bg-slate-200" />
          <div className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="h-80 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      }
    >
      <AgentLedgerDetailContent params={params} />
    </Suspense>
  );
}
