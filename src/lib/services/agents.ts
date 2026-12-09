import type { Pool } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import {
  DuplicateLedgerReferenceError,
  UserNotFoundError,
  ValidationError,
} from '@/lib/engine/errors';
import { adjustUserWallet } from '@/lib/engine/ledger';
import { fromMinorUnits, toMinorUnits } from '@/lib/engine/segment';
import type {
  BookingStatus,
  LedgerEntryRecord,
  LedgerEntryType,
  UserRole,
} from '@/lib/engine/types';
import {
  adjustAgentWalletSchema,
  agentLedgerQuerySchema,
  createAgentSchema,
  updateAgentSchema,
  uuidSchema,
  type AdjustAgentWalletInput,
  type AgentLedgerQueryInput,
  type CreateAgentInput,
  type UpdateAgentInput,
} from '@/lib/validation';

export interface AgentSummaryRecord {
  id: string;
  operatorId: string;
  fullName: string;
  phone: string;
  walletBalance: string;
  creditLimit: string;
  availableCredit: string;
  commissionPct: string;
  isActive: boolean;
  totalBookings: number;
  totalRecharges: string;
  totalDebits: string;
  totalCredits: string;
  lastLedgerAt: Date | null;
  createdAt: Date;
}

export interface AgentLedgerStatementEntry {
  id: string;
  operatorId: string;
  userId: string;
  bookingId: string | null;
  bookingPnr: string | null;
  bookingStatus: BookingStatus | null;
  tripId: string | null;
  travelDate: string | null;
  routeName: string | null;
  referenceId: string;
  type: LedgerEntryType;
  amount: string;
  balanceAfter: string;
  description: string;
  createdAt: Date;
}

export interface AgentLedgerStatementResult {
  agent: AgentSummaryRecord;
  entries: AgentLedgerStatementEntry[];
  summary: {
    entryCount: number;
    totalCredits: string;
    totalDebits: string;
  };
}

interface DbAgentSummaryRow {
  id: string;
  operator_id: string;
  full_name: string;
  phone: string;
  user_wallet_balance: string;
  credit_limit: string;
  commission_pct: string;
  is_active: boolean;
  created_at: Date | string;
  ledger_count: number;
  net_ledger_balance: string;
  latest_balance_after: string | null;
  last_ledger_at: Date | string | null;
  total_bookings: number;
  total_recharges: string;
  total_debits: string;
  total_credits: string;
}

const AGENT_SUMMARY_SELECT = `
  SELECT
    u.id,
    u.operator_id,
    u.full_name,
    u.phone,
    u.wallet_balance::text AS user_wallet_balance,
    u.credit_limit::text,
    u.commission_pct::text,
    u.is_active,
    u.created_at,
    COALESCE(agg.ledger_count, 0)::int AS ledger_count,
    COALESCE(agg.net_ledger_balance, 0)::numeric(12,2)::text AS net_ledger_balance,
    latest.balance_after::text AS latest_balance_after,
    latest.created_at AS last_ledger_at,
    COALESCE(agg.total_bookings, 0)::int AS total_bookings,
    COALESCE(agg.total_recharges, 0)::numeric(12,2)::text AS total_recharges,
    COALESCE(agg.total_debits, 0)::numeric(12,2)::text AS total_debits,
    COALESCE(agg.total_credits, 0)::numeric(12,2)::text AS total_credits
  FROM users u
  LEFT JOIN LATERAL (
    SELECT
      COUNT(*)::int AS ledger_count,
      COALESCE(SUM(CASE WHEN le.type = 'CREDIT' THEN le.amount ELSE -le.amount END), 0) AS net_ledger_balance,
      COUNT(DISTINCT le.booking_id) FILTER (WHERE le.booking_id IS NOT NULL AND le.type = 'DEBIT')::int AS total_bookings,
      COALESCE(SUM(le.amount) FILTER (WHERE le.booking_id IS NULL AND le.type = 'CREDIT'), 0) AS total_recharges,
      COALESCE(SUM(le.amount) FILTER (WHERE le.type = 'DEBIT'), 0) AS total_debits,
      COALESCE(SUM(le.amount) FILTER (WHERE le.type = 'CREDIT'), 0) AS total_credits
    FROM ledger_entries le
    WHERE le.operator_id = u.operator_id
      AND le.user_id = u.id
  ) agg ON true
  LEFT JOIN LATERAL (
    SELECT le2.balance_after, le2.created_at
    FROM ledger_entries le2
    WHERE le2.operator_id = u.operator_id
      AND le2.user_id = u.id
    ORDER BY le2.created_at DESC, le2.id DESC
    LIMIT 1
  ) latest ON true
`;

