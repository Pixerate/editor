/**
 * Procedural wire and scratch removal (#651): rebuilds a thin corridor along a polyline from the
 * pixels on both sides of it, so power lines, wires, scratches, creases and stray hairs go without
 * the smear a patch or inpaint brush leaves.
 *
 * The method, per pixel of the corridor (within `width` px of the path):
 *
 * 1. Every pixel within `width + distance` px of the path is projected onto it: its arc length `s`
 *    along the path and its signed perpendicular offset `n` (positive on the path's left).
 * 2. The band beyond the corridor on each side (`width` < |n| ≤ `width + distance`) is binned by
 *    arc length. Per side and per position along the path, a straight line `v = a + b·n` is fitted
 *    to the band (least squares over a window along the path), so a gradient across the path is
 *    measured, not flattened.
 * 3. `cross-fade` interpolates linearly from one side's band to the other's (smooth areas, skies,
 *    gradients). `edge-blend` extends each side's own fit up to the centre line and joins them with
 *    a short soft seam (a wire along a horizon or any edge between two different areas).
 * 4. Grain: the band's residuals (pixel − its side's fit) are its high-frequency texture. When their
 *    RMS reaches `noiseThreshold`, each corridor pixel gets the residual of a band pixel (a
 *    translated copy of a strip beside the corridor, so the grain keeps its structure, or a seeded
 *    random band pixel nearby), scaled by `noise`.
 * 5. The result is blended over the target by an anti-aliased corridor edge, flat end caps and the
 *    selection's coverage.
 *
 * Pure and deterministic (a seeded RNG, no `Math.random`): pixels are read and written through
 * callbacks, so the work is proportional to the corridor, not to the path's bounding box.
 */

import type { CropBox, ImagePoint } from './types';

/** How the corridor is rebuilt from the two sides. */
export type WireBlendMode = 'cross-fade' | 'edge-blend';
export const WIRE_BLEND_MODES: readonly WireBlendMode[] = ['cross-fade', 'edge-blend'];

/** Wire / scratch removal settings (the tool's options; see `removeWireOrScratchPixels`). */
export interface WireRemovalSettings {
  /** Corridor half-width in px: pixels this close to the path are rebuilt (0.5..64). */
  width: number;
  /** How far beyond the corridor each side is sampled, in px (1..64). */
  distance: number;
  blendMode: WireBlendMode;
  /** Grain restored, as a multiple of the surrounding grain (0 none .. 1 matching .. 2). */
  noise: number;
  /** Grain below this RMS (0..255 levels) counts as none, so clean areas stay clean (0..32). */
  noiseThreshold: number;
}

export const DEFAULT_WIRE_REMOVAL: WireRemovalSettings = { width: 3, distance: 4, blendMode: 'cross-fade', noise: 1, noiseThreshold: 1 };

/** Limits of each setting, shared by the controller, the agent tool and the options bar. */
export const WIRE_REMOVAL_LIMITS = {
  width: { min: 0.5, max: 64 },
  distance: { min: 1, max: 64 },
  noise: { min: 0, max: 2 },
  noiseThreshold: { min: 0, max: 32 },
} as const;

/** Checks and merges settings over `base`; throws a message naming the bad value and its range. */
export function normalizeWireRemoval(partial: Partial<WireRemovalSettings>, base: WireRemovalSettings = DEFAULT_WIRE_REMOVAL): WireRemovalSettings {
  const next: WireRemovalSettings = { ...base };
  for (const key of ['width', 'distance', 'noise', 'noiseThreshold'] as const) {
    const v = partial[key];
    if (v === undefined) continue;
    const { min, max } = WIRE_REMOVAL_LIMITS[key];
    if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max) {
      throw new RangeError(`${key} must be a number from ${min} to ${max}, got ${String(v)}.`);
    }
    next[key] = v;
  }
  if (partial.blendMode !== undefined) {
    if (!WIRE_BLEND_MODES.includes(partial.blendMode)) throw new RangeError(`blendMode must be cross-fade or edge-blend, got "${String(partial.blendMode)}".`);
    next.blendMode = partial.blendMode;
  }
  return next;
}

