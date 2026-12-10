'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  Download,
  RefreshCw,
  SlidersHorizontal,
} from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TicketReceiptDialog } from '@/components/pos/ticket-receipt-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SlideOverDrawer } from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { AgentLedgerStatementResult } from '@/lib/services/agents';
import type { BookingDetailRecord } from '@/lib/services/bookings';
import {
  formatDisplayTimestamp,
  IDENTIFIER_TAG_CLASS,
  SURFACE_CARD_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
import { cn, formatCurrency } from '@/lib/utils';

interface AgentLedgerStatementProps {
  mode: 'admin' | 'agent';
  operatorId: string;
  operatorName: string;
  operatorGstNumber: string | null;
  currency: string;
  initialStatement: AgentLedgerStatementResult;
  backHref: string;
  backLabel: string;
}

interface FilterState {
  fromDate: string;
  toDate: string;
  type: 'ALL' | 'CREDIT' | 'DEBIT';
  search: string;
}

const EMPTY_FILTERS: FilterState = {
  fromDate: '',
  toDate: '',
  type: 'ALL',
  search: '',
};

export function AgentLedgerStatement({
  mode,
  operatorId,
  operatorName,
  operatorGstNumber,
  currency,
  initialStatement,
  backHref,
  backLabel,
}: AgentLedgerStatementProps) {
  const queryClient = useQueryClient();
  const agentId = initialStatement.agent.id;

  const [draftFilters, setDraftFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [appliedFilters, setAppliedFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [filtersDrawerOpen, setFiltersDrawerOpen] = useState(false);
  const [receiptBooking, setReceiptBooking] =
    useState<BookingDetailRecord | null>(null);
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [pnrError, setPnrError] = useState<string | null>(null);

  const fromDateId = useId();
  const toDateId = useId();
  const typeId = useId();
  const searchId = useId();

  useLayoutEffect(() => {
    void queryClient.invalidateQueries({
      queryKey: ['agent-ledger', operatorId, agentId],
    });
    return () => {
      setPnrError(null);
      setReceiptOpen(false);
      setFiltersDrawerOpen(false);
    };
  }, [queryClient, operatorId, agentId]);

  const isDefaultFilter =
    appliedFilters.fromDate === '' &&
    appliedFilters.toDate === '' &&
    appliedFilters.type === 'ALL' &&
    appliedFilters.search === '';

  const baseEndpoint =
    mode === 'admin' ? `/api/agents/${agentId}/ledger` : '/api/agent/ledger';

  const queryParamsString = useMemo(() => {
    const params = new URLSearchParams();
    if (appliedFilters.fromDate) params.set('fromDate', appliedFilters.fromDate);
    if (appliedFilters.toDate) params.set('toDate', appliedFilters.toDate);
    if (appliedFilters.type !== 'ALL') params.set('type', appliedFilters.type);
    if (appliedFilters.search.trim())
      params.set('search', appliedFilters.search.trim());
    return params.toString();
  }, [appliedFilters]);

  const statementQuery = useQuery<AgentLedgerStatementResult>({
    queryKey: ['agent-ledger', operatorId, agentId, appliedFilters],
    queryFn: async () => {
      const url = queryParamsString
        ? `${baseEndpoint}?${queryParamsString}`
        : baseEndpoint;
      const res = await fetch(url, { cache: 'no-store' });
      const data = (await res.json()) as AgentLedgerStatementResult & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to load statement');
      }
      return data;
    },
    initialData: isDefaultFilter ? initialStatement : undefined,
    staleTime: 5_000,
  });

  const statement = statementQuery.data ?? initialStatement;
  const { agent, entries, summary } = statement;

  const csvDownloadHref = queryParamsString
    ? `${baseEndpoint}?${queryParamsString}&format=csv`
    : `${baseEndpoint}?format=csv`;

  async function handleOpenBookingReceipt(pnr: string) {
    setPnrError(null);
    try {
      const endpoint =
        mode === 'admin'
          ? `/api/bookings?pnr=${encodeURIComponent(pnr)}&limit=1`
          : `/api/agent/bookings?pnr=${encodeURIComponent(pnr)}&limit=1`;
      const res = await fetch(endpoint, { cache: 'no-store' });
      const data = (await res.json()) as {
        bookings?: BookingDetailRecord[];
        error?: string;
      };
      const match =
        data.bookings?.find((b) => b.pnr === pnr) ?? data.bookings?.[0];
      if (!res.ok || !match) {
        throw new Error(data.error ?? `Unable to open booking ${pnr}`);
      }
      setReceiptBooking(match);
      setReceiptOpen(true);
    } catch (err) {
      setPnrError(err instanceof Error ? err.message : 'Unable to load ticket');
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm" className="h-8 px-2.5 text-zinc-600">
            <Link href={backHref}>
              <ArrowLeft className="size-4" aria-hidden="true" />
              {backLabel}
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2.5">
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
                {toDisplayTitle(agent.fullName)} · Statement
              </h1>
              <Badge dot variant={agent.isActive ? 'available' : 'destructive'}>
                {agent.isActive ? 'Active' : 'Suspended'}
              </Badge>
            </div>
            <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
              {operatorName} · {agent.phone} · {agent.commissionPct}% commission
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setFiltersDrawerOpen(true)}
            className={cn(!isDefaultFilter && 'bg-zinc-100 text-zinc-950')}
          >
            <SlidersHorizontal className="size-3.5" aria-hidden="true" />
            Filters
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => void statementQuery.refetch()}
            disabled={statementQuery.isFetching}
          >
            <RefreshCw
              className={cn('size-3.5', statementQuery.isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            Refresh
          </Button>

          <Button asChild>
            <a href={csvDownloadHref} download>
              <Download className="size-3.5" aria-hidden="true" />
              Export CSV
            </a>
          </Button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={cn(SURFACE_CARD_CLASS, 'p-5')}>
          <p className="text-xs font-medium text-zinc-500">Wallet Balance</p>
          <p
            className={cn(
              'mt-1.5 text-2xl font-semibold tracking-[-0.02em] tabular-nums',
              Number(agent.walletBalance) < 0 ? 'text-amber-700' : 'text-zinc-950',
            )}
          >
            {formatCurrency(agent.walletBalance, currency)}
          </p>
        </div>

        <div className={cn(SURFACE_CARD_CLASS, 'p-5')}>
          <p className="text-xs font-medium text-zinc-500">Credit Limit</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-[-0.02em] text-zinc-950 tabular-nums">
            {formatCurrency(agent.creditLimit, currency)}
          </p>
        </div>

        <div className={cn(SURFACE_CARD_CLASS, 'p-5')}>
          <p className="text-xs font-medium text-zinc-500">Available Credit</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-[-0.02em] text-emerald-700 tabular-nums">
            {formatCurrency(agent.availableCredit, currency)}
          </p>
        </div>

        <div className={cn(SURFACE_CARD_CLASS, 'p-5')}>
          <p className="text-xs font-medium text-zinc-500">
            Activity ({summary.entryCount})
          </p>
          <p className="mt-1.5 text-sm font-semibold text-emerald-700 tabular-nums">
            +{formatCurrency(summary.totalCredits, currency)}
          </p>
          <p className="text-xs text-zinc-500 tabular-nums">
            -{formatCurrency(summary.totalDebits, currency)}
          </p>
        </div>
      </div>

      {(pnrError || statementQuery.isError) && (
        <div
          role="alert"
          className="rounded-xl bg-red-50 px-4 py-3 text-xs text-red-900"
        >
          {pnrError ??
            (statementQuery.error instanceof Error
              ? statementQuery.error.message
              : 'Unable to load statement')}
        </div>
      )}

      {/* Statement Table */}
      <div className={cn(SURFACE_CARD_CLASS, 'overflow-hidden')}>
        {entries.length === 0 ? (
          <div className="px-6 py-14 text-center text-xs text-zinc-500">
            No transactions match the selected filters.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="ledger-statement-caption"
            className="overflow-x-auto"
          >
            <table className="w-full text-left text-xs">
              <caption id="ledger-statement-caption" className="visually-hidden">
                Statement for {agent.fullName}
              </caption>
              <thead className="border-b border-zinc-100 text-zinc-500">
                <tr>
                  <th scope="col" className="px-6 py-3.5 font-medium">
                    Date
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Type
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Reference
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Booking
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Description
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Amount
                  </th>
                  <th scope="col" className="px-6 py-3.5 text-right font-medium">
                    Balance
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {entries.map((entry) => (
                  <tr key={entry.id} className="hover:bg-zinc-50/70">
                    <td className="whitespace-nowrap px-6 py-3.5 align-top text-xs text-zinc-500 tabular-nums">
                      {formatDisplayTimestamp(entry.createdAt)}
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <Badge
                        dot
                        variant={entry.type === 'CREDIT' ? 'available' : 'secondary'}
                      >
                        {entry.type === 'CREDIT' ? 'Credit' : 'Debit'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      <span className={IDENTIFIER_TAG_CLASS}>
                        {entry.referenceId}
                      </span>
                    </td>
                    <td className="px-4 py-3.5 align-top">
                      {entry.bookingPnr ? (
                        <button
                          type="button"
                          onClick={() => void handleOpenBookingReceipt(entry.bookingPnr!)}
                          className={cn(
                            IDENTIFIER_TAG_CLASS,
                            'cursor-pointer hover:bg-zinc-200/70',
                          )}
                        >
                          {entry.bookingPnr}
                        </button>
                      ) : (
                        <span className="text-zinc-400">—</span>
                      )}
                    </td>
                    <td className="max-w-md px-4 py-3.5 align-top text-zinc-600">
                      {entry.description}
                    </td>
                    <td
                      className={cn(
                        'whitespace-nowrap px-4 py-3.5 text-right align-top font-semibold tabular-nums',
                        entry.type === 'CREDIT' ? 'text-emerald-700' : 'text-zinc-950',
                      )}
                    >
                      {entry.type === 'CREDIT' ? '+' : '-'}
                      {formatCurrency(entry.amount, currency)}
                    </td>
                    <td
                      className={cn(
                        'whitespace-nowrap px-6 py-3.5 text-right align-top font-semibold tabular-nums',
                        Number(entry.balanceAfter) < 0
                          ? 'text-amber-700'
                          : 'text-zinc-950',
                      )}
                    >
                      {formatCurrency(entry.balanceAfter, currency)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Progressive Disclosure: Filter Slide-Over Drawer */}
      <SlideOverDrawer
        open={filtersDrawerOpen}
        title="Filter Statement"
        subtitle="Filter transactions by date, type, PNR, or reference."
        onClose={() => setFiltersDrawerOpen(false)}
      >
        <search>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAppliedFilters({ ...draftFilters });
              setFiltersDrawerOpen(false);
            }}
            className="space-y-4"
          >
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor={fromDateId}>From Date</Label>
                <Input
                  id={fromDateId}
                  type="date"
                  value={draftFilters.fromDate}
                  onChange={(e) =>
                    setDraftFilters((p) => ({ ...p, fromDate: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={toDateId}>To Date</Label>
                <Input
                  id={toDateId}
                  type="date"
                  value={draftFilters.toDate}
                  onChange={(e) =>
                    setDraftFilters((p) => ({ ...p, toDate: e.target.value }))
                  }
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={typeId}>Transaction Type</Label>
              <Select
                id={typeId}
                value={draftFilters.type}
                onChange={(e) =>
                  setDraftFilters((p) => ({
                    ...p,
                    type: e.target.value as 'ALL' | 'CREDIT' | 'DEBIT',
                  }))
                }
              >
                <option value="ALL">All Transactions</option>
                <option value="CREDIT">Credits (Top-ups &amp; Refunds)</option>
                <option value="DEBIT">Debits (Bookings &amp; Settlements)</option>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={searchId}>Search PNR or Reference</Label>
              <Input
                id={searchId}
                type="search"
                value={draftFilters.search}
                onChange={(e) =>
                  setDraftFilters((p) => ({ ...p, search: e.target.value }))
                }
                placeholder="BOS..., UTR..."
              />
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-zinc-100 pt-5">
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setDraftFilters(EMPTY_FILTERS);
                  setAppliedFilters(EMPTY_FILTERS);
                  setFiltersDrawerOpen(false);
                }}
              >
                Reset
              </Button>
              <Button type="submit">Apply Filters</Button>
            </div>
          </form>
        </search>
      </SlideOverDrawer>

      <TicketReceiptDialog
        open={receiptOpen}
        booking={receiptBooking}
        operatorName={operatorName}
        operatorGstNumber={operatorGstNumber}
        currency={currency}
        onClose={() => setReceiptOpen(false)}
      />
    </div>
  );
}
