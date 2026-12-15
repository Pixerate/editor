/**
 * Undead paint (#834): paint that cannot be killed in the ordinary way. Erase a stroke laid with an
 * `undead` brush, or paint over it, and after `rise` simulated seconds it seeps back through
 * whatever covered it, fainter by `fade` each time, until its `lives` run out or it is sealed.
 * It seeps back unevenly, as living paint grows (`chaos`): from a few seed points along the old
 * path it creeps out in fragments that wander off the line, with thin tendrils, seeded per return
 * (`undeadReturnPieces`), so every return differs but replays the same.
 *
 * Every undead stroke is watched (`doc.undead`): a later change (any undo step) that alters the
 * pixels in its bounds on its layer schedules a rise on the undead clock, so undoing the erase
 * also cancels the rise. `advanceUndead` moves the clock on and repaints the due strokes as new
 * recorded strokes, like echoes, without an undo step. Clearing or deleting the layer, removing
 * the stroke, or sealing it lays it to rest.
 *
 * This module imports nothing from the stroke or brush modules (it is read by the brush model).
 */

/** The engines whose strokes can be undead (the dry mark engines, as for echoes). */
export const UNDEAD_ENGINES = ['dab', 'mixer', 'impasto', 'particle', 'bristle'] as const;

/** At most this many undead strokes are watched on a painting; later ones are not. */
export const MAX_UNDEAD = 64;

/** The most simulated seconds one `advanceUndead` call moves the clock. */
export const MAX_UNDEAD_ADVANCE = 120;

/** A brush's undead settings (engine form, every field present). */
export interface UndeadSettings {
  /** Simulated seconds after the stroke is erased or covered before it seeps back, 0.5..60. */
  rise: number;
  /** Opacity each return loses against the stroke, 0..0.9. */
  fade: number;
  /** How many times it comes back, 1..9. */
  lives: number;
  /** How unevenly it seeps back, 0..1: 0 comes back as an exact copy of the stroke; 1 creeps back wildly. */
  chaos: number;
}

export const DEFAULT_UNDEAD: Readonly<UndeadSettings> = { rise: 5, fade: 0.25, lives: 3, chaos: 0.5 };

const round4 = (v: number) => Math.round(v * 10000) / 10000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Undead settings with every field in range (`fallback` fills the missing ones). */
export function normalizeUndead(input: unknown, fallback: UndeadSettings = DEFAULT_UNDEAD): UndeadSettings {
  const u = (input && typeof input === 'object' ? input : {}) as Partial<UndeadSettings>;
  return {
    rise: round4(clamp(num(u.rise, fallback.rise), 0.5, 60)),
    fade: round4(clamp(num(u.fade, fallback.fade), 0, 0.9)),
    lives: Math.round(clamp(num(u.lives, fallback.lives), 1, 9)),
    chaos: round4(clamp(num(u.chaos, fallback.chaos), 0, 1)),
  };
}

/** How strong return `n` (1-based) is against the stroke: its opacity factor, `(1 - fade)^n`. */
export function undeadStrength(u: UndeadSettings, n: number): number {
  return round4(Math.pow(1 - u.fade, n));
}

/** A rectangle in document pixels. */
export interface UndeadRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** One watched undead stroke. */
export interface UndeadEntry {
  /** `u1`, `u2`, … */
  id: string;
  /** The recorded stroke that comes back. */
  strokeId: string;
  layerId: string;
  /** What the stroke painted, document px: a change here disturbs it. */
  bounds: UndeadRect;
  /** How many times it has come back. */
  risen: number;
  /** When it rises, on the undead clock; `null` while it rests undisturbed. */
  at: number | null;
}

/** The document's undead clock and the strokes it watches. */
export interface UndeadState {
  /** Simulated seconds the undead clock has run. */
  clock: number;
  /** The number of the next id. */
  next: number;
  /** The watched strokes, in the order they were laid. */
  entries: UndeadEntry[];
}

const rect = (r: unknown): UndeadRect | null => {
  if (!r || typeof r !== 'object') return null;
  const o = r as Record<string, unknown>;
  const ok = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  return ok(o.x) && ok(o.y) && ok(o.width) && ok(o.height) && o.width > 0 && o.height > 0 ? { x: o.x, y: o.y, width: o.width, height: o.height } : null;
};

