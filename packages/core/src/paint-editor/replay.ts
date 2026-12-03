/**
 * Replaying a painting from its data: every recorded stroke, and the changes recorded between them
 * (fills, clears, flattened relief, and wet-media events at the simulation clock they happened at),
 * repainted into a fresh, headless editor.
 *
 * - **Time-lapse**: frames of the painting as it is repainted (after strokes, and while wet paint
 *   flows between them), as PNGs and as a `VideoProject` of stills that the video editor's export
 *   path (`toVideoFfmpeg`) turns into an MP4.
 * - **High-resolution export**: the same replay at a larger scale (points, brush sizes, paper grain
 *   and rectangles scaled), so the picture is painted again with more pixels instead of upscaled.
 *
 * Strokes paint exactly as recorded: same seed, load and symmetry copies, and wet strokes apply
 * each point at the clock it was recorded at, with the simulation stepped in between, so wet paint
 * flows as it did. What was not recorded as data (imported pixels, merges, transforms of layers,
 * changes made before strokes were recorded) is not repeated: those layers start empty.
 */

import { encodePng } from '../raster/png';
import type { BlendMode } from '../raster/blend';
import { writeZip } from '../export/zip-writer';
import { emptySurface } from '../raster/surface';
import { mapLayer, flattenLayers } from '../raster/layers';
import type { VideoAsset, VideoClip, VideoProject } from '../video-editor/types';
import { toVideoFfmpeg, type VideoFfmpegExport } from '../video-editor/export';
import type { PaintDocumentState, PaintLayer, PaintPixelLayer } from './document';
import type { PaintEditorController, PixelImage } from './controller';
import type { PenPoint } from './engine';
import { varyStroke, type Affine, type RecordedStroke } from './strokes';
import type { PaintStrokeSession } from './stroke';
import type { WetEvent } from './wet';
import { scaleStencil } from './stencils';
import type { Sticker } from './stickers';
import type { PaintMagnet } from './ferro';
import type { CultureGrowEventData } from '../paint/culture';
import type { WetFlowSpec } from '../paint/wet/flow';
import type { WetParams, WetTilt } from '../paint/wet/model';
import type { LivePatternsInput, LivePatternsSettings } from '../paint/live-patterns';
import { downsampleRgba } from './render';
import { FREE_INTERVAL } from '../paint/wet/model';

export interface PaintReplayOptions {
  /** Paint at this many times the size (1 for a time-lapse; 1..8 for a high-resolution export). */
  scale?: number;
  /** Stop after this many strokes (default all). */
  strokes?: number;
  /**
   * The wet clock the painting had reached (the editor's): after the last item, a replay of the
   * whole painting lets the paint flow on to it, as it did after the last logged item (default: stop
   * at the last item).
   */
  clock?: number;
}

/** One frame of a replay. */
export interface ReplayFrame extends PixelImage {
  /** Strokes painted so far. */
  stroke: number;
  /** Wet-media clock (steps). */
  clock: number;
}

export interface TimeLapseOptions {
  /** Longest side of each frame in pixels (default 720). */
  maxSide?: number;
  /** A frame after every this many strokes (default: about `frames` frames over the whole painting). */
  strokesPerFrame?: number;
  /** About how many frames in all (default 120). */
  frames?: number;
  /** While wet paint flows between strokes, a frame every this many steps (default 60; 0: none). */
  wetStepsPerFrame?: number;
  /** Frames per second of the video (default 12). */
  fps?: number;
  /** Hold the finished painting this long at the end (ms, default 1500). */
  holdMs?: number;
  /** Called after each frame with how far along the replay is (0..1). */
  onProgress?: (done: number) => void;
}

export interface TimeLapse {
  fps: number;
  width: number;
  height: number;
  /** Each frame as PNG bytes. */
  frames: Uint8Array[];
  /** The frames as stills on a timeline (assets `frame-0001.png`…; `src` is that file name). */
  video: VideoProject;
  /** The ffmpeg command that renders `video` to `timelapse.mp4` from the frame files. */
  ffmpeg: VideoFfmpegExport;
  durationMs: number;
}

