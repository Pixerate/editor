import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { MAX_WAX_PASSES, meltWax, waxBytes, waxMeltOf } from '../src/paint-editor/wax';
import { puffThresholdByte } from '../src/paint-editor/puff';
import { createHeatField } from '../src/paint-editor/heat';
import { engineChanges } from '../src/paint-editor/brush-library';
import { normalizePaintBrush } from '../src/paint-editor/brushes';
import { brushSpecialtyGuides } from '../src/paint-editor/specialty-guides';
import { BRUSH_HOST_PROFILES, createBrushLibrary, createBrushLibraryToolProvider, resolveBrush, BRUSH_PRESETS } from '../src/brushes';
import { normalizeBrushSpec } from '../src/brushes/normalize';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel, readRegion, type TiledSurface } from '../src/raster/surface';

const W = 200;
const H = 120;
const editor = () => new PaintEditorController({ width: W, height: H, paper: 'smooth', wet: { kernel: 'wasm', threads: 0, gpu: 'off' } });
/** A wavy vertical band of wax at `x`, laid as three overlapping strokes so its relief is ridged. */
const waxBand = (c: PaintEditorController, x: number, color: string, encaustic: Record<string, unknown> = {}, brushId = 'encaustic-wax') => {
  for (let r = 0; r < 3; r++) {
    c.paintStroke({ brushId, brush: { encaustic }, color, seed: 11 + r, points: Array.from({ length: 16 }, (_, i) => ({ x: x + r * 6 + Math.sin(i) * 3, y: 15 + i * 6, pressure: 1 })) });
  }
};
const ch = (c: PaintEditorController) => c.document.thick![c.document.activeLayerId!];
const surface = (c: PaintEditorController) => (c.document.layers.find((l) => l.id === c.document.activeLayerId) as { surface: TiledSurface }).surface;
const heatAt = (c: PaintEditorController, x: number, temperature = 1, radius = 40) => c.paintHeat({ points: [{ x, y: 60 }], radius, temperature });
/** How rough the relief is over a rectangle: mean absolute difference between horizontal neighbours. */
const roughness = (h: TiledSurface, x: number, y: number, w: number, hh: number) => {
  const d = readRegion(h, { x, y, width: w, height: hh });
  let s = 0;
  for (let j = 0; j < hh; j++) for (let i = 1; i < w; i++) s += Math.abs(d[j * w + i] - d[j * w + i - 1]);
  return s / (hh * (w - 1));
};

