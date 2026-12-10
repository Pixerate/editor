/**
 * Surfaces (#967, #959): what a painting is on, beyond the paper's numbers. A surface names a
 * ground (`id`, `name`, `family`, `tier`); the paper stays as it is and is the surface's ground.
 * Later issues add the rule parameters a surface carries (property maps, fields, deposit and time
 * rules) as further keys of the surface; keys this version does not know are kept and written
 * back, so a painting saved by a later version keeps its surface here.
 *
 * Not to be confused with `BrushHostProfile.surfaces` (`brushes/profiles.ts`), which names the
 * media kinds a host paints (dry, wet, thick), nor with the raster `TiledSurface` of a layer.
 *
 * The catalog (`SURFACE_LIBRARY`) is shared by every host and agent: the grounded family is the
 * paper library, one surface per paper; stranger families join as engine support lands. Hosts
 * group it with `SURFACE_GROUPINGS` (the paint UI contract's `surfaceGroupings`), from ordinary to
 * strange.
 */

import { PAPER_LIBRARY, type PaperSettings } from './paper';
import type { RoomLightSettings } from './glow';
import type { HeatSource, UvLightSettings } from './heat';
import type { PaintAgeInput } from './age';
import type { SymmetryGuide } from './guides';
import type { WetTilt } from '../paint/wet/model';
import type { WetFlowSpec, WetTerrainSpec } from '../paint/wet/flow';
import type { SurfaceWarp } from './surface-rules';
import type { SurfaceDeposit } from './surface-deposit';
import type { GroundLifeSettings } from './ground-life';
import type { GroundMemorySettings } from './ground-memory';

/**
 * Surface families, from ordinary to strange: `grounded` papers and panels, grounds built from
 * canvas `field`s (magnets, heat, light, tilt, flow), grounds whose `rule`s change where paint
 * lands, and grounds that act on the paint over `time`.
 */
export type SurfaceFamily = 'grounded' | 'field' | 'rule' | 'time';

export const SURFACE_FAMILIES: readonly SurfaceFamily[] = ['grounded', 'field', 'rule', 'time'];

/** Each family's tier: 1 (ordinary) .. 4 (strange). */
export const SURFACE_TIERS: Readonly<Record<SurfaceFamily, number>> = { grounded: 1, field: 2, rule: 3, time: 4 };

/** The highest tier. */
export const MAX_SURFACE_TIER = 4;

/** The longest surface id and name a document keeps. */
export const MAX_SURFACE_ID = 64;
export const MAX_SURFACE_NAME = 120;

/**
 * The surface of a painting. `id` is a `SURFACE_LIBRARY` id (or a host's own); any other keys are
 * rule parameters, kept as read.
 */
export interface PaintSurface {
  id: string;
  name: string;
  family: SurfaceFamily;
  /** 1 (ordinary) .. 4 (strange), from the family unless set. */
  tier: number;
  [rule: string]: unknown;
}

/** A magnet a surface places, in document pixels. */
export interface SurfaceMagnet {
  x: number;
  y: number;
  strength?: number;
  radius?: number;
}

/** A heat source a surface holds, in document pixels (#963). */
export interface SurfaceHeatSource {
  x: number;
  y: number;
  /** Radius in px, 1..512 (default `DEFAULT_SURFACE_HEAT_RADIUS`). */
  radius?: number;
  /** Temperature at the centre, 0..1 (default `DEFAULT_SURFACE_HEAT_TEMPERATURE`). */
  temperature?: number;
}

/** A surface heat source's radius (px) and centre temperature when not given. */
export const DEFAULT_SURFACE_HEAT_RADIUS = 64;
export const DEFAULT_SURFACE_HEAT_TEMPERATURE = 0.8;
/** The most heat sources one surface holds. */
export const MAX_SURFACE_HEAT_SOURCES = 16;

