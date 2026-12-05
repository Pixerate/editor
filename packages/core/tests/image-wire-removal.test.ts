import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import { readRegion } from '../src/raster/surface';
import {
  DEFAULT_WIRE_REMOVAL,
  ImageEditorController,
  PaintGesture,
  applyWirePath,
  createImageEditorToolProvider,
  handlePaintShortcut,
  imagePlaybackPanel,
  imageToolCanvasMode,
  imageToolGroup,
  imageToolLabel,
  wirePathLabel,
  type PixelLayer,
  normalizeWireRemoval,
  removeWireOrScratchPixels,
  simplifyPolyline,
  type ImagePoint,
  type WireRemovalSettings,
} from '../src/image-editor';

const W = 160;
const H = 120;

/** Deterministic Gaussian-ish grain (sum of uniforms) from a seeded LCG. */
function grainField(seed: number, sigma: number): Float64Array {
  let s = seed >>> 0;
  const next = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
  const out = new Float64Array(W * H);
  for (let i = 0; i < out.length; i++) out[i] = (next() + next() + next() + next() - 2) * sigma * Math.sqrt(3);
  return out;
}

/** A diagonal gradient (two colours) with grain: the clean plate. */
function cleanImage(sigma = 4): Float64Array {
  const g = grainField(7, sigma);
  const out = new Float64Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      out[i * 4] = 40 + x * 0.9 + g[i];
      out[i * 4 + 1] = 70 + y * 0.8 + g[i];
      out[i * 4 + 2] = 160 - x * 0.3 + y * 0.2 + g[i];
      out[i * 4 + 3] = 255;
    }
  }
  return out.map((v) => Math.round(Math.min(255, Math.max(0, v))));
}

const distToSegment = (px: number, py: number, a: ImagePoint, b: ImagePoint) => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - (a.x + dx * t), py - (a.y + dy * t));
};
const distToPath = (px: number, py: number, pts: ImagePoint[]) => {
  let d = Infinity;
  for (let i = 1; i < pts.length; i++) d = Math.min(d, distToSegment(px, py, pts[i - 1], pts[i]));
  return d;
};

/** Past either end of the path (along its first or last segment): the line has flat ends. */
const pastEnds = (px: number, py: number, pts: ImagePoint[]) => {
  const [a, b] = [pts[0], pts[1]];
  const [c, d] = [pts[pts.length - 2], pts[pts.length - 1]];
  return (px - a.x) * (b.x - a.x) + (py - a.y) * (b.y - a.y) < 0 || (px - d.x) * (d.x - c.x) + (py - d.y) * (d.y - c.y) > 0;
};

/** The clean image with a dark line of `thickness` px drawn along `pts`. */
function withLine(clean: Float64Array, pts: ImagePoint[], thickness: number): Float64Array {
  const out = clean.slice();
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (distToPath(x + 0.5, y + 0.5, pts) <= thickness / 2 && !pastEnds(x + 0.5, y + 0.5, pts)) out.set([20, 22, 25, 255], (y * W + x) * 4);
    }
  }
  return out;
}

function run(img: Float64Array, pts: ImagePoint[], settings: Partial<WireRemovalSettings> = {}, extra: { coverage?: (x: number, y: number) => number; seed?: number } = {}) {
  const s = normalizeWireRemoval(settings);
  const reader = (x: number, y: number, out: Float64Array) => {
    const i = (y * W + x) * 4;
    out[0] = img[i];
    out[1] = img[i + 1];
    out[2] = img[i + 2];
    out[3] = img[i + 3];
  };
  const res = removeWireOrScratchPixels({ ...s, points: pts, canvasWidth: W, canvasHeight: H, sample: reader, base: reader, coverage: extra.coverage, seed: extra.seed });
  const out = img.slice();
  for (let k = 0; k < res.count; k++) for (let c = 0; c < 4; c++) out[(res.ys[k] * W + res.xs[k]) * 4 + c] = res.rgba[k * 4 + c];
  return { res, out };
}

/** Mean absolute error (RGB) against `ref` over pixels where `inside` holds. */
function mae(a: Float64Array, ref: Float64Array, inside: (x: number, y: number) => boolean): number {
  let sum = 0;
  let n = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!inside(x, y)) continue;
    const i = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) sum += Math.abs(a[i + c] - ref[i + c]);
    n += 3;
  }
  return sum / n;
}

