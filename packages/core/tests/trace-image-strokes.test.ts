import { describe, expect, it } from 'vitest';
import { MAX_TRACE_STROKES, PaintEditorController, createPaintEditorToolProvider, splitRuns, traceField, traceStrokes } from '../src/paint-editor';
import { encodePng, bytesToBase64 } from '../src/raster/png';
import { ToolRegistry } from '../src/tools';

const tools = (c: PaintEditorController) => {
  const registry = new ToolRegistry();
  registry.register(createPaintEditorToolProvider(c));
  return async (name: string, args: Record<string, unknown>) => {
    const r = await registry.callTool(name, args);
    return { isError: !!r.isError, text: r.content?.map((x: any) => x.text).join('') ?? '', result: r.structuredContent as any };
  };
};

/** A w × h image: a blue sky over a green field, split by a sine hill, with a disc of orange sun. */
function landscape(w: number, h: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      const sun = (x - w * 0.4) ** 2 + (y - h * 0.5) ** 2 < (h * 0.18) ** 2;
      const sky = y < h * 0.36 + h * 0.08 * Math.sin(x / (w / 10));
      data[i] = sun ? 240 : sky ? 90 : 50;
      data[i + 1] = sun ? 170 : sky ? 150 : 130;
      data[i + 2] = sun ? 50 : sky ? 225 : 50;
      data[i + 3] = 255;
    }
  }
  return data;
}
const landscapePng = (w = 64, h = 48) => bytesToBase64(encodePng(w, h, landscape(w, h)));

