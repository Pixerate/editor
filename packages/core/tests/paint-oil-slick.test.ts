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
  foldFilmNm,
  oilContourNm,
  oilSettleFlux,
  PaintEditorController,
  type PaintPixelLayer,
} from '../src/paint-editor';
import { TILE, readPixel, type TiledSurface } from '../src/raster/surface';

function surfaceHash(surface: TiledSurface, w = 96, h = 96): { hash: number; sum: number } {
  let hash = 0x811c9dc5;
  let sum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const p = readPixel(surface, x, y);
      for (let i = 0; i < 4; i++) {
        hash = Math.imul(hash ^ p[i], 0x01000193) >>> 0;
        sum += p[i];
      }
    }
  }
  return { hash, sum };
}

function viewportHash(c: PaintEditorController, w = 96, h = 96): { hash: number; sum: number } {
  let tile0: Uint8ClampedArray | null = null;
  c.compositeTiles({ x: 0, y: 0, width: w, height: h }, (tx, ty, data) => {
    if (tx === 0 && ty === 0) tile0 = data;
  }, { dirty: 'all' });
  let hash = 0x811c9dc5;
  let sum = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * TILE + x) * 4;
      for (let k = 0; k < 4; k++) {
        const v = tile0![i + k];
        hash = Math.imul(hash ^ v, 0x01000193) >>> 0;
        sum += v;
      }
    }
  }
  return { hash, sum };
}

