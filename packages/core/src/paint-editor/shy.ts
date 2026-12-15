/**
 * Shy paint (#839): paint that moves away. A stroke laid with a `shy` brush is watched
 * (`doc.shy`); when a later stroke comes within its `reach` (the pen path, any layer, when it is
 * afraid of the cursor; the painted footprint of a mark stroke on its own layer, when it is afraid
 * of paint), the part of it nearest that stroke flinches away by up to `speed` px, the nearer the
 * more. The flinch is local: it is strongest at the stroke's point closest to the intruder and
 * falls off smoothly to nothing `falloff` px from there, so the stroke bends or bulges away there
 * and its far parts stay exactly where they are. The bend warps the stroke's footprint pixels on
 * its layer (each pixel takes the whole pixel the smooth bend brings to it, so the moved part stays
 * joined to the still part) in the same undo step as the stroke that scared it, so undo puts it
 * back and a replay of the tools does the same. Pen-down strokes only: hover is view state and
 * would not replay. A part cornered at the canvas edge slides along it, or stays when it cannot.
 * With `recover`, a stroke left alone (a later stroke that does not come near it) creeps back that
 * fraction of the way home, each part by its own distance.
 *
 * This module is pure geometry and pixels; it imports nothing from the stroke or brush modules
 * (it is read by the brush model).
 */

import { readRegion, writeRegion, type RasterRect, type TiledSurface } from '../raster/surface';

/** The engines whose strokes can be shy (dry marks whose pixels are the whole stroke). */
export const SHY_ENGINES = ['dab', 'mixer', 'particle', 'bristle'] as const;

/** At most this many shy strokes are watched on a painting; later ones are not. */
export const MAX_SHY = 64;

/** What a shy stroke is afraid of. */
export type ShyAfraid = 'cursor' | 'paint' | 'both';

/** A brush's shy settings (engine form, every field present). */
export interface ShySettings {
  /** How far away it notices, px from its edge, 4..120. */
  reach: number;
  /** The most it retreats from one stroke, px, 1..40. */
  speed: number;
  /** The fraction of the way home it creeps back each time it is left alone, 0..1 (0: stays). */
  recover: number;
  /** The pen path of any later stroke (`cursor`), paint laid on its layer (`paint`), or both. */
  afraid: ShyAfraid;
  /** How far along the stroke one flinch spreads, px from the point nearest the intruder, 8..400 (beyond it the stroke stays put). */
  falloff: number;
}

export const DEFAULT_SHY: Readonly<ShySettings> = { reach: 24, speed: 8, recover: 0, afraid: 'both', falloff: 48 };

const round4 = (v: number) => Math.round(v * 10000) / 10000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Shy settings with every field in range (`fallback` fills the missing ones). */
export function normalizeShy(input: unknown, fallback: ShySettings = DEFAULT_SHY): ShySettings {
  const s = (input && typeof input === 'object' ? input : {}) as Partial<ShySettings>;
  const afraid = s.afraid === 'cursor' || s.afraid === 'paint' || s.afraid === 'both' ? s.afraid : fallback.afraid;
  return {
    reach: round4(clamp(num(s.reach, fallback.reach), 4, 120)),
    speed: round4(clamp(num(s.speed, fallback.speed), 1, 40)),
    recover: round4(clamp(num(s.recover, fallback.recover), 0, 1)),
    afraid,
    falloff: round4(clamp(num(s.falloff, fallback.falloff), 8, 400)),
  };
}

/** One watched shy stroke. */
export interface ShyEntry {
  /** `y1`, `y2`, … */
  id: string;
  /** The recorded stroke whose paint moves. */
  strokeId: string;
  layerId: string;
  /** How far its whole paint sits from where it was laid, whole document px (documents saved before shy paint bent locally). */
  offset: { x: number; y: number };
  /**
   * How far each part of it sits from where it was laid on top of `offset`: x, y pairs for the
   * points of `shyShape(stroke.points)`, px (1e-4). Missing when no part has moved.
   */
  bend?: number[];
  /** How many times it has retreated. */
  retreats: number;
}

/** The shy strokes a painting watches. */
export interface ShyState {
  /** The number of the next id. */
  next: number;
  /** The watched strokes, in the order they were laid. */
  entries: ShyEntry[];
}

/** Shy state as saved (a copy). */
export function shyStateToJSON(s: ShyState): ShyState {
  return { next: s.next, entries: s.entries.map((e) => ({ ...e, offset: { ...e.offset }, ...(e.bend ? { bend: [...e.bend] } : {}) })) };
}

