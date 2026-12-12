/**
 * Traces an image (or a masked region of one) into painterly strokes (#1118): strokes that follow
 * the direction of forms in the image and take their colours from it. The result is a plan, not
 * paint: pass the strokes to `paint_strokes` with any brush.
 *
 * - `flow`: seeds on a jittered grid, each grown both ways along the image's direction field (the
 *   structure tensor of the simplified image), until it leaves the mask, drifts beyond a colour
 *   tolerance in Lab from the seed's colour, or reaches its length.
 * - `fixed-angle`: the same, at one angle everywhere (a horizontal sea, a wash).
 * - `contours`: outlines (Canny edges inside the mask, chained, simplified, longest first), for ink
 *   or pencil.
 *
 * Determinism: the Swift port (`TraceStrokes.swift`) must give the same strokes to the last bit, so
 * every value a decision depends on is computed with + − × ÷ and √ only (correctly rounded on every
 * platform): binomial kernels rather than Gaussians, the structure tensor's direction by half-angle
 * square roots rather than atan2 / cos / sin, and Lab (which needs pow and cbrt) rounded to 0.01.
 * Keep the order of every sum the same in both files. Outputs are rounded (positions 0.01 px,
 * pressure 0.001, time 0.1 ms).
 */

import { marblingRandom } from './marbling';

export type TraceMode = 'flow' | 'fixed-angle' | 'contours';
export const TRACE_MODES: readonly TraceMode[] = ['flow', 'fixed-angle', 'contours'];

/** The longest side the image is analysed at; larger images are averaged down first. */
export const TRACE_WORK_SIDE = 512;
/** The most strokes and points one trace returns (what one `paint_strokes` call takes). */
export const MAX_TRACE_STROKES = 2000;
export const MAX_TRACE_POINTS = 200_000;
/** The most polygons in a mask, and corners per polygon. */
export const MAX_TRACE_POLYGONS = 64;
export const MAX_TRACE_POLYGON_POINTS = 2000;

export interface TraceRgbaImage {
  width: number;
  height: number;
  /** RGBA, 4 bytes a pixel. */
  data: ArrayLike<number>;
}

export interface TraceRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TracePoint {
  x: number;
  y: number;
}

/** Where strokes may go. Every part given must hold (polygons and colour and lightness). */
export interface TraceMask {
  /** Polygons in document pixels; a point inside any of them is in (even-odd within each). */
  polygons?: readonly (readonly TracePoint[])[];
  /** Only where the simplified image is within `colorTolerance` (ΔE in Lab) of this #rrggbb. */
  color?: string;
  /** ΔE for `color` (default 20). */
  colorTolerance?: number;
  /** Only where the simplified image's Lab lightness is at least this (0..100, default 0). */
  minLightness?: number;
  /** …and at most this (0..100, default 100). */
  maxLightness?: number;
}

/** The pressure along each stroke: ramp up from `start` to `peak`, hold, taper to `end`. */
export interface TracePressure {
  start?: number;
  peak?: number;
  end?: number;
  /** Fraction of the stroke spent ramping up (default 0.2). */
  ramp?: number;
  /** Fraction of the stroke spent tapering (default 0.3). */
  taper?: number;
}

export interface TraceOptions {
  mode?: TraceMode;
  /** Where the image lies, in document pixels. */
  rect: TraceRect;
  /** The canvas: strokes stay inside 0..width × 0..height. */
  canvas: { width: number; height: number };
  mask?: TraceMask;
  /** Seed grid spacing, document pixels (default 12). */
  spacing?: number;
  /** Longest stroke, document pixels (default 60). */
  length?: number;
  /** Shortest stroke kept, document pixels (default 2 × step). */
  minLength?: number;
  /** Distance between points, document pixels (default 3). */
  step?: number;
  /** flow / fixed-angle: stop where the image differs from the seed's colour by more than this ΔE (default 18). */
  colorTolerance?: number;
  /** fixed-angle: the angle, degrees clockwise from +x; flow: the direction where the image has none (default 0). */
  angle?: number;
  /** flow: below this coherence (0..1) the field is not trusted and the stroke keeps its direction (default 0.12). */
  minCoherence?: number;
  /** Sideways wander per step, 0..1 (default 0). */
  wobble?: number;
  /** Hue jitter, ± degrees (default 0). */
  hueJitter?: number;
  /** Value jitter, ± fraction (default 0). */
  valueJitter?: number;
  /** Warm (+) or cool (−) every colour, -1..1 (default 0). */
  warm?: number;
  /** Mix every colour towards white, 0..1 (default 0). */
  lighten?: number;
  /** One colour for every stroke instead of the image's. */
  color?: string;
  /** Edge-preserving simplify passes, 0..6 (default 2). */
  simplify?: number;
  /** Saturation after simplifying (default 1.15). */
  saturation?: number;
  pressure?: TracePressure;
  /** Pen speed for the `t` timings, document pixels per second (default 600). */
  speed?: number;
  /** contours: edge threshold as a fraction of the strongest edge, 0..1 (default 0.3). */
  edgeThreshold?: number;
  /** contours: simplify outlines to within this many document pixels (default 1.5). */
  tolerance?: number;
  maxStrokes?: number;
  seed?: number;
}

