import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { echoMap, echoStateFromJSON, echoStrength, normalizeEcho, strokeCenter, MAX_PENDING_ECHOES } from '../src/paint-editor/echo';
import { applyAffine } from '../src/paint-editor/strokes';
import { normalizeBrushSpec, resolveBrush } from '../src/brushes';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel, type TiledSurface } from '../src/raster/surface';

const pt = (x: number, y: number, pressure = 1) => ({ x, y, pressure });
const ok = (res: { isError?: boolean; structuredContent?: unknown; content: unknown[] }) => {
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  return res.structuredContent as any;
};
const errorText = (res: { isError?: boolean; content: unknown[] }) => {
  expect(res.isError).toBe(true);
  return (res.content[0] as { text: string }).text;
};

function setup(width = 240, height = 160) {
  const c = new PaintEditorController({ width, height, paper: 'smooth' });
  const r = new ToolRegistry({ validateArguments: true });
  r.register(createPaintEditorToolProvider(c, { namespace: '' }));
  return { c, r };
}

const surface = (c: PaintEditorController): TiledSurface => (c.document.layers[0] as { surface: TiledSurface }).surface;

function painted(s: TiledSurface, x0: number, y0: number, x1: number, y1: number): number {
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (readPixel(s, x, y)[3] > 0) n++;
  return n;
}

function pixels(c: PaintEditorController, w = 240, h = 160): string {
  const s = surface(c);
  const out: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push(...readPixel(s, x, y));
  return out.join(',');
}

/** An echo-ink stroke whose echoes move 60 px right each time. */
const stroke = { brushId: 'echo-ink', brush: { echo: { count: 2, delay: 1, dx: 60, dy: 0 } }, color: '#112266', seed: 3, points: [pt(30, 40), pt(30, 100)] };

describe('echo settings', () => {
  it('normalizes into range and rounds the count', () => {
    expect(normalizeEcho({ count: 12.4, delay: 0, decay: 2, dx: 900, dy: -900, rotate: 400, scale: 9 })).toEqual({ count: 8, delay: 0.1, decay: 0.9, dx: 500, dy: -500, rotate: 90, scale: 1.5 });
    expect(normalizeEcho({})).toEqual({ count: 3, delay: 1, decay: 0.3, dx: 16, dy: 16, rotate: 0, scale: 1 });
  });

  it('maps echo n by the drift step n times about the stroke centre', () => {
    const e = normalizeEcho({ dx: 10, dy: 0, rotate: 90, scale: 1 });
    const c = { x: 50, y: 50 };
    expect(echoMap(e, c, 0)).toEqual([1, 0, 0, 1, 0, 0]);
    const one = applyAffine(echoMap(e, c, 1), 60, 50);
    expect(one.x).toBeCloseTo(60);
    expect(one.y).toBeCloseTo(60);
    const two = applyAffine(echoMap(e, c, 2), 60, 50);
    expect(two.x).toBeCloseTo(50);
    expect(two.y).toBeCloseTo(60);
    expect(echoStrength(normalizeEcho({ decay: 0.5 }), 2)).toBe(0.25);
    expect(strokeCenter([pt(0, 0), pt(10, 20)])).toEqual({ x: 5, y: 10 });
  });

  it('reads saved state and rejects what is not one', () => {
    expect(echoStateFromJSON(null)).toBeNull();
    expect(echoStateFromJSON({ clock: -1, next: 1, pending: [] })).toBeNull();
    expect(echoStateFromJSON({ clock: 2, next: 3, pending: [{ id: 'e1', strokeId: 's1', n: 1, at: 3 }, { bad: true }] })).toEqual({ clock: 2, next: 3, pending: [{ id: 'e1', strokeId: 's1', n: 1, at: 3 }] });
  });

  it('is a facet of mark brushes on dry engines, and dropped from tools and wet paint', () => {
    const b = normalizeBrushSpec({ id: 'x', name: 'X', kind: 'mark', medium: 'ink', tip: { shape: 'round' }, echo: { count: 2 } });
    expect(resolveBrush(b).echo).toEqual({ count: 2, delay: 1, decay: 0.3, dx: 16, dy: 16, rotate: 0, scale: 1 });
    const tool = normalizeBrushSpec({ id: 't', name: 'T', kind: 'tool', tool: 'eraser', tip: { shape: 'round' }, echo: {} } as never);
    expect(tool.echo).toBeUndefined();
    const wet = normalizeBrushSpec({ id: 'w', name: 'W', kind: 'mark', medium: 'paint', variety: 'watercolor', behaviour: { surface: 'wet' }, tip: { shape: 'round' }, echo: {} });
    expect(wet.echo).toBeUndefined();
  });
});

