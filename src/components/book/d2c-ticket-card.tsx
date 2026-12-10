'use client';

import { CheckCircle2, MessageCircle, Printer } from 'lucide-react';
import { useEffect } from 'react';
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
  SURFACE_CARD_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
import { cn, formatCurrency } from '@/lib/utils';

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
    <article
      className={cn(
        SURFACE_CARD_CLASS,
        'busos-ticket-printable overflow-hidden rounded-2xl',
      )}
    >
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-100 px-6 py-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <CheckCircle2
              className="size-4 text-emerald-600 busos-no-print"
              aria-hidden="true"
            />
            <span className="text-xs font-medium text-zinc-500">E-Ticket</span>
          </div>
          <h2 className="text-lg font-semibold tracking-[-0.02em] text-zinc-950">
            {operatorName}
          </h2>
          {operatorGstNumber && (
            <p className="text-[11px] text-zinc-400 tabular-nums">
              GSTIN {operatorGstNumber}
            </p>
          )}
        </div>

        <div className="flex flex-col items-end gap-1.5">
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
          <p className="text-xs text-zinc-400 tabular-nums">
            {formatDisplayTimestamp(booking.createdAt)}
          </p>
        </div>
      </div>

      {/* PNR & Journey Summary */}
      <div className="space-y-6 p-6">
        <div className="grid gap-4 rounded-xl bg-zinc-50 p-4 sm:grid-cols-3">
          <div>
            <p className="text-[11px] font-medium text-zinc-500">PNR</p>
            <p className="mt-1">
              <span className="inline-flex items-center rounded-md bg-zinc-950 px-2.5 py-1 font-mono text-sm font-semibold tracking-wider text-white">
                {booking.pnr}
              </span>
            </p>
          </div>
          <div>
            <p className="text-[11px] font-medium text-zinc-500">Journey</p>
            <p className="mt-1 text-sm font-semibold text-zinc-950">
              {formatCityPair(booking.fromCity, booking.toCity)}
            </p>
            {hasDistinctRouteSubtitle(
              booking.routeName,
              booking.fromCity,
              booking.toCity,
            ) && (
              <p className="text-xs text-zinc-500">
                {formatRouteDisplay(booking.routeName)}
              </p>
            )}
          </div>
          <div className="sm:text-right">
            <p className="text-[11px] font-medium text-zinc-500">
              Date &amp; Bus
            </p>
            <p className="mt-1 text-sm font-semibold text-zinc-950 tabular-nums">
              {formatDisplayDate(booking.travelDate)}
            </p>
            <div className="mt-1 flex sm:justify-end">
              <span className={IDENTIFIER_TAG_CLASS}>
                {formatBusPlate(booking.busNumber)}
              </span>
            </div>
          </div>
        </div>

        {/* Passengers */}
        <div className="overflow-x-auto border-y border-zinc-100">
          <table className="w-full text-left text-xs">
            <caption className="visually-hidden">
              Passengers on e-ticket {booking.pnr}
            </caption>
            <thead className="border-b border-zinc-100 text-zinc-500">
              <tr>
                <th scope="col" className="py-3 pr-4 font-medium">
                  Seat
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Passenger
                </th>
                <th scope="col" className="px-4 py-3 font-medium">
                  Boarding → Dropping
                </th>
                <th scope="col" className="py-3 pl-4 text-right font-medium">
                  Status
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {booking.passengers.map((pax) => (
                <tr key={pax.id} className="bg-white">
                  <td className="py-3.5 pr-4 text-sm font-semibold text-zinc-950 tabular-nums">
                    {pax.seatCode}
                  </td>
                  <td className="px-4 py-3.5">
                    <p className="font-medium text-zinc-950">
                      {toDisplayTitle(pax.name)}{' '}
                      <span className="text-zinc-400 tabular-nums">
                        ({pax.age}
                        {pax.gender.charAt(0)})
                      </span>
                    </p>
                    <p className="text-[11px] text-zinc-500 tabular-nums">
                      {pax.phone}
                    </p>
                  </td>
                  <td className="px-4 py-3.5 text-zinc-700">
                    <p className="font-medium text-zinc-950">
                      {toDisplayTitle(pax.boardingPoint)}
                    </p>
                    <p className="text-[11px] text-zinc-500">
                      → {toDisplayTitle(pax.droppingPoint)}
                    </p>
                  </td>
                  <td className="py-3.5 pl-4 text-right">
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

        {/* Fare Breakdown */}
        <div className="space-y-1.5 rounded-xl bg-zinc-50 px-5 py-4 text-xs">
          <div className="flex items-center justify-between text-zinc-500">
            <span>Base Fare</span>
            <span className="tabular-nums">
              {formatCurrency(baseFare, currency)}
            </span>
          </div>
          <div className="flex items-center justify-between text-zinc-500">
            <span>GST</span>
            <span className="tabular-nums">
              {formatCurrency(booking.gstAmount, currency)}
            </span>
          </div>
          <div className="flex items-center justify-between border-t border-zinc-200/70 pt-2 text-sm font-semibold text-zinc-950">
            <span>Total Paid</span>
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
      <div className="busos-no-print flex flex-wrap items-center justify-between gap-3 border-t border-zinc-100 bg-zinc-50/60 px-6 py-4">
        <p className="text-xs text-zinc-500">
          Carry a valid photo ID during boarding.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            onClick={handlePrint}
          >
            <Printer className="size-3.5" aria-hidden="true" />
            Print Ticket
          </Button>
          <Button
            asChild
            className="bg-emerald-700 text-white hover:bg-emerald-800"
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
