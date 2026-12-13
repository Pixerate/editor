import { describe, expect, it } from 'vitest';
import { PaintEditorController, createPaintEditorToolProvider } from '../src/paint-editor';
import { MAX_PAPER_REGIONS, normalizePaperRegion, normalizePaperRegions, paperRegionMask, PaperRegionField, type PaperRegion } from '../src/paint-editor/paper';
import { wetPaperInput } from '../src/paint-editor/wet';
import { normalizePaper } from '../src/paint-editor/paper';
import { ToolRegistry } from '../src/tools/registry';
import { WetWorld } from '../src/paint';
import { P_SW, PLANE } from '../src/paint/wet/model';

const W = 320;
const H = 240;
const editor = (paper = 'cold-pressed') => new PaintEditorController({ width: W, height: H, paper, wet: { kernel: 'typescript', threads: 0, gpu: 'off' } });

function tools(c: PaintEditorController) {
  const reg = new ToolRegistry();
  reg.register(createPaintEditorToolProvider(c));
  return async (name: string, args: Record<string, unknown> = {}) => {
    const r = await reg.callTool(name, args);
    return { error: r.isError ? (r.content[0] as { text: string }).text : null, data: r.structuredContent as any };
  };
}

/** The share of a 1500 × 1500 area a region covers (mask > 0.5). */
function share(region: PaperRegion): number {
  let n = 0;
  let k = 0;
  for (let y = 0; y < 1500; y += 5)
    for (let x = 0; x < 1500; x += 5) {
      k++;
      if (paperRegionMask(region, x + 0.5, y + 0.5) > 0.5) n++;
    }
  return n / k;
}

describe('paper regions', () => {
  it('normalizes: clamps values, drops regions that set nothing, keeps at most four', () => {
    expect(normalizePaperRegion({ pattern: 'patches' })).toBeNull();
    expect(normalizePaperRegion({ absorption: 3, scale: 1, angle: 270, pattern: 'nope' })).toEqual({ pattern: 'patches', seed: 1, scale: 8, coverage: 0.4, softness: 0.25, angle: 90, absorption: 1 });
    expect(normalizePaperRegion({ color: '#ABCDEF' })?.color).toBe('#abcdef');
    const many = Array.from({ length: 6 }, (_, i) => ({ seed: i, depth: 0.1 }));
    expect(normalizePaperRegions([{}, ...many])).toHaveLength(MAX_PAPER_REGIONS);
  });

  it('masks are deterministic, in 0..1, and cover about the share asked for', () => {
    for (const pattern of ['patches', 'bands', 'speckle'] as const) {
      const r: PaperRegion = { pattern, seed: 4, scale: pattern === 'speckle' ? 40 : 50, coverage: 0.5, softness: 0.2, angle: 30, absorption: 0 };
      expect(paperRegionMask(r, 123.5, 45.5)).toBe(paperRegionMask({ ...r }, 123.5, 45.5));
      for (const [x, y] of [[0, 0], [17, 300], [599, 12]]) {
        const m = paperRegionMask(r, x, y);
        expect(m).toBeGreaterThanOrEqual(0);
        expect(m).toBeLessThanOrEqual(1);
      }
      if (pattern !== 'speckle') {
        expect(share({ ...r, coverage: 0.2 })).toBeGreaterThan(0.08);
        expect(share({ ...r, coverage: 0.2 })).toBeLessThan(0.35);
        expect(share({ ...r, coverage: 0.7 })).toBeGreaterThan(0.55);
        expect(share({ ...r, coverage: 0.7 })).toBeLessThan(0.85);
      } else {
        expect(share(r)).toBeGreaterThan(0.03);
        expect(share(r)).toBeLessThan(0.4);
      }
    }
    expect(share({ pattern: 'patches', seed: 1, scale: 90, coverage: 0, softness: 0, angle: 0, depth: 0 })).toBe(0);
    expect(share({ pattern: 'patches', seed: 1, scale: 90, coverage: 1, softness: 0, angle: 0, depth: 0 })).toBe(1);
  });

  it('blends regions in order over the paper, and moves them with the offset', () => {
    const full = (v: Partial<PaperRegion>): PaperRegion => ({ pattern: 'patches', seed: 1, scale: 64, coverage: 1, softness: 0, angle: 0, ...v });
    const f = new PaperRegionField({ absorption: 0.7, permeability: 0.5, roughness: 0.6, depth: 0.5, color: '#ffffff', regions: [full({ absorption: 0, depth: 0.1 }), full({ absorption: 0.2, color: '#000000' })] });
    expect(f.at(10, 10)).toMatchObject({ absorption: 0.2, permeability: 0.5, roughness: 0.6, depth: 0.1, color: [0, 0, 0] });
    expect(f.wet(10, 10)).toEqual({ absorption: 0.2, permeability: 0.5, roughness: 0.6 });
    expect(f.depth(10, 10)).toBe(0.1);
    const r = full({ coverage: 0.5, scale: 50, absorption: 0 });
    const moved = new PaperRegionField({ absorption: 0.7, permeability: 0.5, roughness: 0.6, depth: 0.5, color: '#ffffff', regions: [r], offset: { x: 30, y: 20 } });
    const still = new PaperRegionField({ absorption: 0.7, permeability: 0.5, roughness: 0.6, depth: 0.5, color: '#ffffff', regions: [r] });
    expect(moved.masks(130.5, 70.5)).toEqual(still.masks(100.5, 50.5));
  });

  it('only gives the wet simulation per-cell properties when a region changes one', () => {
    expect(wetPaperInput(normalizePaper({ preset: 'cold-pressed' })).propertiesAt).toBeUndefined();
    expect(wetPaperInput(normalizePaper({ preset: 'cold-pressed', regions: [{ depth: 0.1 }] })).propertiesAt).toBeUndefined();
    const smooth = wetPaperInput(normalizePaper({ preset: 'smooth', regions: [{ coverage: 1, roughness: 1, absorption: 0 }] }));
    expect(smooth.propertiesAt!(5, 5)).toEqual({ absorption: 0, permeability: 0.2, roughness: 0 });
  });
});

