/**
 * Thick paint (impasto): a pixel layer can carry two extra channels, a **height** map (how far the
 * paint stands up, 0..255) and a **material** map (R gloss, G metallic, 0..255), and it is lit at
 * render time: a normal from the height's slope, diffuse light from `PaintLighting`, and a
 * Blinn-Phong highlight whose sharpness follows the gloss, tinted by the paint where it is
 * metallic. The layer's own pixels stay the paint's colour (albedo), so relighting never repaints
 * anything, saving keeps colour, height and material apart, and only tiles whose inputs changed are
 * relit (the lit tiles are cached by the identity of their input tiles).
 *
 * Impasto strokes (`ThickStrokeDriver`) lay colour through the shared pick-up / mix exchange (paint
 * mixes into the wet paint it meets, like oil) and raise the height: `brush` with bristle ridges
 * along the stroke, `tube` in domed blobs, `knife` scraping the relief flat while it smears the
 * paint, `roller` as a flat stippled band, `gloop` as a thick glossy round bead. The paint runs out
 * along the stroke with `load` below 1, and `thinner` flattens and thins it.
 */

import { dabRect, rasterizeDab } from '../paint/brush';
import { SmudgeTip } from '../paint/blending';
import { exchangeRates, PaintExchange, TileMedium, type MixerLoad, type PaintTileTarget, type RgbTriple } from '../paint/exchange';
import { SRGB_TO_LINEAR, linearToSrgb8 } from '../paint/wet/film';
import { PaintGradientSampler, type PaintGradientSample, type PaintGradientSource } from '../paint/gradient-paint';
import { effectDabField, sampleEffectAt, type EffectPaintPixels } from './effect-paint';
import { TILE, TiledSurface, finishTile, readRegion, surfaceFromPixels, surfaceFromSavedPixels, tileCoord, tileKeyIn, writeRegion, type RasterRect, type Tile, type TileKey } from '../raster/surface';
import type { ThickLightingWebGL } from './lighting-gpu';
import { decodePng, parseDataUrl, pngDataUrl } from '../raster/png';
import { GLITTER_SIZES, glitterSizeIndex, type FlockSettings, type GlitterSettings, type IridescenceSettings } from './brush-model';
import type { PaintBrush } from './brushes';
import { CopyGate, IDENTITY_COPY, PenDabWalker, PenSmoother, type PenDab, type PenPoint, type StrokeCopy } from './engine';
import {
  FERRO_CARRIER_RGB,
  FERRO_DEFAULT_GLOSS,
  FERRO_DEFAULT_METALLIC,
  FERRO_DEFAULT_RIM,
  ferroCacheKey,
  ferroSpikeHeightAt,
  type FerroLayerInput,
} from './ferro';
import { hash2 } from './noise';
import { emptyPuff, PUFF_MARSHMALLOW_GLOSS, PuffBuffer, puffSmax } from './puff';
import { emptyWax, waxBytes } from './wax';
import { eraseFlockPixel, flockDirection, flockPileByte, layFlockPixel, velvetShade } from './flock';
import { ageKey, carveAgeCrackHeightTile, isAgeActive, type PaintAgeSettings } from './age';
import { parseHexColor, rgbToHexColor } from './color';
import { lightEmittersKey, type LightEmitter } from './light';
import { sampleReflectionEnv, type ReflectionEnv } from './reflection';
import { sampleRefractionBackdrop, type RefractionBackdrop } from './refraction';

/**
 * A tile nothing keeps, handed to a write past the surface range (#852) so the pixel is dropped
 * instead of landing on another tile. Reads past the range see no tile (the default).
 */
const outsideTiles: [Uint8ClampedArray | null, Uint8ClampedArray | null] = [null, null];
function outsideTile(channels: 1 | 4): Uint8ClampedArray {
  const i = channels === 1 ? 0 : 1;
  return (outsideTiles[i] ??= new Uint8ClampedArray(TILE * TILE * channels));
}

/** Movable 3D point light source in canvas coordinates (px). */
export interface PaintPointLight {
  x: number;
  y: number;
  z: number;
  color: string;
  intensity: number;
  radius: number;
}

export const DEFAULT_POINT_LIGHT: Readonly<PaintPointLight> = {
  x: 0,
  y: 0,
  z: 95,
  color: '#fff5e6',
  intensity: 1.5,
  radius: 260,
};

export function normalizePointLight(raw: Partial<PaintPointLight> = {}, base: PaintPointLight = DEFAULT_POINT_LIGHT): PaintPointLight {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  let color = base.color;
  if (typeof raw.color === 'string') {
    try {
      const rgb = parseHexColor(raw.color, 'point light color');
      color = rgbToHexColor(rgb[0], rgb[1], rgb[2]);
    } catch {
      color = base.color;
    }
  }
  return {
    x: num(raw.x, base.x),
    y: num(raw.y, base.y),
    z: Math.min(1000, Math.max(12, num(raw.z, base.z))),
    color,
    intensity: Math.min(4, Math.max(0, num(raw.intensity, base.intensity))),
    radius: Math.min(4096, Math.max(16, num(raw.radius, base.radius))),
  };
}

/** Where the light comes from. */
export interface PaintLighting {
  /** Degrees clockwise from the top of the canvas (315: top left, the default). */
  azimuth: number;
  /** Degrees above the canvas, 5 (grazing, deep shadows) .. 90 (straight on, no relief). Default 40. */
  elevation: number;
  /** How strongly the relief shows, 0 (flat) .. 1 (default 0.7). */
  relief: number;
  /** Optional movable 3D point light in canvas pixels. */
  point?: PaintPointLight | null;
  /** How strongly visible light-paint strokes illuminate and cast shadows onto thick relief (0..1, default 0). */
  emissiveCast?: number;
}

export const DEFAULT_LIGHTING: Readonly<PaintLighting> = { azimuth: 315, elevation: 40, relief: 0.7 };

export function normalizeLighting(raw: Partial<PaintLighting> = {}, base: PaintLighting = DEFAULT_LIGHTING): PaintLighting {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const out: PaintLighting = {
    azimuth: ((num(raw.azimuth, base.azimuth) % 360) + 360) % 360,
    elevation: Math.min(90, Math.max(5, num(raw.elevation, base.elevation))),
    relief: Math.min(1, Math.max(0, num(raw.relief, base.relief))),
  };
  if (raw.point === null) {
    // Explicitly cleared.
  } else if (raw.point !== undefined) {
    out.point = normalizePointLight(raw.point, base.point ?? DEFAULT_POINT_LIGHT);
  } else if (base.point) {
    out.point = { ...base.point };
  }
  const emCast = Math.min(1, Math.max(0, num(raw.emissiveCast, base.emissiveCast ?? 0)));
  if (emCast > 0) out.emissiveCast = emCast;
  return out;
}

/** View tilt (-1..1 on each axis, default 0): shifts the view vector for thin-film iridescence and highlights, not the light. Not saved with the document. */
export interface PaintViewTilt {
  x: number;
  y: number;
}

export const DEFAULT_VIEW_TILT: Readonly<PaintViewTilt> = { x: 0, y: 0 };

export function normalizeViewTilt(raw: Partial<PaintViewTilt> = {}, base: PaintViewTilt = DEFAULT_VIEW_TILT): PaintViewTilt {
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    x: Math.min(1, Math.max(-1, num(raw.x, base.x))),
    y: Math.min(1, Math.max(-1, num(raw.y, base.y))),
  };
}

export function viewTiltKey(v: PaintViewTilt): string {
  return `${v.x.toFixed(3)}|${v.y.toFixed(3)}`;
}

/** A layer's thick-paint channels (layer space, like its pixels). */
export interface ThickChannels {
  /** Height 0..255 per pixel (1 channel). */
  height: TiledSurface;
  /** Material per pixel (4 channels): R gloss, G metallic, B rim (light paint), A opacity for clarity (255 solid; 0 no material, read as solid). */
  material: TiledSurface;
  /**
   * Surface optics per pixel (4 channels): thin-film iridescence in R thickness (0..255 → 100..1000 nm),
   * G refractive index (0..255 → 1.2..2.0) and A film coverage (0..255); glitter in B (`glitterByte`:
   * bits 0-4 flake density, 5-6 flake size, 7 holographic; 0 none).
   */
  film: TiledSurface;
  /** Unpuffed puff paint per pixel (4 channels: R charge, G expansion, B threshold, A foam; see `puff.ts`), when any. */
  puff?: TiledSurface;
  /** Unpuffed puff style mask per pixel (1 channel: 0..127 porous, 128..255 marshmallow), when any. */
  puffStyle?: TiledSurface;
  /** Encaustic wax per pixel (4 channels: R amount, G melt point, B flow, A blend; see `wax.ts`), when any. */
  wax?: TiledSurface;
  /** Flocked velvet per pixel (4 channels: R amount, G/B pile direction x/y, A pile length and sheen; see `flock.ts`), when any. */
  flock?: TiledSurface;
  /** Liquid-metal environment reflection strength per pixel (1 channel: 0 none .. 255 mirror), when any. */
  reflection?: TiledSurface;
  /** Optical Snell refraction & chromatic dispersion per pixel (1 channel: 0 none .. 255 crystal glass), when any. */
  refraction?: TiledSurface;
  /** Sculptural heavy-body depth per pixel (1 channel: 0 classic relief .. 255 heavy cast shadows, cavity AO and wet gloss), when any. */
  sculpt?: TiledSurface;
}

export function emptyThickChannels(): ThickChannels {
  return { height: new TiledSurface(1, new Map(), 0), material: new TiledSurface(4, new Map(), 0), film: new TiledSurface(4, new Map(), 0) };
}

export function hasThickChannels(ch: ThickChannels | undefined): boolean {
  return Boolean(ch && (ch.height.tiles.size > 0 || ch.material.tiles.size > 0 || ch.film.tiles.size > 0 || (ch.puff?.tiles.size ?? 0) > 0 || (ch.puffStyle?.tiles.size ?? 0) > 0 || (ch.wax?.tiles.size ?? 0) > 0 || (ch.flock?.tiles.size ?? 0) > 0 || (ch.reflection?.tiles.size ?? 0) > 0 || (ch.sculpt?.tiles.size ?? 0) > 0 || (ch.refraction?.tiles.size ?? 0) > 0));
}

/** Height in pixels of the full 0..255 range, for the slopes. */
const RELIEF_PX = 7;
const AMBIENT = 0.38;
/** Sculptural shader constants: maps 0..255 height byte to 0..2.4 relief units with 22 px relief scaling. */
const SCULPT_H_SCALE = 2.4 / 255;
const SCULPT_BASE_RELIEF_PX = 22;
const SCULPT_SHADOW_STEPS = 26;
/**
 * How far (px) a sculpted pixel changes the lighting around it: the cast-shadow ray (plus its
 * bilinear neighbour) and the cavity-AO ring. Dirty rectangles grow by this when sculpt is present.
 */
export const SCULPT_LIGHT_REACH = SCULPT_SHADOW_STEPS + 2;
/** How far (px) local point/emissive shadows reach around ridges (48 px max step + 2 px margin). */
export const LOCAL_SHADOW_REACH = 50;
const AO_COS = [1, Math.SQRT1_2, 0, -Math.SQRT1_2, -1, -Math.SQRT1_2, 0, Math.SQRT1_2] as const;
const AO_SIN = [0, Math.SQRT1_2, 1, Math.SQRT1_2, 0, -Math.SQRT1_2, -1, -Math.SQRT1_2] as const;

/** Light vector (towards the light) for a lighting. */
function lightVector(l: PaintLighting): [number, number, number] {
  const az = (l.azimuth * Math.PI) / 180;
  const el = (l.elevation * Math.PI) / 180;
  return [Math.cos(el) * Math.sin(az), -Math.cos(el) * Math.cos(az), Math.sin(el)];
}

/** View vector (towards the viewer) for a view tilt. */
function viewVector(v: PaintViewTilt): [number, number, number] {
  const vx = v.x * 1.25;
  const vy = v.y * 1.25;
  const vz = 1;
  const vl = Math.hypot(vx, vy, vz);
  return [vx / vl, vy / vl, vz / vl];
}

/**
 * Thin-film interference reflectance (linear RGB 0..1) for an optical path difference `opd` in nm:
 * Airy / cosine interference across the three primary bands (630, 532, 465 nm) with a half-wave
 * top-surface phase shift.
 */
export function thinFilmRgb(opd: number): [number, number, number] {
  const twoPi = Math.PI * 2;
  return [
    0.5 - 0.5 * Math.cos((twoPi * opd) / 630),
    0.5 - 0.5 * Math.cos((twoPi * opd) / 532),
    0.5 - 0.5 * Math.cos((twoPi * opd) / 465),
  ];
}

/** How far a glitter flake tilts from flat at most (radians): wider flashes at more angles, fewer at once. */
const FLAKE_SPREAD = (50 * Math.PI) / 180;
/** Half-width of a flake's flash (radians): the angle off the mirror direction at which it goes dark. */
const FLAKE_LOBE = (4.5 * Math.PI) / 180;
const FLAKE_LOBE_COS = Math.cos(FLAKE_LOBE);
const FLAKE_CORE_COS = Math.cos(FLAKE_LOBE * 0.3);
/** Half-width of the broad sheen a flake shows near its flash (radians). */
const FLAKE_SHEEN_COS = Math.cos((20 * Math.PI) / 180);

const smoothstep = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** A saturated rainbow colour (linear RGB 0..1) for hue `h` (0..1, wraps). */
function rainbowRgb(h: number): [number, number, number] {
  const f = (n: number): number => {
    const k = (n + h * 6) % 6;
    return 1 - Math.max(0, Math.min(1, Math.min(k, 4 - k)));
  };
  return [f(5), f(3), f(1)];
}

/**
 * The glitter flake under layer pixel `(x, y)`, for the film channel's glitter byte `g`, or null
 * when the pixel falls between flakes. Flakes sit on a staggered grid of `GLITTER_SIZES` cells; each
 * cell's flake is present, placed, and tilted by a hash of the cell alone, so a flake is the same
 * on every tile, every render and every machine, and only the density decides which cells have one.
 * Returns the flake normal, a value in 0..1 for its own hue, how bright it mirrors the room
 * (`env`, 0.45..1.55) and how much of the pixel it covers (0..1).
 */
export function glitterFlakeAt(x: number, y: number, g: number): { nx: number; ny: number; nz: number; hue: number; env: number; cover: number } | null {
  const dens = (g & 31) / 31;
  if (dens <= 0) return null;
  const sizeIndex = (g >> 5) & 3;
  const s = GLITTER_SIZES[sizeIndex];
  const cy = Math.floor(y / s);
  const shift = cy & 1 ? s * 0.5 : 0;
  const cx = Math.floor((x + shift) / s);
  const salt = 0x6c1 + sizeIndex;
  if (hash2(cx, cy, salt) >= dens) return null;
  let cover = 1;
  if (s >= 3) {
    // A flake is a little smaller than its cell, placed anywhere in it, so the grid doesn't show;
    // its edge pixels are partly covered.
    const r = s * 0.42;
    const jx = (hash2(cx, cy, salt + 1) - 0.5) * (s - 2 * r);
    const jy = (hash2(cx, cy, salt + 2) - 0.5) * (s - 2 * r);
    const px = x + 0.5 + shift - (cx + 0.5) * s - jx;
    const py = y + 0.5 - (cy + 0.5) * s - jy;
    cover = Math.max(0, Math.min(1, r + 0.5 - Math.hypot(px, py)));
    if (cover <= 0) return null;
  }
  const theta = FLAKE_SPREAD * Math.sqrt(hash2(cx, cy, salt + 3));
  const phi = 2 * Math.PI * hash2(cx, cy, salt + 4);
  const st = Math.sin(theta);
  return { nx: st * Math.cos(phi), ny: st * Math.sin(phi), nz: Math.cos(theta), hue: hash2(cx, cy, salt + 5), env: 0.45 + 1.1 * hash2(cx, cy, salt + 6), cover };
}

export function lightingKey(l: PaintLighting): string {
  const pt = l.point ? `|pt:${l.point.x.toFixed(2)},${l.point.y.toFixed(2)},${l.point.z.toFixed(2)},${l.point.color},${l.point.intensity.toFixed(3)},${l.point.radius.toFixed(1)}` : '';
  const em = (l.emissiveCast ?? 0) > 0 ? `|em:${(l.emissiveCast ?? 0).toFixed(3)}` : '';
  return `${l.azimuth.toFixed(2)}|${l.elevation.toFixed(2)}|${l.relief.toFixed(3)}${pt}${em}`;
}

interface LocalLight {
  x: number;
  y: number;
  z: number;
  radius: number;
  color: [number, number, number];
  intensity: number;
}

