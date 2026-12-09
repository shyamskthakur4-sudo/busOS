import { Suspense } from 'react';
import { AgentsManager } from '@/components/agents/agents-manager';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { listAgentsWithSummary } from '@/lib/services';
import { isOperatorManagerRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';

async function AgentsDashboardContent() {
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
            B2B agent management and wallet operations are restricted to{' '}
            <code className="font-mono">OPERATOR_ADMIN</code> and{' '}
            <code className="font-mono">BRANCH_MANAGER</code> accounts.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const agents = await listAgentsWithSummary({
    operatorId: session.operatorId,
    userId: session.userId,
    userRole: session.userRole,
  });

  return (
    <AgentsManager
      key={`${session.operatorId}:${agents.length}`}
      operatorId={session.operatorId}
      operatorName={session.operator.name}
      currency={session.operator.settings.currency ?? 'INR'}
      initialAgents={agents}
    />
  );
}

export default function DashboardAgentsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-8 w-72 animate-pulse rounded bg-slate-200" />
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="h-20 animate-pulse rounded-lg border border-slate-200 bg-white" />
            <div className="h-20 animate-pulse rounded-lg border border-slate-200 bg-white" />
            <div className="h-20 animate-pulse rounded-lg border border-slate-200 bg-white" />
            <div className="h-20 animate-pulse rounded-lg border border-slate-200 bg-white" />
          </div>
          <div className="h-80 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      }
    >
      <AgentsDashboardContent />
    </Suspense>
  );
}
