import { NextRequest } from 'next/server';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { POST as publicBookConfirmPost } from '@/app/api/public/book/[operatorSlug]/bookings/route';
import { GET as publicBookTicketGet } from '@/app/api/public/book/[operatorSlug]/ticket/route';
import { GET as publicBookAvailabilityGet } from '@/app/api/public/book/[operatorSlug]/trips/[tripId]/availability/route';
import { POST as publicBookLockPost } from '@/app/api/public/book/[operatorSlug]/trips/[tripId]/locks/route';
import { GET as publicBookTripsGet } from '@/app/api/public/book/[operatorSlug]/trips/route';
import { POST as gdsBookingsPost } from '@/app/api/v1/gds/bookings/route';
import { POST as gdsBookingCancelPost } from '@/app/api/v1/gds/bookings/[pnr]/cancel/route';
import { GET as gdsTripAvailabilityGet } from '@/app/api/v1/gds/trips/[tripId]/availability/route';
import { POST as gdsTripLocksPost } from '@/app/api/v1/gds/trips/[tripId]/locks/route';
import { GET as gdsTripsGet } from '@/app/api/v1/gds/trips/route';
import { withTenantTransaction } from '@/db';
import {
  createGdsApiKey,
  getD2cStorefrontCatalog,
  hashGdsApiKey,
  listGdsApiKeys,
  revokeGdsApiKey,
} from '@/lib/services';
import {
  createTestPostgres,
  seedOperatorFixture,
  type TestPostgresContext,
} from '../setup/postgres';

const globalForPg = globalThis as typeof globalThis & {
  __busosPgPool?: import('pg').Pool;
  __busosPgUrl?: string;
};

