/**
 * Ground memory (#965): a surface that remembers paint taken off it and brings it back as ground
 * time passes. Whatever lowers a pixel layer's alpha (an eraser, a clear, a scrape, a smudge) leaves
 * what it took in the layer's memory, scaled by the surface's `show`; each step of ground time lays
 * a share of what is remembered back *under* the paint there now. `show` 1 heals an erasure
 * completely; less leaves a palimpsest, the old strokes showing through faintly. Paint laid over
 * the spot since covers what comes back, as new paint covers old.
 *
 * Memories are 4-channel straight-alpha surfaces in the layer's own pixel space, like the layer.
 * Everything here is 8-bit integer arithmetic on `Math.round`, so the Swift port matches exactly.
 */

import { decodePng, parseDataUrl, pngDataUrl } from '../raster/png';
import {
  TILE,
  TiledSurface,
  contentBounds,
  finishTile,
  readRegion,
  surfaceFromSavedPixels,
  type RasterRect as CropBox,
  type Tile,
  type TileKey,
} from '../raster/surface';

/** A surface's memory settings (`settings.memory`). */
export interface GroundMemorySettings {
  /** Ground hours for half of what is remembered to come back (0.05..1000, default 1). */
  halfLife: number;
  /** How much of the paint taken off is remembered (0.05..1, default 1): 1 heals, less leaves a palimpsest. */
  show: number;
  /** Whether ground time also passes while the painting is closed (default false). */
  whileClosed: boolean;
}

export const DEFAULT_GROUND_MEMORY: Readonly<GroundMemorySettings> = { halfLife: 1, show: 1, whileClosed: false };

/** The most ground time a reopened painting catches up in one step (a year of hours). */
export const MAX_GROUND_CATCH_UP_HOURS = 8760;

/** The most hours one `advance_ground_time` call runs. */
export const MAX_GROUND_ADVANCE_HOURS = 1000;

/**
 * Commits that move or rebuild a layer's pixels rather than take paint off it: a pixel they lower
 * is not remembered (a moved layer would otherwise remember where it was).
 */
export const GROUND_MEMORY_SKIP_LABELS: ReadonlySet<string> = new Set([
  'Transform layer',
  'Move layer',
  'Canvas size',
  'Extend canvas',
  'New canvas',
  'Rasterize stroke layer',
  'Convert to stroke layer',
  'Rasterize effect layer',
  'Flatten relief',
]);

/** Checks partial memory settings and fills the defaults; returns an error sentence when one is wrong. */
export function normalizeGroundMemory(input: Partial<GroundMemorySettings>): { memory: GroundMemorySettings } | { error: string } {
  const halfLife = input.halfLife ?? DEFAULT_GROUND_MEMORY.halfLife;
  const show = input.show ?? DEFAULT_GROUND_MEMORY.show;
  const whileClosed = input.whileClosed ?? DEFAULT_GROUND_MEMORY.whileClosed;
  if (!(typeof halfLife === 'number' && Number.isFinite(halfLife) && halfLife >= 0.05 && halfLife <= 1000)) {
    return { error: `memory: halfLife ${halfLife} is out of range; use 0.05..1000 ground hours.` };
  }
  if (!(typeof show === 'number' && Number.isFinite(show) && show >= 0.05 && show <= 1)) {
    return { error: `memory: show ${show} is out of range; use 0.05..1.` };
  }
  if (typeof whileClosed !== 'boolean') return { error: 'memory: whileClosed must be true or false.' };
  return { memory: { halfLife, show, whileClosed } };
}

/** The share of what is remembered that `groundHours` of ground time brings back (0..1). */
export function healShare(groundHours: number, halfLife: number): number {
  if (!(groundHours > 0)) return 0;
  return 1 - Math.pow(2, -groundHours / halfLife);
}

/**
 * `memory` with what `after` took off `before` added: for each pixel whose alpha fell, the lost
 * alpha times `show` in the colour it had, mixed by alpha with anything already remembered there.
 * Returns `memory` itself when nothing was lost.
 */
export function rememberLoss(memory: TiledSurface | undefined, before: TiledSurface, after: TiledSurface, show: number): TiledSurface | undefined {
  let tiles: Map<TileKey, Tile> | null = null;
  for (const [key, bt] of before.tiles) {
    const at = after.tiles.get(key);
    if (at === bt) continue;
    const b = bt.data;
    const a = at?.data;
    let md: Uint8ClampedArray | null = null;
    for (let i = 0; i < b.length; i += 4) {
      const oa = b[i + 3];
      const na = a ? a[i + 3] : 0;
      if (na >= oa) continue;
      const lost = Math.round((oa - na) * show);
      if (lost <= 0) continue;
      if (!md) {
        const mt = (tiles ?? memory?.tiles)?.get(key);
        md = mt ? new Uint8ClampedArray(mt.data) : new Uint8ClampedArray(TILE * TILE * 4);
      }
      const ma = md[i + 3];
      if (ma === 0) {
        md[i] = b[i];
        md[i + 1] = b[i + 1];
        md[i + 2] = b[i + 2];
      } else {
        const sum = ma + lost;
        md[i] = Math.round((md[i] * ma + b[i] * lost) / sum);
        md[i + 1] = Math.round((md[i + 1] * ma + b[i + 1] * lost) / sum);
        md[i + 2] = Math.round((md[i + 2] * ma + b[i + 2] * lost) / sum);
      }
      md[i + 3] = Math.min(255, ma + lost);
    }
    if (!md) continue;
    tiles ??= new Map(memory?.tiles ?? []);
    const t = finishTile(md, 4, 0);
    if (t) tiles.set(key, t);
    else tiles.delete(key);
  }
  return tiles ? new TiledSurface(4, tiles, 0) : memory;
}

