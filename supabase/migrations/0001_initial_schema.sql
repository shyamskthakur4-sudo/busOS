-- BusOS Initial Schema Migration (Phase 1)
-- Multi-tenant B2B SaaS, Reservation Engine & Double-Entry Ledger
-- Enforces strict tenant isolation (operator_id + FORCE RLS) on all 11 tables.

-- ============================================================================
-- 1. APPLICATION SESSION / RLS HELPER SCHEMA
-- ============================================================================

CREATE SCHEMA IF NOT EXISTS app;

CREATE OR REPLACE FUNCTION app.current_operator_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(
    COALESCE(
      NULLIF(current_setting('app.current_operator_id', true), ''),
      NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'operator_id'
    ),
    ''
  )::uuid;
$$;

CREATE OR REPLACE FUNCTION app.current_user_id()
RETURNS uuid
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(
    COALESCE(
      NULLIF(current_setting('app.current_user_id', true), ''),
      NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'
    ),
    ''
  )::uuid;
$$;

CREATE OR REPLACE FUNCTION app.current_user_role()
RETURNS text
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(
    NULLIF(current_setting('app.current_user_role', true), ''),
    NULLIF(current_setting('request.jwt.claims', true), '')::jsonb ->> 'user_role',
    ''
  );
$$;

CREATE OR REPLACE FUNCTION app.is_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
AS $$
  SELECT app.current_user_role() = 'SUPER_ADMIN';
$$;

-- ============================================================================
-- 2. ENUM TYPES
-- ============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'user_role') THEN
    CREATE TYPE user_role AS ENUM (
      'SUPER_ADMIN',
      'OPERATOR_ADMIN',
      'BRANCH_MANAGER',
      'COUNTER_CLERK',
      'AGENT',
      'CREW'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'trip_status') THEN
    CREATE TYPE trip_status AS ENUM (
      'SCHEDULED',
      'DEPARTED',
      'COMPLETED',
      'CANCELLED'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'booking_channel') THEN
    CREATE TYPE booking_channel AS ENUM (
      'COUNTER',
      'AGENT',
      'D2C',
      'GDS_API'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'booking_status') THEN
    CREATE TYPE booking_status AS ENUM (
      'CONFIRMED',
      'CANCELLED',
      'PARTIAL_CANCEL'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'passenger_gender') THEN
    CREATE TYPE passenger_gender AS ENUM (
      'MALE',
      'FEMALE',
      'OTHER'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'passenger_status') THEN
    CREATE TYPE passenger_status AS ENUM (
      'CONFIRMED',
      'CANCELLED'
    );
  END IF;

  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'ledger_entry_type') THEN
    CREATE TYPE ledger_entry_type AS ENUM (
      'DEBIT',
      'CREDIT'
    );
  END IF;
END
$$;

-- ============================================================================
-- 3. CORE TABLES (11 NORMALIZED MULTI-TENANT TABLES)
-- ============================================================================

-- 3.1 operators
CREATE TABLE IF NOT EXISTS operators (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  gst_number text,
  domain text UNIQUE,
  settings_json jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 3.2 users
CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  role user_role NOT NULL,
  full_name text NOT NULL,
  phone text NOT NULL,
  wallet_balance numeric(12, 2) NOT NULL DEFAULT 0.00,
  credit_limit numeric(12, 2) NOT NULL DEFAULT 0.00 CHECK (credit_limit >= 0),
  commission_pct numeric(5, 2) NOT NULL DEFAULT 0.00 CHECK (commission_pct >= 0 AND commission_pct <= 100),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT users_wallet_within_credit CHECK (wallet_balance >= -credit_limit),
  CONSTRAINT users_operator_id_id_uniq UNIQUE (operator_id, id)
);

CREATE INDEX IF NOT EXISTS idx_users_operator_role ON users (operator_id, role);
CREATE INDEX IF NOT EXISTS idx_users_operator_phone ON users (operator_id, phone);

-- 3.3 coach_layouts
CREATE TABLE IF NOT EXISTS coach_layouts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  name text NOT NULL,
  bus_type text NOT NULL,
  total_seats integer NOT NULL CHECK (total_seats > 0),
  decks smallint NOT NULL CHECK (decks IN (1, 2)),
  grid_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT coach_layouts_operator_id_id_uniq UNIQUE (operator_id, id)
);

CREATE INDEX IF NOT EXISTS idx_coach_layouts_operator ON coach_layouts (operator_id);

