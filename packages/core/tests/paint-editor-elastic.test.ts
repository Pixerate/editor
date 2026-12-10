import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { elasticChain, elasticPoints, elasticStateFromJSON, normalizeElastic, stepElastic, MAX_ELASTIC_NODES } from '../src/paint-editor/elastic';
import { normalizeBrushSpec, resolveBrush, resolveFamily } from '../src/brushes';
import { ToolRegistry } from '../src/tools/registry';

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
  const c = new PaintEditorController({ width: 128, height: 96, paper: 'smooth' });
  const r = new ToolRegistry({ validateArguments: true });
  r.register(createPaintEditorToolProvider(c, { namespace: '' }));
  return { c, r };
}

/** A stroke layer with a rubber band laid along a bow from (16, 48) to (112, 48), sagging to y = 72. */
async function band(r: ToolRegistry) {
  ok(await r.callTool('add_layer', { type: 'strokes', name: 'Bands' }));
  const points = Array.from({ length: 13 }, (_, i) => {
    const t = i / 12;
    return pt(16 + 96 * t, 48 + 24 * Math.sin(Math.PI * t));
  });
  return ok(await r.callTool('paint_stroke', { brushId: 'rubber-band', seed: 1, points }));
}

describe('elastic settings', () => {
  it('normalizes into range', () => {
    expect(normalizeElastic({})).toEqual({ tension: 0.4, damping: 0.25, pins: 'ends' });
    expect(normalizeElastic({ tension: 0, damping: 5, pins: 'middle' })).toEqual({ tension: 0.05, damping: 1, pins: 'ends' });
  });

  it('chains nodes evenly along the path, at most MAX_ELASTIC_NODES', () => {
    const { nodes, along } = elasticChain([pt(0, 0), pt(64, 0)]);
    expect(nodes).toEqual([[0, 0], [32, 0], [64, 0]]);
    expect(along).toEqual([0, 2]);
    expect(elasticChain(Array.from({ length: 100 }, (_, i) => pt(i * 10, 0))).nodes).toHaveLength(MAX_ELASTIC_NODES);
    expect(elasticChain([pt(3, 3)]).nodes).toEqual([[3, 3]]);
  });

  it('pulls a bent chain straight between pinned ends and settles', () => {
    const settings = normalizeElastic({ tension: 1, damping: 1 });
    const r = stepElastic([[0, 0], [10, 20], [20, 0]], [[0, 0], [0, 0], [0, 0]], settings, 300);
    expect(r.moving).toBe(false);
    expect(r.nodes[0]).toEqual([0, 0]);
    expect(r.nodes[2]).toEqual([20, 0]);
    expect(Math.abs(r.nodes[1][1])).toBeLessThan(0.1);
    expect(r.velocity).toEqual([[0, 0], [0, 0], [0, 0]]);
  });

  it('moves the stroke points with the chain', () => {
    const moved = elasticPoints([pt(0, 0), pt(5, 0), pt(10, 0)], [0, 0.5, 1], [[0, 0], [10, 0]], [[0, 0], [10, 8]]);
    expect(moved.map((p) => [p.x, p.y])).toEqual([[0, 0], [5, 4], [10, 8]]);
    expect(moved[1].pressure).toBe(1);
  });

  it('reads saved state and drops what is not an elastic stroke', () => {
    expect(elasticStateFromJSON(null)).toBeNull();
    const e = { id: 'e1', strokeId: 's1', layerId: 'L', nodes: [[0, 0], [1, 1]], velocity: [[0, 0], [0, 0]], along: [0, 1], moving: true };
    expect(elasticStateFromJSON({ clock: 1, next: 2, entries: [e, { ...e, velocity: [] }, { id: 'x' }] })).toEqual({ clock: 1, next: 2, entries: [e] });
  });

  it('is a facet of dry mark brushes, dropped from tools and thick paint, and living', () => {
    const b = normalizeBrushSpec({ id: 'x', name: 'X', kind: 'mark', medium: 'ink', tip: { shape: 'round' }, elastic: { tension: 0.8 } });
    expect(resolveBrush(b).elastic).toEqual({ tension: 0.8, damping: 0.25, pins: 'ends' });
    expect(resolveFamily({ ...b, family: undefined })).toBe('living');
    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 't', name: 'T', kind: 'tool', tool: 'eraser', tip: { shape: 'round' }, elastic: {} }, problems).elastic).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'k', name: 'K', kind: 'mark', medium: 'paint', behaviour: { surface: 'thick' }, tip: { shape: 'round' }, elastic: {} }).elastic).toBeUndefined();
    expect(problems.join(' ')).toMatch(/elastic/);
  });
});

