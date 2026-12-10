/**
 * Marbling (suminagashi, #1084): ink floating on a bath.
 *
 * A bath is a ground colour and a list of operations, each a smooth map of the water's surface:
 * - `drop`: ink of `color` and radius `r` dropped at (x, y). It pushes everything around it outward,
 *   keeping area: P' = C + (P − C)·√(1 + r²/|P − C|²).
 * - `line`: a comb tooth drawn straight across the whole bath through (x, y) in unit direction
 *   (dx, dy). It drags paint by `z` along the line, less the further away: z·c/(d + c) at distance d.
 * - `drag`: one short step of a stylus at (x, y), moving paint by `z` in unit direction (dx, dy)
 *   within reach `c`, falling off as (1 − (ρ/c)²)². A stylus or comb path by hand becomes many
 *   short steps (z ≤ 0.3·c), so the ink follows it smoothly.
 *
 * Each drop is kept as an outline (Jaffer's mathematical marbling): every later operation moves its
 * points forward with these formulas, adding points where the ink stretches, and the bath is drawn
 * by filling the outlines, newest on top. A new operation costs about the number of outline points,
 * not the number of pixels, and edges stay sharp at any size. Everything is plain double maths in a
 * fixed order, so other implementations (Swift) reproduce it.
 */
import { TILE, TiledSurface, finishTile, tileKey, type Tile, type TileKey } from '../raster/surface';

export interface MarblingDrop {
  kind: 'drop';
  x: number;
  y: number;
  r: number;
  color: string;
}
export interface MarblingLine {
  kind: 'line';
  x: number;
  y: number;
  dx: number;
  dy: number;
  z: number;
  c: number;
}
export interface MarblingDrag {
  kind: 'drag';
  x: number;
  y: number;
  dx: number;
  dy: number;
  z: number;
  c: number;
}
export type MarblingOp = MarblingDrop | MarblingLine | MarblingDrag;

/** A marbling bath on a layer: its ground colour and the operations so far, oldest first. */
export interface MarblingBath {
  ground: string;
  ops: readonly MarblingOp[];
}

/** A bath as the marbling tools report it. */
export interface MarblingBathInfo {
  layerId: string;
  ground: string;
  /** All operations so far. */
  operations: number;
  drops: number;
  /** Straight comb teeth (`comb_marbling`, patterns). */
  combLines: number;
  /** Stylus and comb steps along paths (`drag_marbling`, marbling brushes). */
  dragSteps: number;
  /** The inks dropped, most first. */
  inks: { color: string; drops: number }[];
  /** False when another edit changed the layer since the bath was drawn: print it or undo that edit. */
  inSync: boolean;
}

/** At most this many operations in one bath: print it (`print_marbling`) to start again. */
export const MAX_MARBLING_OPS = 4000;
/** The largest stylus step, as a fraction of its reach: keeps the ink following the path smoothly. */
export const MARBLING_DRAG_STEP = 0.3;
/** The default ground (bath) colour: warm paper white. */
export const DEFAULT_MARBLING_GROUND = '#f4efe4';

const HEX = /^#[0-9a-fA-F]{6}$/;

function hexRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Rounds to 1e-6 so saved baths and recorded results stay short and identical everywhere. */
export function roundMarbling(v: number): number {
  return Math.round(v * 1e6) / 1e6;
}

function finite(v: unknown, what: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`${what} must be a finite number.`);
  return v;
}

/** Checks one operation as read from a saved bath. */
export function readMarblingOp(raw: unknown): MarblingOp {
  if (!raw || typeof raw !== 'object') throw new Error('a marbling operation must be an object');
  const o = raw as Record<string, unknown>;
  if (o.kind === 'drop') {
    const r = finite(o.r, 'r');
    if (r <= 0) throw new Error('a drop radius must be more than 0');
    if (typeof o.color !== 'string' || !HEX.test(o.color)) throw new Error('a drop colour must be #rrggbb');
    return { kind: 'drop', x: finite(o.x, 'x'), y: finite(o.y, 'y'), r, color: o.color.toLowerCase() };
  }
  if (o.kind === 'line' || o.kind === 'drag') {
    const dx = finite(o.dx, 'dx');
    const dy = finite(o.dy, 'dy');
    const len = Math.hypot(dx, dy);
    if (Math.abs(len - 1) > 1e-3) throw new Error('a marbling direction must be a unit vector');
    const c = finite(o.c, 'c');
    if (c <= 0) throw new Error('a marbling reach must be more than 0');
    const z = finite(o.z, 'z');
    if (o.kind === 'drag' && Math.abs(z) > MARBLING_DRAG_STEP * c + 1e-6) throw new Error('a drag step is longer than its reach allows');
    return { kind: o.kind, x: finite(o.x, 'x'), y: finite(o.y, 'y'), dx, dy, z, c };
  }
  throw new Error(`unknown marbling operation ${JSON.stringify(o.kind)}`);
}

