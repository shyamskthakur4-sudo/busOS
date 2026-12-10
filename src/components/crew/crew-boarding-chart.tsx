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
import { Button } from '@/components/ui/button';
import { formatOffsetMinutes } from '@/lib/fares/pairs';
import type {
  CrewPassengerManifestItem,
  CrewTripManifest,
  ToggleBoardingResult,
} from '@/lib/services/crew';
import {
  formatBusPlate,
  formatCityPair,
  formatDisplayDate,
  IDENTIFIER_TAG_CLASS,
  SURFACE_CARD_CLASS,
  SURFACE_CARD_INTERACTIVE_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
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
        message: `Trip marked ${nextStatus.toLowerCase()}.`,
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
        fromCityName:
          stopMeta?.cityName ?? stopPax[0]?.fromCityName ?? `Stop ${stopIndex + 1}`,
        departureOffsetMins:
          stopMeta?.departureOffsetMins ??
          stopPax[0]?.fromDepartureOffsetMins ??
          0,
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
  const routeTitle = formatCityPair(trip.originCity, trip.destinationCity);
  const displayDate = formatDisplayDate(trip.travelDate);
  const boardedPct =
    summary.confirmedCount > 0
      ? Math.min(100, Math.round((summary.boardedCount / summary.confirmedCount) * 100))
      : 0;

  return (
    <div className="space-y-6 pb-10">
      <div className="busos-no-print space-y-6">
        {/* Top Action Navigation */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Link
            href="/crew"
            className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950"
          >
            <ArrowLeft className="size-3.5" aria-hidden="true" />
            <span>Departures</span>
          </Link>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void manifestQuery.refetch()}
              disabled={manifestQuery.isFetching}
              className="h-9 px-3 text-xs"
            >
              <RefreshCw
                className={cn('size-3.5', manifestQuery.isFetching && 'animate-spin')}
                aria-hidden="true"
              />
              <span>Refresh</span>
            </Button>

            <Button
              type="button"
              onClick={handlePrintManifest}
              className="h-9 px-4 text-sm font-medium"
            >
              <Printer className="size-3.5" aria-hidden="true" />
              <span>Print Manifest</span>
            </Button>
          </div>
        </div>

        {/* Trip & Progress Summary */}
        <div className={cn(SURFACE_CARD_CLASS, 'p-5 sm:p-6')}>
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-xl font-semibold tracking-[-0.02em] text-zinc-950">
                  {routeTitle}
                </h1>
                <Badge
                  dot
                  variant={
                    trip.status === 'DEPARTED'
                      ? 'maleOnly'
                      : trip.status === 'SCHEDULED'
                        ? 'available'
                        : 'secondary'
                  }
                >
                  {trip.status === 'DEPARTED'
                    ? 'Departed'
                    : trip.status === 'SCHEDULED'
                      ? 'Scheduled'
                      : 'Completed'}
                </Badge>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                <span className={IDENTIFIER_TAG_CLASS}>
                  {formatBusPlate(trip.busNumber)}
                </span>
                <span className="text-zinc-300" aria-hidden="true">
                  ·
                </span>
                <span className="font-medium text-zinc-600 tabular-nums">
                  {displayDate}
                </span>
                <span className="text-zinc-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-zinc-600">
                  {toDisplayTitle(trip.coachLayoutName)}
                </span>
                <span className="text-zinc-300" aria-hidden="true">
                  ·
                </span>
                <span className="text-zinc-600">
                  {toDisplayTitle(trip.driverName)}
                </span>
              </div>
            </div>

            {trip.status === 'SCHEDULED' && (
              <Button
                type="button"
                variant="outline"
                disabled={tripStatusMutation.isPending}
                onClick={() => tripStatusMutation.mutate('DEPARTED')}
                className="h-9 w-full sm:w-auto"
              >
                Mark Departed
              </Button>
            )}
            {trip.status === 'DEPARTED' && (
              <Button
                type="button"
                variant="outline"
                disabled={tripStatusMutation.isPending}
                onClick={() => tripStatusMutation.mutate('COMPLETED')}
                className="h-9 w-full sm:w-auto"
              >
                Mark Completed
              </Button>
            )}
          </div>

          <div className="mt-5 grid grid-cols-3 divide-x divide-zinc-100 border-t border-zinc-100 pt-4">
            <div className="pr-3">
              <p className="text-[11px] font-medium text-zinc-500">Boarded</p>
              <p className="mt-0.5 text-xl font-semibold tracking-[-0.02em] text-emerald-600 tabular-nums">
                {summary.boardedCount}
              </p>
            </div>
            <div className="px-4">
              <p className="text-[11px] font-medium text-zinc-500">Remaining</p>
              <p className="mt-0.5 text-xl font-semibold tracking-[-0.02em] text-amber-600 tabular-nums">
                {summary.notBoardedCount}
              </p>
            </div>
            <div className="pl-4">
              <p className="text-[11px] font-medium text-zinc-500">Total</p>
              <p className="mt-0.5 text-xl font-semibold tracking-[-0.02em] text-zinc-950 tabular-nums">
                {summary.confirmedCount}
              </p>
            </div>
          </div>

          <div
            className="mt-4 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100"
            aria-hidden="true"
          >
            <div
              className={cn(
                'h-full rounded-full transition-all',
                boardedPct === 100 ? 'bg-emerald-600' : 'bg-zinc-950',
              )}
              style={{ width: `${boardedPct}%` }}
            />
          </div>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
            className={cn(
              'flex items-center justify-between gap-2 rounded-xl px-4 py-3 text-xs font-medium',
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
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg hover:bg-black/5"
              aria-label="Dismiss message"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* Search + Segmented Status Filter */}
        <div className={cn(SURFACE_CARD_CLASS, 'space-y-3 p-4')}>
          <search>
            <label htmlFor={searchInputId} className="visually-hidden">
              Search by seat, phone, PNR, or name
            </label>
            <div className="relative flex items-center">
              <Search
                className="pointer-events-none absolute left-3 size-4 text-zinc-400"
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
                className="h-10 w-full rounded-lg border border-zinc-200/90 bg-zinc-50/70 py-2 pl-9 pr-10 text-sm text-zinc-950 placeholder:text-zinc-400 hover:border-zinc-300 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-950"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  aria-label="Clear search"
                  className="absolute right-0 inline-flex size-10 cursor-pointer items-center justify-center text-zinc-400 hover:text-zinc-950"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </search>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Filter passengers by boarding status"
              className="inline-flex items-center rounded-lg bg-zinc-100/90 p-1"
            >
              {(
                [
                  { id: 'ALL', label: `All (${summary.confirmedCount})` },
                  { id: 'PENDING', label: `Pending (${summary.notBoardedCount})` },
                  { id: 'BOARDED', label: `Boarded (${summary.boardedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusFilter(tab.id)}
                  className={cn(
                    'h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-all tabular-nums',
                    statusFilter === tab.id
                      ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                      : 'text-zinc-600 hover:text-zinc-950',
                  )}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {manifest.stops.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => setSelectedStopFilter('ALL')}
                  className={cn(
                    'inline-flex h-8 cursor-pointer items-center rounded-full px-3 text-xs font-medium transition-colors',
                    selectedStopFilter === 'ALL'
                      ? 'bg-zinc-950 text-white'
                      : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70',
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
                        'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors tabular-nums',
                        active
                          ? 'bg-zinc-950 text-white'
                          : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70',
                      )}
                    >
                      <span>{toDisplayTitle(stop.cityName)}</span>
                      <span className={active ? 'text-zinc-300' : 'text-zinc-400'}>
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Stop & Passenger Check-In List */}
        {groupedFiltered.length === 0 ? (
          <div className={cn(SURFACE_CARD_CLASS, 'px-6 py-12 text-center text-xs text-zinc-500')}>
            {manifest.passengers.length === 0
              ? 'No passengers booked on this trip yet.'
              : 'No passengers match the selected filters.'}
          </div>
        ) : (
          <div className="space-y-6">
            {groupedFiltered.map((stopGroup) => (
              <section
                key={stopGroup.fromStopIndex}
                aria-label={`Stop ${toDisplayTitle(stopGroup.fromCityName)}`}
                className="space-y-3"
              >
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2">
                    <MapPin className="size-4 text-zinc-400" aria-hidden="true" />
                    <h2 className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
                      {toDisplayTitle(stopGroup.fromCityName)}
                    </h2>
                    <span className="text-xs text-zinc-500 tabular-nums">
                      {formatOffsetMinutes(stopGroup.departureOffsetMins)}
                    </span>
                  </div>
                  <span className="text-xs font-medium text-zinc-500 tabular-nums">
                    {stopGroup.boardedCount} / {stopGroup.totalCount} boarded
                  </span>
                </div>

                {stopGroup.boardingPointGroups.map((bpGroup) => (
                  <div key={bpGroup.boardingPoint} className="space-y-2">
                    <p className="px-1 text-xs font-medium text-zinc-500">
                      {toDisplayTitle(bpGroup.boardingPoint)}
                    </p>

                    <ul className="space-y-2.5">
                      {bpGroup.passengers.map((pax) => {
                        const isBusy = togglingPassengerId === pax.passengerId;
                        return (
                          <li
                            key={pax.passengerId}
                            className={cn(
                              SURFACE_CARD_INTERACTIVE_CLASS,
                              'p-4 sm:p-5',
                              pax.isBoarded && 'border-emerald-500/20 bg-emerald-50/25',
                            )}
                          >
                            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                              <div className="flex min-w-0 items-start gap-3">
                                <span
                                  className={cn(
                                    'inline-flex h-10 min-w-11 shrink-0 items-center justify-center rounded-lg px-2 text-sm font-semibold tabular-nums',
                                    pax.isBoarded
                                      ? 'bg-emerald-700 text-white'
                                      : 'bg-zinc-950 text-white',
                                  )}
                                >
                                  {pax.seatCode}
                                </span>
                                <div className="min-w-0 flex-1 space-y-1">
                                  <p className="text-sm font-semibold text-zinc-950 break-words">
                                    {toDisplayTitle(pax.name)}{' '}
                                    <span className="text-xs font-normal text-zinc-400 tabular-nums">
                                      ({pax.age}
                                      {pax.gender.charAt(0)})
                                    </span>
                                  </p>
                                  <p className="text-xs text-zinc-500 break-words">
                                    Drop: {toDisplayTitle(pax.toCityName)} ·{' '}
                                    {toDisplayTitle(pax.droppingPoint)}
                                  </p>
                                  <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                                    <span className={IDENTIFIER_TAG_CLASS}>
                                      {pax.pnr}
                                    </span>
                                    <span className="tabular-nums">{pax.phone}</span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center sm:shrink-0">
                                <a
                                  href={`tel:${pax.phone}`}
                                  className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-black/[0.08] bg-white px-3.5 text-sm font-medium text-zinc-700 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:bg-zinc-50 hover:text-zinc-950 active:scale-[0.99] sm:w-auto"
                                  aria-label={`Call ${toDisplayTitle(pax.name)} at ${pax.phone}`}
                                >
                                  <Phone className="size-3.5" aria-hidden="true" />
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
                                    'inline-flex h-9 w-full cursor-pointer items-center justify-center gap-1.5 rounded-lg px-4 text-sm font-medium transition-all active:scale-[0.99] disabled:opacity-60 sm:w-auto',
                                    pax.isBoarded
                                      ? 'bg-emerald-700 text-white shadow-xs hover:bg-emerald-800'
                                      : 'bg-zinc-950 text-white shadow-xs hover:bg-zinc-800',
                                  )}
                                >
                                  {pax.isBoarded ? (
                                    <>
                                      <Check className="size-3.5" aria-hidden="true" />
                                      <span>Boarded</span>
                                    </>
                                  ) : (
                                    <>
                                      <UserCheck className="size-3.5" aria-hidden="true" />
                                      <span>Mark Boarded</span>
                                    </>
                                  )}
                                </button>
                              </div>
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

      {/* Print-Ready Trip Manifest */}
      <div className="hidden print:block busos-manifest-printable">
        <div className="space-y-4 text-xs text-zinc-950">
          <div className="flex items-start justify-between border-b border-zinc-300 pb-3">
            <div>
              <h1 className="text-base font-bold">
                {trip.operatorName} — Trip Boarding Manifest
              </h1>
              <p className="mt-0.5 font-semibold">{routeTitle}</p>
              <p className="text-[11px] text-zinc-600 tabular-nums">
                Date: {displayDate} | Bus: {formatBusPlate(trip.busNumber)} | Coach:{' '}
                {toDisplayTitle(trip.coachLayoutName)} | Driver:{' '}
                {toDisplayTitle(trip.driverName)} ({trip.driverPhone})
              </p>
            </div>
            <div className="text-right tabular-nums">
              <p className="font-bold">
                {summary.boardedCount} / {summary.confirmedCount} Boarded
              </p>
              <p className="text-[11px] text-zinc-600">
                Remaining: {summary.notBoardedCount} | Capacity: {trip.totalSeats}
              </p>
            </div>
          </div>

          {groupedAllForPrint.map((stopGroup) => (
            <div key={`print-${stopGroup.fromStopIndex}`} className="space-y-2">
              <h2 className="border-b border-zinc-200 bg-zinc-100 px-2 py-1 font-bold tabular-nums">
                {toDisplayTitle(stopGroup.fromCityName)} ({formatOffsetMinutes(stopGroup.departureOffsetMins)}) —{' '}
                {stopGroup.boardedCount}/{stopGroup.totalCount} Boarded
              </h2>

              {stopGroup.boardingPointGroups.map((bpGroup) => (
                <div key={`print-bp-${bpGroup.boardingPoint}`} className="space-y-1">
                  <p className="px-2 text-[11px] font-semibold uppercase text-zinc-700">
                    Boarding Point: {toDisplayTitle(bpGroup.boardingPoint)}
                  </p>
                  <table className="w-full border-collapse border border-zinc-300 text-left text-[11px]">
                    <thead>
                      <tr className="bg-zinc-50">
                        <th className="border border-zinc-300 px-2 py-1">Seat</th>
                        <th className="border border-zinc-300 px-2 py-1">PNR</th>
                        <th className="border border-zinc-300 px-2 py-1">Passenger</th>
                        <th className="border border-zinc-300 px-2 py-1">Phone</th>
                        <th className="border border-zinc-300 px-2 py-1">Dropping</th>
                        <th className="border border-zinc-300 px-2 py-1 text-center">
                          Boarded
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {bpGroup.passengers.map((pax) => (
                        <tr key={`print-pax-${pax.passengerId}`}>
                          <td className="border border-zinc-300 px-2 py-1 font-semibold tabular-nums">
                            {pax.seatCode}
                          </td>
                          <td className="border border-zinc-300 px-2 py-1 font-mono">
                            {pax.pnr}
                          </td>
                          <td className="border border-zinc-300 px-2 py-1">
                            {toDisplayTitle(pax.name)} ({pax.age}/{pax.gender.charAt(0)})
                          </td>
                          <td className="border border-zinc-300 px-2 py-1 tabular-nums">
                            {pax.phone}
                          </td>
                          <td className="border border-zinc-300 px-2 py-1">
                            {toDisplayTitle(pax.toCityName)} ({toDisplayTitle(pax.droppingPoint)})
                          </td>
                          <td className="border border-zinc-300 px-2 py-1 text-center font-bold">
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
