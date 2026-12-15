/**
 * `WetWorld`: the wet-media simulation of one canvas. It holds up to `MAX_WET_LANES` wet layers
 * ("lanes"), each a sparse set of 256 px tile slots in one `WebAssembly.Memory`, and steps all of
 * them together.
 *
 * - **Kernels.** It starts on the TypeScript kernel at once and switches to the WebAssembly SIMD
 *   kernel (in Web Workers when the page is cross-origin isolated, else on this thread) as soon as
 *   that has loaded. The kernels give identical bits, so the switch never changes the painting.
 * - **Determinism.** Time is counted in steps (`clock`), never in wall time. Batches never cross a
 *   multiple of `FREE_INTERVAL` and are at most `MAX_BATCH` steps, tiles wake up when anything
 *   alive comes within `STRIP` cells of their edge (so earlier or later wake-ups change nothing),
 *   and dry tiles are baked and freed only on multiples of `FREE_INTERVAL`, judged by their state
 *   at that step. So the result depends only on the edits and the steps at which they were made,
 *   not on frame rate, batch sizes, worker counts or the browser.
 * - **Edits** (dabs, water, drying, blowing, blending, smudging, blotting, re-wetting) run on this
 *   thread between batches; while a batch runs (`busy`) they throw, so callers queue them.
 * - **Display.** Each lane has a `base` surface: the layer's pixels under the wet paint. `display`
 *   gives the base with every live tile shaded (`filmPixel`), as an ordinary RGBA surface for the
 *   compositor. Tiles that dry are baked into the base and their slots freed.
 * - **Light paint.** Light is a fifth mass channel (suspended and settled), moving exactly as
 *   pigment does. A lane's `light` surface (one channel, see `paint-editor/light.ts`) is the
 *   light under the wet paint; `lightDisplay` shades the live light over it and drying bakes it
 *   in, as the colour is.
 * - **Engine B (WebGPU).** With a GPU engine attached (`attachGpu`) and at least `gpuMinTiles` live
 *   tiles, the GPU keeps a mirror of the slots: each edit uploads the rows it changed, each batch
 *   runs on the GPU too, and `displayGpu` shades every stale tile there at once. In lead mode
 *   (between strokes) the GPU steps a batch frame by frame while the CPU computes it (`gpuLead`).
 *   The CPU state stays the authority (edits, reads, drying, snapshots, baking); the GPU's copy
 *   only feeds the display.
 */

import { TILE, TiledSurface, finishTile, tileKey, type RasterRect, type Tile } from '../../raster/surface';
import {
  LivePatternField,
  moveLivePatternSnapshot,
  type LivePatternFieldSnapshot,
  type LivePatternStats,
  type LivePatternsInput,
  type LivePatternsSettings,
} from '../live-patterns';
import { sampleDisplacement, warpTiledSurfaceChannel, warpTiledSurfaceRgba, type DisplacementField, type DisplacementSelectionMask } from '../displacement';
import { filmPixel, pixelPigment, shadeLightTile, shadeTile } from './film';
import { stepSlotTs } from './kernel';
import {
  DEFAULT_WET_PAPER,
  DEFAULT_WET_PARAMS,
  DRY_EPS,
  EX,
  EY,
  FLAG_ALIVE,
  FLAG_BOTTOM,
  FLAG_LEFT,
  FLAG_RIGHT,
  FLAG_TOP,
  FLAT,
  FREE_INTERVAL,
  MAX_BATCH,
  MASS_CHANNELS,
  P_D0,
  P_DL,
  P_DA,
  P_DB,
  P_DR,
  P_FX,
  P_FY,
  P_H,
  P_L,
  P_P0,
  P_RHO,
  P_SW,
  P_UX,
  P_UY,
  PARAM_FLOATS,
  PLANE,
  SET_PLANES,
  SLOT_BYTES,
  SLOT_PLANES,
  SLOT_SIDE,
  STRIP,
  W9,
  WET_TILE,
  normalizeTilt,
  PAPER_CAPACITY,
  normalizeWetParams,
  packPaperDeltas,
  packWetParams,
  type WetPaper,
  type WetParams,
  type WetTilt,
} from './model';
import { canShareMemory, loadWetKernel, wetSimdSupported, wetSupport, WetWorkerPool, type WetSupport, type WetWorkerLayout } from './wasm';
import type { WetGpuEngine, WetGpuJob } from './gpu';

/** Wet layers a world can hold at once. */
export const MAX_WET_LANES = 8;
/** Tile slots at most (about 3.99 GB with 49 planes a slot, inside wasm32's 4 GB). Water reaching a tile past this is lost. */
export const MAX_WET_SLOTS = 328;
/** Floats per slot. */
const SLOT_FLOATS = SLOT_PLANES * PLANE;
const S = SLOT_SIDE;
/** Planes a snapshot keeps per slot: the current set and the deposit (pigment and light). */
const SNAP_PLANES = SET_PLANES + MASS_CHANNELS;

/** A flow map: a vector per document pixel, in cells per step² at strength 1. */
export type WetFlowField = (x: number, y: number) => readonly [number, number];

/** The paper as the simulation reads it. */
export interface WetPaperInput extends WetPaper {
  /** Grain height 0..1 at a document position (the paper's wet height map). */
  heightAt(x: number, y: number): number;
  /** Paper colour, sRGB bytes. */
  color: readonly [number, number, number];
  /**
   * The paper's wet properties at a document position, where paper regions change them (missing:
   * the paper's everywhere).
   */
  propertiesAt?(x: number, y: number): WetPaper;
}

export type WetKernelKind = 'typescript' | 'wasm' | 'wasm-threads';

export interface WetBackendInfo {
  kind: WetKernelKind;
  /** Threads stepping the simulation. */
  threads: number;
  /** Why it runs slower than it could, or `null`. */
  message: string | null;
}

export interface WetWorldOptions {
  /** Which kernel: `auto` (default: the fastest available), or force `typescript` / `wasm` (one thread). */
  kernel?: 'auto' | 'typescript' | 'wasm';
  /** Worker threads for the wasm kernel: `auto` (default: cores − 1, at most 10) or a number (0: none). */
  threads?: number | 'auto';
}

/** A wet layer's active ghost paint state: pigment per unit tracer and fade countdown. */
export interface WetGhostState {
  /** Pigment per unit of tracer (K_r, K_g, K_b, S). */
  pigment: [number, number, number, number];
  /** Free-interval ticks left before the ghost has fully faded. */
  remaining: number;
  /** Total free-interval ticks configured for the current ghost fade. */
  total: number;
  /** Linger seconds configured for the current ghost fade. */
  linger: number;
  /** When the fade starts: `immediate` (default, omitted) or `agent` (waits until `releaseGhost`). */
  trigger?: 'immediate' | 'agent';
}

export interface WetLaneOptions {
  params?: Partial<WetParams>;
  /** The layer's pixels under the wet paint (default empty). */
  base?: TiledSurface;
  flow?: WetFlowField | null;
  /** Flow map strength (default 1 when a flow map is given). */
  flowStrength?: number;
  /** The layer's light paint under the wet paint (one channel; default none). */
  light?: TiledSurface | null;
  /** Shared per-layer reaction-diffusion field outside the wet kernel. */
  livePatterns?: LivePatternField;
  /** Active ghost paint state on the layer, if any. */
  ghost?: WetGhostState | null;
}

interface Lane {
  id: string;
  index: number;
  params: WetParams;
  flow: WetFlowField | null;
  flowStrength: number;
  base: TiledSurface;
  /** Shaded display tiles by tile key, with the stamp they were shaded at. */
  shaded: Map<number, { stamp: number; tile: Tile }>;
  /** Tile keys edited since they were last shaded (shaded first). */
  urgent: Set<number>;
  /** Changes whenever its pixels (display) may have changed. */
  stamp: number;
  display: TiledSurface | null;
  /** Bumped whenever `shaded` changes; with the base id it keys the cached display. */
  shadedVersion: number;
  displayKey: string;
  /** Light paint under the wet paint (one channel). */
  light: TiledSurface;
  /** The lane has light (under it, or laid since): only then is light shaded. */
  lit: boolean;
  /** Active ghost paint using the light mass channel as tracer. */
  ghost: WetGhostState | null;
  /**
   * The ghost was started by a stroke that has laid no tracer yet (a live stroke is begun before its first dab), so
   * finding no tracer on the tiles must not end it: its dabs would then land as light.
   */
  ghostUnlaid: boolean;
  /** Shaded light tiles by tile key, with the stamp they were shaded at. */
  lightShaded: Map<number, { stamp: number; tile: Tile | null }>;
  lightDisplay: TiledSurface | null;
  lightKey: string;
  /** Half-resolution Gray-Scott reaction-diffusion field outside the wet kernel. */
  livePatterns: LivePatternField;
  /** The vortex swirl stirring the water on top of the flow map (fading), or `null`. */
  swirl: WetSwirlState | null;
}

const noLight = () => new TiledSurface(1, new Map(), 0);

function cloneGhost(g: WetGhostState | null | undefined): WetGhostState | null {
  return g ? { pigment: [...g.pigment] as [number, number, number, number], remaining: g.remaining, total: g.total, linger: g.linger, ...(g.trigger === 'agent' ? { trigger: 'agent' } : {}) } : null;
}

function newLane(
  id: string,
  index: number,
  params: WetParams,
  flow: WetFlowField | null,
  flowStrength: number,
  base: TiledSurface,
  light: TiledSurface | null | undefined,
  width: number,
  height: number,
  ghost?: WetGhostState | null,
  livePatterns?: LivePatternField
): Lane {
  const l = light ?? noLight();
  const g = cloneGhost(ghost);
  return {
    id,
    index,
    params,
    flow,
    flowStrength,
    base,
    shaded: new Map(),
    urgent: new Set(),
    stamp: 1,
    display: null,
    shadedVersion: 0,
    displayKey: '',
    light: l,
    lit: !g && l.tiles.size > 0,
    ghost: g,
    ghostUnlaid: false,
    lightShaded: new Map(),
    lightDisplay: null,
    lightKey: '',
    livePatterns: livePatterns ?? new LivePatternField(width, height),
    swirl: null,
  };
}

/** Totals for one wet layer. */
export interface WetLaneStats {
  /** Tiles being simulated. */
  activeTiles: number;
  /** Cells with surface water (at least `DRY_EPS` deep). */
  wetCells: number;
  /** Water on the surface plus in the paper, in cell-depth units. */
  water: number;
  /** Suspended plus settled pigment mass (sum of the four channels). */
  pigment: number;
  /** Document rectangle of the wet cells, or `null` when nothing is wet. */
  wetBounds: RasterRect | null;
}

/** One footprint of a vortex swirl: per-cell velocity (cells per step) over a document rectangle. */
export interface WetSwirlPatch {
  readonly rect: RasterRect;
  readonly ux: Float32Array;
  readonly uy: Float32Array;
}

/**
 * A layer's vortex swirl (`WetWorld.swirl`): a stir added on top of its flow map that fades out
 * linearly over `SWIRL_FADE_INTERVALS` free intervals (`FREE_INTERVAL` steps each). A new stroke
 * replaces it; symmetry copies of one stroke (swirls at the same clock) share it.
 */
export interface WetSwirlState {
  readonly patches: readonly WetSwirlPatch[];
  /** The clock the swirl was laid at. */
  readonly clock: number;
  /** Free intervals left before it is gone (`SWIRL_FADE_INTERVALS` when laid). */
  readonly remaining: number;
}

/** Free intervals (`FREE_INTERVAL` steps each) a vortex swirl keeps stirring the water, fading linearly. */
export const SWIRL_FADE_INTERVALS = 8;
/** Swirl patches a layer keeps at once (symmetry copies of one stroke); the oldest goes first. */
const MAX_SWIRL_PATCHES = 8;
/** Swirl velocity (cells per step) to flow map units, and the largest flow the swirl adds. */
const SWIRL_FLOW_GAIN = 0.08;
const SWIRL_FLOW_CAP = 0.015;

/** A copy of the whole simulation (for undo). */
export interface WetSnapshot {
  readonly clock: number;
  readonly tilt: WetTilt;
  readonly lanes: ReadonlyArray<{ id: string; index: number; params: WetParams; flow: WetFlowField | null; flowStrength: number; base: TiledSurface; light?: TiledSurface; lit?: boolean; ghost?: WetGhostState | null; livePatterns?: LivePatternFieldSnapshot; swirl?: WetSwirlState | null }>;
  /** Per active key: the current set and the deposit planes; and its last flags. */
  readonly slots: ReadonlyMap<number, { planes: Float32Array; last: number }>;
  /** Per-layer live-pattern snapshots (including layers whose water has already dried). */
  readonly patterns?: ReadonlyMap<string, LivePatternFieldSnapshot>;
  /** Bytes held. */
  readonly bytes: number;
}

/** Thrown for edits while a batch is running, and for bad arguments. */
export class WetWorldError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WetWorldError';
  }
}

interface Layout extends WetWorkerLayout {
  width: number;
  height: number;
}

function makeLayout(width: number, height: number): Layout {
  const tilesX = Math.ceil(width / WET_TILE);
  const tilesY = Math.ceil(height / WET_TILE);
  const perLane = tilesX * tilesY;
  const keys = perLane * MAX_WET_LANES;
  const ctl = 0;
  const params = 1024;
  const table = params + MAX_WET_LANES * PARAM_FLOATS * 4;
  const list = table + keys * 4;
  const flags = list + keys * 4;
  const last = flags + keys * 4;
  const slots = Math.ceil((last + keys * 4) / 65536) * 65536;
  return { width, height, tilesX, tilesY, perLane, keys, ctl, params, table, list, flags, last, slots, slotBytes: SLOT_BYTES };
}

/** Rounds a height to 1/65536 so tiny floating-point differences in the grain never reach the simulation. */
function quantizeHeight(v: number): number {
  return Math.round(Math.min(1, Math.max(0, v)) * 65536) / 65536;
}

export class WetWorld {
  readonly width: number;
  readonly height: number;
  readonly layout: Layout;
  /** Steps simulated so far. */
  clock = 0;
  /** Messages for the user (slots ran out, a backend failed). */
  readonly warnings: string[] = [];
  private memory: WebAssembly.Memory;
  private readonly shared: boolean;
  private f32!: Float32Array;
  private i32!: Int32Array;
  private u32!: Uint32Array;
  private slotCount = 0;
  private readonly freeSlots: number[] = [];
  private readonly active: number[] = [];
  private parity = 0;
  private readonly lanes: (Lane | null)[] = new Array(MAX_WET_LANES).fill(null);
  private tilt: WetTilt = { ...FLAT };
  private paper: WetPaperInput;
  private paperBytes = new Uint8Array(3);
  private kind: WetKernelKind = 'typescript';
  private wasm: { step: (base: number, parity: number, prm: number) => number; halo: (table: number, slots: number, key: number, perLane: number, tilesX: number, tilesY: number, set: number) => void } | null = null;
  private pool: WetWorkerPool | null = null;
  private busyFlag = false;
  private halosDirty = false;
  private destroyed = false;
  private support: WetSupport;
  private readonly prm = new Float32Array(PARAM_FLOATS);
  // Engine B: the GPU mirror (see `attachGpu`).
  private gpu: WetGpuEngine | null = null;
  /** Live tiles at which the GPU takes over the display (default 16: a fully wet 1024² canvas). */
  gpuMinTiles = 16;
  private gpuLive = false;
  private gpuFailure: string | null = null;
  /** Slot → rows (1..256, inclusive) to upload; `[0, 257]` means the whole slot. */
  private readonly gpuDirty = new Map<number, [number, number]>();
  private gpuParamsDirty = true;
  /**
   * Lead mode (between strokes): a batch is not sent to the GPU all at once; `gpuLead` steps it
   * frame by frame while the CPU works through it, so the display moves on before the CPU is done.
   */
  gpuLeadMode = false;
  /** The batch the GPU is working through in lead mode. */
  private gpuPlan: { jobs: WetGpuJob[]; parity: number; total: number; done: number } | null = null;
  /** Resolves when the fastest available kernel is running (it may stay `typescript`). */
  readonly ready: Promise<WetBackendInfo>;

