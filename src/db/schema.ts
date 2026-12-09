import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  smallint,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';
import type {
  BoardingPoint,
  CoachGridCell,
  OperatorSettings,
} from '@/lib/engine/types';

export const userRoleEnum = pgEnum('user_role', [
  'SUPER_ADMIN',
  'OPERATOR_ADMIN',
  'BRANCH_MANAGER',
  'COUNTER_CLERK',
  'AGENT',
  'CREW',
]);

export const tripStatusEnum = pgEnum('trip_status', [
  'SCHEDULED',
  'DEPARTED',
  'COMPLETED',
  'CANCELLED',
]);

export const bookingChannelEnum = pgEnum('booking_channel', [
  'COUNTER',
  'AGENT',
  'D2C',
  'GDS_API',
]);

export const bookingStatusEnum = pgEnum('booking_status', [
  'CONFIRMED',
  'CANCELLED',
  'PARTIAL_CANCEL',
]);

export const passengerGenderEnum = pgEnum('passenger_gender', [
  'MALE',
  'FEMALE',
  'OTHER',
]);

export const passengerStatusEnum = pgEnum('passenger_status', [
  'CONFIRMED',
  'CANCELLED',
]);

export const ledgerEntryTypeEnum = pgEnum('ledger_entry_type', [
  'DEBIT',
  'CREDIT',
]);

export const operators = pgTable('operators', {
  id: uuid('id').defaultRandom().primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  gstNumber: text('gst_number'),
  domain: text('domain').unique(),
  settingsJson: jsonb('settings_json')
    .$type<OperatorSettings>()
    .notNull()
    .default(sql`'{}'::jsonb`),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const users = pgTable(
  'users',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    role: userRoleEnum('role').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone').notNull(),
    walletBalance: numeric('wallet_balance', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    creditLimit: numeric('credit_limit', { precision: 12, scale: 2 })
      .notNull()
      .default('0.00'),
    commissionPct: numeric('commission_pct', { precision: 5, scale: 2 })
      .notNull()
      .default('0.00'),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('users_operator_id_id_uniq').on(t.operatorId, t.id),
    index('idx_users_operator_role').on(t.operatorId, t.role),
    index('idx_users_operator_phone').on(t.operatorId, t.phone),
    check('users_credit_limit_nonneg', sql`${t.creditLimit} >= 0`),
    check('users_wallet_within_credit', sql`${t.walletBalance} >= -${t.creditLimit}`),
    check(
      'users_commission_range',
      sql`${t.commissionPct} >= 0 AND ${t.commissionPct} <= 100`,
    ),
  ],
);

export const coachLayouts = pgTable(
  'coach_layouts',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    busType: text('bus_type').notNull(),
    totalSeats: integer('total_seats').notNull(),
    decks: smallint('decks').notNull(),
    gridJson: jsonb('grid_json').$type<CoachGridCell[]>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('coach_layouts_operator_id_id_uniq').on(t.operatorId, t.id),
    index('idx_coach_layouts_operator').on(t.operatorId),
    check('coach_layouts_total_seats_pos', sql`${t.totalSeats} > 0`),
    check('coach_layouts_decks_chk', sql`${t.decks} IN (1, 2)`),
  ],
);

export const routes = pgTable(
  'routes',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    coachLayoutId: uuid('coach_layout_id').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('routes_operator_id_id_uniq').on(t.operatorId, t.id),
    index('idx_routes_operator_active').on(t.operatorId, t.isActive),
    foreignKey({
      name: 'routes_operator_layout_fk',
      columns: [t.operatorId, t.coachLayoutId],
      foreignColumns: [coachLayouts.operatorId, coachLayouts.id],
    }).onDelete('restrict'),
  ],
);

export const routeStops = pgTable(
  'route_stops',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    routeId: uuid('route_id').notNull(),
    stopIndex: integer('stop_index').notNull(),
    cityName: text('city_name').notNull(),
    boardingPointsJson: jsonb('boarding_points_json')
      .$type<BoardingPoint[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    arrivalOffsetMins: integer('arrival_offset_mins').notNull(),
    departureOffsetMins: integer('departure_offset_mins').notNull(),
  },
  (t) => [
    unique('route_stops_route_stop_uniq').on(t.routeId, t.stopIndex),
    index('idx_route_stops_operator_route').on(t.operatorId, t.routeId, t.stopIndex),
    foreignKey({
      name: 'route_stops_operator_route_fk',
      columns: [t.operatorId, t.routeId],
      foreignColumns: [routes.operatorId, routes.id],
    }).onDelete('cascade'),
    check('route_stops_index_nonneg', sql`${t.stopIndex} >= 0`),
    check('route_stops_arrival_nonneg', sql`${t.arrivalOffsetMins} >= 0`),
    check(
      'route_stops_departure_ge_arrival',
      sql`${t.departureOffsetMins} >= ${t.arrivalOffsetMins}`,
    ),
  ],
);