/** Shy state read from JSON, or `null` when it is not one. */
export function shyStateFromJSON(raw: unknown): ShyState | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (!Number.isInteger(o.next) || (o.next as number) < 1 || !Array.isArray(o.entries)) return null;
  const entries: ShyEntry[] = [];
  for (const r of o.entries as unknown[]) {
    if (entries.length >= MAX_SHY || !r || typeof r !== 'object') continue;
    const e = r as Record<string, unknown>;
    const off = e.offset as Record<string, unknown> | undefined;
    if (typeof e.id !== 'string' || typeof e.strokeId !== 'string' || typeof e.layerId !== 'string' || !off || !Number.isInteger(off.x) || !Number.isInteger(off.y) || !Number.isInteger(e.retreats) || (e.retreats as number) < 0) continue;
    const bend = Array.isArray(e.bend) && e.bend.length >= 2 && e.bend.length <= SHY_PATH_SAMPLES * 2 && e.bend.length % 2 === 0 && e.bend.every((v) => typeof v === 'number' && Number.isFinite(v)) ? (e.bend as number[]).map(round4) : null;
    entries.push({ id: e.id, strokeId: e.strokeId, layerId: e.layerId, offset: { x: off.x as number, y: off.y as number }, ...(bend ? { bend } : {}), retreats: e.retreats as number });
  }
  return { next: o.next as number, entries };
}

/** A point in document px. */
export interface ShyPoint {
  x: number;
  y: number;
}

/** At most this many points of a path are measured (evenly picked), so long strokes stay cheap. */
export const SHY_PATH_SAMPLES = 128;

/** Up to `SHY_PATH_SAMPLES` points of `points`, evenly picked, always with the first and last, moved by `offset`. */
export function shyPath(points: readonly ShyPoint[], offset: ShyPoint = { x: 0, y: 0 }): ShyPoint[] {
  const n = points.length;
  if (n <= SHY_PATH_SAMPLES) return points.map((p) => ({ x: p.x + offset.x, y: p.y + offset.y }));
  const out: ShyPoint[] = [];
  for (let i = 0; i < SHY_PATH_SAMPLES; i++) {
    const p = points[Math.round((i * (n - 1)) / (SHY_PATH_SAMPLES - 1))];
    out.push({ x: p.x + offset.x, y: p.y + offset.y });
  }
  return out;
}

/** The most spacing between the points of a shy stroke's shape, px, before `SHY_PATH_SAMPLES` caps them. */
export const SHY_SPACING = 4;

/**
 * A shy stroke's shape as laid: its pen path resampled evenly along its length, every
 * `SHY_SPACING` px (at most `SHY_PATH_SAMPLES` points, always the first and last), so a bend can
 * move part of it while the rest stays put.
 */
export function shyShape(points: readonly ShyPoint[]): ShyPoint[] {
  const n = points.length;
  if (!n) return [];
  const cum = [0];
  for (let i = 1; i < n; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    cum.push(cum[i - 1] + Math.sqrt(dx * dx + dy * dy));
  }
  const len = cum[n - 1];
  if (!(len > 0)) return [{ x: points[0].x, y: points[0].y }];
  const count = Math.min(SHY_PATH_SAMPLES, Math.max(2, Math.ceil(len / SHY_SPACING) + 1));
  const out: ShyPoint[] = [];
  let j = 1;
  for (let i = 0; i < count; i++) {
    const d = i === count - 1 ? len : (len * i) / (count - 1);
    while (j < n - 1 && cum[j] < d) j++;
    const a = points[j - 1];
    const b = points[j];
    const seg = cum[j] - cum[j - 1];
    const t = seg > 0 ? clamp((d - cum[j - 1]) / seg, 0, 1) : 0;
    out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  }
  return out;
}

/** Where a watched stroke's shape sits now: `shape` (from `shyShape`) moved by the entry's offset and bend. */
export function shyEntryShape(shape: readonly ShyPoint[], e: Pick<ShyEntry, 'offset' | 'bend'>): ShyPoint[] {
  const bend = e.bend && e.bend.length === shape.length * 2 ? e.bend : null;
  return shape.map((p, i) => ({ x: p.x + e.offset.x + (bend ? bend[i * 2] : 0), y: p.y + e.offset.y + (bend ? bend[i * 2 + 1] : 0) }));
}

/** The bend that puts `shape` (as laid) at `now`, px (1e-4), or `undefined` when nothing moved beyond `offset`. */
export function shyBendOf(shape: readonly ShyPoint[], now: readonly ShyPoint[], offset: { x: number; y: number }): number[] | undefined {
  const bend: number[] = [];
  let any = false;
  for (let i = 0; i < shape.length; i++) {
    const bx = round4(now[i].x - shape[i].x - offset.x) || 0;
    const by = round4(now[i].y - shape[i].y - offset.y) || 0;
    if (bx || by) any = true;
    bend.push(bx, by);
  }
  return any ? bend : undefined;
}

