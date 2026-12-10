/**
 * Strokes as data. Every committed stroke is recorded with the brush, colour, raw pen samples,
 * jitter seed and symmetry copies it was painted with, so it replays to the same pixels, and can
 * be replayed moved, scaled, rotated, recoloured or with another brush (`replay_strokes`).
 *
 * In memory a stroke keeps its brush as the engine painted it. Saved, the brush is a facet brush
 * (`strokeToJSON`, documents of version 2); strokes saved with the flat engine brush (version 1)
 * still read, and both replay to the same pixels.
 */

import { brushVortex, normalizePaintBrush, type PaintBrushInput, type PaintBrush } from './brushes';
import { classifyVortexShape } from './vortex';
import { migrateBrushV1 } from '../brushes/migrate';
import { normalizeBrushSpec } from '../brushes/normalize';
import { resolveBrush } from '../brushes/resolve';
import type { Brush } from '../brushes/types';
import type { Linear2, PenPoint, StrokeCopy } from './engine';
import type { MixerLoad } from '../paint/exchange';
import { normalizeStencil, type Stencil } from './stencils';
import { normalizeSurfaceDeposit, type SurfaceDeposit } from './surface-deposit';
import { portalExitFromJSON, type PortalExit } from './portals';
import { readPaintSource, scalePaintGradient, type PaintGradientSource } from '../paint/gradient-paint';
import { readPaintEffectPaint, withStrokePath, type PaintEffectPaint } from './effect-paint';
import { normalizeDualColor, type DualColor } from '../color/dual';

/** An affine map [a, b, c, d, e, f]: (x, y) → (a·x + b·y + e, c·x + d·y + f). */
export type Affine = readonly [number, number, number, number, number, number];

export const IDENTITY_AFFINE: Affine = [1, 0, 0, 1, 0, 0];

export interface RecordedStroke {
  id: string;
  layerId: string;
  brush: PaintBrush;
  /**
   * #rrggbb: the colour the document draws the stroke with. A dual-colour stroke on a stroke layer
   * keeps its light side here, whoever painted it; on a pixel layer, the side it was painted in.
   */
  color: string;
  /**
   * The light / dark pair the colour came from (both #rrggbb), when it came from one. A stroke
   * layer shows it in the viewer's side (`PaintEditorController.setColorScheme`) without changing
   * the document; a pixel layer's pixels stay as painted.
   */
  dualColor?: DualColor;
  /** Raw pen samples in document pixels, before smoothing. */
  points: PenPoint[];
  seed: number;
  /** Extra copies painted with the stroke (mirror / kaleidoscope), as affine maps of the points. */
  copies?: Affine[];
  /** What the brush carried at the start (Mixer Brush and wet-capable brushes), so a replay mixes the same. */
  load?: MixerLoad;
  /** Wet brushes: the wet simulation's clock (steps) at which each point was applied, so a replay lets the paint flow the same. */
  steps?: number[];
  /**
   * Wet brushes: the clock the end (pen-up) was applied at, when the simulation ran on after the
   * last point (missing: right after the last point). A replay steps to it before ending the stroke.
   */
  endStep?: number;
  /** The mask stencils it was painted through (so a replay keeps to them). */
  stencils?: Stencil[];
  /**
   * Gradient paint, with concrete colours (`color` is then its first stop's colour, for older
   * readers), or effect paint (the effect it took its colours from; replays render it first).
   */
  paint?: PaintGradientSource | PaintEffectPaint;
  /** Antimatter brushes: the visible fuel layer ids at the time of the stroke, so a replay reads fuel from (and changes) exactly the same layers. */
  targets?: string[];
  /**
   * Scraper strokes: the layers it cut through, top to bottom, so a replay cuts the same ones
   * whatever is hidden or locked when it runs (older documents without it derive them again).
   */
  scrapeLayerIds?: string[];
  /** How the ground took the stroke's paint (#964): the surface's deposit rule when it was painted, applied again on replay. */
  deposit?: SurfaceDeposit;
  /**
   * The portal exits the stroke opened (#1011), each a copy that paints from point `from` on. A
   * replay paints exactly these, whatever portals there are by then.
   */
  portalExits?: PortalExit[];
}

