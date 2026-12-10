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
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="h-9 w-56 animate-pulse rounded-lg bg-zinc-200/70" />
          <div className="h-96 animate-pulse rounded-xl border border-black/[0.06] bg-white" />
        </div>
      }
    >
      <TripsSchedulerContent />
    </Suspense>
  );
}