const SPECTRAL_BANDS: readonly { ior: number; r: number; g: number; b: number }[] = [
  { ior: 1.46, r: 1.0, g: 0.08, b: 0.02 },
  { ior: 1.5, r: 0.85, g: 0.52, b: 0.04 },
  { ior: 1.54, r: 0.55, g: 0.9, b: 0.08 },
  { ior: 1.58, r: 0.06, g: 0.92, b: 0.42 },
  { ior: 1.63, r: 0.04, g: 0.58, b: 0.98 },
  { ior: 1.69, r: 0.52, g: 0.12, b: 1.0 },
];
const SPECTRAL_SUM_R = 3.02;
const SPECTRAL_SUM_G = 3.12;
const SPECTRAL_SUM_B = 2.54;

/**
 * One tile of a thick or iridescent layer lit: `color` (RGBA, straight), the height, material and
 * thin-film channels of the tile, and the height of its 8 neighbours for the slopes at the border
 * (`heightAround(dx, dy)` returns the neighbouring tile's data or null). Returns a new RGBA tile.
 */
export function lightTile(
  color: Uint8ClampedArray,
  height: Uint8ClampedArray | null,
  heightAround: (dx: number, dy: number) => Uint8ClampedArray | null,
  material: Uint8ClampedArray | null,
  light: PaintLighting,
  film: Uint8ClampedArray | null = null,
  viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT,
  origin: { x: number; y: number } = { x: 0, y: 0 },
  flock: Uint8ClampedArray | null = null,
  reflection: Uint8ClampedArray | null = null,
  env: ReflectionEnv | null = null,
  layerOffset: { x: number; y: number } = { x: 0, y: 0 },
  sculpt: Uint8ClampedArray | null = null,
  sculptAround: ((dx: number, dy: number) => Uint8ClampedArray | null) | null = null,
  refraction: Uint8ClampedArray | null = null,
  refractionBackdrop: RefractionBackdrop | null = null,
  emitters: readonly LightEmitter[] | null = null,
): Uint8ClampedArray {
  const out = new Uint8ClampedArray(color);
  const hasRelief = Boolean(height && light.relief > 0);
  const hasReflection = Boolean(reflection && env);
  const hasRefraction = Boolean(refraction && refractionBackdrop);
  const { lights: localLights, dirScale } = collectLocalLights(light, emitters);
  const hasLocalLights = localLights.length > 0;
  let hasSculpt = false;
  let sculptNeighborhood: (Uint8ClampedArray | null)[] | null = null;
  let heightNeighborhood: (Uint8ClampedArray | null)[] | null = null;
  if (hasRelief && (sculpt || sculptAround || hasLocalLights)) {
    sculptNeighborhood = new Array<Uint8ClampedArray | null>(9).fill(null);
    heightNeighborhood = new Array<Uint8ClampedArray | null>(9).fill(null);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const idx = (dy + 1) * 3 + dx + 1;
        const st = dx === 0 && dy === 0 ? sculpt : (sculptAround?.(dx, dy) ?? null);
        sculptNeighborhood[idx] = st;
        if (st) hasSculpt = true;
        heightNeighborhood[idx] = dx === 0 && dy === 0 ? height : heightAround(dx, dy);
      }
    }
  }
  if (!hasRelief && !film && !flock && !hasReflection && !hasRefraction && !hasLocalLights) return out;
  const [lx, ly, lz] = lightVector(light);
  const [vx, vy, vz] = viewVector(viewTilt);
  const hv = [lx + vx, ly + vy, lz + vz];
  const hl = Math.hypot(hv[0], hv[1], hv[2]);
  const hx = hv[0] / hl;
  const hy = hv[1] / hl;
  const hz = hv[2] / hl;
  const k = (RELIEF_PX / 255) * light.relief * 2;
  const flatDiffuse = AMBIENT + (1 - AMBIENT) * lz;
  const read = (x: number, y: number): number => {
    if (!height) return 0;
    if (x >= 0 && y >= 0 && x < TILE && y < TILE) return height[y * TILE + x];
    const dx = x < 0 ? -1 : x >= TILE ? 1 : 0;
    const dy = y < 0 ? -1 : y >= TILE ? 1 : 0;
    const t = heightNeighborhood ? heightNeighborhood[(dy + 1) * 3 + dx + 1] : heightAround(dx, dy);
    if (!t) return 0;
    return t[(y - dy * TILE) * TILE + (x - dx * TILE)];
  };
  const readS = (x: number, y: number): number => {
    if (!sculptNeighborhood) return 0;
    if (x >= 0 && y >= 0 && x < TILE && y < TILE) return sculpt ? sculpt[y * TILE + x] : 0;
    const dx = x < 0 ? -1 : x >= TILE ? 1 : 0;
    const dy = y < 0 ? -1 : y >= TILE ? 1 : 0;
    const t = sculptNeighborhood[(dy + 1) * 3 + dx + 1];
    if (!t) return 0;
    return t[(y - dy * TILE) * TILE + (x - dx * TILE)];
  };
  const sampleBilinearH = (fx: number, fy: number): number => {
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const ax = fx - x0;
    const ay = fy - y0;
    const h00 = read(x0, y0);
    const h10 = read(x0 + 1, y0);
    const h01 = read(x0, y0 + 1);
    const h11 = read(x0 + 1, y0 + 1);
    return h00 * (1 - ax) * (1 - ay) + h10 * ax * (1 - ay) + h01 * (1 - ax) * ay + h11 * ax * ay;
  };
  const hLen = Math.hypot(lx, ly) || 1e-6;
  const rx = lx / hLen;
  const ry = ly / hLen;
  const raySlope = lz / hLen;
  const sculptReliefPx = SCULPT_BASE_RELIEF_PX * light.relief;
  const sculptFlatDiffuse = 0.35 + 0.65 * Math.max(0.25, lz);
  let shadowMinX = TILE;
  let shadowMaxX = -1;
  let shadowMinY = TILE;
  let shadowMaxY = -1;
  if (hasRelief && (hasSculpt || hasLocalLights)) {
    if (height) {
      for (let py = 0; py < TILE; py++) {
        const row = py * TILE;
        for (let px = 0; px < TILE; px++) {
          if (height[row + px] > 0) {
            if (px < shadowMinX) shadowMinX = px;
            if (px > shadowMaxX) shadowMaxX = px;
            if (py < shadowMinY) shadowMinY = py;
            if (py > shadowMaxY) shadowMaxY = py;
          }
        }
      }
      if (shadowMaxX >= 0) {
        shadowMinX -= 49;
        shadowMaxX += 49;
        shadowMinY -= 49;
        shadowMaxY += 49;
      }
    }
    if (heightNeighborhood) {
      if (heightNeighborhood[0] || heightNeighborhood[3] || heightNeighborhood[6]) {
        shadowMinX = Math.min(shadowMinX, 0);
        shadowMaxX = Math.max(shadowMaxX, 49);
      }
      if (heightNeighborhood[2] || heightNeighborhood[5] || heightNeighborhood[8]) {
        shadowMinX = Math.min(shadowMinX, TILE - 50);
        shadowMaxX = Math.max(shadowMaxX, TILE - 1);
      }
      if (heightNeighborhood[0] || heightNeighborhood[1] || heightNeighborhood[2]) {
        shadowMinY = Math.min(shadowMinY, 0);
        shadowMaxY = Math.max(shadowMaxY, 49);
      }
      if (heightNeighborhood[6] || heightNeighborhood[7] || heightNeighborhood[8]) {
        shadowMinY = Math.min(shadowMinY, TILE - 50);
        shadowMaxY = Math.max(shadowMaxY, TILE - 1);
      }
    }
  }
  for (let y = 0; y < TILE; y++) {
    for (let x = 0; x < TILE; x++) {
      const p = y * TILE + x;
      const i = p * 4;
      const refr = hasRefraction ? refraction![p] / 255 : 0;
      if (color[i + 3] === 0 && refr <= 0 && !hasLocalLights && (x < shadowMinX || x > shadowMaxX || y < shadowMinY || y > shadowMaxY)) continue;
      const h = hasRelief ? height![p] : 0;
      const h0Val = h * SCULPT_H_SCALE;
      let maxBlock = 0;
      if (hasSculpt && hasRelief) {
        for (let d = 1; d <= SCULPT_SHADOW_STEPS; d++) {
          const sx = x + rx * d;
          const sy = y + ry * d;
          const sh = sampleBilinearH(sx, sy);
          if (!(sh > 0)) continue;
          const ss = readS(Math.round(sx), Math.round(sy)) / 255;
          if (!(ss > 0)) continue;
          const rayH = h0Val + (d / sculptReliefPx) * raySlope;
          const diffH = sh * SCULPT_H_SCALE - rayH;
          if (diffH > 0) {
            const soft = 1 - (d / SCULPT_SHADOW_STEPS) * 0.45;
            const occ = Math.min(1, diffH * 3.4 * soft) * ss;
            if (occ > maxBlock) maxBlock = occ;
            if (maxBlock >= 0.96) break;
          }
        }
      }
      let shadowAlpha = maxBlock > 0 ? Math.min(0.62, maxBlock * 0.56) * dirScale : 0;
      const wx = origin.x + x + layerOffset.x + 0.5;
      const wy = origin.y + y + layerOffset.y + 0.5;
      const sc = hasSculpt && sculpt ? sculpt[p] / 255 : 0;
      const fa = film ? film[i + 3] / 255 : 0;
      const gx = hasRelief ? (read(x + 1, y) - read(x - 1, y)) * 0.5 : 0;
      const gy = hasRelief ? (read(x, y + 1) - read(x, y - 1)) * 0.5 : 0;
      const hasSlope = hasRelief && (h !== 0 || gx !== 0 || gy !== 0);
      const gb = film ? film[i + 2] : 0;
      const va = flock ? flock[i] / 255 : 0;
      const refl = hasReflection ? reflection![p] / 255 : 0;
      if (color[i + 3] === 0 && refr <= 0 && !hasLocalLights) {
        if (shadowAlpha > 0) {
          out[i] = 18;
          out[i + 1] = 22;
          out[i + 2] = 32;
          out[i + 3] = Math.round(shadowAlpha * 255);
        }
        continue;
      }
      if (color[i + 3] > 0 && !hasSlope && fa <= 0 && gb === 0 && va <= 0 && refl <= 0 && sc <= 0 && refr <= 0 && !(maxBlock > 0) && !hasLocalLights) continue;
      let nx = 0;
      let ny = 0;
      let nz = 1;
      let shade = 1;
      const gloss = hasSlope || refl > 0 || sc > 0 ? (material ? material[i] / 255 : 0.3) : 0.3;
      const metal = hasSlope || refl > 0 || sc > 0 ? (material ? material[i + 1] / 255 : 0) : 0;
      let spec = 0;
      let curvature = 0;
      let ao = 1;
      if ((color[i + 3] > 0 || refr > 0) && (hasSlope || (hasRelief && sc > 0))) {
        if (hasSlope) {
          nx = -gx * k;
          ny = -gy * k;
          const nl = Math.hypot(nx, ny, 1);
          nx /= nl;
          ny /= nl;
          nz = 1 / nl;
        }
        if (sc > 0) {
          const gx5 =
            (read(x + 1, y) - read(x - 1, y)) * 0.28 +
            (read(x + 2, y) - read(x - 2, y)) * 0.11 +
            (read(x + 1, y - 1) - read(x - 1, y - 1) + read(x + 1, y + 1) - read(x - 1, y + 1)) * 0.14;
          const gy5 =
            (read(x, y + 1) - read(x, y - 1)) * 0.28 +
            (read(x, y + 2) - read(x, y - 2)) * 0.11 +
            (read(x - 1, y + 1) - read(x - 1, y - 1) + read(x + 1, y + 1) - read(x + 1, y - 1)) * 0.14;
          const ks = SCULPT_H_SCALE * sculptReliefPx;
          let snx = -gx5 * ks;
          let sny = -gy5 * ks;
          const snl = Math.hypot(snx, sny, 1);
          snx /= snl;
          sny /= snl;
          const snz = 1 / snl;
          if (sc >= 0.999) {
            nx = snx;
            ny = sny;
            nz = snz;
          } else {
            const bnx = nx + (snx - nx) * sc;
            const bny = ny + (sny - ny) * sc;
            const bnz = nz + (snz - nz) * sc;
            const bnl = Math.hypot(bnx, bny, bnz);
            nx = bnx / bnl;
            ny = bny / bnl;
            nz = bnz / bnl;
          }
          let ringNear = 0;
          let ringFar = 0;
          for (let a = 0; a < 8; a++) {
            ringNear += read(Math.round(x + AO_COS[a] * 3), Math.round(y + AO_SIN[a] * 3));
            ringFar += read(Math.round(x + AO_COS[a] * 8), Math.round(y + AO_SIN[a] * 8));
          }
          const ringNearVal = ringNear * 0.125 * SCULPT_H_SCALE;
          const ringFarVal = ringFar * 0.125 * SCULPT_H_SCALE;
          const valley = Math.max(0, (ringNearVal - h0Val) * 0.72 + (ringFarVal - h0Val) * 0.52);
          ao = 1 - sc * Math.min(0.62, valley * 0.75);
          curvature = Math.max(0, h0Val - ringNearVal);
        }
        const dotNL = nx * lx + ny * ly + nz * lz;
        const diffuse = Math.max(0, dotNL);
        const classicShade = (AMBIENT + (1 - AMBIENT) * diffuse) / flatDiffuse;
        const shininess = 6 + 90 * gloss;
        const nh = Math.max(0, nx * hx + ny * hy + nz * hz);
        // Only slopes catch a highlight: subtract what a flat surface would show.
        const classicSpec = Math.max(0, Math.pow(nh, shininess) - Math.pow(hz, shininess)) * (0.25 + 0.75 * gloss) * light.relief * (1 - va);
        if (sc > 0) {
          const shadow = 1 - 0.62 * maxBlock;
          const wrap = Math.max(0, (dotNL + 0.38) / 1.38);
          const shadeS = (0.35 * ao + 0.65 * (diffuse * 0.72 + wrap * 0.28) * shadow * (0.72 + 0.28 * ao)) / sculptFlatDiffuse;
          const specBroad = Math.max(0, Math.pow(nh, 12 + 28 * gloss) - Math.pow(hz, 12 + 28 * gloss)) * 0.24 * gloss;
          const specWet = Math.max(0, Math.pow(nh, 100 + 185 * gloss) - Math.pow(hz, 100 + 185 * gloss)) * (0.95 + 2.55 * Math.min(0.95, curvature * 1.9)) * gloss;
          const specS = (specBroad + specWet) * (0.2 + 0.8 * shadow) * light.relief * (1 - va);
          shade = classicShade + (shadeS - classicShade) * sc;
          spec = classicSpec + (specS - classicSpec) * sc;
        } else {
          shade = classicShade * (1 - 0.62 * maxBlock);
          spec = classicSpec * (1 - 0.62 * maxBlock);
        }
      } else if (maxBlock > 0) {
        shade = 1 - 0.62 * maxBlock;
      }
      let envRgb: [number, number, number] | null = null;
      let studioMul = 1;
      let studioSpec = 0;
      let fresnelTerm = 0;
      if (refl > 0 && env) {
        const dotNV = Math.max(0, Math.min(1, nx * vx + ny * vy + nz * vz));
        const rx = 2 * dotNV * nx - vx;
        const ry = 2 * dotNV * ny - vy;
        const rz = 2 * dotNV * nz - vz;
        const denom = Math.max(0.25, Math.abs(rz) + 0.35);
        const sx = origin.x + x + layerOffset.x + 0.5 + (rx / denom) * env.reach;
        const sy = origin.y + y + layerOffset.y + 0.5 + (ry / denom) * env.reach;
        envRgb = sampleReflectionEnv(env, sx, sy, gloss);
        const rl = Math.max(0, rx * lx + ry * ly + rz * lz);
        const skyBand = 0.5 + 0.5 * -ry;
        const hd = (ry + 0.12) * 3.2;
        const horizonDip = 1 - 0.55 * Math.exp(-(hd * hd)) * (1 - nz * 0.65);
        studioMul = (0.52 + 0.55 * skyBand) * horizonDip;
        studioSpec = Math.pow(rl, 14 + 90 * gloss) * (0.45 + 0.75 * gloss) * (1 - va);
        fresnelTerm = Math.pow(1 - dotNV, 5);
      }
      // Flocked velvet: a matte pile whose tone and sheen follow the fibres' direction (see `flock.ts`).
      const velvet = va > 0 ? velvetShade(flock!, i, origin.x + x, origin.y + y, nx, ny, nz, vx, vy, vz, hx, hy, hz) : null;
      let filmRgb: [number, number, number] | null = null;
      if (fa > 0 && film) {
        const d = 100 + (film[i] / 255) * 900;
        const ior = 1.2 + (film[i + 1] / 255) * 0.8;
        const nh = Math.max(0, nx * hx + ny * hy + nz * hz);
        const nv = Math.max(0, nx * vx + ny * vy + nz * vz);
        const cosThetaI = Math.max(0, Math.min(1, nh * nv));
        const sin2ThetaT = (1 - cosThetaI * cosThetaI) / (ior * ior);
        const cosThetaT = Math.sqrt(Math.max(0, 1 - sin2ThetaT));
        const opd = 2 * ior * d * cosThetaT;
        filmRgb = thinFilmRgb(opd);
      }
      // Glitter: a mirror flake tilted from the paint's surface flashes where its tilt sends the light to the viewer.
      const flake = gb ? glitterFlakeAt(origin.x + x, origin.y + y, gb) : null;
      let flash = 0;
      let sheen = 0;
      let flakeRgb: [number, number, number] | null = null;
      if (flake) {
        let fx = flake.nx + nx * flake.nz;
        let fy = flake.ny + ny * flake.nz;
        let fz = flake.nz * nz;
        const fl = Math.hypot(fx, fy, fz);
        fx /= fl;
        fy /= fl;
        fz /= fl;
        const fh = fx * hx + fy * hy + fz * hz;
        flash = smoothstep(FLAKE_LOBE_COS, FLAKE_CORE_COS, fh);
        sheen = smoothstep(FLAKE_SHEEN_COS, 1, fh);
        if (gb & 128) flakeRgb = rainbowRgb(flake.hue + (1 - fh) * 9);
      }
      let refrRgb: [number, number, number] | null = null;
      let refrFresnel = 0;
      let refrCaustic = 1;
      let refrSpec = 0;
      if (refr > 0 && refractionBackdrop) {
        const dotNV = Math.max(0, Math.min(1, nx * vx + ny * vy + nz * vz));
        const depth = (Math.max(8, h) / 255) * 64 * (0.35 + 0.65 * refr);
        const cx = origin.x + x + layerOffset.x + 0.5;
        const cy = origin.y + y + layerOffset.y + 0.5;
        const ix = -vx;
        const iy = -vy;
        const iz = -vz;
        const cosi = dotNV;
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        for (const band of SPECTRAL_BANDS) {
          const eta = 1 / band.ior;
          const rad = 1 - eta * eta * (1 - cosi * cosi);
          let dx: number;
          let dy: number;
          let dz: number;
          if (rad < 0) {
            const dotNI = nx * ix + ny * iy + nz * iz;
            dx = ix - 2 * dotNI * nx;
            dy = iy - 2 * dotNI * ny;
            dz = iz - 2 * dotNI * nz;
          } else {
            const sk = Math.sqrt(rad);
            const fac = eta * cosi - sk;
            dx = eta * ix + fac * nx;
            dy = eta * iy + fac * ny;
            dz = eta * iz + fac * nz;
          }
          const tz = Math.max(0.22, Math.abs(dz));
          const sample = sampleRefractionBackdrop(refractionBackdrop, cx + (dx / tz) * depth, cy + (dy / tz) * depth);
          sumR += sample[0] * band.r;
          sumG += sample[1] * band.g;
          sumB += sample[2] * band.b;
        }
        refrRgb = [sumR / SPECTRAL_SUM_R, sumG / SPECTRAL_SUM_G, sumB / SPECTRAL_SUM_B];
        refrFresnel = 0.04 + 0.96 * Math.pow(1 - dotNV, 4);
        refrCaustic = 0.95 + 0.24 * smoothstep(0.55, 0.96, nz);
        const nh = Math.max(0, nx * hx + ny * hy + nz * hz);
        refrSpec = (Math.pow(nh, 120) * 1.15 + Math.pow(nh, 22) * 0.2) * (1 - va);
      }
      let localDiff0 = 0;
      let localDiff1 = 0;
      let localDiff2 = 0;
      let localSpec0 = 0;
      let localSpec1 = 0;
      let localSpec2 = 0;
      let localShadowAlpha = 0;
      if (hasLocalLights) {
        const isOpaque = color[i + 3] > 0;
        const localHScale = sc > 0 || hasSculpt ? SCULPT_H_SCALE : (RELIEF_PX / 255) * light.relief * 0.55;
        const localReliefPx = sc > 0 || hasSculpt ? sculptReliefPx : Math.max(4, RELIEF_PX * light.relief);
        const h0Local = h * localHScale;
        const shininessL = 6 + 90 * gloss;
        for (let li = 0; li < localLights.length; li++) {
          const em = localLights[li];
          const dxL = em.x - wx;
          const dyL = em.y - wy;
          const dzL = em.z;
          const xyDist = Math.hypot(dxL, dyL);
          const dLen = Math.hypot(dxL, dyL, dzL);
          const atten = em.intensity / (1 + (dLen * dLen) / (em.radius * em.radius));
          if (atten < 0.008) continue;
          const invD = 1 / Math.max(1, dLen);
          const lxL = dxL * invD;
          const lyL = dyL * invD;
          const lzL = dzL * invD;
          let blockL = 0;
          if (hasRelief && xyDist >= 2) {
            const dirX = dxL / xyDist;
            const dirY = dyL / xyDist;
            const raySlopeL = lzL / Math.max(0.2, Math.hypot(lxL, lyL));
            const maxStepsL = Math.min(hasSculpt ? 24 : 18, Math.floor(xyDist * 0.5));
            for (let step = 1; step <= maxStepsL; step++) {
              const dist = step * 2.0;
              const sh = sampleBilinearH(x + dirX * dist, y + dirY * dist);
              if (!(sh > 0)) continue;
              const rayH = h0Local + (dist / localReliefPx) * raySlopeL;
              const diffH = sh * localHScale - rayH;
              if (diffH > 0) {
                const occ = Math.min(1, diffH * 3.2 * (1 - (step / (maxStepsL + 2)) * 0.45));
                if (occ > blockL) blockL = occ;
                if (blockL >= 0.96) break;
              }
            }
          }
          if (!isOpaque) {
            if (blockL > 0) localShadowAlpha = Math.max(localShadowAlpha, blockL * Math.min(1, atten) * 0.52);
            continue;
          }
          const dotNLL = nx * lxL + ny * lyL + nz * lzL;
          const ndl = Math.max(0, dotNLL);
          const wrapL = Math.max(0, (dotNLL + 0.35) / 1.35);
          const diffL = (0.14 + 0.86 * (ndl * 0.78 + wrapL * 0.22)) * (1 - blockL * 0.82) * ao;
          const hxRaw = lxL + vx;
          const hyRaw = lyL + vy;
          const hzRaw = lzL + vz;
          const hLenL = Math.hypot(hxRaw, hyRaw, hzRaw) || 1;
          const nhL = Math.max(0, (nx * hxRaw + ny * hyRaw + nz * hzRaw) / hLenL);
          const specL =
            hasSlope || (hasRelief && sc > 0)
              ? (Math.pow(nhL, Math.max(16, shininessL)) * 0.55 + Math.pow(nhL, 16) * 0.14) * (0.25 + 0.75 * gloss) * light.relief * (1 - va) * (1 - blockL * 0.88)
              : 0;
          localDiff0 += diffL * em.color[0] * atten;
          localDiff1 += diffL * em.color[1] * atten;
          localDiff2 += diffL * em.color[2] * atten;
          localSpec0 += specL * em.color[0] * atten;
          localSpec1 += specL * em.color[1] * atten;
          localSpec2 += specL * em.color[2] * atten;
        }
        if (!isOpaque && refr <= 0) {
          shadowAlpha = Math.max(shadowAlpha, localShadowAlpha);
          if (shadowAlpha > 0) {
            out[i] = 18;
            out[i + 1] = 22;
            out[i + 2] = 32;
            out[i + 3] = Math.round(Math.min(0.66, shadowAlpha) * 255);
          }
          continue;
        }
      }
      const coolShadow = maxBlock > 0 ? 0.62 * maxBlock * 0.035 * (sc > 0 ? sc : 1) : 0;
      for (let c = 0; c < 3; c++) {
        const a = SRGB_TO_LINEAR[color[i + c]];
        const fc = filmRgb ? filmRgb[c] : a;
        const effShade = c === 2 ? shade + coolShadow : shade;
        const diffAlbedo = fa > 0 ? a * (1 - fa * 0.75) + fc * fa * (0.45 + 0.55 * a) : a;
        const tint = metal * a + (1 - metal);
        const specTint = fa > 0 ? tint * (1 - fa) + fc * fa : tint;
        let v: number;
        if (hasSlope || (hasRelief && sc > 0)) {
          v = diffAlbedo * effShade * (1 - 0.35 * metal) + spec * specTint * (1 + metal);
        } else {
          v = maxBlock > 0 ? diffAlbedo * effShade : diffAlbedo;
        }
        if (hasLocalLights) {
          const ldC = c === 0 ? localDiff0 : c === 1 ? localDiff1 : localDiff2;
          const lsC = c === 0 ? localSpec0 : c === 1 ? localSpec1 : localSpec2;
          v = v * dirScale + diffAlbedo * ldC * (1 - 0.35 * metal) + lsC * specTint * (1 + metal);
        }
        if (velvet) {
          const vv = v * velvet.tone + velvet.sheen * (0.12 + 0.6 * a) * (0.5 + 0.5 * shade);
          v += (vv - v) * va;
        }
        if (envRgb) {
          const f0 = 0.08 * (1 - metal) + (0.55 + 0.45 * a) * metal;
          const fresnel = f0 + (1 - f0) * fresnelTerm;
          const reflTint = (1 - metal) + metal * (0.28 + 0.72 * a);
          const reflColor = envRgb[c] * studioMul * reflTint + studioSpec * reflTint;
          const reflMix = refl * (0.45 + 0.55 * fresnel) * (1 - va);
          v = v * (1 - reflMix * (0.55 + 0.35 * metal)) + reflColor * reflMix;
        }
        if (refrRgb) {
          const envSky = c === 2 ? 0.58 : c === 1 ? 0.55 : 0.52;
          const glassV = refrRgb[c] * refrCaustic * (1 - refrFresnel * 0.35) + refrFresnel * envSky + refrSpec;
          const colorAlpha = color[i + 3] / 255;
          const glassMix = colorAlpha > 0 ? refr + (1 - refr) * (1 - colorAlpha) : 1;
          v += (glassV - v) * glassMix;
        }
        if (flake) {
          // The flake's colour: rainbow, the film's colour on a film, or the paint's own, deeper (metallic).
          // Holographic flakes are silver until they catch the light, then split it into a rainbow.
          // Each flake mirrors a different part of the room, so unlit flakes vary in brightness.
          const tint = flakeRgb ? flakeRgb[c] : fc;
          const base = flakeRgb ? 0.16 + a * 0.3 + tint * 0.08 : filmRgb ? fc : a * (0.55 + 0.35 * a);
          const vf = base * flake.env * (0.6 + 0.4 * shade) + sheen * sheen * tint * 1.1 + flash * (tint * 2.5 + 1.2);
          v += (vf - v) * flake.cover;
        }
        out[i + c] = linearToSrgb8(v);
      }
      if (refrRgb && color[i + 3] < 255) {
        const refrA = Math.round(smoothstep(0.02, 0.35, refr) * 255);
        if (refrA > out[i + 3]) out[i + 3] = refrA;
      }
      if (shadowAlpha > 0 && out[i + 3] < 255) {
        const srcA = out[i + 3] / 255;
        const combA = srcA + shadowAlpha * (1 - srcA);
        const wPaint = combA > 0 ? srcA / combA : 1;
        out[i] = Math.round(18 * (1 - wPaint) + out[i] * wPaint);
        out[i + 1] = Math.round(22 * (1 - wPaint) + out[i + 1] * wPaint);
        out[i + 2] = Math.round(32 * (1 - wPaint) + out[i + 2] * wPaint);
        out[i + 3] = Math.round(combA * 255);
      }
    }
  }
  return out;
}