/** One thing a replay repeats: a recorded stroke, a wet event or a paint event. */
export type ReplayItem = { kind: 'stroke'; stroke: RecordedStroke } | { kind: 'wet'; event: WetEvent } | { kind: 'paint'; event: NonNullable<PaintDocumentState['paintEvents']>[number] };

/** Strokes and events in the order they happened. */
export function replayItems(doc: PaintDocumentState): ReplayItem[] {
  const items: Array<ReplayItem & { at: number; order: number }> = [];
  let order = 0;
  doc.strokes.forEach((stroke, i) => items.push({ kind: 'stroke', stroke, at: i + 0.5, order: order++ }));
  for (const event of doc.paintEvents ?? []) items.push({ kind: 'paint', event, at: event.at, order: order++ });
  for (const event of doc.wetEvents ?? []) items.push({ kind: 'wet', event, at: event.at ?? 0, order: order++ });
  items.sort((a, b) => a.at - b.at || a.order - b.order);
  return items.map(({ at: _a, order: _o, ...item }) => item as ReplayItem);
}

/** The clocks a replay item happens at: its first and its last (`null`: it doesn't depend on the clock). */
export function itemClocks(item: ReplayItem): { first: number; last: number } | null {
  if (item.kind === 'wet') return { first: item.event.clock, last: item.event.clock };
  if (item.kind !== 'stroke' || item.stroke.brush.engine !== 'wet') return null;
  const steps = item.stroke.steps;
  if (!steps?.length) return null;
  return { first: steps[0], last: item.stroke.endStep ?? steps[steps.length - 1] };
}

/** The latest wet clock a document's log records (its strokes' points and pen-ups, its wet events); 0 for none. */
export function loggedWetClock(doc: Pick<PaintDocumentState, 'strokes' | 'wetEvents'>): number {
  let max = 0;
  for (const st of doc.strokes) {
    const steps = st.brush.engine === 'wet' ? st.steps : undefined;
    if (steps?.length) max = Math.max(max, st.endStep ?? steps[steps.length - 1]);
  }
  for (const e of doc.wetEvents ?? []) if (Number.isFinite(e.clock)) max = Math.max(max, e.clock);
  return max;
}

/** The largest wet clock (steps) a document's log is taken at its word for: about 200 days at 120 steps a second. */
export const MAX_WET_CLOCK = 2147483647;

/** Whether every clock a document's log records is a whole number of steps in 0..`MAX_WET_CLOCK`. */
function wetClocksInRange(doc: Pick<PaintDocumentState, 'strokes' | 'wetEvents'>): boolean {
  const ok = (v: number) => Number.isInteger(v) && v >= 0 && v <= MAX_WET_CLOCK;
  for (const st of doc.strokes) if (st.brush.engine === 'wet' && st.steps && !(st.steps.every(ok) && (st.endStep === undefined || ok(st.endStep)))) return false;
  return (doc.wetEvents ?? []).every((e) => ok(e.clock));
}

/** Whether a document's log has anything a wet clock is recorded for (a wet stroke with its clocks, or a wet event). */
export function hasWetLog(doc: Pick<PaintDocumentState, 'strokes' | 'wetEvents'>): boolean {
  return Boolean(doc.wetEvents?.length) || doc.strokes.some((st) => st.brush.engine === 'wet' && Boolean(st.steps?.length));
}

/**
 * Whether `e` dries every layer at once, everywhere (no layer, no rectangle): what opening a
 * document does to its wet paint (the save dried it), and the session break a reopened document
 * logs (`openedWetLog`).
 */
export function isDryAll(e: WetEvent): boolean {
  return e.kind === 'dry' && (e.layerId === undefined || e.layerId === '') && (e.data === undefined || e.data === null);
}

