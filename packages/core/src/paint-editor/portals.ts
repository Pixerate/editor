/**
 * Portal paint (#1011): two or more portals on the canvas, painted with the portal brush. A stroke
 * that crosses into one portal also comes out of every other portal (an **exit**) and keeps
 * painting there, at full strength, until the pen lifts. Paint that comes out of a portal never
 * goes into another (one hop), and every portal is linked to every other.
 *
 * A portal is document state, not pigment: the footprint of one portal brush stroke (its path plus
 * the brush width), with a frame (`center`, `angle`) that exits are mapped between. Geometry only:
 * no pixels, no DOM.
 *
 * Exits are stroke copies that open late: at pen-down the stroke gets one closed copy per ordered
 * pair of portals, and the engines open a pair's copy at the raw sample where the pen entered the
 * first portal (`CopyGate`). Only the copies that opened are recorded (`RecordedStroke.portalExits`,
 * each with its copy slot), and a replay rebuilds the same slots, so it paints the same pixels
 * whatever portals there are by then.
 */

import { dsincos } from '../paint/wet/flow';
import type { PenPoint } from './engine';
import type { Affine } from './strokes';

/** At most this many portals per painting. */
export const MAX_PORTALS = 6;

/** A portal: the footprint of one portal brush stroke. */
export interface PaintPortal {
  id: string;
  /** The stroke's path in document pixels (thinned to about a quarter of the width apart). */
  points: { x: number; y: number }[];
  /** The brush width in px: a point is inside the portal within `width / 2` of the path. */
  width: number;
  /** The centroid of the path (px, rounded to 0.001). */
  center: { x: number; y: number };
  /** The direction from the first path point to the last, degrees clockwise (rounded to 0.001); 0 for a dot (a path shorter than `width`). */
  angle: number;
}

/** One exit a stroke opened, as recorded with it. */
export interface PortalExit {
  /** The index into the stroke's `points` where the exit opens. */
  from: number;
  /** The exit's copy slot: its index among the stroke's copies (0 is the pen's own path). */
  slot: number;
  /** Maps the pen's path to the exit (rigid: the entry portal's frame onto the exit's). */
  map: Affine;
}

/** An exit as tools report it. */
export interface PortalExitSummary {
  enteredPortalId: string;
  exitPortalId: string;
  from: number;
}

const round3 = (v: number) => Math.round(v * 1000) / 1000;

/** The portal's bounding box, its width included (px). */
export function portalBounds(p: PaintPortal): { x: number; y: number; width: number; height: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const q of p.points) {
    if (q.x < x0) x0 = q.x;
    if (q.y < y0) y0 = q.y;
    if (q.x > x1) x1 = q.x;
    if (q.y > y1) y1 = q.y;
  }
  const r = p.width / 2;
  const x = Math.floor(x0 - r);
  const y = Math.floor(y0 - r);
  return { x, y, width: Math.ceil(x1 + r) - x, height: Math.ceil(y1 + r) - y };
}

/** A portal from a stroke's path and width: the path thinned and the frame worked out. */
export function makePortal(id: string, path: readonly { x: number; y: number }[], width: number): PaintPortal {
  if (!path.length) throw new Error('A portal needs at least one point.');
  if (!(width >= 1)) throw new Error(`A portal's width must be at least 1 px (got ${width}).`);
  const step = Math.max(1, width / 4);
  const points: { x: number; y: number }[] = [{ x: path[0].x, y: path[0].y }];
  for (let i = 1; i < path.length; i++) {
    const last = points[points.length - 1];
    const q = path[i];
    if (Math.hypot(q.x - last.x, q.y - last.y) >= step || i === path.length - 1) points.push({ x: q.x, y: q.y });
  }
  let sx = 0;
  let sy = 0;
  for (const q of path) {
    sx += q.x;
    sy += q.y;
  }
  const first = path[0];
  const end = path[path.length - 1];
  const dx = end.x - first.x;
  const dy = end.y - first.y;
  const angle = Math.hypot(dx, dy) < width ? 0 : round3((Math.atan2(dy, dx) * 180) / Math.PI);
  return { id, points, width, center: { x: round3(sx / path.length), y: round3(sy / path.length) }, angle };
}

/** A portal read from JSON, or `null` when it is not one. */
export function portalFromJSON(raw: unknown): PaintPortal | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (typeof r.id !== 'string' || !r.id || !finite(r.width) || r.width < 1 || !Array.isArray(r.points)) return null;
  const points = (r.points as unknown[]).flatMap((q) => (q && typeof q === 'object' && finite((q as { x?: unknown }).x) && finite((q as { y?: unknown }).y) ? [{ x: (q as { x: number }).x, y: (q as { y: number }).y }] : []));
  if (!points.length) return null;
  const c = r.center as { x?: unknown; y?: unknown } | undefined;
  if (!c || !finite(c.x) || !finite(c.y) || !finite(r.angle)) return null;
  return { id: r.id, points, width: r.width, center: { x: c.x, y: c.y }, angle: r.angle };
}

