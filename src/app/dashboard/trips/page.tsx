import Link from 'next/link';
import { Suspense } from 'react';
import { Bus, Clock, Route } from 'lucide-react';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { listTripsOverview } from '@/lib/services/trips';
import { resolveTenantSession } from '@/lib/tenant/session';

async function TripsOverviewContent() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
  }

  const trips = await listTripsOverview({
    operatorId: session.operatorId,
    userId: session.userId,
    userRole: session.userRole,
  });

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Trips &amp; Dispatch Schedule
          </h1>
          <p className="text-xs text-slate-500">
            Active operator schedule overview under{' '}
            <code className="font-mono text-slate-700">{session.operator.name}</code>{' '}
            RLS boundary
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Badge variant="secondary">
            <Clock className="size-3" aria-hidden="true" />
            Phase 3 POS Pending
          </Badge>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/routes">
              <Route className="size-3.5" aria-hidden="true" />
              Manage Routes
            </Link>
          </Button>
        </div>
      </div>

      <Card className="border-slate-200 bg-white">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bus className="size-4 text-slate-800" aria-hidden="true" />
            Scheduled Trips ({trips.length})
          </CardTitle>
          <CardDescription>
            Live read-only view of trips in PostgreSQL. Trip creation and POS seat
            booking launch in Phase 3.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          {trips.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              No trips scheduled for <strong className="text-slate-800">{session.operator.name}</strong> yet.
              Prepare your Coach Layouts and Routes &amp; Fare Matrices first for Phase 3 POS dispatch.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Travel Date
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Route
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Coach Layout
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Vehicle / Driver
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {trips.map((trip) => (
                    <tr key={trip.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 font-mono text-slate-900">
                        {trip.travelDate}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-slate-900">
                        {trip.routeName}
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        {trip.coachLayoutName} ({trip.totalSeats} seats)
                      </td>
                      <td className="px-4 py-2.5 text-slate-600">
                        <span className="font-mono text-slate-900">{trip.busNumber}</span> ·{' '}
                        {trip.driverName}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant="outline">{trip.status}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

export default function TripsDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl space-y-4">
          <div className="h-8 w-56 animate-pulse rounded bg-slate-200" />
          <div className="h-64 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      }
    >
      <TripsOverviewContent />
    </Suspense>
  );
}
