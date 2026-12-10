import { describe, expect, it } from 'vitest';
import { EraserPreviewMask, PaintEditorController, normalizePaintBrush, type PenPoint } from '../src/paint-editor';
import { BUILTIN_BRUSHES } from '../src/paint-editor/brushes';
import { readRegion, surfaceFromPixels, TILE } from '../src/raster/surface';

/**
 * `beginErase`: an eraser drag previewed live on every layer it reaches (wet paint still flowing,
 * dual-colour paint in a scheme's replay, stroke and sticker layers), committed on release as one
 * undo step.
 */

const W = 200;
const H = 140;
const editor = (options: { scheme?: 'light' | 'dark'; wet?: boolean } = {}) =>
  new PaintEditorController({ width: W, height: H, paper: 'smooth', colorScheme: options.scheme ?? 'light', ...(options.wet ? { wet: { kernel: 'wasm', threads: 0 } } : {}) });
const across = (y: number, x0 = 20, x1 = 180, n = 20): PenPoint[] => Array.from({ length: n }, (_, i) => ({ x: x0 + ((x1 - x0) * i) / (n - 1), y, pressure: 0.8 }));
const down = (x: number, y0 = 10, y1 = 130, n = 20): PenPoint[] => Array.from({ length: n }, (_, i) => ({ x, y: y0 + ((y1 - y0) * i) / (n - 1), pressure: 1 }));

/** What the viewport shows (no paper), as canvas-sized RGBA. */
function view(c: PaintEditorController): Uint8ClampedArray {
  const out = new Uint8ClampedArray(W * H * 4);
  c.compositeTiles({ x: 0, y: 0, width: W, height: H }, (tx, ty, data) => {
    for (let y = 0; y < TILE; y++) {
      const dy = ty * TILE + y;
      if (dy >= H) break;
      for (let x = 0; x < TILE; x++) {
        const dx = tx * TILE + x;
        if (dx >= W) break;
        const s = (y * TILE + x) * 4;
        out.set(data.subarray(s, s + 4), (dy * W + dx) * 4);
      }
    }
  }, { paper: false, dirty: 'all' });
  return out;
}
const alphaAt = (px: Uint8ClampedArray, x: number, y: number) => px[(Math.round(y) * W + Math.round(x)) * 4 + 3];
const layerAlpha = (c: PaintEditorController, layerId: string, x: number, y: number) => {
  const l = c.getLayer(layerId) as { surface: Parameters<typeof readRegion>[0] };
  return readRegion(l.surface, { x, y, width: 1, height: 1 })[3];
};

