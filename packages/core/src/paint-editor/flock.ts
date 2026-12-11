/**
 * Flocked velvet (#1083): a matte pile of tiny fibres that lies the way each stroke went, lit by
 * the lighting pass with the view tilt. Face-on it reads deep and matte; as the light or the view
 * tilts a soft sheen sweeps across it, and pile laid in different directions catches the light
 * differently (lighter seen along the pile, darker against it).
 *
 * The flock channel (`ThickChannels.flock`, 4 channels) holds, per layer pixel:
 * - R: how much flock covers it (0..255),
 * - G, B: the pile direction in the layer, x and y (0..255 → -1..1, y down),
 * - A: the pile length (high 4 bits) and sheen (low 4 bits). Packed, so a new stroke replaces them
 *   where it covers at least half the pixel; they are never averaged.
 *
 * It is laid with the film channel (the `FilmBuffer` that lays glitter), so every engine that lays
 * glitter but vortex lays flock, and it is saved, moved, warped and erased with the layer.
 */
import { TiledSurface } from '../raster/surface';
import type { FlockSettings } from './brush-model';
import { hash2 } from './noise';

/** Size of the patches (px) in which crushed velvet's pile direction varies smoothly. */
export const FLOCK_CRUSH_CELL = 9;
/** How far crushed velvet's pile turns at most (radians), at `crush` 1. */
export const FLOCK_CRUSH_TURN = Math.PI * 0.8;

export function emptyFlock(): TiledSurface {
  return new TiledSurface(4, new Map(), 0);
}

/** The packed A byte for a brush's flock: pile length in the high 4 bits, sheen in the low 4. */
export function flockPileByte(f: FlockSettings): number {
  return (Math.round(f.pile * 15) << 4) | Math.round(f.sheen * 15);
}

/**
 * The pile direction (a unit vector in the layer, y down) a dab travelling at `direction` (radians
 * counter-clockwise with y up, as dabs give it) lays at layer pixel `(lx, ly)`, turned in patches by
 * `crush` (0..1).
 */
export function flockDirection(direction: number, crush: number, lx: number, ly: number): [number, number] {
  let a = direction;
  if (crush > 0) a += crush * FLOCK_CRUSH_TURN * (crushNoise(lx, ly) * 2 - 1);
  return [Math.cos(a), -Math.sin(a)];
}

/** Smooth value noise (0..1) over `FLOCK_CRUSH_CELL` cells: hashed corners blended with smoothstep. */
export function crushNoise(lx: number, ly: number): number {
  const u = (lx + 0.5) / FLOCK_CRUSH_CELL;
  const v = (ly + 0.5) / FLOCK_CRUSH_CELL;
  const cx = Math.floor(u);
  const cy = Math.floor(v);
  const fx = u - cx;
  const fy = v - cy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const h00 = hash2(cx, cy, 0xf10c);
  const h10 = hash2(cx + 1, cy, 0xf10c);
  const h01 = hash2(cx, cy + 1, 0xf10c);
  const h11 = hash2(cx + 1, cy + 1, 0xf10c);
  const top = h00 + (h10 - h00) * sx;
  const bottom = h01 + (h11 - h01) * sx;
  return top + (bottom - top) * sy;
}

/**
 * Lays flock with coverage `c` (0..1) into the 4-channel tile `t` at byte index `i`: the amount rises
 * toward full, the direction turns toward `(dx, dy)` by this stroke's share of the result, and the
 * packed pile byte is replaced where this stroke's share is at least half.
 */
export function layFlockPixel(t: Uint8ClampedArray, i: number, c: number, dx: number, dy: number, pileByte: number): void {
  const prev = t[i] / 255;
  const next = prev + c * (1 - prev);
  const w = next > 0 ? c / next : 1;
  let x = dx;
  let y = dy;
  if (prev > 0) {
    x = (t[i + 1] / 127.5 - 1) * (1 - w) + dx * w;
    y = (t[i + 2] / 127.5 - 1) * (1 - w) + dy * w;
    const l = Math.hypot(x, y);
    if (l < 1e-6) {
      x = dx;
      y = dy;
    } else {
      x /= l;
      y /= l;
    }
  }
  t[i] = Math.round(next * 255);
  t[i + 1] = Math.round((x * 0.5 + 0.5) * 255);
  t[i + 2] = Math.round((y * 0.5 + 0.5) * 255);
  if (prev <= 0 || w >= 0.5) t[i + 3] = pileByte;
}

/** Takes flock away with coverage `c` (0..1) at byte index `i` of `t`. */
export function eraseFlockPixel(t: Uint8ClampedArray, i: number, c: number): void {
  const a = Math.round(t[i] * (1 - c));
  if (a <= 0) {
    t[i] = 0;
    t[i + 1] = 0;
    t[i + 2] = 0;
    t[i + 3] = 0;
  } else t[i] = a;
}

/**
 * The velvet look of flock byte data `fl` at index `i` (layer pixel `(px, py)` for the grain), on a
 * surface with normal `n`, seen along `v` with half vector `h` (unit vectors). Returns the factor the
 * paint's colour takes (`tone`, its matte depth, along/against the pile, and fuzz) and the sheen's
 * strength (0..~1) that adds a soft, paint-tinted highlight.
 */
export function velvetShade(
  fl: Uint8ClampedArray,
  i: number,
  px: number,
  py: number,
  nx: number,
  ny: number,
  nz: number,
  vx: number,
  vy: number,
  vz: number,
  hx: number,
  hy: number,
  hz: number,
): { tone: number; sheen: number } {
  let tx = fl[i + 1] / 127.5 - 1;
  let ty = fl[i + 2] / 127.5 - 1;
  const tl = Math.hypot(tx, ty);
  if (tl > 1e-6) {
    tx /= tl;
    ty /= tl;
  } else {
    tx = 0;
    ty = 0;
  }
  const pile = (fl[i + 3] >> 4) / 15;
  const sheenS = (fl[i + 3] & 15) / 15;
  // The fibres lean from the surface normal toward the pile direction; longer pile lies flatter.
  const lean = 0.45 + 0.65 * pile;
  const s = Math.sin(lean);
  const c = Math.cos(lean);
  let fx = tx * s + nx * c;
  let fy = ty * s + ny * c;
  let fz = nz * c;
  const fl2 = Math.hypot(fx, fy, fz);
  fx /= fl2;
  fy /= fl2;
  fz /= fl2;
  // A fibre shines where it lies across the half vector (a hair highlight), widest for long pile.
  const fh = fx * hx + fy * hy + fz * hz;
  const across = Math.sqrt(Math.max(0, 1 - fh * fh));
  const sheen = Math.pow(across, 4 + 26 * (1 - pile)) * sheenS;
  // Seen against the pile (looking at the fibre tips) velvet is dark; along it, its sides are lit.
  const fv = fx * vx + fy * vy + fz * vz;
  const fuzz = 1 + (hash2(px, py, 0xf1c) - 0.5) * (0.14 + 0.16 * pile);
  const tone = (0.5 + 0.55 * (1 - fv)) * fuzz;
  return { tone, sheen };
}
