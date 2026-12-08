import type { Pool, PoolClient } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import {
  InsufficientCreditError,
  UserNotFoundError,
  ValidationError,
} from './errors';
import { fromMinorUnits, toMinorUnits } from './segment';
import type {
  BookingChannel,
  LedgerEntryRecord,
  PaymentMode,
  WalletRechargeInput,
} from './types';
import { walletRechargeSchema } from '@/lib/validation';

interface DbUserWalletRow {
  id: string;
  role: string;
  wallet_balance: string;
  credit_limit: string;
  commission_pct: string;
  is_active: boolean;
}

interface DbLedgerRow {
  id: string;
  operator_id: string;
  user_id: string;
  booking_id: string | null;
  reference_id: string;
  type: 'DEBIT' | 'CREDIT';
  amount: string;
  balance_after: string;
  description: string;
  created_at: Date | string;
}

function mapLedgerRow(row: DbLedgerRow): LedgerEntryRecord {
  return {
    id: row.id,
    operatorId: row.operator_id,
    userId: row.user_id,
    bookingId: row.booking_id,
    referenceId: row.reference_id,
    type: row.type,
    amount: row.amount,
    balanceAfter: row.balance_after,
    description: row.description,
    createdAt: row.created_at instanceof Date ? row.created_at : new Date(row.created_at),
  };
}

/**
 * Atomically posts double-entry booking ledger entries inside an active PostgreSQL
 * transaction (`confirmBooking`).
 *
 * Canonical lock order invariant: callers MUST already hold any `trips` row lock
 * BEFORE calling this function, which acquires `SELECT ... FROM users ... FOR UPDATE`.
 */
export async function applyBookingLedgerPosting(
  client: PoolClient,
  params: {
    operatorId: string;
    userId: string;
    bookingId: string;
    pnr: string;
    channel: BookingChannel;
    paymentMode?: PaymentMode;
    totalFareMinor: number;
    description: string;
  },
): Promise<{ entries: LedgerEntryRecord[]; walletBalanceAfter: string }> {
  const {
    operatorId,
    userId,
    bookingId,
    pnr,
    channel,
    paymentMode,
    totalFareMinor,
    description,
  } = params;

  if (!Number.isInteger(totalFareMinor) || totalFareMinor <= 0) {
    throw new ValidationError('Booking total fare must be greater than 0 to post ledger entry', {
      totalFareMinor,
    });
  }

  const userRes = await client.query<DbUserWalletRow>(
    `SELECT id, role, wallet_balance::text, credit_limit::text, commission_pct::text, is_active
     FROM users
     WHERE id = $1 AND operator_id = $2
     FOR UPDATE`,
    [userId, operatorId],
  );

  const user = userRes.rows[0];
  if (!user || !user.is_active) {
    throw new UserNotFoundError(userId);
  }

  const currentBalanceMinor = toMinorUnits(user.wallet_balance);
  const creditLimitMinor = toMinorUnits(user.credit_limit);
  const effectivePaymentMode: PaymentMode =
    paymentMode ?? (channel === 'AGENT' ? 'WALLET' : channel === 'COUNTER' ? 'CASH' : 'ONLINE');
  const isWalletBacked = channel === 'AGENT' || effectivePaymentMode === 'WALLET';

  const amountStr = fromMinorUnits(totalFareMinor);

  if (isWalletBacked) {
    const purchasingPowerMinor = currentBalanceMinor + creditLimitMinor;
    if (totalFareMinor > purchasingPowerMinor) {
      throw new InsufficientCreditError(
        userId,
        amountStr,
        fromMinorUnits(purchasingPowerMinor),
      );
    }

    const balanceAfterMinor = currentBalanceMinor - totalFareMinor;
    const balanceAfterStr = fromMinorUnits(balanceAfterMinor);

    await client.query(
      `UPDATE users
       SET wallet_balance = $1::numeric
       WHERE id = $2 AND operator_id = $3`,
      [balanceAfterStr, userId, operatorId],
    );

    const ledgerRes = await client.query<DbLedgerRow>(
      `INSERT INTO ledger_entries (
        operator_id, user_id, booking_id, reference_id, type, amount, balance_after, description
      ) VALUES ($1, $2, $3, $4, 'DEBIT', $5::numeric, $6::numeric, $7)
      RETURNING id, operator_id, user_id, booking_id, reference_id, type, amount::text, balance_after::text, description, created_at`,
      [operatorId, userId, bookingId, `${pnr}:BOOKING`, amountStr, balanceAfterStr, description],
    );

    return {
      entries: [mapLedgerRow(ledgerRes.rows[0])],
      walletBalanceAfter: balanceAfterStr,
    };
  }

  // Direct walk-in counter / online settlement: post balanced CREDIT receipt + DEBIT charge.
  const receiptBalanceStr = fromMinorUnits(currentBalanceMinor + totalFareMinor);
  const settledBalanceStr = fromMinorUnits(currentBalanceMinor);

  const receiptRes = await client.query<DbLedgerRow>(
    `INSERT INTO ledger_entries (
      operator_id, user_id, booking_id, reference_id, type, amount, balance_after, description
    ) VALUES ($1, $2, $3, $4, 'CREDIT', $5::numeric, $6::numeric, $7)
    RETURNING id, operator_id, user_id, booking_id, reference_id, type, amount::text, balance_after::text, description, created_at`,
    [
      operatorId,
      userId,
      bookingId,
      `${pnr}:RECEIPT`,
      amountStr,
      receiptBalanceStr,
      `${effectivePaymentMode} receipt for ${description}`,
    ],
  );

  const debitRes = await client.query<DbLedgerRow>(
    `INSERT INTO ledger_entries (
      operator_id, user_id, booking_id, reference_id, type, amount, balance_after, description
    ) VALUES ($1, $2, $3, $4, 'DEBIT', $5::numeric, $6::numeric, $7)
    RETURNING id, operator_id, user_id, booking_id, reference_id, type, amount::text, balance_after::text, description, created_at`,
    [operatorId, userId, bookingId, `${pnr}:BOOKING`, amountStr, settledBalanceStr, description],
  );

  return {
    entries: [mapLedgerRow(receiptRes.rows[0]), mapLedgerRow(debitRes.rows[0])],
    walletBalanceAfter: settledBalanceStr,
  };
}

