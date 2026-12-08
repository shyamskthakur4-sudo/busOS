'use client';

import { CheckCircle2, MessageCircle, Printer, X } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buildWhatsAppTicketUrl } from '@/lib/pos/receipt';
import type { BookingDetailRecord } from '@/lib/services/bookings';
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
      aria-labelledby="ticket-receipt-dialog-title"
      className="m-auto w-full max-w-xl rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40"
      onClose={onClose}
    >
      {booking && (
        <div className="busos-ticket-printable">
          {/* Header */}
          <div className="flex items-start justify-between border-b border-slate-200 bg-slate-50 px-5 py-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <CheckCircle2
                  className="size-4 text-emerald-700 busos-no-print"
                  aria-hidden="true"
                />
                <h1 id="ticket-receipt-dialog-title" className="text-sm font-semibold text-slate-900">
                  {operatorName} — E-Ticket Receipt
                </h1>
              </div>
              {operatorGstNumber && (
                <p className="font-mono text-[11px] text-slate-500">
                  GSTIN: {operatorGstNumber}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Badge
                variant={
                  booking.status === 'CONFIRMED'
                    ? 'available'
                    : booking.status === 'PARTIAL_CANCEL'
                      ? 'locked'
                      : 'destructive'
                }
              >
                {booking.status}
              </Badge>
              <button
                type="button"
                onClick={onClose}
                className="busos-no-print rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
                aria-label="Close ticket receipt"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
          </div>

          {/* Ticket Body */}
          <div className="space-y-4 px-5 py-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
              <div>
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  PNR Number
                </p>
                <p className="font-mono text-lg font-bold tracking-wider text-slate-900">
                  {booking.pnr}
                </p>
              </div>
              <div className="text-right">
                <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                  Travel Date &amp; Coach
                </p>
                <p className="font-mono font-semibold text-slate-900">
                  {booking.travelDate} · {booking.busNumber}
                </p>
              </div>
            </div>

            <div className="grid gap-3 rounded-md border border-slate-200 p-3.5 sm:grid-cols-2">
              <div>
                <p className="text-[11px] text-slate-500">Route</p>
                <p className="font-semibold text-slate-900">{booking.routeName}</p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Journey Segment</p>
                <p className="font-semibold text-slate-900">
                  {booking.fromCity} → {booking.toCity}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Issued By</p>
                <p className="text-slate-800">
                  {booking.bookedByUserName} ({booking.channel})
                </p>
              </div>
              <div>
                <p className="text-[11px] text-slate-500">Issued Timestamp</p>
                <p className="font-mono text-slate-700">
                  {new Date(booking.createdAt).toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            {/* Passengers Table */}
            <div className="overflow-hidden rounded-md border border-slate-200">
              <table className="w-full text-left text-xs">
                <caption className="visually-hidden">
                  Passengers on ticket {booking.pnr}
                </caption>
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Seat
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Passenger
                    </th>
                    <th scope="col" className="px-3 py-2 font-semibold">
                      Boarding → Dropping
                    </th>
                    <th scope="col" className="px-3 py-2 text-right font-semibold">
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {booking.passengers.map((pax) => (
                    <tr key={pax.id}>
                      <td className="px-3 py-2 font-mono font-bold text-slate-900">
                        {pax.seatCode}
                      </td>
                      <td className="px-3 py-2">
                        <p className="font-medium text-slate-900">
                          {pax.name} ({pax.age}
                          {pax.gender.charAt(0)})
                        </p>
                        <p className="font-mono text-[11px] text-slate-500">
                          {pax.phone}
                        </p>
                      </td>
                      <td className="px-3 py-2 text-slate-700">
                        <p>{pax.boardingPoint}</p>
                        <p className="text-[11px] text-slate-500">→ {pax.droppingPoint}</p>
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Badge
                          variant={pax.status === 'CONFIRMED' ? 'available' : 'destructive'}
                          className="text-[10px]"
                        >
                          {pax.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Fare Summary */}
            <div className="space-y-1.5 rounded-md border border-slate-200 bg-slate-50 px-4 py-3">
              <div className="flex items-center justify-between text-slate-600">
                <span>Base Fare</span>
                <span className="font-mono">{formatCurrency(baseFare, currency)}</span>
              </div>
              <div className="flex items-center justify-between text-slate-600">
                <span>GST</span>
                <span className="font-mono">
                  {formatCurrency(booking.gstAmount, currency)}
                </span>
              </div>
              <div className="flex items-center justify-between border-t border-slate-200 pt-1.5 text-sm font-semibold text-slate-900">
                <span>Total Fare</span>
                <span className="font-mono">
                  {formatCurrency(booking.totalFare, currency)}
                </span>
              </div>
              {Number(booking.refundedAmount) > 0 && (
                <div className="flex items-center justify-between text-emerald-800">
                  <span>Refunded (CREDIT Ledger)</span>
                  <span className="font-mono font-semibold">
                    -{formatCurrency(booking.refundedAmount, currency)}
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="busos-no-print flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handlePrint}>
                <Printer className="size-3.5" aria-hidden="true" />
                Print Ticket
              </Button>
              <Button asChild size="sm" className="bg-emerald-700 text-white hover:bg-emerald-800">
                <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="size-3.5" aria-hidden="true" />
                  Share on WhatsApp
                </a>
              </Button>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={onClose} autoFocus>
              Done
            </Button>
          </div>
        </div>
      )}
    </dialog>
  );
}
