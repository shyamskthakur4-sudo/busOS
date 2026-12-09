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
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Wallet className="size-4 text-slate-900" aria-hidden="true" />
            No Active B2B Agents Provisioned
          </CardTitle>
          <CardDescription>
            Operator <strong>{session.tenant.operator.name}</strong> has no active{' '}
            <code className="font-mono">AGENT</code> accounts yet. Create an agent account
            with a credit limit and commission rate to use the B2B Agent Portal.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          <Button asChild size="sm">
            <Link href="/dashboard/agents">Provision B2B Agent →</Link>
          </Button>
          <Button asChild variant="outline" size="sm">
            <Link href="/dashboard/trips">← Back to Operations</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  if (session.status === 'forbidden') {
    return (
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldAlert className="size-4 text-red-700" aria-hidden="true" />
            B2B Agent Access Restricted
          </CardTitle>
          <CardDescription>{session.reason}</CardDescription>
        </CardHeader>
        <CardContent>
          <Button asChild variant="outline" size="sm">
            <Link href="/">← Home</Link>
          </Button>
        </CardContent>
      </Card>
    );
  }

  return <TenantSetupCard session={session} />;
}
