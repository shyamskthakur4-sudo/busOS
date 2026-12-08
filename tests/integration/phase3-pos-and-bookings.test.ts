import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  acquireSeatLock,
  BookingAlreadyCancelledError,
  cancelBooking,
  confirmBooking,
  getTripAvailability,
  SeatGenderRestrictedError,
  SeatUnavailableError,
  shiftBookingSeat,
} from '@/lib/engine';
import {
  bulkScheduleTrips,
  createOperatorTenant,
  createTrip,
  getBookingDetailById,
  listTripsWithOccupancy,
  releaseOwnSeatLocks,
  resolveActingOperatorUser,
  saveCoachLayout,
  saveFareMatrix,
  saveRouteWithStops,
  searchBookings,
  updateTripDetails,
} from '@/lib/services';
import {
  buildSampleCoachGrid,
  createTestPostgres,
  seedOperatorFixture,
  type TestPostgresContext,
} from '../setup/postgres';

describe('Phase 3 Trip Scheduler, POS Flow, Cancellation/Refund & Seat Shift (Real PostgreSQL RLS)', () => {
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

  it('executes Trip creation, Bulk 7-Day scheduling, POS seat locking/release, and confirmBooking with live occupancy', async () => {
    const operator = await createOperatorTenant(
      { name: 'SRS Intercity', slug: `srs-${Date.now()}` },
      ctx.adminPool,
    );
    const actingUser = await resolveActingOperatorUser(
      { operatorId: operator.id },
      ctx.appPool,
    );

    const layout = await saveCoachLayout(
      {
        operatorId: operator.id,
        userId: actingUser.id,
        payload: {
          name: 'Sample 9-Seat Coach',
          busType: 'AC Sleeper Seater',
          grid: buildSampleCoachGrid(),
        },
      },
      ctx.appPool,
    );

    const route = await saveRouteWithStops(
      {
        operatorId: operator.id,
        userId: actingUser.id,
        payload: {
          name: 'Bengaluru -> Hyderabad Express',
          coachLayoutId: layout.id,
          isActive: true,
          stops: [
            {
              cityName: 'Bengaluru',
              arrivalOffsetMins: 0,
              departureOffsetMins: 0,
              boardingPoints: [{ name: 'Majestic Bay 4', offset_mins: 0 }],
            },
            {
              cityName: 'Anantapur',
              arrivalOffsetMins: 210,
              departureOffsetMins: 220,
              boardingPoints: [{ name: 'Anantapur Stand', offset_mins: 220 }],
            },
            {
              cityName: 'Hyderabad',
              arrivalOffsetMins: 520,
              departureOffsetMins: 520,
              boardingPoints: [{ name: 'MGBS Terminal', offset_mins: 520 }],
            },
          ],
        },
      },
      ctx.appPool,
    );

    await saveFareMatrix(
      {
        operatorId: operator.id,
        userId: actingUser.id,
        payload: {
          routeId: route.id,
          entries: [
            {
              fromStopIndex: 0,
              toStopIndex: 1,
              seaterFare: 400,
              sleeperFare: 650,
              weekendMultiplier: 1.25,
            },
            {
              fromStopIndex: 0,
              toStopIndex: 2,
              seaterFare: 800,
              sleeperFare: 1200,
              weekendMultiplier: 1.25,
            },
            {
              fromStopIndex: 1,
              toStopIndex: 2,
              seaterFare: 450,
              sleeperFare: 700,
              weekendMultiplier: 1.25,
            },
          ],
        },
      },
      ctx.appPool,
    );

    // 1. Schedule a single weekend trip (Saturday 2026-12-12)
    const singleTrip = await createTrip(
      {
        operatorId: operator.id,
        userId: actingUser.id,
        payload: {
          routeId: route.id,
          travelDate: '2026-12-12',
          busNumber: 'KA-01-F-9988',
          driverName: 'Ramesh Kumar',
          driverPhone: '9880011223',
          status: 'SCHEDULED',
        },
      },
      ctx.appPool,
    );
    expect(singleTrip.isWeekend).toBe(true);
    expect(singleTrip.bookedSeatsCount).toBe(0);
    expect(singleTrip.totalSeats).toBe(9);

    // 2. Bulk schedule 7 days from 2026-12-12 -> skips 2026-12-12 (already scheduled) and creates 6 more
    const bulkResult = await bulkScheduleTrips(
      {
        operatorId: operator.id,
        userId: actingUser.id,
        payload: {
          routeId: route.id,
          startDate: '2026-12-12',
          days: 7,
          busNumber: 'KA-01-F-9988',
          driverName: 'Ramesh Kumar',
          driverPhone: '9880011223',
          status: 'SCHEDULED',
        },
      },
      ctx.appPool,
    );
    expect(bulkResult.createdTrips).toHaveLength(6);
    expect(bulkResult.skippedDates).toEqual(['2026-12-12']);

    // 3. POS segment availability (Saturday -> 1.25x weekend multiplier + 5% GST)
    const availBefore = await getTripAvailability(
      {
        operatorId: operator.id,
        tripId: singleTrip.id,
        fromStopIndex: 0,
        toStopIndex: 2,
        userId: actingUser.id,
      },
      ctx.appPool,
    );
    expect(availBefore.isWeekend).toBe(true);
    expect(availBefore.weekendMultiplier).toBe(1.25);
    const l1 = availBefore.seats.find((s) => s.seatCode === 'L1')!;
    // 800 * 1.25 = 1000 base + 5% GST (50) = 1050
    expect(l1.baseFare).toBe(1000);
    expect(l1.gstAmount).toBe(50);
    expect(l1.totalFare).toBe(1050);

    // 4. POS clerk locks L1 and L2, then releases L2, then confirms L1 + U1
    const locks = await acquireSeatLock(
      {
        operatorId: operator.id,
        tripId: singleTrip.id,
        seatCodes: ['L1', 'L2'],
        fromStopIndex: 0,
        toStopIndex: 2,
        userId: actingUser.id,
        userRole: actingUser.role,
      },
      ctx.appPool,
    );
    expect(locks).toHaveLength(2);

    const released = await releaseOwnSeatLocks(
      {
        operatorId: operator.id,
        tripId: singleTrip.id,
        userId: actingUser.id,
        userRole: actingUser.role,
        seatCodes: ['L2'],
        fromStopIndex: 0,
        toStopIndex: 2,
      },
      ctx.appPool,
    );
    expect(released.releasedCount).toBe(1);

    const lockU1 = await acquireSeatLock(
      {
        operatorId: operator.id,
        tripId: singleTrip.id,
        seatCodes: ['U1'],
        fromStopIndex: 0,
        toStopIndex: 2,
        userId: actingUser.id,
        userRole: actingUser.role,
      },
      ctx.appPool,
    );

    const confirmed = await confirmBooking(
      {
        operatorId: operator.id,
        tripId: singleTrip.id,
        fromStopIndex: 0,
        toStopIndex: 2,
        bookedByUserId: actingUser.id,
        bookedByUserRole: actingUser.role,
        channel: 'COUNTER',
        paymentMode: 'UPI',
        lockIds: [locks[0].id, lockU1[0].id],
        passengers: [
          {
            seatCode: 'L1',
            name: 'Meera Nair',
            age: 29,
            gender: 'FEMALE',
            phone: '9880011223',
            boardingPoint: 'Majestic Bay 4',
            droppingPoint: 'MGBS Terminal',
          },
          {
            seatCode: 'U1',
            name: 'Arvind Nair',
            age: 31,
            gender: 'MALE',
            phone: '9880011223',
            boardingPoint: 'Majestic Bay 4',
            droppingPoint: 'MGBS Terminal',
          },
        ],
      },
      ctx.appPool,
    );

    expect(confirmed.booking.status).toBe('CONFIRMED');
    expect(confirmed.booking.pnr).toMatch(/^BOS/);
    expect(confirmed.passengers).toHaveLength(2);

    // Occupancy reflects 2 / 9 booked
    const tripsList = await listTripsWithOccupancy(
      { operatorId: operator.id, travelDate: '2026-12-12' },
      ctx.appPool,
    );
    expect(tripsList).toHaveLength(1);
    expect(tripsList[0].bookedSeatsCount).toBe(2);

    // Search bookings by PNR, phone, and travelDate
    const byPnr = await searchBookings(
      { operatorId: operator.id, query: { pnr: confirmed.booking.pnr } },
      ctx.appPool,
    );
    expect(byPnr).toHaveLength(1);
    expect(byPnr[0].fromCity).toBe('Bengaluru');
    expect(byPnr[0].toCity).toBe('Hyderabad');

    const byPhone = await searchBookings(
      { operatorId: operator.id, query: { phone: '9880011223' } },
      ctx.appPool,
    );
    expect(byPhone).toHaveLength(1);

    // Update trip status works under RLS
    const updatedTrip = await updateTripDetails(
      {
        operatorId: operator.id,
        tripId: singleTrip.id,
        payload: { status: 'DEPARTED' },
      },
      ctx.appPool,
    );
    expect(updatedTrip.status).toBe('DEPARTED');
  });

  it('processes partial and full cancellation inside a transaction, releases seats, heals adjacency, and posts atomic CREDIT ledger entries', async () => {
    const fixture = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `cancel-${Date.now()}`,
      travelDate: '2026-12-09',
      agentWalletBalance: '5000.00',
      agentCreditLimit: '2000.00',
    });

    // 1. Walk-in COUNTER booking for L1 (FEMALE) + L2 (MALE) on [0, 4)
    const counterBooking = await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
        bookedByUserId: fixture.counterUserId,
        channel: 'COUNTER',
        paymentMode: 'CASH',
        passengers: [
          {
            seatCode: 'L1',
            name: 'Kavya Rao',
            age: 27,
            gender: 'FEMALE',
            phone: '9880055551',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
          {
            seatCode: 'L2',
            name: 'Rohan Rao',
            age: 30,
            gender: 'MALE',
            phone: '9880055552',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
        ],
      },
      ctx.appPool,
    );
    // [0, 4) = 4 hops * 300 = 1200/seater => 2400 base + 120 GST = 2520.00 total
    expect(counterBooking.booking.totalFare).toBe('2520.00');

    // Partial cancel ONLY L2 (male companion)
    const partialCancel = await cancelBooking(
      {
        operatorId: fixture.operatorId,
        bookingId: counterBooking.booking.id,
        seatCodes: ['L2'],
        actorUserId: fixture.counterUserId,
        reason: 'Passenger dropped out',
      },
      ctx.appPool,
    );

    expect(partialCancel.booking.status).toBe('PARTIAL_CANCEL');
    expect(partialCancel.cancelledSeatCodes).toEqual(['L2']);
    expect(partialCancel.remainingActiveSeatCodes).toEqual(['L1']);
    expect(partialCancel.refundAmount).toBe('1260.00');
    const partialCredit = partialCancel.ledgerEntries.find((e) => e.type === 'CREDIT');
    expect(partialCredit).toBeDefined();
    expect(partialCredit?.amount).toBe('1260.00');
    expect(partialCredit?.referenceId).toBe(`${counterBooking.booking.pnr}:CANCEL:1`);

    // After L2 cancelled, L1 (FEMALE) is solo -> L2 becomes FEMALE_ONLY!
    const availAfterPartial = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
      },
      ctx.appPool,
    );
    expect(availAfterPartial.seats.find((s) => s.seatCode === 'L1')?.status).toBe('BOOKED');
    expect(availAfterPartial.seats.find((s) => s.seatCode === 'L2')?.status).toBe('FEMALE_ONLY');

    // Full cancel remaining seat L1
    const finalCancel = await cancelBooking(
      {
        operatorId: fixture.operatorId,
        bookingId: counterBooking.booking.id,
        actorUserId: fixture.counterUserId,
      },
      ctx.appPool,
    );
    expect(finalCancel.booking.status).toBe('CANCELLED');
    expect(finalCancel.cancelledSeatCodes).toEqual(['L1']);
    expect(finalCancel.refundAmount).toBe('1260.00');
    expect(
      finalCancel.ledgerEntries.find((e) => e.type === 'CREDIT')?.referenceId,
    ).toBe(`${counterBooking.booking.pnr}:CANCEL:2`);

    // Both L1 and L2 are now AVAILABLE!
    const availAfterFull = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
      },
      ctx.appPool,
    );
    expect(availAfterFull.seats.find((s) => s.seatCode === 'L1')?.status).toBe('AVAILABLE');
    expect(availAfterFull.seats.find((s) => s.seatCode === 'L2')?.status).toBe('AVAILABLE');

    // Double cancellation rejects with BookingAlreadyCancelledError
    await expect(
      cancelBooking(
        {
          operatorId: fixture.operatorId,
          bookingId: counterBooking.booking.id,
          actorUserId: fixture.counterUserId,
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(BookingAlreadyCancelledError);

    // 2. Agent wallet-backed booking -> cancellation credits wallet_balance back
    const agentBooking = await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
        bookedByUserId: fixture.agentUserId,
        channel: 'AGENT',
        passengers: [
          {
            seatCode: 'L3',
            name: 'Agent Pax',
            age: 35,
            gender: 'MALE',
            phone: '9880066661',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Anantapur Main Stand',
          },
        ],
      },
      ctx.appPool,
    );
    // [0, 2) = 600 + 30 GST = 630 => 5000 - 630 = 4370.00
    expect(agentBooking.walletBalanceAfter).toBe('4370.00');

    const agentCancel = await cancelBooking(
      {
        operatorId: fixture.operatorId,
        bookingId: agentBooking.booking.id,
        actorUserId: fixture.counterUserId,
      },
      ctx.appPool,
    );
    expect(agentCancel.refundAmount).toBe('630.00');
    expect(agentCancel.walletBalanceAfter).toBe('5000.00');
    expect(agentCancel.ledgerEntries).toHaveLength(1);
    expect(agentCancel.ledgerEntries[0].type).toBe('CREDIT');

    const hydrated = await getBookingDetailById(
      { operatorId: fixture.operatorId, bookingId: counterBooking.booking.id },
      ctx.appPool,
    );
    expect(hydrated?.refundedAmount).toBe('2520.00');
  });

  it('shifts seats atomically inside a single transaction while enforcing overlap, Ladies adjacency, and tenant RLS', async () => {
    const fixture = await seedOperatorFixture(ctx.adminPool, {
      slugSuffix: `shift-${Date.now()}`,
      travelDate: '2026-12-09',
    });

    const otherOperator = await createOperatorTenant(
      { name: 'Foreign Operator', slug: `foreign-${Date.now()}` },
      ctx.adminPool,
    );
    const otherUser = await resolveActingOperatorUser(
      { operatorId: otherOperator.id },
      ctx.appPool,
    );

    // Book L1 (FEMALE) on [0, 2) -> makes L2 FEMALE_ONLY on overlapping segments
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
            name: 'Divya Iyer',
            age: 26,
            gender: 'FEMALE',
            phone: '9880077771',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Anantapur Main Stand',
          },
        ],
      },
      ctx.appPool,
    );

    // Book L3 (MALE) on [0, 4)
    const maleBooking = await confirmBooking(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
        bookedByUserId: fixture.counterUserId,
        channel: 'COUNTER',
        passengers: [
          {
            seatCode: 'L3',
            name: 'Karthik Hegde',
            age: 33,
            gender: 'MALE',
            phone: '9880077772',
            boardingPoint: 'Bengaluru Main Stand',
            droppingPoint: 'Hyderabad Main Stand',
          },
        ],
      },
      ctx.appPool,
    );

    // Attempt to shift MALE on L3 -> L2 (adjacent to FEMALE on L1) MUST fail
    await expect(
      shiftBookingSeat(
        {
          operatorId: fixture.operatorId,
          bookingId: maleBooking.booking.id,
          fromSeatCode: 'L3',
          toSeatCode: 'L2',
          actorUserId: fixture.counterUserId,
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(SeatGenderRestrictedError);

    // Attempt to shift L3 -> occupied L1 MUST fail
    await expect(
      shiftBookingSeat(
        {
          operatorId: fixture.operatorId,
          bookingId: maleBooking.booking.id,
          fromSeatCode: 'L3',
          toSeatCode: 'L1',
          actorUserId: fixture.counterUserId,
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(SeatUnavailableError);

    // Cross-tenant RLS isolation: Operator B cannot read or shift Operator A's booking
    const crossTenantRead = await getBookingDetailById(
      {
        operatorId: otherOperator.id,
        bookingId: maleBooking.booking.id,
        userId: otherUser.id,
      },
      ctx.appPool,
    );
    expect(crossTenantRead).toBeNull();

    // Valid shift L3 -> L6 (single window seat) SUCCEEDS atomically
    const shifted = await shiftBookingSeat(
      {
        operatorId: fixture.operatorId,
        bookingId: maleBooking.booking.id,
        fromSeatCode: 'L3',
        toSeatCode: 'L6',
        actorUserId: fixture.counterUserId,
      },
      ctx.appPool,
    );
    expect(shifted.fromSeatCode).toBe('L3');
    expect(shifted.toSeatCode).toBe('L6');

    const availAfterShift = await getTripAvailability(
      {
        operatorId: fixture.operatorId,
        tripId: fixture.tripId,
        fromStopIndex: 0,
        toStopIndex: 4,
      },
      ctx.appPool,
    );
    expect(availAfterShift.seats.find((s) => s.seatCode === 'L3')?.status).toBe('AVAILABLE');
    expect(availAfterShift.seats.find((s) => s.seatCode === 'L6')?.status).toBe('BOOKED');
  });
});
