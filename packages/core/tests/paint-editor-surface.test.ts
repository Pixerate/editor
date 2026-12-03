import { describe, expect, it } from 'vitest';
import {
  PaintEditorController,
  PaintEditorError,
  PAPER_LIBRARY,
  SURFACE_FAMILIES,
  SURFACE_GROUPINGS,
  SURFACE_LIBRARY,
  createPaintEditorToolProvider,
  normalizeSurface,
  surfaceOfPaper,
  surfaceSliders,
  SURFACE_SLIDERS,
} from '../src/paint-editor';
import { combineTilt } from '../src/paint/wet/model';
import { magnetField, normalizeTerrain, TERRAIN_HEIGHT_GAIN, terrainField, terrainHeight, withTerrain, withTerrainHeight } from '../src/paint/wet/flow';
import { wetPaperInput } from '../src/paint-editor/wet';
import { normalizePaper } from '../src/paint-editor/paper';
import { combineCopies, MAX_STROKE_COPIES, normalizeSurfaceWarp, warpPoint, type SurfaceWarp } from '../src/paint-editor/surface-rules';
import type { Affine } from '../src/paint-editor/strokes';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel } from '../src/raster/surface';

const editor = () => new PaintEditorController({ width: 48, height: 32, paper: 'cold-pressed' });

function setup() {
  const c = editor();
  const r = new ToolRegistry();
  r.register(createPaintEditorToolProvider(c), { prefix: false });
  return { c, r };
}

const ok = (res: { isError?: boolean; structuredContent?: unknown; content: unknown[] }) => {
  expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
  return res.structuredContent as any;
};
const errorText = (res: { content: unknown[] }) => (res.content[0] as { text: string }).text;

describe('surface catalog (#959)', () => {
  it('has a grounded surface for every paper, and groupings for every family', () => {
    const grounded = SURFACE_LIBRARY.filter((s) => s.family === 'grounded');
    expect(grounded.map((s) => s.id)).toEqual(PAPER_LIBRARY.map((p) => p.preset));
    for (const s of SURFACE_LIBRARY) {
      expect(s.tier).toBeGreaterThanOrEqual(1);
      expect(PAPER_LIBRARY.some((p) => p.preset === s.paper)).toBe(true);
      expect(s.description.length).toBeGreaterThan(0);
    }
    expect(new Set(SURFACE_LIBRARY.map((s) => s.id)).size).toBe(SURFACE_LIBRARY.length);
    expect(SURFACE_GROUPINGS.flatMap((g) => g.families)).toEqual([...SURFACE_FAMILIES]);
    expect(SURFACE_GROUPINGS.map((g) => g.tier)).toEqual([1, 2, 3, 4]);
  });
});

