import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { normalizeShy, shyStateFromJSON, shyClampMove, shyRetreat, shyShape, shyBend, shyBendSource, shyFalloff, warpShyFootprint, shyBendRadius } from '../src/paint-editor/shy';
import { BRUSH_PRESETS, normalizeBrushSpec, resolveBrush, resolveFamily } from '../src/brushes';
import { ToolRegistry } from '../src/tools/registry';
import { emptySurface, fillRect, readPixel, type TiledSurface } from '../src/raster/surface';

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

/** A wallflower stroke down x = 40 that notices strokes within 30 px and flees up to 10 px. */
const shy = { brushId: 'wallflower', color: '#be185d', seed: 1, points: [pt(40, 16), pt(40, 48)] };
/** A thin marker line down x = 60: 20 px from the shy stroke's path. */
const near = { brushId: 'marker', color: '#0f172a', seed: 2, brush: { tip: { size: 6 } }, points: [pt(60, 16), pt(60, 48)] };

describe('shy settings', () => {
  it('normalizes into range and keeps a known fear', () => {
    expect(normalizeShy({ reach: 1, speed: 99, recover: -1, afraid: 'ghosts' })).toEqual({ reach: 4, speed: 40, recover: 0, afraid: 'both', falloff: 48 });
    expect(normalizeShy({})).toEqual({ reach: 24, speed: 8, recover: 0, afraid: 'both', falloff: 48 });
    expect(normalizeShy({ falloff: 1 }).falloff).toBe(8);
    expect(normalizeShy({ falloff: 1000 }).falloff).toBe(400);
    expect(normalizeShy({ afraid: 'cursor' }).afraid).toBe('cursor');
  });

  it('reads saved state and drops what is not an entry', () => {
    expect(shyStateFromJSON(null)).toBeNull();
    expect(shyStateFromJSON({ next: 0, entries: [] })).toBeNull();
    const e = { id: 'y1', strokeId: 's1', layerId: 'L', offset: { x: -3, y: 2 }, retreats: 1 };
    expect(shyStateFromJSON({ next: 2, entries: [e, { ...e, offset: { x: 0.5, y: 0 } }, { id: 'bad' }] })).toEqual({ next: 2, entries: [e] });
    // A bend is kept when it is x, y pairs of numbers, and dropped (the entry kept) when it is not.
    expect(shyStateFromJSON({ next: 2, entries: [{ ...e, bend: [1, 2, 0, 0] }] })!.entries[0].bend).toEqual([1, 2, 0, 0]);
    expect(shyStateFromJSON({ next: 2, entries: [{ ...e, bend: [1, 'x'] }] })!.entries[0]).toEqual(e);
  });

  it('is a facet of dry flat mark brushes, dropped from tools, wet and thick paint, and living', () => {
    const b = normalizeBrushSpec({ id: 'x', name: 'X', kind: 'mark', medium: 'ink', tip: { shape: 'round' }, shy: { speed: 12 } });
    expect(resolveBrush(b).shy).toEqual({ reach: 24, speed: 12, recover: 0, afraid: 'both', falloff: 48 });
    expect(resolveFamily({ ...b, family: undefined })).toBe('living');
    expect(normalizeBrushSpec({ id: 't', name: 'T', kind: 'tool', tool: 'eraser', tip: { shape: 'round' }, shy: {} } as never).shy).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'w', name: 'W', kind: 'mark', medium: 'paint', variety: 'watercolor', behaviour: { surface: 'wet' }, tip: { shape: 'round' }, shy: {} }).shy).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'k', name: 'K', kind: 'mark', medium: 'paint', behaviour: { surface: 'thick' }, tip: { shape: 'round' }, shy: {} }).shy).toBeUndefined();
    for (const id of ['wallflower', 'skittish']) expect(resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!).shy, id).toBeTruthy();
  });

  it('retreats further the nearer the stroke, at least a pixel, and is cut at the canvas edge', () => {
    const s = normalizeShy({ reach: 20, speed: 10 });
    expect(shyRetreat(s, 0, { x: 10, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toEqual({ x: -10, y: 0 });
    expect(shyRetreat(s, 10, { x: 0, y: 10 }, { x: 0, y: 0 }, { x: 0, y: 0 })).toEqual({ x: 0, y: -5 });
    expect(shyRetreat(s, 19.9, { x: 0, y: 0 }, { x: 1, y: 0 }, { x: 0, y: 0 })).toEqual({ x: 1, y: 0 });
    // Cornered on the left, it slides down instead.
    expect(shyClampMove({ x: 2, y: 10, width: 8, height: 8 }, { x: -6, y: 4 }, 50, 50)).toEqual({ x: -2, y: 4 });
    expect(shyClampMove({ x: 0, y: 0, width: 8, height: 8 }, { x: -6, y: -6 }, 50, 50)).toEqual({ x: 0, y: 0 });
  });

  it('samples the laid stroke evenly along its length, so part of it can bend', () => {
    const shape = shyShape([{ x: 0, y: 0 }, { x: 40, y: 0 }]);
    expect(shape).toHaveLength(11);
    expect(shape[0]).toEqual({ x: 0, y: 0 });
    expect(shape[10]).toEqual({ x: 40, y: 0 });
    expect(shape[5]).toEqual({ x: 20, y: 0 });
    expect(shyShape([{ x: 0, y: 0 }, { x: 4000, y: 0 }])).toHaveLength(128);
    expect(shyShape([{ x: 3, y: 3 }])).toEqual([{ x: 3, y: 3 }]);
  });

  it('bends only the part near the flinch, falling off smoothly to nothing', () => {
    const shape = shyShape([{ x: 0, y: 0 }, { x: 200, y: 0 }]);
    const bent = shyBend(shape, { x: 0, y: 0 }, { x: 0, y: -10 }, 48);
    expect(bent[0]).toEqual({ x: 0, y: -10 });
    for (let i = 1; i < bent.length; i++) expect(bent[i].y).toBeGreaterThanOrEqual(bent[i - 1].y);
    expect(bent.filter((p) => p.x >= 48).every((p) => p.y === 0)).toBe(true);
    expect(shyFalloff({ x: 24, y: 0 }, { x: 0, y: 0 }, 48)).toBeCloseTo(0.5625);
    // The radius is never less than twice the move, so the bend never folds.
    expect(shyBendRadius(8, { x: 30, y: 0 }, shape)).toBe(60);
    // The source of a bent pixel lands back on the shape it came from.
    const q = bent[3];
    const d = shyBendSource(q, { x: 0, y: 0 }, { x: 0, y: -10 }, 48);
    expect(q.x - d.x).toBeCloseTo(shape[3].x, 3);
    expect(q.y - d.y).toBeCloseTo(shape[3].y, 3);
  });

  it('warps only the footprint, closing the old place with what lay behind it, and reports the area', () => {
    let s = emptySurface(4);
    s = fillRect(s, { x: 10, y: 10, width: 1, height: 1 }, [255, 0, 0, 255]);
    s = fillRect(s, { x: 30, y: 10, width: 1, height: 1 }, [0, 0, 255, 255]);
    const before = [{ x: 10.5, y: 10.5 }];
    const after = [{ x: 10.5, y: 15.5 }];
    const { surface: moved, area } = warpShyFootprint(s, before, after, 2, () => ({ x: 0, y: 5 }), 5, { x: 0, y: 0 });
    expect(readPixel(moved, 10, 15)).toEqual([255, 0, 0, 255]);
    expect(readPixel(moved, 10, 10)[3]).toBe(0);
    expect(readPixel(moved, 30, 10)).toEqual([0, 0, 255, 255]);
    expect(area).toEqual({ x: 10, y: 10, width: 1, height: 6 });
    expect(warpShyFootprint(s, before, before, 2, () => ({ x: 0, y: 0 }), 0, { x: 0, y: 0 })).toEqual({ surface: s, area: null });
  });
});

describe('shy paint', () => {
  it('moves away from a stroke laid within its reach, in that stroke\'s undo step, and reports it', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', shy));
    expect(alphaAt(c, 40, 32)).toBeGreaterThan(0);
    let list = ok(await r.callTool('list_shy', {}));
    expect(list.shy).toEqual([expect.objectContaining({ id: 'y1', strokeId: 's1', offset: { x: 0, y: 0 }, retreats: 0, reach: 30, afraid: 'both' })]);
    const res = ok(await r.callTool('paint_stroke', near));
    expect(res.shyMoves).toHaveLength(1);
    const move = res.shyMoves[0];
    expect(move).toMatchObject({ id: 'y1', strokeId: 's1', kind: 'retreat', from: res.strokeId });
    expect(move.moved.x).toBeLessThan(0);
    expect(move.moved.y).toBe(0);
    expect(move.at).toEqual({ x: 40, y: expect.any(Number) });
    expect(move.area).toEqual(expect.objectContaining({ width: expect.any(Number), height: expect.any(Number) }));
    const x = 40 + move.moved.x;
    expect(alphaAt(c, x, 32)).toBeGreaterThan(0);
    expect(alphaAt(c, 46, 32)).toBe(0);
    list = ok(await r.callTool('list_shy', {}));
    expect(list.shy[0]).toMatchObject({ offset: move.offset, retreats: 1 });
    c.undo();
    expect(alphaAt(c, 40, 32)).toBeGreaterThan(0);
    expect(ok(await r.callTool('list_shy', {})).shy[0].offset).toEqual({ x: 0, y: 0 });
    c.dispose();
  });

  it('reports the move from a stroke painted live, as an app or PaintDirector paints it', () => {
    const { c } = setup();
    const live = (init: typeof shy | typeof near) => {
      const { points, ...rest } = init;
      const session = c.beginStroke({ ...rest, start: points[0] });
      for (const p of points) session.push([p]);
      return session.end();
    };
    expect(live(shy).shyMoves).toBeUndefined();
    const res = live(near);
    expect(res.shyMoves).toEqual([expect.objectContaining({ id: 'y1', strokeId: 's1', kind: 'retreat', from: res.strokeId })]);
    expect(res.shyMoves![0]!.moved.x).toBeLessThan(0);
    expect(c.listShy().shy[0]).toMatchObject({ offset: res.shyMoves![0]!.offset, retreats: 1 });
    c.dispose();
  });

  it('ignores strokes beyond its reach, and paint on other layers when afraid only of paint', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', shy));
    expect(ok(await r.callTool('paint_stroke', { ...near, points: [pt(90, 16), pt(90, 48)] })).shyMoves).toBeUndefined();
    const { c: d, r: q } = setup();
    ok(await q.callTool('paint_stroke', { ...shy, brush: { shy: { afraid: 'paint' } } }));
    const other = d.addLayer({ name: 'Over' });
    expect(ok(await q.callTool('paint_stroke', { ...near, layerId: other.id })).shyMoves).toBeUndefined();
    c.dispose();
    d.dispose();
  });

  it('flees the pen of an eraser when afraid of the cursor, and creeps back when left alone', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', { ...shy, brush: { shy: { afraid: 'cursor', recover: 0.5 } } }));
    // An eraser cut across its foot: what it erased stays erased, and the rest flees up, away from the pen, until the canvas top holds it (9 px).
    const fled = ok(await r.callTool('paint_stroke', { brushId: 'eraser-hard', seed: 3, brush: { tip: { size: 4 } }, points: [pt(30, 46), pt(50, 46)] }));
    expect(fled.shyMoves[0]).toMatchObject({ kind: 'retreat', moved: { x: 0, y: -9 } });
    const back = ok(await r.callTool('paint_stroke', { ...near, points: [pt(92, 60), pt(94, 60)] }));
    expect(back.shyMoves[0]).toMatchObject({ kind: 'recover', moved: { x: 0, y: expect.any(Number) } });
    expect(back.shyMoves[0].moved.y).toBeGreaterThanOrEqual(4);
    expect(back.shyMoves[0].offset.y).toBeGreaterThan(-9);
    expect(back.shyMoves[0].offset.y).toBeLessThan(0);
    expect(back.shyMoves[0].cornered).toBeUndefined();
    c.dispose();
  });

  it('is calmed as one undo step, with ids checked first, and stops when its layer is cleared', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', shy));
    ok(await r.callTool('paint_stroke', { ...shy, seed: 5, points: [pt(80, 16), pt(80, 48)] }));
    expect(errorText(await r.callTool('calm_shy', { ids: ['y1', 'y9'] }))).toMatch(/Unknown shy id "y9". Call list_shy/);
    expect(ok(await r.callTool('list_shy', {})).shy).toHaveLength(2);
    expect(ok(await r.callTool('calm_shy', { ids: ['y1'] }))).toEqual({ calmed: ['y1'], remaining: 1 });
    expect(ok(await r.callTool('paint_stroke', near)).shyMoves?.map((m: { id: string }) => m.id) ?? []).not.toContain('y1');
    c.undo();
    c.undo();
    expect(c.listShy().shy).toHaveLength(2);
    c.clearLayer();
    expect(c.listShy().shy).toEqual([]);
    expect(ok(await r.callTool('calm_shy', {}))).toEqual({ calmed: [], remaining: 0 });
    c.dispose();
  });

  it('saves and loads where it fled', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', shy));
    ok(await r.callTool('paint_stroke', near));
    const d = new PaintEditorController({ width: 96, height: 64, paper: 'smooth' });
    d.loadJSON(JSON.parse(JSON.stringify(c.toJSON())));
    expect(d.listShy()).toEqual(c.listShy());
    c.dispose();
    d.dispose();
  });
});

