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
          <div className="mx-auto h-20 w-2/3 animate-pulse rounded-2xl bg-zinc-200/70" />
          <div className="mx-auto h-40 max-w-4xl animate-pulse rounded-2xl border border-black/[0.06] bg-white" />
        </div>
      }
    >
      <BookStorefrontContent params={params} searchParams={searchParams} />
    </Suspense>
  );
}
