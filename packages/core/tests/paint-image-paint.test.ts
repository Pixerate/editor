import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider, imagePaintPlacement, imagePaintStatus, readPaintImages, type PaintPixelLayer } from '../src/paint-editor';
import { pngDataUrl } from '../src/raster/png';
import { readPixel } from '../src/raster/surface';
import { ToolRegistry } from '../src/tools/registry';

const W = 32;
const H = 16;
/** A hard, full-strength round tip: inside the stroke every pixel is fully covered. */
const HARD = { tip: { size: 8, hardness: 1, opacity: 1, flow: 1, spacing: 0.05 } };
const LINE = [
  { x: 2, y: 8 },
  { x: 30, y: 8 },
];

/** An image `w`×`h`: red on its left half, blue on its right, opaque. */
function halves(w = W, h = H): { png: string; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      data.set(x < w / 2 ? [255, 0, 0, 255] : [0, 0, 255, 255], i);
    }
  return { png: pngDataUrl(w, h, data), data };
}

function setup() {
  const c = new PaintEditorController({ width: W, height: H, paper: 'smooth' });
  const r = new ToolRegistry({ validateArguments: true });
  r.register(createPaintEditorToolProvider(c, { namespace: '' }));
  return { c, r };
}

const text = (res: { content: unknown[] }) => (res.content[0] as { text: string }).text;
const ok = (res: { isError?: boolean; content: unknown[] }) => {
  if (res.isError) throw new Error(text(res));
  return JSON.parse(text(res));
};
const err = (res: { isError?: boolean; content: unknown[] }) => {
  expect(res.isError).toBe(true);
  return text(res);
};
const px = (c: PaintEditorController, x: number, y: number) => readPixel((c.getActiveLayer() as PaintPixelLayer).surface, x, y);
const stroke = { brushId: 'ink-pen', brush: HARD, points: LINE };

describe('image paint placement', () => {
  it('lays the image on the canvas with each fit', () => {
    expect(imagePaintPlacement(10, 10, 40, 20, 'fill')).toEqual({ x: 0, y: -10, width: 40, height: 40 });
    expect(imagePaintPlacement(10, 10, 40, 20, 'fit')).toEqual({ x: 10, y: 0, width: 20, height: 20 });
    expect(imagePaintPlacement(10, 10, 40, 20, 'stretch')).toEqual({ x: 0, y: 0, width: 40, height: 20 });
    expect(imagePaintPlacement(10, 10, 40, 20, 'none')).toEqual({ x: 0, y: 0, width: 10, height: 10 });
  });

  it('says in the paint well whether the image is ready', () => {
    expect(imagePaintStatus(null)).toBeNull();
    expect(imagePaintStatus({ image: 'a', name: 'Render', fit: 'fill', state: 'preparing', progress: 0.4, blocked: 'x' })).toEqual({ label: 'Image paint: Render — preparing 40%', ready: false, state: 'preparing' });
    expect(imagePaintStatus({ image: 'a', name: 'Render', fit: 'fill', state: 'failed', reason: 'timed out', blocked: 'x' })).toEqual({ label: 'Image paint: Render — failed: timed out', ready: false, state: 'failed' });
    expect(imagePaintStatus({ image: 'a', name: 'Render', fit: 'fill', state: 'ready', blocked: null })).toEqual({ label: 'Image paint: Render', ready: true, state: 'ready' });
  });

  it('reads saved images leniently', () => {
    const { images, problems } = readPaintImages({ a: { name: 'A', src: 'data:image/png;base64,xx', width: 2, height: 2 }, 'bad id!': {}, b: { src: 'nope' } });
    expect(Object.keys(images)).toEqual(['a']);
    expect(problems).toHaveLength(2);
  });
});

