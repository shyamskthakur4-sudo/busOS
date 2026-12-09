import Link from 'next/link';
import { Suspense } from 'react';
import { CrewBoardingChart } from '@/components/crew/crew-boarding-chart';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { getCrewTripManifest } from '@/lib/services';
import { isCrewAccessRole } from '@/lib/tenant/agent-session';
import { resolveTenantSession } from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

async function CrewTripDetailContent({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
  }

  if (!isCrewAccessRole(session.userRole)) {
    return (
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle>Crew Access Restricted</CardTitle>
          <CardDescription>
            Boarding charts are reserved for crew and operator dispatch personnel.
          </CardDescription>
        </CardHeader>
      </Card>
    );
  }

  const { tripId } = await params;
  const parsedId = uuidSchema.safeParse(tripId);
  if (!parsedId.success) {
    return (
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle>Invalid Trip Identifier</CardTitle>
          <CardDescription>The requested trip ID is not a valid UUID.</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" className="min-h-11">
            <Link href="/crew">← Back to Departures</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const manifest = await getCrewTripManifest({
    operatorId: session.operatorId,
    tripId: parsedId.data,
    userId: session.userId,
    userRole: session.userRole,
  });

  if (!manifest) {
    return (
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle>Trip Not Found</CardTitle>
          <CardDescription>
            This trip does not exist under operator{' '}
            <strong>{session.operator.name}</strong>.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" className="min-h-11">
            <Link href="/crew">← Back to Departures</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <CrewBoardingChart
      key={`${session.operatorId}:${manifest.trip.id}`}
      operatorId={session.operatorId}
      initialManifest={manifest}
    />
  );
}

export default function CrewTripDetailPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="space-y-3">
          <div className="h-12 animate-pulse rounded-lg bg-slate-200" />
          <div className="h-36 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      }
    >
      <CrewTripDetailContent params={params} />
    </Suspense>
  );
}
