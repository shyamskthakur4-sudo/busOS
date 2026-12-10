'use client';

import Link from 'next/link';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import type { GdsApiKeyRecord } from '@/lib/services/gds';
import {
  formatDisplayTimestamp,
  IDENTIFIER_TAG_CLASS,
  SURFACE_CARD_CLASS,
} from '@/lib/ui-format';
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
          'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg border border-black/[0.08] bg-white px-2.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-50 hover:text-zinc-950',
          className,
        )}
      >
        {status === 'copied' ? (
          <Check className="size-3.5 text-emerald-600" aria-hidden="true" />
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
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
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

  const createDialogRef = useRef<HTMLDialogElement>(null);
  const secretDialogRef = useRef<HTMLDialogElement>(null);
  const keyNameInputId = useId();
  const keysTabId = useId();
  const docsTabId = useId();
  const keysPanelId = useId();
  const docsPanelId = useId();
  const secretTitleId = useId();
  const createTitleId = useId();

  useLayoutEffect(() => {
    const dlg = createDialogRef.current;
    if (!dlg) return;
    if (createDialogOpen) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [createDialogOpen]);

  useLayoutEffect(() => {
    const dlg = secretDialogRef.current;
    if (!dlg) return;
    if (revealedSecret) {
      if (!dlg.open) dlg.showModal();
    } else if (dlg.open) {
      dlg.close();
    }
  }, [revealedSecret]);

  useLayoutEffect(() => {
    const createDlg = createDialogRef.current;
    const secretDlg = secretDialogRef.current;
    return () => {
      createDlg?.close();
      secretDlg?.close();
      setCreateDialogOpen(false);
      setFeedback(null);
    };
  }, [operatorId]);

  const keysQuery = useQuery<GdsApiKeyRecord[]>({
    queryKey: ['gds-keys', operatorId],
    queryFn: async () => {
      const res = await fetch('/api/gds/keys', { cache: 'no-store' });
      const data = (await res.json()) as {
        keys?: GdsApiKeyRecord[];
        error?: string;
      };
      if (!res.ok) {
        throw new Error(data.error ?? 'Failed to load API keys');
      }
      return data.keys ?? [];
    },
    initialData: initialKeys,
    staleTime: 15_000,
    refetchOnMount: false,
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
        throw new Error(data.error ?? 'Failed to create API key');
      }
      return { key: data.key, plaintextKey: data.plaintextKey };
    },
    onMutate: () => {
      setFeedback(null);
    },
    onSuccess: async (result) => {
      setNewKeyName('');
      setCreateDialogOpen(false);
      setRevealedSecret(result);
      setFeedback({
        type: 'success',
        message: `Created API key "${result.key.name}". Save it from the popup now.`,
      });
      await queryClient.invalidateQueries({ queryKey: ['gds-keys', operatorId] });
    },
    onError: (err) => {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Unable to create API key',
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
        message: `Revoked API key "${key.name}".`,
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

  const keys = keysQuery.data ?? [];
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
        title: '1. Search Trips',
        method: 'GET',
        endpoint: '/api/v1/gds/trips?from=<city>&to=<city>&date=<YYYY-MM-DD>',
        description: 'Returns matching departures with stops, fares, and available seats.',
        command: `curl -s "${originUrl}/api/v1/gds/trips?from=Bengaluru&to=Hyderabad&date=2026-12-09" \\
  -H "x-api-key: YOUR_GDS_API_KEY"`,
      },
      {
        id: 'trip-availability',
        title: '2. Seat Availability',
        method: 'GET',
        endpoint:
          '/api/v1/gds/trips/[tripId]/availability?from_stop_index=0&to_stop_index=2',
        description: 'Returns live seat map, gender restrictions, and per-seat fares.',
        command: `curl -s "${originUrl}/api/v1/gds/trips/<TRIP_ID>/availability?from_stop_index=0&to_stop_index=2" \\
  -H "x-api-key: YOUR_GDS_API_KEY"`,
      },
      {
        id: 'acquire-locks',
        title: '3. Hold Seats (5-Min TTL)',
        method: 'POST',
        endpoint: '/api/v1/gds/trips/[tripId]/locks',
        description: 'Places a 5-minute seat hold. Requires Idempotency-Key header.',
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
        title: '4. Confirm Booking',
        method: 'POST',
        endpoint: '/api/v1/gds/bookings',
        description: 'Confirms held seats and returns a PNR and fare breakdown.',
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
        title: '5. Cancel Booking',
        method: 'POST',
        endpoint: '/api/v1/gds/bookings/[pnr]/cancel',
        description: 'Cancels full or partial seats by PNR and issues a refund.',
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
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
            GDS &amp; Storefront
          </h1>
          <p className="mt-0.5 text-xs text-zinc-500">
            Direct booking website and distribution partner API keys for {operatorName}.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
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
          <Button
            type="button"
            onClick={() => {
              setNewKeyName('');
              setCreateDialogOpen(true);
            }}
          >
            <Plus className="size-4" aria-hidden="true" />
            New API Key
          </Button>
        </div>
      </div>

      {/* Storefront Links Surface */}
      <section className={SURFACE_CARD_CLASS}>
        <div className="divide-y divide-zinc-100">
          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-zinc-500">Direct Booking Website</p>
              <p className="mt-0.5 truncate text-xs font-semibold text-zinc-950">
                {liveStorefrontUrl}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <CopySnippetButton
                text={liveStorefrontUrl}
                label="Copy direct storefront URL"
              />
              <Button asChild variant="outline" size="sm">
                <Link href={storefrontPath} target="_blank" rel="noopener noreferrer">
                  Open Site
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
            <div className="min-w-0">
              <p className="text-xs font-medium text-zinc-500">
                Custom Domain &amp; Ticket Lookup
              </p>
              <p className="mt-0.5 truncate text-xs font-semibold text-zinc-950">
                {subdomainPreviewUrl}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <CopySnippetButton
                text={subdomainPreviewUrl}
                label="Copy custom domain URL"
              />
              <Button asChild variant="ghost" size="sm">
                <Link href={ticketPath} target="_blank" rel="noopener noreferrer">
                  Ticket Lookup
                  <ExternalLink className="size-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </div>
          </div>
        </div>
      </section>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={cn(
            'flex items-center gap-2 rounded-xl px-4 py-3 text-xs font-medium',
            feedback.type === 'error'
              ? 'bg-red-50 text-red-900'
              : 'bg-emerald-50 text-emerald-900',
          )}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="size-4 shrink-0 text-red-600" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="size-4 shrink-0 text-emerald-600" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Tabs */}
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="GDS sections"
          className="inline-flex items-center rounded-lg bg-zinc-100/90 p-1"
        >
          <button
            type="button"
            role="tab"
            id={keysTabId}
            aria-selected={activeTab === 'keys'}
            onClick={() => setActiveTab('keys')}
            className={cn(
              'inline-flex h-7 cursor-pointer items-center gap-2 rounded-md px-3 text-xs font-medium transition-all tabular-nums',
              activeTab === 'keys'
                ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'text-zinc-600 hover:text-zinc-950',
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
              'inline-flex h-7 cursor-pointer items-center gap-2 rounded-md px-3 text-xs font-medium transition-all',
              activeTab === 'docs'
                ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'text-zinc-600 hover:text-zinc-950',
            )}
          >
            <Terminal className="size-3.5" aria-hidden="true" />
            API Reference
          </button>
        </div>

        {/* Panel 1: API Keys */}
        <div
          role="tabpanel"
          id={keysPanelId}
          aria-labelledby={keysTabId}
          hidden={activeTab !== 'keys'}
        >
          <div className={cn(SURFACE_CARD_CLASS, 'overflow-hidden')}>
            {keys.length === 0 ? (
              <div className="px-6 py-14 text-center">
                <p className="text-sm font-medium text-zinc-950">No API keys yet</p>
                <p className="mt-1 text-xs text-zinc-500">
                  Create a partner API key to connect aggregators and distribution partners.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <caption className="visually-hidden">
                    Partner API keys for {operatorName}
                  </caption>
                  <thead className="border-b border-zinc-100 text-zinc-500">
                    <tr>
                      <th scope="col" className="px-6 py-3.5 font-medium">
                        Partner Name
                      </th>
                      <th scope="col" className="px-4 py-3.5 font-medium">
                        Prefix
                      </th>
                      <th scope="col" className="px-4 py-3.5 font-medium">
                        Status
                      </th>
                      <th scope="col" className="px-4 py-3.5 font-medium">
                        Last Used
                      </th>
                      <th scope="col" className="px-4 py-3.5 font-medium">
                        Created
                      </th>
                      <th scope="col" className="px-6 py-3.5 text-right font-medium">
                        Action
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {keys.map((keyItem) => (
                      <tr key={keyItem.id} className="hover:bg-zinc-50/70">
                        <td className="px-6 py-4 font-semibold text-zinc-950">
                          {keyItem.name}
                        </td>
                        <td className="px-4 py-4">
                          <span className={IDENTIFIER_TAG_CLASS}>
                            {keyItem.keyPrefix}••••••••
                          </span>
                        </td>
                        <td className="px-4 py-4">
                          <Badge dot variant={keyItem.isActive ? 'available' : 'destructive'}>
                            {keyItem.isActive ? 'Active' : 'Revoked'}
                          </Badge>
                        </td>
                        <td className="px-4 py-4 text-zinc-500 tabular-nums">
                          {keyItem.lastUsedAt
                            ? formatDisplayTimestamp(keyItem.lastUsedAt)
                            : 'Never'}
                        </td>
                        <td className="px-4 py-4 text-zinc-500 tabular-nums">
                          {formatDisplayTimestamp(keyItem.createdAt)}
                        </td>
                        <td className="px-6 py-4 text-right">
                          {keyItem.isActive ? (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={revokeKeyMutation.isPending}
                              onClick={() => revokeKeyMutation.mutate(keyItem.id)}
                              className="text-red-600 hover:bg-red-50 hover:text-red-700"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                              Revoke
                            </Button>
                          ) : (
                            <span className="text-[11px] text-zinc-400">Revoked</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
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
            {curlExamples.map((ex) => (
              <div
                key={ex.id}
                className={cn(SURFACE_CARD_CLASS, 'space-y-3 p-6')}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Badge variant={ex.method === 'GET' ? 'secondary' : 'default'}>
                        {ex.method}
                      </Badge>
                      <h2 className="text-sm font-semibold tracking-[-0.01em] text-zinc-950">
                        {ex.title}
                      </h2>
                    </div>
                    <p className="mt-1 text-xs text-zinc-500">{ex.description}</p>
                    <p className="mt-1 font-mono text-[11px] text-zinc-400">
                      {ex.endpoint}
                    </p>
                  </div>
                  <CopySnippetButton
                    text={ex.command}
                    label={`Copy curl command for ${ex.title}`}
                  />
                </div>
                <pre className="overflow-x-auto rounded-xl bg-zinc-950 p-4 font-mono text-xs leading-relaxed text-zinc-100">
                  <code>{ex.command}</code>
                </pre>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Create Key Modal */}
      <dialog
        ref={createDialogRef}
        closedby="any"
        aria-labelledby={createTitleId}
        onClose={() => setCreateDialogOpen(false)}
        className="m-auto w-full max-w-md rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/35"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newKeyName.trim()) {
              setFeedback({
                type: 'error',
                message: 'Enter a partner name for the API key.',
              });
              return;
            }
            createKeyMutation.mutate();
          }}
        >
          <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
            <h1 id={createTitleId} className="text-sm font-semibold tracking-[-0.02em]">
              New API Key
            </h1>
            <button
              type="button"
              onClick={() => setCreateDialogOpen(false)}
              className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4 px-6 py-5 text-xs">
            <div className="space-y-1.5">
              <Label htmlFor={keyNameInputId}>Partner / Integration Name</Label>
              <Input
                id={keyNameInputId}
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                placeholder="e.g. RedBus Production Feed"
                maxLength={80}
                autoFocus={createDialogOpen}
                required
              />
            </div>
            <p className="text-[11px] text-zinc-500">
              You will be shown the secret key once right after creation.
            </p>
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => setCreateDialogOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={createKeyMutation.isPending}>
              {createKeyMutation.isPending ? 'Creating...' : 'Create Key'}
            </Button>
          </div>
        </form>
      </dialog>

      {/* One-Time Plaintext API Key Reveal Dialog */}
      <dialog
        ref={secretDialogRef}
        aria-labelledby={secretTitleId}
        onClose={() => setRevealedSecret(null)}
        className="m-auto w-full max-w-lg rounded-2xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/35"
      >
        {revealedSecret && (
          <div>
            <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
              <div className="flex items-center gap-2">
                <KeyRound className="size-4 text-zinc-950" aria-hidden="true" />
                <h1 id={secretTitleId} className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
                  Save Your New API Key
                </h1>
              </div>
              <button
                type="button"
                onClick={() => setRevealedSecret(null)}
                aria-label="Close API key modal"
                className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="space-y-4 px-6 py-5 text-xs">
              <div className="flex items-start gap-2.5 rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
                <ShieldAlert
                  className="mt-0.5 size-4 shrink-0 text-amber-600"
                  aria-hidden="true"
                />
                <p>
                  This secret key is shown <strong>only once</strong>. Copy and store it
                  securely before closing this dialog.
                </p>
              </div>

              <div className="space-y-1.5">
                <p className="font-medium text-zinc-600">
                  Partner: <strong className="text-zinc-950">{revealedSecret.key.name}</strong>
                </p>
                <div className="flex items-center justify-between gap-2 rounded-xl bg-zinc-950 px-4 py-3 text-zinc-100">
                  <code className="break-all font-mono text-xs select-all">
                    {revealedSecret.plaintextKey}
                  </code>
                  <CopySnippetButton
                    text={revealedSecret.plaintextKey}
                    label="Copy secret API key"
                    className="shrink-0"
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
              <Button type="button" onClick={() => setRevealedSecret(null)} autoFocus>
                Done
              </Button>
            </div>
          </div>
        )}
      </dialog>
    </div>
  );
}
