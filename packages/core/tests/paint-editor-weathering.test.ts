import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { applyWeathering, normalizeWeathering } from '../src/paint-editor/weathering';
import { normalizeBrushSpec, resolveBrush } from '../src/brushes';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel, TiledSurface, writeRegion } from '../src/raster/surface';
import { emptyThickChannels } from '../src/paint-editor/thick';

const pt = (x: number, y: number, pressure = 1) => ({ x, y, pressure });
const ok = (res: { isError?: boolean; structuredContent?: unknown; content: unknown[] }) => {
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  return res.structuredContent as any;
};
const errorText = (res: { isError?: boolean; content: unknown[] }) => {
  expect(res.isError).toBe(true);
  return (res.content[0] as { text: string }).text;
};

function setup() {
  const c = new PaintEditorController({ width: 96, height: 64, paper: 'smooth' });
  const r = new ToolRegistry({ validateArguments: true });
  r.register(createPaintEditorToolProvider(c, { namespace: '' }));
  return { c, r };
}

const surface = (c: PaintEditorController) => (c.document.layers[0] as { surface: TiledSurface }).surface;

/** A solid red 16×4 change on an empty surface, at (0, 0). */
function stroke(): { before: TiledSurface; after: TiledSurface } {
  const before = new TiledSurface(4, new Map(), 0);
  const px = new Uint8ClampedArray(16 * 4 * 4);
  for (let i = 0; i < px.length; i += 4) px.set([255, 0, 0, 255], i);
  return { before, after: writeRegion(before, { x: 0, y: 0, width: 16, height: 4 }, px) };
}

describe('weathering settings', () => {
  it('normalizes into range', () => {
    expect(normalizeWeathering({})).toEqual({ recess: 1, ridge: 0, metal: 0 });
    expect(normalizeWeathering({ recess: -1, ridge: 3, metal: 0.25 })).toEqual({ recess: 0, ridge: 1, metal: 0.25 });
  });

  it('is a facet of dry mark brushes, dropped from tools and wet or thick paint', () => {
    const b = normalizeBrushSpec({ id: 'x', name: 'X', kind: 'mark', medium: 'paint', tip: { shape: 'round' }, weathering: { ridge: 1 } });
    expect(resolveBrush(b).weathering).toEqual({ recess: 1, ridge: 1, metal: 0 });
    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 't', name: 'T', kind: 'tool', tool: 'eraser', tip: { shape: 'round' }, weathering: {} }, problems).weathering).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'k', name: 'K', kind: 'mark', medium: 'paint', behaviour: { surface: 'thick' }, tip: { shape: 'round' }, weathering: {} }).weathering).toBeUndefined();
    expect(problems.join(' ')).toMatch(/weathering/);
  });
});

describe('applyWeathering', () => {
  it('keeps recess and ridge paint off a flat surface, and lets a zero weight through', () => {
    const { before, after } = stroke();
    expect(applyWeathering({ recess: 1, ridge: 0, metal: 0 }, before, after, undefined).report).toEqual({ kept: 0 });
    expect(applyWeathering({ recess: 0, ridge: 0, metal: 0 }, before, after, undefined)).toEqual({ surface: after, report: { kept: 1 } });
    expect(applyWeathering({ recess: 0.5, ridge: 0, metal: 0 }, before, after, undefined).report).toEqual({ kept: 0.5 });
  });

  it('lays recess paint in a hollow and ridge paint on a bump, and metal paint on metal', () => {
    const { before, after } = stroke();
    const ch = emptyThickChannels();
    // Height 100 everywhere near the stroke, a hollow (0) at x = 2..3 and a bump (200) at x = 10..11.
    const h = new Uint8ClampedArray(32 * 16).fill(100);
    for (let y = 0; y < 16; y++) {
      h[y * 32 + 2] = h[y * 32 + 3] = 0;
      h[y * 32 + 10] = h[y * 32 + 11] = 200;
    }
    const height = writeRegion(ch.height, { x: 0, y: 0, width: 32, height: 16 }, h);
    const mat = new Uint8ClampedArray(16 * 4 * 4);
    for (let x = 12; x < 16; x++) for (let y = 0; y < 4; y++) mat.set([0, 255, 0, 255], (y * 16 + x) * 4);
    const material = writeRegion(ch.material, { x: 0, y: 0, width: 16, height: 4 }, mat);
    const thick = { ...ch, height, material };
    const recess = applyWeathering({ recess: 1, ridge: 0, metal: 0 }, before, after, thick).surface;
    expect(readPixel(recess, 2, 1)[3]).toBe(255);
    expect(readPixel(recess, 6, 1)[3]).toBe(0);
    expect(readPixel(recess, 10, 1)[3]).toBe(0);
    const ridge = applyWeathering({ recess: 0, ridge: 1, metal: 0 }, before, after, thick).surface;
    expect(readPixel(ridge, 10, 1)[3]).toBe(255);
    expect(readPixel(ridge, 2, 1)[3]).toBe(0);
    const metal = applyWeathering({ recess: 0, ridge: 0, metal: 1 }, before, after, thick);
    expect(readPixel(metal.surface, 13, 1)[3]).toBe(255);
    expect(readPixel(metal.surface, 6, 1)[3]).toBe(0);
    expect(metal.report.kept).toBe(0.25);
  });
});

