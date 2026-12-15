import { describe, expect, it } from 'vitest';
import {
  BRUSH_PRESETS,
  CANVAS_PROFILE,
  IMAGE_PROFILE,
  PAINT_PROFILE,
  VECTOR_PROFILE,
  checkBrush,
} from '../src/brushes';
import {
  PaintEditorController,
  brushSpecialtyGuides,
  puffLobeAt,
  renderBrushThumbnail,
} from '../src/paint-editor';
import { DEFAULT_PAPER } from '../src/paint-editor/paper';
import { readPixel, type TiledSurface } from '../src/raster/surface';

function surfaceHash(surface: TiledSurface, w = 96, h = 96): { hash: number; sum: number } {
  let hash = 0x811c9dc5;
  let sum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = readPixel(surface, x, y);
      for (let i = 0; i < surface.channels; i++) {
        hash = Math.imul(hash ^ p[i], 0x01000193) >>> 0;
        sum += p[i];
      }
    }
  }
  return { hash, sum };
}

function rgbaHash(data: Uint8ClampedArray): { hash: number; sum: number } {
  let hash = 0x811c9dc5;
  let sum = 0;
  for (let i = 0; i < data.length; i++) {
    const v = data[i];
    hash = Math.imul(hash ^ v, 0x01000193) >>> 0;
    sum += v;
  }
  return { hash, sum };
}

