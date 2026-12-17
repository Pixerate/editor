/**
 * Water-ripple distortion paint (`marks.kind: 'ripple'`, `engine: 'ripple'`):
 *
 * - While the pen is down, nothing on the canvas moves; the path is recorded and shown as a live
 *   guide with an outline at `reach`.
 * - At pen-up, the stroke is classified as `'point'`, `'open'`, or `'closed'`, and an exact
 *   distance grid (`absD`, outward normal `nx/ny`, `limit`, `weight`) is built once per symmetry
 *   copy.
 * - Damped sinusoidal concentric waves refract pixels radially along `nx/ny` and add subtle liquid
 *   specular crest sheen across editable visible pixel layers at and below the active layer.
 * - When `ripple.duration > 0`, a view-only outward wave plays from `progress = 0..1` while leaving
 *   committed document pixels ready at once.
 */

import {
  composeDisplacementFields,
  warpTiledSurfaceChannel,
  warpTiledSurfaceNearest,
  warpTiledSurfaceRgba,
  type DisplacementField,
  type DisplacementSelectionMask,
} from '../paint/displacement';
import {
  readRegion,
  TiledSurface,
  writeRegion,
  type RasterRect,
} from '../raster/surface';
import { brushRipple, type PaintBrush } from './brush-model';
import { IDENTITY_COPY, type PenPoint, type StrokeCopy } from './engine';
import type { Point2 } from './guides';
import type { LayerInks } from './layer-inks';
import type { ThickChannels } from './thick';
import {
  classifyVortexShape,
  pointInPolygon,
  smoothGrid3x3,
  smoothstep,
  smoothVortexPoints,
  surfaceDiffers,
  type VortexShape,
} from './vortex';

export interface RippleStrokeSummary {
  shape: VortexShape;
  maxDisplacement: number;
  layers: string[];
  skippedLayers: string[];
}

/** The ink channels a ripple moves with a layer's paint. */
export type RippleInks = LayerInks;

export interface RippleTarget {
  id: string;
  /** True for unlocked pixel layers (not stroke, sticker or effect layers). */
  editable: boolean;
  lockTransparency: boolean;
  offset: { x: number; y: number };
  base: TiledSurface;
  baseLight?: TiledSurface | null;
  baseThick?: ThickChannels | null;
  baseInks?: RippleInks | null;
}

export interface RippleLayerOutput {
  id: string;
  surface: TiledSurface;
  light: TiledSurface | null;
  thick: ThickChannels | null;
  /** The ink channels the ripple moved (only those it changed), or `null`. */
  inks: RippleInks | null;
  changed: boolean;
}

export interface RippleDistanceGrid {
  readonly rect: RasterRect;
  readonly step: number;
  readonly cols: number;
  readonly rows: number;
  readonly absD: Float32Array;
  readonly limit: Float32Array;
  readonly nx: Float32Array;
  readonly ny: Float32Array;
  readonly weight: Float32Array;
  readonly shape: VortexShape;
}

export interface RippleStrokeDriverInit {
  brush: PaintBrush;
  targets: readonly RippleTarget[];
  selection: DisplacementSelectionMask | null;
  copies: readonly StrokeCopy[];
}

function unionRect(a: RasterRect | null, b: RasterRect | null): RasterRect | null {
  if (!a) return b ? { ...b } : null;
  if (!b) return { ...a };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y,
  };
}

/**
 * Warps a layer's ink channels with its paint. Fluorescence and phosphor are painted colour, so they
 * resample like it; thermochromic and chroma bytes are codes (a threshold, an ink kind) that must not
 * mix, so they take the nearest pixel; ferrofluid is one amount per pixel, like light.
 */
function warpRippleInks(
  inks: RippleInks | null | undefined,
  field: DisplacementField,
  options: { offset: { x: number; y: number }; selection: DisplacementSelectionMask | null }
): { inks: RippleInks; bounds: RasterRect | null } | null {
  if (!inks) return null;
  const out: RippleInks = {};
  let bounds: RasterRect | null = null;
  let changed = false;
  for (const [key, warp] of [
    ['fluor', warpTiledSurfaceRgba],
    ['thermo', warpTiledSurfaceNearest],
    ['chroma', warpTiledSurfaceNearest],
    ['phosphor', warpTiledSurfaceRgba],
    ['ferro', warpTiledSurfaceChannel],
  ] as const) {
    const base = inks[key];
    if (!base || base.tileCount === 0) continue;
    const warped = warp(base, field, options);
    if (!surfaceDiffers(warped.surface, base)) continue;
    out[key] = warped.surface;
    bounds = unionRect(bounds, warped.bounds);
    changed = true;
  }
  return changed ? { inks: out, bounds } : null;
}

