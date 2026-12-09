# BusOS Phase 1, Phase 2, Phase 3 & Phase 4 Handoff

## 1. Folder Structure (Phase 1 + Phase 2 + Phase 3 + Phase 4)

```text
busOS/
├── .env.example
├── .gitignore
├── AGENTS.md
├── ARCHITECTURE.md
├── HANDOFF.md
├── README.md
├── components.json
├── drizzle.config.ts
├── eslint.config.mjs
├── next-env.d.ts
├── next.config.ts
├── package-lock.json
├── package.json
├── tsconfig.json
├── vitest.config.mts
├── supabase/
│   └── migrations/
│       └── 0001_initial_schema.sql
├── src/
│   ├── app/
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   ├── page.tsx                            # System overview + Phased Roadmap & Portal CTAs
│   │   ├── agent/                              # B2B Agent Portal (Phase 4)
│   │   │   ├── layout.tsx                      # Agent portal shell, active agent switcher & live credit bar
│   │   │   ├── page.tsx                        # Redirects /agent -> /agent/book
│   │   │   ├── book/page.tsx                   # B2B Agent seat booking with commission & credit check
│   │   │   └── ledger/page.tsx                 # Agent self-scoped wallet, bookings & CSV statement
│   │   ├── crew/                               # Mobile-First Crew Boarding Chart App (Phase 4)
│   │   │   ├── layout.tsx                      # Minimalist mobile-first crew shell
│   │   │   ├── page.tsx                        # Today's SCHEDULED/DEPARTED trips & boarding progress
│   │   │   └── trips/[tripId]/page.tsx         # Stop/boarding-point chart, one-tap toggles & manifest
│   │   ├── api/
│   │   │   ├── agent/                          # Strictly AGENT-scoped API endpoints (Phase 4)
│   │   │   │   ├── bookings/
│   │   │   │   │   ├── route.ts                # GET own bookings / POST channel='AGENT' confirmBooking
│   │   │   │   │   └── [id]/cancel/route.ts    # POST cancel own agent booking & net CREDIT refund
│   │   │   │   ├── ledger/route.ts             # GET own ledger statement (JSON & ?format=csv)
│   │   │   │   ├── profile/route.ts            # GET active agent wallet/credit summary
│   │   │   │   ├── switch/route.ts             # POST switch preview active agent (admin/manager)
│   │   │   │   └── trips/[id]/
│   │   │   │       ├── availability/route.ts   # GET segment availability for acting agent
│   │   │   │       └── locks/route.ts          # POST/DELETE 5-min TTL seat locks for acting agent
│   │   │   ├── agents/                         # Admin/Branch Manager B2B Agent API (Phase 4)
│   │   │   │   ├── route.ts                    # GET agents with ledger summary / POST create agent
│   │   │   │   └── [id]/
│   │   │   │       ├── route.ts                # GET agent / PATCH credit_limit, commission_pct, is_active
│   │   │   │       ├── ledger/route.ts         # GET filterable statement (JSON & ?format=csv)
│   │   │   │       └── wallet/route.ts         # POST atomic CREDIT/DEBIT ledger adjustment
│   │   │   ├── bookings/
│   │   │   │   ├── route.ts                    # GET search / POST counter confirmBooking + receipt
│   │   │   │   └── [id]/
│   │   │   │       ├── cancel/route.ts         # POST full/partial cancel + atomic CREDIT refund
│   │   │   │       └── shift-seat/route.ts     # POST atomic seat A -> seat B shift
│   │   │   ├── crew/
│   │   │   │   └── trips/route.ts              # GET today/active crew trips with boarding progress
│   │   │   ├── layouts/
│   │   │   │   ├── route.ts                    # GET/POST /api/layouts (Zod + RLS)
│   │   │   │   └── [id]/route.ts               # GET/PUT/DELETE /api/layouts/[id]
│   │   │   ├── operators/
│   │   │   │   ├── route.ts                    # GET/POST /api/operators
│   │   │   │   └── switch/route.ts             # POST /api/operators/switch
│   │   │   ├── routes/
│   │   │   │   ├── route.ts                    # GET/POST /api/routes (Zod + RLS)
│   │   │   │   └── [id]/
│   │   │   │       ├── route.ts                # GET/PUT/DELETE /api/routes/[id]
│   │   │   │       └── fares/route.ts          # GET/PUT /api/routes/[id]/fares
│   │   │   └── trips/
│   │   │       ├── route.ts                    # GET occupancy / POST single & bulk 7-day schedule
│   │   │       └── [id]/
│   │   │           ├── route.ts                # GET POS detail / PATCH trip dispatch updates
│   │   │           ├── availability/route.ts   # GET live segment seat availability (10s polling)
│   │   │           ├── boarding/route.ts       # GET manifest / PATCH one-tap is_boarded toggle
│   │   │           └── locks/route.ts          # POST acquire 5-min TTL lock / DELETE release own locks
│   │   └── dashboard/
│   │       ├── actions.ts                      # Server Actions (Zod + RLS + revalidatePath)
│   │       ├── layout.tsx                      # Persistent sidebar shell + Active Operator Top Bar
│   │       ├── page.tsx                        # Redirects /dashboard -> /dashboard/layouts
│   │       ├── agents/                         # B2B Agent Management & Ledger routes (Phase 4)
│   │       │   ├── page.tsx                    # Agents directory, credit limits & wallet modal
│   │       │   └── [agentId]/ledger/page.tsx   # Immutable ledger statement & CSV export
│   │       ├── bookings/page.tsx               # Booking Management, Cancel/Refund & Seat Shift route
│   │       ├── layouts/page.tsx                # Visual Coach Layout Builder route
│   │       ├── routes/
│   │       │   ├── page.tsx                    # Route & Multi-Station Stops Manager route
│   │       │   └── [id]/fares/page.tsx         # Auto-Generated Fare Matrix route
│   │       └── trips/
│   │           ├── page.tsx                    # Trip Scheduler & Dispatch route
│   │           └── [tripId]/pos/page.tsx       # High-Speed Counter POS Booking Screen route
│   ├── components/
│   │   ├── agent/                              # Phase 4 B2B Agent Portal UI
│   │   │   ├── agent-booking-portal.tsx        # Agent seat booking, commission preview & locks
│   │   │   ├── agent-portal-guard.tsx          # Agent provisioning / role access guard card
│   │   │   ├── agent-portal-header.tsx         # Agent navigation, live balance & agent switcher
│   │   │   └── agent-self-ledger.tsx           # Agent bookings list, cancel/refund & statement
│   │   ├── agents/                             # Phase 4 Admin Agent Management UI
│   │   │   ├── agent-ledger-statement.tsx      # Shared filterable ledger statement + CSV + PNR ticket
│   │   │   └── agents-manager.tsx              # Create/Edit B2B agents + Wallet CREDIT/DEBIT modal
│   │   ├── bookings/
│   │   │   └── bookings-manager.tsx            # PNR/Phone/Date search, Cancel modal & Seat Shift map
│   │   ├── crew/                               # Phase 4 Mobile-First Crew Boarding UI
│   │   │   ├── crew-boarding-chart.tsx         # Stop/boarding-point manifest, 44px+ toggles & print
│   │   │   └── crew-trips-list.tsx             # Today's departures with live boarding progress
│   │   ├── dashboard/
│   │   │   ├── operator-topbar.tsx             # Active Operator badge, tenant switcher & create dialog
│   │   │   ├── shell.tsx                       # Persistent sidebar nav + mobile drawer + footer
│   │   │   └── tenant-guard.tsx                # Honest DB setup / initial operator onboarding card
│   │   ├── fares/
│   │   │   └── fare-matrix-editor.tsx          # Spreadsheet fare table + Bulk Apply (per-km & multiplier)
│   │   ├── layouts/
│   │   │   └── coach-layout-builder.tsx        # Deck toggle, 2D drag-paint canvas, presets & inspector
│   │   ├── pos/
│   │   │   ├── coach-seat-map.tsx              # Reusable grid_json Lower/Upper interactive seat map
│   │   │   ├── pos-terminal.tsx                # High-speed POS: segment bar, 10s poll, timers & drawer
│   │   │   └── ticket-receipt-dialog.tsx       # Printable E-Ticket Receipt & WhatsApp Share modal
│   │   ├── providers/
│   │   │   └── query-provider.tsx
│   │   ├── routes/
│   │   │   └── routes-manager.tsx              # Route CRUD + drag/arrow stop reorder + boarding points
│   │   ├── trips/
│   │   │   └── trip-scheduler.tsx              # Trip scheduling, Bulk Schedule 7 Days & live occupancy
│   │   └── ui/
│   │       ├── badge.tsx
│   │       ├── button.tsx
│   │       ├── card.tsx
│   │       ├── input.tsx
│   │       ├── label.tsx
│   │       └── select.tsx
│   ├── db/
│   │   ├── index.ts                            # PostgreSQL Pool, Drizzle client & withTenantTransaction()
│   │   └── schema.ts                           # Strictly typed Drizzle ORM schema (all 11 tables)
│   └── lib/
│       ├── utils.ts
│       ├── coach/
│       │   └── engine.ts                       # Presets (36-berth, 45-seat, combo), grid painting, L/U auto-numbering & adjacent_seat_code computation
│       ├── engine/                             # Core Reservation & Ledger Engine
│       │   ├── availability.ts
│       │   ├── booking-management.ts           # Transactional cancelBooking (net CREDIT refund) & shiftBookingSeat
│       │   ├── booking.ts                      # confirmBooking with agent commission & net debit
│       │   ├── errors.ts                       # Includes InsufficientAgentCreditError, DuplicateLedgerReferenceError, PassengerNotFoundError
│       │   ├── index.ts
│       │   ├── ledger.ts                       # Double-entry booking debit/credit, agent commission, wallet adjustments & refunds
│       │   ├── locking.ts
│       │   ├── pnr.ts
│       │   ├── segment.ts
│       │   └── types.ts
│       ├── fares/
│       │   └── pairs.ts                        # Forward segment pair generator (from < to) & per-km bulk pricing
│       ├── http/
│       │   └── api-response.ts                 # Typed error-to-HTTP, ActionResult & agentSessionErrorResponse helpers
│       ├── pos/
│       │   └── receipt.ts                      # WhatsApp share URL & phone normalization helpers
│       ├── services/                           # RLS-enforced PostgreSQL Services
│       │   ├── agents.ts                       # Agent CRUD, ledger-derived summaries, wallet adjustments & CSV export
│       │   ├── bookings.ts                     # PNR/phone/date/user search, hydration & safe lock release
│       │   ├── coach-layouts.ts
│       │   ├── crew.ts                         # Crew departure list, stop/boarding-point manifest & boarding toggle
│       │   ├── errors.ts
│       │   ├── fare-matrix.ts
│       │   ├── index.ts
│       │   ├── operators.ts                    # Tenant directory, creation & resolveActingOperatorUser
│       │   ├── routes.ts
│       │   └── trips.ts                        # Trip occupancy queries, single/bulk scheduling & POS detail
│       ├── supabase/
│       │   ├── client.ts
│       │   └── server.ts
│       ├── tenant/
│       │   ├── agent-session.ts                # Agent Portal session & role permission helpers
│       │   └── session.ts                      # Tenant + acting staff user context resolution under RLS
│       └── validation/
│           ├── coach.ts
│           ├── engine.ts
│           ├── index.ts
│           ├── phase2.ts                       # Strict Zod schemas for layouts, routes/stops, boarding points & fare matrix
│           ├── phase3.ts                       # Strict Zod schemas for trips, POS locks/bookings, cancel & seat shift
│           └── phase4.ts                       # Strict Zod schemas for B2B agents, wallet adjustments, ledger filters & crew boarding
└── tests/
    ├── integration/
    │   ├── phase2-crud-rls.test.ts             # Phase 2 CRUD + multi-tenant RLS + Phase 1 interoperability tests
    │   ├── phase3-pos-and-bookings.test.ts     # Phase 3 trip scheduling, POS lock->confirm, cancel/CREDIT & seat shift RLS tests
    │   ├── phase4-agents-and-crew.test.ts      # Phase 4 B2B agent wallet, commission, credit limits, refund & crew boarding RLS tests
    │   ├── reservation-engine.test.ts
    │   └── rls-isolation.test.ts
    ├── setup/
    │   └── postgres.ts                         # Real PostgreSQL test harness (embedded-postgres + busos_app role)
    └── unit/
        ├── phase2-coach-and-fares.test.ts      # Presets, 2-cell sleepers, adjacency engine, pairs & Zod validation tests
        ├── phase3-validation-and-whatsapp.test.ts # Phase 3 Zod schemas & WhatsApp receipt URL tests
        ├── phase4-validation-and-csv.test.ts   # Phase 4 Zod schemas, role helpers & RFC-4180 CSV export tests
        └── segment-and-adjacency.test.ts
```