/**
 * Credits a user/agent wallet inside an ACID transaction with an immutable CREDIT ledger entry.
 */
export async function rechargeUserWallet(
  input: WalletRechargeInput,
  pool: Pool = getPool(),
): Promise<{ ledgerEntry: LedgerEntryRecord; walletBalanceAfter: string }> {
  const parsed = walletRechargeSchema.safeParse(input);
  if (!parsed.success) {
    throw new ValidationError('Invalid wallet recharge payload', {
      issues: parsed.error.issues,
    });
  }
  const data = parsed.data;
  const amountMinor = toMinorUnits(data.amount);
  if (amountMinor <= 0) {
    throw new ValidationError('Recharge amount must be > 0');
  }

  return withTenantTransaction(
    pool,
    {
      operatorId: data.operatorId,
      userId: data.userId,
      userRole: data.actorUserRole,
    },
    async (client) => {
      const userRes = await client.query<DbUserWalletRow>(
        `SELECT id, role, wallet_balance::text, credit_limit::text, commission_pct::text, is_active
         FROM users
         WHERE id = $1 AND operator_id = $2
         FOR UPDATE`,
        [data.userId, data.operatorId],
      );

      const user = userRes.rows[0];
      if (!user || !user.is_active) {
        throw new UserNotFoundError(data.userId);
      }

      const currentBalanceMinor = toMinorUnits(user.wallet_balance);
      const balanceAfterStr = fromMinorUnits(currentBalanceMinor + amountMinor);
      const amountStr = fromMinorUnits(amountMinor);

      await client.query(
        `UPDATE users
         SET wallet_balance = $1::numeric
         WHERE id = $2 AND operator_id = $3`,
        [balanceAfterStr, data.userId, data.operatorId],
      );

      const ledgerRes = await client.query<DbLedgerRow>(
        `INSERT INTO ledger_entries (
          operator_id, user_id, booking_id, reference_id, type, amount, balance_after, description
        ) VALUES ($1, $2, NULL, $3, 'CREDIT', $4::numeric, $5::numeric, $6)
        RETURNING id, operator_id, user_id, booking_id, reference_id, type, amount::text, balance_after::text, description, created_at`,
        [
          data.operatorId,
          data.userId,
          data.referenceId,
          amountStr,
          balanceAfterStr,
          data.description,
        ],
      );

      return {
        ledgerEntry: mapLedgerRow(ledgerRes.rows[0]),
        walletBalanceAfter: balanceAfterStr,
      };
    },
  );
}

/**
 * Atomically posts a CREDIT refund entry (and balanced DEBIT payout entry for direct
 * cash/UPI/card counter bookings) inside an active PostgreSQL cancellation transaction.
 *
 * Canonical lock order invariant: callers MUST already hold `trips` and `bookings`
 * locks BEFORE calling this function, which acquires `SELECT ... FROM users ... FOR UPDATE`.
 */
