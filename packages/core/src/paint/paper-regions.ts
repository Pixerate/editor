/**
 * Paper regions: parts of the sheet with other properties than the rest of it. Wax rubbed on in
 * patches, gesso brushed on in bands, glue in specks, a patchwork of sized and unsized paper.
 * Each region is a generated pattern (a seed, never a bitmap) and the values it sets inside it:
 * absorption, permeability and roughness for wet media, grain depth for dry media, and optionally
 * a colour the paper takes there.
 *
 * Regions apply in order, each blending its values over what is beneath by its coverage at that
 * point, so a later region covers an earlier one. They are in document pixels, moved by the
 * paper's `offset` like the grain, so `extendCanvas` keeps them under the paint.
 *
 * Masks are quantized to 1/65536 (like the grain heights) so tiny floating-point differences
 * between implementations never reach the wet simulation.
 */

import { hash2 } from './rand';

export type PaperRegionPattern = 'patches' | 'bands' | 'speckle';

export const PAPER_REGION_PATTERNS: readonly PaperRegionPattern[] = ['patches', 'bands', 'speckle'];

/** Regions a paper holds at most. */
export const MAX_PAPER_REGIONS = 4;

/** The properties a region can set. */
export const PAPER_REGION_PROPERTIES = ['absorption', 'permeability', 'roughness', 'depth'] as const;
export type PaperRegionProperty = (typeof PAPER_REGION_PROPERTIES)[number];

export interface PaperRegion {
  /** `patches` (soft blobs), `bands` (brushed strokes across the sheet) or `speckle` (scattered dots). */
  pattern: PaperRegionPattern;
  /** Pattern seed: another seed gives other patches of the same kind. */
  seed: number;
  /** Feature size in document pixels: a patch's or band's width, a speck's spacing (8..4096). */
  scale: number;
  /** About how much of the sheet the region covers, 0..1. */
  coverage: number;
  /** How soft its edges are, 0 (crisp) .. 1 (feathered). */
  softness: number;
  /** Bands only: the direction the strokes run, degrees clockwise from horizontal (0..180). */
  angle: number;
  /** Wet media: absorption inside the region, 0..1 (missing: unchanged). */
  absorption?: number;
  /** Wet media: permeability inside the region, 0..1 (missing: unchanged). */
  permeability?: number;
  /** Wet media: roughness inside the region, 0..1 (missing: unchanged). */
  roughness?: number;
  /** Dry media: grain depth inside the region, 0..1 (missing: unchanged). */
  depth?: number;
  /** The paper's colour inside the region #rrggbb (missing: unchanged). */
  color?: string;
}

/** Defaults for a region's pattern fields. */
export const DEFAULT_PAPER_REGION: Readonly<Pick<PaperRegion, 'pattern' | 'seed' | 'scale' | 'coverage' | 'softness' | 'angle'>> = {
  pattern: 'patches',
  seed: 1,
  scale: 192,
  coverage: 0.4,
  softness: 0.25,
  angle: 0,
};

const HEX = /^#[0-9a-f]{6}$/i;
const unit = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : undefined);
const clampNum = (v: unknown, lo: number, hi: number, d: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

/** A region with every field in range, or `null` when it sets nothing. */
export function normalizePaperRegion(raw: unknown): PaperRegion | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const d = DEFAULT_PAPER_REGION;
  let angle = clampNum(r.angle, -3600, 3600, d.angle);
  angle = ((angle % 180) + 180) % 180;
  const out: PaperRegion = {
    pattern: PAPER_REGION_PATTERNS.includes(r.pattern as PaperRegionPattern) ? (r.pattern as PaperRegionPattern) : d.pattern,
    seed: typeof r.seed === 'number' && Number.isFinite(r.seed) ? Math.round(Math.abs(r.seed)) % 2147483647 : d.seed,
    scale: clampNum(r.scale, 8, 4096, d.scale),
    coverage: unit(r.coverage) ?? d.coverage,
    softness: unit(r.softness) ?? d.softness,
    angle,
  };
  let sets = false;
  for (const k of PAPER_REGION_PROPERTIES) {
    const v = unit(r[k]);
    if (v !== undefined) {
      out[k] = v;
      sets = true;
    }
  }
  if (typeof r.color === 'string' && HEX.test(r.color)) {
    out.color = r.color.toLowerCase();
    sets = true;
  }
  return sets ? out : null;
}

