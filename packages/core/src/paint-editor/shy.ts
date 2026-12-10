/**
 * Shy paint (#839): paint that moves away. A stroke laid with a `shy` brush is watched
 * (`doc.shy`); when a later stroke comes within its `reach` (the pen path, any layer, when it is
 * afraid of the cursor; the painted footprint of a mark stroke on its own layer, when it is afraid
 * of paint), it retreats by up to `speed` px straight away from the closest point, the nearer the
 * more. The retreat moves the stroke's footprint pixels by whole pixels on its layer in the same
 * undo step as the stroke that scared it, so undo puts it back and a replay of the tools does the
 * same. Pen-down strokes only: hover is view state and would not replay. A stroke cornered at the
 * canvas edge slides along it, or stays when it cannot. With `recover`, a stroke left alone (a
 * later stroke that does not come near it) creeps back that fraction of the way home.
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
}

export const DEFAULT_SHY: Readonly<ShySettings> = { reach: 24, speed: 8, recover: 0, afraid: 'both' };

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
  };
}

/** One watched shy stroke. */
export interface ShyEntry {
  /** `y1`, `y2`, … */
  id: string;
  /** The recorded stroke whose paint moves. */
  strokeId: string;
  layerId: string;
  /** How far its paint sits from where it was laid, whole document px. */
  offset: { x: number; y: number };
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
  return { next: s.next, entries: s.entries.map((e) => ({ ...e, offset: { ...e.offset } })) };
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
    entries.push({ id: e.id, strokeId: e.strokeId, layerId: e.layerId, offset: { x: off.x as number, y: off.y as number }, retreats: e.retreats as number });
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
 * `surface` with the stroke's footprint (every pixel within `radius` of `path`, document px)
 * moved by `move` whole px: each pixel of the footprint before or after the move takes the pixel
 * `move` behind it, so the stroke lands at its new place and its old place closes over with what
 * lay behind it. The layer sits at `layerOffset`.
 */
export function moveShyFootprint(surface: TiledSurface, path: readonly ShyPoint[], radius: number, move: { x: number; y: number }, layerOffset: ShyPoint): TiledSurface {
  if (!move.x && !move.y) return surface;
  const moved = path.map((p) => ({ x: p.x + move.x, y: p.y + move.y }));
  const a = shyBounds(path, radius);
  const b = shyBounds(moved, radius);
  const x0 = Math.min(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const box: RasterRect = { x: x0, y: y0, width: Math.max(a.x + a.width, b.x + b.width) - x0, height: Math.max(a.y + a.height, b.y + b.height) - y0 };
  const local = { x: box.x - layerOffset.x, y: box.y - layerOffset.y, width: box.width, height: box.height };
  const src: RasterRect = { x: local.x - move.x, y: local.y - move.y, width: box.width, height: box.height };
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
  let changed = false;
  for (let j = 0; j < box.height; j++) {
    for (let i = 0; i < box.width; i++) {
      const x = box.x + i + 0.5;
      const y = box.y + j + 0.5;
      if (!inside(moved, x, y) && !inside(path, x, y)) continue;
      const k = (j * box.width + i) * 4;
      for (let c = 0; c < 4; c++) {
        if (out[k + c] !== from[k + c]) changed = true;
        out[k + c] = from[k + c];
      }
    }
  }
  return changed ? writeRegion(surface, local, out) : surface;
}

/** A shy stroke's move in one step, as the stroke result reports it. */
export interface ShyMove {
  id: string;
  strokeId: string;
  /** `retreat` from a stroke that came near, or `recover` back toward home. */
  kind: 'retreat' | 'recover';
  /** The whole-px move this step (zero when cornered). */
  moved: { x: number; y: number };
  /** Where its paint now sits against where it was laid. */
  offset: { x: number; y: number };
  /** The stroke that scared it (a retreat). */
  from?: string;
  /** It had nowhere to go: the canvas edge held it. */
  cornered?: boolean;
}

/** An entry as the tools describe it. */
export function describeShy(e: ShyEntry, bounds: RasterRect | null, settings: ShySettings | null): { id: string; strokeId: string; layerId: string; offset: { x: number; y: number }; retreats: number; bounds: RasterRect | null; reach: number | null; afraid: ShyAfraid | null } {
  return { id: e.id, strokeId: e.strokeId, layerId: e.layerId, offset: { ...e.offset }, retreats: e.retreats, bounds, reach: settings?.reach ?? null, afraid: settings?.afraid ?? null };
}