/** Total length of a polyline in px. */
export function polylineLength(points: readonly ImagePoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
  return total;
}

/** Ramer-Douglas-Peucker: drops points within `tolerance` px of the line through their neighbours. */
export function simplifyPolyline(points: readonly ImagePoint[], tolerance = 0.75): ImagePoint[] {
  if (points.length <= 2) return points.map((p) => ({ x: p.x, y: p.y }));
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const A = points[a];
    const B = points[b];
    const dx = B.x - A.x;
    const dy = B.y - A.y;
    const len = Math.hypot(dx, dy);
    let worst = -1;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const P = points[i];
      const d = len > 1e-9 ? Math.abs(dx * (P.y - A.y) - dy * (P.x - A.x)) / len : Math.hypot(P.x - A.x, P.y - A.y);
      if (d > worst) {
        worst = d;
        at = i;
      }
    }
    if (at >= 0 && worst > tolerance) {
      keep[at] = 1;
      stack.push([a, at], [at, b]);
    }
  }
  return points.filter((_, i) => keep[i]).map((p) => ({ x: p.x, y: p.y }));
}

/** What `removeWireOrScratchPixels` reads and how it blends. */
export interface WireRemovalInput extends WireRemovalSettings {
  /** The path in document pixels (at least two distinct points). */
  points: readonly ImagePoint[];
  canvasWidth: number;
  canvasHeight: number;
  /** Seed of the grain's random choices (default 0): the same seed gives the same pixels. */
  seed?: number;
  /** Writes the RGBA (0..255) the band is sampled from at document pixel (x, y) into `out`. */
  sample(x: number, y: number, out: Float64Array): void;
  /** Writes the target's RGBA (what the result is blended over) at (x, y) into `out`. */
  base(x: number, y: number, out: Float64Array): void;
  /** The selection's coverage 0..1 at (x, y) (default 1 everywhere). */
  coverage?(x: number, y: number): number;
  /** Keep the target's alpha (a transparency-locked layer). */
  lockAlpha?: boolean;
}

/** The pixels that changed: document coordinates and their new RGBA, with bounds. */
export interface WireRemovalOutput {
  xs: Int32Array;
  ys: Int32Array;
  rgba: Uint8ClampedArray;
  /** Number of pixels that changed. */
  count: number;
  /** Document rectangle holding every changed pixel, or null when none changed. */
  bounds: CropBox | null;
  /** Band pixels the corridor was rebuilt from (0: nothing around the path to sample). */
  sampled: number;
  /** RMS of the surrounding grain (0..255 levels, averaged along the path). */
  grain: number;
}

/** Upper bound on the pixels one call projects (about a 25 000 px path at the widest settings). */
export const MAX_WIRE_REMOVAL_AREA = 8_000_000;

