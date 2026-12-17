/**
 * Puff paint: thick paint that swells into a raised, matte, foamy bead when heated, as fabric puff
 * paint does under an iron or a heat gun.
 *
 * A stroke with `puff` lays its unpuffed charge in `ThickChannels.puff` (4 channels, layer space:
 * R charge 0..255, G expansion, B threshold, A foam; each 0..255 for 0..1) alongside the paint.
 * When the canvas heat field (`paint_heat`, `advance_heat`) passes a pixel's threshold, `bakePuff`
 * spends that pixel's charge: the height rises into a soft dome with a foamy texture, the material
 * turns matte and the paint a little paler. Puffing is a one-way change baked into the ordinary
 * height, material and colour, so the lighting draws it as any thick paint and a pixel never puffs
 * twice. The foam comes from a hash of the pixel in layer space, so every implementation bakes the
 * same bead.
 */

import { TILE, TiledSurface, finishTile, tileKeyIn, type RasterRect, type Tile, type TileKey } from '../raster/surface';
import type { PaintTileTarget } from '../paint/exchange';
import type { PuffSettings } from './brush-model';
import { sampleHeatAt, type HeatField } from './heat';
import { hash2 } from './noise';
import type { ThickChannels } from './thick';

/** Share of the room above the paint (to height 255) a full charge at full expansion swells into. */
export const PUFF_RISE = 0.8;
/** Temperature above the threshold at which a pixel has puffed all the way (0..1). */
export const PUFF_RAMP = 0.15;
/** Threshold byte 0..255 maps to this temperature range. */
const THRESHOLD_MIN = 0.05;
const THRESHOLD_SPAN = 0.9;
/** How much of the low relief under it a full puff levels (the foam swells over brush ridges). */
const PUFF_LEVEL = 0.6;
/** Gloss (0..255) a fully puffed porous pixel ends at: matte foam. */
const PUFF_GLOSS = 10;
/** Gloss (0..255) a fully puffed marshmallow pixel ends at: soft satin skin. */
export const PUFF_MARSHMALLOW_GLOSS = 44;
/** How much paler fully puffed paint turns (0..1 toward white). */
const PUFF_PALE = 0.2;
/** Size of the foam's cells in pixels. */
const FOAM_CELL = 4;
/** Size of macro pillowed foam lobes in pixels. */
const LOBE_CELL = 11;
/** Cell size (px) of smooth billowing marshmallow blobs. */
const MARSHMALLOW_CELL = 16;

const full = (t: Tile, channels: 1 | 4): Uint8ClampedArray => {
  if (t.data.length === TILE * TILE * channels) return t.data;
  const out = new Uint8ClampedArray(TILE * TILE * channels);
  const u = t.uniform ?? 0;
  if (channels === 1) out.fill(u & 255);
  else {
    const bytes = [(u >>> 24) & 255, (u >>> 16) & 255, (u >>> 8) & 255, u & 255];
    for (let i = 0; i < out.length; i += 4) out.set(bytes, i);
  }
  return out;
};

/** An empty puff channel. */
export function emptyPuff(): TiledSurface {
  return new TiledSurface(4, new Map(), 0);
}

/** The temperature (0..1) a puff threshold byte stands for. */
export function puffThresholdOf(byte: number): number {
  return THRESHOLD_MIN + (byte / 255) * THRESHOLD_SPAN;
}

/** The byte (0..255) for a puff `threshold` setting (0..1). */
export function puffThresholdByte(threshold: number): number {
  return Math.round(Math.max(0, Math.min(1, (threshold - THRESHOLD_MIN) / THRESHOLD_SPAN)) * 255);
}

/**
 * The foam's bubbles at layer pixel `(x, y)`: 1 at a bubble's centre falling to 0 at its rim
 * (a dome over the nearest of points jittered one per `FOAM_CELL` square), so foam reads as
 * packed round cells.
 */
export function puffFoamAt(x: number, y: number): number {
  const fx = x / FOAM_CELL;
  const fy = y / FOAM_CELL;
  const cx = Math.floor(fx);
  const cy = Math.floor(fy);
  let best = Infinity;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const px = cx + i + 0.15 + 0.7 * hash2(cx + i, cy + j, 0x9f1);
      const py = cy + j + 0.15 + 0.7 * hash2(cx + i, cy + j, 0x9f2);
      const d = (px - fx) * (px - fx) + (py - fy) * (py - fy);
      if (d < best) best = d;
    }
  }
  return Math.max(0, 1 - best / 0.5);
}

