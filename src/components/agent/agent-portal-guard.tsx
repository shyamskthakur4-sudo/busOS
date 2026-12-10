import Link from 'next/link';
import { ShieldAlert, Wallet } from 'lucide-react';
import { TenantSetupCard } from '@/components/dashboard/tenant-guard';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import type { AgentPortalSessionState } from '@/lib/tenant/agent-session';

export function AgentPortalGuardCard({
  session,
}: {
  session: Exclude<AgentPortalSessionState, { status: 'ready' }>;
}) {
  if (session.status === 'no_agents') {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Wallet className="size-4 text-zinc-950" aria-hidden="true" />
            No Active Agents Found
          </CardTitle>
          <CardDescription>
            {session.tenant.operator.name} has no active agent accounts yet. Add an
            agent in the dashboard to start issuing bookings.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2 pt-0">
          <Button asChild size="sm">
            <Link href="/dashboard/agents">Add Agent →</Link>
          </Button>
          <Button asChild variant="ghost" size="sm">
            <Link href="/dashboard/trips">Back to Trips</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (session.status === 'forbidden') {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <ShieldAlert className="size-4 text-red-600" aria-hidden="true" />
            Access Restricted
          </CardTitle>
          <CardDescription>{session.reason}</CardDescription>
        </CardHeader>
        <CardContent className="pt-0">
          <Button asChild variant="outline" size="sm">
            <Link href="/">← Home</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return <TenantSetupCard session={session} />;
}
