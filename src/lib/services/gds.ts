import { createHash, randomBytes } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import {
  acquireSeatLockInTx,
  cancelBookingInTx,
  confirmBookingInTx,
  getTripAvailability,
} from '@/lib/engine';
import {
  BookingNotFoundError,
  GdsApiKeyNotFoundError,
  GdsUnauthorizedError,
  IdempotencyKeyConflictError,
  MissingIdempotencyKeyError,
  ValidationError,
} from '@/lib/engine/errors';
import type {
  CancelBookingResult,
  ConfirmBookingResult,
  SeatLockRecord,
  TripAvailabilityResult,
  UserRole,
} from '@/lib/engine/types';
import {
  createGdsApiKeySchema,
  gdsAcquireLockBodySchema,
  gdsAvailabilityQuerySchema,
  gdsCancelBookingBodySchema,
  gdsCreateBookingBodySchema,
  gdsTripsSearchQuerySchema,
  idempotencyKeyHeaderSchema,
  uuidSchema,
  type CreateGdsApiKeyInput,
  type GdsAcquireLockBodyInput,
  type GdsCancelBookingBodyInput,
  type GdsCreateBookingBodyInput,
  type GdsTripsSearchQueryInput,
} from '@/lib/validation';
import { getOperatorById, resolveChannelActorUser } from './operators';
import { searchSegmentTrips, type SegmentTripSearchItem } from './public-booking';
import type { RouteStopRecord } from './routes';

export interface GdsApiKeyRecord {
  id: string;
  operatorId: string;
  name: string;
  keyPrefix: string;
  isActive: boolean;
  lastUsedAt: Date | null;
  createdAt: Date;
}

export interface CreateGdsApiKeyResult {
  key: GdsApiKeyRecord;
  plaintextKey: string;
}

export interface AuthenticatedGdsContext {
  keyId: string;
  operatorId: string;
  operatorName: string;
  operatorSlug: string;
  currency: string;
  keyName: string;
  keyPrefix: string;
  actorUserId: string;
  actorUserRole: UserRole;
}

interface DbGdsApiKeyRow {
  id: string;
  operator_id: string;
  name: string;
  key_prefix: string;
  is_active: boolean;
  last_used_at: Date | string | null;
  created_at: Date | string;
}

function mapGdsKeyRow(row: DbGdsApiKeyRow): GdsApiKeyRecord {
  return {
    id: row.id,
    operatorId: row.operator_id,
    name: row.name,
    keyPrefix: row.key_prefix,
    isActive: Boolean(row.is_active),
    lastUsedAt: row.last_used_at
      ? row.last_used_at instanceof Date
        ? row.last_used_at
        : new Date(row.last_used_at)
      : null,
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

export function hashGdsApiKey(plaintextKey: string): string {
  return createHash('sha256').update(plaintextKey, 'utf8').digest('hex');
}

function sortJsonKeysRecursively(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sortJsonKeysRecursively);
  }
  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      const entry = record[key];
      if (entry !== undefined) {
        sorted[key] = sortJsonKeysRecursively(entry);
      }
    }
    return sorted;
  }
  return value;
}

export function canonicalJsonStringify(value: unknown): string {
  return JSON.stringify(sortJsonKeysRecursively(value));
}

export function computeIdempotencyRequestHash(
  method: string,
  requestPath: string,
  payload: unknown,
): string {
  const canonical = canonicalJsonStringify({
    method: method.toUpperCase(),
    path: requestPath,
    payload: payload ?? null,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/**
 * Lists GDS API keys for the active operator tenant (only metadata + `key_prefix`; never hashes).
 */
export async function listGdsApiKeys(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<GdsApiKeyRecord[]> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
      readOnly: true,
    },
    async (client) => {
      const res = await client.query<DbGdsApiKeyRow>(
        `SELECT id, operator_id, name, key_prefix, is_active, last_used_at, created_at
         FROM gds_api_keys
         WHERE operator_id = $1
         ORDER BY created_at DESC`,
        [opParsed.data],
      );
      return res.rows.map(mapGdsKeyRow);
    },
  );
}

/**
 * Generates a cryptographically random GDS API key, persists ONLY its SHA-256 hash
 * (`key_hash`) and visible prefix (`key_prefix`), and returns the plaintext key ONCE.
 */
export async function createGdsApiKey(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
    payload: CreateGdsApiKeyInput;
  },
  pool: Pool = getPool(),
): Promise<CreateGdsApiKeyResult> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }
  const parsed = createGdsApiKeySchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid GDS API key payload',
      { issues: parsed.error.issues },
    );
  }

  const randomToken = randomBytes(24).toString('base64url');
  const plaintextKey = `busos_gds_live_${randomToken}`;
  const keyPrefix = plaintextKey.slice(0, 22);
  const keyHash = hashGdsApiKey(plaintextKey);

  const key = await withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const res = await client.query<DbGdsApiKeyRow>(
        `INSERT INTO gds_api_keys (operator_id, name, key_prefix, key_hash, is_active)
         VALUES ($1, $2, $3, $4, true)
         RETURNING id, operator_id, name, key_prefix, is_active, last_used_at, created_at`,
        [opParsed.data, parsed.data.name, keyPrefix, keyHash],
      );
      return mapGdsKeyRow(res.rows[0]);
    },
  );

  return { key, plaintextKey };
}