describe('normalizeSurface (#967)', () => {
  it('needs an id and fills the rest from the catalog or the family', () => {
    expect(normalizeSurface(null)).toBeNull();
    expect(normalizeSurface('gesso')).toBeNull();
    expect(normalizeSurface({ name: 'No id' })).toBeNull();
    expect(normalizeSurface({ id: '   ' })).toBeNull();
    expect(normalizeSurface({ id: 'x'.repeat(65) })).toBeNull();
    expect(normalizeSurface({ id: 'gesso' })).toEqual({ id: 'gesso', name: 'Gesso panel', family: 'grounded', tier: 1 });
    expect(normalizeSurface({ id: 'host-ground', family: 'time' })).toEqual({ id: 'host-ground', name: 'host-ground', family: 'time', tier: 4 });
    expect(normalizeSurface({ id: 'cotton-canvas', family: 'strange', tier: 9 })).toEqual({ id: 'cotton-canvas', name: 'Cotton canvas', family: 'grounded', tier: 1 });
  });

  it('keeps rule settings it does not know, but never prototype keys', () => {
    const s = normalizeSurface(JSON.parse('{"id":"host-slab","family":"field","tier":2,"strength":0.5,"poles":[{"x":1,"y":2}],"__proto__":{"polluted":true},"skip":null}'))!;
    expect(s).toEqual({ id: 'host-slab', name: 'host-slab', family: 'field', tier: 2, strength: 0.5, poles: [{ x: 1, y: 2 }], skip: null });
    expect(Object.getPrototypeOf(s)).toBe(Object.prototype);
    expect((s as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe('PaintEditorController surfaces (#967)', () => {
  it('reads the paper as a grounded surface until one is chosen', () => {
    const c = editor();
    expect(c.getSurface().surface).toEqual(surfaceOfPaper(c.document.paper));
    expect(c.document.surface).toBeUndefined();
  });

  it('sets the paper and the surface as one undo step', () => {
    const c = editor();
    c.setPaper({ offset: { x: 5, y: 7 } });
    const r = c.setSurface({ id: 'gesso', name: ' Studio panel ' });
    expect(r.surface).toEqual({ id: 'gesso', name: 'Studio panel', family: 'grounded', tier: 1 });
    expect(r.paper.preset).toBe('gesso');
    expect(r.paper.offset).toEqual({ x: 5, y: 7 });
    expect(c.historyLabels().undo.at(-1)).toBe('Surface');
    c.undo();
    expect(c.document.paper.preset).toBe('cold-pressed');
    expect(c.document.surface).toBeUndefined();
    c.redo();
    expect(c.document.surface?.name).toBe('Studio panel');
  });

  it('refuses unknown surfaces and blank names without changing anything', () => {
    const c = editor();
    const before = c.document;
    expect(() => c.setSurface({ id: 'nope' })).toThrow(PaintEditorError);
    expect(() => c.setSurface({ id: 'nope' })).toThrow(/Unknown surface "nope". Call list_surfaces/);
    expect(() => c.setSurface({ id: 'gesso', name: '  ' })).toThrow(/Surface name must be 1..120 characters/);
    expect(c.document).toBe(before);
  });

  it('leaves a grounded surface when the paper changes, keeps it for a new sheet', () => {
    const c = editor();
    c.setSurface({ id: 'fine-linen', name: 'Linen' });
    c.newCanvas({ width: 20, height: 20 });
    expect(c.document.surface?.name).toBe('Linen');
    c.setPaper({ depth: 0.1 });
    expect(c.document.surface).toBeUndefined();
    expect(c.getSurface().surface).toMatchObject({ id: 'fine-linen', name: 'Fine linen', family: 'grounded' });
    c.setSurface({ id: 'gesso' });
    c.newCanvas({ paper: 'smooth' });
    expect(c.document.surface).toBeUndefined();
  });

  it('keeps a surface of another family, with its rule settings, through set_paper, save and load', () => {
    const c = editor();
    const json = c.toJSON() as Record<string, unknown>;
    expect(json.surface).toBeUndefined();
    const problems = c.loadJSON({ ...json, surface: { id: 'host-slab', family: 'field', strength: 0.5 } });
    expect(problems).toEqual([]);
    c.setPaper({ preset: 'smooth' });
    expect(c.document.surface).toEqual({ id: 'host-slab', name: 'host-slab', family: 'field', tier: 2, strength: 0.5 });
    const saved = c.toJSON() as Record<string, unknown>;
    expect(saved.surface).toEqual({ id: 'host-slab', name: 'host-slab', family: 'field', tier: 2, strength: 0.5 });
    const d = editor();
    expect(d.loadJSON(JSON.parse(JSON.stringify(saved)))).toEqual([]);
    expect(d.getSurface().surface).toEqual(c.getSurface().surface);
  });

  it('reports a saved surface without an id and loads the paper alone', () => {
    const c = editor();
    const problems = c.loadJSON({ ...(c.toJSON() as Record<string, unknown>), surface: { name: 'No id' } });
    expect(problems).toEqual(['surface has no usable id; the painting is on its paper alone.']);
    expect(c.document.surface).toBeUndefined();
    expect((c.toJSON() as Record<string, unknown>).surface).toBeUndefined();
  });
});

describe('setSurface applies a surface as one undo step (#960)', () => {
  it('applies the paper, UV light, ageing, symmetry and magnets together and undoes them together', () => {
    const c = editor();
    c.setSurface({ id: 'blacklight-board' });
    expect(c.getUvLight()).toEqual({ on: true, strength: 1.2, ambient: 0.1 });
    expect(c.document.paper.color).toBe('#16151c');
    expect(c.getSurface().surface.settings).toEqual({ paper: { color: '#16151c' }, uvLight: { on: true, strength: 1.2, ambient: 0.1 } });
    c.undo();
    expect(c.getUvLight().on).toBe(false);
    expect(c.document.paper.preset).toBe('cold-pressed');
    c.redo();
    expect(c.getUvLight().on).toBe(true);
  });

  it('puts back what the previous surface owned, and leaves alone what no surface set', () => {
    const c = editor();
    c.setAge({ years: 50 });
    c.setSurface({ id: 'kaleidoscope-card' });
    expect(c.guides.symmetry).toMatchObject({ mode: 'kaleidoscope', segments: 8, center: { x: 24, y: 16 } });
    expect(c.getAge().years).toBe(50);
    c.setSurface({ id: 'old-master-panel' });
    expect(c.guides.symmetry.mode).toBe('off');
    expect(c.getAge().years).toBe(200);
    c.setSurface({ id: 'magnet-slab', magnets: [{ x: 10, y: 12, strength: -0.5 }] });
    expect(c.getAge().years).toBe(0);
    expect(c.listMagnets()).toEqual([{ id: 'mag1', x: 10, y: 12, strength: -0.5, radius: 72 }]);
    c.setSurface({ id: 'gesso' });
    expect(c.listMagnets()).toEqual([]);
    expect(c.historyLabels().undo.filter((l) => l === 'Surface')).toHaveLength(4);
    c.undo();
    expect(c.listMagnets()).toHaveLength(1);
    c.undo();
    expect(c.getAge().years).toBe(200);
    expect(c.listMagnets()).toEqual([]);
    c.undo();
    expect(c.guides.symmetry.mode).toBe('kaleidoscope');
  });

  it('places catalog magnets at fractions of the canvas', () => {
    const c = editor();
    const r = c.setSurface({ id: 'magnet-slab' });
    expect(c.listMagnets()).toEqual([{ id: 'mag1', x: 24, y: 16, strength: 1, radius: 240 }]);
    expect(r.surface.settings).toMatchObject({ magnets: [{ x: 24, y: 16, strength: 1, radius: 240 }] });
  });

  it('checks everything before changing anything', () => {
    const c = editor();
    const before = c.document;
    expect(() => c.setSurface({ id: 'gesso', uvLight: { strength: 9 } })).toThrow(/strength 9 is out of range/);
    expect(() => c.setSurface({ id: 'gesso', age: { years: -1 } })).toThrow(/age: years -1 is out of range/);
    expect(() => c.setSurface({ id: 'gesso', magnets: [{ x: 1, y: 1 }, { x: 1, y: Number.NaN }] })).toThrow(/magnets\[1\]: y NaN/);
    expect(() => c.setSurface({ id: 'gesso', paper: { preset: 'smooth' } })).toThrow(/paper.preset can't be set/);
    expect(() => c.setSurface({ id: 'gesso', paper: { color: 'red' } })).toThrow(PaintEditorError);
    expect(c.document).toBe(before);
    expect(c.getUvLight().on).toBe(false);
  });

  it('saves the applied settings with the surface', () => {
    const c = editor();
    c.setSurface({ id: 'old-master-panel', paper: { depth: 0.1 }, age: { years: 120 } });
    const d = editor();
    expect(d.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    expect(d.getSurface()).toEqual(c.getSurface());
    expect(d.getAge().years).toBe(120);
    expect(d.document.paper.depth).toBe(0.1);
  });
});

describe('surface heat sources (#963)', () => {
  const big = () => new PaintEditorController({ width: 128, height: 96, paper: 'cold-pressed' });

  it('warms the canvas around the hotplate and holds it warm as time passes', () => {
    const c = big();
    const r = c.setSurface({ id: 'hotplate' });
    expect(r.surface.settings).toMatchObject({ heat: [{ x: 64, y: 48, radius: 160, temperature: 0.9 }] });
    const centre = () => c.getHeat([{ x: 64, y: 48 }]).samples[0].temperature;
    expect(centre()).toBeGreaterThan(0.85);
    const after = c.advanceHeat(200);
    expect(after.max).toBeGreaterThan(0.85);
    expect(centre()).toBeGreaterThan(0.85);
    c.undo();
    expect(c.getHeat().max).toBe(0);
  });

  it('holds heat from nothing on advance_heat, and lets it cool once another surface is chosen', () => {
    const c = big();
    c.setSurface({ id: 'gesso', heat: [{ x: 10, y: 10, radius: 20, temperature: 0.6 }] });
    c.clearHeat();
    expect(c.getHeat().max).toBe(0);
    expect(c.advanceHeat(1).max).toBeGreaterThan(0.5);
    c.setSurface({ id: 'smooth' });
    expect(c.getSurface().surface.settings).toBeUndefined();
    const warm = c.getHeat().max;
    expect(warm).toBeGreaterThan(0);
    expect(c.advanceHeat(200).max).toBeLessThan(warm);
  });

  it('dries wet paint under the hotplate in the same undo step', async () => {
    const c = new PaintEditorController({ width: 64, height: 64, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
    ok(await reg.callTool('paint_stroke', { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 32, pressure: 0.8 }, { x: 44, y: 32, pressure: 0.8 }] }));
    expect(c.wetState().wet).toBe(true);
    ok(await reg.callTool('set_surface', { id: 'hotplate' }));
    expect(c.wetState().wet).toBe(false);
    c.undo();
    expect(c.wetState().wet).toBe(true);
    expect(c.getHeat().max).toBe(0);
    c.dispose();
  });

  it('checks heat sources before changing anything', () => {
    const c = big();
    const before = c.document;
    expect(() => c.setSurface({ id: 'gesso', heat: [{ x: 1, y: Number.NaN }] })).toThrow(/heat\[0\] needs finite x and y/);
    expect(() => c.setSurface({ id: 'gesso', heat: [{ x: 1, y: 1, radius: 0 }] })).toThrow(/heat\[0\]: radius 0 is out of range/);
    expect(() => c.setSurface({ id: 'gesso', heat: [{ x: 1, y: 1, temperature: 2 }] })).toThrow(/heat\[0\]: temperature 2 is out of range/);
    expect(() => c.setSurface({ id: 'gesso', heat: Array.from({ length: 17 }, () => ({ x: 1, y: 1 })) })).toThrow(/at most 16/);
    expect(c.document).toBe(before);
  });

  it('sets heat sources through the tool, with defaults filled in', async () => {
    const c = big();
    const r = new ToolRegistry();
    r.register(createPaintEditorToolProvider(c), { prefix: false });
    const set = ok(await r.callTool('set_surface', { id: 'gesso', heat: [{ x: 20, y: 30 }] }));
    expect(set.surface.settings.heat).toEqual([{ x: 20, y: 30, radius: 64, temperature: 0.8 }]);
    expect(errorText(await r.callTool('set_surface', { id: 'gesso', heat: [{ x: 20 }] }))).toMatch(/y/);
  });
});

describe('surface tilt bias (#963)', () => {
  const wetEditor = () => new PaintEditorController({ width: 64, height: 64, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });

  it('adds tilts as downhill pulls', () => {
    expect(combineTilt({ angle: 30, direction: 90 }, { angle: 0, direction: 0 })).toEqual({ angle: 30, direction: 90 });
    expect(combineTilt({ angle: 0, direction: 0 }, { angle: 20, direction: 10 })).toEqual({ angle: 20, direction: 10 });
    expect(combineTilt({ angle: 30, direction: 0 }, { angle: 30, direction: 180 })).toEqual({ angle: 0, direction: 0 });
    const t = combineTilt({ angle: 30, direction: 0 }, { angle: 30, direction: 90 });
    expect(t.direction).toBeCloseTo(45, 6);
    expect(Math.sin((t.angle * Math.PI) / 180)).toBeCloseTo(Math.SQRT1_2, 6);
    expect(combineTilt({ angle: 90, direction: 0 }, { angle: 90, direction: 0 }).angle).toBe(90);
  });

  it('slants the water with the easel, on top of the device tilt, and undoes with the surface', () => {
    const c = wetEditor();
    c.setCanvasTilt({ angle: 10, direction: 90 });
    c.setSurface({ id: 'slanted-easel' });
    const st = c.wetState();
    expect(st.tilt).toEqual({ angle: 10, direction: 90 });
    expect(st.surfaceTilt).toEqual({ angle: 20, direction: 0 });
    expect(st.effectiveTilt).toEqual(combineTilt({ angle: 10, direction: 90 }, { angle: 20, direction: 0 }));
    c.setCanvasTilt({ angle: 0 });
    expect(c.wetState().effectiveTilt).toEqual({ angle: 20, direction: 0 });
    c.undo();
    expect(c.wetState().surfaceTilt).toBeUndefined();
    c.redo();
    expect(c.wetState().surfaceTilt).toEqual({ angle: 20, direction: 0 });
    c.dispose();
  });

  it('runs wet paint downhill on the easel alone', async () => {
    const run = async (angle: number) => {
      const c = wetEditor();
      const reg = new ToolRegistry({ validateArguments: true });
      reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
      ok(await reg.callTool('set_surface', { id: 'slanted-easel', tilt: { angle } }));
      ok(await reg.callTool('paint_stroke', { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 20, pressure: 1 }, { x: 44, y: 20, pressure: 1 }] }));
      ok(await reg.callTool('advance_wet_paint', { steps: 120 }));
      const b = c.wetState().layers[0].wetBounds;
      c.dispose();
      return b;
    };
    const flat = await run(0);
    const slanted = await run(80);
    expect(flat && slanted).toBeTruthy();
    expect(slanted!.y + slanted!.height).toBeGreaterThan(flat!.y + flat!.height);
  }, 30_000);

  it('saves the bias with the surface and refuses a bad one', () => {
    const c = wetEditor();
    expect(() => c.setSurface({ id: 'gesso', tilt: { angle: 95 } })).toThrow(/tilt: angle 95 is out of range/);
    expect(() => c.setSurface({ id: 'gesso', tilt: { direction: Number.NaN } })).toThrow(/tilt: direction NaN/);
    c.setSurface({ id: 'gesso', tilt: { angle: 15, direction: 400 } });
    expect(c.getSurface().surface.settings).toEqual({ tilt: { angle: 15, direction: 40 } });
    const d = wetEditor();
    expect(d.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    expect(d.wetState().surfaceTilt).toEqual({ angle: 15, direction: 40 });
    expect(surfaceSliders(d.getSurface().surface).map((s) => s.path)).toEqual(['tilt.angle', 'tilt.direction']);
    d.setSurfaceValue('tilt.angle', 30);
    expect(d.wetState().surfaceTilt).toEqual({ angle: 30, direction: 40 });
    c.dispose();
    d.dispose();
  });
});

describe('surface current (#962)', () => {
  const wetEditor = () => new PaintEditorController({ width: 64, height: 64, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });
  const stroke = { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 32, pressure: 1 }, { x: 44, y: 32, pressure: 1 }] };

  it('runs every wet layer without its own flow map on the current, and undoes with the surface', async () => {
    const c = wetEditor();
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
    const set = ok(await reg.callTool('set_surface', { id: 'whirlpool-basin' }));
    expect(set.surface.settings.flow).toEqual({ kind: 'swirl', strength: 0.6, angle: 0, clockwise: true, scale: 120, seed: 1 });
    ok(await reg.callTool('paint_stroke', stroke));
    const id = c.document.activeLayerId;
    expect(c.wet.world!.hasFlow(id)).toBe(true);
    expect(c.wetState().surfaceFlow).toMatchObject({ kind: 'swirl' });
    // A layer's own flow map wins; none goes back to the current.
    c.setFlowMap(id, { kind: 'linear', angle: 90 });
    expect(c.wet.world!.hasFlow(id)).toBe(true);
    c.setFlowMap(id, { kind: 'none' });
    expect(c.wet.world!.hasFlow(id)).toBe(true);
    ok(await reg.callTool('set_surface', { id: 'smooth' }));
    expect(c.wet.world!.hasFlow(id)).toBe(false);
    expect(c.wetState().surfaceFlow).toBeUndefined();
    c.undo();
    expect(c.wet.world!.hasFlow(id)).toBe(true);
    c.dispose();
  });

  it('carries wet paint downstream on a linear current', async () => {
    const run = async (kind: 'none' | 'linear') => {
      const c = wetEditor();
      const reg = new ToolRegistry({ validateArguments: true });
      reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
      ok(await reg.callTool('set_surface', { id: 'smooth', flow: { kind, strength: 1, angle: 0 } }));
      ok(await reg.callTool('paint_stroke', stroke));
      ok(await reg.callTool('advance_wet_paint', { steps: 120 }));
      const b = c.wetState().layers[0].wetBounds;
      c.dispose();
      return b;
    };
    const still = await run('none');
    const carried = await run('linear');
    expect(still && carried).toBeTruthy();
    expect(carried!.y + carried!.height).toBeGreaterThan(still!.y + still!.height);
  }, 30_000);

  it('refuses a bad current before changing anything, and saves a good one', () => {
    const c = wetEditor();
    const before = c.document;
    expect(() => c.setSurface({ id: 'smooth', flow: { kind: 'swirl', center: { x: 1, y: 1 } } })).toThrow(/has no center/);
    expect(() => c.setSurface({ id: 'smooth', flow: { kind: 'eddy' as never } })).toThrow(/flow: kind "eddy"/);
    expect(() => c.setSurface({ id: 'smooth', flow: { kind: 'linear', strength: 2 } })).toThrow(/flow: strength 2 is out of range/);
    expect(c.document).toBe(before);
    c.setSurface({ id: 'smooth', flow: { kind: 'turbulent', scale: 64 } });
    const d = wetEditor();
    expect(d.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    expect(d.wetState().surfaceFlow).toMatchObject({ kind: 'turbulent', scale: 64 });
    d.setSurfaceValue('flow.strength', 0.9);
    expect(d.wetState().surfaceFlow!.strength).toBe(0.9);
    c.dispose();
    d.dispose();
  });
});

describe('surface terrain (#962)', () => {
  const wetEditor = () => new PaintEditorController({ width: 64, height: 64, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });

  it('pushes water downhill: into a basin, off a dome, across ridges, into the hollows of hills', () => {
    const basin = terrainField(normalizeTerrain({ kind: 'basin', depth: 1 }), 100, 100)!;
    const [bx, by] = basin(90, 50);
    expect(bx).toBeLessThan(0);
    expect(by).toBeCloseTo(0, 12);
    expect(terrainField(normalizeTerrain({ kind: 'dome', depth: 1 }), 100, 100)!(90, 50)[0]).toBeGreaterThan(0);
    expect(terrainField(normalizeTerrain({ kind: 'basin', depth: 0 }), 100, 100)).toBeNull();
    // Ridges across canvas down (angle 0): the push is along y, and turns back half a period on.
    const ridges = terrainField(normalizeTerrain({ kind: 'ridges', depth: 1, scale: 40 }), 100, 100)!;
    expect(ridges(10, 0)[0]).toBeCloseTo(0, 12);
    expect(Math.sign(ridges(10, 0)[1])).toBe(-Math.sign(ridges(10, 20)[1]));
    // Hills: a gradient field, so it is the same seed after seed, and differs between seeds.
    const hills = (seed: number) => terrainField(normalizeTerrain({ kind: 'hills', depth: 1, scale: 32, seed }), 100, 100)!;
    expect(hills(3)(17, 23)).toEqual(hills(3)(17, 23));
    expect(hills(3)(17, 23)).not.toEqual(hills(4)(17, 23));
    // Added to a flow map at its strength.
    const sum = withTerrain(() => [1, 2], 0.5, () => [0.25, 0.5]);
    expect(sum(0, 0)).toEqual([0.75, 1.5]);
  });

  it('runs every wet layer on the terrain, its own flow map included, and undoes with the surface', async () => {
    const c = wetEditor();
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
    const set = ok(await reg.callTool('set_surface', { id: 'rolling-hills' }));
    expect(set.surface.settings.terrain).toEqual({ kind: 'hills', depth: 0.7, scale: 96, angle: 0, seed: 3 });
    ok(await reg.callTool('paint_stroke', { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 32, pressure: 1 }, { x: 44, y: 32, pressure: 1 }] }));
    const id = c.document.activeLayerId;
    expect(c.wet.world!.hasFlow(id)).toBe(true);
    expect(c.wetState().surfaceTerrain).toMatchObject({ kind: 'hills' });
    c.setFlowMap(id, { kind: 'linear' });
    expect(c.wet.world!.hasFlow(id)).toBe(true);
    c.setFlowMap(id, { kind: 'none' });
    expect(c.wet.world!.hasFlow(id)).toBe(true);
    ok(await reg.callTool('set_surface', { id: 'rough-watercolor' }));
    expect(c.wet.world!.hasFlow(id)).toBe(false);
    c.undo();
    expect(c.wet.world!.hasFlow(id)).toBe(true);
    c.dispose();
  });

  it('gathers wet paint in a basin and spreads it off a dome', async () => {
    const run = async (terrain?: { kind: 'basin' | 'dome'; depth: number }) => {
      const c = wetEditor();
      const reg = new ToolRegistry({ validateArguments: true });
      reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
      ok(await reg.callTool('set_surface', terrain ? { id: 'smooth', terrain } : { id: 'smooth' }));
      ok(await reg.callTool('paint_stroke', { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 32, pressure: 1 }, { x: 44, y: 32, pressure: 1 }] }));
      ok(await reg.callTool('advance_wet_paint', { steps: 120 }));
      const cells = c.wetState().layers[0].wetCells;
      c.dispose();
      return cells;
    };
    const flat = await run();
    expect(await run({ kind: 'basin', depth: 1 })).toBeLessThan(flat);
    expect(await run({ kind: 'dome', depth: 1 })).toBeGreaterThan(flat);
  }, 30_000);

  it('raises the paper the water runs on where the terrain is high, its downhill matching the push', () => {
    const t = (kind: 'basin' | 'dome' | 'ridges' | 'hills') => normalizeTerrain({ kind, depth: 1, scale: 40, seed: 3 });
    for (const kind of ['basin', 'dome', 'ridges', 'hills'] as const) {
      const h = terrainHeight(t(kind), 100, 100)!;
      const push = terrainField(t(kind), 100, 100)!;
      for (const [x, y] of [[80, 30], [23, 61], [55, 12]] as const) {
        expect(h(x, y)).toBeGreaterThanOrEqual(0);
        expect(h(x, y)).toBeLessThanOrEqual(1);
        // Downhill: the push points to where the height falls.
        const [px, py] = push(x, y);
        const n = Math.hypot(px, py);
        if (n < 1e-9) continue;
        expect(h(x + px / n, y + py / n), `${kind} at ${x},${y}`).toBeLessThan(h(x, y));
      }
    }
    expect(terrainHeight(t('basin'), 100, 100)!(50, 50)).toBe(0);
    expect(terrainHeight(t('dome'), 100, 100)!(50, 50)).toBe(1);
    expect(terrainHeight(normalizeTerrain({ kind: 'basin', depth: 0 }), 100, 100)).toBeNull();
    const flat = () => 0.5;
    expect(withTerrainHeight(flat, null, 100, 100)).toBe(flat);
    expect(withTerrainHeight(flat, t('basin'), 100, 100)(50, 50)).toBeCloseTo(0.5 - TERRAIN_HEIGHT_GAIN / 2, 12);
    // Smooth paper reads the terrain too.
    const paper = normalizePaper({ preset: 'smooth' });
    expect(wetPaperInput(paper).heightAt(50, 50)).toBe(0.5);
    const shaped = wetPaperInput(paper, { spec: normalizeTerrain({ kind: 'dome', depth: 0.5 }), width: 100, height: 100 });
    expect(shaped.heightAt(50, 50)).toBeCloseTo(0.5 + 0.25 * TERRAIN_HEIGHT_GAIN, 12);
  });

  it('gives the wet world the terrain\'s paper when the surface sets one, and back when it goes', () => {
    const c = wetEditor();
    c.setSurface({ id: 'smooth' });
    c.paintStroke({ brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 32, pressure: 1 }, { x: 44, y: 32, pressure: 1 }] });
    const world = c.wet.world!;
    const papers: number[] = [];
    const set = world.setPaper.bind(world);
    world.setPaper = (p) => {
      papers.push(p.heightAt(32, 32));
      set(p);
    };
    c.setSurface({ id: 'smooth', terrain: { kind: 'basin', depth: 1 } });
    c.setSurface({ id: 'smooth' });
    expect(papers[0]).toBeCloseTo(0.5 - TERRAIN_HEIGHT_GAIN / 2, 12);
    expect(papers[papers.length - 1]).toBe(0.5);
    c.dispose();
  });

  it('refuses a bad terrain before changing anything, and saves a good one', () => {
    const c = wetEditor();
    const before = c.document;
    expect(() => c.setSurface({ id: 'smooth', terrain: { kind: 'canyon' as never } })).toThrow(/terrain: kind "canyon"/);
    expect(() => c.setSurface({ id: 'smooth', terrain: { kind: 'ridges', scale: 4 } })).toThrow(/terrain: scale 4 is out of range/);
    expect(() => c.setSurface({ id: 'smooth', terrain: { kind: 'basin', depth: -1 } })).toThrow(/terrain: depth -1 is out of range/);
    expect(c.document).toBe(before);
    c.setSurface({ id: 'smooth', terrain: { kind: 'ridges', scale: 64, angle: 450 } });
    const d = wetEditor();
    expect(d.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    expect(d.wetState().surfaceTerrain).toEqual({ kind: 'ridges', depth: 0.5, scale: 64, angle: 90, seed: 1 });
    d.setSurfaceValue('terrain.depth', 0.2);
    expect(d.wetState().surfaceTerrain!.depth).toBe(0.2);
    c.dispose();
    d.dispose();
  });
});

describe('surface water (#962)', () => {
  const wetEditor = () => new PaintEditorController({ width: 64, height: 64, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });

  it('caps every wet layer\'s viscosity and evaporation, new layers included, and lets the drink add after', () => {
    const c = wetEditor();
    c.setSurface({ id: 'smooth', water: { viscosity: 0.1, evaporation: 0.2 }, clock: { drink: 0.3 } });
    expect(c.document.surface!.settings).toMatchObject({ water: { viscosity: 0.1, evaporation: 0.2 } });
    c.paintStroke({ brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 32, pressure: 1 }, { x: 44, y: 32, pressure: 1 }] });
    const id = c.document.activeLayerId;
    const lane = () => (c.wet.world as any).laneOf(id).params as { viscosity: number; evaporation: number };
    expect(lane().viscosity).toBeCloseTo(0.1, 12);
    expect(lane().evaporation).toBeCloseTo(0.5, 12);
    expect(c.wetState().surfaceWater).toEqual({ viscosity: 0.1, evaporation: 0.2 });
    // The layer's own settings stay as they were, and come back when the surface goes.
    expect(c.wetState().layers[0].params.viscosity).toBe(0.3);
    c.setSurface({ id: 'smooth' });
    expect(lane().viscosity).toBeCloseTo(0.3, 12);
    expect(c.wetState().surfaceWater).toBeUndefined();
    c.undo();
    expect(lane().viscosity).toBeCloseTo(0.1, 12);
    expect(() => c.setSurface({ id: 'smooth', water: { viscosity: 2 } })).toThrow('water: viscosity 2 is out of range; use 0..1.');
    c.setSurfaceValue('water.evaporation', 0.05);
    expect(c.wetState().surfaceWater!.evaporation).toBe(0.05);
    c.dispose();
  });

  it('lets a slanted easel run its wash further than the same slant with ordinary water', async () => {
    const run = async (water?: { viscosity: number; evaporation: number }) => {
      const c = wetEditor();
      const reg = new ToolRegistry({ validateArguments: true });
      reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
      ok(await reg.callTool('set_surface', water ? { id: 'slanted-easel', water } : { id: 'slanted-easel' }));
      ok(await reg.callTool('paint_stroke', { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 16, y: 20, pressure: 1 }, { x: 48, y: 20, pressure: 1 }] }));
      ok(await reg.callTool('advance_wet_paint', { steps: 200 }));
      ok(await reg.callTool('dry_paint', {}));
      const surface = (c.document.layers[0] as { surface: Parameters<typeof readPixel>[0] }).surface;
      let lowest = 0;
      for (let y = 0; y < 64; y++) for (let x = 16; x < 48; x++) if (readPixel(surface, x, y)[3] > 24) lowest = y;
      c.dispose();
      return lowest;
    };
    expect(await run()).toBeGreaterThan(await run({ viscosity: 1, evaporation: 1 }));
  }, 60_000);
});

