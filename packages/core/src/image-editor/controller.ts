import {
  AdjustmentKind,
  AdjustmentLayer,
  AdjustmentParamsMap,
  Annotation,
  CreateAnnotationPayload,
  AspectRatio,
  CropBox,
  DepthMaskOptions,
  ExportOptions,
  ImageAdjustments,
  ImageDimensions,
  ImageEditorFit,
  ImageEditorOptions,
  ImageEditorState,
  ImageEditorTool,
  ImageTransform,
  ImagePoint,
  LegacySerializedImageEditorState,
  SerializedImageEditorState,
  DocumentOpener,
  GenerativeFillProvider,
} from './types';
import { inspectMaskEdge as inspectEdge, type InspectMaskEdgeOptions, type MaskEdgeReport } from './selection/inspect';
import { describeRecipe, isShapeStep, readRecipeStep, replaySelectionRecipe, samplingKey, stepNeedsPixels, type RecipeCombine, type RecipeSampling, type SelectionRecipeStep } from './selection/recipe';
import { compareSelectionMasks, type CompareSelectionsOptions, type SelectionDiff } from './selection/diff';
import { selectionUncertainty as findUncertainty, type SelectionUncertainty, type SelectionUncertaintyOptions } from './selection/uncertainty';
import { pathToSelection as pathToSelectionMask, selectionToSubpaths, subpathsToSvgPath, type PathToSelectionOptions, type SelectionToPathOptions } from './selection/path';
import { snapPolygonToEdges, type MagneticEdgeOptions } from './selection/magnetic';
import type { ObjectTarget } from './selection/segment/grabcut';
import { WORK_PATH_NAME, newPathId, pathBounds, readPaths, serializePaths, type DocumentPath, type PathEditTarget } from './paths';
import { SelectionWorkerClient, runSelectionJob, serializeMask, type SelectionJob, type SelectionJobResult, type SelectionWorkerFactory } from './selection/worker';
import type { SelectionProgress } from './selection/segment/work';
import type { FocusAreaOptions } from './selection/segment/focus';
import type { SkyOptions } from './selection/segment/sky';
import { effectiveLayerMask, followLayerMove, isActiveVectorMask, layerGuide, vectorMaskBounds, vectorMaskCoverage } from './layers/vector-mask';
import { subpathSegmentCount } from '../vector/geometry';
import { VECTOR_MASK_EDGE_DEFAULTS, validVectorMaskEdges, vectorMaskSegments, type VectorMaskEdgeMode } from './layers/hybrid-mask';
import { applyEdgeUnmix, hasEdgeUnmix, hasSoftBand, maskCoverageOverCanvas } from './layers/edge-color';
import type { LayerEdgeColor } from '../raster/layers';
import { ImageEditorRenderer, RenderOptions } from './renderer';
import { clampCropToImage, hitTestAnnotation, isQuarterTurnSwapped, solveAspectCrop } from './geometry';
import { LATEST_PROCESS_VERSION, LEGACY_PROCESS_VERSION, normalizeProcessVersion } from './color';
import { typeLayerAt } from './layers/shape-type-ui';
import { createAdjustmentLayer, normalizeAdjustmentLayer, normalizeAdjustmentLayers } from './adjustment-layers';
import { isImageBlendMode, type BlendMode } from './blend';
import type { ImageHistogram } from './histogram';
import { applyAdjustments } from './filters';
import {
  combineSelections,
  selectionArea,
  selectionValueAt,
  createSelectionMask,
  deserializeSelection,
  fullSelection,
  invertSelection as invertSelectionMask,
  resizeSelection,
  selectionFromPixels,
  selectionFromTiles,
  selectionFromRegion,
  serializeSelection,
  type PixelBuffer,
  type SelectionChannel,
  type SelectionMask,
  type SelectionMode,
} from './selection/mask';
import { ellipseSelection, polygonSelection, rectSelection, type ShapeSelectionOptions } from './selection/shapes';
import { colorRange, colorRangePreset, growSelection as growSelectionMask, magicWand, selectSimilar as selectSimilarMask, type GrowSimilarOptions, type ColorRangeOptions, type ColorRangePreset, type ColorRangeSample, type MagicWandOptions } from './selection/wand';
import { modifySelection as modifySelectionMask, type SelectionModifyOp } from './selection/modify';
import { segmentationOutlines, segmentsToSelection, type DecodedSegmentationResult, type SegmentationProvider, type SegmentationRequest } from './selection/segmentation';
import { decontaminateColors, refineSelection as refineSelectionMask, type RefineEdgeParams } from './selection/refine';
import { applyRefineEdits, type RefineEdit } from './selection/refine-edits';
import { layerMaskFromSelection, type LayerMaskProps } from './selection/layer-mask';
import { selectionRing } from './selection/stroke';
import { DEFAULT_CHANNEL_COLOR, describeChannel, deserializeChannels, serializeChannels, type AlphaChannel } from './selection/channels';
import { contentAwareFill as contentAwareFillPixels } from '../paint/heal';
import type { AdjustmentLayerMask } from './types';
import { DEFAULT_ADJUSTMENTS_VALUES, DEFAULT_DEPTH_MASK_VALUES, DEFAULT_TRANSFORM_VALUES } from './layers/defaults';
import {
  findLayer,
  flattenLayers,
  insertLayer,
  isActiveFilter,
  isLayerLocked,
  mapLayer,
  newLayerId,
  type AdjustmentLayerNode,
  type AnnotationLayer,
  type DevelopFilter,
  type GroupLayer,
  type LayerBlendMode,
  type ImageLayer,
  type LayerFilter,
  type LayerTarget,
  type PixelLayer,
  type RasterMask,
  type SmartContents,
  type SmartFilter,
  type SmartObjectLayer,
  type SmartPlacement,
  type LiveShape,
  type ShapeComponent,
  type ShapeFillRule,
  type VectorMask,
  type VectorMaskEdge,
  type ShapeOperation,
  type ShapeLayer,
  type ShapePaint,
  type ShapeStroke,
  type ParagraphStyle,
  type TextStyle,
  type TextOrientation,
  type TypeLayer,
  type ImageEffectAnimation,
  type ImageEffectGenerator,
  hasSurface,
} from './layers/model';
import { checkEffectAnimation, checkEffectTime, hasLayersBelow, withBackgroundOpacity } from './effect-layers';
import {
  annotationOfShape,
  createShapeLayer,
  liveComponent,
  componentsCoverage,
  mergeShapeComponents as mergeShapeComponentsOp,
  normalizeLiveShape,
  normalizeShapePaint,
  normalizeShapeStroke,
  normalizeSubpaths,
  offsetShape,
  requireOperation,
  requireShapeLayer,
  rerenderShape,
  shapeAsPixelLayer,
  shapeFromAnnotation,
  shapeGeometryBounds,
  transformShapeComponents,
  updateShapeLayer,
  type ShapeEnv,
} from './layers/shape';
import { bezierToSubpaths, roundSubpaths } from '../vector/geometry';
import {
  DEFAULT_TEXT_STYLE,
  annotationOfType,
  caretAt,
  createTypeLayer,
  layoutText,
  normalizeText,
  patchParagraphStyle,
  patchTextStyle,
  replaceTextRange,
  requireTypeLayer,
  rerenderText,
  restyleRange,
  styleAt,
  textIndexAt,
  textOrientation,
  textOutlines,
  textMatrix,
  textRange,
  typeFrame,
  toTextSpace,
  transformTypeLayer,
  typeAsPixelLayer,
  typeLayerName,
  updateTypeLayer,
  type TextEnv,
  type TextLayout,
  type TextShaper,
} from './layers/text';
import { lineToTextSpace } from '../text/layout';
import { createCanvasTextShaper } from './layers/text-shapers';
import type { VectorSubpath } from '../vector/types';
import {
  addSmartFilter as addSmartFilterOp,
  contentsSurface,
  convertToSmartObject as convertToSmartObjectOp,
  copySmartObject as copySmartObjectOp,
  documentContents,
  instancesOf,
  isContentsDecoded,
  moveSmartFilter as moveSmartFilterOp,
  normalizeSmartFilter,
  offsetSmartObject,
  placementGeometry,
  rasterContents,
  rasterizeSmartObject as rasterizeSmartObjectOp,
  removeSmartFilter as removeSmartFilterOp,
  replaceContents as replaceContentsOp,
  requireSmartObject,
  setSmartFilterMask as setSmartFilterMaskOp,
  setSmartFiltersEnabled as setSmartFiltersEnabledOp,
  setSmartPlacement,
  updateSmartFilter as updateSmartFilterOp,
  withFilterMaskSurface,
  activeEffectSmartFilters,
  isSmartSurfaceIncomplete,
  rerender as rerenderSmartObject,
  translateLayer,
} from './layers/smart';
import { EffectsSlot, resolveEffectValues } from '../effects/helpers';
import type { EffectDescription, EffectProvider, EffectValue } from '../effects/types';
import { ImageEffectsEngine, checkImageEffectPlace, effectPixelsToSurface, type ImageEffectPlace } from './effects';
import {
  BACKGROUND_LAYER_ID,
  BACKGROUND_LAYER_NAME,
  BLUR_FILTER_ID,
  DEVELOP_FILTER_ID,
  adjustmentNodeFromLegacy,
  annotationLayerFor,
  annotationLayerName,
  annotationOfLayer,
  depthRasterMask,
  developTarget,
  isDefaultDepthMask,
  layersFromLegacy,
  legacyMaskOf,
  legacyView,
  rasterMaskFromLegacy,
  type LayerStack,
} from './layers/migrate';
import {
  LAYERED_SCHEMA_VERSION,
  deserializeLayers,
  deserializePatterns,
  encodeSurface,
  serializePatterns,
  resolveExternalAssets,
  serializeLayers,
  serializeLayersExternal,
  type ImageEditorAssetStore,
  type SerializedLayeredImageEditorState,
} from './layers/serialize';
import { LayerCompositor, compositeDeep, type CompositorSources } from './layers/compositor';
import {
  SurfaceDraft,
  TILE,
  collectTiles,
  contentBounds,
  emptySurface,
  packRgba,
  readPixel,
  readRegion,
  solidSurface,
  surfaceFromPixels,
  tilesInRect,
  translateSurface,
  writeRegion,
  type PixelSurface,
  type Tile,
  type TiledSurface,
  type TileKey,
  TiledSurface as TiledSurfaceClass,
  finishTile,
  tileCoord,
  tileKey,
} from '../raster/surface';
import { convertSurfaceDepth, deepTile, isBitDepth, keepDeepSamples, proxyOf, readDeepRegion, srgbDecode, srgbEncode, surfaceFromDeepPixels, tileSamples, to16From8, type BitDepth, type DeepSamples } from '../raster/deep';
import { workingToSamples } from '../raster/deep-compositor';
import {
  LayerOperationError,
  activeLayerAfterRemoval,
  defaultActiveLayerId,
  addLayerEffect as addLayerEffectOp,
  addLayerFilter as addLayerFilterOp,
  layerEffectsOf,
  removeLayerEffect as removeLayerEffectOp,
  setLayerEffects as setLayerEffectsOp,
  setLayerEffectsEnabled as setLayerEffectsEnabledOp,
  updateLayerEffect as updateLayerEffectOp,
  duplicateLayer as duplicateLayerOp,
  groupLayers as groupLayersOp,
  moveLayer as moveLayerOp,
  normalizeFilter,
  offsetLayer as offsetLayerOp,
  parseBlend,
  placeLayer,
  removeLayer as removeLayerOp,
  removeLayerFilter as removeLayerFilterOp,
  requireLayer,
  requireUnlocked,
  setLayerMask as setLayerMaskOp,
  setLayerProperties as setLayerPropertiesOp,
  ungroupLayer as ungroupLayerOp,
  unionRect,
  updateLayerFilter as updateLayerFilterOp,
  type LayerPlacement,
  type LayerProperties,
} from './layers/ops';
import { coveringRect } from './layers/render';
import { parsePaintSource, PaintSourceError, resolvePaintGradient, type PaintSource } from '../paint/gradient-paint';
import {
  CoverageMap,
  DEFAULT_BRUSH,
  DEFAULT_MIXER,
  EMPTY_MIXER_LOAD,
  DEFAULT_RETOUCH,
  RETOUCH_SAMPLES,
  MixerStroke,
  RegionPixelSource,
  TransformedPixelSource,
  cloneSamplePoint,
  isIdentityCloneTransform,
  IDENTITY_CLONE_TRANSFORM,
  type CloneTransform,
  retouchFilter,
  RetouchDabStroke,
  StrokeCoverage,
  TilePixelSource,
  applyRetouchToTile,
  applyToneToDeepTile,
  applyStrokeToDeepTile,
  applyStrokeToTile,
  cleanMixer,
  healPixels,
  loadMixer,
  normalizeBrush,
  normalizeMixer,
  normalizeRetouch,
  readSourceRegion,
  rgbaViewOfGrey,
  smudgeEffect,
  spongeEffect,
  spotHealPixels,
  spotHealWindow,
  toneOf,
  type BrushSettings,
  type MixerLoad,
  type MixerSettings,
  type MixerTarget,
  type PaintTileTarget,
  type PixelSource,
  type RetouchApply,
  type RetouchPaint,
  type RetouchSettings,
  type StrokeApply,
  type StrokePoint,
} from '../paint';
import { base64ToBytes, bytesToBase64, decodePng, encodePng, isPng, parseDataUrl, pngDataUrl } from '../raster/png';
import type { Interpolation } from '../raster/transform';
import { getAnnotationBounds } from './geometry';
import { importPsd, type PsdImportResult } from './psd/import';
import { exportPsd, prepareNestedLayers, smartContentsFile } from './psd/export';
import { BROWSER_IMAGE_TYPES } from './psd/smart';
import { FreeTransformSession, type FreeTransformHost, type FreeTransformInit, type FreeTransformResult } from './free-transform';
import {
  anchorPoint,
  applyParams,
  cornersFromMatrix,
  describeTransform,
  flipCorners,
  identityTransform,
  matrixFromParams,
  transformedBox,
  isValidWarp,
  presetWarp,
  TRANSFORM_ANCHORS,
  ANCHOR_FRACTION,
  type TransformAnchor,
  isTransformAnchor,
  type AffineMatrix,
  type Quad,
  type TransformParams,
  type WarpMesh,
  type WarpPreset,
} from './transform';
import { WARP_STYLES } from '../geom/warp';
import { INTENTS, Transform, builtinProfile, canBeDestination, writeJpegIcc, writePngIcc, type BuiltinProfileId, type ColorSpace, type Intent, type Profile } from '../cms';
import {
  DEFAULT_PROOF,
  colorModePlanes,
  colorModePlanes16,
  convertColorFields,
  convertSurfaceColors,
  deserializeColorMode,
  effectiveProof,
  serializeColorMode,
  type DocumentColorMode,
  deserializeColorProfile,
  displayTransform,
  documentProfile,
  isSrgb,
  profileBytes,
  resolveProfile,
  serializeColorProfile,
  type DocumentColorProfile,
  type ProofSetup,
} from './color-management';
import { applyMatrix, multiplyMatrices, rotateMatrix, translateMatrix } from '../geom/affine';
import type { EffectPattern } from '../raster/effects/patterns';
import { DEFAULT_GLOBAL_LIGHT, effectsMargin, type GlobalLight, type LayerEffect, type LayerEffectKind, type LayerEffects } from '../raster/effects/model';
import { closest, createBrushLibrary, type BrushLibrary, type BrushLibraryEntry } from '../brushes/library';
import type { BrushPreviewRenderer } from '../brushes/tools';
import { IMAGE_PROFILE } from '../brushes/profiles';
import { imageBrushPreset, type ImageBrushPreset } from './brush-presets';
import {
  DEFAULT_WIRE_REMOVAL,
  MAX_WIRE_REMOVAL_AREA,
  normalizeWireRemoval,
  polylineLength,
  removeWireOrScratchPixels,
  simplifyPolyline,
  wireRemovalArea,
  type WireRemovalSettings,
} from './wire-removal';

/** What `getSmartObject` reports. */
export interface SmartObjectInfo {
  layerId: string;
  contents: {
    /** Shared by linked instances. */
    id: string;
    name: string;
    kind: 'raster' | 'document';
    /** Pixel size of the contents. */
    width: number;
    height: number;
    /** False for a file that could not be decoded here (the layer shows its stored pixels). */
    decoded: boolean;
    /** The type of the file the contents came from (`psb`, `png`, `jpg`, …), or `null`. */
    fileType: string | null;
    /** The external file of linked contents, or `null` for embedded ones. */
    linkedPath: string | null;
    /** Every smart object placed from these contents (this one included), bottom first. */
    instances: string[];
    /** Layers in a nested document (0 for raster contents). */
    layerCount: number;
  };
  placement: {
    /** Where the contents' corners land: top-left, top-right, bottom-right, bottom-left (document pixels). */
    corners: Quad;
    /** The warp mesh in contents pixels, or `null`. */
    warp: WarpMesh | null;
    interpolation: Interpolation;
    /** False for distort, perspective and warp (then only corners and bounds describe it). */
    affine: boolean;
    /** Percent of the contents' own size. */
    scaleX: number;
    scaleY: number;
    rotate: number;
    skewX: number;
    /** Where the contents' centre is (document pixels). */
    center: { x: number; y: number };
    /** Bounds of the placed outline. */
    bounds: CropBox | null;
  };
  smartFilters: {
    enabled: boolean;
    /** Bottom (applied first) to top. Photoshop filters we keep but do not draw have kind `psd`. */
    filters: Array<Record<string, unknown>>;
    mask: { enabled: boolean; linked: boolean; density: number; feather: number; bounds: CropBox | null; defaultValue: number } | null;
  };
  /** Document bounds of the rendered pixels. */
  bounds: CropBox | null;
}

/** The document set aside while smart object contents are open. */
interface SavedDocument {
  state: ImageEditorState;
  undo: HistoryEntry[];
  redo: HistoryEntry[];
  initial: HistoryEntry;
  element: CanvasImageSource | null;
  samplePixels: PixelBuffer | null;
  samplePixelsOverride: boolean;
  psdResolution: number | undefined;
}

/** Latest serialized schema version (`3`: layers). Documents with the old shape still write 1 or 2. */
export const IMAGE_EDITOR_SCHEMA_VERSION = LAYERED_SCHEMA_VERSION;

/** Changes to an adjustment layer; `params` is merged into the current parameters. */
export interface AdjustmentLayerUpdate<K extends AdjustmentKind = AdjustmentKind> {
  params?: Partial<AdjustmentParamsMap[K]>;
  enabled?: boolean;
  opacity?: number;
  blend?: BlendMode;
  name?: string;
  /** A layer mask, or `null` to remove it. */
  mask?: AdjustmentLayerMask | null;
}

/** Options shared by the selection commands. */
export interface SelectionCommandOptions {
  /** How the result combines with the current selection (default `replace`). */
  mode?: SelectionMode;
  /** Feather the new shape by this many pixels before combining (default 0). */
  feather?: number;
  /** Invert the new shape before combining (Color Range › Invert; default false). */
  invert?: boolean;
}

/** How the canvas shows the selection: marching ants, a Quick Mask tint, or not at all. */
export type SelectionDisplay = 'ants' | 'quickMask' | 'none';

/** How a layer mask is shown on the canvas: alone in grey, or as a red tint over the image. */
export type MaskViewMode = 'gray' | 'overlay';

/** What `exportMaskImage` writes: the selection, an alpha channel or a layer's painted mask. */
export type MaskImageSource = 'selection' | { channelId: string } | { layerId: string };

/** Where an AI result goes (see `applyInpaintedImage`, `applyBackgroundRemovedImage`). */
export interface AIResultOptions {
  /** `new-layer`: a new layer (inpainting) or a mask (background removal); `replace`: the Background's pixels. Default: by `isMultiLayer`. */
  target?: 'new-layer' | 'replace';
}

/** Where the selection tools read colours from. */
export interface SampleOptions {
  /**
   * `composite` (default): the image, as before (with several layers: the composite of the pixel
   * layers, or with `sampleMerged` of every layer); `active-layer`: only the active pixel layer.
   */
  sample?: 'composite' | 'active-layer';
  /** Sample the adjusted image (base adjustments and layers) instead of the source pixels. */
  sampleMerged?: boolean;
  /** Pixels to use instead of reading the source image (natural size, RGBA). */
  pixels?: PixelBuffer;
}

/** Options of {@link ImageEditorController.quickSelect}. */
export interface QuickSelectCommandOptions {
  signal?: AbortSignal;
  onProgress?: SelectionProgress;
  /** Brush diameter in natural pixels (default 30). */
  size?: number;
  /** How the strokes combine with the selection (default `replace`: the first replaces, the rest add). */
  mode?: SelectionMode;
  /** Sample every layer (default true) or only the active pixel layer. */
  sampleAllLayers?: boolean;
  /** Smoother, less blocky edges (Photoshop's Auto-Enhance). Default false. */
  enhanceEdge?: boolean;
}

/** Options of {@link ImageEditorController.selectFocusArea}. */
export interface FocusAreaCommandOptions extends FocusAreaOptions {
  signal?: AbortSignal;
  /** How the area combines with the selection (default `replace`). */
  mode?: SelectionMode;
  /** Sample every layer (default true) or only the active pixel layer. */
  sampleAllLayers?: boolean;
}

/** Where Select and Mask puts its result (Photoshop's Output To). */
export type RefineOutput = 'selection' | 'layer-mask' | 'new-layer' | 'new-layer-with-mask' | 'new-document' | 'new-document-with-mask';

/** What {@link ImageEditorController.refineSelectionTo} made. */
export interface RefineOutputResult {
  output: RefineOutput;
  /** The layer the output came from (all but `selection`). */
  layerId?: string;
  /** The layer it made (`new-layer`, `new-layer-with-mask`). */
  newLayerId?: string;
  /** The id the host's document opener returned (`new-document`, `new-document-with-mask`). */
  documentId?: string;
  /** How the edge was refined: by colour, or with the segmentation model (object aware). */
  refineMode: 'color' | 'object';
}

/** Options of {@link ImageEditorController.selectSky}. */
export interface SkyCommandOptions extends SkyOptions {
  /** With a segmentation provider set, ask it for the sky (default true); false finds it classically. */
  useModel?: boolean;
  signal?: AbortSignal;
  /** How the sky combines with the selection (default `replace`). */
  mode?: SelectionMode;
  /** Sample every layer (default true) or only the active pixel layer. */
  sampleAllLayers?: boolean;
}

/** Options of {@link ImageEditorController.selectObject}. */
export interface SelectObjectCommandOptions {
  onProgress?: SelectionProgress;
  /**
   * With a segmentation provider set, ask it for the object in the box or under the point (default
   * true), falling back to GrabCut when nothing it returns fits; false always uses GrabCut.
   */
  useModel?: boolean;
  signal?: AbortSignal;
  /** How the object combines with the selection (default `replace`). */
  mode?: SelectionMode;
  /** Sample every layer (default true) or only the active pixel layer. */
  sampleAllLayers?: boolean;
  /** Smoother, less blocky edges (Auto-Enhance). Default false. */
  enhanceEdge?: boolean;
}

/** A new adjustment layer: its kind plus optional initial values and position. */
export interface AdjustmentLayerInit<K extends AdjustmentKind = AdjustmentKind> extends AdjustmentLayerUpdate<K> {
  kind: K;
  id?: string;
  /** Put the new layer directly above this layer (in its group). */
  aboveId?: string;
  /** Put the new layer at the top of this group. */
  parentId?: string;
  /**
   * Mask the new layer with the selection when there is one and no `mask` is given (Photoshop's
   * behaviour). Default false here, for compatibility; the agent tool and the panels pass true.
   */
  useSelection?: boolean;  /** Clip the new layer to the layer below it (a clipping mask), so it only adjusts that layer. Default false. */
  clipped?: boolean;
}

/** A new pixel layer: empty, a solid colour over the canvas, or given pixels, plus its properties and position. */
export interface PixelLayerInit extends LayerPlacement {
  id?: string;
  name?: string;
  /** Fill the canvas with this colour (`#rgb`, `#rrggbb`, `#rrggbbaa` or `[r, g, b, a?]` 0..255). */
  color?: string | number[];
  /** RGBA pixels placed at `x`, `y` (document pixels). */
  pixels?: PixelBuffer;
  x?: number;
  y?: number;
  visible?: boolean;
  /** 0..1 (default 1). */
  opacity?: number;
  fillOpacity?: number;
  blend?: BlendMode;
}

/** The paint tools' options (view state). */
export interface PaintOptions {
  brush: BrushSettings;
  /** `#rrggbb`: what the brush and Fill paint. */
  foreground: string;
  /** `#rrggbb`: what the eraser paints on transparency-locked layers and masks. */
  background: string;
  /**
   * What the brush paints: the foreground colour (`{ type: 'color' }`), or gradient paint that
   * changes colour as the stroke goes (`@pixerate/editor/paint` `PaintSource`; its `paint` /
   * `secondary` stops are the foreground and background colours). Setting `foreground` goes back
   * to one colour.
   */
  paint: PaintSource;
  /** Mixer Brush options (wet, load, mix, load / clean each stroke, RGB or pigment mixing). */
  mixer: MixerSettings;
  /** What the Mixer Brush carries now: its reservoir, how much is left and the picked-up colour. */
  mixerLoad: MixerLoad;
  /** The retouching tools' options (aligned, sample, spot healing type, tone range, exposure, sponge mode, smudge strength). */
  retouch: RetouchSettings;
  /** The Clone Stamp and Healing Brush source point (Alt-click), or `null` when none is set. */
  cloneSource: CloneSource | null;
  /** Clone Source panel: how cloned pixels are scaled, flipped and rotated (identity by default). */
  cloneTransform: CloneTransform;
  /** The brush preset the brush settings came from (`setBrushPreset`), until they are changed by hand; `null` for none. */
  brushPreset?: string | null;
}

/** Where the Clone Stamp and Healing Brush sample from. */
export interface CloneSource {
  /** The source point, document pixels. */
  x: number;
  y: number;
  /** With Aligned on: the offset (source − stroke start) the first stroke fixed, kept for the next strokes; `null` until a stroke has used the point. */
  offset: { x: number; y: number } | null;
}

/**
 * The geometry of one shape component: a live shape (`{ kind: 'rect' | 'ellipse' | 'polygon' |
 * 'star' | 'line', … }`, see `LiveShape`) or subpaths (`[{ anchors: [{ x, y, in?, out? }],
 * closed }]` or SVG path data), and how it combines with the components below it.
 */
/** A vector mask's path: several `components`, or one `shape` / `subpaths` (with `op`). */
/** What `inspectMaskEdge` reads: the selection, a layer's painted mask or its vector mask. */
export type MaskEdgeTarget = 'selection' | 'layer-mask' | 'vector-mask';

/** What `separateSubject` made. */
export interface SeparateSubjectResult {
  /** The subject: a copy of the layer masked by the selection, on top. */
  foregroundLayerId: string;
  /** The background plate: a copy with the subject's area filled. */
  plateLayerId: string;
  /** The layer it came from (now hidden). */
  sourceLayerId: string;
  /** An alpha channel of the filled area, to select and fill again where the fill is wrong. */
  fillChannelId: string;
  filledBounds: CropBox;
  dilate: number;
  fill: 'content-aware' | 'none';
}

/** A selection `compareSelections` reads (see `selectionFrom`). */
export type SelectionSource =
  | { kind: 'selection' }
  | { kind: 'history'; steps?: number }
  | { kind: 'channel'; channelId: string }
  | { kind: 'layer-mask'; layerId: string }
  | { kind: 'vector-mask'; layerId: string };

/** A layer's edge colour as `getEdgeColor` describes it (percentages). */
export interface EdgeColorInfo {
  layerId: string;
  decontaminate: number;
  despill: number;
  ambient: number;
  /** `auto` (what is behind the layer, live) or `#rrggbb`. */
  ambientSource: string;
}

export interface VectorMaskPathInput extends ShapeGeometryInput {
  components?: ShapeGeometryInput[];
  fillRule?: ShapeFillRule;
}

/** A vector mask as `getVectorMask` describes it. */
export interface VectorMaskInfo {
  layerId: string;
  enabled: boolean;
  linked: boolean;
  inverted: boolean;
  fillRule: ShapeFillRule;
  density: number;
  feather: number;
  /** Bounds of the path's anchors and handles (document px), or `null` for an empty path. */
  bounds: CropBox | null;
  components: Array<{ index: number; op: ShapeOperation; live: LiveShape | null; subpaths: VectorSubpath[] }>;
  /** Hybrid mask: the segments with a soft edge mode (the rest are hard). */
  edges: VectorMaskEdge[];
  /** How many segments the path has (`{ component, subpath, segment }` address each). */
  segmentCount: number;
}

export interface ShapeGeometryInput {
  shape?: LiveShape | Record<string, unknown>;
  subpaths?: VectorSubpath[] | string;
  /** Default `combine`. */
  op?: ShapeOperation;
}

/** A stroke as tools and UIs give it: any `ShapeStroke` fields, the paint as a colour string or a paint (or `color`). */
export type ShapeStrokeInput = Omit<Partial<ShapeStroke>, 'paint'> & { paint?: ShapePaint | string; color?: string };

/** A new shape layer: its geometry (one component, or `components`), fill and stroke. */
export interface ShapeLayerInit extends ShapeGeometryInput, LayerPlacement {
  /** Several components instead of `shape` / `subpaths`, bottom first. */
  components?: ShapeGeometryInput[];
  name?: string;
  /** A colour string or a paint; `null` for none. Default the foreground colour (none for a stroke-only open path). */
  fill?: ShapePaint | string | null;
  /** `{ width, paint, align?, cap?, join?, miterLimit?, dashes?, dashOffset? }`, or `null` / missing for none. */
  stroke?: ShapeStrokeInput | null;
  fillRule?: ShapeFillRule;
  opacity?: number;
  blend?: BlendMode;
}

/** A shape layer as tools and panels read it. */
export interface ShapeLayerInfo {
  id: string;
  name: string;
  /** Bottom to top; `index` is what component edits take. */
  components: Array<{ index: number; op: ShapeOperation; live: LiveShape | null; subpaths: VectorSubpath[]; bounds: CropBox | null }>;
  fillRule: ShapeFillRule;
  fill: ShapePaint | null;
  stroke: ShapeStroke | null;
  /** Bounds of the paths (document pixels, not rounded), or `null` when empty. */
  geometryBounds: CropBox | null;
  /** Bounds of the rendered pixels (stroke and antialiasing included). */
  bounds: CropBox | null;
  /** The annotation id while the layer is still the annotation it was migrated from. */
  annotationId?: string;
}

/** A new type layer: its text, where it goes, and its character and paragraph style. */
/** A Type Mask: text laid out like `TextLayerInit` (no layer is made), selected by `mode`. */
export interface TypeMaskInit extends Omit<TextLayerInit, keyof LayerPlacement | 'name' | 'opacity' | 'blend'> {
  mode?: SelectionMode;
  /** Feather radius in px (default 0). */
  feather?: number;
  /** Soft glyph edges (default true). */
  antiAlias?: boolean;
}

export interface TextLayerInit extends LayerPlacement {
  text: string;
  /**
   * Document x, y of the text's origin: point text's first baseline at its alignment edge (left
   * edge for left-aligned, centre for centred, right edge for right-aligned); a paragraph box's
   * top-left.
   */
  x: number;
  y: number;
  /** Paragraph (area) text: wrap inside a `width × height` box (pixels). Missing: point text. */
  box?: { width: number; height: number };
  /**
   * Default `horizontal`. `vertical`: columns running down, right to left (Photoshop's Vertical Type
   * tool); (`x`, `y`) is then the top of the first column's centre line, or the box's top-left.
   */
  orientation?: TextOrientation;
  /** Character style of the whole text (default 24 px sans-serif, the foreground colour). */
  style?: Partial<TextStyle>;
  paragraph?: ParagraphStyle;
  /** Degrees clockwise about the origin. */
  rotation?: number;
  name?: string;
  opacity?: number;
  blend?: BlendMode;
}

/** A type layer as tools and panels read it. Ranges are UTF-16 code units, `end` exclusive. */
export interface TypeLayerInfo {
  id: string;
  name: string;
  text: string;
  runs: Array<{ start: number; end: number; style: TextStyle }>;
  paragraphs: Array<{ start: number; end: number; style: ParagraphStyle }>;
  frame: TypeLayer['frame'];
  orientation: TextOrientation;
  /** Text space → document. */
  transform: AffineMatrix;
  /** Laid-out lines (vertical text: columns): text range, baseline (line space: the column's centre for vertical text) and length; empty without a shaper. */
  lines: Array<{ start: number; end: number; baseline: number; width: number }>;
  /** Rendered bounds in the document. */
  bounds: CropBox | null;
  /** Families drawn with a fallback because they are missing here. */
  missingFonts: string[];
  /** `live`: drawn here from the text; `stored`: pixels kept from a file until the next edit. */
  rendering: 'live' | 'stored';
  annotationId?: string;
}

/** The retouching tools (see `@pixerate/editor/paint`'s retouch module). */
export type RetouchTool = 'clone' | 'heal' | 'spot-heal' | 'smudge' | 'dodge' | 'burn' | 'sponge' | 'blur' | 'sharpen' | 'history';

export const RETOUCH_TOOLS: readonly RetouchTool[] = ['clone', 'heal', 'spot-heal', 'smudge', 'dodge', 'burn', 'sponge', 'blur', 'sharpen', 'history'];

export const isRetouchTool = (tool: unknown): tool is RetouchTool => RETOUCH_TOOLS.includes(tool as RetouchTool);

/** Paint tools a stroke can use. */
export type StrokeTool = 'brush' | 'eraser' | 'mixer' | RetouchTool;

const STROKE_TOOLS: readonly StrokeTool[] = ['brush', 'eraser', 'mixer', ...RETOUCH_TOOLS];

/** A stroke: tool, target (default the active layer and target) and brush / colour overrides. */
export interface StrokeInit {
  tool?: StrokeTool;
  layerId?: string;
  channel?: LayerTarget;
  /** Overrides of the paint options' brush. */
  brush?: Partial<BrushSettings>;
  /**
   * Paint colour (default the foreground). Masks take its grey value. For the mixer, the colour
   * the reservoir is loaded with: given, it loads the brush whatever `loadEachStroke` says.
   */
  color?: string | number[];
  /**
   * Brush only: what this stroke paints with instead of the paint options' paint: a colour, or
   * gradient paint (`@pixerate/editor/paint` `PaintSource`). A colour here is the same as `color`.
   */
  paint?: PaintSource | string;
  /** Overrides of the paint options' Mixer Brush settings (tool `mixer`). */
  mixer?: Partial<MixerSettings>;
  /** Eraser colour on locked transparency / masks (default the background). */
  background?: string | number[];
  /** Overrides of the paint options' retouch settings (the retouching tools). */
  retouch?: Partial<RetouchSettings>;
  /**
   * Clone Stamp / Healing Brush: the source point for this stroke (document pixels). Given, it
   * becomes the clone source (as an Alt-click), so the stroke starts its offset afresh.
   */
  source?: { x: number; y: number };
  /** Kept with the stroke for replays (v1 brushes have no jitter). */
  seed?: number;
}

export interface FillOptions {
  layerId?: string;
  channel?: LayerTarget;
  /** Default the foreground colour. */
  color?: string | number[];
  /** 0..1 (default 1). */
  opacity?: number;
  blend?: BlendMode;
  /** Limit to the selection when there is one (default true). */
  useSelection?: boolean;
}

/** The `layerId` paint results report for Quick Mask edits (the selection, not a layer). */
export const QUICK_MASK_TARGET = 'quick-mask';

/** Edit › Stroke (see `strokeSelection`). */
export interface StrokeSelectionOptions extends Omit<FillOptions, 'useSelection'> {
  /** Width of the band in pixels (0 < width ≤ 250). */
  width: number;
  /** Where the band lies against the selection edge (default `outside`). */
  location?: 'inside' | 'center' | 'outside';
}

/** Where Content-Aware Fill puts its result. */
export type ContentAwareFillOutput = 'current' | 'new-layer' | 'duplicate-layer';

/** Edit › Content-Aware Fill (see `contentAwareFill`). */
export interface ContentAwareFillOptions {
  /** The pixel layer to sample and fill (default the active layer). */
  layerId?: string;
  /**
   * `current` (default) paints into the layer; `new-layer` puts the fill on a new layer above it;
   * `duplicate-layer` paints it into a copy of the layer, above it.
   */
  output?: ContentAwareFillOutput;
  /** How far around the selection to sample, in pixels (default its larger side, at least 32). */
  sampleRadius?: number;
  /** Random seed: the same seed gives the same fill (default 0). */
  seed?: number;
  /**
   * Where the fill may copy from (natural pixels), instead of the automatic ring around the
   * selection: a mask (the Content-Aware Fill workspace's painted area), an alpha channel, or
   * rectangles. `excludeRects` are never copied from, whichever way the area is given.
   */
  samplingArea?: SelectionMask | null;
  samplingChannelId?: string;
  sampleRects?: CropBox[];
  excludeRects?: CropBox[];
}

/** What a Content-Aware Fill works on: the selection's window of a pixel layer (see `prepareContentAwareFill`). */
export interface ContentAwareFillPlan {
  layerId: string;
  /** The window it fills and samples in (document pixels). */
  window: CropBox;
  /** The selection's bounds. */
  bounds: CropBox;
  /** The layer's pixels in the window, RGBA. */
  before: Uint8ClampedArray;
  /** 1 where the selection covers (the hole), per window pixel. */
  hole: Uint8Array;
  /** The selection's coverage 0..255 per window pixel. */
  coverage: Uint8Array;
  /** 1 where the fill may not copy from, per window pixel (null: everywhere outside the hole). */
  exclude: Uint8Array | null;
}

/** Wire / scratch removal (see `removeWireOrScratch`); missing settings use the tool's options. */
export interface RemoveWireOrScratchOptions extends Partial<WireRemovalSettings> {
  /** The path along the wire or scratch, document pixels (at least two points, on the canvas). */
  points: ImagePoint[];
  /** The pixel layer to retouch (default the active layer). */
  layerId?: string;
  /** What the corridor is rebuilt from: the layer (default), the layers up to it, or all layers. */
  sample?: RetouchSettings['sample'];
  /** Seed of the grain's random choices (default 0). */
  seed?: number;
}

/** What `removeWireOrScratch` changed. */
export interface RemoveWireOrScratchResult {
  layerId: string;
  /** Document rectangle of the changed pixels, or null when none changed. */
  bounds: CropBox | null;
  /** Number of pixels that changed. */
  changedPixels: number;
  /** Length of the path in px. */
  length: number;
  /** RMS of the grain measured around the path (0..255 levels). */
  grain: number;
  /** The settings used. */
  settings: WireRemovalSettings;
  sample: RetouchSettings['sample'];
}

/** Pixels on the editor's clipboard: RGBA, and where they were copied from (document pixels). */
export interface ClipboardImage extends PixelBuffer {
  x?: number;
  y?: number;
}

export type PasteMode = 'new-layer' | 'in-place' | 'into' | 'outside';
export const PASTE_MODES: readonly PasteMode[] = ['new-layer', 'in-place', 'into', 'outside'];

/** What a stroke, fill or clear changed. */
export interface PaintStrokeResult {
  layerId: string;
  channel: LayerTarget;
  /** Document rectangle that changed (null when nothing did). */
  bounds: CropBox | null;
  dabs: number;
  /** The Mixer Brush's load after the stroke (tool `mixer` only). */
  mixerLoad?: MixerLoad;
  /**
   * Clone Stamp / Healing Brush: the offset used (source − first stroke point, whole pixels) and
   * where the stroke's first point sampled.
   */
  clone?: { offset: { x: number; y: number }; source: { x: number; y: number }; aligned: boolean };
  /** Spot Healing: the offset of the patch it copied, or `null` when it filled smoothly. */
  spotHeal?: { offset: { x: number; y: number } | null };
}

/** An opaque pre-stroke history snapshot. */
export type HistoryEntryHandle = { readonly __historyEntry: unique symbol };

/** Composites `coverage` into the tiles of `base` under `rects` (document space), returning the new surface. */
function paintCoverageInto(base: TiledSurface, coverage: CoverageMap, apply: StrokeApply, rects: CropBox[], depth: 16 | 32 | null = null): TiledSurface {
  const tiles = new Map(base.tiles);
  const done = new Set<TileKey>();
  for (const r of rects) {
    for (const t of tilesInRect({ x: r.x - apply.offset.x, y: r.y - apply.offset.y, width: r.width, height: r.height })) {
      const key = tileKey(t.tx, t.ty);
      if (done.has(key)) continue;
      done.add(key);
      if (depth) {
        const ch = base.channels;
        const d = applyStrokeToDeepTile(coverage, tileSamples(base.tiles.get(key), ch, depth, base.defaultValue), t.tx, t.ty, apply, { channels: ch });
        const tile = deepTile(d, ch, base.defaultValue);
        if (tile) tiles.set(key, tile);
        else tiles.delete(key);
        continue;
      }
      const src = base.tiles.get(key)?.data ?? defaultTile(base);
      const data = applyStrokeToTile(coverage, src, base.channels, t.tx, t.ty, apply);
      const tile = finishTile(data, base.channels, base.defaultValue);
      if (tile) tiles.set(key, tile);
      else tiles.delete(key);
    }
  }
  return new TiledSurfaceClass(base.channels, tiles, base.defaultValue);
}

function defaultTile(s: TiledSurface): Uint8ClampedArray {
  const d = new Uint8ClampedArray(TILE * TILE * s.channels);
  if (s.defaultValue) d.fill(s.defaultValue);
  return d;
}

/** How a Mixer Brush stroke starts (see `PaintStrokeSession`). */
export interface MixerStrokeInit {
  /** Makes the stroke over the session's live pixels. */
  create(pixels: MixerTarget): MixerStroke;
  /** Stores the brush load when the stroke ends and returns it (after any clean). */
  end(load: MixerLoad): MixerLoad;
}

/** A stroke that paints dab by dab into live pixels (Mixer Brush, Smudge, Sponge). */
interface LiveDabStroke {
  push(points: readonly StrokePoint[]): CropBox[];
  finish(last?: StrokePoint): CropBox[];
  readonly bounds: CropBox | null;
  readonly dabCount: number;
}

/**
 * How a retouching stroke starts (see `PaintStrokeSession`): either coverage-based (Clone Stamp,
 * Healing Brush, Spot Healing, Dodge, Burn: `coverage` composited with `paint()` over the
 * pre-stroke pixels, optionally replaced by `finalPaint` when the stroke ends) or sequential
 * (`create`: dabs over live pixels, Smudge and Sponge).
 */
export type RetouchStrokeInit =
  | {
      kind: 'coverage';
      coverage: StrokeCoverage;
      apply: RetouchApply;
      /** Called with the first point before any dab is shown (the clone offset is fixed here). */
      start(first: StrokePoint): void;
      /** What the coverage lays while the stroke is drawn. */
      paint(): RetouchPaint;
      /** What it lays once the stroke ends, from the whole coverage (healing); `null` keeps `paint()`. */
      finalPaint?(coverage: CoverageMap): RetouchPaint | null;
      /** Extra result fields. */
      result?(): Partial<PaintStrokeResult>;
    }
  | {
      kind: 'dabs';
      /** Makes the stroke over the session's live pixels (RGBA, or an RGBA view of a mask). */
      create(pixels: PaintTileTarget): LiveDabStroke;
      result?(): Partial<PaintStrokeResult>;
    };

/**
 * A stroke in progress (see `beginStroke`): `push` input points as they arrive, then `end` (one
 * undo step) or `cancel`. Brush and eraser strokes build up a coverage map composited over the
 * pre-stroke pixels; Mixer Brush strokes paint dab by dab into the live pixels, so each dab picks
 * up what the dabs before it laid down. Retouching strokes take one of the two shapes.
 */
export class PaintStrokeSession {
  private readonly before: HistoryEntryHandle;
  private readonly base: TiledSurface;
  private readonly live: Map<TileKey, Tile>;
  private readonly touched = new Set<TileKey>();
  private readonly stroke: StrokeCoverage | null;
  private readonly mixer: LiveDabStroke | null;
  private readonly mixerInit: MixerStrokeInit | null = null;
  private readonly retouch: RetouchStrokeInit | null = null;
  /** Writes a mask's RGBA view back (sequential retouching on a mask). */
  private readonly flushView: (() => void) | null = null;
  private started = false;
  /** Mixer tiles written since the last update: they get new tile objects so the compositor sees them change. */
  private readonly fresh = new Set<TileKey>();
  private last: StrokePoint | null = null;
  private closed = false;
  /** Brush and eraser strokes on a 16- or 32-bit document: the deep samples of each touched tile. */
  private readonly deep: 16 | 32 | null;
  private readonly liveDeep = new Map<TileKey, DeepSamples>();
  /**
   * Mixer Brush, Smudge and Sponge on a 16- or 32-bit layer: they read and write float working
   * tiles on the 8-bit 0..255 sRGB-encoded scale, which keep the fractions bytes would round away.
   */
  private readonly dabDeep: 16 | 32 | null;
  private readonly work = new Map<TileKey, Float32Array>();
  private readonly workRead = new Map<TileKey, Float32Array | null>();

  constructor(
    private readonly controller: ImageEditorController,
    readonly target: { id: string; channel: LayerTarget; surface: TiledSurface },
    stroke: StrokeCoverage | MixerStrokeInit | RetouchStrokeInit,
    private readonly apply: StrokeApply,
    /** Composite brush / eraser strokes at this bit depth (layers only); `null` for 8 bits. */
    depth: 16 | 32 | null = null
  ) {
    const coverage = stroke instanceof StrokeCoverage || ('kind' in stroke && stroke.kind === 'coverage');
    // Masks paint at depth with the brush and eraser (retouching on a mask stays 8-bit).
    this.deep = depth && coverage && (target.surface.channels === 4 || stroke instanceof StrokeCoverage) ? depth : null;
    this.dabDeep = depth && !coverage && target.surface.channels === 4 ? depth : null;
    this.before = controller._captureForStroke();
    this.base = target.surface;
    this.live = new Map(this.base.tiles);
    if (stroke instanceof StrokeCoverage) {
      this.stroke = stroke;
      this.mixer = null;
    } else if ('kind' in stroke && stroke.kind === 'coverage') {
      this.stroke = stroke.coverage;
      this.mixer = null;
      this.retouch = stroke;
    } else if ('kind' in stroke) {
      this.stroke = null;
      this.retouch = stroke;
      if (this.base.channels === 1) {
        const view = rgbaViewOfGrey(this.mixerPixels());
        this.mixer = stroke.create(view.target);
        this.flushView = view.flush;
      } else this.mixer = stroke.create(this.mixerPixels());
    } else {
      this.stroke = null;
      this.mixer = stroke.create(this.mixerPixels());
      this.mixerInit = stroke;
    }
  }

  /** The pre-stroke tile as a float working tile (cached; `null`: transparent). */
  private readWork(key: TileKey): Float32Array | null {
    if (!this.workRead.has(key)) this.workRead.set(key, workTileOf(this.base.tiles.get(key)));
    return this.workRead.get(key)!;
  }

  /** Clone, healing and the spot-heal trail at depth: `paint` through the coverage on the float working tile. */
  private retouchDeepTile(key: TileKey, tx: number, ty: number, paint: RetouchPaint, options: { into?: Float32Array; region?: CropBox }): DeepSamples {
    const r = this.retouch as Extract<RetouchStrokeInit, { kind: 'coverage' }>;
    const read = this.readWork(key);
    const out = applyRetouchToTile(this.stroke!.coverage, read ?? new Float32Array(TILE * TILE * 4), 4, tx, ty, paint, r.apply, options);
    this.work.set(key, out);
    const d = deepOfWorkTile(out, this.deep!, read, this.base.tiles.get(key));
    this.liveDeep.set(key, d);
    this.live.set(key, { data: proxyOf(d, 4), uniform: null, deep: d });
    return d;
  }

  /** The new tile of a coverage stroke over the pre-stroke tile `src`. */
  private compositeTile(src: Uint8ClampedArray, tx: number, ty: number, options: { into?: Uint8ClampedArray; region?: CropBox } = {}, paint?: RetouchPaint): Uint8ClampedArray {
    const r = this.retouch;
    if (r && r.kind === 'coverage') return applyRetouchToTile(this.stroke!.coverage, src, this.base.channels, tx, ty, paint ?? r.paint(), r.apply, options);
    return applyStrokeToTile(this.stroke!.coverage, src, this.base.channels, tx, ty, this.apply, options);
  }

  /** The live pixels a mixer stroke reads and writes; base tiles are copied on first write. */
  private mixerPixels(): MixerTarget {
    const a = this.apply;
    const depth = this.dabDeep;
    if (depth) {
      const read = (key: TileKey) => this.readWork(key);
      return {
        offset: a.offset,
        lockTransparency: a.lockTransparency,
        selection: a.selection,
        readTile: (tx, ty) => {
          const key = tileKey(tx, ty);
          return this.work.get(key) ?? read(key);
        },
        writeTile: (tx, ty) => {
          const key = tileKey(tx, ty);
          if (!this.touched.has(key)) {
            this.work.set(key, read(key)?.slice() ?? new Float32Array(TILE * TILE * 4));
            this.touched.add(key);
          }
          this.fresh.add(key);
          return this.work.get(key)!;
        },
      };
    }
    return {
      offset: a.offset,
      lockTransparency: a.lockTransparency,
      selection: a.selection,
      readTile: (tx, ty) => this.live.get(tileKey(tx, ty))?.data ?? (this.base.defaultValue ? defaultTile(this.base) : null),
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

  get layerId(): string {
    return this.target.id;
  }

  /** Adds input points (document pixels); the stack shows the stroke so far. */
  push(points: readonly StrokePoint[]): void {
    if (this.closed || !points.length) return;
    if (!this.started) {
      this.started = true;
      if (this.retouch?.kind === 'coverage') this.retouch.start(points[0]);
    }
    this.last = points[points.length - 1];
    const rects = this.mixer ? this.mixer.push(points) : this.stroke!.push(points);
    this.flushView?.();
    this.update(rects);
  }

  private update(rects: CropBox[]): void {
    if (!rects.length) return;
    const ch = this.base.channels;
    if (this.mixer) {
      if (this.dabDeep) {
        // Show the working tiles as deep tiles (their 8-bit rendering on screen).
        for (const key of this.fresh) {
          const d = deepOfWorkTile(this.work.get(key)!, this.dabDeep, this.workRead.get(key) ?? null, this.base.tiles.get(key));
          this.liveDeep.set(key, d);
          this.live.set(key, { data: proxyOf(d, 4), uniform: null, deep: d });
        }
      } else for (const key of this.fresh) this.live.set(key, { data: this.live.get(key)!.data, uniform: null });
      this.fresh.clear();
      this.controller._strokeUpdate(this.target.id, this.target.channel, new TiledSurfaceClass(ch, new Map(this.live), this.base.defaultValue), rects);
      return;
    }
    const stroke = this.stroke!;
    // Per target tile, the union of the new dabs inside it: only that part is recomputed.
    const regions = new Map<TileKey, { tx: number; ty: number; r: CropBox }>();
    for (const r of rects) {
      for (const t of tilesInRect({ x: r.x - this.apply.offset.x, y: r.y - this.apply.offset.y, width: r.width, height: r.height })) {
        const key = tileKey(t.tx, t.ty);
        const cur = regions.get(key);
        regions.set(key, { tx: t.tx, ty: t.ty, r: cur ? unionRect(cur.r, r)! : r });
      }
    }
    for (const [key, { tx, ty, r }] of regions) {
      if (this.deep) {
        // At 16 or 32 bits: composite the deep samples and show their 8-bit rendering.
        const rt = this.retouch;
        const paint = rt?.kind === 'coverage' ? rt.paint() : null;
        if (paint && paint.kind !== 'tone') {
          const prevWork = this.touched.has(key) ? this.work.get(key) : undefined;
          this.touched.add(key);
          this.retouchDeepTile(key, tx, ty, paint, prevWork ? { into: prevWork, region: r } : {});
          continue;
        }
        const src = tileSamples(this.base.tiles.get(key), ch, this.deep, this.base.defaultValue);
        const prev = this.touched.has(key) ? this.liveDeep.get(key) : undefined;
        this.touched.add(key);
        const opts = prev ? { into: prev, region: r, channels: ch } : { channels: ch };
        const d =
          rt?.kind === 'coverage' && paint?.kind === 'tone'
            ? applyToneToDeepTile(stroke.coverage, src, tx, ty, paint.tone, rt.apply, opts)
            : applyStrokeToDeepTile(stroke.coverage, src, tx, ty, this.apply, opts);
        this.liveDeep.set(key, d);
        this.live.set(key, { data: proxyOf(d, ch), uniform: null, deep: d });
        continue;
      }
      const src = this.base.tiles.get(key)?.data ?? defaultTile(this.base);
      const prev = this.touched.has(key) ? this.live.get(key)?.data : undefined;
      this.touched.add(key);
      const data = this.compositeTile(src, tx, ty, prev ? { into: prev, region: r } : {});
      this.live.set(key, { data, uniform: null });
    }
    this.controller._strokeUpdate(this.target.id, this.target.channel, new TiledSurfaceClass(ch, new Map(this.live), this.base.defaultValue), rects);
  }

  /** Finishes the stroke (one undo step) and returns what changed. */
  end(): PaintStrokeResult {
    if (this.closed) throw new LayerOperationError('This stroke has already ended.');
    const last = this.last ?? undefined;
    const rects = this.mixer ? this.mixer.finish(last) : this.stroke!.finish(last);
    this.flushView?.();
    this.update(rects);
    this.closed = true;
    const ch = this.base.channels;
    const r = this.retouch;
    if (r?.kind === 'coverage' && r.finalPaint) {
      // Healing: redo every touched tile from the pre-stroke pixels with the final paint.
      const final = r.finalPaint(this.stroke!.coverage);
      if (final) {
        for (const key of this.touched) {
          const { tx, ty } = tileCoord(key);
          if (this.deep) {
            this.retouchDeepTile(key, tx, ty, final, {});
            continue;
          }
          const src = this.base.tiles.get(key)?.data ?? defaultTile(this.base);
          this.live.set(key, { data: this.compositeTile(src, tx, ty, {}, final), uniform: null });
        }
      }
    }
    const tiles = new Map(this.base.tiles);
    let changed = false;
    for (const key of this.touched) {
      const live = this.live.get(key)!;
      const deep = this.liveDeep.get(key);
      const tile = deep ? deepTile(deep, ch, this.base.defaultValue) : finishTile(live.data, ch, this.base.defaultValue);
      const prev = this.base.tiles.get(key);
      if (tile) tiles.set(key, tile);
      else tiles.delete(key);
      if (!sameTile(prev, tile)) changed = true;
    }
    const surface = changed ? new TiledSurfaceClass(ch, tiles, this.base.defaultValue) : null;
    const mixerLoad = this.mixerInit ? this.mixerInit.end((this.mixer as MixerStroke).load) : undefined;
    this.controller._strokeCommit(this.before, this.target.id, this.target.channel, surface);
    const b = this.mixer ? this.mixer.bounds : this.stroke!.coverage.bounds;
    const result: PaintStrokeResult = { layerId: this.target.id, channel: this.target.channel, bounds: changed ? b : null, dabs: (this.mixer ?? this.stroke!).dabCount };
    if (mixerLoad) result.mixerLoad = mixerLoad;
    if (r?.result) Object.assign(result, r.result());
    return result;
  }

  /** Abandons the stroke and restores the layer. */
  cancel(): void {
    if (this.closed) return;
    this.closed = true;
    this.controller._strokeCommit(this.before, this.target.id, this.target.channel, null);
  }
}

/**
 * A region of a surface as floats on the working tiles' 0..255 scale (RGBA sRGB-encoded, or one
 * coverage value per pixel): deep samples at `depth`, else the 8-bit values.
 */
function workRegionOf(surface: TiledSurface, rect: CropBox, depth: 16 | 32 | null): Float32Array {
  if (!depth) return Float32Array.from(readRegion(surface, rect));
  const d = readDeepRegion(surface, rect, depth);
  const out = new Float32Array(d.length);
  if (d instanceof Uint16Array) {
    for (let i = 0; i < d.length; i++) out[i] = d[i] / 257;
    return out;
  }
  const ch = surface.channels;
  for (let i = 0; i < d.length; i++) out[i] = (ch === 4 && (i & 3) !== 3 ? srgbEncode(d[i]) : d[i]) * 255;
  return out;
}

/** A layer tile as a float working tile on the 0..255 sRGB-encoded scale (`null`: transparent). */
function workTileOf(tile: Tile | undefined): Float32Array | null {
  if (!tile) return null;
  const d = tile.deep;
  const out = new Float32Array(TILE * TILE * 4);
  if (d instanceof Uint16Array) for (let i = 0; i < d.length; i++) out[i] = d[i] / 257;
  else if (d instanceof Float32Array) {
    for (let i = 0; i < d.length; i += 4) {
      out[i] = srgbEncode(d[i]) * 255;
      out[i + 1] = srgbEncode(d[i + 1]) * 255;
      out[i + 2] = srgbEncode(d[i + 2]) * 255;
      out[i + 3] = d[i + 3] * 255;
    }
  } else out.set(tile.data);
  return out;
}

/**
 * A float working tile back to deep samples at `depth` (16-bit clamps; 32-bit keeps colour above
 * 1). Pixels still equal to `read` (the tile as the stroke first read it) take `base`'s exact
 * samples, so the float round trip never touches pixels the tool left alone.
 */
function deepOfWorkTile(w: Float32Array, depth: 16 | 32, read: Float32Array | null, base: Tile | undefined): DeepSamples {
  const orig = read && base ? tileSamples(base, 4, depth, 0) : null;
  const out = depth === 16 ? new Uint16Array(w.length) : new Float32Array(w.length);
  for (let i = 0; i < w.length; i += 4) {
    if (orig && w[i] === read![i] && w[i + 1] === read![i + 1] && w[i + 2] === read![i + 2] && w[i + 3] === read![i + 3]) {
      out[i] = orig[i];
      out[i + 1] = orig[i + 1];
      out[i + 2] = orig[i + 2];
      out[i + 3] = orig[i + 3];
      continue;
    }
    if (depth === 16) {
      for (let c = 0; c < 4; c++) {
        const v = Math.round(w[i + c] * 257);
        out[i + c] = v <= 0 ? 0 : v >= 65535 ? 65535 : v;
      }
      continue;
    }
    out[i] = srgbDecode(w[i] / 255);
    out[i + 1] = srgbDecode(w[i + 1] / 255);
    out[i + 2] = srgbDecode(w[i + 2] / 255);
    const al = w[i + 3] / 255;
    out[i + 3] = al <= 0 ? 0 : al >= 1 ? 1 : al;
  }
  return out;
}

/**
 * `next` with deep samples kept on pixel layers (and their masks) an 8-bit operation rewrote from
 * `prev`: see `keepDeepSamples`. Layers whose surfaces did not change are returned as they are.
 */
function keepDeepLayers(prev: readonly ImageLayer[], next: ImageLayer[]): ImageLayer[] {
  const before = new Map<string, ImageLayer>();
  for (const l of flattenLayers(prev)) before.set(l.id, l);
  let out = next;
  for (const l of flattenLayers(next)) {
    const p = before.get(l.id);
    if (!p || p === l) continue;
    let layer: ImageLayer = l;
    if (l.type === 'pixel' && p.type === 'pixel' && l.surface !== p.surface) {
      const surface = keepDeepSamples(p.surface, l.surface);
      if (surface !== l.surface) layer = { ...l, surface };
    }
    const m = layer.mask;
    const pm = p.mask;
    if (m && pm && m.surface !== pm.surface) {
      const surface = keepDeepSamples(pm.surface, m.surface);
      if (surface !== m.surface) layer = { ...layer, mask: { ...m, surface } } as ImageLayer;
    }
    if (layer !== l) out = mapLayer(out, l.id, () => layer);
  }
  return out;
}

function sameTile(a: Tile | undefined, b: Tile | null): boolean {
  if (!a || !b) return !a && !b;
  if (a === b) return true;
  if (a.deep || b.deep) {
    if (!a.deep || !b.deep || a.deep.constructor !== b.deep.constructor || a.deep.length !== b.deep.length) return false;
    for (let i = 0; i < a.deep.length; i++) if (a.deep[i] !== b.deep[i]) return false;
    return true;
  }
  if (a.uniform !== null || b.uniform !== null) return a.uniform === b.uniform;
  for (let i = 0; i < a.data.length; i++) if (a.data[i] !== b.data[i]) return false;
  return true;
}

/** Where a new annotation goes. */
export interface AnnotationPlacement {
  /** Put the annotation layer directly above this layer (default: the top of the stack). */
  aboveId?: string;
}

/** The image a history entry was recorded against. */
interface SourceSnapshot {
  sourceUrl: string | null;
  element: CanvasImageSource | null;
  dimensions: ImageDimensions;
}

/**
 * Undo/redo entry: the document as immutable objects. Layers, surfaces, tiles and selections are
 * shared with the other entries and the current state, so an entry costs about the tiles it changed.
 */
interface HistoryEntry {
  layers: ImageLayer[];
  activeLayerId: string | null;
  activeTarget: LayerTarget;
  crop: CropBox | null;
  transform: ImageTransform;
  outputOpacity: number;
  legacyOutputBlur?: number;
  globalLight?: GlobalLight;
  patterns?: EffectPattern[];
  selection: SelectionMask | null;
  selectionRecipe?: SelectionRecipeStep[];
  channels?: AlphaChannel[];
  paths?: DocumentPath[];
  source: SourceSnapshot;
  bitDepth?: BitDepth;
  colorProfile?: DocumentColorProfile;
  colorMode?: DocumentColorMode;
}

export const DEFAULT_ADJUSTMENTS: ImageAdjustments = DEFAULT_ADJUSTMENTS_VALUES;

/**
 * Fills in defaults for stored adjustments. A stored object without `process` was saved before
 * process versions existed and keeps the legacy rendering.
 */
export function normalizeStoredAdjustments(stored: Partial<ImageAdjustments> | undefined | null): ImageAdjustments {
  if (!stored) return { ...DEFAULT_ADJUSTMENTS };
  const out: ImageAdjustments = {
    ...DEFAULT_ADJUSTMENTS,
    ...stored,
    process: normalizeProcessVersion(stored.process),
  };
  // Layers are deep-copied and cleaned; an empty or missing list is left out entirely.
  const layers = normalizeAdjustmentLayers(stored.layers);
  if (layers.length) out.layers = layers;
  else delete out.layers;
  return out;
}

const isLayered = (data: { version?: unknown } | null | undefined): data is SerializedLayeredImageEditorState =>
  Boolean(data && data.version === LAYERED_SCHEMA_VERSION && Array.isArray((data as { layers?: unknown }).layers));

/**
 * Brings a stored editor state of any schema version to a clean state of the same family:
 * version 1 (and a missing version) has no adjustment layers, version 2 has them, and both stay
 * in the document-level schema so old states load and render exactly as before. Version 3
 * (layers) is returned with its document fields cleaned. To lift a v1 / v2 state into layers,
 * use {@link migrateToLayeredState}.
 */
export function migrateSerializedImageEditorState(
  data: Partial<SerializedImageEditorState> & { version?: number }
): SerializedImageEditorState {
  if (isLayered(data)) {
    const out: SerializedLayeredImageEditorState = {
      ...data,
      crop: data.crop ? { ...data.crop } : null,
      transform: { ...DEFAULT_TRANSFORM, ...data.transform },
      opacity: typeof data.opacity === 'number' ? Math.min(1, Math.max(0, data.opacity)) : 1,
      assets: { ...(data.assets ?? {}) },
      activeLayerId: typeof data.activeLayerId === 'string' ? data.activeLayerId : null,
    };
    return out;
  }
  const legacy = data as Partial<LegacySerializedImageEditorState>;
  const adjustments = normalizeStoredAdjustments(legacy.adjustments);
  return {
    version: adjustments.layers?.length ? 2 : 1,
    crop: legacy.crop ? { ...legacy.crop } : null,
    transform: { ...DEFAULT_TRANSFORM, ...legacy.transform },
    adjustments: serializeAdjustments(adjustments),
    depthMask: {
      ...DEFAULT_DEPTH_MASK,
      ...legacy.depthMask,
      depthRange: [...(legacy.depthMask?.depthRange ?? DEFAULT_DEPTH_MASK.depthRange)] as [number, number],
    },
    annotations: JSON.parse(JSON.stringify(legacy.annotations ?? [])),
    ...(legacy.selection ? { selection: { ...legacy.selection } } : {}),
  };
}

/**
 * Lifts a stored state of any version into the layered schema (v3) for a canvas of
 * `width × height`: the source becomes the Background layer with the base sliders as its
 * `develop` filter and the depth mask as its parametric mask, adjustment layers go above it and
 * annotations on top (see `layersFromLegacy`).
 */
export function migrateToLayeredState(
  data: Partial<SerializedImageEditorState> & { version?: number },
  size: ImageDimensions
): SerializedLayeredImageEditorState {
  const clean = migrateSerializedImageEditorState(data);
  if (isLayered(clean)) return clean;
  const stack = layersFromLegacy(clean, Math.round(size.width), Math.round(size.height));
  const { layers, assets } = serializeLayers(stack.layers);
  const out: SerializedLayeredImageEditorState = {
    version: LAYERED_SCHEMA_VERSION,
    width: Math.round(size.width),
    height: Math.round(size.height),
    layers,
    assets,
    activeLayerId: null,
    crop: clean.crop,
    transform: clean.transform,
    opacity: stack.outputOpacity,
  };
  if (stack.legacyOutputBlur !== undefined) out.legacyOutputBlur = stack.legacyOutputBlur;
  if (clean.selection) out.selection = clean.selection;
  return out;
}

export const DEFAULT_TRANSFORM: ImageTransform = DEFAULT_TRANSFORM_VALUES;

export const DEFAULT_DEPTH_MASK: DepthMaskOptions = DEFAULT_DEPTH_MASK_VALUES;

const DEVELOP_KEYS = ['brightness', 'contrast', 'saturation', 'exposure', 'temperature', 'tint'] as const;

/**
 * ImageEditorController manages the complete lifecycle, canvas rendering pipeline,
 * tool interaction states, undo/redo history, serialization, and image export.
 */
/** The combine fields of a shape command, for its recipe step. */
function combineFields(o: SelectionCommandOptions): RecipeCombine {
  return { ...(o.mode && o.mode !== 'replace' ? { mode: o.mode } : {}), ...(o.feather && o.feather > 0 ? { feather: o.feather } : {}), ...(o.invert ? { invert: true } : {}) };
}

function shapeStepFields(o: SelectionCommandOptions & ShapeSelectionOptions): RecipeCombine & { antiAlias?: boolean } {
  return { ...(o.antiAlias === false ? { antiAlias: false } : {}), ...combineFields(o) };
}

function samplingFields(o: SampleOptions): RecipeSampling {
  return { ...(o.sample && o.sample !== 'composite' ? { sample: o.sample } : {}), ...(o.sampleMerged ? { sampleMerged: true } : {}) };
}

/** A pixel command's own options (tolerance, fuzziness, …) as JSON, without the combine and sampling ones. */
function stepOptions(o: object): Record<string, unknown> {
  const { mode: _m, feather: _f, invert: _i, sample: _s, sampleMerged: _sm, pixels: _p, ...rest } = o as Record<string, unknown>;
  return JSON.parse(JSON.stringify(rest));
}

/** The recipe after a recorded step: a replacing shape starts one; others extend it; a frozen selection stays frozen. */
function recipeAfter(prev: SelectionRecipeStep[] | null, prevSel: SelectionMask | null, step: SelectionRecipeStep): SelectionRecipeStep[] | null {
  const replaces = step.op === 'all' || (isShapeStep(step) && ((step as RecipeCombine).mode ?? 'replace') === 'replace');
  if (replaces || !prevSel?.bounds) return [step];
  return prev ? [...prev, step] : null;
}

/** A stored recipe, or null when it is missing or damaged (the selection is then frozen). */
function readStoredRecipe(raw: unknown): SelectionRecipeStep[] | null {
  if (!Array.isArray(raw) || !raw.length) return null;
  try {
    return raw.map((s, i) => readRecipeStep(s, `selectionRecipe[${i}]`));
  } catch {
    return null;
  }
}

export class ImageEditorController {
  private state: ImageEditorState;
  private renderer: ImageEditorRenderer;
  private imageElement: CanvasImageSource | null = null;
  private listeners = new Set<(state: ImageEditorState) => void>();
  private histogramListeners = new Set<(histogram: ImageHistogram | null) => void>();
  private onStateChange?: (state: ImageEditorState) => void;

  // History stacks
  private undoStack: HistoryEntry[] = [];
  private redoStack: HistoryEntry[] = [];
  private maxHistoryDepth: number;
  private maxHistoryBytes: number;
  private isApplyingHistory = false;
  private initialSnapshot: HistoryEntry;
  /** Pixels the selection tools sample (host-provided or read back from the source). */
  private samplePixels: PixelBuffer | null = null;
  private samplePixelsOverride = false;
  /** Decoded source pixels (the Background's surface), by the buffer or element they came from. */
  private sourceSurfaces = new WeakMap<object, PixelSurface>();
  private viewKey: unknown[] = [];
  /** For `compositePixels` and mask evaluation (the renderer keeps its own for the viewport). */
  private compositor = new LayerCompositor();
  /** The segmentation provider behind `selectSubject` (see `setSegmentationProvider`). */
  private segmentation: SegmentationProvider | null = null;
  /** The generative fill provider behind `generativeFill` (see `setGenerativeFillProvider`). */
  private generativeFillModel: GenerativeFillProvider | null = null;
  private selectionWorker: SelectionWorkerClient | null = null;
  private documentOpener: DocumentOpener | null = null;
  /** The effects provider slot (see `setEffectsProvider`). */
  public readonly effects = new EffectsSlot();
  /** Renders provider effects: effect smart filter results and effect layers. */
  public readonly effectsEngine: ImageEffectsEngine = new ImageEffectsEngine({ slot: this.effects });
  private effectRefresh: 'none' | 'incomplete' | 'all' = 'none';

  constructor(options: ImageEditorOptions = {}) {
    this.brushLibrary = options.brushLibrary ?? createBrushLibrary();
    this.brushPreview = options.brushPreview ?? null;
    // A new provider redraws every effect filter (after construction, for one given here); a
    // finished render redraws the surfaces waiting for it.
    this.effects.subscribe(() => this.queueEffectRefresh('all'));
    this.effectsEngine.subscribe(() => this.queueEffectRefresh('incomplete'));
    if (options.effects) this.effects.set(options.effects);
    if (options.segmentation) this.segmentation = options.segmentation;
    if (options.generativeFill) this.generativeFillModel = options.generativeFill;
    if (options.selectionWorker) this.selectionWorker = new SelectionWorkerClient(options.selectionWorker);
    if (options.openDocument) this.documentOpener = options.openDocument;
    this.maxHistoryDepth = options.maxHistoryDepth ?? 50;
    if (options.textShaper !== undefined) this.textShaperValue = options.textShaper;
    this.maxHistoryBytes = options.maxHistoryBytes ?? 512 * 1024 * 1024;
    this.onStateChange = options.onStateChange;
    this.renderer = new ImageEditorRenderer();
    this.renderer.onPreviewHistogram = (histogram) => {
      this.histogramListeners.forEach((l) => l(histogram));
    };
    this.renderer.layerSources = {
      surfaceOf: (layer) => this.surfaceOf(layer),
      sourceIsOpaque: () => this.sourceIsOpaque(),
      version: () => `${this.sourceVersion()}:${this.patternsVersion()}`,
      globalLight: () => this.state.globalLight,
      pattern: (id) => this.state.patterns?.find((p) => p.id === id) ?? null,
    };

    this.state = {
      sourceUrl: typeof options.image === 'string' ? options.image : null,
      imageDimensions: { width: 800, height: 600 },
      crop: null,
      transform: { ...DEFAULT_TRANSFORM },
      adjustments: { ...DEFAULT_ADJUSTMENTS },
      depthMask: { ...DEFAULT_DEPTH_MASK },
      annotations: [],
      selectedAnnotationId: null,
      activeTool: 'select',
      zoom: 1,
      pan: { x: 0, y: 0 },
      isOriginalCompared: false,
      selection: null,
      quickMask: false,
      layers: [],
      activeLayerId: null,
      activeTarget: 'pixels',
      outputOpacity: 1,
      paint: { brush: { ...DEFAULT_BRUSH }, foreground: '#000000', background: '#ffffff', paint: { type: 'color', color: '#000000' }, mixer: { ...DEFAULT_MIXER }, mixerLoad: EMPTY_MIXER_LOAD, retouch: { ...DEFAULT_RETOUCH }, cloneSource: null, cloneTransform: { ...IDENTITY_CLONE_TRANSFORM } },
      fit: options.fit ?? 'margin',
    };

    if (options.image instanceof Object && 'width' in options.image) {
      this.imageElement = options.image as CanvasImageSource;
      this.state.sourceUrl = (options.image as any).src || null;
      this.state.imageDimensions = {
        width: (options.image as any).naturalWidth || (options.image as any).width || 800,
        height: (options.image as any).naturalHeight || (options.image as any).height || 600,
      };
    }

    this.applyStored(options.initialState ?? {});
    if (options.initialState?.selection) {
      try {
        this.state.selection = normalizeSelection(deserializeSelection(options.initialState.selection));
        if (this.state.selection) this.state.selectionRecipe = readStoredRecipe(options.initialState.selectionRecipe);
      } catch {
        // A damaged selection is dropped; the rest of the state still loads.
      }
    }
    if (options.initialState?.channels) {
      const channels = deserializeChannels(options.initialState.channels, this.naturalSize, this.lastLoadProblems);
      if (channels.length) this.state.channels = channels;
    }

    this.initialSnapshot = this.captureHistoryEntry();

    if (typeof options.image === 'string') {
      this.loadImage(options.image);
    }
  }

  // --- Image Loading ---

  /**
   * Loads a new source image and makes it the baseline that `reset()` returns to.
   * Does not record history; use `applyInpaintedImage` / `applyBackgroundRemovedImage`
   * for undoable source replacement.
   */
  public async loadImage(src: string | HTMLImageElement): Promise<void> {
    // Keep the URL visible synchronously (UI bindings compare against it while loading).
    this.abandonContents();
    if (typeof src === 'string') this.state.sourceUrl = src;
    const source = await this.resolveSource(src);
    const prev = this.state.imageDimensions;
    this.imageElement = source.element;
    this.state.sourceUrl = source.sourceUrl;
    this.state.imageDimensions = source.dimensions;
    if (!this.samplePixelsOverride) this.samplePixels = null;
    if (prev.width !== source.dimensions.width || prev.height !== source.dimensions.height) {
      // A crop of the whole image (the crop tool's starting box, made before the image's size was
      // known) stays the whole image; a real crop is kept as it is.
      const c = this.state.crop;
      if (c && c.x === 0 && c.y === 0 && c.width === prev.width && c.height === prev.height) {
        this.state.crop = { x: 0, y: 0, width: source.dimensions.width, height: source.dimensions.height };
      }
      // Masks lifted from v1 / v2 documents follow the image, as they did when they were resampled at render.
      this.state.layers = resizeLegacyMasks(this.state.layers, prev, source.dimensions);
    }
    this.dropMismatchedSelection();

    this.initialSnapshot = this.captureHistoryEntry();
    this.notify();
  }

  private async resolveSource(src: string | HTMLImageElement): Promise<SourceSnapshot> {
    if (typeof src === 'string') {
      try {
        const img = await this.renderer.imageCache.get(src);
        return {
          sourceUrl: src,
          element: img,
          dimensions: {
            width: img.naturalWidth || img.width || 800,
            height: img.naturalHeight || img.height || 600,
          },
        };
      } catch {
        // In SSR / non-DOM environments, retain current dimensions
        return { sourceUrl: src, element: null, dimensions: { ...this.state.imageDimensions } };
      }
    }
    return {
      sourceUrl: (src as any).src || null,
      element: src,
      dimensions: {
        width: src.naturalWidth || src.width || 800,
        height: src.naturalHeight || src.height || 600,
      },
    };
  }

  public getImageElement(): CanvasImageSource | null {
    return this.imageElement;
  }

  // --- State & Subscription ---

  public getState(): ImageEditorState {
    this.syncViews();
    return this.state;
  }

  public subscribe(listener: (state: ImageEditorState) => void): () => void {
    this.syncViews();
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Where layer pixels changed since the last viewport render, when only strokes changed them
   * (the renderer then recomposites just those rectangles); `'all'` after any other change.
   */
  private pendingDirty: CropBox[] | 'all' = 'all';

  private notify(strokeRects?: CropBox[]): void {
    // Stroke frames change pixels after the stroke's history step was recorded.
    if (strokeRects) this.docRevision++;
    if (strokeRects && this.pendingDirty !== 'all') this.pendingDirty.push(...strokeRects);
    else if (!strokeRects) this.pendingDirty = 'all';
    this.syncViews();
    this.syncDisplay();
    const currentState = { ...this.state };
    this.onStateChange?.(currentState);
    this.listeners.forEach((l) => l(currentState));
    // An undo or redo can bring back a smart object drawn while its effects were rendering.
    if (this.effects.provider) this.queueEffectRefresh('incomplete');
  }

  // --- Provider effects ---

  private queueEffectRefresh(kind: 'incomplete' | 'all'): void {
    const queued = this.effectRefresh !== 'none';
    if (kind === 'all' || this.effectRefresh === 'none') this.effectRefresh = kind;
    if (queued) return;
    queueMicrotask(() => {
      const all = this.effectRefresh === 'all';
      this.effectRefresh = 'none';
      this.refreshEffectSurfaces(all);
    });
  }

  /**
   * Renders smart objects with effect filters again: every one (`all`, after the provider changed)
   * or those drawn while a result was rendering, once it is in. A cache refresh: no undo step.
   */
  private refreshEffectSurfaces(all: boolean): void {
    let changed = false;
    const canvas = this.canvasSize;
    const walk = (layers: readonly ImageLayer[]): readonly ImageLayer[] => {
      let out: ImageLayer[] | null = null;
      layers.forEach((l, i) => {
        let next: ImageLayer = l;
        if (l.type === 'group') {
          const children = walk(l.children);
          if (children !== l.children) next = { ...l, children: children as ImageLayer[] };
        } else if (l.type === 'smart' && l.smartFilters?.filters.some((f) => f.kind === 'effect') && (all || isSmartSurfaceIncomplete(l.surface))) {
          try {
            const r = rerenderSmartObject(l, canvas);
            // While results are still rendering, keep the surface: the next refresh replaces it.
            if (all || !isSmartSurfaceIncomplete(r.surface)) next = r;
          } catch {
            // Contents that cannot be rendered here keep their stored pixels.
          }
        }
        if (next !== l) {
          out ??= [...layers];
          out[i] = next;
          changed = true;
        }
      });
      return out ?? layers;
    };
    const next = walk(this.state.layers);
    if (!changed) return;
    this.state.layers = next as ImageLayer[];
    this.notify();
  }

  /** The registered segmentation provider, or `null` (then `selectSubject` finds the most salient subject without a model). */
  public get segmentationProvider(): SegmentationProvider | null {
    return this.segmentation;
  }

  /**
   * Runs the long selections in a Web Worker made by `factory` (or with `null`, on the page again).
   * A worker that is cancelled or fails is replaced by a fresh one on the next job.
   */
  public setSelectionWorker(factory: SelectionWorkerFactory | null): void {
    this.selectionWorker?.terminate();
    this.selectionWorker = factory ? new SelectionWorkerClient(factory) : null;
  }

  /** Sets (or with `null` removes) how new documents are opened (see `DocumentOpener`). Not an edit. */
  public setDocumentOpener(opener: DocumentOpener | null): void {
    if (this.documentOpener === opener) return;
    this.documentOpener = opener;
    this.notify();
  }

  /** Whether the host can open new documents (the New Document outputs are available). */
  public get canOpenDocuments(): boolean {
    return this.documentOpener !== null;
  }

  /**
   * A new one-layer document from the selection (or `options.selection`) on a pixel layer
   * (`layerId`, default the active one), the size of this image: the selected pixels on
   * transparency, or with `withMask` the whole layer masked by the selection. This document is
   * not changed. `decontaminate` (0..100) cleans the soft edge's colours as the new-layer
   * outputs do.
   */
  public documentFromSelection(
    options: { layerId?: string; withMask?: boolean; selection?: SelectionMask | null; decontaminate?: number; radius?: number } = {}
  ): SerializedLayeredImageEditorState {
    const id = options.layerId ?? this.state.activeLayerId;
    if (!id) throw new LayerOperationError('No layer given and none is active; pass layerId (see list_layers).');
    const layer = requireLayer(this.state.layers, id).layer;
    if (layer.type !== 'pixel') throw new LayerOperationError(`A new document needs a pixel layer; "${id}" is a ${layer.type} layer.`);
    const sel = options.selection ?? this.state.selection;
    if (!sel?.bounds) throw new LayerOperationError('Nothing is selected; select what goes in the new document first.');
    const { width, height } = this.naturalSize;
    const surface = this.surfaceOf(layer);
    let copy: PixelLayer;
    if (options.withMask) {
      let mask = this.maskFromSelection(sel);
      if (layer.offset.x || layer.offset.y) mask = { ...mask, surface: translateSurface(mask.surface, -layer.offset.x, -layer.offset.y) };
      copy = { ...layer, id: newLayerId(), surface, mask };
    } else {
      const sb = sel.bounds;
      const src = { x: sb.x - layer.offset.x, y: sb.y - layer.offset.y, width: sb.width, height: sb.height };
      const px = readRegion(surface, src);
      const data = sel.data;
      for (let y = 0; y < sb.height; y++) {
        for (let x = 0; x < sb.width; x++) px[(y * sb.width + x) * 4 + 3] = Math.round(px[(y * sb.width + x) * 4 + 3] * (data[(sb.y + y) * width + sb.x + x] / 255));
      }
      copy = { ...layer, id: newLayerId(), surface: surfaceFromPixels({ width: src.width, height: src.height, data: px }, 4, src.x, src.y) };
      delete copy.mask;
    }
    delete copy.source;
    copy.visible = true;
    const amount = Math.min(100, Math.max(0, options.decontaminate ?? 0)) / 100;
    if (amount > 0) copy = { ...copy, surface: this.decontaminatedSurface(copy, layer, sel, amount, Math.max(4, options.radius ?? 0)) };
    const { layers, assets, smartContents } = serializeLayers([copy]);
    const out: SerializedLayeredImageEditorState = {
      version: LAYERED_SCHEMA_VERSION,
      width,
      height,
      layers,
      assets,
      activeLayerId: copy.id,
      crop: null,
      transform: { ...DEFAULT_TRANSFORM },
      opacity: 1,
    };
    if (smartContents) out.smartContents = smartContents;
    if (this.state.bitDepth === 16 || this.state.bitDepth === 32) out.bitDepth = this.state.bitDepth;
    if (this.state.colorProfile) out.colorProfile = serializeColorProfile(this.state.colorProfile);
    if (this.state.colorMode) out.colorMode = serializeColorMode(this.state.colorMode);
    return out;
  }

  /** Whether the long selections run in a worker. */
  public get hasSelectionWorker(): boolean {
    return this.selectionWorker !== null;
  }

  /**
   * Runs a long selection job on `pixels`: in the worker when there is one, else here (which
   * blocks the page until it is done). `signal` cancels it (rejecting with an `AbortError`);
   * `onProgress` hears its stages. The document is not changed.
   */
  public async runSelectionJob(job: SelectionJob, pixels: PixelBuffer, options: { signal?: AbortSignal; onProgress?: SelectionProgress } = {}): Promise<SelectionJobResult> {
    options.signal?.throwIfAborted();
    if (this.selectionWorker) return this.selectionWorker.run(job, pixels, options);
    const result = runSelectionJob(job, pixels, options.onProgress);
    options.signal?.throwIfAborted();
    return result;
  }

  /** Registers (or with `null` removes) the segmentation provider. Not an edit: no undo step. */
  public setSegmentationProvider(provider: SegmentationProvider | null): void {
    if (this.segmentation === provider) return;
    this.segmentation = provider;
    this.notify();
  }

  /** The registered generative fill provider, or `null` (then `generativeFill` is unavailable). */
  public get generativeFillProvider(): GenerativeFillProvider | null {
    return this.generativeFillModel;
  }

  /** Registers (or with `null` removes) the generative fill provider. Not an edit: no undo step. */
  public setGenerativeFillProvider(provider: GenerativeFillProvider | null): void {
    if (this.generativeFillModel === provider) return;
    this.generativeFillModel = provider;
    this.notify();
  }

  /** The registered effects provider, or `null`. */
  public get effectsProvider(): EffectProvider | null {
    return this.effects.provider;
  }

  /** Registers (or with `null` removes) the effects provider. Not an edit: no undo step. */
  public setEffectsProvider(provider: EffectProvider | null): void {
    this.effects.set(provider);
  }

  /** Registers `provider` and returns a function that removes it again (if it is still the one set). */
  public useEffects(provider: EffectProvider): () => void {
    return this.effects.use(provider);
  }

  /** The provider's description of an effect, checked for `place` (rejects without a provider or for an unknown id). */
  public async describeEffect(effect: string, place?: ImageEffectPlace): Promise<EffectDescription> {
    const provider = this.effects.require();
    const d = await this.effectsEngine.describe(provider, effect);
    if (place) checkImageEffectPlace(d, place);
    return d;
  }

  /** Resolves when every effect render has landed and the surfaces waiting for them are drawn. */
  public async effectsIdle(): Promise<void> {
    const tick = () => new Promise<void>((r) => queueMicrotask(r));
    // Effect filters stacked on each other render one after another: wait out each round.
    for (let round = 0; round < 32; round++) {
      await this.effectsEngine.idle();
      await tick();
      await tick();
      if (!this.effectsEngine.busy && this.effectRefresh === 'none') return;
    }
  }

  /**
   * Applies a provider filter effect as a smart filter (at `index`, default the top), one undo
   * step. A pixel, shape or type layer (or a group) is first converted to a smart object in the
   * same step (Filter › Convert for Smart Filters), keeping its id when it is one layer. `values`
   * are checked against the effect's controls and stored over its defaults.
   */
  public async applyEffectFilter(
    layerId: string,
    effect: string,
    options: {
      values?: Record<string, EffectValue>;
      index?: number;
      enabled?: boolean;
      blend?: string;
      opacity?: number;
      /** Keep the layer's transparency: the result never fills transparent pixels. Default false (the effect's alpha replaces the layer's). */
      preserveTransparency?: boolean;
      /** Limit the filter to the selection (sets the filter mask from it, same undo step). Default false. */
      useSelection?: boolean;
    } = {}
  ): Promise<{ layerId: string; filter: SmartFilter; converted: boolean; masked: boolean }> {
    const d = await this.describeEffect(effect, 'filter');
    const values = resolveEffectValues(d, options.values);
    const found = findLayer(this.state.layers, layerId);
    if (!found) throw new LayerOperationError(`There is no layer "${layerId}"; call list_layers for the layer ids.`);
    let layers = this.state.layers;
    let id = layerId;
    let converted = false;
    if (found.layer.type !== 'smart') {
      if (found.layer.type === 'adjustment' || found.layer.type === 'annotation') throw new LayerOperationError(`Layer "${found.layer.name || layerId}" is ${found.layer.type === 'adjustment' ? 'an adjustment layer' : 'an annotation'}, which has no pixels to filter; apply the effect to a pixel layer or smart object.`);
      const res = convertToSmartObjectOp(layers, [layerId], this.canvasSize, { surfaceOf: (l) => this.surfaceOf(l) });
      layers = res.layers;
      id = res.layer.id;
      converted = true;
    }
    const filter = normalizeSmartFilter({ kind: 'effect', effect: d.id, provider: this.effects.require().id, name: d.name, values, enabled: options.enabled !== false, blend: options.blend, opacity: options.opacity, preserveTransparency: options.preserveTransparency });
    const res = addSmartFilterOp(layers, id, filter, this.canvasSize, options.index);
    const masked = this.asOneStep(() => {
      this.commitLayers(res.layers);
      return this.maskFiltersWithSelection(id, options.useSelection);
    });
    return { layerId: id, filter: res.filter, converted, masked };
  }

  /**
   * Changes an effect smart filter: `values` merged over its own (`null` resets a control to the
   * effect's default), `enabled`, `blend`, `opacity`, `preserveTransparency` or its place in the
   * stack (`index`). Values
   * are checked against the provider's controls. One undo step (none with `commitToHistory`
   * false, during a drag).
   */
  public async updateEffectFilter(
    layerId: string,
    filterId: string,
    changes: { values?: Record<string, EffectValue | null>; enabled?: boolean; blend?: string; opacity?: number; preserveTransparency?: boolean; index?: number },
    commitToHistory = true
  ): Promise<SmartFilter> {
    const layer = requireSmartObject(this.state.layers, layerId);
    const was = layer.smartFilters?.filters.find((f) => f.id === filterId);
    if (!was || was.kind !== 'effect') throw new LayerOperationError(`Smart object "${layer.name || layerId}" has no effect filter "${filterId}"; its filters are ${(layer.smartFilters?.filters ?? []).map((f) => `${f.id} (${f.kind === 'effect' ? f.name ?? f.effect : f.kind})`).join(', ') || 'none'}.`);
    const update: Record<string, unknown> = {};
    if (changes.values) {
      const d = await this.describeEffect(was.effect);
      const given: Record<string, EffectValue> = {};
      const base = { ...was.values };
      for (const [k, v] of Object.entries(changes.values)) {
        if (v !== null) given[k] = v;
        else if (k in d.controls.properties) base[k] = d.defaults[k];
        else throw new LayerOperationError(`"${k}" is not a control of "${d.id}"; its controls are ${Object.keys(d.controls.properties).join(', ')}.`);
      }
      update.values = { ...base, ...resolveEffectValues({ ...d, defaults: base }, given) };
    }
    for (const k of ['enabled', 'blend', 'opacity', 'preserveTransparency'] as const) if (changes[k] !== undefined) update[k] = changes[k];
    let res = updateSmartFilterOp(this.state.layers, layerId, filterId, update, this.canvasSize);
    if (changes.index !== undefined) res = { ...res, layers: moveSmartFilterOp(res.layers, layerId, filterId, changes.index, this.canvasSize).layers };
    this.commitLayers(res.layers, undefined, commitToHistory);
    return requireSmartObject(this.state.layers, layerId).smartFilters!.filters.find((f) => f.id === filterId)!;
  }

  /**
   * Adds an effect layer: a pixel layer drawn by a provider generator, overlay or title effect at
   * the document's size and bit depth (at `time` ms, default 0), placed like `addPixelLayer`. One
   * undo step. Masks, blend and opacity apply as to any layer. An effect with a background of its
   * own (`backgroundOpacity`) starts with it transparent when there are layers below it, unless
   * `values` set it. `animate` makes it play when the document is output as an animation.
   * `clipped` clips it to the layer below (a clipping mask) in the same step, so it only shows
   * over that layer's pixels. Returns its id.
   */
  public async addEffectLayer(
    effect: string,
    options: LayerPlacement & { values?: Record<string, EffectValue>; name?: string; time?: number; animate?: ImageEffectAnimation; opacity?: number; blend?: string; id?: string; clipped?: boolean } = {}
  ): Promise<string> {
    const d = await this.describeEffect(effect, 'layer');
    const blend = parseBlend(options.blend) as BlendMode | undefined;
    if (options.opacity !== undefined && !(options.opacity >= 0 && options.opacity <= 1)) throw new LayerOperationError('opacity must be from 0 to 1.');
    const time = checkEffectTime(options.time);
    const animate = options.animate === undefined ? undefined : checkEffectAnimation(options.animate);
    const ids = new Set(flattenLayers(this.state.layers).map((l) => l.id));
    const id = options.id && !ids.has(options.id) ? options.id : newLayerId();
    const placed = placeLayer(this.state.layers, { type: 'pixel', id, name: '', visible: true, opacity: 1, blend: 'normal', surface: emptySurface(4), offset: { x: 0, y: 0 } }, this.newLayerPlacement(options));
    if (options.clipped) requireClipBase(placed, id);
    const values = resolveEffectValues(d, withBackgroundOpacity(d, options.values, hasLayersBelow(placed, id)));
    const { width, height } = this.naturalSize;
    const pixels = await this.effectsEngine.renderLayer(d.id, values, { width, height, depth: this.bitDepth, time });
    const layer: PixelLayer = {
      type: 'pixel',
      id,
      name: options.name?.trim() || d.name,
      visible: true,
      opacity: options.opacity ?? 1,
      blend: blend ?? 'normal',
      surface: effectPixelsToSurface(pixels, this.bitDepth),
      offset: { x: 0, y: 0 },
      generator: { effect: d.id, provider: this.effects.require().id, name: d.name, values, ...(time ? { time } : {}), ...(animate ? { animate } : {}) },
      ...(options.clipped ? { clipped: true } : {}),
    };
    const next = mapLayer(placed, id, () => layer);
    this.commitLayers(next, () => {
      this.state.activeLayerId = layer.id;
      this.state.activeTarget = 'pixels';
    });
    return layer.id;
  }

  /**
   * Draws an effect layer again, replacing its pixels (painting on it is lost): with new `values`
   * (merged over its own; `null` resets a control), at another `time`, or as another `effect`
   * (a generator, overlay or title: its defaults plus `values`, with its background transparent
   * when there are layers below; the layer keeps a name of its own, else takes the new effect's).
   * `animate` sets how it plays in an animation (null: a still frame). One undo step (none with
   * `commitToHistory` false). Returns its effect settings.
   */
  public async updateEffectLayer(
    layerId: string,
    changes: { effect?: string; values?: Record<string, EffectValue | null>; time?: number; animate?: ImageEffectAnimation | null },
    commitToHistory = true
  ): Promise<NonNullable<PixelLayer['generator']>> {
    const found = findLayer(this.state.layers, layerId);
    const layer = found?.layer;
    if (!layer || layer.type !== 'pixel' || !layer.generator) throw new LayerOperationError(`"${layerId}" is not an effect layer; add one with add_effect_layer.`);
    requireUnlocked(layer, 'pixels', 'draw its effect again');
    const g = layer.generator;
    const swap = changes.effect !== undefined && changes.effect !== g.effect;
    const d = swap ? await this.describeEffect(changes.effect!, 'layer') : await this.describeEffect(g.effect);
    const base: Record<string, EffectValue> = swap ? { ...d.defaults, ...withBackgroundOpacity(d, {}, hasLayersBelow(this.state.layers, layerId)) } : { ...g.values };
    const given: Record<string, EffectValue> = {};
    for (const [k, v] of Object.entries(changes.values ?? {})) {
      if (v !== null) given[k] = v;
      else if (k in d.controls.properties) base[k] = d.defaults[k];
      else throw new LayerOperationError(`"${k}" is not a control of "${d.id}"; its controls are ${Object.keys(d.controls.properties).join(', ')}.`);
    }
    const values = { ...base, ...resolveEffectValues({ ...d, defaults: base }, given) };
    const time = changes.time === undefined ? (g.time ?? 0) : checkEffectTime(changes.time);
    const animate = changes.animate === undefined ? g.animate : changes.animate === null ? undefined : checkEffectAnimation(changes.animate);
    const { width, height } = this.naturalSize;
    const pixels = await this.effectsEngine.renderLayer(d.id, values, { width, height, depth: this.bitDepth, time });
    const generator: ImageEffectGenerator = { effect: d.id, provider: this.effects.require().id, name: d.name, values, ...(time ? { time } : {}), ...(animate ? { animate } : {}) };
    const renamed = swap && (!layer.name || layer.name === (g.name ?? g.effect));
    const next = mapLayer(this.state.layers, layerId, (l) => ({ ...(l as PixelLayer), ...(renamed ? { name: d.name } : {}), surface: effectPixelsToSurface(pixels, this.bitDepth), offset: { x: 0, y: 0 }, generator }));
    this.commitLayers(next, undefined, commitToHistory);
    return generator;
  }

  /**
   * The document as an animation: its visible effect layers that animate (`generator.animate`)
   * and how long it runs, the longest of theirs (ms). Null when none animates.
   */
  public getAnimation(): { duration: number; layerIds: string[] } | null {
    const layers = flattenLayers(this.state.layers).filter((l): l is PixelLayer => l.type === 'pixel' && l.visible && !!l.generator?.animate);
    if (!layers.length) return null;
    return { duration: Math.max(...layers.map((l) => l.generator!.animate!.duration)), layerIds: layers.map((l) => l.id) };
  }

  /**
   * Renders the document `time` ms into its animation (see `getAnimation`), like `renderExport`:
   * each animating effect layer drawn at its own `time` plus `time` (an effect that loops keeps
   * looping past its duration), every other layer as it is. Nothing in the document changes.
   */
  public async renderAnimationFrame(time: number, options?: ExportOptions): Promise<HTMLCanvasElement> {
    if (!(Number.isFinite(time) && time >= 0)) throw new LayerOperationError('time must be a number of ms from 0.');
    const source = this.drawSource();
    if (!source) return this.renderer.createCanvas(1, 1);
    this.syncViews();
    const { width, height } = this.naturalSize;
    const surfaces = new Map<string, PixelSurface>();
    for (const l of flattenLayers(this.state.layers)) {
      if (l.type !== 'pixel' || !l.visible || !l.generator?.animate) continue;
      const g = l.generator;
      const pixels = await this.effectsEngine.renderLayer(g.effect, g.values, { width, height, depth: this.bitDepth, time: (g.time ?? 0) + time });
      surfaces.set(l.id, effectPixelsToSurface(pixels, this.bitDepth));
    }
    let layers = this.state.layers;
    for (const [id, surface] of surfaces) layers = mapLayer(layers, id, (l) => ({ ...(l as PixelLayer), surface, offset: { x: 0, y: 0 } }));
    return this.renderer.renderExport(source, { ...this.state, layers }, options);
  }

  /** Turns an effect layer into a plain pixel layer keeping its pixels (one undo step). */
  public rasterizeEffectLayer(layerId: string): void {
    const found = findLayer(this.state.layers, layerId);
    if (!found || found.layer.type !== 'pixel' || !found.layer.generator) throw new LayerOperationError(`"${layerId}" is not an effect layer.`);
    this.commitLayers(
      mapLayer(this.state.layers, layerId, (l) => {
        const { generator: _g, ...rest } = l as PixelLayer;
        return rest as PixelLayer;
      })
    );
  }

  private displayFor: [DocumentColorProfile | undefined, ProofSetup | null | undefined, DocumentColorMode | undefined] | null = null;

  /** Keeps the renderer's display transform in step with the document profile, mode and Proof Setup. */
  private syncDisplay(): void {
    const s = this.state;
    const d = this.displayFor;
    if (d && d[0] === s.colorProfile && d[1] === s.proofSetup && d[2] === s.colorMode) return;
    this.displayFor = [s.colorProfile, s.proofSetup, s.colorMode];
    try {
      this.renderer.setDisplayTransform(displayTransform(s.colorProfile, effectiveProof(s.proofSetup, s.colorMode)));
    } catch {
      this.renderer.setDisplayTransform(null);
    }
  }

  /** Recomputes the compatibility views (`adjustments`, `depthMask`, `annotations`) when the stack changed. */
  private syncViews(): void {
    const s = this.state;
    const key = [s.layers, s.outputOpacity, s.legacyOutputBlur, s.activeLayerId, s.imageDimensions.width, s.imageDimensions.height];
    if (key.length === this.viewKey.length && key.every((v, i) => v === this.viewKey[i])) return;
    this.viewKey = key;
    const { width, height } = this.naturalSize;
    const view = legacyView(this.stack(), width, height, s.activeLayerId);
    s.adjustments = view.adjustments;
    s.depthMask = view.depthMask;
    s.annotations = view.annotations;
  }

  private stack(): LayerStack {
    const out: LayerStack = { layers: this.state.layers, outputOpacity: this.state.outputOpacity };
    if (this.state.legacyOutputBlur !== undefined) out.legacyOutputBlur = this.state.legacyOutputBlur;
    return out;
  }

  // --- History (Undo / Redo / Reset) ---

  private captureHistoryEntry(): HistoryEntry {
    const s = this.state;
    const entry: HistoryEntry = {
      layers: s.layers,
      activeLayerId: s.activeLayerId,
      activeTarget: s.activeTarget,
      crop: s.crop ? { ...s.crop } : null,
      transform: { ...s.transform },
      outputOpacity: s.outputOpacity,
      selection: s.selection ?? null,
      ...(s.selectionRecipe ? { selectionRecipe: s.selectionRecipe } : {}),
      ...(s.channels?.length ? { channels: s.channels } : {}),
      ...(s.paths?.length ? { paths: s.paths } : {}),
      source: {
        sourceUrl: s.sourceUrl,
        element: this.imageElement,
        dimensions: { ...s.imageDimensions },
      },
    };
    if (s.legacyOutputBlur !== undefined) entry.legacyOutputBlur = s.legacyOutputBlur;
    if (s.globalLight) entry.globalLight = { ...s.globalLight };
    if (s.patterns) entry.patterns = s.patterns;
    if (s.colorProfile) entry.colorProfile = s.colorProfile;
    if (s.colorMode) entry.colorMode = s.colorMode;
    if (s.bitDepth && s.bitDepth !== 8) entry.bitDepth = s.bitDepth;
    return entry;
  }

  private restoreHistoryEntry(entry: HistoryEntry): void {
    const s = this.state;
    s.layers = entry.layers;
    s.activeLayerId = entry.activeLayerId;
    s.activeTarget = entry.activeTarget;
    s.crop = entry.crop ? { ...entry.crop } : null;
    s.transform = { ...entry.transform };
    s.outputOpacity = entry.outputOpacity;
    if (entry.legacyOutputBlur !== undefined) s.legacyOutputBlur = entry.legacyOutputBlur;
    else delete s.legacyOutputBlur;
    if (entry.globalLight) s.globalLight = { ...entry.globalLight };
    else delete s.globalLight;
    if (entry.patterns) s.patterns = entry.patterns;
    else delete s.patterns;
    if (entry.bitDepth) s.bitDepth = entry.bitDepth;
    else delete s.bitDepth;
    if (entry.colorProfile) s.colorProfile = entry.colorProfile;
    else delete s.colorProfile;
    if (entry.colorMode) s.colorMode = entry.colorMode;
    else delete s.colorMode;
    s.selection = entry.selection;
    s.selectionRecipe = entry.selectionRecipe ?? null;
    if (entry.channels?.length) s.channels = entry.channels;
    else delete s.channels;
    if (entry.paths?.length) s.paths = entry.paths;
    else delete s.paths;
    if (s.activePathId && !s.paths?.some((p) => p.id === s.activePathId)) s.activePathId = null;
    if (this.imageElement !== entry.source.element && !this.samplePixelsOverride) this.samplePixels = null;
    this.imageElement = entry.source.element;
    s.sourceUrl = entry.source.sourceUrl;
    s.imageDimensions = { ...entry.source.dimensions };
    this.syncViews();
    if (s.selectedAnnotationId && !s.annotations.some((a) => a.id === s.selectedAnnotationId)) {
      s.selectedAnnotationId = null;
    }
  }

  /** Set while `asOneStep` runs: the step is already recorded, so nested commands add none. */
  private historyGrouped = false;

  /**
   * Runs `fn` as one undo step: history is recorded once, before it, and the commands it calls
   * record none. If `fn` throws, the step is dropped and the state goes back to before it, so a
   * failure never leaves half a change.
   */
  private asOneStep<T>(fn: () => T): T {
    if (this.historyGrouped || this.isApplyingHistory) return fn();
    this.recordHistory();
    const entry = this.undoStack[this.undoStack.length - 1];
    this.historyGrouped = true;
    try {
      return fn();
    } catch (err) {
      if (this.undoStack[this.undoStack.length - 1] === entry) {
        this.undoStack.pop();
        this.isApplyingHistory = true;
        try {
          this.restoreHistoryEntry(entry);
        } finally {
          this.isApplyingHistory = false;
        }
        this.notify();
      }
      throw err;
    } finally {
      this.historyGrouped = false;
    }
  }

  private recordHistory(): void {
    if (this.isApplyingHistory || this.historyGrouped) return;
    this.docRevision++;
    this.undoStack.push(this.captureHistoryEntry());
    if (this.undoStack.length > this.maxHistoryDepth) {
      this.undoStack.shift();
    }
    this.redoStack = [];
    this.trimHistoryBytes();
  }

  /**
   * Bytes of pixel, selection and channel tiles held only by undo / redo steps (not by the
   * current state). The oldest undo steps are dropped while it exceeds `maxHistoryBytes`.
   */
  public get historyBytes(): number {
    const live = new Set<Tile>();
    collectStateTiles(this.state.layers, live);
    collectSelectionTiles(this.state.selection, this.state.channels, live);
    const held = new Set<Tile>();
    for (const e of [...this.undoStack, ...this.redoStack]) {
      collectStateTiles(e.layers, held);
      collectSelectionTiles(e.selection, e.channels, held);
    }
    let n = 0;
    for (const t of held) if (!live.has(t)) n += t.data.byteLength;
    return n;
  }

  private trimHistoryBytes(): void {
    if (!(this.maxHistoryBytes > 0) || this.undoStack.length <= 1) return;
    while (this.undoStack.length > 1 && this.historyBytes > this.maxHistoryBytes) this.undoStack.shift();
  }

  public get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  private docRevision = 0;

  /**
   * Bumped on every change to the document (an undoable edit, a stroke, undo, redo), not on view
   * or tool changes, nor on `loadImage` (the source image is the host's, not part of the document). `createImageEditorDocument` uses it to tell document changes apart.
   */
  public get documentRevision(): number {
    return this.docRevision;
  }

  /** Drops the undo and redo steps (e.g. after opening a document). */
  public clearHistory(): void {
    this.undoStack = [];
    this.redoStack = [];
    this.notify();
  }

  public get canRedo(): boolean {
    return this.redoStack.length > 0;
  }

  public undo(): boolean {
    if (!this.canUndo) return false;
    this.isApplyingHistory = true;
    this.redoStack.push(this.captureHistoryEntry());

    const prev = this.undoStack.pop()!;
    this.docRevision++;
    this.restoreHistoryEntry(prev);
    this.isApplyingHistory = false;
    this.notify();
    return true;
  }

  public redo(): boolean {
    if (!this.canRedo) return false;
    this.isApplyingHistory = true;
    this.undoStack.push(this.captureHistoryEntry());

    const next = this.redoStack.pop()!;
    this.docRevision++;
    this.restoreHistoryEntry(next);
    this.isApplyingHistory = false;
    this.notify();
    return true;
  }

  public reset(): void {
    this.recordHistory();
    this.restoreHistoryEntry(this.initialSnapshot);
    this.state.zoom = 1;
    this.state.pan = { x: 0, y: 0 };
    this.state.activeTool = 'select';
    this.state.selectedAnnotationId = null;
    this.notify();
  }

  // --- Active Tool ---

  public setTool(tool: ImageEditorTool): void {
    if (this.state.activeTool === tool) return;
    this.state.activeTool = tool;
    if (tool !== 'select') {
      this.state.selectedAnnotationId = null;
    }
    // If switching to crop tool and no crop is defined, initialize crop to full image
    if (tool === 'crop' && !this.state.crop) {
      this.state.crop = {
        x: 0,
        y: 0,
        width: this.state.imageDimensions.width,
        height: this.state.imageDimensions.height,
      };
    }
    this.notify();
  }

  // --- Crop ---

  public setCrop(crop: CropBox | null, addToHistory = true): void {
    if (addToHistory) {
      this.recordHistory();
    }
    this.state.crop = crop;
    this.notify();
  }

  public applyCropPreset(ratio: AspectRatio): void {
    this.recordHistory();
    const { width, height } = this.state.imageDimensions;
    // `ratio` is the on-screen aspect; the crop box lives in natural image space.
    if (ratio && isQuarterTurnSwapped(this.state.transform)) {
      ratio = 1 / ratio;
    }
    // Freeform: the full image. A ratio: the largest centred box, from the same solver as the
    // crop_to_aspect tool (no edges given).
    this.state.crop = ratio ? solveAspectCrop(width, height, ratio).crop : { x: 0, y: 0, width, height };
    this.notify();
  }

  public resetCrop(): void {
    this.recordHistory();
    this.state.crop = null;
    this.notify();
  }

  // --- Transformations (Rotate / Flip) ---

  public rotate(degrees: number): void {
    this.recordHistory();
    const current = this.state.transform.rotate;
    this.state.transform = { ...this.state.transform, rotate: (current + degrees) % 360 };
    this.notify();
  }

  public setRotation(degrees: number): void {
    this.recordHistory();
    this.state.transform = { ...this.state.transform, rotate: degrees % 360 };
    this.notify();
  }

  public flipHorizontal(): void {
    this.recordHistory();
    this.state.transform = { ...this.state.transform, flipH: !this.state.transform.flipH };
    this.notify();
  }

  public flipVertical(): void {
    this.recordHistory();
    this.state.transform = { ...this.state.transform, flipV: !this.state.transform.flipV };
    this.notify();
  }

  // --- Layers (read) ---

  /** The layer stack, bottom to top (immutable objects). */
  public getLayers(): ImageLayer[] {
    return this.state.layers;
  }

  public getLayer(id: string): ImageLayer | undefined {
    return findLayer(this.state.layers, id)?.layer;
  }

  /** The active layer, or `undefined`. */
  public getActiveLayer(): ImageLayer | undefined {
    return this.state.activeLayerId ? this.getLayer(this.state.activeLayerId) : undefined;
  }

  /**
   * Makes a layer the active one (or none) and chooses whether painting targets its pixels or
   * its mask. View state: no undo step. Returns false for an unknown id.
   */
  public setActiveLayer(id: string | null, target: LayerTarget = 'pixels'): boolean {
    if (id !== null && !this.getLayer(id)) return false;
    const layer = id ? this.getLayer(id) : undefined;
    const t: LayerTarget = target === 'mask' && layer?.mask ? 'mask' : target === 'filter-mask' && layer?.type === 'smart' && layer.smartFilters?.mask ? 'filter-mask' : 'pixels';
    if (this.state.activeLayerId === id && this.state.activeTarget === t) return true;
    this.state.activeLayerId = id;
    this.state.activeTarget = t;
    this.notify();
    return true;
  }

  /**
   * The pixels of a pixel layer, in document space (`x`, `y` is the top-left of the returned
   * buffer), or `null` for an unknown or empty layer. Resolves the Background's source pixels.
   */
  public getLayerPixels(id: string): (PixelBuffer & { x: number; y: number }) | null {
    const layer = this.getLayer(id);
    if (!layer || !hasSurface(layer)) return null;
    const surface = this.surfaceOf(layer);
    const b = contentBounds(surface);
    if (!b) return null;
    return { x: b.x + layer.offset.x, y: b.y + layer.offset.y, width: b.width, height: b.height, data: readRegion(surface, b) };
  }

  private boundsCache = new WeakMap<object, CropBox | null>();

  /**
   * Document bounds of a layer's non-transparent pixels (pixel layers; the Background's source
   * included), or `null` for an empty or non-pixel layer.
   */
  public getLayerBounds(id: string): CropBox | null {
    const layer = this.getLayer(id);
    if (!layer || !hasSurface(layer)) return null;
    const surface = this.surfaceOf(layer);
    let b = this.boundsCache.get(surface);
    if (b === undefined) {
      b = contentBounds(surface);
      this.boundsCache.set(surface, b);
    }
    return b ? { x: b.x + layer.offset.x, y: b.y + layer.offset.y, width: b.width, height: b.height } : null;
  }

  /**
   * Where a layer's Free Transform frame lies now, corner to corner (top-left, top-right,
   * bottom-right, bottom-left; document pixels): the content bounds of a pixel layer, a shape's
   * path bounds, and the placed frame of a smart object or type layer. `null` when the layer has
   * nothing to frame (empty, a group, an adjustment).
   */
  public getLayerFrame(id: string): Quad | null {
    const layer = this.getLayer(id);
    if (!layer) return null;
    const rect = (b: CropBox): Quad => [
      { x: b.x, y: b.y },
      { x: b.x + b.width, y: b.y },
      { x: b.x + b.width, y: b.y + b.height },
      { x: b.x, y: b.y + b.height },
    ];
    if (layer.type === 'smart') return placementGeometry(layer).corners.map((p) => ({ x: p.x, y: p.y })) as unknown as Quad;
    if (layer.type === 'type') {
      const f = typeFrame(layer, this.textEnv().shaper);
      const m = textMatrix(layer);
      const at = (x: number, y: number) => ({ x: m[0] * x + m[2] * y + m[4], y: m[1] * x + m[3] * y + m[5] });
      return [at(f.x, f.y), at(f.x + f.width, f.y), at(f.x + f.width, f.y + f.height), at(f.x, f.y + f.height)];
    }
    if (layer.type === 'shape') {
      const g = shapeGeometryBounds(layer);
      return g ? rect(g) : null;
    }
    const b = this.getLayerBounds(id);
    return b ? rect(b) : null;
  }

  /**
   * Hit-tests the layer stack at `point` (in document space) and returns the id of the topmost
   * matching visible layer, or `null`. Skips adjustment layers.
   */
  public layerAt(
    point: ImagePoint,
    opts: { includeHidden?: boolean; includeLocked?: boolean; alphaThreshold?: number } = {}
  ): string | null {
    const { includeHidden = false, includeLocked = false, alphaThreshold = 1 } = opts;
    const layers = this.state.layers;

    const testLayer = (layer: ImageLayer): string | null => {
      if (!includeHidden && !layer.visible) return null;
      if (!includeLocked && isLayerLocked(layer, 'all')) return null;

      if (layer.type === 'group') {
        for (let i = layer.children.length - 1; i >= 0; i--) {
          const hit = testLayer(layer.children[i]);
          if (hit) return hit;
        }
        return null;
      }

      if (layer.type === 'adjustment') {
        return null;
      }

      if (layer.type === 'type') {
        const hitId = typeLayerAt(this, point);
        if (hitId === layer.id) return layer.id;
        return null;
      }

      if (layer.type === 'annotation') {
        if (hitTestAnnotation(point, layer.annotation)) return layer.id;
        return null;
      }

      if (layer.type === 'shape') {
        const bounds = this.getLayerBounds(layer.id);
        if (bounds && point.x >= bounds.x && point.x <= bounds.x + bounds.width && point.y >= bounds.y && point.y <= bounds.y + bounds.height) {
          const surface = this.surfaceOf(layer);
          const px = Math.floor(point.x - layer.offset.x);
          const py = Math.floor(point.y - layer.offset.y);
          const pixel = readPixel(surface, px, py);
          if (pixel.length >= 4 && pixel[3] >= alphaThreshold) return layer.id;
        }
        return null;
      }

      if (layer.type === 'pixel' || layer.type === 'smart') {
        const bounds = this.getLayerBounds(layer.id);
        if (!bounds) return null;
        if (point.x < bounds.x || point.x > bounds.x + bounds.width || point.y < bounds.y || point.y > bounds.y + bounds.height) {
          return null;
        }
        const surface = this.surfaceOf(layer);
        const px = Math.floor(point.x - layer.offset.x);
        const py = Math.floor(point.y - layer.offset.y);
        const pixel = readPixel(surface, px, py);
        if (pixel.length >= 4 && pixel[3] >= alphaThreshold) {
          return layer.id;
        }
        return null;
      }

      return null;
    };

    for (let i = layers.length - 1; i >= 0; i--) {
      const hit = testLayer(layers[i]);
      if (hit) return hit;
    }

    return null;
  }

  /**
   * A tight base64 PNG data URL of a pixel or smart layer's content, or `null` for an unknown or
   * non-pixel layer, or when the layer is completely transparent.
   */
  public getLayerDataURL(id: string): string | null {
    const layer = this.getLayer(id);
    if (!layer || !hasSurface(layer)) return null;
    const surface = this.surfaceOf(layer);
    const enc = encodeSurface(surface);
    return enc ? enc.url : null;
  }

  private maskedImageCache = new WeakMap<object, { surface: object; image: { url: string; bounds: CropBox } | null }>();

  /**
   * A pixel layer's own pixels with its raster and vector masks applied, cropped to what shows: a
   * PNG data URL and its document bounds, or `null` for an unknown or non-pixel layer, or when
   * nothing shows. Opacity, blending, filters and effects are left out, as in `getLayerDataURL`.
   * Use it for a masked layer, whose stored pixels (a whole copy, for Separate Subject's subject)
   * are not what it shows.
   */
  public getMaskedLayerImage(id: string): { url: string; bounds: CropBox } | null {
    const layer = this.getLayer(id);
    if (!layer || layer.type !== 'pixel') return null;
    const surface = this.surfaceOf(layer);
    const cached = this.maskedImageCache.get(layer);
    if (cached && cached.surface === surface) return cached.image;
    const b = this.getLayerBounds(id);
    let image: { url: string; bounds: CropBox } | null = null;
    if (b) {
      const content: PixelLayer = { ...layer, visible: true, opacity: 1, blend: 'normal' };
      delete content.clipped;
      delete content.fillOpacity;
      delete content.effects;
      delete content.filters;
      const data = this.compositor.composite([content], b, this.compositorSources());
      let x0 = b.width, y0 = b.height, x1 = -1, y1 = -1;
      for (let y = 0; y < b.height; y++) {
        for (let x = 0; x < b.width; x++) {
          if (!data[(y * b.width + x) * 4 + 3]) continue;
          if (x < x0) x0 = x;
          if (x > x1) x1 = x;
          if (y < y0) y0 = y;
          if (y > y1) y1 = y;
        }
      }
      if (x1 >= 0) {
        const w = x1 - x0 + 1;
        const h = y1 - y0 + 1;
        const out = new Uint8ClampedArray(w * h * 4);
        for (let y = 0; y < h; y++) out.set(data.subarray(((y0 + y) * b.width + x0) * 4, ((y0 + y) * b.width + x0 + w) * 4), y * w * 4);
        image = { url: pngDataUrl(w, h, out, 4), bounds: { x: b.x + x0, y: b.y + y0, width: w, height: h } };
      }
    }
    this.maskedImageCache.set(layer, { surface, image });
    return image;
  }

  /**
   * Composites the layer stack in document space without a canvas (annotation layers need one
   * and are left out): `rect` (default: the canvas) as RGBA, straight alpha. Crop, rotation and
   * output opacity are not applied. With `layerIds`, only those layers are composited.
   */
  public compositePixels(rect?: CropBox, options: { layerIds?: string[] } = {}): PixelBuffer {
    const { width, height } = this.naturalSize;
    const r = rect ?? { x: 0, y: 0, width, height };
    let layers = this.state.layers;
    if (options.layerIds) {
      const keep = new Set(options.layerIds);
      layers = flattenLayers(layers).filter((l) => keep.has(l.id) && l.type !== 'group');
    }
    const data = this.compositor.composite(layers, r, this.compositorSources());
    return { width: r.width, height: r.height, data };
  }

  /**
   * The Eyedropper: the colour (#rrggbb) of the composite at a document point, or the average of
   * the `size` × `size` square round it (1, 3 or 5…), or null outside the canvas or where every
   * layer is transparent. With `setForeground` it also becomes the paint foreground.
   */
  public sampleColor(point: { x: number; y: number }, options: { size?: number; setForeground?: boolean } = {}): string | null {
    const { width, height } = this.naturalSize;
    const size = Math.max(1, Math.floor(options.size ?? 1));
    const cx = Math.floor(point.x);
    const cy = Math.floor(point.y);
    if (cx < 0 || cy < 0 || cx >= width || cy >= height) return null;
    const half = Math.floor(size / 2);
    const x = Math.max(0, cx - half);
    const y = Math.max(0, cy - half);
    const rect = { x, y, width: Math.min(width, cx + half + 1) - x, height: Math.min(height, cy + half + 1) - y };
    const { data } = this.compositePixels(rect);
    let r = 0, g = 0, b = 0, a = 0;
    for (let i = 0; i < data.length; i += 4) {
      const w = data[i + 3];
      r += data[i] * w;
      g += data[i + 1] * w;
      b += data[i + 2] * w;
      a += w;
    }
    if (a === 0) return null;
    const hex = toHex([r / a, g / a, b / a]);
    if (options.setForeground) this.setPaintOptions({ foreground: hex });
    return hex;
  }

  private compositorSources(): CompositorSources {
    const { width, height } = this.naturalSize;
    return {
      width,
      height,
      surfaceOf: (l) => this.surfaceOf(l),
      version: `${this.sourceVersion()}:${this.patternsVersion()}`,
      globalLight: this.state.globalLight,
      pattern: (id) => this.state.patterns?.find((p) => p.id === id) ?? null,
    };
  }

  private sourceIds = new WeakMap<object, number>();
  private nextSourceId = 1;

  /** Changes whenever the Background's source pixels can have changed. */
  private sourceVersion(): string {
    const key = (this.samplePixelsOverride ? this.samplePixels : this.imageElement ?? this.samplePixels) as object | null;
    if (!key) return '0';
    let id = this.sourceIds.get(key);
    if (!id) {
      id = this.nextSourceId++;
      this.sourceIds.set(key, id);
    }
    return String(id);
  }

  /** The pixels a pixel layer, smart object or shape composites (the decoded source for the Background). */
  /** A layer's real pixels for hybrid vector masks' matte guide (the Background's from the source). */
  private readonly guideSurfaceOf = (layer: ImageLayer): PixelSurface | undefined =>
    layer.type === 'pixel' || layer.type === 'smart' || layer.type === 'shape' || layer.type === 'type' ? this.surfaceOf(layer) : undefined;

  private surfaceOf(layer: PixelLayer | SmartObjectLayer | ShapeLayer | TypeLayer): PixelSurface {
    if (layer.type !== 'pixel' || layer.source !== 'document') return layer.surface;
    return this.sourceSurface() ?? layer.surface;
  }

  /**
   * The source image as a surface (cached): host-supplied sample pixels first, then the decoded
   * element, then pixels read back for the selection tools.
   */
  private sourceSurface(): PixelSurface | null {
    const { width, height } = this.naturalSize;
    const fromPixels = (px: PixelBuffer) => {
      let s = this.sourceSurfaces.get(px as object);
      if (!s) {
        s = surfaceFromPixels(px, 4);
        this.sourceSurfaces.set(px as object, s);
      }
      return s;
    };
    const px = this.samplePixels;
    const fits = Boolean(px && px.width === width && px.height === height);
    if (this.samplePixelsOverride && fits) return fromPixels(px!);
    const el = this.imageElement as unknown as object | null;
    if (el) {
      const cached = this.sourceSurfaces.get(el);
      if (cached) return cached;
      const decoded = this.decodeSource();
      if (decoded) {
        if (!this.samplePixelsOverride) this.samplePixels = decoded;
        const s = surfaceFromPixels(decoded, 4);
        this.sourceSurfaces.set(el, s);
        this.sourceSurfaces.set(decoded as object, s);
        return s;
      }
    }
    return fits ? fromPixels(px!) : null;
  }

  private opaqueCache = new WeakMap<object, boolean>();

  /** Whether every source pixel is opaque (some legacy renders depend on it). */
  private sourceIsOpaque(): boolean {
    const s = this.sourceSurface();
    if (!s) return true;
    let v = this.opaqueCache.get(s);
    if (v === undefined) {
      const { width, height } = this.naturalSize;
      v = isOpaqueInside(s, width, height);
      this.opaqueCache.set(s, v);
    }
    return v;
  }

  /** Synchronously reads the source element's pixels through a canvas, or `null`. */
  private decodeSource(): PixelBuffer | null {
    const el = this.imageElement;
    if (!el) return null;
    const { width, height } = this.naturalSize;
    try {
      const canvas = this.renderer.createCanvas(width, height);
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof ctx.getImageData !== 'function') return null;
      ctx.drawImage(el, 0, 0, width, height);
      const data = ctx.getImageData(0, 0, width, height);
      if (!data?.data || data.data.length < width * height * 4) return null;
      return { width, height, data: data.data };
    } catch {
      return null;
    }
  }

  // --- Layer operations ---

  /** Records one undo step and applies a new stack (and any other state change in `extra`). */
  private commitLayers(next: ImageLayer[], extra?: () => void, commitToHistory = true): void {
    if (commitToHistory) this.recordHistory();
    const prev = this.state.layers;
    const depth = this.bitDepth;
    this.state.layers = next;
    extra?.();
    if (depth !== 8 && this.bitDepth === depth) this.state.layers = keepDeepLayers(prev, this.state.layers);
    // Removing the active layer moves to the nearest paintable layer below it, as Photoshop does.
    if (this.state.activeLayerId && !findLayer(this.state.layers, this.state.activeLayerId)) {
      this.state.activeLayerId = activeLayerAfterRemoval(prev, this.state.layers, this.state.activeLayerId);
      this.state.activeTarget = 'pixels';
    }
    this.notify();
  }

  /** The default position of a new layer: above the active layer, else the top of the stack. */
  private newLayerPlacement(placement: LayerPlacement): LayerPlacement {
    if (placement.aboveId || placement.belowId || placement.parentId || placement.index !== undefined) return placement;
    const active = this.state.activeLayerId ? findLayer(this.state.layers, this.state.activeLayerId) : null;
    return active ? { aboveId: active.layer.id } : {};
  }

  /**
   * Adds a pixel layer (one undo step) and makes it active: empty, filled with `color` over the
   * canvas, or holding `pixels` placed at `x`, `y`. Goes above the active layer unless placed.
   * Returns its id.
   */
  public addPixelLayer(init: PixelLayerInit = {}): string {
    const { width, height } = this.naturalSize;
    let surface = emptySurface(4);
    if (init.pixels) {
      const px = init.pixels;
      if (!(px.width > 0 && px.height > 0) || px.data.length < px.width * px.height * 4) {
        throw new LayerOperationError('pixels must be RGBA with width × height × 4 bytes.');
      }
      surface = surfaceFromPixels(px, 4);
    } else if (init.color !== undefined) {
      const c = parseColor(init.color);
      surface = solidSurface(4, { x: 0, y: 0, width, height }, packRgba(c[0], c[1], c[2], c[3]));
    }
    const blend = parseBlend(init.blend) as BlendMode | undefined;
    if (init.opacity !== undefined && !(init.opacity >= 0 && init.opacity <= 1)) throw new LayerOperationError('opacity must be from 0 to 1.');
    const ids = new Set(flattenLayers(this.state.layers).map((l) => l.id));
    const layer: PixelLayer = {
      type: 'pixel',
      id: init.id && !ids.has(init.id) ? init.id : newLayerId(),
      name: init.name?.trim() || this.nextLayerName(),
      visible: init.visible ?? true,
      opacity: init.opacity ?? 1,
      blend: blend ?? 'normal',
      surface,
      offset: { x: Math.round(init.x ?? 0), y: Math.round(init.y ?? 0) },
    };
    if (init.fillOpacity !== undefined && init.fillOpacity !== 1) layer.fillOpacity = init.fillOpacity;
    const next = placeLayer(this.state.layers, layer, this.newLayerPlacement(init));
    this.commitLayers(next, () => {
      this.state.activeLayerId = layer.id;
      this.state.activeTarget = 'pixels';
    });
    return layer.id;
  }

  /**
   * `addPixelLayer` from an image: a PNG data URL or base64 PNG is decoded without a canvas;
   * other formats and URLs need a browser. Returns the new layer id.
   */
  public async addPixelLayerFromImage(image: string, init: Omit<PixelLayerInit, 'pixels' | 'color'> = {}): Promise<string> {
    const pixels = await this.decodeImage(image);
    return this.addPixelLayer({ ...init, pixels });
  }

  /** RGBA pixels of an image given as a data URL, base64 PNG or URL. */
  public async decodeImage(image: string): Promise<PixelBuffer> {
    const trimmed = image.trim();
    let png: Uint8Array | null = null;
    if (/^data:image\/png/i.test(trimmed)) png = parseDataUrl(trimmed)?.bytes ?? null;
    else if (/^[A-Za-z0-9+/=\s]+$/.test(trimmed) && trimmed.length > 16) {
      try {
        const bytes = base64ToBytes(trimmed);
        if (isPng(bytes)) png = bytes;
      } catch {
        png = null;
      }
    }
    if (png) {
      try {
        const d = decodePng(png);
        return { width: d.width, height: d.height, data: d.data };
      } catch {
        // Fall back to the browser decoder below (interlaced PNGs).
      }
    }
    const src = png ? `data:image/png;base64,${bytesToBase64(png)}` : trimmed;
    let img: HTMLImageElement;
    try {
      img = await this.renderer.imageCache.get(src);
    } catch {
      throw new LayerOperationError('The image could not be decoded here. Pass a PNG (data URL or base64), or run in a browser for other formats and URLs.');
    }
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const ctx = this.renderer.createCanvas(w, h).getContext('2d');
    if (!ctx || typeof ctx.getImageData !== 'function') throw new LayerOperationError('Decoding this image needs a canvas; pass a PNG instead.');
    ctx.drawImage(img, 0, 0, w, h);
    const data = ctx.getImageData(0, 0, w, h);
    return { width: w, height: h, data: data.data };
  }

  private nextLayerName(): string {
    const names = new Set(flattenLayers(this.state.layers).map((l) => l.name));
    let n = 1;
    while (names.has(`Layer ${n}`)) n++;
    return `Layer ${n}`;
  }

  /** Duplicates a layer (with its children) directly above it, as one undo step. Returns the copy's id. */
  public duplicateLayer(id: string, name?: string): string {
    const res = duplicateLayerOp(this.state.layers, id, name);
    this.commitLayers(res.layers, () => {
      this.state.activeLayerId = res.id;
    });
    return res.id;
  }

  /** Deletes a layer (refused when locked), as one undo step. */
  public removeLayer(id: string): void {
    const next = removeLayerOp(this.state.layers, id);
    this.commitLayers(next, () => {
      if (this.state.selectedAnnotationId && !flattenLayers(next).some((l) => annotationOfLayer(l)?.id === this.state.selectedAnnotationId)) {
        this.state.selectedAnnotationId = null;
      }
    });
  }

  /** Moves a layer above / below another, or into a group, as one undo step. Returns its new parent and index. */
  public moveLayer(id: string, placement: LayerPlacement): { parentId: string | null; index: number } {
    const next = moveLayerOp(this.state.layers, id, placement);
    const loc = findLayer(next, id)!;
    if (next === this.state.layers) return { parentId: loc.parent?.id ?? null, index: loc.index };
    this.commitLayers(next);
    return { parentId: loc.parent?.id ?? null, index: loc.index };
  }

  /** A layer's edge colour as percentages (see `setEdgeColor`). */
  public getEdgeColor(id: string): EdgeColorInfo {
    const layer = this.requireEdgeLayer(id);
    const e = layer.edge ?? {};
    const pct = (v: number | undefined) => Math.round((v ?? 0) * 1000) / 10;
    const hex = (c: readonly number[]) => '#' + c.map((v) => v.toString(16).padStart(2, '0')).join('');
    return { layerId: layer.id, decontaminate: pct(e.decontaminate), despill: pct(e.despill), ambient: pct(e.ambient), ambientSource: e.ambientColor ? hex(e.ambientColor) : 'auto' };
  }

  private requireEdgeLayer(id: string): ImageLayer {
    const layer = this.getLayer(id);
    if (!layer) throw new LayerOperationError(`There is no layer "${id}" (see list_layers).`);
    if (layer.type === 'group' || layer.type === 'adjustment' || layer.type === 'annotation')
      throw new LayerOperationError(`Edge colour works on pixel, shape, type and smart object layers; "${layer.name || id}" is a ${layer.type} layer.`);
    return layer;
  }

  /** Whether the layer's mask (painted and vector, with feather) has a soft band. */
  private maskHasSoftBand(layer: ImageLayer): boolean {
    const { width, height } = this.naturalSize;
    const mask = effectiveLayerMask(layer, width, height, this.guideSurfaceOf);
    if (!mask || mask.enabled === false || mask.source) return false;
    const ox = layer.type === 'pixel' ? layer.offset.x : 0;
    const oy = layer.type === 'pixel' ? layer.offset.y : 0;
    return hasSoftBand(maskCoverageOverCanvas(mask, ox, oy, width, height));
  }

  /**
   * Edge colour on a layer's soft edge, applied when compositing (nothing is baked); amounts in
   * percent, 0 turns one off. `decontaminate` unmixes the old background (the pixels the mask
   * hides) from the edge and `despill` limits its hue there: both need a pixel layer whose mask
   * (painted or vector) has a soft band. `ambient` pulls the edge toward what is behind the layer
   * (`ambientColor` null: sampled live) or a fixed `#rrggbb`; it needs a soft mask or soft
   * pixels at the edge. Validates everything before changing anything; one undo step (none with
   * `commitToHistory` false, for the later moves of a slider drag). Returns the effective settings.
   */
  public setEdgeColor(id: string, change: { decontaminate?: number; despill?: number; ambient?: number; ambientColor?: string | null }, commitToHistory = true): EdgeColorInfo {
    const layer = this.requireEdgeLayer(id);
    const name = layer.name || id;
    const next: LayerEdgeColor = { ...(layer.edge ?? {}) };
    for (const k of ['decontaminate', 'despill', 'ambient'] as const) {
      const v = change[k];
      if (v === undefined) continue;
      if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > 100) throw new LayerOperationError(`${k} must be a percentage from 0 to 100, got ${String(v)}.`);
      if (v > 0) next[k] = v / 100;
      else delete next[k];
    }
    if (change.ambientColor !== undefined) {
      if (change.ambientColor === null || change.ambientColor === 'auto') delete next.ambientColor;
      else {
        const m = /^#([0-9a-f]{6})$/i.exec(String(change.ambientColor));
        if (!m) throw new LayerOperationError(`ambient colour must be "auto" or #rrggbb, got "${String(change.ambientColor)}".`);
        const n = parseInt(m[1], 16);
        next.ambientColor = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
      }
    }
    const unmix = (next.decontaminate ?? 0) > 0 || (next.despill ?? 0) > 0;
    const turningOn = (k: 'decontaminate' | 'despill' | 'ambient') => (change[k] ?? 0) > 0;
    if (unmix && (turningOn('decontaminate') || turningOn('despill'))) {
      if (layer.type !== 'pixel') throw new LayerOperationError(`Decontamination and despill need a pixel layer with a soft-edged mask; "${name}" is a ${layer.type} layer (rasterize it, or use ambient).`);
      if (!this.maskHasSoftBand(layer))
        throw new LayerOperationError(`"${name}" has no mask with a soft edge: decontamination and despill work in the partly hidden band of a layer mask. Add one with add_layer_mask from a refined selection (refine_selection), or feather the mask (set_layer_mask_properties feather).`);
    }
    if (turningOn('ambient') && !this.maskHasSoftBand(layer) && layer.type === 'pixel') {
      const px = this.getLayerPixels(layer.id);
      let soft = false;
      if (px) for (let i = 3; i < px.data.length && !soft; i += 4) soft = px.data[i] > 5 && px.data[i] < 250;
      if (!soft) throw new LayerOperationError(`"${name}" has no soft edge (no soft-edged mask and no partly transparent pixels) for the edge cast to work on.`);
    }
    // A fixed cast colour is kept while the cast is off, so turning it back on finds it.
    const edge = next.decontaminate || next.despill || next.ambient || next.ambientColor ? next : undefined;
    this.commitLayers(
      mapLayer(this.state.layers, layer.id, (l) => {
        const out = { ...l } as ImageLayer;
        if (edge) out.edge = edge;
        else delete out.edge;
        return out;
      }),
      undefined,
      commitToHistory
    );
    return this.getEdgeColor(layer.id);
  }

  /**
   * Changes name, visibility, opacity, fill, blend, clipping, locks or (groups) collapsed state, as
   * one undo step (`commitToHistory = false` for the moves of a slider drag). Returns the layer.
   */
  public setLayerProperties(id: string, props: LayerProperties, commitToHistory = true): ImageLayer {
    const next = setLayerPropertiesOp(this.state.layers, id, props);
    this.commitLayers(next, undefined, commitToHistory);
    return findLayer(next, id)!.layer;
  }

  /** Adds an empty pass-through group above the active layer (or at `placement`) and makes it active. Returns its id. */
  public addGroup(init: LayerPlacement & { name?: string; blend?: LayerBlendMode } = {}): string {
    const blend = init.blend === undefined ? 'pass-through' : (parseBlend(init.blend, true) as LayerBlendMode);
    const group: GroupLayer = {
      type: 'group',
      id: newLayerId('group'),
      name: init.name?.trim() || 'Group',
      visible: true,
      opacity: 1,
      blend,
      children: [],
    };
    const next = placeLayer(this.state.layers, group, this.newLayerPlacement(init));
    this.commitLayers(next, () => {
      this.state.activeLayerId = group.id;
      this.state.activeTarget = 'pixels';
    });
    return group.id;
  }

  /** Puts sibling layers into a new group (one undo step). Returns the group id. */
  public groupLayers(ids: string[], name?: string): string {
    const res = groupLayersOp(this.state.layers, ids, name);
    this.commitLayers(res.layers, () => {
      this.state.activeLayerId = res.id;
    });
    return res.id;
  }

  /** Replaces a group by its children (one undo step). Returns the child ids, bottom to top. */
  public ungroupLayer(id: string): string[] {
    const res = ungroupLayerOp(this.state.layers, id);
    this.commitLayers(res.layers);
    return res.ids;
  }

  /**
   * Moves a pixel layer to an absolute offset (`x`, `y`) or by `dx`, `dy`, as one undo step
   * (`commitToHistory = false` for the moves of a drag). Returns the offset and document bounds.
   */
  public offsetLayer(id: string, move: { x?: number; y?: number; dx?: number; dy?: number }, commitToHistory = true): { offset: { x: number; y: number }; bounds: CropBox | null } {
    const layer = requireLayer(this.state.layers, id).layer;
    if (layer.type === 'smart') {
      // A smart object moves through its placement: x, y is where its top-left corner goes.
      const tl = layer.placement.corners[0];
      const dx = move.x !== undefined ? move.x - tl.x : (move.dx ?? 0);
      const dy = move.y !== undefined ? move.y - tl.y : (move.dy ?? 0);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new LayerOperationError('x and y must be numbers.');
      this.commitLayers(offsetSmartObject(this.state.layers, id, dx, dy, this.canvasSize), undefined, commitToHistory);
      const moved = findLayer(this.state.layers, id)!.layer as SmartObjectLayer;
      return { offset: { x: Math.round(moved.placement.corners[0].x), y: Math.round(moved.placement.corners[0].y) }, bounds: this.getLayerBounds(id) };
    }
    if (layer.type === 'shape') {
      // A shape moves its paths: x, y is where the top-left of its geometry goes.
      const g = shapeGeometryBounds(layer) ?? { x: 0, y: 0 };
      const dx = move.x !== undefined ? move.x - g.x : (move.dx ?? 0);
      const dy = move.y !== undefined ? move.y - g.y : (move.dy ?? 0);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new LayerOperationError('x and y must be numbers.');
      requireUnlocked(layer, 'position', 'move it');
      let moved = offsetShape(layer, dx, dy, this.shapeEnv());
      const mask = layer.mask;
      if (mask && mask.linked !== false && !mask.source && (Math.round(dx) || Math.round(dy))) moved = { ...moved, mask: { ...mask, surface: translateSurface(mask.surface, Math.round(dx), Math.round(dy)) } };
      this.commitLayers(mapLayer(this.state.layers, id, () => moved), undefined, commitToHistory);
      const b = shapeGeometryBounds(moved) ?? { x: 0, y: 0 };
      return { offset: { x: Math.round(b.x), y: Math.round(b.y) }, bounds: this.getLayerBounds(id) };
    }
    if (layer.type === 'type') {
      // A type layer moves through its transform: x, y is where its text-space origin goes.
      const m = layer.transform ?? [1, 0, 0, 1, 0, 0];
      const dx = move.x !== undefined ? move.x - m[4] : (move.dx ?? 0);
      const dy = move.y !== undefined ? move.y - m[5] : (move.dy ?? 0);
      if (!Number.isFinite(dx) || !Number.isFinite(dy)) throw new LayerOperationError('x and y must be numbers.');
      requireUnlocked(layer, 'position', 'move it');
      const mx = Math.round(dx);
      const my = Math.round(dy);
      let moved: TypeLayer = { ...transformTypeLayer(layer, [1, 0, 0, 1, mx, my]), surface: translateSurface(layer.surface, mx, my) };
      const mask = layer.mask;
      if (mask && mask.linked !== false && !mask.source && (mx || my)) moved = { ...moved, mask: { ...mask, surface: translateSurface(mask.surface, mx, my) } };
      moved = followLayerMove(moved, mx, my);
      this.commitLayers(mapLayer(this.state.layers, id, () => moved), undefined, commitToHistory);
      const t = moved.transform ?? [1, 0, 0, 1, 0, 0];
      return { offset: { x: Math.round(t[4]), y: Math.round(t[5]) }, bounds: this.getLayerBounds(id) };
    }
    const current = layer.type === 'pixel' ? layer.offset : { x: 0, y: 0 };
    const x = move.x ?? current.x + (move.dx ?? 0);
    const y = move.y ?? current.y + (move.dy ?? 0);
    const next = offsetLayerOp(this.state.layers, id, { x, y });
    this.commitLayers(next, undefined, commitToHistory);
    return { offset: { x: Math.round(x), y: Math.round(y) }, bounds: this.getLayerBounds(id) };
  }

  /**
   * Adds a mask to a layer (one undo step): `reveal-all` (white), `hide-all` (black),
   * `selection` (the selection's coverage), `hide-selection` (its inverse) or `transparency`
   * (the layer's own alpha, so the pixels can then be made opaque and edited). Replaces an existing mask. Makes the mask the paint
   * target when the layer is active.
   */
  public addLayerMask(
    id: string,
    from: 'reveal-all' | 'hide-all' | 'selection' | 'hide-selection' | 'transparency' = 'reveal-all',
    props: LayerMaskProps = {}
  ): RasterMask {
    const layer = requireLayer(this.state.layers, id).layer;
    let mask: RasterMask;
    if (from === 'selection' || from === 'hide-selection' || from === 'transparency') {
      let sel: SelectionMask;
      if (from === 'transparency') {
        sel = this.layerTransparency(id);
      } else {
        const current = this.state.selection;
        if (!current?.bounds) throw new LayerOperationError('Nothing is selected; select first, or use reveal-all / hide-all / transparency.');
        sel = from === 'hide-selection' ? invertSelectionMask(current) : current;
      }
      mask = this.maskFromSelection(sel, props);
      if (layer.type === 'pixel' && (layer.offset.x || layer.offset.y)) {
        // Masks live in the layer's space (they move with it).
        mask = { ...mask, surface: translateSurface(mask.surface, -layer.offset.x, -layer.offset.y) };
      }
    } else {
      const v = from === 'reveal-all' ? 255 : 0;
      mask = withMaskProps({ surface: emptySurface(1, v), defaultValue: v }, props);
    }
    const next = setLayerMaskOp(this.state.layers, id, mask);
    this.commitLayers(next, () => {
      if (this.state.activeLayerId === id) this.state.activeTarget = 'mask';
    });
    return mask;
  }

  /** Removes a layer's mask (one undo step). */
  public removeLayerMask(id: string): void {
    const layer = requireLayer(this.state.layers, id).layer;
    if (!layer.mask) throw new LayerOperationError(`Layer "${layer.name || id}" has no mask.`);
    this.commitLayers(setLayerMaskOp(this.state.layers, id, null), () => {
      if (this.state.activeLayerId === id) this.state.activeTarget = 'pixels';
    });
  }

  // --- Vector masks ---

  /** The layer for a vector mask command: not a shape layer (its path is its vector mask), not a depth-masked one. */
  private vectorMaskLayer(id: string): ImageLayer {
    const layer = requireLayer(this.state.layers, id).layer;
    const name = layer.name || id;
    if (layer.type === 'shape') throw new LayerOperationError(`Layer "${name}" is a shape layer, whose path already is its vector mask; change it with set_shape_component, or rasterize the layer first.`);
    if (layer.mask?.source) throw new LayerOperationError(`Layer "${name}" has a depth mask, which cannot be combined with a vector mask; remove the depth mask first.`);
    return layer;
  }

  private requireVectorMask(id: string): { layer: ImageLayer; vm: VectorMask } {
    const layer = this.vectorMaskLayer(id);
    if (!layer.vectorMask) throw new LayerOperationError(`Layer "${layer.name || id}" has no vector mask; add one with add_vector_mask.`);
    return { layer, vm: layer.vectorMask };
  }

  /** Components from a path spec: `components`, or one `shape` / `subpaths`. */
  private vectorMaskComponents(path: VectorMaskPathInput): ShapeComponent[] {
    if (path.components?.length && (path.shape !== undefined || path.subpaths !== undefined)) throw new LayerOperationError('Give components, or shape / subpaths, not both.');
    if (path.fillRule !== undefined && path.fillRule !== 'nonzero' && path.fillRule !== 'evenodd') throw new LayerOperationError('fillRule must be nonzero or evenodd.');
    const specs: ShapeGeometryInput[] = path.components?.length ? path.components : [path];
    return specs.map((c, i) => this.componentFrom(c, path.components?.length ? `components[${i}].` : ''));
  }

  /**
   * Layer › Vector Mask: `reveal-all` (an empty path showing everything), `hide-all` (an empty path
   * hiding everything) or `path` (reveals inside the path given). Replaces an existing vector mask;
   * the raster mask is kept and both apply. One undo step. Returns the vector mask.
   */
  public addVectorMask(id: string, from: 'reveal-all' | 'hide-all' | 'path' | 'selection' = 'reveal-all', path: VectorMaskPathInput = {}, trace: SelectionToPathOptions = {}): VectorMask {
    this.vectorMaskLayer(id);
    let vm: VectorMask;
    if (from === 'selection') {
      // Layer › Vector Mask › Current Path, from the selection's traced outline.
      const subpaths = this.traceSelection(trace);
      vm = { components: [{ op: 'combine', subpaths }], fillRule: 'evenodd' };
    } else if (from === 'path') {
      vm = { components: this.vectorMaskComponents(path) };
      if (path.fillRule === 'evenodd') vm.fillRule = 'evenodd';
    } else if (from === 'reveal-all' || from === 'hide-all') {
      if (path.components?.length || path.shape !== undefined || path.subpaths !== undefined) throw new LayerOperationError(`A ${from} vector mask starts empty; use from path to give a path.`);
      vm = { components: [], ...(from === 'reveal-all' ? { inverted: true } : {}) };
    } else {
      throw new LayerOperationError(`Unknown vector mask source "${String(from)}". Use reveal-all, hide-all, path or selection.`);
    }
    this.commitLayers(mapLayer(this.state.layers, id, (l) => ({ ...l, vectorMask: vm }) as ImageLayer));
    return vm;
  }

  /** The selection's outline as subpaths; throws when nothing is selected or nothing is left to trace. */
  private traceSelection(options: SelectionToPathOptions): VectorSubpath[] {
    const sel = this.state.selection;
    if (!sel?.bounds) throw new LayerOperationError('Nothing is selected; select first, then make a path from the selection.');
    if (options.tolerance !== undefined && !(options.tolerance >= 0.1 && options.tolerance <= 10)) throw new LayerOperationError('tolerance must be from 0.1 to 10 px.');
    const subpaths = selectionToSubpaths(sel, options);
    if (!subpaths.length) throw new LayerOperationError('The selection is too small or too faint to trace (below minArea, or under half selected); lower minArea or threshold.');
    return subpaths;
  }

  /**
   * Make Work Path: the selection's outline as closed Bézier subpaths in document pixels, holes
   * included (fill them even-odd), within `tolerance` px. Changes nothing. Throws without a selection.
   */
  public selectionToPath(options: SelectionToPathOptions = {}): { subpaths: VectorSubpath[]; svg: string; fillRule: 'evenodd'; bounds: CropBox | null; anchors: number } {
    const subpaths = this.traceSelection(options);
    const b = vectorMaskBounds({ components: [{ op: 'combine', subpaths }] });
    const r = (n: number) => Math.round(n * 100) / 100;
    return {
      subpaths: roundSubpaths(subpaths),
      svg: subpathsToSvgPath(subpaths),
      fillRule: 'evenodd',
      bounds: b ? { x: r(b.x), y: r(b.y), width: r(b.width), height: r(b.height) } : null,
      anchors: subpaths.reduce((n, sp) => n + sp.anchors.length, 0),
    };
  }

  /**
   * Make Selection: fills a path (`shape`, `subpaths` or `components`, document pixels) into a
   * selection combined with the current one by `mode`, with `feather` px and `antiAlias`. One
   * undo step. Returns whether anything is selected.
   */
  public pathToSelection(path: VectorMaskPathInput, options: PathToSelectionOptions & { mode?: SelectionMode } = {}): boolean {
    if (options.feather !== undefined && !(options.feather >= 0 && options.feather <= 1000)) throw new LayerOperationError('feather must be from 0 to 1000 px.');
    const components = this.vectorMaskComponents(path);
    const { width, height } = this.naturalSize;
    const mask = pathToSelectionMask(components, width, height, { ...options, fillRule: path.fillRule ?? options.fillRule });
    return this.setSelection(mask, options.mode ?? 'replace');
  }

  // --- Document paths (the Paths panel) ---

  /** The document's paths: saved paths and the Work Path, in panel order. */
  public getPaths(): readonly DocumentPath[] {
    return this.state.paths ?? [];
  }

  public getPath(id: string): DocumentPath | null {
    return this.state.paths?.find((p) => p.id === id) ?? null;
  }

  private requirePath(id: string): DocumentPath {
    const path = this.getPath(id);
    if (!path) {
      const ids = this.getPaths().map((p) => `${p.id} (${p.name})`);
      throw new LayerOperationError(`There is no path "${id}"; the paths are ${ids.join(', ') || 'none (make a work path from a selection, or add one)'}.`);
    }
    return path;
  }

  /** Selects a path in the Paths panel (or none). View state: no undo step. */
  public setActivePath(id: string | null): void {
    if (id !== null) this.requirePath(id);
    if ((this.state.activePathId ?? null) === id) return;
    this.state.activePathId = id;
    this.notify();
  }

  private commitPaths(next: DocumentPath[], active?: string | null, commitToHistory = true): void {
    if (commitToHistory) this.recordHistory();
    if (next.length) this.state.paths = next;
    else delete this.state.paths;
    if (active !== undefined) this.state.activePathId = active;
    else if (this.state.activePathId && !next.some((p) => p.id === this.state.activePathId)) this.state.activePathId = null;
    this.notify();
  }

  /**
   * Paths › Make Work Path: the selection's outline, traced, becomes the Work Path (replacing the
   * last one, unless it was saved). One undo step. Returns the path.
   */
  public makeWorkPath(options: SelectionToPathOptions = {}): DocumentPath {
    const subpaths = this.traceSelection(options);
    const paths = this.getPaths();
    const old = paths.find((p) => p.work);
    const work: DocumentPath = { id: old?.id ?? newPathId(), name: WORK_PATH_NAME, components: [{ op: 'combine', subpaths }], fillRule: 'evenodd', work: true };
    this.commitPaths(old ? paths.map((p) => (p === old ? work : p)) : [...paths, work], work.id);
    return work;
  }

  /** A new saved path from geometry (`shape`, `subpaths` or `components`). One undo step. */
  public addPath(input: VectorMaskPathInput & { name?: string }): DocumentPath {
    const paths = this.getPaths();
    const path: DocumentPath = { id: newPathId(), name: input.name?.trim() || `Path ${paths.filter((p) => !p.work).length + 1}`, components: this.vectorMaskComponents(input) };
    if (input.fillRule === 'evenodd') path.fillRule = 'evenodd';
    this.commitPaths([...paths.filter((p) => !p.work), path, ...paths.filter((p) => p.work)], path.id);
    return path;
  }

  /** Replaces a path's geometry (its name is kept). One undo step. */
  public setPathGeometry(id: string, input: VectorMaskPathInput): DocumentPath {
    const old = this.requirePath(id);
    const path: DocumentPath = { ...old, components: this.vectorMaskComponents(input) };
    if (input.fillRule === 'evenodd') path.fillRule = 'evenodd';
    else if (input.fillRule === 'nonzero') delete path.fillRule;
    this.commitPaths(this.getPaths().map((p) => (p.id === id ? path : p)));
    return path;
  }

  /**
   * What the path tools (Path Selection, Direct Selection, Pen) edit: the active path in the Paths
   * panel, else the active layer when it is a shape, else the active layer's vector mask; null
   * when there is none of these (the Pen then starts a new Work Path).
   */
  public pathEditTarget(): PathEditTarget | null {
    const id = this.state.activePathId;
    if (id && this.getPath(id)) return { kind: 'path', id };
    const layer = this.getActiveLayer();
    if (!layer) return null;
    if (layer.type === 'shape') return { kind: 'shape', layerId: layer.id };
    if (layer.vectorMask) return { kind: 'vector-mask', layerId: layer.id };
    return null;
  }

  /** The components a path tool target holds (document pixels). Throws for a target that is gone. */
  public getPathEditComponents(target: PathEditTarget): ShapeComponent[] {
    if (target.kind === 'path') return this.requirePath(target.id).components;
    if (target.kind === 'shape') return requireShapeLayer(this.state.layers, target.layerId).components;
    return this.requireVectorMask(target.layerId).vm.components;
  }

  /**
   * Replaces a path tool target's components: one undo step, or none with `commitToHistory` false
   * (the later moves of a drag whose first move recorded one). A component that still has its
   * `live` shape is kept as given (drop `live` from one whose anchors changed); a shape layer keeps
   * at least one component.
   */
  public setPathEditComponents(target: PathEditTarget, components: readonly ShapeComponent[], commitToHistory = true): void {
    this.getPathEditComponents(target);
    const next = components.map((c, i) =>
      c.live ? { ...c } : this.componentFrom({ op: c.op, subpaths: c.subpaths.filter((sp) => sp.anchors.length) }, `components[${i}].`)
    );
    if (target.kind === 'path') {
      this.commitPaths(this.getPaths().map((p) => (p.id === target.id ? { ...p, components: next } : p)), undefined, commitToHistory);
    } else if (target.kind === 'shape') {
      if (!next.length) throw new LayerOperationError('A shape needs at least one component; delete the layer instead (delete_layer).');
      const { layers } = updateShapeLayer(this.state.layers, target.layerId, () => ({ components: next }), this.shapeEnv(), 'edit its path');
      this.commitLayers(layers, undefined, commitToHistory);
    } else {
      const { vm } = this.requireVectorMask(target.layerId);
      const edges = validVectorMaskEdges(vm.edges, next);
      const nextVm: VectorMask = { ...vm, components: next };
      if (edges.length) nextVm.edges = edges;
      else delete nextVm.edges;
      this.commitLayers(mapLayer(this.state.layers, target.layerId, (l) => ({ ...l, vectorMask: nextVm }) as ImageLayer), undefined, commitToHistory);
    }
  }

  /**
   * The Pen with no path to add to: a new Work Path from `components` (replacing the last one,
   * unless it was saved), made the active path. One undo step. Returns the path.
   */
  public startWorkPath(components: readonly ShapeComponent[]): DocumentPath {
    const paths = this.getPaths();
    const old = paths.find((p) => p.work);
    const work: DocumentPath = {
      id: old?.id ?? newPathId(),
      name: WORK_PATH_NAME,
      components: components.map((c, i) => this.componentFrom({ op: c.op, subpaths: c.subpaths }, `components[${i}].`)),
      work: true,
    };
    this.commitPaths(old ? paths.map((p) => (p === old ? work : p)) : [...paths, work], work.id);
    return work;
  }

  /** Renames a path; renaming the Work Path saves it (Photoshop's Save Path). One undo step. */
  public renamePath(id: string, name: string): DocumentPath {
    const old = this.requirePath(id);
    const trimmed = name.trim();
    if (!trimmed) throw new LayerOperationError('A path needs a name.');
    const path: DocumentPath = { ...old, name: trimmed };
    delete path.work;
    this.commitPaths(this.getPaths().map((p) => (p.id === id ? path : p)));
    return path;
  }

  /** Duplicates a path as a saved path. One undo step. */
  public duplicatePath(id: string, name?: string): DocumentPath {
    const old = this.requirePath(id);
    const copy: DocumentPath = { ...old, id: newPathId(), name: name?.trim() || `${old.name} copy`, components: JSON.parse(JSON.stringify(old.components)) };
    delete copy.work;
    const paths = this.getPaths();
    this.commitPaths([...paths.filter((p) => !p.work), copy, ...paths.filter((p) => p.work)], copy.id);
    return copy;
  }

  /** Deletes a path. One undo step. */
  public deletePath(id: string): void {
    this.requirePath(id);
    this.commitPaths(this.getPaths().filter((p) => p.id !== id));
  }

  /** The area a path fills over the image, as a selection mask. */
  private pathArea(path: DocumentPath, options: PathToSelectionOptions = {}): SelectionMask {
    const { width, height } = this.naturalSize;
    return pathToSelectionMask(path.components, width, height, { ...options, fillRule: path.fillRule ?? options.fillRule });
  }

  /** Paths › Make Selection: loads a path as the selection, combined by `mode`. One undo step. */
  public loadPathAsSelection(id: string, options: PathToSelectionOptions & { mode?: SelectionMode } = {}): boolean {
    if (options.feather !== undefined && !(options.feather >= 0 && options.feather <= 1000)) throw new LayerOperationError('feather must be from 0 to 1000 px.');
    return this.setSelection(this.pathArea(this.requirePath(id), options), options.mode ?? 'replace');
  }

  /**
   * Paths › Fill Path: fills the path's area on a pixel layer (default the active one) with a
   * colour (default the foreground). The selection is not changed. One undo step.
   */
  public fillPath(id: string, options: Omit<FillOptions, 'useSelection'> = {}): PaintStrokeResult {
    const area = this.pathArea(this.requirePath(id));
    if (!area.bounds) throw new LayerOperationError('The path encloses no area to fill.');
    return this.withSelection(area, () => this.fillPixels({ ...options, useSelection: true }));
  }

  /**
   * Paths › Stroke Path: strokes along the path's outline on a pixel layer (default the active
   * one), `width` px wide and centred on it. The selection is not changed. One undo step.
   */
  public strokePath(id: string, options: Omit<StrokeSelectionOptions, 'location'>): PaintStrokeResult {
    const area = this.pathArea(this.requirePath(id), { antiAlias: true });
    if (!area.bounds) throw new LayerOperationError('The path encloses no area; stroke a closed path.');
    return this.withSelection(area, () => this.strokeSelection({ ...options, location: 'center' }));
  }

  /** Paths › Add Vector Mask: masks a layer (default the active one) with a document path. One undo step. */
  public addVectorMaskFromPath(pathId: string, layerId?: string): VectorMask {
    const path = this.requirePath(pathId);
    const id = layerId ?? this.state.activeLayerId;
    if (!id) throw new LayerOperationError('No layer given and none is active; pass layerId (see list_layers).');
    return this.addVectorMask(id, 'path', { components: path.components.map((c) => ({ op: c.op, subpaths: c.subpaths })), ...(path.fillRule ? { fillRule: path.fillRule } : {}) });
  }

  /** Runs `fn` with `mask` as the selection, then puts the selection back, all as one undo step. */
  private withSelection<T>(mask: SelectionMask, fn: () => T): T {
    return this.asOneStep(() => {
      const before = this.state.selection ?? null;
      this.state.selection = mask;
      try {
        return fn();
      } finally {
        this.state.selection = before;
        this.notify();
      }
    });
  }

  /** Replaces a vector mask's path (its properties are kept). One undo step. Returns the vector mask. */
  public setVectorMaskPath(id: string, path: VectorMaskPathInput): VectorMask {
    const { vm } = this.requireVectorMask(id);
    const next: VectorMask = { ...vm, components: this.vectorMaskComponents(path) };
    const kept = validVectorMaskEdges(vm.edges, next.components);
    if (kept.length) next.edges = kept;
    else delete next.edges;
    if (path.fillRule === 'evenodd') next.fillRule = 'evenodd';
    else if (path.fillRule === 'nonzero') delete next.fillRule;
    this.commitLayers(mapLayer(this.state.layers, id, (l) => ({ ...l, vectorMask: next }) as ImageLayer));
    return next;
  }

  /** Changes a vector mask's enabled, linked, inverted, density or feather (the path is kept). One undo step. */
  public setVectorMaskProps(id: string, props: Partial<Pick<VectorMask, 'enabled' | 'linked' | 'inverted' | 'density' | 'feather'>>): VectorMask {
    const { vm } = this.requireVectorMask(id);
    if (props.density !== undefined && !(props.density >= 0 && props.density <= 1)) throw new LayerOperationError('density must be from 0 to 1.');
    if (props.feather !== undefined && !(props.feather >= 0 && props.feather <= 1000)) throw new LayerOperationError('feather must be from 0 to 1000 px.');
    const next: VectorMask = { ...vm };
    for (const k of ['enabled', 'linked', 'inverted'] as const) {
      if (props[k] === undefined) continue;
      if (typeof props[k] !== 'boolean') throw new LayerOperationError(`${k} must be true or false.`);
      if (k === 'inverted' ? props[k] : !props[k]) next[k] = k === 'inverted';
      else delete next[k];
    }
    if (props.density !== undefined) {
      if (props.density === 1) delete next.density;
      else next.density = props.density;
    }
    if (props.feather !== undefined) {
      if (props.feather === 0) delete next.feather;
      else next.feather = props.feather;
    }
    this.commitLayers(mapLayer(this.state.layers, id, (l) => ({ ...l, vectorMask: next }) as ImageLayer));
    return next;
  }

  /** Deletes a layer's vector mask (one undo step). */
  public removeVectorMask(id: string): void {
    this.requireVectorMask(id);
    this.commitLayers(
      mapLayer(this.state.layers, id, (l) => {
        const next = { ...l };
        delete next.vectorMask;
        return next as ImageLayer;
      })
    );
  }

  /**
   * Layer › Rasterize › Vector Mask: multiplies the path (with its density and feather) into the
   * layer's raster mask, adding one when there is none, and removes the vector mask. The raster
   * mask keeps its own properties. One undo step. Returns the raster mask.
   */
  public rasterizeVectorMask(id: string): RasterMask {
    const { layer } = this.requireVectorMask(id);
    const { width, height } = this.canvasSize;
    const raster = layer.mask;
    const plain = { ...layer, vectorMask: { ...layer.vectorMask!, enabled: true }, mask: raster ? { surface: raster.surface, defaultValue: raster.defaultValue } : undefined } as ImageLayer;
    const baked = effectiveLayerMask(plain, width, height, this.guideSurfaceOf)!;
    const mask: RasterMask = raster ? { ...raster, surface: baked.surface, defaultValue: baked.defaultValue } : baked;
    this.commitLayers(
      mapLayer(this.state.layers, id, (l) => {
        const next = { ...l, mask } as ImageLayer;
        delete next.vectorMask;
        return next;
      })
    );
    return mask;
  }

  /** Load Selection from a vector mask's path (density and feather are not applied), inverted with `invert`. */
  public selectionFromVectorMask(id: string, mode: SelectionMode = 'replace', invert = false): boolean {
    const { vm } = this.requireVectorMask(id);
    const { width, height } = this.naturalSize;
    const cov = componentsCoverage(vm.components, { x: 0, y: 0, width, height }, vm.fillRule ?? 'nonzero', (vm.inverted === true) !== invert);
    const bytes = new Uint8Array(cov.length);
    for (let i = 0; i < cov.length; i++) bytes[i] = Math.round(Math.min(1, Math.max(0, cov[i])) * 255);
    return this.setSelection(createSelectionMask(width, height, bytes), mode);
  }

  /** A layer's vector mask with its paths (rounded), or `null` without one. */
  public getVectorMask(id: string): VectorMaskInfo | null {
    const layer = requireLayer(this.state.layers, id).layer;
    const vm = layer.vectorMask;
    if (!vm) return null;
    const b = vectorMaskBounds(vm);
    const r = (n: number) => Math.round(n * 1000) / 1000;
    return {
      layerId: id,
      enabled: vm.enabled !== false,
      linked: vm.linked !== false,
      inverted: vm.inverted === true,
      fillRule: vm.fillRule ?? 'nonzero',
      density: vm.density ?? 1,
      feather: vm.feather ?? 0,
      bounds: b ? { x: r(b.x), y: r(b.y), width: r(b.width), height: r(b.height) } : null,
      components: vm.components.map((c, index) => ({ index, op: c.op, live: c.live ? JSON.parse(JSON.stringify(c.live)) : null, subpaths: roundSubpaths(c.subpaths) })),
      edges: validVectorMaskEdges(vm.edges, vm.components).map((e) => ({ ...e })),
      segmentCount: vectorMaskSegments(vm.components).length,
    };
  }

  /**
   * Hybrid mask: a vector mask segment's edge mode. `hard` (the default) is the path's own sharp
   * edge; `feather` blurs across it by `radius` px (default 4); `matte` solves a corridor from
   * `inner` px inside to `outer` px outside (defaults 4 and 8) from the layer's colours, for hair
   * and fur. Modes blend where they meet. One undo step. Returns the vector mask's info.
   */
  public setVectorMaskEdge(
    id: string,
    at: { component: number; subpath: number; segment: number },
    mode: VectorMaskEdgeMode,
    options: { radius?: number; inner?: number; outer?: number } = {},
    commitToHistory = true
  ): VectorMaskInfo {
    const { layer, vm } = this.requireVectorMask(id);
    const name = layer.name || id;
    const sp = vm.components[at.component]?.subpaths[at.subpath];
    const count = sp ? subpathSegmentCount(sp) : 0;
    if (!sp || !Number.isInteger(at.segment) || at.segment < 0 || at.segment >= count) {
      const where = vm.components.map((c, ci) => c.subpaths.map((p, si) => `component ${ci} subpath ${si}: segments 0..${subpathSegmentCount(p) - 1}`).join('; ')).join('; ');
      throw new LayerOperationError(`The vector mask of "${name}" has no segment ${at.component}/${at.subpath}/${at.segment}; it has ${where || 'no segments'} (see get_vector_mask).`);
    }
    if (mode !== 'hard' && mode !== 'feather' && mode !== 'matte') throw new LayerOperationError(`mode must be hard, feather or matte, got "${String(mode)}".`);
    const num = (v: number | undefined, what: string, lo: number, hi: number) => {
      if (v === undefined) return undefined;
      if (!(typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi)) throw new LayerOperationError(`${what} must be ${lo} to ${hi} px, got ${String(v)}.`);
      return v;
    };
    const radius = num(options.radius, 'radius', 0.5, 250);
    const inner = num(options.inner, 'inner', 0.5, 200);
    const outer = num(options.outer, 'outer', 0.5, 200);
    if (mode !== 'feather' && radius !== undefined) throw new LayerOperationError('radius is for feather edges; matte edges take inner and outer.');
    if (mode !== 'matte' && (inner !== undefined || outer !== undefined)) throw new LayerOperationError('inner and outer are for matte edges; feather edges take radius.');
    const same = (e: VectorMaskEdge) => e.component === at.component && e.subpath === at.subpath && e.segment === at.segment;
    const edges = validVectorMaskEdges(vm.edges, vm.components).filter((e) => !same(e));
    if (mode === 'feather') edges.push({ ...at, mode, radius: radius ?? VECTOR_MASK_EDGE_DEFAULTS.radius });
    else if (mode === 'matte') edges.push({ ...at, mode, inner: inner ?? VECTOR_MASK_EDGE_DEFAULTS.inner, outer: outer ?? VECTOR_MASK_EDGE_DEFAULTS.outer });
    const next: VectorMask = { ...vm };
    if (edges.length) next.edges = edges;
    else delete next.edges;
    this.commitLayers(mapLayer(this.state.layers, layer.id, (l) => ({ ...l, vectorMask: next }) as ImageLayer), undefined, commitToHistory);
    return this.getVectorMask(layer.id)!;
  }

  /** A layer's vector mask over the canvas as a selection mask, hybrid edges, feather and density included. */
  private vectorMaskSelection(layer: ImageLayer): SelectionMask {
    const { width, height } = this.naturalSize;
    const vm = layer.vectorMask!;
    const v = vectorMaskCoverage(vm, width, height, vm.edges?.length ? layerGuide(layer, width, height, this.guideSurfaceOf) : null);
    const bytes = new Uint8Array(v.length);
    for (let i = 0; i < v.length; i++) bytes[i] = Math.round(v[i] * 255);
    return createSelectionMask(width, height, bytes);
  }

  /** Changes any layer mask's density, feather, enabled or linked flag (pixels kept). Returns the mask. */
  public setLayerMaskProps(id: string, props: LayerMaskProps, commitToHistory = true): RasterMask {
    const layer = requireLayer(this.state.layers, id).layer;
    if (!layer.mask) throw new LayerOperationError(`Layer "${layer.name || id}" has no mask; add one with add_layer_mask.`);
    const mask = withMaskProps(layer.mask, props);
    this.commitLayers(setLayerMaskOp(this.state.layers, id, mask), undefined, commitToHistory);
    return mask;
  }

  /**
   * Bakes a pixel layer's mask into its pixels (alpha × coverage, including density, feather or
   * the depth map) and removes the mask, as one undo step.
   */
  public async applyLayerMask(id: string): Promise<void> {
    const loc = requireLayer(this.state.layers, id);
    const layer = loc.layer;
    if (layer.type !== 'pixel') throw new LayerOperationError(`Only a pixel layer's mask can be applied to its pixels; "${id}" is a ${layer.type} layer. Remove the mask or keep it.`);
    if (!layer.mask) throw new LayerOperationError(`Layer "${layer.name || id}" has no mask.`);
    requireUnlocked(layer, 'pixels', 'apply its mask');
    const { width, height } = this.naturalSize;
    await this.renderer.prepareLayerAssets([layer], width, height);
    const sources = this.renderer.compositorSources(width, height);
    const surface = this.surfaceOf(layer);
    let out = surface;
    const b = surface.bounds;
    if (b) {
      const draft = new SurfaceDraft(surface);
      for (const t of tilesInRect(b)) {
        const data = draft.peek(t.tx, t.ty);
        if (!data) continue;
        const r = { x: t.tx * TILE + layer.offset.x, y: t.ty * TILE + layer.offset.y, width: TILE, height: TILE };
        const cov = this.compositor.maskCoverage(layer, r, sources);
        if (!cov) continue;
        const d = draft.tile(t.tx, t.ty);
        for (let p = 0, i = 3; p < cov.length; p++, i += 4) d[i] = Math.round(d[i] * cov[p]);
      }
      out = draft.commit();
    }
    const next: PixelLayer = { ...layer, surface: out };
    delete next.mask;
    delete next.source;
    this.commitLayers(mapLayer(this.state.layers, id, () => next), () => {
      if (this.state.activeLayerId === id) this.state.activeTarget = 'pixels';
    });
  }

  /**
   * Layer via Copy (or via Cut): a new pixel layer with the selected pixels of a pixel layer (the
   * active one by default), directly above it, as one undo step. Returns the new id.
   */
  public layerViaCopy(options: { layerId?: string; cut?: boolean; name?: string } = {}): string {
    const id = options.layerId ?? this.state.activeLayerId;
    if (!id) throw new LayerOperationError('No layer given and none is active; pass layerId (see list_layers).');
    const loc = requireLayer(this.state.layers, id);
    const layer = loc.layer;
    if (layer.type !== 'pixel') throw new LayerOperationError(`Layer via copy needs a pixel layer; "${id}" is a ${layer.type} layer.`);
    const sel = this.state.selection;
    if (!sel?.bounds) throw new LayerOperationError('Nothing is selected; select the pixels to copy first.');
    if (options.cut) requireUnlocked(layer, 'pixels', 'cut from it');
    const surface = this.surfaceOf(layer);
    const sb = sel.bounds;
    const src = { x: sb.x - layer.offset.x, y: sb.y - layer.offset.y, width: sb.width, height: sb.height };
    const px = readRegion(surface, src);
    const kept = options.cut ? new Uint8ClampedArray(px) : null;
    for (let y = 0; y < sb.height; y++) {
      for (let x = 0; x < sb.width; x++) {
        const c = sel.data[(sb.y + y) * sel.width + sb.x + x];
        const i = (y * sb.width + x) * 4 + 3;
        if (kept) kept[i] = Math.round(kept[i] * (1 - c / 255));
        px[i] = Math.round(px[i] * (c / 255));
      }
    }
    const copy: PixelLayer = {
      type: 'pixel',
      id: newLayerId(),
      name: options.name?.trim() || `${layer.name || 'Layer'} ${options.cut ? 'cut' : 'copy'}`,
      visible: true,
      opacity: 1,
      blend: 'normal',
      surface: surfaceFromPixels({ width: src.width, height: src.height, data: px }, 4, src.x, src.y),
      offset: { ...layer.offset },
    };
    let next = insertLayer(this.state.layers, copy, loc.parent?.id ?? null, loc.index + 1);
    if (kept) {
      const cutLayer: PixelLayer = { ...layer, surface: writeRegion(surface, src, kept) };
      delete cutLayer.source;
      next = mapLayer(next, id, () => cutLayer);
    }
    this.commitLayers(next, () => {
      this.state.activeLayerId = copy.id;
      this.state.activeTarget = 'pixels';
    });
    return copy.id;
  }

  // --- Free Transform ---

  private openTransform: FreeTransformSession | null = null;

  /** The Free Transform in progress (see `beginFreeTransform`), or `null`. */
  public getFreeTransform(): FreeTransformSession | null {
    if (this.openTransform && !this.openTransform.isOpen) this.openTransform = null;
    return this.openTransform;
  }

  private transformHost(): FreeTransformHost {
    return {
      layers: () => this.state.layers,
      activeLayerId: () => this.state.activeLayerId,
      activeTarget: () => this.state.activeTarget,
      selection: () => (this.state.selection?.bounds ? this.state.selection : null),
      canvas: () => this.naturalSize,
      pixelsOf: (layer) => this.surfaceOf(layer),
      shapeEnv: () => this.shapeEnv(),
      textEnv: () => this.textEnv(),
      capture: () => this.captureHistoryEntry(),
      show: (layers, selection, active) => {
        this.state.layers = layers;
        this.state.selection = selection;
        if (active !== this.state.activeLayerId) {
          this.state.activeLayerId = active;
          this.state.activeTarget = 'pixels';
        }
        this.notify();
      },
      record: (before) => {
        if (this.isApplyingHistory) return;
        this.undoStack.push(before as HistoryEntry);
        if (this.undoStack.length > this.maxHistoryDepth) this.undoStack.shift();
        this.redoStack = [];
        this.trimHistoryBytes();
        this.notify();
      },
      restore: (before) => {
        const e = before as HistoryEntry;
        this.state.layers = e.layers;
        this.state.selection = e.selection;
        this.state.activeLayerId = e.activeLayerId;
        this.state.activeTarget = e.activeTarget;
        this.notify();
      },
    };
  }

  /**
   * Starts a Free Transform (Edit › Free Transform, Transform Selection, or a transform of a Layer
   * via Copy): of the layer's pixels with its linked mask, an unlinked mask alone, the selected
   * pixels or just the selection outline (see `FreeTransformInit`). Change the geometry with
   * `session.update` (live preview, no history), then `commit()` (one undo step) or `cancel()`.
   * Refused while another transform is open.
   */
  public beginFreeTransform(init: FreeTransformInit = {}): FreeTransformSession {
    if (this.getFreeTransform()) throw new LayerOperationError('A Free Transform is already open; commit or cancel it first.');
    const session = new FreeTransformSession(this.transformHost(), init);
    this.openTransform = session;
    this.notify();
    return session;
  }

  /**
   * Transforms in one step (agents, scripts): begins a Free Transform for `spec`, sets its corners
   * from exactly one of `matrix` (document-space affine), `corners` (where the frame's corners go:
   * distort / perspective) or `params` (scale, rotate, skew and move about a reference point), and
   * commits it as one undo step. Returns what changed and the new bounds.
   */
  public transformLayer(spec: FreeTransformInit & { matrix?: AffineMatrix; corners?: Quad; params?: TransformParams; warp?: WarpMesh | WarpPreset | null }): FreeTransformResult {
    const given = [spec.matrix, spec.corners, spec.params].filter((v) => v !== undefined).length;
    if (given > 1) throw new LayerOperationError('Give only one of matrix, corners and params.');
    if (!given && spec.warp === undefined) throw new LayerOperationError('Give matrix, corners or params (or a warp).');
    if (spec.matrix && !(Array.isArray(spec.matrix) && spec.matrix.length === 6 && spec.matrix.every(Number.isFinite))) {
      throw new LayerOperationError('matrix must be six finite numbers [a, b, c, d, e, f] (x\' = a·x + c·y + e, y\' = b·x + d·y + f).');
    }
    if (spec.matrix) {
      const [a, b, c, d] = spec.matrix;
      if (Math.abs(a * d - b * c) < 1e-9) throw new LayerOperationError('matrix is singular (it collapses the layer to a line); its determinant a·d − b·c must not be 0.');
    }
    const session = this.beginFreeTransform(spec);
    try {
      // Relative to where the content is now (a smart object's current placement).
      const g = session.startGeometry;
      const corners = spec.matrix ? (g.corners.map((p) => applyMatrix(spec.matrix!, p)) as unknown as Quad) : spec.corners ? spec.corners : spec.params ? applyParams(g, spec.params) : g.corners;
      let warp: WarpMesh | null = spec.warp === undefined ? (g.warp ?? null) : null;
      if (spec.warp) {
        if ('style' in spec.warp) {
          if (!WARP_STYLES.includes(spec.warp.style)) throw new LayerOperationError(`Unknown warp style "${String(spec.warp.style)}". Styles: ${WARP_STYLES.join(', ')}.`);
          warp = presetWarp(session.box, spec.warp);
        } else {
          if (!isValidWarp(spec.warp)) throw new LayerOperationError('mesh must have us and vs (knots from 0 to 1, increasing) and (3·columns + 1) × (3·rows + 1) finite points, row by row.');
          warp = spec.warp;
        }
      }
      session.update({ corners, warp }, false);
      return session.commit();
    } catch (e) {
      session.cancel();
      throw e;
    }
  }

  /** Flips the layer (or its selected pixels, or the outline) about the frame's centre, exactly (one undo step). */
  public flipLayer(axis: 'horizontal' | 'vertical', init: FreeTransformInit = {}): FreeTransformResult {
    if (axis !== 'horizontal' && axis !== 'vertical') throw new LayerOperationError(`axis must be horizontal or vertical, got "${String(axis)}".`);
    const session = this.beginFreeTransform({ interpolation: 'nearest', ...init });
    try {
      session.update({ corners: flipCorners(session.startGeometry, axis) }, false);
      return session.commit();
    } catch (e) {
      session.cancel();
      throw e;
    }
  }

  /**
   * Rotates by a quarter turn (90 clockwise, −90 counter-clockwise) or 180 about the frame's
   * centre, snapped so pixels land on whole pixels: exact, no resampling (one undo step).
   */
  public rotateLayer90(turn: 90 | -90 | 180, init: FreeTransformInit = {}): FreeTransformResult {
    if (turn !== 90 && turn !== -90 && turn !== 180) throw new LayerOperationError(`turn must be 90, -90 or 180, got ${String(turn)}.`);
    const session = this.beginFreeTransform({ interpolation: 'nearest', ...init });
    try {
      // The frame in the document (a smart object's placed outline).
      const b = session.smartObject || session.typeLayer ? (transformedBox(session.startGeometry) ?? session.box) : session.box;
      // About the centre, rounded so an odd-by-even box still lands on the pixel grid.
      const cx = b.x + b.width / 2;
      const cy = b.y + b.height / 2;
      const ox = turn === 180 ? 0 : Math.round(cx - b.height / 2) - (cx - b.height / 2);
      const oy = turn === 180 ? 0 : Math.round(cy - b.width / 2) - (cy - b.width / 2);
      const m: AffineMatrix =
        turn === 90 ? [0, 1, -1, 0, cx + cy + ox, cy - cx + oy] : turn === -90 ? [0, -1, 1, 0, cx - cy + ox, cy + cx + oy] : [-1, 0, 0, -1, 2 * cx, 2 * cy];
      session.update({ corners: session.startGeometry.corners.map((p) => applyMatrix(m, p)) as unknown as Quad }, false);
      return session.commit();
    } catch (e) {
      session.cancel();
      throw e;
    }
  }

  /** Adds a `develop` or `blur` filter to a pixel layer (one undo step). Returns the layer's filters. */
  public addLayerFilter(id: string, filter: Partial<LayerFilter> & { kind: LayerFilter['kind'] }): LayerFilter[] {
    const f = normalizeFilter(filter);
    const next = addLayerFilterOp(this.state.layers, id, f);
    this.commitLayers(next);
    return (findLayer(next, id)!.layer as PixelLayer).filters ?? [];
  }

  /** Changes one filter (one undo step, or none with `commitToHistory = false` during a drag). Returns the filters. */
  public updateLayerFilter(id: string, filterId: string, changes: Record<string, unknown>, commitToHistory = true): LayerFilter[] {
    const next = updateLayerFilterOp(this.state.layers, id, filterId, changes);
    this.commitLayers(next, undefined, commitToHistory);
    return (findLayer(next, id)!.layer as PixelLayer).filters ?? [];
  }

  /** Removes one filter (one undo step). Returns the remaining filters. */
  public removeLayerFilter(id: string, filterId: string): LayerFilter[] {
    const next = removeLayerFilterOp(this.state.layers, id, filterId);
    this.commitLayers(next);
    return (findLayer(next, id)!.layer as PixelLayer).filters ?? [];
  }

  // --- Smart objects ---

  private get canvasSize(): { width: number; height: number; effects: ImageEffectsEngine } {
    return { ...this.naturalSize, effects: this.effectsEngine };
  }

  /**
   * Layer › Smart Objects › Convert to Smart Object (one undo step): sibling layers (default the
   * active one) become one smart object at the topmost one's position. A single pixel layer keeps
   * its id and properties and its filters become smart filters (it renders exactly as before);
   * anything else nests as a layer document. Returns the smart object's id.
   */
  public convertToSmartObject(ids?: string[], options: { name?: string } = {}): string {
    const list = ids?.length ? ids : this.state.activeLayerId ? [this.state.activeLayerId] : [];
    if (!list.length) throw new LayerOperationError('No layers given and none is active; pass layerIds (see list_layers).');
    const res = convertToSmartObjectOp(this.state.layers, list, this.canvasSize, { surfaceOf: (l) => this.surfaceOf(l), name: options.name });
    this.commitLayers(res.layers, () => {
      this.state.activeLayerId = res.layer.id;
      this.state.activeTarget = 'pixels';
    });
    return res.layer.id;
  }

  /** Layer › Smart Objects › Rasterize (one undo step): the smart object becomes a pixel layer holding what it renders. */
  public rasterizeSmartObject(id: string): string {
    const res = rasterizeSmartObjectOp(this.state.layers, id);
    this.commitLayers(res.layers, () => {
      if (this.state.activeLayerId === id && this.state.activeTarget === 'filter-mask') this.state.activeTarget = 'pixels';
    });
    return id;
  }

  /** A smart object's contents, placement and smart filters as plain data (see `SmartObjectInfo`). */
  public getSmartObject(id: string): SmartObjectInfo {
    const layer = requireSmartObject(this.state.layers, id);
    const c = layer.contents;
    const g = placementGeometry(layer);
    const readout = describeTransform(g);
    const stack = layer.smartFilters;
    return {
      layerId: layer.id,
      contents: {
        id: c.id,
        name: c.name,
        kind: c.kind,
        width: c.width,
        height: c.height,
        decoded: isContentsDecoded(c),
        fileType: c.file?.type ?? null,
        linkedPath: c.linked?.path ?? null,
        instances: instancesOf(this.state.layers, c.id),
        layerCount: c.document ? flattenLayers(c.document.layers).length : 0,
      },
      placement: {
        corners: g.corners.map((p) => ({ x: p.x, y: p.y })) as unknown as Quad,
        warp: layer.placement.warp ?? null,
        interpolation: layer.placement.interpolation ?? 'bicubic',
        affine: readout.affine,
        scaleX: readout.scaleX,
        scaleY: readout.scaleY,
        rotate: readout.rotate,
        skewX: readout.skewX,
        center: anchorPoint(g, 'center'),
        bounds: transformedBox(g),
      },
      smartFilters: {
        enabled: stack?.enabled ?? true,
        filters: (stack?.filters ?? []).map((f) => (f.kind === 'psd' ? { id: f.id, kind: 'psd', name: f.name, enabled: f.enabled, blend: f.blend, opacity: f.opacity } : { ...f })),
        mask: stack?.mask
          ? { enabled: stack.mask.enabled !== false, linked: stack.mask.linked !== false, density: stack.mask.density ?? 1, feather: stack.mask.feather ?? 0, bounds: contentBounds(stack.mask.surface), defaultValue: stack.mask.defaultValue }
          : null,
      },
      bounds: this.getLayerBounds(id),
    };
  }

  /**
   * Sets a smart object's placement (one undo step, or none with `commitToHistory = false` during a
   * drag): where the contents' corners land, an optional warp in contents pixels and the
   * interpolation. The contents render again from the source; a linked mask follows a warp-free
   * change. Returns the new placement summary.
   */
  public setSmartObjectPlacement(id: string, placement: SmartPlacement, commitToHistory = true): SmartObjectInfo['placement'] & { masksMoved: boolean } {
    const res = setSmartPlacement(this.state.layers, id, placement, this.canvasSize);
    this.commitLayers(res.layers, undefined, commitToHistory);
    return { ...this.getSmartObject(id).placement, masksMoved: res.masksMoved };
  }

  /**
   * Sets a smart object's transform absolutely (one undo step): exactly one of `corners` (where the
   * contents' corners land), `matrix` (contents pixels → document) or the numbers (`scaleX`,
   * `scaleY` in percent of the contents' own size, `rotate`, `skewX`, `skewY`, and `x`, `y` where
   * the contents' centre goes, default where it is now); plus, optionally, a warp (a preset, a mesh
   * in contents pixels, or `null` to remove it) and the interpolation. Unlike `transformLayer`,
   * nothing is relative to the current transform.
   */
  public setSmartObjectTransform(
    id: string,
    spec: {
      corners?: Quad;
      matrix?: AffineMatrix;
      scaleX?: number;
      scaleY?: number;
      rotate?: number;
      skewX?: number;
      skewY?: number;
      x?: number;
      y?: number;
      warp?: WarpMesh | WarpPreset | null;
      interpolation?: Interpolation;
    }
  ): SmartObjectInfo['placement'] & { masksMoved: boolean } {
    const layer = requireSmartObject(this.state.layers, id);
    const g = placementGeometry(layer);
    const numeric = (['scaleX', 'scaleY', 'rotate', 'skewX', 'skewY', 'x', 'y'] as const).filter((k) => spec[k] !== undefined);
    const ways = [spec.corners !== undefined, spec.matrix !== undefined, numeric.length > 0].filter(Boolean).length;
    if (ways > 1) throw new LayerOperationError('Give the transform only one way: corners, matrix, or the numbers (scaleX, scaleY, rotate, skewX, skewY, x, y).');
    let corners: Quad = g.corners;
    if (spec.corners) corners = spec.corners;
    else if (spec.matrix) {
      if (!(Array.isArray(spec.matrix) && spec.matrix.length === 6 && spec.matrix.every(Number.isFinite))) throw new LayerOperationError("matrix must be six finite numbers [a, b, c, d, e, f] (x' = a·x + c·y + e, y' = b·x + d·y + f).");
      const [a, b, c, d] = spec.matrix;
      if (Math.abs(a * d - b * c) < 1e-9) throw new LayerOperationError('matrix is singular (it collapses the contents to a line); a·d − b·c must not be 0.');
      corners = cornersFromMatrix(g.box, spec.matrix);
    } else if (numeric.length) {
      if (spec.scaleX === 0 || spec.scaleY === 0) throw new LayerOperationError('scaleX and scaleY must not be 0 (that collapses the contents to a line).');
      for (const k of numeric) if (!Number.isFinite(spec[k] as number)) throw new LayerOperationError(`${k} must be a finite number.`);
      const now = describeTransform(g);
      const centre = anchorPoint(g, 'center');
      const params = {
        scaleX: spec.scaleX ?? (now.affine ? now.scaleX : 100),
        scaleY: spec.scaleY ?? (now.affine ? now.scaleY : 100),
        rotate: spec.rotate ?? (now.affine ? now.rotate : 0),
        skewX: spec.skewX ?? (now.affine ? now.skewX : 0),
        skewY: spec.skewY ?? 0,
      };
      const m = matrixFromParams(g.box, { ...params, reference: 'center' });
      const cx = g.box.width / 2;
      const cy = g.box.height / 2;
      const to = { x: spec.x ?? centre.x, y: spec.y ?? centre.y };
      corners = cornersFromMatrix(g.box, multiplyMatrices(m, translateMatrix(to.x - cx, to.y - cy)));
    }
    let warp: WarpMesh | null | undefined = layer.placement.warp ?? null;
    if (spec.warp === null) warp = null;
    else if (spec.warp) {
      if ('style' in spec.warp) {
        if (!WARP_STYLES.includes(spec.warp.style)) throw new LayerOperationError(`Unknown warp style "${String(spec.warp.style)}". Styles: ${WARP_STYLES.join(', ')}.`);
        warp = presetWarp(g.box, spec.warp);
      } else {
        if (!isValidWarp(spec.warp)) throw new LayerOperationError('mesh must have us and vs (knots from 0 to 1, increasing) and (3·columns + 1) × (3·rows + 1) finite points in contents pixels, row by row.');
        warp = spec.warp;
      }
    }
    const next: SmartPlacement = { corners, warp, interpolation: spec.interpolation ?? layer.placement.interpolation };
    return this.setSmartObjectPlacement(id, next);
  }

  /**
   * Layer › Smart Objects › Replace Contents (one undo step): new contents for the smart object and
   * every instance linked to it, from RGBA pixels, PSD bytes (a layer document) or contents. Each
   * instance keeps its scale and rotation about the contents' centre. Returns the contents id and
   * the layers that changed.
   */
  public replaceSmartObjectContents(
    id: string,
    source: { pixels: PixelBuffer; name?: string } | { psd: Uint8Array; name?: string } | { contents: SmartContents }
  ): { contentsId: string; width: number; height: number; layerIds: string[] } {
    const layer = requireSmartObject(this.state.layers, id);
    let contents: SmartContents;
    if ('contents' in source) contents = source.contents;
    else if ('pixels' in source) contents = rasterContents(source.pixels, source.name ?? layer.contents.name.replace(/\.\w+$/, '.png'));
    else {
      const psd = importPsd(source.psd, { newId: () => newLayerId() });
      contents = documentContents({ layers: psd.layers, globalLight: psd.globalLight, patterns: psd.patterns.length ? psd.patterns : undefined }, psd.width, psd.height, source.name ?? `${layer.name || 'Contents'}.psb`);
      contents.file = { bytes: source.psd.slice(), type: psd.info.psb ? 'psb' : 'psd' };
    }
    const res = replaceContentsOp(this.state.layers, layer.contents.id, contents, this.canvasSize);
    this.commitLayers(res.layers);
    return { contentsId: layer.contents.id, width: contents.width, height: contents.height, layerIds: res.ids };
  }

  /** `replaceSmartObjectContents` from an image (PNG data URL or base64 decodes anywhere; other formats need a browser). */
  public async replaceSmartObjectContentsFromImage(id: string, image: string, name?: string): Promise<{ contentsId: string; width: number; height: number; layerIds: string[] }> {
    const pixels = await this.decodeImage(image);
    return this.replaceSmartObjectContents(id, { pixels, name });
  }

  /**
   * Layer › Smart Objects › Export Contents: the file the contents came from while unedited, else a
   * PNG (raster contents) or a PSD / PSB of the nested document. Returns the file name, MIME type
   * and bytes.
   */
  public exportSmartObjectContents(id: string): { name: string; mimeType: string; bytes: Uint8Array } {
    const layer = requireSmartObject(this.state.layers, id);
    const c = layer.contents;
    const base = c.name.replace(/\.\w+$/, '') || 'Contents';
    if (c.file) {
      const mime: Record<string, string> = { psd: 'image/vnd.adobe.photoshop', psb: 'image/vnd.adobe.photoshop', pdf: 'application/pdf', ...BROWSER_IMAGE_TYPES };
      const ext = c.file.type.toLowerCase();
      return { name: /\.\w+$/.test(c.name) ? c.name : `${base}.${ext}`, mimeType: mime[ext] ?? 'application/octet-stream', bytes: c.file.bytes };
    }
    if (!isContentsDecoded(c)) throw new LayerOperationError(`The contents of "${layer.name || id}" are not available here.`);
    const f = smartContentsFile(c);
    return { name: f.name, mimeType: f.name.endsWith('.png') ? 'image/png' : 'image/vnd.adobe.photoshop', bytes: f.bytes };
  }

  /**
   * Layer › Smart Objects › New Smart Object via Copy (`linked: false`: independent contents) or a
   * linked duplicate (`linked: true`: edits to the contents show in both), directly above, as one
   * undo step. Returns the copy's id.
   */
  public copySmartObject(id: string, linked = false, name?: string): string {
    const res = copySmartObjectOp(this.state.layers, id, linked, name);
    this.commitLayers(res.layers, () => {
      this.state.activeLayerId = res.layer.id;
      this.state.activeTarget = 'pixels';
    });
    return res.layer.id;
  }

  /** Adds a smart filter (`develop` or `blur`, with `blend` and `opacity`) at `index` (default the top), as one undo step. */
  public addSmartFilter(id: string, filter: Record<string, unknown> & { kind: string }, index?: number, options: { useSelection?: boolean } = {}): SmartFilter {
    const res = addSmartFilterOp(this.state.layers, id, normalizeSmartFilter(filter), this.canvasSize, index);
    return this.asOneStep(() => {
      this.commitLayers(res.layers);
      this.maskFiltersWithSelection(id, options.useSelection);
      return res.filter;
    });
  }

  /**
   * After adding a smart filter: with `useSelection` and a selection, sets the filter mask from
   * it in the same undo step (Photoshop limits a filter to the selection). Returns whether it did.
   */
  private maskFiltersWithSelection(id: string, useSelection: boolean | undefined): boolean {
    if (!useSelection || !this.state.selection?.bounds) return false;
    this.setSmartFilterMask(id, 'selection', {}, false);
    return true;
  }

  /** Changes one smart filter (one undo step, or none with `commitToHistory = false` during a drag). */
  public updateSmartFilter(id: string, filterId: string, changes: Record<string, unknown>, commitToHistory = true): SmartFilter {
    const res = updateSmartFilterOp(this.state.layers, id, filterId, changes, this.canvasSize);
    this.commitLayers(res.layers, undefined, commitToHistory);
    return res.filter;
  }

  /** Removes one smart filter (one undo step). Returns the remaining filters. */
  public removeSmartFilter(id: string, filterId: string): SmartFilter[] {
    const res = removeSmartFilterOp(this.state.layers, id, filterId, this.canvasSize);
    this.commitLayers(res.layers);
    return res.layer.smartFilters?.filters ?? [];
  }

  /** Moves one smart filter to `index` (0 = bottom, applied first), as one undo step. Returns the filters. */
  public moveSmartFilter(id: string, filterId: string, index: number): SmartFilter[] {
    const res = moveSmartFilterOp(this.state.layers, id, filterId, index, this.canvasSize);
    this.commitLayers(res.layers);
    return res.layer.smartFilters?.filters ?? [];
  }

  /** Turns a smart object's whole filter stack on or off (one undo step). */
  public setSmartFiltersEnabled(id: string, enabled: boolean): boolean {
    const res = setSmartFiltersEnabledOp(this.state.layers, id, enabled, this.canvasSize);
    this.commitLayers(res.layers);
    return res.layer.smartFilters?.enabled ?? true;
  }

  /**
   * Sets the smart filter mask (one undo step): `reveal-all`, `hide-all`, `selection` (the
   * selection's coverage), or `none` to remove it; `props` sets density, feather, enabled and linked.
   * Painting it targets channel `filter-mask`. Returns the mask, or `null` when removed.
   */
  public setSmartFilterMask(id: string, from: 'reveal-all' | 'hide-all' | 'selection' | 'none' | 'keep', props: LayerMaskProps = {}, commitToHistory = true): RasterMask | null {
    const layer = requireSmartObject(this.state.layers, id);
    let mask: RasterMask | null;
    if (from === 'none') mask = null;
    else if (from === 'keep') {
      if (!layer.smartFilters?.mask) throw new LayerOperationError(`Smart object "${layer.name || id}" has no filter mask; add one with from reveal-all, hide-all or selection.`);
      mask = withMaskProps(layer.smartFilters.mask, props);
    } else if (from === 'selection') {
      const sel = this.state.selection;
      if (!sel?.bounds) throw new LayerOperationError('Nothing is selected; select first, or use reveal-all / hide-all.');
      mask = this.maskFromSelection(sel, props);
    } else {
      const v = from === 'reveal-all' ? 255 : 0;
      mask = withMaskProps({ surface: emptySurface(1, v), defaultValue: v }, props);
    }
    const res = setSmartFilterMaskOp(this.state.layers, id, mask, this.canvasSize);
    this.commitLayers(res.layers, () => {
      if (this.state.activeLayerId !== id) return;
      if (mask && from !== 'keep') this.state.activeTarget = 'filter-mask';
      else if (!mask && this.state.activeTarget === 'filter-mask') this.state.activeTarget = 'pixels';
    }, commitToHistory);
    return res.layer.smartFilters?.mask ?? null;
  }

  /**
   * Decodes smart object contents that came as files the synchronous decoders cannot read (a JPEG
   * or TIFF embedded in a PSD), through the browser's image decoder. No undo step: the pixels on
   * screen do not change. Returns the contents ids still undecoded.
   */
  public async prepareSmartObjects(): Promise<string[]> {
    const pending = new Map<string, SmartContents>();
    for (const l of flattenLayers(this.state.layers)) {
      if (l.type === 'smart' && !isContentsDecoded(l.contents) && l.contents.file && BROWSER_IMAGE_TYPES[l.contents.file.type]) pending.set(l.contents.id, l.contents);
    }
    const left: string[] = [];
    for (const [cid, c] of pending) {
      try {
        const url = `data:${BROWSER_IMAGE_TYPES[c.file!.type]};base64,${bytesToBase64(c.file!.bytes)}`;
        const px = await this.decodeImage(url);
        const decoded: SmartContents = { ...c, kind: 'raster', raster: rasterContents(px, c.name, cid).raster, width: px.width, height: px.height };
        const swap = (layers: ImageLayer[]) => {
          let out = layers;
          for (const l of flattenLayers(layers)) if (l.type === 'smart' && l.contents.id === cid) out = mapLayer(out, l.id, (x) => ({ ...(x as SmartObjectLayer), contents: decoded }));
          return out;
        };
        this.state.layers = swap(this.state.layers);
        for (const e of [...this.undoStack, ...this.redoStack]) e.layers = swap(e.layers);
      } catch {
        left.push(cid);
      }
    }
    if (pending.size) this.notify();
    return left;
  }

  // --- Smart object contents (Edit Contents) ---

  private contentsStack: Array<{ layerId: string; contentsId: string; name: string; saved: SavedDocument }> = [];

  /** The smart objects whose contents are open (outermost first); empty when the document itself is shown. */
  public getEditingContents(): Array<{ layerId: string; name: string }> {
    return this.contentsStack.map((e) => ({ layerId: e.layerId, name: e.name }));
  }

  /**
   * Layer › Smart Objects › Edit Contents: shows the smart object's contents as a document of their
   * own (a layer document, or raster contents as one pixel layer), with their own undo history.
   * Every editor operation and tool then works on the contents until `closeSmartObjectContents`.
   * Contents can nest. Returns the contents' size and layer ids.
   */
  public editSmartObjectContents(id: string): { layerId: string; depth: number; width: number; height: number; layerIds: string[] } {
    if (this.getFreeTransform()) throw new LayerOperationError('A Free Transform is open; commit or cancel it first.');
    const layer = requireSmartObject(this.state.layers, id);
    const c = layer.contents;
    if (!isContentsDecoded(c)) throw new LayerOperationError(`The contents of "${layer.name || id}" are a ${c.file?.type ?? 'file'} that could not be decoded here; run prepareSmartObjects() in a browser first.`);
    const saved: SavedDocument = {
      state: { ...this.state },
      undo: this.undoStack,
      redo: this.redoStack,
      initial: this.initialSnapshot,
      element: this.imageElement,
      samplePixels: this.samplePixels,
      samplePixelsOverride: this.samplePixelsOverride,
      psdResolution: this.psdResolution,
    };
    const layers: ImageLayer[] =
      c.kind === 'document'
        ? c.document!.layers
        : [{ type: 'pixel', id: newLayerId(), name: 'Layer 0', visible: true, opacity: 1, blend: 'normal', surface: c.raster!, offset: { x: 0, y: 0 } }];
    this.contentsStack.push({ layerId: layer.id, contentsId: c.id, name: layer.name || c.name, saved });
    const s = this.state;
    this.state = {
      ...s,
      sourceUrl: null,
      imageDimensions: { width: c.width, height: c.height },
      crop: null,
      transform: { ...DEFAULT_TRANSFORM_VALUES },
      layers,
      activeLayerId: layers.length ? layers[layers.length - 1].id : null,
      activeTarget: 'pixels',
      selection: null,
      selectedAnnotationId: null,
      outputOpacity: 1,
      zoom: 1,
      pan: { x: 0, y: 0 },
      editingContents: this.getEditingContents(),
    };
    delete this.state.legacyOutputBlur;
    if (c.document?.globalLight) this.state.globalLight = c.document.globalLight;
    else delete this.state.globalLight;
    if (c.document?.patterns?.length) this.state.patterns = c.document.patterns;
    else delete this.state.patterns;
    this.imageElement = null;
    this.samplePixels = null;
    this.samplePixelsOverride = false;
    this.undoStack = [];
    this.redoStack = [];
    this.viewKey = [];
    this.initialSnapshot = this.captureHistoryEntry();
    this.notify();
    return { layerId: layer.id, depth: this.contentsStack.length, width: c.width, height: c.height, layerIds: flattenLayers(layers).map((l) => l.id) };
  }

  /**
   * Closes the innermost open contents: with `save` (default) the edited layers become the smart
   * object's contents, and it and every linked instance render again (one undo step in the
   * document); without, the edits are dropped. Returns the smart object and the layers that changed.
   */
  public closeSmartObjectContents(save = true): { layerId: string; changed: boolean; layerIds: string[] } {
    const top = this.contentsStack.pop();
    if (!top) throw new LayerOperationError('No smart object contents are open; open them with edit_smart_object_contents.');
    if (this.openTransform?.isOpen) this.openTransform.cancel();
    this.openTransform = null;
    const edited = this.state;
    const changed = save && this.undoStack.length > 0;
    let next: SmartContents | null = null;
    if (changed) {
      const layer = findLayer(top.saved.state.layers, top.layerId)?.layer as SmartObjectLayer | undefined;
      const old = layer?.contents;
      const { width, height } = edited.imageDimensions;
      const only = edited.layers.length === 1 ? edited.layers[0] : null;
      const plain =
        only?.type === 'pixel' && only.visible && only.opacity === 1 && only.blend === 'normal' && !only.mask && !only.effects && !only.filters?.length && !only.clipped && (only.fillOpacity ?? 1) === 1 && only.source !== 'document';
      if (old?.kind === 'raster' && plain) {
        const px = readRegion(only.surface, { x: -only.offset.x, y: -only.offset.y, width, height });
        next = rasterContents({ width, height, data: px }, old.name, old.id);
      } else {
        const doc = { layers: edited.layers, globalLight: edited.globalLight, patterns: edited.patterns };
        next = documentContents(doc, width, height, old?.kind === 'document' ? old.name : `${(old?.name ?? 'Contents').replace(/\.\w+$/, '')}.psb`, top.contentsId);
      }
    }
    const saved = top.saved;
    this.state = saved.state;
    this.undoStack = saved.undo;
    this.redoStack = saved.redo;
    this.initialSnapshot = saved.initial;
    this.imageElement = saved.element;
    this.samplePixels = saved.samplePixels;
    this.samplePixelsOverride = saved.samplePixelsOverride;
    this.psdResolution = saved.psdResolution;
    this.viewKey = [];
    if (this.contentsStack.length) this.state.editingContents = this.getEditingContents();
    else delete this.state.editingContents;
    if (!next) {
      this.notify();
      return { layerId: top.layerId, changed: false, layerIds: [] };
    }
    const res = replaceContentsOp(this.state.layers, top.contentsId, next, this.canvasSize);
    this.commitLayers(res.layers);
    return { layerId: top.layerId, changed: true, layerIds: res.ids };
  }

  /** The document's own layers (not the contents open for editing). */
  private rootLayers(): ImageLayer[] {
    return this.contentsStack[0]?.saved.state.layers ?? this.state.layers;
  }

  /** Drops every open contents edit (loading another document). */
  private abandonContents(): void {
    while (this.contentsStack.length) this.closeSmartObjectContents(false);
  }

  // --- Layer effects ---

  /** A layer's effects (an empty, enabled list when it has none). */
  public getLayerEffects(id: string): LayerEffects {
    return layerEffectsOf(requireLayer(this.state.layers, id).layer);
  }

  /**
   * Adds an effect of `kind` with Photoshop's defaults and `params` applied (one undo step), at
   * `index` in the layer's effect list (default the end). Returns the new effect and the effects.
   */
  public addLayerEffect(id: string, kind: LayerEffectKind, params: Record<string, unknown> = {}, index?: number): { effect: LayerEffect; effects: LayerEffects } {
    const res = addLayerEffectOp(this.state.layers, id, kind, params, index);
    this.commitLayers(res.layers);
    return { effect: res.effect, effects: this.getLayerEffects(id) };
  }

  /** Changes one effect (one undo step, or none with `commitToHistory = false` during a drag). Returns the effects. */
  public updateLayerEffect(id: string, effectId: string, changes: Record<string, unknown>, commitToHistory = true): LayerEffects {
    this.commitLayers(updateLayerEffectOp(this.state.layers, id, effectId, changes), undefined, commitToHistory);
    return this.getLayerEffects(id);
  }

  /** Removes one effect (one undo step). Returns the remaining effects. */
  public removeLayerEffect(id: string, effectId: string): LayerEffects {
    this.commitLayers(removeLayerEffectOp(this.state.layers, id, effectId));
    return this.getLayerEffects(id);
  }

  /** Turns a layer's effects on or off as a whole and, when given, sets Scale Effects (one undo step). */
  public setLayerEffectsEnabled(id: string, enabled: boolean, scale?: number, commitToHistory = true): LayerEffects {
    this.commitLayers(setLayerEffectsEnabledOp(this.state.layers, id, enabled, scale), undefined, commitToHistory);
    return this.getLayerEffects(id);
  }

  /** Replaces a layer's effects (one undo step; `null` removes them). Returns the effects. */
  public setLayerEffects(id: string, effects: LayerEffects | null, commitToHistory = true): LayerEffects {
    this.commitLayers(setLayerEffectsOp(this.state.layers, id, effects), undefined, commitToHistory);
    return this.getLayerEffects(id);
  }

  private patternIds = new WeakMap<object, number>();

  /** Changes whenever the document's pattern list is replaced (the compositor then drops its caches). */
  private patternsVersion(): number {
    const list = this.state.patterns;
    if (!list) return 0;
    let id = this.patternIds.get(list);
    if (id === undefined) {
      id = this.nextSourceId++;
      this.patternIds.set(list, id);
    }
    return id;
  }

  /** The document's patterns (from an opened PSD), besides the built-in ones. */
  public getDocumentPatterns(): EffectPattern[] {
    return this.state.patterns ?? [];
  }

  /** The light effects with "use global light" follow. */
  public getGlobalLight(): GlobalLight {
    return { ...(this.state.globalLight ?? DEFAULT_GLOBAL_LIGHT) };
  }

  /** Sets the global light (one undo step). `angle` -360..360°, `altitude` 0..90°. Returns it. */
  public setGlobalLight(light: Partial<GlobalLight>, commitToHistory = true): GlobalLight {
    const next = { ...this.getGlobalLight(), ...light };
    if (!(Number.isFinite(next.angle) && next.angle >= -360 && next.angle <= 360)) throw new LayerOperationError(`angle must be from -360 to 360 degrees, got ${next.angle}.`);
    if (!(Number.isFinite(next.altitude) && next.altitude >= 0 && next.altitude <= 90)) throw new LayerOperationError(`altitude must be from 0 to 90 degrees, got ${next.altitude}.`);
    if (commitToHistory) this.recordHistory();
    if (next.angle === DEFAULT_GLOBAL_LIGHT.angle && next.altitude === DEFAULT_GLOBAL_LIGHT.altitude) delete this.state.globalLight;
    else this.state.globalLight = next;
    this.notify();
    return this.getGlobalLight();
  }

  /** Composites `layers` (in isolation) over `rect` into a surface, loading depth maps first. */
  private async compositeToSurface(layers: ImageLayer[], rect: CropBox): Promise<PixelSurface> {
    const { width, height } = this.naturalSize;
    if (flattenLayers(layers).some((l) => l.type === 'annotation' && l.visible) && !this.renderer.canRasterize()) {
      throw new LayerOperationError('Merging annotation layers needs a canvas (a browser); hide or delete them first, or merge in the browser.');
    }
    await this.renderer.prepareLayerAssets(layers, width, height);
    const sources = this.renderer.compositorSources(width, height);
    const depth = this.bitDepth;
    if (depth !== 8) {
      // Merges keep the document's depth.
      const samples = workingToSamples(compositeDeep(layers, rect, sources, depth), depth);
      return surfaceFromDeepPixels({ width: rect.width, height: rect.height, data: samples }, 4, rect.x, rect.y);
    }
    const data = new LayerCompositor().composite(layers, rect, sources);
    return surfaceFromPixels({ width: rect.width, height: rect.height, data }, 4, rect.x, rect.y);
  }

  /**
   * The composite of the layer stack at the document's bit depth (as `compositePixels`, no
   * canvas): 16-bit sRGB samples, or 32-bit linear float, over `rect` (default the canvas). At 8
   * bits, the 8-bit composite widened to 16 bits.
   */
  public compositeDeepPixels(rect?: CropBox): { width: number; height: number; depth: 16 | 32; data: Uint16Array | Float32Array } {
    const { width, height } = this.naturalSize;
    const r = rect ?? { x: 0, y: 0, width, height };
    const depth = this.bitDepth;
    if (depth === 8) return { width: r.width, height: r.height, depth: 16, data: to16From8(this.compositePixels(r).data as Uint8ClampedArray) };
    const data = workingToSamples(compositeDeep(this.state.layers, r, this.compositorSources(), depth), depth);
    return { width: r.width, height: r.height, depth, data };
  }

  /** Document bounds a layer can paint into (pixel content, annotations, or the canvas for the rest). */
  private paintBounds(layer: ImageLayer): CropBox {
    const { width, height } = this.naturalSize;
    const canvas = { x: 0, y: 0, width, height };
    if (hasSurface(layer)) return this.getLayerBounds(layer.id) ?? { x: 0, y: 0, width: 0, height: 0 };
    if (layer.type === 'annotation') {
      const b = getAnnotationBounds(layer.annotation);
      const pad = 4 + ('strokeWidth' in layer.annotation ? (layer.annotation as { strokeWidth: number }).strokeWidth : 0);
      return coveringRect({ x: b.x - pad, y: b.y - pad, width: b.width + 2 * pad, height: b.height + 2 * pad });
    }
    if (layer.type === 'group') {
      let r: CropBox | null = null;
      for (const c of layer.children) r = unionRect(r, this.paintBounds(c));
      return r ?? canvas;
    }
    return canvas;
  }

  /**
   * Merge Down: composites a layer onto the pixel layer directly below it (which keeps its name,
   * opacity and blend; masks, fill, filters and both layers' effects are baked), as one undo step.
   * Returns the merged id.
   */
  public async mergeDown(id: string): Promise<string> {
    const loc = requireLayer(this.state.layers, id);
    const upper = loc.layer;
    const siblings = loc.parent ? loc.parent.children : this.state.layers;
    const lower = siblings[loc.index - 1];
    if (!lower) throw new LayerOperationError(`Layer "${upper.name || id}" is the bottom of its group; there is nothing below to merge into.`);
    if (lower.type !== 'pixel') throw new LayerOperationError(`Merge Down needs a pixel layer below; "${lower.name || lower.id}" is a ${lower.type} layer. Move the layer or merge into another one.`);
    if (!upper.visible) throw new LayerOperationError(`Layer "${upper.name || id}" is hidden; show it or delete it instead of merging.`);
    requireUnlocked(upper, 'all', 'merge it');
    requireUnlocked(lower, 'pixels', 'merge into it');
    let rect = unionRect(this.paintBounds(lower), upper.type === 'adjustment' ? null : this.paintBounds(upper)) ?? { x: 0, y: 0, width: 1, height: 1 };
    // Effects paint beyond the layers' pixels: merge as far as they reach.
    const reach = Math.max(effectsMargin(lower.effects), upper.type === 'adjustment' ? 0 : effectsMargin(upper.effects));
    if (reach) rect = { x: rect.x - reach, y: rect.y - reach, width: rect.width + 2 * reach, height: rect.height + 2 * reach };
    const base: PixelLayer = { ...lower, blend: 'normal', opacity: 1 };
    delete base.clipped;
    const surface = await this.compositeToSurface([base, upper], rect);
    const merged: PixelLayer = { ...lower, surface, offset: { x: 0, y: 0 } };
    delete merged.mask;
    delete merged.fillOpacity;
    delete merged.filters;
    delete merged.source;
    delete merged.effects;
    let next = mapLayer(this.state.layers, id, () => null);
    next = mapLayer(next, lower.id, () => merged);
    this.commitLayers(next, () => {
      this.state.activeLayerId = merged.id;
      this.state.activeTarget = 'pixels';
    });
    return merged.id;
  }

  /**
   * Merge Visible: the visible top-level layers become one normal pixel layer (at the position of
   * the lowest of them); hidden layers stay. One undo step. Returns the merged id.
   */
  public async mergeVisible(): Promise<string> {
    const visible = this.state.layers.filter((l) => l.visible);
    if (!visible.length) throw new LayerOperationError('No layer is visible.');
    const { width, height } = this.naturalSize;
    const surface = await this.compositeToSurface(visible, { x: 0, y: 0, width, height });
    const merged: PixelLayer = {
      type: 'pixel',
      id: newLayerId(),
      name: 'Merged',
      visible: true,
      opacity: 1,
      blend: 'normal',
      surface,
      offset: { x: 0, y: 0 },
    };
    const at = this.state.layers.indexOf(visible[0]);
    const next = this.state.layers.filter((l) => !l.visible);
    next.splice(this.state.layers.slice(0, at).filter((l) => !l.visible).length, 0, merged);
    this.commitLayers(next, () => {
      this.state.activeLayerId = merged.id;
      this.state.activeTarget = 'pixels';
      this.state.selectedAnnotationId = null;
    });
    return merged.id;
  }

  /** Flatten Image: every visible layer composited into one Background layer; hidden layers are discarded. One undo step. */
  public async flattenImage(): Promise<string> {
    const { width, height } = this.naturalSize;
    const surface = await this.compositeToSurface(this.state.layers, { x: 0, y: 0, width, height });
    const bg: PixelLayer = {
      type: 'pixel',
      id: BACKGROUND_LAYER_ID,
      name: BACKGROUND_LAYER_NAME,
      visible: true,
      opacity: 1,
      blend: 'normal',
      surface,
      offset: { x: 0, y: 0 },
    };
    this.commitLayers([bg], () => {
      this.state.activeLayerId = bg.id;
      this.state.activeTarget = 'pixels';
      this.state.selectedAnnotationId = null;
    });
    return bg.id;
  }

  private thumbCache = new WeakMap<object, Map<string, PixelBuffer>>();

  /**
   * A small RGBA preview of a pixel layer or smart object over the canvas (or of its mask with
   * `mask: true`, or a smart object's filter mask with `filterMask: true`),
   * longest side `maxSide` px, point-sampled; `null` for layers without pixels.
   * `fit: 'content'` frames a pixel layer's own pixels (its content bounds on the canvas, with a
   * small margin) instead of the whole canvas, so a small subject on a large layer stays visible;
   * masks, and layers that are empty or not pixel layers, are always shown over the canvas.
   */
  public getLayerThumbnail(
    id: string,
    options: { maxSide?: number; mask?: boolean; filterMask?: boolean; fit?: 'canvas' | 'content' } = {}
  ): PixelBuffer | null {
    const layer = this.getLayer(id);
    if (!layer) return null;
    const canvas = this.naturalSize;
    const region = options.fit === 'content' && !options.mask && !options.filterMask && layer.type === 'pixel'
      ? this.thumbnailContentRegion(id, canvas.width, canvas.height)
      : { x: 0, y: 0, width: canvas.width, height: canvas.height };
    const { width, height } = region;
    const side = Math.max(4, Math.min(256, Math.round(options.maxSide ?? 48)));
    const k = Math.min(1, side / Math.max(width, height));
    const tw = Math.max(1, Math.round(width * k));
    const th = Math.max(1, Math.round(height * k));
    const surface = options.filterMask
      ? layer.type === 'smart' && layer.smartFilters?.mask
        ? layer.smartFilters.mask.surface
        : null
      : options.mask
        ? layer.mask && !layer.mask.source
          ? layer.mask.surface
          : null
        : hasSurface(layer)
          ? this.surfaceOf(layer)
          : null;
    if (!surface) return null;
    const ox = layer.type === 'pixel' ? layer.offset.x : 0;
    const oy = layer.type === 'pixel' ? layer.offset.y : 0;
    const key = `${tw}x${th}:${ox},${oy}:${region.x},${region.y},${width}x${height}`;
    let byKey = this.thumbCache.get(surface);
    const hit = byKey?.get(key);
    if (hit) return hit;
    const out = new Uint8ClampedArray(tw * th * 4);
    for (let y = 0; y < th; y++) {
      const dy = region.y + Math.min(height - 1, Math.floor(((y + 0.5) * height) / th)) - oy;
      for (let x = 0; x < tw; x++) {
        const dx = region.x + Math.min(width - 1, Math.floor(((x + 0.5) * width) / tw)) - ox;
        const v = readPixel(surface, dx, dy);
        const i = (y * tw + x) * 4;
        if (surface.channels === 1) {
          out[i] = out[i + 1] = out[i + 2] = v[0];
          out[i + 3] = 255;
        } else out.set(v, i);
      }
    }
    const thumb = { width: tw, height: th, data: out };
    if (!byKey) {
      byKey = new Map();
      this.thumbCache.set(surface, byKey);
    }
    byKey.set(key, thumb);
    return thumb;
  }

  /**
   * The part of the canvas a `fit: 'content'` thumbnail shows: the layer's content bounds with a
   * margin of 6% of their longer side, within the canvas; the whole canvas when the layer is empty.
   */
  private thumbnailContentRegion(id: string, canvasWidth: number, canvasHeight: number): CropBox {
    const whole = { x: 0, y: 0, width: canvasWidth, height: canvasHeight };
    const b = this.getLayerBounds(id);
    if (!b) return whole;
    const pad = Math.ceil(Math.max(b.width, b.height) * 0.06);
    const x0 = Math.max(0, b.x - pad);
    const y0 = Math.max(0, b.y - pad);
    const x1 = Math.min(canvasWidth, b.x + b.width + pad);
    const y1 = Math.min(canvasHeight, b.y + b.height + pad);
    return x1 > x0 && y1 > y0 ? { x: x0, y: y0, width: x1 - x0, height: y1 - y0 } : whole;
  }

  /**
   * A small PNG data URL preview of a pixel or smart layer over the canvas (or of its mask with `mask: true`),
   * longest side `maxSide` px; `null` for layers without pixels. `fit` as for `getLayerThumbnail`.
   */
  public getLayerThumbnailDataURL(
    id: string,
    options: { maxSide?: number; mask?: boolean; fit?: 'canvas' | 'content' } = {}
  ): string | null {
    const thumb = this.getLayerThumbnail(id, options);
    if (!thumb) return null;
    return pngDataUrl(thumb.width, thumb.height, thumb.data, 4);
  }

  // --- Painting ---

  /** The brush library the brush presets come from (shared with other editors when the host passes one). */
  public readonly brushLibrary: BrushLibrary;
  /** The `brushPreview` option: draws the brush editor's preview stroke, or `null`. */
  public readonly brushPreview: BrushPreviewRenderer | null;

  /** The brushes this editor can paint with (`IMAGE_PROFILE`): built-in presets, then saved brushes. */
  public async listBrushPresets(): Promise<BrushLibraryEntry[]> {
    return this.brushLibrary.list({ profile: IMAGE_PROFILE });
  }

  /**
   * Paints with a brush from the brush library: sets the paint tool it needs (brush, Mixer Brush
   * or eraser), its brush and mixer settings and, for a brush with its own gradient, the paint. A
   * solid or light / dark default colour (resolved for `colorScheme`, default light) becomes the
   * foreground unless `keepColour`. View state, no undo. Throws for an unknown id (with the
   * closest ones) or a brush the image editor can't paint (wet, thick, particles, stickers,
   * light), saying why.
   */
  public async setBrushPreset(id: string, options: { keepColour?: boolean; colorScheme?: 'light' | 'dark' } = {}): Promise<ImageBrushPreset> {
    const entry = await this.brushLibrary.get(id);
    const ids = (await this.listBrushPresets()).map((e) => e.brush.id);
    if (!entry) throw new LayerOperationError(`Unknown brush "${id}". ${closest(id, ids)}list_brush_presets lists the brushes the image editor can paint with.`);
    let preset: ImageBrushPreset;
    try {
      preset = imageBrushPreset(entry.brush, ids, options.colorScheme ?? 'light');
    } catch (e) {
      throw new LayerOperationError((e as Error).message);
    }
    this.setPaintOptions({ brush: preset.brush, ...(preset.mixer ? { mixer: preset.mixer } : {}), ...(preset.color && !options.keepColour && !preset.paint ? { foreground: preset.color } : {}), ...(preset.paint ? { paint: preset.paint } : {}) });
    this.state.paint = { ...this.state.paint, brushPreset: preset.id };
    if (this.state.activeTool !== preset.tool) this.setTool(preset.tool);
    else this.notify();
    return preset;
  }

  /** Brush settings, colours and tool options of the paint tools (view state, no undo). */
  public setPaintOptions(
    options: Partial<Omit<PaintOptions, 'brush' | 'mixer' | 'mixerLoad' | 'retouch' | 'cloneSource' | 'cloneTransform'>> & {
      brush?: Partial<BrushSettings>;
      mixer?: Partial<MixerSettings>;
      retouch?: Partial<RetouchSettings>;
    }
  ): PaintOptions {
    const cur = this.state.paint;
    const retouch = options.retouch ? normalizeRetouch(options.retouch, cur.retouch) : cur.retouch;
    // Turning Aligned off (or on) starts the offset afresh at the next stroke.
    const cloneSource = cur.cloneSource && retouch.aligned !== cur.retouch.aligned ? { ...cur.cloneSource, offset: null } : cur.cloneSource;
    let source = cur.paint;
    let foreground = options.foreground !== undefined ? toHex(parseColor(options.foreground)) : cur.foreground;
    if (options.paint !== undefined) {
      const p = readImagePaint(options.paint);
      if (p.type === 'color') foreground = p.color;
      source = p;
    }
    if (source.type === 'color' || options.foreground !== undefined) source = { type: 'color', color: foreground };
    const next: PaintOptions = {
      // Brush settings changed by hand are no longer the preset's.
      brushPreset: options.brush || options.mixer ? null : (cur.brushPreset ?? null),
      brush: options.brush ? normalizeBrush({ ...cur.brush, ...options.brush }) : cur.brush,
      foreground,
      background: options.background !== undefined ? toHex(parseColor(options.background)) : cur.background,
      paint: source,
      mixer: options.mixer ? normalizeMixer({ ...cur.mixer, ...options.mixer }) : cur.mixer,
      mixerLoad: cur.mixerLoad,
      retouch,
      cloneSource,
      cloneTransform: cur.cloneTransform,
    };
    this.state.paint = next;
    this.notify();
    return next;
  }

  /**
   * Loads the Mixer Brush's reservoir full with `color` (default the foreground); the picked-up
   * colour is kept. View state, no undo. Returns the brush load.
   */
  public loadMixerBrush(color?: string | number[]): MixerLoad {
    const c = parseColor(color ?? this.state.paint.foreground);
    const load = loadMixer(this.state.paint.mixerLoad, [c[0] / 255, c[1] / 255, c[2] / 255]);
    this.state.paint = { ...this.state.paint, mixerLoad: load };
    this.notify();
    return load;
  }

  /** Cleans the Mixer Brush: empties the pickup well (the reservoir is kept). Returns the brush load. */
  public cleanMixerBrush(): MixerLoad {
    const load = cleanMixer(this.state.paint.mixerLoad);
    this.state.paint = { ...this.state.paint, mixerLoad: load };
    this.notify();
    return load;
  }

  /** Empties the Mixer Brush entirely (no reservoir, nothing picked up). Returns the brush load. */
  public emptyMixerBrush(): MixerLoad {
    this.state.paint = { ...this.state.paint, mixerLoad: EMPTY_MIXER_LOAD };
    this.notify();
    return EMPTY_MIXER_LOAD;
  }

  /**
   * Sets (Alt-click) or clears the Clone Stamp and Healing Brush source point, in document
   * pixels. The next stroke fixes the offset from its first point. View state, no undo.
   */
  public setCloneSource(point: { x: number; y: number } | null): CloneSource | null {
    if (point && (!Number.isFinite(point.x) || !Number.isFinite(point.y))) throw new LayerOperationError('The clone source needs finite x and y (document pixels).');
    const source = point ? { x: Math.round(point.x), y: Math.round(point.y), offset: null } : null;
    this.state.paint = { ...this.state.paint, cloneSource: source };
    this.notify();
    return source;
  }

  /**
   * The Clone Source panel's transform for the Clone Stamp and Healing Brush: `scaleX` / `scaleY`
   * (factors, 0.01..10 in size; negative flips) and `rotate` (degrees, clockwise), merged into the
   * current one; `null` resets it. View state, no undo. Returns the transform.
   */
  public setCloneTransform(t: Partial<CloneTransform> | null): CloneTransform {
    const cur = this.state.paint.cloneTransform;
    const next: CloneTransform = t ? { ...cur, ...t } : { ...IDENTITY_CLONE_TRANSFORM };
    for (const k of ['scaleX', 'scaleY'] as const) {
      const v = next[k];
      if (!Number.isFinite(v) || Math.abs(v) < 0.01 || Math.abs(v) > 10) throw new LayerOperationError(`${k} must be a scale factor between 0.01 and 10 in size (negative flips), not ${String(v)}.`);
    }
    if (!Number.isFinite(next.rotate)) throw new LayerOperationError('rotate must be a number of degrees.');
    next.rotate = ((((next.rotate + 180) % 360) + 360) % 360) - 180;
    this.state.paint = { ...this.state.paint, cloneTransform: next };
    this.notify();
    return next;
  }

  /** D: black foreground, white background. */
  public resetPaintColors(): void {
    this.setPaintOptions({ foreground: '#000000', background: '#ffffff' });
  }

  /** X: swaps the foreground and background colours. */
  public swapPaintColors(): void {
    const { foreground, background } = this.state.paint;
    this.setPaintOptions({ foreground: background, background: foreground });
  }

  /** Resolves and validates what a stroke, fill or clear paints into. */
  private paintTarget(layerId: string | undefined, channel: LayerTarget | undefined, action: string) {
    if (channel === 'quick-mask' || (channel === undefined && layerId === undefined && this.state.quickMaskEditing)) {
      if (!this.state.quickMaskEditing) {
        throw new LayerOperationError(`Quick Mask is off; turn it on (set_quick_mask) to ${action} on the selection, or target a layer.`, `Turn on Quick Mask (Q) to ${action} on the selection.`);
      }
      return { id: QUICK_MASK_TARGET, layer: null as unknown as ImageLayer, channel: 'quick-mask' as LayerTarget, offset: { x: 0, y: 0 }, surface: this.quickMaskSurface(), lockTransparency: false };
    }
    const id = layerId ?? this.state.activeLayerId;
    if (!id) throw new LayerOperationError(`No layer given and none is active; pass layerId (see list_layers) to ${action}.`, `Pick a layer to ${action} on in the Layers panel.`);
    const layer = requireLayer(this.state.layers, id).layer;
    const name = layer.name || id;
    const ch: LayerTarget = channel ?? (id === this.state.activeLayerId ? this.state.activeTarget : 'pixels');
    if (ch === 'mask') {
      if (!layer.mask) throw new LayerOperationError(`Layer "${name}" has no mask to ${action}; add one with add_layer_mask, or target pixels.`, `Layer "${name}" has no mask; add a mask or ${action} on its pixels.`);
      if (layer.mask.source) throw new LayerOperationError(`Layer "${name}" has a depth mask, which is generated, not painted.`);
      requireUnlocked(layer, 'all', action);
    } else if (ch === 'filter-mask') {
      if (layer.type !== 'smart' || !layer.smartFilters?.mask) {
        throw new LayerOperationError(`Layer "${name}" has no smart filter mask to ${action}; add one with set_smart_filter_mask, or target pixels or mask.`, `Layer "${name}" has no smart filter mask to ${action}.`);
      }
      if (!isContentsDecoded(layer.contents)) throw new LayerOperationError(`The contents of "${name}" are not decoded here, so its filter mask cannot be painted; run prepareSmartObjects() first.`, `The smart object "${name}" is still loading; try again in a moment.`);
      requireUnlocked(layer, 'all', action);
    } else {
      if (layer.type === 'smart') throw new LayerOperationError(`Layer "${name}" is a smart object; its pixels come from its contents. Rasterize it (rasterize_smart_object), edit its contents (edit_smart_object_contents), or ${action} on its mask or filter mask.`, `"${name}" is a smart object; rasterize it or edit its contents to ${action} on it.`);
      if (layer.type === 'shape') throw new LayerOperationError(`Layer "${name}" is a shape layer; its pixels are drawn from its paths. Rasterize it first (rasterize_layer), or ${action} on its mask (channel mask).`, `"${name}" is a shape layer; rasterize it to ${action} on it.`);
      if (layer.type === 'type') throw new LayerOperationError(`Layer "${name}" is a type layer; its pixels are drawn from its text. Rasterize it first (rasterize_layer), or ${action} on its mask (channel mask).`, `"${name}" is a type layer; rasterize it to ${action} on it.`);
      if (layer.type !== 'pixel') throw new LayerOperationError(`Layer "${name}" is a ${layer.type} layer; ${action} on a pixel layer, or on this layer's mask (channel mask).`, `"${name}" is not a pixel layer; pick a pixel layer to ${action} on.`);
      requireUnlocked(layer, 'pixels', action);
    }
    if (!layer.visible) throw new LayerOperationError(`Layer "${name}" is hidden; show it before you ${action}.`);
    const offset = layer.type === 'pixel' ? layer.offset : { x: 0, y: 0 };
    const surface = ch === 'mask' ? layer.mask!.surface : ch === 'filter-mask' ? (layer as SmartObjectLayer).smartFilters!.mask!.surface : this.surfaceOf(layer as PixelLayer);
    const lockTransparency = ch === 'pixels' && Boolean(layer.locks?.transparency);
    return { id, layer, channel: ch, offset, surface, lockTransparency };
  }

  /** The layer with its pixels (or mask) replaced by `surface`. */
  private withSurface(layer: ImageLayer, channel: LayerTarget, surface: TiledSurface): ImageLayer {
    if (channel === 'mask') return { ...layer, mask: { ...layer.mask!, surface } } as ImageLayer;
    if (channel === 'filter-mask') return withFilterMaskSurface(layer as SmartObjectLayer, surface, this.canvasSize);
    const next = { ...(layer as PixelLayer), surface };
    delete next.source;
    return next;
  }

  /**
   * Starts a brush or eraser stroke on a layer's pixels or mask (default: the active layer and
   * target, the paint options' brush and colours). Feed points with `push`, finish with `end()`
   * (one undo step for the whole stroke) or `cancel()`. While it runs, the stack shows the stroke
   * without recording history.
   */
  public beginStroke(init: StrokeInit = {}): PaintStrokeSession {
    const tool = init.tool ?? 'brush';
    if (!STROKE_TOOLS.includes(tool)) throw new LayerOperationError(`Unknown paint tool "${String(tool)}"; use one of ${STROKE_TOOLS.join(', ')}.`);
    const target = this.paintTarget(init.layerId, init.channel, tool === 'eraser' ? 'erase' : isRetouchTool(tool) ? 'retouch' : 'paint');
    if (tool === 'mixer' && target.channel !== 'pixels') {
      throw new LayerOperationError('The Mixer Brush paints colour on pixels, not on masks; target pixels (channel pixels), or paint the mask with the brush.', 'The Mixer Brush paints on pixels, not masks; target the layer\'s pixels, or paint the mask with the Brush.');
    }
    const brush = normalizeBrush({ ...this.state.paint.brush, ...(init.brush ?? {}) });
    // Gradient paint (the brush only): the stroke's own paint, else the paint options' unless a colour is given.
    let strokePaint: PaintSource | null = null;
    if (init.paint !== undefined) {
      strokePaint = readImagePaint(init.paint);
      if (strokePaint.type === 'color') init = { ...init, color: strokePaint.color };
    } else if (init.color === undefined) strokePaint = this.state.paint.paint;
    const color = parseColor(init.color ?? this.state.paint.foreground);
    const background = parseColor(init.background ?? this.state.paint.background);
    const toMaskGrey = (c: [number, number, number, number]) => {
      const g = Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
      return [g, g, g, 255] as [number, number, number, number];
    };
    const apply: StrokeApply = {
      mode: tool === 'eraser' ? 'erase' : 'paint',
      color: target.channel !== 'pixels' ? toMaskGrey(color) : color,
      background: target.channel !== 'pixels' ? toMaskGrey(background) : background,
      opacity: brush.opacity,
      blend: target.channel !== 'pixels' ? 'normal' : brush.blend,
      lockTransparency: target.lockTransparency,
      // In Quick Mask mode the selection is what is painted, so it does not limit the stroke.
      selection: target.channel !== 'quick-mask' && this.state.selection?.bounds ? this.state.selection : null,
      offset: target.offset,
    };
    const depth = target.channel !== 'filter-mask' && target.channel !== 'quick-mask' && this.bitDepth !== 8 ? this.bitDepth : null;
    if (tool === 'mixer') return new PaintStrokeSession(this, target, this.mixerStroke(init, brush), apply, depth);
    // The retouching tools work on the deep samples too (sources read at depth).
    if (isRetouchTool(tool)) return new PaintStrokeSession(this, target, this.retouchStroke(tool, init, brush, target, apply), apply, depth);
    const gradient = tool === 'brush' && strokePaint?.type === 'gradient' ? resolvePaintGradient(strokePaint, { paint: toHex(color), secondary: toHex(background) }) : null;
    return new PaintStrokeSession(this, target, new StrokeCoverage(brush, gradient, init.seed ?? 0), apply, depth);
  }

  /** A retouching stroke's start: its settings, what it samples and how it composites. */
  private retouchStroke(tool: RetouchTool, init: StrokeInit, brush: BrushSettings, target: ReturnType<ImageEditorController['paintTarget']>, apply: StrokeApply): RetouchStrokeInit {
    const settings = normalizeRetouch(init.retouch ?? {}, this.state.paint.retouch);
    const mask = target.channel !== 'pixels';
    if (tool === 'sponge' && mask) throw new LayerOperationError('The Sponge changes saturation, and a mask has none; target pixels (channel pixels), or use dodge or burn on the mask.');
    if (tool === 'smudge') return { kind: 'dabs', create: (pixels) => new RetouchDabStroke(brush, pixels, smudgeEffect(brush, settings.strength)) };
    if (tool === 'sponge') return { kind: 'dabs', create: (pixels) => new RetouchDabStroke(brush, pixels, spongeEffect(brush, settings.spongeMode === 'saturate', settings.vibrance)) };
    const retouchApply: RetouchApply = {
      opacity: tool === 'clone' || tool === 'heal' || tool === 'history' ? brush.opacity : tool === 'blur' || tool === 'sharpen' ? brush.opacity * settings.strength : 1,
      blend: tool === 'clone' && !mask ? brush.blend : 'normal',
      lockTransparency: target.lockTransparency,
      selection: apply.selection,
      offset: target.offset,
    };
    const coverage = new StrokeCoverage(brush);
    if (tool === 'dodge' || tool === 'burn') {
      const paint: RetouchPaint = { kind: 'tone', tone: toneOf(tool, settings) };
      return { kind: 'coverage', coverage, apply: retouchApply, start: () => {}, paint: () => paint };
    }
    if (tool === 'blur' || tool === 'sharpen') {
      // The layer filtered tile by tile (read with a margin), laid through the coverage at `strength`.
      const n = target.surface.channels;
      const depth = !mask && this.bitDepth !== 8 ? this.bitDepth : null;
      const m = 6;
      const filtered = new TilePixelSource(
        (tx, ty) => {
          const r = { x: tx * TILE - m, y: ty * TILE - m, width: TILE + 2 * m, height: TILE + 2 * m };
          const d = workRegionOf(target.surface, r, depth);
          retouchFilter(d, r.width, r.height, n, tool, 2, 1.2);
          const out = new Float32Array(TILE * TILE * n);
          for (let y = 0; y < TILE; y++) out.set(d.subarray(((y + m) * r.width + m) * n, ((y + m) * r.width + m + TILE) * n), y * TILE * n);
          return out;
        },
        n,
        target.offset
      );
      const paint: RetouchPaint = { kind: 'source', source: filtered, dx: 0, dy: 0 };
      return { kind: 'coverage', coverage, apply: retouchApply, start: () => {}, paint: () => paint };
    }
    if (tool === 'history') {
      const steps = settings.historySteps;
      const entry = steps > 0 ? this.undoStack[this.undoStack.length - steps] ?? this.undoStack[0] : this.undoStack[0];
      if (!entry) throw new LayerOperationError('There is no earlier state to paint from yet: the History Brush paints a layer as it was some undo steps back. Make a change first.');
      const then = findLayer(entry.layers, target.id)?.layer;
      if (!then) throw new LayerOperationError(`Layer "${target.id}" did not exist ${steps > 0 ? `${steps} steps back` : 'in the oldest state'}; choose fewer history steps (historySteps).`);
      const surface = target.channel === 'mask' ? then.mask?.surface : then.type === 'pixel' ? then.surface : undefined;
      if (!surface) throw new LayerOperationError(`Layer "${target.id}" had no ${target.channel === 'mask' ? 'mask' : 'pixels'} in that state.`);
      const offset = then.type === 'pixel' ? then.offset : { x: 0, y: 0 };
      const depth = !mask && this.bitDepth !== 8 ? this.bitDepth : null;
      const source = depth ? new TilePixelSource((tx, ty) => workTileOf(surface.tiles.get(tileKey(tx, ty))), 4, offset) : this.surfaceSource(surface, offset);
      const paint: RetouchPaint = { kind: 'source', source, dx: 0, dy: 0 };
      return { kind: 'coverage', coverage, apply: retouchApply, start: () => {}, paint: () => paint };
    }
    // Masks sample only themselves; pixels sample the layer or the composite.
    const sample = mask ? 'current' : settings.sample;
    // At 16 or 32 bits the source reads deep samples, on the working tiles' 0..255 encoded scale.
    const deep = !mask && this.bitDepth !== 8 ? this.bitDepth : null;
    const own = deep ? new TilePixelSource((tx, ty) => workTileOf(target.surface.tiles.get(tileKey(tx, ty))), 4, target.offset) : this.surfaceSource(target.surface, target.offset);
    const source = sample === 'current' ? own : this.compositeSource(sample === 'all' ? null : target.id, deep);
    const pad = (r: CropBox, m: number): CropBox => ({ x: r.x - m, y: r.y - m, width: r.width + 2 * m, height: r.height + 2 * m });
    const covered = (cov: CoverageMap, r: CropBox) => {
      const m = new Uint8Array(r.width * r.height);
      for (let y = 0; y < r.height; y++) for (let x = 0; x < r.width; x++) m[y * r.width + x] = cov.get(r.x + x, r.y + y) > 0 ? 1 : 0;
      return m;
    };
    if (tool === 'spot-heal') {
      const { width, height } = this.naturalSize;
      let patch: { x: number; y: number } | null = null;
      const trail: RetouchPaint = { kind: 'color', color: [0, 0, 0, 96] };
      return {
        kind: 'coverage',
        coverage,
        apply: retouchApply,
        start: () => {},
        paint: () => trail,
        finalPaint: (cov) => {
          if (!cov.bounds) return null;
          const win = spotHealWindow(cov.bounds, { width, height });
          if (win.width <= 0 || win.height <= 0) return null;
          const img = readSourceRegion(source, win);
          const hole = covered(cov, win);
          const healed = spotHealPixels(win.width, win.height, img, hole, brush.size, settings.spotType, (off) => {
            patch = off ? { x: off[0], y: off[1] } : null;
          });
          return { kind: 'source', source: new RegionPixelSource(win, healed), dx: 0, dy: 0 };
        },
        result: () => ({ spotHeal: { offset: patch } }),
      };
    }
    // Clone Stamp and Healing Brush: the offset from the source point.
    if (init.source) this.setCloneSource(init.source);
    const cs = this.state.paint.cloneSource;
    if (!cs) throw new LayerOperationError(`The ${tool === 'clone' ? 'Clone Stamp' : 'Healing Brush'} needs a source point; Alt-click the canvas, call set_clone_source, or pass source { x, y }.`);
    let offset = { x: 0, y: 0 };
    let first = { x: 0, y: 0 };
    // A Clone Source transform samples around the source point through its inverse (bilinear).
    const xf = this.state.paint.cloneTransform;
    // The target point that maps onto the source point is the source minus the offset.
    const transformed = isIdentityCloneTransform(xf)
      ? null
      : new TransformedPixelSource(source, (x, y) => cloneSamplePoint(xf, cs, { x: cs.x - offset.x, y: cs.y - offset.y }, x, y));
    const paint = (): RetouchPaint => (transformed ? { kind: 'source', source: transformed, dx: 0, dy: 0 } : { kind: 'source', source, dx: offset.x, dy: offset.y });
    return {
      kind: 'coverage',
      coverage,
      apply: retouchApply,
      start: (p) => {
        first = { x: Math.round(p.x), y: Math.round(p.y) };
        offset = settings.aligned && cs.offset ? { ...cs.offset } : { x: cs.x - first.x, y: cs.y - first.y };
        if (settings.aligned) this.state.paint = { ...this.state.paint, cloneSource: { x: cs.x, y: cs.y, offset: { ...offset } } };
      },
      paint,
      finalPaint:
        tool === 'heal'
          ? (cov) => {
              if (!cov.bounds) return null;
              const g = pad(cov.bounds, 2);
              const src = transformed ? readSourceRegion(transformed, g) : readSourceRegion(source, g, offset.x, offset.y);
              // The texture is fitted to what is seen: the layer, or the composite when sampling several layers.
              const dst = readSourceRegion(source, g);
              return { kind: 'source', source: new RegionPixelSource(g, healPixels(g.width, g.height, src, dst, covered(cov, g))), dx: 0, dy: 0 };
            }
          : undefined,
      result: () => ({ clone: { offset: { ...offset }, source: { x: first.x + offset.x, y: first.y + offset.y }, aligned: settings.aligned } }),
    };
  }

  /** A pixel source over a surface (layer pixels or a mask) in layer space at `offset`. */
  private surfaceSource(surface: TiledSurface, offset: { x: number; y: number }): PixelSource {
    return new TilePixelSource((tx, ty) => surface.tiles.get(tileKey(tx, ty))?.data ?? (surface.defaultValue ? defaultTile(surface) : null), surface.channels, offset);
  }

  /** A pixel source over the composite of the current layers (through `throughId` and below, or all of them), as it is now. */
  private compositeSource(throughId: string | null, depth: 16 | 32 | null = null): PixelSource {
    const stack = withoutAnnotations(this.state.layers);
    const layers = throughId ? layersThrough(stack, throughId) : stack;
    const sources = this.compositorSources();
    if (depth) {
      // The float composite, as a working tile (sRGB-encoded 0..255, straight alpha).
      return new TilePixelSource((tx, ty) => {
        const w = compositeDeep(layers, { x: tx * TILE, y: ty * TILE, width: TILE, height: TILE }, sources, depth);
        for (let i = 0; i < w.length; i += 4) {
          if (depth === 32) for (let c = 0; c < 3; c++) w[i + c] = srgbEncode(w[i + c]);
          for (let c = 0; c < 4; c++) w[i + c] *= 255;
        }
        return w;
      }, 4);
    }
    const compositor = new LayerCompositor();
    return new TilePixelSource((tx, ty) => compositor.tile(layers, tx, ty, sources), 4);
  }

  /** A Mixer Brush stroke's start: the settings, and the load (refilled when asked or set to). */
  private mixerStroke(init: StrokeInit, brush: BrushSettings): MixerStrokeInit {
    const settings = normalizeMixer({ ...this.state.paint.mixer, ...(init.mixer ?? {}) });
    let load = this.state.paint.mixerLoad;
    if (init.color !== undefined || settings.loadEachStroke) {
      const c = parseColor(init.color ?? this.state.paint.foreground);
      load = loadMixer(load, [c[0] / 255, c[1] / 255, c[2] / 255]);
    }
    return {
      create: (pixels) => new MixerStroke(brush, settings, load, pixels),
      end: (after) => {
        const next = settings.cleanEachStroke ? cleanMixer(after) : after;
        this.state.paint = { ...this.state.paint, mixerLoad: next };
        return next;
      },
    };
  }

  /** @internal Shows a stroke's live surface (no history). */
  public _strokeUpdate(layerId: string, channel: LayerTarget, surface: TiledSurface, rects: CropBox[]): void {
    if (channel === 'quick-mask') {
      this.state.selection = this.selectionFromSurface(surface);
      this.notify();
      return;
    }
    this.state.layers = mapLayer(this.state.layers, layerId, (l) => this.withSurface(l, channel, surface));
    // A filter mask re-renders the smart object (and feathering spreads the change): redraw it all.
    this.notify(channel === 'filter-mask' ? undefined : rects);
  }

  /** @internal Commits a finished stroke as one undo step (`before` is the pre-stroke state). */
  public _strokeCommit(before: HistoryEntryHandle, layerId: string, channel: LayerTarget, surface: TiledSurface | null): void {
    if (channel === 'quick-mask') {
      this.state.selection = surface ? this.selectionFromSurface(surface) : (before as unknown as HistoryEntry).selection;
    } else if (surface) {
      const prev = (before as unknown as HistoryEntry).layers;
      this.state.layers = mapLayer(this.state.layers, layerId, (l) => this.withSurface(l, channel, surface));
      if (this.bitDepth !== 8) this.state.layers = keepDeepLayers(prev, this.state.layers);
    }
    else this.state.layers = (before as unknown as HistoryEntry).layers;
    if (surface && !this.isApplyingHistory) {
      this.undoStack.push(before as unknown as HistoryEntry);
      if (this.undoStack.length > this.maxHistoryDepth) this.undoStack.shift();
      this.redoStack = [];
      this.trimHistoryBytes();
    }
    this.notify();
  }

  /** @internal The pre-stroke snapshot. */
  public _captureForStroke(): HistoryEntryHandle {
    return this.captureHistoryEntry() as unknown as HistoryEntryHandle;
  }

  /**
   * Paints a whole stroke in one call (agents, replays): `points` in document pixels with optional
   * pressure, through the brush, eraser or Mixer Brush. One undo step. Returns the layer, channel, the changed
   * document bounds and the number of dabs.
   */
  public paintStroke(init: StrokeInit & { points: StrokePoint[] }): PaintStrokeResult {
    if (!Array.isArray(init.points) || !init.points.length) throw new LayerOperationError('points must hold at least one { x, y } point.');
    for (const p of init.points) {
      if (!Number.isFinite(p?.x) || !Number.isFinite(p?.y)) throw new LayerOperationError('Every point needs finite x and y (document pixels).');
    }
    const session = this.beginStroke(init);
    session.push(init.points);
    return session.end();
  }

  /**
   * Edit › Fill: fills the selection (or, without one or with `useSelection: false`, the whole
   * canvas) on a layer's pixels or mask with a colour (default the foreground), at `opacity` with
   * `blend`. One undo step. Returns the changed bounds.
   */
  public fillPixels(options: FillOptions = {}): PaintStrokeResult {
    return this.fillOrClear(options, 'paint');
  }

  /**
   * Edit › Clear: removes the selected pixels (alpha to 0; on a transparency-locked layer or a mask
   * it fills with the background colour). Without a selection (or with `useSelection: false`) the
   * whole canvas. One undo step. Returns the changed bounds.
   */
  public clearPixels(options: Omit<FillOptions, 'color' | 'blend'> = {}): PaintStrokeResult {
    return this.fillOrClear(options, 'erase');
  }

  /**
   * Edit › Stroke: paints a band `width` px wide along the selection's edge, `inside` it, on the
   * `center` of the edge or `outside` it (default), with `color` (default the foreground),
   * `opacity` and `blend`, on a layer's pixels or mask. One undo step. Returns the changed bounds.
   */
  public strokeSelection(options: StrokeSelectionOptions): PaintStrokeResult {
    const sel = this.state.selection;
    if (!sel?.bounds) throw new LayerOperationError('Nothing is selected; select first, then stroke the selection.');
    const width = options.width;
    if (!(width > 0 && width <= 250)) throw new LayerOperationError('width must be greater than 0 and at most 250 px.');
    const location = options.location ?? 'outside';
    if (location !== 'inside' && location !== 'center' && location !== 'outside') {
      throw new LayerOperationError(`Unknown location "${String(location)}"; use inside, center or outside.`);
    }
    const ring = selectionRing(sel, width, location);
    if (!ring.bounds) return { layerId: options.layerId ?? this.state.activeLayerId ?? '', channel: 'pixels', bounds: null, dabs: 0 };
    return this.fillOrClear(options, 'paint', ring);
  }

  /**
   * Image › Crop to the selection's bounds (one undo step). Returns the crop box (natural
   * pixels). Throws without a selection.
   */
  public cropToSelection(): CropBox {
    const sel = this.state.selection;
    if (!sel?.bounds) throw new LayerOperationError('Nothing is selected; select the area to keep, then crop to it.');
    const crop = { ...sel.bounds };
    this.setCrop(crop);
    return crop;
  }

  /**
   * Edit › Content-Aware Fill: fills the selection with texture synthesised from around it
   * (PatchMatch, as the Spot Healing Brush's content-aware mode), blended by the selection's
   * coverage. `output` `current` paints into the layer; `new-layer` puts the fill on a new layer
   * above it. Samples within `sampleRadius` px of the selection (default its larger side, at
   * least 32), or from the given sampling area. Deterministic for a `seed`. One undo step.
   * 8-bit documents only for now. Runs here; see `contentAwareFillAsync` for the worker.
   */
  public contentAwareFill(options: ContentAwareFillOptions = {}): { layerId: string; bounds: CropBox; output: ContentAwareFillOutput } {
    const plan = this.prepareContentAwareFill(options);
    const filled = contentAwareFillPixels(plan.window.width, plan.window.height, 4, plan.before, plan.hole, { seed: options.seed ?? 0, exclude: plan.exclude });
    return this.applyContentAwareFill(plan, Uint8ClampedArray.from(filled), options.output ?? 'current');
  }

  /**
   * `contentAwareFill` with the synthesis in the selection worker when there is one, with
   * `signal` and `onProgress`. The layer is checked again before the result lands.
   */
  public async contentAwareFillAsync(
    options: ContentAwareFillOptions & { signal?: AbortSignal; onProgress?: SelectionProgress } = {}
  ): Promise<{ layerId: string; bounds: CropBox; output: ContentAwareFillOutput }> {
    const plan = this.prepareContentAwareFill(options);
    const filled = await this.synthesiseFill(plan, options.seed ?? 0, options);
    return this.applyContentAwareFill(plan, filled, options.output ?? 'current');
  }

  /**
   * Separate Subject: splits the selected subject from its background in one undo step. The
   * subject goes to a copy of the layer masked by the selection (on top, made active); a second
   * copy becomes the background plate with the subject's area, grown by `dilate` px (default 8),
   * Content-Aware Filled (`fill: 'none'` leaves it transparent); an alpha channel marks the filled
   * area so a bad patch can be selected and filled again; the source layer is hidden. The fill is
   * computed first, so `signal` cancels it with nothing changed. 8-bit pixel layers only. Returns
   * the new layers, the channel and the filled bounds.
   */
  public async separateSubject(
    options: { layerId?: string; dilate?: number; fill?: 'content-aware' | 'none'; seed?: number; signal?: AbortSignal; onProgress?: SelectionProgress } = {}
  ): Promise<SeparateSubjectResult> {
    const subject = this.state.selection;
    if (!subject?.bounds) throw new LayerOperationError('Nothing is selected: select the subject first (select_subject, select_object or quick_select), then separate it.');
    const fill = options.fill ?? 'content-aware';
    if (fill !== 'content-aware' && fill !== 'none') throw new LayerOperationError(`fill must be content-aware or none, got "${String(fill)}".`);
    const dilate = options.dilate ?? 8;
    if (!(typeof dilate === 'number' && Number.isFinite(dilate) && dilate >= 0 && dilate <= 200)) throw new LayerOperationError(`dilate must be 0 to 200 px, got ${String(options.dilate)}.`);
    const source = this.paintTarget(options.layerId, 'pixels', 'separate the subject from');
    const name = source.layer.name || 'Layer';
    // The hole: the subject grown by `dilate`, so no fringe of it is left in the plate.
    const hole = dilate > 0 ? modifySelectionMask(subject, 'expand', dilate) : subject;
    let plan: ContentAwareFillPlan;
    this.state.selection = hole;
    try {
      plan = this.prepareContentAwareFill({ layerId: source.id, seed: options.seed });
    } finally {
      this.state.selection = subject;
    }
    const filled = fill === 'content-aware' ? await this.synthesiseFill(plan, options.seed ?? 0, options) : new Uint8ClampedArray(plan.before.length);
    options.signal?.throwIfAborted();
    const plateRect = { x: plan.window.x - source.offset.x, y: plan.window.y - source.offset.y, width: plan.window.width, height: plan.window.height };
    const plateSurface = writeRegion(source.surface, plateRect, this.blendFill(plan, filled, 'current'));
    return this.asOneStep(() => {
      const plateLayerId = this.duplicateLayer(source.id, `${name} plate`);
      this.commitLayers(mapLayer(this.state.layers, plateLayerId, (l) => this.withSurface(l, 'pixels', plateSurface)));
      const foregroundLayerId = this.duplicateLayer(source.id, `${name} subject`);
      this.moveLayer(foregroundLayerId, { aboveId: plateLayerId });
      this.addLayerMask(foregroundLayerId, 'selection');
      this.setSelection(hole);
      const channel = this.saveSelection({ name: `${name} fill area` });
      this.setSelection(subject);
      this.setLayerProperties(source.id, { visible: false });
      this.setActiveLayer(foregroundLayerId);
      return { foregroundLayerId, plateLayerId, sourceLayerId: source.id, fillChannelId: channel.id, filledBounds: { ...hole.bounds! }, dilate, fill };
    });
  }

  /**
   * The fill without changing anything: the window, its pixels before and after (RGBA, the fill
   * blended by the selection's coverage) and the sampling area used, for a preview.
   */
  public async previewContentAwareFill(
    options: ContentAwareFillOptions & { signal?: AbortSignal; onProgress?: SelectionProgress } = {}
  ): Promise<{ plan: ContentAwareFillPlan; after: Uint8ClampedArray }> {
    const plan = this.prepareContentAwareFill(options);
    const filled = await this.synthesiseFill(plan, options.seed ?? 0, options);
    return { plan, after: this.blendFill(plan, filled, 'current') };
  }

  private async synthesiseFill(plan: ContentAwareFillPlan, seed: number, options: { signal?: AbortSignal; onProgress?: SelectionProgress }): Promise<Uint8ClampedArray> {
    const { width, height } = plan.window;
    const { pixels } = await this.runSelectionJob(
      { op: 'fill', hole: plan.hole, exclude: plan.exclude, seed },
      { width, height, data: plan.before },
      options
    );
    return pixels!;
  }

  /**
   * Checks and gathers what a Content-Aware Fill needs: the selection, the 8-bit pixel layer, the
   * window around the selection (and the sampling area), and which pixels it may copy from.
   */
  public prepareContentAwareFill(options: ContentAwareFillOptions = {}): ContentAwareFillPlan {
    const sel = this.state.selection;
    if (!sel?.bounds) throw new LayerOperationError('Nothing is selected; select what to remove, then fill it.');
    if (this.bitDepth !== 8) throw new LayerOperationError('Content-Aware Fill works on 8-bit documents for now; set_bit_depth 8 first, or use spot_heal.');
    const output = options.output ?? 'current';
    if (output !== 'current' && output !== 'new-layer' && output !== 'duplicate-layer') {
      throw new LayerOperationError(`Unknown output "${String(output)}"; use current, new-layer or duplicate-layer.`);
    }
    const target = this.paintTarget(options.layerId, 'pixels', 'fill');
    const { width, height } = this.naturalSize;
    const b = sel.bounds;
    // The sampling area, when one is given in any form.
    let area: SelectionMask | null = options.samplingArea ?? null;
    if (!area && options.samplingChannelId) area = this.requireChannel(options.samplingChannelId).mask;
    if (!area && options.sampleRects?.length) {
      for (const r of options.sampleRects) area = combineSelections(area, rectSelection(width, height, r, { antiAlias: false }), 'add');
    }
    if (area && !area.bounds) throw new LayerOperationError('The sampling area is empty; paint or give an area to sample from.');
    let win: CropBox;
    if (area?.bounds) {
      // The selection plus a patch's margin, and the sampling area.
      const a = area.bounds;
      const x0 = Math.max(0, Math.min(b.x - 8, a.x));
      const y0 = Math.max(0, Math.min(b.y - 8, a.y));
      win = { x: x0, y: y0, width: Math.min(width, Math.max(b.x + b.width + 8, a.x + a.width)) - x0, height: Math.min(height, Math.max(b.y + b.height + 8, a.y + a.height)) - y0 };
    } else {
      const margin = Math.max(32, Math.round(options.sampleRadius ?? Math.max(b.width, b.height)));
      const x0 = Math.max(0, b.x - margin);
      const y0 = Math.max(0, b.y - margin);
      win = { x: x0, y: y0, width: Math.min(width, b.x + b.width + margin) - x0, height: Math.min(height, b.y + b.height + margin) - y0 };
    }
    if (win.width * win.height > 16_000_000) throw new LayerOperationError('The area to fill and sample is too large (over 16 MP); fill a smaller selection or sample from a smaller area.');
    const before = readRegion(target.surface, { x: win.x - target.offset.x, y: win.y - target.offset.y, width: win.width, height: win.height });
    const n = win.width * win.height;
    const coverage = new Uint8Array(n);
    const hole = new Uint8Array(n);
    const selData = sel.data;
    for (let y = 0; y < win.height; y++) {
      for (let x = 0; x < win.width; x++) {
        const c = selData[(win.y + y) * sel.width + win.x + x];
        coverage[y * win.width + x] = c;
        hole[y * win.width + x] = c > 0 ? 1 : 0;
      }
    }
    let exclude: Uint8Array | null = null;
    if (area || options.excludeRects?.length) {
      exclude = new Uint8Array(n);
      if (area) {
        const ad = area.data;
        for (let y = 0; y < win.height; y++) for (let x = 0; x < win.width; x++) if (ad[(win.y + y) * width + win.x + x] < 128) exclude[y * win.width + x] = 1;
      }
      for (const r of options.excludeRects ?? []) {
        for (let y = Math.max(0, Math.floor(r.y) - win.y); y < Math.min(win.height, Math.ceil(r.y + r.height) - win.y); y++) {
          for (let x = Math.max(0, Math.floor(r.x) - win.x); x < Math.min(win.width, Math.ceil(r.x + r.width) - win.x); x++) exclude[y * win.width + x] = 1;
        }
      }
    }
    return { layerId: target.id, window: win, bounds: { ...b }, before, hole, coverage, exclude };
  }

  /** The window's pixels with `filled` blended in by the coverage (`current`), or the fill alone, its alpha by the coverage (`new-layer`). */
  private blendFill(plan: ContentAwareFillPlan, filled: ArrayLike<number>, output: ContentAwareFillOutput): Uint8ClampedArray {
    const { before, coverage } = plan;
    const out = new Uint8ClampedArray(before.length);
    for (let i = 0; i < coverage.length; i++) {
      const k = coverage[i] / 255;
      for (let c = 0; c < 4; c++) {
        const p = i * 4 + c;
        out[p] = output === 'new-layer' ? (c === 3 ? Math.round(filled[p] * k) : filled[p]) : before[p] + (filled[p] - before[p]) * k;
      }
    }
    return out;
  }

  /** Puts a computed fill into the document as one undo step. */
  private applyContentAwareFill(plan: ContentAwareFillPlan, filled: ArrayLike<number>, output: ContentAwareFillOutput): { layerId: string; bounds: CropBox; output: ContentAwareFillOutput } {
    const target = this.paintTarget(plan.layerId, 'pixels', 'fill');
    const { window: win, bounds: b } = plan;
    const out = this.blendFill(plan, filled, output);
    if (output === 'new-layer') {
      const crop = { x: b.x - win.x, y: b.y - win.y, width: b.width, height: b.height };
      const data = new Uint8ClampedArray(b.width * b.height * 4);
      for (let y = 0; y < b.height; y++) data.set(out.subarray(((crop.y + y) * win.width + crop.x) * 4, ((crop.y + y) * win.width + crop.x + b.width) * 4), y * b.width * 4);
      const id = this.addPixelLayer({ name: 'Content-Aware Fill', pixels: { width: b.width, height: b.height, data }, x: b.x, y: b.y, aboveId: target.id });
      return { layerId: id, bounds: { ...b }, output };
    }
    const layerRect = { x: win.x - target.offset.x, y: win.y - target.offset.y, width: win.width, height: win.height };
    const surface = writeRegion(target.surface, layerRect, out);
    if (output === 'duplicate-layer') {
      // A copy of the layer, above it, with the fill painted in: one undo step.
      return this.asOneStep(() => {
        const copy = this.duplicateLayer(target.id);
        this.commitLayers(mapLayer(this.state.layers, copy, (l) => this.withSurface(l, 'pixels', surface)));
        return { layerId: copy, bounds: { ...b }, output };
      });
    }
    this.commitLayers(mapLayer(this.state.layers, target.id, (l) => this.withSurface(l, 'pixels', surface)));
    return { layerId: target.id, bounds: { ...b }, output };
  }

  // --- Wire and scratch removal (#651) ---

  private wireOptions: WireRemovalSettings = { ...DEFAULT_WIRE_REMOVAL };
  private wirePath: ImagePoint[] = [];
  private wireError: string | null = null;

  /** The Wire / Scratch tool's options (width, distance, blend mode, grain). View state. */
  public getWireRemovalOptions(): WireRemovalSettings {
    return { ...this.wireOptions };
  }

  /** Sets the Wire / Scratch tool's defaults (view state, not an undo step). Throws on a value out of range. */
  public setWireRemovalOptions(options: Partial<WireRemovalSettings>): WireRemovalSettings {
    try {
      this.wireOptions = normalizeWireRemoval(options, this.wireOptions);
    } catch (err) {
      throw new LayerOperationError((err as Error).message);
    }
    this.notify();
    return { ...this.wireOptions };
  }

  /** The polyline the Wire / Scratch tool has drawn and not yet applied (document pixels). */
  public getWirePath(): ImagePoint[] {
    return this.wirePath.map((p) => ({ ...p }));
  }

  /** The last refusal of `applyWirePath` from a shortcut (shown by the options bar), or null. */
  public get wireRemovalError(): string | null {
    return this.wireError;
  }

  /** Adds a corner to the pending wire path (a click, or a drag sample further than 2 px from the last). */
  public addWirePoint(point: ImagePoint, minSpacing = 0): void {
    if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) return;
    const { width, height } = this.naturalSize;
    const p = { x: Math.min(width, Math.max(0, point.x)), y: Math.min(height, Math.max(0, point.y)) };
    const last = this.wirePath[this.wirePath.length - 1];
    if (last && Math.hypot(p.x - last.x, p.y - last.y) <= minSpacing) return;
    this.wirePath = [...this.wirePath, p];
    this.wireError = null;
    this.notify();
  }

  /** Replaces the pending wire path (null or [] clears it); `removeLast` drops its last corner. */
  public setWirePath(points: ImagePoint[] | null | { removeLast: true }): void {
    if (points && !Array.isArray(points)) this.wirePath = this.wirePath.slice(0, -1);
    else this.wirePath = (points ?? []).map((p) => ({ x: p.x, y: p.y }));
    this.wireError = null;
    this.notify();
  }

  /**
   * Applies the pending wire path with the tool's options (and `overrides`), then clears it. One
   * undo step. A freehand path is simplified first (corners within 0.75 px of a straight line go).
   */
  public applyWirePath(overrides: Partial<RemoveWireOrScratchOptions> = {}): RemoveWireOrScratchResult {
    if (this.wirePath.length < 2) throw new LayerOperationError('Draw the wire first: click along it (or drag over it) to place at least two points, then apply.');
    const result = this.removeWireOrScratch({ ...overrides, points: simplifyPolyline(this.wirePath) });
    this.wirePath = [];
    this.wireError = null;
    this.notify();
    return result;
  }

  /** Records a refusal for the options bar (see `wireRemovalError`). */
  public _setWireError(message: string | null): void {
    this.wireError = message;
    this.notify();
  }

  /**
   * Removes a thin linear artefact (a wire, power line, scratch, crease or stray hair) along a
   * polyline: the corridor within `width` px of it is rebuilt from the `distance` px beyond it on
   * both sides, keeping gradients across it (`cross-fade`) or the edge it runs along
   * (`edge-blend`), and the surrounding grain is put back (`noise`, above `noiseThreshold`). The
   * selection limits it; a transparency-locked layer keeps its alpha. Deterministic for a `seed`.
   * 8-bit pixel layers. One undo step (none when nothing changed). Validates everything first.
   */
  public removeWireOrScratch(options: RemoveWireOrScratchOptions): RemoveWireOrScratchResult {
    const { width: W, height: H } = this.naturalSize;
    const points = options.points;
    if (!Array.isArray(points) || points.length < 2) throw new LayerOperationError('Give at least two points along the wire or scratch (document pixels).');
    for (const [i, p] of points.entries()) {
      if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) throw new LayerOperationError(`points[${i}] needs finite x and y in document pixels.`);
      if (p.x < 0 || p.y < 0 || p.x > W || p.y > H) throw new LayerOperationError(`points[${i}] (${p.x}, ${p.y}) is outside the ${W} × ${H} canvas; keep every point on the image (0..${W}, 0..${H}).`);
    }
    const length = polylineLength(points);
    if (length < 1) throw new LayerOperationError(`The path is ${Math.round(length * 100) / 100} px long; draw it along the wire, at least 1 px from end to end.`);
    let settings: WireRemovalSettings;
    try {
      settings = normalizeWireRemoval(
        {
          ...(options.width !== undefined ? { width: options.width } : {}),
          ...(options.distance !== undefined ? { distance: options.distance } : {}),
          ...(options.blendMode !== undefined ? { blendMode: options.blendMode } : {}),
          ...(options.noise !== undefined ? { noise: options.noise } : {}),
          ...(options.noiseThreshold !== undefined ? { noiseThreshold: options.noiseThreshold } : {}),
        },
        this.wireOptions
      );
    } catch (err) {
      throw new LayerOperationError((err as Error).message);
    }
    const sample = options.sample ?? 'current';
    if (!RETOUCH_SAMPLES.includes(sample)) throw new LayerOperationError(`sample must be current, current-below or all, got "${String(sample)}".`);
    if (options.seed !== undefined && !Number.isInteger(options.seed)) throw new LayerOperationError(`seed must be an integer, got ${String(options.seed)}.`);
    if (wireRemovalArea(points, settings) > MAX_WIRE_REMOVAL_AREA) {
      throw new LayerOperationError('The path is too long for one call at this width and distance; split it into shorter paths (one call each).');
    }
    if (this.bitDepth !== 8) throw new LayerOperationError('Wire and scratch removal works on 8-bit documents for now; set_bit_depth 8 first, or use spot_heal.');
    const target = this.paintTarget(options.layerId, 'pixels', 'remove a wire or scratch from');
    const name = target.layer.name || target.id;

    // Pixels are read and written in 256 px blocks, so the work follows the corridor, not its bounding box.
    const BLOCK = 256;
    const surface = target.surface;
    const ox = target.offset.x;
    const oy = target.offset.y;
    const stack = withoutAnnotations(this.state.layers);
    const composite = sample === 'current' ? null : sample === 'all' ? stack : layersThrough(stack, target.id);
    const sources = composite ? this.compositorSources() : null;
    const compositor = composite ? new LayerCompositor() : null;
    const blockRect = (bx: number, by: number) => {
      const x = bx * BLOCK;
      const y = by * BLOCK;
      return { x, y, width: Math.min(BLOCK, W - x), height: Math.min(BLOCK, H - y) };
    };
    const reader = (fetch: (rect: CropBox) => Uint8ClampedArray) => {
      const blocks = new Map<number, { rect: CropBox; data: Uint8ClampedArray }>();
      return (x: number, y: number, out: Float64Array) => {
        const bx = Math.floor(x / BLOCK);
        const by = Math.floor(y / BLOCK);
        const key = by * 65536 + bx;
        let b = blocks.get(key);
        if (!b) {
          const rect = blockRect(bx, by);
          b = { rect, data: fetch(rect) };
          blocks.set(key, b);
        }
        const i = ((y - b.rect.y) * b.rect.width + (x - b.rect.x)) * 4;
        out[0] = b.data[i];
        out[1] = b.data[i + 1];
        out[2] = b.data[i + 2];
        out[3] = b.data[i + 3];
      };
    };
    const own = (rect: CropBox) => readRegion(surface, { x: rect.x - ox, y: rect.y - oy, width: rect.width, height: rect.height });
    const base = reader(own);
    const sampleAt = composite ? reader((rect) => compositor!.composite(composite, rect, sources!)) : base;
    const sel = this.state.selection?.bounds && !this.state.quickMaskEditing ? this.state.selection : null;
    const result = removeWireOrScratchPixels({
      ...settings,
      points,
      canvasWidth: W,
      canvasHeight: H,
      seed: options.seed ?? 0,
      sample: sampleAt,
      base,
      coverage: sel ? (x, y) => sel.data[y * sel.width + x] / 255 : undefined,
      lockAlpha: target.lockTransparency,
    });
    if (!result.sampled) {
      throw new LayerOperationError(
        sample === 'current'
          ? `Layer "${name}" is transparent around the path, so there is nothing to rebuild the corridor from; sample current-below (or all) to retouch onto an empty layer above the image.`
          : 'The image is transparent around the path, so there is nothing to rebuild the corridor from; check the points are on the wire.'
      );
    }
    const report: RemoveWireOrScratchResult = {
      layerId: target.id,
      bounds: result.bounds,
      changedPixels: result.count,
      length: Math.round(length * 100) / 100,
      grain: result.grain,
      settings,
      sample,
    };
    if (!result.count) return report;
    // Write the changed pixels block by block (layer coordinates), as one undo step.
    const byBlock = new Map<number, number[]>();
    for (let k = 0; k < result.count; k++) {
      const key = Math.floor(result.ys[k] / BLOCK) * 65536 + Math.floor(result.xs[k] / BLOCK);
      let list = byBlock.get(key);
      if (!list) byBlock.set(key, (list = []));
      list.push(k);
    }
    let next = surface;
    for (const [key, list] of byBlock) {
      const rect = blockRect(key % 65536, Math.floor(key / 65536));
      const data = own(rect);
      for (const k of list) data.set(result.rgba.subarray(k * 4, k * 4 + 4), ((result.ys[k] - rect.y) * rect.width + (result.xs[k] - rect.x)) * 4);
      next = writeRegion(next, { x: rect.x - ox, y: rect.y - oy, width: rect.width, height: rect.height }, data);
    }
    this.commitLayers(mapLayer(this.state.layers, target.id, (l) => this.withSurface(l, 'pixels', next)));
    return report;
  }

  /** The pixel clipboard (Copy / Cut), or null. */
  private clipboard: ClipboardImage | null = null;

  /** What Copy or Cut last put on the editor's clipboard, or null. */
  public getClipboard(): ClipboardImage | null {
    return this.clipboard;
  }

  /** Puts pixels on the editor's clipboard (e.g. an image pasted from the system clipboard). */
  public setClipboard(image: ClipboardImage | null): void {
    if (image && (image.data.length !== image.width * image.height * 4 || image.width < 1 || image.height < 1)) {
      throw new LayerOperationError('Clipboard pixels must be RGBA with width × height × 4 bytes.');
    }
    this.clipboard = image;
  }

  /**
   * Edit › Copy (or Copy Merged with `merged`): the selected pixels of a pixel layer (default the
   * active one) or of the whole visible image, cropped to the selection's bounds, with the
   * selection's soft edge in their alpha. Without a selection, the whole canvas. Not an undo step.
   */
  public copyPixels(options: { layerId?: string; merged?: boolean } = {}): ClipboardImage {
    const { width, height } = this.naturalSize;
    const sel = this.state.selection?.bounds ? this.state.selection : null;
    const rect = sel?.bounds ?? { x: 0, y: 0, width, height };
    let data: Uint8ClampedArray;
    if (options.merged) {
      data = new Uint8ClampedArray(this.compositePixels(rect).data);
    } else {
      const id = options.layerId ?? this.state.activeLayerId;
      if (!id) throw new LayerOperationError('No layer given and none is active; pass layerId, or merged: true to copy the visible image.');
      const layer = requireLayer(this.state.layers, id).layer;
      if (layer.type !== 'pixel') throw new LayerOperationError(`Layer "${layer.name || id}" is not a pixel layer; copy merged, or rasterize it first.`);
      data = readRegion(this.surfaceOf(layer), { x: rect.x - layer.offset.x, y: rect.y - layer.offset.y, width: rect.width, height: rect.height });
    }
    if (sel) {
      for (let y = 0; y < rect.height; y++) {
        for (let x = 0; x < rect.width; x++) {
          const k = sel.data[(rect.y + y) * sel.width + rect.x + x];
          const p = (y * rect.width + x) * 4 + 3;
          data[p] = Math.round((data[p] * k) / 255);
        }
      }
    }
    this.clipboard = { width: rect.width, height: rect.height, x: rect.x, y: rect.y, data };
    return this.clipboard;
  }

  /** Edit › Cut: Copy, then clear the selected pixels, as one undo step. */
  public cutPixels(options: { layerId?: string } = {}): ClipboardImage {
    return this.asOneStep(() => {
      const clip = this.copyPixels({ layerId: options.layerId });
      this.clearPixels({ layerId: options.layerId, channel: 'pixels' });
      return clip;
    });
  }

  /**
   * Edit › Paste as a new pixel layer above the active one (one undo step): `new-layer` centred
   * on the selection (or the canvas), `in-place` where it was copied, `into` centred in the
   * selection with the selection as its mask (Paste Into), or `outside` with the inverse
   * (Paste Outside). Returns the new layer id and where it went.
   */
  public pastePixels(mode: PasteMode = 'new-layer', image: ClipboardImage | null = this.clipboard): { layerId: string; bounds: CropBox; masked: boolean } {
    if (!image) throw new LayerOperationError('The clipboard is empty; copy_pixels first.');
    if (!PASTE_MODES.includes(mode)) throw new LayerOperationError(`Unknown paste mode "${String(mode)}"; use ${PASTE_MODES.join(', ')}.`);
    const sel = this.state.selection?.bounds ? this.state.selection : null;
    if ((mode === 'into' || mode === 'outside') && !sel) throw new LayerOperationError(`Paste ${mode === 'into' ? 'Into' : 'Outside'} needs a selection; select where it goes first.`);
    const { width, height } = this.naturalSize;
    let x: number;
    let y: number;
    if (mode === 'in-place' && image.x !== undefined && image.y !== undefined) {
      x = image.x;
      y = image.y;
    } else {
      const frame = sel?.bounds ?? { x: 0, y: 0, width, height };
      x = Math.round(frame.x + (frame.width - image.width) / 2);
      y = Math.round(frame.y + (frame.height - image.height) / 2);
    }
    return this.asOneStep(() => {
      const id = this.addPixelLayer({ name: 'Pasted', pixels: { width: image.width, height: image.height, data: new Uint8ClampedArray(image.data) }, x, y });
      if (mode === 'into' || mode === 'outside') this.addLayerMask(id, mode === 'into' ? 'selection' : 'hide-selection');
      return { layerId: id, bounds: { x, y, width: image.width, height: image.height }, masked: mode === 'into' || mode === 'outside' };
    });
  }

  private fillOrClear(options: FillOptions, mode: 'paint' | 'erase', coverageMask?: SelectionMask): PaintStrokeResult {
    const target = this.paintTarget(options.layerId, options.channel, mode === 'paint' ? (coverageMask ? 'stroke' : 'fill') : 'clear');
    const { width, height } = this.naturalSize;
    const opacity = options.opacity ?? 1;
    if (!(opacity >= 0 && opacity <= 1)) throw new LayerOperationError('opacity must be from 0 to 1.');
    const blend = (parseBlend(options.blend) as BlendMode | undefined) ?? 'normal';
    const quickMask = target.channel === 'quick-mask';
    const sel = coverageMask ?? (!quickMask && options.useSelection !== false && this.state.selection?.bounds ? this.state.selection : null);
    const region = sel?.bounds ?? { x: 0, y: 0, width, height };
    const coverage = new CoverageMap();
    const ones = new Float32Array(region.width * region.height);
    if (sel) {
      for (let y = 0; y < region.height; y++) {
        for (let x = 0; x < region.width; x++) ones[y * region.width + x] = sel.data[(region.y + y) * sel.width + region.x + x] / 255;
      }
    } else ones.fill(1);
    coverage.accumulate(region, ones, 1);
    const color = parseColor(options.color ?? this.state.paint.foreground);
    const background = parseColor(this.state.paint.background);
    const grey = (c: [number, number, number, number]) => {
      const g = Math.round(0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]);
      return [g, g, g, 255] as [number, number, number, number];
    };
    const apply: StrokeApply = {
      mode,
      color: target.channel !== 'pixels' ? grey(color) : color,
      background: target.channel !== 'pixels' ? grey(background) : background,
      opacity,
      blend: target.channel !== 'pixels' ? 'normal' : blend,
      lockTransparency: target.lockTransparency,
      selection: null,
      offset: target.offset,
    };
    const depth = target.channel !== 'filter-mask' && target.channel !== 'quick-mask' && this.bitDepth !== 8 ? this.bitDepth : null;
    const surface = paintCoverageInto(target.surface, coverage, apply, [region], depth);
    if (quickMask) {
      this.recordHistory();
      this.state.selection = this.selectionFromSurface(surface);
      this.notify();
      return { layerId: target.id, channel: target.channel, bounds: region, dabs: 0 };
    }
    const next = mapLayer(this.state.layers, target.id, (l) => this.withSurface(l, target.channel, surface));
    this.commitLayers(next);
    return { layerId: target.id, channel: target.channel, bounds: region, dabs: 0 };
  }

  // --- Adjustments ---

  /** The pixel layer the base sliders edit: the active pixel layer, else the Background. */
  private developLayer(): PixelLayer | null {
    return developTarget(this.state.layers, this.state.activeLayerId);
  }

  /**
   * Sets base adjustment values as one undo step (unless `commitToHistory` is false). The base
   * sliders edit the `develop` filter of the active pixel layer (or the Background), `blur` its
   * blur filter (or `legacyOutputBlur` in migrated documents), `opacity` the output opacity, and
   * `layers` replaces the adjustment layers.
   */
  public setAdjustments(partial: Partial<ImageAdjustments>, commitToHistory = true): void {
    if (commitToHistory) {
      this.recordHistory();
    }
    const target = this.developLayer();
    let layers = this.state.layers;
    if (target && (DEVELOP_KEYS.some((k) => k in partial) || 'process' in partial)) {
      layers = mapLayer(layers, target.id, (l) => withDevelop(l as PixelLayer, partial));
    }
    if ('blur' in partial && typeof partial.blur === 'number') {
      const blur = Math.max(0, partial.blur);
      if (this.state.legacyOutputBlur !== undefined) this.state.legacyOutputBlur = blur;
      else if (target) layers = mapLayer(layers, target.id, (l) => withBlur(l as PixelLayer, blur));
    }
    if ('opacity' in partial && typeof partial.opacity === 'number') {
      this.state.outputOpacity = Math.min(1, Math.max(0, partial.opacity));
    }
    if ('layers' in partial) {
      layers = this.replaceAdjustmentNodes(layers, normalizeAdjustmentLayers(partial.layers));
    }
    this.state.layers = layers;
    this.notify();
  }

  /** True when the adjustments use an older rendering process than {@link LATEST_PROCESS_VERSION}. */
  public get isProcessOutdated(): boolean {
    this.syncViews();
    return normalizeProcessVersion(this.state.adjustments.process) < LATEST_PROCESS_VERSION;
  }

  /**
   * Update to Current Process: re-interprets the current adjustment values with the latest
   * rendering process (one undo step). Returns false when already current.
   */
  public upgradeProcess(): boolean {
    if (!this.isProcessOutdated) return false;
    this.setAdjustments({ process: LATEST_PROCESS_VERSION });
    return true;
  }

  /** Resets the base sliders (latest process). Adjustment layers are kept; see `clearAdjustmentLayers`. */
  public resetAdjustments(): void {
    this.recordHistory();
    const target = this.developLayer();
    if (target) {
      this.state.layers = mapLayer(this.state.layers, target.id, (l) =>
        withBlur(withDevelop(l as PixelLayer, { ...DEFAULT_ADJUSTMENTS, process: LATEST_PROCESS_VERSION }), 0)
      );
    }
    delete this.state.legacyOutputBlur;
    this.state.outputOpacity = 1;
    this.notify();
  }

  // --- Adjustment layers ---

  /** The adjustment layers in stack order, bottom (first) to top (last). */
  public getAdjustmentLayers(): AdjustmentLayer[] {
    this.syncViews();
    return this.state.adjustments.layers ?? [];
  }

  public getAdjustmentLayer(id: string): AdjustmentLayer | undefined {
    return this.getAdjustmentLayers().find((l) => l.id === id);
  }

  private adjustmentNodes(layers: readonly ImageLayer[] = this.state.layers): AdjustmentLayerNode[] {
    return flattenLayers(layers).filter((l): l is AdjustmentLayerNode => l.type === 'adjustment');
  }

  /**
   * Where a new layer goes when no position is given: directly above the topmost layer that is
   * not an annotation, so it adjusts what adjustment layers always adjusted (annotations stay on top).
   */
  private defaultInsertIndex(layers: readonly ImageLayer[] = this.state.layers): number {
    let i = layers.length;
    while (i > 0 && layers[i - 1].type === 'annotation') i--;
    return i;
  }

  /** Inserts `node` by `aboveId` / `parentId` / adjustment index / default position. */
  private placeLayer(
    layers: ImageLayer[],
    node: ImageLayer,
    where: { aboveId?: string; parentId?: string; adjustmentIndex?: number }
  ): ImageLayer[] {
    if (where.aboveId) {
      const loc = findLayer(layers, where.aboveId);
      if (loc) return insertLayer(layers, node, loc.parent?.id ?? null, loc.index + 1);
    }
    if (where.parentId) {
      const loc = findLayer(layers, where.parentId);
      if (loc && loc.layer.type === 'group') return insertLayer(layers, node, loc.layer.id);
    }
    if (where.adjustmentIndex !== undefined) {
      const nodes = this.adjustmentNodes(layers);
      const at = Math.max(0, Math.min(nodes.length, Math.round(where.adjustmentIndex)));
      if (at < nodes.length) {
        const loc = findLayer(layers, nodes[at].id)!;
        return insertLayer(layers, node, loc.parent?.id ?? null, loc.index);
      }
      if (nodes.length) {
        const loc = findLayer(layers, nodes[nodes.length - 1].id)!;
        return insertLayer(layers, node, loc.parent?.id ?? null, loc.index + 1);
      }
    }
    return insertLayer(layers, node, null, this.defaultInsertIndex(layers));
  }

  /** `setAdjustments({ layers })`: updates nodes by id in place, removes missing ones, adds new ones. */
  private replaceAdjustmentNodes(layers: ImageLayer[], next: AdjustmentLayer[]): ImageLayer[] {
    const { width, height } = this.naturalSize;
    const byId = new Map(next.map((l) => [l.id, l]));
    let out = layers;
    for (const node of this.adjustmentNodes(layers)) {
      const update = byId.get(node.id);
      out = mapLayer(out, node.id, () => (update ? mergeAdjustmentNode(node, update, width, height) : null));
    }
    const existing = new Set(this.adjustmentNodes(out).map((n) => n.id));
    for (const l of next) {
      if (existing.has(l.id)) continue;
      out = this.placeLayer(out, adjustmentNodeFromLegacy(l, width, height), { adjustmentIndex: Infinity });
    }
    // Keep the given order among the adjustment layers.
    const order = next.map((l) => l.id);
    for (let to = 0; to < order.length; to++) out = this.moveAdjustmentNode(out, order[to], to);
    return out;
  }

  /**
   * Adds an adjustment layer and returns its id, as one undo step. With no position it goes
   * above the other adjustment layers (or, without any, above the topmost non-annotation layer,
   * so annotations stay on top); `index` counts adjustment layers (0 = below the others);
   * `aboveId` / `parentId` place it anywhere in the stack. `kind` alone gives neutral parameters.
   * `clipped` clips it to the layer below in the same step, so it only adjusts that layer.
   */
  public addAdjustmentLayer<K extends AdjustmentKind>(init: K | AdjustmentLayerInit<K>, index?: number): string {
    const spec: AdjustmentLayerInit<K> = typeof init === 'string' ? { kind: init } : init;
    const ids = new Set(flattenLayers(this.state.layers).map((l) => l.id));
    const layer = createAdjustmentLayer(spec.kind, {
      id: spec.id && !ids.has(spec.id) ? spec.id : undefined,
      name: spec.name,
      params: spec.params,
      enabled: spec.enabled,
      opacity: spec.opacity,
      blend: spec.blend,
      mask: spec.mask ?? (spec.useSelection && this.state.selection?.bounds ? layerMaskFromSelection(this.state.selection) : undefined),
    });
    while (ids.has(layer.id)) layer.id = newLayerId('adj');
    const { width, height } = this.naturalSize;
    const node = adjustmentNodeFromLegacy(layer, width, height);
    if (spec.clipped) node.clipped = true;
    const positioned = Boolean(spec.aboveId || spec.parentId);
    const placed = this.placeLayer(this.state.layers, node, {
      aboveId: spec.aboveId,
      parentId: spec.parentId,
      adjustmentIndex: index !== undefined ? index : positioned ? undefined : Infinity,
    });
    if (spec.clipped) requireClipBase(placed, node.id);
    this.recordHistory();
    this.state.layers = placed;
    this.notify();
    return layer.id;
  }

  /**
   * Updates a layer (`params` merged into the current ones, then normalised). Pass
   * `commitToHistory = false` for the moves of a drag after recording its start once.
   * Returns false for an unknown id.
   */
  public updateAdjustmentLayer(id: string, update: AdjustmentLayerUpdate, commitToHistory = true): boolean {
    const loc = findLayer(this.state.layers, id);
    if (!loc || loc.layer.type !== 'adjustment') return false;
    const { width, height } = this.naturalSize;
    const node = loc.layer;
    const merged = normalizeAdjustmentLayer({
      id: node.id,
      kind: node.kind,
      enabled: update.enabled ?? node.visible,
      opacity: update.opacity ?? node.opacity,
      blend: update.blend ?? node.blend,
      name: update.name ?? node.name,
      params: { ...node.params, ...(update.params ?? {}) },
    });
    if (!merged) return false;
    if (commitToHistory) this.recordHistory();
    const next = {
      ...node,
      visible: merged.enabled,
      opacity: merged.opacity,
      blend: merged.blend,
      name: merged.name ?? '',
      params: merged.params,
    } as AdjustmentLayerNode;
    if (update.mask !== undefined) {
      const mask = update.mask ? rasterMaskFromLegacy(update.mask, width, height) : null;
      if (mask) next.mask = mask;
      else delete next.mask;
    }
    this.state.layers = mapLayer(this.state.layers, id, () => next);
    this.notify();
    return true;
  }

  /** Removes a layer as one undo step. Returns false for an unknown id. */
  public removeAdjustmentLayer(id: string): boolean {
    const loc = findLayer(this.state.layers, id);
    if (!loc || loc.layer.type !== 'adjustment') return false;
    this.recordHistory();
    const prev = this.state.layers;
    this.state.layers = mapLayer(prev, id, () => null);
    if (this.state.activeLayerId === id) {
      this.state.activeLayerId = activeLayerAfterRemoval(prev, this.state.layers, id);
      this.state.activeTarget = 'pixels';
    }
    this.notify();
    return true;
  }

  private moveAdjustmentNode(layers: ImageLayer[], id: string, toIndex: number): ImageLayer[] {
    const nodes = this.adjustmentNodes(layers);
    const from = nodes.findIndex((n) => n.id === id);
    if (from === -1) return layers;
    const to = Math.max(0, Math.min(nodes.length - 1, Math.round(toIndex)));
    if (to === from) return layers;
    const node = nodes[from];
    const anchor = nodes[to];
    const without = mapLayer(layers, id, () => null);
    const loc = findLayer(without, anchor.id)!;
    return insertLayer(without, node, loc.parent?.id ?? null, to > from ? loc.index + 1 : loc.index);
  }

  /** Moves a layer to `toIndex` among the adjustment layers (0 = bottom) as one undo step. Returns false if nothing moved. */
  public moveAdjustmentLayer(id: string, toIndex: number): boolean {
    const next = this.moveAdjustmentNode(this.state.layers, id, toIndex);
    if (next === this.state.layers) return false;
    this.recordHistory();
    this.state.layers = next;
    this.notify();
    return true;
  }

  /** Shows or hides a layer (flips it without `enabled`) as one undo step. */
  public toggleAdjustmentLayer(id: string, enabled?: boolean): boolean {
    const layer = this.getAdjustmentLayer(id);
    if (!layer) return false;
    const next = enabled ?? !layer.enabled;
    if (next === layer.enabled) return false;
    return this.updateAdjustmentLayer(id, { enabled: next });
  }

  /** Removes every adjustment layer as one undo step. */
  public clearAdjustmentLayers(): void {
    const nodes = this.adjustmentNodes();
    if (!nodes.length) return;
    this.recordHistory();
    const prev = this.state.layers;
    let layers = prev;
    for (const n of nodes) layers = mapLayer(layers, n.id, () => null);
    this.state.layers = layers;
    const active = this.state.activeLayerId;
    if (active && nodes.some((n) => n.id === active)) {
      this.state.activeLayerId = activeLayerAfterRemoval(prev, layers, active);
      this.state.activeTarget = 'pixels';
    }
    this.notify();
  }

  // --- Selection ---

  /** The active selection, or `null`. */
  public getSelection(): SelectionMask | null {
    return this.state.selection ?? null;
  }

  public get hasSelection(): boolean {
    return Boolean(this.state.selection?.bounds);
  }

  /** Returns the current canvas (composition) dimensions. */
  public getCanvasSize(): { width: number; height: number } {
    return { ...this.naturalSize };
  }

  /**
   * Resizes the composition canvas (one undo step). Layers are shifted according to `anchor`
   * (default 'center'), and the new dimensions are saved into document state.
   */
  public resizeCanvas(options: { width: number; height: number; anchor?: TransformAnchor }): void {
    const { width, height, anchor = 'center' } = options;
    if (!Number.isFinite(width) || width < 1 || !Number.isFinite(height) || height < 1) {
      throw new LayerOperationError('Canvas width and height must be numbers at least 1 pixel.');
    }
    const targetWidth = Math.round(width);
    const targetHeight = Math.round(height);
    const prev = this.naturalSize;
    if (prev.width === targetWidth && prev.height === targetHeight) return;

    this.recordHistory();

    const [fx, fy] = ANCHOR_FRACTION[anchor];
    const dx = Math.round((targetWidth - prev.width) * fx);
    const dy = Math.round((targetHeight - prev.height) * fy);

    // Materialize any layers using the source image before imageDimensions updates
    this.state.layers = this.state.layers.map((l) => {
      if (l.type === 'pixel' && l.source === 'document') {
        const materialized: PixelLayer = {
          ...l,
          surface: this.surfaceOf(l),
        };
        delete materialized.source;
        return materialized;
      }
      return l;
    });

    this.state.imageDimensions = { width: targetWidth, height: targetHeight };

    if (this.state.crop) {
      this.state.crop = {
        x: this.state.crop.x + dx,
        y: this.state.crop.y + dy,
        width: this.state.crop.width,
        height: this.state.crop.height,
      };
    }

    if (this.state.selection) {
      const prevSel = this.state.selection;
      const nextData = new Uint8Array(targetWidth * targetHeight);
      for (let y = 0; y < prevSel.height; y++) {
        const ny = y + dy;
        if (ny < 0 || ny >= targetHeight) continue;
        for (let x = 0; x < prevSel.width; x++) {
          const nx = x + dx;
          if (nx < 0 || nx >= targetWidth) continue;
          nextData[ny * targetWidth + nx] = prevSel.data[y * prevSel.width + x];
        }
      }
      this.state.selection = normalizeSelection(
        createSelectionMask(targetWidth, targetHeight, nextData)
      );
    }

    this.state.layers = this.state.layers.map((l) => translateLayer(l, dx, dy));

    this.docRevision++;
    this.notify();
  }

  private get naturalSize(): { width: number; height: number } {
    return {
      width: Math.max(1, Math.round(this.state.imageDimensions.width)),
      height: Math.max(1, Math.round(this.state.imageDimensions.height)),
    };
  }

  private dropMismatchedSelection(): void {
    const sel = this.state.selection;
    if (!sel) return;
    const { width, height } = this.naturalSize;
    if (sel.width !== width || sel.height !== height) this.state.selection = null;
  }

  /**
   * Replaces the selection, or combines `mask` with it by `mode`, as one undo step. A mask of a
   * different size (e.g. an AI segmentation at another resolution) is resampled to the image.
   * Returns false when nothing changed.
   */
  public setSelection(mask: SelectionMask | null, mode: SelectionMode = 'replace'): boolean {
    // The recipe step of the command calling (see `withRecipeStep`); without one the recipe is dropped.
    const step = this.pendingStep;
    this.pendingStep = null;
    const { width, height } = this.naturalSize;
    let next: SelectionMask | null = null;
    if (mask) {
      const sized = mask.width === width && mask.height === height ? mask : resizeSelection(mask, width, height);
      next = combineSelections(this.state.selection, sized, mode);
    } else if (mode !== 'replace') {
      return false;
    }
    const prev = normalizeSelection(this.state.selection ?? null);
    if (prev === next || (prev && next && sameSelection(prev, next))) return false;
    this.recordHistory();
    if (!next && prev?.bounds) this.lastSelection = prev;
    this.state.selection = next;
    this.state.selectionRecipe = step && next ? recipeAfter(this.state.selectionRecipe ?? null, prev, step) : null;
    this.notify();
    return true;
  }

  /** The recipe step of the selection command now running, taken by `setSelection`. */
  private pendingStep: SelectionRecipeStep | null = null;

  /** Runs a selection command whose change `step` describes, so the selection's recipe records it. */
  private withRecipeStep<T>(step: SelectionRecipeStep, fn: () => T): T {
    this.pendingStep = step;
    try {
      return fn();
    } finally {
      this.pendingStep = null;
    }
  }

  /** The selection's recipe as agents and panels read it (empty and not live when frozen or empty). */
  public getSelectionRecipe(): { live: boolean; steps: Array<{ index: number } & SelectionRecipeStep> } {
    const steps = this.state.selection?.bounds ? (this.state.selectionRecipe ?? null) : null;
    return { live: Boolean(steps), steps: describeRecipe(steps ?? []) };
  }

  private requireRecipe(action: string): SelectionRecipeStep[] {
    const steps = this.state.selection?.bounds ? this.state.selectionRecipe : null;
    if (!steps) {
      throw new LayerOperationError(
        `The selection has no recipe to ${action}: it is frozen, or it was made or changed by a command recipes do not describe (quick, object, subject, sky and focus selections, Quick Mask painting, loaded masks and channels). Select again with marquees, polygons, the magic wand, Color Range, modify, invert or refine to start one.`
      );
    }
    return steps;
  }

  /**
   * Replaces the selection's recipe with `steps` (checked first) and the selection with what they
   * make, from nothing. One undo step; nothing changes on an error. Returns the recipe.
   */
  public async setSelectionRecipe(steps: readonly unknown[]): Promise<ReturnType<ImageEditorController['getSelectionRecipe']>> {
    if (!Array.isArray(steps) || !steps.length) throw new LayerOperationError('A recipe needs at least one step; use deselect to select nothing.');
    const parsed = steps.map((s, i) => readRecipeStep(s, `steps[${i}]`));
    const { width, height } = this.naturalSize;
    const images = new Map<string, PixelBuffer>();
    for (const step of parsed) {
      if (!stepNeedsPixels(step)) continue;
      const key = samplingKey(step);
      if (!images.has(key)) images.set(key, await this.requirePixels(step as SampleOptions));
    }
    const result = replaySelectionRecipe(parsed, width, height, (step) => images.get(samplingKey(step))!);
    this.recordHistory();
    if (!result && this.state.selection?.bounds) this.lastSelection = this.state.selection;
    this.state.selection = result;
    this.state.selectionRecipe = result ? parsed : null;
    this.notify();
    return this.getSelectionRecipe();
  }

  /** Changes step `index` of the selection's recipe (fields given replace its own; `op` replaces it whole) and replays. One undo step. */
  public editSelectionStep(index: number, changes: Record<string, unknown>): Promise<ReturnType<ImageEditorController['getSelectionRecipe']>> {
    const steps = this.requireRecipe('edit');
    const i = this.recipeIndex(steps, index, false);
    const next = steps.map((s) => s as unknown);
    next[i] = changes.op !== undefined && changes.op !== steps[i].op ? changes : { ...steps[i], ...changes };
    return this.setSelectionRecipe(next);
  }

  /** Inserts a step at `index` (0..length; length appends) and replays. One undo step. */
  public insertSelectionStep(index: number, step: unknown): Promise<ReturnType<ImageEditorController['getSelectionRecipe']>> {
    const steps = this.requireRecipe('insert into');
    const i = this.recipeIndex(steps, index, true);
    return this.setSelectionRecipe([...steps.slice(0, i), step, ...steps.slice(i)]);
  }

  /** Removes step `index` and replays (the last step cannot go: deselect instead). One undo step. */
  public removeSelectionStep(index: number): Promise<ReturnType<ImageEditorController['getSelectionRecipe']>> {
    const steps = this.requireRecipe('remove from');
    const i = this.recipeIndex(steps, index, false);
    if (steps.length === 1) throw new LayerOperationError('That is the recipe\'s only step; deselect to select nothing.');
    return this.setSelectionRecipe(steps.filter((_, k) => k !== i));
  }

  /** Drops the selection's recipe, keeping the selection as it is (a plain bitmap). One undo step. */
  public freezeSelection(): boolean {
    if (!this.state.selectionRecipe) return false;
    this.recordHistory();
    this.state.selectionRecipe = null;
    this.notify();
    return true;
  }

  private recipeIndex(steps: readonly SelectionRecipeStep[], index: number, insert: boolean): number {
    const max = insert ? steps.length : steps.length - 1;
    if (!Number.isInteger(index) || index < 0 || index > max) throw new LayerOperationError(`index must be 0..${max} (the recipe has ${steps.length} step${steps.length === 1 ? '' : 's'}; see get_selection_recipe), got ${String(index)}.`);
    return index;
  }

  /**
   * Shows `mask` in place of the selection while a gesture runs (Quick Selection as the brush
   * moves; `null` shows nothing selected), or with `undefined` stops. View state only: no undo
   * step, not saved.
   */
  public setSelectionPreview(mask: SelectionMask | null | undefined): void {
    if (this.state.selectionPreview === mask) return;
    if (mask === undefined) delete this.state.selectionPreview;
    else this.state.selectionPreview = mask;
    this.notify();
  }

  /** Select › All. */
  public selectAll(): boolean {
    const { width, height } = this.naturalSize;
    return this.withRecipeStep({ op: 'all' }, () => this.setSelection(fullSelection(width, height)));
  }

  /** Select › Deselect. */
  public deselect(): boolean {
    return this.setSelection(null);
  }

  /** The selection a Deselect cleared, for `reselect` (not saved, not part of history). */
  private lastSelection: SelectionMask | null = null;

  /** Whether `reselect` has a selection to bring back. */
  public canReselect(): boolean {
    const { width, height } = this.naturalSize;
    return Boolean(this.lastSelection && this.lastSelection.width === width && this.lastSelection.height === height);
  }

  /** Select › Reselect: brings back the last selection a Deselect cleared, as one undo step. */
  public reselect(): boolean {
    if (!this.canReselect()) return false;
    return this.setSelection(this.lastSelection);
  }

  /**
   * Single Row / Single Column Marquee: a 1 px line across the whole image at `position`
   * (natural pixels; y for a row, x for a column).
   */
  public selectLine(orientation: 'row' | 'column', position: number, options: SelectionCommandOptions = {}): boolean {
    const { width, height } = this.naturalSize;
    const max = orientation === 'row' ? height : width;
    const at = Math.floor(position);
    if (!Number.isFinite(position) || at < 0 || at >= max) {
      throw new RangeError(`${orientation === 'row' ? 'y' : 'x'} ${position} is outside the image (0..${max - 1}).`);
    }
    const rect = orientation === 'row' ? { x: 0, y: at, width, height: 1 } : { x: at, y: 0, width: 1, height };
    return this.shapeCommand(rectSelection(width, height, rect, { antiAlias: false }), options);
  }

  /** Select › Grow: adds connected pixels within `tolerance` of a selected colour (one undo step). */
  public async growSelection(options: GrowSimilarOptions & SampleOptions = {}): Promise<boolean> {
    const sel = this.state.selection;
    if (!sel?.bounds) return false;
    const pixels = await this.requirePixels(options);
    return this.setSelection(growSelectionMask(pixels, sel, options));
  }

  /** Select › Similar: adds every pixel within `tolerance` of a selected colour (one undo step). */
  public async selectSimilar(options: GrowSimilarOptions & SampleOptions = {}): Promise<boolean> {
    const sel = this.state.selection;
    if (!sel?.bounds) return false;
    const pixels = await this.requirePixels(options);
    return this.setSelection(selectSimilarMask(pixels, sel, options));
  }

  /**
   * Load Selection from a layer's transparency (Ctrl/⌘-click its thumbnail): its alpha in
   * document space, combined by `mode`. Works on pixel, shape, type and smart object layers.
   */
  public selectLayerTransparency(id: string, options: SelectionCommandOptions = {}): boolean {
    const mask = this.layerTransparency(id);
    return this.shapeCommand(mask, options);
  }

  private layerTransparency(id: string): SelectionMask {
    const layer = requireLayer(this.state.layers, id).layer;
    if (!hasSurface(layer)) {
      throw new LayerOperationError(`Layer "${layer.name || id}" has no pixels of its own; only pixel, shape, type and smart object layers do.`);
    }
    const { width, height } = this.naturalSize;
    const out = new Uint8Array(width * height);
    const pixels = this.getLayerPixels(id);
    if (!pixels) return createSelectionMask(width, height, out);
    for (let y = 0; y < pixels.height; y++) {
      const dy = y + pixels.y;
      if (dy < 0 || dy >= height) continue;
      for (let x = 0; x < pixels.width; x++) {
        const dx = x + pixels.x;
        if (dx < 0 || dx >= width) continue;
        out[dy * width + dx] = pixels.data[(y * pixels.width + x) * 4 + 3];
      }
    }
    return createSelectionMask(width, height, out);
  }

  /** Select › Inverse (with nothing selected, selects everything). */
  public invertSelection(): boolean {
    const { width, height } = this.naturalSize;
    const current = this.state.selection ?? createSelectionMask(width, height);
    return this.withRecipeStep({ op: 'invert' }, () => this.setSelection(invertSelectionMask(current)));
  }

  private shapeCommand(mask: SelectionMask, options: SelectionCommandOptions): boolean {
    const feathered = options.feather && options.feather > 0 ? modifySelectionMask(mask, 'feather', options.feather) : mask;
    const shaped = options.invert ? invertSelectionMask(feathered) : feathered;
    return this.setSelection(shaped, options.mode ?? 'replace');
  }

  /** Rectangular marquee in natural image pixels. */
  public selectRect(rect: CropBox, options: SelectionCommandOptions & ShapeSelectionOptions = {}): boolean {
    const { width, height } = this.naturalSize;
    return this.withRecipeStep({ op: 'rect', rect: { ...rect }, ...shapeStepFields(options) }, () => this.shapeCommand(rectSelection(width, height, rect, options), options));
  }

  /** Elliptical marquee inscribed in `rect`. */
  public selectEllipse(rect: CropBox, options: SelectionCommandOptions & ShapeSelectionOptions = {}): boolean {
    const { width, height } = this.naturalSize;
    return this.withRecipeStep({ op: 'ellipse', rect: { ...rect }, ...shapeStepFields(options) }, () => this.shapeCommand(ellipseSelection(width, height, rect, options), options));
  }

  /** Lasso / polygonal lasso. */
  public selectPolygon(points: ImagePoint[], options: SelectionCommandOptions & ShapeSelectionOptions = {}): boolean {
    const { width, height } = this.naturalSize;
    const step: SelectionRecipeStep = { op: 'polygon', points: points.map((p) => ({ x: p.x, y: p.y })), ...shapeStepFields(options) };
    return this.withRecipeStep(step, () => this.shapeCommand(polygonSelection(width, height, points, options), options));
  }

  /**
   * Magnetic Lasso for a given outline: each point snaps to the strongest edge within `width` px
   * and consecutive points (the last back to the first) are joined along the edges. Returns the
   * snapped outline in natural pixels, for {@link selectPolygon}.
   */
  public async snapToEdges(points: ImagePoint[], options: MagneticEdgeOptions & SampleOptions = {}): Promise<ImagePoint[]> {
    const pixels = await this.requirePixels(options);
    return snapPolygonToEdges(pixels, points, options);
  }

  /**
   * Quick Selection: each stroke (the brush's path in natural pixels) grows into the region it is
   * painted on, out to that region's edges, and is combined with the selection by `mode`; with
   * `replace`, the first stroke replaces it and the rest add, as the brush does. All strokes are
   * one undo step. Resolves to the resulting selection.
   */
  public async quickSelect(strokes: ImagePoint[][], options: QuickSelectCommandOptions = {}): Promise<SelectionMask | null> {
    if (!strokes.length || strokes.some((s) => !s.length)) throw new Error('Pass at least one stroke, each with at least one point.');
    const { width, height } = this.naturalSize;
    for (const s of strokes) {
      if (!s.some((p) => p.x >= 0 && p.y >= 0 && p.x < width && p.y < height)) {
        throw new Error(`A stroke lies entirely outside the image (0..${width - 1}, 0..${height - 1}); paint over the area to select.`);
      }
    }
    const pixels = await this.requirePixels({ sample: options.sampleAllLayers === false ? 'active-layer' : 'composite' });
    const mode = options.mode ?? 'replace';
    let sel: SelectionMask | null = this.state.selection ?? null;
    for (let i = 0; i < strokes.length; i++) {
      const m: SelectionMode = mode === 'replace' && i > 0 ? 'add' : mode;
      const job: SelectionJob = {
        op: 'quick',
        stroke: strokes[i],
        size: options.size,
        grow: m === 'add',
        enhanceEdge: options.enhanceEdge,
        selection: m === 'add' && sel?.bounds ? serializeMask(sel) : null,
      };
      const { mask } = await this.runSelectionJob(job, pixels, {
        signal: options.signal,
        onProgress: options.onProgress && ((f, stage) => options.onProgress!((i + f) / strokes.length, stage)),
      });
      sel = combineSelections(sel, mask, m);
    }
    this.setSelection(sel, 'replace');
    return this.state.selection ?? null;
  }

  /**
   * Asks the segmentation provider (which must be set) for `request.target` in the flattened image
   * and returns its results with masks decoded to pixels.
   */
  private async modelSegments(request: Omit<SegmentationRequest, 'image' | 'width' | 'height'>): Promise<DecodedSegmentationResult[]> {
    const provider = this.segmentation!;
    const { width, height } = this.naturalSize;
    const image = await this.toDataURL({ format: 'image/png' });
    const results = await provider.segment({ ...request, image, width, height });
    request.signal?.throwIfAborted();
    const decoded: DecodedSegmentationResult[] = [];
    for (const r of results ?? []) decoded.push({ ...r, mask: r.mask !== undefined ? await this.decodeMaskImage(r.mask) : undefined });
    return decoded;
  }

  /**
   * The model's object for Object Selection: of what it returns, the pieces mostly inside the box
   * (clipped to the box grown by a tenth) or those under the point. `null` when none fits.
   */
  private async modelObject(target: ObjectTarget, signal?: AbortSignal): Promise<SelectionMask | null> {
    const { width, height } = this.naturalSize;
    const decoded = await this.modelSegments(
      'rect' in target
        ? { target: 'the main object inside the box', box: target.rect, maxSegments: 4, signal }
        : { target: 'the object at the point', point: target.point, maxSegments: 4, signal }
    );
    let union: SelectionMask | null = null;
    for (const r of decoded) {
      const one = segmentsToSelection(width, height, [r]);
      if (!one?.bounds) continue;
      if ('rect' in target) {
        const r0 = target.rect;
        const grow = 0.1 * Math.max(r0.width, r0.height);
        const box = rectSelection(width, height, { x: r0.x - grow, y: r0.y - grow, width: r0.width + 2 * grow, height: r0.height + 2 * grow }, { antiAlias: false });
        const inside = combineSelections(one, box, 'intersect');
        if (!inside || selectionArea(inside) < selectionArea(one) * 0.5) continue;
        union = combineSelections(union, inside, 'add');
      } else if (selectionValueAt(one, target.point.x, target.point.y) >= 0.5) {
        union = combineSelections(union, one, 'add');
      }
    }
    return union;
  }

  /**
   * Object Selection: the object inside `target.rect` (natural pixels; what is outside the box is
   * background) or under `target.point`, found by GrabCut (colour models of object and background
   * plus a graph cut along edges), combined with the selection by `mode` as one undo step.
   * Resolves to the resulting selection.
   */
  public async selectObject(target: ObjectTarget, options: SelectObjectCommandOptions = {}): Promise<{ selection: SelectionMask | null; method: 'model' | 'grabcut' }> {
    const { width, height } = this.naturalSize;
    if ('rect' in target) {
      const r = target.rect;
      if (!(r.width > 0 && r.height > 0)) throw new Error('The box needs a positive width and height.');
      if (r.x >= width || r.y >= height || r.x + r.width <= 0 || r.y + r.height <= 0) {
        throw new Error(`The box lies outside the image (0..${width}, 0..${height}); draw it around the object.`);
      }
    } else if (!(target.point.x >= 0 && target.point.y >= 0 && target.point.x < width && target.point.y < height)) {
      throw new Error(`(${target.point.x}, ${target.point.y}) is outside the image (0..${width - 1}, 0..${height - 1}); click on the object.`);
    }
    if (this.segmentation && options.useModel !== false) {
      const found = await this.modelObject(target, options.signal);
      if (found) {
        this.setSelection(found, options.mode ?? 'replace');
        return { selection: this.state.selection ?? null, method: 'model' };
      }
      // Nothing from the model fits the box or point: find it classically instead.
    }
    const pixels = await this.requirePixels({ sample: options.sampleAllLayers === false ? 'active-layer' : 'composite' });
    const { mask: region } = await this.runSelectionJob({ op: 'object', target, enhanceEdge: options.enhanceEdge }, pixels, options);
    this.setSelection(region, options.mode ?? 'replace');
    return { selection: this.state.selection ?? null, method: 'grabcut' };
  }

  /**
   * Select › Focus Area: selects the parts of the image that are in focus (fine detail above the
   * image's noise), fitted to its edges, combined with the selection by `mode` as one undo step.
   * Resolves to the selection and the noise level measured (σ of luminance in levels).
   */
  public async selectFocusArea(options: FocusAreaCommandOptions = {}): Promise<{ selection: SelectionMask | null; noiseLevel: number }> {
    const pixels = await this.requirePixels({ sample: options.sampleAllLayers === false ? 'active-layer' : 'composite' });
    const { mask: selection, noiseLevel = 0 } = await this.runSelectionJob(
      { op: 'focus', options: { range: options.range, noise: options.noise, softness: options.softness } },
      pixels,
      options
    );
    this.setSelection(selection, options.mode ?? 'replace');
    return { selection: this.state.selection ?? null, noiseLevel };
  }

  /**
   * Select › Sky: selects the sky (blue, or bright and grey when overcast; smooth; grown down from
   * the top of the image, with patches seen through gaps), fitted to its edges, combined with the
   * selection by `mode` as one undo step. Resolves to the selection and, when no sky was found
   * (the selection is then unchanged), why.
   */
  public async selectSky(options: SkyCommandOptions = {}): Promise<{ selection: SelectionMask | null; method: 'model' | 'classical'; note?: string }> {
    if (this.segmentation && options.useModel !== false) {
      const { width, height } = this.naturalSize;
      const sky = segmentsToSelection(width, height, await this.modelSegments({ target: 'the sky', signal: options.signal }));
      if (!sky?.bounds) return { selection: this.state.selection ?? null, method: 'model', note: 'The segmentation model found no sky.' };
      this.setSelection(sky, options.mode ?? 'replace');
      return { selection: this.state.selection ?? null, method: 'model' };
    }
    const pixels = await this.requirePixels({ sample: options.sampleAllLayers === false ? 'active-layer' : 'composite' });
    const { mask: selection, reason } = await this.runSelectionJob({ op: 'sky', options: { threshold: options.threshold, softness: options.softness } }, pixels, options);
    if (!selection.bounds) return { selection: this.state.selection ?? null, method: 'classical', note: reason };
    this.setSelection(selection, options.mode ?? 'replace');
    return { selection: this.state.selection ?? null, method: 'classical' };
  }

  /**
   * Supplies the pixels the selection tools sample (natural size RGBA), e.g. decoded in a worker
   * or in a test; `null` goes back to reading the source image. Without a canvas (Node, workers)
   * these are also the Background layer's pixels.
   */
  public setSamplePixels(pixels: PixelBuffer | null): void {
    this.samplePixels = pixels;
    this.samplePixelsOverride = pixels !== null;
  }

  /**
   * The pixels the selection tools sample: the source image at natural size, or with
   * `sampleMerged` the composite of the layers (no crop, rotation or annotations). `null`
   * without pixel access (no DOM, tainted canvas).
   */
  public async getSamplePixels(options: SampleOptions = {}): Promise<PixelBuffer | null> {
    const { width, height } = this.naturalSize;
    let base = options.pixels ?? this.samplePixels;
    if (!base) {
      try {
        const canvas = await this.renderSource();
        const ctx = canvas.getContext('2d');
        const data = ctx?.getImageData?.(0, 0, width, height);
        if (data && data.data && data.data.length >= width * height * 4) {
          base = { width, height, data: data.data };
          this.samplePixels = base;
          this.samplePixelsOverride = false;
        }
      } catch {
        base = null;
      }
    }
    if (!base) return null;
    if (base.width !== width || base.height !== height) {
      if (!this.samplePixelsOverride && !options.pixels) this.samplePixels = null;
      return null;
    }
    const legacy = legacyView(this.stack(), width, height, null).exact;
    if (options.sample === 'active-layer') {
      const layer = this.getActiveLayer();
      if (!layer || layer.type !== 'pixel') {
        throw new LayerOperationError('Sampling the active layer needs an active pixel layer; select one, or sample the composite.');
      }
      const surface = layer.source === 'document' && options.pixels ? surfaceFromPixels(options.pixels, 4) : this.surfaceOf(layer);
      return { width, height, data: readRegion(surface, { x: -layer.offset.x, y: -layer.offset.y, width, height }) };
    }
    if (legacy && !options.sampleMerged) return base;
    this.syncViews();
    if (legacy && !options.pixels) {
      // The old shape: the source through the base adjustments and adjustment layers.
      const copy = { width: base.width, height: base.height, data: new Uint8ClampedArray(base.data as ArrayLike<number>) };
      applyAdjustments(copy as unknown as ImageData, legacyView(this.stack(), width, height, null).adjustments);
      return copy;
    }
    const pixels = options.pixels;
    const sources: CompositorSources = {
      width,
      height,
      surfaceOf: (l) => (l.type === 'pixel' && l.source === 'document' && pixels ? surfaceFromPixels(pixels, 4) : this.surfaceOf(l)),
      version: pixels ? 'pixels' : this.sourceVersion(),
    };
    // Without `sampleMerged`, the pixels as painted: adjustment layers and filters left out.
    const stack = withoutAnnotations(this.state.layers);
    const layers = options.sampleMerged ? stack : pixelsOnly(stack);
    const data = new LayerCompositor().composite(layers, { x: 0, y: 0, width, height }, sources);
    return { width, height, data };
  }

  private async requirePixels(options: SampleOptions): Promise<PixelBuffer> {
    const pixels = await this.getSamplePixels(options);
    if (!pixels) throw new Error('The image pixels are not available (no canvas access); pass `pixels`.');
    return pixels;
  }

  /**
   * Magic wand at `point` (natural image pixels). Resolves to the resulting selection (null when
   * nothing is selected).
   */
  public async magicWand(
    point: ImagePoint,
    options: MagicWandOptions & SelectionCommandOptions & SampleOptions = {}
  ): Promise<SelectionMask | null> {
    const pixels = await this.requirePixels(options);
    const step: SelectionRecipeStep = { op: 'magic-wand', point: { x: point.x, y: point.y }, options: stepOptions(options), ...combineFields(options), ...samplingFields(options) };
    this.withRecipeStep(step, () => this.shapeCommand(magicWand(pixels, point, options), options));
    return this.getSelection();
  }

  /** Select › Color Range with colour samples (`#rrggbb` or `[r, g, b]`, optionally where they were picked). */
  public async selectColorRange(
    samples: ColorRangeSample[],
    options: ColorRangeOptions & SelectionCommandOptions & SampleOptions = {}
  ): Promise<SelectionMask | null> {
    const pixels = await this.requirePixels(options);
    const step: SelectionRecipeStep = { op: 'color-range', samples: JSON.parse(JSON.stringify(samples)), options: stepOptions(options), ...combineFields(options), ...samplingFields(options) };
    this.withRecipeStep(step, () => this.shapeCommand(colorRange(pixels, samples, options), options));
    return this.getSelection();
  }

  /**
   * Select › Color Range with a preset: `reds` … `magentas`, `highlights` / `midtones` /
   * `shadows` (with `falloff` levels, default 20) or `skinTones`. One undo step.
   */
  public async selectColorRangePreset(
    preset: ColorRangePreset,
    options: { falloff?: number } & SelectionCommandOptions & SampleOptions = {}
  ): Promise<SelectionMask | null> {
    const pixels = await this.requirePixels(options);
    const step: SelectionRecipeStep = { op: 'color-range-preset', preset, ...(options.falloff !== undefined ? { falloff: options.falloff } : {}), ...combineFields(options), ...samplingFields(options) };
    this.withRecipeStep(step, () => this.shapeCommand(colorRangePreset(pixels, preset, options), options));
    return this.getSelection();
  }

  /** Select › Modify: grow, shrink, feather, border or smooth by `radius` pixels (one undo step). */
  public modifySelection(op: SelectionModifyOp, radius: number): boolean {
    const sel = this.state.selection;
    if (!sel?.bounds) return false;
    return this.withRecipeStep({ op: 'modify', modify: op, radius }, () => this.setSelection(modifySelectionMask(sel, op, radius)));
  }

  /**
   * Refine Edge: snaps the selection (e.g. a coarse AI mask loaded with `loadSelectionFromImage`)
   * to the image's edges with a guided filter, then smooth / feather / contrast / shift edge.
   */
  public async refineSelection(params: RefineEdgeParams, options: SampleOptions = {}): Promise<boolean> {
    const sel = this.state.selection;
    if (!sel?.bounds) return false;
    const pixels = (params.radius ?? 0) > 0 ? await this.requirePixels(options) : null;
    return this.withRecipeStep({ op: 'refine', params: { ...params }, ...samplingFields(options) }, () => this.setSelection(refineSelectionMask(pixels, sel, params)));
  }

  /**
   * Select and Mask's output: refines the selection with `params`, then puts the result where
   * `output` says, as one undo step:
   * - `selection`: the refined selection;
   * - `layer-mask`: a mask on the layer (`layerId`, default the active one), then deselects;
   * - `new-layer`: a new layer of the layer's selected pixels (Layer via Copy), the source hidden;
   * - `new-layer-with-mask`: a copy of the layer masked by the selection, the source hidden.
   * `decontaminate` (0..100, new-layer outputs only) replaces the old background's colour in the
   * soft edge with the subject's own (see `decontaminateColors`).
   *
   * `edits` are the workspace's strokes, applied first in order (Quick Selection, Brush and
   * Refine Edge Brush; see `RefineEdit`); with them, an empty selection is a valid start.
   * `refineMode: 'object'` asks the segmentation provider for the object in the selection's
   * bounds and refines from its outline, kept to near the selection's edge.
   */
  public async refineSelectionTo(
    params: RefineEdgeParams,
    output: RefineOutput = 'selection',
    options: SampleOptions & {
      layerId?: string;
      decontaminate?: number;
      edits?: RefineEdit[];
      refineMode?: 'color' | 'object';
      /** Refine only inside these rectangles (e.g. `selectionUncertainty().regions`); the rest stays as it was. */
      regions?: CropBox[];
      signal?: AbortSignal;
    } = {}
  ): Promise<RefineOutputResult> {
    const edits = options.edits ?? [];
    const regions = this.checkRegions(options.regions);
    const refineMode = options.refineMode ?? 'color';
    if (!this.state.selection?.bounds && !edits.length) throw new Error('Nothing is selected; select first, or pass edits that paint a selection.');
    if (refineMode === 'object' && !this.segmentation) {
      throw new Error('Object aware refinement needs a segmentation model (setSegmentationProvider); use refineMode color.');
    }
    const amount = Math.min(100, Math.max(0, options.decontaminate ?? 0)) / 100;
    const toDocument = output === 'new-document' || output === 'new-document-with-mask';
    const toLayer = output === 'new-layer' || output === 'new-layer-with-mask' || toDocument;
    if (amount > 0 && !toLayer) throw new Error('Decontaminate colors writes the cleaned colours to a new layer or document: use output new-layer, new-layer-with-mask, new-document or new-document-with-mask.');
    if (toDocument && !this.documentOpener) {
      throw new Error('This editor cannot open new documents (no document opener is set); use output new-layer or new-layer-with-mask instead.');
    }
    let layerId: string | undefined;
    if (output !== 'selection') {
      layerId = options.layerId ?? this.state.activeLayerId ?? undefined;
      if (!layerId) throw new LayerOperationError('No layer given and none is active; pass layerId (see list_layers).');
      const layer = requireLayer(this.state.layers, layerId).layer;
      if (toLayer && layer.type !== 'pixel') throw new LayerOperationError(`Output ${output} needs a pixel layer; "${layerId}" is a ${layer.type} layer.`);
    }
    const needsPixels = (params.radius ?? 0) > 0 || edits.some((e) => e.kind !== 'brush');
    const pixels = needsPixels ? await this.requirePixels(options) : null;
    const { width, height } = this.naturalSize;
    const edited = applyRefineEdits(pixels, this.state.selection ?? null, edits, width, height);
    let sel = edited.selection;
    if (!sel?.bounds) throw new Error('The edits leave nothing selected; paint with mode add first.');
    if (refineMode === 'object') {
      // The model's outline of the object in the selection's box, kept to near the selection, so
      // it corrects the edge without pulling in other objects.
      const b = sel.bounds;
      const found = await this.modelObject({ rect: b }, options.signal);
      if (!found) throw new Error('The segmentation model found no object in the selection; use refineMode color.');
      const near = modifySelectionMask(sel, 'expand', Math.max(4, params.radius ?? 8));
      const clipped = combineSelections(found, near, 'intersect');
      if (!clipped?.bounds) throw new Error('The segmentation model found no object in the selection; use refineMode color.');
      sel = clipped;
    }
    let refined = refineSelectionMask(pixels, sel, params, edited.refineBrush);
    if (regions) {
      // Only inside the regions: elsewhere the selection keeps its coverage (edits included).
      const data = Uint8Array.from(sel.data);
      for (const r of regions) {
        for (let y = r.y; y < r.y + r.height; y++) data.set(refined.data.subarray(y * width + r.x, y * width + r.x + r.width), y * width + r.x);
      }
      refined = createSelectionMask(width, height, data);
    }
    if (!refined.bounds) throw new Error('Refining left nothing selected; use a smaller shiftEdge or contrast.');
    if (toDocument) {
      // This document stays as it is; the new one goes to the host.
      const document = this.documentFromSelection({ layerId, withMask: output === 'new-document-with-mask', selection: refined, decontaminate: amount * 100, radius: params.radius });
      const name = `${requireLayer(this.state.layers, layerId!).layer.name || 'Layer'} ${output === 'new-document' ? 'cutout' : 'masked'}`;
      const documentId = await this.documentOpener!(document, { name, from: 'select-and-mask' });
      return { output, layerId, refineMode, ...(documentId ? { documentId } : {}) };
    }
    return this.asOneStep(() => {
      // A plain colour refine of the selection is a recipe step; edits, regions and the model are not.
      const plain = output === 'selection' && !edits.length && !regions && refineMode === 'color';
      if (plain) this.withRecipeStep({ op: 'refine', params: { ...params }, ...samplingFields(options) }, () => this.setSelection(refined));
      else this.setSelection(refined);
      if (output === 'selection') return { output, refineMode };
      if (output === 'layer-mask') {
        this.addLayerMask(layerId!, 'selection');
        this.setSelection(null);
        return { output, layerId, refineMode };
      }
      let newLayerId: string;
      if (output === 'new-layer') newLayerId = this.layerViaCopy({ layerId });
      else {
        newLayerId = this.duplicateLayer(layerId!);
        this.addLayerMask(newLayerId, 'selection');
        this.state.activeTarget = 'pixels';
      }
      if (amount > 0) this.decontaminateLayer(newLayerId, layerId!, refined, amount, Math.max(4, params.radius ?? 0));
      this.setLayerProperties(layerId!, { visible: false });
      this.setSelection(null);
      return { output, layerId, newLayerId, refineMode };
    });
  }

  /**
   * Decontaminate Colors along the soft edge of `coverage`: the colours are estimated from the
   * source layer (whose background is still there) and written into layer `id`'s RGB, keeping
   * its alpha.
   */
  private decontaminateLayer(id: string, sourceId: string, coverage: SelectionMask, amount: number, radius: number): void {
    const layer = requireLayer(this.state.layers, id).layer;
    const source = requireLayer(this.state.layers, sourceId).layer;
    if (layer.type !== 'pixel' || source.type !== 'pixel' || !coverage.bounds) return;
    const surface = this.decontaminatedSurface(layer, source, coverage, amount, radius);
    const next = mapLayer(this.state.layers, id, (l) => {
      const updated = { ...(l as PixelLayer), surface };
      delete updated.source;
      return updated;
    });
    this.commitLayers(next);
  }

  /** `layer`'s surface with Decontaminate Colors applied along `coverage`'s soft edge, colours read from `source`. */
  private decontaminatedSurface(layer: PixelLayer, source: PixelLayer, coverage: SelectionMask, amount: number, radius: number): TiledSurface {
    const { width, height } = this.naturalSize;
    const pad = Math.ceil(radius * 3);
    const b = coverage.bounds!;
    const x0 = Math.max(0, b.x - pad);
    const y0 = Math.max(0, b.y - pad);
    const box = { x: x0, y: y0, width: Math.min(width, b.x + b.width + pad) - x0, height: Math.min(height, b.y + b.height + pad) - y0 };
    const src = { x: box.x - layer.offset.x, y: box.y - layer.offset.y, width: box.width, height: box.height };
    const surface = this.surfaceOf(layer);
    const rgba = readRegion(surface, src);
    const original = readRegion(this.surfaceOf(source), { x: box.x - source.offset.x, y: box.y - source.offset.y, width: box.width, height: box.height });
    const cov = new Uint8Array(box.width * box.height);
    const all = coverage.data;
    for (let y = 0; y < box.height; y++) cov.set(all.subarray((box.y + y) * width + box.x, (box.y + y) * width + box.x + box.width), y * box.width);
    const cleaned = decontaminateColors(original, cov, box.width, box.height, amount, radius);
    // The new layer's own alpha (Layer via Copy multiplied it by the coverage) stays.
    for (let i = 3; i < cleaned.length; i += 4) cleaned[i] = rgba[i];
    return writeRegion(surface, src, cleaned);
  }

  /**
   * Loads a selection from a mask image (an AI segmentation, a saved mask): a data URL / URL or
   * RGBA pixels, by luminance (white = selected) or a channel. Any size; it is resampled.
   */
  public async loadSelectionFromImage(
    source: string | PixelBuffer,
    options: { channel?: SelectionChannel; invert?: boolean; threshold?: number; mode?: SelectionMode } = {}
  ): Promise<SelectionMask | null> {
    const pixels = await this.decodeMaskImage(source);
    this.setSelection(selectionFromPixels(pixels, options), options.mode ?? 'replace');
    return this.getSelection();
  }

  /**
   * Loads a mask image (a data URL / URL or RGBA pixels, any size, resampled) into a new alpha
   * channel, read like `loadSelectionFromImage`. The selection does not change. One undo step.
   */
  public async loadChannelFromImage(
    source: string | PixelBuffer,
    options: { name?: string; channel?: SelectionChannel; invert?: boolean; threshold?: number } = {}
  ): Promise<AlphaChannel> {
    const mask = selectionFromPixels(await this.decodeMaskImage(source), options);
    const { width, height } = this.naturalSize;
    return this.addChannel(mask.width === width && mask.height === height ? mask : resizeSelection(mask, width, height), options.name);
  }

  /**
   * A full-size greyscale PNG (white = selected / revealed) of the selection, an alpha channel or
   * a layer's painted mask, as a data URL; `invert` swaps black and white, `maxSide` scales it
   * down. Encoded in code, so it works without a canvas. Throws when the source is missing.
   */
  public exportMaskImage(source: MaskImageSource, options: { invert?: boolean; maxSide?: number } = {}): { width: number; height: number; dataUrl: string } {
    let mask: SelectionMask;
    if (source === 'selection') {
      const sel = this.state.selection;
      if (!sel?.bounds) throw new LayerOperationError('Nothing is selected; select first, or export a channel or a layer mask.');
      mask = sel;
    } else if ('channelId' in source) {
      mask = this.requireChannel(source.channelId).mask;
    } else {
      const layer = requireLayer(this.state.layers, source.layerId).layer;
      const coverage = this.layerMaskCoverage(source.layerId);
      if (!coverage) throw new LayerOperationError(`Layer "${layer.name || source.layerId}" has no painted mask to export.`);
      mask = coverage;
    }
    const k = options.maxSide ? Math.min(1, options.maxSide / Math.max(mask.width, mask.height)) : 1;
    if (k < 1) mask = resizeSelection(mask, Math.max(1, Math.round(mask.width * k)), Math.max(1, Math.round(mask.height * k)));
    if (options.invert) mask = invertSelectionMask(mask);
    return { width: mask.width, height: mask.height, dataUrl: pngDataUrl(mask.width, mask.height, mask.data, 1) };
  }

  /** A mask image (data URL / URL, or pixels as they are) as RGBA pixels. */
  private async decodeMaskImage(source: string | PixelBuffer): Promise<PixelBuffer> {
    if (typeof source !== 'string') return source;
    const img = await this.renderer.imageCache.get(source);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = this.renderer.createCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (ctx) ctx.drawImage(img, 0, 0, w, h);
    const data = ctx?.getImageData?.(0, 0, w, h);
    if (!data) throw new Error('The mask image pixels are not available (no canvas access); pass pixels.');
    return { width: w, height: h, data: data.data };
  }

  /**
   * Select › Subject: asks the segmentation provider for the objects matching `target` ("the
   * dog", "the sky") in the flattened image and selects their shapes, combined with the
   * selection by `mode`, as one undo step. Returns what was found (labels and bounds in natural
   * pixels); an empty list leaves the selection as it was. Without a provider, the subject that
   * stands out most is found classically (superpixels, saliency, Otsu, GrabCut): `target` can't
   * choose it, and `method: 'saliency'` and a `note` say so.
   */
  public async selectSubject(
    target = '',
    options: SelectionCommandOptions & {
      maxSegments?: number;
      signal?: AbortSignal;
      /** Called with the outlines found (image pixels; a mask-only result's bounds) before the selection changes, e.g. to trace them with an agent's cursor. */
      beforeApply?: (outlines: ImagePoint[][]) => void | Promise<void>;
      /** Without a model: smoother, less blocky edges (Auto-Enhance). */
      enhanceEdge?: boolean;
      /** Without a model: hears the stages of finding the subject. */
      onProgress?: SelectionProgress;
    } = {}
  ): Promise<{ segments: { label: string; bounds: CropBox | null; score?: number }[]; method: 'model' | 'saliency'; note?: string }> {
    const provider = this.segmentation;
    if (!provider) {
      // No model: the most salient subject, found classically. It can't choose by description.
      const pixels = await this.requirePixels({});
      options.signal?.throwIfAborted();
      const { mask: selection, reason } = await this.runSelectionJob({ op: 'subject', enhanceEdge: options.enhanceEdge }, pixels, options);
      if (selection.bounds) this.shapeCommand(selection, options);
      const unused = target.trim() ? ` "${target.trim()}" was not used to choose it.` : '';
      return {
        segments: selection.bounds ? [{ label: 'subject', bounds: selection.bounds }] : [],
        method: 'saliency',
        note: reason ?? `No segmentation model is set, so the subject that stands out most was selected.${unused}`,
      };
    }
    const description = target.trim();
    if (!description) throw new Error('Describe the subject to select.');
    const { width, height } = this.naturalSize;
    const decoded = await this.modelSegments({ target: description, maxSegments: options.maxSegments, signal: options.signal });
    const segments = decoded.map((r) => {
      const one = segmentsToSelection(width, height, [r]);
      return { label: r.label || description, bounds: one?.bounds ?? null, ...(r.score !== undefined ? { score: r.score } : {}) };
    });
    const mask = segmentsToSelection(width, height, decoded);
    if (mask && options.beforeApply) {
      const outlines = decoded.flatMap((r, i) => {
        const rings = segmentationOutlines(r);
        const b = segments[i]?.bounds;
        return rings.length ? rings : b ? [[{ x: b.x, y: b.y }, { x: b.x + b.width, y: b.y }, { x: b.x + b.width, y: b.y + b.height }, { x: b.x, y: b.y + b.height }]] : [];
      });
      await options.beforeApply(outlines);
      options.signal?.throwIfAborted();
    }
    if (mask) this.shapeCommand(mask, options);
    return { segments: segments.filter((s) => s.bounds), method: 'model' };
  }

  /** Quick Mask view (tints the unselected area). View state: no undo step. */
  public setQuickMask(on: boolean): void {
    this.setSelectionDisplay(on ? 'quickMask' : 'ants');
  }

  /** How the canvas shows the selection (`state.selectionDisplay`). */
  public getSelectionDisplay(): SelectionDisplay {
    return this.state.selectionDisplay ?? (this.state.quickMask ? 'quickMask' : 'ants');
  }

  /**
   * Shows the selection as marching ants, as a Quick Mask tint over the unselected area, or hides
   * it (the selection still applies). View state: no undo step, not saved.
   */
  public setSelectionDisplay(display: SelectionDisplay): void {
    if (display !== 'ants' && display !== 'quickMask' && display !== 'none') {
      throw new Error(`Unknown selection display "${String(display)}". Use ants, quickMask or none.`);
    }
    if (this.getSelectionDisplay() === display) return;
    // Leaving the tint view leaves Quick Mask mode too.
    if (display !== 'quickMask') delete this.state.quickMaskEditing;
    this.state.selectionDisplay = display;
    this.state.quickMask = display === 'quickMask';
    this.notify();
  }

  // --- Mask views ---

  /** The layer mask shown on the canvas, or `null` (see `setMaskView`). */
  public getMaskView(): { layerId: string; mode: MaskViewMode } | null {
    const view = this.state.maskView;
    if (!view) return null;
    const layer = this.getLayer(view.layerId);
    return layer?.mask && !layer.mask.source ? view : null;
  }

  /**
   * Shows a layer's mask on the canvas: `gray` alone in grey (Alt-click the mask thumbnail),
   * `overlay` as a red tint over what it hides (the \ key), `off` back to the image. The layer
   * defaults to the active one. View state: no undo step, not saved. Throws when the layer has
   * no painted mask.
   */
  public setMaskView(mode: MaskViewMode | 'off', layerId?: string): { layerId: string; mode: MaskViewMode } | null {
    if (mode !== 'off' && mode !== 'gray' && mode !== 'overlay') throw new Error(`Unknown mask view "${String(mode)}". Use gray, overlay or off.`);
    if (mode === 'off') {
      if (this.state.maskView) {
        this.state.maskView = null;
        this.notify();
      }
      return null;
    }
    const id = layerId ?? this.state.activeLayerId;
    if (!id) throw new LayerOperationError('No layer given and none is active; pass layerId (see list_layers).');
    const layer = requireLayer(this.state.layers, id).layer;
    if (!layer.mask) throw new LayerOperationError(`Layer "${layer.name || id}" has no mask to show; add one with add_layer_mask.`);
    if (layer.mask.source) throw new LayerOperationError(`Layer "${layer.name || id}" has a depth mask, which is computed, not painted, so it has no mask view.`);
    const cur = this.state.maskView;
    if (cur?.layerId !== id || cur.mode !== mode) {
      this.state.maskView = { layerId: id, mode };
      this.notify();
    }
    return this.state.maskView!;
  }

  // --- Alpha channels ---

  /** The alpha channels (saved selections), in panel order. */
  public getChannels(): readonly AlphaChannel[] {
    return this.state.channels ?? [];
  }

  public getChannel(id: string): AlphaChannel | null {
    return this.state.channels?.find((c) => c.id === id) ?? null;
  }

  private requireChannel(id: string): AlphaChannel {
    const channel = this.getChannel(id);
    if (!channel) {
      const ids = this.getChannels().map((c) => `${c.id} (${c.name})`);
      throw new LayerOperationError(`There is no alpha channel "${id}"; the channels are ${ids.join(', ') || 'none (save a selection first)'}.`);
    }
    return channel;
  }

  private setChannels(next: AlphaChannel[], commitToHistory = true): void {
    if (commitToHistory) this.recordHistory();
    if (next.length) this.state.channels = next;
    else delete this.state.channels;
    this.notify();
  }

  private newChannelId(): string {
    const ids = new Set(this.getChannels().map((c) => c.id));
    let n = this.getChannels().length + 1;
    while (ids.has(`ch_${n}`)) n++;
    return `ch_${n}`;
  }

  /**
   * Select › Save Selection: a new alpha channel (`name`, default "Alpha n") holding the
   * selection, or with `channelId` the selection combined into that channel by `mode` (replace,
   * add, subtract, intersect). One undo step. Throws without a selection.
   */
  public saveSelection(options: { channelId?: string; name?: string; mode?: SelectionMode } = {}): AlphaChannel {
    const sel = this.state.selection;
    if (!sel?.bounds) throw new LayerOperationError('Nothing is selected; select first, then save the selection to a channel.');
    const { width, height } = this.naturalSize;
    const sized = sel.width === width && sel.height === height ? sel : resizeSelection(sel, width, height);
    const channels = [...this.getChannels()];
    if (options.channelId !== undefined) {
      const existing = this.requireChannel(options.channelId);
      const mask = combineSelections(existing.mask.bounds ? existing.mask : null, sized, options.mode ?? 'replace') ?? createSelectionMask(width, height);
      const next = { ...existing, mask, ...(options.name?.trim() ? { name: options.name.trim() } : {}) };
      this.setChannels(channels.map((c) => (c.id === existing.id ? next : c)));
      return next;
    }
    return this.addChannel(sized, options.name);
  }

  /** Appends a new channel holding `mask` (canvas-sized) as one undo step. */
  private addChannel(mask: SelectionMask, name?: string): AlphaChannel {
    const channels = this.getChannels();
    const channel: AlphaChannel = {
      id: this.newChannelId(),
      name: name?.trim() || `Alpha ${channels.length + 1}`,
      mask,
      color: DEFAULT_CHANNEL_COLOR,
      opacity: 0.5,
      indicates: 'masked',
      visible: false,
    };
    this.setChannels([...channels, channel]);
    return channel;
  }

  /**
   * Select › Load Selection from an alpha channel (inverted with `invert`), combined with the
   * selection by `mode`. One undo step.
   */
  public loadSelectionFromChannel(id: string, options: { mode?: SelectionMode; invert?: boolean } = {}): boolean {
    const channel = this.requireChannel(id);
    const mask = options.invert ? invertSelectionMask(channel.mask) : channel.mask;
    return this.setSelection(mask.bounds ? mask : null, options.mode ?? 'replace');
  }

  /** Changes a channel's name, overlay colour, opacity, what it indicates or visibility (one undo step). */
  public setChannelProperties(id: string, props: Partial<Pick<AlphaChannel, 'name' | 'color' | 'opacity' | 'indicates' | 'visible'>>): AlphaChannel {
    const channel = this.requireChannel(id);
    if (props.name !== undefined && !props.name.trim()) throw new LayerOperationError('A channel name cannot be empty.');
    if (props.color !== undefined && !/^#[0-9a-f]{6}$/i.test(props.color)) throw new LayerOperationError('color must be #rrggbb.');
    if (props.opacity !== undefined && !(props.opacity >= 0 && props.opacity <= 1)) throw new LayerOperationError('opacity must be from 0 to 1.');
    if (props.indicates !== undefined && props.indicates !== 'masked' && props.indicates !== 'selected') throw new LayerOperationError('indicates must be masked or selected.');
    const next: AlphaChannel = {
      ...channel,
      ...(props.name !== undefined ? { name: props.name.trim() } : {}),
      ...(props.color !== undefined ? { color: props.color.toLowerCase() } : {}),
      ...(props.opacity !== undefined ? { opacity: props.opacity } : {}),
      ...(props.indicates !== undefined ? { indicates: props.indicates } : {}),
      ...(props.visible !== undefined ? { visible: props.visible } : {}),
    };
    this.setChannels(this.getChannels().map((c) => (c.id === id ? next : c)));
    return next;
  }

  /** Deletes an alpha channel (one undo step). */
  public deleteChannel(id: string): void {
    this.requireChannel(id);
    this.setChannels(this.getChannels().filter((c) => c.id !== id));
  }

  /** Duplicates an alpha channel just after it (one undo step). Returns the copy. */
  public duplicateChannel(id: string, name?: string): AlphaChannel {
    const channel = this.requireChannel(id);
    const copy: AlphaChannel = { ...channel, id: this.newChannelId(), name: name?.trim() || `${channel.name} copy` };
    const channels = [...this.getChannels()];
    channels.splice(channels.findIndex((c) => c.id === id) + 1, 0, copy);
    this.setChannels(channels);
    return copy;
  }

  /** Channel summaries (no pixels) for panels and agents. */
  public describeChannels() {
    return this.getChannels().map(describeChannel);
  }

  // --- Quick Mask mode ---

  /** Whether Quick Mask mode is on (painting edits the selection). */
  public get quickMaskEditing(): boolean {
    return Boolean(this.state.quickMaskEditing);
  }

  /**
   * Quick Mask mode (Q): on, the selection shows as a tint and painting, fills and strokes that
   * name no layer edit the selection itself (white selects, black deselects, grey partly);
   * off, it shows as marching ants again. View state: no undo step (the edits are).
   */
  public setQuickMaskMode(on: boolean): void {
    if (this.quickMaskEditing === on) return;
    if (on) this.state.quickMaskEditing = true;
    else delete this.state.quickMaskEditing;
    this.setSelectionDisplay(on ? 'quickMask' : 'ants');
    this.notify();
  }

  /** The selection as a 1-channel surface to paint in Quick Mask mode. */
  private quickMaskSurface(): TiledSurface {
    const { width, height } = this.naturalSize;
    const sel = this.state.selection;
    if (!sel?.bounds) return emptySurface(1, 0);
    return (sel.width === width && sel.height === height ? sel : resizeSelection(sel, width, height)).surface;
  }

  /** The selection a painted Quick Mask surface stands for (it shares the surface's tiles). */
  private selectionFromSurface(surface: TiledSurface): SelectionMask | null {
    const { width, height } = this.naturalSize;
    return normalizeSelection(selectionFromTiles(width, height, surface));
  }

  // --- Layer masks ---

  private maskFromSelection(sel: SelectionMask, props: LayerMaskProps = {}): RasterMask {
    const { width, height } = this.naturalSize;
    const sized = sel.width === width && sel.height === height ? sel : resizeSelection(sel, width, height);
    const mask: RasterMask = { surface: sized.surface, defaultValue: 0 };
    return withMaskProps(mask, props);
  }

  /**
   * Adds the selection as the layer's mask (Reveal Selection), replacing any mask, as one undo
   * step. Without a selection, returns false.
   */
  public applySelectionAsLayerMask(layerId: string, props: LayerMaskProps = {}): boolean {
    const sel = this.state.selection;
    if (!sel?.bounds || !this.getAdjustmentLayer(layerId)) return false;
    return this.setLayerMask(layerId, this.maskFromSelection(sel, props));
  }

  private setLayerMask(layerId: string, mask: RasterMask | null, commitToHistory = true): boolean {
    const loc = findLayer(this.state.layers, layerId);
    if (!loc) return false;
    if (commitToHistory) this.recordHistory();
    this.state.layers = mapLayer(this.state.layers, layerId, (l) => {
      const next = { ...l } as ImageLayer;
      if (mask) next.mask = mask;
      else delete next.mask;
      return next;
    });
    if (!mask && this.state.activeLayerId === layerId) this.state.activeTarget = 'pixels';
    this.notify();
    return true;
  }

  /** Sets (from a selection-shaped mask) or removes (`null`) a layer's mask as one undo step. */
  public setAdjustmentLayerMask(layerId: string, mask: SelectionMask | null, props: LayerMaskProps = {}): boolean {
    if (!this.getAdjustmentLayer(layerId)) return false;
    return this.setLayerMask(layerId, mask ? this.maskFromSelection(mask, props) : null);
  }

  /** Changes a layer mask's density (0..1), feather (px) or enabled flag; the mask pixels are kept. */
  public setAdjustmentLayerMaskProps(layerId: string, props: LayerMaskProps, commitToHistory = true): boolean {
    const layer = this.getLayer(layerId);
    if (!layer || layer.type !== 'adjustment' || !layer.mask) return false;
    return this.setLayerMask(layerId, withMaskProps(layer.mask, props), commitToHistory);
  }

  /**
   * Load Selection from a layer mask (its pixels; density and feather are not applied), inverted
   * with `invert`. False without a painted mask (a depth mask is computed, not painted).
   */
  public selectionFromLayerMask(layerId: string, mode: SelectionMode = 'replace', invert = false): boolean {
    const sel = this.layerMaskCoverage(layerId);
    if (!sel) return false;
    return this.setSelection(invert ? invertSelectionMask(sel) : sel, mode);
  }

  /**
   * A measured report on a mask's edge (`inspect_mask_edge`): the selection (default), a layer's
   * painted mask or its vector mask (its path, without density or feather). Halo and alignment are
   * measured against the layer's own pixels for a pixel layer's masks, else the composite.
   * Read-only. Throws for an empty selection or a layer without that mask.
   */
  public inspectMaskEdge(target: MaskEdgeTarget = 'selection', options: InspectMaskEdgeOptions & { layerId?: string } = {}): MaskEdgeReport & { target: MaskEdgeTarget; layerId?: string } {
    const { width, height } = this.naturalSize;
    let mask: SelectionMask | null;
    let layer: ImageLayer | undefined;
    if (target === 'selection') {
      mask = this.getSelection();
      if (!mask?.bounds) throw new LayerOperationError('Nothing is selected: make a selection first, or inspect a layer-mask or vector-mask with layerId.');
    } else if (target === 'layer-mask' || target === 'vector-mask') {
      if (!options.layerId) throw new LayerOperationError(`A ${target} needs layerId (see list_layers).`);
      layer = this.getLayer(options.layerId);
      if (!layer) throw new LayerOperationError(`There is no layer "${options.layerId}" (see list_layers).`);
      if (target === 'layer-mask') {
        mask = this.layerMaskCoverage(layer.id);
        if (!mask) throw new LayerOperationError(`Layer "${layer.name || layer.id}" has no painted mask; add one with add_layer_mask, or inspect its vector-mask.`);
      } else {
        this.requireVectorMask(layer.id);
        mask = this.vectorMaskSelection(layer);
      }
      if (!mask.bounds) throw new LayerOperationError(`The ${target} of "${layer.name || layer.id}" hides everything: there is no edge to inspect.`);
    } else {
      throw new LayerOperationError(`Unknown target "${String(target)}". Use selection, layer-mask or vector-mask.`);
    }
    const b = mask.bounds!;
    const x = Math.max(0, b.x - 8);
    const y = Math.max(0, b.y - 8);
    const region = { x, y, width: Math.min(width, b.x + b.width + 8) - x, height: Math.min(height, b.y + b.height + 8) - y };
    const own = layer?.type === 'pixel' ? this.getLayerPixels(layer.id) : null;
    const image = own ?? { ...this.compositePixels(region), x: region.x, y: region.y };
    const report = inspectEdge(mask, image, options);
    return { target, ...(layer ? { layerId: layer.id } : {}), ...report };
  }

  /** Whole-pixel rectangles inside the canvas, or a useful error; undefined stays undefined. */
  private checkRegions(regions: readonly CropBox[] | undefined): CropBox[] | undefined {
    if (regions === undefined) return undefined;
    const { width, height } = this.naturalSize;
    if (!Array.isArray(regions) || !regions.length) throw new Error('regions must be a non-empty list of { x, y, width, height } (e.g. the uncertainRegions bounds); leave it out to refine everywhere.');
    return regions.map((r, i) => {
      const x = Math.max(0, Math.floor(r?.x));
      const y = Math.max(0, Math.floor(r?.y));
      const x1 = Math.min(width, Math.ceil(r?.x + r?.width));
      const y1 = Math.min(height, Math.ceil(r?.y + r?.height));
      if (![x, y, x1, y1].every(Number.isFinite) || x1 <= x || y1 <= y) throw new Error(`regions[${i}] must overlap the image (0..${width} × 0..${height}), got ${JSON.stringify(r)}.`);
      return { x, y, width: x1 - x, height: y1 - y };
    });
  }

  /**
   * Where the selection is unsure of itself: the stretches of its edge with no image edge under
   * them, widened into a band (a trimap's unknown), as a mask and regions with bounds and
   * confidence, least confident first. Measured against the composite. Read-only; an empty
   * selection has none.
   */
  public selectionUncertainty(options: SelectionUncertaintyOptions = {}): SelectionUncertainty {
    const { width, height } = this.naturalSize;
    const sel = this.getSelection();
    if (!sel?.bounds) return findUncertainty(createSelectionMask(width, height), { x: 0, y: 0, width: 0, height: 0, data: new Uint8ClampedArray(0) }, options);
    const b = sel.bounds;
    const m = Math.max(8, Math.ceil(options.band ?? Math.max(2, Math.min(width, height) / 200)) + 4);
    const x = Math.max(0, b.x - m);
    const y = Math.max(0, b.y - m);
    const region = { x, y, width: Math.min(width, b.x + b.width + m) - x, height: Math.min(height, b.y + b.height + m) - y };
    return findUncertainty(sel, { ...this.compositePixels(region), x, y }, options);
  }

  /**
   * A selection to compare (`compareSelections`): the current one, the one `steps` undo steps
   * ago, a saved channel, or a layer's painted or vector mask. `null` is nothing selected.
   */
  public selectionFrom(source: SelectionSource): SelectionMask | null {
    const { width, height } = this.naturalSize;
    switch (source?.kind) {
      case 'selection':
        return this.getSelection();
      case 'history': {
        const steps = source.steps ?? 1;
        const depth = this.undoStack.length;
        if (!Number.isInteger(steps) || steps < 1) throw new LayerOperationError(`steps must be a whole number of undo steps back, at least 1; got ${String(source.steps)}.`);
        if (steps > depth) throw new LayerOperationError(`There ${depth === 1 ? 'is 1 undo step' : `are ${depth} undo steps`}; steps must be 1..${depth || 1}${depth ? '' : ' once something has been done'}.`);
        return this.undoStack[depth - steps].selection ?? null;
      }
      case 'channel':
        return this.requireChannel(source.channelId).mask;
      case 'layer-mask': {
        const layer = this.getLayer(source.layerId);
        if (!layer) throw new LayerOperationError(`There is no layer "${source.layerId}" (see list_layers).`);
        const mask = this.layerMaskCoverage(layer.id);
        if (!mask) throw new LayerOperationError(`Layer "${layer.name || layer.id}" has no painted mask; add one with add_layer_mask, or compare its vector-mask.`);
        return mask;
      }
      case 'vector-mask': {
        const layer = this.getLayer(source.layerId);
        if (!layer) throw new LayerOperationError(`There is no layer "${source.layerId}" (see list_layers).`);
        this.requireVectorMask(layer.id);
        return this.vectorMaskSelection(layer);
      }
      default:
        throw new LayerOperationError(`Unknown selection source ${JSON.stringify(source)}. Use selection, history, channel, layer-mask or vector-mask.`);
    }
  }

  /**
   * What changed from selection `a` (default: before the last undo step) to `b` (default: the
   * current selection): added and removed area with their largest pieces, IoU and the coverage
   * change. With `show` (default true) the canvas tints added area green and removed red until the
   * selection next changes (view state, no undo step). Read-only otherwise.
   */
  public compareSelections(
    a: SelectionSource = { kind: 'history', steps: 1 },
    b: SelectionSource = { kind: 'selection' },
    options: CompareSelectionsOptions & { show?: boolean } = {}
  ): SelectionDiff {
    const { width, height } = this.naturalSize;
    const ma = this.selectionFrom(a);
    const mb = this.selectionFrom(b);
    const { addedMask, removedMask, ...diff } = compareSelectionMasks(ma, mb, width, height, options);
    if (options.show !== false) {
      this.state.selectionDiff = diff.identical ? null : { added: addedMask, removed: removedMask, selection: this.state.selection ?? null };
      this.notify();
    }
    return diff;
  }

  /** Hides the `compareSelections` overlay. */
  public clearSelectionDiff(): void {
    if (!this.state.selectionDiff) return;
    this.state.selectionDiff = null;
    this.notify();
  }

  /** A layer's painted mask over the canvas as a selection mask; null without one (or for a depth mask). */
  private layerMaskCoverage(layerId: string): SelectionMask | null {
    const layer = this.getLayer(layerId);
    if (!layer?.mask || layer.mask.source) return null;
    const { width, height } = this.naturalSize;
    const ox = layer.type === 'pixel' ? layer.offset.x : 0;
    const oy = layer.type === 'pixel' ? layer.offset.y : 0;
    const data = readRegion(layer.mask.surface, { x: -ox, y: -oy, width, height });
    return createSelectionMask(width, height, new Uint8Array(data.buffer, data.byteOffset, data.length));
  }

  // --- Histogram ---

  /**
   * Histogram of the last rendered preview (after adjustments and layers, before annotations),
   * or `null` before the first render or without canvas pixel access.
   */
  public getHistogram(): ImageHistogram | null {
    return this.renderer.previewHistogram;
  }

  /** Calls `listener` now and whenever a render produces a new preview histogram. */
  public subscribeHistogram(listener: (histogram: ImageHistogram | null) => void): () => void {
    this.histogramListeners.add(listener);
    listener(this.renderer.previewHistogram);
    return () => {
      this.histogramListeners.delete(listener);
    };
  }

  // --- Depth Masking (Gleamforge) ---

  /** Sets the depth mask (a parametric mask on the active pixel layer, or the Background) as one undo step. */
  public setDepthMask(partial: Partial<DepthMaskOptions>): void {
    this.recordHistory();
    this.syncViews();
    const target = this.developLayer();
    if (target) {
      const merged: DepthMaskOptions = { ...this.state.depthMask, ...partial };
      merged.depthRange = [...merged.depthRange] as [number, number];
      this.state.layers = mapLayer(this.state.layers, target.id, (l) => {
        const next = { ...l } as PixelLayer;
        if (isDefaultDepthMask(merged)) {
          if (next.mask?.source) delete next.mask;
        } else next.mask = depthRasterMask(merged);
        return next;
      });
    }
    this.notify();
  }

  public resetDepthMask(): void {
    this.recordHistory();
    const target = this.developLayer();
    if (target?.mask?.source) {
      this.state.layers = mapLayer(this.state.layers, target.id, (l) => {
        const next = { ...l } as PixelLayer;
        delete next.mask;
        return next;
      });
    }
    this.notify();
  }

  // --- Annotations & Layers ---

  /** The layer showing annotation `id`: an annotation layer, or a shape layer migrated from it. */
  private annotationLayer(id: string): AnnotationLayer | ShapeLayer | TypeLayer | undefined {
    return flattenLayers(this.state.layers).find((l): l is AnnotationLayer | ShapeLayer | TypeLayer => (l.type === 'annotation' || l.type === 'shape' || l.type === 'type') && annotationOfLayer(l)?.id === id);
  }

  /** What migrating an annotation needs: the canvas size, patterns and the text shaper. */
  private annotationEnv(): ShapeEnv & TextEnv {
    return { ...this.shapeEnv(), ...this.textEnv() };
  }

  /**
   * Adds an annotation as its own layer (top of the stack unless `aboveId` is given). Pen,
   * rectangle, ellipse, line and arrow annotations become shape layers that remember the
   * annotation (so `annotations` and `updateAnnotation` keep working); text and images stay
   * annotation layers.
   */
  public addAnnotation(annotation: CreateAnnotationPayload, placement: AnnotationPlacement = {}): string {
    this.recordHistory();
    const id = `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const fullAnnotation = { ...annotation, id } as Annotation;
    const layer = annotationLayerFor(fullAnnotation, this.annotationEnv());
    const loc = placement.aboveId ? findLayer(this.state.layers, placement.aboveId) : null;
    this.state.layers = loc
      ? insertLayer(this.state.layers, layer, loc.parent?.id ?? null, loc.index + 1)
      : insertLayer(this.state.layers, layer, null);
    this.state.selectedAnnotationId = id;
    this.notify();
    return id;
  }

  public updateAnnotation(id: string, partial: Partial<Annotation>, commitToHistory = true): void {
    if (commitToHistory) {
      this.recordHistory();
    }
    const layer = this.annotationLayer(id);
    const current = layer ? annotationOfLayer(layer) : null;
    if (layer && current) {
      const annotation = { ...current, ...partial, id } as Annotation;
      const name = layer.name === annotationLayerName(current) ? annotationLayerName(annotation) : layer.name;
      this.state.layers = mapLayer(this.state.layers, layer.id, () => this.layerForAnnotation(layer, annotation, name));
    }
    this.notify();
  }

  /** `layer` (an annotation, or a shape or type layer migrated from one) showing `annotation` instead, keeping its other properties. */
  private layerForAnnotation(layer: AnnotationLayer | ShapeLayer | TypeLayer, annotation: Annotation, name: string): ImageLayer {
    const fresh = annotationLayerFor(annotation, this.annotationEnv());
    const keep: Partial<ImageLayer> = { id: layer.id, visible: layer.visible, opacity: layer.opacity };
    for (const k of ['clipped', 'mask', 'locks', 'effects', 'additiveMix'] as const) if (layer[k] !== undefined) (keep as Record<string, unknown>)[k] = layer[k];
    if (fresh.type !== 'annotation' && layer.type !== 'annotation' && layer.fillOpacity !== undefined) (keep as { fillOpacity?: number }).fillOpacity = layer.fillOpacity;
    // An annotation layer's own blend (set on the layer) wins over the annotation's.
    const blend = fresh.type === 'annotation' ? (layer.type === 'annotation' ? layer.blend : 'normal') : layer.type === 'annotation' && layer.blend !== 'normal' ? layer.blend : fresh.blend;
    return { ...fresh, ...keep, name, blend } as ImageLayer;
  }

  public removeAnnotation(id: string): void {
    this.recordHistory();
    const layer = this.annotationLayer(id);
    if (layer) this.state.layers = mapLayer(this.state.layers, layer.id, () => null);
    if (this.state.selectedAnnotationId === id) {
      this.state.selectedAnnotationId = null;
    }
    this.notify();
  }

  /** Deletes every annotation layer and every shape layer that still is the annotation it was migrated from. */
  public clearAnnotations(): void {
    this.recordHistory();
    let layers = this.state.layers;
    for (const l of flattenLayers(layers)) if (l.type === 'annotation' || ((l.type === 'shape' || l.type === 'type') && l.annotation)) layers = mapLayer(layers, l.id, () => null);
    this.state.layers = layers;
    this.state.selectedAnnotationId = null;
    this.notify();
  }

  public selectAnnotation(id: string | null): void {
    this.state.selectedAnnotationId = id;
    this.notify();
  }

  // --- Zoom & Pan ---

  public setZoom(zoom: number): void {
    this.state.zoom = Math.max(0.1, Math.min(10, zoom));
    this.notify();
  }

  public zoomIn(factor = 1.2): void {
    this.setZoom(this.state.zoom * factor);
  }

  public zoomOut(factor = 1.2): void {
    this.setZoom(this.state.zoom / factor);
  }

  public resetZoom(): void {
    this.state.zoom = 1;
    this.state.pan = { x: 0, y: 0 };
    this.notify();
  }

  public setPan(pan: ImagePoint): void {
    this.state.pan = pan;
    this.notify();
  }

  public setComparing(comparing: boolean): void {
    if (this.state.isOriginalCompared === comparing) return;
    this.state.isOriginalCompared = comparing;
    this.notify();
  }

  public setFit(fit: ImageEditorFit): void {
    if (this.state.fit === fit) return;
    this.state.fit = fit;
    this.notify();
  }

  // --- Rendering & Export ---

  private blankSource: HTMLCanvasElement | null = null;

  /**
   * What the renderer draws from: the source image, or, for a document without one (an opened
   * PSD, a v3 document loaded on its own), a transparent canvas of the document size, since every
   * pixel then comes from the layers. `null` when there is nothing to draw.
   */
  private drawSource(): CanvasImageSource | string | null {
    const source = this.imageElement || this.state.sourceUrl;
    if (source) return source;
    if (!this.isSourceless()) return null;
    const { width, height } = this.naturalSize;
    if (!this.blankSource || this.blankSource.width !== width || this.blankSource.height !== height) {
      this.blankSource = this.renderer.createCanvas(width, height);
    }
    return this.blankSource;
  }

  /**
   * Where the Clone Stamp or Healing Brush samples for a brush at `cursor` (document pixels), or
   * `null` when neither tool is active or no source is set: the cursor plus the aligned offset
   * once a stroke has fixed it, else the source point itself (where the next stroke starts
   * sampling). The editors draw it as the clone source marker.
   */
  public cloneSourceMarker(cursor: { x: number; y: number } | null = null): { x: number; y: number } | null {
    const s = this.state;
    if (s.activeTool !== 'clone' && s.activeTool !== 'heal') return null;
    const cs = s.paint.cloneSource;
    if (!cs) return null;
    if (cursor && cs.offset && s.paint.retouch.aligned) {
      const [x, y] = cloneSamplePoint(s.paint.cloneTransform, cs, { x: cs.x - cs.offset.x, y: cs.y - cs.offset.y }, cursor.x, cursor.y);
      return { x, y };
    }
    return { x: cs.x, y: cs.y };
  }

  public async render(targetCanvas: HTMLCanvasElement, options?: RenderOptions): Promise<void> {
    const source = this.drawSource();
    if (!source) return;
    this.syncViews();
    const dirty = this.pendingDirty;
    this.pendingDirty = [];
    try {
      await this.renderer.renderToCanvas(targetCanvas, source, this.state, {
        ...options,
        // The clone source follows the brush cursor (both editors pass it).
        cloneSourceMarker: options?.cloneSourceMarker !== undefined ? options.cloneSourceMarker : options?.brushCursor ? this.cloneSourceMarker(options.brushCursor) : null,
        // The Wire / Scratch tool shows its path, and its cursor is the corridor's width.
        ...(this.state.activeTool === 'wire'
          ? {
              wirePath: options?.wirePath !== undefined ? options.wirePath : this.wirePath.length ? { points: this.wirePath, width: this.wireOptions.width } : null,
              brushCursor: options?.brushCursor ? { ...options.brushCursor, diameter: this.wireOptions.width * 2 } : null,
            }
          : {}),
        dirty: dirty === 'all' ? undefined : dirty,
        checkpointLayerId: this.state.activeLayerId,
      });
    } catch {
      // In non-DOM or test mock environments without image loading, safely ignore
    }
  }

  public async renderExport(options?: ExportOptions): Promise<HTMLCanvasElement> {
    const source = this.drawSource();
    if (!source) {
      return this.renderer.createCanvas(1, 1);
    }
    this.syncViews();
    if (options?.layerIds) {
      const keep = new Set(options.layerIds);
      const layers = flattenLayers(this.state.layers).filter((l) => keep.has(l.id));
      return this.renderer.renderExport(source, { ...this.state, layers }, options);
    }
    return this.renderer.renderExport(source, this.state, options);
  }

  /**
   * Renders the edited image (adjustments, layers and, by default, annotations) in the
   * source image's own orientation and frame, ignoring crop, rotation and flips, so it lines
   * up with natural-pixel coordinates (selections, `select_region`). `scale` ≤ 1 shrinks it.
   * Returns `null` when no image is loaded.
   */
  public async renderSourceView(options: { scale?: number; includeAnnotations?: boolean } = {}): Promise<HTMLCanvasElement | null> {
    const source = this.drawSource();
    if (!source) return null;
    this.syncViews();
    const { width, height } = this.state.imageDimensions;
    const k = Math.min(1, Math.max(0, options.scale ?? 1));
    return this.renderer.renderExport(
      source,
      { ...this.state, crop: null, transform: { rotate: 0, flipH: false, flipV: false } },
      {
        width: Math.max(1, Math.round(width * k)),
        height: Math.max(1, Math.round(height * k)),
        includeAnnotations: options.includeAnnotations,
      }
    );
  }

  public async toDataURL(options: ExportOptions = {}): Promise<string> {
    const canvas = await this.renderExport(options);
    const format = options.format || 'image/png';
    const quality = options.quality ?? 0.92;
    const url = canvas.toDataURL(format, quality);
    if (!this.state.colorProfile) return url;
    // A document in another colour space carries its profile in the file.
    const parsed = parseDataUrl(url);
    if (!parsed) return url;
    const bytes = this.withEmbeddedProfile(parsed.bytes, parsed.mime);
    return bytes === parsed.bytes ? url : `data:${parsed.mime};base64,${bytesToBase64(bytes)}`;
  }

  /** PNG or JPEG bytes with the document's ICC profile embedded (other formats unchanged). */
  private withEmbeddedProfile(bytes: Uint8Array, mime: string): Uint8Array {
    const icc = profileBytes(this.state.colorProfile);
    try {
      if (mime === 'image/png') return writePngIcc(bytes, icc, this.getColorProfile().name);
      if (mime === 'image/jpeg') return writeJpegIcc(bytes, icc);
    } catch {
      // Not the expected container (a mocked canvas): leave it.
    }
    return bytes;
  }

  public async toBlob(options: ExportOptions = {}): Promise<Blob> {
    const canvas = await this.renderExport(options);
    const format = options.format || 'image/png';
    const quality = options.quality ?? 0.92;

    const tag = async (blob: Blob): Promise<Blob> => {
      if (!this.state.colorProfile || typeof blob.arrayBuffer !== 'function') return blob;
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const out = this.withEmbeddedProfile(bytes, blob.type || format);
      return out === bytes ? blob : new Blob([out as BlobPart], { type: blob.type || format });
    };
    return new Promise((resolve, reject) => {
      if (canvas.toBlob) {
        canvas.toBlob((blob) => {
          if (blob) tag(blob).then(resolve, reject);
          else reject(new Error('Failed to create Blob from canvas'));
        }, format, quality);
      } else {
        // Fallback for environments lacking canvas.toBlob
        try {
          const dataUrl = canvas.toDataURL(format, quality);
          const parts = dataUrl.split(',');
          const byteStr = atob(parts[1]);
          const ab = new ArrayBuffer(byteStr.length);
          const ia = new Uint8Array(ab);
          for (let i = 0; i < byteStr.length; i++) {
            ia[i] = byteStr.charCodeAt(i);
          }
          tag(new Blob([ab], { type: format })).then(resolve, reject);
        } catch (err) {
          reject(err);
        }
      }
    });
  }

  // --- AI Masking & Transformation Helpers ---

  public async renderMask(options?: { useAnnotations?: boolean; useCrop?: boolean; useSelection?: boolean }): Promise<HTMLCanvasElement> {
    this.syncViews();
    return this.renderer.renderMask(this.state, options);
  }

  public async toMaskDataURL(options?: { useAnnotations?: boolean; useCrop?: boolean; useSelection?: boolean }): Promise<string> {
    const canvas = await this.renderMask(options);
    return canvas.toDataURL('image/png');
  }

  /**
   * Renders the current source image at natural size with no crop, rotation, flip,
   * adjustments or annotations. This is the image that `toMaskDataURL()` is aligned with
   * and the space that `applyInpaintedImage` / `applyBackgroundRemovedImage` expect back.
   */
  public async renderSource(): Promise<HTMLCanvasElement> {
    const { width, height } = this.state.imageDimensions;
    const canvas = this.renderer.createCanvas(width, height);
    const source = this.imageElement || this.state.sourceUrl;
    const ctx = canvas.getContext('2d');
    if (!ctx || !source) return canvas;
    const img = typeof source === 'string' ? await this.renderer.imageCache.get(source) : source;
    ctx.drawImage(img, 0, 0, width, height);
    return canvas;
  }

  /**
   * The image an AI hook should edit: the source (`toSourceDataURL`) when results replace the
   * Background, or the composite of the layers without annotations, in the source frame, when
   * they go to a new layer or mask (see `applyInpaintedImage`).
   */
  public async toAIInputDataURL(options: AIResultOptions = {}): Promise<string> {
    const target = options.target ?? this.defaultAITarget();
    if (target === 'replace') return this.toSourceDataURL();
    const canvas = await this.renderSourceView({ includeAnnotations: false });
    return canvas ? canvas.toDataURL('image/png') : this.toSourceDataURL();
  }

  public async toSourceDataURL(options: Pick<ExportOptions, 'format' | 'quality'> = {}): Promise<string> {
    const canvas = await this.renderSource();
    return canvas.toDataURL(options.format || 'image/png', options.quality ?? 0.92);
  }

  /**
   * Whether AI results go to layers: the document has more than one pixel layer or group (adjustment
   * and annotation layers are edits of the image, not images of their own).
   */
  /** `new-layer` in multi-layer documents and documents without a source image, else `replace`. */
  private defaultAITarget(): 'new-layer' | 'replace' {
    return this.isMultiLayer || this.isSourceless() ? 'new-layer' : 'replace';
  }

  /** No source image, and no layer reading one (an opened PSD): the layers are the whole document. */
  private isSourceless(): boolean {
    if (this.imageElement || this.state.sourceUrl || !this.state.layers.length) return false;
    return !flattenLayers(this.state.layers).some((l) => l.type === 'pixel' && l.source === 'document');
  }

  public get isMultiLayer(): boolean {
    return flattenLayers(this.state.layers).filter((l) => l.type === 'pixel' || l.type === 'group').length > 1;
  }

  /**
   * Applies an inpainted result (natural image space, see `toSourceDataURL`) as ONE undoable step.
   * In a document with several layers (see `isMultiLayer`), or with `target: 'new-layer'`, the
   * result goes to a new pixel layer above the active layer, limited to the selection. Otherwise
   * (`target: 'replace'`, the single-layer default) it replaces the Background's pixels and clears
   * the mask annotations, as before. Resolves to the new layer's id in new-layer mode.
   */
  public async applyInpaintedImage(newDataUrl: string, options: AIResultOptions = {}): Promise<string | void> {
    if ((options.target ?? this.defaultAITarget()) === 'replace') {
      await this.replaceSource(newDataUrl, true);
      return;
    }
    const sel = this.state.selection?.bounds ? this.state.selection : null;
    return this.addPixelLayer({ name: 'Inpaint', pixels: await this.clippedResult(newDataUrl, sel) });
  }

  /** An AI result decoded and resampled to the image, with its alpha limited to `sel` when given. */
  private async clippedResult(dataUrl: string, sel: SelectionMask | null): Promise<PixelBuffer> {
    const { width, height } = this.naturalSize;
    let px = await this.decodeImage(dataUrl);
    if (px.width !== width || px.height !== height) px = resizePixels(px, width, height);
    const data = new Uint8ClampedArray(px.data as ArrayLike<number>);
    if (sel) for (let p = 0, i = 3; p < width * height; p++, i += 4) data[i] = Math.round((data[i] * sel.data[p]) / 255);
    return { width, height, data };
  }

  /**
   * Edit › Generative Fill: sends the composite of the layers, the selection as a mask and
   * `prompt` to the generative fill provider (which must be set), and puts what it paints on a
   * new pixel layer above the active one, limited to the selection as it was when the call began.
   * One undo step; `signal` cancels it with nothing changed. Resolves to the new layer's id, the
   * filled bounds and the provider's name.
   */
  public async generativeFill(prompt: string, options: { signal?: AbortSignal } = {}): Promise<{ layerId: string; bounds: CropBox; provider?: string }> {
    const provider = this.generativeFillModel;
    if (!provider) throw new LayerOperationError('Generative Fill needs a generative fill model, and the host has not set one. To remove something, use Content-Aware Fill instead.');
    const text = typeof prompt === 'string' ? prompt.trim() : '';
    if (!text) throw new LayerOperationError('Describe what to paint into the selection (the prompt is empty).');
    const sel = this.state.selection?.bounds ? this.state.selection : null;
    if (!sel?.bounds) throw new LayerOperationError('Nothing is selected: select the area to fill first (select_rect, select_object, select_subject…).');
    const bounds = { ...sel.bounds };
    const { width, height } = this.naturalSize;
    const image = await this.toAIInputDataURL({ target: 'new-layer' });
    const mask = pngDataUrl(sel.width, sel.height, sel.data, 1);
    options.signal?.throwIfAborted();
    const result = await provider.fill({ prompt: text, image, mask, bounds, width, height, signal: options.signal });
    options.signal?.throwIfAborted();
    if (typeof result !== 'string' || !result.trim()) throw new LayerOperationError(`${provider.name ?? 'The generative fill model'} returned no image.`);
    const pixels = await this.clippedResult(result, sel);
    options.signal?.throwIfAborted();
    const layerId = this.addPixelLayer({ name: text.length > 40 ? `${text.slice(0, 39)}…` : text, pixels });
    return { layerId, bounds, ...(provider.name ? { provider: provider.name } : {}) };
  }

  /**
   * Applies a background-removed result as ONE undoable step. In a document with several layers
   * (or with `target: 'new-layer'`) the result's alpha becomes the mask of the active pixel layer
   * (or the Background), replacing its mask. Otherwise (`target: 'replace'`, the single-layer
   * default) it replaces the Background's pixels; crop and annotations are kept (rescaled if the
   * new image has different dimensions). Resolves to the masked layer's id in mask mode.
   */
  public async applyBackgroundRemovedImage(newDataUrl: string, options: AIResultOptions = {}): Promise<string | void> {
    if ((options.target ?? this.defaultAITarget()) === 'replace') {
      await this.replaceSource(newDataUrl, false);
      return;
    }
    const target = this.developLayer();
    if (!target) throw new LayerOperationError('There is no pixel layer to mask.');
    requireUnlocked(target, 'all', 'mask it');
    const { width, height } = this.naturalSize;
    let px = await this.decodeImage(newDataUrl);
    if (px.width !== width || px.height !== height) px = resizePixels(px, width, height);
    const alpha = new Uint8ClampedArray(width * height);
    for (let p = 0; p < alpha.length; p++) alpha[p] = (px.data as ArrayLike<number>)[p * 4 + 3];
    let surface = surfaceFromPixels({ width, height, data: alpha }, 1, 0, 0, 0);
    if (target.offset.x || target.offset.y) surface = translateSurface(surface, -target.offset.x, -target.offset.y);
    this.commitLayers(setLayerMaskOp(this.state.layers, target.id, { surface, defaultValue: 0 }));
    return target.id;
  }

  // --- Type layers ---

  private textShaperValue: TextShaper | null | undefined;

  /** The shaper that lays out and draws type layers (`null` when there is none here). */
  public getTextShaper(): TextShaper | null {
    if (this.textShaperValue === undefined) this.textShaperValue = createCanvasTextShaper({ createCanvas: (w, h) => this.renderer.createCanvas(w, h) });
    return this.textShaperValue;
  }

  /** Sets the text shaper (fonts) type layers lay out and draw with; existing layers redraw on their next edit. */
  public setTextShaper(shaper: TextShaper | null): void {
    this.textShaperValue = shaper;
    this.notify();
  }

  /** What type layers lay out and draw with. */
  private textEnv(): TextEnv {
    return { ...this.naturalSize, shaper: this.getTextShaper(), createCanvas: (w, h) => this.renderer.createCanvas(w, h) };
  }

  /** Font families the shaper offers (generic families at least). */
  public listFonts(): string[] {
    return this.getTextShaper()?.families?.() ?? ['sans-serif', 'serif', 'monospace'];
  }

  private typeInfo(id: string): TypeLayerInfo {
    const layer = requireTypeLayer(this.state.layers, id);
    const ranges = <S>(runs: ReadonlyArray<{ length: number; style: S }>) => {
      let at = 0;
      return runs.map((r) => {
        const out = { start: at, end: at + r.length, style: JSON.parse(JSON.stringify(r.style)) as S };
        at += r.length;
        return out;
      });
    };
    const shaper = this.getTextShaper();
    let lines: TypeLayerInfo['lines'] = [];
    let missing = layer.missingFonts ?? [];
    if (shaper) {
      const layout = layoutText(layer, shaper);
      const r = (n: number) => Math.round(n * 1000) / 1000;
      lines = layout.lines.map((l) => ({ start: l.start, end: l.end, baseline: r(l.baseline), width: r(l.width) }));
      if (layer.rendering === 'stored') missing = layout.missingFonts;
    }
    const info: TypeLayerInfo = {
      id: layer.id,
      name: layer.name,
      text: layer.text,
      runs: ranges(layer.runs),
      paragraphs: ranges(layer.paragraphs),
      frame: { ...layer.frame },
      orientation: layer.orientation ?? 'horizontal',
      transform: [...(layer.transform ?? [1, 0, 0, 1, 0, 0])] as unknown as AffineMatrix,
      lines,
      bounds: this.getLayerBounds(id),
      missingFonts: [...missing],
      rendering: layer.rendering === 'stored' ? 'stored' : 'live',
    };
    if (layer.annotation) info.annotationId = layer.annotation.id;
    return info;
  }

  /** A type layer's text, runs, paragraphs, frame, lines and bounds. */
  public getTextLayer(id: string): TypeLayerInfo {
    return this.typeInfo(id);
  }

  /**
   * Adds a type layer (one undo step) and makes it active: point text at `x`, `y`, or paragraph
   * text wrapped in `box`. Refused without a text shaper. Returns its id.
   */
  public addTextLayer(init: TextLayerInit): string {
    const layer = this.layoutTypeLayer(init);
    if (init.opacity !== undefined && !(Number.isFinite(init.opacity) && init.opacity >= 0 && init.opacity <= 1)) throw new LayerOperationError('opacity must be between 0 and 1.');
    if (init.blend !== undefined && !isImageBlendMode(init.blend)) throw new LayerOperationError(`Unknown blend mode "${String(init.blend)}".`);
    if (init.opacity !== undefined) layer.opacity = init.opacity;
    if (init.blend !== undefined) layer.blend = init.blend;
    const next = placeLayer(this.state.layers, layer, this.newLayerPlacement(init));
    this.commitLayers(next, () => {
      this.state.activeLayerId = layer.id;
      this.state.activeTarget = 'pixels';
    });
    return layer.id;
  }

  /**
   * Type Mask (horizontal or vertical): a selection in the shape of `text`, laid out and drawn as
   * `addTextLayer` would place it (font, size, tracking, box, rotation), combined with the current
   * selection by `mode`. Vertical type is laid out as vertical type layers are: columns down from
   * (`x`, `y`), right to left, CJK upright and Latin turned. No layer is added. One undo step. Returns whether anything is selected.
   */
  public selectTextShape(init: TypeMaskInit): boolean {
    const vertical = init.orientation === 'vertical';
    if (init.orientation !== undefined && init.orientation !== 'horizontal' && !vertical) throw new LayerOperationError('orientation must be horizontal or vertical.');
    if (init.feather !== undefined && !(init.feather >= 0 && init.feather <= 1000)) throw new LayerOperationError('feather must be from 0 to 1000 px.');
    const text = normalizeText(init.text);
    if (!text.trim()) throw new LayerOperationError('The text is empty, so there is nothing to select; give some characters.');
    const layer = this.layoutTypeLayer({ ...init, text, orientation: vertical ? 'vertical' : 'horizontal' });
    const { width, height } = this.naturalSize;
    const b = contentBounds(layer.surface);
    const x0 = Math.max(0, b?.x ?? 0);
    const y0 = Math.max(0, b?.y ?? 0);
    const x1 = Math.min(width, b ? b.x + b.width : 0);
    const y1 = Math.min(height, b ? b.y + b.height : 0);
    let mask: SelectionMask;
    if (!b || x1 <= x0 || y1 <= y0) mask = createSelectionMask(width, height);
    else {
      const rect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
      const rgba = readRegion(layer.surface, rect);
      const bytes = new Uint8Array(rect.width * rect.height);
      const hard = init.antiAlias === false;
      for (let i = 0; i < bytes.length; i++) {
        const a = rgba[i * 4 + 3];
        bytes[i] = hard ? (a >= 128 ? 255 : 0) : a;
      }
      mask = selectionFromRegion(width, height, rect, bytes);
    }
    if ((init.feather ?? 0) > 0 && mask.bounds) mask = modifySelectionMask(mask, 'feather', init.feather!);
    return this.setSelection(mask.bounds ? mask : null, init.mode ?? 'replace');
  }

  /** A type layer laid out and drawn from `init` (not added): the shared part of `addTextLayer` and the type masks. */
  private layoutTypeLayer(init: Omit<TextLayerInit, keyof LayerPlacement | 'name' | 'opacity' | 'blend'> & { name?: string }): TypeLayer {
    const text = normalizeText(init.text);
    if (!Number.isFinite(init.x) || !Number.isFinite(init.y)) throw new LayerOperationError('x and y must be numbers (document pixels).');
    const style = patchTextStyle({ ...DEFAULT_TEXT_STYLE, color: this.state.paint.foreground }, (init.style ?? {}) as Record<string, unknown>);
    const paragraph = patchParagraphStyle({}, (init.paragraph ?? {}) as Record<string, unknown>);
    let frame: TypeLayer['frame'] = { kind: 'point' };
    if (init.box) {
      const { width, height } = init.box;
      if (!(Number.isFinite(width) && width >= 1 && Number.isFinite(height) && height >= 1)) throw new LayerOperationError('box.width and box.height must be at least 1 pixel.');
      frame = { kind: 'box', width, height };
    }
    const orientation = init.orientation === undefined ? 'horizontal' : textOrientation(init.orientation);
    if (init.rotation !== undefined && !Number.isFinite(init.rotation)) throw new LayerOperationError('rotation must be a number of degrees.');
    const t: AffineMatrix = [1, 0, 0, 1, init.x, init.y];
    const transform = init.rotation ? multiplyMatrices(t, rotateMatrix(init.rotation, { x: init.x, y: init.y })) : t;
    return createTypeLayer({ text, runs: [{ length: text.length, style }], paragraphs: [{ length: text.length, style: paragraph }], frame, orientation, transform, name: init.name ?? typeLayerName(text) }, this.textEnv());
  }

  /**
   * Replaces text [start, end) (default all of it) with `text`; inserted text takes the style at
   * `start`. One undo step unless `commitToHistory` is false (typing). Returns the layer.
   */
  public setText(id: string, text: string, range: { start?: number; end?: number } = {}, commitToHistory = true): TypeLayerInfo {
    const layer = requireTypeLayer(this.state.layers, id);
    const insert = normalizeText(text);
    const [start, end] = textRange(layer.text, range.start, range.end);
    const { layers } = updateTypeLayer(this.state.layers, id, (l) => replaceTextRange(l, start, end, insert), this.textEnv(), 'edit its text');
    this.commitLayers(layers, undefined, commitToHistory);
    return this.typeInfo(id);
  }

  /** Sets character style fields over [start, end) (default all), one undo step. Returns the layer. */
  public setTextStyle(id: string, style: Partial<TextStyle> & Record<string, unknown>, range: { start?: number; end?: number } = {}, commitToHistory = true): TypeLayerInfo {
    const layer = requireTypeLayer(this.state.layers, id);
    const [start, end] = textRange(layer.text, range.start, range.end);
    if (!Object.keys(style).length) throw new LayerOperationError('Give at least one style field to set.');
    // Validate once before touching the runs.
    patchTextStyle(DEFAULT_TEXT_STYLE, style);
    const { layers } = updateTypeLayer(
      this.state.layers,
      id,
      (l) => {
        if (start === end) {
          // An empty range styles the whole of an empty text (the caret's style).
          if (l.text.length) throw new LayerOperationError('The range is empty; give start < end (or leave both out for the whole text).');
          return { runs: [{ length: 0, style: patchTextStyle(styleAt(l.runs, 0, DEFAULT_TEXT_STYLE), style) }] };
        }
        return { runs: restyleRange(l.runs, start, end, (s) => patchTextStyle(s, style)) as TypeLayer['runs'] };
      },
      this.textEnv(),
      'restyle its text'
    );
    this.commitLayers(layers, undefined, commitToHistory);
    return this.typeInfo(id);
  }

  /** Sets paragraph style fields on every paragraph that [start, end) touches (default all), one undo step. */
  public setParagraphStyle(id: string, style: ParagraphStyle & Record<string, unknown>, range: { start?: number; end?: number } = {}, commitToHistory = true): TypeLayerInfo {
    const layer = requireTypeLayer(this.state.layers, id);
    const [start, end] = textRange(layer.text, range.start, range.end);
    if (!Object.keys(style).length) throw new LayerOperationError('Give at least one paragraph field to set.');
    patchParagraphStyle({}, style);
    const { layers } = updateTypeLayer(
      this.state.layers,
      id,
      (l) => {
        let at = 0;
        const paragraphs = l.paragraphs.map((p) => {
          const a = at;
          at += p.length;
          const touches = (a < end && at > start) || (start === end && start >= a && (start < at || at === l.text.length));
          return touches || !l.text.length ? { length: p.length, style: patchParagraphStyle(p.style, style) } : p;
        });
        return { paragraphs };
      },
      this.textEnv(),
      'restyle its paragraphs'
    );
    this.commitLayers(layers, undefined, commitToHistory);
    return this.typeInfo(id);
  }

  /**
   * Point text ↔ paragraph text: `{ kind: 'box', width, height }` wraps the text in a box (its
   * top-left where the first line's top-left is now), `{ kind: 'point' }` sets it on one line per
   * paragraph. Also resizes a box. One undo step.
   */
  public setTextFrame(id: string, frame: { kind: 'point' } | { kind: 'box'; width: number; height: number }, commitToHistory = true): TypeLayerInfo {
    const layer = requireTypeLayer(this.state.layers, id);
    if (frame.kind === 'box' && !(Number.isFinite(frame.width) && frame.width >= 1 && Number.isFinite(frame.height) && frame.height >= 1)) throw new LayerOperationError('width and height must be at least 1 pixel.');
    if (frame.kind !== 'box' && frame.kind !== 'point') throw new LayerOperationError('kind must be point or box.');
    const shaper = this.getTextShaper();
    const { layers } = updateTypeLayer(
      this.state.layers,
      id,
      (l) => {
        const m = textMatrix(l);
        const shift = (dx: number, dy: number): AffineMatrix => [m[0], m[1], m[2], m[3], m[0] * dx + m[2] * dy + m[4], m[1] * dx + m[3] * dy + m[5]];
        if (frame.kind === 'box' && l.frame.kind === 'box') {
          const resized: Partial<TypeLayer> = { frame: { kind: 'box', width: frame.width, height: frame.height } };
          // Vertical columns start at the box's right edge: keep that edge where it is.
          if (l.orientation === 'vertical' && frame.width !== l.frame.width) resized.transform = shift(l.frame.width - frame.width, 0);
          return resized;
        }
        if (!shaper) throw new LayerOperationError('Changing between point and paragraph text needs a text shaper to measure the text.');
        const layout = layoutText(l, shaper);
        const first = layout.lines[0];
        // Keep the first line where it is: shift the text-space origin.
        let dx: number;
        let dy: number;
        if (l.orientation === 'vertical') {
          // A box's first column starts at its top-right; point text at the top of its centre line.
          const at = !first ? { x: 0, y: 0 } : frame.kind === 'box' ? lineToTextSpace(layout, { x: first.x, y: first.baseline - first.ascent }) : lineToTextSpace(layout, { x: 0, y: first.baseline });
          dx = frame.kind === 'box' ? at.x - frame.width : at.x;
          dy = at.y;
        } else {
          dx = frame.kind === 'box' ? (first ? first.x : 0) : 0;
          dy = frame.kind === 'box' ? (first ? first.baseline - first.ascent : 0) : first ? first.baseline : 0;
        }
        const shifted = shift(dx, dy);
        const nextFrame: TypeLayer['frame'] = frame.kind === 'box' ? { kind: 'box', width: frame.width, height: frame.height } : { kind: 'point' };
        return { frame: nextFrame, transform: shifted };
      },
      this.textEnv(),
      'change its frame'
    );
    this.commitLayers(layers, undefined, commitToHistory);
    return this.typeInfo(id);
  }

  /**
   * Horizontal ↔ vertical type (Type › Orientation): the text, styles, frame and origin stay; the
   * lines become columns running down, stacked right to left, or back. One undo step. Returns the
   * layer.
   */
  public setTextOrientation(id: string, orientation: TextOrientation, commitToHistory = true): TypeLayerInfo {
    const next = textOrientation(orientation);
    const layer = requireTypeLayer(this.state.layers, id);
    if ((layer.orientation ?? 'horizontal') === next) return this.typeInfo(id);
    const { layers } = updateTypeLayer(
      this.state.layers,
      id,
      () => ({ orientation: next === 'vertical' ? 'vertical' : undefined }),
      this.textEnv(),
      'change its orientation'
    );
    this.commitLayers(layers, undefined, commitToHistory);
    return this.typeInfo(id);
  }

  /**
   * Convert to Shape: the text's glyph outlines become a shape layer with the same id, name and
   * layer properties (needs a shaper that gives outlines). The fill is the first run's colour;
   * `warnings` says when other colours were dropped. One undo step.
   */
  public convertTextToShape(id: string): { layerId: string; warnings: string[] } {
    const layer = requireTypeLayer(this.state.layers, id);
    requireUnlocked(layer, 'all', 'convert it');
    const shaper = this.getTextShaper();
    if (!shaper) throw new LayerOperationError('Convert to Shape needs a text shaper that gives glyph outlines; none is set here.');
    const parts = textOutlines(layer, shaper);
    const subpaths = parts.flatMap((p) => bezierToSubpaths(p.path));
    if (!subpaths.length) throw new LayerOperationError('The text draws nothing (it is empty or only spaces), so there is no shape to make.');
    const warnings: string[] = [];
    const colors = new Set(layer.runs.filter((r) => r.length > 0).map((r) => `${r.style.color}/${r.style.opacity ?? 1}`));
    if (colors.size > 1) warnings.push('The text had several colours; the shape takes the first one.');
    const missing = layoutText(layer, shaper).missingFonts;
    if (missing.length) warnings.push(`Missing fonts were drawn with a fallback: ${missing.join(', ')}.`);
    const first = layer.runs.find((r) => r.length > 0)?.style ?? DEFAULT_TEXT_STYLE;
    const fill: ShapePaint = first.opacity !== undefined && first.opacity !== 1 ? { type: 'color', color: first.color, opacity: first.opacity } : { type: 'color', color: first.color };
    const shape = createShapeLayer({ components: [{ op: 'combine', subpaths }], fill, stroke: null, name: layer.name }, this.shapeEnv(), layer.id);
    const keep: Partial<ShapeLayer> = { visible: layer.visible, opacity: layer.opacity, blend: layer.blend };
    for (const k of ['clipped', 'mask', 'locks', 'effects', 'fillOpacity', 'additiveMix'] as const) if (layer[k] !== undefined) (keep as Record<string, unknown>)[k] = layer[k];
    this.commitLayers(mapLayer(this.state.layers, id, () => ({ ...shape, ...keep }) as ShapeLayer));
    return { layerId: id, warnings };
  }

  /** The layout of a type layer (lines, characters, bounds in text space), or `null` without a shaper. */
  public getTextLayout(id: string): TextLayout | null {
    const layer = requireTypeLayer(this.state.layers, id);
    const shaper = this.getTextShaper();
    return shaper ? layoutText(layer, shaper) : null;
  }

  /** The text index nearest a document point (for clicks on a type layer). */
  public textIndexAt(id: string, point: ImagePoint): number {
    const layer = requireTypeLayer(this.state.layers, id);
    const layout = this.getTextLayout(id);
    return layout ? textIndexAt(layout, toTextSpace(layer, point)) : layer.text.length;
  }

  /** The caret at text index `index` as a document-space segment (top to bottom), for drawing it. */
  public textCaret(id: string, index: number): { top: ImagePoint; bottom: ImagePoint; line: number } | null {
    const layer = requireTypeLayer(this.state.layers, id);
    const layout = this.getTextLayout(id);
    if (!layout) return null;
    const c = caretAt(layout, Math.max(0, Math.min(layer.text.length, index)));
    const m = textMatrix(layer);
    const at = (p: { x: number; y: number }) => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });
    return { top: at(c.from), bottom: at(c.to), line: c.line };
  }

  // --- Shape layers ---

  /** What shape rendering needs: the canvas size and the document's patterns. */
  private shapeEnv(): ShapeEnv {
    return { ...this.naturalSize, pattern: (id) => this.state.patterns?.find((p) => p.id === id) ?? null };
  }

  /** One component from tool or UI input (validated). */
  private componentFrom(spec: ShapeGeometryInput, path: string): ShapeComponent {
    const op = requireOperation(spec.op, `${path}op`);
    if (spec.shape !== undefined && spec.subpaths !== undefined) throw new LayerOperationError(`Give ${path}shape or ${path}subpaths, not both.`);
    if (spec.shape !== undefined) return liveComponent(normalizeLiveShape(spec.shape, `${path}shape`), op);
    if (spec.subpaths !== undefined) return { op, subpaths: normalizeSubpaths(spec.subpaths, `${path}subpaths`) };
    throw new LayerOperationError(`${path}shape (a live shape: { kind: rect | ellipse | polygon | star | line, … }) or ${path}subpaths (anchors or SVG path data) is required.`);
  }

  private shapeInfo(id: string): ShapeLayerInfo {
    const layer = requireShapeLayer(this.state.layers, id);
    const r = (n: number) => Math.round(n * 1000) / 1000;
    const box = (b: CropBox | null) => (b ? { x: r(b.x), y: r(b.y), width: r(b.width), height: r(b.height) } : null);
    const info: ShapeLayerInfo = {
      id: layer.id,
      name: layer.name,
      components: layer.components.map((c, index) => ({
        index,
        op: c.op,
        live: c.live ? JSON.parse(JSON.stringify(c.live)) : null,
        subpaths: roundSubpaths(c.subpaths),
        bounds: box(shapeGeometryBounds({ components: [c] })),
      })),
      fillRule: layer.fillRule ?? 'nonzero',
      fill: layer.fill ? JSON.parse(JSON.stringify(layer.fill)) : null,
      stroke: layer.stroke ? JSON.parse(JSON.stringify(layer.stroke)) : null,
      geometryBounds: box(shapeGeometryBounds(layer)),
      bounds: this.getLayerBounds(id),
    };
    if (layer.annotation) info.annotationId = layer.annotation.id;
    return info;
  }

  /** A shape layer's components, fill, stroke and bounds. */
  public getShapeLayer(id: string): ShapeLayerInfo {
    return this.shapeInfo(id);
  }

  /**
   * Adds a shape layer (one undo step) and makes it active: a live shape or subpaths (or several
   * `components`), filled with `fill` (default the foreground colour, except for a stroke-only
   * open path) and stroked with `stroke`. Goes above the active layer unless placed. Returns its id.
   */
  public addShapeLayer(init: ShapeLayerInit): string {
    const specs: ShapeGeometryInput[] = init.components?.length ? init.components : [init];
    if (init.components?.length && (init.shape !== undefined || init.subpaths !== undefined)) throw new LayerOperationError('Give components, or shape / subpaths, not both.');
    const components = specs.map((c, i) => this.componentFrom(c, init.components?.length ? `components[${i}].` : ''));
    const stroke = init.stroke ? normalizeShapeStroke(init.stroke, 'stroke') : null;
    const openOnly = components.every((c) => !c.live && c.subpaths.every((sp) => !sp.closed));
    const fill = init.fill === undefined ? (stroke && openOnly ? null : normalizeShapePaint(this.state.paint.foreground, 'fill')) : init.fill === null ? null : normalizeShapePaint(init.fill, 'fill');
    if (!fill && !stroke) throw new LayerOperationError('A shape with neither fill nor stroke draws nothing; give fill or stroke.');
    if (init.fillRule !== undefined && init.fillRule !== 'nonzero' && init.fillRule !== 'evenodd') throw new LayerOperationError('fillRule must be nonzero or evenodd.');
    if (init.opacity !== undefined && !(Number.isFinite(init.opacity) && init.opacity >= 0 && init.opacity <= 1)) throw new LayerOperationError('opacity must be between 0 and 1.');
    if (init.blend !== undefined && !isImageBlendMode(init.blend)) throw new LayerOperationError(`Unknown blend mode "${String(init.blend)}".`);
    const layer = createShapeLayer({ components, fill, stroke, fillRule: init.fillRule, name: init.name, opacity: init.opacity, blend: init.blend }, this.shapeEnv());
    const next = placeLayer(this.state.layers, layer, this.newLayerPlacement(init));
    this.commitLayers(next, () => {
      this.state.activeLayerId = layer.id;
      this.state.activeTarget = 'pixels';
    });
    return layer.id;
  }

  /**
   * Sets a shape's fill, stroke or fill rule (one undo step unless `commitToHistory` is false):
   * `fill` / `stroke` replace them (`null` removes); `stroke` given as a partial object changes
   * only those settings of the current stroke. Returns the shape.
   */
  public setShapeStyle(
    id: string,
    changes: { fill?: ShapePaint | string | null; stroke?: ShapeStrokeInput | null; fillRule?: ShapeFillRule },
    commitToHistory = true
  ): ShapeLayerInfo {
    const layer = requireShapeLayer(this.state.layers, id);
    const fill = changes.fill === undefined ? layer.fill : changes.fill === null ? null : normalizeShapePaint(changes.fill, 'fill');
    const stroke = changes.stroke === undefined ? layer.stroke : changes.stroke === null ? null : normalizeShapeStroke(changes.stroke, 'stroke', layer.stroke);
    if (changes.fillRule !== undefined && changes.fillRule !== 'nonzero' && changes.fillRule !== 'evenodd') throw new LayerOperationError('fillRule must be nonzero or evenodd.');
    const fillRule = changes.fillRule ?? layer.fillRule ?? 'nonzero';
    const { layers } = updateShapeLayer(this.state.layers, id, () => ({ fill, stroke, fillRule: fillRule === 'nonzero' ? undefined : fillRule }), this.shapeEnv(), 'restyle it');
    this.commitLayers(layers, undefined, commitToHistory);
    return this.shapeInfo(id);
  }

  private componentIndex(layer: ShapeLayer, index: unknown): number {
    if (!Number.isInteger(index) || (index as number) < 0 || (index as number) >= layer.components.length) {
      throw new LayerOperationError(`componentIndex must be 0..${layer.components.length - 1} (get_shape_layer lists the components), got ${String(index)}.`);
    }
    return index as number;
  }

  /**
   * Changes one component (one undo step unless `commitToHistory` is false): its live shape
   * (fields not given keep their values when the kind stays the same), its subpaths (which drops
   * the live shape) or its operation. Returns the shape.
   */
  public setShapeComponent(id: string, index: number, change: ShapeGeometryInput, commitToHistory = true): ShapeLayerInfo {
    const layer = requireShapeLayer(this.state.layers, id);
    const i = this.componentIndex(layer, index);
    const current = layer.components[i];
    let shape = change.shape;
    if (shape && current.live && (shape as { kind?: unknown }).kind === undefined) shape = { ...current.live, ...shape } as LiveShape;
    else if (shape && current.live && (shape as { kind?: unknown }).kind === current.live.kind) shape = { ...current.live, ...shape } as LiveShape;
    const next = shape !== undefined || change.subpaths !== undefined ? this.componentFrom({ ...change, shape, op: change.op ?? current.op }, '') : { ...current, op: requireOperation(change.op) };
    const components = layer.components.map((c, k) => (k === i ? next : c));
    const { layers } = updateShapeLayer(this.state.layers, id, () => ({ components }), this.shapeEnv(), 'edit its path');
    this.commitLayers(layers, undefined, commitToHistory);
    return this.shapeInfo(id);
  }

  /** Adds a component to a shape (path operations), on top unless `index` is given (one undo step). Returns the shape. */
  public addShapeComponent(id: string, spec: ShapeGeometryInput, index?: number): ShapeLayerInfo {
    const layer = requireShapeLayer(this.state.layers, id);
    const c = this.componentFrom(spec, '');
    const at = index === undefined ? layer.components.length : index;
    if (!Number.isInteger(at) || at < 0 || at > layer.components.length) throw new LayerOperationError(`index must be 0..${layer.components.length}, got ${String(index)}.`);
    const components = [...layer.components.slice(0, at), c, ...layer.components.slice(at)];
    const { layers } = updateShapeLayer(this.state.layers, id, () => ({ components }), this.shapeEnv(), 'edit its path');
    this.commitLayers(layers);
    return this.shapeInfo(id);
  }

  /** Removes one component of a shape (one undo step); the last one cannot go (delete the layer instead). Returns the shape. */
  public removeShapeComponent(id: string, index: number): ShapeLayerInfo {
    const layer = requireShapeLayer(this.state.layers, id);
    const i = this.componentIndex(layer, index);
    if (layer.components.length === 1) throw new LayerOperationError('This is the shape\'s only component; delete the layer instead (delete_layer).');
    const components = layer.components.filter((_, k) => k !== i);
    const { layers } = updateShapeLayer(this.state.layers, id, () => ({ components }), this.shapeEnv(), 'edit its path');
    this.commitLayers(layers);
    return this.shapeInfo(id);
  }

  /**
   * Merge Shape Components: the area the components combine to becomes one plain component (live
   * shapes become paths), as one undo step. Returns the shape.
   */
  public mergeShapeComponents(id: string): ShapeLayerInfo {
    const layer = requireShapeLayer(this.state.layers, id);
    if (layer.components.length < 2) throw new LayerOperationError('The shape has one component; there is nothing to merge.');
    const components = mergeShapeComponentsOp(layer.components, layer.fillRule);
    const { layers } = updateShapeLayer(this.state.layers, id, () => ({ components, fillRule: undefined }), this.shapeEnv(), 'edit its path');
    this.commitLayers(layers);
    return this.shapeInfo(id);
  }

  /**
   * Rasterize Layer: an annotation layer becomes a pixel layer with the same id, name and
   * properties (needs a canvas), and a pixel layer's filters are baked into its pixels. One undo
   * step. Returns the layer id.
   */
  public async rasterizeLayer(id: string): Promise<string> {
    const layer = requireLayer(this.state.layers, id).layer;
    requireUnlocked(layer, 'all', 'rasterize it');
    const { width, height } = this.naturalSize;
    const canvas = { x: 0, y: 0, width, height };
    let next: PixelLayer;
    if (layer.type === 'annotation') {
      const blend = layer.blend === 'normal' && layer.annotation.blend ? layer.annotation.blend : layer.blend;
      const content = { ...layer, visible: true, opacity: 1, blend: 'normal', annotation: { ...layer.annotation, blend: undefined } } as AnnotationLayer;
      delete content.mask;
      delete content.clipped;
      const surface = await this.compositeToSurface([content], this.paintBounds(layer));
      next = { type: 'pixel', id: layer.id, name: layer.name, visible: layer.visible, opacity: layer.opacity, blend, surface, offset: { x: 0, y: 0 } };
      if (layer.clipped) next.clipped = true;
      if (layer.mask) next.mask = layer.mask;
      if (layer.locks) next.locks = layer.locks;
      if (this.state.selectedAnnotationId === layer.annotation.id) this.state.selectedAnnotationId = null;
    } else if (layer.type === 'pixel') {
      if (!layer.filters?.length) throw new LayerOperationError(`Layer "${layer.name || id}" is already pixels with no filters to bake.`);
      requireUnlocked(layer, 'pixels', 'rasterize it');
      const spatial = layer.filters.some((f) => f.enabled && f.kind === 'blur');
      const content: PixelLayer = { ...layer, visible: true, opacity: 1, blend: 'normal' };
      delete content.mask;
      delete content.clipped;
      delete content.fillOpacity;
      const rect = spatial ? canvas : this.getLayerBounds(id) ?? canvas;
      const surface = await this.compositeToSurface([content], rect);
      next = { ...layer, surface, offset: { x: 0, y: 0 } };
      delete next.filters;
      delete next.source;
      if (layer.mask && (layer.offset.x || layer.offset.y)) {
        // The mask lives in layer space: keep it where it was in the document.
        next.mask = { ...layer.mask, surface: translateSurface(layer.mask.surface, layer.offset.x, layer.offset.y) };
      }
    } else if (layer.type === 'smart') {
      return this.rasterizeSmartObject(id);
    } else if (layer.type === 'shape' || layer.type === 'type') {
      next = layer.type === 'shape' ? shapeAsPixelLayer(layer) : typeAsPixelLayer(layer);
      if (this.state.selectedAnnotationId && this.state.selectedAnnotationId === layer.annotation?.id) this.state.selectedAnnotationId = null;
    } else {
      throw new LayerOperationError(`Only shape, type and annotation layers, smart objects and pixel layers with filters rasterize; "${layer.name || id}" is a ${layer.type} layer. Merge it down or flatten instead.`);
    }
    this.commitLayers(mapLayer(this.state.layers, id, () => next));
    return id;
  }

  // --- PSD ---

  // --- Colour management ---

  /** The document's colour profile: its name, built-in id (or `null` for an embedded profile), colour space, and Image › Mode. */
  public getColorProfile(): {
    name: string;
    builtin: BuiltinProfileId | null;
    colorSpace: ColorSpace;
    srgb: boolean;
    mode: 'rgb' | 'cmyk' | 'lab';
    cmykProfile?: { name: string; builtin: BuiltinProfileId | null; intent: Intent };
  } {
    const doc = this.state.colorProfile;
    const p = resolveProfile(doc);
    const m = this.state.colorMode;
    const out: ReturnType<ImageEditorController['getColorProfile']> = { name: doc?.name ?? p.description, builtin: doc ? (doc.builtin ?? null) : 'srgb', colorSpace: p.colorSpace, srgb: isSrgb(doc), mode: m?.mode ?? 'rgb' };
    if (m?.mode === 'cmyk') out.cmykProfile = { name: m.profile.name, builtin: m.profile.builtin ?? null, intent: m.intent };
    return out;
  }

  /**
   * Image › Mode (one undo step): `rgb`, `cmyk` (with a CMYK `profile`, default the coated
   * CMYK, and the `intent` RGB is separated with) or `lab`. The pixels stay RGB in the working
   * space; a CMYK document is soft-proofed through its profile in the viewport, and PSD export
   * writes CMYK or Lab channels. Returns the profile summary.
   */
  public setColorMode(mode: 'rgb' | 'cmyk' | 'lab', options: { profile?: string | Uint8Array; intent?: Intent } = {}): ReturnType<ImageEditorController['getColorProfile']> {
    let next: DocumentColorMode | null;
    if (mode === 'rgb') {
      if (options.profile !== undefined) throw new LayerOperationError('An RGB document takes no CMYK profile; use assign_profile for its working space.');
      next = null;
    } else if (mode === 'lab') next = { mode: 'lab' };
    else if (mode === 'cmyk') {
      let doc: DocumentColorProfile;
      try {
        doc = documentProfile(options.profile ?? 'coated-cmyk');
      } catch (e) {
        throw new LayerOperationError(e instanceof Error ? e.message : String(e));
      }
      const cs = resolveProfile(doc).colorSpace;
      if (cs !== 'cmyk') throw new LayerOperationError(`CMYK mode needs a CMYK profile; "${doc.name}" is ${cs.toUpperCase()}.`);
      const intent = options.intent ?? 'relative';
      if (!INTENTS.includes(intent)) throw new LayerOperationError(`Unknown rendering intent "${String(intent)}"; use ${INTENTS.join(', ')}.`);
      next = { mode: 'cmyk', profile: doc, intent };
    } else throw new LayerOperationError(`Unknown colour mode "${String(mode)}"; use rgb, cmyk or lab.`);
    this.recordHistory();
    if (next) this.state.colorMode = next;
    else delete this.state.colorMode;
    this.notify();
    return this.getColorProfile();
  }

  /** Resolves a profile argument (built-in id or alias, or ICC bytes) as an RGB document profile. */
  private rgbProfileArg(profile: string | Uint8Array, action: string): DocumentColorProfile {
    let doc: DocumentColorProfile;
    try {
      doc = documentProfile(profile);
    } catch (e) {
      throw new LayerOperationError(e instanceof Error ? e.message : String(e));
    }
    const cs = resolveProfile(doc).colorSpace;
    if (cs !== 'rgb') throw new LayerOperationError(`${action} needs an RGB profile; "${doc.name}" is ${cs.toUpperCase()}. The document is RGB: soft-proof CMYK with set_proof_setup, or export to it.`);
    return doc;
  }

  /**
   * Edit › Assign Profile (one undo step): the document's numbers now mean colours in
   * `profile` (a built-in id such as `display-p3`, or ICC bytes); no pixel changes, so colours
   * look different unless the profiles match. Returns the new profile.
   */
  public assignProfile(profile: string | Uint8Array): ReturnType<ImageEditorController['getColorProfile']> {
    const doc = this.rgbProfileArg(profile, 'Assign Profile');
    this.recordHistory();
    if (doc.builtin === 'srgb') delete this.state.colorProfile;
    else this.state.colorProfile = doc;
    this.notify();
    return this.getColorProfile();
  }

  /**
   * Edit › Convert to Profile (one undo step): every pixel layer's numbers are converted so its
   * colours stay the same in `profile` (with `intent` and black point compensation), and
   * `profile` becomes the document's. Shape and type layers, layer effects and adjustment layers
   * keep their numbers (they are listed in `unconvertedLayerIds`). Returns the profile and the
   * layers changed.
   */
  public convertToProfile(
    profile: string | Uint8Array,
    options: { intent?: Intent; bpc?: boolean } = {}
  ): { profile: ReturnType<ImageEditorController['getColorProfile']>; convertedLayerIds: string[]; unconvertedLayerIds: string[] } {
    const doc = this.rgbProfileArg(profile, 'Convert to Profile');
    const intent = options.intent ?? 'relative';
    if (!INTENTS.includes(intent)) throw new LayerOperationError(`Unknown rendering intent "${String(intent)}"; use ${INTENTS.join(', ')}.`);
    const t = Transform.create(resolveProfile(this.state.colorProfile), resolveProfile(doc), { intent, bpc: options.bpc ?? true });
    const converted: string[] = [];
    const unconverted: string[] = [];
    // Colour settings (effects, shape paint, text, annotations) convert through the same transform.
    const memo = new Map<string, string>();
    const px = new Float32Array(4);
    const hex = (h: string): string => {
      let out = memo.get(h.toLowerCase());
      if (out === undefined) {
        const n = parseInt(h.slice(1), 16);
        t.eval([((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255], px);
        const c = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0');
        out = `#${c(px[0])}${c(px[1])}${c(px[2])}`;
        memo.set(h.toLowerCase(), out);
      }
      return out;
    };
    const shapeEnv = this.shapeEnv();
    const textEnv = this.textEnv();
    const walk = (layers: readonly ImageLayer[]): ImageLayer[] =>
      layers.map((l) => {
        let next: ImageLayer = l;
        if (l.effects?.items.length) next = { ...next, effects: convertColorFields(l.effects, hex) };
        if (l.type === 'group') {
          if (next !== l) converted.push(l.id);
          return { ...(next as typeof l), children: walk(l.children) };
        }
        if (l.type === 'pixel' && l.source !== 'document') next = { ...(next as typeof l), surface: convertSurfaceColors(l.surface, t) };
        else if (l.type === 'pixel') next = { ...(next as typeof l), surface: convertSurfaceColors(this.surfaceOf(l), t), source: undefined } as ImageLayer;
        else if (l.type === 'shape') {
          const s = next as typeof l;
          next = rerenderShape({ ...s, fill: convertColorFields(s.fill, hex), stroke: convertColorFields(s.stroke, hex), ...(s.annotation ? { annotation: convertColorFields(s.annotation, hex) } : {}) }, shapeEnv);
        } else if (l.type === 'type') {
          const recoloured = { ...(next as typeof l), runs: convertColorFields(l.runs, hex) };
          try {
            next = rerenderText(recoloured, textEnv);
          } catch {
            // No text shaper here (Node without fonts): keep the drawn pixels, converted.
            next = { ...recoloured, surface: convertSurfaceColors(l.surface, t) };
          }
        }
        else if (l.type === 'annotation') next = { ...(next as typeof l), annotation: convertColorFields(l.annotation, hex) };
        // A smart object's contents keep their own colours (convert inside them).
        if (l.type === 'smart') unconverted.push(l.id);
        else if (next !== l) converted.push(l.id);
        return next;
      });
    const next = walk(this.state.layers);
    this.commitLayers(next, () => {
      if (doc.builtin === 'srgb') delete this.state.colorProfile;
      else this.state.colorProfile = doc;
    });
    return { profile: this.getColorProfile(), convertedLayerIds: converted, unconvertedLayerIds: unconverted };
  }

  /**
   * View › Proof Setup (view state, not an undo step): shows the document as `profile` would
   * reproduce it, or turns proofing off with `null`. Returns the setup.
   */
  public setProofSetup(setup: (Partial<Omit<ProofSetup, 'profile'>> & { profile: string | Uint8Array }) | null): ProofSetup | null {
    if (!setup) {
      this.state.proofSetup = null;
      this.notify();
      return null;
    }
    let doc: DocumentColorProfile;
    try {
      doc = documentProfile(setup.profile);
    } catch (e) {
      throw new LayerOperationError(e instanceof Error ? e.message : String(e));
    }
    const intent = setup.intent ?? DEFAULT_PROOF.intent;
    if (!INTENTS.includes(intent)) throw new LayerOperationError(`Unknown rendering intent "${String(intent)}"; use ${INTENTS.join(', ')}.`);
    const next: ProofSetup = { ...DEFAULT_PROOF, ...setup, intent, profile: doc };
    if (!canBeDestination(resolveProfile(doc))) throw new LayerOperationError(`"${doc.name}" describes a source only, so colours cannot be proofed through it.`);
    this.state.proofSetup = next;
    this.notify();
    return next;
  }

  /**
   * Converts colours (`#rrggbb`) from one profile to another (default from the document's), with
   * `intent`. For RGB targets returns hex; for others the channel values 0..1 (CMYK, grey, Lab
   * encoded as L/100, (a+128)/255, (b+128)/255) and, for Lab, L*a*b*.
   */
  public convertColors(colors: string[], to: string | Uint8Array, options: { from?: string | Uint8Array; intent?: Intent; bpc?: boolean } = {}): Array<{ input: string; values: number[]; hex?: string; lab: [number, number, number] }> {
    let src: Profile;
    let dst: Profile;
    try {
      src = options.from !== undefined ? resolveProfile(documentProfile(options.from)) : resolveProfile(this.state.colorProfile);
      dst = resolveProfile(documentProfile(to));
    } catch (e) {
      throw new LayerOperationError(e instanceof Error ? e.message : String(e));
    }
    if (src.colorSpace !== 'rgb') throw new LayerOperationError('Colours are given as #rrggbb, so the source profile must be RGB.');
    const t = Transform.create(src, dst, { intent: options.intent ?? 'relative', bpc: options.bpc ?? true });
    const toLab = Transform.create(src, builtinProfile('lab-d50'), { intent: 'relative', bpc: false });
    return colors.map((input) => {
      const m = /^#?([0-9a-f]{6})$/i.exec(input.trim());
      if (!m) throw new LayerOperationError(`Invalid colour "${input}"; use #rrggbb.`);
      const n = parseInt(m[1], 16);
      const rgb = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
      const out = new Float32Array(16);
      t.eval(rgb, out);
      const values = Array.from(out.subarray(0, t.outputs), (v) => Math.round(Math.min(1, Math.max(0, v)) * 10000) / 10000);
      const l = new Float32Array(3);
      toLab.eval(rgb, l);
      const lab: [number, number, number] = [Math.round(l[0] * 10000) / 100, Math.round((l[1] * 255 - 128) * 100) / 100, Math.round((l[2] * 255 - 128) * 100) / 100];
      const res: { input: string; values: number[]; hex?: string; lab: [number, number, number] } = { input, values, lab };
      if (dst.colorSpace === 'rgb') res.hex = `#${values.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`;
      return res;
    });
  }


  /** The document's bits per channel (8 unless set to 16 or 32). */
  public get bitDepth(): BitDepth {
    return this.state.bitDepth ?? 8;
  }

  /**
   * Image › Mode › 8 / 16 / 32 Bits/Channel (one undo step). Going up costs nothing: layers keep
   * their pixels and read them at the new depth, and edits that understand depth keep the extra
   * precision from then on. Going down rounds every pixel layer's deep samples to the new depth
   * (8 bits: their 8-bit rendering; 32 → 16: colour above 1 is clipped). Returns the depth and
   * the ids of the layers whose pixels changed.
   */
  public setBitDepth(depth: BitDepth): { bitDepth: BitDepth; changedLayerIds: string[] } {
    if (!isBitDepth(depth)) throw new LayerOperationError(`Bit depth must be 8, 16 or 32, not ${String(depth)}.`);
    const changed: string[] = [];
    // Masks convert with the layers (a 16- or 32-bit mask keeps smooth coverage).
    const withMask = (l: ImageLayer): ImageLayer => {
      const m = l.mask;
      if (!m) return l;
      const surface = convertSurfaceDepth(m.surface, depth);
      return surface === m.surface ? l : ({ ...l, mask: { ...m, surface } } as ImageLayer);
    };
    const convert = (layers: readonly ImageLayer[]): ImageLayer[] =>
      layers.map((l) => {
        let next: ImageLayer = l;
        if (l.type === 'group') {
          const children = convert(l.children);
          if (children.some((c, i) => c !== l.children[i])) next = { ...l, children };
        } else if (l.type === 'pixel') {
          const surface = convertSurfaceDepth(l.surface, depth);
          if (surface !== l.surface) next = { ...l, surface };
        }
        next = withMask(next);
        if (next !== l && (l.type !== 'group' || next.mask !== l.mask)) changed.push(l.id);
        return next;
      });
    if (depth === this.bitDepth) return { bitDepth: depth, changedLayerIds: [] };
    const next = convert(this.state.layers);
    this.commitLayers(next, () => {
      if (depth === 8) delete this.state.bitDepth;
      else this.state.bitDepth = depth;
    });
    return { bitDepth: depth, changedLayerIds: changed };
  }

  /** How `toPsd` writes colour: RGB with the working space, or CMYK / Lab channels for those modes. */
  private psdColorOptions(warnings: string[]): {
    iccProfile?: Uint8Array;
    colorMode?: 'rgb' | 'cmyk' | 'lab';
    colorPlanes?: (rgba: Uint8ClampedArray, n: number) => Uint8Array[];
    colorPlanes16?: (rgba: Uint16Array, n: number) => Uint16Array[];
  } {
    const m = this.state.colorMode;
    if (!m) return { iccProfile: profileBytes(this.state.colorProfile) };
    if (flattenLayers(this.state.layers).some((l) => l.type === 'adjustment' && l.visible)) {
      warnings.push(`Adjustment layers were written with their RGB settings; in a ${m.mode.toUpperCase()} file Photoshop applies them to its own channels, so they may look different there.`);
    }
    const planes = colorModePlanes(this.state.colorProfile, m);
    const planes16 = this.bitDepth === 8 ? undefined : colorModePlanes16(this.state.colorProfile, m);
    return m.mode === 'cmyk'
      ? { colorMode: 'cmyk', colorPlanes: planes, colorPlanes16: planes16, iccProfile: profileBytes(m.profile) }
      : { colorMode: 'lab', colorPlanes: planes, colorPlanes16: planes16 };
  }

  /** Pixels per inch of the last opened PSD (written back by `toPsd`). */
  private psdResolution: number | undefined;

  /**
   * Opens PSD / PSB bytes as the document (one undo step): the layers replace the stack and the
   * document has no source image afterwards (every pixel comes from the layers). What the model
   * cannot hold is approximated or left out; `warnings` says what, naming the layers.
   * Throws `PsdError` for files that cannot be read at all.
   */
  public loadPsd(bytes: Uint8Array): { layerIds: string[]; warnings: string[]; width: number; height: number; summary: PsdImportResult['summary'] } {
    const result = importPsd(bytes, { newId: () => newLayerId() });
    this.abandonContents();
    this.recordHistory();
    const s = this.state;
    this.imageElement = null;
    s.sourceUrl = null;
    s.imageDimensions = { width: result.width, height: result.height };
    if (!this.samplePixelsOverride) this.samplePixels = null;
    s.layers = this.checkPsdFonts(result);
    s.crop = null;
    s.transform = { ...DEFAULT_TRANSFORM_VALUES };
    s.outputOpacity = 1;
    delete s.legacyOutputBlur;
    s.selection = null;
    const psdChannels: AlphaChannel[] = (result.alphaChannels ?? []).map((c, k) => ({
      id: `ch_${k + 1}`,
      name: c.name,
      mask: createSelectionMask(result.width, result.height, c.data),
      color: c.color,
      opacity: c.opacity,
      indicates: c.indicates,
      visible: false,
    }));
    if (psdChannels.length) s.channels = psdChannels;
    else delete s.channels;
    const psdPaths: DocumentPath[] = (result.paths ?? []).map((p) => ({ id: newPathId(), name: p.name, components: p.components, ...(p.work ? { work: true } : {}) }));
    if (psdPaths.length) s.paths = psdPaths;
    else delete s.paths;
    s.activePathId = null;
    s.selectedAnnotationId = null;
    s.activeLayerId = defaultActiveLayerId(s.layers);
    s.activeTarget = 'pixels';
    this.psdResolution = result.resolution;
    if (result.patterns.length) s.patterns = result.patterns;
    else delete s.patterns;
    if (result.globalLight) s.globalLight = result.globalLight;
    else delete s.globalLight;
    if (result.bitDepth !== 8) s.bitDepth = result.bitDepth;
    else delete s.bitDepth;
    delete s.colorProfile;
    delete s.colorMode;
    if (result.sourceMode?.mode === 'cmyk') s.colorMode = { mode: 'cmyk', profile: result.sourceMode.profile, intent: 'relative' };
    else if (result.sourceMode?.mode === 'lab') s.colorMode = { mode: 'lab' };
    else if (result.iccProfile) {
      try {
        const doc = documentProfile(result.iccProfile);
        const cs = resolveProfile(doc).colorSpace;
        if (cs === 'rgb') {
          if (!isSrgb(doc)) s.colorProfile = doc;
        } else result.warnings.push(`The file's ${cs.toUpperCase()} profile "${doc.name}" was not used; its colours were read as sRGB.`);
      } catch (e) {
        result.warnings.push(`The embedded ICC profile could not be read (${e instanceof Error ? e.message : String(e)}); colours are read as sRGB.`);
      }
    }
    this.lastLoadProblems = result.warnings;
    this.notify();
    return {
      layerIds: flattenLayers(result.layers).map((l) => l.id),
      warnings: result.warnings,
      width: result.width,
      height: result.height,
      summary: result.summary,
    };
  }

  /**
   * Type layers whose fonts the shaper lacks: they keep Photoshop's pixels, are marked with their
   * `missingFonts`, and a warning names them (an edit draws them with a fallback).
   */
  private checkPsdFonts(result: PsdImportResult): ImageLayer[] {
    const shaper = this.getTextShaper();
    const types = flattenLayers(result.layers).filter((l): l is TypeLayer => l.type === 'type');
    if (!types.length) return result.layers;
    let layers = result.layers;
    const missing = new Map<string, string[]>();
    for (const l of types) {
      const fonts = shaper ? layoutText(l, shaper).missingFonts : [...new Set(l.runs.map((r) => r.style.fontFamily))];
      if (!fonts.length) continue;
      layers = mapLayer(layers, l.id, () => ({ ...l, missingFonts: fonts }));
      for (const f of fonts) missing.set(f, [...(missing.get(f) ?? []), l.name]);
    }
    for (const [font, names] of missing) {
      result.warnings.push(
        shaper
          ? `The font "${font}" is missing here: the type shows Photoshop's pixels until it is edited, then a fallback font (${names.length === 1 ? 'layer' : 'layers'} ${names.map((n) => `"${n}"`).join(', ')}).`
          : `Type layers show Photoshop's pixels; nothing here can draw text, so they cannot be edited (${names.length === 1 ? 'layer' : 'layers'} ${names.map((n) => `"${n}"`).join(', ')}).`
      );
      if (!shaper) break;
    }
    return layers;
  }

  /**
   * The document as a PSD in its colour mode (RGB, CMYK or Lab) at its bit depth (PSB above 30 000 px) with real layers, groups, adjustment
   * layers and masks, in the source frame. Layer filters and parametric (depth) masks are baked
   * into pixels and masks, annotation layers are rasterized (in a browser; elsewhere they are left
   * out), and the merged image is our composite. `warnings` lists every such change.
   */
  public async toPsd(): Promise<{ bytes: Uint8Array; warnings: string[]; psb: boolean; width: number; height: number }> {
    const { width, height } = this.naturalSize;
    const canvas = { x: 0, y: 0, width, height };
    const warnings: string[] = [];
    const note = new Map<string, string[]>();
    const add = (msg: string, name: string) => note.set(msg, [...(note.get(msg) ?? []), name]);
    const canRasterize = this.renderer.canRasterize();
    await this.renderer.prepareLayerAssets(this.state.layers, width, height);
    const sources = this.renderer.compositorSources(width, height);
    const compositor = new LayerCompositor();

    const bakeMask = (layer: ImageLayer): RasterMask | undefined => {
      const mask = layer.mask;
      if (!mask?.source) return mask;
      add('Parametric (depth) masks were baked into pixel masks', layer.name);
      const plain = { ...layer, mask: { ...mask, density: 1, feather: 0, enabled: true } } as ImageLayer;
      const ox = layer.type === 'pixel' ? layer.offset.x : 0;
      const oy = layer.type === 'pixel' ? layer.offset.y : 0;
      const coverage = compositor.maskCoverage(plain, canvas, sources);
      const bytes = new Uint8ClampedArray(width * height);
      if (coverage) for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round(coverage[i] * 255);
      else bytes.fill(255);
      const baked: RasterMask = { surface: surfaceFromPixels({ width, height, data: bytes }, 1, -ox, -oy), defaultValue: 0 };
      if (mask.density !== undefined && mask.density < 1) baked.density = mask.density;
      if (mask.feather) baked.feather = mask.feather;
      if (mask.enabled === false) baked.enabled = false;
      return baked;
    };

    const prepare = async (layer: ImageLayer): Promise<ImageLayer | null> => {
      if (layer.edge?.ambient) add('The live edge cast (set_edge_ambient) has no PSD equivalent and was left out', layer.name);
      const p = await prepareLayer(layer);
      // Edge colour is baked (decontamination, despill) or has no PSD form (the live cast).
      if (p?.edge) delete (p as { edge?: unknown }).edge;
      // A hybrid vector mask has no PSD form: its coverage goes into the pixel mask.
      if (p && isActiveVectorMask(layer.vectorMask) && layer.vectorMask.edges?.length) {
        add('Hybrid vector masks (soft edge segments) were baked into pixel masks', layer.name);
        const baked = effectiveLayerMask(layer, width, height, this.guideSurfaceOf);
        if (baked) p.mask = baked;
        delete p.vectorMask;
      }
      // `exportPsd` writes it as Normal; the merged image keeps the paint mix.
      if (p?.blend === 'pigment') add('The Pigment blend mode has no PSD equivalent and was written as Normal', layer.name);
      return p;
    };

    const prepareLayer = async (layer: ImageLayer): Promise<ImageLayer | null> => {
      if (layer.type === 'group') {
        const children: ImageLayer[] = [];
        for (const c of layer.children) {
          const p = await prepare(c);
          if (p) children.push(p);
        }
        return { ...layer, children, mask: bakeMask(layer) } as ImageLayer;
      }
      if (layer.type === 'adjustment') return { ...layer, mask: bakeMask(layer) } as ImageLayer;
      if (layer.type === 'annotation') {
        if (!canRasterize) {
          add('Annotation layers need a canvas (a browser) to rasterize and were left out', layer.name);
          return null;
        }
        add('Annotation layers were written as pixel layers', layer.name);
        const blend = layer.blend === 'normal' && layer.annotation.blend ? layer.annotation.blend : layer.blend;
        const content = { ...layer, visible: true, opacity: 1, blend: 'normal', annotation: { ...layer.annotation, blend: undefined } } as AnnotationLayer;
        delete content.mask;
        delete content.clipped;
        delete content.effects;
        const data = compositor.composite([content], canvas, sources);
        const out: PixelLayer = {
          type: 'pixel',
          id: layer.id,
          name: layer.name,
          visible: layer.visible,
          opacity: layer.opacity,
          blend,
          surface: surfaceFromPixels({ width, height, data }, 4),
          offset: { x: 0, y: 0 },
        };
        if (layer.clipped) out.clipped = true;
        if (layer.locks) out.locks = layer.locks;
        if (layer.effects) out.effects = layer.effects;
        const mask = bakeMask(layer);
        if (mask) out.mask = mask;
        return out;
      }
      if (layer.type === 'shape' || layer.type === 'type') {
        // Written as Photoshop shape and type layers (with their pixels for viewers that need them).
        if (layer.type === 'type' && layer.missingFonts?.length) add(`Type layers drawn with a fallback for missing fonts (${layer.missingFonts.join(', ')}) keep the font names, so Photoshop may draw them differently`, layer.name);
        const out = { ...layer };
        const mask = bakeMask(layer);
        if (mask) out.mask = mask;
        else delete out.mask;
        return out;
      }
      if (layer.type === 'smart') {
        const out = { ...layer };
        const mask = bakeMask(layer);
        if (mask) out.mask = mask;
        else delete out.mask;
        return out;
      }
      let out: PixelLayer = { ...layer };
      if (layer.source === 'document') {
        out.surface = this.surfaceOf(layer);
        delete out.source;
      }
      const active = layer.filters?.filter(isActiveFilter) ?? [];
      if (active.length) {
        add('Layer filters (develop, blur) were baked into the pixels', layer.name);
        const content: PixelLayer = { ...out, visible: true, opacity: 1, blend: 'normal' };
        delete content.mask;
        delete content.clipped;
        delete content.fillOpacity;
        delete content.effects;
        const data = compositor.composite([content], canvas, sources);
        out = { ...out, surface: surfaceFromPixels({ width, height, data }, 4, -layer.offset.x, -layer.offset.y) };
      }
      if (layer.filters?.some((f) => !f.enabled)) add('Disabled layer filters were left out', layer.name);
      delete out.filters;
      const unmixMask = hasEdgeUnmix(layer.edge) ? effectiveLayerMask(layer, width, height, this.guideSurfaceOf) : undefined;
      if (unmixMask && !unmixMask.source && unmixMask.enabled !== false) {
        add('Edge decontamination and despill were baked into the pixels', layer.name);
        const { x: ox, y: oy } = layer.offset;
        const data = readRegion(out.surface, { x: -ox, y: -oy, width, height });
        applyEdgeUnmix(data, maskCoverageOverCanvas(unmixMask, ox, oy, width, height), width, height, layer.edge!);
        out = { ...out, surface: surfaceFromPixels({ width, height, data }, 4, -ox, -oy) };
      }
      const mask = bakeMask(layer);
      if (mask) out.mask = mask;
      else delete out.mask;
      return out;
    };

    const prepared: ImageLayer[] = [];
    for (const l of this.state.layers) {
      const p = await prepare(l);
      if (p) prepared.push(p);
    }
    const s = this.state;
    if (s.crop) warnings.push('The crop is not applied; the PSD is the uncropped document.');
    if (s.transform.rotate || s.transform.flipH || s.transform.flipV) warnings.push('Rotation and flips are not applied; the PSD is in the source orientation.');
    if (s.outputOpacity < 1) warnings.push('The document opacity is not written; layers keep their own opacity.');
    if (s.legacyOutputBlur) warnings.push('The document-level blur of an old document is not written.');
    for (const [msg, names] of note) warnings.push(`${msg} (${names.length === 1 ? 'layer' : 'layers'} ${names.map((n) => `"${n}"`).join(', ')}).`);

    const merged = compositor.composite(prepared, canvas, { ...sources, version: `psd:${Date.now()}` });
    const color = this.psdColorOptions(warnings);
    // CMYK and Lab files are written at 8 or 16 bits (Photoshop has no 32-bit CMYK or Lab).
    if (color.colorMode && this.bitDepth === 32) warnings.push(`${color.colorMode.toUpperCase()} files are written at 16 bits per channel at most; the 32-bit samples were converted (colour above 1 clipped).`);
    const depth = color.colorMode && this.bitDepth === 32 ? 16 : this.bitDepth;
    // At 16 or 32 bits the merged image is composited at that depth too.
    const mergedDeep = depth === 8 ? undefined : workingToSamples(compositeDeep(prepared, canvas, sources, depth), depth);
    const alphaChannels = this.getChannels().map((c) => ({
      name: c.name,
      data: c.mask.width === width && c.mask.height === height ? c.mask.data : resizeSelection(c.mask, width, height).data,
      color: c.color,
      opacity: c.opacity,
      indicates: c.indicates,
    }));
    const result = exportPsd({ width, height, layers: prepared, merged, mergedDeep, resolution: this.psdResolution, patterns: this.state.patterns, globalLight: this.state.globalLight, depth, alphaChannels, paths: this.getPaths(), ...color });
    warnings.push(...result.warnings);
    return { bytes: result.bytes, warnings, psb: result.psb, width, height };
  }

  private async replaceSource(src: string, clearAnnotations: boolean): Promise<void> {
    const next = await this.resolveSource(src);
    this.recordHistory();

    const prev = this.state.imageDimensions;
    const sx = next.dimensions.width / (prev.width || next.dimensions.width);
    const sy = next.dimensions.height / (prev.height || next.dimensions.height);

    this.imageElement = next.element;
    this.state.sourceUrl = next.sourceUrl;
    this.state.imageDimensions = next.dimensions;
    if (!this.samplePixelsOverride) this.samplePixels = null;
    if (this.state.selection && (sx !== 1 || sy !== 1)) {
      this.state.selection = normalizeSelection(
        resizeSelection(this.state.selection, Math.round(next.dimensions.width), Math.round(next.dimensions.height))
      );
    }

    let layers = this.state.layers;
    if (sx !== 1 || sy !== 1) {
      if (this.state.crop) {
        this.state.crop = clampCropToImage(
          {
            x: Math.round(this.state.crop.x * sx),
            y: Math.round(this.state.crop.y * sy),
            width: Math.round(this.state.crop.width * sx),
            height: Math.round(this.state.crop.height * sy),
          },
          next.dimensions.width,
          next.dimensions.height
        );
      }
      layers = resizeLegacyMasks(layers, prev, next.dimensions);
      const env: ShapeEnv = { ...next.dimensions, pattern: (pid) => this.state.patterns?.find((p) => p.id === pid) ?? null };
      for (const l of flattenLayers(layers)) {
        if (l.type === 'annotation') {
          layers = mapLayer(layers, l.id, () => ({ ...l, annotation: scaleAnnotation(l.annotation, sx, sy) }));
        } else if (l.type === 'shape') {
          const a = l.annotation;
          const scaled = a ? scaleAnnotation(a, sx, sy) : null;
          const fromAnnotation = scaled ? shapeFromAnnotation(scaled) : null;
          const m: AffineMatrix = [sx, 0, 0, sy, 0, 0];
          const components = fromAnnotation?.components ?? transformShapeComponents(l.components, (p) => ({ x: p.x * sx, y: p.y * sy }), m);
          const moved: ShapeLayer = { ...l, components, ...(fromAnnotation ? { fill: fromAnnotation.fill, stroke: fromAnnotation.stroke } : {}) };
          if (scaled && fromAnnotation) moved.annotation = scaled;
          else delete moved.annotation;
          layers = mapLayer(layers, l.id, () => rerenderShape(moved, env));
        }
      }
    }
    // The Background now shows the new source.
    const bg = developTarget(layers, null);
    if (bg && bg.source !== 'document') layers = mapLayer(layers, bg.id, () => ({ ...bg, source: 'document' }));

    if (clearAnnotations) {
      for (const l of flattenLayers(layers)) if (l.type === 'annotation' || ((l.type === 'shape' || l.type === 'type') && l.annotation)) layers = mapLayer(layers, l.id, () => null);
      this.state.selectedAnnotationId = null;
    }
    this.state.layers = layers;
    this.notify();
  }

  // --- Serialization ---

  /**
   * The serializable state. A document whose layers still have the v1 / v2 shape (the
   * Background with its sliders and depth mask, adjustment layers, annotations) is written as
   * v1 / v2 exactly as before; anything else is written as v3 with the layer pixels as PNG
   * assets. `selection` is included (run-length encoded) only when something is selected.
   */
  public toJSON(): SerializedImageEditorState;
  /**
   * With `assets: 'external'`, layer pixels go to `store` (each PNG uploaded once per store) and
   * the v3 document holds the store's references. Old-shape documents have no assets either way.
   */
  public toJSON(options: { assets: 'external'; store: ImageEditorAssetStore }): Promise<SerializedImageEditorState>;
  public toJSON(options?: { assets: 'external'; store: ImageEditorAssetStore }): SerializedImageEditorState | Promise<SerializedImageEditorState> {
    // While contents are open, the document is the one set aside (without the open edits).
    const root = this.contentsStack[0]?.saved;
    const current = this.state;
    const element = this.imageElement;
    if (root) {
      this.state = root.state;
      this.imageElement = root.element;
      this.viewKey = [];
    }
    let out: SerializedImageEditorState;
    try {
      out = this.serializeState();
      if (this.state.selection?.bounds) out.selection = serializeSelection(this.state.selection);
      if (this.state.selection?.bounds && this.state.selectionRecipe) out.selectionRecipe = JSON.parse(JSON.stringify(this.state.selectionRecipe));
      if (this.state.channels?.length) out.channels = serializeChannels(this.state.channels);
      if (this.state.paths?.length) out.paths = serializePaths(this.state.paths);
    } finally {
      if (root) {
        this.state = current;
        this.imageElement = element;
        this.viewKey = [];
      }
    }
    if (!options || out.version !== LAYERED_SCHEMA_VERSION) return options ? Promise.resolve(out) : out;
    return serializeLayersExternal(this.rootLayers(), options.store).then(({ layers, assets, smartContents }) => (smartContents ? { ...out, layers, assets, smartContents } : { ...out, layers, assets }));
  }

  /**
   * Loads a stored state whose v3 assets may live in an asset store (references other than data
   * URLs are fetched with `store.get`), as one undo step. Assets that cannot be fetched are left
   * out and listed in `lastLoadProblems`.
   */
  public async loadJSONAsync(data: SerializedImageEditorState, options: { store?: ImageEditorAssetStore } = {}): Promise<void> {
    if (data.version !== LAYERED_SCHEMA_VERSION || !data.assets) {
      this.loadJSON(data);
      return;
    }
    const problems: string[] = [];
    const assets = await resolveExternalAssets(data.assets, options.store, problems);
    this.loadJSON({ ...data, assets });
    this.lastLoadProblems = [...problems, ...this.lastLoadProblems];
  }

  /** Loads a stored state of any version (one undo step). */
  public loadJSON(data: SerializedImageEditorState): void {
    this.abandonContents();
    this.recordHistory();
    this.applyStored(data);
    let selection: SelectionMask | null = null;
    if (data.selection) {
      try {
        selection = normalizeSelection(deserializeSelection(data.selection));
      } catch {
        selection = null;
      }
    }
    this.state.selection = selection;
    this.state.selectionRecipe = selection ? readStoredRecipe(data.selectionRecipe) : null;
    this.dropMismatchedSelection();
    const problems: string[] = [];
    const channels = deserializeChannels(data.channels, this.naturalSize, problems);
    if (channels.length) this.state.channels = channels;
    else delete this.state.channels;
    const paths = readPaths(data.paths, problems);
    if (paths.length) this.state.paths = paths;
    else delete this.state.paths;
    this.state.activePathId = null;
    if (problems.length) this.lastLoadProblems = [...this.lastLoadProblems, ...problems];
    this.notify();
  }

  /** Problems found by the last `loadJSON` / `initialState` of a v3 document (unreadable layers or assets). */
  public lastLoadProblems: string[] = [];

  private applyStored(raw: Partial<SerializedImageEditorState>): void {
    const s = this.state;
    const data = migrateSerializedImageEditorState(raw as SerializedImageEditorState);
    this.lastLoadProblems = [];
    if (isLayered(data)) {
      const problems: string[] = [];
      const canvas = typeof data.width === 'number' && data.width > 0 && typeof data.height === 'number' && data.height > 0 ? { width: data.width, height: data.height } : this.naturalSize;
      const storedPatterns = deserializePatterns(data.patterns, []);
      s.layers = deserializeLayers(data.layers, {
        assets: data.assets ?? {},
        problems,
        smartContents: Array.isArray(data.smartContents) ? data.smartContents : [],
        canvas,
        pattern: (pid) => storedPatterns.find((p) => p.id === pid) ?? null,
        text: this.textEnv(),
      });
      this.lastLoadProblems = problems;
      s.crop = data.crop ? { ...data.crop } : null;
      s.transform = { ...data.transform };
      s.outputOpacity = data.opacity;
      if (typeof data.legacyOutputBlur === 'number' && data.legacyOutputBlur >= 0) s.legacyOutputBlur = data.legacyOutputBlur;
      else delete s.legacyOutputBlur;
      // A document saved without an active layer (or a missing one) opens on the default, so it can be painted at once.
      s.activeLayerId = data.activeLayerId && findLayer(s.layers, data.activeLayerId) ? data.activeLayerId : defaultActiveLayerId(s.layers);
      const light = data.globalLight;
      if (light && Number.isFinite(light.angle) && Number.isFinite(light.altitude)) s.globalLight = { angle: light.angle, altitude: Math.min(90, Math.max(0, light.altitude)) };
      else delete s.globalLight;
      const patterns = deserializePatterns(data.patterns, problems);
      if (patterns.length) s.patterns = patterns;
      else delete s.patterns;
      if (data.bitDepth === 16 || data.bitDepth === 32) s.bitDepth = data.bitDepth;
      else delete s.bitDepth;
      const profile = data.colorProfile ? deserializeColorProfile(data.colorProfile, problems) : null;
      if (profile) s.colorProfile = profile;
      else delete s.colorProfile;
      const cmode = data.colorMode ? deserializeColorMode(data.colorMode, problems) : null;
      if (cmode) s.colorMode = cmode;
      else delete s.colorMode;
      if (!this.imageElement && typeof data.width === 'number' && typeof data.height === 'number' && data.width > 0 && data.height > 0) {
        s.imageDimensions = { width: data.width, height: data.height };
      }
    } else {
      const { width, height } = this.naturalSize;
      const stack = layersFromLegacy(data, width, height);
      s.layers = stack.layers;
      s.outputOpacity = stack.outputOpacity;
      if (stack.legacyOutputBlur !== undefined) s.legacyOutputBlur = stack.legacyOutputBlur;
      else delete s.legacyOutputBlur;
      s.crop = data.crop ? { ...data.crop } : null;
      s.transform = { ...data.transform };
      // A new image (or a v1 / v2 document) opens on its Background, so a stroke paints at once.
      s.activeLayerId = defaultActiveLayerId(s.layers);
      delete s.globalLight;
      delete s.patterns;
      delete s.bitDepth;
      delete s.colorProfile;
      delete s.colorMode;
    }
    s.activeTarget = 'pixels';
    this.viewKey = [];
    this.syncViews();
    if (s.selectedAnnotationId && !s.annotations.some((a) => a.id === s.selectedAnnotationId)) s.selectedAnnotationId = null;
  }

  private serializeState(): SerializedImageEditorState {
    const { width, height } = this.naturalSize;
    const view = legacyView(this.stack(), width, height, null);
    // A global light and a bit depth are only stored in the layered schema.
    if (view.exact && !this.state.globalLight && !this.state.patterns?.length && this.bitDepth === 8 && !this.state.colorProfile && !this.state.colorMode) {
      return {
        // States without adjustment layers keep schema 1, so they round-trip unchanged.
        version: view.adjustments.layers?.length ? 2 : 1,
        crop: this.state.crop ? { ...this.state.crop } : null,
        transform: { ...this.state.transform },
        adjustments: serializeAdjustments(view.adjustments),
        depthMask: {
          ...view.depthMask,
          depthRange: [...view.depthMask.depthRange] as [number, number],
        },
        annotations: JSON.parse(JSON.stringify(view.annotations)),
      };
    }
    const { layers, assets, smartContents } = serializeLayers(this.state.layers);
    const out: SerializedLayeredImageEditorState = {
      version: LAYERED_SCHEMA_VERSION,
      width,
      height,
      layers,
      assets,
      activeLayerId: this.state.activeLayerId,
      crop: this.state.crop ? { ...this.state.crop } : null,
      transform: { ...this.state.transform },
      opacity: this.state.outputOpacity,
    };
    if (this.state.legacyOutputBlur !== undefined) out.legacyOutputBlur = this.state.legacyOutputBlur;
    if (this.state.globalLight) out.globalLight = { ...this.state.globalLight };
    if (this.state.patterns?.length) out.patterns = serializePatterns(this.state.patterns);
    if (smartContents) out.smartContents = smartContents;
    if (this.state.bitDepth === 16 || this.state.bitDepth === 32) out.bitDepth = this.state.bitDepth;
    if (this.state.colorProfile) out.colorProfile = serializeColorProfile(this.state.colorProfile);
    if (this.state.colorMode) out.colorMode = serializeColorMode(this.state.colorMode);
    return out;
  }
}

/**
 * Legacy-process adjustments are saved without `process` (and without an unused zero `tint`), so
 * they serialize exactly as they did before process versions existed.
 */
function serializeAdjustments(adjustments: ImageAdjustments): ImageAdjustments {
  const out: ImageAdjustments = { ...adjustments };
  if (out.layers?.length) out.layers = JSON.parse(JSON.stringify(out.layers));
  else delete out.layers;
  if (normalizeProcessVersion(out.process) === LEGACY_PROCESS_VERSION) {
    delete out.process;
    if (!out.tint) delete out.tint;
  }
  return out;
}

/** A pixel layer with its develop filter updated from base-slider values (created if missing). */
/** Refuses to clip a new layer that would have nothing below it in its group or the stack. */
function requireClipBase(layers: readonly ImageLayer[], id: string): void {
  if (findLayer(layers, id)?.index === 0) throw new LayerOperationError('There is no layer below the new layer to clip it to: it would be the bottom layer of its group or the stack. Put it directly above the layer to clip to (aboveId), or leave clipped false.');
}

function withDevelop(layer: PixelLayer, partial: Partial<ImageAdjustments>): PixelLayer {
  const filters = [...(layer.filters ?? [])];
  let i = filters.findIndex((f) => f.kind === 'develop');
  if (i === -1) {
    filters.unshift({
      id: layer.source === 'document' ? DEVELOP_FILTER_ID : newLayerId('flt'),
      kind: 'develop',
      enabled: true,
      brightness: 0,
      contrast: 0,
      saturation: 0,
      exposure: 0,
      temperature: 0,
      tint: 0,
      process: LATEST_PROCESS_VERSION,
    });
    i = 0;
  }
  const next = { ...(filters[i] as DevelopFilter) };
  for (const k of DEVELOP_KEYS) {
    const v = partial[k];
    if (typeof v === 'number' && Number.isFinite(v)) next[k] = v;
  }
  if ('process' in partial) next.process = normalizeProcessVersion(partial.process);
  filters[i] = next;
  return { ...layer, filters };
}

/** A pixel layer with its blur filter set to `radius` (removed at 0). */
function withBlur(layer: PixelLayer, radius: number): PixelLayer {
  const existing = layer.filters?.find((f) => f.kind === 'blur');
  const filters: LayerFilter[] = (layer.filters ?? []).filter((f) => f.kind !== 'blur');
  if (radius > 0) {
    filters.push({
      id: existing?.id ?? (layer.source === 'document' ? BLUR_FILTER_ID : newLayerId('flt')),
      kind: 'blur',
      enabled: true,
      radius,
    });
  }
  const next = { ...layer };
  if (filters.length) next.filters = filters;
  else delete next.filters;
  return next;
}

/** Updates a node from an old-shape layer (`setAdjustments({ layers })`), keeping a raster mask whose pixels did not change. */
function mergeAdjustmentNode(node: AdjustmentLayerNode, update: AdjustmentLayer, width: number, height: number): AdjustmentLayerNode {
  const next = {
    ...node,
    kind: update.kind,
    params: JSON.parse(JSON.stringify(update.params)),
    visible: update.enabled !== false,
    opacity: update.opacity,
    blend: update.blend,
    name: update.name ?? '',
  } as AdjustmentLayerNode;
  if (!update.mask) delete next.mask;
  else {
    const current = node.mask && !node.mask.source ? node.mask : null;
    const memo = current ? legacyMaskOf(current, width, height) : null;
    if (current && memo && memo.width === update.mask.width && memo.height === update.mask.height && memo.rle === update.mask.rle) {
      next.mask = withMaskProps(current, {
        density: update.mask.density ?? 1,
        feather: update.mask.feather ?? 0,
        enabled: update.mask.enabled !== false,
      });
    } else {
      const m = rasterMaskFromLegacy(update.mask, width, height);
      if (m) next.mask = m;
      else delete next.mask;
    }
  }
  return next;
}

/** Applies mask property changes; `undefined` fields keep their value, defaults are left out. */
function withMaskProps(mask: RasterMask, props: LayerMaskProps): RasterMask {
  const next: RasterMask = { ...mask };
  if (props.density !== undefined) {
    const d = Math.min(1, Math.max(0, props.density));
    if (d !== 1) next.density = d;
    else delete next.density;
  }
  if (props.feather !== undefined) {
    const f = Math.min(1000, Math.max(0, props.feather));
    if (f) next.feather = f;
    else delete next.feather;
  }
  if (props.enabled !== undefined) {
    if (props.enabled) delete next.enabled;
    else next.enabled = false;
  }
  if (props.linked !== undefined) {
    if (props.linked) delete next.linked;
    else next.linked = false;
  }
  return next;
}

/** Rescales adjustment-layer masks (canvas-sized) when the canvas size changes. */
function resizeLegacyMasks(layers: ImageLayer[], from: ImageDimensions, to: ImageDimensions): ImageLayer[] {
  const fw = Math.max(1, Math.round(from.width));
  const fh = Math.max(1, Math.round(from.height));
  const tw = Math.max(1, Math.round(to.width));
  const th = Math.max(1, Math.round(to.height));
  if (fw === tw && fh === th) return layers;
  let out = layers;
  for (const l of flattenLayers(layers)) {
    if (l.type !== 'adjustment' || !l.mask || l.mask.source) continue;
    const old = l.mask;
    const mask = rasterMaskFromLegacy(legacyMaskOf(old, fw, fh), tw, th);
    if (!mask) continue;
    out = mapLayer(out, l.id, (n) => ({ ...n, mask: { ...mask, density: old.density, feather: old.feather, enabled: old.enabled } }));
  }
  return out;
}

/** Whether every pixel of `surface` inside the canvas is opaque. */
function isOpaqueInside(surface: PixelSurface, width: number, height: number): boolean {
  const row = new Uint8ClampedArray(width * 4);
  for (let y = 0; y < height; y++) {
    readRegion(surface, { x: 0, y, width, height: 1 }, row);
    for (let i = 3; i < row.length; i += 4) if (row[i] !== 255) return false;
  }
  return true;
}

/** The tiles of a selection and of the alpha channels. */
function collectSelectionTiles(selection: SelectionMask | null | undefined, channels: readonly AlphaChannel[] | undefined, into: Set<Tile>): void {
  if (selection) collectTiles(selection.surface, into);
  for (const c of channels ?? []) collectTiles(c.mask.surface, into);
}

function collectStateTiles(layers: readonly ImageLayer[], into: Set<Tile>): void {
  for (const l of flattenLayers(layers)) {
    if (l.type === 'pixel' && l.source !== 'document') collectTiles(l.surface, into);
    if (l.mask && !l.mask.source) collectTiles(l.mask.surface, into);
    if (l.type === 'shape' || l.type === 'type') collectTiles(l.surface, into);
    if (l.type === 'smart') {
      collectTiles(l.surface, into);
      if (l.smartFilters?.mask) collectTiles(l.smartFilters.mask.surface, into);
      if (l.contents.raster) collectTiles(l.contents.raster, into);
      if (l.contents.document) collectStateTiles(l.contents.document.layers, into);
    }
  }
}

/** The stack with every layer above `id` left out (Sample: Current & Below). */
function layersThrough(layers: readonly ImageLayer[], id: string): ImageLayer[] {
  const walk = (list: readonly ImageLayer[]): { out: ImageLayer[]; found: boolean } => {
    const out: ImageLayer[] = [];
    for (const l of list) {
      if (l.id === id) {
        out.push(l);
        return { out, found: true };
      }
      if (l.type === 'group') {
        const sub = walk(l.children);
        if (sub.found) {
          out.push({ ...l, children: sub.out });
          return { out, found: true };
        }
      }
      out.push(l);
    }
    return { out, found: false };
  };
  return walk(layers).out;
}

/** The stack without adjustment layers and layer filters (the pixels as painted). */
function pixelsOnly(layers: readonly ImageLayer[]): ImageLayer[] {
  const out: ImageLayer[] = [];
  for (const l of layers) {
    if (l.type === 'adjustment') continue;
    if (l.type === 'group') out.push({ ...l, children: pixelsOnly(l.children) });
    else if (l.type === 'pixel' && l.filters?.length) {
      const p = { ...l };
      delete p.filters;
      out.push(p);
    } else out.push(l);
  }
  return out;
}

/** Bilinear resample of RGBA pixels to `width × height`. */
export function resizePixels(px: PixelBuffer, width: number, height: number): PixelBuffer {
  const src = px.data as ArrayLike<number>;
  const out = new Uint8ClampedArray(width * height * 4);
  const kx = px.width / width;
  const ky = px.height / height;
  for (let y = 0; y < height; y++) {
    const fy = Math.min(px.height - 1, Math.max(0, (y + 0.5) * ky - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(px.height - 1, y0 + 1);
    const ty = fy - y0;
    for (let x = 0; x < width; x++) {
      const fx = Math.min(px.width - 1, Math.max(0, (x + 0.5) * kx - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(px.width - 1, x0 + 1);
      const tx = fx - x0;
      for (let c = 0; c < 4; c++) {
        const a = src[(y0 * px.width + x0) * 4 + c] * (1 - tx) + src[(y0 * px.width + x1) * 4 + c] * tx;
        const b = src[(y1 * px.width + x0) * 4 + c] * (1 - tx) + src[(y1 * px.width + x1) * 4 + c] * tx;
        out[(y * width + x) * 4 + c] = a * (1 - ty) + b * ty;
      }
    }
  }
  return { width, height, data: out };
}

function withoutAnnotations(layers: readonly ImageLayer[]): ImageLayer[] {
  const out: ImageLayer[] = [];
  for (const l of layers) {
    if (l.type === 'annotation' || ((l.type === 'shape' || l.type === 'type') && l.annotation)) continue;
    out.push(l.type === 'group' ? { ...l, children: withoutAnnotations(l.children) } : l);
  }
  return out;
}

/** A colour as RGBA bytes: `#rgb`, `#rrggbb`, `#rrggbbaa` or `[r, g, b, a?]` (0..255). */
export function parseColor(value: string | number[]): [number, number, number, number] {
  if (Array.isArray(value)) {
    if (value.length < 3 || value.length > 4 || !value.every((v) => typeof v === 'number' && v >= 0 && v <= 255)) {
      throw new LayerOperationError('A colour array is [r, g, b] or [r, g, b, a] with values 0..255.');
    }
    return [Math.round(value[0]), Math.round(value[1]), Math.round(value[2]), Math.round(value[3] ?? 255)];
  }
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(String(value).trim());
  if (!m) throw new LayerOperationError(`Invalid colour "${value}"; use #rrggbb or #rrggbbaa.`);
  let hex = m[1];
  if (hex.length === 3) hex = hex.split('').map((c) => c + c).join('');
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return [n(0), n(2), n(4), hex.length === 8 ? n(6) : 255];
}

/** `#rrggbb` of RGBA bytes (alpha dropped). */
/** A paint source read strictly, its problems as `LayerOperationError`s. */
function readImagePaint(raw: unknown): PaintSource {
  try {
    return parsePaintSource(raw);
  } catch (e) {
    if (e instanceof PaintSourceError) throw new LayerOperationError(e.message);
    throw e;
  }
}

export function toHex(c: readonly number[]): string {
  return '#' + [c[0], c[1], c[2]].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
}

/** `null` for an empty selection, so "nothing selected" has one representation. */
function normalizeSelection(mask: SelectionMask | null): SelectionMask | null {
  return mask?.bounds ? mask : null;
}

function sameSelection(a: SelectionMask, b: SelectionMask): boolean {
  if (a.width !== b.width || a.height !== b.height) return false;
  const x = a.data;
  const y = b.data;
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
  return true;
}

/** Scales an annotation's geometry from one image size to another. */
function scaleAnnotation(ann: Annotation, sx: number, sy: number): Annotation {
  const k = Math.sqrt(Math.abs(sx * sy));
  const base = { ...ann, x: ann.x * sx, y: ann.y * sy } as Annotation;
  switch (base.type) {
    case 'pen':
      return { ...base, points: base.points.map((p) => ({ x: p.x * sx, y: p.y * sy })), strokeWidth: base.strokeWidth * k };
    case 'rect':
      return { ...base, width: base.width * sx, height: base.height * sy, strokeWidth: base.strokeWidth * k };
    case 'image':
      return { ...base, width: base.width * sx, height: base.height * sy };
    case 'circle':
      return { ...base, radiusX: base.radiusX * sx, radiusY: base.radiusY * sy, strokeWidth: base.strokeWidth * k };
    case 'arrow':
    case 'line':
      return { ...base, endX: base.endX * sx, endY: base.endY * sy, strokeWidth: base.strokeWidth * k };
    case 'text':
      return { ...base, fontSize: base.fontSize * k };
  }
}
