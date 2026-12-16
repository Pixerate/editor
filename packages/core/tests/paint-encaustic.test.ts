import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { MAX_WAX_PASSES, meltWax, WAX_COVER_HEIGHT, waxBytes, waxDripBead, waxDripHash, waxDripLane, waxMeltOf, waxRunFloor, waxTilt } from '../src/paint-editor/wax';
import { emptyThickChannels, type ThickChannels } from '../src/paint-editor/thick';
import { puffThresholdByte } from '../src/paint-editor/puff';
import { createHeatField } from '../src/paint-editor/heat';
import { engineChanges } from '../src/paint-editor/brush-library';
import { normalizePaintBrush } from '../src/paint-editor/brushes';
import { brushSpecialtyGuides } from '../src/paint-editor/specialty-guides';
import { BRUSH_HOST_PROFILES, createBrushLibrary, createBrushLibraryToolProvider, resolveBrush, BRUSH_PRESETS } from '../src/brushes';
import { normalizeBrushSpec } from '../src/brushes/normalize';
import { ToolRegistry } from '../src/tools/registry';
import { readPixel, readRegion, TiledSurface, writeRegion } from '../src/raster/surface';

const W = 200;
const H = 120;
const editor = () => new PaintEditorController({ width: W, height: H, paper: 'smooth', wet: { kernel: 'wasm', threads: 0, gpu: 'off' } });
/** A wavy vertical band of wax at `x`, laid as three overlapping strokes so its relief is ridged. */
const waxBand = (c: PaintEditorController, x: number, color: string, encaustic: Record<string, unknown> = {}, brushId = 'encaustic-wax') => {
  for (let r = 0; r < 3; r++) {
    c.paintStroke({ brushId, brush: { encaustic }, color, seed: 11 + r, points: Array.from({ length: 16 }, (_, i) => ({ x: x + r * 6 + Math.sin(i) * 3, y: 15 + i * 6, pressure: 1 })) });
  }
};
const ch = (c: PaintEditorController) => c.document.thick![c.document.activeLayerId!];
const surface = (c: PaintEditorController) => (c.document.layers.find((l) => l.id === c.document.activeLayerId) as { surface: TiledSurface }).surface;
const heatAt = (c: PaintEditorController, x: number, temperature = 1, radius = 40) => c.paintHeat({ points: [{ x, y: 60 }], radius, temperature });
/** How rough the relief is over a rectangle: mean absolute difference between horizontal neighbours. */
const roughness = (h: TiledSurface, x: number, y: number, w: number, hh: number) => {
  const d = readRegion(h, { x, y, width: w, height: hh });
  let s = 0;
  for (let j = 0; j < hh; j++) for (let i = 1; i < w; i++) s += Math.abs(d[j * w + i] - d[j * w + i - 1]);
  return s / (hh * (w - 1));
};

