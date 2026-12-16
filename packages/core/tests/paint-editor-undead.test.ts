import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { normalizeUndead, undeadReturnPieces, undeadStateFromJSON, undeadStrength, MAX_UNDEAD_ADVANCE } from '../src/paint-editor/undead';
import { BRUSH_PRESETS, normalizeBrushSpec, resolveBrush, resolveFamily } from '../src/brushes';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel, readRegion, type TiledSurface } from '../src/raster/surface';

const pt = (x: number, y: number, pressure = 1) => ({ x, y, pressure });
const ok = (res: { isError?: boolean; structuredContent?: unknown; content: unknown[] }) => {
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  return res.structuredContent as any;
};
const errorText = (res: { isError?: boolean; content: unknown[] }) => {
  expect(res.isError).toBe(true);
  return (res.content[0] as { text: string }).text;
};

function setup() {
  const c = new PaintEditorController({ width: 96, height: 64, paper: 'smooth' });
  const r = new ToolRegistry({ validateArguments: true });
  r.register(createPaintEditorToolProvider(c, { namespace: '' }));
  return { c, r };
}

const surface = (c: PaintEditorController): TiledSurface => (c.document.layers[0] as { surface: TiledSurface }).surface;
const alphaAt = (c: PaintEditorController, x: number, y: number) => readPixel(surface(c), x, y)[3];

/** A grave-ink stroke down x = 30 that rises 2 s after it is disturbed. */
const grave = { brushId: 'grave-ink', brush: { undead: { rise: 2, lives: 2, fade: 0.5 } }, color: '#3f1d38', seed: 1, points: [pt(30, 10), pt(30, 50)] };
const eraser = { brushId: 'eraser-hard', brush: { tip: { size: 30 } }, seed: 2, points: [pt(30, 5), pt(30, 55)] };

describe('undead settings', () => {
  it('normalizes into range and rounds the lives', () => {
    expect(normalizeUndead({ rise: 0, fade: 2, lives: 12.4, chaos: 3 })).toEqual({ rise: 0.5, fade: 0.9, lives: 9, chaos: 1 });
    expect(normalizeUndead({})).toEqual({ rise: 5, fade: 0.25, lives: 3, chaos: 0.5 });
    expect(undeadStrength(normalizeUndead({ fade: 0.5 }), 2)).toBe(0.25);
  });

  it('reads saved state and rejects what is not one', () => {
    expect(undeadStateFromJSON(null)).toBeNull();
    expect(undeadStateFromJSON({ clock: 0, next: 0, entries: [] })).toBeNull();
    const e = { id: 'u1', strokeId: 's1', layerId: 'L', bounds: { x: 0, y: 0, width: 4, height: 4 }, risen: 1, at: null };
    expect(undeadStateFromJSON({ clock: 3, next: 2, entries: [e, { id: 'bad' }, { ...e, at: 7 }] })).toEqual({ clock: 3, next: 2, entries: [e, { ...e, at: 7 }] });
  });

  it('is a facet of dry mark brushes, dropped from tools and wet paint, and ethereal', () => {
    const b = normalizeBrushSpec({ id: 'x', name: 'X', kind: 'mark', medium: 'ink', tip: { shape: 'round' }, undead: { lives: 2 } });
    expect(resolveBrush(b).undead).toEqual({ rise: 5, fade: 0.25, lives: 2, chaos: 0.5 });
    expect(resolveFamily({ ...b, family: undefined })).toBe('ethereal');
    expect(normalizeBrushSpec({ id: 't', name: 'T', kind: 'tool', tool: 'eraser', tip: { shape: 'round' }, undead: {} } as never).undead).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'w', name: 'W', kind: 'mark', medium: 'paint', variety: 'watercolor', behaviour: { surface: 'wet' }, tip: { shape: 'round' }, undead: {} }).undead).toBeUndefined();
    for (const id of ['grave-ink', 'revenant']) expect(resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!).undead, id).toBeTruthy();
  });
});

