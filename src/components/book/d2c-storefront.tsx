'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowLeftRight,
  ArrowRight,
  Bus,
  CheckCircle2,
  Clock,
  MapPin,
  Search,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CoachSeatMap, formatCountdown } from '@/components/pos/coach-seat-map';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type {
  CoachGridCell,
  ComputedSeatAvailability,
  DeckType,
  PassengerGender,
  TripAvailabilityResult,
} from '@/lib/engine/types';
import { formatOffsetMinutes } from '@/lib/fares/pairs';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import type {
  D2cStorefrontCatalog,
  SegmentTripSearchItem,
} from '@/lib/services/public-booking';
import type { RouteStopRecord } from '@/lib/services/routes';
import {
  formatBusPlate,
  formatCityPair,
  formatDisplayDate,
  formatRouteDisplay,
  hasDistinctRouteSubtitle,
  IDENTIFIER_TAG_CLASS,
  SURFACE_CARD_CLASS,
  SURFACE_CARD_INTERACTIVE_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
import { cn, formatCurrency } from '@/lib/utils';
import { D2cTicketCard } from './d2c-ticket-card';

interface HeldLockItem {
  id: string;
  seatCode: string;
  expiresAt: string;
}

interface PassengerFormDraft {
  name: string;
  age: string;
  gender: PassengerGender;
  phone: string;
  lockedFromStatus: 'AVAILABLE' | 'FEMALE_ONLY' | 'MALE_ONLY';
  restrictionReason: string | null;
}

type D2cPaymentMethod = 'UPI' | 'CARD' | 'ONLINE';

interface PaymentConfirmationHookResult {
  paymentReference: string;
  gatewayMode: 'TEST_MODE_RAZORPAY_UPI_HOOK';
}

async function executePaymentConfirmationHook(params: {
  operatorSlug: string;
  paymentMethod: D2cPaymentMethod;
  amount: number;
}): Promise<PaymentConfirmationHookResult> {
  const token = Math.random().toString(36).slice(2, 10).toUpperCase();
  const prefix =
    params.paymentMethod === 'UPI'
      ? 'UPI'
      : params.paymentMethod === 'CARD'
        ? 'CRD'
        : 'NET';
  return {
    paymentReference: `RZP-TEST-${prefix}-${params.operatorSlug.slice(0, 6).toUpperCase()}-${token}`,
    gatewayMode: 'TEST_MODE_RAZORPAY_UPI_HOOK',
  };
}

interface D2cStorefrontProps {
  catalog: D2cStorefrontCatalog;
  basePath: string;
  initialFrom: string;
  initialTo: string;
  initialDate: string;
  initialTrips: SegmentTripSearchItem[];
  initialSearchTriggered: boolean;
}

export function D2cStorefront({
  catalog,
  basePath,
  initialFrom,
  initialTo,
  initialDate,
  initialTrips,
  initialSearchTriggered,
}: D2cStorefrontProps) {
  const queryClient = useQueryClient();
  const { operator, cities, popularCorridors, upcomingDates } = catalog;
  const currency = operator.settings.currency ?? 'INR';

  const defaultFrom =
    initialFrom || popularCorridors[0]?.fromCity || cities[0] || '';
  const defaultTo =
    initialTo ||
    popularCorridors[0]?.toCity ||
    cities.find((c) => c !== defaultFrom) ||
    '';
  const defaultDate =
    initialDate || upcomingDates[0] || new Date().toISOString().slice(0, 10);

  const [fromCity, setFromCity] = useState(defaultFrom);
  const [toCity, setToCity] = useState(defaultTo);
  const [travelDate, setTravelDate] = useState(defaultDate);
  const [searchSubmitted, setSearchSubmitted] = useState(initialSearchTriggered);
  const [searchTrips, setSearchTrips] = useState<SegmentTripSearchItem[]>(initialTrips);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  const [selectedTrip, setSelectedTrip] = useState<SegmentTripSearchItem | null>(null);
  const [bookingStep, setBookingStep] = useState<'seats' | 'checkout'>('seats');
  const [deckFilter, setDeckFilter] = useState<'ALL' | DeckType>('ALL');
  const [heldLocks, setHeldLocks] = useState<HeldLockItem[]>([]);
  const [pendingSeats, setPendingSeats] = useState<Set<string>>(() => new Set());
  const [boardingPoint, setBoardingPoint] = useState('');
  const [droppingPoint, setDroppingPoint] = useState('');
  const [passengerDrafts, setPassengerDrafts] = useState<
    Record<string, PassengerFormDraft>
  >({});
  const [paymentMethod, setPaymentMethod] = useState<D2cPaymentMethod>('UPI');
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [confirmedBooking, setConfirmedBooking] =
    useState<BookingDetailRecord | null>(null);
  const [paymentReceiptRef, setPaymentReceiptRef] = useState<string | null>(null);

  const preLockHintRef = useRef<
    Record<
      string,
      {
        status: 'AVAILABLE' | 'FEMALE_ONLY' | 'MALE_ONLY';
        reason: string | null;
      }
    >
  >({});
  const checkoutErrorRef = useRef<HTMLDivElement>(null);

  const fromSelectId = useId();
  const toSelectId = useId();
  const dateInputId = useId();
  const boardingId = useId();
  const droppingId = useId();

  const ticketLookupBase = `${basePath}/ticket`;

  const tripAvailabilityQuery = useQuery<{
    trip: {
      id: string;
      travelDate: string;
      busNumber: string;
      coachLayoutName: string;
      coachBusType: string;
      totalSeats: number;
      decks: 1 | 2;
      grid: CoachGridCell[];
    };
    stops: RouteStopRecord[];
    availability: TripAvailabilityResult;
  }>({
    queryKey: [
      'd2c-trip-availability',
      operator.slug,
      selectedTrip?.tripId ?? '',
      selectedTrip?.fromStopIndex ?? 0,
      selectedTrip?.toStopIndex ?? 1,
    ],
    enabled: Boolean(selectedTrip && !confirmedBooking),
    queryFn: async () => {
      if (!selectedTrip) throw new Error('No trip selected');
      const qs = new URLSearchParams({
        fromStopIndex: String(selectedTrip.fromStopIndex),
        toStopIndex: String(selectedTrip.toStopIndex),
      });
      const res = await fetch(
        `/api/public/book/${encodeURIComponent(operator.slug)}/trips/${selectedTrip.tripId}/availability?${qs.toString()}`,
        { cache: 'no-store' },
      );
      const data = (await res.json()) as {
        trip?: {
          id: string;
          travelDate: string;
          busNumber: string;
          coachLayoutName: string;
          coachBusType: string;
          totalSeats: number;
          decks: 1 | 2;
          grid: CoachGridCell[];
        };
        stops?: RouteStopRecord[];
        availability?: TripAvailabilityResult;
        error?: string;
      };
      if (!res.ok || !data.trip || !data.availability || !data.stops) {
        throw new Error(data.error ?? 'Failed to fetch live seat availability');
      }
      return {
        trip: data.trip,
        stops: data.stops,
        availability: data.availability,
      };
    },
    refetchInterval: selectedTrip && !confirmedBooking ? 10_000 : false,
    retry: false,
  });

  const liveAvailability = tripAvailabilityQuery.data?.availability ?? null;
  const liveGrid = tripAvailabilityQuery.data?.trip.grid ?? [];

  useEffect(() => {
    if (heldLocks.length === 0) return;
    const interval = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      setHeldLocks((prev) => {
        const active = prev.filter((l) => new Date(l.expiresAt).getTime() > now);
        if (active.length !== prev.length) {
          void queryClient.invalidateQueries({
            queryKey: ['d2c-trip-availability', operator.slug],
          });
        }
        return active;
      });
    }, 1000);
    return () => window.clearInterval(interval);
  }, [heldLocks.length, operator.slug, queryClient]);

  const myLockedSeatSet = useMemo(() => {
    const active = new Set<string>();
    const seatByCode = new Map(
      (liveAvailability?.seats ?? []).map((s) => [s.seatCode, s]),
    );
    for (const lock of heldLocks) {
      const seat = seatByCode.get(lock.seatCode);
      if (!seat || seat.status === 'LOCKED') {
        active.add(lock.seatCode);
      }
    }
    return active;
  }, [heldLocks, liveAvailability]);

  useEffect(() => {
    setPassengerDrafts((prev) => {
      const next: Record<string, PassengerFormDraft> = {};
      for (const lock of heldLocks) {
        if (prev[lock.seatCode]) {
          next[lock.seatCode] = prev[lock.seatCode];
        } else {
          const hint = preLockHintRef.current[lock.seatCode];
          const lockedFromStatus = hint?.status ?? 'AVAILABLE';
          next[lock.seatCode] = {
            name: '',
            age: '',
            gender: lockedFromStatus === 'FEMALE_ONLY' ? 'FEMALE' : 'MALE',
            phone: '',
            lockedFromStatus,
            restrictionReason: hint?.reason ?? null,
          };
        }
      }
      return next;
    });
    if (heldLocks.length === 0 && bookingStep === 'checkout') {
      setBookingStep('seats');
    }
  }, [heldLocks, bookingStep]);

  const seatMapSeatsWithOwnExpiry = useMemo(() => {
    if (!liveAvailability) return [];
    const ownBySeat = new Map(heldLocks.map((l) => [l.seatCode, l]));
    return liveAvailability.seats.map((seat) => {
      const ownLock = ownBySeat.get(seat.seatCode);
      if (ownLock && seat.status === 'LOCKED') {
        return {
          ...seat,
          lockExpiresAt: new Date(ownLock.expiresAt),
        };
      }
      return seat;
    });
  }, [liveAvailability, heldLocks]);

  const selectedSeatTotals = useMemo(() => {
    if (!liveAvailability || heldLocks.length === 0) {
      return { baseFare: 0, gstAmount: 0, totalFare: 0 };
    }
    const byCode = new Map(liveAvailability.seats.map((s) => [s.seatCode, s]));
    let baseFare = 0;
    let gstAmount = 0;
    let totalFare = 0;
    for (const lock of heldLocks) {
      const seat = byCode.get(lock.seatCode);
      if (seat) {
        baseFare += seat.baseFare;
        gstAmount += seat.gstAmount;
        totalFare += seat.totalFare;
      }
    }
    return { baseFare, gstAmount, totalFare };
  }, [liveAvailability, heldLocks]);

  const earliestLockExpiry = useMemo(() => {
    if (heldLocks.length === 0) return null;
    return heldLocks.reduce(
      (min, cur) =>
        new Date(cur.expiresAt).getTime() < new Date(min).getTime()
          ? cur.expiresAt
          : min,
      heldLocks[0].expiresAt,
    );
  }, [heldLocks]);

  async function releaseLocksSilently(tripId: string, lockIds: string[]) {
    if (lockIds.length === 0) return;
    try {
      await fetch(
        `/api/public/book/${encodeURIComponent(operator.slug)}/trips/${tripId}/locks`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ lockIds }),
        },
      );
    } catch {
      // Best-effort cleanup; 5-minute TTL automatically expires holds
    }
  }

  async function runTripSearch(nextFrom: string, nextTo: string, nextDate: string) {
    setSearchError(null);
    setCheckoutError(null);

    if (!nextFrom.trim() || !nextTo.trim() || !nextDate.trim()) {
      setSearchError('Select departure city, destination city, and date.');
      return;
    }
    if (nextFrom.trim().toLowerCase() === nextTo.trim().toLowerCase()) {
      setSearchError('Departure and destination cities must be different.');
      return;
    }

    if (selectedTrip && heldLocks.length > 0) {
      await releaseLocksSilently(
        selectedTrip.tripId,
        heldLocks.map((l) => l.id),
      );
    }

    setSelectedTrip(null);
    setBookingStep('seats');
    setHeldLocks([]);
    setConfirmedBooking(null);
    setSearchLoading(true);
    setSearchSubmitted(true);

    try {
      const qs = new URLSearchParams({
        from: nextFrom.trim(),
        to: nextTo.trim(),
        date: nextDate.trim(),
      });
      const res = await fetch(
        `/api/public/book/${encodeURIComponent(operator.slug)}/trips?${qs.toString()}`,
        { cache: 'no-store' },
      );
      const data = (await res.json()) as {
        trips?: SegmentTripSearchItem[];
        error?: string;
      };
      if (!res.ok) {
        setSearchTrips([]);
        setSearchError(data.error ?? 'Failed to search buses');
        return;
      }
      setSearchTrips(data.trips ?? []);
    } catch {
      setSearchError('Unable to search departures right now.');
    } finally {
      setSearchLoading(false);
    }
  }

  function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    void runTripSearch(fromCity, toCity, travelDate);
  }

  async function handleSelectTrip(tripItem: SegmentTripSearchItem) {
    if (selectedTrip && selectedTrip.tripId !== tripItem.tripId && heldLocks.length > 0) {
      await releaseLocksSilently(
        selectedTrip.tripId,
        heldLocks.map((l) => l.id),
      );
    }
    setConfirmedBooking(null);
    setPaymentReceiptRef(null);
    setCheckoutError(null);
    setHeldLocks([]);
    setBookingStep('seats');
    setSelectedTrip(tripItem);
    setBoardingPoint(tripItem.boardingPoints[0]?.name ?? `${tripItem.fromCity} Main Stand`);
    setDroppingPoint(tripItem.droppingPoints[0]?.name ?? `${tripItem.toCity} Main Stand`);
  }

  async function handleBackToSearchResults() {
    if (selectedTrip && heldLocks.length > 0) {
      await releaseLocksSilently(
        selectedTrip.tripId,
        heldLocks.map((l) => l.id),
      );
    }
    setHeldLocks([]);
    setSelectedTrip(null);
    setBookingStep('seats');
    setCheckoutError(null);
  }

  const lockSeatMutation = useMutation({
    mutationFn: async (seat: ComputedSeatAvailability) => {
      if (!selectedTrip) throw new Error('Select a departure first');
      preLockHintRef.current[seat.seatCode] = {
        status:
          seat.status === 'FEMALE_ONLY'
            ? 'FEMALE_ONLY'
            : seat.status === 'MALE_ONLY'
              ? 'MALE_ONLY'
              : 'AVAILABLE',
        reason: seat.restrictionReason,
      };

      const res = await fetch(
        `/api/public/book/${encodeURIComponent(operator.slug)}/trips/${selectedTrip.tripId}/locks`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seatCodes: [seat.seatCode],
            fromStopIndex: selectedTrip.fromStopIndex,
            toStopIndex: selectedTrip.toStopIndex,
          }),
        },
      );
      const data = (await res.json()) as {
        locks?: HeldLockItem[];
        error?: string;
      };
      if (!res.ok || !data.locks?.length) {
        throw new Error(data.error ?? `Seat ${seat.seatCode} could not be held`);
      }
      return data.locks;
    },
    onMutate: (seat) => {
      setPendingSeats((prev) => new Set(prev).add(seat.seatCode));
      setCheckoutError(null);
    },
    onSuccess: async (newLocks) => {
      setNowMs(Date.now());
      setHeldLocks((prev) => {
        const filtered = prev.filter(
          (l) => !newLocks.some((nl) => nl.seatCode === l.seatCode),
        );
        return [...filtered, ...newLocks];
      });
      await queryClient.invalidateQueries({
        queryKey: ['d2c-trip-availability', operator.slug, selectedTrip?.tripId],
      });
    },
    onError: (err) => {
      setCheckoutError(
        err instanceof Error ? err.message : 'Unable to hold selected seat',
      );
      void queryClient.invalidateQueries({
        queryKey: ['d2c-trip-availability', operator.slug, selectedTrip?.tripId],
      });
    },
    onSettled: (_d, _e, seat) => {
      setPendingSeats((prev) => {
        const next = new Set(prev);
        next.delete(seat.seatCode);
        return next;
      });
    },
  });

  const releaseSeatMutation = useMutation({
    mutationFn: async (locksToRelease: HeldLockItem[]) => {
      if (!selectedTrip || locksToRelease.length === 0) return [];
      const res = await fetch(
        `/api/public/book/${encodeURIComponent(operator.slug)}/trips/${selectedTrip.tripId}/locks`,
        {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            lockIds: locksToRelease.map((l) => l.id),
          }),
        },
      );
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        throw new Error(data.error ?? 'Failed to release seat');
      }
      return locksToRelease.map((l) => l.id);
    },
    onMutate: (locksToRelease) => {
      setPendingSeats((prev) => {
        const next = new Set(prev);
        locksToRelease.forEach((l) => next.add(l.seatCode));
        return next;
      });
      setCheckoutError(null);
    },
    onSuccess: async (releasedIds) => {
      const releasedSet = new Set(releasedIds);
      setHeldLocks((prev) => prev.filter((l) => !releasedSet.has(l.id)));
      await queryClient.invalidateQueries({
        queryKey: ['d2c-trip-availability', operator.slug, selectedTrip?.tripId],
      });
    },
    onError: (err) => {
      setCheckoutError(err instanceof Error ? err.message : 'Release failed');
    },
    onSettled: (_d, _e, locksToRelease) => {
      setPendingSeats((prev) => {
        const next = new Set(prev);
        locksToRelease.forEach((l) => next.delete(l.seatCode));
        return next;
      });
    },
  });

  function handleSeatClick(seat: ComputedSeatAvailability) {
    const existingLock = heldLocks.find((l) => l.seatCode === seat.seatCode);
    if (existingLock) {
      releaseSeatMutation.mutate([existingLock]);
      return;
    }
    if (heldLocks.length >= 6) {
      setCheckoutError('You can select up to 6 seats per booking.');
      return;
    }
    lockSeatMutation.mutate(seat);
  }

  const confirmCheckoutMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTrip) throw new Error('Select a departure first');
      if (heldLocks.length === 0) {
        throw new Error('Select at least one seat before continuing.');
      }

      const passengers = heldLocks.map((lock) => {
        const draft = passengerDrafts[lock.seatCode];
        const ageNum = Number(draft?.age ?? '');
        if (!draft?.name.trim()) {
          throw new Error(`Enter full name for seat ${lock.seatCode}.`);
        }
        if (!Number.isInteger(ageNum) || ageNum < 0 || ageNum > 125) {
          throw new Error(`Enter a valid age (0–125) for seat ${lock.seatCode}.`);
        }
        if (draft.phone.trim().replace(/\D/g, '').length < 5) {
          throw new Error(`Enter a valid phone number for seat ${lock.seatCode}.`);
        }
        if (draft.lockedFromStatus === 'FEMALE_ONLY' && draft.gender !== 'FEMALE') {
          throw new Error(
            `Seat ${lock.seatCode} is reserved for female passengers.`,
          );
        }
        if (draft.lockedFromStatus === 'MALE_ONLY' && draft.gender !== 'MALE') {
          throw new Error(
            `Seat ${lock.seatCode} is reserved for male passengers.`,
          );
        }
        return {
          seatCode: lock.seatCode,
          name: draft.name.trim(),
          age: ageNum,
          gender: draft.gender,
          phone: draft.phone.trim(),
          boardingPoint:
            boardingPoint || `${selectedTrip.fromCity} Main Stand`,
          droppingPoint:
            droppingPoint || `${selectedTrip.toCity} Main Stand`,
        };
      });

      const paymentHookResult = await executePaymentConfirmationHook({
        operatorSlug: operator.slug,
        paymentMethod,
        amount: selectedSeatTotals.totalFare,
      });

      const res = await fetch(
        `/api/public/book/${encodeURIComponent(operator.slug)}/bookings`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            tripId: selectedTrip.tripId,
            fromStopIndex: selectedTrip.fromStopIndex,
            toStopIndex: selectedTrip.toStopIndex,
            paymentMode: paymentMethod,
            paymentReference: paymentHookResult.paymentReference,
            passengers,
            lockIds: heldLocks.map((l) => l.id),
          }),
        },
      );

      const data = (await res.json()) as {
        bookingDetail?: BookingDetailRecord;
        error?: string;
      };
      if (!res.ok || !data.bookingDetail) {
        throw new Error(data.error ?? 'Failed to complete booking');
      }

      return {
        bookingDetail: data.bookingDetail,
        paymentReference: paymentHookResult.paymentReference,
      };
    },
    onMutate: () => {
      setCheckoutError(null);
    },
    onSuccess: async ({ bookingDetail, paymentReference }) => {
      setConfirmedBooking(bookingDetail);
      setPaymentReceiptRef(paymentReference);
      setHeldLocks([]);
      await queryClient.invalidateQueries({
        queryKey: ['d2c-trip-availability', operator.slug],
      });
    },
    onError: (err) => {
      setCheckoutError(
        err instanceof Error ? err.message : 'Unable to confirm booking',
      );
      setTimeout(() => checkoutErrorRef.current?.focus(), 40);
    },
  });

  function applyPrimaryPhoneToAll(sourcePhone: string) {
    setPassengerDrafts((prev) => {
      const next = { ...prev };
      for (const code of Object.keys(next)) {
        next[code] = { ...next[code], phone: sourcePhone };
      }
      return next;
    });
  }

  return (
    <div className="space-y-8">
      {/* Centered Consumer Search Bar (Shown when browsing or searching) */}
      {!selectedTrip && !confirmedBooking && (
        <section className="busos-no-print space-y-6">
          <div className="mx-auto max-w-2xl space-y-2 text-center">
            <h1 className="text-3xl font-semibold tracking-[-0.02em] text-zinc-950 sm:text-4xl">
              Book with {operator.name}
            </h1>
            <p className="text-sm text-zinc-500">
              Select your route and travel date to see available seats and instant fares.
            </p>
          </div>

          <div className={cn(SURFACE_CARD_CLASS, 'mx-auto max-w-4xl rounded-2xl p-5 sm:p-6')}>
            <search>
              <form onSubmit={handleSearchSubmit} className="space-y-4">
                <div className="grid gap-3 md:grid-cols-12 md:items-end">
                  <div className="space-y-1.5 md:col-span-3">
                    <Label htmlFor={fromSelectId}>From</Label>
                    <Select
                      id={fromSelectId}
                      name="from"
                      value={fromCity}
                      onChange={(e) => setFromCity(e.target.value)}
                      required
                      className="h-10 rounded-lg"
                    >
                      <option value="">Origin city</option>
                      {cities.map((city) => (
                        <option key={city} value={city}>
                          {toDisplayTitle(city)}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="flex justify-center md:col-span-1">
                    <Button
                      type="button"
                      variant="outline"
                      aria-label="Swap origin and destination"
                      onClick={() => {
                        setFromCity(toCity);
                        setToCity(fromCity);
                      }}
                      className="h-10 w-full rounded-lg md:w-10"
                    >
                      <ArrowLeftRight className="size-4" aria-hidden="true" />
                    </Button>
                  </div>

                  <div className="space-y-1.5 md:col-span-3">
                    <Label htmlFor={toSelectId}>To</Label>
                    <Select
                      id={toSelectId}
                      name="to"
                      value={toCity}
                      onChange={(e) => setToCity(e.target.value)}
                      required
                      className="h-10 rounded-lg"
                    >
                      <option value="">Destination city</option>
                      {cities.map((city) => (
                        <option key={city} value={city}>
                          {toDisplayTitle(city)}
                        </option>
                      ))}
                    </Select>
                  </div>

                  <div className="space-y-1.5 md:col-span-3">
                    <Label htmlFor={dateInputId}>Date</Label>
                    <Input
                      id={dateInputId}
                      name="date"
                      type="date"
                      value={travelDate}
                      onChange={(e) => setTravelDate(e.target.value)}
                      required
                      className="h-10 rounded-lg text-sm tabular-nums"
                    />
                  </div>

                  <div className="md:col-span-2">
                    <Button
                      type="submit"
                      disabled={searchLoading || cities.length === 0}
                      className="h-10 w-full rounded-lg"
                    >
                      <Search className="size-4" aria-hidden="true" />
                      {searchLoading ? 'Searching...' : 'Search'}
                    </Button>
                  </div>
                </div>

                {(popularCorridors.length > 0 || upcomingDates.length > 0) && (
                  <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                    {popularCorridors.slice(0, 3).map((corridor) => (
                      <button
                        key={`${corridor.fromCity}->${corridor.toCity}`}
                        type="button"
                        onClick={() => {
                          setFromCity(corridor.fromCity);
                          setToCity(corridor.toCity);
                          void runTripSearch(
                            corridor.fromCity,
                            corridor.toCity,
                            travelDate,
                          );
                        }}
                        className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-full bg-zinc-100 px-3 text-[11px] font-medium text-zinc-600 transition-colors hover:bg-zinc-200/70 hover:text-zinc-950"
                      >
                        <span>{toDisplayTitle(corridor.fromCity)}</span>
                        <ArrowRight className="size-3 text-zinc-400" aria-hidden="true" />
                        <span>{toDisplayTitle(corridor.toCity)}</span>
                      </button>
                    ))}
                    {upcomingDates.slice(0, 3).map((d) => (
                      <button
                        key={d}
                        type="button"
                        onClick={() => {
                          setTravelDate(d);
                          if (fromCity && toCity) {
                            void runTripSearch(fromCity, toCity, d);
                          }
                        }}
                        className={cn(
                          'inline-flex h-8 cursor-pointer items-center rounded-full px-3 text-[11px] font-medium transition-colors tabular-nums',
                          travelDate === d
                            ? 'bg-zinc-950 text-white'
                            : 'bg-zinc-100 text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950',
                        )}
                      >
                        {formatDisplayDate(d)}
                      </button>
                    ))}
                  </div>
                )}
              </form>
            </search>

            {searchError && (
              <div
                role="alert"
                className="mt-4 flex items-center gap-2 rounded-xl bg-red-50 px-4 py-3 text-xs text-red-900"
              >
                <AlertCircle className="size-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{searchError}</span>
              </div>
            )}

            {cities.length === 0 && (
              <p className="mt-4 text-center text-xs text-zinc-500">
                {operator.name} has no active routes available right now.
              </p>
            )}
          </div>
        </section>
      )}

      {/* Confirmed E-Ticket View */}
      {confirmedBooking && (
        <section className="mx-auto max-w-3xl space-y-5" aria-live="polite">
          <div className="busos-no-print flex flex-wrap items-center justify-between gap-3 rounded-xl bg-emerald-50 px-5 py-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="size-5 text-emerald-600" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-zinc-950">
                  Booking Confirmed · <span className={IDENTIFIER_TAG_CLASS}>{confirmedBooking.pnr}</span>
                </p>
                {paymentReceiptRef && (
                  <p className="mt-0.5 text-[11px] text-emerald-800 tabular-nums">
                    Payment Ref: {paymentReceiptRef}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button asChild variant="outline" size="sm">
                <Link
                  href={`${ticketLookupBase}?pnr=${encodeURIComponent(confirmedBooking.pnr)}&phone=${encodeURIComponent(confirmedBooking.passengers[0]?.phone ?? '')}`}
                >
                  View Ticket Page
                </Link>
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setConfirmedBooking(null);
                  setSelectedTrip(null);
                  setBookingStep('seats');
                  void runTripSearch(fromCity, toCity, travelDate);
                }}
              >
                Book Another Trip
              </Button>
            </div>
          </div>

          <D2cTicketCard
            booking={confirmedBooking}
            operatorName={operator.name}
            operatorGstNumber={operator.gstNumber}
            currency={currency}
          />
        </section>
      )}

      {/* Search Results (Spacious Trip Cards) */}
      {!confirmedBooking && !selectedTrip && searchSubmitted && (
        <section className="busos-no-print mx-auto max-w-4xl space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold tracking-[-0.01em] text-zinc-950">
              {searchTrips.length > 0
                ? `${searchTrips.length} bus${searchTrips.length === 1 ? '' : 'es'} · ${formatCityPair(fromCity, toCity)}`
                : formatCityPair(fromCity, toCity)}
            </h2>
            <span className="text-xs font-medium text-zinc-500 tabular-nums">
              {formatDisplayDate(travelDate)}
            </span>
          </div>

          {searchTrips.length === 0 ? (
            <div className={cn(SURFACE_CARD_CLASS, 'p-12 text-center')}>
              <Bus className="mx-auto size-6 text-zinc-400" aria-hidden="true" />
              <p className="mt-3 text-sm font-medium text-zinc-950">
                No departures found on {formatDisplayDate(travelDate)}
              </p>
              <p className="mt-1 text-xs text-zinc-500">
                Try another date above to see available buses.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              {searchTrips.map((tripItem) => (
                <div
                  key={tripItem.tripId}
                  className={cn(
                    SURFACE_CARD_INTERACTIVE_CLASS,
                    'flex flex-col justify-between gap-6 p-6 sm:flex-row sm:items-center',
                  )}
                >
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <span className="text-xl font-semibold tracking-[-0.02em] text-zinc-950 tabular-nums">
                        {formatOffsetMinutes(tripItem.departureOffsetMins)}
                      </span>
                      <ArrowRight className="size-4 text-zinc-400" aria-hidden="true" />
                      <span className="text-xl font-semibold tracking-[-0.02em] text-zinc-950 tabular-nums">
                        {formatOffsetMinutes(tripItem.arrivalOffsetMins)}
                      </span>
                      <span className="text-xs text-zinc-400 tabular-nums">
                        ({Math.floor(tripItem.durationMins / 60)}h {tripItem.durationMins % 60}m)
                      </span>
                    </div>

                    <p className="text-sm font-medium text-zinc-950">
                      {toDisplayTitle(tripItem.coachBusType || tripItem.coachLayoutName)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                      {hasDistinctRouteSubtitle(
                        tripItem.routeName,
                        tripItem.fromCity,
                        tripItem.toCity,
                      ) && (
                        <>
                          <span>{formatRouteDisplay(tripItem.routeName)}</span>
                          <span className="text-zinc-300" aria-hidden="true">
                            ·
                          </span>
                        </>
                      )}
                      <span className={IDENTIFIER_TAG_CLASS}>
                        {formatBusPlate(tripItem.busNumber)}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:gap-6">
                    <div className="flex items-center justify-between gap-3 sm:block sm:space-y-1 sm:text-right">
                      <Badge
                        dot
                        variant={
                          tripItem.availableSeatsCount > 0 ? 'available' : 'destructive'
                        }
                      >
                        {tripItem.availableSeatsCount} seats left
                      </Badge>
                      <p className="text-xl font-semibold tracking-[-0.02em] text-zinc-950 tabular-nums">
                        {formatCurrency(tripItem.fares.startingTotalFare, currency)}
                      </p>
                    </div>

                    <Button
                      type="button"
                      disabled={tripItem.availableSeatsCount === 0}
                      onClick={() => void handleSelectTrip(tripItem)}
                      className="w-full sm:w-auto"
                    >
                      Select Seats
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 2-Step Seat Select -> Checkout Flow */}
      {!confirmedBooking && selectedTrip && (
        <section className="busos-no-print space-y-6">
          {/* Clean Step Header */}
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  if (bookingStep === 'checkout') {
                    setBookingStep('seats');
                    setCheckoutError(null);
                  } else {
                    void handleBackToSearchResults();
                  }
                }}
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
                {bookingStep === 'checkout' ? 'Change Seats' : 'All Buses'}
              </Button>
              <div>
                <h2 className="text-base font-semibold tracking-[-0.02em] text-zinc-950">
                  {formatCityPair(selectedTrip.fromCity, selectedTrip.toCity)}
                </h2>
                <p className="text-xs text-zinc-500 tabular-nums">
                  {formatDisplayDate(selectedTrip.travelDate)} ·{' '}
                  {formatOffsetMinutes(selectedTrip.departureOffsetMins)} ·{' '}
                  {toDisplayTitle(selectedTrip.coachBusType || selectedTrip.coachLayoutName)}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 text-xs">
              <span
                className={cn(
                  'rounded-full px-3 py-1 font-medium',
                  bookingStep === 'seats'
                    ? 'bg-zinc-950 text-white'
                    : 'bg-zinc-100 text-zinc-500',
                )}
              >
                1. Seats
              </span>
              <span className="text-zinc-300">→</span>
              <span
                className={cn(
                  'rounded-full px-3 py-1 font-medium',
                  bookingStep === 'checkout'
                    ? 'bg-zinc-950 text-white'
                    : 'bg-zinc-100 text-zinc-500',
                )}
              >
                2. Checkout
              </span>
            </div>
          </div>

          {checkoutError && (
            <div
              ref={checkoutErrorRef}
              tabIndex={-1}
              role="alert"
              className="flex items-center gap-2 rounded-xl bg-red-50 px-4 py-3 text-xs text-red-900"
            >
              <AlertCircle className="size-4 shrink-0 text-red-600" aria-hidden="true" />
              <span>{checkoutError}</span>
            </div>
          )}

          {/* STEP 1: SEAT SELECTION */}
          {bookingStep === 'seats' && (
            <div className="grid gap-6 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)] lg:items-start">
              <div className={cn(SURFACE_CARD_CLASS, 'p-6')}>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-4">
                  <div className="flex flex-wrap items-center gap-4 text-xs text-zinc-500">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-3 rounded border border-emerald-300 bg-white" />
                      Available
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-3 rounded bg-zinc-950" />
                      Selected
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-3 rounded bg-zinc-200" />
                      Booked
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="size-3 rounded border border-rose-200 bg-rose-50" />
                      Ladies Only
                    </span>
                  </div>

                  {selectedTrip.decks === 2 && (
                    <div className="inline-flex rounded-lg bg-zinc-100/90 p-1 text-xs">
                      {(['ALL', 'LOWER', 'UPPER'] as const).map((deck) => (
                        <button
                          key={deck}
                          type="button"
                          onClick={() => setDeckFilter(deck)}
                          className={cn(
                            'h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-all',
                            deckFilter === deck
                              ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                              : 'text-zinc-600 hover:text-zinc-950',
                          )}
                        >
                          {deck === 'ALL' ? 'Both' : deck === 'LOWER' ? 'Lower' : 'Upper'}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pt-5">
                  {tripAvailabilityQuery.isLoading ? (
                    <div className="h-72 animate-pulse rounded-xl bg-zinc-100" />
                  ) : liveAvailability && liveGrid.length > 0 ? (
                    <CoachSeatMap
                      grid={liveGrid}
                      seats={seatMapSeatsWithOwnExpiry}
                      currentUserId="d2c-guest"
                      nowMs={nowMs}
                      deckFilter={deckFilter}
                      currency={currency}
                      pendingSeatCodes={pendingSeats}
                      selectedSeatOverride={myLockedSeatSet}
                      onSeatClick={handleSeatClick}
                    />
                  ) : (
                    <p className="py-10 text-center text-xs text-zinc-500">
                      Unable to load seat layout.
                    </p>
                  )}
                </div>
              </div>

              <aside className={cn(SURFACE_CARD_CLASS, 'p-6 lg:sticky lg:top-20')}>
                <div className="flex items-center justify-between pb-4">
                  <h3 className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
                    Your Selection
                  </h3>
                  {earliestLockExpiry && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700 tabular-nums">
                      <Clock className="size-3" aria-hidden="true" />
                      {formatCountdown(earliestLockExpiry, nowMs)}
                    </span>
                  )}
                </div>

                {heldLocks.length === 0 ? (
                  <p className="border-t border-zinc-100 pt-5 text-xs text-zinc-500">
                    Tap any available seat on the map to reserve it for 5 minutes.
                  </p>
                ) : (
                  <div className="space-y-5 border-t border-zinc-100 pt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap gap-1.5">
                        {heldLocks.map((lock) => (
                          <span
                            key={lock.id}
                            className="inline-flex items-center gap-1 rounded-lg bg-zinc-950 px-2.5 py-1 text-xs font-medium text-white tabular-nums"
                          >
                            {lock.seatCode}
                            <button
                              type="button"
                              onClick={() => releaseSeatMutation.mutate([lock])}
                              aria-label={`Remove seat ${lock.seatCode}`}
                              className="cursor-pointer text-zinc-300 hover:text-white"
                            >
                              <X className="size-3" aria-hidden="true" />
                            </button>
                          </span>
                        ))}
                      </div>
                      <button
                        type="button"
                        onClick={() => releaseSeatMutation.mutate(heldLocks)}
                        className="cursor-pointer text-xs text-zinc-500 hover:text-red-600"
                      >
                        Clear
                      </button>
                    </div>

                    <div className="space-y-1.5 border-t border-zinc-100 pt-4 text-xs">
                      <div className="flex justify-between text-zinc-500">
                        <span>Base Fare</span>
                        <span className="tabular-nums">
                          {formatCurrency(selectedSeatTotals.baseFare, currency)}
                        </span>
                      </div>
                      <div className="flex justify-between text-zinc-500">
                        <span>GST ({liveAvailability?.gstRatePct ?? 5}%)</span>
                        <span className="tabular-nums">
                          {formatCurrency(selectedSeatTotals.gstAmount, currency)}
                        </span>
                      </div>
                      <div className="flex justify-between pt-1.5 text-sm font-semibold text-zinc-950">
                        <span>Total</span>
                        <span className="tabular-nums">
                          {formatCurrency(selectedSeatTotals.totalFare, currency)}
                        </span>
                      </div>
                    </div>

                    <div className="flex justify-end">
                      <Button
                        type="button"
                        className="w-full sm:w-auto"
                        onClick={() => {
                          setCheckoutError(null);
                          setBookingStep('checkout');
                        }}
                      >
                        Continue to Checkout
                        <ArrowRight className="size-4" aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                )}
              </aside>
            </div>
          )}

          {/* STEP 2: PASSENGER DETAILS & PAYMENT */}
          {bookingStep === 'checkout' && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                confirmCheckoutMutation.mutate();
              }}
              noValidate
              className={cn(SURFACE_CARD_CLASS, 'mx-auto max-w-2xl space-y-6 p-6')}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 pb-4">
                <div>
                  <h3 className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
                    Passenger Details &amp; Payment
                  </h3>
                  <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
                    Seats: {heldLocks.map((l) => l.seatCode).join(', ')}
                  </p>
                </div>

                {earliestLockExpiry && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-zinc-100 px-3 py-1 text-xs font-medium text-zinc-800 tabular-nums">
                    <Clock className="size-3.5" aria-hidden="true" />
                    Hold {formatCountdown(earliestLockExpiry, nowMs)}
                  </span>
                )}
              </div>

              {/* Boarding & Dropping */}
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor={boardingId} className="flex items-center gap-1.5">
                    <MapPin className="size-3.5 text-zinc-400" aria-hidden="true" />
                    Boarding Point
                  </Label>
                  <Select
                    id={boardingId}
                    value={boardingPoint}
                    onChange={(e) => setBoardingPoint(e.target.value)}
                    className="h-10 rounded-lg"
                  >
                    {selectedTrip.boardingPoints.map((bp) => (
                      <option key={bp.name} value={bp.name}>
                        {toDisplayTitle(bp.name)} ({formatOffsetMinutes(bp.offset_mins)})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={droppingId} className="flex items-center gap-1.5">
                    <MapPin className="size-3.5 text-zinc-400" aria-hidden="true" />
                    Dropping Point
                  </Label>
                  <Select
                    id={droppingId}
                    value={droppingPoint}
                    onChange={(e) => setDroppingPoint(e.target.value)}
                    className="h-10 rounded-lg"
                  >
                    {selectedTrip.droppingPoints.map((dp) => (
                      <option key={dp.name} value={dp.name}>
                        {toDisplayTitle(dp.name)} ({formatOffsetMinutes(dp.offset_mins)})
                      </option>
                    ))}
                  </Select>
                </div>
              </div>

              {/* Passengers */}
              <div className="divide-y divide-zinc-100 border-t border-zinc-100">
                {heldLocks.map((lock, idx) => {
                  const draft = passengerDrafts[lock.seatCode];
                  if (!draft) return null;
                  const nameInputId = `pax-name-${lock.seatCode}`;
                  const ageInputId = `pax-age-${lock.seatCode}`;
                  const genderSelectId = `pax-gender-${lock.seatCode}`;
                  const phoneInputId = `pax-phone-${lock.seatCode}`;

                  return (
                    <fieldset key={lock.id} className="space-y-3 py-5 first:pt-4 last:pb-0">
                      <legend className="flex items-center gap-2 text-xs font-semibold text-zinc-950 tabular-nums">
                        <span>
                          Passenger {idx + 1} · Seat {lock.seatCode}
                        </span>
                        {draft.lockedFromStatus === 'FEMALE_ONLY' && (
                          <Badge variant="femaleOnly">Ladies Only</Badge>
                        )}
                      </legend>

                      <div className="grid gap-3 sm:grid-cols-12">
                        <div className="space-y-1 sm:col-span-6">
                          <Label htmlFor={nameInputId}>Full Name</Label>
                          <Input
                            id={nameInputId}
                            autoComplete="name"
                            value={draft.name}
                            onChange={(e) =>
                              setPassengerDrafts((prev) => ({
                                ...prev,
                                [lock.seatCode]: {
                                  ...prev[lock.seatCode],
                                  name: e.target.value,
                                },
                              }))
                            }
                            placeholder="Passenger name"
                            required
                            className="h-10 rounded-lg"
                          />
                        </div>

                        <div className="space-y-1 sm:col-span-3">
                          <Label htmlFor={ageInputId}>Age</Label>
                          <Input
                            id={ageInputId}
                            type="text"
                            inputMode="numeric"
                            pattern="\d{1,3}"
                            value={draft.age}
                            onChange={(e) =>
                              setPassengerDrafts((prev) => ({
                                ...prev,
                                [lock.seatCode]: {
                                  ...prev[lock.seatCode],
                                  age: e.target.value.replace(/\D/g, '').slice(0, 3),
                                },
                              }))
                            }
                            placeholder="28"
                            required
                            className="h-10 rounded-lg tabular-nums"
                          />
                        </div>

                        <div className="space-y-1 sm:col-span-3">
                          <Label htmlFor={genderSelectId}>Gender</Label>
                          <Select
                            id={genderSelectId}
                            value={draft.gender}
                            onChange={(e) =>
                              setPassengerDrafts((prev) => ({
                                ...prev,
                                [lock.seatCode]: {
                                  ...prev[lock.seatCode],
                                  gender: e.target.value as PassengerGender,
                                },
                              }))
                            }
                            className="h-10 rounded-lg"
                          >
                            <option value="FEMALE">Female</option>
                            <option
                              value="MALE"
                              disabled={draft.lockedFromStatus === 'FEMALE_ONLY'}
                            >
                              Male
                            </option>
                            <option
                              value="OTHER"
                              disabled={
                                draft.lockedFromStatus === 'FEMALE_ONLY' ||
                                draft.lockedFromStatus === 'MALE_ONLY'
                              }
                            >
                              Other
                            </option>
                          </Select>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between">
                          <Label htmlFor={phoneInputId}>Mobile Number</Label>
                          {idx === 0 && heldLocks.length > 1 && draft.phone && (
                            <button
                              type="button"
                              onClick={() => applyPrimaryPhoneToAll(draft.phone)}
                              className="cursor-pointer text-xs font-medium text-zinc-600 underline hover:text-zinc-950"
                            >
                              Copy to all
                            </button>
                          )}
                        </div>
                        <Input
                          id={phoneInputId}
                          type="tel"
                          inputMode="numeric"
                          autoComplete="tel"
                          value={draft.phone}
                          onChange={(e) =>
                            setPassengerDrafts((prev) => ({
                              ...prev,
                              [lock.seatCode]: {
                                ...prev[lock.seatCode],
                                phone: e.target.value,
                              },
                            }))
                          }
                          placeholder="9880012345"
                          required
                          className="h-10 rounded-lg tabular-nums"
                        />
                      </div>
                    </fieldset>
                  );
                })}
              </div>

              {/* Payment Method */}
              <fieldset className="space-y-2.5 border-t border-zinc-100 pt-5">
                <legend className="text-xs font-semibold text-zinc-950">
                  Payment Method
                </legend>
                <div className="grid grid-cols-3 gap-2.5">
                  {(
                    [
                      { value: 'UPI', label: 'UPI' },
                      { value: 'CARD', label: 'Card' },
                      { value: 'ONLINE', label: 'NetBanking' },
                    ] as const
                  ).map((method) => (
                    <label
                      key={method.value}
                      className={cn(
                        'flex h-10 cursor-pointer items-center justify-center rounded-lg border text-xs font-medium transition-colors',
                        paymentMethod === method.value
                          ? 'border-zinc-950 bg-zinc-950 text-white'
                          : 'border-black/[0.08] bg-white text-zinc-700 hover:bg-zinc-50',
                      )}
                    >
                      <input
                        type="radio"
                        name="d2c_payment_method"
                        value={method.value}
                        checked={paymentMethod === method.value}
                        onChange={() => setPaymentMethod(method.value)}
                        className="visually-hidden"
                      />
                      {method.label}
                    </label>
                  ))}
                </div>
                <p className="flex items-center gap-1.5 text-[11px] text-zinc-500">
                  <ShieldCheck className="size-3.5 text-emerald-600" aria-hidden="true" />
                  Instant ticket confirmation after payment
                </p>
              </fieldset>

              {/* Fare Summary */}
              <div className="space-y-1.5 border-t border-zinc-100 pt-5 text-xs">
                <div className="flex justify-between text-zinc-500">
                  <span>
                    Base Fare ({heldLocks.length} seat
                    {heldLocks.length === 1 ? '' : 's'})
                  </span>
                  <span className="tabular-nums">
                    {formatCurrency(selectedSeatTotals.baseFare, currency)}
                  </span>
                </div>
                <div className="flex justify-between text-zinc-500">
                  <span>GST ({liveAvailability?.gstRatePct ?? 5}%)</span>
                  <span className="tabular-nums">
                    {formatCurrency(selectedSeatTotals.gstAmount, currency)}
                  </span>
                </div>
                <div className="flex justify-between pt-1.5 text-base font-semibold text-zinc-950">
                  <span>Total Payable</span>
                  <span className="tabular-nums">
                    {formatCurrency(selectedSeatTotals.totalFare, currency)}
                  </span>
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  disabled={confirmCheckoutMutation.isPending}
                  className="w-full sm:w-auto"
                >
                  {confirmCheckoutMutation.isPending
                    ? 'Confirming Payment...'
                    : `Pay ${formatCurrency(selectedSeatTotals.totalFare, currency)} & Confirm Ticket`}
                </Button>
              </div>
            </form>
          )}
        </section>
      )}
    </div>
  );
}