export interface TracedPoint {
  x: number;
  y: number;
  pressure: number;
  t: number;
}

export interface TracedStroke {
  points: TracedPoint[];
  color: string;
}

export interface TraceResult {
  strokes: TracedStroke[];
  count: number;
  /** How many seeds (flow / fixed-angle) or outlines (contours) there were to grow from. */
  candidates: number;
  /** More strokes could have been made but maxStrokes or the point limit was reached. */
  truncated: boolean;
}

/** The analysed image: simplified colour, Lab, the structure tensor and edges, at work resolution. */
export interface TraceField {
  width: number;
  height: number;
  /** Simplified RGB 0..255, 3 a pixel. */
  rgb: Float64Array;
  /** Lab (rounded to 0.01), 3 a pixel. */
  lab: Float64Array;
  /** Opaque enough to trace (alpha ≥ 128). */
  solid: Uint8Array;
  /** Smoothed structure tensor. */
  jxx: Float64Array;
  jxy: Float64Array;
  jyy: Float64Array;
  /** Sobel gradients of the blurred grey (contours). */
  gx: Float64Array;
  gy: Float64Array;
}

const r2 = (v: number) => Math.floor(v * 100 + 0.5) / 100;
const r3 = (v: number) => Math.floor(v * 1000 + 0.5) / 1000;
const r1 = (v: number) => Math.floor(v * 10 + 0.5) / 10;
const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);

/** sRGB 0..255 → Lab, rounded to 0.01 (pow and cbrt may differ in the last bit between platforms). */
export function traceLab(r: number, g: number, b: number): [number, number, number] {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  const R = lin(r), G = lin(g), B = lin(b);
  const X = (R * 0.4124 + G * 0.3576 + B * 0.1805) / 0.95047;
  const Y = R * 0.2126 + G * 0.7152 + B * 0.0722;
  const Z = (R * 0.0193 + G * 0.1192 + B * 0.9505) / 1.08883;
  const f = (t: number) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(X), fy = f(Y), fz = f(Z);
  return [r2(116 * fy - 16), r2(500 * (fx - fy)), r2(200 * (fy - fz))];
}

/** Parses #rrggbb (the tool checks the pattern). */
function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.floor(clamp(v, 0, 255) + 0.5).toString(16).padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

/** 1-D binomial [1 4 6 4 1] / 16 along x then y, edges clamped. */
function binomial5(src: Float64Array, w: number, h: number): Float64Array {
  const tmp = new Float64Array(w * h);
  const out = new Float64Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    for (let x = 0; x < w; x++) {
      const a = src[row + (x - 2 < 0 ? 0 : x - 2)];
      const b = src[row + (x - 1 < 0 ? 0 : x - 1)];
      const c = src[row + x];
      const d = src[row + (x + 1 > w - 1 ? w - 1 : x + 1)];
      const e = src[row + (x + 2 > w - 1 ? w - 1 : x + 2)];
      tmp[row + x] = (a + 4 * b + 6 * c + 4 * d + e) / 16;
    }
  }
  for (let y = 0; y < h; y++) {
    const ya = (y - 2 < 0 ? 0 : y - 2) * w, yb = (y - 1 < 0 ? 0 : y - 1) * w, yc = y * w;
    const yd = (y + 1 > h - 1 ? h - 1 : y + 1) * w, ye = (y + 2 > h - 1 ? h - 1 : y + 2) * w;
    for (let x = 0; x < w; x++) out[yc + x] = (tmp[ya + x] + 4 * tmp[yb + x] + 6 * tmp[yc + x] + 4 * tmp[yd + x] + tmp[ye + x]) / 16;
  }
  return out;
}

const BINOMIAL = [1, 4, 6, 4, 1];