describe('undead paint', () => {
  it('watches an undead stroke, schedules a rise when it is erased, and brings it back fainter', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', grave));
    const full = alphaAt(c, 30, 30);
    expect(full).toBeGreaterThan(0);
    let list = ok(await r.callTool('list_undead', {}));
    expect(list.undead).toEqual([expect.objectContaining({ id: 'u1', strokeId: 's1', risen: 0, livesLeft: 2, state: 'resting', in: null })]);
    ok(await r.callTool('paint_stroke', eraser));
    expect(alphaAt(c, 30, 30)).toBe(0);
    list = ok(await r.callTool('list_undead', {}));
    expect(list.undead[0]).toMatchObject({ state: 'rising', in: 2 });
    // Not yet.
    expect(ok(await r.callTool('advance_undead', { seconds: 1 })).risen).toEqual([]);
    const res = ok(await r.callTool('advance_undead', { seconds: 1 }));
    expect(res.risen).toEqual([expect.objectContaining({ id: 'u1', strokeId: 's1', n: 1 })]);
    expect(res.risen[0].riseStrokeId).toMatch(/^s\d+$/);
    const back = alphaAt(c, 30, 30);
    expect(back).toBeGreaterThan(0);
    expect(back).toBeLessThan(full);
    list = ok(await r.callTool('list_undead', {}));
    expect(list.undead[0]).toMatchObject({ risen: 1, livesLeft: 1, state: 'resting' });
    // The last life: erased again, it comes back and then rests for good.
    ok(await r.callTool('paint_stroke', { ...eraser, seed: 3 }));
    ok(await r.callTool('advance_undead', { seconds: 2 }));
    expect(ok(await r.callTool('list_undead', {})).undead).toEqual([]);
    c.dispose();
  });

  it('rises through paint that covers it, and undoing the cover cancels the rise', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', grave));
    ok(await r.callTool('paint_stroke', { brushId: 'marker', color: '#fde047', seed: 4, brush: { tip: { size: 30 } }, points: [pt(30, 5), pt(30, 55)] }));
    expect(ok(await r.callTool('list_undead', {})).undead[0].state).toBe('rising');
    c.undo();
    expect(ok(await r.callTool('list_undead', {})).undead[0].state).toBe('resting');
    expect(ok(await r.callTool('advance_undead', { seconds: 5 })).risen).toEqual([]);
    c.redo();
    expect(ok(await r.callTool('advance_undead', { seconds: 2 })).risen).toHaveLength(1);
    c.dispose();
  });

  it('is not disturbed by paint beside it', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', grave));
    ok(await r.callTool('paint_stroke', { brushId: 'marker', color: '#fde047', seed: 4, points: [pt(80, 5), pt(80, 55)] }));
    expect(ok(await r.callTool('list_undead', {})).undead[0].state).toBe('resting');
    c.dispose();
  });

  it('is sealed as one undo step, and laid to rest when its layer is cleared', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', grave));
    ok(await r.callTool('paint_stroke', { ...grave, seed: 5, points: [pt(60, 10), pt(60, 50)] }));
    expect(errorText(await r.callTool('seal_undead', { ids: ['u1', 'u9'] }))).toMatch(/Unknown undead id "u9". Call list_undead/);
    expect(ok(await r.callTool('seal_undead', { ids: ['u1'] }))).toEqual({ sealed: ['u1'], remaining: 1 });
    c.undo();
    expect(c.listUndead().undead).toHaveLength(2);
    c.clearLayer();
    expect(c.listUndead().undead).toEqual([]);
    expect(ok(await r.callTool('seal_undead', {}))).toEqual({ sealed: [], remaining: 0 });
    c.dispose();
  });

  it('refuses out-of-range seconds', async () => {
    const { c, r } = setup();
    expect(errorText(await r.callTool('advance_undead', { seconds: MAX_UNDEAD_ADVANCE + 1 }))).toMatch(/seconds|maximum/i);
    expect(() => c.advanceUndead(0)).toThrow(/seconds 0 is out of range/);
    c.dispose();
  });

  it('saves and loads the watch', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', grave));
    ok(await r.callTool('paint_stroke', eraser));
    const d = new PaintEditorController({ width: 96, height: 64, paper: 'smooth' });
    d.loadJSON(JSON.parse(JSON.stringify(c.toJSON())));
    expect(d.listUndead()).toEqual(c.listUndead());
    expect(d.advanceUndead(2).risen).toHaveLength(1);
    c.dispose();
    d.dispose();
  });
});