describe('trace_image_strokes', () => {
  it('traces the tracing image into strokes that paint_strokes paints as they are', async () => {
    const c = new PaintEditorController({ width: 128, height: 96 });
    c.setTracingImage({ png: landscapePng() });
    const call = tools(c);
    const r = await call('trace_image_strokes', { spacing: 8, length: 30, step: 2, seed: 4 });
    expect(r.isError, r.text).toBe(false);
    expect(r.result).toMatchObject({ mode: 'flow', truncated: false, rect: { x: 0, y: 0, width: 128, height: 96 } });
    expect(r.result.count).toBe(r.result.strokes.length);
    expect(r.result.count).toBeGreaterThan(50);
    for (const s of r.result.strokes) {
      expect(s.color).toMatch(/^#[0-9a-f]{6}$/);
      expect(s.points.length).toBeGreaterThanOrEqual(2);
      for (const p of s.points) {
        expect(p.x).toBeGreaterThanOrEqual(0);
        expect(p.x).toBeLessThan(128);
        expect(p.pressure).toBeGreaterThanOrEqual(0);
        expect(p.pressure).toBeLessThanOrEqual(1);
      }
      // Timings increase along the stroke.
      expect(s.points.every((p: any, i: number) => i === 0 || p.t > s.points[i - 1].t)).toBe(true);
    }
    // Read-only: nothing painted, no undo step.
    expect(c.getStrokes()).toHaveLength(0);
    expect(c.getState().undoLabel).toBeNull();
    const painted = await call('paint_strokes', { brushId: 'marker', strokes: r.result.strokes });
    expect(painted.isError, painted.text).toBe(false);
    expect(painted.result.count).toBe(r.result.count);
  });

  it('gives the same strokes for the same seed, and others for another', async () => {
    const c = new PaintEditorController({ width: 128, height: 96 });
    c.setTracingImage({ png: landscapePng() });
    const call = tools(c);
    const a = await call('trace_image_strokes', { seed: 7, wobble: 0.3, hueJitter: 10 });
    const b = await call('trace_image_strokes', { seed: 7, wobble: 0.3, hueJitter: 10 });
    const d = await call('trace_image_strokes', { seed: 8, wobble: 0.3, hueJitter: 10 });
    expect(b.result).toEqual(a.result);
    expect(d.result.strokes).not.toEqual(a.result.strokes);
  });

  it('keeps strokes on the colours they start in', async () => {
    const c = new PaintEditorController({ width: 128, height: 96 });
    const call = tools(c);
    const r = await call('trace_image_strokes', { png: landscapePng(), spacing: 6, length: 80, colorTolerance: 10, simplify: 0, saturation: 1 });
    expect(r.isError, r.text).toBe(false);
    const colours = new Set(r.result.strokes.map((s: any) => s.color));
    // Three flat regions, three colours: no stroke crosses into another.
    expect([...colours].sort()).toEqual(['#328232', '#5a96e1', '#f0aa32']);
  });

  it('fits a png of another shape as set_tracing_image does, and never starts in the margins', async () => {
    const c = new PaintEditorController({ width: 200, height: 100 });
    const r = await tools(c)('trace_image_strokes', { png: landscapePng(64, 64), spacing: 5 });
    expect(r.isError, r.text).toBe(false);
    expect(r.result.rect).toEqual({ x: 50, y: 0, width: 100, height: 100 });
    const xs = r.result.strokes.flatMap((s: any) => s.points.map((p: any) => p.x));
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(50);
    expect(Math.max(...xs)).toBeLessThan(150);
    c.setTracingImage({ png: landscapePng(64, 64) });
    expect(c.getState().guides.tracing?.rect).toEqual(r.result.rect);
  });

  it('keeps strokes inside a polygon mask and a colour mask', async () => {
    const c = new PaintEditorController({ width: 128, height: 96 });
    c.setTracingImage({ png: landscapePng() });
    const call = tools(c);
    const square = [{ x: 10, y: 60 }, { x: 60, y: 60 }, { x: 60, y: 90 }, { x: 10, y: 90 }];
    const r = await call('trace_image_strokes', { mask: { polygons: [square] }, spacing: 6 });
    expect(r.result.count).toBeGreaterThan(5);
    for (const s of r.result.strokes) for (const p of s.points) expect(p.x >= 10 && p.x <= 60 && p.y >= 60 && p.y <= 90).toBe(true);
    const sky = await call('trace_image_strokes', { mask: { color: '#5a96e1', colorTolerance: 15 }, spacing: 6 });
    expect(sky.result.count).toBeGreaterThan(5);
    expect(new Set(sky.result.strokes.map((s: any) => s.color)).size).toBe(1);
    const dark = await call('trace_image_strokes', { mask: { maxLightness: 1 } });
    expect(dark.result).toMatchObject({ count: 0, candidates: 0, strokes: [] });
  });

  it('draws every stroke at one angle in fixed-angle mode, and recolours them', async () => {
    const c = new PaintEditorController({ width: 128, height: 96 });
    c.setTracingImage({ png: landscapePng() });
    const r = await tools(c)('trace_image_strokes', { mode: 'fixed-angle', angle: 90, color: '#000000', lighten: 0.5, spacing: 10 });
    expect(r.result.mode).toBe('fixed-angle');
    for (const s of r.result.strokes) {
      expect(s.color).toBe('#808080');
      expect(new Set(s.points.map((p: any) => p.x)).size).toBe(1);
    }
  });

  it('traces contours: outlines, longest first, ink colour', async () => {
    const c = new PaintEditorController({ width: 128, height: 96 });
    c.setTracingImage({ png: landscapePng() });
    const r = await tools(c)('trace_image_strokes', { mode: 'contours', color: '#111111', minLength: 10 });
    expect(r.isError, r.text).toBe(false);
    expect(r.result.count).toBeGreaterThan(0);
    const lengths = r.result.strokes.map((s: any) => s.points.length);
    expect([...lengths].sort((a, b) => b - a)).toEqual(lengths);
    expect(r.result.strokes.every((s: any) => s.color === '#111111')).toBe(true);
  });

  it('caps strokes at maxStrokes and says so', async () => {
    const c = new PaintEditorController({ width: 128, height: 96 });
    c.setTracingImage({ png: landscapePng() });
    const r = await tools(c)('trace_image_strokes', { maxStrokes: 5, spacing: 4 });
    expect(r.result).toMatchObject({ count: 5, truncated: true });
    expect(r.result.candidates).toBeGreaterThan(5);
  });

  it('traces a layer where its paint is', async () => {
    const c = new PaintEditorController({ width: 128, height: 96 });
    const layer = c.placeImage({ png: landscapePng() });
    const r = await tools(c)('trace_image_strokes', { layerId: layer.id, spacing: 8 });
    expect(r.isError, r.text).toBe(false);
    expect(r.result.rect).toEqual({ x: 0, y: 0, width: 128, height: 96 });
    expect(r.result.count).toBeGreaterThan(20);
  });

  it('refuses what it cannot trace, saying how to fix it', async () => {
    const c = new PaintEditorController({ width: 64, height: 48 });
    const call = tools(c);
    const none = await call('trace_image_strokes', {});
    expect(none.isError).toBe(true);
    expect(none.text).toMatch(/no tracing image.*pass png or layerId.*set_tracing_image/);
    const both = await call('trace_image_strokes', { png: landscapePng(), layerId: c.getState().document.activeLayerId });
    expect(both.isError).toBe(true);
    expect(both.text).toMatch(/png or layerId, not both/);
    const layerRect = await call('trace_image_strokes', { layerId: c.getState().document.activeLayerId, rect: { x: 0, y: 0, width: 10, height: 10 } });
    expect(layerRect.text).toMatch(/rect is for png or the tracing image/);
    const unknown = await call('trace_image_strokes', { layerId: 'nope' });
    expect(unknown.text).toMatch(/Unknown layer "nope"/);
    const bad = await call('trace_image_strokes', { png: 'not a png' });
    expect(bad.isError).toBe(true);
    // Schema checks.
    expect((await call('trace_image_strokes', { png: landscapePng(), mode: 'spiral' })).isError).toBe(true);
    expect((await call('trace_image_strokes', { png: landscapePng(), maxStrokes: MAX_TRACE_STROKES + 1 })).isError).toBe(true);
    expect((await call('trace_image_strokes', { png: landscapePng(), mask: { polygons: [[{ x: 0, y: 0 }, { x: 1, y: 1 }]] } })).isError).toBe(true);
    expect((await call('trace_image_strokes', { png: landscapePng(), brush: 'x' })).isError).toBe(true);
  });
});

describe('traceStrokes', () => {
  it('splits a clipped stroke into runs rather than joining across the gap', () => {
    const pts = [0, 1, 2, 3, 4, 5, 6].map((x) => ({ x, y: 0 }));
    expect(splitRuns(pts, (x) => x < 2 || x > 4).map((r) => r.map((p) => p.x))).toEqual([[0, 1], [5, 6]]);
  });

  it('traces a full canvas quickly', () => {
    const W = 1024, H = 768;
    const t0 = performance.now();
    const field = traceField({ width: W, height: H, data: landscape(W, H) });
    const r = traceStrokes(field, { rect: { x: 0, y: 0, width: 2048, height: 1536 }, canvas: { width: 2048, height: 1536 }, spacing: 16, length: 80, step: 4 });
    expect(r.count).toBe(MAX_TRACE_STROKES);
    expect(performance.now() - t0).toBeLessThan(2000);
  });
});
