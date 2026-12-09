'use client';

import { useRouter } from 'next/navigation';
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  Printer,
  Ticket,
  X,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AgentLedgerStatement } from '@/components/agents/agent-ledger-statement';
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
import type { AgentLedgerStatementResult } from '@/lib/services/agents';
import type { BookingDetailRecord } from '@/lib/services/bookings';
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
        throw new Error(data.error ?? 'Failed to load agent bookings');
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
        throw new Error(data.error ?? 'Failed to cancel agent booking');
      }
      return data.cancellation;
    },
    onSuccess: async (resData) => {
      cancelDialogRef.current?.close();
      setCancelTarget(null);
      setFeedback({
        type: 'success',
        message: `Cancelled PNR ${resData.booking.pnr}. Credited net ${formatCurrency(resData.refundAmount, currency)} back to your wallet (balance: ${formatCurrency(resData.walletBalanceAfter, currency)}).`,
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
    <div className="space-y-6">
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

      {/* Statement (Scoped strictly to agentId) */}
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

      {/* Agent Bookings History & Cancellation */}
      <Card className="border-slate-200 bg-white">
        <CardHeader className="border-b border-slate-100 pb-3">
          <CardTitle className="flex items-center gap-2">
            <Ticket className="size-4 text-slate-900" aria-hidden="true" />
            My Issued Bookings ({bookings.length})
          </CardTitle>
          <CardDescription>
            Bookings issued from your B2B account. Cancelling credits back the exact net wallet
            debit (reversing commission proportionally).
          </CardDescription>
        </CardHeader>

        <CardContent className="p-0">
          {bookings.length === 0 ? (
            <div className="px-6 py-10 text-center text-xs text-slate-500">
              No bookings issued by this agent yet.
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
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      PNR
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Route &amp; Journey
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Seats
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Gross Fare
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Commission
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Net Debited
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {bookings.map((b) => {
                    const activeSeats = b.passengers
                      .filter((p) => p.status === 'CONFIRMED')
                      .map((p) => p.seatCode);
                    const canCancel =
                      b.status !== 'CANCELLED' &&
                      b.tripStatus !== 'COMPLETED' &&
                      b.tripStatus !== 'CANCELLED';

                    return (
                      <tr key={b.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 align-middle">
                          <span className="rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                            {b.pnr}
                          </span>
                          <p className="mt-1 font-mono text-[10px] text-slate-500">
                            {b.travelDate}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <p className="font-semibold text-slate-900">{b.routeName}</p>
                          <p className="text-[11px] text-slate-500">
                            {b.fromCity} → {b.toCity} · {b.busNumber}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-middle font-mono text-slate-800">
                          {activeSeats.length > 0 ? activeSeats.join(', ') : '—'}
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono text-slate-700">
                          {formatCurrency(b.totalFare, currency)}
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono text-emerald-800">
                          {formatCurrency(b.commissionAmount, currency)}
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono font-bold text-slate-900">
                          {formatCurrency(b.netPaidAmount, currency)}
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <Badge
                            variant={
                              b.status === 'CONFIRMED'
                                ? 'available'
                                : b.status === 'PARTIAL_CANCEL'
                                  ? 'locked'
                                  : 'destructive'
                            }
                          >
                            {b.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right align-middle">
                          <div className="inline-flex items-center gap-1.5">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => {
                                setReceiptBooking(b);
                                setReceiptOpen(true);
                              }}
                            >
                              <Printer className="size-3" aria-hidden="true" />
                              Ticket
                            </Button>
                            {canCancel && (
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                className="h-7 px-2 text-[11px]"
                                onClick={() => {
                                  setCancelTarget(b);
                                  cancelDialogRef.current?.showModal();
                                }}
                              >
                                <Ban className="size-3" aria-hidden="true" />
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
        </CardContent>
      </Card>

      {/* Confirm Agent Cancellation Dialog */}
      <dialog
        ref={cancelDialogRef}
        aria-labelledby="agent-cancel-dialog-title"
        closedby="any"
        className="m-auto w-full max-w-md rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40"
        onClose={() => setCancelTarget(null)}
      >
        {cancelTarget && (
          <div className="text-xs">
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
              <h1 id="agent-cancel-dialog-title" className="text-sm font-semibold">
                Cancel Agent Booking · {cancelTarget.pnr}
              </h1>
              <button
                type="button"
                onClick={() => cancelDialogRef.current?.close()}
                className="rounded p-1 text-slate-500 hover:bg-slate-100"
                aria-label="Close dialog"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="space-y-3 px-5 py-4">
              <p className="text-slate-600">
                Cancelling all active seats on PNR{' '}
                <strong className="font-mono text-slate-900">{cancelTarget.pnr}</strong>{' '}
                will release the seats and post an atomic{' '}
                <code className="font-mono">CREDIT</code> refund of the exact remaining net
                wallet debit:
              </p>
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-3">
                <div className="flex items-center justify-between text-emerald-950">
                  <span>Net Wallet Refund:</span>
                  <span className="font-mono text-sm font-bold">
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
                type="button"
                variant="destructive"
                size="sm"
                disabled={cancelMutation.isPending}
                onClick={() => cancelMutation.mutate(cancelTarget.id)}
              >
                {cancelMutation.isPending ? 'Cancelling...' : 'Confirm Cancel & Refund'}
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
