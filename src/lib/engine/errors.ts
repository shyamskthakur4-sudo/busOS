export class BusOSError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: Record<string, unknown>;

  constructor(
    message: string,
    code: string,
    statusCode = 400,
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = new.target.name;
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export class ValidationError extends BusOSError {
  constructor(message: string, details?: Record<string, unknown>) {
    super(message, 'VALIDATION_ERROR', 400, details);
  }
}

export class TenantIsolationError extends BusOSError {
  constructor(message = 'Cross-tenant access denied', details?: Record<string, unknown>) {
    super(message, 'TENANT_ISOLATION_VIOLATION', 403, details);
  }
}

export class TripNotFoundError extends BusOSError {
  constructor(tripId: string) {
    super(`Trip ${tripId} was not found for operator`, 'TRIP_NOT_FOUND', 404, { tripId });
  }
}

export class TripNotBookableError extends BusOSError {
  constructor(tripId: string, status: string) {
    super(
      `Trip ${tripId} is in ${status} status and cannot accept new locks or bookings`,
      'TRIP_NOT_BOOKABLE',
      409,
      { tripId, status },
    );
  }
}

export class SeatNotFoundError extends BusOSError {
  constructor(seatCode: string) {
    super(`Seat ${seatCode} does not exist as a bookable seat in coach layout`, 'SEAT_NOT_FOUND', 404, {
      seatCode,
    });
  }
}

export class SeatUnavailableError extends BusOSError {
  constructor(seatCode: string, reason: string, details?: Record<string, unknown>) {
    super(`Seat ${seatCode} is unavailable: ${reason}`, 'SEAT_UNAVAILABLE', 409, {
      seatCode,
      reason,
      ...details,
    });
  }
}

export class SeatLockConflictError extends BusOSError {
  constructor(seatCode: string, details?: Record<string, unknown>) {
    super(
      `Seat ${seatCode} is already locked for an overlapping segment`,
      'SEAT_LOCK_CONFLICT',
      409,
      { seatCode, ...details },
    );
  }
}

export class SeatGenderRestrictedError extends BusOSError {
  constructor(
    seatCode: string,
    requiredRestriction: 'FEMALE_ONLY' | 'MALE_ONLY',
    providedGender: string,
  ) {
    super(
      `Seat ${seatCode} is restricted to ${requiredRestriction} due to adjacency/quota rules (got ${providedGender})`,
      'SEAT_GENDER_RESTRICTED',
      409,
      { seatCode, requiredRestriction, providedGender },
    );
  }
}

export class FareNotFoundError extends BusOSError {
  constructor(routeId: string, fromStopIndex: number, toStopIndex: number) {
    super(
      `No fare configured on route ${routeId} for segment ${fromStopIndex} -> ${toStopIndex}`,
      'FARE_NOT_FOUND',
      404,
      { routeId, fromStopIndex, toStopIndex },
    );
  }
}

export class UserNotFoundError extends BusOSError {
  constructor(userId: string) {
    super(`User ${userId} was not found or is inactive for operator`, 'USER_NOT_FOUND', 404, {
      userId,
    });
  }
}

export class InsufficientCreditError extends BusOSError {
  constructor(
    userId: string,
    requiredAmount: string,
    availablePurchasingPower: string,
  ) {
    super(
      `Insufficient wallet balance/credit limit for user ${userId}: required ${requiredAmount}, available ${availablePurchasingPower}`,
      'INSUFFICIENT_CREDIT',
      402,
      { userId, requiredAmount, availablePurchasingPower },
    );
  }
}

export class BookingNotFoundError extends BusOSError {
  constructor(bookingId: string) {
    super(`Booking ${bookingId} was not found for operator`, 'BOOKING_NOT_FOUND', 404, {
      bookingId,
    });
  }
}

export class BookingAlreadyCancelledError extends BusOSError {
  constructor(pnr: string) {
    super(
      `Booking ${pnr} is already completely cancelled`,
      'BOOKING_ALREADY_CANCELLED',
      409,
      { pnr },
    );
  }
}

export class SeatAlreadyCancelledError extends BusOSError {
  constructor(seatCode: string) {
    super(
      `Seat ${seatCode} is already cancelled on this booking`,
      'SEAT_ALREADY_CANCELLED',
      409,
      { seatCode },
    );
  }
}