/** Undead state as saved (a copy). */
export function undeadStateToJSON(s: UndeadState): UndeadState {
  return { clock: s.clock, next: s.next, entries: s.entries.map((e) => ({ ...e, bounds: { ...e.bounds } })) };
}

/** Undead state read from JSON, or `null` when it is not one. */
export function undeadStateFromJSON(raw: unknown): UndeadState | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.clock !== 'number' || !Number.isFinite(o.clock) || o.clock < 0 || !Number.isInteger(o.next) || (o.next as number) < 1 || !Array.isArray(o.entries)) return null;
  const entries: UndeadEntry[] = [];
  for (const r of o.entries as unknown[]) {
    if (entries.length >= MAX_UNDEAD || !r || typeof r !== 'object') continue;
    const e = r as Record<string, unknown>;
    const bounds = rect(e.bounds);
    if (typeof e.id !== 'string' || typeof e.strokeId !== 'string' || typeof e.layerId !== 'string' || !bounds || !Number.isInteger(e.risen) || (e.risen as number) < 0) continue;
    const at = typeof e.at === 'number' && Number.isFinite(e.at) ? e.at : null;
    entries.push({ id: e.id, strokeId: e.strokeId, layerId: e.layerId, bounds, risen: e.risen as number, at });
  }
  return { clock: o.clock, next: o.next as number, entries };
}

/** An entry as the tools describe it: its state and, when it is rising, the seconds until it does. */
export function describeUndead(e: UndeadEntry, clock: number, lives: number): { id: string; strokeId: string; layerId: string; bounds: UndeadRect; risen: number; livesLeft: number; state: 'resting' | 'rising'; in: number | null } {
  return {
    id: e.id,
    strokeId: e.strokeId,
    layerId: e.layerId,
    bounds: { ...e.bounds },
    risen: e.risen,
    livesLeft: Math.max(0, lives - e.risen),
    state: e.at === null ? 'resting' : 'rising',
    in: e.at === null ? null : Math.max(0, round4(e.at - clock)),
  };
}

/** A pen sample as undead returns read and write it (the engine's `PenPoint`). */
export interface UndeadPenPoint {
  x: number;
  y: number;
  pressure?: number;
  t?: number;
  tiltX?: number;
  tiltY?: number;
  altitude?: number;
  azimuth?: number;
  twist?: number;
}

const PEN_KEYS = ['pressure', 't', 'tiltX', 'tiltY', 'altitude', 'azimuth', 'twist'] as const;

/** One stroke a return paints: a fragment of the old path, or a tendril off it. */
export interface UndeadPiece<E extends { from: number }> {
  /** `fragment`: a part of the old path, grown from a seed point; `tendril`: a thin thread off it. */
  kind: 'fragment' | 'tendril';
  points: UndeadPenPoint[];
  /** The tip size against the stroke's (1 for fragments). */
  size: number;
  /** The stroke's portal exits, re-indexed to these points (tendrils open none). */
  exits: E[];
}

/**
 * The path a stroke's dabs follow (the engine's `PenSmoother`, then its catch-up to the last raw
 * sample): exponential smoothing of position by `smoothing` and of pressure by `pressureSmoothing`
 * (each 0..0.95). A return is grown along this path and painted without smoothing, so it keeps to
 * the stroke as painted.
 */
export function undeadSmoothedPath(points: readonly UndeadPenPoint[], smoothing: number, pressureSmoothing: number): UndeadPenPoint[] {
  const a = 1 - Math.min(0.95, Math.max(0, smoothing));
  const ap = 1 - Math.min(0.95, Math.max(0, pressureSmoothing));
  const pr = (p: UndeadPenPoint) => (typeof p.pressure === 'number' && Number.isFinite(p.pressure) ? Math.min(1, Math.max(0, p.pressure)) : 1);
  const out: UndeadPenPoint[] = [];
  let x = 0;
  let y = 0;
  let pressure = 1;
  points.forEach((p, i) => {
    if (i === 0) {
      x = p.x;
      y = p.y;
      pressure = pr(p);
      out.push({ ...p });
      return;
    }
    x = x + (p.x - x) * a;
    y = y + (p.y - y) * a;
    pressure = pressure + (pr(p) - pressure) * ap;
    out.push({ ...p, x, y, pressure });
  });
  const last = points[points.length - 1];
  if (points.length > 1 && (last.x !== x || last.y !== y)) out.push({ ...last, pressure });
  return out;
}

