/**
 * The paint editor as language-neutral contracts (`@pixerate/conformance` `domains/paint`), so
 * another implementation (the Swift port) offers the same tools, keys, controls and documents:
 * the agent tools of every paint provider, the keyboard commands, the UI tables React and Svelte
 * render, and a JSON Schema of a saved painting. `scripts/export-contracts.mjs` writes them; a
 * core test fails when the committed files differ from what this returns.
 *
 * Everything here is data from this module's own tables and providers; nothing depends on the
 * package version, so a release does not change the files.
 */

import type { EffectProvider } from '../effects/types';
import { BRUSH_OPTION_CONTROLS } from '../image-editor/layers/paint-ui';
import { createEditorDocumentStore, type EditorDocumentStore } from '../persistence/documentStore';
import { createDocumentToolProvider } from '../persistence/documentTools';
import { createMemoryStorage } from '../persistence/storage';
import { EDITOR_DOCUMENT_FORMAT, toEditorDocumentFile } from '../persistence/editorDocument';
import { defaultLayerEffect, LAYER_EFFECT_KINDS } from '../raster/effects/model';
import { LAYER_EFFECT_MENU, layerEffectControls } from '../raster/effects/ui';
import type { ConformanceHost } from '../tools/conformance';
import { ToolRegistry, type AgentToolProvider } from '../tools/registry';
import type { JsonSchema } from '../tools/schema';
import { createPaintBrushLibraryToolProvider } from './brush-library-tools';
import { PAINT_GROUPINGS } from './brush-model';
import { MAX_SURFACE_ID, MAX_SURFACE_NAME, MAX_SURFACE_TIER, SURFACE_FAMILIES, SURFACE_GROUPINGS } from './surface';
import { BRUSH_SPECIALTIES } from '../brushes/specialty';
import { createPaintProposalToolProvider } from './collaboration-tools';
import { createPaintProposals } from './collaboration';
import { PaintEditorController, type PaintEditorOptions } from './controller';
import { createPaintEditorDocument } from './editorDocument';
import { createPaintEffectsToolProvider } from './effect-tools';
import { createPaintEffectAuthoringToolProvider } from './effect-authoring-tools';
import { PAINT_FORMAT, PAINT_SCHEMA_VERSION } from './serialize';
import { createPaintEditorToolProvider } from './tools';
import { PaintDirector, PaintPresence } from './presence';
import { createInstantPresenceClock } from '../tools/presence';
import { createPaintStyleToolProvider, paintStyleDomain, type PaintStyleProfile } from './style';
import { brushStyleDomain, createBrushStyleToolProvider, type BrushStyleProfile } from '../brushes/style';
import { createStyleResolver, memoryStyleStore } from '../tools/style';
import { combineStickerProviders } from '../stickers/combine';
import { editorStickers } from '../stickers/editor';
import { createFakeStickerProvider } from '../stickers/fake';
import type { StickerProvider } from '../stickers/types';
import {
  AGE_SLIDERS,
  ANTIMATTER_SLIDERS,
  BLEND_MENU_GROUPS,
  CULTURE_SLIDERS,
  DOT_ROTATION_LABELS,
  DOT_TEXTURE_ORDER_LABELS,
  GHOST_SLIDERS,
  IMPASTO_TOOL_LABELS,
  INVERT_MODE_LABELS,
  LIGHT_SLIDERS,
  LIVE_PATTERN_LABELS,
  LIVE_PATTERN_SLIDERS,
  MUTATION_SLIDERS,
  PAD_SAMPLE_SIZES,
  PAINT_SHORTCUTS,
  PAINT_TOOLS,
  PAPER_SLIDERS,
  SURFACE_SLIDERS,
  PATH_STROKE_TAPERS,
  PARTICLE_KIND_LABELS,
  PARTICLE_RENDER_LABELS,
  RIBBON_PAIR_LABELS,
  STAMP_LABELS,
  IMAGE_PAINT_FIT_LABELS,
  STICKER_SLIDERS,
  STROKE_SLIDERS,
  UV_LIGHT_SLIDERS,
  ROOM_LIGHT_SLIDERS,
  VIEW_TILT_SLIDERS,
  VORTEX_DIRECTION_LABELS,
  VORTEX_SLIDERS,
  RIPPLE_SLIDERS,
  MAGNET_SLIDERS,
  WET_GPU_OPTIONS,
  WET_MEDIUM_LABELS,
  WET_PARAM_SLIDERS,
  WET_SPEED_SLIDER,
  WET_TILT_SLIDERS,
  WET_TOOL_LABELS,
} from './ui';

