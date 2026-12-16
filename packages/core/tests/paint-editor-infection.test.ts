import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { infectionCost, infectionEnd, infectionHold, infectionSeeds, infectionStateFromJSON, normalizeInfection, spreadInfection, CHAOS_COST, CHAOS_HOLD, INFECTION_ALPHA, MAX_INFECTION_SEEDS } from '../src/paint-editor/infection';
import { normalizeBrushSpec, resolveBrush, resolveFamily } from '../src/brushes';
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
const green = (c: PaintEditorController, x: number, y: number) => readPixel(surface(c), x, y)[1];

/**
 * A dark marker bar along y = 32 (`size` px thick), a separate dark block below it, then a
 * contagion stroke on the bar's left end (`chaos` 0 spreads evenly, as before chaos existed).
 */
async function outbreak(r: ToolRegistry, chaos = 0, size = 6, seed = 3) {
  ok(await r.callTool('paint_stroke', { brushId: 'marker', color: '#0f172a', seed: 1, brush: { tip: { size } }, points: [pt(8, 32), pt(88, 32)] }));
  ok(await r.callTool('paint_stroke', { brushId: 'marker', color: '#0f172a', seed: 2, brush: { tip: { size: 6 } }, points: [pt(40, 56), pt(56, 56)] }));
  return ok(await r.callTool('paint_stroke', { brushId: 'contagion', color: '#16a34a', seed, brush: { infection: { chaos } }, points: [pt(10, 32), pt(14, 32)] }));
}

/** The whole layer's pixels. */
const pixelsOf = (c: PaintEditorController) => readRegion(surface(c), { x: 0, y: 0, width: c.document.canvas.width, height: c.document.canvas.height });

/** Runs an outbreak's clock `seconds` on, in steps of at most a minute. */
function run(c: PaintEditorController, seconds: number) {
  for (let left = seconds; left > 0; left -= 60) c.advanceInfection(Math.min(60, left));
}