/** The most samples one piece of a return has. */
const MAX_PIECE_POINTS = 256;

const hash32 = (x: number): number => {
  let h = x | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return (h ^ (h >>> 16)) >>> 0;
};

/** The seed of return `n` of a stroke painted with `seed`. */
export function undeadReturnSeed(seed: number, n: number): number {
  return hash32((seed | 0) ^ Math.imul(n, 0x27d4eb2d));
}

/** A number in [0, 1) from the return's seed and two keys. */
const rnd = (seed: number, a: number, b: number): number => hash32(seed ^ Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b)) / 4294967296;

/** Smooth value noise in -1..1 along `u` (lattice of unit spacing), keyed by `key`. */
const noise = (seed: number, key: number, u: number): number => {
  const j = Math.floor(u);
  const f = u - j;
  const a = rnd(seed, key, j) * 2 - 1;
  const b = rnd(seed, key, j + 1) * 2 - 1;
  return a + (b - a) * (f * f * (3 - 2 * f));
};

const lerpPoint = (a: UndeadPenPoint, b: UndeadPenPoint, f: number): UndeadPenPoint => {
  const p: UndeadPenPoint = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  for (const k of PEN_KEYS) {
    const va = a[k];
    if (va === undefined) continue;
    const vb = b[k];
    p[k] = vb === undefined ? va : va + (vb - va) * f;
  }
  return p;
};

/**
 * The strokes one return of an undead stroke paints (`n` 1-based, `seed` the stroke's seed,
 * `size` its tip size in px). With `chaos` 0 it is the stroke itself. Otherwise the return seeps
 * back the way living paint grows: from a few seed points spaced unevenly along the path, each
 * fragment creeps out along it to meet its neighbours (overlapping some, falling short of others),
 * wandering off the line by up to `0.4 × chaos` tip sizes on smooth noise, and thin tendrils (0.4 of
 * the tip) reach off the path. Everything is drawn from `undeadReturnSeed(seed, n)` with integer
 * hashing and plain arithmetic, so the Swift port paints the same pieces.
 */