describe('rainbow / oil-slick iridescence (contour + settle)', () => {
  it('computes domain-warped contour thickness and cubic ease-out settle flux cleanly', () => {
    expect(oilContourNm(32, 48, 520, 0, 0.7)).toBe(520);
    expect(oilContourNm(32, 48, 50, 0, 0.7)).toBe(100);
    expect(oilContourNm(32, 48, 1200, 0, 0.7)).toBe(1000);

    const cCenter = oilContourNm(32, 48, 520, 0.85, 0.9);
    const cEdge = oilContourNm(32, 48, 520, 0.85, 0.1);
    const cOther = oilContourNm(72, 48, 520, 0.85, 0.9);
    expect(cCenter).toBeGreaterThanOrEqual(100);
    expect(cCenter).toBeLessThanOrEqual(1000);
    expect(cCenter).not.toBe(cEdge);
    expect(cCenter).not.toBe(cOther);

    expect(oilSettleFlux(0, 2200)).toBe(1);
    expect(oilSettleFlux(-10, 2200)).toBe(1);
    expect(oilSettleFlux(2200, 2200)).toBe(0);
    expect(oilSettleFlux(3000, 2200)).toBe(0);
    expect(oilSettleFlux(100, 0)).toBe(0);
    const f400 = oilSettleFlux(400, 2200);
    const f1200 = oilSettleFlux(1200, 2200);
    expect(f400).toBeLessThan(1);
    expect(f400).toBeGreaterThan(f1200);
    expect(f1200).toBeGreaterThan(0);

    expect(foldFilmNm(520)).toBeCloseTo(520, 8);
    expect(foldFilmNm(1100)).toBeCloseTo(900, 8);
  });

  it('paints oil-slick multi-order contour bands on the film channel and settles view-only frames bit-exact', () => {
    const strokePts = [
      { x: 16, y: 48, pressure: 1 },
      { x: 80, y: 48, pressure: 1 },
    ];
    let now = 1000;
    const frames: Array<() => void> = [];
    const c = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
    const playback = c.playEffects({
      now: () => now,
      frame: (cb) => {
        frames.push(cb);
        return () => {
          const idx = frames.indexOf(cb);
          if (idx >= 0) frames.splice(idx, 1);
        };
      },
    });

    c.paintStroke({ brushId: 'oil-slick', points: strokePts, seed: 11 });
    const layer = c.getActiveLayer() as PaintPixelLayer;
    const committedFilm = c.document.thick![layer.id].film;

    // Spatial contour variation: distinct R thickness values along the stroke at y = 48.
    const rValues = new Set<number>();
    const rgbValues = new Set<string>();
    const committedComposite = c.compositePixels();
    for (let x = 20; x <= 76; x += 4) {
      const f = readPixel(committedFilm, x, 48);
      if (f[3] > 0) rValues.add(f[0]);
      const idx = (48 * 96 + x) * 4;
      rgbValues.add(`${committedComposite.data[idx]},${committedComposite.data[idx + 1]},${committedComposite.data[idx + 2]}`);
    }
    expect(rValues.size).toBeGreaterThan(4);
    expect(rgbValues.size).toBeGreaterThan(4);

    const committedFilmHash = surfaceHash(committedFilm);
    expect(c.hasActiveFilmSettleAnimations()).toBe(true);

    // Step t = 0 (+0ms => now = 1000)
    c.stepFilmSettleAnimations(now);
    const f0 = surfaceHash(c.filmSettleAnimationSurface(layer.id)!);
    const v0 = viewportHash(c);

    // Step t = 400ms (now = 1400)
    now = 1400;
    c.stepFilmSettleAnimations(now);
    const f400 = surfaceHash(c.filmSettleAnimationSurface(layer.id)!);
    const v400 = viewportHash(c);

    // Step t = 1200ms (now = 2200)
    now = 2200;
    c.stepFilmSettleAnimations(now);
    const f1200 = surfaceHash(c.filmSettleAnimationSurface(layer.id)!);
    const v1200 = viewportHash(c);

    expect(new Set([f0.hash, f400.hash, f1200.hash, committedFilmHash.hash]).size).toBe(4);
    expect(new Set([v0.hash, v400.hash, v1200.hash]).size).toBe(3);

    // Settle past 2200ms (now = 3500): settled frame matches committed viewport and committed film bit-exact.
    now = 3500;
    c.stepFilmSettleAnimations(now);
    expect(c.hasActiveFilmSettleAnimations()).toBe(false);
    expect(c.filmSettleAnimationSurface(layer.id)).toBeNull();
    const vSettled = viewportHash(c);
    expect(vSettled).not.toEqual(v0);
    expect(surfaceHash(c.document.thick![layer.id].film)).toEqual(committedFilmHash);

    expect(f0).toEqual({ hash: 4193495743, sum: 2088376 });
    expect(f400).toEqual({ hash: 60022349, sum: 2072062 });
    expect(f1200).toEqual({ hash: 110860652, sum: 2029271 });
    expect(committedFilmHash).toEqual({ hash: 1253526140, sum: 2021443 });
    expect(v0).toEqual({ hash: 2218056586, sum: 7889775 });
    expect(v400).toEqual({ hash: 672950033, sum: 7900564 });
    expect(v1200).toEqual({ hash: 1366186755, sum: 7904892 });
    expect(vSettled).toEqual({ hash: 2867760719, sum: 7908304 });
    playback.stop();
  });

  it('leaves earlier film pixels outside the settling stroke mask completely untouched while settling', () => {
    const c = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
    c.paintStroke({
      brushId: 'oil-slick',
      brush: { iridescence: { settle: 0 } },
      points: [
        { x: 16, y: 20, pressure: 1 },
        { x: 80, y: 20, pressure: 1 },
      ],
      seed: 4,
    });
    const layer = c.getActiveLayer() as PaintPixelLayer;
    const earlierPixel = readPixel(c.document.thick![layer.id].film, 48, 20);
    expect(earlierPixel[3]).toBeGreaterThan(0);

    c.paintStroke({
      brushId: 'oil-slick',
      points: [
        { x: 16, y: 76, pressure: 1 },
        { x: 80, y: 76, pressure: 1 },
      ],
      seed: 5,
    });
    c.stepFilmSettleAnimations(1000);
    const animFilm = c.filmSettleAnimationSurface(layer.id)!;
    expect(readPixel(animFilm, 48, 20)).toEqual(earlierPixel);
    expect(readPixel(animFilm, 48, 76)[0]).not.toBe(readPixel(c.document.thick![layer.id].film, 48, 76)[0]);
  });

  it('cancels active film settle animations cleanly on undo', () => {
    const c = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
    c.paintStroke({
      brushId: 'oil-slick',
      points: [
        { x: 16, y: 48, pressure: 1 },
        { x: 80, y: 48, pressure: 1 },
      ],
      seed: 11,
    });
    const layer = c.getActiveLayer() as PaintPixelLayer;
    expect(c.hasActiveFilmSettleAnimations()).toBe(true);
    c.stepFilmSettleAnimations(1000);
    expect(c.filmSettleAnimationSurface(layer.id)).not.toBeNull();

    c.undo();
    expect(c.hasActiveFilmSettleAnimations()).toBe(false);
    expect(c.filmSettleAnimationSurface(layer.id)).toBeNull();
  });

  it('refuses oil-slick on canvas, vector, and image profiles while allowing it on paint profile', () => {
    const oilSlick = BRUSH_PRESETS.find((b) => b.id === 'oil-slick')!;
    expect(oilSlick).toBeDefined();
    expect(checkBrush(oilSlick, PAINT_PROFILE).ok).toBe(true);
    for (const profile of [CANVAS_PROFILE, VECTOR_PROFILE, IMAGE_PROFILE]) {
      const check = checkBrush(oilSlick, profile);
      expect(check.ok, profile.host).toBe(false);
      expect(check.issues.some((i) => i.severity === 'error' && i.fix === 'Remove iridescence.')).toBe(true);
    }
  });
});
