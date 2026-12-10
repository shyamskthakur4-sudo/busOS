'use client';

import Link from 'next/link';
import { AlertCircle, ArrowLeft, Search, Ticket } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import type { PublicOperatorProfile } from '@/lib/services/operators';
import { SURFACE_CARD_CLASS } from '@/lib/ui-format';
import { cn } from '@/lib/utils';
import { D2cTicketCard } from './d2c-ticket-card';

interface D2cTicketLookupProps {
  operator: PublicOperatorProfile;
  basePath: string;
  initialPnr: string;
  initialPhone: string;
  initialBooking: BookingDetailRecord | null;
  initialError: string | null;
}

export function D2cTicketLookup({
  operator,
  basePath,
  initialPnr,
  initialPhone,
  initialBooking,
  initialError,
}: D2cTicketLookupProps) {
  const [pnr, setPnr] = useState(initialPnr);
  const [phone, setPhone] = useState(initialPhone);
  const [booking, setBooking] = useState<BookingDetailRecord | null>(initialBooking);
  const [error, setError] = useState<string | null>(initialError);
  const [loading, setLoading] = useState(false);

  const pnrRef = useRef<HTMLInputElement>(null);
  const phoneRef = useRef<HTMLInputElement>(null);

  const pnrId = useId();
  const phoneId = useId();
  const homeHref = basePath || '/';

  async function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const trimmedPnr = pnr.trim().toUpperCase();
    const trimmedPhone = phone.trim();

    if (trimmedPnr.length < 3) {
      setError('Enter a valid PNR number (minimum 3 characters).');
      pnrRef.current?.focus();
      return;
    }
    if (trimmedPhone.replace(/\D/g, '').length < 5) {
      setError('Enter the passenger phone number used at booking.');
      phoneRef.current?.focus();
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const qs = new URLSearchParams({
        pnr: trimmedPnr,
        phone: trimmedPhone,
      });
      const res = await fetch(
        `/api/public/book/${encodeURIComponent(operator.slug)}/ticket?${qs.toString()}`,
        { cache: 'no-store' },
      );
      const data = (await res.json()) as {
        booking?: BookingDetailRecord;
        error?: string;
      };
      if (!res.ok || !data.booking) {
        setBooking(null);
        setError(data.error ?? 'No ticket matched that PNR and phone number.');
        return;
      }
      setBooking(data.booking);
    } catch {
      setError('Unable to reach ticket lookup. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="busos-no-print space-y-2">
        <Link
          href={homeHref}
          className="inline-flex h-9 items-center gap-1.5 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-950"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to {operator.name}
        </Link>
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
          Find Your Ticket
        </h1>
        <p className="text-xs text-zinc-500">
          Enter your PNR and mobile number to view, print, or share your boarding pass.
        </p>
      </div>

      <section className={cn(SURFACE_CARD_CLASS, 'busos-no-print rounded-2xl p-6')}>
        <search>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={pnrId}>PNR Number</Label>
                <Input
                  ref={pnrRef}
                  id={pnrId}
                  name="pnr"
                  value={pnr}
                  onChange={(e) => {
                    setPnr(e.target.value.toUpperCase());
                    if (error) setError(null);
                  }}
                  placeholder="BOS7X9K2M1"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                  className="h-10 rounded-lg font-mono text-sm uppercase tracking-wider"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={phoneId}>Mobile Number</Label>
                <Input
                  ref={phoneRef}
                  id={phoneId}
                  name="phone"
                  type="tel"
                  inputMode="numeric"
                  autoComplete="tel"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="9880012345"
                  required
                  className="h-10 rounded-lg text-sm tabular-nums"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl bg-red-50 px-4 py-3 text-xs text-red-900"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex justify-end">
              <Button type="submit" disabled={loading} className="w-full sm:w-auto">
                <Search className="size-4" aria-hidden="true" />
                {loading ? 'Searching...' : 'Find Ticket'}
              </Button>
            </div>
          </form>
        </search>
      </section>

      {booking ? (
        <D2cTicketCard
          booking={booking}
          operatorName={operator.name}
          operatorGstNumber={operator.gstNumber}
          currency={operator.settings.currency ?? 'INR'}
        />
      ) : (
        !error && (
          <div className="busos-no-print flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-200 bg-white/60 px-6 py-10 text-center">
            <Ticket className="size-6 text-zinc-400" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-medium text-zinc-700">
              Your e-ticket will appear here
            </p>
            <p className="mt-1 text-xs text-zinc-500">
              PNR and booking phone number are verified against {operator.name}.
            </p>
          </div>
        )
      )}
    </div>
  );
}