export const fareMatrix = pgTable(
  'fare_matrix',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    routeId: uuid('route_id').notNull(),
    fromStopIndex: integer('from_stop_index').notNull(),
    toStopIndex: integer('to_stop_index').notNull(),
    seaterFare: numeric('seater_fare', { precision: 10, scale: 2 }).notNull(),
    sleeperFare: numeric('sleeper_fare', { precision: 10, scale: 2 }).notNull(),
    weekendMultiplier: numeric('weekend_multiplier', { precision: 5, scale: 2 })
      .notNull()
      .default('1.00'),
  },
  (t) => [
    unique('fare_matrix_route_segment_uniq').on(
      t.routeId,
      t.fromStopIndex,
      t.toStopIndex,
    ),
    index('idx_fare_matrix_operator_route').on(t.operatorId, t.routeId),
    foreignKey({
      name: 'fare_matrix_operator_route_fk',
      columns: [t.operatorId, t.routeId],
      foreignColumns: [routes.operatorId, routes.id],
    }).onDelete('cascade'),
    check('fare_matrix_from_nonneg', sql`${t.fromStopIndex} >= 0`),
    check('fare_matrix_segment_order_chk', sql`${t.fromStopIndex} < ${t.toStopIndex}`),
    check('fare_matrix_seater_nonneg', sql`${t.seaterFare} >= 0`),
    check('fare_matrix_sleeper_nonneg', sql`${t.sleeperFare} >= 0`),
    check('fare_matrix_multiplier_pos', sql`${t.weekendMultiplier} > 0`),
  ],
);

