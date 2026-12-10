/**
 * Echo paint (#838): a stroke that repeats itself. After `delay` simulated seconds a copy of the
 * stroke paints itself, then another, up to `count` echoes, each one smaller and fainter by
 * `decay` and moved a little further by the drift (`dx`, `dy`, `rotate`, `scale`).
 *
 * The echoes are not painted with the stroke: the stroke's commit schedules them on the
 * document's echo clock (`doc.echoes`, in the same undo step, so undoing the stroke drops the
 * echoes not yet painted), and `advanceEchoes` moves the clock on and paints the ones that are
 * due. Time passing is never an undo step. Each echo is the recorded stroke replayed through the
 * echo's transform with a weaker brush, so echoes are deterministic from the stroke and its seed:
 * only the schedule is saved.
 */

import { dsincos } from '../paint/wet/flow';

/** A 2D affine map `[a, b, c, d, e, f]`: x' = a·x + b·y + e, y' = c·x + d·y + f (as `strokes.ts`'s `Affine`). */
type Affine = [number, number, number, number, number, number];

/** `a ∘ b` (b first). Kept here so the brush model can import this file without the stroke module. */
const compose = (a: Affine, b: Affine): Affine => [a[0] * b[0] + a[1] * b[2], a[0] * b[1] + a[1] * b[3], a[2] * b[0] + a[3] * b[2], a[2] * b[1] + a[3] * b[3], a[0] * b[4] + a[1] * b[5] + a[4], a[2] * b[4] + a[3] * b[5] + a[5]];

/** The engines whose strokes can echo: brushes that lay marks from the pen path alone. */
export const ECHO_ENGINES = ['dab', 'mixer', 'particle', 'bristle', 'impasto'] as const;

/** At most this many echoes are pending on a painting at once. */
export const MAX_PENDING_ECHOES = 64;

/** The most simulated seconds one `advanceEchoes` call moves the clock. */
export const MAX_ECHO_ADVANCE = 120;

/** A brush's echo settings (engine form, every field present). */
export interface EchoSettings {
  /** How many echoes follow the stroke, 1..8 (default 3). */
  count: number;
  /** Simulated seconds between echoes, 0.1..10 (default 1). */
  delay: number;
  /** How much size and opacity each echo loses against the one before, 0..0.9 (default 0.3). */
  decay: number;
  /** How far each echo moves right of the one before, px, -500..500 (default 16). */
  dx: number;
  /** How far each echo moves down from the one before, px, -500..500 (default 16). */
  dy: number;
  /** How far each echo turns against the one before, degrees clockwise, -90..90 (default 0). */
  rotate: number;
  /** How much each echo grows against the one before, 0.5..1.5 (default 1). */
  scale: number;
}

export const DEFAULT_ECHO: Readonly<EchoSettings> = { count: 3, delay: 1, decay: 0.3, dx: 16, dy: 16, rotate: 0, scale: 1 };

const round4 = (v: number) => Math.round(v * 10000) / 10000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Echo settings with every field in range (`fallback` fills the missing ones). */
export function normalizeEcho(input: unknown, fallback: EchoSettings = DEFAULT_ECHO): EchoSettings {
  const e = (input && typeof input === 'object' ? input : {}) as Partial<EchoSettings>;
  return {
    count: Math.round(clamp(num(e.count, fallback.count), 1, 8)),
    delay: round4(clamp(num(e.delay, fallback.delay), 0.1, 10)),
    decay: round4(clamp(num(e.decay, fallback.decay), 0, 0.9)),
    dx: round4(clamp(num(e.dx, fallback.dx), -500, 500)),
    dy: round4(clamp(num(e.dy, fallback.dy), -500, 500)),
    rotate: round4(clamp(num(e.rotate, fallback.rotate), -90, 90)),
    scale: round4(clamp(num(e.scale, fallback.scale), 0.5, 1.5)),
  };
}

/** One echo waiting on the echo clock. */
export interface PendingEcho {
  /** `e1`, `e2`, … */
  id: string;
  /** The recorded stroke it repeats. */
  strokeId: string;
  /** Which echo of the stroke it is, 1..count. */
  n: number;
  /** When it paints, in simulated seconds on the document's echo clock. */
  at: number;
}

/** The document's echo clock and the echoes waiting on it. */
export interface EchoState {
  /** Simulated seconds the echo clock has run. */
  clock: number;
  /** The number of the next echo id. */
  next: number;
  /** Echoes not yet painted, by time. */
  pending: PendingEcho[];
}

/** The echo state as saved (a copy). */
export function echoStateToJSON(s: EchoState): EchoState {
  return { clock: s.clock, next: s.next, pending: s.pending.map((e) => ({ ...e })) };
}

/** Echo state read from JSON, or `null` when it is not one. */
export function echoStateFromJSON(raw: unknown): EchoState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  if (!finite(r.clock) || r.clock < 0 || !Number.isInteger(r.next) || (r.next as number) < 1 || !Array.isArray(r.pending)) return null;
  const pending: PendingEcho[] = [];
  for (const p of r.pending as unknown[]) {
    if (!p || typeof p !== 'object') continue;
    const e = p as Record<string, unknown>;
    if (typeof e.id !== 'string' || typeof e.strokeId !== 'string' || !Number.isInteger(e.n) || (e.n as number) < 1 || !finite(e.at)) continue;
    if (pending.length < MAX_PENDING_ECHOES) pending.push({ id: e.id, strokeId: e.strokeId, n: e.n as number, at: e.at });
  }
  return { clock: r.clock, next: r.next as number, pending };
}

/**
 * The map from the stroke to its `n`th echo: the drift step (turn and grow about the stroke's
 * centre, then move by dx, dy) applied `n` times.
 */
export function echoMap(echo: EchoSettings, center: { x: number; y: number }, n: number): Affine {
  const [sin, cos] = dsincos((echo.rotate * Math.PI) / 180);
  const a = cos * echo.scale;
  const b = sin * echo.scale;
  // One step: p ↦ R·S·(p − c) + c + (dx, dy).
  const step: Affine = [a, 0 - b, b, a, center.x + echo.dx - (a * center.x - b * center.y), center.y + echo.dy - (b * center.x + a * center.y)];
  let m: Affine = [1, 0, 0, 1, 0, 0];
  for (let i = 0; i < n; i++) m = compose(step, m);
  return m;
}

/** How strong echo `n` is against the stroke (its size and opacity factor). */
export function echoStrength(echo: EchoSettings, n: number): number {
  return round4((1 - echo.decay) ** n);
}

/** The centre of a stroke's points (their mean). */
export function strokeCenter(points: readonly { x: number; y: number }[]): { x: number; y: number } {
  let sx = 0;
  let sy = 0;
  for (const p of points) {
    sx += p.x;
    sy += p.y;
  }
  return { x: sx / points.length, y: sy / points.length };
}