/**
 * The log of a document as it is opened, so a replay sees what happened (#720):
 * - The paint was dried when it was saved, at `clock` (the saved wet clock, else the log's
 *   latest): a `dry` event for every layer at that clock ends the log, so a replay lets the paint
 *   flow on to it (also after the last stroke) and dries it there, and paint added after opening
 *   mixes with dry paint, as it did.
 * - Documents saved before the wet clock went on across sessions have later sessions' clocks
 *   starting again at 0: each place the clocks go back is such a reopening, behind a `dry` of
 *   everything at the latest clock before it, and its clocks are moved to go on from the next
 *   multiple of `FREE_INTERVAL` (so the simulation frees tiles on the same steps it did).
 * A log with a clock past `MAX_WET_CLOCK` is left as it is (`null`), as is the clock.
 * `dry` is the dry added at the end (`null` when the log already ended with one); `null` when there
 * is no wet log.
 */
export function openedWetLog(doc: PaintDocumentState, clock: number | null): { strokes: RecordedStroke[]; wetEvents: WetEvent[]; clock: number; dry: WetEvent | null } | null {
  if (!hasWetLog(doc) || !wetClocksInRange(doc)) return null;
  // Walk the log in replay order: a clock earlier than one before it starts a new session.
  const session = new Map<object, { index: number; offset: number }>();
  const breaks: Array<{ clock: number; at: number }> = [];
  let offset = 0;
  let latest = 0;
  for (const item of replayItems(doc)) {
    const c = itemClocks(item);
    if (!c) continue;
    if (c.first + offset < latest) {
      breaks.push({ clock: latest, at: item.kind === 'stroke' ? doc.strokes.indexOf(item.stroke) : (item.event.at ?? 0) });
      // The session's 0 goes on the next multiple of FREE_INTERVAL: the simulation frees tiles on those, so it steps as it did.
      offset = Math.ceil(latest / FREE_INTERVAL) * FREE_INTERVAL;
    }
    session.set(item.kind === 'stroke' ? item.stroke : item.event, { index: breaks.length, offset });
    latest = Math.max(latest, c.last + offset);
  }
  let strokes = doc.strokes;
  let wetEvents = doc.wetEvents ?? [];
  if (breaks.length) {
    strokes = strokes.map((st) => {
      const d = session.get(st)?.offset ?? 0;
      return d && st.steps ? { ...st, steps: st.steps.map((v) => v + d), ...(st.endStep !== undefined ? { endStep: st.endStep + d } : {}) } : st;
    });
    // Break b goes in before the first wet event after it (a later `at`, or the same `at` in a later session).
    const next: WetEvent[] = [];
    const brk = (i: number): WetEvent => ({ clock: breaks[i].clock, at: breaks[i].at, kind: 'dry' });
    let b = 0;
    for (const e of wetEvents) {
      const s = session.get(e);
      const at = e.at ?? 0;
      while (b < breaks.length && (at > breaks[b].at || (at === breaks[b].at && s !== undefined && s.index > b))) next.push(brk(b++));
      next.push(s?.offset ? { ...e, clock: e.clock + s.offset } : e);
    }
    while (b < breaks.length) next.push(brk(b++));
    wetEvents = next;
  }
  const end = Math.max(latest, clock ?? 0);
  const last = wetEvents[wetEvents.length - 1];
  if (last && isDryAll(last) && last.clock === end && (last.at ?? 0) >= strokes.length) return { strokes, wetEvents, clock: end, dry: null };
  const dry: WetEvent = { clock: end, at: strokes.length, kind: 'dry' };
  return { strokes, wetEvents: [...wetEvents, dry], clock: end, dry };
}

/** The layer tree with every pixel layer empty (what a replay paints into). */
function emptiedLayers(layers: readonly PaintLayer[]): PaintLayer[] {
  let out = [...layers] as PaintLayer[];
  for (const l of flattenLayers(layers)) if (l.type === 'pixel') out = mapLayer(out, l.id, () => ({ ...(l as PaintPixelLayer), surface: emptySurface(4), offset: { x: 0, y: 0 } }));
  return out;
}

