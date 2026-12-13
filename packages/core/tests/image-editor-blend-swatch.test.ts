import { describe, expect, it } from 'vitest';
import {
  IMAGE_BLEND_MODES,
  IMAGE_BLEND_MODE_GROUPS,
  imageBlendModeInfo,
  renderBlendModeSwatch,
  type BlendMode,
} from '../src/image-editor/blend';

const px = (data: Uint8ClampedArray, w: number, x: number, y: number) => Array.from(data.slice((y * w + x) * 4, (y * w + x) * 4 + 4));

describe('IMAGE_BLEND_MODE_GROUPS', () => {
  it('holds every image blend mode exactly once, in menu order within each group', () => {
    const grouped = IMAGE_BLEND_MODE_GROUPS.flatMap((g) => g.modes);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual(IMAGE_BLEND_MODES.map((m) => m.id).sort());
    const order = IMAGE_BLEND_MODES.map((m) => m.id);
    for (const g of IMAGE_BLEND_MODE_GROUPS) {
      const idx = g.modes.map((m) => order.indexOf(m));
      expect(idx).toEqual([...idx].sort((a, b) => a - b));
    }
  });

  it('labels every group', () => {
    for (const g of IMAGE_BLEND_MODE_GROUPS) expect(g.label.length).toBeGreaterThan(0);
  });
});

describe('imageBlendModeInfo', () => {
  it('finds image modes and not pass-through', () => {
    expect(imageBlendModeInfo('multiply')?.label).toBe('Multiply');
    expect(imageBlendModeInfo('geometric')?.imageOnly).toBe(true);
    expect(imageBlendModeInfo('pass-through')).toBeUndefined();
  });
});

describe('renderBlendModeSwatch', () => {
  it('returns opaque RGBA of the asked size', () => {
    const data = renderBlendModeSwatch('normal', 12, 8);
    expect(data.length).toBe(12 * 8 * 4);
    for (let i = 3; i < data.length; i += 4) expect(data[i]).toBe(255);
  });

  it('leaves the backdrop alone outside the disc for every mode', () => {
    const normal = renderBlendModeSwatch('normal', 24, 16);
    for (const m of IMAGE_BLEND_MODES) {
      const data = renderBlendModeSwatch(m.id, 24, 16);
      expect(px(data, 24, 0, 0)).toEqual(px(normal, 24, 0, 0));
    }
  });

  it('shows the disc as is in Normal, darker in Multiply and lighter in Screen', () => {
    const lum = (mode: BlendMode) => {
      const d = renderBlendModeSwatch(mode, 24, 16);
      const [r, g, b] = px(d, 24, 12, 8);
      return r + g + b;
    };
    expect(lum('multiply')).toBeLessThan(lum('normal'));
    expect(lum('screen')).toBeGreaterThan(lum('normal'));
  });

  it('draws different pictures for different modes', () => {
    const key = (mode: BlendMode) => Array.from(renderBlendModeSwatch(mode, 16, 12)).join(',');
    const pictures = new Set(['normal', 'multiply', 'screen', 'difference', 'hue', 'watercolor', 'pigment'].map((m) => key(m as BlendMode)));
    expect(pictures.size).toBe(7);
  });

  it('clamps a zero or fractional size to at least one pixel', () => {
    expect(renderBlendModeSwatch('normal', 0, 2.7).length).toBe(1 * 2 * 4);
  });
});
