'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Calculator,
  CheckCircle2,
  Percent,
  Save,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useRef, useState, useTransition } from 'react';
import { saveFareMatrixAction } from '@/app/dashboard/actions';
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
  applyBulkPerKmPricing,
  formatOffsetMinutes,
  type EditableFareSegmentRow,
} from '@/lib/fares/pairs';
import type { RouteFareMatrixView } from '@/lib/services/fare-matrix';
import { cn, formatCurrency } from '@/lib/utils';
import { saveFareMatrixSchema } from '@/lib/validation';

interface FareMatrixEditorProps {
  operatorName: string;
  initialData: RouteFareMatrixView;
}

export function FareMatrixEditor({
  operatorName,
  initialData,
}: FareMatrixEditorProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [rows, setRows] = useState<EditableFareSegmentRow[]>(initialData.segments);

  const [fromFilter, setFromFilter] = useState<string>('ALL');
  const [toFilter, setToFilter] = useState<string>('ALL');

  // Bulk Apply controls
  const [bulkMultiplier, setBulkMultiplier] = useState('1.20');
  const [seaterPerKm, setSeaterPerKm] = useState('1.80');
  const [sleeperPerKm, setSleeperPerKm] = useState('2.80');
  const [avgSpeedKmh, setAvgSpeedKmh] = useState('50');
  const [minFare, setMinFare] = useState('150');
  const [roundStep, setRoundStep] = useState<1 | 5 | 10 | 50>(10);

  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const cellInputRefs = useRef<Map<string, HTMLInputElement>>(new Map());
  const captionId = useId();
  const fromFilterId = useId();
  const toFilterId = useId();
  const bulkMultId = useId();
  const seaterRateId = useId();
  const sleeperRateId = useId();
  const speedId = useId();
  const minFareId = useId();
  const roundStepId = useId();

  const visibleRows = useMemo(() => {
    return rows.filter((row) => {
      if (fromFilter !== 'ALL' && row.fromStopIndex !== Number(fromFilter)) {
        return false;
      }
      if (toFilter !== 'ALL' && row.toStopIndex !== Number(toFilter)) {
        return false;
      }
      return true;
    });
  }, [rows, fromFilter, toFilter]);

  const isFiltered = fromFilter !== 'ALL' || toFilter !== 'ALL';

  function matchesCurrentFilter(row: EditableFareSegmentRow): boolean {
    if (fromFilter !== 'ALL' && row.fromStopIndex !== Number(fromFilter)) {
      return false;
    }
    if (toFilter !== 'ALL' && row.toStopIndex !== Number(toFilter)) {
      return false;
    }
    return true;
  }

  function updateRowField(
    fromStopIndex: number,
    toStopIndex: number,
    field: 'seaterFare' | 'sleeperFare' | 'weekendMultiplier',
    value: string,
  ) {
    setRows((prev) =>
      prev.map((row) =>
        row.fromStopIndex === fromStopIndex && row.toStopIndex === toStopIndex
          ? { ...row, [field]: value }
          : row,
      ),
    );
  }

  function handleBulkWeekendMultiplier() {
    const parsed = Number(bulkMultiplier);
    if (!Number.isFinite(parsed) || parsed <= 0 || parsed > 10) {
      setFeedback({
        type: 'error',
        message: 'Weekend multiplier must be greater than 0 and at most 10.00',
      });
      return;
    }

    const formatted = parsed.toFixed(2);
    setRows((prev) =>
      prev.map((row) =>
        matchesCurrentFilter(row) ? { ...row, weekendMultiplier: formatted } : row,
      ),
    );
    setFeedback({
      type: 'success',
      message: `Applied ${formatted}× weekend multiplier to ${
        isFiltered ? `${visibleRows.length} filtered` : `all ${rows.length}`
      } segment pairs. Click Save Fare Matrix to persist.`,
    });
  }

  function handleBulkPerKmApply() {
    const sRate = Number(seaterPerKm);
    const slRate = Number(sleeperPerKm);
    const speed = Number(avgSpeedKmh);
    const floorFare = Number(minFare);

    if (
      !Number.isFinite(sRate) ||
      sRate < 0 ||
      !Number.isFinite(slRate) ||
      slRate < 0 ||
      !Number.isFinite(speed) ||
      speed < 10 ||
      !Number.isFinite(floorFare) ||
      floorFare < 0
    ) {
      setFeedback({
        type: 'error',
        message: 'Enter valid non-negative rates and speed (>= 10 km/h) for bulk calculation.',
      });
      return;
    }

    setRows((prev) =>
      applyBulkPerKmPricing(
        prev,
        {
          seaterPerKm: sRate,
          sleeperPerKm: slRate,
          avgSpeedKmh: speed,
          minFare: floorFare,
          roundToNearest: roundStep,
        },
        isFiltered ? matchesCurrentFilter : undefined,
      ),
    );
    setFeedback({
      type: 'success',
      message: `Generated per-km base fares for ${
        isFiltered ? `${visibleRows.length} filtered` : `all ${rows.length}`
      } segment pairs. Review and click Save Fare Matrix.`,
    });
  }

  function handleCellKeyDown(
    e: React.KeyboardEvent<HTMLInputElement>,
    visibleIdx: number,
    colKey: 'seater' | 'sleeper' | 'multiplier',
  ) {
    if (e.key === 'ArrowDown' || e.key === 'Enter') {
      e.preventDefault();
      const nextRow = visibleRows[visibleIdx + 1];
      if (nextRow) {
        const ref = cellInputRefs.current.get(
          `${nextRow.fromStopIndex}:${nextRow.toStopIndex}:${colKey}`,
        );
        ref?.focus();
        ref?.select();
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      const prevRow = visibleRows[visibleIdx - 1];
      if (prevRow) {
        const ref = cellInputRefs.current.get(
          `${prevRow.fromStopIndex}:${prevRow.toStopIndex}:${colKey}`,
        );
        ref?.focus();
        ref?.select();
      }
    }
  }

  const parsedEntriesPayload = useMemo(() => {
    return {
      routeId: initialData.route.id,
      entries: rows.map((r) => ({
        fromStopIndex: r.fromStopIndex,
        toStopIndex: r.toStopIndex,
        seaterFare: Number(r.seaterFare),
        sleeperFare: Number(r.sleeperFare),
        weekendMultiplier: Number(r.weekendMultiplier),
      })),
    };
  }, [initialData.route.id, rows]);

  const validationIssues = useMemo(() => {
    const res = saveFareMatrixSchema.safeParse(parsedEntriesPayload);
    if (res.success) return [];
    return res.error.issues.map((i) => i.message);
  }, [parsedEntriesPayload]);

  function handleSaveMatrix() {
    setFeedback(null);
    const parsed = saveFareMatrixSchema.safeParse(parsedEntriesPayload);
    if (!parsed.success) {
      setFeedback({
        type: 'error',
        message: parsed.error.issues[0]?.message ?? 'Invalid fare matrix entries',
      });
      return;
    }

    startTransition(async () => {
      const res = await saveFareMatrixAction(parsed.data);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error });
        return;
      }

      setRows((prev) =>
        prev.map((row) => ({
          ...row,
          seaterFare: Number(row.seaterFare).toFixed(2),
          sleeperFare: Number(row.sleeperFare).toFixed(2),
          weekendMultiplier: Number(row.weekendMultiplier).toFixed(2),
          isPersisted: true,
        })),
      );
      setFeedback({
        type: 'success',
        message: `Atomically saved all ${res.data.length} segment fare rows to PostgreSQL fare_matrix.`,
      });
      router.refresh();
    });
  }

  const persistedCount = rows.filter((r) => r.isPersisted).length;

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Button asChild variant="outline" size="sm" className="h-7 px-2 text-xs">
              <Link href="/dashboard/routes">
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Routes
              </Link>
            </Button>
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              Fare Matrix · {initialData.route.name}
            </h1>
            <Badge variant={persistedCount === rows.length ? 'available' : 'locked'}>
              {persistedCount}/{rows.length} Saved
            </Badge>
          </div>
          <p className="text-xs text-slate-500">
            {operatorName} · {initialData.route.coachLayoutName} (
            {initialData.route.totalSeats} seats) ·{' '}
            {initialData.stops.map((s) => s.cityName).join(' → ')}
          </p>
        </div>

        <Button
          type="button"
          size="sm"
          onClick={handleSaveMatrix}
          disabled={isPending || rows.length === 0 || validationIssues.length > 0}
        >
          <Save className="size-3.5" aria-hidden="true" />
          {isPending ? 'Saving Matrix...' : `Save Fare Matrix (${rows.length} pairs)`}
        </Button>
      </div>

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

      {/* Bulk Apply Controls */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[340px_minmax(0,1fr)]">
        <Card className="border-slate-200 bg-white">
          <CardHeader className="px-4 py-3">
            <CardTitle className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <Percent className="size-3.5" aria-hidden="true" />
              Bulk Weekend Multiplier
            </CardTitle>
            <CardDescription>
              Apply default surge factor to {isFiltered ? 'filtered' : 'all'} pairs
            </CardDescription>
          </CardHeader>
          <CardContent className="flex items-end gap-2 p-4">
            <div className="flex-1 space-y-1">
              <Label htmlFor={bulkMultId}>Multiplier (×)</Label>
              <Input
                id={bulkMultId}
                type="number"
                step="0.05"
                min="0.1"
                max="10"
                value={bulkMultiplier}
                onChange={(e) => setBulkMultiplier(e.target.value)}
                className="font-mono"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleBulkWeekendMultiplier}
            >
              Apply Multiplier
            </Button>
          </CardContent>
        </Card>

        <Card className="border-slate-200 bg-white">
          <CardHeader className="px-4 py-3">
            <CardTitle className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-slate-600">
              <Calculator className="size-3.5" aria-hidden="true" />
              Bulk Apply Per-km Base Fare
            </CardTitle>
            <CardDescription>
              Auto-prices every segment from route duration × estimated speed
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-6 items-end">
            <div className="space-y-1">
              <Label htmlFor={seaterRateId}>Seater ₹/km</Label>
              <Input
                id={seaterRateId}
                type="number"
                step="0.1"
                min="0"
                value={seaterPerKm}
                onChange={(e) => setSeaterPerKm(e.target.value)}
                className="font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor={sleeperRateId}>Sleeper ₹/km</Label>
              <Input
                id={sleeperRateId}
                type="number"
                step="0.1"
                min="0"
                value={sleeperPerKm}
                onChange={(e) => setSleeperPerKm(e.target.value)}
                className="font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor={speedId}>Speed (km/h)</Label>
              <Input
                id={speedId}
                type="number"
                min="10"
                max="120"
                value={avgSpeedKmh}
                onChange={(e) => setAvgSpeedKmh(e.target.value)}
                className="font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor={minFareId}>Min Fare (₹)</Label>
              <Input
                id={minFareId}
                type="number"
                min="0"
                step="10"
                value={minFare}
                onChange={(e) => setMinFare(e.target.value)}
                className="font-mono"
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor={roundStepId}>Round To</Label>
              <Select
                id={roundStepId}
                value={String(roundStep)}
                onChange={(e) =>
                  setRoundStep(Number(e.target.value) as 1 | 5 | 10 | 50)
                }
              >
                <option value="1">Nearest ₹1</option>
                <option value="5">Nearest ₹5</option>
                <option value="10">Nearest ₹10</option>
                <option value="50">Nearest ₹50</option>
              </Select>
            </div>

            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={handleBulkPerKmApply}
            >
              Bulk Apply
            </Button>
          </CardContent>
        </Card>
      </div>

      {/* Spreadsheet Editable Table */}
      <Card className="border-slate-200 bg-white">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1.5">
              <Label htmlFor={fromFilterId}>From:</Label>
              <Select
                id={fromFilterId}
                value={fromFilter}
                onChange={(e) => setFromFilter(e.target.value)}
                className="h-7 w-40 text-xs"
              >
                <option value="ALL">All Origin Stops</option>
                {initialData.stops.slice(0, -1).map((stop) => (
                  <option key={stop.stopIndex} value={String(stop.stopIndex)}>
                    #{stop.stopIndex} {stop.cityName}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-center gap-1.5">
              <Label htmlFor={toFilterId}>To:</Label>
              <Select
                id={toFilterId}
                value={toFilter}
                onChange={(e) => setToFilter(e.target.value)}
                className="h-7 w-40 text-xs"
              >
                <option value="ALL">All Dest Stops</option>
                {initialData.stops.slice(1).map((stop) => (
                  <option key={stop.stopIndex} value={String(stop.stopIndex)}>
                    #{stop.stopIndex} {stop.cityName}
                  </option>
                ))}
              </Select>
            </div>

            {isFiltered && (
              <button
                type="button"
                onClick={() => {
                  setFromFilter('ALL');
                  setToFilter('ALL');
                }}
                className="text-xs font-medium text-slate-600 underline hover:text-slate-900"
              >
                Reset Filter
              </button>
            )}
          </div>

          <p className="text-[11px] text-slate-500">
            Showing {visibleRows.length} of {rows.length} segment pairs · Use ↑/↓/Enter
            to navigate cells
          </p>
        </div>

        <CardContent className="p-0">
          {rows.length === 0 ? (
            <div className="px-5 py-10 text-center text-xs text-slate-500">
              This route needs at least 2 stops before forward segment pairs can be
              generated.
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-labelledby={captionId}
              className="max-h-[600px] overflow-auto"
            >
              <table className="w-full border-separate border-spacing-0 text-left text-xs">
                <caption id={captionId} className="visually-hidden">
                  Editable segment fare matrix for {initialData.route.name}
                </caption>
                <thead className="sticky top-0 z-10 bg-slate-50 text-slate-600">
                  <tr>
                    <th
                      scope="col"
                      className="border-b border-slate-200 px-3 py-2.5 font-semibold"
                    >
                      Pair
                    </th>
                    <th
                      scope="col"
                      className="border-b border-slate-200 px-3 py-2.5 font-semibold"
                    >
                      Origin → Destination
                    </th>
                    <th
                      scope="col"
                      className="border-b border-slate-200 px-3 py-2.5 font-semibold"
                    >
                      Travel Time
                    </th>
                    <th
                      scope="col"
                      className="border-b border-slate-200 px-3 py-2.5 font-semibold"
                    >
                      Seater Fare (₹)
                      {!initialData.route.hasSeaters && (
                        <span className="ml-1 font-normal text-slate-400">
                          (unused)
                        </span>
                      )}
                    </th>
                    <th
                      scope="col"
                      className="border-b border-slate-200 px-3 py-2.5 font-semibold"
                    >
                      Sleeper Fare (₹)
                      {!initialData.route.hasSleepers && (
                        <span className="ml-1 font-normal text-slate-400">
                          (unused)
                        </span>
                      )}
                    </th>
                    <th
                      scope="col"
                      className="border-b border-slate-200 px-3 py-2.5 font-semibold"
                    >
                      Weekend Mult (×)
                    </th>
                    <th
                      scope="col"
                      className="border-b border-slate-200 px-3 py-2.5 font-semibold"
                    >
                      Weekend Effective
                    </th>
                    <th
                      scope="col"
                      className="border-b border-slate-200 px-3 py-2.5 font-semibold"
                    >
                      Status
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200">
                  {visibleRows.map((row, visibleIdx) => {
                    const mult = Number(row.weekendMultiplier);
                    const seaterNum = Number(row.seaterFare);
                    const sleeperNum = Number(row.sleeperFare);
                    const wkndSeater =
                      Number.isFinite(seaterNum) && Number.isFinite(mult)
                        ? seaterNum * mult
                        : 0;
                    const wkndSleeper =
                      Number.isFinite(sleeperNum) && Number.isFinite(mult)
                        ? sleeperNum * mult
                        : 0;
                    const rowKey = `${row.fromStopIndex}:${row.toStopIndex}`;

                    return (
                      <tr key={rowKey} className="hover:bg-slate-50/70">
                        <th
                          scope="row"
                          className="border-b border-slate-100 bg-white px-3 py-2 font-mono font-semibold text-slate-700"
                        >
                          {row.fromStopIndex} → {row.toStopIndex}
                        </th>
                        <td className="border-b border-slate-100 px-3 py-2 font-medium text-slate-900">
                          {row.fromCityName}{' '}
                          <span className="text-slate-400">→</span>{' '}
                          {row.toCityName}
                        </td>
                        <td className="border-b border-slate-100 px-3 py-2 font-mono text-slate-500">
                          {formatOffsetMinutes(row.durationMins)}
                        </td>
                        <td className="border-b border-slate-100 px-3 py-1.5">
                          <input
                            ref={(el) => {
                              if (el) {
                                cellInputRefs.current.set(`${rowKey}:seater`, el);
                              }
                            }}
                            type="number"
                            step="0.01"
                            min="0"
                            aria-label={`Seater fare for ${row.fromCityName} to ${row.toCityName}`}
                            value={row.seaterFare}
                            onChange={(e) =>
                              updateRowField(
                                row.fromStopIndex,
                                row.toStopIndex,
                                'seaterFare',
                                e.target.value,
                              )
                            }
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, visibleIdx, 'seater')
                            }
                            className="h-7 w-28 rounded border border-slate-300 bg-white px-2 text-right font-mono text-xs tabular-nums text-slate-900 focus-visible:outline-2 focus-visible:outline-slate-900"
                          />
                        </td>
                        <td className="border-b border-slate-100 px-3 py-1.5">
                          <input
                            ref={(el) => {
                              if (el) {
                                cellInputRefs.current.set(`${rowKey}:sleeper`, el);
                              }
                            }}
                            type="number"
                            step="0.01"
                            min="0"
                            aria-label={`Sleeper fare for ${row.fromCityName} to ${row.toCityName}`}
                            value={row.sleeperFare}
                            onChange={(e) =>
                              updateRowField(
                                row.fromStopIndex,
                                row.toStopIndex,
                                'sleeperFare',
                                e.target.value,
                              )
                            }
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, visibleIdx, 'sleeper')
                            }
                            className="h-7 w-28 rounded border border-slate-300 bg-white px-2 text-right font-mono text-xs tabular-nums text-slate-900 focus-visible:outline-2 focus-visible:outline-slate-900"
                          />
                        </td>
                        <td className="border-b border-slate-100 px-3 py-1.5">
                          <input
                            ref={(el) => {
                              if (el) {
                                cellInputRefs.current.set(`${rowKey}:multiplier`, el);
                              }
                            }}
                            type="number"
                            step="0.01"
                            min="0.01"
                            max="10"
                            aria-label={`Weekend multiplier for ${row.fromCityName} to ${row.toCityName}`}
                            value={row.weekendMultiplier}
                            onChange={(e) =>
                              updateRowField(
                                row.fromStopIndex,
                                row.toStopIndex,
                                'weekendMultiplier',
                                e.target.value,
                              )
                            }
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, visibleIdx, 'multiplier')
                            }
                            className="h-7 w-24 rounded border border-slate-300 bg-white px-2 text-right font-mono text-xs tabular-nums text-slate-900 focus-visible:outline-2 focus-visible:outline-slate-900"
                          />
                        </td>
                        <td className="border-b border-slate-100 px-3 py-2 font-mono text-[11px] tabular-nums text-slate-600">
                          ST {formatCurrency(wkndSeater)} · SL{' '}
                          {formatCurrency(wkndSleeper)}
                        </td>
                        <td className="border-b border-slate-100 px-3 py-2">
                          <Badge variant={row.isPersisted ? 'available' : 'secondary'}>
                            {row.isPersisted ? 'Saved' : 'Unsaved'}
                          </Badge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