describe('weathering paint tools', () => {
  it('reports what a wash kept: nothing on a flat layer, some over thick paint', async () => {
    const { c, r } = setup();
    const flat = ok(await r.callTool('paint_stroke', { brushId: 'grime-wash', seed: 1, points: [pt(10, 32), pt(86, 32)] }));
    expect(flat.weathering).toEqual({ kept: 0 });
    expect(c.document.layers[0]).toBeDefined();
    ok(await r.callTool('paint_stroke', { brushId: 'paint-tube', color: '#94a3b8', seed: 2, points: [pt(10, 24), pt(86, 24)] }));
    ok(await r.callTool('paint_stroke', { brushId: 'paint-tube', color: '#94a3b8', seed: 3, points: [pt(10, 42), pt(86, 42)] }));
    const wash = ok(await r.callTool('paint_stroke', { brushId: 'grime-wash', seed: 4, points: [pt(10, 33), pt(86, 33)] }));
    expect(wash.weathering.kept).toBeGreaterThan(0);
    expect(wash.weathering.kept).toBeLessThan(1);
    const edge = ok(await r.callTool('paint_stroke', { brushId: 'dry-brush-edge', seed: 5, points: [pt(10, 33), pt(86, 33)] }));
    expect(edge.weathering.kept).toBeGreaterThan(0);
    expect(surface(c)).toBeDefined();
  });

  it('shows a live stroke only where the paint will stay, so it does not vanish at pen-up', async () => {
    const { c } = setup();
    const blank = Buffer.from(c.compositePixels().data);
    const pts = [pt(10, 33), pt(30, 33), pt(50, 33), pt(70, 33), pt(86, 33)];
    // On a flat sheet a recess wash keeps nothing: the live stroke shows nothing either.
    let s = c.beginStroke({ brushId: 'grime-wash', seed: 1, start: pts[0] });
    s.push(pts);
    expect(Buffer.from(c.compositePixels().data).equals(blank)).toBe(true);
    expect(s.end().weathering).toEqual({ kept: 0 });
    // Over thick paint, what the live stroke shows is what the stroke keeps.
    c.paintStroke({ brushId: 'paint-tube', color: '#94a3b8', seed: 2, points: [pt(10, 24), pt(86, 24)] });
    c.paintStroke({ brushId: 'paint-tube', color: '#94a3b8', seed: 3, points: [pt(10, 42), pt(86, 42)] });
    const before = Buffer.from(c.compositePixels().data);
    s = c.beginStroke({ brushId: 'grime-wash', seed: 4, start: pts[0] });
    s.push(pts);
    const shown = Buffer.from(c.compositePixels().data);
    expect(shown.equals(before)).toBe(false);
    const kept = s.end().weathering!.kept;
    expect(kept).toBeGreaterThan(0);
    expect(kept).toBeLessThan(1);
    expect(Buffer.from(c.compositePixels().data).equals(shown)).toBe(true);
    c.dispose();
  });

  it('takes weathering through set_brush and refuses it on a stroke layer', async () => {
    const { r } = setup();
    ok(await r.callTool('set_brush', { id: 'marker', weathering: { recess: 0, ridge: 1 } }));
    const res = ok(await r.callTool('paint_stroke', { points: [pt(10, 10), pt(60, 10)] }));
    expect(res.weathering).toEqual({ kept: 0 });
    ok(await r.callTool('add_layer', { type: 'strokes' }));
    expect(errorText(await r.callTool('paint_stroke', { brushId: 'grime-wash', points: [pt(10, 10), pt(60, 10)] }))).toMatch(/weathering paint.*pixel layer/);
  });
});
