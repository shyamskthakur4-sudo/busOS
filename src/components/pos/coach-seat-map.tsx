'use client';

import {
  Armchair,
  BedDouble,
  Check,
  Clock,
  Lock,
  Sparkles,
} from 'lucide-react';
import { getDeckDimensions, isBookableCellType } from '@/lib/coach/engine';
import type {
  CoachGridCell,
  ComputedSeatAvailability,
  DeckType,
} from '@/lib/engine/types';
import { cn, formatCurrency } from '@/lib/utils';

interface CoachSeatMapProps {
  grid: CoachGridCell[];
  seats: ComputedSeatAvailability[];
  currentUserId: string;
  nowMs: number;
  deckFilter?: 'ALL' | DeckType;
  currency?: string;
  pendingSeatCodes?: ReadonlySet<string>;
  selectedSeatOverride?: ReadonlySet<string>;
  currentSeatBadgeCode?: string;
  disabled?: boolean;
  onSeatClick: (seat: ComputedSeatAvailability) => void;
}

export function formatCountdown(expiresAt: Date | string | null, nowMs: number): string {
  if (!expiresAt) return '00:00';
  const targetMs =
    expiresAt instanceof Date ? expiresAt.getTime() : new Date(expiresAt).getTime();
  const diffSec = Math.max(0, Math.ceil((targetMs - nowMs) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CoachSeatMap({
  grid,
  seats,
  currentUserId,
  nowMs,
  deckFilter = 'ALL',
  currency = 'INR',
  pendingSeatCodes,
  selectedSeatOverride,
  currentSeatBadgeCode,
  disabled = false,
  onSeatClick,
}: CoachSeatMapProps) {
  const seatMap = new Map<string, ComputedSeatAvailability>();
  for (const s of seats) {
    seatMap.set(s.seatCode, s);
  }

  const hasUpperDeck = grid.some(
    (c) => c.deck === 'UPPER' && isBookableCellType(c.type),
  );

  const decksToRender: DeckType[] =
    deckFilter === 'ALL'
      ? hasUpperDeck
        ? ['LOWER', 'UPPER']
        : ['LOWER']
      : deckFilter === 'UPPER' && hasUpperDeck
        ? ['UPPER']
        : ['LOWER'];

  return (
    <div
      className={cn(
        'grid gap-4',
        decksToRender.length === 2 ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1',
      )}
    >
      {decksToRender.map((deck) => {
        const deckCells = grid.filter((c) => c.deck === deck);
        const dims = getDeckDimensions(grid, deck, 8, 4);

        return (
          <div
            key={deck}
            className="rounded-lg border border-slate-200 bg-white p-3.5 shadow-2xs"
          >
            <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2">
              <div className="flex items-center gap-2">
                <span className="inline-flex h-6 items-center rounded bg-slate-900 px-2 text-[11px] font-semibold tracking-wide text-white">
                  {deck === 'LOWER' ? 'LOWER DECK' : 'UPPER DECK'}
                </span>
                <span className="text-[11px] text-slate-500">
                  {deck === 'LOWER' ? 'Front / Driver Cabin ↑' : 'Upper Berths ↑'}
                </span>
              </div>
              <span className="font-mono text-[11px] text-slate-500">
                {dims.rows}×{dims.cols}
              </span>
            </div>

            <div
              className="grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(${dims.cols}, minmax(54px, 1fr))`,
                gridAutoRows: 'minmax(56px, auto)',
              }}
            >
              {deckCells.map((cell, idx) => {
                const gridStyle = {
                  gridRow: `${cell.row + 1} / span ${cell.row_span}`,
                  gridColumn: `${cell.col + 1} / span ${cell.col_span}`,
                };

                if (cell.type === 'EMPTY') {
                  return (
                    <div
                      key={`${deck}-empty-${cell.row}-${cell.col}-${idx}`}
                      style={gridStyle}
                      aria-hidden="true"
                      className="pointer-events-none"
                    />
                  );
                }

                if (cell.type === 'AISLE') {
                  return (
                    <div
                      key={`${deck}-aisle-${cell.row}-${cell.col}-${idx}`}
                      style={gridStyle}
                      aria-hidden="true"
                      className="flex items-center justify-center rounded border border-dashed border-slate-200/80 bg-slate-50/50 text-[10px] font-medium tracking-widest text-slate-300"
                    >
                      ·
                    </div>
                  );
                }

                const liveSeat = cell.seat_code ? seatMap.get(cell.seat_code) : undefined;
                if (!liveSeat) {
                  return (
                    <div
                      key={`${deck}-missing-${cell.row}-${cell.col}-${idx}`}
                      style={gridStyle}
                      className="rounded border border-slate-200 bg-slate-100 p-1 text-center text-[10px] text-slate-400"
                    >
                      {cell.seat_code}
                    </div>
                  );
                }

                const isSelectedByMe = selectedSeatOverride
                  ? selectedSeatOverride.has(liveSeat.seatCode)
                  : liveSeat.status === 'LOCKED' &&
                    liveSeat.lockedByUserId === currentUserId;
                const isLockedByOther =
                  liveSeat.status === 'LOCKED' &&
                  liveSeat.lockedByUserId !== currentUserId;
                const isBooked = liveSeat.status === 'BOOKED';
                const isCurrentSeat = currentSeatBadgeCode === liveSeat.seatCode;
                const isFemaleOnly = liveSeat.status === 'FEMALE_ONLY';
                const isMaleOnly = liveSeat.status === 'MALE_ONLY';
                const isPending = pendingSeatCodes?.has(liveSeat.seatCode) ?? false;

                const countdown =
                  liveSeat.status === 'LOCKED' && liveSeat.lockExpiresAt
                    ? formatCountdown(liveSeat.lockExpiresAt, nowMs)
                    : null;

                const isInteractiveDisabled =
                  disabled ||
                  isPending ||
                  isBooked ||
                  isLockedByOther ||
                  isCurrentSeat;

                const stateDescription = isCurrentSeat
                  ? 'Current seat'
                  : isSelectedByMe
                    ? `Selected by you${countdown ? `, hold expires in ${countdown}` : ''}`
                    : isLockedByOther
                      ? `Locked by another user${countdown ? `, expires in ${countdown}` : ''}`
                      : isBooked
                        ? 'Booked'
                        : isFemaleOnly
                          ? `Female only${liveSeat.restrictionReason ? `: ${liveSeat.restrictionReason}` : ''}`
                          : isMaleOnly
                            ? `Male only${liveSeat.restrictionReason ? `: ${liveSeat.restrictionReason}` : ''}`
                            : 'Available';

                return (
                  <button
                    key={liveSeat.seatCode}
                    type="button"
                    style={gridStyle}
                    disabled={isInteractiveDisabled}
                    aria-pressed={isSelectedByMe}
                    aria-label={`Seat ${liveSeat.seatCode}, ${deck.toLowerCase()} deck, ${liveSeat.type.toLowerCase()}, ${liveSeat.isWindow ? 'window' : 'aisle'}, ${stateDescription}, ${formatCurrency(liveSeat.totalFare, currency)}`}
                    onClick={() => onSeatClick(liveSeat)}
                    className={cn(
                      'group relative flex flex-col justify-between rounded-md border p-1.5 text-left transition-all',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-900',
                      cell.row_span >= 2 && 'min-h-[116px]',
                      isCurrentSeat &&
                        'border-slate-900 bg-slate-100 text-slate-700 ring-2 ring-slate-400 cursor-not-allowed',
                      !isCurrentSeat &&
                        isSelectedByMe &&
                        'border-slate-900 bg-slate-900 text-white shadow-sm hover:bg-slate-800',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        isLockedByOther &&
                        'border-amber-400 bg-amber-50 text-amber-950 cursor-not-allowed opacity-90',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        isBooked &&
                        'border-slate-300 bg-slate-200/80 text-slate-500 cursor-not-allowed',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        isFemaleOnly &&
                        'border-rose-500 bg-rose-50 text-rose-950 hover:bg-rose-100',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        isMaleOnly &&
                        'border-sky-500 bg-sky-50 text-sky-950 hover:bg-sky-100',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        liveSeat.status === 'AVAILABLE' &&
                        'border-emerald-600/50 bg-emerald-50/70 text-emerald-950 hover:border-emerald-700 hover:bg-emerald-100/90',
                      isPending && 'animate-pulse opacity-70',
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="font-mono text-xs font-bold leading-none">
                        {liveSeat.seatCode}
                      </span>
                      <span className="shrink-0">
                        {isSelectedByMe ? (
                          <Check className="size-3 text-emerald-300" aria-hidden="true" />
                        ) : isLockedByOther ? (
                          <Lock className="size-3 text-amber-700" aria-hidden="true" />
                        ) : liveSeat.type === 'SLEEPER' ? (
                          <BedDouble className="size-3 opacity-70" aria-hidden="true" />
                        ) : (
                          <Armchair className="size-3 opacity-70" aria-hidden="true" />
                        )}
                      </span>
                    </div>

                    <div className="mt-1 flex w-full items-end justify-between gap-1">
                      {isCurrentSeat ? (
                        <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] font-bold text-white">
                          CURRENT
                        </span>
                      ) : isSelectedByMe ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-white/15 px-1 py-0.5 font-mono text-[10px] font-semibold text-white">
                          <Clock className="size-2.5" aria-hidden="true" />
                          {countdown ?? '05:00'}
                        </span>
                      ) : isLockedByOther ? (
                        <span className="inline-flex items-center gap-0.5 font-mono text-[10px] font-semibold text-amber-900">
                          <Clock className="size-2.5" aria-hidden="true" />
                          {countdown ?? 'HOLD'}
                        </span>
                      ) : isBooked ? (
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                          BOOKED
                        </span>
                      ) : isFemaleOnly ? (
                        <span className="inline-flex items-center gap-0.5 rounded bg-rose-200/80 px-1 py-0.5 text-[9px] font-bold text-rose-950">
                          <Sparkles className="size-2.5" aria-hidden="true" />F
                        </span>
                      ) : isMaleOnly ? (
                        <span className="rounded bg-sky-200/80 px-1 py-0.5 text-[9px] font-bold text-sky-950">
                          M
                        </span>
                      ) : (
                        <span className="text-[9px] font-medium uppercase opacity-70">
                          {liveSeat.isWindow ? 'WIN' : 'AISLE'}
                        </span>
                      )}

                      {!isBooked && !isCurrentSeat && (
                        <span
                          className={cn(
                            'font-mono text-[10px] font-semibold leading-none',
                            isSelectedByMe ? 'text-slate-200' : 'opacity-85',
                          )}
                        >
                          ₹{Math.round(liveSeat.totalFare)}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}
