import { describe, expect, it } from 'vitest';
import {
  autoNumberGridSeats,
  buildBlankDeckGrid,
  buildCoachPreset,
  computeAdjacentSeatCodes,
  paintCellOnGrid,
  summarizeCoachGrid,
} from '@/lib/coach/engine';
import {
  extractBookableSeats,
  getAdjacentSeatCodes,
  resolveSeatGenderRestriction,
  type ActiveSegmentBooking,
} from '@/lib/engine';
import {
  applyBulkPerKmPricing,
  generateSegmentPairs,
} from '@/lib/fares/pairs';
import {
  saveCoachLayoutSchema,
  saveFareMatrixSchema,
  saveRouteSchema,
} from '@/lib/validation';

describe('Phase 2 Coach Layout Engine, Presets & Fare Matrix Pairs (unit)', () => {
  it('generates exact 2+1 Sleeper 36-Berth, 2+2 Seater 45-Seat, and 2+1 Combo presets', () => {
    const sleeper36 = buildCoachPreset('sleeper-2-1-36');
    const sleeperSummary = summarizeCoachGrid(sleeper36.grid);
    expect(sleeperSummary.totalSeats).toBe(36);
    expect(sleeperSummary.lowerSeats).toBe(18);
    expect(sleeperSummary.upperSeats).toBe(18);
    expect(sleeperSummary.sleeperCount).toBe(36);
    expect(sleeperSummary.decks).toBe(2);
    expect(
      saveCoachLayoutSchema.safeParse({
        name: sleeper36.label,
        busType: sleeper36.busType,
        grid: sleeper36.grid,
      }).success,
    ).toBe(true);

    const seater45 = buildCoachPreset('seater-2-2-45');
    const seaterSummary = summarizeCoachGrid(seater45.grid);
    expect(seaterSummary.totalSeats).toBe(45);
    expect(seaterSummary.lowerSeats).toBe(45);
    expect(seaterSummary.upperSeats).toBe(0);
    expect(seaterSummary.seaterCount).toBe(45);
    expect(seaterSummary.decks).toBe(1);
    expect(
      saveCoachLayoutSchema.safeParse({
        name: seater45.label,
        busType: seater45.busType,
        grid: seater45.grid,
      }).success,
    ).toBe(true);

    // Rear 5-seat bench (L41..L45) integrates cleanly with Phase 1 adjacency lookup
    const bookable45 = extractBookableSeats(seater45.grid);
    expect(Array.from(getAdjacentSeatCodes(bookable45, 'L42')).sort()).toEqual([
      'L41',
      'L43',
    ]);
    expect(Array.from(getAdjacentSeatCodes(bookable45, 'L41'))).toEqual(['L42']);

    const combo45 = buildCoachPreset('combo-2-1-45');
    const comboSummary = summarizeCoachGrid(combo45.grid);
    expect(comboSummary.totalSeats).toBe(45);
    expect(comboSummary.seaterCount).toBe(30);
    expect(comboSummary.sleeperCount).toBe(15);
    expect(comboSummary.decks).toBe(2);
    expect(
      saveCoachLayoutSchema.safeParse({
        name: combo45.label,
        busType: combo45.busType,
        grid: combo45.grid,
      }).success,
    ).toBe(true);
  });

  it('paints vertical/horizontal 2-cell sleepers, prevents overlaps, auto-numbers, and feeds Phase 1 Ladies Adjacency', () => {
    let cells = buildBlankDeckGrid('LOWER', 4, 4);

    // Paint two side-by-side vertical sleepers at (0,0) and (0,1), AISLE at (0,2), single horizontal sleeper at (0,2)? No, AISLE at (0,2), SEATER at (0,3)
    cells = paintCellOnGrid({
      cells,
      deck: 'LOWER',
      row: 0,
      col: 0,
      tool: 'SLEEPER_V',
      deckRows: 4,
      deckCols: 4,
    }).cells;

    cells = paintCellOnGrid({
      cells,
      deck: 'LOWER',
      row: 0,
      col: 1,
      tool: 'SLEEPER_V',
      deckRows: 4,
      deckCols: 4,
    }).cells;

    cells = paintCellOnGrid({
      cells,
      deck: 'LOWER',
      row: 0,
      col: 2,
      tool: 'AISLE',
      deckRows: 4,
      deckCols: 4,
    }).cells;

    cells = paintCellOnGrid({
      cells,
      deck: 'LOWER',
      row: 0,
      col: 3,
      tool: 'SEATER',
      deckRows: 4,
      deckCols: 4,
    }).cells;

    // Horizontal sleeper across rows 2, cols 0..1
    cells = paintCellOnGrid({
      cells,
      deck: 'LOWER',
      row: 2,
      col: 0,
      tool: 'SLEEPER_H',
      deckRows: 4,
      deckCols: 4,
    }).cells;

    // Out-of-bounds SLEEPER_V at bottom row 3 must reject gracefully
    const oob = paintCellOnGrid({
      cells,
      deck: 'LOWER',
      row: 3,
      col: 3,
      tool: 'SLEEPER_V',
      deckRows: 4,
      deckCols: 4,
    });
    expect(oob.outOfBounds).toBe(true);

    const numbered = autoNumberGridSeats(cells);
    const l1 = numbered.find((c) => c.seat_code === 'L1');
    const l2 = numbered.find((c) => c.seat_code === 'L2');
    const l3 = numbered.find((c) => c.seat_code === 'L3');
    const l4 = numbered.find((c) => c.seat_code === 'L4');

    expect(l1?.row_span).toBe(2);
    expect(l1?.adjacent_seat_code).toBe('L2');
    expect(l2?.adjacent_seat_code).toBe('L1');
    expect(l3?.adjacent_seat_code).toBeNull(); // separated by AISLE at col 2
    expect(l4?.col_span).toBe(2);

    // Verify Phase 1 Ladies Adjacency engine sees L2 as FEMALE_ONLY when single female books L1
    const bookable = extractBookableSeats(computeAdjacentSeatCodes(numbered));
    const bookings: ActiveSegmentBooking[] = [
      {
        bookingId: 'b-test',
        fromStopIndex: 0,
        toStopIndex: 2,
        passengers: [{ seatCode: 'L1', gender: 'FEMALE' }],
      },
    ];
    expect(
      resolveSeatGenderRestriction({
        targetSeatCode: 'L2',
        bookableSeats: bookable,
        activeBookings: bookings,
        reqFrom: 0,
        reqTo: 2,
        enforceMaleAdjacency: false,
      }).restriction,
    ).toBe('FEMALE_ONLY');
  });

  it('auto-generates N*(N-1)/2 forward segment pairs and computes bulk per-km fares', () => {
    const stops = [
      { stopIndex: 0, cityName: 'Bengaluru', arrivalOffsetMins: 0, departureOffsetMins: 0 },
      { stopIndex: 1, cityName: 'Anantapur', arrivalOffsetMins: 210, departureOffsetMins: 220 },
      { stopIndex: 2, cityName: 'Kurnool', arrivalOffsetMins: 340, departureOffsetMins: 350 },
      { stopIndex: 3, cityName: 'Hyderabad', arrivalOffsetMins: 520, departureOffsetMins: 520 },
    ];

    const pairs = generateSegmentPairs(stops, [
      {
        fromStopIndex: 0,
        toStopIndex: 3,
        seaterFare: '1150.00',
        sleeperFare: '1750.00',
        weekendMultiplier: '1.25',
      },
    ]);

    // 4 stops => 4*3/2 = 6 pairs
    expect(pairs).toHaveLength(6);
    expect(pairs.map((p) => `${p.fromStopIndex}->${p.toStopIndex}`)).toEqual([
      '0->1',
      '0->2',
      '0->3',
      '1->2',
      '1->3',
      '2->3',
    ]);

    const fullLeg = pairs.find((p) => p.fromStopIndex === 0 && p.toStopIndex === 3);
    expect(fullLeg?.isPersisted).toBe(true);
    expect(fullLeg?.seaterFare).toBe('1150.00');
    expect(fullLeg?.weekendMultiplier).toBe('1.25');

    const priced = applyBulkPerKmPricing(pairs, {
      seaterPerKm: 2,
      sleeperPerKm: 3,
      avgSpeedKmh: 60,
      minFare: 200,
      roundToNearest: 10,
      weekendMultiplier: 1.15,
    });

    // 0->1 is 210 mins @ 60 km/h = 210 km -> seater 420, sleeper 630
    expect(priced[0].seaterFare).toBe('420.00');
    expect(priced[0].sleeperFare).toBe('630.00');
    expect(priced[0].weekendMultiplier).toBe('1.15');
  });

  it('rejects non-monotonic stop offsets and invalid fare matrix inputs via Zod', () => {
    const badRoute = saveRouteSchema.safeParse({
      name: 'Invalid Order Route',
      coachLayoutId: '00000000-0000-4000-8000-000000000001',
      isActive: true,
      stops: [
        { cityName: 'Origin', arrivalOffsetMins: 0, departureOffsetMins: 60, boardingPoints: [] },
        { cityName: 'Stop 1', arrivalOffsetMins: 30, departureOffsetMins: 40, boardingPoints: [] },
      ],
    });
    expect(badRoute.success).toBe(false);

    const badFares = saveFareMatrixSchema.safeParse({
      routeId: '00000000-0000-4000-8000-000000000001',
      entries: [
        {
          fromStopIndex: 2,
          toStopIndex: 1,
          seaterFare: 500,
          sleeperFare: 800,
          weekendMultiplier: 1.1,
        },
      ],
    });
    expect(badFares.success).toBe(false);
  });
});
