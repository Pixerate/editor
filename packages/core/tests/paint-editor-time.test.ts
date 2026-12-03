import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { normalizeTime, timeComposite, timeDepth } from '../src/paint-editor/time';
import { BRUSH_PRESETS, normalizeBrushSpec, resolveBrush } from '../src/brushes';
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
const px = (c: PaintEditorController, x: number, y: number) => readPixel(surface(c), x, y);

/** A red bar across the canvas, then a blue one over it: the pixel at (48, 32) after each. */
async function twoBars(c: PaintEditorController, r: ToolRegistry) {
  ok(await r.callTool('paint_stroke', { brushId: 'marker', color: '#ff0000', seed: 1, brush: { tip: { size: 20 } }, points: [pt(4, 32), pt(92, 32)] }));
  const red = px(c, 48, 32);
  ok(await r.callTool('paint_stroke', { brushId: 'marker', color: '#0000ff', seed: 2, brush: { tip: { size: 20 } }, points: [pt(4, 32), pt(92, 32)] }));
  const both = px(c, 48, 32);
  expect(both).not.toEqual(red);
  return { red, both };
}

describe('time settings', () => {
  it('normalizes into range and rounds the depth', () => {
    expect(normalizeTime({ depth: 80, pressure: 'yes' })).toEqual({ depth: 50, pressure: true });
    expect(normalizeTime({ depth: 2.6, pressure: false })).toEqual({ depth: 3, pressure: false });
    expect(normalizeTime({})).toEqual({ depth: 5, pressure: true });
  });

  it('scales the depth by the mean pressure, at least one step', () => {
    expect(timeDepth({ depth: 10, pressure: true }, [pt(0, 0, 0.2), pt(0, 0, 0.6)])).toBe(4);
    expect(timeDepth({ depth: 10, pressure: true }, [pt(0, 0, 0)])).toBe(1);
    expect(timeDepth({ depth: 10, pressure: true }, [{ pressure: undefined }])).toBe(10);
    expect(timeDepth({ depth: 10, pressure: false }, [pt(0, 0, 0.2)])).toBe(10);
  });

  it('is a facet of the eraser only', () => {
    const t = normalizeBrushSpec({ id: 't', name: 'T', kind: 'tool', tool: 'eraser', tip: { shape: 'round' }, time: { depth: 3 } });
    expect(resolveBrush(t).time).toEqual({ depth: 3, pressure: true });
    expect(normalizeBrushSpec({ id: 'b', name: 'B', kind: 'tool', tool: 'blender', tip: { shape: 'round' }, time: {} }).time).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'm', name: 'M', kind: 'mark', medium: 'ink', tip: { shape: 'round' }, time: {} } as never).time).toBeUndefined();
    for (const id of ['time-eraser', 'rewind']) expect(resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!).time, id).toBeTruthy();
  });

  it('blends the earlier pixels in by the eraser coverage, in premultiplied colour', () => {
    let cur = emptySurface(4);
    cur = fillRect(cur, { x: 0, y: 0, width: 3, height: 1 }, [0, 0, 255, 255]);
    let old = emptySurface(4);
    old = fillRect(old, { x: 0, y: 0, width: 3, height: 1 }, [255, 0, 0, 255]);
    let mask = emptySurface(4);
    mask = fillRect(mask, { x: 0, y: 0, width: 1, height: 1 }, [255, 255, 255, 0]);
    mask = fillRect(mask, { x: 1, y: 0, width: 1, height: 1 }, [255, 255, 255, 128]);
    mask = fillRect(mask, { x: 2, y: 0, width: 1, height: 1 }, [255, 255, 255, 255]);
    const out = timeComposite(cur, { x: 0, y: 0 }, mask, old, { x: 0, y: 0 }, { x: 0, y: 0, width: 3, height: 1 });
    expect(readPixel(out, 0, 0)).toEqual([255, 0, 0, 255]);
    expect(readPixel(out, 1, 0)).toEqual([127, 0, 128, 255]);
    expect(readPixel(out, 2, 0)).toEqual([0, 0, 255, 255]);
    // A layer that did not exist then was empty.
    expect(readPixel(timeComposite(cur, { x: 0, y: 0 }, mask, null, { x: 0, y: 0 }, { x: 0, y: 0, width: 1, height: 1 }), 0, 0)).toEqual([0, 0, 0, 0]);
  });
});

