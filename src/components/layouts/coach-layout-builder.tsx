'use client';

import {
  AlertCircle,
  Armchair,
  ArrowLeft,
  BedDouble,
  CheckCircle2,
  Columns3,
  Copy,
  Eraser,
  Hash,
  Link2,
  MousePointer2,
  Plus,
  RectangleHorizontal,
  Save,
  Trash2,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import {
  deleteCoachLayoutAction,
  saveCoachLayoutAction,
} from '@/app/dashboard/actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  autoNumberGridSeats,
  buildBlankDeckGrid,
  buildCoachPreset,
  COACH_PRESET_SUMMARIES,
  computeAdjacentSeatCodes,
  getDeckDimensions,
  isBookableCellType,
  normalizeDeckCells,
  paintCellOnGrid,
  resizeDeckInGrid,
  summarizeCoachGrid,
  type CoachPresetId,
  type PaintTool,
} from '@/lib/coach/engine';
import type {
  CoachGridCell,
  DeckType,
  SeatGenderQuota,
} from '@/lib/engine/types';
import type { CoachLayoutRecord } from '@/lib/services/coach-layouts';
import { SURFACE_CARD_CLASS, toDisplayTitle } from '@/lib/ui-format';
import { cn } from '@/lib/utils';
import { saveCoachLayoutSchema } from '@/lib/validation';

interface CoachLayoutBuilderProps {
  operatorName: string;
  initialLayouts: CoachLayoutRecord[];
}

function initializeFromPreset(presetId: CoachPresetId) {
  const preset = buildCoachPreset(presetId);
  const lowerDims = getDeckDimensions(preset.grid, 'LOWER', preset.rows, preset.cols);
  const upperDims = getDeckDimensions(preset.grid, 'UPPER', preset.rows, preset.cols);

  let grid = normalizeDeckCells(preset.grid, 'LOWER', lowerDims.rows, lowerDims.cols);
  if (preset.decks === 2) {
    grid = normalizeDeckCells(grid, 'UPPER', upperDims.rows, upperDims.cols);
  } else {
    grid = normalizeDeckCells(grid, 'UPPER', lowerDims.rows, lowerDims.cols);
  }

  return {
    name: preset.label,
    busType: preset.busType,
    grid: computeAdjacentSeatCodes(grid),
  };
}

function hydrateSavedLayoutGrid(layout: CoachLayoutRecord): CoachGridCell[] {
  const lowerDims = getDeckDimensions(layout.grid, 'LOWER', 10, 4);
  const upperDims = getDeckDimensions(layout.grid, 'UPPER', lowerDims.rows, lowerDims.cols);
  let hydrated = normalizeDeckCells(layout.grid, 'LOWER', lowerDims.rows, lowerDims.cols);
  hydrated = normalizeDeckCells(hydrated, 'UPPER', upperDims.rows, upperDims.cols);
  return hydrated;
}

const PAINT_TOOLS: ReadonlyArray<{
  id: PaintTool;
  label: string;
  icon: typeof MousePointer2;
}> = [
  { id: 'SELECT', label: 'Select', icon: MousePointer2 },
  { id: 'SEATER', label: 'Seater', icon: Armchair },
  { id: 'SLEEPER_V', label: 'Sleeper 2×1', icon: BedDouble },
  { id: 'SLEEPER_H', label: 'Sleeper 1×2', icon: RectangleHorizontal },
  { id: 'AISLE', label: 'Aisle', icon: Columns3 },
  { id: 'EMPTY', label: 'Erase', icon: Eraser },
];

