'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowRightLeft,
  Ban,
  CheckCircle2,
  ExternalLink,
  Plus,
  Printer,
  RefreshCw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CoachSeatMap } from '@/components/pos/coach-seat-map';
import { TicketReceiptDialog } from '@/components/pos/ticket-receipt-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SlideOverDrawer } from '@/components/ui/drawer';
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

function formatBookingStatusLabel(status: BookingStatus): string {
  switch (status) {
    case 'CONFIRMED':
      return 'Confirmed';
    case 'PARTIAL_CANCEL':
      return 'Partial Cancel';
    case 'CANCELLED':
      return 'Cancelled';
  }
}

function formatChannelLabel(channel: BookingDetailRecord['channel']): string {
  switch (channel) {
    case 'COUNTER':
      return 'Counter';
    case 'AGENT':
      return 'Agent';
    case 'D2C':
      return 'Direct Web';
    case 'GDS_API':
      return 'Partner API';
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

  // Slide-over drawers
  const [filtersDrawerOpen, setFiltersDrawerOpen] = useState(false);
  const [activeBookingId, setActiveBookingId] = useState<string | null>(null);

  // Ticket receipt modal
  const [receiptBooking, setReceiptBooking] =
    useState<BookingDetailRecord | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);

  // Cancel modal
  const cancelDialogRef = useRef<HTMLDialogElement>(null);
  const [cancelTarget, setCancelTarget] = useState<{
    booking: BookingDetailRecord;
    seatCodes: string[];
    isFullRemaining: boolean;
  } | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  // Shift seat modal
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
      setFiltersDrawerOpen(false);
      setActiveBookingId(null);
      setFeedback(null);
    };
  }, [queryClient, operatorId]);

  const isDefaultSearch =
    appliedFilters.pnr === '' &&
    appliedFilters.phone === '' &&
    appliedFilters.travelDate === '' &&
    appliedFilters.status === 'ALL';

  const hasAdvancedFilters =
    appliedFilters.travelDate !== '' || appliedFilters.status !== 'ALL';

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

  const bookings = useMemo(() => bookingsQuery.data ?? [], [bookingsQuery.data]);
  const activeBooking = useMemo(
    () => bookings.find((b) => b.id === activeBookingId) ?? null,
    [bookings, activeBookingId],
  );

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
        };
        error?: string;
      };
      if (!res.ok || !data.cancellation) {
        throw new Error(data.error ?? 'Failed to cancel booking');
      }
      return data.cancellation;
    },
    onSuccess: async (resData) => {
      setFeedback({
        type: 'success',
        message: `Cancelled seat(s) ${resData.cancelledSeatCodes.join(', ')} on PNR ${resData.booking.pnr}. Refunded ${formatCurrency(resData.refundAmount, currency)}.`,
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
        message: `Moved ${shift.passengerName} on PNR ${shift.pnr} from ${shift.fromSeatCode} → ${shift.toSeatCode}.`,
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
    setFiltersDrawerOpen(false);
  }

  function handleResetFilters() {
    setDraftFilters(EMPTY_FILTERS);
    setAppliedFilters(EMPTY_FILTERS);
    setFiltersDrawerOpen(false);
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

  useLayoutEffect(() => {
    const dlg = cancelDialogRef.current;
    if (!dlg) return;
    if (cancelTarget && !dlg.open) {
      dlg.showModal();
    } else if (!cancelTarget && dlg.open) {
      dlg.close();
    }
  }, [cancelTarget]);

  useLayoutEffect(() => {
    const dlg = shiftDialogRef.current;
    if (!dlg) return;
    if (shiftTarget && !dlg.open) {
      dlg.showModal();
    } else if (!shiftTarget && dlg.open) {
      dlg.close();
    }
  }, [shiftTarget]);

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
  }

  function openShiftDialog(
    booking: BookingDetailRecord,
    passenger: BookingPassengerDetail,
  ) {
    setFeedback(null);
    setSelectedTargetSeat(null);
    setShiftTarget({ booking, passenger });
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
        `Seat ${selectedShiftSeatInfo.seatCode} is reserved for female passengers.`
      );
    }
    if (
      selectedShiftSeatInfo.status === 'MALE_ONLY' &&
      shiftTarget.passenger.gender !== 'MALE'
    ) {
      return (
        selectedShiftSeatInfo.restrictionReason ??
        `Seat ${selectedShiftSeatInfo.seatCode} is reserved for male passengers.`
      );
    }
    return null;
  }, [selectedShiftSeatInfo, shiftTarget]);

  const estimatedCancelRefund = useMemo(() => {
    if (!cancelTarget) return '0.00';
    const { booking, seatCodes, isFullRemaining } = cancelTarget;
    const paidMinor = Math.round(
      Number(booking.netPaidAmount || booking.totalFare) * 100,
    );
    const refundedMinor = Math.round(Number(booking.refundedAmount) * 100);
    const remainingMinor = Math.max(0, paidMinor - refundedMinor);
    if (isFullRemaining) {
      return (remainingMinor / 100).toFixed(2);
    }
    const activeCount = booking.passengers.filter(
      (p) => p.status === 'CONFIRMED',
    ).length;
    if (activeCount <= 0) return '0.00';
    return (
      Math.round((remainingMinor * seatCodes.length) / activeCount) / 100
    ).toFixed(2);
  }, [cancelTarget]);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
            Bookings
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500">
            Search reservations, move seats, and process refunds for {operatorName}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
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
          <Button asChild>
            <Link href="/dashboard/trips">
              <Plus className="size-4" aria-hidden="true" />
              New Booking
            </Link>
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

      {/* Main Table Card */}
      <div className={cn(SURFACE_CARD_CLASS, 'overflow-hidden')}>
        <search>
          <form
            onSubmit={handleSearchSubmit}
            className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-6 py-3.5"
          >
            <div className="flex flex-wrap items-center gap-2">
              <label htmlFor={pnrInputId} className="visually-hidden">
                PNR number
              </label>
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
                placeholder="Search PNR..."
                autoCorrect="off"
                autoCapitalize="characters"
                spellCheck={false}
                className="h-8 w-36 font-mono text-xs"
              />

              <label htmlFor={phoneInputId} className="visually-hidden">
                Passenger phone
              </label>
              <Input
                id={phoneInputId}
                type="tel"
                name="phone"
                autoComplete="tel"
                value={draftFilters.phone}
                onChange={(e) =>
                  setDraftFilters((p) => ({ ...p, phone: e.target.value }))
                }
                placeholder="Passenger phone..."
                className="h-8 w-40 text-xs"
              />

              <Button type="submit" variant="outline" size="sm">
                <Search className="size-3.5" aria-hidden="true" />
                Search
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setFiltersDrawerOpen(true)}
                className={cn(hasAdvancedFilters && 'bg-zinc-100 text-zinc-950')}
              >
                <SlidersHorizontal className="size-3.5" aria-hidden="true" />
                Filters
              </Button>

              {!isDefaultSearch && (
                <button
                  type="button"
                  onClick={handleResetFilters}
                  className="cursor-pointer px-2 text-xs font-medium text-zinc-500 underline hover:text-zinc-950"
                >
                  Reset
                </button>
              )}
            </div>

            <span className="text-xs text-zinc-400 tabular-nums">
              {bookings.length} booking{bookings.length === 1 ? '' : 's'}
            </span>
          </form>
        </search>

        {bookings.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-zinc-950">No bookings found</p>
            <p className="mt-1 text-xs text-zinc-500">
              Try a different PNR, phone number, or filter.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <caption className="visually-hidden">Bookings directory</caption>
              <thead className="border-b border-zinc-100 text-zinc-500">
                <tr>
                  <th scope="col" className="px-6 py-3.5 font-medium">
                    PNR
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Journey &amp; Date
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Passenger
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Seats
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Total
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-6 py-3.5 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {bookings.map((booking) => {
                  const primaryPax = booking.passengers[0];
                  const activeSeats = booking.passengers
                    .filter((p) => p.status === 'CONFIRMED')
                    .map((p) => p.seatCode);
                  const allSeats = booking.passengers.map((p) => p.seatCode);

                  return (
                    <tr
                      key={booking.id}
                      className="transition-colors hover:bg-zinc-50/70"
                    >
                      <td className="px-6 py-4 align-middle">
                        <button
                          type="button"
                          onClick={() => setActiveBookingId(booking.id)}
                          className={cn(
                            IDENTIFIER_TAG_CLASS,
                            'cursor-pointer hover:bg-zinc-200/70',
                          )}
                        >
                          {booking.pnr}
                        </button>
                        <p className="mt-1 text-[11px] text-zinc-400">
                          {formatChannelLabel(booking.channel)}
                        </p>
                      </td>
                      <td className="px-4 py-4 align-middle">
                        <p className="font-semibold text-zinc-950">
                          {formatCityPair(booking.fromCity, booking.toCity)}
                        </p>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                          <span className="tabular-nums">
                            {formatDisplayDate(booking.travelDate)}
                          </span>
                          <span className="text-zinc-300" aria-hidden="true">
                            ·
                          </span>
                          <span className={IDENTIFIER_TAG_CLASS}>
                            {formatBusPlate(booking.busNumber)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-4 align-middle">
                        <p className="font-medium text-zinc-950">
                          {toDisplayTitle(primaryPax?.name ?? booking.bookedByUserName)}
                          {booking.passengers.length > 1
                            ? ` +${booking.passengers.length - 1}`
                            : ''}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                          {primaryPax?.phone ?? '—'}
                        </p>
                      </td>
                      <td className="px-4 py-4 align-middle font-medium text-zinc-700 tabular-nums">
                        {activeSeats.length > 0
                          ? activeSeats.join(', ')
                          : allSeats.join(', ')}
                      </td>
                      <td className="px-4 py-4 text-right align-middle font-semibold text-zinc-950 tabular-nums">
                        {formatCurrency(booking.totalFare, currency)}
                        {Number(booking.refundedAmount) > 0 && (
                          <p className="mt-0.5 text-[11px] font-normal text-emerald-700 tabular-nums">
                            -{formatCurrency(booking.refundedAmount, currency)} ref.
                          </p>
                        )}
                      </td>
                      <td className="px-4 py-4 align-middle">
                        <Badge dot variant={getBookingStatusVariant(booking.status)}>
                          {formatBookingStatusLabel(booking.status)}
                        </Badge>
                      </td>
                      <td className="px-6 py-4 text-right align-middle">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReceiptBooking(booking);
                              setReceiptOpen(true);
                            }}
                          >
                            <Printer className="size-3.5" aria-hidden="true" />
                            Ticket
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setActiveBookingId(booking.id)}
                          >
                            Manage
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Progressive Disclosure: Date & Status Filter Drawer */}
      <SlideOverDrawer
        open={filtersDrawerOpen}
        title="Filter Bookings"
        subtitle="Narrow bookings by travel date or ticket status."
        onClose={() => setFiltersDrawerOpen(false)}
      >
        <form onSubmit={handleSearchSubmit} className="space-y-5">
          <div className="space-y-1.5">
            <Label htmlFor={dateInputId}>Travel Date</Label>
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

          <div className="space-y-1.5">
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
              <option value="CONFIRMED">Confirmed</option>
              <option value="PARTIAL_CANCEL">Partial Cancel</option>
              <option value="CANCELLED">Cancelled</option>
            </Select>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-100 pt-5">
            <Button type="button" variant="ghost" onClick={handleResetFilters}>
              Reset
            </Button>
            <Button type="submit">Apply Filters</Button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* Progressive Disclosure: Booking Detail, Seat Shift & Refund Drawer */}
      <SlideOverDrawer
        open={Boolean(activeBooking)}
        title={activeBooking ? `Booking · ${activeBooking.pnr}` : 'Booking Details'}
        subtitle={
          activeBooking
            ? `${formatRouteDisplay(activeBooking.routeName, activeBooking.fromCity, activeBooking.toCity)} · ${formatDisplayDate(activeBooking.travelDate)}`
            : undefined
        }
        maxWidthClassName="max-w-xl"
        onClose={() => setActiveBookingId(null)}
        footer={
          activeBooking ? (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setReceiptBooking(activeBooking);
                    setReceiptOpen(true);
                  }}
                >
                  <Printer className="size-3.5" aria-hidden="true" />
                  Print Ticket
                </Button>
                <Button asChild variant="ghost" size="sm">
                  <Link href={`/dashboard/trips/${activeBooking.tripId}/pos`}>
                    Open POS
                    <ExternalLink className="size-3" aria-hidden="true" />
                  </Link>
                </Button>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setActiveBookingId(null)}
              >
                Done
              </Button>
            </div>
          ) : undefined
        }
      >
        {activeBooking && (() => {
          const activePassengers = activeBooking.passengers.filter(
            (p) => p.status === 'CONFIRMED',
          );
          const checkedSeats = selectedSeatsByBooking[activeBooking.id] ?? [];
          const canModifyTrip =
            activeBooking.tripStatus !== 'CANCELLED' &&
            activeBooking.tripStatus !== 'COMPLETED';

          return (
            <div className="space-y-6 text-xs">
              {/* Summary Info */}
              <div className="grid grid-cols-2 gap-4 rounded-xl bg-zinc-50 p-4">
                <div>
                  <p className="text-[11px] text-zinc-500">Journey</p>
                  <p className="mt-0.5 font-semibold text-zinc-950">
                    {formatCityPair(activeBooking.fromCity, activeBooking.toCity)}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-zinc-500">
                    <span className={IDENTIFIER_TAG_CLASS}>
                      {formatBusPlate(activeBooking.busNumber)}
                    </span>
                    <span>· {formatChannelLabel(activeBooking.channel)}</span>
                  </div>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-zinc-500">Total Paid</p>
                  <p className="mt-0.5 text-base font-semibold text-zinc-950 tabular-nums">
                    {formatCurrency(activeBooking.totalFare, currency)}
                  </p>
                  {Number(activeBooking.refundedAmount) > 0 && (
                    <p className="mt-0.5 text-[11px] text-emerald-700 tabular-nums">
                      Refunded: {formatCurrency(activeBooking.refundedAmount, currency)}
                    </p>
                  )}
                </div>
              </div>

              {/* Passengers List */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-zinc-950">
                    Passengers ({activeBooking.passengers.length})
                  </h2>
                  <Badge dot variant={getBookingStatusVariant(activeBooking.status)}>
                    {formatBookingStatusLabel(activeBooking.status)}
                  </Badge>
                </div>

                <ul className="divide-y divide-zinc-100 border-y border-zinc-100">
                  {activeBooking.passengers.map((pax) => {
                    const isConfirmed = pax.status === 'CONFIRMED';
                    const checked = checkedSeats.includes(pax.seatCode);
                    return (
                      <li
                        key={pax.id}
                        className={cn(
                          'flex items-center justify-between gap-3 py-3',
                          !isConfirmed && 'opacity-50',
                        )}
                      >
                        <div className="flex items-center gap-3">
                          {isConfirmed ? (
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                togglePassengerCheckbox(activeBooking.id, pax.seatCode)
                              }
                              aria-label={`Select seat ${pax.seatCode} (${pax.name}) to cancel`}
                              className="size-4 rounded border-zinc-300 accent-zinc-950"
                            />
                          ) : (
                            <span className="size-4" />
                          )}

                          <div>
                            <div className="flex items-center gap-2">
                              <span
                                className={cn(
                                  'font-semibold text-zinc-950 tabular-nums',
                                  !isConfirmed && 'line-through',
                                )}
                              >
                                {pax.seatCode}
                              </span>
                              <span className="font-medium text-zinc-950">
                                {toDisplayTitle(pax.name)}
                              </span>
                              <span className="text-[11px] text-zinc-400 tabular-nums">
                                {pax.age}
                                {pax.gender.charAt(0)}
                              </span>
                            </div>
                            <p className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                              {pax.phone} · {toDisplayTitle(pax.boardingPoint)} →{' '}
                              {toDisplayTitle(pax.droppingPoint)}
                            </p>
                          </div>
                        </div>

                        {isConfirmed && canModifyTrip ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openShiftDialog(activeBooking, pax)}
                          >
                            <ArrowRightLeft className="size-3" aria-hidden="true" />
                            Move Seat
                          </Button>
                        ) : (
                          <span className="text-[11px] text-zinc-400">
                            {isConfirmed ? 'Trip closed' : 'Cancelled'}
                          </span>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>

              {/* Payment / Refund History */}
              {activeBooking.ledgerEntries.length > 0 && (
                <div className="space-y-2">
                  <h2 className="text-xs font-semibold text-zinc-950">
                    Payment History
                  </h2>
                  <ul className="divide-y divide-zinc-100">
                    {activeBooking.ledgerEntries.map((entry) => (
                      <li
                        key={entry.id}
                        className="flex items-center justify-between py-2 text-[11px]"
                      >
                        <span className="text-zinc-600">
                          {entry.type === 'CREDIT' ? 'Refund' : 'Charge'} ·{' '}
                          <span className={IDENTIFIER_TAG_CLASS}>
                            {entry.referenceId}
                          </span>
                        </span>
                        <span
                          className={cn(
                            'font-semibold tabular-nums',
                            entry.type === 'CREDIT'
                              ? 'text-emerald-700'
                              : 'text-zinc-950',
                          )}
                        >
                          {entry.type === 'CREDIT' ? '+' : ''}
                          {formatCurrency(entry.amount, currency)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Cancellation Actions */}
              {activePassengers.length > 0 && (
                <div className="flex flex-wrap items-center justify-end gap-2 border-t border-zinc-100 pt-4">
                  {checkedSeats.length > 0 && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="border-red-200 text-red-700 hover:bg-red-50"
                      onClick={() => openCancelDialog(activeBooking, checkedSeats)}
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
                        activeBooking,
                        activePassengers.map((p) => p.seatCode),
                      )
                    }
                  >
                    <Ban className="size-3.5" aria-hidden="true" />
                    {activeBooking.status === 'PARTIAL_CANCEL'
                      ? 'Cancel Remaining Seats'
                      : 'Cancel Booking'}
                  </Button>
                </div>
              )}
            </div>
          );
        })()}
      </SlideOverDrawer>

      {/* Cancel Confirmation Dialog */}
      <dialog
        ref={cancelDialogRef}
        closedby="any"
        aria-labelledby="cancel-booking-dialog-title"
        className="m-auto w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/35"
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
            <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
              <h1 id="cancel-booking-dialog-title" className="text-sm font-semibold tracking-[-0.02em]">
                {cancelTarget.isFullRemaining
                  ? 'Cancel Booking'
                  : 'Cancel Selected Seats'}
              </h1>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
                aria-label="Close cancellation dialog"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5 text-xs">
              <div className="space-y-1.5 rounded-xl bg-zinc-50 p-4">
                <span className={IDENTIFIER_TAG_CLASS}>
                  PNR {cancelTarget.booking.pnr}
                </span>
                <p className="text-zinc-600">
                  {formatCityPair(
                    cancelTarget.booking.fromCity,
                    cancelTarget.booking.toCity,
                  )}{' '}
                  · {formatDisplayDate(cancelTarget.booking.travelDate)}
                </p>
                <p className="pt-1 font-medium text-zinc-950 tabular-nums">
                  Seats: {cancelTarget.seatCodes.join(', ')}
                </p>
                <p className="font-medium text-emerald-700 tabular-nums">
                  Refund amount: {formatCurrency(estimatedCancelRefund, currency)}
                </p>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={cancelReasonId}>Reason (Optional)</Label>
                <Input
                  id={cancelReasonId}
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="e.g. Passenger requested refund"
                />
              </div>

              <p className="text-[11px] text-zinc-500">
                This will release the selected seats for booking and record the refund.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                autoFocus
                onClick={() => setCancelTarget(null)}
              >
                Keep Booking
              </Button>
              <Button
                type="submit"
                variant="destructive"
                size="sm"
                disabled={cancelMutation.isPending}
              >
                {cancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancel & Refund'}
              </Button>
            </div>
          </form>
        )}
      </dialog>

      {/* Seat Shift Modal */}
      <dialog
        ref={shiftDialogRef}
        closedby="any"
        aria-labelledby="shift-seat-dialog-title"
        className="m-auto w-full max-w-4xl rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/35"
        onClose={() => {
          setShiftTarget(null);
          setSelectedTargetSeat(null);
        }}
      >
        {shiftTarget && (
          <div>
            <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
              <div>
                <h1 id="shift-seat-dialog-title" className="text-sm font-semibold tracking-[-0.02em]">
                  Move Seat · <span className={IDENTIFIER_TAG_CLASS}>{shiftTarget.booking.pnr}</span>
                </h1>
                <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
                  {toDisplayTitle(shiftTarget.passenger.name)} ({shiftTarget.passenger.gender.toLowerCase()}) · Current seat{' '}
                  <span className="font-semibold text-zinc-950">
                    {shiftTarget.passenger.seatCode}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShiftTarget(null);
                  setSelectedTargetSeat(null);
                }}
                className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
                aria-label="Close move seat dialog"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="max-h-[70vh] space-y-4 overflow-y-auto px-6 py-5">
              {shiftTripDetailQuery.isPending || shiftAvailabilityQuery.isPending ? (
                <div className="py-12 text-center text-xs text-zinc-500">
                  Loading live seat map...
                </div>
              ) : shiftTripDetailQuery.isError || shiftAvailabilityQuery.isError ? (
                <div role="alert" className="rounded-xl bg-red-50 p-4 text-xs text-red-900">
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
                        'flex items-center gap-2 rounded-xl px-4 py-3 text-xs',
                        shiftGenderWarning
                          ? 'bg-red-50 text-red-900'
                          : 'bg-emerald-50 text-emerald-900',
                      )}
                    >
                      {shiftGenderWarning ? (
                        <ShieldAlert className="size-4 shrink-0 text-red-600" aria-hidden="true" />
                      ) : (
                        <ArrowRightLeft className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
                      )}
                      <span>
                        {shiftGenderWarning ? (
                          shiftGenderWarning
                        ) : (
                          <>
                            Move <strong>{shiftTarget.passenger.name}</strong> from{' '}
                            <strong className="tabular-nums">
                              {shiftTarget.passenger.seatCode}
                            </strong>{' '}
                            →{' '}
                            <strong className="tabular-nums">{selectedTargetSeat}</strong>
                          </>
                        )}
                      </span>
                    </div>
                  )}
                </>
              ) : null}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setShiftTarget(null);
                  setSelectedTargetSeat(null);
                }}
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
                {shiftMutation.isPending ? 'Moving Seat...' : 'Confirm Move'}
              </Button>
            </div>
          </div>
        )}
      </dialog>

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