/** A long horizontal skittish stroke and a stroke laid close to its left end only. */
describe('shy paint bends locally', () => {
  const long = { brushId: 'skittish', color: '#0369a1', seed: 4, points: [pt(16, 64), pt(304, 64)] };
  const nearLeft = { brushId: 'marker', color: '#0f172a', seed: 5, brush: { tip: { size: 4 } }, points: [pt(4, 90), pt(36, 90)] };
  const big = () => {
    const c = new PaintEditorController({ width: 320, height: 128, paper: 'smooth' });
    const r = new ToolRegistry({ validateArguments: true });
    r.register(createPaintEditorToolProvider(c, { namespace: '' }));
    return { c, r };
  };
  const pixels = (c: PaintEditorController, x0: number, x1: number) => {
    const out: number[] = [];
    for (let y = 0; y < 128; y++) for (let x = x0; x < x1; x++) out.push(...readPixel(surface(c), x, y));
    return out;
  };
  /** The rows in column `x` that hold paint. */
  const column = (c: PaintEditorController, x: number) => {
    const rows: number[] = [];
    for (let y = 0; y < 128; y++) if (readPixel(surface(c), x, y)[3] > 0) rows.push(y);
    return rows;
  };

  it('moves the end that was approached and leaves the far end exactly in place', async () => {
    const { c, r } = big();
    ok(await r.callTool('paint_stroke', long));
    const farBefore = pixels(c, 200, 320);
    const res = ok(await r.callTool('paint_stroke', nearLeft));
    expect(res.shyMoves).toHaveLength(1);
    const move = res.shyMoves[0];
    expect(move).toMatchObject({ kind: 'retreat', from: res.strokeId });
    expect(move.moved.y).toBeLessThan(0);
    // The near end moved up, away from the line below it (rows above that line)...
    const nearRows = column(c, 20).filter((y) => y < 84);
    expect(Math.max(...nearRows)).toBeLessThan(64 + 9);
    expect(Math.min(...nearRows)).toBeLessThan(64 - 9);
    // ...and the far end did not move a single pixel.
    expect(pixels(c, 200, 320)).toEqual(farBefore);
    // The reported area covers the near end only.
    expect(move.area.x).toBeLessThan(40);
    expect(move.area.x + move.area.width).toBeLessThan(200);
    // list_shy sees the bend; undo straightens it.
    expect(c.listShy().shy[0]).toMatchObject({ retreats: 1, offset: move.offset, falloff: 48 });
    c.undo();
    expect(c.listShy().shy[0]).toMatchObject({ retreats: 0, offset: { x: 0, y: 0 } });
    expect(c.document.shy!.entries[0].bend).toBeUndefined();
    c.dispose();
  });

  it('stays continuous where the moved part meets the still part', async () => {
    const { c, r } = big();
    ok(await r.callTool('paint_stroke', { ...long, brushId: 'wallflower', brush: { shy: { speed: 20, reach: 60 } } }));
    ok(await r.callTool('paint_stroke', nearLeft));
    // Every column from the bent end to the still part holds paint, and each column's paint
    // overlaps its neighbour's: no gap and no tear anywhere along it.
    let prev: number[] | null = null;
    for (let x = 12; x < 300; x++) {
      const rows = column(c, x).filter((y) => y < 84);
      expect(rows.length, `column ${x}`).toBeGreaterThan(0);
      if (prev) expect(rows.some((y) => prev!.includes(y)), `columns ${x - 1} and ${x} touch`).toBe(true);
      prev = rows;
    }
    // The bend is a slope, not a step: the top of the paint rises gradually toward the end.
    const top = (x: number) => Math.min(...column(c, x));
    expect(top(20)).toBeLessThan(top(60));
    expect(top(60)).toBeLessThanOrEqual(top(100));
    c.dispose();
  });

  it('reports the move from a live stroke, with the area it changed', () => {
    const { c } = big();
    const live = (init: { points: ReturnType<typeof pt>[] } & Record<string, unknown>) => {
      const { points, ...rest } = init;
      const session = c.beginStroke({ ...(rest as never), start: points[0] });
      for (const p of points) session.push([p]);
      return session.end();
    };
    live(long);
    const res = live(nearLeft);
    expect(res.shyMoves).toEqual([expect.objectContaining({ id: 'y1', kind: 'retreat', from: res.strokeId, area: expect.objectContaining({ width: expect.any(Number) }) })]);
    expect(res.shyMoves![0]!.area!.x + res.shyMoves![0]!.area!.width).toBeLessThan(200);
    c.dispose();
  });

  it('spreads further with a larger falloff', async () => {
    const area = async (falloff: number) => {
      const { c, r } = big();
      ok(await r.callTool('paint_stroke', { ...long, brush: { shy: { falloff } } }));
      const res = ok(await r.callTool('paint_stroke', nearLeft));
      c.dispose();
      return res.shyMoves[0].area;
    };
    const narrow = await area(24);
    const wide = await area(160);
    expect(wide.x + wide.width).toBeGreaterThan(narrow.x + narrow.width + 60);
  });
});
