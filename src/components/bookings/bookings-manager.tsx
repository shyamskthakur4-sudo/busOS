'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowRightLeft,
  Ban,
  CheckCircle2,
  ExternalLink,
  Printer,
  ReceiptText,
  RefreshCw,
  Search,
  ShieldAlert,
  Ticket,
  X,
} from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CoachSeatMap } from '@/components/pos/coach-seat-map';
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
  BookingStatus,
  ComputedSeatAvailability,
  TripAvailabilityResult,
} from '@/lib/engine/types';
import type {
  BookingDetailRecord,
  BookingPassengerDetail,
} from '@/lib/services/bookings';
import type { TripPosDetail } from '@/lib/services/trips';
import { cn, formatCurrency } from '@/lib/utils';

interface BookingsManagerProps {
  operatorId: string;
  operatorName: string;
  operatorGstNumber: string | null;
  currency: string;
  currentUserId: string;
  initialBookings: BookingDetailRecord[];
}

interface SearchFilters {
  pnr: string;
  phone: string;
  travelDate: string;
  status: string;
}

const EMPTY_FILTERS: SearchFilters = {
  pnr: '',
  phone: '',
  travelDate: '',
  status: 'ALL',
};

function getBookingStatusVariant(status: BookingStatus) {
  switch (status) {
    case 'CONFIRMED':
      return 'available' as const;
    case 'PARTIAL_CANCEL':
      return 'locked' as const;
    case 'CANCELLED':
      return 'destructive' as const;
  }
}

