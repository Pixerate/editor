/**
 * Gravity paint (#840): a stroke that is a source of gravity. The brush's `gravity` facet makes the
 * stroke lay a well along its path as well as (or, with a clear tip, instead of) paint: wet paint on
 * the well's layer flows toward the path (away from it with `sign: 'repel'`), and within its reach the
 * well can cancel some of the canvas tilt (`override`). Dry paint does not feel it.
 *
 * Wells live on the document (`doc.gravityWells`), so laying, moving, retuning and removing one are
 * undo steps; the water's response is simulated wet time. The wet engine reads them as one more push
 * in each layer's flow map (`gravityField` in `paint/wet/flow.ts`), with no kernel change.
 */

import type { WetGravityPull } from '../paint/wet/flow';

/** The engines whose strokes can lay a well. */
export const GRAVITY_ENGINES = ['dab', 'wet', 'mixer', 'impasto', 'bristle'] as const;

/** At most this many wells on a painting. */
export const MAX_GRAVITY_WELLS = 16;

/** A well keeps at most this many points of its stroke. */
export const MAX_WELL_POINTS = 64;

export type GravitySign = 'attract' | 'repel';
export const GRAVITY_SIGNS: readonly GravitySign[] = ['attract', 'repel'];

/** A brush's gravity settings (engine form, every field present). */
export interface GravitySettings {
  /** Strength of the pull at the path, 0..1 (default 0.5); pen pressure scales it. */
  mass: number;
  /** How far the pull reaches, in tip radii, 1..40 (default 8). */
  reach: number;
  /** `attract` pulls wet paint in (default); `repel` pushes it away. */
  sign: GravitySign;
  /** How much of the tilt the well cancels within its reach, 0..1 (default 0: tilt and well add). */
  override: number;
}

export const DEFAULT_GRAVITY: Readonly<GravitySettings> = { mass: 0.5, reach: 8, sign: 'attract', override: 0 };

const round4 = (v: number) => Math.round(v * 10000) / 10000;
const round2 = (v: number) => Math.round(v * 100) / 100;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Gravity settings with every field in range (`fallback` fills the missing ones). */
export function normalizeGravity(input: unknown, fallback: GravitySettings = DEFAULT_GRAVITY): GravitySettings {
  const g = (input && typeof input === 'object' ? input : {}) as Partial<GravitySettings>;
  return {
    mass: round4(clamp(num(g.mass, fallback.mass), 0, 1)),
    reach: round4(clamp(num(g.reach, fallback.reach), 1, 40)),
    sign: g.sign === 'attract' || g.sign === 'repel' ? g.sign : fallback.sign,
    override: round4(clamp(num(g.override, fallback.override), 0, 1)),
  };
}

/** A well on the canvas. */
export interface GravityWell {
  /** `g1`, `g2`, … */
  id: string;
  /** The layer whose wet paint it pulls. */
  layerId: string;
  /** Its path, document px (the stroke's points, thinned to at most `MAX_WELL_POINTS`). */
  points: Array<{ x: number; y: number }>;
  /** Strength of the pull, 0..1. */
  mass: number;
  /** How far the pull reaches, px (2..2000). */
  reach: number;
  sign: GravitySign;
  /** How much of the tilt it cancels within its reach, 0..1. */
  override: number;
}

/** A stroke's points thinned evenly to at most `MAX_WELL_POINTS`, first and last kept, rounded to 0.01 px. */
export function wellPath(points: ReadonlyArray<{ x: number; y: number }>): Array<{ x: number; y: number }> {
  const n = points.length;
  if (n <= MAX_WELL_POINTS) return points.map((p) => ({ x: round2(p.x), y: round2(p.y) }));
  const out: Array<{ x: number; y: number }> = [];
  for (let i = 0; i < MAX_WELL_POINTS; i++) {
    const p = points[Math.round((i * (n - 1)) / (MAX_WELL_POINTS - 1))]!;
    out.push({ x: round2(p.x), y: round2(p.y) });
  }
  return out;
}