/**
 * Revokes an operator's GDS API key (`is_active = false`) under tenant RLS.
 */
export async function revokeGdsApiKey(
  context: {
    operatorId: string;
    keyId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<GdsApiKeyRecord> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const keyParsed = uuidSchema.safeParse(context.keyId);
  if (!opParsed.success || !keyParsed.success) {
    throw new ValidationError('Invalid operatorId or keyId UUID');
  }

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const res = await client.query<DbGdsApiKeyRow>(
        `UPDATE gds_api_keys
         SET is_active = false
         WHERE id = $1 AND operator_id = $2
         RETURNING id, operator_id, name, key_prefix, is_active, last_used_at, created_at`,
        [keyParsed.data, opParsed.data],
      );
      if (!res.rows[0]) {
        throw new GdsApiKeyNotFoundError(keyParsed.data);
      }
      return mapGdsKeyRow(res.rows[0]);
    },
  );
}

/**
 * Authenticates an incoming `x-api-key` header via SHA-256 lookup against `gds_api_keys`,
 * rejects invalid/revoked keys with 401 (`GdsUnauthorizedError`), updates `last_used_at`
 * inside the resolved tenant RLS scope, and resolves the operator's `GDS_API` actor user.
 */
export async function authenticateGdsApiKey(
  rawApiKey: string | null | undefined,
  pool: Pool = getPool(),
): Promise<AuthenticatedGdsContext> {
  const trimmed = rawApiKey?.trim();
  if (!trimmed) {
    throw new GdsUnauthorizedError('Missing x-api-key header', 'UNAUTHORIZED');
  }

  const keyHash = hashGdsApiKey(trimmed);

  const matched = await withTenantTransaction(
    pool,
    { operatorId: '', userRole: 'SUPER_ADMIN', readOnly: true },
    async (client) => {
      const res = await client.query<{
        id: string;
        operator_id: string;
        name: string;
        key_prefix: string;
        is_active: boolean;
      }>(
        `SELECT id, operator_id, name, key_prefix, is_active
         FROM gds_api_keys
         WHERE key_hash = $1
         LIMIT 1`,
        [keyHash],
      );
      return res.rows[0] ?? null;
    },
  );

  if (!matched) {
    throw new GdsUnauthorizedError('Invalid GDS API key', 'INVALID_API_KEY');
  }
  if (!matched.is_active) {
    throw new GdsUnauthorizedError('GDS API key has been revoked', 'API_KEY_REVOKED');
  }

  const operator = await getOperatorById(matched.operator_id, pool);
  if (!operator) {
    throw new GdsUnauthorizedError('Operator tenant not found for API key', 'UNAUTHORIZED');
  }

  const actor = await resolveChannelActorUser(
    { operatorId: matched.operator_id, channel: 'GDS_API' },
    pool,
  );

  await withTenantTransaction(
    pool,
    {
      operatorId: matched.operator_id,
      userId: actor.id,
      userRole: actor.role,
    },
    async (client) => {
      await client.query(
        `UPDATE gds_api_keys
         SET last_used_at = NOW()
         WHERE id = $1 AND operator_id = $2`,
        [matched.id, matched.operator_id],
      );
    },
  );

  return {
    keyId: matched.id,
    operatorId: matched.operator_id,
    operatorName: operator.name,
    operatorSlug: operator.slug,
    currency: operator.settings.currency ?? 'INR',
    keyName: matched.name,
    keyPrefix: matched.key_prefix,
    actorUserId: actor.id,
    actorUserRole: actor.role,
  };
}

export interface IdempotentExecutionResult<T> {
  replayed: boolean;
  status: number;
  body: T;
}

