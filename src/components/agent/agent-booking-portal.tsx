'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Bus,
  CheckCircle2,
  Clock,
  Copy,
  RefreshCw,
  ShieldAlert,
  Ticket,
  Trash2,
  UserCheck,
  Wallet,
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
  TripAvailabilityResult,
} from '@/lib/engine/types';
import { formatOffsetMinutes } from '@/lib/fares/pairs';
import type { AgentSummaryRecord } from '@/lib/services/agents';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import type { TripOccupancyRecord, TripPosDetail } from '@/lib/services/trips';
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
        throw new Error(data.error ?? 'Failed to load live seat availability');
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

  // 1-second live lock countdown ticker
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

  // Synchronize passenger drafts with locked seats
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
        throw new Error(data.error ?? `Unable to lock seat ${seat.seatCode}`);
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
        message: err instanceof Error ? err.message : 'Unable to lock seat',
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
        code?: string;
      };
      if (!res.ok || !data.bookingDetail) {
        throw new Error(data.error ?? 'Agent booking confirmation failed');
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
        message: `Booked PNR ${data.bookingDetail!.pnr}! Net debited: ${formatCurrency(conf?.netPayable ?? data.bookingDetail!.netPaidAmount, currency)} (Comm earned: ${formatCurrency(conf?.commissionAmount ?? data.bookingDetail!.commissionAmount, currency)}). Live wallet: ${formatCurrency(data.confirmation?.walletBalanceAfter ?? liveAgent.walletBalance, currency)}.`,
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
          err instanceof Error ? err.message : 'Unable to confirm agent booking',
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
          `Seat ${seat.seatCode} is restricted to FEMALE passengers only.`;
      } else if (requiresMale && draft.gender !== 'MALE') {
        errors[seat.seatCode] =
          draft.restrictionReason ??
          `Seat ${seat.seatCode} is restricted to MALE passengers only.`;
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
        message: 'Select at least one seat on the map before confirming.',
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
      <Card className="mx-auto max-w-xl border-slate-200 bg-white">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Bus className="size-4 text-slate-900" aria-hidden="true" />
            No Scheduled Departures Available
          </CardTitle>
          <CardDescription>
            Operator <strong>{operatorName}</strong> currently has no{' '}
            <code className="font-mono">SCHEDULED</code> trips open for B2B agent booking.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/trips">Go to Trip Scheduler →</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* Agent Credit & Trip Selection Strip */}
      <Card className="border-slate-200 bg-white">
        <CardContent className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <Badge variant="default" className="font-mono">
                CHANNEL: AGENT
              </Badge>
              <span className="font-semibold text-slate-900">
                {liveAgent.fullName}
              </span>
              <span className="text-slate-400">·</span>
              <span className="text-slate-600">
                Commission:{' '}
                <strong className="font-mono text-emerald-800">
                  {liveAgent.commissionPct}%
                </strong>{' '}
                on base fare
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-3 text-xs">
              <div className="flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1">
                <Wallet className="size-3.5 text-slate-600" aria-hidden="true" />
                <span className="text-slate-500">Wallet:</span>
                <span className="font-mono font-bold text-slate-900">
                  {formatCurrency(liveAgent.walletBalance, currency)}
                </span>
                <span className="text-slate-300">/</span>
                <span className="text-slate-500">Limit:</span>
                <span className="font-mono text-slate-700">
                  {formatCurrency(liveAgent.creditLimit, currency)}
                </span>
                <span className="text-slate-300">/</span>
                <span className="text-slate-500">Available:</span>
                <span className="font-mono font-bold text-emerald-800">
                  {formatCurrency(liveAgent.availableCredit, currency)}
                </span>
              </div>

              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  void availabilityQuery.refetch();
                  void agentQuery.refetch();
                }}
                disabled={availabilityQuery.isFetching}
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

          <div className="grid gap-3 md:grid-cols-12 md:items-end">
            <div className="space-y-1 md:col-span-5">
              <Label htmlFor={tripSelectId}>Scheduled Departure</Label>
              <Select
                id={tripSelectId}
                value={selectedTripId}
                onChange={(e) => handleTripSwitch(e.target.value)}
              >
                {scheduledTrips.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.travelDate} · {t.routeName} ({t.busNumber} ·{' '}
                    {t.totalSeats - t.bookedSeatsCount} free)
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1 md:col-span-3">
              <Label htmlFor={fromSelectId}>From Stop</Label>
              <Select
                id={fromSelectId}
                value={fromStopIndex}
                onChange={(e) => handleFromStopChange(Number(e.target.value))}
                disabled={stops.length < 2}
              >
                {stops.slice(0, -1).map((stop) => (
                  <option key={stop.id} value={stop.stopIndex}>
                    #{stop.stopIndex} {stop.cityName} (
                    {formatOffsetMinutes(stop.departureOffsetMins)})
                  </option>
                ))}
              </Select>
            </div>

            <div className="space-y-1 md:col-span-3">
              <Label htmlFor={toSelectId}>To Stop</Label>
              <Select
                id={toSelectId}
                value={toStopIndex}
                onChange={(e) => handleToStopChange(Number(e.target.value))}
                disabled={stops.length < 2}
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

            {detail && detail.trip.decks === 2 && (
              <div className="flex justify-end md:col-span-1">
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
                        'rounded px-2 py-1 text-[11px] font-semibold transition-colors',
                        deckFilter === mode
                          ? 'bg-slate-900 text-white'
                          : 'text-slate-600 hover:text-slate-900',
                      )}
                    >
                      {mode === 'ALL' ? 'All' : mode === 'LOWER' ? 'L' : 'U'}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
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

      {(!activeFareRow || availabilityQuery.isError) && detail && (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-900"
        >
          {availabilityQuery.isError && availabilityQuery.error instanceof Error
            ? availabilityQuery.error.message
            : `No fare configured on route ${detail.trip.routeName} for segment ${fromStopIndex} -> ${toStopIndex}.`}
        </div>
      )}

      {/* Main Split: Seat Map (Left) + Agent Checkout Drawer (Right) */}
      <div className="grid gap-5 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-7 xl:col-span-8">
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
            <Card className="border-slate-200 bg-white">
              <CardContent className="p-10 text-center text-xs text-slate-500">
                Loading coach layout &amp; live seat inventory...
              </CardContent>
            </Card>
          )}
        </div>

        <aside className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-18">
          <Card className="border-slate-200 bg-white shadow-xs">
            <CardHeader className="border-b border-slate-100 pb-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <CardTitle className="flex items-center gap-2">
                    <Ticket className="size-4 text-slate-900" aria-hidden="true" />
                    Agent Wallet Booking ({myLockedSeats.length})
                  </CardTitle>
                  <CardDescription>
                    Net payable deducted atomically after {liveAgent.commissionPct}% commission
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
                    Clear
                  </Button>
                )}
              </div>
            </CardHeader>

            <CardContent className="p-4">
              {myLockedSeats.length === 0 ? (
                <div className="rounded-md border border-dashed border-slate-200 bg-slate-50 px-4 py-8 text-center text-xs text-slate-500">
                  <p className="font-medium text-slate-800">No seats selected</p>
                  <p className="mt-1">
                    Click any available seat on the map to acquire a 5-minute agent hold.
                  </p>
                </div>
              ) : (
                <form onSubmit={handleConfirmSubmit} className="space-y-4">
                  {myLockedSeats.length > 1 && (
                    <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-[11px]">
                      <span className="text-slate-600">Copy contact &amp; points?</span>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-6 px-2 text-[11px]"
                        onClick={copyFirstPassengerContactAndPoints}
                      >
                        <Copy className="size-3" aria-hidden="true" />
                        Copy to All
                      </Button>
                    </div>
                  )}

                  <div className="max-h-[380px] space-y-3 overflow-y-auto pr-1">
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
                                htmlFor={`ag-name-${seat.seatCode}`}
                                className="text-[11px]"
                              >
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
                                placeholder="Passenger full name"
                                required
                              />
                            </div>
                            <div className="space-y-1">
                              <Label
                                htmlFor={`ag-age-${seat.seatCode}`}
                                className="text-[11px]"
                              >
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

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <span className="block text-[11px] font-medium text-slate-700">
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
                              <Label
                                htmlFor={`ag-phone-${seat.seatCode}`}
                                className="text-[11px]"
                              >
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

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label
                                htmlFor={`ag-bp-${seat.seatCode}`}
                                className="text-[11px]"
                              >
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
                              >
                                {boardingOptions.map((bp) => (
                                  <option key={bp.name} value={bp.name}>
                                    {bp.name}
                                  </option>
                                ))}
                              </Select>
                            </div>
                            <div className="space-y-1">
                              <Label
                                htmlFor={`ag-dp-${seat.seatCode}`}
                                className="text-[11px]"
                              >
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
                              >
                                {droppingOptions.map((dp) => (
                                  <option key={dp.name} value={dp.name}>
                                    {dp.name}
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

                  {/* Commission & Net Wallet Debit Breakdown */}
                  <div className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="flex items-center justify-between text-slate-600">
                      <span>Base Fare ({myLockedSeats.length} seat{myLockedSeats.length > 1 ? 's' : ''})</span>
                      <span className="font-mono">
                        {formatCurrency(fareAndCommissionSummary.baseFare, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-600">
                      <span>GST ({availability?.gstRatePct ?? 5}%)</span>
                      <span className="font-mono">
                        {formatCurrency(fareAndCommissionSummary.gstAmount, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-slate-700">
                      <span>Gross Ticket Fare</span>
                      <span className="font-mono font-semibold">
                        {formatCurrency(fareAndCommissionSummary.grossFare, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-emerald-800">
                      <span>
                        Agent Commission ({fareAndCommissionSummary.commissionPct}% of base)
                      </span>
                      <span className="font-mono font-semibold">
                        -{formatCurrency(fareAndCommissionSummary.commissionAmount, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 text-sm font-bold text-slate-900">
                      <span>Net Wallet Debit</span>
                      <span className="font-mono">
                        {formatCurrency(fareAndCommissionSummary.netPayable, currency)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-slate-500">
                      <span>Available Credit</span>
                      <span className="font-mono font-semibold text-slate-800">
                        {formatCurrency(liveAgent.availableCredit, currency)}
                      </span>
                    </div>
                  </div>

                  {fareAndCommissionSummary.exceedsCredit && (
                    <div
                      role="alert"
                      className="rounded-md border border-red-300 bg-red-50 px-3 py-2 text-[11px] text-red-900"
                    >
                      Insufficient credit limit: Net debit exceeds available purchasing power
                      by{' '}
                      <strong className="font-mono">
                        {formatCurrency(fareAndCommissionSummary.shortfall, currency)}
                      </strong>
                      . Request a wallet top-up from the operator.
                    </div>
                  )}

                  <Button
                    type="submit"
                    size="lg"
                    className="w-full"
                    disabled={confirmMutation.isPending}
                  >
                    <UserCheck className="size-4" aria-hidden="true" />
                    {confirmMutation.isPending
                      ? 'Debiting Wallet & Confirming...'
                      : `Confirm Agent Booking · Net ${formatCurrency(fareAndCommissionSummary.netPayable, currency)}`}
                  </Button>
                </form>
              )}
            </CardContent>
          </Card>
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
