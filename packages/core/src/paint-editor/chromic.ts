/**
 * Photochromic and hydrochromic ink: paint that shifts toward a second colour under the UV light
 * (photochromic, like photochromic beads in sunlight) or where the paper is wet (hydrochromic, like
 * "magic water" paper), and back again when the light goes off or the paper dries.
 *
 * Both share one per-layer 4-channel surface in layer space, `doc.chroma[layerId]`:
 * `[R, G, B, code]` where RGB is the colour the ink turns and `code` says which trigger and at what
 * level (`chromaCode`): 0 no ink, 1..127 photochromic, 129..255 hydrochromic, the low 7 bits the
 * threshold. A twin of the stroke paints it (as thermochromic ink's twin paints `doc.thermo`), and at
 * render time `ChromaCache` blends each inked pixel from its paint colour toward the ink colour in a
 * smooth band around the threshold: of the UV light's strength (photochromic) or of the paper's
 * wetness under it (hydrochromic, `WetDriver.wetnessTile`).
 */

import { decodePng, parseDataUrl, pngDataUrl } from '../raster/png';
import { TILE, TiledSurface, finishTile, readRegion, surfaceFromSavedPixels, type RasterRect, type Tile, type TileKey } from '../raster/surface';
import { brushVortex, normalizePaintBrush, type PaintBrush } from './brushes';
import type { UvLightSettings } from './heat';

/** Which trigger a chromic ink answers. */
export type ChromaKind = 'photo' | 'hydro';

/** Half-width of the blend band around the threshold. */
export const CHROMA_BAND = 0.12;
/** The hydrochromic bit of a chroma code. */
const HYDRO = 128;

export function emptyChroma(): TiledSurface {
  return new TiledSurface(4, new Map(), 0);
}

const full4 = (t: Tile): Uint8ClampedArray => {
  if (t.data.length === TILE * TILE * 4) return t.data;
  const out = new Uint8ClampedArray(TILE * TILE * 4);
  const u = t.uniform ?? 0;
  const bytes = [(u >>> 24) & 255, (u >>> 16) & 255, (u >>> 8) & 255, u & 255];
  for (let i = 0; i < out.length; i += 4) out.set(bytes, i);
  return out;
};

/** The channel's code byte for an ink of `kind` with `threshold` (0.05..0.95). */
export function chromaCode(kind: ChromaKind, threshold: number): number {
  const level = 1 + Math.round(Math.max(0, Math.min(1, threshold)) * 126);
  return kind === 'hydro' ? HYDRO | level : level;
}

/** The trigger and threshold a code byte stands for (`null` for 0, no ink). */
export function decodeChroma(code: number): { kind: ChromaKind; threshold: number } | null {
  const level = code & 127;
  if (level === 0) return null;
  return { kind: code & HYDRO ? 'hydro' : 'photo', threshold: (level - 1) / 126 };
}

/** The ink a brush lays in the chroma channel, or `null` when it lays none. */
export function brushChroma(brush: PaintBrush): { kind: ChromaKind; color: string; threshold: number } | null {
  if (brush.photochromic?.uvColor) return { kind: 'photo', color: brush.photochromic.uvColor, threshold: brush.photochromic.threshold };
  if (brush.hydrochromic?.wetColor) return { kind: 'hydro', color: brush.hydrochromic.wetColor, threshold: brush.hydrochromic.threshold };
  return null;
}

/**
 * Twin brush that writes or moves the chroma channel (`doc.chroma[id]`): with a chromic ink it lays
 * coverage where the stroke lays paint; erasers, smudges, blenders and pick-up brushes act on the
 * ink already there; other paint covers it (erases it), as new paint hides the ink under it.
 */
export function chromaTwinBrush(brush: PaintBrush): PaintBrush {
  const active = brushChroma(brush) !== null;
  const { photochromic: _p, hydrochromic: _h, ...rest } = brush;
  const base: PaintBrush = {
    ...rest,
    light: { amount: 0, pressure: false },
    fluorescence: { amount: 0, invisible: false },
    thermochromic: { hotColor: null, threshold: 0.5 },
    paint: null,
    tip: { ...brush.tip, blend: 'normal' },
  };
  if (brush.engine === 'eraser' || brush.engine === 'smudge' || brush.engine === 'blender') return base;
  if (brush.engine === 'vortex') {
    const v = brushVortex(brush);
    return normalizePaintBrush({ ...base, vortex: { ...v, ink: active ? v.ink : 0 } }, base);
  }
  const move = brush.engine === 'impasto' ? (brush.impasto.tool === 'knife' ? 'smudge' : 'dab') : brush.engine;
  if (active) return normalizePaintBrush({ ...base, engine: move, behavior: { ...base.behavior, pickup: 0 } }, base);
  if (brush.engine === 'mixer' || brush.behavior.pickup > 0 || (brush.engine === 'impasto' && brush.impasto.tool === 'knife')) {
    return normalizePaintBrush({ ...base, engine: move }, base);
  }
  return normalizePaintBrush({ ...base, engine: 'eraser', tip: { ...base.tip, opacity: brush.tip.opacity } }, base);
}

