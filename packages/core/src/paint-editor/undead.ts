/**
 * Undead paint (#834): paint that cannot be killed in the ordinary way. Erase a stroke laid with an
 * `undead` brush, or paint over it, and after `rise` simulated seconds it seeps back through
 * whatever covered it, fainter by `fade` each time, until its `lives` run out or it is sealed.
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
}

export const DEFAULT_UNDEAD: Readonly<UndeadSettings> = { rise: 5, fade: 0.25, lives: 3 };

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