describe('beginErase previews an eraser drag on every layer and commits it as one undo step', () => {
  it('erases two layers in the view during the drag without touching the document, then records one "Erase" step', async () => {
    const c = editor();
    const a = c.addLayer({ name: 'A' });
    c.paintStroke({ layerId: a.id, points: across(50), brushId: 'ink-pen', brush: { tip: { size: 16 } }, color: '#dc2626', seed: 1 });
    const b = c.addLayer({ name: 'B', type: 'strokes' });
    c.paintStroke({ layerId: b.id, points: across(90), brushId: 'ink-pen', brush: { tip: { size: 16 } }, color: '#2563eb', seed: 2 });
    c.setActiveLayer(a.id);
    const doc = c.document;
    const undo = c.historyLabels().undo.length;
    const before = view(c);
    expect(alphaAt(before, 100, 50)).toBeGreaterThan(200);
    expect(alphaAt(before, 100, 90)).toBeGreaterThan(200);

    const erase = c.beginErase({ brushId: 'eraser-hard', brush: { tip: { size: 30 } }, seed: 5 });
    expect(erase.layerIds).toEqual(expect.arrayContaining([a.id, b.id]));
    expect(c.activeErase).toBe(erase);
    c.takeDirty();
    erase.push(down(100).slice(0, 10));
    // The dabs' rectangles are dirty, so a host's usual takeDirty → compositeTiles loop redraws them.
    const dirty = c.takeDirty();
    expect(dirty === 'all' || dirty.length > 0).toBe(true);
    let shown = view(c);
    expect(alphaAt(shown, 100, 50)).toBe(0);
    expect(alphaAt(shown, 100, 90)).toBeGreaterThan(200); // not reached yet
    erase.push(down(100).slice(10));
    shown = view(c);
    expect(alphaAt(shown, 100, 50)).toBe(0);
    expect(alphaAt(shown, 100, 90)).toBe(0);
    expect(alphaAt(shown, 40, 50)).toBe(alphaAt(before, 40, 50));
    // View only: nothing in the document or history changed, and other edits wait.
    expect(c.document).toBe(doc);
    expect(c.historyLabels().undo.length).toBe(undo);
    expect(layerAlpha(c, a.id, 100, 50)).toBeGreaterThan(200);
    expect(() => c.paintStroke({ points: across(20) })).toThrow(/An erase is in progress/);
    expect(c.busyReason()).toMatch(/erase is in progress/);

    const result = await erase.end();
    expect(result).toMatchObject({ changed: true, label: 'Erase', skipped: [] });
    expect(result.layerIds.sort()).toEqual([a.id, b.id].sort());
    expect(result.strokeIds).toHaveLength(2);
    expect(c.activeErase).toBeNull();
    expect(c.historyLabels().undo.length).toBe(undo + 1);
    expect(c.historyLabels().undo.at(-1)).toBe('Erase');
    expect(c.document.activeLayerId).toBe(a.id);
    // The committed strokes erase exactly what the preview showed.
    const after = view(c);
    expect(alphaAt(after, 100, 50)).toBe(0);
    expect(alphaAt(after, 100, 90)).toBe(0);
    expect(Buffer.from(after).equals(Buffer.from(shown))).toBe(true);
    expect(c.busyReason()).toBeNull();

    c.undo();
    expect(Buffer.from(view(c)).equals(Buffer.from(before))).toBe(true);
  });

  it('records nothing when cancelled or when the path crosses no paint', async () => {
    const c = editor();
    const a = c.addLayer();
    c.paintStroke({ layerId: a.id, points: across(40), brushId: 'ink-pen', color: '#111111', seed: 1 });
    const before = view(c);
    const undo = c.historyLabels().undo.length;

    const cancelled = c.beginErase({ brush: { tip: { size: 30 } } });
    cancelled.push(down(100));
    expect(alphaAt(view(c), 100, 40)).toBe(0);
    cancelled.cancel();
    expect(cancelled.state).toBe('cancelled');
    expect(c.activeErase).toBeNull();
    expect(Buffer.from(view(c)).equals(Buffer.from(before))).toBe(true);
    await expect(cancelled.end()).resolves.toMatchObject({ changed: false });
    expect(() => cancelled.push(down(50))).toThrow(/cancelled/);

    const miss = c.beginErase({ brush: { tip: { size: 10 } } });
    miss.push(down(100, 90, 130));
    await expect(miss.end()).resolves.toMatchObject({ changed: false, label: null, layerIds: [] });
    expect(c.historyLabels().undo.length).toBe(undo);

    const empty = c.beginErase();
    await expect(empty.end()).resolves.toMatchObject({ changed: false });
    expect(c.historyLabels().undo.length).toBe(undo);
  });

  it('erases only the layers it is given, and refuses brushes and layers it cannot erase with a reason', () => {
    const c = editor();
    const a = c.addLayer({ name: 'A' });
    c.paintStroke({ layerId: a.id, points: across(50), brushId: 'ink-pen', brush: { tip: { size: 16 } }, color: '#dc2626', seed: 1 });
    const b = c.addLayer({ name: 'B' });
    c.paintStroke({ layerId: b.id, points: across(50), brushId: 'ink-pen', brush: { tip: { size: 16 } }, color: '#2563eb', seed: 2 });
    const hidden = c.addLayer({ name: 'Hidden' });
    c.updateLayer(hidden.id, { visible: false });
    const locked = c.addLayer({ name: 'Locked' });
    c.updateLayer(locked.id, { locks: { pixels: true } });
    expect(() => c.beginErase({ brushId: 'ink-pen' })).toThrow(/is not an eraser/);
    expect(() => c.beginErase({ layerIds: ['nope'] })).toThrow(/Unknown layer "nope"/);
    expect(() => c.beginErase({ layerIds: [hidden.id] })).toThrow(/is hidden/);
    expect(() => c.beginErase({ layerIds: [locked.id] })).toThrow(/pixels locked/);
    // By default: the visible layers whose pixels are not locked.
    const all = c.beginErase();
    expect(all.layerIds).toContain(a.id);
    expect(all.layerIds).not.toContain(hidden.id);
    expect(all.layerIds).not.toContain(locked.id);
    expect(() => c.beginErase()).toThrow(/An erase is in progress/);
    all.cancel();

    const only = c.beginErase({ layerIds: [b.id], brush: { tip: { size: 30 } } });
    only.push(down(100));
    // B (blue, on top) is erased, so A (red) shows through where they overlapped.
    const shown = view(c);
    expect(alphaAt(shown, 100, 50)).toBeGreaterThan(200);
    expect(shown[(50 * W + 100) * 4]).toBeGreaterThan(shown[(50 * W + 100) * 4 + 2]);
    only.cancel();
  });

  it('removes the stickers the path touches as part of the same step', async () => {
    const c = editor();
    const paint = c.addLayer();
    c.paintStroke({ layerId: paint.id, points: across(30), brushId: 'ink-pen', seed: 1 });
    const stickers = c.addLayer({ name: 'Stickers' });
    const [hit, kept] = c.addStickers(stickers.id, [
      { stamp: 'star', x: 100, y: 100, size: 30 },
      { stamp: 'heart', x: 30, y: 110, size: 20 },
    ]);
    const undo = c.historyLabels().undo.length;
    const erase = c.beginErase({ brush: { tip: { size: 20 } } });
    erase.push(down(100));
    const result = await erase.end();
    expect(result.removedStickers).toEqual({ [stickers.id]: [hit.id] });
    expect(result.layerIds.sort()).toEqual([paint.id, stickers.id].sort());
    expect(c.listStickers(stickers.id).map((s) => s.id)).toEqual([kept.id]);
    expect(c.historyLabels().undo.length).toBe(undo + 1);
    c.undo();
    expect(c.listStickers(stickers.id)).toHaveLength(2);
  });

  it('previews over wet paint while it keeps flowing, leaves missed wet layers wet, and commits once the wet step settles', async () => {
    const c = editor({ wet: true });
    await c.wetReady();
    const wet = c.addLayer({ name: 'Wet' });
    c.paintStroke({ layerId: wet.id, points: across(70), brushId: 'watercolor-round', brush: { tip: { size: 30 } }, color: '#1d4ed8', seed: 3 });
    await c.advanceWet({ steps: 4 });
    const other = c.addLayer({ name: 'Wet 2' });
    c.paintStroke({ layerId: other.id, points: across(120, 20, 60), brushId: 'watercolor-round', brush: { tip: { size: 16 } }, color: '#b91c1c', seed: 4 });
    await c.wetIdle();
    expect(c.wetLayerInfo(wet.id).wet).toBe(true);
    const undo = c.historyLabels().undo.length;
    expect(alphaAt(view(c), 100, 70)).toBeGreaterThan(0);

    const erase = c.beginErase({ brush: { tip: { size: 24 } } });
    erase.push(down(100, 40, 100));
    expect(alphaAt(view(c), 100, 70)).toBe(0);
    // The paint keeps flowing during the drag: new wet frames come in as new tiles, and the preview
    // masks each one again rather than showing a cached result of an earlier frame.
    const layerBefore = (c.getLayer(wet.id) as { surface: unknown }).surface;
    await c.advanceWet({ steps: 6 });
    expect((c.getLayer(wet.id) as { surface: unknown }).surface).not.toBe(layerBefore);
    const flowing = view(c);
    expect(alphaAt(flowing, 100, 70)).toBe(0);
    expect(alphaAt(flowing, 60, 70)).toBeGreaterThan(0);
    // Away from the eraser the view is the new frame itself.
    const bare = (() => {
      erase.cancel();
      return view(c);
    })();
    expect(alphaAt(flowing, 60, 70)).toBe(alphaAt(bare, 60, 70));

    const again = c.beginErase({ brush: { tip: { size: 24 } } });
    again.push(down(100, 40, 100));
    const result = await again.end();
    expect(result.changed).toBe(true);
    // The eraser crossed only the first wet layer: the other one keeps flowing.
    expect(result.layerIds).toEqual([wet.id]);
    expect(c.wetLayerInfo(other.id).wet).toBe(true);
    expect(c.historyLabels().undo.length).toBe(undo + 1);
    expect(alphaAt(view(c), 100, 70)).toBe(0);
    c.dispose();
  });

  it('keeps erasing dual-colour paint in the view until the scheme replay has caught up', async () => {
    const c = editor({ wet: true });
    await c.wetReady();
    const layer = c.addLayer();
    c.paintStroke({ layerId: layer.id, points: across(70), brushId: 'watercolor-round', brush: { tip: { size: 30 } }, color: { light: '#1d4ed8', dark: '#93c5fd' }, seed: 3 });
    await c.advanceWet({ steps: 6 });
    await c.wetIdle();
    c.setColorScheme('dark');
    await c.colorSchemeViewReady();
    expect(c.colorSchemeView().layers).toMatchObject([{ view: 'replay' }]);
    expect(alphaAt(view(c), 100, 70)).toBeGreaterThan(0);

    const erase = c.beginErase({ brush: { tip: { size: 24 } } });
    erase.push(down(100, 40, 100));
    expect(alphaAt(view(c), 100, 70)).toBe(0);
    const ending = erase.end();
    expect(erase.state).toBe('committing');
    const result = await ending;
    expect(result).toMatchObject({ changed: true, layerIds: [layer.id] });
    expect(erase.state).toBe('done');
    expect(c.colorSchemeView().replay.state).not.toBe('building');
    expect(alphaAt(view(c), 100, 70)).toBe(0);
    c.dispose();
  });
});