/**
 * What a surface sets besides its identity (#960), all applied with the surface as one undo step:
 * paper settings on top of its paper preset (`set_paper` fields), the UV light, the ageing preview,
 * symmetry, the magnets on the canvas (they replace any there), the heat sources it holds warm
 * (#963: the heat field never cools below them while time passes), and a tilt bias, a current and
 * a terrain for wet paint. A surface owns what it sets:
 * the next surface puts anything this one set and it doesn't back to its default.
 */
export interface SurfaceSettings {
  paper?: Record<string, unknown>;
  uvLight?: Partial<UvLightSettings>;
  /** The room's ordinary light (`set_room_light`): a dark room shows only paint that gives light. */
  roomLight?: Partial<RoomLightSettings>;
  age?: PaintAgeInput;
  symmetry?: Partial<SymmetryGuide>;
  magnets?: SurfaceMagnet[];
  heat?: SurfaceHeatSource[];
  /**
   * A tilt bias (#963): added to the canvas tilt (`set_canvas_tilt`, which a host may drive from a
   * device's accelerometer) for the water, so a slanted ground keeps working on a tilting tablet.
   */
  tilt?: Partial<WetTilt>;
  /**
   * A current (#962): the flow map every wet layer without its own runs with (`set_flow_map`
   * fields but `center`: swirl and radial currents turn about the canvas centre).
   */
  flow?: Partial<WetFlowSpec>;
  /**
   * A terrain (#962): the ground's large-scale height, whose downhill is added to every wet layer's
   * flow, so wet paint runs off ridges and pools in hollows.
   */
  terrain?: Partial<WetTerrainSpec>;
  /**
   * Magnetism (#963): how strongly the painting's magnets pull ordinary wet pigment, not only
   * ferrofluid: `strength` -1..1, below 0 pushing it away (either pole attracts, like iron filings).
   */
  magnetism?: { strength?: number };
  /**
   * A clock (#965): how the ground acts on wet paint as time passes. `rate` (0.25..4, default 1) runs
   * wet time faster or slower on it; `drink` (0..1, default 0) is added to every wet layer's
   * evaporation, a thirsty ground.
   */
  clock?: { rate?: number; drink?: number };
  /**
   * Water (#962): the thickest and quickest-drying water any wet layer runs with on this ground,
   * `viscosity` and `evaporation` caps 0..1 (default 1, no cap), so a current, terrain or tilt has
   * thin, slow-drying water to move on a full-size sheet. New layers run with it too.
   */
  water?: { viscosity?: number; evaporation?: number };
  /**
   * Memory (#965): the ground remembers paint taken off it and brings it back under the paint as
   * ground time passes: `halfLife` ground hours for half of it (0.05..1000, default 1), `show` how much
   * is remembered (0.05..1, default 1; less leaves a palimpsest), `whileClosed` whether time passes
   * while the painting is closed (default false).
   */
  memory?: Partial<GroundMemorySettings>;
  /**
   * Life (#965): the ground sows mycelium spores into the lowest paint layer as ground time passes,
   * `spores` per ground hour, and grows its colonies `growth` culture ticks per ground hour, so they
   * grow through the paint (`size`, `color`, `reach`, `appetite`, `digest`, `glow` shape them;
   * `whileClosed` keeps them growing while the painting is closed).
   */
  life?: Partial<GroundLifeSettings>;
  /** A warp (#964): bends every stroke as it is laid (twist, pinch, bulge or wave). */
  warp?: Partial<SurfaceWarp>;
  /**
   * Mirrors (#964): copies of every stroke on top of the symmetry guide's, about the canvas centre
   * (`set_symmetry` fields but `center`), so a hall-of-mirrors ground works without the guides.
   */
  mirrors?: Partial<Omit<SymmetryGuide, 'center'>>;
  /**
   * Deposit (#964): how the ground takes dry paint laid on it. A multiplier map (`pattern` noise,
   * bands or rings, down to `low`) thins each stroke in places, and `repel` makes paint thinner than
   * that bead up into droplets of `bead` px and lift between them, a waxy or oily ground.
   */
  deposit?: Partial<SurfaceDeposit>;
}

