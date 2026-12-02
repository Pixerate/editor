/**
 * Deposit-time surface rules (#964): a surface changes where paint lands. A `warp` bends every
 * stroke as it is laid (twist, pinch, bulge or wave), and `mirrors` add copies of every stroke on
 * top of the symmetry guide's, so a hall-of-mirrors ground works without the guides. Both shape the
 * stroke's recorded points and copies, so replay paints what was painted without applying them
 * again. Computed with + − × ÷, √ and `dsincos`, the same in every engine.
 */

import { dsincos } from '../paint/wet/flow';
import type { PenPoint } from './engine';
import { composeAffine, IDENTITY_AFFINE, type Affine } from './strokes';

export type SurfaceWarpKind = 'twist' | 'pinch' | 'bulge' | 'wave';

export const SURFACE_WARP_KINDS: readonly SurfaceWarpKind[] = ['twist', 'pinch', 'bulge', 'wave'];

/** How a surface bends strokes as they are laid. */
export interface SurfaceWarp {
  kind: SurfaceWarpKind;
  /** 0..1 (twist: up to half a turn at the centre; pinch / bulge: up to half the distance; wave: a quarter of `scale`). */
  strength: number;
  /** twist / pinch / bulge: how far from the canvas centre it reaches, in pixels (8..8192; missing: to the farther edge). */
  radius?: number;
  /** wave: the wavelength in pixels (8..2048). */
  scale: number;
}

export const DEFAULT_SURFACE_WARP: Readonly<SurfaceWarp> = { kind: 'twist', strength: 0.5, scale: 96 };

/** The most copies a stroke paints for the guide's symmetry and the surface's mirrors together. */
export const MAX_STROKE_COPIES = 63;

/** A warp with defaults filled in, or the first problem as a message that says how to fix it. */
export function normalizeSurfaceWarp(raw: Partial<SurfaceWarp>): { warp: SurfaceWarp } | { error: string } {
  if (!SURFACE_WARP_KINDS.includes(raw.kind as SurfaceWarpKind)) return { error: `warp: kind ${JSON.stringify(raw.kind)} is not one of ${SURFACE_WARP_KINDS.join(', ')}.` };
  const strength = raw.strength ?? DEFAULT_SURFACE_WARP.strength;
  if (!(typeof strength === 'number' && Number.isFinite(strength) && strength >= 0 && strength <= 1)) return { error: `warp: strength ${raw.strength} is out of range; use 0..1.` };
  if (raw.radius !== undefined && !(typeof raw.radius === 'number' && Number.isFinite(raw.radius) && raw.radius >= 8 && raw.radius <= 8192)) return { error: `warp: radius ${raw.radius} is out of range; use 8..8192 px.` };
  const scale = raw.scale ?? DEFAULT_SURFACE_WARP.scale;
  if (!(typeof scale === 'number' && Number.isFinite(scale) && scale >= 8 && scale <= 2048)) return { error: `warp: scale ${raw.scale} is out of range; use 8..2048 px.` };
  return { warp: { kind: raw.kind as SurfaceWarpKind, strength, ...(raw.radius !== undefined ? { radius: raw.radius } : {}), scale } };
}

/** Where a warp puts a pen point on a canvas (only `x` and `y` change). */
export function warpPoint(w: SurfaceWarp, width: number, height: number, p: PenPoint): PenPoint {
  if (w.strength === 0) return p;
  const cx = width / 2;
  const cy = height / 2;
  if (w.kind === 'wave') {
    const [s] = dsincos((2 * Math.PI * p.x) / w.scale);
    return { ...p, y: p.y + w.strength * w.scale * 0.25 * s };
  }
  const r = w.radius ?? Math.max(width, height) / 2;
  const dx = p.x - cx;
  const dy = p.y - cy;
  const d = Math.sqrt(dx * dx + dy * dy);
  if (d >= r) return p;
  const u = 1 - d / r;
  const f = u * u;
  if (w.kind === 'twist') {
    const [s, c] = dsincos(w.strength * Math.PI * f);
    return { ...p, x: cx + dx * c - dy * s, y: cy + dx * s + dy * c };
  }
  const k = w.kind === 'pinch' ? 1 - w.strength * 0.5 * f : 1 + w.strength * 0.5 * f;
  return { ...p, x: cx + dx * k, y: cy + dy * k };
}

/**
 * Every copy a stroke paints for the guide's symmetry copies and the surface's mirror copies
 * together: each guide copy (and the stroke itself) mirrored by each surface copy, without the
 * stroke itself, at most `MAX_STROKE_COPIES`.
 */
export function combineCopies(guide: readonly Affine[], surface: readonly Affine[]): Affine[] {
  if (!surface.length) return [...guide];
  const out: Affine[] = [...guide];
  for (const s of surface) {
    for (const g of [IDENTITY_AFFINE, ...guide]) {
      if (out.length >= MAX_STROKE_COPIES) return out;
      out.push(composeAffine(s, g));
    }
  }
  return out;
}
