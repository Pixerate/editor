/**
 * `@pixerate/editor/paint-editor`: a natural-media paint editor (in the spirit of Corel Painter
 * and Rebelle), separate from the image editor but built on the same engine: the shared raster
 * layer stack and compositor (`@pixerate/editor/raster`) and the shared brush engine, Mixer Brush
 * and pigment mixing (`@pixerate/editor/paint`). Paper with generated grain, grain-responsive dry
 * media, pen input, a brush library, strokes as data, save / load / export and the agent tools.
 * No DOM and no framework imports (pointer handling lives in the bindings).
 */

export * from './noise';
export * from './paper';
export * from './surface';
export * from './ground-memory';
export * from './ground-life';
export * from './surface-rules';
export * from './surface-deposit';
export * from './portals';
export { createPortalTools } from './portal-tools';
export * from './document';
export * from './brushes';
export * from './engine';
export * from './dab-stroke';
export * from './antimatter';
export * from './layer-inks';
export * from './ripple';
export * from './stroke';
export * from './erase-gesture';
export * from './strokes';
export * from './render';
export * from './serialize';
export * from './view';
export * from './input';
export * from './encode';
export * from './thumbnails';
export * from './guides';
export * from './color';
export * from './mixing-pad';
export * from './controller';
export * from './presence';
export * from './tools';
export { createPaintBrushLibraryToolProvider, paintBrushPreviewRenderer, type PaintBrushLibraryToolProviderOptions, type PaintBrushPreviewOptions } from './brush-library-tools';
export { BrushSourceArtCache, engineBrushSourceIds } from './brush-source-art';
export { TipGrain, type TipGrainDab } from './tip-grain';
export type { PaintAgentTool, PaintOrigin, PaintToolCoordinates } from './hosted';
export * from './ui';
export { BLEND_MODES, PAINTERLY_BLEND_MODES, isBlendMode, isPainterlyBlendMode, standardBlendMode, type BlendMode, type BlendModeInfo } from '../raster/blend';
export * from './wet';
export * from './vortex';
export * from './wet-tools';
export * from './thick';
export * from './lighting-gpu';
export { MAX_LIGHT_EMITTERS, extractLightEmitters, lightEmittersKey, type LightEmitter, type LightEmitterLayerInput } from './light';
export * from './reflection';
export { PUFF_STYLES, type PuffStyle } from './brush-model';
export { bakeInstantPuff, bakePuff, PUFF_MARSHMALLOW_GLOSS, puffFoamAt, puffLobeAt, puffMarshmallowAt, puffSmax, puffThresholdByte, puffThresholdOf } from './puff';
export { MAX_WAX_PASSES, meltWax, waxBytes, waxDripBead, waxDripLane, waxMeltOf, waxRunFloor, waxTilt, type WaxDripLane, type WaxMelt, type WaxMeltOptions } from './wax';
export * from './heat';
export * from './chromic';
export * from './glow';
export * from './marbling';
export * from './trace-strokes';
export * from './specialty-guides';
export { BACKLIGHT_SPILL, DEFAULT_BACKLIGHT_COLOR, backlightOf } from './backlight';
export * from './thick-tools';
export * from './ferro';
export * from './ferro-tools';
export * from './age';
export * from './scraper';
export * from './time-machine-tools';
export * from '../paint/culture';
export * from './culture-tools';
export * from './echo';
export * from './echo-tools';
export * from './gravity';
export * from './gravity-tools';
export * from './undead';
export * from './undead-tools';
export * from './infection';
export * from './infection-tools';
export * from './elastic';
export * from './elastic-tools';
export * from './weathering';
export * from './colourshift';
export * from './colourshift-tools';
export * from './shy';
export * from './shy-tools';
export * from './image-paint';
export * from './image-paint-tools';
export * from './time';
export * from './replay';
export * from './replay-tools';
export * from './stencils';
export * from './stickers';
export * from './live-strokes';
export * from './stroke-tails';
export * from './procedural';
export * from './sticker-tools';
export * from './effects';
export * from './effect-paint';
export * from './effect-tools';
export * from './effect-authoring-tools';
export * from './authored-effects';
export { WET_FLOW_KINDS, DEFAULT_FLOW, normalizeFlow, type WetFlowKind, type WetFlowSpec } from '../paint/wet/flow';
export { DEFAULT_WET_PARAMS, WET_PARAM_KEYS, normalizeWetParams, type WetParams, type WetTilt } from '../paint/wet/model';
export { wetSupport, type WetSupport } from '../paint/wet/wasm';
export type { WetBackendInfo } from '../paint/wet/world';
export * from '../paint/gradient-paint';
export * from './playback';
export * from './editorDocument';
// The sticker library, for the paint editor's pickers (the full contract is `@pixerate/editor/stickers`).
export { StickerBrowser, type StickerBrowserItem, type StickerBrowserState } from '../stickers/browser';
export type { StickerProvider, StickerRef, StickerSummary } from '../stickers/types';
export * from './sticker-art';
export * from './collaboration';
export * from './collaboration-tools';
export * from './mutation';
export * from './mutation-tools';
export * from './evolution';
export * from './evolution-tools';
export { samplePath, MAX_PATH_SAMPLES, type PathSampleOptions } from './path-samples';
export { createPaintConformanceHost, paintContracts, PAINT_CONTRACT_FORMAT_VERSION, PAINT_DOCUMENT_JSON_SCHEMA } from './contract';
export {
  squaredDistanceTransform,
  fillRegionMask,
  findUnfilledRegionsMask,
  type FillRegionPoint,
  type FillRegionSummary,
  type FillRegionMaskOptions,
  type FillRegionMaskResult,
  type UnfilledRegion,
  type FindUnfilledRegionsMaskOptions,
} from '../raster/fill';
export * from './style';
