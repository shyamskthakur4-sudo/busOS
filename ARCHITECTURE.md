# BusOS — Enterprise Multi-Tenant Intercity Bus SaaS, Reservation Engine & GDS Architecture

> **System Classification:** Multi-Tenant B2B SaaS, Real-Time Segment Inventory Engine, Double-Entry Financial Ledger, and Global Distribution System (GDS)
> **Tech Stack:** Next.js 15+ (App Router), React 19, TypeScript (Strict), Tailwind CSS + Shadcn/UI, PostgreSQL (Supabase + Row-Level Security), Drizzle ORM + `pg`, Zod, TanStack Query

---

## 1. Architectural Principles

1. **Strict Multi-Tenant Isolation:** Every business table carries `operator_id UUID NOT NULL`. Isolation is enforced at **both** the application session boundary and the PostgreSQL Row-Level Security (`RLS`) layer (`ENABLE ROW LEVEL SECURITY` + `FORCE ROW LEVEL SECURITY`).
2. **Half-Open Segment Inventory (`[from_stop_index, to_stop_index)`):** A route with stops `0..N` models each seat's occupancy as a half-open interval over integer stop indices. Non-overlapping hand-offs at the same station (e.g., `0 -> 2` and `2 -> 4`) share the same physical seat cleanly.
3. **Zero Double-Booking via Pessimistic Row-Level Locking:** All seat holds (`seat_locks`) and booking confirmations (`bookings`) run inside PostgreSQL `READ COMMITTED` ACID transactions that first lock the parent `trips` row with `SELECT ... FOR UPDATE` before inspecting `seat_locks`, `bookings`, and `booking_passengers`.
4. **Canonical Deadlock-Free Lock Ordering:** Transactions acquire locks in deterministic table order: `trips` $\rightarrow$ `seat_locks` / `bookings` $\rightarrow$ `users` (wallet row). Cross-table lock inversion is structurally impossible.
5. **Immutable Double-Entry Ledger:** Every wallet mutation (`AGENT`, `BRANCH_MANAGER`, `COUNTER`, `D2C`, `GDS_API`) locks the `users` row with `SELECT ... FOR UPDATE`, validates purchasing power (`wallet_balance - debit >= -credit_limit`), and writes immutable rows into `ledger_entries` inside the same database transaction. A database `BEFORE UPDATE OR DELETE` trigger rejects ledger tampering.

---

## 2. Repository & Module Structure

```text
busOS/
├── ARCHITECTURE.md                     # Authoritative system & algorithm specification
├── drizzle.config.ts                   # Drizzle Kit configuration pointing to src/db/schema.ts
├── supabase/
│   └── migrations/
│       └── 0001_initial_schema.sql     # Complete DDL, indexes, triggers, and RLS policies
├── src/
│   ├── app/                            # Next.js App Router (UI shells, Server Actions, REST APIs)
│   │   ├── globals.css                 # Enterprise porcelain/slate/obsidian design tokens
│   │   ├── layout.tsx                  # Root layout with TanStack Query provider
│   │   └── page.tsx                    # System status & phased module overview
│   ├── components/
│   │   ├── providers/
│   │   │   └── query-provider.tsx      # TanStack QueryClientProvider (Phase 1 foundation)
│   │   └── ui/                         # Shadcn/UI enterprise primitives (Phase 1+ foundation)
│   ├── db/
│   │   ├── index.ts                    # PostgreSQL Pool, Drizzle client, & RLS transaction helper
│   │   └── schema.ts                   # Strictly typed Drizzle ORM schema (all 11 tables)
│   ├── lib/
│   │   ├── utils.ts                    # Classname & formatting utilities
│   │   ├── validation/                 # Zod schemas for engine inputs, coach grids, & API DTOs
│   │   │   ├── coach.ts
│   │   │   ├── engine.ts
│   │   │   └── index.ts
│   │   └── engine/                     # PHASE 1 CORE RESERVATION ENGINE (ACID + Concurrency)
│   │       ├── types.ts                # Domain types (SeatStatus, CoachGridCell, BookingResult, etc.)
│   │       ├── errors.ts               # Typed domain error hierarchy (Conflict, Gender, Credit, Tenant)
│   │       ├── segment.ts              # Interval overlap math & pure adjacency evaluation
│   │       ├── pnr.ts                  # Collision-resistant cryptographically random PNR generator
│   │       ├── ledger.ts               # Double-entry wallet debit/credit/recharge inside tx
│   │       ├── availability.ts         # Real-time segment seat availability engine
│   │       ├── locking.ts              # 5-min TTL seat lock acquisition, extension, release & cleanup
│   │       ├── booking.ts              # Transactional booking confirmation & atomic ledger settlement
│   │       └── index.ts                # Public barrel export
│   └── ... (Phase 2-5 modules: layout builder, POS, B2B agent portal, crew app, GDS v1 API)
└── tests/
    ├── setup/
    │   └── postgres.ts                 # Real PostgreSQL test harness (DATABASE_URL or embedded-postgres)
    ├── unit/
    │   └── segment-and-adjacency.test.ts
    └── integration/
        ├── reservation-engine.test.ts  # Overlap, concurrency (1 winner), ladies adjacency, ledger & RLS
        └── rls-isolation.test.ts       # Multi-tenant RLS boundary verification under non-superuser role
```

