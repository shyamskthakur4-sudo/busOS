import Link from 'next/link';
import { Suspense } from 'react';
import { OperatorTopBarControls } from '@/components/dashboard/operator-topbar';
import {
  SidebarFooter,
  SidebarNav,
  SidebarStaticFallback,
} from '@/components/dashboard/shell';
import { resolveTenantSession } from '@/lib/tenant/session';

async function ActiveTenantBarContent() {
  const session = await resolveTenantSession();

  if (session.status === 'ready') {
    return (
      <OperatorTopBarControls
        activeOperator={session.operator}
        availableOperators={session.availableOperators}
        canSwitchOperator={session.canSwitchOperator}
      />
    );
  }

  return (
    <div className="flex min-w-0 flex-1 items-center justify-between">
      <span className="truncate text-sm font-semibold tracking-[-0.02em] text-zinc-950">
        {session.status === 'no_operators'
          ? 'Setup Required'
          : session.status === 'db_unconfigured'
            ? 'Database Not Configured'
            : session.status === 'unauthenticated'
              ? 'Sign-In Required'
              : 'Database Unavailable'}
      </span>
    </div>
  );
}

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-h-screen bg-[#FAFAFA] text-zinc-950">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-lg bg-zinc-950 px-3 py-2 text-xs font-semibold text-white shadow"
      >
        Skip to main content
      </a>

      {/* Clean 220px Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-[220px] lg:shrink-0 lg:flex-col border-r border-zinc-200/80 bg-white">
        <div className="flex h-14 items-center px-5">
          <Link href="/" className="flex items-center gap-2.5 text-zinc-950">
            <span className="inline-flex size-7 items-center justify-center rounded-lg bg-zinc-950 text-xs font-bold tracking-wider text-white shadow-xs">
              B
            </span>
            <span className="text-sm font-semibold tracking-[-0.02em]">BusOS</span>
          </Link>
        </div>

        <Suspense fallback={<SidebarStaticFallback />}>
          <SidebarNav />
        </Suspense>

        <SidebarFooter />
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-zinc-200/80 bg-white/95 px-4 backdrop-blur-md sm:px-6">
          <Suspense
            fallback={<div className="size-9 rounded-lg bg-zinc-100 lg:hidden" />}
          >
            <SidebarNav mobile />
          </Suspense>

          <Suspense
            fallback={
              <div className="flex flex-1 items-center justify-between">
                <div className="h-4 w-36 animate-pulse rounded bg-zinc-100" />
                <div className="h-8 w-44 animate-pulse rounded-lg bg-zinc-100" />
              </div>
            }
          >
            <ActiveTenantBarContent />
          </Suspense>
        </header>

        <main id="main-content" className="min-w-0 flex-1 p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
