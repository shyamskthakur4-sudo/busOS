import type {
  CoachGridCell,
  DeckType,
  SeatCellType,
  SeatGenderQuota,
} from '@/lib/engine/types';

export type PaintTool =
  | 'SELECT'
  | 'SEATER'
  | 'SLEEPER_V'
  | 'SLEEPER_H'
  | 'AISLE'
  | 'EMPTY';

export type CoachPresetId =
  | 'sleeper-2-1-36'
  | 'seater-2-2-45'
  | 'combo-2-1-45'
  | 'blank-2-1';

export interface CoachPresetSummary {
  id: CoachPresetId;
  label: string;
  busType: string;
  description: string;
  totalSeats: number;
  decks: 1 | 2;
}

export interface CoachPresetPayload extends CoachPresetSummary {
  rows: number;
  cols: number;
  grid: CoachGridCell[];
}

export const COACH_PRESET_SUMMARIES: CoachPresetSummary[] = [
  {
    id: 'sleeper-2-1-36',
    label: '2+1 Sleeper 36-Berth',
    busType: '2+1 AC Sleeper',
    description: '18 Lower + 18 Upper vertical berths (6 bays per deck)',
    totalSeats: 36,
    decks: 2,
  },
  {
    id: 'seater-2-2-45',
    label: '2+2 Seater 45-Seat',
    busType: '2+2 AC Seater',
    description: '10 rows of 2+2 plus 5-seat rear bench on Lower deck',
    totalSeats: 45,
    decks: 1,
  },
  {
    id: 'combo-2-1-45',
    label: '2+1 Seater+Sleeper Combo',
    busType: '2+1 Seater+Sleeper Combo',
    description: '30 Lower seaters (10×3) + 15 Upper sleeper berths (5×3)',
    totalSeats: 45,
    decks: 2,
  },
];

export function isBookableCellType(type: SeatCellType): type is 'SEATER' | 'SLEEPER' {
  return type === 'SEATER' || type === 'SLEEPER';
}

export function getDeckDimensions(
  grid: CoachGridCell[],
  deck: DeckType,
  fallbackRows = 10,
  fallbackCols = 4,
): { rows: number; cols: number } {
  let maxRow = 0;
  let maxCol = 0;
  let found = false;

  for (const cell of grid) {
    if (cell.deck !== deck) continue;
    found = true;
    maxRow = Math.max(maxRow, cell.row + cell.row_span);
    maxCol = Math.max(maxCol, cell.col + cell.col_span);
  }

  if (!found) {
    return { rows: fallbackRows, cols: fallbackCols };
  }

  return {
    rows: Math.max(1, Math.min(24, maxRow)),
    cols: Math.max(2, Math.min(8, maxCol)),
  };
}

export function buildBlankDeckGrid(
  deck: DeckType,
  rows: number,
  cols: number,
): CoachGridCell[] {
  const cells: CoachGridCell[] = [];
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      cells.push({
        seat_code: null,
        deck,
        row: r,
        col: c,
        row_span: 1,
        col_span: 1,
        type: 'EMPTY',
        is_window: false,
        adjacent_seat_code: null,
        gender_quota: null,
      });
    }
  }
  return cells;
}

function rectsOverlap(
  a: { row: number; col: number; row_span: number; col_span: number },
  b: { row: number; col: number; row_span: number; col_span: number },
): boolean {
  return (
    a.row < b.row + b.row_span &&
    a.row + a.row_span > b.row &&
    a.col < b.col + b.col_span &&
    a.col + a.col_span > b.col
  );
}

/**
 * Automatically computes `adjacent_seat_code` for side-by-side bookable seats on each deck.
 * Seats separated by AISLE or EMPTY cells are never marked adjacent.
 * Preserves explicit manual overrides listed in `manualAdjacencyKeys` (`${deck}:${seat_code}`).
 */