/** Bumped when a contract file changes shape (not when its data changes). */
export const PAINT_CONTRACT_FORMAT_VERSION = 1;

const POINT: JsonSchema = { type: 'object', properties: { x: { type: 'number', description: 'Document x in pixels.' }, y: { type: 'number', description: 'Document y in pixels.' } }, required: ['x', 'y'] };

/**
 * JSON Schema of a saved painting: the `pixerate.editor-document` envelope of kind `paint`
 * around a `pixerate-paint` document (`createPaintEditorDocument`). Fields readers do not know
 * are kept and written back, so objects stay open; layers are the image editor's serialized
 * layers, and every stroke's brush is a facet brush (`brush.schema.json` of the brushes domain).
 */
export const PAINT_DOCUMENT_JSON_SCHEMA: JsonSchema = {
  type: 'object',
  description: 'A saved painting, as the paint editor\'s save tools and autosave write it.',
  properties: {
    format: { type: 'string', const: EDITOR_DOCUMENT_FORMAT, description: `Always "${EDITOR_DOCUMENT_FORMAT}".` },
    kind: { type: 'string', const: 'paint', description: 'Always "paint".' },
    formatVersion: { type: 'integer', minimum: 1, description: 'Version of the envelope for this kind; readers migrate older ones.' },
    name: { type: 'string', description: 'Display name, when it has one.' },
    document: {
      type: 'object',
      description: 'The painting (`SerializedPaintDocument`).',
      properties: {
        format: { type: 'string', const: PAINT_FORMAT, description: `Always "${PAINT_FORMAT}".` },
        version: { type: 'integer', minimum: 1, maximum: PAINT_SCHEMA_VERSION, description: `Painting version (${PAINT_SCHEMA_VERSION}; version 1 strokes hold flat engine brushes and are migrated).` },
        width: { type: 'integer', minimum: 1, description: 'Canvas width in pixels.' },
        height: { type: 'integer', minimum: 1, description: 'Canvas height in pixels.' },
        dpi: { type: 'number', exclusiveMinimum: 0, description: 'Pixels per inch.' },
        paper: {
          type: 'object',
          description: 'The paper settings; the paper is regenerated from them, never stored as pixels.',
          properties: {
            preset: { type: 'string', description: 'The paper preset it started from (custom when none).' },
            name: { type: 'string', description: 'Display name.' },
            pattern: { type: 'string', description: 'Grain pattern id.' },
            seed: { type: 'number', description: 'Grain seed.' },
            color: { type: 'string', description: 'Paper colour #rrggbb.' },
            scale: { type: 'number', description: 'Grain scale (0.25 to 8).' },
            depth: { type: 'number', minimum: 0, maximum: 1, description: 'Grain depth for dry media.' },
            regions: {
              type: 'array',
              maxItems: 4,
              description: 'Paper regions, in order: generated patterns (patches, bands, speckle) where the sheet has its own absorption, permeability, roughness, grain depth or colour. Missing: none.',
              items: {
                type: 'object',
                properties: {
                  pattern: { type: 'string', enum: ['patches', 'bands', 'speckle'], description: 'Pattern.' },
                  seed: { type: 'number', description: 'Pattern seed.' },
                  scale: { type: 'number', description: 'Feature size in document pixels (8 to 4096).' },
                  coverage: { type: 'number', minimum: 0, maximum: 1, description: 'About how much of the sheet it covers.' },
                  softness: { type: 'number', minimum: 0, maximum: 1, description: 'Edge softness.' },
                  angle: { type: 'number', description: 'Bands: stroke direction in degrees.' },
                  absorption: { type: 'number', minimum: 0, maximum: 1, description: 'Absorption inside the region.' },
                  permeability: { type: 'number', minimum: 0, maximum: 1, description: 'Permeability inside the region.' },
                  roughness: { type: 'number', minimum: 0, maximum: 1, description: 'Roughness inside the region.' },
                  depth: { type: 'number', minimum: 0, maximum: 1, description: 'Grain depth inside the region.' },
                  color: { type: 'string', description: 'Paper colour inside the region #rrggbb.' },
                },
                required: ['pattern', 'seed', 'scale', 'coverage', 'softness', 'angle'],
              },
            },
          },
          required: ['preset', 'pattern', 'seed', 'color'],
        },
        surface: {
          type: 'object',
          description: 'What the painting is on (missing: the paper alone). Its ground is `paper`; keys beyond these are rule settings, kept as read.',
          properties: {
            id: { type: 'string', minLength: 1, maxLength: MAX_SURFACE_ID, description: 'Surface id (`SURFACE_LIBRARY`, or a host\'s own).' },
            name: { type: 'string', maxLength: MAX_SURFACE_NAME, description: 'Display name.' },
            family: { type: 'string', enum: [...SURFACE_FAMILIES], description: 'grounded, field, rule or time.' },
            tier: { type: 'integer', minimum: 1, maximum: MAX_SURFACE_TIER, description: '1 (ordinary) .. 4 (strange).' },
          },
          required: ['id'],
        },
        layers: {
          type: 'array',
          description: 'Bottom to top: the image editor\'s serialized layers (pixel layers keep their pixels in `assets`).',
          items: { type: 'object', properties: { id: { type: 'string', description: 'Layer id.' }, name: { type: 'string', description: 'Layer name.' }, type: { type: 'string', description: 'pixel, group, …' } }, required: ['id', 'type'] },
        },
        assets: { type: 'object', additionalProperties: { type: 'string' }, description: 'Asset id → PNG data URL or an external reference.' },
        activeLayerId: { type: ['string', 'null'], description: 'The active layer.' },
        strokes: {
          type: 'array',
          description: 'Recorded strokes, oldest first (missing when saved without them).',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Stroke id.' },
              layerId: { type: 'string', description: 'The layer it painted on.' },
              color: { type: 'string', description: 'The paint colour as recorded at stroke start.' },
              seed: { type: 'number', description: 'Seed of its jitter and grain, so a replay is exact.' },
              points: { type: 'array', items: POINT, description: 'The samples, with pressure, tilt and time when recorded.' },
              brush: { $ref: '../brushes/brush.schema.json', description: 'The facet brush it painted with.' } as JsonSchema,
            },
            required: ['id', 'layerId', 'points', 'brush'],
          },
        },
        ferro: { type: 'object', additionalProperties: { type: 'string' }, description: 'Layer id → asset id of its liquid ferrofluid map.' },
        ferroSettings: {
          type: 'object',
          additionalProperties: {
            type: 'object',
            properties: {
              wavelength: { type: 'number', description: 'Rosensweig spike spacing in pixels.' },
              threshold: { type: 'number', description: 'Critical magnetic field threshold.' },
            },
          },
          description: 'Layer id → ferrofluid spike settings.',
        },
        magnets: {
          type: 'array',
          description: 'Magnets on the canvas that pull liquid ferrofluid into spikes.',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', description: 'Magnet id.' },
              x: { type: 'number', description: 'Document x in pixels.' },
              y: { type: 'number', description: 'Document y in pixels.' },
              strength: { type: 'number', minimum: -1, maximum: 1, description: 'Magnet dipole strength (-1..1).' },
              radius: { type: 'number', minimum: 4, maximum: 512, description: 'Magnet field falloff radius in pixels.' },
            },
            required: ['id', 'x', 'y', 'strength', 'radius'],
          },
        },
        fluor: {
          type: 'object',
          description: 'Per-layer UV-fluorescent ink channels (layerId → bounds + PNG data URL).',
          additionalProperties: { type: 'object' },
        },
        thermo: {
          type: 'object',
          description: 'Per-layer thermochromic ink channels (layerId → bounds + PNG data URL).',
          additionalProperties: { type: 'object' },
        },
        chroma: {
          type: 'object',
          description: 'Per-layer photochromic and hydrochromic ink channels (layerId → bounds + PNG data URL).',
          additionalProperties: { type: 'object' },
        },
        heat: {
          type: 'object',
          description: 'Coarse document heat field (width, height, png) when the canvas is warm.',
          properties: {
            width: { type: 'integer', minimum: 1, description: 'Heat grid width in cells (1/4 canvas resolution).' },
            height: { type: 'integer', minimum: 1, description: 'Heat grid height in cells (1/4 canvas resolution).' },
            png: { type: 'string', description: 'Heat grid encoded as an RGBA PNG data URL.' },
          },
          required: ['width', 'height', 'png'],
        },
        uvLight: {
          type: 'object',
          description: 'Virtual UV blacklight settings when non-default.',
          properties: {
            on: { type: 'boolean', description: 'Whether the UV blacklight is switched on.' },
            strength: { type: 'number', minimum: 0, maximum: 2, description: 'UV emission and spill strength (0..2).' },
            ambient: { type: 'number', minimum: 0, maximum: 1, description: 'Remaining daylight ambient level (0..1).' },
          },
        },
        age: {
          type: 'object',
          description: 'Painting time-machine ageing preview settings when non-default.',
          properties: {
            years: { type: 'number', minimum: 0, maximum: 500, description: 'Simulated age in years (0..500; 0 = fresh paint).' },
            varnish: { type: 'number', minimum: 0, maximum: 1, description: 'Yellowed varnish absorption strength (0..1).' },
            cracks: { type: 'number', minimum: 0, maximum: 1, description: 'Voronoi / stress craquelure crack network strength (0..1).' },
            fading: { type: 'number', minimum: 0, maximum: 1, description: 'Pigment lightfastness fading strength by hue (0..1).' },
            dust: { type: 'number', minimum: 0, maximum: 1, description: 'Low-frequency surface dust grain strength (0..1).' },
            seed: { type: 'integer', minimum: 0, description: 'Deterministic seed for craquelure and dust.' },
          },
        },
        cultures: {
          type: 'object',
          description: 'Living and extinct biopaint (`culture`) colonies per layer, plus offline growth options.',
          properties: {
            layers: {
              type: 'object',
              description: 'Layer id → serialized `LayerCultureJSON` (tick, nextId, tips, segmentsTotal, status, occupancy).',
              additionalProperties: { type: 'object' },
            },
            growWhileClosed: { type: 'boolean', description: 'Whether living colonies catch up elapsed growth when reopened.' },
            lastGrownAt: { type: 'number', description: 'Timestamp in milliseconds when the document was saved with living colonies.' },
          },
        },
      },
      required: ['format', 'version', 'width', 'height', 'dpi', 'paper', 'layers', 'assets', 'activeLayerId'],
    },
  },
  required: ['format', 'kind', 'formatVersion', 'document'],
};

