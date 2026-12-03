import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { makePortal, portalMap, portalTakes, PortalWatch, segmentTouchesPortal, MAX_PORTALS, type PaintPortal } from '../src/paint-editor/portals';
import { applyAffine } from '../src/paint-editor/strokes';
import { PaintDabStroke } from '../src/paint-editor/dab-stroke';
import { normalizePaintBrush } from '../src/paint-editor/brushes';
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

/** Pixels with any paint in a box. */
function painted(s: TiledSurface, x0: number, y0: number, x1: number, y1: number): number {
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (readPixel(s, x, y)[3] > 0) n++;
  return n;
}

/** Every pixel of the first layer, as one string, to compare paintings. */
function pixels(c: PaintEditorController, w = 240, h = 160): string {
  const s = surface(c);
  const out: number[] = [];
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.push(...readPixel(s, x, y));
  return out.join(',');
}

/** Two vertical portals: p1 at x 40 and p2 at x 180, both y 20..60. */
function twoPortals(c: PaintEditorController) {
  c.paintStroke({ brushId: 'portal-paint', points: [pt(40, 20), pt(40, 60)] });
  c.paintStroke({ brushId: 'portal-paint', points: [pt(180, 20), pt(180, 60)] });
}

/** A horizontal stroke from the left edge across p1. */
const across = [pt(4, 120), pt(10, 40), pt(20, 40), pt(30, 40), pt(40, 40), pt(50, 40), pt(60, 40), pt(70, 40)];

describe('portal geometry (#1011)', () => {
  it('frames a portal: centroid, the drawn direction, 0 for a dot', async () => {
    const p = makePortal('p1', [pt(0, 0), pt(30, 0), pt(60, 0)], 20);
    expect(p.center).toEqual({ x: 30, y: 0 });
    expect(p.angle).toBe(0);
    expect(makePortal('p2', [pt(10, 10), pt(10, 70)], 20).angle).toBe(90);
    expect(makePortal('p3', [pt(10, 10), pt(-50, 10)], 20).angle).toBe(180);
    // Shorter than the width: a dot.
    expect(makePortal('p4', [pt(10, 10), pt(15, 15)], 20).angle).toBe(0);
    expect(() => makePortal('p5', [], 20)).toThrow(/at least one point/);
  });

  it('tests the segment from the last sample, so a sparse stroke cannot jump a thin portal', async () => {
    const p = makePortal('p1', [pt(50, 0), pt(50, 100)], 4);
    expect(segmentTouchesPortal(pt(0, 50), pt(100, 50), p)).toBe(true);
    expect(segmentTouchesPortal(null, pt(49, 50), p)).toBe(true);
    expect(segmentTouchesPortal(pt(0, 50), pt(40, 50), p)).toBe(false);
    expect(segmentTouchesPortal(pt(0, 50), pt(47, 50), p)).toBe(false);
    expect(segmentTouchesPortal(pt(0, 50), pt(48, 50), p)).toBe(true);
    const dot = makePortal('p2', [pt(10, 10)], 10);
    expect(segmentTouchesPortal(pt(0, 0), pt(20, 20), dot)).toBe(true);
    expect(segmentTouchesPortal(pt(0, 20), pt(4, 20), dot)).toBe(false);
  });

  it("maps one portal's frame onto another's: centre to centre, turned by the angle difference", async () => {
    const a = makePortal('a', [pt(0, 0), pt(40, 0)], 10);
    const b = makePortal('b', [pt(100, 100), pt(100, 140)], 10);
    const m = portalMap(a, b);
    const c = applyAffine(m, 20, 0);
    expect(c.x).toBeCloseTo(100, 9);
    expect(c.y).toBeCloseTo(120, 9);
    // 10 px along a's direction is 10 px along b's (down).
    const q = applyAffine(m, 30, 0);
    expect(q.x).toBeCloseTo(100, 9);
    expect(q.y).toBeCloseTo(130, 9);
  });

  it('opens each portal once, with an exit to every other portal', async () => {
    const ps: PaintPortal[] = [makePortal('p1', [pt(10, 0), pt(10, 50)], 6), makePortal('p2', [pt(50, 0), pt(50, 50)], 6), makePortal('p3', [pt(90, 0), pt(90, 50)], 6)];
    const w = new PortalWatch(ps, 1);
    expect(w.pairs).toHaveLength(6);
    expect(w.sample(pt(0, 20), 0)).toEqual([]);
    expect(w.sample(pt(20, 20), 1)).toEqual([{ copy: 1, from: 1 }, { copy: 2, from: 1 }]);
    // Back across p1: nothing new.
    expect(w.sample(pt(0, 20), 2)).toEqual([]);
    expect(w.sample(pt(20, 20), 3)).toEqual([]);
    // Into p2: exits to p1 and p3.
    expect(w.sample(pt(60, 20), 4)).toEqual([{ copy: 3, from: 4 }, { copy: 4, from: 4 }]);
    expect(w.opened.map((o) => [ps[o.entered].id, ps[o.exit].id])).toEqual([['p1', 'p2'], ['p1', 'p3'], ['p2', 'p1'], ['p2', 'p3']]);
  });

  it('says which brushes go through portals', async () => {
    for (const engine of ['dab', 'eraser', 'mixer', 'blender', 'smudge', 'particle', 'bristle', 'impasto']) expect(portalTakes({ engine })).toBe(true);
    expect(portalTakes({ engine: 'wet', wet: { tool: 'paint' } })).toBe(true);
    expect(portalTakes({ engine: 'wet', wet: { tool: 'vortex' } })).toBe(false);
    for (const engine of ['sticker', 'antimatter', 'scraper', 'vortex', 'portal']) expect(portalTakes({ engine })).toBe(false);
  });
});

