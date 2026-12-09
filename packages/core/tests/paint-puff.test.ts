import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { puffFoamAt, puffThresholdByte, puffThresholdOf } from '../src/paint-editor/puff';
import { engineChanges } from '../src/paint-editor/brush-library';
import { normalizePaintBrush } from '../src/paint-editor/brushes';
import { brushSpecialtyGuides } from '../src/paint-editor/specialty-guides';
import { BRUSH_HOST_PROFILES, createBrushLibrary, createBrushLibraryToolProvider, resolveBrush, BRUSH_PRESETS } from '../src/brushes';
import { normalizeBrushSpec } from '../src/brushes/normalize';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel } from '../src/raster/surface';

const W = 200;
const H = 120;
const line = (y = 60, x0 = 30, x1 = 170, n = 30) => Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y, pressure: 0.9 }));
const editor = () => new PaintEditorController({ width: W, height: H, paper: 'smooth', wet: { kernel: 'wasm', threads: 0, gpu: 'off' } });
const puffStroke = (c: PaintEditorController, puff: Record<string, unknown> = {}) => c.paintStroke({ points: line(), brushId: 'puff-paint', brush: { puff }, color: '#ec4899', seed: 7 });
/** Heats the right half of the canvas hot and leaves the left cold. */
const heatRight = (c: PaintEditorController, temperature = 1) => c.paintHeat({ points: [{ x: 170, y: 60 }], radius: 50, temperature });
const ch = (c: PaintEditorController) => c.document.thick![c.document.activeLayerId!];