/** Polynomial smooth maximum (`k` = blend radius; returns `Math.max(a, b)` when `k <= 0`). */
export function puffSmax(a: number, b: number, k: number): number {
  if (k <= 0) return Math.max(a, b);
  const h = Math.max(0, Math.min(1, 0.5 + (0.5 * (b - a)) / k));
  return a + (b - a) * h + k * h * (1 - h);
}

/**
 * Coarse smooth marshmallow metaball field at layer pixel `(x, y)`: billows in soft rounded
 * domes fused with `puffSmax` (`dome` 0..1) and returns a seam pinch (`crease` 0..1) where two
 * neighbouring lobes kiss without breaking the smooth surface into pores.
 */
export function puffMarshmallowAt(x: number, y: number): { dome: number; crease: number } {
  const fx = x / MARSHMALLOW_CELL;
  const fy = y / MARSHMALLOW_CELL;
  const cx = Math.floor(fx);
  const cy = Math.floor(fy);
  let fused = 0;
  let top1 = 0;
  let top2 = 0;
  const rad2 = 0.85;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const px = cx + i + 0.12 + 0.76 * hash2(cx + i, cy + j, 0x9fa);
      const py = cy + j + 0.12 + 0.76 * hash2(cx + i, cy + j, 0x9fb);
      const dx = px - fx;
      const dy = py - fy;
      const d2 = dx * dx + dy * dy;
      if (d2 >= rad2) continue;
      const lobe = Math.sqrt(Math.max(0, 1 - d2 / rad2));
      fused = fused === 0 ? lobe : puffSmax(fused, lobe, 0.22);
      if (lobe > top1) {
        top2 = top1;
        top1 = lobe;
      } else if (lobe > top2) {
        top2 = lobe;
      }
    }
  }
  const dome = Math.max(0, Math.min(1, fused));
  const crease = top2 > 0.08 ? Math.max(0, Math.min(1, 1 - (top1 - top2) / 0.24)) : 0;
  return { dome, crease: crease * crease };
}

/**
 * Coarse foam lobes at layer pixel `(x, y)` (`LOBE_CELL = 11`): broader pillowing beneath the
 * fine pores so puff beads swell in organic clusters.
 */
export function puffLobeAt(x: number, y: number): number {
  const fx = x / LOBE_CELL;
  const fy = y / LOBE_CELL;
  const cx = Math.floor(fx);
  const cy = Math.floor(fy);
  let best = Infinity;
  for (let j = -1; j <= 1; j++) {
    for (let i = -1; i <= 1; i++) {
      const px = cx + i + 0.15 + 0.7 * hash2(cx + i, cy + j, 0x9f5);
      const py = cy + j + 0.15 + 0.7 * hash2(cx + i, cy + j, 0x9f6);
      const d = (px - fx) * (px - fx) + (py - fy) * (py - fy);
      if (d < best) best = d;
    }
  }
  return Math.max(0, 1 - best / 0.55);
}

/**
 * Live buffer for a stroke over a charge channel: deposits or erases unpuffed charge in
 * `ThickChannels.puff`, or encaustic wax in `ThickChannels.wax` (the same layout: R amount and three
 * setting bytes).
 */
export class PuffBuffer {
  private readonly tiles = new Map<TileKey, Uint8ClampedArray>();
  private static readonly outside = new Uint8ClampedArray(TILE * TILE * 4);

  constructor(
    private readonly base: TiledSurface,
    private readonly offset: { x: number; y: number } = { x: 0, y: 0 },
    private readonly mask: PaintTileTarget['selection'] = null,
  ) {}

  private maskAt(wx: number, wy: number): number {
    const sel = this.mask;
    if (!sel) return 1;
    return wx >= 0 && wy >= 0 && wx < sel.width && wy < sel.height ? sel.data[wy * sel.width + wx] / 255 : 0;
  }

  private tile(tx: number, ty: number): Uint8ClampedArray {
    const key = tileKeyIn(tx, ty);
    if (key < 0) return PuffBuffer.outside;
    let t = this.tiles.get(key);
    if (!t) {
      const b = this.base.tiles.get(key);
      t = b ? new Uint8ClampedArray(full(b, 4)) : new Uint8ClampedArray(TILE * TILE * 4);
      this.tiles.set(key, t);
    }
    return t;
  }

