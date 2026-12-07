import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { withTenantTransaction } from '@/db';
import {
  acquireSeatLock,
  confirmBooking,
  getTripAvailability,
  TripNotFoundError,
} from '@/lib/engine';
import {
  createTestPostgres,
  seedOperatorFixture,
  type SeededOperatorFixture,
  type TestPostgresContext,
} from '../setup/postgres';

describe('Multi-tenant Row-Level Security (RLS) isolation across all 11 tables', () => {
  let ctx: TestPostgresContext;
  let opA: SeededOperatorFixture;
  let opB: SeededOperatorFixture;

  beforeAll(async () => {
    ctx = await createTestPostgres();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  beforeEach(async () => {
    await ctx.adminPool.query('TRUNCATE TABLE operators CASCADE');
    opA = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `alpha-${Date.now()}`,
    });
    opB = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `beta-${Date.now()}`,
    });

    // Seed locks, bookings, passengers, and ledger entries for BOTH operators
    await acquireSeatLock(
      {
        operatorId: opA.operatorId,
        tripId: opA.tripId,
        seatCodes: ['L3'],
        fromStopIndex: 0,
        toStopIndex: 2,
        userId: opA.agentUserId,
      },
      ctx.appPool,
    );
    await confirmBooking(
      {
        operatorId: opA.operatorId,
        tripId: opA.tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
        bookedByUserId: opA.agentUserId,
        channel: 'AGENT',
        passengers: [
          {
            seatCode: 'L1',
            name: 'Alpha Pax',
            age: 28,
            gender: 'FEMALE',
            phone: '9111111111',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Anantapur Main Stand',
          },
        ],
      },
      ctx.appPool,
    );

    await acquireSeatLock(
      {
        operatorId: opB.operatorId,
        tripId: opB.tripId,
        seatCodes: ['L3'],
        fromStopIndex: 0,
        toStopIndex: 2,
        userId: opB.agentUserId,
      },
      ctx.appPool,
    );
    await confirmBooking(
      {
        operatorId: opB.operatorId,
        tripId: opB.tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
        bookedByUserId: opB.agentUserId,
        channel: 'AGENT',
        passengers: [
          {
            seatCode: 'L1',
            name: 'Beta Pax',
            age: 35,
            gender: 'MALE',
            phone: '9222222222',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Anantapur Main Stand',
          },
        ],
      },
      ctx.appPool,
    );
  });

  it('isolates SELECT queries across all 11 tables under non-superuser busos_app role', async () => {
    await withTenantTransaction(
      ctx.appPool,
      { operatorId: opA.operatorId, userId: opA.adminUserId, userRole: 'OPERATOR_ADMIN' },
      async (client) => {
        const operatorsRes = await client.query<{ id: string }>('SELECT id FROM operators');
        expect(operatorsRes.rows.map((r) => r.id)).toEqual([opA.operatorId]);

        const tenantTables = [
          'users',
          'coach_layouts',
          'routes',
          'route_stops',
          'fare_matrix',
          'trips',
          'seat_locks',
          'bookings',
          'booking_passengers',
          'ledger_entries',
        ] as const;

        for (const table of tenantTables) {
          const res = await client.query<{ operator_id: string }>(
            `SELECT DISTINCT operator_id FROM ${table}`,
          );
          expect(res.rows.length).toBeGreaterThan(0);
          expect(res.rows.every((r) => r.operator_id === opA.operatorId)).toBe(true);
        }
      },
    );
  });

  it('fails closed when tenant context is missing and blocks cross-tenant writes', async () => {
    // Missing operatorId -> 0 rows visible across all tables
    const client = await ctx.appPool.connect();
    try {
      await client.query('BEGIN');
      const ops = await client.query('SELECT id FROM operators');
      const trips = await client.query('SELECT id FROM trips');
      const bookings = await client.query('SELECT id FROM bookings');
      expect(ops.rowCount).toBe(0);
      expect(trips.rowCount).toBe(0);
      expect(bookings.rowCount).toBe(0);
      await client.query('COMMIT');
    } finally {
      client.release();
    }

    // Operator A cannot insert a seat lock targeting Operator B
    await expect(
      withTenantTransaction(
        ctx.appPool,
        { operatorId: opA.operatorId, userRole: 'OPERATOR_ADMIN' },
        async (txClient) => {
          await txClient.query(
            `INSERT INTO seat_locks (
              operator_id, trip_id, seat_code, from_stop_index, to_stop_index,
              locked_by_user_id, expires_at
            ) VALUES ($1, $2, 'L6', 0, 2, $3, NOW() + interval '5 minutes')`,
            [opB.operatorId, opB.tripId, opB.agentUserId],
          );
        },
      ),
    ).rejects.toThrow(/row-level security policy/i);
  });

  it('blocks cross-tenant engine calls even if tripId from another tenant is supplied', async () => {
    await expect(
      getTripAvailability(
        {
          operatorId: opA.operatorId,
          tripId: opB.tripId,
          fromStopIndex: 0,
          toStopIndex: 2,
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(TripNotFoundError);
  });
});
