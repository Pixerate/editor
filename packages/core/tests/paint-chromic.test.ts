import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { chromaCode, decodeChroma } from '../src/paint-editor/chromic';
import { engineChanges } from '../src/paint-editor/brush-library';
import { normalizePaintBrush } from '../src/paint-editor/brushes';
import { brushSpecialtyGuides, runBrushSpecialtyAction } from '../src/paint-editor/specialty-guides';
import { BRUSH_HOST_PROFILES, BRUSH_PRESETS, createBrushLibrary, createBrushLibraryToolProvider, resolveBrush } from '../src/brushes';
import { normalizeBrushSpec } from '../src/brushes/normalize';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel } from '../src/raster/surface';

const W = 200;
const H = 120;
const line = (y = 60, x0 = 30, x1 = 170, n = 30) => Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y, pressure: 0.9 }));
const editor = () => new PaintEditorController({ width: W, height: H, paper: 'smooth', wet: { kernel: 'wasm', threads: 0, gpu: 'off' } });
const PALE = '#f1eee6';
const at = (c: PaintEditorController, x: number, y: number) => {
  const i = (y * W + x) * 4;
  return Array.from(c.compositePixels().data.slice(i, i + 3));
};
/** How far a composite colour is from pure blue-violet (#6d28d9): small means shifted. */
const dist = (rgb: number[], hex: string) => {
  const t = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.hypot(rgb[0] - t[0], rgb[1] - t[1], rgb[2] - t[2]);
};
const sunInk = (c: PaintEditorController, threshold = 0.3) =>
  c.paintStroke({ points: line(), brushId: 'ink-pen', brush: { tip: { size: 24 }, photochromic: { uvColor: '#6d28d9', threshold } }, color: PALE, seed: 1 });
const waterInk = (c: PaintEditorController) =>
  c.paintStroke({ points: line(), brushId: 'ink-pen', brush: { tip: { size: 24 }, hydrochromic: { wetColor: '#0284c7', threshold: 0.3 } }, color: PALE, seed: 2 });
const water = (c: PaintEditorController, x0: number, x1: number) =>
  c.paintStroke({ points: line(60, x0, x1, 10), brushId: 'add-water', brush: { tip: { size: 50 } }, seed: 3 });

describe('chroma codes', () => {
  it('keeps the trigger in the top bit and the threshold in the low bits', () => {
    expect(chromaCode('photo', 0)).toBe(1);
    expect(chromaCode('photo', 1)).toBe(127);
    expect(chromaCode('hydro', 0.5)).toBe(128 + 64);
    expect(decodeChroma(0)).toBeNull();
    expect(decodeChroma(chromaCode('hydro', 0.3))).toEqual({ kind: 'hydro', threshold: expect.closeTo(0.3, 2) });
    expect(decodeChroma(chromaCode('photo', 0.8))).toEqual({ kind: 'photo', threshold: expect.closeTo(0.8, 2) });
  });
});

