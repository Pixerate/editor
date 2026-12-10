import { describe, expect, it } from 'vitest';
import {
  GROUND_TIME_BUTTON,
  PaintEditorController,
  PaintEditorError,
  createPaintEditorToolProvider,
  healLayer,
  healShare,
  normalizeGroundMemory,
  rememberLoss,
  surfaceSliders,
} from '../src/paint-editor';
import { emptySurface, readPixel, solidSurface } from '../src/raster/surface';
import { ToolRegistry } from '../src/tools/registry';

const editor = () => new PaintEditorController({ width: 48, height: 32, paper: 'cold-pressed' });

function setup() {
  const c = editor();
  const r = new ToolRegistry();
  r.register(createPaintEditorToolProvider(c), { prefix: false });
  return { c, r };
}

const ok = (res: { isError?: boolean; structuredContent?: unknown; content: unknown[] }) => {
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  return res.structuredContent as any;
};
const errorText = (res: { content: unknown[] }) => (res.content[0] as { text: string }).text;

/** The active layer's pixel at (x, y), straight RGBA. */
const pixel = (c: PaintEditorController, x: number, y: number) => {
  const l = c.document.layers.find((x) => x.id === c.document.activeLayerId) as { surface: Parameters<typeof readPixel>[0] };
  return readPixel(l.surface, x, y);
};

