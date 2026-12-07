import { ValidationError } from './errors';
import type {
  CoachGridCell,
  PassengerGender,
  SeatGenderQuota,
} from './types';

/**
 * Multi-Station Segment Overlap Algorithm (CRITICAL):
 * A booking or lock occupies a seat on the half-open interval [from_stop_index, to_stop_index).
 * Two intervals [aFrom, aTo) and [bFrom, bTo) overlap iff:
 *   aFrom < bTo && aTo > bFrom
 *
 * Non-overlapping adjacent segments (e.g. [0, 2) and [2, 4)) evaluate to false.
 */
export function segmentsOverlap(
  aFrom: number,
  aTo: number,
  bFrom: number,
  bTo: number,
): boolean {
  assertValidSegment(aFrom, aTo);
  assertValidSegment(bFrom, bTo);
  return aFrom < bTo && aTo > bFrom;
}

export function assertValidSegment(
  fromStopIndex: number,
  toStopIndex: number,
  maxStopIndex?: number,
): void {
  if (!Number.isInteger(fromStopIndex) || !Number.isInteger(toStopIndex)) {
    throw new ValidationError('Stop indices must be integers', {
      fromStopIndex,
      toStopIndex,
    });
  }
  if (fromStopIndex < 0) {
    throw new ValidationError('fromStopIndex must be >= 0', { fromStopIndex });
  }
  if (toStopIndex <= fromStopIndex) {
    throw new ValidationError('toStopIndex must be strictly greater than fromStopIndex', {
      fromStopIndex,
      toStopIndex,
    });
  }
  if (maxStopIndex !== undefined && toStopIndex > maxStopIndex) {
    throw new ValidationError(
      `toStopIndex (${toStopIndex}) exceeds route maximum stop index (${maxStopIndex})`,
      { fromStopIndex, toStopIndex, maxStopIndex },
    );
  }
}

export interface ActiveSegmentBooking {
  bookingId: string;
  fromStopIndex: number;
  toStopIndex: number;
  passengers: ReadonlyArray<{
    seatCode: string;
    gender: PassengerGender;
  }>;
}

export interface ActiveSegmentLock {
  id: string;
  seatCode: string;
  fromStopIndex: number;
  toStopIndex: number;
  lockedByUserId: string;
  expiresAt: Date;
}

export type BookableGridCell = CoachGridCell & {
  seat_code: string;
  type: 'SEATER' | 'SLEEPER';
};

export function extractBookableSeats(grid: CoachGridCell[]): Map<string, BookableGridCell> {
  const map = new Map<string, BookableGridCell>();
  for (const cell of grid) {
    if (
      (cell.type === 'SEATER' || cell.type === 'SLEEPER') &&
      cell.seat_code !== null &&
      cell.seat_code.trim().length > 0
    ) {
      map.set(cell.seat_code, cell as BookableGridCell);
    }
  }
  return map;
}

/**
 * Finds all bookable seat codes adjacent to `targetSeatCode`.
 * Handles both bidirectional and unidirectional adjacent_seat_code declarations.
 */
export function getAdjacentSeatCodes(
  bookableSeats: Map<string, BookableGridCell>,
  targetSeatCode: string,
): Set<string> {
  const adjacent = new Set<string>();
  const targetCell = bookableSeats.get(targetSeatCode);

  if (
    targetCell?.adjacent_seat_code &&
    targetCell.adjacent_seat_code !== targetSeatCode &&
    bookableSeats.has(targetCell.adjacent_seat_code)
  ) {
    adjacent.add(targetCell.adjacent_seat_code);
  }

  for (const [seatCode, cell] of bookableSeats.entries()) {
    if (seatCode !== targetSeatCode && cell.adjacent_seat_code === targetSeatCode) {
      adjacent.add(seatCode);
    }
  }

  return adjacent;
}

/**
 * Evaluates whether a free seat `targetSeatCode` is gender-restricted on [reqFrom, reqTo)
 * due to an overlapping single-traveler booking in an adjacent seat or static layout quota.
 */
