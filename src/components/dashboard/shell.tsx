'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Bus,
  ClipboardCheck,
  Globe,
  LayoutGrid,
  Menu,
  Route,
  Ticket,
  Users,
  X,
} from 'lucide-react';
import { useLayoutEffect, useRef, useState } from 'react';
import { cn } from '@/lib/utils';

const NAV_ITEMS = [
  {
    href: '/dashboard/layouts',
    label: 'Layouts',
    icon: LayoutGrid,
    matchPrefix: '/dashboard/layouts',
  },
  {
    href: '/dashboard/routes',
    label: 'Routes',
    icon: Route,
    matchPrefix: '/dashboard/routes',
  },
  {
    href: '/dashboard/trips',
    label: 'Trips',
    icon: Bus,
    matchPrefix: '/dashboard/trips',
  },
  {
    href: '/dashboard/bookings',
    label: 'Bookings',
    icon: Ticket,
    matchPrefix: '/dashboard/bookings',
  },
  {
    href: '/dashboard/agents',
    label: 'Agents',
    icon: Users,
    matchPrefix: '/dashboard/agents',
  },
  {
    href: '/dashboard/gds',
    label: 'GDS',
    icon: Globe,
    matchPrefix: '/dashboard/gds',
  },
] as const;

const APP_ITEMS = [
  {
    href: '/crew',
    label: 'Crew App',
    icon: ClipboardCheck,
  },
] as const;

function SidebarNavList({
  pathname,
  onNavigate,
}: {
  pathname: string;
  onNavigate?: () => void;
}) {
  return (
    <div className="space-y-4">
      <ul className="space-y-0.5">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            pathname === item.href || pathname.startsWith(`${item.matchPrefix}/`);

          return (
            <li key={item.href}>
              <Link
                href={item.href}
                prefetch={false}
                onClick={onNavigate}
                aria-current={active ? 'page' : undefined}
                className={cn(
                  'group flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] transition-colors',
                  active
                    ? 'bg-zinc-100 font-semibold text-zinc-950'
                    : 'font-medium text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950',
                )}
              >
                <Icon
                  className={cn(
                    'size-4 shrink-0',
                    active
                      ? 'text-zinc-950'
                      : 'text-zinc-400 group-hover:text-zinc-700',
                  )}
                  aria-hidden="true"
                />
                <span className="truncate">{item.label}</span>
              </Link>
            </li>
          );
        })}
      </ul>

      <div className="border-t border-zinc-100 pt-3">
        <ul className="space-y-0.5">
          {APP_ITEMS.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  prefetch={false}
                  onClick={onNavigate}
                  className="group flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13px] font-medium text-zinc-600 transition-colors hover:bg-zinc-50 hover:text-zinc-950"
                >
                  <Icon
                    className="size-4 shrink-0 text-zinc-400 group-hover:text-zinc-700"
                    aria-hidden="true"
                  />
                  <span className="truncate">{item.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

export function SidebarNav({ mobile = false }: { mobile?: boolean }) {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const drawerRef = useRef<HTMLDialogElement>(null);

  useLayoutEffect(() => {
    const dialog = drawerRef.current;
    if (!dialog) return;
    if (drawerOpen) {
      if (!dialog.open) dialog.showModal();
    } else if (dialog.open) {
      dialog.close();
    }
  }, [drawerOpen]);

  // Close transient mobile drawer when Next.js <Activity> hides or route switches
  useLayoutEffect(() => {
    const dialog = drawerRef.current;
    return () => {
      dialog?.close();
      setDrawerOpen(false);
    };
  }, [pathname]);

  if (mobile) {
    return (
      <div className="lg:hidden">
        <button
          type="button"
          onClick={() => setDrawerOpen(true)}
          className="inline-flex size-9 cursor-pointer items-center justify-center rounded-lg border border-black/[0.08] bg-white text-zinc-700 hover:bg-zinc-50 hover:text-zinc-950"
          aria-expanded={drawerOpen}
          aria-label="Open navigation menu"
        >
          <Menu className="size-4" aria-hidden="true" />
        </button>

        <dialog
          ref={drawerRef}
          aria-label="Workspace navigation"
          onClose={() => setDrawerOpen(false)}
          onClick={(e) => {
            if (e.target === drawerRef.current) setDrawerOpen(false);
          }}
          className="m-0 h-dvh max-h-dvh w-60 border-r border-black/[0.08] bg-white p-0 text-zinc-950 shadow-xl backdrop:bg-zinc-950/25"
        >
          <nav aria-label="Mobile workspace navigation" className="flex h-full flex-col p-4">
            <div className="mb-4 flex items-center justify-between border-b border-zinc-100 pb-3">
              <Link
                href="/"
                onClick={() => setDrawerOpen(false)}
                className="flex items-center gap-2 text-zinc-950"
              >
                <span className="inline-flex size-6 items-center justify-center rounded-md bg-zinc-950 text-[10px] font-bold tracking-wider text-white">
                  B
                </span>
                <span className="text-sm font-semibold tracking-[-0.02em]">BusOS</span>
              </Link>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
                aria-label="Close navigation menu"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto">
              <SidebarNavList
                pathname={pathname}
                onNavigate={() => setDrawerOpen(false)}
              />
            </div>
          </nav>
        </dialog>
      </div>
    );
  }

  return (
    <nav aria-label="Primary workspace" className="flex-1 px-3 py-4">
      <SidebarNavList pathname={pathname} />
    </nav>
  );
}

export function SidebarStaticFallback() {
  return (
    <div className="flex-1 space-y-1.5 px-3 py-4">
      <div className="h-9 rounded-lg bg-zinc-100/80" />
      <div className="h-9 rounded-lg bg-zinc-100/80" />
      <div className="h-9 rounded-lg bg-zinc-100/80" />
      <div className="h-9 rounded-lg bg-zinc-100/80" />
      <div className="h-9 rounded-lg bg-zinc-100/80" />
      <div className="h-9 rounded-lg bg-zinc-100/80" />
    </div>
  );
}

export function SidebarFooter() {
  return (
    <div className="border-t border-zinc-100 px-4 py-3">
      <Link
        href="/"
        className="block rounded-md px-2 py-1.5 text-xs font-medium text-zinc-500 transition-colors hover:bg-zinc-50 hover:text-zinc-950"
      >
        ← All Portals
      </Link>
    </div>
  );
}
