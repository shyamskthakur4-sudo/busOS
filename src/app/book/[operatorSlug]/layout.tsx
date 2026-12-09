import { headers } from 'next/headers';
import Link from 'next/link';
import { Suspense } from 'react';
import { getCachedPublicOperatorBySlug } from '@/lib/services/public-cache';

function getOperatorInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'BO';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

async function StorefrontShellHeader({
  params,
}: {
  params: Promise<{ operatorSlug: string }>;
}) {
  const { operatorSlug } = await params;
  const headerList = await headers();
  const subdomainSlug = headerList.get('x-busos-subdomain-slug');
  const operator = await getCachedPublicOperatorBySlug(operatorSlug);

  const isSubdomain = Boolean(
    subdomainSlug && operator && subdomainSlug.toLowerCase() === operator.slug.toLowerCase(),
  );
  const basePath = isSubdomain ? '' : `/book/${operatorSlug}`;
  const homeHref = basePath || '/';
  const ticketHref = `${basePath}/ticket`;

  const displayName = operator?.name ?? operatorSlug;
  const initials = getOperatorInitials(displayName);

  return (
    <header className="busos-no-print sticky top-0 z-30 border-b border-neutral-200/80 bg-white/90 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href={homeHref}
          className="flex min-h-11 items-center gap-3 rounded-lg pr-2 text-neutral-950 transition-opacity hover:opacity-85"
        >
          <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-neutral-950 text-xs font-semibold tracking-wider text-white">
            {initials}
          </span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-semibold tracking-tight text-neutral-950">
              {displayName}
            </span>
            <span className="block truncate text-[11px] text-neutral-500">
              Official Direct Reservations
            </span>
          </span>
        </Link>

        <nav aria-label="Storefront navigation" className="flex items-center gap-2">
          <Link
            href={homeHref}
            className="inline-flex min-h-11 items-center rounded-xl px-3.5 text-xs font-medium text-neutral-700 transition-colors hover:bg-neutral-100 hover:text-neutral-950"
          >
            Book Seats
          </Link>
          <Link
            href={ticketHref}
            className="inline-flex min-h-11 items-center rounded-xl border border-neutral-200 bg-white px-3.5 text-xs font-medium text-neutral-900 shadow-2xs transition-colors hover:border-neutral-300 hover:bg-neutral-50"
          >
            My Ticket
          </Link>
        </nav>
      </div>
    </header>
  );
}

async function StorefrontShellFooter({
  params,
}: {
  params: Promise<{ operatorSlug: string }>;
}) {
  const { operatorSlug } = await params;
  const operator = await getCachedPublicOperatorBySlug(operatorSlug);
  if (!operator) return null;

  return (
    <footer className="busos-no-print border-t border-neutral-200/80 bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-[11px] text-neutral-500 sm:px-6">
        <span>
          {operator.name} · Direct Consumer Storefront
          {operator.gstNumber ? ` · GSTIN ${operator.gstNumber}` : ''}
        </span>
        <span>Instant Seat Hold · Verified PNR Ticketing</span>
      </div>
    </footer>
  );
}

export default function BookStorefrontLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ operatorSlug: string }>;
}) {
  return (
    <div className="min-h-screen flex flex-col bg-[#FBFBFA] text-neutral-950">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-lg bg-neutral-950 px-3.5 py-2 text-xs font-semibold text-white shadow"
      >
        Skip to main content
      </a>

      <Suspense
        fallback={
          <header className="h-16 border-b border-neutral-200/80 bg-white px-6" />
        }
      >
        <StorefrontShellHeader params={params} />
      </Suspense>

      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-6 sm:px-6 sm:py-10"
      >
        {children}
      </main>

      <Suspense fallback={null}>
        <StorefrontShellFooter params={params} />
      </Suspense>
    </div>
  );
}