describe('elastic paint tools', () => {
  it('needs a stroke layer', async () => {
    const { r } = setup();
    expect(errorText(await r.callTool('paint_stroke', { brushId: 'rubber-band', points: [pt(10, 10), pt(60, 30)] }))).toMatch(/stroke layer.*add_layer/);
  });

  it('lists a new elastic stroke, relaxes it toward straight and redraws it', async () => {
    const { c, r } = setup();
    const stroke = await band(r);
    const list = ok(await r.callTool('list_elastic', {}));
    expect(list.clock).toBe(0);
    expect(list.elastic).toHaveLength(1);
    const e = list.elastic[0];
    expect(e).toMatchObject({ id: 'e1', strokeId: stroke.strokeId, tension: 0.6, damping: 0.12, pins: 'ends', state: 'moving' });
    expect(e.path[0]).toEqual({ x: 16, y: 48 });
    const sag = (path: Array<{ y: number }>) => Math.max(...path.map((p) => p.y)) - 48;
    expect(sag(e.path)).toBeGreaterThan(20);
    const step = ok(await r.callTool('advance_elastic', { seconds: 10 }));
    expect(step.clock).toBe(10);
    expect(step.moved).toHaveLength(1);
    expect(step.bounds).not.toBeNull();
    expect(sag(step.moved[0].path)).toBeLessThan(1);
    expect(step.moved[0].path[0]).toEqual({ x: 16, y: 48 });
    // The stroke on its layer moved with the chain.
    const moved = c.listLiveStrokes().find((s) => s.id === stroke.strokeId)!;
    expect(Math.max(...moved.points.map((p) => p.y))).toBeLessThan(51);
    // Not an undo step: undo takes back the stroke itself.
    expect(ok(await r.callTool('undo_paint', {})).undone).toBe('Rubber band stroke');
  });

  it('settles, then a pluck sets it ringing again as one undo step', async () => {
    const { r } = setup();
    await band(r);
    let step = ok(await r.callTool('advance_elastic', { seconds: 60 }));
    expect(step.moving).toBe(0);
    expect(ok(await r.callTool('list_elastic', {})).elastic[0].state).toBe('settled');
    expect(ok(await r.callTool('advance_elastic', {})).moved).toEqual([]);
    const pluck = ok(await r.callTool('pluck_elastic', { id: 'e1', x: 64, y: 48, dx: 0, dy: -30 }));
    expect(pluck.node).toBeGreaterThan(0);
    expect(Math.min(...pluck.path.map((p: { y: number }) => p.y))).toBeCloseTo(18, 0);
    expect(pluck.bounds).not.toBeNull();
    expect(ok(await r.callTool('list_elastic', {})).elastic[0].state).toBe('moving');
    step = ok(await r.callTool('advance_elastic', { seconds: 0.2 }));
    expect(step.moving).toBe(1);
    expect(ok(await r.callTool('undo_paint', {})).undone).toBe('Pluck elastic stroke');
  });

  it('refuses bad plucks before changing anything', async () => {
    const { r } = setup();
    await band(r);
    expect(errorText(await r.callTool('pluck_elastic', { id: 'e9', x: 64, y: 48, dx: 0, dy: 10 }))).toMatch(/Unknown elastic id "e9"\. Call list_elastic/);
    expect(errorText(await r.callTool('pluck_elastic', { id: 'e1', x: 64, y: 70, dx: 300, dy: 0 }))).toMatch(/too far; pull at most 200 px/);
    expect(errorText(await r.callTool('pluck_elastic', { id: 'e1', x: 64, y: 0, dx: 0, dy: 10 }))).toMatch(/No free point of "e1" is within 64 px/);
    expect(errorText(await r.callTool('pluck_elastic', { id: 'e1', x: 64, y: 70, dy: 10 }))).toMatch(/dx/);
    expect(errorText(await r.callTool('advance_elastic', { seconds: 61 }))).toMatch(/60/);
  });

  it('cures strokes so they keep their shape, and says which ids are unknown', async () => {
    const { r } = setup();
    await band(r);
    expect(errorText(await r.callTool('cure_elastic', { ids: ['e1', 'e5'] }))).toMatch(/Unknown elastic id "e5"/);
    const cured = ok(await r.callTool('cure_elastic', {}));
    expect(cured).toEqual({ cured: ['e1'], remaining: 0 });
    expect(ok(await r.callTool('list_elastic', {})).elastic).toEqual([]);
    expect(ok(await r.callTool('advance_elastic', {})).moved).toEqual([]);
    expect(ok(await r.callTool('undo_paint', {})).undone).toBe('Cure elastic stroke');
    expect(ok(await r.callTool('list_elastic', {})).elastic).toHaveLength(1);
  });

  it('starts again from a new shape after its points are edited, and stops when its stroke is removed', async () => {
    const { c, r } = setup();
    const stroke = await band(r);
    c.editStrokePoints(stroke.strokeId, { points: [pt(10, 10), pt(40, 40), pt(70, 10)] });
    const e = ok(await r.callTool('list_elastic', {})).elastic[0];
    expect(e.path[0]).toEqual({ x: 10, y: 10 });
    expect(e.path.at(-1)).toEqual({ x: 70, y: 10 });
    c.removeStrokes([stroke.strokeId]);
    expect(ok(await r.callTool('list_elastic', {})).elastic).toEqual([]);
  });

  it('saves and loads elastic strokes', async () => {
    const { c, r } = setup();
    await band(r);
    ok(await r.callTool('advance_elastic', { seconds: 0.5 }));
    const before = c.listElastic();
    const d = new PaintEditorController({ width: 128, height: 96, paper: 'smooth' });
    d.loadJSON(JSON.parse(JSON.stringify(c.toJSON())));
    expect(d.listElastic()).toEqual(before);
    expect(c.advanceElastic(1)).toEqual(d.advanceElastic(1));
  });
});