describe('encaustic wax', () => {
  it('lays wax with the paint: amount, melt point, flow and blend per pixel', () => {
    const c = editor();
    waxBand(c, 90, '#c2410c', { melt: 0.3, flow: 0.8, blend: 0.2 });
    const wax = ch(c).wax!;
    const px = readPixel(wax, 96, 60);
    expect(px[0]).toBeGreaterThan(200);
    expect([px[1], px[2], px[3]]).toEqual(waxBytes({ melt: 0.3, flow: 0.8, blend: 0.2 }));
    expect(px[1]).toBe(puffThresholdByte(0.3));
    expect(waxMeltOf(px[1])).toBeCloseTo(0.3, 2);
  });

  it('melts where the heat passes its melt point: smoother, glossier, one undo step', () => {
    const c = editor();
    waxBand(c, 90, '#0f766e');
    const before = ch(c);
    const rough = roughness(before.height, 88, 40, 24, 40);
    const r = heatAt(c, 100);
    expect(r.melted).toEqual([expect.objectContaining({ layerId: c.document.activeLayerId })]);
    expect(r.melted[0].pixels).toBeGreaterThan(200);
    const after = ch(c);
    expect(roughness(after.height, 88, 40, 24, 40)).toBeLessThan(rough * 0.6);
    expect(readPixel(after.material, 98, 60)[0]).toBeGreaterThan(readPixel(before.material, 98, 60)[0]);
    // Nothing is spent: every wax pixel is still wax, there to melt again.
    const was = readRegion(before.wax!, { x: 0, y: 0, width: W, height: H });
    const now = readRegion(after.wax!, { x: 0, y: 0, width: W, height: H });
    for (let i = 0; i < was.length; i += 4) if (was[i] > 0) expect(now[i]).toBe(was[i]);
    c.undo();
    expect(ch(c).height).toBe(before.height);
  });

  it('stays set below its melt point, and keeps its volume as it flows', () => {
    const c = editor();
    waxBand(c, 90, '#1e3a8a', { melt: 0.8 });
    expect(heatAt(c, 100, 0.6).melted).toEqual([]);
    const field = createHeatField(W, H);
    field.cells.fill(1);
    field.max = 1;
    const ch0 = ch(c);
    const m = meltWax(surface(c), ch0, { x: 0, y: 0 }, field, MAX_WAX_PASSES)!;
    const sum = (h: TiledSurface) => readRegion(h, m.bounds).reduce((a, v) => a + v, 0);
    // Rounding each pixel moves the total by at most half a level per pixel.
    expect(Math.abs(sum(m.thick.height) - sum(ch0.height))).toBeLessThan(m.pixels * 0.5);
  });

  it('blends neighbouring colours where both are molten, and leaves paint the wax does not reach alone', () => {
    const c = editor();
    waxBand(c, 70, '#ff0000', { blend: 1, flow: 1 });
    waxBand(c, 88, '#0000ff', { blend: 1, flow: 1 });
    // Ordinary thick paint right beside the wax.
    c.paintStroke({ brushId: 'impasto-brush', color: '#00ff00', seed: 5, points: Array.from({ length: 16 }, (_, i) => ({ x: 130, y: 15 + i * 6, pressure: 1 })) });
    const greenBefore = readPixel(surface(c), 130, 60);
    const heightBefore = readPixel(ch(c).height, 130, 60)[0];
    // Pixels where red and blue have run together, across the bands' rows.
    const mixedCount = () => {
      const d = readRegion(surface(c), { x: 60, y: 30, width: 60, height: 60 });
      let n = 0;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 0 && d[i] > 60 && d[i + 2] > 60) n++;
      return n;
    };
    const before = mixedCount();
    c.paintHeat({ points: [{ x: 100, y: 60 }], radius: 70 });
    c.advanceHeat(10);
    expect(mixedCount()).toBeGreaterThan(before + 50);
    expect(readPixel(surface(c), 130, 60)).toEqual(greenBefore);
    expect(readPixel(ch(c).height, 130, 60)[0]).toBe(heightBefore);
  });

  it('sets as it cools and melts again when reheated; time passing is not an undo step', () => {
    const c = editor();
    waxBand(c, 90, '#c2410c');
    heatAt(c, 100);
    const molten = c.advanceHeat(4);
    expect(molten.melted.length).toBe(1);
    c.clearHeat();
    expect(c.advanceHeat(4).melted).toEqual([]);
    const set = ch(c).height;
    expect(heatAt(c, 100).melted.length).toBe(1);
    expect(ch(c).height).not.toBe(set);
  });

  it('is saved with the document, moves with the layer, and the eraser takes it away', () => {
    const c = editor();
    waxBand(c, 90, '#c2410c');
    const restored = editor();
    expect(restored.loadJSON(JSON.parse(JSON.stringify(c.toJSON())))).toEqual([]);
    expect(readPixel(ch(restored).wax!, 96, 60)).toEqual(readPixel(ch(c).wax!, 96, 60));
    heatAt(c, 100);
    heatAt(restored, 100);
    expect(restored.compositePixels().data).toEqual(c.compositePixels().data);
    const e = editor();
    waxBand(e, 90, '#c2410c');
    e.paintStroke({ points: Array.from({ length: 16 }, (_, i) => ({ x: 98, y: 10 + i * 7 })), brushId: 'eraser-hard', brush: { tip: { size: 70 } } });
    expect(heatAt(e, 100).melted).toEqual([]);
  });

  it('leaves locked layers alone', () => {
    const c = editor();
    waxBand(c, 90, '#c2410c');
    c.updateLayer(c.document.activeLayerId!, { locks: { pixels: true } });
    expect(heatAt(c, 100).melted).toEqual([]);
  });
});

