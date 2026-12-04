/**
 * Deposit rules (#964): a surface that takes paint unevenly. When a dry mark stroke is laid on a
 * ground with `deposit` settings, what the stroke changed on each pixel is scaled by a multiplier
 * map (`pattern`: patchy `noise`, straight `bands` or `rings` round the centre, from `low` up to
 * full), and with `repel` the ground refuses thin paint: where the stroke laid less than `repel`,
 * the paint beads up into droplets of about `bead` px and lifts off between them.
 *
 * The rule is recorded with the stroke and applied when it is committed, so a replay lays the same
 * paint on whatever surface is set by then. Everything is doubles with + − × ÷, `floor` and
 * `dsincos`, then `Math.round` to 8 bits, so the Swift port matches exactly.
 */

import { dsincos } from '../paint/wet/flow';
import { hash2 } from '../paint/rand';
import { TILE, TiledSurface, finishTile, tileCoord, type Tile, type TileKey } from '../raster/surface';

export type SurfaceDepositPattern = 'even' | 'noise' | 'bands' | 'rings';

export const SURFACE_DEPOSIT_PATTERNS: readonly SurfaceDepositPattern[] = ['even', 'noise', 'bands', 'rings'];

/** How a surface takes the paint laid on it (`settings.deposit`). */
export interface SurfaceDeposit {
  /** The multiplier map: `even` (none), `noise` (patches), `bands` (stripes across `angle`) or `rings` (round the canvas centre). Default `noise`. */
  pattern: SurfaceDepositPattern;
  /** The share of the paint the thinnest parts of the map take (0..1, default 0.4; 1: the map does nothing). */
  low: number;
  /** The map's feature size in px: patch size, stripe or ring spacing (4..2048, default 64). */
  scale: number;
  /** `bands`: the stripes' direction in degrees (-180..180, default 0: vertical stripes). */
  angle: number;
  /** Paint thinner than this (0..1 of full strength) beads up and partly lifts (default 0: no repel). */
  repel: number;
  /** The size of the beads in px (1..64, default 4). */
  bead: number;
  /** Seed of the noise map and the beads (an integer, default 1). */
  seed: number;
}

export const DEFAULT_SURFACE_DEPOSIT: Readonly<SurfaceDeposit> = { pattern: 'noise', low: 0.4, scale: 64, angle: 0, repel: 0, bead: 4, seed: 1 };

const inRange = (v: unknown, lo: number, hi: number): v is number => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

/** Deposit settings with defaults filled in, or the first problem as a message that says how to fix it. */
export function normalizeSurfaceDeposit(raw: Partial<SurfaceDeposit>): { deposit: SurfaceDeposit } | { error: string } {
  const d = { ...DEFAULT_SURFACE_DEPOSIT, ...raw };
  if (!SURFACE_DEPOSIT_PATTERNS.includes(d.pattern)) return { error: `deposit: pattern ${JSON.stringify(d.pattern)} is not one of ${SURFACE_DEPOSIT_PATTERNS.join(', ')}.` };
  if (!inRange(d.low, 0, 1)) return { error: `deposit: low ${d.low} is out of range; use 0..1.` };
  if (!inRange(d.scale, 4, 2048)) return { error: `deposit: scale ${d.scale} is out of range; use 4..2048 px.` };
  if (!inRange(d.angle, -180, 180)) return { error: `deposit: angle ${d.angle} is out of range; use -180..180 degrees.` };
  if (!inRange(d.repel, 0, 1)) return { error: `deposit: repel ${d.repel} is out of range; use 0..1.` };
  if (!inRange(d.bead, 1, 64)) return { error: `deposit: bead ${d.bead} is out of range; use 1..64 px.` };
  if (!(Number.isInteger(d.seed) && Math.abs(d.seed) <= 2147483647)) return { error: `deposit: seed ${d.seed} must be a whole number.` };
  return { deposit: { pattern: d.pattern, low: d.low, scale: d.scale, angle: d.angle, repel: d.repel, bead: d.bead, seed: d.seed } };
}

/** Whether a deposit rule changes nothing. */
export function depositIsNeutral(d: SurfaceDeposit): boolean {
  return (d.pattern === 'even' || d.low === 1) && d.repel === 0;
}

/**
 * Whether a deposit rule acts on strokes of a brush with `engine`: dry mark strokes (dab, mixer,
 * particle and bristle engines), not wet paint, tools, impasto, stickers, antimatter, scrapers or vortices.
 */
export function depositTakes(brush: { engine: string }): boolean {
  return brush.engine === 'dab' || brush.engine === 'mixer' || brush.engine === 'particle' || brush.engine === 'bristle';
}

const smooth = (t: number) => t * t * (3 - 2 * t);

/** Value noise in [0, 1) at (x, y) lattice cells. */
export function depositNoise(x: number, y: number, salt: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const tx = smooth(x - x0);
  const ty = smooth(y - y0);
  const a = hash2(x0, y0, salt);
  const b = hash2(x0 + 1, y0, salt);
  const c = hash2(x0, y0 + 1, salt);
  const e = hash2(x0 + 1, y0 + 1, salt);
  const top = a + (b - a) * tx;
  const bottom = c + (e - c) * tx;
  return top + (bottom - top) * ty;
}

