'use client';

import { X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useLayoutEffect, useRef, useState, useTransition } from 'react';
import {
  createOperatorAction,
  switchActiveOperatorAction,
} from '@/app/dashboard/actions';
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

const CREATE_OPERATOR_SENTINEL = '__create_new_operator__';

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

  function handleSelectChange(nextValue: string) {
    if (nextValue === CREATE_OPERATOR_SENTINEL) {
      openCreateDialog();
      return;
    }
    if (!nextValue || nextValue === activeOperator.id) return;
    setErrorMessage(null);
    startTransition(async () => {
      const res = await switchActiveOperatorAction(nextValue);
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
    <div className="flex min-w-0 flex-1 items-center justify-between gap-4">
      <div className="min-w-0">
        <p className="truncate text-sm font-semibold tracking-[-0.02em] text-zinc-950">
          {activeOperator.name}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-3">
        {errorMessage && !dialogOpen && (
          <p role="alert" className="text-xs font-medium text-red-600">
            {errorMessage}
          </p>
        )}

        {canSwitchOperator && (
          <div className="flex items-center">
            <label htmlFor={selectId} className="visually-hidden">
              Switch operator
            </label>
            <Select
              id={selectId}
              value={activeOperator.id}
              onChange={(e) => handleSelectChange(e.target.value)}
              disabled={isPending}
              className="h-8 w-44 border-black/[0.08] bg-zinc-50/70 text-xs font-medium text-zinc-700 sm:w-52"
            >
              {availableOperators.map((op) => (
                <option key={op.id} value={op.id}>
                  {op.name}
                </option>
              ))}
              <option value={CREATE_OPERATOR_SENTINEL}>+ New Operator...</option>
            </Select>
          </div>
        )}
      </div>

      <dialog
        ref={dialogRef}
        aria-labelledby="create-operator-dialog-title"
        className="m-auto w-full max-w-md rounded-xl border border-black/[0.08] bg-white p-0 text-zinc-950 shadow-2xl backdrop:bg-zinc-950/30"
        onClose={() => setDialogOpen(false)}
      >
        <form onSubmit={handleCreateOperator}>
          <div className="flex items-center justify-between border-b border-zinc-100 px-6 py-4">
            <h1 id="create-operator-dialog-title" className="text-sm font-semibold tracking-[-0.02em]">
              Add Bus Operator
            </h1>
            <button
              type="button"
              onClick={closeCreateDialog}
              className="cursor-pointer rounded-lg p-1 text-zinc-400 hover:bg-zinc-100 hover:text-zinc-950"
              aria-label="Close dialog"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          <div className="space-y-4 px-6 py-5">
            <div className="space-y-1.5">
              <Label htmlFor={nameId}>Operator Name</Label>
              <Input
                id={nameId}
                value={name}
                onChange={(e) => {
                  const val = e.target.value;
                  setName(val);
                  if (
                    !slug ||
                    slug ===
                      name
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/(^-|-$)/g, '')
                  ) {
                    setSlug(
                      val
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/(^-|-$)/g, ''),
                    );
                  }
                }}
                placeholder="e.g. VRL Intercity Travels"
                autoFocus
                required
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={slugId}>Booking Link Handle</Label>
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
              <Label htmlFor={gstId}>GST Number (Optional)</Label>
              <Input
                id={gstId}
                value={gstNumber}
                onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                placeholder="e.g. 29ABCDE1234F1Z5"
              />
            </div>

            {errorMessage && (
              <p
                role="alert"
                className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700"
              >
                {errorMessage}
              </p>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-zinc-100 bg-zinc-50/70 px-6 py-3.5">
            <Button type="button" variant="ghost" size="sm" onClick={closeCreateDialog}>
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={isPending}>
              {isPending ? 'Creating...' : 'Create Operator'}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}