describe('molten wax runs out of its stroke', () => {
  const all = { x: 0, y: 0, width: W, height: H };
  /** One straight vertical stroke of a wax preset at x = 100. */
  const waxLine = (brushId: string, tilt?: number) => {
    const c = editor();
    c.paintStroke({ brushId, color: '#c2410c', seed: 3, points: Array.from({ length: 12 }, (_, i) => ({ x: 100, y: 30 + i * 5, pressure: 1 })) });
    if (tilt !== undefined) c.setCanvasTilt({ angle: 60, direction: tilt });
    return c;
  };
  /** Heats the middle of the canvas and keeps it hot for a while: what a wax painter does with a heat gun. */
  const heatLong = (c: PaintEditorController) => {
    const first = c.paintHeat({ points: [{ x: 100, y: 57 }], radius: 60 });
    for (let i = 0; i < 3; i++) c.advanceHeat(10);
    return first;
  };
  const waxPixels = (c: PaintEditorController) => {
    const d = readRegion(ch(c).wax!, all);
    const out: number[] = [];
    for (let p = 0; p < W * H; p++) if (d[p * 4] > 0) out.push(p);
    return out;
  };
  const volume = (c: PaintEditorController) => readRegion(ch(c).height, all).reduce((a, v) => a + v, 0);
  /** Height-weighted mean x of the relief. */
  const centreX = (c: PaintEditorController) => {
    const d = readRegion(ch(c).height, all);
    let s = 0;
    let m = 0;
    for (let p = 0; p < W * H; p++) {
      s += d[p] * (p % W);
      m += d[p];
    }
    return s / m;
  };

  it('runs onto bare paper past its stroke, carrying its colour, height and settings there as new wax', () => {
    const c = waxLine('encaustic-wax');
    const before = new Set(waxPixels(c));
    const r = heatLong(c);
    expect(r.melted[0].ran).toBeGreaterThan(20);
    const ran = waxPixels(c).filter((p) => !before.has(p));
    expect(ran.length).toBeGreaterThan(100);
    const wax = readRegion(ch(c).wax!, all);
    const height = readRegion(ch(c).height, all);
    const color = readRegion(surface(c), all);
    const bytes = waxBytes({ melt: 0.4, flow: 0.6, blend: 0.5 });
    expect(ran.filter((p) => height[p] >= 4).length).toBeGreaterThan(50);
    for (const p of ran) {
      expect([wax[p * 4 + 1], wax[p * 4 + 2], wax[p * 4 + 3]]).toEqual(bytes);
      if (height[p] < 4) continue;
      // The wax's own orange, over what was bare paper.
      expect(color[p * 4 + 3]).toBeGreaterThan(0);
      expect(color[p * 4]).toBeGreaterThan(color[p * 4 + 2] + 60);
    }
    // The new wax melts, sets and reheats like the rest.
    c.clearHeat();
    const set = ch(c).height;
    expect(c.paintHeat({ points: [{ x: 100, y: 57 }], radius: 60 }).melted[0].pixels).toBeGreaterThan(before.size);
    expect(ch(c).height).not.toBe(set);
  });

  it('runs onto ordinary paint beside it, hiding it where it is thick and glazing it where it is thin', () => {
    const size = 48;
    const field = createHeatField(size, size);
    field.cells.fill(1);
    field.max = 1;
    const rect = { x: 0, y: 0, width: size, height: size };
    const fill = (channels: 1 | 4, at: (x: number, y: number) => number[]) => {
      const d = new Uint8ClampedArray(size * size * channels);
      for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) d.set(at(x, y), (y * size + x) * channels);
      return writeRegion(new TiledSurface(channels, new Map(), 0), rect, d);
    };
    const inWax = (x: number, y: number) => x >= 20 && x < 28 && y >= 20 && y < 28;
    // A block of red wax on a field of flat green paint.
    const color = fill(4, (x, y) => (inWax(x, y) ? [255, 0, 0, 255] : [0, 200, 0, 255]));
    const thick: ThickChannels = { ...emptyThickChannels(), height: fill(1, (x, y) => [inWax(x, y) ? 120 : 0]), wax: fill(4, (x, y) => (inWax(x, y) ? [255, ...waxBytes({ melt: 0.4, flow: 0.9, blend: 0.5 })] : [0, 0, 0, 0])) };
    const m = meltWax(color, thick, { x: 0, y: 0 }, field, MAX_WAX_PASSES)!;
    expect(m.ran).toBeGreaterThan(50);
    const near = readPixel(m.color, 28, 24);
    const edge = readPixel(m.thick.height, 28, 24)[0];
    expect(readPixel(m.thick.wax!, 28, 24)[0]).toBe(255);
    expect(near[0]).toBeGreaterThan(near[1]);
    expect(edge).toBeGreaterThan(0);
    // Paint the wax did not reach is left alone.
    expect(readPixel(m.color, 2, 2)).toEqual([0, 200, 0, 255]);
    expect(readPixel(m.thick.height, 2, 2)[0]).toBe(0);
  });

  it('keeps its volume as it spreads, so the stroke thins', () => {
    const c = waxLine('wax-glaze');
    const v0 = volume(c);
    const area0 = waxPixels(c).length;
    const core0 = readPixel(ch(c).height, 100, 57)[0];
    heatLong(c);
    expect(waxPixels(c).length).toBeGreaterThan(area0 + 100);
    expect(Math.abs(volume(c) - v0)).toBeLessThan(waxPixels(c).length * 0.5);
    expect(readPixel(ch(c).height, 100, 57)[0]).toBeLessThan(core0);
  });

  it('runs further the runnier the wax: Wax glaze, then Encaustic wax, then Beeswax impasto', () => {
    const ran = (id: string) => {
      const c = waxLine(id);
      const before = waxPixels(c).length;
      heatLong(c);
      return waxPixels(c).length - before;
    };
    const glaze = ran('wax-glaze');
    const wax = ran('encaustic-wax');
    const beeswax = ran('beeswax-impasto');
    expect(glaze).toBeGreaterThan(wax * 1.5);
    expect(wax).toBeGreaterThan(beeswax * 2);
    expect(beeswax).toBeGreaterThan(0);
    // The floor it stops at: runny wax spreads thin, stiff wax stops thick.
    expect(waxRunFloor(Math.round(0.9 * 255))).toBeLessThan(waxRunFloor(Math.round(0.6 * 255)));
    expect(waxRunFloor(Math.round(0.3 * 255))).toBeGreaterThan(50);
  });

  it('runs downhill on a tilted canvas', () => {
    const flat = waxLine('wax-glaze');
    const left = waxLine('wax-glaze', 90);
    const right = waxLine('wax-glaze', 270);
    expect(waxTilt({ angle: 60, direction: 90 })!.x).toBeLessThan(-0.8);
    heatLong(flat);
    heatLong(left);
    heatLong(right);
    expect(centreX(left)).toBeLessThan(centreX(flat) - 1);
    expect(centreX(right)).toBeGreaterThan(centreX(flat) + 1);
    const xs = (c: PaintEditorController) => waxPixels(c).map((p) => p % W);
    expect(Math.min(...xs(left))).toBeLessThan(Math.min(...xs(flat)));
    expect(Math.max(...xs(right))).toBeGreaterThan(Math.max(...xs(flat)));
  });

  it('stops when it cools: below its melt point, and at once after clear_heat', () => {
    const c = waxLine('wax-glaze');
    expect(heatLong(c).melted[0].ran).toBeGreaterThan(0);
    c.clearHeat();
    const set = ch(c);
    expect(c.advanceHeat(10).melted).toEqual([]);
    expect(ch(c)).toBe(set);
    // Warm, but not past its melt point: it stays where it set.
    expect(c.paintHeat({ points: [{ x: 100, y: 57 }], radius: 60, temperature: 0.2 }).melted).toEqual([]);
    expect(ch(c).wax).toBe(set.wax);
    expect(ch(c).height).toBe(set.height);
  });

  it('stops spreading once it is down to its floor, instead of creeping forever', () => {
    const size = 96;
    const field = createHeatField(size, size);
    field.cells.fill(1);
    field.max = 1;
    const rect = { x: 0, y: 0, width: size, height: size };
    const inWax = (x: number, y: number) => x >= 44 && x < 52 && y >= 44 && y < 52;
    const d4 = new Uint8ClampedArray(size * size * 4);
    const d1 = new Uint8ClampedArray(size * size);
    const w4 = new Uint8ClampedArray(size * size * 4);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        if (!inWax(x, y)) continue;
        const p = y * size + x;
        d4.set([200, 40, 40, 255], p * 4);
        d1[p] = 60;
        w4.set([255, ...waxBytes({ melt: 0.4, flow: 1, blend: 0.5 })], p * 4);
      }
    }
    let color = writeRegion(new TiledSurface(4, new Map(), 0), rect, d4);
    let thick: ThickChannels = { ...emptyThickChannels(), height: writeRegion(new TiledSurface(1, new Map(), 0), rect, d1), wax: writeRegion(new TiledSurface(4, new Map(), 0), rect, w4) };
    const area = () => readRegion(thick.wax!, rect).filter((_, i) => i % 4 === 0 && _ > 0).length;
    const run = (calls: number) => {
      for (let i = 0; i < calls; i++) {
        const m = meltWax(color, thick, { x: 0, y: 0 }, field, MAX_WAX_PASSES)!;
        color = m.color;
        thick = m.thick;
      }
    };
    run(60);
    const a1 = area();
    run(60);
    expect(area()).toBe(a1);
    expect(a1).toBeGreaterThan(64);
    // 64 pixels of 60 levels can cover at most 64 * 60 / floor pixels.
    // Spread out, it is on average no thinner than half its floor (the very edge is thinner).
    expect((64 * 60) / a1).toBeGreaterThan(waxRunFloor(255) / 2);
    expect(Math.abs(readRegion(thick.height, rect).reduce((a, v) => a + v, 0) - 64 * 60)).toBeLessThan(a1 * 0.5);
  });
});