/** A provider's tools as an MCP tool list (name, title, description, inputSchema, annotations). */
function toolList(provider: AgentToolProvider) {
  const tools = typeof provider.tools === 'function' ? provider.tools() : provider.tools;
  return {
    id: provider.id,
    title: provider.title,
    ...(provider.skill ? { skill: provider.skill } : {}),
    tools: tools.map((t) => ({ name: t.name, title: t.title, description: t.description, inputSchema: t.inputSchema, annotations: t.annotations })),
  };
}

/** The UI tables React and Svelte render, as plain data. */
function uiTables() {
  return {
    tools: PAINT_TOOLS,
    brushOptions: BRUSH_OPTION_CONTROLS,
    blendMenu: BLEND_MENU_GROUPS,
    layerEffects: LAYER_EFFECT_MENU.map(({ kind, label }) => ({ kind, label, controls: layerEffectControls(defaultLayerEffect(kind, kind)) })),
    sliders: { paper: PAPER_SLIDERS, wet: WET_PARAM_SLIDERS, wetTilt: WET_TILT_SLIDERS, wetSpeed: WET_SPEED_SLIDER, light: LIGHT_SLIDERS, uvLight: UV_LIGHT_SLIDERS, roomLight: ROOM_LIGHT_SLIDERS, age: AGE_SLIDERS, viewTilt: VIEW_TILT_SLIDERS, ghost: GHOST_SLIDERS, mutation: MUTATION_SLIDERS, vortex: VORTEX_SLIDERS, ripple: RIPPLE_SLIDERS, culture: CULTURE_SLIDERS, livePatterns: LIVE_PATTERN_SLIDERS, stroke: STROKE_SLIDERS, sticker: STICKER_SLIDERS, magnet: MAGNET_SLIDERS, antimatter: ANTIMATTER_SLIDERS, surface: SURFACE_SLIDERS },
    pathStrokeTapers: PATH_STROKE_TAPERS,
    padSampleSizes: PAD_SAMPLE_SIZES,
    wetGpu: WET_GPU_OPTIONS,
    paintGroupings: PAINT_GROUPINGS,
    surfaceGroupings: SURFACE_GROUPINGS,
    specialties: BRUSH_SPECIALTIES,
    labels: {
      wetTools: WET_TOOL_LABELS,
      wetMedia: WET_MEDIUM_LABELS,
      vortexDirections: VORTEX_DIRECTION_LABELS,
      livePatterns: LIVE_PATTERN_LABELS,
      impastoTools: IMPASTO_TOOL_LABELS,
      particleKinds: PARTICLE_KIND_LABELS,
      particleRenders: PARTICLE_RENDER_LABELS,
      ribbonPairs: RIBBON_PAIR_LABELS,
      dotTextureOrders: DOT_TEXTURE_ORDER_LABELS,
      dotRotations: DOT_ROTATION_LABELS,
      invertModes: INVERT_MODE_LABELS,
      stamps: STAMP_LABELS,
      imagePaintFits: IMAGE_PAINT_FIT_LABELS,
    },
  };
}