---

## 2. Phase 2, Phase 3 & Phase 4 Routes, Services & Components

### Dashboard Routes & Components

| Route | Component / Module | Capabilities |
|---|---|---|
| `/dashboard/layouts` | `CoachLayoutBuilder` (`src/components/layouts/coach-layout-builder.tsx`) | `LOWER`/`UPPER` deck tabs, interactive click & drag 2D grid (`SEATER`, vertical `2×1` & horizontal `1×2` `SLEEPER`, `AISLE`, `EMPTY`), 3 presets, `L1..`/`U1..` auto-numbering, automatic `adjacent_seat_code` computation, Zod validation, and `coach_layouts` CRUD. |
| `/dashboard/routes` | `RoutesManager` (`src/components/routes/routes-manager.tsx`) | Create/edit/toggle/delete routes linked to saved `coach_layout_id`, ordered stops (`stop_index: 0, 1, 2...`), arrival/departure offsets, dynamic `boarding_points_json`, and atomic `route_stops` persistence. |
| `/dashboard/routes/[id]/fares` | `FareMatrixEditor` (`src/components/fares/fare-matrix-editor.tsx`) | Auto-generates every valid forward segment pair `(from_stop_index < to_stop_index)`, spreadsheet-style editable table, **Bulk Apply** (weekend multiplier + per-km pricing), and atomic save to `fare_matrix`. |
| `/dashboard/trips` | `TripScheduler` (`src/components/trips/trip-scheduler.tsx`) | Schedule daily trips for any active route on a selected `travel_date`, **Bulk Schedule 7 Days**, edit `bus_number`, `driver_name`, `driver_phone`, `status` (`SCHEDULED \| DEPARTED \| COMPLETED \| CANCELLED`), live occupancy stats (`bookedSeatsCount / totalSeats`), date/route/status filters, and direct **Open POS** action. |
| `/dashboard/trips/[tripId]/pos` | `PosTerminal` (`src/components/pos/pos-terminal.tsx`), `CoachSeatMap` (`src/components/pos/coach-seat-map.tsx`), `TicketReceiptDialog` (`src/components/pos/ticket-receipt-dialog.tsx`) | High-speed counter POS: Segment Selector Bar calling Phase 1 `getTripAvailability` with automatic weekend multiplier pricing; exact `grid_json` Lower/Upper deck seat map (`AVAILABLE`, `SELECTED`, `BOOKED`, `LOCKED`, `FEMALE_ONLY`, `MALE_ONLY`); 5-minute `acquireSeatLock` / release with live `mm:ss` countdown timers; 10-second TanStack Query polling + invalidation; multi-passenger form (`boarding_point`/`dropping_point` from `route_stops.boarding_points_json`); visual & submit Ladies-only adjacency validation; atomic `confirmBooking` + printable E-Ticket Receipt modal & WhatsApp share (`https://wa.me/...`). |
| `/dashboard/bookings` | `BookingsManager` (`src/components/bookings/bookings-manager.tsx`) | Search bookings by PNR, passenger phone, trip travel date, or status; full & partial seat cancellation in a single PostgreSQL transaction updating status (`CANCELLED` / `PARTIAL_CANCEL`), releasing seats (healing Ladies adjacency), and writing atomic `CREDIT` refund entries to `ledger_entries`; atomic seat-to-seat shifting via live `CoachSeatMap` with overlap & Ladies adjacency validation; ticket reprint & WhatsApp share. |

