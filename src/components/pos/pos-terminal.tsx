'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  CreditCard,
  Keyboard,
  RefreshCw,
  ShieldAlert,
  Ticket,
  Trash2,
  UserCheck,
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
  const [lastSyncedAt, setLastSyncedAt] = useState<string>('');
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

  const fromSelectId = useId();
  const toSelectId = useId();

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
        throw new Error(data.error ?? 'Failed to load live seat availability');
      }
      setLastSyncedAt(new Date().toLocaleTimeString('en-IN'));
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

  // Sync live seat availability and clear transient banners across Next.js Activity transitions
  useLayoutEffect(() => {
    if (activeFareRow) {
      void queryClient.invalidateQueries({
        queryKey: ['trip-availability', trip.id],
      });
    }
    return () => {
      setFeedback(null);
    };
  }, [queryClient, trip.id, activeFareRow]);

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
  }, [hasAnyActiveLocks, availability, availabilityQuery.isFetching, queryClient, trip.id]);

  // Keep passenger drafts synchronized with current clerk's active locks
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
        throw new Error(data.error ?? `Unable to lock seat ${seat.seatCode}`);
      }
      return seat.seatCode;
    },
    onMutate: (seat) => {
      setPendingSeatCodes((prev) => new Set(prev).add(seat.seatCode));
      setFeedback(null);
    },
    onSuccess: async (seatCode) => {
      await queryClient.invalidateQueries({
        queryKey: ['trip-availability', trip.id, fromStopIndex, toStopIndex],
      });
      if (myLockedSeats.length === 0) {
        setTimeout(() => firstPassengerNameRef.current?.focus(), 60);
      }
      void seatCode;
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to lock seat',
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
        throw new Error(data.error ?? 'Unable to release seat lock');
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
        message: err instanceof Error ? err.message : 'Failed to release seat lock',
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
        message: `Booking confirmed! PNR ${bookingDetail.pnr} (${bookingDetail.passengers.length} seat${bookingDetail.passengers.length > 1 ? 's' : ''}).`,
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

  // Ladies-only & gender quota client validation per locked seat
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
          `Seat ${seat.seatCode} is restricted to FEMALE passengers only (Ladies Seat Adjacency).`;
      } else if (requiresMale && draft.gender !== 'MALE') {
        errors[seat.seatCode] =
          draft.restrictionReason ??
          `Seat ${seat.seatCode} is restricted to MALE passengers only.`;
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
          message: `Trip is ${trip.status}; new locks and bookings are closed.`,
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
          message: 'Select at least one seat on the seat map before confirming.',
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

  // Keyboard shortcuts for high-speed counter clerks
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

  const selectedCount = myLockedSeats.length;
  const otherLockedCount = Math.max(
    0,
    (availability?.summary.lockedCount ?? 0) - selectedCount,
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      {/* Top POS Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/trips">
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Trips
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-base font-semibold tracking-tight text-slate-900">
                Counter POS · {trip.routeName}
              </h1>
              <Badge
                variant={trip.status === 'SCHEDULED' ? 'available' : 'destructive'}
              >
                {trip.status}
              </Badge>
              {availability?.isWeekend && (
                <Badge variant="locked">
                  Weekend {availability.weekendMultiplier}×
                </Badge>
              )}
            </div>
            <p className="text-[11px] text-slate-500">
              Date <span className="font-mono font-semibold text-slate-800">{trip.travelDate}</span> · Bus{' '}
              <span className="font-mono font-semibold text-slate-800">{trip.busNumber}</span> · Driver{' '}
              {trip.driverName} · Clerk{' '}
              <span className="font-medium text-slate-700">{actingUserName}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="hidden items-center gap-1 rounded border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600 md:inline-flex">
            <Keyboard className="size-3" aria-hidden="true" />
            <span>Alt+1/2 Deck · Alt+R Sync · Ctrl+Enter Confirm</span>
          </span>
          <Badge variant="outline" className="font-mono">
            10s Live Sync{lastSyncedAt ? ` · ${lastSyncedAt}` : ''}
          </Badge>
          <Button
            type="button"
            variant="outline"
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
            Sync
          </Button>
        </div>
      </div>

      {/* Segment Selector Bar */}
      <Card className="border-slate-200 bg-white">
        <CardContent className="p-4">
          <div className="grid gap-3 md:grid-cols-12 md:items-end">
            <div className="space-y-1 md:col-span-4">
              <Label htmlFor={fromSelectId}>From Stop (Boarding)</Label>
              <Select
                id={fromSelectId}
                value={fromStopIndex}
                onChange={(e) => handleFromStopChange(Number(e.target.value))}
              >
                {stops.slice(0, -1).map((stop) => (
                  <option key={stop.id} value={stop.stopIndex}>
                    #{stop.stopIndex} {stop.cityName} (
                    {formatOffsetMinutes(stop.departureOffsetMins)})
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1 md:col-span-4">
              <Label htmlFor={toSelectId}>To Stop (Dropping)</Label>
              <Select
                id={toSelectId}
                value={toStopIndex}
                onChange={(e) => handleToStopChange(Number(e.target.value))}
              >
                {stops
                  .filter((s) => s.stopIndex > fromStopIndex)
                  .map((stop) => (
                    <option key={stop.id} value={stop.stopIndex}>
                      #{stop.stopIndex} {stop.cityName} (
                      {formatOffsetMinutes(stop.arrivalOffsetMins)})
                    </option>
                  ))}
              </Select>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-4">
              <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
                <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                  Segment Fare (Excl. {availability?.gstRatePct ?? 5}% GST)
                </p>
                {activeFareRow ? (
                  <p className="font-mono font-semibold text-slate-900">
                    Seater {formatCurrency(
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
                  </p>
                ) : (
                  <p className="font-medium text-red-700">Fare missing</p>
                )}
              </div>

              {trip.decks === 2 && (
                <div
                  role="group"
                  aria-label="Deck view filter"
                  className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5 text-xs"
                >
                  {(['ALL', 'LOWER', 'UPPER'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setDeckFilter(mode)}
                      className={cn(
                        'rounded px-2.5 py-1 text-[11px] font-semibold transition-colors',
                        deckFilter === mode
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900',
                      )}
                    >
                      {mode === 'ALL' ? 'Both' : mode === 'LOWER' ? 'Lower' : 'Upper'}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Seat Status Legend */}
          {availability && (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-[11px]">
              <Badge variant="available">
                Available ({availability.summary.availableCount})
              </Badge>
              <Badge variant="default">
                Selected by You ({selectedCount})
              </Badge>
              <Badge variant="booked">
                Booked ({availability.summary.bookedCount})
              </Badge>
              <Badge variant="locked">
                Locked by Others ({otherLockedCount})
              </Badge>
              <Badge variant="femaleOnly">
                Ladies Only ({availability.summary.femaleOnlyCount})
              </Badge>
              {availability.summary.maleOnlyCount > 0 && (
                <Badge variant="maleOnly">
                  Male Only ({availability.summary.maleOnlyCount})
                </Badge>
              )}
            </div>
          )}
        </CardContent>
      </Card>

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

      {(!activeFareRow || availabilityQuery.isError) && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900"
        >
          <span>
            {availabilityQuery.isError && availabilityQuery.error instanceof Error
              ? availabilityQuery.error.message
              : `No fare configured on route ${trip.routeName} for segment ${fromStopIndex} -> ${toStopIndex}.`}
          </span>
          <Button asChild size="sm" variant="outline">
            <Link href={`/dashboard/routes/${trip.routeId}/fares`}>
              Configure Segment Fares →
            </Link>
          </Button>
        </div>
      )}

      {/* Main Split: Interactive Seat Map (Left) + Booking Drawer (Right) */}
      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-7 xl:col-span-8">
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
            <Card className="border-slate-200 bg-white">
              <CardContent className="p-10 text-center text-xs text-slate-500">
                {availabilityQuery.isFetching
                  ? 'Loading live deck availability...'
                  : 'Select a valid segment with configured fares to display seat inventory.'}
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right Booking Drawer / Panel */}
        <aside className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-18">
          <Card className="border-slate-200 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Ticket className="size-4 text-slate-900" aria-hidden="true" />
                    Counter Booking ({myLockedSeats.length})
                  </CardTitle>
                  <CardDescription>
                    5-minute exclusive hold per selected seat
                  </CardDescription>
                </div>
                {myLockedSeats.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-7 px-2 text-xs text-red-700 hover:bg-red-50 hover:text-red-900"
                    onClick={() =>
                      releaseMutation.mutate(myLockedSeats.map((s) => s.seatCode))
                    }
                    disabled={releaseMutation.isPending}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Clear All
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="p-4">
              {myLockedSeats.length === 0 ? (
                <div className="rounded-md border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-xs text-slate-500">
                  <p className="font-medium text-slate-800">No seats locked yet</p>
                  <p className="mt-1">
                    Click any available seat on the coach map to acquire an instant
                    5-minute transactional lock.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleConfirmSubmit} className="space-y-4">
                  {myLockedSeats.length > 1 && (
                    <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
                      <span className="text-slate-600">Booking multiple seats?</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={copyFirstPassengerContactAndPoints}
                      >
                        <Copy className="size-3" aria-hidden="true" />
                        Copy Phone &amp; Points
                      </Button>
                    </div>
                  )}

                  <div className="max-h-[420px] space-y-3 overflow-y-auto pr-1">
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
                          className={cn(
                            'space-y-2.5 rounded-md border p-3',
                            genderError
                              ? 'border-red-400 bg-red-50/40'
                              : isFemaleRestricted
                                ? 'border-rose-300 bg-rose-50/30'
                                : 'border-slate-200 bg-slate-50/50',
                          )}
                        >
                          <legend className="flex w-full items-center justify-between px-1 text-xs font-semibold text-slate-900">
                            <span className="inline-flex items-center gap-1.5">
                              <span className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] text-white">
                                {seat.seatCode}
                              </span>
                              <span>{seat.type}</span>
                              {isFemaleRestricted && (
                                <Badge variant="femaleOnly" className="text-[10px]">
                                  Ladies Only
                                </Badge>
                              )}
                            </span>
                            <span className="inline-flex items-center gap-2 font-mono text-[11px] text-amber-800">
                              <span className="inline-flex items-center gap-1">
                                <Clock className="size-3" aria-hidden="true" />
                                {countdown}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  releaseMutation.mutate([seat.seatCode])
                                }
                                className="rounded p-0.5 text-slate-400 hover:bg-slate-200 hover:text-slate-900"
                                aria-label={`Release lock on seat ${seat.seatCode}`}
                              >
                                <X className="size-3.5" aria-hidden="true" />
                              </button>
                            </span>
                          </legend>

                          <div className="grid grid-cols-3 gap-2">
                            <div className="col-span-2 space-y-1">
                              <Label
                                htmlFor={`pax-name-${seat.seatCode}`}
                                className="text-[11px]"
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
                                placeholder="Passenger full name"
                                required
                              />
                            </div>
                            <div className="space-y-1">
                              <Label
                                htmlFor={`pax-age-${seat.seatCode}`}
                                className="text-[11px]"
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

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <span className="block text-[11px] font-medium text-slate-700">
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
                                        'flex h-8 cursor-pointer items-center justify-center rounded border text-[11px] font-semibold transition-colors',
                                        selected
                                          ? g === 'FEMALE'
                                            ? 'border-rose-700 bg-rose-700 text-white'
                                            : 'border-slate-900 bg-slate-900 text-white'
                                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100',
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
                                className="text-[11px]"
                              >
                                Phone (WhatsApp)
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

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label
                                htmlFor={`pax-bp-${seat.seatCode}`}
                                className="text-[11px]"
                              >
                                Boarding Point
                              </Label>
                              <Select
                                id={`pax-bp-${seat.seatCode}`}
                                value={draft.boardingPoint}
                                onChange={(e) =>
                                  updatePassengerDraft(seat.seatCode, {
                                    boardingPoint: e.target.value,
                                  })
                                }
                              >
                                {boardingOptions.map((bp) => (
                                  <option key={bp.name} value={bp.name}>
                                    {bp.name} ({formatOffsetMinutes(bp.offset_mins)})
                                  </option>
                                ))}
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label
                                htmlFor={`pax-dp-${seat.seatCode}`}
                                className="text-[11px]"
                              >
                                Dropping Point
                              </Label>
                              <Select
                                id={`pax-dp-${seat.seatCode}`}
                                value={draft.droppingPoint}
                                onChange={(e) =>
                                  updatePassengerDraft(seat.seatCode, {
                                    droppingPoint: e.target.value,
                                  })
                                }
                              >
                                {droppingOptions.map((dp) => (
                                  <option key={dp.name} value={dp.name}>
                                    {dp.name} ({formatOffsetMinutes(dp.offset_mins)})
                                  </option>
                                ))}
                              </Select>
                            </div>
                          </div>

                          {genderError && (
                            <p
                              role="alert"
                              className="flex items-start gap-1.5 rounded border border-red-300 bg-red-100/80 px-2.5 py-1.5 text-[11px] font-medium text-red-900"
                            >
                              <ShieldAlert
                                className="mt-0.5 size-3.5 shrink-0 text-red-700"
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
                  <fieldset className="space-y-1.5">
                    <legend className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                      <CreditCard className="size-3.5 text-slate-500" aria-hidden="true" />
                      Counter Payment Mode
                    </legend>
                    <div className="grid grid-cols-3 gap-1.5">
                      {COUNTER_PAYMENT_MODES.map((mode) => {
                        const modeId = `pay-mode-${mode.value}`;
                        const active = paymentMode === mode.value;
                        return (
                          <label
                            key={mode.value}
                            htmlFor={modeId}
                            className={cn(
                              'flex h-8 cursor-pointer items-center justify-center rounded border text-xs font-semibold transition-colors',
                              active
                                ? 'border-slate-900 bg-slate-900 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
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

                  {/* Live Fare Breakdown */}
                  <div className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Base Fare ({myLockedSeats.length} seat{myLockedSeats.length > 1 ? 's' : ''})</span>
                      <span className="font-mono">
                        {formatCurrency(fareSummary.baseFare, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>GST ({availability?.gstRatePct ?? 5}%)</span>
                      <span className="font-mono">
                        {formatCurrency(fareSummary.gstAmount, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                      <span>Total Payable</span>
                      <span className="font-mono">
                        {formatCurrency(fareSummary.totalFare, currency)}
                      </span>
                    </div>
                  </div>

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full"
                    disabled={confirmMutation.isPending || trip.status !== 'SCHEDULED'}
                  >
                    <UserCheck className="size-4" aria-hidden="true" />
                    {confirmMutation.isPending
                      ? 'Confirming PNR & Ledger...'
                      : `Confirm Booking · ${formatCurrency(fareSummary.totalFare, currency)}`}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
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
