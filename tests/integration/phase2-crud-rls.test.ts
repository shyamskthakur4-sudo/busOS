import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildCoachPreset } from '@/lib/coach/engine';
import { confirmBooking, getTripAvailability } from '@/lib/engine';
import {
  CoachLayoutInUseError,
  CoachLayoutNotFoundError,
  createOperatorTenant,
  deleteCoachLayout,
  getCoachLayoutById,
  getRouteFareMatrix,
  listCoachLayouts,
  listRoutesWithStops,
  RouteNotFoundError,
  saveCoachLayout,
  saveFareMatrix,
  saveRouteWithStops,
} from '@/lib/services';
import { createTestPostgres, type TestPostgresContext } from '../setup/postgres';

describe('Phase 2 Coach Layout, Routes/Stops & Fare Matrix CRUD under PostgreSQL RLS', () => {
  let ctx: TestPostgresContext;
  let opAId: string;
  let opBId: string;

  beforeAll(async () => {
    ctx = await createTestPostgres();
  });

  afterAll(async () => {
    await ctx.cleanup();
  });

  beforeEach(async () => {
    await ctx.adminPool.query('TRUNCATE TABLE operators CASCADE');
    const opA = await createOperatorTenant(
      { name: 'Alpha Express', slug: `alpha-${Date.now()}` },
      ctx.adminPool,
    );
    const opB = await createOperatorTenant(
      { name: 'Beta Travels', slug: `beta-${Date.now()}` },
      ctx.adminPool,
    );
    opAId = opA.id;
    opBId = opB.id;
  });

  it('persists coach layouts, routes/stops, and atomic fare matrix under busos_app RLS and wires seamlessly into Phase 1 engine', async () => {
    const preset = buildCoachPreset('combo-2-1-45');
    const savedLayout = await saveCoachLayout(
      {
        operatorId: opAId,
        payload: {
          name: 'Combo 45 Fleet',
          busType: preset.busType,
          grid: preset.grid,
        },
      },
      ctx.appPool,
    );

    expect(savedLayout.totalSeats).toBe(45);
    expect(savedLayout.decks).toBe(2);

    const layoutsA = await listCoachLayouts({ operatorId: opAId }, ctx.appPool);
    expect(layoutsA).toHaveLength(1);

    // Create 4-stop route with boarding points
    const savedRoute = await saveRouteWithStops(
      {
        operatorId: opAId,
        payload: {
          name: 'Bengaluru -> Hyderabad Corridor',
          coachLayoutId: savedLayout.id,
          isActive: true,
          stops: [
            {
              cityName: 'Bengaluru',
              arrivalOffsetMins: 0,
              departureOffsetMins: 0,
              boardingPoints: [
                { name: 'Majestic Terminal', landmark: 'Bay 4', offset_mins: 0 },
                { name: 'Hebbal Flyover', offset_mins: 35 },
              ],
            },
            {
              cityName: 'Anantapur',
              arrivalOffsetMins: 210,
              departureOffsetMins: 220,
              boardingPoints: [{ name: 'Anantapur Bypass', offset_mins: 220 }],
            },
            {
              cityName: 'Kurnool',
              arrivalOffsetMins: 340,
              departureOffsetMins: 350,
              boardingPoints: [{ name: 'Kurnool Stand', offset_mins: 350 }],
            },
            {
              cityName: 'Hyderabad',
              arrivalOffsetMins: 520,
              departureOffsetMins: 520,
              boardingPoints: [{ name: 'MGBS', offset_mins: 520 }],
            },
          ],
        },
      },
      ctx.appPool,
    );

    expect(savedRoute.stops).toHaveLength(4);
    expect(savedRoute.expectedFarePairs).toBe(6);

    // Deleting a layout referenced by a route must surface CoachLayoutInUseError
    await expect(
      deleteCoachLayout(
        { operatorId: opAId, layoutId: savedLayout.id },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(CoachLayoutInUseError);

    // Auto-generated fare matrix returns all 6 forward pairs (from < to)
    const matrixView = await getRouteFareMatrix(
      { operatorId: opAId, routeId: savedRoute.id },
      ctx.appPool,
    );
    expect(matrixView.segments).toHaveLength(6);
    expect(matrixView.route.hasSeaters).toBe(true);
    expect(matrixView.route.hasSleepers).toBe(true);

    // Save all 6 pairs atomically
    const savedFares = await saveFareMatrix(
      {
        operatorId: opAId,
        payload: {
          routeId: savedRoute.id,
          entries: matrixView.segments.map((seg) => ({
            fromStopIndex: seg.fromStopIndex,
            toStopIndex: seg.toStopIndex,
            seaterFare: (seg.toStopIndex - seg.fromStopIndex) * 400,
            sleeperFare: (seg.toStopIndex - seg.fromStopIndex) * 650,
            weekendMultiplier: 1.2,
          })),
        },
      },
      ctx.appPool,
    );
    expect(savedFares).toHaveLength(6);

    // Reorder / shrink route stops from 4 to 3 -> out-of-range fare pairs (toStopIndex >= 3) are pruned cleanly
    const updatedRoute = await saveRouteWithStops(
      {
        operatorId: opAId,
        payload: {
          id: savedRoute.id,
          name: 'Bengaluru -> Kurnool Express',
          coachLayoutId: savedLayout.id,
          isActive: true,
          stops: [
            {
              cityName: 'Bengaluru',
              arrivalOffsetMins: 0,
              departureOffsetMins: 0,
              boardingPoints: [{ name: 'Majestic Terminal', offset_mins: 0 }],
            },
            {
              cityName: 'Anantapur',
              arrivalOffsetMins: 210,
              departureOffsetMins: 220,
              boardingPoints: [{ name: 'Anantapur Bypass', offset_mins: 220 }],
            },
            {
              cityName: 'Kurnool',
              arrivalOffsetMins: 340,
              departureOffsetMins: 340,
              boardingPoints: [{ name: 'Kurnool Stand', offset_mins: 340 }],
            },
          ],
        },
      },
      ctx.appPool,
    );
    expect(updatedRoute.stops).toHaveLength(3);
    expect(updatedRoute.configuredFarePairs).toBe(3);

    // Verify Phase 1 Reservation Engine operates cleanly on this Phase 2 layout, route & fares!
    const userRes = await ctx.adminPool.query<{ id: string }>(
      `SELECT id FROM users WHERE operator_id = $1 LIMIT 1`,
      [opAId],
    );
    const adminUserId = userRes.rows[0].id;

    const tripRes = await ctx.adminPool.query<{ id: string }>(
      `INSERT INTO trips (
        operator_id, route_id, coach_layout_id, travel_date,
        bus_number, driver_name, driver_phone, status
      ) VALUES ($1, $2, $3, '2026-12-09'::date, 'KA-01-AA-1234', 'Suresh', '9999999999', 'SCHEDULED')
      RETURNING id`,
      [opAId, updatedRoute.id, savedLayout.id],
    );
    const tripId = tripRes.rows[0].id;

    // Book L1 for single female -> L2 automatically becomes FEMALE_ONLY!
    const booking = await confirmBooking(
      {
        operatorId: opAId,
        tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
        bookedByUserId: adminUserId,
        channel: 'COUNTER',
        paymentMode: 'CASH',
        passengers: [
          {
            seatCode: 'L1',
            name: 'Kavya Nair',
            age: 26,
            gender: 'FEMALE',
            phone: '9888877777',
            boardingPoint: 'Majestic Terminal',
            droppingPoint: 'Kurnool Stand',
          },
        ],
      },
      ctx.appPool,
    );
    expect(booking.booking.status).toBe('CONFIRMED');

    const avail = await getTripAvailability(
      {
        operatorId: opAId,
        tripId,
        fromStopIndex: 0,
        toStopIndex: 2,
      },
      ctx.appPool,
    );
    expect(avail.seats).toHaveLength(45);
    expect(avail.seats.find((s) => s.seatCode === 'L1')?.status).toBe('BOOKED');
    expect(avail.seats.find((s) => s.seatCode === 'L2')?.status).toBe('FEMALE_ONLY');
  });

  it('strictly isolates coach layouts, routes, and fare matrices across tenants under RLS', async () => {
    const preset = buildCoachPreset('seater-2-2-45');
    const layoutA = await saveCoachLayout(
      {
        operatorId: opAId,
        payload: {
          name: 'Alpha 45 Seater',
          busType: preset.busType,
          grid: preset.grid,
        },
      },
      ctx.appPool,
    );

    const routeA = await saveRouteWithStops(
      {
        operatorId: opAId,
        payload: {
          name: 'Alpha Route',
          coachLayoutId: layoutA.id,
          isActive: true,
          stops: [
            { cityName: 'A', arrivalOffsetMins: 0, departureOffsetMins: 0, boardingPoints: [] },
            { cityName: 'B', arrivalOffsetMins: 120, departureOffsetMins: 120, boardingPoints: [] },
          ],
        },
      },
      ctx.appPool,
    );

    // Operator B sees 0 layouts and 0 routes
    expect(await listCoachLayouts({ operatorId: opBId }, ctx.appPool)).toHaveLength(0);
    expect(await listRoutesWithStops({ operatorId: opBId }, ctx.appPool)).toHaveLength(0);
    expect(
      await getCoachLayoutById({ operatorId: opBId, layoutId: layoutA.id }, ctx.appPool),
    ).toBeNull();

    // Operator B cannot link Operator A's coach_layout_id or read/write Operator A's fare matrix
    await expect(
      saveRouteWithStops(
        {
          operatorId: opBId,
          payload: {
            name: 'Cross-Tenant Hijack Route',
            coachLayoutId: layoutA.id,
            isActive: true,
            stops: [
              { cityName: 'X', arrivalOffsetMins: 0, departureOffsetMins: 0, boardingPoints: [] },
              { cityName: 'Y', arrivalOffsetMins: 60, departureOffsetMins: 60, boardingPoints: [] },
            ],
          },
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(CoachLayoutNotFoundError);

    await expect(
      getRouteFareMatrix({ operatorId: opBId, routeId: routeA.id }, ctx.appPool),
    ).rejects.toBeInstanceOf(RouteNotFoundError);

    await expect(
      saveFareMatrix(
        {
          operatorId: opBId,
          payload: {
            routeId: routeA.id,
            entries: [
              {
                fromStopIndex: 0,
                toStopIndex: 1,
                seaterFare: 100,
                sleeperFare: 200,
                weekendMultiplier: 1,
              },
            ],
          },
        },
        ctx.appPool,
      ),
    ).rejects.toBeInstanceOf(RouteNotFoundError);
  });
});