describe('paper regions in the wet simulation', { timeout: 30_000 }, () => {
  it('the paper soaks up no water where a region absorbs nothing', () => {
    // The left half is waxed (absorbs nothing); the right half is plain cold pressed.
    const paper = normalizePaper({ preset: 'cold-pressed', regions: [{ pattern: 'bands', angle: 90, scale: 4096, coverage: 1, softness: 0, absorption: 0 }] });
    const input = { ...wetPaperInput(paper), propertiesAt: (x: number, y: number) => (x < 160 ? { absorption: 0, permeability: paper.permeability, roughness: paper.roughness } : { absorption: paper.absorption, permeability: paper.permeability, roughness: paper.roughness }) };
    const w = new WetWorld(320, 120, input, { kernel: 'typescript', threads: 0 });
    w.ensureLane('a');
    const cov = new Float32Array(40 * 40).fill(1);
    w.paint('a', { x: 60, y: 40, width: 40, height: 40 }, cov, 0.5, null);
    w.paint('a', { x: 220, y: 40, width: 40, height: 40 }, cov, 0.5, null);
    w.stepSync(40);
    // Water held in the paper (P_SW of the current set) at the centre of each patch.
    const soaked = (x: number, y: number) => {
      const c = (w as unknown as { cell(lane: number, x: number, y: number): number; laneOf(id: string): number }).cell((w as any).laneOf('a'), x, y);
      return w.rawFloats[c + P_SW * PLANE];
    };
    expect(w.waterAt('a', 80, 60)).toBeGreaterThan(0.1);
    // Averaged over the middle of each patch: one pixel's soak depends on the grain there.
    const mean = (cx: number, cy: number) => {
      let sum = 0;
      for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) sum += soaked(cx + dx, cy + dy);
      return sum / 169;
    };
    expect(mean(80, 60)).toBe(0);
    expect(mean(240, 60)).toBeGreaterThan(0.005);
  });
});