export async function applyBookingRefundLedgerPosting(
  client: PoolClient,
  params: {
    operatorId: string;
    userId: string;
    bookingId: string;
    pnr: string;
    cancelSequence: number;
    refundMinor: number;
    description: string;
  },
): Promise<{ entries: LedgerEntryRecord[]; walletBalanceAfter: string }> {
  const {
    operatorId,
    userId,
    bookingId,
    pnr,
    cancelSequence,
    refundMinor,
    description,
  } = params;

  const userRes = await client.query<DbUserWalletRow>(
    `SELECT id, role, wallet_balance::text, credit_limit::text, commission_pct::text, is_active
     FROM users
     WHERE id = $1 AND operator_id = $2
     FOR UPDATE`,
    [userId, operatorId],
  );

  const user = userRes.rows[0];
  if (!user) {
    throw new UserNotFoundError(userId);
  }

  const currentBalanceMinor = toMinorUnits(user.wallet_balance);
  if (refundMinor <= 0) {
    return {
      entries: [],
      walletBalanceAfter: fromMinorUnits(currentBalanceMinor),
    };
  }

  const receiptCheckRes = await client.query<{ has_receipt: boolean }>(
    `SELECT EXISTS (
       SELECT 1
       FROM ledger_entries
       WHERE operator_id = $1
         AND booking_id = $2
         AND reference_id = $3
         AND type = 'CREDIT'
     ) AS has_receipt`,
    [operatorId, bookingId, `${pnr}:RECEIPT`],
  );
  const hasDirectReceipt = Boolean(receiptCheckRes.rows[0]?.has_receipt);
  const refundAmountStr = fromMinorUnits(refundMinor);
  const creditRef = `${pnr}:CANCEL:${cancelSequence}`;

  if (!hasDirectReceipt) {
    // Wallet-backed booking (AGENT / WALLET): credit refund directly back into wallet
    const balanceAfterStr = fromMinorUnits(currentBalanceMinor + refundMinor);

    await client.query(
      `UPDATE users
       SET wallet_balance = $1::numeric
       WHERE id = $2 AND operator_id = $3`,
      [balanceAfterStr, userId, operatorId],
    );

    const creditRes = await client.query<DbLedgerRow>(
      `INSERT INTO ledger_entries (
        operator_id, user_id, booking_id, reference_id, type, amount, balance_after, description
      ) VALUES ($1, $2, $3, $4, 'CREDIT', $5::numeric, $6::numeric, $7)
      RETURNING id, operator_id, user_id, booking_id, reference_id, type, amount::text, balance_after::text, description, created_at`,
      [operatorId, userId, bookingId, creditRef, refundAmountStr, balanceAfterStr, description],
    );

    return {
      entries: [mapLedgerRow(creditRes.rows[0])],
      walletBalanceAfter: balanceAfterStr,
    };
  }

  // Counter / direct receipt booking: balanced CREDIT refund entry + DEBIT payout reversal
  const creditBalanceStr = fromMinorUnits(currentBalanceMinor + refundMinor);
  const settledBalanceStr = fromMinorUnits(currentBalanceMinor);

  const creditRes = await client.query<DbLedgerRow>(
    `INSERT INTO ledger_entries (
      operator_id, user_id, booking_id, reference_id, type, amount, balance_after, description
    ) VALUES ($1, $2, $3, $4, 'CREDIT', $5::numeric, $6::numeric, $7)
    RETURNING id, operator_id, user_id, booking_id, reference_id, type, amount::text, balance_after::text, description, created_at`,
    [operatorId, userId, bookingId, creditRef, refundAmountStr, creditBalanceStr, description],
  );

  const payoutRes = await client.query<DbLedgerRow>(
    `INSERT INTO ledger_entries (
      operator_id, user_id, booking_id, reference_id, type, amount, balance_after, description
    ) VALUES ($1, $2, $3, $4, 'DEBIT', $5::numeric, $6::numeric, $7)
    RETURNING id, operator_id, user_id, booking_id, reference_id, type, amount::text, balance_after::text, description, created_at`,
    [
      operatorId,
      userId,
      bookingId,
      `${pnr}:REFUND_PAYOUT:${cancelSequence}`,
      refundAmountStr,
      settledBalanceStr,
      `Direct counter refund payout for ${description}`,
    ],
  );

  return {
    entries: [mapLedgerRow(creditRes.rows[0]), mapLedgerRow(payoutRes.rows[0])],
    walletBalanceAfter: settledBalanceStr,
  };
}