describe('puff paint', () => {
  it('lays unpuffed charge with the paint, a dome across the stroke', () => {
    const c = editor();
    puffStroke(c, { expansion: 0.8, threshold: 0.4, foam: 0.6 });
    const p = ch(c).puff!;
    const centre = readPixel(p, 100, 60);
    expect(centre[0]).toBeGreaterThan(240);
    expect(centre[1]).toBe(Math.round(0.8 * 255));
    expect(centre[2]).toBe(puffThresholdByte(0.4));
    expect(centre[3]).toBe(Math.round(0.6 * 255));
    // Lower toward the stroke's edge.
    expect(readPixel(p, 100, 66)[0]).toBeLessThan(centre[0]);
    expect(readPixel(p, 100, 66)[0]).toBeGreaterThan(0);
  });

  it('puffs where the heat passes the threshold: higher, matte and paler, as one undo step', () => {
    const c = editor();
    puffStroke(c);
    const id = c.document.activeLayerId!;
    const before = ch(c);
    const hBefore = readPixel(before.height, 160, 60)[0];
    const colBefore = readPixel(c.document.layers.find((l) => l.id === id)!.type === 'pixel' ? (c.document.layers.find((l) => l.id === id) as any).surface : null, 160, 60);
    const r = heatRight(c);
    expect(r.puffed).toEqual([expect.objectContaining({ layerId: id })]);
    expect(r.puffed[0].pixels).toBeGreaterThan(100);
    const after = ch(c);
    expect(readPixel(after.height, 160, 60)[0]).toBeGreaterThan(hBefore + 25);
    expect(readPixel(after.material, 160, 60)[0]).toBeLessThan(40);
    const colAfter = readPixel((c.document.layers.find((l) => l.id === id) as any).surface, 160, 60);
    expect(colAfter[1]).toBeGreaterThan(colBefore[1]);
    // The cold end stays flat and keeps its charge; the hot end spent it.
    expect(readPixel(after.puff!, 40, 60)[0]).toBe(readPixel(before.puff!, 40, 60)[0]);
    expect(readPixel(after.height, 40, 60)[0]).toBe(readPixel(before.height, 40, 60)[0]);
    expect(readPixel(after.puff!, 160, 60)[0]).toBe(0);
    // A pixel never puffs twice (more heat only finishes the edge pixels heated part-way).
    const puffedHeight = readPixel(after.height, 160, 60)[0];
    heatRight(c);
    expect(readPixel(ch(c).height, 160, 60)[0]).toBe(puffedHeight);
    c.undo();
    c.undo();
    expect(ch(c).height).toBe(before.height);
    expect(ch(c).puff).toBe(before.puff);
  });

  it('waits for heat past its threshold, and puffs part-way in between', () => {
    const c = editor();
    puffStroke(c, { threshold: 0.9 });
    expect(heatRight(c, 0.6).puffed).toEqual([]);
    expect(puffThresholdOf(puffThresholdByte(0.9))).toBeCloseTo(0.9, 2);
    const d = editor();
    puffStroke(d, { threshold: 0.5 });
    // Just past the threshold: some of the charge is spent, the rest waits for more heat.
    const r = d.paintHeat({ points: [{ x: 100, y: 60 }], radius: 30, temperature: 0.55 });
    expect(r.puffed.length).toBe(1);
    const left = readPixel(ch(d).puff!, 100, 60)[0];
    expect(left).toBeGreaterThan(0);
    expect(left).toBeLessThan(255);
    expect(d.paintHeat({ points: [{ x: 100, y: 60 }], radius: 30, temperature: 1 }).puffed.length).toBe(1);
    expect(readPixel(ch(d).puff!, 100, 60)[0]).toBe(0);
  });

  it('puffs fresh paint on a warm canvas as time passes (advance_heat, not an undo step)', () => {
    const c = editor();
    c.paintHeat({ points: [{ x: 100, y: 60 }], radius: 60, temperature: 1 });
    puffStroke(c, { threshold: 0.3 });
    const height = ch(c).height;
    const r = c.advanceHeat(1);
    expect(r.puffed.length).toBe(1);
    expect(readPixel(ch(c).puff!, 100, 60)[0]).toBe(0);
    // Undo takes back the stroke (time passing is not a step of its own).
    c.undo();
    expect(c.document.thick?.[c.document.activeLayerId!]?.height).not.toBe(height);
    expect(c.document.thick?.[c.document.activeLayerId!]?.puff?.tiles.size ?? 0).toBe(0);
  });

  it('leaves locked layers alone, and the foam is the same everywhere', () => {
    const c = editor();
    puffStroke(c);
    const id = c.document.activeLayerId!;
    c.updateLayer(id, { locks: { pixels: true } });
    expect(heatRight(c).puffed).toEqual([]);
    expect(puffFoamAt(10, 20)).toBe(puffFoamAt(10, 20));
    const samples = Array.from({ length: 400 }, (_, i) => puffFoamAt(i % 20, Math.floor(i / 20)));
    expect(Math.min(...samples)).toBeLessThan(0.2);
    expect(Math.max(...samples)).toBeGreaterThan(0.8);
  });

  it('is saved with the document, and the eraser takes the charge away', () => {
    const c = editor();
    puffStroke(c);
    const restored = editor();
    expect(restored.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    const id = restored.document.activeLayerId!;
    expect(readPixel(restored.document.thick![id].puff!, 100, 60)).toEqual(readPixel(ch(c).puff!, 100, 60));
    heatRight(c);
    heatRight(restored);
    expect(restored.compositePixels().data).toEqual(c.compositePixels().data);
    const e = editor();
    puffStroke(e);
    e.paintStroke({ points: line(), brushId: 'eraser-hard', brush: { tip: { size: 60 } } });
    expect(heatRight(e).puffed).toEqual([]);
  });
});

describe('puff facet through the tools', () => {
  const call = async (reg: ToolRegistry, name: string, args: Record<string, unknown>) => {
    const r = await reg.callTool(name, args);
    return { error: r.isError ? (r.content[0] as { text: string }).text : null, data: r.structuredContent as Record<string, any> };
  };

  it('set_brush carries puff to the engine; paint_heat reports what puffed', async () => {
    const c = editor();
    const reg = new ToolRegistry();
    reg.register(createPaintEditorToolProvider(c));
    const set = await call(reg, 'set_brush', { id: 'paint-tube', puff: { expansion: 0.9, threshold: 0.3, foam: 0.2 } });
    expect(set.error).toBeNull();
    expect(c.getState().brush.puff).toEqual({ expansion: 0.9, threshold: 0.3, foam: 0.2 });
    expect((await call(reg, 'paint_stroke', { points: line(), color: '#38bdf8', seed: 3 })).error).toBeNull();
    const heat = await call(reg, 'paint_heat', { points: [{ x: 100, y: 60 }], radius: 80 });
    expect(heat.error).toBeNull();
    expect(heat.data.puffed).toEqual([expect.objectContaining({ layerId: c.document.activeLayerId, pixels: expect.any(Number) })]);
    expect(heat.data.puffed[0].bounds.width).toBeGreaterThan(50);
  });

  it('check_brush refuses puff outside the paint host; normalize drops it from tools and thin paint', async () => {
    const reg = new ToolRegistry();
    reg.register(createBrushLibraryToolProvider(createBrushLibrary(), { profile: BRUSH_HOST_PROFILES.paint }));
    const checked = await call(reg, 'check_brush', { id: 'puff-paint', host: 'canvas' });
    expect(checked.error).toBeNull();
    expect(checked.data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ facet: 'puff' })]));
    const paint = await call(reg, 'check_brush', { id: 'puff-paint', host: 'paint' });
    expect(paint.data.issues.some((i: { facet: string }) => i.facet === 'puff')).toBe(false);

    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'tool', tool: 'eraser', puff: {} }, problems).puff).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, puff: {} }, problems).puff).toBeUndefined();
    expect(problems.join(' ')).toMatch(/puff paint is thick paint/);
    const thick = normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, behaviour: { surface: 'thick' }, puff: { foam: 0.2 } }, []);
    expect(resolveBrush(thick).puff).toEqual({ expansion: 0.7, threshold: 0.5, foam: 0.2 });
    expect(resolveBrush(thick).family).toBe('reactive');
  });

  it('presets resolve to impasto puff brushes, and turning puff off is kept as a removal', () => {
    for (const id of ['puff-paint', 'foamy-puff', 'quick-puff']) {
      const r = resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!);
      expect(r.engine).toBe('impasto');
      expect(r.puff).toBeDefined();
    }
    const base = normalizePaintBrush({ id: 'p', name: 'P', engine: 'impasto', puff: { expansion: 0.5 } });
    const off = normalizePaintBrush({ id: 'p', name: 'P', engine: 'impasto' });
    expect(base.puff).toEqual({ expansion: 0.5, threshold: 0.5, foam: 0.5 });
    expect(engineChanges(base, off).puff).toBeNull();
  });

  it('the specialty guide offers heat until the canvas is past the threshold', () => {
    const c = editor();
    c.setBrush({ id: 'puff-paint' });
    const cold = brushSpecialtyGuides(c.getState()).find((g) => g.kind === 'puff')!;
    expect(cold.ready).toBe(false);
    expect(cold.actions.map((a) => a.tool)).toEqual(['paint_heat']);
    c.paintHeat(cold.actions[0].arguments as never);
    const hot = brushSpecialtyGuides(c.getState()).find((g) => g.kind === 'puff')!;
    expect(hot.ready).toBe(true);
    expect(hot.actions.map((a) => a.tool)).toEqual(['paint_heat', 'advance_heat']);
  });
});