export function resolveSeatGenderRestriction(params: {
  targetSeatCode: string;
  bookableSeats: Map<string, BookableGridCell>;
  activeBookings: ReadonlyArray<ActiveSegmentBooking>;
  reqFrom: number;
  reqTo: number;
  enforceMaleAdjacency: boolean;
  /** Optional seat codes booked together in the SAME pending request (companions) */
  companionSeatCodesInSameRequest?: Set<string>;
}): { restriction: SeatGenderQuota | null; reason: string | null } {
  const {
    targetSeatCode,
    bookableSeats,
    activeBookings,
    reqFrom,
    reqTo,
    enforceMaleAdjacency,
    companionSeatCodesInSameRequest,
  } = params;

  const targetCell = bookableSeats.get(targetSeatCode);
  if (!targetCell) {
    return { restriction: null, reason: null };
  }

  const adjacentCodes = getAdjacentSeatCodes(bookableSeats, targetSeatCode);

  for (const booking of activeBookings) {
    if (!segmentsOverlap(booking.fromStopIndex, booking.toStopIndex, reqFrom, reqTo)) {
      continue;
    }

    // Active passengers on this booking
    if (booking.passengers.length === 0) {
      continue;
    }

    // Single-traveler (or all-female party with no male companion) occupying an adjacent seat
    const allFemaleParty = booking.passengers.every((p) => p.gender === 'FEMALE');
    const allMaleParty = booking.passengers.every((p) => p.gender === 'MALE');

    for (const passenger of booking.passengers) {
      if (!adjacentCodes.has(passenger.seatCode)) {
        continue;
      }

      if (passenger.gender === 'FEMALE' && allFemaleParty) {
        return {
          restriction: 'FEMALE_ONLY',
          reason: `Adjacent seat ${passenger.seatCode} is booked by a single female passenger`,
        };
      }

      if (enforceMaleAdjacency && passenger.gender === 'MALE' && allMaleParty) {
        return {
          restriction: 'MALE_ONLY',
          reason: `Adjacent seat ${passenger.seatCode} is booked by a single male passenger`,
        };
      }
    }
  }

  // Note: If companionSeatCodesInSameRequest includes adjacent seats in the SAME transaction,
  // they are evaluated directly by the booking caller rather than as prior confirmed bookings.
  void companionSeatCodesInSameRequest;

  if (targetCell.gender_quota === 'FEMALE_ONLY') {
    return {
      restriction: 'FEMALE_ONLY',
      reason: 'Seat configured with static FEMALE_ONLY quota',
    };
  }

  if (targetCell.gender_quota === 'MALE_ONLY') {
    return {
      restriction: 'MALE_ONLY',
      reason: 'Seat configured with static MALE_ONLY quota',
    };
  }

  return { restriction: null, reason: null };
}

/**
 * Checks if a travel date string (YYYY-MM-DD) falls on an operator weekend day (default Sun=0, Sat=6).
 */
export function isWeekendTravelDate(
  travelDateIso: string,
  weekendDays: number[] = [0, 6],
): boolean {
  const parsed = new Date(`${travelDateIso}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new ValidationError(`Invalid travelDate format: ${travelDateIso}`);
  }
  const utcDay = parsed.getUTCDay();
  return weekendDays.includes(utcDay);
}

/**
 * Exact integer minor-unit (paise/cents) currency helpers to prevent IEEE-754 rounding drift.
 */
export function toMinorUnits(value: string | number): number {
  const numeric = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(numeric)) {
    throw new ValidationError(`Invalid monetary amount: ${String(value)}`);
  }
  return Math.round(numeric * 100);
}

export function fromMinorUnits(minorUnits: number): string {
  return (minorUnits / 100).toFixed(2);
}

export function fromMinorUnitsNumber(minorUnits: number): number {
  return Math.round(minorUnits) / 100;
}
