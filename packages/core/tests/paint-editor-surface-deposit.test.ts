import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider, surfaceSliders } from '../src/paint-editor';
import {
  applySurfaceDeposit,
  DEFAULT_SURFACE_DEPOSIT,
  depositKeep,
  depositMultiplier,
  normalizeSurfaceDeposit,
  type SurfaceDeposit,
} from '../src/paint-editor/surface-deposit';
import { ToolRegistry } from '../src/tools/registry';
import { emptySurface, fillRect, readPixel, type TiledSurface } from '../src/raster/surface';

const pt = (x: number, y: number, pressure = 1) => ({ x, y, pressure });
const dep = (d: Partial<SurfaceDeposit>) => (normalizeSurfaceDeposit(d) as { deposit: SurfaceDeposit }).deposit;
const ok = (res: { isError?: boolean; structuredContent?: unknown; content: unknown[] }) => {
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  return res.structuredContent as any;
};
const errorText = (res: { content: unknown[] }) => (res.content[0] as { text: string }).text;

function setup(width = 96, height = 64) {
  const c = new PaintEditorController({ width, height, paper: 'smooth' });
  const r = new ToolRegistry({ validateArguments: true });
  r.register(createPaintEditorToolProvider(c, { namespace: '' }));
  return { c, r };
}

const layerSurface = (c: PaintEditorController): TiledSurface => (c.document.layers[0] as { surface: TiledSurface }).surface;

/** Total alpha and how many pixels hold any paint in a box. */
function coverage(s: TiledSurface, x0: number, y0: number, x1: number, y1: number) {
  let alpha = 0;
  let painted = 0;
  let opaque = 0;
  const alphas = new Set<number>();
  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const a = readPixel(s, x, y)[3];
      alpha += a;
      if (a > 0) painted++;
      if (a >= 250) opaque++;
      alphas.add(a);
    }
  }
  return { alpha, painted, opaque, distinct: alphas.size };
}

