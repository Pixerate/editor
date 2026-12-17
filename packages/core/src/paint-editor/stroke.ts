/**
 * A live stroke on one pixel layer. Points arrive while the pen moves; the layer shows the stroke
 * so far through a live surface (no history); `end()` commits it as one undo step.
 *
 * - Dab and eraser brushes: the coverage is cumulative, so each update recomposites the touched
 *   region from the pre-stroke tile (`applyStrokeToTile` with `into` and `region`).
 * - Dab-by-dab brushes (`PaintDabStroke`: the Mixer Brush, blender, smudge, and dab brushes that
 *   pick up paint or are multi-coloured): dabs read what earlier dabs laid down, so they paint
 *   into live tile copies; every tile written since the last update gets a new `Tile` object,
 *   because the compositor caches by tile identity.
 */

import { applyStrokeToTile, type StrokeApply } from '../paint/brush';
import { EMPTY_MIXER_LOAD, type PaintTileTarget } from '../paint/exchange';
import { cleanMixer, loadMixer, type MixerLoad } from '../paint/mixer';
import { TILE, TiledSurface, finishTile, tileKey, tilesInRect, type RasterRect, type Tile, type TileKey } from '../raster/surface';
import type { DisplacementField } from '../paint/displacement';
import { brushVortex, usesPaintExchange, type PaintBrush } from './brushes';
import type { PaintGradientSource } from '../paint/gradient-paint';
import { PaintDabStroke } from './dab-stroke';
import type { EffectPaintPixels, PaintEffectPaint } from './effect-paint';
import { DryStroke, IDENTITY_COPY, type PenPoint, type StrokeCopy } from './engine';
import type { Affine } from './strokes';
import type { PortalExit, PortalWatch } from './portals';
import type { WetStrokeDriver } from './wet';
import type { ScraperStrokeDriver } from './scraper';
import { FilmBuffer, ThickStrokeDriver, type FilmSettleData, type ThickChannels } from './thick';
import { PuffBuffer, prunePuffStyle } from './puff';
import { VortexStrokeDriver, type VortexStrokeSummary } from './vortex';
import {
  RippleStrokeDriver,
  type RippleLayerOutput,
  type RippleStrokeSummary,
  type RippleTarget,
} from './ripple';
import { lightToShadow, lightTwinBrush, shadowToLight } from './light';
import { ferroToShadow, ferroTwinBrush, shadowToFerro } from './ferro';
import { emptyThermo, finalizeThermoStroke, fluorTwinBrush, thermoTwinBrush } from './heat';
import { phosphorTwinBrush } from './glow';
import { brushChroma, chromaCode, chromaTwinBrush, emptyChroma, finalizeChromaStroke, settleChromaStroke } from './chromic';
import { hexToRgb8, type PaperGrain } from './paper';
import { BristleStroke, ParticleStroke, type CoverageStroke } from './procedural';
import { StickerSpray, type Sticker } from './stickers';
import type { StickerArtLookup } from './sticker-art';
import type { StickerRef, StickerVariant } from '../stickers/types';
import {
  AntimatterStrokeDriver,
  type AntimatterLayerOutput,
  type AntimatterStats,
  type AntimatterTarget,
} from './antimatter';
import type { DualColor } from '../color/dual';

export interface StrokeSessionHost {
  /** Shows the layer's live surface (no history); `rects` are where it changed. */
  update(layerId: string, surface: TiledSurface, rects: RasterRect[]): void;
  /** Ends the stroke: `surface` is the new pixels, or `null` when nothing changed / it was cancelled. */
  commit(session: PaintStrokeSession, surface: TiledSurface | null, cancelled: boolean): void;
  /** Hears the raw samples as they arrive (after the input filter), before they are painted. */
  sampled?(session: PaintStrokeSession, points: readonly PenPoint[]): void;
}

export interface StrokeSessionInit {
  layerId: string;
  surface: TiledSurface;
  offset: { x: number; y: number };
  lockTransparency: boolean;
  brush: PaintBrush;
  /** Paint colour 0..255 RGBA. */
  color: readonly [number, number, number, number];
  /** What the eraser paints on a transparency-locked layer (the paper colour). */
  background: readonly [number, number, number, number];
  grain: PaperGrain | null;
  paperDepth: number;
  seed: number;
  /** The paint colour as #rrggbb (recorded with the stroke). */
  colorHex: string;
  /** The light / dark pair `colorHex` is one side of, when the colour came from one (recorded with the stroke). */
  dualColor?: DualColor;
  /** The stroke's extra copies as affine maps (recorded with the stroke); `copies` holds all of them as engine copies. */
  affineCopies: readonly Affine[];
  copies: readonly StrokeCopy[];
  /** Applied to each raw sample before it is painted and recorded (perspective snapping). */
  inputFilter?: (p: PenPoint) => PenPoint;
  /**
   * Portal paint (#1011), a live stroke: watches the samples for portal entries and opens the
   * closed exit copies in `copies` (the watch's `firstCopy` on). Twins leave it out: the stroke opens theirs.
   */
  portals?: PortalWatch | null;
  /** Portal paint, a replay: the exits the stroke opened as recorded (their copies are in `copies`, open from `from`). */
  portalExits?: readonly PortalExit[];
  /** Mixer and wet-capable dab brushes: what the brush carries at the start of the stroke. */
  mixerLoad: MixerLoad;
  /** The secondary colour 0..255 RGBA (a multi-colour brush without its own colours uses it). */
  secondary?: readonly [number, number, number, number];
  /**
   * Wet brushes: the driver that applies the stroke to the wet layer, and the layer's current
   * pixels (the wet layer's display). The session's own surface is not used.
   */
  wet?: { driver: WetStrokeDriver; surface: () => TiledSurface; deferDisplay?: () => boolean };
  /** Scraper brushes: the driver that cuts down through visible unlocked layers. */
  scraper?: { driver: ScraperStrokeDriver };
  /** Impasto brushes: the layer's thick-paint channels before the stroke. */
  thick?: { channels: ThickChannels };
  /** Vortex brushes: the layer's thick-paint relief channels before the stroke (warped alongside colour). */
  relief?: { channels: ThickChannels };
  /** Where paint may land (canvas-sized coverage 0..255: the stencils' mask), or none. */
  selection?: { width: number; height: number; data: ArrayLike<number> } | null;
  /** Sticker brushes: the next sticker number on the layer. */
  sticker?: { nextId: number; art?: StickerArtLookup; variant?: (ref: StickerRef) => StickerVariant };
  /** Loaded sticker art for stamp tips and textured particle dots of stickers from the sticker library. */
  stampArt?: StickerArtLookup;
  /** Gradient paint (resolved: concrete colours), or `null` for the one colour. Recorded with the stroke. */
  paint?: PaintGradientSource | null;
  /**
   * Effect paint: the effect (recorded with the stroke) and its canvas-sized pixels, which dry
   * dab, particle and bristle brushes sample per pixel and mixer / pickup brushes per dab.
   */
  effect?: { source: PaintEffectPaint; pixels: EffectPaintPixels } | null;
  /**
   * Light paint: the layer's light channel before the stroke. With it, a twin of the stroke paints
   * the light channel as grey (see `light.ts`); `lightChannel()` returns the result.
   */
  light?: { surface: TiledSurface } | null;
  /**
   * UV-fluorescent ink: the layer's fluorescence channel before the stroke. With it, a twin of the
   * stroke paints the 4-channel fluorescence surface; `fluorChannel()` returns the result.
   */
  fluor?: { surface: TiledSurface } | null;
  /**
   * Thermochromic ink: the layer's thermochromic channel before the stroke. With it, a twin of the
   * stroke paints the 4-channel thermochromic surface; `thermoChannel()` returns the result.
   */
  thermo?: { surface: TiledSurface } | null;
  /**
   * Photochromic or hydrochromic ink: the layer's chroma channel before the stroke. With it, a twin
   * of the stroke paints the 4-channel chroma surface (`chromic.ts`); `chromaChannel()` returns the result.
   */
  chroma?: { surface: TiledSurface } | null;
  /**
   * Glow-in-the-dark paint: the layer's phosphor channel before the stroke. With it, a twin of the
   * stroke paints the 4-channel phosphor surface (`glow.ts`); `phosphorChannel()` returns the result.
   */
  phosphor?: { surface: TiledSurface } | null;
  /**
   * Ferrofluid paint: the layer's ferrofluid channel before the stroke. With it, a twin of the
   * stroke paints the ferrofluid channel as grey (see `ferro.ts`); `ferroChannel()` returns the result.
   */
  ferro?: { surface: TiledSurface } | null;
  /**
   * Antimatter paint: all visible fuel layers before the stroke (with `editable: true` on editable
   * pixel layers), and the clock for blast playback.
   */
  antimatter?: {
    targets: readonly AntimatterTarget[];
    now?: () => number;
  } | null;
  /** Water-ripple brushes: editable visible layers at and below the active layer before the stroke. */
  ripple?: {
    targets: readonly RippleTarget[];
  } | null;
  /** Cycle phase offset (turns) for post-stroke gradient colour cycling animation. */
  paintPhase?: number;
}

