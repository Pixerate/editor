import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { crushNoise, eraseFlockPixel, flockDirection, flockPileByte, layFlockPixel } from '../src/paint-editor/flock';
import { engineChanges } from '../src/paint-editor/brush-library';
import { normalizePaintBrush } from '../src/paint-editor/brushes';
import { brushSpecialtyGuides } from '../src/paint-editor/specialty-guides';
import { BRUSH_HOST_PROFILES, createBrushLibrary, createBrushLibraryToolProvider, resolveBrush, BRUSH_PRESETS } from '../src/brushes';
import { normalizeBrushSpec } from '../src/brushes/normalize';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel, type TiledSurface } from '../src/raster/surface';

const W = 200;
const H = 120;
const editor = () => new PaintEditorController({ width: W, height: H, paper: 'smooth', wet: { kernel: 'wasm', threads: 0, gpu: 'off' } });
/** A horizontal velvet stroke at `y`, painted left to right (or right to left with `back`). */
const band = (c: PaintEditorController, y: number, back = false, brushId = 'velvet', flock: Record<string, unknown> = {}) =>
  c.paintStroke({ brushId, brush: { flock }, color: '#7f1d1d', seed: 5, points: Array.from({ length: 16 }, (_, i) => ({ x: back ? 180 - i * 10 : 20 + i * 10, y, pressure: 0.8 })) });
const ch = (c: PaintEditorController) => c.document.thick![c.document.activeLayerId!];
/** The pile direction at a pixel, as a unit vector (y down). */
const dir = (s: TiledSurface, x: number, y: number) => {
  const p = readPixel(s, x, y);
  return [p[1] / 127.5 - 1, p[2] / 127.5 - 1];
};
/** Mean RGB over a rectangle of the composite. */
const mean = (c: PaintEditorController, x: number, y: number, w: number, h: number) => {
  const img = c.compositePixels();
  let s = 0;
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) for (let k = 0; k < 3; k++) s += img.data[(j * img.width + i) * 4 + k];
  return s / (w * h * 3);
};