/** The part of `now` that moved furthest from `shape` (as laid): its move rounded to whole px. */
export function shyPeak(shape: readonly ShyPoint[], now: readonly ShyPoint[]): { x: number; y: number } {
  let best = { x: 0, y: 0 };
  let most = 0;
  for (let i = 0; i < shape.length; i++) {
    const dx = now[i].x - shape[i].x;
    const dy = now[i].y - shape[i].y;
    const m = dx * dx + dy * dy;
    if (m > most) {
      most = m;
      best = { x: dx, y: dy };
    }
  }
  return { x: Math.round(best.x) || 0, y: Math.round(best.y) || 0 };
}

/** How much of a flinch reaches `p`: 1 at `at`, falling smoothly to 0 at `radius` px from it. */
export function shyFalloff(p: ShyPoint, at: ShyPoint, radius: number): number {
  const dx = p.x - at.x;
  const dy = p.y - at.y;
  const r2 = radius * radius;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r2) return 0;
  const t = 1 - d2 / r2;
  return t * t;
}

/**
 * The radius a flinch of `move` spreads over on `shape`: the brush's `falloff`, but at least twice
 * the move (so the bend never folds or tears the paint) and twice the longest gap between points
 * of the shape (so it always bends some of them).
 */
export function shyBendRadius(falloff: number, move: { x: number; y: number }, shape: readonly ShyPoint[]): number {
  let gap = 0;
  for (let i = 1; i < shape.length; i++) {
    const dx = shape[i].x - shape[i - 1].x;
    const dy = shape[i].y - shape[i - 1].y;
    gap = Math.max(gap, Math.sqrt(dx * dx + dy * dy));
  }
  return Math.max(falloff, 2 * Math.sqrt(move.x * move.x + move.y * move.y), 2 * gap);
}

/** The points of `shape` a flinch at `at` reaches (within `radius`). */
export function shyReached(shape: readonly ShyPoint[], at: ShyPoint, radius: number): ShyPoint[] {
  return shape.filter((p) => shyFalloff(p, at, radius) > 0);
}

/** `shape` after a flinch of `move` at `at`: each point moves by `move` times how much of it reaches the point. */
export function shyBend(shape: readonly ShyPoint[], at: ShyPoint, move: { x: number; y: number }, radius: number): ShyPoint[] {
  return shape.map((p) => {
    const w = shyFalloff(p, at, radius);
    return w > 0 ? { x: p.x + move.x * w, y: p.y + move.y * w } : { x: p.x, y: p.y };
  });
}

/**
 * Where the paint at `q` comes from after a flinch of `move` at `at`: the offset back to its
 * source, found by solving `p + move·w(p) = q` (a few fixed-point steps; the bend radius keeps it
 * from folding). Exactly zero beyond `radius` of `at`.
 */
export function shyBendSource(q: ShyPoint, at: ShyPoint, move: { x: number; y: number }, radius: number): { x: number; y: number } {
  let w = shyFalloff(q, at, radius);
  for (let k = 0; k < 3; k++) w = shyFalloff({ x: q.x - move.x * w, y: q.y - move.y * w }, at, radius);
  return { x: move.x * w, y: move.y * w };
}

/**
 * Where the paint at `q` comes from when the shape's points moved from `from` to `to` (a creep
 * back home): the points' moves blended by their nearness to `q` (inverse fourth power), so the
 * paint follows the nearest parts smoothly.
 */
export function shyBlendSource(q: ShyPoint, from: readonly ShyPoint[], to: readonly ShyPoint[]): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  let sw = 0;
  for (let i = 0; i < to.length; i++) {
    const dx = q.x - to[i].x;
    const dy = q.y - to[i].y;
    const d = dx * dx + dy * dy + 1;
    const w = 1 / (d * d);
    sx += (to[i].x - from[i].x) * w;
    sy += (to[i].y - from[i].y) * w;
    sw += w;
  }
  return sw > 0 ? { x: sx / sw, y: sy / sw } : { x: 0, y: 0 };
}