describe('encaustic wax', () => {
  it('lays wax with the paint: amount, melt point, flow and blend per pixel', () => {
    const c = editor();
    waxBand(c, 90, '#c2410c', { melt: 0.3, flow: 0.8, blend: 0.2 });
    const wax = ch(c).wax!;
    const px = readPixel(wax, 96, 60);
    expect(px[0]).toBeGreaterThan(200);
    expect([px[1], px[2], px[3]]).toEqual(waxBytes({ melt: 0.3, flow: 0.8, blend: 0.2 }));
    expect(px[1]).toBe(puffThresholdByte(0.3));
    expect(waxMeltOf(px[1])).toBeCloseTo(0.3, 2);
  });

  it('melts where the heat passes its melt point: smoother, glossier, one undo step', () => {
    const c = editor();
    waxBand(c, 90, '#0f766e');
    const before = ch(c);
    const rough = roughness(before.height, 88, 40, 24, 40);
    const r = heatAt(c, 100);
    expect(r.melted).toEqual([expect.objectContaining({ layerId: c.document.activeLayerId })]);
    expect(r.melted[0].pixels).toBeGreaterThan(200);
    const after = ch(c);
    expect(roughness(after.height, 88, 40, 24, 40)).toBeLessThan(rough * 0.6);
    expect(readPixel(after.material, 98, 60)[0]).toBeGreaterThan(readPixel(before.material, 98, 60)[0]);
    // Nothing is spent: the wax is still there to melt again.
    expect(after.wax).toBe(before.wax);
    c.undo();
    expect(ch(c).height).toBe(before.height);
  });

  it('stays set below its melt point, and keeps its volume as it flows', () => {
    const c = editor();
    waxBand(c, 90, '#1e3a8a', { melt: 0.8 });
    expect(heatAt(c, 100, 0.6).melted).toEqual([]);
    const field = createHeatField(W, H);
    field.cells.fill(1);
    field.max = 1;
    const ch0 = ch(c);
    const m = meltWax(surface(c), ch0, { x: 0, y: 0 }, field, MAX_WAX_PASSES)!;
    const sum = (h: TiledSurface) => readRegion(h, m.bounds).reduce((a, v) => a + v, 0);
    // Rounding each pixel moves the total by at most half a level per pixel.
    expect(Math.abs(sum(m.thick.height) - sum(ch0.height))).toBeLessThan(m.pixels * 0.5);
  });

  it('blends neighbouring colours where both are molten, and flows only into wax', () => {
    const c = editor();
    waxBand(c, 70, '#ff0000', { blend: 1, flow: 1 });
    waxBand(c, 88, '#0000ff', { blend: 1, flow: 1 });
    // Ordinary thick paint right beside the wax.
    c.paintStroke({ brushId: 'impasto-brush', color: '#00ff00', seed: 5, points: Array.from({ length: 16 }, (_, i) => ({ x: 130, y: 15 + i * 6, pressure: 1 })) });
    const greenBefore = readPixel(surface(c), 130, 60);
    const heightBefore = readPixel(ch(c).height, 130, 60)[0];
    // Pixels where red and blue have run together, across the bands' rows.
    const mixedCount = () => {
      const d = readRegion(surface(c), { x: 60, y: 30, width: 60, height: 60 });
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] > 60 && d[i + 2] > 60) n++;
      return n;
    };
    const before = mixedCount();
    c.paintHeat({ points: [{ x: 100, y: 60 }], radius: 70 });
    c.advanceHeat(10);
    expect(mixedCount()).toBeGreaterThan(before + 50);
    expect(readPixel(surface(c), 130, 60)).toEqual(greenBefore);
    expect(readPixel(ch(c).height, 130, 60)[0]).toBe(heightBefore);
  });

  it('sets as it cools and melts again when reheated; time passing is not an undo step', () => {
    const c = editor();
    waxBand(c, 90, '#c2410c');
    heatAt(c, 100);
    const molten = c.advanceHeat(4);
    expect(molten.melted.length).toBe(1);
    c.clearHeat();
    expect(c.advanceHeat(4).melted).toEqual([]);
    const set = ch(c).height;
    expect(heatAt(c, 100).melted.length).toBe(1);
    expect(ch(c).height).not.toBe(set);
  });

  it('is saved with the document, moves with the layer, and the eraser takes it away', () => {
    const c = editor();
    waxBand(c, 90, '#c2410c');
    const restored = editor();
    expect(restored.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    expect(readPixel(ch(restored).wax!, 96, 60)).toEqual(readPixel(ch(c).wax!, 96, 60));
    heatAt(c, 100);
    heatAt(restored, 100);
    expect(restored.compositePixels().data).toEqual(c.compositePixels().data);
    const e = editor();
    waxBand(e, 90, '#c2410c');
    e.paintStroke({ points: Array.from({ length: 16 }, (_, i) => ({ x: 98, y: 10 + i * 7 })), brushId: 'eraser-hard', brush: { tip: { size: 70 } } });
    expect(heatAt(e, 100).melted).toEqual([]);
  });

  it('leaves locked layers alone', () => {
    const c = editor();
    waxBand(c, 90, '#c2410c');
    c.updateLayer(c.document.activeLayerId!, { locks: { pixels: true } });
    expect(heatAt(c, 100).melted).toEqual([]);
  });
});