function safePointRgb(hex: string): [number, number, number] {
  try {
    return parseHexColor(hex, 'point light color');
  } catch {
    return [255, 245, 230];
  }
}

function collectLocalLights(
  light: PaintLighting,
  emitters: readonly LightEmitter[] | null | undefined,
): { lights: LocalLight[]; dirScale: number } {
  const lights: LocalLight[] = [];
  if (light.point && light.point.intensity > 0) {
    const rgb = safePointRgb(light.point.color);
    lights.push({
      x: light.point.x,
      y: light.point.y,
      z: light.point.z,
      radius: light.point.radius,
      color: [SRGB_TO_LINEAR[rgb[0]], SRGB_TO_LINEAR[rgb[1]], SRGB_TO_LINEAR[rgb[2]]],
      intensity: light.point.intensity,
    });
  }
  const emCast = light.emissiveCast ?? 0;
  if (emCast > 0 && emitters?.length) {
    for (const em of emitters) {
      if (!(em.intensity * emCast > 0)) continue;
      lights.push({
        x: em.x,
        y: em.y,
        z: em.z,
        radius: em.radius,
        color: em.color,
        intensity: em.intensity * emCast,
      });
    }
  }
  const dirScale = light.point && light.point.intensity > 0 ? 0.22 : emCast > 0 && emitters?.length ? 1 - 0.55 * emCast : 1;
  return { lights, dirScale };
}

/**
 * Applies the movable point light and emissive-paint lights to a paper RGBA tile post-cache so the
 * underlying Perlin grain tile stays cached untouched across interactive drags.
 */
export function shadePaperLocalLights(
  pixels: Uint8ClampedArray,
  rect: RasterRect,
  light: PaintLighting,
  emitters: readonly LightEmitter[] | null = null,
): Uint8ClampedArray {
  const { lights: all, dirScale } = collectLocalLights(light, emitters);
  if (all.length === 0) return pixels;
  const out = new Uint8ClampedArray(pixels);
  const { x: rx, y: ry, width: w, height: h } = rect;
  // Skip, for the whole rect, the lights that do not reach even its nearest pixel (the same cut-off
  // as below, so the result is unchanged); with none left the paper is only scaled, by a table.
  const lights = all.filter((em) => {
    const dx = em.x - Math.min(Math.max(em.x, rx + 0.5), rx + w - 0.5);
    const dy = em.y - Math.min(Math.max(em.y, ry + 0.5), ry + h - 0.5);
    const d2 = dx * dx + dy * dy + em.z * em.z;
    return em.intensity / (1 + d2 / (em.radius * em.radius)) >= 0.008 * (1 - 1e-9);
  });
  if (lights.length === 0) {
    const table = new Uint8ClampedArray(256);
    for (let v = 0; v < 256; v++) table[v] = linearToSrgb8(SRGB_TO_LINEAR[v] * (dirScale + 0));
    for (let i = 0; i < out.length; i += 4) {
      if (out[i + 3] === 0) continue;
      out[i] = table[pixels[i]];
      out[i + 1] = table[pixels[i + 1]];
      out[i + 2] = table[pixels[i + 2]];
    }
    return out;
  }
  for (let py = 0; py < h; py++) {
    const wy = ry + py + 0.5;
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4;
      if (out[i + 3] === 0) continue;
      const wx = rx + px + 0.5;
      let ld0 = 0;
      let ld1 = 0;
      let ld2 = 0;
      for (let li = 0; li < lights.length; li++) {
        const em = lights[li];
        const dx = em.x - wx;
        const dy = em.y - wy;
        const dz = em.z;
        const dLen = Math.hypot(dx, dy, dz);
        const atten = em.intensity / (1 + (dLen * dLen) / (em.radius * em.radius));
        if (atten < 0.008) continue;
        const lz = dz / Math.max(1, dLen);
        const ndl = Math.max(0, lz);
        const wrap = Math.max(0, (lz + 0.35) / 1.35);
        const diffL = (0.14 + 0.86 * (ndl * 0.78 + wrap * 0.22)) * atten;
        ld0 += diffL * em.color[0];
        ld1 += diffL * em.color[1];
        ld2 += diffL * em.color[2];
      }
      out[i] = linearToSrgb8(SRGB_TO_LINEAR[pixels[i]] * (dirScale + ld0));
      out[i + 1] = linearToSrgb8(SRGB_TO_LINEAR[pixels[i + 1]] * (dirScale + ld1));
      out[i + 2] = linearToSrgb8(SRGB_TO_LINEAR[pixels[i + 2]] * (dirScale + ld2));
    }
  }
  return out;
}

const litTileIds = new WeakMap<Tile, number>();
let nextLitTileId = 1;
function litTileId(t: Tile): number {
  let id = litTileIds.get(t);
  if (id === undefined) litTileIds.set(t, (id = nextLitTileId++));
  return id;
}

