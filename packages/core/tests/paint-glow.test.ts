import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { advanceGlowCharge, daylightOf, glowExposure, glowGain, sceneUv } from '../src/paint-editor/glow';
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
const at = (c: PaintEditorController, x: number, y: number) => {
  const i = (y * W + x) * 4;
  return Array.from(c.compositePixels().data.slice(i, i + 3));
};
const lum = (rgb: number[]) => 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
const glowStroke = (c: PaintEditorController, y = 60) => c.paintStroke({ points: line(y), brushId: 'glow-paint', color: '#e6f2dc', seed: 1 });

describe('room light and glow charge', () => {
  it('combines the room light with the UV light into one daylight', () => {
    const uvOff = { on: false, strength: 1, ambient: 0.15 };
    const uvOn = { on: true, strength: 1, ambient: 0.15 };
    expect(daylightOf({ level: 1 }, uvOff)).toBe(1);
    expect(daylightOf({ level: 0.5 }, uvOn)).toBeCloseTo(0.075);
    expect(sceneUv({ level: 1 }, uvOff).on).toBe(false);
    expect(sceneUv({ level: 0 }, uvOff)).toEqual({ on: true, strength: 0, ambient: 0 });
    expect(sceneUv({ level: 1 }, uvOn)).toEqual(uvOn);
    expect(glowExposure({ level: 0 }, uvOn)).toBe(1);
    expect(glowGain(0.6, 1)).toBe(0);
    expect(glowGain(0.6, 0)).toBe(0.6);
  });

  it('charges toward the light it sees and decays toward it in the dark, composably', () => {
    expect(advanceGlowCharge(0, 10, 1)).toBeGreaterThan(0.99);
    expect(advanceGlowCharge(1, 60, 0)).toBeCloseTo(Math.exp(-1));
    const twice = advanceGlowCharge(advanceGlowCharge(1, 30, 0), 30, 0);
    expect(twice).toBeCloseTo(advanceGlowCharge(1, 60, 0), 10);
    expect(advanceGlowCharge(0.2, 5, 0.2)).toBe(0.2);
  });
});