/** A saved bath (`ext.marbling[layerId]`), checked. */
export function marblingBathFromJSON(raw: unknown): MarblingBath {
  if (!raw || typeof raw !== 'object') throw new Error('not a saved marbling bath');
  const o = raw as Record<string, unknown>;
  if (typeof o.ground !== 'string' || !HEX.test(o.ground)) throw new Error('the bath ground must be #rrggbb');
  if (!Array.isArray(o.ops) || o.ops.length > MAX_MARBLING_OPS) throw new Error(`the bath operations must be a list of at most ${MAX_MARBLING_OPS}`);
  return { ground: o.ground.toLowerCase(), ops: o.ops.map(readMarblingOp) };
}

export function marblingBathToJSON(bath: MarblingBath): MarblingBath {
  return { ground: bath.ground, ops: bath.ops.map((op) => ({ ...op })) };
}

/** The ink drops in a bath, as `{ color, count }`, most first. */
export function marblingInks(bath: MarblingBath): { color: string; drops: number }[] {
  const counts = new Map<string, number>();
  for (const op of bath.ops) if (op.kind === 'drop') counts.set(op.color, (counts.get(op.color) ?? 0) + 1);
  return [...counts].map(([color, drops]) => ({ color, drops })).sort((a, b) => b.drops - a.drops || (a.color < b.color ? -1 : 1));
}

// --- Building operations -----------------------------------------------------------------

/** A drop of ink. */
export function marblingDrop(x: number, y: number, r: number, color: string): MarblingDrop {
  return { kind: 'drop', x: roundMarbling(x), y: roundMarbling(y), r: roundMarbling(r), color: color.toLowerCase() };
}

/**
 * The teeth of a straight comb pass from `from` to `to`: `tines` lines parallel to the pass,
 * `spacing` apart, centred on it, each dragging paint by the pass length × `strength` with
 * falloff `sharpness` (the distance at which the pull halves).
 */
export function marblingCombLines(from: { x: number; y: number }, to: { x: number; y: number }, tines: number, spacing: number, strength: number, sharpness: number): MarblingLine[] {
  const vx = to.x - from.x;
  const vy = to.y - from.y;
  const len = Math.hypot(vx, vy);
  if (len < 1e-9) return [];
  const dx = vx / len;
  const dy = vy / len;
  const out: MarblingLine[] = [];
  for (let i = 0; i < tines; i++) {
    const off = (i - (tines - 1) / 2) * spacing;
    out.push({ kind: 'line', x: roundMarbling(from.x - dy * off), y: roundMarbling(from.y + dx * off), dx: roundMarbling(dx), dy: roundMarbling(dy), z: roundMarbling(len * strength), c: roundMarbling(sharpness) });
  }
  return out;
}

/**
 * The drag steps of a stylus or comb drawn along `points`: each tooth (`tines`, `spacing` apart
 * across the path) moves paint along the path within `reach`, by the distance travelled ×
 * `strength`, in steps of at most `MARBLING_DRAG_STEP × reach`.
 */
export function marblingDragSteps(points: readonly { x: number; y: number }[], tines: number, spacing: number, reach: number, strength: number): MarblingDrag[] {
  const out: MarblingDrag[] = [];
  const maxStep = MARBLING_DRAG_STEP * reach;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const len = Math.hypot(vx, vy);
    if (len < 1e-9) continue;
    const dx = vx / len;
    const dy = vy / len;
    const travel = len * strength;
    const n = Math.max(1, Math.ceil(Math.abs(travel) / maxStep - 1e-9));
    const z = travel / n;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n;
      const px = a.x + vx * t;
      const py = a.y + vy * t;
      for (let j = 0; j < tines; j++) {
        const off = (j - (tines - 1) / 2) * spacing;
        out.push({ kind: 'drag', x: roundMarbling(px - dy * off), y: roundMarbling(py + dx * off), dx: roundMarbling(dx), dy: roundMarbling(dy), z: roundMarbling(Math.min(maxStep, z)), c: roundMarbling(reach) });
      }
    }
  }
  return out;
}