/** Computes the local ripple reach in pixels at a sample point `p` for `brush`. */
export function localRippleReachPx(brush: PaintBrush, p: PenPoint): number {
  const ripple = brushRipple(brush);
  const tipRadius = Math.max(1, brush.tip.size * 0.5);
  const minS = Math.max(0.15, brush.dynamics.minSize);
  const pScale = brush.tip.pressureSize
    ? minS + (1 - minS) * Math.max(0, Math.min(1, p.pressure ?? 1))
    : 1;
  return Math.max(2, ripple.reach * tipRadius * pScale);
}

/** Builds the coarse-grid Euclidean distance and outward normal field for one ripple stroke copy. */
export function buildRippleDistanceGrid(
  rawPoints: readonly PenPoint[],
  brush: PaintBrush
): RippleDistanceGrid {
  const tipRadius = Math.max(1, brush.tip.size * 0.5);
  const classification = classifyVortexShape(
    rawPoints,
    brush.tip.size,
    brush.tip.smoothing,
    brush.pressureSmoothing
  );
  const { shape, vertices } = classification;
  const step = Math.max(1, Math.min(4, Math.round(tipRadius / 6)));

  if (vertices.length === 0) {
    return {
      rect: { x: 0, y: 0, width: step, height: step },
      step,
      cols: 2,
      rows: 2,
      absD: new Float32Array(4),
      limit: new Float32Array(4),
      nx: new Float32Array(4),
      ny: new Float32Array(4),
      weight: new Float32Array(4),
      shape,
    };
  }

  const reaches = vertices.map((p) => localRippleReachPx(brush, p));
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxReach = 0;
  for (let i = 0; i < vertices.length; i++) {
    const p = vertices[i]!;
    const r = reaches[i]!;
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
    if (r > maxReach) maxReach = r;
  }

  const margin = Math.ceil(maxReach + step * 3);
  const rx0 = Math.floor(minX - margin);
  const ry0 = Math.floor(minY - margin);
  const rx1 = Math.ceil(maxX + margin);
  const ry1 = Math.ceil(maxY + margin);
  const cols = Math.max(3, Math.ceil((rx1 - rx0) / step) + 1);
  const rows = Math.max(3, Math.ceil((ry1 - ry0) / step) + 1);
  const rect: RasterRect = { x: rx0, y: ry0, width: (cols - 1) * step, height: (rows - 1) * step };
  const count = cols * rows;
  const absD = new Float32Array(count);
  const limit = new Float32Array(count);
  const nx = new Float32Array(count);
  const ny = new Float32Array(count);
  const weight = new Float32Array(count);

  if (shape === 'point') {
    let cx = 0;
    let cy = 0;
    let R = 0;
    for (let i = 0; i < vertices.length; i++) {
      cx += vertices[i]!.x;
      cy += vertices[i]!.y;
      R += reaches[i]!;
    }
    cx /= vertices.length;
    cy /= vertices.length;
    R /= vertices.length;
    const rc = Math.max(1.5, Math.min(tipRadius * 0.45, R * 0.35));

    for (let r = 0; r < rows; r++) {
      const y = rect.y + r * step;
      for (let c = 0; c < cols; c++) {
        const x = rect.x + c * step;
        const idx = r * cols + c;
        const dx = x - cx;
        const dy = y - cy;
        const d = Math.hypot(dx, dy);
        if (d >= R || d <= 1e-5) continue;
        absD[idx] = d;
        limit[idx] = R;
        nx[idx] = dx / d;
        ny[idx] = dy / d;
        weight[idx] = d / Math.hypot(d, rc * 0.4);
      }
    }
    return { rect, step, cols, rows, absD, limit, nx, ny, weight, shape };
  }

  const rawD = new Float32Array(count);
  const reachGrid = new Float32Array(count);
  const segCount = shape === 'closed' ? vertices.length : vertices.length - 1;
  const loopInteriorReach =
    shape === 'closed' ? Math.max(maxReach, Math.hypot(maxX - minX, maxY - minY) * 0.6) : maxReach;

  for (let r = 0; r < rows; r++) {
    const y = rect.y + r * step;
    for (let c = 0; c < cols; c++) {
      const x = rect.x + c * step;
      const idx = r * cols + c;
      let bestD2 = Infinity;
      let bestReach = maxReach;
      for (let i = 0; i < segCount; i++) {
        const j = (i + 1) % vertices.length;
        const ax = vertices[i]!.x;
        const ay = vertices[i]!.y;
        const bx = vertices[j]!.x;
        const by = vertices[j]!.y;
        const abx = bx - ax;
        const aby = by - ay;
        const len2 = abx * abx + aby * aby;
        const t = len2 > 1e-8 ? Math.max(0, Math.min(1, ((x - ax) * abx + (y - ay) * aby) / len2)) : 0;
        const px = ax + t * abx;
        const py = ay + t * aby;
        const d2 = (x - px) * (x - px) + (y - py) * (y - py);
        if (d2 < bestD2) {
          bestD2 = d2;
          bestReach = reaches[i]! + t * (reaches[j]! - reaches[i]!);
        }
      }
      const dist = Math.sqrt(bestD2);
      const inside = shape === 'closed' && pointInPolygon(x, y, vertices);
      rawD[idx] = inside ? -dist : dist;
      reachGrid[idx] = bestReach;
    }
  }

  const smoothD = smoothGrid3x3(rawD, cols, rows, 2);
  const rc = Math.max(1.5, tipRadius * (shape === 'closed' ? 0.55 : 0.4));

  for (let r = 0; r < rows; r++) {
    const rPrev = r > 0 ? r - 1 : 0;
    const rNext = r < rows - 1 ? r + 1 : rows - 1;
    const dySpan = (rNext - rPrev) * step;
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const dExact = rawD[idx]!;
      const R = reachGrid[idx]!;
      const lim = dExact < 0 ? loopInteriorReach : R;
      const ad = Math.abs(dExact);
      if (ad >= lim) continue;

      const cPrev = c > 0 ? c - 1 : 0;
      const cNext = c < cols - 1 ? c + 1 : cols - 1;
      const dxSpan = (cNext - cPrev) * step;
      const gx = (smoothD[r * cols + cNext]! - smoothD[r * cols + cPrev]!) / dxSpan;
      const gy = (smoothD[rNext * cols + c]! - smoothD[rPrev * cols + c]!) / dySpan;
      const gradMag = Math.hypot(gx, gy);
      if (gradMag <= 1e-5) continue;

      nx[idx] = gx / gradMag;
      ny[idx] = gy / gradMag;
      const axisWeight = smoothstep(0.08, 0.55, gradMag);
      const core = shape === 'closed' ? 1 : ad / Math.hypot(ad, rc * 0.4);
      absD[idx] = ad;
      limit[idx] = lim;
      weight[idx] = core * axisWeight;
    }
  }

  return { rect, step, cols, rows, absD, limit, nx, ny, weight, shape };
}