function tileBoundsRect(surface: TiledSurface, margin = 0): RasterRect | null {
  if (surface.tiles.size === 0) return null;
  let minTx = Infinity;
  let minTy = Infinity;
  let maxTx = -Infinity;
  let maxTy = -Infinity;
  for (const key of surface.tiles.keys()) {
    const { tx, ty } = tileCoord(key);
    if (tx < minTx) minTx = tx;
    if (ty < minTy) minTy = ty;
    if (tx > maxTx) maxTx = tx;
    if (ty > maxTy) maxTy = ty;
  }
  return {
    x: minTx * TILE - margin,
    y: minTy * TILE - margin,
    width: (maxTx - minTx + 1) * TILE + 2 * margin,
    height: (maxTy - minTy + 1) * TILE + 2 * margin,
  };
}

function unionTileRects(rects: Array<RasterRect | null>): RasterRect | null {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const r of rects) {
    if (!r || !(r.width > 0 && r.height > 0)) continue;
    if (r.x < x0) x0 = r.x;
    if (r.y < y0) y0 = r.y;
    if (r.x + r.width > x1) x1 = r.x + r.width;
    if (r.y + r.height > y1) y1 = r.y + r.height;
  }
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

function channelSignature(prefix: string, surface: TiledSurface | null | undefined): string {
  if (!surface || surface.tiles.size === 0) return `${prefix}:0`;
  const parts: string[] = [prefix];
  const sorted = [...surface.tiles.entries()].sort((a, b) => a[0] - b[0]);
  for (const [key, tile] of sorted) parts.push(`${key}=${litTileId(tile)}`);
  return parts.join(',');
}

/** The tiles a resident GPU layer was uploaded from, per channel (null: channel not uploaded). */
interface GpuLayerTiles {
  c: Map<TileKey, Tile>;
  h: Map<TileKey, Tile> | null;
  m: Map<TileKey, Tile> | null;
  s: Map<TileKey, Tile> | null;
}

/**
 * The part of `rect` whose tiles differ between two uploads, or 'all' when a channel appeared or
 * went away (the textures must be rebuilt), or null when no tile in `rect` changed.
 */
function changedTilesRect(prev: GpuLayerTiles, cur: GpuLayerTiles, rect: RasterRect): RasterRect | 'all' | null {
  let dirty: RasterRect | null = null;
  for (const name of ['c', 'h', 'm', 's'] as const) {
    const a = prev[name];
    const b = cur[name];
    if (!a !== !b) return 'all';
    if (!a || !b || a === b) continue;
    const visit = (key: TileKey) => {
      if (a.get(key) === b.get(key)) return;
      const { tx, ty } = tileCoord(key);
      dirty = unionTileRects([dirty, { x: tx * TILE, y: ty * TILE, width: TILE, height: TILE }]);
    };
    for (const key of a.keys()) visit(key);
    for (const key of b.keys()) if (!a.has(key)) visit(key);
  }
  return dirty ? clipRect(dirty, rect) : null;
}

function clipRect(a: RasterRect, b: RasterRect): RasterRect | null {
  const x0 = Math.max(a.x, b.x);
  const y0 = Math.max(a.y, b.y);
  const x1 = Math.min(a.x + a.width, b.x + b.width);
  const y1 = Math.min(a.y + a.height, b.y + b.height);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : null;
}

export interface LitCacheGpuOptions {
  engine: ThickLightingWebGL | null;
  layerId: string;
  onGpu?: () => void;
  onFallback?: (reason: string) => void;
}

/** Cache of lit tiles for one layer, by the identity of their inputs. */
export class LitCache {
  private readonly tiles = new Map<TileKey, { inputs: unknown[]; tile: Tile }>();
  /** The last GPU-lit frame: its key, inputs and output, so a stroke relights only what it changed. */
  private gpuState: { key: string; lk: string; rect: RasterRect; surfaceKey: string; tiles: GpuLayerTiles; surface: TiledSurface } | null = null;

  /**
   * The layer's pixels lit (tiles without relief, film or ferrofluid nearby are the colour tiles
   * themselves). Without ferrofluid this is the thick-paint / thin-film pass; with it, the liquid
   * ferrofluid adds its carrier colour, glossy metallic material and (near magnets) Rosensweig
   * spike heights before the same lighting.
   */
  lit(
    color: TiledSurface,
    ch: ThickChannels,
    light: PaintLighting,
    viewTilt: PaintViewTilt = DEFAULT_VIEW_TILT,
    ferro?: FerroLayerInput | null,
    age?: PaintAgeSettings | null,
    layerCount = 1,
    offset: { x: number; y: number } = { x: 0, y: 0 },
    env: ReflectionEnv | null = null,
    refractionBackdrop: RefractionBackdrop | null = null,
    emitters: readonly LightEmitter[] | null = null,
    gpu?: LitCacheGpuOptions | null,
  ): TiledSurface {
    const activeEmitters = (light.emissiveCast ?? 0) > 0 && emitters?.length ? emitters : null;
    if (ferro && ferro.surface.tiles.size > 0) return this.litFerro(color, ch, light, viewTilt, ferro, offset, activeEmitters);
    const hasCracks = Boolean(age && isAgeActive(age) && age.cracks > 0 && light.relief > 0);
    const hasRelief = (ch.height.tiles.size > 0 || hasCracks) && light.relief > 0;
    const hasSculpt = hasRelief && (ch.sculpt?.tiles.size ?? 0) > 0;
    const hasFilm = ch.film.tiles.size > 0;
    const hasFlock = (ch.flock?.tiles.size ?? 0) > 0;
    const hasReflection = Boolean(env && (ch.reflection?.tiles.size ?? 0) > 0);
    const hasRefraction = Boolean(refractionBackdrop && (ch.refraction?.tiles.size ?? 0) > 0);
    const hasLocalLights = Boolean((light.point && light.point.intensity > 0) || activeEmitters);
    if (!hasRelief && !hasFilm && !hasFlock && !hasReflection && !hasRefraction && !hasLocalLights) return color;
    const emKey = activeEmitters ? `|${lightEmittersKey(activeEmitters)}` : '';
    const lk = `${lightingKey(light)}|${viewTiltKey(viewTilt)}${hasCracks ? `|${ageKey(age!)}|${layerCount}` : ''}${hasCracks || hasReflection || hasRefraction || hasLocalLights ? `|${offset.x},${offset.y}` : ''}${emKey}`;
    if (gpu?.engine && !hasFilm && !hasFlock && !hasReflection && !hasRefraction && !hasCracks) {
      const engine = gpu.engine;
      const sup = engine.support();
      if (!sup.available) {
        gpu.onFallback?.(sup.reason ?? 'WebGL2 unavailable');
      } else {
        const rect = unionTileRects([
          tileBoundsRect(color, 0),
          hasRelief ? tileBoundsRect(ch.height, hasLocalLights ? LOCAL_SHADOW_REACH : 2) : null,
          hasSculpt ? tileBoundsRect(ch.sculpt!, hasLocalLights ? LOCAL_SHADOW_REACH : SCULPT_LIGHT_REACH) : null,
        ]);
        if (!rect) return color;
        if (rect.width <= 4096 && rect.height <= 4096) {
          const surfaceKey = [
            `${rect.x},${rect.y},${rect.width},${rect.height}`,
            channelSignature('c', color),
            channelSignature('h', hasRelief ? ch.height : null),
            channelSignature('m', ch.material),
            channelSignature('s', hasSculpt ? ch.sculpt : null),
          ].join('|');
          const frameKey = `${surfaceKey}|${lk}`;
          const prev = this.gpuState;
          if (prev?.key === frameKey) {
            gpu.onGpu?.();
            return prev.surface;
          }
          const tiles: GpuLayerTiles = {
            c: new Map(color.tiles),
            h: hasRelief ? new Map(ch.height.tiles) : null,
            m: ch.material.tiles.size > 0 ? new Map(ch.material.tiles) : null,
            s: hasSculpt ? new Map(ch.sculpt!.tiles) : null,
          };
          const gpuLight = hasRelief ? light : { ...light, relief: 0 };
          const origin = { x: rect.x + offset.x, y: rect.y + offset.y };
          const emit = activeEmitters ?? [];
          let outSurface: TiledSurface | null = null;
          // Same bounds and lighting, some tiles changed (a stroke): upload those tiles and relight
          // only them plus the reach of the shadows they cast, instead of the whole layer.
          const sameRect = prev && prev.rect.x === rect.x && prev.rect.y === rect.y && prev.rect.width === rect.width && prev.rect.height === rect.height;
          if (prev && sameRect && prev.lk === lk && engine.hasLayer(gpu.layerId, prev.surfaceKey)) {
            const dirty = changedTilesRect(prev.tiles, tiles, rect);
            if (dirty && dirty !== 'all') {
              const local = { x: dirty.x - rect.x, y: dirty.y - rect.y, width: dirty.width, height: dirty.height };
              const updated = engine.updateLayerRegion(
                gpu.layerId,
                surfaceKey,
                local,
                readRegion(color, dirty),
                hasRelief ? readRegion(ch.height, dirty) : new Uint8ClampedArray(dirty.width * dirty.height),
                tiles.m ? readRegion(ch.material, dirty) : null,
                tiles.s ? readRegion(ch.sculpt!, dirty) : null,
              );
              if (updated) {
                const reach = (hasLocalLights ? LOCAL_SHADOW_REACH : SCULPT_LIGHT_REACH) + 2;
                const relit = clipRect({ x: dirty.x - reach, y: dirty.y - reach, width: dirty.width + 2 * reach, height: dirty.height + 2 * reach }, rect)!;
                const px = engine.renderLayer(gpu.layerId, origin, gpuLight, emit, viewTilt, { x: relit.x - rect.x, y: relit.y - rect.y, width: relit.width, height: relit.height });
                if (px) outSurface = writeRegion(prev.surface, relit, px);
              }
            }
          }
          if (!outSurface) {
            let uploaded = engine.hasLayer(gpu.layerId, surfaceKey);
            if (!uploaded) {
              const cBytes = readRegion(color, rect);
              const hBytes = hasRelief ? readRegion(ch.height, rect) : new Uint8ClampedArray(rect.width * rect.height);
              const mBytes = tiles.m ? readRegion(ch.material, rect) : null;
              const sBytes = tiles.s ? readRegion(ch.sculpt!, rect) : null;
              uploaded = engine.uploadLayer(gpu.layerId, surfaceKey, rect.width, rect.height, cBytes, hBytes, mBytes, sBytes);
            }
            const px = uploaded ? engine.renderLayer(gpu.layerId, origin, gpuLight, emit, viewTilt) : null;
            if (px) outSurface = surfaceFromPixels({ width: rect.width, height: rect.height, data: px }, 4, rect.x, rect.y);
          }
          if (outSurface) {
            this.gpuState = { key: frameKey, lk, rect, surfaceKey, tiles, surface: outSurface };
            gpu.onGpu?.();
            return outSurface;
          }
          this.gpuState = null;
          gpu.onFallback?.(engine.uploadRefusal ?? 'WebGL2 lighting render failed');
        } else {
          gpu.onFallback?.('Layer bounds exceed 4096 px GPU texture limit');
        }
      }
    }
    const out = new Map(color.tiles);
    const keys = new Set<TileKey>();
    for (const key of color.tiles.keys()) keys.add(key);
    const expandReliefTiles = hasSculpt || (hasRelief && hasLocalLights);
    if (hasSculpt) {
      for (const skey of ch.sculpt!.tiles.keys()) {
        const { tx: stx, ty: sty } = tileCoord(skey);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nk = tileKeyIn(stx + dx, sty + dy);
            if (nk >= 0) keys.add(nk);
          }
        }
      }
    } else if (expandReliefTiles) {
      for (const hkey of ch.height.tiles.keys()) {
        const { tx: htx, ty: hty } = tileCoord(hkey);
        for (let dy = -1; dy <= 1; dy++) {
          for (let dx = -1; dx <= 1; dx++) {
            const nk = tileKeyIn(htx + dx, hty + dy);
            if (nk >= 0) keys.add(nk);
          }
        }
      }
    }
    if (hasRefraction) for (const key of ch.refraction!.tiles.keys()) keys.add(key);
    for (const key of keys) {
      const tile = color.tiles.get(key) ?? null;
      const tx = (key % 65536) - 32768;
      const ty = Math.floor(key / 65536) - 32768;
      const around = (dx: number, dy: number) => ch.height.tiles.get(tileKeyIn(tx + dx, ty + dy))?.data ?? null;
      let any = hasCracks;
      if (hasRelief && !any) {
        for (let dy = -1; dy <= 1 && !any; dy++) for (let dx = -1; dx <= 1 && !any; dx++) if (around(dx, dy)) any = true;
      }
      const f = ch.film.tiles.get(key) ?? null;
      const fk = hasFlock ? (ch.flock!.tiles.get(key) ?? null) : null;
      const rf = hasReflection ? (ch.reflection!.tiles.get(key) ?? null) : null;
      const scTile = hasSculpt ? (ch.sculpt!.tiles.get(key) ?? null) : null;
      let anySculptAround = Boolean(scTile);
      if (hasSculpt && !anySculptAround) {
        for (let dy = -1; dy <= 1 && !anySculptAround; dy++) {
          for (let dx = -1; dx <= 1 && !anySculptAround; dx++) {
            if (ch.sculpt!.tiles.get(tileKeyIn(tx + dx, ty + dy))) anySculptAround = true;
          }
        }
      }
      const rfr = hasRefraction ? (ch.refraction!.tiles.get(key) ?? null) : null;
      const anyLocalShadowAround = hasLocalLights && any;
      if (!tile && !anySculptAround && !rfr && !anyLocalShadowAround) continue;
      if (!any && !f && !fk && !rf && !anySculptAround && !rfr && !hasLocalLights) continue;
      const m = hasRelief || rf || anySculptAround || rfr ? (ch.material.tiles.get(key) ?? null) : null;
      const inputs: unknown[] = [tile, lk, m, f, fk, rf, rf ? env : null, scTile, rfr, rfr ? refractionBackdrop : null];
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nk = tileKeyIn(tx + dx, ty + dy);
          inputs.push(hasRelief ? (ch.height.tiles.get(nk) ?? null) : null);
          if (hasSculpt) inputs.push(ch.sculpt!.tiles.get(nk) ?? null);
          if (hasCracks) inputs.push(color.tiles.get(nk) ?? null);
        }
      }
      const cached = this.tiles.get(key);
      if (cached && cached.inputs.length === inputs.length && cached.inputs.every((v, i) => v === inputs[i])) {
        out.set(key, cached.tile);
        continue;
      }
      const cd = tile ? expand(tile, 4) : new Uint8ClampedArray(TILE * TILE * 4);
      const heightTileAt = (ntx: number, nty: number): Uint8ClampedArray | null => {
        const nk = tileKeyIn(ntx, nty);
        const ht = ch.height.tiles.get(nk);
        const baseH = ht ? expand(ht, 1) : null;
        if (!hasCracks) return baseH;
        const ct = ntx === tx && nty === ty ? cd : (() => {
          const nt = color.tiles.get(nk);
          return nt ? expand(nt, 4) : null;
        })();
        return carveAgeCrackHeightTile(ct, baseH, ntx, nty, offset, age!, layerCount);
      };
      const hd = hasRelief ? heightTileAt(tx, ty) : null;
      const md = m ? expand(m, 4) : null;
      const fd = f ? expand(f, 4) : null;
      const scd = scTile ? expand(scTile, 1) : null;
      const sculptAroundAt = hasSculpt
        ? (dx: number, dy: number): Uint8ClampedArray | null => {
            const st = ch.sculpt!.tiles.get(tileKeyIn(tx + dx, ty + dy));
            return st ? expand(st, 1) : null;
          }
        : null;
      const data = lightTile(
        cd,
        hd,
        (dx, dy) => heightTileAt(tx + dx, ty + dy),
        md,
        light,
        fd,
        viewTilt,
        { x: tx * TILE, y: ty * TILE },
        fk ? expand(fk, 4) : null,
        rf ? expand(rf, 1) : null,
        rf ? env : null,
        offset,
        scd,
        sculptAroundAt,
        rfr ? expand(rfr, 1) : null,
        rfr ? refractionBackdrop : null,
        activeEmitters,
      );
      if (!tile) {
        const litEmpty = finishTile(data, 4, 0);
        if (litEmpty) {
          this.tiles.set(key, { inputs, tile: litEmpty });
          out.set(key, litEmpty);
        } else {
          this.tiles.delete(key);
        }
        continue;
      }
      const lit: Tile = { data, uniform: null };
      this.tiles.set(key, { inputs, tile: lit });
      out.set(key, lit);
    }
    for (const key of [...this.tiles.keys()]) if (!keys.has(key)) this.tiles.delete(key);
    return new TiledSurface(4, out, color.defaultValue);
  }

  /**
   * The ferrofluid lighting pass: every tile with ferrofluid or thick relief nearby is lit, with the
   * liquid's carrier colour and gloss / metal material blended in and its spikes added to the
   * height field. Thick relief is lit even when `light.relief` is 0 here (the spikes need it), and
   * a thin film on the same layer still colours the lit tiles.
   */
  private litFerro(
    color: TiledSurface,
    ch: ThickChannels,
    light: PaintLighting,
    viewTilt: PaintViewTilt,
    ferro: FerroLayerInput,
    offset: { x: number; y: number } = { x: 0, y: 0 },
    emitters: readonly LightEmitter[] | null = null,
  ): TiledSurface {
    const hasFerroSpikes = ferro.magnets.length > 0;
    const hasLocalLights = Boolean((light.point && light.point.intensity > 0) || emitters?.length);
    const emKey = emitters?.length ? `|${lightEmittersKey(emitters)}` : '';
    const lk = `${lightingKey(light)}|${viewTiltKey(viewTilt)}${hasLocalLights ? `|${offset.x},${offset.y}` : ''}${emKey}`;
    const fk = ferroCacheKey(ferro);
    const out = new Map(color.tiles);
    const keys = new Set<TileKey>();
    for (const key of color.tiles.keys()) keys.add(key);
    for (const key of ferro.surface.tiles.keys()) keys.add(key);
    for (const key of keys) {
      const tile = color.tiles.get(key) ?? null;
      const tx = (key % 65536) - 32768;
      const ty = Math.floor(key / 65536) - 32768;
      const aroundH = (dx: number, dy: number) => ch.height.tiles.get(tileKeyIn(tx + dx, ty + dy)) ?? null;
      const aroundF = (dx: number, dy: number) => ferro.surface.tiles.get(tileKeyIn(tx + dx, ty + dy)) ?? null;
      const film = ch.film.tiles.get(key) ?? null;
      let any = !!film;
      for (let dy = -1; dy <= 1 && !any; dy++) {
        for (let dx = -1; dx <= 1 && !any; dx++) {
          if (aroundH(dx, dy) || aroundF(dx, dy)) any = true;
        }
      }
      if (!any) continue;
      const m = ch.material.tiles.get(key) ?? null;
      const f = ferro.surface.tiles.get(key) ?? null;
      if (!tile && !f) continue;
      const inputs: unknown[] = [tile, lk, m, fk, film];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) inputs.push(aroundH(dx, dy));
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) inputs.push(aroundF(dx, dy));
      const cached = this.tiles.get(key);
      if (cached && cached.inputs.length === inputs.length && cached.inputs.every((v, i) => v === inputs[i])) {
        out.set(key, cached.tile);
        continue;
      }

      let cd = tile ? expand(tile, 4) : new Uint8ClampedArray(TILE * TILE * 4);
      let md = m ? expand(m, 4) : null;
      if (f) {
        const fd = expand(f, 1);
        cd = new Uint8ClampedArray(cd);
        const mBuf = md ? new Uint8ClampedArray(md) : new Uint8ClampedArray(TILE * TILE * 4);
        for (let p = 0; p < fd.length; p++) {
          const fb = fd[p];
          if (!fb) continue;
          const i = p * 4;
          if (cd[i + 3] < fb) {
            const a0 = cd[i + 3] / fb;
            cd[i] = Math.round(cd[i] * a0 + FERRO_CARRIER_RGB[0] * (1 - a0));
            cd[i + 1] = Math.round(cd[i + 1] * a0 + FERRO_CARRIER_RGB[1] * (1 - a0));
            cd[i + 2] = Math.round(cd[i + 2] * a0 + FERRO_CARRIER_RGB[2] * (1 - a0));
            cd[i + 3] = fb;
          }
          const w = fb / 255;
          mBuf[i] = Math.max(mBuf[i], Math.round(FERRO_DEFAULT_GLOSS * w));
          mBuf[i + 1] = Math.max(mBuf[i + 1], Math.round(FERRO_DEFAULT_METALLIC * w));
          mBuf[i + 2] = Math.max(mBuf[i + 2], Math.round(FERRO_DEFAULT_RIM * w));
          mBuf[i + 3] = mBuf[i + 3] || 255;
        }
        md = mBuf;
      }

      const buildHeightTile = (ntx: number, nty: number): Uint8ClampedArray | null => {
        const nkey = tileKeyIn(ntx, nty);
        const ht = ch.height.tiles.get(nkey) ?? null;
        const ft = hasFerroSpikes ? (ferro.surface.tiles.get(nkey) ?? null) : null;
        if (!ht && !ft) return null;
        if (!ft) return expand(ht!, 1);
        const hBase = ht ? expand(ht, 1) : null;
        const fData = expand(ft, 1);
        const outH = hBase ? new Uint8ClampedArray(hBase) : new Uint8ClampedArray(TILE * TILE);
        const ox = ntx * TILE + ferro.offset.x + 0.5;
        const oy = nty * TILE + ferro.offset.y + 0.5;
        for (let py = 0, p = 0; py < TILE; py++) {
          const docY = oy + py;
          for (let px = 0; px < TILE; px++, p++) {
            const fb = fData[p];
            if (!fb) continue;
            const hs = ferroSpikeHeightAt(ox + px, docY, fb, ferro.magnets, ferro.settings);
            if (hs > 0) outH[p] = Math.min(255, outH[p] + hs);
          }
        }
        return outH;
      };

      const hd = buildHeightTile(tx, ty);
      const data = lightTile(cd, hd, (dx, dy) => buildHeightTile(tx + dx, ty + dy), md, light, film ? expand(film, 4) : null, viewTilt, { x: tx * TILE, y: ty * TILE }, null, null, null, offset, null, null, null, null, emitters);
      const lit: Tile = { data, uniform: null };
      this.tiles.set(key, { inputs, tile: lit });
      out.set(key, lit);
    }
    for (const key of [...this.tiles.keys()]) if (!keys.has(key)) this.tiles.delete(key);
    return new TiledSurface(4, out, color.defaultValue);
  }
}

