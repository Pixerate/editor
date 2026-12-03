/**
 * Flow maps: a push on the water at every cell (cells per step², like tilt), from a few generated
 * patterns. Every pattern is computed with + − × ÷ only, so it is the same in every engine.
 */

import type { WetFlowField } from './world';

export type WetFlowKind = 'none' | 'linear' | 'swirl' | 'radial' | 'turbulent';

export const WET_FLOW_KINDS: readonly WetFlowKind[] = ['none', 'linear', 'swirl', 'radial', 'turbulent'];

/** A flow map as settings (saved with the document). */
export interface WetFlowSpec {
  kind: WetFlowKind;
  /** 0..1: how hard it pushes (1 is about as strong as a 25° tilt). */
  strength: number;
  /** `linear`: direction in degrees clockwise from canvas down. */
  angle: number;
  /** `swirl` / `radial`: centre in document pixels (default the canvas centre). */
  center?: { x: number; y: number };
  /** `swirl`: true turns clockwise. */
  clockwise: boolean;
  /** `turbulent`: eddy size in pixels (8..1024). */
  scale: number;
  seed: number;
}

export const DEFAULT_FLOW: Readonly<WetFlowSpec> = { kind: 'none', strength: 0.5, angle: 0, clockwise: true, scale: 120, seed: 1 };

/** Acceleration of a flow map at strength 1, cells per step². */
const FLOW_ACCEL = 0.01;

/** sin and cos of an angle in radians, by range reduction and Taylor series (deterministic). */
export function dsincos(a: number): [number, number] {
  const twoPi = 6.283185307179586;
  let x = a - Math.round(a / twoPi) * twoPi;
  // reduce to [−π/4, π/4] by quadrant
  const q = Math.round(x / (twoPi / 4));
  x -= q * (twoPi / 4);
  const x2 = x * x;
  let s = x;
  let c = 1;
  let ts = x;
  let tc = 1;
  for (let i = 1; i < 12; i++) {
    ts *= -x2 / ((2 * i) * (2 * i + 1));
    tc *= -x2 / ((2 * i - 1) * (2 * i));
    s += ts;
    c += tc;
  }
  switch (((q % 4) + 4) % 4) {
    case 0:
      return [s, c];
    case 1:
      return [c, -s];
    case 2:
      return [-s, -c];
    default:
      return [-c, s];
  }
}

