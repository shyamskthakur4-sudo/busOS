'use client';

import Link from 'next/link';
import {
  ArrowLeft,
  Download,
  FileSpreadsheet,
  RefreshCw,
  Search,
  Ticket,
} from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { TicketReceiptDialog } from '@/components/pos/ticket-receipt-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { AgentLedgerStatementResult } from '@/lib/services/agents';
import type { BookingDetailRecord } from '@/lib/services/bookings';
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
    if (appliedFilters.search.trim()) params.set('search', appliedFilters.search.trim());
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
        throw new Error(data.error ?? 'Failed to load ledger statement');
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
      const match = data.bookings?.find((b) => b.pnr === pnr) ?? data.bookings?.[0];
      if (!res.ok || !match) {
        throw new Error(data.error ?? `Unable to open booking ${pnr}`);
      }
      setReceiptBooking(match);
      setReceiptOpen(true);
    } catch (err) {
      setPnrError(err instanceof Error ? err.message : 'Unable to load booking ticket');
    }
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <Button asChild variant="outline" size="sm">
            <Link href={backHref}>
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              {backLabel}
            </Link>
          </Button>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                Ledger Statement · {agent.fullName}
              </h1>
              <Badge variant={agent.isActive ? 'available' : 'destructive'}>
                {agent.isActive ? 'ACTIVE' : 'SUSPENDED'}
              </Badge>
              <Badge variant="outline" className="font-mono text-[11px]">
                Comm {agent.commissionPct}%
              </Badge>
            </div>
            <p className="text-xs text-slate-500">
              Immutable append-only <code className="font-mono text-slate-700">ledger_entries</code>{' '}
              audit history for <strong className="text-slate-800">{operatorName}</strong> ·
              Phone <span className="font-mono">{agent.phone}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void statementQuery.refetch()}
            disabled={statementQuery.isFetching}
          >
            <RefreshCw
              className={cn('size-3.5', statementQuery.isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            Sync
          </Button>
          <Button asChild size="sm">
            <a href={csvDownloadHref} download>
              <Download className="size-3.5" aria-hidden="true" />
              Export CSV
            </a>
          </Button>
        </div>
      </div>

      {/* Live Financial Summary */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Wallet Balance
            </p>
            <p
              className={cn(
                'mt-1 font-mono text-lg font-bold',
                Number(agent.walletBalance) < 0 ? 'text-amber-800' : 'text-slate-900',
              )}
            >
              {formatCurrency(agent.walletBalance, currency)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Credit Limit
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">
              {formatCurrency(agent.creditLimit, currency)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Available Credit
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-emerald-800">
              {formatCurrency(agent.availableCredit, currency)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Total Bookings
            </p>
            <p className="mt-1 font-mono text-lg font-bold text-slate-900">
              {agent.totalBookings}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Filtered Activity ({summary.entryCount})
            </p>
            <p className="mt-1 font-mono text-xs font-semibold text-emerald-800">
              + {formatCurrency(summary.totalCredits, currency)} CR
            </p>
            <p className="font-mono text-xs font-semibold text-slate-700">
              - {formatCurrency(summary.totalDebits, currency)} DR
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Filters Card */}
      <Card className="border-slate-200 bg-white">
        <CardContent className="p-4">
          <search>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setAppliedFilters({ ...draftFilters });
              }}
              className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
            >
              <div className="space-y-1">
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
              <div className="space-y-1">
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
              <div className="space-y-1">
                <Label htmlFor={typeId}>Entry Type</Label>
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
                  <option value="ALL">All Entries</option>
                  <option value="CREDIT">CREDIT (Recharges &amp; Refunds)</option>
                  <option value="DEBIT">DEBIT (Bookings &amp; Settlements)</option>
                </Select>
              </div>
              <div className="space-y-1">
                <Label htmlFor={searchId}>Search PNR / UTR / Note</Label>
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
              <div className="flex items-end gap-2">
                <Button type="submit" size="sm" className="flex-1">
                  <Search className="size-3.5" aria-hidden="true" />
                  Filter
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setDraftFilters(EMPTY_FILTERS);
                    setAppliedFilters(EMPTY_FILTERS);
                  }}
                >
                  Reset
                </Button>
              </div>
            </form>
          </search>
        </CardContent>
      </Card>

      {(pnrError || statementQuery.isError) && (
        <div
          role="alert"
          className="rounded-md border border-red-300 bg-red-50 px-4 py-2.5 text-xs text-red-900"
        >
          {pnrError ??
            (statementQuery.error instanceof Error
              ? statementQuery.error.message
              : 'Unable to load statement')}
        </div>
      )}

      {/* Statement Table */}
      <Card className="border-slate-200 bg-white">
        <CardHeader className="border-b border-slate-100 pb-3">
          <CardTitle className="flex items-center gap-2">
            <FileSpreadsheet className="size-4 text-slate-900" aria-hidden="true" />
            Ledger Transactions ({entries.length})
          </CardTitle>
          <CardDescription>
            Every booking debit records gross fare, commission deducted, and net wallet debit;
            cancellations record proportional net credits.
          </CardDescription>
        </CardHeader>

        <CardContent className="p-0">
          {entries.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500">
              No ledger transactions match your active filters.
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
                  Immutable double-entry ledger statement for {agent.fullName}
                </caption>
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Timestamp
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Type
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Reference / UTR
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Booking (PNR)
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Description
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Amount
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Balance After
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {entries.map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/80">
                      <td className="whitespace-nowrap px-4 py-3 align-top font-mono text-[11px] text-slate-600">
                        {new Date(entry.createdAt).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-3 align-top">
                        <Badge
                          variant={entry.type === 'CREDIT' ? 'available' : 'secondary'}
                          className="font-mono text-[10px]"
                        >
                          {entry.type}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 align-top font-mono text-[11px] font-medium text-slate-800">
                        {entry.referenceId}
                      </td>
                      <td className="px-4 py-3 align-top">
                        {entry.bookingPnr ? (
                          <div className="space-y-0.5">
                            <button
                              type="button"
                              onClick={() => void handleOpenBookingReceipt(entry.bookingPnr!)}
                              className="inline-flex items-center gap-1 rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white hover:bg-slate-800"
                            >
                              <Ticket className="size-3" aria-hidden="true" />
                              {entry.bookingPnr}
                            </button>
                            {entry.routeName && (
                              <p className="text-[10px] text-slate-500">
                                {entry.routeName}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="max-w-md px-4 py-3 align-top text-slate-700">
                        {entry.description}
                      </td>
                      <td
                        className={cn(
                          'whitespace-nowrap px-4 py-3 text-right align-top font-mono font-semibold',
                          entry.type === 'CREDIT' ? 'text-emerald-800' : 'text-slate-900',
                        )}
                      >
                        {entry.type === 'CREDIT' ? '+' : '-'}
                        {formatCurrency(entry.amount, currency)}
                      </td>
                      <td
                        className={cn(
                          'whitespace-nowrap px-4 py-3 text-right align-top font-mono font-bold',
                          Number(entry.balanceAfter) < 0
                            ? 'text-amber-800'
                            : 'text-slate-900',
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
        </CardContent>
      </Card>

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
