import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { describeGravityWell, gravityWellsFromJSON, makeGravityWell, MAX_GRAVITY_WELLS, MAX_WELL_POINTS, nextWellId, normalizeGravity, wellPath, wellPull } from '../src/paint-editor/gravity';
import { gravityField } from '../src/paint/wet/flow';
import { tiltAccel } from '../src/paint/wet/model';
import { BRUSH_PRESETS, normalizeBrushSpec, resolveBrush, resolveFamily } from '../src/brushes';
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

function setup(width = 96, height = 96) {
  const c = new PaintEditorController({ width, height, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });
  const r = new ToolRegistry({ validateArguments: true });
  r.register(createPaintEditorToolProvider(c, { namespace: '' }));
  return { c, r };
}

const surface = (c: PaintEditorController): TiledSurface => (c.document.layers[0] as { surface: TiledSurface }).surface;
function painted(s: TiledSurface, w: number, h: number): number {
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (readPixel(s, x, y)[3] > 0) n++;
  return n;
}

/** A colourless well along y = 80. */
const well = { brushId: 'gravity-well', color: '#000000', seed: 1, points: [pt(10, 80), pt(86, 80)] };

describe('gravity settings and wells', () => {
  it('normalizes into range', () => {
    expect(normalizeGravity({ mass: 3, reach: 0, sign: 'up', override: -1 })).toEqual({ mass: 1, reach: 1, sign: 'attract', override: 0 });
    expect(normalizeGravity({})).toEqual({ mass: 0.5, reach: 8, sign: 'attract', override: 0 });
  });

  it('lays a well from a stroke: mass times mean pressure, reach in px, thinned path', () => {
    const w = makeGravityWell('g1', 'L', [pt(0, 0, 0.5), pt(10, 0, 1)], normalizeGravity({ mass: 0.8, reach: 4 }), 20);
    expect(w).toEqual({ id: 'g1', layerId: 'L', points: [{ x: 0, y: 0 }, { x: 10, y: 0 }], mass: 0.6, reach: 40, sign: 'attract', override: 0 });
    const long = wellPath(Array.from({ length: 500 }, (_, i) => ({ x: i / 3, y: 0 })));
    expect(long).toHaveLength(MAX_WELL_POINTS);
    expect(long[0]).toEqual({ x: 0, y: 0 });
    expect(long.at(-1)).toEqual({ x: 166.33, y: 0 });
    expect(nextWellId([w, { ...w, id: 'g7' }])).toBe('g8');
    expect(describeGravityWell(w).bounds).toEqual({ x: -40, y: -40, width: 90, height: 80 });
    expect(wellPull({ ...w, sign: 'repel' }).mass).toBe(-0.6);
  });

  it('pulls toward the path, falls off to nothing at the reach, and can cancel the tilt', () => {
    const w = wellPull(makeGravityWell('g1', 'L', [pt(50, 50), pt(50, 50)], normalizeGravity({ mass: 1, reach: 2 }), 20));
    const field = gravityField([w], [0, 0])!;
    const [ax, ay] = field(40, 50);
    expect(ax).toBeGreaterThan(0);
    expect(ay).toBeCloseTo(0);
    expect(field(50, 35)[1]).toBeGreaterThan(0);
    expect(field(50, 35)[1]).toBeLessThan(field(50, 45)[1]);
    expect(field(50, 71)).toEqual([0, 0]);
    expect(gravityField([{ ...w, mass: -1 }], [0, 0])!(40, 50)[0]).toBeLessThan(0);
    const tilt = tiltAccel({ angle: 30, direction: 0 });
    expect(tilt[0]).toBeCloseTo(0);
    expect(tilt[1]).toBeGreaterThan(0);
    const calm = gravityField([{ ...w, mass: 0, override: 1 }], tilt)!;
    expect(calm(50, 50)[1]).toBeCloseTo(-tilt[1]);
    expect(gravityField([], tilt)).toBeNull();
  });

  it('reads saved wells and drops broken ones', () => {
    expect(gravityWellsFromJSON(null)).toEqual([]);
    const good = { id: 'g1', layerId: 'L', points: [{ x: 1, y: 2 }], mass: 0.5, reach: 10, sign: 'repel', override: 0.2 };
    expect(gravityWellsFromJSON([good, { id: 'x' }, { ...good, id: 'g2', points: [] }])).toEqual([good]);
  });

  it('is a facet of continuous marks, dropped from tools and particle marks, and makes a brush volatile', () => {
    const b = normalizeBrushSpec({ id: 'x', name: 'X', kind: 'mark', medium: 'ink', tip: { shape: 'round' }, gravity: { mass: 0.2 } });
    expect(resolveBrush(b).gravity).toEqual({ mass: 0.2, reach: 8, sign: 'attract', override: 0 });
    expect(resolveFamily({ ...b, family: undefined })).toBe('volatile');
    const tool = normalizeBrushSpec({ id: 't', name: 'T', kind: 'tool', tool: 'eraser', tip: { shape: 'round' }, gravity: {} } as never);
    expect(tool.gravity).toBeUndefined();
    const dots = normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, marks: { kind: 'particles' }, gravity: {} });
    expect(dots.gravity).toBeUndefined();
    for (const id of ['gravity-well', 'antigravity-well', 'heavy-wash']) expect(resolveBrush(BRUSH_PRESETS.find((b) => b.id === id)!).gravity, id).toBeTruthy();
  });
});

