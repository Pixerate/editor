import { describe, expect, it } from 'vitest';
import {
  brushEngineControls,
  deserializePaintDocument,
  PaintEditorController,
  renderBrushThumbnail,
} from '../src/paint-editor';
import { readRegion } from '../src/raster/surface';
import { SCULPT_LIGHT_REACH } from '../src/paint-editor/thick';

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

function lumaAt(data: Uint8ClampedArray, w: number, x: number, y: number): number {
  const i = (y * w + x) * 4;
  return data[i]! * 0.299 + data[i + 1]! * 0.587 + data[i + 2]! * 0.114;
}

describe('sculptural heavy impasto (impasto.sculpt & trowel applicator)', () => {
  it('repaints as far as sculpted paint casts its shadow while the stroke is live', () => {
    const dirtyOf = (sculpt: number) => {
      const c = new PaintEditorController({ width: 256, height: 256 });
      const s = c.beginStroke({ brushId: 'heavy-mound', brush: { impasto: { sculpt } }, seed: 3 });
      c.takeDirty();
      s.push([0, 1, 2, 3, 4, 5, 6, 7].map((i) => ({ x: 120 + i * 2, y: 128, pressure: 1 })));
      const d = c.takeDirty();
      s.end();
      if (d === 'all') throw new Error('expected rectangles');
      expect(d.length).toBeGreaterThan(0);
      const x0 = Math.min(...d.map((r) => r.x));
      const y0 = Math.min(...d.map((r) => r.y));
      const x1 = Math.max(...d.map((r) => r.x + r.width));
      const y1 = Math.max(...d.map((r) => r.y + r.height));
      return { x0, y0, x1, y1 };
    };
    const classic = dirtyOf(0);
    const sculpted = dirtyOf(1);
    expect(sculpted).toEqual({ x0: classic.x0 - SCULPT_LIGHT_REACH, y0: classic.y0 - SCULPT_LIGHT_REACH, x1: classic.x1 + SCULPT_LIGHT_REACH, y1: classic.y1 + SCULPT_LIGHT_REACH });
  });


  it('exposes Sculpt depth slider, trowel applicator, and heavy presets', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    for (const id of ['heavy-impasto', 'heavy-trowel', 'heavy-mound']) {
      const b = c.getBrush(id);
      expect(b, id).toBeDefined();
      expect(b!.engine, id).toBe('impasto');
      expect(b!.impasto.sculpt, id).toBeGreaterThanOrEqual(0.95);
      expect(b!.impasto.thickness, id).toBeGreaterThanOrEqual(0.9);
      const controls = brushEngineControls(b!);
      expect(controls?.impastoTool, id).toBe(true);
      expect(controls?.sliders.some((s) => s.path === 'impasto.sculpt'), id).toBe(true);
    }
    expect(c.getBrush('heavy-impasto')!.impasto.tool).toBe('trowel');
    expect(c.getBrush('heavy-trowel')!.impasto.tool).toBe('trowel');
    expect(c.getBrush('heavy-trowel')!.paint?.type).toBe('gradient');
    if (c.getBrush('heavy-trowel')!.paint?.type === 'gradient') {
      expect(c.getBrush('heavy-trowel')!.paint!.map.by).toBe('across-tip');
    }
    expect(c.getBrush('heavy-mound')!.impasto.tool).toBe('tube');

    const paper = c.document.paper;
    const thumbHeavy = renderBrushThumbnail(c.getBrush('heavy-impasto')!, { paper, color: '#4860a6', width: 96, height: 48 });
    const thumbClassic = renderBrushThumbnail(c.getBrush('impasto-brush')!, { paper, color: '#4860a6', width: 96, height: 48 });
    expect(fnv1a(thumbHeavy.data)).not.toEqual(fnv1a(thumbClassic.data));
  });

  it('lays marbled multi-colour across-tip ribbons on trowel strokes', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const layerId = c.document.activeLayerId!;
    c.paintStroke({
      layerId,
      brushId: 'heavy-trowel',
      seed: 19,
      points: [
        { x: 24, y: 64, pressure: 1 },
        { x: 104, y: 64, pressure: 1 },
      ],
    });
    const layer = c.document.layers.find((l) => l.id === layerId)!;
    if (layer.type !== 'pixel') throw new Error('expected pixel layer');
    const raw = readRegion(layer.surface, { x: 0, y: 0, width: 128, height: 128 });
    // Sample across the vertical cross-section at x = 64: top stops (#ca8f49 warm ochre),
    // middle (#4860a6 blue / #a64d30 terracotta), bottom (#e8d2d1 pale rose-cream).
    const samples: Array<[number, number, number]> = [];
    for (const sy of [40, 56, 66, 86]) {
      const i = (sy * 128 + 64) * 4;
      expect(raw[i + 3], `y=${sy} should be painted`).toBeGreaterThan(200);
      samples.push([raw[i]!, raw[i + 1]!, raw[i + 2]!]);
    }
    const maxSpread = Math.max(
      Math.abs(samples[0]![0] - samples[1]![0]) + Math.abs(samples[0]![2] - samples[1]![2]),
      Math.abs(samples[1]![2] - samples[2]![2]) + Math.abs(samples[2]![0] - samples[3]![0]),
    );
    expect(maxSpread).toBeGreaterThan(80);
  });

  it('casts directional shadows onto bare transparent canvas, relights dynamically, and leaves classic sculpt=0 unchanged', { timeout: 30_000 }, () => {
    const cHeavy = new PaintEditorController({ width: 128, height: 128 });
    const lHeavy = cHeavy.document.activeLayerId!;
    cHeavy.setLighting({ azimuth: 315, elevation: 25, relief: 1 });
    cHeavy.setColor('#cf9545');
    cHeavy.paintStroke({
      layerId: lHeavy,
      brushId: 'heavy-mound',
      seed: 12,
      points: [{ x: 64, y: 64, pressure: 1 }],
    });

    const rawHeavy = (() => {
      const l = cHeavy.document.layers[0]!;
      if (l.type !== 'pixel') throw new Error('expected pixel');
      return readRegion(l.surface, { x: 0, y: 0, width: 128, height: 128 });
    })();
    const compHeavy = cHeavy.compositePixels().data;

    // Light comes from azimuth 315 (top-left), so cast shadow darkens paper down-right beyond the stroke radius.
    let shadowPixels = 0;
    for (let y = 64; y < 118; y++) {
      for (let x = 64; x < 118; x++) {
        const i = (y * 128 + x) * 4;
        if (rawHeavy[i + 3] === 0 && lumaAt(compHeavy, 128, x, y) < 235) shadowPixels++;
      }
    }
    expect(shadowPixels).toBeGreaterThan(20);

    // Turning light toward bottom-right (azimuth 135) swings cast shadows away from down-right onto top-left.
    const compBefore = fnv1a(compHeavy);
    cHeavy.setLighting({ azimuth: 135, elevation: 25, relief: 1 });
    const compSwung = cHeavy.compositePixels().data;
    expect(fnv1a(compSwung)).not.toEqual(compBefore);

    let topLeftShadows = 0;
    for (let y = 10; y < 64; y++) {
      for (let x = 10; x < 64; x++) {
        const i = (y * 128 + x) * 4;
        if (rawHeavy[i + 3] === 0 && lumaAt(compSwung, 128, x, y) < 235) topLeftShadows++;
      }
    }
    expect(topLeftShadows).toBeGreaterThan(20);

    // Classic impasto (sculpt = 0) emits zero sculpt channel and leaves bare transparent pixels unshadowed.
    const cClassic = new PaintEditorController({ width: 128, height: 128 });
    const lClassic = cClassic.document.activeLayerId!;
    cClassic.setLighting({ azimuth: 315, elevation: 25, relief: 1 });
    cClassic.setColor('#cf9545');
    cClassic.paintStroke({
      layerId: lClassic,
      brushId: 'paint-tube',
      seed: 12,
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    expect(cClassic.document.thick?.[lClassic]?.sculpt).toBeUndefined();
    const rawClassic = (() => {
      const l = cClassic.document.layers[0]!;
      if (l.type !== 'pixel') throw new Error('expected pixel');
      return readRegion(l.surface, { x: 0, y: 0, width: 128, height: 128 });
    })();
    const cBlank = new PaintEditorController({ width: 128, height: 128 });
    const compBlank = cBlank.compositePixels().data;
    const compClassic = cClassic.compositePixels().data;
    let classicTransparentShadow = 0;
    for (let i = 0; i < rawClassic.length; i += 4) {
      if (
        rawClassic[i + 3] === 0 &&
        (compClassic[i] !== compBlank[i] ||
          compClassic[i + 1] !== compBlank[i + 1] ||
          compClassic[i + 2] !== compBlank[i + 2])
      ) {
        classicTransparentShadow++;
      }
    }
    expect(classicTransparentShadow).toBe(0);
  });

  it('darkens collision creases via cavity AO and persists sculpt through save, extend, vortex, and flatten', { timeout: 30_000 }, () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const layerId = c.document.activeLayerId!;
    c.setLighting({ azimuth: 32, elevation: 34, relief: 1 });
    // Paint a lower ochre bed across (64, 64), then place a high-relief ridge right beside it at y = 44.
    c.setColor('#d8b070');
    c.paintStroke({
      layerId,
      brushId: 'heavy-mound',
      brush: { tip: { size: 48 }, impasto: { thickness: 0.4 } },
      seed: 40,
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    const baseImg = c.compositePixels().data;
    const valleyBefore = lumaAt(baseImg, 128, 64, 62);

    c.paintStroke({
      layerId,
      brushId: 'heavy-impasto',
      brush: { tip: { size: 32 }, impasto: { thickness: 1, drag: 0.1 } },
      seed: 41,
      points: [
        { x: 24, y: 42, pressure: 1 },
        { x: 104, y: 42, pressure: 1 },
      ],
    });
    const collided = c.compositePixels().data;
    const valleyAfter = lumaAt(collided, 128, 64, 62);
    expect(valleyAfter).toBeLessThan(valleyBefore);

    expect(c.document.thick?.[layerId]?.sculpt?.tiles.size).toBeGreaterThan(0);
    const saved = c.toJSON();
    const { extensions } = deserializePaintDocument(JSON.parse(JSON.stringify(saved)));
    expect(extensions.layerChannels).toBeDefined();
    const reopened = new PaintEditorController({ width: 128, height: 128 });
    reopened.loadJSON(saved);
    expect(fnv1a(reopened.compositePixels().data)).toEqual(fnv1a(c.compositePixels().data));

    const beforeExtend = fnv1a(c.compositePixels().data);
    c.extendCanvas({ left: 8, top: 8, right: 0, bottom: 0 });
    expect(c.document.thick?.[layerId]?.sculpt?.tiles.size).toBeGreaterThan(0);
    c.undo();
    expect(fnv1a(c.compositePixels().data)).toEqual(beforeExtend);

    const beforeVortex = fnv1a(c.compositePixels().data);
    c.paintStroke({
      layerId,
      brushId: 'vortex',
      brush: { marks: { kind: 'vortex', duration: 0, reach: 2.5, turns: 1 } },
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    expect(fnv1a(c.compositePixels().data)).not.toEqual(beforeVortex);
    c.undo();
    expect(fnv1a(c.compositePixels().data)).toEqual(beforeVortex);

    const flat = c.flattenRelief(layerId);
    expect(flat.flattened).toBe(true);
    expect(c.document.thick?.[layerId]).toBeUndefined();
    c.undo();
    expect(c.document.thick?.[layerId]?.sculpt?.tiles.size).toBeGreaterThan(0);
  });
});
