import { SRGB_TO_LINEAR } from '../paint/wet/film';
import { readPixel, type TiledSurface } from '../raster/surface';

/** Cached 1/4-resolution studio + canvas surroundings map for reflective liquid metal paint. */
export interface ReflectionEnv {
  readonly canvasW: number;
  readonly canvasH: number;
  readonly ew: number;
  readonly eh: number;
  /** Maximum reflection lookup offset in canvas pixels along mirror ray. */
  readonly reach: number;
  /** Sharp (barely softened) linear RGB samples `[r, g, b, ...]`, `ew * eh * 3`. */
  readonly sharp: Float32Array;
  /** Rough (multi-pass blurred) linear RGB samples `[r, g, b, ...]`, `ew * eh * 3`. */
  readonly blur: Float32Array;
}

/** Layer snapshot read into `buildReflectionEnv` (document/composite order, bottom first). */
export interface ReflectionLayerInput {
  readonly visible: boolean;
  readonly opacity: number;
  readonly surface: TiledSurface;
  readonly offset: { readonly x: number; readonly y: number };
  readonly reflection?: TiledSurface | null;
}

function blurPass(src: Float32Array, ew: number, eh: number): Float32Array {
  const tmp = new Float32Array(ew * eh * 3);
  for (let y = 0; y < eh; y++) {
    const row = y * ew * 3;
    for (let x = 0; x < ew; x++) {
      const xm = x > 0 ? x - 1 : 0;
      const xp = x + 1 < ew ? x + 1 : ew - 1;
      const im = row + xm * 3;
      const i0 = row + x * 3;
      const ip = row + xp * 3;
      for (let c = 0; c < 3; c++) {
        tmp[i0 + c] = 0.25 * src[im + c] + 0.5 * src[i0 + c] + 0.25 * src[ip + c];
      }
    }
  }
  const out = new Float32Array(ew * eh * 3);
  for (let y = 0; y < eh; y++) {
    const ym = (y > 0 ? y - 1 : 0) * ew * 3;
    const y0 = y * ew * 3;
    const yp = (y + 1 < eh ? y + 1 : eh - 1) * ew * 3;
    for (let x = 0; x < ew; x++) {
      const o = x * 3;
      const i0 = y0 + o;
      for (let c = 0; c < 3; c++) {
        out[i0 + c] = 0.25 * tmp[ym + o + c] + 0.5 * tmp[i0 + c] + 0.25 * tmp[yp + o + c];
      }
    }
  }
  return out;
}

function finishEnv(canvasW: number, canvasH: number, ew: number, eh: number, raw: Float32Array): ReflectionEnv {
  const reach = Math.max(28, Math.min(180, Math.max(canvasW, canvasH) * 0.3));
  const sharp = blurPass(raw, ew, eh);
  const blur = blurPass(blurPass(blurPass(sharp, ew, eh), ew, eh), ew, eh);
  return { canvasW, canvasH, ew, eh, reach, sharp, blur };
}

const SUB_TAPS: readonly (readonly [number, number])[] = [
  [0.25, 0.25],
  [0.75, 0.25],
  [0.25, 0.75],
  [0.75, 0.75],
];

/**
 * Downsamples the visible paper + non-reflective surrounding paint into a 1/4-res linear-RGB
 * reflection map (`sharp` + `blur` mip pair). Pixels whose `reflection` byte exceeds 127 are
 * omitted from their layer so liquid-metal strokes mirror underlying and surrounding paint rather
 * than their own flat base colour.
 */
export function buildReflectionEnv(
  width: number,
  height: number,
  paperRgb: readonly [number, number, number],
  layers: readonly ReflectionLayerInput[],
): ReflectionEnv {
  const cw = Math.max(1, width);
  const ch = Math.max(1, height);
  const ew = Math.max(8, Math.min(96, Math.ceil(cw / 4)));
  const eh = Math.max(8, Math.min(96, Math.ceil(ch / 4)));
  const active = layers.filter((l) => l.visible && l.opacity > 0 && l.surface.tiles.size > 0);
  const pR = SRGB_TO_LINEAR[paperRgb[0]] ?? 1;
  const pG = SRGB_TO_LINEAR[paperRgb[1]] ?? 1;
  const pB = SRGB_TO_LINEAR[paperRgb[2]] ?? 1;
  const raw = new Float32Array(ew * eh * 3);

  for (let ey = 0; ey < eh; ey++) {
    for (let ex = 0; ex < ew; ex++) {
      let sR = 0;
      let sG = 0;
      let sB = 0;
      for (const [sx, sy] of SUB_TAPS) {
        const px = Math.min(cw - 1, Math.max(0, Math.floor(((ex + sx) * cw) / ew)));
        const py = Math.min(ch - 1, Math.max(0, Math.floor(((ey + sy) * ch) / eh)));
        let r = pR;
        let g = pG;
        let b = pB;
        for (const l of active) {
          const lx = px - l.offset.x;
          const ly = py - l.offset.y;
          if (l.reflection && readPixel(l.reflection, lx, ly)[0] > 127) continue;
          const pxRgba = readPixel(l.surface, lx, ly);
          const aByte = pxRgba[3] ?? 0;
          if (aByte <= 0) continue;
          const alpha = (aByte / 255) * l.opacity;
          const inv = 1 - alpha;
          r = r * inv + (SRGB_TO_LINEAR[pxRgba[0]] ?? 0) * alpha;
          g = g * inv + (SRGB_TO_LINEAR[pxRgba[1]] ?? 0) * alpha;
          b = b * inv + (SRGB_TO_LINEAR[pxRgba[2]] ?? 0) * alpha;
        }
        sR += r;
        sG += g;
        sB += b;
      }
      const o = (ey * ew + ex) * 3;
      raw[o] = sR * 0.25;
      raw[o + 1] = sG * 0.25;
      raw[o + 2] = sB * 0.25;
    }
  }
  return finishEnv(cw, ch, ew, eh, raw);
}

