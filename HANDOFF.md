# BusOS Phase 1, Phase 2, Phase 3, Phase 4 & Phase 5 Handoff

## 1. Folder Structure (Phase 1 – Phase 5)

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
│       ├── 0001_initial_schema.sql             # 11 core multi-tenant tables + RLS + ledger triggers
│       └── 0002_gds_and_idempotency.sql        # Additive Phase 5 tables: gds_api_keys & idempotency_keys + RLS
├── src/
│   ├── proxy.ts                                # Next.js 16 Proxy (replaces deprecated middleware.ts) for <operatorSlug>.<domain> -> /book/<operatorSlug>
│   ├── app/
│   │   ├── globals.css
│   │   ├── layout.tsx
│   │   ├── page.tsx                            # System overview + Phased Roadmap & Portal CTAs
│   │   ├── book/[operatorSlug]/                # White-Label Operator D2C Storefront (Phase 5)
│   │   │   ├── layout.tsx                      # Porcelain/obsidian storefront header & dynamic branding
│   │   │   ├── page.tsx                        # Trip search, CoachSeatMap, 5-min lock, Payment Hook & PNR receipt
│   │   │   └── ticket/page.tsx                 # Public PNR + Phone ticket lookup, print & WhatsApp share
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
│   │   │   ├── gds/
│   │   │   │   └── keys/
│   │   │   │       ├── route.ts                # GET/POST operator GDS API keys (SHA-256 hash only)
│   │   │   │       └── [id]/route.ts           # DELETE revoke GDS API key
│   │   │   ├── layouts/
│   │   │   │   ├── route.ts                    # GET/POST /api/layouts (Zod + RLS)
│   │   │   │   └── [id]/route.ts               # GET/PUT/DELETE /api/layouts/[id]
│   │   │   ├── operators/
│   │   │   │   ├── route.ts                    # GET/POST /api/operators
│   │   │   │   └── switch/route.ts             # POST /api/operators/switch
│   │   │   ├── public/book/[operatorSlug]/     # White-Label D2C Storefront APIs (Phase 5)
│   │   │   │   ├── bookings/route.ts           # POST confirm D2C booking (channel='D2C', lock ownership enforced)
│   │   │   │   ├── ticket/route.ts             # GET PNR + Phone ticket lookup
│   │   │   │   └── trips/
│   │   │   │       ├── route.ts                # GET scheduled trips by city & date
│   │   │   │       └── [tripId]/
│   │   │   │           ├── availability/route.ts # GET live segment seat map
│   │   │   │           └── locks/route.ts      # POST acquire 5-min hold / DELETE release owned lockIds
│   │   │   ├── routes/
│   │   │   │   ├── route.ts                    # GET/POST /api/routes (Zod + RLS)
│   │   │   │   └── [id]/
│   │   │   │       ├── route.ts                # GET/PUT/DELETE /api/routes/[id]
│   │   │   │       └── fares/route.ts          # GET/PUT /api/routes/[id]/fares
│   │   │   ├── trips/
│   │   │   │   ├── route.ts                    # GET occupancy / POST single & bulk 7-day schedule
│   │   │   │   └── [id]/
│   │   │   │       ├── route.ts                # GET POS detail / PATCH trip dispatch updates
│   │   │   │       ├── availability/route.ts   # GET live segment seat availability (10s polling)
│   │   │   │       ├── boarding/route.ts       # GET manifest / PATCH one-tap is_boarded toggle
│   │   │   │       └── locks/route.ts          # POST acquire 5-min TTL lock / DELETE release own locks
│   │   │   └── v1/gds/                         # Public GDS REST API v1 (x-api-key + Idempotency-Key)
│   │   │       ├── bookings/
│   │   │       │   ├── route.ts                # POST confirm GDS booking (channel='GDS_API')
│   │   │       │   └── [pnr]/cancel/route.ts   # POST atomic cancel by PNR + CREDIT refund
│   │   │       └── trips/
│   │   │           ├── route.ts                # GET trips?from=&to=&date=
│   │   │           └── [tripId]/
│   │   │               ├── availability/route.ts # GET full seat map + ladies_only flags
│   │   │               └── locks/route.ts      # POST acquire 5-min TTL seat lock
│   │   └── dashboard/
│   │       ├── actions.ts                      # Server Actions (Zod + RLS + revalidatePath)
│   │       ├── layout.tsx                      # Persistent sidebar shell + Active Operator Top Bar
│   │       ├── page.tsx                        # Redirects /dashboard -> /dashboard/layouts
│   │       ├── agents/                         # B2B Agent Management & Ledger routes (Phase 4)
│   │       │   ├── page.tsx                    # Agents directory, credit limits & wallet modal
│   │       │   └── [agentId]/ledger/page.tsx   # Immutable ledger statement & CSV export
│   │       ├── bookings/page.tsx               # Booking Management, Cancel/Refund & Seat Shift route
│   │       ├── gds/page.tsx                    # GDS Developer Console & D2C Storefront URLs (Phase 5)
│   │       ├── layouts/page.tsx                # Visual Coach Layout Builder route
│   │       ├── routes/
│   │       │   ├── page.tsx                    # Route & Multi-Station Stops Manager route
│   │       │   └── [id]/fares/page.tsx         # Auto-Generated Fare Matrix route
│   │       └── trips/
│   │           ├── page.tsx                    # Trip Scheduler & Dispatch route
│   │           └── [tripId]/pos/page.tsx       # High-Speed Counter POS Booking Screen route
│   ├── components/
│   │   ├── agent/                              # Phase 4 B2B Agent Portal UI
│   │   ├── agents/                             # Phase 4 Admin Agent Management UI
│   │   ├── book/                               # Phase 5 White-Label D2C Storefront UI
│   │   │   ├── d2c-storefront.tsx              # Apple/Polestar-clean search, CoachSeatMap, payment hook & ticket
│   │   │   ├── d2c-ticket-card.tsx             # Printable E-Ticket card & WhatsApp share
│   │   │   └── d2c-ticket-lookup.tsx           # Public PNR + Phone lookup screen
│   │   ├── bookings/
│   │   ├── crew/                               # Phase 4 Mobile-First Crew Boarding UI
│   │   ├── dashboard/
│   │   ├── fares/
│   │   ├── gds/                                # Phase 5 GDS Developer Console UI
│   │   │   └── gds-console.tsx                 # One-time API key modal, key management & curl quick-start
│   │   ├── layouts/
│   │   ├── pos/
│   │   ├── providers/
│   │   ├── routes/
│   │   ├── trips/
│   │   └── ui/
│   ├── db/
│   │   ├── index.ts                            # PostgreSQL Pool, Drizzle client & withTenantTransaction()
│   │   └── schema.ts                           # Strictly typed Drizzle ORM schema (13 tables)
│   └── lib/
│       ├── utils.ts
│       ├── coach/engine.ts
│       ├── engine/                             # Core Reservation & Ledger Engine
│       │   ├── availability.ts
│       │   ├── booking-management.ts           # cancelBooking / cancelBookingInTx & shiftBookingSeat
│       │   ├── booking.ts                      # confirmBooking / confirmBookingInTx (enforceProvidedLockIds)
│       │   ├── errors.ts                       # Includes GdsUnauthorizedError, IdempotencyKeyConflictError, etc.
│       │   ├── index.ts
│       │   ├── ledger.ts
│       │   ├── locking.ts                      # acquireSeatLock / acquireSeatLockInTx, releaseSeatLock
│       │   ├── pnr.ts
│       │   ├── segment.ts
│       │   └── types.ts
│       ├── fares/pairs.ts
│       ├── http/
│       │   ├── api-response.ts
│       │   └── gds-route.ts                    # Strict JSON body & integer query param helpers for GDS v1
│       ├── pos/receipt.ts
│       ├── routing/
│       │   └── subdomain.ts                    # Pure <operatorSlug>.<domain> -> /book/<operatorSlug> resolver
│       ├── services/                           # RLS-enforced PostgreSQL Services
│       │   ├── agents.ts
│       │   ├── bookings.ts
│       │   ├── coach-layouts.ts
│       │   ├── crew.ts
│       │   ├── errors.ts
│       │   ├── fare-matrix.ts
│       │   ├── gds.ts                          # GDS SHA-256 auth, key CRUD & atomic idempotency engine
│       │   ├── index.ts
│       │   ├── operators.ts                    # Includes getPublicOperatorBySlug & resolveChannelActorUser
│       │   ├── public-booking.ts               # Shared segment trip search, D2C checkout & PNR+Phone lookup
│       │   ├── routes.ts
│       │   └── trips.ts
│       ├── supabase/
│       ├── tenant/
│       └── validation/
│           ├── coach.ts
│           ├── engine.ts
│           ├── index.ts
│           ├── phase2.ts
│           ├── phase3.ts
│           ├── phase4.ts
│           └── phase5.ts                       # Strict Zod schemas for GDS v1 & D2C public endpoints
└── tests/
    ├── integration/
    │   ├── phase2-crud-rls.test.ts
    │   ├── phase3-pos-and-bookings.test.ts
    │   ├── phase4-agents-and-crew.test.ts
    │   ├── phase5-gds-and-d2c.test.ts          # GDS SHA-256 auth, idempotency replay/409, RLS & D2C E2E tests
    │   ├── reservation-engine.test.ts
    │   └── rls-isolation.test.ts
    ├── setup/
    │   └── postgres.ts                         # Real PostgreSQL test harness (runs 0001 + 0002 migrations + busos_app role)
    └── unit/
        ├── phase2-coach-and-fares.test.ts
        ├── phase3-validation-and-whatsapp.test.ts
        ├── phase4-validation-and-csv.test.ts
        ├── phase5-subdomain-and-gds-validation.test.ts
        └── segment-and-adjacency.test.ts