/** A tile's pixels as a full buffer (uniform tiles are stored compactly). */
function expand(t: Tile, channels: 1 | 4): Uint8ClampedArray {
  if (t.data.length === TILE * TILE * channels) return t.data;
  const out = new Uint8ClampedArray(TILE * TILE * channels);
  const u = t.uniform ?? 0;
  if (channels === 1) out.fill(u & 255);
  else {
    const bytes = [(u >>> 24) & 255, (u >>> 16) & 255, (u >>> 8) & 255, u & 255];
    for (let i = 0; i < out.length; i += 4) out.set(bytes, i);
  }
  return out;
}

/** Bilinearly interpolated value noise on `[0, 1)` over `hash2`, bit-exact with Swift `smoothNoise2`. */
export function smoothNoise2(x: number, y: number, salt: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy, salt);
  const b = hash2(ix + 1, iy, salt);
  const c = hash2(ix, iy + 1, salt);
  const d = hash2(ix + 1, iy + 1, salt);
  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
}

/**
 * Spatial thin-film thickness (nm, clamped to `100..1000`) with swirling domain-warped oil-slick
 * contours and a stroke-edge meniscus scaled by `contour` (`0..1`).
 */
export function oilContourNm(wx: number, wy: number, baseNm: number, contour: number, edgeFactor: number): number {
  if (!(contour > 0)) return Math.max(100, Math.min(1000, baseNm));
  const sx = wx / 48;
  const sy = wy / 48;
  const qx = smoothNoise2(sx, sy, 0x51a1) * 2 - 1;
  const qy = smoothNoise2(sx + 5.2, sy + 1.3, 0x51a2) * 2 - 1;
  const wx2 = sx + qx * 1.15;
  const wy2 = sy + qy * 1.15;
  const n1 = smoothNoise2(wx2, wy2, 0x51a3) * 2 - 1;
  const n2 = smoothNoise2(wx2 * 2.1 + 3.7, wy2 * 2.1 - 2.4, 0x51a4) * 2 - 1;
  const swirl = n1 * 0.72 + n2 * 0.28;
  const meniscus = (edgeFactor - 0.5) * 140;
  return Math.max(100, Math.min(1000, baseNm + contour * (swirl * 360 + meniscus)));
}

/**
 * Post-stroke oil-slick settle flux (`1 -> 0` with cubic ease-out): returns exact `0` at and past
 * `durationMs`.
 */
export function oilSettleFlux(elapsedMs: number, durationMs: number): number {
  if (!(durationMs > 0) || elapsedMs >= durationMs) return 0;
  const u = Math.max(0, Math.min(1, elapsedMs / durationMs));
  const r = 1 - u;
  return r * r * r;
}

/** Triangle-wave mirrors a shifted thickness back into the `100..1000` nm channel encoding. */
export function foldFilmNm(nm: number): number {
  const x = (nm - 100) / 900;
  const m = x - 2 * Math.floor(x / 2);
  const t = m <= 1 ? m : 2 - m;
  return 100 + t * 900;
}

/** Per-stroke thin-film settle mask & metadata used by view-only post-stroke settling animations. */
export interface FilmSettleData {
  mask: TiledSurface;
  duration: number;
  contour: number;
}

/**
 * View-only oil-slick settling frame: shifts the committed thin-film thickness across `mask` by
 * flowing domain contours parameterized by `flux` (`1 -> 0`), returning `baseFilm` when settled.
 */
export function renderFilmSettleSurface(
  baseFilm: TiledSurface,
  mask: TiledSurface,
  offset: { x: number; y: number },
  contour: number,
  flux: number,
): TiledSurface {
  if (!(flux > 0) || mask.tiles.size === 0) return baseFilm;
  const out = new Map(baseFilm.tiles);
  const span = 0.45 + 0.55 * contour;
  const drift = (1 - flux) * 2.2;
  for (const [key, maskTile] of mask.tiles) {
    const baseTile = baseFilm.tiles.get(key);
    if (!baseTile) continue;
    const { tx, ty } = tileCoord(key);
    const data = new Uint8ClampedArray(expand(baseTile, 4));
    const mData = expand(maskTile, 1);
    const ox = tx * TILE + offset.x;
    const oy = ty * TILE + offset.y;
    for (let y = 0; y < TILE; y++) {
      for (let x = 0; x < TILE; x++) {
        const p = y * TILE + x;
        const i = p * 4;
        const mv = mData[p];
        if (mv === 0 || data[i + 3] === 0) continue;
        const wx = ox + x;
        const wy = oy + y;
        const weight = mv / 255;
        const fx = wx / 44 + drift;
        const fy = wy / 44 - drift * 0.65;
        const flow =
          (smoothNoise2(fx, fy, 0x51b1) * 2 - 1) * 0.65 +
          (smoothNoise2(fx * 1.9 - drift * 0.8, fy * 1.9 + drift * 0.5, 0x51b2) * 2 - 1) * 0.35;
        const deltaNm = flux * weight * span * (180 + flow * 240);
        const baseNm = 100 + (data[i] / 255) * 900;
        const nm = foldFilmNm(baseNm + deltaNm);
        data[i] = Math.round(((nm - 100) / 900) * 255);
      }
    }
    const finished = finishTile(data, 4, 0);
    if (finished) out.set(key, finished);
    else out.delete(key);
  }
  return new TiledSurface(4, out, 0);
}

/** Live thin-film iridescence buffer for any stroke engine (deposits or erases into 4-channel `ThickChannels.film`). */
export class FilmBuffer {
  private readonly tiles = new Map<TileKey, Uint8ClampedArray>();
  /** Flocked velvet laid or erased by this stroke (it rides with the film: see `flock.ts`). */
  private readonly flockTiles = new Map<TileKey, Uint8ClampedArray>();
  /** Per-pixel mask of where this stroke deposited settling iridescence (1-channel, 0..255). */
  private readonly settleMaskTiles = new Map<TileKey, Uint8ClampedArray>();
  private settleInfo: { duration: number; contour: number } | null = null;

  constructor(
    private readonly base: TiledSurface,
    private readonly offset: { x: number; y: number } = { x: 0, y: 0 },
    private readonly mask: PaintTileTarget['selection'] = null,
    /** The layer's flock channel before the stroke, when any. */
    private readonly flockBase: TiledSurface | null = null,
  ) {}

  private flockTile(tx: number, ty: number, create: boolean): Uint8ClampedArray | null {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return null;
    let t = this.flockTiles.get(key);
    if (!t) {
      const b = this.flockBase?.tiles.get(key);
      if (!b && !create) return null;
      t = b ? new Uint8ClampedArray(expand(b, 4)) : new Uint8ClampedArray(TILE * TILE * 4);
      this.flockTiles.set(key, t);
    }
    return t;
  }