/** Bilinearly samples a scalar coarse-grid buffer on `field.rect`. */
function sampleScalarGrid(values: Float32Array, field: DisplacementField, x: number, y: number): number {
  const gx = (x - field.rect.x) / field.step;
  const gy = (y - field.rect.y) / field.step;
  const maxCol = field.cols - 1;
  const maxRow = field.rows - 1;
  if (gx <= 0 || gy <= 0 || gx >= maxCol || gy >= maxRow) return 0;
  const c0 = Math.floor(gx);
  const r0 = Math.floor(gy);
  const c1 = Math.min(maxCol, c0 + 1);
  const r1 = Math.min(maxRow, r0 + 1);
  const tx = gx - c0;
  const ty = gy - r0;
  const omtX = 1 - tx;
  const omtY = 1 - ty;
  const i00 = r0 * field.cols + c0;
  const i10 = r0 * field.cols + c1;
  const i01 = r1 * field.cols + c0;
  const i11 = r1 * field.cols + c1;
  return (
    values[i00]! * omtX * omtY +
    values[i10]! * tx * omtY +
    values[i01]! * omtX * ty +
    values[i11]! * tx * ty
  );
}

/**
 * Evaluates the damped concentric refraction displacement `field` and wave-crest lighting `crest`
 * across all symmetry copies at `progress` (`0..1`, `1` = settled final state).
 */
