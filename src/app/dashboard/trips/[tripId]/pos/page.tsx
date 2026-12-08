import Link from 'next/link';
import { Suspense } from 'react';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { PosTerminal } from '@/components/pos/pos-terminal';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { FareNotFoundError, getTripAvailability } from '@/lib/engine';
import { getTripPosDetail } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';
import { uuidSchema } from '@/lib/validation';

async function TripPosContent({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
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
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/trips">← Back to Trips</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  const detail = await getTripPosDetail({
    operatorId: session.operatorId,
    tripId: parsedId.data,
    userId: session.userId,
    userRole: session.userRole,
  });

  if (!detail) {
    return (
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle>Trip Not Found</CardTitle>
          <CardDescription>
            This trip does not exist under active operator{' '}
            <strong>{session.operator.name}</strong> (or belongs to another tenant).
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/trips">← Back to Trips</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  let initialAvailability = null;
  let initialAvailabilityError: string | null = null;

  if (detail.stops.length >= 2) {
    try {
      initialAvailability = await getTripAvailability({
        operatorId: session.operatorId,
        tripId: detail.trip.id,
        fromStopIndex: 0,
        toStopIndex: detail.stops.length - 1,
        userId: session.userId,
        userRole: session.userRole,
      });
    } catch (err) {
      if (err instanceof FareNotFoundError) {
        initialAvailabilityError = err.message;
      } else {
        throw err;
      }
    }
  } else {
    initialAvailabilityError = 'Route does not have at least 2 stops configured.';
  }

  return (
    <PosTerminal
      key={`${session.operatorId}:${detail.trip.id}:${session.userId}`}
      detail={detail}
      currentUserId={session.userId}
      actingUserName={session.actingUser.fullName}
      initialAvailability={initialAvailability}
      initialAvailabilityError={initialAvailabilityError}
    />
  );
}

export default function TripPosPage({
  params,
}: {
  params: Promise<{ tripId: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-14 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="h-24 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="h-96 animate-pulse rounded-lg border border-slate-200 bg-white lg:col-span-8" />
            <div className="h-96 animate-pulse rounded-lg border border-slate-200 bg-white lg:col-span-4" />
          </div>
        </div>
      }
    >
      <TripPosContent params={params} />
    </Suspense>
  );
}