---

## 3. Normalized Multi-Tenant Database Schema (11 Tables)

Every business table carries `operator_id UUID NOT NULL` referencing `operators(id)` so Row-Level Security evaluates tenant ownership directly on every row without join-amplification.

| # | Table | Key Columns & Types | Primary Constraints & Composite Indexes |
|---|-------|---------------------|-----------------------------------------|
| 1 | `operators` | `id (UUID PK)`, `name`, `slug (UNIQUE)`, `gst_number`, `domain (UNIQUE)`, `settings_json (JSONB)`, `created_at` | Root tenant entity |
| 2 | `users` | `id (UUID PK)`, `operator_id (FK)`, `role (ENUM)`, `full_name`, `phone`, `wallet_balance (NUMERIC 12,2)`, `credit_limit (NUMERIC 12,2)`, `commission_pct (NUMERIC 5,2)`, `is_active` | `CHECK (wallet_balance >= -credit_limit)`, `INDEX (operator_id, role)` |
| 3 | `coach_layouts` | `id (UUID PK)`, `operator_id (FK)`, `name`, `bus_type`, `total_seats`, `decks (1 \| 2)`, `grid_json (JSONB)` | `CHECK (decks IN (1, 2))`, `INDEX (operator_id)` |
| 4 | `routes` | `id (UUID PK)`, `operator_id (FK)`, `name`, `coach_layout_id (FK)`, `is_active` | `INDEX (operator_id, is_active)` |
| 5 | `route_stops` | `id (UUID PK)`, `operator_id (FK)`, `route_id (FK)`, `stop_index`, `city_name`, `boarding_points_json (JSONB)`, `arrival_offset_mins`, `departure_offset_mins` | `UNIQUE (route_id, stop_index)`, `CHECK (stop_index >= 0)` |
| 6 | `fare_matrix` | `id (UUID PK)`, `operator_id (FK)`, `route_id (FK)`, `from_stop_index`, `to_stop_index`, `seater_fare`, `sleeper_fare`, `weekend_multiplier` | `UNIQUE (route_id, from_stop_index, to_stop_index)`, `CHECK (from_stop_index < to_stop_index)` |
| 7 | `trips` | `id (UUID PK)`, `operator_id (FK)`, `route_id (FK)`, `coach_layout_id (FK)`, `travel_date`, `bus_number`, `driver_name`, `driver_phone`, `status (ENUM)` | `INDEX (operator_id, travel_date, status)` |
| 8 | `seat_locks` | `id (UUID PK)`, `operator_id (FK)`, `trip_id (FK)`, `seat_code`, `from_stop_index`, `to_stop_index`, `locked_by_user_id (FK)`, `expires_at` | `COMPOSITE INDEX (trip_id, seat_code, expires_at)`, `CHECK (from_stop_index < to_stop_index)` |
| 9 | `bookings` | `id (UUID PK)`, `operator_id (FK)`, `pnr`, `trip_id (FK)`, `from_stop_index`, `to_stop_index`, `booked_by_user_id (FK)`, `channel (ENUM)`, `total_fare`, `gst_amount`, `status (ENUM)`, `created_at` | `UNIQUE (operator_id, pnr)`, `COMPOSITE INDEX (trip_id, status)`, `CHECK (from_stop_index < to_stop_index)` |
| 10 | `booking_passengers` | `id (UUID PK)`, `operator_id (FK)`, `booking_id (FK)`, `seat_code`, `name`, `age`, `gender (ENUM)`, `phone`, `boarding_point`, `dropping_point`, `is_boarded`, `status (CONFIRMED \| CANCELLED)` | `UNIQUE (booking_id, seat_code)`, `INDEX (booking_id, status)` |
| 11 | `ledger_entries` | `id (UUID PK)`, `operator_id (FK)`, `user_id (FK)`, `booking_id (FK NULL)`, `reference_id`, `type (DEBIT \| CREDIT)`, `amount`, `balance_after`, `description`, `created_at` | `CHECK (amount > 0)`, `UNIQUE (operator_id, user_id, reference_id, type)`, `INDEX (operator_id, user_id, created_at DESC)`, immutable `UPDATE/DELETE` trigger |

### `grid_json` Seat Cell Contract