/** How a replay paints: at what scale, and where it lets the host in while wet paint flows. */
export interface ReplayItemOptions {
  /** Paint at this many times the size (default 1). */
  scale?: number;
  /** Step the simulation at most this many steps at a time (default: all at once). */
  wetChunk?: number;
  /** Called after each chunk of wet steps (with `wetChunk`). */
  onWetSteps?: (clock: number) => Promise<void> | void;
  /** A wet stroke takes at most this many points at a time (default: all those applied at one clock). */
  pointChunk?: number;
  /** Called between two chunks of a wet stroke's points (with `pointChunk`). */
  onPoints?: () => Promise<void> | void;
  /** Skip intermediate wet display shading and stats while building a replay in the background. */
  headless?: boolean;
}

/** The most steps `PaintEditorController.advanceWet` takes in one call. */
const MAX_ADVANCE_STEPS = 100000;

/**
 * Steps `target`'s wet simulation up to `clock` (in chunks of `wetChunk`); without a simulation
 * yet, its clock is set there. Returns how far the clock moved.
 */
export async function advanceReplayClock(target: PaintEditorController, clock: number, options: ReplayItemOptions = {}): Promise<number> {
  const start = target.wet.clock;
  let left = clock - start;
  if (left <= 0) return 0;
  if (!target.wet.world) {
    // No simulation yet: nothing flows, but the clock (and time-based mutations) go on.
    target.advanceMutations(left / target.wet.speed);
    target.wet.setClock(clock);
    return target.wet.clock - start;
  }
  await target.wet.world.ready;
  // Nothing wet: the world jumps its clock without stepping, so no need for chunks or yields.
  const jumpDry = async (steps: number) => {
    if (options.headless) {
      await target.advanceWetStepsHeadless(steps);
      return;
    }
    // `advanceWet` takes at most MAX_ADVANCE_STEPS at a time.
    for (let rest = steps; rest > 0; ) {
      const n = Math.min(rest, MAX_ADVANCE_STEPS);
      const ran = (await target.advanceWet({ steps: n })).steps;
      if (ran <= 0) {
        target.wet.setClock(clock);
        break;
      }
      rest -= ran;
    }
  };
  if (!target.wet.isWet()) {
    await jumpDry(left);
    return target.wet.clock - start;
  }
  const chunk = options.wetChunk ? Math.max(1, options.wetChunk) : Infinity;
  while (left > 0) {
    if (!target.wet.isWet()) {
      await jumpDry(left);
      break;
    }
    const n = Math.min(left, chunk);
    const ran = options.headless ? await target.advanceWetStepsHeadless(n) : (await target.advanceWet({ steps: n })).steps;
    if (Number.isFinite(chunk)) await options.onWetSteps?.(target.wet.clock);
    if (ran <= 0) {
      // No simulation yet: nothing flows, but the clock goes on (a world made later starts there, as it did).
      target.wet.setClock(clock);
      break;
    }
    left -= ran;
  }
  return target.wet.clock - start;
}

/** What a recorded stroke replays with (`beginStroke` / `paintStroke` options without the points), at `scale`. */
export function replayStrokeInit(st: RecordedStroke, scale = 1) {
  return {
    layerId: st.layerId,
    color: st.color,
    brush: st.brush,
    seed: st.seed,
    copies: (st.copies ?? []) as Affine[],
    // The exits it opened (#1011), and none for a stroke that opened none.
    portalExits: (st.portalExits ?? []).map((e) => ({ ...e, map: (scale === 1 ? e.map : [e.map[0], e.map[1], e.map[2], e.map[3], e.map[4] * scale, e.map[5] * scale]) as Affine })),
    ...(st.load ? { load: st.load } : {}),
    ...(st.paint ? { paint: st.paint } : {}),
    ...(st.targets ? { targets: st.targets } : {}),
    snapToPerspective: false,
    stencils: false,
    maskStencils: (st.stencils ?? []).map((x) => (scale === 1 ? x : scaleStencil(x, scale))),
    ...(st.scrapeLayerIds ? { scrapeLayerIds: st.scrapeLayerIds } : {}),
    deposit: st.deposit ? (scale === 1 ? st.deposit : { ...st.deposit, scale: st.deposit.scale * scale, bead: st.deposit.bead * scale }) : null,
  };
}

