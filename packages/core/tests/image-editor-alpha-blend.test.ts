import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import {
  BLEND_MODES,
  IMAGE_BLEND_MODES,
  IMAGE_ONLY_BLEND_MODES,
  ImageEditorController,
  LayerCompositor,
  additiveMixRefusal,
  applyAdjustmentLayers,
  applyAdjustmentLayersFloat,
  blendChannel,
  blendPixel,
  blendTile,
  compositeDeep,
  createAdjustmentLayer,
  createImageEditorToolProvider,
  deserializeLayers,
  exportPsd,
  isBlendMode,
  isImageBlendMode,
  serializeLayers,
  setLayerProperties,
  standardBlendMode,
  solveAspectCrop,
  surfaceFromPixels,
  type AdjustmentLayer,
  type AdjustmentLayerNode,
  type GroupLayer,
  type ImageLayer,
  type PixelLayer,
} from '../src/image-editor';
import { additiveMixPixel } from '../src/raster/compositor';

const W = 8;
const H = 4;
const sources = { width: W, height: H };
const full = { x: 0, y: 0, width: W, height: H };

/** One colour at alpha `a` (0..255) over the whole canvas. */
function solid(rgba: [number, number, number, number], w = W, h = H): Uint8ClampedArray {
  const d = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < d.length; i += 4) d.set(rgba, i);
  return d;
}

function pixelLayer(id: string, data: Uint8ClampedArray, extra: Partial<PixelLayer> = {}): PixelLayer {
  return { type: 'pixel', id, name: id, visible: true, opacity: 1, blend: 'normal', surface: surfaceFromPixels({ width: W, height: H, data }, 4), offset: { x: 0, y: 0 }, ...extra };
}

function adjustmentNode(layer: AdjustmentLayer): AdjustmentLayerNode {
  return { type: 'adjustment', id: layer.id, name: layer.id, visible: true, opacity: layer.opacity ?? 1, blend: layer.blend ?? 'normal', kind: layer.kind, params: layer.params } as AdjustmentLayerNode;
}

/** A non-linear S curve on the master and a lift on red only: a per-channel tone LUT. */
const sCurve = (): AdjustmentLayer =>
  createAdjustmentLayer('curves', {
    master: [
      { input: 0, output: 0 },
      { input: 64, output: 30 },
      { input: 190, output: 230 },
      { input: 255, output: 255 },
    ],
    red: [
      { input: 0, output: 0 },
      { input: 100, output: 160 },
      { input: 255, output: 255 },
    ],
  });
const levels = (): AdjustmentLayer => createAdjustmentLayer('levels', { master: { inBlack: 20, inWhite: 230, gamma: 1.6, outBlack: 0, outWhite: 255 } });
const hueSat = (): AdjustmentLayer => createAdjustmentLayer('hueSaturation', { hue: 40, saturation: 30, lightness: 0 });

/** An anti-aliased edge: one colour at falling alpha, as a row of pixels. */
const EDGE_ALPHAS = [255, 224, 160, 96, 32, 8, 1, 0];
function edgeRow(rgb: [number, number, number]): Uint8ClampedArray {
  const d = new Uint8ClampedArray(EDGE_ALPHAS.length * 4);
  EDGE_ALPHAS.forEach((a, i) => d.set([...rgb, a], i * 4));
  return d;
}

