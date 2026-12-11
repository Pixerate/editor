/**
 * Encaustic wax (#1082): thick paint that melts where the canvas is hot, flows and blends while
 * molten, and sets again as it cools.
 *
 * A stroke with `encaustic` lays impasto relief as usual and records, in `ThickChannels.wax`
 * (4 channels, layer space: R amount, G melt point, B flow, A blend; each 0..255), which pixels are
 * wax and how that wax behaves. It shares puff paint's buffer (`PuffBuffer`), so it is laid,
 * erased, saved, moved and warped like puff's channel.
 *
 * `meltWax` runs beside `bakePuff` on every heat step (`paint_heat`, `advance_heat`). Where the
 * heat field is past a pixel's melt point the wax is molten, by `f` 0..1 over `WAX_RAMP`; molten
 * neighbours exchange height (the relief slumps and levels) and colour (neighbouring colours blend),
 * in symmetric fluxes so the wax keeps its volume and its paint. Remelted wax ends glossier. Unlike
 * puff, nothing is spent: wax that cools below its melt point sets as it is, and melts again the
 * next time it is heated. Wax flows only into wax, never onto bare paper or other paint.
 */

import { readRegion, writeRegion, TILE, type RasterRect, type TiledSurface } from '../raster/surface';
import type { EncausticSettings } from './brush-model';
import { sampleHeatAt, type HeatField } from './heat';
import { emptyPuff, puffThresholdByte, puffThresholdOf } from './puff';
import type { ThickChannels } from './thick';

/** Temperature above the melt point at which wax is fully molten (0..1). */
export const WAX_RAMP = 0.15;
/** Gloss (0..255) fused wax tends to. */
export const WAX_FUSED_GLOSS = 190;
/** Share of the way to `WAX_FUSED_GLOSS` a fully molten pixel moves per heat step. */
const WAX_GLOSS_RATE = 0.3;
/** Most relaxation passes one heat step runs. */
export const MAX_WAX_PASSES = 32;
/** Each molten neighbour pair exchanges this share of its difference per pass, at full flow or blend (0.25 is the most an explicit four-neighbour step can take and stay stable). */
const WAX_FLUX = 0.24;

/** An empty wax channel. */
export function emptyWax(): TiledSurface {
  return emptyPuff();
}

/** The bytes (G melt, B flow, A blend) a wax stroke records per pixel. */
export function waxBytes(e: EncausticSettings): [number, number, number] {
  return [puffThresholdByte(e.melt), Math.round(e.flow * 255), Math.round(e.blend * 255)];
}

/** The melt temperature (0..1) a wax melt byte stands for. */
export function waxMeltOf(byte: number): number {
  return puffThresholdOf(byte);
}

/** What heating a layer's wax did. */
export interface WaxMelt {
  /** The layer's colour with molten colours blended. */
  color: TiledSurface;
  /** The thick channels with molten relief levelled and fused wax glossier. */
  thick: ThickChannels;
  /** Document-space bounds of the pixels that melted. */
  bounds: RasterRect;
  /** How many pixels melted (any amount). */
  pixels: number;
}

/**
 * Melts the wax where `field` is past each pixel's melt point and lets it flow for `passes`
 * relaxation passes (1..`MAX_WAX_PASSES`). Returns null when nothing melted. `offset` is the
 * layer's offset (layer pixel + offset = document pixel).
 */
