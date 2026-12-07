# BusOS Phase 1 & Phase 2 Handoff

## 1. Folder Structure (Phase 1 + Phase 2)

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
│   │   ├── page.tsx                            # System overview + Operations Dashboard CTA
│   │   ├── api/
│   │   │   ├── layouts/
│   │   │   │   ├── route.ts                    # GET/POST /api/layouts (Zod + RLS)
│   │   │   │   └── [id]/route.ts               # GET/PUT/DELETE /api/layouts/[id]
│   │   │   ├── operators/
│   │   │   │   ├── route.ts                    # GET/POST /api/operators
│   │   │   │   └── switch/route.ts             # POST /api/operators/switch
│   │   │   └── routes/
│   │   │       ├── route.ts                    # GET/POST /api/routes (Zod + RLS)
│   │   │       └── [id]/
│   │   │           ├── route.ts                # GET/PUT/DELETE /api/routes/[id]
│   │   │           └── fares/route.ts          # GET/PUT /api/routes/[id]/fares
│   │   └── dashboard/
│   │       ├── actions.ts                      # Phase 2 Server Actions (Zod + RLS + revalidatePath)
│   │       ├── layout.tsx                      # Persistent sidebar shell + Active Operator Top Bar
│   │       ├── page.tsx                        # Redirects /dashboard -> /dashboard/layouts
│   │       ├── layouts/page.tsx                # Visual Coach Layout Builder route
│   │       ├── routes/
│   │       │   ├── page.tsx                    # Route & Multi-Station Stops Manager route
│   │       │   └── [id]/fares/page.tsx         # Auto-Generated Fare Matrix route
│   │       └── trips/page.tsx                  # Read-only Trips schedule (Phase 3 POS placeholder)
│   ├── components/
│   │   ├── dashboard/
│   │   │   ├── operator-topbar.tsx             # Active Operator badge, tenant switcher & create dialog
│   │   │   ├── shell.tsx                       # Persistent sidebar nav + mobile drawer + footer
│   │   │   └── tenant-guard.tsx                # Honest DB setup / initial operator onboarding card
│   │   ├── fares/
│   │   │   └── fare-matrix-editor.tsx          # Spreadsheet fare table + Bulk Apply (per-km & multiplier)
│   │   ├── layouts/
│   │   │   └── coach-layout-builder.tsx        # Deck toggle, 2D drag-paint canvas, presets & inspector
│   │   ├── providers/
│   │   │   └── query-provider.tsx
│   │   ├── routes/
│   │   │   └── routes-manager.tsx              # Route CRUD + drag/arrow stop reorder + boarding points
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
│       ├── engine/                             # Phase 1 Core Reservation Engine
│       │   ├── availability.ts
│       │   ├── booking.ts
│       │   ├── errors.ts
│       │   ├── index.ts
│       │   ├── ledger.ts
│       │   ├── locking.ts
│       │   ├── pnr.ts
│       │   ├── segment.ts
│       │   └── types.ts
│       ├── fares/
│       │   └── pairs.ts                        # Forward segment pair generator (from < to) & per-km bulk pricing
│       ├── http/
│       │   └── api-response.ts                 # Typed error-to-HTTP & ActionResult helpers
│       ├── services/                           # Phase 2 RLS-enforced PostgreSQL Services
│       │   ├── coach-layouts.ts
│       │   ├── errors.ts
│       │   ├── fare-matrix.ts
│       │   ├── index.ts
│       │   ├── operators.ts
│       │   ├── routes.ts
│       │   └── trips.ts
│       ├── supabase/
│       │   ├── client.ts
│       │   └── server.ts
│       ├── tenant/
│       │   └── session.ts                      # Tenant context resolution (Supabase JWT / busos_operator_id cookie)
│       └── validation/
│           ├── coach.ts
│           ├── engine.ts
│           ├── index.ts
│           └── phase2.ts                       # Strict Zod schemas for layouts, routes/stops, boarding points & fare matrix
└── tests/
    ├── integration/
    │   ├── phase2-crud-rls.test.ts             # Phase 2 CRUD + multi-tenant RLS + Phase 1 interoperability tests
    │   ├── reservation-engine.test.ts
    │   └── rls-isolation.test.ts
    ├── setup/
    │   └── postgres.ts                         # Real PostgreSQL test harness (embedded-postgres + busos_app role)
    └── unit/
        ├── phase2-coach-and-fares.test.ts      # Presets, 2-cell sleepers, adjacency engine, pairs & Zod validation tests
        └── segment-and-adjacency.test.ts
