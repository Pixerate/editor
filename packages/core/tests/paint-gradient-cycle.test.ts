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
  gradientCyclePhase,
  PaintGradientSampler,
  type PaintGradientSource,
} from '../src/paint/gradient-paint';
import { PaintEditorController, type PaintPixelLayer } from '../src/paint-editor';
import { readPixel, type TiledSurface } from '../src/raster/surface';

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

const RAINBOW_DISTANCE: PaintGradientSource = {
  type: 'gradient',
  space: 'oklab',
  map: { by: 'distance', length: 200, repeat: 'repeat' },
  stops: [
    { offset: 0, color: '#ff2244' },
    { offset: 0.33, color: '#ffee22' },
    { offset: 0.66, color: '#22ddff' },
    { offset: 1, color: '#ff2244' },
  ],
};

describe('post-stroke gradient colour cycling', () => {
  it('computes cubic ease-out cycle phase that spins fast then settles at exact 0', () => {
    expect(gradientCyclePhase(0, 1600, 4)).toBe(-4);
    expect(gradientCyclePhase(-50, 1600, 4)).toBe(-4);
    expect(gradientCyclePhase(1600, 1600, 4)).toBe(0);
    expect(gradientCyclePhase(2500, 1600, 4)).toBe(0);
    expect(gradientCyclePhase(100, 0, 4)).toBe(0);
    expect(gradientCyclePhase(100, 1600, 0)).toBe(0);

    const p0 = gradientCyclePhase(0, 1600, 4);
    const p200 = gradientCyclePhase(200, 1600, 4);
    const p800 = gradientCyclePhase(800, 1600, 4);
    const p1000 = gradientCyclePhase(1000, 1600, 4);
    expect(p0).toBeLessThan(p200);
    expect(p200).toBeLessThan(p800);
    expect(p800).toBeLessThan(p1000);
    expect(p1000).toBeLessThan(0);
    // Cubic ease-out decelerates: early 200ms delta exceeds late 200ms delta.
    expect(p200 - p0).toBeGreaterThan(p1000 - p800);
  });

  it('shifts PaintGradientSampler colours with phaseOffset across repeat, mirror, clamp, pressure, and across-tip', () => {
    const baseDab = { index: 2, travel: 25, pressure: 0.4, lean: 0, speed: 0.5, direction: 0, time: 0 };

    // Distance + repeat: fractional phase changes RGB; integer phase matches.
    const s0 = new PaintGradientSampler(RAINBOW_DISTANCE, 1, 0);
    const sShift = new PaintGradientSampler(RAINBOW_DISTANCE, 1, -0.35);
    const sInt = new PaintGradientSampler(RAINBOW_DISTANCE, 1, -3);
    expect(sShift.dab(baseDab).rgb).not.toEqual(s0.dab(baseDab).rgb);
    expect(sInt.dab(baseDab).rgb[0]).toBeCloseTo(s0.dab(baseDab).rgb[0], 6);

    // Distance + mirror
    const mirrorSrc: PaintGradientSource = { ...RAINBOW_DISTANCE, map: { by: 'distance', length: 200, repeat: 'mirror' } };
    expect(new PaintGradientSampler(mirrorSrc, 1, -0.4).dab(baseDab).rgb).not.toEqual(
      new PaintGradientSampler(mirrorSrc, 1, 0).dab(baseDab).rgb
    );

    // Distance + clamp (phaseOffset still shifts clamped gradients dynamically during cycle)
    const clampSrc: PaintGradientSource = { ...RAINBOW_DISTANCE, map: { by: 'distance', length: 200, repeat: 'clamp' } };
    expect(new PaintGradientSampler(clampSrc, 1, -0.4).dab(baseDab).rgb).not.toEqual(
      new PaintGradientSampler(clampSrc, 1, 0).dab(baseDab).rgb
    );

    // Pressure
    const pressSrc: PaintGradientSource = { ...RAINBOW_DISTANCE, map: { by: 'pressure' } };
    expect(new PaintGradientSampler(pressSrc, 1, -0.3).dab(baseDab).rgb).not.toEqual(
      new PaintGradientSampler(pressSrc, 1, 0).dab(baseDab).rgb
    );

    // Across-tip
    const acrossSrc: PaintGradientSource = { ...RAINBOW_DISTANCE, map: { by: 'across-tip' } };
    const t0 = new PaintGradientSampler(acrossSrc, 1, 0).tipTable(8);
    const tShift = new PaintGradientSampler(acrossSrc, 1, -0.25).tipTable(8);
    expect(tShift).not.toEqual(t0);
  });

  it('animates prism-sweep (dab) and thick impasto gradient-cycle strokes after stroke and settles bit-exact to committed surface', () => {
    const strokePts = [
      { x: 16, y: 48, pressure: 1 },
      { x: 80, y: 48, pressure: 1 },
    ];
    const impastoCyclePatch = {
      tip: { shape: 'flat', size: 32, hardness: 0.85, spacing: 0.05, angle: 90, roundness: 0.55 },
      dynamics: { smoothing: 0.25, rotation: 'stroke', minSize: 0.55 },
      motion: { cycleDuration: 1.8, cycleTurns: 4.5 },
      behaviour: {
        surface: 'thick',
        thick: { applicator: 'brush', thickness: 0.55, gloss: 0.55, load: 0.95, drag: 0.2 },
      },
      colour: {
        default: {
          type: 'gradient',
          stops: [
            { offset: 0, color: '#ff006e' },
            { offset: 0.2, color: '#fb5607' },
            { offset: 0.4, color: '#ffbe0b' },
            { offset: 0.6, color: '#3a86ff' },
            { offset: 0.8, color: '#8338ec' },
            { offset: 1, color: '#ff006e' },
          ],
          space: 'oklab',
          map: { by: 'distance', length: 280, repeat: 'repeat', unit: 'px' },
        },
        own: true,
      },
    };
    const expectedHashes = {
      'prism-sweep': {
        h0: { hash: 4818513, sum: 1490794 },
        h200: { hash: 3216148205, sum: 1606940 },
        h700: { hash: 325675077, sum: 1627696 },
        settled: { hash: 4818513, sum: 1490794 },
      },
    } as const;

    for (const mode of ['prism-sweep', 'impasto-cycle'] as const) {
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

      if (mode === 'prism-sweep') {
        c.paintStroke({
          brushId: 'prism-sweep',
          points: strokePts,
          seed: 11,
        });
      } else {
        c.setBrushFacets(impastoCyclePatch, 'impasto-brush');
        c.paintStroke({
          points: strokePts,
          seed: 11,
        });
      }

      const layer = c.getActiveLayer() as PaintPixelLayer;
      const committedHash = surfaceHash(layer.surface);
      expect(committedHash.sum, `${mode} committed sum`).toBeGreaterThan(0);
      expect(c.hasActiveGradientCycleAnimations(), `${mode} active right after stroke`).toBe(true);

      // Step at t = 0 (+0ms => t0 = 1000, elapsed 0)
      c.stepGradientCycleAnimations(now);
      const s0 = c.gradientCycleAnimationSurface(layer.id);
      expect(s0, `${mode} frame 0 surface`).not.toBeNull();
      const h0 = surfaceHash(s0!);

      // Step at t = +200ms (now = 1200)
      now = 1200;
      c.stepGradientCycleAnimations(now);
      const s200 = c.gradientCycleAnimationSurface(layer.id);
      expect(s200, `${mode} frame 200 surface`).not.toBeNull();
      const h200 = surfaceHash(s200!);

      // Step at t = +700ms (now = 1700)
      now = 1700;
      c.stepGradientCycleAnimations(now);
      const s700 = c.gradientCycleAnimationSurface(layer.id);
      expect(s700, `${mode} frame 700 surface`).not.toBeNull();
      const h700 = surfaceHash(s700!);

      // Each mid-cycle frame differs from the others and is already non-empty.
      expect(new Set([h0.hash, h200.hash, h700.hash]).size, `${mode} distinct frame hashes`).toBe(3);
      if (mode === 'prism-sweep') {
        expect(h0, `${mode} t=0 hash`).toEqual(expectedHashes['prism-sweep'].h0);
        expect(h200, `${mode} t=200 hash`).toEqual(expectedHashes['prism-sweep'].h200);
        expect(h700, `${mode} t=700 hash`).toEqual(expectedHashes['prism-sweep'].h700);
        expect(committedHash, `${mode} settled hash`).toEqual(expectedHashes['prism-sweep'].settled);
      } else {
        expect(h0.hash).not.toBe(committedHash.hash);
        expect(h200.hash).not.toBe(committedHash.hash);
      }

      // Step past duration (t = +2000ms => now = 3000): settles and drops active animation.
      now = 3000;
      c.stepGradientCycleAnimations(now);
      expect(c.hasActiveGradientCycleAnimations(), `${mode} settled`).toBe(false);
      expect(c.gradientCycleAnimationSurface(layer.id)).toBeNull();
      expect(surfaceHash(c.layerSurface(layer.id)!)).toEqual(committedHash);

      // Also verify committed frame already matches settled state prior to playback finishing.
      expect(surfaceHash(layer.surface)).toEqual(committedHash);
      playback.stop();
    }
  });

  it('cancels active gradient cycle animations cleanly on undo', () => {
    const c = new PaintEditorController({ width: 96, height: 96, paper: 'smooth' });
    c.paintStroke({
      brushId: 'prism-sweep',
      points: [
        { x: 16, y: 48, pressure: 1 },
        { x: 80, y: 48, pressure: 1 },
      ],
      seed: 11,
    });
    expect(c.hasActiveGradientCycleAnimations()).toBe(true);
    c.stepGradientCycleAnimations(1000);
    const layer = c.getActiveLayer() as PaintPixelLayer;
    expect(c.gradientCycleAnimationSurface(layer.id)).not.toBeNull();

    c.undo();
    expect(c.hasActiveGradientCycleAnimations()).toBe(false);
    expect(c.gradientCycleAnimationSurface(layer.id)).toBeNull();
  });

  it('refuses prism-sweep on canvas, vector, and image profiles while allowing prism presets on paint profile', () => {
    const prismSweep = BRUSH_PRESETS.find((b) => b.id === 'prism-sweep')!;
    const prismPaint = BRUSH_PRESETS.find((b) => b.id === 'prism-paint')!;
    const crystalLens = BRUSH_PRESETS.find((b) => b.id === 'crystal-lens')!;
    expect(prismSweep).toBeDefined();
    expect(prismPaint).toBeDefined();
    expect(crystalLens).toBeDefined();

    expect(checkBrush(prismSweep, PAINT_PROFILE).ok).toBe(true);
    expect(checkBrush(prismPaint, PAINT_PROFILE).ok).toBe(true);
    expect(checkBrush(crystalLens, PAINT_PROFILE).ok).toBe(true);

    for (const profile of [CANVAS_PROFILE, VECTOR_PROFILE, IMAGE_PROFILE]) {
      const check = checkBrush(prismSweep, profile);
      expect(check.ok, profile.host).toBe(false);
      expect(check.issues.some((i) => i.severity === 'error' && i.fix === 'Remove motion.')).toBe(true);
    }
  });
});