describe('time paint', () => {
  it('brings back the layer as it was one step ago where it passes, and nowhere else, as one undo step', async () => {
    const { c, r } = setup();
    const { red, both } = await twoBars(c, r);
    const res = ok(await r.callTool('paint_stroke', { brushId: 'rewind', seed: 3, brush: { tip: { size: 12 } }, points: [pt(48, 20), pt(48, 44)] }));
    expect(res.time).toEqual({ depth: 1, reached: 1, before: 'Chisel marker stroke' });
    expect(res.strokeId).toMatch(/^s\d+$/);
    expect(px(c, 48, 32)).toEqual(red);
    expect(px(c, 20, 32)).toEqual(both);
    c.undo();
    expect(px(c, 48, 32)).toEqual(both);
    c.dispose();
  });

  it('works the same when painted live with the pointer', async () => {
    const { c, r } = setup();
    const { red } = await twoBars(c, r);
    const session = c.beginStroke({ brushId: 'rewind', seed: 3, brush: { tip: { size: 12 } } });
    session.push([pt(48, 20), pt(48, 44)]);
    expect(session.end().time).toEqual({ depth: 1, reached: 1, before: 'Chisel marker stroke' });
    expect(px(c, 48, 32)).toEqual(red);
    c.dispose();
  });

  it('goes back further with depth, to before the layer had paint, and reports a shorter history', async () => {
    const { c, r } = setup();
    await twoBars(c, r);
    const res = ok(await r.callTool('paint_stroke', { brushId: 'time-eraser', seed: 3, brush: { tip: { size: 12, hardness: 1 }, time: { depth: 9, pressure: false } }, points: [pt(48, 20), pt(48, 44)] }));
    expect(res.time).toEqual({ depth: 9, reached: 2, before: 'Chisel marker stroke' });
    expect(px(c, 48, 32)[3]).toBe(0);
    c.dispose();
  });

  it('counts an earlier time stroke as a step it can go back through', async () => {
    const { c, r } = setup();
    const { red, both } = await twoBars(c, r);
    const rewind = { brushId: 'rewind', seed: 3, brush: { tip: { size: 12 } }, points: [pt(48, 20), pt(48, 44)] };
    ok(await r.callTool('paint_stroke', rewind));
    expect(px(c, 48, 32)).toEqual(red);
    // One step back from here is before the first rewind: both bars again.
    ok(await r.callTool('paint_stroke', { ...rewind, seed: 4 }));
    expect(px(c, 48, 32)).toEqual(both);
    c.dispose();
  });

  it('changes nothing on a painting with no history, and says so', async () => {
    const { c, r } = setup();
    const { both } = await twoBars(c, r);
    const d = new PaintEditorController({ width: 96, height: 64, paper: 'smooth' });
    d.loadJSON(JSON.parse(JSON.stringify(c.toJSON())));
    const q = new ToolRegistry({ validateArguments: true });
    q.register(createPaintEditorToolProvider(d, { namespace: '' }));
    const res = ok(await q.callTool('paint_stroke', { brushId: 'rewind', seed: 3, points: [pt(48, 20), pt(48, 44)] }));
    expect(res.time).toEqual({ depth: 1, reached: 0, before: null });
    expect(readPixel((d.document.layers[0] as { surface: TiledSurface }).surface, 48, 32)).toEqual(both);
    c.dispose();
    d.dispose();
  });

  it('refuses wet paint, telling the agent to dry it first', async () => {
    const { c, r } = setup();
    ok(await r.callTool('paint_stroke', { brushId: 'watercolor-round', color: '#2563eb', seed: 1, points: [pt(10, 32), pt(80, 32)] }));
    expect(errorText(await r.callTool('paint_stroke', { brushId: 'rewind', seed: 3, points: [pt(48, 20), pt(48, 44)] }))).toMatch(/wet paint; time paint can't reach under it. Dry it first \(dry_paint\)/);
    c.dispose();
  });
});