/**
 * Analyses an image for tracing: averaged down to at most `TRACE_WORK_SIDE`, simplified with
 * `simplify` passes of an edge-preserving (bilateral) filter, saturation boosted, then its Lab
 * colours, structure tensor and gradients. Cache it per image: it does not depend on the mask or
 * the stroke settings.
 */
export function traceField(image: TraceRgbaImage, options: { simplify?: number; saturation?: number } = {}): TraceField {
  const sw = image.width, sh = image.height, src = image.data;
  const k = Math.min(1, TRACE_WORK_SIDE / Math.max(sw, sh));
  const w = Math.max(1, Math.floor(sw * k + 0.5)), h = Math.max(1, Math.floor(sh * k + 0.5));
  const n = w * h;
  let rgb: Float64Array = new Float64Array(n * 3);
  const solid = new Uint8Array(n);
  // Area average (alpha-weighted colour) over the source pixels each work pixel covers.
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * sh) / h), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * sw) / w), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / w));
      let r = 0, g = 0, b = 0, a = 0;
      for (let v = y0; v < y1; v++) {
        for (let u = x0; u < x1; u++) {
          const i = (v * sw + u) * 4;
          const al = src[i + 3];
          r += src[i] * al;
          g += src[i + 1] * al;
          b += src[i + 2] * al;
          a += al;
        }
      }
      const o = y * w + x;
      const count = (x1 - x0) * (y1 - y0);
      if (a > 0) {
        rgb[o * 3] = r / a;
        rgb[o * 3 + 1] = g / a;
        rgb[o * 3 + 2] = b / a;
      }
      solid[o] = a / count >= 128 ? 1 : 0;
    }
  }
  // Edge-preserving simplify: bilateral passes, binomial in space, (1 − d²/σ²)₊ in colour.
  const passes = clamp(Math.floor(options.simplify ?? 2), 0, 6);
  const sigma2 = 48 * 48 * 3;
  for (let p = 0; p < passes; p++) {
    const next = new Float64Array(n * 3);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = (y * w + x) * 3;
        const cr = rgb[o], cg = rgb[o + 1], cb = rgb[o + 2];
        let sr = 0, sg = 0, sb = 0, sw2 = 0;
        for (let dy = -2; dy <= 2; dy++) {
          const yy = y + dy < 0 ? 0 : y + dy > h - 1 ? h - 1 : y + dy;
          for (let dx = -2; dx <= 2; dx++) {
            const xx = x + dx < 0 ? 0 : x + dx > w - 1 ? w - 1 : x + dx;
            const q = (yy * w + xx) * 3;
            const dr = rgb[q] - cr, dg = rgb[q + 1] - cg, db = rgb[q + 2] - cb;
            const range = 1 - (dr * dr + dg * dg + db * db) / sigma2;
            if (range <= 0) continue;
            const wt = BINOMIAL[dy + 2] * BINOMIAL[dx + 2] * range;
            sr += rgb[q] * wt;
            sg += rgb[q + 1] * wt;
            sb += rgb[q + 2] * wt;
            sw2 += wt;
          }
        }
        next[o] = sr / sw2;
        next[o + 1] = sg / sw2;
        next[o + 2] = sb / sw2;
      }
    }
    rgb = next;
  }
  const sat = options.saturation ?? 1.15;
  const lab = new Float64Array(n * 3);
  const grey = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 3;
    const r = rgb[o], g = rgb[o + 1], b = rgb[o + 2];
    const l = r * 0.299 + g * 0.587 + b * 0.114;
    const nr = clamp(l + (r - l) * sat, 0, 255), ng = clamp(l + (g - l) * sat, 0, 255), nb = clamp(l + (b - l) * sat, 0, 255);
    rgb[o] = nr;
    rgb[o + 1] = ng;
    rgb[o + 2] = nb;
    const L = traceLab(nr, ng, nb);
    lab[o] = L[0];
    lab[o + 1] = L[1];
    lab[o + 2] = L[2];
    grey[i] = nr * 0.299 + ng * 0.587 + nb * 0.114;
  }
  const blurred = binomial5(grey, w, h);
  const gx = new Float64Array(n), gy = new Float64Array(n);
  let jxx: Float64Array = new Float64Array(n), jxy: Float64Array = new Float64Array(n), jyy: Float64Array = new Float64Array(n);
  for (let y = 0; y < h; y++) {
    const ya = (y - 1 < 0 ? 0 : y - 1) * w, yb = y * w, yc = (y + 1 > h - 1 ? h - 1 : y + 1) * w;
    for (let x = 0; x < w; x++) {
      const xa = x - 1 < 0 ? 0 : x - 1, xc = x + 1 > w - 1 ? w - 1 : x + 1;
      const tl = blurred[ya + xa], tc = blurred[ya + x], tr = blurred[ya + xc];
      const ml = blurred[yb + xa], mr = blurred[yb + xc];
      const bl = blurred[yc + xa], bc = blurred[yc + x], br = blurred[yc + xc];
      const sx = (tr + 2 * mr + br - (tl + 2 * ml + bl)) / 8;
      const sy = (bl + 2 * bc + br - (tl + 2 * tc + tr)) / 8;
      const i = yb + x;
      gx[i] = sx;
      gy[i] = sy;
      jxx[i] = sx * sx;
      jxy[i] = sx * sy;
      jyy[i] = sy * sy;
    }
  }
  for (let p = 0; p < 3; p++) {
    jxx = binomial5(jxx, w, h);
    jxy = binomial5(jxy, w, h);
    jyy = binomial5(jyy, w, h);
  }
  return { width: w, height: h, rgb, lab, solid, jxx, jxy, jyy, gx, gy };
}

