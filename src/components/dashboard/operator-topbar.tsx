'use client';

import { Building2, Plus, RefreshCw, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useLayoutEffect, useRef, useState, useTransition } from 'react';
import {
  createOperatorAction,
  switchActiveOperatorAction,
} from '@/app/dashboard/actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { OperatorRecord } from '@/lib/services/operators';

interface OperatorTopBarControlsProps {
  activeOperator: OperatorRecord;
  availableOperators: OperatorRecord[];
  canSwitchOperator: boolean;
}

export function OperatorTopBarControls({
  activeOperator,
  availableOperators,
  canSwitchOperator,
}: OperatorTopBarControlsProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);

  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [gstNumber, setGstNumber] = useState('');

  const dialogRef = useRef<HTMLDialogElement>(null);
  const selectId = useId();
  const nameId = useId();
  const slugId = useId();
  const gstId = useId();

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    return () => {
      dialog?.close();
    };
  }, []);

  function openCreateDialog() {
    setErrorMessage(null);
    setName('');
    setSlug('');
    setGstNumber('');
    setDialogOpen(true);
    dialogRef.current?.showModal();
  }

  function closeCreateDialog() {
    setDialogOpen(false);
    dialogRef.current?.close();
  }

  function handleSwitchOperator(nextOperatorId: string) {
    if (!nextOperatorId || nextOperatorId === activeOperator.id) return;
    setErrorMessage(null);
    startTransition(async () => {
      const res = await switchActiveOperatorAction(nextOperatorId);
      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }
      router.refresh();
    });
  }

  function handleCreateOperator(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setErrorMessage(null);
    startTransition(async () => {
      const res = await createOperatorAction({
        name,
        slug,
        gstNumber: gstNumber.trim() || undefined,
      });
      if (!res.ok) {
        setErrorMessage(res.error);
        return;
      }
      closeCreateDialog();
      router.refresh();
    });
  }

  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1">
        <Building2 className="size-3.5 text-slate-600" aria-hidden="true" />
        <span className="text-[11px] font-medium uppercase tracking-wider text-slate-500">
          Operator
        </span>
        <span className="text-xs font-semibold text-slate-900">
          {activeOperator.name}
        </span>
        <Badge variant="outline" className="hidden font-mono text-[10px] sm:inline-flex">
          {activeOperator.slug}
        </Badge>
        {activeOperator.gstNumber && (
          <Badge variant="secondary" className="hidden font-mono text-[10px] md:inline-flex">
            GST {activeOperator.gstNumber}
          </Badge>
        )}
      </div>

      {canSwitchOperator && (
        <div className="flex items-center gap-1.5">
          {availableOperators.length > 1 && (
            <div className="flex items-center gap-1.5">
              <label htmlFor={selectId} className="visually-hidden">
                Switch active operator tenant
              </label>
              <Select
                id={selectId}
                value={activeOperator.id}
                onChange={(e) => handleSwitchOperator(e.target.value)}
                disabled={isPending}
                className="h-8 w-44 text-xs"
              >
                {availableOperators.map((op) => (
                  <option key={op.id} value={op.id}>
                    {op.name} ({op.slug})
                  </option>
                ))}
              </Select>
            </div>
          )}

          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={openCreateDialog}
            disabled={isPending}
            className="h-8 text-xs"
          >
            <Plus className="size-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">New Operator</span>
          </Button>
        </div>
      )}

      {isPending && (
        <RefreshCw className="size-3.5 animate-spin text-slate-500" aria-hidden="true" />
      )}

      {errorMessage && !dialogOpen && (
        <p role="alert" className="text-xs font-medium text-red-700">
          {errorMessage}
        </p>
      )}

      <dialog
        ref={dialogRef}
        aria-labelledby="create-operator-dialog-title"
        className="m-auto w-full max-w-md rounded-lg border border-slate-200 bg-white p-0 text-slate-900 shadow-xl backdrop:bg-slate-950/35"
        onClose={() => setDialogOpen(false)}
      >
        <form onSubmit={handleCreateOperator}>
          <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
            <h2 id="create-operator-dialog-title" className="text-sm font-semibold">
              Create Operator Tenant
            </h2>
            <button
              type="button"
              onClick={closeCreateDialog}
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-3.5 px-5 py-4">
            <div className="space-y-1.5">
              <Label htmlFor={nameId}>Operator Legal / Brand Name</Label>
              <Input
                id={nameId}
                value={name}
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  if (!slug || slug === name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')) {
                    setSlug(
                      val
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/(^-|-$)/g, ''),
                    );
                  }
                }}
                placeholder="e.g. VRL Intercity Travels"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={slugId}>Tenant Slug (Unique)</Label>
              <Input
                id={slugId}
                value={slug}
                onChange={(e) => setSlug(e.target.value.toLowerCase())}
                placeholder="e.g. vrl-intercity"
                pattern="[a-z0-9-]+"
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={gstId}>GSTIN (Optional)</Label>
              <Input
                id={gstId}
                value={gstNumber}
                onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                placeholder="e.g. 29ABCDE1234F1Z5"
              />
            </div>

            {errorMessage && (
              <p role="alert" className="rounded border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
                {errorMessage}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-slate-200 bg-slate-50 px-5 py-3">
            <Button type="button" variant="outline" size="sm" onClick={closeCreateDialog}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isPending}>
              {isPending ? 'Provisioning...' : 'Create Tenant'}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