describe('puff paint textures & auto-puff', () => {
  it('computes deterministic multi-scale puffLobeAt across coarse 11px cells', () => {
    expect(puffLobeAt(12, 34)).toBe(puffLobeAt(12, 34));
    const samples = Array.from({ length: 400 }, (_, i) => puffLobeAt(i % 20, Math.floor(i / 20)));
    expect(Math.min(...samples)).toBeLessThan(0.25);
    expect(Math.max(...samples)).toBeGreaterThan(0.75);
  });

  it('auto-puffs cloud-puff and sponge-puff immediately without heat, leaving puff channel empty', () => {
    const pts = [
      { x: 16, y: 48, pressure: 1 },
      { x: 80, y: 48, pressure: 1 },
    ];
    const expected = {
      'cloud-puff': { hHash: { hash: 1843246715, sum: 382496 }, compHash: { hash: 300260756, sum: 8189253 } },
      'sponge-puff': { hHash: { hash: 2688203613, sum: 528280 }, compHash: { hash: 29244306, sum: 7825043 } },
    } as const;
    for (const brushId of ['cloud-puff', 'sponge-puff'] as const) {
      const c = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
      c.paintStroke({ brushId, points: pts, seed: 11 });
      const id = c.document.activeLayerId!;
      const th = c.document.thick![id];
      expect(readPixel(th.height, 48, 48)[0], `${brushId} immediate height`).toBeGreaterThan(150);
      expect(readPixel(th.material, 48, 48)[0], `${brushId} matte gloss`).toBe(10);
      expect(th.puff?.tiles.size ?? 0, `${brushId} leaves puff channel empty`).toBe(0);
      expect(c.paintHeat({ points: [{ x: 48, y: 48 }], radius: 40 }).puffed).toEqual([]);

      expect(surfaceHash(th.height), `${brushId} height parity`).toEqual(expected[brushId].hHash);
      expect(rgbaHash(c.compositePixels().data), `${brushId} composite parity`).toEqual(expected[brushId].compHash);
    }
  });

  it('sponge-puff (foam 1) carves deeper porous relief and cavity AO shading than smooth puff (foam 0)', () => {
    const pts = [
      { x: 16, y: 48, pressure: 1 },
      { x: 80, y: 48, pressure: 1 },
    ];
    const smooth = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
    smooth.paintStroke({ brushId: 'sponge-puff', brush: { puff: { foam: 0 } }, points: pts, seed: 11 });
    const sponge = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
    sponge.paintStroke({ brushId: 'sponge-puff', points: pts, seed: 11 });

    const sH = smooth.document.thick![smooth.document.activeLayerId!].height;
    const pH = sponge.document.thick![sponge.document.activeLayerId!].height;
    const pComp = sponge.compositePixels().data;
    const sComp = smooth.compositePixels().data;

    let minP = 255;
    let maxP = 0;
    let minS = 255;
    let maxS = 0;
    let darkestP = 255 * 3;
    let darkestS = 255 * 3;
    for (let y = 40; y <= 56; y++) {
      for (let x = 28; x <= 68; x++) {
        const hp = readPixel(pH, x, y)[0];
        const hs = readPixel(sH, x, y)[0];
        if (hp < minP) minP = hp;
        if (hp > maxP) maxP = hp;
        if (hs < minS) minS = hs;
        if (hs > maxS) maxS = hs;
        const i = (y * 96 + x) * 4;
        const lp = pComp[i] + pComp[i + 1] + pComp[i + 2];
        const ls = sComp[i] + sComp[i + 1] + sComp[i + 2];
        if (lp < darkestP) darkestP = lp;
        if (ls < darkestS) darkestS = ls;
      }
    }
    expect(maxP - minP).toBeGreaterThan((maxS - minS) + 40);
    expect(darkestP).toBeLessThan(darkestS);
  });

  it('preserves earlier heat-activated puff charge on the same layer when painting an auto-puff stroke and undoes in one step', () => {
    const c = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
    c.paintStroke({
      brushId: 'puff-paint',
      points: [
        { x: 16, y: 24, pressure: 1 },
        { x: 80, y: 24, pressure: 1 },
      ],
      seed: 4,
    });
    const id = c.document.activeLayerId!;
    const earlierCharge = readPixel(c.document.thick![id].puff!, 48, 24);
    expect(earlierCharge[0]).toBeGreaterThan(200);

    c.paintStroke({
      brushId: 'cloud-puff',
      points: [
        { x: 16, y: 72, pressure: 1 },
        { x: 80, y: 72, pressure: 1 },
      ],
      seed: 5,
    });
    expect(readPixel(c.document.thick![id].height, 48, 72)[0]).toBeGreaterThan(150);
    expect(readPixel(c.document.thick![id].puff!, 48, 24)).toEqual(earlierCharge);

    const heatRes = c.paintHeat({ points: [{ x: 48, y: 24 }], radius: 24 });
    expect(heatRes.puffed).toHaveLength(1);
    expect(readPixel(c.document.thick![id].puff!, 48, 24)[0]).toBe(0);

    // Undo heat, then undo cloud-puff stroke in one step.
    c.undo();
    c.undo();
    expect(readPixel(c.document.thick![id].height, 48, 72)[0]).toBe(0);
    expect(readPixel(c.document.thick![id].puff!, 48, 24)).toEqual(earlierCharge);
  });

  it('reports auto-puff specialty guide ready without heat actions, and refuses non-paint hosts', () => {
    const c = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
    c.setBrush({ id: 'cloud-puff' });
    const guide = brushSpecialtyGuides(c.getState()).find((g) => g.kind === 'puff')!;
    expect(guide.ready).toBe(true);
    expect(guide.actions).toEqual([]);

    const thumb = renderBrushThumbnail(c.getState().brush, { paper: DEFAULT_PAPER, width: 64, height: 32, color: '#f472b6' });
    expect(thumb.data.length).toBe(64 * 32 * 4);

    for (const id of ['cloud-puff', 'sponge-puff'] as const) {
      const preset = BRUSH_PRESETS.find((b) => b.id === id)!;
      expect(checkBrush(preset, PAINT_PROFILE).ok).toBe(true);
      for (const profile of [CANVAS_PROFILE, VECTOR_PROFILE, IMAGE_PROFILE]) {
        const check = checkBrush(preset, profile);
        expect(check.ok, `${id} on ${profile.host}`).toBe(false);
        expect(check.issues.some((i) => i.severity === 'error' && i.fix === 'Remove puff.')).toBe(true);
      }
    }
  });
});