export function undeadReturnPieces<E extends { from: number }>(points: readonly UndeadPenPoint[], size: number, chaos: number, seed: number, n: number, exits: readonly E[] = []): UndeadPiece<E>[] {
  if (!(chaos > 0) || !points.length) return [{ kind: 'fragment', points: points.map((p) => ({ ...p })), size: 1, exits: exits.map((e) => ({ ...e })) }];
  const rs = undeadReturnSeed(seed, n) | 0;
  const tip = Math.max(1, size);
  const count = points.length;
  // Arc length to each sample, and each segment's unit direction (zero-length ones borrow a neighbour's).
  const cum = new Array<number>(count).fill(0);
  const dirs: Array<[number, number] | null> = [];
  for (let i = 1; i < count; i++) {
    const dx = points[i].x - points[i - 1].x;
    const dy = points[i].y - points[i - 1].y;
    const len = Math.sqrt(dx * dx + dy * dy);
    cum[i] = cum[i - 1] + len;
    dirs.push(len > 0 ? [dx / len, dy / len] : null);
  }
  for (let i = 1; i < dirs.length; i++) if (!dirs[i]) dirs[i] = dirs[i - 1];
  for (let i = dirs.length - 2; i >= 0; i--) if (!dirs[i]) dirs[i] = dirs[i + 1];
  const total = cum[count - 1];
  const pieces: UndeadPiece<E>[] = [];
  if (!(total > 0)) {
    // A single dab: it comes back nudged off its spot.
    const ox = (rnd(rs, 0, 0) * 2 - 1) * chaos * tip * 0.25;
    const oy = (rnd(rs, 0, 1) * 2 - 1) * chaos * tip * 0.25;
    return [{ kind: 'fragment', points: points.map((p) => ({ ...p, x: p.x + ox, y: p.y + oy })), size: 1, exits: exits.map((e) => ({ ...e })) }];
  }
  // The point at arc `a`, and the unit direction of the path there.
  const at = (a: number): { p: UndeadPenPoint; d: [number, number] } => {
    let i = 0;
    while (i < count - 2 && cum[i + 1] < a) i++;
    const seg = cum[i + 1] - cum[i];
    const f = seg > 0 ? Math.min(1, Math.max(0, (a - cum[i]) / seg)) : 0;
    return { p: lerpPoint(points[i], points[i + 1], f), d: dirs[i] ?? [1, 0] };
  };
  // Seed points: one per four tip sizes of path, 1..5, each pushed off its even spot.
  const k = Math.min(5, Math.max(1, Math.floor(total / (4 * tip)) + 1));
  const span = total / k;
  const seeds: number[] = [];
  for (let i = 0; i < k; i++) seeds.push(Math.min(total, Math.max(0, (i + 0.5) * span + (rnd(rs, i, 0) - 0.5) * span * 0.5 * chaos)));
  const step = Math.max(1, tip * 0.5);
  const amp = chaos * tip * 0.4;
  const wavelength = tip * 2;
  for (let i = 0; i < k; i++) {
    const s = seeds[i];
    const back = i === 0 ? s : s - (seeds[i - 1] + s) / 2;
    const ahead = i === k - 1 ? total - s : (s + seeds[i + 1]) / 2 - s;
    const lo = Math.max(0, s - back * (1 + chaos * (0.5 * rnd(rs, i, 1) - 0.2)));
    const hi = Math.min(total, s + ahead * (1 + chaos * (0.5 * rnd(rs, i, 2) - 0.2)));
    const m = Math.min(MAX_PIECE_POINTS - 1, Math.max(1, Math.ceil((hi - lo) / step)));
    const out: UndeadPenPoint[] = [];
    const arcs: number[] = [];
    for (let q = 0; q <= m; q++) {
      const a = lo + ((hi - lo) * q) / m;
      const { p, d } = at(a);
      const off = amp * noise(rs, 100 + i, a / wavelength);
      out.push({ ...p, x: p.x - d[1] * off, y: p.y + d[0] * off });
      arcs.push(a);
    }
    const moved: E[] = [];
    for (const e of exits) {
      const from = cum[Math.min(count - 1, Math.max(0, e.from))];
      if (from > hi) continue;
      let j = 0;
      while (j < arcs.length - 1 && arcs[j] < from) j++;
      moved.push({ ...e, from: j });
    }
    pieces.push({ kind: 'fragment', points: out, size: 1, exits: moved });
  }
  // Tendrils: thin threads that reach off the path and meander.
  const tendrils = Math.floor(chaos * (k + 1) + 0.5);
  for (let j = 0; j < tendrils; j++) {
    const { p, d } = at(rnd(rs, 200 + j, 0) * total);
    const side = rnd(rs, 200 + j, 1) < 0.5 ? -1 : 1;
    const along = (rnd(rs, 200 + j, 2) * 2 - 1) * 0.8;
    let dx = -d[1] * side + d[0] * along;
    let dy = d[0] * side + d[1] * along;
    let len = Math.sqrt(dx * dx + dy * dy);
    dx /= len;
    dy /= len;
    const reach = tip * (0.6 + rnd(rs, 200 + j, 3)) * (0.5 + chaos);
    const steps = 5;
    const base: UndeadPenPoint = { x: p.x, y: p.y };
    if (p.pressure !== undefined) base.pressure = p.pressure;
    const out: UndeadPenPoint[] = [base];
    let x = p.x;
    let y = p.y;
    for (let q = 1; q <= steps; q++) {
      const turn = (rnd(rs, 200 + j, 10 + q) * 2 - 1) * 0.6 * chaos;
      const nx = dx - dy * turn;
      const ny = dy + dx * turn;
      len = Math.sqrt(nx * nx + ny * ny);
      dx = nx / len;
      dy = ny / len;
      x += (dx * reach) / steps;
      y += (dy * reach) / steps;
      const pt: UndeadPenPoint = { x, y };
      if (p.pressure !== undefined) pt.pressure = p.pressure;
      out.push(pt);
    }
    pieces.push({ kind: 'tendril', points: out, size: 0.4, exits: [] });
  }
  return pieces;
}