describe('adjustments on semi-transparent pixels (#652)', () => {
  // The image editor stores straight (un-premultiplied) RGBA everywhere, so a curve, levels or
  // hue change on an edge pixel sees the same colour as on an opaque one: no fringe.
  const colours: Array<[number, number, number]> = [
    [200, 90, 40],
    [30, 160, 220],
    [120, 120, 120],
  ];

  for (const make of [sCurve, levels, hueSat]) {
    it(`${make().kind}: every partial alpha gets exactly the opaque result, alpha untouched (8-bit)`, () => {
      for (const rgb of colours) {
        const row = edgeRow(rgb);
        applyAdjustmentLayers({ data: row }, [make()]);
        const opaque = row.slice(0, 3);
        for (let i = 1; i < EDGE_ALPHAS.length - 1; i++) {
          expect([...row.slice(i * 4, i * 4 + 3)]).toEqual([...opaque]);
          expect(row[i * 4 + 3]).toBe(EDGE_ALPHAS[i]);
        }
        // Fully transparent pixels are left alone.
        expect([...row.slice(-4)]).toEqual([...rgb, 0]);
      }
    });

    it(`${make().kind}: channel ratios at partial alpha match the opaque result in float`, () => {
      const rgb = colours[0];
      const f = new Float32Array(EDGE_ALPHAS.length * 4);
      EDGE_ALPHAS.forEach((a, i) => f.set([rgb[0] / 255, rgb[1] / 255, rgb[2] / 255, a / 255], i * 4));
      applyAdjustmentLayersFloat(f, [make()]);
      for (let i = 1; i < EDGE_ALPHAS.length - 1; i++) {
        for (let c = 0; c < 3; c++) expect(f[i * 4 + c]).toBe(f[c]);
      }
    });
  }

  it('through the compositor, at 8, 16 and 32 bits, over transparency and clipped to a soft-edged layer', () => {
    const rgb: [number, number, number] = [200, 90, 40];
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) data.set(edgeRow(rgb), y * W * 4);
    const art = pixelLayer('art', data);
    const curve = adjustmentNode({ ...sCurve(), id: 'curve' });
    const stacks: ImageLayer[][] = [
      [art, curve],
      [art, { ...curve, clipped: true }],
      [{ type: 'group', id: 'g', name: 'g', visible: true, opacity: 1, blend: 'normal', children: [art, curve] } as GroupLayer],
    ];
    for (const layers of stacks) {
      const out = new LayerCompositor().composite(layers, full, sources);
      for (let i = 1; i < EDGE_ALPHAS.length - 1; i++) {
        expect([...out.slice(i * 4, i * 4 + 3)]).toEqual([...out.slice(0, 3)]);
        expect(out[i * 4 + 3]).toBe(EDGE_ALPHAS[i]);
      }
      for (const depth of [16, 32] as const) {
        const deep = compositeDeep(layers, full, sources, depth);
        for (let i = 1; i < EDGE_ALPHAS.length - 1; i++) {
          for (let c = 0; c < 3; c++) expect(Math.abs(deep[i * 4 + c] - deep[c])).toBeLessThan(1e-6);
        }
      }
    }
  });
});

describe('pass-through group opacity mixes in premultiplied alpha (#652)', () => {
  // Where a fringe really occurred: a pass-through group with opacity < 1 mixed the before and
  // after composites per channel in straight alpha, so content over transparency faded toward
  // black (red at half opacity came out as dark red).
  const group = (children: ImageLayer[], opacity: number): GroupLayer => ({ type: 'group', id: 'g', name: 'g', visible: true, opacity, blend: 'pass-through', children });

  it('a red layer in a half-opaque pass-through group over transparency stays red at half alpha', () => {
    const red = pixelLayer('red', solid([255, 0, 0, 255]));
    const out = new LayerCompositor().composite([group([red], 0.5)], full, sources);
    expect([...out.slice(0, 4)]).toEqual([255, 0, 0, 128]);
    // The same as an isolated group at half opacity (the content is plain normal).
    const isolated = new LayerCompositor().composite([{ ...group([red], 0.5), blend: 'normal' }], full, sources);
    expect([...out.slice(0, 4)]).toEqual([...isolated.slice(0, 4)]);
  });

  it('an anti-aliased edge over a semi-transparent backdrop keeps its hue', () => {
    const backdrop = pixelLayer('bd', solid([0, 0, 255, 64]));
    const data = new Uint8ClampedArray(W * H * 4);
    for (let y = 0; y < H; y++) data.set(edgeRow([255, 200, 0]), y * W * 4);
    const out = new LayerCompositor().composite([backdrop, group([pixelLayer('edge', data)], 0.6)], full, sources);
    // Reference: the premultiplied mix of before (the backdrop) and after (edge over backdrop).
    const before = new LayerCompositor().composite([backdrop], full, sources);
    const after = new LayerCompositor().composite([backdrop, pixelLayer('edge', data)], full, sources);
    for (let i = 0; i < EDGE_ALPHAS.length; i++) {
      const p = i * 4;
      const a = before[p + 3] + (after[p + 3] - before[p + 3]) * 0.6;
      expect(Math.abs(out[p + 3] - a)).toBeLessThanOrEqual(0.5);
      for (let c = 0; c < 3; c++) {
        const want = (before[p + c] * before[p + 3] + (after[p + c] * after[p + 3] - before[p + c] * before[p + 3]) * 0.6) / a;
        expect(Math.abs(out[p + c] - want)).toBeLessThanOrEqual(0.5);
      }
    }
  });

  it('the 16- and 32-bit compositors agree', () => {
    const red = pixelLayer('red', solid([255, 0, 0, 255]));
    for (const depth of [16, 32] as const) {
      const deep = compositeDeep([group([red], 0.5)], full, sources, depth);
      expect(deep[0]).toBeCloseTo(1, 6);
      expect(deep[1]).toBeCloseTo(0, 6);
      expect(deep[3]).toBeCloseTo(0.5, 6);
    }
  });

  it('over an opaque backdrop (alpha unchanged) the result is the straight mix, as before', () => {
    const bg = pixelLayer('bg', solid([40, 80, 120, 255]));
    const top = pixelLayer('top', solid([250, 10, 10, 255]), { blend: 'multiply' });
    const out = new LayerCompositor().composite([bg, group([top], 0.25)], full, sources);
    const after = new LayerCompositor().composite([bg, top], full, sources);
    for (let c = 0; c < 4; c++) expect(out[c]).toBe(Math.round([40, 80, 120, 255][c] + (after[c] - [40, 80, 120, 255][c]) * 0.25));
  });
});

