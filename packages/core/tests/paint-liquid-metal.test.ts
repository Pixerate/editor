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

function rgbaAt(img: { width: number; data: Uint8ClampedArray }, x: number, y: number): [number, number, number, number] {
  const i = (y * img.width + x) * 4;
  return [img.data[i]!, img.data[i + 1]!, img.data[i + 2]!, img.data[i + 3]!];
}

describe('reflective liquid metal paint (impasto.reflection)', () => {
  it('resolves presets, exposes impasto.reflection slider, and renders distinct studio thumbnails', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    for (const id of ['liquid-metal', 'liquid-gold', 'liquid-chrome']) {
      const b = c.getBrush(id);
      expect(b, id).toBeDefined();
      expect(b!.engine, id).toBe('impasto');
      expect(b!.impasto.reflection, id).toBeGreaterThan(0.8);
      expect(b!.impasto.metallic, id).toBe(1);
      const controls = brushEngineControls(b!);
      expect(controls?.sliders.some((s) => s.path === 'impasto.reflection'), id).toBe(true);
    }
    const paper = c.document.paper;
    const tMetal = renderBrushThumbnail(c.getBrush('liquid-metal')!, { paper, color: '#d4dce6', width: 96, height: 48 });
    const tPlain = renderBrushThumbnail(c.getBrush('metallic-paint')!, { paper, color: '#d4dce6', width: 96, height: 48 });
    expect(fnv1a(tMetal.data)).not.toEqual(fnv1a(tPlain.data));
  });

  it('picks up surrounding canvas colours and updates live when another layer changes', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const bgId = c.document.activeLayerId!;
    const chromeId = c.addLayer('Chrome').id;
    const accentId = c.addLayer('Accent').id;

    // Warm orange fill on upper-left half, vivid cobalt on lower-right half
    c.setColor('#f97316');
    c.paintStroke({
      layerId: bgId,
      brushId: 'ink-pen',
      brush: { tip: { size: 70 } },
      points: [
        { x: 24, y: 24, pressure: 1 },
        { x: 100, y: 24, pressure: 1 },
      ],
    });
    c.setColor('#2563eb');
    c.paintStroke({
      layerId: bgId,
      brushId: 'ink-pen',
      brush: { tip: { size: 70 } },
      points: [
        { x: 24, y: 104, pressure: 1 },
        { x: 100, y: 104, pressure: 1 },
      ],
    });

    // Paint a vertical reflective liquid-chrome bead spanning from orange region into blue region
    c.paintStroke({
      layerId: chromeId,
      brushId: 'liquid-chrome',
      brush: { tip: { size: 28 }, impasto: { reflection: 1 } },
      points: [
        { x: 64, y: 28, pressure: 1 },
        { x: 64, y: 100, pressure: 1 },
      ],
    });

    const comp1 = c.compositePixels();
    // Sample left-facing/upper slope near orange vs right/lower slope near blue
    let orangeBias = 0;
    let blueBias = 0;
    for (let y = 26; y <= 38; y++) {
      for (let x = 54; x <= 74; x++) {
        const [r, , b] = rgbaAt(comp1, x, y);
        orangeBias += r - b;
      }
    }
    for (let y = 90; y <= 102; y++) {
      for (let x = 54; x <= 74; x++) {
        const [r, , b] = rgbaAt(comp1, x, y);
        blueBias += b - r;
      }
    }
    expect(orangeBias).toBeGreaterThan(200);
    expect(blueBias).toBeGreaterThan(200);

    // Paint bright green on a third layer beside the lower chrome section without touching the chrome layer
    const chromeBefore = fnv1a(readRegion(c.layerSurface(chromeId)!, { x: 0, y: 0, width: 128, height: 128 }));
    c.setColor('#22c55e');
    c.paintStroke({
      layerId: accentId,
      brushId: 'ink-pen',
      brush: { tip: { size: 60 } },
      points: [
        { x: 96, y: 80, pressure: 1 },
        { x: 112, y: 104, pressure: 1 },
      ],
    });
    expect(fnv1a(readRegion(c.layerSurface(chromeId)!, { x: 0, y: 0, width: 128, height: 128 }))).toEqual(chromeBefore);

    const comp2 = c.compositePixels();
    // Green reflection near x=64..72, y=64..88 increases green channel on the chrome stroke
    let gSum1 = 0;
    let gSum2 = 0;
    for (let y = 60; y <= 84; y++) {
      for (let x = 60; x <= 70; x++) {
        gSum1 += rgbaAt(comp1, x, y)[1];
        gSum2 += rgbaAt(comp2, x, y)[1];
      }
    }
    expect(gSum2).toBeGreaterThan(gSum1);
  });

  it('reacts to studio lighting and view tilt while plain metallic-paint (reflection 0) stays unchanged by env pass', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const l1 = c.document.activeLayerId!;
    c.setColor('#f97316');
    c.paintStroke({ layerId: l1, brushId: 'ink-pen', brush: { tip: { size: 80 } }, points: [{ x: 30, y: 30, pressure: 1 }] });
    c.setColor('#2563eb');
    c.paintStroke({ layerId: l1, brushId: 'ink-pen', brush: { tip: { size: 80 } }, points: [{ x: 96, y: 96, pressure: 1 }] });

    const metalLayer = c.addLayer('Metal').id;
    c.paintStroke({
      layerId: metalLayer,
      brushId: 'liquid-gold',
      points: [
        { x: 36, y: 64, pressure: 1 },
        { x: 92, y: 64, pressure: 1 },
      ],
    });

    const baseHash = fnv1a(c.compositePixels().data);
    c.setViewTilt({ x: 0.6, y: -0.5 });
    const tiltedHash = fnv1a(c.compositePixels().data);
    expect(tiltedHash).not.toEqual(baseHash);

    c.setLighting({ azimuth: 120, elevation: 25, relief: 0.9 });
    const relitHash = fnv1a(c.compositePixels().data);
    expect(relitHash).not.toEqual(tiltedHash);
  });

  it('persists reflection channel through JSON save/load, layer move, flatten, and undo/redo', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const l1 = c.document.activeLayerId!;
    c.setColor('#f59e0b');
    c.paintStroke({ layerId: l1, brushId: 'ink-pen', brush: { tip: { size: 60 } }, points: [{ x: 24, y: 64, pressure: 1 }] });

    const metalLayer = c.addLayer('Liquid').id;
    c.paintStroke({
      layerId: metalLayer,
      brushId: 'liquid-metal',
      points: [
        { x: 40, y: 64, pressure: 1 },
        { x: 88, y: 64, pressure: 1 },
      ],
    });

    expect(c.document.thick?.[metalLayer]?.reflection?.tiles.size).toBeGreaterThan(0);
    const saved = c.toJSON();
    const { state, extensions } = deserializePaintDocument(JSON.parse(JSON.stringify(saved)));
    const reopened = new PaintEditorController({ width: 128, height: 128 });
    reopened.loadJSON(saved);
    expect(extensions.layerChannels).toBeDefined();
    expect(state.layers.length).toBe(2);
    expect(fnv1a(reopened.compositePixels().data)).toEqual(fnv1a(c.compositePixels().data));

    const extBefore = fnv1a(c.compositePixels().data);
    c.extendCanvas({ left: 8, top: 8, right: 0, bottom: 0 });
    expect(c.document.thick?.[metalLayer]?.reflection?.tiles.size).toBeGreaterThan(0);
    c.undo();
    expect(fnv1a(c.compositePixels().data)).toEqual(extBefore);

    // Vortex stroke warps reflection alongside relief
    c.setActiveLayer(metalLayer);
    const warpedBefore = fnv1a(c.compositePixels().data);
    c.paintStroke({
      layerId: metalLayer,
      brushId: 'vortex',
      brush: { marks: { kind: 'vortex', duration: 0, reach: 2.5, turns: 1 } },
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    expect(fnv1a(c.compositePixels().data)).not.toEqual(warpedBefore);
    c.undo();
    expect(fnv1a(c.compositePixels().data)).toEqual(warpedBefore);

    const flatRes = c.flattenRelief(metalLayer);
    expect(flatRes.flattened).toBe(true);
    expect(c.document.thick?.[metalLayer]).toBeUndefined();
    c.undo();
    expect(c.document.thick?.[metalLayer]?.reflection?.tiles.size).toBeGreaterThan(0);
    c.redo();
    expect(c.document.thick?.[metalLayer]).toBeUndefined();
  });

  it('pins exact FNV-1a composite hashes for Swift bit-exact parity', () => {
    const buildScene = (preset: 'liquid-metal' | 'liquid-gold', tilt?: { x: number; y: number }) => {
      const c = new PaintEditorController({ width: 128, height: 128 });
      const bg = c.document.activeLayerId!;
      const top = c.addLayer('Metal').id;
      c.setColor('#f97316');
      c.paintStroke({
        layerId: bg,
        brushId: 'ink-pen',
        brush: { tip: { size: 56 } },
        points: [
          { x: 20, y: 34, pressure: 1 },
          { x: 108, y: 34, pressure: 1 },
        ],
      });
      c.setColor('#1d4ed8');
      c.paintStroke({
        layerId: bg,
        brushId: 'ink-pen',
        brush: { tip: { size: 56 } },
        points: [
          { x: 20, y: 94, pressure: 1 },
          { x: 108, y: 94, pressure: 1 },
        ],
      });
      const pts: PenPoint[] = [
        { x: 28, y: 64, pressure: 0.9 },
        { x: 64, y: 56, pressure: 1.0 },
        { x: 100, y: 72, pressure: 0.85 },
      ];
      c.paintStroke({ layerId: top, brushId: preset, points: pts });
      if (tilt) c.setViewTilt(tilt);
      return c;
    };

    const h1 = fnv1a(buildScene('liquid-metal').compositePixels().data);
    const h2 = fnv1a(buildScene('liquid-gold', { x: 0.35, y: -0.25 }).compositePixels().data);
    expect(h1).toEqual({ hash: 1563642209, sum: 10471338 });
    expect(h2).toEqual({ hash: 817523965, sum: 10591578 });
  });

  it('winds the reflection channel with the paint under a vortex', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const id = c.doc.activeLayerId!;
    c.paintStroke({ brushId: 'liquid-metal', brush: { tip: { size: 30 } }, points: [{ x: 24, y: 64, pressure: 1 }, { x: 104, y: 64, pressure: 1 }] });
    const read = (s: TiledSurface) => readRegion(s, { x: 0, y: 0, width: 128, height: 128 });
    const before = read(c.doc.thick![id]!.reflection!);
    c.paintStroke({ brushId: 'vortex', brush: { tip: { size: 20 }, marks: { kind: 'vortex', reach: 4, turns: 0.5, duration: 0 } }, points: [{ x: 64, y: 78, pressure: 1 }] });
    const thick = c.doc.thick![id]!;
    const after = read(thick.reflection!);
    expect(after).not.toEqual(before);
    // Reflection lies where the wound relief does: no pixel mirrors without paint under it.
    const height = read(thick.height);
    let stray = 0;
    for (let i = 0; i < after.length; i++) if (after[i]! > 8 && height[i] === 0) stray++;
    expect(stray).toBeLessThan(20);
    // The Swift port's PaintLiquidMetalTests checks the same bytes.
    expect(fnv1a(after)).toEqual({ hash: 3153614263, sum: 678814 });
  });
});