/** The closest point on segment `a`–`b` to `p`. */
function closestOnSegment(p: ShyPoint, a: ShyPoint, b: ShyPoint): ShyPoint {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / len2, 0, 1) : 0;
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** The distance from `p` to the path, and the path point closest to it. */
function toPath(p: ShyPoint, path: readonly ShyPoint[]): { d: number; at: ShyPoint } {
  let best = { d: Infinity, at: path[0] };
  if (path.length === 1) {
    const d = Math.hypot(p.x - path[0].x, p.y - path[0].y);
    return { d, at: path[0] };
  }
  for (let i = 1; i < path.length; i++) {
    const q = closestOnSegment(p, path[i - 1], path[i]);
    const d = Math.hypot(p.x - q.x, p.y - q.y);
    if (d < best.d) best = { d, at: q };
  }
  return best;
}

/**
 * How close two paths come: the distance between them and the closest pair (`from` on the
 * intruder, `to` on the shy path). Measured from each intruder point to the shy path and each shy
 * point to the intruder, so crossing segments read as touching.
 */
export function shyNearest(intruder: readonly ShyPoint[], shy: readonly ShyPoint[]): { d: number; from: ShyPoint; to: ShyPoint } {
  let best = { d: Infinity, from: intruder[0], to: shy[0] };
  for (const p of intruder) {
    const r = toPath(p, shy);
    if (r.d < best.d) best = { d: r.d, from: p, to: r.at };
  }
  for (const q of shy) {
    const r = toPath(q, intruder);
    if (r.d < best.d) best = { d: r.d, from: r.at, to: q };
  }
  if (intruder.length > 1 && shy.length > 1) {
    for (let i = 1; i < intruder.length; i++) {
      for (let j = 1; j < shy.length; j++) {
        const hit = segmentsCross(intruder[i - 1], intruder[i], shy[j - 1], shy[j]);
        if (hit) return { d: 0, from: hit, to: hit };
      }
    }
  }
  return best;
}

function segmentsCross(a: ShyPoint, b: ShyPoint, c: ShyPoint, d: ShyPoint): ShyPoint | null {
  const rx = b.x - a.x;
  const ry = b.y - a.y;
  const sx = d.x - c.x;
  const sy = d.y - c.y;
  const den = rx * sy - ry * sx;
  if (den === 0) return null;
  const t = ((c.x - a.x) * sy - (c.y - a.y) * sx) / den;
  const u = ((c.x - a.x) * ry - (c.y - a.y) * rx) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + t * rx, y: a.y + t * ry } : null;
}

/** The mean of a path's points. */
export function shyCentroid(path: readonly ShyPoint[]): ShyPoint {
  let x = 0;
  let y = 0;
  for (const p of path) {
    x += p.x;
    y += p.y;
  }
  return { x: x / path.length, y: y / path.length };
}

/** The bounds of a path widened by `radius`, whole px. */
export function shyBounds(path: readonly ShyPoint[], radius: number): RasterRect {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of path) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const x = Math.floor(x0 - radius);
  const y = Math.floor(y0 - radius);
  return { x, y, width: Math.ceil(x1 + radius) - x, height: Math.ceil(y1 + radius) - y };
}

/**
 * The whole-pixel move of a retreat: `speed` scaled by how deep the intruder came into `reach`
 * (at least 1 px), straight from `from` to `to`, or from `from` to the path's centre when they
 * meet, or to the right when that is no help either.
 */
export function shyRetreat(s: ShySettings, gap: number, from: ShyPoint, to: ShyPoint, centre: ShyPoint): { x: number; y: number } {
  let dx = to.x - from.x;
  let dy = to.y - from.y;
  if (Math.hypot(dx, dy) < 1e-6) {
    dx = centre.x - from.x;
    dy = centre.y - from.y;
  }
  const len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    dx = 1;
    dy = 0;
  } else {
    dx /= len;
    dy /= len;
  }
  const amount = Math.max(1, s.speed * (1 - clamp(gap, 0, s.reach) / s.reach));
  return { x: Math.round(dx * amount) || 0, y: Math.round(dy * amount) || 0 };
}

/**
 * `move` cut so that `bounds` moved by it stays on a `width` × `height` canvas: each axis on its
 * own, so a stroke cornered on one side slides along it.
 */
export function shyClampMove(bounds: RasterRect, move: { x: number; y: number }, width: number, height: number): { x: number; y: number } {
  const axis = (lo: number, size: number, d: number, max: number) => {
    if (d < 0) return Math.max(d, Math.min(0, -lo));
    if (d > 0) return Math.min(d, Math.max(0, max - (lo + size)));
    return 0;
  };
  return { x: axis(bounds.x, bounds.width, move.x, width) || 0, y: axis(bounds.y, bounds.height, move.y, height) || 0 };
}