describe('hypotenuse and geometric blend modes (#652)', () => {
  it('are image-only: in IMAGE_BLEND_MODES, not in the shared BLEND_MODES paint and brushes use', () => {
    expect(IMAGE_ONLY_BLEND_MODES.map((m) => m.id)).toEqual(['hypotenuse', 'geometric']);
    expect(IMAGE_BLEND_MODES.map((m) => m.id)).toEqual([...BLEND_MODES.map((m) => m.id), 'hypotenuse', 'geometric']);
    expect(isBlendMode('hypotenuse')).toBe(false);
    expect(isImageBlendMode('hypotenuse')).toBe(true);
    expect(isImageBlendMode('geometric')).toBe(true);
    expect(isImageBlendMode('nope')).toBe(false);
    expect(standardBlendMode('hypotenuse')).toBe('screen');
    expect(standardBlendMode('geometric')).toBe('darken');
  });

  it('hypotenuse is sqrt(Cb² + Cs²), clamped to 1', () => {
    expect(blendChannel('hypotenuse', 0, 0)).toBe(0);
    expect(blendChannel('hypotenuse', 1, 0)).toBe(1);
    expect(blendChannel('hypotenuse', 0, 1)).toBe(1);
    expect(blendChannel('hypotenuse', 1, 1)).toBe(1);
    expect(blendChannel('hypotenuse', 0.3, 0.4)).toBeCloseTo(0.5, 12);
    expect(blendChannel('hypotenuse', 0.5, 0)).toBe(0.5);
  });

  it('geometric is the harmonic mean 2·Cb·Cs / (Cb + Cs), 0 when both are 0', () => {
    expect(blendChannel('geometric', 0, 0)).toBe(0);
    expect(blendChannel('geometric', 1, 1)).toBe(1);
    expect(blendChannel('geometric', 0, 1)).toBe(0);
    expect(blendChannel('geometric', 1, 0)).toBe(0);
    expect(blendChannel('geometric', 0.5, 1)).toBeCloseTo(2 / 3, 12);
    expect(blendChannel('geometric', 0.4, 0.4)).toBeCloseTo(0.4, 12);
  });

  it('the 8-bit compositor, blendPixel and the deep compositor agree', () => {
    const bg = solid([200, 60, 0, 255]);
    const top = solid([100, 180, 255, 160]);
    for (const mode of ['hypotenuse', 'geometric'] as const) {
      const tile = new Uint8ClampedArray(bg);
      blendTile(tile, top, mode, 1, null);
      const ref = blendPixel(mode, [200 / 255, 60 / 255, 0, 1], [100 / 255, 180 / 255, 1, 160 / 255]);
      for (let c = 0; c < 4; c++) expect(Math.abs(tile[c] - ref[c] * 255)).toBeLessThanOrEqual(0.5);
      const layers = [pixelLayer('bg', bg), pixelLayer('top', top, { blend: mode })];
      const out = new LayerCompositor().composite(layers, full, sources);
      expect([...out.slice(0, 4)]).toEqual([...tile.slice(0, 4)]);
      const deep = compositeDeep(layers, full, sources, 16);
      for (let c = 0; c < 4; c++) expect(Math.abs(deep[c] * 255 - out[c])).toBeLessThanOrEqual(1);
    }
  });

  it('adjustment layers accept them too', () => {
    const row = solid([100, 100, 100, 255], 1, 1);
    applyAdjustmentLayers({ data: row }, [{ ...createAdjustmentLayer('invert'), blend: 'geometric' }]);
    // invert of 100 is 155; harmonic mean of 100/255 and 155/255.
    const want = Math.round(((2 * (100 / 255) * (155 / 255)) / (255 / 255)) * 255);
    expect(row[0]).toBe(want);
  });
});

