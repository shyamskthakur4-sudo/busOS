'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  ArrowRight,
  Bus,
  CheckCircle2,
  Clock,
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
import { CoachSeatMap, formatCountdown } from '@/components/pos/coach-seat-map';
import { TicketReceiptDialog } from '@/components/pos/ticket-receipt-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type {
  ComputedSeatAvailability,
  DeckType,
  PassengerGender,
  TripAvailabilityResult,
} from '@/lib/engine/types';
import type { AgentSummaryRecord } from '@/lib/services/agents';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import type { TripOccupancyRecord, TripPosDetail } from '@/lib/services/trips';
import {
  formatCityPair,
  formatDisplayDate,
  formatRouteDisplay,
  SURFACE_CARD_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
import { cn, formatCurrency } from '@/lib/utils';

interface AgentBookingPortalProps {
  operatorId: string;
  operatorName: string;
  operatorGstNumber: string | null;
  currency: string;
  initialAgent: AgentSummaryRecord;
  scheduledTrips: TripOccupancyRecord[];
  initialTripDetail: TripPosDetail | null;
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

export function AgentBookingPortal({
  operatorId,
  operatorName,
  operatorGstNumber,
  currency,
  initialAgent,
  scheduledTrips,
  initialTripDetail,
  initialAvailability,
  initialAvailabilityError = null,
}: AgentBookingPortalProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const [selectedTripId, setSelectedTripId] = useState<string>(
    initialTripDetail?.trip.id ?? scheduledTrips[0]?.id ?? '',
  );
  const [fromStopIndex, setFromStopIndex] = useState<number>(0);
  const [toStopIndex, setToStopIndex] = useState<number>(
    Math.max(1, (initialTripDetail?.stops.length ?? 2) - 1),
  );
  const [deckFilter, setDeckFilter] = useState<'ALL' | DeckType>('ALL');
  const [passengerDrafts, setPassengerDrafts] = useState<
    Record<string, PassengerDraft>
  >({});
  const [pendingSeatCodes, setPendingSeatCodes] = useState<Set<string>>(
    () => new Set(),
  );
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(
    initialAvailabilityError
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
  const firstNameRef = useRef<HTMLInputElement | null>(null);
  const lastExpiredInvalidateAtRef = useRef<number>(0);

  const tripSelectId = useId();
  const fromSelectId = useId();
  const toSelectId = useId();

  useLayoutEffect(() => {
    return () => {
      setFeedback(null);
      setReceiptOpen(false);
    };
  }, []);

  const agentQuery = useQuery<AgentSummaryRecord>({
    queryKey: ['agent-profile', operatorId, initialAgent.id],
    queryFn: async () => {
      const res = await fetch('/api/agent/profile', { cache: 'no-store' });
      const data = (await res.json()) as {
        agent?: AgentSummaryRecord;
        error?: string;
      };
      if (!res.ok || !data.agent) {
        throw new Error(data.error ?? 'Failed to refresh agent profile');
      }
      return data.agent;
    },
    initialData: initialAgent,
    staleTime: 5_000,
  });

  const liveAgent = agentQuery.data ?? initialAgent;

  const tripDetailQuery = useQuery<TripPosDetail>({
    queryKey: ['agent-trip-detail', operatorId, selectedTripId],
    enabled: Boolean(selectedTripId),
    queryFn: async () => {
      const res = await fetch(`/api/trips/${selectedTripId}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        detail?: TripPosDetail;
        error?: string;
      };
      if (!res.ok || !data.detail) {
        throw new Error(data.error ?? 'Failed to load trip details');
      }
      return data.detail;
    },
    initialData:
      selectedTripId && selectedTripId === initialTripDetail?.trip.id
        ? initialTripDetail
        : undefined,
    staleTime: 30_000,
  });

  const detail = tripDetailQuery.data ?? null;
  const stops = useMemo(() => detail?.stops ?? [], [detail]);
  const fareSegments = useMemo(() => detail?.fareSegments ?? [], [detail]);

  const activeFareRow = useMemo(
    () =>
      fareSegments.find(
        (f) =>
          f.fromStopIndex === fromStopIndex && f.toStopIndex === toStopIndex,
      ) ?? null,
    [fareSegments, fromStopIndex, toStopIndex],
  );

  const isInitialTripAndSegment =
    Boolean(initialTripDetail) &&
    selectedTripId === initialTripDetail?.trip.id &&
    fromStopIndex === 0 &&
    toStopIndex === Math.max(1, (initialTripDetail?.stops.length ?? 2) - 1);

  const availabilityQuery = useQuery<TripAvailabilityResult>({
    queryKey: [
      'agent-trip-availability',
      operatorId,
      liveAgent.id,
      selectedTripId,
      fromStopIndex,
      toStopIndex,
    ],
    enabled: Boolean(selectedTripId && detail && activeFareRow),
    queryFn: async () => {
      const params = new URLSearchParams({
        fromStopIndex: String(fromStopIndex),
        toStopIndex: String(toStopIndex),
      });
      const res = await fetch(
        `/api/agent/trips/${selectedTripId}/availability?${params.toString()}`,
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
      isInitialTripAndSegment && initialAvailability
        ? initialAvailability
        : undefined,
    refetchInterval: selectedTripId && activeFareRow ? 10_000 : false,
    retry: false,
  });

  const availability = availabilityQuery.data ?? null;

  const myLockedSeats = useMemo(() => {
    if (!availability) return [];
    return availability.seats.filter(
      (s) => s.status === 'LOCKED' && s.lockedByUserId === liveAgent.id,
    );
  }, [availability, liveAgent.id]);

  const hasAnyActiveLocks = useMemo(
    () => availability?.seats.some((s) => s.status === 'LOCKED') ?? false,
    [availability],
  );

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
    if (fromStop.boardingPoints.length > 0) return fromStop.boardingPoints;
    return [
      {
        name: `${fromStop.cityName} Main Stand`,
        offset_mins: fromStop.departureOffsetMins,
      },
    ];
  }, [fromStop]);

  const droppingOptions = useMemo(() => {
    if (!toStop) return [];
    if (toStop.boardingPoints.length > 0) return toStop.boardingPoints;
    return [
      {
        name: `${toStop.cityName} Main Stand`,
        offset_mins: toStop.arrivalOffsetMins,
      },
    ];
  }, [toStop]);

  const staticCellByCode = useMemo(() => {
    const map = new Map<string, TripPosDetail['trip']['grid'][number]>();
    for (const cell of detail?.trip.grid ?? []) {
      if (cell.seat_code) {
        map.set(cell.seat_code, cell);
      }
    }
    return map;
  }, [detail]);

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
          queryKey: ['agent-trip-availability', operatorId, liveAgent.id, selectedTripId],
        });
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [
    hasAnyActiveLocks,
    availability,
    availabilityQuery.isFetching,
    queryClient,
    operatorId,
    liveAgent.id,
    selectedTripId,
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
      const res = await fetch(`/api/agent/trips/${selectedTripId}/locks`, {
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
        queryKey: [
          'agent-trip-availability',
          operatorId,
          liveAgent.id,
          selectedTripId,
          fromStopIndex,
          toStopIndex,
        ],
      });
      if (myLockedSeats.length === 0) {
        setTimeout(() => firstNameRef.current?.focus(), 60);
      }
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to select seat',
      });
      void queryClient.invalidateQueries({
        queryKey: [
          'agent-trip-availability',
          operatorId,
          liveAgent.id,
          selectedTripId,
          fromStopIndex,
          toStopIndex,
        ],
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
      const res = await fetch(`/api/agent/trips/${selectedTripId}/locks`, {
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
        throw new Error(data.error ?? 'Unable to release seat');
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
        queryKey: [
          'agent-trip-availability',
          operatorId,
          liveAgent.id,
          selectedTripId,
          fromStopIndex,
          toStopIndex,
        ],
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

      const res = await fetch('/api/agent/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripId: selectedTripId,
          fromStopIndex,
          toStopIndex,
          passengers: passengersPayload,
        }),
      });
      const data = (await res.json()) as {
        confirmation?: {
          booking: {
            pnr: string;
            commissionAmount: string;
            netPayable: string;
          };
          walletBalanceAfter: string;
        };
        bookingDetail?: BookingDetailRecord;
        agent?: AgentSummaryRecord;
        error?: string;
      };
      if (!res.ok || !data.bookingDetail) {
        throw new Error(data.error ?? 'Booking confirmation failed');
      }
      return data;
    },
    onSuccess: async (data) => {
      setPassengerDrafts({});
      preLockHintsRef.current = {};
      if (data.agent) {
        queryClient.setQueryData(
          ['agent-profile', operatorId, liveAgent.id],
          data.agent,
        );
      }
      const conf = data.confirmation?.booking;
      setFeedback({
        type: 'success',
        message: `Confirmed PNR ${data.bookingDetail!.pnr} · Net debited ${formatCurrency(conf?.netPayable ?? data.bookingDetail!.netPaidAmount, currency)}`,
      });
      setReceiptBooking(data.bookingDetail!);
      setReceiptOpen(true);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['agent-profile'] }),
        queryClient.invalidateQueries({ queryKey: ['agent-ledger'] }),
        queryClient.invalidateQueries({
          queryKey: ['agent-trip-availability', operatorId, liveAgent.id],
        }),
      ]);
      router.refresh();
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error ? err.message : 'Unable to confirm booking',
      });
      void queryClient.invalidateQueries({
        queryKey: ['agent-profile'],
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

  const fareAndCommissionSummary = useMemo(() => {
    let baseMinor = 0;
    let gstMinor = 0;
    let grossMinor = 0;
    for (const seat of myLockedSeats) {
      baseMinor += Math.round(seat.baseFare * 100);
      gstMinor += Math.round(seat.gstAmount * 100);
      grossMinor += Math.round(seat.totalFare * 100);
    }
    const commPct = Number(liveAgent.commissionPct);
    const commissionMinor = Math.round((baseMinor * commPct) / 100);
    const netPayableMinor = Math.max(0, grossMinor - commissionMinor);
    const availableCreditMinor = Math.round(Number(liveAgent.availableCredit) * 100);
    const exceedsCredit = netPayableMinor > availableCreditMinor;

    return {
      baseFare: (baseMinor / 100).toFixed(2),
      gstAmount: (gstMinor / 100).toFixed(2),
      grossFare: (grossMinor / 100).toFixed(2),
      commissionPct: commPct.toFixed(2),
      commissionAmount: (commissionMinor / 100).toFixed(2),
      netPayable: (netPayableMinor / 100).toFixed(2),
      exceedsCredit,
      shortfall: exceedsCredit
        ? ((netPayableMinor - availableCreditMinor) / 100).toFixed(2)
        : '0.00',
    };
  }, [myLockedSeats, liveAgent.commissionPct, liveAgent.availableCredit]);

  const handleSeatClick = useCallback(
    (seat: ComputedSeatAvailability) => {
      if (!detail || detail.trip.status !== 'SCHEDULED') return;
      const isMine =
        seat.status === 'LOCKED' && seat.lockedByUserId === liveAgent.id;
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
    [detail, liveAgent.id, releaseMutation, lockMutation],
  );

  function releaseOwnLocksQuietly(tripId: string, prevFrom: number, prevTo: number) {
    if (!tripId || myLockedSeats.length === 0) return;
    void fetch(`/api/agent/trips/${tripId}/locks`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        seatCodes: myLockedSeats.map((s) => s.seatCode),
        fromStopIndex: prevFrom,
        toStopIndex: prevTo,
      }),
    });
    setPassengerDrafts({});
    preLockHintsRef.current = {};
  }

  function handleTripSwitch(nextTripId: string) {
    if (!nextTripId || nextTripId === selectedTripId) return;
    releaseOwnLocksQuietly(selectedTripId, fromStopIndex, toStopIndex);
    setSelectedTripId(nextTripId);
    const nextTripSummary = scheduledTrips.find((t) => t.id === nextTripId);
    setFromStopIndex(0);
    setToStopIndex(Math.max(1, (nextTripSummary?.stopCount ?? 2) - 1));
    setFeedback(null);
  }

  function handleFromStopChange(nextFrom: number) {
    releaseOwnLocksQuietly(selectedTripId, fromStopIndex, toStopIndex);
    setFromStopIndex(nextFrom);
    if (nextFrom >= toStopIndex) {
      setToStopIndex(Math.min(stops.length - 1, nextFrom + 1));
    }
    setFeedback(null);
  }

  function handleToStopChange(nextTo: number) {
    releaseOwnLocksQuietly(selectedTripId, fromStopIndex, toStopIndex);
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

  function handleConfirmSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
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
  }

  if (scheduledTrips.length === 0) {
    return (
      <div className={cn(SURFACE_CARD_CLASS, 'mx-auto max-w-lg p-8 text-center')}>
        <Bus className="mx-auto size-6 text-zinc-400" aria-hidden="true" />
        <h1 className="mt-3 text-base font-semibold tracking-[-0.02em] text-zinc-950">
          No Open Departures
        </h1>
        <p className="mt-1 text-xs text-zinc-500">
          {operatorName} has no scheduled trips available for booking right now.
        </p>
        <Button asChild variant="outline" size="sm" className="mt-5">
          <Link href="/dashboard/trips">Go to Trips →</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
            Book Seats
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
            {toDisplayTitle(liveAgent.fullName)} · Wallet{' '}
            {formatCurrency(liveAgent.walletBalance, currency)} · Available{' '}
            {formatCurrency(liveAgent.availableCredit, currency)}
          </p>
        </div>

        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            void availabilityQuery.refetch();
            void agentQuery.refetch();
          }}
          disabled={availabilityQuery.isFetching}
        >
          <RefreshCw
            className={cn('size-3.5', availabilityQuery.isFetching && 'animate-spin')}
            aria-hidden="true"
          />
          Refresh
        </Button>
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

      {(!activeFareRow || availabilityQuery.isError) && detail && (
        <div role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-xs text-red-900">
          {availabilityQuery.isError && availabilityQuery.error instanceof Error
            ? availabilityQuery.error.message
            : 'Fares are not configured for this route segment.'}
        </div>
      )}

      {/* 65% / 35% Split */}
      <div className="grid gap-6 lg:grid-cols-[minmax(0,13fr)_minmax(0,7fr)] lg:items-start">
        <section className={cn(SURFACE_CARD_CLASS, 'p-6')}>
          {/* Compact Top Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={tripSelectId} className="visually-hidden">
                Select departure
              </label>
              <Select
                id={tripSelectId}
                value={selectedTripId}
                onChange={(e) => handleTripSwitch(e.target.value)}
                className="h-9 w-56 text-xs font-medium"
              >
                {scheduledTrips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {formatDisplayDate(t.travelDate)} ·{' '}
                    {formatRouteDisplay(t.routeName, t.originCity, t.destinationCity)} (
                    {t.totalSeats - t.bookedSeatsCount} left)
                  </option>
                ))}
              </Select>

              <label htmlFor={fromSelectId} className="visually-hidden">
                From stop
              </label>
              <Select
                id={fromSelectId}
                value={fromStopIndex}
                onChange={(e) => handleFromStopChange(Number(e.target.value))}
                disabled={stops.length < 2}
                className="h-9 w-36 text-xs"
              >
                {stops.slice(0, -1).map((stop) => (
                  <option key={stop.id} value={stop.stopIndex}>
                    {toDisplayTitle(stop.cityName)}
                  </option>
                ))}
              </Select>

              <ArrowRight className="size-3.5 text-zinc-400" aria-hidden="true" />

              <label htmlFor={toSelectId} className="visually-hidden">
                To stop
              </label>
              <Select
                id={toSelectId}
                value={toStopIndex}
                onChange={(e) => handleToStopChange(Number(e.target.value))}
                disabled={stops.length < 2}
                className="h-9 w-36 text-xs"
              >
                {stops
                  .filter((s) => s.stopIndex > fromStopIndex)
                  .map((stop) => (
                    <option key={stop.id} value={stop.stopIndex}>
                      {toDisplayTitle(stop.cityName)}
                    </option>
                  ))}
              </Select>
            </div>

            {detail && detail.trip.decks === 2 && (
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

          {/* 4-Item Legend */}
          <div className="flex flex-wrap items-center gap-5 py-4 text-xs text-zinc-500">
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

          {detail && availability ? (
            <CoachSeatMap
              grid={detail.trip.grid}
              seats={availability.seats}
              currentUserId={liveAgent.id}
              nowMs={nowMs}
              deckFilter={deckFilter}
              currency={currency}
              pendingSeatCodes={pendingSeatCodes}
              disabled={detail.trip.status !== 'SCHEDULED'}
              onSeatClick={handleSeatClick}
            />
          ) : (
            <div className="py-16 text-center text-xs text-zinc-400">
              Loading seat map...
            </div>
          )}
        </section>

        {/* Right: Summary & Form */}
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
                Click any open seat on the map to add passengers.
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

              <div className="max-h-[380px] divide-y divide-zinc-100 overflow-y-auto pr-1">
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
                    <fieldset key={seat.seatCode} className="space-y-3 py-4 first:pt-0 last:pb-0">
                      <legend className="flex w-full items-center justify-between text-xs font-semibold text-zinc-950">
                        <span className="inline-flex items-center gap-2">
                          <span className="text-sm font-semibold text-zinc-950 tabular-nums">
                            Seat {seat.seatCode}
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
                          <Label htmlFor={`ag-name-${seat.seatCode}`} className="text-[11px] text-zinc-600">
                            Full Name
                          </Label>
                          <Input
                            ref={idx === 0 ? firstNameRef : undefined}
                            id={`ag-name-${seat.seatCode}`}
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
                          <Label htmlFor={`ag-age-${seat.seatCode}`} className="text-[11px] text-zinc-600">
                            Age
                          </Label>
                          <Input
                            id={`ag-age-${seat.seatCode}`}
                            type="text"
                            inputMode="numeric"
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
                          <div className="grid grid-cols-3 gap-1">
                            {(['MALE', 'FEMALE', 'OTHER'] as const).map((g) => {
                              const radioId = `ag-gender-${seat.seatCode}-${g}`;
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
                                    name={`ag-gender-${seat.seatCode}`}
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
                          <Label htmlFor={`ag-phone-${seat.seatCode}`} className="text-[11px] text-zinc-600">
                            Phone
                          </Label>
                          <Input
                            id={`ag-phone-${seat.seatCode}`}
                            type="tel"
                            inputMode="tel"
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
                          <Label htmlFor={`ag-bp-${seat.seatCode}`} className="text-[11px] text-zinc-600">
                            Boarding
                          </Label>
                          <Select
                            id={`ag-bp-${seat.seatCode}`}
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
                                {toDisplayTitle(bp.name)}
                              </option>
                            ))}
                          </Select>
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`ag-dp-${seat.seatCode}`} className="text-[11px] text-zinc-600">
                            Dropping
                          </Label>
                          <Select
                            id={`ag-dp-${seat.seatCode}`}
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
                                {toDisplayTitle(dp.name)}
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
                          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                          <span>{genderError}</span>
                        </p>
                      )}
                    </fieldset>
                  );
                })}
              </div>

              {/* Commission & Net Summary */}
              <div className="space-y-1.5 border-t border-zinc-100 pt-4 text-xs">
                <div className="flex justify-between text-zinc-500">
                  <span>Gross Fare (incl. GST)</span>
                  <span className="tabular-nums">
                    {formatCurrency(fareAndCommissionSummary.grossFare, currency)}
                  </span>
                </div>
                <div className="flex justify-between text-emerald-700">
                  <span className="tabular-nums">
                    Commission ({fareAndCommissionSummary.commissionPct}%)
                  </span>
                  <span className="font-medium tabular-nums">
                    -{formatCurrency(fareAndCommissionSummary.commissionAmount, currency)}
                  </span>
                </div>
                <div className="flex justify-between pt-1.5 text-sm font-semibold text-zinc-950">
                  <span>Net Payable</span>
                  <span className="tabular-nums">
                    {formatCurrency(fareAndCommissionSummary.netPayable, currency)}
                  </span>
                </div>
              </div>

              {fareAndCommissionSummary.exceedsCredit && (
                <div role="alert" className="rounded-xl bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
                  Insufficient credit by{' '}
                  <strong className="tabular-nums">
                    {formatCurrency(fareAndCommissionSummary.shortfall, currency)}
                  </strong>
                  . Request a wallet top-up.
                </div>
              )}

              <div className="flex justify-end">
                <Button
                  type="submit"
                  className="w-full sm:w-auto"
                  disabled={confirmMutation.isPending}
                >
                  {confirmMutation.isPending
                    ? 'Confirming...'
                    : `Confirm Booking · ${formatCurrency(fareAndCommissionSummary.netPayable, currency)}`}
                </Button>
              </div>
            </form>
          )}
        </aside>
      </div>

      <TicketReceiptDialog
        open={receiptOpen}
        booking={receiptBooking}
        operatorName={operatorName}
        operatorGstNumber={operatorGstNumber}
        currency={currency}
        onClose={() => setReceiptOpen(false)}
      />
    </div>
  );
}
