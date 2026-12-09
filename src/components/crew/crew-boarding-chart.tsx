'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Check,
  CheckCircle2,
  MapPin,
  Phone,
  Printer,
  RefreshCw,
  Search,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import { formatOffsetMinutes } from '@/lib/fares/pairs';
import type {
  CrewPassengerManifestItem,
  CrewTripManifest,
  ToggleBoardingResult,
} from '@/lib/services/crew';
import { cn } from '@/lib/utils';

interface CrewBoardingChartProps {
  operatorId: string;
  initialManifest: CrewTripManifest;
}

interface BoardingPointGroup {
  boardingPoint: string;
  passengers: CrewPassengerManifestItem[];
  boardedCount: number;
}

interface StopGroup {
  fromStopIndex: number;
  fromCityName: string;
  departureOffsetMins: number;
  boardingPointGroups: BoardingPointGroup[];
  totalCount: number;
  boardedCount: number;
}

export function CrewBoardingChart({
  operatorId,
  initialManifest,
}: CrewBoardingChartProps) {
  const queryClient = useQueryClient();
  const tripId = initialManifest.trip.id;

  const [searchTerm, setSearchTerm] = useState('');
  const [selectedStopFilter, setSelectedStopFilter] = useState<number | 'ALL'>(
    'ALL',
  );
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'PENDING' | 'BOARDED'
  >('ALL');
  const [togglingPassengerId, setTogglingPassengerId] = useState<string | null>(
    null,
  );
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const searchInputId = useId();

  useLayoutEffect(() => {
    void queryClient.invalidateQueries({
      queryKey: ['crew-manifest', operatorId, tripId],
    });
    return () => {
      setFeedback(null);
      document.body.classList.remove('busos-print-manifest');
    };
  }, [queryClient, operatorId, tripId]);

  useEffect(() => {
    const handleAfterPrint = () => {
      document.body.classList.remove('busos-print-manifest');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('busos-print-manifest');
    };
  }, []);

  const manifestQuery = useQuery<CrewTripManifest>({
    queryKey: ['crew-manifest', operatorId, tripId],
    queryFn: async () => {
      const res = await fetch(`/api/trips/${tripId}/boarding`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        manifest?: CrewTripManifest;
        error?: string;
      };
      if (!res.ok || !data.manifest) {
        throw new Error(data.error ?? 'Failed to load boarding chart');
      }
      return data.manifest;
    },
    initialData: initialManifest,
    refetchInterval: 15_000,
    staleTime: 3_000,
  });

  const manifest = manifestQuery.data ?? initialManifest;

  const boardingMutation = useMutation({
    mutationFn: async (input: { passengerId: string; isBoarded: boolean }) => {
      const res = await fetch(`/api/trips/${tripId}/boarding`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const data = (await res.json()) as {
        boarding?: ToggleBoardingResult;
        error?: string;
      };
      if (!res.ok || !data.boarding) {
        throw new Error(data.error ?? 'Unable to update boarding status');
      }
      return data.boarding;
    },
    onMutate: async (input) => {
      setTogglingPassengerId(input.passengerId);
      setFeedback(null);
      await queryClient.cancelQueries({
        queryKey: ['crew-manifest', operatorId, tripId],
      });
      const previous = queryClient.getQueryData<CrewTripManifest>([
        'crew-manifest',
        operatorId,
        tripId,
      ]);

      if (previous) {
        const updatedPassengers = previous.passengers.map((p) =>
          p.passengerId === input.passengerId
            ? { ...p, isBoarded: input.isBoarded }
            : p,
        );
        const boardedCount = updatedPassengers.filter((p) => p.isBoarded).length;
        const confirmedCount = updatedPassengers.length;
        queryClient.setQueryData<CrewTripManifest>(
          ['crew-manifest', operatorId, tripId],
          {
            ...previous,
            passengers: updatedPassengers,
            summary: {
              confirmedCount,
              boardedCount,
              notBoardedCount: Math.max(0, confirmedCount - boardedCount),
            },
          },
        );
      }

      return { previous };
    },
    onSuccess: (resData) => {
      queryClient.setQueryData<CrewTripManifest>(
        ['crew-manifest', operatorId, tripId],
        (current) => {
          if (!current) return current;
          const updatedPassengers = current.passengers.map((p) =>
            p.passengerId === resData.passengerId
              ? { ...p, isBoarded: resData.isBoarded }
              : p,
          );
          return {
            ...current,
            passengers: updatedPassengers,
            summary: resData.summary,
          };
        },
      );
      void queryClient.invalidateQueries({ queryKey: ['crew-trips', operatorId] });
    },
    onError: (err, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(
          ['crew-manifest', operatorId, tripId],
          context.previous,
        );
      }
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to toggle boarding status',
      });
    },
    onSettled: () => {
      setTogglingPassengerId(null);
    },
  });

  const tripStatusMutation = useMutation({
    mutationFn: async (nextStatus: 'DEPARTED' | 'COMPLETED') => {
      const res = await fetch(`/api/trips/${tripId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Unable to update trip status');
      }
      return nextStatus;
    },
    onSuccess: async (nextStatus) => {
      setFeedback({
        type: 'success',
        message: `Trip marked ${nextStatus}.`,
      });
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['crew-manifest', operatorId, tripId],
        }),
        queryClient.invalidateQueries({ queryKey: ['crew-trips', operatorId] }),
      ]);
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to update trip status',
      });
    },
  });

  function handlePrintManifest() {
    document.body.classList.add('busos-print-manifest');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('busos-print-manifest');
    }, 500);
  }

  // Stop pill counts computed over all confirmed passengers
  const stopCounts = useMemo(() => {
    const map = new Map<number, number>();
    for (const pax of manifest.passengers) {
      map.set(pax.fromStopIndex, (map.get(pax.fromStopIndex) ?? 0) + 1);
    }
    return map;
  }, [manifest.passengers]);

  const filteredPassengers = useMemo(() => {
    const needle = searchTerm.trim().toLowerCase();
    return manifest.passengers.filter((pax) => {
      if (
        selectedStopFilter !== 'ALL' &&
        pax.fromStopIndex !== selectedStopFilter
      ) {
        return false;
      }
      if (statusFilter === 'PENDING' && pax.isBoarded) return false;
      if (statusFilter === 'BOARDED' && !pax.isBoarded) return false;
      if (!needle) return true;

      const phoneDigits = pax.phone.replace(/\D/g, '');
      const last4 = phoneDigits.slice(-4);
      return (
        pax.seatCode.toLowerCase().includes(needle) ||
        pax.pnr.toLowerCase().includes(needle) ||
        pax.name.toLowerCase().includes(needle) ||
        pax.phone.toLowerCase().includes(needle) ||
        last4.includes(needle)
      );
    });
  }, [manifest.passengers, searchTerm, selectedStopFilter, statusFilter]);

  function buildStopGroups(
    list: ReadonlyArray<CrewPassengerManifestItem>,
  ): StopGroup[] {
    const byStop = new Map<number, CrewPassengerManifestItem[]>();
    for (const pax of list) {
      const existing = byStop.get(pax.fromStopIndex) ?? [];
      existing.push(pax);
      byStop.set(pax.fromStopIndex, existing);
    }

    const sortedStopIndices = Array.from(byStop.keys()).sort((a, b) => a - b);

    return sortedStopIndices.map((stopIndex) => {
      const stopPax = byStop.get(stopIndex)!;
      const stopMeta = manifest.stops.find((s) => s.stopIndex === stopIndex);
      const bpOrder = new Map(
        (stopMeta?.boardingPoints ?? []).map((bp, idx) => [bp.name, idx]),
      );

      const byBp = new Map<string, CrewPassengerManifestItem[]>();
      for (const pax of stopPax) {
        const bpName = pax.boardingPoint || `${pax.fromCityName} Main Stand`;
        const arr = byBp.get(bpName) ?? [];
        arr.push(pax);
        byBp.set(bpName, arr);
      }

      const boardingPointGroups: BoardingPointGroup[] = Array.from(byBp.entries())
        .sort(([aName], [bName]) => {
          const aOrd = bpOrder.get(aName);
          const bOrd = bpOrder.get(bName);
          if (aOrd !== undefined && bOrd !== undefined) return aOrd - bOrd;
          if (aOrd !== undefined) return -1;
          if (bOrd !== undefined) return 1;
          return aName.localeCompare(bName);
        })
        .map(([boardingPoint, paxList]) => ({
          boardingPoint,
          passengers: paxList,
          boardedCount: paxList.filter((p) => p.isBoarded).length,
        }));

      return {
        fromStopIndex: stopIndex,
        fromCityName: stopMeta?.cityName ?? stopPax[0]?.fromCityName ?? `Stop ${stopIndex}`,
        departureOffsetMins:
          stopMeta?.departureOffsetMins ?? stopPax[0]?.fromDepartureOffsetMins ?? 0,
        boardingPointGroups,
        totalCount: stopPax.length,
        boardedCount: stopPax.filter((p) => p.isBoarded).length,
      };
    });
  }

  const groupedFiltered = useMemo(
    () => buildStopGroups(filteredPassengers),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [filteredPassengers, manifest.stops],
  );

  const groupedAllForPrint = useMemo(
    () => buildStopGroups(manifest.passengers),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [manifest.passengers, manifest.stops],
  );

  const { trip, summary } = manifest;
  const boardedPct =
    summary.confirmedCount > 0
      ? Math.min(100, Math.round((summary.boardedCount / summary.confirmedCount) * 100))
      : 0;

  return (
    <div className="space-y-4 pb-8">
      {/* Interactive Mobile-First View */}
      <div className="busos-no-print space-y-3.5">
        {/* Top Navigation & Trip Header */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/crew"
            className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50"
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            <span>All Trips</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void manifestQuery.refetch()}
              disabled={manifestQuery.isFetching}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-800 hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw
                className={cn('size-4', manifestQuery.isFetching && 'animate-spin')}
                aria-hidden="true"
              />
              <span>Sync</span>
            </button>

            <button
              type="button"
              onClick={handlePrintManifest}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-900 bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <Printer className="size-4" aria-hidden="true" />
              <span>Print Manifest</span>
            </button>
          </div>
        </div>

        {/* Trip & Live Boarding Progress Card */}
        <Card className="border-slate-200 bg-white">
          <CardContent className="space-y-3 p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold text-white">
                    {trip.busNumber}
                  </span>
                  <Badge
                    variant={
                      trip.status === 'DEPARTED'
                        ? 'maleOnly'
                        : trip.status === 'SCHEDULED'
                          ? 'available'
                          : 'secondary'
                    }
                  >
                    {trip.status}
                  </Badge>
                  <span className="font-mono text-xs text-slate-500">
                    {trip.travelDate}
                  </span>
                </div>
                <h1 className="text-base font-semibold text-slate-900 break-words">
                  {trip.routeName}
                </h1>
                <p className="text-xs text-slate-500">
                  {trip.coachLayoutName} · Driver {trip.driverName}
                </p>
              </div>

              {trip.status === 'SCHEDULED' && (
                <button
                  type="button"
                  disabled={tripStatusMutation.isPending}
                  onClick={() => tripStatusMutation.mutate('DEPARTED')}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-sky-700 bg-sky-50 px-3 text-xs font-semibold text-sky-950 hover:bg-sky-100 disabled:opacity-50"
                >
                  Mark Departed
                </button>
              )}
              {trip.status === 'DEPARTED' && (
                <button
                  type="button"
                  disabled={tripStatusMutation.isPending}
                  onClick={() => tripStatusMutation.mutate('COMPLETED')}
                  className="inline-flex min-h-11 items-center justify-center rounded-md border border-emerald-700 bg-emerald-50 px-3 text-xs font-semibold text-emerald-950 hover:bg-emerald-100 disabled:opacity-50"
                >
                  Mark Completed
                </button>
              )}
            </div>

            {/* Live Counters: Boarded vs No-Show */}
            <div className="grid grid-cols-3 gap-2 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-center">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  Boarded
                </p>
                <p className="font-mono text-lg font-bold text-emerald-800">
                  {summary.boardedCount}
                </p>
              </div>
              <div className="border-x border-slate-200">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  No-Show
                </p>
                <p className="font-mono text-lg font-bold text-amber-800">
                  {summary.notBoardedCount}
                </p>
              </div>
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  Confirmed
                </p>
                <p className="font-mono text-lg font-bold text-slate-900">
                  {summary.confirmedCount}
                </p>
              </div>
            </div>

            <div
              className="h-2 w-full overflow-hidden rounded-full bg-slate-200"
              aria-hidden="true"
            >
              <div
                className="h-full bg-emerald-600 transition-all"
                style={{ width: `${boardedPct}%` }}
              />
            </div>
          </CardContent>
        </Card>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
            className={cn(
              'flex items-center justify-between gap-2 rounded-md border px-3.5 py-2.5 text-xs',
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
              className="inline-flex min-h-11 min-w-11 items-center justify-center rounded hover:bg-black/5"
              aria-label="Dismiss message"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Quick Search + Filter Bar (44px+ touch targets, 16px input text) */}
        <Card className="border-slate-200 bg-white">
          <CardContent className="space-y-3 p-3.5">
            <search>
              <label htmlFor={searchInputId} className="visually-hidden">
                Search by seat code, last 4 phone digits, PNR, or name
              </label>
              <div className="relative flex items-center">
                <Search
                  className="pointer-events-none absolute left-3 size-4 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  id={searchInputId}
                  type="search"
                  inputMode="search"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Seat, last 4 phone, PNR, name..."
                  className="min-h-11 w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-12 text-base text-slate-900 placeholder:text-slate-400 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-slate-900"
                />
                {searchTerm && (
                  <button
                    type="button"
                    onClick={() => setSearchTerm('')}
                    aria-label="Clear search"
                    className="absolute right-0 inline-flex min-h-11 min-w-11 items-center justify-center text-slate-500 hover:text-slate-900"
                  >
                    <X className="size-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </search>

            {/* Boarding Status Pills */}
            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'ALL', label: `All (${summary.confirmedCount})` },
                  { id: 'PENDING', label: `No-Show (${summary.notBoardedCount})` },
                  { id: 'BOARDED', label: `Boarded (${summary.boardedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    'flex min-h-11 items-center justify-center rounded-md border px-2 text-xs font-semibold transition-colors',
                    statusFilter === tab.id
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {/* Stop Filter Chips (wrap cleanly -> zero horizontal scroll) */}
            {manifest.stops.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                  Filter by Boarding Stop
                </p>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSelectedStopFilter('ALL')}
                    className={cn(
                      'inline-flex min-h-11 items-center rounded-md border px-3 text-xs font-semibold transition-colors',
                      selectedStopFilter === 'ALL'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                    )}
                  >
                    All Stops
                  </button>
                  {manifest.stops.slice(0, -1).map((stop) => {
                    const count = stopCounts.get(stop.stopIndex) ?? 0;
                    const active = selectedStopFilter === stop.stopIndex;
                    return (
                      <button
                        key={stop.id}
                        type="button"
                        onClick={() => setSelectedStopFilter(stop.stopIndex)}
                        className={cn(
                          'inline-flex min-h-11 items-center gap-1 rounded-md border px-3 text-xs font-semibold transition-colors',
                          active
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
                        )}
                      >
                        <span>
                          #{stop.stopIndex} {stop.cityName}
                        </span>
                        <span
                          className={cn(
                            'rounded px-1.5 py-0.5 font-mono text-[10px]',
                            active
                              ? 'bg-white/20 text-white'
                              : 'bg-slate-100 text-slate-600',
                          )}
                        >
                          {count}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Passenger List Grouped by Stop -> Boarding Point */}
        {groupedFiltered.length === 0 ? (
          <Card className="border-slate-200 bg-white">
            <CardContent className="px-4 py-10 text-center text-xs text-slate-500">
              {manifest.passengers.length === 0
                ? 'No confirmed passengers on this trip yet.'
                : 'No passengers match the selected stop, status, or search filter.'}
            </CardContent>
          </Card>
        ) : (
          <div className="space-y-4">
            {groupedFiltered.map((stopGroup) => (
              <section
                key={stopGroup.fromStopIndex}
                aria-label={`Stop ${stopGroup.fromCityName}`}
                className="space-y-2.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-300 bg-slate-900 px-3.5 py-2.5 text-white">
                  <div className="flex items-center gap-2 min-w-0">
                    <MapPin className="size-4 shrink-0 text-emerald-300" aria-hidden="true" />
                    <span className="truncate text-sm font-semibold">
                      #{stopGroup.fromStopIndex} {stopGroup.fromCityName}
                    </span>
                    <span className="font-mono text-xs text-slate-300">
                      {formatOffsetMinutes(stopGroup.departureOffsetMins)}
                    </span>
                  </div>
                  <Badge variant="outline" className="border-white/25 bg-white/10 font-mono text-white">
                    {stopGroup.boardedCount} / {stopGroup.totalCount}
                  </Badge>
                </div>

                {stopGroup.boardingPointGroups.map((bpGroup) => (
                  <div
                    key={bpGroup.boardingPoint}
                    className="space-y-2 rounded-lg border border-slate-200 bg-white p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2">
                      <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-600 break-words">
                        Boarding: {bpGroup.boardingPoint}
                      </h2>
                      <span className="font-mono text-xs font-semibold text-slate-700">
                        {bpGroup.boardedCount}/{bpGroup.passengers.length} boarded
                      </span>
                    </div>

                    <ul className="space-y-2.5">
                      {bpGroup.passengers.map((pax) => {
                        const isBusy = togglingPassengerId === pax.passengerId;
                        return (
                          <li
                            key={pax.passengerId}
                            className={cn(
                              'rounded-lg border p-3 transition-colors',
                              pax.isBoarded
                                ? 'border-emerald-300 bg-emerald-50/40'
                                : 'border-slate-200 bg-slate-50/60',
                            )}
                          >
                            <div className="flex items-start justify-between gap-2.5">
                              <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                <span
                                  className={cn(
                                    'inline-flex min-h-11 min-w-12 shrink-0 items-center justify-center rounded-md px-2 font-mono text-sm font-bold',
                                    pax.isBoarded
                                      ? 'bg-emerald-700 text-white'
                                      : 'bg-slate-900 text-white',
                                  )}
                                >
                                  {pax.seatCode}
                                </span>
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <p className="text-sm font-semibold text-slate-900 break-words">
                                    {pax.name}{' '}
                                    <span className="text-xs font-normal text-slate-500">
                                      ({pax.age}
                                      {pax.gender.charAt(0)})
                                    </span>
                                  </p>
                                  <p className="text-xs text-slate-600 break-words">
                                    Drop: {pax.toCityName} ({pax.droppingPoint})
                                  </p>
                                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                    <span className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] font-medium text-slate-700">
                                      {pax.pnr}
                                    </span>
                                    <span className="font-mono text-xs text-slate-600">
                                      {pax.phone}
                                    </span>
                                  </div>
                                </div>
                              </div>
                            </div>

                            {/* One-Thumb Action Row (44px+ / 48px touch targets, zero overflow) */}
                            <div className="mt-3 flex flex-wrap items-center gap-2">
                              <a
                                href={`tel:${pax.phone}`}
                                className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-900 hover:bg-slate-100"
                                aria-label={`Call ${pax.name} at ${pax.phone}`}
                              >
                                <Phone className="size-4 text-slate-700" aria-hidden="true" />
                                <span>Call</span>
                              </a>

                              <button
                                type="button"
                                disabled={isBusy}
                                aria-pressed={pax.isBoarded}
                                onClick={() =>
                                  boardingMutation.mutate({
                                    passengerId: pax.passengerId,
                                    isBoarded: !pax.isBoarded,
                                  })
                                }
                                className={cn(
                                  'inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-md border px-4 text-sm font-semibold transition-colors disabled:opacity-60',
                                  pax.isBoarded
                                    ? 'border-emerald-700 bg-emerald-700 text-white hover:bg-emerald-800'
                                    : 'border-slate-900 bg-white text-slate-900 hover:bg-slate-100',
                                )}
                              >
                                {pax.isBoarded ? (
                                  <>
                                    <Check className="size-4" aria-hidden="true" />
                                    <span>Boarded</span>
                                  </>
                                ) : (
                                  <>
                                    <UserCheck className="size-4" aria-hidden="true" />
                                    <span>Mark Boarded</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </section>
            ))}
          </div>
        )}
      </div>

      {/* Print-Ready Trip Chart / Manifest (Visible when printing) */}
      <div className="hidden print:block busos-manifest-printable">
        <div className="space-y-4 text-xs text-slate-900">
          <div className="flex items-start justify-between border-b border-slate-300 pb-3">
            <div>
              <h1 className="text-base font-bold">
                {trip.operatorName} — Trip Boarding Manifest
              </h1>
              <p className="mt-0.5 font-semibold">{trip.routeName}</p>
              <p className="text-[11px] text-slate-600">
                Date: {trip.travelDate} | Bus: {trip.busNumber} | Coach:{' '}
                {trip.coachLayoutName} | Driver: {trip.driverName} ({trip.driverPhone})
              </p>
            </div>
            <div className="text-right font-mono">
              <p className="font-bold">
                {summary.boardedCount} / {summary.confirmedCount} Boarded
              </p>
              <p className="text-[11px] text-slate-600">
                No-Show: {summary.notBoardedCount} | Capacity: {trip.totalSeats}
              </p>
            </div>
          </div>

          {groupedAllForPrint.map((stopGroup) => (
            <div key={`print-${stopGroup.fromStopIndex}`} className="space-y-2">
              <h2 className="border-b border-slate-200 bg-slate-100 px-2 py-1 font-bold">
                Stop #{stopGroup.fromStopIndex}: {stopGroup.fromCityName} (
                {formatOffsetMinutes(stopGroup.departureOffsetMins)}) —{' '}
                {stopGroup.boardedCount}/{stopGroup.totalCount} Boarded
              </h2>

              {stopGroup.boardingPointGroups.map((bpGroup) => (
                <div key={`print-bp-${bpGroup.boardingPoint}`} className="space-y-1">
                  <p className="px-2 text-[11px] font-semibold uppercase text-slate-700">
                    Boarding Point: {bpGroup.boardingPoint}
                  </p>
                  <table className="w-full border-collapse border border-slate-300 text-left text-[11px]">
                    <thead>
                      <tr className="bg-slate-50">
                        <th className="border border-slate-300 px-2 py-1">Seat</th>
                        <th className="border border-slate-300 px-2 py-1">PNR</th>
                        <th className="border border-slate-300 px-2 py-1">Passenger</th>
                        <th className="border border-slate-300 px-2 py-1">Phone</th>
                        <th className="border border-slate-300 px-2 py-1">Dropping</th>
                        <th className="border border-slate-300 px-2 py-1 text-center">
                          Boarded
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {bpGroup.passengers.map((pax) => (
                        <tr key={`print-pax-${pax.passengerId}`}>
                          <td className="border border-slate-300 px-2 py-1 font-mono font-bold">
                            {pax.seatCode}
                          </td>
                          <td className="border border-slate-300 px-2 py-1 font-mono">
                            {pax.pnr}
                          </td>
                          <td className="border border-slate-300 px-2 py-1">
                            {pax.name} ({pax.age}/{pax.gender.charAt(0)})
                          </td>
                          <td className="border border-slate-300 px-2 py-1 font-mono">
                            {pax.phone}
                          </td>
                          <td className="border border-slate-300 px-2 py-1">
                            {pax.toCityName} ({pax.droppingPoint})
                          </td>
                          <td className="border border-slate-300 px-2 py-1 text-center font-mono font-bold">
                            {pax.isBoarded ? 'YES' : '[  ]'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