/** The share of a stroke's change the map keeps at document pixel (x, y) on a `width` × `height` canvas. */
export function depositMultiplier(d: SurfaceDeposit, x: number, y: number, width: number, height: number): number {
  if (d.pattern === 'even' || d.low === 1) return 1;
  const px = x + 0.5;
  const py = y + 0.5;
  let v: number;
  if (d.pattern === 'noise') v = depositNoise(px / d.scale, py / d.scale, d.seed);
  else if (d.pattern === 'bands') {
    const [s, c] = dsincos((d.angle * Math.PI) / 180);
    const [w] = dsincos((2 * Math.PI * (px * c + py * s)) / d.scale);
    v = 0.5 + 0.5 * w;
  } else {
    const dx = px - width / 2;
    const dy = py - height / 2;
    const [w] = dsincos((2 * Math.PI * Math.sqrt(dx * dx + dy * dy)) / d.scale);
    v = 0.5 + 0.5 * w;
  }
  return d.low + (1 - d.low) * v;
}

/** Salt of the bead noise, apart from the map's. */
const BEAD_SALT = 0x5bd1e995;

/**
 * How much of a change of `load` (0..1, the largest channel change over 255) the ground keeps at
 * document pixel (x, y): the map's multiplier, or 0 where the paint is thinner than `repel` and the
 * pixel falls between beads. Beads cover the share `load × m / repel` of thin paint.
 */
export function depositKeep(d: SurfaceDeposit, x: number, y: number, load: number, width: number, height: number): number {
  const m = depositMultiplier(d, x, y, width, height);
  if (d.repel > 0) {
    const laid = load * m;
    if (laid < d.repel && depositNoise((x + 0.5) / d.bead, (y + 0.5) / d.bead, d.seed ^ BEAD_SALT) <= 1 - laid / d.repel) return 0;
  }
  return m;
}

const EMPTY = new Uint8ClampedArray(TILE * TILE * 4);

/**
 * `after` with each pixel's change from `before` scaled by what the ground keeps there
 * (`depositKeep`): the result lies `keep` of the way from before to after, in premultiplied colour.
 * Surfaces are straight-alpha RGBA in layer space; `offset` puts them in document space. Tiles with
 * high bit depth samples are left as painted.
 */
export function applySurfaceDeposit(
  d: SurfaceDeposit,
  before: TiledSurface,
  after: TiledSurface,
  offset: { x: number; y: number },
  width: number,
  height: number
): TiledSurface {
  if (depositIsNeutral(d) || before === after) return after;
  return scaleStrokeChange(before, after, (lx, ly, load) => depositKeep(d, lx + offset.x, ly + offset.y, load, width, height)).surface;
}

/** The layer-space tiles that differ between two surfaces. */
export function changedTileKeys(before: TiledSurface, after: TiledSurface): TileKey[] {
  const keys = new Set<TileKey>();
  for (const [k, t] of after.tiles) if (before.tiles.get(k) !== t) keys.add(k);
  for (const k of before.tiles.keys()) if (!after.tiles.has(k)) keys.add(k);
  return [...keys];
}

/**
 * `after` with each pixel's change from `before` scaled by `keepAt(x, y, load)` (layer px; `load`
 * 0..1 is the largest channel change over 255): the result lies `keep` of the way from before to
 * after, in premultiplied colour. Also returns the sums of `load` and of `load × keep` over the
 * changed pixels. Tiles with high bit depth samples are left as painted.
 */
export function scaleStrokeChange(before: TiledSurface, after: TiledSurface, keepAt: (x: number, y: number, load: number) => number): { surface: TiledSurface; load: number; kept: number } {
  const keys = changedTileKeys(before, after);
  let load = 0;
  let kept = 0;
  if (!keys.length) return { surface: after, load, kept };
  const tiles = new Map<TileKey, Tile>(after.tiles);
  let any = false;
  for (const key of keys) {
    const bt = before.tiles.get(key);
    const at = after.tiles.get(key);
    if (bt?.deep || at?.deep) continue;
    const b = bt?.data ?? EMPTY;
    const a = at?.data ?? EMPTY;
    const { tx, ty } = tileCoord(key);
    const ox = tx * TILE;
    const oy = ty * TILE;
    const out = new Uint8ClampedArray(a);
    let changed = false;
    for (let i = 0; i < out.length; i += 4) {
      const br = b[i], bg = b[i + 1], bb = b[i + 2], ba = b[i + 3];
      const ar = a[i], ag = a[i + 1], ab = a[i + 2], aa = a[i + 3];
      const delta = Math.max(Math.abs(ar - br), Math.abs(ag - bg), Math.abs(ab - bb), Math.abs(aa - ba));
      if (delta === 0) continue;
      const p = i >> 2;
      const keep = keepAt(ox + (p % TILE), oy + Math.floor(p / TILE), delta / 255);
      load += delta / 255;
      kept += (delta / 255) * Math.min(1, keep);
      if (keep >= 1) continue;
      const af = ba + (aa - ba) * keep;
      const alpha = Math.round(af);
      changed = true;
      if (alpha <= 0) {
        out[i] = out[i + 1] = out[i + 2] = out[i + 3] = 0;
        continue;
      }
      // Colour from the exact alpha, so a pure colour stays pure; clamped to 0..255 as stored.
      out[i] = Math.min(255, Math.round((br * ba + (ar * aa - br * ba) * keep) / af));
      out[i + 1] = Math.min(255, Math.round((bg * ba + (ag * aa - bg * ba) * keep) / af));
      out[i + 2] = Math.min(255, Math.round((bb * ba + (ab * aa - bb * ba) * keep) / af));
      out[i + 3] = alpha;
    }
    if (!changed) continue;
    any = true;
    const t = finishTile(out, 4, 0);
    if (t) tiles.set(key, t);
    else tiles.delete(key);
  }
  return { surface: any ? new TiledSurface(4, tiles, 0) : after, load, kept };
}
