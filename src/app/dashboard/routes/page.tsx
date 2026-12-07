import { Suspense } from 'react';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { RoutesManager } from '@/components/routes/routes-manager';
import { listCoachLayouts } from '@/lib/services/coach-layouts';
import { listRoutesWithStops } from '@/lib/services/routes';
import { resolveTenantSession } from '@/lib/tenant/session';

async function RoutesPageContent() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
  }

  const [routes, layouts] = await Promise.all([
    listRoutesWithStops({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
    }),
    listCoachLayouts({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
    }),
  ]);

  return (
    <RoutesManager
      key={session.operatorId}
      operatorName={session.operator.name}
      initialRoutes={routes}
      layouts={layouts}
    />
  );
}

export default function RoutesDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-10 w-64 animate-pulse rounded bg-slate-200" />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
            <div className="h-96 animate-pulse rounded-lg border border-slate-200 bg-white" />
            <div className="h-[520px] animate-pulse rounded-lg border border-slate-200 bg-white" />
          </div>
        </div>
      }
    >
      <RoutesPageContent />
    </Suspense>
  );
}