/** Ends a replayed wet stroke and waits until the simulation has applied all of it. */
export async function finishReplayStroke(target: PaintEditorController, session: PaintStrokeSession): Promise<void> {
  await target.wetIdle();
  session.end();
  while (session.pendingEnd) {
    await target.wetIdle();
    session.completeWetEnd();
    if (session.pendingEnd) await new Promise((r) => setTimeout(r, 0));
  }
}

/**
 * Repeats one recorded stroke or event (`replayItems`) on `target`: strokes paint exactly as
 * recorded (wet ones point by point, each at its clock), events change what they changed. A
 * stroke's effect paint must already be prepared (`prepareEffectPaints`), except a path-mapped
 * one, which is prepared here.
 */
export async function replayItem(target: PaintEditorController, item: ReplayItem, options: ReplayItemOptions = {}): Promise<void> {
  const s = options.scale ?? 1;
  const scaleM: Affine = [s, 0, 0, s, 0, 0];
  const advanceTo = (clock: number) => advanceReplayClock(target, clock, options);
  const sr = (r: { x: number; y: number; width: number; height: number }) => ({ x: r.x * s, y: r.y * s, width: r.width * s, height: r.height * s });
  if (item.kind === 'paint') {
    if (options.headless && target.wet.wetLayerIds().length) target.wet.syncDisplays();
    const e = item.event;
    if (e.kind === 'magnets') {
      const d = e.data as { magnets?: PaintMagnet[]; advect?: boolean } | undefined;
      const list = (d?.magnets ?? []).map((m) => (s === 1 ? m : { ...m, x: m.x * s, y: m.y * s, radius: Math.min(2000, Math.max(8, m.radius * s)) }));
      target.replaceMagnets(list, Boolean(d?.advect));
      return;
    }
    if (!target.getLayer(e.layerId)) return;
    if (e.kind === 'fill') target.fillLayer({ layerId: e.layerId, ...(e.data as object) });
    else if (e.kind === 'fill-region') {
      const d = (e.data ?? {}) as {
        points?: Array<{ x: number; y: number }>;
        x?: number;
        y?: number;
        reference?: string;
        color?: string;
        opacity?: number;
        blend?: BlendMode;
        tolerance?: number;
        closeGap?: number;
        expand?: number;
        antialias?: boolean;
        grain?: number;
        pressure?: number;
        wet?: boolean;
      };
      if (d.wet) await target.wetIdle();
      const pts = d.points ? d.points.map((p) => ({ x: p.x * s, y: p.y * s })) : d.x !== undefined && d.y !== undefined ? [{ x: d.x * s, y: d.y * s }] : [];
      target.fillRegion({
        ...d,
        layerId: e.layerId,
        points: pts,
        ...(d.closeGap !== undefined ? { closeGap: Math.min(32, d.closeGap * s) } : {}),
        ...(d.expand !== undefined ? { expand: Math.max(-16, Math.min(16, d.expand * s)) } : {}),
      });
    } else if (e.kind === 'clear') target.clearLayer(e.layerId);
    else if (e.kind === 'cure-ferrofluid') target.cureFerrofluid(e.layerId);
    else if (e.kind === 'culture-grow') target.replayCultureGrow(e.layerId, e.data as unknown as CultureGrowEventData, s);
    else if (e.kind === 'live-strokes') {
      const d = e.data as { strokes?: RecordedStroke[]; rasterized?: boolean } | undefined;
      if (d?.rasterized) target.replaceLiveStrokes(e.layerId, null);
      else {
        const list = (d?.strokes ?? []).map((st) => (s === 1 ? st : { ...varyStroke(st, scaleM, { scale: s }), ...(st.stencils ? { stencils: st.stencils.map((x) => scaleStencil(x, s)) } : {}) }));
        await target.prepareEffectPaints(list.flatMap((st) => (st.paint?.type === 'effect' ? [st.paint] : [])));
        target.replaceLiveStrokes(e.layerId, list);
      }
    } else if (e.kind === 'stickers') {
      const list = ((e.data as { stickers?: Sticker[] })?.stickers ?? []).map((x) => (s === 1 ? x : { ...x, x: x.x * s, y: x.y * s, size: x.size * s }));
      target.replaceStickers(e.layerId, list);
    } else target.flattenRelief(e.layerId);
    return;
  }
  if (item.kind === 'wet') {
    const e = item.event;
    await target.wetIdle();
    await advanceTo(e.clock);
    try {
      switch (e.kind) {
        case 'dry': {
          const rect = e.data as { x: number; y: number; width: number; height: number } | undefined;
          const ids = e.layerId?.split(',').filter(Boolean);
          if (ids?.length) for (const id of ids) target.dryPaint({ layerId: id, rect: rect ? sr(rect) : undefined });
          else target.dryPaint({ rect: rect ? sr(rect) : undefined });
          break;
        }
        case 'tilt':
          target.setCanvasTilt(e.data as WetTilt);
          break;
        case 'params':
          if (e.layerId && target.getLayer(e.layerId)) target.setWetParams(e.layerId, e.data as WetParams);
          break;
        case 'flow': {
          const f = { ...(e.data as WetFlowSpec) };
          if (f.center) f.center = { x: f.center.x * s, y: f.center.y * s };
          if (f.scale) f.scale = Math.min(1024, f.scale * s);
          if (e.layerId && target.getLayer(e.layerId)) target.setFlowMap(e.layerId, f);
          break;
        }
        case 'wet-paper': {
          const d = e.data as { rect: { x: number; y: number; width: number; height: number }; amount: number };
          if (e.layerId && target.getLayer(e.layerId)) target.wetPaper({ layerId: e.layerId, rect: sr(d.rect), amount: d.amount });
          break;
        }
        case 'live-patterns': {
          const d = e.data as LivePatternsSettings | null;
          if (e.layerId && target.getLayer(e.layerId)) {
            target.setLivePatterns(e.layerId, d ? { ...d, scale: Math.min(4, d.scale * s), enabled: true } : { enabled: false });
          }
          break;
        }
        case 'seed-live-patterns': {
          const d = e.data as {
            points: Array<{ x: number; y: number; strength?: number }>;
            radius: number;
            seed: number;
            settings?: LivePatternsInput;
          };
          if (e.layerId && target.getLayer(e.layerId) && Array.isArray(d.points)) {
            target.seedLivePatterns({
              layerId: e.layerId,
              points: d.points.map((p) => ({ ...p, x: p.x * s, y: p.y * s })),
              radius: Math.min(512, d.radius * s),
              seed: d.seed,
              ...(d.settings ? { ...d.settings, ...(d.settings.scale ? { scale: Math.min(4, d.settings.scale * s) } : {}) } : {}),
            });
          }
          break;
        }
        case 'ghost-release': {
          const d = e.data as { linger?: number } | undefined;
          if (e.layerId && target.getLayer(e.layerId)) target.wet.releaseGhost(e.layerId, d?.linger);
          break;
        }
        case 'ghost-keep': {
          if (e.layerId && target.getLayer(e.layerId)) target.wet.keepGhost(e.layerId);
          break;
        }
      }
    } catch {
      // An event that no longer applies (its layer went away) is skipped.
    }
    return;
  }
  const st = s === 1 ? item.stroke : varyStroke(item.stroke, scaleM, { scale: s });
  if (!target.getLayer(st.layerId)) return;
  if (st.paint?.type === 'effect' && st.paint.map?.by === 'path') await target.prepareEffectPaints([st.paint]);
  const init = replayStrokeInit(st, s);
  if (st.brush.engine === 'wet' && st.steps?.length === st.points.length) {
    // Each point at the clock it was recorded at, the simulation stepped in between.
    await target.wetIdle();
    await advanceTo(st.steps[0]);
    const prevDefer = target.deferWetStrokeDisplay;
    if (options.headless) target.deferWetStrokeDisplay = true;
    try {
      const session = target.beginStroke({ ...init, start: st.points[0] });
      // Points applied at the same clock go in together (the same dabs as one by one, without a display update each).
      for (let i = 0; i < st.points.length; ) {
        let j = i + 1;
        while (j < st.points.length && st.steps[j] === st.steps[i] && j - i < (options.pointChunk ?? Infinity)) j++;
        await advanceTo(st.steps[i]);
        await target.wetIdle();
        session.push(st.points.slice(i, j) as PenPoint[]);
        if (options.pointChunk && j < st.points.length) await options.onPoints?.();
        i = j;
      }
      // The pen lifted later than the last point: the paint flowed under the open stroke until then.
      if (st.endStep !== undefined) await advanceTo(st.endStep);
      await finishReplayStroke(target, session);
    } finally {
      target.deferWetStrokeDisplay = prevDefer;
    }
  } else {
    await target.wetIdle();
    if (options.headless && target.wet.wetLayerIds().length) target.wet.syncDisplays();
    target.paintStroke({ ...init, points: st.points });
  }
}