describe('photochromic ink', () => {
  it('shows its paint colour in the shade and its UV colour in the sun, and back', () => {
    const c = editor();
    sunInk(c);
    const shade = at(c, 100, 60);
    expect(dist(shade, PALE)).toBeLessThan(12);
    c.setUvLight({ on: true, strength: 1, ambient: 1 });
    expect(dist(at(c, 100, 60), '#6d28d9')).toBeLessThan(12);
    // The paper around it is untouched.
    expect(at(c, 100, 110)).toEqual([255, 255, 255]);
    c.setUvLight({ on: false });
    expect(at(c, 100, 60)).toEqual(shade);
  });

  it('shifts only past its threshold', () => {
    const c = editor();
    sunInk(c, 0.8);
    c.setUvLight({ on: true, strength: 0.4, ambient: 1 });
    expect(dist(at(c, 100, 60), PALE)).toBeLessThan(12);
    c.setUvLight({ strength: 1 });
    expect(dist(at(c, 100, 60), '#6d28d9')).toBeLessThan(12);
  });

  it('is covered by new paint and taken away by the eraser; one undo step with its stroke', () => {
    const c = editor();
    sunInk(c);
    const id = c.document.activeLayerId!;
    expect(readPixel(c.document.chroma![id], 100, 60)[3]).toBe(chromaCode('photo', 0.3));
    c.paintStroke({ points: line(60, 90, 170), brushId: 'ink-pen', brush: { tip: { size: 40 } }, color: '#222222', seed: 4 });
    expect(readPixel(c.document.chroma![id], 140, 60)[3]).toBe(0);
    expect(readPixel(c.document.chroma![id], 40, 60)[3]).toBe(chromaCode('photo', 0.3));
    c.paintStroke({ points: line(60, 20, 80), brushId: 'eraser-hard', brush: { tip: { size: 60 } } });
    expect(c.document.chroma?.[id]?.tiles.size ?? 0).toBe(0);
    c.undo();
    c.undo();
    expect(readPixel(c.document.chroma![id], 140, 60)[3]).toBe(chromaCode('photo', 0.3));
    c.undo();
    expect(c.document.chroma?.[id]?.tiles.size ?? 0).toBe(0);
  });

  it('is saved with the document and follows a duplicated layer', () => {
    const c = editor();
    sunInk(c);
    c.setUvLight({ on: true, strength: 1, ambient: 1 });
    const restored = editor();
    expect(restored.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    expect(restored.compositePixels().data).toEqual(c.compositePixels().data);
    const id = c.document.activeLayerId!;
    const dup = c.duplicateLayer(id);
    expect(c.document.chroma![typeof dup === 'string' ? dup : (dup as { id: string }).id]).toBe(c.document.chroma![id]);
  });
});

describe('merging chromic layers', () => {
  it('keeps the upper ink, and the lower ink only where the upper paint leaves it showing', () => {
    const c = editor();
    waterInk(c);
    const lower = c.document.activeLayerId!;
    const upper = c.addLayer({}).id;
    c.paintStroke({ points: line(60, 30, 90), brushId: 'ink-pen', brush: { tip: { size: 24 }, photochromic: { uvColor: '#6d28d9', threshold: 0.3 } }, color: PALE, seed: 5 });
    c.paintStroke({ points: line(60, 120, 170), brushId: 'ink-pen', brush: { tip: { size: 30 } }, color: '#222222', seed: 6 });
    const merged = c.mergeDown(upper).id;
    expect(merged).toBe(lower);
    const ch = c.document.chroma![merged];
    expect(readPixel(ch, 60, 60)[3]).toBe(chromaCode('photo', 0.3));
    expect(readPixel(ch, 105, 60)[3]).toBe(chromaCode('hydro', 0.3));
    expect(readPixel(ch, 150, 60)[3]).toBe(0);
  });
});

describe('hydrochromic ink', () => {
  it('shifts where the paper is wet, and back as it dries', () => {
    const c = editor();
    waterInk(c);
    const dry = at(c, 60, 60);
    expect(dist(dry, PALE)).toBeLessThan(12);
    water(c, 110, 170);
    expect(dist(at(c, 140, 60), '#0284c7')).toBeLessThan(30);
    expect(at(c, 60, 60)).toEqual(dry);
    c.dryPaint();
    expect(dist(at(c, 140, 60), PALE)).toBeLessThan(12);
  });
});

describe('chromic facets through the tools', () => {
  const call = async (reg: ToolRegistry, name: string, args: Record<string, unknown>) => {
    const r = await reg.callTool(name, args);
    return { error: r.isError ? (r.content[0] as { text: string }).text : null, data: r.structuredContent as Record<string, any> };
  };

  it('set_brush carries the inks to the engine; set_uv_light shifts photochromic ink', async () => {
    const c = editor();
    const reg = new ToolRegistry();
    reg.register(createPaintEditorToolProvider(c));
    expect((await call(reg, 'set_brush', { id: 'ink-pen', photochromic: { uvColor: '#6D28D9', threshold: 0.25 } })).error).toBeNull();
    expect(c.getState().brush.photochromic).toEqual({ uvColor: '#6d28d9', threshold: 0.25 });
    expect((await call(reg, 'paint_stroke', { points: line(), color: PALE, seed: 3 })).error).toBeNull();
    expect((await call(reg, 'set_uv_light', { on: true, ambient: 1 })).error).toBeNull();
    expect(dist(at(c, 100, 60), '#6d28d9')).toBeLessThan(12);
    expect((await call(reg, 'set_brush', { id: 'ink-pen', unset: ['photochromic'], hydrochromic: { wetColor: '#0284c7' } })).error).toBeNull();
    expect(c.getState().brush.photochromic).toBeUndefined();
    expect(c.getState().brush.hydrochromic).toEqual({ wetColor: '#0284c7', threshold: 0.3 });
  });

  it('check_brush refuses the inks outside the paint host; normalize drops them where no twin can lay them', async () => {
    const reg = new ToolRegistry();
    reg.register(createBrushLibraryToolProvider(createBrushLibrary(), { profile: BRUSH_HOST_PROFILES.paint }));
    const checked = await call(reg, 'check_brush', { id: 'sun-ink', host: 'canvas' });
    expect(checked.error).toBeNull();
    expect(checked.data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ facet: 'photochromic' })]));
    const paint = await call(reg, 'check_brush', { id: 'magic-water-ink', host: 'paint' });
    expect(paint.data.issues.some((i: { facet: string }) => i.facet === 'hydrochromic')).toBe(false);

    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'tool', tool: 'eraser', photochromic: { uvColor: '#ff0000' } }, problems).photochromic).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, behaviour: { surface: 'wet' }, hydrochromic: { wetColor: '#ff0000' } }, problems).hydrochromic).toBeUndefined();
    expect(problems.join(' ')).toMatch(/hydrochromic ink is laid dry/);
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, photochromic: {} }, problems).photochromic).toBeUndefined();
    expect(problems.join(' ')).toMatch(/needs uvColor/);
    const both = normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, photochromic: { uvColor: '#ff0000' }, hydrochromic: { wetColor: '#00ff00' } }, problems);
    expect(both.photochromic).toBeDefined();
    expect(both.hydrochromic).toBeUndefined();
    expect(resolveBrush(both).family).toBe('reactive');
  });

  it('presets resolve to dab brushes with their ink, and turning it off is kept as a removal', () => {
    for (const [id, facet] of [['sun-ink', 'photochromic'], ['sun-tint', 'photochromic'], ['magic-water-ink', 'hydrochromic'], ['rain-reveal', 'hydrochromic']] as const) {
      const r = resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!);
      expect(r.engine).toBe('dab');
      expect(r[facet]).toBeDefined();
    }
    const base = normalizePaintBrush({ id: 'p', name: 'P', engine: 'dab', hydrochromic: { wetColor: '#0284c7' } });
    const off = normalizePaintBrush({ id: 'p', name: 'P', engine: 'dab' });
    expect(engineChanges(base, off).hydrochromic).toBeNull();
  });

  it('the guides offer sunlight for photochromic ink and water for hydrochromic ink', () => {
    const c = editor();
    c.setBrush({ id: 'sun-ink' });
    let [g] = brushSpecialtyGuides(c.getState());
    expect(g).toMatchObject({ kind: 'photochromic', ready: false });
    const sun = g.actions.find((a) => a.id === 'sun-on')!;
    runBrushSpecialtyAction(c, sun);
    expect(c.getState().uvLight).toMatchObject({ on: true, ambient: 1 });
    [g] = brushSpecialtyGuides(c.getState());
    expect(g).toMatchObject({ kind: 'photochromic', ready: true });
    expect(g.actions.map((a) => a.id)).toEqual(['uv-off']);

    c.setBrush({ id: 'magic-water-ink' });
    [g] = brushSpecialtyGuides(c.getState());
    expect(g).toMatchObject({ kind: 'hydrochromic', ready: false });
    runBrushSpecialtyAction(c, g.actions[0]);
    expect(c.getState().brush.id).toBe('add-water');
  });
});

