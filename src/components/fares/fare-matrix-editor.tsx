'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowLeft,
  Calculator,
  CheckCircle2,
  Save,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useId, useMemo, useRef, useState, useTransition } from 'react';
import { saveFareMatrixAction } from '@/app/dashboard/actions';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { SlideOverDrawer } from '@/components/ui/drawer';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import {
  applyBulkPerKmPricing,
  formatOffsetMinutes,
  type EditableFareSegmentRow,
} from '@/lib/fares/pairs';
import type { RouteFareMatrixView } from '@/lib/services/fare-matrix';
import {
  formatRouteDisplay,
  SURFACE_CARD_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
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
  const [bulkDrawerOpen, setBulkDrawerOpen] = useState(false);

  // Bulk Apply controls (tucked inside Slide-Over Drawer)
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
    setBulkDrawerOpen(false);
    setFeedback({
      type: 'success',
      message: `Applied ${formatted}× weekend multiplier. Click Save Fares to persist.`,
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
        message: 'Enter valid rates and speed (at least 10 km/h).',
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
    setBulkDrawerOpen(false);
    setFeedback({
      type: 'success',
      message: 'Calculated segment fares. Review values and click Save Fares.',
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
        message: parsed.error.issues[0]?.message ?? 'Invalid fare entries',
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
        message: `Saved fares for all ${res.data.length} route pairs.`,
      });
      router.refresh();
    });
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button asChild variant="ghost" size="sm" className="h-8 px-2.5 text-zinc-600">
            <Link href="/dashboard/routes">
              <ArrowLeft className="size-4" aria-hidden="true" />
              Routes
            </Link>
          </Button>
          <div>
            <h1 className="text-2xl font-semibold tracking-[-0.02em] text-zinc-950">
              {formatRouteDisplay(initialData.route.name)} · Fares
            </h1>
            <p className="mt-0.5 text-xs text-zinc-500 tabular-nums">
              {operatorName} · {toDisplayTitle(initialData.route.coachLayoutName)} (
              {initialData.route.totalSeats} seats)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setBulkDrawerOpen(true)}
          >
            <Calculator className="size-3.5" aria-hidden="true" />
            Auto-Fill Fares
          </Button>

          <Button
            type="button"
            onClick={handleSaveMatrix}
            disabled={isPending || rows.length === 0 || validationIssues.length > 0}
          >
            <Save className="size-3.5" aria-hidden="true" />
            {isPending ? 'Saving...' : 'Save Fares'}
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

      {/* Clean Editable Matrix Table */}
      <div className={cn(SURFACE_CARD_CLASS, 'overflow-hidden')}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-6 py-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Label htmlFor={fromFilterId} className="text-xs text-zinc-500">
                From
              </Label>
              <Select
                id={fromFilterId}
                value={fromFilter}
                onChange={(e) => setFromFilter(e.target.value)}
                className="h-8 w-40 text-xs"
              >
                <option value="ALL">All Origins</option>
                {initialData.stops.slice(0, -1).map((stop) => (
                  <option key={stop.stopIndex} value={String(stop.stopIndex)}>
                    {toDisplayTitle(stop.cityName)}
                  </option>
                ))}
              </Select>
            </div>

            <div className="flex items-center gap-2">
              <Label htmlFor={toFilterId} className="text-xs text-zinc-500">
                To
              </Label>
              <Select
                id={toFilterId}
                value={toFilter}
                onChange={(e) => setToFilter(e.target.value)}
                className="h-8 w-40 text-xs"
              >
                <option value="ALL">All Destinations</option>
                {initialData.stops.slice(1).map((stop) => (
                  <option key={stop.stopIndex} value={String(stop.stopIndex)}>
                    {toDisplayTitle(stop.cityName)}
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
                className="cursor-pointer text-xs font-medium text-zinc-500 underline hover:text-zinc-950"
              >
                Reset
              </button>
            )}
          </div>

          <p className="text-xs text-zinc-400 tabular-nums">
            {visibleRows.length} of {rows.length} pairs
          </p>
        </div>

        {rows.length === 0 ? (
          <div className="px-6 py-12 text-center text-xs text-zinc-500">
            Add at least 2 stops to this route before configuring fares.
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby={captionId}
            className="max-h-[620px] overflow-auto"
          >
            <table className="w-full border-separate border-spacing-0 text-left text-xs">
              <caption id={captionId} className="visually-hidden">
                Segment fares for {initialData.route.name}
              </caption>
              <thead className="sticky top-0 z-10 bg-zinc-50/95 text-zinc-500 backdrop-blur-xs">
                <tr>
                  <th scope="col" className="border-b border-zinc-100 px-6 py-3 font-medium">
                    Segment
                  </th>
                  <th scope="col" className="border-b border-zinc-100 px-4 py-3 font-medium">
                    Duration
                  </th>
                  <th scope="col" className="border-b border-zinc-100 px-4 py-3 font-medium">
                    Seater (₹)
                    {!initialData.route.hasSeaters && (
                      <span className="ml-1 font-normal text-zinc-400">(unused)</span>
                    )}
                  </th>
                  <th scope="col" className="border-b border-zinc-100 px-4 py-3 font-medium">
                    Sleeper (₹)
                    {!initialData.route.hasSleepers && (
                      <span className="ml-1 font-normal text-zinc-400">(unused)</span>
                    )}
                  </th>
                  <th scope="col" className="border-b border-zinc-100 px-4 py-3 font-medium">
                    Weekend (×)
                  </th>
                  <th scope="col" className="border-b border-zinc-100 px-4 py-3 font-medium">
                    Weekend Price
                  </th>
                  <th scope="col" className="border-b border-zinc-100 px-6 py-3 text-right font-medium">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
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
                    <tr key={rowKey} className="hover:bg-zinc-50/70">
                      <th
                        scope="row"
                        className="border-b border-zinc-100 bg-white px-6 py-3 font-medium text-zinc-950"
                      >
                        {toDisplayTitle(row.fromCityName)}{' '}
                        <span className="text-zinc-400">→</span>{' '}
                        {toDisplayTitle(row.toCityName)}
                      </th>
                      <td className="border-b border-zinc-100 px-4 py-3 text-zinc-500 tabular-nums">
                        {formatOffsetMinutes(row.durationMins)}
                      </td>
                      <td className="border-b border-zinc-100 px-4 py-2">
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
                          className="h-8 w-28 rounded-lg border border-zinc-200 bg-white px-2.5 text-right text-xs text-zinc-950 tabular-nums focus-visible:outline-2 focus-visible:outline-zinc-950"
                        />
                      </td>
                      <td className="border-b border-zinc-100 px-4 py-2">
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
                          className="h-8 w-28 rounded-lg border border-zinc-200 bg-white px-2.5 text-right text-xs text-zinc-950 tabular-nums focus-visible:outline-2 focus-visible:outline-zinc-950"
                        />
                      </td>
                      <td className="border-b border-zinc-100 px-4 py-2">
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
                          className="h-8 w-20 rounded-lg border border-zinc-200 bg-white px-2.5 text-right text-xs text-zinc-950 tabular-nums focus-visible:outline-2 focus-visible:outline-zinc-950"
                        />
                      </td>
                      <td className="border-b border-zinc-100 px-4 py-3 text-[11px] text-zinc-500 tabular-nums">
                        {formatCurrency(wkndSeater)} / {formatCurrency(wkndSleeper)}
                      </td>
                      <td className="border-b border-zinc-100 px-6 py-3 text-right">
                        <Badge dot variant={row.isPersisted ? 'available' : 'secondary'}>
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
      </div>

      {/* Progressive Disclosure: Bulk Fare Calculators in Slide-Over Drawer */}
      <SlideOverDrawer
        open={bulkDrawerOpen}
        title="Auto-Fill Segment Fares"
        subtitle={`Calculate fares for ${isFiltered ? 'filtered' : 'all'} city pairs at once.`}
        onClose={() => setBulkDrawerOpen(false)}
      >
        <div className="space-y-8">
          <div className="space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-zinc-950">
                Per-Kilometer Pricing
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Estimates distance from travel duration and rounds fares cleanly.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor={seaterRateId}>Seater ₹ / km</Label>
                <Input
                  id={seaterRateId}
                  type="number"
                  step="0.1"
                  min="0"
                  value={seaterPerKm}
                  onChange={(e) => setSeaterPerKm(e.target.value)}
                  className="tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={sleeperRateId}>Sleeper ₹ / km</Label>
                <Input
                  id={sleeperRateId}
                  type="number"
                  step="0.1"
                  min="0"
                  value={sleeperPerKm}
                  onChange={(e) => setSleeperPerKm(e.target.value)}
                  className="tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={speedId}>Average Speed (km/h)</Label>
                <Input
                  id={speedId}
                  type="number"
                  min="10"
                  max="120"
                  value={avgSpeedKmh}
                  onChange={(e) => setAvgSpeedKmh(e.target.value)}
                  className="tabular-nums"
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={minFareId}>Minimum Fare (₹)</Label>
                <Input
                  id={minFareId}
                  type="number"
                  min="0"
                  step="10"
                  value={minFare}
                  onChange={(e) => setMinFare(e.target.value)}
                  className="tabular-nums"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor={roundStepId}>Round To Nearest</Label>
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

            <div className="flex justify-end">
              <Button type="button" className="w-full sm:w-auto" onClick={handleBulkPerKmApply}>
                Apply Base Fares
              </Button>
            </div>
          </div>

          <div className="space-y-4 border-t border-zinc-100 pt-6">
            <div>
              <h3 className="text-sm font-semibold text-zinc-950">
                Weekend Multiplier
              </h3>
              <p className="mt-0.5 text-xs text-zinc-500">
                Apply a weekend pricing factor (e.g. 1.20× for +20%).
              </p>
            </div>

            <div className="flex items-end gap-2">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor={bulkMultId}>Multiplier (×)</Label>
                <Input
                  id={bulkMultId}
                  type="number"
                  step="0.05"
                  min="0.1"
                  max="10"
                  value={bulkMultiplier}
                  onChange={(e) => setBulkMultiplier(e.target.value)}
                  className="tabular-nums"
                />
              </div>
              <Button
                type="button"
                variant="outline"
                onClick={handleBulkWeekendMultiplier}
              >
                Apply Multiplier
              </Button>
            </div>
          </div>
        </div>
      </SlideOverDrawer>
    </div>
  );
}