export function meltWax(color: TiledSurface, ch: ThickChannels, offset: { x: number; y: number }, field: HeatField, passes = 1): WaxMelt | null {
  const wax = ch.wax;
  if (!wax || wax.tiles.size === 0 || field.max <= 0) return null;
  const n = Math.max(1, Math.min(MAX_WAX_PASSES, Math.round(passes)));
  // The molten pixels' bounds, in layer space.
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [key, tile] of wax.tiles) {
    const tx = (key % 65536) - 32768;
    const ty = Math.floor(key / 65536) - 32768;
    if (tile.uniform === 0) continue;
    const d = readRegion(wax, { x: tx * TILE, y: ty * TILE, width: TILE, height: TILE });
    for (let yy = 0; yy < TILE; yy++) {
      for (let xx = 0; xx < TILE; xx++) {
        const i = (yy * TILE + xx) * 4;
        if (d[i] === 0) continue;
        const lx = tx * TILE + xx;
        const ly = ty * TILE + yy;
        if (sampleHeatAt(field, lx + offset.x + 0.5, ly + offset.y + 0.5) <= waxMeltOf(d[i + 1])) continue;
        if (lx < x0) x0 = lx;
        if (ly < y0) y0 = ly;
        if (lx > x1) x1 = lx;
        if (ly > y1) y1 = ly;
      }
    }
  }
  if (x0 > x1) return null;
  const rect = { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
  const w = rect.width;
  const h = rect.height;
  const W = readRegion(wax, rect);
  const Hb = readRegion(ch.height, rect);
  const M = readRegion(ch.material, rect);
  const Cb = readRegion(color, rect);
  const size = w * h;
  // Molten share, and the flow and blend it brings, per pixel.
  const f = new Float64Array(size);
  const flow = new Float64Array(size);
  const blend = new Float64Array(size);
  let pixels = 0;
  for (let p = 0; p < size; p++) {
    const i = p * 4;
    if (W[i] === 0) continue;
    const temp = sampleHeatAt(field, rect.x + (p % w) + offset.x + 0.5, rect.y + Math.floor(p / w) + offset.y + 0.5);
    const m = Math.max(0, Math.min(1, (temp - waxMeltOf(W[i + 1])) / WAX_RAMP));
    if (m <= 0) continue;
    f[p] = m * (W[i] / 255);
    flow[p] = f[p] * (W[i + 2] / 255);
    blend[p] = f[p] * (W[i + 3] / 255);
    pixels++;
  }
  // Height and premultiplied colour, relaxed in symmetric fluxes between molten neighbours.
  const H = new Float64Array(size);
  const P = new Float64Array(size * 4);
  for (let p = 0; p < size; p++) {
    H[p] = Hb[p];
    const a = Cb[p * 4 + 3];
    P[p * 4 + 3] = a;
    for (let j = 0; j < 3; j++) P[p * 4 + j] = (Cb[p * 4 + j] * a) / 255;
  }
  const dH = new Float64Array(size);
  const dP = new Float64Array(size * 4);
  for (let pass = 0; pass < n; pass++) {
    dH.fill(0);
    dP.fill(0);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (f[p] <= 0) continue;
        // Right and down neighbours: each molten pair once.
        for (let k = 0; k < 2; k++) {
          const q = k === 0 ? (x + 1 < w ? p + 1 : -1) : y + 1 < h ? p + w : -1;
          if (q < 0 || f[q] <= 0) continue;
          const kh = WAX_FLUX * Math.min(flow[p], flow[q]);
          if (kh > 0) {
            const t = kh * (H[q] - H[p]);
            dH[p] += t;
            dH[q] -= t;
          }
          const kc = WAX_FLUX * Math.min(blend[p], blend[q]);
          if (kc > 0) {
            for (let j = 0; j < 4; j++) {
              const t = kc * (P[q * 4 + j] - P[p * 4 + j]);
              dP[p * 4 + j] += t;
              dP[q * 4 + j] -= t;
            }
          }
        }
      }
    }
    for (let p = 0; p < size; p++) {
      H[p] += dH[p];
      for (let j = 0; j < 4; j++) P[p * 4 + j] += dP[p * 4 + j];
    }
  }
  const Ho = new Uint8ClampedArray(Hb);
  const Mo = new Uint8ClampedArray(M);
  const Co = new Uint8ClampedArray(Cb);
  for (let p = 0; p < size; p++) {
    if (f[p] <= 0) continue;
    Ho[p] = Math.round(H[p]);
    const a = P[p * 4 + 3];
    const ar = Math.round(a);
    Co[p * 4 + 3] = ar;
    for (let j = 0; j < 3; j++) Co[p * 4 + j] = ar > 0 ? Math.round((P[p * 4 + j] * 255) / a) : 0;
    // Fused wax ends glossier; wax with no material yet starts at the satin default.
    const i = p * 4;
    const gloss = Mo[i + 3] === 0 ? 77 : Mo[i];
    Mo[i] = Math.round(gloss + (WAX_FUSED_GLOSS - gloss) * WAX_GLOSS_RATE * f[p]);
    if (Mo[i + 3] === 0) Mo[i + 3] = 255;
  }
  return {
    color: writeRegion(color, rect, Co),
    thick: { ...ch, height: writeRegion(ch.height, rect, Ho), material: writeRegion(ch.material, rect, Mo) },
    bounds: { x: rect.x + offset.x, y: rect.y + offset.y, width: w, height: h },
    pixels,
  };
}
