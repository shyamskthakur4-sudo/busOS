'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowDownCircle,
  ArrowUpCircle,
  BookOpen,
  CheckCircle2,
  Edit3,
  Plus,
  RefreshCw,
  Users,
  Wallet,
  X,
} from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
import type { AgentSummaryRecord } from '@/lib/services/agents';
import { cn, formatCurrency } from '@/lib/utils';

interface AgentsManagerProps {
  operatorId: string;
  operatorName: string;
  currency: string;
  initialAgents: AgentSummaryRecord[];
}

export function AgentsManager({
  operatorId,
  operatorName,
  currency,
  initialAgents,
}: AgentsManagerProps) {
  const queryClient = useQueryClient();

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Create Agent modal
  const createDialogRef = useRef<HTMLDialogElement>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCreditLimit, setNewCreditLimit] = useState('5000');
  const [newCommissionPct, setNewCommissionPct] = useState('8');
  const [newInitialDeposit, setNewInitialDeposit] = useState('0');
  const [newInitialRef, setNewInitialRef] = useState('');
  const [newIsActive, setNewIsActive] = useState(true);

  // Edit Agent modal
  const editDialogRef = useRef<HTMLDialogElement>(null);
  const [editingAgent, setEditingAgent] = useState<AgentSummaryRecord | null>(null);
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editCreditLimit, setEditCreditLimit] = useState('0');
  const [editCommissionPct, setEditCommissionPct] = useState('0');
  const [editIsActive, setEditIsActive] = useState(true);

  // Wallet Recharge / Adjustment modal
  const walletDialogRef = useRef<HTMLDialogElement>(null);
  const [walletTarget, setWalletTarget] = useState<AgentSummaryRecord | null>(null);
  const [walletType, setWalletType] = useState<'CREDIT' | 'DEBIT'>('CREDIT');
  const [walletAmount, setWalletAmount] = useState('');
  const [walletRef, setWalletRef] = useState('');
  const [walletDesc, setWalletDesc] = useState('');
  const [walletModalError, setWalletModalError] = useState<string | null>(null);

  const createNameId = useId();
  const createPhoneId = useId();
  const createCreditId = useId();
  const createCommId = useId();
  const createDepositId = useId();
  const createRefId = useId();
  const createActiveId = useId();

  const editNameId = useId();
  const editPhoneId = useId();
  const editCreditId = useId();
  const editCommId = useId();
  const editActiveId = useId();

  const walletAmountId = useId();
  const walletRefId = useId();
  const walletDescId = useId();

  useLayoutEffect(() => {
    const createDlg = createDialogRef.current;
    const editDlg = editDialogRef.current;
    const walletDlg = walletDialogRef.current;
    void queryClient.invalidateQueries({ queryKey: ['agents', operatorId] });
    return () => {
      createDlg?.close();
      editDlg?.close();
      walletDlg?.close();
      setFeedback(null);
    };
  }, [queryClient, operatorId]);

  const agentsQuery = useQuery<AgentSummaryRecord[]>({
    queryKey: ['agents', operatorId],
    queryFn: async () => {
      const res = await fetch('/api/agents', { cache: 'no-store' });
      const data = (await res.json()) as {
        agents?: AgentSummaryRecord[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to load B2B agents');
      }
      return data.agents ?? [];
    },
    initialData: initialAgents,
    staleTime: 5_000,
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const depositNum = Number(newInitialDeposit || '0');
      const res = await fetch('/api/agents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: newName.trim(),
          phone: newPhone.trim(),
          creditLimit: Number(newCreditLimit || '0'),
          commissionPct: Number(newCommissionPct || '0'),
          isActive: newIsActive,
          initialDeposit: depositNum > 0 ? depositNum : undefined,
          initialReferenceId: newInitialRef.trim() || undefined,
        }),
      });
      const data = (await res.json()) as {
        agent?: AgentSummaryRecord;
        error?: string;
      };
      if (!res.ok || !data.agent) {
        throw new Error(data.error ?? 'Failed to create B2B agent');
      }
      return data.agent;
    },
    onSuccess: async (agent) => {
      createDialogRef.current?.close();
      setCreateOpen(false);
      setFeedback({
        type: 'success',
        message: `Created B2B agent "${agent.fullName}" (${agent.commissionPct}% commission, ${formatCurrency(agent.creditLimit, currency)} credit limit).`,
      });
      await queryClient.invalidateQueries({ queryKey: ['agents', operatorId] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to create agent',
      });
    },
  });

  const updateMutation = useMutation({
    mutationFn: async () => {
      if (!editingAgent) throw new Error('No agent selected');
      const res = await fetch(`/api/agents/${editingAgent.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: editName.trim(),
          phone: editPhone.trim(),
          creditLimit: Number(editCreditLimit || '0'),
          commissionPct: Number(editCommissionPct || '0'),
          isActive: editIsActive,
        }),
      });
      const data = (await res.json()) as {
        agent?: AgentSummaryRecord;
        error?: string;
      };
      if (!res.ok || !data.agent) {
        throw new Error(data.error ?? 'Failed to update agent');
      }
      return data.agent;
    },
    onSuccess: async (agent) => {
      editDialogRef.current?.close();
      setEditingAgent(null);
      setFeedback({
        type: 'success',
        message: `Updated "${agent.fullName}" (${agent.isActive ? 'ACTIVE' : 'SUSPENDED'}, limit ${formatCurrency(agent.creditLimit, currency)}, comm ${agent.commissionPct}%).`,
      });
      await queryClient.invalidateQueries({ queryKey: ['agents', operatorId] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to update agent',
      });
    },
  });

  const walletMutation = useMutation({
    mutationFn: async () => {
      if (!walletTarget) throw new Error('No agent selected');
      const res = await fetch(`/api/agents/${walletTarget.id}/wallet`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          type: walletType,
          amount: Number(walletAmount),
          referenceId: walletRef.trim(),
          description: walletDesc.trim(),
        }),
      });
      const data = (await res.json()) as {
        agent?: AgentSummaryRecord;
        walletBalanceAfter?: string;
        ledgerEntry?: { referenceId: string; type: string; amount: string };
        error?: string;
      };
      if (!res.ok || !data.agent) {
        throw new Error(data.error ?? 'Wallet adjustment failed');
      }
      return data;
    },
    onSuccess: async (data) => {
      const entry = data.ledgerEntry;
      walletDialogRef.current?.close();
      setWalletTarget(null);
      setWalletModalError(null);
      setFeedback({
        type: 'success',
        message: `Posted ${entry?.type} of ${formatCurrency(entry?.amount ?? 0, currency)} (Ref: ${entry?.referenceId}). Live balance: ${formatCurrency(data.walletBalanceAfter ?? 0, currency)}.`,
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['agents', operatorId] }),
        queryClient.invalidateQueries({ queryKey: ['agent-ledger'] }),
      ]);
    },
    onError: (err) => {
      setWalletModalError(
        err instanceof Error ? err.message : 'Wallet adjustment failed',
      );
    },
  });

  function openCreateModal() {
    setFeedback(null);
    setNewName('');
    setNewPhone('');
    setNewCreditLimit('5000');
    setNewCommissionPct('8');
    setNewInitialDeposit('0');
    setNewInitialRef('');
    setNewIsActive(true);
    setCreateOpen(true);
    createDialogRef.current?.showModal();
  }

  function openEditModal(agent: AgentSummaryRecord) {
    setFeedback(null);
    setEditingAgent(agent);
    setEditName(agent.fullName);
    setEditPhone(agent.phone);
    setEditCreditLimit(agent.creditLimit);
    setEditCommissionPct(agent.commissionPct);
    setEditIsActive(agent.isActive);
    editDialogRef.current?.showModal();
  }

  function openWalletModal(agent: AgentSummaryRecord, defaultType: 'CREDIT' | 'DEBIT') {
    setFeedback(null);
    setWalletModalError(null);
    setWalletTarget(agent);
    setWalletType(defaultType);
    setWalletAmount('');
    setWalletRef('');
    setWalletDesc(
      defaultType === 'CREDIT'
        ? 'NEFT / IMPS Wallet Recharge'
        : 'Manual Settlement Deduction',
    );
    walletDialogRef.current?.showModal();
  }

  const agents = useMemo(() => agentsQuery.data ?? [], [agentsQuery.data]);

  const kpis = useMemo(() => {
    let activeCount = 0;
    let totalWalletMinor = 0;
    let totalCreditLimitMinor = 0;
    let totalBookings = 0;
    for (const a of agents) {
      if (a.isActive) activeCount += 1;
      totalWalletMinor += Math.round(Number(a.walletBalance) * 100);
      totalCreditLimitMinor += Math.round(Number(a.creditLimit) * 100);
      totalBookings += a.totalBookings;
    }
    return {
      totalAgents: agents.length,
      activeCount,
      totalWallet: (totalWalletMinor / 100).toFixed(2),
      totalCreditLimit: (totalCreditLimitMinor / 100).toFixed(2),
      totalAvailable: ((totalWalletMinor + totalCreditLimitMinor) / 100).toFixed(2),
      totalBookings,
    };
  }, [agents]);

  const walletPreviewAfter = useMemo(() => {
    if (!walletTarget) return null;
    const amt = Number(walletAmount);
    if (!Number.isFinite(amt) || amt <= 0) return null;
    const currentMinor = Math.round(Number(walletTarget.walletBalance) * 100);
    const limitMinor = Math.round(Number(walletTarget.creditLimit) * 100);
    const deltaMinor = Math.round(amt * 100);
    const nextBalanceMinor =
      walletType === 'CREDIT'
        ? currentMinor + deltaMinor
        : currentMinor - deltaMinor;
    return {
      balanceAfter: (nextBalanceMinor / 100).toFixed(2),
      availableAfter: ((nextBalanceMinor + limitMinor) / 100).toFixed(2),
      exceedsLimit: nextBalanceMinor + limitMinor < 0,
    };
  }, [walletTarget, walletAmount, walletType]);

  return (
    <div className="mx-auto max-w-[1440px] space-y-5">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-lg font-semibold tracking-tight text-slate-900">
            B2B Agents, Credit Limits &amp; Wallet Operations
          </h1>
          <p className="text-xs text-slate-500">
            Manage travel agency accounts, commission rates, atomic{' '}
            <code className="font-mono text-slate-700">ledger_entries</code> recharges,
            and live credit exposure for{' '}
            <strong className="text-slate-800">{operatorName}</strong>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button asChild variant="outline" size="sm">
            <Link href="/agent/book">Open Agent Portal →</Link>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void agentsQuery.refetch()}
            disabled={agentsQuery.isFetching}
          >
            <RefreshCw
              className={cn('size-3.5', agentsQuery.isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            Refresh
          </Button>
          <Button type="button" size="sm" onClick={openCreateModal}>
            <Plus className="size-3.5" aria-hidden="true" />
            New B2B Agent
          </Button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              B2B Partner Agencies
            </p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900">
              {kpis.activeCount}{' '}
              <span className="text-xs font-normal text-slate-500">
                / {kpis.totalAgents} active
              </span>
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Combined Wallet Balance
            </p>
            <p
              className={cn(
                'mt-1 font-mono text-xl font-bold',
                Number(kpis.totalWallet) < 0 ? 'text-amber-800' : 'text-slate-900',
              )}
            >
              {formatCurrency(kpis.totalWallet, currency)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Total Purchasing Power
            </p>
            <p className="mt-1 font-mono text-xl font-bold text-emerald-800">
              {formatCurrency(kpis.totalAvailable, currency)}
            </p>
            <p className="text-[11px] text-slate-500">
              Credit lines: {formatCurrency(kpis.totalCreditLimit, currency)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Ledger-Verified Bookings
            </p>
            <p className="mt-1 font-mono text-xl font-bold text-slate-900">
              {kpis.totalBookings}
            </p>
          </CardContent>
        </Card>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={cn(
            'flex items-center justify-between gap-3 rounded-md border px-3.5 py-2.5 text-xs',
            feedback.type === 'success'
              ? 'border-emerald-300 bg-emerald-50 text-emerald-950'
              : 'border-red-300 bg-red-50 text-red-950',
          )}
        >
          <div className="flex items-center gap-2 font-medium">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden="true" />
            ) : (
              <AlertCircle className="size-4 shrink-0 text-red-700" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="rounded p-0.5 hover:bg-black/5"
            aria-label="Dismiss notification"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Agents Directory Table */}
      <Card className="border-slate-200 bg-white">
        <CardHeader className="border-b border-slate-100 pb-3">
          <CardTitle className="flex items-center gap-2">
            <Users className="size-4 text-slate-900" aria-hidden="true" />
            Registered B2B Agents ({agents.length})
          </CardTitle>
          <CardDescription>
            Wallet balances, available purchasing power (balance + credit limit), and booking
            counts derived strictly from immutable <code className="font-mono">ledger_entries</code>.
          </CardDescription>
        </CardHeader>

        <CardContent className="p-0">
          {agents.length === 0 ? (
            <div className="px-6 py-12 text-center text-xs text-slate-500">
              <p className="font-medium text-slate-800">No B2B agents registered yet</p>
              <p className="mt-1">
                Create your first B2B agent account to configure credit limits, commission rates,
                and wallet deposits.
              </p>
              <Button type="button" size="sm" className="mt-4" onClick={openCreateModal}>
                <Plus className="size-3.5" aria-hidden="true" />
                Create First B2B Agent
              </Button>
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby="b2b-agents-table-caption"
              className="overflow-x-auto"
            >
              <table className="w-full text-left text-xs">
                <caption id="b2b-agents-table-caption" className="visually-hidden">
                  B2B agents with live wallet balance, available credit, commission rate, and bookings
                </caption>
                <thead className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Agent / Agency
                    </th>
                    <th scope="col" className="px-4 py-2.5 font-semibold">
                      Status
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Commission
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Wallet Balance
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Credit Limit
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Available Credit
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Total Bookings
                    </th>
                    <th scope="col" className="px-4 py-2.5 text-right font-semibold">
                      Operations
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {agents.map((agent) => {
                    const balanceNum = Number(agent.walletBalance);
                    const availNum = Number(agent.availableCredit);
                    return (
                      <tr key={agent.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 align-middle">
                          <p className="font-semibold text-slate-900">{agent.fullName}</p>
                          <p className="font-mono text-[11px] text-slate-500">
                            {agent.phone}
                          </p>
                        </td>
                        <td className="px-4 py-3 align-middle">
                          <Badge variant={agent.isActive ? 'available' : 'destructive'}>
                            {agent.isActive ? 'ACTIVE' : 'SUSPENDED'}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono font-semibold text-slate-900">
                          {agent.commissionPct}%
                        </td>
                        <td
                          className={cn(
                            'px-4 py-3 text-right align-middle font-mono font-semibold',
                            balanceNum < 0 ? 'text-amber-800' : 'text-slate-900',
                          )}
                        >
                          {formatCurrency(agent.walletBalance, currency)}
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono text-slate-700">
                          {formatCurrency(agent.creditLimit, currency)}
                        </td>
                        <td className="px-4 py-3 text-right align-middle">
                          <Badge
                            variant={availNum <= 0 ? 'destructive' : 'available'}
                            className="font-mono"
                          >
                            {formatCurrency(agent.availableCredit, currency)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right align-middle font-mono font-semibold text-slate-900">
                          {agent.totalBookings}
                        </td>
                        <td className="px-4 py-3 text-right align-middle">
                          <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              size="sm"
                              className="h-7 px-2.5 text-[11px]"
                              onClick={() => openWalletModal(agent, 'CREDIT')}
                            >
                              <Wallet className="size-3" aria-hidden="true" />
                              Recharge / Adjust
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              className="h-7 px-2 text-[11px]"
                              onClick={() => openEditModal(agent)}
                            >
                              <Edit3 className="size-3" aria-hidden="true" />
                              Edit
                            </Button>
                            <Button
                              asChild
                              variant="outline"
                              size="sm"
                              className="h-7 px-2.5 text-[11px]"
                            >
                              <Link href={`/dashboard/agents/${agent.id}/ledger`}>
                                <BookOpen className="size-3" aria-hidden="true" />
                                Statement
                              </Link>
                            </Button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Create B2B Agent Modal */}
      <dialog
        ref={createDialogRef}
        aria-labelledby="create-agent-dialog-title"
        closedby="any"
        className="m-auto w-full max-w-md rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40"
        onClose={() => setCreateOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h1 id="create-agent-dialog-title" className="text-sm font-semibold">
              Create B2B Agent Account
            </h1>
            <button
              type="button"
              onClick={() => createDialogRef.current?.close()}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3.5 px-5 py-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor={createNameId}>Agency / Agent Name</Label>
              <Input
                id={createNameId}
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="e.g. RedBus Partner Travels"
                autoFocus={createOpen}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={createPhoneId}>Contact Phone</Label>
              <Input
                id={createPhoneId}
                type="tel"
                inputMode="tel"
                value={newPhone}
                onChange={(e) => setNewPhone(e.target.value)}
                placeholder="9880011223"
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor={createCreditId}>Credit Limit ({currency})</Label>
                <Input
                  id={createCreditId}
                  type="text"
                  inputMode="decimal"
                  value={newCreditLimit}
                  onChange={(e) => setNewCreditLimit(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={createCommId}>Commission (%)</Label>
                <Input
                  id={createCommId}
                  type="text"
                  inputMode="decimal"
                  value={newCommissionPct}
                  onChange={(e) => setNewCommissionPct(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 rounded-md border border-slate-200 bg-slate-50 p-3">
              <div className="space-y-1">
                <Label htmlFor={createDepositId} className="text-[11px]">
                  Opening Deposit (Optional)
                </Label>
                <Input
                  id={createDepositId}
                  type="text"
                  inputMode="decimal"
                  value={newInitialDeposit}
                  onChange={(e) => setNewInitialDeposit(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor={createRefId} className="text-[11px]">
                  UTR / Reference (Optional)
                </Label>
                <Input
                  id={createRefId}
                  value={newInitialRef}
                  onChange={(e) => setNewInitialRef(e.target.value)}
                  placeholder="UTR-..."
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={createActiveId}>Account Status</Label>
              <Select
                id={createActiveId}
                value={newIsActive ? 'ACTIVE' : 'SUSPENDED'}
                onChange={(e) => setNewIsActive(e.target.value === 'ACTIVE')}
              >
                <option value="ACTIVE">ACTIVE (Can lock &amp; book seats)</option>
                <option value="SUSPENDED">SUSPENDED (Blocked from booking)</option>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => createDialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Creating...' : 'Create Agent'}
            </Button>
          </div>
        </form>
      </dialog>

      {/* Edit B2B Agent Modal */}
      <dialog
        ref={editDialogRef}
        aria-labelledby="edit-agent-dialog-title"
        closedby="any"
        className="m-auto w-full max-w-md rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40"
        onClose={() => setEditingAgent(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateMutation.mutate();
          }}
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h1 id="edit-agent-dialog-title" className="text-sm font-semibold">
              Update B2B Agent Configuration
            </h1>
            <button
              type="button"
              onClick={() => editDialogRef.current?.close()}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3.5 px-5 py-4 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor={editNameId}>Agency / Agent Name</Label>
              <Input
                id={editNameId}
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={editPhoneId}>Contact Phone</Label>
              <Input
                id={editPhoneId}
                type="tel"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                required
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor={editCreditId}>Credit Limit ({currency})</Label>
                <Input
                  id={editCreditId}
                  type="text"
                  inputMode="decimal"
                  value={editCreditLimit}
                  onChange={(e) => setEditCreditLimit(e.target.value)}
                  required
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={editCommId}>Commission (%)</Label>
                <Input
                  id={editCommId}
                  type="text"
                  inputMode="decimal"
                  value={editCommissionPct}
                  onChange={(e) => setEditCommissionPct(e.target.value)}
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={editActiveId}>Account Status</Label>
              <Select
                id={editActiveId}
                value={editIsActive ? 'ACTIVE' : 'SUSPENDED'}
                onChange={(e) => setEditIsActive(e.target.value === 'ACTIVE')}
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="SUSPENDED">SUSPENDED</option>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => editDialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Changes'}
            </Button>
          </div>
        </form>
      </dialog>

      {/* Wallet Recharge / Adjustment Modal */}
      <dialog
        ref={walletDialogRef}
        aria-labelledby="wallet-adjust-dialog-title"
        closedby="any"
        className="m-auto w-full max-w-md rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40"
        onClose={() => {
          setWalletTarget(null);
          setWalletModalError(null);
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setWalletModalError(null);
            walletMutation.mutate();
          }}
        >
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h1 id="wallet-adjust-dialog-title" className="text-sm font-semibold">
              Wallet Recharge / Settlement Adjustment
            </h1>
            <button
              type="button"
              onClick={() => walletDialogRef.current?.close()}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          {walletTarget && (
            <div className="space-y-3.5 px-5 py-4 text-xs">
              <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">
                    {walletTarget.fullName}
                  </span>
                  <span className="font-mono text-[11px] text-slate-500">
                    {walletTarget.phone}
                  </span>
                </div>
                <div className="mt-2 grid grid-cols-2 gap-2 border-t border-slate-200 pt-2">
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">
                      Current Balance
                    </p>
                    <p className="font-mono font-bold text-slate-900">
                      {formatCurrency(walletTarget.walletBalance, currency)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] uppercase tracking-wider text-slate-500">
                      Available Credit
                    </p>
                    <p className="font-mono font-bold text-emerald-800">
                      {formatCurrency(walletTarget.availableCredit, currency)}
                    </p>
                  </div>
                </div>
              </div>

              <fieldset className="space-y-1.5">
                <legend className="text-[11px] font-semibold text-slate-700">
                  Ledger Entry Type
                </legend>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWalletType('CREDIT');
                      setWalletDesc('NEFT / IMPS Wallet Recharge');
                    }}
                    className={cn(
                      'flex h-9 items-center justify-center gap-1.5 rounded-md border text-xs font-semibold transition-colors',
                      walletType === 'CREDIT'
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                    )}
                  >
                    <ArrowUpCircle className="size-3.5" aria-hidden="true" />
                    CREDIT (Recharge)
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWalletType('DEBIT');
                      setWalletDesc('Manual Settlement Deduction');
                    }}
                    className={cn(
                      'flex h-9 items-center justify-center gap-1.5 rounded-md border text-xs font-semibold transition-colors',
                      walletType === 'DEBIT'
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50',
                    )}
                  >
                    <ArrowDownCircle className="size-3.5" aria-hidden="true" />
                    DEBIT (Settlement)
                  </button>
                </div>
              </fieldset>

              <div className="space-y-1.5">
                <Label htmlFor={walletAmountId}>Amount ({currency})</Label>
                <Input
                  id={walletAmountId}
                  type="text"
                  inputMode="decimal"
                  value={walletAmount}
                  onChange={(e) => setWalletAmount(e.target.value)}
                  placeholder="5000.00"
                  autoFocus
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={walletRefId}>UTR / Bank Reference Number</Label>
                <Input
                  id={walletRefId}
                  value={walletRef}
                  onChange={(e) => setWalletRef(e.target.value)}
                  placeholder="UTR-HDFC-99881122"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={walletDescId}>Ledger Description</Label>
                <Input
                  id={walletDescId}
                  value={walletDesc}
                  onChange={(e) => setWalletDesc(e.target.value)}
                  placeholder="NEFT top-up received in Axis Bank"
                  required
                />
              </div>

              {walletPreviewAfter && (
                <div
                  className={cn(
                    'rounded-md border px-3 py-2 text-[11px]',
                    walletPreviewAfter.exceedsLimit
                      ? 'border-red-300 bg-red-50 text-red-900'
                      : 'border-slate-200 bg-slate-50 text-slate-700',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span>Projected Balance After:</span>
                    <span className="font-mono font-bold">
                      {formatCurrency(walletPreviewAfter.balanceAfter, currency)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between">
                    <span>Projected Available Credit:</span>
                    <span className="font-mono font-semibold">
                      {formatCurrency(walletPreviewAfter.availableAfter, currency)}
                    </span>
                  </div>
                </div>
              )}

              {walletModalError && (
                <p
                  role="alert"
                  className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
                >
                  {walletModalError}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => walletDialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button
              type="submit"
              size="sm"
              disabled={walletMutation.isPending}
            >
              {walletMutation.isPending
                ? 'Posting Ledger...'
                : `Post ${walletType} Entry`}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
