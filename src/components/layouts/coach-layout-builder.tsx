'use client';

import {
  AlertCircle,
  Armchair,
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
  Sparkles,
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
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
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
  hint: string;
  icon: typeof MousePointer2;
}> = [
  { id: 'SELECT', label: 'Select', hint: 'Inspect seat', icon: MousePointer2 },
  { id: 'SEATER', label: 'Seater 1×1', hint: 'Standard seat', icon: Armchair },
  { id: 'SLEEPER_V', label: 'Sleeper 2×1', hint: 'Vertical berth', icon: BedDouble },
  {
    id: 'SLEEPER_H',
    label: 'Sleeper 1×2',
    hint: 'Horizontal berth',
    icon: RectangleHorizontal,
  },
  { id: 'AISLE', label: 'Aisle', hint: 'Corridor gap', icon: Columns3 },
  { id: 'EMPTY', label: 'Empty', hint: 'Clear cell', icon: Eraser },
];

export function CoachLayoutBuilder({
  operatorName,
  initialLayouts,
}: CoachLayoutBuilderProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [savedLayouts, setSavedLayouts] = useState<CoachLayoutRecord[]>(initialLayouts);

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

  // Build map of covered coordinates -> cell so grid slots render cleanly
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
    setFeedback({
      type: 'success',
      message: `Loaded preset "${next.name}". Customize cells or save directly.`,
    });
  }

  function loadSavedLayout(layout: CoachLayoutRecord) {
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
  }

  function startNewBlankLayout() {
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
    setFeedback({
      type: 'success',
      message: `Loaded copy of "${layout.name}". Click Save Layout to persist as new.`,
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

    // If initial click lands on an existing seat of the matching tool type, select it for inspection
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

    // Prevent multi-cell sleepers from overwriting the second half of a sleeper placed in this same drag stroke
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
      message: `Auto-numbered seats (L1.. / U1..) and recomputed side-by-side adjacency.`,
    });
  }

  function handleRecomputeAdjacency() {
    setManualAdjacencyCodes(new Set());
    setGrid((prev) => computeAdjacentSeatCodes(prev));
    setFeedback({
      type: 'success',
      message: 'Recomputed adjacent_seat_code pairs across both decks.',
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

      // If seat_code was renamed, keep existing adjacency pointers referencing the new seat_code
      if (
        oldCode &&
        updatedCell.seat_code &&
        oldCode !== updatedCell.seat_code
      ) {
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

    // Strip pure EMPTY cells on an unused upper deck so single-deck layouts remain crisp,
    // while keeping grid coordinates intact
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
        message: parsed.error.issues[0]?.message ?? 'Layout validation failed',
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
        message: `Saved "${saved.name}" (${saved.totalSeats} seats, ${saved.decks} deck${saved.decks === 2 ? 's' : ''}) to PostgreSQL.`,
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
        if (remaining[0]) {
          loadSavedLayout(remaining[0]);
        } else {
          startNewBlankLayout();
        }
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

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      {/* Top Action Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              Visual Coach Layout Builder
            </h1>
            <Badge variant={editingId ? 'available' : 'secondary'}>
              {editingId ? 'Saved Layout' : 'New Draft'}
            </Badge>
          </div>
          <p className="text-xs text-slate-500">
            Configure Lower &amp; Upper decks, 2-cell sleepers, auto-numbering, and
            side-by-side Ladies Adjacency pairs for{' '}
            <span className="font-medium text-slate-700">{operatorName}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={startNewBlankLayout}
            disabled={isPending}
          >
            <Plus className="size-3.5" aria-hidden="true" />
            New Blank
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

      {/* One-Click Presets Strip */}
      <Card className="border-slate-200 bg-white">
        <CardContent className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
            <Sparkles className="size-3.5 text-slate-700" aria-hidden="true" />
            <span>One-Click Coach Presets</span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {COACH_PRESET_SUMMARIES.map((preset) => (
              <Button
                key={preset.id}
                type="button"
                variant="outline"
                size="sm"
                onClick={() => loadPreset(preset.id)}
                disabled={isPending}
                className="h-8 text-xs"
              >
                <span>{preset.label}</span>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] text-slate-700">
                  {preset.totalSeats}
                </span>
              </Button>
            ))}
          </div>
        </CardContent>
      </Card>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={cn(
            'flex items-center gap-2 rounded-md border px-3.5 py-2.5 text-xs font-medium',
            feedback.type === 'error'
              ? 'border-red-200 bg-red-50 text-red-900'
              : 'border-emerald-200 bg-emerald-50 text-emerald-900',
          )}
        >
          {feedback.type === 'error' ? (
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
          )}
          <span>{feedback.message}</span>
        </div>
      )}

      {/* Main 3-Column Builder Workbench */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[260px_minmax(0,1fr)_280px]">
        {/* Left: Saved Layouts Library */}
        <Card className="border-slate-200 bg-white h-fit">
          <CardHeader className="px-4 py-3">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Saved Layouts ({savedLayouts.length})
            </CardTitle>
            <CardDescription>Click to edit or duplicate</CardDescription>
          </CardHeader>
          <CardContent className="p-2">
            {savedLayouts.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 px-3 py-6 text-center text-xs text-slate-500">
                No saved coach layouts yet. Load a preset or paint seats on the canvas,
                then click Save Layout.
              </div>
            ) : (
              <ul className="space-y-1.5">
                {savedLayouts.map((layout) => {
                  const isActive = editingId === layout.id;
                  return (
                    <li
                      key={layout.id}
                      className={cn(
                        'rounded-md border p-2.5 transition-colors',
                        isActive
                          ? 'border-slate-900 bg-slate-50'
                          : 'border-slate-200 bg-white hover:border-slate-300',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => loadSavedLayout(layout)}
                        className="w-full text-left"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">
                            {layout.name}
                          </span>
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {layout.totalSeats}
                          </Badge>
                        </div>
                        <p className="mt-0.5 text-[11px] text-slate-500">
                          {layout.busType} · {layout.decks === 2 ? '2 Decks' : '1 Deck'}
                        </p>
                      </button>

                      <div className="mt-2 flex items-center justify-end gap-1 border-t border-slate-100 pt-1.5">
                        <button
                          type="button"
                          onClick={() => handleDuplicateLayout(layout)}
                          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                        >
                          <Copy className="size-3" aria-hidden="true" />
                          Duplicate
                        </button>

                        {confirmDeleteId === layout.id ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteLayout(layout.id)}
                              disabled={isPending}
                              className="rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-semibold text-white hover:bg-red-700"
                            >
                              Confirm
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"
                            >
                              Cancel
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(layout.id)}
                            className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-red-700 hover:bg-red-50"
                          >
                            <Trash2 className="size-3" aria-hidden="true" />
                            Delete
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Center: Metadata + Deck Toggle + Paint Palette + 2D Grid Canvas */}
        <div className="space-y-4 min-w-0">
          {/* Metadata & Grid Dimensions */}
          <Card className="border-slate-200 bg-white">
            <CardContent className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <Label htmlFor={layoutNameId}>Layout Name</Label>
                <Input
                  id={layoutNameId}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Volvo B11R 2+1 Sleeper"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor={busTypeId}>Bus Type Label</Label>
                <Input
                  id={busTypeId}
                  value={busType}
                  onChange={(e) => setBusType(e.target.value)}
                  placeholder="e.g. 2+1 AC Sleeper"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor={rowsInputId}>
                  {activeDeck === 'LOWER' ? 'Lower' : 'Upper'} Rows (2–20)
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
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor={colsInputId}>
                  {activeDeck === 'LOWER' ? 'Lower' : 'Upper'} Cols (3–7)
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
                />
              </div>
            </CardContent>
          </Card>

          {/* Deck Tabs & Paint Brush Toolbar */}
          <Card className="border-slate-200 bg-white">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 pt-2.5">
              {/* Accessible Deck Tablist */}
              <div role="tablist" aria-label="Coach Deck" className="flex items-center gap-1">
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
                        'relative flex items-center gap-2 px-3.5 py-2 text-xs font-semibold transition-colors',
                        selected
                          ? 'text-slate-900 after:absolute after:inset-x-0 after:bottom-0 after:border-b-2 after:border-slate-900'
                          : 'text-slate-500 hover:text-slate-800',
                      )}
                    >
                      <span>{deck === 'LOWER' ? 'Lower Deck' : 'Upper Deck'}</span>
                      <span
                        className={cn(
                          'rounded px-1.5 py-0.5 font-mono text-[10px]',
                          selected
                            ? 'bg-slate-900 text-white'
                            : 'bg-slate-100 text-slate-600',
                        )}
                      >
                        {count}
                      </span>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pb-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleAutoNumberAll}
                  className="h-7 px-2.5 text-[11px]"
                >
                  <Hash className="size-3" aria-hidden="true" />
                  Auto-Number (L/U)
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRecomputeAdjacency}
                  className="h-7 px-2.5 text-[11px]"
                >
                  <Link2 className="size-3" aria-hidden="true" />
                  Recompute Adjacency
                </Button>
              </div>
            </div>

            {/* Paint Tools */}
            <div className="flex flex-wrap items-center gap-1.5 border-b border-slate-200 bg-slate-50/70 px-4 py-2.5">
              <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Brush:
              </span>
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
                      'inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors',
                      active
                        ? 'border-slate-900 bg-slate-900 text-white shadow-2xs'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100',
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden="true" />
                    <span>{tool.label}</span>
                  </button>
                );
              })}
            </div>

            {/* 2D Interactive Grid Canvas */}
            <CardContent className="p-4 sm:p-6">
              {activeDeck === 'UPPER' && summary.upperSeats === 0 && (
                <div className="mb-4 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  Upper deck currently has 0 berths (saved as a 1-deck coach). Paint{' '}
                  <strong className="text-slate-900">Sleeper</strong> or{' '}
                  <strong className="text-slate-900">Seater</strong> cells below to
                  convert this layout to a 2-deck coach.
                </div>
              )}

              <div className="flex flex-col items-center">
                {/* Coach Shell Container */}
                <div className="w-full max-w-2xl rounded-xl border border-slate-300 bg-slate-50/60 p-4 shadow-xs select-none">
                  {/* Bus Front Header */}
                  <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                    <span>{activeDeck} DECK · FRONT</span>
                    <span className="rounded border border-slate-200 bg-white px-2 py-0.5 font-mono text-[10px] text-slate-700">
                      DRIVER CABIN →
                    </span>
                  </div>

                  {/* Interactive Grid */}
                  <div className="overflow-x-auto pb-2">
                    <div
                      className="mx-auto grid gap-1.5"
                      style={{
                        width: 'fit-content',
                        gridTemplateColumns: `28px repeat(${deckDimensions.cols}, minmax(56px, 68px))`,
                        gridTemplateRows: `20px repeat(${deckDimensions.rows}, 46px)`,
                      }}
                    >
                      {/* Top-left corner */}
                      <div />
                      {/* Column headers */}
                      {Array.from({ length: deckDimensions.cols }, (_, c) => (
                        <div
                          key={`col-hdr-${c}`}
                          className="flex items-center justify-center font-mono text-[10px] font-medium text-slate-400"
                        >
                          C{c}
                        </div>
                      ))}

                      {/* Row labels */}
                      {Array.from({ length: deckDimensions.rows }, (_, r) => (
                        <div
                          key={`row-hdr-${r}`}
                          style={{ gridColumn: 1, gridRow: r + 2 }}
                          className="flex items-center justify-center font-mono text-[10px] font-medium text-slate-400"
                        >
                          R{r}
                        </div>
                      ))}

                      {/* Render placed anchors & empty slots */}
                      {Array.from({ length: deckDimensions.rows }, (_, r) =>
                        Array.from({ length: deckDimensions.cols }, (_, c) => {
                          const slotKey = `${activeDeck}:${r}:${c}`;
                          const entry = slotLookup.get(`${r}:${c}`);

                          // Non-anchor covered cells are skipped in CSS grid because the anchor spans them!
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
                                // Keyboard activation (Enter / Space sends detail === 0)
                                if (e.detail === 0) {
                                  applyPaintAtSlot(r, c, true);
                                }
                              }}
                              aria-label={
                                isBookable
                                  ? `Row ${r} Col ${c}: ${cell.type} ${cell.seat_code ?? ''}${cell.is_window ? ', window' : ''}${cell.adjacent_seat_code ? `, adjacent ${cell.adjacent_seat_code}` : ''}`
                                  : `Row ${r} Col ${c}: ${cell.type}`
                              }
                              className={cn(
                                'relative flex flex-col items-center justify-center rounded-md border text-xs transition-all focus-visible:outline-2 focus-visible:outline-slate-900',
                                cell.type === 'EMPTY' &&
                                  'border-dashed border-slate-200 bg-white/50 text-slate-300 hover:border-slate-400 hover:bg-white',
                                cell.type === 'AISLE' &&
                                  'border-dotted border-slate-300 bg-slate-100/80 text-[9px] font-medium tracking-wider text-slate-400',
                                cell.type === 'SEATER' &&
                                  'border-slate-300 bg-white text-slate-900 shadow-2xs hover:border-slate-500',
                                cell.type === 'SLEEPER' &&
                                  'border-slate-400 bg-white text-slate-900 shadow-2xs hover:border-slate-700',
                                isSelected && 'ring-2 ring-slate-900 ring-offset-1 border-slate-900',
                                isAdjacentPartner &&
                                  'ring-2 ring-rose-500 ring-offset-1 border-rose-500 bg-rose-50/40',
                                isOutOfBounds && 'border-red-500 bg-red-50',
                              )}
                            >
                              {cell.type === 'EMPTY' && (
                                <span aria-hidden="true" className="text-[10px]">
                                  ·
                                </span>
                              )}
                              {cell.type === 'AISLE' && (
                                <span aria-hidden="true" className="uppercase">
                                  Aisle
                                </span>
                              )}
                              {isBookable && (
                                <>
                                  {cell.type === 'SLEEPER' && (
                                    <span
                                      aria-hidden="true"
                                      className="absolute top-1 inset-x-2 h-1 rounded-full bg-slate-200"
                                    />
                                  )}
                                  <span className="font-mono text-xs font-bold leading-none text-slate-900">
                                    {cell.seat_code}
                                  </span>
                                  <div className="mt-1 flex items-center gap-1 text-[9px] leading-none text-slate-500">
                                    <span>{cell.type === 'SLEEPER' ? 'SL' : 'ST'}</span>
                                    {cell.is_window && (
                                      <span className="rounded bg-slate-100 px-1 py-0.5 font-semibold text-slate-700">
                                        W
                                      </span>
                                    )}
                                    {cell.adjacent_seat_code && (
                                      <span className="font-mono text-slate-500">
                                        ↔{cell.adjacent_seat_code}
                                      </span>
                                    )}
                                  </div>
                                  {cell.gender_quota && (
                                    <span
                                      className={cn(
                                        'absolute top-0.5 right-0.5 rounded px-1 text-[9px] font-bold',
                                        cell.gender_quota === 'FEMALE_ONLY'
                                          ? 'bg-rose-100 text-rose-800'
                                          : 'bg-sky-100 text-sky-800',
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

                  {/* Bus Rear Footer & Summary */}
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 pt-2.5 text-[11px] text-slate-600">
                    <div className="flex flex-wrap items-center gap-3">
                      <span>
                        Total: <strong className="font-mono text-slate-900">{summary.totalSeats}</strong>
                      </span>
                      <span>
                        Seaters: <strong className="font-mono text-slate-900">{summary.seaterCount}</strong>
                      </span>
                      <span>
                        Sleepers: <strong className="font-mono text-slate-900">{summary.sleeperCount}</strong>
                      </span>
                      <span>
                        Decks: <strong className="font-mono text-slate-900">{summary.decks}</strong>
                      </span>
                      <span>
                        Adjacency Linked:{' '}
                        <strong className="font-mono text-slate-900">
                          {summary.pairedSeatsCount}
                        </strong>
                      </span>
                    </div>
                    <span className="font-mono text-[10px] uppercase text-slate-400">
                      REAR
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Right: Seat Inspector & Validation Checklist */}
        <div className="space-y-4">
          <Card className="border-slate-200 bg-white">
            <CardHeader className="px-4 py-3">
              <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Seat Inspector &amp; Adjacency
              </CardTitle>
              <CardDescription>
                Override seat code, window flag, or adjacent partner
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-3.5 p-4">
              {selectedCell && isBookableCellType(selectedCell.type) ? (
                <>
                  <div className="flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 text-xs">
                    <div>
                      <span className="font-mono font-bold text-slate-900">
                        {selectedCell.seat_code}
                      </span>
                      <span className="ml-2 text-slate-500">
                        {selectedCell.deck} · R{selectedCell.row} C{selectedCell.col} (
                        {selectedCell.row_span}×{selectedCell.col_span})
                      </span>
                    </div>
                    <Badge variant="outline">{selectedCell.type}</Badge>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={seatCodeInputId}>Seat Code Override</Label>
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

                  <div className="space-y-1">
                    <Label htmlFor={adjSelectId}>
                      Adjacent Seat Code (Ladies Rule)
                    </Label>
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
                      <option value="">None (Solo / Across Aisle)</option>
                      {sameDeckOtherBookableSeats.map((other) => (
                        <option key={other.seat_code} value={other.seat_code ?? ''}>
                          {other.seat_code} (R{other.row}, C{other.col})
                        </option>
                      ))}
                    </Select>
                    <p className="text-[11px] text-slate-500">
                      Side-by-side seats auto-link when painted. Highlighted in rose on
                      the grid.
                    </p>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={quotaSelectId}>Static Gender Quota</Label>
                    <Select
                      id={quotaSelectId}
                      value={selectedCell.gender_quota ?? ''}
                      onChange={(e) => {
                        const val = (e.target.value || null) as SeatGenderQuota | null;
                        updateSelectedCell((c) => ({ ...c, gender_quota: val }));
                      }}
                    >
                      <option value="">Dynamic (Ladies Adjacency Only)</option>
                      <option value="FEMALE_ONLY">Static FEMALE_ONLY</option>
                      <option value="MALE_ONLY">Static MALE_ONLY</option>
                    </Select>
                  </div>

                  <div className="flex items-center gap-2 pt-1">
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
                      className="size-4 rounded border-slate-300 accent-slate-900"
                    />
                    <Label htmlFor={windowCheckId}>Window Seat (W)</Label>
                  </div>

                  <div className="border-t border-slate-100 pt-3">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full text-red-700 hover:bg-red-50 hover:text-red-800"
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
                      Clear Selected Seat
                    </Button>
                  </div>
                </>
              ) : (
                <div className="space-y-2.5 text-xs text-slate-600">
                  <p>
                    Click or drag on the 2D deck canvas to paint{' '}
                    <strong className="text-slate-900">Seaters</strong>,{' '}
                    <strong className="text-slate-900">2-cell Sleepers</strong>,{' '}
                    <strong className="text-slate-900">Aisles</strong>, or{' '}
                    <strong className="text-slate-900">Empty</strong> slots.
                  </p>
                  <p>
                    Click any existing seat with the{' '}
                    <strong className="text-slate-900">Select</strong> tool (or tap a
                    seat of the active tool) to inspect and override its code or
                    adjacency partner.
                  </p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Zod Validation Status Card */}
          <Card className="border-slate-200 bg-white">
            <CardHeader className="px-4 py-3">
              <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-600">
                Schema Validation
              </CardTitle>
            </CardHeader>
            <CardContent className="p-4 text-xs">
              {validationIssues.length === 0 ? (
                <div className="flex items-center gap-2 text-emerald-800">
                  <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
                  <span>
                    Valid coach layout ({summary.totalSeats} seats across {summary.decks}{' '}
                    deck{summary.decks === 2 ? 's' : ''}). Ready to save.
                  </span>
                </div>
              ) : (
                <ul className="space-y-1.5 text-red-700">
                  {validationIssues.slice(0, 5).map((issue, idx) => (
                    <li key={`${issue}-${idx}`} className="flex items-start gap-1.5">
                      <AlertCircle className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                      <span>{issue}</span>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