/** The well a stroke lays: its path, the brush's mass times the stroke's mean pressure, and the reach in px for the tip size. */
export function makeGravityWell(id: string, layerId: string, points: ReadonlyArray<{ x: number; y: number; pressure?: number }>, g: GravitySettings, tipSize: number): GravityWell {
  let sum = 0;
  for (const p of points) sum += p.pressure ?? 1;
  const pressure = points.length ? sum / points.length : 1;
  return {
    id,
    layerId,
    points: wellPath(points),
    mass: round4(clamp(g.mass * pressure, 0, 1)),
    reach: round2(clamp((g.reach * tipSize) / 2, 2, 2000)),
    sign: g.sign,
    override: g.override,
  };
}

/** The next free well id (`g` and one more than the highest number in use). */
export function nextWellId(wells: readonly GravityWell[]): string {
  let n = 0;
  for (const w of wells) n = Math.max(n, Number(w.id.slice(1)) || 0);
  return `g${n + 1}`;
}

/** The rectangle a well's pull can reach (its path's bounds grown by the reach), whole px. */
export function gravityWellBounds(w: GravityWell): { x: number; y: number; width: number; height: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of w.points) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  const x = Math.floor(x0 - w.reach);
  const y = Math.floor(y0 - w.reach);
  return { x, y, width: Math.ceil(x1 + w.reach) - x, height: Math.ceil(y1 + w.reach) - y };
}

/** A well as stroke results and tools describe it. */
export interface GravityWellInfo {
  id: string;
  layerId: string;
  mass: number;
  /** px */
  reach: number;
  sign: GravitySign;
  override: number;
  /** Where its pull reaches, px. */
  bounds: { x: number; y: number; width: number; height: number };
  /** Its path, px. */
  points: Array<{ x: number; y: number }>;
}

export function describeGravityWell(w: GravityWell): GravityWellInfo {
  return { id: w.id, layerId: w.layerId, mass: w.mass, reach: w.reach, sign: w.sign, override: w.override, bounds: gravityWellBounds(w), points: w.points.map((p) => ({ x: p.x, y: p.y })) };
}

/** A well as the wet engine feels it. */
export function wellPull(w: GravityWell): WetGravityPull {
  return { points: w.points, mass: w.sign === 'repel' ? 0 - w.mass : w.mass, reach: w.reach, override: w.override };
}

/** A well as saved (a copy). */
export function gravityWellToJSON(w: GravityWell): GravityWell {
  return { id: w.id, layerId: w.layerId, points: w.points.map((p) => ({ x: p.x, y: p.y })), mass: w.mass, reach: w.reach, sign: w.sign, override: w.override };
}

/** Wells read from JSON: the ones that are wells, at most `MAX_GRAVITY_WELLS`. */
export function gravityWellsFromJSON(raw: unknown): GravityWell[] {
  if (!Array.isArray(raw)) return [];
  const out: GravityWell[] = [];
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  for (const r of raw) {
    if (out.length >= MAX_GRAVITY_WELLS || !r || typeof r !== 'object') continue;
    const o = r as Record<string, unknown>;
    if (typeof o.id !== 'string' || typeof o.layerId !== 'string' || !Array.isArray(o.points)) continue;
    const points = (o.points as unknown[]).filter((p): p is { x: number; y: number } => !!p && typeof p === 'object' && finite((p as { x: unknown }).x) && finite((p as { y: unknown }).y)).map((p) => ({ x: p.x, y: p.y }));
    if (!points.length || !finite(o.mass) || !finite(o.reach) || !finite(o.override)) continue;
    out.push({ id: o.id, layerId: o.layerId, points: points.slice(0, MAX_WELL_POINTS), mass: clamp(o.mass, 0, 1), reach: clamp(o.reach, 2, 2000), sign: o.sign === 'repel' ? 'repel' : 'attract', override: clamp(o.override, 0, 1) });
  }
  return out;
}