export function applyAffine(m: Affine, x: number, y: number): { x: number; y: number } {
  return { x: m[0] * x + m[1] * y + m[4], y: m[2] * x + m[3] * y + m[5] };
}

/** `a ∘ b` (b first). */
export function composeAffine(a: Affine, b: Affine): Affine {
  return [
    a[0] * b[0] + a[1] * b[2],
    a[0] * b[1] + a[1] * b[3],
    a[2] * b[0] + a[3] * b[2],
    a[2] * b[1] + a[3] * b[3],
    a[0] * b[4] + a[1] * b[5] + a[4],
    a[2] * b[4] + a[3] * b[5] + a[5],
  ];
}

export function invertAffine(m: Affine): Affine {
  const det = m[0] * m[3] - m[1] * m[2];
  if (Math.abs(det) < 1e-12) throw new Error('The transform is not invertible (scale 0?).');
  const a = m[3] / det;
  const b = -m[1] / det;
  const c = -m[2] / det;
  const d = m[0] / det;
  return [a, b, c, d, -(a * m[4] + b * m[5]), -(c * m[4] + d * m[5])];
}

/** The pen sample mapped by `m` (tilt and twist are kept: they describe the pen, not the path). */
export function mapPenPoint(m: Affine, p: PenPoint): PenPoint {
  const q = applyAffine(m, p.x, p.y);
  return { ...p, x: q.x, y: q.y };
}

/** An affine copy as the engine's `StrokeCopy`. */
export function affineCopy(m: Affine): StrokeCopy {
  const linear: Linear2 = [m[0], m[1], m[2], m[3]];
  return { map: (p) => mapPenPoint(m, p), linear };
}

/** A copy that never paints: it holds an exit's slot that the stroke did not open (#1011). */
const CLOSED_COPY: StrokeCopy = { map: (p) => p, linear: [1, 0, 0, 1], from: Infinity };

/**
 * A stroke's engine copies: the pen's own path, its extra copies, then its portal exits (#1011)
 * each in its own slot, opening at its point, with closed copies in the slots between, so every
 * copy seeds as it did when the stroke was painted.
 */
export function strokeEngineCopies(copies: readonly Affine[], exits: readonly PortalExit[] = []): StrokeCopy[] {
  const out = [IDENTITY_AFFINE, ...copies].map(affineCopy);
  if (!exits.length) return out;
  const top = Math.max(...exits.map((e) => e.slot));
  for (let slot = out.length; slot <= top; slot++) {
    const e = exits.find((x) => x.slot === slot);
    out.push(e ? { ...affineCopy(e.map), from: e.from } : CLOSED_COPY);
  }
  return out;
}

const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function readPoint(raw: unknown): PenPoint | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (!finite(r.x) || !finite(r.y)) return null;
  const p: PenPoint = { x: r.x, y: r.y };
  for (const k of ['pressure', 't', 'tiltX', 'tiltY', 'altitude', 'azimuth', 'twist'] as const) if (finite(r[k])) p[k] = r[k] as number;
  return p;
}

function readAffine(raw: unknown): Affine | null {
  return Array.isArray(raw) && raw.length === 6 && raw.every(finite) ? (raw as unknown as Affine) : null;
}

function readRgb(raw: unknown): [number, number, number] | null {
  return Array.isArray(raw) && raw.length === 3 && raw.every(finite) ? (raw.map((v) => Math.min(1, Math.max(0, v))) as [number, number, number]) : null;
}

function readLoad(raw: unknown): MixerLoad | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const reservoir = readRgb(r.reservoir);
  const pickup = readRgb(r.pickup);
  if (!reservoir && !pickup) return null;
  return { reservoir, amount: reservoir && finite(r.amount) ? Math.min(1, Math.max(0, r.amount)) : 0, pickup };
}

/** A saved stroke's brush: a facet brush (version 2), else the flat engine brush of version 1. */
function readStrokeBrush(raw: unknown): PaintBrush {
  if (raw && typeof raw === 'object' && 'kind' in raw && !('engine' in raw)) {
    try {
      return resolveBrush(normalizeBrushSpec(raw));
    } catch {
      // Not a facet brush after all: read it as a flat one.
    }
  }
  return normalizePaintBrush((raw as PaintBrushInput) ?? {});
}

