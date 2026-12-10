'use client';

import { useRouter } from 'next/navigation';
import { AlertCircle, Ban, CheckCircle2, Printer, X } from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AgentLedgerStatement } from '@/components/agents/agent-ledger-statement';
import { TicketReceiptDialog } from '@/components/pos/ticket-receipt-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import type { AgentLedgerStatementResult } from '@/lib/services/agents';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import {
  formatBusPlate,
  formatCityPair,
  formatDisplayDate,
  IDENTIFIER_TAG_CLASS,
  SURFACE_CARD_CLASS,
} from '@/lib/ui-format';
import { cn, formatCurrency } from '@/lib/utils';

interface AgentSelfLedgerProps {
  operatorId: string;
  operatorName: string;
  operatorGstNumber: string | null;
  currency: string;
  agentId: string;
  initialStatement: AgentLedgerStatementResult;
  initialBookings: BookingDetailRecord[];
}

export function AgentSelfLedger({
  operatorId,
  operatorName,
  operatorGstNumber,
  currency,
  agentId,
  initialStatement,
  initialBookings,
}: AgentSelfLedgerProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  const cancelDialogRef = useRef<HTMLDialogElement>(null);
  const [cancelTarget, setCancelTarget] = useState<BookingDetailRecord | null>(null);
  const [receiptBooking, setReceiptBooking] =
    useState<BookingDetailRecord | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useLayoutEffect(() => {
    const cancelDlg = cancelDialogRef.current;
    return () => {
      cancelDlg?.close();
      setFeedback(null);
      setReceiptOpen(false);
    };
  }, []);

  const bookingsQuery = useQuery<BookingDetailRecord[]>({
    queryKey: ['agent-own-bookings', operatorId, agentId],
    queryFn: async () => {
      const res = await fetch('/api/agent/bookings?limit=50', {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        bookings?: BookingDetailRecord[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to load bookings');
      }
      return data.bookings ?? [];
    },
    initialData: initialBookings,
    staleTime: 5_000,
  });

  const cancelMutation = useMutation({
    mutationFn: async (bookingId: string) => {
      const res = await fetch(`/api/agent/bookings/${bookingId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Agent portal cancellation' }),
      });
      const data = (await res.json()) as {
        cancellation?: {
          booking: { pnr: string };
          refundAmount: string;
          walletBalanceAfter: string;
        };
        error?: string;
      };
      if (!res.ok || !data.cancellation) {
        throw new Error(data.error ?? 'Failed to cancel booking');
      }
      return data.cancellation;
    },
    onSuccess: async (resData) => {
      cancelDialogRef.current?.close();
      setCancelTarget(null);
      setFeedback({
        type: 'success',
        message: `Cancelled PNR ${resData.booking.pnr}. Refunded ${formatCurrency(resData.refundAmount, currency)} to wallet.`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['agent-own-bookings', operatorId, agentId] }),
        queryClient.invalidateQueries({ queryKey: ['agent-ledger', operatorId, agentId] }),
        queryClient.invalidateQueries({ queryKey: ['agent-profile'] }),
      ]);
      router.refresh();
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Cancellation failed',
      });
    },
  });

  const bookings = bookingsQuery.data ?? [];

  return (
    <div className="space-y-8">
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={cn(
            'mx-auto flex max-w-6xl items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs font-medium',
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

      <AgentLedgerStatement
        mode="agent"
        operatorId={operatorId}
        operatorName={operatorName}
        operatorGstNumber={operatorGstNumber}
        currency={currency}
        initialStatement={initialStatement}
        backHref="/agent/book"
        backLabel="Book Seats"
      />

      {/* Issued Bookings History */}
      <div className={cn(SURFACE_CARD_CLASS, 'mx-auto max-w-6xl overflow-hidden')}>
        <div className="border-b border-zinc-100 px-6 py-4">
          <h2 className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
            Issued Bookings ({bookings.length})
          </h2>
        </div>

        {bookings.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-zinc-500">
            No bookings issued yet.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="agent-bookings-table-caption"
            className="overflow-x-auto"
          >
            <table className="w-full text-left text-xs">
              <caption id="agent-bookings-table-caption" className="visually-hidden">
                Bookings issued by {initialStatement.agent.fullName}
              </caption>
              <thead className="border-b border-zinc-100 text-zinc-500">
                <tr>
                  <th scope="col" className="px-6 py-3.5 font-medium">
                    PNR
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Journey
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Seats
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Gross
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Comm
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Net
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
                {bookings.map((b) => {
                  const activeSeats = b.passengers
                    .filter((p) => p.status === 'CONFIRMED')
                    .map((p) => p.seatCode);
                  const canCancel =
                    b.status !== 'CANCELLED' &&
                    b.tripStatus !== 'COMPLETED' &&
                    b.tripStatus !== 'CANCELLED';

                  return (
                    <tr key={b.id} className="hover:bg-zinc-50/70">
                      <td className="px-6 py-3.5 align-middle">
                        <span className={IDENTIFIER_TAG_CLASS}>{b.pnr}</span>
                        <p className="mt-1 text-[11px] text-zinc-500 tabular-nums">
                          {formatDisplayDate(b.travelDate)}
                        </p>
                      </td>
                      <td className="px-4 py-3.5 align-middle">
                        <p className="font-semibold text-zinc-950">
                          {formatCityPair(b.fromCity, b.toCity)}
                        </p>
                        <div className="mt-1">
                          <span className={IDENTIFIER_TAG_CLASS}>
                            {formatBusPlate(b.busNumber)}
                          </span>
                        </div>
                      </td>
                      <td className="px-4 py-3.5 align-middle font-medium text-zinc-700 tabular-nums">
                        {activeSeats.length > 0 ? activeSeats.join(', ') : '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right align-middle text-zinc-600 tabular-nums">
                        {formatCurrency(b.totalFare, currency)}
                      </td>
                      <td className="px-4 py-3.5 text-right align-middle text-emerald-700 tabular-nums">
                        {formatCurrency(b.commissionAmount, currency)}
                      </td>
                      <td className="px-4 py-3.5 text-right align-middle font-semibold text-zinc-950 tabular-nums">
                        {formatCurrency(b.netPaidAmount, currency)}
                      </td>
                      <td className="px-4 py-3.5 align-middle">
                        <Badge
                          dot
                          variant={
                            b.status === 'CONFIRMED'
                              ? 'available'
                              : b.status === 'PARTIAL_CANCEL'
                                ? 'locked'
                                : 'destructive'
                          }
                        >
                          {b.status === 'CONFIRMED'
                            ? 'Confirmed'
                            : b.status === 'PARTIAL_CANCEL'
                              ? 'Partial Cancel'
                              : 'Cancelled'}
                        </Badge>
                      </td>
                      <td className="px-6 py-3.5 text-right align-middle">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setReceiptBooking(b);
                              setReceiptOpen(true);
                            }}
                          >
                            <Printer className="size-3.5" aria-hidden="true" />
                            Ticket
                          </Button>
                          {canCancel && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-red-600 hover:bg-red-50 hover:text-red-700"
                              onClick={() => {
                                setCancelTarget(b);
                                cancelDialogRef.current?.showModal();
                              }}
                            >
                              <Ban className="size-3.5" aria-hidden="true" />
                              Cancel
                            </Button>
                          )}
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

      {/* Cancel Dialog */}
      <dialog
        ref={cancelDialogRef}
        closedby="any"
        aria-labelledby="agent-cancel-dialog-title"
        className="m-auto w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/35"
        onClose={() => setCancelTarget(null)}
      >
        {cancelTarget && (
          <div className="text-xs">
            <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
              <h1 id="agent-cancel-dialog-title" className="text-sm font-semibold tracking-[-0.02em]">
                Cancel Booking · <span className={IDENTIFIER_TAG_CLASS}>{cancelTarget.pnr}</span>
              </h1>
              <button
                type="button"
                onClick={() => cancelDialogRef.current?.close()}
                className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100"
                aria-label="Close dialog"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-4 px-6 py-5">
              <p className="text-zinc-600">
                Cancelling{' '}
                <span className={IDENTIFIER_TAG_CLASS}>{cancelTarget.pnr}</span>{' '}
                will release all active seats and refund the net amount to your wallet:
              </p>
              <div className="flex items-center justify-between rounded-xl bg-emerald-50 px-4 py-3 text-emerald-900">
                <span>Wallet Refund</span>
                <span className="text-sm font-semibold tabular-nums">
                  {formatCurrency(
                    Math.max(
                      0,
                      Number(cancelTarget.netPaidAmount) -
                        Number(cancelTarget.refundedAmount),
                    ),
                    currency,
                  )}
                </span>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                autoFocus
                onClick={() => cancelDialogRef.current?.close()}
              >
                Keep Booking
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(cancelTarget.id)}
              >
                {cancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancel'}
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