### Phase 3 Engine, Services & REST API Endpoints

- **Reservation & Ledger Engine (`src/lib/engine/booking-management.ts`, `src/lib/engine/ledger.ts`)**:
  - `cancelBooking()` — canonical lock order (`trips` -> `bookings` -> `booking_passengers` -> `users`), marks target seats `CANCELLED`, transitions booking to `CANCELLED` or `PARTIAL_CANCEL`, and posts an atomic `CREDIT` refund entry via `applyBookingRefundLedgerPosting()` (restoring wallet balance on wallet/agent bookings, or balanced `CREDIT` refund + `DEBIT` counter payout on direct cash/UPI/card counter receipts).
  - `shiftBookingSeat()` — canonical lock order (`trips` -> `seat_locks` -> `bookings` -> `booking_passengers`), verifies target seat availability across overlapping segments & unexpired locks, re-validates Ladies Seat Adjacency (`resolveSeatGenderRestriction`), and updates `booking_passengers.seat_code` atomically.
- **Services (`src/lib/services/trips.ts`, `src/lib/services/bookings.ts`, `src/lib/services/operators.ts`)**:
  - `listTripsWithOccupancy()`, `getTripPosDetail()`, `createTrip()`, `bulkScheduleTrips()`, `updateTripDetails()`
  - `searchBookings()`, `getBookingDetailById()`, `releaseOwnSeatLocks()`
  - `resolveActingOperatorUser()` (ensures every tenant session resolves an active `users.id` row under RLS for locking/booking/cancellation auditing)