describe('gravity paint', () => {
  it('lays a colourless well that paints nothing, and lists it', async () => {
    const { c, r } = setup();
    const res = ok(await r.callTool('paint_stroke', well));
    expect(res.gravityWell).toMatchObject({ id: 'g1', mass: 0.7, reach: 72, sign: 'attract', override: 0, points: [{ x: 10, y: 80 }, { x: 86, y: 80 }] });
    expect(painted(surface(c), 96, 96)).toBe(0);
    const list = ok(await r.callTool('list_gravity_wells', {}));
    expect(list.wells.map((w: { id: string }) => w.id)).toEqual(['g1']);
    expect(list.remaining).toBe(MAX_GRAVITY_WELLS - 1);
    c.undo();
    expect(ok(await r.callTool('list_gravity_wells', {})).wells).toEqual([]);
    c.redo();
    expect(c.listGravityWells()).toHaveLength(1);
    c.dispose();
  });

  it('pulls wet paint toward an attracting well and pushes it from a repelling one', async () => {
    const run = async (brushId?: string) => {
      const { c, r } = setup();
      if (brushId) ok(await r.callTool('paint_stroke', { ...well, brushId }));
      ok(await r.callTool('paint_stroke', { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [pt(24, 50), pt(72, 50)] }));
      ok(await r.callTool('advance_wet_paint', { steps: 120 }));
      const b = c.wetState().layers[0].wetBounds!;
      c.dispose();
      return b;
    };
    const none = await run();
    const pulled = await run('gravity-well');
    const pushed = await run('antigravity-well');
    expect(pulled.y + pulled.height).toBeGreaterThan(none.y + none.height);
    expect(pushed.y).toBeLessThan(none.y);
  }, 60_000);

  it('retunes, moves and removes wells as single undo steps', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', well));
    ok(await r.callTool('paint_stroke', { ...well, brushId: 'antigravity-well' }));
    const moved = ok(await r.callTool('update_gravity_well', { id: 'g1', mass: 0.3, reach: 20, sign: 'repel', override: 0.5, dx: 2, dy: -10 }));
    expect(moved).toMatchObject({ id: 'g1', mass: 0.3, reach: 20, sign: 'repel', override: 0.5, points: [{ x: 12, y: 70 }, { x: 88, y: 70 }] });
    c.undo();
    expect(c.listGravityWells()[0]).toMatchObject({ mass: 0.7, sign: 'attract' });
    const gone = ok(await r.callTool('remove_gravity_wells', { ids: ['g1', 'g2'] }));
    expect(gone).toEqual({ removed: ['g1', 'g2'], wells: [] });
    c.undo();
    expect(c.listGravityWells()).toHaveLength(2);
    c.dispose();
  });

  it('refuses bad ids and values before changing anything', async () => {
    const { c, r } = setup();
    expect(errorText(await r.callTool('update_gravity_well', { id: 'g1' }))).toMatch(/the painting has no gravity wells/);
    ok(await r.callTool('paint_stroke', well));
    expect(errorText(await r.callTool('update_gravity_well', { id: 'g9', mass: 0.1 }))).toMatch(/Unknown gravity well "g9". Call list_gravity_wells/);
    expect(errorText(await r.callTool('update_gravity_well', { id: 'g1', mass: 2 }))).toMatch(/mass/);
    expect(() => c.updateGravityWell('g1', { reach: 1 })).toThrow(/reach 1 is out of range; use 2..2000/);
    expect(errorText(await r.callTool('remove_gravity_wells', { ids: ['g1', 'g4'] }))).toMatch(/Unknown gravity well "g4"/);
    expect(c.listGravityWells()).toHaveLength(1);
    c.dispose();
  });

  it(`stops laying wells at ${MAX_GRAVITY_WELLS}`, async () => {
    const { c, r } = setup();
    for (let i = 0; i < MAX_GRAVITY_WELLS; i++) ok(await r.callTool('paint_stroke', { ...well, points: [pt(10, i * 5), pt(80, i * 5)] }));
    const res = ok(await r.callTool('paint_stroke', well));
    expect(res.gravityWell).toBeUndefined();
    expect(ok(await r.callTool('list_gravity_wells', {})).remaining).toBe(0);
    c.dispose();
  });

  it('saves and loads its wells', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', well));
    const saved = JSON.parse(JSON.stringify(c.toJSON()));
    const d = new PaintEditorController({ width: 96, height: 96, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });
    d.loadJSON(saved);
    expect(d.listGravityWells()).toEqual(c.listGravityWells());
    c.dispose();
    d.dispose();
  });
});
