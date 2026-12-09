'use client';

import Link from 'next/link';
import {
  ArrowRight,
  Bus,
  Calendar,
  CheckCircle2,
  Phone,
  RefreshCw,
} from 'lucide-react';
import { useId, useLayoutEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { CrewTripSummary } from '@/lib/services/crew';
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
        throw new Error(data.error ?? 'Failed to load active departures');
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

  const trips = tripsQuery.data?.trips ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Crew Boarding Departures
          </h1>
          <p className="text-xs text-slate-500">
            Active <code className="font-mono">SCHEDULED</code> &amp;{' '}
            <code className="font-mono">DEPARTED</code> coaches for{' '}
            <strong className="text-slate-800">{operatorName}</strong>
          </p>
        </div>

        <Button
          type="button"
          variant="outline"
          onClick={() => void tripsQuery.refetch()}
          disabled={tripsQuery.isFetching}
          className="min-h-11 px-3.5 text-xs"
        >
          <RefreshCw
            className={cn('size-4', tripsQuery.isFetching && 'animate-spin')}
            aria-hidden="true"
          />
          Refresh
        </Button>
      </div>

      {/* Mobile-First Date / Active Filter Controls (44px+ targets) */}
      <Card className="border-slate-200 bg-white">
        <CardContent className="space-y-3 p-3.5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setViewMode('TODAY');
                setSelectedDate(todayDate);
              }}
              className={cn(
                'flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors',
                viewMode === 'TODAY'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              <Calendar className="size-4" aria-hidden="true" />
              Today ({todayDate})
            </button>
            <button
              type="button"
              onClick={() => setViewMode('ALL_ACTIVE')}
              className={cn(
                'flex min-h-11 items-center justify-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors',
                viewMode === 'ALL_ACTIVE'
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              <Bus className="size-4" aria-hidden="true" />
              All Active Trips
            </button>
          </div>

          {viewMode === 'TODAY' && (
            <div className="space-y-1">
              <Label htmlFor={dateInputId} className="text-xs text-slate-600">
                Departure Date
              </Label>
              <Input
                id={dateInputId}
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="min-h-11 text-base"
              />
            </div>
          )}
        </CardContent>
      </Card>

      {tripsQuery.isError && (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900"
        >
          {tripsQuery.error instanceof Error
            ? tripsQuery.error.message
            : 'Unable to fetch trips'}
        </div>
      )}

      {trips.length === 0 ? (
        <Card className="border-slate-200 bg-white">
          <CardContent className="space-y-3 px-5 py-10 text-center text-xs text-slate-500">
            <p className="text-sm font-semibold text-slate-800">
              No scheduled or departed trips for{' '}
              {viewMode === 'TODAY' ? selectedDate : 'this operator'}
            </p>
            <p>
              Tap <strong>All Active Trips</strong> to see upcoming departures scheduled on other
              dates.
            </p>
            {viewMode === 'TODAY' && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setViewMode('ALL_ACTIVE')}
                className="min-h-11 px-4"
              >
                Show All Active Trips
              </Button>
            )}
          </CardContent>
        </Card>
      ) : (
        <ul className="space-y-3">
          {trips.map((trip) => {
            const pct =
              trip.confirmedPassengersCount > 0
                ? Math.min(
                    100,
                    Math.round(
                      (trip.boardedCount / trip.confirmedPassengersCount) * 100,
                    ),
                  )
                : 0;

            return (
              <li key={trip.id}>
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
                              trip.status === 'DEPARTED' ? 'maleOnly' : 'available'
                            }
                          >
                            {trip.status}
                          </Badge>
                          <span className="font-mono text-xs text-slate-500">
                            {trip.travelDate}
                          </span>
                        </div>
                        <h2 className="text-base font-semibold text-slate-900 break-words">
                          {trip.routeName}
                        </h2>
                        <p className="text-xs text-slate-600">
                          {trip.originCity} → {trip.destinationCity} · Driver:{' '}
                          {trip.driverName}
                        </p>
                      </div>
                    </div>

                    {/* Boarding Progress */}
                    <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
                          <CheckCircle2
                            className="size-4 text-emerald-700"
                            aria-hidden="true"
                          />
                          <span className="font-mono text-sm">
                            {trip.boardedCount} / {trip.confirmedPassengersCount} boarded
                          </span>
                        </span>
                        <span className="font-mono text-xs text-slate-500">
                          {trip.pendingCount} pending · {trip.totalSeats} seats
                        </span>
                      </div>
                      <div
                        className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-200"
                        aria-hidden="true"
                      >
                        <div
                          className="h-full bg-emerald-600 transition-all"
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>

                    {/* Large 44px+ Mobile Action Row */}
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`tel:${trip.driverPhone}`}
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 text-xs font-semibold text-slate-800 hover:bg-slate-50"
                        aria-label={`Call driver ${trip.driverName}`}
                      >
                        <Phone className="size-4 text-slate-600" aria-hidden="true" />
                        <span>Driver</span>
                      </a>

                      <Link
                        href={`/crew/trips/${trip.id}`}
                        className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-md bg-slate-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-slate-800"
                      >
                        <span>Open Boarding Chart</span>
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