describe('undead returns seep back unevenly', () => {
  /** The layer's alpha over the whole canvas, as a mask (alpha > 0). */
  const mask = (c: PaintEditorController) => Array.from(readRegion(surface(c), { x: 0, y: 0, width: 96, height: 64 }).filter((_, i) => i % 4 === 3), (a) => (a > 0 ? 1 : 0));
  const area = (m: number[]) => m.reduce((a, b) => a + b, 0);
  const diff = (a: number[], b: number[]) => a.reduce((n, v, i) => n + (v !== b[i] ? 1 : 0), 0);

  /** Paints a grave-ink stroke, erases it and lets it come back `times` times; the masks after the stroke and each return. */
  async function returns(chaos: number, times: number, seed = 1) {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', { ...grave, seed, brush: { undead: { rise: 1, lives: 9, fade: 0, chaos } }, points: [pt(20, 20), pt(48, 40), pt(76, 24)] }));
    const original = mask(c);
    const back: number[][] = [];
    const ids: string[][] = [];
    for (let i = 0; i < times; i++) {
      ok(await r.callTool('paint_stroke', { brushId: 'eraser-hard', brush: { tip: { size: 60 } }, seed: 50 + i, points: [pt(10, 32), pt(86, 32)] }));
      expect(area(mask(c))).toBe(0);
      const res = ok(await r.callTool('advance_undead', { seconds: 1 }));
      ids.push(res.risen[0].riseStrokeIds);
      back.push(mask(c));
    }
    return { original, back, ids, c };
  }

  it('comes back as an exact copy at chaos 0', async () => {
    const { original, back, ids } = await returns(0, 2);
    expect(back[0]).toEqual(original);
    expect(back[1]).toEqual(original);
    expect(ids[0]).toHaveLength(1);
  });

  it('covers roughly the stroke, but not as it was, and differently each time', async () => {
    const { original, back, ids } = await returns(0.7, 3);
    for (const m of back) {
      expect(area(m) / area(original)).toBeGreaterThan(0.75);
      expect(area(m) / area(original)).toBeLessThan(1.5);
      // Most of it sits where the stroke was …
      expect(m.reduce((n, v, i) => n + (v && original[i] ? 1 : 0), 0) / area(original)).toBeGreaterThan(0.6);
      // … but not exactly.
      expect(diff(m, original)).toBeGreaterThan(area(original) * 0.1);
    }
    expect(diff(back[0], back[1])).toBeGreaterThan(area(original) * 0.1);
    expect(diff(back[1], back[2])).toBeGreaterThan(area(original) * 0.1);
    // Seed fragments and tendrils, each a recorded stroke.
    expect(ids[0].length).toBeGreaterThan(2);
  });

  it('wanders more as chaos rises', async () => {
    const tidy = await returns(0.2, 1);
    const wild = await returns(1, 1);
    expect(diff(wild.back[0], wild.original)).toBeGreaterThan(diff(tidy.back[0], tidy.original));
  });

  it('is the same twice under the same seed, and replays as it was painted', async () => {
    const a = await returns(0.7, 2);
    const b = await returns(0.7, 2);
    expect(b.back).toEqual(a.back);
    expect(b.ids).toEqual(a.ids);
    const other = await returns(0.7, 1, 9);
    expect(diff(other.back[0], a.back[0])).toBeGreaterThan(0);
  });

  it('plans fragments along the path and tendrils off it', () => {
    const points = [pt(0, 0), pt(100, 0)];
    const pieces = undeadReturnPieces(points, 10, 0.6, 4, 1);
    expect(undeadReturnPieces(points, 10, 0.6, 4, 1)).toEqual(pieces);
    expect(undeadReturnPieces(points, 10, 0.6, 4, 2)).not.toEqual(pieces);
    const fragments = pieces.filter((p) => p.kind === 'fragment');
    expect(fragments.length).toBeGreaterThan(1);
    // The fragments together span (about) the path, wandering at most 0.4 × chaos tip sizes off it.
    expect(Math.min(...fragments.map((f) => f.points[0].x))).toBeLessThan(10);
    expect(Math.max(...fragments.map((f) => f.points[f.points.length - 1].x))).toBeGreaterThan(90);
    for (const f of fragments) for (const p of f.points) expect(Math.abs(p.y)).toBeLessThanOrEqual(0.4 * 0.6 * 10 + 1e-9);
    const tendrils = pieces.filter((p) => p.kind === 'tendril');
    expect(tendrils.length).toBeGreaterThan(0);
    for (const t of tendrils) expect(t.size).toBe(0.4);
    // Chaos 0: the stroke itself.
    expect(undeadReturnPieces(points, 10, 0, 4, 1)).toEqual([{ kind: 'fragment', points, size: 1, exits: [] }]);
  });
});