/** Portals read from JSON (unreadable ones and repeated ids dropped, at most `MAX_PORTALS`). */
export function portalsFromJSON(raw: unknown): PaintPortal[] {
  if (!Array.isArray(raw)) return [];
  const out: PaintPortal[] = [];
  const ids = new Set<string>();
  for (const r of raw) {
    const p = portalFromJSON(r);
    if (p && !ids.has(p.id) && out.length < MAX_PORTALS) {
      ids.add(p.id);
      out.push(p);
    }
  }
  return out;
}

/** The portal as saved and as tools return it. */
export function portalToJSON(p: PaintPortal): PaintPortal {
  return { id: p.id, points: p.points.map((q) => ({ x: q.x, y: q.y })), width: p.width, center: { ...p.center }, angle: p.angle };
}

/** The portal moved by (dx, dy) (canvas growth). */
export function translatePortal(p: PaintPortal, dx: number, dy: number): PaintPortal {
  return { ...p, points: p.points.map((q) => ({ x: q.x + dx, y: q.y + dy })), center: { x: p.center.x + dx, y: p.center.y + dy } };
}

/** Squared distance from (px, py) to the segment (ax, ay)–(bx, by). */
function pointSegment2(px: number, py: number, ax: number, ay: number, bx: number, by: number): number {
  const vx = bx - ax;
  const vy = by - ay;
  const len2 = vx * vx + vy * vy;
  let t = len2 > 0 ? ((px - ax) * vx + (py - ay) * vy) / len2 : 0;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const dx = ax + vx * t - px;
  const dy = ay + vy * t - py;
  return dx * dx + dy * dy;
}

/** Whether segments a–b and c–d cross (or touch). */
function segmentsCross(ax: number, ay: number, bx: number, by: number, cx: number, cy: number, dx: number, dy: number): boolean {
  const d1 = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
  const d2 = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax);
  const d3 = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx);
  const d4 = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

/**
 * Whether the pen's segment from `a` to `b` touches the portal (comes within `width / 2` of its
 * path). `a` may be `null` for the stroke's first sample.
 */
export function segmentTouchesPortal(a: { x: number; y: number } | null, b: { x: number; y: number }, p: PaintPortal): boolean {
  const from = a ?? b;
  const r = p.width / 2;
  const r2 = r * r;
  // Quick reject on the boxes.
  const bx0 = Math.min(from.x, b.x) - r;
  const bx1 = Math.max(from.x, b.x) + r;
  const by0 = Math.min(from.y, b.y) - r;
  const by1 = Math.max(from.y, b.y) + r;
  const pts = p.points;
  if (pts.length === 1) return pointSegment2(pts[0].x, pts[0].y, from.x, from.y, b.x, b.y) <= r2;
  for (let i = 1; i < pts.length; i++) {
    const c = pts[i - 1];
    const d = pts[i];
    if (Math.max(c.x, d.x) < bx0 || Math.min(c.x, d.x) > bx1 || Math.max(c.y, d.y) < by0 || Math.min(c.y, d.y) > by1) continue;
    if (segmentsCross(from.x, from.y, b.x, b.y, c.x, c.y, d.x, d.y)) return true;
    if (pointSegment2(from.x, from.y, c.x, c.y, d.x, d.y) <= r2) return true;
    if (pointSegment2(b.x, b.y, c.x, c.y, d.x, d.y) <= r2) return true;
    if (pointSegment2(c.x, c.y, from.x, from.y, b.x, b.y) <= r2) return true;
    if (pointSegment2(d.x, d.y, from.x, from.y, b.x, b.y) <= r2) return true;
  }
  return false;
}

/** The rigid map from portal `a` to portal `b`: `a`'s centre onto `b`'s, turned by `b.angle − a.angle` (clockwise). */
export function portalMap(a: PaintPortal, b: PaintPortal): Affine {
  const [sin, cos] = dsincos(((b.angle - a.angle) * Math.PI) / 180);
  const ax = a.center.x;
  const ay = a.center.y;
  // `0 - sin`, not `-sin`: no -0 in a map that is saved as JSON (it reads back as 0).
  return [cos, 0 - sin, sin, cos, b.center.x - (cos * ax - sin * ay), b.center.y - (sin * ax + cos * ay)];
}