describe('additiveMix (#652)', () => {
  it('additiveMixPixel: 1 is the W3C composite, 0 adds, between them the backdrop keeps 1 − αs·mix', () => {
    const out = [0, 0, 0, 0];
    const cb = [0.2, 0.4, 0.6];
    const cs = [0.5, 0.3, 0.1];
    additiveMixPixel(cb, 1, cs, 0.5, cs, 1, out);
    const ref = blendPixel('normal', [...cb, 1], [...cs, 0.5]);
    for (let c = 0; c < 4; c++) expect(out[c]).toBeCloseTo(ref[c], 12);
    additiveMixPixel(cb, 1, cs, 0.5, cs, 0, out);
    expect(out.slice(0, 3)).toEqual([0.2 + 0.25, 0.4 + 0.15, 0.6 + 0.05].map((v) => expect.closeTo(v, 12)));
    expect(out[3]).toBe(1);
    additiveMixPixel(cb, 1, cs, 0.5, cs, 0.5, out);
    // Backdrop keeps 1 − 0.5·0.5 = 0.75.
    expect(out[0]).toBeCloseTo(0.75 * 0.2 + 0.5 * 0.5, 12);
    // Over a transparent backdrop the mix changes nothing.
    additiveMixPixel([0, 0, 0], 0, cs, 0.5, cs, 0, out);
    expect(out).toEqual([0.5, 0.3, 0.1, 0.5].map((v) => expect.closeTo(v, 12)));
    // Alphas that sum past 1 clamp alpha and keep the added light.
    additiveMixPixel([0.4, 0.4, 0.4], 0.8, [0.4, 0.4, 0.4], 0.6, [0.4, 0.4, 0.4], 0, out);
    expect(out[3]).toBe(1);
    expect(out[0]).toBeCloseTo(0.4 * 0.6 * 0.2 + 0.4 * 0.8 + 0.4 * 0.6 * 0.8, 12);
  });

  it('blendTile: mix 1 is byte for byte the ordinary composite; mix 0 is additive and clamps', () => {
    const bg = solid([100, 50, 200, 255]);
    const top = solid([200, 100, 80, 128]);
    for (const mode of ['normal', 'screen', 'multiply', 'hypotenuse'] as const) {
      const a = new Uint8ClampedArray(bg);
      const b = new Uint8ClampedArray(bg);
      blendTile(a, top, mode, 0.8, null);
      blendTile(b, top, mode, 0.8, null, 1);
      expect(b).toEqual(a);
    }
    const add = new Uint8ClampedArray(bg);
    blendTile(add, top, 'normal', 1, null, 0);
    const as = 128 / 255;
    expect([...add.slice(0, 4)]).toEqual([Math.min(255, Math.round(100 + 200 * as)), Math.round(50 + 100 * as), Math.min(255, Math.round(200 + 80 * as)), 255]);
    // Between: brighter than over, darker than add.
    const half = new Uint8ClampedArray(bg);
    blendTile(half, top, 'normal', 1, null, 0.5);
    const over = new Uint8ClampedArray(bg);
    blendTile(over, top, 'normal', 1, null);
    expect(half[0]).toBeGreaterThan(over[0]);
    expect(half[0]).toBeLessThan(add[0]);
  });

  it('the compositor applies a layer\'s additiveMix, in groups and clipped, and the deep compositor agrees', () => {
    const bg = pixelLayer('bg', solid([60, 60, 60, 255]));
    const glow = pixelLayer('glow', solid([200, 120, 40, 128]));
    const plain = new LayerCompositor().composite([bg, glow], full, sources);
    const compositor = new LayerCompositor();
    const added = compositor.composite([bg, { ...glow, additiveMix: 0 }], full, sources);
    expect(added[0]).toBe(Math.round(60 + 200 * (128 / 255)));
    expect(added[0]).toBeGreaterThan(plain[0]);
    // The cache key includes the mix: back to 1 renders the ordinary composite again.
    expect(compositor.composite([bg, { ...glow, additiveMix: 1 }], full, sources)).toEqual(plain);
    // An isolated group with a mix.
    const g: GroupLayer = { type: 'group', id: 'g', name: 'g', visible: true, opacity: 1, blend: 'normal', additiveMix: 0, children: [glow] };
    expect(new LayerCompositor().composite([bg, g], full, sources)).toEqual(added);
    // Clipped to the background: added, keeping its alpha.
    const clipped = new LayerCompositor().composite([bg, { ...glow, clipped: true, additiveMix: 0 }], full, sources);
    expect(clipped).toEqual(added);
    for (const depth of [16, 32] as const) {
      const deep = compositeDeep([bg, { ...glow, additiveMix: 0 }], full, sources, depth);
      const enc = depth === 32 ? deep[0] : deep[0];
      expect(enc).toBeGreaterThan(depth === 32 ? 0.05 : plain[0] / 255);
    }
    const deep16 = compositeDeep([bg, { ...glow, additiveMix: 0 }], full, sources, 16);
    for (let c = 0; c < 4; c++) expect(Math.abs(deep16[c] * 255 - added[c])).toBeLessThanOrEqual(1);
  });
});