describe('EraserPreviewMask', () => {
  const eraser = normalizePaintBrush({ tip: { size: 20 } }, BUILTIN_BRUSHES.find((b) => b.id === 'eraser-hard')!);
  const solid = (rgba: [number, number, number, number]) => {
    const px = new Uint8ClampedArray(64 * 64 * 4);
    for (let i = 0; i < px.length; i += 4) px.set(rgba, i);
    return surfaceFromPixels({ width: 64, height: 64, data: px });
  };

  it('masks by the tiles it is given, so a buffer reused with new pixels is never served stale', () => {
    const mask = new EraserPreviewMask(eraser, { grain: null, paperDepth: 0, seed: 0 });
    const red = solid([255, 0, 0, 255]);
    expect(mask.mask('l', red, { x: 0, y: 0 })).toBe(red);
    mask.push([{ x: 32, y: 32, pressure: 1 }]);
    mask.finish();
    const a = mask.mask('l', red, { x: 0, y: 0 });
    expect(a).not.toBe(red);
    // Same input, same coverage: the same surface (the compositor's caches hold).
    expect(mask.mask('l', red, { x: 0, y: 0 })).toBe(a);
    expect(readRegion(a, { x: 32, y: 32, width: 1, height: 1 })[3]).toBe(0);
    expect(readRegion(a, { x: 2, y: 2, width: 1, height: 1 })).toEqual(new Uint8ClampedArray([255, 0, 0, 255]));
    // The next frame of a flowing layer: new pixels under the same tile key, same coverage version.
    const blue = solid([0, 0, 255, 255]);
    const b = mask.mask('l', blue, { x: 0, y: 0 });
    expect(readRegion(b, { x: 2, y: 2, width: 1, height: 1 })).toEqual(new Uint8ClampedArray([0, 0, 255, 255]));
    expect(readRegion(b, { x: 32, y: 32, width: 1, height: 1 })[3]).toBe(0);
    // An offset layer is masked where it sits in the document.
    const moved = mask.mask('l', red, { x: 40, y: 0 });
    expect(readRegion(moved, { x: 2, y: 2, width: 1, height: 1 })).toEqual(new Uint8ClampedArray([255, 0, 0, 255]));
    expect(readRegion(moved, { x: 32, y: 32, width: 1, height: 1 })[3]).toBe(255);
    expect(mask.touches(red, { x: 0, y: 0 })).toBe(true);
    expect(mask.touches(red, { x: 200, y: 0 })).toBe(false);
  });

  it('masks again when more coverage lands on a tile it already masked', () => {
    const mask = new EraserPreviewMask(eraser, { grain: null, paperDepth: 0, seed: 0 });
    const red = solid([255, 0, 0, 255]);
    mask.push([{ x: 10, y: 10, pressure: 1 }]);
    const first = mask.mask('l', red, { x: 0, y: 0 });
    expect(readRegion(first, { x: 50, y: 50, width: 1, height: 1 })[3]).toBe(255);
    mask.push([{ x: 50, y: 50, pressure: 1 }]);
    mask.finish();
    const second = mask.mask('l', red, { x: 0, y: 0 });
    expect(second).not.toBe(first);
    expect(readRegion(second, { x: 50, y: 50, width: 1, height: 1 })[3]).toBe(0);
  });

  it('refuses a brush that is not an eraser', () => {
    expect(() => new EraserPreviewMask(BUILTIN_BRUSHES.find((b) => b.engine !== 'eraser')!, { grain: null, paperDepth: 0 })).toThrow(/eraser/);
  });
});