export function computeAdjacentSeatCodes(
  cells: CoachGridCell[],
  manualAdjacencySeatCodes: ReadonlySet<string> = new Set(),
): CoachGridCell[] {
  const next = cells.map((cell) => ({ ...cell }));

  for (const deck of ['LOWER', 'UPPER'] as const) {
    const bookableIndices: number[] = [];
    for (let i = 0; i < next.length; i += 1) {
      const cell = next[i];
      if (cell.deck === deck && isBookableCellType(cell.type) && cell.seat_code) {
        bookableIndices.push(i);
      } else if (cell.deck === deck && !isBookableCellType(cell.type)) {
        cell.adjacent_seat_code = null;
      }
    }

    // Build horizontal adjacency list (touching col boundary with overlapping rows)
    const neighbors = new Map<number, number[]>();
    for (const idx of bookableIndices) {
      neighbors.set(idx, []);
    }

    for (let aPos = 0; aPos < bookableIndices.length; aPos += 1) {
      const idxA = bookableIndices[aPos];
      const cellA = next[idxA];
      for (let bPos = aPos + 1; bPos < bookableIndices.length; bPos += 1) {
        const idxB = bookableIndices[bPos];
        const cellB = next[idxB];

        const horizontalTouch =
          cellA.col + cellA.col_span === cellB.col ||
          cellB.col + cellB.col_span === cellA.col;
        const rowsOverlap =
          cellA.row < cellB.row + cellB.row_span &&
          cellB.row < cellA.row + cellA.row_span;

        if (horizontalTouch && rowsOverlap) {
          neighbors.get(idxA)?.push(idxB);
          neighbors.get(idxB)?.push(idxA);
        }
      }
    }

    // Connected components across touching horizontal neighbors
    const visited = new Set<number>();
    for (const startIdx of bookableIndices) {
      if (visited.has(startIdx)) continue;
      const queue = [startIdx];
      const component: number[] = [];
      visited.add(startIdx);

      while (queue.length > 0) {
        const cur = queue.shift()!;
        component.push(cur);
        for (const nbr of neighbors.get(cur) ?? []) {
          if (!visited.has(nbr)) {
            visited.add(nbr);
            queue.push(nbr);
          }
        }
      }

      component.sort((i, j) => {
        if (next[i].col !== next[j].col) return next[i].col - next[j].col;
        return next[i].row - next[j].row;
      });

      if (component.length === 1) {
        const onlyIdx = component[0];
        const code = next[onlyIdx].seat_code;
        if (!code || !manualAdjacencySeatCodes.has(code)) {
          next[onlyIdx].adjacent_seat_code = null;
        }
        continue;
      }

      // Check if component forms a simple left-to-right linear bench
      const isSimpleChain = component.every((idx) => (neighbors.get(idx)?.length ?? 0) <= 2);
      if (isSimpleChain) {
        for (let k = 0; k < component.length; k += 1) {
          const idx = component[k];
          const code = next[idx].seat_code;
          if (code && manualAdjacencySeatCodes.has(code)) {
            continue;
          }
          const targetIdx =
            k < component.length - 1 ? component[k + 1] : component[k - 1];
          next[idx].adjacent_seat_code = next[targetIdx].seat_code;
        }
      } else {
        // Mixed-height bench (e.g. a 2-row sleeper touching two 1-row seaters)
        for (const idx of component) {
          const code = next[idx].seat_code;
          if (code && manualAdjacencySeatCodes.has(code)) {
            continue;
          }
          const adjList = (neighbors.get(idx) ?? []).sort(
            (i, j) => next[i].row - next[j].row || next[i].col - next[j].col,
          );
          next[idx].adjacent_seat_code =
            adjList.length > 0 ? next[adjList[0]].seat_code : null;
        }
      }
    }
  }

  return next;
}

/**
 * Generates the next unused auto seat code (`L1, L2...` or `U1, U2...`).
 */
export function getNextSeatCode(
  cells: CoachGridCell[],
  deck: DeckType,
  excludeIndices: ReadonlySet<number> = new Set(),
): string {
  const prefix = deck === 'LOWER' ? 'L' : 'U';
  const used = new Set<string>();
  cells.forEach((cell, idx) => {
    if (!excludeIndices.has(idx) && cell.seat_code) {
      used.add(cell.seat_code.trim().toUpperCase());
    }
  });

  let n = 1;
  while (used.has(`${prefix}${n}`)) {
    n += 1;
  }
  return `${prefix}${n}`;
}

