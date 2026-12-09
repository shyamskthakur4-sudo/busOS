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
      <div className="mx-auto max-w-lg rounded-2xl border border-neutral-200 bg-white p-8 text-center">
        <h1 className="text-xl font-semibold tracking-tight text-neutral-950">
          Storefront Not Found
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          No active bus operator matches{' '}
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs">
            {operatorSlug}
          </code>
          .
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-neutral-950 px-5 text-xs font-medium text-white hover:bg-neutral-800"
        >
          Return to BusOS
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
          <div className="h-16 w-1/2 animate-pulse rounded-2xl bg-neutral-200/70" />
          <div className="h-48 animate-pulse rounded-2xl border border-neutral-200 bg-white" />
        </div>
      }
    >
      <BookTicketLookupContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