describe('surface deposit rules (#964)', () => {
  const warp = (w: Partial<SurfaceWarp>) => (normalizeSurfaceWarp(w) as { warp: SurfaceWarp }).warp;
  const pt = (x: number, y: number) => ({ x, y, pressure: 0.5, time: 0 });

  it('warps points: twist turns them, pinch draws them in, bulge pushes them out, wave ripples them', () => {
    const t = warpPoint(warp({ kind: 'twist', strength: 1 }), 100, 100, pt(60, 50));
    expect(Math.hypot(t.x - 50, t.y - 50)).toBeCloseTo(10, 9);
    expect(t.y).toBeGreaterThan(50);
    expect(warpPoint(warp({ kind: 'twist', strength: 1 }), 100, 100, pt(0, 0))).toEqual(pt(0, 0));
    expect(warpPoint(warp({ kind: 'pinch', strength: 1 }), 100, 100, pt(60, 50)).x).toBeLessThan(60);
    expect(warpPoint(warp({ kind: 'bulge', strength: 1 }), 100, 100, pt(60, 50)).x).toBeGreaterThan(60);
    expect(warpPoint(warp({ kind: 'pinch', strength: 1, radius: 8 }), 100, 100, pt(60, 50))).toEqual(pt(60, 50));
    const w = warpPoint(warp({ kind: 'wave', strength: 1, scale: 40 }), 100, 100, pt(10, 50));
    expect(w.x).toBe(10);
    expect(w.y).toBeCloseTo(60, 9);
    expect(warpPoint(warp({ kind: 'wave', strength: 1, scale: 40 }), 100, 100, { ...pt(10, 50), pressure: 0.9 }).pressure).toBe(0.9);
    expect(normalizeSurfaceWarp({ kind: 'spin' as never })).toEqual({ error: 'warp: kind "spin" is not one of twist, pinch, bulge, wave.' });
    expect(normalizeSurfaceWarp({ kind: 'wave', scale: 2 })).toEqual({ error: 'warp: scale 2 is out of range; use 8..2048 px.' });
  });

  it('combines the guide copies with the mirrors, at most 63', () => {
    const flip: Affine = [-1, 0, 0, 1, 100, 0];
    const flop: Affine = [1, 0, 0, -1, 0, 100];
    expect(combineCopies([flip], [])).toEqual([flip]);
    const both = combineCopies([flip], [flop]);
    expect(both).toHaveLength(3);
    expect(both.map((m) => m.map((v) => v + 0))).toContainEqual([-1, 0, 0, -1, 100, 100]);
    const many = Array.from({ length: 20 }, () => flip);
    expect(combineCopies(many, many)).toHaveLength(MAX_STROKE_COPIES);
  });

  it('bends strokes on a whirl card and records the bent points, so replay paints the same', () => {
    const c = new PaintEditorController({ width: 100, height: 100, paper: 'smooth' });
    c.setSurface({ id: 'whirl-card' });
    const r = c.paintStroke({ points: [pt(55, 50), pt(80, 50)], brushId: 'ink-pen', color: '#000000' });
    const recorded = c.getStrokes()[0].points;
    expect(recorded[recorded.length - 1].y).not.toBe(50);
    const re = c.replayStrokes({ strokeIds: [r.strokeId!], dy: 0 });
    expect(re.bounds).toEqual(r.bounds);
    c.setSurface({ id: 'smooth' });
    c.paintStroke({ points: [pt(55, 50), pt(80, 50)], brushId: 'ink-pen', color: '#000000' });
    const plain = c.getStrokes()[c.getStrokes().length - 1].points;
    expect(plain[plain.length - 1].y).toBe(50);
  });

  it('paints every stroke four times in a hall of mirrors, with the guide off, and more with it on', async () => {
    const { c, r } = setup();
    ok(await r.callTool('set_surface', { id: 'hall-of-mirrors' }));
    c.paintStroke({ points: [pt(4, 4), pt(10, 4)], brushId: 'ink-pen', color: '#000000' });
    expect(c.getStrokes()[0].copies).toHaveLength(3);
    c.setSymmetry({ mode: 'vertical' });
    c.paintStroke({ points: [pt(4, 8), pt(10, 8)], brushId: 'ink-pen', color: '#000000' });
    expect(c.getStrokes()[1].copies).toHaveLength(7);
    ok(await r.callTool('set_surface', { id: 'smooth' }));
    c.paintStroke({ points: [pt(4, 12), pt(10, 12)], brushId: 'ink-pen', color: '#000000' });
    expect(c.getStrokes()[2].copies).toHaveLength(1);
  });

  it('refuses bad rules before changing anything, and saves good ones', async () => {
    const { c, r } = setup();
    const before = c.document;
    expect(() => c.setSurface({ id: 'smooth', warp: { kind: 'twist', strength: 3 } })).toThrow(/warp: strength 3 is out of range/);
    expect(() => c.setSurface({ id: 'smooth', mirrors: { mode: 'spiral' as never } })).toThrow(/mirrors: mode "spiral"/);
    expect(() => c.setSurface({ id: 'smooth', mirrors: { mode: 'dual', center: { x: 1, y: 1 } } as never })).toThrow(/have no center/);
    expect(c.document).toBe(before);
    const set = ok(await r.callTool('set_surface', { id: 'smooth', warp: { kind: 'wave', strength: 0.3 }, mirrors: { mode: 'kaleidoscope', segments: 5 } }));
    expect(set.surface.settings.warp).toEqual({ kind: 'wave', strength: 0.3, scale: 96 });
    expect(set.surface.settings.mirrors).toEqual({ mode: 'kaleidoscope', rotation: 0, segments: 5, mirror: true });
    expect(surfaceSliders(c.getSurface().surface).map((x) => x.path)).toEqual(['warp.strength', 'mirrors.segments', 'mirrors.rotation']);
    c.setSurfaceValue('mirrors.segments', 3);
    expect(c.getSurface().surface.settings).toMatchObject({ mirrors: { segments: 3 } });
  });
});

