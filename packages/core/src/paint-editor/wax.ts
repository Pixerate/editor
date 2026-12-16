/**
 * Encaustic wax (#1082): thick paint that melts where the canvas is hot, flows and blends while
 * molten, runs out of its stroke, and sets again as it cools.
 *
 * A stroke with `encaustic` lays impasto relief as usual and records, in `ThickChannels.wax`
 * (4 channels, layer space: R amount, G melt point, B flow, A blend; each 0..255), which pixels are
 * wax and how that wax behaves. It shares puff paint's buffer (`PuffBuffer`), so it is laid,
 * erased, saved, moved and warped like puff's channel.
 *
 * `meltWax` runs beside `bakePuff` on every heat step (`paint_heat`, `advance_heat`). Where the
 * heat field is past a pixel's melt point the wax is molten, by `f` 0..1 over `WAX_RAMP`; molten
 * neighbours exchange height (the relief slumps and levels) and colour (neighbouring colours blend),
 * in symmetric fluxes so the wax keeps its volume and its paint. Molten wax also runs out onto
 * neighbouring pixels that have no wax (bare paper or ordinary paint), downhill on its own relief
 * and on a tilted canvas: it carries its colour, height and settings there, so those pixels become
 * wax that melts, sets and reheats like any other. The volume it carries leaves the pixel it came
 * from, so the wax thins as it spreads, and it stops once it is down to `waxRunFloor` of its flow:
 * runny wax spreads thin and far, stiff wax hardly leaves its stroke. Remelted wax ends glossier.
 * Unlike puff, nothing is spent: wax that cools below its melt point sets as it is, and melts again
 * the next time it is heated.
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
/** Thinnest wax (height levels) the runniest wax (flow 1) runs out to; stiffer wax stops thicker (`waxRunFloor`). */
export const WAX_RUN_FLOOR_MIN = 3;
/** How much thicker than `WAX_RUN_FLOOR_MIN` the stiffest wax (flow 0) stops, in height levels. */
export const WAX_RUN_FLOOR_SPAN = 120;
/** On a canvas tilted upright, the share of its thickness fully runny molten wax moves one pixel downhill per pass, before `WAX_FLUX` (so it runs up to 0.24 px a pass). */
export const WAX_TILT_PULL = 1;
/** Wax at least this thick (height levels) hides what it ran onto; thinner wax is a translucent glaze. */
export const WAX_COVER_HEIGHT = 24;

/**
 * The thinnest wax (height levels) molten wax with this flow byte runs out to: it runs onto
 * neighbouring pixels with no wax only while it is thicker than this, so it stops instead of
 * creeping forever. Runny wax (flow near 1) thins to `WAX_RUN_FLOOR_MIN`; stiff wax stops thick.
 */
export function waxRunFloor(flowByte: number): number {
  const s = 1 - flowByte / 255;
  return WAX_RUN_FLOOR_MIN + WAX_RUN_FLOOR_SPAN * s * s;
}

/** The downhill pull of a tilted canvas on molten wax: a vector of length sin(angle), pointing downhill (as `tiltAccel`). */
export function waxTilt(tilt: { angle: number; direction: number } | null | undefined): { x: number; y: number } | null {
  if (!tilt || !(tilt.angle > 0)) return null;
  const g = Math.sin((tilt.angle * Math.PI) / 180);
  const dir = (tilt.direction * Math.PI) / 180;
  return { x: -g * Math.sin(dir), y: g * Math.cos(dir) };
}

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
  /** The layer's colour with molten colours blended and the wax that ran out laid on. */
  color: TiledSurface;
  /** The thick channels with molten relief levelled, fused wax glossier and the wax that ran out recorded. */
  thick: ThickChannels;
  /** Document-space bounds of the pixels that melted or that the wax ran onto. */
  bounds: RasterRect;
  /** How many pixels melted (any amount). */
  pixels: number;
  /** How many pixels with no wax the molten wax ran onto. */
  ran: number;
}

/** How a heat step moves molten wax besides the heat itself. */
export interface WaxMeltOptions {
  /** Downhill pull of a tilted canvas (`waxTilt`), when it is tilted. */
  tilt?: { x: number; y: number } | null;
  /** The layer keeps its transparency (a transparency lock): wax runs only onto paint, never onto bare paper. */
  keepAlpha?: boolean;
}

/** Right, down, left, up. */
const DX = [1, 0, -1, 0];
const DY = [0, 1, 0, -1];

/**
 * Melts the wax where `field` is past each pixel's melt point and lets it flow for `passes`
 * relaxation passes (1..`MAX_WAX_PASSES`): molten wax levels and blends with molten neighbours and
 * runs out onto neighbouring pixels with no wax, at most one pixel per pass, within the document
 * (`field`'s size). Returns null when nothing melted. `offset` is the layer's offset (layer pixel +
 * offset = document pixel).
 */