/** The area `removeWireOrScratchPixels` would project for these points and settings. */
export function wireRemovalArea(points: readonly ImagePoint[], settings: Pick<WireRemovalSettings, 'width' | 'distance'>): number {
  const R = settings.width + settings.distance + 1;
  return polylineLength(points) * 2 * R + Math.PI * R * R * points.length;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash2(a: number, b: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 13;
  h = Math.imul(h, 0x27d4eb2f);
  return (h ^ (h >>> 16)) >>> 0;
}

const clamp255 = (v: number) => (v < 0 ? 0 : v > 255 ? 255 : v);

/**
 * Rebuilds the corridor along `points` (see the module comment). Returns only the pixels that
 * changed; the caller writes them. Points outside the canvas are fine (pixels are clipped).
 */
export function removeWireOrScratchPixels(input: WireRemovalInput): WireRemovalOutput {
  const W = input.canvasWidth;
  const H = input.canvasHeight;
  const empty: WireRemovalOutput = { xs: new Int32Array(0), ys: new Int32Array(0), rgba: new Uint8ClampedArray(0), count: 0, bounds: null, sampled: 0, grain: 0 };
  // Distinct consecutive points.
  const pts: ImagePoint[] = [];
  for (const p of input.points) if (!pts.length || Math.hypot(p.x - pts[pts.length - 1].x, p.y - pts[pts.length - 1].y) > 1e-6) pts.push(p);
  if (pts.length < 2 || W < 1 || H < 1) return empty;

  const r = input.width;
  const inner = r + 0.5; // the corridor's outer edge (anti-aliased over ±0.5 px)
  const outer = inner + input.distance; // the band's outer edge
  const reach = outer + 0.5;

  // Segments with their unit direction and the arc length where each starts.
  const segs: Array<{ ax: number; ay: number; ux: number; uy: number; len: number; s0: number }> = [];
  let total = 0;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1].x;
    const ay = pts[i - 1].y;
    const len = Math.hypot(pts[i].x - ax, pts[i].y - ay);
    segs.push({ ax, ay, ux: (pts[i].x - ax) / len, uy: (pts[i].y - ay) / len, len, s0: total });
    total += len;
  }
  const last = segs.length - 1;

  // 1. Project every pixel within reach: nearest segment wins.
  const slotOf = new Map<number, number>();
  const PX: number[] = [];
  const PY: number[] = [];
  const PS: number[] = [];
  const PN: number[] = [];
  const PO: number[] = [];
  const PD: number[] = [];
  for (let i = 0; i < segs.length; i++) {
    const g = segs[i];
    const pieces = Math.max(1, Math.ceil(g.len / 32));
    for (let k = 0; k < pieces; k++) {
      const x0p = g.ax + g.ux * g.len * (k / pieces);
      const y0p = g.ay + g.uy * g.len * (k / pieces);
      const x1p = g.ax + g.ux * g.len * ((k + 1) / pieces);
      const y1p = g.ay + g.uy * g.len * ((k + 1) / pieces);
      const bx0 = Math.max(0, Math.floor(Math.min(x0p, x1p) - reach));
      const by0 = Math.max(0, Math.floor(Math.min(y0p, y1p) - reach));
      const bx1 = Math.min(W - 1, Math.ceil(Math.max(x0p, x1p) + reach));
      const by1 = Math.min(H - 1, Math.ceil(Math.max(y0p, y1p) + reach));
      for (let y = by0; y <= by1; y++) {
        const cy = y + 0.5;
        for (let x = bx0; x <= bx1; x++) {
          const cx = x + 0.5;
          const rx = cx - g.ax;
          const ry = cy - g.ay;
          const along = rx * g.ux + ry * g.uy;
          const cross = g.ux * ry - g.uy * rx;
          const tc = along < 0 ? 0 : along > g.len ? g.len : along;
          const dist = Math.hypot(cx - (g.ax + g.ux * tc), cy - (g.ay + g.uy * tc));
          if (dist > reach) continue;
          const over = i === 0 && along < 0 ? -along : i === last && along > g.len ? along - g.len : 0;
          // Inside the segment's span (or past a cap) the offset is perpendicular; round a joint it is the distance.
          const n = over > 0 || (along >= 0 && along <= g.len) ? cross : cross >= 0 ? dist : -dist;
          const key = y * W + x;
          const slot = slotOf.get(key);
          if (slot === undefined) {
            slotOf.set(key, PX.length);
            PX.push(x);
            PY.push(y);
            PS.push(g.s0 + tc);
            PN.push(n);
            PO.push(over);
            PD.push(dist);
          } else if (dist < PD[slot]) {
            PS[slot] = g.s0 + tc;
            PN[slot] = n;
            PO[slot] = over;
            PD[slot] = dist;
          }
        }
      }
    }
  }
  const count = PX.length;
  if (!count) return empty;

  // Stations every pixel of arc length, with the path's direction there.
  const J = Math.max(1, Math.round(total) + 1);
  const station = (s: number) => Math.min(J - 1, Math.max(0, Math.round(s)));
  const tx = new Float64Array(J);
  const ty = new Float64Array(J);
  for (let j = 0, si = 0; j < J; j++) {
    while (si < last && segs[si].s0 + segs[si].len < j) si++;
    tx[j] = segs[si].ux;
    ty[j] = segs[si].uy;
  }

  // 2. Bin the band on each side by station: Σ1, Σn, Σn², Σv and Σn·v per channel.
  const px = new Float64Array(4);
  const sideOf = new Int8Array(count).fill(-1);
  const values = new Float64Array(count * 4);
  const cnt = new Float64Array(J * 2);
  const sn = new Float64Array(J * 2);
  const snn = new Float64Array(J * 2);
  const sv = new Float64Array(J * 2 * 4);
  const snv = new Float64Array(J * 2 * 4);
  let sampled = 0;
  for (let i = 0; i < count; i++) {
    const a = Math.abs(PN[i]);
    if (PO[i] > 0 || a <= inner || a > outer) continue;
    input.sample(PX[i], PY[i], px);
    if (px[3] <= 0) continue; // transparent pixels carry no colour
    const side = PN[i] > 0 ? 1 : 0;
    sideOf[i] = side;
    sampled++;
    const b = station(PS[i]) * 2 + side;
    const n = PN[i];
    cnt[b] += 1;
    sn[b] += n;
    snn[b] += n * n;
    for (let c = 0; c < 4; c++) {
      values[i * 4 + c] = px[c];
      sv[b * 4 + c] += px[c];
      snv[b * 4 + c] += n * px[c];
    }
  }
  if (!sampled) return { ...empty };

  // Windowed sums along the path (prefix sums), then a line fit per station and side.
  const K = Math.max(2, Math.ceil(r + input.distance));
  const prefix = (arr: Float64Array, stride: number) => {
    const out = new Float64Array(arr.length + stride);
    for (let i = 0; i < arr.length; i++) out[i + stride] = out[i] + arr[i];
    return out;
  };
  // Prefix over stations for each (side[, channel]) lane: lanes are interleaved, so stride = lanes.
  const pc = prefix(cnt, 2);
  const pn = prefix(sn, 2);
  const pnn = prefix(snn, 2);
  const pv = prefix(sv, 8);
  const pnv = prefix(snv, 8);
  const fitValid = new Uint8Array(J * 2);
  const fitMeanN = new Float64Array(J * 2);
  const fitA = new Float64Array(J * 2 * 4);
  const fitB = new Float64Array(J * 2 * 4);
  for (let j = 0; j < J; j++) {
    const lo = Math.max(0, j - K);
    const hi = Math.min(J - 1, j + K) + 1;
    for (let side = 0; side < 2; side++) {
      const N = pc[hi * 2 + side] - pc[lo * 2 + side];
      if (N <= 0) continue;
      const b = j * 2 + side;
      fitValid[b] = 1;
      const meanN = (pn[hi * 2 + side] - pn[lo * 2 + side]) / N;
      const varN = (pnn[hi * 2 + side] - pnn[lo * 2 + side]) / N - meanN * meanN;
      fitMeanN[b] = meanN;
      for (let c = 0; c < 4; c++) {
        const lane = side * 4 + c;
        const meanV = (pv[hi * 8 + lane] - pv[lo * 8 + lane]) / N;
        const meanNV = (pnv[hi * 8 + lane] - pnv[lo * 8 + lane]) / N;
        // A slope needs the band to span some width; a 1 px band only gives a level.
        const slope = N >= 3 && varN > 0.2 ? (meanNV - meanN * meanV) / varN : 0;
        fitB[b * 4 + c] = slope;
        fitA[b * 4 + c] = meanV - slope * meanN;
      }
    }
  }
  const fit = (j: number, side: number, c: number, n: number) => fitA[(j * 2 + side) * 4 + c] + fitB[(j * 2 + side) * 4 + c] * n;

  // 4. Grain: residuals of the band from its side's fit, their RMS along the path, and band pixels per station.
  const residual = new Float64Array(count * 3);
  const sq = new Float64Array(J);
  const sqCnt = new Float64Array(J);
  const perStation = new Int32Array(J + 1);
  for (let i = 0; i < count; i++) {
    const side = sideOf[i];
    if (side < 0) continue;
    const j = station(PS[i]);
    perStation[j + 1]++;
    for (let c = 0; c < 3; c++) {
      const res = values[i * 4 + c] - fit(j, side, c, PN[i]);
      residual[i * 3 + c] = res;
      sq[j] += res * res;
    }
    sqCnt[j] += 3;
  }
  for (let j = 0; j < J; j++) perStation[j + 1] += perStation[j];
  const bandAt = new Int32Array(sampled);
  {
    const fillAt = perStation.slice(0, J);
    for (let i = 0; i < count; i++) if (sideOf[i] >= 0) bandAt[fillAt[station(PS[i])]++] = i;
  }
  const psq = prefix(sq, 1);
  const psqCnt = prefix(sqCnt, 1);
  const grainAt = new Float64Array(J);
  let grainSum = 0;
  for (let j = 0; j < J; j++) {
    const lo = Math.max(0, j - K);
    const hi = Math.min(J - 1, j + K) + 1;
    const n = psqCnt[hi] - psqCnt[lo];
    grainAt[j] = n > 0 ? Math.sqrt((psq[hi] - psq[lo]) / n) : 0;
    grainSum += grainAt[j];
  }

  // 3 + 5. Rebuild the corridor and blend it over the target.
  const seed = (input.seed ?? 0) | 0;
  const rng = mulberry32(hash2(seed, 0x51ed));
  const seam = Math.max(0.75, 0.25 * r);
  const shift = 2 * inner; // translating the corridor by its own width lands it in a band
  const outX: number[] = [];
  const outY: number[] = [];
  const outRGBA: number[] = [];
  let bx0 = Infinity;
  let by0 = Infinity;
  let bx1 = -Infinity;
  let by1 = -Infinity;
  const base = new Float64Array(4);
  const synth = new Float64Array(4);
  const noise = input.noise;
  for (let i = 0; i < count; i++) {
    const n = PN[i];
    const edge = Math.min(1, Math.max(0, r + 0.5 - Math.abs(n)));
    const cap = Math.min(1, Math.max(0, 1.5 - PO[i]));
    let w = edge * cap;
    if (w <= 0) continue;
    const x = PX[i];
    const y = PY[i];
    if (input.coverage) w *= Math.min(1, Math.max(0, input.coverage(x, y)));
    if (w <= 0) continue;
    const j = station(PS[i]);
    const hasR = fitValid[j * 2] === 1; // right side (n < 0)
    const hasL = fitValid[j * 2 + 1] === 1; // left side (n > 0)
    if (!hasR && !hasL) continue;
    for (let c = 0; c < 4; c++) {
      if (hasR && hasL) {
        if (input.blendMode === 'cross-fade') {
          const nR = fitMeanN[j * 2];
          const nL = fitMeanN[j * 2 + 1];
          const vR = fit(j, 0, c, nR);
          const vL = fit(j, 1, c, nL);
          const t = nL - nR > 1e-9 ? Math.min(1, Math.max(0, (n - nR) / (nL - nR))) : 0.5;
          synth[c] = vR + (vL - vR) * t;
        } else {
          const eR = clamp255(fit(j, 0, c, n));
          const eL = clamp255(fit(j, 1, c, n));
          const u = Math.min(1, Math.max(0, (n + seam) / (2 * seam)));
          const k = u * u * (3 - 2 * u);
          synth[c] = eR + (eL - eR) * k;
        }
      } else {
        synth[c] = fit(j, hasL ? 1 : 0, c, n);
      }
    }
    // Grain from a band pixel: the strip beside the corridor (side and a jitter along the path chosen per 16 px), else a random one nearby.
    if (noise > 0 && grainAt[j] > 0 && grainAt[j] >= input.noiseThreshold) {
      const chunk = Math.floor(PS[i] / 16);
      const h = hash2(seed, chunk);
      let side = h & 1;
      if (!fitValid[j * 2 + side]) side = 1 - side;
      const jitter = (((h >>> 1) % 17) - 8) | 0;
      const sign = side === 1 ? 1 : -1;
      const nx = -ty[j];
      const ny = tx[j];
      const sx = Math.floor(x + 0.5 + nx * shift * sign + tx[j] * jitter);
      const sy = Math.floor(y + 0.5 + ny * shift * sign + ty[j] * jitter);
      let src = sx >= 0 && sy >= 0 && sx < W && sy < H ? slotOf.get(sy * W + sx) : undefined;
      if (src === undefined || sideOf[src] < 0) {
        src = undefined;
        for (let attempt = 0; attempt < 8 && src === undefined; attempt++) {
          const js = Math.min(J - 1, Math.max(0, j + Math.round((rng() * 2 - 1) * K)));
          const from = perStation[js];
          const to = perStation[js + 1];
          if (to > from) src = bandAt[from + Math.floor(rng() * (to - from))];
        }
      }
      if (src !== undefined) for (let c = 0; c < 3; c++) synth[c] += residual[src * 3 + c] * noise;
    }
    for (let c = 0; c < 4; c++) synth[c] = clamp255(synth[c]);
    input.base(x, y, base);
    let o0: number;
    let o1: number;
    let o2: number;
    let o3: number;
    if (input.lockAlpha) {
      o0 = base[0] + (synth[0] - base[0]) * w;
      o1 = base[1] + (synth[1] - base[1]) * w;
      o2 = base[2] + (synth[2] - base[2]) * w;
      o3 = base[3];
    } else {
      // Mix premultiplied, so a transparent target (an empty retouch layer) gets no dark fringe.
      o3 = base[3] + (synth[3] - base[3]) * w;
      if (o3 <= 0) {
        o0 = o1 = o2 = o3 = 0;
      } else {
        const kb = (base[3] * (1 - w)) / o3;
        const ks = (synth[3] * w) / o3;
        o0 = base[0] * kb + synth[0] * ks;
        o1 = base[1] * kb + synth[1] * ks;
        o2 = base[2] * kb + synth[2] * ks;
      }
    }
    const r0 = Math.round(clamp255(o0));
    const r1 = Math.round(clamp255(o1));
    const r2 = Math.round(clamp255(o2));
    const r3 = Math.round(clamp255(o3));
    if (r0 === Math.round(base[0]) && r1 === Math.round(base[1]) && r2 === Math.round(base[2]) && r3 === Math.round(base[3])) continue;
    outX.push(x);
    outY.push(y);
    outRGBA.push(r0, r1, r2, r3);
    if (x < bx0) bx0 = x;
    if (y < by0) by0 = y;
    if (x > bx1) bx1 = x;
    if (y > by1) by1 = y;
  }
  const changed = outX.length;
  return {
    xs: Int32Array.from(outX),
    ys: Int32Array.from(outY),
    rgba: Uint8ClampedArray.from(outRGBA),
    count: changed,
    bounds: changed ? { x: bx0, y: by0, width: bx1 - bx0 + 1, height: by1 - by0 + 1 } : null,
    sampled,
    grain: Math.round((grainSum / J) * 100) / 100,
  };
}