/**
 * Replays a controller's painting into `target` (a fresh controller the caller made at the scaled
 * size; see `PaintEditorController.createReplayTarget`), calling `onFrame` where frames are due.
 */
export async function replayPainting(
  source: PaintDocumentState,
  target: PaintEditorController,
  options: PaintReplayOptions & { onStroke?: (index: number) => Promise<void> | void; onWetSteps?: (clock: number) => Promise<void> | void; wetChunk?: number; clock?: number } = {}
): Promise<void> {
  const s = options.scale ?? 1;
  const scaleM: Affine = [s, 0, 0, s, 0, 0];
  const items = replayItems(source);
  const maxStrokes = options.strokes ?? source.strokes.length;
  // Strokes are synchronous: render their effect paint first (throws naming an effect that cannot be),
  // as the scaled strokes ask for it (scaling a stroke-mapped effect scales its map length).
  // A path-mapped stroke has a canvas-sized render of its own: those are rendered one at a time.
  const scaled = source.strokes.slice(0, maxStrokes).map((st) => (s === 1 ? st : varyStroke(st, scaleM, { scale: s })));
  await target.prepareEffectPaints(scaled.flatMap((st) => (st.paint?.type === 'effect' && st.paint.map?.by !== 'path' ? [st.paint] : [])));
  const itemOptions: ReplayItemOptions = { scale: s, wetChunk: options.wetChunk, onWetSteps: options.onWetSteps };
  let strokes = 0;
  for (const item of items) {
    if (item.kind === 'stroke') {
      if (strokes >= maxStrokes) break;
      strokes++;
      if (!target.getLayer(item.stroke.layerId)) continue;
    }
    await replayItem(target, item, itemOptions);
    if (item.kind === 'stroke') await options.onStroke?.(strokes);
  }
  // Paint that flowed on after the last logged item (the whole painting only).
  if (options.clock !== undefined && maxStrokes >= source.strokes.length) {
    await target.wetIdle();
    await advanceReplayClock(target, options.clock, itemOptions);
  }
}