/** Even-odd point in polygon. */
function inPolygon(px: number, py: number, poly: readonly TracePoint[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if (a.y > py !== b.y > py && px < ((b.x - a.x) * (py - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/**
 * The strokes of a trace. `field` is `traceField(image)` for the image placed at `options.rect`.
 * Pure: the same field, options and seed give the same strokes.
 */
export function traceStrokes(field: TraceField, options: TraceOptions): TraceResult {
  const mode = options.mode ?? 'flow';
  const rect = options.rect;
  const fw = field.width, fh = field.height;
  const sx = rect.width / fw, sy = rect.height / fh;
  const step = options.step ?? 3;
  const length = options.length ?? 60;
  const minLength = options.minLength ?? step * 2;
  const maxStrokes = Math.min(MAX_TRACE_STROKES, options.maxStrokes ?? MAX_TRACE_STROKES);
  const seed = (options.seed ?? 1) >>> 0;
  const mask = options.mask ?? {};
  const polygons = mask.polygons ?? [];
  const boxes = polygons.map((poly) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of poly) {
      if (p.x < x0) x0 = p.x;
      if (p.y < y0) y0 = p.y;
      if (p.x > x1) x1 = p.x;
      if (p.y > y1) y1 = p.y;
    }
    return [x0, y0, x1, y1];
  });
  // Per work pixel: solid, and the colour and lightness parts of the mask.
  const maskLab = mask.color ? traceLab(...hexRgb(mask.color)) : null;
  const maskTol2 = (mask.colorTolerance ?? 20) * (mask.colorTolerance ?? 20);
  const minL = mask.minLightness ?? 0, maxL = mask.maxLightness ?? 100;
  const pixelIn = new Uint8Array(fw * fh);
  for (let i = 0; i < fw * fh; i++) {
    if (!field.solid[i]) continue;
    const L = field.lab[i * 3];
    if (L < minL || L > maxL) continue;
    if (maskLab) {
      const da = L - maskLab[0], db = field.lab[i * 3 + 1] - maskLab[1], dc = field.lab[i * 3 + 2] - maskLab[2];
      if (da * da + db * db + dc * dc > maskTol2) continue;
    }
    pixelIn[i] = 1;
  }
  /** The work pixel under a document point, or -1 outside the image. */
  const pixelAt = (x: number, y: number): number => {
    const u = Math.floor((x - rect.x) / sx), v = Math.floor((y - rect.y) / sy);
    if (u < 0 || v < 0 || u >= fw || v >= fh) return -1;
    return v * fw + u;
  };
  const inside = (x: number, y: number): boolean => {
    if (!(x >= 0 && y >= 0 && x < options.canvas.width && y < options.canvas.height)) return false;
    const i = pixelAt(x, y);
    if (i < 0 || !pixelIn[i]) return false;
    if (!polygons.length) return true;
    for (let p = 0; p < polygons.length; p++) {
      const b = boxes[p];
      if (x < b[0] || x > b[2] || y < b[1] || y > b[3]) continue;
      if (inPolygon(x, y, polygons[p])) return true;
    }
    return false;
  };

  // Colour of a stroke, from the simplified image at a work pixel.
  const hueJitter = options.hueJitter ?? 0, valueJitter = options.valueJitter ?? 0;
  const warm = options.warm ?? 0, lighten = options.lighten ?? 0;
  const fixed = options.color ? hexRgb(options.color) : null;
  const strokeColor = (i: number, rnd: () => number): string => {
    const j1 = rnd() * 2 - 1, j2 = rnd() * 2 - 1;
    let r = fixed ? fixed[0] : field.rgb[i * 3], g = fixed ? fixed[1] : field.rgb[i * 3 + 1], b = fixed ? fixed[2] : field.rgb[i * 3 + 2];
    if (hueJitter !== 0 || valueJitter !== 0) {
      // RGB → HSV, shift, back (+ − × ÷ only).
      const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
      let hue = 0;
      if (d > 0) {
        if (max === r) hue = ((g - b) / d) * 60;
        else if (max === g) hue = ((b - r) / d) * 60 + 120;
        else hue = ((r - g) / d) * 60 + 240;
      }
      const s = max > 0 ? d / max : 0;
      let v = max;
      hue += j1 * hueJitter;
      hue = hue - Math.floor(hue / 360) * 360;
      if (hue >= 360) hue -= 360;
      v = clamp(v * (1 + j2 * valueJitter), 0, 255);
      const c = v * s;
      const hp = hue / 60;
      const sector = Math.floor(hp);
      const f = hp - sector;
      const p = v - c, q = v - c * f, t = v - c * (1 - f);
      if (sector === 0) [r, g, b] = [v, t, p];
      else if (sector === 1) [r, g, b] = [q, v, p];
      else if (sector === 2) [r, g, b] = [p, v, t];
      else if (sector === 3) [r, g, b] = [p, q, v];
      else if (sector === 4) [r, g, b] = [t, p, v];
      else [r, g, b] = [v, p, q];
    }
    if (warm !== 0) {
      r = clamp(r + warm * 24, 0, 255);
      b = clamp(b - warm * 24, 0, 255);
    }
    if (lighten !== 0) {
      r = r + (255 - r) * lighten;
      g = g + (255 - g) * lighten;
      b = b + (255 - b) * lighten;
    }
    return rgbHex(r, g, b);
  };

  const pr = options.pressure ?? {};
  const pStart = pr.start ?? 0.35, pPeak = pr.peak ?? 1, pEnd = pr.end ?? 0.15, ramp = pr.ramp ?? 0.2, taper = pr.taper ?? 0.3;
  const speed = options.speed ?? 600;
  /** Points with pressure and timing along a polyline of document points. */
  const finish = (pts: TracePoint[]): TracedPoint[] => {
    const dist = [0];
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      dist.push(dist[i - 1] + Math.sqrt(dx * dx + dy * dy));
    }
    const total = dist[dist.length - 1];
    return pts.map((p, i) => {
      const u = total > 0 ? dist[i] / total : 0;
      let pressure = pPeak;
      if (ramp > 0 && u < ramp) pressure = pStart + (pPeak - pStart) * (u / ramp);
      else if (taper > 0 && u > 1 - taper) pressure = pEnd + (pPeak - pEnd) * ((1 - u) / taper);
      return { x: r2(p.x), y: r2(p.y), pressure: r3(clamp(pressure, 0, 1)), t: r1((dist[i] / speed) * 1000) };
    });
  };
  const polyLength = (pts: readonly TracePoint[]) => {
    let s = 0;
    for (let i = 1; i < pts.length; i++) {
      const dx = pts[i].x - pts[i - 1].x, dy = pts[i].y - pts[i - 1].y;
      s += Math.sqrt(dx * dx + dy * dy);
    }
    return s;
  };

  const strokes: TracedStroke[] = [];
  let points = 0;
  let truncated = false;
  const push = (pts: TracePoint[], colorPixel: number, rnd: () => number): boolean => {
    if (strokes.length >= maxStrokes || points + pts.length > MAX_TRACE_POINTS) {
      truncated = true;
      return false;
    }
    strokes.push({ points: finish(pts), color: strokeColor(colorPixel, rnd) });
    points += pts.length;
    return true;
  };
  const strokeRandom = (i: number) => marblingRandom((seed + Math.imul(i + 1, 0x9e3779b9)) >>> 0);

  if (mode === 'contours') {
    const outlines = traceContours(field, pixelIn, inside, rect, options);
    const tol = options.tolerance ?? 1.5;
    const runs: TracePoint[][] = [];
    for (const chain of outlines) {
      const simple = douglasPeucker(chain, tol * tol);
      for (const run of splitRuns(resample(simple, step), inside)) if (run.length >= 2 && polyLength(run) >= minLength) runs.push(run);
    }
    // Longest first (stable).
    const order = runs.map((run, i) => ({ run, i, len: polyLength(run) })).sort((a, b) => b.len - a.len || a.i - b.i);
    for (let k = 0; k < order.length; k++) {
      const run = order[k].run;
      const mid = run[Math.floor(run.length / 2)];
      if (!push(run, Math.max(0, pixelAt(mid.x, mid.y)), strokeRandom(k))) break;
    }
    return { strokes, count: strokes.length, candidates: order.length, truncated };
  }

  // Seeds: a jittered grid over the image (inside the canvas), kept where the mask allows, shuffled.
  const spacing = options.spacing ?? 12;
  const rnd = marblingRandom(seed);
  const x0 = Math.max(0, rect.x), y0 = Math.max(0, rect.y);
  const x1 = Math.min(options.canvas.width, rect.x + rect.width), y1 = Math.min(options.canvas.height, rect.y + rect.height);
  const seeds: TracePoint[] = [];
  for (let gy = 0; y0 + gy * spacing < y1; gy++) {
    for (let gx = 0; x0 + gx * spacing < x1; gx++) {
      const px = x0 + (gx + rnd()) * spacing, py = y0 + (gy + rnd()) * spacing;
      if (inside(px, py)) seeds.push({ x: px, y: py });
    }
  }
  for (let i = seeds.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    const t = seeds[i];
    seeds[i] = seeds[j];
    seeds[j] = t;
  }

  const angle = ((options.angle ?? 0) * Math.PI) / 180;
  let ax = Math.cos(angle), ay = Math.sin(angle);
  if (Math.abs(ax) < 1e-12) ax = 0;
  if (Math.abs(ay) < 1e-12) ay = 0;
  const minCoherence = options.minCoherence ?? 0.12;
  const wobble = options.wobble ?? 0;
  const tol2 = (options.colorTolerance ?? 18) * (options.colorTolerance ?? 18);
  /** The field's direction at a document point (along edges, in document space), or null where it is not to be trusted. */
  const fieldDir = (x: number, y: number): TracePoint | null => {
    // Bilinear over the tensor at work-pixel centres.
    const fx = clamp((x - rect.x) / sx - 0.5, 0, fw - 1), fy = clamp((y - rect.y) / sy - 0.5, 0, fh - 1);
    const u0 = Math.floor(fx), v0 = Math.floor(fy);
    const u1 = u0 + 1 > fw - 1 ? fw - 1 : u0 + 1, v1 = v0 + 1 > fh - 1 ? fh - 1 : v0 + 1;
    const tu = fx - u0, tv = fy - v0;
    const i00 = v0 * fw + u0, i10 = v0 * fw + u1, i01 = v1 * fw + u0, i11 = v1 * fw + u1;
    const w00 = (1 - tu) * (1 - tv), w10 = tu * (1 - tv), w01 = (1 - tu) * tv, w11 = tu * tv;
    const a = field.jxx[i00] * w00 + field.jxx[i10] * w10 + field.jxx[i01] * w01 + field.jxx[i11] * w11;
    const b = field.jxy[i00] * w00 + field.jxy[i10] * w10 + field.jxy[i01] * w01 + field.jxy[i11] * w11;
    const c = field.jyy[i00] * w00 + field.jyy[i10] * w10 + field.jyy[i01] * w01 + field.jyy[i11] * w11;
    const d = a - c;
    const r = Math.sqrt(d * d + 4 * b * b);
    if (!(a + c > 1e-9) || !(r > 0) || r / (a + c) < minCoherence) return null;
    // Gradient angle θ: cos 2θ = d / r, sin 2θ = 2b / r; edges run at θ + 90°.
    const cos2 = d / r;
    const cos = Math.sqrt(clamp((1 + cos2) / 2, 0, 1));
    const sin = Math.sqrt(clamp((1 - cos2) / 2, 0, 1)) * (b < 0 ? -1 : 1);
    // Back to document space (the image may be scaled unevenly).
    const ex = -sin * sx, ey = cos * sy;
    const len = Math.sqrt(ex * ex + ey * ey);
    return { x: ex / len, y: ey / len };
  };
  const seedDir = (x: number, y: number): TracePoint => (mode === 'flow' ? fieldDir(x, y) ?? { x: ax, y: ay } : { x: ax, y: ay });

  /** Grows from `start` along `dir` for at most `budget` px; the points after the start. */
  const grow = (start: TracePoint, dir: TracePoint, budget: number, seedLab: number, rnd2: () => number): TracePoint[] => {
    const out: TracePoint[] = [];
    let px = start.x, py = start.y, prevX = dir.x, prevY = dir.y, len = 0;
    while (len + step <= budget) {
      let dx = prevX, dy = prevY;
      if (mode === 'flow') {
        const f = fieldDir(px, py);
        if (f) {
          dx = f.x;
          dy = f.y;
          if (dx * prevX + dy * prevY < 0) {
            dx = -dx;
            dy = -dy;
          }
        }
      }
      if (wobble > 0) {
        const nrm = (rnd2() * 2 - 1) * wobble;
        const wx = dx - dy * nrm, wy = dy + dx * nrm;
        const l = Math.sqrt(wx * wx + wy * wy);
        dx = wx / l;
        dy = wy / l;
      }
      const qx = px + dx * step, qy = py + dy * step;
      if (!inside(qx, qy)) break;
      const qi = pixelAt(qx, qy);
      const la = field.lab[qi * 3] - field.lab[seedLab * 3], lb = field.lab[qi * 3 + 1] - field.lab[seedLab * 3 + 1], lc = field.lab[qi * 3 + 2] - field.lab[seedLab * 3 + 2];
      if (la * la + lb * lb + lc * lc > tol2) break;
      out.push({ x: qx, y: qy });
      len += step;
      px = qx;
      py = qy;
      prevX = dx;
      prevY = dy;
    }
    return out;
  };

  for (let s = 0; s < seeds.length; s++) {
    const p = seeds[s];
    const si = pixelAt(p.x, p.y);
    const dir = seedDir(p.x, p.y);
    const rnd2 = strokeRandom(s);
    const forward = grow(p, dir, length / 2, si, rnd2);
    const backward = grow(p, { x: -dir.x, y: -dir.y }, length - forward.length * step, si, rnd2);
    const pts = [...backward.reverse(), p, ...forward];
    if (pts.length < 2 || (pts.length - 1) * step < minLength) continue;
    // A consistent hand: left to right (top to bottom when vertical).
    const first = pts[0], last = pts[pts.length - 1];
    if (last.x < first.x || (last.x === first.x && last.y < first.y)) pts.reverse();
    if (!push(pts, si, rnd2)) break;
  }
  return { strokes, count: strokes.length, candidates: seeds.length, truncated };
}

/** Douglas–Peucker with a squared tolerance (no square roots in the decision). */
function douglasPeucker(pts: readonly TracePoint[], tol2: number): TracePoint[] {
  if (pts.length < 3) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = pts[a], B = pts[b];
    const vx = B.x - A.x, vy = B.y - A.y;
    const len2 = vx * vx + vy * vy;
    let best = -1, bestD = tol2;
    for (let i = a + 1; i < b; i++) {
      const wx = pts[i].x - A.x, wy = pts[i].y - A.y;
      let d2: number;
      if (len2 === 0) d2 = wx * wx + wy * wy;
      else {
        const cr = vx * wy - vy * wx;
        d2 = (cr * cr) / len2;
      }
      if (d2 > bestD) {
        bestD = d2;
        best = i;
      }
    }
    if (best >= 0) {
      keep[best] = 1;
      stack.push([best, b], [a, best]);
    }
  }
  return pts.filter((_, i) => keep[i]);
}

/** Points every `step` px along a polyline (its ends kept). */
function resample(pts: readonly TracePoint[], step: number): TracePoint[] {
  if (pts.length < 2) return pts.slice();
  const out: TracePoint[] = [{ x: pts[0].x, y: pts[0].y }];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1], b = pts[i];
    const dx = b.x - a.x, dy = b.y - a.y;
    const seg = Math.sqrt(dx * dx + dy * dy);
    let at = step - carry;
    while (at <= seg) {
      out.push({ x: a.x + (dx * at) / seg, y: a.y + (dy * at) / seg });
      at += step;
    }
    carry = seg - (at - step);
  }
  const last = pts[pts.length - 1], tail = out[out.length - 1];
  if (tail.x !== last.x || tail.y !== last.y) out.push({ x: last.x, y: last.y });
  return out;
}

