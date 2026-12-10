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
      <Card className="mx-auto max-w-lg bg-white">
        <CardHeader>
          <CardTitle>Access Restricted</CardTitle>
          <CardDescription>
            Distribution settings and API key management are limited to operator administrators and
            branch managers.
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
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="h-9 w-56 animate-pulse rounded-lg bg-zinc-200/70" />
          <div className="h-32 animate-pulse rounded-xl border border-black/[0.06] bg-white" />
          <div className="h-80 animate-pulse rounded-xl border border-black/[0.06] bg-white" />
        </div>
      }
    >
      <GdsDashboardContent />
    </Suspense>
  );
}
