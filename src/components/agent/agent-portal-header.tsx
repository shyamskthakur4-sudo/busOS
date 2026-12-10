'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { ArrowLeft, BriefcaseBusiness } from 'lucide-react';
import { useId, useState, useTransition } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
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
    <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <div className="flex flex-wrap items-center gap-5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex size-8 items-center justify-center rounded-lg bg-zinc-950 text-white shadow-xs">
              <BriefcaseBusiness className="size-4" aria-hidden="true" />
            </span>
            <div>
              <p className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
                Agent Portal
              </p>
              <p className="text-[11px] text-zinc-500">{operatorName}</p>
            </div>
          </div>

          <nav aria-label="Agent portal navigation" className="flex items-center gap-1">
            <Link
              href="/agent/book"
              aria-current={pathname.startsWith('/agent/book') ? 'page' : undefined}
              className={cn(
                'inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium transition-colors',
                pathname.startsWith('/agent/book')
                  ? 'bg-zinc-100 font-semibold text-zinc-950'
                  : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950',
              )}
            >
              Book Seats
            </Link>
            <Link
              href="/agent/ledger"
              aria-current={pathname.startsWith('/agent/ledger') ? 'page' : undefined}
              className={cn(
                'inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium transition-colors',
                pathname.startsWith('/agent/ledger')
                  ? 'bg-zinc-100 font-semibold text-zinc-950'
                  : 'text-zinc-600 hover:bg-zinc-50 hover:text-zinc-950',
              )}
            >
              Statement
            </Link>
          </nav>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs">
          <div className="hidden items-center gap-3 text-zinc-500 sm:flex tabular-nums">
            <span>
              Available{' '}
              <strong className="font-semibold text-emerald-700 tabular-nums">
                {formatCurrency(liveAgent.availableCredit, currency)}
              </strong>
            </span>
            <span className="text-zinc-300">·</span>
            <span className="tabular-nums">{liveAgent.commissionPct}% comm</span>
          </div>

          {canSwitchAgent && availableAgents.length > 0 ? (
            <div className="flex items-center">
              <label htmlFor={agentSelectId} className="visually-hidden">
                Switch active agent
              </label>
              <Select
                id={agentSelectId}
                value={liveAgent.id}
                onChange={(e) => handleSwitchAgent(e.target.value)}
                disabled={isPending}
                className="h-8 w-44 border-black/[0.08] bg-zinc-50/70 text-xs font-medium sm:w-48"
              >
                {availableAgents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.fullName}
                  </option>
                ))}
              </Select>
            </div>
          ) : (
            <span className="font-medium text-zinc-950">{liveAgent.fullName}</span>
          )}

          {canSwitchAgent && (
            <Link
              href="/dashboard/agents"
              className="inline-flex h-8 items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-950"
            >
              <ArrowLeft className="size-3.5" aria-hidden="true" />
              Dashboard
            </Link>
          )}

          {switchError && (
            <span role="alert" className="text-xs font-medium text-red-600">
              {switchError}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