/** Variance of the high-pass (pixel minus the clean image's smooth gradient) in the green channel. */
function grainVariance(img: Float64Array, inside: (x: number, y: number) => boolean): number {
  const vals: number[] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (inside(x, y)) vals.push(img[(y * W + x) * 4 + 1] - (70 + y * 0.8));
  const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
  return vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;
}

const STRAIGHT: ImagePoint[] = [{ x: 10, y: 30 }, { x: 150, y: 95 }];
const ZIGZAG: ImagePoint[] = [{ x: 8, y: 20 }, { x: 60, y: 70 }, { x: 100, y: 30 }, { x: 152, y: 90 }];
const CURVE: ImagePoint[] = Array.from({ length: 41 }, (_, i) => ({ x: 12 + i * 3.4, y: 60 + 35 * Math.sin(i / 7) }));

describe('removeWireOrScratchPixels', () => {
  for (const [name, pts] of [['straight', STRAIGHT], ['multi-segment', ZIGZAG], ['curved', CURVE]] as const) {
    for (const blendMode of ['cross-fade', 'edge-blend'] as const) {
      it(`restores a ${name} 3 px line on a grainy gradient (${blendMode})`, () => {
        const clean = cleanImage(4);
        const dirty = withLine(clean, pts, 3);
        const { res, out } = run(dirty, pts, { width: 3, distance: 5, blendMode });
        const corridor = (x: number, y: number) => distToPath(x + 0.5, y + 0.5, pts) <= 2.5;
        const lineError = mae(dirty, clean, corridor);
        const fixedError = mae(out, clean, corridor);
        expect(lineError).toBeGreaterThan(40);
        // What is left is grain against grain (two independent fields of sigma 4: about 4.5 levels).
        expect(fixedError).toBeLessThan(lineError * 0.15);
        expect(fixedError).toBeLessThan(8);
        // Grain in the corridor is close to the grain around it.
        const around = (x: number, y: number) => {
          const d = distToPath(x + 0.5, y + 0.5, pts);
          return d > 5 && d < 12;
        };
        const ratio = grainVariance(out, corridor) / grainVariance(clean, around);
        expect(ratio).toBeGreaterThan(0.6);
        expect(ratio).toBeLessThan(1.5);
        // Nothing outside the corridor changed.
        for (let k = 0; k < res.count; k++) expect(distToPath(res.xs[k] + 0.5, res.ys[k] + 0.5, pts)).toBeLessThanOrEqual(3.5 + 1e-9);
        expect(res.count).toBeGreaterThan(0);
        expect(res.bounds).not.toBeNull();
      });
    }
  }

  it('keeps a gradient across the path without grain (cross-fade is exact on a linear ramp)', () => {
    const clean = cleanImage(0);
    const pts: ImagePoint[] = [{ x: 0, y: 60 }, { x: 160, y: 60 }];
    const dirty = withLine(clean, pts, 2);
    const { out } = run(dirty, pts, { width: 2, distance: 4 });
    expect(mae(out, clean, (x, y) => y >= 57 && y <= 62 && x > 10 && x < 150)).toBeLessThan(1.2);
  });

  it('adds no grain to a clean image and none when noise is 0', () => {
    const clean = cleanImage(0);
    const dirty = withLine(clean, STRAIGHT, 3);
    const a = run(dirty, STRAIGHT, { noise: 1, noiseThreshold: 1 });
    const corridor = (x: number, y: number) => distToPath(x + 0.5, y + 0.5, STRAIGHT) <= 2;
    expect(a.res.grain).toBeLessThan(1);
    expect(grainVariance(a.out, corridor)).toBeLessThan(2);
    const grainy = withLine(cleanImage(4), STRAIGHT, 3);
    const none = run(grainy, STRAIGHT, { noise: 0 });
    const some = run(grainy, STRAIGHT, { noise: 1 });
    expect(grainVariance(none.out, corridor)).toBeLessThan(grainVariance(some.out, corridor) / 2);
    // A threshold above the grain turns it off too.
    const gated = run(grainy, STRAIGHT, { noise: 1, noiseThreshold: 30 });
    expect(grainVariance(gated.out, corridor)).toBeLessThan(grainVariance(some.out, corridor) / 2);
  });

  it('is deterministic for a seed', () => {
    const dirty = withLine(cleanImage(4), ZIGZAG, 3);
    const a = run(dirty, ZIGZAG, {}, { seed: 5 });
    const b = run(dirty, ZIGZAG, {}, { seed: 5 });
    expect(Array.from(a.res.rgba)).toEqual(Array.from(b.res.rgba));
  });

  it('edge-blend keeps a sharp edge the wire runs along; cross-fade blurs it', () => {
    // Top half dark, bottom half light, the wire on the boundary.
    const clean = new Float64Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) clean.set(y < 60 ? [40, 40, 40, 255] : [220, 220, 220, 255], (y * W + x) * 4);
    const pts: ImagePoint[] = [{ x: 0, y: 60 }, { x: 160, y: 60 }];
    const dirty = withLine(clean, pts, 3);
    const edge = run(dirty, pts, { width: 3, blendMode: 'edge-blend' });
    const fade = run(dirty, pts, { width: 3, blendMode: 'cross-fade' });
    const band = (x: number, y: number) => y >= 57 && y <= 62 && x > 10 && x < 150;
    expect(mae(edge.out, clean, band)).toBeLessThan(mae(fade.out, clean, band));
  });

  it('respects the selection coverage', () => {
    const clean = cleanImage(2);
    const dirty = withLine(clean, STRAIGHT, 3);
    const { res } = run(dirty, STRAIGHT, {}, { coverage: (x) => (x < 80 ? 1 : 0) });
    expect(res.count).toBeGreaterThan(0);
    for (let k = 0; k < res.count; k++) expect(res.xs[k]).toBeLessThan(80);
  });

  it('changes nothing with fewer than two distinct points', () => {
    const img = cleanImage(2);
    expect(run(img, [{ x: 5, y: 5 }, { x: 5, y: 5 }]).res.count).toBe(0);
  });
});