function hash(x: number, y: number, seed: number): number {
  let h = (Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number, seed: number): number {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const fx = x - x0;
  const fy = y - y0;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash(x0, y0, seed);
  const b = hash(x0 + 1, y0, seed);
  const c = hash(x0, y0 + 1, seed);
  const d = hash(x0 + 1, y0 + 1, seed);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

/** Settings with every field in range. */
export function normalizeFlow(raw: Partial<WetFlowSpec> = {}, base: WetFlowSpec = DEFAULT_FLOW): WetFlowSpec {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const kind = WET_FLOW_KINDS.includes(raw.kind as WetFlowKind) ? (raw.kind as WetFlowKind) : base.kind;
  const center = raw.center && Number.isFinite(raw.center.x) && Number.isFinite(raw.center.y) ? { x: raw.center.x, y: raw.center.y } : base.center;
  return {
    kind,
    strength: Math.min(1, Math.max(0, num(raw.strength, base.strength))),
    angle: ((num(raw.angle, base.angle) % 360) + 360) % 360,
    ...(center ? { center } : {}),
    clockwise: typeof raw.clockwise === 'boolean' ? raw.clockwise : base.clockwise,
    scale: Math.min(1024, Math.max(8, num(raw.scale, base.scale))),
    seed: Math.abs(Math.round(num(raw.seed, base.seed))) % 2147483647,
  };
}

/** The flow field of a spec on a canvas, or `null` for `none` (strength is applied by the world). */
export function flowField(spec: WetFlowSpec, width: number, height: number): WetFlowField | null {
  const k = FLOW_ACCEL;
  const cx = spec.center?.x ?? width / 2;
  const cy = spec.center?.y ?? height / 2;
  const r0 = Math.max(width, height) / 2;
  switch (spec.kind) {
    case 'none':
      return null;
    case 'linear': {
      const [s, c] = dsincos((spec.angle * Math.PI) / 180);
      const v = [-s * k, c * k] as const;
      return () => v;
    }
    case 'swirl': {
      const sign = spec.clockwise ? 1 : -1;
      return (x, y) => [(-(y - cy) / r0) * k * sign, ((x - cx) / r0) * k * sign];
    }
    case 'radial':
      return (x, y) => [((x - cx) / r0) * k, ((y - cy) / r0) * k];
    case 'turbulent': {
      // The curl of value noise: divergence-free eddies.
      const sc = spec.scale;
      const e = 0.5;
      return (x, y) => {
        const u = x / sc;
        const v = y / sc;
        const dndy = (valueNoise(u, v + e / sc, spec.seed) - valueNoise(u, v - e / sc, spec.seed)) * sc;
        const dndx = (valueNoise(u + e / sc, v, spec.seed) - valueNoise(u - e / sc, v, spec.seed)) * sc;
        return [dndy * k * 0.5, -dndx * k * 0.5];
      };
    }
  }
}

/**
 * Terrain (#962): a ground's large-scale height, whose downhill pushes the water like a local tilt,
 * so wet paint runs off ridges and pools in valleys. `basin` is lowest at the canvas centre, `dome`
 * highest there, `ridges` are parallel ridges `scale` px apart across `angle`, and `hills` are
 * seeded value-noise hills of about `scale` px. Saved with a surface; the push is added to every
 * wet layer's flow map. Computed with + − × ÷ (and `dsincos`) only, the same in every engine.
 */
export type WetTerrainKind = 'basin' | 'dome' | 'ridges' | 'hills';

export const WET_TERRAIN_KINDS: readonly WetTerrainKind[] = ['basin', 'dome', 'ridges', 'hills'];

export interface WetTerrainSpec {
  kind: WetTerrainKind;
  /** 0..1: how steep it is (1 pushes about as hard as a 25° tilt where it is steepest). */
  depth: number;
  /** `ridges`: ridge spacing; `hills`: hill size; in pixels (16..2048). */
  scale: number;
  /** `ridges`: the direction they run across, degrees clockwise from canvas down. */
  angle: number;
  /** `hills`: pattern seed. */
  seed: number;
}

export const DEFAULT_TERRAIN: Readonly<WetTerrainSpec> = { kind: 'basin', depth: 0.5, scale: 160, angle: 0, seed: 1 };

/** Terrain settings with every field in range; missing fields come from `base`. */
export function normalizeTerrain(raw: Partial<WetTerrainSpec> = {}, base: WetTerrainSpec = DEFAULT_TERRAIN): WetTerrainSpec {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    kind: WET_TERRAIN_KINDS.includes(raw.kind as WetTerrainKind) ? (raw.kind as WetTerrainKind) : base.kind,
    depth: Math.min(1, Math.max(0, num(raw.depth, base.depth))),
    scale: Math.min(2048, Math.max(16, num(raw.scale, base.scale))),
    angle: ((num(raw.angle, base.angle) % 360) + 360) % 360,
    seed: Math.abs(Math.round(num(raw.seed, base.seed))) % 2147483647,
  };
}

/** The push of a terrain's downhill on a canvas (cells per step²), or `null` when it is flat. */
export function terrainField(spec: WetTerrainSpec, width: number, height: number): WetFlowField | null {
  const k = FLOW_ACCEL * spec.depth;
  if (k === 0) return null;
  const cx = width / 2;
  const cy = height / 2;
  const r0 = Math.max(width, height) / 2;
  switch (spec.kind) {
    case 'basin':
      return (x, y) => [(-(x - cx) / r0) * k, (-(y - cy) / r0) * k];
    case 'dome':
      return (x, y) => [((x - cx) / r0) * k, ((y - cy) / r0) * k];
    case 'ridges': {
      // Height 0.5 + 0.5·sin(2π·d / scale) across the ridges (d along `angle`); downhill is −∂h/∂d.
      const [s, c] = dsincos((spec.angle * Math.PI) / 180);
      const dx = -s;
      const dy = c;
      const w = (2 * Math.PI) / spec.scale;
      return (x, y) => {
        const [, cos] = dsincos((x * dx + y * dy) * w);
        return [-cos * dx * k, -cos * dy * k];
      };
    }
    case 'hills': {
      // Downhill of value noise (the gradient, not the curl: water gathers in the hollows).
      const sc = spec.scale;
      const e = 0.5;
      return (x, y) => {
        const u = x / sc;
        const v = y / sc;
        const dndx = (valueNoise(u + e / sc, v, spec.seed) - valueNoise(u - e / sc, v, spec.seed)) * sc;
        const dndy = (valueNoise(u, v + e / sc, spec.seed) - valueNoise(u, v - e / sc, spec.seed)) * sc;
        return [-dndx * k * 0.5, -dndy * k * 0.5];
      };
    }
  }
}

/**
 * How far a terrain at depth 1 raises or lowers the paper height wet paint reads, from its lowest
 * to its highest point (#962): ridges and hilltops block the water and drink less, hollows let it
 * soak in, so pigment settles in the valleys as well as running into them.
 */
export const TERRAIN_HEIGHT_GAIN = 0.6;

/**
 * A terrain's height, 0 (lowest) .. 1 (highest), whose downhill is `terrainField`'s push: the
 * squared distance from the centre for `basin` (1 from the middle of each edge outwards), its
 * opposite for `dome`, `0.5 + 0.5·sin` across `ridges`, the value noise for `hills`. `null` when flat.
 */
export function terrainHeight(spec: WetTerrainSpec, width: number, height: number): ((x: number, y: number) => number) | null {
  if (spec.depth === 0) return null;
  const cx = width / 2;
  const cy = height / 2;
  const r0 = Math.max(width, height) / 2;
  const bowl = (x: number, y: number) => {
    const dx = (x - cx) / r0;
    const dy = (y - cy) / r0;
    return Math.min(1, dx * dx + dy * dy);
  };
  switch (spec.kind) {
    case 'basin':
      return bowl;
    case 'dome':
      return (x, y) => 1 - bowl(x, y);
    case 'ridges': {
      const [s, c] = dsincos((spec.angle * Math.PI) / 180);
      const dx = -s;
      const dy = c;
      const w = (2 * Math.PI) / spec.scale;
      return (x, y) => {
        const [sin] = dsincos((x * dx + y * dy) * w);
        return 0.5 + 0.5 * sin;
      };
    }
    case 'hills':
      return (x, y) => valueNoise(x / spec.scale, y / spec.scale, spec.seed);
  }
}

/** `paperHeight` with a terrain's height added (`TERRAIN_HEIGHT_GAIN × depth` from lowest to highest); unchanged when flat. */
export function withTerrainHeight(paperHeight: (x: number, y: number) => number, spec: WetTerrainSpec | null, width: number, height: number): (x: number, y: number) => number {
  const t = spec ? terrainHeight(spec, width, height) : null;
  if (!t) return paperHeight;
  const k = TERRAIN_HEIGHT_GAIN * spec!.depth;
  return (x, y) => paperHeight(x, y) + k * (t(x, y) - 0.5);
}

/** A flow field times `strength` with a terrain's push added (one field the world runs at strength 1). */
/** A magnet as wet paint feels it (#963): its position, polarity strength (-1..1) and radius (px). */
export interface WetMagnetPull {
  x: number;
  y: number;
  strength: number;
  radius: number;
}

/**
 * The pull of magnets on ordinary wet pigment (#963): towards each magnet when `magnetism` is above 0,
 * away when below, at `|strength| · magnetism` of the flow's full pull, falling to nothing at twice the
 * magnet's radius. Either pole attracts, like iron filings. `null` when nothing pulls.
 */
export function magnetField(magnets: readonly WetMagnetPull[], magnetism: number): WetFlowField | null {
  const pulls = magnets.filter((m) => m.strength !== 0 && m.radius > 0).map((m) => ({ x: m.x, y: m.y, k: 2 * FLOW_ACCEL * magnetism * Math.abs(m.strength), reach: 2 * m.radius }));
  if (magnetism === 0 || !pulls.length) return null;
  return (x, y) => {
    let vx = 0;
    let vy = 0;
    for (const m of pulls) {
      const dx = m.x - x;
      const dy = m.y - y;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d >= m.reach || d < 0.5) continue;
      const u = 1 - d / m.reach;
      const f = (m.k * u * u) / d;
      vx += dx * f;
      vy += dy * f;
    }
    return [vx, vy];
  };
}

