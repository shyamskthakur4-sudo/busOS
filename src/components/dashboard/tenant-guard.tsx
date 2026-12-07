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
      <Card className="mx-auto max-w-lg border-slate-200 bg-white">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Building2 className="size-4 text-slate-900" aria-hidden="true" />
            Initialize First Operator Tenant
          </CardTitle>
          <CardDescription>
            PostgreSQL is connected, and no operator tenants exist yet. Create a real
            tenant record in the <code className="font-mono">operators</code> table to
            begin configuring coach layouts, routes, and fares.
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
              <Label htmlFor={slugId}>Unique Slug</Label>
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
                className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800"
              >
                {error}
              </p>
            )}

            <Button type="submit" disabled={isPending} className="w-full">
              {isPending ? 'Creating Operator Tenant...' : 'Create Operator & Continue'}
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="mx-auto max-w-xl border-slate-200 bg-white">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Database className="size-4 text-slate-900" aria-hidden="true" />
          {session.status === 'db_unconfigured'
            ? 'PostgreSQL Connection Not Configured'
            : session.status === 'unauthenticated'
              ? 'Operator Authentication Required'
              : 'Database Connection Error'}
        </CardTitle>
        <CardDescription>
          BusOS Phase 2 enforces live PostgreSQL persistence and tenant Row-Level Security
          (no mock data).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3 text-xs text-slate-600">
        {session.status === 'db_unconfigured' && (
          <>
            <p>
              Set <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-900">DATABASE_URL</code>{' '}
              in <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-900">.env.local</code>{' '}
              pointing to a PostgreSQL database initialized with{' '}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-slate-900">
                supabase/migrations/0001_initial_schema.sql
              </code>
              .
            </p>
            <p className="text-slate-500">
              See <code className="font-mono">.env.example</code> and{' '}
              <code className="font-mono">HANDOFF.md</code> for role and RLS setup.
            </p>
          </>
        )}
        {session.status === 'db_error' && (
          <p className="rounded border border-red-200 bg-red-50 px-3 py-2 font-mono text-red-800">
            {session.errorMessage}
          </p>
        )}
        {session.status === 'unauthenticated' && (
          <p>
            Sign in with an operator user account containing a valid{' '}
            <code className="font-mono">operator_id</code> claim in Supabase Auth.
          </p>
        )}
      </CardContent>
    </Card>
  );
}
