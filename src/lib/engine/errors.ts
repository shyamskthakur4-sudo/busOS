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
    options?: {
      code?: string;
      statusCode?: number;
      message?: string;
      details?: Record<string, unknown>;
    },
  ) {
    super(
      options?.message ??
        `Insufficient wallet balance/credit limit for user ${userId}: required ${requiredAmount}, available ${availablePurchasingPower}`,
      options?.code ?? 'INSUFFICIENT_CREDIT',
      options?.statusCode ?? 402,
      {
        userId,
        requiredAmount,
        availablePurchasingPower,
        ...(options?.details ?? {}),
      },
    );
  }
}

export class InsufficientAgentCreditError extends InsufficientCreditError {
  constructor(
    userId: string,
    requiredAmount: string,
    availablePurchasingPower: string,
    details?: Record<string, unknown>,
  ) {
    super(userId, requiredAmount, availablePurchasingPower, {
      code: 'INSUFFICIENT_AGENT_CREDIT',
      statusCode: 402,
      message: `Insufficient B2B agent credit limit for agent ${userId}: net payable ${requiredAmount}, available purchasing power ${availablePurchasingPower}`,
      details,
    });
  }
}

export class DuplicateLedgerReferenceError extends BusOSError {
  constructor(referenceId: string, entryType: 'CREDIT' | 'DEBIT') {
    super(
      `A ${entryType} ledger entry with reference "${referenceId}" already exists for this account`,
      'DUPLICATE_LEDGER_REFERENCE',
      409,
      { referenceId, entryType },
    );
  }
}

export class PassengerNotFoundError extends BusOSError {
  constructor(passengerId: string) {
    super(
      `Confirmed passenger ${passengerId} was not found on this trip for operator`,
      'PASSENGER_NOT_FOUND',
      404,
      { passengerId },
    );
  }
}

export class ForbiddenRoleError extends BusOSError {
  constructor(message = 'Your active role does not have permission for this operation') {
    super(message, 'FORBIDDEN_ROLE', 403);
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

export class GdsUnauthorizedError extends BusOSError {
  constructor(
    message = 'Invalid or missing GDS API key',
    code: 'UNAUTHORIZED' | 'INVALID_API_KEY' | 'API_KEY_REVOKED' = 'UNAUTHORIZED',
  ) {
    super(message, code, 401);
  }
}

export class GdsApiKeyNotFoundError extends BusOSError {
  constructor(keyId: string) {
    super(`GDS API key ${keyId} was not found for operator`, 'GDS_API_KEY_NOT_FOUND', 404, {
      keyId,
    });
  }
}

export class MissingIdempotencyKeyError extends BusOSError {
  constructor(message = 'Idempotency-Key header is required for mutating GDS requests') {
    super(message, 'MISSING_IDEMPOTENCY_KEY', 400);
  }
}

export class IdempotencyKeyConflictError extends BusOSError {
  constructor(
    message = 'Idempotency-Key was already used with a different request payload or endpoint',
  ) {
    super(message, 'IDEMPOTENCY_KEY_CONFLICT', 409);
  }
}