describe('glow-in-the-dark paint', () => {
  it('shows its daylight colour in a lit room, and glows in its own colour in the dark', () => {
    const c = editor();
    glowStroke(c);
    const lit = at(c, 100, 60);
    expect(Math.abs(lit[0] - 0xe6)).toBeLessThan(10);
    expect(at(c, 100, 110)).toEqual([255, 255, 255]);
    c.setRoomLight({ level: 0 });
    const dark = at(c, 100, 60);
    // Green glow, not the daylight colour.
    expect(dark[1]).toBeGreaterThan(200);
    expect(dark[1] - dark[0]).toBeGreaterThan(20);
    expect(dark[1] - dark[2]).toBeGreaterThan(20);
    // The paper is dark, apart from the glow's halo near the stroke.
    expect(lum(at(c, 100, 115))).toBeLessThan(5);
    expect(lum(at(c, 100, 72))).toBeGreaterThan(lum(at(c, 100, 115)));
    c.setRoomLight({ level: 1 });
    expect(at(c, 100, 60)).toEqual(lit);
  });

  it('fades as time passes in the dark and recharges in the light', () => {
    const c = editor();
    glowStroke(c);
    c.setRoomLight({ level: 0 });
    const full = lum(at(c, 100, 60));
    expect(c.advanceGlow(120).charge).toBeCloseTo(Math.exp(-2));
    const faded = lum(at(c, 100, 60));
    expect(faded).toBeLessThan(full * 0.7);
    c.setRoomLight({ level: 1 });
    c.advanceGlow(20);
    c.setRoomLight({ level: 0 });
    expect(lum(at(c, 100, 60))).toBeCloseTo(full, 0);
    expect(() => c.advanceGlow(0)).toThrow(/out of range/);
    expect(() => c.setRoomLight({ level: 2 })).toThrow(/out of range/);
  });

  it('keeps light paint lit and hides ordinary paint in the dark', () => {
    const c = editor();
    c.paintStroke({ points: line(40), brushId: 'ink-pen', brush: { tip: { size: 14 } }, color: '#c2410c', seed: 4 });
    c.paintStroke({ points: line(80), brushId: 'ink-pen', brush: { tip: { size: 14 }, light: { amount: 0.9 } }, color: '#facc15', seed: 5 });
    c.setRoomLight({ level: 0 });
    expect(lum(at(c, 100, 40))).toBeLessThan(5);
    expect(lum(at(c, 100, 80))).toBeGreaterThan(150);
  });

  it('is covered by new paint, saved with the document with the room light and charge, and follows a duplicated layer', () => {
    const c = editor();
    glowStroke(c);
    const id = c.document.activeLayerId!;
    expect(readPixel(c.document.phosphor![id], 100, 60)[3]).toBeGreaterThan(200);
    c.paintStroke({ points: line(60, 120, 170), brushId: 'ink-pen', brush: { tip: { size: 40 } }, color: '#222222', seed: 6 });
    expect(readPixel(c.document.phosphor![id], 150, 60)[3]).toBe(0);
    c.setRoomLight({ level: 0.2 });
    c.advanceGlow(45);
    const restored = editor();
    expect(restored.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    expect(restored.getRoomLight()).toEqual({ level: 0.2 });
    expect(restored.getGlow().charge).toBeCloseTo(c.getGlow().charge, 5);
    expect(restored.compositePixels().data).toEqual(c.compositePixels().data);
    const dup = c.duplicateLayer(id);
    expect(c.document.phosphor![dup.id]).toBe(c.document.phosphor![id]);
    c.undo();
    c.undo();
    expect(readPixel(c.document.phosphor![id], 150, 60)[3]).toBeGreaterThan(200);
  });

  it('the Darkroom surface turns the room light off, and the next surface turns it back on as one undo step', () => {
    const c = editor();
    c.setSurface({ id: 'darkroom' });
    expect(c.getRoomLight().level).toBe(0);
    c.setSurface({ id: 'smooth' });
    expect(c.getRoomLight().level).toBe(1);
    c.undo();
    expect(c.getRoomLight().level).toBe(0);
  });
});

describe('glow-in-the-dark through the tools', () => {
  const call = async (reg: ToolRegistry, name: string, args: Record<string, unknown>) => {
    const r = await reg.callTool(name, args);
    return { error: r.isError ? (r.content[0] as { text: string }).text : null, data: r.structuredContent as Record<string, any> };
  };

  it('set_brush carries phosphor; set_room_light, get_room_light and advance_glow close the loop', async () => {
    const c = editor();
    const reg = new ToolRegistry();
    reg.register(createPaintEditorToolProvider(c));
    expect((await call(reg, 'set_brush', { id: 'ink-pen', phosphor: { color: '#5CE1FF' } })).error).toBeNull();
    expect(c.getState().brush.phosphor).toEqual({ color: '#5ce1ff', amount: 0.8 });
    expect((await call(reg, 'paint_stroke', { points: line(), color: '#e0eef2', seed: 3 })).error).toBeNull();
    const dark = await call(reg, 'set_room_light', { level: 0 });
    expect(dark.error).toBeNull();
    expect(dark.data).toMatchObject({ level: 0, charge: 1, daylight: 0, glowing: 1, phosphorLayerIds: [c.document.activeLayerId] });
    const later = await call(reg, 'advance_glow', { seconds: 60 });
    expect(later.data.charge).toBeCloseTo(Math.exp(-1));
    expect(later.data.seconds).toBe(60);
    expect((await call(reg, 'get_room_light', {})).data).toMatchObject({ level: 0, charge: later.data.charge });
    expect((await call(reg, 'set_room_light', {})).error).toMatch(/level/);
    expect((await call(reg, 'set_room_light', { level: -1 })).error).toMatch(/level/);
    expect((await call(reg, 'advance_glow', { seconds: 5000 })).error).toMatch(/seconds/);
  });

  it('check_brush refuses phosphor outside the paint host; normalize drops it where no twin can lay it', async () => {
    const reg = new ToolRegistry();
    reg.register(createBrushLibraryToolProvider(createBrushLibrary(), { profile: BRUSH_HOST_PROFILES.paint }));
    const checked = await call(reg, 'check_brush', { id: 'glow-paint', host: 'canvas' });
    expect(checked.data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ facet: 'phosphor' })]));
    const paint = await call(reg, 'check_brush', { id: 'glow-pen', host: 'paint' });
    expect(paint.data.issues.some((i: { facet: string }) => i.facet === 'phosphor')).toBe(false);

    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'tool', tool: 'eraser', phosphor: {} }, problems).phosphor).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, behaviour: { surface: 'wet' }, phosphor: {} }, problems).phosphor).toBeUndefined();
    expect(problems.join(' ')).toMatch(/glow-in-the-dark paint is laid dry/);
    const dab = normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, phosphor: { amount: 0.5 } }, []);
    expect(resolveBrush(dab).phosphor).toEqual({ color: '#7dff9a', amount: 0.5 });
    expect(resolveBrush(dab).family).toBe('glow');
  });

  it('presets resolve with phosphor, and turning it off is kept as a removal', () => {
    for (const id of ['glow-paint', 'glow-pen', 'faint-glow']) {
      const r = resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!);
      expect(r.engine).toBe('dab');
      expect(r.phosphor).toBeDefined();
    }
    const base = normalizePaintBrush({ id: 'p', name: 'P', engine: 'dab', phosphor: { amount: 0.5 } });
    const off = normalizePaintBrush({ id: 'p', name: 'P', engine: 'dab' });
    expect(engineChanges(base, off).phosphor).toBeNull();
  });

  it('the guide offers lights off, then time passing and lights on', () => {
    const c = editor();
    c.setBrush({ id: 'glow-paint' });
    let [g] = brushSpecialtyGuides(c.getState());
    expect(g).toMatchObject({ kind: 'phosphor', ready: false });
    runBrushSpecialtyAction(c, g.actions.find((a) => a.id === 'lights-off')!);
    expect(c.getRoomLight().level).toBe(0);
    [g] = brushSpecialtyGuides(c.getState());
    expect(g).toMatchObject({ kind: 'phosphor', ready: true });
    expect(g.actions.map((a) => a.id)).toEqual(['let-time-pass', 'lights-on']);
    for (let i = 0; i < 10; i++) runBrushSpecialtyAction(c, g.actions[0]);
    [g] = brushSpecialtyGuides(c.getState());
    expect(g.ready).toBe(false);
    expect(g.status).toMatch(/faded/);
  });
});