export const trips = pgTable(
  'trips',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    routeId: uuid('route_id').notNull(),
    coachLayoutId: uuid('coach_layout_id').notNull(),
    travelDate: date('travel_date', { mode: 'string' }).notNull(),
    busNumber: text('bus_number').notNull(),
    driverName: text('driver_name').notNull(),
    driverPhone: text('driver_phone').notNull(),
    status: tripStatusEnum('status').notNull().default('SCHEDULED'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('trips_operator_id_id_uniq').on(t.operatorId, t.id),
    index('idx_trips_operator_date_status').on(t.operatorId, t.travelDate, t.status),
    foreignKey({
      name: 'trips_operator_route_fk',
      columns: [t.operatorId, t.routeId],
      foreignColumns: [routes.operatorId, routes.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'trips_operator_layout_fk',
      columns: [t.operatorId, t.coachLayoutId],
      foreignColumns: [coachLayouts.operatorId, coachLayouts.id],
    }).onDelete('restrict'),
  ],
);

export const seatLocks = pgTable(
  'seat_locks',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    tripId: uuid('trip_id').notNull(),
    seatCode: text('seat_code').notNull(),
    fromStopIndex: integer('from_stop_index').notNull(),
    toStopIndex: integer('to_stop_index').notNull(),
    lockedByUserId: uuid('locked_by_user_id').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index('idx_seat_locks_trip_seat_expires').on(t.tripId, t.seatCode, t.expiresAt),
    index('idx_seat_locks_operator_trip').on(t.operatorId, t.tripId),
    foreignKey({
      name: 'seat_locks_operator_trip_fk',
      columns: [t.operatorId, t.tripId],
      foreignColumns: [trips.operatorId, trips.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'seat_locks_operator_user_fk',
      columns: [t.operatorId, t.lockedByUserId],
      foreignColumns: [users.operatorId, users.id],
    }).onDelete('cascade'),
    check('seat_locks_from_nonneg', sql`${t.fromStopIndex} >= 0`),
    check('seat_locks_segment_order_chk', sql`${t.fromStopIndex} < ${t.toStopIndex}`),
  ],
);

export const bookings = pgTable(
  'bookings',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    pnr: text('pnr').notNull(),
    tripId: uuid('trip_id').notNull(),
    fromStopIndex: integer('from_stop_index').notNull(),
    toStopIndex: integer('to_stop_index').notNull(),
    bookedByUserId: uuid('booked_by_user_id').notNull(),
    channel: bookingChannelEnum('channel').notNull(),
    totalFare: numeric('total_fare', { precision: 12, scale: 2 }).notNull(),
    gstAmount: numeric('gst_amount', { precision: 12, scale: 2 }).notNull(),
    status: bookingStatusEnum('status').notNull().default('CONFIRMED'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('bookings_operator_id_id_uniq').on(t.operatorId, t.id),
    unique('bookings_operator_pnr_uniq').on(t.operatorId, t.pnr),
    index('idx_bookings_trip_status').on(t.tripId, t.status),
    index('idx_bookings_operator_created').on(t.operatorId, t.createdAt),
    foreignKey({
      name: 'bookings_operator_trip_fk',
      columns: [t.operatorId, t.tripId],
      foreignColumns: [trips.operatorId, trips.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'bookings_operator_user_fk',
      columns: [t.operatorId, t.bookedByUserId],
      foreignColumns: [users.operatorId, users.id],
    }).onDelete('restrict'),
    check('bookings_from_nonneg', sql`${t.fromStopIndex} >= 0`),
    check('bookings_segment_order_chk', sql`${t.fromStopIndex} < ${t.toStopIndex}`),
    check('bookings_total_fare_nonneg', sql`${t.totalFare} >= 0`),
    check('bookings_gst_nonneg', sql`${t.gstAmount} >= 0`),
  ],
);

export const bookingPassengers = pgTable(
  'booking_passengers',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    bookingId: uuid('booking_id').notNull(),
    seatCode: text('seat_code').notNull(),
    name: text('name').notNull(),
    age: smallint('age').notNull(),
    gender: passengerGenderEnum('gender').notNull(),
    phone: text('phone').notNull(),
    boardingPoint: text('boarding_point').notNull(),
    droppingPoint: text('dropping_point').notNull(),
    isBoarded: boolean('is_boarded').notNull().default(false),
    status: passengerStatusEnum('status').notNull().default('CONFIRMED'),
  },
  (t) => [
    unique('booking_passengers_booking_seat_uniq').on(t.bookingId, t.seatCode),
    index('idx_booking_passengers_booking_status').on(t.bookingId, t.status),
    index('idx_booking_passengers_operator_booking').on(t.operatorId, t.bookingId),
    foreignKey({
      name: 'booking_passengers_operator_booking_fk',
      columns: [t.operatorId, t.bookingId],
      foreignColumns: [bookings.operatorId, bookings.id],
    }).onDelete('cascade'),
    check('booking_passengers_age_range', sql`${t.age} >= 0 AND ${t.age} <= 125`),
  ],
);

export const ledgerEntries = pgTable(
  'ledger_entries',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    userId: uuid('user_id').notNull(),
    bookingId: uuid('booking_id'),
    referenceId: text('reference_id').notNull(),
    type: ledgerEntryTypeEnum('type').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    balanceAfter: numeric('balance_after', { precision: 12, scale: 2 }).notNull(),
    description: text('description').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('ledger_entries_idempotent_ref_uniq').on(
      t.operatorId,
      t.userId,
      t.referenceId,
      t.type,
    ),
    index('idx_ledger_entries_operator_user_created').on(
      t.operatorId,
      t.userId,
      t.createdAt,
    ),
    foreignKey({
      name: 'ledger_entries_operator_user_fk',
      columns: [t.operatorId, t.userId],
      foreignColumns: [users.operatorId, users.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'ledger_entries_operator_booking_fk',
      columns: [t.operatorId, t.bookingId],
      foreignColumns: [bookings.operatorId, bookings.id],
    }).onDelete('restrict'),
    check('ledger_entries_amount_pos', sql`${t.amount} > 0`),
  ],
);

export const gdsApiKeys = pgTable(
  'gds_api_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    keyPrefix: text('key_prefix').notNull(),
    keyHash: text('key_hash').notNull(),
    isActive: boolean('is_active').notNull().default(true),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('gds_api_keys_key_hash_uniq').on(t.keyHash),
    index('idx_gds_api_keys_operator_active').on(t.operatorId, t.isActive, t.createdAt),
    check('gds_api_keys_name_nonempty', sql`char_length(trim(${t.name})) > 0`),
    check('gds_api_keys_prefix_nonempty', sql`char_length(trim(${t.keyPrefix})) > 0`),
    check('gds_api_keys_key_hash_sha256_chk', sql`char_length(${t.keyHash}) = 64`),
  ],
);

export const idempotencyKeys = pgTable(
  'idempotency_keys',
  {
    id: uuid('id').defaultRandom().primaryKey(),
    operatorId: uuid('operator_id')
      .notNull()
      .references(() => operators.id, { onDelete: 'cascade' }),
    idempotencyKey: text('idempotency_key').notNull(),
    requestPath: text('request_path').notNull(),
    requestHash: text('request_hash').notNull(),
    responseStatus: integer('response_status').notNull(),
    responseBodyJson: jsonb('response_body_json')
      .$type<Record<string, unknown>>()
      .notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  (t) => [
    unique('idempotency_keys_operator_key_uniq').on(t.operatorId, t.idempotencyKey),
    index('idx_idempotency_keys_operator_expires').on(t.operatorId, t.expiresAt),
    check('idempotency_keys_key_nonempty', sql`char_length(trim(${t.idempotencyKey})) > 0`),
    check('idempotency_keys_hash_sha256_chk', sql`char_length(${t.requestHash}) = 64`),
    check(
      'idempotency_keys_status_range',
      sql`${t.responseStatus} >= 100 AND ${t.responseStatus} <= 599`,
    ),
  ],
);
