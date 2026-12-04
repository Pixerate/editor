/**
 * Elastic paint (#832): a stroke that stays springy after the pen lifts. The stroke lives on a
 * stroke layer (its pixels are redrawn from its points), and a short chain of nodes along its path
 * acts as a string under tension: each free node is pulled toward the straight line through its
 * neighbours and slowed by damping, so the stroke relaxes and snaps straight between its pinned
 * nodes. Plucking pulls one node aside and lets go. Curing stops it, keeping the shape it has.
 *
 * Stepping is deterministic: fixed 1/30 s steps, every node from the positions before the step
 * (Jacobi), values rounded to 1e-4 after each step, so TypeScript and Swift agree exactly.
 */

/** Where an elastic stroke is held: both ends, the start only, or nowhere. */
export type ElasticPins = 'ends' | 'start' | 'none';
export const ELASTIC_PINS: readonly ElasticPins[] = ['ends', 'start', 'none'];

/** The engines an elastic brush paints with (those a stroke layer redraws). */
export const ELASTIC_ENGINES = ['dab', 'mixer', 'particle', 'bristle'] as const;

/** At most this many elastic strokes are live at once; later ones paint as ordinary strokes. */
export const MAX_ELASTIC = 32;
/** The most nodes in a stroke's chain. */
export const MAX_ELASTIC_NODES = 24;
/** Node spacing along the stroke, px (fewer nodes on short strokes). */
export const ELASTIC_NODE_SPACING = 32;
/** The most simulated seconds one `advanceElastic` call runs. */
export const MAX_ELASTIC_ADVANCE = 60;
/** The fixed timestep, seconds. */
export const ELASTIC_DT = 1 / 30;
/** The farthest a pluck may pull a node, px. */
export const MAX_ELASTIC_PLUCK = 200;
/** How near a pluck must be to a free node, px. */
export const ELASTIC_PLUCK_REACH = 64;
/** Spring and damping scales: acceleration = SPRING·tension·(target − p) − DAMP·damping·v. */
export const ELASTIC_SPRING = 120;
export const ELASTIC_DAMP = 10;

export interface ElasticSettings {
  /** How hard the stroke pulls toward straight, 0.05..1 (default 0.4). */
  tension: number;
  /** How quickly it settles, 0.01..1 (default 0.25; low rings for a long time). */
  damping: number;
  /** Which ends are held (default `ends`). */
  pins: ElasticPins;
}

export const DEFAULT_ELASTIC: Readonly<ElasticSettings> = { tension: 0.4, damping: 0.25, pins: 'ends' };

const round4 = (v: number) => Math.round(v * 10000) / 10000 || 0;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Elastic settings with defaults filled in and values clamped to their ranges. */
export function normalizeElastic(input: unknown, fallback: ElasticSettings = DEFAULT_ELASTIC): ElasticSettings {
  const i = (input && typeof input === 'object' ? input : {}) as Partial<ElasticSettings>;
  return {
    tension: round4(clamp(num(i.tension, fallback.tension), 0.05, 1)),
    damping: round4(clamp(num(i.damping, fallback.damping), 0.01, 1)),
    pins: ELASTIC_PINS.includes(i.pins as ElasticPins) ? (i.pins as ElasticPins) : fallback.pins,
  };
}

/** One live elastic stroke. */
export interface ElasticEntry {
  /** `e1`, `e2`, … */
  id: string;
  strokeId: string;
  layerId: string;
  /** The chain's nodes, document px. */
  nodes: Array<[number, number]>;
  /** Each node's velocity, px/s. */
  velocity: Array<[number, number]>;
  /** Each stroke point's place along the chain, 0..nodes−1. */
  along: number[];
  /** Whether it is still moving (settled strokes are skipped until plucked). */
  moving: boolean;
}

/** An elastic stroke as `list_elastic` describes it. */
export interface ElasticInfo {
  id: string;
  strokeId: string;
  layerId: string;
  tension: number;
  damping: number;
  pins: ElasticPins;
  /** Moving, or settled until plucked. */
  state: 'moving' | 'settled';
  /** The chain's points, document px, from the start of the stroke. */
  path: Array<{ x: number; y: number }>;
}

export interface ElasticState {
  /** Simulated seconds the elastic clock has run. */
  clock: number;
  /** The next id number. */
  next: number;
  entries: ElasticEntry[];
}

/** A chain for these points: nodes evenly along the path, and each point's place on the chain. */
export function elasticChain(points: readonly { x: number; y: number }[]): { nodes: Array<[number, number]>; along: number[] } {
  if (!points.length) return { nodes: [], along: [] };
  const cum = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y));
  const total = cum[cum.length - 1];
  const n = total > 0 ? Math.min(MAX_ELASTIC_NODES, Math.max(2, Math.ceil(total / ELASTIC_NODE_SPACING) + 1)) : 1;
  const nodes: Array<[number, number]> = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = n === 1 ? 0 : (total * k) / (n - 1);
    while (j < points.length - 2 && cum[j + 1] < target) j++;
    const seg = j + 1 < points.length ? cum[j + 1] - cum[j] : 0;
    const t = seg > 0 ? clamp((target - cum[j]) / seg, 0, 1) : 0;
    const a = points[j];
    const b = points[Math.min(j + 1, points.length - 1)];
    nodes.push([round4(a.x + (b.x - a.x) * t), round4(a.y + (b.y - a.y) * t)]);
  }
  const along = cum.map((c) => (total > 0 ? round4((c / total) * (n - 1)) : 0));
  return { nodes, along };
}

/** Whether node `i` of `n` is held by `pins`. */
export function elasticPinned(pins: ElasticPins, i: number, n: number): boolean {
  return (pins !== 'none' && i === 0) || (pins === 'ends' && i === n - 1);
}