export function CoachLayoutBuilder({
  operatorName,
  initialLayouts,
}: CoachLayoutBuilderProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [savedLayouts, setSavedLayouts] = useState<CoachLayoutRecord[]>(initialLayouts);
  const [viewMode, setViewMode] = useState<'list' | 'editor'>('list');

  const firstLayout = initialLayouts[0];
  const initialDraft = useMemo(() => {
    if (firstLayout) {
      return {
        id: firstLayout.id,
        name: firstLayout.name,
        busType: firstLayout.busType,
        grid: hydrateSavedLayoutGrid(firstLayout),
      };
    }
    const preset = initializeFromPreset('sleeper-2-1-36');
    return {
      id: undefined as string | undefined,
      name: preset.name,
      busType: preset.busType,
      grid: preset.grid,
    };
  }, [firstLayout]);

  const [editingId, setEditingId] = useState<string | undefined>(initialDraft.id);
  const [name, setName] = useState(initialDraft.name);
  const [busType, setBusType] = useState(initialDraft.busType);
  const [grid, setGrid] = useState<CoachGridCell[]>(initialDraft.grid);
  const [activeDeck, setActiveDeck] = useState<DeckType>('LOWER');
  const [paintTool, setPaintTool] = useState<PaintTool>('SEATER');
  const [selectedCoord, setSelectedCoord] = useState<{
    deck: DeckType;
    row: number;
    col: number;
  } | null>(null);
  const [manualAdjacencyCodes, setManualAdjacencyCodes] = useState<Set<string>>(
    () => new Set(),
  );
  const [manualSeatIndices, setManualSeatIndices] = useState<Set<number>>(
    () => new Set(),
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [hoverOutOfBounds, setHoverOutOfBounds] = useState<string | null>(null);

  const isPaintingRef = useRef(false);
  const strokeCoveredRef = useRef<Set<string>>(new Set());

  const layoutNameId = useId();
  const busTypeId = useId();
  const presetSelectId = useId();
  const rowsInputId = useId();
  const colsInputId = useId();
  const seatCodeInputId = useId();
  const adjSelectId = useId();
  const quotaSelectId = useId();
  const windowCheckId = useId();

  useEffect(() => {
    const stopPainting = () => {
      isPaintingRef.current = false;
      strokeCoveredRef.current.clear();
    };
    window.addEventListener('pointerup', stopPainting);
    window.addEventListener('pointercancel', stopPainting);
    return () => {
      window.removeEventListener('pointerup', stopPainting);
      window.removeEventListener('pointercancel', stopPainting);
    };
  }, []);

  const deckDimensions = useMemo(
    () => getDeckDimensions(grid, activeDeck, 10, 4),
    [grid, activeDeck],
  );

  const summary = useMemo(() => summarizeCoachGrid(grid), [grid]);

  const deckCells = useMemo(
    () => grid.filter((c) => c.deck === activeDeck),
    [grid, activeDeck],
  );

  const slotLookup = useMemo(() => {
    const map = new Map<string, { cell: CoachGridCell; isAnchor: boolean }>();
    for (const cell of deckCells) {
      for (let r = cell.row; r < cell.row + cell.row_span; r += 1) {
        for (let c = cell.col; c < cell.col + cell.col_span; c += 1) {
          map.set(`${r}:${c}`, {
            cell,
            isAnchor: r === cell.row && c === cell.col,
          });
        }
      }
    }
    return map;
  }, [deckCells]);

  const selectedCell = useMemo(() => {
    if (!selectedCoord) return null;
    return (
      grid.find(
        (c) =>
          c.deck === selectedCoord.deck &&
          c.row === selectedCoord.row &&
          c.col === selectedCoord.col,
      ) ?? null
    );
  }, [grid, selectedCoord]);

  const sameDeckOtherBookableSeats = useMemo(() => {
    if (!selectedCell) return [];
    return grid
      .filter(
        (c) =>
          c.deck === selectedCell.deck &&
          isBookableCellType(c.type) &&
          c.seat_code &&
          c.seat_code !== selectedCell.seat_code,
      )
      .sort((a, b) => (a.seat_code ?? '').localeCompare(b.seat_code ?? ''));
  }, [grid, selectedCell]);

  const validationIssues = useMemo(() => {
    const res = saveCoachLayoutSchema.safeParse({
      id: editingId,
      name: name.trim() || 'Draft',
      busType: busType.trim() || 'Coach',
      grid,
    });
    if (res.success) return [];
    return res.error.issues.map((issue) => issue.message);
  }, [editingId, name, busType, grid]);

  function loadPreset(presetId: CoachPresetId) {
    const next = initializeFromPreset(presetId);
    setEditingId(undefined);
    setName(next.name);
    setBusType(next.busType);
    setGrid(next.grid);
    setActiveDeck('LOWER');
    setSelectedCoord(null);
    setManualAdjacencyCodes(new Set());
    setManualSeatIndices(new Set());
    setViewMode('editor');
    setFeedback({
      type: 'success',
      message: `Loaded template "${next.name}". Customize seats or save.`,
    });
  }

  function openLayoutInEditor(layout: CoachLayoutRecord) {
    setEditingId(layout.id);
    setName(layout.name);
    setBusType(layout.busType);
    setGrid(hydrateSavedLayoutGrid(layout));
    setActiveDeck('LOWER');
    setSelectedCoord(null);
    setManualAdjacencyCodes(new Set());
    setManualSeatIndices(new Set());
    setConfirmDeleteId(null);
    setFeedback(null);
    setViewMode('editor');
  }

  function startNewLayout(presetId?: CoachPresetId) {
    if (presetId) {
      loadPreset(presetId);
      return;
    }
    const preset = initializeFromPreset('sleeper-2-1-36');
    setEditingId(undefined);
    setName('New Coach Layout');
    setBusType(preset.busType);
    setGrid(preset.grid);
    setActiveDeck('LOWER');
    setSelectedCoord(null);
    setManualAdjacencyCodes(new Set());
    setManualSeatIndices(new Set());
    setFeedback(null);
    setViewMode('editor');
  }

  function startBlankCanvas() {
    const lowerBlank = buildBlankDeckGrid('LOWER', 10, 4);
    const upperBlank = buildBlankDeckGrid('UPPER', 10, 4);
    setEditingId(undefined);
    setName('Custom Coach Layout');
    setBusType('2+1 Custom Coach');
    setGrid([...lowerBlank, ...upperBlank]);
    setActiveDeck('LOWER');
    setSelectedCoord(null);
    setManualAdjacencyCodes(new Set());
    setManualSeatIndices(new Set());
    setFeedback(null);
  }

  function handleDuplicateLayout(layout: CoachLayoutRecord) {
    setEditingId(undefined);
    setName(`${layout.name} (Copy)`);
    setBusType(layout.busType);
    setGrid(hydrateSavedLayoutGrid(layout));
    setActiveDeck('LOWER');
    setSelectedCoord(null);
    setViewMode('editor');
    setFeedback({
      type: 'success',
      message: `Opened a copy of "${layout.name}". Click Save Layout to create it.`,
    });
  }

  function applyPaintAtSlot(row: number, col: number, isInitialClick: boolean) {
    const slotKey = `${activeDeck}:${row}:${col}`;
    const existingEntry = slotLookup.get(`${row}:${col}`);

    if (paintTool === 'SELECT') {
      if (existingEntry && isBookableCellType(existingEntry.cell.type)) {
        setSelectedCoord({
          deck: activeDeck,
          row: existingEntry.cell.row,
          col: existingEntry.cell.col,
        });
      } else {
        setSelectedCoord(null);
      }
      return;
    }

    if (
      isInitialClick &&
      existingEntry &&
      ((paintTool === 'SEATER' && existingEntry.cell.type === 'SEATER') ||
        (paintTool === 'SLEEPER_V' &&
          existingEntry.cell.type === 'SLEEPER' &&
          existingEntry.cell.row_span === 2) ||
        (paintTool === 'SLEEPER_H' &&
          existingEntry.cell.type === 'SLEEPER' &&
          existingEntry.cell.col_span === 2))
    ) {
      setSelectedCoord({
        deck: activeDeck,
        row: existingEntry.cell.row,
        col: existingEntry.cell.col,
      });
      return;
    }

    if (!isInitialClick && strokeCoveredRef.current.has(slotKey)) {
      return;
    }

    const result = paintCellOnGrid({
      cells: grid,
      deck: activeDeck,
      row,
      col,
      tool: paintTool,
      deckRows: deckDimensions.rows,
      deckCols: deckDimensions.cols,
      manualAdjacencySeatCodes: manualAdjacencyCodes,
    });

    if (result.outOfBounds) {
      setHoverOutOfBounds(slotKey);
      return;
    }

    setHoverOutOfBounds(null);
    const rowSpan = paintTool === 'SLEEPER_V' ? 2 : 1;
    const colSpan = paintTool === 'SLEEPER_H' ? 2 : 1;
    for (let r = row; r < row + rowSpan; r += 1) {
      for (let c = col; c < col + colSpan; c += 1) {
        strokeCoveredRef.current.add(`${activeDeck}:${r}:${c}`);
      }
    }

    setGrid(result.cells);
    if (result.placedSeatCode) {
      setSelectedCoord({ deck: activeDeck, row, col });
    } else {
      setSelectedCoord(null);
    }
    setFeedback(null);
  }

  function handleResizeDeck(nextRows: number, nextCols: number) {
    const resized = resizeDeckInGrid({
      cells: grid,
      deck: activeDeck,
      newRows: nextRows,
      newCols: nextCols,
      manualAdjacencySeatCodes: manualAdjacencyCodes,
    });
    setGrid(resized);
    setSelectedCoord(null);
    setFeedback(null);
  }

  function handleAutoNumberAll() {
    setGrid((prev) =>
      autoNumberGridSeats(prev, {
        preserveManualIndices: manualSeatIndices,
        manualAdjacencySeatCodes: manualAdjacencyCodes,
      }),
    );
    setFeedback({
      type: 'success',
      message: 'Auto-numbered seats and updated side-by-side seat links.',
    });
  }

  function handleRecomputeAdjacency() {
    setManualAdjacencyCodes(new Set());
    setGrid((prev) => computeAdjacentSeatCodes(prev));
    setFeedback({
      type: 'success',
      message: 'Re-linked side-by-side seat pairs across both decks.',
    });
  }

  function updateSelectedCell(
    updater: (cell: CoachGridCell, idx: number) => CoachGridCell,
    options?: { markManualCode?: boolean; markManualAdjacency?: boolean },
  ) {
    if (!selectedCell) return;

    setGrid((prev) => {
      const targetIdx = prev.findIndex(
        (c) =>
          c.deck === selectedCell.deck &&
          c.row === selectedCell.row &&
          c.col === selectedCell.col,
      );
      if (targetIdx === -1) return prev;

      const oldCode = prev[targetIdx].seat_code;
      const updatedCell = updater(prev[targetIdx], targetIdx);
      const next = prev.map((c, idx) => (idx === targetIdx ? updatedCell : { ...c }));

      if (oldCode && updatedCell.seat_code && oldCode !== updatedCell.seat_code) {
        for (const c of next) {
          if (c.deck === updatedCell.deck && c.adjacent_seat_code === oldCode) {
            c.adjacent_seat_code = updatedCell.seat_code;
          }
        }
      }

      if (options?.markManualCode) {
        setManualSeatIndices((s) => {
          const copy = new Set(s);
          copy.add(targetIdx);
          return copy;
        });
      }
      if (options?.markManualAdjacency && updatedCell.seat_code) {
        setManualAdjacencyCodes((s) => {
          const copy = new Set(s);
          copy.add(updatedCell.seat_code!);
          return copy;
        });
        return next;
      }

      return computeAdjacentSeatCodes(next, manualAdjacencyCodes);
    });
  }

  function handleSaveLayout() {
    setFeedback(null);

    const payloadGrid = grid.filter((cell) => {
      if (cell.deck === 'UPPER' && summary.upperSeats === 0 && cell.type === 'EMPTY') {
        return false;
      }
      return true;
    });

    const parsed = saveCoachLayoutSchema.safeParse({
      id: editingId,
      name,
      busType,
      grid: payloadGrid,
    });

    if (!parsed.success) {
      setFeedback({
        type: 'error',
        message: parsed.error.issues[0]?.message ?? 'Please review the layout fields.',
      });
      return;
    }

    startTransition(async () => {
      const res = await saveCoachLayoutAction(parsed.data);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error });
        return;
      }

      const saved = res.data;
      setEditingId(saved.id);
      setName(saved.name);
      setBusType(saved.busType);
      setGrid(hydrateSavedLayoutGrid(saved));
      setSavedLayouts((prev) => {
        const exists = prev.some((l) => l.id === saved.id);
        return exists
          ? prev.map((l) => (l.id === saved.id ? saved : l))
          : [saved, ...prev];
      });
      setFeedback({
        type: 'success',
        message: `Saved "${saved.name}" (${saved.totalSeats} seats).`,
      });
      router.refresh();
    });
  }

  function handleDeleteLayout(layoutId: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteCoachLayoutAction(layoutId);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error });
        setConfirmDeleteId(null);
        return;
      }

      const remaining = savedLayouts.filter((l) => l.id !== layoutId);
      setSavedLayouts(remaining);
      setConfirmDeleteId(null);

      if (editingId === layoutId) {
        setViewMode('list');
      }

      setFeedback({
        type: 'success',
        message: 'Coach layout deleted.',
      });
      router.refresh();
    });
  }

  function handleDeckTabKeyDown(e: React.KeyboardEvent<HTMLButtonElement>, deck: DeckType) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      const nextDeck: DeckType = deck === 'LOWER' ? 'UPPER' : 'LOWER';
      setActiveDeck(nextDeck);
      setSelectedCoord(null);
    }
  }

  // ---------------------------------------------------------------------------
  // LIST VIEW ON LOAD
  // ---------------------------------------------------------------------------
  if (viewMode === 'list') {
    return (
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
              Coach Layouts
            </h1>
            <p className="mt-0.5 text-xs text-zinc-500">
              Seating plans, sleeper berths, and side-by-side safety pairs for {operatorName}.
            </p>
          </div>

          <Button type="button" onClick={() => startNewLayout()}>
            <Plus className="size-4" aria-hidden="true" />
            New Layout
          </Button>
        </div>

        {feedback && (
          <div
            role={feedback.type === 'error' ? 'alert' : 'status'}
            aria-live="polite"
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

        <div className={cn(SURFACE_CARD_CLASS, 'overflow-hidden')}>
          {savedLayouts.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-zinc-950">No coach layouts yet</p>
              <p className="mt-1 text-xs text-zinc-500">
                Start from a ready-made bus template or build a custom deck layout.
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2">
                {COACH_PRESET_SUMMARIES.map((preset) => (
                  <Button
                    key={preset.id}
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => startNewLayout(preset.id)}
                  >
                    {preset.label} ({preset.totalSeats})
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="visually-hidden">Saved coach layouts</caption>
                <thead className="border-b border-zinc-100 text-zinc-500">
                  <tr>
                    <th scope="col" className="px-6 py-3.5 font-medium">
                      Layout Name
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-medium">
                      Bus Type
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-medium">
                      Configuration
                    </th>
                    <th scope="col" className="px-4 py-3.5 text-right font-medium">
                      Capacity
                    </th>
                    <th scope="col" className="px-6 py-3.5 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {savedLayouts.map((layout) => (
                    <tr
                      key={layout.id}
                      className="transition-colors hover:bg-zinc-50/70"
                    >
                      <td className="px-6 py-4 align-middle">
                        <button
                          type="button"
                          onClick={() => openLayoutInEditor(layout)}
                          className="cursor-pointer text-left font-semibold text-zinc-950 hover:underline"
                        >
                          {toDisplayTitle(layout.name)}
                        </button>
                      </td>
                      <td className="px-4 py-4 align-middle text-zinc-600">
                        {toDisplayTitle(layout.busType)}
                      </td>
                      <td className="px-4 py-4 align-middle">
                        <Badge variant="secondary">
                          {layout.decks === 2 ? 'Double Deck' : 'Single Deck'}
                        </Badge>
                      </td>
                      <td className="px-4 py-4 text-right align-middle font-semibold text-zinc-950 tabular-nums">
                        {layout.totalSeats} seats
                      </td>
                      <td className="px-6 py-4 text-right align-middle">
                        <div className="inline-flex items-center justify-end gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => openLayoutInEditor(layout)}
                          >
                            Edit
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => handleDuplicateLayout(layout)}
                          >
                            <Copy className="size-3.5" aria-hidden="true" />
                            Duplicate
                          </Button>

                          {confirmDeleteId === layout.id ? (
                            <div className="inline-flex items-center gap-1 pl-1">
                              <Button
                                type="button"
                                variant="destructive"
                                size="sm"
                                className="h-7 px-2.5 text-xs"
                                onClick={() => handleDeleteLayout(layout.id)}
                                disabled={isPending}
                              >
                                Confirm
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-xs"
                                onClick={() => setConfirmDeleteId(null)}
                              >
                                Cancel
                              </Button>
                            </div>
                          ) : (
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmDeleteId(layout.id)}
                              className="text-zinc-400 hover:bg-red-50 hover:text-red-700"
                              aria-label={`Delete ${layout.name}`}
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    );
  }

  // ---------------------------------------------------------------------------
  // FOCUSED FULL-HEIGHT WORKSPACE
  // ---------------------------------------------------------------------------
  return (
    <div className="mx-auto flex min-h-[calc(100vh-7rem)] max-w-[1440px] flex-col gap-5">
      {/* Slim Top Workspace Toolbar */}
      <div className={cn(SURFACE_CARD_CLASS, 'flex flex-wrap items-center justify-between gap-3 px-4 py-3')}>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => {
              setViewMode('list');
              setFeedback(null);
            }}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Layouts
          </Button>

          <div className="hidden h-5 w-px bg-zinc-200 sm:block" />

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={layoutNameId} className="visually-hidden">
              Layout name
            </label>
            <Input
              id={layoutNameId}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Layout name"
              className="h-8 w-52 text-xs font-medium"
            />
            <label htmlFor={busTypeId} className="visually-hidden">
              Bus type
            </label>
            <Input
              id={busTypeId}
              value={busType}
              onChange={(e) => setBusType(e.target.value)}
              placeholder="Bus type"
              className="h-8 w-40 text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={presetSelectId} className="visually-hidden">
            Load preset template
          </label>
          <Select
            id={presetSelectId}
            value=""
            onChange={(e) => {
              const val = e.target.value;
              if (val === 'BLANK') {
                startBlankCanvas();
              } else if (val) {
                loadPreset(val as CoachPresetId);
              }
            }}
            className="h-8 w-40 text-xs"
          >
            <option value="">Templates...</option>
            {COACH_PRESET_SUMMARIES.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label} ({p.totalSeats})
              </option>
            ))}
            <option value="BLANK">Blank Canvas</option>
          </Select>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleAutoNumberAll}
          >
            <Hash className="size-3.5" aria-hidden="true" />
            Auto-Number
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleRecomputeAdjacency}
          >
            <Link2 className="size-3.5" aria-hidden="true" />
            Link Pairs
          </Button>

          <Button
            type="button"
            size="sm"
            onClick={handleSaveLayout}
            disabled={isPending || validationIssues.length > 0}
          >
            <Save className="size-3.5" aria-hidden="true" />
            {isPending ? 'Saving...' : editingId ? 'Update Layout' : 'Save Layout'}
          </Button>
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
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

      {/* Main 2-Column Workspace: Canvas (Flex) + Seat Inspector (300px) */}
      <div className="grid flex-1 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* Left: Deck Canvas Surface */}
        <section className={cn(SURFACE_CARD_CLASS, 'flex flex-col')}>
          {/* Deck Tabs + Grid Size Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-6 py-3">
            <div role="tablist" aria-label="Coach Deck" className="inline-flex items-center rounded-lg bg-zinc-100/90 p-1">
              {(['LOWER', 'UPPER'] as const).map((deck) => {
                const selected = activeDeck === deck;
                const count =
                  deck === 'LOWER' ? summary.lowerSeats : summary.upperSeats;
                return (
                  <button
                    key={deck}
                    type="button"
                    role="tab"
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => {
                      setActiveDeck(deck);
                      setSelectedCoord(null);
                    }}
                    onKeyDown={(e) => handleDeckTabKeyDown(e, deck)}
                    className={cn(
                      'inline-flex h-7 cursor-pointer items-center gap-2 rounded-md px-3 text-xs font-medium transition-all',
                      selected
                        ? 'bg-white text-zinc-950 shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                        : 'text-zinc-600 hover:text-zinc-950',
                    )}
                  >
                    <span>{deck === 'LOWER' ? 'Lower Deck' : 'Upper Deck'}</span>
                    <span
                      className={cn(
                        'text-[11px] tabular-nums',
                        selected ? 'text-zinc-500' : 'text-zinc-400',
                      )}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-3 text-xs text-zinc-500">
              <div className="flex items-center gap-1.5">
                <Label htmlFor={rowsInputId} className="text-[11px] text-zinc-500">
                  Rows
                </Label>
                <Input
                  id={rowsInputId}
                  type="number"
                  min={2}
                  max={20}
                  value={deckDimensions.rows}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val >= 2 && val <= 20) {
                      handleResizeDeck(val, deckDimensions.cols);
                    }
                  }}
                  className="h-7 w-16 px-2 text-xs tabular-nums"
                />
              </div>

              <div className="flex items-center gap-1.5">
                <Label htmlFor={colsInputId} className="text-[11px] text-zinc-500">
                  Cols
                </Label>
                <Input
                  id={colsInputId}
                  type="number"
                  min={3}
                  max={7}
                  value={deckDimensions.cols}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (Number.isFinite(val) && val >= 3 && val <= 7) {
                      handleResizeDeck(deckDimensions.rows, val);
                    }
                  }}
                  className="h-7 w-16 px-2 text-xs tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Slim Brush Bar */}
          <div className="flex flex-wrap items-center gap-1.5 border-b border-zinc-100 bg-zinc-50/60 px-6 py-2.5">
            {PAINT_TOOLS.map((tool) => {
              const Icon = tool.icon;
              const active = paintTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setPaintTool(tool.id)}
                  className={cn(
                    'inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-xs font-medium transition-colors',
                    active
                      ? 'bg-zinc-950 text-white shadow-2xs'
                      : 'text-zinc-600 hover:bg-zinc-200/70 hover:text-zinc-950',
                  )}
                >
                  <Icon className="size-3.5" aria-hidden="true" />
                  <span>{tool.label}</span>
                </button>
              );
            })}
          </div>

          {/* 2D Grid Canvas */}
          <div className="flex flex-1 flex-col items-center justify-center p-6">
            {activeDeck === 'UPPER' && summary.upperSeats === 0 && (
              <p className="mb-4 text-xs text-zinc-500">
                Upper deck is empty (single-deck bus). Paint berths below to add an upper deck.
              </p>
            )}

            <div className="w-full max-w-2xl rounded-2xl bg-zinc-50/90 p-5 select-none">
              <div className="mb-3 flex items-center justify-between border-b border-zinc-200/70 pb-2 text-[11px] font-medium text-zinc-400">
                <span>{activeDeck === 'LOWER' ? 'Lower Deck' : 'Upper Deck'}</span>
                <span>Front / Driver ↑</span>
              </div>

              <div className="overflow-x-auto pb-1">
                <div
                  className="mx-auto grid gap-1.5"
                  style={{
                    width: 'fit-content',
                    gridTemplateColumns: `24px repeat(${deckDimensions.cols}, minmax(56px, 68px))`,
                    gridTemplateRows: `18px repeat(${deckDimensions.rows}, 46px)`,
                  }}
                >
                  <div />
                  {Array.from({ length: deckDimensions.cols }, (_, c) => (
                    <div
                      key={`col-hdr-${c}`}
                      className="flex items-center justify-center text-[10px] font-medium text-zinc-400 tabular-nums"
                    >
                      C{c + 1}
                    </div>
                  ))}

                  {Array.from({ length: deckDimensions.rows }, (_, r) => (
                    <div
                      key={`row-hdr-${r}`}
                      style={{ gridColumn: 1, gridRow: r + 2 }}
                      className="flex items-center justify-center text-[10px] font-medium text-zinc-400 tabular-nums"
                    >
                      R{r + 1}
                    </div>
                  ))}

                  {Array.from({ length: deckDimensions.rows }, (_, r) =>
                    Array.from({ length: deckDimensions.cols }, (_, c) => {
                      const slotKey = `${activeDeck}:${r}:${c}`;
                      const entry = slotLookup.get(`${r}:${c}`);

                      if (entry && !entry.isAnchor) {
                        return null;
                      }

                      const cell = entry?.cell ?? {
                        seat_code: null,
                        deck: activeDeck,
                        row: r,
                        col: c,
                        row_span: 1,
                        col_span: 1,
                        type: 'EMPTY' as const,
                        is_window: false,
                        adjacent_seat_code: null,
                        gender_quota: null,
                      };

                      const isBookable = isBookableCellType(cell.type);
                      const isSelected =
                        selectedCoord?.deck === activeDeck &&
                        selectedCoord.row === cell.row &&
                        selectedCoord.col === cell.col;
                      const isAdjacentPartner =
                        Boolean(selectedCell) &&
                        selectedCell?.deck === activeDeck &&
                        isBookable &&
                        ((selectedCell?.adjacent_seat_code &&
                          selectedCell.adjacent_seat_code === cell.seat_code) ||
                          (cell.adjacent_seat_code &&
                            cell.adjacent_seat_code === selectedCell?.seat_code));
                      const isOutOfBounds = hoverOutOfBounds === slotKey;

                      return (
                        <button
                          key={slotKey}
                          type="button"
                          style={{
                            gridColumn: `${c + 2} / span ${cell.col_span}`,
                            gridRow: `${r + 2} / span ${cell.row_span}`,
                          }}
                          onPointerDown={(e) => {
                            if (e.button !== 0) return;
                            e.preventDefault();
                            isPaintingRef.current = true;
                            strokeCoveredRef.current.clear();
                            applyPaintAtSlot(r, c, true);
                          }}
                          onPointerEnter={() => {
                            if (isPaintingRef.current) {
                              applyPaintAtSlot(r, c, false);
                            }
                          }}
                          onClick={(e) => {
                            if (e.detail === 0) {
                              applyPaintAtSlot(r, c, true);
                            }
                          }}
                          aria-label={
                            isBookable
                              ? `Row ${r + 1} Col ${c + 1}: ${cell.type} ${cell.seat_code ?? ''}${cell.is_window ? ', window' : ''}${cell.adjacent_seat_code ? `, paired with ${cell.adjacent_seat_code}` : ''}`
                              : `Row ${r + 1} Col ${c + 1}: ${cell.type}`
                          }
                          className={cn(
                            'relative flex cursor-pointer flex-col items-center justify-center rounded-lg border text-xs transition-all focus-visible:outline-2 focus-visible:outline-zinc-950',
                            cell.type === 'EMPTY' &&
                              'border-dashed border-zinc-200 bg-white/50 text-zinc-300 hover:border-zinc-300 hover:bg-white',
                            cell.type === 'AISLE' &&
                              'border-transparent bg-zinc-100/70 text-[9px] font-medium text-zinc-400',
                            cell.type === 'SEATER' &&
                              'border-zinc-200 bg-white text-zinc-950 shadow-2xs hover:border-zinc-400',
                            cell.type === 'SLEEPER' &&
                              'border-zinc-300 bg-white text-zinc-950 shadow-2xs hover:border-zinc-500',
                            isSelected &&
                              'ring-2 ring-zinc-950 ring-offset-1 border-zinc-950',
                            isAdjacentPartner &&
                              'ring-2 ring-rose-400 ring-offset-1 border-rose-400 bg-rose-50/40',
                            isOutOfBounds && 'border-red-400 bg-red-50',
                          )}
                        >
                          {cell.type === 'EMPTY' && (
                            <span aria-hidden="true" className="text-[10px]">
                              ·
                            </span>
                          )}
                          {cell.type === 'AISLE' && (
                            <span aria-hidden="true">Aisle</span>
                          )}
                          {isBookable && (
                            <>
                              {cell.type === 'SLEEPER' && (
                                <span
                                  aria-hidden="true"
                                  className="absolute top-1 inset-x-2 h-1 rounded-full bg-zinc-200"
                                />
                              )}
                              <span className="text-xs font-semibold leading-none text-zinc-950 tabular-nums">
                                {cell.seat_code}
                              </span>
                              <div className="mt-1 flex items-center gap-1 text-[9px] leading-none text-zinc-400">
                                <span>{cell.type === 'SLEEPER' ? 'Bed' : 'Seat'}</span>
                                {cell.is_window && (
                                  <span className="font-semibold text-zinc-600">· W</span>
                                )}
                                {cell.adjacent_seat_code && (
                                  <span className="text-zinc-500 tabular-nums">
                                    ↔{cell.adjacent_seat_code}
                                  </span>
                                )}
                              </div>
                              {cell.gender_quota && (
                                <span
                                  className={cn(
                                    'absolute top-0.5 right-0.5 rounded px-1 text-[9px] font-semibold',
                                    cell.gender_quota === 'FEMALE_ONLY'
                                      ? 'bg-rose-50 text-rose-700'
                                      : 'bg-sky-50 text-sky-700',
                                  )}
                                >
                                  {cell.gender_quota === 'FEMALE_ONLY' ? 'F' : 'M'}
                                </span>
                              )}
                            </>
                          )}
                        </button>
                      );
                    }),
                  )}
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200/70 pt-3 text-xs text-zinc-500 tabular-nums">
                <div className="flex flex-wrap items-center gap-4">
                  <span>
                    Total <strong className="text-zinc-950">{summary.totalSeats}</strong>
                  </span>
                  <span>
                    Seaters <strong className="text-zinc-950">{summary.seaterCount}</strong>
                  </span>
                  <span>
                    Sleepers <strong className="text-zinc-950">{summary.sleeperCount}</strong>
                  </span>
                  <span>
                    Paired <strong className="text-zinc-950">{summary.pairedSeatsCount}</strong>
                  </span>
                </div>
                <span className="text-[11px] text-zinc-400">Rear</span>
              </div>
            </div>
          </div>
        </section>

        {/* Right: Clean Inspector Panel */}
        <aside className={cn(SURFACE_CARD_CLASS, 'flex flex-col justify-between p-6')}>
          <div className="space-y-5">
            <div>
              <h2 className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
                Seat Inspector
              </h2>
              <p className="mt-0.5 text-xs text-zinc-500">
                {selectedCell && isBookableCellType(selectedCell.type)
                  ? `${selectedCell.deck === 'LOWER' ? 'Lower' : 'Upper'} Deck · Seat ${selectedCell.seat_code}`
                  : 'Click a seat on the grid to inspect or edit it.'}
              </p>
            </div>

            {selectedCell && isBookableCellType(selectedCell.type) ? (
              <div className="space-y-4 border-t border-zinc-100 pt-4">
                <div className="space-y-1.5">
                  <Label htmlFor={seatCodeInputId}>Seat Number</Label>
                  <Input
                    id={seatCodeInputId}
                    value={selectedCell.seat_code ?? ''}
                    maxLength={16}
                    onChange={(e) => {
                      const raw = e.target.value.toUpperCase();
                      updateSelectedCell(
                        (c) => ({
                          ...c,
                          seat_code: raw.length > 0 ? raw : c.seat_code,
                        }),
                        { markManualCode: true },
                      );
                    }}
                  />
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={adjSelectId}>Side-by-Side Pair (Ladies Safety)</Label>
                  <Select
                    id={adjSelectId}
                    value={selectedCell.adjacent_seat_code ?? ''}
                    onChange={(e) => {
                      const val = e.target.value || null;
                      updateSelectedCell(
                        (c) => ({ ...c, adjacent_seat_code: val }),
                        { markManualAdjacency: true },
                      );
                    }}
                  >
                    <option value="">None (Solo seat)</option>
                    {sameDeckOtherBookableSeats.map((other) => (
                      <option key={other.seat_code} value={other.seat_code ?? ''}>
                        {other.seat_code} (R{other.row + 1}, C{other.col + 1})
                      </option>
                    ))}
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor={quotaSelectId}>Passenger Rule</Label>
                  <Select
                    id={quotaSelectId}
                    value={selectedCell.gender_quota ?? ''}
                    onChange={(e) => {
                      const val = (e.target.value || null) as SeatGenderQuota | null;
                      updateSelectedCell((c) => ({ ...c, gender_quota: val }));
                    }}
                  >
                    <option value="">Standard (Ladies safety rule)</option>
                    <option value="FEMALE_ONLY">Women Only</option>
                    <option value="MALE_ONLY">Men Only</option>
                  </Select>
                </div>

                <label
                  htmlFor={windowCheckId}
                  className="flex cursor-pointer items-center gap-2 pt-1 text-xs font-medium text-zinc-700"
                >
                  <input
                    id={windowCheckId}
                    type="checkbox"
                    checked={selectedCell.is_window}
                    onChange={(e) =>
                      updateSelectedCell((c) => ({
                        ...c,
                        is_window: e.target.checked,
                      }))
                    }
                    className="size-4 rounded border-zinc-300 accent-zinc-950"
                  />
                  <span>Window Seat</span>
                </label>

                <div className="border-t border-zinc-100 pt-4">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="w-full text-red-600 hover:bg-red-50 hover:text-red-700"
                    onClick={() => {
                      const res = paintCellOnGrid({
                        cells: grid,
                        deck: selectedCell.deck,
                        row: selectedCell.row,
                        col: selectedCell.col,
                        tool: 'EMPTY',
                        deckRows: deckDimensions.rows,
                        deckCols: deckDimensions.cols,
                        manualAdjacencySeatCodes: manualAdjacencyCodes,
                      });
                      setGrid(res.cells);
                      setSelectedCoord(null);
                    }}
                  >
                    <Eraser className="size-3.5" aria-hidden="true" />
                    Remove Seat
                  </Button>
                </div>
              </div>
            ) : (
              <div className="space-y-2 border-t border-zinc-100 pt-4 text-xs leading-relaxed text-zinc-500">
                <p>
                  Click or drag on the deck to place seats, sleepers, or aisles. Side-by-side
                  seats link automatically for women&apos;s safety rules.
                </p>
              </div>
            )}
          </div>

          <div className="mt-6 border-t border-zinc-100 pt-4 text-xs">
            {validationIssues.length === 0 ? (
              <div className="flex items-center gap-2 text-emerald-700">
                <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                <span>
                  Ready to save · {summary.totalSeats} seats ({summary.decks} deck
                  {summary.decks === 2 ? 's' : ''})
                </span>
              </div>
            ) : (
              <div className="flex items-start gap-2 text-red-600">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>{validationIssues[0]}</span>
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