```

---

## 2. Phase 2 Routes, Components & Capabilities

| Route | Component / Module | Capabilities |
|---|---|---|
| `/dashboard/layouts` | `CoachLayoutBuilder` (`src/components/layouts/coach-layout-builder.tsx`) | `LOWER`/`UPPER` deck tabs, interactive click & drag 2D grid (`SEATER`, vertical `2×1` & horizontal `1×2` `SLEEPER`, `AISLE`, `EMPTY`), 3 one-click presets (`2+1 Sleeper 36-Berth`, `2+2 Seater 45-Seat`, `2+1 Seater+Sleeper Combo`), `L1..`/`U1..` auto-numbering, automatic `adjacent_seat_code` computation + manual inspector overrides, Zod validation, and `coach_layouts` CRUD. |
| `/dashboard/routes` | `RoutesManager` (`src/components/routes/routes-manager.tsx`) | Create/edit/toggle/delete routes linked to saved `coach_layout_id`, ordered stops (`stop_index: 0, 1, 2...`) with pointer drag-and-drop & up/down arrow reordering, arrival/departure offsets, dynamic `boarding_points_json` (`name`, `landmark`, `offset_mins`), and atomic `route_stops` persistence. |
| `/dashboard/routes/[id]/fares` | `FareMatrixEditor` (`src/components/fares/fare-matrix-editor.tsx`) | Auto-generates every valid forward segment pair `(from_stop_index < to_stop_index)`, spreadsheet-style editable table (`seater_fare`, `sleeper_fare`, `weekend_multiplier`) with Up/Down/Enter cell navigation, origin/destination filters, **Bulk Apply** (weekend multiplier + per-km base fare calculator), and atomic save to `fare_matrix`. |
| `/dashboard/trips` | `TripsDashboardPage` (`src/app/dashboard/trips/page.tsx`) | Read-only schedule overview of `trips` under RLS; full trip creation & POS seat map reserved for Phase 3. |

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
       userId,          // Optional acting user UUID
       userRole,        // e.g. 'OPERATOR_ADMIN' | 'AGENT' | 'COUNTER_CLERK'
       readOnly: true,  // Optional; sets BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY
     },
     async (client, txDb) => {
       // Inside this transaction, PostgreSQL applies:
       //   set_config('app.current_operator_id', $1, true)
       //   set_config('app.current_user_id', $2, true)
       //   set_config('app.current_user_role', $3, true)
       // Use `client.query(...)` for raw SQL / `SELECT ... FOR UPDATE`, or `txDb` (Drizzle).
     },
   );
   ```
2. **Server Session Resolution (`src/lib/tenant/session.ts`):**
   - `resolveTenantSession()` resolves active `operatorId` from Supabase Auth (`app_metadata.operator_id` when configured) or the HTTP-only `busos_operator_id` cookie (`BUSOS_DEFAULT_OPERATOR_ID` fallback), and validates the active operator strictly inside `withTenantTransaction`.
   - Under Next.js 16.5.0 `cacheComponents: true`, all routes/layouts reading request-scoped session data or `usePathname()` are wrapped in `<Suspense>` boundaries so static shells prerender cleanly.
3. **Fail-Closed Default:** If `app.current_operator_id` is unset or empty, `app.current_operator_id()` returns `NULL` and PostgreSQL RLS returns `0` rows on `SELECT` and rejects writes (`42501`).
4. **Non-Superuser Execution:** In production and tests (`tests/setup/postgres.ts`), application pools connect as the restricted role `busos_app` (`NOSUPERUSER NOBYPASSRLS`) so PostgreSQL strictly enforces every policy.

---

## 4. Running Tests & Verification Commands

The test suite requires **no external PostgreSQL or Docker setup**. `tests/setup/postgres.ts` automatically boots an ephemeral `embedded-postgres` cluster in `os.tmpdir()`, runs `supabase/migrations/0001_initial_schema.sql`, and provisions the `busos_app` role.

```bash
# Run full suite (Phase 1 + Phase 2 unit & real PostgreSQL RLS integration tests)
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
