import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import {
  MARBLING_DRAG_STEP,
  marblingBathFromJSON,
  marblingCombLines,
  marblingDragSteps,
  marblingDrop,
  marblingPatternOps,
  marblingRandom,
  advanceMarbling,
  fillMarbling,
  EMPTY_MARBLING_STATE,
  MARBLING_MAX_EDGE,
  renderMarblingBath,
  type MarblingBath,
} from '../src/paint-editor/marbling';
import { brushSpecialtyGuides, runBrushSpecialtyAction } from '../src/paint-editor/specialty-guides';
import { BRUSH_PRESETS, resolveBrush } from '../src/brushes';
import { normalizeBrushSpec } from '../src/brushes/normalize';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel } from '../src/raster/surface';

const W = 120;
const H = 80;
const editor = () => new PaintEditorController({ width: W, height: H, paper: 'smooth', wet: { kernel: 'wasm', threads: 0, gpu: 'off' } });
const px = (c: PaintEditorController, x: number, y: number) => readPixel((c.getActiveLayer() as { surface: Parameters<typeof readPixel>[0] }).surface, x, y).slice(0, 3);
const sample = (bath: MarblingBath, x: number, y: number) => readPixel(renderMarblingBath(bath, 100, 100), Math.floor(x), Math.floor(y)).slice(0, 3);

describe('marbling maths', () => {
  it('a drop pushes the earlier rings outward, keeping their area', () => {
    const bath: MarblingBath = { ground: '#ffffff', ops: [marblingDrop(50, 50, 10, '#ff0000'), marblingDrop(50, 50, 10, '#0000ff')] };
    expect(sample(bath, 50, 55)).toEqual([0, 0, 255]);
    // The red disc of area π·10² is now a ring from 10 to √200.
    expect(sample(bath, 50, 50 + 12.5)).toEqual([255, 0, 0]);
    expect(sample(bath, 50, 50 + 15)).toEqual([255, 255, 255]);
  });

  it('a comb line drags ink along it, less with distance', () => {
    const [line] = marblingCombLines({ x: 0, y: 50 }, { x: 100, y: 50 }, 1, 0, 0.2, 5);
    expect(line).toMatchObject({ kind: 'line', dx: 1, dy: 0, z: 20, c: 5 });
    const bath: MarblingBath = { ground: '#ffffff', ops: [marblingDrop(30, 50, 4, '#ff0000'), line!] };
    // On the line the drop moved the full 20 px; 5 px off it, half as far.
    const centre = sample(bath, 50, 50);
    expect(centre[0]).toBe(255);
    expect(Math.max(centre[1]!, centre[2]!)).toBeLessThan(40);
    expect(sample(bath, 30, 50)).toEqual([255, 255, 255]);
    // 2 px off the line the drop moved 20·5/7 px: (30, 52) is now at (44.29, 52).
    const moved = sample(bath, 30 + 100 / 7, 52);
    expect(moved[0]).toBe(255);
    expect(Math.max(moved[1]!, moved[2]!)).toBeLessThan(40);
    expect(sample(bath, 30 + 100 / 7, 57)).toEqual([255, 255, 255]);
  });

  it('drag steps are short and follow the path', () => {
    const steps = marblingDragSteps([{ x: 0, y: 0 }, { x: 100, y: 0 }], 3, 10, 10, 1);
    expect(steps.every((s) => Math.abs(s.z) <= MARBLING_DRAG_STEP * s.c + 1e-9)).toBe(true);
    expect(new Set(steps.map((s) => s.y))).toEqual(new Set([-10, 0, 10]));
    expect(steps.reduce((t, s) => t + (s.y === 0 ? s.z : 0), 0)).toBeCloseTo(100, 3);
  });

  it('patterns and the generator are deterministic', () => {
    const r = marblingRandom(1);
    expect([r(), r()]).toEqual([0.6270739405881613, 0.002735721180215478]);
    const a = marblingPatternOps('nonpareil', 200, 120, ['#112233', '#445566'], 7);
    expect(marblingPatternOps('nonpareil', 200, 120, ['#112233', '#445566'], 7)).toEqual(a);
    expect(marblingPatternOps('feathered', 200, 120, ['#112233'], 7).length).toBeGreaterThan(20);
  });

  it('reads a saved bath and refuses broken ones', () => {
    const bath = { ground: '#F4EFE4', ops: [{ kind: 'drop', x: 1, y: 2, r: 3, color: '#AA0000' }] };
    expect(marblingBathFromJSON(bath)).toEqual({ ground: '#f4efe4', ops: [{ kind: 'drop', x: 1, y: 2, r: 3, color: '#aa0000' }] });
    expect(() => marblingBathFromJSON({ ground: '#fff', ops: [] })).toThrow(/ground/);
    expect(() => marblingBathFromJSON({ ground: '#ffffff', ops: [{ kind: 'line', x: 0, y: 0, dx: 2, dy: 0, z: 1, c: 1 }] })).toThrow(/unit/);
    expect(() => marblingBathFromJSON({ ground: '#ffffff', ops: [{ kind: 'drag', x: 0, y: 0, dx: 1, dy: 0, z: 5, c: 1 }] })).toThrow(/reach/);
    const surface = renderMarblingBath(marblingBathFromJSON(bath), 4, 4);
    expect(readPixel(surface, 1, 2)).toEqual([0xaa, 0, 0, 255]);
  });

  it('moves outlines forward, adds points where the ink stretches, and fills them antialiased', () => {
    const drop = marblingDrop(50, 50, 10, '#000000');
    const s0 = advanceMarbling(EMPTY_MARBLING_STATE, [drop]);
    expect(s0.points).toBe(Math.ceil((2 * Math.PI * 10) / MARBLING_MAX_EDGE));
    const combed = advanceMarbling(s0, marblingCombLines({ x: 0, y: 50 }, { x: 100, y: 50 }, 1, 0, 0.6, 2));
    expect(combed.points).toBeGreaterThan(s0.points);
    expect(s0.outlines[0]!.x.length).toBe(s0.points);
    const px = fillMarbling(s0, '#ffffff', 100, 100);
    const at = (x: number, y: number) => px[(y * 100 + x) * 4]!;
    expect(at(50, 50)).toBe(0);
    expect(at(50, 70)).toBe(255);
    // The edge pixel is partly covered.
    const edge = [at(59, 50), at(60, 50)];
    expect(edge.some((v) => v > 0 && v < 255)).toBe(true);
  });
});