/**
 * Encodes the ink into channel 3 after a twin stroke painted `rgb` with coverage in channel 3.
 * Existing ink blends its colour with the new ink by the twin's coverage; the code is the new ink's
 * where the coverage is at least half (codes are not levels: two inks never average into a third).
 */
export function finalizeChromaStroke(twinOut: TiledSurface, before: TiledSurface, rgb: readonly [number, number, number], code: number): TiledSurface {
  const out = new Map<TileKey, Tile>(before.tiles);
  const keys = new Set<TileKey>([...before.tiles.keys(), ...twinOut.tiles.keys()]);
  for (const key of keys) {
    const afterTile = twinOut.tiles.get(key);
    const beforeTile = before.tiles.get(key);
    if (afterTile === beforeTile) continue;
    // The twin paints on an empty channel: a tile it never reached is one this stroke left alone.
    if (!afterTile) continue;
    const a = full4(afterTile);
    const b = beforeTile ? full4(beforeTile) : null;
    const dst = new Uint8ClampedArray(TILE * TILE * 4);
    for (let i = 0; i < dst.length; i += 4) {
      const cov = a[i + 3] / 255;
      const prev = b ? b[i + 3] : 0;
      if (cov <= 0 && prev === 0) continue;
      if (prev === 0) {
        dst[i] = rgb[0];
        dst[i + 1] = rgb[1];
        dst[i + 2] = rgb[2];
        dst[i + 3] = code;
      } else if (cov <= 0) {
        dst.set(b!.subarray(i, i + 4), i);
      } else {
        dst[i] = Math.round(b![i] * (1 - cov) + rgb[0] * cov);
        dst[i + 1] = Math.round(b![i + 1] * (1 - cov) + rgb[1] * cov);
        dst[i + 2] = Math.round(b![i + 2] * (1 - cov) + rgb[2] * cov);
        dst[i + 3] = cov >= 0.5 ? code : prev;
      }
    }
    const ft = finishTile(dst, 4, 0);
    if (ft) out.set(key, ft);
    else out.delete(key);
  }
  return new TiledSurface(4, out, 0);
}

/**
 * Settles the channel after a twin stroke that laid no ink (an eraser, a smudge, a blender, or paint
 * covering the ink): the twin scaled or moved channel 3, but it is a code, not a level. A pixel that
 * had ink keeps its own code unless the stroke took away at least half of it (then it has none); a
 * pixel the stroke smudged ink into keeps what arrived only when it arrived at full strength.
 */
export function settleChromaStroke(twinOut: TiledSurface, before: TiledSurface): TiledSurface {
  const out = new Map<TileKey, Tile>(twinOut.tiles);
  for (const [key, afterTile] of twinOut.tiles) {
    const beforeTile = before.tiles.get(key);
    if (afterTile === beforeTile) continue;
    const a = full4(afterTile);
    const b = beforeTile ? full4(beforeTile) : null;
    const dst = new Uint8ClampedArray(a);
    for (let i = 0; i < dst.length; i += 4) {
      const prev = b ? b[i + 3] : 0;
      const now = a[i + 3];
      if (now === prev) continue;
      const keep = prev ? now * 2 >= prev : now >= 192 && decodeChroma(now) !== null;
      if (keep) dst[i + 3] = prev || now;
      else dst.fill(0, i, i + 4);
    }
    const ft = finishTile(dst, 4, 0);
    if (ft) out.set(key, ft);
    else out.delete(key);
  }
  return new TiledSurface(4, out, 0);
}

/**
 * The chroma channel of two merged layers, both in the merged layer's space: the upper layer's ink
 * where it has some, else the lower layer's where the upper paint (`upperPaint`) leaves it showing
 * (alpha under half); codes are copied, never blended.
 */
export function mergeChroma(below: TiledSurface | undefined, above: TiledSurface | undefined, upperPaint: TiledSurface | undefined): TiledSurface | null {
  if (!below?.tiles.size && !above?.tiles.size) return null;
  const keys = new Set<TileKey>([...(below?.tiles.keys() ?? []), ...(above?.tiles.keys() ?? [])]);
  const tiles = new Map<TileKey, Tile>();
  for (const key of keys) {
    const b = below?.tiles.get(key);
    const a = above?.tiles.get(key);
    const p = upperPaint?.tiles.get(key);
    if (!b) {
      tiles.set(key, a!);
      continue;
    }
    const bd = full4(b);
    const ad = a ? full4(a) : null;
    const pd = p ? full4(p) : null;
    const dst = new Uint8ClampedArray(TILE * TILE * 4);
    for (let i = 0; i < dst.length; i += 4) {
      if (ad && ad[i + 3]) dst.set(ad.subarray(i, i + 4), i);
      else if (bd[i + 3] && (!pd || pd[i + 3] < 128)) dst.set(bd.subarray(i, i + 4), i);
    }
    const ft = finishTile(dst, 4, 0);
    if (ft) tiles.set(key, ft);
  }
  return tiles.size ? new TiledSurface(4, tiles, 0) : null;
}