/**
 * A gravity well as wet paint feels it (#840): a drawn path (px), its signed pull (`mass` -1..1, below
 * 0 pushes paint away), how far it reaches (px) and how much of the tilt it cancels within its reach
 * (`override` 0..1).
 */
export interface WetGravityPull {
  points: ReadonlyArray<{ x: number; y: number }>;
  mass: number;
  reach: number;
  override: number;
}

/**
 * The pull of gravity wells on wet paint (#840): towards the nearest point of each well's path (away
 * for a negative mass), `2 · FLOW_ACCEL · |mass|` at the path falling to nothing at `reach` px, like a
 * magnet's. Within a well's reach the tilt (`tilt`, the kernel's acceleration in cells per step²) is
 * cancelled by up to `override` times the same falloff, the strongest well's share. `null` when no
 * well pulls or cancels anything.
 */
export function gravityField(wells: readonly WetGravityPull[], tilt: readonly [number, number]): WetFlowField | null {
  const list = wells
    .filter((w) => w.points.length > 0 && w.reach > 0 && (w.mass !== 0 || w.override > 0))
    .map((w) => {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const p of w.points) {
        x0 = Math.min(x0, p.x);
        y0 = Math.min(y0, p.y);
        x1 = Math.max(x1, p.x);
        y1 = Math.max(y1, p.y);
      }
      return { points: w.points, k: 2 * FLOW_ACCEL * w.mass, reach: w.reach, override: w.override, x0: x0 - w.reach, y0: y0 - w.reach, x1: x1 + w.reach, y1: y1 + w.reach };
    });
  if (!list.length) return null;
  return (x, y) => {
    let vx = 0;
    let vy = 0;
    let cancel = 0;
    for (const w of list) {
      if (x < w.x0 || x > w.x1 || y < w.y0 || y > w.y1) continue;
      // The nearest point of the path.
      const pts = w.points;
      let best = Infinity;
      let qx = pts[0]!.x;
      let qy = pts[0]!.y;
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i]!;
        const b = pts[i + 1 < pts.length ? i + 1 : i]!;
        const ex = b.x - a.x;
        const ey = b.y - a.y;
        const len2 = ex * ex + ey * ey;
        let t = len2 > 0 ? ((x - a.x) * ex + (y - a.y) * ey) / len2 : 0;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const px = a.x + t * ex;
        const py = a.y + t * ey;
        const d2 = (px - x) * (px - x) + (py - y) * (py - y);
        if (d2 < best) {
          best = d2;
          qx = px;
          qy = py;
        }
      }
      const d = Math.sqrt(best);
      if (d >= w.reach) continue;
      const u = 1 - d / w.reach;
      if (w.override * u > cancel) cancel = w.override * u;
      if (d < 0.5 || w.k === 0) continue;
      const f = (w.k * u * u) / d;
      vx += (qx - x) * f;
      vy += (qy - y) * f;
    }
    return [vx - tilt[0] * cancel, vy - tilt[1] * cancel];
  };
}

export function withTerrain(flow: WetFlowField | null, strength: number, terrain: WetFlowField): WetFlowField {
  if (!flow) return terrain;
  return (x, y) => {
    const a = flow(x, y);
    const b = terrain(x, y);
    return [a[0] * strength + b[0], a[1] * strength + b[1]];
  };
}
