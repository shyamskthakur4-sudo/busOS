import { Suspense } from 'react';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { TripScheduler } from '@/components/trips/trip-scheduler';
import { listRoutesWithStops, listTripsWithOccupancy } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';

async function TripsSchedulerContent() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
  }

  const [trips, routes] = await Promise.all([
    listTripsWithOccupancy({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
    }),
    listRoutesWithStops({
      operatorId: session.operatorId,
      userId: session.userId,
      userRole: session.userRole,
    }),
  ]);

  const defaultTravelDate = new Date().toISOString().slice(0, 10);
  const versionKey = `${session.operatorId}:${trips.length}:${routes.length}`;

  return (
    <TripScheduler
      key={versionKey}
      operatorId={session.operatorId}
      operatorName={session.operator.name}
      initialTrips={trips}
      routes={routes}
      defaultTravelDate={defaultTravelDate}
    />
  );
}

export default function TripsDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-8 w-64 animate-pulse rounded bg-slate-200" />
          <div className="h-48 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="h-72 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      }
    >
      <TripsSchedulerContent />
    </Suspense>
  );
}
