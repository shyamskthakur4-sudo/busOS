export type UserRole =
  | 'SUPER_ADMIN'
  | 'OPERATOR_ADMIN'
  | 'BRANCH_MANAGER'
  | 'COUNTER_CLERK'
  | 'AGENT'
  | 'CREW';

export type DeckType = 'LOWER' | 'UPPER';

export type SeatCellType = 'SEATER' | 'SLEEPER' | 'AISLE' | 'EMPTY';

export type PassengerGender = 'MALE' | 'FEMALE' | 'OTHER';

export type SeatGenderQuota = 'FEMALE_ONLY' | 'MALE_ONLY';

export type SeatStatus =
  | 'AVAILABLE'
  | 'BOOKED'
  | 'LOCKED'
  | 'FEMALE_ONLY'
  | 'MALE_ONLY';

export type TripStatus = 'SCHEDULED' | 'DEPARTED' | 'COMPLETED' | 'CANCELLED';

export type BookingChannel = 'COUNTER' | 'AGENT' | 'D2C' | 'GDS_API';

export type BookingStatus = 'CONFIRMED' | 'CANCELLED' | 'PARTIAL_CANCEL';

export type PassengerStatus = 'CONFIRMED' | 'CANCELLED';

export type LedgerEntryType = 'DEBIT' | 'CREDIT';

export type PaymentMode = 'WALLET' | 'CASH' | 'UPI' | 'CARD' | 'ONLINE';

export interface OperatorSettings {
  gst_rate_pct?: number;
  default_lock_ttl_seconds?: number;
  enforce_male_adjacency?: boolean;
  weekend_days?: number[]; // 0 = Sunday .. 6 = Saturday; defaults to [0, 6]
  currency?: string;
  timezone?: string;
}

export interface CoachGridCell {
  seat_code: string | null;
  deck: DeckType;
  row: number;
  col: number;
  row_span: number;
  col_span: number;
  type: SeatCellType;
  is_window: boolean;
  adjacent_seat_code: string | null;
  gender_quota?: SeatGenderQuota | null;
}

export interface BoardingPoint {
  name: string;
  landmark?: string;
  offset_mins: number;
}

export interface ComputedSeatAvailability {
  seatCode: string;
  deck: DeckType;
  row: number;
  col: number;
  rowSpan: number;
  colSpan: number;
  type: 'SEATER' | 'SLEEPER';
  isWindow: boolean;
  adjacentSeatCode: string | null;
  status: SeatStatus;
  baseFare: number;
  gstAmount: number;
  totalFare: number;
  lockedByUserId: string | null;
  lockExpiresAt: Date | null;
  restrictionReason: string | null;
}

export interface TripAvailabilitySummary {
  totalBookableSeats: number;
  availableCount: number;
  bookedCount: number;
  lockedCount: number;
  femaleOnlyCount: number;
  maleOnlyCount: number;
}

export interface TripAvailabilityResult {
  tripId: string;
  operatorId: string;
  routeId: string;
  travelDate: string;
  fromStopIndex: number;
  toStopIndex: number;
  isWeekend: boolean;
  weekendMultiplier: number;
  gstRatePct: number;
  seats: ComputedSeatAvailability[];
  summary: TripAvailabilitySummary;
}

export interface AcquireSeatLockInput {
  operatorId: string;
  tripId: string;
  seatCodes: string[];
  fromStopIndex: number;
  toStopIndex: number;
  userId: string;
  userRole?: UserRole;
  ttlSeconds?: number;
  /** Optional passenger gender map keyed by seatCode to fail-fast on FEMALE_ONLY / MALE_ONLY seats */
  passengerGenders?: Record<string, PassengerGender>;
}

export interface SeatLockRecord {
  id: string;
  operatorId: string;
  tripId: string;
  seatCode: string;
  fromStopIndex: number;
  toStopIndex: number;
  lockedByUserId: string;
  expiresAt: Date;
  createdAt: Date;
}

export interface ReleaseSeatLockInput {
  operatorId: string;
  userId: string;
  userRole?: UserRole;
  lockIds?: string[];
  tripId?: string;
  seatCodes?: string[];
}

export interface BookingPassengerInput {
  seatCode: string;
  name: string;
  age: number;
  gender: PassengerGender;
  phone: string;
  boardingPoint: string;
  droppingPoint: string;
}

export interface ConfirmBookingInput {
  operatorId: string;
  tripId: string;
  fromStopIndex: number;
  toStopIndex: number;
  bookedByUserId: string;
  bookedByUserRole?: UserRole;
  channel: BookingChannel;
  paymentMode?: PaymentMode;
  passengers: BookingPassengerInput[];
  /** Optional explicit lock IDs to verify/consume for this booking */
  lockIds?: string[];
  /** When true, any active overlapping lock on requested seats must be listed in `lockIds` */
  enforceProvidedLockIds?: boolean;
}

export interface ConfirmedPassengerRecord {
  id: string;
  seatCode: string;
  name: string;
  age: number;
  gender: PassengerGender;
  phone: string;
  boardingPoint: string;
  droppingPoint: string;
  status: PassengerStatus;
}

export interface LedgerEntryRecord {
  id: string;
  operatorId: string;
  userId: string;
  bookingId: string | null;
  referenceId: string;
  type: LedgerEntryType;
  amount: string;
  balanceAfter: string;
  description: string;
  createdAt: Date;
}

export interface ConfirmBookingResult {
  booking: {
    id: string;
    operatorId: string;
    pnr: string;
    tripId: string;
    fromStopIndex: number;
    toStopIndex: number;
    bookedByUserId: string;
    channel: BookingChannel;
    baseFare: string;
    gstAmount: string;
    totalFare: string;
    commissionPct: string;
    commissionAmount: string;
    netPayable: string;
    status: BookingStatus;
    createdAt: Date;
  };
  passengers: ConfirmedPassengerRecord[];
  ledgerEntries: LedgerEntryRecord[];
  walletBalanceAfter: string;
}

export interface WalletRechargeInput {
  operatorId: string;
  userId: string;
  actorUserRole?: UserRole;
  amount: number;
  referenceId: string;
  description: string;
}

export interface WalletAdjustmentInput {
  operatorId: string;
  userId: string;
  actorUserRole?: UserRole;
  type: LedgerEntryType;
  amount: number;
  referenceId: string;
  description: string;
  requireAgentRole?: boolean;
}

export interface CancelBookingInput {
  operatorId: string;
  bookingId: string;
  seatCodes?: string[];
  actorUserId: string;
  actorUserRole?: UserRole;
  reason?: string;
}

export interface CancelBookingResult {
  booking: {
    id: string;
    operatorId: string;
    pnr: string;
    tripId: string;
    fromStopIndex: number;
    toStopIndex: number;
    bookedByUserId: string;
    channel: BookingChannel;
    totalFare: string;
    gstAmount: string;
    status: BookingStatus;
  };
  cancelledSeatCodes: string[];
  remainingActiveSeatCodes: string[];
  refundAmount: string;
  ledgerEntries: LedgerEntryRecord[];
  walletBalanceAfter: string;
}

export interface ShiftBookingSeatInput {
  operatorId: string;
  bookingId: string;
  fromSeatCode: string;
  toSeatCode: string;
  actorUserId: string;
  actorUserRole?: UserRole;
}

export interface ShiftBookingSeatResult {
  bookingId: string;
  pnr: string;
  tripId: string;
  fromStopIndex: number;
  toStopIndex: number;
  passengerId: string;
  passengerName: string;
  fromSeatCode: string;
  toSeatCode: string;
}