describe('portal paint (#1011)', () => {
  it('makes a portal from a portal-paint stroke, laying no paint, as one undo step', async () => {
    const { c, r } = setup();
    const res = ok(await r.callTool('paint_stroke', { brushId: 'portal-paint', points: [pt(40, 20), pt(40, 60)] }));
    expect(res.portal).toEqual({ id: 'p1', center: { x: 40, y: 40 }, angle: 90, width: 40, bounds: { x: 20, y: 0, width: 40, height: 80 } });
    expect(res.dabs).toBe(0);
    expect(res.strokeId).toBeNull();
    expect(painted(surface(c), 0, 0, 240, 160)).toBe(0);
    expect(c.document.strokes).toHaveLength(0);
    const list = ok(await r.callTool('list_portals', {}));
    expect(list.portals.map((p: PaintPortal) => p.id)).toEqual(['p1']);
    expect(list.remaining).toBe(MAX_PORTALS - 1);
    c.undo();
    expect(c.listPortals()).toEqual([]);
  });

  it('refuses a seventh portal and says how to fix it', async () => {
    const { c, r } = setup();
    for (let i = 0; i < MAX_PORTALS; i++) c.paintStroke({ brushId: 'portal-paint', points: [pt(20 + i * 30, 20)] });
    expect(errorText(await r.callTool('paint_stroke', { brushId: 'portal-paint', points: [pt(10, 100)] }))).toMatch(/already has 6 portals.*remove one first \(remove_portals/);
    expect(c.listPortals()).toHaveLength(MAX_PORTALS);
  });

  it('paints a stroke that crosses into one portal out of the other, from where it crossed', async () => {
    const { c, r } = setup();
    twoPortals(c);
    const res = ok(await r.callTool('paint_stroke', { brushId: 'pencil-hb', color: '#ff0000', points: across }));
    expect(res.portalExits).toHaveLength(1);
    expect(res.portalExits[0]).toMatchObject({ enteredPortalId: 'p1', exitPortalId: 'p2' });
    const s = surface(c);
    // The pen's own line, and its exit 140 px to the right.
    expect(readPixel(s, 60, 40)[3]).toBeGreaterThan(0);
    expect(painted(s, 185, 35, 215, 45)).toBeGreaterThan(0);
    // The exit opens where the pen crossed: nothing out of p2 for the pen's way up from the bottom left.
    expect(painted(s, 140, 60, 175, 160)).toBe(0);
    const { x, y, width, height } = res.portalExits[0].bounds;
    expect(x).toBeGreaterThan(140);
    expect(x + width).toBeGreaterThan(205);
    expect(y).toBeLessThan(40);
    expect(y + height).toBeGreaterThan(40);
    expect(c.document.strokes[0].portalExits).toEqual([{ from: res.portalExits[0].from, slot: 1, map: [1, 0, 0, 1, 140, 0] }]);
    const listed = ok(await r.callTool('list_strokes', {}));
    expect(listed.strokes[0].portalExits).toBe(1);
  });

  it('turns the exit by the difference in the portals’ angles', async () => {
    const { c } = setup();
    c.paintStroke({ brushId: 'portal-paint', points: [pt(40, 20), pt(40, 60)] }); // down: 90°
    c.paintStroke({ brushId: 'portal-paint', points: [pt(140, 100), pt(200, 100)] }); // right: 0°
    c.paintStroke({ brushId: 'pencil-hb', color: '#ff0000', points: across });
    const s = surface(c);
    // Going right through a portal drawn downwards comes out going up through one drawn rightwards
    // (turned -90°): from the exit's centre (170, 100) towards y < 100.
    expect(painted(s, 165, 60, 175, 95)).toBeGreaterThan(0);
    expect(painted(s, 185, 90, 239, 110)).toBe(0);
  });

  it('comes out of every other portal at full strength, and an exit never enters another portal', async () => {
    const { c } = setup();
    twoPortals(c);
    // p3 sits on p2's exit path: one hop means p2's exit paints straight through it.
    c.paintStroke({ brushId: 'portal-paint', points: [pt(210, 20), pt(210, 60)] });
    const res = c.paintStroke({ brushId: 'pencil-hb', color: '#ff0000', points: across });
    expect(res.portalExits!.map((e) => `${e.enteredPortalId}>${e.exitPortalId}`)).toEqual(['p1>p2', 'p1>p3']);
    const s = surface(c);
    const own = readPixel(s, 60, 40)[3];
    expect(Math.abs(readPixel(s, 200, 40)[3] - own)).toBeLessThanOrEqual(2);
    expect(readPixel(s, 230, 40)[3]).toBeGreaterThan(0);
  });

  it('paints exactly what it paints without portals when it enters none (smoothing on)', async () => {
    const away = [pt(20, 120), pt(60, 130), pt(100, 125), pt(140, 140)];
    const plain = setup();
    plain.c.paintStroke({ brushId: 'airbrush', color: '#2244ff', seed: 5, points: away });
    const withPortals = setup();
    twoPortals(withPortals.c);
    const res = withPortals.c.paintStroke({ brushId: 'airbrush', color: '#2244ff', seed: 5, points: away });
    expect(res.portalExits).toEqual([]);
    expect(withPortals.c.document.strokes[0].portalExits).toBeUndefined();
    expect(pixels(withPortals.c)).toBe(pixels(plain.c));
  });

  it('undoes a stroke and all its exits in one step', async () => {
    const { c } = setup();
    twoPortals(c);
    c.paintStroke({ brushId: 'pencil-hb', color: '#ff0000', points: across });
    c.undo();
    expect(painted(surface(c), 0, 0, 240, 160)).toBe(0);
    expect(c.listPortals()).toHaveLength(2);
  });

  it('replays, saves and loads to the same pixels after the portals are gone, jitter included', async () => {
    const { c, r } = setup();
    twoPortals(c);
    c.paintStroke({ brushId: 'spray-can', color: '#118833', seed: 9, points: across });
    const want = pixels(c);
    const saved = JSON.stringify(c.toJSON());
    ok(await r.callTool('clear_portals', {}));
    expect(c.listPortals()).toEqual([]);
    // Replay onto a clean layer: the recorded exit paints again.
    c.clearLayer(c.document.layers[0].id);
    const before = pixels(c);
    c.replayStrokes({ strokeIds: [c.document.strokes[0].id] });
    expect(pixels(c)).not.toBe(before);
    const loaded = new PaintEditorController({ width: 240, height: 160, paper: 'smooth' });
    loaded.loadJSON(JSON.parse(saved));
    expect(loaded.listPortals().map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(loaded.document.strokes[0].portalExits).toEqual(c.document.strokes[0].portalExits);
    expect(pixels(loaded)).toBe(want);
  });

  it('a replayed stroke from before the portals paints no exits', async () => {
    const { c } = setup();
    c.paintStroke({ brushId: 'pencil-hb', color: '#ff0000', points: across });
    twoPortals(c);
    c.replayStrokes({ strokeIds: ['s1'], dy: 60 });
    expect(c.document.strokes[1].portalExits).toBeUndefined();
    expect(painted(surface(c), 150, 0, 240, 160)).toBe(0);
  });

  it('shows the exit while the pen is still down', async () => {
    const { c } = setup();
    twoPortals(c);
    const s = c.beginStroke({ brushId: 'pencil-hb', color: '#ff0000' });
    s.push(across);
    const live = (c as unknown as { live: { surface: TiledSurface } | null }).live?.surface ?? null;
    expect(live, 'a live surface').not.toBeNull();
    expect(painted(live as TiledSurface, 185, 35, 215, 45)).toBeGreaterThan(0);
    const result = s.end();
    expect(result.portalExits?.map((e) => e.exitPortalId)).toEqual(['p2']);
    expect(c.document.strokes[0].portalExits).toHaveLength(1);
  });

  it('goes through portals with wet paint too', async () => {
    const { c } = setup();
    twoPortals(c);
    const res = c.paintStroke({ brushId: 'watercolor-round', color: '#3355aa', points: across });
    expect(res.portalExits?.map((e) => e.exitPortalId)).toEqual(['p2']);
    expect(c.document.strokes[0].portalExits).toHaveLength(1);
    c.dryPaint();
    expect(painted(surface(c), 185, 30, 225, 50)).toBeGreaterThan(0);
  });

  it('builds a closed exit’s smudge patch only when it opens', async () => {
    const brush = normalizePaintBrush({ engine: 'smudge', tip: { size: 512 } });
    const closed = { map: (p: { x: number; y: number }) => p, linear: [1, 0, 0, 1] as const, from: Infinity };
    const target = { offset: { x: 0, y: 0 }, read: () => null, write: () => new Uint8ClampedArray(256 * 256 * 4) } as never;
    const stroke = new PaintDabStroke(brush, { target, color: [0, 0, 0], secondary: [1, 1, 1], load: { reservoir: null, amount: 0, pickup: null }, grain: null, paperDepth: 0, copies: [{ map: (p) => p, linear: [1, 0, 0, 1] }, ...Array.from({ length: 30 }, () => closed)] });
    const states = (stroke as unknown as { states: unknown[] }).states;
    expect(states.filter((x) => x !== null)).toHaveLength(1);
    stroke.openCopy(3, 0);
    expect(states.filter((x) => x !== null)).toHaveLength(1);
  });

  it('moves portals and exits when the canvas grows', async () => {
    const { c } = setup();
    twoPortals(c);
    c.paintStroke({ brushId: 'pencil-hb', color: '#ff0000', points: across });
    c.extendCanvas({ left: 20, top: 10 });
    expect(c.listPortals()[0].center).toEqual({ x: 60, y: 50 });
    expect(c.listPortals()[0].points[0]).toEqual({ x: 60, y: 30 });
    // The exit is a pure translation between the portals: the same after the move.
    expect(c.document.strokes[0].portalExits![0].map.map((v) => Math.round(v * 1e9) / 1e9)).toEqual([1, 0, 0, 1, 140, 0]);
  });

  it('removes portals by id, checking every id first, and clears them', async () => {
    const { c, r } = setup();
    twoPortals(c);
    c.paintStroke({ brushId: 'portal-paint', points: [pt(100, 120)] });
    expect(errorText(await r.callTool('remove_portals', { ids: ['p1', 'p9'] }))).toBe('Unknown portal "p9". Call list_portals for the ids.');
    expect(c.listPortals()).toHaveLength(3);
    expect(errorText(await r.callTool('remove_portals', { ids: [] }))).toMatch(/ids/);
    const res = ok(await r.callTool('remove_portals', { ids: ['p2'] }));
    expect(res.removed).toEqual(['p2']);
    expect(res.portals.map((p: PaintPortal) => p.id)).toEqual(['p1', 'p3']);
    // A new portal takes the next number.
    expect(c.paintStroke({ brushId: 'portal-paint', points: [pt(10, 150)] }).portal?.id).toBe('p4');
    expect(ok(await r.callTool('clear_portals', {}))).toEqual({ removed: 3 });
    expect(ok(await r.callTool('clear_portals', {}))).toEqual({ removed: 0 });
    c.undo();
    expect(c.listPortals()).toHaveLength(3);
    expect(errorText(await r.callTool('remove_portals', { ids: ['x'], extra: 1 }))).toMatch(/extra/);
  });

  it('removing a portal changes later strokes only', async () => {
    const { c } = setup();
    twoPortals(c);
    c.paintStroke({ brushId: 'pencil-hb', color: '#ff0000', points: across });
    const was = pixels(c);
    c.removePortals(['p2']);
    expect(pixels(c)).toBe(was);
    const res = c.paintStroke({ brushId: 'pencil-hb', color: '#00ff00', points: across.map((p) => ({ ...p, y: p.y + 10 })) });
    expect(res.portalExits).toEqual([]);
  });
});