/** Up to `MAX_PAPER_REGIONS` regions, in order; ones that set nothing are dropped. */
export function normalizePaperRegions(raw: unknown): PaperRegion[] {
  if (!Array.isArray(raw)) return [];
  const out: PaperRegion[] = [];
  for (const r of raw) {
    const n = normalizePaperRegion(r);
    if (n) out.push(n);
    if (out.length === MAX_PAPER_REGIONS) break;
  }
  return out;
}

export function clonePaperRegions(regions: readonly PaperRegion[] | undefined): PaperRegion[] | undefined {
  return regions ? regions.map((r) => ({ ...r })) : undefined;
}

// ---------------------------------------------------------------------------
// Masks
// ---------------------------------------------------------------------------

/** Value noise at (x, y) in lattice units, 0..1, smoothstep between hashed lattice points. */
function valueNoise(x: number, y: number, salt: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(x0, y0, salt);
  const b = hash2(x0 + 1, y0, salt);
  const c = hash2(x0, y0 + 1, salt);
  const d = hash2(x0 + 1, y0 + 1, salt);
  const top = a + (b - a) * sx;
  const bot = c + (d - c) * sx;
  return top + (bot - top) * sy;
}

/** Three octaves of value noise, 0..1. */
function fbm(x: number, y: number, salt: number): number {
  return (valueNoise(x, y, salt) * 4 + valueNoise(x * 2, y * 2, salt + 7919) * 2 + valueNoise(x * 4, y * 4, salt + 15838)) / 7;
}

/**
 * The fbm level that about `coverage` of the sheet lies above, measured over many seeds (fbm
 * clusters around 0.5, so a straight `1 − coverage` would cover far too little or too much).
 * Index i is coverage i / 10.
 */
const FBM_LEVELS = [1, 0.684, 0.6249, 0.5791, 0.5384, 0.4998, 0.4608, 0.4199, 0.3741, 0.3148, 0] as const;

function levelFor(coverage: number): number {
  const t = Math.min(1, Math.max(0, coverage)) * 10;
  const i = Math.min(9, Math.floor(t));
  const f = t - i;
  return FBM_LEVELS[i] + (FBM_LEVELS[i + 1] - FBM_LEVELS[i]) * f;
}