describe('molten wax drips down a tilted canvas', () => {
  const DW = 240;
  const DH = 200;
  const all = { x: 0, y: 0, width: DW, height: DH };
  const tiltedEditor = (brushId = 'encaustic-wax', brush: Record<string, unknown> = { encaustic: { flow: 1 }, impasto: { thickness: 1 } }, tilt: { angle: number; direction: number } | null = { angle: 90, direction: 0 }) => {
    const c = new PaintEditorController({ width: DW, height: DH, paper: 'smooth', wet: { kernel: 'wasm', threads: 0, gpu: 'off' } });
    // A horizontal band of wax across the top.
    c.paintStroke({ brushId, brush: brush as never, color: '#c2410c', seed: 3, points: Array.from({ length: 41 }, (_, i) => ({ x: 20 + i * 5, y: 40, pressure: 1 })) });
    if (tilt) c.setCanvasTilt(tilt);
    return c;
  };
  /** Keeps the band and the canvas below it hot for `calls` calls, as a painter holding a heat gun on it does. */
  const holdHeat = (c: PaintEditorController, calls: number, radius = 100, y = 100) => {
    for (let i = 0; i < calls; i++) {
      c.paintHeat({ points: [{ x: 20, y }, { x: 220, y }], radius });
      c.advanceHeat(10);
    }
  };
  const read = (c: PaintEditorController) => ({ wax: readRegion(ch(c).wax!, all), height: readRegion(ch(c).height, all), color: readRegion(surface(c), all) });
  /** The lowest row with any wax, and with opaque wax (thick enough to hide the paper, with its colour on). */
  const reach = (c: PaintEditorController) => {
    const { wax, height, color } = read(c);
    let any = 0;
    let opaque = 0;
    for (let p = 0; p < DW * DH; p++) {
      if (!wax[p * 4]) continue;
      const y = Math.floor(p / DW);
      any = Math.max(any, y);
      if (height[p] >= WAX_COVER_HEIGHT && color[p * 4 + 3] > 200) opaque = Math.max(opaque, y);
    }
    return { any, opaque };
  };
  const bottomOf = (c: PaintEditorController) => reach(c).any;
  const volume = (c: PaintEditorController) => readRegion(ch(c).height, all).reduce((a, v) => a + v, 0);
  const waxCount = (c: PaintEditorController) => readRegion(ch(c).wax!, all).filter((v, i) => i % 4 === 0 && v > 0).length;

  it('gathers into a few opaque drips that run well past the stroke, with a bead at the head', () => {
    const c = tiltedEditor();
    const start = bottomOf(c);
    holdHeat(c, 8);
    const { any, opaque } = reach(c);
    // Opaque all the way down: the drips run at least 60 px past the stroke and stay thick and coloured.
    expect(opaque).toBeGreaterThan(start + 60);
    expect(any - opaque).toBeLessThanOrEqual(2);
    // Drips, not a sheet: 40 px below the stroke, opaque wax covers only a few narrow lanes.
    const row = start + 40;
    const { wax, height, color } = read(c);
    const runs: number[] = [];
    let run = 0;
    for (let x = 0; x < DW; x++) {
      const p = row * DW + x;
      if (wax[p * 4] && height[p] >= WAX_COVER_HEIGHT) run++;
      else if (run) (runs.push(run), (run = 0));
    }
    expect(runs.length).toBeGreaterThanOrEqual(2);
    expect(runs.length).toBeLessThanOrEqual(8);
    for (const r of runs) expect(r).toBeLessThanOrEqual(10);
    // The wax's own orange, hiding the white paper.
    for (let x = 0; x < DW; x++) {
      const p = row * DW + x;
      if (!wax[p * 4] || height[p] < WAX_COVER_HEIGHT) continue;
      expect(color[p * 4 + 3]).toBeGreaterThan(200);
      expect(color[p * 4]).toBeGreaterThan(color[p * 4 + 2] + 100);
    }
    // Each drip ends in a bead thicker than the trail it leaves.
    for (let x = 0; x < DW; x++) {
      let head = -1;
      for (let y = row; y < DH; y++) if (wax[(y * DW + x) * 4]) head = y;
      if (head < row + 10 || height[row * DW + x] < WAX_COVER_HEIGHT) continue;
      let bead = 0;
      for (let y = head - 6; y <= head; y++) bead = Math.max(bead, height[y * DW + x]);
      expect(bead).toBeGreaterThanOrEqual(WAX_COVER_HEIGHT);
    }
  });

  it('is seeded: the same canvas and heat drip the same way every time', () => {
    const a = tiltedEditor();
    const b = tiltedEditor();
    holdHeat(a, 4);
    holdHeat(b, 4);
    expect(read(a)).toEqual(read(b));
    expect(a.compositePixels().data).toEqual(b.compositePixels().data);
    // Lanes are fixed in the document by the tilt, and the hash is plain 32-bit integer arithmetic.
    const tilt = waxTilt({ angle: 90, direction: 0 })!;
    expect(waxDripLane(tilt, 37, 5)).toEqual(waxDripLane(tilt, 37, 150));
    expect(waxDripHash(-7, 3)).toBeGreaterThanOrEqual(0);
    expect(waxDripHash(-7, 3)).toBeLessThan(1);
    expect(waxDripHash(12345, 6)).toBe(waxDripHash(12345, 6));
    expect(waxDripLane(waxTilt({ angle: 0, direction: 0 }) ?? { x: 0, y: 0 }, 10, 10)).toBeNull();
  });

  it('keeps its volume as it drips', () => {
    const c = tiltedEditor();
    const v0 = volume(c);
    holdHeat(c, 6);
    expect(bottomOf(c)).toBeGreaterThan(100);
    // Rounding each pixel to a whole level moves the total by at most half a level per wax pixel.
    expect(Math.abs(volume(c) - v0)).toBeLessThan(waxCount(c) * 0.5);
  });

  it('runs further the runnier the wax: Wax glaze, then Encaustic wax, then Beeswax impasto, which barely moves', () => {
    const travel = (id: string) => {
      const c = tiltedEditor(id, {});
      const start = bottomOf(c);
      holdHeat(c, 9);
      return bottomOf(c) - start;
    };
    const glaze = travel('wax-glaze');
    const wax = travel('encaustic-wax');
    const beeswax = travel('beeswax-impasto');
    expect(glaze).toBeGreaterThan(wax);
    expect(wax).toBeGreaterThan(40);
    expect(beeswax).toBeLessThan(wax / 3);
    expect(beeswax).toBeLessThan(15);
    // Stiff wax needs a much fuller head to drip than runny wax, and gentle tilts more than steep ones.
    const lane = { d: 0, stick: 1 };
    expect(waxDripBead(Math.round(0.3 * 255), 1, lane)).toBeGreaterThan(waxDripBead(255, 1, lane) * 2);
    expect(waxDripBead(255, 0.5, lane)).toBe(waxDripBead(255, 1, lane) * 2);
  });

  it('stops where the canvas is too cool to melt it, and runs on when the heat follows', () => {
    // Heat only a band around the stroke: the drips set at its edge.
    const c = tiltedEditor();
    const start = bottomOf(c);
    holdHeat(c, 10, 40, 40);
    const set = bottomOf(c);
    expect(set, `${start} ${set}`).toBeGreaterThan(start + 5);
    expect(set).toBeLessThan(start + 40);
    holdHeat(c, 3, 30, 40);
    expect(bottomOf(c)).toBeLessThanOrEqual(set + 1);
    // Cooled, it stays where it is.
    c.clearHeat();
    const cold = ch(c);
    expect(c.advanceHeat(10).melted).toEqual([]);
    expect(ch(c)).toBe(cold);
    // Heat brought down after the drips lets them keep going.
    holdHeat(c, 6, 60, 80);
    expect(bottomOf(c)).toBeGreaterThan(set + 20);
  });

  it('runs down whichever way the canvas tilts', () => {
    const left = tiltedEditor('encaustic-wax', { encaustic: { flow: 1 }, impasto: { thickness: 1 } }, { angle: 90, direction: 30 });
    holdHeat(left, 6);
    const { wax } = read(left);
    // Down and to the left (direction 30): the lowest wax is left of where the stroke ends.
    let low = -1;
    let lowX = 0;
    for (let p = 0; p < DW * DH; p++) if (wax[p * 4] && Math.floor(p / DW) > low) (low = Math.floor(p / DW)), (lowX = p % DW);
    expect(low).toBeGreaterThan(100);
    const lane = waxDripLane(waxTilt({ angle: 90, direction: 30 })!, lowX, low);
    expect(lane).not.toBeNull();
  });

  it('on a flat canvas spreads a little and levels, as before: no drips', () => {
    const c = tiltedEditor('encaustic-wax', { encaustic: { flow: 1 }, impasto: { thickness: 1 } }, null);
    const start = bottomOf(c);
    const top0 = Math.floor(readRegion(ch(c).wax!, all).findIndex((v, i) => i % 4 === 0 && v > 0) / 4 / DW);
    holdHeat(c, 6, 100, 40);
    const top1 = Math.floor(readRegion(ch(c).wax!, all).findIndex((v, i) => i % 4 === 0 && v > 0) / 4 / DW);
    const spreadDown = bottomOf(c) - start;
    const spreadUp = top0 - top1;
    expect(spreadDown).toBeLessThan(40);
    // Evenly, with no downhill: it spreads as far up as down.
    expect(spreadDown).toBeGreaterThan(0);
    expect(Math.abs(spreadDown - spreadUp), `${spreadDown} ${spreadUp}`).toBeLessThanOrEqual(3);
  });
});

