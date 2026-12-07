import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  acquireSeatLock,
  confirmBooking,
  getBookingByPnr,
  getTripAvailability,
  InsufficientCreditError,
  rechargeUserWallet,
  releaseSeatLock,
  SeatGenderRestrictedError,
  SeatLockConflictError,
  SeatUnavailableError,
} from '@/lib/engine';
import {
  createTestPostgres,
  seedOperatorFixture,
  type SeededOperatorFixture,
  type TestPostgresContext,
} from '../setup/postgres';

describe('BusOS Phase 1 Reservation Engine (Real PostgreSQL)', () => {
  let ctx: TestPostgresContext;
  let fixture: SeededOperatorFixture;

  beforeAll(async () => {
    ctx = await createTestPostgres();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  beforeEach(async () => {
    await ctx.adminPool.query('TRUNCATE TABLE operators CASCADE');
    fixture = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `test-${Date.now()}-${Math.floor(Math.random() * 10_000)}`,
      travelDate: '2026-12-09', // Wednesday (non-weekend)
      agentWalletBalance: '5000.00',
      agentCreditLimit: '2000.00',
    });
  });

  it('allows multi-station non-overlapping bookings (0->2 and 2->4) on the same seat', async () => {
    const leg1 = await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
        bookedByUserId: fixture.counterUserId,
        channel: 'COUNTER',
        paymentMode: 'CASH',
        passengers: [
          {
            seatCode: 'L3', // single seat (no adjacent seat)
            name: 'Arun Sharma',
            age: 34,
            gender: 'MALE',
            phone: '9880001111',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Anantapur Main Stand',
          },
        ],
      },
      ctx.appPool,
    );
    expect(leg1.booking.status).toBe('CONFIRMED');
    expect(leg1.booking.pnr).toMatch(/^BOS/);

    // Same physical seat L3 for [2, 4) MUST succeed cleanly
    const leg2 = await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 2,
        toStopIndex: 4,
        bookedByUserId: fixture.counterUserId,
        channel: 'COUNTER',
        paymentMode: 'CASH',
        passengers: [
          {
            seatCode: 'L3',
            name: 'Vikram Rao',
            age: 29,
            gender: 'MALE',
            phone: '9880002222',
            boardingPoint: 'Anantapur Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
        ],
      },
      ctx.appPool,
    );
    expect(leg2.booking.status).toBe('CONFIRMED');
    expect(leg2.booking.pnr).not.toBe(leg1.booking.pnr);

    // Search [0, 4) -> L3 is BOOKED; search [0, 2) -> L3 is BOOKED; search [2, 4) -> L3 is BOOKED
    const fullRoute = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
      },
      ctx.appPool,
    );
    expect(fullRoute.seats.find((s) => s.seatCode === 'L3')?.status).toBe('BOOKED');
  });

  it('rejects overlapping bookings and locks (0->2 booked, 1->3 on same seat fails)', async () => {
    await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
        bookedByUserId: fixture.counterUserId,
        channel: 'COUNTER',
        passengers: [
          {
            seatCode: 'L3',
            name: 'Kiran Nair',
            age: 31,
            gender: 'MALE',
            phone: '9880003333',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Anantapur Main Stand',
          },
        ],
      },
      ctx.appPool,
    );

    // Availability for [1, 3) shows L3 as BOOKED
    const overlapAvail = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 1,
        toStopIndex: 3,
      },
      ctx.appPool,
    );
    expect(overlapAvail.seats.find((s) => s.seatCode === 'L3')?.status).toBe('BOOKED');

    // Overlapping booking [1, 3) on L3 MUST fail
    await expect(
      confirmBooking(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          fromStopIndex: 1,
          toStopIndex: 3,
          bookedByUserId: fixture.agentUserId,
          channel: 'AGENT',
          passengers: [
            {
              seatCode: 'L3',
              name: 'Deepak Verma',
              age: 40,
              gender: 'MALE',
              phone: '9880004444',
              boardingPoint: 'Chikkaballapur Main Stand',
              droppingPoint: 'Kurnool Main Stand',
            },
          ],
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(SeatUnavailableError);

    // Overlapping lock [1, 3) on L3 MUST also fail
    await expect(
      acquireSeatLock(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          seatCodes: ['L3'],
          fromStopIndex: 1,
          toStopIndex: 3,
          userId: fixture.agentUserId,
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(SeatUnavailableError);
  });

  it('allows exactly 1 winner across 10 concurrent lock attempts on the same seat', async () => {
    const contenders = Array.from({ length: 10 }, (_, idx) =>
      acquireSeatLock(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          seatCodes: ['L1'],
          fromStopIndex: idx % 2 === 0 ? 0 : 1,
          toStopIndex: idx % 2 === 0 ? 3 : 4,
          userId: idx % 2 === 0 ? fixture.agentUserId : fixture.secondAgentUserId,
        },
        ctx.appPool,
      ),
    );

    const results = await Promise.allSettled(contenders);
    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(9);
    for (const failure of rejected) {
      if (failure.status === 'rejected') {
        expect(failure.reason).toBeInstanceOf(SeatLockConflictError);
      }
    }

    const dbLocks = await ctx.adminPool.query(
      `SELECT id FROM seat_locks WHERE trip_id = $1 AND seat_code = 'L1'`,
      [fixture.tripId],
    );
    expect(dbLocks.rowCount).toBe(1);
  });

  it('allows exactly 1 winner across concurrent confirmBooking calls on the same seat', async () => {
    const contenders = [fixture.agentUserId, fixture.secondAgentUserId, fixture.counterUserId].map(
      (userId, idx) =>
        confirmBooking(
          {
            operatorId: fixture.operatorId,
            tripId: fixture.tripId,
            fromStopIndex: 0,
            toStopIndex: 4,
            bookedByUserId: userId,
            channel: idx === 2 ? 'COUNTER' : 'AGENT',
            passengers: [
              {
                seatCode: 'U3',
                name: `Concurrent Pax ${idx}`,
                age: 28,
                gender: 'MALE',
                phone: `980000000${idx}`,
                boardingPoint: 'Bengaluru Main Stand',
                droppingPoint: 'Hyderabad Main Stand',
              },
            ],
          },
          ctx.appPool,
        ),
    );

    const settled = await Promise.allSettled(contenders);
    const winners = settled.filter((s) => s.status === 'fulfilled');
    const losers = settled.filter((s) => s.status === 'rejected');

    expect(winners).toHaveLength(1);
    expect(losers).toHaveLength(2);
    for (const loser of losers) {
      if (loser.status === 'rejected') {
        expect(loser.reason).toBeInstanceOf(SeatUnavailableError);
      }
    }
  });

  it('ignores expired 5-minute TTL locks in availability and automatically cleans them up', async () => {
    const locks = await acquireSeatLock(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        seatCodes: ['L1'],
        fromStopIndex: 0,
        toStopIndex: 3,
        userId: fixture.agentUserId,
      },
      ctx.appPool,
    );
    expect(locks).toHaveLength(1);

    // Backdate expires_at to simulate 5-minute TTL expiration
    await ctx.adminPool.query(
      `UPDATE seat_locks SET expires_at = NOW() - interval '10 seconds' WHERE id = $1`,
      [locks[0].id],
    );

    const avail = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 3,
      },
      ctx.appPool,
    );
    expect(avail.seats.find((s) => s.seatCode === 'L1')?.status).toBe('AVAILABLE');

    // Second user can now lock L1 and expired lock row is deleted automatically
    const newLocks = await acquireSeatLock(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        seatCodes: ['L1'],
        fromStopIndex: 0,
        toStopIndex: 3,
        userId: fixture.secondAgentUserId,
      },
      ctx.appPool,
    );
    expect(newLocks[0].id).not.toBe(locks[0].id);

    const oldRowRes = await ctx.adminPool.query(
      `SELECT id FROM seat_locks WHERE id = $1`,
      [locks[0].id],
    );
    expect(oldRowRes.rowCount).toBe(0);

    // Releasing lock works cleanly
    const released = await releaseSeatLock(
      {
        operatorId: fixture.operatorId,
        userId: fixture.secondAgentUserId,
        lockIds: [newLocks[0].id],
      },
      ctx.appPool,
    );
    expect(released.releasedCount).toBe(1);
  });

  it('enforces Ladies Seat Adjacency rule accurately across overlapping & non-overlapping segments', async () => {
    // Single FEMALE passenger books L1 (adjacent_seat_code: L2) for [0, 2)
    await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
        bookedByUserId: fixture.counterUserId,
        channel: 'COUNTER',
        passengers: [
          {
            seatCode: 'L1',
            name: 'Ananya Iyer',
            age: 26,
            gender: 'FEMALE',
            phone: '9880005555',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Anantapur Main Stand',
          },
        ],
      },
      ctx.appPool,
    );

    // Overlapping [1, 3) -> L1 is BOOKED, L2 MUST be FEMALE_ONLY
    const overlapAvail = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 1,
        toStopIndex: 3,
      },
      ctx.appPool,
    );
    expect(overlapAvail.seats.find((s) => s.seatCode === 'L1')?.status).toBe('BOOKED');
    expect(overlapAvail.seats.find((s) => s.seatCode === 'L2')?.status).toBe('FEMALE_ONLY');

    // Non-overlapping [2, 4) -> both L1 and L2 are AVAILABLE
    const nonOverlapAvail = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 2,
        toStopIndex: 4,
      },
      ctx.appPool,
    );
    expect(nonOverlapAvail.seats.find((s) => s.seatCode === 'L1')?.status).toBe('AVAILABLE');
    expect(nonOverlapAvail.seats.find((s) => s.seatCode === 'L2')?.status).toBe('AVAILABLE');

    // MALE attempting to lock or confirm L2 on [1, 3) MUST fail
    await expect(
      acquireSeatLock(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          seatCodes: ['L2'],
          fromStopIndex: 1,
          toStopIndex: 3,
          userId: fixture.agentUserId,
          passengerGenders: { L2: 'MALE' },
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(SeatGenderRestrictedError);

    await expect(
      confirmBooking(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          fromStopIndex: 1,
          toStopIndex: 3,
          bookedByUserId: fixture.agentUserId,
          channel: 'AGENT',
          passengers: [
            {
              seatCode: 'L2',
              name: 'Rahul Mehta',
              age: 32,
              gender: 'MALE',
              phone: '9880006666',
              boardingPoint: 'Chikkaballapur Main Stand',
              droppingPoint: 'Kurnool Main Stand',
            },
          ],
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(SeatGenderRestrictedError);

    // Another FEMALE passenger confirming L2 on [1, 3) MUST succeed
    const femaleConfirm = await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 1,
        toStopIndex: 3,
        bookedByUserId: fixture.agentUserId,
        channel: 'AGENT',
        passengers: [
          {
            seatCode: 'L2',
            name: 'Priya Menon',
            age: 24,
            gender: 'FEMALE',
            phone: '9880007777',
            boardingPoint: 'Chikkaballapur Main Stand',
            droppingPoint: 'Kurnool Main Stand',
          },
        ],
      },
      ctx.appPool,
    );
    expect(femaleConfirm.booking.status).toBe('CONFIRMED');

    // Companion couple booking (L4 FEMALE + L5 MALE on same PNR) MUST succeed together
    const coupleBooking = await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
        bookedByUserId: fixture.counterUserId,
        channel: 'COUNTER',
        passengers: [
          {
            seatCode: 'L4',
            name: 'Meera Joshi',
            age: 30,
            gender: 'FEMALE',
            phone: '9880008881',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
          {
            seatCode: 'L5',
            name: 'Siddharth Joshi',
            age: 32,
            gender: 'MALE',
            phone: '9880008882',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
        ],
      },
      ctx.appPool,
    );
    expect(coupleBooking.passengers).toHaveLength(2);

    // Simulate PARTIAL_CANCEL of L5 (male companion cancels), leaving L4 (FEMALE) solo -> L5 becomes FEMALE_ONLY
    await ctx.adminPool.query(
      `UPDATE bookings SET status = 'PARTIAL_CANCEL' WHERE id = $1`,
      [coupleBooking.booking.id],
    );
    await ctx.adminPool.query(
      `UPDATE booking_passengers SET status = 'CANCELLED' WHERE booking_id = $1 AND seat_code = 'L5'`,
      [coupleBooking.booking.id],
    );

    const postCancelAvail = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
      },
      ctx.appPool,
    );
    expect(postCancelAvail.seats.find((s) => s.seatCode === 'L4')?.status).toBe('BOOKED');
    expect(postCancelAvail.seats.find((s) => s.seatCode === 'L5')?.status).toBe('FEMALE_ONLY');
  });

  it('prevents race between adjacent FEMALE booking on L1 and MALE booking on L2', async () => {
    const [femaleResult, maleResult] = await Promise.all([
      confirmBooking(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          fromStopIndex: 0,
          toStopIndex: 4,
          bookedByUserId: fixture.counterUserId,
          channel: 'COUNTER',
          passengers: [
            {
              seatCode: 'L1',
              name: 'Sneha Rao',
              age: 27,
              gender: 'FEMALE',
              phone: '9880009991',
              boardingPoint: 'Bengaluru Main Stand',
              droppingPoint: 'Hyderabad Main Stand',
            },
          ],
        },
        ctx.appPool,
      ).then(
        (v) => ({ ok: true as const, value: v }),
        (e) => ({ ok: false as const, error: e }),
      ),
      confirmBooking(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          fromStopIndex: 0,
          toStopIndex: 4,
          bookedByUserId: fixture.agentUserId,
          channel: 'AGENT',
          passengers: [
            {
              seatCode: 'L2',
              name: 'Rohan Das',
              age: 29,
              gender: 'MALE',
              phone: '9880009992',
              boardingPoint: 'Bengaluru Main Stand',
              droppingPoint: 'Hyderabad Main Stand',
            },
          ],
        },
        ctx.appPool,
      ).then(
        (v) => ({ ok: true as const, value: v }),
        (e) => ({ ok: false as const, error: e }),
      ),
    ]);

    // Either female committed first (so male was rejected with SeatGenderRestrictedError),
    // or male committed first (female next to male is allowed since enforceMaleAdjacency=false).
    // In NO case may L1 be female-solo while L2 is male-occupied without L1 having started after L2!
    if (femaleResult.ok && !maleResult.ok) {
      expect(maleResult.error).toBeInstanceOf(SeatGenderRestrictedError);
    } else {
      expect(femaleResult.ok).toBe(true);
      expect(maleResult.ok).toBe(true);
    }
  });

  it('enforces atomic double-entry ledger, credit limits, weekend pricing, and ledger immutability', async () => {
    // 1. Agent has wallet=5000, credit_limit=2000 -> total purchasing power = 7000
    // Segment [0, 4): 4 hops -> Seater = 1200, Sleeper = 2000 (+5% GST)
    // U1 + U2 + U3 = 3 sleepers = 6000 + 300 GST = 6300 (fits within 7000 -> balance becomes -1300)
    const booking1 = await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
        bookedByUserId: fixture.agentUserId,
        channel: 'AGENT',
        passengers: [
          {
            seatCode: 'U1',
            name: 'Pax 1',
            age: 30,
            gender: 'MALE',
            phone: '9000001111',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
          {
            seatCode: 'U2',
            name: 'Pax 2',
            age: 31,
            gender: 'MALE',
            phone: '9000001112',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
          {
            seatCode: 'U3',
            name: 'Pax 3',
            age: 32,
            gender: 'MALE',
            phone: '9000001113',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
        ],
      },
      ctx.appPool,
    );

    expect(booking1.booking.baseFare).toBe('6000.00');
    expect(booking1.booking.gstAmount).toBe('300.00');
    expect(booking1.booking.totalFare).toBe('6300.00');
    expect(booking1.walletBalanceAfter).toBe('-1300.00');
    expect(booking1.ledgerEntries).toHaveLength(1);
    expect(booking1.ledgerEntries[0].type).toBe('DEBIT');
    expect(booking1.ledgerEntries[0].balanceAfter).toBe('-1300.00');

    // 2. Remaining credit is 700.00. Attempting to book L1+L2+L3 (3 * 300 * 4 = 3600 + 180 = 3780) MUST fail & roll back!
    await expect(
      confirmBooking(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          fromStopIndex: 0,
          toStopIndex: 4,
          bookedByUserId: fixture.agentUserId,
          channel: 'AGENT',
          passengers: [
            {
              seatCode: 'L1',
              name: 'Fail Pax',
              age: 25,
              gender: 'MALE',
              phone: '9000001114',
              boardingPoint: 'Bengaluru Main Stand',
              droppingPoint: 'Hyderabad Main Stand',
            },
            {
              seatCode: 'L2',
              name: 'Fail Pax 2',
              age: 26,
              gender: 'MALE',
              phone: '9000001115',
              boardingPoint: 'Bengaluru Main Stand',
              droppingPoint: 'Hyderabad Main Stand',
            },
          ],
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(InsufficientCreditError);

    // Verify L1 and L2 were NOT booked (full rollback!)
    const afterFailAvail = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
      },
      ctx.appPool,
    );
    expect(afterFailAvail.seats.find((s) => s.seatCode === 'L1')?.status).toBe('AVAILABLE');

    // 3. Recharge wallet by 5000.00 -> balance becomes 3700.00
    const recharge = await rechargeUserWallet(
      {
        operatorId: fixture.operatorId,
        userId: fixture.agentUserId,
        amount: 5000,
        referenceId: 'UTR-99887766',
        description: 'NEFT Wallet Top-up',
      },
      ctx.appPool,
    );
    expect(recharge.walletBalanceAfter).toBe('3700.00');
    expect(recharge.ledgerEntry.type).toBe('CREDIT');

    // 4. Verify ledger_entries immutability trigger rejects UPDATE and DELETE
    await expect(
      ctx.adminPool.query(
        `UPDATE ledger_entries SET amount = 1.00 WHERE id = $1`,
        [booking1.ledgerEntries[0].id],
      ),
    ).rejects.toThrow(/immutable/i);

    await expect(
      ctx.adminPool.query(
        `DELETE FROM ledger_entries WHERE id = $1`,
        [booking1.ledgerEntries[0].id],
      ),
    ).rejects.toThrow(/immutable/i);

    // 5. Verify getBookingByPnr lookup under RLS
    const fetched = await getBookingByPnr(
      { operatorId: fixture.operatorId, pnr: booking1.booking.pnr },
      ctx.appPool,
    );
    expect(fetched?.passengers).toHaveLength(3);

    // 6. Verify weekend multiplier (Sunday 2026-12-06 -> 1.25x)
    const weekendFixture = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `wknd-${Date.now()}`,
      travelDate: '2026-12-06', // Sunday
    });
    const wkndAvail = await getTripAvailability(
      {
        operatorId: weekendFixture.operatorId,
        tripId: weekendFixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
      },
      ctx.appPool,
    );
    expect(wkndAvail.isWeekend).toBe(true);
    expect(wkndAvail.weekendMultiplier).toBe(1.25);
    // [0, 2) seater base = 600 * 1.25 = 750; GST 5% = 37.50 -> total = 787.50
    const l1 = wkndAvail.seats.find((s) => s.seatCode === 'L1');
    expect(l1?.baseFare).toBe(750);
    expect(l1?.gstAmount).toBe(37.5);
    expect(l1?.totalFare).toBe(787.5);
  });
});