export interface PaintStrokeResult {
  layerId: string;
  /** Document rectangle the stroke touched, or `null` when no pixel changed. */
  bounds: RasterRect | null;
  dabs: number;
  /** Id of the recorded stroke (see `list_strokes` / `replay_strokes`), or `null` when nothing changed. */
  strokeId: string | null;
  /** Mixer and wet-capable dab brushes: what the brush carries after the stroke (cleaned unless it is dirty). */
  mixerLoad?: MixerLoad;
  /** Wet brushes: the paint is wet (it keeps moving until it dries; see dry_paint / advance_wet_paint). */
  wet?: boolean;
  /** Sticker brushes: refs the spray picked but skipped because their art had not loaded yet. */
  skippedStickers?: string[];
  /** Biopaint (`brush.culture`): how many spores were placed along the stroke on commit. */
  culture?: { seeds: number };
  /** Antimatter paint: blasts fired, sparks spawned, fuel measured, and which layers changed or were skipped. */
  antimatter?: AntimatterStats;
  /** Vortex brushes: classified stroke shape (`'point' | 'open' | 'closed'`) and maximum displacement (px). */
  vortex?: VortexStrokeSummary;
  /** Water-ripple brushes: classified stroke shape, max displacement (px), and changed/skipped layer ids. */
  ripple?: RippleStrokeSummary;
  /** Portal brushes (#1011): the portal the stroke made. */
  portal?: PortalSummary;
  /** Other brushes: the portal exits the stroke opened (empty when it entered no portal, or there are fewer than two). */
  portalExits?: PortalExitResult[];
  /** Echo brushes (#838): the echoes the stroke scheduled on the document's echo clock (see advance_echoes). */
  echoes?: import('./echo').PendingEcho[];
  /** Gravity brushes (#840): the well the stroke laid (see list_gravity_wells). */
  gravityWell?: import('./gravity').GravityWellInfo;
  /** A marbling brush stroke: how many drops or drag steps it added to the bath. */
  marbling?: { operations: number };
  /** Shy paint (#839): the shy strokes this stroke made move, away or back home (missing: none moved). */
  shyMoves?: import('./shy').ShyMove[];
  /** Time paint (#829): the undo steps the stroke asked to go back and reached. */
  time?: import('./time').TimeReach;
  /** Weathering paint (#861): the share of the stroke's paint the surface took (0..1; 0: nowhere to go). */
  weathering?: import('./weathering').WeatheringReport;
}

/** A portal as a stroke result reports it (#1011). */
export interface PortalSummary {
  id: string;
  center: { x: number; y: number };
  angle: number;
  width: number;
  bounds: RasterRect;
}

/** One exit a stroke opened, as its result reports it (#1011): where the paint came out. */
export interface PortalExitResult {
  enteredPortalId: string;
  exitPortalId: string;
  /** The index into the stroke's points where the exit opened. */
  from: number;
  /** Where the exit's paint can have landed (the mapped path from `from` on, padded by the tip). */
  bounds: RasterRect;
}

function defaultTile(surface: TiledSurface): Uint8ClampedArray {
  const data = new Uint8ClampedArray(TILE * TILE * surface.channels);
  if (surface.defaultValue) data.fill(surface.defaultValue);
  return data;
}