describe('surface sliders (#966)', () => {
  it('shows the sliders for what the surface sets and changes one value as one undo step', () => {
    const c = editor();
    expect(surfaceSliders(c.getSurface().surface)).toEqual([]);
    c.setSurface({ id: 'old-master-panel', paper: { depth: 0.1 } });
    expect(surfaceSliders(c.getSurface().surface).map((x) => x.path)).toEqual(SURFACE_SLIDERS.filter((x) => x.path.startsWith('age.')).map((x) => x.path));
    c.setSurfaceValue('age.years', 80);
    expect(c.getAge().years).toBe(80);
    expect(c.document.paper.depth).toBe(0.1);
    expect(c.getSurface().surface.settings).toMatchObject({ age: { years: 80, varnish: 0.7 } });
    expect(c.historyLabels().undo).toEqual(['Surface', 'Surface']);
    c.undo();
    expect(c.getAge().years).toBe(200);
  });

  it('refuses paths the surface does not set', () => {
    const c = editor();
    expect(() => c.setSurfaceValue('age.years', 5)).toThrow(/the paper alone\) doesn't set "age.years"/);
    c.setSurface({ id: 'blacklight-board' });
    expect(() => c.setSurfaceValue('age.years', 5)).toThrow(/"blacklight-board" doesn't set "age.years"/);
    expect(() => c.setSurfaceValue('uvLight.__proto__', 5)).toThrow(/doesn't set/);
    expect(() => c.setSurfaceValue('uvLight.strength', Number.NaN)).toThrow(/finite number/);
    expect(() => c.setSurfaceValue('uvLight.strength', 7)).toThrow(/strength 7 is out of range/);
    expect(c.getUvLight().strength).toBe(1.2);
  });
});

describe('surface tools', () => {
  it('lists, reads and sets the surface, closing the loop', async () => {
    const { c, r } = setup();
    const list = ok(await r.callTool('list_surfaces', {}));
    expect(list.surfaces.map((s: { id: string }) => s.id)).toContain('gesso');
    expect(list.families).toEqual(['grounded', 'field', 'rule', 'time']);
    expect(list.groupings[0]).toEqual({ id: 'grounded', label: 'Papers and panels', tier: 1, families: ['grounded'] });
    expect(ok(await r.callTool('get_surface', {})).surface).toEqual({ id: 'cold-pressed', name: 'Cold pressed watercolour', family: 'grounded', tier: 1 });
    const set = ok(await r.callTool('set_surface', { id: list.surfaces.find((s: { id: string }) => s.id === 'gesso').id }));
    expect(set.surface).toEqual({ id: 'gesso', name: 'Gesso panel', family: 'grounded', tier: 1 });
    expect(set.paper).toEqual(c.getSurface().paper);
    expect(ok(await r.callTool('get_surface', {}))).toEqual(set);
  });

  it('fails usefully on bad input', async () => {
    const { r } = setup();
    const unknown = await r.callTool('set_surface', { id: 'nope' });
    expect(unknown.isError).toBe(true);
    expect(errorText(unknown)).toMatch(/Unknown surface "nope"/);
    expect((await r.callTool('set_surface', {})).isError).toBe(true);
    expect((await r.callTool('set_surface', { id: 'gesso', paper: 'smooth' })).isError).toBe(true);
    expect((await r.callTool('set_surface', { id: 'gesso', name: '' })).isError).toBe(true);
    expect((await r.callTool('set_surface', { id: 'gesso', paper: { preset: 'smooth' } })).isError).toBe(true);
    expect((await r.callTool('set_surface', { id: 'gesso', magnets: [{ x: 1 }] })).isError).toBe(true);
  });

  it('applies overrides through the tool and returns the applied settings', async () => {
    const { r } = setup();
    const set = ok(await r.callTool('set_surface', { id: 'kaleidoscope-card', symmetry: { segments: 12 }, uvLight: { on: true } }));
    expect(set.surface.settings.symmetry).toMatchObject({ mode: 'kaleidoscope', segments: 12 });
    expect(set.surface.settings.uvLight).toEqual({ on: true, strength: 1, ambient: 0.15 });
  });
});

describe('surface magnetism (#963)', () => {
  const wetEditor = () => new PaintEditorController({ width: 64, height: 64, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });

  it('pulls towards magnets of either pole, pushes away below 0, and stops at twice the radius', () => {
    const toward = magnetField([{ x: 50, y: 50, strength: 1, radius: 20 }], 1)!;
    expect(toward(30, 50)[0]).toBeGreaterThan(0);
    expect(toward(30, 50)[1]).toBeCloseTo(0, 12);
    expect(magnetField([{ x: 50, y: 50, strength: -1, radius: 20 }], 1)!(30, 50)).toEqual(toward(30, 50));
    expect(magnetField([{ x: 50, y: 50, strength: 1, radius: 20 }], -1)!(30, 50)[0]).toBeLessThan(0);
    expect(toward(5, 50)).toEqual([0, 0]);
    expect(toward(50, 50)).toEqual([0, 0]);
    expect(magnetField([{ x: 50, y: 50, strength: 1, radius: 20 }], 0)).toBeNull();
    expect(magnetField([], 1)).toBeNull();
  });

  it('runs every wet layer on the magnets, follows add_magnet and undoes with the surface', async () => {
    const c = wetEditor();
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
    const set = ok(await reg.callTool('set_surface', { id: 'lodestone-board' }));
    expect(set.surface.settings.magnetism).toEqual({ strength: 0.8 });
    expect(c.document.magnets).toHaveLength(2);
    ok(await reg.callTool('paint_stroke', { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 32, pressure: 1 }, { x: 44, y: 32, pressure: 1 }] }));
    const id = c.document.activeLayerId;
    expect(c.wet.world!.hasFlow(id)).toBe(true);
    expect(c.wetState().surfaceMagnetism).toBe(0.8);
    ok(await reg.callTool('add_magnet', { x: 10, y: 10 }));
    expect(c.wet.surfaceMagnets!.magnets).toHaveLength(3);
    c.setSurfaceValue('magnetism.strength', -0.5);
    expect(c.wetState().surfaceMagnetism).toBe(-0.5);
    ok(await reg.callTool('set_surface', { id: 'cold-pressed' }));
    expect(c.wet.world!.hasFlow(id)).toBe(false);
    expect(c.wetState().surfaceMagnetism).toBeUndefined();
    c.undo();
    expect(c.wetState().surfaceMagnetism).toBe(-0.5);
    const bad = await reg.callTool('set_surface', { id: 'smooth', magnetism: { strength: 2 } });
    expect(bad.isError).toBe(true);
    expect(() => c.setSurface({ id: 'smooth', magnetism: { strength: Number.NaN } })).toThrow('magnetism: strength NaN is out of range; use -1..1.');
    c.dispose();
  });

  it('gathers wet paint round a magnet and spreads it away below 0', async () => {
    const run = async (strength?: number) => {
      const c = wetEditor();
      const reg = new ToolRegistry({ validateArguments: true });
      reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
      const magnets = [{ x: 32, y: 32, strength: 1, radius: 32 }];
      ok(await reg.callTool('set_surface', strength === undefined ? { id: 'smooth', magnets } : { id: 'smooth', magnets, magnetism: { strength } }));
      ok(await reg.callTool('paint_stroke', { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 32, pressure: 1 }, { x: 44, y: 32, pressure: 1 }] }));
      ok(await reg.callTool('advance_wet_paint', { steps: 120 }));
      const cells = c.wetState().layers[0].wetCells;
      c.dispose();
      return cells;
    };
    const plain = await run();
    expect(await run(1)).toBeLessThan(plain);
    expect(await run(-1)).toBeGreaterThan(plain);
  }, 30_000);
});