  /**
   * Lays flocked velvet over `rect` with per-pixel `coverage` (0..1) scaled by `strength` (0..1): the
   * pile lies along the dab's `direction` (radians counter-clockwise, y up), turned in patches by
   * `flock.crush`.
   */
  depositFlock(rect: RasterRect, coverage: ArrayLike<number>, strength: number, flock: FlockSettings, direction: number): void {
    if (strength <= 0) return;
    const pileByte = flockPileByte(flock);
    const ox = this.offset.x;
    const oy = this.offset.y;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const wx = rect.x + xx;
        const wy = rect.y + yy;
        const c = Math.min(1, coverage[p] * strength * this.maskAt(wx, wy));
        if (c <= 0) continue;
        const lx = wx - ox;
        const ly = wy - oy;
        const t = this.flockTile(Math.floor(lx / TILE), Math.floor(ly / TILE), true);
        if (!t) continue;
        const [dx, dy] = flockDirection(direction, flock.crush, lx, ly);
        layFlockPixel(t, ((ly & 255) * TILE + (lx & 255)) * 4, c, dx, dy, pileByte);
      }
    }
  }

  /** The flock channel with this stroke, or null when the layer has none and the stroke laid none. */
  flockSurface(): TiledSurface | null {
    if (!this.flockTiles.size) return this.flockBase;
    const out = new Map(this.flockBase?.tiles ?? []);
    for (const [k, d] of this.flockTiles) {
      const t = finishTile(new Uint8ClampedArray(d), 4, 0);
      if (t) out.set(k, t);
      else out.delete(k);
    }
    return new TiledSurface(4, out, 0);
  }

  private maskAt(wx: number, wy: number): number {
    const sel = this.mask;
    if (!sel) return 1;
    return wx >= 0 && wy >= 0 && wx < sel.width && wy < sel.height ? sel.data[wy * sel.width + wx] / 255 : 0;
  }

  private tile(tx: number, ty: number): Uint8ClampedArray {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return outsideTile(4);
    let t = this.tiles.get(key);
    if (!t) {
      const b = this.base.tiles.get(key);
      t = b ? new Uint8ClampedArray(expand(b, 4)) : new Uint8ClampedArray(TILE * TILE * 4);
      this.tiles.set(key, t);
    }
    return t;
  }

  private settleMaskTile(tx: number, ty: number): Uint8ClampedArray {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return outsideTile(1);
    let t = this.settleMaskTiles.get(key);
    if (!t) {
      t = new Uint8ClampedArray(TILE * TILE);
      this.settleMaskTiles.set(key, t);
    }
    return t;
  }

  /** Deposits thin-film iridescence over `rect` with per-pixel `coverage` (0..1) scaled by `strength` (0..1). */
  deposit(rect: RasterRect, coverage: ArrayLike<number>, strength: number, ir: IridescenceSettings, pressure = 0.5): void {
    if (strength <= 0) return;
    const baseNm = Math.max(100, Math.min(1000, ir.thickness * (1 + ir.pressureToThickness * (pressure - 0.5) * 2)));
    const flatRByte = Math.round(((baseNm - 100) / 900) * 255);
    const gByte = Math.round(((ir.ior - 1.2) / 0.8) * 255);
    const contour = ir.contour ?? 0;
    const settle = ir.settle ?? 0;
    const hasContour = contour > 0;
    const hasSettle = settle > 0;
    if (hasSettle) this.settleInfo = { duration: settle, contour };
    const ox = this.offset.x;
    const oy = this.offset.y;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const wx = rect.x + xx;
        const wy = rect.y + yy;
        const m = this.maskAt(wx, wy);
        const cov = Number(coverage[p]);
        const c = Math.min(1, cov * strength * m);
        if (c <= 0) continue;
        const lx = wx - ox;
        const ly = wy - oy;
        const tx = Math.floor(lx / TILE);
        const ty = Math.floor(ly / TILE);
        const t = this.tile(tx, ty);
        const localIdx = (ly & 255) * TILE + (lx & 255);
        const i = localIdx * 4;
        const rByte = hasContour ? Math.round(((oilContourNm(wx, wy, baseNm, contour, cov) - 100) / 900) * 255) : flatRByte;
        const prevA = t[i + 3] / 255;
        const nextA = prevA + c * (1 - prevA);
        const w = nextA > 0 ? c / nextA : 1;
        t[i] = Math.round(t[i] + (rByte - t[i]) * w);
        t[i + 1] = Math.round(t[i + 1] + (gByte - t[i + 1]) * w);
        t[i + 3] = Math.round(nextA * 255);
        if (hasSettle) {
          const mt = this.settleMaskTile(tx, ty);
          const mc = Math.round(c * 255);
          if (mc > mt[localIdx]) mt[localIdx] = mc;
        }
      }
    }
  }

  /**
   * Lays glitter over `rect` with per-pixel `coverage` (0..1) scaled by `strength` (0..1): a pixel's
   * flake density rises toward `glitter.amount` and takes this brush's flake size and kind once this
   * stroke's flakes outnumber what was there.
   */
  depositGlitter(rect: RasterRect, coverage: ArrayLike<number>, strength: number, glitter: GlitterSettings): void {
    if (strength <= 0 || glitter.amount <= 0) return;
    const kind = (glitterSizeIndex(glitter.size) << 5) | (glitter.holographic ? 128 : 0);
    const ox = this.offset.x;
    const oy = this.offset.y;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const wx = rect.x + xx;
        const wy = rect.y + yy;
        const c = Math.min(1, coverage[p] * strength * this.maskAt(wx, wy));
        if (c <= 0) continue;
        const lx = wx - ox;
        const ly = wy - oy;
        const t = this.tile(Math.floor(lx / TILE), Math.floor(ly / TILE));
        const i = ((ly & 255) * TILE + (lx & 255)) * 4 + 2;
        const prev = t[i] & 31;
        const next = Math.round(glitter.amount * Math.min(1, c * 1.5) * 31);
        if (next > prev) t[i] = kind | next;
      }
    }
  }

  /** Lays what `brush` puts in this channel (iridescence, glitter, flock) over `rect`; `direction` is the dab's direction of travel (radians CCW, y up), for flock. */
  depositFor(brush: { iridescence?: IridescenceSettings; glitter?: GlitterSettings; flock?: FlockSettings }, rect: RasterRect, coverage: ArrayLike<number>, strength: number, pressure = 0.5, direction = 0): void {
    if (brush.iridescence) this.deposit(rect, coverage, strength, brush.iridescence, pressure);
    if (brush.glitter) this.depositGlitter(rect, coverage, strength, brush.glitter);
    if (brush.flock) this.depositFlock(rect, coverage, strength, brush.flock, direction);
  }

  /** Stamps a soft disc of thin-film iridescence at `(cx, cy)` (document pixels) with `radius` and `alpha` (0..1). */
  stampDisc(cx: number, cy: number, radius: number, alpha: number, ir: IridescenceSettings, pressure = 0.5): void {
    if (alpha <= 0 || radius <= 0) return;
    const r = Math.max(0.5, radius);
    const x0 = Math.floor(cx - r - 1);
    const y0 = Math.floor(cy - r - 1);
    const x1 = Math.ceil(cx + r + 1);
    const y1 = Math.ceil(cy + r + 1);
    const w = x1 - x0;
    const h = y1 - y0;
    if (w <= 0 || h <= 0) return;
    const cov = new Float32Array(w * h);
    for (let yy = 0, p = 0; yy < h; yy++) {
      for (let xx = 0; xx < w; xx++, p++) {
        const d = Math.hypot(x0 + xx + 0.5 - cx, y0 + yy + 0.5 - cy);
        if (d < r + 0.5) cov[p] = d <= r - 0.5 ? 1 : Math.max(0, r + 0.5 - d);
      }
    }
    this.deposit({ x: x0, y: y0, width: w, height: h }, cov, Math.min(1, alpha), ir, pressure);
  }

  /** Erases thin-film coverage over `rect` by `coverage[p] * strength`. */
  erase(rect: RasterRect, coverage: ArrayLike<number>, strength: number): void {
    if (strength <= 0) return;
    const ox = this.offset.x;
    const oy = this.offset.y;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const wx = rect.x + xx;
        const wy = rect.y + yy;
        const m = this.maskAt(wx, wy);
        const c = Math.min(1, coverage[p] * strength * m);
        if (c <= 0) continue;
        const lx = wx - ox;
        const ly = wy - oy;
        const tx = Math.floor(lx / TILE);
        const ty = Math.floor(ly / TILE);
        const key = tileKeyIn(tx, ty);
        const i = ((ly & 255) * TILE + (lx & 255)) * 4;
        const ft = this.flockBase ? this.flockTile(tx, ty, false) : null;
        if (ft) eraseFlockPixel(ft, i, c);
        if (!this.tiles.has(key) && !this.base.tiles.has(key)) continue;
        const t = this.tile(tx, ty);
        const a = Math.round(t[i + 3] * (1 - c));
        if (a <= 0) {
          t[i] = 0;
          t[i + 1] = 0;
          t[i + 3] = 0;
        } else {
          t[i + 3] = a;
        }
        const g = t[i + 2];
        if (g) {
          const dens = Math.round((g & 31) * (1 - c));
          t[i + 2] = dens > 0 ? (g & ~31) | dens : 0;
        }
      }
    }
  }

  surface(): TiledSurface {
    const out = new Map(this.base.tiles);
    for (const [k, d] of this.tiles) {
      const t = finishTile(new Uint8ClampedArray(d), 4, 0);
      if (t) out.set(k, t);
      else out.delete(k);
    }
    return new TiledSurface(4, out, 0);
  }

  /** Settling mask and timing when this stroke laid iridescence with `settle > 0`, or null. */
  settleData(): FilmSettleData | null {
    if (!this.settleInfo || !this.settleMaskTiles.size) return null;
    const out = new Map<TileKey, Tile>();
    for (const [k, d] of this.settleMaskTiles) {
      const t = finishTile(new Uint8ClampedArray(d), 1, 0);
      if (t) out.set(k, t);
    }
    if (!out.size) return null;
    return { mask: new TiledSurface(1, out, 0), duration: this.settleInfo.duration, contour: this.settleInfo.contour };
  }
}

export interface ThickStrokeInit {
  brush: PaintBrush;
  /** Where the colour goes (the session's live tiles). */
  target: PaintTileTarget;
  /** The layer's channels before the stroke. */
  channels: ThickChannels;
  /** Paint colour, sRGB 0..1. */
  color: RgbTriple;
  load: MixerLoad;
  seed: number;
  copies: readonly StrokeCopy[];
  /** Gradient paint (resolved): the colour varies along the impasto. */
  paint?: PaintGradientSource | null;
  /** Effect paint: each pixel's colour is the effect's there (its alpha scales the coverage); the relief is unchanged. */
  effect?: EffectPaintPixels | null;
  /** Cycle phase offset (turns) for post-stroke gradient colour cycling animation. */
  paintPhase?: number;
}

interface CopyState {
  walker: PenDabWalker;
  exchange: PaintExchange;
  smudge: SmudgeTip | null;
  /** Height patch carried by the knife. */
  carried: Float32Array | null;
  amount: number;
  lastMarshmallowDist: number;
}

/** One impasto stroke: colour through the exchange, height and material into live channel tiles. */
export class ThickStrokeDriver {
  dabCount = 0;
  private readonly smoother: PenSmoother;
  private readonly states: (CopyState | null)[];
  private readonly medium: TileMedium;
  private readonly height = new Map<TileKey, Uint8ClampedArray>();
  private readonly material = new Map<TileKey, Uint8ClampedArray>();
  private readonly reflection = new Map<TileKey, Uint8ClampedArray>();
  private readonly refraction = new Map<TileKey, Uint8ClampedArray>();
  private readonly sculpt = new Map<TileKey, Uint8ClampedArray>();
  private readonly puffStyle = new Map<TileKey, Uint8ClampedArray>();
  private readonly film: FilmBuffer | null;
  private readonly puff: PuffBuffer | null;
  private readonly instantPuff: boolean;
  private readonly marshmallowInstant: boolean;
  private readonly wax: PuffBuffer | null;
  private readonly waxBytes: [number, number, number] | null;
  private readonly paint: RgbTriple = [0, 0, 0];
  private readonly centre: RgbTriple = [0, 0, 0];
  private tip = new Float32Array(0);
  private lastRaw: PenPoint | null = null;
  private lastFed: PenPoint | null = null;
  private version = 0;

  constructor(readonly init: ThickStrokeInit) {
    const b = init.brush;
    this.smoother = new PenSmoother(b.tip.smoothing, b.pressureSmoothing);
    const copies = init.copies.length ? init.copies : [IDENTITY_COPY];
    this.copies = copies;
    const rates = exchangeRates(b.behavior.pickup, b.behavior.mix, 1, b.behavior.mixing);
    this.gate = new CopyGate(copies);
    this.makeState = (i) => ({
      walker: new PenDabWalker(b, (init.seed + i * 7919) | 0, copies[i].linear),
      exchange: new PaintExchange(rates, init.load),
      smudge: b.impasto.tool === 'knife' ? new SmudgeTip({ strength: 0.85, length: 0.6 + 0.38 * b.impasto.drag, mixing: b.behavior.mixing }, b.tip.size * 1.2) : null,
      carried: null,
      amount: 1,
      lastMarshmallowDist: -1e9,
    });
    // A closed portal exit (#1011) builds its state, smudge patch included, when it opens.
    this.states = copies.map((c, i) => ((c.from ?? 0) === 0 ? this.makeState(i) : null));
    this.medium = new TileMedium(init.target, {});
    this.film = b.iridescence || b.glitter || b.flock ? new FilmBuffer(init.channels.film, init.target.offset, null, init.channels.flock ?? null) : null;
    this.marshmallowInstant = Boolean(b.puff?.style === 'marshmallow' && b.puff.instant);
    this.instantPuff = Boolean(b.puff?.instant && !this.marshmallowInstant);
    this.puff = b.puff && !this.marshmallowInstant ? new PuffBuffer(this.instantPuff ? emptyPuff() : (init.channels.puff ?? emptyPuff()), init.target.offset) : null;
    this.wax = b.encaustic ? new PuffBuffer(init.channels.wax ?? emptyWax(), init.target.offset) : null;
    this.waxBytes = b.encaustic ? waxBytes(b.encaustic) : null;
    const isTrowel = b.impasto.tool === 'trowel';
    // Trowel uses across-tip gradients directly to lay marbled multi-colour ribbons; other tools fall back to distance.
    this.sampler = init.paint ? new PaintGradientSampler(init.paint.map.by === 'across-tip' && !isTrowel ? { ...init.paint, map: { by: 'distance', length: 300, repeat: 'mirror' } } : init.paint, init.seed, init.paintPhase ?? 0) : null;
    this.tipTable = this.sampler?.acrossTip && isTrowel ? this.sampler.tipTable(64) : null;
  }

  private readonly copies: readonly StrokeCopy[];
  private readonly gate: CopyGate;
  private readonly makeState: (i: number) => CopyState;
  private readonly sampler: PaintGradientSampler | null;
  private readonly tipTable: PaintGradientSample[] | null;
  private readonly sample: PaintGradientSample = { rgb: [0, 0, 0], alpha: 1 };

  /** What copy 0 carries after the dabs so far. */
  get load(): MixerLoad {
    return this.state(0).exchange.load;
  }

  /** Copy `i`'s state, built on first use. */
  private state(i: number): CopyState {
    return (this.states[i] ??= this.makeState(i));
  }

  /** Opens copy `index` (a portal exit, #1011) at raw sample `from`. */
  openCopy(index: number, from: number): void {
    this.gate.open(index, from);
  }

  /** Auto-puff (`puff.instant: true`) charge accumulated during this stroke, or null. */
  instantPuffChannel(): TiledSurface | null {
    return this.instantPuff && this.puff ? this.puff.surface() : null;
  }

  /** Settling thin-film animation metadata for `iridescence.settle > 0`, or null. */
  filmSettleData(): FilmSettleData | null {
    return this.film?.settleData() ?? null;
  }

  /** The channels with the stroke so far (new objects whenever they changed). */
  channels(): ThickChannels {
    const h = new Map(this.init.channels.height.tiles);
    const m = new Map(this.init.channels.material.tiles);
    for (const [k, d] of this.height) {
      const t = finishTile(d, 1, 0);
      if (t) h.set(k, t);
      else h.delete(k);
    }
    for (const [k, d] of this.material) {
      const t = finishTile(new Uint8ClampedArray(d), 4, 0);
      if (t) m.set(k, t);
      else m.delete(k);
    }
    const rTiles = new Map(this.init.channels.reflection?.tiles ?? []);
    for (const [k, d] of this.reflection) {
      const t = finishTile(new Uint8ClampedArray(d), 1, 0);
      if (t) rTiles.set(k, t);
      else rTiles.delete(k);
    }
    const refrTiles = new Map(this.init.channels.refraction?.tiles ?? []);
    for (const [k, d] of this.refraction) {
      const t = finishTile(new Uint8ClampedArray(d), 1, 0);
      if (t) refrTiles.set(k, t);
      else refrTiles.delete(k);
    }
    const sTiles = new Map(this.init.channels.sculpt?.tiles ?? []);
    for (const [k, d] of this.sculpt) {
      const t = finishTile(new Uint8ClampedArray(d), 1, 0);
      if (t) sTiles.set(k, t);
      else sTiles.delete(k);
    }
    const psTiles = new Map(this.init.channels.puffStyle?.tiles ?? []);
    for (const [k, d] of this.puffStyle) {
      const t = finishTile(new Uint8ClampedArray(d), 1, 0);
      if (t) psTiles.set(k, t);
      else psTiles.delete(k);
    }
    void this.version;
    return {
      height: new TiledSurface(1, h, 0),
      material: new TiledSurface(4, m, 0),
      film: this.film ? this.film.surface() : this.init.channels.film,
      ...(!this.instantPuff && this.puff ? { puff: this.puff.surface() } : this.init.channels.puff ? { puff: this.init.channels.puff } : {}),
      ...(psTiles.size ? { puffStyle: new TiledSurface(1, psTiles, 0) } : {}),
      ...(this.wax ? { wax: this.wax.surface() } : this.init.channels.wax ? { wax: this.init.channels.wax } : {}),
      ...((this.film?.flockSurface() ?? this.init.channels.flock) ? { flock: (this.film?.flockSurface() ?? this.init.channels.flock)! } : {}),
      ...(rTiles.size ? { reflection: new TiledSurface(1, rTiles, 0) } : {}),
      ...(refrTiles.size ? { refraction: new TiledSurface(1, refrTiles, 0) } : {}),
      ...(sTiles.size ? { sculpt: new TiledSurface(1, sTiles, 0) } : {}),
    };
  }

  private heightTile(tx: number, ty: number, write: boolean): Uint8ClampedArray | null {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return write ? outsideTile(1) : null;
    let t = this.height.get(key);
    if (t) {
      // Live tiles are replaced on write so caches keyed by identity see the change.
      return t;
    }
    const base = this.init.channels.height.tiles.get(key);
    if (!write) return base ? expand(base, 1) : null;
    t = base ? new Uint8ClampedArray(expand(base, 1)) : new Uint8ClampedArray(TILE * TILE);
    this.height.set(key, t);
    return t;
  }

  private materialTile(tx: number, ty: number): Uint8ClampedArray {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return outsideTile(4);
    let t = this.material.get(key);
    if (!t) {
      const base = this.init.channels.material.tiles.get(key);
      t = base ? new Uint8ClampedArray(expand(base, 4)) : new Uint8ClampedArray(TILE * TILE * 4);
      this.material.set(key, t);
    }
    return t;
  }

  private reflectionTile(tx: number, ty: number): Uint8ClampedArray {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return outsideTile(1);
    let t = this.reflection.get(key);
    if (!t) {
      const base = this.init.channels.reflection?.tiles.get(key);
      t = base ? new Uint8ClampedArray(expand(base, 1)) : new Uint8ClampedArray(TILE * TILE);
      this.reflection.set(key, t);
    }
    return t;
  }

  private refractionTile(tx: number, ty: number): Uint8ClampedArray {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return outsideTile(1);
    let t = this.refraction.get(key);
    if (!t) {
      const base = this.init.channels.refraction?.tiles.get(key);
      t = base ? new Uint8ClampedArray(expand(base, 1)) : new Uint8ClampedArray(TILE * TILE);
      this.refraction.set(key, t);
    }
    return t;
  }

  private sculptTile(tx: number, ty: number): Uint8ClampedArray {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return outsideTile(1);
    let t = this.sculpt.get(key);
    if (!t) {
      const base = this.init.channels.sculpt?.tiles.get(key);
      t = base ? new Uint8ClampedArray(expand(base, 1)) : new Uint8ClampedArray(TILE * TILE);
      this.sculpt.set(key, t);
    }
    return t;
  }