describe('echo paint', () => {
  it('schedules echoes with the stroke and paints them as the clock moves on', async () => {
    const { c, r } = setup();
    const res = ok(await r.callTool('paint_stroke', stroke));
    expect(res.echoes).toEqual([
      { id: 'e1', strokeId: res.strokeId, n: 1, at: 1 },
      { id: 'e2', strokeId: res.strokeId, n: 2, at: 2 },
    ]);
    expect(painted(surface(c), 80, 30, 100, 110)).toBe(0);
    expect(ok(await r.callTool('list_echoes', {}))).toEqual({ clock: 0, pending: [{ id: 'e1', strokeId: res.strokeId, n: 1, at: 1, in: 1 }, { id: 'e2', strokeId: res.strokeId, n: 2, at: 2, in: 2 }] });

    const half = ok(await r.callTool('advance_echoes', { seconds: 0.5 }));
    expect(half).toMatchObject({ seconds: 0.5, clock: 0.5, painted: [], pending: 2 });
    const first = ok(await r.callTool('advance_echoes', { seconds: 0.5 }));
    expect(first.painted).toHaveLength(1);
    expect(first.painted[0]).toMatchObject({ id: 'e1', n: 1 });
    expect(first.painted[0].echoStrokeId).toBeTruthy();
    expect(painted(surface(c), 80, 30, 100, 110)).toBeGreaterThan(0);
    expect(painted(surface(c), 140, 30, 160, 110)).toBe(0);
    ok(await r.callTool('advance_echoes', { seconds: 5 }));
    expect(painted(surface(c), 140, 30, 160, 110)).toBeGreaterThan(0);
    expect(c.listEchoes()).toEqual({ clock: 6, pending: [] });
    // The next stroke's echoes take new ids.
    expect(c.paintStroke(stroke).echoes?.[0]).toMatchObject({ id: 'e3', at: 7 });
    c.undo();
    // The echo strokes do not echo again.
    const echoStrokes = c.document.strokes.slice(1);
    expect(echoStrokes).toHaveLength(2);
    for (const s of echoStrokes) expect(s.brush.echo).toBeUndefined();
    // Each echo is smaller and fainter.
    expect(echoStrokes[0]!.brush.tip.size).toBeLessThan(c.document.strokes[0]!.brush.tip.size);
    expect(echoStrokes[1]!.brush.tip.opacity).toBeLessThan(echoStrokes[0]!.brush.tip.opacity);
  });

  it('paints the same echoes whatever steps the clock takes', async () => {
    const a = setup();
    a.c.paintStroke(stroke);
    a.c.advanceEchoes(3);
    const b = setup();
    b.c.paintStroke(stroke);
    for (let i = 0; i < 6; i++) b.c.advanceEchoes(0.5);
    expect(pixels(b.c)).toBe(pixels(a.c));
  });

  it('drops the echoes with the stroke on undo, and keeps the clock out of history', () => {
    const { c } = setup();
    const before = pixels(c);
    c.paintStroke(stroke);
    c.advanceEchoes(1);
    expect(c.listEchoes().pending).toHaveLength(1);
    c.undo();
    expect(pixels(c)).toBe(before);
    expect(c.listEchoes().pending).toEqual([]);
  });

  it('silences all echoes or one stroke\'s, as one undo step', async () => {
    const { c, r } = setup();
    const a = c.paintStroke(stroke);
    const b = c.paintStroke({ ...stroke, points: [pt(40, 20), pt(40, 60)] });
    expect(c.listEchoes().pending).toHaveLength(4);
    const one = ok(await r.callTool('silence_echoes', { strokeId: a.strokeId }));
    expect(one).toEqual({ silenced: ['e1', 'e2'], pending: 2 });
    expect(c.listEchoes().pending.every((e) => e.strokeId === b.strokeId)).toBe(true);
    c.undo();
    expect(c.listEchoes().pending).toHaveLength(4);
    expect(ok(await r.callTool('silence_echoes', {}))).toEqual({ silenced: ['e1', 'e3', 'e2', 'e4'], pending: 0 });
    expect(ok(await r.callTool('silence_echoes', {}))).toEqual({ silenced: [], pending: 0 });
    expect(errorText(await r.callTool('silence_echoes', { strokeId: 'nope' }))).toMatch(/No stroke "nope"/);
  });

  it('skips echoes whose layer is locked or gone', () => {
    const { c } = setup();
    c.paintStroke(stroke);
    const id = c.document.layers[0]!.id;
    c.updateLayer(id, { locks: { pixels: true } });
    const r = c.advanceEchoes(1);
    expect(r.painted).toEqual([]);
    expect(r.skipped[0]).toMatchObject({ id: 'e1', reason: expect.stringMatching(/locked/) });
    expect(r.pending).toBe(1);
  });

  it('rejects out-of-range seconds', async () => {
    const { r } = setup();
    expect(errorText(await r.callTool('advance_echoes', { seconds: 0 }))).toMatch(/seconds/);
    expect(errorText(await r.callTool('advance_echoes', { seconds: 500 }))).toMatch(/seconds/);
    expect(ok(await r.callTool('advance_echoes', {}))).toEqual({ seconds: 1, clock: 0, painted: [], skipped: [], pending: 0, bounds: null });
  });

  it('caps the echoes waiting at once', () => {
    const { c } = setup();
    for (let i = 0; i < 12; i++) c.paintStroke({ ...stroke, brush: { echo: { count: 8 } }, points: [pt(10 + i * 5, 20)] });
    expect(c.listEchoes().pending).toHaveLength(MAX_PENDING_ECHOES);
  });

  it('schedules echoes from stroke_path, one per subpath', async () => {
    const { r } = setup();
    const res = ok(await r.callTool('stroke_path', { path: 'M 20 20 L 20 60 M 50 20 L 50 60', brushId: 'echo-ink', brush: { echo: { count: 1 } } }));
    expect(res.echoes.map((e: { strokeId: string }) => e.strokeId)).toEqual(res.strokeIds);
  });

  it('saves and loads the echoes still waiting', () => {
    const { c } = setup();
    c.paintStroke(stroke);
    c.advanceEchoes(1);
    const saved = JSON.parse(JSON.stringify(c.toJSON()));
    const loaded = new PaintEditorController({ width: 240, height: 160, paper: 'smooth' });
    loaded.loadJSON(saved);
    expect(loaded.listEchoes()).toEqual(c.listEchoes());
    c.advanceEchoes(1);
    loaded.advanceEchoes(1);
    expect(pixels(loaded)).toBe(pixels(c));
  });

  it('runs the echo clock on a frame clock', () => {
    const { c } = setup();
    c.paintStroke(stroke);
    let now = 0;
    const frames: Array<() => void> = [];
    const player = c.playEchoes({ now: () => now, frame: (cb) => (frames.push(cb), () => {}) });
    for (let i = 0; i < 12; i++) {
      now += 200;
      frames.shift()!();
    }
    player.stop();
    expect(c.listEchoes().pending).toHaveLength(0);
    expect(c.document.strokes).toHaveLength(3);
  });
});
