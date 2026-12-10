'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  HelpCircle,
  RefreshCw,
  ShieldAlert,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type {
  ComputedSeatAvailability,
  DeckType,
  PassengerGender,
  PaymentMode,
  TripAvailabilityResult,
} from '@/lib/engine/types';
import { formatOffsetMinutes } from '@/lib/fares/pairs';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import type { TripPosDetail } from '@/lib/services/trips';
import {
  formatBusPlate,
  formatCityPair,
  formatDisplayDate,
  formatRouteDisplay,
  IDENTIFIER_TAG_CLASS,
  SURFACE_CARD_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
import { cn, formatCurrency } from '@/lib/utils';
import { CoachSeatMap, formatCountdown } from './coach-seat-map';
import { TicketReceiptDialog } from './ticket-receipt-dialog';

interface PosTerminalProps {
  detail: TripPosDetail;
  currentUserId: string;
  actingUserName: string;
  initialAvailability: TripAvailabilityResult | null;
  initialAvailabilityError?: string | null;
}

interface PassengerDraft {
  name: string;
  age: string;
  gender: PassengerGender;
  phone: string;
  boardingPoint: string;
  droppingPoint: string;
  lockedFromStatus: 'AVAILABLE' | 'FEMALE_ONLY' | 'MALE_ONLY';
  restrictionReason: string | null;
}

const COUNTER_PAYMENT_MODES: ReadonlyArray<{
  value: Extract<PaymentMode, 'CASH' | 'UPI' | 'CARD'>;
  label: string;
}> = [
  { value: 'CASH', label: 'Cash' },
  { value: 'UPI', label: 'UPI' },
  { value: 'CARD', label: 'Card' },
];

export function PosTerminal({
  detail,
  currentUserId,
  actingUserName,
  initialAvailability,
  initialAvailabilityError = null,
}: PosTerminalProps) {
  const queryClient = useQueryClient();
  const { trip, operator, stops, fareSegments } = detail;
  const currency = operator.settings.currency ?? 'INR';

  const defaultFrom = 0;
  const defaultTo = Math.max(1, stops.length - 1);

  const [fromStopIndex, setFromStopIndex] = useState<number>(defaultFrom);
  const [toStopIndex, setToStopIndex] = useState<number>(defaultTo);
  const [deckFilter, setDeckFilter] = useState<'ALL' | DeckType>('ALL');
  const [paymentMode, setPaymentMode] = useState<
    Extract<PaymentMode, 'CASH' | 'UPI' | 'CARD'>
  >('CASH');

  const [passengerDrafts, setPassengerDrafts] = useState<
    Record<string, PassengerDraft>
  >({});
  const [pendingSeatCodes, setPendingSeatCodes] = useState<Set<string>>(
    () => new Set(),
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(
    initialAvailabilityError &&
      fareSegments.some(
        (f) => f.fromStopIndex === defaultFrom && f.toStopIndex === defaultTo,
      )
      ? { type: 'error', message: initialAvailabilityError }
      : null,
  );
  const [receiptBooking, setReceiptBooking] =
    useState<BookingDetailRecord | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  const preLockHintsRef = useRef<
    Record<
      string,
      {
        status: 'AVAILABLE' | 'FEMALE_ONLY' | 'MALE_ONLY';
        reason: string | null;
      }
    >
  >({});
  const firstPassengerNameRef = useRef<HTMLInputElement | null>(null);
  const lastExpiredInvalidateAtRef = useRef<number>(0);
  const shortcutsWrapperRef = useRef<HTMLDivElement>(null);

  const fromSelectId = useId();
  const toSelectId = useId();
  const shortcutsPopoverId = useId();

  const fromStop = useMemo(
    () => stops.find((s) => s.stopIndex === fromStopIndex) ?? stops[0],
    [stops, fromStopIndex],
  );
  const toStop = useMemo(
    () =>
      stops.find((s) => s.stopIndex === toStopIndex) ?? stops[stops.length - 1],
    [stops, toStopIndex],
  );

  const boardingOptions = useMemo(() => {
    if (!fromStop) return [];
    if (fromStop.boardingPoints.length > 0) {
      return fromStop.boardingPoints;
    }
    return [
      {
        name: `${fromStop.cityName} Main Stand`,
        offset_mins: fromStop.departureOffsetMins,
      },
    ];
  }, [fromStop]);

  const droppingOptions = useMemo(() => {
    if (!toStop) return [];
    if (toStop.boardingPoints.length > 0) {
      return toStop.boardingPoints;
    }
    return [
      {
        name: `${toStop.cityName} Main Stand`,
        offset_mins: toStop.arrivalOffsetMins,
      },
    ];
  }, [toStop]);

  const tripGrid = trip.grid;
  const staticCellByCode = useMemo(() => {
    const map = new Map<string, (typeof tripGrid)[number]>();
    for (const cell of tripGrid) {
      if (cell.seat_code) {
        map.set(cell.seat_code, cell);
      }
    }
    return map;
  }, [tripGrid]);

  const isInitialSegment =
    fromStopIndex === defaultFrom && toStopIndex === defaultTo;

  const activeFareRow = useMemo(
    () =>
      fareSegments.find(
        (f) =>
          f.fromStopIndex === fromStopIndex && f.toStopIndex === toStopIndex,
      ) ?? null,
    [fareSegments, fromStopIndex, toStopIndex],
  );

  const availabilityQuery = useQuery<TripAvailabilityResult>({
    queryKey: ['trip-availability', trip.id, fromStopIndex, toStopIndex],
    enabled: Boolean(activeFareRow),
    queryFn: async () => {
      const params = new URLSearchParams({
        fromStopIndex: String(fromStopIndex),
        toStopIndex: String(toStopIndex),
      });
      const res = await fetch(
        `/api/trips/${trip.id}/availability?${params.toString()}`,
        { cache: 'no-store' },
      );
      const data = (await res.json()) as {
        availability?: TripAvailabilityResult;
        error?: string;
      };
      if (!res.ok || !data.availability) {
        throw new Error(data.error ?? 'Failed to load seat availability');
      }
      return data.availability;
    },
    initialData:
      isInitialSegment && initialAvailability ? initialAvailability : undefined,
    refetchInterval: activeFareRow ? 10_000 : false,
    refetchOnWindowFocus: Boolean(activeFareRow),
    retry: false,
  });

  const availability = availabilityQuery.data ?? null;

  const myLockedSeats = useMemo(() => {
    if (!availability) return [];
    return availability.seats.filter(
      (s) => s.status === 'LOCKED' && s.lockedByUserId === currentUserId,
    );
  }, [availability, currentUserId]);

  const hasAnyActiveLocks = useMemo(
    () => availability?.seats.some((s) => s.status === 'LOCKED') ?? false,
    [availability],
  );

  useLayoutEffect(() => {
    if (activeFareRow) {
      void queryClient.invalidateQueries({
        queryKey: ['trip-availability', trip.id],
      });
    }
    return () => {
      setFeedback(null);
      setShortcutsOpen(false);
    };
  }, [queryClient, trip.id, activeFareRow]);

  useEffect(() => {
    if (!shortcutsOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (
        shortcutsWrapperRef.current &&
        !shortcutsWrapperRef.current.contains(e.target as Node)
      ) {
        setShortcutsOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShortcutsOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [shortcutsOpen]);

  // 1-second live lock countdown ticker + auto-refresh upon expiry
  useEffect(() => {
    if (!hasAnyActiveLocks) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setNowMs(now);
      const hasExpired = availability?.seats.some(
        (s) =>
          s.status === 'LOCKED' &&
          s.lockExpiresAt &&
          new Date(s.lockExpiresAt).getTime() <= now,
      );
      if (
        hasExpired &&
        !availabilityQuery.isFetching &&
        now - lastExpiredInvalidateAtRef.current >= 5_000
      ) {
        lastExpiredInvalidateAtRef.current = now;
        void queryClient.invalidateQueries({
          queryKey: ['trip-availability', trip.id],
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    hasAnyActiveLocks,
    availability,
    availabilityQuery.isFetching,
    queryClient,
    trip.id,
  ]);

  useEffect(() => {
    const defaultBoarding = boardingOptions[0]?.name ?? '';
    const defaultDropping = droppingOptions[0]?.name ?? '';

    setPassengerDrafts((prev) => {
      const next: Record<string, PassengerDraft> = {};
      for (const seat of myLockedSeats) {
        if (prev[seat.seatCode]) {
          next[seat.seatCode] = prev[seat.seatCode];
        } else {
          const hint = preLockHintsRef.current[seat.seatCode];
          const staticQuota = staticCellByCode.get(seat.seatCode)?.gender_quota;
          const lockedFromStatus =
            hint?.status ??
            (staticQuota === 'FEMALE_ONLY'
              ? 'FEMALE_ONLY'
              : staticQuota === 'MALE_ONLY'
                ? 'MALE_ONLY'
                : 'AVAILABLE');
          const defaultGender: PassengerGender =
            lockedFromStatus === 'FEMALE_ONLY' ? 'FEMALE' : 'MALE';

          next[seat.seatCode] = {
            name: '',
            age: '',
            gender: defaultGender,
            phone: '',
            boardingPoint: defaultBoarding,
            droppingPoint: defaultDropping,
            lockedFromStatus,
            restrictionReason: hint?.reason ?? null,
          };
        }
      }
      return next;
    });
  }, [myLockedSeats, boardingOptions, droppingOptions, staticCellByCode]);

  const lockMutation = useMutation({
    mutationFn: async (seat: ComputedSeatAvailability) => {
      preLockHintsRef.current[seat.seatCode] = {
        status:
          seat.status === 'FEMALE_ONLY'
            ? 'FEMALE_ONLY'
            : seat.status === 'MALE_ONLY'
              ? 'MALE_ONLY'
              : 'AVAILABLE',
        reason: seat.restrictionReason,
      };
      const res = await fetch(`/api/trips/${trip.id}/locks`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seatCodes: [seat.seatCode],
          fromStopIndex,
          toStopIndex,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? `Unable to select seat ${seat.seatCode}`);
      }
      return seat.seatCode;
    },
    onMutate: (seat) => {
      setPendingSeatCodes((prev) => new Set(prev).add(seat.seatCode));
      setFeedback(null);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['trip-availability', trip.id, fromStopIndex, toStopIndex],
      });
      if (myLockedSeats.length === 0) {
        setTimeout(() => firstPassengerNameRef.current?.focus(), 60);
      }
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to select seat',
      });
      void queryClient.invalidateQueries({
        queryKey: ['trip-availability', trip.id, fromStopIndex, toStopIndex],
      });
    },
    onSettled: (_data, _err, seat) => {
      setPendingSeatCodes((prev) => {
        const next = new Set(prev);
        next.delete(seat.seatCode);
        return next;
      });
    },
  });

  const releaseMutation = useMutation({
    mutationFn: async (seatCodes: string[]) => {
      const res = await fetch(`/api/trips/${trip.id}/locks`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seatCodes,
          fromStopIndex,
          toStopIndex,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Unable to deselect seat');
      }
      return seatCodes;
    },
    onMutate: (seatCodes) => {
      setPendingSeatCodes((prev) => {
        const next = new Set(prev);
        seatCodes.forEach((c) => next.add(c));
        return next;
      });
      setFeedback(null);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({
        queryKey: ['trip-availability', trip.id, fromStopIndex, toStopIndex],
      });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to release seat',
      });
    },
    onSettled: (_data, _err, seatCodes) => {
      setPendingSeatCodes((prev) => {
        const next = new Set(prev);
        seatCodes.forEach((c) => next.delete(c));
        return next;
      });
    },
  });

  const confirmMutation = useMutation({
    mutationFn: async () => {
      const passengersPayload = myLockedSeats.map((seat) => {
        const draft = passengerDrafts[seat.seatCode];
        return {
          seatCode: seat.seatCode,
          name: draft?.name.trim() ?? '',
          age: Number(draft?.age ?? 0),
          gender: draft?.gender ?? 'MALE',
          phone: draft?.phone.trim() ?? '',
          boardingPoint:
            draft?.boardingPoint.trim() || boardingOptions[0]?.name || '',
          droppingPoint:
            draft?.droppingPoint.trim() || droppingOptions[0]?.name || '',
        };
      });

      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripId: trip.id,
          fromStopIndex,
          toStopIndex,
          paymentMode,
          passengers: passengersPayload,
        }),
      });
      const data = (await res.json()) as {
        bookingDetail?: BookingDetailRecord;
        error?: string;
      };
      if (!res.ok || !data.bookingDetail) {
        throw new Error(data.error ?? 'Failed to confirm booking');
      }
      return data.bookingDetail;
    },
    onSuccess: async (bookingDetail) => {
      setPassengerDrafts({});
      preLockHintsRef.current = {};
      setFeedback({
        type: 'success',
        message: `Ticket confirmed · PNR ${bookingDetail.pnr}`,
      });
      setReceiptBooking(bookingDetail);
      setReceiptOpen(true);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['trip-availability', trip.id],
        }),
        queryClient.invalidateQueries({ queryKey: ['trips'] }),
      ]);
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to confirm booking',
      });
      void queryClient.invalidateQueries({
        queryKey: ['trip-availability', trip.id, fromStopIndex, toStopIndex],
      });
    },
  });

  const seatValidationErrors = useMemo(() => {
    const errors: Record<string, string> = {};
    for (const seat of myLockedSeats) {
      const draft = passengerDrafts[seat.seatCode];
      if (!draft) continue;
      const staticQuota = staticCellByCode.get(seat.seatCode)?.gender_quota;
      const requiresFemale =
        draft.lockedFromStatus === 'FEMALE_ONLY' ||
        staticQuota === 'FEMALE_ONLY';
      const requiresMale =
        draft.lockedFromStatus === 'MALE_ONLY' || staticQuota === 'MALE_ONLY';

      if (requiresFemale && draft.gender !== 'FEMALE') {
        errors[seat.seatCode] =
          draft.restrictionReason ??
          `Seat ${seat.seatCode} is reserved for female passengers.`;
      } else if (requiresMale && draft.gender !== 'MALE') {
        errors[seat.seatCode] =
          draft.restrictionReason ??
          `Seat ${seat.seatCode} is reserved for male passengers.`;
      }
    }
    return errors;
  }, [myLockedSeats, passengerDrafts, staticCellByCode]);

  const fareSummary = useMemo(() => {
    let baseMinor = 0;
    let gstMinor = 0;
    let totalMinor = 0;
    for (const seat of myLockedSeats) {
      baseMinor += Math.round(seat.baseFare * 100);
      gstMinor += Math.round(seat.gstAmount * 100);
      totalMinor += Math.round(seat.totalFare * 100);
    }
    return {
      baseFare: (baseMinor / 100).toFixed(2),
      gstAmount: (gstMinor / 100).toFixed(2),
      totalFare: (totalMinor / 100).toFixed(2),
    };
  }, [myLockedSeats]);

  const handleSeatClick = useCallback(
    (seat: ComputedSeatAvailability) => {
      if (trip.status !== 'SCHEDULED') {
        setFeedback({
          type: 'error',
          message: `Trip is ${trip.status.toLowerCase()}; new bookings are closed.`,
        });
        return;
      }

      const isMine =
        seat.status === 'LOCKED' && seat.lockedByUserId === currentUserId;
      if (isMine) {
        releaseMutation.mutate([seat.seatCode]);
      } else if (
        seat.status === 'AVAILABLE' ||
        seat.status === 'FEMALE_ONLY' ||
        seat.status === 'MALE_ONLY'
      ) {
        lockMutation.mutate(seat);
      }
    },
    [trip.status, currentUserId, releaseMutation, lockMutation],
  );

  function releaseAllLocksBeforeSegmentSwitch(prevFrom: number, prevTo: number) {
    if (myLockedSeats.length === 0) return;
    const seatCodes = myLockedSeats.map((s) => s.seatCode);
    void fetch(`/api/trips/${trip.id}/locks`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seatCodes,
        fromStopIndex: prevFrom,
        toStopIndex: prevTo,
      }),
    }).then(() => {
      void queryClient.invalidateQueries({
        queryKey: ['trip-availability', trip.id],
      });
    });
    setPassengerDrafts({});
    preLockHintsRef.current = {};
  }

  function handleFromStopChange(nextFrom: number) {
    const prevFrom = fromStopIndex;
    const prevTo = toStopIndex;
    releaseAllLocksBeforeSegmentSwitch(prevFrom, prevTo);
    setFromStopIndex(nextFrom);
    if (nextFrom >= toStopIndex) {
      setToStopIndex(Math.min(stops.length - 1, nextFrom + 1));
    }
    setFeedback(null);
  }

  function handleToStopChange(nextTo: number) {
    releaseAllLocksBeforeSegmentSwitch(fromStopIndex, toStopIndex);
    setToStopIndex(nextTo);
    setFeedback(null);
  }

  function updatePassengerDraft(
    seatCode: string,
    patch: Partial<PassengerDraft>,
  ) {
    setPassengerDrafts((prev) => {
      const existing = prev[seatCode];
      if (!existing) return prev;
      return {
        ...prev,
        [seatCode]: { ...existing, ...patch },
      };
    });
  }

  function copyFirstPassengerContactAndPoints() {
    if (myLockedSeats.length < 2) return;
    const first = passengerDrafts[myLockedSeats[0].seatCode];
    if (!first) return;
    setPassengerDrafts((prev) => {
      const next = { ...prev };
      for (let i = 1; i < myLockedSeats.length; i += 1) {
        const code = myLockedSeats[i].seatCode;
        if (next[code]) {
          next[code] = {
            ...next[code],
            phone: first.phone,
            boardingPoint: first.boardingPoint,
            droppingPoint: first.droppingPoint,
          };
        }
      }
      return next;
    });
  }

  const handleConfirmSubmit = useCallback(
    (e?: React.FormEvent<HTMLFormElement>) => {
      e?.preventDefault();
      setFeedback(null);

      if (myLockedSeats.length === 0) {
        setFeedback({
          type: 'error',
          message: 'Select at least one seat before confirming.',
        });
        return;
      }

      const genderErrors = Object.values(seatValidationErrors);
      if (genderErrors.length > 0) {
        setFeedback({ type: 'error', message: genderErrors[0] });
        return;
      }

      for (const seat of myLockedSeats) {
        const draft = passengerDrafts[seat.seatCode];
        if (!draft || draft.name.trim().length < 1) {
          setFeedback({
            type: 'error',
            message: `Enter full name for seat ${seat.seatCode}.`,
          });
          return;
        }
        const ageNum = Number(draft.age);
        if (!Number.isInteger(ageNum) || ageNum < 0 || ageNum > 125) {
          setFeedback({
            type: 'error',
            message: `Enter a valid age (0–125) for seat ${seat.seatCode}.`,
          });
          return;
        }
        if (draft.phone.trim().length < 5) {
          setFeedback({
            type: 'error',
            message: `Enter a valid phone number for seat ${seat.seatCode}.`,
          });
          return;
        }
      }

      confirmMutation.mutate();
    },
    [myLockedSeats, passengerDrafts, seatValidationErrors, confirmMutation],
  );

  // Keyboard shortcuts for counter staff
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (myLockedSeats.length > 0 && !confirmMutation.isPending && !receiptOpen) {
          e.preventDefault();
          handleConfirmSubmit();
        }
        return;
      }

      if (e.altKey && e.key === '1') {
        e.preventDefault();
        setDeckFilter('LOWER');
      } else if (e.altKey && e.key === '2' && trip.decks === 2) {
        e.preventDefault();
        setDeckFilter('UPPER');
      } else if (e.altKey && e.key === '0') {
        e.preventDefault();
        setDeckFilter('ALL');
      } else if (e.altKey && e.key.toLowerCase() === 'r') {
        e.preventDefault();
        void availabilityQuery.refetch();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    availabilityQuery,
    confirmMutation.isPending,
    handleConfirmSubmit,
    myLockedSeats.length,
    receiptOpen,
    trip.decks,
  ]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      {/* Clean Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm" className="h-8 px-2.5 text-zinc-600">
            <Link href="/dashboard/trips">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Trips
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
                {formatRouteDisplay(
                  trip.routeName,
                  stops[0]?.cityName,
                  stops[stops.length - 1]?.cityName,
                )}
              </h1>
              {trip.status !== 'SCHEDULED' && (
                <Badge dot variant="destructive">
                  {trip.status === 'DEPARTED'
                    ? 'Departed'
                    : trip.status === 'COMPLETED'
                      ? 'Completed'
                      : 'Cancelled'}
                </Badge>
              )}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
              <span className="font-medium text-zinc-600 tabular-nums">
                {formatDisplayDate(trip.travelDate)}
              </span>
              <span className="text-zinc-300" aria-hidden="true">
                ·
              </span>
              <span className={IDENTIFIER_TAG_CLASS}>
                {formatBusPlate(trip.busNumber)}
              </span>
              <span className="text-zinc-300" aria-hidden="true">
                ·
              </span>
              <span>{toDisplayTitle(trip.driverName)}</span>
              <span className="text-zinc-300" aria-hidden="true">
                ·
              </span>
              <span>Counter ({toDisplayTitle(actingUserName)})</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {/* Tiny ? icon hiding keyboard shortcut hints */}
          <div ref={shortcutsWrapperRef} className="relative">
            <button
              type="button"
              onClick={() => setShortcutsOpen((prev) => !prev)}
              aria-expanded={shortcutsOpen}
              aria-controls={shortcutsPopoverId}
              aria-label="Keyboard shortcuts"
              className="inline-flex size-8 cursor-pointer items-center justify-center rounded-lg text-zinc-400 transition-colors hover:bg-zinc-100 hover:text-zinc-700"
            >
              <HelpCircle className="size-4" aria-hidden="true" />
            </button>
            {shortcutsOpen && (
              <div
                id={shortcutsPopoverId}
                role="tooltip"
                className="absolute right-0 top-10 z-40 w-64 rounded-xl border border-black/[0.08] bg-white p-3.5 text-xs shadow-lg"
              >
                <p className="mb-2 font-semibold text-zinc-950">Keyboard Shortcuts</p>
                <dl className="space-y-1.5 text-[11px] text-zinc-600">
                  <div className="flex items-center justify-between">
                    <dt>Lower / Upper deck</dt>
                    <dd className={IDENTIFIER_TAG_CLASS}>Alt+1 / Alt+2</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt>Both decks</dt>
                    <dd className={IDENTIFIER_TAG_CLASS}>Alt+0</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt>Refresh seat map</dt>
                    <dd className={IDENTIFIER_TAG_CLASS}>Alt+R</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt>Confirm booking</dt>
                    <dd className={IDENTIFIER_TAG_CLASS}>Ctrl+Enter</dd>
                  </div>
                </dl>
              </div>
            )}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void availabilityQuery.refetch()}
            disabled={!activeFareRow || availabilityQuery.isFetching}
          >
            <RefreshCw
              className={cn(
                'size-3.5',
                availabilityQuery.isFetching && 'animate-spin',
              )}
              aria-hidden="true"
            />
            Refresh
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

      {(!activeFareRow || availabilityQuery.isError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-red-50 px-4 py-3 text-xs text-red-900"
        >
          <span>
            {availabilityQuery.isError && availabilityQuery.error instanceof Error
              ? availabilityQuery.error.message
              : 'Fares have not been set for this route segment yet.'}
          </span>
          <Button asChild size="sm" variant="ghost" className="text-red-900 hover:bg-red-100">
            <Link href={`/dashboard/routes/${trip.routeId}/fares`}>
              Set Segment Fares →
            </Link>
          </Button>
        </div>
      )}

      {/* Clean 2-Column Split: Left 65% Seat Map + Right 35% Summary/Form */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)] lg:items-start">
        {/* Left (65%): Compact Top Bar + Simple 4-Item Legend + Seat Map */}
        <section className={cn(SURFACE_CARD_CLASS, 'p-6')}>
          {/* Compact Top Bar: From -> To + Deck Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-100 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2">
                <label htmlFor={fromSelectId} className="visually-hidden">
                  From stop
                </label>
                <Select
                  id={fromSelectId}
                  value={fromStopIndex}
                  onChange={(e) => handleFromStopChange(Number(e.target.value))}
                  className="h-9 w-44 text-xs font-medium"
                >
                  {stops.slice(0, -1).map((stop) => (
                    <option key={stop.id} value={stop.stopIndex}>
                      {toDisplayTitle(stop.cityName)} ({formatOffsetMinutes(stop.departureOffsetMins)})
                    </option>
                  ))}
                </Select>
              </div>

              <ArrowRight className="size-3.5 shrink-0 text-zinc-400" aria-hidden="true" />

              <div className="flex items-center gap-2">
                <label htmlFor={toSelectId} className="visually-hidden">
                  To stop
                </label>
                <Select
                  id={toSelectId}
                  value={toStopIndex}
                  onChange={(e) => handleToStopChange(Number(e.target.value))}
                  className="h-9 w-44 text-xs font-medium"
                >
                  {stops
                    .filter((s) => s.stopIndex > fromStopIndex)
                    .map((stop) => (
                      <option key={stop.id} value={stop.stopIndex}>
                        {toDisplayTitle(stop.cityName)} ({formatOffsetMinutes(stop.arrivalOffsetMins)})
                      </option>
                    ))}
                </Select>
              </div>
            </div>

            {trip.decks === 2 && (
              <div
                role="group"
                aria-label="Deck view"
                className="inline-flex rounded-lg bg-zinc-100/90 p-1 text-xs"
              >
                {(['ALL', 'LOWER', 'UPPER'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setDeckFilter(mode)}
                    className={cn(
                      'h-7 cursor-pointer rounded-md px-3 text-xs font-medium transition-all',
                      deckFilter === mode
                        ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        : 'text-zinc-600 hover:text-zinc-950',
                    )}
                  >
                    {mode === 'ALL' ? 'Both' : mode === 'LOWER' ? 'Lower' : 'Upper'}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Simple 4-Item Legend */}
          <div className="flex flex-wrap items-center justify-between gap-3 py-4 text-xs text-zinc-500">
            <div className="flex flex-wrap items-center gap-5">
              <span className="inline-flex items-center gap-2">
                <span className="size-3 rounded border border-emerald-300 bg-white" />
                Available
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="size-3 rounded bg-zinc-950" />
                Selected
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="size-3 rounded bg-zinc-200" />
                Booked
              </span>
              <span className="inline-flex items-center gap-2">
                <span className="size-3 rounded border border-rose-200 bg-rose-50" />
                Ladies Only
              </span>
            </div>

            {activeFareRow && (
              <span className="text-[11px] font-medium text-zinc-500 tabular-nums">
                Base: Seater {formatCurrency(
                  Number(activeFareRow.seaterFare) *
                    (availability?.isWeekend
                      ? Number(activeFareRow.weekendMultiplier)
                      : 1),
                  currency,
                )}{' '}
                · Sleeper {formatCurrency(
                  Number(activeFareRow.sleeperFare) *
                    (availability?.isWeekend
                      ? Number(activeFareRow.weekendMultiplier)
                      : 1),
                  currency,
                )}
              </span>
            )}
          </div>

          {availability ? (
            <CoachSeatMap
              grid={trip.grid}
              seats={availability.seats}
              currentUserId={currentUserId}
              nowMs={nowMs}
              deckFilter={deckFilter}
              currency={currency}
              pendingSeatCodes={pendingSeatCodes}
              disabled={trip.status !== 'SCHEDULED'}
              onSeatClick={handleSeatClick}
            />
          ) : (
            <div className="py-16 text-center text-xs text-zinc-400">
              {availabilityQuery.isFetching
                ? 'Loading seat map...'
                : 'Select a segment with configured fares to view seats.'}
            </div>
          )}
        </section>

        {/* Right (35%): Clean Summary & Expand-on-Select Form */}
        <aside className={cn(SURFACE_CARD_CLASS, 'p-6 lg:sticky lg:top-20')}>
          <div className="flex items-center justify-between gap-2 pb-4">
            <div>
              <h2 className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
                {myLockedSeats.length > 0
                  ? `Selected Seats (${myLockedSeats.length})`
                  : 'Booking Summary'}
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                {formatCityPair(fromStop?.cityName, toStop?.cityName)}
              </p>
            </div>
            {myLockedSeats.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 px-2 text-xs text-zinc-500 hover:text-red-600"
                onClick={() =>
                  releaseMutation.mutate(myLockedSeats.map((s) => s.seatCode))
                }
                disabled={releaseMutation.isPending}
              >
                Clear
              </Button>
            )}
          </div>

          {myLockedSeats.length === 0 ? (
            <div className="border-t border-zinc-100 pt-6 pb-2 text-center">
              <p className="text-xs font-medium text-zinc-700">No seats selected</p>
              <p className="mt-1 text-xs text-zinc-400">
                Click any open seat on the map to enter passenger details.
              </p>
            </div>
          ) : (
            <form
              onSubmit={handleConfirmSubmit}
              className="space-y-5 border-t border-zinc-100 pt-5"
            >
              {myLockedSeats.length > 1 && (
                <div className="flex items-center justify-between text-xs">
                  <span className="text-zinc-500">Multiple passengers</span>
                  <button
                    type="button"
                    onClick={copyFirstPassengerContactAndPoints}
                    className="cursor-pointer font-medium text-zinc-700 underline underline-offset-2 hover:text-zinc-950"
                  >
                    Copy phone &amp; stops to all
                  </button>
                </div>
              )}

              <div className="max-h-[400px] divide-y divide-zinc-100 overflow-y-auto pr-1">
                {myLockedSeats.map((seat, idx) => {
                  const draft = passengerDrafts[seat.seatCode];
                  if (!draft) return null;

                  const genderError = seatValidationErrors[seat.seatCode];
                  const countdown = formatCountdown(seat.lockExpiresAt, nowMs);
                  const isFemaleRestricted =
                    draft.lockedFromStatus === 'FEMALE_ONLY' ||
                    staticCellByCode.get(seat.seatCode)?.gender_quota ===
                      'FEMALE_ONLY';

                  return (
                    <fieldset
                      key={seat.seatCode}
                      className={cn('space-y-3 py-4 first:pt-0 last:pb-0')}
                    >
                      <legend className="flex w-full items-center justify-between text-xs font-semibold text-zinc-950">
                        <span className="inline-flex items-center gap-2">
                          <span className="text-sm font-semibold text-zinc-950 tabular-nums">
                            Seat {seat.seatCode}
                          </span>
                          <span className="font-normal text-zinc-400">
                            {seat.type === 'SLEEPER' ? 'Sleeper' : 'Seater'}
                          </span>
                          {isFemaleRestricted && (
                            <Badge variant="femaleOnly">Ladies Only</Badge>
                          )}
                        </span>
                        <span className="inline-flex items-center gap-2 text-[11px] font-medium text-amber-700 tabular-nums">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="size-3" aria-hidden="true" />
                            {countdown}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              releaseMutation.mutate([seat.seatCode])
                            }
                            className="cursor-pointer rounded p-0.5 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
                            aria-label={`Deselect seat ${seat.seatCode}`}
                          >
                            <X className="size-3.5" aria-hidden="true" />
                          </button>
                        </span>
                      </legend>

                      <div className="grid grid-cols-3 gap-2.5">
                        <div className="col-span-2 space-y-1">
                          <Label
                            htmlFor={`pax-name-${seat.seatCode}`}
                            className="text-[11px] text-zinc-600"
                          >
                            Full Name
                          </Label>
                          <Input
                            ref={idx === 0 ? firstPassengerNameRef : undefined}
                            id={`pax-name-${seat.seatCode}`}
                            autoComplete="name"
                            value={draft.name}
                            onChange={(e) =>
                              updatePassengerDraft(seat.seatCode, {
                                name: e.target.value,
                              })
                            }
                            placeholder="Passenger name"
                            required
                          />
                        </div>
                        <div className="space-y-1">
                          <Label
                            htmlFor={`pax-age-${seat.seatCode}`}
                            className="text-[11px] text-zinc-600"
                          >
                            Age
                          </Label>
                          <Input
                            id={`pax-age-${seat.seatCode}`}
                            type="text"
                            inputMode="numeric"
                            pattern="\d{1,3}"
                            value={draft.age}
                            onChange={(e) =>
                              updatePassengerDraft(seat.seatCode, {
                                age: e.target.value.replace(/\D/g, '').slice(0, 3),
                              })
                            }
                            placeholder="28"
                            required
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <span className="block text-[11px] font-medium text-zinc-600">
                            Gender
                          </span>
                          <div
                            className="grid grid-cols-3 gap-1"
                            role="radiogroup"
                            aria-label={`Gender for seat ${seat.seatCode}`}
                          >
                            {(['MALE', 'FEMALE', 'OTHER'] as const).map((g) => {
                              const radioId = `pax-gender-${seat.seatCode}-${g}`;
                              const selected = draft.gender === g;
                              return (
                                <label
                                  key={g}
                                  htmlFor={radioId}
                                  className={cn(
                                    'flex h-9 cursor-pointer items-center justify-center rounded-lg border text-xs font-medium transition-colors',
                                    selected
                                      ? g === 'FEMALE'
                                        ? 'border-rose-600 bg-rose-600 text-white'
                                        : 'border-zinc-950 bg-zinc-950 text-white'
                                      : 'border-black/[0.08] bg-white text-zinc-700 hover:bg-zinc-50',
                                  )}
                                >
                                  <input
                                    id={radioId}
                                    type="radio"
                                    name={`gender-${seat.seatCode}`}
                                    value={g}
                                    checked={selected}
                                    onChange={() =>
                                      updatePassengerDraft(seat.seatCode, {
                                        gender: g,
                                      })
                                    }
                                    className="visually-hidden"
                                  />
                                  {g === 'MALE' ? 'M' : g === 'FEMALE' ? 'F' : 'O'}
                                </label>
                              );
                            })}
                          </div>
                        </div>

                        <div className="space-y-1">
                          <Label
                            htmlFor={`pax-phone-${seat.seatCode}`}
                            className="text-[11px] text-zinc-600"
                          >
                            Phone
                          </Label>
                          <Input
                            id={`pax-phone-${seat.seatCode}`}
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            value={draft.phone}
                            onChange={(e) =>
                              updatePassengerDraft(seat.seatCode, {
                                phone: e.target.value,
                              })
                            }
                            placeholder="9880011223"
                            required
                          />
                        </div>
                      </div>

                      <div className="grid grid-cols-2 gap-2.5">
                        <div className="space-y-1">
                          <Label
                            htmlFor={`pax-bp-${seat.seatCode}`}
                            className="text-[11px] text-zinc-600"
                          >
                            Boarding
                          </Label>
                          <Select
                            id={`pax-bp-${seat.seatCode}`}
                            value={draft.boardingPoint}
                            onChange={(e) =>
                              updatePassengerDraft(seat.seatCode, {
                                boardingPoint: e.target.value,
                              })
                            }
                            className="text-xs"
                          >
                            {boardingOptions.map((bp) => (
                              <option key={bp.name} value={bp.name}>
                                {toDisplayTitle(bp.name)} ({formatOffsetMinutes(bp.offset_mins)})
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label
                            htmlFor={`pax-dp-${seat.seatCode}`}
                            className="text-[11px] text-zinc-600"
                          >
                            Dropping
                          </Label>
                          <Select
                            id={`pax-dp-${seat.seatCode}`}
                            value={draft.droppingPoint}
                            onChange={(e) =>
                              updatePassengerDraft(seat.seatCode, {
                                droppingPoint: e.target.value,
                              })
                            }
                            className="text-xs"
                          >
                            {droppingOptions.map((dp) => (
                              <option key={dp.name} value={dp.name}>
                                {toDisplayTitle(dp.name)} ({formatOffsetMinutes(dp.offset_mins)})
                              </option>
                            ))}
                          </Select>
                        </div>
                      </div>

                      {genderError && (
                        <p
                          role="alert"
                          className="flex items-start gap-1.5 rounded-lg bg-red-50 px-3 py-2 text-[11px] font-medium text-red-700"
                        >
                          <ShieldAlert
                            className="mt-0.5 size-3.5 shrink-0"
                            aria-hidden="true"
                          />
                          <span>{genderError}</span>
                        </p>
                      )}
                    </fieldset>
                  );
                })}
              </div>

              {/* Payment Mode */}
              <fieldset className="space-y-2 border-t border-zinc-100 pt-4">
                <legend className="text-xs font-medium text-zinc-600">
                  Payment Method
                </legend>
                <div className="grid grid-cols-3 gap-2">
                  {COUNTER_PAYMENT_MODES.map((mode) => {
                    const modeId = `pay-mode-${mode.value}`;
                    const active = paymentMode === mode.value;
                    return (
                      <label
                        key={mode.value}
                        htmlFor={modeId}
                        className={cn(
                          'flex h-9 cursor-pointer items-center justify-center rounded-lg border text-xs font-medium transition-colors',
                          active
                            ? 'border-zinc-950 bg-zinc-950 text-white'
                            : 'border-black/[0.08] bg-white text-zinc-700 hover:bg-zinc-50',
                        )}
                      >
                        <input
                          id={modeId}
                          type="radio"
                          name="paymentMode"
                          value={mode.value}
                          checked={active}
                          onChange={() => setPaymentMode(mode.value)}
                          className="visually-hidden"
                        />
                        {mode.label}
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              {/* Fare Summary */}
              <div className="space-y-1.5 border-t border-zinc-100 pt-4 text-xs">
                <div className="flex items-center justify-between text-zinc-500">
                  <span>
                    Base Fare ({myLockedSeats.length} seat
                    {myLockedSeats.length > 1 ? 's' : ''})
                  </span>
                  <span className="tabular-nums">
                    {formatCurrency(fareSummary.baseFare, currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-zinc-500">
                  <span>GST ({availability?.gstRatePct ?? 5}%)</span>
                  <span className="tabular-nums">
                    {formatCurrency(fareSummary.gstAmount, currency)}
                  </span>
                </div>
                <div className="flex items-center justify-between pt-1.5 text-sm font-semibold text-zinc-950">
                  <span>Total</span>
                  <span className="tabular-nums">
                    {formatCurrency(fareSummary.totalFare, currency)}
                  </span>
                </div>
              </div>

              <div className="flex justify-end">
                <Button
                  type="submit"
                  className="w-full sm:w-auto"
                  disabled={confirmMutation.isPending || trip.status !== 'SCHEDULED'}
                >
                  {confirmMutation.isPending
                    ? 'Confirming...'
                    : `Confirm Booking · ${formatCurrency(fareSummary.totalFare, currency)}`}
                </Button>
              </div>
            </form>
          )}
        </aside>
      </div>

      {/* Printable E-Ticket Receipt & WhatsApp Share Modal */}
      <TicketReceiptDialog
        open={receiptOpen}
        booking={receiptBooking}
        operatorName={operator.name}
        operatorGstNumber={operator.gstNumber}
        currency={currency}
        onClose={() => setReceiptOpen(false)}
      />
    </div>
  );
}
