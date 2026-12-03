import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { infectionSeeds, infectionStateFromJSON, normalizeInfection, spreadInfection, MAX_INFECTION_SEEDS } from '../src/paint-editor/infection';
import { normalizeBrushSpec, resolveBrush, resolveFamily } from '../src/brushes';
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

function setup() {
  const c = new PaintEditorController({ width: 96, height: 64, paper: 'smooth' });
  const r = new ToolRegistry({ validateArguments: true });
  r.register(createPaintEditorToolProvider(c, { namespace: '' }));
  return { c, r };
}

const surface = (c: PaintEditorController): TiledSurface => (c.document.layers[0] as { surface: TiledSurface }).surface;
const green = (c: PaintEditorController, x: number, y: number) => readPixel(surface(c), x, y)[1];

/** A dark marker bar along y = 32, a separate dark block below it, then a contagion stroke on the bar's left end. */
async function outbreak(r: ToolRegistry) {
  ok(await r.callTool('paint_stroke', { brushId: 'marker', color: '#0f172a', seed: 1, brush: { tip: { size: 6 } }, points: [pt(8, 32), pt(88, 32)] }));
  ok(await r.callTool('paint_stroke', { brushId: 'marker', color: '#0f172a', seed: 2, brush: { tip: { size: 6 } }, points: [pt(40, 52), pt(56, 52)] }));
  return ok(await r.callTool('paint_stroke', { brushId: 'contagion', color: '#16a34a', seed: 3, points: [pt(10, 32), pt(14, 32)] }));
}

describe('infection settings', () => {
  it('normalizes into range', () => {
    expect(normalizeInfection({})).toEqual({ rate: 8, jump: 2, strength: 0.75, reach: 300 });
    expect(normalizeInfection({ rate: 0, jump: 40.4, strength: 2, reach: 1 })).toEqual({ rate: 1, jump: 12, strength: 1, reach: 8 });
  });

  it('seeds from whole pixels of the path, without repeats, at most MAX_INFECTION_SEEDS', () => {
    expect(infectionSeeds([pt(1.2, 2.6), pt(1.4, 3.4), pt(-0.2, 0)])).toEqual([[1, 3], [0, 0]]);
    const many = Array.from({ length: 1000 }, (_, i) => pt(i, 0));
    const seeds = infectionSeeds(many);
    expect(seeds).toHaveLength(MAX_INFECTION_SEEDS);
    expect(seeds[0]).toEqual([0, 0]);
    expect(seeds.at(-1)).toEqual([999, 0]);
  });

  it('reads saved state and drops what is not an outbreak', () => {
    expect(infectionStateFromJSON(null)).toBeNull();
    const e = { id: 'i1', strokeId: 's1', layerId: 'L', seeds: [[1, 2]], born: 0, reached: 4, infected: 9 };
    expect(infectionStateFromJSON({ clock: 1, next: 2, entries: [e, { ...e, seeds: [] }, { id: 'x' }] })).toEqual({ clock: 1, next: 2, entries: [e] });
  });

  it('is a facet of dry mark brushes, dropped from tools and wet paint, and living', () => {
    const b = normalizeBrushSpec({ id: 'x', name: 'X', kind: 'mark', medium: 'ink', tip: { shape: 'round' }, infection: { rate: 20 } });
    expect(resolveBrush(b).infection).toEqual({ rate: 20, jump: 2, strength: 0.75, reach: 300 });
    expect(resolveFamily({ ...b, family: undefined })).toBe('living');
    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 't', name: 'T', kind: 'tool', tool: 'eraser', tip: { shape: 'round' }, infection: {} }, problems).infection).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'w', name: 'W', kind: 'mark', medium: 'paint', behaviour: { surface: 'wet' }, tip: { shape: 'round' }, infection: {} }).infection).toBeUndefined();
    expect(problems.join(' ')).toMatch(/infection/);
  });
});

