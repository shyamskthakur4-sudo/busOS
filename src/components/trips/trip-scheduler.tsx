'use client';

import Link from 'next/link';
import {
  AlertCircle,
  CalendarPlus,
  CalendarRange,
  CheckCircle2,
  Edit3,
  ExternalLink,
  Plus,
  RefreshCw,
  X,
} from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SlideOverDrawer } from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { TripStatus } from '@/lib/engine/types';
import type { RouteWithStopsRecord } from '@/lib/services/routes';
import type { TripOccupancyRecord } from '@/lib/services/trips';
import {
  formatBusPlate,
  formatCityPair,
  formatDisplayDate,
  formatRouteDisplay,
  hasDistinctRouteSubtitle,
  IDENTIFIER_TAG_CLASS,
  SURFACE_CARD_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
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

function formatTripStatusLabel(status: TripStatus): string {
  switch (status) {
    case 'SCHEDULED':
      return 'Scheduled';
    case 'DEPARTED':
      return 'Departed';
    case 'COMPLETED':
      return 'Completed';
    case 'CANCELLED':
      return 'Cancelled';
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

  // Slide-over drawer for scheduling trips
  const [scheduleDrawerOpen, setScheduleDrawerOpen] = useState(false);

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
      setScheduleDrawerOpen(false);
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
      setScheduleDrawerOpen(false);
      setFeedback({
        type: 'success',
        message: `Scheduled ${formatCityPair(created.originCity, created.destinationCity)} on ${formatDisplayDate(created.travelDate, defaultTravelDate)} (${formatBusPlate(created.busNumber)}).`,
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
      setScheduleDrawerOpen(false);
      const skippedNote =
        skippedDates.length > 0
          ? ` (${skippedDates.length} existing date(s) skipped)`
          : '';
      setFeedback({
        type: 'success',
        message: `Scheduled ${createdTrips.length} daily trip(s) starting ${formatDisplayDate(travelDate, defaultTravelDate)}${skippedNote}.`,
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
        message: `Updated ${formatBusPlate(updated.busNumber)} (${formatDisplayDate(updated.travelDate, defaultTravelDate)}) to ${formatTripStatusLabel(updated.status)}.`,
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
      setFeedback({ type: 'error', message: 'Enter a valid bus number.' });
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

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
            Trips
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500">
            Daily departures, seat occupancy, and counter ticket sales for {operatorName}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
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
          <Button
            type="button"
            onClick={() => {
              setFeedback(null);
              setScheduleDrawerOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            Schedule Trip
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={cn(
            'flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs font-medium',
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-900'
              : 'bg-red-50 text-red-900',
          )}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
            ) : (
              <AlertCircle className="size-4 shrink-0 text-red-600" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="cursor-pointer rounded p-1 hover:bg-black/5"
            aria-label="Dismiss notification"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Clean Trips Surface */}
      <div className={cn(SURFACE_CARD_CLASS, 'overflow-hidden')}>
        <search>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-6 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg bg-zinc-100/90 p-1 text-xs">
                <button
                  type="button"
                  onClick={() => setFilterDate('')}
                  className={cn(
                    'h-7 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-all',
                    filterDate === ''
                      ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'text-zinc-600 hover:text-zinc-950',
                  )}
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => setFilterDate(defaultTravelDate)}
                  className={cn(
                    'h-7 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-all',
                    filterDate === defaultTravelDate
                      ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'text-zinc-600 hover:text-zinc-950',
                  )}
                >
                  Today
                </button>
                <button
                  type="button"
                  onClick={() => setFilterDate(addDaysIso(defaultTravelDate, 1))}
                  className={cn(
                    'h-7 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-all',
                    filterDate === addDaysIso(defaultTravelDate, 1)
                      ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'text-zinc-600 hover:text-zinc-950',
                  )}
                >
                  Tomorrow
                </button>
              </div>

              <label htmlFor={filterDateId} className="visually-hidden">
                Filter by date
              </label>
              <Input
                id={filterDateId}
                type="date"
                value={filterDate}
                onChange={(e) => setFilterDate(e.target.value)}
                className="h-8 w-36 text-xs"
              />

              <label htmlFor={filterRouteIdField} className="visually-hidden">
                Filter by route
              </label>
              <Select
                id={filterRouteIdField}
                value={filterRouteId}
                onChange={(e) => setFilterRouteId(e.target.value)}
                className="h-8 w-44 text-xs"
              >
                <option value="ALL">All Routes</option>
                {routes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {formatRouteDisplay(r.name)}
                  </option>
                ))}
              </Select>

              <label htmlFor={filterStatusId} className="visually-hidden">
                Filter by status
              </label>
              <Select
                id={filterStatusId}
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="h-8 w-32 text-xs"
              >
                <option value="ALL">All Statuses</option>
                {TRIP_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {formatTripStatusLabel(st)}
                  </option>
                ))}
              </Select>

              {!isDefaultFilter && (
                <button
                  type="button"
                  onClick={() => {
                    setFilterDate('');
                    setFilterStatus('ALL');
                    setFilterRouteId('ALL');
                  }}
                  className="cursor-pointer px-2 text-xs font-medium text-zinc-500 underline hover:text-zinc-950"
                >
                  Reset
                </button>
              )}
            </div>

            <span className="text-xs text-zinc-400 tabular-nums">
              {trips.length} trip{trips.length === 1 ? '' : 's'}
            </span>
          </div>
        </search>

        {trips.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-zinc-950">No trips scheduled</p>
            <p className="mt-1 text-xs text-zinc-500">
              Schedule a departure or adjust your filters above.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <caption className="visually-hidden">
                Scheduled trips with occupancy and counter sales links
              </caption>
              <thead className="border-b border-zinc-100 text-zinc-500">
                <tr>
                  <th scope="col" className="px-6 py-3.5 font-medium">
                    Date
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Route
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Bus &amp; Driver
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Occupancy
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-6 py-3.5 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {trips.map((trip) => {
                  const occupancyPct =
                    trip.totalSeats > 0
                      ? Math.min(
                          100,
                          Math.round((trip.bookedSeatsCount / trip.totalSeats) * 100),
                        )
                      : 0;
                  const cityPair = formatCityPair(
                    trip.originCity,
                    trip.destinationCity,
                  );
                  const showRouteSubtitle = hasDistinctRouteSubtitle(
                    trip.routeName,
                    trip.originCity,
                    trip.destinationCity,
                  );

                  return (
                    <tr
                      key={trip.id}
                      className="transition-colors hover:bg-zinc-50/70"
                    >
                      <td className="px-6 py-4 align-middle font-medium text-zinc-950 tabular-nums">
                        {formatDisplayDate(trip.travelDate, defaultTravelDate)}
                      </td>
                      <td className="px-4 py-4 align-middle">
                        <p className="font-semibold tracking-[-0.01em] text-zinc-950">
                          {cityPair}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500">
                          {showRouteSubtitle
                            ? `${formatRouteDisplay(trip.routeName)} · ${toDisplayTitle(trip.coachLayoutName)}`
                            : toDisplayTitle(trip.coachLayoutName)}
                        </p>
                      </td>
                      <td className="px-4 py-4 align-middle">
                        <span className={IDENTIFIER_TAG_CLASS}>
                          {formatBusPlate(trip.busNumber)}
                        </span>
                        <p className="mt-1 text-[11px] text-zinc-500">
                          {toDisplayTitle(trip.driverName)} ·{' '}
                          <span className="tabular-nums">{trip.driverPhone}</span>
                        </p>
                      </td>
                      <td className="px-4 py-4 align-middle">
                        <div className="w-32 space-y-1.5">
                          <div className="flex items-center justify-between text-[11px] tabular-nums">
                            <span className="font-semibold text-zinc-950">
                              {trip.bookedSeatsCount} / {trip.totalSeats}
                            </span>
                            <span className="text-zinc-400">{occupancyPct}%</span>
                          </div>
                          <div
                            className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-100"
                            aria-hidden="true"
                          >
                            <div
                              className={cn(
                                'h-full rounded-full transition-all',
                                occupancyPct >= 90
                                  ? 'bg-rose-500'
                                  : occupancyPct >= 50
                                    ? 'bg-zinc-950'
                                    : 'bg-emerald-600',
                              )}
                              style={{ width: `${occupancyPct}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-4 align-middle">
                        <Badge dot variant={getStatusBadgeVariant(trip.status)}>
                          {formatTripStatusLabel(trip.status)}
                        </Badge>
                      </td>
                      <td className="px-6 py-4 text-right align-middle">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditDialog(trip)}
                            aria-label={`Edit trip ${formatBusPlate(trip.busNumber)}`}
                          >
                            <Edit3 className="size-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/crew/trips/${trip.id}`}>Chart</Link>
                          </Button>
                          <Button asChild variant="outline" size="sm">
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
      </div>

      {/* Progressive Disclosure: Schedule Trip Slide-Over Drawer */}
      <SlideOverDrawer
        open={scheduleDrawerOpen}
        title="Schedule Trip"
        subtitle="Create a single departure or bulk-schedule 7 consecutive days."
        onClose={() => setScheduleDrawerOpen(false)}
      >
        {activeRoutes.length === 0 ? (
          <div className="space-y-4 text-xs text-zinc-600">
            <p>
              No active routes with at least 2 stops found for {operatorName}. Create
              and activate a route first.
            </p>
            <Button asChild size="sm" variant="outline">
              <Link href="/dashboard/routes">Go to Routes →</Link>
            </Button>
          </div>
        ) : (
          <form onSubmit={handleScheduleSingle} className="space-y-5">
            <div className="space-y-1.5">
              <Label htmlFor={routeFieldId}>Route</Label>
              <Select
                id={routeFieldId}
                name="routeId"
                value={routeId}
                onChange={(e) => setRouteId(e.target.value)}
                required
              >
                {activeRoutes.map((route) => (
                  <option key={route.id} value={route.id}>
                    {formatRouteDisplay(route.name)} ({route.coachTotalSeats} seats)
                  </option>
                ))}
              </Select>
            </div>

            <div className="grid grid-cols-2 gap-3">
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
                <Label htmlFor={statusFieldId}>Status</Label>
                <Select
                  id={statusFieldId}
                  name="status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as TripStatus)}
                >
                  {TRIP_STATUSES.map((st) => (
                    <option key={st} value={st}>
                      {formatTripStatusLabel(st)}
                    </option>
                  ))}
                </Select>
              </div>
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

            <div className="grid grid-cols-2 gap-3">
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
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900">
                <span>This route has no fares configured yet.</span>
                <Link
                  href={`/dashboard/routes/${selectedRoute.id}/fares`}
                  className="font-semibold underline"
                >
                  Set Fares →
                </Link>
              </div>
            )}

            <div className="flex flex-col gap-2 border-t border-zinc-100 pt-5 sm:flex-row sm:justify-end">
              <Button
                type="button"
                variant="outline"
                disabled={isMutating}
                onClick={handleBulkSchedule7Days}
              >
                <CalendarRange className="size-3.5" aria-hidden="true" />
                {bulkScheduleMutation.isPending ? 'Scheduling...' : 'Schedule 7 Days'}
              </Button>
              <Button type="submit" disabled={isMutating}>
                <CalendarPlus className="size-3.5" aria-hidden="true" />
                {scheduleSingleMutation.isPending ? 'Scheduling...' : 'Schedule Trip'}
              </Button>
            </div>
          </form>
        )}
      </SlideOverDrawer>

      {/* Edit Trip Modal */}
      <dialog
        ref={editDialogRef}
        closedby="any"
        aria-labelledby="edit-trip-dialog-title"
        className="m-auto w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/30"
        onClose={() => setEditingTrip(null)}
      >
        <form onSubmit={handleEditSubmit}>
          <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
            <h1
              id="edit-trip-dialog-title"
              className="text-sm font-semibold tracking-[-0.02em]"
            >
              Edit Trip Details
            </h1>
            <button
              type="button"
              onClick={() => editDialogRef.current?.close()}
              className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4 px-6 py-5 text-xs">
            {editingTrip && (
              <div className="rounded-xl bg-zinc-50 px-3.5 py-2.5 text-zinc-600">
                <p className="font-semibold text-zinc-950">
                  {formatCityPair(
                    editingTrip.originCity,
                    editingTrip.destinationCity,
                  )}
                </p>
                <p className="mt-0.5 text-[11px] tabular-nums">
                  {formatDisplayDate(editingTrip.travelDate, defaultTravelDate)}
                </p>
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
              <Label htmlFor={editStatusId}>Status</Label>
              <Select
                id={editStatusId}
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as TripStatus)}
              >
                {TRIP_STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {formatTripStatusLabel(st)}
                  </option>
                ))}
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
            <Button
              type="button"
              variant="ghost"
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