describe('paper regions in the paint editor', () => {
  const wax = { pattern: 'patches', seed: 3, scale: 60, coverage: 0.5, softness: 0.1, absorption: 0, roughness: 0.05, color: '#fbf6e4' };

  it('set_paper takes regions, get_paper returns them, sample_paper finds them, and one undo removes them', async () => {
    const c = editor();
    const call = tools(c);
    let r = await call('set_paper', { regions: [wax] });
    expect(r.error).toBeNull();
    expect(r.data.regions).toEqual([{ pattern: 'patches', seed: 3, scale: 60, coverage: 0.5, softness: 0.1, angle: 0, absorption: 0, roughness: 0.05, color: '#fbf6e4' }]);
    expect((await call('get_paper')).data.regions).toHaveLength(1);
    let inside: any = null;
    let outside: any = null;
    for (let y = 5; y < H && !(inside && outside); y += 10)
      for (let x = 5; x < W && !(inside && outside); x += 10) {
        const s = (await call('sample_paper', { x, y })).data;
        if (s.regions[0].coverage === 1) inside ??= s;
        if (s.regions[0].coverage === 0) outside ??= s;
      }
    expect(inside).toMatchObject({ absorption: 0, roughness: 0.05, permeability: 0.5, color: '#fbf6e4' });
    expect(outside).toMatchObject({ absorption: 0.7, roughness: 0.6, color: '#f7f3ea' });
    c.undo();
    expect(c.document.paper.regions).toBeUndefined();
  });

  it('refuses regions an agent got wrong, before changing anything', async () => {
    const c = editor();
    const call = tools(c);
    expect((await call('set_paper', { regions: [{ pattern: 'patches' }] })).error).toMatch(/Region 0 changes nothing/);
    expect((await call('set_paper', { regions: Array.from({ length: 5 }, () => ({ depth: 0 })) })).error).toMatch(/regions/);
    expect((await call('set_paper', { regions: [{ absorption: 2 }] })).error).toMatch(/absorption/);
    expect((await call('sample_paper', { x: W, y: 0 })).error).toMatch(/off the canvas/);
    expect(c.document.paper.regions).toBeUndefined();
    expect(c.undo()).toBeNull();
  });

  it('keeps regions through a save, drops them with a new preset unless given, and [] removes them', async () => {
    const c = editor();
    const call = tools(c);
    await call('set_paper', { regions: [wax] });
    const copy = editor();
    copy.loadJSON(JSON.parse(JSON.stringify(c.toJSON())));
    expect(copy.document.paper.regions).toEqual(c.document.paper.regions);
    await call('set_paper', { color: '#eeeeee' });
    expect(c.document.paper.regions).toHaveLength(1);
    await call('set_paper', { preset: 'hot-pressed' });
    expect(c.document.paper.regions).toBeUndefined();
    await call('set_paper', { preset: 'rough-watercolor', regions: [wax] });
    expect(c.document.paper.regions).toHaveLength(1);
    await call('set_paper', { regions: [] });
    expect(c.document.paper.regions).toBeUndefined();
  });

  it('moves regions with the paint when the canvas grows', async () => {
    const c = editor();
    const call = tools(c);
    await call('set_paper', { regions: [wax] });
    const before = (await call('sample_paper', { x: 100, y: 80 })).data;
    c.extendCanvas({ left: 40, top: 30 });
    const after = (await call('sample_paper', { x: 140, y: 110 })).data;
    expect(after.regions).toEqual(before.regions);
  });

  it('a fill with grain catches less where a region makes the grain shallow', () => {
    const c = editor('rough-watercolor');
    c.setPaper({ depth: 1, regions: [{ pattern: 'bands', angle: 90, scale: 40, coverage: 0.5, softness: 0, depth: 0 } as PaperRegion] });
    const field = new PaperRegionField(c.document.paper);
    c.fillLayer({ color: '#000000', grain: 1, pressure: 0.2 });
    // Fill coverage: average darkness where the region is full vs where there is none.
    const { width, data } = c.compositePixels();
    let inSum = 0;
    let inN = 0;
    let outSum = 0;
    let outN = 0;
    for (let y = 0; y < H; y += 2)
      for (let x = 0; x < W; x += 2) {
        const m = field.masks(x + 0.5, y + 0.5)[0];
        const dark = 255 - data[(y * width + x) * 4];
        if (m === 1) {
          inSum += dark;
          inN++;
        } else if (m === 0) {
          outSum += dark;
          outN++;
        }
      }
    expect(inN).toBeGreaterThan(50);
    expect(outN).toBeGreaterThan(50);
    // No grain depth in the region: the fill lands evenly (darker on average than the grainy rest).
    expect(inSum / inN).toBeGreaterThan(outSum / outN + 20);
  });
});
