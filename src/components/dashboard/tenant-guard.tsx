'use client';

import { Building2, Database } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useState, useTransition } from 'react';
import { createOperatorAction } from '@/app/dashboard/actions';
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
import type { TenantSessionState } from '@/lib/tenant/session';

export function TenantSetupCard({
  session,
}: {
  session: Exclude<TenantSessionState, { status: 'ready' }>;
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [error, setError] = useState<string | null>(null);

  const nameId = useId();
  const slugId = useId();
  const gstId = useId();

  if (session.status === 'no_operators') {
    function handleSubmit(e: React.FormEvent<HTMLFormElement>) {
      e.preventDefault();
      setError(null);
      startTransition(async () => {
        const res = await createOperatorAction({
          name,
          slug,
          gstNumber: gstNumber.trim() || undefined,
        });
        if (!res.ok) {
          setError(res.error);
          return;
        }
        router.refresh();
      });
    }

    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader className="border-b border-zinc-100">
          <CardTitle className="flex items-center gap-2 text-base">
            <Building2 className="size-4 text-zinc-950" aria-hidden="true" />
            Set Up Your Bus Operator Account
          </CardTitle>
          <CardDescription>
            Create your company profile to start configuring coach layouts, routes, and
            schedules.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor={nameId}>Operator Name</Label>
              <Input
                id={nameId}
                value={name}
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  setSlug(
                    val
                      .toLowerCase()
                      .replace(/[^a-z0-9]+/g, '-')
                      .replace(/(^-|-$)/g, ''),
                  );
                }}
                placeholder="e.g. SRS Express Lines"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={slugId}>Booking Link Handle</Label>
              <Input
                id={slugId}
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                placeholder="e.g. srs-express"
                pattern="[a-z0-9-]+"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={gstId}>GST Number (Optional)</Label>
              <Input
                id={gstId}
                value={gstNumber}
                onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                placeholder="29ABCDE1234F1Z5"
              />
            </div>

            {error && (
              <p
                role="alert"
                className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {error}
              </p>
            )}

            <div className="flex justify-end">
              <Button type="submit" disabled={isPending} className="w-full sm:w-auto">
                {isPending ? 'Creating Operator...' : 'Create Operator & Continue'}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-xl">
      <CardHeader className="border-b border-zinc-100">
        <CardTitle className="flex items-center gap-2 text-base">
          <Database className="size-4 text-zinc-950" aria-hidden="true" />
          {session.status === 'db_unconfigured'
            ? 'Database Connection Required'
            : session.status === 'unauthenticated'
              ? 'Sign-In Required'
              : 'Database Connection Error'}
        </CardTitle>
        <CardDescription>
          Connect a live PostgreSQL database to manage fleet layouts, routes, and
          reservations.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs text-zinc-600">
        {session.status === 'db_unconfigured' && (
          <p>
            Configure <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-zinc-950">DATABASE_URL</code>{' '}
            in <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-zinc-950">.env.local</code>{' '}
            and run the database migrations in <code className="font-mono">HANDOFF.md</code>.
          </p>
        )}
        {session.status === 'db_error' && (
          <p className="rounded-lg bg-red-50 px-3 py-2 font-mono text-red-700">
            {session.errorMessage}
          </p>
        )}
        {session.status === 'unauthenticated' && (
          <p>Sign in with your operator account credentials to access this workspace.</p>
        )}
      </CardContent>
    </Card>
  );
}