/**
 * Every paint contract file, by its path under `domains/paint/` (plain JSON values). `effects`
 * is the effect provider the effect tools are listed with (their list needs one; the export uses
 * the fake provider, so the files do not depend on a catalogue).
 */
export function paintContracts(options: { effects: EffectProvider }): Record<string, unknown> {
  const controller = new PaintEditorController({ width: 64, height: 64 });
  controller.setEffectsProvider(options.effects);
  const document = createPaintEditorDocument(controller);
  const providers = [
    createPaintEditorToolProvider(controller),
    createPaintEffectsToolProvider(controller),
    createPaintEffectAuthoringToolProvider(controller),
    createPaintBrushLibraryToolProvider(controller),
    createPaintProposalToolProvider(createPaintProposals({ controller })),
    ...paintStyleProviders(controller, paintStyleResolver({})),
    paintDocumentToolProvider(document, paintDocumentStore()),
  ].map(toolList);
  const files: Record<string, unknown> = {
    'document.schema.json': { $schema: 'https://json-schema.org/draft/2020-12/schema', $id: 'document.schema.json', ...PAINT_DOCUMENT_JSON_SCHEMA },
    'tools.json': { providers },
    'commands.json': PAINT_SHORTCUTS.map((s) => ({ ...s, params: { type: 'object', properties: {}, additionalProperties: false } })),
    'ui.json': uiTables(),
  };
  files['manifest.json'] = {
    domain: 'paint',
    formatVersion: PAINT_CONTRACT_FORMAT_VERSION,
    document: { kind: document.kind, formatVersion: document.formatVersion, format: PAINT_FORMAT, version: PAINT_SCHEMA_VERSION },
    counts: { providers: providers.length, tools: providers.reduce((n, p) => n + p.tools.length, 0), commands: PAINT_SHORTCUTS.length, layerEffects: LAYER_EFFECT_KINDS.length },
    files: Object.keys(files).sort(),
  };
  return files;
}

