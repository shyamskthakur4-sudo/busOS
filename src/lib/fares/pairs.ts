export interface StopSummary {
  stopIndex: number;
  cityName: string;
  arrivalOffsetMins: number;
  departureOffsetMins: number;
}

export interface StoredFareEntry {
  fromStopIndex: number;
  toStopIndex: number;
  seaterFare: string | number;
  sleeperFare: string | number;
  weekendMultiplier: string | number;
}

export interface EditableFareSegmentRow {
  fromStopIndex: number;
  toStopIndex: number;
  fromCityName: string;
  toCityName: string;
  durationMins: number;
  seaterFare: string;
  sleeperFare: string;
  weekendMultiplier: string;
  isPersisted: boolean;
}

function formatMoneyInput(value: string | number): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num < 0) return '0.00';
  return num.toFixed(2);
}

function formatMultiplierInput(value: string | number): string {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return '1.00';
  return num.toFixed(2);
}

/**
 * Automatically generates every valid forward segment pair (from_stop_index < to_stop_index)
 * from ordered route stops and merges persisted fare_matrix entries.
 */
export function generateSegmentPairs(
  stops: ReadonlyArray<StopSummary>,
  existingFares: ReadonlyArray<StoredFareEntry>,
): EditableFareSegmentRow[] {
  const sortedStops = [...stops].sort((a, b) => a.stopIndex - b.stopIndex);
  const existingMap = new Map<string, StoredFareEntry>();

  for (const fare of existingFares) {
    existingMap.set(`${fare.fromStopIndex}:${fare.toStopIndex}`, fare);
  }

  const rows: EditableFareSegmentRow[] = [];
  for (let i = 0; i < sortedStops.length; i += 1) {
    for (let j = i + 1; j < sortedStops.length; j += 1) {
      const fromStop = sortedStops[i];
      const toStop = sortedStops[j];
      const key = `${fromStop.stopIndex}:${toStop.stopIndex}`;
      const existing = existingMap.get(key);

      rows.push({
        fromStopIndex: fromStop.stopIndex,
        toStopIndex: toStop.stopIndex,
        fromCityName: fromStop.cityName,
        toCityName: toStop.cityName,
        durationMins: Math.max(
          0,
          toStop.arrivalOffsetMins - fromStop.departureOffsetMins,
        ),
        seaterFare: existing ? formatMoneyInput(existing.seaterFare) : '0.00',
        sleeperFare: existing ? formatMoneyInput(existing.sleeperFare) : '0.00',
        weekendMultiplier: existing
          ? formatMultiplierInput(existing.weekendMultiplier)
          : '1.00',
        isPersisted: Boolean(existing),
      });
    }
  }

  return rows;
}

export function formatOffsetMinutes(totalMins: number): string {
  const clamped = Math.max(0, Math.round(totalMins));
  const hours = Math.floor(clamped / 60);
  const mins = clamped % 60;
  return `+${String(hours).padStart(2, '0')}h ${String(mins).padStart(2, '0')}m`;
}

export interface BulkPerKmOptions {
  seaterPerKm: number;
  sleeperPerKm: number;
  avgSpeedKmh: number;
  minFare: number;
  roundToNearest: 1 | 5 | 10 | 50;
  weekendMultiplier?: number;
}

export function roundFareAmount(amount: number, step: 1 | 5 | 10 | 50): number {
  const safe = Math.max(0, amount);
  if (step <= 1) return Math.round(safe * 100) / 100;
  return Math.round(safe / step) * step;
}

/**
 * Estimates segment distance from travel duration × avgSpeedKmh and applies
 * per-km seater/sleeper rates across matching segment rows.
 */
export function applyBulkPerKmPricing(
  rows: ReadonlyArray<EditableFareSegmentRow>,
  options: BulkPerKmOptions,
  predicate?: (row: EditableFareSegmentRow) => boolean,
): EditableFareSegmentRow[] {
  const safeSpeed = Math.max(10, options.avgSpeedKmh);
  const safeStep = options.roundToNearest;
  const safeMin = Math.max(0, options.minFare);

  return rows.map((row) => {
    if (predicate && !predicate(row)) {
      return row;
    }

    const hops = Math.max(1, row.toStopIndex - row.fromStopIndex);
    // Fallback to 60 mins per hop if stop offsets weren't spaced yet
    const effectiveDurationMins = row.durationMins > 0 ? row.durationMins : hops * 60;
    const estKm = (effectiveDurationMins / 60) * safeSpeed;

    const rawSeater = Math.max(safeMin, estKm * Math.max(0, options.seaterPerKm));
    const rawSleeper = Math.max(safeMin, estKm * Math.max(0, options.sleeperPerKm));

    return {
      ...row,
      seaterFare: roundFareAmount(rawSeater, safeStep).toFixed(2),
      sleeperFare: roundFareAmount(rawSleeper, safeStep).toFixed(2),
      weekendMultiplier:
        options.weekendMultiplier && options.weekendMultiplier > 0
          ? options.weekendMultiplier.toFixed(2)
          : row.weekendMultiplier,
    };
  });
}