describe('ground memory core (#965)', () => {
  it('checks its settings and fills the defaults', () => {
    expect(normalizeGroundMemory({})).toEqual({ memory: { halfLife: 1, show: 1, whileClosed: false } });
    expect(normalizeGroundMemory({ halfLife: 0 })).toEqual({ error: 'memory: halfLife 0 is out of range; use 0.05..1000 ground hours.' });
    expect(normalizeGroundMemory({ show: 2 })).toEqual({ error: 'memory: show 2 is out of range; use 0.05..1.' });
    expect(normalizeGroundMemory({ whileClosed: 'yes' as unknown as boolean })).toEqual({ error: 'memory: whileClosed must be true or false.' });
  });

  it('brings back half of what is remembered in one half-life', () => {
    expect(healShare(0, 1)).toBe(0);
    expect(healShare(1, 1)).toBeCloseTo(0.5, 12);
    expect(healShare(2, 1)).toBeCloseTo(0.75, 12);
  });

  it('remembers what a change took off, scaled by show, and lays it back under the paint', () => {
    const rect = { x: 0, y: 0, width: 4, height: 4 };
    const red = solidSurface(4, rect, 0xff0000ff);
    const erased = emptySurface(4);
    const memory = rememberLoss(undefined, red, erased, 1)!;
    expect(readPixel(memory, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(rememberLoss(memory, erased, erased, 1)).toBe(memory);
    const half = healLayer(erased, memory, 0.5);
    expect(readPixel(half.surface, 1, 1)).toEqual([255, 0, 0, 128]);
    expect(readPixel(half.memory!, 1, 1)[3]).toBe(127);
    expect(half.restored).toBe(16);
    const all = healLayer(half.surface, half.memory!, 1);
    expect(readPixel(all.surface, 1, 1)).toEqual([255, 0, 0, 255]);
    expect(all.memory).toBeUndefined();
    // A palimpsest remembers only a share.
    const ghost = rememberLoss(undefined, red, erased, 0.25)!;
    expect(readPixel(ghost, 0, 0)).toEqual([255, 0, 0, 64]);
  });

  it('shows nothing through opaque paint laid since, and uses up the memory there', () => {
    const rect = { x: 0, y: 0, width: 2, height: 2 };
    const memory = rememberLoss(undefined, solidSurface(4, rect, 0xff0000ff), emptySurface(4), 1)!;
    const blue = solidSurface(4, rect, 0x0000ffff);
    const r = healLayer(blue, memory, 1);
    expect(r.surface).toBe(blue);
    expect(r.restored).toBe(0);
    expect(r.memory).toBeUndefined();
  });
});

describe('ground memory in the editor (#965)', () => {
  it('heals a cleared layer on healing gesso as ground time passes, each step one undo step', () => {
    const c = editor();
    c.setSurface({ id: 'healing-gesso' });
    c.fillLayer({ color: '#ff0000' });
    c.clearLayer();
    expect(pixel(c, 5, 5)[3]).toBe(0);
    const mem = c.getGroundMemory();
    expect(mem.remembers).toBe(true);
    expect(mem.memory).toEqual({ halfLife: 1, show: 1, whileClosed: false });
    expect(mem.layers).toEqual([{ layerId: c.document.activeLayerId, pixels: 48 * 32, bounds: { x: 0, y: 0, width: 48, height: 32 } }]);
    const r = c.advanceGroundTime(1);
    expect(r).toMatchObject({ hours: 1, groundHours: 1, share: 0.5, restored: 48 * 32 });
    expect(pixel(c, 5, 5)).toEqual([255, 0, 0, 128]);
    expect(c.getState().undoLabel).toBe('Ground time');
    c.undo();
    expect(pixel(c, 5, 5)[3]).toBe(0);
    expect(c.getGroundMemory().layers[0].pixels).toBe(48 * 32);
    c.redo();
    c.advanceGroundTime(1000);
    expect(pixel(c, 5, 5)).toEqual([255, 0, 0, 255]);
    expect(c.getGroundMemory().layers).toEqual([]);
  });

  it('remembers an eraser stroke and runs ground time at the clock rate', () => {
    const c = editor();
    c.setSurface({ id: 'healing-gesso', clock: { rate: 2 } });
    c.fillLayer({ color: '#00ff00' });
    c.paintStroke({ brushId: 'eraser-hard', points: [{ x: 4, y: 16, pressure: 1 }, { x: 44, y: 16, pressure: 1 }] });
    expect(pixel(c, 24, 16)[3]).toBeLessThan(255);
    const before = c.getGroundMemory().layers[0].pixels;
    expect(before).toBeGreaterThan(0);
    const r = c.advanceGroundTime(1);
    expect(r.groundHours).toBe(2);
    expect(r.share).toBe(0.75);
    expect(pixel(c, 24, 16)[1]).toBe(255);
  });

  it('does not remember a layer moved, and forgets when the surface stops remembering', () => {
    const c = editor();
    c.setSurface({ id: 'palimpsest-vellum' });
    c.fillLayer({ color: '#0000ff' });
    c.clearLayer();
    expect(c.getGroundMemory().layers[0].pixels).toBe(48 * 32);
    expect(c.getGroundMemory().memory).toEqual({ halfLife: 6, show: 0.35, whileClosed: true });
    c.advanceGroundTime(1000);
    // A palimpsest brings back only a ghost.
    expect(pixel(c, 3, 3)).toEqual([0, 0, 255, 89]);
    c.fillLayer({ color: '#0000ff' });
    c.clearLayer();
    c.setSurface({ id: 'cold-pressed' });
    expect(c.getGroundMemory()).toMatchObject({ remembers: false, memory: null, layers: [] });
    expect(c.document.groundMemory).toBeUndefined();
  });

  it('forgets one layer or all, and refuses ground time on a surface that does not remember', () => {
    const c = editor();
    expect(() => c.advanceGroundTime(1)).toThrow(PaintEditorError);
    c.setSurface({ id: 'healing-gesso' });
    c.fillLayer({ color: '#ff0000' });
    c.clearLayer();
    expect(() => c.forgetGroundMemory('nope')).toThrow('Layer "nope" not found; use a pixel layer id from list_layers.');
    expect(c.forgetGroundMemory()).toEqual({ forgotten: 48 * 32, layers: [c.document.activeLayerId] });
    expect(c.getState().undoLabel).toBe('Forget ground memory');
    expect(c.advanceGroundTime(5)).toMatchObject({ restored: 0, layers: [] });
    expect(pixel(c, 1, 1)[3]).toBe(0);
  });

  it('saves the memory and catches up the time a whileClosed ground was closed', () => {
    const c = editor();
    c.setSurface({ id: 'healing-gesso', memory: { whileClosed: true } });
    c.fillLayer({ color: '#ff0000' });
    c.clearLayer();
    const saved = JSON.parse(JSON.stringify(c.toJSON()));
    expect(saved.extensions?.groundMemory ?? saved.groundMemory).toBeDefined();
    const d = editor();
    expect(d.loadJSON(saved)).toEqual([]);
    const at = d.document.groundTimeAt!;
    expect(typeof at).toBe('number');
    expect(d.getGroundMemory(at + 3_600_000).pendingHours).toBe(1);
    const r = d.catchUpGroundTime(at + 3_600_000)!;
    expect(r).toMatchObject({ hours: 1, share: 0.5 });
    expect(d.getState().undoLabel).toBe('Ground time while closed');
    expect(d.document.groundTimeAt).toBe(at + 3_600_000);
    expect(d.catchUpGroundTime(at + 3_600_000)).toBeNull();
    const l = d.document.layers[0] as { surface: Parameters<typeof readPixel>[0] };
    expect(readPixel(l.surface, 2, 2)).toEqual([255, 0, 0, 128]);
  });

  it('shows memory sliders and the ground-time button for a remembering surface', () => {
    const c = editor();
    c.setSurface({ id: 'healing-gesso' });
    expect(surfaceSliders(c.document.surface!).map((s) => s.path)).toEqual(['memory.halfLife', 'memory.show']);
    c.setSurfaceValue('memory.show', 0.5);
    expect(c.getGroundMemory().memory?.show).toBe(0.5);
    expect(GROUND_TIME_BUTTON.hours).toBe(1);
  });
});

describe('ground memory tools (#965)', () => {
  it('reads, advances, catches up and forgets through the registry', async () => {
    const { c, r } = setup();
    expect(ok(await r.callTool('get_ground_memory', {}))).toMatchObject({ remembers: false, layers: [], pendingHours: 0 });
    expect(errorText(await r.callTool('advance_ground_time', { hours: 1 }))).toContain('neither remembers paint nor lives');
    ok(await r.callTool('set_surface', { id: 'healing-gesso', memory: { halfLife: 2 } }));
    c.fillLayer({ color: '#ff0000' });
    c.clearLayer();
    expect(ok(await r.callTool('get_ground_memory', {})).layers[0].pixels).toBe(48 * 32);
    expect(errorText(await r.callTool('advance_ground_time', { hours: 0 }))).toMatch(/hours/);
    expect(errorText(await r.callTool('advance_ground_time', { hours: 2000 }))).toMatch(/hours/);
    expect(ok(await r.callTool('advance_ground_time', { hours: 2 }))).toMatchObject({ groundHours: 2, share: 0.5, restored: 48 * 32 });
    expect((await r.callTool('catch_up_ground_time', {})).isError).toBeFalsy();
    expect(ok(await r.callTool('forget_ground_memory', { layerId: c.document.activeLayerId }))).toEqual({ forgotten: 48 * 32, layers: [c.document.activeLayerId] });
    expect(errorText(await r.callTool('set_surface', { id: 'healing-gesso', memory: { show: 0 } }))).toBeTruthy();
  });
});