/**
 * Executes a mutating GDS operation inside a single ACID `withTenantTransaction`
 * serialized by `(operatorId, idempotencyKey)` advisory lock:
 *  - Exact retry (same key + path + payload) returns the stored response without re-running.
 *  - Reused key with different payload or endpoint throws `IdempotencyKeyConflictError` (409).
 */
export async function executeIdempotentGdsMutation<T extends Record<string, unknown>>(
  params: {
    operatorId: string;
    userId: string;
    userRole: UserRole;
    idempotencyKey: string | null | undefined;
    requestPath: string;
    requestPayload: unknown;
    ttlHours?: number;
    execute: (client: PoolClient) => Promise<{ status: number; body: T }>;
  },
  pool: Pool = getPool(),
): Promise<IdempotentExecutionResult<T>> {
  const keyParsed = idempotencyKeyHeaderSchema.safeParse(params.idempotencyKey ?? '');
  if (!keyParsed.success) {
    throw new MissingIdempotencyKeyError(
      keyParsed.error.issues[0]?.message ??
        'Idempotency-Key header is required for mutating GDS requests',
    );
  }
  const idempotencyKey = keyParsed.data;
  const requestHash = computeIdempotencyRequestHash(
    'POST',
    params.requestPath,
    params.requestPayload,
  );
  const ttlHours = params.ttlHours ?? 24;

  const lockDigest = createHash('sha256')
    .update(`gds-idem:${params.operatorId}:${idempotencyKey}`)
    .digest();
  const lockKey1 = lockDigest.readInt32BE(0);
  const lockKey2 = lockDigest.readInt32BE(4);

  return withTenantTransaction(
    pool,
    {
      operatorId: params.operatorId,
      userId: params.userId,
      userRole: params.userRole,
    },
    async (client) => {
      await client.query('SELECT pg_advisory_xact_lock($1, $2)', [lockKey1, lockKey2]);

      const existingRes = await client.query<{
        id: string;
        request_path: string;
        request_hash: string;
        response_status: number;
        response_body_json: T;
        expires_at: Date | string;
      }>(
        `SELECT id, request_path, request_hash, response_status, response_body_json, expires_at
         FROM idempotency_keys
         WHERE operator_id = $1 AND idempotency_key = $2
         FOR UPDATE`,
        [params.operatorId, idempotencyKey],
      );

      const existing = existingRes.rows[0];
      if (existing) {
        const expiresAtMs =
          existing.expires_at instanceof Date
            ? existing.expires_at.getTime()
            : new Date(existing.expires_at).getTime();

        if (expiresAtMs <= Date.now()) {
          await client.query(
            `DELETE FROM idempotency_keys
             WHERE id = $1 AND operator_id = $2`,
            [existing.id, params.operatorId],
          );
        } else {
          if (
            existing.request_hash !== requestHash ||
            existing.request_path !== params.requestPath
          ) {
            throw new IdempotencyKeyConflictError();
          }
          return {
            replayed: true,
            status: Number(existing.response_status),
            body: existing.response_body_json,
          };
        }
      }

      const outcome = await params.execute(client);

      // Persist JSON-safe serialized payload inside the exact same transaction
      const jsonSafeBody = JSON.parse(JSON.stringify(outcome.body)) as T;

      await client.query(
        `INSERT INTO idempotency_keys (
          operator_id, idempotency_key, request_path, request_hash,
          response_status, response_body_json, expires_at
        ) VALUES (
          $1, $2, $3, $4, $5, $6::jsonb, NOW() + make_interval(hours => $7)
        )`,
        [
          params.operatorId,
          idempotencyKey,
          params.requestPath,
          requestHash,
          outcome.status,
          JSON.stringify(jsonSafeBody),
          ttlHours,
        ],
      );

      return {
        replayed: false,
        status: outcome.status,
        body: jsonSafeBody,
      };
    },
  );
}

/**
 * GDS v1 Endpoint 1 helper: `GET /api/v1/gds/trips`
 */
export async function gdsSearchTrips(
  context: {
    auth: AuthenticatedGdsContext;
    query: GdsTripsSearchQueryInput;
  },
  pool: Pool = getPool(),
): Promise<SegmentTripSearchItem[]> {
  const parsed = gdsTripsSearchQuerySchema.safeParse(context.query);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid GDS trips search query',
      { issues: parsed.error.issues },
    );
  }
  return searchSegmentTrips(
    {
      operatorId: context.auth.operatorId,
      query: parsed.data,
      userId: context.auth.actorUserId,
      userRole: context.auth.actorUserRole,
    },
    pool,
  );
}

/**
 * GDS v1 Endpoint 2 helper: `GET /api/v1/gds/trips/[tripId]/availability`
 */