  constructor(width: number, height: number, paper: WetPaperInput, options: WetWorldOptions = {}) {
    if (!(width >= 1 && height >= 1 && width <= 16384 && height <= 16384)) throw new WetWorldError(`A wet canvas must be 1..16384 pixels per side, not ${width}×${height}.`);
    this.width = Math.round(width);
    this.height = Math.round(height);
    this.paper = paper;
    this.paperBytes.set(paper.color);
    this.layout = makeLayout(this.width, this.height);
    const wantKernel = options.kernel ?? 'auto';
    const threads = options.threads ?? 'auto';
    this.shared = wantKernel === 'auto' && threads !== 0 && canShareMemory();
    const pages = this.layout.slots / 65536 + Math.ceil((2 * SLOT_BYTES) / 65536);
    const maxPages = Math.min(65536, Math.ceil((this.layout.slots + MAX_WET_SLOTS * SLOT_BYTES) / 65536));
    this.memory = this.shared ? new WebAssembly.Memory({ initial: pages, maximum: maxPages, shared: true }) : new WebAssembly.Memory({ initial: pages });
    this.views();
    new Int32Array(this.memory.buffer, this.layout.table, this.layout.keys).fill(-1);
    this.support = wetSupport(true);
    this.ready = wantKernel === 'typescript' ? Promise.resolve(this.backend()) : this.start(threads);
  }

  // --- Backends ------------------------------------------------------------------

  private views(): void {
    const buf = this.memory.buffer;
    this.f32 = new Float32Array(buf);
    this.i32 = new Int32Array(buf);
    this.u32 = new Uint32Array(buf);
  }

  private async start(threads: number | 'auto'): Promise<WetBackendInfo> {
    try {
      const simd = await wetSimdSupported();
      this.support = wetSupport(simd);
      if (!simd || this.destroyed) return this.backend();
      const module = await loadWetKernel(this.shared);
      const inst = await WebAssembly.instantiate(module, { env: { memory: this.memory } });
      if (this.destroyed) return this.backend();
      this.wasm = inst.exports as unknown as NonNullable<WetWorld['wasm']>;
      this.kind = 'wasm';
      const n = threads === 'auto' ? Math.max(1, Math.min(10, this.support.cores - 1)) : Math.max(0, Math.floor(threads));
      if (this.shared && this.support.workers && n >= 2) {
        try {
          const pool = await WetWorkerPool.create(n, module, this.memory, this.layout);
          if (this.destroyed) pool.destroy();
          else {
            this.pool = pool;
            this.kind = 'wasm-threads';
          }
        } catch (e) {
          this.warnings.push(`Wet paint could not start its worker threads (${(e as Error).message}); it runs on one thread.`);
        }
      }
    } catch (e) {
      this.warnings.push(`The WebAssembly wet-media kernel did not load (${(e as Error).message}); wet paint runs in plain JavaScript.`);
    }
    return this.backend();
  }

  /** The kernel in use and why it is not faster. */
  backend(): WetBackendInfo {
    const threads = this.pool?.size ?? 1;
    let message = this.support.message;
    if (this.kind === 'typescript' && !message) message = this.wasm ? null : 'Wet paint runs in plain JavaScript until the WebAssembly kernel has loaded.';
    if (this.kind === 'wasm-threads') message = null;
    return { kind: this.kind, threads, message };
  }

  /** Whether a batch is running (edits throw until it ends). */
  get busy(): boolean {
    return this.busyFlag;
  }

  destroy(): void {
    this.destroyed = true;
    this.pool?.destroy();
    this.pool = null;
  }

  // --- Lanes ---------------------------------------------------------------------

  private laneOf(id: string): Lane {
    const l = this.lanes.find((x) => x?.id === id);
    if (!l) throw new WetWorldError(`There is no wet layer "${id}".`);
    return l;
  }

  hasLane(id: string): boolean {
    return this.lanes.some((x) => x?.id === id);
  }

  laneIds(): string[] {
    return this.lanes.filter((l): l is Lane => Boolean(l)).map((l) => l.id);
  }

  /** Adds a wet layer (or returns it). Throws when `MAX_WET_LANES` are in use. */
  ensureLane(id: string, options: WetLaneOptions = {}): void {
    this.requireIdle();
    const existing = this.lanes.find((x) => x?.id === id);
    if (existing) {
      if (options.params) this.setParams(id, options.params);
      if (options.base) this.setBase(id, options.base);
      if (options.light) this.setLight(id, options.light);
      if (options.livePatterns && existing.livePatterns !== options.livePatterns) {
        existing.livePatterns = options.livePatterns;
        this.touchAll(existing);
      }
      if (options.ghost !== undefined) this.setGhost(id, options.ghost);
      return;
    }
    const index = this.lanes.indexOf(null);
    if (index < 0) throw new WetWorldError(`At most ${MAX_WET_LANES} layers can hold wet paint at once; dry one (dry_paint) first.`);
    this.lanes[index] = newLane(
      id,
      index,
      normalizeWetParams(options.params ?? {}, DEFAULT_WET_PARAMS),
      options.flow ?? null,
      options.flow ? (options.flowStrength ?? 1) : 0,
      options.base ?? new TiledSurface(4, new Map(), 0),
      options.light,
      this.width,
      this.height,
      options.ghost,
      options.livePatterns
    );
    this.pack(this.lanes[index]!);
  }

  /** Drops a wet layer and its wet paint (nothing is baked). */
  removeLane(id: string): void {
    this.requireIdle();
    const lane = this.laneOf(id);
    for (const key of [...this.active]) if (this.laneIndexOf(key) === lane.index) this.free(key);
    this.lanes[lane.index] = null;
  }

  getParams(id: string): WetParams {
    return { ...this.laneOf(id).params };
  }

  setParams(id: string, params: Partial<WetParams>): WetParams {
    this.requireIdle();
    const lane = this.laneOf(id);
    lane.params = normalizeWetParams(params, lane.params);
    this.pack(lane);
    return { ...lane.params };
  }

  getLivePatterns(id: string): LivePatternsSettings {
    return { ...this.laneOf(id).livePatterns.settings };
  }

  hasLivePatterns(id: string): boolean {
    const lane = this.laneOf(id);
    return lane.livePatterns.enabled;
  }

  livePatternField(id: string): LivePatternField {
    return this.laneOf(id).livePatterns;
  }

  setLivePatterns(id: string, settings: LivePatternsInput): LivePatternsSettings {
    this.requireIdle();
    const lane = this.laneOf(id);
    const next = lane.livePatterns.configure(settings);
    this.touchAll(lane);
    return next;
  }

  seedLivePatterns(id: string, cx: number, cy: number, radius: number, seed = 1, strength = 1, settings?: LivePatternsInput): number {
    this.requireIdle();
    const lane = this.laneOf(id);
    if (settings) lane.livePatterns.configure(settings);
    const count = lane.livePatterns.seedDisc(cx, cy, radius, seed, strength);
    if (count > 0) this.touchAll(lane);
    return count;
  }

  livePatternStats(id: string): LivePatternStats {
    const lane = this.laneOf(id);
    return lane.livePatterns.stats((tx, ty, lx, ly) => this.isPatternCellWet(lane, tx, ty, lx, ly));
  }

  private isPatternCellWet(lane: Lane, tx: number, ty: number, lx: number, ly: number): boolean {
    const { tilesX, tilesY, perLane } = this.layout;
    if (tx < 0 || ty < 0 || tx >= tilesX || ty >= tilesY) return false;
    const slot = this.slotOf(lane.index * perLane + ty * tilesX + tx);
    if (slot < 0) return false;
    const cur = this.slotBase(slot) + this.parity * SET_PLANES * PLANE;
    const x0 = lx * 2 + 1;
    const y0 = ly * 2 + 1;
    const c00 = y0 * S + x0;
    const c10 = c00 + 1;
    const c01 = c00 + S;
    const c11 = c01 + 1;
    const rhoBase = cur + P_RHO * PLANE;
    const swBase = cur + P_SW * PLANE;
    const f = this.f32;
    return (
      f[rhoBase + c00] + f[swBase + c00] > DRY_EPS ||
      f[rhoBase + c10] + f[swBase + c10] > DRY_EPS ||
      f[rhoBase + c01] + f[swBase + c01] > DRY_EPS ||
      f[rhoBase + c11] + f[swBase + c11] > DRY_EPS
    );
  }

  getTilt(): WetTilt {
    return { ...this.tilt };
  }

  setTilt(tilt: Partial<WetTilt>): WetTilt {
    this.requireIdle();
    this.tilt = normalizeTilt(tilt, this.tilt);
    for (const l of this.lanes) if (l) this.pack(l);
    return { ...this.tilt };
  }

  /** Changes the paper: heights of live tiles are refilled, rates repacked. */
  setPaper(paper: WetPaperInput): void {
    this.requireIdle();
    this.paper = paper;
    this.paperBytes.set(paper.color);
    for (const key of this.active) this.fillPaper(key);
    for (const l of this.lanes) {
      if (!l) continue;
      this.pack(l);
      this.touchAll(l);
    }
    this.refreshHalos();
  }

  /** Sets a layer's flow map (`null` removes it). */
  setFlow(id: string, flow: WetFlowField | null, strength = 1): void {
    this.requireIdle();
    const lane = this.laneOf(id);
    lane.flow = flow;
    lane.flowStrength = flow ? strength : 0;
    this.pack(lane);
    for (const key of this.active) if (this.laneIndexOf(key) === lane.index) this.fillFlow(key);
  }

  hasFlow(id: string): boolean {
    return Boolean(this.laneOf(id).flow);
  }

  /** The layer's vortex swirl still stirring its water (fading), or `null`. Read only. */
  swirlOf(id: string): WetSwirlState | null {
    return this.laneOf(id).swirl;
  }

  /** The pixels under a layer's wet paint. */
  getBase(id: string): TiledSurface {
    return this.laneOf(id).base;
  }

  /** Replaces the pixels under a layer's wet paint. */
  setBase(id: string, base: TiledSurface): void {
    const lane = this.laneOf(id);
    if (base === lane.base) return;
    lane.base = base;
    lane.shaded.clear();
    lane.shadedVersion++;
    lane.stamp++;
  }

  /** The light paint under a layer's wet paint (one channel). */
  getLight(id: string): TiledSurface {
    return this.laneOf(id).light;
  }

  /** Whether a layer has light paint, under its wet paint or in it. */
  isLit(id: string): boolean {
    const l = this.laneOf(id);
    return l.lit && !l.ghost;
  }

  /** Replaces the light paint under a layer's wet paint. */
  setLight(id: string, light: TiledSurface): void {
    const lane = this.laneOf(id);
    if (light === lane.light) return;
    lane.light = light;
    if (light.tiles.size && !lane.ghost) lane.lit = true;
    lane.lightShaded.clear();
    lane.stamp++;
  }

  /** Whether the layer has an active ghost (without copying its state, as `getGhost` does). */
  hasGhost(id: string): boolean {
    return this.laneOf(id).ghost !== null;
  }

  /** Active ghost paint state on the layer, or `null`. */
  getGhost(id: string): WetGhostState | null {
    return cloneGhost(this.laneOf(id).ghost);
  }

  /** Sets or clears a layer's active ghost paint state. */
  setGhost(id: string, ghost: WetGhostState | null): void {
    this.requireIdle();
    const lane = this.laneOf(id);
    lane.ghost = cloneGhost(ghost);
    lane.ghostUnlaid = false;
    if (lane.ghost) lane.lit = false;
  }

  /**
   * Starts a ghost paint fade on `id` with `pigment` per unit tracer and `linger` seconds. If an
   * earlier ghost of a different colour is still fading on the layer, it finishes at once first
   * (or keeps its paint when it was an unclaimed agent-triggered ghost).
   */
  startGhost(id: string, pigment: readonly [number, number, number, number], linger: number, stepsPerSecond = 120, trigger: 'immediate' | 'agent' = 'immediate'): void {
    this.requireIdle();
    const lane = this.laneOf(id);
    const p: [number, number, number, number] = [Math.fround(pigment[0]), Math.fround(pigment[1]), Math.fround(pigment[2]), Math.fround(pigment[3])];
    if (lane.ghost) {
      const g = lane.ghost.pigment;
      const same = Math.abs(g[0] - p[0]) <= 1e-6 && Math.abs(g[1] - p[1]) <= 1e-6 && Math.abs(g[2] - p[2]) <= 1e-6 && Math.abs(g[3] - p[3]) <= 1e-6;
      if (!same) {
        if (lane.ghost.trigger === 'agent') this.keepGhost(id);
        else this.fadeGhost(id, 1);
      }
    }
    const total = Math.max(1, Math.round((linger * stepsPerSecond) / FREE_INTERVAL));
    lane.ghost = { pigment: p, remaining: total, total, linger, ...(trigger === 'agent' ? { trigger: 'agent' } : {}) };
    lane.ghostUnlaid = true;
    lane.lit = false;
  }

  /**
   * Releases a held (`trigger: 'agent'`) ghost on `id` so its fade starts counting down on the
   * simulation clock over `linger` seconds (default: the lane's configured `linger`).
   */
  releaseGhost(id: string, linger?: number, stepsPerSecond = 120): void {
    this.requireIdle();
    const lane = this.laneOf(id);
    if (!lane.ghost) return;
    const l = linger ?? lane.ghost.linger;
    const total = Math.max(1, Math.round((l * stepsPerSecond) / FREE_INTERVAL));
    lane.ghost = { pigment: lane.ghost.pigment, remaining: total, total, linger: l };
  }

  /**
   * Drops a ghost lane's tracer (`P_L`, `P_DL`) without subtracting its pigment, so an unclaimed
   * or declined wet mutation stroke stays as ordinary wet paint.
   */
  keepGhost(id: string): void {
    this.requireIdle();
    const lane = this.laneOf(id);
    if (!lane.ghost) return;
    const f = this.f32;
    for (const key of this.active) {
      if (this.laneIndexOf(key) !== lane.index) continue;
      const slot = this.slotOf(key);
      if (slot < 0) continue;
      const b = this.slotBase(slot);
      const cur = b + this.parity * SET_PLANES * PLANE;
      f.fill(0, cur + P_L * PLANE, cur + (P_L + 1) * PLANE);
      f.fill(0, b + P_DL * PLANE, b + (P_DL + 1) * PLANE);
      this.gpuDirtySlot(slot, 1, WET_TILE);
    }
    lane.ghost = null;
    this.refreshHalos();
  }

  /** The flow strength the kernel runs a lane with: its own, or 1 while only a swirl stirs it. */
  private kernelFlowStrength(lane: Lane): number {
    return lane.flowStrength !== 0 ? lane.flowStrength : lane.swirl ? 1 : 0;
  }

  private pack(lane: Lane): void {
    packWetParams(lane.params, this.paper ?? DEFAULT_WET_PAPER, this.tilt, this.kernelFlowStrength(lane), this.prm);
    this.f32.set(this.prm, (this.layout.params + lane.index * PARAM_FLOATS * 4) >> 2);
    this.gpuParamsDirty = true;
  }