export function evaluateRippleField(
  grids: readonly RippleDistanceGrid[],
  brush: PaintBrush,
  progress: number
): { field: DisplacementField; crest: Float32Array } | null {
  const TRAVEL_CYCLES = 2;
  const p = Math.max(0, Math.min(1, progress));
  const ripple = brushRipple(brush);
  if (p <= 1e-5 || grids.length === 0 || ripple.amplitude <= 1e-5) return null;

  const tipRadius = Math.max(1, brush.tip.size * 0.5);
  const lambdaPx = Math.max(4, ripple.wavelength * tipRadius);
  const phaseShift = p >= 1 ? 0 : 2 * Math.PI * TRAVEL_CYCLES * (1 - p);
  const front = p >= 1 ? 2 : p * 1.25;

  const evaluated: Array<{ field: DisplacementField; crest: Float32Array }> = [];
  for (const grid of grids) {
    const count = grid.cols * grid.rows;
    const dx = new Float32Array(count);
    const dy = new Float32Array(count);
    const crest = new Float32Array(count);
    let maxDisplacement = 0;

    for (let i = 0; i < count; i++) {
      const w = grid.weight[i]!;
      const lim = grid.limit[i]!;
      const d = grid.absD[i]!;
      if (w <= 0 || lim <= 0 || d >= lim) continue;

      const s = d / lim;
      if (p < 1 && s >= front) continue;

      const lead = p >= 1 ? 1 : smoothstep(0, 0.25, front - s);
      const win = (1 - s * s) * (1 - s * s);
      const damp = Math.exp(-ripple.damping * 3.0 * s);
      const env = win * damp * lead * w;
      const phi = (2 * Math.PI * d) / lambdaPx + phaseShift;
      const ampPx = ripple.amplitude * Math.min(lim * 0.28, lambdaPx * 0.42);
      const mag = -ampPx * Math.sin(phi) * env;
      const gx = grid.nx[i]!;
      const gy = grid.ny[i]!;
      const ux = gx * mag;
      const uy = gy * mag;
      dx[i] = ux;
      dy[i] = uy;
      const disp = Math.hypot(ux, uy);
      if (disp > maxDisplacement) maxDisplacement = disp;

      const slope = Math.cos(phi) * env;
      crest[i] = slope * (gx * -0.6 + gy * -0.8);
    }

    if (maxDisplacement > 1e-4) {
      evaluated.push({
        field: {
          rect: grid.rect,
          step: grid.step,
          cols: grid.cols,
          rows: grid.rows,
          dx,
          dy,
          maxDisplacement,
        },
        crest,
      });
    }
  }

  if (evaluated.length === 0) return null;
  if (evaluated.length === 1) return evaluated[0]!;

  let combinedField = evaluated[0]!.field;
  for (let i = 1; i < evaluated.length; i++) {
    combinedField = composeDisplacementFields(combinedField, evaluated[i]!.field);
  }
  const combinedCrest = new Float32Array(combinedField.cols * combinedField.rows);
  for (let r = 0; r < combinedField.rows; r++) {
    const y = combinedField.rect.y + r * combinedField.step;
    for (let c = 0; c < combinedField.cols; c++) {
      const x = combinedField.rect.x + c * combinedField.step;
      let sum = 0;
      for (const entry of evaluated) {
        sum += sampleScalarGrid(entry.crest, entry.field, x, y);
      }
      combinedCrest[r * combinedField.cols + c] = Math.max(-1, Math.min(1, sum));
    }
  }
  return { field: combinedField, crest: combinedCrest };
}

/**
 * Adds specular liquid highlights on sunlit wave crests and subtle shading in troughs without
 * altering alpha (`sheen: 0` returns `surface` unchanged).
 */
