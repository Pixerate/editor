import { describe, expect, it } from 'vitest';
import { readRegion, type TiledSurface } from '../src/raster/surface';
import {
  brushEngineControls,
  deserializePaintDocument,
  PaintEditorController,
  renderBrushThumbnail,
  type PenPoint,
} from '../src/paint-editor';

function fnv1a(bytes: ArrayLike<number>): { hash: number; sum: number } {
  let h = 0x811c9dc5;
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i]!;
    h ^= b;
    h = Math.imul(h, 0x01000193);
    sum += b;
  }
  return { hash: h >>> 0, sum };
}

function buildParityScene(
  preset: 'prism-paint' | 'crystal-lens',
  tilt?: { x: number; y: number }
): PaintEditorController {
  const c = new PaintEditorController({ width: 128, height: 128 });
  const bg = c.document.activeLayerId!;
  const prismLayer = c.addLayer('Prism').id;
  c.setColor('#ef4444');
  c.paintStroke({
    layerId: bg,
    brushId: 'ink-pen',
    brush: { tip: { size: 22 } },
    points: [
      { x: 16, y: 40, pressure: 1 },
      { x: 112, y: 40, pressure: 1 },
    ],
  });
  c.setColor('#22c55e');
  c.paintStroke({
    layerId: bg,
    brushId: 'ink-pen',
    brush: { tip: { size: 22 } },
    points: [
      { x: 16, y: 64, pressure: 1 },
      { x: 112, y: 64, pressure: 1 },
    ],
  });
  c.setColor('#2563eb');
  c.paintStroke({
    layerId: bg,
    brushId: 'ink-pen',
    brush: { tip: { size: 22 } },
    points: [
      { x: 16, y: 88, pressure: 1 },
      { x: 112, y: 88, pressure: 1 },
    ],
  });
  const pts: PenPoint[] = [
    { x: 24, y: 78, pressure: 0.9 },
    { x: 64, y: 58, pressure: 1.0 },
    { x: 104, y: 76, pressure: 0.85 },
  ];
  c.paintStroke({ layerId: prismLayer, brushId: preset, points: pts });
  if (tilt) c.setViewTilt(tilt);
  return c;
}

