import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';

function pixelAt(img: { width: number; data: Uint8ClampedArray }, x: number, y: number): [number, number, number, number] {
  const i = (y * img.width + x) * 4;
  return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]];
}

describe('UV-fluorescent and thermochromic smart inks (#641)', () => {
  it('paints invisible UV-fluorescent ink that stays unseen in daylight and glows under UV blacklight', async () => {
    const c = new PaintEditorController({ width: 64, height: 64, paper: 'smooth' });
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));

    const blank = c.compositePixels();
    const paperPx = pixelAt(blank, 32, 32);

    const strokeRes = await reg.callTool('paint_stroke', {
      brushId: 'uv-marker',
      color: '#22d3ee',
      seed: 7,
      points: [
        { x: 16, y: 32, pressure: 1 },
        { x: 48, y: 32, pressure: 1 },
      ],
    });
    expect(strokeRes.isError).toBeFalsy();

    // Under normal daylight, invisible UV ink leaves no pigment on the layer surface.
    const daylight = c.compositePixels();
    expect(pixelAt(daylight, 32, 32)).toEqual(paperPx);

    // Turning UV blacklight on dims the paper to ambient and makes the cyan UV stroke glow and spill.
    const uvOn = await reg.callTool('set_uv_light', { on: true, strength: 1.4, ambient: 0.1 });
    expect(uvOn.isError).toBeFalsy();
    expect((uvOn.structuredContent as { on: boolean; fluorescentLayerIds: string[] }).on).toBe(true);
    expect((uvOn.structuredContent as { fluorescentLayerIds: string[] }).fluorescentLayerIds).toHaveLength(1);

    const underUv = c.compositePixels();
    const cornerUv = pixelAt(underUv, 2, 2);
    const centerUv = pixelAt(underUv, 32, 32);
    const haloUv = pixelAt(underUv, 32, 20);
    // Corner paper is dimmed to ~10% of daylight paper.
    expect(cornerUv[0]).toBeLessThan(paperPx[0] * 0.25);
    // Stroke centre glows brightly in cyan/green-blue.
    expect(centerUv[1]).toBeGreaterThan(180);
    expect(centerUv[2]).toBeGreaterThan(150);
    // Spill halo around the stroke is brighter than the dimmed corner paper.
    expect(haloUv[1]).toBeGreaterThan(cornerUv[1]);

    // Visible fluorescent ink (invisible: false) paints in daylight AND glows under UV.
    await reg.callTool('set_uv_light', { on: false });
    await reg.callTool('paint_stroke', {
      brushId: 'ink-pen',
      color: '#ff2090',
      brush: { fluorescence: { amount: 0.85, invisible: false } },
      seed: 8,
      points: [
        { x: 16, y: 48, pressure: 1 },
        { x: 48, y: 48, pressure: 1 },
      ],
    });
    const visibleDay = pixelAt(c.compositePixels(), 32, 48);
    expect(visibleDay[0]).toBeGreaterThan(180);
    await reg.callTool('set_uv_light', { on: true, strength: 1.2, ambient: 0.1 });
    const visibleUv = pixelAt(c.compositePixels(), 32, 48);
    expect(visibleUv[0]).toBeGreaterThan(150);
  });

  it('shifts thermochromic ink toward hotColor when warmed, diffuses/cools with advance_heat, and resets on clear_heat', async () => {
    const c = new PaintEditorController({ width: 64, height: 64, paper: 'smooth' });
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));

    await reg.callTool('paint_stroke', {
      brushId: 'thermo-ink',
      seed: 12,
      points: [
        { x: 12, y: 32, pressure: 1 },
        { x: 52, y: 32, pressure: 1 },
      ],
    });

    const coldPx = pixelAt(c.compositePixels(), 32, 32);
    // Cold thermo-ink is deep indigo (#1e2a78): blue > red.
    expect(coldPx[2]).toBeGreaterThan(coldPx[0]);

    // Warm the centre of the stroke.
    const heatRes = await reg.callTool('paint_heat', {
      points: [{ x: 32, y: 32 }],
      radius: 20,
      temperature: 1,
    });
    expect(heatRes.isError).toBeFalsy();
    const heatData = heatRes.structuredContent as { max: number; hotCells: number };
    expect(heatData.max).toBeGreaterThan(0.8);
    expect(heatData.hotCells).toBeGreaterThan(0);

    const hotPx = pixelAt(c.compositePixels(), 32, 32);
    // Hot thermo-ink shifts to orange (#ff7a18): red > blue, while far end (x=14) stays cold.
    expect(hotPx[0]).toBeGreaterThan(200);
    expect(hotPx[0]).toBeGreaterThan(hotPx[2]);
    const farColdPx = pixelAt(c.compositePixels(), 14, 32);
    expect(farColdPx[2]).toBeGreaterThan(farColdPx[0]);

    // Sample heat at warmed and cold points.
    const sampleRes = await reg.callTool('get_heat', {
      points: [
        { x: 32, y: 32 },
        { x: 4, y: 4 },
      ],
    });
    expect(sampleRes.isError).toBeFalsy();
    const samples = (sampleRes.structuredContent as { samples: Array<{ temperature: number }>; thermochromicLayerIds: string[] }).samples;
    expect(samples[0].temperature).toBeGreaterThan(0.7);
    expect(samples[1].temperature).toBe(0);

    // Advance heat: peak cools down while spreading outward.
    const advRes = await reg.callTool('advance_heat', { steps: 12 });
    expect(advRes.isError).toBeFalsy();
    expect((advRes.structuredContent as { max: number }).max).toBeLessThan(heatData.max);

    // Clear heat: returns to cold colour in one undoable step.
    const clearRes = await reg.callTool('clear_heat', {});
    expect(clearRes.isError).toBeFalsy();
    expect((clearRes.structuredContent as { cleared: boolean }).cleared).toBe(true);
    expect(pixelAt(c.compositePixels(), 32, 32)).toEqual(coldPx);

    // Undo brings the heat back.
    c.undo();
    expect(c.getHeat().max).toBeGreaterThan(0);
  });

  it('dries wet paint under hot tiles when paint_heat warms the canvas', async () => {
    const c = new PaintEditorController({ width: 64, height: 64, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));

    await reg.callTool('paint_stroke', {
      brushId: 'watercolor-round',
      color: '#2060c0',
      seed: 5,
      points: [
        { x: 20, y: 32, pressure: 0.8 },
        { x: 44, y: 32, pressure: 0.8 },
      ],
    });
    expect(c.wetState().wet).toBe(true);

    const heatRes = await reg.callTool('paint_heat', {
      points: [{ x: 32, y: 32 }],
      radius: 120,
      temperature: 1,
    });
    expect(heatRes.isError).toBeFalsy();
    const dried = (heatRes.structuredContent as { dried: Array<{ layerId: string }> }).dried;
    expect(dried.length).toBeGreaterThan(0);
    expect(c.wetState().wet).toBe(false);
    c.dispose();
  });

  it('preserves fluor, thermo, heat and uvLight across duplicate, merge down, extendCanvas, and JSON round-trip', () => {
    const c = new PaintEditorController({ width: 64, height: 64, paper: 'smooth' });
    c.paintStroke({
      brushId: 'uv-marker',
      color: '#22d3ee',
      seed: 1,
      points: [
        { x: 16, y: 20, pressure: 1 },
        { x: 48, y: 20, pressure: 1 },
      ],
    });
    c.paintStroke({
      brushId: 'thermo-ink',
      color: '#1e3a8a',
      seed: 2,
      points: [
        { x: 16, y: 40, pressure: 1 },
        { x: 48, y: 40, pressure: 1 },
      ],
    });
    c.setUvLight({ on: true, strength: 1.5, ambient: 0.12 });
    c.paintHeat({ points: [{ x: 32, y: 40 }], radius: 18, temperature: 1 });

    // Duplicate and merge down preserve fluor and thermo channels.
    const dup = c.duplicateLayer(c.doc.activeLayerId!);
    expect(c.fluorescentLayerIds()).toContain(dup.id);
    expect(c.thermochromicLayerIds()).toContain(dup.id);
    c.mergeDown(dup.id);
    expect(c.fluorescentLayerIds()).toHaveLength(1);
    expect(c.thermochromicLayerIds()).toHaveLength(1);

    // JSON save and load round-trip.
    const beforePixels = c.compositePixels();
    const saved = c.toJSON();
    const c2 = new PaintEditorController({ width: 32, height: 32 });
    expect(c2.loadJSON(saved)).toEqual([]);
    expect(c2.getUvLight()).toEqual({ on: true, strength: 1.5, ambient: 0.12 });
    expect(c2.getHeat().max).toBeGreaterThan(0.7);
    expect(c2.compositePixels().data).toEqual(beforePixels.data);

    // extendCanvas shifts heat and keeps layer-space fluor/thermo aligned.
    c.extendCanvas({ left: 16, top: 16 });
    const shifted = c.getHeat([{ x: 32 + 16, y: 40 + 16 }]);
    expect(shifted.samples?.[0]?.temperature).toBeGreaterThan(0.7);
  });

  it('validates arguments and refuses smart inks on stroke layers with actionable errors', async () => {
    const c = new PaintEditorController({ width: 64, height: 64 });
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));

    const badUv = await reg.callTool('set_uv_light', { strength: 5 });
    expect(badUv.isError).toBe(true);

    const badHeat = await reg.callTool('paint_heat', { points: [], radius: 20 });
    expect(badHeat.isError).toBe(true);

    c.addLayer({ type: 'strokes', name: 'Strokes' });
    const strokeLayerRefusal = await reg.callTool('paint_stroke', {
      brushId: 'uv-marker',
      points: [
        { x: 10, y: 10 },
        { x: 30, y: 10 },
      ],
    });
    expect(strokeLayerRefusal.isError).toBe(true);
    expect(JSON.stringify(strokeLayerRefusal.content)).toContain('UV-fluorescent');
  });

  it('paints visible day-glo fluorescent acrylic, marker, spray and bristle presets in daylight and under UV', async () => {
    const c = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
    const reg = new ToolRegistry({ validateArguments: true });
    reg.register(createPaintEditorToolProvider(c, { namespace: '' }));

    const blank = c.compositePixels();
    const paperPx = pixelAt(blank, 48, 20);

    // 1. Thick fluorescent-acrylic lays visible hot-pink pigment + relief in daylight and glows under UV.
    await reg.callTool('set_brush', { id: 'fluorescent-acrylic' });
    const acrylicRes = await reg.callTool('paint_stroke', {
      seed: 1,
      points: [
        { x: 16, y: 20, pressure: 1 },
        { x: 80, y: 20, pressure: 1 },
      ],
    });
    expect(acrylicRes.isError).toBeFalsy();
    expect(c.fluorescentLayerIds()).toHaveLength(1);
    const layerId = c.doc.activeLayerId!;
    expect(c.doc.thick?.[layerId]).toBeTruthy();

    const acrylicDay = pixelAt(c.compositePixels(), 48, 20);
    expect(acrylicDay[0]).toBeGreaterThan(200);
    expect(acrylicDay[2]).toBeGreaterThan(100);
    expect(acrylicDay[1]).toBeLessThan(acrylicDay[0] - 80);

    await reg.callTool('set_uv_light', { on: true, strength: 1.2, ambient: 0.1 });
    const acrylicUv = pixelAt(c.compositePixels(), 48, 20);
    const cornerUv = pixelAt(c.compositePixels(), 2, 2);
    const haloUv = pixelAt(c.compositePixels(), 48, 4);
    expect(acrylicUv[0]).toBeGreaterThan(180);
    expect(haloUv[0]).toBeGreaterThan(cornerUv[0]);

    // 2. Marker, spray and bristle presets all lay visible daylight pigment and record UV fluorescence.
    const cases: Array<{ brushId: string; y: number; points: Array<{ x: number; y: number; pressure: number }> }> = [
      {
        brushId: 'fluorescent-marker',
        y: 44,
        points: [
          { x: 16, y: 44, pressure: 1 },
          { x: 80, y: 44, pressure: 1 },
        ],
      },
      {
        brushId: 'fluorescent-spray',
        y: 64,
        points: [
          { x: 18, y: 64, pressure: 1 },
          { x: 34, y: 64, pressure: 1 },
          { x: 50, y: 64, pressure: 1 },
          { x: 66, y: 64, pressure: 1 },
          { x: 78, y: 64, pressure: 1 },
        ],
      },
      {
        brushId: 'fluorescent-bristle',
        y: 82,
        points: [
          { x: 16, y: 82, pressure: 1 },
          { x: 80, y: 82, pressure: 1 },
        ],
      },
    ];

    for (const { brushId, y, points } of cases) {
      await reg.callTool('set_uv_light', { on: false });
      await reg.callTool('set_brush', { id: brushId });
      const before = c.compositePixels();
      const res = await reg.callTool('paint_stroke', { seed: 5, points });
      expect(res.isError, brushId).toBeFalsy();
      const afterDay = c.compositePixels();
      let changedDay = 0;
      for (let x = 16; x <= 80; x++) {
        for (let dy = -12; dy <= 12; dy++) {
          const py = y + dy;
          if (py < 0 || py >= 96) continue;
          const a = pixelAt(before, x, py);
          const b = pixelAt(afterDay, x, py);
          if (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]) > 30) changedDay++;
        }
      }
      expect(changedDay, `${brushId} visible in daylight`).toBeGreaterThan(20);

      await reg.callTool('set_uv_light', { on: true, strength: 1.2, ambient: 0.1 });
      const uv = c.compositePixels();
      let brightestUv = 0;
      for (let x = 16; x <= 80; x++) {
        for (let dy = -12; dy <= 12; dy++) {
          const py = y + dy;
          if (py < 0 || py >= 96) continue;
          const p = pixelAt(uv, x, py);
          brightestUv = Math.max(brightestUv, p[0], p[1], p[2]);
        }
      }
      expect(brightestUv, `${brushId} glows under UV`).toBeGreaterThan(Math.max(paperPx[0], paperPx[1], paperPx[2]) * 0.6);
    }
  });

  it('keeps every thermochromic stroke on a layer, so heat turns them all, painted at once or live', () => {
    // Strokes 300 px apart sit in different 256 px tiles: a new stroke must not drop the earlier ones' tiles.
    const W = 800;
    const c = new PaintEditorController({ width: W, height: 120, paper: 'smooth' });
    const xs = [40, 340, 640];
    const line = (x0: number) => [0, 1, 2, 3, 4].map((i) => ({ x: x0 + i * 15, y: 60, pressure: 1 }));
    c.paintStroke({ brushId: 'thermo-ink', seed: 1, points: line(xs[0]) });
    c.paintStroke({ brushId: 'thermo-ink', seed: 2, points: line(xs[1]) });
    const s = c.beginStroke({ brushId: 'thermo-ink', seed: 3, start: line(xs[2])[0] });
    s.push(line(xs[2]).slice(1));
    s.end();
    expect(c.thermochromicLayerIds()).toHaveLength(1);
    c.paintHeat({ points: xs.map((x) => ({ x: x + 30, y: 60 })), radius: 60, temperature: 1 });
    for (const x of xs) {
      const px = pixelAt(c.compositePixels(), x + 30, 60);
      // Hot thermo-ink is orange (#ff7a18): red well over blue.
      expect(px[0], `stroke at x=${x}`).toBeGreaterThan(200);
      expect(px[0]).toBeGreaterThan(px[2]);
    }
  });
});
