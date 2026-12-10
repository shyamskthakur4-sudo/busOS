import { Suspense } from 'react';
import { CrewTripsList } from '@/components/crew/crew-trips-list';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import {
  Card,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { listCrewTrips } from '@/lib/services';
import { isCrewAccessRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';

async function CrewTripsContent() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
  }

  if (!isCrewAccessRole(session.userRole)) {
    return (
      <Card className="mx-auto max-w-lg bg-white">
        <CardHeader>
          <CardTitle>Crew Access Restricted</CardTitle>
          <CardDescription>
            The mobile boarding chart is reserved for driver/conductor crew and operator staff.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const { todayDate, trips } = await listCrewTrips({
    operatorId: session.operatorId,
    userId: session.userId,
    userRole: session.userRole,
  });

  return (
    <CrewTripsList
      key={`${session.operatorId}:${todayDate}`}
      operatorId={session.operatorId}
      operatorName={session.operator.name}
      todayDate={todayDate}
      initialTrips={trips}
    />
  );
}

export default function CrewPage() {
  return (
    <Suspense
      fallback={
        <div className="space-y-5">
          <div className="flex items-center justify-between">
            <div className="h-9 w-44 animate-pulse rounded-lg bg-zinc-200/70" />
            <div className="h-9 w-24 animate-pulse rounded-lg bg-zinc-200/70" />
          </div>
          <div className="h-20 animate-pulse rounded-xl border border-black/[0.06] bg-white" />
          <div className="h-44 animate-pulse rounded-xl border border-black/[0.06] bg-white" />
        </div>
      }
    >
      <CrewTripsContent />
    </Suspense>
  );
}
