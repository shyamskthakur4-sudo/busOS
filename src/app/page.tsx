import Link from 'next/link';
import {
  ArrowRight,
  BriefcaseBusiness,
  Bus,
  ClipboardCheck,
  Globe,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

const WORKSPACES = [
  {
    href: '/dashboard/trips',
    title: 'Operations Dashboard',
    description:
      'Manage coach layouts, routes, fare tables, trip schedules, and counter ticket sales.',
    icon: Bus,
  },
  {
    href: '/agent/book',
    title: 'Agent Portal',
    description:
      'Issue partner agency tickets with automatic commissions and real-time wallet balances.',
    icon: BriefcaseBusiness,
  },
  {
    href: '/crew',
    title: 'Crew Boarding App',
    description:
      'Check passengers in at each boarding stop and view printable trip manifests.',
    icon: ClipboardCheck,
  },
  {
    href: '/dashboard/gds',
    title: 'Storefront & Partner API',
    description:
      'Launch your direct booking website and manage API keys for distribution partners.',
    icon: Globe,
  },
] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-950">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-lg bg-zinc-950 px-3 py-2 text-xs font-semibold text-white shadow"
      >
        Skip to main content
      </a>

      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-5xl items-center justify-between px-6">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-zinc-950 text-xs font-bold tracking-wider text-white shadow-xs">
              B
            </span>
            <span className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
              BusOS
            </span>
          </div>

          <Button asChild>
            <Link href="/dashboard/trips" prefetch={false}>
              Open Dashboard
              <ArrowRight className="size-3.5" aria-hidden="true" />
            </Link>
          </Button>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-5xl space-y-10 px-6 py-14">
        <section className="max-w-2xl space-y-2">
          <h1 className="text-3xl font-semibold tracking-[-0.02em] text-zinc-950">
            Bus Operations &amp; Reservations
          </h1>
          <p className="text-sm leading-relaxed text-zinc-500">
            Everything needed to run daily departures, counter sales, partner agencies,
            crew boarding, and direct online bookings from one calm workspace.
          </p>
        </section>

        <section
          aria-label="BusOS Workspaces"
          className="grid gap-6 sm:grid-cols-2"
        >
          {WORKSPACES.map((item) => {
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                className="group flex flex-col justify-between rounded-xl border border-black/[0.06] bg-white p-6 shadow-[0_1px_2px_rgba(0,0,0,0.04),0_4px_12px_rgba(0,0,0,0.02)] transition-[box-shadow,border-color] duration-200 hover:border-black/[0.1] hover:shadow-[0_2px_4px_rgba(0,0,0,0.05),0_8px_20px_rgba(0,0,0,0.04)]"
              >
                <div className="space-y-3">
                  <div className="inline-flex size-10 items-center justify-center rounded-lg bg-zinc-100 text-zinc-700 transition-colors group-hover:bg-zinc-950 group-hover:text-white">
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="text-base font-semibold tracking-[-0.02em] text-zinc-950">
                      {item.title}
                    </h2>
                    <p className="text-xs leading-relaxed text-zinc-500">
                      {item.description}
                    </p>
                  </div>
                </div>

                <div className="mt-6 flex items-center gap-1.5 text-xs font-medium text-zinc-700 group-hover:text-zinc-950">
                  <span>Open workspace</span>
                  <ArrowRight
                    className="size-3.5 transition-transform group-hover:translate-x-0.5"
                    aria-hidden="true"
                  />
                </div>
              </Link>
            );
          })}
        </section>
      </main>
    </div>
  );
}
