import { Suspense } from 'react';
import { AgentPortalGuardCard } from '@/components/agent/agent-portal-guard';
import { AgentSelfLedger } from '@/components/agent/agent-self-ledger';
import { getAgentLedgerStatement, searchBookings } from '@/lib/services';
import { resolveAgentPortalSession } from '@/lib/tenant/agent-session';

async function AgentSelfLedgerContent() {
  const agentSession = await resolveAgentPortalSession();
  if (agentSession.status !== 'ready') {
    return <AgentPortalGuardCard session={agentSession} />;
  }

  const { tenant, agent } = agentSession;
  const [statement, bookings] = await Promise.all([
    getAgentLedgerStatement({
      operatorId: tenant.operatorId,
      agentId: agent.id,
      userId: agent.id,
      userRole: 'AGENT',
    }),
    searchBookings({
      operatorId: tenant.operatorId,
      bookedByUserId: agent.id,
      query: { limit: 50 },
      userId: agent.id,
      userRole: 'AGENT',
    }),
  ]);

  return (
    <AgentSelfLedger
      key={`${tenant.operatorId}:${agent.id}`}
      operatorId={tenant.operatorId}
      operatorName={tenant.operator.name}
      operatorGstNumber={tenant.operator.gstNumber}
      currency={tenant.operator.settings.currency ?? 'INR'}
      agentId={agent.id}
      initialStatement={statement}
      initialBookings={bookings}
    />
  );
}

export default function AgentLedgerPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-6xl space-y-6">
          <div className="h-24 animate-pulse rounded-xl border border-black/[0.06] bg-white" />
          <div className="h-80 animate-pulse rounded-xl border border-black/[0.06] bg-white" />
        </div>
      }
    >
      <AgentSelfLedgerContent />
    </Suspense>
  );
}
