import { IMAGE_BLEND_MODES, blendPixel, type BlendMode, type BlendModeInfo } from './blend';

/** A family of blend modes, as a blend-mode picker groups them. */
export interface BlendModeGroup {
  id: 'normal' | 'darken' | 'lighten' | 'contrast' | 'compare' | 'color' | 'painterly' | 'image';
  label: string;
  modes: readonly BlendMode[];
}

/**
 * Every image-editor blend mode, grouped as Photoshop's menu groups them (Normal, Darken, Lighten,
 * Contrast, Compare, Color), then the painterly modes and the image-only modes. Each mode of
 * `IMAGE_BLEND_MODES` is in exactly one group; `pass-through` (groups only) is in none.
 */
export const IMAGE_BLEND_MODE_GROUPS: readonly BlendModeGroup[] = [
  { id: 'normal', label: 'Normal', modes: ['normal'] },
  { id: 'darken', label: 'Darken', modes: ['darken', 'multiply', 'color-burn', 'linear-burn', 'darker-color'] },
  { id: 'lighten', label: 'Lighten', modes: ['lighten', 'screen', 'color-dodge', 'linear-dodge', 'lighter-color'] },
  { id: 'contrast', label: 'Contrast', modes: ['overlay', 'soft-light', 'hard-light', 'vivid-light', 'linear-light', 'pin-light', 'hard-mix'] },
  { id: 'compare', label: 'Compare', modes: ['difference', 'exclusion', 'subtract', 'divide'] },
  { id: 'color', label: 'Color', modes: ['hue', 'saturation', 'color', 'luminosity'] },
  { id: 'painterly', label: 'Painterly', modes: ['pigment', 'watercolor', 'tint', 'highlight', 'shadow'] },
  { id: 'image', label: 'Light', modes: ['hypotenuse', 'geometric'] },
];

const INFO = new Map<string, BlendModeInfo>(IMAGE_BLEND_MODES.map((m) => [m.id, m]));

/** The `IMAGE_BLEND_MODES` entry of `mode`, or `undefined` (e.g. `pass-through`). */
export function imageBlendModeInfo(mode: string): BlendModeInfo | undefined {
  return INFO.get(mode);
}

/** The backdrop of a blend-mode swatch: a warm wall, light at the top left, dark at the bottom right. */
const BACKDROP_LIGHT = [0.86, 0.69, 0.5];
const BACKDROP_DARK = [0.28, 0.18, 0.13];
/** The layer of a blend-mode swatch: a teal disc, lighter at its top left. */
const SOURCE_LIGHT = [0.22, 0.84, 0.78];
const SOURCE_DARK = [0.06, 0.34, 0.46];

/**
 * Draws what `mode` does as a small picture, `width` × `height` RGBA bytes (row by row, as
 * `ImageData` holds them): a teal disc blended with the mode over a warm gradient. The disc's
 * edge is anti-aliased, and its colours span light to dark so every mode looks different.
 */
export function renderBlendModeSwatch(mode: BlendMode, width: number, height: number): Uint8ClampedArray {
  const w = Math.max(1, Math.floor(width));
  const h = Math.max(1, Math.floor(height));
  const out = new Uint8ClampedArray(w * h * 4);
  const cx = w / 2;
  const cy = h / 2;
  const r = Math.min(w, h) * 0.34;
  const backdrop = [0, 0, 0, 1];
  const source = [0, 0, 0, 1];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const px = x + 0.5;
      const py = y + 0.5;
      const t = Math.min(1, Math.max(0, (px / w) * 0.45 + (py / h) * 0.55));
      for (let c = 0; c < 3; c++) backdrop[c] = BACKDROP_LIGHT[c] + (BACKDROP_DARK[c] - BACKDROP_LIGHT[c]) * t;
      const d = Math.hypot(px - cx, py - cy);
      const coverage = Math.min(1, Math.max(0, r - d + 0.5));
      let rgb: readonly number[] = backdrop;
      if (coverage > 0) {
        const s = Math.min(1, Math.hypot(px - (cx - r * 0.35), py - (cy - r * 0.35)) / (r * 1.4));
        for (let c = 0; c < 3; c++) source[c] = SOURCE_LIGHT[c] + (SOURCE_DARK[c] - SOURCE_LIGHT[c]) * s;
        rgb = blendPixel(mode, backdrop, source, coverage);
      }
      const i = (y * w + x) * 4;
      out[i] = Math.round(rgb[0] * 255);
      out[i + 1] = Math.round(rgb[1] * 255);
      out[i + 2] = Math.round(rgb[2] * 255);
      out[i + 3] = 255;
    }
  }
  return out;
}