describe('additiveMix on layers: validation, storage and PSD (#652)', () => {
  const art = () => pixelLayer('art', solid([255, 255, 255, 255]));

  it('setLayerProperties validates the range and where the mix applies; 1 removes it', () => {
    let layers: ImageLayer[] = [art()];
    layers = setLayerProperties(layers, 'art', { additiveMix: 0.25 });
    expect(layers[0].additiveMix).toBe(0.25);
    layers = setLayerProperties(layers, 'art', { additiveMix: 1 });
    expect('additiveMix' in layers[0]).toBe(false);
    expect(() => setLayerProperties(layers, 'art', { additiveMix: 1.5 })).toThrow(/from 0 \(additive\) to 1/);
    expect(() => setLayerProperties(layers, 'art', { additiveMix: Number.NaN })).toThrow(/from 0/);
    const adj = adjustmentNode({ ...sCurve(), id: 'adj' });
    expect(() => setLayerProperties([art(), adj], 'adj', { additiveMix: 0 })).toThrow(/adjustment layers/);
    const through: GroupLayer = { type: 'group', id: 'g', name: 'g', visible: true, opacity: 1, blend: 'pass-through', children: [art()] };
    expect(() => setLayerProperties([through], 'g', { additiveMix: 0 })).toThrow(/pass-through/);
    // Setting an isolated blend in the same call is accepted.
    expect(setLayerProperties([through], 'g', { additiveMix: 0, blend: 'normal' })[0].additiveMix).toBe(0);
    // A group with a mix cannot go pass-through without dropping the mix.
    const mixed = setLayerProperties([through], 'g', { additiveMix: 0, blend: 'normal' });
    expect(() => setLayerProperties(mixed, 'g', { blend: 'pass-through' })).toThrow(/pass-through/);
    const withFx = { ...art(), effects: { enabled: true, items: [{ id: 'e', kind: 'drop-shadow', enabled: true }] } } as unknown as PixelLayer;
    expect(additiveMixRefusal(withFx)).toMatch(/layer effects/);
    expect(additiveMixRefusal(art())).toBeNull();
    expect(() => setLayerProperties([art()], 'art', { additiveMix: 0.5, blend: 'pigment' })).toThrow(/pigment blend mode/);
    expect(setLayerProperties([art()], 'art', { blend: 'hypotenuse' })[0].blend).toBe('hypotenuse');
  });

  it('serializes only below 1 and reads it back', () => {
    const { layers: stored, assets } = serializeLayers([{ ...art(), additiveMix: 0.4, blend: 'geometric' }, art()]);
    const raw = stored as unknown as Array<Record<string, unknown>>;
    expect(raw[0].additiveMix).toBe(0.4);
    expect(raw[0].blend).toBe('geometric');
    expect('additiveMix' in raw[1]).toBe(false);
    const back = deserializeLayers(stored, { assets, problems: [] });
    expect(back[0].additiveMix).toBe(0.4);
    expect(back[0].blend).toBe('geometric');
    expect(back[1].additiveMix).toBeUndefined();
    // A damaged value above 1 is dropped (the ordinary composite); below 0 clamps to 0.
    const odd = deserializeLayers([{ ...raw[0], id: 'x', additiveMix: 7 }, { ...raw[0], id: 'y', additiveMix: -1 }], { assets, problems: [] });
    expect(odd[0].additiveMix).toBeUndefined();
    expect(odd[1].additiveMix).toBe(0);
  });

  it('PSD export writes the nearest standard mode and warns about modes and mixes Photoshop lacks', () => {
    const layers: ImageLayer[] = [
      pixelLayer('a', solid([10, 20, 30, 255]), { name: 'Hyp', blend: 'hypotenuse' }),
      pixelLayer('b', solid([10, 20, 30, 255]), { name: 'Geo', blend: 'geometric', additiveMix: 0.5 }),
    ];
    const res = exportPsd({ width: W, height: H, layers, merged: new LayerCompositor().composite(layers, full, sources) });
    expect(res.warnings.some((w) => /no Hypotenuse blend mode; it was written as Screen \("Hyp"\)/.test(w))).toBe(true);
    expect(res.warnings.some((w) => /no Geometric blend mode; it was written as Darken \("Geo"\)/.test(w))).toBe(true);
    expect(res.warnings.some((w) => /no additive mix.*\("Geo"\)/.test(w))).toBe(true);
  });
});

