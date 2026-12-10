import Link from 'next/link';
import { Suspense } from 'react';
import { Bus, ClipboardCheck } from 'lucide-react';
import { resolveTenantSession } from '@/lib/tenant/session';

async function CrewHeaderContent() {
  const session = await resolveTenantSession();
  const operatorName =
    session.status === 'ready' ? session.operator.name : 'Fleet';
  const showAdminLink =
    session.status === 'ready' && session.userRole !== 'CREW';

  return (
    <div className="mx-auto flex max-w-4xl items-center justify-between gap-2 px-4 py-2.5 sm:px-6">
      <Link
        href="/crew"
        className="flex min-h-10 items-center gap-2.5 rounded-lg pr-2 text-zinc-950"
      >
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-lg bg-zinc-950 text-white shadow-xs">
          <ClipboardCheck className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold tracking-[-0.02em] text-zinc-950">
            Crew App
          </span>
          <span className="block truncate text-[11px] text-zinc-500">
            {operatorName}
          </span>
        </span>
      </Link>

      {showAdminLink && (
        <Link
          href="/dashboard/trips"
          className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950"
        >
          <Bus className="size-3.5" aria-hidden="true" />
          <span>Dashboard</span>
        </Link>
      )}
    </div>
  );
}

export default function CrewLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col bg-[#FAFAFA] text-zinc-950">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-lg bg-zinc-950 px-3 py-2 text-xs font-semibold text-white shadow"
      >
        Skip to main content
      </a>

      <header className="busos-no-print sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
        <Suspense
          fallback={
            <div className="mx-auto flex max-w-4xl items-center px-4 py-2.5 sm:px-6">
              <div className="h-9 w-40 animate-pulse rounded-lg bg-zinc-100" />
            </div>
          }
        >
          <CrewHeaderContent />
        </Suspense>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 sm:py-8"
      >
        {children}
      </main>
    </div>
  );
}
