/**
 * Agent tools for the paint editor (`createPaintEditorToolProvider`). Strict schemas, every
 * argument described, all four annotations. Each write is one undo step (or editor state, said so)
 * and returns what it changed; ids come from the read tools (`list_layers`, the brush library's `list_brush_presets`,
 * `list_papers`, `list_strokes`).
 */

import { withPaintPlayback } from './playback';
import type { AgentTool, AgentToolProvider } from '../tools/registry.js';
import { fromDocument, hostedSchema, hostedText, lazyController, toDocument, type PaintAgentTool, type PaintOrigin } from './hosted';
import { createPigmentTools } from '../paint/pigment-tools';
import { bezierPathToSvg } from '../canvas/pathops/bezier';
import type { MixerLoad } from '../paint/mixer';
import { PAINT_SOURCE_JSON_SCHEMA } from '../paint/gradient-paint';
import { BLEND_MODES, standardBlendMode, type BlendMode } from '../raster/blend';
import { bytesToBase64 } from '../raster/png';
import { createStickerTools } from '../stickers/tools';
import { createPaintStickerTools } from './sticker-tools';
import { MAX_CANVAS_SIDE } from './document';
import { normalizePaintBrush } from './brushes';
import { brushStickerRefs } from './stamp-tip';
import { MAX_BATCH_POINTS, MAX_BATCH_STROKES, PaintEditorError, type PaintEditorController, type PaintStrokesItem } from './controller';
import { BRUSH_PATCH_PROPERTIES, BRUSH_UNSET_PROPERTY, type BrushPatch, type UnsettableBrushFacet } from '../brushes/patch';
import type { PenPoint } from './engine';
import type { RecordedStroke } from './strokes';
import { GRAIN_PATTERNS, MAX_PAPER_REGIONS, PAPER_FAMILIES, PAPER_LIBRARY, PAPER_REGION_PATTERNS } from './paper';
import { MAX_SURFACE_NAME, SURFACE_FAMILIES, SURFACE_GROUPINGS, SURFACE_LIBRARY } from './surface';
import { MAX_ZOOM, MIN_ZOOM } from './view';
import { SYMMETRY_MODES } from './guides';
import { SURFACE_WARP_KINDS } from './surface-rules';
import { SURFACE_DEPOSIT_PATTERNS } from './surface-deposit';
import { MAX_GROUND_ADVANCE_HOURS, MAX_GROUND_CATCH_UP_HOURS } from './ground-memory';
import { WET_FLOW_KINDS, WET_TERRAIN_KINDS } from '../paint/wet/flow';
import { createPaintGuideTools } from './guide-tools';
import { createLayerEffectTools } from '../image-editor/effect-tools';
import { createPaintWetTools } from './wet-tools';
import { createPaintThickTools } from './thick-tools';
import { createFerroTools } from './ferro-tools';
import { createPortalTools } from './portal-tools';
import { createEchoTools } from './echo-tools';
import { createGravityTools } from './gravity-tools';
import { createUndeadTools } from './undead-tools';
import { createShyTools } from './shy-tools';
import { createImagePaintTools } from './image-paint-tools';
import { createInfectionTools } from './infection-tools';
import { createElasticTools } from './elastic-tools';
import { createColourshiftTools } from './colourshift-tools';
import { createTimeMachineTools } from './time-machine-tools';
import { createCultureTools } from './culture-tools';
import { createPaintReplayTools } from './replay-tools';
import { createMutationTools } from './mutation-tools';
import { createPaintEvolutionTools } from './evolution-tools';
import { samplePath } from './path-samples';
import { BAKED_STROKE_REASON } from './stroke-tails';
import type { PaintAgentCommand, PaintDirector } from './presence';
import type { PresenceActorInfo } from '../animation/presence';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const SET = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;

