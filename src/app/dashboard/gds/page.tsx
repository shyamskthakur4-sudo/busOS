import { Suspense } from 'react';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { GdsConsole } from '@/components/gds/gds-console';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { listGdsApiKeys } from '@/lib/services';
import { isOperatorManagerRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';

async function GdsDashboardContent() {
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
            GDS API key provisioning and developer settings are restricted to{' '}
            <code className="font-mono">OPERATOR_ADMIN</code> and{' '}
            <code className="font-mono">BRANCH_MANAGER</code> accounts.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const keys = await listGdsApiKeys({
    operatorId: session.operatorId,
    userId: session.userId,
    userRole: session.userRole,
  });

  return (
    <GdsConsole
      key={`${session.operatorId}:${keys.length}`}
      operatorId={session.operatorId}
      operatorName={session.operator.name}
      operatorSlug={session.operator.slug}
      operatorDomain={session.operator.domain}
      initialKeys={keys}
    />
  );
}

export default function DashboardGdsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-8 w-72 animate-pulse rounded bg-slate-200" />
          <div className="h-32 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="h-80 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      }
    >
      <GdsDashboardContent />
    </Suspense>
  );
}
