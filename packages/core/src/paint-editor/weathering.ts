/**
 * Weathering paint (#861, surface-aware deposit): paint that goes where the surface under it lets
 * it, as model weathering washes, dry-brushing and rust do. A brush with the `weathering` facet
 * weighs what each pixel it touches is: `recess` (lower than the paint around it), `ridge` (higher)
 * and `metal` (metallic paint), read from the layer's thick-paint channels before the stroke. Each
 * pixel keeps `Π (1 − w + w · share)` of what the stroke changed there, so a weight of 1 lays the
 * paint only where that share is, and 0 ignores it.
 *
 * Relief is the pixel's height minus the mean height in a (2·WEATHERING_RADIUS + 1)² box around it,
 * from integer sums, over WEATHERING_RELIEF height units for a full share. Everything is integers
 * and doubles with + − × ÷, so the Swift port matches exactly.
 */

import { readRegion, tileCoord, TILE, type TiledSurface } from '../raster/surface';
import { changedTileKeys, scaleStrokeChange } from './surface-deposit';
import type { ThickChannels } from './thick';

export interface WeatheringSettings {
  /** How much the paint keeps to recesses (lower than the paint around them), 0..1 (default 1). */
  recess: number;
  /** How much it keeps to ridges and raised edges, 0..1 (default 0). */
  ridge: number;
  /** How much it keeps to metallic paint, 0..1 (default 0). */
  metal: number;
}

export const DEFAULT_WEATHERING: Readonly<WeatheringSettings> = { recess: 1, ridge: 0, metal: 0 };

/** The box radius of the local mean height, px. */
export const WEATHERING_RADIUS = 4;
/** Height units (0..255) above or below the local mean for a full ridge or recess share. */
export const WEATHERING_RELIEF = 24;

const round4 = (v: number) => Math.round(v * 10000) / 10000 || 0;
const unit = (v: unknown, fallback: number) => round4(Math.min(1, Math.max(0, typeof v === 'number' && Number.isFinite(v) ? v : fallback)));

/** Weathering settings with defaults filled in and values clamped to 0..1. */
export function normalizeWeathering(input: unknown, fallback: WeatheringSettings = DEFAULT_WEATHERING): WeatheringSettings {
  const i = (input && typeof input === 'object' ? input : {}) as Partial<WeatheringSettings>;
  return { recess: unit(i.recess, fallback.recess), ridge: unit(i.ridge, fallback.ridge), metal: unit(i.metal, fallback.metal) };
}

/** What a weathering stroke kept: the share of its paint the surface took (0..1). */
export interface WeatheringReport {
  kept: number;
}

/**
 * `after` (a stroke laid on `before`) with each changed pixel scaled by what the surface under it
 * takes (`thick`, the layer's channels before the stroke, layer px; none reads as flat and
 * non-metallic). Returns the surface and the share kept.
 */
export function applyWeathering(w: WeatheringSettings, before: TiledSurface, after: TiledSurface, thick: ThickChannels | undefined): { surface: TiledSurface; report: WeatheringReport } {
  if (before === after) return { surface: after, report: { kept: 1 } };
  const keys = changedTileKeys(before, after);
  if (!keys.length) return { surface: after, report: { kept: 1 } };
  // The changed area, padded for the mean box.
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const k of keys) {
    const { tx, ty } = tileCoord(k);
    x0 = Math.min(x0, tx * TILE);
    y0 = Math.min(y0, ty * TILE);
    x1 = Math.max(x1, tx * TILE + TILE);
    y1 = Math.max(y1, ty * TILE + TILE);
  }
  const r = WEATHERING_RADIUS;
  const rect = { x: x0 - r, y: y0 - r, width: x1 - x0 + 2 * r, height: y1 - y0 + 2 * r };
  const usesRelief = w.recess > 0 || w.ridge > 0;
  const heights = usesRelief && thick ? readRegion(thick.height, rect) : null;
  const material = w.metal > 0 && thick ? readRegion(thick.material, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }) : null;
  // Summed-area table of heights (integers), one row and column of zeros first.
  let sat: Float64Array | null = null;
  const sw = rect.width + 1;
  if (heights) {
    sat = new Float64Array(sw * (rect.height + 1));
    for (let y = 0; y < rect.height; y++) {
      let row = 0;
      for (let x = 0; x < rect.width; x++) {
        row += heights[y * rect.width + x];
        sat[(y + 1) * sw + x + 1] = sat[y * sw + x + 1] + row;
      }
    }
  }
  const area = (2 * r + 1) * (2 * r + 1);
  const keepAt = (x: number, y: number): number => {
    let keep = 1;
    if (usesRelief) {
      let rel = 0;
      if (heights && sat) {
        const cx = x - rect.x;
        const cy = y - rect.y;
        const sum = sat[(cy + r + 1) * sw + cx + r + 1] - sat[(cy - r) * sw + cx + r + 1] - sat[(cy + r + 1) * sw + cx - r] + sat[(cy - r) * sw + cx - r];
        const h = heights[cy * rect.width + cx];
        rel = Math.min(1, Math.max(-1, (h - sum / area) / WEATHERING_RELIEF));
      }
      keep *= 1 - w.recess + w.recess * Math.max(0, -rel);
      keep *= 1 - w.ridge + w.ridge * Math.max(0, rel);
    }
    if (w.metal > 0) {
      let m = 0;
      if (material) {
        const i = ((y - y0) * (x1 - x0) + (x - x0)) * 4;
        m = material[i + 3] > 0 ? material[i + 1] / 255 : 0;
      }
      keep *= 1 - w.metal + w.metal * m;
    }
    return keep;
  };
  const res = scaleStrokeChange(before, after, (x, y) => keepAt(x, y));
  return { surface: res.surface, report: { kept: res.load > 0 ? Math.round((res.kept / res.load) * 1000) / 1000 : 1 } };
}