/**
 * `get_paint_document` / `load_paint_document` over a paint editor document: bare names, and no
 * `undo_paint` / `redo_paint` of its own (the editor provider has them). With the host's document
 * store (as the demo's paint tab passes it), also `save_paint_document`,
 * `list_saved_paint_documents`, `open_saved_paint_document` and, as the store's storage lists
 * its keys, `find_unreferenced_paint_assets` / `delete_unreferenced_paint_assets`.
 */
function paintDocumentToolProvider(document: ReturnType<typeof createPaintEditorDocument>, store: EditorDocumentStore): AgentToolProvider {
  return createDocumentToolProvider(document, { namespace: '', history: false, skill: 'pixerate-paint-editor', store });
}

/**
 * The document store of a paint host: memory storage (which lists its keys) and a clock that
 * starts at 2026-01-01T00:00:00.000Z and moves one minute per save, so `savedAt` is the same in
 * every implementation.
 */
function paintDocumentStore(): EditorDocumentStore {
  let saves = 0;
  return createEditorDocumentStore({ storage: createMemoryStorage(), now: () => Date.UTC(2026, 0, 1) + 60_000 * saves++ });
}

/** A house-style check list: check ids, or `{ id, ...options }`. */
type StyleChecks = { checks?: ReadonlyArray<string | Record<string, unknown>> };