  private touchAll(lane: Lane): void {
    lane.stamp++;
  }

  // --- Slots ---------------------------------------------------------------------

  private laneIndexOf(key: number): number {
    return Math.floor(key / this.layout.perLane);
  }

  private slotOf(key: number): number {
    return this.i32[(this.layout.table >> 2) + key];
  }

  private slotBase(slot: number): number {
    return (this.layout.slots >> 2) + slot * SLOT_FLOATS;
  }

  private requireIdle(): void {
    if (this.busyFlag) throw new WetWorldError('The wet simulation is mid-step; wait for it (whenIdle) before changing it.');
  }

  /** Writes the active list into memory for the kernels. */
  private syncList(): void {
    const base = this.layout.list >> 2;
    this.active.sort((a, b) => a - b);
    for (let i = 0; i < this.active.length; i++) this.i32[base + i] = this.active[i];
    this.i32[(this.layout.ctl >> 2) + 4] = this.active.length;
  }

  private grow(slots: number): boolean {
    const need = this.layout.slots + slots * SLOT_BYTES;
    const have = this.memory.buffer.byteLength;
    if (need <= have) return true;
    try {
      this.memory.grow(Math.ceil((need - have) / 65536));
    } catch {
      return false;
    }
    this.views();
    return true;
  }

  /** Activates a tile of a lane. Returns false when no slot can be had. */
  private activate(key: number): boolean {
    if (this.slotOf(key) >= 0) return true;
    let slot = this.freeSlots.pop();
    if (slot === undefined) {
      if (this.slotCount >= MAX_WET_SLOTS || !this.grow(this.slotCount + 1)) {
        const msg = `Wet paint reached its memory limit (${MAX_WET_SLOTS} tiles of 256 px); water spreading further is lost. Dry some paint (dry_paint) to free memory.`;
        if (!this.warnings.includes(msg)) this.warnings.push(msg);
        return false;
      }
      slot = this.slotCount++;
    }
    const base = this.slotBase(slot);
    this.f32.fill(0, base, base + SLOT_FLOATS);
    this.i32[(this.layout.table >> 2) + key] = slot;
    this.u32[(this.layout.flags >> 2) + key] = 0;
    this.u32[(this.layout.last >> 2) + key] = 0;
    this.active.push(key);
    this.fillPaper(key);
    this.fillFlow(key);
    return true;
  }

  private free(key: number): void {
    const slot = this.slotOf(key);
    if (slot < 0) return;
    this.i32[(this.layout.table >> 2) + key] = -1;
    this.freeSlots.push(slot);
    const i = this.active.indexOf(key);
    if (i >= 0) this.active.splice(i, 1);
    const lane = this.lanes[this.laneIndexOf(key)];
    if (lane) {
      if (lane.shaded.delete(this.tileKeyOf(key))) lane.shadedVersion++;
      lane.stamp++;
    }
  }

  private tileXY(key: number): [number, number] {
    const t = key % this.layout.perLane;
    return [t % this.layout.tilesX, Math.floor(t / this.layout.tilesX)];
  }

  private tileKeyOf(key: number): number {
    const [tx, ty] = this.tileXY(key);
    return tileKey(tx, ty);
  }

  private fillPaper(key: number): void {
    this.gpuDirtySlot(this.slotOf(key), 0, SLOT_SIDE - 1);
    const [tx, ty] = this.tileXY(key);
    const h = this.slotBase(this.slotOf(key)) + P_H * PLANE;
    const { width, height } = this;
    for (let y = 0; y < S; y++) {
      const gy = ty * WET_TILE + y - 1;
      for (let x = 0; x < S; x++) {
        const gx = tx * WET_TILE + x - 1;
        this.f32[h + y * S + x] = gx < 0 || gy < 0 || gx >= width || gy >= height ? -1 : quantizeHeight(this.paper.heightAt(gx + 0.5, gy + 0.5));
      }
    }
    // Paper regions: each cell's differences from the paper (0 everywhere without regions).
    const b = this.slotBase(this.slotOf(key));
    const da = b + P_DA * PLANE;
    const db = b + P_DB * PLANE;
    const dr = b + P_DR * PLANE;
    const propertiesAt = this.paper.propertiesAt;
    if (!propertiesAt) {
      this.f32.fill(0, da, dr + PLANE);
      return;
    }
    const paper = this.paper;
    const d: [number, number, number] = [0, 0, 0];
    for (let y = 0; y < S; y++) {
      const gy = ty * WET_TILE + y - 1;
      for (let x = 0; x < S; x++) {
        const gx = tx * WET_TILE + x - 1;
        const i = y * S + x;
        if (gx < 0 || gy < 0 || gx >= width || gy >= height) {
          this.f32[da + i] = 0;
          this.f32[db + i] = 0;
          this.f32[dr + i] = 0;
          continue;
        }
        packPaperDeltas(paper, propertiesAt(gx + 0.5, gy + 0.5), d);
        this.f32[da + i] = d[0];
        this.f32[db + i] = d[1];
        this.f32[dr + i] = d[2];
      }
    }
  }

  private fillFlow(key: number): void {
    this.gpuDirtySlot(this.slotOf(key), 0, SLOT_SIDE - 1);
    const lane = this.lanes[this.laneIndexOf(key)]!;
    const [tx, ty] = this.tileXY(key);
    const b = this.slotBase(this.slotOf(key));
    const fx = b + P_FX * PLANE;
    const fy = b + P_FY * PLANE;
    for (let y = 1; y <= WET_TILE; y++) {
      for (let x = 1; x <= WET_TILE; x++) {
        const v = lane.flow ? lane.flow(tx * WET_TILE + x - 1 + 0.5, ty * WET_TILE + y - 1 + 0.5) : null;
        this.f32[fx + y * S + x] = v ? Math.fround(v[0]) : 0;
        this.f32[fy + y * S + x] = v ? Math.fround(v[1]) : 0;
      }
    }
    const sw = lane.swirl;
    if (!sw) return;
    // The swirl's stir, faded, on top (divided by the kernel's strength, which multiplies it back).
    const fade = sw.remaining / SWIRL_FADE_INTERVALS;
    const k = this.kernelFlowStrength(lane);
    const gx0 = tx * WET_TILE;
    const gy0 = ty * WET_TILE;
    for (const p of sw.patches) {
      const x0 = Math.max(gx0, p.rect.x);
      const y0 = Math.max(gy0, p.rect.y);
      const x1 = Math.min(gx0 + WET_TILE, p.rect.x + p.rect.width);
      const y1 = Math.min(gy0 + WET_TILE, p.rect.y + p.rect.height);
      for (let gy = y0; gy < y1; gy++) {
        for (let gx = x0; gx < x1; gx++) {
          const i = (gy - p.rect.y) * p.rect.width + (gx - p.rect.x);
          const sx = Math.max(-SWIRL_FLOW_CAP, Math.min(SWIRL_FLOW_CAP, p.ux[i]! * SWIRL_FLOW_GAIN * fade));
          const sy = Math.max(-SWIRL_FLOW_CAP, Math.min(SWIRL_FLOW_CAP, p.uy[i]! * SWIRL_FLOW_GAIN * fade));
          const j = (gy - gy0 + 1) * S + (gx - gx0 + 1);
          this.f32[fx + j] = Math.fround(this.f32[fx + j] + sx / k);
          this.f32[fy + j] = Math.fround(this.f32[fy + j] + sy / k);
        }
      }
    }
  }

  /** Refills the flow planes of a lane's live tiles that a swirl touches (its patches). */
  private refillSwirlTiles(lane: Lane, sw: WetSwirlState): void {
    for (const key of this.active) {
      if (this.laneIndexOf(key) !== lane.index) continue;
      const [tx, ty] = this.tileXY(key);
      const gx0 = tx * WET_TILE;
      const gy0 = ty * WET_TILE;
      const hit = sw.patches.some((p) => p.rect.x < gx0 + WET_TILE && p.rect.x + p.rect.width > gx0 && p.rect.y < gy0 + WET_TILE && p.rect.y + p.rect.height > gy0);
      if (hit) this.fillFlow(key);
    }
  }

  /** Ages every swirl by `intervals` free intervals: weaker, and gone (the flow map as it was) at the end. */
  private ageSwirls(intervals: number): void {
    if (intervals <= 0) return;
    for (const lane of this.lanes) {
      const sw = lane?.swirl;
      if (!lane || !sw) continue;
      const remaining = Math.max(0, sw.remaining - intervals);
      lane.swirl = remaining > 0 ? { ...sw, remaining } : null;
      if (!lane.swirl) this.pack(lane);
      this.refillSwirlTiles(lane, sw);
    }
  }