export function BookingsManager({
  operatorId,
  operatorName,
  operatorGstNumber,
  currency,
  currentUserId,
  initialBookings,
}: BookingsManagerProps) {
  const queryClient = useQueryClient();

  const [draftFilters, setDraftFilters] = useState<SearchFilters>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<SearchFilters>(EMPTY_FILTERS);
  const [selectedSeatsByBooking, setSelectedSeatsByBooking] = useState<
    Record<string, string[]>
  >({});

  // Ticket receipt modal state
  const [receiptBooking, setReceiptBooking] =
    useState<BookingDetailRecord | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  // Cancel modal state
  const cancelDialogRef = useRef<HTMLDialogElement>(null);
  const [cancelTarget, setCancelTarget] = useState<{
    booking: BookingDetailRecord;
    seatCodes: string[];
    isFullRemaining: boolean;
  } | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Shift seat modal state
  const shiftDialogRef = useRef<HTMLDialogElement>(null);
  const [shiftTarget, setShiftTarget] = useState<{
    booking: BookingDetailRecord;
    passenger: BookingPassengerDetail;
  } | null>(null);
  const [selectedTargetSeat, setSelectedTargetSeat] = useState<string | null>(
    null,
  );
  const [shiftNowMs, setShiftNowMs] = useState<number>(() => Date.now());

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const pnrInputId = useId();
  const phoneInputId = useId();
  const dateInputId = useId();
  const statusSelectId = useId();
  const cancelReasonId = useId();

  useLayoutEffect(() => {
    const cancelDlg = cancelDialogRef.current;
    const shiftDlg = shiftDialogRef.current;
    void queryClient.invalidateQueries({ queryKey: ['bookings', operatorId] });
    return () => {
      cancelDlg?.close();
      shiftDlg?.close();
      setFeedback(null);
    };
  }, [queryClient, operatorId]);

  const isDefaultSearch =
    appliedFilters.pnr === '' &&
    appliedFilters.phone === '' &&
    appliedFilters.travelDate === '' &&
    appliedFilters.status === 'ALL';

  const bookingsQuery = useQuery<BookingDetailRecord[]>({
    queryKey: ['bookings', operatorId, appliedFilters],
    queryFn: async () => {
      const params = new URLSearchParams();
      if (appliedFilters.pnr.trim()) params.set('pnr', appliedFilters.pnr.trim());
      if (appliedFilters.phone.trim())
        params.set('phone', appliedFilters.phone.trim());
      if (appliedFilters.travelDate)
        params.set('travelDate', appliedFilters.travelDate);
      if (appliedFilters.status !== 'ALL')
        params.set('status', appliedFilters.status);

      const res = await fetch(`/api/bookings?${params.toString()}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        bookings?: BookingDetailRecord[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to search bookings');
      }
      return data.bookings ?? [];
    },
    initialData: isDefaultSearch ? initialBookings : undefined,
    staleTime: 5_000,
  });

  // Fetch trip detail + live availability when Shift Seat modal is open
  const shiftTripDetailQuery = useQuery<TripPosDetail>({
    queryKey: ['trip-detail', operatorId, shiftTarget?.booking.tripId],
    enabled: Boolean(shiftTarget),
    queryFn: async () => {
      const res = await fetch(`/api/trips/${shiftTarget!.booking.tripId}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        detail?: TripPosDetail;
        error?: string;
      };
      if (!res.ok || !data.detail) {
        throw new Error(data.error ?? 'Failed to load trip layout');
      }
      return data.detail;
    },
  });

  const shiftAvailabilityQuery = useQuery<TripAvailabilityResult>({
    queryKey: [
      'trip-availability-shift',
      shiftTarget?.booking.tripId,
      shiftTarget?.booking.fromStopIndex,
      shiftTarget?.booking.toStopIndex,
    ],
    enabled: Boolean(shiftTarget),
    queryFn: async () => {
      const b = shiftTarget!.booking;
      const params = new URLSearchParams({
        fromStopIndex: String(b.fromStopIndex),
        toStopIndex: String(b.toStopIndex),
      });
      const res = await fetch(
        `/api/trips/${b.tripId}/availability?${params.toString()}`,
        { cache: 'no-store' },
      );
      const data = (await res.json()) as {
        availability?: TripAvailabilityResult;
        error?: string;
      };
      if (!res.ok || !data.availability) {
        throw new Error(data.error ?? 'Failed to load seat availability');
      }
      setShiftNowMs(Date.now());
      return data.availability;
    },
    staleTime: 0,
  });

  const cancelMutation = useMutation({
    mutationFn: async (input: {
      bookingId: string;
      seatCodes?: string[];
      reason?: string;
    }) => {
      const res = await fetch(`/api/bookings/${input.bookingId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          seatCodes: input.seatCodes,
          reason: input.reason,
        }),
      });
      const data = (await res.json()) as {
        cancellation?: {
          booking: { pnr: string; status: BookingStatus };
          cancelledSeatCodes: string[];
          refundAmount: string;
          ledgerEntries: Array<{ referenceId: string; type: string }>;
        };
        bookingDetail?: BookingDetailRecord;
        error?: string;
      };
      if (!res.ok || !data.cancellation) {
        throw new Error(data.error ?? 'Failed to cancel booking');
      }
      return data.cancellation;
    },
    onSuccess: async (resData) => {
      const creditRef = resData.ledgerEntries.find((e) => e.type === 'CREDIT')?.referenceId;
      setFeedback({
        type: 'success',
        message: `Cancelled ${resData.cancelledSeatCodes.join(', ')} on PNR ${resData.booking.pnr} (${resData.booking.status}). Atomic CREDIT refund ${formatCurrency(resData.refundAmount, currency)} posted${creditRef ? ` (${creditRef})` : ''}.`,
      });
      setSelectedSeatsByBooking((prev) => {
        const next = { ...prev };
        delete next[cancelTarget?.booking.id ?? ''];
        return next;
      });
      cancelDialogRef.current?.close();
      setCancelTarget(null);
      setCancelReason('');
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['bookings', operatorId] }),
        queryClient.invalidateQueries({ queryKey: ['trips'] }),
        queryClient.invalidateQueries({ queryKey: ['trip-availability'] }),
      ]);
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Cancellation failed',
      });
    },
  });

  const shiftMutation = useMutation({
    mutationFn: async (input: {
      bookingId: string;
      fromSeatCode: string;
      toSeatCode: string;
    }) => {
      const res = await fetch(`/api/bookings/${input.bookingId}/shift-seat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fromSeatCode: input.fromSeatCode,
          toSeatCode: input.toSeatCode,
        }),
      });
      const data = (await res.json()) as {
        shift?: {
          pnr: string;
          passengerName: string;
          fromSeatCode: string;
          toSeatCode: string;
        };
        error?: string;
      };
      if (!res.ok || !data.shift) {
        throw new Error(data.error ?? 'Failed to shift seat');
      }
      return data.shift;
    },
    onSuccess: async (shift) => {
      setFeedback({
        type: 'success',
        message: `Shifted ${shift.passengerName} on PNR ${shift.pnr} from seat ${shift.fromSeatCode} → ${shift.toSeatCode}.`,
      });
      shiftDialogRef.current?.close();
      setShiftTarget(null);
      setSelectedTargetSeat(null);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['bookings', operatorId] }),
        queryClient.invalidateQueries({ queryKey: ['trip-availability'] }),
      ]);
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Seat shift failed',
      });
      void queryClient.invalidateQueries({
        queryKey: ['trip-availability-shift'],
      });
    },
  });

  function handleSearchSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setAppliedFilters({ ...draftFilters });
  }

  function handleResetFilters() {
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
  }

  function togglePassengerCheckbox(bookingId: string, seatCode: string) {
    setSelectedSeatsByBooking((prev) => {
      const existing = new Set(prev[bookingId] ?? []);
      if (existing.has(seatCode)) {
        existing.delete(seatCode);
      } else {
        existing.add(seatCode);
      }
      return { ...prev, [bookingId]: Array.from(existing) };
    });
  }

  function openCancelDialog(
    booking: BookingDetailRecord,
    seatCodes: string[],
  ) {
    setFeedback(null);
    const activeCount = booking.passengers.filter(
      (p) => p.status === 'CONFIRMED',
    ).length;
    setCancelReason('');
    setCancelTarget({
      booking,
      seatCodes,
      isFullRemaining: seatCodes.length >= activeCount,
    });
    cancelDialogRef.current?.showModal();
  }

  function openShiftDialog(
    booking: BookingDetailRecord,
    passenger: BookingPassengerDetail,
  ) {
    setFeedback(null);
    setSelectedTargetSeat(null);
    setShiftTarget({ booking, passenger });
    shiftDialogRef.current?.showModal();
  }

  const selectedShiftSeatInfo = useMemo(() => {
    if (!selectedTargetSeat || !shiftAvailabilityQuery.data) return null;
    return (
      shiftAvailabilityQuery.data.seats.find(
        (s) => s.seatCode === selectedTargetSeat,
      ) ?? null
    );
  }, [selectedTargetSeat, shiftAvailabilityQuery.data]);

  const shiftGenderWarning = useMemo(() => {
    if (!selectedShiftSeatInfo || !shiftTarget) return null;
    if (
      selectedShiftSeatInfo.status === 'FEMALE_ONLY' &&
      shiftTarget.passenger.gender !== 'FEMALE'
    ) {
      return (
        selectedShiftSeatInfo.restrictionReason ??
        `Seat ${selectedShiftSeatInfo.seatCode} is restricted to FEMALE passengers only.`
      );
    }
    if (
      selectedShiftSeatInfo.status === 'MALE_ONLY' &&
      shiftTarget.passenger.gender !== 'MALE'
    ) {
      return (
        selectedShiftSeatInfo.restrictionReason ??
        `Seat ${selectedShiftSeatInfo.seatCode} is restricted to MALE passengers only.`
      );
    }
    return null;
  }, [selectedShiftSeatInfo, shiftTarget]);

  const estimatedCancelRefund = useMemo(() => {
    if (!cancelTarget) return '0.00';
    const { booking, seatCodes, isFullRemaining } = cancelTarget;
    const paidMinor = Math.round(Number(booking.netPaidAmount || booking.totalFare) * 100);
    const refundedMinor = Math.round(Number(booking.refundedAmount) * 100);
    const remainingMinor = Math.max(0, paidMinor - refundedMinor);
    if (isFullRemaining) {
      return (remainingMinor / 100).toFixed(2);
    }
    const activeCount = booking.passengers.filter(
      (p) => p.status === 'CONFIRMED',
    ).length;
    if (activeCount <= 0) return '0.00';
    return (Math.round((remainingMinor * seatCodes.length) / activeCount) / 100).toFixed(
      2,
    );
  }, [cancelTarget]);

  const bookings = bookingsQuery.data ?? [];

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            Booking Management, Refunds &amp; Seat Shifting
          </h1>
          <p className="text-xs text-slate-500">
            Search PNRs, process atomic full/partial cancellations with{' '}
            <code className="font-mono text-slate-700">CREDIT</code> ledger refunds,
            and shift seats under <code className="font-mono text-slate-700">{operatorName}</code>{' '}
            RLS.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void bookingsQuery.refetch()}
            disabled={bookingsQuery.isFetching}
          >
            <RefreshCw
              className={cn('size-3.5', bookingsQuery.isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            Refresh
          </Button>
          <Button asChild size="sm">
            <Link href="/dashboard/trips">Open Trip Scheduler →</Link>
          </Button>
        </div>
      </div>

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

      {/* Search Card */}
      <Card className="border-slate-200 bg-white">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2">
            <Search className="size-4 text-slate-900" aria-hidden="true" />
            Search Bookings
          </CardTitle>
          <CardDescription>
            Filter by PNR code, passenger phone number, trip travel date, or booking
            status.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <search>
            <form onSubmit={handleSearchSubmit} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1">
                <Label htmlFor={pnrInputId}>PNR Number</Label>
                <Input
                  id={pnrInputId}
                  type="search"
                  name="pnr"
                  value={draftFilters.pnr}
                  onChange={(e) =>
                    setDraftFilters((p) => ({
                      ...p,
                      pnr: e.target.value.toUpperCase(),
                    }))
                  }
                  placeholder="BOS..."
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor={phoneInputId}>Passenger Phone</Label>
                <Input
                  id={phoneInputId}
                  type="tel"
                  name="phone"
                  autoComplete="tel"
                  value={draftFilters.phone}
                  onChange={(e) =>
                    setDraftFilters((p) => ({ ...p, phone: e.target.value }))
                  }
                  placeholder="98800..."
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor={dateInputId}>Trip Travel Date</Label>
                <Input
                  id={dateInputId}
                  type="date"
                  name="travelDate"
                  value={draftFilters.travelDate}
                  onChange={(e) =>
                    setDraftFilters((p) => ({ ...p, travelDate: e.target.value }))
                  }
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor={statusSelectId}>Booking Status</Label>
                <Select
                  id={statusSelectId}
                  name="status"
                  value={draftFilters.status}
                  onChange={(e) =>
                    setDraftFilters((p) => ({ ...p, status: e.target.value }))
                  }
                >
                  <option value="ALL">All Statuses</option>
                  <option value="CONFIRMED">CONFIRMED</option>
                  <option value="PARTIAL_CANCEL">PARTIAL_CANCEL</option>
                  <option value="CANCELLED">CANCELLED</option>
                </Select>
              </div>

              <div className="flex items-end gap-2">
                <Button type="submit" size="sm" className="flex-1">
                  <Search className="size-3.5" aria-hidden="true" />
                  Search
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleResetFilters}
                >
                  Reset
                </Button>
              </div>
            </form>
          </search>
        </CardContent>
      </Card>

      {/* Results List */}
      {bookings.length === 0 ? (
        <Card className="border-slate-200 bg-white">
          <CardContent className="px-6 py-12 text-center text-xs text-slate-500">
            No bookings matched your search criteria under{' '}
            <strong className="text-slate-800">{operatorName}</strong>.
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-4">
          {bookings.map((booking) => {
            const activePassengers = booking.passengers.filter(
              (p) => p.status === 'CONFIRMED',
            );
            const checkedSeats = selectedSeatsByBooking[booking.id] ?? [];
            const canModifyTrip =
              booking.tripStatus !== 'CANCELLED' &&
              booking.tripStatus !== 'COMPLETED';

            return (
              <Card key={booking.id} className="border-slate-200 bg-white">
                <CardHeader className="border-b border-slate-100 bg-slate-50/70 pb-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-white">
                          <Ticket className="size-3" aria-hidden="true" />
                          {booking.pnr}
                        </span>
                        <Badge variant={getBookingStatusVariant(booking.status)}>
                          {booking.status}
                        </Badge>
                        <Badge variant="outline" className="font-mono text-[10px]">
                          {booking.channel}
                        </Badge>
                        <Badge variant="secondary" className="font-mono text-[10px]">
                          Trip: {booking.tripStatus}
                        </Badge>
                      </div>
                      <p className="text-xs font-semibold text-slate-900">
                        {booking.routeName} · {booking.fromCity} → {booking.toCity}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Date{' '}
                        <span className="font-mono font-semibold text-slate-800">
                          {booking.travelDate}
                        </span>{' '}
                        · Bus{' '}
                        <span className="font-mono font-semibold text-slate-800">
                          {booking.busNumber}
                        </span>{' '}
                        · Issued by {booking.bookedByUserName} on{' '}
                        {new Date(booking.createdAt).toLocaleString('en-IN')}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-right">
                      <div className="rounded-md border border-slate-200 bg-white px-3 py-1.5">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                          Fare (incl. GST {formatCurrency(booking.gstAmount, currency)})
                        </p>
                        <p className="font-mono text-sm font-bold text-slate-900">
                          {formatCurrency(booking.totalFare, currency)}
                        </p>
                        {booking.channel === 'AGENT' &&
                          Number(booking.commissionAmount) > 0 && (
                            <p className="font-mono text-[11px] text-slate-600">
                              Net Debit: {formatCurrency(booking.netPaidAmount, currency)} · Comm{' '}
                              {formatCurrency(booking.commissionAmount, currency)}
                            </p>
                          )}
                        {Number(booking.refundedAmount) > 0 && (
                          <p className="font-mono text-[11px] font-semibold text-emerald-700">
                            Refunded: {formatCurrency(booking.refundedAmount, currency)}
                          </p>
                        )}
                      </div>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          setReceiptBooking(booking);
                          setReceiptOpen(true);
                        }}
                      >
                        <Printer className="size-3.5" aria-hidden="true" />
                        Ticket
                      </Button>

                      <Button asChild variant="outline" size="sm">
                        <Link href={`/dashboard/trips/${booking.tripId}/pos`}>
                          POS
                          <ExternalLink className="size-3" aria-hidden="true" />
                        </Link>
                      </Button>
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="space-y-3 p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <caption className="visually-hidden">
                        Passengers for booking {booking.pnr}
                      </caption>
                      <thead className="border-b border-slate-200 bg-slate-50/50 text-slate-600">
                        <tr>
                          <th scope="col" className="w-10 px-4 py-2 font-semibold">
                            <span className="visually-hidden">Select seat</span>
                          </th>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            Seat
                          </th>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            Passenger
                          </th>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            Phone
                          </th>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            Boarding → Dropping
                          </th>
                          <th scope="col" className="px-3 py-2 font-semibold">
                            Status
                          </th>
                          <th scope="col" className="px-4 py-2 text-right font-semibold">
                            Seat Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {booking.passengers.map((pax) => {
                          const isConfirmed = pax.status === 'CONFIRMED';
                          const checked = checkedSeats.includes(pax.seatCode);

                          return (
                            <tr
                              key={pax.id}
                              className={cn(
                                !isConfirmed && 'bg-slate-50/60 text-slate-400',
                              )}
                            >
                              <td className="px-4 py-2.5 align-middle">
                                {isConfirmed && (
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() =>
                                      togglePassengerCheckbox(booking.id, pax.seatCode)
                                    }
                                    aria-label={`Select seat ${pax.seatCode} (${pax.name}) for partial cancellation`}
                                    className="size-4 accent-slate-900"
                                  />
                                )}
                              </td>
                              <td className="px-3 py-2.5 align-middle">
                                <span
                                  className={cn(
                                    'inline-flex rounded px-2 py-0.5 font-mono text-xs font-bold',
                                    isConfirmed
                                      ? 'bg-slate-900 text-white'
                                      : 'bg-slate-200 text-slate-500 line-through',
                                  )}
                                >
                                  {pax.seatCode}
                                </span>
                              </td>
                              <td className="px-3 py-2.5 align-middle">
                                <span className="font-medium text-slate-900">
                                  {pax.name}
                                </span>{' '}
                                <span className="text-[11px] text-slate-500">
                                  ({pax.age} · {pax.gender})
                                </span>
                              </td>
                              <td className="px-3 py-2.5 align-middle font-mono text-slate-700">
                                {pax.phone}
                              </td>
                              <td className="px-3 py-2.5 align-middle text-slate-600">
                                {pax.boardingPoint} → {pax.droppingPoint}
                              </td>
                              <td className="px-3 py-2.5 align-middle">
                                <Badge
                                  variant={isConfirmed ? 'available' : 'destructive'}
                                  className="text-[10px]"
                                >
                                  {pax.status}
                                </Badge>
                              </td>
                              <td className="px-4 py-2.5 text-right align-middle">
                                {isConfirmed && canModifyTrip ? (
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="h-7 px-2.5 text-[11px]"
                                    onClick={() => openShiftDialog(booking, pax)}
                                  >
                                    <ArrowRightLeft className="size-3" aria-hidden="true" />
                                    Shift Seat
                                  </Button>
                                ) : (
                                  <span className="text-[11px] text-slate-400">—</span>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>

                  {/* Ledger & Cancel Action Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/40 px-4 py-3 text-xs">
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                      <ReceiptText className="size-3.5 text-slate-500" aria-hidden="true" />
                      <span className="font-semibold text-slate-800">
                        Ledger ({booking.ledgerEntries.length}):
                      </span>
                      {booking.ledgerEntries.map((entry) => (
                        <Badge
                          key={entry.id}
                          variant={entry.type === 'CREDIT' ? 'available' : 'outline'}
                          className="font-mono text-[10px]"
                        >
                          {entry.type} {formatCurrency(entry.amount, currency)} ·{' '}
                          {entry.referenceId}
                        </Badge>
                      ))}
                    </div>

                    {activePassengers.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2">
                        {checkedSeats.length > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="border-red-300 text-red-800 hover:bg-red-50"
                            onClick={() => openCancelDialog(booking, checkedSeats)}
                          >
                            <Ban className="size-3.5" aria-hidden="true" />
                            Cancel Selected ({checkedSeats.join(', ')})
                          </Button>
                        )}
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          onClick={() =>
                            openCancelDialog(
                              booking,
                              activePassengers.map((p) => p.seatCode),
                            )
                          }
                        >
                          <Ban className="size-3.5" aria-hidden="true" />
                          {booking.status === 'PARTIAL_CANCEL'
                            ? 'Cancel Remaining Seats'
                            : 'Cancel Full Booking'}
                        </Button>
                      </div>
                    )}
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      {/* Cancel Confirmation Dialog */}
      <dialog
        ref={cancelDialogRef}
        aria-labelledby="cancel-booking-dialog-title"
        className="m-auto w-full max-w-md rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40"
        onClose={() => setCancelTarget(null)}
      >
        {cancelTarget && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              cancelMutation.mutate({
                bookingId: cancelTarget.booking.id,
                seatCodes: cancelTarget.isFullRemaining
                  ? undefined
                  : cancelTarget.seatCodes,
                reason: cancelReason.trim() || undefined,
              });
            }}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h1 id="cancel-booking-dialog-title" className="text-sm font-semibold">
                {cancelTarget.isFullRemaining
                  ? 'Confirm Full Booking Cancellation'
                  : 'Confirm Partial Seat Cancellation'}
              </h1>
              <button
                type="button"
                onClick={() => cancelDialogRef.current?.close()}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Close cancellation dialog"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-3 px-5 py-4 text-xs">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                <p className="font-mono font-bold text-slate-900">
                  PNR: {cancelTarget.booking.pnr}
                </p>
                <p className="mt-0.5 text-slate-600">
                  {cancelTarget.booking.routeName} ({cancelTarget.booking.travelDate})
                </p>
                <p className="mt-1 font-semibold text-slate-900">
                  Releasing seat(s):{' '}
                  <span className="font-mono">
                    {cancelTarget.seatCodes.join(', ')}
                  </span>
                </p>
                <p className="mt-1 text-emerald-800">
                  Atomic <code className="font-mono">CREDIT</code> refund:{' '}
                  <strong className="font-mono">
                    {formatCurrency(estimatedCancelRefund, currency)}
                  </strong>
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={cancelReasonId}>Cancellation Reason (Optional)</Label>
                <Input
                  id={cancelReasonId}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Passenger requested refund at counter"
                />
              </div>

              <p className="text-[11px] text-slate-500">
                This runs inside an ACID PostgreSQL transaction: updates booking status
                to{' '}
                <code className="font-mono">
                  {cancelTarget.isFullRemaining ? 'CANCELLED' : 'PARTIAL_CANCEL'}
                </code>
                , releases the seat(s), heals adjacent gender restrictions, and writes an
                immutable <code className="font-mono">CREDIT</code> entry to{' '}
                <code className="font-mono">ledger_entries</code>.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                autoFocus
                onClick={() => cancelDialogRef.current?.close()}
              >
                Keep Booking
              </Button>
              <Button
                type="submit"
                variant="destructive"
                size="sm"
                disabled={cancelMutation.isPending}
              >
                {cancelMutation.isPending
                  ? 'Refunding...'
                  : 'Confirm Cancel & Post CREDIT'}
              </Button>
            </div>
          </form>
        )}
      </dialog>

      {/* Seat Shift Modal */}
      <dialog
        ref={shiftDialogRef}
        aria-labelledby="shift-seat-dialog-title"
        className="m-auto w-full max-w-4xl rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40"
        onClose={() => {
          setShiftTarget(null);
          setSelectedTargetSeat(null);
        }}
      >
        {shiftTarget && (
          <div>
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <div>
                <h1 id="shift-seat-dialog-title" className="text-sm font-semibold">
                  Shift Seat · PNR {shiftTarget.booking.pnr}
                </h1>
                <p className="text-[11px] text-slate-500">
                  Passenger{' '}
                  <strong className="text-slate-800">
                    {shiftTarget.passenger.name} ({shiftTarget.passenger.gender})
                  </strong>{' '}
                  · Current Seat{' '}
                  <span className="font-mono font-bold text-slate-900">
                    {shiftTarget.passenger.seatCode}
                  </span>{' '}
                  · Segment {shiftTarget.booking.fromCity} → {shiftTarget.booking.toCity}
                </p>
              </div>
              <button
                type="button"
                onClick={() => shiftDialogRef.current?.close()}
                className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                aria-label="Close shift seat dialog"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-[70vh] space-y-4 overflow-y-auto px-5 py-4">
              {shiftTripDetailQuery.isPending || shiftAvailabilityQuery.isPending ? (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-8 text-center text-xs text-slate-500">
                  Loading live coach availability for segment{' '}
                  {shiftTarget.booking.fromCity} → {shiftTarget.booking.toCity}...
                </div>
              ) : shiftTripDetailQuery.isError || shiftAvailabilityQuery.isError ? (
                <div role="alert" className="rounded-md border border-red-300 bg-red-50 p-4 text-xs text-red-900">
                  {shiftTripDetailQuery.error instanceof Error
                    ? shiftTripDetailQuery.error.message
                    : shiftAvailabilityQuery.error instanceof Error
                      ? shiftAvailabilityQuery.error.message
                      : 'Unable to load seat map.'}
                </div>
              ) : shiftTripDetailQuery.data && shiftAvailabilityQuery.data ? (
                <>
                  <CoachSeatMap
                    grid={shiftTripDetailQuery.data.trip.grid}
                    seats={shiftAvailabilityQuery.data.seats}
                    currentUserId={currentUserId}
                    nowMs={shiftNowMs}
                    currency={currency}
                    currentSeatBadgeCode={shiftTarget.passenger.seatCode}
                    selectedSeatOverride={
                      selectedTargetSeat ? new Set([selectedTargetSeat]) : new Set()
                    }
                    onSeatClick={(seat: ComputedSeatAvailability) => {
                      if (
                        seat.status === 'AVAILABLE' ||
                        seat.status === 'FEMALE_ONLY' ||
                        seat.status === 'MALE_ONLY'
                      ) {
                        setSelectedTargetSeat(seat.seatCode);
                      }
                    }}
                  />

                  {selectedTargetSeat && (
                    <div
                      className={cn(
                        'flex flex-wrap items-center justify-between gap-2 rounded-md border px-4 py-2.5 text-xs',
                        shiftGenderWarning
                          ? 'border-red-300 bg-red-50 text-red-950'
                          : 'border-emerald-300 bg-emerald-50 text-emerald-950',
                      )}
                    >
                      <div className="flex items-center gap-2">
                        {shiftGenderWarning ? (
                          <ShieldAlert className="size-4 text-red-700" aria-hidden="true" />
                        ) : (
                          <ArrowRightLeft className="size-4 text-emerald-700" aria-hidden="true" />
                        )}
                        <span>
                          {shiftGenderWarning ? (
                            shiftGenderWarning
                          ) : (
                            <>
                              Move <strong>{shiftTarget.passenger.name}</strong> from{' '}
                              <strong className="font-mono">
                                {shiftTarget.passenger.seatCode}
                              </strong>{' '}
                              →{' '}
                              <strong className="font-mono">{selectedTargetSeat}</strong>
                            </>
                          )}
                        </span>
                      </div>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => shiftDialogRef.current?.close()}
              >
                Cancel
              </Button>
              <Button
                type="button"
                size="sm"
                disabled={
                  !selectedTargetSeat ||
                  Boolean(shiftGenderWarning) ||
                  shiftMutation.isPending
                }
                onClick={() => {
                  if (!selectedTargetSeat) return;
                  shiftMutation.mutate({
                    bookingId: shiftTarget.booking.id,
                    fromSeatCode: shiftTarget.passenger.seatCode,
                    toSeatCode: selectedTargetSeat,
                  });
                }}
              >
                {shiftMutation.isPending ? 'Shifting Seat...' : 'Confirm Atomic Seat Shift'}
              </Button>
            </div>
          </div>
        )}
      </dialog>

      {/* Ticket Receipt & WhatsApp Share Modal */}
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