/**
 * High-contrast synthetic studio environment (sky box, horizon band, warm floor bounce) blended
 * softly with `paperRgb`, used when rendering isolated brush thumbnails.
 */
export function studioReflectionEnv(
  width: number,
  height: number,
  paperRgb: readonly [number, number, number],
): ReflectionEnv {
  const cw = Math.max(1, width);
  const ch = Math.max(1, height);
  const ew = Math.max(8, Math.min(96, Math.ceil(cw / 4)));
  const eh = Math.max(8, Math.min(96, Math.ceil(ch / 4)));
  const pR = SRGB_TO_LINEAR[paperRgb[0]] ?? 1;
  const pG = SRGB_TO_LINEAR[paperRgb[1]] ?? 1;
  const pB = SRGB_TO_LINEAR[paperRgb[2]] ?? 1;
  const raw = new Float32Array(ew * eh * 3);

  for (let ey = 0; ey < eh; ey++) {
    const v = (ey + 0.5) / eh;
    const h = (v - 0.52) * 14;
    const horizonDark = 1 - 0.72 * Math.exp(-(h * h));
    for (let ex = 0; ex < ew; ex++) {
      const u = (ex + 0.5) / ew;
      let sr: number;
      let sg: number;
      let sb: number;
      if (v < 0.52) {
        const k = 1 - v / 0.52;
        const softbox = Math.exp(-(((u - 0.35) * 3.5) ** 2)) * 0.45;
        sr = 0.58 + 0.38 * k + softbox;
        sg = 0.74 + 0.22 * k + softbox * 0.9;
        sb = 0.92 + 0.08 * k + softbox * 0.7;
      } else {
        const k = (v - 0.52) / 0.48;
        sr = 0.32 + 0.36 * (1 - k) * (0.4 + 0.6 * u);
        sg = 0.22 + 0.22 * (1 - k);
        sb = 0.14 + 0.12 * k + 0.15 * (1 - u);
      }
      sr *= horizonDark;
      sg *= horizonDark;
      sb *= horizonDark;
      const o = (ey * ew + ex) * 3;
      raw[o] = sr * 0.8 + pR * 0.2;
      raw[o + 1] = sg * 0.8 + pG * 0.2;
      raw[o + 2] = sb * 0.8 + pB * 0.2;
    }
  }
  return finishEnv(cw, ch, ew, eh, raw);
}

/** Bilinearly samples the sharp/blur reflection map at canvas-space coordinate `(sx, sy)`. */
export function sampleReflectionEnv(
  env: ReflectionEnv,
  sx: number,
  sy: number,
  gloss: number,
): [number, number, number] {
  const gx = Math.max(0, Math.min(env.ew - 1, (sx / env.canvasW) * env.ew - 0.5));
  const gy = Math.max(0, Math.min(env.eh - 1, (sy / env.canvasH) * env.eh - 0.5));
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = Math.min(env.ew - 1, x0 + 1);
  const y1 = Math.min(env.eh - 1, y0 + 1);
  const fx = gx - x0;
  const fy = gy - y0;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  const i00 = (y0 * env.ew + x0) * 3;
  const i10 = (y0 * env.ew + x1) * 3;
  const i01 = (y1 * env.ew + x0) * 3;
  const i11 = (y1 * env.ew + x1) * 3;
  const s = gloss * gloss;
  const { sharp, blur } = env;
  const sample = (c: number) => {
    const sh = w00 * sharp[i00 + c] + w10 * sharp[i10 + c] + w01 * sharp[i01 + c] + w11 * sharp[i11 + c];
    const bl = w00 * blur[i00 + c] + w10 * blur[i10 + c] + w01 * blur[i01 + c] + w11 * blur[i11 + c];
    return bl + (sh - bl) * s;
  };
  return [sample(0), sample(1), sample(2)];
}