/**
 * Auto-numbers bookable seats in row-major order (`L1, L2...` on LOWER; `U1, U2...` on UPPER)
 * while preserving any explicitly overridden seat codes.
 */
export function autoNumberGridSeats(
  cells: CoachGridCell[],
  options: {
    preserveManualIndices?: ReadonlySet<number>;
    manualAdjacencySeatCodes?: ReadonlySet<string>;
  } = {},
): CoachGridCell[] {
  const preserveIndices = options.preserveManualIndices ?? new Set<number>();
  const next = cells.map((cell) => ({ ...cell }));

  const reservedCodes = new Set<string>();
  for (const idx of preserveIndices) {
    const code = next[idx]?.seat_code?.trim();
    if (code) reservedCodes.add(code.toUpperCase());
  }

  for (const deck of ['LOWER', 'UPPER'] as const) {
    const prefix = deck === 'LOWER' ? 'L' : 'U';
    const indices = next
      .map((cell, idx) => ({ cell, idx }))
      .filter(
        ({ cell, idx }) =>
          cell.deck === deck &&
          isBookableCellType(cell.type) &&
          !preserveIndices.has(idx),
      )
      .sort((a, b) => {
        if (a.cell.row !== b.cell.row) return a.cell.row - b.cell.row;
        return a.cell.col - b.cell.col;
      });

    let counter = 1;
    for (const { idx } of indices) {
      let candidate = `${prefix}${counter}`;
      while (reservedCodes.has(candidate)) {
        counter += 1;
        candidate = `${prefix}${counter}`;
      }
      reservedCodes.add(candidate);
      next[idx].seat_code = candidate;
      counter += 1;
    }
  }

  return computeAdjacentSeatCodes(next, options.manualAdjacencySeatCodes);
}

/**
 * Fills uncovered slots on a deck with EMPTY cells and sets `is_window` on outer columns.
 */
export function normalizeDeckCells(
  allCells: CoachGridCell[],
  deck: DeckType,
  rows: number,
  cols: number,
): CoachGridCell[] {
  const otherDeckCells = allCells.filter((c) => c.deck !== deck);
  const deckCells = allCells.filter(
    (c) =>
      c.deck === deck &&
      c.row >= 0 &&
      c.col >= 0 &&
      c.row + c.row_span <= rows &&
      c.col + c.col_span <= cols,
  );

  // Deduplicate overlapping cells (keep earlier/non-empty first)
  const kept: CoachGridCell[] = [];
  const occupied = new Set<string>();

  const prioritized = [...deckCells].sort((a, b) => {
    const aBook = isBookableCellType(a.type) ? 0 : a.type === 'AISLE' ? 1 : 2;
    const bBook = isBookableCellType(b.type) ? 0 : b.type === 'AISLE' ? 1 : 2;
    if (aBook !== bBook) return aBook - bBook;
    if (a.row !== b.row) return a.row - b.row;
    return a.col - b.col;
  });

  for (const cell of prioritized) {
    let conflict = false;
    for (let r = cell.row; r < cell.row + cell.row_span; r += 1) {
      for (let c = cell.col; c < cell.col + cell.col_span; c += 1) {
        if (occupied.has(`${r}:${c}`)) {
          conflict = true;
          break;
        }
      }
      if (conflict) break;
    }
    if (conflict) continue;

    for (let r = cell.row; r < cell.row + cell.row_span; r += 1) {
      for (let c = cell.col; c < cell.col + cell.col_span; c += 1) {
        occupied.add(`${r}:${c}`);
      }
    }
    kept.push({ ...cell });
  }

  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      if (!occupied.has(`${r}:${c}`)) {
        kept.push({
          seat_code: null,
          deck,
          row: r,
          col: c,
          row_span: 1,
          col_span: 1,
          type: 'EMPTY',
          is_window: false,
          adjacent_seat_code: null,
          gender_quota: null,
        });
      }
    }
  }

  kept.sort((a, b) => (a.row !== b.row ? a.row - b.row : a.col - b.col));
  return [...otherDeckCells, ...kept];
}