function smoothstep(e0: number, e1: number, v: number): number {
  const t = Math.min(1, Math.max(0, (v - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

const quantize = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 65536) / 65536;

/** How much of `region` lies at document point (x, y) (offset already removed), 0..1. */
export function paperRegionMask(region: PaperRegion, x: number, y: number): number {
  const s = region.scale;
  const salt = (region.seed * 31 + 17) | 0;
  if (region.coverage <= 0) return 0;
  if (region.coverage >= 1) return 1;
  if (region.pattern === 'speckle') {
    // One speck per cell of side `scale`, present with probability `coverage`, at a random spot.
    const u = x / s;
    const v = y / s;
    const cx = Math.floor(u);
    const cy = Math.floor(v);
    let best = 0;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const gx = cx + i;
        const gy = cy + j;
        if (hash2(gx, gy, salt) >= region.coverage) continue;
        const px = gx + 0.2 + 0.6 * hash2(gx, gy, salt + 1);
        const py = gy + 0.2 + 0.6 * hash2(gx, gy, salt + 2);
        const rad = 0.15 + 0.2 * hash2(gx, gy, salt + 3);
        const dx = u - px;
        const dy = v - py;
        const dist = Math.sqrt(dx * dx + dy * dy);
        const soft = 0.02 + 0.3 * region.softness * rad;
        const m = 1 - smoothstep(rad - soft, rad + soft, dist);
        if (m > best) best = m;
      }
    }
    return quantize(best);
  }
  let n: number;
  if (region.pattern === 'bands') {
    // Strokes along `angle`: noise stretched 6× along the stroke, with a slow wobble across it.
    const a = (region.angle * Math.PI) / 180;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const along = (x * ca + y * sa) / s;
    const across = (-x * sa + y * ca) / s;
    const wobble = (valueNoise(along / 3, across / 3, salt + 101) - 0.5) * 0.8;
    n = fbm(along / 6, across + wobble, salt);
  } else {
    n = fbm(x / s, y / s, salt);
  }
  const level = levelFor(region.coverage);
  const soft = 0.004 + 0.08 * region.softness;
  return quantize(smoothstep(level - soft, level + soft, n));
}

/** `a` to `b` by `m`, exact at both ends (so a fully covered point takes the region's value). */
const mix = (a: number, b: number, m: number) => a * (1 - m) + b * m;

/** A paper's values at one point. */
export interface PaperPointValues {
  absorption: number;
  permeability: number;
  roughness: number;
  depth: number;
  /** sRGB bytes. */
  color: [number, number, number];
}

/** The base values regions blend over. */
export interface PaperRegionBase {
  absorption: number;
  permeability: number;
  roughness: number;
  depth: number;
  color: string;
  regions?: readonly PaperRegion[];
  offset?: { x: number; y: number };
}

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/**
 * A paper's regions, ready to evaluate. `empty` when there are none, so callers can skip per-point
 * work entirely.
 */
export class PaperRegionField {
  readonly regions: readonly PaperRegion[];
  readonly empty: boolean;
  private readonly ox: number;
  private readonly oy: number;
  private readonly colors: ([number, number, number] | null)[];
  private readonly baseColor: [number, number, number];

  constructor(readonly base: PaperRegionBase) {
    this.regions = base.regions ?? [];
    this.empty = this.regions.length === 0;
    this.ox = base.offset?.x ?? 0;
    this.oy = base.offset?.y ?? 0;
    this.colors = this.regions.map((r) => (r.color ? hexRgb(r.color) : null));
    this.baseColor = hexRgb(base.color);
  }

  /** Each region's mask at document point (x, y), in order. */
  masks(x: number, y: number): number[] {
    const px = x - this.ox;
    const py = y - this.oy;
    return this.regions.map((r) => paperRegionMask(r, px, py));
  }

  /** Whether any region sets `property`. */
  sets(property: PaperRegionProperty | 'color'): boolean {
    return this.regions.some((r) => r[property] !== undefined);
  }

  /** Absorption, permeability and roughness at document point (x, y). */
  wet(x: number, y: number): { absorption: number; permeability: number; roughness: number } {
    const b = this.base;
    let a = b.absorption;
    let p = b.permeability;
    let r = b.roughness;
    const px = x - this.ox;
    const py = y - this.oy;
    for (const g of this.regions) {
      if (g.absorption === undefined && g.permeability === undefined && g.roughness === undefined) continue;
      const m = paperRegionMask(g, px, py);
      if (m <= 0) continue;
      if (g.absorption !== undefined) a = mix(a, g.absorption, m);
      if (g.permeability !== undefined) p = mix(p, g.permeability, m);
      if (g.roughness !== undefined) r = mix(r, g.roughness, m);
    }
    return { absorption: a, permeability: p, roughness: r };
  }

  /** Grain depth at document point (x, y): only the regions that set it are evaluated. */
  depth(x: number, y: number): number {
    let d = this.base.depth;
    const px = x - this.ox;
    const py = y - this.oy;
    for (const r of this.regions) {
      if (r.depth === undefined) continue;
      const m = paperRegionMask(r, px, py);
      if (m > 0) d = mix(d, r.depth, m);
    }
    return d;
  }

  /** The paper's values at document point (x, y). */
  at(x: number, y: number): PaperPointValues {
    const b = this.base;
    const out: PaperPointValues = { absorption: b.absorption, permeability: b.permeability, roughness: b.roughness, depth: b.depth, color: [...this.baseColor] };
    if (this.empty) return out;
    const px = x - this.ox;
    const py = y - this.oy;
    for (let i = 0; i < this.regions.length; i++) {
      const r = this.regions[i];
      const m = paperRegionMask(r, px, py);
      if (m <= 0) continue;
      if (r.absorption !== undefined) out.absorption = mix(out.absorption, r.absorption, m);
      if (r.permeability !== undefined) out.permeability = mix(out.permeability, r.permeability, m);
      if (r.roughness !== undefined) out.roughness = mix(out.roughness, r.roughness, m);
      if (r.depth !== undefined) out.depth = mix(out.depth, r.depth, m);
      const c = this.colors[i];
      if (c) for (let k = 0; k < 3; k++) out.color[k] = mix(out.color[k], c[k], m);
    }
    return out;
  }
}