export function meltWax(color: TiledSurface, ch: ThickChannels, offset: { x: number; y: number }, field: HeatField, passes = 1, options: WaxMeltOptions = {}): WaxMelt | null {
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
  // Room for the wax to run out, one pixel per pass, but not off the document (in layer space).
  const dx0 = -offset.x;
  const dy0 = -offset.y;
  const dx1 = field.width - offset.x - 1;
  const dy1 = field.height - offset.y - 1;
  const rx0 = Math.max(x0 - n, Math.min(x0, dx0));
  const ry0 = Math.max(y0 - n, Math.min(y0, dy0));
  const rx1 = Math.min(x1 + n, Math.max(x1, dx1));
  const ry1 = Math.min(y1 + n, Math.max(y1, dy1));
  const rect = { x: rx0, y: ry0, width: rx1 - rx0 + 1, height: ry1 - ry0 + 1 };
  const w = rect.width;
  const h = rect.height;
  const W = readRegion(wax, rect);
  const Hb = readRegion(ch.height, rect);
  const M = readRegion(ch.material, rect);
  const Cb = readRegion(color, rect);
  const size = w * h;
  const temperature = (p: number) => sampleHeatAt(field, rect.x + (p % w) + offset.x + 0.5, rect.y + Math.floor(p / w) + offset.y + 0.5);
  // Per pixel: whether it is wax, its molten share and the flow and blend it brings, and its settings bytes (melt, flow, blend).
  const isWax = new Uint8Array(size);
  const f = new Float64Array(size);
  const flow = new Float64Array(size);
  const blend = new Float64Array(size);
  const S = new Float64Array(size * 3);
  let pixels = 0;
  for (let p = 0; p < size; p++) {
    const i = p * 4;
    if (W[i] === 0) continue;
    isWax[p] = 1;
    S[p * 3] = W[i + 1];
    S[p * 3 + 1] = W[i + 2];
    S[p * 3 + 2] = W[i + 3];
    const m = Math.max(0, Math.min(1, (temperature(p) - waxMeltOf(W[i + 1])) / WAX_RAMP));
    if (m <= 0) continue;
    f[p] = m * (W[i] / 255);
    flow[p] = f[p] * (W[i + 2] / 255);
    blend[p] = f[p] * (W[i + 3] / 255);
    pixels++;
  }
  // Wax thickness over a base (the paint or paper a pixel had before wax ran onto it; 0 under the
  // wax that was laid), and premultiplied colour (for wax that ran out, the wax's own colour).
  const T = new Float64Array(size);
  const B = new Float64Array(size);
  const P = new Float64Array(size * 4);
  for (let p = 0; p < size; p++) {
    if (isWax[p]) T[p] = Hb[p];
    else B[p] = Hb[p];
    const a = Cb[p * 4 + 3];
    P[p * 4 + 3] = a;
    for (let j = 0; j < 3; j++) P[p * 4 + j] = (Cb[p * 4 + j] * a) / 255;
  }
  // Pixels the wax may run onto: inside the document, and with paint on them when transparency is kept.
  const open = new Uint8Array(size);
  for (let p = 0; p < size; p++) {
    if (isWax[p]) continue;
    const lx = rect.x + (p % w);
    const ly = rect.y + Math.floor(p / w);
    if (lx < dx0 || ly < dy0 || lx > dx1 || ly > dy1) continue;
    if (options.keepAlpha && Cb[p * 4 + 3] === 0) continue;
    open[p] = 1;
  }
  const ran = new Uint8Array(size);
  let ranCount = 0;
  const gx = options.tilt ? options.tilt.x * WAX_TILT_PULL : 0;
  const gy = options.tilt ? options.tilt.y * WAX_TILT_PULL : 0;
  const dT = new Float64Array(size);
  const dP = new Float64Array(size * 4);
  // What runs onto a pixel with no wax this pass: volume, and volume-weighted settings and colour.
  const gain = new Float64Array(size);
  const gainS = new Float64Array(size * 3);
  const gainP = new Float64Array(size * 4);
  for (let pass = 0; pass < n; pass++) {
    dT.fill(0);
    dP.fill(0);
    gain.fill(0);
    gainS.fill(0);
    gainP.fill(0);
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
            // Into p from q: the surface difference, plus the wax the tilt carries downhill (from q
            // into p when p is downhill of q, by q's thickness, and the other way by p's).
            const g = k === 0 ? gx : gy;
            let t = kh * (B[q] + T[q] - B[p] - T[p] - (g < 0 ? g * T[q] : g * T[p]));
            // No more than a pixel's share of its own wax leaves it in a pass, and no more than its
            // share of the room left under the highest relief (255) arrives, so none is lost.
            if (t > 0) t = Math.min(t, WAX_FLUX * T[q], WAX_FLUX * (255 - B[p] - T[p]));
            else t = Math.max(t, -WAX_FLUX * T[p], -WAX_FLUX * (255 - B[q] - T[q]));
            dT[p] += t;
            dT[q] -= t;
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
        // Running out onto the neighbours with no wax, while it is thicker than its floor.
        const spare = T[p] - waxRunFloor(S[p * 3 + 1]);
        if (spare <= 0 || flow[p] <= 0) continue;
        for (let k = 0; k < 4; k++) {
          const nx = x + DX[k];
          const ny = y + DY[k];
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const q = ny * w + nx;
          if (!open[q] || isWax[q]) continue;
          // Downhill on its own relief, plus what the tilt carries this way.
          const drive = Math.max(0, B[p] + T[p] - B[q] - T[q]) + Math.max(0, DX[k] * gx + DY[k] * gy) * T[p];
          if (drive <= 0) continue;
          const t = Math.min(WAX_FLUX * flow[p] * drive, WAX_FLUX * spare, WAX_FLUX * (255 - B[q]));
          if (t <= 0) continue;
          dT[p] -= t;
          dT[q] += t;
          gain[q] += t;
          for (let j = 0; j < 3; j++) gainS[q * 3 + j] += S[p * 3 + j] * t;
          for (let j = 0; j < 4; j++) gainP[q * 4 + j] += P[p * 4 + j] * t;
        }
      }
    }
    for (let p = 0; p < size; p++) {
      T[p] += dT[p];
      for (let j = 0; j < 4; j++) P[p * 4 + j] += dP[p * 4 + j];
    }
    // Pixels the wax ran onto are wax now: its settings and colour, molten if they are hot enough.
    for (let p = 0; p < size; p++) {
      const g = gain[p];
      if (g <= 0) continue;
      isWax[p] = 1;
      ran[p] = 1;
      ranCount++;
      for (let j = 0; j < 3; j++) S[p * 3 + j] = gainS[p * 3 + j] / g;
      for (let j = 0; j < 4; j++) P[p * 4 + j] = gainP[p * 4 + j] / g;
      const m = Math.max(0, Math.min(1, (temperature(p) - waxMeltOf(S[p * 3])) / WAX_RAMP));
      if (m <= 0) continue;
      f[p] = m;
      flow[p] = m * (S[p * 3 + 1] / 255);
      blend[p] = m * (S[p * 3 + 2] / 255);
    }
  }
  const Ho = new Uint8ClampedArray(Hb);
  const Mo = new Uint8ClampedArray(M);
  const Co = new Uint8ClampedArray(Cb);
  const Wo = ranCount > 0 ? new Uint8ClampedArray(W) : W;
  let bx0 = Infinity;
  let by0 = Infinity;
  let bx1 = -Infinity;
  let by1 = -Infinity;
  for (let p = 0; p < size; p++) {
    if (f[p] <= 0 && !ran[p]) continue;
    const x = p % w;
    const y = Math.floor(p / w);
    if (x < bx0) bx0 = x;
    if (y < by0) by0 = y;
    if (x > bx1) bx1 = x;
    if (y > by1) by1 = y;
    Ho[p] = Math.round(B[p] + T[p]);
    const i = p * 4;
    if (ran[p]) {
      // Thin wax is a translucent glaze over what it ran onto; thick wax hides it.
      const cover = Math.min(1, T[p] / WAX_COVER_HEIGHT);
      const keep = 1 - (cover * P[i + 3]) / 255;
      for (let j = 0; j < 4; j++) P[i + j] = P[i + j] * cover + (j === 3 ? Cb[i + 3] : (Cb[i + j] * Cb[i + 3]) / 255) * keep;
      Wo[i] = 255;
      for (let j = 0; j < 3; j++) Wo[i + 1 + j] = Math.round(S[p * 3 + j]);
    }
    const a = P[i + 3];
    const ar = Math.round(a);
    Co[i + 3] = ar;
    for (let j = 0; j < 3; j++) Co[i + j] = ar > 0 ? Math.round((P[i + j] * 255) / a) : 0;
    // Fused wax ends glossier; wax with no material yet starts at the satin default.
    const gloss = Mo[i + 3] === 0 ? 77 : Mo[i];
    Mo[i] = Math.round(gloss + (WAX_FUSED_GLOSS - gloss) * WAX_GLOSS_RATE * f[p]);
    if (Mo[i + 3] === 0) Mo[i + 3] = 255;
  }
  return {
    color: writeRegion(color, rect, Co),
    thick: {
      ...ch,
      height: writeRegion(ch.height, rect, Ho),
      material: writeRegion(ch.material, rect, Mo),
      ...(ranCount > 0 ? { wax: writeRegion(wax, rect, Wo) } : {}),
    },
    bounds: { x: rect.x + bx0 + offset.x, y: rect.y + by0 + offset.y, width: bx1 - bx0 + 1, height: by1 - by0 + 1 },
    pixels,
    ran: ranCount,
  };
}