-- 3.4 routes
CREATE TABLE IF NOT EXISTS routes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  name text NOT NULL,
  coach_layout_id uuid NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT routes_operator_id_id_uniq UNIQUE (operator_id, id),
  CONSTRAINT routes_operator_layout_fk
    FOREIGN KEY (operator_id, coach_layout_id)
    REFERENCES coach_layouts (operator_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_routes_operator_active ON routes (operator_id, is_active);

-- 3.5 route_stops
CREATE TABLE IF NOT EXISTS route_stops (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  route_id uuid NOT NULL,
  stop_index integer NOT NULL CHECK (stop_index >= 0),
  city_name text NOT NULL,
  boarding_points_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  arrival_offset_mins integer NOT NULL CHECK (arrival_offset_mins >= 0),
  departure_offset_mins integer NOT NULL CHECK (departure_offset_mins >= arrival_offset_mins),
  CONSTRAINT route_stops_route_stop_uniq UNIQUE (route_id, stop_index),
  CONSTRAINT route_stops_operator_route_fk
    FOREIGN KEY (operator_id, route_id)
    REFERENCES routes (operator_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_route_stops_operator_route ON route_stops (operator_id, route_id, stop_index);

-- 3.6 fare_matrix
CREATE TABLE IF NOT EXISTS fare_matrix (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  route_id uuid NOT NULL,
  from_stop_index integer NOT NULL CHECK (from_stop_index >= 0),
  to_stop_index integer NOT NULL,
  seater_fare numeric(10, 2) NOT NULL CHECK (seater_fare >= 0),
  sleeper_fare numeric(10, 2) NOT NULL CHECK (sleeper_fare >= 0),
  weekend_multiplier numeric(5, 2) NOT NULL DEFAULT 1.00 CHECK (weekend_multiplier > 0),
  CONSTRAINT fare_matrix_segment_order_chk CHECK (from_stop_index < to_stop_index),
  CONSTRAINT fare_matrix_route_segment_uniq UNIQUE (route_id, from_stop_index, to_stop_index),
  CONSTRAINT fare_matrix_operator_route_fk
    FOREIGN KEY (operator_id, route_id)
    REFERENCES routes (operator_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_fare_matrix_operator_route ON fare_matrix (operator_id, route_id);

-- 3.7 trips
CREATE TABLE IF NOT EXISTS trips (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  route_id uuid NOT NULL,
  coach_layout_id uuid NOT NULL,
  travel_date date NOT NULL,
  bus_number text NOT NULL,
  driver_name text NOT NULL,
  driver_phone text NOT NULL,
  status trip_status NOT NULL DEFAULT 'SCHEDULED',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT trips_operator_id_id_uniq UNIQUE (operator_id, id),
  CONSTRAINT trips_operator_route_fk
    FOREIGN KEY (operator_id, route_id)
    REFERENCES routes (operator_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT trips_operator_layout_fk
    FOREIGN KEY (operator_id, coach_layout_id)
    REFERENCES coach_layouts (operator_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_trips_operator_date_status ON trips (operator_id, travel_date, status);

-- 3.8 seat_locks (5-minute TTL holds with required composite index)
CREATE TABLE IF NOT EXISTS seat_locks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  trip_id uuid NOT NULL,
  seat_code text NOT NULL,
  from_stop_index integer NOT NULL CHECK (from_stop_index >= 0),
  to_stop_index integer NOT NULL,
  locked_by_user_id uuid NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT seat_locks_segment_order_chk CHECK (from_stop_index < to_stop_index),
  CONSTRAINT seat_locks_operator_trip_fk
    FOREIGN KEY (operator_id, trip_id)
    REFERENCES trips (operator_id, id)
    ON DELETE CASCADE,
  CONSTRAINT seat_locks_operator_user_fk
    FOREIGN KEY (operator_id, locked_by_user_id)
    REFERENCES users (operator_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_seat_locks_trip_seat_expires
  ON seat_locks (trip_id, seat_code, expires_at);
CREATE INDEX IF NOT EXISTS idx_seat_locks_operator_trip
  ON seat_locks (operator_id, trip_id);

-- 3.9 bookings (with required composite index)
CREATE TABLE IF NOT EXISTS bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  pnr text NOT NULL,
  trip_id uuid NOT NULL,
  from_stop_index integer NOT NULL CHECK (from_stop_index >= 0),
  to_stop_index integer NOT NULL,
  booked_by_user_id uuid NOT NULL,
  channel booking_channel NOT NULL,
  total_fare numeric(12, 2) NOT NULL CHECK (total_fare >= 0),
  gst_amount numeric(12, 2) NOT NULL CHECK (gst_amount >= 0),
  status booking_status NOT NULL DEFAULT 'CONFIRMED',
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bookings_segment_order_chk CHECK (from_stop_index < to_stop_index),
  CONSTRAINT bookings_operator_id_id_uniq UNIQUE (operator_id, id),
  CONSTRAINT bookings_operator_pnr_uniq UNIQUE (operator_id, pnr),
  CONSTRAINT bookings_operator_trip_fk
    FOREIGN KEY (operator_id, trip_id)
    REFERENCES trips (operator_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT bookings_operator_user_fk
    FOREIGN KEY (operator_id, booked_by_user_id)
    REFERENCES users (operator_id, id)
    ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_bookings_trip_status
  ON bookings (trip_id, status);
CREATE INDEX IF NOT EXISTS idx_bookings_operator_created
  ON bookings (operator_id, created_at DESC);

-- 3.10 booking_passengers
CREATE TABLE IF NOT EXISTS booking_passengers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  booking_id uuid NOT NULL,
  seat_code text NOT NULL,
  name text NOT NULL,
  age smallint NOT NULL CHECK (age >= 0 AND age <= 125),
  gender passenger_gender NOT NULL,
  phone text NOT NULL,
  boarding_point text NOT NULL,
  dropping_point text NOT NULL,
  is_boarded boolean NOT NULL DEFAULT false,
  status passenger_status NOT NULL DEFAULT 'CONFIRMED',
  CONSTRAINT booking_passengers_booking_seat_uniq UNIQUE (booking_id, seat_code),
  CONSTRAINT booking_passengers_operator_booking_fk
    FOREIGN KEY (operator_id, booking_id)
    REFERENCES bookings (operator_id, id)
    ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_booking_passengers_booking_status
  ON booking_passengers (booking_id, status);
CREATE INDEX IF NOT EXISTS idx_booking_passengers_operator_booking
  ON booking_passengers (operator_id, booking_id);

-- 3.11 ledger_entries (immutable double-entry financial ledger)
CREATE TABLE IF NOT EXISTS ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  booking_id uuid,
  reference_id text NOT NULL,
  type ledger_entry_type NOT NULL,
  amount numeric(12, 2) NOT NULL CHECK (amount > 0),
  balance_after numeric(12, 2) NOT NULL,
  description text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT ledger_entries_operator_user_fk
    FOREIGN KEY (operator_id, user_id)
    REFERENCES users (operator_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT ledger_entries_operator_booking_fk
    FOREIGN KEY (operator_id, booking_id)
    REFERENCES bookings (operator_id, id)
    ON DELETE RESTRICT,
  CONSTRAINT ledger_entries_idempotent_ref_uniq
    UNIQUE (operator_id, user_id, reference_id, type)
);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_operator_user_created
  ON ledger_entries (operator_id, user_id, created_at DESC);

-- ============================================================================
-- 4. IMMUTABILITY TRIGGER ON LEDGER_ENTRIES
-- ============================================================================

CREATE OR REPLACE FUNCTION app.prevent_ledger_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'ledger_entries are immutable and cannot be modified or deleted'
    USING ERRCODE = '42501';
END;
$$;

DROP TRIGGER IF EXISTS trg_ledger_entries_immutable ON ledger_entries;
CREATE TRIGGER trg_ledger_entries_immutable
  BEFORE UPDATE OR DELETE ON ledger_entries
  FOR EACH ROW
  EXECUTE FUNCTION app.prevent_ledger_mutation();

-- ============================================================================
-- 5. ROW-LEVEL SECURITY (RLS) ENABLED & FORCED ON ALL 11 TABLES
-- ============================================================================

ALTER TABLE operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE operators FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_operators ON operators;
CREATE POLICY tenant_isolation_operators ON operators
  FOR ALL
  USING (app.is_super_admin() OR id = app.current_operator_id())
  WITH CHECK (app.is_super_admin() OR id = app.current_operator_id());

DO $$
DECLARE
  tbl text;
  tenant_tables text[] := ARRAY[
    'users',
    'coach_layouts',
    'routes',
    'route_stops',
    'fare_matrix',
    'trips',
    'seat_locks',
    'bookings',
    'booking_passengers',
    'ledger_entries'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_%I ON %I;', tbl, tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_%I ON %I FOR ALL USING (app.is_super_admin() OR operator_id = app.current_operator_id()) WITH CHECK (app.is_super_admin() OR operator_id = app.current_operator_id());',
      tbl,
      tbl
    );
  END LOOP;
END
$$;