function sameTile(a: Tile | undefined, b: Tile | null): boolean {
  if (!a || !b) return !a && !b;
  if (a === b) return true;
  if (a.uniform !== null || b.uniform !== null) return a.uniform === b.uniform;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

function union(a: RasterRect | null, b: RasterRect): RasterRect {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

export class PaintStrokeSession {
  readonly layerId: string;
  /** The raw input so far (what a replay feeds back in). */
  readonly points: PenPoint[] = [];
  private readonly base: TiledSurface;
  private live: Map<TileKey, Tile>;
  private readonly touched = new Set<TileKey>();
  private readonly fresh = new Set<TileKey>();
  private dry: CoverageStroke | null = null;
  private wet: PaintDabStroke | null = null;
  private readonly wetDriver: WetStrokeDriver | null = null;
  private readonly scraperDriver: ScraperStrokeDriver | null = null;
  private thickDriver: ThickStrokeDriver | null = null;
  private vortexDriver: VortexStrokeDriver | null = null;
  private rippleDriver: RippleStrokeDriver | null = null;
  private filmBuffer: FilmBuffer | null = null;
  /** The eraser's view of the layer's unpuffed puff paint. */
  private puffBuffer: PuffBuffer | null = null;
  /** The eraser's view of the layer's encaustic wax. */
  private waxBuffer: PuffBuffer | null = null;
  private stickerSpray: StickerSpray | null = null;
  private antimatter: AntimatterStrokeDriver | null = null;
  /** Light paint: the stroke's twin over the light channel, and what it left there. */
  private readonly lightTwin: PaintStrokeSession | null = null;
  /** Light paint while the stroke is open, as the twin drew it (shadow form), and its light form once asked for. */
  private liveLightShadow: TiledSurface | null = null;
  private liveLightConverted: { from: TiledSurface; light: TiledSurface } | null = null;
  private lightResult: TiledSurface | null = null;
  /** Ferrofluid paint: the stroke's twin over the ferrofluid channel, and what it left there. */
  private readonly ferroTwin: PaintStrokeSession | null = null;
  private ferroResult: TiledSurface | null = null;
  /** UV-fluorescent ink: the stroke's twin over the fluorescence channel, and what it left there. */
  private readonly fluorTwin: PaintStrokeSession | null = null;
  private fluorResult: TiledSurface | null = null;
  /** Thermochromic ink: the stroke's twin over the thermochromic channel, and what it left there. */
  private readonly thermoTwin: PaintStrokeSession | null = null;
  private thermoResult: TiledSurface | null = null;
  /** Photochromic or hydrochromic ink: the stroke's twin over the chroma channel, and what it left there. */
  private readonly chromaTwin: PaintStrokeSession | null = null;
  private chromaResult: TiledSurface | null = null;
  /** Glow-in-the-dark paint: the stroke's twin over the phosphor channel, and what it left there. */
  private readonly phosphorTwin: PaintStrokeSession | null = null;
  private phosphorResult: TiledSurface | null = null;
  private readonly invisibleDaylight: boolean;
  /** A wet stroke that ended while the simulation was mid-batch: it commits when the driver catches up. */
  private wetEndPending = false;
  private readonly apply: StrokeApply;
  private readonly copies: readonly StrokeCopy[];
  private bounds: RasterRect | null = null;
  private lastRaw: PenPoint | null = null;
  private closed = false;
  result: PaintStrokeResult | null = null;
  /** The mask stencils this stroke was painted with when they are not the editor's (replays). */
  maskStencils: readonly import('./stencils').Stencil[] | null = null;
  /** Portal exits opened so far (#1011): copy index → the raw sample it opened at. */
  private readonly openings = new Map<number, number>();
  /** How the ground takes this stroke's paint (#964), applied when it is committed; `null`: as painted. */
  deposit: import('./surface-deposit').SurfaceDeposit | null = null;

  constructor(private readonly host: StrokeSessionHost, readonly init: StrokeSessionInit) {
    this.layerId = init.layerId;
    this.base = init.surface;
    this.live = new Map(this.base.tiles);
    this.copies = init.copies.length ? init.copies : [IDENTITY_COPY];
    const brush = init.brush;
    this.invisibleDaylight = brush.fluorescence.amount > 0 && brush.fluorescence.invisible && brush.engine !== 'eraser' && brush.engine !== 'blender' && brush.engine !== 'smudge';
    const isSpecialEngine = brush.engine === 'antimatter' || brush.engine === 'ripple';
    if (init.wet) this.wetDriver = init.wet.driver;
    if (init.scraper) this.scraperDriver = init.scraper.driver;
    if (init.light && !init.wet && !init.scraper && !init.sticker && !isSpecialEngine) this.lightTwin = this.makeLightTwin(init.light.surface);
    if (init.ferro && !init.wet && !init.scraper && !init.sticker && !isSpecialEngine) this.ferroTwin = this.makeFerroTwin(init.ferro.surface);
    if (init.fluor && !init.wet && !init.scraper && !init.sticker && !isSpecialEngine) this.fluorTwin = this.makeFluorTwin(init.fluor.surface);
    if (init.thermo && !init.wet && !init.scraper && !init.sticker && !isSpecialEngine) this.thermoTwin = this.makeThermoTwin(init.thermo.surface);
    if (init.chroma && !init.wet && !init.scraper && !init.sticker && !isSpecialEngine) this.chromaTwin = this.makeChromaTwin(init.chroma.surface);
    if (init.phosphor && !init.wet && !init.scraper && !init.sticker && !isSpecialEngine) this.phosphorTwin = this.makePhosphorTwin(init.phosphor.surface);
    this.apply = {
      mode: brush.engine === 'eraser' ? 'erase' : 'paint',
      color: init.color,
      background: init.background,
      opacity: brush.tip.opacity,
      blend: brush.tip.blend,
      lockTransparency: init.lockTransparency,
      selection: init.selection ?? null,
      offset: init.offset,
    };
    if (!this.wetDriver && !this.scraperDriver) this.build(init.effect?.pixels ?? null);
  }

  /** Sets up the marks' engine (every kind but wet, which the wet layer paints), sampling `effect` for effect paint. */
  private build(effect: EffectPaintPixels | null): void {
    const init = this.init;
    const brush = init.brush;
    this.dry = this.wet = this.thickDriver = this.vortexDriver = this.rippleDriver = this.stickerSpray = this.filmBuffer = this.puffBuffer = this.waxBuffer = this.antimatter = null;
    // A portal brush (#1011) lays no paint: the stroke's path makes the portal.
    if (brush.engine === 'portal') return;
    if (brush.engine === 'ripple') {
      const targets: readonly RippleTarget[] = init.ripple?.targets ?? [
        {
          id: init.layerId,
          editable: true,
          lockTransparency: init.lockTransparency,
          offset: init.offset,
          base: this.base,
          baseLight: init.light?.surface ?? null,
          baseThick: init.thick?.channels ?? init.relief?.channels ?? null,
        },
      ];
      this.rippleDriver = new RippleStrokeDriver({
        brush,
        targets,
        selection: init.selection ?? null,
        copies: this.copies,
      });
    } else if (brush.engine === 'antimatter' && init.antimatter) {
      this.antimatter = new AntimatterStrokeDriver({
        activeLayerId: init.layerId,
        targets: init.antimatter.targets,
        brush,
        color: init.color,
        seed: init.seed,
        copies: this.copies,
        selection: init.selection ?? null,
        paint: init.paint ?? null,
        effect,
        now: init.antimatter.now,
      });
    } else if (init.sticker) {
      this.stickerSpray = new StickerSpray({ brush, target: this.tileTarget(), color: init.colorHex, seed: init.seed, copies: this.copies, nextId: init.sticker.nextId, paint: init.paint ?? null, effect, art: init.sticker.art, variant: init.sticker.variant });
    } else if (brush.engine === 'impasto' && init.thick) {
      const rgb = (c: readonly number[]): [number, number, number] => [c[0] / 255, c[1] / 255, c[2] / 255];
      this.thickDriver = new ThickStrokeDriver({ brush, target: this.tileTarget(), channels: init.thick.channels, color: rgb(init.color), load: init.mixerLoad, seed: init.seed, copies: this.copies, paint: init.paint ?? null, effect, paintPhase: init.paintPhase });
    } else if (brush.engine === 'vortex') {
      this.vortexDriver = new VortexStrokeDriver({
        brush,
        base: this.base,
        offset: init.offset,
        lockTransparency: init.lockTransparency,
        selection: init.selection ?? null,
        color: init.color,
        background: init.background,
        grain: init.grain,
        paperDepth: init.paperDepth,
        seed: init.seed,
        copies: this.copies,
        paint: init.paint ?? null,
        effect,
        stampArt: init.stampArt,
        relief: init.relief?.channels ?? init.thick?.channels ?? null,
      });
    } else {
      if (init.thick && (brush.iridescence || brush.glitter || brush.flock || brush.engine === 'eraser')) {
        this.filmBuffer = new FilmBuffer(init.thick.channels.film, init.offset, init.selection ?? null, init.thick.channels.flock ?? null);
      }
      if (init.thick?.channels.puff && brush.engine === 'eraser') this.puffBuffer = new PuffBuffer(init.thick.channels.puff, init.offset, init.selection ?? null);
      if (init.thick?.channels.wax && brush.engine === 'eraser') this.waxBuffer = new PuffBuffer(init.thick.channels.wax, init.offset, init.selection ?? null);
      if (brush.engine === 'mixer' || brush.engine === 'blender' || brush.engine === 'smudge' || usesPaintExchange(brush, Boolean(init.paint))) {
        const rgb = (c: readonly number[]): [number, number, number] => [c[0] / 255, c[1] / 255, c[2] / 255];
        this.wet = new PaintDabStroke(brush, {
          target: this.tileTarget(),
          color: rgb(init.color),
          secondary: rgb(init.secondary ?? init.background),
          load: init.mixerLoad,
          grain: init.grain,
          paperDepth: init.paperDepth,
          seed: init.seed,
          copies: this.copies,
          paint: init.paint ?? null,
          effect,
          stampArt: init.stampArt,
          film: this.filmBuffer,
          paintPhase: init.paintPhase,
        });
      } else {
        const opts = { grain: init.grain, paperDepth: init.paperDepth, seed: init.seed, copies: this.copies, paint: init.paint ?? null, effect, stampArt: init.stampArt, film: this.filmBuffer, puff: this.puffBuffer, wax: this.waxBuffer, paintPhase: init.paintPhase };
        this.dry = brush.engine === 'particle' ? new ParticleStroke(brush, opts) : brush.engine === 'bristle' ? new BristleStroke(brush, opts) : new DryStroke(brush, opts);
      }
    }
    for (const [i, from] of this.openings) this.openEngineCopy(i, from);
  }

  /** Opens exit copy `index` at raw sample `from` in the stroke's engine (#1011). */
  private openEngineCopy(index: number, from: number): void {
    this.dry?.openCopy(index, from);
    this.wet?.openCopy(index, from);
    this.thickDriver?.openCopy(index, from);
    this.wetDriver?.openCopy(index, from);
  }

  /**
   * Opens a portal exit (#1011): copy `index` paints from raw sample `from` on, here and in the
   * stroke's twins. The stroke's own portal watch calls it as the pen enters a portal.
   */
  openCopy(index: number, from: number): void {
    if (this.openings.has(index)) return;
    this.openings.set(index, from);
    this.openEngineCopy(index, from);
    for (const twin of [this.lightTwin, this.ferroTwin, this.fluorTwin, this.thermoTwin, this.chromaTwin, this.phosphorTwin]) twin?.openCopy(index, from);
  }

  /** The portal exits the stroke has opened so far, as recorded (#1011). */
  portalExits(): PortalExit[] {
    const watch = this.init.portals;
    if (watch) {
      const maps = watch.maps();
      return watch.opened.map((o) => ({ from: o.from, slot: o.copy, map: maps[o.copy - watch.firstCopy] }));
    }
    return (this.init.portalExits ?? []).map((e) => ({ from: e.from, slot: e.slot, map: e.map }));
  }

  /**
   * Paints the stroke so far again, sampling new effect pixels: a path-mapped effect rendered
   * along the path drawn so far (`map: { by: 'path' }`). Only the live preview changes; the stroke
   * keeps recording its own paint. Nothing for wet strokes or once the stroke has ended.
   */
  repaintEffect(pixels: EffectPaintPixels): void {
    if (this.closed || this.wetDriver || !this.init.effect) return;
    const was = this.bounds;
    this.live = new Map(this.base.tiles);
    this.touched.clear();
    this.fresh.clear();
    this.bounds = null;
    this.build(pixels);
    const rects = this.points.length
      ? this.dry
        ? this.dry.push(this.points)
        : this.thickDriver
          ? this.thickDriver.push(this.points)
          : this.stickerSpray
            ? this.stickerSpray.push(this.points)
            : this.vortexDriver
              ? this.vortexDriver.push(this.points)
              : this.antimatter
                ? this.antimatter.push(this.points)
              : this.wet!.push(this.points)
      : [];
    this.update(was ? [...rects, was] : rects);
  }

  /** The stroke's twin over the light channel: the same marks in grey at the brush's light amount (see `light.ts`). */
  private makeLightTwin(light: TiledSurface): PaintStrokeSession {
    const init = this.init;
    const grey = Math.round(init.brush.light.amount * 255);
    const g = grey / 255;
    const hex = '#' + grey.toString(16).padStart(2, '0').repeat(3);
    const host: StrokeSessionHost = {
      // Converting the whole channel costs as much as the stroke step: keep the twin's surface and
      // convert it only when the live light is read (`currentLight`), once per change.
      update: (_id, surface) => {
        this.liveLightShadow = surface;
      },
      commit: (_s, surface) => {
        this.liveLightShadow = null;
        this.liveLightConverted = null;
        this.lightResult = surface ? shadowToLight(surface) : null;
      },
    };
    // Effect alpha and gradient stop opacity limit where colour lands: keep them, in grey.
    const effect = init.effect ? { source: init.effect.source, pixels: { ...init.effect.pixels, data: greyPixels(init.effect.pixels.data, grey) } } : null;
    const paint = init.paint ? { ...init.paint, stops: init.paint.stops.map((st) => ({ ...st, color: hex })) } : null;
    return new PaintStrokeSession(host, {
      ...init,
      surface: lightToShadow(light),
      lockTransparency: false,
      brush: lightTwinBrush(init.brush),
      color: [grey, grey, grey, 255],
      colorHex: hex,
      secondary: [grey, grey, grey, 255],
      inputFilter: undefined,
      portals: null,
      mixerLoad: { reservoir: init.mixerLoad.reservoir ? [g, g, g] : null, amount: init.mixerLoad.amount, pickup: null },
      thick: undefined,
      relief: undefined,
      paint,
      effect,
      light: null,
      ferro: null,
      fluor: null,
      thermo: null,
      chroma: null,
      phosphor: null,
    });
  }

  /** The stroke's twin over the 4-channel fluorescence surface (see `heat.ts`). */
  private makeFluorTwin(fluor: TiledSurface): PaintStrokeSession {
    const init = this.init;
    const host: StrokeSessionHost = {
      update: (_id, surface) => {
        this.fluorResult = surface;
      },
      commit: (_s, surface) => {
        this.fluorResult = surface;
      },
    };
    return new PaintStrokeSession(host, {
      ...init,
      surface: fluor,
      lockTransparency: false,
      brush: fluorTwinBrush(init.brush),
      inputFilter: undefined,
      portals: null,
      relief: undefined,
      light: null,
      fluor: null,
      thermo: null,
      chroma: null,
      phosphor: null,
      ferro: null,
    });
  }

  /** The stroke's twin over the 4-channel thermochromic surface (see `heat.ts`). */
  private makeThermoTwin(thermo: TiledSurface): PaintStrokeSession {
    const init = this.init;
    const hotHex = init.brush.thermochromic.hotColor;
    const hotRgb: [number, number, number] = hotHex ? hexToRgb8(hotHex) : [0, 0, 0];
    const threshold = init.brush.thermochromic.threshold;
    const host: StrokeSessionHost = {
      update: (_id, surface) => {
        this.thermoResult = hotHex ? finalizeThermoStroke(surface, thermo, hotRgb, threshold) : surface;
      },
      commit: (_s, surface) => {
        if (!surface) {
          this.thermoResult = null;
          return;
        }
        this.thermoResult = hotHex ? finalizeThermoStroke(surface, thermo, hotRgb, threshold) : surface;
      },
    };
    return new PaintStrokeSession(host, {
      ...init,
      surface: hotHex ? emptyThermo() : thermo,
      lockTransparency: false,
      brush: thermoTwinBrush(init.brush),
      color: [hotRgb[0], hotRgb[1], hotRgb[2], 255],
      colorHex: hotHex ?? '#000000',
      secondary: [hotRgb[0], hotRgb[1], hotRgb[2], 255],
      inputFilter: undefined,
      portals: null,
      mixerLoad: hotHex ? { reservoir: [hotRgb[0] / 255, hotRgb[1] / 255, hotRgb[2] / 255], amount: 1, pickup: null } : init.mixerLoad,
      relief: undefined,
      paint: null,
      effect: null,
      light: null,
      fluor: null,
      thermo: null,
      chroma: null,
      phosphor: null,
      ferro: null,
    });
  }

  /**
   * Everywhere the stroke's marks reached, its light twin's included, whether or not they changed
   * a pixel (`result.bounds` is `null` when nothing changed). A stroke layer redraws a stroke
   * wherever it reaches: an eraser drawn over nothing changes nothing, but erases what is later
   * put under it.
   */
  reach(): RasterRect | null {
    const twin = this.lightTwin?.reach() ?? null;
    return twin ? union(this.bounds, twin) : this.bounds ? { ...this.bounds } : null;
  }

  /** Whether the stroke paints the layer's light channel too (a light twin). */
  get hasLightTwin(): boolean {
    return this.lightTwin !== null;
  }

  /** Light paint: the layer's light channel after the stroke, or `null` when the stroke has no twin or left it unchanged. */
  lightChannel(): TiledSurface | null {
    return this.lightResult;
  }

  /** Light paint while the stroke is open. */
  currentLight(): TiledSurface | null {
    const shadow = this.liveLightShadow;
    if (!shadow) return null;
    if (this.liveLightConverted?.from !== shadow) this.liveLightConverted = { from: shadow, light: shadowToLight(shadow) };
    return this.liveLightConverted.light;
  }

  /** UV-fluorescent ink: the layer's fluorescence channel after the stroke, or `null` when unchanged. */
  fluorChannel(): TiledSurface | null {
    return this.fluorResult;
  }

  /** Thermochromic ink: the layer's thermochromic channel after the stroke, or `null` when unchanged. */
  thermoChannel(): TiledSurface | null {
    return this.thermoResult;
  }

  /** Photochromic or hydrochromic ink: the layer's chroma channel after the stroke, or `null` when unchanged. */
  chromaChannel(): TiledSurface | null {
    return this.chromaResult;
  }

  /** Glow-in-the-dark paint: the layer's phosphor channel after the stroke, or `null` when unchanged. */
  phosphorChannel(): TiledSurface | null {
    return this.phosphorResult;
  }

  /** The stroke's twin over the 4-channel phosphor surface (see `glow.ts`). */
  private makePhosphorTwin(phosphor: TiledSurface): PaintStrokeSession {
    const init = this.init;
    const ph = init.brush.phosphor;
    const rgb: [number, number, number] = ph ? hexToRgb8(ph.color) : [0, 0, 0];
    const host: StrokeSessionHost = {
      update: (_id, surface) => {
        this.phosphorResult = surface;
      },
      commit: (_s, surface) => {
        this.phosphorResult = surface;
      },
    };
    return new PaintStrokeSession(host, {
      ...init,
      surface: phosphor,
      lockTransparency: false,
      brush: phosphorTwinBrush(init.brush),
      ...(ph ? { color: [rgb[0], rgb[1], rgb[2], 255] as [number, number, number, number], colorHex: ph.color, secondary: [rgb[0], rgb[1], rgb[2], 255] as [number, number, number, number], mixerLoad: { reservoir: [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255] as [number, number, number], amount: 1, pickup: null } } : {}),
      inputFilter: undefined,
      portals: null,
      relief: undefined,
      paint: null,
      effect: null,
      light: null,
      fluor: null,
      thermo: null,
      chroma: null,
      phosphor: null,
      ferro: null,
    });
  }

  /** The stroke's twin over the 4-channel chroma surface (see `chromic.ts`). */
  private makeChromaTwin(chroma: TiledSurface): PaintStrokeSession {
    const init = this.init;
    const ink = brushChroma(init.brush);
    const rgb: [number, number, number] = ink ? hexToRgb8(ink.color) : [0, 0, 0];
    const code = ink ? chromaCode(ink.kind, ink.threshold) : 0;
    const finish = (surface: TiledSurface) => (ink ? finalizeChromaStroke(surface, chroma, rgb, code) : settleChromaStroke(surface, chroma));
    const host: StrokeSessionHost = {
      update: (_id, surface) => {
        this.chromaResult = finish(surface);
      },
      commit: (_s, surface) => {
        this.chromaResult = surface ? finish(surface) : null;
      },
    };
    return new PaintStrokeSession(host, {
      ...init,
      surface: ink ? emptyChroma() : chroma,
      lockTransparency: false,
      brush: chromaTwinBrush(init.brush),
      color: [rgb[0], rgb[1], rgb[2], 255],
      colorHex: ink?.color ?? '#000000',
      secondary: [rgb[0], rgb[1], rgb[2], 255],
      inputFilter: undefined,
      portals: null,
      mixerLoad: ink ? { reservoir: [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255], amount: 1, pickup: null } : init.mixerLoad,
      relief: undefined,
      paint: null,
      effect: null,
      light: null,
      fluor: null,
      thermo: null,
      chroma: null,
      phosphor: null,
      ferro: null,
    });
  }

  /** The stroke's twin over the ferrofluid channel: the same marks in grey at the brush's ferro amount (see `ferro.ts`). */
  private makeFerroTwin(ferro: TiledSurface): PaintStrokeSession {
    const init = this.init;
    const grey = Math.round(init.brush.ferro.amount * 255);
    const g = grey / 255;
    const hex = '#' + grey.toString(16).padStart(2, '0').repeat(3);
    const host: StrokeSessionHost = {
      update: () => {},
      commit: (_s, surface) => {
        this.ferroResult = surface ? shadowToFerro(surface) : null;
      },
    };
    const effect = init.effect ? { source: init.effect.source, pixels: { ...init.effect.pixels, data: greyPixels(init.effect.pixels.data, grey) } } : null;
    const paint = init.paint ? { ...init.paint, stops: init.paint.stops.map((st) => ({ ...st, color: hex })) } : null;
    return new PaintStrokeSession(host, {
      ...init,
      surface: ferroToShadow(ferro),
      lockTransparency: false,
      brush: ferroTwinBrush(init.brush),
      color: [grey, grey, grey, 255],
      colorHex: hex,
      secondary: [grey, grey, grey, 255],
      inputFilter: undefined,
      portals: null,
      mixerLoad: { reservoir: init.mixerLoad.reservoir ? [g, g, g] : null, amount: init.mixerLoad.amount, pickup: null },
      thick: init.thick,
      relief: undefined,
      paint,
      effect,
      light: null,
      ferro: null,
      fluor: null,
      thermo: null,
      chroma: null,
      phosphor: null,
    });
  }

  /** Ferrofluid paint: the layer's ferrofluid channel after the stroke, or `null` when the stroke has no twin or left it unchanged. */
  ferroChannel(): TiledSurface | null {
    return this.ferroResult;
  }

  private tileTarget(): PaintTileTarget {
    return {
      offset: this.init.offset,
      lockTransparency: this.init.lockTransparency,
      selection: this.init.selection ?? null,
      readTile: (tx, ty) => this.live.get(tileKey(tx, ty))?.data ?? null,
      writeTile: (tx, ty) => {
        const key = tileKey(tx, ty);
        if (!this.touched.has(key)) {
          const src = this.base.tiles.get(key)?.data ?? defaultTile(this.base);
          this.live.set(key, { data: new Uint8ClampedArray(src), uniform: null });
          this.touched.add(key);
        }
        this.fresh.add(key);
        return this.live.get(key)!.data;
      },
    };
  }

  get open(): boolean {
    return !this.closed;
  }

  /** Adds raw pen samples (document pixels). */
  push(points: readonly PenPoint[]): void {
    if (this.closed || !points.length) return;
    const filter = this.init.inputFilter;
    if (filter) points = points.map(filter);
    const start = this.points.length;
    for (const p of points) this.points.push(p);
    // Portal entries open their exits before anything paints the samples (#1011).
    const watch = this.init.portals;
    if (watch) points.forEach((p, j) => {
      for (const o of watch.sample(p, start + j)) this.openCopy(o.copy, o.from);
    });
    this.lastRaw = points[points.length - 1];
    this.host.sampled?.(this, points);
    this.lightTwin?.push(points);
    this.ferroTwin?.push(points);
    this.fluorTwin?.push(points);
    this.thermoTwin?.push(points);
    this.chromaTwin?.push(points);
    this.phosphorTwin?.push(points);
    if (this.wetDriver) {
      this.wetUpdate(this.wetDriver.push(points));
      return;
    }
    if (this.init.brush.engine === 'portal') return;
    if (this.rippleDriver) {
      this.rippleDriver.push(points);
      return;
    }
    if (this.vortexDriver) {
      this.vortexDriver.push(points);
      return;
    }
    if (this.scraperDriver) {
      const rects = this.scraperDriver.push(points);
      if (rects.length) {
        for (const r of rects) this.bounds = union(this.bounds, r);
        this.host.update(this.layerId, this.scraperDriver.liveSurfaces().get(this.layerId) ?? this.base, rects);
      }
      return;
    }
    this.update(
      this.dry
        ? this.dry.push(points)
        : this.thickDriver
          ? this.thickDriver.push(points)
          : this.stickerSpray
            ? this.stickerSpray.push(points)
            : this.antimatter
              ? this.antimatter.push(points)
              : this.wet!.push(points),
    );
  }

  /** Antimatter strokes: per-layer outputs (pixel surface, light channel, thick channels) after the stroke so far. */
  antimatterOutputs(): AntimatterLayerOutput[] | null {
    return this.antimatter ? this.antimatter.layerOutputs() : null;
  }

  /** Antimatter strokes: the driver, used to play blast animations after commit. */
  antimatterDriver(): AntimatterStrokeDriver | null {
    return this.antimatter;
  }

  /** Water-ripple strokes: per-layer outputs (pixel surface, light channel, thick channels) after end. */
  rippleOutputs(): RippleLayerOutput[] | null {
    return this.rippleDriver ? this.rippleDriver.layerOutputs() : null;
  }

  /** Water-ripple strokes: the driver, used to play outward wave animations and warp culture masks. */
  rippleDriverInstance(): RippleStrokeDriver | null {
    return this.rippleDriver;
  }

  /** Sticker strokes: the stickers sprayed so far. */
  stickers(): Sticker[] | null {
    return this.stickerSpray ? this.stickerSpray.stickers.map((s) => ({ ...s })) : null;
  }

  /** Impasto, iridescent or vortex strokes: the layer's thick-paint channels with the stroke so far. */
  thickChannels(): ThickChannels | null {
    if (this.thickDriver) return this.thickDriver.channels();
    if (this.vortexDriver) return this.vortexDriver.reliefChannels();
    if (this.rippleDriver) return this.rippleDriver.layerOutputs().find((o) => o.id === this.layerId)?.thick ?? null;
    if (this.antimatter) return this.antimatter.layerOutputs().find((o) => o.id === this.layerId)?.thick ?? null;
    const f = this.filmBuffer ?? this.wetDriver?.init.film ?? null;
    if ((f || this.puffBuffer || this.waxBuffer) && this.init.thick) {
      const flock = f?.flockSurface() ?? null;
      const puff = this.puffBuffer?.surface() ?? null;
      const out: ThickChannels = { ...this.init.thick.channels, ...(f ? { film: f.surface() } : {}), ...(flock ? { flock } : {}), ...(puff ? { puff } : {}), ...(this.waxBuffer ? { wax: this.waxBuffer.surface() } : {}) };
      if (puff) {
        const puffStyle = prunePuffStyle(out.puffStyle, puff);
        if (puffStyle) out.puffStyle = puffStyle;
        else delete out.puffStyle;
      }
      return out;
    }
    return null;
  }

  /** Vortex strokes: the view-only winding animation data when duration > 0 and pixels moved. */
  vortexAnimation() {
    return this.vortexDriver ? this.vortexDriver.windingAnimation() : null;
  }

  /** Auto-puff strokes (`puff.instant: true`): the isolated stroke charge to bake on commit, or null. */
  instantPuffChannel(): TiledSurface | null {
    return this.thickDriver ? this.thickDriver.instantPuffChannel() : null;
  }

  /** Iridescent oil-slick strokes: the view-only film settling mask and timing when settle > 0. */
  filmSettleData(): FilmSettleData | null {
    return this.thickDriver?.filmSettleData() ?? this.filmBuffer?.settleData() ?? this.wetDriver?.init.film?.settleData() ?? null;
  }

  /** Dry vortex strokes: the driver, to move per-layer masks (biopaint occupancy) with the paint. */
  vortexWarp(): VortexStrokeDriver | null {
    return this.vortexDriver?.preWarpSurface() ? this.vortexDriver : null;
  }

  /** Shows a wet stroke's progress (the wet layer's display). */
  wetUpdate(rects: RasterRect[]): void {
    if (!rects.length || !this.init.wet) return;
    for (const r of rects) this.bounds = union(this.bounds, r);
    if (this.init.wet.deferDisplay?.()) return;
    this.host.update(this.layerId, this.init.wet.surface(), rects);
  }

  /** Whether a wet stroke has ended but waits for the simulation to finish a batch. */
  get pendingEnd(): boolean {
    return this.wetEndPending;
  }

  /** Completes a wet stroke whose end waited (the controller calls it when the driver is done). */
  completeWetEnd(): void {
    if (!this.wetEndPending || !this.wetDriver || !this.wetDriver.done) return;
    this.wetEndPending = false;
    this.finishWet();
  }

  private finishWet(): void {
    if (this.fluorTwin?.open) this.fluorTwin.end();
    if (this.thermoTwin?.open) this.thermoTwin.end();
    if (this.chromaTwin?.open) this.chromaTwin.end();
    if (this.phosphorTwin?.open) this.phosphorTwin.end();
    const d = this.wetDriver!;
    const changed = d.dabCount > 0;
    this.result = { layerId: this.layerId, bounds: changed ? d.bounds : null, dabs: d.dabCount, strokeId: null, wet: true };
    if (d.vortexSummary) this.result.vortex = d.vortexSummary;
    const carried = d.load;
    if (carried) this.result.mixerLoad = this.init.brush.behavior.dirty ? carried : cleanMixer(carried);
    this.host.commit(this, changed ? this.init.wet!.surface() : null, false);
  }

  private update(rects: RasterRect[]): void {
    if (!rects.length) return;
    for (const r of rects) this.bounds = union(this.bounds, r);
    if (this.antimatter) {
      for (const out of this.antimatter.layerOutputs()) {
        this.host.update(out.id, out.surface, rects);
      }
      return;
    }
    if (this.invisibleDaylight) {
      this.host.update(this.layerId, this.base, rects);
      return;
    }
    const ch = this.base.channels;
    if (!this.dry) {
      for (const key of this.fresh) this.live.set(key, { data: this.live.get(key)!.data, uniform: null });
      this.fresh.clear();
      this.host.update(this.layerId, new TiledSurface(ch, new Map(this.live), this.base.defaultValue), rects);
      return;
    }
    const off = this.init.offset;
    const regions = new Map<TileKey, { tx: number; ty: number; r: RasterRect }>();
    for (const r of rects) {
      for (const t of tilesInRect({ x: r.x - off.x, y: r.y - off.y, width: r.width, height: r.height })) {
        const key = tileKey(t.tx, t.ty);
        const cur = regions.get(key);
        regions.set(key, { tx: t.tx, ty: t.ty, r: cur ? union(cur.r, r) : r });
      }
    }
    for (const [key, { tx, ty, r }] of regions) {
      const src = this.base.tiles.get(key)?.data ?? defaultTile(this.base);
      const prev = this.touched.has(key) ? this.live.get(key)?.data : undefined;
      this.touched.add(key);
      const data = applyStrokeToTile(this.dry.coverage, src, ch, tx, ty, this.apply, prev ? { into: prev, region: r } : {});
      this.live.set(key, { data, uniform: null });
    }
    this.host.update(this.layerId, new TiledSurface(ch, new Map(this.live), this.base.defaultValue), rects);
  }

  /** Ends the stroke (one undo step) and returns what changed. */
  end(): PaintStrokeResult {
    if (this.closed) throw new Error('This stroke has already ended.');
    if (this.init.brush.engine === 'portal') {
      // No pixels change: the host makes the portal from the stroke's path (#1011).
      this.closed = true;
      this.result = { layerId: this.layerId, bounds: null, dabs: 0, strokeId: null };
      this.host.commit(this, this.points.length ? this.base : null, false);
      return this.result;
    }
    if (this.wetDriver) {
      this.wetUpdate(this.wetDriver.finish());
      this.closed = true;
      if (this.wetDriver.done) this.finishWet();
      else {
        this.wetEndPending = true;
        this.result = { layerId: this.layerId, bounds: this.bounds, dabs: this.wetDriver.dabCount, strokeId: null, wet: true };
        if (this.wetDriver.vortexSummary) this.result.vortex = this.wetDriver.vortexSummary;
      }
      return this.result!;
    }
    if (this.vortexDriver) {
      const { surface: warped, bounds } = this.vortexDriver.finish();
      if (bounds) this.bounds = union(this.bounds, bounds);
      this.closed = true;
      for (const twin of [this.lightTwin, this.ferroTwin, this.fluorTwin, this.thermoTwin, this.chromaTwin, this.phosphorTwin]) {
        if (twin?.open) {
          const tr = twin.end();
          if (tr.bounds) this.bounds = union(this.bounds, tr.bounds);
        }
      }
      const relief = this.vortexDriver.reliefChannels();
      const twinChanged = this.fluorResult !== null || this.thermoResult !== null || this.chromaResult !== null || this.phosphorResult !== null || this.lightResult !== null || this.ferroResult !== null;
      const changed = warped !== null || relief !== null || twinChanged;
      const surface = changed ? (this.invisibleDaylight ? this.base : (warped ?? this.base)) : null;
      const vSummary = this.vortexDriver.vortexResult();
      const dabs = changed ? Math.max(1, this.vortexDriver.dabCount || this.points.length) : 0;
      this.result = {
        layerId: this.layerId,
        bounds: changed ? this.bounds : null,
        dabs,
        strokeId: null,
        vortex: {
          shape: vSummary.shape,
          maxDisplacement: changed ? Math.max(vSummary.maxDisplacement, this.lightTwin?.result?.vortex?.maxDisplacement ?? 0) : 0,
        },
      };
      this.host.commit(this, surface, false);
      return this.result;
    }
    if (this.scraperDriver) {
      const rects = this.scraperDriver.finish();
      for (const r of rects) this.bounds = union(this.bounds, r);
      this.closed = true;
      const changed = this.scraperDriver.hasChanges;
      const surface = changed ? (this.scraperDriver.liveSurfaces().get(this.layerId) ?? this.base) : null;
      this.result = { layerId: this.layerId, bounds: changed ? this.bounds : null, dabs: this.scraperDriver.dabCount, strokeId: null };
      this.host.commit(this, surface, false);
      return this.result;
    }
    if (this.rippleDriver) {
      const { outputs, bounds, summary } = this.rippleDriver.finish();
      if (bounds) this.bounds = union(this.bounds, bounds);
      this.closed = true;
      const changed = summary.layers.length > 0;
      const activeOut = outputs.find((o) => o.id === this.layerId);
      const surface = changed ? (activeOut?.surface ?? this.base) : null;
      this.result = {
        layerId: this.layerId,
        bounds: changed ? this.bounds : null,
        dabs: changed ? Math.max(1, this.rippleDriver.dabCount) : 0,
        strokeId: null,
        ripple: summary,
      };
      this.host.commit(this, surface, false);
      return this.result;
    }
    if (this.antimatter) {
      this.update(this.antimatter.finish());
      this.closed = true;
      const stats = this.antimatter.stats();
      const changed = stats.blasts > 0 && stats.layers.length > 0;
      const activeOut = this.antimatter.layerOutputs().find((o) => o.id === this.layerId);
      const surface = changed ? (activeOut?.surface ?? this.base) : null;
      this.lightResult = activeOut?.light ?? null;
      this.result = {
        layerId: this.layerId,
        bounds: changed ? this.bounds : null,
        dabs: this.antimatter.dabCount,
        strokeId: null,
        antimatter: stats,
      };
      this.host.commit(this, surface, false);
      return this.result;
    }
    this.update(this.dry ? this.dry.finish() : this.thickDriver ? this.thickDriver.finish() : this.stickerSpray ? this.stickerSpray.finish() : this.wet!.finish());
    this.closed = true;
    if (this.lightTwin?.open) this.lightTwin.end();
    if (this.ferroTwin?.open) this.ferroTwin.end();
    if (this.fluorTwin?.open) this.fluorTwin.end();
    if (this.thermoTwin?.open) this.thermoTwin.end();
    if (this.chromaTwin?.open) this.chromaTwin.end();
    if (this.phosphorTwin?.open) this.phosphorTwin.end();
    const ch = this.base.channels;
    const tiles = new Map(this.base.tiles);
    let changed = false;
    if (this.invisibleDaylight) {
      changed = this.fluorResult !== null || this.thermoResult !== null || this.chromaResult !== null || this.phosphorResult !== null || this.lightResult !== null;
    } else {
      for (const key of this.touched) {
        const tile = finishTile(this.live.get(key)!.data, ch, this.base.defaultValue);
        const prev = this.base.tiles.get(key);
        if (tile) tiles.set(key, tile);
        else tiles.delete(key);
        if (!sameTile(prev, tile)) changed = true;
      }
    }
    // An impasto stroke can change only the relief (a knife on dry colour).
    if (this.thickDriver && this.thickDriver.dabCount > 0) changed = true;
    const surface = changed ? (this.invisibleDaylight ? this.base : new TiledSurface(ch, tiles, this.base.defaultValue)) : null;
    const dabs = this.dry ? this.dry.dabCount : this.thickDriver ? this.thickDriver.dabCount : this.stickerSpray ? this.stickerSpray.dabCount : this.wet!.dabCount;
    this.result = { layerId: this.layerId, bounds: changed ? this.bounds : null, dabs, strokeId: null };
    if (this.stickerSpray?.skipped.size) this.result.skippedStickers = [...this.stickerSpray.skipped];
    const carried = this.wet?.load ?? this.thickDriver?.load;
    if (carried) this.result.mixerLoad = this.init.brush.behavior.dirty ? carried : cleanMixer(carried);
    this.host.commit(this, surface, false);
    return this.result;
  }

  /** Abandons the stroke and restores the layer. */
  cancel(): void {
    if (this.closed) return;
    this.closed = true;
    if (this.lightTwin?.open) this.lightTwin.cancel();
    if (this.fluorTwin?.open) this.fluorTwin.cancel();
    if (this.thermoTwin?.open) this.thermoTwin.cancel();
    if (this.chromaTwin?.open) this.chromaTwin.cancel();
    if (this.phosphorTwin?.open) this.phosphorTwin.cancel();
    this.liveLightShadow = null;
    this.liveLightConverted = null;
    this.lightResult = null;
    if (this.ferroTwin?.open) this.ferroTwin.cancel();
    this.ferroResult = null;
    this.fluorResult = null;
    this.thermoResult = null;
    this.chromaResult = null;
    this.phosphorResult = null;
    this.host.commit(this, null, true);
  }
}

/** Pixels with their colour set to one grey (alpha kept). */
function greyPixels(data: ArrayLike<number>, grey: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(data.length);
  for (let i = 0; i < data.length; i += 4) {
    out[i] = out[i + 1] = out[i + 2] = grey;
    out[i + 3] = data[i + 3];
  }
  return out;
}

/** The Mixer Brush load a stroke starts with. */
export function mixerLoadForStroke(brush: PaintBrush, current: MixerLoad, color: readonly [number, number, number]): MixerLoad {
  if (!brush.loadsColor) return { reservoir: null, amount: 0, pickup: brush.mixer.cleanEachStroke ? null : current.pickup };
  if (brush.mixer.loadEachStroke || !current.reservoir) return loadMixer(current, color);
  return current;
}

/**
 * What any brush carries at the start of a stroke: the Mixer Brush as `mixerLoadForStroke`; a
 * wet-capable dab brush the paint colour, full, plus the carried paint when it is dirty; other
 * brushes nothing.
 */
export function brushLoadForStroke(brush: PaintBrush, current: MixerLoad, color: readonly [number, number, number]): MixerLoad {
  if (brush.engine === 'mixer') return mixerLoadForStroke(brush, current, color);
  // The palette knife carries no paint.
  if (brush.engine === 'impasto') return brush.loadsColor ? { reservoir: [color[0], color[1], color[2]], amount: 1, pickup: brush.behavior.dirty ? current.pickup : null } : EMPTY_MIXER_LOAD;
  if (brush.engine === 'wet') {
    const laysColor = brush.wet.tool === 'paint' || (brush.wet.tool === 'vortex' && brushVortex(brush).ink > 0);
    return laysColor ? { reservoir: [color[0], color[1], color[2]], amount: 1, pickup: brush.behavior.dirty ? current.pickup : null } : EMPTY_MIXER_LOAD;
  }
  if (usesPaintExchange(brush)) return { reservoir: [color[0], color[1], color[2]], amount: 1, pickup: brush.behavior.dirty ? current.pickup : null };
  return EMPTY_MIXER_LOAD;
}