describe('encaustic facet through the tools', () => {
  const call = async (reg: ToolRegistry, name: string, args: Record<string, unknown>) => {
    const r = await reg.callTool(name, args);
    return { error: r.isError ? (r.content[0] as { text: string }).text : null, data: r.structuredContent as Record<string, any> };
  };

  it('set_brush carries encaustic to the engine; paint_heat and advance_heat report what melted', async () => {
    const c = editor();
    const reg = new ToolRegistry();
    reg.register(createPaintEditorToolProvider(c));
    expect((await call(reg, 'set_brush', { id: 'paint-tube', encaustic: { melt: 0.3, flow: 0.9, blend: 0.4 } })).error).toBeNull();
    expect(c.getState().brush.encaustic).toEqual({ melt: 0.3, flow: 0.9, blend: 0.4 });
    expect((await call(reg, 'paint_stroke', { points: Array.from({ length: 20 }, (_, i) => ({ x: 40 + i * 6, y: 60 })), color: '#38bdf8', seed: 3 })).error).toBeNull();
    const heat = await call(reg, 'paint_heat', { points: [{ x: 100, y: 60 }], radius: 80 });
    expect(heat.error).toBeNull();
    expect(heat.data.melted).toEqual([expect.objectContaining({ layerId: c.document.activeLayerId, pixels: expect.any(Number) })]);
    expect(heat.data.melted[0].bounds.width).toBeGreaterThan(50);
    const step = await call(reg, 'advance_heat', { steps: 5 });
    expect(step.data.melted.length).toBe(1);
  });

  it('check_brush refuses encaustic outside the paint host; normalize drops it from tools and thin paint', async () => {
    const reg = new ToolRegistry();
    reg.register(createBrushLibraryToolProvider(createBrushLibrary(), { profile: BRUSH_HOST_PROFILES.paint }));
    const checked = await call(reg, 'check_brush', { id: 'encaustic-wax', host: 'canvas' });
    expect(checked.data.issues).toEqual(expect.arrayContaining([expect.objectContaining({ facet: 'encaustic' })]));
    const paint = await call(reg, 'check_brush', { id: 'encaustic-wax', host: 'paint' });
    expect(paint.data.issues.some((i: { facet: string }) => i.facet === 'encaustic')).toBe(false);
    const problems: string[] = [];
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'tool', tool: 'eraser', encaustic: {} }, problems).encaustic).toBeUndefined();
    expect(normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, encaustic: {} }, problems).encaustic).toBeUndefined();
    expect(problems.join(' ')).toMatch(/encaustic wax is thick paint/);
    const thick = normalizeBrushSpec({ id: 'p', name: 'P', kind: 'mark', tip: { shape: 'round' }, behaviour: { surface: 'thick' }, encaustic: { flow: 0.2 } }, []);
    expect(resolveBrush(thick).encaustic).toEqual({ melt: 0.4, flow: 0.2, blend: 0.5 });
    expect(resolveBrush(thick).family).toBe('reactive');
  });

  it('presets resolve to impasto wax brushes, and turning wax off is kept as a removal', () => {
    for (const id of ['encaustic-wax', 'wax-glaze', 'beeswax-impasto', 'wax-stick']) {
      const r = resolveBrush(BRUSH_PRESETS.find((p) => p.id === id)!);
      expect(r.engine).toBe('impasto');
      expect(r.encaustic).toBeDefined();
    }
    const base = normalizePaintBrush({ id: 'p', name: 'P', engine: 'impasto', encaustic: { flow: 0.5 } });
    const off = normalizePaintBrush({ id: 'p', name: 'P', engine: 'impasto' });
    expect(base.encaustic).toEqual({ melt: 0.4, flow: 0.5, blend: 0.5 });
    expect(engineChanges(base, off).encaustic).toBeNull();
  });

  it('the specialty guide offers heat, then letting it flow and cooling it', () => {
    const c = editor();
    c.setBrush({ id: 'encaustic-wax' });
    const cold = brushSpecialtyGuides(c.getState()).find((g) => g.kind === 'encaustic')!;
    expect(cold.ready).toBe(false);
    expect(cold.actions.map((a) => a.tool)).toEqual(['paint_heat']);
    c.paintHeat(cold.actions[0].arguments as never);
    const hot = brushSpecialtyGuides(c.getState()).find((g) => g.kind === 'encaustic')!;
    expect(hot.ready).toBe(true);
    expect(hot.actions.map((a) => a.tool)).toEqual(['paint_heat', 'advance_heat', 'clear_heat']);
  });
});