/**
 * The house-style setup of a paint scenario (#791): one `house` skill in an `org` layer, made
 * whenever any of these is given (all are optional).
 */
export interface PaintStyleSetup {
  /** The skill's `paint-editor.json`, for `check_paint_style` / `fix_paint_style`. */
  style?: PaintStyleProfile & StyleChecks;
  /** The skill's `brushes.json`, for `check_brush_style`. */
  brushStyle?: BrushStyleProfile & StyleChecks;
  /** The skill's `brand.json`: both profiles are derived from it (its palette) and its checks run too. */
  brand?: Record<string, unknown>;
  /** The painting is read-only for the house-style tools: `fix_paint_style` is not listed (a string is the reason). */
  readOnly?: boolean | string;
}

/** The style resolver of a paint host: the paint and brush domains over one `org` layer. */
function paintStyleResolver(setup: PaintStyleSetup) {
  const files: Record<string, string> =
    setup.style || setup.brushStyle || setup.brand
      ? {
          'house/SKILL.md': '---\nname: house\ndescription: House painting style.\n---\nFollow the house painting style.',
          ...(setup.style ? { 'house/paint-editor.json': JSON.stringify(setup.style) } : {}),
          ...(setup.brushStyle ? { 'house/brushes.json': JSON.stringify(setup.brushStyle) } : {}),
          ...(setup.brand ? { 'house/brand.json': JSON.stringify(setup.brand) } : {}),
        }
      : {};
  return createStyleResolver({ layers: [{ id: 'org', store: memoryStyleStore(files) }], domains: [paintStyleDomain, brushStyleDomain] });
}

/** `check_paint_style` / `fix_paint_style` and `check_brush_style` (on the controller's brush library). */
function paintStyleProviders(controller: PaintEditorController, styles: ReturnType<typeof paintStyleResolver>, readOnly?: boolean | string): AgentToolProvider[] {
  return [createPaintStyleToolProvider(controller, styles, { readOnly }), createBrushStyleToolProvider(controller.brushLibrary, styles)];
}