/** A recorded stroke as saved: plain JSON with its brush as a facet brush. */
export function strokeToJSON(stroke: RecordedStroke): Omit<RecordedStroke, 'brush'> & { brush: Brush } {
  const { brush, ...rest } = stroke;
  return { ...(JSON.parse(JSON.stringify(rest)) as Omit<RecordedStroke, 'brush'>), brush: migrateBrushV1(brush) };
}

/** A recorded stroke read from JSON (its brush version 1 or 2), or `null` when it is not one. */
export function normalizeBrushStroke(raw: unknown): RecordedStroke | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.layerId !== 'string' || !Array.isArray(r.points)) return null;
  const points = r.points.map(readPoint).filter((p): p is PenPoint => p !== null);
  if (!points.length) return null;
  const out: RecordedStroke = {
    id: r.id,
    layerId: r.layerId,
    brush: readStrokeBrush(r.brush),
    color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color.toLowerCase() : '#000000',
    points,
    seed: finite(r.seed) ? r.seed | 0 : 0,
  };
  const dual = r.dualColor === undefined ? null : normalizeDualColor(r.dualColor);
  if (dual && /^#[0-9a-f]{6}$/.test(dual.light) && /^#[0-9a-f]{6}$/.test(dual.dark)) out.dualColor = dual;
  const copies = Array.isArray(r.copies) ? r.copies.map(readAffine).filter((m): m is Affine => m !== null) : [];
  if (copies.length) out.copies = copies;
  const load = readLoad(r.load);
  if (load) out.load = load;
  if (Array.isArray(r.stencils)) {
    const st: Stencil[] = [];
    for (const raw of r.stencils as Stencil[]) {
      try {
        st.push(normalizeStencil(raw, typeof raw?.id === 'string' ? raw.id : 'stencil'));
      } catch {
        // an unreadable stencil is dropped
      }
    }
    if (st.length) out.stencils = st;
  }
  const effect = readPaintEffectPaint(r.paint);
  const paint = effect ? null : readPaintSource(r.paint);
  if (effect) out.paint = effect;
  else if (paint && paint.type === 'gradient') out.paint = paint;
  if (Array.isArray(r.scrapeLayerIds) && r.scrapeLayerIds.every((v) => typeof v === 'string')) out.scrapeLayerIds = [...(r.scrapeLayerIds as string[])];
  if (r.deposit && typeof r.deposit === 'object') {
    const d = normalizeSurfaceDeposit(r.deposit as Partial<SurfaceDeposit>);
    if ('deposit' in d) out.deposit = d.deposit;
  }
  if (Array.isArray(r.portalExits)) {
    const exits = r.portalExits.map(portalExitFromJSON).filter((e): e is PortalExit => e !== null && e.from < points.length);
    if (exits.length) out.portalExits = exits;
  }
  if (Array.isArray(r.steps) && r.steps.length === points.length && r.steps.every((v) => Number.isInteger(v) && v >= 0)) out.steps = [...(r.steps as number[])];
  if (out.steps && Number.isSafeInteger(r.endStep) && (r.endStep as number) > out.steps[out.steps.length - 1]) out.endStep = r.endStep as number;
  if (Array.isArray(r.targets)) {
    const targets = r.targets.filter((v): v is string => typeof v === 'string' && v.length > 0);
    if (targets.length) out.targets = targets;
  }
  return out;
}

