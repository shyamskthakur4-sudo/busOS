'use client';

import Link from 'next/link';
import { AlertCircle, ArrowLeft, Search, Ticket } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import type { PublicOperatorProfile } from '@/lib/services/operators';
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
      setError('Unable to reach booking lookup service. Please try again.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="busos-no-print space-y-2">
        <Link
          href={homeHref}
          className="inline-flex min-h-10 items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-950"
        >
          <ArrowLeft className="size-3.5" aria-hidden="true" />
          Back to {operator.name} Booking
        </Link>
        <h1 className="text-2xl font-semibold tracking-tight text-neutral-950 sm:text-3xl">
          Retrieve Your E-Ticket
        </h1>
        <p className="text-sm text-neutral-600">
          Enter your PNR reference and the passenger mobile number to view, print,
          or share your ticket on WhatsApp.
        </p>
      </div>

      <section className="busos-no-print rounded-2xl border border-neutral-200/90 bg-white p-5 shadow-[0_1px_4px_rgba(10,10,11,0.03)] sm:p-6">
        <search>
          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor={pnrId} className="text-xs font-medium text-neutral-700">
                  PNR Number
                </Label>
                <Input
                  ref={pnrRef}
                  id={pnrId}
                  name="pnr"
                  value={pnr}
                  onChange={(e) => {
                    setPnr(e.target.value.toUpperCase());
                    if (error) setError(null);
                  }}
                  placeholder="e.g. BOS7X9K2M1"
                  autoCorrect="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                  className="min-h-12 rounded-xl border-neutral-200 bg-[#FBFBFA] font-mono text-base uppercase tracking-wider text-neutral-950 sm:text-sm"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={phoneId} className="text-xs font-medium text-neutral-700">
                  Passenger Phone
                </Label>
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
                  placeholder="e.g. 9880012345"
                  required
                  className="min-h-12 rounded-xl border-neutral-200 bg-[#FBFBFA] font-mono text-base text-neutral-950 sm:text-sm"
                />
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-900"
              >
                <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-700" aria-hidden="true" />
                <span>{error}</span>
              </div>
            )}

            <Button
              type="submit"
              disabled={loading}
              className="min-h-12 w-full rounded-xl bg-neutral-950 text-sm font-medium text-white hover:bg-neutral-800"
            >
              <Search className="size-4" aria-hidden="true" />
              {loading ? 'Looking up ticket...' : 'Find E-Ticket'}
            </Button>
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
          <div className="busos-no-print flex flex-col items-center justify-center rounded-2xl border border-dashed border-neutral-200 bg-white/60 px-6 py-10 text-center">
            <Ticket className="size-6 text-neutral-400" aria-hidden="true" />
            <p className="mt-2.5 text-sm font-medium text-neutral-700">
              Your digital boarding pass appears here
            </p>
            <p className="mt-1 text-xs text-neutral-500">
              Both PNR and matching booking phone number are verified against {operator.name} records.
            </p>
          </div>
        )
      )}
    </div>
  );
}
