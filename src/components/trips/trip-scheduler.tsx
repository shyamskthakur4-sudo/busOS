'use client';

import Link from 'next/link';
import {
  AlertCircle,
  Bus,
  CalendarPlus,
  CalendarRange,
  CheckCircle2,
  Edit3,
  ExternalLink,
  RefreshCw,
  Route as RouteIcon,
  Search,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { TripStatus } from '@/lib/engine/types';
import type { RouteWithStopsRecord } from '@/lib/services/routes';
import type { TripOccupancyRecord } from '@/lib/services/trips';
import { cn } from '@/lib/utils';

interface TripSchedulerProps {
  operatorId: string;
  operatorName: string;
  initialTrips: TripOccupancyRecord[];
  routes: RouteWithStopsRecord[];
  defaultTravelDate: string;
}

const TRIP_STATUSES: TripStatus[] = [
  'SCHEDULED',
  'DEPARTED',
  'COMPLETED',
  'CANCELLED',
];

function getStatusBadgeVariant(status: TripStatus) {
  switch (status) {
    case 'SCHEDULED':
      return 'available' as const;
    case 'DEPARTED':
      return 'maleOnly' as const;
    case 'COMPLETED':
      return 'secondary' as const;
    case 'CANCELLED':
      return 'destructive' as const;
  }
}

function addDaysIso(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function TripScheduler({
  operatorId,
  operatorName,
  initialTrips,
  routes,
  defaultTravelDate,
}: TripSchedulerProps) {
  const queryClient = useQueryClient();

  const activeRoutes = useMemo(
    () => routes.filter((r) => r.isActive && r.stops.length >= 2),
    [routes],
  );

  // Create / Bulk Schedule form state
  const [routeId, setRouteId] = useState<string>(activeRoutes[0]?.id ?? '');
  const [travelDate, setTravelDate] = useState<string>(defaultTravelDate);
  const [busNumber, setBusNumber] = useState<string>('');
  const [driverName, setDriverName] = useState<string>('');
  const [driverPhone, setDriverPhone] = useState<string>('');
  const [status, setStatus] = useState<TripStatus>('SCHEDULED');

  // Filter state
  const [filterDate, setFilterDate] = useState<string>('');
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [filterRouteId, setFilterRouteId] = useState<string>('ALL');

  // Edit trip dialog state
  const editDialogRef = useRef<HTMLDialogElement>(null);
  const [editingTrip, setEditingTrip] = useState<TripOccupancyRecord | null>(null);
  const [editBusNumber, setEditBusNumber] = useState('');
  const [editDriverName, setEditDriverName] = useState('');
  const [editDriverPhone, setEditDriverPhone] = useState('');
  const [editStatus, setEditStatus] = useState<TripStatus>('SCHEDULED');

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const routeFieldId = useId();
  const dateFieldId = useId();
  const busFieldId = useId();
  const driverNameFieldId = useId();
  const driverPhoneFieldId = useId();
  const statusFieldId = useId();
  const filterDateId = useId();
  const filterStatusId = useId();
  const filterRouteIdField = useId();
  const editBusId = useId();
  const editDriverNameId = useId();
  const editDriverPhoneId = useId();
  const editStatusId = useId();

  useLayoutEffect(() => {
    const dialog = editDialogRef.current;
    return () => {
      dialog?.close();
    };
  }, []);

  const selectedRoute = useMemo(
    () => activeRoutes.find((r) => r.id === routeId) ?? null,
    [activeRoutes, routeId],
  );

  const isDefaultFilter =
    filterDate === '' && filterStatus === 'ALL' && filterRouteId === 'ALL';

  const tripsQuery = useQuery<TripOccupancyRecord[]>({
    queryKey: ['trips', operatorId, filterDate, filterStatus, filterRouteId],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (filterDate) params.set('travelDate', filterDate);
      if (filterStatus !== 'ALL') params.set('status', filterStatus);
      if (filterRouteId !== 'ALL') params.set('routeId', filterRouteId);
      const res = await fetch(`/api/trips?${params.toString()}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        trips?: TripOccupancyRecord[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to fetch trips');
      }
      return data.trips ?? [];
    },
    initialData: isDefaultFilter ? initialTrips : undefined,
    staleTime: 5_000,
  });

  const scheduleSingleMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/trips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          routeId,
          travelDate,
          busNumber: busNumber.trim().toUpperCase(),
          driverName: driverName.trim(),
          driverPhone: driverPhone.trim(),
          status,
        }),
      });
      const data = (await res.json()) as {
        trip?: TripOccupancyRecord;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Unable to schedule trip');
      }
      return data.trip!;
    },
    onSuccess: (created) => {
      setFeedback({
        type: 'success',
        message: `Scheduled ${created.routeName} on ${created.travelDate} (Bus ${created.busNumber}).`,
      });
      void queryClient.invalidateQueries({ queryKey: ['trips', operatorId] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to schedule trip',
      });
    },
  });

  const bulkScheduleMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/trips', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'BULK_7_DAYS',
          routeId,
          startDate: travelDate,
          days: 7,
          busNumber: busNumber.trim().toUpperCase(),
          driverName: driverName.trim(),
          driverPhone: driverPhone.trim(),
          status,
        }),
      });
      const data = (await res.json()) as {
        createdTrips?: TripOccupancyRecord[];
        skippedDates?: string[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Bulk 7-day scheduling failed');
      }
      return {
        createdTrips: data.createdTrips ?? [],
        skippedDates: data.skippedDates ?? [],
      };
    },
    onSuccess: ({ createdTrips, skippedDates }) => {
      const skippedNote =
        skippedDates.length > 0
          ? ` (${skippedDates.length} existing date(s) skipped: ${skippedDates.join(', ')})`
          : '';
      setFeedback({
        type: 'success',
        message: `Scheduled ${createdTrips.length} daily trip(s) from ${travelDate} through ${addDaysIso(travelDate, 6)}${skippedNote}.`,
      });
      void queryClient.invalidateQueries({ queryKey: ['trips', operatorId] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Bulk schedule failed',
      });
    },
  });

  const updateTripMutation = useMutation({
    mutationFn: async (input: {
      tripId: string;
      busNumber?: string;
      driverName?: string;
      driverPhone?: string;
      status?: TripStatus;
    }) => {
      const res = await fetch(`/api/trips/${input.tripId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          busNumber: input.busNumber,
          driverName: input.driverName,
          driverPhone: input.driverPhone,
          status: input.status,
        }),
      });
      const data = (await res.json()) as {
        trip?: TripOccupancyRecord;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to update trip');
      }
      return data.trip!;
    },
    onSuccess: (updated) => {
      setFeedback({
        type: 'success',
        message: `Updated trip ${updated.busNumber} (${updated.travelDate}) to ${updated.status}.`,
      });
      editDialogRef.current?.close();
      setEditingTrip(null);
      void queryClient.invalidateQueries({ queryKey: ['trips', operatorId] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to update trip',
      });
    },
  });

  const isMutating =
    scheduleSingleMutation.isPending ||
    bulkScheduleMutation.isPending ||
    updateTripMutation.isPending;

  function validateScheduleInputs(): boolean {
    if (!routeId) {
      setFeedback({ type: 'error', message: 'Select an active route first.' });
      return false;
    }
    if (!travelDate) {
      setFeedback({ type: 'error', message: 'Select a valid travel date.' });
      return false;
    }
    if (busNumber.trim().length < 2) {
      setFeedback({ type: 'error', message: 'Enter a valid bus registration number.' });
      return false;
    }
    if (driverName.trim().length < 2) {
      setFeedback({ type: 'error', message: 'Enter the driver name.' });
      return false;
    }
    if (driverPhone.trim().length < 5) {
      setFeedback({ type: 'error', message: 'Enter the driver phone number.' });
      return false;
    }
    return true;
  }

  function handleScheduleSingle(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);
    if (!validateScheduleInputs()) return;
    scheduleSingleMutation.mutate();
  }

  function handleBulkSchedule7Days() {
    setFeedback(null);
    if (!validateScheduleInputs()) return;
    bulkScheduleMutation.mutate();
  }

  function openEditDialog(trip: TripOccupancyRecord) {
    setFeedback(null);
    setEditingTrip(trip);
    setEditBusNumber(trip.busNumber);
    setEditDriverName(trip.driverName);
    setEditDriverPhone(trip.driverPhone);
    setEditStatus(trip.status);
    editDialogRef.current?.showModal();
  }

  function handleEditSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editingTrip) return;
    updateTripMutation.mutate({
      tripId: editingTrip.id,
      busNumber: editBusNumber.trim().toUpperCase(),
      driverName: editDriverName.trim(),
      driverPhone: editDriverPhone.trim(),
      status: editStatus,
    });
  }

  const trips = useMemo(() => tripsQuery.data ?? [], [tripsQuery.data]);

  const summaryStats = useMemo(() => {
    let scheduledCount = 0;
    let totalSeats = 0;
    let totalBooked = 0;
    for (const trip of trips) {
      if (trip.status === 'SCHEDULED' || trip.status === 'DEPARTED') {
        scheduledCount += 1;
        totalSeats += trip.totalSeats;
        totalBooked += trip.bookedSeatsCount;
      }
    }
    return {
      totalTrips: trips.length,
      activeTrips: scheduledCount,
      totalSeats,
      totalBooked,
    };
  }, [trips]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Trip Scheduler &amp; Dispatch
          </h1>
          <p className="text-xs text-slate-500">
            Schedule daily departures, monitor live occupancy, and launch Counter POS for{' '}
            <code className="font-mono text-slate-700">{operatorName}</code>
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="outline" className="font-mono text-[11px]">
            Active Trips: {summaryStats.activeTrips}
          </Badge>
          <Badge variant="secondary" className="font-mono text-[11px]">
            Seats Sold: {summaryStats.totalBooked} / {summaryStats.totalSeats}
          </Badge>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/bookings">
              <Ticket className="size-3.5" aria-hidden="true" />
              Manage Bookings
            </Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/routes">
              <RouteIcon className="size-3.5" aria-hidden="true" />
              Routes &amp; Fares
            </Link>
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={cn(
            'flex items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 text-xs',
            feedback.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
              : 'border-red-300 bg-red-50 text-red-950',
          )}
        >
          <div className="flex items-center gap-2 font-medium">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : (
              <AlertCircle className="size-4 shrink-0 text-red-700" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-0.5 hover:bg-black/5"
            aria-label="Dismiss notification"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Schedule Form Card */}
      <Card className="border-slate-200 bg-white">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <CalendarPlus className="size-4 text-slate-900" aria-hidden="true" />
            Schedule Daily Trip
          </CardTitle>
          <CardDescription>
            Assign a bus and driver to any active route for a single travel date or bulk-create 7
            consecutive days.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {activeRoutes.length === 0 ? (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
              <span>
                No active routes with at least 2 stops found for{' '}
                <strong>{operatorName}</strong>. Create and activate a route first.
              </span>
              <Button asChild size="sm" variant="outline">
                <Link href="/dashboard/routes">Configure Routes →</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleScheduleSingle} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
                <div className="space-y-1.5 lg:col-span-2">
                  <Label htmlFor={routeFieldId}>Active Route</Label>
                  <Select
                    id={routeFieldId}
                    name="routeId"
                    value={routeId}
                    onChange={(e) => setRouteId(e.target.value)}
                    required
                  >
                    {activeRoutes.map((route) => (
                      <option key={route.id} value={route.id}>
                        {route.name} ({route.coachTotalSeats} seats · {route.stops.length} stops)
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={dateFieldId}>Travel Date</Label>
                  <Input
                    id={dateFieldId}
                    name="travelDate"
                    type="date"
                    value={travelDate}
                    onChange={(e) => setTravelDate(e.target.value)}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={busFieldId}>Bus Number</Label>
                  <Input
                    id={busFieldId}
                    name="busNumber"
                    value={busNumber}
                    onChange={(e) => setBusNumber(e.target.value.toUpperCase())}
                    placeholder="KA-01-F-9988"
                    autoCorrect="off"
                    autoCapitalize="characters"
                    spellCheck={false}
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={driverNameFieldId}>Driver Name</Label>
                  <Input
                    id={driverNameFieldId}
                    name="driverName"
                    value={driverName}
                    onChange={(e) => setDriverName(e.target.value)}
                    placeholder="Ramesh Kumar"
                    required
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={driverPhoneFieldId}>Driver Phone</Label>
                  <Input
                    id={driverPhoneFieldId}
                    name="driverPhone"
                    type="tel"
                    inputMode="tel"
                    value={driverPhone}
                    onChange={(e) => setDriverPhone(e.target.value)}
                    placeholder="9880011223"
                    required
                  />
                </div>
              </div>

              {selectedRoute && selectedRoute.configuredFarePairs === 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-950">
                  <span>
                    Warning: <strong>{selectedRoute.name}</strong> has 0 fare matrix pairs
                    configured. Counter POS requires segment fares in{' '}
                    <code className="font-mono">fare_matrix</code>.
                  </span>
                  <Link
                    href={`/dashboard/routes/${selectedRoute.id}/fares`}
                    className="font-semibold underline underline-offset-2"
                  >
                    Configure Fares →
                  </Link>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-3">
                <div className="flex items-center gap-2">
                  <Label htmlFor={statusFieldId} className="text-xs text-slate-600">
                    Initial Status:
                  </Label>
                  <Select
                    id={statusFieldId}
                    name="status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as TripStatus)}
                    className="h-8 w-36 text-xs"
                  >
                    {TRIP_STATUSES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isMutating}
                    onClick={handleBulkSchedule7Days}
                  >
                    <CalendarRange className="size-3.5" aria-hidden="true" />
                    {bulkScheduleMutation.isPending
                      ? 'Scheduling 7 Days...'
                      : 'Bulk Schedule 7 Days'}
                  </Button>
                  <Button type="submit" size="sm" disabled={isMutating}>
                    <CalendarPlus className="size-3.5" aria-hidden="true" />
                    {scheduleSingleMutation.isPending ? 'Scheduling...' : 'Schedule Trip'}
                  </Button>
                </div>
              </div>
            </form>
          )}
        </CardContent>
      </Card>

      {/* Filter & Trips Table Card */}
      <Card className="border-slate-200 bg-white">
        <CardHeader className="space-y-3 border-b border-slate-100 pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Bus className="size-4 text-slate-900" aria-hidden="true" />
                Scheduled Trips ({trips.length})
              </CardTitle>
              <CardDescription>
                Real-time PostgreSQL occupancy and direct Counter POS launch.
              </CardDescription>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void tripsQuery.refetch()}
              disabled={tripsQuery.isFetching}
            >
              <RefreshCw
                className={cn('size-3.5', tripsQuery.isFetching && 'animate-spin')}
                aria-hidden="true"
              />
              Refresh
            </Button>
          </div>

          <search>
            <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1">
                <Label htmlFor={filterDateId} className="text-[11px] text-slate-500">
                  Filter Travel Date
                </Label>
                <div className="flex items-center gap-1.5">
                  <Input
                    id={filterDateId}
                    type="date"
                    value={filterDate}
                    onChange={(e) => setFilterDate(e.target.value)}
                    className="h-8 text-xs"
                  />
                  {filterDate && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 px-2 text-xs"
                      onClick={() => setFilterDate('')}
                    >
                      All
                    </Button>
                  )}
                </div>
              </div>

              <div className="space-y-1">
                <Label htmlFor={filterRouteIdField} className="text-[11px] text-slate-500">
                  Filter Route
                </Label>
                <Select
                  id={filterRouteIdField}
                  value={filterRouteId}
                  onChange={(e) => setFilterRouteId(e.target.value)}
                  className="h-8 text-xs"
                >
                  <option value="ALL">All Routes</option>
                  {routes.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor={filterStatusId} className="text-[11px] text-slate-500">
                  Filter Status
                </Label>
                <Select
                  id={filterStatusId}
                  value={filterStatus}
                  onChange={(e) => setFilterStatus(e.target.value)}
                  className="h-8 text-xs"
                >
                  <option value="ALL">All Statuses</option>
                  {TRIP_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </Select>
              </div>

              <div className="flex items-end gap-1.5 sm:col-span-2">
                <Button
                  type="button"
                  variant={filterDate === defaultTravelDate ? 'default' : 'outline'}
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => setFilterDate(defaultTravelDate)}
                >
                  <Search className="size-3" aria-hidden="true" />
                  Today ({defaultTravelDate})
                </Button>
                <Button
                  type="button"
                  variant={filterDate === addDaysIso(defaultTravelDate, 1) ? 'default' : 'outline'}
                  size="sm"
                  className="h-8 text-xs"
                  onClick={() => setFilterDate(addDaysIso(defaultTravelDate, 1))}
                >
                  Tomorrow
                </Button>
                {!isDefaultFilter && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() => {
                      setFilterDate('');
                      setFilterStatus('ALL');
                      setFilterRouteId('ALL');
                    }}
                  >
                    Reset
                  </Button>
                )}
              </div>
            </div>
          </search>
        </CardHeader>

        <CardContent className="p-0">
          {trips.length === 0 ? (
            <div className="px-5 py-12 text-center text-xs text-slate-500">
              No trips match the active filters for{' '}
              <strong className="text-slate-800">{operatorName}</strong>. Schedule a trip
              above or adjust your date/status filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="visually-hidden">
                  Scheduled trips with live occupancy and POS dispatch links
                </caption>
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Travel Date
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Route &amp; Corridor
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Coach
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Bus &amp; Crew
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Live Occupancy
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {trips.map((trip) => {
                    const occupancyPct =
                      trip.totalSeats > 0
                        ? Math.min(
                            100,
                            Math.round((trip.bookedSeatsCount / trip.totalSeats) * 100),
                          )
                        : 0;

                    return (
                      <tr key={trip.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 align-middle">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-semibold text-slate-900">
                              {trip.travelDate}
                            </span>
                            {trip.isWeekend && (
                              <Badge variant="locked" className="px-1.5 py-0 text-[10px]">
                                WKND
                              </Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <p className="font-semibold text-slate-900">{trip.routeName}</p>
                          <p className="text-[11px] text-slate-500">
                            {trip.originCity} → {trip.destinationCity} ({trip.stopCount} stops)
                          </p>
                        </td>
                        <td className="px-4 py-3 align-middle text-slate-700">
                          <p className="font-medium text-slate-900">{trip.coachLayoutName}</p>
                          <p className="text-[11px] text-slate-500">
                            {trip.coachBusType} · {trip.totalSeats} seats
                          </p>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <p className="font-mono font-semibold text-slate-900">
                            {trip.busNumber}
                          </p>
                          <p className="text-[11px] text-slate-600">
                            {trip.driverName} · {trip.driverPhone}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <div className="min-w-36 space-y-1">
                            <div className="flex items-center justify-between gap-2 text-[11px]">
                              <span className="inline-flex items-center gap-1 font-mono font-semibold text-slate-900">
                                <Users className="size-3 text-slate-500" aria-hidden="true" />
                                {trip.bookedSeatsCount} / {trip.totalSeats} booked
                              </span>
                              <span className="font-mono text-slate-500">
                                {occupancyPct}%
                              </span>
                            </div>
                            <div
                              className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200"
                              aria-hidden="true"
                            >
                              <div
                                className={cn(
                                  'h-full transition-all',
                                  occupancyPct >= 90
                                    ? 'bg-rose-600'
                                    : occupancyPct >= 50
                                      ? 'bg-slate-900'
                                      : 'bg-emerald-600',
                                )}
                                style={{ width: `${occupancyPct}%` }}
                              />
                            </div>
                            {(trip.activeLocksCount > 0 ||
                              trip.activePassengerCount > trip.bookedSeatsCount) && (
                              <p className="text-[10px] text-slate-500">
                                {trip.activePassengerCount > trip.bookedSeatsCount
                                  ? `${trip.activePassengerCount} segment pax`
                                  : ''}
                                {trip.activePassengerCount > trip.bookedSeatsCount &&
                                trip.activeLocksCount > 0
                                  ? ' · '
                                  : ''}
                                {trip.activeLocksCount > 0
                                  ? `${trip.activeLocksCount} held`
                                  : ''}
                              </p>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <Badge variant={getStatusBadgeVariant(trip.status)}>
                            {trip.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right align-middle">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => openEditDialog(trip)}
                              aria-label={`Edit trip ${trip.busNumber} on ${trip.travelDate}`}
                            >
                              <Edit3 className="size-3" aria-hidden="true" />
                              Edit
                            </Button>
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                            >
                              <Link href={`/crew/trips/${trip.id}`}>
                                Chart
                              </Link>
                            </Button>
                            <Button
                              asChild
                              size="sm"
                              variant={
                                trip.status === 'SCHEDULED' ? 'default' : 'outline'
                              }
                              className="h-7 px-2.5 text-[11px]"
                            >
                              <Link href={`/dashboard/trips/${trip.id}/pos`}>
                                Open POS
                                <ExternalLink className="size-3" aria-hidden="true" />
                              </Link>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Edit Trip Modal */}
      <dialog
        ref={editDialogRef}
        aria-labelledby="edit-trip-dialog-title"
        className="m-auto w-full max-w-md rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/35"
        onClose={() => setEditingTrip(null)}
      >
        <form onSubmit={handleEditSubmit}>
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h1 id="edit-trip-dialog-title" className="text-sm font-semibold">
              Update Trip Dispatch Details
            </h1>
            <button
              type="button"
              onClick={() => editDialogRef.current?.close()}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3.5 px-5 py-4 text-xs">
            {editingTrip && (
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-slate-600">
                <p className="font-semibold text-slate-900">{editingTrip.routeName}</p>
                <p className="font-mono text-[11px]">Date: {editingTrip.travelDate}</p>
              </div>
            )}

            <div className="space-y-1.5">
              <Label htmlFor={editBusId}>Bus Number</Label>
              <Input
                id={editBusId}
                value={editBusNumber}
                onChange={(e) => setEditBusNumber(e.target.value.toUpperCase())}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={editDriverNameId}>Driver Name</Label>
              <Input
                id={editDriverNameId}
                value={editDriverName}
                onChange={(e) => setEditDriverName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={editDriverPhoneId}>Driver Phone</Label>
              <Input
                id={editDriverPhoneId}
                type="tel"
                value={editDriverPhone}
                onChange={(e) => setEditDriverPhone(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={editStatusId}>Trip Status</Label>
              <Select
                id={editStatusId}
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as TripStatus)}
              >
                {TRIP_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {st}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => editDialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={updateTripMutation.isPending}>
              {updateTripMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