/**
 * The operations a marbling brush stroke adds to a bath: drops of `color` along the path (`action`
 * drop: tip-sized, `spacing`/16 tip sizes apart, smaller with less pressure) or stylus / comb drag
 * steps along it (`action` drag: reach half the tip).
 */
export function marblingBrushOps(m: { action: 'drop' | 'drag'; tines: number; spacing: number; strength: number }, tipSize: number, color: string, points: readonly { x: number; y: number; pressure?: number }[]): MarblingOp[] {
  if (m.action === 'drag') return marblingDragSteps(points, m.tines, m.spacing, Math.max(2, tipSize / 2), m.strength);
  const r = Math.max(1, tipSize / 2);
  const gap = Math.max(1, tipSize * (m.spacing / 16));
  const ops: MarblingOp[] = [];
  let last: { x: number; y: number } | null = null;
  for (const p of points) {
    if (last && Math.hypot(p.x - last.x, p.y - last.y) < gap) continue;
    ops.push(marblingDrop(p.x, p.y, r * (0.6 + 0.4 * (p.pressure ?? 1)), color));
    last = p;
  }
  return ops;
}

// --- Drawing: drop outlines moved forward ------------------------------------------------

/** Longest outline edge, document pixels: longer edges get points added as the ink stretches. */
export const MARBLING_MAX_EDGE = 1.5;
/** Shortest outline edge kept: closer points are merged. */
export const MARBLING_MIN_EDGE = 0.25;
/** Fewest points on a drop's outline. */
export const MARBLING_MIN_POINTS = 24;
/** Most points added to one edge by one operation. */
export const MARBLING_MAX_SPLIT = 256;
/** At most this many outline points in one bath: print it to start again. */
export const MAX_MARBLING_POINTS = 2_000_000;
/** Sub-rows per pixel row when filling the outlines (vertical antialiasing). */
export const MARBLING_SUBROWS = 4;

/** One drop's outline as it floats now: points in order (counter-clockwise when dropped). */
export interface MarblingOutline {
  color: string;
  x: Float64Array;
  y: Float64Array;
  /** Bounds of the points: [minX, minY, maxX, maxY]. */
  box: [number, number, number, number];
}

function outline(color: string, x: Float64Array, y: Float64Array): MarblingOutline {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (let i = 0; i < x.length; i++) {
    const a = x[i]!;
    const b = y[i]!;
    if (a < x0) x0 = a;
    if (a > x1) x1 = a;
    if (b < y0) y0 = b;
    if (b > y1) y1 = b;
  }
  return { color, x, y, box: [x0, y0, x1, y1] };
}

/** The outlines of every drop on a bath, oldest first, after all its operations. */
export interface MarblingState {
  outlines: readonly MarblingOutline[];
  points: number;
}

export const EMPTY_MARBLING_STATE: MarblingState = { outlines: [], points: 0 };

/** Where `op` moves the point (x, y), into `out`. */
function moveForward(op: MarblingOp, x: number, y: number, out: Float64Array): void {
  if (op.kind === 'drop') {
    const ex = x - op.x;
    const ey = y - op.y;
    const d2 = ex * ex + ey * ey;
    if (d2 === 0) {
      out[0] = x;
      out[1] = y;
      return;
    }
    const k = Math.sqrt(1 + (op.r * op.r) / d2);
    out[0] = op.x + ex * k;
    out[1] = op.y + ey * k;
  } else if (op.kind === 'line') {
    const dist = Math.abs((y - op.y) * op.dx - (x - op.x) * op.dy);
    const s = (op.z * op.c) / (dist + op.c);
    out[0] = x + s * op.dx;
    out[1] = y + s * op.dy;
  } else {
    const fx = x - op.x;
    const fy = y - op.y;
    const t = (fx * fx + fy * fy) / (op.c * op.c);
    if (t >= 1) {
      out[0] = x;
      out[1] = y;
      return;
    }
    const f = (1 - t) * (1 - t);
    out[0] = x + op.z * op.dx * f;
    out[1] = y + op.z * op.dy * f;
  }
}

/** A drop's outline: a circle of points, counter-clockwise, about MARBLING_MAX_EDGE apart. */
function dropOutline(op: MarblingDrop): MarblingOutline {
  const n = Math.max(MARBLING_MIN_POINTS, Math.ceil((2 * Math.PI * op.r) / MARBLING_MAX_EDGE));
  const x = new Float64Array(n);
  const y = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n;
    x[i] = op.x + op.r * Math.cos(a);
    y[i] = op.y + op.r * Math.sin(a);
  }
  return outline(op.color, x, y);
}