describe('spreadInfection', () => {
  it('moves through paint and small gaps, by chamfer distance, recolouring each pixel once', () => {
    // A row of paint with a 2 px gap at x = 5..6, and a far pixel at x = 14 behind a 5 px gap
    // (jump 2 reaches 2 px over bare canvas from each side, so it crosses gaps up to 4 px).
    const w = 16;
    const px = new Uint8ClampedArray(w * 4);
    for (const x of [0, 1, 2, 3, 4, 7, 8, 14]) px.set([0, 0, 0, 255], x * 4);
    const first = spreadInfection(px, w, 1, [[0, 0]], 2, 0, 9, [255, 255, 255], 1);
    // Distances 3, 6, 9 reach x = 1..3; the seed itself (distance 0) is not recoloured.
    expect(first).toEqual({ reached: 3, changed: { x: 1, y: 0, width: 3, height: 1 } });
    expect([...px.slice(0, 16)]).toEqual([0, 0, 0, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255]);
    const second = spreadInfection(px, w, 1, [[0, 0]], 2, 9, 300, [255, 255, 255], 1);
    expect(second.reached).toBe(3); // x = 4, 7, 8 across the 2 px gap; not x = 14
    expect(px[14 * 4]).toBe(0);
    expect(px[8 * 4]).toBe(255);
    // Without jumping, the gap stops it.
    const px2 = new Uint8ClampedArray(w * 4);
    for (const x of [0, 1, 2, 3, 4, 7, 8]) px2.set([0, 0, 0, 255], x * 4);
    expect(spreadInfection(px2, w, 1, [[0, 0]], 0, 0, 300, [255, 255, 255], 1).reached).toBe(4);
  });

  it('blends toward the colour by strength', () => {
    const px = new Uint8ClampedArray([0, 0, 0, 255, 100, 0, 200, 255]);
    spreadInfection(px, 2, 1, [[0, 0]], 0, 0, 3, [200, 100, 0], 0.5);
    expect([...px.slice(4)]).toEqual([150, 50, 100, 255]);
  });
});

describe('infection paint in the editor', () => {
  it('starts an outbreak and spreads it through connected paint as the clock runs', async () => {
    const { c, r } = setup();
    await outbreak(r);
    const list = ok(await r.callTool('list_infections', {}));
    expect(list).toEqual({ clock: 0, infections: [{ id: 'i1', strokeId: 's3', layerId: c.document.layers[0].id, colour: '#16a34a', rate: 12, reach: 300, reached: 0, infected: 0, state: 'spreading' }] });
    expect(green(c, 40, 32)).toBeLessThan(60);
    const a = ok(await r.callTool('advance_infection', { seconds: 2 }));
    expect(a.clock).toBe(2);
    expect(a.spread[0]).toMatchObject({ id: 'i1', reached: 24 });
    expect(a.spread[0].infected).toBeGreaterThan(0);
    expect(green(c, 30, 32)).toBeGreaterThan(100);
    expect(green(c, 70, 32)).toBeLessThan(60);
    ok(await r.callTool('advance_infection', { seconds: 30 }));
    expect(green(c, 86, 32)).toBeGreaterThan(100);
    // The block below is cut off by bare canvas.
    expect(green(c, 48, 52)).toBeLessThan(60);
    const spent = ok(await r.callTool('list_infections', {}));
    expect(spent.infections[0]).toMatchObject({ reached: 300, state: 'spent' });
    expect(ok(await r.callTool('advance_infection', {}))).toMatchObject({ spread: [], spreading: 0 });
  });

  it('cures as one undo step, after which it stops', async () => {
    const { c, r } = setup();
    await outbreak(r);
    ok(await r.callTool('advance_infection', { seconds: 1 }));
    expect(errorText(await r.callTool('cure_infection', { ids: ['i9'] }))).toBe('Unknown infection id "i9". Call list_infections for the ids.');
    expect(ok(await r.callTool('cure_infection', { ids: ['i1'] }))).toEqual({ cured: ['i1'], remaining: 0 });
    const before = green(c, 60, 32);
    expect(ok(await r.callTool('advance_infection', { seconds: 30 })).spread).toEqual([]);
    expect(green(c, 60, 32)).toBe(before);
    expect(ok(await r.callTool('undo_paint', {})).undone).toBe('Cure infection');
    expect(ok(await r.callTool('list_infections', {})).infections).toHaveLength(1);
  });

  it('refuses a bad clock step and works on a document with no infection', async () => {
    const { r } = setup();
    expect(errorText(await r.callTool('cure_infection', { ids: ['i1'] }))).toBe('Unknown infection id "i1": the painting has no infection paint.');
    expect(ok(await r.callTool('advance_infection', { seconds: 5 }))).toEqual({ seconds: 5, clock: 0, spread: [], skipped: [], spreading: 0, bounds: null });
    expect((await r.callTool('advance_infection', { seconds: 0 })).isError).toBe(true);
    expect(() => new PaintEditorController({ width: 8, height: 8 }).advanceInfection(500)).toThrow('seconds 500 is out of range; use simulated seconds above 0, at most 120.');
  });

  it('saves the outbreak with the document and keeps spreading after loading', async () => {
    const { c, r } = setup();
    await outbreak(r);
    ok(await r.callTool('advance_infection', { seconds: 1 }));
    const d = new PaintEditorController({ width: 96, height: 64 });
    d.loadJSON(JSON.parse(JSON.stringify(c.toJSON())));
    expect(d.listInfections().infections[0]).toMatchObject({ id: 'i1', reached: 12 });
    d.advanceInfection(3);
    expect(d.listInfections().infections[0].reached).toBe(48);
  });
});
