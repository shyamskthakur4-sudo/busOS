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
    <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs text-slate-600">
      <span className="font-medium text-slate-800">
        {session.status === 'no_operators'
          ? 'No Operator Tenant Initialized'
          : session.status === 'db_unconfigured'
            ? 'DATABASE_URL Unconfigured'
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
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-md bg-slate-900 px-3 py-2 text-xs font-semibold text-white shadow"
      >
        Skip to main content
      </a>

      {/* Persistent Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-60 lg:shrink-0 lg:flex-col border-r border-slate-200 bg-white">
        <div className="flex h-14 items-center gap-2.5 border-b border-slate-200 px-4">
          <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 text-xs font-bold tracking-wider text-white">
            BO
          </span>
          <div className="min-w-0">
            <p className="truncate text-sm font-semibold tracking-tight text-slate-900">
              BusOS
            </p>
            <p className="truncate text-[11px] text-slate-500">
              Operator Control Plane
            </p>
          </div>
        </div>

        <Suspense fallback={<SidebarStaticFallback />}>
          <SidebarNav />
        </Suspense>

        <SidebarFooter />
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-xs sm:px-6">
          <div className="flex items-center gap-3">
            <Suspense fallback={<div className="h-8 w-16 rounded-md bg-slate-100 lg:hidden" />}>
              <SidebarNav mobile />
            </Suspense>
            <div className="flex items-center gap-2 lg:hidden">
              <span className="inline-flex h-6 w-6 items-center justify-center rounded bg-slate-900 text-[10px] font-bold text-white">
                BO
              </span>
              <span className="text-sm font-semibold text-slate-900">BusOS</span>
            </div>
            <span className="hidden text-xs font-medium text-slate-500 lg:inline">
              Multi-Tenant Fleet, Route &amp; Fare Operations
            </span>
          </div>

          <Suspense
            fallback={
              <div className="h-8 w-48 animate-pulse rounded-md border border-slate-200 bg-slate-100" />
            }
          >
            <ActiveTenantBarContent />
          </Suspense>
        </header>

        <main id="main-content" className="min-w-0 flex-1 p-4 sm:p-6">
          {children}
        </main>
      </div>
    </div>
  );
}
