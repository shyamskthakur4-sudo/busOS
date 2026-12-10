'use client';

import { CheckCircle2, MessageCircle, Printer, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buildWhatsAppTicketUrl } from '@/lib/pos/receipt';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import {
  formatBusPlate,
  formatCityPair,
  formatDisplayDate,
  formatDisplayTimestamp,
  formatRouteDisplay,
  hasDistinctRouteSubtitle,
  IDENTIFIER_TAG_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
import { formatCurrency } from '@/lib/utils';

interface TicketReceiptDialogProps {
  open: boolean;
  booking: BookingDetailRecord | null;
  operatorName: string;
  operatorGstNumber?: string | null;
  currency?: string;
  onClose: () => void;
}

export function TicketReceiptDialog({
  open,
  booking,
  operatorName,
  operatorGstNumber,
  currency = 'INR',
  onClose,
}: TicketReceiptDialogProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (open && booking) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [open, booking]);

  useEffect(() => {
    const handleAfterPrint = () => {
      document.body.classList.remove('busos-print-ticket');
    };
    window.addEventListener('afterprint', handleAfterPrint);
    return () => {
      window.removeEventListener('afterprint', handleAfterPrint);
      document.body.classList.remove('busos-print-ticket');
    };
  }, []);

  function handlePrint() {
    document.body.classList.add('busos-print-ticket');
    window.print();
    setTimeout(() => {
      document.body.classList.remove('busos-print-ticket');
    }, 500);
  }

  const totalMinor = booking ? Math.round(Number(booking.totalFare) * 100) : 0;
  const gstMinor = booking ? Math.round(Number(booking.gstAmount) * 100) : 0;
  const baseFare = ((totalMinor - gstMinor) / 100).toFixed(2);
  const whatsappUrl = booking
    ? buildWhatsAppTicketUrl(booking, operatorName, currency)
    : '#';

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby="ticket-receipt-dialog-title"
      className="m-auto w-full max-w-xl rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/35"
      onClose={onClose}
    >
      {booking && (
        <div className="busos-ticket-printable">
          {/* Header */}
          <div className="flex items-start justify-between border-b border-zinc-100 px-6 py-5">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className="size-4 text-emerald-600 busos-no-print"
                  aria-hidden="true"
                />
                <h1
                  id="ticket-receipt-dialog-title"
                  className="text-sm font-semibold tracking-[-0.02em] text-zinc-950"
                >
                  {operatorName} · Ticket Receipt
                </h1>
              </div>
              {operatorGstNumber && (
                <p className="text-[11px] text-zinc-500 tabular-nums">
                  GSTIN {operatorGstNumber}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Badge
                dot
                variant={
                  booking.status === 'CONFIRMED'
                    ? 'available'
                    : booking.status === 'PARTIAL_CANCEL'
                      ? 'locked'
                      : 'destructive'
                }
              >
                {booking.status === 'CONFIRMED'
                  ? 'Confirmed'
                  : booking.status === 'PARTIAL_CANCEL'
                    ? 'Partial Cancel'
                    : 'Cancelled'}
              </Badge>
              <button
                type="button"
                onClick={onClose}
                className="busos-no-print cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
                aria-label="Close ticket receipt"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Ticket Body */}
          <div className="space-y-5 px-6 py-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-zinc-50 px-4 py-3.5">
              <div>
                <p className="text-[11px] font-medium text-zinc-500">PNR</p>
                <p className="mt-1">
                  <span className="inline-flex items-center rounded-md bg-zinc-950 px-2.5 py-1 font-mono text-sm font-semibold tracking-wider text-white">
                    {booking.pnr}
                  </span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-medium text-zinc-500">
                  Travel Date &amp; Coach
                </p>
                <div className="mt-1 flex items-center justify-end gap-2">
                  <span className="font-semibold text-zinc-950 tabular-nums">
                    {formatDisplayDate(booking.travelDate)}
                  </span>
                  <span className={IDENTIFIER_TAG_CLASS}>
                    {formatBusPlate(booking.busNumber)}
                  </span>
                </div>
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <p className="text-[11px] text-zinc-500">Journey</p>
                <p className="mt-0.5 font-semibold text-zinc-950">
                  {formatCityPair(booking.fromCity, booking.toCity)}
                </p>
                {hasDistinctRouteSubtitle(
                  booking.routeName,
                  booking.fromCity,
                  booking.toCity,
                ) && (
                  <p className="text-[11px] text-zinc-500">
                    {formatRouteDisplay(booking.routeName)}
                  </p>
                )}
              </div>
              <div>
                <p className="text-[11px] text-zinc-500">Issued</p>
                <p className="mt-0.5 text-zinc-700">
                  {toDisplayTitle(booking.bookedByUserName)} ·{' '}
                  <span className="text-zinc-500 tabular-nums">
                    {formatDisplayTimestamp(booking.createdAt)}
                  </span>
                </p>
              </div>
            </div>

            {/* Passengers Table */}
            <div className="overflow-hidden border-y border-zinc-100">
              <table className="w-full text-left text-xs">
                <caption className="visually-hidden">
                  Passengers on ticket {booking.pnr}
                </caption>
                <thead className="border-b border-zinc-100 text-zinc-500">
                  <tr>
                    <th scope="col" className="py-2.5 pr-3 font-medium">
                      Seat
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Passenger
                    </th>
                    <th scope="col" className="px-3 py-2.5 font-medium">
                      Boarding → Dropping
                    </th>
                    <th scope="col" className="py-2.5 pl-3 text-right font-medium">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {booking.passengers.map((pax) => (
                    <tr key={pax.id}>
                      <td className="py-2.5 pr-3 font-semibold text-zinc-950 tabular-nums">
                        {pax.seatCode}
                      </td>
                      <td className="px-3 py-2.5">
                        <p className="font-medium text-zinc-950">
                          {toDisplayTitle(pax.name)} ({pax.age}
                          {pax.gender.charAt(0)})
                        </p>
                        <p className="text-[11px] text-zinc-500 tabular-nums">
                          {pax.phone}
                        </p>
                      </td>
                      <td className="px-3 py-2.5 text-zinc-700">
                        <p>{toDisplayTitle(pax.boardingPoint)}</p>
                        <p className="text-[11px] text-zinc-500">
                          → {toDisplayTitle(pax.droppingPoint)}
                        </p>
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <Badge
                          dot
                          variant={pax.status === 'CONFIRMED' ? 'available' : 'destructive'}
                        >
                          {pax.status === 'CONFIRMED' ? 'Confirmed' : 'Cancelled'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Fare Summary */}
            <div className="space-y-1.5 rounded-xl bg-zinc-50 px-4 py-3.5">
              <div className="flex items-center justify-between text-zinc-600">
                <span>Base Fare</span>
                <span className="tabular-nums">
                  {formatCurrency(baseFare, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between text-zinc-600">
                <span>GST</span>
                <span className="tabular-nums">
                  {formatCurrency(booking.gstAmount, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-zinc-200/70 pt-2 text-sm font-semibold text-zinc-950">
                <span>Total Fare</span>
                <span className="tabular-nums">
                  {formatCurrency(booking.totalFare, currency)}
                </span>
              </div>
              {Number(booking.refundedAmount) > 0 && (
                <div className="flex items-center justify-between text-emerald-700">
                  <span>Refunded</span>
                  <span className="font-semibold tabular-nums">
                    -{formatCurrency(booking.refundedAmount, currency)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="busos-no-print flex flex-wrap items-center justify-between gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handlePrint}>
                <Printer className="size-3.5" aria-hidden="true" />
                Print Ticket
              </Button>
              <Button
                asChild
                size="sm"
                className="bg-emerald-700 text-white hover:bg-emerald-800"
              >
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-3.5" aria-hidden="true" />
                  Share on WhatsApp
                </a>
              </Button>
            </div>
            <Button type="button" variant="ghost" size="sm" onClick={onClose} autoFocus>
              Done
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