/** The kinds of setting a surface can own, in the order they apply. */
export const SURFACE_SETTING_KINDS = ['paper', 'uvLight', 'roomLight', 'age', 'symmetry', 'magnets', 'heat', 'tilt', 'flow', 'terrain', 'magnetism', 'clock', 'water', 'memory', 'life', 'warp', 'mirrors', 'deposit'] as const;
export type SurfaceSettingKind = (typeof SURFACE_SETTING_KINDS)[number];

/** A magnet of a catalog surface: where it sits as a fraction of the canvas (0..1). */
export interface SurfacePresetMagnet {
  u: number;
  v: number;
  strength?: number;
  radius?: number;
}

/** A heat source of a catalog surface: where it sits as a fraction of the canvas (0..1). */
export interface SurfacePresetHeatSource {
  u: number;
  v: number;
  radius?: number;
  temperature?: number;
}

/** A surface of the catalog: the surface, the paper preset that is its ground, and what else it sets. */
export interface SurfacePreset {
  id: string;
  name: string;
  family: SurfaceFamily;
  tier: number;
  /** The paper preset (`PAPER_LIBRARY`) under it. */
  paper: string;
  description: string;
  /** What it sets besides the paper preset; magnets and heat sources sit at fractions of the canvas. */
  settings?: Omit<SurfaceSettings, 'magnets' | 'heat'> & { magnets?: SurfacePresetMagnet[]; heat?: SurfacePresetHeatSource[] };
}

/** A catalog surface made of a paper and nothing else. */
function groundedSurface(p: PaperSettings): SurfacePreset {
  return { id: p.preset, name: p.name, family: 'grounded', tier: SURFACE_TIERS.grounded, paper: p.preset, description: `${p.name}: the paper on its own, with no fields or rules.` };
}

