'use client';

import Link from 'next/link';
import {
  AlertCircle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  ChevronRight,
  GripVertical,
  MapPin,
  Plus,
  Save,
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select } from '@/components/ui/select';
import type { BoardingPoint } from '@/lib/engine/types';
import { formatOffsetMinutes } from '@/lib/fares/pairs';
import type { CoachLayoutRecord } from '@/lib/services/coach-layouts';
import type { RouteWithStopsRecord } from '@/lib/services/routes';
import {
  formatRouteDisplay,
  SURFACE_CARD_CLASS,
  toDisplayTitle,
} from '@/lib/ui-format';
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
  const [viewMode, setViewMode] = useState<'list' | 'editor'>('list');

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
  const [expandedBoardingKeys, setExpandedBoardingKeys] = useState<Set<string>>(
    () => new Set(),
  );
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [liveAnnouncement, setLiveAnnouncement] = useState('');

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

  function openRouteInEditor(route: RouteWithStopsRecord) {
    setEditingRouteId(route.id);
    setRouteName(route.name);
    setCoachLayoutId(route.coachLayoutId);
    setIsActive(route.isActive);
    setStops(hydrateStopsFromRoute(route));
    setExpandedBoardingKeys(new Set());
    setConfirmDeleteId(null);
    setFeedback(null);
    setViewMode('editor');
  }

  function startNewRoute() {
    setEditingRouteId(undefined);
    setRouteName('');
    setCoachLayoutId(layouts[0]?.id ?? '');
    setIsActive(true);
    setStops(createInitialBlankStops());
    setExpandedBoardingKeys(new Set());
    setConfirmDeleteId(null);
    setFeedback(null);
    setViewMode('editor');
  }

  function toggleBoardingPointsExpanded(key: string) {
    setExpandedBoardingKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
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

    const movedLabel = stops[fromIdx].cityName.trim() || `Stop ${fromIdx + 1}`;
    setStops((prev) => {
      const next = [...prev];
      const [removed] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, removed);
      return next;
    });
    setLiveAnnouncement(`Moved ${movedLabel} to stop ${toIdx + 1}.`);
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
    setLiveAnnouncement(`Added stop ${stops.length + 1}.`);
  }

  function removeStop(idx: number) {
    if (stops.length <= 2) return;
    const label = stops[idx].cityName.trim() || `Stop ${idx + 1}`;
    setStops((prev) => prev.filter((_, i) => i !== idx));
    setLiveAnnouncement(`Removed ${label}.`);
  }

  function updateStop(idx: number, patch: Partial<EditableStop>) {
    setStops((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    );
  }

  function addBoardingPoint(stopIdx: number) {
    const stopKey = stops[stopIdx]?.key;
    if (stopKey) {
      setExpandedBoardingKeys((prev) => new Set(prev).add(stopKey));
    }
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
          .filter(
            (bp) =>
              bp.name.trim().length > 0 || (bp.landmark?.trim().length ?? 0) > 0,
          )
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
        message: parsed.error.issues[0]?.message ?? 'Please check the route fields.',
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
        message: `Saved "${saved.name}" with ${saved.stops.length} stops.`,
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
        setViewMode('list');
      }
      setFeedback({ type: 'success', message: 'Route deleted.' });
      router.refresh();
    });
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
              Routes
            </h1>
            <p className="mt-0.5 text-xs text-zinc-500">
              Corridors, station stops, and segment fares for {operatorName}.
            </p>
          </div>

          <Button
            type="button"
            onClick={startNewRoute}
            disabled={layouts.length === 0}
          >
            <Plus className="size-4" aria-hidden="true" />
            New Route
          </Button>
        </div>

        {layouts.length === 0 && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-amber-50 px-4 py-3 text-xs text-amber-900">
            <span>Create a coach layout before adding a bus route.</span>
            <Button asChild size="sm" variant="ghost" className="text-amber-900 hover:bg-amber-100">
              <Link href="/dashboard/layouts">Go to Layouts →</Link>
            </Button>
          </div>
        )}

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
          {routesList.length === 0 ? (
            <div className="px-6 py-14 text-center">
              <p className="text-sm font-medium text-zinc-950">No routes yet</p>
              <p className="mt-1 text-xs text-zinc-500">
                Add your first route to define stops, boarding points, and fares.
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <caption className="visually-hidden">Configured routes</caption>
                <thead className="border-b border-zinc-100 text-zinc-500">
                  <tr>
                    <th scope="col" className="px-6 py-3.5 font-medium">
                      Route
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-medium">
                      Coach
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-medium">
                      Fares
                    </th>
                    <th scope="col" className="px-4 py-3.5 font-medium">
                      Status
                    </th>
                    <th scope="col" className="px-6 py-3.5 text-right font-medium">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100">
                  {routesList.map((route) => {
                    const faresComplete =
                      route.expectedFarePairs > 0 &&
                      route.configuredFarePairs >= route.expectedFarePairs;
                    const firstStop = route.stops[0]?.cityName;
                    const lastStop = route.stops[route.stops.length - 1]?.cityName;
                    const corridor =
                      route.stops.length > 0
                        ? route.stops.map((s) => toDisplayTitle(s.cityName)).join(' → ')
                        : `${route.stops.length} stops`;
                    const title = formatRouteDisplay(route.name, firstStop, lastStop);
                    const showCorridorSubtitle =
                      route.stops.length > 2 || title !== corridor;

                    return (
                      <tr
                        key={route.id}
                        className="transition-colors hover:bg-zinc-50/70"
                      >
                        <td className="px-6 py-4 align-middle">
                          <button
                            type="button"
                            onClick={() => openRouteInEditor(route)}
                            className="cursor-pointer text-left font-semibold text-zinc-950 hover:underline"
                          >
                            {title}
                          </button>
                          {showCorridorSubtitle && (
                            <p className="mt-0.5 max-w-md truncate text-[11px] text-zinc-500">
                              {corridor}
                            </p>
                          )}
                        </td>
                        <td className="px-4 py-4 align-middle text-zinc-600 tabular-nums">
                          {toDisplayTitle(route.coachLayoutName)} · {route.coachTotalSeats} seats
                        </td>
                        <td className="px-4 py-4 align-middle text-xs tabular-nums">
                          <span
                            className={cn(
                              faresComplete ? 'text-zinc-700' : 'font-medium text-amber-700',
                            )}
                          >
                            {route.configuredFarePairs} / {route.expectedFarePairs} set
                          </span>
                        </td>
                        <td className="px-4 py-4 align-middle">
                          <Badge dot variant={route.isActive ? 'available' : 'secondary'}>
                            {route.isActive ? 'Active' : 'Paused'}
                          </Badge>
                        </td>
                        <td className="px-6 py-4 text-right align-middle">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => openRouteInEditor(route)}
                            >
                              Edit Stops
                            </Button>
                            <Button asChild variant="ghost" size="sm">
                              <Link href={`/dashboard/routes/${route.id}/fares`}>
                                Fares
                              </Link>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              onClick={() => handleToggleActive(route)}
                            >
                              {route.isActive ? 'Pause' : 'Enable'}
                            </Button>

                            {confirmDeleteId === route.id ? (
                              <div className="inline-flex items-center gap-1 pl-1">
                                <Button
                                  type="button"
                                  variant="destructive"
                                  size="sm"
                                  className="h-7 px-2.5 text-xs"
                                  onClick={() => handleDeleteRoute(route.id)}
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
                                onClick={() => setConfirmDeleteId(route.id)}
                                aria-label={`Delete route ${title}`}
                                className="text-zinc-400 hover:bg-red-50 hover:text-red-700"
                              >
                                <Trash2 className="size-3.5" aria-hidden="true" />
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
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
    <form
      onSubmit={handleSaveRoute}
      className="mx-auto flex min-h-[calc(100vh-7rem)] max-w-5xl flex-col gap-5"
    >
      <div aria-live="polite" className="visually-hidden">
        {liveAnnouncement}
      </div>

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
            Routes
          </Button>

          <div className="hidden h-5 w-px bg-zinc-200 sm:block" />

          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor={routeNameId} className="visually-hidden">
              Route name
            </label>
            <Input
              id={routeNameId}
              value={routeName}
              onChange={(e) => setRouteName(e.target.value)}
              placeholder="e.g. Bengaluru → Hyderabad Express"
              required
              className="h-8 w-64 text-xs font-medium"
            />

            <label htmlFor={layoutSelectId} className="visually-hidden">
              Coach layout
            </label>
            <Select
              id={layoutSelectId}
              value={coachLayoutId}
              onChange={(e) => setCoachLayoutId(e.target.value)}
              required
              className="h-8 w-48 text-xs"
            >
              <option value="">Select coach...</option>
              {layouts.map((layout) => (
                <option key={layout.id} value={layout.id}>
                  {layout.name} ({layout.totalSeats} seats)
                </option>
              ))}
            </Select>

            <label
              htmlFor={activeCheckboxId}
              className="inline-flex cursor-pointer items-center gap-1.5 px-2 text-xs font-medium text-zinc-600"
            >
              <input
                id={activeCheckboxId}
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="size-3.5 rounded border-zinc-300 accent-zinc-950"
              />
              <span>Active</span>
            </label>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {editingRouteId && (
            <Button asChild type="button" variant="ghost" size="sm">
              <Link href={`/dashboard/routes/${editingRouteId}/fares`}>
                Fare Matrix →
              </Link>
            </Button>
          )}
          <Button
            type="submit"
            size="sm"
            disabled={isPending || validationIssues.length > 0 || layouts.length === 0}
          >
            <Save className="size-3.5" aria-hidden="true" />
            {isPending ? 'Saving...' : editingRouteId ? 'Save Route' : 'Create Route'}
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

      {/* Focused Ordered Stops Surface */}
      <section className={cn(SURFACE_CARD_CLASS, 'flex-1')}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-100 px-6 py-4">
          <div>
            <h2 className="text-sm font-semibold tracking-[-0.02em] text-zinc-950">
              Stops Sequence ({stops.length})
            </h2>
            <p className="text-xs text-zinc-500 tabular-nums">
              {(stops.length * (stops.length - 1)) / 2} bookable city pairs · Drag handles or use arrows to reorder
            </p>
          </div>

          <Button type="button" variant="outline" size="sm" onClick={addStop}>
            <Plus className="size-3.5" aria-hidden="true" />
            Add Stop
          </Button>
        </div>

        <ol className="divide-y divide-zinc-100">
          {stops.map((stop, idx) => {
            const isOrigin = idx === 0;
            const isDestination = idx === stops.length - 1;
            const isDraggingThis = dragIndex === idx;
            const isDropTarget =
              dragIndex !== null && dropTargetIndex === idx && dragIndex !== idx;
            const bpExpanded = expandedBoardingKeys.has(stop.key);

            return (
              <li
                key={stop.key}
                ref={(el) => {
                  stopRowRefs.current[idx] = el;
                }}
                className={cn(
                  'px-6 py-5 transition-colors',
                  isDraggingThis && 'bg-zinc-50',
                  isDropTarget && 'bg-zinc-50/70',
                )}
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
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
                      aria-label={`Drag to reorder stop ${idx + 1} ${stop.cityName || ''}`}
                      className="inline-flex size-7 cursor-grab items-center justify-center rounded-md text-zinc-400 hover:bg-zinc-100 hover:text-zinc-700 active:cursor-grabbing"
                    >
                      <GripVertical className="size-4" aria-hidden="true" />
                    </button>

                    <span className="text-xs font-semibold text-zinc-950">
                      {isOrigin
                        ? 'Origin'
                        : isDestination
                          ? 'Destination'
                          : `Stop ${idx + 1}`}
                    </span>

                    <span className="text-[11px] text-zinc-400 tabular-nums">
                      Arr {formatOffsetMinutes(stop.arrivalOffsetMins)} · Dep{' '}
                      {formatOffsetMinutes(stop.departureOffsetMins)}
                    </span>
                  </div>

                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={idx === 0}
                      onClick={() => moveStop(idx, idx - 1)}
                      aria-label={`Move ${stop.cityName || `stop ${idx + 1}`} up`}
                      className="size-7 p-0"
                    >
                      <ArrowUp className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={idx === stops.length - 1}
                      onClick={() => moveStop(idx, idx + 1)}
                      aria-label={`Move ${stop.cityName || `stop ${idx + 1}`} down`}
                      className="size-7 p-0"
                    >
                      <ArrowDown className="size-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      disabled={stops.length <= 2}
                      onClick={() => removeStop(idx)}
                      aria-label={`Remove ${stop.cityName || `stop ${idx + 1}`}`}
                      className="size-7 p-0 text-zinc-400 hover:bg-red-50 hover:text-red-700"
                    >
                      <Trash2 className="size-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>

                <div className="mt-3 grid grid-cols-1 gap-3 pl-9 sm:grid-cols-3">
                  <div className="space-y-1">
                    <Label htmlFor={`${stop.key}-city`}>City Name</Label>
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
                    <Label htmlFor={`${stop.key}-arr`}>Arrival Offset (mins)</Label>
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
                      className="tabular-nums"
                      required
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor={`${stop.key}-dep`}>Departure Offset (mins)</Label>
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
                      className="tabular-nums"
                      required
                    />
                  </div>
                </div>

                {/* Progressive Disclosure for Boarding / Dropping Points */}
                <div className="mt-3 pl-9">
                  <button
                    type="button"
                    onClick={() => toggleBoardingPointsExpanded(stop.key)}
                    aria-expanded={bpExpanded}
                    className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-zinc-500 hover:text-zinc-950"
                  >
                    <ChevronRight
                      className={cn(
                        'size-3.5 transition-transform',
                        bpExpanded && 'rotate-90',
                      )}
                      aria-hidden="true"
                    />
                    <MapPin className="size-3" aria-hidden="true" />
                    <span>
                      Boarding / dropping points ({stop.boardingPoints.length})
                    </span>
                  </button>

                  {bpExpanded && (
                    <div className="mt-3 space-y-2.5 border-l-2 border-zinc-100 pl-4">
                      {stop.boardingPoints.map((bp, bpIdx) => (
                        <div
                          key={`${stop.key}-bp-${bpIdx}`}
                          className="grid grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_100px_auto]"
                        >
                          <Input
                            aria-label="Boarding point name"
                            value={bp.name}
                            onChange={(e) =>
                              updateBoardingPoint(idx, bpIdx, {
                                name: e.target.value,
                              })
                            }
                            placeholder="Point name (e.g. Majestic Gate 2)"
                            className="h-8 text-xs"
                          />
                          <Input
                            aria-label="Landmark"
                            value={bp.landmark ?? ''}
                            onChange={(e) =>
                              updateBoardingPoint(idx, bpIdx, {
                                landmark: e.target.value,
                              })
                            }
                            placeholder="Landmark (optional)"
                            className="h-8 text-xs"
                          />
                          <Input
                            aria-label="Offset minutes"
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
                            className="h-8 text-xs tabular-nums"
                          />
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => removeBoardingPoint(idx, bpIdx)}
                            aria-label={`Remove point ${bp.name || bpIdx + 1}`}
                            className="size-8 p-0 text-zinc-400 hover:bg-red-50 hover:text-red-700"
                          >
                            <Trash2 className="size-3.5" aria-hidden="true" />
                          </Button>
                        </div>
                      ))}

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => addBoardingPoint(idx)}
                        className="h-7 px-2 text-xs text-zinc-600"
                      >
                        <Plus className="size-3" aria-hidden="true" />
                        Add Point
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>

        <div className="flex items-center justify-between border-t border-zinc-100 px-6 py-4 text-xs">
          {validationIssues.length > 0 ? (
            <span className="inline-flex items-center gap-1.5 text-red-600">
              <AlertCircle className="size-3.5 shrink-0" aria-hidden="true" />
              {validationIssues[0]}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1.5 text-emerald-700">
              <CheckCircle2 className="size-3.5 shrink-0" aria-hidden="true" />
              All {stops.length} stops valid
            </span>
          )}
        </div>
      </section>
    </form>
  );
}
