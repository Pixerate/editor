import { describe, expect, it } from 'vitest';
import { MAX_BATCH_STROKES, PaintEditorController, createPaintEditorToolProvider, type PenPoint } from '../src/paint-editor';
import { encodePng, bytesToBase64 } from '../src/raster/png';
import { ToolRegistry } from '../src/tools';

const tools = (c: PaintEditorController) => {
  const registry = new ToolRegistry();
  registry.register(createPaintEditorToolProvider(c));
  return async (name: string, args: Record<string, unknown>) => {
    const r = await registry.callTool(name, args);
    return { isError: !!r.isError, text: r.content?.map((x: any) => x.text).join('') ?? '', result: r.structuredContent as any };
  };
};

const line = (x0: number, y0: number, x1: number, y1: number, n = 12): PenPoint[] =>
  Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y: y0 + ((y1 - y0) * i) / (n - 1), pressure: 0.8 }));

/** A 2 × 2 PNG: red, green / blue, white. */
const quadPng = () => bytesToBase64(encodePng(2, 2, new Uint8ClampedArray([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255])));

describe('paint_strokes', () => {
  it('paints every stroke with one brush and its own colour, as one undo step', async () => {
    const c = new PaintEditorController({ width: 120, height: 80 });
    const call = tools(c);
    const r = await call('paint_strokes', {
      brushId: 'ink-pen',
      brush: { tip: { size: 4 } },
      strokes: [
        { points: line(10, 20, 110, 20), color: '#1d4ed8', seed: 3 },
        { points: line(10, 60, 110, 60), color: '#b91c1c' },
      ],
    });
    expect(r.isError, r.text).toBe(false);
    expect(r.result).toMatchObject({ count: 2, layerId: c.getState().document.activeLayerId, strokeIds: ['s1', 's2'], dabs: expect.any(Number) });
    expect(r.result.bounds.width).toBeGreaterThan(90);
    const strokes = c.getStrokes();
    expect(strokes.map((s) => s.brush.id)).toEqual(['ink-pen', 'ink-pen']);
    expect(strokes.map((s) => s.color)).toEqual(['#1d4ed8', '#b91c1c']);
    expect(strokes[0].seed).toBe(3);
    expect(strokes[1].brush.tip.size).toBe(4);
    expect(c.pickColor(60, 20, { paper: false } as never)?.color).toBe('#1d4ed8');
    expect(c.pickColor(60, 60, { paper: false } as never)?.color).toBe('#b91c1c');
    expect(c.getState().undoLabel).toBe('Ink pen strokes');
    c.undo();
    expect(c.getStrokes()).toHaveLength(0);
  });

  it('takes each stroke’s colour from a tracing image that samples colours', async () => {
    const c = new PaintEditorController({ width: 20, height: 20, paper: 'smooth' });
    c.setTracingImage({ png: quadPng(), opacity: 1, sampleColors: true });
    const r = await tools(c)('paint_strokes', {
      brushId: 'ink-pen',
      strokes: [{ points: [{ x: 3, y: 3 }, { x: 6, y: 4 }] }, { points: [{ x: 15, y: 3 }] }, { points: [{ x: 3, y: 15 }] }],
    });
    expect(r.isError, r.text).toBe(false);
    expect(c.getStrokes().map((s) => s.color)).toEqual(['#ff0000', '#00ff00', '#0000ff']);
  });

  it('paints on the given layer and leaves the active layer alone', async () => {
    const c = new PaintEditorController({ width: 60, height: 40 });
    const call = tools(c);
    const first = c.getState().document.activeLayerId!;
    const other = (await call('add_layer', { name: 'Body' })).result.id as string;
    await call('set_active_layer', { layerId: first });
    const r = await call('paint_strokes', { layerId: other, brushId: 'marker', strokes: [{ points: line(5, 20, 55, 20), color: '#065f46' }] });
    expect(r.isError, r.text).toBe(false);
    expect(r.result.layerId).toBe(other);
    expect(c.getStrokes()[0].layerId).toBe(other);
    expect(c.getState().document.activeLayerId).toBe(first);
  });

  it('checks every stroke before painting, and keeps none when one is wrong', async () => {
    const c = new PaintEditorController({ width: 60, height: 40 });
    const call = tools(c);
    const bad = await call('paint_strokes', { strokes: [{ points: line(5, 5, 50, 5) }, { points: [{ x: 1, y: 1, pressure: 2 }] }] });
    expect(bad.isError).toBe(true);
    expect(bad.text).toMatch(/strokes\[1\]\.points\[0\]\.pressure|pressure/);
    expect(c.getStrokes()).toHaveLength(0);
    const missing = await call('paint_strokes', { layerId: 'nope', strokes: [{ points: line(5, 5, 50, 5) }, { points: line(5, 25, 50, 25) }] });
    expect(missing.isError).toBe(true);
    expect(missing.text).toMatch(/Unknown layer "nope"/);
    expect(c.getStrokes()).toHaveLength(0);
    expect(c.getState().undoLabel ?? null).toBeNull();
    const empty = await call('paint_strokes', { strokes: [] });
    expect(empty.isError).toBe(true);
  });

  it('refuses more strokes than one call takes, saying to split them', () => {
    const c = new PaintEditorController({ width: 20, height: 20 });
    const strokes = Array.from({ length: MAX_BATCH_STROKES + 1 }, () => ({ points: [{ x: 1, y: 1 }] }));
    expect(() => c.paintStrokes({ strokes })).toThrow(/send at most 2000 in one call and the rest in another/);
    expect(c.paintStrokes({ strokes: [{ points: [{ x: 2, y: 2 }] }, { points: [{ x: 4, y: 4 }] }] }).count).toBe(2);
  });
});