/** Grounds built from canvas fields: a paper with light, ageing, symmetry or magnets that come with it. */
const FIELD_SURFACES: readonly SurfacePreset[] = [
  {
    id: 'magnet-slab',
    name: 'Magnet slab',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'gesso',
    description: 'A grey gesso slab with a strong magnet under its centre: ferrofluid paint is pulled into spikes around it.',
    settings: { paper: { color: '#8f9296', shading: 0.3 }, magnets: [{ u: 0.5, v: 0.5, strength: 1, radius: 240 }] },
  },
  {
    id: 'blacklight-board',
    name: 'Blacklight board',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'smooth',
    description: 'A black board under UV light: daylight paint all but disappears and fluorescent ink glows.',
    settings: { paper: { color: '#16151c' }, uvLight: { on: true, strength: 1.2, ambient: 0.1 } },
  },
  {
    id: 'darkroom',
    name: 'Darkroom',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'smooth',
    description: 'A black board in a room with the lights off: only paint that gives light shows, glow-in-the-dark paint and light paint.',
    settings: { paper: { color: '#0b0b0f' }, roomLight: { level: 0 } },
  },
  {
    id: 'old-master-panel',
    name: 'Old master panel',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'gesso',
    description: 'A gesso panel seen two centuries on: yellowed varnish, craquelure and faded pigment over whatever is painted (a preview; bake_age makes it paint).',
    settings: { paper: { color: '#efe4cc' }, age: { years: 200, varnish: 0.7, cracks: 0.6, fading: 0.4, dust: 0.3 } },
  },
  {
    id: 'kaleidoscope-card',
    name: 'Kaleidoscope card',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'cartridge',
    description: 'Cartridge paper under a kaleidoscope: every stroke paints eight mirrored copies around the centre.',
    settings: { symmetry: { mode: 'kaleidoscope', segments: 8, mirror: true, rotation: 0 } },
  },
  {
    id: 'hotplate',
    name: 'Hotplate',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'gesso',
    description: 'A gesso slab over a hotplate kept warm at its centre: wet paint dries where it is hot, thermochromic paint changes colour, and the warmth spreads out as time passes.',
    settings: { paper: { color: '#d9cdbd' }, heat: [{ u: 0.5, v: 0.5, radius: 160, temperature: 0.9 }] },
  },
  {
    id: 'slanted-easel',
    name: 'Slanted easel',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'cold-pressed',
    description: 'Watercolour paper on an easel slanted 20° towards you: wet washes run down towards the bottom edge, and a tablet’s own tilt adds to the slant.',
    settings: { tilt: { angle: 20, direction: 0 }, water: { viscosity: 0.08, evaporation: 0.15 } },
  },
  {
    id: 'whirlpool-basin',
    name: 'Whirlpool basin',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'smooth',
    description: 'A shallow basin with a slow whirlpool in it: wet paint on every layer is carried round the centre of the canvas while it is wet.',
    settings: { flow: { kind: 'swirl', strength: 0.6, clockwise: true }, water: { viscosity: 0.08, evaporation: 0.15 } },
  },
  {
    id: 'rolling-hills',
    name: 'Rolling hills',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'rough-watercolor',
    description: 'Rough paper laid over low rolling hills: wet washes run off the rises and pool in the hollows between them.',
    settings: { terrain: { kind: 'hills', depth: 0.7, scale: 96, seed: 3 }, water: { viscosity: 0.08, evaporation: 0.15 } },
  },
  {
    id: 'lodestone-board',
    name: 'Lodestone board',
    family: 'field',
    tier: SURFACE_TIERS.field,
    paper: 'cold-pressed',
    description: 'Watercolour paper over two lodestones: every wet wash drifts towards them and gathers round them, like iron filings, not only ferrofluid paint.',
    settings: {
      magnets: [
        { u: 0.3, v: 0.5, strength: 1, radius: 120 },
        { u: 0.7, v: 0.5, strength: -1, radius: 120 },
      ],
      magnetism: { strength: 0.8 },
    },
  },
];

/** Grounds whose rules change where paint lands (#964). */
const RULE_SURFACES: readonly SurfacePreset[] = [
  {
    id: 'whirl-card',
    name: 'Whirl card',
    family: 'rule',
    tier: SURFACE_TIERS.rule,
    paper: 'cartridge',
    description: 'Cartridge paper that twists every stroke round its centre as it is laid: straight lines come out as spirals.',
    settings: { warp: { kind: 'twist', strength: 0.6 } },
  },
  {
    id: 'hall-of-mirrors',
    name: 'Hall of mirrors',
    family: 'rule',
    tier: SURFACE_TIERS.rule,
    paper: 'smooth',
    description: 'A mirrored board: every stroke is painted four times, reflected across both centre lines, with or without the symmetry guide.',
    settings: { mirrors: { mode: 'dual', rotation: 0 } },
  },
  {
    id: 'waxed-board',
    name: 'Waxed board',
    family: 'rule',
    tier: SURFACE_TIERS.rule,
    paper: 'smooth',
    description: 'A board rubbed with wax: full-strength paint takes, but thin strokes, soft edges and glazes bead up into droplets and lift between them.',
    settings: { deposit: { pattern: 'even', repel: 0.6, bead: 4 } },
  },
  {
    id: 'patchy-gesso',
    name: 'Patchy gesso',
    family: 'rule',
    tier: SURFACE_TIERS.rule,
    paper: 'gesso',
    description: 'Unevenly primed gesso that takes paint in patches: every stroke goes on thick in places and thin in others.',
    settings: { deposit: { pattern: 'noise', low: 0.25, scale: 48 } },
  },
];