export function applyRippleSheen(
  surface: TiledSurface,
  field: DisplacementField,
  crest: Float32Array,
  sheen: number,
  options: { offset?: { x: number; y: number }; selection?: DisplacementSelectionMask | null } = {}
): TiledSurface {
  if (sheen <= 1e-4 || surface.channels !== 4 || surface.tileCount === 0 || field.maxDisplacement <= 1e-4) {
    return surface;
  }
  const dstX0 = Math.floor(field.rect.x);
  const dstY0 = Math.floor(field.rect.y);
  const dstX1 = Math.ceil(field.rect.x + field.rect.width);
  const dstY1 = Math.ceil(field.rect.y + field.rect.height);
  if (dstX1 <= dstX0 || dstY1 <= dstY0) return surface;

  const offX = options.offset?.x ?? 0;
  const offY = options.offset?.y ?? 0;
  const localRect: RasterRect = { x: dstX0 - offX, y: dstY0 - offY, width: dstX1 - dstX0, height: dstY1 - dstY0 };
  const buf = readRegion(surface, localRect);

  let anyOpaque = false;
  for (let i = 3; i < buf.length; i += 4) {
    if (buf[i]! > 0) {
      anyOpaque = true;
      break;
    }
  }
  if (!anyOpaque) return surface;

  const sel = options.selection ?? null;
  let changedPixels = 0;

  for (let row = 0; row < localRect.height; row++) {
    const y = dstY0 + row;
    const rowOff = row * localRect.width;
    for (let col = 0; col < localRect.width; col++) {
      const idx = (rowOff + col) * 4;
      if (buf[idx + 3]! === 0) continue;

      const x = dstX0 + col;
      const lit = sampleScalarGrid(crest, field, x, y);
      if (Math.abs(lit) < 1e-4) continue;

      let selW = 1;
      if (sel) {
        if (x < 0 || y < 0 || x >= sel.width || y >= sel.height) continue;
        selW = sel.data[y * sel.width + x]! / 255;
        if (selW <= 0) continue;
      }

      const w = sheen * selW;
      const r0 = buf[idx]!;
      const g0 = buf[idx + 1]!;
      const b0 = buf[idx + 2]!;
      let r1 = r0;
      let g1 = g0;
      let b1 = b0;

      if (lit > 0) {
        const spec = Math.min(0.85, (lit * 0.35 + lit * lit * 0.55) * w);
        r1 = Math.round(r0 + (255 - r0) * spec);
        g1 = Math.round(g0 + (255 - g0) * spec);
        b1 = Math.round(b0 + (255 - b0) * spec);
      } else {
        const shade = Math.max(0.55, 1 + lit * 0.28 * w);
        r1 = Math.round(r0 * shade);
        g1 = Math.round(g0 * shade);
        b1 = Math.round(b0 * shade);
      }

      if (r1 !== r0 || g1 !== g0 || b1 !== b0) {
        buf[idx] = r1;
        buf[idx + 1] = g1;
        buf[idx + 2] = b1;
        changedPixels++;
      }
    }
  }

  return changedPixels === 0 ? surface : writeRegion(surface, localRect, buf);
}

/**
 * Builds the live guide segments shown while drawing a ripple stroke:
 * - `'ripple'`: the stroke path itself
 * - `'ripple-reach'`: the outer ripple reach outline around the path
 */
export function rippleGuideSegments(
  rawPoints: readonly PenPoint[],
  brush: PaintBrush,
  copies: readonly StrokeCopy[] = [IDENTITY_COPY]
): Array<{ from: Point2; to: Point2; kind: 'ripple' | 'ripple-reach' }> {
  if (rawPoints.length === 0) return [];
  const out: Array<{ from: Point2; to: Point2; kind: 'ripple' | 'ripple-reach' }> = [];
  const tipRadius = Math.max(1, brush.tip.size * 0.5);
  const smoothed = smoothVortexPoints(rawPoints, brush.tip.smoothing, brush.pressureSmoothing);
  const classification = classifyVortexShape(
    rawPoints,
    brush.tip.size,
    brush.tip.smoothing,
    brush.pressureSmoothing
  );
  const reaches = smoothed.map((p) => localRippleReachPx(brush, p));

  for (const copy of copies.length ? copies : [IDENTITY_COPY]) {
    const pts = smoothed.map((p) => copy.map(p));
    if (pts.length === 1 || classification.shape === 'point') {
      const c = pts[0]!;
      const R = reaches[0] ?? localRippleReachPx(brush, { x: c.x, y: c.y, pressure: 1 });
      const rCore = Math.max(2, Math.min(tipRadius, R * 0.25));
      const steps = 16;
      for (let i = 0; i < steps; i++) {
        const a0 = (i / steps) * Math.PI * 2;
        const a1 = ((i + 1) / steps) * Math.PI * 2;
        out.push({
          from: { x: c.x + Math.cos(a0) * rCore, y: c.y + Math.sin(a0) * rCore },
          to: { x: c.x + Math.cos(a1) * rCore, y: c.y + Math.sin(a1) * rCore },
          kind: 'ripple',
        });
        out.push({
          from: { x: c.x + Math.cos(a0) * R, y: c.y + Math.sin(a0) * R },
          to: { x: c.x + Math.cos(a1) * R, y: c.y + Math.sin(a1) * R },
          kind: 'ripple-reach',
        });
      }
      continue;
    }

    for (let i = 0; i + 1 < pts.length; i++) {
      out.push({
        from: { x: pts[i]!.x, y: pts[i]!.y },
        to: { x: pts[i + 1]!.x, y: pts[i + 1]!.y },
        kind: 'ripple',
      });
    }
    if (classification.shape === 'closed') {
      out.push({
        from: { x: pts[pts.length - 1]!.x, y: pts[pts.length - 1]!.y },
        to: { x: pts[0]!.x, y: pts[0]!.y },
        kind: 'ripple',
      });
    }

    const left: Point2[] = [];
    const right: Point2[] = [];
    for (let i = 0; i < pts.length; i++) {
      const prev =
        i > 0 ? pts[i - 1]! : classification.shape === 'closed' ? pts[pts.length - 1]! : pts[0]!;
      const next =
        i + 1 < pts.length
          ? pts[i + 1]!
          : classification.shape === 'closed'
            ? pts[0]!
            : pts[pts.length - 1]!;
      const dx = next.x - prev.x;
      const dy = next.y - prev.y;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const r = reaches[i]!;
      left.push({ x: pts[i]!.x + nx * r, y: pts[i]!.y + ny * r });
      right.push({ x: pts[i]!.x - nx * r, y: pts[i]!.y - ny * r });
    }
    for (let i = 0; i + 1 < left.length; i++) {
      out.push({ from: left[i]!, to: left[i + 1]!, kind: 'ripple-reach' });
      out.push({ from: right[i]!, to: right[i + 1]!, kind: 'ripple-reach' });
    }
    if (classification.shape === 'closed' && left.length >= 2) {
      out.push({ from: left[left.length - 1]!, to: left[0]!, kind: 'ripple-reach' });
      out.push({ from: right[right.length - 1]!, to: right[0]!, kind: 'ripple-reach' });
    } else if (left.length >= 2) {
      out.push({ from: left[0]!, to: right[0]!, kind: 'ripple-reach' });
      out.push({
        from: left[left.length - 1]!,
        to: right[right.length - 1]!,
        kind: 'ripple-reach',
      });
    }
  }
  return out;
}

