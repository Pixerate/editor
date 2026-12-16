import { SRGB_TO_LINEAR } from '../paint/wet/film';
import { readRegion, type TiledSurface } from '../raster/surface';

/**
 * Cached canvas-resolution straight-RGBA composite of visible paper and non-refractive paint used
 * to trace optical Snell refraction and chromatic dispersion for glass/crystal strokes.
 */
export interface RefractionBackdrop {
  readonly width: number;
  readonly height: number;
  readonly rgba: Uint8ClampedArray;
}

/** Layer snapshot read into `buildRefractionBackdrop` (document/composite order, bottom first). */
export interface RefractionLayerInput {
  readonly visible: boolean;
  readonly opacity: number;
  readonly surface: TiledSurface;
  readonly offset: { readonly x: number; readonly y: number };
  readonly refraction?: TiledSurface | null;
}

/**
 * Composites visible paper and underlying paint into a flat RGBA canvas buffer so refractive
 * crystal/lens strokes bend and chromatically disperse what lies underneath.
 */
export function buildRefractionBackdrop(
  width: number,
  height: number,
  paperRgb: readonly [number, number, number],
  layers: readonly RefractionLayerInput[],
): RefractionBackdrop {
  const cw = Math.max(1, width);
  const ch = Math.max(1, height);
  const rgba = new Uint8ClampedArray(cw * ch * 4);
  const active = layers.filter((l) => l.visible && l.opacity > 0 && l.surface.tiles.size > 0);
  const pr = paperRgb[0] ?? 255;
  const pg = paperRgb[1] ?? 255;
  const pb = paperRgb[2] ?? 255;
  // Composite one band of rows at a time, reading each layer's band in one `readRegion` (a
  // `readPixel` per pixel and layer allocates and costs seconds on a large canvas, and this runs
  // on every live-stroke frame). The per-pixel arithmetic is the same, in the same layer order.
  const bandRows = Math.min(ch, 256);
  const r = new Float64Array(cw * bandRows);
  const g = new Float64Array(cw * bandRows);
  const b = new Float64Array(cw * bandRows);
  const px = new Uint8ClampedArray(cw * bandRows * 4);
  for (let y0 = 0; y0 < ch; y0 += bandRows) {
    const rows = Math.min(bandRows, ch - y0);
    const n = cw * rows;
    r.fill(pr, 0, n);
    g.fill(pg, 0, n);
    b.fill(pb, 0, n);
    for (const l of active) {
      const band = readRegion(l.surface, { x: -l.offset.x, y: y0 - l.offset.y, width: cw, height: rows }, px.subarray(0, n * 4));
      for (let p = 0, q = 0; p < n; p++, q += 4) {
        const aByte = band[q + 3];
        if (aByte <= 0) continue;
        const a = (aByte / 255) * l.opacity;
        const inv = 1 - a;
        r[p] = r[p] * inv + band[q] * a;
        g[p] = g[p] * inv + band[q + 1] * a;
        b[p] = b[p] * inv + band[q + 2] * a;
      }
    }
    for (let p = 0, o = y0 * cw * 4; p < n; p++, o += 4) {
      rgba[o] = Math.round(r[p]);
      rgba[o + 1] = Math.round(g[p]);
      rgba[o + 2] = Math.round(b[p]);
      rgba[o + 3] = 255;
    }
  }
  return { width: cw, height: ch, rgba };
}

/**
 * Synthetic striped studio backdrop used for refractive brush thumbnails so chromatic refraction
 * reads cleanly against an empty paper swatch.
 */
export function studioRefractionBackdrop(width: number, height: number, paperRgb: readonly [number, number, number]): RefractionBackdrop {
  const cw = Math.max(1, width);
  const ch = Math.max(1, height);
  const rgba = new Uint8ClampedArray(cw * ch * 4);
  const pr = paperRgb[0] ?? 255;
  const pg = paperRgb[1] ?? 255;
  const pb = paperRgb[2] ?? 255;
  for (let y = 0, p = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++, p += 4) {
      const band = Math.floor((x + y * 0.65) / 14) % 4;
      let r = pr;
      let g = pg;
      let b = pb;
      if (band === 0) { r = 212; g = 60; b = 78; }
      else if (band === 1) { r = 28; g = 34; b = 48; }
      else if (band === 2) { r = 34; g = 148; b = 212; }
      if (x % 12 < 2 || y % 12 < 2) {
        r = band === 1 ? 236 : 24;
        g = band === 1 ? 236 : 28;
        b = band === 1 ? 232 : 38;
      }
      rgba[p] = r;
      rgba[p + 1] = g;
      rgba[p + 2] = b;
      rgba[p + 3] = 255;
    }
  }
  return { width: cw, height: ch, rgba };
}

/** Bilinearly samples `backdrop` at continuous canvas coordinates `(x, y)` in linear RGB (`0..1`). */
export function sampleRefractionBackdrop(backdrop: RefractionBackdrop, x: number, y: number): [number, number, number] {
  const maxX = Math.max(0, backdrop.width - 1.001);
  const maxY = Math.max(0, backdrop.height - 1.001);
  const cx = Math.max(0, Math.min(maxX, x));
  const cy = Math.max(0, Math.min(maxY, y));
  const x0 = Math.floor(cx);
  const y0 = Math.floor(cy);
  const x1 = Math.min(backdrop.width - 1, x0 + 1);
  const y1 = Math.min(backdrop.height - 1, y0 + 1);
  const fx = cx - x0;
  const fy = cy - y0;
  const w00 = (1 - fx) * (1 - fy);
  const w10 = fx * (1 - fy);
  const w01 = (1 - fx) * fy;
  const w11 = fx * fy;
  const i00 = (y0 * backdrop.width + x0) * 4;
  const i10 = (y0 * backdrop.width + x1) * 4;
  const i01 = (y1 * backdrop.width + x0) * 4;
  const i11 = (y1 * backdrop.width + x1) * 4;
  const d = backdrop.rgba;
  return [
    (SRGB_TO_LINEAR[d[i00]] ?? 0) * w00 + (SRGB_TO_LINEAR[d[i10]] ?? 0) * w10 + (SRGB_TO_LINEAR[d[i01]] ?? 0) * w01 + (SRGB_TO_LINEAR[d[i11]] ?? 0) * w11,
    (SRGB_TO_LINEAR[d[i00 + 1]] ?? 0) * w00 + (SRGB_TO_LINEAR[d[i10 + 1]] ?? 0) * w10 + (SRGB_TO_LINEAR[d[i01 + 1]] ?? 0) * w01 + (SRGB_TO_LINEAR[d[i11 + 1]] ?? 0) * w11,
    (SRGB_TO_LINEAR[d[i00 + 2]] ?? 0) * w00 + (SRGB_TO_LINEAR[d[i10 + 2]] ?? 0) * w10 + (SRGB_TO_LINEAR[d[i01 + 2]] ?? 0) * w01 + (SRGB_TO_LINEAR[d[i11 + 2]] ?? 0) * w11,
  ];
}