/** The built-in surface catalog, in tier order. */
/** Surfaces that act on the paint as time passes (#965). */
const TIME_SURFACES: readonly SurfacePreset[] = [
  {
    id: 'thirsty-blotter',
    name: 'Thirsty blotter',
    family: 'time',
    tier: SURFACE_TIERS.time,
    paper: 'cold-pressed',
    description: 'A blotter that drinks the water out of wet paint: washes dry fast where they land and barely spread.',
    settings: { paper: { color: '#efe8f2' }, clock: { drink: 0.4 } },
  },
  {
    id: 'honey-board',
    name: 'Honey board',
    family: 'time',
    tier: SURFACE_TIERS.time,
    paper: 'hot-pressed',
    description: 'Time runs slowly on this ground: wet paint flows and dries at a quarter of its usual pace, so there is long to work into it.',
    settings: { paper: { color: '#f6ecd2' }, clock: { rate: 0.25 } },
  },
  {
    id: 'quickening-ground',
    name: 'Quickening ground',
    family: 'time',
    tier: SURFACE_TIERS.time,
    paper: 'rough-watercolor',
    description: 'Time runs fast on this ground: wet paint blooms, runs and dries at three times its usual pace.',
    settings: { clock: { rate: 3 } },
  },
  {
    id: 'healing-gesso',
    name: 'Healing gesso',
    family: 'time',
    tier: SURFACE_TIERS.time,
    paper: 'gesso',
    description: 'A ground that heals: paint scraped or erased off it creeps back over the next ground hours, until the scar is gone.',
    settings: { memory: { halfLife: 1, show: 1 } },
  },
  {
    id: 'palimpsest-vellum',
    name: 'Palimpsest vellum',
    family: 'time',
    tier: SURFACE_TIERS.time,
    paper: 'hot-pressed',
    description: 'Vellum that remembers: erased strokes surface again as faint ghosts beneath the new work, as they do while the painting is closed.',
    settings: { paper: { color: '#f1e6cf' }, memory: { halfLife: 6, show: 0.35, whileClosed: true } },
  },
  {
    id: 'mould-linen',
    name: 'Mould linen',
    family: 'time',
    tier: SURFACE_TIERS.time,
    paper: 'fine-linen',
    description: 'A living ground: mould rises out of the linen as ground hours pass and threads through the paint, eating and carrying its colour, as it does while the painting is closed.',
    settings: { life: { spores: 2, growth: 120, size: 16, color: '#5d6b3c', appetite: 0.8, digest: 0.2, whileClosed: true } },
  },
];

export const SURFACE_LIBRARY: readonly SurfacePreset[] = [...PAPER_LIBRARY.map(groundedSurface), ...FIELD_SURFACES, ...RULE_SURFACES, ...TIME_SURFACES];

/** One group of the surface catalog: its `id`, display `label`, `tier` and the families it holds. */
export interface SurfaceGroup {
  id: string;
  label: string;
  tier: number;
  families: readonly SurfaceFamily[];
}

/**
 * How a host groups the surface catalog, ordinary to strange (`ui.json` `surfaceGroupings`). A
 * group with no surfaces in the catalog yet is for families still to come; hosts skip it.
 */
export const SURFACE_GROUPINGS: readonly SurfaceGroup[] = [
  { id: 'grounded', label: 'Papers and panels', tier: 1, families: ['grounded'] },
  { id: 'field', label: 'Charged grounds', tier: 2, families: ['field'] },
  { id: 'rule', label: 'Strange grounds', tier: 3, families: ['rule'] },
  { id: 'time', label: 'Living grounds', tier: 4, families: ['time'] },
];

/** A surface of the catalog by id, or `undefined`. */
export function surfacePreset(id: string): SurfacePreset | undefined {
  const s = SURFACE_LIBRARY.find((x) => x.id === id);
  return s ? (JSON.parse(JSON.stringify(s)) as SurfacePreset) : undefined;
}