  private puffStyleTile(tx: number, ty: number): Uint8ClampedArray {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return outsideTile(1);
    let t = this.puffStyle.get(key);
    if (!t) {
      const base = this.init.channels.puffStyle?.tiles.get(key);
      t = base ? new Uint8ClampedArray(expand(base, 1)) : new Uint8ClampedArray(TILE * TILE);
      this.puffStyle.set(key, t);
    }
    return t;
  }

  private getH(x: number, y: number): number {
    const t = this.heightTile(Math.floor(x / TILE), Math.floor(y / TILE), false);
    return t ? t[(y & 255) * TILE + (x & 255)] : 0;
  }

  private setH(x: number, y: number, v: number): void {
    const t = this.heightTile(Math.floor(x / TILE), Math.floor(y / TILE), true)!;
    t[(y & 255) * TILE + (x & 255)] = v;
  }

  push(points: readonly PenPoint[]): RasterRect[] {
    const rects: RasterRect[] = [];
    for (const raw of points) {
      this.lastRaw = raw;
      const p = this.smoother.push(raw);
      this.lastFed = p;
      const k = this.gate.samples++;
      this.copies.forEach((c, i) => {
        if (!this.gate.paints(i, k)) return;
        const dabs: PenDab[] = [];
        this.state(i).walker.push(c.map(p), dabs);
        this.applyDabs(i, dabs, rects);
      });
    }
    return rects;
  }

  finish(): RasterRect[] {
    const rects: RasterRect[] = [];
    const raw = this.lastRaw;
    const fed = this.lastFed;
    this.copies.forEach((c, i) => {
      if (!this.gate.started(i)) return;
      const dabs: PenDab[] = [];
      if (raw && fed && (raw.x !== fed.x || raw.y !== fed.y)) this.state(i).walker.push(c.map({ ...raw, pressure: fed.pressure }), dabs);
      this.state(i).walker.finish(dabs);
      this.applyDabs(i, dabs, rects);
    });
    return rects;
  }

  private applyDabs(copy: number, dabs: PenDab[], rects: RasterRect[]): void {
    for (const d of dabs) {
      const rect = dabRect(d, this.init.brush.tip.hardness);
      if (rect.width <= 0 || rect.height <= 0) continue;
      const dirty = this.dab(copy, d, rect);
      if (dirty) rects.push(dirty);
      this.dabCount++;
    }
    if (dabs.length) this.version++;
  }

  private dab(copy: number, d: PenDab, rect: RasterRect): RasterRect | null {
    const b = this.init.brush;
    const im = b.impasto;
    const st = this.state(copy);
    const nxs = Math.sin(d.direction);
    const nys = Math.cos(d.direction);
    const r = Math.max(0.5, d.radius);
    if (this.marshmallowInstant) {
      const stepDist = Math.max(2, r * (0.48 - 0.16 * (b.puff?.foam ?? 0.5)));
      if (d.travel - st.lastMarshmallowDist < stepDist) return null;
      st.lastMarshmallowDist = d.travel;
    }
    const n = rect.width * rect.height;
    if (this.tip.length < n) this.tip = new Float32Array(n);
    const tip = this.tip.subarray(0, n);
    rasterizeDab({ ...d, alpha: 1 }, b.tip.hardness, rect, tip);
    const sel = this.init.target.selection;
    if (sel) {
      for (let yy = 0, p = 0; yy < rect.height; yy++)
        for (let xx = 0; xx < rect.width; xx++, p++) {
          const mx = rect.x + xx;
          const my = rect.y + yy;
          if (tip[p] > 0) tip[p] *= mx >= 0 && my >= 0 && mx < sel.width && my < sel.height ? sel.data[my * sel.width + mx] / 255 : 0;
        }
    }
    const off = this.init.target.offset;
    const k = Math.min(1, d.alpha * d.opacity * b.tip.opacity) * st.amount;

    if (im.tool === 'knife') {
      // Scrape: the relief flattens towards its low points and is dragged along; the paint smears.
      st.smudge!.dab(this.medium, { x: d.x, y: d.y, radius: d.radius, opacity: k }, rect, tip);
      this.knifeHeight(st, d, rect, tip, k, im.drag);
      this.paintMaterial(rect, tip, k * 0.6, im.gloss, im.metallic, im.rim, im.clarity);
      this.paintReflection(rect, tip, k * 0.6, im.reflection);
      this.paintRefraction(rect, tip, k * 0.6, im.refraction);
      this.paintSculpt(rect, tip, k * 0.6, im.sculpt);
      this.film?.depositFor(b, rect, tip, k * 0.6, d.pressure, d.direction);
      if (this.puff && b.puff) {
        this.puff.deposit(rect, tip, k * 0.6, b.puff, d);
        this.paintPuffStyle(rect, tip, k * 0.6, b.puff.style === 'marshmallow');
      }
      if (this.wax) this.wax.depositBytes(rect, tip, k * 0.6, this.waxBytes!, d);
      return rect;
    }
    const thick = im.thickness * (1 - 0.8 * im.thinner);
    // The paint runs out along the stroke (a knife carries none, so it never runs out).
    st.amount *= 1 - 0.06 * (1 - im.load);
    // Colour: the exchange mixes the brush paint with the wet paint it picks up (like oil).
    const ex = st.exchange;
    let flow = 1;
    const effect = this.init.effect;
    if (effect) {
      sampleEffectAt(effect, d.x, d.y, this.centre, d);
      ex.setReservoirColor(this.centre[0], this.centre[1], this.centre[2]);
    } else if (this.tipTable) {
      const mid = this.tipTable[Math.floor(this.tipTable.length * 0.5)];
      ex.setReservoirColor(mid.rgb[0], mid.rgb[1], mid.rgb[2]);
    } else if (this.sampler) {
      const g = this.sampler.dab(d, this.sample);
      ex.setReservoirColor(g.rgb[0], g.rgb[1], g.rgb[2]);
      flow = g.alpha;
    }
    ex.pickUp(this.medium.sample(rect, tip));
    const total = ex.paint(this.paint);
    ex.drain();
    if (this.marshmallowInstant) {
      return this.applyMarshmallowDab(d, k, flow, nxs, nys, r);
    }
    // Clear refractive paint (crystal, glass) carries little or no pigment of its own.
    const refrPigment = im.refraction >= 0.85 ? 0 : (1 - im.refraction) * (1 - im.refraction);
    const dep = Math.min(1, total) * k * (1 - 0.5 * im.thinner) * flow * refrPigment;
    const seed = this.init.seed;
    if (dep > 0) {
      const cov = new Float32Array(n);
      const boost = im.tool === 'roller' || im.tool === 'gloop' || im.tool === 'tube' || im.tool === 'trowel' || im.tool === 'prism' ? 1.6 : 1.1;
      for (let p = 0; p < n; p++) cov[p] = tip[p] > 0 ? Math.min(1, tip[p] * boost) : 0;
      let field: Float32Array | null = null;
      if (effect) {
        field = new Float32Array(n * 3);
        effectDabField(effect, rect, cov, this.centre, this.paint, field, 0, d);
      } else if (this.tipTable) {
        field = new Float32Array(n * 3);
        const last = this.tipTable.length - 1;
        const pickBlend = b.behavior.mix * 0.35;
        for (let yy = 0, p = 0; yy < rect.height; yy++) {
          for (let xx = 0; xx < rect.width; xx++, p++) {
            if (cov[p] <= 0) continue;
            const dx = rect.x + xx;
            const dy = rect.y + yy;
            const lx = dx - off.x;
            const ly = dy - off.y;
            const uRaw = ((dx + 0.5 - d.x) * nxs + (dy + 0.5 - d.y) * nys) / r;
            const uWarp = uRaw + (smoothNoise2(lx / 42, ly / 42, seed + 7) - 0.5) * 0.06;
            const pos = Math.max(0, Math.min(1, (uWarp + 1) * 0.5)) * last;
            const k0 = Math.floor(pos);
            const k1 = Math.min(last, k0 + 1);
            const bf = pos - k0;
            const s0 = this.tipTable[k0];
            const s1 = this.tipTable[k1];
            const sr = s0.rgb[0] + (s1.rgb[0] - s0.rgb[0]) * bf;
            const sg = s0.rgb[1] + (s1.rgb[1] - s0.rgb[1]) * bf;
            const sb = s0.rgb[2] + (s1.rgb[2] - s0.rgb[2]) * bf;
            const sa = s0.alpha + (s1.alpha - s0.alpha) * bf;
            cov[p] *= sa;
            field[p * 3] = sr + (this.paint[0] - sr) * pickBlend;
            field[p * 3 + 1] = sg + (this.paint[1] - sg) * pickBlend;
            field[p * 3 + 2] = sb + (this.paint[2] - sb) * pickBlend;
          }
        }
      }
      this.medium.deposit(rect, cov, dep, this.paint, ex.paintPigment, field);
    }
    // Height.
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const c = tip[p];
        if (c <= 0) continue;
        const dx = rect.x + xx;
        const dy = rect.y + yy;
        const lx = dx - off.x;
        const ly = dy - off.y;
        const u = ((dx + 0.5 - d.x) * nxs + (dy + 0.5 - d.y) * nys) / r;
        const h0 = this.getH(lx, ly);
        let h = h0;
        const full = 255 * thick * k;
        switch (im.tool) {
          case 'brush': {
            // Bristle ridges along the stroke: stripes across the tip, with a little noise.
            const ridge = 0.6 + 0.4 * Math.sin(u * 9 + hash2(Math.round(u * 6), 3, seed) * 6.28) + 0.15 * (hash2(lx, ly, seed) - 0.5);
            const target = full * c * ridge;
            // Wet paint pushed by the bristles: towards the ridge profile, building where it overlaps.
            h = Math.max(h0 * (1 - 0.25 * c * im.drag), Math.min(255, h0 * 0.35 + target));
            break;
          }
          case 'tube': {
            const dome = Math.sqrt(Math.max(0, c));
            h = Math.max(h0, Math.min(255, full * dome * 1.1));
            break;
          }
          case 'gloop': {
            const dome = Math.sqrt(Math.max(0, 1 - Math.min(1, Math.abs(u)) ** 2));
            h = Math.max(h0, Math.min(255, full * dome * (c > 0.2 ? 1 : c * 5)));
            break;
          }
          case 'prism': {
            const absU = Math.min(1, Math.abs(u));
            const facet = absU < 0.14 ? 1 : Math.max(0, (1 - absU) / 0.86);
            const rip = 1 + 0.06 * Math.sin((lx * nys - ly * nxs) * 0.22 + seed);
            const edge = c > 0.2 ? 1 : c * 5;
            h = Math.max(h0, Math.min(255, full * facet * rip * edge));
            break;
          }
          case 'roller': {
            const stipple = 0.75 + 0.5 * hash2(lx >> 1, ly >> 1, seed);
            h = h0 + (Math.min(255, full * 0.6 * stipple) - h0) * Math.min(1, c * 1.5);
            break;
          }
          case 'trowel': {
            const absU = Math.min(1, Math.abs(u));
            const pillow = Math.sqrt(Math.max(0, 1 - 0.68 * absU * absU));
            const fold = (smoothNoise2(lx / 28, ly / 28, seed + 55) - 0.5) * 0.2 + (smoothNoise2(lx / 11, ly / 11, seed + 91) - 0.5) * 0.06;
            const sideActive = smoothstep(-0.15, 0.45, u);
            const lipWave = 0.55 + 0.9 * Math.max(0, smoothNoise2(lx / 22, ly / 22, seed + 67) - 0.25);
            const bermBell = Math.exp(-(((absU - 0.82) / 0.16) ** 2)) * lipWave;
            const edge = smoothstep(0, 0.45, c);
            const target = full * (0.5 * (0.64 + 0.36 * pillow) + fold + 0.24 * (0.14 + 0.86 * sideActive) * bermBell);
            const scrapeRate = 0.45 * im.drag;
            const displaced = Math.max(target, h0 * (1 - scrapeRate) + target * scrapeRate);
            h = h0 + (Math.min(255, displaced) - h0) * edge * 0.92;
            break;
          }
        }
        this.setH(lx, ly, Math.round(Math.max(0, Math.min(255, h))));
      }
    }
    this.paintMaterial(rect, tip, k, im.gloss * (1 - 0.3 * im.thinner), im.metallic, im.rim, im.clarity);
    this.paintReflection(rect, tip, k, im.reflection);
    this.paintRefraction(rect, tip, k, im.refraction);
    this.paintSculpt(rect, tip, k, im.sculpt);
    this.film?.depositFor(b, rect, tip, k, d.pressure, d.direction);
    if (this.puff && b.puff) {
      this.puff.deposit(rect, tip, k, b.puff, d);
      this.paintPuffStyle(rect, tip, k, b.puff.style === 'marshmallow');
    }
    if (this.wax) this.wax.depositBytes(rect, tip, k, this.waxBytes!, d);
    return rect;
  }

  private applyMarshmallowDab(
    d: PenDab,
    k: number,
    flow: number,
    nxs: number,
    nys: number,
    r: number,
  ): RasterRect {
    const b = this.init.brush;
    const im = b.impasto;
    const ps = b.puff!;
    const off = this.init.target.offset;
    const seed = this.init.seed;
    const sel = this.init.target.selection;
    const expansion = ps.expansion;
    const foam = ps.foam;

    const spheres: Array<{ x: number; y: number; r: number; h: number }> = [];
    const jA = (hash2(d.index, 1, seed) - 0.5) * 0.22 * r;
    const jB = (hash2(d.index, 2, seed) - 0.5) * 0.34 * r * foam;
    const s0r = r * (0.85 + 0.55 * expansion) * (0.88 + 0.24 * hash2(d.index, 3, seed));
    const s0h = Math.min(255, Math.max(16, (170 + 85 * expansion) * Math.min(1, 0.35 + 0.65 * d.pressure) * k));
    spheres.push({ x: d.x + nys * jA + nxs * jB, y: d.y - nxs * jA + nys * jB, r: s0r, h: s0h });

    let side1 = 1;
    if (foam >= 0.25) {
      side1 = hash2(d.index, 4, seed) > 0.5 ? 1 : -1;
      const off1 = r * (0.45 + 0.45 * hash2(d.index, 5, seed)) * side1;
      const s1r = r * (0.6 + 0.5 * expansion) * (0.7 + 0.35 * hash2(d.index, 6, seed));
      const s1h = s0h * (0.72 + 0.22 * hash2(d.index, 7, seed));
      spheres.push({ x: d.x + nxs * off1, y: d.y + nys * off1, r: s1r, h: s1h });
    }
    if (foam >= 0.65) {
      const side2 = -side1;
      const off2 = r * (0.4 + 0.45 * hash2(d.index, 8, seed)) * side2;
      const s2r = r * (0.55 + 0.48 * expansion) * (0.65 + 0.35 * hash2(d.index, 9, seed));
      const s2h = s0h * (0.68 + 0.24 * hash2(d.index, 10, seed));
      spheres.push({ x: d.x + nxs * off2, y: d.y + nys * off2, r: s2r, h: s2h });
    }

    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const s of spheres) {
      minX = Math.min(minX, Math.floor(s.x - s.r));
      minY = Math.min(minY, Math.floor(s.y - s.r));
      maxX = Math.max(maxX, Math.ceil(s.x + s.r));
      maxY = Math.max(maxY, Math.ceil(s.y + s.r));
    }
    const sphereRect: RasterRect = {
      x: minX,
      y: minY,
      width: Math.max(1, maxX - minX),
      height: Math.max(1, maxY - minY),
    };
    const count = sphereRect.width * sphereRect.height;
    const cov = new Float32Array(count);
    const field = new Float32Array(count * 3);
    const kIntra = 12 + 18 * foam;
    const pr = this.paint[0];
    const pg = this.paint[1];
    const pb = this.paint[2];
    const maxC = Math.max(0.05, pr, pg, pb);

    for (let yy = 0, p = 0; yy < sphereRect.height; yy++) {
      const dy = sphereRect.y + yy;
      for (let xx = 0; xx < sphereRect.width; xx++, p++) {
        const dx = sphereRect.x + xx;
        const selMask = sel ? (dx >= 0 && dy >= 0 && dx < sel.width && dy < sel.height ? sel.data[dy * sel.width + dx] / 255 : 0) : 1;
        if (selMask <= 0) continue;
        let ch = 0;
        let top1 = 0;
        let top2 = 0;
        for (const s of spheres) {
          const sx = (dx + 0.5 - s.x) / Math.max(0.5, s.r);
          const sy = (dy + 0.5 - s.y) / Math.max(0.5, s.r);
          const u2 = sx * sx + sy * sy;
          if (u2 >= 1) continue;
          const lobe = s.h * Math.sqrt(1 - u2);
          ch = ch === 0 ? lobe : puffSmax(ch, lobe, Math.min(kIntra, Math.min(ch, lobe) * 1.5));
          if (lobe > top1) {
            top2 = top1;
            top1 = lobe;
          } else if (lobe > top2) {
            top2 = lobe;
          }
        }
        if (ch <= 0.15) continue;
        const lx = dx - off.x;
        const ly = dy - off.y;
        const h0 = this.getH(lx, ly);
        const lobeSeam = top2 > 2 ? smoothstep(5.0, 0.2, top1 - top2) * 0.42 : 0;
        const stackSeam = h0 > 4 && ch > h0 * 0.7 ? smoothstep(14, 0.5, Math.abs(ch - h0)) * 0.48 : 0;
        const edgeCov = smoothstep(0.5, 16, ch) * selMask;
        const kStack = Math.min(6, Math.min(h0, ch) * 0.8);
        const merged = h0 === 0 ? ch : puffSmax(h0, ch, kStack);
        this.setH(lx, ly, Math.round(Math.max(0, Math.min(255, h0 + (merged - h0) * selMask))));

        const mt = this.materialTile(Math.floor(lx / TILE), Math.floor(ly / TILE));
        const mi = ((ly & 255) * TILE + (lx & 255)) * 4;
        const prevG = mt[mi + 3] === 0 ? 77 : mt[mi];
        mt[mi] = Math.round(prevG + (PUFF_MARSHMALLOW_GLOSS - prevG) * edgeCov);
        mt[mi + 1] = Math.round(mt[mi + 1] * (1 - edgeCov));
        mt[mi + 2] = 0;
        mt[mi + 3] = Math.max(mt[mi + 3], Math.round(255 * edgeCov));

        if (im.sculpt > 0) {
          const stTile = this.sculptTile(Math.floor(lx / TILE), Math.floor(ly / TILE));
          const si = (ly & 255) * TILE + (lx & 255);
          stTile[si] = Math.round(stTile[si] + (im.sculpt * 255 - stTile[si]) * edgeCov);
        }

        const seam = Math.max(lobeSeam, stackSeam);
        const sssAmount = Math.max(0, Math.min(0.85, seam * 1.15 + (1 - Math.min(1, ch / 120)) * 0.28));
        for (let c = 0; c < 3; c++) {
          const baseC = this.paint[c];
          const crown = baseC + (1 - baseC) * 0.24;
          const sss = baseC * (0.62 + 0.28 * (baseC / maxC));
          field[p * 3 + c] = Math.max(0, Math.min(1, crown * (1 - sssAmount) + sss * sssAmount));
        }
        cov[p] = edgeCov * Math.min(1, k) * flow;
      }
    }
    this.medium.deposit(sphereRect, cov, 1, this.paint, null, field);
    return sphereRect;
  }

  /**
   * Marks the puff style under the tip: marshmallow sets the mask, porous clears it, so the
   * last puff paint laid on a pixel decides how it bakes.
   */
  private paintPuffStyle(rect: RasterRect, tip: Float32Array, k: number, marshmallow: boolean): void {
    if (!marshmallow && !this.puffStyle.size && !(this.init.channels.puffStyle?.tiles.size ?? 0)) return;
    const off = this.init.target.offset;
    const value = marshmallow ? 255 : 0;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        if (tip[p] * k <= 0) continue;
        const lx = rect.x + xx - off.x;
        const ly = rect.y + yy - off.y;
        const t = this.puffStyleTile(Math.floor(lx / TILE), Math.floor(ly / TILE));
        t[(ly & 255) * TILE + (lx & 255)] = value;
      }
    }
  }

  /** The knife: flattens the relief under it and carries some of it along (a patch, like a smudge). */
  private knifeHeight(st: CopyState, d: PenDab, rect: RasterRect, tip: Float32Array, k: number, drag: number): void {
    const off = this.init.target.offset;
    const w = rect.width;
    const n = w * rect.height;
    const cur = new Float32Array(n);
    for (let yy = 0, p = 0; yy < rect.height; yy++) for (let xx = 0; xx < w; xx++, p++) cur[p] = this.getH(rect.x + xx - off.x, rect.y + yy - off.y);
    const carried = st.carried && st.carried.length === n ? st.carried : null;
    const next = new Float32Array(n);
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < w; xx++, p++) {
        const c = tip[p] * k;
        if (c <= 0) {
          next[p] = cur[p];
          continue;
        }
        // Scrape flat: the blade levels to a thin film; what it carries is laid down at the trailing edge.
        const flat = cur[p] * (1 - 0.85 * c);
        const laid = carried ? carried[p] * drag * c : 0;
        const v = Math.max(flat, Math.min(255, flat * 0.5 + laid));
        next[p] = v;
        this.setH(rect.x + xx - off.x, rect.y + yy - off.y, Math.round(v));
      }
    }
    // What the blade picked up: the paint it scraped off.
    const pick = new Float32Array(n);
    for (let p = 0; p < n; p++) pick[p] = Math.max(0, cur[p] - next[p]) + (carried ? carried[p] * (1 - drag) * 0.5 : 0);
    st.carried = pick;
  }

  /**
   * Material: R gloss, G metallic, B rim (light paint, 0..255), A opacity for light paint's clarity
   * (255 solid .. 1 clearest; 0 is no material, read as solid).
   */
  private paintMaterial(rect: RasterRect, tip: Float32Array, k: number, gloss: number, metal: number, rim = 0, clarity = 0): void {
    const opacity = 255 - clarity * 254;
    const off = this.init.target.offset;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const c = Math.min(1, tip[p] * k);
        if (c <= 0) continue;
        const lx = rect.x + xx - off.x;
        const ly = rect.y + yy - off.y;
        const t = this.materialTile(Math.floor(lx / TILE), Math.floor(ly / TILE));
        const i = ((ly & 255) * TILE + (lx & 255)) * 4;
        t[i] = Math.round(t[i] + (gloss * 255 - t[i]) * c);
        t[i + 1] = Math.round(t[i + 1] + (metal * 255 - t[i + 1]) * c);
        t[i + 2] = Math.round(t[i + 2] + (rim * 255 - t[i + 2]) * c);
        const a = t[i + 3] || 255;
        t[i + 3] = Math.max(1, Math.round(a + (opacity - a) * c));
      }
    }
  }

  private paintReflection(rect: RasterRect, tip: Float32Array, k: number, reflection: number): void {
    if (reflection <= 0 && !this.reflection.size && !(this.init.channels.reflection?.tiles.size ?? 0)) return;
    const off = this.init.target.offset;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const c = Math.min(1, tip[p] * k);
        if (c <= 0) continue;
        const lx = rect.x + xx - off.x;
        const ly = rect.y + yy - off.y;
        const t = this.reflectionTile(Math.floor(lx / TILE), Math.floor(ly / TILE));
        const i = (ly & 255) * TILE + (lx & 255);
        t[i] = Math.round(t[i] + (reflection * 255 - t[i]) * c);
      }
    }
  }

  private paintRefraction(rect: RasterRect, tip: Float32Array, k: number, refraction: number): void {
    if (refraction <= 0 && !this.refraction.size && !(this.init.channels.refraction?.tiles.size ?? 0)) return;
    const off = this.init.target.offset;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const c = Math.min(1, tip[p] * k);
        if (c <= 0) continue;
        const lx = rect.x + xx - off.x;
        const ly = rect.y + yy - off.y;
        const t = this.refractionTile(Math.floor(lx / TILE), Math.floor(ly / TILE));
        const i = (ly & 255) * TILE + (lx & 255);
        t[i] = Math.round(t[i] + (refraction * 255 - t[i]) * c);
      }
    }
  }

  private paintSculpt(rect: RasterRect, tip: Float32Array, k: number, sculpt: number): void {
    if (sculpt <= 0) return;
    const off = this.init.target.offset;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const c = Math.min(1, tip[p] * k * 1.4);
        if (c <= 0) continue;
        const lx = rect.x + xx - off.x;
        const ly = rect.y + yy - off.y;
        const t = this.sculptTile(Math.floor(lx / TILE), Math.floor(ly / TILE));
        const i = (ly & 255) * TILE + (lx & 255);
        t[i] = Math.round(t[i] + (sculpt * 255 - t[i]) * c);
      }
    }
  }
}

