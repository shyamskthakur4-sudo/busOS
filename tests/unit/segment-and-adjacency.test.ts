import { describe, expect, it } from 'vitest';
import {
  assertValidSegment,
  extractBookableSeats,
  fromMinorUnits,
  generatePnr,
  isWeekendTravelDate,
  resolveSeatGenderRestriction,
  segmentsOverlap,
  toMinorUnits,
  type ActiveSegmentBooking,
} from '@/lib/engine';
import { coachGridSchema } from '@/lib/validation';
import { buildSampleCoachGrid } from '../setup/postgres';

describe('Multi-station segment overlap & domain primitives (unit)', () => {
  it('treats adjacent non-overlapping segments [0,2) and [2,4) as non-conflicting', () => {
    expect(segmentsOverlap(0, 2, 2, 4)).toBe(false);
    expect(segmentsOverlap(2, 4, 0, 2)).toBe(false);
    expect(segmentsOverlap(0, 1, 1, 2)).toBe(false);
    expect(segmentsOverlap(1, 3, 3, 4)).toBe(false);
  });

  it('detects all overlapping segment patterns accurately', () => {
    expect(segmentsOverlap(0, 2, 1, 3)).toBe(true);
    expect(segmentsOverlap(1, 3, 0, 2)).toBe(true);
    expect(segmentsOverlap(0, 4, 1, 2)).toBe(true);
    expect(segmentsOverlap(1, 2, 0, 4)).toBe(true);
    expect(segmentsOverlap(0, 2, 0, 2)).toBe(true);
  });

  it('rejects malformed segments via assertValidSegment', () => {
    expect(() => assertValidSegment(-1, 2)).toThrow();
    expect(() => assertValidSegment(2, 2)).toThrow();
    expect(() => assertValidSegment(3, 1)).toThrow();
    expect(() => assertValidSegment(0, 5, 4)).toThrow();
    expect(() => assertValidSegment(0, 4, 4)).not.toThrow();
  });

  it('flags adjacent seat as FEMALE_ONLY only for overlapping segments booked by a single female traveler', () => {
    const grid = buildSampleCoachGrid();
    const bookableSeats = extractBookableSeats(grid);

    const bookings: ActiveSegmentBooking[] = [
      {
        bookingId: 'b1',
        fromStopIndex: 0,
        toStopIndex: 2,
        passengers: [{ seatCode: 'L1', gender: 'FEMALE' }],
      },
    ];

    // Overlapping [1, 3) -> L2 is FEMALE_ONLY; L3 (across aisle, adj null) stays unrestricted
    expect(
      resolveSeatGenderRestriction({
        targetSeatCode: 'L2',
        bookableSeats,
        activeBookings: bookings,
        reqFrom: 1,
        reqTo: 3,
        enforceMaleAdjacency: false,
      }).restriction,
    ).toBe('FEMALE_ONLY');

    expect(
      resolveSeatGenderRestriction({
        targetSeatCode: 'L3',
        bookableSeats,
        activeBookings: bookings,
        reqFrom: 1,
        reqTo: 3,
        enforceMaleAdjacency: false,
      }).restriction,
    ).toBeNull();

    // Non-overlapping [2, 4) -> L2 has NO restriction
    expect(
      resolveSeatGenderRestriction({
        targetSeatCode: 'L2',
        bookableSeats,
        activeBookings: bookings,
        reqFrom: 2,
        reqTo: 4,
        enforceMaleAdjacency: false,
      }).restriction,
    ).toBeNull();
  });

  it('computes weekend dates, minor units, PNRs, and coach grid Zod validation cleanly', () => {
    expect(isWeekendTravelDate('2026-12-06')).toBe(true); // Sunday
    expect(isWeekendTravelDate('2026-12-09')).toBe(false); // Wednesday

    expect(toMinorUnits('1234.56')).toBe(123456);
    expect(fromMinorUnits(123456)).toBe('1234.56');

    const pnr = generatePnr('BOS', 7);
    expect(pnr).toMatch(/^BOS[2-9A-HJ-NP-Z]{7}$/);

    const grid = buildSampleCoachGrid();
    expect(coachGridSchema.safeParse(grid).success).toBe(true);
  });
});