describe('wire removal settings', () => {
  it('validates ranges and the blend mode', () => {
    expect(normalizeWireRemoval({})).toEqual(DEFAULT_WIRE_REMOVAL);
    expect(normalizeWireRemoval({ width: 5, blendMode: 'edge-blend' })).toMatchObject({ width: 5, blendMode: 'edge-blend' });
    expect(() => normalizeWireRemoval({ width: 0 })).toThrow(/width must be a number from 0.5 to 64/);
    expect(() => normalizeWireRemoval({ noise: 3 })).toThrow(/noise must be a number from 0 to 2/);
    expect(() => normalizeWireRemoval({ blendMode: 'soft' as never })).toThrow(/cross-fade or edge-blend/);
  });

  it('simplifies a freehand path', () => {
    const pts = Array.from({ length: 50 }, (_, i) => ({ x: i, y: (i % 2) * 0.2 }));
    expect(simplifyPolyline(pts)).toEqual([{ x: 0, y: 0 }, { x: 49, y: 0.2 }]);
  });
});

// --- The controller and the agent tool ---

function editor(img: Float64Array) {
  const fake = { width: W, height: H, naturalWidth: W, naturalHeight: H } as unknown as HTMLImageElement;
  const c = new ImageEditorController({ image: fake });
  const px = { width: W, height: H, data: Uint8ClampedArray.from(img) };
  c.setSamplePixels(px);
  const id = c.addPixelLayer({ name: 'Photo', pixels: px });
  const registry = new ToolRegistry();
  registry.register(createImageEditorToolProvider(c));
  return { c, id, registry };
}
const layerPixels = (c: ImageEditorController, id: string) => {
  const l = c.getLayer(id) as PixelLayer;
  return readRegion(l.surface, { x: -l.offset.x, y: -l.offset.y, width: W, height: H });
};
const errorText = (res: { content?: unknown[] }) => String((res.content?.[0] as { text?: string })?.text);

