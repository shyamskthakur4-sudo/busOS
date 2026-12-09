'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  BriefcaseBusiness,
  Bus,
  ClipboardCheck,
  FileSpreadsheet,
  Globe,
  Grid3X3,
  Menu,
  Route,
  ShieldCheck,
  Ticket,
  Wallet,
  X,
} from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  {
    href: '/dashboard/layouts',
    label: 'Coach Layouts',
    description: '2D Deck & Seat Map',
    icon: Grid3X3,
    matchPrefix: '/dashboard/layouts',
  },
  {
    href: '/dashboard/routes',
    label: 'Routes & Stops',
    description: 'Stations & Fare Matrix',
    icon: Route,
    matchPrefix: '/dashboard/routes',
  },
  {
    href: '/dashboard/trips',
    label: 'Trips & Dispatch',
    description: 'Scheduler & Counter POS',
    icon: Bus,
    matchPrefix: '/dashboard/trips',
  },
  {
    href: '/dashboard/bookings',
    label: 'Bookings & Refunds',
    description: 'PNR Search, Cancel & Shift',
    icon: Ticket,
    matchPrefix: '/dashboard/bookings',
  },
  {
    href: '/dashboard/agents',
    label: 'B2B Agents & Wallets',
    description: 'Credit Limits & Ledgers',
    icon: Wallet,
    matchPrefix: '/dashboard/agents',
  },
  {
    href: '/dashboard/gds',
    label: 'GDS & D2C Storefront',
    description: 'API Keys & White-Label',
    icon: Globe,
    matchPrefix: '/dashboard/gds',
  },
] as const;

const PORTAL_ITEMS = [
  {
    href: '/agent/book',
    label: 'Agent Booking Portal',
    description: 'B2B Seat Map & Net Fare',
    icon: BriefcaseBusiness,
  },
  {
    href: '/agent/ledger',
    label: 'Agent Self-Statement',
    description: 'Wallet, Credit & CSV',
    icon: FileSpreadsheet,
  },
  {
    href: '/crew',
    label: 'Crew Boarding App',
    description: 'Mobile Trip Chart',
    icon: ClipboardCheck,
  },
] as const;

export function SidebarNav({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);

  // Close transient mobile drawer when Activity hides or route switches
  useLayoutEffect(() => {
    return () => setDrawerOpen(false);
  }, [pathname]);

  const navContent = (
    <ul className="space-y-1">
      {NAV_ITEMS.map((item) => {
        const Icon = item.icon;
        const active =
          pathname === item.href || pathname.startsWith(`${item.matchPrefix}/`);

        return (
          <li key={item.href}>
            <Link
              href={item.href}
              prefetch={false}
              onClick={() => setDrawerOpen(false)}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'group flex items-center gap-2.5 rounded-md border px-3 py-2 text-xs transition-colors',
                active
                  ? 'border-slate-900 bg-slate-900 text-white shadow-2xs'
                  : 'border-transparent text-slate-700 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-900',
              )}
            >
              <Icon
                className={cn(
                  'size-4 shrink-0',
                  active ? 'text-white' : 'text-slate-500 group-hover:text-slate-900',
                )}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold">{item.label}</span>
                <span
                  className={cn(
                    'block truncate text-[11px]',
                    active ? 'text-slate-300' : 'text-slate-500',
                  )}
                >
                  {item.description}
                </span>
              </span>
            </Link>
          </li>
        );
      })}
    </ul>
  );

  const portalNavContent = (
    <div className="mt-5 border-t border-slate-200 pt-4">
      <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        Role Portals
      </p>
      <ul className="space-y-1">
        {PORTAL_ITEMS.map((item) => {
          const Icon = item.icon;
          return (
            <li key={item.href}>
              <Link
                href={item.href}
                prefetch={false}
                onClick={() => setDrawerOpen(false)}
                className="group flex items-center gap-2.5 rounded-md border border-transparent px-3 py-2 text-xs text-slate-700 transition-colors hover:border-slate-200 hover:bg-slate-100 hover:text-slate-900"
              >
                <Icon
                  className="size-4 shrink-0 text-slate-500 group-hover:text-slate-900"
                  aria-hidden="true"
                />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold">{item.label}</span>
                  <span className="block truncate text-[11px] text-slate-500">
                    {item.description}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );

  if (mobile) {
    return (
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex h-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
          aria-expanded={drawerOpen}
          aria-label="Open navigation menu"
        >
          <Menu className="size-4" aria-hidden="true" />
          <span>Menu</span>
        </button>

        {drawerOpen && (
          <div className="fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-slate-950/30"
              onClick={() => setDrawerOpen(false)}
              aria-hidden="true"
            />
            <nav
              aria-label="Mobile workspace navigation"
              className="relative z-10 flex w-64 flex-col border-r border-slate-200 bg-white p-4 shadow-lg"
            >
              <div className="mb-4 flex items-center justify-between border-b border-slate-200 pb-3">
                <div className="flex items-center gap-2">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-slate-900 text-xs font-bold tracking-wider text-white">
                    BO
                  </span>
                  <span className="text-sm font-semibold text-slate-900">BusOS</span>
                </div>
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                  aria-label="Close navigation menu"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </div>
              {navContent}
              {portalNavContent}
            </nav>
          </div>
        )}
      </div>
    );
  }

  return (
    <nav aria-label="Primary workspace" className="flex-1 px-3 py-4">
      <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        Operations
      </p>
      {navContent}
      {portalNavContent}
    </nav>
  );
}

export function SidebarStaticFallback() {
  return (
    <div className="flex-1 px-3 py-4">
      <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
        Operations
      </p>
      <div className="space-y-1.5">
        <div className="h-11 rounded-md bg-slate-100" />
        <div className="h-11 rounded-md bg-slate-100" />
        <div className="h-11 rounded-md bg-slate-100" />
        <div className="h-11 rounded-md bg-slate-100" />
      </div>
    </div>
  );
}

export function SidebarFooter() {
  return (
    <div className="border-t border-slate-200 p-3">
      <div className="rounded-md border border-slate-200 bg-slate-50 px-3 py-2">
        <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-800">
          <ShieldCheck className="size-3.5 text-emerald-700" aria-hidden="true" />
          <span>PostgreSQL RLS Active</span>
        </div>
        <p className="mt-0.5 text-[11px] text-slate-500">
          Phase 5 · D2C Storefront &amp; GDS v1
        </p>
      </div>
      <Link
        href="/"
        className="mt-2 block px-2 py-1 text-[11px] font-medium text-slate-500 hover:text-slate-900"
      >
        ← System Architecture Overview
      </Link>
    </div>
  );
}