export class RippleStrokeDriver {
  private readonly rawPoints: PenPoint[] = [];
  private grids: RippleDistanceGrid[] = [];
  private displacementField: DisplacementField | null = null;
  private outputs: RippleLayerOutput[] = [];
  private changedBounds: RasterRect | null = null;
  private summary: RippleStrokeSummary = { shape: 'point', maxDisplacement: 0, layers: [], skippedLayers: [] };
  dabCount = 0;

  constructor(readonly init: RippleStrokeDriverInit) {}

  /** While the pen is down, nothing moves on the canvas: points are recorded for pen-up. */
  push(points: readonly PenPoint[]): RasterRect[] {
    for (const p of points) this.rawPoints.push(p);
    return [];
  }

  /** At pen-up: builds the distance grid per symmetry copy, evaluates settled ripples, and warps target layers. */
  finish(): { outputs: RippleLayerOutput[]; bounds: RasterRect | null; summary: RippleStrokeSummary } {
    const { init } = this;
    const brush = init.brush;
    const ripple = brushRipple(brush);
    const skippedLayers = init.targets.filter((t) => !t.editable).map((t) => t.id);

    if (this.rawPoints.length === 0) {
      this.summary = { shape: 'point', maxDisplacement: 0, layers: [], skippedLayers };
      return { outputs: [], bounds: null, summary: this.summary };
    }

    const activeCopies = init.copies.length ? init.copies : [IDENTITY_COPY];
    const primaryClass = classifyVortexShape(
      this.rawPoints,
      brush.tip.size,
      brush.tip.smoothing,
      brush.pressureSmoothing
    );
    this.grids = activeCopies.map((copy) =>
      buildRippleDistanceGrid(
        this.rawPoints.map((p) => copy.map(p)),
        brush
      )
    );

    const evaluated = evaluateRippleField(this.grids, brush, 1);
    if (!evaluated) {
      this.outputs = init.targets.map((t) => ({
        id: t.id,
        surface: t.base,
        light: t.baseLight ?? null,
        thick: t.baseThick ?? null,
        inks: null,
        changed: false,
      }));
      this.summary = { shape: primaryClass.shape, maxDisplacement: 0, layers: [], skippedLayers };
      return { outputs: this.outputs, bounds: null, summary: this.summary };
    }

    const { field, crest } = evaluated;
    this.displacementField = field;

    const outputs: RippleLayerOutput[] = [];
    const changedLayers: string[] = [];
    let bounds: RasterRect | null = null;

    for (const tgt of init.targets) {
      if (!tgt.editable) {
        outputs.push({
          id: tgt.id,
          surface: tgt.base,
          light: tgt.baseLight ?? null,
          thick: tgt.baseThick ?? null,
          inks: null,
          changed: false,
        });
        continue;
      }

      let layerBounds: RasterRect | null = null;
      const rgbaRes = warpTiledSurfaceRgba(tgt.base, field, {
        offset: tgt.offset,
        lockTransparency: tgt.lockTransparency,
        selection: init.selection,
      });
      let nextSurface = applyRippleSheen(rgbaRes.surface, field, crest, ripple.sheen, {
        offset: tgt.offset,
        selection: init.selection,
      });
      layerBounds = unionRect(layerBounds, rgbaRes.bounds);

      let nextLight = tgt.baseLight ?? null;
      let lightChanged = false;
      if (tgt.baseLight && tgt.baseLight.tileCount > 0) {
        const lightRes = warpTiledSurfaceChannel(tgt.baseLight, field, {
          offset: tgt.offset,
          selection: init.selection,
        });
        lightChanged = surfaceDiffers(lightRes.surface, tgt.baseLight);
        if (lightChanged) {
          nextLight = lightRes.surface;
          layerBounds = unionRect(layerBounds, lightRes.bounds);
        }
      }

      let nextThick = tgt.baseThick ?? null;
      let reliefChanged = false;
      if (tgt.baseThick) {
        const wHeight = warpTiledSurfaceChannel(tgt.baseThick.height, field, {
          offset: tgt.offset,
          selection: init.selection,
        });
        const wMat = warpTiledSurfaceNearest(tgt.baseThick.material, field, {
          offset: tgt.offset,
          selection: init.selection,
        });
        const wFilm = warpTiledSurfaceNearest(tgt.baseThick.film, field, {
          offset: tgt.offset,
          selection: init.selection,
        });
        const height = wHeight.surface;
        const material = wMat.surface;
        const film = wFilm.surface;
        let puff = tgt.baseThick.puff;
        let puffStyle = tgt.baseThick.puffStyle;
        let wax = tgt.baseThick.wax;
        let flock = tgt.baseThick.flock;
        let reflection = tgt.baseThick.reflection;
        let sculpt = tgt.baseThick.sculpt;
        let refraction = tgt.baseThick.refraction;
        if (puff) {
          const wPuff = warpTiledSurfaceNearest(puff, field, { offset: tgt.offset, selection: init.selection });
          puff = wPuff.surface;
          layerBounds = unionRect(layerBounds, wPuff.bounds);
        }
        if (puffStyle) {
          const wPuffStyle = warpTiledSurfaceNearest(puffStyle, field, { offset: tgt.offset, selection: init.selection });
          puffStyle = wPuffStyle.surface;
          layerBounds = unionRect(layerBounds, wPuffStyle.bounds);
        }
        if (wax) {
          const wWax = warpTiledSurfaceNearest(wax, field, { offset: tgt.offset, selection: init.selection });
          wax = wWax.surface;
          layerBounds = unionRect(layerBounds, wWax.bounds);
        }
        if (flock) {
          const wFlock = warpTiledSurfaceNearest(flock, field, { offset: tgt.offset, selection: init.selection });
          flock = wFlock.surface;
          layerBounds = unionRect(layerBounds, wFlock.bounds);
        }
        if (reflection) {
          const wReflection = warpTiledSurfaceChannel(reflection, field, { offset: tgt.offset, selection: init.selection });
          reflection = wReflection.surface;
          layerBounds = unionRect(layerBounds, wReflection.bounds);
        }
        if (sculpt) {
          const wSculpt = warpTiledSurfaceChannel(sculpt, field, { offset: tgt.offset, selection: init.selection });
          sculpt = wSculpt.surface;
          layerBounds = unionRect(layerBounds, wSculpt.bounds);
        }
        if (refraction) {
          const wRefraction = warpTiledSurfaceChannel(refraction, field, { offset: tgt.offset, selection: init.selection });
          refraction = wRefraction.surface;
          layerBounds = unionRect(layerBounds, wRefraction.bounds);
        }
        reliefChanged =
          surfaceDiffers(height, tgt.baseThick.height) ||
          surfaceDiffers(material, tgt.baseThick.material) ||
          surfaceDiffers(film, tgt.baseThick.film) ||
          (puff !== undefined && surfaceDiffers(puff, tgt.baseThick.puff!)) ||
          (puffStyle !== undefined && surfaceDiffers(puffStyle, tgt.baseThick.puffStyle!)) ||
          (wax !== undefined && surfaceDiffers(wax, tgt.baseThick.wax!)) ||
          (flock !== undefined && surfaceDiffers(flock, tgt.baseThick.flock!)) ||
          (reflection !== undefined && surfaceDiffers(reflection, tgt.baseThick.reflection!)) ||
          (sculpt !== undefined && surfaceDiffers(sculpt, tgt.baseThick.sculpt!)) ||
          (refraction !== undefined && surfaceDiffers(refraction, tgt.baseThick.refraction!));
        if (reliefChanged) {
          nextThick = {
            height,
            material,
            film,
            ...(puff ? { puff } : {}),
            ...(puffStyle ? { puffStyle } : {}),
            ...(wax ? { wax } : {}),
            ...(flock ? { flock } : {}),
            ...(reflection ? { reflection } : {}),
            ...(sculpt ? { sculpt } : {}),
            ...(refraction ? { refraction } : {}),
          };
          layerBounds = unionRect(layerBounds, unionRect(wHeight.bounds, unionRect(wMat.bounds, wFilm.bounds)));
        }
      }

      const inkRes = warpRippleInks(tgt.baseInks, field, { offset: tgt.offset, selection: init.selection });
      if (inkRes) layerBounds = unionRect(layerBounds, inkRes.bounds);

      const surfaceChanged = surfaceDiffers(nextSurface, tgt.base);
      const changed = surfaceChanged || lightChanged || reliefChanged || inkRes !== null;
      if (changed) {
        changedLayers.push(tgt.id);
        bounds = unionRect(bounds, layerBounds ?? field.rect);
      } else {
        nextSurface = tgt.base;
      }

      outputs.push({
        id: tgt.id,
        surface: nextSurface,
        light: nextLight,
        thick: nextThick,
        inks: inkRes?.inks ?? null,
        changed,
      });
    }

    const anyChanged = changedLayers.length > 0;
    this.outputs = outputs;
    this.changedBounds = anyChanged ? bounds ?? field.rect : null;
    this.dabCount = anyChanged ? Math.max(1, this.rawPoints.length) : 0;
    this.summary = {
      shape: primaryClass.shape,
      maxDisplacement: anyChanged ? Math.round(field.maxDisplacement * 100) / 100 : 0,
      layers: changedLayers,
      skippedLayers,
    };

    return { outputs: this.outputs, bounds: this.changedBounds, summary: this.summary };
  }