```

---

## 2. Phase 2 – Phase 5 Routes, Services & Components

### Phase 5 Deliverables: White-Label D2C Storefront, GDS Console & Public GDS API v1

| Route / Endpoint | Module | Capabilities |
|---|---|---|
| `/book/[operatorSlug]` | `D2cStorefront` (`src/components/book/d2c-storefront.tsx`) | Apple/Polestar-clean porcelain & obsidian consumer booking UI. Dynamically loads operator branding & active `route_stops` cities, searches scheduled trips, renders live `CoachSeatMap` with 5-minute `acquireSeatLock` (`channel = 'D2C'`) countdown timers, boarding/dropping selection, and a Payment Confirmation Hook (`Razorpay / UPI` drop-in ready with verified test-mode confirm) invoking `confirmBooking` (`channel = 'D2C'`). |
| `/book/[operatorSlug]/ticket` | `D2cTicketLookup` (`src/components/book/d2c-ticket-lookup.tsx`), `D2cTicketCard` | Public E-Ticket lookup by `PNR + Passenger Phone` (normalized digit verification under tenant RLS), printable boarding pass (`@media print`), and WhatsApp share. |
| `src/proxy.ts` (`<operatorSlug>.<domain>`) | `resolveSubdomainBookRewrite` (`src/lib/routing/subdomain.ts`) | Next.js 16 Proxy convention (replacing deprecated `src/middleware.ts`). Rewrites `<operatorSlug>.<domain>` (and `<operatorSlug>.localhost`) requests (`/`, `/ticket`, etc.) to `/book/<operatorSlug>` while leaving `localhost/book/[operatorSlug]`, `/dashboard`, `/agent`, `/crew`, and `/api/*` directly accessible. |
| `/dashboard/gds` | `GdsConsole` (`src/components/gds/gds-console.tsx`) | Operator GDS Developer Console: live D2C storefront & subdomain URLs, generate API keys (plaintext revealed **once** in a native `<dialog>` modal; only SHA-256 `key_hash` persisted), inspect `key_prefix` + `last_used_at`, revoke keys, and **Quick-Start API Reference** tab with copyable `curl` commands for all 5 v1 endpoints. |
| `GET /api/v1/gds/trips` | `src/app/api/v1/gds/trips/route.ts` | Authenticated via `x-api-key` (SHA-256 lookup). Searches active trips by `from`, `to`, `date`, returning stops, base/GST fares, and real-time segment-aware available seat counts. |
| `GET /api/v1/gds/trips/[tripId]/availability` | `src/app/api/v1/gds/trips/[tripId]/availability/route.ts` | Returns full seat map with `ladies_only` / `male_only` flags and per-seat fares for `[from_stop_index, to_stop_index)`. |
| `POST /api/v1/gds/trips/[tripId]/locks` | `src/app/api/v1/gds/trips/[tripId]/locks/route.ts` | Requires `Idempotency-Key`. Acquires 5-minute TTL seat lock (`acquireSeatLockInTx`) inside the atomic idempotency transaction. |
| `POST /api/v1/gds/bookings` | `src/app/api/v1/gds/bookings/route.ts` | Requires `Idempotency-Key`. Confirms booking (`channel = 'GDS_API'`, `confirmBookingInTx`), returns PNR + fare breakdown, replays identical retries without duplicate bookings/ledger entries, and returns `409 Conflict` on payload mismatch. |
| `POST /api/v1/gds/bookings/[pnr]/cancel` | `src/app/api/v1/gds/bookings/[pnr]/cancel/route.ts` | Requires `Idempotency-Key`. Atomically cancels full booking or subset of `seat_codes` by PNR, heals Ladies adjacency, and posts `CREDIT` refund to `ledger_entries`. |

*(Phase 2–4 Dashboard, Agent Portal, Crew App, and internal POS/Agent/Crew APIs remain active and unchanged under `src/app/dashboard/*`, `src/app/agent/*`, `src/app/crew/*`, and `src/app/api/*`.)*

---

## 3. Setting Tenant RLS Context (`busos_app`) & Migration `0002_gds_and_idempotency.sql`

All **13 tables** (`11` core tables from `0001_initial_schema.sql` + `gds_api_keys` and `idempotency_keys` from `0002_gds_and_idempotency.sql`) enable `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY`:

1. **`gds_api_keys`**: Stores only `key_prefix` and SHA-256 `key_hash` (never plaintext keys). Auth via `authenticateGdsApiKey()` resolves `operator_id`, rejects missing/invalid/revoked keys with `401`, updates `last_used_at` inside `withTenantTransaction()`, and executes all GDS operations inside `withTenantTransaction()`.
2. **`idempotency_keys`**: Enforces `UNIQUE (operator_id, idempotency_key)` and stores `request_path`, canonical SHA-256 `request_hash`, `response_status`, `response_body_json`, and `expires_at` (24h TTL). `executeIdempotentGdsMutation()` acquires a deterministic transaction-local `pg_advisory_xact_lock` and inserts the idempotency record in the **exact same ACID transaction** as the lock, booking, or cancellation.
3. **`busos_app` Role Grants**: `0002_gds_and_idempotency.sql` grants `SELECT, INSERT, UPDATE, DELETE` on `gds_api_keys` and `idempotency_keys` to `busos_app` when that role exists.

---

## 4. Running Tests & Verification Commands

`tests/setup/postgres.ts` automatically executes all SQL migrations in `supabase/migrations/` (`0001_initial_schema.sql` + `0002_gds_and_idempotency.sql`) against an ephemeral `embedded-postgres` cluster with the restricted `busos_app` (`NOSUPERUSER NOBYPASSRLS`) role.

```bash
# Run full suite (Phase 1 – Phase 5 unit & real PostgreSQL RLS integration tests)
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

## 5. Deployment & Environment Checklist

| Item | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string (`postgresql://...`) initialized with both `supabase/migrations/0001_initial_schema.sql` and `0002_gds_and_idempotency.sql`. |
| `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase project credentials for browser/SSR auth clients. |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-only Supabase key (never exposed to client bundles). |
| `NEXT_PUBLIC_ROOT_DOMAIN` (Optional) | Root domain (e.g. `busos.in`) enabling `<operatorSlug>.<domain>` subdomain rewrites via `src/proxy.ts` in production (wildcard DNS `*.busos.in` -> app origin). |
| Payment Gateway Hook | Wire production Razorpay / UPI order & HMAC signature verification inside `executePaymentConfirmationHook()` (`src/components/book/d2c-storefront.tsx`) and server verification before confirming `channel = 'D2C'`. |