  /** Activates every tile of a lane within `STRIP` cells of a document rectangle. */
  private wake(lane: Lane, x0: number, y0: number, x1: number, y1: number): void {
    const { tilesX, tilesY, perLane } = this.layout;
    const tx0 = Math.max(0, Math.floor((x0 - STRIP) / WET_TILE));
    const ty0 = Math.max(0, Math.floor((y0 - STRIP) / WET_TILE));
    const tx1 = Math.min(tilesX - 1, Math.floor((x1 + STRIP) / WET_TILE));
    const ty1 = Math.min(tilesY - 1, Math.floor((y1 + STRIP) / WET_TILE));
    let added = false;
    for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++) added = this.activate(lane.index * perLane + ty * tilesX + tx) || added;
    if (added) this.syncList();
  }

  /** Fills one slot's halo in the current set from its neighbours (TypeScript). */
  private haloTs(key: number, set: number): void {
    const { tilesX, tilesY, perLane } = this.layout;
    const laneBase = this.laneIndexOf(key) * perLane;
    const [tx, ty] = this.tileXY(key);
    const f = this.f32;
    const nb = (dx: number, dy: number) => {
      const x = tx + dx;
      const y = ty + dy;
      if (x < 0 || y < 0 || x >= tilesX || y >= tilesY) return -1;
      return this.slotOf(laneBase + y * tilesX + x);
    };
    const me = this.slotBase(this.slotOf(key)) + set * SET_PLANES * PLANE;
    const n = nb(0, -1);
    const s = nb(0, 1);
    const w = nb(-1, 0);
    const e = nb(1, 0);
    const nw = nb(-1, -1);
    const ne = nb(1, -1);
    const sw = nb(-1, 1);
    const se = nb(1, 1);
    const off = set * SET_PLANES * PLANE;
    for (let k = 0; k < SET_PLANES; k++) {
      const mp = me + k * PLANE;
      const o = off + k * PLANE;
      if (n >= 0) f.copyWithin(mp + 1, this.slotBase(n) + o + 256 * S + 1, this.slotBase(n) + o + 256 * S + 257);
      if (s >= 0) f.copyWithin(mp + 257 * S + 1, this.slotBase(s) + o + S + 1, this.slotBase(s) + o + S + 257);
      if (w >= 0) for (let y = 1; y <= 256; y++) f[mp + y * S] = f[this.slotBase(w) + o + y * S + 256];
      if (e >= 0) for (let y = 1; y <= 256; y++) f[mp + y * S + 257] = f[this.slotBase(e) + o + y * S + 1];
      if (nw >= 0) f[mp] = f[this.slotBase(nw) + o + 256 * S + 256];
      if (ne >= 0) f[mp + 257] = f[this.slotBase(ne) + o + 256 * S + 1];
      if (sw >= 0) f[mp + 257 * S] = f[this.slotBase(sw) + o + S + 256];
      if (se >= 0) f[mp + 257 * S + 257] = f[this.slotBase(se) + o + S + 1];
    }
  }

  private halo(key: number, set: number): void {
    if (this.wasm) {
      const l = this.layout;
      this.wasm.halo(l.table, l.slots, key, l.perLane, l.tilesX, l.tilesY, set);
    } else this.haloTs(key, set);
  }

  /** Marks live slots' halos dirty so they are refilled once before the next step or read. */
  private refreshHalos(): void {
    this.halosDirty = true;
  }

  private flushHalos(): void {
    if (!this.halosDirty) return;
    this.halosDirty = false;
    for (const key of this.active) this.halo(key, this.parity);
  }

  // --- Stepping ------------------------------------------------------------------

  /** Whether anything is being simulated (in `id`, or any layer). */
  isActive(id?: string): boolean {
    if (id === undefined) return this.active.length > 0;
    const lane = this.laneOf(id);
    return this.active.some((k) => this.laneIndexOf(k) === lane.index);
  }

  /** Steps until the next batch boundary: at most `want`, `MAX_BATCH`, and the next free check. */
  private batchSize(want: number): number {
    const toFree = FREE_INTERVAL - (this.clock % FREE_INTERVAL);
    return Math.max(1, Math.min(want, MAX_BATCH, toFree));
  }

  /** Runs `n` steps on this thread (TypeScript or wasm kernel). */
  private runHere(n: number): void {
    this.flushHalos();
    const l = this.layout;
    const flagsBase = l.flags >> 2;
    const lastBase = l.last >> 2;
    const prmBase = l.params >> 2;
    for (let s = 0; s < n; s++) {
      for (const key of this.active) {
        const slot = this.slotOf(key);
        const lane = this.laneIndexOf(key);
        let fl: number;
        if (this.wasm) fl = this.wasm.step(l.slots + slot * SLOT_BYTES, this.parity, l.params + lane * PARAM_FLOATS * 4);
        else fl = stepSlotTs(this.f32, this.slotBase(slot), this.parity, this.f32.subarray(prmBase + lane * PARAM_FLOATS, prmBase + (lane + 1) * PARAM_FLOATS));
        this.u32[flagsBase + key] |= fl;
        this.u32[lastBase + key] = fl;
      }
      for (const key of this.active) this.halo(key, 1 - this.parity);
      this.parity = 1 - this.parity;
    }
  }

  /** After a batch: wake neighbours from the flags, free dead tiles on a free step, restamp. */
  private afterBatch(n: number): void {
    this.clock += n;
    const l = this.layout;
    const flagsBase = l.flags >> 2;
    const lastBase = l.last >> 2;
    const { tilesX, tilesY, perLane } = l;
    for (const lane of this.lanes) {
      if (!lane || !lane.livePatterns.enabled || lane.livePatterns.tiles.size === 0) continue;
      lane.livePatterns.step(
        n,
        (tx, ty, lx, ly) => this.isPatternCellWet(lane, tx, ty, lx, ly),
        (tx, ty) => this.slotOf(lane.index * perLane + ty * tilesX + tx) >= 0
      );
    }
    const wakeups: number[] = [];
    for (const key of this.active) {
      const fl = this.u32[flagsBase + key];
      this.u32[flagsBase + key] = 0;
      if (!(fl & FLAG_ALIVE)) continue;
      const laneBase = this.laneIndexOf(key) * perLane;
      const [tx, ty] = this.tileXY(key);
      const L = fl & FLAG_LEFT;
      const R = fl & FLAG_RIGHT;
      const T = fl & FLAG_TOP;
      const B = fl & FLAG_BOTTOM;
      const push = (x: number, y: number) => {
        if (x >= 0 && y >= 0 && x < tilesX && y < tilesY && this.slotOf(laneBase + y * tilesX + x) < 0) wakeups.push(laneBase + y * tilesX + x);
      };
      if (L) push(tx - 1, ty);
      if (R) push(tx + 1, ty);
      if (T) push(tx, ty - 1);
      if (B) push(tx, ty + 1);
      if (L && T) push(tx - 1, ty - 1);
      if (R && T) push(tx + 1, ty - 1);
      if (L && B) push(tx - 1, ty + 1);
      if (R && B) push(tx + 1, ty + 1);
    }
    let woke = false;
    for (const key of wakeups) woke = this.activate(key) || woke;
    if (this.clock % FREE_INTERVAL === 0) {
      this.ageSwirls(1);
      for (const lane of this.lanes) {
        if (!lane?.ghost || lane.ghost.trigger === 'agent') continue;
        const g = lane.ghost;
        const amount = g.remaining <= 1 ? 1 : 1 / g.remaining;
        g.remaining = Math.max(0, g.remaining - 1);
        this.fadeGhost(lane.id, amount);
      }
      const dead = this.active.filter((key) => {
        if (this.u32[lastBase + key] & FLAG_ALIVE) return false;
        const laneBase = this.laneIndexOf(key) * perLane;
        const [tx, ty] = this.tileXY(key);
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            const x = tx + dx;
            const y = ty + dy;
            if ((dx || dy) && x >= 0 && y >= 0 && x < tilesX && y < tilesY) {
              const nk = laneBase + y * tilesX + x;
              if (this.slotOf(nk) >= 0 && this.u32[lastBase + nk] & FLAG_ALIVE) return false;
            }
          }
        return true;
      });
      for (const key of dead) {
        this.bakeKey(key, false);
        this.free(key);
      }
      if (dead.length) woke = true;
    }
    if (woke) {
      this.syncList();
      this.refreshHalos();
    }
    for (const lane of this.lanes) if (lane) lane.stamp++;
  }

  /**
   * Steps the simulation `steps` times on this thread (the TypeScript or single-thread wasm
   * kernel). Throws while worker threads are in use; use `step` there.
   */
  stepSync(steps: number): number {
    this.requireIdle();
    if (this.pool) throw new WetWorldError('This wet world steps in worker threads; call step (async) instead.');
    let left = Math.max(0, Math.floor(steps));
    while (left > 0) {
      if (!this.active.length) {
        this.ageSwirls(Math.floor((this.clock + left) / FREE_INTERVAL) - Math.floor(this.clock / FREE_INTERVAL));
        this.clock += left;
        break;
      }
      const n = this.batchSize(left);
      this.gpuBatch(n);
      this.runHere(n);
      this.afterBatch(n);
      left -= n;
    }
    return this.clock;
  }

  /** Steps the simulation `steps` times (in worker threads when there are any). */
  async step(steps: number): Promise<number> {
    this.requireIdle();
    if (!this.pool) return this.stepSync(steps);
    let left = Math.max(0, Math.floor(steps));
    while (left > 0) {
      if (!this.active.length) {
        this.ageSwirls(Math.floor((this.clock + left) / FREE_INTERVAL) - Math.floor(this.clock / FREE_INTERVAL));
        this.clock += left;
        break;
      }
      const n = this.batchSize(left);
      this.flushHalos();
      this.gpuBatch(n);
      const ctl = this.layout.ctl >> 2;
      this.i32[ctl + 2] = 0;
      this.i32[ctl + 3] = 0;
      this.i32[ctl + 5] = this.parity;
      this.busyFlag = true;
      try {
        await this.pool.run(n);
      } finally {
        this.busyFlag = false;
      }
      this.parity = (this.parity + n) % 2;
      this.afterBatch(n);
      left -= n;
    }
    return this.clock;
  }

  /** Steps until nothing is wet or `maxSteps` have run. Returns the steps run. */
  async stepUntilDry(maxSteps: number): Promise<number> {
    const start = this.clock;
    while (this.active.length && this.clock - start < maxSteps) await this.step(Math.min(FREE_INTERVAL, maxSteps - (this.clock - start)));
    return this.clock - start;
  }

  /**
   * Steps only the live tiles that touch `region` (canvas pixels): a viewport, say, so a huge wet
   * canvas costs what is on screen. The other live tiles hold still (no flow, no drying) until a
   * later step reaches them, and water flowing out of the region stops at their edge; tiles the
   * region's water wakes up are stepped as usual. Holding tiles makes the result depend on the
   * regions, so a replay is only bit-identical with the same regions. Returns the clock.
   */
  async stepRegion(steps: number, region: RasterRect): Promise<number> {
    const release = this.hold(region);
    try {
      return await this.step(steps);
    } finally {
      release();
    }
  }

  /** `stepRegion` on this thread (throws while worker threads are in use, like `stepSync`). */
  stepRegionSync(steps: number, region: RasterRect): number {
    const release = this.hold(region);
    try {
      return this.stepSync(steps);
    } finally {
      release();
    }
  }

  /**
   * Takes the live tiles that miss `region` out of the active list until the returned release
   * is called. Their state is copied into the other ping-pong set first, so they read the same
   * whichever set is current when they come back.
   */
  private hold(region: RasterRect): () => void {
    this.requireIdle();
    const x0 = Math.floor(region.x / WET_TILE);
    const y0 = Math.floor(region.y / WET_TILE);
    const x1 = Math.floor((region.x + Math.max(0, region.width) - 1) / WET_TILE);
    const y1 = Math.floor((region.y + Math.max(0, region.height) - 1) / WET_TILE);
    const held = this.active.filter((key) => {
      const [tx, ty] = this.tileXY(key);
      return tx < x0 || tx > x1 || ty < y0 || ty > y1;
    });
    if (!held.length) return () => {};
    this.flushHalos();
    const setFloats = SET_PLANES * PLANE;
    for (const key of held) {
      const base = this.slotBase(this.slotOf(key));
      const src = base + this.parity * setFloats;
      this.f32.copyWithin(base + (1 - this.parity) * setFloats, src, src + setFloats);
    }
    const heldSet = new Set(held);
    this.active.splice(0, this.active.length, ...this.active.filter((k) => !heldSet.has(k)));
    this.syncList();
    return () => {
      for (const key of held) if (this.slotOf(key) >= 0 && !this.active.includes(key)) this.active.push(key);
      this.syncList();
      this.refreshHalos();
    };
  }

  // --- Edits ---------------------------------------------------------------------

  /** Float index of a cell's plane-0 value in the current set, or −1 (inactive / off the canvas). */
  private cell(lane: Lane, x: number, y: number): number {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return -1;
    const { tilesX, perLane } = this.layout;
    const slot = this.slotOf(lane.index * perLane + (y >> 8) * tilesX + (x >> 8));
    if (slot < 0) return -1;
    return this.slotBase(slot) + this.parity * SET_PLANES * PLANE + ((y & 255) + 1) * S + (x & 255) + 1;
  }

  /** Index of the same cell in the single (deposit, height, flow) planes, given `cell`. */
  private single(c: number): number {
    return c - this.parity * SET_PLANES * PLANE;
  }

  /**
   * Runs `fn` for every cell of a footprint (`cov` over `rect`, document cells) on a lane, waking
   * the tiles around it first, then refreshes halos. `fn` gets the cell index and its coverage.
   */
  private footprint(id: string, rect: RasterRect, cov: ArrayLike<number> | null, fn: (c: number, w: number, x: number, y: number) => void, wake = true): void {
    this.requireIdle();
    const lane = this.laneOf(id);
    const x0 = Math.max(0, rect.x);
    const y0 = Math.max(0, rect.y);
    const x1 = Math.min(this.width, rect.x + rect.width);
    const y1 = Math.min(this.height, rect.y + rect.height);
    if (x1 <= x0 || y1 <= y0) return;
    if (wake) this.wake(lane, x0, y0, x1 - 1, y1 - 1);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const w = cov ? cov[(y - rect.y) * rect.width + (x - rect.x)] : 1;
        if (!(w > 0)) continue;
        const c = this.cell(lane, x, y);
        if (c >= 0) fn(c, w, x, y);
      }
    }
    this.markEdited(lane, x0, y0, x1, y1);
    this.refreshHalos();
  }

  private markEdited(lane: Lane, x0: number, y0: number, x1: number, y1: number): void {
    const { tilesX, perLane } = this.layout;
    for (let ty = y0 >> 8; ty <= (y1 - 1) >> 8; ty++)
      for (let tx = x0 >> 8; tx <= (x1 - 1) >> 8; tx++) {
        lane.urgent.add(tileKey(tx, ty));
        const slot = this.slotOf(lane.index * perLane + ty * tilesX + tx);
        if (slot >= 0) this.gpuDirtySlot(slot, Math.max(1, y0 - ty * WET_TILE + 1), Math.min(WET_TILE, y1 - ty * WET_TILE));
      }
    lane.stamp++;
  }

  /** Adds water (depth units) at rest. */
  private addWaterAt(c: number, dw: number): void {
    const f = this.f32;
    for (let k = 0; k < 9; k++) f[c + k * PLANE] += W9[k] * dw;
    f[c + P_RHO * PLANE] += dw;
  }

  /**
   * Lays paint: `water` depth and pigment mass `pigment` (K r, g, b, S) per unit of coverage, or
   * per pixel from `field` (4 values per pixel of `rect`), and `light` (light paint mass) per unit
   * of coverage. Pigment and light without water land straight in the paper (settled).
   */
  paint(id: string, rect: RasterRect, cov: ArrayLike<number> | null, water: number, pigment: ArrayLike<number> | null, field: ArrayLike<number> | null = null, light = 0): void {
    if (!(water >= 0)) throw new WetWorldError(`water ${water} must be 0 or more.`);
    if (!(light >= 0)) throw new WetWorldError(`light ${light} must be 0 or more.`);
    if (light > 0) {
      const l = this.laneOf(id);
      if (!l.ghost) l.lit = true;
      else l.ghostUnlaid = false;
    }
    this.footprint(id, rect, cov, (c, w, x, y) => {
      const dw = Math.fround(water * w);
      if (dw > 0) this.addWaterAt(c, dw);
      const into = dw > 0 ? c + P_P0 * PLANE : this.single(c) + P_D0 * PLANE;
      if (field) {
        const o = ((y - rect.y) * rect.width + (x - rect.x)) * 4;
        for (let q = 0; q < 4; q++) this.f32[into + q * PLANE] += field[o + q] * w;
      } else if (pigment) for (let q = 0; q < 4; q++) this.f32[into + q * PLANE] += pigment[q] * w;
      if (light > 0) this.f32[into + 4 * PLANE] += light * w;
    });
  }

  /** Damp paper: fills the paper's water towards its capacity by `amount` (0..1) × coverage, plus a thin film of surface water. */
  wetPaper(id: string, rect: RasterRect, cov: ArrayLike<number> | null, amount: number): void {
    const capacity = PAPER_CAPACITY;
    this.footprint(id, rect, cov, (c, w) => {
      const a = Math.min(1, Math.max(0, amount * w));
      const s = c + P_SW * PLANE;
      this.f32[s] = Math.max(this.f32[s], Math.fround(capacity * a));
      this.addWaterAt(c, Math.fround(0.03 * a));
    });
  }

  /**
   * Takes water (and suspended pigment, and settled pigment) away: `water`, `suspended`,
   * `settled` are fractions 0..1 × coverage. A hair dryer takes water only (the pigment stays and
   * settles); blotting takes all three.
   */
  remove(id: string, rect: RasterRect, cov: ArrayLike<number> | null, water: number, suspended: number, settled: number, paperWater = water): void {
    this.footprint(
      id,
      rect,
      cov,
      (c, w) => {
        const f = this.f32;
        const kw = 1 - Math.min(1, Math.max(0, water * w));
        const kp = 1 - Math.min(1, Math.max(0, suspended * w));
        const kd = 1 - Math.min(1, Math.max(0, settled * w));
        const ks = 1 - Math.min(1, Math.max(0, paperWater * w));
        if (kw < 1) {
          for (let k = 0; k < 9; k++) f[c + k * PLANE] *= kw;
          f[c + P_RHO * PLANE] *= kw;
        }
        if (ks < 1) f[c + P_SW * PLANE] *= ks;
        if (kp < 1) for (let q = 0; q < MASS_CHANNELS; q++) f[c + (P_P0 + q) * PLANE] *= kp;
        if (kd < 1) {
          const d = this.single(c) + P_D0 * PLANE;
          for (let q = 0; q < MASS_CHANNELS; q++) f[d + q * PLANE] *= kd;
        }
      },
      false
    );
  }

  /** Pushes the water: adds velocity (`ux`, `uy` cells per step, each at most 0.1) × coverage. */
  push(id: string, rect: RasterRect, cov: ArrayLike<number> | null, ux: number, uy: number): void {
    const cap = 0.1;
    const sp = Math.hypot(ux, uy);
    if (sp > cap) {
      ux *= cap / sp;
      uy *= cap / sp;
    }
    this.footprint(
      id,
      rect,
      cov,
      (c, w) => {
        const f = this.f32;
        const rho = f[c + P_RHO * PLANE];
        if (!(rho >= DRY_EPS)) return;
        for (let k = 1; k < 9; k++) {
          const eu = EX[k] * ux * w + EY[k] * uy * w;
          f[c + k * PLANE] = Math.max(0, f[c + k * PLANE] + 3 * W9[k] * rho * eu);
        }
      },
      false
    );
  }

  /**
   * Swirls the water over `rect` according to a 2D velocity field (`field`: flat `[ux, uy]` array
   * of `rect.width * rect.height * 2`, coarse `{ vx, vy, cols, rows, step }` grid, or `(x, y) => [ux, uy]`),
   * capping per-cell velocity at `0.1`, lifting settled paint via `rewet` so older washes spin
   * visibly. The water then keeps turning under a fading stir (`WetSwirlState`, gone after
   * `SWIRL_FADE_INTERVALS` free intervals) on top of the layer's own flow map, which is left as
   * it was. Returns the largest shift (cells) the swirl moved wet paint by at once.
   */
  swirl(
    id: string,
    rect: RasterRect,
    field:
      | ArrayLike<number>
      | {
          readonly vx: ArrayLike<number>;
          readonly vy: ArrayLike<number>;
          readonly cols?: number;
          readonly rows?: number;
          readonly step?: number;
          readonly rect?: RasterRect;
        }
      | ((x: number, y: number) => readonly [number, number]),
    rewetAmount = 0.25
  ): number {
    if (rect.width <= 0 || rect.height <= 0) return 0;
    const cap = 0.1;
    const wRect = rect.width;
    const hRect = rect.height;
    const uxs = new Float32Array(wRect * hRect);
    const uys = new Float32Array(wRect * hRect);
    const cov = new Float32Array(wRect * hRect);

    const sampleAt = (x: number, y: number): [number, number] => {
      if (typeof field === 'function') {
        const v = field(x, y);
        return [v[0] ?? 0, v[1] ?? 0];
      }
      if ('vx' in field) {
        const step = field.step ?? 1;
        const ox = field.rect?.x ?? rect.x;
        const oy = field.rect?.y ?? rect.y;
        const cols = field.cols ?? wRect;
        const rows = field.rows ?? hRect;
        const gx = (x - ox) / step;
        const gy = (y - oy) / step;
        if (gx < 0 || gy < 0 || gx > cols - 1 || gy > rows - 1) return [0, 0];
        const c0 = Math.max(0, Math.min(cols - 1, Math.floor(gx)));
        const r0 = Math.max(0, Math.min(rows - 1, Math.floor(gy)));
        const c1 = Math.min(cols - 1, c0 + 1);
        const r1 = Math.min(rows - 1, r0 + 1);
        const fx = gx - c0;
        const fy = gy - r0;
        const i00 = r0 * cols + c0;
        const i10 = r0 * cols + c1;
        const i01 = r1 * cols + c0;
        const i11 = r1 * cols + c1;
        const w00 = (1 - fx) * (1 - fy);
        const w10 = fx * (1 - fy);
        const w01 = (1 - fx) * fy;
        const w11 = fx * fy;
        const vx =
          (field.vx[i00] ?? 0) * w00 +
          (field.vx[i10] ?? 0) * w10 +
          (field.vx[i01] ?? 0) * w01 +
          (field.vx[i11] ?? 0) * w11;
        const vy =
          (field.vy[i00] ?? 0) * w00 +
          (field.vy[i10] ?? 0) * w10 +
          (field.vy[i01] ?? 0) * w01 +
          (field.vy[i11] ?? 0) * w11;
        return [vx, vy];
      }
      const idx = ((y - rect.y) * wRect + (x - rect.x)) * 2;
      return [field[idx] ?? 0, field[idx + 1] ?? 0];
    };

    let anySpin = false;
    for (let yy = 0; yy < hRect; yy++) {
      const y = rect.y + yy;
      for (let xx = 0; xx < wRect; xx++) {
        const x = rect.x + xx;
        const i = yy * wRect + xx;
        let [ux, uy] = sampleAt(x, y);
        const sp = Math.hypot(ux, uy);
        if (sp <= 1e-6) continue;
        if (sp > cap) {
          ux = (ux * cap) / sp;
          uy = (uy * cap) / sp;
        }
        uxs[i] = Math.fround(ux);
        uys[i] = Math.fround(uy);
        cov[i] = Math.min(1, Math.hypot(ux, uy) / cap);
        anySpin = true;
      }
    }
    if (!anySpin) return 0;

    if (rewetAmount > 0) {
      this.rewet(
        id,
        rect,
        cov,
        rewetAmount,
        [this.paperBytes[0]!, this.paperBytes[1]!, this.paperBytes[2]!],
        true
      );
    }

    const lane = this.laneOf(id);
    const moves: Array<[number, number, number]> = [];
    let peak = 0;
    this.footprint(
      id,
      rect,
      cov,
      (c, w, x, y) => {
        const f = this.f32;
        const rho = f[c + P_RHO * PLANE];
        if (!(rho >= DRY_EPS)) return;
        const i = (y - rect.y) * wRect + (x - rect.x);
        const ux = uxs[i]!;
        const uy = uys[i]!;
        const lift = Math.min(1, Math.max(0, rewetAmount * 1.4 * w));
        if (lift > 0) {
          const dBase = this.single(c) + P_D0 * PLANE;
          for (let q = 0; q < MASS_CHANNELS; q++) {
            const moved = Math.fround(f[dBase + q * PLANE] * lift);
            if (moved > 0) {
              f[dBase + q * PLANE] = Math.max(0, Math.fround(f[dBase + q * PLANE] - moved));
              f[c + (P_P0 + q) * PLANE] = Math.fround(f[c + (P_P0 + q) * PLANE] + moved);
            }
          }
        }
        for (let k = 1; k < 9; k++) {
          const eu = EX[k] * ux + EY[k] * uy;
          f[c + k * PLANE] = Math.max(0, Math.fround(f[c + k * PLANE] + 3 * W9[k] * rho * eu));
        }
        let nux = Math.fround(f[c + P_UX * PLANE] + ux);
        let nuy = Math.fround(f[c + P_UY * PLANE] + uy);
        const nsp = Math.hypot(nux, nuy);
        if (nsp > cap) {
          nux = Math.fround((nux * cap) / nsp);
          nuy = Math.fround((nuy * cap) / nsp);
        }
        f[c + P_UX * PLANE] = nux;
        f[c + P_UY * PLANE] = nuy;

        const sx = Math.round(ux * 16);
        const sy = Math.round(uy * 16);
        const shift = Math.hypot(sx, sy);
        if (shift > peak) peak = shift;
        if (sx || sy) {
          const from = this.cell(lane, x - sx, y - sy);
          if (from >= 0 && f[from + P_RHO * PLANE] >= DRY_EPS) {
            moves.push([from, c, Math.min(0.45, w * 0.35)]);
          }
        }
      },
      false
    );

    if (moves.length > 0) {
      const f = this.f32;
      const taken = moves.map(([from, , a]) => {
        const t = new Float32Array(MASS_CHANNELS);
        for (let q = 0; q < MASS_CHANNELS; q++) {
          const idx = from + (P_P0 + q) * PLANE;
          t[q] = Math.fround(f[idx] * a);
          f[idx] = Math.max(0, Math.fround(f[idx] - t[q]));
        }
        return t;
      });
      moves.forEach(([, to], idx) => {
        const t = taken[idx]!;
        for (let q = 0; q < MASS_CHANNELS; q++) {
          f[to + (P_P0 + q) * PLANE] = Math.fround(f[to + (P_P0 + q) * PLANE] + t[q]!);
        }
      });
    }

    // Keep stirring for a while: one swirl per layer, faded out over SWIRL_FADE_INTERVALS (it never
    // becomes the layer's flow map). Symmetry copies of a stroke (same clock) share the slot.
    const patch: WetSwirlPatch = { rect: { ...rect }, ux: uxs, uy: uys };
    const prev = lane.swirl;
    const patches = prev && prev.clock === this.clock ? [...prev.patches, patch].slice(-MAX_SWIRL_PATCHES) : [patch];
    lane.swirl = { patches, clock: this.clock, remaining: SWIRL_FADE_INTERVALS };
    this.pack(lane);
    if (prev) this.refillSwirlTiles(lane, prev);
    this.refillSwirlTiles(lane, lane.swirl);
    this.refreshHalos();
    return peak;
  }

  /** Blends wet paint: each wet cell's suspended pigment (and light) moves `strength` × coverage towards the footprint's mean. */
  blend(id: string, rect: RasterRect, cov: ArrayLike<number> | null, strength: number): void {
    const lane = this.laneOf(id);
    const sums = [0, 0, 0, 0, 0];
    let wsum = 0;
    const cells: Array<[number, number]> = [];
    this.footprint(
      id,
      rect,
      cov,
      (c, w) => {
        if (!(this.f32[c + P_RHO * PLANE] >= DRY_EPS)) return;
        cells.push([c, w]);
        wsum += w;
        for (let q = 0; q < MASS_CHANNELS; q++) sums[q] += this.f32[c + (P_P0 + q) * PLANE] * w;
      },
      false
    );
    if (!(wsum > 0)) return;
    const k = Math.min(1, Math.max(0, strength));
    for (const [c, w] of cells) for (let q = 0; q < MASS_CHANNELS; q++) {
      const i = c + (P_P0 + q) * PLANE;
      this.f32[i] += k * w * (sums[q] / wsum - this.f32[i]);
    }
    lane.stamp++;
    this.refreshHalos();
  }

  /**
   * Drags wet paint by (`dx`, `dy`) cells: each footprint cell takes `strength` × coverage of the
   * water and suspended pigment (and light) of the cell it came from (a smudge through wet paint).
   */
  drag(id: string, rect: RasterRect, cov: ArrayLike<number> | null, dx: number, dy: number, strength: number): void {
    const lane = this.laneOf(id);
    const sx = Math.round(dx);
    const sy = Math.round(dy);
    if (!sx && !sy) return;
    const moves: Array<[number, number, number]> = [];
    this.footprint(
      id,
      rect,
      cov,
      (c, w, x, y) => {
        const from = this.cell(lane, x - sx, y - sy);
        if (from < 0) return;
        moves.push([from, c, Math.min(1, Math.max(0, strength * w))]);
      },
      true
    );
    const f = this.f32;
    // Take from the sources first (so a chain of moves never moves paint twice), then lay it down.
    const taken = moves.map(([from, , a]) => {
      const t = new Float32Array(10 + MASS_CHANNELS);
      for (let k = 0; k < 9; k++) {
        t[k] = f[from + k * PLANE] * a;
        f[from + k * PLANE] -= t[k];
      }
      t[9] = f[from + P_RHO * PLANE] * a;
      f[from + P_RHO * PLANE] -= t[9];
      for (let q = 0; q < MASS_CHANNELS; q++) {
        t[10 + q] = f[from + (P_P0 + q) * PLANE] * a;
        f[from + (P_P0 + q) * PLANE] -= t[10 + q];
      }
      return t;
    });
    moves.forEach(([, to], i) => {
      const t = taken[i];
      // Arriving water carries the drag direction a little.
      for (let k = 0; k < 9; k++) f[to + k * PLANE] += t[k];
      f[to + P_RHO * PLANE] += t[9];
      for (let q = 0; q < MASS_CHANNELS; q++) f[to + (P_P0 + q) * PLANE] += t[10 + q];
    });
    this.refreshHalos();
  }

  /**
   * Winds a layer's wet paint along a vortex's integrated backward displacement (`field`, document
   * px): every cell the field moves by at least half a cell takes what the cell at `x + d(x)`
   * (rounded) held before, as a dry vortex moves pixels. The water (its distributions, depth,
   * velocity and the paper's water), its suspended and settled pigment and light move; the paper
   * (height, flow map, absorption) stays. The dried paint and light under it (`base`, `light`) wind
   * the same way. Cells outside `selection` (document-space mask, 0 = untouched), and cells whose
   * source is off the canvas, keep their paint.
   * Returns the document rectangle that changed, or `null`.
   */
  wind(id: string, field: DisplacementField, selection: DisplacementSelectionMask | null = null): RasterRect | null {
    if (!(field.maxDisplacement > 0.5)) return null;
    const lane = this.laneOf(id);
    const fx0 = Math.max(0, Math.floor(field.rect.x));
    const fy0 = Math.max(0, Math.floor(field.rect.y));
    const fx1 = Math.min(this.width, Math.ceil(field.rect.x + field.rect.width));
    const fy1 = Math.min(this.height, Math.ceil(field.rect.y + field.rect.height));
    if (fx1 <= fx0 || fy1 <= fy0) return null;
    const pad = Math.ceil(field.maxDisplacement) + 2;
    // Every cell that receives, with the cell it takes from (-1: nothing there).
    const moves: number[] = [];
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    this.footprint(id, { x: fx0 - pad, y: fy0 - pad, width: fx1 - fx0 + 2 * pad, height: fy1 - fy0 + 2 * pad }, null, () => {}, true);
    for (let y = fy0; y < fy1; y++) {
      for (let x = fx0; x < fx1; x++) {
        if (selection && (x >= selection.width || y >= selection.height || selection.data[y * selection.width + x] === 0)) continue;
        const d = sampleDisplacement(field, x, y);
        const sx = Math.round(x + d.dx);
        const sy = Math.round(y + d.dy);
        // Nothing comes in from beyond the canvas: a cell whose source is off it keeps its paint.
        if ((sx === x && sy === y) || sx < 0 || sy < 0 || sx >= this.width || sy >= this.height) continue;
        const c = this.cell(lane, x, y);
        if (c < 0) continue;
        moves.push(c, this.cell(lane, sx, sy));
        if (x < x0) x0 = x;
        if (y < y0) y0 = y;
        if (x > x1) x1 = x;
        if (y > y1) y1 = y;
      }
    }
    if (!moves.length) return null;
    const f = this.f32;
    const set = [0, 1, 2, 3, 4, 5, 6, 7, 8, P_RHO, P_UX, P_UY, P_SW, P_P0, P_P0 + 1, P_P0 + 2, P_P0 + 3, P_L];
    const settled = [P_D0, P_D0 + 1, P_D0 + 2, P_D0 + 3, P_DL];
    const n = set.length + settled.length;
    // Read every source before writing any cell, so paint never moves twice.
    const taken = new Float32Array((moves.length / 2) * n);
    for (let m = 0, t = 0; m < moves.length; m += 2, t += n) {
      const from = moves[m + 1]!;
      if (from < 0) continue;
      const s = this.single(from);
      for (let q = 0; q < set.length; q++) taken[t + q] = f[from + set[q]! * PLANE]!;
      for (let q = 0; q < settled.length; q++) taken[t + set.length + q] = f[s + settled[q]! * PLANE]!;
    }
    for (let m = 0, t = 0; m < moves.length; m += 2, t += n) {
      const to = moves[m]!;
      const s = this.single(to);
      for (let q = 0; q < set.length; q++) f[to + set[q]! * PLANE] = taken[t + q]!;
      for (let q = 0; q < settled.length; q++) f[s + settled[q]! * PLANE] = taken[t + set.length + q]!;
    }
    const rect = { x: x0, y: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 };
    this.markEdited(lane, rect.x, rect.y, rect.x + rect.width, rect.y + rect.height);
    this.refreshHalos();
    // The dried paint and light under the water wind with it.
    const clip = { width: this.width, height: this.height };
    const base = warpTiledSurfaceRgba(lane.base, field, { clip, selection }).surface;
    if (base !== lane.base) this.setBase(id, base);
    if (lane.light.tiles.size) {
      const light = warpTiledSurfaceChannel(lane.light, field, { clip, selection }).surface;
      if (light !== lane.light) this.setLight(id, light);
    }
    return rect;
  }

  /**
   * Re-wetting: lifts `amount` × coverage of the dried paint in the layer's pixels (`base`) back into
   * the paper as settled pigment, so water can move it again, and the same share of its light
   * paint (`light`) as settled light. Only where there is surface water.
   */
  rewet(id: string, rect: RasterRect, cov: ArrayLike<number> | null, amount: number, paper: readonly [number, number, number], suspend = false): void {
    const lane = this.laneOf(id);
    const pig = [0, 0, 0, 0];
    const tiles = new Map(lane.base.tiles);
    const written = new Set<number>();
    const lightTiles = lane.lit && !lane.ghost ? new Map(lane.light.tiles) : null;
    const lightWritten = new Set<number>();
    const scratch = new Uint8ClampedArray(4);
    this.footprint(
      id,
      rect,
      cov,
      (c, w, x, y) => {
        if (!(this.f32[c + P_RHO * PLANE] >= DRY_EPS)) return;
        const a = Math.min(1, Math.max(0, amount * w));
        if (!(a > 0)) return;
        const key = tileKey(x >> 8, y >> 8);
        const li = (y & 255) * TILE + (x & 255);
        let lt = lightTiles?.get(key);
        if (lt && (lt.uniform ?? 1) !== 0) {
          if (!lightWritten.has(key)) {
            const data = lt.data.length ? new Uint8ClampedArray(lt.data) : new Uint8ClampedArray(TILE * TILE).fill(lt.uniform ?? 0);
            lt = { data, uniform: null };
            lightTiles!.set(key, lt);
            lightWritten.add(key);
          }
          const lv = lt.data[li];
          if (lv > 0) {
            const lifted = Math.round(lv * a);
            lt.data[li] = lv - lifted;
            this.f32[this.single(c) + P_DL * PLANE] += Math.fround(lifted / 255);
          }
        }
        let tile = tiles.get(key);
        if (!tile) return;
        if (!written.has(key)) {
          tile = { data: new Uint8ClampedArray(tile.data), uniform: null };
          tiles.set(key, tile);
          written.add(key);
        }
        const i = ((y & 255) * TILE + (x & 255)) * 4;
        if (tile.data[i + 3] === 0) return;
        pixelPigment(tile.data, i, paper, pig);
        if (!(pig[0] > 0 || pig[1] > 0 || pig[2] > 0)) return;
        // What stays: (1 − a) of the film over the paper, as a pixel; what is lifted goes to the deposit (or suspended when `suspend`).
        const clear = new Uint8ClampedArray([0, 0, 0, 0]);
        filmPixel(pig[0] * (1 - a), pig[1] * (1 - a), pig[2] * (1 - a), 0, clear, 0, paper, 0, scratch, 0);
        tile.data.set(scratch, i);
        const into = suspend ? c + P_P0 * PLANE : this.single(c) + P_D0 * PLANE;
        for (let q = 0; q < 3; q++) this.f32[into + q * PLANE] += Math.fround(pig[q] * a);
      },
      false
    );
    if (written.size) {
      for (const key of written) {
        const t = finishTile(tiles.get(key)!.data, 4, 0);
        if (t) tiles.set(key, t);
        else tiles.delete(key);
      }
      this.setBase(id, new TiledSurface(4, tiles, 0));
    }
    if (lightWritten.size) {
      for (const key of lightWritten) {
        const t = finishTile(lightTiles!.get(key)!.data, 1, 0);
        if (t) lightTiles!.set(key, t);
        else lightTiles!.delete(key);
      }
      this.setLight(id, new TiledSurface(1, lightTiles!, 0));
    }
  }

  /**
   * Subtracts `amount` (0..1) of a ghost lane's remaining tracer (`P_L`, `P_DL`) and proportional
   * ghost pigment (`lane.ghost.pigment`) across all live tiles of `id`. Speeds up in cells that
   * are nearly dry so drying paint never pops. Clears the lane's `ghost` state once no tracer remains.
   */
  fadeGhost(id: string, amount: number): void {
    this.requireIdle();
    const lane = this.laneOf(id);
    if (!lane.ghost) return;
    const keys = this.active.filter((k) => this.laneIndexOf(k) === lane.index);
    let anyRemaining = false;
    for (const key of keys) {
      if (this.fadeGhostKey(key, lane, amount)) anyRemaining = true;
    }
    if ((!anyRemaining && !lane.ghostUnlaid) || amount >= 1 - 1e-6) lane.ghost = null;
    this.refreshHalos();
  }

  /** Whether any live tile of `lane` still holds ghost tracer (`P_L > 0` or `P_DL > 0`). */
  private hasGhostTracer(lane: Lane): boolean {
    const f = this.f32;
    for (const key of this.active) {
      if (this.laneIndexOf(key) !== lane.index) continue;
      const b = this.slotBase(this.slotOf(key));
      const cur = b + this.parity * SET_PLANES * PLANE;
      for (let y = 1; y <= WET_TILE; y++) {
        for (let x = 1; x <= WET_TILE; x++) {
          const c = y * S + x;
          if (f[cur + P_L * PLANE + c] > 0 || f[b + P_DL * PLANE + c] > 0) return true;
        }
      }
    }
    return false;
  }

  /**
   * Fades ghost tracer and pigment in one slot by `amount` (0..1). Returns whether any tracer
   * remains in the slot.
   */
  private fadeGhostKey(key: number, lane: Lane, amount: number): boolean {
    if (!lane.ghost) return false;
    const pig = lane.ghost.pigment;
    const slot = this.slotOf(key);
    if (slot < 0) return false;
    const b = this.slotBase(slot);
    const cur = b + this.parity * SET_PLANES * PLANE;
    const f = this.f32;
    const baseAmt = Math.min(1, Math.max(0, amount));
    let remainingTracer = false;
    let yMin = WET_TILE + 1;
    let yMax = 0;
    for (let y = 1; y <= WET_TILE; y++) {
      for (let x = 1; x <= WET_TILE; x++) {
        const c = y * S + x;
        const tl = f[cur + P_L * PLANE + c];
        const dl = f[b + P_DL * PLANE + c];
        if (!(tl > 0 || dl > 0)) continue;
        const water = f[cur + P_RHO * PLANE + c] + f[cur + P_SW * PLANE + c];
        const dryFade = water <= DRY_EPS ? 1 : water < 0.02 ? (1 - water / 0.02) * 0.5 : 0;
        const a = baseAmt >= 1 - 1e-6 ? 1 : Math.min(1, Math.max(baseAmt, dryFade));
        if (!(a > 0)) {
          remainingTracer = true;
          continue;
        }
        if (y < yMin) yMin = y;
        if (y > yMax) yMax = y;
        if (tl > 0) {
          const done = a >= 1 || tl * (1 - a) <= 1e-7;
          const dt = done ? tl : Math.fround(tl * a);
          const tNew = done ? 0 : Math.fround(tl - dt);
          f[cur + P_L * PLANE + c] = tNew;
          for (let q = 0; q < 4; q++) {
            const idx = cur + (P_P0 + q) * PLANE + c;
            const eps = Math.max(1e-3, pig[q] * 2e-4);
            const v = Math.max(0, Math.fround(f[idx] - Math.fround(dt * pig[q])));
            f[idx] = tNew === 0 && v <= eps ? 0 : v;
          }
          if (tNew > 0) remainingTracer = true;
        }
        if (dl > 0) {
          const done = a >= 1 || dl * (1 - a) <= 1e-7;
          const dd = done ? dl : Math.fround(dl * a);
          const dNew = done ? 0 : Math.fround(dl - dd);
          f[b + P_DL * PLANE + c] = dNew;
          for (let q = 0; q < 4; q++) {
            const idx = b + (P_D0 + q) * PLANE + c;
            const eps = Math.max(1e-3, pig[q] * 2e-4);
            const v = Math.max(0, Math.fround(f[idx] - Math.fround(dd * pig[q])));
            f[idx] = dNew === 0 && v <= eps ? 0 : v;
          }
          if (dNew > 0) remainingTracer = true;
        }
        if (f[cur + P_L * PLANE + c] === 0 && f[b + P_DL * PLANE + c] === 0) {
          for (let q = 0; q < 4; q++) {
            const eps = Math.max(1e-3, pig[q] * 2e-4);
            const pi = cur + (P_P0 + q) * PLANE + c;
            if (f[pi] <= eps) f[pi] = 0;
            const di = b + (P_D0 + q) * PLANE + c;
            if (f[di] <= eps) f[di] = 0;
          }
        }
      }
    }
    if (yMax >= yMin) {
      lane.urgent.add(this.tileKeyOf(key));
      this.gpuDirtySlot(slot, yMin, yMax);
      lane.stamp++;
    }
    return remainingTracer;
  }

  /**
   * Dries wet paint at once (everything settles where it is, the water goes): in `rect`, or the
   * whole layer. Whole tiles that end up dry are baked into the base and freed. Returns the
   * document rectangle that changed, or `null`.
   */
  dry(id: string, rect?: RasterRect): RasterRect | null {
    this.requireIdle();
    const lane = this.laneOf(id);
    const keys = this.active.filter((k) => this.laneIndexOf(k) === lane.index);
    if (!keys.length) return null;
    let bounds: RasterRect | null = null;
    const area = rect ?? { x: 0, y: 0, width: this.width, height: this.height };
    for (const key of keys) {
      const [tx, ty] = this.tileXY(key);
      const tr = { x: tx * WET_TILE, y: ty * WET_TILE, width: WET_TILE, height: WET_TILE };
      const x0 = Math.max(area.x, tr.x);
      const y0 = Math.max(area.y, tr.y);
      const x1 = Math.min(area.x + area.width, tr.x + tr.width, this.width);
      const y1 = Math.min(area.y + area.height, tr.y + tr.height, this.height);
      if (x1 <= x0 || y1 <= y0) continue;
      const whole = x0 === tr.x && y0 === tr.y && x1 >= Math.min(tr.x + WET_TILE, this.width) && y1 >= Math.min(tr.y + WET_TILE, this.height);
      if (whole) {
        if (this.bakeKey(key, true)) bounds = unionRect(bounds, { x: tr.x, y: tr.y, width: Math.min(WET_TILE, this.width - tr.x), height: Math.min(WET_TILE, this.height - tr.y) });
        this.free(key);
        continue;
      }
      const f = this.f32;
      const pig = lane.ghost && lane.ghost.trigger !== 'agent' ? lane.ghost.pigment : null;
      const clearTracer = Boolean(lane.ghost && lane.ghost.trigger === 'agent');
      for (let y = y0; y < y1; y++) {
        for (let x = x0; x < x1; x++) {
          const c = this.cell(lane, x, y);
          const d = this.single(c) + P_D0 * PLANE;
          if (clearTracer) {
            f[c + P_L * PLANE] = 0;
            f[d + 4 * PLANE] = 0;
          } else if (pig) {
            const tl = f[c + P_L * PLANE];
            const dl = f[d + 4 * PLANE];
            if (tl > 0 || dl > 0) {
              f[c + P_L * PLANE] = 0;
              f[d + 4 * PLANE] = 0;
              for (let q = 0; q < 4; q++) {
                const eps = Math.max(1e-3, pig[q] * 2e-4);
                const pi = c + (P_P0 + q) * PLANE;
                const pv = Math.max(0, Math.fround(f[pi] - Math.fround(tl * pig[q])));
                f[pi] = pv <= eps ? 0 : pv;
                const di = d + q * PLANE;
                const dv = Math.max(0, Math.fround(f[di] - Math.fround(dl * pig[q])));
                f[di] = dv <= eps ? 0 : dv;
              }
            }
          }
          for (let q = 0; q < MASS_CHANNELS; q++) {
            f[d + q * PLANE] += f[c + (P_P0 + q) * PLANE];
            f[c + (P_P0 + q) * PLANE] = 0;
          }
          for (let k = 0; k < 9; k++) f[c + k * PLANE] = 0;
          f[c + P_RHO * PLANE] = 0;
          f[c + P_UX * PLANE] = 0;
          f[c + P_UY * PLANE] = 0;
          f[c + P_SW * PLANE] = 0;
        }
      }
      bounds = unionRect(bounds, { x: x0, y: y0, width: x1 - x0, height: y1 - y0 });
      this.markEdited(lane, x0, y0, x1, y1);
    }
    if (lane.ghost && !lane.ghostUnlaid && !this.hasGhostTracer(lane)) lane.ghost = null;
    this.syncList();
    this.refreshHalos();
    lane.stamp++;
    return bounds;
  }

  /**
   * Bakes a slot's pigment into its lane's base (settling suspended pigment too when `all`).
   * Returns whether any pixel changed.
   */
  private bakeKey(key: number, all: boolean): boolean {
    const lane = this.lanes[this.laneIndexOf(key)]!;
    if (lane.ghost) {
      if (lane.ghost.trigger === 'agent') {
        const slot = this.slotOf(key);
        if (slot >= 0) {
          const b = this.slotBase(slot);
          const cur = b + this.parity * SET_PLANES * PLANE;
          this.f32.fill(0, cur + P_L * PLANE, cur + (P_L + 1) * PLANE);
          this.f32.fill(0, b + P_DL * PLANE, b + (P_DL + 1) * PLANE);
        }
      } else {
        this.fadeGhostKey(key, lane, 1);
      }
      if (!lane.ghostUnlaid && !this.hasGhostTracer(lane)) lane.ghost = null;
    }
    const [tx, ty] = this.tileXY(key);
    const tk = tileKey(tx, ty);
    // Light first: its dimming reads the pigment over it, which the colour bake leaves in place.
    let lightChanged = false;
    if (lane.lit && !lane.ghost) {
      const lout = this.shadeLightSlot(key, lane.light.tiles.get(tk) ?? null, all ? 'bake-all' : 'bake');
      if (lout) {
        const tiles = new Map(lane.light.tiles);
        const t = finishTile(lout, 1, 0);
        if (t) tiles.set(tk, t);
        else tiles.delete(tk);
        this.setLight(lane.id, new TiledSurface(1, tiles, 0));
        lightChanged = true;
      }
    }
    const src = lane.base.tiles.get(tk)?.data ?? null;
    const out = this.shadeSlot(key, src, all ? 'bake-all' : 'bake');
    if (lane.livePatterns.enabled) lane.livePatterns.markBaked(tx, ty);
    if (!out) return lightChanged;
    const tiles = new Map(lane.base.tiles);
    const t = finishTile(out, 4, 0);
    if (t) tiles.set(tk, t);
    else tiles.delete(tk);
    this.setBase(lane.id, new TiledSurface(4, tiles, 0));
    return true;
  }

  /** `shadeSlot` for light paint: one channel over a light tile (see `shadeLightTile`); `null` when nothing would change. */
  private shadeLightSlot(key: number, src: Tile | null, mode: 'display' | 'bake' | 'bake-all'): Uint8ClampedArray | null {
    const [tx, ty] = this.tileXY(key);
    const b = this.slotBase(this.slotOf(key));
    const cur = b + this.parity * SET_PLANES * PLANE;
    const full = src ? (src.data.length ? src.data : new Uint8ClampedArray(TILE * TILE).fill(src.uniform ?? 0)) : null;
    const out = full ? new Uint8ClampedArray(full) : new Uint8ClampedArray(TILE * TILE);
    const w = Math.min(WET_TILE, this.width - tx * WET_TILE);
    const h = Math.min(WET_TILE, this.height - ty * WET_TILE);
    const live = mode !== 'bake';
    const changed = shadeLightTile(this.f32, PLANE, S, b + P_D0 * PLANE, live ? cur + P_P0 * PLANE : -1, b + P_DL * PLANE, live ? cur + P_L * PLANE : -1, full, out, w, h);
    return changed ? out : null;
  }

  /**
   * Shades one slot over a base tile. `display`: the wet look (suspended + settled, wet paper a
   * little darker); `bake`: settled pigment only; `bake-all`: suspended and settled (dry now).
   * Returns `null` when nothing would change the base.
   */
  private shadeSlot(key: number, src: Uint8ClampedArray | null, mode: 'display' | 'bake' | 'bake-all'): Uint8ClampedArray | null {
    const [tx, ty] = this.tileXY(key);
    const b = this.slotBase(this.slotOf(key));
    const cur = b + this.parity * SET_PLANES * PLANE;
    const out = src ? new Uint8ClampedArray(src) : new Uint8ClampedArray(TILE * TILE * 4);
    const w = Math.min(WET_TILE, this.width - tx * WET_TILE);
    const h = Math.min(WET_TILE, this.height - ty * WET_TILE);
    const lane = this.lanes[this.laneIndexOf(key)]!;
    const lit = lane.lit && !lane.ghost;
    let changed = shadeTile(
      this.f32,
      PLANE,
      S,
      b + P_D0 * PLANE,
      mode === 'bake' ? -1 : cur + P_P0 * PLANE,
      mode === 'display' ? cur + P_RHO * PLANE : -1,
      cur + P_SW * PLANE,
      src,
      out,
      w,
      h,
      this.paperBytes,
      // Glowing paint shows its own hue (see shadeTile).
      lit ? b + P_DL * PLANE : -1,
      lit && mode !== 'bake' ? cur + P_L * PLANE : -1
    );
    if (lane.livePatterns.enabled && lane.livePatterns.tiles.size > 0) {
      changed = lane.livePatterns.shadeTile(tx, ty, out, w, h) || changed;
    }
    return changed ? out : null;
  }

  /** The layer's pixels with all its wet paint dried where it is (the bake of "dry on save"); changes nothing. */
  bakedSurface(id: string): TiledSurface {
    this.requireIdle();
    const lane = this.laneOf(id);
    const tiles = new Map(lane.base.tiles);
    for (const key of this.active) {
      if (this.laneIndexOf(key) !== lane.index) continue;
      const tk = this.tileKeyOf(key);
      let out: Uint8ClampedArray | null;
      if (lane.ghost && lane.ghost.trigger !== 'agent') {
        const b = this.slotBase(this.slotOf(key));
        const cur = b + this.parity * SET_PLANES * PLANE;
        const savedP = this.f32.slice(cur + P_P0 * PLANE, cur + (P_P0 + MASS_CHANNELS) * PLANE);
        const savedD = this.f32.slice(b + P_D0 * PLANE, b + (P_D0 + MASS_CHANNELS) * PLANE);
        const pig = lane.ghost.pigment;
        for (let y = 1; y <= WET_TILE; y++) {
          for (let x = 1; x <= WET_TILE; x++) {
            const c = y * S + x;
            const tl = this.f32[cur + P_L * PLANE + c];
            const dl = this.f32[b + P_DL * PLANE + c];
            if (!(tl > 0 || dl > 0)) continue;
            this.f32[cur + P_L * PLANE + c] = 0;
            this.f32[b + P_DL * PLANE + c] = 0;
            for (let q = 0; q < 4; q++) {
              const eps = Math.max(1e-3, pig[q] * 2e-4);
              const pi = cur + (P_P0 + q) * PLANE + c;
              const pv = Math.max(0, Math.fround(this.f32[pi] - Math.fround(tl * pig[q])));
              this.f32[pi] = pv <= eps ? 0 : pv;
              const di = b + (P_D0 + q) * PLANE + c;
              const dv = Math.max(0, Math.fround(this.f32[di] - Math.fround(dl * pig[q])));
              this.f32[di] = dv <= eps ? 0 : dv;
            }
          }
        }
        out = this.shadeSlot(key, lane.base.tiles.get(tk)?.data ?? null, 'bake-all');
        this.f32.set(savedP, cur + P_P0 * PLANE);
        this.f32.set(savedD, b + P_D0 * PLANE);
      } else {
        out = this.shadeSlot(key, lane.base.tiles.get(tk)?.data ?? null, 'bake-all');
      }
      if (!out) continue;
      const t = finishTile(out, 4, 0);
      if (t) tiles.set(tk, t);
      else tiles.delete(tk);
    }
    return new TiledSurface(4, tiles, 0);
  }

  /** The layer's light paint with all its wet paint dried where it is (`bakedSurface` for light); changes nothing. */
  bakedLight(id: string): TiledSurface {
    this.requireIdle();
    const lane = this.laneOf(id);
    if (!lane.lit || lane.ghost) return lane.light;
    const tiles = new Map(lane.light.tiles);
    for (const key of this.active) {
      if (this.laneIndexOf(key) !== lane.index) continue;
      const tk = this.tileKeyOf(key);
      const out = this.shadeLightSlot(key, lane.light.tiles.get(tk) ?? null, 'bake-all');
      if (!out) continue;
      const t = finishTile(out, 1, 0);
      if (t) tiles.set(tk, t);
      else tiles.delete(tk);
    }
    return new TiledSurface(1, tiles, 0);
  }

  // --- Reading -------------------------------------------------------------------

  /**
   * Sums over a footprint of a lane, weighted by coverage: `weight` (coverage), `water` (surface
   * depth), `wet` (coverage of wet cells), `pigment` (suspended, 4 channels), `settled` (4 channels).
   */
  sample(id: string, rect: RasterRect, cov: ArrayLike<number> | null): { weight: number; water: number; wet: number; pigment: number[]; settled: number[] } {
    const lane = this.laneOf(id);
    const r = { weight: 0, water: 0, wet: 0, pigment: [0, 0, 0, 0], settled: [0, 0, 0, 0] };
    const x0 = Math.max(0, rect.x);
    const y0 = Math.max(0, rect.y);
    const x1 = Math.min(this.width, rect.x + rect.width);
    const y1 = Math.min(this.height, rect.y + rect.height);
    for (let y = y0; y < y1; y++) {
      for (let x = x0; x < x1; x++) {
        const w = cov ? cov[(y - rect.y) * rect.width + (x - rect.x)] : 1;
        if (!(w > 0)) continue;
        r.weight += w;
        const c = this.cell(lane, x, y);
        if (c < 0) continue;
        const rho = this.f32[c + P_RHO * PLANE];
        r.water += rho * w;
        if (rho >= DRY_EPS) r.wet += w;
        const d = this.single(c) + P_D0 * PLANE;
        for (let q = 0; q < 4; q++) {
          r.pigment[q] += this.f32[c + (P_P0 + q) * PLANE] * w;
          r.settled[q] += this.f32[d + q * PLANE] * w;
        }
      }
    }
    return r;
  }

  /** Surface water depth at a document cell (0 where nothing is simulated). */
  waterAt(id: string, x: number, y: number): number {
    const c = this.cell(this.laneOf(id), Math.floor(x), Math.floor(y));
    return c < 0 ? 0 : this.f32[c + P_RHO * PLANE];
  }

  /** Macroscopic fluid velocity (ux, uy) in cells per step at a document cell (0, 0 where dry). */
  velocityAt(id: string, x: number, y: number): [number, number] {
    const c = this.cell(this.laneOf(id), Math.floor(x), Math.floor(y));
    if (c < 0 || !(this.f32[c + P_RHO * PLANE] >= DRY_EPS)) return [0, 0];
    return [this.f32[c + P_UX * PLANE], this.f32[c + P_UY * PLANE]];
  }

  /** Totals for a layer (scans its live tiles). */
  stats(id: string): WetLaneStats {
    const lane = this.laneOf(id);
    const out: WetLaneStats = { activeTiles: 0, wetCells: 0, water: 0, pigment: 0, wetBounds: null };
    let bx0 = Infinity;
    let by0 = Infinity;
    let bx1 = -Infinity;
    let by1 = -Infinity;
    const f = this.f32;
    for (const key of this.active) {
      if (this.laneIndexOf(key) !== lane.index) continue;
      out.activeTiles++;
      const [tx, ty] = this.tileXY(key);
      const b = this.slotBase(this.slotOf(key));
      const cur = b + this.parity * SET_PLANES * PLANE;
      for (let y = 1; y <= 256; y++) {
        for (let x = 1; x <= 256; x++) {
          const c = y * S + x;
          const rho = f[cur + P_RHO * PLANE + c];
          out.water += rho + f[cur + P_SW * PLANE + c];
          for (let q = 0; q < 4; q++) out.pigment += f[cur + (P_P0 + q) * PLANE + c] + f[b + (P_D0 + q) * PLANE + c];
          if (rho >= DRY_EPS) {
            out.wetCells++;
            const gx = tx * WET_TILE + x - 1;
            const gy = ty * WET_TILE + y - 1;
            if (gx < bx0) bx0 = gx;
            if (gy < by0) by0 = gy;
            if (gx > bx1) bx1 = gx;
            if (gy > by1) by1 = gy;
          }
        }
      }
    }
    if (out.wetCells) out.wetBounds = { x: bx0, y: by0, width: bx1 - bx0 + 1, height: by1 - by0 + 1 };
    return out;
  }

  /** Whether a layer (or any) has surface water anywhere. */
  isWet(id?: string): boolean {
    const ids = id === undefined ? this.laneIds() : [id];
    return ids.some((x) => this.isActive(x));
  }

  /** Document rectangles of a layer's live tiles. */
  activeRects(id: string): RasterRect[] {
    const lane = this.laneOf(id);
    return this.active
      .filter((k) => this.laneIndexOf(k) === lane.index)
      .map((k) => {
        const [tx, ty] = this.tileXY(k);
        return { x: tx * WET_TILE, y: ty * WET_TILE, width: Math.min(WET_TILE, this.width - tx * WET_TILE), height: Math.min(WET_TILE, this.height - ty * WET_TILE) };
      });
  }

  // --- Display -------------------------------------------------------------------

  /** A number that changes whenever a layer's display may have changed. */
  stamp(id: string): number {
    return this.laneOf(id).stamp;
  }

  /**
   * The layer's pixels with its wet paint shaded in: the base with each live tile shaded over it.
   * At most `maxTiles` stale tiles are reshaded per call (edited tiles first); the rest keep their
   * last shading until the next call. Returns the surface and the tiles reshaded.
   */
  display(id: string, maxTiles = Infinity): { surface: TiledSurface; changed: RasterRect[]; pending: number } {
    const lane = this.laneOf(id);
    const keys = this.active.filter((k) => this.laneIndexOf(k) === lane.index);
    const stale = keys.filter((k) => lane.shaded.get(this.tileKeyOf(k))?.stamp !== lane.stamp);
    stale.sort((a, b) => Number(lane.urgent.has(this.tileKeyOf(b))) - Number(lane.urgent.has(this.tileKeyOf(a))) || (lane.shaded.get(this.tileKeyOf(a))?.stamp ?? 0) - (lane.shaded.get(this.tileKeyOf(b))?.stamp ?? 0));
    const changed: RasterRect[] = [];
    let done = 0;
    for (const key of stale) {
      if (done >= maxTiles) break;
      const tk = this.tileKeyOf(key);
      const src = lane.base.tiles.get(tk)?.data ?? null;
      const out = this.shadeSlot(key, src, 'display');
      const tile = out ? finishTile(out, 4, 0) : (lane.base.tiles.get(tk) ?? null);
      lane.shaded.set(tk, { stamp: lane.stamp, tile: tile ?? { data: new Uint8ClampedArray(0), uniform: 0 } });
      lane.shadedVersion++;
      lane.urgent.delete(tk);
      const [tx, ty] = this.tileXY(key);
      changed.push({ x: tx * WET_TILE, y: ty * WET_TILE, width: WET_TILE, height: WET_TILE });
      done++;
    }
    // Shaded tiles of freed slots are gone; drop leftovers.
    const live = new Set(keys.map((k) => this.tileKeyOf(k)));
    for (const tk of [...lane.shaded.keys()]) if (!live.has(tk) && lane.shaded.delete(tk)) lane.shadedVersion++;
    const displayKey = `${lane.base.id}:${lane.shadedVersion}`;
    if (lane.display && lane.displayKey === displayKey) return { surface: lane.display, changed, pending: stale.length - done };
    const tiles = new Map(lane.base.tiles);
    for (const [tk, { tile }] of lane.shaded) {
      if (tile.data.length === 0) tiles.delete(tk);
      else tiles.set(tk, tile);
    }
    lane.display = new TiledSurface(4, tiles, 0);
    lane.displayKey = displayKey;
    return { surface: lane.display, changed, pending: stale.length - done };
  }

  /**
   * The layer's light paint with its live light shaded in (`null` when the layer has none): the
   * light under the wet paint with each live tile's light over it. Like `display`, every stale
   * tile is reshaded (light tiles are cheap: one channel, no colour maths).
   */
  lightDisplay(id: string): TiledSurface | null {
    const lane = this.laneOf(id);
    if (!lane.lit || lane.ghost) return null;
    const keys = this.active.filter((k) => this.laneIndexOf(k) === lane.index);
    let changed = false;
    const live = new Set<number>();
    for (const key of keys) {
      const tk = this.tileKeyOf(key);
      live.add(tk);
      if (lane.lightShaded.get(tk)?.stamp === lane.stamp) continue;
      const src = lane.light.tiles.get(tk) ?? null;
      const out = this.shadeLightSlot(key, src, 'display');
      lane.lightShaded.set(tk, { stamp: lane.stamp, tile: out ? finishTile(out, 1, 0) : src });
      changed = true;
    }
    for (const tk of [...lane.lightShaded.keys()]) if (!live.has(tk) && lane.lightShaded.delete(tk)) changed = true;
    const key = `${lane.light.id}`;
    if (!changed && lane.lightDisplay && lane.lightKey === key) return lane.lightDisplay;
    const tiles = new Map(lane.light.tiles);
    for (const [tk, { tile }] of lane.lightShaded) {
      if (tile) tiles.set(tk, tile);
      else tiles.delete(tk);
    }
    lane.lightDisplay = new TiledSurface(1, tiles, 0);
    lane.lightKey = key;
    return lane.lightDisplay;
  }

  /**
   * How wet each pixel of a document tile is, 0 (dry) .. 1 (soaked): the larger of the surface
   * water (`min(1, depth * 2.5)`) and the damp paper (`min(1, paperWater * 4)`), row-major
   * `TILE * TILE`; `null` where nothing on the tile is wet. Hydrochromic ink reads it.
   */
  wetnessTile(id: string, tx: number, ty: number): Float32Array | null {
    const lane = this.laneOf(id);
    const { tilesX, tilesY, perLane } = this.layout;
    if (tx < 0 || ty < 0 || tx >= tilesX || ty >= tilesY) return null;
    const slot = this.slotOf(lane.index * perLane + ty * tilesX + tx);
    if (slot < 0) return null;
    const cur = this.slotBase(slot) + this.parity * SET_PLANES * PLANE;
    const out = new Float32Array(WET_TILE * WET_TILE);
    let any = false;
    for (let y = 0; y < WET_TILE; y++) {
      for (let x = 0; x < WET_TILE; x++) {
        const c = (y + 1) * S + x + 1;
        const w = Math.max(Math.min(1, this.f32[cur + P_RHO * PLANE + c] * 2.5), Math.min(1, this.f32[cur + P_SW * PLANE + c] * 4));
        if (w > 0.002) {
          out[y * WET_TILE + x] = w;
          any = true;
        }
      }
    }
    return any ? out : null;
  }

  /**
   * The water as an overlay tile (RGBA, blue, alpha from surface depth and damp paper) for a
   * document tile, or `null` where nothing is wet.
   */
  waterOverlay(id: string, tx: number, ty: number): Uint8ClampedArray | null {
    const lane = this.laneOf(id);
    const { tilesX, tilesY, perLane } = this.layout;
    if (tx < 0 || ty < 0 || tx >= tilesX || ty >= tilesY) return null;
    const slot = this.slotOf(lane.index * perLane + ty * tilesX + tx);
    if (slot < 0) return null;
    const cur = this.slotBase(slot) + this.parity * SET_PLANES * PLANE;
    const out = new Uint8ClampedArray(TILE * TILE * 4);
    let any = false;
    for (let y = 0; y < WET_TILE; y++) {
      for (let x = 0; x < WET_TILE; x++) {
        const c = (y + 1) * S + x + 1;
        const rho = this.f32[cur + P_RHO * PLANE + c];
        const sw = this.f32[cur + P_SW * PLANE + c];
        const a = Math.min(1, rho * 2.5) * 0.7 + Math.min(1, sw * 4) * 0.2;
        if (a <= 0.004) continue;
        const i = (y * TILE + x) * 4;
        out[i] = 40;
        out[i + 1] = 120;
        out[i + 2] = 255;
        out[i + 3] = Math.round(a * 255);
        any = true;
      }
    }
    return any ? out : null;
  }

  // --- Engine B (WebGPU mirror) ---------------------------------------------------

  /**
   * Attaches a GPU engine (or `null` to detach). From then on, whenever at least `gpuMinTiles` tiles
   * are live, the GPU mirrors the slots and `displayGpu` shades on it. The CPU stays the authority.
   */
  attachGpu(engine: WetGpuEngine | null): void {
    this.gpu = engine;
    this.gpuLive = false;
    this.gpuFailure = null;
  }

  /** The attached GPU engine, if any. */
  get gpuEngine(): WetGpuEngine | null {
    return this.gpu;
  }

  /** Whether the GPU mirror is in use now (an engine is attached and the wet area is large). */
  get gpuActive(): boolean {
    return this.gpuLive;
  }

  /** Why the GPU stopped (a lost device, out of GPU memory), or `null`. */
  get gpuError(): string | null {
    return this.gpuFailure;
  }

  private gpuDirtySlot(slot: number, y0: number, y1: number): void {
    if (!this.gpuLive || slot < 0) return;
    const d = this.gpuDirty.get(slot);
    this.gpuDirty.set(slot, d ? [Math.min(d[0], y0), Math.max(d[1], y1)] : [y0, y1]);
  }

  private gpuStop(reason: string | null): void {
    this.gpuLive = false;
    this.gpuPlan = null;
    this.gpuDirty.clear();
    if (reason) {
      this.gpuFailure = reason;
      this.gpu = null;
      if (!this.warnings.includes(reason)) this.warnings.push(reason);
    }
  }

  /** Turns the mirror on or off for the current wet area. Returns whether it is on. */
  private gpuDecide(): boolean {
    // On at gpuMinTiles, off below half of it (so it does not flip at the threshold).
    const want = Boolean(this.gpu) && this.active.length >= (this.gpuLive ? Math.ceil(this.gpuMinTiles / 2) : this.gpuMinTiles);
    if (want && !this.gpuLive) {
      const gpu = this.gpu!;
      if (gpu.lostReason) {
        this.gpuStop(`The GPU was lost (${gpu.lostReason}); wet paint runs on the CPU.`);
        return false;
      }
      if (!gpu.ensureSlots(this.slotCount)) return false;
      this.gpuLive = true;
      this.gpuParamsDirty = true;
      for (const key of this.active) this.gpuDirtySlot(this.slotOf(key), 0, SLOT_SIDE - 1);
    } else if (!want && this.gpuLive) this.gpuStop(null);
    return this.gpuLive;
  }

  /** Sends the rest of a lead batch to the GPU (before anything else touches its state). */
  private gpuFinishPlan(): void {
    const plan = this.gpuPlan;
    this.gpuPlan = null;
    if (!plan || plan.done >= plan.total || !this.gpu) return;
    this.gpu.step(plan.jobs, (plan.parity + plan.done) & 1, plan.total - plan.done).catch((e: Error) => this.gpuStop(`Wet paint stopped using the GPU (${e.message}).`));
  }

  /**
   * Lead mode: steps the GPU up to `steps` further into the batch the CPU is running (never past
   * it, so the GPU is never ahead of the CPU's next edit). Returns the steps taken.
   */
  gpuLead(steps: number): number {
    const plan = this.gpuPlan;
    if (!plan || !this.gpu || !this.gpuLive) return 0;
    const n = Math.max(0, Math.min(Math.floor(steps), plan.total - plan.done));
    if (!n) return 0;
    this.gpu.step(plan.jobs, (plan.parity + plan.done) & 1, n).catch((e: Error) => this.gpuStop(`Wet paint stopped using the GPU (${e.message}).`));
    plan.done += n;
    return n;
  }

  /** Steps the GPU is ahead of the CPU's last finished batch (lead mode), 0 otherwise. */
  get gpuAhead(): number {
    return this.gpuPlan && this.busyFlag ? this.gpuPlan.done : 0;
  }

  /** Whether the GPU can show steps the CPU has not finished (a lead batch is running). */
  get gpuLeading(): boolean {
    return Boolean(this.gpuLive && this.gpuPlan && this.busyFlag && this.gpuPlan.done < this.gpuPlan.total);
  }

  /** Uploads what the CPU changed since the last upload (the current set and deposits; whole slots on wake-up). */
  private gpuSync(): void {
    this.flushHalos();
    this.gpuFinishPlan();
    const gpu = this.gpu!;
    if (!gpu.ensureSlots(this.slotCount)) {
      this.gpuStop(null);
      return;
    }
    if (this.gpuParamsDirty) {
      for (const lane of this.lanes) if (lane) gpu.setParams(lane.index, this.f32.subarray((this.layout.params >> 2) + lane.index * PARAM_FLOATS, (this.layout.params >> 2) + (lane.index + 1) * PARAM_FLOATS));
      this.gpuParamsDirty = false;
    }
    if (!this.gpuDirty.size) return;
    for (const [slot, [y0, y1]] of this.gpuDirty) {
      const b = this.slotBase(slot);
      if (y0 === 0 && y1 === SLOT_SIDE - 1) {
        gpu.writeSlot(slot, 0, this.f32.subarray(b, b + SLOT_FLOATS));
        continue;
      }
      const from = y0 * SLOT_SIDE;
      const to = (y1 + 1) * SLOT_SIDE;
      const planes = [...Array(SET_PLANES).keys()].map((k) => this.parity * SET_PLANES + k).concat([...Array(MASS_CHANNELS).keys()].map((q) => P_D0 + q));
      for (const plane of planes) gpu.writeSlot(slot, plane * PLANE + from, this.f32.subarray(b + plane * PLANE + from, b + plane * PLANE + to));
    }
    this.gpuDirty.clear();
    // The GPU refills halos from the uploaded interiors.
    gpu.refreshHalos(this.gpuJobs(this.active), this.parity);
  }

  private gpuJobs(keys: readonly number[]): WetGpuJob[] {
    const { tilesX, tilesY, perLane } = this.layout;
    return keys.map((key) => {
      const laneBase = this.laneIndexOf(key) * perLane;
      const [tx, ty] = this.tileXY(key);
      const at = (dx: number, dy: number) => {
        const x = tx + dx;
        const y = ty + dy;
        return x < 0 || y < 0 || x >= tilesX || y >= tilesY ? -1 : this.slotOf(laneBase + y * tilesX + x);
      };
      return {
        slot: this.slotOf(key),
        lane: this.laneIndexOf(key),
        neighbours: [at(0, -1), at(0, 1), at(-1, 0), at(1, 0), at(-1, -1), at(1, -1), at(-1, 1), at(1, 1)],
        width: Math.min(WET_TILE, this.width - tx * WET_TILE),
        height: Math.min(WET_TILE, this.height - ty * WET_TILE),
      };
    });
  }

  /** Runs the coming CPU batch of `n` steps on the GPU mirror too. */
  private gpuBatch(n: number): void {
    if (!this.gpu || !this.gpuDecide()) return;
    try {
      this.gpuSync();
      if (!this.gpuLive) return;
      const jobs = this.gpuJobs(this.active);
      if (this.gpuLeadMode) this.gpuPlan = { jobs, parity: this.parity, total: n, done: 0 };
      else this.gpu.step(jobs, this.parity, n).catch((e: Error) => this.gpuStop(`Wet paint stopped using the GPU (${e.message}).`));
    } catch (e) {
      this.gpuStop(`Wet paint stopped using the GPU (${(e as Error).message}).`);
    }
  }

  /**
   * Like `display`, but shades every stale tile on the GPU at once (when the mirror is in use;
   * otherwise, or when the world changed while the GPU worked, it is `display(id, maxCpuTiles)`).
   * Call between batches.
   */
  async displayGpu(id: string, maxCpuTiles = Infinity, lead = this.busyFlag): Promise<{ surface: TiledSurface; changed: RasterRect[]; pending: number; gpu: boolean }> {
    // Leading: the CPU is mid-batch and the GPU is partway through it; show the GPU's step.
    const plan = lead && this.gpuLive ? this.gpuPlan : null;
    if (!this.gpu || (this.busyFlag && !plan) || (!plan && !this.gpuDecide())) return { ...this.display(id, maxCpuTiles), gpu: false };
    const lane = this.laneOf(id);
    const keys = this.active.filter((k) => this.laneIndexOf(k) === lane.index);
    const stale = plan ? keys : keys.filter((k) => lane.shaded.get(this.tileKeyOf(k))?.stamp !== lane.stamp);
    if (!stale.length) return { ...this.display(id, 0), gpu: true };
    let tiles: Uint8ClampedArray[];
    const stamp = lane.stamp;
    const base = lane.base;
    try {
      if (!plan) this.gpuSync();
      const parity = plan ? (plan.parity + plan.done) & 1 : this.parity;
      tiles = await this.gpu.shade(this.gpuJobs(stale), parity, stale.map((k) => base.tiles.get(this.tileKeyOf(k))?.data ?? null), [this.paperBytes[0], this.paperBytes[1], this.paperBytes[2]]);
    } catch (e) {
      this.gpuStop(`Wet paint stopped using the GPU (${(e as Error).message}).`);
      return { ...this.display(id, maxCpuTiles), gpu: false };
    }
    // The world may have moved on while the GPU worked (an edit, a step): keep the result only if nothing changed.
    if (lane.stamp !== stamp || lane.base !== base || this.lanes[lane.index] !== lane) return { ...this.display(id, maxCpuTiles), gpu: false };
    const changed: RasterRect[] = [];
    stale.forEach((key, i) => {
      const tk = this.tileKeyOf(key);
      const tile = finishTile(new Uint8ClampedArray(tiles[i]), 4, 0);
      lane.shaded.set(tk, { stamp: lane.stamp, tile: tile ?? { data: new Uint8ClampedArray(0), uniform: 0 } });
      lane.urgent.delete(tk);
      const [tx, ty] = this.tileXY(key);
      changed.push({ x: tx * WET_TILE, y: ty * WET_TILE, width: WET_TILE, height: WET_TILE });
    });
    lane.shadedVersion++;
    const d = this.display(id, 0);
    return { surface: d.surface, changed, pending: 0, gpu: true };
  }

  // --- Snapshots -----------------------------------------------------------------

  /** A copy of everything (for undo): live slots, layers, clock and tilt. */
  snapshot(): WetSnapshot {
    this.requireIdle();
    this.flushHalos();
    const slots = new Map<number, { planes: Float32Array; last: number }>();
    let bytes = 0;
    for (const key of this.active) {
      const b = this.slotBase(this.slotOf(key));
      const planes = new Float32Array(SNAP_PLANES * PLANE);
      planes.set(this.f32.subarray(b + this.parity * SET_PLANES * PLANE, b + (this.parity + 1) * SET_PLANES * PLANE), 0);
      planes.set(this.f32.subarray(b + P_D0 * PLANE, b + (P_D0 + MASS_CHANNELS) * PLANE), SET_PLANES * PLANE);
      slots.set(key, { planes, last: this.u32[(this.layout.last >> 2) + key] });
      bytes += planes.byteLength;
    }
    const lanes = this.lanes.filter((l): l is Lane => Boolean(l)).map((l) => {
      const lp = l.livePatterns.snapshot();
      bytes += lp.bytes;
      return { id: l.id, index: l.index, params: { ...l.params }, flow: l.flow, flowStrength: l.flowStrength, base: l.base, light: l.light, lit: l.lit, ghost: cloneGhost(l.ghost), livePatterns: lp, swirl: l.swirl };
    });
    return { clock: this.clock, tilt: { ...this.tilt }, lanes, slots, bytes };
  }

  /** Puts a snapshot back exactly (the simulation then continues as it would have). */
  restore(snap: WetSnapshot): void {
    this.requireIdle();
    for (const key of [...this.active]) this.free(key);
    this.lanes.fill(null);
    this.tilt = { ...snap.tilt };
    for (const l of snap.lanes) {
      const lane = newLane(l.id, l.index, { ...l.params }, l.flow, l.flowStrength, l.base, l.light, this.width, this.height, l.ghost);
      lane.lit = !lane.ghost && (lane.lit || Boolean(l.lit));
      if (l.livePatterns) lane.livePatterns.restore(l.livePatterns);
      lane.swirl = l.swirl ?? null;
      this.lanes[l.index] = lane;
      this.pack(this.lanes[l.index]!);
    }
    for (const [key, { planes, last }] of snap.slots) {
      if (!this.activate(key)) continue;
      const b = this.slotBase(this.slotOf(key));
      this.f32.set(planes.subarray(0, SET_PLANES * PLANE), b + this.parity * SET_PLANES * PLANE);
      this.f32.set(planes.subarray(SET_PLANES * PLANE), b + P_D0 * PLANE);
      this.u32[(this.layout.last >> 2) + key] = last;
    }
    this.clock = snap.clock;
    this.syncList();
    this.refreshHalos();
    for (const key of this.active) this.gpuDirtySlot(this.slotOf(key), 0, SLOT_SIDE - 1);
  }

  /** Bytes of wasm memory held. */
  memoryBytes(): number {
    return this.memory.buffer.byteLength;
  }

  /** Live tiles across all layers. */
  activeTiles(): number {
    return this.active.length;
  }

  /** Memory for tests and tools: the raw f32 view (read only, please). */
  get rawFloats(): Float32Array {
    this.flushHalos();
    return this.f32;
  }

  /** The current set's parity (tests). */
  get currentParity(): number {
    return this.parity;
  }

  /** Float index of a slot's first plane (tests). */
  slotIndex(id: string, tx: number, ty: number): number {
    const lane = this.laneOf(id);
    const slot = this.slotOf(lane.index * this.layout.perLane + ty * this.layout.tilesX + tx);
    return slot < 0 ? -1 : this.slotBase(slot);
  }
}