describe('image paint', () => {
  it('paints each pixel the colour of the image underneath it, fixed to the canvas', async () => {
    const { c, r } = setup();
    const added = ok(await r.callTool('add_image_source', { png: halves().png, name: 'Halves' }));
    expect(added).toEqual({ id: 'img1', name: 'Halves', state: 'ready', width: W, height: H, strokes: 0, paint: false });
    const paint = ok(await r.callTool('set_image_paint', { image: 'img1', fit: 'stretch' }));
    expect(paint).toEqual({ image: 'img1', name: 'Halves', fit: 'stretch', state: 'ready', blocked: null });
    expect(c.getState().imagePaint).toMatchObject({ image: 'img1', state: 'ready' });
    expect(c.getEffectPaint()).toMatchObject({ type: 'effect', effect: 'image.img1', provider: 'image', values: { fit: 'stretch' } });
    ok(await r.callTool('paint_stroke', stroke));
    expect(px(c, 6, 8)).toEqual([255, 0, 0, 255]);
    expect(px(c, 26, 8)).toEqual([0, 0, 255, 255]);
    expect(px(c, 16, 1)[3]).toBe(0);
    expect(ok(await r.callTool('list_image_sources', {})).images).toEqual([{ id: 'img1', name: 'Halves', state: 'ready', width: W, height: H, strokes: 1, paint: true }]);
  });

  it('places the image with fit: none at its own pixels, painting nothing outside it', async () => {
    const { c, r } = setup();
    ok(await r.callTool('add_image_source', { png: halves(8, 16).png }));
    ok(await r.callTool('set_image_paint', { image: 'img1', fit: 'none' }));
    ok(await r.callTool('paint_stroke', stroke));
    expect(px(c, 2, 8)).toEqual([255, 0, 0, 255]);
    expect(px(c, 6, 8)).toEqual([0, 0, 255, 255]);
    expect(px(c, 20, 8)[3]).toBe(0);
  });

  it('refuses strokes while the image is being prepared, then paints once it arrives', async () => {
    const { c, r } = setup();
    const prep = ok(await r.callTool('prepare_image_source', { id: 'remix', name: 'Render', progress: 0.4 }));
    expect(prep).toEqual({ id: 'remix', name: 'Render', state: 'preparing', progress: 0.4, strokes: 0, paint: false });
    const chosen = ok(await r.callTool('set_image_paint', { image: 'remix' }));
    expect(chosen).toMatchObject({ image: 'remix', fit: 'fill', state: 'preparing', progress: 0.4 });
    expect(chosen.blocked).toContain('still being prepared (40%)');
    expect(c.getState()).toMatchObject({ imagePaint: { state: 'preparing' }, effectPaintRendering: true });
    expect(err(await r.callTool('paint_stroke', stroke))).toContain('The image "Render" is still being prepared (40%)');
    expect(px(c, 16, 8)[3]).toBe(0);
    ok(await r.callTool('prepare_image_source', { id: 'remix', progress: 0.9 }));
    expect(c.getImagePaint()).toMatchObject({ progress: 0.9 });
    const ready = ok(await r.callTool('add_image_source', { id: 'remix', png: halves().png }));
    expect(ready).toMatchObject({ id: 'remix', name: 'Render', state: 'ready', paint: true });
    expect(c.getState()).toMatchObject({ imagePaint: { state: 'ready', blocked: null }, effectPaintRendering: false });
    ok(await r.callTool('paint_stroke', stroke));
    expect(px(c, 6, 8)).toEqual([255, 0, 0, 255]);
  });

  it('reports a failed image when a stroke paints with it', async () => {
    const { r } = setup();
    ok(await r.callTool('prepare_image_source', { id: 'x' }));
    ok(await r.callTool('set_image_paint', { image: 'x' }));
    expect(ok(await r.callTool('fail_image_source', { id: 'x', reason: 'the render timed out' }))).toMatchObject({ state: 'failed', reason: 'the render timed out' });
    expect(err(await r.callTool('paint_stroke', stroke))).toContain('could not be prepared: the render timed out');
    expect(err(await r.callTool('fail_image_source', { id: 'nope', reason: 'r' }))).toContain('There is no image "nope"');
  });

  it('saves the image with the painting, so a reloaded painting replays the same pixels', async () => {
    const { c, r } = setup();
    ok(await r.callTool('add_image_source', { png: halves().png }));
    ok(await r.callTool('set_image_paint', { image: 'img1', fit: 'stretch' }));
    ok(await r.callTool('paint_stroke', stroke));
    const saved = JSON.parse(JSON.stringify(c.toJSON()));
    expect(Object.keys(saved.paintImages)).toEqual(['img1']);
    const d = new PaintEditorController({ width: W, height: H, paper: 'smooth' });
    expect(d.loadJSON(saved)).toEqual([]);
    expect(d.listImageSources()).toMatchObject([{ id: 'img1', state: 'ready', strokes: 1 }]);
    const layer = d.getActiveLayer()!.id;
    d.clearLayer(layer);
    await d.prepareStrokeEffects();
    d.replayStrokes({ strokeIds: d.document.strokes.map((s) => s.id) });
    expect(px(d, 6, 8)).toEqual([255, 0, 0, 255]);
    expect(px(d, 26, 8)).toEqual([0, 0, 255, 255]);
  });

  it('removes images no stroke uses, and refuses ones that are', async () => {
    const { c, r } = setup();
    ok(await r.callTool('add_image_source', { png: halves().png }));
    ok(await r.callTool('set_image_paint', { image: 'img1' }));
    expect(err(await r.callTool('remove_image_source', { id: 'img1' }))).toContain('is the paint; choose other paint first');
    ok(await r.callTool('paint_stroke', stroke));
    expect(err(await r.callTool('add_image_source', { id: 'img1', png: halves().png }))).toContain('already painted with by 1 stroke');
    ok(await r.callTool('set_color', { color: '#000000' }));
    expect(err(await r.callTool('remove_image_source', { id: 'img1' }))).toContain('painted with by 1 stroke');
    ok(await r.callTool('add_image_source', { png: halves().png, id: 'spare' }));
    expect(ok(await r.callTool('remove_image_source', { id: 'spare' }))).toEqual({ removed: 'spare', name: 'Image 2' });
    expect(c.listImageSources().map((i) => i.id)).toEqual(['img1']);
    c.undo();
    expect(c.listImageSources().map((i) => i.id)).toEqual(['img1', 'spare']);
  });

  it('checks its arguments before changing anything', async () => {
    const { r } = setup();
    expect(err(await r.callTool('set_image_paint', { image: 'ghost' }))).toContain('There is no image "ghost"; the images are none');
    ok(await r.callTool('add_image_source', { png: halves().png }));
    expect(err(await r.callTool('set_image_paint', { image: 'img1', fit: 'tile' }))).toBeTruthy();
    expect(err(await r.callTool('set_image_paint', { image: 'bad id' }))).toBeTruthy();
    expect(err(await r.callTool('add_image_source', { png: 'not a png' }))).toBeTruthy();
    expect(err(await r.callTool('prepare_image_source', { id: 'img1' }))).toContain('is ready already');
    expect(err(await r.callTool('fail_image_source', { id: 'img1', reason: 'x' }))).toContain('is ready');
    expect(ok(await r.callTool('get_image_paint', {}))).toEqual({ image: null });
  });

  it('snapshots the canvas with a hash that changes with the paint', async () => {
    const { c, r } = setup();
    const before = ok(await r.callTool('get_canvas_snapshot', { maxSide: 16 }));
    expect(before).toMatchObject({ width: 16, height: 8, layerIds: null });
    expect(before.png).toMatch(/^data:image\/png;base64,/);
    expect(before.hash).toMatch(/^[0-9a-f]{8}$/);
    expect(ok(await r.callTool('get_canvas_snapshot', { maxSide: 16 })).hash).toBe(before.hash);
    ok(await r.callTool('paint_stroke', { ...stroke, color: '#336699' }));
    const after = ok(await r.callTool('get_canvas_snapshot', {}));
    expect(after.hash).not.toBe(before.hash);
    expect(after).toMatchObject({ width: W, height: H });
    const bottom = c.getActiveLayer()!.id;
    ok(await r.callTool('add_layer', {}));
    const below = ok(await r.callTool('get_canvas_snapshot', { belowActive: true, paper: false }));
    expect(below.layerIds).toEqual([bottom]);
    expect(err(await r.callTool('get_canvas_snapshot', { belowActive: true, layerIds: [bottom] }))).toContain('not both');
    expect(err(await r.callTool('get_canvas_snapshot', { layerIds: ['nope'] }))).toContain('Unknown layer "nope"');
  });
});