describe('optical refractive prism paint (impasto.refraction)', () => {
  it('resolves presets, exposes impasto.refraction slider, and renders refractive studio thumbnails', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    for (const id of ['prism-paint', 'crystal-lens']) {
      const b = c.getBrush(id);
      expect(b, id).toBeDefined();
      expect(b!.engine, id).toBe('impasto');
      expect(b!.impasto.refraction, id).toBeGreaterThan(0.9);
      const controls = brushEngineControls(b!);
      expect(controls?.sliders.some((s) => s.path === 'impasto.refraction'), id).toBe(true);
    }
    expect(c.getBrush('prism-paint')!.impasto.tool).toBe('prism');
    expect(c.getBrush('crystal-lens')!.impasto.tool).toBe('gloop');

    const paper = c.document.paper;
    const tPrism = renderBrushThumbnail(c.getBrush('prism-paint')!, { paper, color: '#eef6ff', width: 96, height: 48 });
    const tLens = renderBrushThumbnail(c.getBrush('crystal-lens')!, { paper, color: '#f2f8ff', width: 96, height: 48 });
    const tPlain = renderBrushThumbnail(c.getBrush('gloop-pen')!, { paper, color: '#f2f8ff', width: 96, height: 48 });
    expect(fnv1a(tPrism.data)).not.toEqual(fnv1a(tPlain.data));
    expect(fnv1a(tLens.data)).not.toEqual(fnv1a(tPlain.data));
  });

  it('refracts and chromatically disperses underlying stripes both cross-layer and same-layer', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const bgId = c.document.activeLayerId!;

    // Paint bright horizontal stripes on base layer
    c.setColor('#ef4444');
    c.paintStroke({ layerId: bgId, brushId: 'ink-pen', brush: { tip: { size: 18 } }, points: [{ x: 16, y: 46, pressure: 1 }, { x: 112, y: 46, pressure: 1 }] });
    c.setColor('#2563eb');
    c.paintStroke({ layerId: bgId, brushId: 'ink-pen', brush: { tip: { size: 18 } }, points: [{ x: 16, y: 80, pressure: 1 }, { x: 112, y: 80, pressure: 1 }] });
    const stripesOnly = fnv1a(c.compositePixels().data);

    // Paint clear crystal prism-paint directly on the same layer — underlying stripes stay visible and bend
    c.paintStroke({
      layerId: bgId,
      brushId: 'prism-paint',
      points: [{ x: 64, y: 24, pressure: 1 }, { x: 64, y: 104, pressure: 1 }],
    });
    const sameLayerPrism = c.compositePixels();
    expect(fnv1a(sameLayerPrism.data)).not.toEqual(stripesOnly);
    // Underlying red and blue stripes are still strongly visible inside the clear crystal band (not opaque white)
    let vividRedPixels = 0;
    let vividBluePixels = 0;
    for (let y = 38; y <= 54; y++) {
      for (let x = 56; x <= 72; x++) {
        const idx = (y * sameLayerPrism.width + x) * 4;
        if (sameLayerPrism.data[idx]! - sameLayerPrism.data[idx + 2]! > 50) vividRedPixels++;
      }
    }
    for (let y = 72; y <= 88; y++) {
      for (let x = 56; x <= 72; x++) {
        const idx = (y * sameLayerPrism.width + x) * 4;
        if (sameLayerPrism.data[idx + 2]! - sameLayerPrism.data[idx]! > 50) vividBluePixels++;
      }
    }
    expect(vividRedPixels).toBeGreaterThan(20);
    expect(vividBluePixels).toBeGreaterThan(20);

    // Upper crystal layer bends live updates from underlying layer + reacts to view tilt
    const lensLayer = c.addLayer('Crystal').id;
    c.paintStroke({
      layerId: lensLayer,
      brushId: 'crystal-lens',
      brush: { tip: { size: 32 } },
      points: [{ x: 36, y: 64, pressure: 1 }, { x: 92, y: 64, pressure: 1 }],
    });
    const beforeTilt = fnv1a(c.compositePixels().data);
    c.setViewTilt({ x: 0.55, y: -0.35 });
    const afterTilt = fnv1a(c.compositePixels().data);
    expect(afterTilt).not.toEqual(beforeTilt);
  });

  it('persists refraction channel through JSON, extendCanvas, vortex warp, and flattenRelief undo/redo', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const bgId = c.document.activeLayerId!;
    c.setColor('#f59e0b');
    c.paintStroke({ layerId: bgId, brushId: 'ink-pen', brush: { tip: { size: 50 } }, points: [{ x: 24, y: 64, pressure: 1 }, { x: 104, y: 64, pressure: 1 }] });

    const prismLayer = c.addLayer('Prism').id;
    c.paintStroke({
      layerId: prismLayer,
      brushId: 'prism-paint',
      points: [{ x: 36, y: 64, pressure: 1 }, { x: 92, y: 64, pressure: 1 }],
    });

    expect(c.document.thick?.[prismLayer]?.refraction?.tiles.size).toBeGreaterThan(0);
    const saved = c.toJSON();
    const { state, extensions } = deserializePaintDocument(JSON.parse(JSON.stringify(saved)));
    const reopened = new PaintEditorController({ width: 128, height: 128 });
    reopened.loadJSON(saved);
    expect(extensions.layerChannels).toBeDefined();
    expect(state.layers.length).toBe(2);
    expect(fnv1a(reopened.compositePixels().data)).toEqual(fnv1a(c.compositePixels().data));

    const extBefore = fnv1a(c.compositePixels().data);
    c.extendCanvas({ left: 8, top: 8, right: 0, bottom: 0 });
    expect(c.document.thick?.[prismLayer]?.refraction?.tiles.size).toBeGreaterThan(0);
    c.undo();
    expect(fnv1a(c.compositePixels().data)).toEqual(extBefore);

    const read = (s: TiledSurface) => readRegion(s, { x: 0, y: 0, width: 128, height: 128 });
    const beforeVortex = read(c.document.thick![prismLayer]!.refraction!);
    c.setActiveLayer(prismLayer);
    c.paintStroke({
      layerId: prismLayer,
      brushId: 'vortex',
      brush: { tip: { size: 20 }, marks: { kind: 'vortex', duration: 0, reach: 3, turns: 0.75 } },
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    const afterVortex = read(c.document.thick![prismLayer]!.refraction!);
    expect(fnv1a(afterVortex)).not.toEqual(fnv1a(beforeVortex));
    c.undo();
    expect(fnv1a(read(c.document.thick![prismLayer]!.refraction!))).toEqual(fnv1a(beforeVortex));

    const flatRes = c.flattenRelief(prismLayer);
    expect(flatRes.flattened).toBe(true);
    expect(c.document.thick?.[prismLayer]).toBeUndefined();
    c.undo();
    expect(c.document.thick?.[prismLayer]?.refraction?.tiles.size).toBeGreaterThan(0);
    c.redo();
    expect(c.document.thick?.[prismLayer]).toBeUndefined();
  });

  it('pins exact FNV-1a composite hashes for Swift bit-exact parity', () => {
    const h1 = fnv1a(buildParityScene('prism-paint').compositePixels().data);
    const h2 = fnv1a(buildParityScene('crystal-lens', { x: 0.35, y: -0.25 }).compositePixels().data);
    expect(h1).toEqual({ hash: 2675039353, sum: 13169746 });
    expect(h2).toEqual({ hash: 3768041092, sum: 13242425 });
  });
});