describe('additiveMix and the new modes through the agent tools (#652)', () => {
  function setup() {
    const fake = { width: W, height: H, naturalWidth: W, naturalHeight: H, src: 'data:fake' } as unknown as HTMLImageElement;
    const c = new ImageEditorController({ image: fake });
    c.setSamplePixels({ width: W, height: H, data: solid([200, 200, 200, 255]) });
    const registry = new ToolRegistry();
    registry.register(createImageEditorToolProvider(c));
    (c.getState() as { layers: ImageLayer[] }).layers = [...c.getLayers(), pixelLayer('glow', solid([255, 160, 0, 128]))];
    return { c, registry };
  }

  it('set_layer_properties sets additiveMix and the new blend modes as one undo step and returns them', async () => {
    const { c, registry } = setup();
    const res = await registry.callTool('set_layer_properties', { layerId: 'glow', additiveMix: 0.3, blend: 'hypotenuse' });
    expect(res.isError).toBeFalsy();
    const out = res.structuredContent as { layer: Record<string, unknown> };
    expect(out.layer).toMatchObject({ id: 'glow', additiveMix: 0.3, blend: 'hypotenuse' });
    const list = (await registry.callTool('list_layers', {})).structuredContent as { layers: Array<Record<string, unknown>> };
    expect(list.layers.find((l) => l.id === 'glow')).toMatchObject({ additiveMix: 0.3, blend: 'hypotenuse' });
    expect(list.layers.find((l) => l.id === 'background')).not.toHaveProperty('additiveMix');
    c.undo();
    const glow = c.getLayers().find((l) => l.id === 'glow')!;
    expect(glow.additiveMix).toBeUndefined();
    expect(glow.blend).toBe('normal');
  });

  it('refuses bad values and layers the mix does not apply to, changing nothing', async () => {
    const { c, registry } = setup();
    const range = await registry.callTool('set_layer_properties', { layerId: 'glow', additiveMix: 2 });
    expect(range.isError).toBe(true);
    const adj = c.addAdjustmentLayer({ kind: 'curves' });
    const before = JSON.stringify(c.getLayers().map((l) => [l.id, l.blend, l.additiveMix ?? 1]));
    const refused = await registry.callTool('set_layer_properties', { layerId: adj, additiveMix: 0 });
    expect(refused.isError).toBe(true);
    expect(JSON.stringify(refused.content)).toMatch(/adjustment layers/);
    const badMode = await registry.callTool('set_layer_properties', { layerId: 'glow', blend: 'harmonic' });
    expect(badMode.isError).toBe(true);
    expect(JSON.stringify(c.getLayers().map((l) => [l.id, l.blend, l.additiveMix ?? 1]))).toBe(before);
  });

  it('the schema documents the formula, the range and the default', () => {
    const { registry } = setup();
    const tool = registry.getTool('set_layer_properties')!;
    const props = (tool.inputSchema as { properties: Record<string, { description: string; enum?: string[]; minimum?: number; maximum?: number }> }).properties;
    expect(props.additiveMix).toMatchObject({ minimum: 0, maximum: 1 });
    expect(props.additiveMix.description).toMatch(/default 1/);
    expect(props.blend.enum).toEqual(expect.arrayContaining(['hypotenuse', 'geometric', 'pass-through']));
    expect(props.blend.description).toMatch(/harmonic mean/);
  });
});