- **API Route Handlers**:
  - `GET /api/trips`, `POST /api/trips` (single & `BULK_7_DAYS`)
  - `GET /api/trips/[id]`, `PATCH /api/trips/[id]`
  - `GET /api/trips/[id]/availability`
  - `POST /api/trips/[id]/locks`, `DELETE /api/trips/[id]/locks`
  - `GET /api/bookings`, `POST /api/bookings`
  - `POST /api/bookings/[id]/cancel`
  - `POST /api/bookings/[id]/shift-seat`

### Phase 4 Routes, Services & Components (B2B Agent Portal + Mobile-First Crew Boarding Chart)

| Route | Component / Module | Capabilities |
|---|---|---|
| `/dashboard/agents` | `AgentsManager` (`src/components/agents/agents-manager.tsx`) | Admin/Branch Manager B2B agent CRUD (`credit_limit`, `commission_pct`, `is_active`), live Wallet Balance, Available Credit (`balance + credit_limit`), and Total Bookings derived strictly from `ledger_entries`; native `<dialog>` Wallet Recharge / Adjustment modal posting atomic `CREDIT` or `DEBIT` entries with UTR/reference ID and description. |
| `/dashboard/agents/[agentId]/ledger` | `AgentLedgerStatement` (`src/components/agents/agent-ledger-statement.tsx`) | Immutable append-only ledger history with date-range, entry type (`CREDIT`/`DEBIT`), and PNR/UTR search filters; clickable PNR badges opening E-Ticket receipt; RFC-4180 CSV statement export (`?format=csv`). |
| `/agent/book` | `AgentBookingPortal` (`src/components/agent/agent-booking-portal.tsx`), `AgentPortalHeader` (`src/components/agent/agent-portal-header.tsx`) | B2B Agent booking screen reusing `CoachSeatMap` + 5-min `acquireSeatLock` + `confirmBooking` (`channel = 'AGENT'`); live base fare, GST, gross fare, commission deduction (`base_fare * (commission_pct / 100)`), and net payable breakdown; atomic credit limit check raising `InsufficientAgentCreditError` (HTTP `402`). |
| `/agent/ledger` | `AgentSelfLedger` (`src/components/agent/agent-self-ledger.tsx`) | Agent self-service wallet summary, bookings list with E-Ticket reprint & atomic net-refund cancellation, and downloadable CSV ledger statement strictly scoped to own `user_id` + `operator_id`. |
| `/crew` | `CrewTripsList` (`src/components/crew/crew-trips-list.tsx`) | Mobile-first list of today's `SCHEDULED` / `DEPARTED` departures (with date & all-active toggles), bus number, route, driver phone link, and live boarding progress (`boardedCount / confirmedPassengersCount boarded`). |
| `/crew/trips/[tripId]` | `CrewBoardingChart` (`src/components/crew/crew-boarding-chart.tsx`) | Strictly mobile-first boarding chart (`44px+` touch targets, zero horizontal scroll): grouped by Stop (`route_stops`) and Boarding Point, stop & boarded/no-show filters, instant search by seat code / last 4 digits of phone / PNR / name, one-tap `tel:` call button, optimistic one-tap **Boarded** toggle (`PATCH /api/trips/[id]/boarding`), and clean print-ready **Trip Manifest** (`@media print`). |