describe('flocked velvet', () => {
  it('lays the pile the way the stroke went, with its length and sheen', () => {
    const c = editor();
    band(c, 30);
    band(c, 80, true);
    const f = ch(c).flock!;
    expect(readPixel(f, 100, 30)[0]).toBeGreaterThan(200);
    const right = dir(f, 100, 30);
    const left = dir(f, 100, 80);
    expect(right[0]).toBeGreaterThan(0.95);
    expect(left[0]).toBeLessThan(-0.95);
    expect(Math.abs(right[1])).toBeLessThan(0.1);
    expect(readPixel(f, 100, 30)[3]).toBe(flockPileByte({ pile: 0.5, sheen: 0.6, crush: 0 }));
    expect(readPixel(f, 100, 55)[0]).toBe(0);
  });

  it('reads differently along and against the pile, and the bands swap as the view tilts', () => {
    const c = editor();
    band(c, 30);
    band(c, 80, true);
    const flat = new Uint8ClampedArray(c.compositePixels().data);
    expect(c.compositePixels().data).toEqual(flat);
    c.setViewTilt({ x: 0.7, y: 0 });
    const a1 = mean(c, 60, 26, 80, 8);
    const b1 = mean(c, 60, 76, 80, 8);
    c.setViewTilt({ x: -0.7, y: 0 });
    const a2 = mean(c, 60, 26, 80, 8);
    const b2 = mean(c, 60, 76, 80, 8);
    // Tilting one way lights one band and darkens the other; tilting back swaps them.
    expect(Math.sign(a1 - b1)).toBe(-Math.sign(a2 - b2));
    expect(Math.abs(a1 - b1)).toBeGreaterThan(4);
    // The same paint without flock does not change with the tilt.
    const plain = editor();
    plain.paintStroke({ brushId: 'velvet', brush: { flock: null }, color: '#7f1d1d', seed: 5, points: [{ x: 20, y: 30 }, { x: 180, y: 30 }] });
    const p0 = new Uint8ClampedArray(plain.compositePixels().data);
    plain.setViewTilt({ x: 0.7, y: 0 });
    expect(plain.compositePixels().data).toEqual(p0);
  });

  it('crushed velvet turns its pile in smooth patches', () => {
    const c = editor();
    band(c, 60, false, 'crushed-velvet');
    const f = ch(c).flock!;
    const angles = Array.from({ length: 40 }, (_, i) => {
      const [x, y] = dir(f, 40 + i * 3, 60);
      return Math.atan2(y, x);
    });
    expect(Math.max(...angles) - Math.min(...angles)).toBeGreaterThan(0.8);
    // Neighbouring pixels turn only a little: patches, not noise.
    for (let i = 1; i < 40; i++) expect(Math.abs(crushNoise(40 + i, 60) - crushNoise(39 + i, 60))).toBeLessThan(0.2);
    expect(flockDirection(0, 0, 3, 4)).toEqual([1, -0]);
  });

  it('blends the direction where strokes overlap and keeps the packed byte unaveraged', () => {
    const t = new Uint8ClampedArray(4);
    layFlockPixel(t, 0, 1, 1, 0, 0x8a);
    expect([...t]).toEqual([255, 255, 128, 0x8a]);
    layFlockPixel(t, 0, 0.3, 0, 1, 0x11);
    // A light second coat turns the pile a little and leaves the pile byte alone.
    expect(t[3]).toBe(0x8a);
    expect(t[2]).toBeGreaterThan(128);
    expect(t[1]).toBeGreaterThan(t[2]);
    eraseFlockPixel(t, 0, 1);
    expect([...t]).toEqual([0, 0, 0, 0]);
  });

  it('is saved with the document, moves with the layer, and the eraser takes it away', () => {
    const c = editor();
    band(c, 30);
    c.setViewTilt({ x: 0.5, y: 0.2 });
    const restored = editor();
    expect(restored.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    restored.setViewTilt({ x: 0.5, y: 0.2 });
    expect(readPixel(ch(restored).flock!, 100, 30)).toEqual(readPixel(ch(c).flock!, 100, 30));
    expect(restored.compositePixels().data).toEqual(c.compositePixels().data);
    const e = editor();
    band(e, 30);
    e.paintStroke({ points: Array.from({ length: 16 }, (_, i) => ({ x: 10 + i * 12, y: 30 })), brushId: 'eraser-hard', brush: { tip: { size: 60 } } });
    // Erasing everything leaves no thick-paint channels on the layer at all.
    expect(e.document.thick?.[e.document.activeLayerId!]?.flock ? readPixel(ch(e).flock!, 100, 30)[0] : 0).toBe(0);
  });
});

describe('flock facet through the tools', () => {
  const call = async (reg: ToolRegistry, name: string, args: Record<string, unknown>) => {
    const r = await reg.callTool(name, args);
    return { error: r.isError ? (r.content[0] as { text: string }).text : null, data: r.structuredContent as Record<string, any> };
  };

  it('set_brush carries flock to the engine; paint_stroke lays it and set_view_tilt shows its sheen', async () => {
    const c = editor();
    const reg = new ToolRegistry();
    reg.register(createPaintEditorToolProvider(c));
    expect((await call(reg, 'set_brush', { id: 'brush-pen', flock: { pile: 0.8, sheen: 0.9 } })).error).toBeNull();
    expect(c.getState().brush.flock).toEqual({ pile: 0.8, sheen: 0.9, crush: 0 });
    expect((await call(reg, 'paint_stroke', { points: Array.from({ length: 20 }, (_, i) => ({ x: 20 + i * 8, y: 60 })), color: '#1e3a8a', seed: 3 })).error).toBeNull();
    expect(readPixel(ch(c).flock!, 100, 60)[0]).toBeGreaterThan(200);
    const flat = new Uint8ClampedArray(c.compositePixels().data);
    expect((await call(reg, 'set_view_tilt', { x: 0.6, y: 0 })).error).toBeNull();
    expect(c.compositePixels().data).not.toEqual(flat);
  });

  it('check_brush refuses flock where there is no film channel; normalize drops it from tools and vortex marks', async () => {
    const reg = new ToolRegistry();
    reg.register(createBrushLibraryToolProvider(createBrushLibrary(), { profile: BRUSH_HOST_PROFILES.paint }));
    const checked = await call(reg, 'check_brush', { id: 'velvet', host: 'canvas' });
    expect(checked.data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ facet: 'flock' })]));
    const paint = await call(reg, 'check_brush', { id: 'velvet', host: 'paint' });
    expect(paint.data.issues.some((i: { facet: string }) => i.facet === 'flock')).toBe(false);
    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'tool', tool: 'eraser', flock: {} }, problems).flock).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, marks: { kind: 'vortex' }, flock: {} }, problems).flock).toBeUndefined();
    expect(problems.join(' ')).toMatch(/tools lay no flock/);
    expect(problems.join(' ')).toMatch(/not vortex/);
    const kept = normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, flock: { crush: 0.3 } }, []);
    expect(resolveBrush(kept).flock).toEqual({ pile: 0.5, sheen: 0.6, crush: 0.3 });
  });

  it('presets resolve to velvet brushes, and turning flock off is kept as a removal', () => {
    for (const id of ['velvet', 'crushed-velvet', 'flock-powder', 'velvet-ink']) {
      const r = resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!);
      expect(r.engine).toBe('dab');
      expect(r.flock).toBeDefined();
    }
    const base = normalizePaintBrush({ id: 'p', name: 'P', flock: { pile: 0.3 } });
    const off = normalizePaintBrush({ id: 'p', name: 'P' });
    expect(base.flock).toEqual({ pile: 0.3, sheen: 0.6, crush: 0 });
    expect(engineChanges(base, off).flock).toBeNull();
  });

  it('the specialty guide offers a tilt, then resetting it', () => {
    const c = editor();
    c.setBrush({ id: 'velvet' });
    const flat = brushSpecialtyGuides(c.getState()).find((g) => g.kind === 'flock')!;
    expect(flat.ready).toBe(true);
    expect(flat.actions.map((a) => a.tool)).toEqual(['set_view_tilt']);
    c.setViewTilt(flat.actions[0].arguments as never);
    const tilted = brushSpecialtyGuides(c.getState()).find((g) => g.kind === 'flock')!;
    expect(tilted.actions[0].arguments).toEqual({ x: 0, y: 0 });
  });
});
