'use client';

import { CheckCircle2, MessageCircle, Printer } from 'lucide-react';
import { useEffect } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { buildWhatsAppTicketUrl } from '@/lib/pos/receipt';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import { formatCurrency } from '@/lib/utils';

interface D2cTicketCardProps {
  booking: BookingDetailRecord;
  operatorName: string;
  operatorGstNumber?: string | null;
  currency?: string;
}

export function D2cTicketCard({
  booking,
  operatorName,
  operatorGstNumber,
  currency = 'INR',
}: D2cTicketCardProps) {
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

  const totalMinor = Math.round(Number(booking.totalFare) * 100);
  const gstMinor = Math.round(Number(booking.gstAmount) * 100);
  const baseFare = ((totalMinor - gstMinor) / 100).toFixed(2);
  const whatsappUrl = buildWhatsAppTicketUrl(booking, operatorName, currency);

  return (
    <article className="busos-ticket-printable overflow-hidden rounded-2xl border border-neutral-200/90 bg-white shadow-[0_2px_12px_rgba(10,10,11,0.04)]">
      {/* Top Band */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-neutral-200/80 bg-neutral-50/70 px-6 py-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CheckCircle2
              className="size-4 text-emerald-700 busos-no-print"
              aria-hidden="true"
            />
            <span className="text-xs font-medium uppercase tracking-widest text-neutral-500">
              Confirmed E-Ticket
            </span>
          </div>
          <h2 className="text-lg font-semibold tracking-tight text-neutral-950">
            {operatorName}
          </h2>
          {operatorGstNumber && (
            <p className="font-mono text-[11px] text-neutral-500">
              GSTIN {operatorGstNumber}
            </p>
          )}
        </div>

        <div className="flex flex-col items-end gap-1.5">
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
          <p className="font-mono text-xs text-neutral-500 tabular-nums">
            {new Date(booking.createdAt).toLocaleString('en-IN')}
          </p>
        </div>
      </div>

      {/* PNR & Journey Summary */}
      <div className="space-y-6 p-6">
        <div className="grid gap-4 rounded-xl border border-neutral-200/80 bg-[#FBFBFA] p-4 sm:grid-cols-3">
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
              PNR Reference
            </p>
            <p className="mt-1 font-mono text-xl font-bold tracking-wider text-neutral-950 tabular-nums">
              {booking.pnr}
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
              Journey
            </p>
            <p className="mt-1 text-sm font-semibold text-neutral-950">
              {booking.fromCity} → {booking.toCity}
            </p>
            <p className="text-xs text-neutral-500">{booking.routeName}</p>
          </div>
          <div className="sm:text-right">
            <p className="text-[11px] font-medium uppercase tracking-wider text-neutral-500">
              Travel Date &amp; Coach
            </p>
            <p className="mt-1 font-mono text-sm font-semibold text-neutral-950 tabular-nums">
              {booking.travelDate}
            </p>
            <p className="font-mono text-xs text-neutral-600">{booking.busNumber}</p>
          </div>
        </div>

        {/* Passengers */}
        <div className="overflow-x-auto rounded-xl border border-neutral-200/80">
          <table className="w-full text-left text-xs">
            <caption className="visually-hidden">
              Passengers on e-ticket {booking.pnr}
            </caption>
            <thead className="border-b border-neutral-200/80 bg-neutral-50/70 text-neutral-600">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium">
                  Seat
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Passenger
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Boarding &amp; Dropping
                </th>
                <th scope="col" className="px-4 py-3 text-right font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-200/70">
              {booking.passengers.map((pax) => (
                <tr key={pax.id} className="bg-white">
                  <td className="px-4 py-3 font-mono text-sm font-semibold text-neutral-950">
                    {pax.seatCode}
                  </td>
                  <td className="px-4 py-3">
                    <p className="font-medium text-neutral-950">
                      {pax.name}{' '}
                      <span className="text-neutral-500">
                        ({pax.age}
                        {pax.gender.charAt(0)})
                      </span>
                    </p>
                    <p className="font-mono text-[11px] text-neutral-500 tabular-nums">
                      {pax.phone}
                    </p>
                  </td>
                  <td className="px-4 py-3 text-neutral-700">
                    <p className="font-medium text-neutral-900">{pax.boardingPoint}</p>
                    <p className="text-[11px] text-neutral-500">→ {pax.droppingPoint}</p>
                  </td>
                  <td className="px-4 py-3 text-right">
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

        {/* Fare Breakdown */}
        <div className="space-y-2 rounded-xl border border-neutral-200/80 bg-[#FBFBFA] px-5 py-4 text-xs">
          <div className="flex items-center justify-between text-neutral-600">
            <span>Base Fare</span>
            <span className="font-mono tabular-nums">
              {formatCurrency(baseFare, currency)}
            </span>
          </div>
          <div className="flex items-center justify-between text-neutral-600">
            <span>GST</span>
            <span className="font-mono tabular-nums">
              {formatCurrency(booking.gstAmount, currency)}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-neutral-200 pt-2.5 text-sm font-semibold text-neutral-950">
            <span>Total Paid ({booking.channel})</span>
            <span className="font-mono tabular-nums">
              {formatCurrency(booking.totalFare, currency)}
            </span>
          </div>
          {Number(booking.refundedAmount) > 0 && (
            <div className="flex items-center justify-between text-emerald-800">
              <span>Refunded</span>
              <span className="font-mono font-semibold tabular-nums">
                -{formatCurrency(booking.refundedAmount, currency)}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Actions */}
      <div className="busos-no-print flex flex-wrap items-center justify-between gap-3 border-t border-neutral-200/80 bg-neutral-50/60 px-6 py-4">
        <p className="text-xs text-neutral-500">
          Carry a valid government photo ID during boarding.
        </p>
        <div className="flex flex-wrap items-center gap-2.5">
          <Button
            type="button"
            variant="outline"
            className="min-h-11 rounded-xl border-neutral-300 bg-white px-4 text-xs font-medium text-neutral-900 hover:bg-neutral-50"
            onClick={handlePrint}
          >
            <Printer className="size-3.5" aria-hidden="true" />
            Print E-Ticket
          </Button>
          <Button
            asChild
            className="min-h-11 rounded-xl bg-emerald-700 px-4 text-xs font-medium text-white hover:bg-emerald-800"
          >
            <a href={whatsappUrl} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="size-3.5" aria-hidden="true" />
              Share on WhatsApp
            </a>
          </Button>
        </div>
      </div>
    </article>
  );
}