- **Phase 4 Engine & Services**:
  - `applyBookingLedgerPosting()` (`src/lib/engine/ledger.ts`): For `channel === 'AGENT'`, locks `users` + latest `ledger_entries` row (`FOR UPDATE`), calculates `commission = base_fare * (commission_pct / 100)` and `net_payable = total_fare - commission`, enforces `(balance + credit_limit) >= net_payable` (throwing `InsufficientAgentCreditError`), and inserts an immutable `DEBIT` entry recording gross, commission, and net debit.
  - `cancelBooking()` (`src/lib/engine/booking-management.ts`): Reads original `:BOOKING` `DEBIT` entry so full & partial agent booking cancellations refund exact net debit (reversing commission proportionally).
  - `adjustUserWallet()` (`src/lib/engine/ledger.ts`) & `src/lib/services/agents.ts`: `listAgentsWithSummary`, `getAgentSummaryById`, `createAgent`, `updateAgent`, `adjustAgentWalletService`, `getAgentLedgerStatement`, `formatLedgerStatementCsv`.
  - `src/lib/services/crew.ts`: `listCrewTrips`, `getCrewTripManifest`, `togglePassengerBoarding`.
  - `src/lib/tenant/agent-session.ts`: `resolveAgentPortalSession` + role helpers (`isOperatorManagerRole`, `isCrewAccessRole`, `isCounterPosRole`).
