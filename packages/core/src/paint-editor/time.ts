/**
 * Time paint (#829): a local undo. An eraser with a `time` facet, instead of taking paint away,
 * brings the layer back to how it looked `depth` undo steps ago wherever it passes; everything
 * outside the stroke stays as it is now. A firm stroke (with `pressure`) goes further back than a
 * light one.
 *
 * The earlier state comes from the editor's undo history, so it works on any pixels the layer has
 * had (strokes, imports, filters) but only as far back as the history reaches; a document just
 * opened has none, and the stroke then changes nothing (the result reports the depth reached). The
 * stroke is an undo step of its own, so a second time stroke counts the first among the steps it
 * goes back through. Where it reaches is the eraser's own coverage: the same stroke erased from an
 * opaque copy of the layer gives how much of the earlier pixels to blend in, so soft edges, grain
 * and pressure work as they do for the eraser. Only the colour pixels travel back: light, relief
 * and other layer channels are treated as the eraser treats them. Wet paint and stroke layers are
 * refused.
 *
 * This module is pure pixels; it imports nothing from the stroke or brush modules (it is read by
 * the brush model).
 */

import { readRegion, writeRegion, type RasterRect, type TiledSurface } from '../raster/surface';

/** The most undo steps a time stroke reaches back. */
export const MAX_TIME_DEPTH = 50;

/** A time eraser's settings (engine form, every field present). */
export interface TimeSettings {
  /** How many undo steps back it brings the layer, 1..50. */
  depth: number;
  /** Whether pressure scales the depth (a light touch goes back less). */
  pressure: boolean;
}

export const DEFAULT_TIME: Readonly<TimeSettings> = { depth: 5, pressure: true };

/** Time settings with every field in range (`fallback` fills the missing ones). */
export function normalizeTime(input: unknown, fallback: TimeSettings = DEFAULT_TIME): TimeSettings {
  const t = (input && typeof input === 'object' ? input : {}) as Partial<TimeSettings>;
  const depth = typeof t.depth === 'number' && Number.isFinite(t.depth) ? t.depth : fallback.depth;
  return {
    depth: Math.round(Math.min(MAX_TIME_DEPTH, Math.max(1, depth))),
    pressure: typeof t.pressure === 'boolean' ? t.pressure : fallback.pressure,
  };
}

/**
 * How many undo steps a stroke asks to go back: `depth`, or with `pressure` `depth` scaled by the
 * stroke's mean pressure (a point without pressure counts as 1), at least 1.
 */
export function timeDepth(t: TimeSettings, points: readonly { pressure?: number }[]): number {
  if (!t.pressure || !points.length) return t.depth;
  let sum = 0;
  for (const p of points) sum += typeof p.pressure === 'number' ? p.pressure : 1;
  return Math.max(1, Math.round((t.depth * sum) / points.length));
}

/** What a time stroke reached, as its result reports it. */
export interface TimeReach {
  /** The undo steps the stroke asked to go back. */
  depth: number;
  /** The undo steps it went back (fewer when the history is shorter). */
  reached: number;
  /** The label of the oldest step it went back through (null when it reached none). */
  before: string | null;
}

/**
 * `current` with the earlier pixels blended in through the eraser's coverage, within `rect`
 * (document px): `mask` is an opaque copy of the layer the same stroke erased, so a pixel the
 * eraser took fully away shows `earlier` fully. Blends in premultiplied colour, so transparent
 * pixels bring no dark fringes. `current` and `mask` sit at `offset`, `earlier` at `earlierOffset`
 * (`null` when the layer did not exist then: it was empty).
 */
export function timeComposite(current: TiledSurface, offset: { x: number; y: number }, mask: TiledSurface, earlier: TiledSurface | null, earlierOffset: { x: number; y: number }, rect: RasterRect): TiledSurface {
  if (rect.width <= 0 || rect.height <= 0) return current;
  const local = { x: rect.x - offset.x, y: rect.y - offset.y, width: rect.width, height: rect.height };
  const cur = readRegion(current, local);
  const m = readRegion(mask, local);
  const old = earlier ? readRegion(earlier, { x: rect.x - earlierOffset.x, y: rect.y - earlierOffset.y, width: rect.width, height: rect.height }) : new Uint8ClampedArray(cur.length);
  const out = new Uint8ClampedArray(cur);
  let changed = false;
  for (let k = 0; k < cur.length; k += 4) {
    const cover = 255 - m[k + 3];
    if (cover <= 0) continue;
    const t = cover / 255;
    const ca = cur[k + 3];
    const oa = old[k + 3];
    const a = ca + (oa - ca) * t;
    if (a <= 0) {
      out[k] = 0;
      out[k + 1] = 0;
      out[k + 2] = 0;
      out[k + 3] = 0;
    } else {
      for (let c = 0; c < 3; c++) {
        const pc = cur[k + c] * ca;
        const po = old[k + c] * oa;
        out[k + c] = (pc + (po - pc) * t) / a;
      }
      out[k + 3] = a;
    }
    if (out[k] !== cur[k] || out[k + 1] !== cur[k + 1] || out[k + 2] !== cur[k + 2] || out[k + 3] !== cur[k + 3]) changed = true;
  }
  return changed ? writeRegion(current, local, out) : current;
}
