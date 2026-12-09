'use client';

import Link from 'next/link';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  Globe,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldAlert,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';
import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Badge } from '@/components/ui/badge';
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
import type { GdsApiKeyRecord } from '@/lib/services/gds';
import { cn } from '@/lib/utils';

interface GdsConsoleProps {
  operatorId: string;
  operatorName: string;
  operatorSlug: string;
  operatorDomain: string | null;
  initialKeys: GdsApiKeyRecord[];
}

function copyTextFallback(text: string): boolean {
  const previousFocus = document.activeElement as HTMLElement | null;
  const field = document.createElement('textarea');
  field.value = text;
  field.setAttribute('readonly', '');
  field.style.cssText = 'position:fixed;inset-block-start:0;opacity:0;';
  document.body.append(field);
  field.select();
  try {
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    field.remove();
    previousFocus?.focus({ preventScroll: true });
  }
}

function CopySnippetButton({
  text,
  label,
  className,
}: {
  text: string;
  label: string;
  className?: string;
}) {
  const [status, setStatus] = useState<'idle' | 'copied' | 'failed'>('idle');
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, []);

  async function handleCopy() {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
    }
    try {
      await navigator.clipboard.writeText(text);
      setStatus('copied');
    } catch {
      const ok = copyTextFallback(text);
      setStatus(ok ? 'copied' : 'failed');
    }
    timerRef.current = window.setTimeout(() => {
      setStatus('idle');
    }, 2000);
  }

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={() => void handleCopy()}
        aria-label={label}
        className={cn(
          'inline-flex min-h-8 min-w-8 items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900',
          className,
        )}
      >
        {status === 'copied' ? (
          <Check className="size-3.5 text-emerald-700" aria-hidden="true" />
        ) : (
          <Copy className="size-3.5" aria-hidden="true" />
        )}
        <span>{status === 'copied' ? 'Copied' : status === 'failed' ? 'Failed' : 'Copy'}</span>
      </button>
      <span className="visually-hidden" role="status">
        {status === 'copied' ? 'Copied' : status === 'failed' ? 'Copy failed' : ''}
      </span>
    </span>
  );
}

