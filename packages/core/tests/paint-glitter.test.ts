import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { glitterFlakeAt } from '../src/paint-editor/thick';
import { engineChanges } from '../src/paint-editor/brush-library';
import { normalizePaintBrush } from '../src/paint-editor/brushes';
import { BRUSH_HOST_PROFILES, createBrushLibrary, createBrushLibraryToolProvider } from '../src/brushes';
import { normalizeBrushSpec } from '../src/brushes/normalize';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel } from '../src/raster/surface';

const W = 200;
const H = 120;
const line = (y = 60, x0 = 30, x1 = 170, n = 30) => Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y, pressure: 0.9 }));
const tip = { size: 40, hardness: 0.9, opacity: 1, flow: 1, spacing: 0.05, pressureSize: false, pressureOpacity: false };
const editor = () => new PaintEditorController({ width: W, height: H, paper: 'smooth', wet: { kernel: 'wasm', threads: 0, gpu: 'off' } });
const glitterStroke = (c: PaintEditorController, glitter: Record<string, unknown> = { amount: 0.8, size: 3 }) =>
  c.paintStroke({ points: line(), brushId: 'ink-pen', brush: { tip, glitter }, color: '#c9a227', seed: 7 });

/** Pixels whose colour differs by more than `min` (sum of RGB) between two composites. */
const changed = (a: Uint8ClampedArray, b: Uint8ClampedArray, min: number) => {
  let n = 0;
  for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > min) n++;
  return n;
};

