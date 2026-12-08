import { Suspense } from 'react';
import { BookingsManager } from '@/components/bookings/bookings-manager';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { searchBookings } from '@/lib/services';
import { resolveTenantSession } from '@/lib/tenant/session';

async function BookingsContent() {
  const session = await resolveTenantSession();
  if (session.status !== 'ready') {
    return <TenantSetupCard session={session} />;
  }

  const bookings = await searchBookings({
    operatorId: session.operatorId,
    query: { limit: 50 },
    userId: session.userId,
    userRole: session.userRole,
  });

  return (
    <BookingsManager
      key={`${session.operatorId}:${session.userId}:${bookings.length}`}
      operatorId={session.operatorId}
      operatorName={session.operator.name}
      operatorGstNumber={session.operator.gstNumber}
      currency={session.operator.settings.currency ?? 'INR'}
      currentUserId={session.userId}
      initialBookings={bookings}
    />
  );
}

export default function BookingsDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-[1440px] space-y-4">
          <div className="h-8 w-72 animate-pulse rounded bg-slate-200" />
          <div className="h-32 animate-pulse rounded-lg border border-slate-200 bg-white" />
          <div className="h-80 animate-pulse rounded-lg border border-slate-200 bg-white" />
        </div>
      }
    >
      <BookingsContent />
    </Suspense>
  );
}
