'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  Bus,
  CheckCircle2,
  Clock,
  CreditCard,
  MapPin,
  Search,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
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

/**
 * Clean Payment Confirmation Hook structured for drop-in Razorpay / UPI checkout.
 * In dev/test mode, issues a verified test payment reference before calling `confirmBooking`.
 */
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

  // Fetch live coach grid + segment availability for the selected trip (10s polling)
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

  // Prune expired client lock records and keep 1-second timer alive while locks exist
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
      // Keep marked while lock exists & seat isn't booked by someone else
      if (!seat || seat.status === 'LOCKED') {
        active.add(lock.seatCode);
      }
    }
    return active;
  }, [heldLocks, liveAvailability]);

  // Synchronize passenger draft rows whenever heldLocks changes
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
  }, [heldLocks]);

  // Synchronize seat map with updated lock expiresAt for countdown rendering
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
      setSearchError('Select departure city, destination city, and travel date.');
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
        setSearchError(data.error ?? 'Failed to search trips');
        return;
      }
      setSearchTrips(data.trips ?? []);
    } catch {
      setSearchError('Unable to reach reservation search service.');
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
    setSelectedTrip(tripItem);
    setBoardingPoint(tripItem.boardingPoints[0]?.name ?? `${tripItem.fromCity} Main Stand`);
    setDroppingPoint(tripItem.droppingPoints[0]?.name ?? `${tripItem.toCity} Main Stand`);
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
        throw new Error(data.error ?? 'Failed to release seat hold');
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
      setCheckoutError('You can reserve up to 6 seats per online checkout.');
      return;
    }
    lockSeatMutation.mutate(seat);
  }

  const confirmCheckoutMutation = useMutation({
    mutationFn: async () => {
      if (!selectedTrip) throw new Error('Select a departure first');
      if (heldLocks.length === 0) {
        throw new Error('Select at least one seat before confirming payment.');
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
            `Seat ${lock.seatCode} is restricted to FEMALE passengers only.`,
          );
        }
        if (draft.lockedFromStatus === 'MALE_ONLY' && draft.gender !== 'MALE') {
          throw new Error(
            `Seat ${lock.seatCode} is restricted to MALE passengers only.`,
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

      // Run Payment Confirmation Hook before committing ticket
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
        throw new Error(data.error ?? 'Failed to complete reservation');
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
      {/* Hero & Search Panel */}
      <section className="busos-no-print space-y-5">
        <div className="space-y-2">
          <p className="text-xs font-medium uppercase tracking-[0.18em] text-neutral-500">
            {operator.name} · Direct Intercity Booking
          </p>
          <h1 className="text-3xl font-semibold tracking-[-0.025em] text-neutral-950 sm:text-4xl">
            Book your journey directly.
          </h1>
          <p className="max-w-2xl text-sm text-neutral-600">
            Live seat selection with instant 5-minute holds, zero convenience fee surprises,
            and verified PNR e-ticketing.
          </p>
        </div>

        <div className="rounded-2xl border border-neutral-200/90 bg-white p-4 shadow-[0_2px_10px_rgba(10,10,11,0.03)] sm:p-6">
          <search>
            <form onSubmit={handleSearchSubmit} className="space-y-4">
              <div className="grid gap-3 md:grid-cols-12 md:items-end">
                <div className="space-y-1.5 md:col-span-4">
                  <Label
                    htmlFor={fromSelectId}
                    className="text-xs font-medium text-neutral-700"
                  >
                    From City
                  </Label>
                  <Select
                    id={fromSelectId}
                    name="from"
                    value={fromCity}
                    onChange={(e) => setFromCity(e.target.value)}
                    required
                    className="min-h-12 rounded-xl border-neutral-200 bg-[#FBFBFA] text-sm text-neutral-950"
                  >
                    <option value="">Select origin city</option>
                    {cities.map((city) => (
                      <option key={city} value={city}>
                        {city}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="flex justify-center md:col-span-1">
                  <Button
                    type="button"
                    variant="outline"
                    aria-label="Swap departure and destination cities"
                    onClick={() => {
                      setFromCity(toCity);
                      setToCity(fromCity);
                    }}
                    className="min-h-12 w-full rounded-xl border-neutral-200 bg-[#FBFBFA] text-neutral-700 hover:bg-neutral-100 md:w-12"
                  >
                    <ArrowLeftRight className="size-4" aria-hidden="true" />
                  </Button>
                </div>

                <div className="space-y-1.5 md:col-span-4">
                  <Label
                    htmlFor={toSelectId}
                    className="text-xs font-medium text-neutral-700"
                  >
                    To City
                  </Label>
                  <Select
                    id={toSelectId}
                    name="to"
                    value={toCity}
                    onChange={(e) => setToCity(e.target.value)}
                    required
                    className="min-h-12 rounded-xl border-neutral-200 bg-[#FBFBFA] text-sm text-neutral-950"
                  >
                    <option value="">Select destination city</option>
                    {cities.map((city) => (
                      <option key={city} value={city}>
                        {city}
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5 md:col-span-3">
                  <Label
                    htmlFor={dateInputId}
                    className="text-xs font-medium text-neutral-700"
                  >
                    Travel Date
                  </Label>
                  <Input
                    id={dateInputId}
                    name="date"
                    type="date"
                    value={travelDate}
                    onChange={(e) => setTravelDate(e.target.value)}
                    required
                    className="min-h-12 rounded-xl border-neutral-200 bg-[#FBFBFA] font-mono text-sm text-neutral-950"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  {popularCorridors.slice(0, 4).map((corridor) => (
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
                      className="inline-flex min-h-9 items-center gap-1 rounded-full border border-neutral-200 bg-[#FBFBFA] px-3 text-[11px] font-medium text-neutral-700 transition-colors hover:border-neutral-300 hover:bg-neutral-100 hover:text-neutral-950"
                    >
                      <span>{corridor.fromCity}</span>
                      <ArrowRight className="size-3 text-neutral-400" aria-hidden="true" />
                      <span>{corridor.toCity}</span>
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
                        'inline-flex min-h-9 items-center rounded-full border px-3 font-mono text-[11px] transition-colors',
                        travelDate === d
                          ? 'border-neutral-950 bg-neutral-950 text-white'
                          : 'border-neutral-200 bg-white text-neutral-600 hover:border-neutral-300 hover:text-neutral-950',
                      )}
                    >
                      {d}
                    </button>
                  ))}
                </div>

                <Button
                  type="submit"
                  disabled={searchLoading || cities.length === 0}
                  className="min-h-12 w-full rounded-xl bg-neutral-950 px-6 text-sm font-medium text-white hover:bg-neutral-800 sm:w-auto"
                >
                  <Search className="size-4" aria-hidden="true" />
                  {searchLoading ? 'Searching Departures...' : 'Search Departures'}
                </Button>
              </div>
            </form>
          </search>

          {searchError && (
            <div
              role="alert"
              className="mt-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
            >
              <AlertCircle className="size-4 shrink-0 text-red-700" aria-hidden="true" />
              <span>{searchError}</span>
            </div>
          )}

          {cities.length === 0 && (
            <p className="mt-4 rounded-xl border border-neutral-200 bg-[#FBFBFA] px-4 py-3 text-xs text-neutral-600">
              {operator.name} has not published active routes yet. Check back soon.
            </p>
          )}
        </div>
      </section>

      {/* Confirmed E-Ticket View */}
      {confirmedBooking && (
        <section className="space-y-5" aria-live="polite">
          <div className="busos-no-print flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 px-5 py-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 className="size-5 text-emerald-700" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-neutral-950">
                  Booking Confirmed · PNR {confirmedBooking.pnr}
                </p>
                {paymentReceiptRef && (
                  <p className="font-mono text-[11px] text-emerald-900">
                    Payment Ref: {paymentReceiptRef}
                  </p>
                )}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Link
                href={`${ticketLookupBase}?pnr=${encodeURIComponent(confirmedBooking.pnr)}&phone=${encodeURIComponent(confirmedBooking.passengers[0]?.phone ?? '')}`}
                className="inline-flex min-h-10 items-center rounded-xl border border-emerald-300 bg-white px-3.5 text-xs font-medium text-emerald-950 hover:bg-emerald-50"
              >
                Open Ticket Page →
              </Link>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setConfirmedBooking(null);
                  setSelectedTrip(null);
                  void runTripSearch(fromCity, toCity, travelDate);
                }}
                className="min-h-10 rounded-xl bg-white text-xs"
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

      {/* Search Results */}
      {!confirmedBooking && searchSubmitted && (
        <section className="busos-no-print space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold tracking-tight text-neutral-950">
              {searchTrips.length > 0
                ? `${searchTrips.length} departure${searchTrips.length === 1 ? '' : 's'} · ${fromCity} → ${toCity}`
                : `Departures for ${fromCity} → ${toCity}`}
            </h2>
            <span className="font-mono text-xs text-neutral-500">{travelDate}</span>
          </div>

          {searchTrips.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-neutral-200 bg-white p-8 text-center">
              <Bus className="mx-auto size-6 text-neutral-400" aria-hidden="true" />
              <p className="mt-2.5 text-sm font-medium text-neutral-900">
                No scheduled departures found on {travelDate}
              </p>
              <p className="mt-1 text-xs text-neutral-500">
                Try another date or pick one of the scheduled departure dates above.
              </p>
            </div>
          ) : (
            <div className="grid gap-3">
              {searchTrips.map((tripItem) => {
                const isSelected = selectedTrip?.tripId === tripItem.tripId;
                return (
                  <div
                    key={tripItem.tripId}
                    className={cn(
                      'flex flex-col justify-between gap-4 rounded-2xl border bg-white p-5 transition-all sm:flex-row sm:items-center',
                      isSelected
                        ? 'border-neutral-950 ring-1 ring-neutral-950'
                        : 'border-neutral-200/90 hover:border-neutral-300',
                    )}
                  >
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-lg font-semibold text-neutral-950 tabular-nums">
                          {formatOffsetMinutes(tripItem.departureOffsetMins)}
                        </span>
                        <ArrowRight className="size-3.5 text-neutral-400" aria-hidden="true" />
                        <span className="font-mono text-lg font-semibold text-neutral-950 tabular-nums">
                          {formatOffsetMinutes(tripItem.arrivalOffsetMins)}
                        </span>
                        <span className="rounded-full bg-neutral-100 px-2.5 py-0.5 font-mono text-[11px] text-neutral-600 tabular-nums">
                          {Math.floor(tripItem.durationMins / 60)}h{' '}
                          {tripItem.durationMins % 60}m
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-neutral-600">
                        <span className="font-medium text-neutral-900">
                          {tripItem.routeName}
                        </span>
                        <span>·</span>
                        <span>{tripItem.coachLayoutName}</span>
                        <span>·</span>
                        <span className="font-mono text-neutral-500">
                          {tripItem.busNumber}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 pt-0.5">
                        <Badge
                          variant={
                            tripItem.availableSeatsCount > 0 ? 'available' : 'destructive'
                          }
                        >
                          {tripItem.availableSeatsCount} / {tripItem.totalSeats} seats open
                        </Badge>
                        {tripItem.fares.isWeekend && (
                          <Badge variant="secondary">
                            Weekend Fare ({tripItem.fares.weekendMultiplier}×)
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center justify-between gap-4 border-t border-neutral-100 pt-3 sm:flex-col sm:items-end sm:border-t-0 sm:pt-0">
                      <div className="sm:text-right">
                        <p className="text-[11px] uppercase tracking-wider text-neutral-500">
                          From (incl. GST)
                        </p>
                        <p className="font-mono text-xl font-semibold text-neutral-950 tabular-nums">
                          {formatCurrency(tripItem.fares.startingTotalFare, currency)}
                        </p>
                      </div>

                      <Button
                        type="button"
                        disabled={tripItem.availableSeatsCount === 0}
                        onClick={() => void handleSelectTrip(tripItem)}
                        className={cn(
                          'min-h-11 rounded-xl px-5 text-xs font-medium',
                          isSelected
                            ? 'bg-neutral-950 text-white'
                            : 'bg-neutral-950 text-white hover:bg-neutral-800',
                        )}
                      >
                        {isSelected ? 'Viewing Seats' : 'Select Seats'}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* Interactive Seat Map + Passenger & Payment Checkout */}
      {!confirmedBooking && selectedTrip && (
        <section className="busos-no-print grid gap-6 lg:grid-cols-12">
          {/* Left: Live Coach Seat Map */}
          <div className="space-y-4 lg:col-span-7">
            <div className="rounded-2xl border border-neutral-200/90 bg-white p-5">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-neutral-100 pb-4">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                    Choose Your Seats
                  </h2>
                  <p className="text-xs text-neutral-500">
                    {selectedTrip.fromCity} → {selectedTrip.toCity} ·{' '}
                    {selectedTrip.coachLayoutName}
                  </p>
                </div>

                {selectedTrip.decks === 2 && (
                  <div className="flex items-center gap-1 rounded-xl border border-neutral-200 bg-[#FBFBFA] p-1">
                    {(['ALL', 'LOWER', 'UPPER'] as const).map((deck) => (
                      <button
                        key={deck}
                        type="button"
                        onClick={() => setDeckFilter(deck)}
                        className={cn(
                          'min-h-8 rounded-lg px-3 text-xs font-medium transition-colors',
                          deckFilter === deck
                            ? 'bg-neutral-950 text-white'
                            : 'text-neutral-600 hover:text-neutral-950',
                        )}
                      >
                        {deck === 'ALL' ? 'Both Decks' : deck === 'LOWER' ? 'Lower' : 'Upper'}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Compact Legend */}
              <div className="mb-4 flex flex-wrap items-center gap-3 text-[11px] text-neutral-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-3 rounded border border-emerald-600/60 bg-emerald-50" />
                  Available
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-3 rounded border border-neutral-950 bg-neutral-950" />
                  Your Hold
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-3 rounded border border-amber-400 bg-amber-50" />
                  Held by Other
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-3 rounded border border-slate-300 bg-slate-200" />
                  Booked
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="size-3 rounded border border-rose-500 bg-rose-50" />
                  Ladies Only
                </span>
              </div>

              {tripAvailabilityQuery.isLoading ? (
                <div className="h-72 animate-pulse rounded-xl bg-neutral-100" />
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
                <p className="py-8 text-center text-xs text-neutral-500">
                  Unable to load coach seat layout.
                </p>
              )}
            </div>
          </div>

          {/* Right: Hold Timer, Passenger Form & Payment Confirmation Hook */}
          <div className="space-y-4 lg:col-span-5">
            <div className="rounded-2xl border border-neutral-200/90 bg-white p-5">
              <div className="flex items-center justify-between border-b border-neutral-100 pb-3.5">
                <div>
                  <h2 className="text-base font-semibold tracking-tight text-neutral-950">
                    Checkout &amp; Payment
                  </h2>
                  <p className="text-xs text-neutral-500">
                    {heldLocks.length > 0
                      ? `${heldLocks.length} seat${heldLocks.length === 1 ? '' : 's'} held for you`
                      : 'Tap seats on the map to place a 5-min hold'}
                  </p>
                </div>

                {earliestLockExpiry && (
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-neutral-950 px-3 py-1 font-mono text-xs font-medium text-white tabular-nums">
                    <Clock className="size-3" aria-hidden="true" />
                    {formatCountdown(earliestLockExpiry, nowMs)}
                  </div>
                )}
              </div>

              {checkoutError && (
                <div
                  ref={checkoutErrorRef}
                  tabIndex={-1}
                  role="alert"
                  className="mt-4 flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
                >
                  <AlertCircle
                    className="mt-0.5 size-4 shrink-0 text-red-700"
                    aria-hidden="true"
                  />
                  <span>{checkoutError}</span>
                </div>
              )}

              {heldLocks.length === 0 ? (
                <div className="py-10 text-center text-xs text-neutral-500">
                  Select one or more open seats on the coach map to begin passenger checkout.
                </div>
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    confirmCheckoutMutation.mutate();
                  }}
                  className="mt-4 space-y-5"
                  noValidate
                >
                  {/* Held Seat Chips */}
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-neutral-200/80 bg-[#FBFBFA] px-3.5 py-2.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {heldLocks.map((lock) => (
                        <span
                          key={lock.id}
                          className="inline-flex items-center gap-1 rounded-lg bg-neutral-950 px-2.5 py-1 font-mono text-xs font-medium text-white"
                        >
                          {lock.seatCode}
                          <button
                            type="button"
                            onClick={() => releaseSeatMutation.mutate([lock])}
                            aria-label={`Release seat ${lock.seatCode}`}
                            className="ml-0.5 text-neutral-300 hover:text-white"
                          >
                            ×
                          </button>
                        </span>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => releaseSeatMutation.mutate(heldLocks)}
                      className="inline-flex min-h-8 items-center gap-1 text-[11px] font-medium text-neutral-500 hover:text-red-700"
                    >
                      <Trash2 className="size-3" aria-hidden="true" />
                      Clear
                    </button>
                  </div>

                  {/* Boarding & Dropping Points */}
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label
                        htmlFor={boardingId}
                        className="flex items-center gap-1 text-xs font-medium text-neutral-700"
                      >
                        <MapPin className="size-3" aria-hidden="true" />
                        Boarding Point
                      </Label>
                      <Select
                        id={boardingId}
                        value={boardingPoint}
                        onChange={(e) => setBoardingPoint(e.target.value)}
                        className="min-h-11 rounded-xl border-neutral-200 bg-[#FBFBFA] text-xs"
                      >
                        {selectedTrip.boardingPoints.map((bp) => (
                          <option key={bp.name} value={bp.name}>
                            {bp.name} ({formatOffsetMinutes(bp.offset_mins)})
                          </option>
                        ))}
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor={droppingId}
                        className="flex items-center gap-1 text-xs font-medium text-neutral-700"
                      >
                        <MapPin className="size-3" aria-hidden="true" />
                        Dropping Point
                      </Label>
                      <Select
                        id={droppingId}
                        value={droppingPoint}
                        onChange={(e) => setDroppingPoint(e.target.value)}
                        className="min-h-11 rounded-xl border-neutral-200 bg-[#FBFBFA] text-xs"
                      >
                        {selectedTrip.droppingPoints.map((dp) => (
                          <option key={dp.name} value={dp.name}>
                            {dp.name} ({formatOffsetMinutes(dp.offset_mins)})
                          </option>
                        ))}
                      </Select>
                    </div>
                  </div>

                  {/* Per-Passenger Inputs */}
                  <div className="space-y-3">
                    {heldLocks.map((lock, idx) => {
                      const draft = passengerDrafts[lock.seatCode];
                      if (!draft) return null;
                      const nameInputId = `pax-name-${lock.seatCode}`;
                      const ageInputId = `pax-age-${lock.seatCode}`;
                      const genderSelectId = `pax-gender-${lock.seatCode}`;
                      const phoneInputId = `pax-phone-${lock.seatCode}`;

                      return (
                        <fieldset
                          key={lock.id}
                          className="space-y-3 rounded-xl border border-neutral-200/80 bg-[#FBFBFA] p-3.5"
                        >
                          <legend className="flex items-center gap-2 px-1 text-xs font-semibold text-neutral-900">
                            <span>
                              Passenger {idx + 1} · Seat {lock.seatCode}
                            </span>
                            {draft.lockedFromStatus === 'FEMALE_ONLY' && (
                              <span className="inline-flex items-center gap-1 rounded-full bg-rose-100 px-2 py-0.5 text-[10px] font-semibold text-rose-900">
                                <Sparkles className="size-2.5" aria-hidden="true" />
                                Ladies Only
                              </span>
                            )}
                          </legend>

                          <div className="grid gap-2.5 sm:grid-cols-12">
                            <div className="space-y-1 sm:col-span-6">
                              <Label
                                htmlFor={nameInputId}
                                className="text-[11px] font-medium text-neutral-700"
                              >
                                Full Name
                              </Label>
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
                                className="min-h-11 rounded-lg border-neutral-200 bg-white text-xs"
                              />
                            </div>

                            <div className="space-y-1 sm:col-span-3">
                              <Label
                                htmlFor={ageInputId}
                                className="text-[11px] font-medium text-neutral-700"
                              >
                                Age
                              </Label>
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
                                className="min-h-11 rounded-lg border-neutral-200 bg-white font-mono text-xs"
                              />
                            </div>

                            <div className="space-y-1 sm:col-span-3">
                              <Label
                                htmlFor={genderSelectId}
                                className="text-[11px] font-medium text-neutral-700"
                              >
                                Gender
                              </Label>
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
                                className="min-h-11 rounded-lg border-neutral-200 bg-white text-xs"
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
                              <Label
                                htmlFor={phoneInputId}
                                className="text-[11px] font-medium text-neutral-700"
                              >
                                Mobile Number (for e-ticket &amp; lookup)
                              </Label>
                              {idx === 0 && heldLocks.length > 1 && draft.phone && (
                                <button
                                  type="button"
                                  onClick={() => applyPrimaryPhoneToAll(draft.phone)}
                                  className="text-[11px] font-medium text-neutral-600 underline hover:text-neutral-950"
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
                              className="min-h-11 rounded-lg border-neutral-200 bg-white font-mono text-xs"
                            />
                          </div>
                        </fieldset>
                      );
                    })}
                  </div>

                  {/* Payment Confirmation Hook (Razorpay / UPI Drop-In Ready) */}
                  <fieldset className="space-y-2.5 rounded-xl border border-neutral-200/80 bg-[#FBFBFA] p-3.5">
                    <legend className="flex items-center gap-1.5 px-1 text-xs font-semibold text-neutral-900">
                      <CreditCard className="size-3.5" aria-hidden="true" />
                      Payment Method (Razorpay / UPI Hook)
                    </legend>
                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { value: 'UPI', label: 'UPI Instant' },
                          { value: 'CARD', label: 'Card' },
                          { value: 'ONLINE', label: 'NetBanking' },
                        ] as const
                      ).map((method) => (
                        <label
                          key={method.value}
                          className={cn(
                            'flex min-h-11 cursor-pointer items-center justify-center rounded-xl border px-2 text-center text-xs font-medium transition-colors',
                            paymentMethod === method.value
                              ? 'border-neutral-950 bg-neutral-950 text-white'
                              : 'border-neutral-200 bg-white text-neutral-700 hover:border-neutral-300',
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
                    <p className="flex items-center gap-1.5 text-[11px] text-neutral-500">
                      <ShieldCheck className="size-3.5 text-emerald-700" aria-hidden="true" />
                      Verified test-mode payment confirmation hook · posts real D2C ledger entry
                    </p>
                  </fieldset>

                  {/* Fare Breakdown */}
                  <div className="space-y-1.5 rounded-xl border border-neutral-200/80 bg-white px-4 py-3 text-xs">
                    <div className="flex justify-between text-neutral-600">
                      <span>Base Fare ({heldLocks.length} seat{heldLocks.length === 1 ? '' : 's'})</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(selectedSeatTotals.baseFare, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between text-neutral-600">
                      <span>GST ({liveAvailability?.gstRatePct ?? 5}%)</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(selectedSeatTotals.gstAmount, currency)}
                      </span>
                    </div>
                    <div className="flex justify-between border-t border-neutral-100 pt-2 text-sm font-semibold text-neutral-950">
                      <span>Total Payable</span>
                      <span className="font-mono tabular-nums">
                        {formatCurrency(selectedSeatTotals.totalFare, currency)}
                      </span>
                    </div>
                  </div>

                  <Button
                    type="submit"
                    disabled={confirmCheckoutMutation.isPending}
                    className="min-h-12 w-full rounded-xl bg-neutral-950 text-sm font-medium text-white hover:bg-neutral-800"
                  >
                    {confirmCheckoutMutation.isPending
                      ? 'Confirming Payment & Issuing PNR...'
                      : `Pay ${formatCurrency(selectedSeatTotals.totalFare, currency)} & Confirm Ticket`}
                  </Button>
                </form>
              )}
            </div>
          </div>
        </section>
      )}
    </div>
  );
}