describe('infection settings', () => {
  it('normalizes into range', () => {
    expect(normalizeInfection({})).toEqual({ rate: 8, jump: 2, strength: 0.75, reach: 300, chaos: 0.5 });
    expect(normalizeInfection({ rate: 0, jump: 40.4, strength: 2, reach: 1, chaos: 3 })).toEqual({ rate: 1, jump: 12, strength: 1, reach: 8, chaos: 1 });
    expect(normalizeInfection({ chaos: -1 }).chaos).toBe(0);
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
    expect(resolveBrush(b).infection).toEqual({ rate: 20, jump: 2, strength: 0.75, reach: 300, chaos: 0.5 });
    expect(resolveBrush({ ...b, infection: { chaos: 0.9 } }).infection?.chaos).toBe(0.9);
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

  it('spreads the same with chaos 0 as without it', () => {
    const w = 24;
    const a = new Uint8ClampedArray(w * w * 4);
    for (let i = 0; i < w * w; i++) if ((i * 7) % 5) a.set([10, 20, 30, 255], i * 4);
    const b = a.slice();
    const plain = spreadInfection(a, w, w, [[3, 3]], 1, 6, 60, [200, 0, 0], 0.5);
    const zero = spreadInfection(b, w, w, [[3, 3]], 1, 6, 60, [200, 0, 0], 0.5, { amount: 0, seed: 9, x: 0, y: 0, reachLimit: 60 });
    expect(zero).toEqual(plain);
    expect([...b]).toEqual([...a]);
  });

  it('with chaos, costs and holds are seeded, in range, and the end leaves time to catch everything', () => {
    for (let i = 0; i < 400; i++) {
      const [x, y] = [(i * 37) % 101, (i * 53) % 97];
      const cost = infectionCost(x, y, 5, 1);
      const hold = infectionHold(x, y, 5, 1);
      expect(cost).toBeGreaterThanOrEqual(0);
      expect(cost).toBeLessThanOrEqual(CHAOS_COST);
      expect(hold).toBeGreaterThanOrEqual(0);
      expect(hold).toBeLessThanOrEqual(CHAOS_HOLD);
      expect(infectionCost(x, y, 5, 1)).toBe(cost);
      expect(infectionCost(x, y, 5, 0)).toBe(0);
    }
    const varied = new Set(Array.from({ length: 400 }, (_, i) => infectionHold(i % 40, (i / 40) | 0, 5, 1)));
    expect(varied.size).toBeGreaterThan(10);
    expect(infectionEnd(normalizeInfection({ reach: 100, chaos: 0 }))).toBe(100);
    // (100 × (3 + 12) + 120) / 3 = 540.
    expect(infectionEnd(normalizeInfection({ reach: 100, chaos: 0.5 }))).toBe(540);
  });

  it('with chaos, never recolours bare canvas, even where it jumps a gap', () => {
    const w = 40;
    const px = new Uint8ClampedArray(w * w * 4);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) if (x % 9 !== 4) px.set([0, 0, 0, 255], (y * w + x) * 4);
    const before = px.slice();
    spreadInfection(px, w, w, [[0, 0]], 2, 0, 100000, [255, 255, 255], 1, { amount: 1, seed: 3, x: 0, y: 0, reachLimit: 100000 });
    for (let i = 0; i < w * w; i++) {
      if (before[i * 4 + 3] < INFECTION_ALPHA) expect([...px.slice(i * 4, i * 4 + 4)]).toEqual([...before.slice(i * 4, i * 4 + 4)]);
      else if (i) expect(px[i * 4]).toBe(255);
    }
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
    expect(green(c, 48, 56)).toBeLessThan(60);
    const spent = ok(await r.callTool('list_infections', {}));
    expect(spent.infections[0]).toMatchObject({ reached: 300, state: 'spent' });
    expect(ok(await r.callTool('advance_infection', {}))).toMatchObject({ spread: [], spreading: 0 });
  });

  it('with chaos, grows unevenly: partway, the caught bar is mottled, not an even fill', async () => {
    const { c, r } = setup();
    await outbreak(r, 0.5, 14);
    const { c: even, r: re } = setup();
    await outbreak(re, 0, 14);
    run(c, 4);
    run(even, 4);
    const caught = (cc: PaintEditorController) => {
      const px = pixelsOf(cc);
      const w = cc.document.canvas.width;
      const on: boolean[] = [];
      for (let y = 26; y <= 38; y++) for (let x = 0; x < w; x++) on.push(px[(y * w + x) * 4 + 3] >= INFECTION_ALPHA && px[(y * w + x) * 4 + 1] > 80);
      return { on, w };
    };
    // Even: every caught pixel lies left of every uncaught one in its row (a clean front).
    const pockets = ({ on, w }: { on: boolean[]; w: number }) => {
      let count = 0;
      for (let row = 0; row < on.length / w; row++) {
        let last = -1;
        for (let x = 0; x < w; x++) if (on[row * w + x]) last = x;
        for (let x = 16; x < last - 2; x++) if (!on[row * w + x]) count++;
      }
      return count;
    };
    const wild = caught(c);
    expect(wild.on.filter(Boolean).length).toBeGreaterThan(50);
    expect(pockets(wild)).toBeGreaterThan(20);
    expect(pockets(caught(even))).toBe(0);
    // Its fingers run at rate, but pockets wait: fewer pixels are caught than with an even front.
    expect(c.listInfections().infections[0]).toMatchObject({ reached: 48, state: 'spreading' });
  });

  it('with chaos, is the same twice under the same seed, and differs with another', async () => {
    const paintOnce = async (seed: number) => {
      const { c, r } = setup();
      await outbreak(r, 0.8, 14, seed);
      run(c, 5);
      return pixelsOf(c);
    };
    const a = await paintOnce(3);
    expect([...(await paintOnce(3))]).toEqual([...a]);
    expect([...(await paintOnce(4))]).not.toEqual([...a]);
  });

  it('with chaos, ends up catching exactly what an even front does, and leaves bare canvas alone', async () => {
    const { c, r } = setup();
    await outbreak(r, 1, 14);
    const { c: even, r: re } = setup();
    await outbreak(re, 0, 14);
    const start = pixelsOf(c);
    run(even, 30);
    expect(even.listInfections().infections[0].state).toBe('spent');
    run(c, 30);
    expect(c.listInfections().infections[0]).toMatchObject({ reached: 300, state: 'spreading' });
    run(c, 400);
    expect(c.listInfections().infections[0]).toMatchObject({ reached: 300, state: 'spent' });
    const end = pixelsOf(c);
    expect([...end]).toEqual([...pixelsOf(even)]);
    for (let i = 0; i < start.length; i += 4) if (start[i + 3] < INFECTION_ALPHA) expect(end.slice(i, i + 4)).toEqual(start.slice(i, i + 4));
    // The block below is cut off by bare canvas.
    expect(green(c, 48, 56)).toBeLessThan(60);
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