describe('aspect-ratio crop solver in both orientations (#652)', () => {
  // The ratio is width / height in the un-rotated source's orientation: >= 1 landscape or
  // square, < 1 portrait.
  it('no edges: the largest centred box, landscape ratio in a portrait image and portrait in landscape', () => {
    expect(solveAspectCrop(600, 800, 1.5)).toEqual({ crop: { x: 0, y: 200, width: 600, height: 400 }, solved: null });
    expect(solveAspectCrop(600, 800, 0.75)).toEqual({ crop: { x: 0, y: 0, width: 600, height: 800 }, solved: null });
    expect(solveAspectCrop(600, 800, 0.5)).toEqual({ crop: { x: 100, y: 0, width: 400, height: 800 }, solved: null });
    expect(solveAspectCrop(800, 600, 0.8)).toEqual({ crop: { x: 160, y: 0, width: 480, height: 600 }, solved: null });
  });

  it('one edge: anchored, the largest box that fits, centred along it', () => {
    // Portrait image, portrait ratio, top anchored: the width limits.
    expect(solveAspectCrop(600, 800, 0.8, { top: 50 }).crop).toEqual({ x: 0, y: 50, width: 600, height: 750 });
    // Portrait image, landscape ratio, bottom anchored.
    expect(solveAspectCrop(600, 800, 2, { bottom: 700 }).crop).toEqual({ x: 0, y: 400, width: 600, height: 300 });
    // Left anchored near the right side: the room to the right limits.
    expect(solveAspectCrop(600, 800, 0.5, { left: 400 }).crop).toEqual({ x: 400, y: 200, width: 200, height: 400 });
    // An edge at the far side leaves no room: refused, saying which edge to move.
    expect(() => solveAspectCrop(600, 800, 1, { left: 600 })).toThrow(/left at 600 leaves no room for a crop of 1: the box would be 0 x 0 px. Move the left edge/);
    expect(() => solveAspectCrop(600, 800, 1, { bottom: 0 })).toThrow(/bottom at 0 leaves no room/);
  });

  it('two or more edges: the last edge not given moves, in left, top, right, bottom order', () => {
    expect(solveAspectCrop(600, 800, 0.5, { left: 100, right: 400 })).toEqual({ crop: { x: 100, y: 0, width: 300, height: 600 }, solved: 'bottom' });
    expect(solveAspectCrop(600, 800, 1.5, { top: 100, bottom: 400 })).toEqual({ crop: { x: 0, y: 100, width: 450, height: 300 }, solved: 'right' });
    expect(solveAspectCrop(600, 800, 1, { left: 0, top: 0, right: 600, bottom: 10 })).toEqual({ crop: { x: 0, y: 0, width: 600, height: 600 }, solved: 'bottom' });
    expect(() => solveAspectCrop(600, 800, 0.25, { left: 0, right: 600 })).toThrow(/bottom edge would be at 2400, outside the 600 x 800 image/);
  });

  it('refuses ratios at or below 0 and edges outside the image', () => {
    expect(() => solveAspectCrop(600, 800, 0)).toThrow(/above 0/);
    expect(() => solveAspectCrop(600, 800, -1)).toThrow(/above 0/);
    expect(() => solveAspectCrop(600, 800, Number.NaN)).toThrow(/above 0/);
    expect(() => solveAspectCrop(600, 800, 1, { top: 900 })).toThrow(/top must be between 0 and 800/);
    expect(() => solveAspectCrop(600, 800, 1, { top: 300, bottom: 300 })).toThrow(/top \(300\) must be less than bottom/);
  });

  it('the crop presets use the same solver (with a quarter turn inverting the on-screen ratio)', () => {
    for (const ratio of [1, 16 / 9, 4 / 5, 3 / 2, 0.37]) {
      const c = new ImageEditorController(); // 800 x 600
      c.applyCropPreset(ratio);
      expect(c.getState().crop).toEqual(solveAspectCrop(800, 600, ratio).crop);
      c.setRotation(90);
      c.applyCropPreset(ratio);
      expect(c.getState().crop).toEqual(solveAspectCrop(800, 600, 1 / ratio).crop);
    }
  });
});