export async function gdsGetTripAvailability(
  context: {
    auth: AuthenticatedGdsContext;
    tripId: string;
    fromStopIndex: number;
    toStopIndex: number;
  },
  pool: Pool = getPool(),
): Promise<{
  availability: TripAvailabilityResult;
  stops: RouteStopRecord[];
}> {
  const tripParsed = uuidSchema.safeParse(context.tripId);
  if (!tripParsed.success) {
    throw new ValidationError('Invalid tripId UUID');
  }
  const segParsed = gdsAvailabilityQuerySchema.safeParse({
    from_stop_index: context.fromStopIndex,
    to_stop_index: context.toStopIndex,
  });
  if (!segParsed.success) {
    throw new ValidationError(
      segParsed.error.issues[0]?.message ?? 'Invalid stop index parameters',
      { issues: segParsed.error.issues },
    );
  }

  const availability = await getTripAvailability(
    {
      operatorId: context.auth.operatorId,
      tripId: tripParsed.data,
      fromStopIndex: segParsed.data.from_stop_index,
      toStopIndex: segParsed.data.to_stop_index,
      userId: context.auth.actorUserId,
      userRole: context.auth.actorUserRole,
    },
    pool,
  );

  const stops = await withTenantTransaction(
    pool,
    {
      operatorId: context.auth.operatorId,
      userId: context.auth.actorUserId,
      userRole: context.auth.actorUserRole,
      readOnly: true,
    },
    async (client) => {
      const stopsRes = await client.query<{
        id: string;
        stop_index: number;
        city_name: string;
        boarding_points_json: RouteStopRecord['boardingPoints'];
        arrival_offset_mins: number;
        departure_offset_mins: number;
      }>(
        `SELECT id, stop_index, city_name, boarding_points_json,
                arrival_offset_mins, departure_offset_mins
         FROM route_stops
         WHERE operator_id = $1 AND route_id = $2
         ORDER BY stop_index ASC`,
        [context.auth.operatorId, availability.routeId],
      );
      return stopsRes.rows.map((s) => ({
        id: s.id,
        stopIndex: Number(s.stop_index),
        cityName: s.city_name,
        arrivalOffsetMins: Number(s.arrival_offset_mins),
        departureOffsetMins: Number(s.departure_offset_mins),
        boardingPoints: Array.isArray(s.boarding_points_json)
          ? s.boarding_points_json
          : [],
      }));
    },
  );

  return { availability, stops };
}

/**
 * GDS v1 Endpoint 3 helper: `POST /api/v1/gds/trips/[tripId]/locks`
 */
export async function gdsAcquireSeatLocks(
  context: {
    auth: AuthenticatedGdsContext;
    tripId: string;
    idempotencyKey: string | null | undefined;
    requestPath: string;
    payload: GdsAcquireLockBodyInput;
  },
  pool: Pool = getPool(),
): Promise<
  IdempotentExecutionResult<{
    locks: SeatLockRecord[];
    expires_in_seconds: number;
  }>
> {
  const tripParsed = uuidSchema.safeParse(context.tripId);
  if (!tripParsed.success) {
    throw new ValidationError('Invalid tripId UUID');
  }
  const parsed = gdsAcquireLockBodySchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid GDS lock request payload',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  return executeIdempotentGdsMutation(
    {
      operatorId: context.auth.operatorId,
      userId: context.auth.actorUserId,
      userRole: context.auth.actorUserRole,
      idempotencyKey: context.idempotencyKey,
      requestPath: context.requestPath,
      requestPayload: data,
      execute: async (client) => {
        const locks = await acquireSeatLockInTx(client, {
          operatorId: context.auth.operatorId,
          tripId: tripParsed.data,
          seatCodes: data.seat_codes,
          fromStopIndex: data.from_stop_index,
          toStopIndex: data.to_stop_index,
          userId: context.auth.actorUserId,
          userRole: context.auth.actorUserRole,
          ttlSeconds: 300,
          passengerGenders: data.passenger_genders,
        });
        return {
          status: 201,
          body: {
            locks,
            expires_in_seconds: 300,
          },
        };
      },
    },
    pool,
  );
}

/**
 * GDS v1 Endpoint 4 helper: `POST /api/v1/gds/bookings`
 */
