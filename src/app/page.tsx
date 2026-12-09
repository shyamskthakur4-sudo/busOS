import Link from 'next/link';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { ArrowRight, CheckCircle2, Database, Lock, ShieldCheck } from 'lucide-react';

const PHASE_ONE_MODULES = [
  {
    name: 'Multi-Tenant PostgreSQL + RLS',
    path: 'supabase/migrations/0001_initial_schema.sql',
    detail: '11 normalized tables, operator_id isolation, FORCE RLS, composite indexes',
    status: 'READY',
  },
  {
    name: 'Segment Availability Engine',
    path: 'src/lib/engine/availability.ts',
    detail: 'Half-open [from, to) overlap, weekend multiplier, GST, Ladies Adjacency',
    status: 'READY',
  },
  {
    name: 'Transactional Seat Locking',
    path: 'src/lib/engine/locking.ts',
    detail: '5-minute TTL holds with SELECT ... FOR UPDATE trip serialization',
    status: 'READY',
  },
  {
    name: 'Booking & Double-Entry Ledger',
    path: 'src/lib/engine/booking.ts',
    detail: 'ACID confirmation, PNR generation, immutable ledger_entries debit/credit',
    status: 'READY',
  },
] as const;

const ROADMAP = [
  { phase: 'Phase 1', title: 'Core Schema, RLS & Reservation Engine', status: 'READY' },
  {
    phase: 'Phase 2',
    title: 'Coach Layout Builder, Routes & Fare Matrix CRUD',
    status: 'READY',
  },
  {
    phase: 'Phase 3',
    title: 'Trip Scheduler, Operator POS Booking Screen & Ticketing',
    status: 'READY',
    href: '/dashboard/trips',
  },
  {
    phase: 'Phase 4',
    title: 'B2B Agent Credit Portal, Commission Engine & Crew Boarding App',
    status: 'READY',
    href: '/dashboard/agents',
  },
  {
    phase: 'Phase 5',
    title: 'White-Label D2C Storefront & Public GDS REST API v1',
    status: 'ACTIVE',
    href: '/dashboard/gds',
  },
] as const;

export default function HomePage() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-md bg-primary px-3 py-2 text-xs font-semibold text-primary-foreground shadow"
      >
        Skip to main content
      </a>

      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-primary text-xs font-bold tracking-wider text-primary-foreground">
              BO
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight text-foreground">
                BusOS Control Plane
              </p>
              <p className="text-xs text-muted-foreground">
                Intercity Reservation Engine &amp; Multi-Tenant GDS
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <Badge variant="available">
              <CheckCircle2 className="size-3.5" aria-hidden="true" />
              Phase 5 D2C &amp; GDS v1 Active
            </Badge>
            <Button asChild variant="outline" size="sm">
              <Link href="/dashboard/gds" prefetch={false}>GDS Console</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/crew" prefetch={false}>Crew App</Link>
            </Button>
            <Button asChild variant="outline" size="sm">
              <Link href="/agent/book" prefetch={false}>Agent Portal</Link>
            </Button>
            <Button asChild size="sm">
              <Link href="/dashboard/trips" prefetch={false}>
                Operations Dashboard
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </header>

      <main id="main-content" className="mx-auto max-w-6xl space-y-6 px-6 py-8">
        <section className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground">
            Phase 1 Foundation &amp; Transactional Engine
          </h1>
          <p className="max-w-3xl text-sm text-muted-foreground">
            Strict multi-tenant isolation, half-open multi-station segment inventory,
            pessimistic row-level concurrency control, Ladies Seat Adjacency, and an
            immutable double-entry financial ledger.
          </p>
        </section>

        <section className="grid gap-4 md:grid-cols-3">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <ShieldCheck className="size-4 text-foreground" aria-hidden="true" />
                Tenant Isolation
              </CardTitle>
              <CardDescription>PostgreSQL Row-Level Security</CardDescription>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              All 13 schema tables enforce <code className="font-mono text-foreground">operator_id</code>{' '}
              boundaries via <code className="font-mono text-foreground">FORCE ROW LEVEL SECURITY</code>.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Lock className="size-4 text-foreground" aria-hidden="true" />
                Zero Double-Booking
              </CardTitle>
              <CardDescription>Pessimistic Locking + 5-Min TTL</CardDescription>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Holds and confirmations serialize on{' '}
              <code className="font-mono text-foreground">SELECT ... FOR UPDATE</code> over{' '}
              <code className="font-mono text-foreground">[from, to)</code> stop intervals.
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Database className="size-4 text-foreground" aria-hidden="true" />
                Immutable Financial Ledger
              </CardTitle>
              <CardDescription>Double-Entry Accounting</CardDescription>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              Every debit and credit writes an append-only row to{' '}
              <code className="font-mono text-foreground">ledger_entries</code> in the booking transaction.
            </CardContent>
          </Card>
        </section>

        <Card>
          <CardHeader>
            <CardTitle>Phase 1 Core Domain Modules</CardTitle>
            <CardDescription>
              Strict TypeScript services verified against live PostgreSQL transactions
            </CardDescription>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-muted text-muted-foreground">
                  <tr>
                    <th scope="col" className="px-5 py-2.5 font-semibold">
                      Module
                    </th>
                    <th scope="col" className="px-5 py-2.5 font-semibold">
                      Location
                    </th>
                    <th scope="col" className="px-5 py-2.5 font-semibold">
                      Guarantee
                    </th>
                    <th scope="col" className="px-5 py-2.5 font-semibold">
                      State
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {PHASE_ONE_MODULES.map((mod) => (
                    <tr key={mod.path} className="bg-card">
                      <td className="px-5 py-3 font-medium text-foreground">{mod.name}</td>
                      <td className="px-5 py-3 font-mono text-muted-foreground">{mod.path}</td>
                      <td className="px-5 py-3 text-muted-foreground">{mod.detail}</td>
                      <td className="px-5 py-3">
                        <Badge variant="available">
                          <CheckCircle2 className="size-3" aria-hidden="true" />
                          {mod.status}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Phased Execution Roadmap</CardTitle>
            <CardDescription>Controlled phase-by-phase delivery</CardDescription>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2.5 text-xs">
              {ROADMAP.map((item) => (
                <li
                  key={item.phase}
                  className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3.5 py-2.5"
                >
                  <div className="flex items-center gap-3">
                    <span className="font-mono font-semibold text-foreground">
                      {item.phase}
                    </span>
                    <span className="text-foreground">{item.title}</span>
                  </div>
                  {item.status === 'READY' ? (
                    <Badge variant="available">
                      <CheckCircle2 className="size-3" aria-hidden="true" />
                      Completed
                    </Badge>
                  ) : (
                    <div className="flex items-center gap-2">
                      <Badge variant="available">
                        <CheckCircle2 className="size-3" aria-hidden="true" />
                        Active
                      </Badge>
                      <Button asChild variant="outline" size="sm" className="h-7 px-2.5 text-xs">
                        <Link href={item.href}>Open →</Link>
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      </main>
    </div>
  );
}
