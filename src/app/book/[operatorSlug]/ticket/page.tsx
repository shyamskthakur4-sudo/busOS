import { headers } from 'next/headers';
import Link from 'next/link';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { D2cTicketLookup } from '@/components/book/d2c-ticket-lookup';
import { lookupPublicTicket } from '@/lib/services';
import { getCachedPublicOperatorBySlug } from '@/lib/services/public-cache';
import type { BookingDetailRecord } from '@/lib/services/bookings';

async function BookTicketLookupContent({
  params,
  searchParams,
}: {
  params: Promise<{ operatorSlug: string }>;
  searchParams: Promise<{ pnr?: string; phone?: string }>;
}) {
  await connection();
  const [{ operatorSlug }, sp, headerList] = await Promise.all([
    params,
    searchParams,
    headers(),
  ]);

  const operator = await getCachedPublicOperatorBySlug(operatorSlug);
  if (!operator) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-black/[0.06] bg-white p-8 text-center shadow-[0_1px_2px_rgba(0,0,0,0.04),0_4px_12px_rgba(0,0,0,0.02)]">
        <h1 className="text-xl font-semibold tracking-[-0.02em] text-zinc-950">
          Storefront Not Found
        </h1>
        <p className="mt-2 text-sm text-zinc-600">
          We couldn&apos;t find an active bus storefront for{' '}
          <span className="font-medium text-zinc-950">{operatorSlug}</span>.
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex h-9 items-center rounded-lg bg-zinc-950 px-4 text-sm font-medium text-white shadow-xs transition-all hover:bg-zinc-800 active:scale-[0.99]"
        >
          Return Home
        </Link>
      </div>
    );
  }

  const subdomainSlug = headerList.get('x-busos-subdomain-slug');
  const isSubdomain = Boolean(
    subdomainSlug && subdomainSlug.toLowerCase() === operator.slug.toLowerCase(),
  );
  const basePath = isSubdomain ? '' : `/book/${operator.slug}`;

  const initialPnr = sp.pnr?.trim().toUpperCase() ?? '';
  const initialPhone = sp.phone?.trim() ?? '';

  let initialBooking: BookingDetailRecord | null = null;
  let initialError: string | null = null;

  if (initialPnr && initialPhone) {
    try {
      initialBooking = await lookupPublicTicket({
        operatorId: operator.id,
        query: { pnr: initialPnr, phone: initialPhone },
      });
      if (!initialBooking) {
        initialError = 'No ticket matched that PNR and phone number.';
      }
    } catch (err) {
      initialError =
        err instanceof Error ? err.message : 'Unable to lookup ticket';
    }
  }

  return (
    <D2cTicketLookup
      key={operator.id}
      operator={operator}
      basePath={basePath}
      initialPnr={initialPnr}
      initialPhone={initialPhone}
      initialBooking={initialBooking}
      initialError={initialError}
    />
  );
}

export default function BookTicketLookupPage({
  params,
  searchParams,
}: {
  params: Promise<{ operatorSlug: string }>;
  searchParams: Promise<{ pnr?: string; phone?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-2xl space-y-5">
          <div className="h-16 w-1/2 animate-pulse rounded-2xl bg-zinc-200/70" />
          <div className="h-48 animate-pulse rounded-2xl border border-black/[0.06] bg-white" />
        </div>
      }
    >
      <BookTicketLookupContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
