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
  brushEngineControls,
  deserializePaintDocument,
  PaintEditorController,
  puffMarshmallowAt,
  puffSmax,
  renderBrushThumbnail,
} from '../src/paint-editor';
import { DEFAULT_PAPER } from '../src/paint-editor/paper';
import { readPixel, type TiledSurface } from '../src/raster/surface';

function fnv1a(bytes: ArrayLike<number>): { hash: number; sum: number } {
  let hash = 0x811c9dc5;
  let sum = 0;
  for (let i = 0; i < bytes.length; i++) {
    const v = bytes[i]!;
    hash = Math.imul(hash ^ v, 0x01000193) >>> 0;
    sum += v;
  }
  return { hash, sum };
}

function surfaceHash(surface: TiledSurface, w = 128, h = 128): { hash: number; sum: number } {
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

describe('marshmallow & expanding-foam puff paint', () => {
  it('computes deterministic puffSmax and smooth poreless puffMarshmallowAt field', () => {
    expect(puffSmax(10, 20, 0)).toBe(20);
    expect(puffSmax(15, 15, 10)).toBeCloseTo(17.5, 6);
    expect(puffMarshmallowAt(20, 30)).toEqual(puffMarshmallowAt(20, 30));

    let minDome = 1;
    let maxDome = 0;
    let maxCrease = 0;
    for (let y = 0; y < 32; y++) {
      for (let x = 0; x < 32; x++) {
        const m = puffMarshmallowAt(x, y);
        if (m.dome < minDome) minDome = m.dome;
        if (m.dome > maxDome) maxDome = m.dome;
        if (m.crease > maxCrease) maxCrease = m.crease;
      }
    }
    expect(maxDome).toBeGreaterThan(0.8);
    expect(maxCrease).toBeGreaterThan(0.15);
    expect(minDome).toBeGreaterThanOrEqual(0);
  });

  it('resolves marshmallow-puff and expanding-foam presets, puff.style UI control, and host checks', () => {
    const c = new PaintEditorController({ width: 128, height: 128, paper: 'smooth' });
    const marshmallow = BRUSH_PRESETS.find((b) => b.id === 'marshmallow-puff')!;
    const expanding = BRUSH_PRESETS.find((b) => b.id === 'expanding-foam')!;
    expect(marshmallow).toBeDefined();
    expect(expanding).toBeDefined();
    expect(checkBrush(marshmallow, PAINT_PROFILE).ok).toBe(true);
    expect(checkBrush(expanding, PAINT_PROFILE).ok).toBe(true);
    for (const p of [CANVAS_PROFILE, VECTOR_PROFILE, IMAGE_PROFILE]) {
      expect(checkBrush(marshmallow, p).ok, p.host).toBe(false);
    }

    const b = c.getBrush('marshmallow-puff')!;
    expect(b.puff?.style).toBe('marshmallow');
    expect(b.puff?.instant).toBe(true);
    const controls = brushEngineControls(b);
    expect(controls?.choices?.some((ch) => ch.path === 'puff.style') ?? true).toBe(true);

    const tMarsh = renderBrushThumbnail(b, { paper: DEFAULT_PAPER, color: '#fbcfe8', width: 96, height: 48 });
    const tSponge = renderBrushThumbnail(c.getBrush('sponge-puff')!, { paper: DEFAULT_PAPER, color: '#fbcfe8', width: 96, height: 48 });
    expect(fnv1a(tMarsh.data)).not.toEqual(fnv1a(tSponge.data));
  });

  it('marshmallow-puff billows beyond the thin tip core with satin skin, SSS creases, and relighting', () => {
    const c = new PaintEditorController({ width: 128, height: 128, paper: 'smooth' });
    const layerId = c.document.activeLayerId!;
    c.paintStroke({
      layerId,
      brushId: 'marshmallow-puff',
      brush: { tip: { size: 18 } },
      color: '#f472b6',
      seed: 19,
      points: [
        { x: 16, y: 64, pressure: 0.25 },
        { x: 48, y: 58, pressure: 0.9 },
        { x: 84, y: 62, pressure: 1.0 },
        { x: 112, y: 70, pressure: 0.2 },
      ],
    });
    const thick = c.document.thick![layerId]!;
    // Live billowing height & satin gloss (44) immediately with empty unpuffed channel
    expect(thick.puff).toBeUndefined();
    expect(thick.height.tiles.size).toBeGreaterThan(0);
    // Expanded spheres reach well beyond tip diameter (18 px -> height > 24 px)
    expect(thick.height.bounds).not.toBeNull();
    expect(thick.height.bounds!.height).toBeGreaterThan(24);
    const centerHeight = readPixel(thick.height, 84, 62)[0];
    expect(centerHeight).toBeGreaterThan(140);
    expect(readPixel(thick.material, 84, 62)[0]).toBe(44);
    // Tapered low-pressure tail stays thinner than full-pressure mound
    const tailHeight = readPixel(thick.height, 112, 70)[0];
    expect(tailHeight).toBeLessThan(centerHeight);

    const hAz1 = fnv1a(c.compositePixels().data);
    c.setLighting({ azimuth: 135, elevation: 28, relief: 0.9 });
    const hAz2 = fnv1a(c.compositePixels().data);
    expect(hAz2).not.toEqual(hAz1);
  });

  it('expanding-foam persists puffStyle until heated, swells into smooth SSS domes, and handles JSON/extend/vortex/flatten', () => {
    const c = new PaintEditorController({ width: 128, height: 128, paper: 'smooth' });
    const layerId = c.document.activeLayerId!;
    c.paintStroke({
      layerId,
      brushId: 'expanding-foam',
      color: '#fde68a',
      seed: 23,
      points: [
        { x: 24, y: 64, pressure: 1 },
        { x: 104, y: 64, pressure: 1 },
      ],
    });

    const pre = c.document.thick![layerId]!;
    expect(pre.puff?.tiles.size).toBeGreaterThan(0);
    expect(pre.puffStyle?.tiles.size).toBeGreaterThan(0);
    const flatCenterH = readPixel(pre.height, 64, 64)[0];

    // Save + reload before heat preserves unpuffed puffStyle
    const savedBefore = c.toJSON();
    const { extensions } = deserializePaintDocument(JSON.parse(JSON.stringify(savedBefore)));
    expect(extensions.layerChannels).toBeDefined();
    const reopened = new PaintEditorController({ width: 128, height: 128 });
    reopened.loadJSON(savedBefore);
    expect(reopened.document.thick![layerId]!.puffStyle?.tiles.size).toBeGreaterThan(0);
    expect(fnv1a(reopened.compositePixels().data)).toEqual(fnv1a(c.compositePixels().data));

    // Extend canvas & vortex preserve puffStyle
    const preExtend = fnv1a(c.compositePixels().data);
    c.extendCanvas({ left: 8, top: 8, right: 0, bottom: 0 });
    expect(c.document.thick![layerId]!.puffStyle?.tiles.size).toBeGreaterThan(0);
    c.undo();
    expect(fnv1a(c.compositePixels().data)).toEqual(preExtend);

    c.paintStroke({
      layerId,
      brushId: 'vortex',
      brush: { tip: { size: 18 }, marks: { kind: 'vortex', duration: 0, reach: 2.5, turns: 0.75 } },
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    expect(c.document.thick![layerId]!.puffStyle?.tiles.size).toBeGreaterThan(0);
    c.undo();

    // Partial localized heat puffs center and clears center puffStyle
    const partialRes = c.paintHeat({ points: [{ x: 64, y: 64 }], radius: 24, temperature: 1 });
    expect(partialRes.puffed.length).toBe(1);
    const mid = c.document.thick![layerId]!;
    expect(readPixel(mid.puffStyle!, 64, 64)[0]).toBe(0);

    // Heating along the full stroke clears every pixel's puffStyle
    c.paintHeat({ points: [{ x: 24, y: 64 }, { x: 64, y: 64 }, { x: 104, y: 64 }], radius: 60, temperature: 1 });
    const post = c.document.thick![layerId]!;
    expect(readPixel(post.height, 64, 64)[0]).toBeGreaterThan(flatCenterH + 35);
    expect(readPixel(post.material, 64, 64)[0]).toBe(44);
    expect(post.puffStyle).toBeUndefined();

    // flattenRelief removes thick channels cleanly and supports undo/redo
    const flatRes = c.flattenRelief(layerId);
    expect(flatRes.flattened).toBe(true);
    expect(c.document.thick?.[layerId]).toBeUndefined();
    c.undo();
    expect(c.document.thick?.[layerId]?.height.tiles.size).toBeGreaterThan(0);
    c.redo();
    expect(c.document.thick?.[layerId]).toBeUndefined();
  });

  it('pins exact FNV-1a composite hashes for Swift bit-exact parity', () => {
    const c1 = new PaintEditorController({ width: 128, height: 128, paper: 'smooth' });
    c1.paintStroke({
      brushId: 'marshmallow-puff',
      color: '#fbcfe8',
      seed: 17,
      points: [
        { x: 24, y: 74, pressure: 0.45 },
        { x: 56, y: 58, pressure: 1.0 },
        { x: 96, y: 72, pressure: 0.65 },
      ],
    });
    const c2 = new PaintEditorController({ width: 128, height: 128, paper: 'smooth' });
    c2.paintStroke({
      brushId: 'expanding-foam',
      color: '#fde68a',
      seed: 29,
      points: [
        { x: 28, y: 64, pressure: 1 },
        { x: 100, y: 64, pressure: 1 },
      ],
    });
    c2.paintHeat({ points: [{ x: 28, y: 64 }, { x: 64, y: 64 }, { x: 100, y: 64 }], radius: 60, temperature: 1 });

    expect(fnv1a(c1.compositePixels().data)).toEqual({ hash: 831382247, sum: 16452948 });
    expect(fnv1a(c2.compositePixels().data)).toEqual({ hash: 1982473358, sum: 16357891 });
    expect(surfaceHash(c1.document.thick![c1.document.activeLayerId!]!.height).sum).toBeGreaterThan(0);
  });

  it('lets porous puff paint clear the marshmallow mask, and the eraser drop orphaned mask tiles', () => {
    const styleAt = (c: PaintEditorController, id: string, x: number, y: number): number => {
      const ps = c.document.thick?.[id]?.puffStyle;
      return ps ? readPixel(ps, x, y)[0]! : 0;
    };
    // Porous puff paint over unheated expanding foam bakes porous, not marshmallow.
    const c = new PaintEditorController({ width: 128, height: 128, paper: 'smooth' });
    const id = c.document.activeLayerId!;
    const row = [{ x: 24, y: 64, pressure: 1 }, { x: 104, y: 64, pressure: 1 }];
    c.paintStroke({ layerId: id, brushId: 'expanding-foam', points: row });
    expect(styleAt(c, id, 64, 64)).toBe(255);
    c.paintStroke({ layerId: id, brushId: 'puff-paint', points: row });
    expect(styleAt(c, id, 64, 64)).toBe(0);

    // Erasing all the unheated foam leaves no puff-style mask behind.
    const e = new PaintEditorController({ width: 128, height: 128, paper: 'smooth' });
    const eid = e.document.activeLayerId!;
    e.paintStroke({ layerId: eid, brushId: 'expanding-foam', points: row });
    expect(e.document.thick?.[eid]?.puffStyle?.tiles.size).toBeGreaterThan(0);
    e.paintStroke({ layerId: eid, brushId: 'eraser-hard', brush: { tip: { size: 120 } }, points: [{ x: 0, y: 64, pressure: 1 }, { x: 128, y: 64, pressure: 1 }] });
    expect(e.document.thick?.[eid]?.puff?.tiles.size ?? 0).toBe(0);
    expect(e.document.thick?.[eid]?.puffStyle).toBeUndefined();
  });
});