/** A layer's base and flow map in a moved snapshot (see `moveWetSnapshot`). */
export interface WetSnapshotLaneMove {
  base?: TiledSurface;
  light?: TiledSurface;
  flow?: WetFlowField | null;
}

/**
 * `snap`, taken from a world `from` pixels in size, moved by (`dx`, `dy`) pixels for a world `to`
 * pixels in size (a canvas grown on any side): every wet tile, with its water, pigment and
 * deposits, lands `dx` / `dy` further right / down. The shift has to be whole wet tiles
 * (`WET_TILE`); tiles that land outside `to` are dropped. `lane` gives each layer's base and flow
 * map in the new coordinates (default: as they were); swirls move with the paint. Restore it
 * into a world of `to`'s size.
 */
export function moveWetSnapshot(
  snap: WetSnapshot,
  from: { width: number; height: number },
  to: { width: number; height: number },
  dx: number,
  dy: number,
  lane: (l: WetSnapshot['lanes'][number]) => WetSnapshotLaneMove = () => ({})
): WetSnapshot {
  if (!Number.isInteger(dx / WET_TILE) || !Number.isInteger(dy / WET_TILE)) throw new WetWorldError(`Wet paint moves by whole ${WET_TILE} px tiles, not (${dx}, ${dy}).`);
  const a = makeLayout(from.width, from.height);
  const b = makeLayout(to.width, to.height);
  const tx0 = dx / WET_TILE;
  const ty0 = dy / WET_TILE;
  const slots = new Map<number, { planes: Float32Array; last: number }>();
  let bytes = 0;
  for (const [key, slot] of snap.slots) {
    const index = Math.floor(key / a.perLane);
    const t = key % a.perLane;
    const tx = (t % a.tilesX) + tx0;
    const ty = Math.floor(t / a.tilesX) + ty0;
    if (tx < 0 || ty < 0 || tx >= b.tilesX || ty >= b.tilesY) continue;
    slots.set(index * b.perLane + ty * b.tilesX + tx, slot);
    bytes += slot.planes.byteLength;
  }
  const lanes = snap.lanes.map((l) => {
    const moved = lane(l);
    const lp = l.livePatterns ? moveLivePatternSnapshot(l.livePatterns, to, tx0, ty0) : undefined;
    if (lp) bytes += lp.bytes;
    const swirl = l.swirl ? { ...l.swirl, patches: l.swirl.patches.map((p) => ({ ...p, rect: { ...p.rect, x: p.rect.x + dx, y: p.rect.y + dy } })) } : l.swirl;
    return { ...l, base: moved.base ?? l.base, light: moved.light ?? l.light, flow: moved.flow === undefined ? l.flow : moved.flow, ...(lp ? { livePatterns: lp } : {}), ...(swirl !== undefined ? { swirl } : {}) };
  });
  let patterns: Map<string, LivePatternFieldSnapshot> | undefined;
  if (snap.patterns) {
    patterns = new Map();
    for (const [id, p] of snap.patterns) {
      const mp = moveLivePatternSnapshot(p, to, tx0, ty0);
      patterns.set(id, mp);
    }
  }
  return { clock: snap.clock, tilt: { ...snap.tilt }, lanes, slots, ...(patterns ? { patterns } : {}), bytes };
}

function unionRect(a: RasterRect | null, b: RasterRect): RasterRect {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}