- **Phase 4 API Route Handlers**:
  - `GET/POST /api/agents`, `GET/PATCH /api/agents/[id]`, `POST /api/agents/[id]/wallet`, `GET /api/agents/[id]/ledger`
  - `GET /api/agent/profile`, `POST /api/agent/switch`, `GET /api/agent/ledger`
  - `GET /api/agent/trips/[id]/availability`, `POST/DELETE /api/agent/trips/[id]/locks`
  - `GET/POST /api/agent/bookings`, `POST /api/agent/bookings/[id]/cancel`
  - `GET /api/crew/trips`, `GET/PATCH /api/trips/[id]/boarding`

---

## 3. Setting Tenant RLS Context (`busos_app`) in Queries & Actions

All 11 tables in `supabase/migrations/0001_initial_schema.sql` enable `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`. Policies authorize rows via `app.current_operator_id()` and `app.is_super_admin()`, which read transaction-local GUC settings (`app.current_operator_id`, `app.current_user_id`, `app.current_user_role`) with fallback to Supabase `request.jwt.claims`.

For all server-side queries, Server Actions, and Route Handlers:

1. **Always execute inside `withTenantTransaction()`** from `src/db/index.ts` (never run raw queries directly on a pooled connection without setting transaction-local context):
   ```ts
   import { getPool, withTenantTransaction } from '@/db';

   const result = await withTenantTransaction(
     getPool(),
     {
       operatorId,      // Required tenant UUID
       userId,          // Acting staff/agent user UUID
       userRole,        // e.g. 'OPERATOR_ADMIN' | 'AGENT' | 'COUNTER_CLERK'
       readOnly: true,  // Optional; sets BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY
     },
     async (client, txDb) => {
       // Inside this transaction, PostgreSQL applies:
       //   set_config('app.current_operator_id', $1, true)
       //   set_config('app.current_user_id', $2, true)
       //   set_config('app.current_user_role', $3, true)
     },
   );
   ```