/** The runs of a polyline that are inside, split where it leaves (never joined across a gap). */
export function splitRuns(pts: readonly TracePoint[], inside: (x: number, y: number) => boolean): TracePoint[][] {
  const runs: TracePoint[][] = [];
  let run: TracePoint[] = [];
  for (const p of pts) {
    if (inside(p.x, p.y)) run.push(p);
    else if (run.length) {
      runs.push(run);
      run = [];
    }
  }
  if (run.length) runs.push(run);
  return runs;
}

const TAN_22_5 = 0.41421356237309503;
/** 8-neighbour offsets, the 4 sides first. */
const NEIGHBOURS: readonly [number, number][] = [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, 1], [-1, -1], [1, -1]];

/** Canny edges inside the mask, chained into polylines of document points (work-pixel centres). */
function traceContours(field: TraceField, pixelIn: Uint8Array, inside: (x: number, y: number) => boolean, rect: TraceRect, options: TraceOptions): TracePoint[][] {
  const w = field.width, h = field.height, n = w * h;
  const sx = rect.width / w, sy = rect.height / h;
  const centre = (i: number): TracePoint => ({ x: rect.x + ((i % w) + 0.5) * sx, y: rect.y + (Math.floor(i / w) + 0.5) * sy });
  const allowed = new Uint8Array(n);
  const mag = new Float64Array(n);
  let maxMag = 0;
  for (let i = 0; i < n; i++) {
    if (!pixelIn[i]) continue;
    const c = centre(i);
    if (!inside(c.x, c.y)) continue;
    allowed[i] = 1;
    const m = Math.sqrt(field.gx[i] * field.gx[i] + field.gy[i] * field.gy[i]);
    mag[i] = m;
    if (m > maxMag) maxMag = m;
  }
  if (!(maxMag > 0)) return [];
  const high = (options.edgeThreshold ?? 0.3) * maxMag, low = high * 0.5;
  // Non-maximum suppression along the gradient, in four sectors.
  const thin = new Float64Array(n);
  const at = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 0 : mag[y * w + x]);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (!allowed[i] || m < low) continue;
      const gxv = field.gx[i], gyv = field.gy[i];
      const ax = Math.abs(gxv), ay = Math.abs(gyv);
      let a: number, b: number;
      if (ay <= ax * TAN_22_5) [a, b] = [at(x - 1, y), at(x + 1, y)];
      else if (ax <= ay * TAN_22_5) [a, b] = [at(x, y - 1), at(x, y + 1)];
      else if (gxv * gyv > 0) [a, b] = [at(x - 1, y - 1), at(x + 1, y + 1)];
      else [a, b] = [at(x + 1, y - 1), at(x - 1, y + 1)];
      if (m > a && m >= b) thin[i] = m;
    }
  }
  // Hysteresis: weak edges join when connected to a strong one.
  const edge = new Uint8Array(n);
  const stack: number[] = [];
  for (let i = 0; i < n; i++) {
    if (thin[i] < high || edge[i]) continue;
    edge[i] = 1;
    stack.push(i);
    while (stack.length) {
      const j = stack.pop()!;
      const x = j % w, y = Math.floor(j / w);
      for (const [dx, dy] of NEIGHBOURS) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const k = yy * w + xx;
        if (!edge[k] && thin[k] >= low) {
          edge[k] = 1;
          stack.push(k);
        }
      }
    }
  }
  // Chain: from ends first (one neighbour), then whatever is left (loops).
  const degree = (j: number) => {
    const x = j % w, y = Math.floor(j / w);
    let d = 0;
    for (const [dx, dy] of NEIGHBOURS) {
      const xx = x + dx, yy = y + dy;
      if (xx >= 0 && yy >= 0 && xx < w && yy < h && edge[yy * w + xx]) d++;
    }
    return d;
  };
  const used = new Uint8Array(n);
  const chains: TracePoint[][] = [];
  const walk = (start: number) => {
    const chain: TracePoint[] = [];
    let j = start;
    for (;;) {
      used[j] = 1;
      chain.push(centre(j));
      const x = j % w, y = Math.floor(j / w);
      let next = -1;
      for (const [dx, dy] of NEIGHBOURS) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const k = yy * w + xx;
        if (edge[k] && !used[k]) {
          next = k;
          break;
        }
      }
      if (next < 0) break;
      j = next;
    }
    if (chain.length >= 2) chains.push(chain);
  };
  for (let i = 0; i < n; i++) if (edge[i] && !used[i] && degree(i) <= 1) walk(i);
  for (let i = 0; i < n; i++) if (edge[i] && !used[i]) walk(i);
  return chains;
}