/** A frame of `target` at most `maxSide` pixels on its longest side. */
export function replayFrame(target: PaintEditorController, maxSide: number, stroke: number): ReplayFrame {
  const img = target.renderPreview({ maxSide, wet: 'display' });
  return { ...img, stroke, clock: target.getState().wet.clock };
}

/** Frames as stills on a video timeline, `1 / fps` each, with the last held for `holdMs`. */
export function timeLapseVideo(frameCount: number, width: number, height: number, fps: number, holdMs: number, name = 'Time-lapse'): { video: VideoProject; ffmpeg: VideoFfmpegExport; durationMs: number } {
  const w = Math.max(2, 2 * Math.round(width / 2));
  const h = Math.max(2, 2 * Math.round(height / 2));
  const frameMs = 1000 / fps;
  const assets: VideoAsset[] = [];
  const clips: VideoClip[] = [];
  for (let i = 0; i < frameCount; i++) {
    const id = `frame-${String(i + 1).padStart(4, '0')}`;
    assets.push({ id, kind: 'image', src: `${id}.png`, name: `${id}.png`, width, height });
    const start = Math.round(i * frameMs * 1000) / 1000;
    const end = i === frameCount - 1 ? start + frameMs + holdMs : Math.round((i + 1) * frameMs * 1000) / 1000;
    clips.push({ id: `clip-${i + 1}`, type: 'media', asset: id, start, duration: end - start } as VideoClip);
  }
  const video: VideoProject = { version: 1, name, width: w, height: h, fps, background: '#000000', assets, tracks: [{ id: 'v1', kind: 'video', clips } as VideoProject['tracks'][number]] };
  const durationMs = frameCount ? clips[clips.length - 1].start + clips[clips.length - 1].duration : 0;
  return { video, ffmpeg: toVideoFfmpeg(video, { output: 'timelapse.mp4' }), durationMs };
}