2. **Server Session Resolution (`src/lib/tenant/session.ts`):**
   - `resolveTenantSession()` resolves active `operatorId` from Supabase Auth (`app_metadata.operator_id` when configured) or the HTTP-only `busos_operator_id` cookie (`BUSOS_DEFAULT_OPERATOR_ID` fallback), validates the active operator inside `withTenantTransaction`, and resolves `actingUser` (`userId`) via `resolveActingOperatorUser()` so POS locks, bookings, cancellations, and seat shifts always carry a valid `users.id`.
   - Under Next.js 16.5.0 `cacheComponents: true`, all routes/layouts reading request-scoped session data or `usePathname()` are wrapped in `<Suspense>` boundaries so static shells prerender cleanly.
3. **Fail-Closed Default:** If `app.current_operator_id` is unset or empty, `app.current_operator_id()` returns `NULL` and PostgreSQL RLS returns `0` rows on `SELECT` and rejects writes (`42501`).
4. **Non-Superuser Execution:** In production and tests (`tests/setup/postgres.ts`), application pools connect as the restricted role `busos_app` (`NOSUPERUSER NOBYPASSRLS`) so PostgreSQL strictly enforces every policy.

---

## 4. Running Tests & Verification Commands

The test suite requires **no external PostgreSQL or Docker setup**. `tests/setup/postgres.ts` automatically boots an ephemeral `embedded-postgres` cluster in `os.tmpdir()`, runs `supabase/migrations/0001_initial_schema.sql`, and provisions the `busos_app` role.

```bash
# Run full suite (Phase 1 + Phase 2 + Phase 3 + Phase 4 unit & real PostgreSQL RLS integration tests)
npm test

# Run pure unit tests only
npm run test:unit

# Run PostgreSQL integration & RLS tests only
npm run test:integration

# TypeScript strict check, ESLint, and Next.js production build
npm run typecheck
npm run lint
npm run build
```

---

## 5. Required Environment Variables

Defined in `.env.example`:

| Variable | Required For | Purpose |
|---|---|---|
| `DATABASE_URL` | App runtime, `drizzle-kit` migrations, `getPool()` | PostgreSQL connection string (`postgresql://...`) used by `src/db/index.ts` and `drizzle.config.ts`. Not required to run `npm test` or `npm run build`. |
| `NEXT_PUBLIC_SUPABASE_URL` | Browser & SSR Supabase clients | Supabase project URL used by `src/lib/supabase/client.ts` and `src/lib/supabase/server.ts`. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Browser & SSR Supabase clients | Supabase public anon key used by `src/lib/supabase/client.ts` and `src/lib/supabase/server.ts`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Admin/migration tasks (future phases) | Privileged Supabase key (server-only; never exposed to client components). |
