/**
 * Living grounds (#965): a surface that grows through the paint. As ground time passes the ground
 * sows mycelium spores into the lowest paint layer, preferring spots that hold paint, and grows its
 * colonies there with the biopaint engine (`culture`), so the threads seek, digest and carry the
 * paint as a brush-sown colony does. The ground owns the sowing; the colonies are ordinary cultures
 * once sown (`get_cultures`, `remove_cultures`).
 *
 * Sowing is integer-exact (spore debt in thousandths, sites from `cultureHash32`), so the Swift port
 * sows the same spores at the same sites.
 */

import { cultureHash32, DEFAULT_CULTURE, type CultureSettings } from '../paint/culture';

/** A surface's life settings (`settings.life`). */
export interface GroundLifeSettings {
  /** Spores the ground sows per ground hour (0.1..32, default 2). */
  spores: number;
  /** Culture growth per ground hour, in culture ticks (1..480, default 120). */
  growth: number;
  /** Size of a spore cluster in px, which sets thread reach and width as a brush tip's size does (4..128, default 16). */
  size: number;
  /** Colour of the threads where they have not eaten paint (`#rrggbb`, default `#5d6b3c`). */
  color: string;
  /** How far a colony spreads on bare ground, in cluster sizes (1..100, default 8). */
  reach: number;
  /** How strongly threads steer towards paint (0..1, default 0.8). */
  appetite: number;
  /** How much crossed paint is consumed and faded (0..1, default 0.2). */
  digest: number;
  /** Bioluminescence written into the layer's light channel (0..1, default 0). */
  glow: number;
  /** Whether the ground keeps growing while the painting is closed (default false). */
  whileClosed: boolean;
}

export const DEFAULT_GROUND_LIFE: Readonly<GroundLifeSettings> = {
  spores: 2,
  growth: 120,
  size: 16,
  color: '#5d6b3c',
  reach: 8,
  appetite: 0.8,
  digest: 0.2,
  glow: 0,
  whileClosed: false,
};

/** The most spores one run of ground time sows (more owed is dropped). */
export const MAX_GROUND_SPORES_PER_RUN = 64;

/** The most culture ticks one run of ground time grows. */
export const MAX_GROUND_GROWTH_TICKS = 2000;

/** Places a spore tries before settling on bare ground. */
const SITE_TRIES = 16;

/** What the ground has sown so far (`doc.groundLife`): spores sown, and the spore debt carried in thousandths. */
export interface GroundSowing {
  sown: number;
  carry: number;
}

const range = (name: string, v: unknown, lo: number, hi: number, unit = ''): string | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi ? null : `life: ${name} ${v} is out of range; use ${lo}..${hi}${unit}.`;

/** Checks partial life settings and fills the defaults; returns an error sentence when one is wrong. */
export function normalizeGroundLife(input: Partial<GroundLifeSettings>): { life: GroundLifeSettings } | { error: string } {
  const life: GroundLifeSettings = { ...DEFAULT_GROUND_LIFE, ...input };
  const error =
    range('spores', life.spores, 0.1, 32, ' per ground hour') ??
    range('growth', life.growth, 1, 480, ' culture ticks per ground hour') ??
    range('size', life.size, 4, 128, ' px') ??
    range('reach', life.reach, 1, 100, ' cluster sizes') ??
    range('appetite', life.appetite, 0, 1) ??
    range('digest', life.digest, 0, 1) ??
    range('glow', life.glow, 0, 1);
  if (error) return { error };
  if (typeof life.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(life.color)) return { error: `life: color ${JSON.stringify(life.color)} must be a #rrggbb hex colour.` };
  if (typeof life.whileClosed !== 'boolean') return { error: 'life: whileClosed must be true or false.' };
  return { life: { ...life, color: life.color.toLowerCase() } };
}

/** The culture facet the ground's colonies grow with. */
export function groundCulture(life: GroundLifeSettings): CultureSettings {
  return { ...DEFAULT_CULTURE, reach: life.reach, appetite: life.appetite, digest: life.digest, glow: life.glow };
}

/** `#rrggbb` → [r, g, b]. */
export function groundLifeRgb(color: string): [number, number, number] {
  const n = parseInt(color.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** How many spores `groundHours` sows on top of the debt `carry` (thousandths), and the debt left. */
export function sporesOwed(carry: number, groundHours: number, spores: number): { count: number; carry: number } {
  const owed = carry + Math.round(groundHours * spores * 1000);
  const whole = Math.floor(owed / 1000);
  return { count: Math.min(MAX_GROUND_SPORES_PER_RUN, whole), carry: owed - whole * 1000 };
}

/**
 * Where spore number `index` lands, in document pixels: the first of `SITE_TRIES` hashed places on
 * the canvas where `hasPaint` says the layer holds paint, else the last of them (bare ground).
 */
export function sporeSite(index: number, paperSeed: number, width: number, height: number, hasPaint: (x: number, y: number) => boolean): { x: number; y: number } {
  let x = 0;
  let y = 0;
  for (let t = 0; t < SITE_TRIES; t++) {
    const h = cultureHash32(Math.imul(index + 1, 0x9e3779b1) ^ Math.imul(t + 1, 0x85ebca6b) ^ (paperSeed | 0));
    x = h % width;
    y = cultureHash32(h ^ 0x27d4eb2d) % height;
    if (hasPaint(x, y)) break;
  }
  return { x, y };
}

/** The seed of spore number `index`'s colony. */
export function sporeSeed(index: number, paperSeed: number): number {
  return cultureHash32(Math.imul(index + 1, 0x5bd1e995) ^ (paperSeed | 0)) | 0;
}
