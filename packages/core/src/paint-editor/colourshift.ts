/**
 * Colourshift (#862): choosing thin-film iridescence the way colourshift paints are sold, by the
 * colours they shift between. `solveColourshift` takes the colour wanted face-on and at a grazing
 * angle, over a base colour, and finds the film `thickness` and `ior` that come closest, with the
 * colours that film really shows (not every pair is reachable).
 *
 * The colours follow the paint editor's thin-film shading for a flat pixel fully covered by the
 * film (`lightTile` in `thick.ts`): face-on is normal incidence, grazing is 60° from the normal.
 * On the canvas the angle between them depends on the light and the view tilt, so the shift you
 * see sweeps between these colours as the view tilts.
 *
 * The search is a fixed grid (thickness 100..1000 nm in 5 nm steps, ior 1.2..2.0 in 0.05 steps)
 * with deterministic trigonometry, so every implementation picks the same film.
 */

import { SRGB_TO_LINEAR, linearToSrgb8 } from '../paint/wet/film';
import { dsincos } from '../paint/wet/flow';

/** The angle of incidence the grazing colour is taken at, as its cosine (60°). */
export const COLOURSHIFT_GRAZING_COS = 0.5;

/** Distances (RGB, 0..441) up to this count as close. */
export const COLOURSHIFT_CLOSE = 60;

type Rgb = [number, number, number];

const BANDS = [630, 532, 465] as const;
const TWO_PI = 6.283185307179586;

const hexOf = (c: readonly number[]): string => `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`;

/** `#rrggbb` → bytes, or `null` when it is not one. */
export function parseHexColour(hex: string): Rgb | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The colour (sRGB bytes) a film of `thickness` nm and `ior` shows over `base` at incidence cosine `cosI`. */
export function colourshiftColour(thickness: number, ior: number, base: readonly number[], cosI: number): Rgb {
  const sin2T = (1 - cosI * cosI) / (ior * ior);
  const cosT = Math.sqrt(Math.max(0, 1 - sin2T));
  const opd = 2 * ior * thickness * cosT;
  const out: Rgb = [0, 0, 0];
  for (let c = 0; c < 3; c++) {
    const fc = 0.5 - 0.5 * dsincos((TWO_PI * opd) / BANDS[c])[1];
    const a = SRGB_TO_LINEAR[base[c]];
    out[c] = linearToSrgb8(a * 0.25 + fc * (0.45 + 0.55 * a));
  }
  return out;
}

const dist2 = (a: readonly number[], b: readonly number[]) => (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2]);
const dist = (a: readonly number[], b: readonly number[]) => Math.round(Math.sqrt(dist2(a, b)) * 10) / 10;

/** What `solveColourshift` found. */
export interface ColourshiftSolution {
  /** The film to set on the brush (`iridescence`). */
  iridescence: { thickness: number; ior: number };
  /** The base colour it was solved over. */
  base: string;
  /** Face-on: the colour asked for, the colour the film shows, and the RGB distance between them (0..441). */
  face: { wanted: string; shows: string; distance: number };
  /** At a grazing angle (60°): the same. */
  grazing: { wanted: string; shows: string; distance: number };
  /** Whether both colours are within `COLOURSHIFT_CLOSE` of what was asked. */
  close: boolean;
}

/** The film whose face-on and grazing colours over `base` come closest to `face` and `grazing` (all `#rrggbb`). */
export function solveColourshift(face: string, grazing: string, base = '#111111'): ColourshiftSolution {
  const f = parseHexColour(face);
  const g = parseHexColour(grazing);
  const b = parseHexColour(base);
  if (!f) throw new Error(`face "${face}" is not a colour; use #rrggbb.`);
  if (!g) throw new Error(`grazing "${grazing}" is not a colour; use #rrggbb.`);
  if (!b) throw new Error(`base "${base}" is not a colour; use #rrggbb.`);
  let best = { cost: Infinity, thickness: 0, ior: 0, face: [0, 0, 0] as Rgb, grazing: [0, 0, 0] as Rgb };
  for (let i = 0; i <= 180; i++) {
    const thickness = 100 + 5 * i;
    for (let j = 0; j <= 16; j++) {
      const ior = (120 + 5 * j) / 100;
      const cf = colourshiftColour(thickness, ior, b, 1);
      const cg = colourshiftColour(thickness, ior, b, COLOURSHIFT_GRAZING_COS);
      const cost = dist2(cf, f) + dist2(cg, g);
      if (cost < best.cost) best = { cost, thickness, ior, face: cf, grazing: cg };
    }
  }
  const fd = dist(best.face, f);
  const gd = dist(best.grazing, g);
  return {
    iridescence: { thickness: best.thickness, ior: best.ior },
    base: hexOf(b),
    face: { wanted: hexOf(f), shows: hexOf(best.face), distance: fd },
    grazing: { wanted: hexOf(g), shows: hexOf(best.grazing), distance: gd },
    close: fd <= COLOURSHIFT_CLOSE && gd <= COLOURSHIFT_CLOSE,
  };
}