describe('chroma channel across strokes', () => {
  // Strokes 300 px apart sit in different 256 px tiles: a new stroke must not drop the earlier ones' tiles.
  const WIDE = 800;
  const xs = [40, 340, 640];
  const stroke = (x0: number) => [0, 1, 2, 3, 4].map((i) => ({ x: x0 + i * 15, y: 60, pressure: 1 }));
  const wideAt = (c: PaintEditorController, x: number) => {
    const i = (60 * WIDE + x) * 4;
    return Array.from(c.compositePixels().data.slice(i, i + 3));
  };

  it('keeps every photochromic stroke on a layer, so the sun turns them all', () => {
    const c = new PaintEditorController({ width: WIDE, height: H, paper: 'smooth' });
    xs.forEach((x, k) => c.paintStroke({ points: stroke(x), brushId: 'ink-pen', brush: { tip: { size: 24 }, photochromic: { uvColor: '#6d28d9', threshold: 0.3 } }, color: PALE, seed: k + 1 }));
    c.setUvLight({ on: true, strength: 1, ambient: 1 });
    for (const x of xs) expect(dist(wideAt(c, x + 30), '#6d28d9'), `stroke at x=${x}`).toBeLessThan(12);
  });

  it('keeps every hydrochromic stroke on a layer, so water turns them all', () => {
    const c = new PaintEditorController({ width: WIDE, height: H, paper: 'smooth', wet: { kernel: 'wasm', threads: 0, gpu: 'off' } });
    xs.forEach((x, k) => c.paintStroke({ points: stroke(x), brushId: 'ink-pen', brush: { tip: { size: 24 }, hydrochromic: { wetColor: '#0284c7', threshold: 0.3 } }, color: PALE, seed: k + 1 }));
    c.paintStroke({ points: [{ x: 20, y: 60, pressure: 1 }, { x: 780, y: 60, pressure: 1 }], brushId: 'add-water', brush: { tip: { size: 50 } }, seed: 9 });
    for (const x of xs) expect(dist(wideAt(c, x + 30), '#0284c7'), `stroke at x=${x}`).toBeLessThan(12);
  });
});
