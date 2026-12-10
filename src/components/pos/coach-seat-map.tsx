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

export function formatCountdown(
  expiresAt: Date | string | null,
  nowMs: number,
): string {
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
        'grid gap-6',
        decksToRender.length === 2 ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1',
      )}
    >
      {decksToRender.map((deck) => {
        const deckCells = grid.filter((c) => c.deck === deck);
        const dims = getDeckDimensions(grid, deck, 8, 4);

        return (
          <div key={deck} className="rounded-xl bg-zinc-50/80 p-4">
            <div className="mb-3 flex items-center justify-between border-b border-zinc-200/60 pb-2.5">
              <span className="text-xs font-semibold tracking-[-0.01em] text-zinc-950">
                {deck === 'LOWER' ? 'Lower Deck' : 'Upper Deck'}
              </span>
              <span className="text-[11px] font-medium text-zinc-400">
                {deck === 'LOWER' ? 'Front ↑' : 'Upper ↑'}
              </span>
            </div>

            <div
              className="grid gap-1.5"
              style={{
                gridTemplateColumns: `repeat(${dims.cols}, minmax(52px, 1fr))`,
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
                      className="flex items-center justify-center text-[10px] text-zinc-300"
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
                      className="rounded-lg bg-zinc-100 p-1 text-center text-[10px] text-zinc-400"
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
                      ? `Held by another user${countdown ? `, expires in ${countdown}` : ''}`
                      : isBooked
                        ? 'Booked'
                        : isFemaleOnly
                          ? `Ladies only${liveSeat.restrictionReason ? `: ${liveSeat.restrictionReason}` : ''}`
                          : isMaleOnly
                            ? `Men only${liveSeat.restrictionReason ? `: ${liveSeat.restrictionReason}` : ''}`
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
                      'group relative flex cursor-pointer flex-col justify-between rounded-lg border p-2 text-left transition-all',
                      'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-950',
                      cell.row_span >= 2 && 'min-h-[116px]',
                      isCurrentSeat &&
                        'cursor-not-allowed border-zinc-950 bg-zinc-100 text-zinc-700 ring-2 ring-zinc-300',
                      !isCurrentSeat &&
                        isSelectedByMe &&
                        'border-zinc-950 bg-zinc-950 text-white shadow-xs hover:bg-zinc-800',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        isLockedByOther &&
                        'cursor-not-allowed border-amber-200 bg-amber-50/90 text-amber-900',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        isBooked &&
                        'cursor-not-allowed border-zinc-200/70 bg-zinc-100 text-zinc-400',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        isFemaleOnly &&
                        'border-rose-200 bg-rose-50/90 text-rose-900 hover:border-rose-400 hover:bg-rose-100/70',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        isMaleOnly &&
                        'border-sky-200 bg-sky-50/90 text-sky-900 hover:border-sky-400 hover:bg-sky-100/70',
                      !isCurrentSeat &&
                        !isSelectedByMe &&
                        liveSeat.status === 'AVAILABLE' &&
                        'border-emerald-200/90 bg-white text-zinc-950 shadow-2xs hover:border-emerald-400 hover:bg-emerald-50/50',
                      isPending && 'animate-pulse opacity-65',
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="text-xs font-semibold leading-none tabular-nums">
                        {liveSeat.seatCode}
                      </span>
                      <span className="shrink-0">
                        {isSelectedByMe ? (
                          <Check className="size-3 text-emerald-300" aria-hidden="true" />
                        ) : isLockedByOther ? (
                          <Lock className="size-3 text-amber-600" aria-hidden="true" />
                        ) : liveSeat.type === 'SLEEPER' ? (
                          <BedDouble className="size-3 opacity-55" aria-hidden="true" />
                        ) : (
                          <Armchair className="size-3 opacity-55" aria-hidden="true" />
                        )}
                      </span>
                    </div>

                    <div className="mt-1 flex w-full items-end justify-between gap-1">
                      {isCurrentSeat ? (
                        <span className="text-[9px] font-semibold uppercase tracking-wide text-zinc-600">
                          Current
                        </span>
                      ) : isSelectedByMe ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-zinc-300 tabular-nums">
                          <Clock className="size-2.5" aria-hidden="true" />
                          {countdown ?? '05:00'}
                        </span>
                      ) : isLockedByOther ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-medium text-amber-700 tabular-nums">
                          <Clock className="size-2.5" aria-hidden="true" />
                          {countdown ?? 'Hold'}
                        </span>
                      ) : isBooked ? (
                        <span className="text-[10px] font-medium text-zinc-400">
                          Sold
                        </span>
                      ) : isFemaleOnly ? (
                        <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-rose-700">
                          <Sparkles className="size-2.5" aria-hidden="true" />F
                        </span>
                      ) : isMaleOnly ? (
                        <span className="text-[10px] font-semibold text-sky-700">
                          M
                        </span>
                      ) : (
                        <span className="text-[9px] font-medium text-zinc-400">
                          {liveSeat.isWindow ? 'Win' : ''}
                        </span>
                      )}

                      {!isBooked && !isCurrentSeat && (
                        <span
                          className={cn(
                            'text-[10px] font-semibold leading-none tabular-nums',
                            isSelectedByMe ? 'text-zinc-200' : 'text-zinc-600',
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
