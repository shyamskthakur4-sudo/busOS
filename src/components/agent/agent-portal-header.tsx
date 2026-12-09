'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
  ArrowLeft,
  BriefcaseBusiness,
  FileSpreadsheet,
  Ticket,
  Wallet,
} from 'lucide-react';
import { useId, useState, useTransition } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select } from '@/components/ui/select';
import type { AgentSummaryRecord } from '@/lib/services/agents';
import { cn, formatCurrency } from '@/lib/utils';

interface AgentPortalHeaderProps {
  operatorId: string;
  operatorName: string;
  currency: string;
  activeAgent: AgentSummaryRecord;
  availableAgents: AgentSummaryRecord[];
  canSwitchAgent: boolean;
}

export function AgentPortalHeader({
  operatorId,
  operatorName,
  currency,
  activeAgent,
  availableAgents,
  canSwitchAgent,
}: AgentPortalHeaderProps) {
  const pathname = usePathname();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [isPending, startTransition] = useTransition();
  const [switchError, setSwitchError] = useState<string | null>(null);
  const agentSelectId = useId();

  const agentProfileQuery = useQuery<AgentSummaryRecord>({
    queryKey: ['agent-profile', operatorId, activeAgent.id],
    queryFn: async () => {
      const res = await fetch('/api/agent/profile', { cache: 'no-store' });
      const data = (await res.json()) as {
        agent?: AgentSummaryRecord;
        error?: string;
      };
      if (!res.ok || !data.agent) {
        throw new Error(data.error ?? 'Failed to refresh agent profile');
      }
      return data.agent;
    },
    initialData: activeAgent,
    staleTime: 5_000,
  });

  const liveAgent = agentProfileQuery.data ?? activeAgent;

  function handleSwitchAgent(nextAgentId: string) {
    if (!nextAgentId || nextAgentId === liveAgent.id) return;
    setSwitchError(null);
    startTransition(async () => {
      const res = await fetch('/api/agent/switch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ agentId: nextAgentId }),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setSwitchError(data.error ?? 'Failed to switch agent');
        return;
      }
      await queryClient.invalidateQueries({ queryKey: ['agent-profile'] });
      router.refresh();
    });
  }

  return (
    <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur-xs">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-slate-900 text-xs font-bold text-white">
              <BriefcaseBusiness className="size-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold tracking-tight text-slate-900">
                BusOS B2B Agent Portal
              </p>
              <p className="text-[11px] text-slate-500">{operatorName}</p>
            </div>
          </div>

          <nav aria-label="Agent portal navigation" className="flex items-center gap-1.5">
            <Link
              href="/agent/book"
              aria-current={pathname.startsWith('/agent/book') ? 'page' : undefined}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors',
                pathname.startsWith('/agent/book')
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              <Ticket className="size-3.5" aria-hidden="true" />
              Book Seats
            </Link>
            <Link
              href="/agent/ledger"
              aria-current={pathname.startsWith('/agent/ledger') ? 'page' : undefined}
              className={cn(
                'inline-flex h-8 items-center gap-1.5 rounded-md border px-3 text-xs font-semibold transition-colors',
                pathname.startsWith('/agent/ledger')
                  ? 'border-slate-900 bg-slate-900 text-white'
                  : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50',
              )}
            >
              <FileSpreadsheet className="size-3.5" aria-hidden="true" />
              My Wallet &amp; Ledger
            </Link>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-wrap items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs">
            <Wallet className="size-3.5 text-slate-600" aria-hidden="true" />
            <span className="text-slate-500">Balance:</span>
            <span
              className={cn(
                'font-mono font-bold',
                Number(liveAgent.walletBalance) < 0
                  ? 'text-amber-800'
                  : 'text-slate-900',
              )}
            >
              {formatCurrency(liveAgent.walletBalance, currency)}
            </span>
            <span className="text-slate-300">|</span>
            <span className="text-slate-500">Avail Credit:</span>
            <Badge variant="available" className="font-mono text-[11px]">
              {formatCurrency(liveAgent.availableCredit, currency)}
            </Badge>
            <Badge variant="outline" className="font-mono text-[10px]">
              Comm {liveAgent.commissionPct}%
            </Badge>
          </div>

          {canSwitchAgent && availableAgents.length > 0 ? (
            <div className="flex items-center gap-1.5">
              <label htmlFor={agentSelectId} className="visually-hidden">
                Switch active B2B agent context
              </label>
              <Select
                id={agentSelectId}
                value={liveAgent.id}
                onChange={(e) => handleSwitchAgent(e.target.value)}
                disabled={isPending}
                className="h-8 w-48 text-xs"
              >
                {availableAgents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName} ({a.commissionPct}%)
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <Badge variant="secondary" className="font-mono text-[11px]">
              {liveAgent.fullName}
            </Badge>
          )}

          {canSwitchAgent && (
            <Button asChild variant="outline" size="sm" className="h-8 text-xs">
              <Link href="/dashboard/agents">
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Admin
              </Link>
            </Button>
          )}

          {switchError && (
            <span role="alert" className="text-xs font-medium text-red-700">
              {switchError}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