/**
 * Ids this core makes from the clock, which another implementation makes its own way: layers
 * (`pl…`), layer styles (`fx_…_…`) and image editor layers (`<prefix>_…_…`). Ids from counters
 * (`s1`, `st1`, `ref1`, `pad1`, `paint-proposal-1`) are part of the contract.
 */
const GENERATED_ID = /^(pl[0-9a-z]{9,}|[a-z]+_[0-9a-z]{8,}_[0-9a-z]+)$/;

/**
 * A fresh paint editor for replaying a conformance scenario (`domains/paint/fixtures`): every paint
 * tool provider in one registry that validates arguments (the document tools over a memory
 * document store of the host's own, `paintDocumentStore`), the saved document (the
 * `pixerate.editor-document` envelope) and the composited pixels. `setup` is the scenario's
 * editor options, such as `{ width, height }`, where `stickers: "fake"` is the editor's stickers with
 * the fake sticker library (`createFakeStickerProvider`, which has an animated sticker); `effects` is
 * the effect provider the effect tools use. `effectPaintHints: true` in a scenario's setup means the
 * caller passes the fake provider with paint hints (`createFakeEffectProvider({ paintHints: true })`).
 * `director: true` acts the directed tools (strokes, fills, replays) out through a `PaintDirector`
 * on an instant clock (#1120), so a scenario checks that playback paints what the tools paint at once.
 */
export function createPaintConformanceHost(raw: Omit<PaintEditorOptions, 'stickers'> & PaintStyleSetup & { stickers?: StickerProvider | 'fake'; effectPaintHints?: boolean; director?: boolean }, options: { effects: EffectProvider }): ConformanceHost {
  // effectPaintHints asks the caller for the fake provider with paint hints; the house style,
  // readOnly and director are the host's. The editor takes none of them.
  const { effectPaintHints: _hints, style, brushStyle, brand, readOnly, director: directed, ...setup } = raw;
  const stickers = setup.stickers === 'fake' ? combineStickerProviders([editorStickers(), createFakeStickerProvider()]) : setup.stickers;
  // The TypeScript wet kernel on one thread is the reference; WebAssembly and the GPU load late.
  // Authored effects' live frames stay on the CPU too (no WebGL2 frames in recorded results).
  const controller = new PaintEditorController({ ...setup, stickers, wet: { kernel: 'typescript', threads: 0, gpu: 'off', ...setup.wet }, authoredEffectsGPU: false, thickLightingGPU: false });
  controller.setEffectsProvider(options.effects);
  const registry = new ToolRegistry({ validateArguments: true });
  const director = directed ? new PaintDirector(controller, new PaintPresence(), { clock: createInstantPresenceClock(), linger: 0 }) : undefined;
  registry.register(createPaintEditorToolProvider(controller, { director }));
  registry.register(createPaintEffectsToolProvider(controller));
  registry.register(createPaintEffectAuthoringToolProvider(controller));
  registry.register(createPaintBrushLibraryToolProvider(controller));
  registry.register(createPaintProposalToolProvider(createPaintProposals({ controller })));
  for (const p of paintStyleProviders(controller, paintStyleResolver({ style, brushStyle, brand }), readOnly)) registry.register(p);
  registry.register(paintDocumentToolProvider(createPaintEditorDocument(controller), paintDocumentStore()));
  return {
    callTool: (name, args) => registry.callTool(name, args),
    document: () => toEditorDocumentFile(createPaintEditorDocument(controller)),
    save: () => controller.toJSON(),
    load: (document) => controller.loadJSON(document),
    pixels: ({ paper }) => controller.compositePixels({ paper }),
    isGeneratedId: (value) => GENERATED_ID.test(value),
    dispose: () => controller.dispose(),
  };
}