describe('remove_wire_or_scratch tool', () => {
  it('removes the line in one undo step and reports what changed', async () => {
    const clean = cleanImage(3);
    const dirty = withLine(clean, ZIGZAG, 3);
    const { c, id, registry } = editor(dirty);
    const undoBefore = c.canUndo;
    const before = layerPixels(c, id);
    const res = await registry.callTool('remove_wire_or_scratch', { points: ZIGZAG, width: 3, blendMode: 'edge-blend' });
    expect(res.isError).toBeFalsy();
    const out = res.structuredContent as { layerId: string; bounds: { x: number; y: number; width: number; height: number }; changedPixels: number; length: number };
    expect(out).toMatchObject({ layerId: id, changedPixels: expect.any(Number), settings: { width: 3, blendMode: 'edge-blend' }, sample: 'current' });
    expect(out.changedPixels).toBeGreaterThan(300);
    expect(out.length).toBeGreaterThan(150);
    // The bounds hold every changed pixel, and the count matches.
    const after = layerPixels(c, id);
    let changed = 0;
    for (let i = 0; i < W * H; i++) {
      if ([0, 1, 2, 3].some((k) => after[i * 4 + k] !== before[i * 4 + k])) {
        changed++;
        const x = i % W;
        const y = Math.floor(i / W);
        expect(x >= out.bounds.x && x < out.bounds.x + out.bounds.width && y >= out.bounds.y && y < out.bounds.y + out.bounds.height).toBe(true);
      }
    }
    expect(changed).toBe(out.changedPixels);
    const corridor = (x: number, y: number) => distToPath(x + 0.5, y + 0.5, ZIGZAG) <= 2.5 && !pastEnds(x + 0.5, y + 0.5, ZIGZAG);
    expect(mae(Float64Array.from(after), clean, corridor)).toBeLessThan(mae(dirty, clean, corridor) * 0.15);
    // One undo step brings the line back.
    c.undo();
    expect(Array.from(layerPixels(c, id))).toEqual(Array.from(before));
    expect(c.canUndo).toBe(undoBefore);
  });

  it('refuses bad input before changing anything', async () => {
    const { c, id, registry } = editor(withLine(cleanImage(2), STRAIGHT, 3));
    const before = layerPixels(c, id);
    for (const [args, pattern] of [
      [{ points: [{ x: 5, y: 5 }] }, /Invalid arguments|fewer/],
      [{ points: [{ x: 5, y: 5 }, { x: 500, y: 5 }] }, /points\[1\] \(500, 5\) is outside the 160 × 120 canvas/],
      [{ points: [{ x: 5, y: 5 }, { x: 5.2, y: 5.2 }] }, /at least 1 px/],
      [{ points: STRAIGHT, width: 0 }, /Invalid arguments|minimum/],
      [{ points: STRAIGHT, width: 100 }, /Invalid arguments|maximum/],
      [{ points: STRAIGHT, blendMode: 'soft' }, /Invalid arguments|enum/],
      [{ points: STRAIGHT, noise: -1 }, /Invalid arguments|minimum/],
      [{ points: STRAIGHT, layerId: 'nope' }, /Unknown layer "nope"/],
      [{ points: STRAIGHT, brush: { size: 3 } }, /Invalid arguments|additional/],
    ] as const) {
      const res = await registry.callTool('remove_wire_or_scratch', args as never);
      expect(res.isError, JSON.stringify(args)).toBe(true);
      expect(errorText(res)).toMatch(pattern);
    }
    // A locked layer says why.
    c.setLayerProperties(id, { locks: { pixels: true } });
    const locked = await registry.callTool('remove_wire_or_scratch', { points: STRAIGHT });
    expect(locked.isError).toBe(true);
    expect(errorText(locked)).toMatch(/lock/i);
    expect(Array.from(layerPixels(c, id))).toEqual(Array.from(before));
  });

  it('retouches onto an empty layer above with sample current-below, and refuses current there', async () => {
    const clean = cleanImage(2);
    const { c, id, registry } = editor(withLine(clean, STRAIGHT, 3));
    const before = layerPixels(c, id);
    const retouch = c.addPixelLayer({ name: 'Retouch' });
    const refused = await registry.callTool('remove_wire_or_scratch', { points: STRAIGHT, layerId: retouch });
    expect(refused.isError).toBe(true);
    expect(errorText(refused)).toMatch(/transparent around the path.*current-below/);
    const res = await registry.callTool('remove_wire_or_scratch', { points: STRAIGHT, layerId: retouch, sample: 'current-below' });
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({ layerId: retouch, sample: 'current-below' });
    expect(Array.from(layerPixels(c, id))).toEqual(Array.from(before));
    const patch = layerPixels(c, retouch);
    // The patch is opaque on the line and empty away from it (the line passes (80, 62.5)).
    expect(patch[(62 * W + 80) * 4 + 3]).toBe(255);
    expect(patch[(10 * W + 140) * 4 + 3]).toBe(0);
  });

  it('keeps to the selection and keeps alpha on a transparency-locked layer', async () => {
    const { c, id, registry } = editor(withLine(cleanImage(2), STRAIGHT, 3));
    c.selectRect({ x: 0, y: 0, width: 80, height: H });
    const res = await registry.callTool('remove_wire_or_scratch', { points: STRAIGHT });
    const out = res.structuredContent as { bounds: { x: number; width: number } };
    expect(out.bounds.x + out.bounds.width).toBeLessThanOrEqual(80);
    c.setLayerProperties(id, { locks: { transparency: true } });
    c.selectRect({ x: 0, y: 0, width: W, height: H });
    const locked = await registry.callTool('remove_wire_or_scratch', { points: STRAIGHT });
    expect(locked.isError).toBeFalsy();
    const px = layerPixels(c, id);
    for (let i = 3; i < px.length; i += 4) expect(px[i]).toBe(255);
  });

  it('the pending path applies with the tool options and clears', () => {
    const { c, id } = editor(withLine(cleanImage(2), STRAIGHT, 3));
    expect(() => c.applyWirePath()).toThrow(/at least two points/);
    c.setWireRemovalOptions({ width: 4, blendMode: 'edge-blend' });
    expect(() => c.setWireRemovalOptions({ distance: 0 })).toThrow(/distance must be a number from 1 to 64/);
    c.addWirePoint(STRAIGHT[0]);
    c.addWirePoint({ x: 11, y: 30.5 }, 2); // closer than the spacing: dropped
    c.addWirePoint(STRAIGHT[1]);
    expect(c.getWirePath()).toHaveLength(2);
    const res = c.applyWirePath();
    expect(res).toMatchObject({ layerId: id, settings: { width: 4, blendMode: 'edge-blend' } });
    expect(c.getWirePath()).toEqual([]);
  });

  it('refuses 16-bit documents for now', async () => {
    const { c, registry } = editor(withLine(cleanImage(2), STRAIGHT, 3));
    c.setBitDepth(16);
    const res = await registry.callTool('remove_wire_or_scratch', { points: STRAIGHT });
    expect(res.isError).toBe(true);
    expect(errorText(res)).toMatch(/8-bit documents/);
  });
});

