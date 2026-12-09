import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import EmbeddedPostgres from 'embedded-postgres';
import { Pool } from 'pg';
import type { CoachGridCell, OperatorSettings } from '@/lib/engine/types';

export interface TestPostgresContext {
  adminPool: Pool;
  appPool: Pool;
  adminConnectionString: string;
  appConnectionString: string;
  cleanup: () => Promise<void>;
}

async function getAvailablePort(): Promise<number> {
  return new Promise((resolvePort, reject) => {
    const server = createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close(() => reject(new Error('Failed to resolve ephemeral port')));
        return;
      }
      const { port } = address;
      server.close(() => resolvePort(port));
    });
  });
}

export async function createTestPostgres(): Promise<TestPostgresContext> {
  const migrationsDir = resolve(process.cwd(), 'supabase/migrations');
  const migrationFiles = readdirSync(migrationsDir)
    .filter((file) => file.endsWith('.sql'))
    .sort();
  const migrationSqls = migrationFiles.map((file) =>
    readFileSync(join(migrationsDir, file), 'utf8'),
  );

  const port = await getAvailablePort();
  const dataDir = mkdtempSync(join(tmpdir(), 'busos-pg-'));
  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    port,
    user: 'postgres',
    password: 'busos_test_password',
    persistent: true,
    onLog: () => {},
  });

  await pg.initialise();
  await pg.start();

  const adminConnectionString = `postgresql://postgres:busos_test_password@127.0.0.1:${port}/postgres`;
  const adminPool = new Pool({ connectionString: adminConnectionString, max: 10 });

  for (const sql of migrationSqls) {
    await adminPool.query(sql);
  }
  await adminPool.query(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'busos_app') THEN
        CREATE ROLE busos_app NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS LOGIN PASSWORD 'busos_app_password';
      END IF;
    END
    $$;
    GRANT USAGE ON SCHEMA public TO busos_app;
    GRANT USAGE ON SCHEMA app TO busos_app;
    GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA app TO busos_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO busos_app;
  `);

  const appConnectionString = `postgresql://busos_app:busos_app_password@127.0.0.1:${port}/postgres`;
  const appPool = new Pool({ connectionString: appConnectionString, max: 25 });

  return {
    adminPool,
    appPool,
    adminConnectionString,
    appConnectionString,
    cleanup: async () => {
      await appPool.end();
      await adminPool.end();
      await pg.stop();
      try {
        rmSync(dataDir, {
          recursive: true,
          force: true,
          maxRetries: 10,
          retryDelay: 150,
        });
      } catch {
        // Ignore transient Windows file handle release delay in OS temp dir
      }
    },
  };
}

/**
 * Builds a realistic 2x1 Sleeper+Seater coach layout with adjacent pairs:
 * - Lower Deck Row 0: L1 (window, adj L2) + L2 (aisle-side, adj L1) | AISLE | L3 (single window, adj null)
 * - Lower Deck Row 1: L4 (window, adj L5) + L5 (aisle-side, adj L4) | AISLE | L6 (single window, adj null)
 * - Upper Deck Row 0: U1 (sleeper, adj U2) + U2 (sleeper, adj U1) | AISLE | U3 (single sleeper, adj null)
 */