function mapAgentSummaryRow(row: DbAgentSummaryRow): AgentSummaryRecord {
  const walletBalanceMinor =
    row.ledger_count > 0
      ? toMinorUnits(row.latest_balance_after ?? row.net_ledger_balance)
      : toMinorUnits(row.user_wallet_balance);
  const creditLimitMinor = toMinorUnits(row.credit_limit);

  return {
    id: row.id,
    operatorId: row.operator_id,
    fullName: row.full_name,
    phone: row.phone,
    walletBalance: fromMinorUnits(walletBalanceMinor),
    creditLimit: fromMinorUnits(creditLimitMinor),
    availableCredit: fromMinorUnits(walletBalanceMinor + creditLimitMinor),
    commissionPct: Number(row.commission_pct).toFixed(2),
    isActive: Boolean(row.is_active),
    totalBookings: Number(row.total_bookings ?? 0),
    totalRecharges: fromMinorUnits(toMinorUnits(row.total_recharges)),
    totalDebits: fromMinorUnits(toMinorUnits(row.total_debits)),
    totalCredits: fromMinorUnits(toMinorUnits(row.total_credits)),
    lastLedgerAt: row.last_ledger_at
      ? row.last_ledger_at instanceof Date
        ? row.last_ledger_at
        : new Date(row.last_ledger_at)
      : null,
    createdAt:
      row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

export async function listAgentsWithSummary(
  context: {
    operatorId: string;
    onlyActive?: boolean;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<AgentSummaryRecord[]> {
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
      const conditions = ["u.operator_id = $1", "u.role = 'AGENT'"];
      if (context.onlyActive) {
        conditions.push('u.is_active = true');
      }

      const res = await client.query<DbAgentSummaryRow>(
        `${AGENT_SUMMARY_SELECT}
         WHERE ${conditions.join(' AND ')}
         ORDER BY u.is_active DESC, u.created_at DESC`,
        [opParsed.data],
      );

      return res.rows.map(mapAgentSummaryRow);
    },
  );
}

export async function getAgentSummaryById(
  context: {
    operatorId: string;
    agentId: string;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<AgentSummaryRecord | null> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const agentParsed = uuidSchema.safeParse(context.agentId);
  if (!opParsed.success || !agentParsed.success) {
    throw new ValidationError('Invalid operatorId or agentId UUID');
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
      const res = await client.query<DbAgentSummaryRow>(
        `${AGENT_SUMMARY_SELECT}
         WHERE u.operator_id = $1
           AND u.id = $2
           AND u.role = 'AGENT'`,
        [opParsed.data, agentParsed.data],
      );
      return res.rows[0] ? mapAgentSummaryRow(res.rows[0]) : null;
    },
  );
}

export async function createAgent(
  context: {
    operatorId: string;
    userId?: string;
    userRole?: UserRole;
    payload: CreateAgentInput;
  },
  pool: Pool = getPool(),
): Promise<AgentSummaryRecord> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  if (!opParsed.success) {
    throw new ValidationError('Invalid operatorId UUID');
  }
  const parsed = createAgentSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid agent details',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;
  const creditLimitStr = fromMinorUnits(toMinorUnits(data.creditLimit));
  const commissionStr = Number(data.commissionPct).toFixed(2);
  const initialDepositMinor = data.initialDeposit
    ? toMinorUnits(data.initialDeposit)
    : 0;

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const initialWalletStr =
        initialDepositMinor > 0 ? fromMinorUnits(initialDepositMinor) : '0.00';

      const insertRes = await client.query<{ id: string }>(
        `INSERT INTO users (
          operator_id, role, full_name, phone, wallet_balance, credit_limit, commission_pct, is_active
        ) VALUES ($1, 'AGENT', $2, $3, $4::numeric, $5::numeric, $6::numeric, $7)
        RETURNING id`,
        [
          opParsed.data,
          data.fullName,
          data.phone,
          initialWalletStr,
          creditLimitStr,
          commissionStr,
          data.isActive,
        ],
      );
      const agentId = insertRes.rows[0].id;

      if (initialDepositMinor > 0) {
        const refId =
          data.initialReferenceId?.trim() ||
          `OPENING-${agentId.slice(0, 8).toUpperCase()}`;
        const desc =
          data.initialDescription?.trim() ||
          'Opening B2B agent wallet deposit';
        try {
          await client.query(
            `INSERT INTO ledger_entries (
              operator_id, user_id, booking_id, reference_id, type, amount, balance_after, description, created_at
            ) VALUES ($1, $2, NULL, $3, 'CREDIT', $4::numeric, $4::numeric, $5, clock_timestamp())`,
            [opParsed.data, agentId, refId, initialWalletStr, desc],
          );
        } catch (err: unknown) {
          const pgCode = (err as { code?: string })?.code;
          if (pgCode === '23505') {
            throw new DuplicateLedgerReferenceError(refId, 'CREDIT');
          }
          throw err;
        }
      }

      const summaryRes = await client.query<DbAgentSummaryRow>(
        `${AGENT_SUMMARY_SELECT}
         WHERE u.operator_id = $1 AND u.id = $2`,
        [opParsed.data, agentId],
      );
      return mapAgentSummaryRow(summaryRes.rows[0]);
    },
  );
}