/** Where node `i` is pulled: the midpoint of its neighbours, or for a free end the line through the next two. */
function target(nodes: readonly (readonly [number, number])[], i: number): [number, number] {
  const n = nodes.length;
  if (n < 3) return [nodes[i][0], nodes[i][1]];
  if (i === 0) return [2 * nodes[1][0] - nodes[2][0], 2 * nodes[1][1] - nodes[2][1]];
  if (i === n - 1) return [2 * nodes[n - 2][0] - nodes[n - 3][0], 2 * nodes[n - 2][1] - nodes[n - 3][1]];
  return [(nodes[i - 1][0] + nodes[i + 1][0]) / 2, (nodes[i - 1][1] + nodes[i + 1][1]) / 2];
}

/**
 * Runs the chain `steps` fixed steps. Returns the new nodes and velocities and whether it still
 * moves (it settles when every free node is slower than 0.2 px/s and within 0.05 px of where it is
 * pulled; its velocities are then zero).
 */
export function stepElastic(nodes: readonly (readonly [number, number])[], velocity: readonly (readonly [number, number])[], settings: ElasticSettings, steps: number): { nodes: Array<[number, number]>; velocity: Array<[number, number]>; moving: boolean } {
  let p = nodes.map(([x, y]): [number, number] => [x, y]);
  let v = velocity.map(([x, y]): [number, number] => [x, y]);
  const n = p.length;
  const k = ELASTIC_SPRING * settings.tension;
  const c = ELASTIC_DAMP * settings.damping;
  for (let s = 0; s < steps; s++) {
    const np = p.map(([x, y]): [number, number] => [x, y]);
    const nv = v.map(([x, y]): [number, number] => [x, y]);
    let still = true;
    for (let i = 0; i < n; i++) {
      if (elasticPinned(settings.pins, i, n)) {
        nv[i] = [0, 0];
        continue;
      }
      const [tx, ty] = target(p, i);
      const ax = k * (tx - p[i][0]) - c * v[i][0];
      const ay = k * (ty - p[i][1]) - c * v[i][1];
      const vx = round4(v[i][0] + ax * ELASTIC_DT);
      const vy = round4(v[i][1] + ay * ELASTIC_DT);
      nv[i] = [vx, vy];
      np[i] = [round4(p[i][0] + vx * ELASTIC_DT), round4(p[i][1] + vy * ELASTIC_DT)];
    }
    for (let i = 0; i < n; i++) {
      if (elasticPinned(settings.pins, i, n)) continue;
      const [tx, ty] = target(np, i);
      if (Math.hypot(nv[i][0], nv[i][1]) >= 0.2 || Math.hypot(tx - np[i][0], ty - np[i][1]) >= 0.05) still = false;
    }
    p = np;
    v = nv;
    if (still) return { nodes: p, velocity: v.map((): [number, number] => [0, 0]), moving: false };
  }
  return { nodes: p, velocity: v, moving: true };
}

/** The stroke's points moved as its chain moved from `from` to `to` (each point by its place on the chain). */
export function elasticPoints<P extends { x: number; y: number }>(points: readonly P[], along: readonly number[], from: readonly (readonly [number, number])[], to: readonly (readonly [number, number])[]): P[] {
  const n = from.length;
  return points.map((p, i) => {
    const u = clamp(along[i] ?? 0, 0, Math.max(0, n - 1));
    const a = Math.min(Math.floor(u), Math.max(0, n - 1));
    const b = Math.min(a + 1, n - 1);
    const t = u - a;
    const dx = (to[a][0] - from[a][0]) * (1 - t) + (to[b][0] - from[b][0]) * t;
    const dy = (to[a][1] - from[a][1]) * (1 - t) + (to[b][1] - from[b][1]) * t;
    return { ...p, x: round4(p.x + dx), y: round4(p.y + dy) };
  });
}

/** Elastic state as JSON (a deep copy). */
export function elasticStateToJSON(s: ElasticState): ElasticState {
  return {
    clock: s.clock,
    next: s.next,
    entries: s.entries.map((e) => ({ ...e, nodes: e.nodes.map(([x, y]) => [x, y] as [number, number]), velocity: e.velocity.map(([x, y]) => [x, y] as [number, number]), along: [...e.along] })),
  };
}

/** Elastic state read from JSON, or `null` when it is not one. Malformed entries are dropped. */
export function elasticStateFromJSON(raw: unknown): ElasticState | null {
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>;
  const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
  const pairs = (v: unknown): Array<[number, number]> | null => (Array.isArray(v) && v.every((p) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1])) ? (v as [number, number][]).map(([x, y]) => [x, y]) : null);
  if (!finite(o.clock) || o.clock < 0 || !Number.isInteger(o.next) || (o.next as number) < 1 || !Array.isArray(o.entries)) return null;
  const entries: ElasticEntry[] = [];
  for (const r of o.entries as unknown[]) {
    if (entries.length >= MAX_ELASTIC || !r || typeof r !== 'object') continue;
    const e = r as Record<string, unknown>;
    const nodes = pairs(e.nodes);
    const velocity = pairs(e.velocity);
    if (typeof e.id !== 'string' || typeof e.strokeId !== 'string' || typeof e.layerId !== 'string' || !nodes || !velocity || !nodes.length || nodes.length > MAX_ELASTIC_NODES || velocity.length !== nodes.length) continue;
    if (!Array.isArray(e.along) || !e.along.every(finite)) continue;
    entries.push({ id: e.id, strokeId: e.strokeId, layerId: e.layerId, nodes, velocity, along: [...(e.along as number[])], moving: e.moving === true });
  }
  return { clock: o.clock, next: o.next as number, entries };
}
