/**
 * Infection paint (#831): paint that spreads through paint that is already there. A stroke laid
 * with an `infection` brush starts an outbreak at its pen path; as the infection clock runs
 * (`advanceInfection`), a front moves out from there at `rate` px per simulated second, but only
 * through connected paint on the stroke's layer (it reaches `jump` px over bare canvas, so it crosses
 * gaps up to twice that wide), and every
 * paint pixel it reaches shifts toward the stroke's colour by `strength`. Bare canvas is a
 * firebreak. The front stops at `reach` px, or when it is cured (`cureInfection`, one undo step).
 *
 * Distances are integer chamfer distances (3 for a step along a row or column, 4 for a diagonal),
 * so every implementation reaches the same pixels. Each tick recolours the pixels whose distance
 * from the path falls between the last reach and the new one, so a pixel is recoloured once, and
 * paint laid later behind the front stays as it is. Ticks are not undo steps.
 *
 * `chaos` makes it grow like a living culture rather than a flood: every pixel gets a seeded cost
 * (`infectionCost`, value noise in document pixels on the stroke's seed) that a step into it adds,
 * and the front moves by the cheapest path, so it runs ahead in fingers down cheap paint and
 * branches round dear patches; ragged patches it passes hold out a while (`infectionHold`) and are
 * caught later, so caught paint is mottled before it is covered. `rate` is then the pace of
 * the fingers through the cheapest paint; dear paint takes up to `1 + floor(chaos × CHAOS_COST) / 3`
 * times as long. Which paint can be caught is still decided by plain chamfer distance (within
 * `reach`), and the outbreak runs on after its fingers reach `reach` (`infectionEnd`) until every
 * pocket is caught, so in the end it catches exactly what it would with no chaos.
 *
 * This module is pure pixels and state; it imports nothing from the stroke or brush modules (it is
 * read by the brush model).
 */

import { hash2 } from '../paint/rand';

/** The engines whose strokes can infect (the dry mark engines, as for undead paint). */
export const INFECTION_ENGINES = ['dab', 'mixer', 'impasto', 'particle', 'bristle'] as const;

/** At most this many outbreaks are watched on a painting; later strokes start none. */
export const MAX_INFECTIONS = 32;

/** The most simulated seconds one `advanceInfection` call moves the clock. */
export const MAX_INFECTION_ADVANCE = 120;

/** At most this many points of a stroke's path seed its outbreak (evenly spaced along it). */
export const MAX_INFECTION_SEEDS = 256;

/** A pixel is paint (something to spread through) at this alpha or more. */
export const INFECTION_ALPHA = 16;

/** A brush's infection settings (engine form, every field present). */
export interface InfectionSettings {
  /** How fast the front moves through paint, px per simulated second, 1..60. */
  rate: number;
  /** How far the front reaches over bare canvas from paint, px, 0..12: it crosses gaps up to twice this wide. */
  jump: number;
  /** How far infected paint shifts toward the stroke's colour, 0..1. */
  strength: number;
  /** How far from the stroke's path the front goes before it stops, px, 8..1000. */
  reach: number;
  /** How unevenly it grows, 0..1: 0 a smooth even front, 1 fingers, branches and late pockets. */
  chaos: number;
}

export const DEFAULT_INFECTION: Readonly<InfectionSettings> = { rate: 8, jump: 2, strength: 0.75, reach: 300, chaos: 0.5 };

/** The most a pixel adds to the cost of a step into it, at `chaos` 1 (a plain step costs 3 or 4). */
export const CHAOS_COST = 24;

/** The longest a pixel holds out after the front reaches it, at `chaos` 1, in cost units (3 per px of front travel). */
export const CHAOS_HOLD = 240;

const round4 = (v: number) => Math.round(v * 10000) / 10000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Infection settings with every field in range (`fallback` fills the missing ones). */
export function normalizeInfection(input: unknown, fallback: InfectionSettings = DEFAULT_INFECTION): InfectionSettings {
  const i = (input && typeof input === 'object' ? input : {}) as Partial<InfectionSettings>;
  return {
    rate: round4(clamp(num(i.rate, fallback.rate), 1, 60)),
    jump: Math.round(clamp(num(i.jump, fallback.jump), 0, 12)),
    strength: round4(clamp(num(i.strength, fallback.strength), 0, 1)),
    reach: Math.round(clamp(num(i.reach, fallback.reach), 8, 1000)),
    chaos: round4(clamp(num(i.chaos, fallback.chaos), 0, 1)),
  };
}