  /**
   * Lays unpuffed charge over `rect` with per-pixel `coverage` (0..1) scaled by `strength` (0..1).
   * With the `dab` (centre and radius, document pixels) the charge is a dome over it, highest at the
   * centre, and overlapping dabs keep the higher charge, so a stroke lays a rounded bead; without
   * one it builds up toward full. The pixel's expansion, threshold and foam move toward this brush's
   * by the share of the charge it adds.
   */
  deposit(rect: RasterRect, coverage: ArrayLike<number>, strength: number, puff: PuffSettings, dab?: { x: number; y: number; radius: number }): void {
    if (puff.expansion <= 0) return;
    this.depositBytes(rect, coverage, strength, [Math.round(puff.expansion * 255), puffThresholdByte(puff.threshold), Math.round(puff.foam * 255)], dab);
  }

  /** `deposit` with the three setting bytes (G, B, A) given directly. */
  depositBytes(rect: RasterRect, coverage: ArrayLike<number>, strength: number, bytes: readonly [number, number, number], dab?: { x: number; y: number; radius: number }): void {
    if (strength <= 0) return;
    const [g, b, a] = bytes;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const wx = rect.x + xx;
        const wy = rect.y + yy;
        const c = Math.min(1, coverage[p] * strength * this.maskAt(wx, wy));
        if (c <= 0) continue;
        const lx = wx - this.offset.x;
        const ly = wy - this.offset.y;
        const t = this.tile(Math.floor(lx / TILE), Math.floor(ly / TILE));
        const i = ((ly & 255) * TILE + (lx & 255)) * 4;
        const prev = t[i] / 255;
        let next: number;
        if (dab) {
          const dx = (wx + 0.5 - dab.x) / Math.max(0.5, dab.radius);
          const dy = (wy + 0.5 - dab.y) / Math.max(0.5, dab.radius);
          // A loaded tip lays a full bead: the dome is scaled by coverage, and only a thin load lowers it.
          next = Math.max(prev, Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy)) * Math.min(1, coverage[p] * this.maskAt(wx, wy)) * Math.min(1, strength * 1.5));
        } else next = prev + c * (1 - prev);
        if (next <= prev) continue;
        const w = (next - prev) / next;
        t[i] = Math.round(next * 255);
        t[i + 1] = Math.round(t[i + 1] + (g - t[i + 1]) * w);
        t[i + 2] = Math.round(t[i + 2] + (b - t[i + 2]) * w);
        t[i + 3] = Math.round(t[i + 3] + (a - t[i + 3]) * w);
      }
    }
  }

  /** Erases unpuffed charge over `rect` by `coverage[p] * strength`. */
  erase(rect: RasterRect, coverage: ArrayLike<number>, strength: number): void {
    if (strength <= 0) return;
    for (let yy = 0, p = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, p++) {
        const wx = rect.x + xx;
        const wy = rect.y + yy;
        const c = Math.min(1, coverage[p] * strength * this.maskAt(wx, wy));
        if (c <= 0) continue;
        const lx = wx - this.offset.x;
        const ly = wy - this.offset.y;
        const tx = Math.floor(lx / TILE);
        const ty = Math.floor(ly / TILE);
        const key = tileKeyIn(tx, ty);
        if (!this.tiles.has(key) && !this.base.tiles.has(key)) continue;
        const t = this.tile(tx, ty);
        const i = ((ly & 255) * TILE + (lx & 255)) * 4;
        const r = Math.round(t[i] * (1 - c));
        if (r <= 0) t.fill(0, i, i + 4);
        else t[i] = r;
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
}

/** What heating a layer's puff paint did. */
export interface PuffBake {
  /** The layer's colour with puffed paint paler. */
  color: TiledSurface;
  /** The thick channels with the puff raised into height and matte material, and the spent charge gone. */
  thick: ThickChannels;
  /** Document-space bounds of the pixels that puffed. */
  bounds: RasterRect;
  /** How many pixels puffed (any amount). */
  pixels: number;
}


/**
 * The puff-style mask without the tiles whose puff charge is gone (the eraser removed it), or
 * `undefined` when none is left: `bakePuff` only visits puff tiles, so an orphaned style tile
 * would never be cleared and would turn later porous puff paint there into marshmallow.
 */
export function prunePuffStyle(style: TiledSurface | undefined, puff: TiledSurface): TiledSurface | undefined {
  if (!style) return undefined;
  const tiles = new Map<TileKey, Tile>();
  let dropped = false;
  for (const [key, tile] of style.tiles) {
    if (puff.tiles.has(key)) tiles.set(key, tile);
    else dropped = true;
  }
  if (!dropped) return style;
  return tiles.size ? new TiledSurface(1, tiles, 0) : undefined;
}
/**
 * Spends the unpuffed charge where `field` is past each pixel's threshold: raises the height into
 * a foamy dome, turns the material matte and the colour paler. Returns null when nothing puffed.
 * `offset` is the layer's offset (layer pixel + offset = document pixel).
 */
export function bakePuff(color: TiledSurface, ch: ThickChannels, offset: { x: number; y: number }, field: HeatField): PuffBake | null {
  const puff = ch.puff;
  if (!puff || puff.tiles.size === 0 || field.max <= 0) return null;
  const puffOut = new Map(puff.tiles);
  const puffStyleOut = ch.puffStyle?.tiles.size ? new Map(ch.puffStyle.tiles) : null;
  const heightOut = new Map(ch.height.tiles);
  const materialOut = new Map(ch.material.tiles);
  const colorOut = new Map(color.tiles);
  let pixels = 0;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [key, tile] of puff.tiles) {
    const tx = (key % 65536) - 32768;
    const ty = Math.floor(key / 65536) - 32768;
    const p = new Uint8ClampedArray(full(tile, 4));
    const psTile = puffStyleOut?.get(key) ?? null;
    let ps = psTile ? new Uint8ClampedArray(full(psTile, 1)) : null;
    let psChanged = false;
    let h: Uint8ClampedArray | null = null;
    let m: Uint8ClampedArray | null = null;
    let c: Uint8ClampedArray | null = null;
    let changed = false;
    for (let yy = 0; yy < TILE; yy++) {
      for (let xx = 0; xx < TILE; xx++) {
        const q = yy * TILE + xx;
        const i = q * 4;
        const charge = p[i];
        if (charge === 0) {
          if (ps && ps[q] !== 0) {
            ps[q] = 0;
            psChanged = true;
          }
          continue;
        }
        const expansion = p[i + 1] / 255;
        const threshold = puffThresholdOf(p[i + 2]);
        const foam = p[i + 3] / 255;
        const lx = tx * TILE + xx;
        const ly = ty * TILE + yy;
        const temp = sampleHeatAt(field, lx + offset.x + 0.5, ly + offset.y + 0.5);
        const f = Math.max(0, Math.min(1, (temp - threshold) / PUFF_RAMP));
        if (f <= 0) continue;
        // The charge this heat spends (a pixel heated part-way keeps the rest for more heat).
        const spent = Math.max(1, Math.round(charge * f));
        const used = spent / 255;
        const left = charge - spent;
        const isMarshmallow = Boolean(ps && ps[q] > 127);
        if (left <= 0) {
          p.fill(0, i, i + 4);
          if (ps && ps[q] !== 0) {
            ps[q] = 0;
            psChanged = true;
          }
        } else p[i] = left;
        changed = true;
        if (!h) h = new Uint8ClampedArray(heightOut.get(key) ? full(heightOut.get(key)!, 1) : new Uint8ClampedArray(TILE * TILE));
        if (!m) m = new Uint8ClampedArray(materialOut.get(key) ? full(materialOut.get(key)!, 4) : new Uint8ClampedArray(TILE * TILE * 4));
        if (!c) {
          const ct = colorOut.get(key);
          c = ct ? new Uint8ClampedArray(full(ct, 4)) : null;
        }
        const k = spent / charge;
        const gloss = m[i + 3] === 0 ? 77 : m[i];
        if (isMarshmallow) {
          const mm = puffMarshmallowAt(lx, ly);
          const dome = Math.pow(used, 0.72);
          const lobe = 0.72 + 0.28 * mm.dome;
          const rise = Math.max(0, dome * expansion * 0.92 * lobe);
          const base = h[q] * (1 - 0.75 * k * (1 - h[q] / 255));
          h[q] = Math.max(h[q], Math.min(255, Math.round(base + (255 - base) * rise)));
          m[i] = Math.round(gloss + (PUFF_MARSHMALLOW_GLOSS - gloss) * k);
          m[i + 1] = Math.round(m[i + 1] * (1 - k));
          if (m[i + 3] === 0) m[i + 3] = 255;
          if (c && c[i + 3] > 0) {
            const maxC = Math.max(1, c[i], c[i + 1], c[i + 2]);
            const pale = 0.26 * (1 - mm.crease) * k;
            const sssW = Math.min(0.85, (mm.crease * 0.9 + (1 - mm.dome) * 0.35) * k);
            for (let j = 0; j < 3; j++) {
              const chC = c[i + j];
              const crownC = chC + (255 - chC) * pale;
              const sssC = chC * (0.62 + 0.28 * (chC / maxC));
              c[i + j] = Math.round(Math.max(0, Math.min(255, crownC * (1 - sssW) + sssC * sssW)));
            }
          }
        } else {
          // Height: multi-scale pillowed dome broken by cellular pores and fine surface grain.
          const dome = used * (1.35 - 0.35 * used);
          const bubbles = puffFoamAt(lx, ly);
          const lobe = puffLobeAt(lx, ly);
          const pore = Math.max(0, 1 - bubbles / 0.45);
          const poreCarve = pore * pore;
          const grain = hash2(lx, ly, 0x9f3) - 0.5;
          const pillow = 0.88 + 0.12 * Math.sqrt(lobe);
          const foamRelief = 1 - foam * (0.22 * (1 - Math.sqrt(bubbles)) + 0.42 * poreCarve);
          // The foam swells the paint toward the top of the height range, so it ends higher than it was
          // however thick it went on (brush ridges under it soften as it swells over them).
          const rise = Math.max(0, dome * expansion * PUFF_RISE * pillow * foamRelief + foam * 0.025 * grain * used);
          const base = h[q] * (1 - PUFF_LEVEL * k * (1 - h[q] / 255));
          h[q] = Math.max(h[q], Math.min(255, Math.round(base + (255 - base) * rise)));
          // Material: matte foam, no metal; a pixel with no material yet becomes solid matte. `k` is
          // the share of this pixel's charge spent now.
          m[i] = Math.round(gloss + (PUFF_GLOSS - gloss) * k);
          m[i + 1] = Math.round(m[i + 1] * (1 - k));
          if (m[i + 3] === 0) m[i + 3] = 255;
          // Colour: the foam scatters light so peaks turn paler while deep carved pores catch cavity AO.
          const poreAo = 1 - 0.28 * foam * poreCarve * k;
          if (c && c[i + 3] > 0) {
            for (let j = 0; j < 3; j++) {
              const pale = c[i + j] + (255 - c[i + j]) * PUFF_PALE * k;
              c[i + j] = Math.round(pale * poreAo);
            }
          }
        }
        pixels++;
        const dx = lx + offset.x;
        const dy = ly + offset.y;
        if (dx < x0) x0 = dx;
        if (dy < y0) y0 = dy;
        if (dx > x1) x1 = dx;
        if (dy > y1) y1 = dy;
      }
    }
    if (!changed && !psChanged) continue;
    const pt = finishTile(p, 4, 0);
    if (pt) puffOut.set(key, pt);
    else puffOut.delete(key);
    if (puffStyleOut && psChanged && ps) {
      const pst = finishTile(ps, 1, 0);
      if (pst) puffStyleOut.set(key, pst);
      else puffStyleOut.delete(key);
    }
    if (h) {
      const ht = finishTile(h, 1, 0);
      if (ht) heightOut.set(key, ht);
      else heightOut.delete(key);
    }
    if (m) {
      const mt = finishTile(m, 4, 0);
      if (mt) materialOut.set(key, mt);
      else materialOut.delete(key);
    }
    if (c) {
      const ct = finishTile(c, 4, color.defaultValue);
      if (ct) colorOut.set(key, ct);
    }
  }
  if (pixels === 0) return null;
  const thickOut: ThickChannels = {
    ...ch,
    height: new TiledSurface(1, heightOut, 0),
    material: new TiledSurface(4, materialOut, 0),
    puff: new TiledSurface(4, puffOut, 0),
  };
  if (puffStyleOut) {
    if (puffStyleOut.size) thickOut.puffStyle = new TiledSurface(1, puffStyleOut, 0);
    else delete thickOut.puffStyle;
  }
  return {
    color: new TiledSurface(4, colorOut, color.defaultValue),
    thick: thickOut,
    bounds: { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 },
    pixels,
  };
}