/**
 * Moves one outline by `op`. An edge that comes out longer than MARBLING_MAX_EDGE gets points
 * placed evenly along it before the move (then moved); points closer than MARBLING_MIN_EDGE to the
 * last one kept are dropped.
 */
function moveOutline(o: MarblingOutline, op: MarblingOp, buf: Float64Array): MarblingOutline {
  if (op.kind === 'drag') {
    // A stylus step moves nothing beyond its reach.
    const [x0, y0, x1, y1] = o.box;
    const nx = op.x < x0 ? x0 : op.x > x1 ? x1 : op.x;
    const ny = op.y < y0 ? y0 : op.y > y1 ? y1 : op.y;
    if ((nx - op.x) * (nx - op.x) + (ny - op.y) * (ny - op.y) >= op.c * op.c) return o;
  }
  const n = o.x.length;
  const xs: number[] = [];
  const ys: number[] = [];
  let lx = NaN;
  let ly = NaN;
  const keep = (x: number, y: number) => {
    if (xs.length && Math.hypot(x - lx, y - ly) < MARBLING_MIN_EDGE) return;
    xs.push(x);
    ys.push(y);
    lx = x;
    ly = y;
  };
  moveForward(op, o.x[0]!, o.y[0]!, buf);
  let ax = buf[0]!;
  let ay = buf[1]!;
  for (let i = 0; i < n; i++) {
    const j = i + 1 === n ? 0 : i + 1;
    keep(ax, ay);
    moveForward(op, o.x[j]!, o.y[j]!, buf);
    const bx = buf[0]!;
    const by = buf[1]!;
    const len = Math.hypot(bx - ax, by - ay);
    if (len > MARBLING_MAX_EDGE) {
      const k = Math.min(MARBLING_MAX_SPLIT, Math.ceil(len / MARBLING_MAX_EDGE) - 1);
      const sx = o.x[i]!;
      const sy = o.y[i]!;
      const tx = o.x[j]! - sx;
      const ty = o.y[j]! - sy;
      for (let m = 1; m <= k; m++) {
        const t = m / (k + 1);
        moveForward(op, sx + tx * t, sy + ty * t, buf);
        keep(buf[0]!, buf[1]!);
      }
    }
    ax = bx;
    ay = by;
  }
  // The closing edge may have brought the last point onto the first.
  while (xs.length > 3 && Math.hypot(xs[xs.length - 1]! - xs[0]!, ys[ys.length - 1]! - ys[0]!) < MARBLING_MIN_EDGE) {
    xs.pop();
    ys.pop();
  }
  return outline(o.color, Float64Array.from(xs), Float64Array.from(ys));
}

/** The outlines after `ops`, starting from `state` (which is left as it was). */
export function advanceMarbling(state: MarblingState, ops: readonly MarblingOp[]): MarblingState {
  let outlines = state.outlines.slice();
  const buf = new Float64Array(2);
  for (const op of ops) {
    outlines = outlines.map((o) => moveOutline(o, op, buf));
    if (op.kind === 'drop') outlines.push(dropOutline(op));
  }
  let points = 0;
  for (const o of outlines) points += o.x.length;
  return { outlines, points };
}

/**
 * Fills the outlines over a `width × height` canvas, newest drop on top, antialiased: each pixel
 * row is MARBLING_SUBROWS sub-rows, and along a sub-row each span's coverage of a pixel is exact.
 * Inside an outline is non-zero winding.
 */