describe('Wire / Scratch tool UI model', () => {
  it('is a Fix tool in the Retouch group, drawn in paint mode', () => {
    expect(imageToolGroup('wire').id).toBe('retouch');
    expect(imageToolCanvasMode('wire')).toBe('paint');
    expect(imageToolLabel('wire')).toBe('Wire / Scratch');
    expect(imagePlaybackPanel('remove_wire_or_scratch')).toBe('paint');
  });

  it('clicks and drags build the path; Backspace, Escape and Enter edit and apply it', () => {
    const { c } = editor(withLine(cleanImage(2), STRAIGHT, 3));
    c.setTool('wire');
    const g = new PaintGesture(c);
    expect(g.down({ x: 10, y: 30, pressure: 1 })).toBeNull();
    g.moveTo([{ x: 10.5, y: 30.2, pressure: 1 }, { x: 40, y: 44, pressure: 1 }]);
    g.up();
    g.down({ x: 150, y: 95, pressure: 1 });
    g.up();
    expect(c.getWirePath()).toHaveLength(3);
    expect(wirePathLabel(c)).toMatch(/3 points/);
    expect(handlePaintShortcut(c, { key: 'Backspace' })).toBe(true);
    expect(c.getWirePath()).toHaveLength(2);
    const undoable = c.canUndo;
    expect(handlePaintShortcut(c, { key: 'Enter' })).toBe(true);
    expect(c.getWirePath()).toEqual([]);
    expect(c.canUndo || !undoable).toBe(true);
    c.addWirePoint({ x: 3, y: 3 });
    expect(handlePaintShortcut(c, { key: 'Escape' })).toBe(true);
    expect(c.getWirePath()).toEqual([]);
    // A one-point path reports why it cannot apply.
    c.addWirePoint({ x: 3, y: 3 });
    expect(applyWirePath(c)).toMatch(/at least two points/);
    expect(c.wireRemovalError).toMatch(/at least two points/);
  });
});
