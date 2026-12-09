-- BusOS Phase 5 Migration (Additive)
-- Adds gds_api_keys and idempotency_keys with strict operator_id RLS policies.

-- ============================================================================
-- 1. GDS API KEYS (SHA-256 HASH ONLY; NEVER STORE PLAINTEXT KEYS)
-- ============================================================================

CREATE TABLE IF NOT EXISTS gds_api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (char_length(trim(name)) > 0),
  key_prefix text NOT NULL CHECK (char_length(trim(key_prefix)) > 0),
  key_hash text NOT NULL,
  is_active boolean NOT NULL DEFAULT true,
  last_used_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT gds_api_keys_key_hash_uniq UNIQUE (key_hash),
  CONSTRAINT gds_api_keys_key_hash_sha256_chk CHECK (char_length(key_hash) = 64)
);

CREATE INDEX IF NOT EXISTS idx_gds_api_keys_operator_active
  ON gds_api_keys (operator_id, is_active, created_at DESC);

-- ============================================================================
-- 2. IDEMPOTENCY KEYS (MUTATING GDS v1 ENDPOINT REPLAY PROTECTION)
-- ============================================================================

CREATE TABLE IF NOT EXISTS idempotency_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  operator_id uuid NOT NULL REFERENCES operators(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL CHECK (char_length(trim(idempotency_key)) > 0),
  request_path text NOT NULL,
  request_hash text NOT NULL CHECK (char_length(request_hash) = 64),
  response_status integer NOT NULL CHECK (response_status >= 100 AND response_status <= 599),
  response_body_json jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CONSTRAINT idempotency_keys_operator_key_uniq UNIQUE (operator_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_idempotency_keys_operator_expires
  ON idempotency_keys (operator_id, expires_at);

-- ============================================================================
-- 3. ROW-LEVEL SECURITY (RLS) ENABLED & FORCED
-- ============================================================================

DO $$
DECLARE
  tbl text;
  phase5_tables text[] := ARRAY[
    'gds_api_keys',
    'idempotency_keys'
  ];
BEGIN
  FOREACH tbl IN ARRAY phase5_tables LOOP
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

-- ============================================================================
-- 4. ROLE GRANTS FOR NON-SUPERUSER APPLICATION ROLE (busos_app)
-- ============================================================================

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'busos_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE gds_api_keys, idempotency_keys TO busos_app;
  END IF;
END
$$;
