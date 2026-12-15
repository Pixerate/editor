import { describe, expect, it } from 'vitest';
import { readRegion, type TiledSurface } from '../src/raster/surface';
import {
  deserializePaintDocument,
  guideOverlay,
  liveStrokeRefusal,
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

function circleLoopPoints(cx: number, cy: number, r: number, steps = 24): PenPoint[] {
  const pts: PenPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * Math.PI * 2;
    pts.push({ x: cx + Math.cos(t) * r, y: cy + Math.sin(t) * r, pressure: 0.85 });
  }
  return pts;
}

describe('water-ripple paint (marks.kind: ripple)', () => {
  it('classifies point, open, and closed strokes and alters crests when sheen > 0', () => {
    for (const [label, pts, expectedShape] of [
      ['point', [{ x: 64, y: 64, pressure: 1 }] as PenPoint[], 'point'],
      [
        'open',
        [
          { x: 32, y: 64, pressure: 0.9 },
          { x: 64, y: 64, pressure: 0.9 },
          { x: 96, y: 64, pressure: 0.9 },
        ] as PenPoint[],
        'open',
      ],
      ['closed', circleLoopPoints(64, 64, 22, 24), 'closed'],
    ] as const) {
      const cNoSheen = new PaintEditorController({ width: 128, height: 128 });
      cNoSheen.setColor('#2563eb');
      cNoSheen.paintStroke({
        brushId: 'ink-pen',
        brush: { tip: { size: 60 } },
        points: [
          { x: 24, y: 64, pressure: 1 },
          { x: 104, y: 64, pressure: 1 },
        ],
      });
      const r0 = cNoSheen.paintStroke({
        brushId: 'water-ripple',
        brush: { tip: { size: 20 }, marks: { kind: 'ripple', reach: 4, amplitude: 0.7, sheen: 0, duration: 0 } },
        points: pts,
      });
      expect(r0.ripple?.shape, label).toBe(expectedShape);
      expect(r0.ripple?.maxDisplacement, label).toBeGreaterThan(2);

      const cSheen = new PaintEditorController({ width: 128, height: 128 });
      cSheen.setColor('#2563eb');
      cSheen.paintStroke({
        brushId: 'ink-pen',
        brush: { tip: { size: 60 } },
        points: [
          { x: 24, y: 64, pressure: 1 },
          { x: 104, y: 64, pressure: 1 },
        ],
      });
      const r1 = cSheen.paintStroke({
        brushId: 'water-ripple',
        brush: { tip: { size: 20 }, marks: { kind: 'ripple', reach: 4, amplitude: 0.7, sheen: 0.8, duration: 0 } },
        points: pts,
      });
      expect(r1.ripple?.shape).toBe(expectedShape);
      const px0 = cNoSheen.compositePixels().data;
      const px1 = cSheen.compositePixels().data;
      expect(fnv1a(px1).hash).not.toBe(fnv1a(px0).hash);
    }
  });

  it('targets editable layers at and below active layer, leaves above untouched, and skips locked layers', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const lockedId = c.document.activeLayerId!;
    c.setColor('#1d4ed8');
    c.paintStroke({
      layerId: lockedId,
      brushId: 'ink-pen',
      brush: { tip: { size: 80 } },
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    const lockedBefore = fnv1a(readRegion(c.layerSurface(lockedId)!, { x: 0, y: 0, width: 128, height: 128 }));
    c.updateLayer(lockedId, { locks: { pixels: true } });

    const bottom = c.addLayer('BottomEditable');
    c.setColor('#f59e0b');
    c.paintStroke({
      layerId: bottom.id,
      brushId: 'ink-pen',
      brush: { tip: { size: 70 } },
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    const bottomBefore = fnv1a(readRegion(c.layerSurface(bottom.id)!, { x: 0, y: 0, width: 128, height: 128 }));

    const middle = c.addLayer('MiddleActive');
    c.setColor('#10b981');
    c.paintStroke({
      layerId: middle.id,
      brushId: 'ink-pen',
      brush: { tip: { size: 50 } },
      points: [
        { x: 40, y: 64, pressure: 1 },
        { x: 88, y: 64, pressure: 1 },
      ],
    });
    const middleBefore = fnv1a(readRegion(c.layerSurface(middle.id)!, { x: 0, y: 0, width: 128, height: 128 }));

    const top = c.addLayer('TopAbove');
    c.setColor('#ef4444');
    c.paintStroke({
      layerId: top.id,
      brushId: 'ink-pen',
      brush: { tip: { size: 40 } },
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    const topBefore = fnv1a(readRegion(c.layerSurface(top.id)!, { x: 0, y: 0, width: 128, height: 128 }));

    c.setActiveLayer(middle.id);
    const res = c.paintStroke({
      brushId: 'water-ripple',
      brush: { tip: { size: 22 }, marks: { kind: 'ripple', reach: 4.5, duration: 0 } },
      points: [{ x: 64, y: 64, pressure: 1 }],
    });

    expect(res.layerId).toBe(middle.id);
    expect(res.ripple?.layers).toEqual([bottom.id, middle.id]);
    expect(res.ripple?.skippedLayers).toEqual([lockedId]);
    expect(res.ripple?.maxDisplacement).toBeGreaterThan(2);

    expect(fnv1a(readRegion(c.layerSurface(lockedId)!, { x: 0, y: 0, width: 128, height: 128 }))).toEqual(lockedBefore);
    expect(fnv1a(readRegion(c.layerSurface(top.id)!, { x: 0, y: 0, width: 128, height: 128 }))).toEqual(topBefore);
    expect(fnv1a(readRegion(c.layerSurface(bottom.id)!, { x: 0, y: 0, width: 128, height: 128 }))).not.toEqual(bottomBefore);
    expect(fnv1a(readRegion(c.layerSurface(middle.id)!, { x: 0, y: 0, width: 128, height: 128 }))).not.toEqual(middleBefore);

    // Single-step undo restores both bottom & middle layers at once
    c.undo();
    expect(fnv1a(readRegion(c.layerSurface(bottom.id)!, { x: 0, y: 0, width: 128, height: 128 }))).toEqual(bottomBefore);
    expect(fnv1a(readRegion(c.layerSurface(middle.id)!, { x: 0, y: 0, width: 128, height: 128 }))).toEqual(middleBefore);
  });

  it('warps thick relief and light channels alongside RGBA', () => {
    const c = new PaintEditorController({ width: 128, height: 128 });
    const layerId = c.document.activeLayerId!;
    c.setColor('#38bdf8');
    c.paintStroke({
      brushId: 'glow-gel',
      brush: { tip: { size: 36 } },
      points: [
        { x: 40, y: 64, pressure: 1 },
        { x: 88, y: 64, pressure: 1 },
      ],
    });
    const thickBefore = fnv1a(readRegion(c.document.thick![layerId]!.height, { x: 0, y: 0, width: 128, height: 128 }));
    const lightBefore = fnv1a(readRegion(c.document.light![layerId]!, { x: 0, y: 0, width: 128, height: 128 }));

    const res = c.paintStroke({
      brushId: 'shockwave-ripple',
      brush: { tip: { size: 24 }, marks: { kind: 'ripple', duration: 0 } },
      points: [{ x: 64, y: 64, pressure: 1 }],
    });
    expect(res.ripple?.maxDisplacement).toBeGreaterThan(3);

    const thickAfter = fnv1a(readRegion(c.document.thick![layerId]!.height, { x: 0, y: 0, width: 128, height: 128 }));
    const lightAfter = fnv1a(readRegion(c.document.light![layerId]!, { x: 0, y: 0, width: 128, height: 128 }));
    expect(thickAfter).not.toEqual(thickBefore);
    expect(lightAfter).not.toEqual(lightBefore);
  });

  it('plays outward view animation progressively and cancels cleanly on undo', () => {
    const c = new PaintEditorController({ width: 160, height: 160 });
    const layerId = c.document.activeLayerId!;
    c.setColor('#0284c7');
    c.paintStroke({
      brushId: 'ink-pen',
      brush: { tip: { size: 120 } },
      points: [{ x: 80, y: 80, pressure: 1 }],
    });
    c.setColor('#facc15');
    c.paintStroke({
      brushId: 'ink-pen',
      brush: { tip: { size: 28 } },
      points: [
        { x: 32, y: 80, pressure: 1 },
        { x: 128, y: 80, pressure: 1 },
      ],
    });
    const preRippleSurface = c.layerSurface(layerId)!;
    const preHash = fnv1a(readRegion(preRippleSurface, { x: 0, y: 0, width: 160, height: 160 }));

    let nowMs = 1000;
    const player = c.playEffects({
      now: () => nowMs,
      frame: () => () => {},
    });

    const res = c.paintStroke({
      brushId: 'shockwave-ripple',
      brush: { tip: { size: 24 }, marks: { kind: 'ripple', reach: 6, amplitude: 0.85, sheen: 0.55, duration: 1.0 } },
      points: [{ x: 80, y: 80, pressure: 1 }],
    });
    expect(res.ripple?.layers).toEqual([layerId]);
    expect(c.hasActiveRippleAnimations()).toBe(true);

    const committedSurface = (c.document.layers[0] as { surface: TiledSurface }).surface;
    expect(committedSurface).not.toBe(preRippleSurface);

    // Step to t = 0.25 (250ms): inner area near center moves while outer edge near reach=68px stays untouched
    nowMs = 1250;
    expect(c.stepRippleAnimations(nowMs)).toBe(true);
    const early = c.rippleAnimationSurface(layerId)!;
    expect(early).not.toBeNull();
    expect(early).not.toBe(committedSurface);
    const earlyOuter = fnv1a(readRegion(early, { x: 24, y: 74, width: 14, height: 12 }));
    const preOuter = fnv1a(readRegion(preRippleSurface, { x: 24, y: 74, width: 14, height: 12 }));
    expect(earlyOuter).toEqual(preOuter);

    // Step to t = 0.75 (750ms): wave front reaches outer ring
    nowMs = 1750;
    expect(c.stepRippleAnimations(nowMs)).toBe(true);
    const late = c.rippleAnimationSurface(layerId)!;
    const lateOuter = fnv1a(readRegion(late, { x: 24, y: 74, width: 14, height: 12 }));
    expect(lateOuter).not.toEqual(preOuter);

    // Undo during playback cancels animation immediately and restores pre-ripple pixels
    c.undo();
    expect(c.hasActiveRippleAnimations()).toBe(false);
    expect(c.rippleAnimationSurface(layerId)).toBeNull();
    expect(fnv1a(readRegion(c.layerSurface(layerId)!, { x: 0, y: 0, width: 160, height: 160 }))).toEqual(preHash);

    // Redo and step past duration (1000ms) -> ends animation and restores committed view
    c.redo();
    nowMs = 3000;
    c.stepRippleAnimations(nowMs);
    expect(c.hasActiveRippleAnimations()).toBe(false);
    expect(c.layerSurface(layerId)).toBe(committedSurface);
    player.stop();
  });

  it('returns no-op on bare canvas, refuses stroke layers, renders live guides & thumbnails, and saves/replays identically', () => {
    const bare = new PaintEditorController({ width: 96, height: 96 });
    const bareRes = bare.paintStroke({
      brushId: 'water-ripple',
      brush: { marks: { kind: 'ripple', duration: 0 } },
      points: [{ x: 48, y: 48, pressure: 1 }],
    });
    expect(bareRes.dabs).toBe(0);
    expect(bareRes.ripple).toEqual({ shape: 'point', maxDisplacement: 0, layers: [], skippedLayers: [] });

    expect(liveStrokeRefusal(bare.getBrush('water-ripple')!)).toContain('moves the paint under it');

    bare.setBrush({ id: 'water-ripple', marks: { kind: 'ripple', reach: 4, duration: 0 } });
    const session = bare.beginStroke();
    session.push([
      { x: 20, y: 48, pressure: 0.9 },
      { x: 60, y: 48, pressure: 0.9 },
    ]);
    const guides = guideOverlay(bare);
    expect(guides.some((g) => g.kind === 'ripple')).toBe(true);
    expect(guides.some((g) => g.kind === 'ripple-reach')).toBe(true);
    session.cancel();
    expect(guideOverlay(bare).some((g) => g.kind === 'ripple')).toBe(false);

    const c = new PaintEditorController({ width: 128, height: 128 });
    const bId = c.document.activeLayerId!;
    const tId = c.addLayer('Top').id;
    c.setColor('#2563eb');
    c.paintStroke({ layerId: bId, brushId: 'ink-pen', brush: { tip: { size: 80 } }, points: [{ x: 64, y: 64, pressure: 1 }] });
    c.setColor('#f59e0b');
    c.paintStroke({ layerId: tId, brushId: 'ink-pen', brush: { tip: { size: 50 } }, points: [{ x: 64, y: 64, pressure: 1 }] });
    c.setActiveLayer(tId);
    const rip = c.paintStroke({
      brushId: 'water-ripple',
      brush: { tip: { size: 22 }, marks: { kind: 'ripple', duration: 0 } },
      points: [{ x: 40, y: 64, pressure: 1 }, { x: 88, y: 64, pressure: 1 }],
    });
    expect(rip.ripple?.layers).toEqual([bId, tId]);
    const saved = c.toJSON();
    expect(saved.strokes[saved.strokes.length - 1]!.targets).toEqual([bId, tId]);

    const { state } = deserializePaintDocument(JSON.parse(JSON.stringify(saved)));
    expect(fnv1a(readRegion((state.layers[0] as { surface: TiledSurface }).surface, { x: 0, y: 0, width: 128, height: 128 }))).toEqual(
      fnv1a(readRegion(c.layerSurface(bId)!, { x: 0, y: 0, width: 128, height: 128 })),
    );

    const paper = bare.document.paper;
    const tWater = renderBrushThumbnail(bare.getBrush('water-ripple')!, { paper, color: '#2563eb', width: 96, height: 48 });
    const tShock = renderBrushThumbnail(bare.getBrush('shockwave-ripple')!, { paper, color: '#2563eb', width: 96, height: 48 });
    expect(tWater.data.length).toBe(96 * 48 * 4);
    expect(fnv1a(tWater.data)).not.toEqual(fnv1a(tShock.data));
  });

  it('pins exact FNV-1a composite hashes for Swift bit-exact parity', () => {
    const buildScene = () => {
      const c = new PaintEditorController({ width: 128, height: 128 });
      const l1 = c.document.activeLayerId!;
      const l2 = c.addLayer('Overlay').id;
      c.setColor('#1d4ed8');
      c.paintStroke({
        layerId: l1,
        brushId: 'ink-pen',
        brush: { tip: { size: 42 } },
        points: [
          { x: 18, y: 42, pressure: 1 },
          { x: 110, y: 42, pressure: 1 },
        ],
      });
      c.setColor('#f59e0b');
      c.paintStroke({
        layerId: l1,
        brushId: 'ink-pen',
        brush: { tip: { size: 42 } },
        points: [
          { x: 18, y: 84, pressure: 1 },
          { x: 110, y: 84, pressure: 1 },
        ],
      });
      c.setColor('#ef4444');
      c.paintStroke({
        layerId: l2,
        brushId: 'ink-pen',
        brush: { tip: { size: 22 } },
        points: [
          { x: 64, y: 20, pressure: 1 },
          { x: 64, y: 108, pressure: 1 },
        ],
      });
      c.setActiveLayer(l2);
      return c;
    };

    const c1 = buildScene();
    const res1 = c1.paintStroke({
      brushId: 'water-ripple',
      brush: { marks: { kind: 'ripple', duration: 0 } },
      points: [
        { x: 32, y: 64, pressure: 0.9 },
        { x: 64, y: 60, pressure: 1.0 },
        { x: 96, y: 68, pressure: 0.85 },
      ],
    });
    expect(res1.ripple?.shape).toBe('open');
    const h1 = fnv1a(c1.compositePixels().data);

    const c2 = buildScene();
    const res2 = c2.paintStroke({
      brushId: 'shockwave-ripple',
      brush: { marks: { kind: 'ripple', duration: 0 } },
      points: [{ x: 64, y: 64, pressure: 1.0 }],
    });
    expect(res2.ripple?.shape).toBe('point');
    const h2 = fnv1a(c2.compositePixels().data);

    expect(h1).toEqual({ hash: 3657221806, sum: 12092543 });
    expect(h2).toEqual({ hash: 452286324, sum: 12198465 });
  });

  it('moves every ink, ferrofluid and reflection channel with the paint, and undoes them together', () => {
    const hashes: Record<string, number> = {};
    for (const [brushId, key] of [
      ['uv-marker', 'fluor'],
      ['thermo-ink', 'thermo'],
      ['sun-ink', 'chroma'],
      ['glow-paint', 'phosphor'],
      ['ferrofluid', 'ferro'],
      ['liquid-metal', 'reflection'],
    ] as const) {
      const c = new PaintEditorController({ width: 128, height: 128 });
      const layerId = c.doc.activeLayerId!;
      const channel = (): TiledSurface | undefined => (key === 'reflection' ? c.doc.thick?.[layerId]?.reflection : c.doc[key]?.[layerId]);
      const bytes = () => readRegion(channel()!, { x: 0, y: 0, width: 128, height: 128 });
      c.setColor('#22c55e');
      c.paintStroke({ brushId, brush: { tip: { size: 30 } }, points: [{ x: 24, y: 64, pressure: 1 }, { x: 104, y: 64, pressure: 1 }] });
      expect(channel(), brushId).toBeDefined();
      const before = channel()!;
      const beforeHash = fnv1a(bytes()).hash;
      const codes = new Set(key === 'thermo' ? Array.from(bytes()).filter((_, i) => i % 4 === 3) : []);

      const r = c.paintStroke({
        brushId: 'water-ripple',
        brush: { tip: { size: 20 }, marks: { kind: 'ripple', reach: 4, amplitude: 0.7, duration: 0 } },
        points: [{ x: 64, y: 78, pressure: 1 }],
      });
      expect(r.ripple?.layers, brushId).toEqual([layerId]);
      hashes[key] = fnv1a(bytes()).hash;
      expect(hashes[key], brushId).not.toBe(beforeHash);
      // A thermochromic threshold is a code: warping never blends a new one.
      if (key === 'thermo') for (let i = 3, b = bytes(); i < b.length; i += 4) expect(codes.has(b[i]!)).toBe(true);

      c.undo();
      expect(channel(), brushId).toBe(before);
    }
    // The Swift port's PaintRippleTests checks the same bytes.
    expect(hashes).toEqual({ fluor: 2810305657, thermo: 3448157981, chroma: 868022358, phosphor: 427113094, ferro: 3473171051, reflection: 3669815576 });
  });
});