describe('encaustic facet through the tools', () => {
  const call = async (reg: ToolRegistry, name: string, args: Record<string, unknown>) => {
    const r = await reg.callTool(name, args);
    return { error: r.isError ? (r.content[0] as { text: string }).text : null, data: r.structuredContent as Record<string, any> };
  };

  it('set_brush carries encaustic to the engine; paint_heat and advance_heat report what melted', async () => {
    const c = editor();
    const reg = new ToolRegistry();
    reg.register(createPaintEditorToolProvider(c));
    expect((await call(reg, 'set_brush', { id: 'paint-tube', encaustic: { melt: 0.3, flow: 0.9, blend: 0.4 } })).error).toBeNull();
    expect(c.getState().brush.encaustic).toEqual({ melt: 0.3, flow: 0.9, blend: 0.4 });
    expect((await call(reg, 'paint_stroke', { points: Array.from({ length: 20 }, (_, i) => ({ x: 40 + i * 6, y: 60 })), color: '#38bdf8', seed: 3 })).error).toBeNull();
    const heat = await call(reg, 'paint_heat', { points: [{ x: 100, y: 60 }], radius: 80 });
    expect(heat.error).toBeNull();
    expect(heat.data.melted).toEqual([expect.objectContaining({ layerId: c.document.activeLayerId, pixels: expect.any(Number) })]);
    expect(heat.data.melted[0].bounds.width).toBeGreaterThan(50);
    const step = await call(reg, 'advance_heat', { steps: 5 });
    expect(step.data.melted.length).toBe(1);
  });

  it('check_brush refuses encaustic outside the paint host; normalize drops it from tools and thin paint', async () => {
    const reg = new ToolRegistry();
    reg.register(createBrushLibraryToolProvider(createBrushLibrary(), { profile: BRUSH_HOST_PROFILES.paint }));
    const checked = await call(reg, 'check_brush', { id: 'encaustic-wax', host: 'canvas' });
    expect(checked.data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ facet: 'encaustic' })]));
    const paint = await call(reg, 'check_brush', { id: 'encaustic-wax', host: 'paint' });
    expect(paint.data.issues.some((i: { facet: string }) => i.facet === 'encaustic')).toBe(false);
    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'tool', tool: 'eraser', encaustic: {} }, problems).encaustic).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, encaustic: {} }, problems).encaustic).toBeUndefined();
    expect(problems.join(' ')).toMatch(/encaustic wax is thick paint/);
    const thick = normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, behaviour: { surface: 'thick' }, encaustic: { flow: 0.2 } }, []);
    expect(resolveBrush(thick).encaustic).toEqual({ melt: 0.4, flow: 0.2, blend: 0.5 });
    expect(resolveBrush(thick).family).toBe('reactive');
  });

  it('presets resolve to impasto wax brushes, and turning wax off is kept as a removal', () => {
    for (const id of ['encaustic-wax', 'wax-glaze', 'beeswax-impasto', 'wax-stick']) {
      const r = resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!);
      expect(r.engine).toBe('impasto');
      expect(r.encaustic).toBeDefined();
    }
    const base = normalizePaintBrush({ id: 'p', name: 'P', engine: 'impasto', encaustic: { flow: 0.5 } });
    const off = normalizePaintBrush({ id: 'p', name: 'P', engine: 'impasto' });
    expect(base.encaustic).toEqual({ melt: 0.4, flow: 0.5, blend: 0.5 });
    expect(engineChanges(base, off).encaustic).toBeNull();
  });

  it('the specialty guide offers heat, then letting it flow and cooling it', () => {
    const c = editor();
    c.setBrush({ id: 'encaustic-wax' });
    const cold = brushSpecialtyGuides(c.getState()).find((g) => g.kind === 'encaustic')!;
    expect(cold.ready).toBe(false);
    expect(cold.actions.map((a) => a.tool)).toEqual(['paint_heat']);
    c.paintHeat(cold.actions[0].arguments as never);
    const hot = brushSpecialtyGuides(c.getState()).find((g) => g.kind === 'encaustic')!;
    expect(hot.ready).toBe(true);
    expect(hot.actions.map((a) => a.tool)).toEqual(['paint_heat', 'advance_heat', 'clear_heat']);
  });
});