export function fillMarbling(state: MarblingState, ground: string, width: number, height: number): Uint8ClampedArray {
  const S = MARBLING_SUBROWS;
  const rows = height * S;
  const outlines = state.outlines;
  const colours = outlines.map((o) => hexRgb(o.color));
  const g = hexRgb(ground);
  // Crossings per sub-row: count, then fill.
  const counts = new Int32Array(rows + 1);
  const forEachEdge = (fn: (x0: number, y0: number, x1: number, y1: number, id: number) => void) => {
    for (let id = 0; id < outlines.length; id++) {
      const { x, y } = outlines[id]!;
      const n = x.length;
      for (let i = 0; i < n; i++) {
        const j = i + 1 === n ? 0 : i + 1;
        fn(x[i]!, y[i]!, x[j]!, y[j]!, id);
      }
    }
  };
  // Sub-row s samples y = (s + 0.5) / S; an edge crosses it when min(y) <= ys < max(y).
  const span = (y0: number, y1: number): [number, number] => {
    const lo = Math.min(y0, y1);
    const hi = Math.max(y0, y1);
    const s0 = Math.max(0, Math.ceil(lo * S - 0.5));
    const s1 = Math.min(rows - 1, Math.ceil(hi * S - 0.5) - 1);
    return [s0, s1];
  };
  forEachEdge((_x0, y0, _x1, y1) => {
    if (y0 === y1) return;
    const [s0, s1] = span(y0, y1);
    for (let s = s0; s <= s1; s++) counts[s + 1]!++;
  });
  for (let s = 0; s < rows; s++) counts[s + 1]! += counts[s]!;
  const total = counts[rows]!;
  const cx = new Float64Array(total);
  const cid = new Int32Array(total);
  const cdir = new Int8Array(total);
  const fillAt = counts.slice(0, rows);
  forEachEdge((x0, y0, x1, y1, id) => {
    if (y0 === y1) return;
    const [s0, s1] = span(y0, y1);
    const dir = y1 > y0 ? 1 : -1;
    for (let s = s0; s <= s1; s++) {
      const ys = (s + 0.5) / S;
      const k = fillAt[s]!++;
      cx[k] = x0 + ((ys - y0) * (x1 - x0)) / (y1 - y0);
      cid[k] = id;
      cdir[k] = dir;
    }
  });
  const out = new Uint8ClampedArray(width * height * 4);
  const acc = new Float64Array(width * 3);
  const winding = new Int32Array(outlines.length);
  const heap: number[] = [];
  const order: number[] = [];
  const addSpan = (xa: number, xb: number, r: number, gg: number, b: number) => {
    const a = Math.max(0, xa);
    const e = Math.min(width, xb);
    if (e <= a) return;
    const pa = Math.floor(a);
    const pe = Math.min(width - 1, Math.ceil(e) - 1);
    for (let p = pa; p <= pe; p++) {
      const cov = Math.min(e, p + 1) - Math.max(a, p);
      if (cov <= 0) continue;
      acc[p * 3] += r * cov;
      acc[p * 3 + 1] += gg * cov;
      acc[p * 3 + 2] += b * cov;
    }
  };
  const push = (id: number) => {
    heap.push(id);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p]! >= heap[i]!) break;
      const t = heap[p]!;
      heap[p] = heap[i]!;
      heap[i] = t;
      i = p;
    }
  };
  const pop = () => {
    const last = heap.pop()!;
    if (!heap.length) return;
    heap[0] = last;
    let i = 0;
    for (;;) {
      const l = 2 * i + 1;
      const r = l + 1;
      let m = i;
      if (l < heap.length && heap[l]! > heap[m]!) m = l;
      if (r < heap.length && heap[r]! > heap[m]!) m = r;
      if (m === i) break;
      const t = heap[m]!;
      heap[m] = heap[i]!;
      heap[i] = t;
      i = m;
    }
  };
  const top = () => {
    while (heap.length && winding[heap[0]!] === 0) pop();
    return heap.length ? heap[0]! : -1;
  };
  for (let row = 0; row < height; row++) {
    acc.fill(0);
    for (let sub = 0; sub < S; sub++) {
      const s = row * S + sub;
      const a = s === 0 ? 0 : counts[s]!;
      const b = counts[s + 1]!;
      order.length = 0;
      for (let k = a; k < b; k++) order.push(k);
      order.sort((p, q) => cx[p]! - cx[q]! || cid[p]! - cid[q]! || cdir[p]! - cdir[q]!);
      heap.length = 0;
      let x = -Infinity;
      let id = -1;
      for (const k of order) {
        const xk = cx[k]!;
        const c = id < 0 ? g : colours[id]!;
        addSpan(x, xk, c[0], c[1], c[2]);
        const o = cid[k]!;
        const before = winding[o]!;
        winding[o] = before + cdir[k]!;
        if (before === 0) push(o);
        id = top();
        x = xk;
      }
      const c = id < 0 ? g : colours[id]!;
      addSpan(x, Infinity, c[0], c[1], c[2]);
      for (const k of order) winding[cid[k]!] = 0;
    }
    for (let p = 0; p < width; p++) {
      const i = (row * width + p) * 4;
      out[i] = Math.round(acc[p * 3]! / S);
      out[i + 1] = Math.round(acc[p * 3 + 1]! / S);
      out[i + 2] = Math.round(acc[p * 3 + 2]! / S);
      out[i + 3] = 255;
    }
  }
  return out;
}

