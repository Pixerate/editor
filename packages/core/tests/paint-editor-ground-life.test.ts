import { describe, expect, it } from 'vitest';
import {
  PaintEditorController,
  createPaintEditorToolProvider,
  normalizeGroundLife,
  sporeSite,
  sporesOwed,
  surfaceSliders,
} from '../src/paint-editor';
import { ToolRegistry } from '../src/tools/registry';

const editor = () => new PaintEditorController({ width: 96, height: 64, paper: 'cold-pressed' });

const ok = (res: { isError?: boolean; structuredContent?: unknown; content: unknown[] }) => {
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  return res.structuredContent as any;
};
const errorText = (res: { content: unknown[] }) => (res.content[0] as { text: string }).text;

describe('living ground core (#965)', () => {
  it('checks its settings and fills the defaults', () => {
    expect(normalizeGroundLife({})).toEqual({
      life: { spores: 2, growth: 120, size: 16, color: '#5d6b3c', reach: 8, appetite: 0.8, digest: 0.2, glow: 0, whileClosed: false },
    });
    expect(normalizeGroundLife({ spores: 0 })).toEqual({ error: 'life: spores 0 is out of range; use 0.1..32 per ground hour.' });
    expect(normalizeGroundLife({ growth: 1000 })).toEqual({ error: 'life: growth 1000 is out of range; use 1..480 culture ticks per ground hour.' });
    expect(normalizeGroundLife({ color: 'green' })).toEqual({ error: 'life: color "green" must be a #rrggbb hex colour.' });
    expect(normalizeGroundLife({ whileClosed: 1 as unknown as boolean })).toEqual({ error: 'life: whileClosed must be true or false.' });
    expect(normalizeGroundLife({ color: '#ABCDEF' })).toMatchObject({ life: { color: '#abcdef' } });
  });

  it('carries the fraction of a spore over to later hours', () => {
    expect(sporesOwed(0, 0.25, 2)).toEqual({ count: 0, carry: 500 });
    expect(sporesOwed(500, 0.25, 2)).toEqual({ count: 1, carry: 0 });
    expect(sporesOwed(0, 1000, 32)).toEqual({ count: 64, carry: 0 });
  });

  it('lands a spore on paint when it finds some, else on bare ground, the same every time', () => {
    const bare = sporeSite(3, 7, 96, 64, () => false);
    expect(sporeSite(3, 7, 96, 64, () => false)).toEqual(bare);
    expect(bare.x).toBeGreaterThanOrEqual(0);
    expect(bare.x).toBeLessThan(96);
    const onPaint = sporeSite(3, 7, 96, 64, (x) => x < 48);
    expect(onPaint.x).toBeLessThan(48);
  });
});

describe('living ground (#965)', () => {
  it('sows spores into the lowest paint layer and grows them through the paint, one undo step', () => {
    const c = editor();
    c.setSurface({ id: 'mould-linen' });
    c.fillLayer({ color: '#d0a040' });
    const layerId = c.document.layers[0]!.id;
    expect(c.getGroundLife()).toMatchObject({ lives: true, layerId, sown: 0, tipsAlive: 0, pendingHours: 0 });
    const before = c.document.layers[0];
    const r = c.advanceGroundTime(1);
    expect(r.share).toBe(0);
    expect(r.life).toMatchObject({ layerId, sown: 2, ticks: 120 });
    expect(r.life!.segmentsAdded).toBeGreaterThan(0);
    expect(c.getState().undoLabel).toBe('Ground time');
    expect(c.document.layers[0]).not.toBe(before);
    expect(c.getGroundLife().sown).toBe(2);
    expect(c.getCultures().layers[0]?.layerId).toBe(layerId);
    c.undo();
    expect(c.document.layers[0]).toBe(before);
    expect(c.getGroundLife().sown).toBe(0);
  });

  it('grows the same colony for the same ground time', () => {
    const run = () => {
      const c = editor();
      c.setSurface({ id: 'mould-linen' });
      c.fillLayer({ color: '#d0a040' });
      c.advanceGroundTime(0.5);
      c.advanceGroundTime(0.5);
      const id = c.document.layers[0]!.id;
      return JSON.stringify({ tips: c.document.cultures?.[id]?.tips, pixels: [...(c.document.layers[0] as any).surface.tiles.values()].map((t: any) => Array.from(t.data as Uint8ClampedArray).reduce((a, b) => (a * 31 + b) | 0, 0)) });
    };
    expect(run()).toBe(run());
  });

  it('sows nothing when no layer can take it, and stops sowing when the surface stops living', () => {
    const c = editor();
    c.setSurface({ id: 'mould-linen' });
    c.updateLayer(c.document.layers[0]!.id, { visible: false });
    expect(c.getGroundLife().layerId).toBeNull();
    expect(c.advanceGroundTime(1).life).toMatchObject({ layerId: null, sown: 0, ticks: 0 });
    c.setSurface({ id: 'healing-gesso' });
    expect(c.getGroundLife()).toMatchObject({ lives: false, life: null, layerId: null });
    expect(c.document.groundLife).toBeUndefined();
    expect(c.advanceGroundTime(1).life).toBeNull();
  });

  it('saves its sowing and catches up the time a whileClosed ground was closed', () => {
    const c = editor();
    c.setSurface({ id: 'mould-linen' });
    c.fillLayer({ color: '#d0a040' });
    c.advanceGroundTime(1);
    const saved = JSON.parse(JSON.stringify(c.toJSON()));
    const d = editor();
    expect(d.loadJSON(saved)).toEqual([]);
    expect(d.getGroundLife().sown).toBe(2);
    const at = d.document.groundTimeAt!;
    expect(typeof at).toBe('number');
    expect(d.getGroundLife(at + 2 * 3_600_000).pendingHours).toBe(2);
    const r = d.catchUpGroundTime(at + 2 * 3_600_000)!;
    expect(r.life).toMatchObject({ sown: 4, ticks: 240 });
    expect(d.getState().undoLabel).toBe('Ground time while closed');
    expect(d.getGroundLife().sown).toBe(6);
  });

  it('shows life sliders for a living surface', () => {
    const c = editor();
    c.setSurface({ id: 'mould-linen' });
    expect(surfaceSliders(c.document.surface!).map((s) => s.path)).toEqual(['life.spores', 'life.growth', 'life.digest']);
    c.setSurfaceValue('life.spores', 4);
    expect(c.getGroundLife().life?.spores).toBe(4);
  });
});

describe('living ground tools (#965)', () => {
  it('reads and advances a living ground through the registry', async () => {
    const c = editor();
    const r = new ToolRegistry();
    r.register(createPaintEditorToolProvider(c), { prefix: false });
    expect(ok(await r.callTool('get_ground_life', {}))).toMatchObject({ lives: false, life: null, sown: 0 });
    expect(errorText(await r.callTool('set_surface', { id: 'mould-linen', life: { size: 2 } }))).toContain('/life/size');
    ok(await r.callTool('set_surface', { id: 'mould-linen', life: { spores: 4, glow: 0.5 } }));
    c.fillLayer({ color: '#d0a040' });
    expect(ok(await r.callTool('advance_ground_time', { hours: 1 })).life).toMatchObject({ sown: 4, ticks: 120 });
    expect(ok(await r.callTool('get_ground_life', {}))).toMatchObject({ lives: true, sown: 4, life: { spores: 4, glow: 0.5 } });
  });
});