/** The surface a document has when none was chosen: its paper, as a grounded surface. */
export function surfaceOfPaper(paper: PaperSettings): PaintSurface {
  return { id: paper.preset, name: paper.name, family: 'grounded', tier: SURFACE_TIERS.grounded };
}

/** Keys a surface never keeps (they would change an object's prototype when read back). */
const UNSAFE = new Set(['__proto__', 'constructor', 'prototype']);

/**
 * A saved or given surface with every field in range, or `null` when it has no usable `id`.
 * Missing or unknown fields come from the catalog surface of that id, else the family's defaults.
 * Other keys are kept (as JSON) in the order read.
 */
export function normalizeSurface(raw: unknown): PaintSurface | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === 'string' ? r.id.trim() : '';
  if (!id || id.length > MAX_SURFACE_ID) return null;
  const known = SURFACE_LIBRARY.find((x) => x.id === id);
  const family: SurfaceFamily = SURFACE_FAMILIES.includes(r.family as SurfaceFamily) ? (r.family as SurfaceFamily) : (known?.family ?? 'grounded');
  const tier = typeof r.tier === 'number' && Number.isInteger(r.tier) && r.tier >= 1 && r.tier <= MAX_SURFACE_TIER ? r.tier : SURFACE_TIERS[family];
  const name = typeof r.name === 'string' && r.name.trim() && r.name.trim().length <= MAX_SURFACE_NAME ? r.name.trim() : (known?.name ?? id);
  const out: PaintSurface = { id, name, family, tier };
  for (const [k, v] of Object.entries(r)) {
    if (k === 'id' || k === 'name' || k === 'family' || k === 'tier' || UNSAFE.has(k)) continue;
    const text = JSON.stringify(v);
    if (text !== undefined) out[k] = JSON.parse(text) as unknown;
  }
  return out;
}

/**
 * Checks heat sources a surface is given and fills in their defaults. Returns the sources, or the
 * first problem as a message that says how to fix it.
 */
export function normalizeSurfaceHeat(input: unknown): { sources: Required<SurfaceHeatSource>[] } | { error: string } {
  if (!Array.isArray(input)) return { error: 'heat must be a list of { x, y, radius?, temperature? }.' };
  if (input.length > MAX_SURFACE_HEAT_SOURCES) return { error: `heat has ${input.length} sources; a surface holds at most ${MAX_SURFACE_HEAT_SOURCES}.` };
  const sources: Required<SurfaceHeatSource>[] = [];
  for (let i = 0; i < input.length; i++) {
    const h = input[i] as Partial<SurfaceHeatSource> | null;
    if (!h || typeof h !== 'object' || !Number.isFinite(h.x) || !Number.isFinite(h.y)) return { error: `heat[${i}] needs finite x and y in document pixels.` };
    const radius = h.radius ?? DEFAULT_SURFACE_HEAT_RADIUS;
    if (!(typeof radius === 'number' && Number.isFinite(radius) && radius >= 1 && radius <= 512)) return { error: `heat[${i}]: radius ${h.radius} is out of range; use 1..512 px.` };
    const temperature = h.temperature ?? DEFAULT_SURFACE_HEAT_TEMPERATURE;
    if (!(typeof temperature === 'number' && Number.isFinite(temperature) && temperature >= 0 && temperature <= 1)) return { error: `heat[${i}]: temperature ${h.temperature} is out of range; use 0..1.` };
    sources.push({ x: h.x as number, y: h.y as number, radius, temperature });
  }
  return { sources };
}

/** The heat sources a surface's settings hold (none when it holds none or they don't read). */
export function surfaceHeatSources(settings: SurfaceSettings | undefined): HeatSource[] {
  if (!settings?.heat) return [];
  const r = normalizeSurfaceHeat(settings.heat);
  return 'sources' in r ? r.sources : [];
}

/** A deep copy of a surface (as JSON). */
export function cloneSurface(s: PaintSurface): PaintSurface {
  return JSON.parse(JSON.stringify(s)) as PaintSurface;
}
