import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  cancelBooking,
  confirmBooking,
  DuplicateLedgerReferenceError,
  getTripAvailability,
  InsufficientAgentCreditError,
  SeatAlreadyCancelledError,
  TripNotFoundError,
  UserNotFoundError,
} from '@/lib/engine';
import {
  adjustAgentWalletService,
  createAgent,
  getAgentLedgerStatement,
  getAgentSummaryById,
  getCrewTripManifest,
  listAgentsWithSummary,
  listCrewTrips,
  togglePassengerBoarding,
  updateAgent,
} from '@/lib/services';
import {
  createTestPostgres,
  seedOperatorFixture,
  type TestPostgresContext,
} from '../setup/postgres';

describe('Phase 4 B2B Agent Wallet, Commission Engine & Mobile Crew Boarding (Real PostgreSQL RLS)', () => {
  let ctx: TestPostgresContext;

  beforeAll(async () => {
    ctx = await createTestPostgres();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  beforeEach(async () => {
    await ctx.adminPool.query('TRUNCATE TABLE operators CASCADE');
  });

  it('creates B2B agents, posts CREDIT/DEBIT ledger adjustments, derives balances strictly from ledger_entries, and filters statements', async () => {
    const fixture = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `agents-${Date.now()}`,
      travelDate: '2026-12-09',
    });

    const created = await createAgent(
      {
        operatorId: fixture.operatorId,
        userId: fixture.adminUserId,
        payload: {
          fullName: 'AbhiBus Partner Agency',
          phone: '9880012345',
          creditLimit: 2000,
          commissionPct: 10,
          isActive: true,
          initialDeposit: 1000,
          initialReferenceId: 'UTR-OPEN-001',
          initialDescription: 'Opening deposit via NEFT',
        },
      },
      ctx.appPool,
    );

    expect(created.walletBalance).toBe('1000.00');
    expect(created.creditLimit).toBe('2000.00');
    expect(created.availableCredit).toBe('3000.00');
    expect(created.commissionPct).toBe('10.00');
    expect(created.totalBookings).toBe(0);

    // Recharge wallet with CREDIT
    const recharge = await adjustAgentWalletService(
      {
        operatorId: fixture.operatorId,
        agentId: created.id,
        actorUserRole: 'OPERATOR_ADMIN',
        payload: {
          type: 'CREDIT',
          amount: 500,
          referenceId: 'UTR-TOPUP-002',
          description: 'IMPS top-up',
        },
      },
      ctx.appPool,
    );
    expect(recharge.walletBalanceAfter).toBe('1500.00');
    expect(recharge.availableCreditAfter).toBe('3500.00');

    // Duplicate referenceId + type rejects cleanly
    await expect(
      adjustAgentWalletService(
        {
          operatorId: fixture.operatorId,
          agentId: created.id,
          actorUserRole: 'OPERATOR_ADMIN',
          payload: {
            type: 'CREDIT',
            amount: 500,
            referenceId: 'UTR-TOPUP-002',
            description: 'Duplicate retry',
          },
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(DuplicateLedgerReferenceError);

    // Manual DEBIT settlement within purchasing power
    const debitAdj = await adjustAgentWalletService(
      {
        operatorId: fixture.operatorId,
        agentId: created.id,
        actorUserRole: 'OPERATOR_ADMIN',
        payload: {
          type: 'DEBIT',
          amount: 300,
          referenceId: 'SETTLE-001',
          description: 'Manual payout settlement',
        },
      },
      ctx.appPool,
    );
    expect(debitAdj.walletBalanceAfter).toBe('1200.00');
    expect(debitAdj.availableCreditAfter).toBe('3200.00');

    // Manual DEBIT exceeding balance + credit_limit (3200) rejects with InsufficientAgentCreditError
    await expect(
      adjustAgentWalletService(
        {
          operatorId: fixture.operatorId,
          agentId: created.id,
          actorUserRole: 'OPERATOR_ADMIN',
          payload: {
            type: 'DEBIT',
            amount: 3300,
            referenceId: 'SETTLE-FAIL',
            description: 'Excessive deduction',
          },
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(InsufficientAgentCreditError);

    const summary = await getAgentSummaryById(
      { operatorId: fixture.operatorId, agentId: created.id },
      ctx.appPool,
    );
    expect(summary?.walletBalance).toBe('1200.00');
    expect(summary?.totalCredits).toBe('1500.00');
    expect(summary?.totalDebits).toBe('300.00');

    const creditOnlyStmt = await getAgentLedgerStatement(
      {
        operatorId: fixture.operatorId,
        agentId: created.id,
        query: { type: 'CREDIT' },
      },
      ctx.appPool,
    );
    expect(creditOnlyStmt.entries).toHaveLength(2);
    expect(creditOnlyStmt.summary.totalCredits).toBe('1500.00');
    expect(creditOnlyStmt.summary.totalDebits).toBe('0.00');
  });

  it('computes agent commission & net debit atomically, aborts with InsufficientAgentCreditError, and refunds exact net amount on partial/full cancel', async () => {
    const fixture = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `comm-${Date.now()}`,
      travelDate: '2026-12-09', // Wednesday (1.0x multiplier)
      agentWalletBalance: '1000.00',
      agentCreditLimit: '500.00',
      agentCommissionPct: '10.00',
    });

    // Total purchasing power = 1000 + 500 = 1500.00
    // Segment [0, 2): 2 hops * 300 seater = 600 per seat => 2 seats (L1, L2) = 1200 base + 60 GST = 1260.00 gross
    // Commission = 10% of 1200 base = 120.00
    // Net Payable = 1260.00 - 120.00 = 1140.00
    // Wallet balance after = 1000.00 - 1140.00 = -140.00 (within credit limit of 500.00!)
    const booking = await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
        bookedByUserId: fixture.agentUserId,
        bookedByUserRole: 'AGENT',
        channel: 'AGENT',
        paymentMode: 'WALLET',
        passengers: [
          {
            seatCode: 'L1',
            name: 'Pax Alpha',
            age: 30,
            gender: 'MALE',
            phone: '9880022221',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Anantapur Main Stand',
          },
          {
            seatCode: 'L2',
            name: 'Pax Beta',
            age: 28,
            gender: 'MALE',
            phone: '9880022222',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Anantapur Main Stand',
          },
        ],
      },
      ctx.appPool,
    );

    expect(booking.booking.baseFare).toBe('1200.00');
    expect(booking.booking.gstAmount).toBe('60.00');
    expect(booking.booking.totalFare).toBe('1260.00');
    expect(booking.booking.commissionPct).toBe('10.00');
    expect(booking.booking.commissionAmount).toBe('120.00');
    expect(booking.booking.netPayable).toBe('1140.00');
    expect(booking.walletBalanceAfter).toBe('-140.00');

    expect(booking.ledgerEntries).toHaveLength(1);
    expect(booking.ledgerEntries[0].type).toBe('DEBIT');
    expect(booking.ledgerEntries[0].amount).toBe('1140.00');
    expect(booking.ledgerEntries[0].balanceAfter).toBe('-140.00');
    expect(booking.ledgerEntries[0].description).toContain('Gross: 1260.00');
    expect(booking.ledgerEntries[0].description).toContain('Comm (10.00%): -120.00');
    expect(booking.ledgerEntries[0].description).toContain('Net Debit: 1140.00');

    // Remaining purchasing power = -140 + 500 = 360.00
    // Trying to book L3 on [0, 2) -> base 600 + GST 30 = 630 gross - 60 comm = 570 net > 360 available!
    let caughtError: unknown = null;
    try {
      await confirmBooking(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          fromStopIndex: 0,
          toStopIndex: 2,
          bookedByUserId: fixture.agentUserId,
          bookedByUserRole: 'AGENT',
          channel: 'AGENT',
          passengers: [
            {
              seatCode: 'L3',
              name: 'Pax Overlimit',
              age: 35,
              gender: 'MALE',
              phone: '9880022223',
              boardingPoint: 'Bengaluru Main Stand',
              droppingPoint: 'Anantapur Main Stand',
            },
          ],
        },
        ctx.appPool,
      );
    } catch (err) {
      caughtError = err;
    }

    expect(caughtError).toBeInstanceOf(InsufficientAgentCreditError);
    expect((caughtError as InsufficientAgentCreditError).statusCode).toBe(402);
    expect((caughtError as InsufficientAgentCreditError).code).toBe(
      'INSUFFICIENT_AGENT_CREDIT',
    );

    // L3 MUST remain AVAILABLE (full transaction rollback)
    const availAfterFail = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
      },
      ctx.appPool,
    );
    expect(availAfterFail.seats.find((s) => s.seatCode === 'L3')?.status).toBe(
      'AVAILABLE',
    );

    // Partial cancel L1 -> proportional net refund = 570.00 (630 gross - 60 comm)
    const partialCancel = await cancelBooking(
      {
        operatorId: fixture.operatorId,
        bookingId: booking.booking.id,
        seatCodes: ['L1'],
        actorUserId: fixture.agentUserId,
        actorUserRole: 'AGENT',
      },
      ctx.appPool,
    );
    expect(partialCancel.refundAmount).toBe('570.00');
    expect(partialCancel.walletBalanceAfter).toBe('430.00');

    // Even if commission rate is changed later to 25%, cancelling L2 MUST refund exact remaining net (570.00)!
    await updateAgent(
      {
        operatorId: fixture.operatorId,
        agentId: fixture.agentUserId,
        userId: fixture.adminUserId,
        payload: { commissionPct: 25 },
      },
      ctx.appPool,
    );

    const finalCancel = await cancelBooking(
      {
        operatorId: fixture.operatorId,
        bookingId: booking.booking.id,
        actorUserId: fixture.agentUserId,
        actorUserRole: 'AGENT',
      },
      ctx.appPool,
    );
    expect(finalCancel.refundAmount).toBe('570.00');
    expect(finalCancel.walletBalanceAfter).toBe('1000.00');
    expect(finalCancel.booking.status).toBe('CANCELLED');

    const agentSummary = await getAgentSummaryById(
      { operatorId: fixture.operatorId, agentId: fixture.agentUserId },
      ctx.appPool,
    );
    expect(agentSummary?.walletBalance).toBe('1000.00');
    expect(agentSummary?.availableCredit).toBe('1500.00');
    expect(agentSummary?.totalBookings).toBe(1);
  });

  it('prevents concurrent agent bookings from exceeding credit limit via row locking', async () => {
    const fixture = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `race-credit-${Date.now()}`,
      travelDate: '2026-12-09',
      agentWalletBalance: '1000.00',
      agentCreditLimit: '200.00',
      agentCommissionPct: '10.00',
    });

    // Purchasing power = 1200.00. Each booking is 1 sleeper on [0, 2) = 1000 base + 50 GST - 100 comm = 950 net.
    // Two concurrent bookings would need 1900 > 1200 -> exactly 1 succeeds and 1 fails with InsufficientAgentCreditError!
    const results = await Promise.allSettled([
      confirmBooking(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          fromStopIndex: 0,
          toStopIndex: 2,
          bookedByUserId: fixture.agentUserId,
          channel: 'AGENT',
          passengers: [
            {
              seatCode: 'U1',
              name: 'Race Pax 1',
              age: 29,
              gender: 'MALE',
              phone: '9880033331',
              boardingPoint: 'Bengaluru Main Stand',
              droppingPoint: 'Anantapur Main Stand',
            },
          ],
        },
        ctx.appPool,
      ),
      confirmBooking(
        {
          operatorId: fixture.operatorId,
          tripId: fixture.tripId,
          fromStopIndex: 0,
          toStopIndex: 2,
          bookedByUserId: fixture.agentUserId,
          channel: 'AGENT',
          passengers: [
            {
              seatCode: 'U3',
              name: 'Race Pax 2',
              age: 31,
              gender: 'MALE',
              phone: '9880033332',
              boardingPoint: 'Bengaluru Main Stand',
              droppingPoint: 'Anantapur Main Stand',
            },
          ],
        },
        ctx.appPool,
      ),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    if (rejected[0].status === 'rejected') {
      expect(rejected[0].reason).toBeInstanceOf(InsufficientAgentCreditError);
    }

    const summary = await getAgentSummaryById(
      { operatorId: fixture.operatorId, agentId: fixture.agentUserId },
      ctx.appPool,
    );
    expect(summary?.walletBalance).toBe('50.00');
  });

  it('powers mobile Crew Boarding Chart, updates booking_passengers.is_boarded, and enforces tenant RLS isolation', async () => {
    const opA = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `crew-a-${Date.now()}`,
      travelDate: '2026-12-09',
    });
    const opB = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `crew-b-${Date.now()}`,
      travelDate: '2026-12-09',
    });

    // Confirm booking with 2 passengers at stop 0 and 1 passenger at stop 1 on opA
    const booking0 = await confirmBooking(
      {
        operatorId: opA.operatorId,
        tripId: opA.tripId,
        fromStopIndex: 0,
        toStopIndex: 3,
        bookedByUserId: opA.counterUserId,
        channel: 'COUNTER',
        passengers: [
          {
            seatCode: 'L1',
            name: 'Divya Krishnan',
            age: 26,
            gender: 'FEMALE',
            phone: '9880044441',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Kurnool Main Stand',
          },
          {
            seatCode: 'L2',
            name: 'Arjun Krishnan',
            age: 28,
            gender: 'MALE',
            phone: '9880044442',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Kurnool Main Stand',
          },
        ],
      },
      ctx.appPool,
    );

    await confirmBooking(
      {
        operatorId: opA.operatorId,
        tripId: opA.tripId,
        fromStopIndex: 1,
        toStopIndex: 4,
        bookedByUserId: opA.counterUserId,
        channel: 'COUNTER',
        passengers: [
          {
            seatCode: 'L3',
            name: 'Suresh Babu',
            age: 42,
            gender: 'MALE',
            phone: '9880044443',
            boardingPoint: 'Chikkaballapur Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
        ],
      },
      ctx.appPool,
    );

    // Cancel L2 so manifest only lists 2 active passengers
    await cancelBooking(
      {
        operatorId: opA.operatorId,
        bookingId: booking0.booking.id,
        seatCodes: ['L2'],
        actorUserId: opA.counterUserId,
      },
      ctx.appPool,
    );

    const crewTrips = await listCrewTrips(
      {
        operatorId: opA.operatorId,
        query: { travelDate: '2026-12-09' },
        userRole: 'CREW',
      },
      ctx.appPool,
    );
    expect(crewTrips.trips).toHaveLength(1);
    expect(crewTrips.trips[0].confirmedPassengersCount).toBe(2);
    expect(crewTrips.trips[0].boardedCount).toBe(0);

    const manifest = await getCrewTripManifest(
      { operatorId: opA.operatorId, tripId: opA.tripId, userRole: 'CREW' },
      ctx.appPool,
    );
    expect(manifest).not.toBeNull();
    expect(manifest!.passengers).toHaveLength(2);
    expect(manifest!.passengers.map((p) => p.seatCode)).toEqual(['L1', 'L3']);
    expect(manifest!.summary).toEqual({
      confirmedCount: 2,
      boardedCount: 0,
      notBoardedCount: 2,
    });

    const paxL1 = manifest!.passengers.find((p) => p.seatCode === 'L1')!;
    const paxL2CancelledId = booking0.passengers.find((p) => p.seatCode === 'L2')!.id;

    // Toggle L1 to boarded = true
    const boardedRes = await togglePassengerBoarding(
      {
        operatorId: opA.operatorId,
        tripId: opA.tripId,
        userRole: 'CREW',
        payload: { passengerId: paxL1.passengerId, isBoarded: true },
      },
      ctx.appPool,
    );
    expect(boardedRes.isBoarded).toBe(true);
    expect(boardedRes.summary).toEqual({
      confirmedCount: 2,
      boardedCount: 1,
      notBoardedCount: 1,
    });

    // Verify DB column booking_passengers.is_boarded updated
    const dbCheck = await ctx.adminPool.query<{ is_boarded: boolean }>(
      `SELECT is_boarded FROM booking_passengers WHERE id = $1`,
      [paxL1.passengerId],
    );
    expect(dbCheck.rows[0]?.is_boarded).toBe(true);

    // Cannot board a cancelled passenger
    await expect(
      togglePassengerBoarding(
        {
          operatorId: opA.operatorId,
          tripId: opA.tripId,
          userRole: 'CREW',
          payload: { passengerId: paxL2CancelledId, isBoarded: true },
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(SeatAlreadyCancelledError);

    // Cross-tenant RLS isolation: opB cannot read opA's crew manifest, toggle opA's passengers, or read opA's agents
    const crossManifest = await getCrewTripManifest(
      { operatorId: opB.operatorId, tripId: opA.tripId, userRole: 'CREW' },
      ctx.appPool,
    );
    expect(crossManifest).toBeNull();

    await expect(
      togglePassengerBoarding(
        {
          operatorId: opB.operatorId,
          tripId: opA.tripId,
          userRole: 'CREW',
          payload: { passengerId: paxL1.passengerId, isBoarded: false },
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(TripNotFoundError);

    await expect(
      getAgentLedgerStatement(
        { operatorId: opB.operatorId, agentId: opA.agentUserId },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(UserNotFoundError);

    const listAllOpB = await listAgentsWithSummary(
      { operatorId: opB.operatorId },
      ctx.appPool,
    );
    expect(listAllOpB.some((a) => a.id === opA.agentUserId)).toBe(false);

    // Untoggle L1 -> false cleanly
    const unboardedRes = await togglePassengerBoarding(
      {
        operatorId: opA.operatorId,
        tripId: opA.tripId,
        userRole: 'CREW',
        payload: { passengerId: paxL1.passengerId, isBoarded: false },
      },
      ctx.appPool,
    );
    expect(unboardedRes.isBoarded).toBe(false);
    expect(unboardedRes.summary.boardedCount).toBe(0);
  });
});