export function buildSampleCoachGrid(): CoachGridCell[] {
  return [
    {
      seat_code: 'L1',
      deck: 'LOWER',
      row: 0,
      col: 0,
      row_span: 1,
      col_span: 1,
      type: 'SEATER',
      is_window: true,
      adjacent_seat_code: 'L2',
    },
    {
      seat_code: 'L2',
      deck: 'LOWER',
      row: 0,
      col: 1,
      row_span: 1,
      col_span: 1,
      type: 'SEATER',
      is_window: false,
      adjacent_seat_code: 'L1',
    },
    {
      seat_code: null,
      deck: 'LOWER',
      row: 0,
      col: 2,
      row_span: 1,
      col_span: 1,
      type: 'AISLE',
      is_window: false,
      adjacent_seat_code: null,
    },
    {
      seat_code: 'L3',
      deck: 'LOWER',
      row: 0,
      col: 3,
      row_span: 1,
      col_span: 1,
      type: 'SEATER',
      is_window: true,
      adjacent_seat_code: null,
    },
    {
      seat_code: 'L4',
      deck: 'LOWER',
      row: 1,
      col: 0,
      row_span: 1,
      col_span: 1,
      type: 'SEATER',
      is_window: true,
      adjacent_seat_code: 'L5',
    },
    {
      seat_code: 'L5',
      deck: 'LOWER',
      row: 1,
      col: 1,
      row_span: 1,
      col_span: 1,
      type: 'SEATER',
      is_window: false,
      adjacent_seat_code: 'L4',
    },
    {
      seat_code: null,
      deck: 'LOWER',
      row: 1,
      col: 2,
      row_span: 1,
      col_span: 1,
      type: 'AISLE',
      is_window: false,
      adjacent_seat_code: null,
    },
    {
      seat_code: 'L6',
      deck: 'LOWER',
      row: 1,
      col: 3,
      row_span: 1,
      col_span: 1,
      type: 'SEATER',
      is_window: true,
      adjacent_seat_code: null,
    },
    {
      seat_code: 'U1',
      deck: 'UPPER',
      row: 0,
      col: 0,
      row_span: 2,
      col_span: 1,
      type: 'SLEEPER',
      is_window: true,
      adjacent_seat_code: 'U2',
    },
    {
      seat_code: 'U2',
      deck: 'UPPER',
      row: 0,
      col: 1,
      row_span: 2,
      col_span: 1,
      type: 'SLEEPER',
      is_window: false,
      adjacent_seat_code: 'U1',
    },
    {
      seat_code: null,
      deck: 'UPPER',
      row: 0,
      col: 2,
      row_span: 2,
      col_span: 1,
      type: 'AISLE',
      is_window: false,
      adjacent_seat_code: null,
    },
    {
      seat_code: 'U3',
      deck: 'UPPER',
      row: 0,
      col: 3,
      row_span: 2,
      col_span: 1,
      type: 'SLEEPER',
      is_window: true,
      adjacent_seat_code: null,
    },
  ];
}

export interface SeededOperatorFixture {
  operatorId: string;
  adminUserId: string;
  counterUserId: string;
  agentUserId: string;
  secondAgentUserId: string;
  coachLayoutId: string;
  routeId: string;
  tripId: string;
}

