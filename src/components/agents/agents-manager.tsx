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
  Wallet,
  X,
} from 'lucide-react';
import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { AgentSummaryRecord } from '@/lib/services/agents';
import { SURFACE_CARD_CLASS, toDisplayTitle } from '@/lib/ui-format';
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
        throw new Error(data.error ?? 'Failed to load agents');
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
        throw new Error(data.error ?? 'Failed to add agent');
      }
      return data.agent;
    },
    onSuccess: async (agent) => {
      createDialogRef.current?.close();
      setCreateOpen(false);
      setFeedback({
        type: 'success',
        message: `Added agent "${agent.fullName}" (${agent.commissionPct}% commission).`,
      });
      await queryClient.invalidateQueries({ queryKey: ['agents', operatorId] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to add agent',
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
        message: `Updated "${agent.fullName}".`,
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
        message: `Updated wallet by ${formatCurrency(entry?.amount ?? 0, currency)}. Balance: ${formatCurrency(data.walletBalanceAfter ?? 0, currency)}.`,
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
        ? 'Bank transfer wallet top-up'
        : 'Manual settlement adjustment',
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
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
            Agents
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500">
            Partner agencies, credit limits, and wallet balances for {operatorName}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm">
            <Link href="/agent/book">Agent Portal →</Link>
          </Button>
          <Button
            type="button"
            variant="ghost"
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
          <Button type="button" onClick={openCreateModal}>
            <Plus className="size-4" aria-hidden="true" />
            Add Agent
          </Button>
        </div>
      </div>

      {/* Summary Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className={cn(SURFACE_CARD_CLASS, 'p-5')}>
          <p className="text-xs font-medium text-zinc-500">Active Agencies</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-[-0.02em] text-zinc-950 tabular-nums">
            {kpis.activeCount}
            <span className="ml-1 text-xs font-normal text-zinc-400">
              / {kpis.totalAgents}
            </span>
          </p>
        </div>

        <div className={cn(SURFACE_CARD_CLASS, 'p-5')}>
          <p className="text-xs font-medium text-zinc-500">Wallet Balance</p>
          <p
            className={cn(
              'mt-1.5 text-2xl font-semibold tracking-[-0.02em] tabular-nums',
              Number(kpis.totalWallet) < 0 ? 'text-amber-700' : 'text-zinc-950',
            )}
          >
            {formatCurrency(kpis.totalWallet, currency)}
          </p>
        </div>

        <div className={cn(SURFACE_CARD_CLASS, 'p-5')}>
          <p className="text-xs font-medium text-zinc-500">Available Credit</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-[-0.02em] text-emerald-700 tabular-nums">
            {formatCurrency(kpis.totalAvailable, currency)}
          </p>
        </div>

        <div className={cn(SURFACE_CARD_CLASS, 'p-5')}>
          <p className="text-xs font-medium text-zinc-500">Total Bookings</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-[-0.02em] text-zinc-950 tabular-nums">
            {kpis.totalBookings}
          </p>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live={feedback.type === 'error' ? 'assertive' : 'polite'}
          className={cn(
            'flex items-center justify-between gap-3 rounded-xl px-4 py-3 text-xs font-medium',
            feedback.type === 'success'
              ? 'bg-emerald-50 text-emerald-900'
              : 'bg-red-50 text-red-900',
          )}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
            ) : (
              <AlertCircle className="size-4 shrink-0 text-red-600" aria-hidden="true" />
            )}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="cursor-pointer rounded p-1 hover:bg-black/5"
            aria-label="Dismiss notification"
          >
            <X className="size-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Agents Directory Table */}
      <div className={cn(SURFACE_CARD_CLASS, 'overflow-hidden')}>
        {agents.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-zinc-950">No partner agents yet</p>
            <p className="mt-1 text-xs text-zinc-500">
              Add an agent account to set commission rates and credit limits.
            </p>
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
                Partner agents with wallet balances, credit limits, and commissions
              </caption>
              <thead className="border-b border-zinc-100 text-zinc-500">
                <tr>
                  <th scope="col" className="px-6 py-3.5 font-medium">
                    Agency
                  </th>
                  <th scope="col" className="px-4 py-3.5 font-medium">
                    Status
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Commission
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Wallet
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Credit Limit
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Available
                  </th>
                  <th scope="col" className="px-4 py-3.5 text-right font-medium">
                    Bookings
                  </th>
                  <th scope="col" className="px-6 py-3.5 text-right font-medium">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {agents.map((agent) => {
                  const balanceNum = Number(agent.walletBalance);
                  const availNum = Number(agent.availableCredit);
                  return (
                    <tr
                      key={agent.id}
                      className="transition-colors hover:bg-zinc-50/70"
                    >
                      <td className="px-6 py-4 align-middle">
                        <p className="font-semibold text-zinc-950">
                          {toDisplayTitle(agent.fullName)}
                        </p>
                        <p className="mt-0.5 text-[11px] text-zinc-500 tabular-nums">
                          {agent.phone}
                        </p>
                      </td>
                      <td className="px-4 py-4 align-middle">
                        <Badge dot variant={agent.isActive ? 'available' : 'destructive'}>
                          {agent.isActive ? 'Active' : 'Suspended'}
                        </Badge>
                      </td>
                      <td className="px-4 py-4 text-right align-middle font-medium text-zinc-700 tabular-nums">
                        {agent.commissionPct}%
                      </td>
                      <td
                        className={cn(
                          'px-4 py-4 text-right align-middle font-medium tabular-nums',
                          balanceNum < 0 ? 'text-amber-700' : 'text-zinc-950',
                        )}
                      >
                        {formatCurrency(agent.walletBalance, currency)}
                      </td>
                      <td className="px-4 py-4 text-right align-middle text-zinc-600 tabular-nums">
                        {formatCurrency(agent.creditLimit, currency)}
                      </td>
                      <td
                        className={cn(
                          'px-4 py-4 text-right align-middle font-semibold tabular-nums',
                          availNum <= 0 ? 'text-red-600' : 'text-emerald-700',
                        )}
                      >
                        {formatCurrency(agent.availableCredit, currency)}
                      </td>
                      <td className="px-4 py-4 text-right align-middle text-zinc-700 tabular-nums">
                        {agent.totalBookings}
                      </td>
                      <td className="px-6 py-4 text-right align-middle">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => openWalletModal(agent, 'CREDIT')}
                          >
                            <Wallet className="size-3.5" aria-hidden="true" />
                            Recharge
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => openEditModal(agent)}
                          >
                            <Edit3 className="size-3.5" aria-hidden="true" />
                            Edit
                          </Button>
                          <Button asChild variant="ghost" size="sm">
                            <Link href={`/dashboard/agents/${agent.id}/ledger`}>
                              <BookOpen className="size-3.5" aria-hidden="true" />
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
      </div>

      {/* Add Agent Modal */}
      <dialog
        ref={createDialogRef}
        closedby="any"
        aria-labelledby="create-agent-dialog-title"
        className="m-auto w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/35"
        onClose={() => setCreateOpen(false)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            createMutation.mutate();
          }}
        >
          <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
            <h1 id="create-agent-dialog-title" className="text-sm font-semibold tracking-[-0.02em]">
              Add Agent
            </h1>
            <button
              type="button"
              onClick={() => createDialogRef.current?.close()}
              className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4 px-6 py-5 text-xs">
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
              <Label htmlFor={createPhoneId}>Phone Number</Label>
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
                  className="tabular-nums"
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
                  className="tabular-nums"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 border-t border-zinc-100 pt-3">
              <div className="space-y-1.5">
                <Label htmlFor={createDepositId}>Opening Deposit (Optional)</Label>
                <Input
                  id={createDepositId}
                  type="text"
                  inputMode="decimal"
                  value={newInitialDeposit}
                  onChange={(e) => setNewInitialDeposit(e.target.value)}
                  className="tabular-nums"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor={createRefId}>Payment Reference</Label>
                <Input
                  id={createRefId}
                  value={newInitialRef}
                  onChange={(e) => setNewInitialRef(e.target.value)}
                  placeholder="UTR-..."
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={createActiveId}>Status</Label>
              <Select
                id={createActiveId}
                value={newIsActive ? 'ACTIVE' : 'SUSPENDED'}
                onChange={(e) => setNewIsActive(e.target.value === 'ACTIVE')}
              >
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => createDialogRef.current?.close()}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Adding...' : 'Add Agent'}
            </Button>
          </div>
        </form>
      </dialog>

      {/* Edit Agent Modal */}
      <dialog
        ref={editDialogRef}
        closedby="any"
        aria-labelledby="edit-agent-dialog-title"
        className="m-auto w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/35"
        onClose={() => setEditingAgent(null)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateMutation.mutate();
          }}
        >
          <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
            <h1 id="edit-agent-dialog-title" className="text-sm font-semibold tracking-[-0.02em]">
              Edit Agent
            </h1>
            <button
              type="button"
              onClick={() => editDialogRef.current?.close()}
              className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4 px-6 py-5 text-xs">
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
              <Label htmlFor={editPhoneId}>Phone Number</Label>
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
                  className="tabular-nums"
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
                  className="tabular-nums"
                  required
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={editActiveId}>Status</Label>
              <Select
                id={editActiveId}
                value={editIsActive ? 'ACTIVE' : 'SUSPENDED'}
                onChange={(e) => setEditIsActive(e.target.value === 'ACTIVE')}
              >
                <option value="ACTIVE">Active</option>
                <option value="SUSPENDED">Suspended</option>
              </Select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
            <Button
              type="button"
              variant="ghost"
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
        closedby="any"
        aria-labelledby="wallet-adjust-dialog-title"
        className="m-auto w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/35"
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
          <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
            <h1 id="wallet-adjust-dialog-title" className="text-sm font-semibold tracking-[-0.02em]">
              Adjust Wallet Balance
            </h1>
            <button
              type="button"
              onClick={() => walletDialogRef.current?.close()}
              className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          {walletTarget && (
            <div className="space-y-4 px-6 py-5 text-xs">
              <div className="flex items-center justify-between rounded-xl bg-zinc-50 p-3.5">
                <div>
                  <p className="font-semibold text-zinc-950">{toDisplayTitle(walletTarget.fullName)}</p>
                  <p className="text-[11px] text-zinc-500">
                    Current balance:{' '}
                    <span className="font-semibold text-zinc-950 tabular-nums">
                      {formatCurrency(walletTarget.walletBalance, currency)}
                    </span>
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[11px] text-zinc-500">Available</p>
                  <p className="font-semibold text-emerald-700 tabular-nums">
                    {formatCurrency(walletTarget.availableCredit, currency)}
                  </p>
                </div>
              </div>

              <fieldset className="space-y-1.5">
                <legend className="text-xs font-medium text-zinc-600">Action</legend>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setWalletType('CREDIT');
                      setWalletDesc('Bank transfer wallet top-up');
                    }}
                    className={cn(
                      'flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors',
                      walletType === 'CREDIT'
                        ? 'border-emerald-700 bg-emerald-700 text-white'
                        : 'border-black/[0.08] bg-white text-zinc-700 hover:bg-zinc-50',
                    )}
                  >
                    <ArrowUpCircle className="size-3.5" aria-hidden="true" />
                    Add Funds
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setWalletType('DEBIT');
                      setWalletDesc('Manual settlement adjustment');
                    }}
                    className={cn(
                      'flex h-9 cursor-pointer items-center justify-center gap-1.5 rounded-lg border text-xs font-medium transition-colors',
                      walletType === 'DEBIT'
                        ? 'border-zinc-950 bg-zinc-950 text-white'
                        : 'border-black/[0.08] bg-white text-zinc-700 hover:bg-zinc-50',
                    )}
                  >
                    <ArrowDownCircle className="size-3.5" aria-hidden="true" />
                    Deduct Funds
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
                  className="tabular-nums"
                  autoFocus
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={walletRefId}>Payment Reference</Label>
                <Input
                  id={walletRefId}
                  value={walletRef}
                  onChange={(e) => setWalletRef(e.target.value)}
                  placeholder="UTR-HDFC-99881122"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={walletDescId}>Note</Label>
                <Input
                  id={walletDescId}
                  value={walletDesc}
                  onChange={(e) => setWalletDesc(e.target.value)}
                  placeholder="Bank transfer received"
                  required
                />
              </div>

              {walletPreviewAfter && (
                <div
                  className={cn(
                    'flex items-center justify-between rounded-xl px-3.5 py-2.5 text-xs',
                    walletPreviewAfter.exceedsLimit
                      ? 'bg-red-50 text-red-900'
                      : 'bg-zinc-50 text-zinc-700',
                  )}
                >
                  <span>New Balance</span>
                  <span className="font-semibold tabular-nums">
                    {formatCurrency(walletPreviewAfter.balanceAfter, currency)}
                  </span>
                </div>
              )}

              {walletModalError && (
                <p
                  role="alert"
                  className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700"
                >
                  {walletModalError}
                </p>
              )}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
            <Button
              type="button"
              variant="ghost"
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
                ? 'Saving...'
                : walletType === 'CREDIT'
                  ? 'Add Funds'
                  : 'Deduct Funds'}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