```ts
type CoachGridCell = {
  seat_code: string | null;       // Null for AISLE / EMPTY structural cells
  deck: 'LOWER' | 'UPPER';
  row: number;
  col: number;
  row_span: number;
  col_span: number;
  type: 'SEATER' | 'SLEEPER' | 'AISLE' | 'EMPTY';
  is_window: boolean;
  adjacent_seat_code: string | null;
  gender_quota?: 'FEMALE_ONLY' | 'MALE_ONLY' | null; // Optional static quota
};
```

---

## 4. Row-Level Security (RLS) Design

All 11 tables execute `ALTER TABLE ... ENABLE ROW LEVEL SECURITY` and `ALTER TABLE ... FORCE ROW LEVEL SECURITY`.

Session context resolution supports **both** Supabase JWT claims (`auth.jwt()`) and pooled Drizzle/Node transactions (`SET LOCAL app.current_operator_id = '<uuid>'`):

```sql
CREATE OR REPLACE FUNCTION app.current_operator_id() RETURNS uuid AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_operator_id', true), '')::uuid,
    NULLIF((current_setting('request.jwt.claims', true)::jsonb ->> 'operator_id'), '')::uuid
  );
$$ LANGUAGE sql STABLE;

CREATE OR REPLACE FUNCTION app.current_user_role() RETURNS text AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_user_role', true), ''),
    NULLIF((current_setting('request.jwt.claims', true)::jsonb ->> 'user_role'), '')
  );
$$ LANGUAGE sql STABLE;
```

- Tenant rows satisfy: `app.current_user_role() = 'SUPER_ADMIN' OR operator_id = app.current_operator_id()`.
- On `operators`, rows satisfy: `app.current_user_role() = 'SUPER_ADMIN' OR id = app.current_operator_id()`.
- Every `WITH CHECK` clause mirrors the `USING` clause so cross-tenant writes are blocked by PostgreSQL itself.

---

## 5. Core Domain Algorithms (Phase 1)

### 5.1 Multi-Station Segment Overlap Algorithm

Given a route with stops $0, 1, \dots, N$ and a requested travel segment $[r_{\text{from}}, r_{\text{to}})$ where $0 \le r_{\text{from}} < r_{\text{to}} \le N$:

An existing occupancy interval $[e_{\text{from}}, e_{\text{to}})$ conflicts with $[r_{\text{from}}, r_{\text{to}})$ **if and only if**:

$$e_{\text{from}} < r_{\text{to}} \quad \land \quad e_{\text{to}} > r_{\text{from}}$$

**Boundary Proof:**
- Segment `0 -> 2` (`[0, 2)`) and segment `2 -> 4` (`[2, 4)`): $0 < 4 \land 2 > 2 \implies \text{false}$ (no conflict; passenger disembarks at stop 2 before next passenger boards at stop 2).
- Segment `0 -> 2` (`[0, 2)`) and segment `1 -> 3` (`[1, 3)`): $0 < 3 \land 2 > 1 \implies \text{true}$ (conflict on leg `1 -> 2`).

**Active Occupancy Sources:**
1. Confirmed/Active Passengers: `bookings.status IN ('CONFIRMED', 'PARTIAL_CANCEL')` AND `booking_passengers.status = 'CONFIRMED'` with `[bookings.from_stop_index, bookings.to_stop_index)`.
2. Unexpired Seat Locks: `seat_locks.expires_at > NOW()` with `[seat_locks.from_stop_index, seat_locks.to_stop_index)`.

### 5.2 Zero Double-Booking Concurrency Control

Because PostgreSQL `SELECT ... FOR UPDATE` cannot lock non-existent phantom rows in `seat_locks` or `bookings`, both `acquireSeatLock()` and `confirmBooking()` execute inside a `READ COMMITTED` PostgreSQL transaction using the following protocol:

1. **Tenant & Context Binding:** Set `SET LOCAL app.current_operator_id` inside the transaction.
2. **Anchor Row Lock:** Execute `SELECT ... FROM trips WHERE id = $1 AND operator_id = $2 FOR UPDATE`.
   - Any concurrent transaction attempting to lock or book any seat (including an adjacent seat!) on the same trip blocks deterministically until the first transaction commits or rolls back.
   - Because `READ COMMITTED` takes a fresh snapshot for each statement *after* acquiring the row lock, waiting transactions immediately observe newly committed `seat_locks` and `bookings`.
