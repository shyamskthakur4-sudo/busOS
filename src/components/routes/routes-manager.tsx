'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  GripVertical,
  MapPin,
  Plus,
  Route as RouteIcon,
  Save,
  TableProperties,
  Trash2,
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, useTransition } from 'react';
import {
  deleteRouteAction,
  saveRouteAction,
  toggleRouteActiveAction,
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
import type { BoardingPoint } from '@/lib/engine/types';
import { formatOffsetMinutes } from '@/lib/fares/pairs';
import type { CoachLayoutRecord } from '@/lib/services/coach-layouts';
import type { RouteWithStopsRecord } from '@/lib/services/routes';
import { cn } from '@/lib/utils';
import { saveRouteSchema } from '@/lib/validation';

interface EditableStop {
  key: string;
  cityName: string;
  arrivalOffsetMins: number;
  departureOffsetMins: number;
  boardingPoints: BoardingPoint[];
}

interface RoutesManagerProps {
  operatorName: string;
  initialRoutes: RouteWithStopsRecord[];
  layouts: CoachLayoutRecord[];
}

function createInitialBlankStops(): EditableStop[] {
  return [
    {
      key: 'stop-init-0',
      cityName: '',
      arrivalOffsetMins: 0,
      departureOffsetMins: 0,
      boardingPoints: [{ name: '', landmark: '', offset_mins: 0 }],
    },
    {
      key: 'stop-init-1',
      cityName: '',
      arrivalOffsetMins: 180,
      departureOffsetMins: 180,
      boardingPoints: [{ name: '', landmark: '', offset_mins: 180 }],
    },
  ];
}

function hydrateStopsFromRoute(route: RouteWithStopsRecord): EditableStop[] {
  return route.stops.map((s, idx) => ({
    key: s.id || `stop-${route.id}-${idx}`,
    cityName: s.cityName,
    arrivalOffsetMins: s.arrivalOffsetMins,
    departureOffsetMins: s.departureOffsetMins,
    boardingPoints:
      s.boardingPoints.length > 0
        ? s.boardingPoints.map((bp) => ({
            name: bp.name,
            landmark: bp.landmark ?? '',
            offset_mins: bp.offset_mins,
          }))
        : [],
  }));
}

export function RoutesManager({
  operatorName,
  initialRoutes,
  layouts,
}: RoutesManagerProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();

  const [routesList, setRoutesList] = useState<RouteWithStopsRecord[]>(initialRoutes);

  const firstRoute = initialRoutes[0];
  const [editingRouteId, setEditingRouteId] = useState<string | undefined>(
    firstRoute?.id,
  );
  const [routeName, setRouteName] = useState(firstRoute?.name ?? '');
  const [coachLayoutId, setCoachLayoutId] = useState(
    firstRoute?.coachLayoutId ?? layouts[0]?.id ?? '',
  );
  const [isActive, setIsActive] = useState(firstRoute?.isActive ?? true);
  const [stops, setStops] = useState<EditableStop[]>(() =>
    firstRoute ? hydrateStopsFromRoute(firstRoute) : createInitialBlankStops(),
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

  // Pointer drag state for vertical stop reordering
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropTargetIndex, setDropTargetIndex] = useState<number | null>(null);
  const activePointerIdRef = useRef<number | null>(null);
  const stopRowRefs = useRef<Array<HTMLLIElement | null>>([]);
  const keySeqRef = useRef(1);

  const routeNameId = useId();
  const layoutSelectId = useId();
  const activeCheckboxId = useId();

  function nextKey(prefix: string) {
    keySeqRef.current += 1;
    return `${prefix}-${keySeqRef.current}`;
  }

  function loadRoute(route: RouteWithStopsRecord) {
    setEditingRouteId(route.id);
    setRouteName(route.name);
    setCoachLayoutId(route.coachLayoutId);
    setIsActive(route.isActive);
    setStops(hydrateStopsFromRoute(route));
    setConfirmDeleteId(null);
    setFeedback(null);
  }

  function startNewRoute() {
    setEditingRouteId(undefined);
    setRouteName('');
    setCoachLayoutId(layouts[0]?.id ?? '');
    setIsActive(true);
    setStops(createInitialBlankStops());
    setConfirmDeleteId(null);
    setFeedback(null);
  }

  function moveStop(fromIdx: number, toIdx: number) {
    if (
      fromIdx === toIdx ||
      fromIdx < 0 ||
      toIdx < 0 ||
      fromIdx >= stops.length ||
      toIdx >= stops.length
    ) {
      return;
    }

    const movedLabel = stops[fromIdx].cityName.trim() || `Stop ${fromIdx}`;
    setStops((prev) => {
      const next = [...prev];
      const [removed] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, removed);
      return next;
    });
    setLiveAnnouncement(`Moved ${movedLabel} to stop position ${toIdx}.`);
  }

  function addStop() {
    const lastStop = stops[stops.length - 1];
    const nextArr = lastStop ? lastStop.departureOffsetMins + 60 : 0;
    const newStop: EditableStop = {
      key: nextKey('stop'),
      cityName: '',
      arrivalOffsetMins: nextArr,
      departureOffsetMins: nextArr,
      boardingPoints: [{ name: '', landmark: '', offset_mins: nextArr }],
    };
    setStops((prev) => [...prev, newStop]);
    setLiveAnnouncement(`Added new stop at position ${stops.length}.`);
  }

  function removeStop(idx: number) {
    if (stops.length <= 2) return;
    const label = stops[idx].cityName.trim() || `Stop ${idx}`;
    setStops((prev) => prev.filter((_, i) => i !== idx));
    setLiveAnnouncement(`Removed ${label}.`);
  }

  function updateStop(idx: number, patch: Partial<EditableStop>) {
    setStops((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    );
  }

  function addBoardingPoint(stopIdx: number) {
    setStops((prev) =>
      prev.map((s, i) =>
        i === stopIdx
          ? {
              ...s,
              boardingPoints: [
                ...s.boardingPoints,
                { name: '', landmark: '', offset_mins: s.departureOffsetMins },
              ],
            }
          : s,
      ),
    );
  }

  function updateBoardingPoint(
    stopIdx: number,
    bpIdx: number,
    patch: Partial<BoardingPoint>,
  ) {
    setStops((prev) =>
      prev.map((s, i) =>
        i === stopIdx
          ? {
              ...s,
              boardingPoints: s.boardingPoints.map((bp, j) =>
                j === bpIdx ? { ...bp, ...patch } : bp,
              ),
            }
          : s,
      ),
    );
  }

  function removeBoardingPoint(stopIdx: number, bpIdx: number) {
    setStops((prev) =>
      prev.map((s, i) =>
        i === stopIdx
          ? {
              ...s,
              boardingPoints: s.boardingPoints.filter((_, j) => j !== bpIdx),
            }
          : s,
      ),
    );
  }

  // Accessible Pointer Drag-and-Drop Reordering (vertical list)
  useEffect(() => {
    if (dragIndex === null) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDragIndex(null);
        setDropTargetIndex(null);
        activePointerIdRef.current = null;
        setLiveAnnouncement('Stop reordering cancelled.');
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dragIndex]);

  function computeDropIndexFromY(clientY: number): number {
    for (let i = 0; i < stops.length; i += 1) {
      const el = stopRowRefs.current[i];
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      const midpoint = rect.top + rect.height / 2;
      if (clientY < midpoint) {
        return i;
      }
    }
    return stops.length - 1;
  }

  function handleHandlePointerDown(
    e: React.PointerEvent<HTMLButtonElement>,
    idx: number,
  ) {
    if (e.button !== 0 || activePointerIdRef.current !== null) return;
    e.preventDefault();
    activePointerIdRef.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDragIndex(idx);
    setDropTargetIndex(idx);
  }

  function handleHandlePointerMove(e: React.PointerEvent<HTMLButtonElement>) {
    if (dragIndex === null || e.pointerId !== activePointerIdRef.current) return;
    const target = computeDropIndexFromY(e.clientY);
    setDropTargetIndex(target);
  }

  function finishPointerDrag(e: React.PointerEvent<HTMLButtonElement>, commit: boolean) {
    if (dragIndex === null || e.pointerId !== activePointerIdRef.current) return;
    if (commit && dropTargetIndex !== null && dropTargetIndex !== dragIndex) {
      moveStop(dragIndex, dropTargetIndex);
    }
    setDragIndex(null);
    setDropTargetIndex(null);
    activePointerIdRef.current = null;
  }

  const validationIssues = useMemo(() => {
    const payload = {
      id: editingRouteId,
      name: routeName,
      coachLayoutId,
      isActive,
      stops: stops.map((s) => ({
        cityName: s.cityName,
        arrivalOffsetMins: s.arrivalOffsetMins,
        departureOffsetMins: s.departureOffsetMins,
        boardingPoints: s.boardingPoints
          .filter((bp) => bp.name.trim().length > 0)
          .map((bp) => ({
            name: bp.name,
            landmark: bp.landmark,
            offset_mins: bp.offset_mins,
          })),
      })),
    };
    const res = saveRouteSchema.safeParse(payload);
    if (res.success) return [];
    return res.error.issues.map((i) => i.message);
  }, [editingRouteId, routeName, coachLayoutId, isActive, stops]);

  function handleSaveRoute(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setFeedback(null);

    const payload = {
      id: editingRouteId,
      name: routeName,
      coachLayoutId,
      isActive,
      stops: stops.map((s) => ({
        cityName: s.cityName,
        arrivalOffsetMins: s.arrivalOffsetMins,
        departureOffsetMins: s.departureOffsetMins,
        boardingPoints: s.boardingPoints
          .filter((bp) => bp.name.trim().length > 0 || (bp.landmark?.trim().length ?? 0) > 0)
          .map((bp) => ({
            name: bp.name,
            landmark: bp.landmark,
            offset_mins: bp.offset_mins,
          })),
      })),
    };

    const parsed = saveRouteSchema.safeParse(payload);
    if (!parsed.success) {
      setFeedback({
        type: 'error',
        message: parsed.error.issues[0]?.message ?? 'Route validation failed',
      });
      return;
    }

    startTransition(async () => {
      const res = await saveRouteAction(parsed.data);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error });
        return;
      }

      const saved = res.data;
      setEditingRouteId(saved.id);
      setRouteName(saved.name);
      setCoachLayoutId(saved.coachLayoutId);
      setIsActive(saved.isActive);
      setStops(hydrateStopsFromRoute(saved));
      setRoutesList((prev) => {
        const exists = prev.some((r) => r.id === saved.id);
        return exists
          ? prev.map((r) => (r.id === saved.id ? saved : r))
          : [saved, ...prev];
      });
      setFeedback({
        type: 'success',
        message: `Saved "${saved.name}" with ${saved.stops.length} stops (${saved.expectedFarePairs} fare segments).`,
      });
      router.refresh();
    });
  }

  function handleToggleActive(route: RouteWithStopsRecord) {
    setFeedback(null);
    startTransition(async () => {
      const res = await toggleRouteActiveAction(route.id, !route.isActive);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error });
        return;
      }
      setRoutesList((prev) =>
        prev.map((r) => (r.id === route.id ? { ...r, isActive: res.data.isActive } : r)),
      );
      if (editingRouteId === route.id) {
        setIsActive(res.data.isActive);
      }
      router.refresh();
    });
  }

  function handleDeleteRoute(routeId: string) {
    setFeedback(null);
    startTransition(async () => {
      const res = await deleteRouteAction(routeId);
      if (!res.ok) {
        setFeedback({ type: 'error', message: res.error });
        setConfirmDeleteId(null);
        return;
      }
      const remaining = routesList.filter((r) => r.id !== routeId);
      setRoutesList(remaining);
      setConfirmDeleteId(null);
      if (editingRouteId === routeId) {
        if (remaining[0]) {
          loadRoute(remaining[0]);
        } else {
          startNewRoute();
        }
      }
      setFeedback({ type: 'success', message: 'Route deleted.' });
      router.refresh();
    });
  }

  return (
    <div className="mx-auto max-w-[1440px] space-y-4">
      <div aria-live="polite" className="visually-hidden">
        {liveAnnouncement}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-semibold tracking-tight text-slate-900">
              Routes &amp; Multi-Station Stops
            </h1>
            <Badge variant={editingRouteId ? 'available' : 'secondary'}>
              {editingRouteId ? 'Editing Route' : 'New Route Draft'}
            </Badge>
          </div>
          <p className="text-xs text-slate-500">
            Configure multi-station corridors, ordered stops, and boarding points for{' '}
            <span className="font-medium text-slate-700">{operatorName}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={startNewRoute}>
            <Plus className="size-3.5" aria-hidden="true" />
            New Route
          </Button>
          {editingRouteId && (
            <Button asChild variant="outline" size="sm">
              <Link href={`/dashboard/routes/${editingRouteId}/fares`}>
                <TableProperties className="size-3.5" aria-hidden="true" />
                Open Fare Matrix
                <ArrowRight className="size-3.5" aria-hidden="true" />
              </Link>
            </Button>
          )}
        </div>
      </div>

      {layouts.length === 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
          <span>
            You must save at least one <strong>Coach Layout</strong> before creating a
            route.
          </span>
          <Button asChild size="sm" variant="outline">
            <Link href="/dashboard/layouts">Create Coach Layout →</Link>
          </Button>
        </div>
      )}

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

      <div className="grid grid-cols-1 gap-4 xl:grid-cols-[320px_minmax(0,1fr)]">
        {/* Left: Saved Routes Directory */}
        <Card className="border-slate-200 bg-white h-fit">
          <CardHeader className="px-4 py-3">
            <CardTitle className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Configured Routes ({routesList.length})
            </CardTitle>
            <CardDescription>Select a route to edit stops or fares</CardDescription>
          </CardHeader>
          <CardContent className="p-2">
            {routesList.length === 0 ? (
              <div className="rounded-md border border-dashed border-slate-200 px-3 py-8 text-center text-xs text-slate-500">
                No routes saved yet. Build your stop sequence on the right and click
                Save Route.
              </div>
            ) : (
              <ul className="space-y-2">
                {routesList.map((route) => {
                  const selected = editingRouteId === route.id;
                  const faresComplete =
                    route.expectedFarePairs > 0 &&
                    route.configuredFarePairs >= route.expectedFarePairs;
                  return (
                    <li
                      key={route.id}
                      className={cn(
                        'rounded-md border p-3 transition-colors',
                        selected
                          ? 'border-slate-900 bg-slate-50'
                          : 'border-slate-200 bg-white hover:border-slate-300',
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => loadRoute(route)}
                        className="w-full text-left"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">
                            {route.name}
                          </span>
                          <Badge variant={route.isActive ? 'available' : 'secondary'}>
                            {route.isActive ? 'Active' : 'Paused'}
                          </Badge>
                        </div>

                        <p className="mt-1 text-[11px] text-slate-600">
                          {route.coachLayoutName} · {route.coachTotalSeats} seats
                        </p>

                        {route.stops.length > 0 && (
                          <p className="mt-1 truncate text-[11px] text-slate-500">
                            {route.stops.map((s) => s.cityName).join(' → ')}
                          </p>
                        )}
                      </button>

                      <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                        <Badge
                          variant={faresComplete ? 'available' : 'locked'}
                          className="font-mono text-[10px]"
                        >
                          {route.configuredFarePairs}/{route.expectedFarePairs} Fares
                        </Badge>

                        <div className="flex items-center gap-1.5">
                          <Link
                            href={`/dashboard/routes/${route.id}/fares`}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-800 hover:bg-slate-100"
                          >
                            Fare Matrix →
                          </Link>

                          <button
                            type="button"
                            onClick={() => handleToggleActive(route)}
                            className="rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-600 hover:bg-slate-100 hover:text-slate-900"
                          >
                            {route.isActive ? 'Pause' : 'Enable'}
                          </button>

                          {confirmDeleteId === route.id ? (
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDeleteRoute(route.id)}
                                className="rounded bg-red-600 px-1.5 py-0.5 text-[11px] font-semibold text-white hover:bg-red-700"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="rounded px-1 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"
                              >
                                ×
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(route.id)}
                              aria-label={`Delete route ${route.name}`}
                              className="rounded p-1 text-red-700 hover:bg-red-50"
                            >
                              <Trash2 className="size-3.5" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </CardContent>
        </Card>

        {/* Right: Route Form + Ordered Stops Builder */}
        <form onSubmit={handleSaveRoute} className="space-y-4 min-w-0">
          <Card className="border-slate-200 bg-white">
            <CardHeader className="px-4 py-3">
              <CardTitle className="flex items-center gap-2 text-sm">
                <RouteIcon className="size-4 text-slate-800" aria-hidden="true" />
                Route Configuration
              </CardTitle>
            </CardHeader>
            <CardContent className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_280px_auto]">
              <div className="space-y-1.5">
                <Label htmlFor={routeNameId}>Route Name</Label>
                <Input
                  id={routeNameId}
                  value={routeName}
                  onChange={(e) => setRouteName(e.target.value)}
                  placeholder="e.g. Bengaluru → Hyderabad Overnight Express"
                  required
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={layoutSelectId}>Assigned Coach Layout</Label>
                <Select
                  id={layoutSelectId}
                  value={coachLayoutId}
                  onChange={(e) => setCoachLayoutId(e.target.value)}
                  required
                >
                  <option value="">Select coach layout...</option>
                  {layouts.map((layout) => (
                    <option key={layout.id} value={layout.id}>
                      {layout.name} ({layout.totalSeats} seats · {layout.busType})
                    </option>
                  ))}
                </Select>
              </div>

              <div className="flex items-end pb-1.5">
                <label
                  htmlFor={activeCheckboxId}
                  className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-700"
                >
                  <input
                    id={activeCheckboxId}
                    type="checkbox"
                    checked={isActive}
                    onChange={(e) => setIsActive(e.target.checked)}
                    className="size-4 rounded border-slate-300 accent-slate-900"
                  />
                  <span>Active Route</span>
                </label>
              </div>
            </CardContent>
          </Card>

          {/* Ordered Stops Builder */}
          <Card className="border-slate-200 bg-white">
            <CardHeader className="flex-row items-center justify-between px-4 py-3">
              <div>
                <CardTitle className="text-sm">
                  Ordered Stops ({stops.length}) ·{' '}
                  <span className="font-mono text-xs font-normal text-slate-500">
                    {(stops.length * (stops.length - 1)) / 2} fare segments
                  </span>
                </CardTitle>
                <CardDescription>
                  Drag handles or use Up/Down arrows to reorder stops (`stop_index: 0, 1,
                  2...`)
                </CardDescription>
              </div>

              <Button type="button" variant="outline" size="sm" onClick={addStop}>
                <Plus className="size-3.5" aria-hidden="true" />
                Add Stop
              </Button>
            </CardHeader>

            <CardContent className="p-4">
              <ol className="space-y-3">
                {stops.map((stop, idx) => {
                  const isOrigin = idx === 0;
                  const isDestination = idx === stops.length - 1;
                  const isDraggingThis = dragIndex === idx;
                  const isDropTarget =
                    dragIndex !== null &&
                    dropTargetIndex === idx &&
                    dragIndex !== idx;

                  return (
                    <li
                      key={stop.key}
                      ref={(el) => {
                        stopRowRefs.current[idx] = el;
                      }}
                      className={cn(
                        'rounded-lg border bg-white p-3.5 shadow-2xs transition-colors',
                        isDraggingThis
                          ? 'border-slate-900 bg-slate-50 ring-2 ring-slate-900/15'
                          : isDropTarget
                            ? 'border-slate-900 border-dashed bg-slate-50/70'
                            : 'border-slate-200',
                      )}
                    >
                      {/* Stop Header + Reorder Controls */}
                      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onPointerDown={(e) => handleHandlePointerDown(e, idx)}
                            onPointerMove={handleHandlePointerMove}
                            onPointerUp={(e) => finishPointerDrag(e, true)}
                            onPointerCancel={(e) => finishPointerDrag(e, false)}
                            style={{
                              touchAction: 'none',
                              WebkitUserSelect: 'none',
                              userSelect: 'none',
                            }}
                            aria-label={`Drag to reorder stop ${idx} ${stop.cityName || ''}`}
                            className="inline-flex h-7 w-7 cursor-grab items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-500 hover:bg-slate-100 hover:text-slate-900 active:cursor-grabbing"
                          >
                            <GripVertical className="size-3.5" aria-hidden="true" />
                          </button>

                          <span className="inline-flex items-center gap-1.5 rounded bg-slate-900 px-2 py-0.5 font-mono text-[11px] font-semibold text-white">
                            #{idx}
                          </span>
                          <span className="text-xs font-semibold text-slate-800">
                            {isOrigin
                              ? 'Origin Stop'
                              : isDestination
                                ? 'Final Destination'
                                : `Intermediate Stop ${idx}`}
                          </span>
                          <span className="font-mono text-[11px] text-slate-500">
                            Arr {formatOffsetMinutes(stop.arrivalOffsetMins)} · Dep{' '}
                            {formatOffsetMinutes(stop.departureOffsetMins)}
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={idx === 0}
                            onClick={() => moveStop(idx, idx - 1)}
                            aria-label={`Move ${stop.cityName || `stop ${idx}`} up`}
                            className="h-7 w-7 p-0"
                          >
                            <ArrowUp className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={idx === stops.length - 1}
                            onClick={() => moveStop(idx, idx + 1)}
                            aria-label={`Move ${stop.cityName || `stop ${idx}`} down`}
                            className="h-7 w-7 p-0"
                          >
                            <ArrowDown className="size-3.5" aria-hidden="true" />
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={stops.length <= 2}
                            onClick={() => removeStop(idx)}
                            aria-label={`Remove ${stop.cityName || `stop ${idx}`}`}
                            className="h-7 px-2 text-red-700 hover:bg-red-50 hover:text-red-800"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      </div>

                      {/* Stop City & Timing Fields */}
                      <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <div className="space-y-1">
                          <Label htmlFor={`${stop.key}-city`}>City / Station Name</Label>
                          <Input
                            id={`${stop.key}-city`}
                            value={stop.cityName}
                            onChange={(e) =>
                              updateStop(idx, { cityName: e.target.value })
                            }
                            placeholder="e.g. Anantapur"
                            required
                          />
                        </div>

                        <div className="space-y-1">
                          <Label htmlFor={`${stop.key}-arr`}>
                            Arrival Offset (mins)
                          </Label>
                          <Input
                            id={`${stop.key}-arr`}
                            type="number"
                            min={0}
                            step={1}
                            value={stop.arrivalOffsetMins}
                            onChange={(e) => {
                              const arr = Math.max(0, Number(e.target.value) || 0);
                              updateStop(idx, {
                                arrivalOffsetMins: arr,
                                departureOffsetMins: Math.max(
                                  arr,
                                  stop.departureOffsetMins,
                                ),
                              });
                            }}
                            required
                          />
                        </div>

                        <div className="space-y-1">
                          <Label htmlFor={`${stop.key}-dep`}>
                            Departure Offset (mins)
                          </Label>
                          <Input
                            id={`${stop.key}-dep`}
                            type="number"
                            min={stop.arrivalOffsetMins}
                            step={1}
                            value={stop.departureOffsetMins}
                            onChange={(e) =>
                              updateStop(idx, {
                                departureOffsetMins: Math.max(
                                  0,
                                  Number(e.target.value) || 0,
                                ),
                              })
                            }
                            required
                          />
                        </div>
                      </div>

                      {/* Boarding Points JSON Sub-Builder */}
                      <div className="mt-3 rounded-md border border-slate-200 bg-slate-50/70 p-3">
                        <div className="mb-2 flex items-center justify-between gap-2">
                          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700">
                            <MapPin className="size-3.5 text-slate-500" aria-hidden="true" />
                            Boarding / Dropping Points ({stop.boardingPoints.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => addBoardingPoint(idx)}
                            className="inline-flex items-center gap-1 rounded border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-100"
                          >
                            <Plus className="size-3" aria-hidden="true" />
                            Add Point
                          </button>
                        </div>

                        {stop.boardingPoints.length === 0 ? (
                          <p className="text-[11px] text-slate-500">
                            No boarding points added for this stop yet.
                          </p>
                        ) : (
                          <div className="space-y-2">
                            {stop.boardingPoints.map((bp, bpIdx) => (
                              <div
                                key={`${stop.key}-bp-${bpIdx}`}
                                className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_110px_auto]"
                              >
                                <div>
                                  <label
                                    htmlFor={`${stop.key}-bp-name-${bpIdx}`}
                                    className="visually-hidden"
                                  >
                                    Boarding point name
                                  </label>
                                  <Input
                                    id={`${stop.key}-bp-name-${bpIdx}`}
                                    value={bp.name}
                                    onChange={(e) =>
                                      updateBoardingPoint(idx, bpIdx, {
                                        name: e.target.value,
                                      })
                                    }
                                    placeholder="Point name (e.g. Majestic Gate 2)"
                                    className="h-7 text-xs"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`${stop.key}-bp-lm-${bpIdx}`}
                                    className="visually-hidden"
                                  >
                                    Landmark
                                  </label>
                                  <Input
                                    id={`${stop.key}-bp-lm-${bpIdx}`}
                                    value={bp.landmark ?? ''}
                                    onChange={(e) =>
                                      updateBoardingPoint(idx, bpIdx, {
                                        landmark: e.target.value,
                                      })
                                    }
                                    placeholder="Landmark (optional)"
                                    className="h-7 text-xs"
                                  />
                                </div>
                                <div>
                                  <label
                                    htmlFor={`${stop.key}-bp-off-${bpIdx}`}
                                    className="visually-hidden"
                                  >
                                    Offset minutes
                                  </label>
                                  <Input
                                    id={`${stop.key}-bp-off-${bpIdx}`}
                                    type="number"
                                    min={0}
                                    value={bp.offset_mins}
                                    onChange={(e) =>
                                      updateBoardingPoint(idx, bpIdx, {
                                        offset_mins: Math.max(
                                          0,
                                          Number(e.target.value) || 0,
                                        ),
                                      })
                                    }
                                    className="h-7 font-mono text-xs"
                                    title="Time offset in minutes"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeBoardingPoint(idx, bpIdx)}
                                  aria-label={`Remove boarding point ${bp.name || bpIdx + 1}`}
                                  className="inline-flex h-7 w-7 items-center justify-center rounded border border-slate-200 bg-white text-slate-500 hover:bg-red-50 hover:text-red-700"
                                >
                                  <Trash2 className="size-3" aria-hidden="true" />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ol>

              {/* Inline Validation & Save Footer */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4">
                <div className="text-xs">
                  {validationIssues.length > 0 ? (
                    <span className="inline-flex items-center gap-1.5 text-red-700">
                      <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
                      {validationIssues[0]}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-emerald-800">
                      <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
                      All {stops.length} stops &amp; offsets valid
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {editingRouteId && (
                    <Button asChild type="button" variant="outline" size="sm">
                      <Link href={`/dashboard/routes/${editingRouteId}/fares`}>
                        Configure Fare Matrix →
                      </Link>
                    </Button>
                  )}
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isPending || validationIssues.length > 0 || layouts.length === 0}
                  >
                    <Save className="size-3.5" aria-hidden="true" />
                    {isPending
                      ? 'Saving Route...'
                      : editingRouteId
                        ? 'Save Route & Stops'
                        : 'Create Route'}
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </form>
      </div>
    </div>
  );
}
