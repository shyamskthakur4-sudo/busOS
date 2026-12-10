import { Suspense } from 'react';
import { AgentPortalHeader } from '@/components/agent/agent-portal-header';
import { resolveAgentPortalSession } from '@/lib/tenant/agent-session';

async function AgentHeaderContent() {
  const session = await resolveAgentPortalSession();
  if (session.status !== 'ready') {
    return (
      <header className="sticky top-0 z-30 border-b border-zinc-200/80 bg-white/95 px-6 py-3.5 backdrop-blur-md">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between">
          <span className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
            Agent Portal
          </span>
        </div>
      </header>
    );
  }

  return (
    <AgentPortalHeader
      key={`${session.tenant.operatorId}:${session.agent.id}`}
      operatorId={session.tenant.operatorId}
      operatorName={session.tenant.operator.name}
      currency={session.tenant.operator.settings.currency ?? 'INR'}
      activeAgent={session.agent}
      availableAgents={session.availableAgents}
      canSwitchAgent={session.canSwitchAgent}
    />
  );
}

export default function AgentLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="min-h-screen bg-[#FAFAFA] text-zinc-950 flex flex-col">
      <a
        href="#main-content"
        className="visually-hidden fixed top-3 left-3 z-50 rounded-md bg-zinc-950 px-3 py-2 text-xs font-semibold text-white shadow"
      >
        Skip to main content
      </a>

      <Suspense
        fallback={
          <header className="h-14 border-b border-zinc-200/80 bg-white px-6" />
        }
      >
        <AgentHeaderContent />
      </Suspense>

      <main id="main-content" className="mx-auto w-full max-w-[1440px] flex-1 p-6">
        {children}
      </main>
    </div>
  );
}