export async function updateAgent(
  context: {
    operatorId: string;
    agentId: string;
    userId?: string;
    userRole?: UserRole;
    payload: UpdateAgentInput;
  },
  pool: Pool = getPool(),
): Promise<AgentSummaryRecord> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const agentParsed = uuidSchema.safeParse(context.agentId);
  if (!opParsed.success || !agentParsed.success) {
    throw new ValidationError('Invalid operatorId or agentId UUID');
  }
  const parsed = updateAgentSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid agent update payload',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const existingRes = await client.query<{
        id: string;
        wallet_balance: string;
      }>(
        `SELECT id, wallet_balance::text
         FROM users
         WHERE id = $1 AND operator_id = $2 AND role = 'AGENT'
         FOR UPDATE`,
        [agentParsed.data, opParsed.data],
      );
      const existing = existingRes.rows[0];
      if (!existing) {
        throw new UserNotFoundError(agentParsed.data);
      }

      if (data.creditLimit !== undefined) {
        const walletMinor = toMinorUnits(existing.wallet_balance);
        const nextLimitMinor = toMinorUnits(data.creditLimit);
        if (walletMinor < -nextLimitMinor) {
          throw new ValidationError(
            `Cannot lower credit limit to ${fromMinorUnits(nextLimitMinor)} while current wallet balance is ${existing.wallet_balance}`,
          );
        }
      }

      const sets: string[] = [];
      const params: unknown[] = [];
      let idx = 1;

      if (data.fullName !== undefined) {
        sets.push(`full_name = $${idx}`);
        params.push(data.fullName);
        idx += 1;
      }
      if (data.phone !== undefined) {
        sets.push(`phone = $${idx}`);
        params.push(data.phone);
        idx += 1;
      }
      if (data.creditLimit !== undefined) {
        sets.push(`credit_limit = $${idx}::numeric`);
        params.push(fromMinorUnits(toMinorUnits(data.creditLimit)));
        idx += 1;
      }
      if (data.commissionPct !== undefined) {
        sets.push(`commission_pct = $${idx}::numeric`);
        params.push(Number(data.commissionPct).toFixed(2));
        idx += 1;
      }
      if (data.isActive !== undefined) {
        sets.push(`is_active = $${idx}`);
        params.push(data.isActive);
        idx += 1;
      }

      params.push(agentParsed.data, opParsed.data);
      await client.query(
        `UPDATE users
         SET ${sets.join(', ')}
         WHERE id = $${idx} AND operator_id = $${idx + 1} AND role = 'AGENT'`,
        params,
      );

      const summaryRes = await client.query<DbAgentSummaryRow>(
        `${AGENT_SUMMARY_SELECT}
         WHERE u.operator_id = $1 AND u.id = $2`,
        [opParsed.data, agentParsed.data],
      );
      return mapAgentSummaryRow(summaryRes.rows[0]);
    },
  );
}