describe('surface deposit rules (#964)', () => {
  it('checks settings and fills the defaults', () => {
    expect(normalizeSurfaceDeposit({})).toEqual({ deposit: { ...DEFAULT_SURFACE_DEPOSIT } });
    expect(normalizeSurfaceDeposit({ pattern: 'spots' as never })).toEqual({ error: 'deposit: pattern "spots" is not one of even, noise, bands, rings.' });
    expect(normalizeSurfaceDeposit({ low: 2 })).toEqual({ error: 'deposit: low 2 is out of range; use 0..1.' });
    expect(normalizeSurfaceDeposit({ scale: 2 })).toEqual({ error: 'deposit: scale 2 is out of range; use 4..2048 px.' });
    expect(normalizeSurfaceDeposit({ repel: -0.1 })).toEqual({ error: 'deposit: repel -0.1 is out of range; use 0..1.' });
    expect(normalizeSurfaceDeposit({ bead: 100 })).toEqual({ error: 'deposit: bead 100 is out of range; use 1..64 px.' });
    expect(normalizeSurfaceDeposit({ seed: 1.5 })).toEqual({ error: 'deposit: seed 1.5 must be a whole number.' });
  });

  it('maps between low and full: noise patches, bands across their angle, rings round the centre', () => {
    const noise = dep({ pattern: 'noise', low: 0.2, scale: 16 });
    const values = Array.from({ length: 200 }, (_, i) => depositMultiplier(noise, (i * 7) % 96, Math.floor(i / 7), 96, 64));
    expect(Math.min(...values)).toBeGreaterThanOrEqual(0.2);
    expect(Math.max(...values)).toBeLessThanOrEqual(1);
    expect(Math.max(...values) - Math.min(...values)).toBeGreaterThan(0.3);
    const bands = dep({ pattern: 'bands', low: 0, scale: 20, angle: 0 });
    // Vertical stripes: the same down a column, different across.
    expect(depositMultiplier(bands, 3, 0, 96, 64)).toBeCloseTo(depositMultiplier(bands, 3, 40, 96, 64), 12);
    expect(depositMultiplier(bands, 3, 0, 96, 64)).not.toBeCloseTo(depositMultiplier(bands, 8, 0, 96, 64), 3);
    const rings = dep({ pattern: 'rings', low: 0, scale: 20 });
    expect(depositMultiplier(rings, 58, 31, 96, 64)).toBeCloseTo(depositMultiplier(rings, 37, 31, 96, 64), 12);
    expect(depositMultiplier(dep({ pattern: 'even' }), 5, 5, 96, 64)).toBe(1);
  });

  it('beads thin paint and keeps full-strength paint where it repels', () => {
    const d = dep({ pattern: 'even', repel: 0.5, bead: 3 });
    expect(depositKeep(d, 10, 10, 1, 96, 64)).toBe(1);
    const thin = Array.from({ length: 400 }, (_, i) => depositKeep(d, i % 20, Math.floor(i / 20), 0.2, 96, 64));
    expect(thin.every((k) => k === 0 || k === 1)).toBe(true);
    const kept = thin.filter((k) => k === 1).length / thin.length;
    expect(kept).toBeGreaterThan(0.1);
    expect(kept).toBeLessThan(0.7);
  });

  it('blends each changed pixel from before to after by what the ground keeps', () => {
    const before = fillRect(emptySurface(4), { x: 0, y: 0, width: 4, height: 1 }, [0, 0, 255, 255]);
    const after = fillRect(before, { x: 0, y: 0, width: 8, height: 1 }, [255, 0, 0, 255]);
    const half = applySurfaceDeposit(dep({ pattern: 'bands', low: 0.5, scale: 2048 }), before, after, { x: 0, y: 0 }, 1, 1);
    // Over blue: red and blue mixed; over nothing: red at about half alpha.
    const over = readPixel(half, 1, 0);
    expect(over[3]).toBe(255);
    expect(over[0]).toBeGreaterThan(60);
    expect(over[2]).toBeGreaterThan(40);
    const bare = readPixel(half, 6, 0);
    expect(bare[0]).toBe(255);
    expect(bare[3]).toBeGreaterThan(80);
    expect(bare[3]).toBeLessThan(255);
    // Untouched pixels and neutral rules leave the surface alone.
    expect(readPixel(half, 20, 0)).toEqual([0, 0, 0, 0]);
    expect(applySurfaceDeposit(dep({ pattern: 'even' }), before, after, { x: 0, y: 0 }, 1, 1)).toBe(after);
  });

  it('paints patchy on patchy gesso, records the rule, and replays the same pixels', async () => {
    const { c, r } = setup();
    ok(await r.callTool('set_surface', { id: 'patchy-gesso', deposit: { scale: 12, low: 0 } }));
    const stroke = ok(await r.callTool('paint_stroke', { brushId: 'ink-pen', color: '#000000', seed: 3, points: [pt(8, 20), pt(88, 20), pt(88, 40), pt(8, 40)] }));
    const recorded = c.getStrokes()[0];
    expect(recorded.deposit).toMatchObject({ pattern: 'noise', low: 0, scale: 12 });
    const patchy = coverage(layerSurface(c), 0, 0, 96, 64);
    expect(patchy.distinct).toBeGreaterThan(8);
    // Same stroke on a plain board: more paint, fewer levels.
    const plain = setup();
    ok(await plain.r.callTool('paint_stroke', { brushId: 'ink-pen', color: '#000000', seed: 3, points: [pt(8, 20), pt(88, 20), pt(88, 40), pt(8, 40)] }));
    const full = coverage(layerSurface(plain.c), 0, 0, 96, 64);
    expect(patchy.alpha).toBeLessThan(full.alpha * 0.85);
    // Replay on a plain surface still lays the recorded rule.
    const painted = layerSurface(c);
    ok(await r.callTool('set_surface', { id: 'smooth' }));
    c.undo();
    c.undo();
    expect(coverage(layerSurface(c), 0, 0, 96, 64).alpha).toBe(0);
    c.redo();
    expect(coverage(layerSurface(c), 0, 0, 96, 64).alpha).toBe(patchy.alpha);
    const re = c.replayStrokes({ strokeIds: [stroke.strokeId], dy: 0 });
    expect(re.bounds).toEqual(stroke.bounds);
    expect(c.getStrokes()[c.getStrokes().length - 1].deposit).toMatchObject({ pattern: 'noise', scale: 12 });
    expect(painted).toBeDefined();
  });

  it('shows a live stroke as the ground takes it, not at full strength until pen-up', async () => {
    // How much ink a live stroke shows: how much it darkens the sheet, before pen-up.
    const liveInk = async (surface: string, deposit?: Partial<SurfaceDeposit>) => {
      const { c, r } = setup();
      ok(await r.callTool('set_surface', { id: surface, ...(deposit ? { deposit } : {}) }));
      const blank = c.compositePixels().data.slice();
      const s = c.beginStroke({ brushId: 'ink-pen', color: '#000000', seed: 3, start: pt(8, 20) });
      s.push([pt(30, 20), pt(60, 20), pt(88, 20), pt(88, 40), pt(8, 40)]);
      const px = c.compositePixels().data;
      let ink = 0;
      for (let i = 0; i < px.length; i += 4) ink += blank[i] - px[i];
      s.end();
      c.dispose();
      return ink;
    };
    const plain = await liveInk('smooth');
    expect(plain).toBeGreaterThan(0);
    expect(await liveInk('patchy-gesso', { scale: 12, low: 0 })).toBeLessThan(plain * 0.85);
  });

  it('beads soft, thin strokes on a waxed board but takes full-strength ones', async () => {
    const { c, r } = setup();
    ok(await r.callTool('set_surface', { id: 'waxed-board' }));
    ok(await r.callTool('paint_stroke', { brushId: 'ink-pen', color: '#000000', seed: 1, points: [pt(8, 16), pt(88, 16)] }));
    const strong = coverage(layerSurface(c), 0, 8, 96, 24);
    ok(await r.callTool('paint_stroke', { brushId: 'airbrush', color: '#000000', seed: 1, points: [pt(8, 44, 0.3), pt(88, 44, 0.3)] }));
    const thin = coverage(layerSurface(c), 0, 32, 96, 64);
    const plain = setup();
    ok(await plain.r.callTool('paint_stroke', { brushId: 'ink-pen', color: '#000000', seed: 1, points: [pt(8, 16), pt(88, 16)] }));
    ok(await plain.r.callTool('paint_stroke', { brushId: 'airbrush', color: '#000000', seed: 1, points: [pt(8, 44, 0.3), pt(88, 44, 0.3)] }));
    const strongPlain = coverage(layerSurface(plain.c), 0, 8, 96, 24);
    const thinPlain = coverage(layerSurface(plain.c), 0, 32, 96, 64);
    expect(thinPlain.painted).toBeGreaterThan(0);
    expect(thin.painted).toBeLessThan(thinPlain.painted * 0.8);
    expect(strongPlain.opaque).toBeGreaterThan(0);
    expect(strong.opaque).toBe(strongPlain.opaque);
  });

  it('is one undo step, saves with the stroke, and leaves wet paint and tools alone', async () => {
    const { c, r } = setup();
    ok(await r.callTool('set_surface', { id: 'patchy-gesso' }));
    const labels = c.historyLabels().undo.length;
    ok(await r.callTool('paint_stroke', { brushId: 'ink-pen', color: '#000000', points: [pt(8, 20), pt(80, 20)] }));
    expect(c.historyLabels().undo.length).toBe(labels + 1);
    const saved = JSON.parse(JSON.stringify(c.getStrokes()[0]));
    expect(saved.deposit.pattern).toBe('noise');
    ok(await r.callTool('paint_stroke', { brushId: 'eraser-hard', points: [pt(8, 20), pt(30, 20)] }));
    expect(c.getStrokes()[1].deposit).toBeUndefined();
  });

  it('takes deposit through set_surface and the sliders, and refuses bad values', async () => {
    const { c, r } = setup();
    const res = await r.callTool('set_surface', { id: 'smooth', deposit: { repel: 3 } });
    expect(res.isError).toBe(true);
    const bad = await (async () => {
      try {
        c.setSurface({ id: 'smooth', deposit: { low: 4 } });
        return '';
      } catch (e) {
        return (e as Error).message;
      }
    })();
    expect(bad).toBe('deposit: low 4 is out of range; use 0..1.');
    expect(errorText(res)).toMatch(/repel/);
    ok(await r.callTool('set_surface', { id: 'waxed-board' }));
    expect(c.getSurface().surface.settings).toMatchObject({ deposit: { pattern: 'even', repel: 0.6, bead: 4 } });
    expect(surfaceSliders(c.getSurface().surface).map((x) => x.path)).toEqual(['deposit.low', 'deposit.repel', 'deposit.scale']);
    c.setSurfaceValue('deposit.repel', 0.2);
    expect(c.getSurface().surface.settings).toMatchObject({ deposit: { repel: 0.2 } });
    ok(await r.callTool('set_surface', { id: 'smooth' }));
    expect(c.getSurface().surface.settings?.deposit).toBeUndefined();
    ok(await r.callTool('paint_stroke', { brushId: 'ink-pen', color: '#000000', points: [pt(8, 20), pt(80, 20)] }));
    expect(c.getStrokes()[0].deposit).toBeUndefined();
  });
});