function unionRects(a: RasterRect | null, b: RasterRect | null): RasterRect | null {
  if (!a) return b ? { ...b } : null;
  if (!b) return { ...a };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, yOf(b));
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
const yOf = (r: RasterRect) => r.y;

/** Height statistics of a layer's relief (for tools). */
export function reliefInfo(ch: ThickChannels): { bounds: RasterRect | null; maxHeight: number; tiles: number } {
  let max = 0;
  for (const t of ch.height.tiles.values()) {
    if (t.uniform !== null) max = Math.max(max, t.uniform & 255);
    else for (let i = 0; i < t.data.length; i++) if (t.data[i] > max) max = t.data[i];
  }
  const bounds = unionRects(ch.height.bounds, ch.film.bounds);
  return { bounds, maxHeight: max, tiles: ch.height.tiles.size || ch.film.tiles.size };
}

/** A layer's thick-paint channels as saved: PNG data URLs over a rectangle (layer space). */
export interface SavedThickChannels {
  rect: RasterRect;
  /** Greyscale PNG of the height. */
  height: string;
  /** RGBA PNG of the material (R gloss, G metallic). */
  material: string;
  /** RGBA PNG of the thin-film iridescence (R thickness, G refractive index, A coverage), when any. */
  film?: string;
  /** RGBA PNG of the unpuffed puff paint (R charge, G expansion, B threshold, A foam), when any. */
  puff?: string;
  /** RGBA PNG of the encaustic wax (R amount, G melt point, B flow, A blend), when any. */
  wax?: string;
  /** RGBA PNG of the flocked velvet (R amount, G/B pile direction, A pile length and sheen), when any. */
  flock?: string;
  /** Greyscale PNG of the liquid-metal reflection strength (0..255), when any. */
  reflection?: string;
  /** Greyscale PNG of optical refraction strength (0..255), when any. */
  refraction?: string;
  /** Greyscale PNG of the sculptural heavy-body depth (0..255), when any. */
  sculpt?: string;
  /** Greyscale PNG of the unpuffed puff style mask (0..127 porous, 128..255 marshmallow), when any. */
  puffStyle?: string;
}

/** Channels → saved form (`null` when there is no relief, film, puff, wax, flock, reflection, sculpt or refraction). */
export function thickToJSON(ch: ThickChannels): SavedThickChannels | null {
  const b = unionRects(
    unionRects(
      unionRects(
        unionRects(
          unionRects(unionRects(unionRects(unionRects(ch.height.bounds, ch.film.bounds), ch.puff?.bounds ?? null), ch.wax?.bounds ?? null), ch.flock?.bounds ?? null),
          ch.reflection?.bounds ?? null,
        ),
        ch.sculpt?.bounds ?? null,
      ),
      ch.refraction?.bounds ?? null,
    ),
    ch.puffStyle?.bounds ?? null,
  );
  if (!b) return null;
  const out: SavedThickChannels = {
    rect: { ...b },
    height: pngDataUrl(b.width, b.height, readRegion(ch.height, b), 1),
    material: pngDataUrl(b.width, b.height, readRegion(ch.material, b), 4),
  };
  if (ch.film.bounds) out.film = pngDataUrl(b.width, b.height, readRegion(ch.film, b), 4);
  if (ch.puff?.bounds) out.puff = pngDataUrl(b.width, b.height, readRegion(ch.puff, b), 4);
  if (ch.wax?.bounds) out.wax = pngDataUrl(b.width, b.height, readRegion(ch.wax, b), 4);
  if (ch.flock?.bounds) out.flock = pngDataUrl(b.width, b.height, readRegion(ch.flock, b), 4);
  if (ch.reflection?.bounds) out.reflection = pngDataUrl(b.width, b.height, readRegion(ch.reflection, b), 1);
  if (ch.refraction?.bounds) out.refraction = pngDataUrl(b.width, b.height, readRegion(ch.refraction, b), 1);
  if (ch.sculpt?.bounds) out.sculpt = pngDataUrl(b.width, b.height, readRegion(ch.sculpt, b), 1);
  if (ch.puffStyle?.bounds) out.puffStyle = pngDataUrl(b.width, b.height, readRegion(ch.puffStyle, b), 1);
  return out;
}

/** Saved form → channels; throws a sentence when it cannot be read. */
export function thickFromJSON(raw: unknown): ThickChannels {
  const r = raw as Partial<SavedThickChannels>;
  if (!r || typeof r !== 'object' || !r.rect || typeof r.height !== 'string' || typeof r.material !== 'string') throw new Error('not saved thick-paint channels');
  const decode = (url: string, gray: boolean) => {
    const parsed = parseDataUrl(url);
    if (!parsed) throw new Error('a channel is not a PNG data URL');
    return decodePng(parsed.bytes, { keepGray: gray });
  };
  const h = decode(r.height, true);
  const m = decode(r.material, false);
  const hd = h.channels === 1 ? h.data : Uint8ClampedArray.from({ length: h.width * h.height }, (_, i) => h.data[i * 4]);
  const film =
    typeof r.film === 'string'
      ? (() => {
          const f = decode(r.film, false);
          return surfaceFromSavedPixels({ width: f.width, height: f.height, data: f.data }, 4, r.rect.x, r.rect.y);
        })()
      : new TiledSurface(4, new Map(), 0);
  const puff = typeof r.puff === 'string' ? (() => {
    const p = decode(r.puff, false);
    return surfaceFromSavedPixels({ width: p.width, height: p.height, data: p.data }, 4, r.rect.x, r.rect.y);
  })() : null;
  const wax = typeof r.wax === 'string' ? (() => {
    const p = decode(r.wax, false);
    return surfaceFromSavedPixels({ width: p.width, height: p.height, data: p.data }, 4, r.rect.x, r.rect.y);
  })() : null;
  const flock = typeof r.flock === 'string' ? (() => {
    const p = decode(r.flock, false);
    return surfaceFromSavedPixels({ width: p.width, height: p.height, data: p.data }, 4, r.rect.x, r.rect.y);
  })() : null;
  const reflection = typeof r.reflection === 'string' ? (() => {
    const p = decode(r.reflection, true);
    const rd = p.channels === 1 ? p.data : Uint8ClampedArray.from({ length: p.width * p.height }, (_, i) => p.data[i * 4]);
    return surfaceFromSavedPixels({ width: p.width, height: p.height, data: rd }, 1, r.rect.x, r.rect.y);
  })() : null;
  const refraction = typeof r.refraction === 'string' ? (() => {
    const p = decode(r.refraction, true);
    const rd = p.channels === 1 ? p.data : Uint8ClampedArray.from({ length: p.width * p.height }, (_, i) => p.data[i * 4]);
    return surfaceFromSavedPixels({ width: p.width, height: p.height, data: rd }, 1, r.rect.x, r.rect.y);
  })() : null;
  const sculpt = typeof r.sculpt === 'string' ? (() => {
    const p = decode(r.sculpt, true);
    const sd = p.channels === 1 ? p.data : Uint8ClampedArray.from({ length: p.width * p.height }, (_, i) => p.data[i * 4]);
    return surfaceFromSavedPixels({ width: p.width, height: p.height, data: sd }, 1, r.rect.x, r.rect.y);
  })() : null;
  const puffStyle = typeof r.puffStyle === 'string' ? (() => {
    const p = decode(r.puffStyle, true);
    const sd = p.channels === 1 ? p.data : Uint8ClampedArray.from({ length: p.width * p.height }, (_, i) => p.data[i * 4]);
    return surfaceFromSavedPixels({ width: p.width, height: p.height, data: sd }, 1, r.rect.x, r.rect.y);
  })() : null;
  return {
    height: surfaceFromSavedPixels({ width: h.width, height: h.height, data: hd }, 1, r.rect.x, r.rect.y),
    material: surfaceFromSavedPixels({ width: m.width, height: m.height, data: m.data }, 4, r.rect.x, r.rect.y),
    film,
    ...(puff && puff.tiles.size ? { puff } : {}),
    ...(puffStyle && puffStyle.tiles.size ? { puffStyle } : {}),
    ...(wax && wax.tiles.size ? { wax } : {}),
    ...(flock && flock.tiles.size ? { flock } : {}),
    ...(reflection && reflection.tiles.size ? { reflection } : {}),
    ...(refraction && refraction.tiles.size ? { refraction } : {}),
    ...(sculpt && sculpt.tiles.size ? { sculpt } : {}),
  };
}
