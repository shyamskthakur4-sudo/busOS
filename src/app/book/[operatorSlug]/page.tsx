import { headers } from 'next/headers';
import Link from 'next/link';
import { Suspense } from 'react';
import { connection } from 'next/server';
import { D2cStorefront } from '@/components/book/d2c-storefront';
import {
  searchSegmentTrips,
  type SegmentTripSearchItem,
} from '@/lib/services';
import { getCachedD2cStorefrontCatalog } from '@/lib/services/public-cache';

async function BookStorefrontContent({
  params,
  searchParams,
}: {
  params: Promise<{ operatorSlug: string }>;
  searchParams: Promise<{ from?: string; to?: string; date?: string }>;
}) {
  await connection();
  const [{ operatorSlug }, sp, headerList] = await Promise.all([
    params,
    searchParams,
    headers(),
  ]);

  const catalog = await getCachedD2cStorefrontCatalog(operatorSlug);
  if (!catalog) {
    return (
      <div className="mx-auto max-w-lg rounded-2xl border border-neutral-200 bg-white p-8 text-center">
        <h1 className="text-xl font-semibold tracking-tight text-neutral-950">
          Storefront Not Found
        </h1>
        <p className="mt-2 text-sm text-neutral-600">
          No active bus operator matches the slug{' '}
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-xs">
            {operatorSlug}
          </code>
          .
        </p>
        <Link
          href="/"
          className="mt-5 inline-flex min-h-11 items-center rounded-xl bg-neutral-950 px-5 text-xs font-medium text-white hover:bg-neutral-800"
        >
          Return to BusOS Control Plane
        </Link>
      </div>
    );
  }

  const subdomainSlug = headerList.get('x-busos-subdomain-slug');
  const isSubdomain = Boolean(
    subdomainSlug &&
      subdomainSlug.toLowerCase() === catalog.operator.slug.toLowerCase(),
  );
  const basePath = isSubdomain ? '' : `/book/${catalog.operator.slug}`;

  const initialFrom = sp.from?.trim() ?? '';
  const initialTo = sp.to?.trim() ?? '';
  const initialDate = sp.date?.trim() ?? '';

  let initialTrips: SegmentTripSearchItem[] = [];
  let initialSearchTriggered = false;
  if (initialFrom && initialTo && initialDate) {
    initialSearchTriggered = true;
    try {
      initialTrips = await searchSegmentTrips({
        operatorId: catalog.operator.id,
        query: { from: initialFrom, to: initialTo, date: initialDate },
      });
    } catch {
      initialTrips = [];
    }
  }

  return (
    <D2cStorefront
      key={catalog.operator.id}
      catalog={catalog}
      basePath={basePath}
      initialFrom={initialFrom}
      initialTo={initialTo}
      initialDate={initialDate}
      initialTrips={initialTrips}
      initialSearchTriggered={initialSearchTriggered}
    />
  );
}

export default function BookStorefrontPage({
  params,
  searchParams,
}: {
  params: Promise<{ operatorSlug: string }>;
  searchParams: Promise<{ from?: string; to?: string; date?: string }>;
}) {
  return (
    <Suspense
      fallback={
        <div className="space-y-6">
          <div className="h-20 w-2/3 animate-pulse rounded-2xl bg-neutral-200/70" />
          <div className="h-40 animate-pulse rounded-2xl border border-neutral-200 bg-white" />
        </div>
      }
    >
      <BookStorefrontContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
