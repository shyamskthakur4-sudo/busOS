import { headers } from 'next/headers';
import Link from 'next/link';
import { Suspense } from 'react';
import { getCachedPublicOperatorBySlug } from '@/lib/services/public-cache';

function getOperatorInitials(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'B';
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
    subdomainSlug &&
      operator &&
      subdomainSlug.toLowerCase() === operator.slug.toLowerCase(),
  );
  const basePath = isSubdomain ? '' : `/book/${operatorSlug}`;
  const homeHref = basePath || '/';
  const ticketHref = `${basePath}/ticket`;

  const displayName = operator?.name ?? operatorSlug;
  const initials = getOperatorInitials(displayName);

  return (
    <header className="busos-no-print sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex h-14 max-w-5xl items-center justify-between gap-4 px-4 sm:px-6">
        <Link
          href={homeHref}
          className="flex min-h-10 items-center gap-3 rounded-lg pr-2 text-zinc-950 transition-opacity hover:opacity-85"
        >
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-xs font-semibold tracking-wider text-white shadow-xs">
            {initials}
          </span>
          <span className="truncate text-sm font-semibold tracking-[-0.02em] text-zinc-950">
            {displayName}
          </span>
        </Link>

        <nav aria-label="Storefront navigation" className="flex items-center gap-1.5">
          <Link
            href={homeHref}
            className="inline-flex h-9 items-center rounded-lg px-3.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950"
          >
            Find Buses
          </Link>
          <Link
            href={ticketHref}
            className="inline-flex h-9 items-center rounded-lg border border-black/[0.08] bg-white px-3.5 text-xs font-medium text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition-colors hover:bg-zinc-50"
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
    <footer className="busos-no-print border-t border-zinc-200/80 bg-white">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-4 py-5 text-xs text-zinc-400 sm:px-6">
        <span>
          {operator.name}
          {operator.gstNumber ? ` · GSTIN ${operator.gstNumber}` : ''}
        </span>
        <span>Direct Online Reservations</span>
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
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] text-zinc-950">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-lg bg-zinc-950 px-3.5 py-2 text-xs font-semibold text-white shadow"
      >
        Skip to main content
      </a>

      <Suspense
        fallback={
          <header className="h-14 border-b border-zinc-200/80 bg-white px-6" />
        }
      >
        <StorefrontShellHeader params={params} />
      </Suspense>

      <main
        id="main-content"
        className="mx-auto w-full max-w-5xl flex-1 px-4 py-8 sm:px-6 sm:py-12"
      >
        {children}
      </main>

      <Suspense fallback={null}>
        <StorefrontShellFooter params={params} />
      </Suspense>
    </div>
  );
}