export async function adjustAgentWalletService(
  context: {
    operatorId: string;
    agentId: string;
    actorUserRole?: UserRole;
    payload: AdjustAgentWalletInput;
  },
  pool: Pool = getPool(),
): Promise<{
  ledgerEntry: LedgerEntryRecord;
  walletBalanceAfter: string;
  availableCreditAfter: string;
  agent: AgentSummaryRecord;
}> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const agentParsed = uuidSchema.safeParse(context.agentId);
  if (!opParsed.success || !agentParsed.success) {
    throw new ValidationError('Invalid operatorId or agentId UUID');
  }
  const parsed = adjustAgentWalletSchema.safeParse(context.payload);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'Invalid wallet adjustment payload',
      { issues: parsed.error.issues },
    );
  }
  const data = parsed.data;

  const adjusted = await adjustUserWallet(
    {
      operatorId: opParsed.data,
      userId: agentParsed.data,
      actorUserRole: context.actorUserRole ?? 'OPERATOR_ADMIN',
      type: data.type,
      amount: data.amount,
      referenceId: data.referenceId,
      description: data.description,
      requireAgentRole: true,
    },
    pool,
  );

  const agent = await getAgentSummaryById(
    {
      operatorId: opParsed.data,
      agentId: agentParsed.data,
      userRole: context.actorUserRole ?? 'OPERATOR_ADMIN',
    },
    pool,
  );
  if (!agent) {
    throw new UserNotFoundError(agentParsed.data);
  }

  return {
    ...adjusted,
    agent,
  };
}