const EMPTY = { type: 'object', properties: {}, additionalProperties: false } as const;
const POINT = {
  type: 'object',
  properties: { x: { type: 'number', description: 'x in document pixels.' }, y: { type: 'number', description: 'y in document pixels.' } },
  required: ['x', 'y'],
  additionalProperties: false,
} as const;
const COLOR = { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Colour #rrggbb, e.g. "#2a4b8d".' } as const;
const LAYER_ID = { type: 'string', description: 'Layer id from list_layers (default the active layer).' } as const;

export interface PaintEditorToolProviderOptions {
  /** Provider id (unique per registry). Default `paint-editor`. */
  id?: string;
  /** Tool-name prefix (`<namespace>__<name>`); defaults to the provider id, `''` for bare names. */
  namespace?: string;
  /**
   * Acts out strokes, fills and replays with an agent cursor on the canvas (see `PaintDirector`):
   * strokes paint live along their points. Each call is still one undo step. Without it, they apply at once.
   */
  director?: PaintDirector;
  /** The agent's cursor (default `{ id: 'agent', name: 'Agent' }`). */
  actor?: PresenceActorInfo;
  /**
   * The agent playback surface its calls are acted out on (default `paint`, where `PaintEditor` attaches).
   * Set it when one registry holds several editors of this kind, each attached under its own surface id.
   */
  playbackSurface?: string;
  /**
   * Hosts the document as a layer on a larger canvas: where document (0, 0) sits in host
   * coordinates. Every position the tools take is then a host coordinate and every position they
   * return is one too (strokes, picks, bounds, guides, stencils, stickers, wet areas); the
   * descriptions say canvas coordinates. Directors receive document pixels.
   */
  origin?: PaintOrigin;
  /** Bare tool names to leave out (e.g. `new_canvas`, `export_psd` when the host owns the canvas). */
  exclude?: readonly string[];
  /**
   * Loads an image that `place_image`, `set_tracing_image` and `add_reference_image` are given by
   * reference instead of as a PNG: an http(s) or asset URL, or a host id such as a canvas node's.
   * Agents can name an image but cannot write out its bytes, so without this they can only use
   * PNGs they produced themselves. Return `null` when there is no such image; throw (or reject)
   * with a sentence when it cannot be loaded. `maxPixels` is the most the tools take: scale larger
   * images down to fit. A PNG (a data URL, or base64) still decodes at once, so those calls stay
   * synchronous.
   */
  resolveImage?: PaintImageResolver;
  /**
   * What `resolveImage` accepts, for the image argument's description (default "an image URL"),
   * e.g. "the id of an image node on the canvas, or an http(s) URL".
   */
  imageReferences?: string;
  /** Called after each successful write (every tool not marked read-only), e.g. so the host can save. */
  onChange?: (info: { tool: string }) => void;
}


/** The moment of live effect paint to export at. */
const TIME = { type: 'number', minimum: 0, description: 'Draw live effect paint (strokes on stroke layers painted with live effect paint) this many ms into its animation (default: as painted, its own time).' } as const;

const POINTS = {
  type: 'array',
  minItems: 1,
  maxItems: 20000,
  description: 'The path in document pixels (raw samples; the brush smooths them). One point paints one dab.',
  items: {
    type: 'object',
    properties: {
      x: { type: 'number', description: 'Document x in pixels.' },
      y: { type: 'number', description: 'Document y in pixels.' },
      pressure: { type: 'number', minimum: 0, maximum: 1, description: 'Pen pressure 0..1 (default 1).' },
      t: { type: 'number', description: 'Time in milliseconds (optional; drives velocity dynamics, e.g. an ink pen thinning on fast strokes).' },
      tiltX: { type: 'number', minimum: -90, maximum: 90, description: 'Pen tilt in degrees towards +x (Pointer Events tiltX).' },
      tiltY: { type: 'number', minimum: -90, maximum: 90, description: 'Pen tilt in degrees towards +y (Pointer Events tiltY).' },
      altitude: { type: 'number', minimum: 0, maximum: 1.5708, description: 'Pen altitude in radians: 1.5708 upright, 0 lying flat (overrides tiltX / tiltY).' },
      azimuth: { type: 'number', minimum: 0, maximum: 6.2832, description: 'Where the pen leans, radians clockwise from +x (with altitude).' },
      twist: { type: 'number', minimum: 0, maximum: 359, description: 'Barrel rotation in degrees (brushes with rotation barrel).' },
    },
    required: ['x', 'y'],
    additionalProperties: false,
  },
} as const;

function loadResult(load: MixerLoad) {
  const hex = (c: readonly number[] | null) => (c ? '#' + c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('') : null);
  return { reservoir: hex(load.reservoir), amount: Math.round(load.amount * 1000) / 1000, pickup: hex(load.pickup) };
}


/** An image a host loaded for a reference: RGBA pixels, or a PNG (data URL or bytes). */
export type PaintResolvedImage = { image: { width: number; height: number; data: ArrayLike<number> } } | { png: string | Uint8Array };

/** See `PaintEditorToolProviderOptions.resolveImage`. */
export type PaintImageResolver = (ref: string, options: { maxPixels: number }) => PaintResolvedImage | null | undefined | Promise<PaintResolvedImage | null | undefined>;

/** The most pixels an image given by reference is loaded at (4096 × 4096). */
export const PAINT_IMAGE_MAX_PIXELS = 4096 * 4096;

/**
 * Agent tools for one paint editor. Pass a getter to create the document lazily: it is first
 * called when a tool runs, never on registration.
 */
export function createPaintEditorToolProvider(controller: PaintEditorController | (() => PaintEditorController), options: PaintEditorToolProviderOptions = {}): AgentToolProvider {
  const c = typeof controller === 'function' ? lazyController(controller) : controller;
  const tools: PaintAgentTool[] = [];
  const add = (t: PaintAgentTool) => tools.push(t);
  /** Runs `command` through the director when there is one (its error becomes the tool error), else `direct`. */
  const act = async <T>(command: PaintAgentCommand | (() => PaintAgentCommand), direct: () => T): Promise<T> => {
    if (!options.director) return direct();
    const cmd = typeof command === 'function' ? command() : command;
    const [r] = await options.director.perform(options.actor ?? { id: 'agent', name: 'Agent' }, [cmd]);
    if (!r || !r.ok) throw new Error(r && !r.ok ? r.message : 'The director did not run the command.');
    return r.result as T;
  };

  // --- Canvas ------------------------------------------------------------------

  add({
    name: 'get_canvas_info',
    title: 'Get the canvas',
    description:
      'Reads the canvas: size in pixels and dpi, its origin (where (0, 0) is relative to the canvas it was extended from), bounds (the rectangle the painting covers, in the coordinates every other tool takes), the paper (preset, colour, grain depth), the active layer, the active brush id, the paint colour, the view (zoom, rotation, mirror), the hand, how many strokes are recorded, the undo / redo labels, and the blend modes. Call it first.',
    inputSchema: EMPTY,
    annotations: { title: 'Get the canvas', ...READ },
    coordinates: { out: ['bounds'] },
    handler: () => {
      const s = c.getState();
      const d = s.document;
      return {
        width: d.canvas.width,
        height: d.canvas.height,
        dpi: d.canvas.dpi,
        origin: { ...(d.origin ?? { x: 0, y: 0 }) },
        bounds: { x: 0, y: 0, width: d.canvas.width, height: d.canvas.height },
        paper: { preset: d.paper.preset, name: d.paper.name, color: d.paper.color, depth: d.paper.depth },
        activeLayerId: d.activeLayerId,
        layerCount: c.listLayers().length,
        brushId: s.brush.id,
        color: s.color,
        secondaryColor: s.secondaryColor,
        view: { zoom: s.view.zoom, rotation: s.view.rotation, mirror: s.view.mirror },
        hand: s.hand,
        strokes: d.strokes.length,
        undo: s.undoLabel,
        redo: s.redoLabel,
        blendModes: BLEND_MODES.map((m) => m.id),
        wet: s.wet.wet,
        lighting: c.getLighting(),
      };
    },
  });

  add({
    name: 'new_canvas',
    title: 'Start a new canvas',
    description:
      'Replaces the document with a blank canvas: one empty layer over the paper. Size and dpi default to the current ones, the paper to the current paper (or a preset id from list_papers). One undo step (undo brings the old painting back). Returns the new size, paper and layer id.',
    inputSchema: {
      type: 'object',
      properties: {
        width: { type: 'integer', minimum: 1, maximum: MAX_CANVAS_SIDE, description: 'Width in pixels (default the current width).' },
        height: { type: 'integer', minimum: 1, maximum: MAX_CANVAS_SIDE, description: 'Height in pixels (default the current height).' },
        dpi: { type: 'number', minimum: 1, maximum: 10000, description: 'Pixels per inch for print sizes and PSD (default the current dpi).' },
        paper: { type: 'string', description: 'Paper preset id from list_papers (default the current paper).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Start a new canvas', ...DESTRUCTIVE },
    handler: (a) => {
      const d = c.newCanvas({ width: a.width, height: a.height, dpi: a.dpi, paper: a.paper });
      return { width: d.canvas.width, height: d.canvas.height, dpi: d.canvas.dpi, paper: d.paper.preset, layerId: d.activeLayerId };
    },
  });

  add({
    name: 'set_canvas',
    title: 'Resize the canvas',
    description:
      'Changes the canvas size (pixels stay where they are, anchored at the top-left; anything outside is kept on the layers but not shown) and / or its dpi. One undo step. Returns the canvas.',
    inputSchema: {
      type: 'object',
      properties: {
        width: { type: 'integer', minimum: 1, maximum: MAX_CANVAS_SIDE, description: 'Width in pixels (default unchanged).' },
        height: { type: 'integer', minimum: 1, maximum: MAX_CANVAS_SIDE, description: 'Height in pixels (default unchanged).' },
        dpi: { type: 'number', minimum: 1, maximum: 10000, description: 'Pixels per inch (default unchanged).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Resize the canvas', ...SET },
    handler: (a) => c.setCanvas({ width: a.width, height: a.height, dpi: a.dpi }),
  });

  const EXTEND_SIDE = (side: string) => ({ type: 'integer', minimum: 0, maximum: MAX_CANVAS_SIDE - 1, description: `Pixels to add on the ${side} (default 0).` }) as const;
  add({
    name: 'extend_canvas',
    title: 'Extend the canvas',
    description:
      'Grows the canvas by adding pixels on any side, keeping everything painted. Adding on the left or top moves the whole picture (layers, paper grain, guides, stencils, recorded strokes) right or down by that much in document pixels, so coordinates you read before change by (+left, +top). Wet paint stays wet and moves with it when left and top are multiples of 256; otherwise it dries first. One undo step. Returns the canvas, rect (the new canvas in the previous coordinates: x -left, y -top) and origin.',
    inputSchema: {
      type: 'object',
      properties: { left: EXTEND_SIDE('left'), top: EXTEND_SIDE('top'), right: EXTEND_SIDE('right'), bottom: EXTEND_SIDE('bottom') },
      additionalProperties: false,
    },
    annotations: { title: 'Extend the canvas', ...WRITE },
    handler: (a) => c.extendCanvas({ left: a.left, top: a.top, right: a.right, bottom: a.bottom }),
  });

  // --- Paper -------------------------------------------------------------------

  add({
    name: 'list_papers',
    title: 'List papers',
    description:
      'Lists the built-in paper library (generated grain, no textures): id, name, family, grain pattern, colour, grain depth and the wet-media properties (absorption, permeability, roughness). Use an id with set_paper or new_canvas.',
    inputSchema: EMPTY,
    annotations: { title: 'List papers', ...READ },
    handler: () => ({
      papers: PAPER_LIBRARY.map((p) => ({ id: p.preset, name: p.name, family: p.family, pattern: p.pattern, color: p.color, depth: p.depth, absorption: p.absorption, permeability: p.permeability, roughness: p.roughness })),
      families: [...PAPER_FAMILIES],
      patterns: [...GRAIN_PATTERNS],
    }),
  });

  add({
    name: 'get_paper',
    title: 'Get the paper',
    description: 'Reads every setting of the current paper (preset, pattern, seed, colour, scale, tiling, depth, shading, dry and wet tuning, absorption, permeability, roughness, and metallic, backlight, backlightColor and regions when set).',
    inputSchema: EMPTY,
    annotations: { title: 'Get the paper', ...READ },
    handler: () => JSON.parse(JSON.stringify(c.document.paper)),
  });

  const tuning = {
    type: 'object',
    properties: {
      contrast: { type: 'number', minimum: 0, maximum: 3, description: 'Height contrast around the middle (default 1).' },
      invert: { type: 'boolean', description: 'Swap peaks and valleys.' },
    },
    additionalProperties: false,
  } as const;

  const region = {
    type: 'object',
    properties: {
      pattern: { type: 'string', enum: [...PAPER_REGION_PATTERNS], description: 'patches (soft blobs: wax rubbed on, sized patches; the default), bands (brushed strokes across the sheet: gesso, glue lines) or speckle (scattered dots: crayon flecks).' },
      seed: { type: 'integer', minimum: 0, description: 'Pattern seed (default 1): another seed gives other patches of the same kind.' },
      scale: { type: 'number', minimum: 8, maximum: 4096, description: 'Feature size in document pixels: a patch or band width, a speck spacing (default 192).' },
      coverage: { type: 'number', minimum: 0, maximum: 1, description: 'About how much of the sheet the region covers, 0..1 (default 0.4).' },
      softness: { type: 'number', minimum: 0, maximum: 1, description: 'Edge softness, 0 crisp .. 1 feathered (default 0.25).' },
      angle: { type: 'number', description: 'bands only: the direction the strokes run, degrees clockwise from horizontal (default 0).' },
      absorption: { type: 'number', minimum: 0, maximum: 1, description: 'Wet media: absorption inside the region (0: water sits on it, as on wax or sized paper). Missing: unchanged.' },
      permeability: { type: 'number', minimum: 0, maximum: 1, description: 'Wet media: permeability inside the region (low: water spreads slowly and raggedly). Missing: unchanged.' },
      roughness: { type: 'number', minimum: 0, maximum: 1, description: 'Wet media: roughness inside the region (high: edges pin and pigment granulates; needs a paper with grain). Missing: unchanged.' },
      depth: { type: 'number', minimum: 0, maximum: 1, description: 'Dry media: grain depth inside the region (0: pencil and pastel fill it evenly). Missing: unchanged.' },
      color: { ...COLOR, description: 'The paper colour inside the region #rrggbb. Missing: unchanged.' },
    },
    additionalProperties: false,
  } as const;

  /** The paper settings set_paper and set_surface take (everything but the preset). */
  const paperProperties = {
    color: { ...COLOR, description: 'Paper colour #rrggbb.' },
    depth: { type: 'number', minimum: 0, maximum: 1, description: 'Grain depth 0..1 (0: brushes ignore the grain).' },
    scale: { type: 'number', minimum: 0.25, maximum: 8, description: 'Grain scale: 1 natural, 2 twice as coarse.' },
    seed: { type: 'integer', minimum: 0, description: 'Grain seed: another sheet of the same paper.' },
    pattern: { type: 'string', enum: [...GRAIN_PATTERNS], description: 'Grain pattern.' },
    tiling: { type: 'string', enum: ['repeat', 'mirror'], description: 'How the grain tile repeats (mirror hides seams).' },
    shading: { type: 'number', minimum: 0, maximum: 1, description: 'How much the grain shades the paper colour.' },
    dry: { ...tuning, description: 'Height map tuning for dry media.' },
    wet: { ...tuning, description: 'Height map tuning for wet media (the grain water and pigment follow).' },
    absorption: { type: 'number', minimum: 0, maximum: 1, description: 'Wet media: how fast the paper soaks up water (high: washes stop spreading sooner).' },
    permeability: { type: 'number', minimum: 0, maximum: 1, description: 'Wet media: how freely water flows over the fibres (low: more ragged, slower spreading).' },
    roughness: { type: 'number', minimum: 0, maximum: 1, description: 'Wet media: how much the grain pins wet edges and catches granulating pigment.' },
    metallic: { type: 'number', minimum: 0, maximum: 1, description: 'Metallic paper (gold or silver leaf, pearlescent card): the grain catches the light (see set_lighting). 0 by default.' },
    backlight: { type: 'number', minimum: 0, maximum: 1, description: 'Backlit paper (a lightbox, stained glass): light from behind the paper, 0 (none, the default) .. 1. Transparent glazes (watercolour, airbrush, thin marker) glow in their own colour; opaque paint (gouache, oil, solid ink) and thick paint block it; the light through paint spills softly around it. Nothing is repainted.' },
    backlightColor: { ...COLOR, description: 'The backlight’s colour #rrggbb (default #fff1d6, warm white).' },
    name: { type: 'string', minLength: 1, description: 'Display name.' },
    regions: {
      type: 'array',
      maxItems: MAX_PAPER_REGIONS,
      items: region,
      description: `Parts of the sheet with other properties (wax resist, gesso bands, sized patches), up to ${MAX_PAPER_REGIONS}, applied in order (a later region covers an earlier one). Each sets at least one of absorption, permeability, roughness, depth or color. Replaces the paper's regions; [] removes them. Missing: kept, unless preset changes (a preset has none). Check a spot with sample_paper.`,
    },
  } as const;

  add({
    name: 'set_paper',
    title: 'Set the paper',
    description:
      'Changes the paper under the whole painting: a preset from list_papers and / or its settings. Grain depth decides how much grain-responsive brushes (pencil, pastel, charcoal) skip the valleys; changing it re-renders the paper but not strokes already painted. backlight lights the paper from behind (the stained-glass preset has it on). One undo step. Returns the paper.',
    inputSchema: {
      type: 'object',
      properties: {
        preset: { type: 'string', description: 'Paper id from list_papers (its settings, then the other fields here on top).' },
        ...paperProperties,
      },
      additionalProperties: false,
    },
    annotations: { title: 'Set the paper', ...SET },
    handler: (a) => c.setPaper(a),
  });

  add({
    name: 'sample_paper',
    title: 'Sample the paper',
    description:
      'Reads the paper at one document point: absorption, permeability, roughness, grain depth and colour there (the paper\'s own, changed by any paper regions covering it), and how much of each region (by index in get_paper\'s regions) covers it, 0..1. Use it to find where set_paper\'s regions landed before painting over them.',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'Document x in pixels (0 ≤ x < canvas width).' },
        y: { type: 'number', description: 'Document y in pixels (0 ≤ y < canvas height).' },
      },
      required: ['x', 'y'],
      additionalProperties: false,
    },
    annotations: { title: 'Sample the paper', ...READ },
    coordinates: { in: [''], out: [''] },
    handler: (a) => c.samplePaper(a.x, a.y),
  });

  // --- Surface -----------------------------------------------------------------

  add({
    name: 'list_surfaces',
    title: 'List surfaces',
    description:
      'Lists the surface catalog: what a painting can be on, ordinary to strange. Each surface has an id, name, family (grounded: a paper on its own; field, rule and time families are for grounds that act on the paint), tier (1 ordinary .. 4 strange), the paper preset that is its ground, and a description. Also returns the families and the groupings hosts show them in. Use an id with set_surface.',
    inputSchema: EMPTY,
    annotations: { title: 'List surfaces', ...READ },
    handler: () => ({
      surfaces: SURFACE_LIBRARY.map((s) => ({ ...s })),
      families: [...SURFACE_FAMILIES],
      groupings: SURFACE_GROUPINGS.map((g) => ({ ...g, families: [...g.families] })),
    }),
  });

  add({
    name: 'get_surface',
    title: 'Get the surface',
    description:
      'Reads what the painting is on: the surface (id, name, family, tier, and any rule settings it carries) and its paper (every setting, as get_paper returns). A painting on a paper with no surface chosen reads as that paper\'s grounded surface.',
    inputSchema: EMPTY,
    annotations: { title: 'Get the surface', ...READ },
    handler: () => c.getSurface(),
  });

  add({
    name: 'set_surface',
    title: 'Set the surface',
    description:
      'Puts the painting on a surface from list_surfaces as one undo step: its paper and what the surface sets besides (UV light, ageing preview, symmetry, magnets, heat sources, a tilt bias, a current, a terrain, magnetism, a clock and water caps for wet paint, a memory that brings paint taken off back as ground time passes, a warp and mirrors for every stroke, a deposit rule that thins or beads dry paint), each overridable here. A surface owns what it sets: switching surfaces puts anything the old one set and the new one does not back to its default (UV light off, no ageing, symmetry off, no magnets, no heat sources (their warmth cools as time passes), no tilt bias, no current, flat ground, no magnetism, ordinary time, every layer with its own water, no memory (what it remembered is forgotten), no warp, no mirrors, paint taken as laid); settings no surface set are left alone. Everything is checked before anything changes. Strokes already painted keep their pixels; the grain stays where it was. Returns the surface (with the settings it applied under settings) and its paper.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Surface id from list_surfaces.' },
        name: { type: 'string', minLength: 1, maxLength: MAX_SURFACE_NAME, description: `Display name in this painting, 1..${MAX_SURFACE_NAME} characters (default the surface's own name).` },
        paper: { type: 'object', properties: paperProperties, additionalProperties: false, description: "Paper settings on top of the surface's paper (as set_paper takes them, without preset). Missing: the surface's own." },
        uvLight: {
          type: 'object',
          properties: {
            on: { type: 'boolean', description: 'UV blacklight on or off.' },
            strength: { type: 'number', minimum: 0, maximum: 2, description: 'Fluorescent glow and halo strength, 0..2 (default 1).' },
            ambient: { type: 'number', minimum: 0, maximum: 1, description: 'Daylight left visible under UV, 0..1 (default 0.15).' },
          },
          additionalProperties: false,
          description: "UV light on top of the surface's own (as set_uv_light). Missing: the surface's own, or unchanged.",
        },
        roomLight: {
          type: 'object',
          properties: { level: { type: 'number', minimum: 0, maximum: 1, description: 'Ordinary light in the room, 0 (dark) .. 1 (lit, default).' } },
          additionalProperties: false,
          description: "Room light on top of the surface's own (as set_room_light). Missing: the surface's own, or unchanged.",
        },
        age: {
          type: 'object',
          properties: {
            years: { type: 'number', minimum: 0, maximum: 500, description: 'Simulated age in years, 0..500.' },
            varnish: { type: 'number', minimum: 0, maximum: 1, description: 'Yellowed varnish, 0..1 (default 0.5).' },
            cracks: { type: 'number', minimum: 0, maximum: 1, description: 'Craquelure, 0..1 (default 0.5).' },
            fading: { type: 'number', minimum: 0, maximum: 1, description: 'Pigment fading by hue, 0..1 (default 0.5).' },
            dust: { type: 'number', minimum: 0, maximum: 1, description: 'Surface dust, 0..1 (default 0.3).' },
            seed: { type: 'integer', minimum: 0, description: 'Craquelure and dust seed, >= 0 (default 1).' },
          },
          additionalProperties: false,
          description: "Ageing preview on top of the surface's own (as set_age). Missing: the surface's own, or unchanged.",
        },
        symmetry: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: [...SYMMETRY_MODES], description: 'off, vertical, horizontal, dual, diagonal or kaleidoscope.' },
            center: { ...POINT, description: 'Centre of the axes in document pixels (default the canvas centre).' },
            rotation: { type: 'number', minimum: -360, maximum: 360, description: 'Turn the axes, degrees clockwise (default 0).' },
            segments: { type: 'integer', minimum: 2, maximum: 32, description: 'Kaleidoscope segments (default 6).' },
            mirror: { type: 'boolean', description: 'Kaleidoscope: also reflect alternate segments (default true).' },
          },
          additionalProperties: false,
          description: "Symmetry on top of the surface's own (as set_symmetry). Missing: the surface's own, or unchanged.",
        },
        magnets: {
          type: 'array',
          maxItems: 16,
          items: {
            type: 'object',
            properties: {
              x: { type: 'number', description: 'Document x in pixels.' },
              y: { type: 'number', description: 'Document y in pixels.' },
              strength: { type: 'number', minimum: -1, maximum: 1, description: 'Pull (positive) or push (negative), -1..1 (default 0.75).' },
              radius: { type: 'number', minimum: 8, maximum: 2000, description: 'Reach in pixels, 8..2000 (default 72).' },
            },
            required: ['x', 'y'],
            additionalProperties: false,
          },
          description: "Magnets on the canvas, replacing any there (ids mag1, mag2…), up to 16. Missing: the surface's own, or unchanged. [] removes them.",
        },
        heat: {
          type: 'array',
          maxItems: 16,
          items: {
            type: 'object',
            properties: {
              x: { type: 'number', description: 'Centre x in document pixels.' },
              y: { type: 'number', description: 'Centre y in document pixels.' },
              radius: { type: 'number', minimum: 1, maximum: 512, description: 'Radius in pixels, 1..512 (default 64); warmth falls off smoothly to nothing at the edge.' },
              temperature: { type: 'number', minimum: 0, maximum: 1, description: 'Temperature at the centre, 0..1 (default 0.8); 0.5 and above dries wet paint.' },
            },
            required: ['x', 'y'],
            additionalProperties: false,
          },
          description: "Heat sources the surface holds warm, up to 16: the canvas warms around them now, and advance_heat never cools it below them. Missing: the surface's own. [] holds none (heat already there cools as time passes).",
        },
        tilt: {
          type: 'object',
          properties: {
            angle: { type: 'number', minimum: 0, maximum: 90, description: 'Slant in degrees, 0 (flat) .. 90 (upright).' },
            direction: { type: 'number', description: 'Which way is downhill, degrees clockwise from the canvas bottom (0 runs towards the bottom edge, 90 towards the left).' },
          },
          additionalProperties: false,
          description: "A tilt bias for wet paint, added to the canvas tilt (set_canvas_tilt, which a tablet may drive from its accelerometer), so a slanted ground keeps working however the device is held. Missing: the surface's own, or none.",
        },
        flow: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: [...WET_FLOW_KINDS], description: 'none, linear, swirl, radial or turbulent; none sets no current.' },
            strength: { type: 'number', minimum: 0, maximum: 1, description: 'How hard it pushes, 0..1 (1 is about a 25° tilt; default 0.5).' },
            angle: { type: 'number', description: 'linear: direction in degrees clockwise from canvas down (default 0).' },
            clockwise: { type: 'boolean', description: 'swirl: turn clockwise (default true).' },
            scale: { type: 'number', minimum: 8, maximum: 1024, description: 'turbulent: eddy size in pixels (default 120).' },
            seed: { type: 'integer', minimum: 0, description: 'turbulent: pattern seed (default 1).' },
          },
          required: ['kind'],
          additionalProperties: false,
          description: "A current for wet paint: the flow map every wet layer without its own runs with, new layers included (set_flow_map on a layer still wins there). Swirl and radial currents turn about the canvas centre. Missing: the surface's own, or none.",
        },
        terrain: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: [...WET_TERRAIN_KINDS], description: 'basin (lowest at the canvas centre), dome (highest there), ridges (parallel, scale px apart across angle) or hills (seeded, about scale px across).' },
            depth: { type: 'number', minimum: 0, maximum: 1, description: 'How steep, 0..1 (1 pushes about as hard as a 25° tilt where steepest; default 0.5).' },
            scale: { type: 'number', minimum: 16, maximum: 2048, description: 'ridges: spacing; hills: size; in pixels (default 160).' },
            angle: { type: 'number', description: 'ridges: the direction they run across, degrees clockwise from canvas down (default 0).' },
            seed: { type: 'integer', minimum: 0, description: 'hills: pattern seed (default 1).' },
          },
          required: ['kind'],
          additionalProperties: false,
          description: "A terrain for wet paint: the ground's large-scale height, whose downhill is added to every wet layer's flow, so washes run off rises and pool in hollows, and whose height is added to the paper height the water reads, so rises hold the water off and drink less while hollows soak up the pigment. Missing: the surface's own, or none.",
        },
        magnetism: {
          type: 'object',
          properties: {
            strength: { type: 'number', minimum: -1, maximum: 1, description: "How strongly the painting's magnets pull ordinary wet pigment, -1..1: above 0 towards them, below 0 away, 0 not at all (default 0.5). Either pole attracts; reach is twice each magnet's radius." },
          },
          required: ['strength'],
          additionalProperties: false,
          description: "Magnetism for wet paint: the painting's magnets (magnets here, or add_magnet) move every wet layer's paint, not only ferrofluid. Missing: the surface's own, or none.",
        },
        clock: {
          type: 'object',
          properties: {
            rate: { type: 'number', minimum: 0.25, maximum: 4, description: 'How fast wet time runs on this ground: 0.25 a quarter of the usual pace .. 4 four times (default 1). Scales the steps a second of time runs (live, and advance_wet_paint with seconds); advance_wet_paint with steps runs exactly those steps.' },
            drink: { type: 'number', minimum: 0, maximum: 1, description: "How thirstily the ground drinks wet paint's water, 0..1, added to every wet layer's evaporation (capped at 1; default 0). get_wet_paint still shows each layer's own evaporation." },
          },
          additionalProperties: false,
          description: 'A clock: how the ground acts on wet paint as time passes. Missing: the surface\'s own, or none.',
        },
        water: {
          type: 'object',
          properties: {
            viscosity: { type: 'number', minimum: 0, maximum: 1, description: 'The thickest water any wet layer runs with on this ground, 0 runny .. 1 (default 1, no cap). A layer thinner than this keeps its own.' },
            evaporation: { type: 'number', minimum: 0, maximum: 1, description: 'The quickest any wet layer dries on this ground, 0 never .. 1 (default 1, no cap); the clock\'s drink is added after. A layer slower than this keeps its own.' },
          },
          additionalProperties: false,
          description: "Water: caps on every wet layer's viscosity and evaporation, new layers included, so a current, terrain or tilt has thin, slow-drying water to move on a full-size sheet (slanted-easel, whirlpool-basin and rolling-hills set viscosity 0.08, evaporation 0.15). get_wet_paint still shows each layer's own settings and surfaceWater. Missing: the surface's own, or none.",
        },
        memory: {
          type: 'object',
          properties: {
            halfLife: { type: 'number', minimum: 0.05, maximum: 1000, description: 'Ground hours for half of what is remembered to come back, 0.05..1000 (default 1). Ground hours are real hours times the clock rate.' },
            show: { type: 'number', minimum: 0.05, maximum: 1, description: 'How much of the paint taken off is remembered, 0.05..1 (default 1): 1 heals an erasure completely, less leaves a palimpsest, the old paint showing through faintly.' },
            whileClosed: { type: 'boolean', description: 'Whether ground time also passes while the painting is closed: saving records the time and opening catches up (default false).' },
          },
          additionalProperties: false,
          description: "Memory: the ground remembers paint taken off a pixel layer (erased, cleared, scraped) and brings it back under the paint there as ground time passes (advance_ground_time). Missing: the surface's own, or none; a surface without memory forgets what it held.",
        },
        life: {
          type: 'object',
          properties: {
            spores: { type: 'number', minimum: 0.1, maximum: 32, description: 'Mycelium spores the ground sows per ground hour, 0.1..32 (default 2); fractions carry over to later hours. Each spore lands on paint when it can find some.' },
            growth: { type: 'number', minimum: 1, maximum: 480, description: 'How fast its colonies grow: culture ticks per ground hour, 1..480 (default 120; grow_cultures steps are the same ticks).' },
            size: { type: 'number', minimum: 4, maximum: 128, description: 'Spore cluster size in px, 4..128 (default 16): sets how far threads reach and how thick they are, as a brush tip size does.' },
            color: { type: 'string', description: 'Colour of the threads where they have not eaten paint, #rrggbb (default #5d6b3c).' },
            reach: { type: 'number', minimum: 1, maximum: 100, description: 'How far a colony spreads on bare ground, in cluster sizes, 1..100 (default 8).' },
            appetite: { type: 'number', minimum: 0, maximum: 1, description: 'How strongly threads steer towards paint, 0..1 (default 0.8).' },
            digest: { type: 'number', minimum: 0, maximum: 1, description: 'How much paint the threads eat and fade as they cross it, 0..1 (default 0.2).' },
            glow: { type: 'number', minimum: 0, maximum: 1, description: "Bioluminescence written into the layer's light channel, 0..1 (default 0)." },
            whileClosed: { type: 'boolean', description: 'Whether the ground keeps sowing and growing while the painting is closed: saving records the time and opening catches up (default false).' },
          },
          additionalProperties: false,
          description: "Life: the ground sows mycelium spores into the lowest visible, unlocked hand-painted pixel layer as ground time passes (advance_ground_time) and grows them through the paint like biopaint cultures. Missing: the surface's own, or none; a surface without life stops sowing (colonies it sowed live on as cultures).",
        },
        warp: {
          type: 'object',
          properties: {
            kind: { type: 'string', enum: [...SURFACE_WARP_KINDS], description: 'twist (turns strokes round the canvas centre), pinch (draws them in), bulge (pushes them out) or wave (ripples them up and down along x).' },
            strength: { type: 'number', minimum: 0, maximum: 1, description: 'How much, 0..1 (twist: up to half a turn at the centre; pinch / bulge: up to half the distance; wave: a quarter of scale). Default 0.5.' },
            radius: { type: 'number', minimum: 8, maximum: 8192, description: 'twist / pinch / bulge: how far from the canvas centre it reaches, in pixels (default: to the farther edge).' },
            scale: { type: 'number', minimum: 8, maximum: 2048, description: 'wave: wavelength in pixels (default 96).' },
          },
          required: ['kind'],
          additionalProperties: false,
          description: "A warp: every stroke painted from now on (paint_stroke, live strokes) is bent as it is laid; its recorded points are the bent ones, so replay paints the same. Missing: the surface's own, or none.",
        },
        mirrors: {
          type: 'object',
          properties: {
            mode: { type: 'string', enum: [...SYMMETRY_MODES], description: 'off, vertical, horizontal, dual, diagonal or kaleidoscope.' },
            rotation: { type: 'number', minimum: -360, maximum: 360, description: 'Turn the axes, degrees clockwise (default 0).' },
            segments: { type: 'integer', minimum: 2, maximum: 32, description: 'Kaleidoscope segments (default 6).' },
            mirror: { type: 'boolean', description: 'Kaleidoscope: also reflect alternate segments (default true).' },
          },
          required: ['mode'],
          additionalProperties: false,
          description: "Mirrors: copies of every new stroke about the canvas centre, on top of the symmetry guide's (each guide copy is mirrored too, up to 63 copies), whether the guides are shown or not. Missing: the surface's own, or none.",
        },
        deposit: {
          type: 'object',
          properties: {
            pattern: { type: 'string', enum: [...SURFACE_DEPOSIT_PATTERNS], description: 'The multiplier map: even (none, for repel alone), noise (patches), bands (stripes across angle) or rings (round the canvas centre). Default noise.' },
            low: { type: 'number', minimum: 0, maximum: 1, description: 'The share of the paint the thinnest parts of the map take, 0..1 (default 0.4; 1: the map does nothing).' },
            scale: { type: 'number', minimum: 4, maximum: 2048, description: 'The map\'s feature size in pixels: patch size, stripe or ring spacing (default 64).' },
            angle: { type: 'number', minimum: -180, maximum: 180, description: 'bands: the stripes\' direction in degrees (default 0: vertical stripes).' },
            repel: { type: 'number', minimum: 0, maximum: 1, description: 'Paint thinner than this share of full strength beads up into droplets and lifts between them, 0..1 (default 0: no repel). Soft edges, glazes and light pressure bead first.' },
            bead: { type: 'number', minimum: 1, maximum: 64, description: 'The size of the beads in pixels (default 4).' },
            seed: { type: 'integer', description: 'Seed of the noise map and the beads (default 1).' },
          },
          additionalProperties: false,
          description: "Deposit: how the ground takes dry mark strokes (dab, mixer, particle and bristle brushes; not wet paint, tools, impasto, stickers or stroke layers) painted from now on, applied when each stroke is committed and recorded with it, so replay lays the same paint. Missing: the surface's own, or none.",
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { title: 'Set the surface', ...SET },
    coordinates: { in: ['symmetry.center', 'magnets[]', 'heat[]'], out: ['surface.settings.symmetry.center', 'surface.settings.magnets[]', 'surface.settings.heat[]'] },
    handler: (a) => c.setSurface({ id: a.id, name: a.name, paper: a.paper, uvLight: a.uvLight, roomLight: a.roomLight, age: a.age, symmetry: a.symmetry, magnets: a.magnets, heat: a.heat, tilt: a.tilt, flow: a.flow, terrain: a.terrain, magnetism: a.magnetism, clock: a.clock, water: a.water, memory: a.memory, life: a.life, warp: a.warp, mirrors: a.mirrors, deposit: a.deposit }),
  });

  add({
    name: 'get_ground_memory',
    title: 'Get the ground memory',
    description:
      'Reads what a remembering ground (a surface with memory, such as healing-gesso or palimpsest-vellum) holds: remembers (false for a surface without memory), its memory settings (halfLife, show, whileClosed), rate (how fast ground time runs, the clock rate), each pixel layer holding remembered paint (layerId, pixels, bounds in document pixels), and pendingHours: real hours a whileClosed ground has to catch up since the painting was saved (catch_up_ground_time runs them). Changes nothing.',
    inputSchema: EMPTY,
    annotations: { title: 'Get the ground memory', ...READ },
    coordinates: { out: ['layers[].bounds'] },
    handler: () => c.getGroundMemory(),
  });

  add({
    name: 'get_ground_life',
    title: 'Get the ground life',
    description:
      'Reads what a living ground (a surface with life, such as mould-linen) is doing: lives (false for a surface without life), its life settings (spores, growth, size, color, reach, appetite, digest, glow, whileClosed), rate (how fast ground time runs, the clock rate), layerId (the layer it sows into: the lowest visible, unlocked hand-painted pixel layer, or null), sown (spores sown so far), tipsAlive and status of the culture on that layer, and pendingHours: real hours a whileClosed ground has to catch up (catch_up_ground_time runs them). Changes nothing.',
    inputSchema: EMPTY,
    annotations: { title: 'Get the ground life', ...READ },
    handler: () => c.getGroundLife(),
  });

  add({
    name: 'advance_ground_time',
    title: 'Let ground time pass',
    description: `Lets hours of time pass on a remembering or living ground, as one undo step. Times the clock rate (groundHours): a ground with memory brings back 1 - 2^(-groundHours / halfLife) of what each pixel layer remembers, laid under the paint there now (an opaque pixel shows none of it); a ground with life sows groundHours × spores mycelium spores into the lowest visible, unlocked hand-painted pixel layer (each on paint when it finds some) and grows that layer's culture groundHours × growth ticks (up to 2000). Locked, stroke, effect and wet layers wait. Throws when the surface has neither memory nor life. Returns hours, groundHours, share (the part that came back, 0..1), restored (pixels changed), per layer restored and remembered (pixels still holding memory), and life (layerId, sown, ticks, segmentsAdded, tipsAlive, status; null without life). Call get_ground_memory or get_ground_life first.`,
    inputSchema: {
      type: 'object',
      properties: {
        hours: { type: 'number', exclusiveMinimum: 0, maximum: MAX_GROUND_ADVANCE_HOURS, description: `Real hours to pass, more than 0 and up to ${MAX_GROUND_ADVANCE_HOURS}.` },
      },
      required: ['hours'],
      additionalProperties: false,
    },
    annotations: { title: 'Let ground time pass', ...WRITE },
    handler: (a) => c.advanceGroundTime(a.hours as number),
  });

  add({
    name: 'catch_up_ground_time',
    title: 'Catch up ground time',
    description: `Runs the ground time a whileClosed ground missed while the painting was closed (pendingHours from get_ground_memory or get_ground_life, up to ${MAX_GROUND_CATCH_UP_HOURS} hours) as one undo step, as an editor does when it opens the painting: only memory and life with whileClosed act. Returns what advance_ground_time returns, or null when there is nothing to catch up.`,
    inputSchema: EMPTY,
    annotations: { title: 'Catch up ground time', ...WRITE },
    handler: () => c.catchUpGroundTime(),
  });

  add({
    name: 'forget_ground_memory',
    title: 'Forget the ground memory',
    description: 'Forgets what the ground remembers of one pixel layer, or of every layer, as one undo step: what was taken off stays off as ground time passes. Returns forgotten (pixels) and the layer ids that held memory.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Pixel layer id from list_layers. Missing: every layer.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Forget the ground memory', ...DESTRUCTIVE },
    handler: (a) => c.forgetGroundMemory(a.layerId as string | undefined),
  });

  // --- Layers ------------------------------------------------------------------

  add({
    name: 'list_layers',
    title: 'List layers',
    description:
      'Lists the layers top first: id, name, type (pixel or group), visibility, opacity, blend, clipping, locks, whether it is active, the painted bounds in document pixels (null when empty), parent and depth.',
    inputSchema: EMPTY,
    annotations: { title: 'List layers', ...READ },
    coordinates: { out: ['layers[].bounds'] },
    handler: () => ({ layers: c.listLayers(), activeLayerId: c.document.activeLayerId }),
  });

  add({
    name: 'add_layer',
    title: 'Add a layer',
    description: 'Adds an empty pixel layer, a group, or a stroke layer (type strokes: its strokes stay editable with update_stroke and edit_stroke_points) above the active layer, or above aboveId, or at the top of parentId; it becomes the active layer. One undo step. Returns the layer (liveStrokes: its stroke count, for a stroke layer).',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', minLength: 1, description: 'Layer name (default "Layer n").' },
        type: { type: 'string', enum: ['pixel', 'group', 'strokes'], description: 'pixel (default), group, or strokes: a live stroke layer whose pixels are drawn from its strokes, so each stays editable. It takes dab, particle, bristle and Mixer Brush strokes that pick up no paint.' },
        aboveId: { type: 'string', description: 'Put it directly above this layer (default the active layer).' },
        parentId: { type: 'string', description: 'Put it at the top of this group instead.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Add a layer', ...WRITE },
    coordinates: { out: ['bounds'] },
    handler: (a) => c.addLayer({ name: a.name, type: a.type, aboveId: a.aboveId, parentId: a.parentId }),
  });

  add({
    name: 'update_layer',
    title: 'Change a layer',
    description: 'Changes a layer: name, visibility, opacity, blend mode, clipping to the layer below, locks. One undo step. Returns the layer.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Layer id from list_layers.' },
        name: { type: 'string', minLength: 1, description: 'New name.' },
        visible: { type: 'boolean', description: 'Show or hide.' },
        opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Layer opacity 0..1.' },
        blend: {
          type: 'string',
          enum: [...BLEND_MODES.map((m) => m.id), 'pass-through'],
          description: 'Blend mode (pass-through for groups only). Painterly modes: watercolor (the layer glazes like a transparent wash), tint (recolours keeping lightness), highlight (adds soft coloured light), shadow (shades with ambient fill); see list_blend_modes.',
        },
        clipped: { type: 'boolean', description: 'Clip to the layer below (paint only shows where it has paint).' },
        locks: {
          type: 'object',
          description: 'Locks to change (others keep their values).',
          properties: {
            pixels: { type: 'boolean', description: 'Refuse painting.' },
            transparency: { type: 'boolean', description: 'Paint only where the layer already has paint.' },
            position: { type: 'boolean', description: 'Refuse moving.' },
            all: { type: 'boolean', description: 'All of the above, plus property changes and removal.' },
          },
          additionalProperties: false,
        },
      },
      required: ['layerId'],
      additionalProperties: false,
    },
    annotations: { title: 'Change a layer', ...SET },
    coordinates: { out: ['bounds'] },
    handler: ({ layerId, ...u }) => c.updateLayer(layerId, u as { blend?: BlendMode }),
  });

  add({
    name: 'list_blend_modes',
    title: 'List blend modes',
    description:
      'Lists every layer and brush blend mode: id, label, group (standard Photoshop modes, pigment, or painterly), what the pigment and painterly modes do, and the standard mode PSD export writes in their place. Changes nothing. Read it before choosing a painterly mode for update_layer or a brush tip.',
    inputSchema: EMPTY,
    annotations: { title: 'List blend modes', ...READ },
    handler: () => ({
      modes: BLEND_MODES.map((m) => ({
        id: m.id,
        label: m.label,
        group: m.painterly ? 'painterly' : m.id === 'pigment' ? 'pigment' : 'standard',
        ...(m.description ? { description: m.description } : {}),
        psd: standardBlendMode(m.id),
      })),
    }),
  });

  add({
    name: 'set_active_layer',
    title: 'Choose the active layer',
    description: 'Makes a layer active: strokes, fills and clears without a layerId go to it. Editor state, not an undo step. Returns the layer.',
    inputSchema: { type: 'object', properties: { layerId: { type: 'string', description: 'Layer id from list_layers.' } }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Choose the active layer', ...SET },
    coordinates: { out: ['bounds'] },
    handler: ({ layerId }) => {
      c.setActiveLayer(layerId);
      return c.describeLayer(c.getLayer(layerId)!);
    },
  });

  add({
    name: 'remove_layer',
    title: 'Remove a layer',
    description: 'Removes a layer (a group with its children). One undo step. Returns the removed id and the new active layer.',
    inputSchema: { type: 'object', properties: { layerId: { type: 'string', description: 'Layer id from list_layers.' } }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Remove a layer', ...DESTRUCTIVE },
    handler: ({ layerId }) => c.removeLayer(layerId),
  });

  add({
    name: 'duplicate_layer',
    title: 'Duplicate a layer',
    description: 'Copies a layer (a group with its children) directly above it; the copy becomes active. One undo step. Returns the copy.',
    inputSchema: { type: 'object', properties: { layerId: { type: 'string', description: 'Layer id from list_layers.' } }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Duplicate a layer', ...WRITE },
    coordinates: { out: ['bounds'] },
    handler: ({ layerId }) => c.duplicateLayer(layerId),
  });

  add({
    name: 'move_layer',
    title: 'Reorder a layer',
    description: 'Moves a layer to a position in its group or another (0 is the bottom). One undo step. Returns the layer with its new parent.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Layer id from list_layers.' },
        index: { type: 'integer', minimum: 0, description: 'New position among its siblings, 0 = bottom.' },
        parentId: { type: ['string', 'null'], description: 'Group id to move into, or null for the top level (default its current parent).' },
      },
      required: ['layerId', 'index'],
      additionalProperties: false,
    },
    annotations: { title: 'Reorder a layer', ...WRITE },
    coordinates: { out: ['bounds'] },
    handler: ({ layerId, index, parentId }) => c.moveLayer(layerId, index, parentId),
  });

  add({
    name: 'merge_layer_down',
    title: 'Merge a layer down',
    description: 'Merges a pixel layer into the pixel layer directly below it, which keeps its name, opacity and blend. One undo step. Returns the merged layer.',
    inputSchema: { type: 'object', properties: { layerId: { type: 'string', description: 'The upper layer, from list_layers.' } }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Merge a layer down', ...DESTRUCTIVE },
    coordinates: { out: ['bounds'] },
    handler: ({ layerId }) => c.mergeDown(layerId),
  });

  add({
    name: 'fill_layer',
    title: 'Fill a layer',
    description:
      'Fills a whole pixel layer with a colour: a flat block-in, or with grain above 0 a fill that follows the paper grain like pastel or charcoal rubbed across the sheet (pressure decides how far it reaches into the valleys). Good for a ground colour or a tonal layer to paint over. One undo step. Returns the layer id and the filled bounds.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: LAYER_ID,
        color: { ...COLOR, description: 'Fill colour #rrggbb (default the paint colour).' },
        opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Opacity 0..1 (default 1).' },
        grain: { type: 'number', minimum: 0, maximum: 1, description: 'Paper grain response 0..1 (default 0: flat).' },
        pressure: { type: 'number', minimum: 0, maximum: 1, description: 'With grain: how far into the valleys, 0..1 (default 0.5).' },
        blend: { type: 'string', enum: BLEND_MODES.map((m) => m.id), description: 'Blend mode (default normal; pigment mixes like paint, watercolor glazes; see list_blend_modes).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Fill a layer', ...WRITE },
    coordinates: { out: ['bounds'] },
    handler: (a) => act({ kind: 'fill', fill: a }, () => c.fillLayer(a)),
  });

  add({
    name: 'place_image',
    title: 'Place an image on a new layer',
    description:
      'Places an image (a photo to paint over, a scan, a reference to work into) on a new pixel layer above the active one (or aboveId), scaled to fit inside the canvas (fit contain, the default) or to fill it, cropping the overflow (cover), centred. Its pixels become ordinary paint you can paint over, smudge, blend or erase; for a guide that never exports, use set_tracing_image instead. The new layer becomes active. One undo step. Returns the layer, with bounds where the image landed.',
    inputSchema: {
      type: 'object',
      properties: {
        png: { type: 'string', minLength: 1, description: 'The image as a PNG, base64 or a data:image/png URL (up to 8192 px a side).' },
        name: { type: 'string', description: 'Layer name (default "Image N").' },
        fit: { type: 'string', enum: ['contain', 'cover'], description: 'contain fits the whole image inside the canvas; cover fills the canvas and crops (default contain).' },
        aboveId: { type: 'string', description: 'Put the new layer above this layer id from list_layers (default the active layer).' },
      },
      required: ['png'],
      additionalProperties: false,
    },
    image: 'png',
    annotations: { title: 'Place an image on a new layer', ...WRITE },
    coordinates: { out: ['bounds'] },
    handler: (a) => c.placeImage(a),
  });

  add({
    name: 'transform_layer',
    title: 'Move, scale or rotate a layer',
    description:
      'Moves, scales and rotates a pixel layer\'s paint (a placed picture, a sketch) about an origin (default the centre of its painted area): rotate by rotation degrees clockwise, scale by scaleX / scaleY (negative flips), then move by translateX / translateY document pixels. The paint is resampled once, so transform in one call rather than many small steps. Wet paint is dried first; a layer carrying relief, light, UV or thermochromic ink, ferrofluid, a culture or a mask is refused. One undo step. Returns the layer with its new bounds.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: LAYER_ID,
        translateX: { type: 'number', description: 'Move right by this many document pixels (default 0).' },
        translateY: { type: 'number', description: 'Move down by this many document pixels (default 0).' },
        scaleX: { type: 'number', description: 'Horizontal scale, 0.01..64 in size; negative flips (default 1).' },
        scaleY: { type: 'number', description: 'Vertical scale, 0.01..64 in size; negative flips (default 1).' },
        rotation: { type: 'number', description: 'Rotation in degrees, clockwise (default 0).' },
        originX: { type: 'number', description: 'Origin x in document pixels (default the centre of the painted area).' },
        originY: { type: 'number', description: 'Origin y in document pixels (default the centre of the painted area).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Move, scale or rotate a layer', ...WRITE },
    coordinates: { out: ['bounds'] },
    handler: (a) => c.transformLayer(a),
  });

  add({
    name: 'fill_region',
    title: 'Fill a region (bucket / flats)',
    description:
      'Flood-fills one or more enclosed regions on a pixel layer from a seed point (x, y) or a batch of seed points (points). Set reference to a line-art layer id from list_layers (or "all" / "composite" for all visible layers, or "layer" for the target layer itself) to drop flat colours onto a flats layer under the ink without touching the line art. closeGap (0..32 px) bridges small gaps in the line art so flats do not leak; expand (-16..16 px, e.g. 1..2 px) bleeds the fill under anti-aliased line edges so no halo shows; wet pours a watercolour wash into the region on the wet layer. One undo step. Returns layerId, bounds, pixelCount, regions, and leaked (true when the fill touched the canvas border).',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'Seed point x in document pixels (pass x and y, or points).' },
        y: { type: 'number', description: 'Seed point y in document pixels (pass x and y, or points).' },
        points: {
          type: 'array',
          minItems: 1,
          maxItems: 500,
          description: 'Multiple seed points in document pixels, filled together as one undo step.',
          items: {
            type: 'object',
            properties: {
              x: { type: 'number', description: 'Document x in pixels.' },
              y: { type: 'number', description: 'Document y in pixels.' },
            },
            required: ['x', 'y'],
            additionalProperties: false,
          },
        },
        layerId: LAYER_ID,
        reference: {
          type: 'string',
          description:
            'Which pixels stop the fill: "layer" (default, the target layer itself), "all" or "composite" (all visible layers without paper), or a layer id from list_layers (e.g. an ink line-art layer above the flats layer).',
        },
        color: { ...COLOR, description: 'Fill colour #rrggbb (default the paint colour).' },
        opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Opacity 0..1 (default 1).' },
        blend: { type: 'string', enum: BLEND_MODES.map((m) => m.id), description: 'Blend mode (default normal; see list_blend_modes).' },
        blendMode: { type: 'string', enum: BLEND_MODES.map((m) => m.id), description: 'Alias for blend (default normal; see list_blend_modes).' },
        tolerance: { type: 'number', minimum: 0, maximum: 255, description: 'Colour and alpha similarity tolerance 0..255 (default 32).' },
        closeGap: { type: 'number', minimum: 0, maximum: 32, description: 'Close gaps in line art up to this width in pixels, 0..32 (default 0).' },
        expand: { type: 'number', minimum: -16, maximum: 16, description: 'Expand (> 0, bleed under lines to hide anti-aliased halos) or contract (< 0) the filled region in pixels, -16..16 (default 0).' },
        antialias: { type: 'boolean', description: 'Soften boundary edges (default true).' },
        grain: { type: 'number', minimum: 0, maximum: 1, description: 'Paper grain response 0..1 (default 0: flat).' },
        pressure: { type: 'number', minimum: 0, maximum: 1, description: 'With grain: how far into the valleys, 0..1 (default 0.5).' },
        wet: { type: 'boolean', description: 'Pour a wet watercolour wash into the region on the wet layer instead of dry pixels (default false).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Fill a region (bucket / flats)', ...WRITE },
    coordinates: { in: ['', 'points[]'], out: ['bounds', 'regions[].point', 'regions[].bounds'] },
    handler: (a) => act({ kind: 'fill-region', fill: a }, () => c.fillRegion(a)),
  });

  add({
    name: 'find_unfilled_regions',
    title: 'Find enclosed unfilled regions',
    description:
      'Finds enclosed unfilled regions from a reference line-art layer (reference: layerId) or the visible composite ("all" / "composite", the default), closing line-art gaps up to closeGap px. When layerId is given, regions already painted on that target layer are excluded. Changes nothing. Returns regions sorted largest first, each with an interior seed point {x, y} ready for fill_region, centroid, bounds, pixelCount (area), and touchesEdge.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Target flats layer id from list_layers; regions already painted on it are excluded (optional).' },
        reference: {
          type: 'string',
          description:
            'Which pixels define the line-art barriers: "all" or "composite" (default, all visible layers without paper), "layer" (the target or active layer), or a layer id from list_layers (e.g. an ink line-art layer).',
        },
        tolerance: { type: 'number', minimum: 0, maximum: 255, description: 'Alpha/colour threshold 0..255 above which a reference pixel counts as line art (default 32).' },
        closeGap: { type: 'number', minimum: 0, maximum: 32, description: 'Close small gaps in line art up to this width in pixels, 0..32 (default 0).' },
        minArea: { type: 'integer', minimum: 1, maximum: 10000000, description: 'Ignore regions smaller than this many pixels (default 16).' },
        includeEdge: { type: 'boolean', description: 'Include regions that touch the canvas border (default false: only enclosed shapes).' },
        maxRegions: { type: 'integer', minimum: 1, maximum: 1000, description: 'Most regions to return, largest first (default 100).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Find enclosed unfilled regions', ...READ },
    coordinates: { out: ['regions[].point', 'regions[].centroid', 'regions[].bounds'] },
    handler: (a) => c.findUnfilledRegions(a),
  });

  add({
    name: 'clear_layer',
    title: 'Clear a layer',
    description: 'Removes every pixel of a pixel layer. One undo step. Returns the layer id and the bounds that were cleared (null if it was empty).',
    inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, additionalProperties: false },
    annotations: { title: 'Clear a layer', ...DESTRUCTIVE },
    coordinates: { out: ['bounds'] },
    handler: ({ layerId }) => c.clearLayer(layerId),
  });

  // --- Brushes -----------------------------------------------------------------
  // Listing, saving, sharing and previewing brushes are the brush library's tools
  // (createPaintBrushLibraryToolProvider); these two choose and change the brush strokes use.

  add({
    name: 'get_brush',
    title: 'Get a brush',
    description:
      "Reads a brush as facets (kind, medium, variety or tool, tip, marks, dynamics, behaviour, light, motion, colour: the brush library's form, as describe_brush returns it), with the engine it paints with and whether it is an unchanged built-in preset. Without id, the active brush as edited. Also returns strokePaint: what a stroke with it would paint now (its gradient colour, else the editor's paint from set_paint). Changes nothing.",
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Brush id from list_brush_presets (default the active brush).' } }, additionalProperties: false },
    annotations: { title: 'Get a brush', ...READ },
    handler: ({ id }) => {
      const st = c.getState();
      const b = id === undefined ? st.brush : c.getBrush(id);
      if (!b) c.setBrushFacets({}, id); // throws the unknown-id error with the closest ids
      const brush = b!;
      return { brush: c.getBrushSpec(id), engine: brush.engine, category: brush.category, builtin: Boolean(brush.builtin), strokePaint: brush.paint ?? st.paint };
    },
  });

  add({
    name: 'set_brush',
    title: 'Set the brush',
    description:
      "Chooses the active brush (id, from list_brush_presets) and / or changes it with facets laid over it (objects merge, lists and values replace, marks of another kind replace the marks; the brush library's create_brush fields); unset removes whole facets first (unset colour drops a brush's own gradient). Strokes without a brush use it. Editor state, not an undo step: the changes stay on the active brush until the library's create_brush or update_brush stores a brush. Returns the active brush as facets, the engine it paints with, and problems (values clamped or dropped).",
    inputSchema: { type: 'object', properties: { id: { type: 'string', description: 'Brush id from list_brush_presets to start from (default the active brush).' }, name: { type: 'string', minLength: 1, maxLength: 80, description: 'Display name.' }, ...BRUSH_PATCH_PROPERTIES, unset: BRUSH_UNSET_PROPERTY }, additionalProperties: false },
    annotations: { title: 'Set the brush', ...SET },
    handler: async ({ id, unset, ...patch }) => {
      const stamps = (patch.tip as { stamps?: string[] } | undefined)?.stamps;
      if (stamps) await c.prepareStickers(stamps);
      const r = c.setBrushFacets(patch as BrushPatch, id as string | undefined, unset as UnsettableBrushFacet[] | undefined);
      return { brush: r.spec, engine: r.brush.engine, problems: r.problems };
    },
  });

  // --- Colour and the Mixer Brush ----------------------------------------------

  add({
    name: 'set_color',
    title: 'Set the paint colour',
    description: "Sets the paint colour (and optionally the second colour) that strokes and fills use by default, and whether it is locked. Choosing a brush with a default colour (set_brush id, e.g. the highlighter's yellow) makes that the paint colour unless the colour is locked; a brush with colour.own always paints its own. Setting color goes back to one colour from gradient paint (set_paint) or effect paint (set_effect_paint). dualColor sets a light / dark pair instead: strokes record the pair, and on a stroke layer each viewer sees them in the side of their own colour scheme (a pixel layer keeps the side painted). Editor state, not an undo step. Returns both colours and locked (and dualColor when given).",
    inputSchema: {
      type: 'object',
      properties: {
        color: { ...COLOR, description: 'Paint colour #rrggbb.' },
        dualColor: {
          type: 'object',
          description: 'A light / dark pair as the paint colour, instead of color: each side a colour #rrggbb.',
          properties: { light: { ...COLOR, description: 'The colour in the light scheme, #rrggbb.' }, dark: { ...COLOR, description: 'The colour in the dark scheme, #rrggbb.' } },
          required: ['light', 'dark'],
          additionalProperties: false,
        },
        secondaryColor: { ...COLOR, description: 'Second colour #rrggbb.' },
        locked: { type: 'boolean', description: "Lock the paint colour: brushes chosen later keep it instead of taking their default colour (default: unchanged; the editor starts unlocked)." },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Set the paint colour', ...SET },
    handler: ({ color, dualColor, secondaryColor, locked }) => {
      if (color === undefined && dualColor === undefined && secondaryColor === undefined && locked === undefined) throw new Error('Pass color, dualColor, secondaryColor or locked.');
      if (color !== undefined && dualColor !== undefined) throw new Error('Pass color or dualColor, not both.');
      if (color !== undefined) c.setColor(color);
      if (dualColor !== undefined) c.setColor(dualColor as { light: string; dark: string });
      if (secondaryColor !== undefined) c.setSecondaryColor(secondaryColor);
      if (locked !== undefined) c.setColorLocked(locked as boolean);
      const s = c.getState();
      return { color: s.color, secondaryColor: s.secondaryColor, locked: s.colorLocked, ...(dualColor !== undefined ? { dualColor: { light: (dualColor as { light: string }).light.toLowerCase(), dark: (dualColor as { dark: string }).dark.toLowerCase() } } : {}) };
    },
  });

  add({
    name: 'get_color_scheme_view',
    title: 'Get the colour scheme view',
    description:
      "Reads how layers with light / dark (dual-colour) strokes show them in the host's colour scheme. The scheme is the viewer's, set by the host; it never changes the document, history or saved file. Each layer is one of: strokes (a stroke layer, redrawn from its strokes in the scheme's side), document (its pixels are already in the scheme's side), replay (a pixel layer, rebuilt from the stroke log in the scheme's side so wet paint mixes the scheme's colours; state building, ready or failed, and until ready it shows the side it was painted in; a building layer with a reason belongs to a document saved without marks for unlogged pixels and is being checked against a replay of the log first, so it may turn kept) or kept (it holds pixels the stroke log doesn't have, e.g. merged, moved or imported pixels, or an opened document's pixels that a replay of the log doesn't give, so it keeps the side it was painted in; reason says why). Returns scheme, replay (state none / building / ready / failed, items repainted of total, error) and layers top first.",
    inputSchema: {
      type: 'object',
      properties: {
        wait: { type: 'boolean', description: 'Wait until the replay has caught up before answering (a wet replay can take seconds on a large canvas). Default false: answer at once.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Get the colour scheme view', ...READ },
    handler: async ({ wait }) => (wait ? c.colorSchemeViewReady() : c.colorSchemeView()),
  });

  add({
    name: 'set_paint',
    title: 'Set the paint (colour or gradient)',
    description:
      'Sets what strokes paint with: one colour, or gradient paint that changes colour as the stroke goes. Gradient paint: 2..16 stops sorted by offset (#rrggbb, or "paint" / "secondary" for the two editor colours), space pigment (default: mixes like paint) / oklab / srgb, and map: distance (default: the colour changes as the stroke is dragged out, 300 px then mirrored back), pressure, tilt, velocity, direction, time, across-tip or random. Every stroking brush samples it per dab (dab, mixer, watercolour and gouache, oil and impasto, particle, bristle, sticker); erasers, blenders and smudges ignore it, and a brush with its own gradient (get_brush paint) paints that instead. It also ends effect paint (set_effect_paint); set_color goes back to one colour. Editor state, not an undo step. Returns paint, color and secondaryColor.',
    inputSchema: { type: 'object', properties: { paint: PAINT_SOURCE_JSON_SCHEMA }, required: ['paint'], additionalProperties: false },
    annotations: { title: 'Set the paint (colour or gradient)', ...SET },
    handler: ({ paint }) => {
      const p = c.setPaint(paint);
      const s = c.getState();
      return { paint: p, color: s.color, secondaryColor: s.secondaryColor };
    },
  });

  add({
    name: 'pick_color',
    title: 'Pick a colour',
    description: 'Reads the colour at a document pixel: of the painting with its paper, or of one layer (with its alpha). Changes nothing. Returns #rrggbb and alpha 0..1.',
    inputSchema: {
      type: 'object',
      properties: {
        x: { type: 'number', description: 'Document x in pixels.' },
        y: { type: 'number', description: 'Document y in pixels.' },
        layerId: { type: 'string', description: 'Pick from this layer only (default the painting as shown).' },
      },
      required: ['x', 'y'],
      additionalProperties: false,
    },
    annotations: { title: 'Pick a colour', ...READ },
    coordinates: { in: [''] },
    handler: ({ x, y, layerId }) => c.pickColor(x, y, { layerId }),
  });

  add({
    name: 'get_mixer_brush',
    title: 'Get the Mixer Brush load',
    description:
      "Reads what the brush carries between strokes: reservoir #rrggbb or null (the Mixer Brush's loaded paint), amount 0..1 left, pickup #rrggbb or null (paint picked up from the canvas, kept by dirty brushes and a Mixer Brush that does not clean each stroke). Call before painting with mixer-brush when its loadEachStroke is false, or with a dirty brush.",
    inputSchema: EMPTY,
    annotations: { title: 'Get the Mixer Brush load', ...READ },
    handler: () => loadResult(c.getState().mixerLoad),
  });

  add({
    name: 'load_mixer_brush',
    title: 'Load the Mixer Brush',
    description: 'Fills the Mixer Brush reservoir with a colour (amount 1), keeping what it picked up. Editor state, not an undo step. Returns the load.',
    inputSchema: { type: 'object', properties: { color: { ...COLOR, description: 'Colour #rrggbb (default the paint colour).' } }, additionalProperties: false },
    annotations: { title: 'Load the Mixer Brush', ...SET },
    handler: ({ color }) => loadResult(c.loadMixerBrush(color)),
  });

  add({
    name: 'clean_mixer_brush',
    title: 'Clean the Mixer Brush',
    description: 'Cleans the brush: empties the picked-up paint a dirty brush or the Mixer Brush carries (and with emptyReservoir the Mixer Brush paint too). Editor state, not an undo step. Returns the load.',
    inputSchema: { type: 'object', properties: { emptyReservoir: { type: 'boolean', description: 'Also drop the loaded paint (default false).' } }, additionalProperties: false },
    annotations: { title: 'Clean the Mixer Brush', ...SET },
    handler: ({ emptyReservoir }) => loadResult(c.cleanMixerBrush(emptyReservoir === true)),
  });

  // --- Painting ----------------------------------------------------------------

  add({
    name: 'paint_stroke',
    title: 'Paint a brush stroke',
    description:
      'Paints one stroke through points (document pixels, with optional pressure, time, tilt and barrel rotation) on a pixel layer of the canvas with a library brush or the active one, optionally changed (by facets) for this stroke. Grain-responsive brushes follow the paper; the mixer engine (mixer-brush) picks up and mixes paint already on the layer, the blender mixes nearby colours, the smudge drags paint, and dab brushes with behavior.pickup lift and carry paint, and wet brushes (engine wet: watercolour, gouache, add water, dry, blow, wet blend, wet smudge, blot) paint on the layer’s wet layer, where the paint keeps moving until it dries (the result says wet: true while it is; see advance_wet_paint and dry_paint; a dry brush on wet paint dries it first; wet oil brushes blend into the wet oil they meet; with light.amount, as glow-wash has, their light flows with the paint), impasto brushes (engine impasto: impasto brush, paint tube, palette knife, roller, gloop pen, metallic paint) lay thick paint whose relief is lit by set_lighting, particle and bristle brushes draw procedural marks, brushes with a culture facet (mycelial-ink, rot, foxfire) seed spores along the stroke (`culture: { seeds }` in the result; see grow_cultures), sticker brushes spray editable stickers onto an empty or sticker layer (list_stickers), water-ripple brushes (engine ripple: water-ripple, shockwave-ripple) send damped concentric water refraction ripples and crest sheen outward through visible unlocked pixel layers at and below the active layer (returning ripple: { shape, maxDisplacement, layers, skippedLayers }), and antimatter brushes (engine antimatter: antimatter, antimatter-flare, antimatter-charge) detonate where they touch paint across every visible layer, inverting colours in the core, removing alpha, scorching a soot ring, denting thick relief, clearing core light, and throwing sparks on the active layer (returning antimatter: { blasts, sparks, fuel, layers, skippedLayers }). Guide stencils make strokes that start near them follow them; mask stencils keep paint inside them. The symmetry guide adds its mirror copies; with a tracing image that samples colours, a stroke without color takes the image colour at its first point. Portals (#1011): with the portal-paint brush the stroke lays no paint but makes a portal (at most 6; it returns portal { id, center, angle, width, bounds }); once there are two or more, a dab, eraser, mixer, blender, smudge, particle, bristle, impasto or wet paint stroke that crosses into a portal also paints out of every other portal, turned by the difference in their angles, from where it crossed until the end (one hop: exits never enter another portal; exits do not count toward the 63-copy symmetry limit; stickers, antimatter, scrapers, ripples and vortices do not go through). Gravity brushes (a gravity facet: gravity-well, antigravity-well, heavy-wash) lay a gravity well along the stroke that pulls wet paint on the layer toward it or pushes it away (gravityWell in the result; see list_gravity_wells and advance_wet_paint). Undead brushes (an undead facet: grave-ink, revenant) come back after they are erased or covered (see list_undead). Infection brushes (an infection facet: contagion, blight) start an outbreak that spreads from the stroke through paint already on its layer as the infection clock runs (see list_infections, advance_infection). Time erasers (a time facet: time-eraser, rewind) bring the layer back to how it looked some undo steps ago where they pass, instead of erasing (a local undo; time in the result: { depth, reached, before }, where reached is less than depth when the history is shorter; refused on wet paint and stroke layers). Shy brushes (a shy facet: wallflower, skittish) flinch from later strokes that come within their reach: the part nearest the new stroke bends away and the shift falls off over the brush falloff, so far parts stay put (shyMoves in the result: [{ id, strokeId, kind, moved, offset, from, at, area, cornered }], where moved is the most any part moved, at the point it flinched from and area the px that changed; see list_shy). Echo brushes (an echo facet: echo-ink, afterimage) schedule fainter, drifting repeats of the stroke on the echo clock (echoes in the result: [{ id, strokeId, n, at }]); advance_echoes paints them as simulated time passes. With an agent cursor (a director), the stroke is painted live along the points at the pace of their times. One undo step. Returns the layer id, changed bounds, dab count, the recorded strokeId (for replay_strokes), portalExits for brushes that go through portals ([{ enteredPortalId, exitPortalId, from, bounds }], empty when none opened), for wet brushes wet (paint still wet), for culture brushes culture ({ seeds }), for antimatter brushes antimatter, for ripple brushes ripple, for echo brushes echoes, for gravity brushes gravityWell, shyMoves when shy paint moved, and, for brushes that pick up paint, mixerLoad: what the brush carries after the stroke.',
    inputSchema: {
      type: 'object',
      properties: {
        points: POINTS,
        layerId: LAYER_ID,
        brushId: { type: 'string', description: 'Brush id from list_brush_presets (default the active brush).' },
        brush: { type: 'object', description: 'Facets to change for this stroke only, laid over brushId or the active brush (as set_brush takes them).', properties: BRUSH_PATCH_PROPERTIES, additionalProperties: false },
        color: { ...COLOR, description: 'Paint colour #rrggbb (default the paint colour).' },
        paint: { ...PAINT_SOURCE_JSON_SCHEMA, description: "What this stroke paints with instead of the editor's paint: a colour, or gradient paint that changes colour as the stroke goes (by distance, pressure, tilt, speed, direction, time, across the tip or at random). Wins over the brush's own gradient." },
        seed: { type: 'integer', minimum: 0, description: 'Jitter seed (default a new one); the same seed and points give the same marks.' },
        snapToPerspective: { type: 'boolean', description: 'Snap the points to the perspective guide, as a pen stroke would (default false).' },
      },
      required: ['points'],
      additionalProperties: false,
    },
    annotations: { title: 'Paint a brush stroke', ...WRITE },
    coordinates: { in: ['points[]'], out: ['bounds', 'portal.center', 'portal.bounds', 'portalExits[].bounds'] },
    handler: async (a) => {
      await c.wetIdle();
      // Sticker brushes: load the stickers' art first, so the spray draws every one.
      const base = a.brushId ? c.getBrush(a.brushId as string) : c.getState().brush;
      const brush = a.brush ? c.brushChanges(a.brush as BrushPatch, a.brushId as string | undefined) : undefined;
      // Sticker sprays, stamp tips and textured dots of library stickers: load their art first.
      if (base) {
        const refs = brushStickerRefs(normalizePaintBrush({ ...(brush ?? {}), id: base.id }, base));
        if (refs.length) await c.prepareStickers(refs);
      }
      const stroke = { points: a.points as PenPoint[], layerId: a.layerId, brushId: a.brushId, brush, color: a.color, paint: a.paint, seed: a.seed, snapToPerspective: a.snapToPerspective };
      await c.prepareStrokePathEffect(stroke, [stroke.points]);
      const r = await act({ kind: 'stroke', stroke }, () => c.paintStroke(stroke));
      return r.mixerLoad ? { ...r, mixerLoad: loadResult(r.mixerLoad) } : r;
    },
  });

  add({
    name: 'stroke_path',
    title: 'Brush along a path',
    description:
      'Brushes vector path data (SVG path d in document pixels: M, L, H, V, C, S, Q, T, A and Z) on a pixel layer with a library brush or the active one, as if drawn by hand along it: the outline of a shape, a lettering guide, a curve from a vector tool. Each subpath becomes one recorded stroke, sampled every spacing px, with an optional pressure profile spread along each subpath (a taper such as [0.2, 1, 0.2]); closed subpaths end where they start. Brushes behave as in paint_stroke (grain, pick-up, wet and thick paint, guides off). With an agent cursor (a director), each subpath is painted live in turn. One undo step for the whole path. Returns the layer id, changed bounds, dab count and the recorded strokeIds (for replay_strokes, update_stroke); with portal-paint, portals (one per subpath); with brushes that go through portals, portalExits ([{ strokeId, enteredPortalId, exitPortalId, from, bounds }]); with echo brushes, the echoes scheduled ([{ id, strokeId, n, at }], see advance_echoes).',
    inputSchema: {
      type: 'object',
      properties: {
        path: { type: 'string', minLength: 1, description: 'SVG path data in document pixels, e.g. "M 40 200 C 120 40 280 40 360 200". Several subpaths paint several strokes.' },
        spacing: { type: 'number', minimum: 0.25, maximum: 100, description: 'Distance between samples along the path in document pixels (default 2); the brush spaces its own dabs, so this only sets how closely curves are followed.' },
        pressure: { type: 'array', minItems: 1, maxItems: 64, items: { type: 'number', minimum: 0, maximum: 1 }, description: 'Pen pressure along each subpath, spread evenly from start to end (default full pressure); [0.2, 1, 0.2] tapers both ends.' },
        speed: { type: 'number', minimum: 0.01, maximum: 100, description: 'Drawing speed in document pixels per millisecond (optional; gives each sample a time t so playback has a pace and speed-sensitive brushes respond).' },
        layerId: LAYER_ID,
        brushId: { type: 'string', description: 'Brush id from list_brush_presets (default the active brush).' },
        brush: { type: 'object', description: 'Facets to change for this stroke only, laid over brushId or the active brush (as set_brush takes them).', properties: BRUSH_PATCH_PROPERTIES, additionalProperties: false },
        color: { ...COLOR, description: 'Paint colour #rrggbb (default the paint colour).' },
        paint: { ...PAINT_SOURCE_JSON_SCHEMA, description: "What the strokes paint with instead of the editor's paint: a colour, or gradient paint that changes colour as each stroke goes." },
        seed: { type: 'integer', minimum: 0, description: 'Jitter seed of the first subpath, the next ones take the following seeds (default new ones); the same seed and path give the same marks.' },
      },
      required: ['path'],
      additionalProperties: false,
    },
    annotations: { title: 'Brush along a path', ...WRITE },
    coordinates: { out: ['bounds', 'portals[].center', 'portals[].bounds', 'portalExits[].bounds'] },
    handler: async (a) => {
      await c.wetIdle();
      const base = a.brushId ? c.getBrush(a.brushId as string) : c.getState().brush;
      const brush = a.brush ? c.brushChanges(a.brush as BrushPatch, a.brushId as string | undefined) : undefined;
      if (base) {
        const refs = brushStickerRefs(normalizePaintBrush({ ...(brush ?? {}), id: base.id }, base));
        if (refs.length) await c.prepareStickers(refs);
      }
      // A hosted layer takes canvas coordinates: move the path into document pixels.
      const path = options.origin && typeof a.path === 'string' && a.path.trim() ? bezierPathToSvg(a.path, { offset: { x: -options.origin.x, y: -options.origin.y } }) : (a.path as string);
      const init = { path, spacing: a.spacing, pressure: a.pressure, speed: a.speed, layerId: a.layerId, brushId: a.brushId, brush, color: a.color, paint: a.paint, seed: a.seed };
      if (typeof path === 'string' && path.trim()) {
        try {
          const sampled = samplePath(path, init);
          await c.prepareStrokePathEffect(init, sampled);
        } catch {
          // Invalid path will be reported by strokePath / act below.
        }
      }
      const r = await act(
        () => {
          if (typeof path !== 'string' || !path.trim()) throw new PaintEditorError('path is empty; give SVG path data in document pixels, e.g. "M 10 10 C 40 0 80 60 120 30".');
          let subpaths: PenPoint[][];
          try {
            subpaths = samplePath(path, init);
          } catch (e) {
            throw new PaintEditorError(e instanceof Error ? e.message : String(e));
          }
          const { path: _path, spacing: _spacing, pressure: _pressure, speed: _speed, ...stroke } = init;
          return {
            kind: 'strokes' as const,
            label: `${base?.name ?? 'Brush'} path stroke`,
            strokes: subpaths.map((points, i) => ({
              ...stroke,
              ...(stroke.seed !== undefined ? { seed: (stroke.seed as number) + i } : {}),
              snapToPerspective: false,
              points,
            })),
          };
        },
        () => c.strokePath(init)
      );
      return r.mixerLoad ? { ...r, mixerLoad: loadResult(r.mixerLoad) } : r;
    },
  });

  add({
    name: 'paint_strokes',
    title: 'Paint many brush strokes',
    description: `Paints many strokes in one call, as one undo step: a whole pass of a painting (a wash, a layer of directional body strokes, a scatter of highlights) with one brush on one pixel layer, each stroke with its own points and, if given, its own colour, paint and seed. Each stroke behaves as in paint_stroke (grain, pick-up, wet and thick paint, guides, culture, echo and other facets); with a tracing image that samples colours, a stroke without color takes the image colour at its first point. All strokes are checked before any is painted, and if one cannot be painted none is kept. At most ${MAX_BATCH_STROKES} strokes and ${MAX_BATCH_POINTS} points in all per call. With an agent cursor (a director), the strokes are painted live in turn. Returns the layer id, changed bounds, dab count, count (strokes painted) and the recorded strokeIds in order (for replay_strokes, update_stroke), wet for wet brushes, and mixerLoad for brushes that pick up paint.`,
    inputSchema: {
      type: 'object',
      properties: {
        strokes: {
          type: 'array',
          minItems: 1,
          maxItems: MAX_BATCH_STROKES,
          description: 'The strokes, painted in order (later ones over earlier ones).',
          items: {
            type: 'object',
            properties: {
              points: POINTS,
              color: { ...COLOR, description: 'Paint colour #rrggbb for this stroke (default the paint colour, or the tracing image colour where the stroke starts when it samples colours).' },
              paint: { ...PAINT_SOURCE_JSON_SCHEMA, description: 'Colour or gradient paint for this stroke instead of color.' },
              seed: { type: 'integer', minimum: 0, description: 'Jitter seed for this stroke (default a new one); the same seed and points give the same marks.' },
            },
            required: ['points'],
            additionalProperties: false,
          },
        },
        layerId: LAYER_ID,
        brushId: { type: 'string', description: 'Brush id from list_brush_presets for every stroke (default the active brush).' },
        brush: { type: 'object', description: 'Facets to change for these strokes only, laid over brushId or the active brush (as set_brush takes them).', properties: BRUSH_PATCH_PROPERTIES, additionalProperties: false },
        snapToPerspective: { type: 'boolean', description: 'Snap the points to the perspective guide, as pen strokes would (default false).' },
      },
      required: ['strokes'],
      additionalProperties: false,
    },
    annotations: { title: 'Paint many brush strokes', ...WRITE },
    coordinates: { in: ['strokes[].points[]'], out: ['bounds'] },
    handler: async (a) => {
      await c.wetIdle();
      const base = a.brushId ? c.getBrush(a.brushId as string) : c.getState().brush;
      const brush = a.brush ? c.brushChanges(a.brush as BrushPatch, a.brushId as string | undefined) : undefined;
      if (base) {
        const refs = brushStickerRefs(normalizePaintBrush({ ...(brush ?? {}), id: base.id }, base));
        if (refs.length) await c.prepareStickers(refs);
      }
      const shared = { layerId: a.layerId as string | undefined, brushId: a.brushId as string | undefined, brush, snapToPerspective: a.snapToPerspective as boolean | undefined };
      const strokes = (Array.isArray(a.strokes) ? a.strokes : []) as PaintStrokesItem[];
      const pointsList = strokes.map((s) => (s && Array.isArray(s.points) ? s.points : [])).filter((p) => p.length);
      if (pointsList.length) await c.prepareStrokePathEffect(shared, pointsList);
      const r = await act(
        () => {
          // Check every stroke before the director starts painting any of them.
          if (!strokes.length) throw new PaintEditorError('strokes is empty; give at least one stroke with points.');
          strokes.forEach((s, i) => {
            try {
              c.checkPoints(s?.points);
            } catch (e) {
              throw new PaintEditorError(`strokes[${i}].${e instanceof Error ? e.message : String(e)}`);
            }
          });
          return {
            kind: 'strokes' as const,
            label: `${base?.name ?? 'Brush'} strokes`,
            strokes: strokes.map((s) => ({
              ...shared,
              points: s.points,
              ...(s.color !== undefined ? { color: s.color } : {}),
              ...(s.paint !== undefined ? { paint: s.paint } : {}),
              ...(s.seed !== undefined ? { seed: s.seed } : {}),
            })),
          };
        },
        () => c.paintStrokes({ ...shared, strokes })
      );
      return r.mixerLoad ? { ...r, mixerLoad: loadResult(r.mixerLoad) } : r;
    },
  });

  add({
    name: 'get_live_stroke',
    title: 'Get the stroke being painted',
    description:
      'Reads the stroke the user is painting right now, if any: its layer, brush id and name, colour, and the pen samples so far (document pixels; at most the last `limit`). Returns live: false when no stroke is in progress. For agents that paint along with the user: hosts stream the same samples to them live (onStrokeSample); this is a snapshot.',
    inputSchema: {
      type: 'object',
      properties: { limit: { type: 'integer', minimum: 1, maximum: 5000, description: 'Most recent samples to return (default 500).' } },
      additionalProperties: false,
    },
    annotations: { title: 'Get the stroke being painted', ...READ },
    handler: (args) => {
      const live = c.getLiveStroke();
      if (!live) return { live: false };
      const limit = args.limit ?? 500;
      return { live: true, layerId: live.layerId, brushId: live.brushId, brushName: live.brushName, color: live.color, total: live.points.length, points: live.points.slice(-limit) };
    },
  });

  add({
    name: 'list_strokes',
    title: 'List recorded strokes',
    description:
      'Lists the recorded strokes, oldest first (every stroke is kept as data): id, layer, brush id and name, colour, point count, bounds, seed, how many symmetry copies and portal exits it painted (copies, portalExits) and whether it is live (editable now). With ids, also the points. Use the ids with replay_strokes. With live true, lists the strokes that can be edited now, bottom first per layer: every stroke of a stroke layer, and the strokes of a pixel layer painted since it was last flattened (by wet paint, a smudge, a fill, a filter or another change that can’t be redrawn); these are the ones update_stroke, edit_stroke_points, reorder_stroke and remove_strokes change. A stroke that is not live says why (notEditable).',
    inputSchema: {
      type: 'object',
      properties: {
        ids: { type: 'array', items: { type: 'string', description: 'Stroke id.' }, description: 'Only these strokes, with their points.' },
        last: { type: 'integer', minimum: 1, maximum: 1000, description: 'Only the most recent n strokes (default 100).' },
        live: { type: 'boolean', description: 'Only the strokes that can be edited now (stroke layers, and pixel layers since they were last flattened), as they are now, bottom first (default false: the whole recorded history).' },
        layerId: { type: 'string', description: 'Only strokes of this layer.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'List recorded strokes', ...READ },
    coordinates: { out: ['strokes[].bounds', 'strokes[].points[]'] },
    handler: ({ ids, last, live, layerId }) => {
      if (layerId !== undefined && !c.getLayer(layerId)) throw new Error(`Unknown layer "${layerId}". Call list_layers for the ids.`);
      const liveAll = c.allEditableStrokes();
      const editable = new Map(liveAll.map((s) => [s.id, s]));
      let all: readonly RecordedStroke[] = live ? liveAll : c.getStrokes();
      if (layerId !== undefined) all = all.filter((s) => s.layerId === layerId);
      const picked = ids ? all.filter((s) => ids.includes(s.id)) : all.slice(-(last ?? 100));
      if (ids) for (const id of ids) if (!all.some((s) => s.id === id)) throw new Error(`Unknown stroke "${id}". Call list_strokes without ids for the ids.`);
      return {
        total: all.length,
        strokes: picked.map((s) => {
          // A stroke layer's log keeps each stroke as first painted: only the one in its list now is live.
          const isLive = live || (editable.has(s.id) && (c.document.liveStrokes?.[s.layerId] ? c.document.liveStrokes[s.layerId].includes(s) : true));
          const sum = strokeSummary(s, Boolean(ids), isLive);
          if (isLive) return sum;
          const why = c.document.liveStrokes?.[s.layerId] ? 'An earlier version of a stroke layer’s stroke (the layer holds it as edited since); list_strokes {live: true} lists it as it is now.' : c.getLayer(s.layerId) ? BAKED_STROKE_REASON : 'Its layer was deleted.';
          return { ...sum, notEditable: why };
        }),
      };
    },
  });

  add({
    name: 'stroke_at',
    title: 'Find the stroke at a point',
    description: 'Returns the top-most editable stroke of a layer (a stroke layer, or a pixel layer’s strokes since it was last flattened) that painted the pixel at a point (document pixels), or stroke null when none did, so you can pick one stroke among overlapping ones before update_stroke, edit_stroke_points or remove_strokes. Changes nothing.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { type: 'string', description: 'Layer id from list_layers (default the active layer).' },
        x: { type: 'number', description: 'Point x in document pixels.' },
        y: { type: 'number', description: 'Point y in document pixels.' },
      },
      required: ['x', 'y'],
      additionalProperties: false,
    },
    annotations: { title: 'Find the stroke at a point', ...READ },
    coordinates: { in: [''], out: ['stroke.bounds'] },
    handler: ({ layerId, x, y }) => {
      const s = c.liveStrokeAt(layerId, x, y);
      return { stroke: s ? strokeSummary(s, false, true) : null };
    },
  });

  add({
    name: 'update_stroke',
    title: 'Change a stroke',
    description:
      'Changes an editable stroke after it was painted (on a stroke layer, or on a pixel layer since it was last flattened): another brush preset (brushId, keeping the stroke size), brush settings (as set_brush takes), colour (replaces gradient paint), paint, or seed, then redraws the layer exactly. Ids come from list_strokes {live: true}. Refuses brushes that cannot be redrawn (wet, impasto, sticker, smudge, blender, pick-up); erasers and light brushes are fine. One undo step. Returns the stroke and the area that changed.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Stroke id from list_strokes {live: true}.' },
        brushId: { type: 'string', description: 'Brush id from list_brush_presets; the stroke keeps its size.' },
        brush: { type: 'object', properties: BRUSH_PATCH_PROPERTIES, additionalProperties: false, description: 'Facets to change on top of brushId or the stroke’s brush (as set_brush takes them); missing fields keep their values.' },
        color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'New colour #rrggbb (replaces gradient paint).' },
        paint: { anyOf: [PAINT_SOURCE_JSON_SCHEMA, { type: 'null', description: 'Back to the stroke’s plain colour.' }], description: 'A colour or gradient paint for the stroke; null drops its gradient.' },
        seed: { type: 'integer', minimum: 0, description: 'Another jitter seed: particles, scatter and texture fall differently.' },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { title: 'Change a stroke', ...WRITE },
    coordinates: { out: ['bounds', 'stroke.bounds'] },
    handler: ({ id, ...update }) => {
      if (!Object.keys(update).length) throw new Error('Pass at least one change: brushId, brush, color, paint or seed.');
      if (update.brush) {
        const stroke = c.editableStroke(id);
        if (!stroke) throw new Error(`Stroke "${id}" can't be edited now. Call list_strokes {live: true} for the ids of editable strokes.`);
        update.brush = c.brushChanges(update.brush as BrushPatch, (update.brushId as string | undefined) ?? stroke.brush);
      }
      const r = c.updateStroke(id, update);
      return { stroke: strokeSummary(r.stroke, false, true), bounds: r.bounds };
    },
  });

  add({
    name: 'edit_stroke_points',
    title: 'Move or reshape a stroke',
    description:
      'Replaces an editable stroke’s points (points, document pixels), or moves, scales, rotates or flips it (transform, about its centre unless origin is given; the brush size scales with it), then redraws its layer exactly. Pass one of points or transform. One undo step. Returns the stroke with its points and the area that changed.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'string', description: 'Stroke id from list_strokes {live: true}.' },
        points: POINTS,
        transform: {
          type: 'object',
          description: 'A move, scale, rotation or flip of the whole stroke.',
          properties: {
            dx: { type: 'number', description: 'Move right by this many pixels (default 0).' },
            dy: { type: 'number', description: 'Move down by this many pixels (default 0).' },
            scale: { type: 'number', exclusiveMinimum: 0, maximum: 20, description: 'Scale about the origin; brush size scales too (default 1).' },
            rotate: { type: 'number', minimum: -360, maximum: 360, description: 'Rotate about the origin, degrees clockwise (default 0).' },
            flipX: { type: 'boolean', description: 'Mirror left to right about the origin (default false).' },
            origin: { type: 'object', description: 'Centre for scale, rotate and flip (default the centre of the stroke).', properties: { x: { type: 'number', description: 'Document x.' }, y: { type: 'number', description: 'Document y.' } }, required: ['x', 'y'], additionalProperties: false },
          },
          additionalProperties: false,
        },
      },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { title: 'Move or reshape a stroke', ...WRITE },
    coordinates: { in: ['points[]', 'transform.origin'], out: ['bounds', 'stroke.bounds', 'stroke.points[]'] },
    handler: async ({ id, points, transform }) => {
      await c.prepareStrokeEdit(id, { points, transform });
      const r = c.editStrokePoints(id, { points, transform });
      return { stroke: strokeSummary(r.stroke, true, true), bounds: r.bounds };
    },
  });

  add({
    name: 'reorder_stroke',
    title: 'Move a stroke up or down',
    description: 'Moves an editable stroke to index among its layer’s editable strokes (0 = bottom, drawn first) and redraws the layer. One undo step. Returns the new order of ids, bottom first.',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', description: 'Stroke id from list_strokes {live: true}.' }, index: { type: 'integer', minimum: 0, description: 'New position, 0 = bottom.' } },
      required: ['id', 'index'],
      additionalProperties: false,
    },
    annotations: { title: 'Move a stroke up or down', ...WRITE },
    handler: ({ id, index }) => ({ order: c.reorderStroke(id, index) }),
  });

  add({
    name: 'remove_strokes',
    title: 'Delete strokes',
    description: 'Deletes whole editable strokes (on stroke layers, or on pixel layers since they were last flattened) and redraws their layers (to erase part of a stroke, paint an eraser stroke on the layer, which stays editable). All checked first; one undo step. Returns the ids removed and the area that changed.',
    inputSchema: {
      type: 'object',
      properties: { ids: { type: 'array', minItems: 1, items: { type: 'string', description: 'Stroke id.' }, description: 'Stroke ids from list_strokes {live: true}.' } },
      required: ['ids'],
      additionalProperties: false,
    },
    annotations: { title: 'Delete strokes', ...DESTRUCTIVE },
    coordinates: { out: ['bounds'] },
    handler: ({ ids }) => c.removeStrokes(ids),
  });

  add({
    name: 'convert_to_stroke_layer',
    title: 'Make a layer a stroke layer',
    description: 'Makes an empty pixel layer a stroke layer, so strokes painted on it stay editable. Refuses a layer with paint (add_layer {type: "strokes"} instead). One undo step. Returns the layer.',
    inputSchema: { type: 'object', properties: { layerId: { type: 'string', description: 'Layer id from list_layers (default the active layer).' } }, additionalProperties: false },
    annotations: { title: 'Make a layer a stroke layer', ...WRITE },
    coordinates: { out: ['bounds'] },
    handler: ({ layerId }) => c.convertToLiveStrokes(layerId),
  });

  add({
    name: 'rasterize_stroke_layer',
    title: 'Rasterize a stroke layer',
    description: 'Turns a stroke layer into a plain pixel layer with the same pixels: its strokes stop being editable, and smudges, blenders, wet paint and fills work on it. One undo step. Returns the layer.',
    inputSchema: { type: 'object', properties: { layerId: { type: 'string', description: 'Stroke layer id from list_layers (default the active layer).' } }, additionalProperties: false },
    annotations: { title: 'Rasterize a stroke layer', ...DESTRUCTIVE },
    coordinates: { out: ['bounds'] },
    handler: ({ layerId }) => c.rasterizeLiveStrokes(layerId),
  });

  add({
    name: 'replay_strokes',
    title: 'Replay strokes, varied',
    description:
      'Paints recorded strokes again, moved, scaled, rotated, flipped, recoloured, with another brush or on another layer, repeat times (each repeat applies the variation again: a row, a fan, a spiral). Strokes replay exactly (same seed). All of it is one undo step. Returns the new stroke ids, the changed bounds and layer ids.',
    inputSchema: {
      type: 'object',
      properties: {
        strokeIds: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'string', description: 'Stroke id.' }, description: 'Stroke ids from list_strokes.' },
        dx: { type: 'number', description: 'Move right by this many pixels per repeat (default 0).' },
        dy: { type: 'number', description: 'Move down by this many pixels per repeat (default 0).' },
        scale: { type: 'number', exclusiveMinimum: 0, maximum: 20, description: 'Scale per repeat about the origin; brush size scales too (default 1).' },
        rotate: { type: 'number', minimum: -360, maximum: 360, description: 'Rotate per repeat about the origin, degrees clockwise (default 0).' },
        flipX: { type: 'boolean', description: 'Mirror left to right about the origin (default false).' },
        origin: {
          type: 'object',
          description: 'Centre for scale, rotate and flip (default the centre of the strokes).',
          properties: { x: { type: 'number', description: 'Document x.' }, y: { type: 'number', description: 'Document y.' } },
          required: ['x', 'y'],
          additionalProperties: false,
        },
        pressureScale: { type: 'number', minimum: 0, maximum: 4, description: 'Multiply every pressure (default 1).' },
        color: { ...COLOR, description: 'Recolour (default each stroke’s colour).' },
        brushId: { type: 'string', description: 'Replay with this brush from list_brush_presets (default each stroke’s brush).' },
        layerId: { type: 'string', description: 'Paint on this layer (default each stroke’s layer).' },
        repeat: { type: 'integer', minimum: 1, maximum: 100, description: 'How many copies (default 1).' },
      },
      required: ['strokeIds'],
      additionalProperties: false,
    },
    annotations: { title: 'Replay strokes, varied', ...WRITE },
    coordinates: { in: ['origin'], out: ['bounds'] },
    handler: async (a) => {
      const replay = a as Parameters<PaintEditorController['replayStrokes']>[0];
      // Strokes painted with effect paint need it rendered first (unless recoloured).
      if (replay.color === undefined) await c.prepareStrokeEffects(replay.strokeIds, replay);
      return act({ kind: 'replay', replay }, () => c.replayStrokes(replay));
    },
  });

  // --- View, hand, history -------------------------------------------------------

  add({
    name: 'set_view',
    title: 'Rotate, mirror or zoom the view',
    description: 'Changes the view only (the pixels never resample): zoom, rotation and mirroring, as an artist turns the paper or checks the drawing in a mirror. Editor state, not an undo step. Returns the view.',
    inputSchema: {
      type: 'object',
      properties: {
        zoom: { type: 'number', minimum: MIN_ZOOM, maximum: MAX_ZOOM, description: 'Screen pixels per document pixel.' },
        rotation: { type: 'number', minimum: -360, maximum: 360, description: 'Rotation in degrees clockwise.' },
        mirror: { type: 'boolean', description: 'Mirror left to right.' },
        reset: { type: 'boolean', description: 'Back to 100 %, no rotation, no mirror, centred (applied first).' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Rotate, mirror or zoom the view', ...SET },
    handler: ({ reset, ...v }) => {
      if (reset) c.resetView();
      return c.setView(v);
    },
  });

  add({
    name: 'set_hand',
    title: 'Set the drawing hand',
    description: 'Says which hand holds the pen; palm rejection ignores touches on that side of the pen. Editor state, not an undo step. Returns the hand.',
    inputSchema: { type: 'object', properties: { hand: { type: 'string', enum: ['right', 'left'], description: 'right or left.' } }, required: ['hand'], additionalProperties: false },
    annotations: { title: 'Set the drawing hand', ...SET },
    handler: ({ hand }) => ({ hand: c.setHand(hand) }),
  });

  add({
    name: 'undo_paint',
    title: 'Undo',
    description: 'Undoes the last step (a stroke, a fill, a layer or paper change). Returns the label undone (null when there was nothing) and what can be undone and redone next.',
    inputSchema: EMPTY,
    annotations: { title: 'Undo', ...WRITE },
    handler: () => {
      const undone = c.undo();
      const s = c.getState();
      return { undone, nextUndo: s.undoLabel, nextRedo: s.redoLabel };
    },
  });

  add({
    name: 'redo_paint',
    title: 'Redo',
    description: 'Redoes the last undone step. Returns the label redone (null when there was nothing) and what can be undone and redone next.',
    inputSchema: EMPTY,
    annotations: { title: 'Redo', ...WRITE },
    handler: () => {
      const redone = c.redo();
      const s = c.getState();
      return { redone, nextUndo: s.undoLabel, nextRedo: s.redoLabel };
    },
  });

  // --- Output ------------------------------------------------------------------

  add({
    name: 'render_preview',
    title: 'Render a preview',
    description: 'Renders the painting (with its paper unless paper is false), some layers, or one area of the canvas as a PNG whose longest side is at most maxSide. Use rect to look closely at the part you are working on. Changes nothing. Look at it after each block of work.',
    inputSchema: {
      type: 'object',
      properties: {
        maxSide: { type: 'integer', minimum: 16, maximum: 2048, description: 'Longest side in pixels (default 512).' },
        layerIds: { type: 'array', items: { type: 'string', description: 'Layer id.' }, description: 'Only these layers (default all).' },
        paper: { type: 'boolean', description: 'Include the paper (default true).' },
        rect: {
          type: 'object',
          description: 'Only this area, in document pixels inside the canvas (get_canvas_info gives its size). Default the whole canvas.',
          properties: {
            x: { type: 'integer', description: 'Document x of the left edge, in pixels.' },
            y: { type: 'integer', description: 'Document y of the top edge, in pixels.' },
            width: { type: 'integer', minimum: 1, description: 'Width in pixels.' },
            height: { type: 'integer', minimum: 1, description: 'Height in pixels.' },
          },
          required: ['x', 'y', 'width', 'height'],
          additionalProperties: false,
        },
      },
      additionalProperties: false,
    },
    annotations: { title: 'Render a preview', ...READ },
    coordinates: { in: ['rect'] },
    handler: ({ maxSide, layerIds, paper, rect }) => {
      if (layerIds) for (const id of layerIds) if (!c.getLayer(id)) throw new Error(`Unknown layer "${id}". Call list_layers for the ids.`);
      const p = c.previewPngBase64({ maxSide: maxSide ?? 512, layerIds, paper, rect });
      return { content: [{ type: 'image', data: p.data, mimeType: 'image/png' }, { type: 'text', text: `Preview ${p.width}×${p.height}` }] };
    },
  });

  add({
    name: 'export_image',
    title: 'Export the painting',
    description: 'Exports the painting as PNG, JPEG or WebP (base64). JPEG always includes the paper; JPEG and WebP need a browser canvas. With time, live effect paint is drawn at that moment (get_effect_playback / set_effect_playback). Changes nothing. Returns the data, its MIME type and size.',
    inputSchema: {
      type: 'object',
      properties: {
        format: { type: 'string', enum: ['image/png', 'image/jpeg', 'image/webp'], description: 'File type (default image/png).' },
        quality: { type: 'number', minimum: 0, maximum: 1, description: 'JPEG / WebP quality 0..1 (default 0.92).' },
        scale: { type: 'number', exclusiveMinimum: 0, maximum: 1, description: 'Shrink by this factor (default 1).' },
        paper: { type: 'boolean', description: 'Include the paper (default true).' },
        time: TIME,
      },
      additionalProperties: false,
    },
    annotations: { title: 'Export the painting', ...READ },
    handler: async ({ format, quality, scale, paper, time }) => {
      const run = () => c.exportImage({ format, quality, scale, paper });
      const bytes = time === undefined ? await run() : await c.withEffectTime(time, run);
      return { mimeType: format ?? 'image/png', bytes: bytes.length, data: bytesToBase64(bytes) };
    },
  });

  add({
    name: 'export_psd',
    title: 'Export as PSD',
    description:
      'Writes the painting as an 8-bit RGB PSD (PSB above 30000 px) through the shared PSD writer: every layer and group with its opacity, blend, mask and locks, the paper as a locked "Paper" pixel layer at the bottom, and the composite as the merged image. Changes nothing. Returns the file as base64, its size, whether it is a PSB, and warnings (pigment and painterly blend modes have no PSD equivalent: they are written as the nearest standard mode, see list_blend_modes).',
    inputSchema: { type: 'object', properties: { time: TIME }, additionalProperties: false },
    annotations: { title: 'Export as PSD', ...READ },
    handler: async ({ time }) => {
      const r = time === undefined ? c.exportPsd() : await c.withEffectTime(time, () => c.exportPsd());
      return { data: bytesToBase64(r.bytes), bytes: r.bytes.length, psb: r.psb, warnings: r.warnings };
    },
  });

  tools.push(...createPaintGuideTools(c));
  tools.push(...createPaintWetTools(c));
  tools.push(...createPaintThickTools(c, { origin: options.origin }));
  tools.push(...createFerroTools(c));
  tools.push(...createPortalTools(c));
  tools.push(...createEchoTools(c));
  tools.push(...createGravityTools(c));
  tools.push(...createUndeadTools(c));
  tools.push(...createShyTools(c));
  tools.push(...createImagePaintTools(c));
  tools.push(...createInfectionTools(c));
  tools.push(...createElasticTools(c));
  tools.push(...createColourshiftTools());
  tools.push(...createTimeMachineTools(c));
  tools.push(...createCultureTools(c));
  tools.push(...createPaintReplayTools(c));
  tools.push(...createPaintEvolutionTools(c));
  tools.push(...createPaintStickerTools(c));
  tools.push(...createMutationTools(c, { director: options.director, actor: options.actor }));
  tools.push(...createPigmentTools());
  // The sticker library (the editor's own stamps unless the host set one): refs for sticker brushes and add_stickers.
  tools.push(...createStickerTools({ provider: () => c.stickersProvider }));
  // Layer styles: the image editor's tools, schemas and defaults on paint layers (no global light of its own).
  tools.push(
    ...createLayerEffectTools(
      {
        requireLayer: (id) => void c.getLayerEffects(id),
        getLayerEffects: (id) => c.getLayerEffects(id),
        addLayerEffect: (id, kind, settings, index) => c.addLayerEffect(id, kind, settings, index),
        updateLayerEffect: (id, effectId, changes) => c.updateLayerEffect(id, effectId, changes),
        removeLayerEffect: (id, effectId) => c.removeLayerEffect(id, effectId),
        setLayerEffectsEnabled: (id, enabled, scale) => c.setLayerEffectsEnabled(id, enabled, scale),
      },
      { layers: 'a pixel, stroke, sticker or group layer', error: (m) => new PaintEditorError(m) }
    )
  );

  const exclude = new Set(options.exclude ?? []);
  const description = 'Natural-media painting: paper and grain, dry and wet brushes, the brush library, strokes as data, pigment mixing, stencils, guides, layers and export.';
  return withPaintPlayback({
    id: options.id ?? 'paint-editor',
    namespace: options.namespace,
    title: 'Paint editor',
    description: options.origin ? `${description} It is a layer of a larger canvas: every position is in canvas coordinates.` : description,
    skill: 'pixerate-paint-editor',
    tools: tools.filter((t) => !exclude.has(t.name)).map((t) => hostTool(imageTool(t, options), options)),
  }, { director: !!options.director, surface: options.playbackSurface });
}

/** A PNG given inline: a data URL, or base64 that starts with the PNG signature. */
const INLINE_PNG = /^(data:|iVBORw0KGgo)/i;

/**
 * Lets a tool's image argument (`tool.image`) take a reference the host's `resolveImage` loads,
 * passing the pixels on as `pixels`. PNGs given inline go through unchanged (and synchronously).
 */
function imageTool({ image: arg, ...tool }: PaintAgentTool, { resolveImage, imageReferences }: PaintEditorToolProviderOptions): PaintAgentTool {
  if (!arg || !resolveImage) return tool;
  const schema = tool.inputSchema as { properties?: Record<string, Record<string, unknown>> };
  const param = schema.properties?.[arg];
  const inputSchema = param
    ? {
        ...schema,
        properties: {
          ...schema.properties,
          [arg]: { ...param, description: `The image: a PNG (base64 or a data:image/png URL), or ${imageReferences ?? 'an image URL'} (loaded at up to ${PAINT_IMAGE_MAX_PIXELS / (1024 * 1024)} megapixels).` },
        },
      }
    : tool.inputSchema;
  return {
    ...tool,
    inputSchema: inputSchema as AgentTool['inputSchema'],
    handler: (args, context) => {
      const value = (args as Record<string, unknown>)[arg];
      if (typeof value !== 'string' || INLINE_PNG.test(value.trim())) return tool.handler(args, context);
      const ref = value.trim();
      return (async () => {
        let resolved: PaintResolvedImage | null | undefined;
        try {
          resolved = await resolveImage(ref, { maxPixels: PAINT_IMAGE_MAX_PIXELS });
        } catch (e) {
          throw new PaintEditorError(`The image "${ref}" could not be loaded: ${e instanceof Error ? e.message : String(e)}`);
        }
        const { [arg]: _ref, ...rest } = args as Record<string, unknown>;
        if (resolved && 'image' in resolved && resolved.image) {
          const { width, height, data } = resolved.image;
          return tool.handler({ ...rest, pixels: { width, height, data: new Uint8ClampedArray(data) } }, context);
        }
        if (resolved && 'png' in resolved && resolved.png) {
          const png = typeof resolved.png === 'string' ? resolved.png : bytesToBase64(resolved.png);
          return tool.handler({ ...rest, [arg]: png }, context);
        }
        throw new PaintEditorError(`There is no image "${ref}".`);
      })();
    },
  };
}

/** Applies `origin` (positions in and out, host wording) and `onChange` to one tool. */
function hostTool({ coordinates, ...tool }: PaintAgentTool, { origin, onChange }: PaintEditorToolProviderOptions): AgentTool {
  if (!origin && !onChange) return tool;
  const write = !tool.annotations?.readOnlyHint;
  const done = (result: unknown) => {
    if (write) onChange?.({ tool: tool.name });
    return origin && coordinates?.out ? fromDocument(result, coordinates.out, origin) : result;
  };
  return {
    ...tool,
    ...(origin ? { description: hostedText(tool.description ?? ''), inputSchema: hostedSchema(tool.inputSchema) } : {}),
    handler: (args, context) => {
      const r = tool.handler(origin && coordinates?.in ? toDocument(args, coordinates.in, origin) : args, context);
      return r instanceof Promise ? r.then(done) : done(r);
    },
  };
}

/** A stroke as tools return it: its points (or how many), bounds and whether it is live (editable). */
function strokeSummary(s: RecordedStroke, withPoints: boolean, live: boolean) {
  const xs = s.points.map((p) => p.x);
  const ys = s.points.map((p) => p.y);
  const pad = s.brush.tip.size / 2;
  return {
    id: s.id,
    layerId: s.layerId,
    brushId: s.brush.id,
    brushName: s.brush.name,
    color: s.color,
    points: withPoints ? s.points : s.points.length,
    seed: s.seed,
    copies: s.copies?.length ?? 0,
    portalExits: s.portalExits?.length ?? 0,
    live,
    bounds: { x: Math.floor(Math.min(...xs) - pad), y: Math.floor(Math.min(...ys) - pad), width: Math.ceil(Math.max(...xs) - Math.min(...xs) + 2 * pad), height: Math.ceil(Math.max(...ys) - Math.min(...ys) + 2 * pad) },
  };
}
