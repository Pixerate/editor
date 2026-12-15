/**
 * Wet media in the paint editor (watercolour first): a layer painted with a wet brush gets a wet
 * layer in the document's `WetWorld` (`@pixerate/editor/paint`), and its pixels are the world's
 * display of it until the paint dries.
 *
 * - **Wet brushes** (`engine: 'wet'`) run through `WetStrokeDriver`: the same pen input as dry
 *   media (`PenDabWalker`: pressure, tilt, rotation, jitter, symmetry copies), each dab's tip
 *   coverage (quantised to 1/4096, so tiny floating-point differences between engines never reach
 *   the simulation) applied by the brush's wet tool. `paint` goes through the shared pick-up / mix
 *   exchange over a `WetMedium`, so a wet brush lifts and mixes wet paint like the phase 2 brushes.
 * - **Time** is the world's step clock. The host calls `tick` every frame (the bindings do); it
 *   steps at `speed` steps per second unless paused. Agents call `advance` or `dry`.
 * - **Dabs between steps.** Edits only happen between batches: points pushed while a batch runs
 *   (in Web Workers) wait for it, and every raw point records the clock it was applied at
 *   (`RecordedStroke.steps`), so a stroke replays exactly.
 * - **Drying.** Tiles that have dried are baked into the layer's pixels by the world; when a whole
 *   layer is dry its wet layer is dropped and it is an ordinary pixel layer again. `dry` dries at
 *   once. Saving and exporting use the deterministic bake of everything still wet ("wet paint is
 *   dried on save": the document holds dried pixels, never wet state).
 * - **Undo.** Each wet step of history keeps a snapshot of the world before and after it, within
 *   `undoMemory` bytes; older snapshots are dropped, and undoing past them leaves that paint dry
 *   as it looked.
 */

import { dabRect, rasterizeDab } from '../paint/brush';
import { exchangeRates, PaintExchange, type MixerLoad, type RgbTriple } from '../paint/exchange';
import { pigmentOf, PIGMENT_UNIT } from '../paint/wet/film';
import type { WetFlowField } from '../paint/wet/world';
import { DEFAULT_FLOW, flowField, gravityField, magnetField, normalizeFlow, normalizeTerrain, terrainField, withTerrain, withTerrainHeight, type WetFlowSpec, type WetGravityPull, type WetMagnetPull, type WetTerrainSpec } from '../paint/wet/flow';
import { tiltAccel } from '../paint/wet/model';
import { WetMedium } from '../paint/wet/medium';
import { PaintGradientSampler, type PaintGradientSample, type PaintGradientSource } from '../paint/gradient-paint';
import { effectDabField, sampleEffectAt, type EffectPaintPixels } from './effect-paint';
import { combineTilt, DEFAULT_WET_PARAMS, FLAT, FREE_INTERVAL, WET_TILE, normalizeTilt, normalizeWetParams, type WetParams, type WetTilt } from '../paint/wet/model';
import { createWetGpuEngine, findWebGpu, type WetGpuEngine, type WetGpuProvider, type WetGpuSupport } from '../paint/wet/gpu';
import { moveWetSnapshot, WetWorld, type WetBackendInfo, type WetGhostState, type WetLaneStats, type WetPaperInput, type WetSnapshot, type WetWorldOptions } from '../paint/wet/world';
import {
  LivePatternField,
  moveLivePatternSnapshot,
  normalizeLivePatterns,
  type LivePatternFieldSnapshot,
  type LivePatternStats,
  type LivePatternsInput,
  type LivePatternsSettings,
} from '../paint/live-patterns';
import { TILE, TiledSurface, translateSurface, type RasterRect } from '../raster/surface';
import { brushVortex, type PaintBrush, type WetMediumKind } from './brushes';
import { CopyGate, IDENTITY_COPY, PenDabWalker, PenSmoother, type PenDab, type PenPoint, type StrokeCopy } from './engine';
import { grainCatch, grainDepthAt, hexToRgb8, PaperGrain, PaperRegionField, type PaperGrain as PaperGrainType, type PaperSettings } from './paper';
import type { FilmBuffer } from './thick';
import {
  buildVortexDisplacement,
  buildVortexVelocityField,
  classifyVortexShape,
  resolveVortexSpinSign,
  type VortexStrokeSummary,
} from './vortex';

/** Water depth a stroke lays at the tip's centre at `water` 1 (the sum over its dabs). */
const STROKE_WATER = 0.9;
/** Pigment mass a stroke lays at the tip's centre at `pigment` 1: a little more than a full-strength wash. */
const STROKE_MASS = PIGMENT_UNIT * 2.5;
/** Light paint mass a stroke lays at the tip's centre at `light.amount` 1 (light shows as min(1, mass)). */
const STROKE_LIGHT = 1.5;
/** Coverage quantum: dab coverage is rounded to this before it reaches the simulation. */
const COVERAGE_STEPS = 4096;