/** What the chromic inks answer at render time. */
export interface ChromaLight {
  /** The UV light reaching the canvas, 0..1 (the UV light's strength while it is on, else 0). */
  uv: number;
  /** How wet each pixel of a document tile is (`WetDriver.wetnessTile`), `null` where dry. */
  wetness: (tx: number, ty: number) => Float32Array | null;
  /** Changes whenever the wetness can have changed (the wet clock). */
  wetRevision: number;
}

/** The UV level photochromic ink sees for a UV light setting. */
export function chromaUv(uv: UvLightSettings): number {
  return uv.on ? Math.min(1, uv.strength) : 0;
}

const shift = (level: number, threshold: number): number => {
  const u = Math.min(1, Math.max(0, (level - (threshold - CHROMA_BAND)) / (2 * CHROMA_BAND)));
  return u * u * (3 - 2 * u);
};

/** Tile cache for chromic colour shifting on one layer. */
export class ChromaCache {
  private readonly tiles = new Map<TileKey, { inputs: unknown[]; tile: Tile }>();

  render(color: TiledSurface, chroma: TiledSurface | undefined, offset: { x: number; y: number }, light: ChromaLight): TiledSurface {
    if (!chroma?.tiles.size) return color;
    const out = new Map(color.tiles);
    const wetCache = new Map<number, Float32Array | null>();
    const wetAt = (dx: number, dy: number): number => {
      const tx = Math.floor(dx / TILE);
      const ty = Math.floor(dy / TILE);
      const k = (ty + 32768) * 65536 + (tx + 32768);
      let t = wetCache.get(k);
      if (t === undefined) wetCache.set(k, (t = light.wetness(tx, ty)));
      return t ? t[(dy - ty * TILE) * TILE + (dx - tx * TILE)] : 0;
    };
    for (const [key, cTile] of color.tiles) {
      const tTile = chroma.tiles.get(key);
      if (!tTile) continue;
      const inputs: unknown[] = [cTile, tTile, offset.x, offset.y, light.uv, light.wetRevision];
      const cached = this.tiles.get(key);
      if (cached && cached.inputs.every((v, i) => v === inputs[i])) {
        out.set(key, cached.tile);
        continue;
      }
      const tx = (key % 65536) - 32768;
      const ty = Math.floor(key / 65536) - 32768;
      const cd = full4(cTile);
      const td = full4(tTile);
      let dst: Uint8ClampedArray | null = null;
      for (let y = 0; y < TILE; y++) {
        for (let x = 0; x < TILE; x++) {
          const i = (y * TILE + x) * 4;
          const code = td[i + 3];
          if (code === 0) continue;
          const ink = decodeChroma(code)!;
          const level = ink.kind === 'photo' ? light.uv : wetAt(tx * TILE + x + offset.x, ty * TILE + y + offset.y);
          if (level <= 0) continue;
          const t = shift(level, ink.threshold);
          if (t <= 0) continue;
          dst ??= new Uint8ClampedArray(cd);
          // Water thins the paint over hydrochromic ink (the wet display shows a pale pigment nearly
          // transparent), so that ink shows up to sixteen times the paint's own opacity; photochromic
          // ink keeps the paint's, so neither spreads past the stroke's soft edge.
          const a = cd[i + 3];
          if (a === 0) continue;
          const k = t;
          dst[i] = Math.round(cd[i] * (1 - k) + td[i] * k);
          dst[i + 1] = Math.round(cd[i + 1] * (1 - k) + td[i + 1] * k);
          dst[i + 2] = Math.round(cd[i + 2] * (1 - k) + td[i + 2] * k);
          if (ink.kind === 'hydro') dst[i + 3] = Math.max(a, Math.round(Math.min(255, a * 16) * t));
        }
      }
      const tile: Tile = dst ? { data: dst, uniform: null } : cTile;
      this.tiles.set(key, { inputs, tile });
      out.set(key, tile);
    }
    for (const key of [...this.tiles.keys()]) if (!color.tiles.has(key) || !chroma.tiles.has(key)) this.tiles.delete(key);
    return new TiledSurface(4, out, color.defaultValue);
  }
}

export interface SavedLayerChroma {
  rect: RasterRect;
  /** 4-channel RGBA PNG data URL of the layer's chromic ink `[R, G, B, code]`. */
  chroma: string;
}

export function chromaToJSON(chroma: TiledSurface | undefined): SavedLayerChroma | null {
  const b = chroma?.bounds;
  if (!chroma || !b) return null;
  return { rect: { ...b }, chroma: pngDataUrl(b.width, b.height, readRegion(chroma, b), 4) };
}

export function chromaFromJSON(raw: unknown): TiledSurface {
  const r = raw as Partial<SavedLayerChroma>;
  if (!r || typeof r !== 'object' || !r.rect || typeof r.chroma !== 'string') throw new Error('not a saved chromic ink channel');
  const parsed = parseDataUrl(r.chroma);
  if (!parsed) throw new Error('the chromic ink channel is not a PNG data URL');
  const img = decodePng(parsed.bytes);
  return surfaceFromSavedPixels({ width: img.width, height: img.height, data: img.data }, 4, r.rect.x, r.rect.y);
}
