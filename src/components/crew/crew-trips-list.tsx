'use client';

import Link from 'next/link';
import { ArrowRight, Calendar, Phone, RefreshCw } from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { CrewTripSummary } from '@/lib/services/crew';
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

interface CrewTripsListProps {
  operatorId: string;
  operatorName: string;
  todayDate: string;
  initialTrips: CrewTripSummary[];
}

export function CrewTripsList({
  operatorId,
  operatorName,
  todayDate,
  initialTrips,
}: CrewTripsListProps) {
  const queryClient = useQueryClient();
  const [viewMode, setViewMode] = useState<'TODAY' | 'ALL_ACTIVE'>('TODAY');
  const [selectedDate, setSelectedDate] = useState<string>(todayDate);
  const [statusFilter, setStatusFilter] = useState<
    'ALL' | 'SCHEDULED' | 'DEPARTED'
  >('ALL');
  const dateInputId = useId();

  useLayoutEffect(() => {
    void queryClient.invalidateQueries({ queryKey: ['crew-trips', operatorId] });
  }, [queryClient, operatorId]);

  const isDefaultToday = viewMode === 'TODAY' && selectedDate === todayDate;

  const tripsQuery = useQuery<{ todayDate: string; trips: CrewTripSummary[] }>({
    queryKey: ['crew-trips', operatorId, viewMode, selectedDate],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (viewMode === 'ALL_ACTIVE') {
        params.set('includeAllDates', 'true');
      } else if (selectedDate) {
        params.set('travelDate', selectedDate);
      }
      const res = await fetch(`/api/crew/trips?${params.toString()}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        todayDate?: string;
        trips?: CrewTripSummary[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to load departures');
      }
      return {
        todayDate: data.todayDate ?? todayDate,
        trips: data.trips ?? [],
      };
    },
    initialData: isDefaultToday ? { todayDate, trips: initialTrips } : undefined,
    refetchInterval: 15_000,
    staleTime: 5_000,
  });

  const trips = useMemo(() => tripsQuery.data?.trips ?? [], [tripsQuery.data]);

  const filteredTrips = useMemo(() => {
    if (statusFilter === 'ALL') return trips;
    return trips.filter((t) => t.status === statusFilter);
  }, [trips, statusFilter]);

  const metrics = useMemo(() => {
    let totalPassengers = 0;
    let totalBoarded = 0;
    for (const trip of trips) {
      totalPassengers += trip.confirmedPassengersCount;
      totalBoarded += trip.boardedCount;
    }
    return {
      tripsCount: trips.length,
      passengersCount: totalPassengers,
      boardedCount: totalBoarded,
    };
  }, [trips]);

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
            Departures
          </h1>
          <p className="mt-1 text-xs text-zinc-500">
            {operatorName} ·{' '}
            {viewMode === 'TODAY'
              ? formatDisplayDate(selectedDate, todayDate)
              : 'All upcoming dates'}
          </p>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => void tripsQuery.refetch()}
          disabled={tripsQuery.isFetching}
          className="h-9 rounded-lg px-3 text-xs"
        >
          <RefreshCw
            className={cn('size-3.5', tripsQuery.isFetching && 'animate-spin')}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      {/* Compact Segmented Filter & Date Scope */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="group"
          aria-label="Filter departures by status"
          className="inline-flex items-center rounded-lg bg-zinc-100/90 p-1"
        >
          {(
            [
              { id: 'ALL', label: 'All' },
              { id: 'SCHEDULED', label: 'Scheduled' },
              { id: 'DEPARTED', label: 'Departed' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setStatusFilter(item.id)}
              aria-pressed={statusFilter === item.id}
              className={cn(
                'h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-all',
                statusFilter === item.id
                  ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-zinc-600 hover:text-zinc-950',
              )}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center rounded-lg border border-black/[0.06] bg-white p-0.5">
            <button
              type="button"
              onClick={() => {
                setViewMode('TODAY');
                setSelectedDate(todayDate);
              }}
              className={cn(
                'h-7 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors',
                viewMode === 'TODAY'
                  ? 'bg-zinc-950 text-white'
                  : 'text-zinc-600 hover:text-zinc-950',
              )}
            >
              Today
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ALL_ACTIVE')}
              className={cn(
                'h-7 cursor-pointer rounded-md px-2.5 text-xs font-medium transition-colors',
                viewMode === 'ALL_ACTIVE'
                  ? 'bg-zinc-950 text-white'
                  : 'text-zinc-600 hover:text-zinc-950',
              )}
            >
              All Dates
            </button>
          </div>

          {viewMode === 'TODAY' && (
            <div className="relative flex items-center">
              <label htmlFor={dateInputId} className="visually-hidden">
                Select departure date
              </label>
              <Calendar
                className="pointer-events-none absolute left-2.5 size-3.5 text-zinc-400"
                aria-hidden="true"
              />
              <input
                id={dateInputId}
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="h-8 rounded-lg border border-black/[0.08] bg-white pl-8 pr-2.5 text-xs font-medium text-zinc-700 shadow-[0_1px_2px_rgba(0,0,0,0.02)] hover:border-zinc-300 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-zinc-950"
              />
            </div>
          )}
        </div>
      </div>

      {/* Slim 3-Metric Strip */}
      <div className={cn(SURFACE_CARD_CLASS, 'grid grid-cols-3 divide-x divide-zinc-100')}>
        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-[11px] font-medium text-zinc-500">
            {viewMode === 'TODAY' ? 'Trips Today' : 'Active Trips'}
          </p>
          <p className="mt-1 text-xl font-semibold tracking-[-0.02em] text-zinc-950 tabular-nums">
            {metrics.tripsCount}
          </p>
        </div>
        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-[11px] font-medium text-zinc-500">Passengers</p>
          <p className="mt-1 text-xl font-semibold tracking-[-0.02em] text-zinc-950 tabular-nums">
            {metrics.passengersCount}
          </p>
        </div>
        <div className="px-4 py-3.5 sm:px-5">
          <p className="text-[11px] font-medium text-zinc-500">Boarded</p>
          <p className="mt-1 text-xl font-semibold tracking-[-0.02em] text-emerald-600 tabular-nums">
            {metrics.boardedCount}
          </p>
        </div>
      </div>

      {tripsQuery.isError && (
        <div role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-xs text-red-900">
          {tripsQuery.error instanceof Error
            ? tripsQuery.error.message
            : 'Unable to fetch trips'}
        </div>
      )}

      {/* Departures List */}
      {filteredTrips.length === 0 ? (
        <div className={cn(SURFACE_CARD_CLASS, 'px-6 py-12 text-center')}>
          <p className="text-sm font-medium text-zinc-950">
            {trips.length === 0
              ? `No departures for ${
                  viewMode === 'TODAY'
                    ? formatDisplayDate(selectedDate, todayDate)
                    : operatorName
                }`
              : `No ${statusFilter.toLowerCase()} departures`}
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            {trips.length === 0
              ? 'Switch to All Dates to inspect upcoming scheduled trips.'
              : 'Select All above to view every active departure.'}
          </p>
          <div className="mt-4 flex justify-center">
            {trips.length === 0 && viewMode === 'TODAY' ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setViewMode('ALL_ACTIVE')}
              >
                Show All Dates
              </Button>
            ) : statusFilter !== 'ALL' ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setStatusFilter('ALL')}
              >
                Show All Departures
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <ul className="space-y-3.5">
          {filteredTrips.map((trip) => {
            const pct =
              trip.confirmedPassengersCount > 0
                ? Math.min(
                    100,
                    Math.round(
                      (trip.boardedCount / trip.confirmedPassengersCount) * 100,
                    ),
                  )
                : 0;
            const routeHeading = formatCityPair(
              trip.originCity,
              trip.destinationCity,
            );

            return (
              <li
                key={trip.id}
                className={cn(SURFACE_CARD_INTERACTIVE_CLASS, 'p-5 sm:p-6')}
              >
                {/* Top Line: Route + Dot Status Pill */}
                <div className="flex items-start justify-between gap-3">
                  <h2 className="text-[18px] leading-snug font-semibold tracking-[-0.02em] text-zinc-950">
                    {routeHeading}
                  </h2>

                  <Badge
                    dot
                    variant={trip.status === 'DEPARTED' ? 'maleOnly' : 'available'}
                    className="shrink-0"
                  >
                    {trip.status === 'DEPARTED' ? 'Departed' : 'Scheduled'}
                  </Badge>
                </div>

                {/* Meta Line: Bus Plate Tag · Human Date · Driver */}
                <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                  <span className={IDENTIFIER_TAG_CLASS}>
                    {formatBusPlate(trip.busNumber)}
                  </span>
                  <span className="text-zinc-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="font-medium text-zinc-600 tabular-nums">
                    {formatDisplayDate(trip.travelDate, todayDate)}
                  </span>
                  <span className="text-zinc-300" aria-hidden="true">
                    ·
                  </span>
                  <span className="text-zinc-600">
                    {toDisplayTitle(trip.driverName)}
                  </span>
                </div>

                {/* Bottom Row: Slim Progress Bar + Compact Right-Aligned Actions */}
                <div className="mt-4 flex flex-col gap-3 border-t border-zinc-100 pt-4 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-3">
                    <div
                      className="h-1.5 w-28 overflow-hidden rounded-full bg-zinc-100 sm:w-36"
                      aria-hidden="true"
                    >
                      <div
                        className={cn(
                          'h-full rounded-full transition-all',
                          pct === 100 ? 'bg-emerald-600' : 'bg-zinc-950',
                        )}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="text-xs font-medium text-zinc-600 tabular-nums">
                      {trip.boardedCount} / {trip.confirmedPassengersCount} boarded
                    </span>
                  </div>

                  <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                    <a
                      href={`tel:${trip.driverPhone}`}
                      aria-label={`Call driver ${toDisplayTitle(trip.driverName)}`}
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg border border-black/[0.08] bg-white px-3.5 text-sm font-medium text-zinc-700 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-all hover:bg-zinc-50 hover:text-zinc-950 active:scale-[0.99] sm:w-auto"
                    >
                      <Phone className="size-3.5" aria-hidden="true" />
                      <span>Call Driver</span>
                    </a>

                    <Link
                      href={`/crew/trips/${trip.id}`}
                      className="inline-flex h-9 w-full items-center justify-center gap-1.5 rounded-lg bg-zinc-950 px-4 text-sm font-medium text-white shadow-xs transition-all hover:bg-zinc-800 active:scale-[0.99] sm:w-auto"
                    >
                      <span>Boarding Chart</span>
                      <ArrowRight className="size-3.5" aria-hidden="true" />
                    </Link>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