function union(a: RasterRect | null, b: RasterRect): RasterRect {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

/** The paper as the wet simulation reads it. */
/**
 * The paper as the wet simulation reads it, with a surface terrain's height (#962) added to the
 * paper's grain height when there is one (on a `width` × `height` canvas).
 */
export function wetPaperInput(paper: PaperSettings, terrain: { spec: WetTerrainSpec | null; width: number; height: number } | null = null): WetPaperInput {
  const grain = new PaperGrain(paper, 'wet');
  const flat = grain.flat;
  // Paper regions that change a wet property (roughness only counts where the paper has grain).
  const wetRegions = paper.regions?.some((r) => r.absorption !== undefined || r.permeability !== undefined || (!flat && r.roughness !== undefined));
  const field = wetRegions ? new PaperRegionField(paper) : null;
  return {
    absorption: paper.absorption,
    permeability: paper.permeability,
    roughness: flat ? 0 : paper.roughness,
    color: hexToRgb8(paper.color),
    heightAt: terrain ? withTerrainHeight(flat ? () => 0.5 : (x, y) => grain.at(x, y), terrain.spec, terrain.width, terrain.height) : flat ? () => 0.5 : (x, y) => grain.at(x, y),
    ...(field
      ? {
          propertiesAt: (x: number, y: number) => {
            const v = field.wet(x, y);
            return flat ? { ...v, roughness: 0 } : v;
          },
        }
      : {}),
  };
}

export interface WetStrokeInit {
  world: WetWorld;
  laneId: string;
  brush: PaintBrush;
  /** Paint colour, sRGB 0..1. */
  color: RgbTriple;
  load: MixerLoad;
  grain: PaperGrainType | null;
  paperDepth: number;
  paperColor: readonly [number, number, number];
  seed: number;
  copies: readonly StrokeCopy[];
  /** Where paint may land (canvas-sized coverage 0..255: the stencils' mask), or none. */
  mask?: { width: number; height: number; data: ArrayLike<number> } | null;
  /** Gradient paint (resolved): each dab's pigment comes from it. */
  paint?: PaintGradientSource | null;
  /**
   * Effect paint: each pixel's pigment is the effect's colour there (its alpha scales the
   * coverage), shifted by the paint the brush picks up. It then flows, blooms and granulates with
   * the water like any pigment.
   */
  effect?: EffectPaintPixels | null;
  /** Thin-film iridescence channel for wet brushes with `iridescence`. */
  film?: FilmBuffer | null;
  /** Simulation steps per second (for ghost fade countdown). */
  speed?: number;
}

interface CopyState {
  walker: PenDabWalker;
  exchange: PaintExchange | null;
  last: PenDab | null;
}

/**
 * One wet-brush stroke: pen samples → dabs → wet tool edits. Points are applied only while the
 * world is between batches (`flush` applies the ones that waited).
 */
export class WetStrokeDriver {
  dabCount = 0;
  bounds: RasterRect | null = null;
  vortexSummary: VortexStrokeSummary | null = null;
  /** The world's clock at which each raw point was applied (recorded with the stroke). */
  readonly steps: number[] = [];
  /** The world's clock at which the end (pen-up) was applied, once it has been (`null` before). */
  endStep: number | null = null;
  private readonly smoother: PenSmoother;
  private readonly states: CopyState[];
  private readonly medium: WetMedium;
  private readonly queue: PenPoint[] = [];
  private readonly vortexPoints: PenPoint[] = [];
  private finishing = false;
  private finished = false;
  private lastRaw: PenPoint | null = null;
  private lastFed: PenPoint | null = null;
  private tip = new Float32Array(0);
  private cov = new Float32Array(0);
  private readonly paint: RgbTriple = [0, 0, 0];
  private readonly centre: RgbTriple = [0, 0, 0];
  private readonly depth: number;
  private readonly grainResponse: number;
  private readonly depthAt: ((x: number, y: number) => number) | null;
  private readonly lightBase: number;
  /**
   * Starts this stroke's ghost again (an `immediate` ghost only): a stroke that outlasts its linger sees its ghost
   * finish while it still paints, and its next tracer would otherwise land as light.
   */
  private readonly restartGhost: (() => void) | null = null;

  constructor(readonly init: WetStrokeInit) {
    const brush = init.brush;
    this.smoother = new PenSmoother(brush.tip.smoothing, brush.pressureSmoothing);
    const copies = init.copies.length ? init.copies : [IDENTITY_COPY];
    const wet = brush.wet;
    const vortex = brushVortex(brush);
    const vortexHasInk = wet.tool === 'vortex' && vortex.ink > 0;
    const spacing = Math.max(0.02, brush.tip.spacing);
    // A stroke lays `STROKE_WATER × water` at the tip's centre: each dab a share by its spacing.
    const perDab = Math.min(1, spacing * 1.2);
    // Thinner: more water, less pigment and body.
    const thin = wet.thinner;
    const body = wet.body * (1 - thin);
    const pigRate = wet.tool === 'vortex' ? Math.max(wet.pigment, vortex.ink) * vortex.ink : wet.pigment;
    this.medium = new WetMedium(init.world, init.laneId, {
      water: STROKE_WATER * Math.min(1, wet.water * (1 + thin)) * perDab,
      mass: STROKE_MASS * pigRate * (1 - 0.6 * thin) * perDab,
      body,
      light: 0,
    });
    if ((wet.tool === 'paint' || vortexHasInk) && brush.ghost && pigRate > 0) {
      const one = pigmentOf(init.color, body);
      const ghost = brush.ghost;
      const start = () => init.world.startGhost(init.laneId, [one[0], one[1], one[2], one[3]], ghost.linger, init.speed ?? 120, ghost.trigger ?? 'immediate');
      start();
      if ((ghost.trigger ?? 'immediate') === 'immediate') this.restartGhost = start;
    }
    // Light paint: wet paint brushes lay light with their pigment (thinned with it); it then flows with the paint.
    this.lightBase = (wet.tool === 'paint' || vortexHasInk) ? STROKE_LIGHT * brush.light.amount * (1 - 0.6 * thin) * perDab : 0;
    // Loading: below 1 the reservoir drains along the stroke, so the paint runs out.
    const rates = exchangeRates(brush.behavior.pickup, brush.behavior.mix, wet.load, brush.behavior.mixing);
    this.states = copies.map((c, i) => ({
      walker: new PenDabWalker(brush, (init.seed + i * 7919) | 0, c.linear),
      exchange: wet.tool === 'paint' || vortexHasInk ? new PaintExchange(rates, init.load) : null,
      last: null,
    }));
    this.copies = copies;
    this.gate = new CopyGate(copies);
    this.depth = init.grain && !init.grain.flat ? Math.min(1, Math.max(0, init.paperDepth * brush.grain)) : 0;
    this.grainResponse = init.grain && !init.grain.flat ? brush.grain : 0;
    this.depthAt = this.grainResponse > 0 ? (init.grain?.depthAt ?? null) : null;
    // Across the tip makes no sense for one wet dab: the colour follows the dab instead.
    const g = init.paint ?? null;
    this.sampler = g ? new PaintGradientSampler(g.map.by === 'across-tip' ? { ...g, map: { by: 'distance', length: 300, repeat: 'mirror' } } : g, init.seed) : null;
  }

  private readonly sampler: PaintGradientSampler | null;
  private readonly sample: PaintGradientSample = { rgb: [0, 0, 0], alpha: 1 };

  private readonly copies: readonly StrokeCopy[];
  /** Counts the points as they are applied (they may wait in the queue), so a portal exit opens at its own sample (#1011). */
  private readonly gate: CopyGate;

  /** Opens copy `index` (a portal exit, #1011) at raw sample `from`. */
  openCopy(index: number, from: number): void {
    this.gate.open(index, from);
  }

  /** What copy 0's brush carries after the dabs so far. */
  get load(): MixerLoad | null {
    return this.states[0].exchange?.load ?? null;
  }

  /** Whether every point (and the end) has been applied. */
  get done(): boolean {
    return this.finished;
  }

  /** Adds raw points; applies them now unless a batch is running. Returns where pixels changed. */
  push(points: readonly PenPoint[]): RasterRect[] {
    for (const p of points) this.queue.push(p);
    return this.flush();
  }

  /** Asks for the end; it happens now unless a batch is running (then at the next `flush`). */
  finish(): RasterRect[] {
    this.finishing = true;
    return this.flush();
  }

  /** Applies waiting points (and the end, when asked) if the world is between batches. */
  flush(): RasterRect[] {
    const rects: RasterRect[] = [];
    if (this.init.world.busy || this.finished) return rects;
    if (this.init.brush.wet.tool === 'vortex') {
      while (this.queue.length) {
        const raw = this.queue.shift()!;
        this.steps.push(this.init.world.clock);
        this.vortexPoints.push(raw);
      }
      if (this.finishing) {
        this.endStep = this.init.world.clock;
        this.applyVortex(rects);
        this.finished = true;
      }
      for (const r of rects) this.bounds = union(this.bounds, r);
      return rects;
    }
    while (this.queue.length) {
      const raw = this.queue.shift()!;
      this.steps.push(this.init.world.clock);
      this.lastRaw = raw;
      const p = this.smoother.push(raw);
      this.lastFed = p;
      const k = this.gate.samples++;
      this.copies.forEach((c, i) => {
        if (!this.gate.paints(i, k)) return;
        const dabs: PenDab[] = [];
        this.states[i].walker.push(c.map(p), dabs);
        this.applyDabs(i, dabs, rects);
      });
    }
    if (this.finishing) {
      this.endStep = this.init.world.clock;
      const raw = this.lastRaw;
      const fed = this.lastFed;
      this.copies.forEach((c, i) => {
        if (!this.gate.started(i)) return;
        const dabs: PenDab[] = [];
        if (raw && fed && (raw.x !== fed.x || raw.y !== fed.y)) this.states[i].walker.push(c.map({ ...raw, pressure: fed.pressure }), dabs);
        this.states[i].walker.finish(dabs);
        this.applyDabs(i, dabs, rects);
      });
      this.finished = true;
    }
    for (const r of rects) this.bounds = union(this.bounds, r);
    return rects;
  }

  private applyVortex(rects: RasterRect[]): void {
    const { world, laneId, brush, mask } = this.init;
    const vortex = brushVortex(brush);
    if (this.vortexPoints.length === 0) {
      this.vortexSummary = { shape: 'point', maxDisplacement: 0 };
      return;
    }
    // Optional wet ink pre-deposit when `vortex.ink > 0`.
    if (vortex.ink > 0) {
      for (const raw of this.vortexPoints) {
        this.lastRaw = raw;
        const p = this.smoother.push(raw);
        this.lastFed = p;
        this.copies.forEach((c, i) => {
          const dabs: PenDab[] = [];
          this.states[i].walker.push(c.map(p), dabs);
          this.applyDabs(i, dabs, rects);
        });
      }
      const raw = this.lastRaw;
      const fed = this.lastFed;
      this.copies.forEach((c, i) => {
        const dabs: PenDab[] = [];
        if (raw && fed && (raw.x !== fed.x || raw.y !== fed.y)) {
          this.states[i].walker.push(c.map({ ...raw, pressure: fed.pressure }), dabs);
        }
        this.states[i].walker.finish(dabs);
        this.applyDabs(i, dabs, rects);
      });
    }

    const primaryClass = classifyVortexShape(
      this.vortexPoints,
      brush.tip.size,
      brush.tip.smoothing,
      brush.pressureSmoothing
    );
    const speedScale = Math.min(
      0.1,
      Math.max(0.03, (0.045 + 0.015 * vortex.turns) * Math.max(0.3, brush.wet.strength))
    );
    const rewetAmount = Math.max(0.2, brush.wet.rewet * 0.45);

    // The paint winds round the shape at once, as a dry vortex winds pixels: the water, its pigment
    // and the dried paint under it follow the integrated displacement. The stir below then keeps
    // the water turning for a while.
    const wound = buildVortexDisplacement(this.vortexPoints, brush, this.copies);
    const windRect = wound.field ? world.wind(laneId, wound.field, mask ?? null) : null;
    if (windRect) rects.push(windRect);

    let anySwirled = false;
    // How far the paint moved at once (px): the winding's largest displacement, or the swirl's own shift.
    let maxDisplacement = windRect ? wound.maxDisplacement : 0;
    for (const copy of this.copies) {
      const mapped = this.vortexPoints.map((p) => copy.map(p));
      const spinSign = resolveVortexSpinSign(
        vortex.direction,
        primaryClass.shape,
        primaryClass.signedArea,
        copy
      );
      const { velocity } = buildVortexVelocityField(mapped, brush, spinSign);
      if (velocity.maxSpeed <= 1e-5) continue;
      const k = speedScale / velocity.maxSpeed;
      const vx = new Float32Array(velocity.vx.length);
      const vy = new Float32Array(velocity.vy.length);
      for (let r = 0; r < velocity.rows; r++) {
        const gy = velocity.rect.y + r * velocity.step;
        for (let c = 0; c < velocity.cols; c++) {
          const gx = velocity.rect.x + c * velocity.step;
          const idx = r * velocity.cols + c;
          let m = 1;
          if (mask) {
            const mx = Math.round(gx);
            const my = Math.round(gy);
            m =
              mx >= 0 && my >= 0 && mx < mask.width && my < mask.height
                ? (mask.data[my * mask.width + mx] ?? 0) / 255
                : 0;
          }
          vx[idx] = velocity.vx[idx]! * k * m;
          vy[idx] = velocity.vy[idx]! * k * m;
        }
      }
      const clipX0 = Math.max(0, velocity.rect.x);
      const clipY0 = Math.max(0, velocity.rect.y);
      const clipX1 = Math.min(world.width, velocity.rect.x + velocity.rect.width);
      const clipY1 = Math.min(world.height, velocity.rect.y + velocity.rect.height);
      if (clipX1 <= clipX0 || clipY1 <= clipY0) continue;
      const clipRect: RasterRect = {
        x: clipX0,
        y: clipY0,
        width: clipX1 - clipX0,
        height: clipY1 - clipY0,
      };
      const shift = world.swirl(
        laneId,
        clipRect,
        {
          vx,
          vy,
          cols: velocity.cols,
          rows: velocity.rows,
          step: velocity.step,
          rect: velocity.rect,
        },
        rewetAmount
      );
      if (shift > maxDisplacement) maxDisplacement = shift;
      rects.push(clipRect);
      anySwirled = true;
    }

    const hasWetOrInk = vortex.ink > 0 || world.stats(laneId).wetCells > 0;
    if (windRect || (anySwirled && hasWetOrInk)) {
      this.dabCount = Math.max(1, this.vortexPoints.length);
      this.vortexSummary = { shape: primaryClass.shape, maxDisplacement: Math.round(maxDisplacement * 100) / 100 };
    } else {
      this.vortexSummary = { shape: primaryClass.shape, maxDisplacement: 0 };
    }
  }

  private applyDabs(copy: number, dabs: PenDab[], rects: RasterRect[]): void {
    for (const d of dabs) {
      const rect = dabRect(d, this.init.brush.tip.hardness);
      if (rect.width <= 0 || rect.height <= 0) continue;
      this.dab(copy, d, rect);
      rects.push(rect);
      this.dabCount++;
    }
  }

  /** The tip's coverage over `rect`, with the grain, quantised. */
  private coverage(d: PenDab, rect: RasterRect): { tip: Float32Array; cov: Float32Array } {
    const n = rect.width * rect.height;
    if (this.tip.length < n) {
      this.tip = new Float32Array(n);
      this.cov = new Float32Array(n);
    }
    const tip = this.tip.subarray(0, n);
    const cov = this.cov.subarray(0, n);
    tip.fill(0);
    rasterizeDab({ ...d, alpha: 1 }, this.init.brush.tip.hardness, rect, tip);
    const grain = this.depth > 0 || this.depthAt ? this.init.grain : null;
    const mask = this.init.mask;
    for (let yy = 0, k = 0; yy < rect.height; yy++) {
      for (let xx = 0; xx < rect.width; xx++, k++) {
        if (mask && tip[k] > 0) {
          const mx = rect.x + xx;
          const my = rect.y + yy;
          tip[k] *= mx >= 0 && my >= 0 && mx < mask.width && my < mask.height ? mask.data[my * mask.width + mx] / 255 : 0;
        }
        let v = tip[k];
        if (v > 0 && grain) v *= grainCatch(grain.at(rect.x + xx + 0.5, rect.y + yy + 0.5), grainDepthAt(grain, this.depth, this.grainResponse, rect.x + xx + 0.5, rect.y + yy + 0.5), d.pressure);
        tip[k] = Math.round(tip[k] * COVERAGE_STEPS) / COVERAGE_STEPS;
        cov[k] = Math.round(v * COVERAGE_STEPS) / COVERAGE_STEPS;
      }
    }
    return { tip, cov };
  }

  private dab(copy: number, d: PenDab, rect: RasterRect): void {
    const { world, laneId, brush } = this.init;
    const wet = brush.wet;
    const st = this.states[copy];
    const { tip, cov } = this.coverage(d, rect);
    // How hard this dab works: flow, pressure (pressureOpacity) and the tip's opacity.
    const k = Math.round(Math.min(1, d.alpha * d.opacity * brush.tip.opacity) * COVERAGE_STEPS) / COVERAGE_STEPS;
    if (!(k > 0)) return;
    switch (wet.tool) {
      case 'vortex':
      case 'paint': {
        if (brush.ghost) {
          const smear = brush.ghost.smear;
          if (wet.pigment > 0) {
            if (this.restartGhost && !world.hasGhost(laneId)) this.restartGhost();
            this.medium.options.light = this.medium.options.mass;
            this.medium.deposit(rect, cov, k, this.init.color, null);
          } else {
            this.medium.options.light = 0;
            world.paint(laneId, rect, cov, this.medium.options.water * k * (wet.water > 0 ? 1 : 0), null);
          }
          if (smear > 0) {
            const rw = Math.max(wet.rewet, 0.6) * smear;
            if (rw > 0) world.rewet(laneId, rect, cov, rw * k * 0.5, this.init.paperColor, true);
            if (st.last) world.drag(laneId, rect, tip, d.x - st.last.x, d.y - st.last.y, smear * k);
          }
          break;
        }
        const ex = st.exchange!;
        this.medium.options.light = this.lightBase * (brush.light.pressure ? d.pressure : 1);
        let flow = 1;
        const effect = this.init.effect;
        if (effect) {
          // Effect paint: the brush is loaded with the effect's colour at the dab's centre; each pixel takes its own.
          sampleEffectAt(effect, d.x, d.y, this.centre, d);
          ex.setReservoirColor(this.centre[0], this.centre[1], this.centre[2]);
        } else if (this.sampler) {
          // Gradient paint: this dab's pigment.
          const g = this.sampler.dab(d, this.sample);
          ex.setReservoirColor(g.rgb[0], g.rgb[1], g.rgb[2]);
          flow = g.alpha;
        }
        ex.pickUp(this.medium.sample(rect, tip));
        const total = ex.paint(this.paint);
        if (total > 0 && flow > 0 && effect) {
          const ec = cov.slice();
          const field = new Float32Array(ec.length * 3);
          effectDabField(effect, rect, ec, this.centre, this.paint, field, COVERAGE_STEPS, d);
          this.medium.deposit(rect, ec, Math.min(1, total) * k, this.paint, null, field);
          this.init.film?.depositFor(brush, rect, ec, Math.min(1, total) * k, d.pressure, d.direction);
        } else if (total > 0 && flow > 0) {
          this.medium.deposit(rect, cov, Math.min(1, total) * k * flow, this.paint, null);
          this.init.film?.depositFor(brush, rect, cov, Math.min(1, total) * k * flow, d.pressure, d.direction);
        } else world.paint(laneId, rect, cov, this.medium.options.water * k, null);
        ex.drain();
        if (wet.rewet > 0) world.rewet(laneId, rect, cov, wet.rewet * k * 0.15, this.init.paperColor);
        if (brush.livePatterns) {
          world.seedLivePatterns(
            laneId,
            d.x,
            d.y,
            Math.max(2, d.radius),
            (this.init.seed + this.dabCount * 131 + copy * 997) | 0,
            Math.max(0.65, d.pressure),
            brush.livePatterns
          );
        }
        break;
      }
      case 'water': {
        world.paint(laneId, rect, cov, this.medium.options.water * k * (wet.water > 0 ? 1 : 0), null);
        if (wet.rewet > 0) world.rewet(laneId, rect, cov, wet.rewet * k * 0.15, this.init.paperColor);
        break;
      }
      case 'dry':
        world.remove(laneId, rect, cov, wet.strength * 0.35 * k, 0, 0, wet.strength * 0.35 * k);
        break;
      case 'blow': {
        // Along the direction of travel (dab directions are counter-clockwise with y up).
        const s = wet.strength * 0.08 * k;
        world.push(laneId, rect, cov, Math.cos(d.direction) * s, -Math.sin(d.direction) * s);
        break;
      }
      case 'blend':
        world.blend(laneId, rect, cov, wet.strength * k);
        break;
      case 'smudge': {
        if (st.last) world.drag(laneId, rect, cov, d.x - st.last.x, d.y - st.last.y, wet.strength * k);
        break;
      }
      case 'blot':
        world.remove(laneId, rect, cov, wet.strength * 0.8 * k, wet.strength * 0.6 * k, wet.strength * 0.15 * k, wet.strength * 0.5 * k);
        this.init.film?.erase(rect, cov, wet.strength * 0.6 * k);
        break;
    }
    st.last = d;
  }
}

/** The wet settings each medium gives a layer the first time it holds wet paint. */
export const WET_MEDIUM_PARAMS: Readonly<Record<WetMediumKind, Partial<WetParams>>> = {
  watercolor: {},
  gouache: { viscosity: 0.45, evaporation: 0.1, edgeDarkening: 0.15, granulation: 0.1, bloom: 0.1, bleed: 0.15, pickup: 0.5, pigmentWeight: 0.5 },
  oil: { viscosity: 0.95, evaporation: 0.03, edgeDarkening: 0, granulation: 0, bloom: 0, bleed: 0.08, pickup: 0.6, fixture: 0.02, pigmentWeight: 0.8 },
};

/** Settings of one wet layer (saved with the document). */
export interface WetLayerSettings {
  params: WetParams;
  flow: WetFlowSpec;
  livePatterns?: LivePatternsSettings | null;
  ghost?: WetGhostState | null;
}

/** One wet layer as tools describe it. */
export interface WetLayerInfo {
  layerId: string;
  /** Surface water anywhere on the layer. */
  wet: boolean;
  /** Cells with surface water. */
  wetCells: number;
  /** Where the surface water is, or `null`. */
  wetBounds: RasterRect | null;
  /** 256 px tiles being simulated. */
  activeTiles: number;
  params: WetParams;
  flow: WetFlowSpec;
  livePatterns?: LivePatternsSettings | null;
  /** Active ghost fade on the layer (`remaining` seconds of simulated time), when one is fading. */
  ghost?: { remaining: number };
}

/** An event recorded with the clock it happened at (strokes are recorded separately), for replays. */
export interface WetEvent {
  clock: number;
  /** How many strokes were recorded before it (where it falls between strokes in a replay). */
  at?: number;
  kind: 'dry' | 'tilt' | 'params' | 'flow' | 'wet-paper' | 'live-patterns' | 'seed-live-patterns' | 'ghost-release' | 'ghost-keep';
  layerId?: string;
  data?: unknown;
}

export interface PaintWetHost {
  canvas(): { width: number; height: number };
  paper(): PaperSettings;
  /** The layer's current pixels (`null` when it is not a pixel layer). */
  layerSurface(id: string): TiledSurface | null;
  /** Shows new pixels for wet layers (not an undo step); `rects` are where they changed. */
  updateSurfaces(surfaces: ReadonlyMap<string, TiledSurface>, rects: RasterRect[]): void;
  /** The layer's light paint (one channel), or `null` without any. */
  layerLight(id: string): TiledSurface | null;
  /** Shows new light paint for wet layers (not an undo step); the next `updateSurfaces` redraws. */
  updateLights(lights: ReadonlyMap<string, TiledSurface>): void;
  /** The layer's thick height map (one channel), or `null` without any. */
  layerHeight?(id: string): TiledSurface | null;
  /** Shows new thick height maps for wet layers with live pattern relief (not an undo step). */
  updateHeights?(heights: ReadonlyMap<string, TiledSurface>): void;
  /** The paint dried while time passed (the editor records nothing, it just redraws). */
  changed(): void;
}

export interface PaintWetOptions extends WetWorldOptions {
  /** Steps per second while time runs (default 120). */
  speed?: number;
  /** Bytes of wet snapshots kept for undo (default 512 MB). */
  undoMemory?: number;
  /**
   * Engine B, the WebGPU accelerator for large wet areas: `auto` (default: used when WebGPU is
   * there and at least `gpuMinTiles` tiles are wet) or `off` (the CPU does everything).
   */
  gpu?: WetGpuMode;
  /** Live 256 px tiles at which the GPU takes over (default 16, a fully wet 1024² canvas). */
  gpuMinTiles?: number;
  /** The WebGPU to use (default `navigator.gpu`; tests pass Node's). */
  gpuProvider?: WetGpuProvider | null;
}

/** Whether Engine B (WebGPU) may run: `auto`, or `off` to force the CPU. */
export type WetGpuMode = 'auto' | 'off';
export const WET_GPU_MODES: readonly WetGpuMode[] = ['auto', 'off'];

/**
 * Engine B as panels and tools show it. `state`: `off` (forced to the CPU), `not-started` (it
 * starts with the first wet stroke), `starting`, `unavailable` (no usable WebGPU: see `reason`),
 * `standby` (ready; the wet area is below `minTiles`), `active` (the GPU shades the wet paint), or
 * `failed` (it stopped: see `reason`). The CPU stays the authority in every state.
 */
export interface WetEngineInfo {
  mode: WetGpuMode;
  state: 'off' | 'not-started' | 'starting' | 'unavailable' | 'standby' | 'active' | 'failed';
  reason: string | null;
  /** The GPU, when known. */
  adapter: string | null;
  /** Most wet tiles the GPU can hold. */
  maxTiles: number;
  /** Live tiles at which the GPU takes over. */
  minTiles: number;
  /** Live tiles now (all wet layers). */
  activeTiles: number;
  /** The CPU kernel (the authority), or `null` before the first wet stroke. */
  cpu: WetBackendInfo | null;
}

/** Steps the GPU may show ahead of the CPU between strokes (the longest CPU batch then). */
export const GPU_LEAD = 16;

/** Tiles reshaded per frame at most (the rest catch up over the next frames). */
const DISPLAY_TILES_PER_TICK = 24;

/** The paint editor's wet layers: one `WetWorld` per canvas, its settings and time. */
export class PaintWetLayers {
  world: WetWorld | null = null;
  tilt: WetTilt = { ...FLAT };
  readonly settings = new Map<string, WetLayerSettings>();
  readonly patterns = new Map<string, LivePatternField>();
  paused = false;
  /** Wet strokes dry as soon as they end (one undo step with the stroke). */
  instantDry = false;
  speed: number;
  overlay = false;
  readonly undoMemory: number;
  /** The live wet stroke, if any. */
  driver: WetStrokeDriver | null = null;
  private lastTick: number | null = null;
  private ticking: Promise<void> | null = null;
  private stepsOwed = 0;
  private displaying: Promise<void> | null = null;
  private holdingTicks = 0;
  private leadAt = 0;
  gpuMode: WetGpuMode;
  gpuMinTiles: number;
  private gpu: WetGpuEngine | null = null;
  private gpuSupport: WetGpuSupport | null = null;
  private gpuStarting: Promise<void> | null = null;
  /** The clock while there is no world: a world made later starts at it, and dropping one keeps its clock here. */
  private clockBase = 0;

  constructor(
    private readonly host: PaintWetHost,
    private readonly options: PaintWetOptions = {}
  ) {
    this.speed = Math.max(1, Math.min(2000, options.speed ?? 120));
    this.undoMemory = Math.max(0, options.undoMemory ?? 512 * 1024 * 1024);
    this.gpuMode = options.gpu === 'off' ? 'off' : 'auto';
    this.gpuMinTiles = Math.max(1, Math.floor(options.gpuMinTiles ?? 16));
  }

  // --- Engine B ------------------------------------------------------------------

  /** Starts the GPU engine for the world (once; it may turn out unavailable). */
  private startGpu(): void {
    if (this.gpuMode === 'off' || this.gpu || this.gpuStarting || this.gpuSupport) return;
    const provider = this.options.gpuProvider === undefined ? findWebGpu() : this.options.gpuProvider;
    this.gpuStarting = createWetGpuEngine(provider)
      .then(({ engine, support }) => {
        this.gpuSupport = support;
        if (!engine) return;
        if (this.gpuMode === 'off' || !this.world) {
          engine.destroy();
          this.gpuSupport = null;
          return;
        }
        this.gpu = engine;
        this.world.gpuMinTiles = this.gpuMinTiles;
        this.world.attachGpu(engine);
      })
      .finally(() => {
        this.gpuStarting = null;
        this.host.changed();
      });
  }

  /** Resolves once the GPU engine has started or turned out unavailable. */
  async gpuReady(): Promise<WetEngineInfo> {
    if (this.gpuStarting) await this.gpuStarting;
    return this.engineInfo();
  }

  /** `auto`: use the GPU for large wet areas when there is one; `off`: the CPU only. */
  setGpu(mode: WetGpuMode, minTiles?: number): WetEngineInfo {
    if (minTiles !== undefined) {
      this.gpuMinTiles = Math.max(1, Math.floor(minTiles));
      if (this.world) this.world.gpuMinTiles = this.gpuMinTiles;
    }
    if (mode === this.gpuMode) return this.engineInfo();
    this.gpuMode = mode;
    if (mode === 'off') {
      this.world?.attachGpu(null);
      this.gpu?.destroy();
      this.gpu = null;
      this.gpuSupport = null;
    } else if (this.world) this.startGpu();
    return this.engineInfo();
  }

  engineInfo(): WetEngineInfo {
    const w = this.world;
    const base = { mode: this.gpuMode, adapter: this.gpuSupport?.adapter ?? null, maxTiles: this.gpuSupport?.maxSlots ?? 0, minTiles: this.gpuMinTiles, activeTiles: w?.activeTiles() ?? 0, cpu: this.backend() };
    if (this.gpuMode === 'off') return { ...base, state: 'off', reason: 'Forced to the CPU.' };
    if (this.gpuStarting) return { ...base, state: 'starting', reason: null };
    if (w?.gpuError) return { ...base, state: 'failed', reason: w.gpuError };
    if (this.gpuSupport && !this.gpuSupport.supported) return { ...base, state: 'unavailable', reason: this.gpuSupport.reason };
    if (!this.gpu) return { ...base, state: 'not-started', reason: 'Starts with the first wet stroke.' };
    if (w?.gpuActive) return { ...base, state: 'active', reason: null };
    return { ...base, state: 'standby', reason: `The GPU takes over at ${this.gpuMinTiles} wet tiles (256 px).` };
  }

  /**
   * The simulation clock (steps). It never goes back on its own: a world made again (after a
   * resize, a new canvas, or once all paint dried and the world was dropped) goes on from it, so
   * the clocks a document logs only grow. Only opening a document (`setClock`) or undo (a restored
   * snapshot) sets it back.
   */
  get clock(): number {
    return this.world?.clock ?? this.clockBase;
  }

  /**
   * Sets the clock while nothing is wet (no world, or one without wet layers): opening a document
   * (its saved clock), a replay catching up, a restored checkpoint. `false` when there is wet paint.
   */
  setClock(clock: number): boolean {
    const c = Math.max(0, Math.floor(clock));
    const w = this.world;
    if (w) {
      if (w.laneIds().length || w.busy) return w.clock === c;
      w.clock = c;
    }
    this.clockBase = c;
    return true;
  }

  /** The world (made on first use, at the canvas size). */
  ensureWorld(): WetWorld {
    const { width, height } = this.host.canvas();
    if (this.world && (this.world.width !== width || this.world.height !== height)) {
      // Undo or redo across a canvas size change: a world without wet paint is made again at the new size.
      if (this.world.laneIds().length) throw new Error('The wet world is the wrong size; dry the paint before resizing the canvas.');
      this.dropWorld();
    }
    if (!this.world) this.world = this.makeWorld(width, height, this.host.paper());
    return this.world;
  }

  private makeWorld(width: number, height: number, paper: PaperSettings): WetWorld {
    const world = new WetWorld(width, height, wetPaperInput(paper, { spec: this.surfaceTerrain, width, height }), { kernel: this.options.kernel, threads: this.options.threads });
    world.clock = this.clockBase;
    world.setTilt(this.effectiveTilt());
    world.gpuMinTiles = this.gpuMinTiles;
    if (this.gpu) world.attachGpu(this.gpu);
    else this.startGpu();
    return world;
  }

  /**
   * Whether `extend` can keep the wet paint when the canvas grows by `left` / `top` on those
   * sides: the shift has to be whole wet tiles (256 px), and no wet stroke may be live.
   */
  canExtend(left: number, top: number): boolean {
    return left % WET_TILE === 0 && top % WET_TILE === 0 && !this.driver;
  }

  /**
   * Keeps the wet paint while the canvas grows to `width`×`height` by `left` / `top` on those
   * sides (`canExtend` must hold): the world is made again at the new size with every wet layer
   * moved by (left, top), still wet, its base and flow map with it; `paper` is the new
   * document's paper (its grain moved with the paint). Wet settings' flow centres move too. The
   * caller shows the layers again (`syncDisplays`) once the document is the new size.
   */
  extend(width: number, height: number, left: number, top: number, paper: PaperSettings): void {
    if (!this.canExtend(left, top)) throw new Error('Wet paint only moves by whole 256 px tiles, between strokes.');
    for (const [id, s] of this.settings) if (s.flow.center) this.settings.set(id, { ...s, flow: { ...s.flow, center: { x: s.flow.center.x + left, y: s.flow.center.y + top } } });
    const tx0 = left / WET_TILE;
    const ty0 = top / WET_TILE;
    for (const [id, f] of this.patterns) {
      const moved = moveLivePatternSnapshot(f.snapshot(), { width, height }, tx0, ty0);
      const next = new LivePatternField(width, height);
      next.restore(moved);
      this.patterns.set(id, next);
    }
    const old = this.world;
    const snap = old?.laneIds().length ? old.snapshot() : null;
    this.dropWorld();
    this.lastTick = null;
    this.stepsOwed = 0;
    if (!old || !snap) return;
    const moved = moveWetSnapshot(snap, old, { width, height }, left, top, (l) => {
      const flow = this.settings.get(l.id)?.flow;
      return {
        base: translateSurface(l.base, left, top),
        ...(l.light ? { light: translateSurface(l.light, left, top) } : {}),
        flow: l.flow && flow && flow.kind !== 'none' ? flowField(flow, width, height) : l.flow,
      };
    });
    this.world = this.makeWorld(width, height, paper);
    this.world.restore(moved);
    // The surface's current is laid out on the canvas (its centre is the canvas centre).
    if (this.surfaceFlow || this.groundShaped()) this.applySurfaceFlow();
    if (this.surfaceClock || this.surfaceWater) this.applySurfaceParams();
    for (const id of this.world.laneIds()) this.patterns.set(id, this.world.livePatternField(id));
  }

  /** Whether any layer (or `layerId`) has wet paint. */
  isWet(layerId?: string): boolean {
    const w = this.world;
    if (!w) return false;
    if (layerId !== undefined) return w.hasLane(layerId) && w.isActive(layerId);
    return w.laneIds().some((id) => w.isActive(id));
  }

  /** Layers holding a wet layer (wet or drying). */
  wetLayerIds(): string[] {
    return this.world?.laneIds() ?? [];
  }

  /** Whether a batch is running (edits wait). */
  get busy(): boolean {
    return Boolean(this.world?.busy);
  }

  /** Resolves when no batch is running. */
  async idle(): Promise<void> {
    while (this.ticking || this.displaying) {
      // A lead frame's failure is its own (the next batch reshades); waiting just lets it settle.
      if (this.ticking) await this.ticking;
      else await this.displaying!.catch(() => undefined);
    }
  }

  /**
   * Holds display ticks while waiting for the running batch to settle, so an animation frame does
   * not start another worker batch ahead of a pointer-down stroke. Call the returned function in
   * `finally`.
   */
  async whenIdleForEdit(): Promise<() => void> {
    this.holdingTicks++;
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      this.holdingTicks = Math.max(0, this.holdingTicks - 1);
    };
    try {
      while (this.busy || this.ticking || this.displaying) await this.idle();
      return release;
    } catch (e) {
      release();
      throw e;
    }
  }

  settingsOf(layerId: string, medium: WetMediumKind = 'watercolor'): WetLayerSettings {
    let s = this.settings.get(layerId);
    if (!s) {
      s = { params: normalizeWetParams(WET_MEDIUM_PARAMS[medium], DEFAULT_WET_PARAMS), flow: { ...DEFAULT_FLOW }, livePatterns: null };
      this.settings.set(layerId, s);
    }
    return s;
  }

  patternFieldOf(layerId: string): LivePatternField {
    const { width, height } = this.host.canvas();
    let f = this.patterns.get(layerId);
    if (!f) {
      f = new LivePatternField(width, height);
      const s = this.settings.get(layerId)?.livePatterns;
      if (s) f.configure(s);
      this.patterns.set(layerId, f);
    } else if (f.width !== width || f.height !== height) {
      f.resize(width, height);
    }
    return f;
  }

  /** Puts a layer in the world (its current pixels become the base under the wet paint). */
  ensureLane(layerId: string, medium?: WetMediumKind): WetWorld {
    const w = this.ensureWorld();
    const lp = this.patternFieldOf(layerId);
    if (!w.hasLane(layerId)) {
      const base = this.host.layerSurface(layerId) ?? new TiledSurface(4, new Map(), 0);
      const s = this.settingsOf(layerId, medium);
      w.ensureLane(layerId, { params: this.laneParams(s.params), base, light: this.host.layerLight(layerId), ghost: s.ghost, livePatterns: lp });
      if (s.flow.kind !== 'none' || this.surfaceFlow || this.shaped(layerId)) this.applyFlow(layerId);
    }
    return w;
  }

  /**
   * The surface's current (#962): a flow map every wet layer without its own runs with, so a new
   * layer takes on the ground's current. `null` when the surface sets none.
   */
  surfaceFlow: WetFlowSpec | null = null;

  /** Sets the surface's current and runs the layers without their own flow map on it. Returns whether it changed. */
  setSurfaceFlow(spec: WetFlowSpec | null): boolean {
    const next = spec && spec.kind !== 'none' ? normalizeFlow(spec) : null;
    if (JSON.stringify(next) === JSON.stringify(this.surfaceFlow)) return false;
    this.surfaceFlow = next;
    this.applySurfaceFlow();
    return true;
  }

  /** Runs every lane without its own flow map on the surface's current (or none); with a terrain, every lane. */
  private applySurfaceFlow(): void {
    if (!this.world) return;
    for (const id of this.world.laneIds()) if (this.shaped(id) || this.settingsOf(id).flow.kind === 'none') this.applyFlow(id);
  }

  /**
   * The surface's terrain (#962): its downhill is added to every wet layer's flow map. `null` when
   * the surface sets none.
   */
  surfaceTerrain: WetTerrainSpec | null = null;

  /** Sets the surface's terrain and runs every lane on it. Returns whether it changed. */
  setSurfaceTerrain(spec: WetTerrainSpec | null): boolean {
    const next = spec ? normalizeTerrain(spec) : null;
    if (JSON.stringify(next) === JSON.stringify(this.surfaceTerrain)) return false;
    this.surfaceTerrain = next;
    if (this.world) {
      // The terrain shapes the paper the water runs on as well as pushing it.
      this.world.setPaper(this.paperInput(this.world));
      for (const id of this.world.laneIds()) this.applyFlow(id);
    }
    return true;
  }

  /** The host's paper as `world` reads it, with the surface terrain's height. */
  private paperInput(world: WetWorld): WetPaperInput {
    return wetPaperInput(this.host.paper(), { spec: this.surfaceTerrain, width: world.width, height: world.height });
  }

  /**
   * The surface's magnetism (#963): how strongly the document's magnets pull ordinary wet pigment
   * (-1..1; below 0 pushes it away) and the magnets themselves. `null` when the surface sets none.
   */
  surfaceMagnets: { magnetism: number; magnets: WetMagnetPull[] } | null = null;

  /** Sets the surface's magnetism and the magnets it acts through. Returns whether it changed. */
  setSurfaceMagnets(spec: { magnetism: number; magnets: readonly WetMagnetPull[] } | null): boolean {
    const next = spec && spec.magnetism !== 0 && spec.magnets.length ? { magnetism: spec.magnetism, magnets: spec.magnets.map((m) => ({ x: m.x, y: m.y, strength: m.strength, radius: m.radius })) } : null;
    if (JSON.stringify(next) === JSON.stringify(this.surfaceMagnets)) return false;
    this.surfaceMagnets = next;
    if (this.world) for (const id of this.world.laneIds()) this.applyFlow(id);
    return true;
  }

  /**
   * The surface's clock (#965): how fast wet time runs on this ground (`rate`, 0.25..4) and how
   * thirstily it drinks the water (`drink`, 0..1, added to every lane's evaporation). `null` when the
   * surface sets none.
   */
  surfaceClock: { rate: number; drink: number } | null = null;

  /** Sets the surface's clock and gives every lane its drink. Returns whether it changed. */
  setSurfaceClock(spec: { rate: number; drink: number } | null): boolean {
    const next = spec && (spec.rate !== 1 || spec.drink !== 0) ? { rate: spec.rate, drink: spec.drink } : null;
    if (JSON.stringify(next) === JSON.stringify(this.surfaceClock)) return false;
    this.surfaceClock = next;
    this.applySurfaceParams();
    return true;
  }

  /** Wet steps per second of wall time on this ground: `speed` times the surface clock's rate. */
  stepRate(): number {
    return this.speed * (this.surfaceClock?.rate ?? 1);
  }

  /** A lane's params as the world runs them: its own, with the surface's drink added to evaporation. */
  private laneParams(params: WetParams): WetParams {
    const water = this.surfaceWater;
    const drink = this.surfaceClock?.drink ?? 0;
    if (!water && !(drink > 0)) return params;
    const viscosity = water ? Math.min(params.viscosity, water.viscosity) : params.viscosity;
    const evaporation = Math.min(1, (water ? Math.min(params.evaporation, water.evaporation) : params.evaporation) + drink);
    return { ...params, viscosity, evaporation };
  }

  /**
   * The surface's water (#962): caps on every lane's viscosity and evaporation, so the ground's
   * current, terrain or tilt has thin, slow-drying water to move. `null` when the surface sets none.
   */
  surfaceWater: { viscosity: number; evaporation: number } | null = null;

  /** Sets the surface's water caps and gives every lane its params. Returns whether it changed. */
  setSurfaceWater(spec: { viscosity: number; evaporation: number } | null): boolean {
    const next = spec && (spec.viscosity < 1 || spec.evaporation < 1) ? { viscosity: spec.viscosity, evaporation: spec.evaporation } : null;
    if (JSON.stringify(next) === JSON.stringify(this.surfaceWater)) return false;
    this.surfaceWater = next;
    this.applySurfaceParams();
    return true;
  }


  private applySurfaceParams(): void {
    if (!this.world) return;
    for (const id of this.world.laneIds()) this.world.setParams(id, this.laneParams(this.settingsOf(id).params));
  }

  /** Whether the ground itself moves wet paint on every lane (a terrain or magnetism). */
  private groundShaped(): boolean {
    return Boolean(this.surfaceTerrain || this.surfaceMagnets);
  }

  /** Whether something besides the flow map moves this lane's paint: the ground, or a gravity well on it. */
  private shaped(layerId: string): boolean {
    return this.groundShaped() || this.gravityWells.has(layerId);
  }

  /** Gravity wells (#840) by layer, as the water feels them. */
  gravityWells = new Map<string, WetGravityPull[]>();

  /** Every layer that has had a gravity well, whose flow map a restored snapshot may hold stale. */
  private wellLanes = new Set<string>();

  /** Sets the gravity wells by layer and runs the lanes whose wells changed on them. Returns whether any changed. */
  setGravityWells(byLayer: ReadonlyMap<string, readonly WetGravityPull[]>): boolean {
    const changed = new Set<string>();
    for (const id of new Set([...this.gravityWells.keys(), ...byLayer.keys()])) {
      if (JSON.stringify(this.gravityWells.get(id) ?? null) !== JSON.stringify(byLayer.get(id) ?? null)) changed.add(id);
    }
    if (!changed.size) return false;
    for (const id of changed) this.wellLanes.add(id);
    this.gravityWells = new Map([...byLayer].filter(([, list]) => list.length > 0).map(([id, list]) => [id, list.map((w) => ({ ...w, points: w.points.map((p) => ({ x: p.x, y: p.y })) }))]));
    if (this.world) for (const id of changed) if (this.world.hasLane(id)) this.applyFlow(id);
    return true;
  }

  /** Runs the lanes again whose wells cancel the tilt, after the tilt changed. */
  private tiltChangedForWells(): void {
    if (!this.world) return;
    for (const [id, list] of this.gravityWells) if (list.some((w) => w.override > 0) && this.world.hasLane(id)) this.applyFlow(id);
  }

  /** The ground's own pull on wet paint: the terrain's downhill plus the magnets', or `null`. */
  private groundField(width: number, height: number): WetFlowField | null {
    const terrain = this.surfaceTerrain ? terrainField(this.surfaceTerrain, width, height) : null;
    const magnets = this.surfaceMagnets ? magnetField(this.surfaceMagnets.magnets, this.surfaceMagnets.magnetism) : null;
    return magnets ? withTerrain(terrain, 1, magnets) : terrain;
  }

  /** Gives a lane its flow map: its own, else the surface's current, else none; plus the ground's own pull. */
  private applyFlow(layerId: string): void {
    const s = this.settingsOf(layerId);
    const spec = s.flow.kind !== 'none' ? s.flow : this.surfaceFlow;
    const { width, height } = this.host.canvas();
    const field = spec ? flowField(spec, width, height) : null;
    const ground = this.groundField(width, height);
    const wells = this.gravityWells.get(layerId);
    const pull = wells ? gravityField(wells, tiltAccel(this.effectiveTilt())) : null;
    const terrain = pull ? (ground ? withTerrain(ground, 1, pull) : pull) : ground;
    if (terrain) this.world?.setFlow(layerId, withTerrain(field, spec ? spec.strength : 0, terrain), 1);
    else this.world?.setFlow(layerId, field, spec ? spec.strength : s.flow.strength);
  }

  setParams(layerId: string, update: Partial<WetParams>): WetParams {
    const s = this.settingsOf(layerId);
    s.params = normalizeWetParams(update, s.params);
    if (this.world?.hasLane(layerId)) this.world.setParams(layerId, this.laneParams(s.params));
    return { ...s.params };
  }

  setFlow(layerId: string, update: Partial<WetFlowSpec>): WetFlowSpec {
    const s = this.settingsOf(layerId);
    s.flow = normalizeFlow(update, s.flow);
    if (this.world?.hasLane(layerId)) this.applyFlow(layerId);
    return { ...s.flow };
  }

  setLivePatterns(layerId: string, update: LivePatternsInput | null): LivePatternsSettings | null {
    const s = this.settingsOf(layerId);
    const f = this.patternFieldOf(layerId);
    if (update === null) {
      f.clear();
      s.livePatterns = null;
      if (this.world?.hasLane(layerId)) this.syncDisplays();
      return null;
    }
    const next = this.world?.hasLane(layerId) ? this.world.setLivePatterns(layerId, update) : f.configure(update);
    s.livePatterns = { ...next };
    this.syncDisplays();
    return { ...next };
  }

  seedLivePatterns(
    layerId: string,
    points: ReadonlyArray<{ x: number; y: number; strength?: number }>,
    radius: number,
    seed = 1,
    settings?: LivePatternsInput
  ): { seededCells: number; stats: LivePatternStats } {
    const s = this.settingsOf(layerId);
    const f = this.patternFieldOf(layerId);
    if (settings) {
      const next = this.world?.hasLane(layerId) ? this.world.setLivePatterns(layerId, settings) : f.configure(settings);
      s.livePatterns = { ...next };
    } else if (!f.enabled) {
      const next = this.world?.hasLane(layerId) ? this.world.setLivePatterns(layerId, s.livePatterns ?? {}) : f.configure(s.livePatterns ?? {});
      s.livePatterns = { ...next };
    }
    let seededCells = 0;
    const hasLane = Boolean(this.world?.hasLane(layerId));
    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      const str = p.strength ?? 1;
      const ptSeed = (seed + i * 7919) | 0;
      if (hasLane) {
        seededCells += this.world!.seedLivePatterns(layerId, p.x, p.y, radius, ptSeed, str);
      } else {
        seededCells += f.seedDisc(p.x, p.y, radius, ptSeed, str);
      }
    }
    this.syncDisplays();
    return { seededCells, stats: this.livePatternStats(layerId) };
  }

  livePatternStats(layerId: string): LivePatternStats {
    const f = this.patterns.get(layerId);
    if (f?.enabled) {
      const s = this.settingsOf(layerId);
      if (!s.livePatterns) s.livePatterns = { ...f.settings };
    }
    if (this.world?.hasLane(layerId)) return this.world.livePatternStats(layerId);
    if (f) return f.stats(() => false);
    const cfg = this.settings.get(layerId)?.livePatterns ?? null;
    return {
      enabled: Boolean(cfg),
      settings: normalizeLivePatterns(cfg ?? {}),
      activeTiles: 0,
      patternCells: 0,
      wetPatternCells: 0,
      meanV: 0,
      maxV: 0,
      bounds: null,
    };
  }

  setTilt(update: Partial<WetTilt>): WetTilt {
    this.tilt = normalizeTilt(update, this.tilt);
    this.world?.setTilt(this.effectiveTilt());
    this.tiltChangedForWells();
    return { ...this.tilt };
  }

  /**
   * The surface's tilt bias (#963), added to the canvas tilt (`tilt`, which a host may drive from a
   * device's accelerometer) for the water. Flat when the surface sets none.
   */
  tiltBias: WetTilt = { ...FLAT };

  /** Sets the surface's tilt bias. Returns whether it changed. */
  setTiltBias(bias: WetTilt | undefined): boolean {
    const next = bias ? normalizeTilt(bias) : { ...FLAT };
    if (next.angle === this.tiltBias.angle && next.direction === this.tiltBias.direction) return false;
    this.tiltBias = next;
    this.world?.setTilt(this.effectiveTilt());
    this.tiltChangedForWells();
    return true;
  }

  /** The tilt the water runs down: the canvas tilt plus the surface's bias. */
  effectiveTilt(): WetTilt {
    return combineTilt(this.tilt, this.tiltBias);
  }

  /** The paper changed. */
  paperChanged(): void {
    this.world?.setPaper(this.paperInput(this.world));
  }

  /** A layer as tools describe it. */
  info(layerId: string): WetLayerInfo {
    const s = this.settingsOf(layerId);
    const f = this.patterns.get(layerId);
    if (f?.enabled && !s.livePatterns) s.livePatterns = { ...f.settings };
    const st: WetLaneStats | null = this.world?.hasLane(layerId) ? this.world.stats(layerId) : null;
    const g = this.world?.hasLane(layerId) ? this.world.getGhost(layerId) : s.ghost ?? null;
    return {
      layerId,
      wet: Boolean(st && st.wetCells > 0),
      wetCells: st?.wetCells ?? 0,
      wetBounds: st?.wetBounds ?? null,
      activeTiles: st?.activeTiles ?? 0,
      params: { ...s.params },
      flow: { ...s.flow },
      livePatterns: s.livePatterns ? { ...s.livePatterns } : null,
      ...(g ? { ghost: { remaining: Math.round(((g.remaining * FREE_INTERVAL) / this.speed) * 100) / 100 } } : {}),
    };
  }

  backend(): WetBackendInfo | null {
    return this.world?.backend() ?? null;
  }

  /** Shows the current wet pixels (at most `maxTiles` reshaded per layer). */
  syncDisplays(maxTiles = Infinity): RasterRect[] {
    const w = this.world;
    this.syncHeights();
    if (!w) return [];
    const surfaces = new Map<string, TiledSurface>();
    const rects: RasterRect[] = [];
    for (const id of w.laneIds()) {
      const f = this.patterns.get(id);
      if (f?.enabled) this.settingsOf(id).livePatterns = { ...f.settings };
      const d = w.display(id, maxTiles);
      if (this.host.layerSurface(id) !== d.surface) surfaces.set(id, d.surface);
      rects.push(...d.changed);
    }
    this.syncLights();
    if (surfaces.size) this.host.updateSurfaces(surfaces, rects);
    return rects;
  }

  /** Like `syncDisplays`, shading on the GPU when Engine B is active (all stale tiles at once). */
  async syncDisplaysGpu(maxCpuTiles: number, lead = false): Promise<RasterRect[]> {
    const w = this.world;
    this.syncHeights();
    if (!w) return [];
    const surfaces = new Map<string, TiledSurface>();
    const rects: RasterRect[] = [];
    for (const id of w.laneIds()) {
      const f = this.patterns.get(id);
      if (f?.enabled) this.settingsOf(id).livePatterns = { ...f.settings };
      const d = await w.displayGpu(id, maxCpuTiles, lead);
      if (!w.hasLane(id)) continue;
      if (this.host.layerSurface(id) !== d.surface) surfaces.set(id, d.surface);
      rects.push(...d.changed);
    }
    this.syncLights();
    if (surfaces.size) this.host.updateSurfaces(surfaces, rects);
    return rects;
  }

  /** Updates thick height maps for any layers with live pattern relief (`relief > 0`). */
  private syncHeights(): void {
    if (!this.host.layerHeight || !this.host.updateHeights) return;
    const heights = new Map<string, TiledSurface>();
    for (const [id, f] of this.patterns) {
      if (!f.enabled || !(f.settings.relief > 0) || f.tiles.size === 0) continue;
      const cur = this.host.layerHeight(id) ?? new TiledSurface(1, new Map(), 0);
      const next = f.applyReliefHeight(cur);
      if (next !== cur) heights.set(id, next);
    }
    if (heights.size) this.host.updateHeights(heights);
  }

  /** Shows each wet layer's live light paint (the light under it with the wet light shaded in). */
  private syncLights(): void {
    const w = this.world;
    if (!w) return;
    const lights = new Map<string, TiledSurface>();
    for (const id of w.laneIds()) {
      const l = w.lightDisplay(id);
      if (l && this.host.layerLight(id) !== l) lights.set(id, l);
    }
    if (lights.size) this.host.updateLights(lights);
  }

  /** Drops the wet layers whose paint has all dried (they become ordinary pixel layers). */
  private retireDry(): void {
    const w = this.world;
    if (!w) return;
    for (const id of w.laneIds()) {
      if (w.isActive(id) || this.driver?.init.laneId === id) continue;
      const base = w.getBase(id);
      const light = w.isLit(id) ? w.getLight(id) : null;
      w.removeLane(id);
      const s = this.settings.get(id);
      if (s?.ghost) delete s.ghost;
      if (light && this.host.layerLight(id) !== light) this.host.updateLights(new Map([[id, light]]));
      this.host.updateSurfaces(new Map([[id, base]]), []);
    }
  }

  /**
   * Advances time by the wall clock (`now` in ms, e.g. `performance.now()`): `speed` steps per
   * second, at most `maxSteps` per call. Call it every frame; it does nothing while paused or dry.
   * Resolves when the steps are done and the display is up to date.
   */
  tick(now: number, maxSteps = 8): Promise<void> {
    if (this.ticking) {
      // Between strokes, while the CPU works through a batch, the GPU shows its steps as they come.
      this.leadFrame(now);
      return this.ticking;
    }
    // The GPU is still shading the last frame: wait for it (edits need not; they just win).
    if (this.displaying) return this.displaying;
    if (this.holdingTicks > 0) {
      this.flushDriver();
      return Promise.resolve();
    }
    const last = this.lastTick;
    this.lastTick = now;
    const w = this.world;
    if (!w || this.paused || last === null) {
      this.flushDriver();
      return Promise.resolve();
    }
    if (!w.isActive()) {
      this.flushDriver();
      this.retireDry();
      return Promise.resolve();
    }
    // Engine B between strokes: longer CPU batches (up to GPU_LEAD steps) that the GPU runs ahead through.
    const lead = w.gpuActive && !this.driver;
    w.gpuLeadMode = lead;
    const most = lead ? Math.max(maxSteps, GPU_LEAD) : maxSteps;
    this.stepsOwed = Math.min(most * 4, this.stepsOwed + ((now - last) / 1000) * this.stepRate());
    const n = Math.min(most, Math.floor(this.stepsOwed));
    this.leadAt = now;
    if (n < 1) {
      this.flushDriver();
      return Promise.resolve();
    }
    this.stepsOwed -= n;
    const run = (async () => {
      try {
        await w.step(n);
      } finally {
        this.ticking = null;
      }
      this.flushDriver();
      // Let a lead frame started during the batch finish shading first (its failure is not this
      // batch's: the shading below covers the same tiles and reports a lost GPU itself).
      if (this.displaying) await this.displaying.catch(() => undefined);
      if (w.gpuActive) {
        const shading = this.syncDisplaysGpu(DISPLAY_TILES_PER_TICK).then(() => undefined);
        this.displaying = shading;
        try {
          await shading;
        } finally {
          if (this.displaying === shading) this.displaying = null;
        }
      } else this.syncDisplays(DISPLAY_TILES_PER_TICK);
      this.retireDry();
      this.host.changed();
    })();
    this.ticking = run;
    return run;
  }

  /** Lead mode: steps the GPU on by the time since the last frame (within the running batch) and shows it. */
  private leadFrame(now: number): void {
    const w = this.world;
    if (!w || this.displaying || this.driver || !w.gpuLeading) return;
    const k = Math.max(1, Math.round(((now - this.leadAt) / 1000) * this.stepRate()));
    if (!w.gpuLead(k)) return;
    this.leadAt = now;
    const shading = this.syncDisplaysGpu(0, true).then(() => this.host.changed());
    this.displaying = shading;
    void shading.finally(() => {
      if (this.displaying === shading) this.displaying = null;
    });
  }

  private flushDriver(): void {
    const d = this.driver;
    if (!d || !this.world) return;
    const rects = d.flush();
    if (rects.length) this.syncDisplays(DISPLAY_TILES_PER_TICK);
    if (d.done) this.onDriverDone?.(d);
  }

  /** Called when a live stroke that ended mid-batch has finished applying. */
  onDriverDone: ((driver: WetStrokeDriver) => void) | null = null;

  /** Steps `steps` times now (agents, tests). Returns the steps run. */
  async advance(steps: number): Promise<number> {
    await this.idle();
    const w = this.world;
    if (!w) return 0;
    // The fastest kernel (it gives the same bits; the TypeScript one is only a stand-in while it loads).
    await w.ready;
    await this.idle();
    const start = w.clock;
    const n = Math.max(0, Math.floor(steps));
    const job = (async () => {
      try {
        await w.step(n);
      } finally {
        this.ticking = null;
      }
    })();
    this.ticking = job;
    await job;
    if (w.gpuActive) await this.syncDisplaysGpu(Infinity);
    else this.syncDisplays();
    this.retireDry();
    return w.clock - start;
  }

  /**
   * Steps `steps` times without shading intermediate display tiles (for background replays that
   * only show the result once caught up). Call `syncDisplays()` when pixels are needed.
   */
  async advanceHeadless(steps: number): Promise<number> {
    await this.idle();
    const w = this.world;
    if (!w) return 0;
    const n = Math.max(0, Math.floor(steps));
    if (n <= 0) return 0;
    if (!w.isActive()) {
      const start = w.clock;
      await w.step(n);
      this.retireDry();
      return w.clock - start;
    }
    await w.ready;
    await this.idle();
    const start = w.clock;
    const job = (async () => {
      try {
        await w.step(n);
      } finally {
        this.ticking = null;
      }
    })();
    this.ticking = job;
    await job;
    this.retireDry();
    return w.clock - start;
  }

  /**
   * Dries at once (everything settles where it is), on one layer or all, optionally only in a
   * rectangle. Returns the layers and rectangles that dried.
   */
  dry(layerId?: string, rect?: RasterRect): Array<{ layerId: string; bounds: RasterRect | null }> {
    const w = this.world;
    if (!w) return [];
    const ids = layerId !== undefined ? (w.hasLane(layerId) ? [layerId] : []) : w.laneIds();
    const out: Array<{ layerId: string; bounds: RasterRect | null }> = [];
    for (const id of ids) out.push({ layerId: id, bounds: w.dry(id, rect) });
    this.syncDisplays();
    this.retireDry();
    return out;
  }

  /** Starts the fade countdown of an agent-triggered ghost on `layerId`. */
  releaseGhost(layerId: string, linger?: number): void {
    const w = this.world;
    if (w?.hasLane(layerId)) w.releaseGhost(layerId, linger, this.speed);
    const s = this.settings.get(layerId);
    if (s?.ghost?.trigger === 'agent') {
      const sec = linger !== undefined ? Math.max(0.5, Math.min(60, linger)) : s.ghost.linger;
      const total = Math.max(1, Math.round((sec * this.speed) / FREE_INTERVAL));
      s.ghost = { ...s.ghost, linger: sec, total, remaining: total, trigger: undefined };
    }
  }

  /** Keeps an unclaimed agent-triggered ghost on `layerId` as ordinary wet paint. */
  keepGhost(layerId: string): void {
    const w = this.world;
    if (w?.hasLane(layerId)) w.keepGhost(layerId);
    const s = this.settings.get(layerId);
    if (s?.ghost) delete s.ghost;
  }

  /** The layer's light paint with all its wet paint dried (`null` without a wet layer or light), without changing anything. */
  bakedLight(layerId: string): TiledSurface | null {
    const w = this.world;
    if (!w?.hasLane(layerId) || !w.isLit(layerId)) return null;
    return w.bakedLight(layerId);
  }

  /** The rectangle of the layer's wet or drying tiles (where flowing on can still change it), or `null`. */
  activeBounds(layerId: string): RasterRect | null {
    const w = this.world;
    if (!w?.hasLane(layerId)) return null;
    let out: RasterRect | null = null;
    for (const r of w.activeRects(layerId)) out = union(out, r);
    return out;
  }

  /** The layer's pixels with all its wet paint dried (deterministic), without changing anything. */
  bakedSurface(layerId: string): TiledSurface | null {
    const w = this.world;
    if (!w?.hasLane(layerId)) return null;
    return w.bakedSurface(layerId);
  }

  /** A snapshot of the world for undo (`null` when there is none). */
  snapshot(): WetSnapshot | null {
    const w = this.world;
    const patterns = new Map<string, LivePatternFieldSnapshot>();
    let patternBytes = 0;
    for (const [id, f] of this.patterns) {
      if (!f.enabled && f.tiles.size === 0) continue;
      const ps = f.snapshot();
      patterns.set(id, ps);
      patternBytes += ps.bytes;
    }
    if (!w || !w.laneIds().length) {
      if (!patterns.size) return null;
      return {
        clock: this.clock,
        tilt: { ...this.tilt },
        lanes: [],
        slots: new Map(),
        patterns,
        bytes: patternBytes,
      };
    }
    const snap = w.snapshot();
    return patterns.size ? { ...snap, patterns } : snap;
  }

  /** Puts a snapshot back (`null`: no wet layers). Returns the layer surfaces it implies. */
  restore(snap: WetSnapshot | null): void {
    this.patterns.clear();
    for (const [, s] of this.settings) s.livePatterns = null;
    if (!snap) {
      if (this.world) for (const id of this.world.laneIds()) this.world.removeLane(id);
      return;
    }
    const { width, height } = this.host.canvas();
    if (this.world && (this.world.width !== width || this.world.height !== height)) this.dropWorld();
    if (snap.patterns) {
      for (const [id, ps] of snap.patterns) {
        const f = new LivePatternField(width, height);
        f.restore(ps);
        this.patterns.set(id, f);
        this.settingsOf(id).livePatterns = f.enabled ? { ...f.settings } : null;
      }
    }
    if (snap.lanes.length) {
      const w = this.ensureWorld();
      w.restore(snap);
      // A snapshot holds the world's tilt and flow maps when it was taken; the surface's may have changed since.
      if (this.tiltBias.angle !== 0) w.setTilt(this.effectiveTilt());
      if (this.surfaceFlow || this.groundShaped()) this.applySurfaceFlow();
      // So may the gravity wells (#840): run every lane that has had one on the wells as they are now.
      for (const id of this.wellLanes) if (w.hasLane(id)) this.applyFlow(id);
      if (this.surfaceClock || this.surfaceWater) this.applySurfaceParams();
      for (const id of w.laneIds()) {
        const f = w.livePatternField(id);
        this.patterns.set(id, f);
        this.settingsOf(id).livePatterns = f.enabled ? { ...f.settings } : null;
      }
    } else if (this.world) {
      for (const id of this.world.laneIds()) this.world.removeLane(id);
    }
    this.syncDisplays();
  }

  private dropWorld(): void {
    if (this.world) this.clockBase = this.world.clock;
    this.world?.destroy();
    this.world = null;
    this.driver = null;
  }

  /** Forgets everything wet (a new canvas, a resize, opening a document); the clock goes on (see `clock`). */
  reset(): void {
    if (this.world) this.clockBase = this.world.clock;
    this.world?.destroy();
    this.world = null;
    this.driver = null;
    this.settings.clear();
    this.patterns.clear();
    this.lastTick = null;
    this.stepsOwed = 0;
  }

  /**
   * How wet each pixel of document tile `(tx, ty)` is (0..1, row-major `TILE * TILE`), the wettest
   * of every wet layer there (water soaks the paper, whichever layer it was painted on); `null`
   * where nothing is wet. Hydrochromic ink reads it.
   */
  wetnessTile(tx: number, ty: number): Float32Array | null {
    const w = this.world;
    if (!w) return null;
    let merged: Float32Array | null = null;
    for (const id of w.laneIds()) {
      const t = w.wetnessTile(id, tx, ty);
      if (!t) continue;
      if (!merged) merged = t;
      else for (let i = 0; i < t.length; i++) if (t[i] > merged[i]) merged[i] = t[i];
    }
    return merged;
  }

  /** Water overlay tiles (RGBA) over a document rectangle, for the view. */
  waterOverlay(rect: RasterRect): Array<{ tx: number; ty: number; data: Uint8ClampedArray }> {
    const w = this.world;
    if (!w) return [];
    const out: Array<{ tx: number; ty: number; data: Uint8ClampedArray }> = [];
    const tx0 = Math.max(0, Math.floor(rect.x / TILE));
    const ty0 = Math.max(0, Math.floor(rect.y / TILE));
    const tx1 = Math.floor((rect.x + rect.width - 1) / TILE);
    const ty1 = Math.floor((rect.y + rect.height - 1) / TILE);
    for (let ty = ty0; ty <= ty1; ty++)
      for (let tx = tx0; tx <= tx1; tx++) {
        let merged: Uint8ClampedArray | null = null;
        for (const id of w.laneIds()) {
          const t = w.waterOverlay(id, tx, ty);
          if (!t) continue;
          if (!merged) merged = t;
          else for (let i = 3; i < t.length; i += 4) merged[i] = Math.max(merged[i], t[i]);
        }
        if (merged) out.push({ tx, ty, data: merged });
      }
    return out;
  }

  destroy(): void {
    if (this.world) this.clockBase = this.world.clock;
    this.world?.destroy();
    this.world = null;
    this.gpu?.destroy();
    this.gpu = null;
  }
}

/** The pigment (K r, g, b, S) of a colour at a body, per unit mass (for tools that report it). */
export function wetPigmentOf(hex: string, body: number): number[] {
  const [r, g, b] = hexToRgb8(hex);
  return Array.from(pigmentOf([r / 255, g / 255, b / 255], body));
}