  /** Renders one frame of the view-only outward ripple propagation at `progress` (`0..1`). */
  renderAtProgress(progress: number): Array<{ id: string; surface: TiledSurface }> {
    const brush = this.init.brush;
    const ripple = brushRipple(brush);
    const evaluated = evaluateRippleField(this.grids, brush, progress);
    const changedSet = new Set(this.summary.layers);
    const out: Array<{ id: string; surface: TiledSurface }> = [];
    for (const tgt of this.init.targets) {
      if (!tgt.editable || !changedSet.has(tgt.id)) continue;
      if (!evaluated) {
        out.push({ id: tgt.id, surface: tgt.base });
        continue;
      }
      const warped = warpTiledSurfaceRgba(tgt.base, evaluated.field, {
        offset: tgt.offset,
        lockTransparency: tgt.lockTransparency,
        selection: this.init.selection,
      });
      const sheened = applyRippleSheen(warped.surface, evaluated.field, evaluated.crest, ripple.sheen, {
        offset: tgt.offset,
        selection: this.init.selection,
      });
      out.push({ id: tgt.id, surface: sheened });
    }
    return out;
  }

  /** Warps a per-layer culture occupancy mask alongside the painted layer. */
  warpMask(mask: TiledSurface, offset: { x: number; y: number }): TiledSurface {
    const field = this.displacementField;
    if (!field || !(field.maxDisplacement > 1e-4) || mask.channels !== 1 || mask.tileCount === 0) return mask;
    return warpTiledSurfaceChannel(mask, field, { offset, selection: this.init.selection }).surface;
  }

  layerOutputs(): RippleLayerOutput[] {
    return this.outputs;
  }

  rippleResult(): RippleStrokeSummary {
    return this.summary;
  }
}
