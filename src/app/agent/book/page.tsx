import { Suspense } from 'react';
import { AgentBookingPortal } from '@/components/agent/agent-booking-portal';
import { AgentPortalGuardCard } from '@/components/agent/agent-portal-guard';
import { FareNotFoundError, getTripAvailability } from '@/lib/engine';
import {
  getTripPosDetail,
  listTripsWithOccupancy,
} from '@/lib/services';
import { resolveAgentPortalSession } from '@/lib/tenant/agent-session';
import { uuidSchema } from '@/lib/validation';

async function AgentBookContent({
  searchParams,
}: {
  searchParams: Promise<{ tripId?: string }>;
}) {
  const agentSession = await resolveAgentPortalSession();
  if (agentSession.status !== 'ready') {
    return <AgentPortalGuardCard session={agentSession} />;
  }

  const sp = await searchParams;
  const requestedTripId = uuidSchema.safeParse(sp.tripId).success
    ? sp.tripId
    : undefined;

  const { tenant, agent } = agentSession;
  const scheduledTrips = await listTripsWithOccupancy({
    operatorId: tenant.operatorId,
    status: 'SCHEDULED',
    limit: 100,
    userId: agent.id,
    userRole: 'AGENT',
  });

  const activeTripId =
    (requestedTripId && scheduledTrips.some((t) => t.id === requestedTripId)
      ? requestedTripId
      : undefined) ?? scheduledTrips[0]?.id;

  const initialTripDetail = activeTripId
    ? await getTripPosDetail({
        operatorId: tenant.operatorId,
        tripId: activeTripId,
        userId: agent.id,
        userRole: 'AGENT',
      })
    : null;

  let initialAvailability = null;
  let initialAvailabilityError: string | null = null;

  if (initialTripDetail && initialTripDetail.stops.length >= 2) {
    try {
      initialAvailability = await getTripAvailability({
        operatorId: tenant.operatorId,
        tripId: initialTripDetail.trip.id,
        fromStopIndex: 0,
        toStopIndex: initialTripDetail.stops.length - 1,
        userId: agent.id,
        userRole: 'AGENT',
      });
    } catch (err) {
      if (err instanceof FareNotFoundError) {
        initialAvailabilityError = err.message;
      } else {
        throw err;
      }
    }
  }

  return (
    <AgentBookingPortal
      key={`${tenant.operatorId}:${agent.id}:${activeTripId ?? 'none'}`}
      operatorId={tenant.operatorId}
      operatorName={tenant.operator.name}
      operatorGstNumber={tenant.operator.gstNumber}
      currency={tenant.operator.settings.currency ?? 'INR'}
      initialAgent={agent}
      scheduledTrips={scheduledTrips}
      initialTripDetail={initialTripDetail}
      initialAvailability={initialAvailability}
      initialAvailabilityError={initialAvailabilityError}
    />
  );
}

export default function AgentBookPage({
  searchParams,
}: {
  searchParams: Promise<{ tripId?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <div className="h-14 animate-pulse rounded-xl border border-black/[0.06] bg-white" />
          <div className="grid gap-6 lg:grid-cols-12">
            <div className="h-96 animate-pulse rounded-xl border border-black/[0.06] bg-white lg:col-span-8" />
            <div className="h-96 animate-pulse rounded-xl border border-black/[0.06] bg-white lg:col-span-4" />
          </div>
        </div>
      }
    >
      <AgentBookContent searchParams={searchParams} />
    </Suspense>
  );
}
