import { Suspense } from 'react';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { CoachLayoutBuilder } from '@/components/layouts/coach-layout-builder';
import { listCoachLayouts } from '@/lib/services/coach-layouts';
import { resolveTenantSession } from '@/lib/tenant/session';

async function LayoutsPageContent() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
  }

  const layouts = await listCoachLayouts({
    operatorId: session.operatorId,
    userId: session.userId,
    userRole: session.userRole,
  });

  return (
    <CoachLayoutBuilder
      key={session.operatorId}
      operatorName={session.operator.name}
      initialLayouts={layouts}
    />
  );
}

export default function CoachLayoutsPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-10 w-72 animate-pulse rounded bg-slate-200" />
          <div className="h-14 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="grid grid-cols-1 gap-4 xl:grid-cols-[260px_minmax(0,1fr)_280px]">
            <div className="h-80 animate-pulse rounded-lg border border-slate-200 bg-white" />
            <div className="h-[520px] animate-pulse rounded-lg border border-slate-200 bg-white" />
            <div className="h-80 animate-pulse rounded-lg border border-slate-200 bg-white" />
          </div>
        </div>
      }
    >
      <LayoutsPageContent />
    </Suspense>
  );
}