export function GdsConsole({
  operatorId,
  operatorName,
  operatorSlug,
  operatorDomain,
  initialKeys,
}: GdsConsoleProps) {
  const queryClient = useQueryClient();

  const [activeTab, setActiveTab] = useState<'keys' | 'docs'>('keys');
  const [newKeyName, setNewKeyName] = useState('');
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [revealedSecret, setRevealedSecret] = useState<{
    key: GdsApiKeyRecord;
    plaintextKey: string;
  } | null>(null);

  const subscribeEmpty = useCallback(() => () => {}, []);
  const originUrl = useSyncExternalStore(
    subscribeEmpty,
    () => window.location.origin,
    () => 'http://localhost:3000',
  );

  const secretDialogRef = useRef<HTMLDialogElement>(null);
  const keyNameInputId = useId();
  const keysTabId = useId();
  const docsTabId = useId();
  const keysPanelId = useId();
  const docsPanelId = useId();
  const secretTitleId = useId();

  useLayoutEffect(() => {
    const dlg = secretDialogRef.current;
    if (!dlg) return;
    if (revealedSecret) {
      if (!dlg.open) {
        dlg.showModal();
      }
    } else if (dlg.open) {
      dlg.close();
    }
  }, [revealedSecret]);

  useLayoutEffect(() => {
    const dlg = secretDialogRef.current;
    void queryClient.invalidateQueries({ queryKey: ['gds-keys', operatorId] });
    return () => {
      dlg?.close();
      setFeedback(null);
    };
  }, [queryClient, operatorId]);

  const keysQuery = useQuery<GdsApiKeyRecord[]>({
    queryKey: ['gds-keys', operatorId],
    queryFn: async () => {
      const res = await fetch('/api/gds/keys', { cache: 'no-store' });
      const data = (await res.json()) as {
        keys?: GdsApiKeyRecord[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to load GDS API keys');
      }
      return data.keys ?? [];
    },
    initialData: initialKeys,
    staleTime: 5_000,
  });

  const createKeyMutation = useMutation({
    mutationFn: async () => {
      const res = await fetch('/api/gds/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newKeyName.trim() }),
      });
      const data = (await res.json()) as {
        key?: GdsApiKeyRecord;
        plaintextKey?: string;
        error?: string;
      };
      if (!res.ok || !data.key || !data.plaintextKey) {
        throw new Error(data.error ?? 'Failed to generate GDS API key');
      }
      return { key: data.key, plaintextKey: data.plaintextKey };
    },
    onMutate: () => {
      setFeedback(null);
    },
    onSuccess: async (result) => {
      setNewKeyName('');
      setRevealedSecret(result);
      setFeedback({
        type: 'success',
        message: `Generated API key "${result.key.name}" (${result.key.keyPrefix}...). Copy it now from the modal.`,
      });
      await queryClient.invalidateQueries({ queryKey: ['gds-keys', operatorId] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to generate API key',
      });
    },
  });

  const revokeKeyMutation = useMutation({
    mutationFn: async (keyId: string) => {
      const res = await fetch(`/api/gds/keys/${keyId}`, {
        method: 'DELETE',
      });
      const data = (await res.json()) as {
        key?: GdsApiKeyRecord;
        error?: string;
      };
      if (!res.ok || !data.key) {
        throw new Error(data.error ?? 'Failed to revoke API key');
      }
      return data.key;
    },
    onMutate: () => {
      setFeedback(null);
    },
    onSuccess: async (key) => {
      setFeedback({
        type: 'success',
        message: `Revoked API key "${key.name}" (${key.keyPrefix}...). Subsequent requests with this key will return 401 Unauthorized.`,
      });
      await queryClient.invalidateQueries({ queryKey: ['gds-keys', operatorId] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to revoke API key',
      });
    },
  });

  const handleCloseSecretModal = useCallback(() => {
    setRevealedSecret(null);
  }, []);

  const keys = keysQuery.data ?? [];
  const activeKeysCount = keys.filter((k) => k.isActive).length;
  const revokedKeysCount = keys.filter((k) => !k.isActive).length;

  const storefrontPath = `/book/${operatorSlug}`;
  const ticketPath = `/book/${operatorSlug}/ticket`;
  const liveStorefrontUrl = `${originUrl}${storefrontPath}`;
  const subdomainPreviewUrl = operatorDomain
    ? `https://${operatorDomain}`
    : `http://${operatorSlug}.localhost:3000`;

  const curlExamples = useMemo(
    () => [
      {
        id: 'search-trips',
        title: '1. Search Scheduled Trips by City & Date',
        method: 'GET',
        endpoint: '/api/v1/gds/trips?from=<city>&to=<city>&date=<YYYY-MM-DD>',
        description:
          'Returns active route trips matching the corridor, segment stops, base/GST fares, and live segment-aware seat counts.',
        command: `curl -s "${originUrl}/api/v1/gds/trips?from=Bengaluru&to=Hyderabad&date=2026-12-09" \\
  -H "x-api-key: YOUR_GDS_API_KEY"`,
      },
      {
        id: 'trip-availability',
        title: '2. Inspect Segment Seat Map & Ladies-Only Flags',
        method: 'GET',
        endpoint:
          '/api/v1/gds/trips/[tripId]/availability?from_stop_index=0&to_stop_index=2',
        description:
          'Computes live occupancy over [from_stop_index, to_stop_index) with explicit ladies_only / male_only flags and per-seat GST fares.',
        command: `curl -s "${originUrl}/api/v1/gds/trips/<TRIP_ID>/availability?from_stop_index=0&to_stop_index=2" \\
  -H "x-api-key: YOUR_GDS_API_KEY"`,
      },
      {
        id: 'acquire-locks',
        title: '3. Acquire 5-Minute TTL Seat Locks (Idempotent)',
        method: 'POST',
        endpoint: '/api/v1/gds/trips/[tripId]/locks',
        description:
          'Serializes on trips FOR UPDATE and acquires a 300-second seat hold. Requires Idempotency-Key header.',
        command: `curl -s -X POST "${originUrl}/api/v1/gds/trips/<TRIP_ID>/locks" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_GDS_API_KEY" \\
  -H "Idempotency-Key: lock-$(date +%s)-001" \\
  -d '{
    "seat_codes": ["L1"],
    "from_stop_index": 0,
    "to_stop_index": 2,
    "passenger_genders": { "L1": "FEMALE" }
  }'`,
      },
      {
        id: 'confirm-booking',
        title: '4. Confirm GDS Booking & Issue PNR (Idempotent)',
        method: 'POST',
        endpoint: '/api/v1/gds/bookings',
        description:
          'Confirms booking (channel = GDS_API), consumes locks, posts double-entry ledger entries, and returns PNR + fare breakdown.',
        command: `curl -s -X POST "${originUrl}/api/v1/gds/bookings" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_GDS_API_KEY" \\
  -H "Idempotency-Key: book-$(date +%s)-001" \\
  -d '{
    "trip_id": "<TRIP_ID>",
    "from_stop_index": 0,
    "to_stop_index": 2,
    "payment_mode": "ONLINE",
    "lock_ids": ["<LOCK_ID>"],
    "passengers": [
      {
        "seat_code": "L1",
        "name": "Ananya Rao",
        "age": 27,
        "gender": "FEMALE",
        "phone": "9880012345",
        "boarding_point": "Bengaluru Main Stand",
        "dropping_point": "Anantapur Main Stand"
      }
    ]
  }'`,
      },
      {
        id: 'cancel-booking',
        title: '5. Cancel Booking by PNR & Post CREDIT Refund (Idempotent)',
        method: 'POST',
        endpoint: '/api/v1/gds/bookings/[pnr]/cancel',
        description:
          'Atomically cancels full booking (or subset of seat_codes), heals Ladies adjacency, and writes a CREDIT refund entry.',
        command: `curl -s -X POST "${originUrl}/api/v1/gds/bookings/<PNR>/cancel" \\
  -H "Content-Type: application/json" \\
  -H "x-api-key: YOUR_GDS_API_KEY" \\
  -H "Idempotency-Key: cancel-$(date +%s)-001" \\
  -d '{
    "reason": "Customer requested cancellation via OTA"
  }'`,
      },
    ],
    [originUrl],
  );

  return (
    <div className="mx-auto max-w-[1440px] space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">
              GDS API Console &amp; D2C Storefront
            </h1>
            <Badge variant="available">v1 Live</Badge>
          </div>
          <p className="text-xs text-slate-600">
            Manage SHA-256 partner API keys, idempotent reservation endpoints, and{' '}
            <strong className="text-slate-900">{operatorName}</strong>&apos;s white-label consumer
            booking site.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => void keysQuery.refetch()}
            disabled={keysQuery.isFetching}
          >
            <RefreshCw
              className={cn('size-3.5', keysQuery.isFetching && 'animate-spin')}
              aria-hidden="true"
            />
            Refresh
          </Button>
        </div>
      </div>

      {/* Live D2C Storefront Banner */}
      <Card className="border-slate-200 bg-white">
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm">
            <Globe className="size-4 text-slate-900" aria-hidden="true" />
            White-Label Consumer Storefront ({operatorName})
          </CardTitle>
          <CardDescription>
            Accessible directly by slug path or via dynamic subdomain routing (
            <code className="font-mono text-slate-800">{operatorSlug}.&lt;domain&gt;</code>
            ).
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Direct Storefront URL
              </p>
              <p className="truncate font-mono text-xs font-semibold text-slate-900">
                {liveStorefrontUrl}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <CopySnippetButton
                text={liveStorefrontUrl}
                label="Copy direct storefront URL"
              />
              <Button asChild size="sm">
                <Link href={storefrontPath} target="_blank" rel="noopener noreferrer">
                  Open Storefront
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5">
            <div className="min-w-0">
              <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
                Subdomain Route &amp; Ticket Lookup
              </p>
              <p className="truncate font-mono text-xs font-semibold text-slate-900">
                {subdomainPreviewUrl}
              </p>
            </div>
            <div className="flex items-center gap-1.5">
              <CopySnippetButton
                text={subdomainPreviewUrl}
                label="Copy subdomain URL"
              />
              <Button asChild variant="outline" size="sm">
                <Link href={ticketPath} target="_blank" rel="noopener noreferrer">
                  Ticket Lookup
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Summary Strip */}
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Active GDS Keys
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-900">
              {activeKeysCount}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Revoked Keys
            </p>
            <p className="mt-1 font-mono text-2xl font-bold text-slate-600">
              {revokedKeysCount}
            </p>
          </CardContent>
        </Card>
        <Card className="border-slate-200 bg-white">
          <CardContent className="p-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
              Auth &amp; Replay Guard
            </p>
            <p className="mt-1 text-xs font-semibold text-emerald-800">
              SHA-256 Hash · 24h Idempotency
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Feedback Banner */}
      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-start gap-2 rounded-lg border px-4 py-3 text-xs',
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900',
          )}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="mt-0.5 size-4 shrink-0 text-red-700" aria-hidden="true" />
          ) : (
            <CheckCircle2
              className="mt-0.5 size-4 shrink-0 text-emerald-700"
              aria-hidden="true"
            />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Accessible Tabs */}
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="GDS Console sections"
          className="flex border-b border-slate-200"
        >
          <button
            type="button"
            role="tab"
            id={keysTabId}
            aria-selected={activeTab === 'keys'}
            onClick={() => setActiveTab('keys')}
            className={cn(
              'relative inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold transition-colors',
              activeTab === 'keys'
                ? 'border-b-2 border-slate-900 text-slate-900'
                : 'text-slate-500 hover:text-slate-900',
            )}
          >
            <KeyRound className="size-3.5" aria-hidden="true" />
            API Keys ({keys.length})
          </button>

          <button
            type="button"
            role="tab"
            id={docsTabId}
            aria-selected={activeTab === 'docs'}
            onClick={() => setActiveTab('docs')}
            className={cn(
              'relative inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold transition-colors',
              activeTab === 'docs'
                ? 'border-b-2 border-slate-900 text-slate-900'
                : 'text-slate-500 hover:text-slate-900',
            )}
          >
            <Terminal className="size-3.5" aria-hidden="true" />
            Quick-Start API Reference
          </button>
        </div>

        {/* Panel 1: API Keys */}
        <div
          role="tabpanel"
          id={keysPanelId}
          aria-labelledby={keysTabId}
          hidden={activeTab !== 'keys'}
        >
          <div className="space-y-4">
            {/* Generate Key Card */}
            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-sm">Generate GDS Partner API Key</CardTitle>
                <CardDescription>
                  Plaintext keys are shown <strong>only once</strong> upon creation. BusOS stores
                  only a salted-free SHA-256 hash in{' '}
                  <code className="font-mono">gds_api_keys</code>.
                </CardDescription>
              </CardHeader>
              <CardContent>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!newKeyName.trim()) {
                      setFeedback({
                        type: 'error',
                        message: 'Enter a partner or integration name for the API key.',
                      });
                      return;
                    }
                    createKeyMutation.mutate();
                  }}
                  className="flex flex-col gap-3 sm:flex-row sm:items-end"
                >
                  <div className="flex-1 space-y-1.5">
                    <Label htmlFor={keyNameInputId}>Key Label / Partner Name</Label>
                    <Input
                      id={keyNameInputId}
                      value={newKeyName}
                      onChange={(e) => setNewKeyName(e.target.value)}
                      placeholder="e.g. RedBus OTA Production Feed"
                      maxLength={80}
                      required
                    />
                  </div>
                  <Button
                    type="submit"
                    disabled={createKeyMutation.isPending}
                    className="sm:w-auto"
                  >
                    <Plus className="size-4" aria-hidden="true" />
                    {createKeyMutation.isPending
                      ? 'Generating Key...'
                      : 'Generate API Key'}
                  </Button>
                </form>
              </CardContent>
            </Card>

            {/* Keys Directory Table */}
            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-sm">Registered GDS Keys</CardTitle>
                <CardDescription>
                  Keys are strictly scoped to <strong>{operatorName}</strong> under PostgreSQL RLS.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-0">
                {keys.length === 0 ? (
                  <div className="px-6 py-10 text-center text-xs text-slate-500">
                    No GDS API keys generated yet. Create your first key above to test{' '}
                    <code className="font-mono">/api/v1/gds/*</code>.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <caption className="visually-hidden">
                        GDS API keys for {operatorName}
                      </caption>
                      <thead className="border-y border-slate-200 bg-slate-50 text-slate-600">
                        <tr>
                          <th scope="col" className="px-5 py-2.5 font-semibold">
                            Partner / Label
                          </th>
                          <th scope="col" className="px-5 py-2.5 font-semibold">
                            Key Prefix
                          </th>
                          <th scope="col" className="px-5 py-2.5 font-semibold">
                            Status
                          </th>
                          <th scope="col" className="px-5 py-2.5 font-semibold">
                            Last Used
                          </th>
                          <th scope="col" className="px-5 py-2.5 font-semibold">
                            Created
                          </th>
                          <th scope="col" className="px-5 py-2.5 text-right font-semibold">
                            Action
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {keys.map((keyItem) => (
                          <tr key={keyItem.id} className="bg-white">
                            <td className="px-5 py-3 font-medium text-slate-900">
                              {keyItem.name}
                            </td>
                            <td className="px-5 py-3 font-mono text-slate-700">
                              <code className="rounded bg-slate-100 px-2 py-0.5">
                                {keyItem.keyPrefix}••••••••
                              </code>
                            </td>
                            <td className="px-5 py-3">
                              <Badge
                                variant={keyItem.isActive ? 'available' : 'destructive'}
                              >
                                {keyItem.isActive ? 'Active' : 'Revoked'}
                              </Badge>
                            </td>
                            <td className="px-5 py-3 font-mono text-slate-600">
                              {keyItem.lastUsedAt
                                ? new Date(keyItem.lastUsedAt).toLocaleString('en-IN')
                                : 'Never used'}
                            </td>
                            <td className="px-5 py-3 font-mono text-slate-600">
                              {new Date(keyItem.createdAt).toLocaleString('en-IN')}
                            </td>
                            <td className="px-5 py-3 text-right">
                              {keyItem.isActive ? (
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={revokeKeyMutation.isPending}
                                  onClick={() => revokeKeyMutation.mutate(keyItem.id)}
                                  className="border-red-200 text-red-700 hover:bg-red-50 hover:text-red-900"
                                >
                                  <Trash2 className="size-3.5" aria-hidden="true" />
                                  Revoke
                                </Button>
                              ) : (
                                <span className="text-[11px] text-slate-400">
                                  Revoked
                                </span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        </div>

        {/* Panel 2: Quick-Start API Reference */}
        <div
          role="tabpanel"
          id={docsPanelId}
          aria-labelledby={docsTabId}
          hidden={activeTab !== 'docs'}
        >
          <div className="space-y-4">
            <Card className="border-slate-200 bg-white">
              <CardHeader>
                <CardTitle className="text-sm">
                  Authentication &amp; Idempotency Contract
                </CardTitle>
                <CardDescription>
                  All v1 GDS endpoints require{' '}
                  <code className="font-mono text-slate-900">x-api-key</code>. Mutating
                  endpoints require{' '}
                  <code className="font-mono text-slate-900">Idempotency-Key</code>.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-3 text-xs sm:grid-cols-3">
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                  <p className="font-semibold text-slate-900">401 Unauthorized</p>
                  <p className="mt-1 text-slate-600">
                    Returned when <code className="font-mono">x-api-key</code> is missing,
                    unknown, or revoked.
                  </p>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                  <p className="font-semibold text-slate-900">Idempotent Replay</p>
                  <p className="mt-1 text-slate-600">
                    Retrying the exact same <code className="font-mono">Idempotency-Key</code> +
                    payload returns the original response with{' '}
                    <code className="font-mono">X-Idempotency-Replayed: true</code>.
                  </p>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50 p-3">
                  <p className="font-semibold text-slate-900">409 Conflict</p>
                  <p className="mt-1 text-slate-600">
                    Returned when reusing an <code className="font-mono">Idempotency-Key</code>{' '}
                    with a different payload, or on seat/lock conflicts.
                  </p>
                </div>
              </CardContent>
            </Card>

            <div className="space-y-3">
              {curlExamples.map((ex) => (
                <Card key={ex.id} className="border-slate-200 bg-white">
                  <CardHeader className="pb-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <CardTitle className="flex items-center gap-2 text-sm">
                          <Badge
                            variant={ex.method === 'GET' ? 'secondary' : 'default'}
                            className="font-mono text-[10px]"
                          >
                            {ex.method}
                          </Badge>
                          <span>{ex.title}</span>
                        </CardTitle>
                        <CardDescription className="mt-1">
                          {ex.description}
                        </CardDescription>
                      </div>
                      <CopySnippetButton
                        text={ex.command}
                        label={`Copy curl command for ${ex.title}`}
                      />
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-2">
                    <p className="font-mono text-[11px] text-slate-500">{ex.endpoint}</p>
                    <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-slate-100">
                      <code>{ex.command}</code>
                    </pre>
                  </CardContent>
                </Card>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Native One-Time Plaintext API Key Reveal Dialog */}
      <dialog
        ref={secretDialogRef}
        aria-labelledby={secretTitleId}
        onClose={handleCloseSecretModal}
        className="m-auto w-full max-w-lg rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-2xl backdrop:bg-slate-950/40"
      >
        {revealedSecret && (
          <div>
            <div className="flex items-start justify-between border-b border-slate-200 bg-slate-50 px-5 py-4">
              <div className="flex items-center gap-2">
                <KeyRound className="size-4 text-slate-900" aria-hidden="true" />
                <h1 id={secretTitleId} className="text-sm font-semibold text-slate-900">
                  Save Your New GDS API Key
                </h1>
              </div>
              <button
                type="button"
                onClick={handleCloseSecretModal}
                aria-label="Close API key modal"
                className="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 px-5 py-4 text-xs">
              <div className="flex items-start gap-2.5 rounded-md border border-amber-300 bg-amber-50 px-3.5 py-3 text-amber-950">
                <ShieldAlert
                  className="mt-0.5 size-4 shrink-0 text-amber-700"
                  aria-hidden="true"
                />
                <p>
                  This secret key is displayed <strong>once</strong>. BusOS stores only its
                  SHA-256 hash and cannot recover it later.
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="font-medium text-slate-700">
                  Partner Label: <strong className="text-slate-900">{revealedSecret.key.name}</strong>
                </p>
                <div className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-950 px-3.5 py-3 text-slate-100">
                  <code className="break-all font-mono text-xs select-all">
                    {revealedSecret.plaintextKey}
                  </code>
                  <CopySnippetButton
                    text={revealedSecret.plaintextKey}
                    label="Copy secret GDS API key"
                    className="shrink-0"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-slate-200 bg-slate-50 px-5 py-3">
              <Button type="button" onClick={handleCloseSecretModal} autoFocus>
                I Have Saved This Key
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