describe('glitter flakes', () => {
  it('lays glitter in the film channel without laying a film', () => {
    const c = editor();
    glitterStroke(c);
    const id = c.document.activeLayerId!;
    const p = readPixel(c.document.thick![id].film, 100, 60);
    expect(p[2] & 31).toBeGreaterThan(20); // density
    expect((p[2] >> 5) & 3).toBe(1); // size 3 px
    expect(p[2] & 128).toBe(0); // not holographic
    expect(p[3]).toBe(0); // no thin film
  });

  it('flashes different flakes as the view tilts, and is the same on every render', () => {
    const c = editor();
    glitterStroke(c);
    const flat = new Uint8ClampedArray(c.compositePixels().data);
    expect(c.compositePixels().data).toEqual(flat);
    c.setViewTilt({ x: 0.5, y: -0.2 });
    const tilted = new Uint8ClampedArray(c.compositePixels().data);
    expect(changed(flat, tilted, 150)).toBeGreaterThan(5);
    // The same stroke in another editor lights identically: flakes come from a hash of their cell.
    const d = editor();
    glitterStroke(d);
    d.setViewTilt({ x: 0.5, y: -0.2 });
    expect(d.compositePixels().data).toEqual(tilted);
  });

  it('does not flicker between small view tilt steps', () => {
    const c = editor();
    glitterStroke(c, { amount: 1, size: 6, holographic: true });
    let prev = new Uint8ClampedArray(c.compositePixels().data);
    let jumps = 0;
    for (let s = 1; s <= 8; s++) {
      c.setViewTilt({ x: s * 0.01, y: 0 });
      const next = new Uint8ClampedArray(c.compositePixels().data);
      jumps += changed(prev, next, 200);
      prev = next;
    }
    expect(jumps).toBe(0);
  });

  it('places flakes by density and size, deterministically', () => {
    let full = 0;
    let half = 0;
    for (let y = 0; y < 120; y++) {
      for (let x = 0; x < 120; x++) {
        if (glitterFlakeAt(x, y, (1 << 5) | 31)) full++;
        if (glitterFlakeAt(x, y, (1 << 5) | 15)) half++;
      }
    }
    expect(half).toBeGreaterThan(full * 0.3);
    expect(half).toBeLessThan(full * 0.7);
    expect(glitterFlakeAt(17, 23, (2 << 5) | 31)).toEqual(glitterFlakeAt(17, 23, (2 << 5) | 31));
    expect(glitterFlakeAt(5, 5, 0)).toBeNull();
  });

  it('is saved with the document, and the eraser takes it away', () => {
    const c = editor();
    glitterStroke(c);
    c.setViewTilt({ x: 0.3, y: 0.1 });
    const restored = editor();
    expect(restored.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    restored.setViewTilt({ x: 0.3, y: 0.1 });
    expect(restored.compositePixels().data).toEqual(c.compositePixels().data);
    c.paintStroke({ points: line(), brushId: 'eraser-hard', brush: { tip: { size: 60 } } });
    expect(c.reliefOf()).toBeNull();
  });
});

describe('glitter facet through the tools', () => {
  const call = async (reg: ToolRegistry, name: string, args: Record<string, unknown>) => {
    const r = await reg.callTool(name, args);
    return { error: r.isError ? (r.content[0] as { text: string }).text : null, data: r.structuredContent as Record<string, any> };
  };

  it('set_brush carries glitter to the engine and paint_stroke lays it', async () => {
    const c = editor();
    const reg = new ToolRegistry();
    reg.register(createPaintEditorToolProvider(c));
    const set = await call(reg, 'set_brush', { id: 'ink-pen', tip: { size: 30 }, glitter: { amount: 0.7, size: 10, holographic: true } });
    expect(set.error).toBeNull();
    expect(set.data.brush.glitter).toEqual({ amount: 0.7, size: 10, holographic: true });
    expect(c.getState().brush.glitter).toEqual({ amount: 0.7, size: 10, holographic: true });
    expect((await call(reg, 'paint_stroke', { points: line(), color: '#1e1b4b', seed: 3 })).error).toBeNull();
    const g = readPixel(c.document.thick![c.document.activeLayerId!].film, 100, 60)[2];
    expect((g >> 5) & 3).toBe(3);
    expect(g & 128).toBe(128);
  });

  it('check_brush refuses glitter where the host lays no film, and normalize drops it from tools', async () => {
    const canvas = new ToolRegistry();
    canvas.register(createBrushLibraryToolProvider(createBrushLibrary(), { profile: BRUSH_HOST_PROFILES.canvas }));
    const refused = await call(canvas, 'create_brush', { id: 'my-gold-glitter', name: 'Gold glitter', basedOn: 'ink-pen', glitter: { amount: 0.6 } });
    expect(refused.error).toMatch(/glitter/);

    const reg = new ToolRegistry();
    reg.register(createBrushLibraryToolProvider(createBrushLibrary(), { profile: BRUSH_HOST_PROFILES.paint }));
    expect((await call(reg, 'create_brush', { id: 'my-gold-glitter', name: 'Gold glitter', basedOn: 'ink-pen', glitter: { amount: 0.6 } })).error).toBeNull();
    const checked = await call(reg, 'check_brush', { id: 'my-gold-glitter', host: 'canvas' });
    expect(checked.error).toBeNull();
    expect(checked.data.ok).toBe(false);
    expect(checked.data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ facet: 'glitter' })]));
    const paint = await call(reg, 'check_brush', { id: 'my-gold-glitter', host: 'paint' });
    expect(paint.data.issues.some((i: { facet: string }) => i.facet === 'glitter')).toBe(false);

    const problems: string[] = [];
    const brush = normalizeBrushSpec({ id: 'g', name: 'G', kind: 'tool', tool: 'eraser', glitter: { amount: 1 } }, problems);
    expect(brush.glitter).toBeUndefined();
    expect(problems.join(' ')).toMatch(/glitter/);
  });

  it('a change that turns glitter off is kept as a removal', () => {
    const base = normalizePaintBrush({ id: 'g', name: 'G', glitter: { amount: 0.5 } });
    const off = normalizePaintBrush({ id: 'g', name: 'G' });
    expect(base.glitter).toEqual({ amount: 0.5, size: 3, holographic: false });
    expect(engineChanges(base, off).glitter).toBeNull();
    expect(engineChanges(off, base).glitter).toEqual({ amount: 0.5, size: 3, holographic: false });
  });
});