3. **Expired Lock Pruning:** Delete expired locks on `trip_id` (`WHERE trip_id = $1 AND expires_at <= NOW()`).
4. **Conflict & Adjacency Verification:** Lock existing `seat_locks` and active `bookings` for the trip, check segment overlap, and evaluate gender adjacency.
5. **Atomic Write:** Insert `seat_locks` (5-minute TTL) or `bookings` + `booking_passengers` + `ledger_entries` (and delete the confirming user's consumed `seat_locks`), then `COMMIT`.

### 5.3 Ladies Seat Adjacency Rule

For each bookable seat $S$ evaluated on $[r_{\text{from}}, r_{\text{to}})$:

1. **Direct Occupancy Precedence:**
   - If $S$ has an overlapping active passenger $\rightarrow$ `BOOKED`.
   - Else if $S$ has an overlapping unexpired lock $\rightarrow$ `LOCKED`.
2. **Adjacency Evaluation:**
   - Inspect every overlapping active passenger $P$ sitting on seat $A$ where $A.\text{adjacent\_seat\_code} = S.\text{seat\_code}$ OR $S.\text{adjacent\_seat\_code} = A.\text{seat\_code}$.
   - $P$ triggers single-traveler adjacency protection when $P$ does not have a companion booked on $S$ within the same booking (specifically: $P$ is a `FEMALE` passenger traveling alone in the booking, or without a non-female/companion occupant on $S$ in the same booking).
   - If any overlapping single `FEMALE` passenger sits adjacent to $S$, $S$ becomes **`FEMALE_ONLY`**.
   - If operator setting `settings_json.enforce_male_adjacency` is `true` and an overlapping single `MALE` passenger sits adjacent to $S$, or if $S$ carries a static `MALE_ONLY` quota, $S$ becomes **`MALE_ONLY`**.
   - Note: In a single `confirmBooking()` request containing two companions booking adjacent seats together (e.g., `L1: FEMALE` + `L2: MALE` on the same PNR), both seats belong to the same booking and are permitted together.
3. **Dynamic Cancellation Self-Healing:** Because adjacency is derived dynamically from active `CONFIRMED` passengers on overlapping segments, cancelling or partial-cancelling a booking automatically clears or updates `FEMALE_ONLY` flags on subsequent searches.

### 5.4 Double-Entry Financial Ledger

1. Lock the `users` row (`SELECT ... FROM users WHERE id = $1 AND operator_id = $2 FOR UPDATE`) **after** locking `trips` (canonical lock order).
2. Calculate fare from `fare_matrix` (`seater_fare` / `sleeper_fare` per seat × `weekend_multiplier` on weekend `travel_date`) plus GST (`gst_amount`, default `5%` from `operators.settings_json.gst_rate_pct`, `total_fare = base_fare + gst_amount`).
3. **Wallet-Backed Accounts (`channel === 'AGENT'` or `paymentMode === 'WALLET'`):**
   - Assert `wallet_balance - total_fare >= -credit_limit`; otherwise throw `InsufficientCreditError` and roll back the entire booking.
   - Update `users.wallet_balance = balance_after` and insert `DEBIT` row in `ledger_entries` with `booking_id`, `reference_id`, `amount = total_fare`, `balance_after`.
4. **Walk-In Counter / Online Direct Settlement (`COUNTER` / `D2C` / `GDS_API` with `CASH` / `UPI` / `CARD` / `ONLINE`):**
   - Record balanced double-entry rows inside the same transaction:
     1. `CREDIT` (`paymentMode` receipt from passenger, `reference_id = "<pnr>:RECEIPT"`, `balance_after = prior + total_fare`).
     2. `DEBIT` (booking fare settlement, `reference_id = "<pnr>:BOOKING"`, `balance_after = prior`).
   - Preserves `users.wallet_balance >= -credit_limit` while guaranteeing an immutable `DEBIT` + `CREDIT` audit trail for every PNR.

---

## 6. Phased Execution Roadmap

| Phase | Scope | Status |
|-------|-------|--------|
| **Phase 1** | Next.js 15+ / TS / Tailwind / Shadcn foundation, `ARCHITECTURE.md`, 11-table SQL schema + indexes + RLS, `src/lib/engine/` (`availability.ts`, `locking.ts`, `booking.ts`, `ledger.ts`), automated unit & real-Postgres concurrency/RLS tests | **In Progress (Executing Now)** |
| **Phase 2** | Visual Drag-and-Drop Coach Layout Builder (Lower/Upper Deck) + Route, Multi-Station Stops & Fare Matrix CRUD | Awaiting Approval |
| **Phase 3** | Operator POS Booking Screen (High-speed interactive seat map, keyboard shortcuts, instant ticket/WhatsApp share, cancellation & seat shifting) | Awaiting Approval |
| **Phase 4** | B2B Agent Portal (Credit limit enforcement, wallet recharge, commission engine) + Crew Mobile Boarding Chart App | Awaiting Approval |
| **Phase 5** | White-Label Operator D2C Storefront (dynamic subdomain routing) + Public GDS REST API (v1) with API key auth & idempotency keys | Awaiting Approval |