describe('marbling in the editor', () => {
  it('starts a bath, drops, combs, undoes each as one step, and prints', () => {
    const c = editor();
    expect(c.startMarbling({ ground: '#F0E8D8' })).toMatchObject({ ground: '#f0e8d8', operations: 0, inSync: true });
    expect(px(c, 5, 5)).toEqual([0xf0, 0xe8, 0xd8]);
    const dropped = c.dropMarblingInk({ points: [{ x: 60, y: 40 }, { x: 60, y: 40 }], radius: 12, color: '#1D3557' });
    expect(dropped).toMatchObject({ dropped: 2, drops: 2, inks: [{ color: '#1d3557', drops: 2 }] });
    expect(px(c, 60, 40)).toEqual([0x1d, 0x35, 0x57]);
    const combed = c.combMarbling({ from: { x: 0, y: 40 }, to: { x: 120, y: 40 }, tines: 3, spacing: 10 });
    expect(combed).toMatchObject({ teeth: 3, combLines: 3, operations: 5 });
    c.undo();
    expect(c.getMarbling()[0]!.operations).toBe(2);
    expect(c.printMarbling()).toEqual({ layerId: c.document.activeLayerId, operations: 2 });
    expect(c.getMarbling()).toEqual([]);
    expect(px(c, 60, 40)).toEqual([0x1d, 0x35, 0x57]);
    c.undo();
    expect(c.getMarbling()).toHaveLength(1);
  });

  it('refuses ordinary brushes on a bath, marbling brushes off one, and edits that break the bath', () => {
    const c = editor();
    expect(() => c.paintStroke({ points: [{ x: 10, y: 10 }, { x: 40, y: 10 }], brushId: 'ink-drop' })).toThrow(/start one on this layer \(start_marbling\)/);
    c.startMarbling();
    expect(() => c.paintStroke({ points: [{ x: 10, y: 10 }, { x: 40, y: 10 }], brushId: 'ink-pen' })).toThrow(/marbling bath; marble it/);
    expect(() => c.startMarbling()).toThrow(/already has a marbling bath/);
    expect(() => c.dropMarblingInk({ points: [], radius: 5, color: '#000000' })).toThrow(/at least one point/);
    expect(() => c.combMarbling({ from: { x: 1, y: 1 }, to: { x: 1, y: 1 } })).toThrow(/less than 1 pixel/);
    c.clearLayer();
    expect(c.getMarbling()).toEqual([]);
  });

  it('a marbling brush drops ink along its stroke and drags it with a comb, through paintStroke and a live stroke', () => {
    const c = editor();
    c.startMarbling();
    const r = c.paintStroke({ points: [{ x: 20, y: 40 }, { x: 60, y: 40 }, { x: 100, y: 40 }], brushId: 'ink-drop', color: '#c8553d' });
    expect(r.marbling!.operations).toBe(2);
    expect(px(c, 20, 40)).toEqual([0xc8, 0x55, 0x3d]);
    expect(px(c, 100, 40)).toEqual([0xc8, 0x55, 0x3d]);
    const s = c.beginStroke({ brushId: 'marbling-comb', start: { x: 10, y: 20 } });
    s.push([{ x: 10, y: 20 }, { x: 110, y: 60 }]);
    s.end();
    const bath = c.getMarbling()[0]!;
    expect(bath.dragSteps).toBeGreaterThan(7);
    expect(bath.drops).toBe(2);
    expect(c.document.portals ?? []).toEqual([]);
  });

  it('saves and loads the bath, and a duplicated layer keeps its own', () => {
    const c = editor();
    c.startMarbling();
    c.applyMarblingPattern({ pattern: 'stone', seed: 3 });
    const restored = editor();
    expect(restored.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    expect(restored.getMarbling()).toEqual(c.getMarbling());
    restored.dropMarblingInk({ points: [{ x: 5, y: 5 }], radius: 3, color: '#000000' });
    const dup = c.duplicateLayer(c.document.activeLayerId!);
    expect(c.getMarbling(dup.id)[0]!.operations).toBe(c.getMarbling()[0]!.operations);
  });
});

describe('marbling through the tools', () => {
  const call = async (reg: ToolRegistry, name: string, args: Record<string, unknown>) => {
    const r = await reg.callTool(name, args);
    return { error: r.isError ? (r.content[0] as { text: string }).text : null, data: r.structuredContent as Record<string, any> };
  };

  it('closes the loop from start to print and fails usefully', async () => {
    const c = editor();
    const reg = new ToolRegistry();
    reg.register(createPaintEditorToolProvider(c));
    expect((await call(reg, 'drop_marbling_ink', { points: [{ x: 1, y: 1 }], radius: 5, color: '#000000' })).error).toMatch(/start_marbling/);
    expect((await call(reg, 'start_marbling', {})).data).toMatchObject({ ground: '#f4efe4', operations: 0 });
    expect((await call(reg, 'apply_marbling_pattern', { pattern: 'feathered', inks: ['#123456', '#abcdef'] })).data.added).toBeGreaterThan(10);
    expect((await call(reg, 'drag_marbling', { points: [{ x: 10, y: 10 }, { x: 60, y: 50 }], tines: 2 })).data.steps).toBeGreaterThan(2);
    expect((await call(reg, 'comb_marbling', { from: { x: 0, y: 0 }, to: { x: 0, y: 80 }, tines: 5 })).data.teeth).toBe(5);
    const read = await call(reg, 'get_marbling', {});
    expect(read.data.baths[0].inSync).toBe(true);
    expect((await call(reg, 'apply_marbling_pattern', { pattern: 'paisley' })).error).toMatch(/pattern/);
    expect((await call(reg, 'drag_marbling', { points: [{ x: 1, y: 1 }] })).error).toMatch(/points/);
    expect((await call(reg, 'print_marbling', {})).data.operations).toBe(read.data.baths[0].operations);
    expect((await call(reg, 'print_marbling', {})).error).toMatch(/no marbling bath/);
  });

  it('the guide starts a bath, then offers a comb, a pattern and print', () => {
    const c = editor();
    c.setBrush({ id: 'ink-drop' });
    let [g] = brushSpecialtyGuides(c.getState());
    expect(g).toMatchObject({ kind: 'marbling', ready: false });
    runBrushSpecialtyAction(c, g!.actions[0]!);
    [g] = brushSpecialtyGuides(c.getState());
    expect(g!.ready).toBe(true);
    expect(g!.actions.map((a) => a.id)).toEqual(['pick-comb', 'stone-pattern', 'print-bath']);
    runBrushSpecialtyAction(c, g!.actions[0]!);
    [g] = brushSpecialtyGuides(c.getState());
    expect(g).toMatchObject({ ready: false, status: expect.stringMatching(/empty/) });
  });

  it('presets resolve, tools drop the facet and non-dab engines refuse it', () => {
    for (const id of ['ink-drop', 'marbling-stylus', 'marbling-comb', 'wide-comb']) {
      const r = resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!);
      expect(r.marbling).toBeDefined();
      expect(r.family).toBe('ink');
    }
    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'tool', tool: 'eraser', marbling: {} }, problems).marbling).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, behaviour: { surface: 'wet' }, marbling: {} }, problems).marbling).toBeUndefined();
    expect(problems.join(' ')).toMatch(/marble/);
  });
});