/** The bounding box of a stroke's points. */
export function strokeBounds(points: readonly PenPoint[]): { x: number; y: number; width: number; height: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of points) {
    if (p.x < x0) x0 = p.x;
    if (p.y < y0) y0 = p.y;
    if (p.x > x1) x1 = p.x;
    if (p.y > y1) y1 = p.y;
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

export interface StrokeVariation {
  /** Move by this many document pixels (default 0). */
  dx?: number;
  dy?: number;
  /** Scale about the origin (default 1); brush size scales with it. */
  scale?: number;
  /** Rotate about the origin, degrees clockwise (default 0). */
  rotate?: number;
  /** Mirror horizontally about the origin (default false). */
  flipX?: boolean;
  /** The origin for scale, rotate and flip (default: the centre of the strokes' bounds). */
  origin?: { x: number; y: number };
  /** Multiply every pressure by this (default 1). */
  pressureScale?: number;
}

/** The affine map of a variation about `origin`. */
export function variationAffine(v: StrokeVariation, origin: { x: number; y: number }): Affine {
  const s = v.scale ?? 1;
  const a = ((v.rotate ?? 0) * Math.PI) / 180;
  const cos = Math.cos(a) * s;
  const sin = Math.sin(a) * s;
  const fx = v.flipX ? -1 : 1;
  // Translate to the origin, flip, rotate (clockwise with y down) and scale, translate back, move.
  const linear: Affine = [cos * fx, -sin, sin * fx, cos, 0, 0];
  const toOrigin: Affine = [1, 0, 0, 1, -origin.x, -origin.y];
  const back: Affine = [1, 0, 0, 1, origin.x + (v.dx ?? 0), origin.y + (v.dy ?? 0)];
  return composeAffine(back, composeAffine(linear, toOrigin));
}

/** A stroke varied by `m` (points mapped; symmetry copies conjugated so they stay symmetric). */
export function varyStroke(stroke: RecordedStroke, m: Affine, v: StrokeVariation): RecordedStroke {
  // A pure rotation or flip has determinant 1 up to rounding: keep the brush size exact then.
  const detSigned = m[0] * m[3] - m[1] * m[2];
  const det = Math.sqrt(Math.abs(detSigned));
  const s = Math.abs(det - 1) < 1e-9 ? 1 : det;
  const ps = v.pressureScale ?? 1;
  const points = stroke.points.map((p) => {
    const q = mapPenPoint(m, p);
    if (ps !== 1) q.pressure = Math.min(1, Math.max(0, (p.pressure ?? 1) * ps));
    return q;
  });
  let brush = s !== 1 ? normalizePaintBrush({ ...stroke.brush, tip: { ...stroke.brush.tip, size: stroke.brush.tip.size * s } }) : stroke.brush;
  if (
    detSigned < 0 &&
    (stroke.brush.engine === 'vortex' || (stroke.brush.engine === 'wet' && stroke.brush.wet.tool === 'vortex'))
  ) {
    const vx = brushVortex(brush);
    let nextDir = vx.direction;
    if (vx.direction === 'cw') nextDir = 'ccw';
    else if (vx.direction === 'ccw') nextDir = 'cw';
    else {
      const cls = classifyVortexShape(
        stroke.points,
        stroke.brush.tip.size,
        stroke.brush.tip.smoothing,
        stroke.brush.pressureSmoothing
      );
      if (cls.shape !== 'closed') nextDir = 'ccw';
    }
    if (nextDir !== vx.direction) {
      brush = normalizePaintBrush({ ...brush, vortex: { ...vx, direction: nextDir } }, brush);
    }
  }
  const out: RecordedStroke = { ...stroke, brush, points };
  // Effect paint is fixed to the canvas: a moved stroke reveals another part of it.
  if (stroke.paint?.type === 'gradient' && s !== 1) out.paint = scalePaintGradient(stroke.paint, s);
  // A stroke-mapped effect keeps its pattern the same size relative to the stroke.
  if (stroke.paint?.type === 'effect' && stroke.paint.map?.by === 'stroke' && s !== 1) out.paint = { ...stroke.paint, map: { ...stroke.paint.map, length: Math.min(4096, Math.max(16, Math.round(stroke.paint.map.length * s))) } };
  // A path-mapped effect follows the varied stroke's new centreline.
  if (stroke.paint?.type === 'effect' && stroke.paint.map?.by === 'path') out.paint = withStrokePath(stroke.paint, points);
  if (stroke.copies?.length || stroke.portalExits?.length) {
    const inv = invertAffine(m);
    if (stroke.copies?.length) out.copies = stroke.copies.map((c) => composeAffine(m, composeAffine(c, inv)));
    // Portal exits move with the stroke as symmetry copies do (#1011).
    if (stroke.portalExits?.length) out.portalExits = stroke.portalExits.map((e) => ({ ...e, map: composeAffine(m, composeAffine(e.map, inv)) }));
  }
  return out;
}