export async function seedOperatorFixture(
  adminPool: Pool,
  options: {
    slugSuffix: string;
    travelDate?: string; // YYYY-MM-DD (default Wednesday 2026-12-09)
    settings?: OperatorSettings;
    agentWalletBalance?: string;
    agentCreditLimit?: string;
    agentCommissionPct?: string;
  },
): Promise<SeededOperatorFixture> {
  const settings: OperatorSettings = options.settings ?? {
    gst_rate_pct: 5,
    default_lock_ttl_seconds: 300,
    enforce_male_adjacency: false,
    weekend_days: [0, 6],
    currency: 'INR',
  };

  const opRes = await adminPool.query<{ id: string }>(
    `INSERT INTO operators (name, slug, gst_number, domain, settings_json)
     VALUES ($1, $2, $3, $4, $5::jsonb)
     RETURNING id`,
    [
      `Operator ${options.slugSuffix}`,
      `op-${options.slugSuffix}`,
      `29ABCDE1234F1Z5`,
      `${options.slugSuffix}.busos.test`,
      JSON.stringify(settings),
    ],
  );
  const operatorId = opRes.rows[0].id;

  const insertUser = async (
    role: string,
    fullName: string,
    phone: string,
    walletBalance = '0.00',
    creditLimit = '0.00',
    commissionPct = '0.00',
  ) => {
    const res = await adminPool.query<{ id: string }>(
      `INSERT INTO users (operator_id, role, full_name, phone, wallet_balance, credit_limit, commission_pct, is_active)
       VALUES ($1, $2::user_role, $3, $4, $5::numeric, $6::numeric, $7::numeric, true)
       RETURNING id`,
      [operatorId, role, fullName, phone, walletBalance, creditLimit, commissionPct],
    );
    return res.rows[0].id;
  };

  const agentCommission = options.agentCommissionPct ?? '0.00';
  const adminUserId = await insertUser('OPERATOR_ADMIN', 'Admin User', '9000000001');
  const counterUserId = await insertUser('COUNTER_CLERK', 'Counter Clerk', '9000000002');
  const agentUserId = await insertUser(
    'AGENT',
    'Primary Agent',
    '9000000003',
    options.agentWalletBalance ?? '10000.00',
    options.agentCreditLimit ?? '5000.00',
    agentCommission,
  );
  const secondAgentUserId = await insertUser(
    'AGENT',
    'Secondary Agent',
    '9000000004',
    '10000.00',
    '5000.00',
    agentCommission,
  );

  const grid = buildSampleCoachGrid();
  const layoutRes = await adminPool.query<{ id: string }>(
    `INSERT INTO coach_layouts (operator_id, name, bus_type, total_seats, decks, grid_json)
     VALUES ($1, '2+1 AC Sleeper Seater', 'AC_SLEEPER_SEATER', 9, 2, $2::jsonb)
     RETURNING id`,
    [operatorId, JSON.stringify(grid)],
  );
  const coachLayoutId = layoutRes.rows[0].id;

  const routeRes = await adminPool.query<{ id: string }>(
    `INSERT INTO routes (operator_id, name, coach_layout_id, is_active)
     VALUES ($1, 'Bengaluru -> Hyderabad Express', $2, true)
     RETURNING id`,
    [operatorId, coachLayoutId],
  );
  const routeId = routeRes.rows[0].id;

  const stops = [
    { index: 0, city: 'Bengaluru', arr: 0, dep: 0 },
    { index: 1, city: 'Chikkaballapur', arr: 75, dep: 80 },
    { index: 2, city: 'Anantapur', arr: 210, dep: 220 },
    { index: 3, city: 'Kurnool', arr: 340, dep: 350 },
    { index: 4, city: 'Hyderabad', arr: 520, dep: 520 },
  ];

  for (const stop of stops) {
    await adminPool.query(
      `INSERT INTO route_stops (
        operator_id, route_id, stop_index, city_name, boarding_points_json,
        arrival_offset_mins, departure_offset_mins
      ) VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
      [
        operatorId,
        routeId,
        stop.index,
        stop.city,
        JSON.stringify([{ name: `${stop.city} Main Stand`, offset_mins: stop.dep }]),
        stop.arr,
        stop.dep,
      ],
    );
  }

  // Populate every valid (from < to) segment in fare_matrix
  for (let from = 0; from < stops.length; from += 1) {
    for (let to = from + 1; to < stops.length; to += 1) {
      const hops = to - from;
      const seaterFare = (hops * 300).toFixed(2);
      const sleeperFare = (hops * 500).toFixed(2);
      await adminPool.query(
        `INSERT INTO fare_matrix (
          operator_id, route_id, from_stop_index, to_stop_index,
          seater_fare, sleeper_fare, weekend_multiplier
        ) VALUES ($1, $2, $3, $4, $5::numeric, $6::numeric, 1.25)`,
        [operatorId, routeId, from, to, seaterFare, sleeperFare],
      );
    }
  }

  const tripRes = await adminPool.query<{ id: string }>(
    `INSERT INTO trips (
      operator_id, route_id, coach_layout_id, travel_date, bus_number,
      driver_name, driver_phone, status
    ) VALUES ($1, $2, $3, $4::date, 'KA-01-F-9988', 'Ramesh Kumar', '9880011223', 'SCHEDULED')
    RETURNING id`,
    [operatorId, routeId, coachLayoutId, options.travelDate ?? '2026-12-09'],
  );
  const tripId = tripRes.rows[0].id;

  return {
    operatorId,
    adminUserId,
    counterUserId,
    agentUserId,
    secondAgentUserId,
    coachLayoutId,
    routeId,
    tripId,
  };
}