/**
 * `surface` with the stroke's footprint (every pixel within `radius` of the shape `before` or
 * `after`, document px) warped from `before` to `after`: each such pixel takes the whole pixel
 * `source(x, y)` (its centre, rounded) behind it, so the paint follows the shape and the place it
 * left closes over with what lay behind it. `maxShift` bounds how far any pixel looks, px. Returns the
 * surface and the document px it changed (`null` when none). The layer sits at `layerOffset`.
 */
export function warpShyFootprint(surface: TiledSurface, before: readonly ShyPoint[], after: readonly ShyPoint[], radius: number, source: (x: number, y: number) => { x: number; y: number }, maxShift: number, layerOffset: ShyPoint): { surface: TiledSurface; area: RasterRect | null } {
  const a = shyBounds(before, radius);
  const b = shyBounds(after, radius);
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const box: RasterRect = { x: x0, y: y0, width: Math.max(a.x + a.width, b.x + b.width) - x0, height: Math.max(a.y + a.height, b.y + b.height) - y0 };
  const pad = Math.ceil(maxShift) + 1;
  const local = { x: box.x - layerOffset.x, y: box.y - layerOffset.y, width: box.width, height: box.height };
  const src: RasterRect = { x: local.x - pad, y: local.y - pad, width: box.width + pad * 2, height: box.height + pad * 2 };
  const from = readRegion(surface, src);
  const out = readRegion(surface, local);
  const r2 = radius * radius;
  const inside = (pts: readonly ShyPoint[], x: number, y: number) => {
    const near = (px: number, py: number) => (x - px) * (x - px) + (y - py) * (y - py) <= r2;
    if (pts.length === 1) return near(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      const q = closestOnSegment({ x, y }, pts[i - 1], pts[i]);
      if (near(q.x, q.y)) return true;
    }
    return false;
  };
  let ax0 = Infinity;
  let ay0 = Infinity;
  let ax1 = -Infinity;
  let ay1 = -Infinity;
  for (let j = 0; j < box.height; j++) {
    for (let i = 0; i < box.width; i++) {
      const x = box.x + i + 0.5;
      const y = box.y + j + 0.5;
      const d = source(x, y);
      const sx = Math.round(d.x) || 0;
      const sy = Math.round(d.y) || 0;
      if (!sx && !sy) continue;
      if (!inside(after, x, y) && !inside(before, x, y)) continue;
      const fi = clamp(i - sx + pad, 0, src.width - 1);
      const fj = clamp(j - sy + pad, 0, src.height - 1);
      const k = (j * box.width + i) * 4;
      const f = (fj * src.width + fi) * 4;
      let changed = false;
      for (let c = 0; c < 4; c++) {
        if (out[k + c] !== from[f + c]) changed = true;
        out[k + c] = from[f + c];
      }
      if (changed) {
        ax0 = Math.min(ax0, box.x + i);
        ay0 = Math.min(ay0, box.y + j);
        ax1 = Math.max(ax1, box.x + i + 1);
        ay1 = Math.max(ay1, box.y + j + 1);
      }
    }
  }
  if (ax0 === Infinity) return { surface, area: null };
  return { surface: writeRegion(surface, local, out), area: { x: ax0, y: ay0, width: ax1 - ax0, height: ay1 - ay0 } };
}

/** A shy stroke's move in one step, as the stroke result reports it. */
export interface ShyMove {
  id: string;
  strokeId: string;
  /** `retreat` from a stroke that came near, or `recover` back toward home. */
  kind: 'retreat' | 'recover';
  /** The whole-px move of the part that moved most this step (zero when cornered); parts further from `at` moved less. */
  moved: { x: number; y: number };
  /** The furthest any part of it now sits from where it was laid, whole px. */
  offset: { x: number; y: number };
  /** Where it flinched from: the point of the stroke nearest the stroke that scared it, px (a retreat). */
  at?: { x: number; y: number };
  /** The document px whose paint changed (missing when none did). */
  area?: RasterRect;
  /** The stroke that scared it (a retreat). */
  from?: string;
  /** It had nowhere to go: the canvas edge held it. */
  cornered?: boolean;
}

/** An entry as the tools describe it: `offset` is the furthest any part of it sits from where it was laid (`shyPeak`). */
export function describeShy(e: ShyEntry, offset: { x: number; y: number }, bounds: RasterRect | null, settings: ShySettings | null): { id: string; strokeId: string; layerId: string; offset: { x: number; y: number }; retreats: number; bounds: RasterRect | null; reach: number | null; afraid: ShyAfraid | null; falloff: number | null } {
  return { id: e.id, strokeId: e.strokeId, layerId: e.layerId, offset: { ...offset }, retreats: e.retreats, bounds, reach: settings?.reach ?? null, afraid: settings?.afraid ?? null, falloff: settings?.falloff ?? null };
}