export function paintCellOnGrid(params: {
  cells: CoachGridCell[];
  deck: DeckType;
  row: number;
  col: number;
  tool: Exclude<PaintTool, 'SELECT'>;
  deckRows: number;
  deckCols: number;
  manualAdjacencySeatCodes?: ReadonlySet<string>;
}): {
  cells: CoachGridCell[];
  placedSeatCode: string | null;
  outOfBounds: boolean;
} {
  const {
    cells,
    deck,
    row,
    col,
    tool,
    deckRows,
    deckCols,
    manualAdjacencySeatCodes,
  } = params;

  const rowSpan = tool === 'SLEEPER_V' ? 2 : 1;
  const colSpan = tool === 'SLEEPER_H' ? 2 : 1;
  const cellType: SeatCellType =
    tool === 'SLEEPER_V' || tool === 'SLEEPER_H' ? 'SLEEPER' : tool;

  if (
    row < 0 ||
    col < 0 ||
    row + rowSpan > deckRows ||
    col + colSpan > deckCols
  ) {
    return { cells, placedSeatCode: null, outOfBounds: true };
  }

  const targetRect = { row, col, row_span: rowSpan, col_span: colSpan };
  const overlappingIndices = new Set<number>();
  let reusableSeatCode: string | null = null;
  let existingQuota: SeatGenderQuota | null = null;

  cells.forEach((cell, idx) => {
    if (cell.deck !== deck) return;
    if (rectsOverlap(cell, targetRect)) {
      overlappingIndices.add(idx);
      if (
        cell.row === row &&
        cell.col === col &&
        isBookableCellType(cell.type) &&
        cell.seat_code &&
        !reusableSeatCode
      ) {
        reusableSeatCode = cell.seat_code;
        existingQuota = cell.gender_quota ?? null;
      }
    }
  });

  const seatCode = isBookableCellType(cellType)
    ? (reusableSeatCode ?? getNextSeatCode(cells, deck, overlappingIndices))
    : null;

  const isWindow =
    isBookableCellType(cellType) && (col === 0 || col + colSpan === deckCols);

  const filtered = cells.filter((_, idx) => !overlappingIndices.has(idx));
  filtered.push({
    seat_code: seatCode,
    deck,
    row,
    col,
    row_span: rowSpan,
    col_span: colSpan,
    type: cellType,
    is_window: isWindow,
    adjacent_seat_code: null,
    gender_quota: isBookableCellType(cellType) ? existingQuota : null,
  });

  const normalized = normalizeDeckCells(filtered, deck, deckRows, deckCols);
  const withAdjacency = computeAdjacentSeatCodes(normalized, manualAdjacencySeatCodes);

  return {
    cells: withAdjacency,
    placedSeatCode: seatCode,
    outOfBounds: false,
  };
}

export function resizeDeckInGrid(params: {
  cells: CoachGridCell[];
  deck: DeckType;
  newRows: number;
  newCols: number;
  manualAdjacencySeatCodes?: ReadonlySet<string>;
}): CoachGridCell[] {
  const { cells, deck, newRows, newCols, manualAdjacencySeatCodes } = params;
  const rows = Math.max(2, Math.min(20, newRows));
  const cols = Math.max(3, Math.min(7, newCols));
  const normalized = normalizeDeckCells(cells, deck, rows, cols).map((cell) => {
    if (cell.deck !== deck || !isBookableCellType(cell.type)) return cell;
    return {
      ...cell,
      is_window: cell.col === 0 || cell.col + cell.col_span === cols,
    };
  });
  return computeAdjacentSeatCodes(normalized, manualAdjacencySeatCodes);
}

/**
 * Generates one of the built-in Phase 2 Coach Presets with exact seat counts & adjacency links.
 */