/** What one heal step did to a layer. */
export interface HealResult {
  surface: TiledSurface;
  /** What is still remembered, or `undefined` when all of it came back. */
  memory: TiledSurface | undefined;
  /** Pixels whose paint changed. */
  restored: number;
}

/**
 * Lays `share` of what `memory` holds back under `surface`'s paint: each remembered pixel gives
 * `round(alpha × share)` of its alpha, composited beneath the paint there (an opaque pixel shows
 * none of it), and keeps the rest for later steps.
 */
export function healLayer(surface: TiledSurface, memory: TiledSurface, share: number): HealResult {
  if (!(share > 0)) return { surface, memory, restored: 0 };
  const layerTiles = new Map(surface.tiles);
  const memoryTiles = new Map(memory.tiles);
  let restored = 0;
  let changed = false;
  for (const [key, mt] of memory.tiles) {
    const m = mt.data;
    const lt = surface.tiles.get(key);
    let ld: Uint8ClampedArray | null = null;
    let nm: Uint8ClampedArray | null = null;
    for (let i = 0; i < m.length; i += 4) {
      const ma = m[i + 3];
      if (ma === 0) continue;
      const d = Math.round(ma * share);
      if (d <= 0) continue;
      nm ??= new Uint8ClampedArray(m);
      ld ??= lt ? new Uint8ClampedArray(lt.data) : new Uint8ClampedArray(TILE * TILE * 4);
      const left = ma - d;
      nm[i + 3] = left;
      if (left === 0) {
        nm[i] = 0;
        nm[i + 1] = 0;
        nm[i + 2] = 0;
      }
      const ca = ld[i + 3];
      if (ca === 255) continue;
      // The remembered paint fills the gap the pixel's own paint leaves, beneath it.
      const w = Math.min(d, 255 - ca);
      const a = ca + w;
      const r = Math.round((ld[i] * ca + m[i] * w) / a);
      const g = Math.round((ld[i + 1] * ca + m[i + 1] * w) / a);
      const b = Math.round((ld[i + 2] * ca + m[i + 2] * w) / a);
      if (r !== ld[i] || g !== ld[i + 1] || b !== ld[i + 2] || a !== ca) {
        ld[i] = r;
        ld[i + 1] = g;
        ld[i + 2] = b;
        ld[i + 3] = a;
        restored++;
      }
    }
    if (nm) {
      changed = true;
      const t = finishTile(nm, 4, 0);
      if (t) memoryTiles.set(key, t);
      else memoryTiles.delete(key);
    }
    if (ld) {
      const t = finishTile(ld, 4, 0);
      if (t) layerTiles.set(key, t);
      else layerTiles.delete(key);
    }
  }
  if (!changed) return { surface, memory, restored: 0 };
  return {
    surface: restored ? new TiledSurface(4, layerTiles, 0) : surface,
    memory: memoryTiles.size ? new TiledSurface(4, memoryTiles, 0) : undefined,
    restored,
  };
}

/** How much a layer remembers: pixels holding remembered paint and their bounds (layer pixels). */
export function groundMemoryInfo(memory: TiledSurface | undefined): { pixels: number; bounds: CropBox | null } {
  if (!memory) return { pixels: 0, bounds: null };
  let pixels = 0;
  for (const t of memory.tiles.values()) {
    const d = t.data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) pixels++;
  }
  return { pixels, bounds: pixels ? contentBounds(memory) : null };
}

/** Saved form of a layer's memory: the remembered pixels' rect and a PNG of them. */
export interface SavedGroundMemory {
  rect: CropBox;
  pixels: string;
}

export function groundMemoryToJSON(memory: TiledSurface): SavedGroundMemory | null {
  const b = contentBounds(memory);
  if (!b) return null;
  return { rect: { ...b }, pixels: pngDataUrl(b.width, b.height, readRegion(memory, b), 4) };
}

/** Saved form → memory; throws a sentence when it cannot be read. */
export function groundMemoryFromJSON(raw: unknown): TiledSurface {
  const r = raw as Partial<SavedGroundMemory>;
  if (!r || typeof r !== 'object' || !r.rect || typeof r.pixels !== 'string') throw new Error('not a saved ground memory');
  const parsed = parseDataUrl(r.pixels);
  if (!parsed) throw new Error('the memory is not a PNG data URL');
  const img = decodePng(parsed.bytes);
  return surfaceFromSavedPixels({ width: img.width, height: img.height, data: img.data }, 4, r.rect.x, r.rect.y);
}
