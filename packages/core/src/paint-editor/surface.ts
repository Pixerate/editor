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
import type { UvLightSettings } from './heat';
import type { PaintAgeInput } from './age';
import type { SymmetryGuide } from './guides';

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

/**
 * What a surface sets besides its identity (#960), all applied with the surface as one undo step:
 * paper settings on top of its paper preset (`set_paper` fields), the UV light, the ageing preview,
 * symmetry, and the magnets on the canvas (they replace any there). A surface owns what it sets:
 * the next surface puts anything this one set and it doesn't back to its default.
 */
export interface SurfaceSettings {
  paper?: Record<string, unknown>;
  uvLight?: Partial<UvLightSettings>;
  age?: PaintAgeInput;
  symmetry?: Partial<SymmetryGuide>;
  magnets?: SurfaceMagnet[];
}

/** The kinds of setting a surface can own, in the order they apply. */
export const SURFACE_SETTING_KINDS = ['paper', 'uvLight', 'age', 'symmetry', 'magnets'] as const;
export type SurfaceSettingKind = (typeof SURFACE_SETTING_KINDS)[number];

/** A magnet of a catalog surface: where it sits as a fraction of the canvas (0..1). */
export interface SurfacePresetMagnet {
  u: number;
  v: number;
  strength?: number;
  radius?: number;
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
  /** What it sets besides the paper preset; magnets sit at fractions of the canvas. */
  settings?: Omit<SurfaceSettings, 'magnets'> & { magnets?: SurfacePresetMagnet[] };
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
];

/** The built-in surface catalog, in tier order. */
export const SURFACE_LIBRARY: readonly SurfacePreset[] = [...PAPER_LIBRARY.map(groundedSurface), ...FIELD_SURFACES];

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

/** A deep copy of a surface (as JSON). */
export function cloneSurface(s: PaintSurface): PaintSurface {
  return JSON.parse(JSON.stringify(s)) as PaintSurface;
}