/**
 * Builds the time-lapse of a painting (see `PaintEditorController.timeLapse`); `clock` is the wet
 * clock the painting had reached, so paint that flowed on after the last logged item flows in it too.
 */
export async function buildTimeLapse(source: PaintDocumentState, target: PaintEditorController, options: TimeLapseOptions = {}, clock?: number): Promise<TimeLapse> {
  const maxSide = Math.max(32, Math.min(4096, Math.round(options.maxSide ?? 720)));
  const total = source.strokes.length;
  const perFrame = Math.max(1, options.strokesPerFrame ?? Math.ceil(total / Math.max(1, options.frames ?? 120)));
  const wetEvery = options.wetStepsPerFrame ?? 60;
  const fps = Math.max(1, Math.min(60, options.fps ?? 12));
  const frames: Uint8Array[] = [];
  let width = 0;
  let height = 0;
  const shoot = (stroke: number) => {
    const f = replayFrame(target, maxSide, stroke);
    width = f.width;
    height = f.height;
    frames.push(encodePng(f.width, f.height, f.data));
  };
  shoot(0);
  await replayPainting(source, target, {
    clock,
    wetChunk: wetEvery > 0 ? wetEvery : 0,
    onStroke: (i) => {
      if (i % perFrame === 0 || i === total) shoot(i);
      options.onProgress?.(total ? i / total : 1);
    },
    onWetSteps: wetEvery > 0 ? () => shoot(-1) : undefined,
  });
  // Let the last wet paint settle on screen.
  const { video, ffmpeg, durationMs } = timeLapseVideo(frames.length, width, height, fps, options.holdMs ?? 1500);
  return { fps, width, height, frames, video, ffmpeg, durationMs };
}

/** A contact sheet: up to `count` frames side by side, for a quick look. */
export function contactSheet(frames: readonly PixelImage[], columns = 3, cell = 200): PixelImage {
  const n = frames.length;
  const rows = Math.ceil(n / columns);
  if (n) cell = Math.min(cell, frames[0].width);
  const ar = n ? frames[0].height / frames[0].width : 1;
  const ch = Math.max(1, Math.round(cell * ar));
  const out = new Uint8ClampedArray(columns * cell * rows * ch * 4).fill(255);
  const W = columns * cell;
  frames.forEach((f, i) => {
    const small = downsampleRgba(f.data, f.width, f.height, cell, ch);
    const ox = (i % columns) * cell;
    const oy = Math.floor(i / columns) * ch;
    for (let y = 0; y < ch; y++) out.set(small.subarray(y * cell * 4, (y + 1) * cell * 4), ((oy + y) * W + ox) * 4);
  });
  return { width: W, height: rows * ch, data: out };
}

export { emptiedLayers };

/**
 * A time-lapse as one ZIP: the frames (`frame-0001.png`…), the video project (`timelapse.json`,
 * which the video editor opens), and `render.sh` with the ffmpeg command that turns them into
 * `timelapse.mp4`.
 */
export async function timeLapseZip(tl: TimeLapse): Promise<Uint8Array> {
  const entries = tl.frames.map((data, i) => ({ name: `frame-${String(i + 1).padStart(4, '0')}.png`, data }));
  entries.push({ name: 'timelapse.json', data: new TextEncoder().encode(JSON.stringify(tl.video, null, 2)) });
  entries.push({ name: 'render.sh', data: new TextEncoder().encode(`#!/bin/sh\n# Renders the time-lapse with ffmpeg (run in this folder).\n${tl.ffmpeg.command}\n`) });
  return writeZip(entries, { compression: 'store' });
}