/** Draws a bath's outlines over a `width × height` canvas as a layer surface. */
export function renderMarblingState(state: MarblingState, ground: string, width: number, height: number): TiledSurface {
  const pixels = fillMarbling(state, ground, width, height);
  const tiles = new Map<TileKey, Tile>();
  for (let ty = 0; ty * TILE < height; ty++) {
    for (let tx = 0; tx * TILE < width; tx++) {
      const data = new Uint8ClampedArray(TILE * TILE * 4);
      const h = Math.min(TILE, height - ty * TILE);
      const w = Math.min(TILE, width - tx * TILE);
      for (let y = 0; y < h; y++) {
        const src = ((ty * TILE + y) * width + tx * TILE) * 4;
        data.set(pixels.subarray(src, src + w * 4), y * TILE * 4);
      }
      const tile = finishTile(data, 4, 0);
      if (tile) tiles.set(tileKey(tx, ty), tile);
    }
  }
  return new TiledSurface(4, tiles, 0);
}

/** Draws the whole bath (replaying its operations) over a `width × height` canvas. */
export function renderMarblingBath(bath: MarblingBath, width: number, height: number): TiledSurface {
  return renderMarblingState(advanceMarbling(EMPTY_MARBLING_STATE, bath.ops), bath.ground, width, height);
}

// --- Classic patterns --------------------------------------------------------------------

export type MarblingPattern = 'stone' | 'nonpareil' | 'feathered';
export const MARBLING_PATTERNS: readonly MarblingPattern[] = ['stone', 'nonpareil', 'feathered'];
/** The inks a pattern drops when none are given. */
export const DEFAULT_MARBLING_INKS: readonly string[] = ['#1d3557', '#c8553d', '#f2c14e', '#2a9d8f'];

/** A small seeded generator (mulberry32): the same numbers in every implementation. */
export function marblingRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The operations of a classic pattern over a `width × height` bath, with `inks` in turn:
 * - `stone`: drops of every size scattered over the bath, each pushing the last aside.
 * - `nonpareil`: stone, combed back and forth with a wide rake, then drawn through a fine comb.
 * - `feathered`: bands of ink across the bath, then combed through in alternating directions.
 */
export function marblingPatternOps(pattern: MarblingPattern, width: number, height: number, inks: readonly string[], seed: number): MarblingOp[] {
  const rnd = marblingRandom(seed);
  const ops: MarblingOp[] = [];
  const size = Math.sqrt(width * height);
  const stone = (count: number, rMin: number, rMax: number) => {
    for (let i = 0; i < count; i++) ops.push(marblingDrop(rnd() * width, rnd() * height, rMin + rnd() * (rMax - rMin), inks[i % inks.length]!));
  };
  if (pattern === 'stone') {
    stone(110, size * 0.03, size * 0.08);
  } else if (pattern === 'nonpareil') {
    stone(200, size * 0.025, size * 0.06);
    const rake = Math.max(16, width / 8);
    const passes = Math.max(2, Math.round(height / rake));
    for (let i = 0; i < passes; i++) {
      const y = (i + 0.5) * (height / passes);
      const from = i % 2 ? { x: width, y } : { x: 0, y };
      const to = i % 2 ? { x: 0, y } : { x: width, y };
      ops.push(...marblingCombLines(from, to, 1, 0, 0.25, size * 0.02));
    }
    const fine = Math.max(4, width / 40);
    ops.push(...marblingCombLines({ x: width / 2, y: 0 }, { x: width / 2, y: height }, Math.ceil(width / fine) + 1, fine, 0.12, Math.max(1.5, fine * 0.2)));
  } else {
    const bands = Math.max(6, Math.round(height / (size * 0.05)));
    const r = (height / bands) * 0.55;
    for (let b = 0; b < bands; b++) {
      const y = (b + 0.5) * (height / bands);
      const ink = inks[b % inks.length]!;
      for (let x = r; x < width + r; x += r * 1.6) ops.push(marblingDrop(x + (rnd() - 0.5) * r * 0.3, y, r, ink));
    }
    const teeth = Math.max(6, Math.round(width / (size * 0.06)));
    for (let i = 0; i < teeth; i++) {
      const x = (i + 0.5) * (width / teeth);
      const from = i % 2 ? { x, y: height } : { x, y: 0 };
      const to = i % 2 ? { x, y: 0 } : { x, y: height };
      ops.push(...marblingCombLines(from, to, 1, 0, 0.18, size * 0.015));
    }
  }
  return ops;
}