/**
 * Bakes an auto-puffing (`puff.instant: true`) stroke's isolated `instantCharge` straight into
 * `color`, `height`, and `material`, leaving `ch.puff` (any older heat-activated strokes) intact.
 * Returns null when nothing puffed.
 */
export function bakeInstantPuff(color: TiledSurface, ch: ThickChannels, instantCharge: TiledSurface): PuffBake | null {
  if (instantCharge.tiles.size === 0) return null;
  const heightOut = new Map(ch.height.tiles);
  const materialOut = new Map(ch.material.tiles);
  const colorOut = new Map(color.tiles);
  let pixels = 0;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [key, tile] of instantCharge.tiles) {
    const tx = (key % 65536) - 32768;
    const ty = Math.floor(key / 65536) - 32768;
    const p = full(tile, 4);
    let h: Uint8ClampedArray | null = null;
    let m: Uint8ClampedArray | null = null;
    let c: Uint8ClampedArray | null = null;
    let changed = false;
    for (let yy = 0; yy < TILE; yy++) {
      for (let xx = 0; xx < TILE; xx++) {
        const q = yy * TILE + xx;
        const i = q * 4;
        const charge = p[i];
        if (charge === 0) continue;
        const expansion = p[i + 1] / 255;
        const foam = p[i + 3] / 255;
        const lx = tx * TILE + xx;
        const ly = ty * TILE + yy;
        changed = true;
        if (!h) h = new Uint8ClampedArray(heightOut.get(key) ? full(heightOut.get(key)!, 1) : new Uint8ClampedArray(TILE * TILE));
        if (!m) m = new Uint8ClampedArray(materialOut.get(key) ? full(materialOut.get(key)!, 4) : new Uint8ClampedArray(TILE * TILE * 4));
        if (!c) {
          const ct = colorOut.get(key);
          c = ct ? new Uint8ClampedArray(full(ct, 4)) : null;
        }
        const used = charge / 255;
        const dome = used * (1.35 - 0.35 * used);
        const bubbles = puffFoamAt(lx, ly);
        const lobe = puffLobeAt(lx, ly);
        const pore = Math.max(0, 1 - bubbles / 0.45);
        const poreCarve = pore * pore;
        const grain = hash2(lx, ly, 0x9f3) - 0.5;
        const pillow = 0.88 + 0.12 * Math.sqrt(lobe);
        const foamRelief = 1 - foam * (0.22 * (1 - Math.sqrt(bubbles)) + 0.42 * poreCarve);
        const rise = Math.max(0, dome * expansion * PUFF_RISE * pillow * foamRelief + foam * 0.025 * grain * used);
        const base = h[q] * (1 - PUFF_LEVEL * (1 - h[q] / 255));
        h[q] = Math.max(h[q], Math.min(255, Math.round(base + (255 - base) * rise)));
        m[i] = PUFF_GLOSS;
        m[i + 1] = 0;
        if (m[i + 3] === 0) m[i + 3] = 255;
        const poreAo = 1 - 0.28 * foam * poreCarve;
        if (c && c[i + 3] > 0) {
          for (let j = 0; j < 3; j++) {
            const pale = c[i + j] + (255 - c[i + j]) * PUFF_PALE;
            c[i + j] = Math.round(pale * poreAo);
          }
        }
        pixels++;
        if (lx < x0) x0 = lx;
        if (ly < y0) y0 = ly;
        if (lx > x1) x1 = lx;
        if (ly > y1) y1 = ly;
      }
    }
    if (!changed) continue;
    if (h) {
      const ht = finishTile(h, 1, 0);
      if (ht) heightOut.set(key, ht);
      else heightOut.delete(key);
    }
    if (m) {
      const mt = finishTile(m, 4, 0);
      if (mt) materialOut.set(key, mt);
      else materialOut.delete(key);
    }
    if (c) {
      const ct = finishTile(c, 4, color.defaultValue);
      if (ct) colorOut.set(key, ct);
    }
  }
  if (pixels === 0) return null;
  return {
    color: new TiledSurface(4, colorOut, color.defaultValue),
    thick: {
      ...ch,
      height: new TiledSurface(1, heightOut, 0),
      material: new TiledSurface(4, materialOut, 0),
    },
    bounds: { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 },
    pixels,
  };
}