/** One watched outbreak. */
export interface InfectionEntry {
  /** `i1`, `i2`, … */
  id: string;
  /** The recorded stroke that started it (its colour and settings). */
  strokeId: string;
  layerId: string;
  /** Where it starts: whole document pixels along the stroke's path. */
  seeds: Array<[number, number]>;
  /** When it started, on the infection clock. */
  born: number;
  /** How far the front has gone, px. */
  reached: number;
  /** How many pixels it has recoloured. */
  infected: number;
}

/** The document's infection clock and the outbreaks it watches. */
export interface InfectionState {
  /** Simulated seconds the infection clock has run. */
  clock: number;
  /** The number of the next id. */
  next: number;
  /** The watched outbreaks, in the order they started. */
  entries: InfectionEntry[];
}

/** The seeds of a stroke's outbreak: its points as whole pixels, without repeats, at most `MAX_INFECTION_SEEDS`. */
export function infectionSeeds(points: readonly { x: number; y: number }[]): Array<[number, number]> {
  const all: Array<[number, number]> = [];
  const seen = new Set<string>();
  for (const p of points) {
    const x = Math.round(p.x) || 0;
    const y = Math.round(p.y) || 0;
    const k = `${x},${y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    all.push([x, y]);
  }
  if (all.length <= MAX_INFECTION_SEEDS) return all;
  const out: Array<[number, number]> = [];
  for (let i = 0; i < MAX_INFECTION_SEEDS; i++) out.push(all[Math.floor((i * (all.length - 1)) / (MAX_INFECTION_SEEDS - 1))]);
  return out;
}

/**
 * How far the front of an outbreak goes before it is spent, px of cheap paint: `reach`, and with
 * `chaos` far enough on that the dearest, longest-holding paint within `reach` is caught too
 * (`(reach × (3 + floor(chaos × CHAOS_COST)) + floor(chaos × CHAOS_HOLD)) / 3`, rounded up to 4 places).
 */
export function infectionEnd(s: InfectionSettings): number {
  if (s.chaos <= 0) return s.reach;
  const limit = s.reach * (3 + Math.floor(s.chaos * CHAOS_COST)) + Math.floor(s.chaos * CHAOS_HOLD);
  return Math.ceil((limit * 10000) / 3) / 10000;
}

/** How far the front of an outbreak has gone at `clock`: `rate` px a second since it started, at most `infectionEnd`. */
export function infectionReach(s: InfectionSettings, born: number, clock: number): number {
  return Math.min(infectionEnd(s), round4(s.rate * Math.max(0, clock - born)));
}

/** The chamfer distance (or arrival cost) limit, 3 per px, of a reach in px. */
export const infectionLimit = (reached: number): number => Math.floor(reached * 3 + 1e-6);

/** Lattice value (0..255) of a noise grid at whole cell (cx, cy). */
const lattice = (cx: number, cy: number, salt: number): number => Math.floor(hash2(cx, cy, salt) * 256);

/** Bilinear value noise in 0..1 with cells `c` px wide, at document pixel (x, y). */
function valueNoise(x: number, y: number, c: number, salt: number): number {
  const cx = Math.floor(x / c);
  const cy = Math.floor(y / c);
  const fx = x - cx * c;
  const fy = y - cy * c;
  const v = lattice(cx, cy, salt) * (c - fx) * (c - fy) + lattice(cx + 1, cy, salt) * fx * (c - fy) + lattice(cx, cy + 1, salt) * (c - fx) * fy + lattice(cx + 1, cy + 1, salt) * fx * fy;
  return v / (255 * c * c);
}

/**
 * What a pixel at document (x, y) adds to the cost of a step into it, 0..floor(chaos × CHAOS_COST):
 * blotches (9 px cells) and veins (4 px cells) of value noise and a little grain, on `seed`, shaped
 * so most paint is cheap and dear patches are few.
 */
export function infectionCost(x: number, y: number, seed: number, chaos: number): number {
  if (chaos <= 0) return 0;
  const s = Math.imul(seed | 0, 3) | 0;
  // Veins: where value noise crosses its middle is cheap, so the front runs along a branching network.
  const vein = Math.abs(2 * (0.7 * valueNoise(x, y, 11, s + 1) + 0.3 * valueNoise(x, y, 5, s + 2)) - 1);
  const t = Math.min(1, vein * 2.5);
  return Math.floor(chaos * CHAOS_COST * t * t * (3 - 2 * t));
}

/**
 * How long a pixel at document (x, y) holds out after the front reaches it, 0..floor(chaos ×
 * CHAOS_HOLD) cost units: ragged patches (8 px cells with grain) that the front passes and catches
 * later, so caught paint is mottled for a while.
 */
export function infectionHold(x: number, y: number, seed: number, chaos: number): number {
  if (chaos <= 0) return 0;
  const s = Math.imul(seed | 0, 3) | 0;
  const n = 0.8 * valueNoise(x, y, 8, s + 3) + 0.2 * (lattice(x, y, s + 4) / 255);
  const t = Math.min(1, Math.max(0, (n - 0.35) / 0.3));
  return Math.floor(chaos * CHAOS_HOLD * t * t * (3 - 2 * t));
}

/** How an outbreak grows unevenly (`spreadInfection`'s `chaos` option). */
export interface InfectionChaos {
  /** 0..1 (`InfectionSettings.chaos`); 0 spreads evenly. */
  amount: number;
  /** The noise seed (the stroke's seed). */
  seed: number;
  /** The region's top left in document pixels, so the noise stays put whatever region is read. */
  x: number;
  y: number;
  /** Paint further than this plain chamfer distance from the seeds is never caught (`infectionLimit(reach)`). */
  reachLimit: number;
}

/**
 * Spreads an outbreak through `pixels` (straight RGBA, `width` × `height`, row-major), in place:
 * from `seeds` (pixel positions in the region), through paint pixels (alpha ≥ `INFECTION_ALPHA`)
 * and bare pixels within `jump` px of paint (Chebyshev), the paint pixels whose chamfer distance is above `fromLimit` and
 * at most `toLimit` shift toward `colour` by `strength`. With `chaos`, the distance is the
 * front's arrival cost (each step costs its chamfer step plus `infectionCost` of the pixel it
 * enters) plus how long the pixel holds out (`infectionHold`), and only paint within
 * `chaos.reachLimit` by plain chamfer distance is caught. Returns how many pixels it reached and the box (region pixels) of
 * those that changed, `null` when none did.
 */
export function spreadInfection(pixels: Uint8ClampedArray, width: number, height: number, seeds: readonly (readonly [number, number])[], jump: number, fromLimit: number, toLimit: number, colour: readonly [number, number, number], strength: number, chaos?: InfectionChaos): { reached: number; changed: { x: number; y: number; width: number; height: number } | null } {
  const n = width * height;
  if (n <= 0 || toLimit <= fromLimit) return { reached: 0, changed: null };
  const paint = new Uint8Array(n);
  for (let i = 0; i < n; i++) paint[i] = pixels[i * 4 + 3] >= INFECTION_ALPHA ? 1 : 0;
  // Passable: paint, or within `jump` px of paint (Chebyshev), so the front can cross small gaps.
  let pass = paint;
  if (jump > 0) {
    const rows = new Uint8Array(n);
    for (let y = 0; y < height; y++) {
      const o = y * width;
      let count = 0;
      for (let x = 0; x < Math.min(width, jump); x++) count += paint[o + x];
      for (let x = 0; x < width; x++) {
        if (x + jump < width) count += paint[o + x + jump];
        if (x - jump - 1 >= 0) count -= paint[o + x - jump - 1];
        rows[o + x] = count > 0 ? 1 : 0;
      }
    }
    pass = new Uint8Array(n);
    for (let x = 0; x < width; x++) {
      let count = 0;
      for (let y = 0; y < Math.min(height, jump); y++) count += rows[y * width + x];
      for (let y = 0; y < height; y++) {
        if (y + jump < height) count += rows[(y + jump) * width + x];
        if (y - jump - 1 >= 0) count -= rows[(y - jump - 1) * width + x];
        pass[y * width + x] = count > 0 ? 1 : 0;
      }
    }
  }
  const wild = !!chaos && chaos.amount > 0;
  // Which paint may be caught at all: within the reach by plain chamfer distance.
  const plain = wild ? chamfer(pass, width, height, seeds, chaos!.reachLimit, null) : null;
  let extra: Int32Array | null = null;
  let hold: Int32Array | null = null;
  if (wild) {
    extra = new Int32Array(n);
    hold = new Int32Array(n);
    for (let i = 0; i < n; i++) {
      if (!pass[i]) continue;
      const x = i % width;
      const y = (i - x) / width;
      extra[i] = infectionCost(chaos!.x + x, chaos!.y + y, chaos!.seed, chaos!.amount);
      if (paint[i]) hold[i] = infectionHold(chaos!.x + x, chaos!.y + y, chaos!.seed, chaos!.amount);
    }
  }
  let reached = 0;
  let cx0 = width;
  let cy0 = height;
  let cx1 = -1;
  let cy1 = -1;
  const [tr, tg, tb] = colour;
  chamfer(pass, width, height, seeds, toLimit, extra, (i, cost) => {
    // A pixel is caught when the front has reached it and it has held out its hold.
    const d = hold ? cost + hold[i] : cost;
    if (d <= fromLimit || d > toLimit || !paint[i] || (plain && plain[i] < 0)) return;
    const x = i % width;
    const y = (i - x) / width;
    const k = i * 4;
    const r = pixels[k];
    const g = pixels[k + 1];
    const bl = pixels[k + 2];
    pixels[k] = r + (tr - r) * strength;
    pixels[k + 1] = g + (tg - g) * strength;
    pixels[k + 2] = bl + (tb - bl) * strength;
    if (pixels[k] !== r || pixels[k + 1] !== g || pixels[k + 2] !== bl) {
      if (x < cx0) cx0 = x;
      if (x > cx1) cx1 = x;
      if (y < cy0) cy0 = y;
      if (y > cy1) cy1 = y;
    }
    reached++;
  });
  return { reached, changed: cx1 < 0 ? null : { x: cx0, y: cy0, width: cx1 - cx0 + 1, height: cy1 - cy0 + 1 } };
}

/**
 * Dijkstra over a bucket queue from `seeds` through `pass` pixels, integer costs 0..`limit`: a step
 * costs 3 along a row or column and 4 diagonally, plus `extra` of the pixel it enters. Calls
 * `visit` on each pixel as it settles (in cost order) and returns the costs (-1: beyond the limit
 * or unreachable).
 */
function chamfer(pass: Uint8Array, width: number, height: number, seeds: readonly (readonly [number, number])[], limit: number, extra: Int32Array | null, visit?: (i: number, d: number) => void): Int32Array {
  const dist = new Int32Array(width * height).fill(-1);
  const buckets: number[][] = [];
  for (let d = 0; d <= limit; d++) buckets.push([]);
  for (const [sx, sy] of seeds) {
    if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
    const i = sy * width + sx;
    if (!pass[i] || dist[i] === 0) continue;
    dist[i] = 0;
    buckets[0].push(i);
  }
  for (let d = 0; d <= limit; d++) {
    const bucket = buckets[d];
    for (let b = 0; b < bucket.length; b++) {
      const i = bucket[b];
      if (dist[i] !== d) continue;
      visit?.(i, d);
      const x = i % width;
      const y = (i - x) / width;
      for (let dy = -1; dy <= 1; dy++) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const j = ny * width + nx;
          if (!pass[j]) continue;
          const nd = d + (dx !== 0 && dy !== 0 ? 4 : 3) + (extra ? extra[j] : 0);
          if (nd > limit || (dist[j] >= 0 && dist[j] <= nd)) continue;
          dist[j] = nd;
          buckets[nd].push(j);
        }
      }
    }
  }
  return dist;
}

/** Infection state as saved (a copy). */
export function infectionStateToJSON(s: InfectionState): InfectionState {
  return { clock: s.clock, next: s.next, entries: s.entries.map((e) => ({ ...e, seeds: e.seeds.map(([x, y]) => [x, y] as [number, number]) })) };
}

/** Infection state read from JSON, or `null` when it is not one. */
export function infectionStateFromJSON(raw: unknown): InfectionState | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!finite(o.clock) || o.clock < 0 || !Number.isInteger(o.next) || (o.next as number) < 1 || !Array.isArray(o.entries)) return null;
  const entries: InfectionEntry[] = [];
  for (const r of o.entries as unknown[]) {
    if (entries.length >= MAX_INFECTIONS || !r || typeof r !== 'object') continue;
    const e = r as Record<string, unknown>;
    if (typeof e.id !== 'string' || typeof e.strokeId !== 'string' || typeof e.layerId !== 'string' || !Array.isArray(e.seeds) || !finite(e.born) || !finite(e.reached) || e.reached < 0 || !Number.isInteger(e.infected) || (e.infected as number) < 0) continue;
    const seeds: Array<[number, number]> = [];
    for (const s of e.seeds as unknown[]) {
      if (seeds.length >= MAX_INFECTION_SEEDS) break;
      if (Array.isArray(s) && s.length === 2 && Number.isInteger(s[0]) && Number.isInteger(s[1])) seeds.push([s[0] as number, s[1] as number]);
    }
    if (!seeds.length) continue;
    entries.push({ id: e.id, strokeId: e.strokeId, layerId: e.layerId, seeds, born: e.born, reached: e.reached, infected: e.infected as number });
  }
  return { clock: o.clock, next: o.next as number, entries };
}