describe('Phase 5 D2C Storefront + Public GDS REST API v1 (Real PostgreSQL busos_app RLS)', () => {
  let ctx: TestPostgresContext;
  let originalDatabaseUrl: string | undefined;

  beforeAll(async () => {
    originalDatabaseUrl = process.env.DATABASE_URL;
    ctx = await createTestPostgres();
    process.env.DATABASE_URL = ctx.appConnectionString;
  });

  afterAll(async () => {
    if (globalForPg.__busosPgPool) {
      await globalForPg.__busosPgPool.end();
      delete globalForPg.__busosPgPool;
      delete globalForPg.__busosPgUrl;
    }
    if (originalDatabaseUrl === undefined) {
      delete process.env.DATABASE_URL;
    } else {
      process.env.DATABASE_URL = originalDatabaseUrl;
    }
    await ctx.cleanup();
  });

  beforeEach(async () => {
    await ctx.adminPool.query('TRUNCATE TABLE operators CASCADE');
  });

  it('creates SHA-256 GDS API keys, rejects invalid/revoked keys with 401, and enforces cross-tenant RLS isolation', async () => {
    const opA = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `gds-alpha-${Date.now()}`,
      travelDate: '2026-12-09',
    });
    const opB = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `gds-beta-${Date.now()}`,
      travelDate: '2026-12-09',
    });

    const createdA = await createGdsApiKey(
      {
        operatorId: opA.operatorId,
        userId: opA.adminUserId,
        userRole: 'OPERATOR_ADMIN',
        payload: { name: 'RedBus OTA Key' },
      },
      ctx.appPool,
    );

    expect(createdA.plaintextKey).toMatch(/^busos_gds_live_/);
    expect(createdA.key.keyPrefix).toBe(createdA.plaintextKey.slice(0, 22));
    expect(createdA.key.isActive).toBe(true);

    // Verify plaintext key is NEVER stored in PostgreSQL; only SHA-256 hash exists
    const rawDbRes = await ctx.adminPool.query<{
      key_hash: string;
      key_prefix: string;
    }>('SELECT key_hash, key_prefix FROM gds_api_keys WHERE id = $1', [
      createdA.key.id,
    ]);
    expect(rawDbRes.rows[0].key_hash).toBe(hashGdsApiKey(createdA.plaintextKey));
    expect(rawDbRes.rows[0].key_hash).not.toContain(createdA.plaintextKey);

    // Missing or invalid key -> 401
    const missingKeyRes = await gdsTripsGet(
      new NextRequest(
        'http://localhost/api/v1/gds/trips?from=Bengaluru&to=Hyderabad&date=2026-12-09',
      ),
    );
    expect(missingKeyRes.status).toBe(401);

    const badKeyRes = await gdsTripsGet(
      new NextRequest(
        'http://localhost/api/v1/gds/trips?from=Bengaluru&to=Hyderabad&date=2026-12-09',
        { headers: { 'x-api-key': 'busos_gds_live_invalid_secret' } },
      ),
    );
    expect(badKeyRes.status).toBe(401);

    // Valid Operator A key -> 200 and updates last_used_at
    const okTripsRes = await gdsTripsGet(
      new NextRequest(
        'http://localhost/api/v1/gds/trips?from=Bengaluru&to=Anantapur&date=2026-12-09',
        { headers: { 'x-api-key': createdA.plaintextKey } },
      ),
    );
    expect(okTripsRes.status).toBe(200);
    const okTripsBody = (await okTripsRes.json()) as {
      operator: { id: string };
      trips: Array<{ tripId: string; availableSeatsCount: number }>;
    };
    expect(okTripsBody.operator.id).toBe(opA.operatorId);
    expect(okTripsBody.trips).toHaveLength(1);
    expect(okTripsBody.trips[0].tripId).toBe(opA.tripId);
    expect(okTripsBody.trips[0].availableSeatsCount).toBe(9);

    const listedAfterUse = await listGdsApiKeys(
      { operatorId: opA.operatorId, userId: opA.adminUserId },
      ctx.appPool,
    );
    expect(listedAfterUse[0].lastUsedAt).not.toBeNull();

    // Cross-tenant isolation: Operator A key CANNOT inspect Operator B's tripId
    const crossTenantAvailRes = await gdsTripAvailabilityGet(
      new NextRequest(
        `http://localhost/api/v1/gds/trips/${opB.tripId}/availability?from_stop_index=0&to_stop_index=2`,
        { headers: { 'x-api-key': createdA.plaintextKey } },
      ),
      { params: Promise.resolve({ tripId: opB.tripId }) },
    );
    expect(crossTenantAvailRes.status).toBe(404);

    // Operator B RLS context sees 0 of Operator A's keys and cannot write into Operator A
    const keysSeenByB = await listGdsApiKeys(
      { operatorId: opB.operatorId, userId: opB.adminUserId },
      ctx.appPool,
    );
    expect(keysSeenByB).toHaveLength(0);

    await expect(
      withTenantTransaction(
        ctx.appPool,
        { operatorId: opB.operatorId, userRole: 'OPERATOR_ADMIN' },
        async (client) => {
          await client.query(
            `INSERT INTO idempotency_keys (
              operator_id, idempotency_key, request_path, request_hash,
              response_status, response_body_json, expires_at
            ) VALUES ($1, 'cross-tenant-test', '/api/v1/gds/bookings', $2, 201, '{}'::jsonb, NOW() + interval '1 hour')`,
            [opA.operatorId, 'a'.repeat(64)],
          );
        },
      ),
    ).rejects.toThrow(/row-level security policy/i);

    // Revoke Operator A's key -> subsequent API request returns 401
    const revoked = await revokeGdsApiKey(
      {
        operatorId: opA.operatorId,
        keyId: createdA.key.id,
        userId: opA.adminUserId,
      },
      ctx.appPool,
    );
    expect(revoked.isActive).toBe(false);

    const afterRevokeRes = await gdsTripsGet(
      new NextRequest(
        'http://localhost/api/v1/gds/trips?from=Bengaluru&to=Anantapur&date=2026-12-09',
        { headers: { 'x-api-key': createdA.plaintextKey } },
      ),
    );
    expect(afterRevokeRes.status).toBe(401);
  });

  it('enforces Idempotency-Key replay (1 booking + 1 ledger debit), 409 payload conflict, Ladies adjacency, and atomic CREDIT cancel refund', async () => {
    const opA = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `gds-idem-${Date.now()}`,
      travelDate: '2026-12-09',
    });

    const { plaintextKey } = await createGdsApiKey(
      {
        operatorId: opA.operatorId,
        userId: opA.adminUserId,
        payload: { name: 'AbhiBus GDS Partner' },
      },
      ctx.appPool,
    );

    // 1. Missing Idempotency-Key on lock/booking -> 400
    const missingIdemLock = await gdsTripLocksPost(
      new NextRequest(
        `http://localhost/api/v1/gds/trips/${opA.tripId}/locks`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': plaintextKey,
          },
          body: JSON.stringify({
            seat_codes: ['L1'],
            from_stop_index: 0,
            to_stop_index: 2,
          }),
        },
      ),
      { params: Promise.resolve({ tripId: opA.tripId }) },
    );
    expect(missingIdemLock.status).toBe(400);

    // 2. Acquire 5-minute TTL lock idempotently
    const lockRes = await gdsTripLocksPost(
      new NextRequest(
        `http://localhost/api/v1/gds/trips/${opA.tripId}/locks`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': plaintextKey,
            'Idempotency-Key': 'gds-lock-001',
          },
          body: JSON.stringify({
            seat_codes: ['L1'],
            from_stop_index: 0,
            to_stop_index: 2,
            passenger_genders: { L1: 'FEMALE' },
          }),
        },
      ),
      { params: Promise.resolve({ tripId: opA.tripId }) },
    );
    expect(lockRes.status).toBe(201);
    expect(lockRes.headers.get('x-idempotency-replayed')).toBe('false');
    const lockBody = (await lockRes.json()) as {
      locks: Array<{ id: string; seatCode: string }>;
      expires_in_seconds: number;
    };
    expect(lockBody.locks).toHaveLength(1);
    expect(lockBody.expires_in_seconds).toBe(300);

    const lockId = lockBody.locks[0].id;

    // 3. Confirm booking via POST /api/v1/gds/bookings
    const bookingPayload = {
      trip_id: opA.tripId,
      from_stop_index: 0,
      to_stop_index: 2,
      payment_mode: 'ONLINE',
      lock_ids: [lockId],
      passengers: [
        {
          seat_code: 'L1',
          name: 'Meera Nair',
          age: 29,
          gender: 'FEMALE',
          phone: '9880011122',
          boarding_point: 'Bengaluru Main Stand',
          dropping_point: 'Anantapur Main Stand',
        },
      ],
    };

    const bookRes1 = await gdsBookingsPost(
      new NextRequest('http://localhost/api/v1/gds/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': plaintextKey,
          'Idempotency-Key': 'gds-book-retry-key',
        },
        body: JSON.stringify(bookingPayload),
      }),
    );
    expect(bookRes1.status).toBe(201);
    expect(bookRes1.headers.get('x-idempotency-replayed')).toBe('false');
    const bookBody1 = (await bookRes1.json()) as {
      pnr: string;
      booking: { id: string; channel: string; totalFare: string };
      fare_breakdown: { base_fare: string; gst_amount: string; total_fare: string };
    };
    expect(bookBody1.pnr).toMatch(/^BOS/);
    expect(bookBody1.booking.channel).toBe('GDS_API');
    expect(bookBody1.fare_breakdown.base_fare).toBe('600.00');
    expect(bookBody1.fare_breakdown.gst_amount).toBe('30.00');
    expect(bookBody1.fare_breakdown.total_fare).toBe('630.00');

    // 4. Retry exact same POST /api/v1/gds/bookings with SAME Idempotency-Key + payload
    const reorderedPayload = {
      passengers: [
        {
          dropping_point: 'Anantapur Main Stand',
          boarding_point: 'Bengaluru Main Stand',
          phone: '9880011122',
          gender: 'FEMALE',
          age: 29,
          name: 'Meera Nair',
          seat_code: 'L1',
        },
      ],
      lock_ids: [lockId],
      payment_mode: 'ONLINE',
      to_stop_index: 2,
      from_stop_index: 0,
      trip_id: opA.tripId,
    };

    const bookRes2 = await gdsBookingsPost(
      new NextRequest('http://localhost/api/v1/gds/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': plaintextKey,
          'Idempotency-Key': 'gds-book-retry-key',
        },
        body: JSON.stringify(reorderedPayload),
      }),
    );
    expect(bookRes2.status).toBe(201);
    expect(bookRes2.headers.get('x-idempotency-replayed')).toBe('true');
    const bookBody2 = (await bookRes2.json()) as { pnr: string };
    expect(bookBody2.pnr).toBe(bookBody1.pnr);

    // Assert PostgreSQL has ONLY 1 booking and ONLY 1 booking DEBIT ledger entry
    const dbCountRes = await ctx.adminPool.query<{
      bookings_count: number;
      debit_count: number;
    }>(
      `SELECT
        (SELECT COUNT(*)::int FROM bookings WHERE operator_id = $1) AS bookings_count,
        (SELECT COUNT(*)::int FROM ledger_entries WHERE operator_id = $1 AND type = 'DEBIT') AS debit_count`,
      [opA.operatorId],
    );
    expect(dbCountRes.rows[0].bookings_count).toBe(1);
    expect(dbCountRes.rows[0].debit_count).toBe(1);

    // 5. Reusing Idempotency-Key with a DIFFERENT payload -> 409 Conflict
    const conflictRes = await gdsBookingsPost(
      new NextRequest('http://localhost/api/v1/gds/bookings', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-key': plaintextKey,
          'Idempotency-Key': 'gds-book-retry-key',
        },
        body: JSON.stringify({
          ...bookingPayload,
          passengers: [{ ...bookingPayload.passengers[0], seat_code: 'L3' }],
        }),
      }),
    );
    expect(conflictRes.status).toBe(409);

    // 6. Availability shows L1 BOOKED and adjacent L2 flagged ladies_only: true
    const availAfterBook = await gdsTripAvailabilityGet(
      new NextRequest(
        `http://localhost/api/v1/gds/trips/${opA.tripId}/availability?from_stop_index=0&to_stop_index=2`,
        { headers: { 'x-api-key': plaintextKey } },
      ),
      { params: Promise.resolve({ tripId: opA.tripId }) },
    );
    expect(availAfterBook.status).toBe(200);
    const availBody = (await availAfterBook.json()) as {
      seats: Array<{ seat_code: string; status: string; ladies_only: boolean }>;
    };
    const seatL1 = availBody.seats.find((s) => s.seat_code === 'L1');
    const seatL2 = availBody.seats.find((s) => s.seat_code === 'L2');
    expect(seatL1?.status).toBe('BOOKED');
    expect(seatL2?.status).toBe('FEMALE_ONLY');
    expect(seatL2?.ladies_only).toBe(true);

    // 7. Cancel booking by PNR -> atomic CREDIT refund + self-heals L2 adjacency
    const cancelRes = await gdsBookingCancelPost(
      new NextRequest(
        `http://localhost/api/v1/gds/bookings/${bookBody1.pnr}/cancel`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': plaintextKey,
            'Idempotency-Key': 'gds-cancel-001',
          },
          body: JSON.stringify({ reason: 'OTA passenger cancellation' }),
        },
      ),
      { params: Promise.resolve({ pnr: bookBody1.pnr }) },
    );
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.headers.get('x-idempotency-replayed')).toBe('false');
    const cancelBody = (await cancelRes.json()) as {
      pnr: string;
      status: string;
      refund_amount: string;
      cancelled_seat_codes: string[];
    };
    expect(cancelBody.pnr).toBe(bookBody1.pnr);
    expect(cancelBody.status).toBe('CANCELLED');
    expect(cancelBody.refund_amount).toBe('630.00');
    expect(cancelBody.cancelled_seat_codes).toEqual(['L1']);

    // Idempotent retry on cancel -> returns stored 200 without duplicate refund
    const cancelRetryRes = await gdsBookingCancelPost(
      new NextRequest(
        `http://localhost/api/v1/gds/bookings/${bookBody1.pnr}/cancel`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': plaintextKey,
            'Idempotency-Key': 'gds-cancel-001',
          },
          body: JSON.stringify({ reason: 'OTA passenger cancellation' }),
        },
      ),
      { params: Promise.resolve({ pnr: bookBody1.pnr }) },
    );
    expect(cancelRetryRes.status).toBe(200);
    expect(cancelRetryRes.headers.get('x-idempotency-replayed')).toBe('true');

    const refundLedgerRes = await ctx.adminPool.query<{
      credit_refund_count: number;
    }>(
      `SELECT COUNT(*)::int AS credit_refund_count
       FROM ledger_entries
       WHERE operator_id = $1 AND type = 'CREDIT' AND reference_id LIKE '%:CANCEL:%'`,
      [opA.operatorId],
    );
    expect(refundLedgerRes.rows[0].credit_refund_count).toBe(1);

    // L1 is AVAILABLE again and L2 is no longer FEMALE_ONLY
    const availAfterCancel = await gdsTripAvailabilityGet(
      new NextRequest(
        `http://localhost/api/v1/gds/trips/${opA.tripId}/availability?from_stop_index=0&to_stop_index=2`,
        { headers: { 'x-api-key': plaintextKey } },
      ),
      { params: Promise.resolve({ tripId: opA.tripId }) },
    );
    const availAfterBody = (await availAfterCancel.json()) as {
      seats: Array<{ seat_code: string; status: string; ladies_only: boolean }>;
    };
    expect(availAfterBody.seats.find((s) => s.seat_code === 'L1')?.status).toBe(
      'AVAILABLE',
    );
    expect(availAfterBody.seats.find((s) => s.seat_code === 'L2')?.ladies_only).toBe(
      false,
    );
  });

  it('completes D2C public search -> 5-min lock -> payment confirm -> PNR+Phone ticket lookup end-to-end', async () => {
    const opA = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `d2c-${Date.now()}`,
      travelDate: '2026-12-09',
    });
    const opB = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `d2c-other-${Date.now()}`,
      travelDate: '2026-12-09',
    });
    const slugA = `op-${opA.operatorId}`; // Wait: use actual slug from DB
    const slugRes = await ctx.adminPool.query<{ slug: string }>(
      'SELECT slug FROM operators WHERE id = $1',
      [opA.operatorId],
    );
    const operatorSlug = slugRes.rows[0].slug;
    const opBSlugRes = await ctx.adminPool.query<{ slug: string }>(
      'SELECT slug FROM operators WHERE id = $1',
      [opB.operatorId],
    );
    const opBSlug = opBSlugRes.rows[0].slug;
    void slugA;

    // 1. Storefront catalog loads cities from active route_stops
    const catalog = await getD2cStorefrontCatalog(operatorSlug, ctx.appPool);
    expect(catalog).not.toBeNull();
    expect(catalog?.cities).toContain('Bengaluru');
    expect(catalog?.cities).toContain('Anantapur');

    // 2. Public search returns scheduled trip
    const searchRes = await publicBookTripsGet(
      new NextRequest(
        `http://localhost/api/public/book/${operatorSlug}/trips?from=Bengaluru&to=Anantapur&date=2026-12-09`,
      ),
      { params: Promise.resolve({ operatorSlug }) },
    );
    expect(searchRes.status).toBe(200);
    const searchBody = (await searchRes.json()) as {
      trips: Array<{ tripId: string; fromStopIndex: number; toStopIndex: number }>;
    };
    expect(searchBody.trips).toHaveLength(1);
    expect(searchBody.trips[0].tripId).toBe(opA.tripId);

    // 3. Public availability returns seat map
    const availRes = await publicBookAvailabilityGet(
      new NextRequest(
        `http://localhost/api/public/book/${operatorSlug}/trips/${opA.tripId}/availability?fromStopIndex=0&toStopIndex=2`,
      ),
      { params: Promise.resolve({ operatorSlug, tripId: opA.tripId }) },
    );
    expect(availRes.status).toBe(200);

    // 4. Acquire 5-minute TTL lock (channel D2C)
    const lockRes = await publicBookLockPost(
      new NextRequest(
        `http://localhost/api/public/book/${operatorSlug}/trips/${opA.tripId}/locks`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            seatCodes: ['U1'],
            fromStopIndex: 0,
            toStopIndex: 2,
          }),
        },
      ),
      { params: Promise.resolve({ operatorSlug, tripId: opA.tripId }) },
    );
    expect(lockRes.status).toBe(201);
    const lockBody = (await lockRes.json()) as {
      locks: Array<{ id: string; seatCode: string }>;
    };
    const lockId = lockBody.locks[0].id;

    // Rival shopper trying to confirm U1 with a bogus lockId gets 409 conflict
    const stealAttemptRes = await publicBookConfirmPost(
      new NextRequest(`http://localhost/api/public/book/${operatorSlug}/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripId: opA.tripId,
          fromStopIndex: 0,
          toStopIndex: 2,
          paymentMode: 'UPI',
          lockIds: ['00000000-0000-4000-8000-000000000999'],
          passengers: [
            {
              seatCode: 'U1',
              name: 'Rival Shopper',
              age: 31,
              gender: 'MALE',
              phone: '9999988888',
              boardingPoint: 'Bengaluru Main Stand',
              droppingPoint: 'Anantapur Main Stand',
            },
          ],
        }),
      }),
      { params: Promise.resolve({ operatorSlug }) },
    );
    expect(stealAttemptRes.status).toBe(409);

    // 5. Genuine shopper confirms D2C booking with payment hook reference
    const confirmRes = await publicBookConfirmPost(
      new NextRequest(`http://localhost/api/public/book/${operatorSlug}/bookings`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tripId: opA.tripId,
          fromStopIndex: 0,
          toStopIndex: 2,
          paymentMode: 'UPI',
          paymentReference: 'RZP-TEST-UPI-001',
          lockIds: [lockId],
          passengers: [
            {
              seatCode: 'U1',
              name: 'Karthik Rao',
              age: 32,
              gender: 'MALE',
              phone: '9845012345',
              boardingPoint: 'Bengaluru Main Stand',
              droppingPoint: 'Anantapur Main Stand',
            },
          ],
        }),
      }),
      { params: Promise.resolve({ operatorSlug }) },
    );
    expect(confirmRes.status).toBe(201);
    const confirmBody = (await confirmRes.json()) as {
      confirmation: {
        booking: { pnr: string; channel: string; totalFare: string };
      };
      bookingDetail: { pnr: string; channel: string };
    };
    const pnr = confirmBody.confirmation.booking.pnr;
    expect(confirmBody.confirmation.booking.channel).toBe('D2C');
    expect(confirmBody.confirmation.booking.totalFare).toBe('1050.00'); // 2 hops * 500 sleeper + 5% GST

    // 6. PNR + wrong phone -> 404
    const wrongPhoneRes = await publicBookTicketGet(
      new NextRequest(
        `http://localhost/api/public/book/${operatorSlug}/ticket?pnr=${pnr}&phone=9000099999`,
      ),
      { params: Promise.resolve({ operatorSlug }) },
    );
    expect(wrongPhoneRes.status).toBe(404);

    // 7. PNR + matching phone -> 200 E-Ticket
    const ticketRes = await publicBookTicketGet(
      new NextRequest(
        `http://localhost/api/public/book/${operatorSlug}/ticket?pnr=${pnr}&phone=${encodeURIComponent('+91 98450 12345')}`,
      ),
      { params: Promise.resolve({ operatorSlug }) },
    );
    expect(ticketRes.status).toBe(200);
    const ticketBody = (await ticketRes.json()) as {
      booking: { pnr: string; channel: string; passengers: Array<{ seatCode: string }> };
    };
    expect(ticketBody.booking.pnr).toBe(pnr);
    expect(ticketBody.booking.channel).toBe('D2C');
    expect(ticketBody.booking.passengers[0].seatCode).toBe('U1');

    // 8. Cross-operator lookup isolation -> 404
    const crossOpLookup = await publicBookTicketGet(
      new NextRequest(
        `http://localhost/api/public/book/${opBSlug}/ticket?pnr=${pnr}&phone=9845012345`,
      ),
      { params: Promise.resolve({ operatorSlug: opBSlug }) },
    );
    expect(crossOpLookup.status).toBe(404);
  });
});