export async function gdsCreateBooking(
  context: {
    auth: AuthenticatedGdsContext;
    idempotencyKey: string | null | undefined;
    requestPath: string;
    payload: GdsCreateBookingBodyInput;
  },
  pool: Pool = getPool(),
): Promise<
  IdempotentExecutionResult<{
    pnr: string;
    booking: ConfirmBookingResult['booking'];
    fare_breakdown: {
      currency: string;
      base_fare: string;
      gst_amount: string;
      total_fare: string;
    };
    passengers: ConfirmBookingResult['passengers'];
    ledger_entries: ConfirmBookingResult['ledgerEntries'];
  }>
> {
  const parsed = gdsCreateBookingBodySchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid GDS booking request payload',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  return executeIdempotentGdsMutation(
    {
      operatorId: context.auth.operatorId,
      userId: context.auth.actorUserId,
      userRole: context.auth.actorUserRole,
      idempotencyKey: context.idempotencyKey,
      requestPath: context.requestPath,
      requestPayload: data,
      execute: async (client) => {
        const result = await confirmBookingInTx(client, {
          operatorId: context.auth.operatorId,
          tripId: data.trip_id,
          fromStopIndex: data.from_stop_index,
          toStopIndex: data.to_stop_index,
          bookedByUserId: context.auth.actorUserId,
          bookedByUserRole: context.auth.actorUserRole,
          channel: 'GDS_API',
          paymentMode: data.payment_mode,
          passengers: data.passengers.map((p) => ({
            seatCode: p.seat_code,
            name: p.name,
            age: p.age,
            gender: p.gender,
            phone: p.phone,
            boardingPoint: p.boarding_point,
            droppingPoint: p.dropping_point,
          })),
          lockIds: data.lock_ids,
          enforceProvidedLockIds: true,
        });

        return {
          status: 201,
          body: {
            pnr: result.booking.pnr,
            booking: result.booking,
            fare_breakdown: {
              currency: context.auth.currency,
              base_fare: result.booking.baseFare,
              gst_amount: result.booking.gstAmount,
              total_fare: result.booking.totalFare,
            },
            passengers: result.passengers,
            ledger_entries: result.ledgerEntries,
          },
        };
      },
    },
    pool,
  );
}

/**
 * GDS v1 Endpoint 5 helper: `POST /api/v1/gds/bookings/[pnr]/cancel`
 */
export async function gdsCancelBookingByPnr(
  context: {
    auth: AuthenticatedGdsContext;
    pnr: string;
    idempotencyKey: string | null | undefined;
    requestPath: string;
    payload: GdsCancelBookingBodyInput;
  },
  pool: Pool = getPool(),
): Promise<
  IdempotentExecutionResult<{
    pnr: string;
    status: CancelBookingResult['booking']['status'];
    booking: CancelBookingResult['booking'];
    cancelled_seat_codes: string[];
    remaining_active_seat_codes: string[];
    refund_amount: string;
    ledger_entries: CancelBookingResult['ledgerEntries'];
  }>
> {
  const normalizedPnr = context.pnr.trim().toUpperCase();
  if (!normalizedPnr || normalizedPnr.length > 32) {
    throw new ValidationError('Invalid booking PNR');
  }
  const parsed = gdsCancelBookingBodySchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid GDS cancel request payload',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  return executeIdempotentGdsMutation(
    {
      operatorId: context.auth.operatorId,
      userId: context.auth.actorUserId,
      userRole: context.auth.actorUserRole,
      idempotencyKey: context.idempotencyKey,
      requestPath: context.requestPath,
      requestPayload: data,
      execute: async (client) => {
        const bookingLookup = await client.query<{ id: string }>(
          `SELECT id
           FROM bookings
           WHERE operator_id = $1 AND UPPER(pnr) = $2
           LIMIT 1`,
          [context.auth.operatorId, normalizedPnr],
        );
        const bookingId = bookingLookup.rows[0]?.id;
        if (!bookingId) {
          throw new BookingNotFoundError(normalizedPnr);
        }

        const cancelled = await cancelBookingInTx(client, {
          operatorId: context.auth.operatorId,
          bookingId,
          seatCodes: data.seat_codes,
          actorUserId: context.auth.actorUserId,
          actorUserRole: context.auth.actorUserRole,
          reason: data.reason ?? `GDS API cancellation (key ${context.auth.keyPrefix})`,
        });

        return {
          status: 200,
          body: {
            pnr: cancelled.booking.pnr,
            status: cancelled.booking.status,
            booking: cancelled.booking,
            cancelled_seat_codes: cancelled.cancelledSeatCodes,
            remaining_active_seat_codes: cancelled.remainingActiveSeatCodes,
            refund_amount: cancelled.refundAmount,
            ledger_entries: cancelled.ledgerEntries,
          },
        };
      },
    },
    pool,
  );
}