/** Ordered pairs of portals (a ≠ b), a first: the order a stroke's closed exit copies are in. */
export function portalPairs(count: number): [number, number][] {
  const out: [number, number][] = [];
  for (let a = 0; a < count; a++) for (let b = 0; b < count; b++) if (a !== b) out.push([a, b]);
  return out;
}

/**
 * Watches a live stroke's raw samples for portal entries (`PaintStrokeSession.push`). The stroke's
 * copies hold one closed exit per ordered pair from `firstCopy` on (`portalPairs` order); an entry
 * into portal `a` opens the copies of the pairs that start at `a`.
 */
export class PortalWatch {
  readonly pairs: [number, number][];
  private readonly fired = new Set<number>();
  private last: PenPoint | null = null;
  /** The exits opened so far: copy index, sample, pair. */
  readonly opened: { copy: number; from: number; entered: number; exit: number }[] = [];

  constructor(
    readonly portals: readonly PaintPortal[],
    /** The index of the first exit copy among the stroke's copies. */
    readonly firstCopy: number
  ) {
    this.pairs = portalPairs(portals.length);
  }

  /** The stroke's closed exit copies' maps, in copy order. */
  maps(): Affine[] {
    return this.pairs.map(([a, b]) => portalMap(this.portals[a], this.portals[b]));
  }

  /** Tests sample `index` (the segment from the previous sample); returns the copies it opens. */
  sample(p: PenPoint, index: number): { copy: number; from: number }[] {
    const prev = this.last;
    this.last = p;
    const out: { copy: number; from: number }[] = [];
    this.portals.forEach((portal, a) => {
      if (this.fired.has(a) || !segmentTouchesPortal(prev, p, portal)) return;
      this.fired.add(a);
      this.pairs.forEach(([pa, pb], k) => {
        if (pa !== a) return;
        const copy = this.firstCopy + k;
        out.push({ copy, from: index });
        this.opened.push({ copy, from: index, entered: pa, exit: pb });
      });
    });
    return out;
  }
}

/** A recorded exit read from JSON, or `null`. */
export function portalExitFromJSON(raw: unknown): PortalExit | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const m = r.map;
  if (!Number.isInteger(r.from) || (r.from as number) < 0 || !Number.isInteger(r.slot) || (r.slot as number) < 1) return null;
  if (!Array.isArray(m) || m.length !== 6 || !m.every((v) => typeof v === 'number' && Number.isFinite(v))) return null;
  return { from: r.from as number, slot: r.slot as number, map: [...m] as unknown as Affine };
}

/**
 * Whether strokes of a brush go through portals (#1011): everything that walks its copies dab by
 * dab (dab, eraser, mixer, blender, smudge, particle, bristle and impasto brushes, and wet brushes
 * other than the vortex). Not stickers, antimatter, scrapers, vortices or portal brushes.
 */
export function portalTakes(brush: { engine: string; wet?: { tool?: string } }): boolean {
  switch (brush.engine) {
    case 'dab':
    case 'eraser':
    case 'mixer':
    case 'blender':
    case 'smudge':
    case 'particle':
    case 'bristle':
    case 'impasto':
      return true;
    case 'wet':
      return brush.wet?.tool !== 'vortex';
    default:
      return false;
  }
}

/**
 * Line segments that outline a portal for the view (#1011): the path's edges at `width / 2` on
 * both sides, a circle round each end, and a marker from the centre along the portal's angle.
 */
export function portalOutline(p: PaintPortal): { edges: [Point, Point][]; marker: [Point, Point] } {
  const r = p.width / 2;
  const edges: [Point, Point][] = [];
  const circle = (c: Point) => {
    const n = 20;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2;
      const a1 = ((i + 1) / n) * Math.PI * 2;
      edges.push([{ x: c.x + Math.cos(a0) * r, y: c.y + Math.sin(a0) * r }, { x: c.x + Math.cos(a1) * r, y: c.y + Math.sin(a1) * r }]);
    }
  };
  const pts = p.points;
  circle(pts[0]);
  if (pts.length > 1) circle(pts[pts.length - 1]);
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (!(len > 0)) continue;
    const nx = (-(b.y - a.y) / len) * r;
    const ny = ((b.x - a.x) / len) * r;
    edges.push([{ x: a.x + nx, y: a.y + ny }, { x: b.x + nx, y: b.y + ny }]);
    edges.push([{ x: a.x - nx, y: a.y - ny }, { x: b.x - nx, y: b.y - ny }]);
  }
  const t = (p.angle * Math.PI) / 180;
  return { edges, marker: [{ ...p.center }, { x: p.center.x + Math.cos(t) * r, y: p.center.y + Math.sin(t) * r }] };
}

type Point = { x: number; y: number };