export function buildCoachPreset(presetId: CoachPresetId): CoachPresetPayload {
  if (presetId === 'sleeper-2-1-36') {
    const rows = 12;
    const cols = 4;
    const cells: CoachGridCell[] = [];

    for (const deck of ['LOWER', 'UPPER'] as const) {
      const prefix = deck === 'LOWER' ? 'L' : 'U';
      let num = 1;
      for (let bay = 0; bay < 6; bay += 1) {
        const r = bay * 2;
        const leftWin = `${prefix}${num}`;
        const leftAisle = `${prefix}${num + 1}`;
        const rightWin = `${prefix}${num + 2}`;
        num += 3;

        cells.push(
          {
            seat_code: leftWin,
            deck,
            row: r,
            col: 0,
            row_span: 2,
            col_span: 1,
            type: 'SLEEPER',
            is_window: true,
            adjacent_seat_code: leftAisle,
            gender_quota: null,
          },
          {
            seat_code: leftAisle,
            deck,
            row: r,
            col: 1,
            row_span: 2,
            col_span: 1,
            type: 'SLEEPER',
            is_window: false,
            adjacent_seat_code: leftWin,
            gender_quota: null,
          },
          {
            seat_code: null,
            deck,
            row: r,
            col: 2,
            row_span: 2,
            col_span: 1,
            type: 'AISLE',
            is_window: false,
            adjacent_seat_code: null,
            gender_quota: null,
          },
          {
            seat_code: rightWin,
            deck,
            row: r,
            col: 3,
            row_span: 2,
            col_span: 1,
            type: 'SLEEPER',
            is_window: true,
            adjacent_seat_code: null,
            gender_quota: null,
          },
        );
      }
    }

    return {
      ...COACH_PRESET_SUMMARIES[0],
      rows,
      cols,
      grid: computeAdjacentSeatCodes(cells),
    };
  }

  if (presetId === 'seater-2-2-45') {
    const rows = 11;
    const cols = 5;
    const cells: CoachGridCell[] = [];
    let num = 1;

    for (let r = 0; r < 10; r += 1) {
      const c0 = `L${num}`;
      const c1 = `L${num + 1}`;
      const c3 = `L${num + 2}`;
      const c4 = `L${num + 3}`;
      num += 4;

      cells.push(
        {
          seat_code: c0,
          deck: 'LOWER',
          row: r,
          col: 0,
          row_span: 1,
          col_span: 1,
          type: 'SEATER',
          is_window: true,
          adjacent_seat_code: c1,
          gender_quota: null,
        },
        {
          seat_code: c1,
          deck: 'LOWER',
          row: r,
          col: 1,
          row_span: 1,
          col_span: 1,
          type: 'SEATER',
          is_window: false,
          adjacent_seat_code: c0,
          gender_quota: null,
        },
        {
          seat_code: null,
          deck: 'LOWER',
          row: r,
          col: 2,
          row_span: 1,
          col_span: 1,
          type: 'AISLE',
          is_window: false,
          adjacent_seat_code: null,
          gender_quota: null,
        },
        {
          seat_code: c3,
          deck: 'LOWER',
          row: r,
          col: 3,
          row_span: 1,
          col_span: 1,
          type: 'SEATER',
          is_window: false,
          adjacent_seat_code: c4,
          gender_quota: null,
        },
        {
          seat_code: c4,
          deck: 'LOWER',
          row: r,
          col: 4,
          row_span: 1,
          col_span: 1,
          type: 'SEATER',
          is_window: true,
          adjacent_seat_code: c3,
          gender_quota: null,
        },
      );
    }

    // Rear 5-seat bench (row 10) -> 40 + 5 = 45 seats
    for (let c = 0; c < 5; c += 1) {
      cells.push({
        seat_code: `L${num}`,
        deck: 'LOWER',
        row: 10,
        col: c,
        row_span: 1,
        col_span: 1,
        type: 'SEATER',
        is_window: c === 0 || c === 4,
        adjacent_seat_code: null,
        gender_quota: null,
      });
      num += 1;
    }

    return {
      ...COACH_PRESET_SUMMARIES[1],
      rows,
      cols,
      grid: computeAdjacentSeatCodes(cells),
    };
  }

  if (presetId === 'combo-2-1-45') {
    const rows = 10;
    const cols = 4;
    const cells: CoachGridCell[] = [];

    // Lower deck: 10 rows of 2+1 Seaters = 30 seats
    let lNum = 1;
    for (let r = 0; r < 10; r += 1) {
      const s0 = `L${lNum}`;
      const s1 = `L${lNum + 1}`;
      const s3 = `L${lNum + 2}`;
      lNum += 3;
      cells.push(
        {
          seat_code: s0,
          deck: 'LOWER',
          row: r,
          col: 0,
          row_span: 1,
          col_span: 1,
          type: 'SEATER',
          is_window: true,
          adjacent_seat_code: s1,
          gender_quota: null,
        },
        {
          seat_code: s1,
          deck: 'LOWER',
          row: r,
          col: 1,
          row_span: 1,
          col_span: 1,
          type: 'SEATER',
          is_window: false,
          adjacent_seat_code: s0,
          gender_quota: null,
        },
        {
          seat_code: null,
          deck: 'LOWER',
          row: r,
          col: 2,
          row_span: 1,
          col_span: 1,
          type: 'AISLE',
          is_window: false,
          adjacent_seat_code: null,
          gender_quota: null,
        },
        {
          seat_code: s3,
          deck: 'LOWER',
          row: r,
          col: 3,
          row_span: 1,
          col_span: 1,
          type: 'SEATER',
          is_window: true,
          adjacent_seat_code: null,
          gender_quota: null,
        },
      );
    }

    // Upper deck: 5 bays (10 rows) of 2+1 Sleepers = 15 berths
    let uNum = 1;
    for (let bay = 0; bay < 5; bay += 1) {
      const r = bay * 2;
      const u0 = `U${uNum}`;
      const u1 = `U${uNum + 1}`;
      const u3 = `U${uNum + 2}`;
      uNum += 3;
      cells.push(
        {
          seat_code: u0,
          deck: 'UPPER',
          row: r,
          col: 0,
          row_span: 2,
          col_span: 1,
          type: 'SLEEPER',
          is_window: true,
          adjacent_seat_code: u1,
          gender_quota: null,
        },
        {
          seat_code: u1,
          deck: 'UPPER',
          row: r,
          col: 1,
          row_span: 2,
          col_span: 1,
          type: 'SLEEPER',
          is_window: false,
          adjacent_seat_code: u0,
          gender_quota: null,
        },
        {
          seat_code: null,
          deck: 'UPPER',
          row: r,
          col: 2,
          row_span: 2,
          col_span: 1,
          type: 'AISLE',
          is_window: false,
          adjacent_seat_code: null,
          gender_quota: null,
        },
        {
          seat_code: u3,
          deck: 'UPPER',
          row: r,
          col: 3,
          row_span: 2,
          col_span: 1,
          type: 'SLEEPER',
          is_window: true,
          adjacent_seat_code: null,
          gender_quota: null,
        },
      );
    }

    return {
      ...COACH_PRESET_SUMMARIES[2],
      rows,
      cols,
      grid: computeAdjacentSeatCodes(cells),
    };
  }

  return {
    id: 'blank-2-1',
    label: 'Blank Canvas',
    busType: 'Custom Coach',
    description: 'Empty 10×4 canvas',
    totalSeats: 0,
    decks: 1,
    rows: 10,
    cols: 4,
    grid: buildBlankDeckGrid('LOWER', 10, 4),
  };
}

export function summarizeCoachGrid(grid: CoachGridCell[]): {
  totalSeats: number;
  lowerSeats: number;
  upperSeats: number;
  seaterCount: number;
  sleeperCount: number;
  pairedSeatsCount: number;
  decks: 1 | 2;
} {
  let lowerSeats = 0;
  let upperSeats = 0;
  let seaterCount = 0;
  let sleeperCount = 0;
  let pairedSeatsCount = 0;

  for (const cell of grid) {
    if (!isBookableCellType(cell.type)) continue;
    if (cell.deck === 'LOWER') lowerSeats += 1;
    if (cell.deck === 'UPPER') upperSeats += 1;
    if (cell.type === 'SEATER') seaterCount += 1;
    if (cell.type === 'SLEEPER') sleeperCount += 1;
    if (cell.adjacent_seat_code) pairedSeatsCount += 1;
  }

  return {
    totalSeats: lowerSeats + upperSeats,
    lowerSeats,
    upperSeats,
    seaterCount,
    sleeperCount,
    pairedSeatsCount,
    decks: upperSeats > 0 ? 2 : 1,
  };
}