export async function getAgentLedgerStatement(
  context: {
    operatorId: string;
    agentId: string;
    query?: AgentLedgerQueryInput;
    userId?: string;
    userRole?: UserRole;
  },
  pool: Pool = getPool(),
): Promise<AgentLedgerStatementResult> {
  const opParsed = uuidSchema.safeParse(context.operatorId);
  const agentParsed = uuidSchema.safeParse(context.agentId);
  if (!opParsed.success || !agentParsed.success) {
    throw new ValidationError('Invalid operatorId or agentId UUID');
  }

  const parsedQuery = agentLedgerQuerySchema.safeParse(context.query ?? {});
  if (!parsedQuery.success) {
    throw new ValidationError(
      parsedQuery.error.issues[0]?.message ?? 'Invalid ledger query filters',
      { issues: parsedQuery.error.issues },
    );
  }
  const q = parsedQuery.data;

  return withTenantTransaction(
    pool,
    {
      operatorId: opParsed.data,
      userId: context.userId ?? agentParsed.data,
      userRole: context.userRole ?? 'OPERATOR_ADMIN',
      readOnly: true,
    },
    async (client) => {
      const agentRes = await client.query<DbAgentSummaryRow>(
        `${AGENT_SUMMARY_SELECT}
         WHERE u.operator_id = $1 AND u.id = $2 AND u.role = 'AGENT'`,
        [opParsed.data, agentParsed.data],
      );
      if (!agentRes.rows[0]) {
        throw new UserNotFoundError(agentParsed.data);
      }
      const agent = mapAgentSummaryRow(agentRes.rows[0]);

      const opTzRes = await client.query<{ tz: string }>(
        `SELECT COALESCE(NULLIF(settings_json->>'timezone', ''), 'Asia/Kolkata') AS tz
         FROM operators
         WHERE id = $1`,
        [opParsed.data],
      );
      const tz = opTzRes.rows[0]?.tz ?? 'Asia/Kolkata';

      const conditions: string[] = [
        'le.operator_id = $1',
        'le.user_id = $2',
      ];
      const params: unknown[] = [opParsed.data, agentParsed.data];
      let idx = 3;

      if (q.fromDate) {
        conditions.push(`(le.created_at AT TIME ZONE $${idx})::date >= $${idx + 1}::date`);
        params.push(tz, q.fromDate);
        idx += 2;
      }
      if (q.toDate) {
        conditions.push(`(le.created_at AT TIME ZONE $${idx})::date <= $${idx + 1}::date`);
        params.push(tz, q.toDate);
        idx += 2;
      }
      if (q.type !== 'ALL') {
        conditions.push(`le.type = $${idx}::ledger_entry_type`);
        params.push(q.type);
        idx += 1;
      }
      if (q.search?.trim()) {
        conditions.push(
          `(le.reference_id ILIKE $${idx} OR le.description ILIKE $${idx} OR COALESCE(b.pnr, '') ILIKE $${idx})`,
        );
        params.push(`%${q.search.trim()}%`);
        idx += 1;
      }

      params.push(q.limit);

      const rowsRes = await client.query<{
        id: string;
        operator_id: string;
        user_id: string;
        booking_id: string | null;
        booking_pnr: string | null;
        booking_status: BookingStatus | null;
        trip_id: string | null;
        travel_date: string | null;
        route_name: string | null;
        reference_id: string;
        type: LedgerEntryType;
        amount: string;
        balance_after: string;
        description: string;
        created_at: Date | string;
      }>(
        `SELECT
          le.id,
          le.operator_id,
          le.user_id,
          le.booking_id,
          b.pnr AS booking_pnr,
          b.status AS booking_status,
          b.trip_id,
          t.travel_date::text AS travel_date,
          r.name AS route_name,
          le.reference_id,
          le.type,
          le.amount::text,
          le.balance_after::text,
          le.description,
          le.created_at
         FROM ledger_entries le
         LEFT JOIN bookings b
           ON b.id = le.booking_id AND b.operator_id = le.operator_id
         LEFT JOIN trips t
           ON t.id = b.trip_id AND t.operator_id = le.operator_id
         LEFT JOIN routes r
           ON r.id = t.route_id AND r.operator_id = le.operator_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY le.created_at DESC, le.id DESC
         LIMIT $${idx}`,
        params,
      );

      let totalCreditMinor = 0;
      let totalDebitMinor = 0;
      const entries: AgentLedgerStatementEntry[] = rowsRes.rows.map((row) => {
        const amtMinor = toMinorUnits(row.amount);
        if (row.type === 'CREDIT') {
          totalCreditMinor += amtMinor;
        } else {
          totalDebitMinor += amtMinor;
        }
        return {
          id: row.id,
          operatorId: row.operator_id,
          userId: row.user_id,
          bookingId: row.booking_id,
          bookingPnr: row.booking_pnr,
          bookingStatus: row.booking_status,
          tripId: row.trip_id,
          travelDate: row.travel_date,
          routeName: row.route_name,
          referenceId: row.reference_id,
          type: row.type,
          amount: fromMinorUnits(amtMinor),
          balanceAfter: fromMinorUnits(toMinorUnits(row.balance_after)),
          description: row.description,
          createdAt:
            row.created_at instanceof Date
              ? row.created_at
              : new Date(row.created_at),
        };
      });

      return {
        agent,
        entries,
        summary: {
          entryCount: entries.length,
          totalCredits: fromMinorUnits(totalCreditMinor),
          totalDebits: fromMinorUnits(totalDebitMinor),
        },
      };
    },
  );
}

function escapeCsvField(value: string, protectFormula = true): string {
  const safe =
    protectFormula && /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function formatLedgerStatementCsv(
  agent: AgentSummaryRecord,
  entries: ReadonlyArray<AgentLedgerStatementEntry>,
): string {
  const headers = [
    'Timestamp (ISO)',
    'Agent Name',
    'Type',
    'Reference ID',
    'PNR',
    'Booking Status',
    'Route',
    'Travel Date',
    'Amount',
    'Balance After',
    'Description',
  ];

  const lines = [headers.map((h) => escapeCsvField(h, false)).join(',')];

  for (const entry of entries) {
    const row = [
      escapeCsvField(new Date(entry.createdAt).toISOString(), false),
      escapeCsvField(agent.fullName),
      escapeCsvField(entry.type, false),
      escapeCsvField(entry.referenceId),
      escapeCsvField(entry.bookingPnr ?? ''),
      escapeCsvField(entry.bookingStatus ?? ''),
      escapeCsvField(entry.routeName ?? ''),
      escapeCsvField(entry.travelDate ?? '', false),
      escapeCsvField(entry.amount, false),
      escapeCsvField(entry.balanceAfter, false),
      escapeCsvField(entry.description),
    ];
    lines.push(row.join(','));
  }

  return lines.join('\r\n');
}
