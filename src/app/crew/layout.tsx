import Link from 'next/link';
import { Suspense } from 'react';
import { Bus, ClipboardCheck } from 'lucide-react';
import { resolveTenantSession } from '@/lib/tenant/session';

async function CrewHeaderContent() {
  const session = await resolveTenantSession();
  const operatorName =
    session.status === 'ready' ? session.operator.name : 'Operator Fleet';
  const showAdminLink =
    session.status === 'ready' && session.userRole !== 'CREW';

  return (
    <div className="mx-auto flex max-w-3xl items-center justify-between gap-2 px-4 py-3">
      <Link
        href="/crew"
        className="flex min-h-11 items-center gap-2.5 rounded-md pr-2 text-slate-900"
      >
        <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-slate-900 text-white">
          <ClipboardCheck className="size-4" aria-hidden="true" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold tracking-tight">
            BusOS Crew App
          </span>
          <span className="block truncate text-[11px] text-slate-500">
            {operatorName}
          </span>
        </span>
      </Link>

      {showAdminLink && (
        <Link
          href="/dashboard/trips"
          className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 hover:bg-slate-50"
        >
          <Bus className="size-3.5" aria-hidden="true" />
          <span>Dispatch</span>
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-md bg-slate-900 px-3 py-2 text-xs font-semibold text-white shadow"
      >
        Skip to main content
      </a>

      <header className="busos-no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
        <Suspense
          fallback={
            <div className="mx-auto flex max-w-3xl items-center px-4 py-3">
              <div className="h-9 w-40 animate-pulse rounded bg-slate-100" />
            </div>
          }
        >
          <CrewHeaderContent />
        </Suspense>
      </header>

      <main
        id="main-content"
        className="mx-auto w-full max-w-3xl flex-1 px-3 py-4 sm:px-4"
      >
        {children}
      </main>
    </div>
  );
}