describe('surface clock (#965)', () => {
  const wetEditor = () => new PaintEditorController({ width: 64, height: 64, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });
  const stroke = { brushId: 'watercolor-round', color: '#2060c0', seed: 5, points: [{ x: 20, y: 32, pressure: 1 }, { x: 44, y: 32, pressure: 1 }] };

  it('runs wet time faster or slower for seconds, never for steps, and undoes with the surface', async () => {
    const c = wetEditor();
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
    const set = ok(await reg.callTool('set_surface', { id: 'honey-board' }));
    expect(set.surface.settings.clock).toEqual({ rate: 0.25, drink: 0 });
    ok(await reg.callTool('paint_stroke', stroke));
    expect(ok(await reg.callTool('advance_wet_paint', { seconds: 1 })).steps).toBe(Math.round(c.wet.speed * 0.25));
    expect(ok(await reg.callTool('advance_wet_paint', { steps: 7 })).steps).toBe(7);
    expect(c.wetState().surfaceClock).toEqual({ rate: 0.25, drink: 0 });
    ok(await reg.callTool('set_surface', { id: 'quickening-ground' }));
    expect(c.wet.stepRate()).toBe(c.wet.speed * 3);
    ok(await reg.callTool('set_surface', { id: 'smooth' }));
    expect(c.wetState().surfaceClock).toBeUndefined();
    expect(c.wet.stepRate()).toBe(c.wet.speed);
    c.undo();
    expect(c.wetState().surfaceClock).toEqual({ rate: 3, drink: 0 });
    c.setSurfaceValue('clock.rate', 2);
    expect(c.wet.stepRate()).toBe(c.wet.speed * 2);
    expect((await reg.callTool('set_surface', { id: 'smooth', clock: { rate: 5 } })).isError).toBe(true);
    expect(() => c.setSurface({ id: 'smooth', clock: { drink: Number.NaN } })).toThrow('clock: drink NaN is out of range; use 0..1.');
    c.dispose();
  });

  it('drinks the water: wet paint dries sooner on a thirsty ground, and a layer keeps its own evaporation', async () => {
    const run = async (surface: string) => {
      const c = wetEditor();
      const reg = new ToolRegistry({ validateArguments: true });
      reg.register(createPaintEditorToolProvider(c, { namespace: '' }));
      ok(await reg.callTool('set_surface', { id: surface }));
      ok(await reg.callTool('paint_stroke', stroke));
      ok(await reg.callTool('advance_wet_paint', { steps: 120 }));
      const layer = c.wetState().layers[0];
      c.dispose();
      return layer;
    };
    const plain = await run('cold-pressed');
    const thirsty = await run('thirsty-blotter');
    expect(thirsty.params.evaporation).toBe(plain.params.evaporation);
    expect(thirsty.wetCells).toBeLessThan(plain.wetCells);
  }, 30_000);
});
