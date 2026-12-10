/**
 * The room light and glow-in-the-dark (phosphorescent) paint.
 *
 * - **Room light** (`RoomLightSettings`, `set_room_light`): how much ordinary light is in the room,
 *   1 (lit, the default) .. 0 (dark). Together with the UV light it makes one daylight factor
 *   (`daylightOf`): the room level, times the UV light's `ambient` while the UV light is on. The UV
 *   pass (`UvCache`) dims the paper and every paint that gives no light to it, so in the dark only
 *   light paint, glowing phosphor and (under UV) fluorescent ink show.
 * - **Glow-in-the-dark paint** (`phosphor { color, amount }`): a twin of the stroke lays
 *   `[R, G, B, amount]` into the layer's `doc.phosphor[layerId]`, as fluorescent ink lays `doc.fluor`.
 *   One document charge (`GlowState.charge`, 0..1) says how much light the phosphor holds: it
 *   charges toward the light it sees (room light plus three times the UV strength) and, when that
 *   is less, decays toward it, as time passes (`advance_glow`). Phosphor glows in its own colour at
 *   `charge × (1 - daylight)` (`glowGain`), so it shows in the dark and not in a lit room.
 */

import { decodePng, parseDataUrl, pngDataUrl } from '../raster/png';
import { TiledSurface, readRegion, surfaceFromSavedPixels, type RasterRect } from '../raster/surface';
import { brushVortex, normalizePaintBrush, type PaintBrush } from './brushes';
import type { UvLightSettings } from './heat';

/** The room's ordinary light. */
export interface RoomLightSettings {
  /** How much ordinary light is in the room, 0 (dark) .. 1 (lit, default). */
  level: number;
}

export const DEFAULT_ROOM_LIGHT: Readonly<RoomLightSettings> = { level: 1 };

export function normalizeRoomLight(raw: Partial<RoomLightSettings> = {}, base: RoomLightSettings = DEFAULT_ROOM_LIGHT): RoomLightSettings {
  const v = raw.level;
  return { level: typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : base.level };
}

/** How much daylight colour shows: the room level, times the UV light's ambient while it is on. */
export function daylightOf(room: RoomLightSettings, uv: UvLightSettings): number {
  return room.level * (uv.on ? uv.ambient : 1);
}

/**
 * The settings the UV pass renders with: on while the UV light is on or the room is dimmed, its
 * strength the UV light's (0 while it is off, so fluorescent ink stays dark), its ambient the daylight.
 */
export function sceneUv(room: RoomLightSettings, uv: UvLightSettings): UvLightSettings {
  return { on: uv.on || room.level < 1, strength: uv.on ? uv.strength : 0, ambient: daylightOf(room, uv) };
}

/** How much light the phosphor holds. */
export interface GlowState {
  /** Charge, 0 (spent) .. 1 (full, default: paint that has been in the light). */
  charge: number;
}

export const DEFAULT_GLOW: Readonly<GlowState> = { charge: 1 };

/** Fraction of the gap to full charge closed per second in full light. */
export const GLOW_CHARGE_RATE = 0.5;
/** Seconds for the glow's excess over the light it sees to fall to 1/e in the dark. */
export const GLOW_DECAY_SECONDS = 60;

/** The light the phosphor sees, 0..1: the room light plus three times the UV strength. */
export function glowExposure(room: RoomLightSettings, uv: UvLightSettings): number {
  return Math.min(1, room.level + (uv.on ? 3 * uv.strength : 0));
}

/** The charge after `seconds` seeing `exposure` (0..1): charging toward it, or decaying toward it. */
export function advanceGlowCharge(charge: number, seconds: number, exposure: number): number {
  if (seconds <= 0) return charge;
  if (exposure >= charge) return exposure - (exposure - charge) * Math.exp(-seconds * GLOW_CHARGE_RATE * Math.max(exposure, 0.05));
  return exposure + (charge - exposure) * Math.exp(-seconds / GLOW_DECAY_SECONDS);
}

/** How brightly phosphor glows: its charge where the room's daylight does not wash it out. */
export function glowGain(charge: number, daylight: number): number {
  return Math.max(0, charge) * (1 - Math.min(1, Math.max(0, daylight)));
}

export function emptyPhosphor(): TiledSurface {
  return new TiledSurface(4, new Map(), 0);
}

/**
 * Twin brush that writes or moves the phosphor channel (`doc.phosphor[id]`): with phosphor it lays
 * the glow colour at `amount` where the stroke lays paint; erasers, smudges, blenders and pick-up
 * brushes act on the phosphor already there; other paint covers it (erases it).
 */
export function phosphorTwinBrush(brush: PaintBrush): PaintBrush {
  const amount = brush.phosphor?.amount ?? 0;
  const { phosphor: _p, photochromic: _ph, hydrochromic: _hy, ...rest } = brush;
  const base: PaintBrush = {
    ...rest,
    light: { amount: 0, pressure: false },
    fluorescence: { amount: 0, invisible: false },
    thermochromic: { hotColor: null, threshold: 0.5 },
    paint: null,
    tip: { ...brush.tip, blend: 'normal' },
  };
  if (brush.engine === 'eraser' || brush.engine === 'smudge' || brush.engine === 'blender') return base;
  if (brush.engine === 'vortex') {
    const v = brushVortex(brush);
    return normalizePaintBrush({ ...base, tip: { ...base.tip, opacity: amount > 0 ? brush.tip.opacity * amount : brush.tip.opacity }, vortex: { ...v, ink: amount > 0 ? v.ink : 0 } }, base);
  }
  const move = brush.engine === 'impasto' ? (brush.impasto.tool === 'knife' ? 'smudge' : 'dab') : brush.engine;
  if (amount > 0) return normalizePaintBrush({ ...base, engine: move, behavior: { ...base.behavior, pickup: 0 }, tip: { ...base.tip, opacity: brush.tip.opacity * amount } }, base);
  if (brush.engine === 'mixer' || brush.behavior.pickup > 0 || (brush.engine === 'impasto' && brush.impasto.tool === 'knife')) {
    return normalizePaintBrush({ ...base, engine: move }, base);
  }
  return normalizePaintBrush({ ...base, engine: 'eraser', tip: { ...base.tip, opacity: brush.tip.opacity } }, base);
}

export interface SavedLayerPhosphor {
  rect: RasterRect;
  /** 4-channel RGBA PNG data URL of the layer's phosphor `[R, G, B, amount]`. */
  phosphor: string;
}

export function phosphorToJSON(phosphor: TiledSurface | undefined): SavedLayerPhosphor | null {
  const b = phosphor?.bounds;
  if (!phosphor || !b) return null;
  return { rect: { ...b }, phosphor: pngDataUrl(b.width, b.height, readRegion(phosphor, b), 4) };
}

export function phosphorFromJSON(raw: unknown): TiledSurface {
  const r = raw as Partial<SavedLayerPhosphor>;
  if (!r || typeof r !== 'object' || !r.rect || typeof r.phosphor !== 'string') throw new Error('not a saved glow-in-the-dark channel');
  const parsed = parseDataUrl(r.phosphor);
  if (!parsed) throw new Error('the glow-in-the-dark channel is not a PNG data URL');
  const img = decodePng(parsed.bytes);
  return surfaceFromSavedPixels({ width: img.width, height: img.height, data: img.data }, 4, r.rect.x, r.rect.y);
}
