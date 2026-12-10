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
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="flex items-center justify-between gap-4">
            <div className="h-9 w-56 animate-pulse rounded-lg bg-zinc-200/70" />
            <div className="h-9 w-32 animate-pulse rounded-lg bg-zinc-200/70" />
          </div>
          <div className="h-96 animate-pulse rounded-xl border border-black/[0.06] bg-white" />
        </div>
      }
    >
      <RoutesPageContent />
    </Suspense>
  );
}
