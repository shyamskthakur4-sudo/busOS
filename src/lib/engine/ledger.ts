import type { Pool, PoolClient } from 'pg';
import { getPool, withTenantTransaction } from '@/db';
import {
  DuplicateLedgerReferenceError,
  InsufficientAgentCreditError,
  InsufficientCreditError,
  UserNotFoundError,
  ValidationError,
} from './errors';
import { fromMinorUnits, toMinorUnits } from './segment';
import type {
  BookingChannel,
  LedgerEntryRecord,
  PaymentMode,
  WalletAdjustmentInput,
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
 * Locks the user's wallet row (`FOR UPDATE`) and latest ledger state (`FOR UPDATE`)
 * inside an active transaction, returning canonical minor-unit balances.
 */
async function lockUserAndLatestLedger(
  client: PoolClient,
  params: {
    operatorId: string;
    userId: string;
    requireActive?: boolean;
    requireAgentRole?: boolean;
  },
): Promise<{
  user: DbUserWalletRow;
  currentBalanceMinor: number;
  creditLimitMinor: number;
}> {
  const userRes = await client.query<DbUserWalletRow>(
    `SELECT id, role, wallet_balance::text, credit_limit::text, commission_pct::text, is_active
     FROM users
     WHERE id = $1 AND operator_id = $2
     FOR UPDATE`,
    [params.userId, params.operatorId],
  );

  const user = userRes.rows[0];
  if (!user) {
    throw new UserNotFoundError(params.userId);
  }
  if (params.requireActive && !user.is_active) {
    throw new UserNotFoundError(params.userId);
  }
  if (params.requireAgentRole && user.role !== 'AGENT') {
    throw new UserNotFoundError(params.userId);
  }

  // Lock latest ledger row for deterministic serial ordering & audit state inspection
  const latestLedgerRes = await client.query<{
    id: string;
    balance_after: string;
  }>(
    `SELECT id, balance_after::text
     FROM ledger_entries
     WHERE operator_id = $1 AND user_id = $2
     ORDER BY created_at DESC
     LIMIT 1
     FOR UPDATE`,
    [params.operatorId, params.userId],
  );

  const userWalletMinor = toMinorUnits(user.wallet_balance);
  const latestLedgerBalance = latestLedgerRes.rows[0]
    ? toMinorUnits(latestLedgerRes.rows[0].balance_after)
    : null;
  const currentBalanceMinor =
    latestLedgerBalance !== null && latestLedgerBalance === userWalletMinor
      ? latestLedgerBalance
      : userWalletMinor;

  return {
    user,
    currentBalanceMinor,
    creditLimitMinor: toMinorUnits(user.credit_limit),
  };
}

async function insertImmutableLedgerEntry(
  client: PoolClient,
  params: {
    operatorId: string;
    userId: string;
    bookingId: string | null;
    referenceId: string;
    type: 'DEBIT' | 'CREDIT';
    amountStr: string;
    balanceAfterStr: string;
    description: string;
  },
): Promise<LedgerEntryRecord> {
  try {
    const res = await client.query<DbLedgerRow>(
      `INSERT INTO ledger_entries (
        operator_id, user_id, booking_id, reference_id, type, amount, balance_after, description, created_at
      ) VALUES (
        $1, $2, $3, $4, $5::ledger_entry_type, $6::numeric, $7::numeric, $8,
        GREATEST(
          clock_timestamp(),
          COALESCE(
            (SELECT MAX(created_at) + interval '1 microsecond'
             FROM ledger_entries
             WHERE operator_id = $1 AND user_id = $2),
            clock_timestamp()
          )
        )
      )
      RETURNING id, operator_id, user_id, booking_id, reference_id, type, amount::text, balance_after::text, description, created_at`,
      [
        params.operatorId,
        params.userId,
        params.bookingId,
        params.referenceId,
        params.type,
        params.amountStr,
        params.balanceAfterStr,
        params.description,
      ],
    );
    return mapLedgerRow(res.rows[0]);
  } catch (err: unknown) {
    const pgCode = (err as { code?: string; constraint?: string })?.code;
    const constraint = (err as { constraint?: string })?.constraint;
    if (pgCode === '23505' && constraint === 'ledger_entries_idempotent_ref_uniq') {
      throw new DuplicateLedgerReferenceError(params.referenceId, params.type);
    }
    throw err;
  }
}

/**
 * Atomically posts double-entry booking ledger entries inside an active PostgreSQL
 * transaction (`confirmBooking`).
 *
 * For `channel === 'AGENT'`:
 *  - Computes `commission = base_fare * (commission_pct / 100)` and `net_payable = total_fare - commission`.
 *  - Locks agent row + latest ledger state (`FOR UPDATE`), checks `(balance + credit_limit) >= net_payable`.
 *  - Aborts with `InsufficientAgentCreditError` if purchasing power is insufficient.
 *  - Posts immutable `DEBIT` entry for `net_payable` recording gross, commission, and net debit.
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
    baseFareMinor?: number;
    gstMinor?: number;
    totalFareMinor: number;
    description: string;
  },
): Promise<{
  entries: LedgerEntryRecord[];
  walletBalanceAfter: string;
  commissionPct: string;
  commissionAmount: string;
  netPayable: string;
}> {
  const {
    operatorId,
    userId,
    bookingId,
    pnr,
    channel,
    paymentMode,
    baseFareMinor,
    gstMinor,
    totalFareMinor,
    description,
  } = params;

  if (!Number.isInteger(totalFareMinor) || totalFareMinor <= 0) {
    throw new ValidationError('Booking total fare must be greater than 0 to post ledger entry', {
      totalFareMinor,
    });
  }

  const { user, currentBalanceMinor, creditLimitMinor } =
    await lockUserAndLatestLedger(client, {
      operatorId,
      userId,
      requireActive: true,
    });

  const effectivePaymentMode: PaymentMode =
    paymentMode ?? (channel === 'AGENT' ? 'WALLET' : channel === 'COUNTER' ? 'CASH' : 'ONLINE');
  const isAgentChannel = channel === 'AGENT';
  const isWalletBacked = isAgentChannel || effectivePaymentMode === 'WALLET';

  const resolvedBaseMinor = baseFareMinor ?? totalFareMinor;
  const resolvedGstMinor = gstMinor ?? Math.max(0, totalFareMinor - resolvedBaseMinor);
  const commissionPctNum = isAgentChannel ? Number(user.commission_pct) : 0;
  const commissionMinor = isAgentChannel
    ? Math.round((resolvedBaseMinor * commissionPctNum) / 100)
    : 0;
  const netPayableMinor = Math.max(0, totalFareMinor - commissionMinor);

  const grossAmountStr = fromMinorUnits(totalFareMinor);
  const baseAmountStr = fromMinorUnits(resolvedBaseMinor);
  const gstAmountStr = fromMinorUnits(resolvedGstMinor);
  const commissionPctStr = commissionPctNum.toFixed(2);
  const commissionAmountStr = fromMinorUnits(commissionMinor);
  const netPayableStr = fromMinorUnits(netPayableMinor);

  if (isWalletBacked) {
    const purchasingPowerMinor = currentBalanceMinor + creditLimitMinor;
    if (netPayableMinor > purchasingPowerMinor) {
      if (isAgentChannel) {
        throw new InsufficientAgentCreditError(
          userId,
          netPayableStr,
          fromMinorUnits(purchasingPowerMinor),
          {
            grossFare: grossAmountStr,
            baseFare: baseAmountStr,
            gstAmount: gstAmountStr,
            commissionPct: commissionPctStr,
            commissionAmount: commissionAmountStr,
            netPayable: netPayableStr,
            currentBalance: fromMinorUnits(currentBalanceMinor),
            creditLimit: fromMinorUnits(creditLimitMinor),
          },
        );
      }
      throw new InsufficientCreditError(
        userId,
        netPayableStr,
        fromMinorUnits(purchasingPowerMinor),
      );
    }

    const balanceAfterMinor = currentBalanceMinor - netPayableMinor;
    const balanceAfterStr = fromMinorUnits(balanceAfterMinor);

    await client.query(
      `UPDATE users
       SET wallet_balance = $1::numeric
       WHERE id = $2 AND operator_id = $3`,
      [balanceAfterStr, userId, operatorId],
    );

    const entries: LedgerEntryRecord[] = [];
    if (netPayableMinor > 0) {
      const ledgerDescription = isAgentChannel
        ? `${description} | Gross: ${grossAmountStr} (Base ${baseAmountStr} + GST ${gstAmountStr}) | Comm (${commissionPctStr}%): -${commissionAmountStr} | Net Debit: ${netPayableStr}`
        : description;

      const debitEntry = await insertImmutableLedgerEntry(client, {
        operatorId,
        userId,
        bookingId,
        referenceId: `${pnr}:BOOKING`,
        type: 'DEBIT',
        amountStr: netPayableStr,
        balanceAfterStr,
        description: ledgerDescription,
      });
      entries.push(debitEntry);
    }

    return {
      entries,
      walletBalanceAfter: balanceAfterStr,
      commissionPct: commissionPctStr,
      commissionAmount: commissionAmountStr,
      netPayable: netPayableStr,
    };
  }

  // Direct walk-in counter / online settlement: post balanced CREDIT receipt + DEBIT charge.
  const receiptBalanceStr = fromMinorUnits(currentBalanceMinor + totalFareMinor);
  const settledBalanceStr = fromMinorUnits(currentBalanceMinor);

  const receiptEntry = await insertImmutableLedgerEntry(client, {
    operatorId,
    userId,
    bookingId,
    referenceId: `${pnr}:RECEIPT`,
    type: 'CREDIT',
    amountStr: grossAmountStr,
    balanceAfterStr: receiptBalanceStr,
    description: `${effectivePaymentMode} receipt for ${description}`,
  });

  const debitEntry = await insertImmutableLedgerEntry(client, {
    operatorId,
    userId,
    bookingId,
    referenceId: `${pnr}:BOOKING`,
    type: 'DEBIT',
    amountStr: grossAmountStr,
    balanceAfterStr: settledBalanceStr,
    description,
  });

  return {
    entries: [receiptEntry, debitEntry],
    walletBalanceAfter: settledBalanceStr,
    commissionPct: '0.00',
    commissionAmount: '0.00',
    netPayable: grossAmountStr,
  };
}

/**
 * Atomically posts a CREDIT (recharge/top-up) or DEBIT (settlement/deduction)
 * adjustment to a user/agent wallet inside an ACID PostgreSQL transaction.
 */
export async function adjustUserWallet(
  input: WalletAdjustmentInput,
  pool: Pool = getPool(),
): Promise<{
  ledgerEntry: LedgerEntryRecord;
  walletBalanceAfter: string;
  availableCreditAfter: string;
}> {
  const amountMinor = toMinorUnits(input.amount);
  if (amountMinor <= 0) {
    throw new ValidationError('Adjustment amount must be > 0');
  }
  if (!input.referenceId.trim()) {
    throw new ValidationError('Reference / UTR ID is required');
  }
  if (!input.description.trim()) {
    throw new ValidationError('Description is required');
  }

  return withTenantTransaction(
    pool,
    {
      operatorId: input.operatorId,
      userId: input.userId,
      userRole: input.actorUserRole ?? 'OPERATOR_ADMIN',
    },
    async (client) => {
      const { user, currentBalanceMinor, creditLimitMinor } =
        await lockUserAndLatestLedger(client, {
          operatorId: input.operatorId,
          userId: input.userId,
          requireAgentRole: input.requireAgentRole,
        });

      let balanceAfterMinor: number;
      if (input.type === 'CREDIT') {
        balanceAfterMinor = currentBalanceMinor + amountMinor;
      } else {
        const purchasingPowerMinor = currentBalanceMinor + creditLimitMinor;
        if (amountMinor > purchasingPowerMinor) {
          if (user.role === 'AGENT') {
            throw new InsufficientAgentCreditError(
              input.userId,
              fromMinorUnits(amountMinor),
              fromMinorUnits(purchasingPowerMinor),
            );
          }
          throw new InsufficientCreditError(
            input.userId,
            fromMinorUnits(amountMinor),
            fromMinorUnits(purchasingPowerMinor),
          );
        }
        balanceAfterMinor = currentBalanceMinor - amountMinor;
      }

      const balanceAfterStr = fromMinorUnits(balanceAfterMinor);
      const amountStr = fromMinorUnits(amountMinor);

      await client.query(
        `UPDATE users
         SET wallet_balance = $1::numeric
         WHERE id = $2 AND operator_id = $3`,
        [balanceAfterStr, input.userId, input.operatorId],
      );

      const ledgerEntry = await insertImmutableLedgerEntry(client, {
        operatorId: input.operatorId,
        userId: input.userId,
        bookingId: null,
        referenceId: input.referenceId.trim(),
        type: input.type,
        amountStr,
        balanceAfterStr,
        description: input.description.trim(),
      });

      return {
        ledgerEntry,
        walletBalanceAfter: balanceAfterStr,
        availableCreditAfter: fromMinorUnits(balanceAfterMinor + creditLimitMinor),
      };
    },
  );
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
      const { currentBalanceMinor } = await lockUserAndLatestLedger(client, {
        operatorId: data.operatorId,
        userId: data.userId,
        requireActive: true,
      });

      const balanceAfterStr = fromMinorUnits(currentBalanceMinor + amountMinor);
      const amountStr = fromMinorUnits(amountMinor);

      await client.query(
        `UPDATE users
         SET wallet_balance = $1::numeric
         WHERE id = $2 AND operator_id = $3`,
        [balanceAfterStr, data.userId, data.operatorId],
      );

      const ledgerEntry = await insertImmutableLedgerEntry(client, {
        operatorId: data.operatorId,
        userId: data.userId,
        bookingId: null,
        referenceId: data.referenceId,
        type: 'CREDIT',
        amountStr,
        balanceAfterStr,
        description: data.description,
      });

      return {
        ledgerEntry,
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

  const { currentBalanceMinor } = await lockUserAndLatestLedger(client, {
    operatorId,
    userId,
  });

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
    // Wallet-backed booking (AGENT / WALLET): credit exact net refund directly back into wallet
    const balanceAfterStr = fromMinorUnits(currentBalanceMinor + refundMinor);

    await client.query(
      `UPDATE users
       SET wallet_balance = $1::numeric
       WHERE id = $2 AND operator_id = $3`,
      [balanceAfterStr, userId, operatorId],
    );

    const creditEntry = await insertImmutableLedgerEntry(client, {
      operatorId,
      userId,
      bookingId,
      referenceId: creditRef,
      type: 'CREDIT',
      amountStr: refundAmountStr,
      balanceAfterStr,
      description,
    });

    return {
      entries: [creditEntry],
      walletBalanceAfter: balanceAfterStr,
    };
  }

  // Counter / direct receipt booking: balanced CREDIT refund entry + DEBIT payout reversal
  const creditBalanceStr = fromMinorUnits(currentBalanceMinor + refundMinor);
  const settledBalanceStr = fromMinorUnits(currentBalanceMinor);

  const creditEntry = await insertImmutableLedgerEntry(client, {
    operatorId,
    userId,
    bookingId,
    referenceId: creditRef,
    type: 'CREDIT',
    amountStr: refundAmountStr,
    balanceAfterStr: creditBalanceStr,
    description,
  });

  const payoutEntry = await insertImmutableLedgerEntry(client, {
    operatorId,
    userId,
    bookingId,
    referenceId: `${pnr}:REFUND_PAYOUT:${cancelSequence}`,
    type: 'DEBIT',
    amountStr: refundAmountStr,
    balanceAfterStr: settledBalanceStr,
    description: `Direct counter refund payout for ${description}`,
  });

  return {
    entries: [creditEntry, payoutEntry],
    walletBalanceAfter: settledBalanceStr,
  };
}
