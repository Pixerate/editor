import { LABEL_SIDES, type LabelSide } from '../geom/labels.js';
import type { Vec2 } from '../geom/types.js';
import { withVectorPlayback } from './playback.js';
import { VECTOR_BRUSHSTROKE_MAX_SEED, vectorBrushstrokeBrush } from './brushstroke.js';
import { GRAIN_PATTERNS } from '../paint/grain.js';
import { type VectorStylizeOptions, type VectorStylizeStyle } from './stylize.js';
import { VECTOR_LENS_SPECS } from './lens.js';
import type { CommandSpec } from '../commands/registry.js';
import type { VectorActionResult, VectorConstraintInput, VectorEditorController, VectorRecolorResult, VectorShapeInput } from './controller.js';
import { VECTOR_RECOLOR_PRESERVE_MODES, type VectorRecolorEntry, type VectorRecolorPreserve } from './recolor.js';
import { vectorNodeBounds, vectorNodeRotation, vectorParentMatrix, vectorPathData, IDENTITY_MATRIX } from './geometry.js';
import type { VectorConstraintKind, VectorMatrix, VectorTextNode } from './types.js';
import { VECTOR_CONSTRAINT_KINDS } from './types.js';
import { vectorConstraintEnv, vectorConstraintResiduals, vectorConstraintValue } from './constraints/solve.js';
import type { VectorAlign, VectorAnchorRef, VectorArrange, VectorAverageAxis, VectorBooleanOperation, VectorCornerKind, VectorNode, VectorPathfinderOperation, VectorStyle, VectorTool } from './types.js';
import { VECTOR_ARROWHEADS, VECTOR_CORNER_KINDS, VECTOR_EFFECT_TYPES, VECTOR_PATHFINDER_OPERATIONS, VECTOR_TOOLS, type VectorEffect, type VectorEffectType, type VectorWidthPoint } from './types.js';
import { VECTOR_WIDTH_PRESET_IDS, type VectorTaperOptions, type VectorWaveOptions, type VectorWidthPreset } from './width.js';
import { resolveVectorBlendOptions, vectorBlendKeys } from './blendGroup.js';
import { VECTOR_BLEND_SPACINGS, VECTOR_GRADIENT_INTERPOLATIONS, VECTOR_GRADIENT_SPREADS, VECTOR_GRADIENT_TYPES, VECTOR_STROKE_GRADIENT_MODES, type VectorBlendOptions } from './types.js';
import { sanitizeVectorGradient, type VectorGradientPatch } from './gradient.js';
import { isVectorBlendMode, vectorFills, vectorStrokes } from './paintLayers.js';
import { vectorFilterParamKeys } from './filters.js';
import { VECTOR_BLEND_MODES, VECTOR_FILTER_TYPES, type VectorBlendMode, type VectorFilter, type VectorFilterType, type VectorPaint, type VectorPaintLayer, type VectorStrokeLayer } from './types.js';
import { isValidVectorMesh, VECTOR_WARP_STYLES } from './warp.js';
import { isVectorMaskGroup, vectorMaskSummary, type VectorMaskSummary } from './mask.js';
import { isVectorFrame } from './frames.js';
import { vectorPolarAngles } from './snap.js';
import { sanitizeVectorShadedPaint } from './shading.js';
import type { VectorFreeformPoint, VectorPathNode } from './types.js';
import { VECTOR_TRACE_MAX_PIXELS, type VectorTraceOptions, type VectorTracePixels } from './trace.js';
import { bytesToBase64, decodePng, isPng, parseDataUrl } from '../raster/png.js';
import type { VectorPdfOptions } from './pdf.js';
import { VECTOR_DISTORT_BRUSH_MODES, type VectorDistortBrushMode } from './distortBrush.js';
import { VECTOR_LENS_TYPES, VECTOR_PERSPECTIVE_PLANES, VECTOR_SYMMETRY_MODES, type VectorLens, type VectorLensType, type VectorPerspective, type VectorPerspectivePlane, type VectorSymmetry, type VectorSymmetryMode } from './types.js';
import { vectorPerspectivePlanes } from './perspective.js';
import { VECTOR_CONNECTOR_ROUTES, VECTOR_CONNECTOR_SIDES, type VectorConnector, type VectorConnectorEnd, type VectorConnectorRoute } from './types.js';
import { VECTOR_HORIZONTAL_RESIZING, VECTOR_VERTICAL_RESIZING, type VectorFrame, type VectorHorizontalResizing, type VectorResizing, type VectorVerticalResizing } from './types.js';
import { layoutVectorText, vectorTextFamilies, vectorTextHasOutlines } from './text.js';
import { vectorImageHrefSummary } from './image.js';
import type { VectorBrushstrokePaint, VectorBrushstrokePaper, VectorMaskType } from './types.js';
import type { VectorEnvelopeParams } from './appearance.js';

export interface VectorCommandOptions {
	/** Id prefix (default `vector.`); use one per editor when several are registered. */
	prefix?: string;
	/** Palette group (default `Vector`). */
	group?: string;
	/** Command scope. Omit for global commands. */
	scope?: string;
	/**
	 * Loads an image that `vector.traceImage` and the stylise commands (`vector.mosaicImage`, …)
	 * are given by reference instead of as a PNG data URL: an http(s) or asset URL, or a host id
	 * such as a canvas node's. Agents can name an image but cannot write out its bytes, so without
	 * this they can only trace PNGs they produced themselves. Return `null` when there is no such
	 * image; throw (or reject) with a sentence when it cannot be loaded. `maxPixels` is the most the
	 * commands trace: scale larger images down to fit.
	 */
	resolveImage?: VectorImageResolver;
	/**
	 * What `resolveImage` accepts, for the `image` argument's description (default "an image
	 * URL"), e.g. "the id of an image node on the canvas, or an http(s) URL".
	 */
	imageReferences?: string;
}

/** An image a host loaded for a reference: RGBA pixels, or a PNG (data URL or bytes). */
export type VectorResolvedImage = { image: VectorTracePixels } | { png: string | Uint8Array };

/** See `VectorCommandOptions.resolveImage`. */
export type VectorImageResolver = (ref: string, options: { maxPixels: number }) => VectorResolvedImage | null | undefined | Promise<VectorResolvedImage | null | undefined>;

/** A node as listed for agents. */
export interface VectorNodeListing {
	id: string;
	type: 'path' | 'group' | 'text' | 'instance' | 'image';
	name?: string;
	depth: number;
	/** Axis-aligned bounds in document units. */
	bounds: { x: number; y: number; width: number; height: number } | null;
	/** Rotation in degrees, clockwise (ancestors' rotations included). */
	rotation: number;
	visible: boolean;
	locked: boolean;
	selected: boolean;
	fill?: unknown;
	stroke?: unknown;
	strokeWidth?: number;
	/** SVG path data (paths only). */
	d?: string;
	/** An instance's symbol, transform (it may scale and skew) and overrides. */
	symbolId?: string;
	transform?: number[];
	overrides?: unknown;
	/** A text node's text and frame kind (`point`, `area` or `path`); `vector.getText` has the rest. */
	text?: string;
	frame?: 'point' | 'area' | 'path';
	children?: number;
	/** A blend group's options (its steps are listed as children with `blendStep`). */
	blend?: { spacing: string; steps: number; distance: number; orientToSpine: boolean; linear: boolean; spine: boolean; keys: string[] };
	/** An in-between generated by a blend (locked; changes come from its keys). */
	blendStep?: boolean;
	/** The node's live path effects, applied in order. */
	effects?: VectorEffect[];
	/** A live boolean group's operation (its children are the operands). */
	liveBoolean?: VectorBooleanOperation;
	/** An operand's own operation in a live boolean group. */
	booleanOperation?: VectorBooleanOperation;
	/** The fill stack, bottom to top, when the path has more than its `fill` says. */
	fills?: VectorPaintLayer[];
	/** The stroke stack, bottom to top, when the path has more than its `stroke` says. */
	strokes?: VectorStrokeLayer[];
	/** The node's blend mode, when not normal. */
	blendMode?: VectorBlendMode;
	/** The node's visual filters (shadows, glows, blurs, feather). */
	filters?: VectorFilter[];
	/** A frame's rectangle (in its own space), fill and clip (see vector.listFrames). */
	frameRect?: VectorFrame;
	/** A frame child's resizing constraints, when set. */
	resizing?: VectorResizing;
	/** A symmetry group's settings. */
	symmetry?: VectorSymmetry;
	/** A connector's ends and route (see vector.listConnectors). */
	connector?: VectorConnector;
	/** A lens's settings (see vector.setLens). */
	lens?: VectorLens;
	/** A mask group's mask: type, inversion, the mask's id (its first child) and the masked contents. */
	mask?: VectorMaskSummary;
}

const EFFECT_PARAMS_DESCRIPTION =
	'Effect parameters (missing ones keep their value or default). trim: start, end (percent), offset (degrees), mode simultaneous|individual. roundCorners: radius. puckerBloat: amount (−100…100). twist: angle, center {x, y} (offset from the middle). zigzag: size, ridges, smooth. wiggle: size, detail, smooth, speed, correlation, phase, seed, time (seconds). offset: amount, join miter|round|bevel, miterLimit, copies, copyOffset. merge: mode merge|add|subtract|intersect|exclude. repeater: copies (fractions fade the last), offset, position {x, y}, anchor {x, y} (offset from the middle), rotation, scale {x, y} (percent), startOpacity, endOpacity (percent), composite below|above. contour: direction inside|outside|center, steps, offset, fillColor / strokeColor (end colours, null keeps the colour), acceleration (−100…100), join. blockShadow: angle (degrees, 0 right, 90 down), distance, color (null: the shape fill colour), opacity, endOpacity (percent; lower than opacity fades it into a long shadow). extrude: mode parallel|perspective, angle (degrees) and depth (units) for parallel, vanishingPoint {x, y} (offset from the middle) and toward (percent of the way there) for perspective, color (null: the shape fill colour), lightAngle (degrees the light comes from, 0 right, -90 above), shading (percent). bevel: width (units), lightAngle (degrees), shading (percent), color (null: the shape fill colour). envelope: style (a warp preset: arc|arcLower|arcUpper|arch|bulge|shellLower|shellUpper|flag|wave|fish|rise|fisheye|inflate|squeeze|twist, or mesh), bend, horizontal, vertical (percent, −100…100), orientation horizontal|vertical, rows, columns, mesh { us, vs, points } (node space; prefer vector.envelope).';

const fail = (message: string): never => {
	throw new Error(message);
};

const IDS = { type: 'array', items: { type: 'string' }, description: 'Node ids (default: the selection).' } as const;

const PARENT_ID = { type: 'string', description: 'A group to add into, on top of its children (default: the document). Coordinates are the group\'s own space (the document\'s for an unturned top-level group).' } as const;

const ANCHORS = {
	type: 'array',
	items: {
		type: 'object',
		properties: { nodeId: { type: 'string' }, subpath: { type: 'integer', minimum: 0 }, index: { type: 'integer', minimum: 0 } },
		required: ['nodeId', 'subpath', 'index']
	},
	description: 'Anchors as { nodeId, subpath, index } (default: the selected points).'
} as const;

const POINTS = {
	type: 'array',
	items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
	minItems: 1,
	description: 'Polyline [[x, y], …] in document units.'
} as const;

const WIDTH_POINTS = {
	type: ['array', 'null'],
	items: {
		type: 'object',
		properties: {
			t: { type: 'number', minimum: 0, maximum: 1, description: 'Position along each subpath by length (0 start, 1 end).' },
			left: { type: 'number', minimum: 0, description: 'Left side as a multiple of half the stroke width (1 = uniform).' },
			right: { type: 'number', minimum: 0, description: 'Right side (looking along the path, y down).' }
		},
		required: ['t', 'left', 'right']
	},
	description: 'Variable-width profile points, interpolated smoothly (monotone cubic); two points at one `t` make a step. `null` or `[]` strokes at a uniform width.'
} as const;

const BLEND_PROPS = {
	spacing: { type: 'string', enum: ['steps', 'distance', 'smoothColor'], description: 'How in-betweens are spaced (default steps).' },
	steps: { type: 'integer', minimum: 1, maximum: 1000, description: 'In-betweens between each pair of keys (steps spacing; default 5).' },
	distance: { type: 'number', exclusiveMinimum: 0, description: 'Distance between in-betweens along the spine (distance spacing; default 20).' },
	orientToSpine: { type: 'boolean', description: 'Turn the in-betweens with a replaced spine.' },
	linear: { type: 'boolean', description: 'Move anchors in straight lines instead of the rotation-aware morph.' }
} as const;

const checkBlendOptions = (params: Partial<VectorBlendOptions> | undefined) => {
	if (params?.spacing !== undefined && !VECTOR_BLEND_SPACINGS.includes(params.spacing)) fail(`Unknown blend spacing "${params.spacing}".`);
	if (params?.steps !== undefined && !(Number.isFinite(params.steps) && params.steps >= 1)) fail('steps must be at least 1.');
	if (params?.distance !== undefined && !(Number.isFinite(params.distance) && params.distance > 0)) fail('distance must be positive.');
};

const POINT = { type: 'object', properties: { x: { type: 'number' }, y: { type: 'number' } }, required: ['x', 'y'] } as const;

/** Gradient fields shared by paints and `setGradient`. */
const GRADIENT_PROPS = {
	type: { type: 'string', enum: VECTOR_GRADIENT_TYPES, description: 'linear, radial, conic (an angle sweep), reflected (linear mirrored about the start) or diamond.' },
	stops: {
		type: 'array',
		minItems: 1,
		items: {
			type: 'object',
			properties: {
				offset: { type: 'number', minimum: 0, maximum: 1 },
				color: { type: 'string', description: 'A CSS colour.' },
				opacity: { type: 'number', minimum: 0, maximum: 1 },
				midpoint: { type: 'number', minimum: 0.05, maximum: 0.95, description: 'Where between this stop and the next the colours are half-mixed (default 0.5).' }
			},
			required: ['offset', 'color']
		}
	},
	angle: { type: 'number', description: 'Shorthand direction in degrees (0 up, clockwise): linear / reflected direction across the box, conic start angle, diamond turn.' },
	cx: { type: 'number', description: 'Shorthand centre x of radial / conic / diamond gradients, a fraction of the box (default 0.5).' },
	cy: { type: 'number' },
	r: { type: 'number', description: 'Shorthand radius, a fraction of the box (default 0.5).' },
	start: { ...POINT, description: 'Explicit start (centre of radial / conic / diamond), in `units`. Wins over the shorthand.' },
	end: { ...POINT, description: 'Explicit end of the main axis (the radius of radial / conic / diamond).' },
	width: { ...POINT, description: 'End of the secondary axis (aspect and turn of radial / conic / diamond); default square to the main axis, as long.' },
	focal: { ...POINT, description: 'Radial focal point (where t = 0), in `units`.' },
	focalRadius: { type: 'number', minimum: 0, maximum: 0.99, description: 'Radial focal circle radius as a fraction of the radius (SVG fr).' },
	units: { type: 'string', enum: ['objectBoundingBox', 'userSpaceOnUse'], description: 'Space of start / end / width / focal: fractions of the shape box (default) or the node\'s own coordinates.' },
	spread: { type: 'string', enum: VECTOR_GRADIENT_SPREADS, description: 'What paints past the ends: pad (default), reflect or repeat.' },
	interpolation: { type: 'string', enum: VECTOR_GRADIENT_INTERPOLATIONS, description: 'Colour mixing space: srgb (default), linear (light) or oklab.' },
	smoothness: { type: 'number', minimum: 0, maximum: 1, description: 'Bends the ramp along a smooth spline through the stops (0 = straight).' },
	strokeMode: { type: 'string', enum: VECTOR_STROKE_GRADIENT_MODES, description: 'On strokes: within (default, like a fill), along the path or across it.' }
} as const;

const PAINT = {
	description:
		'A CSS colour, `null` for none, or a gradient object: `{ type: "linear" | "radial" | "conic" | "reflected" | "diamond", stops: [{ offset, color, opacity?, midpoint? }] }` plus the shorthand `angle` / `cx, cy, r` or explicit `start`, `end`, `width`, `focal`, `focalRadius`, `units`, and `spread`, `interpolation`, `smoothness`, `strokeMode` (see vector.setGradient).',
	anyOf: [{ type: 'string' }, { type: 'null' }, { type: 'object', properties: GRADIENT_PROPS, required: ['type', 'stops'] }]
} as const;

const BLEND_MODE = {
	type: 'string',
	enum: VECTOR_BLEND_MODES,
	description: 'How it mixes with what is under it (CSS mix-blend-mode names; linear-dodge draws as plus-lighter). Default normal.'
} as const;

/** A fill layer's own fields. */
const FILL_LAYER_PROPS = {
	paint: PAINT,
	opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Layer opacity 0 to 1 (default 1), multiplying the paint\'s own alpha.' },
	blendMode: BLEND_MODE,
	visible: { type: 'boolean', description: 'false hides the layer (kept, not drawn or hit). Default true.' }
} as const;

/** Stroke settings, each stroke layer's own (and the stroke shorthand's). */
const STROKE_SETTING_PROPS = {
	strokeWidth: { type: 'number', minimum: 0, description: 'Stroke width in document units (default 1).' },
	strokeLinecap: { type: 'string', enum: ['butt', 'round', 'square'], description: 'Line cap (default butt).' },
	strokeLinejoin: { type: 'string', enum: ['miter', 'round', 'bevel'], description: 'Line join (default miter).' },
	strokeDasharray: { type: ['array', 'null'], items: { type: 'number', minimum: 0 }, description: 'Dash and gap lengths in document units; null or [] for a solid line.' },
	strokeAlign: { type: 'string', enum: ['center', 'inside', 'outside'], description: 'Where the stroke sits on the outline (closed shapes only; open paths stroke centred). Default center.' },
	startArrow: { type: ['string', 'null'], enum: [...VECTOR_ARROWHEADS, null], description: 'Head at the start of an open path, or null for none.' },
	endArrow: { type: ['string', 'null'], enum: [...VECTOR_ARROWHEADS, null], description: 'Head at the end of an open path, or null for none.' },
	arrowAlign: { type: 'string', enum: ['extend', 'tip'], description: '`extend`: the tip sits past the end point; `tip`: on it, the stroke shortened under the head.' },
	startArrowScale: { type: 'number', exclusiveMinimum: 0, description: 'Start head size as a multiple of the stroke width (default 1).' },
	endArrowScale: { type: 'number', exclusiveMinimum: 0, description: 'End head size as a multiple of the stroke width (default 1).' },
	strokeWidthProfile: WIDTH_POINTS
} as const;

const FILL_LAYER = { type: 'object', properties: FILL_LAYER_PROPS, required: ['paint'], additionalProperties: false } as const;
const STROKE_LAYER = { type: 'object', properties: { ...FILL_LAYER_PROPS, ...STROKE_SETTING_PROPS }, required: ['paint'], additionalProperties: false } as const;

const STYLE_PROPS = {
	fills: { type: 'array', items: FILL_LAYER, description: 'Replace the fill stack, bottom to top (fills draw under strokes). `fill` alone edits the top fill.' },
	strokes: { type: 'array', items: STROKE_LAYER, description: 'Replace the stroke stack, bottom to top, each stroke with its own settings. `stroke` and the stroke settings alone edit the top stroke.' },
	fill: PAINT,
	stroke: PAINT,
	...STROKE_SETTING_PROPS,
	fillRule: { type: 'string', enum: ['nonzero', 'evenodd'], description: 'Which areas count as inside (default nonzero).' }
} as const;

const checkPaint = (paint: unknown, where: string): VectorPaint => {
	if (paint && typeof paint === 'object' && ((paint as { type?: string }).type === 'mesh' || (paint as { type?: string }).type === 'freeform'))
		return sanitizeVectorShadedPaint(paint) ?? fail(`${where} is not a valid mesh or freeform gradient (see vector.setMeshGradient / vector.setFreeformGradient).`);
	if (paint && typeof paint === 'object') return sanitizeVectorGradient(paint) ?? fail(`${where} is not a valid gradient: give a type and at least one stop { offset, color }.`);
	return paint as VectorPaint;
};

const pickStyle = (params: Record<string, unknown>): VectorStyle => {
	const out: Record<string, unknown> = {};
	for (const key of Object.keys(STYLE_PROPS)) if (params[key] !== undefined) out[key] = params[key];
	for (const key of ['fill', 'stroke'] as const) if (out[key] !== undefined) out[key] = checkPaint(out[key], key);
	for (const key of ['fills', 'strokes'] as const) {
		const stack = out[key];
		if (!Array.isArray(stack)) continue;
		stack.forEach((l, i) => {
			if (!l || typeof l !== 'object') fail(`${key}[${i}] must be a layer object { paint, … }.`);
			const layer = l as Record<string, unknown>;
			checkPaint(layer.paint, `${key}[${i}].paint`);
			if (layer.blendMode !== undefined && !isVectorBlendMode(layer.blendMode)) fail(`${key}[${i}].blendMode "${String(layer.blendMode)}" is not one of: ${VECTOR_BLEND_MODES.join(', ')}.`);
		});
	}
	return out as VectorStyle;
};

const check = (result: { ok: boolean; message?: string }) => {
	if (!result.ok) fail(result.message ?? 'The command failed.');
};

/**
 * Palette and agent commands for a vector editor: list, select, add shapes and paths, style,
 * transform, align, arrange, group, boolean operations and SVG import / export. Register them
 * in a `CommandRegistry` and agents get them through `createCommandToolProvider`. Failures
 * throw sentences, which the registry returns as `{ ok: false, code: 'failed', message }`.
 */
export function createVectorCommands(controller: VectorEditorController, options: VectorCommandOptions = {}): CommandSpec[] {
	const prefix = options.prefix ?? 'vector.';
	const group = options.group ?? 'Vector';
	const base = { group, ...(options.scope ? { scope: options.scope } : {}) };
	/** Checks a `parentId` (a group to add into) and turns it into add options. */
	const parentOf = (parentId: string | undefined) => {
		if (parentId === undefined) return {};
		if (controller.getNode(parentId)?.type !== 'group') fail(`"${parentId}" is not a group to add into.`);
		return { parentId };
	};
	const hasSelection = () => (controller.getState().selection.length ? true : 'Nothing is selected.');
	const ids = (params: { ids?: string[] } | undefined) => {
		const list = params?.ids ?? controller.getState().selection;
		for (const id of list) if (!controller.getNode(id)) fail(`There is no node "${id}".`);
		if (!list.length) fail('Nothing is selected; pass ids.');
		return list;
	};
	const enabledFor = (_: unknown, params: { ids?: string[] } | undefined) => (params?.ids?.length ? true : hasSelection());
	const anchorsOf = (refs: VectorAnchorRef[] | undefined): VectorAnchorRef[] => {
		if (!refs) return [...controller.getState().selectedAnchors];
		for (const r of refs) {
			const node = controller.getNode(r.nodeId);
			if (node?.type !== 'path' || !node.subpaths[r.subpath]?.anchors[r.index]) fail(`There is no anchor ${r.index} on subpath ${r.subpath} of "${r.nodeId}".`);
		}
		return refs;
	};

	const list = (): { width: number; height: number; nodes: VectorNodeListing[]; selection: readonly string[]; tool: VectorTool } => {
		const state = controller.getState();
		const out: VectorNodeListing[] = [];
		const visit = (nodes: readonly VectorNode[], depth: number) => {
			for (const n of nodes) {
				const parent = vectorParentMatrix(state.document.nodes, n.id) ?? IDENTITY_MATRIX;
				const b = vectorNodeBounds(n, parent);
				out.push({
					id: n.id,
					type: n.type,
					...(n.name ? { name: n.name } : {}),
					depth,
					rotation: Math.round(vectorNodeRotation(n, parent) * 100) / 100,
					bounds: b && { x: Math.round(b.x * 100) / 100, y: Math.round(b.y * 100) / 100, width: Math.round(b.width * 100) / 100, height: Math.round(b.height * 100) / 100 },
					visible: n.visible !== false,
					locked: !!n.locked,
					selected: state.selection.includes(n.id),
					...(n.type === 'path'
						? { fill: n.fill ?? null, stroke: n.stroke ?? null, strokeWidth: n.strokeWidth ?? 1, d: vectorPathData(n, 2) }
						: n.type === 'text'
							? { fill: n.fill ?? null, stroke: n.stroke ?? null, strokeWidth: n.strokeWidth ?? 1, text: n.text, frame: n.frame.kind }
							: n.type === 'instance'
								? { symbolId: n.symbolId, ...(n.transform ? { transform: [...n.transform] } : {}), ...(n.overrides ? { overrides: n.overrides } : {}) }
								: n.type === 'image'
									? { href: vectorImageHrefSummary(n.href), box: { x: n.x, y: n.y, width: n.width, height: n.height }, ...(n.preserveAspectRatio ? { preserveAspectRatio: n.preserveAspectRatio } : {}), ...(n.transform ? { transform: [...n.transform] } : {}) }
									: { children: n.children.length }),
					...(n.type === 'group' && n.blend
						? { blend: { ...resolveVectorBlendOptions(n.blend), spine: !!n.blend.spine, keys: vectorBlendKeys(n).map((k) => k.id) } }
						: {}),
					...(n.blendStep ? { blendStep: true } : {}),
					...(n.effects?.length ? { effects: n.effects } : {}),
					...(n.type === 'group' && n.liveBoolean ? { liveBoolean: n.liveBoolean } : {}),
					...(n.booleanOperation ? { booleanOperation: n.booleanOperation } : {}),
					...((n.type === 'path' || n.type === 'text') && Array.isArray(n.fills) ? { fills: n.fills } : {}),
					...((n.type === 'path' || n.type === 'text') && Array.isArray(n.strokes) ? { strokes: n.strokes } : {}),
					...(n.blendMode && n.blendMode !== 'normal' ? { blendMode: n.blendMode } : {}),
					...(n.filters?.length ? { filters: n.filters } : {}),
					...(isVectorMaskGroup(n) ? { mask: vectorMaskSummary(n)! } : {}),
					...(isVectorFrame(n) ? { frameRect: n.frame } : {}),
					...(n.resizing ? { resizing: n.resizing } : {}),
					...(n.type === 'path' && n.connector ? { connector: n.connector } : {}),
					...(n.type === 'group' && n.symmetry ? { symmetry: n.symmetry } : {}),
					...(n.type === 'path' && n.lens ? { lens: n.lens } : {})
				});
				if (n.type === 'group') visit(n.children, depth + 1);
			}
		};
		visit(state.document.nodes, 0);
		return { width: state.document.width, height: state.document.height, nodes: out, selection: state.selection, tool: state.tool };
	};

	/** A node's appearance as agents read it: stacks (paths), blend mode, opacity and filters. */
	const appearanceOf = (id: string) => {
		const n = controller.getNode(id) ?? fail(`There is no node "${id}".`);
		return {
			id: n.id,
			type: n.type,
			...(n.type === 'path' ? { fills: vectorFills(n), strokes: vectorStrokes(n), fillRule: n.fillRule ?? 'nonzero' } : {}),
			blendMode: n.blendMode ?? 'normal',
			opacity: n.opacity ?? 1,
			filters: n.filters ?? []
		};
	};
	const pathOf = (id: string) => {
		const n = controller.getNode(id) ?? fail(`There is no node "${id}". Call vector.list for ids.`);
		if (n.type !== 'path') fail(`"${id}" is ${n.type === 'image' ? 'an image' : `a ${n.type}`}; fills and strokes belong to paths (pass a path id, or use ids on vector.addFill / vector.addStroke for every path inside).`);
		return n as Extract<VectorNode, { type: 'path' }>;
	};
	const layerIndex = (id: string, kind: 'fill' | 'stroke', index: number, key = 'index') => {
		const stack = kind === 'fill' ? vectorFills(pathOf(id)) : vectorStrokes(pathOf(id));
		if (!Number.isInteger(index) || !stack[index]) fail(`${key} ${index} is out of range: "${id}" has ${stack.length} ${kind}${stack.length === 1 ? '' : 's'} (0 is the bottom). Read them with vector.getAppearance.`);
	};
	const stackResult = (id: string, kind: 'fill' | 'stroke') => (kind === 'fill' ? { id, fills: vectorFills(pathOf(id)) } : { id, strokes: vectorStrokes(pathOf(id)) });
	const layerPatchOf = (params: Record<string, unknown>, keys: readonly string[]) => {
		const out: Record<string, unknown> = {};
		for (const key of keys) if (params[key] !== undefined) out[key] = key === 'paint' ? checkPaint(params[key], 'paint') : params[key];
		return out;
	};
	const pathsUnder = (list: readonly string[]) => {
		const out: string[] = [];
		const walk = (n: VectorNode) => (n.type === 'group' ? n.children.forEach(walk) : n.type === 'instance' ? undefined : out.push(n.id));
		for (const id of list) walk(controller.getNode(id)!);
		return out;
	};
	const FILL_KEYS = Object.keys(FILL_LAYER_PROPS);
	const STROKE_KEYS = [...FILL_KEYS, ...Object.keys(STROKE_SETTING_PROPS)];
	const layerCommands = (kind: 'fill' | 'stroke'): CommandSpec[] => {
		const Kind = kind === 'fill' ? 'Fill' : 'Stroke';
		const props = kind === 'fill' ? FILL_LAYER_PROPS : { ...FILL_LAYER_PROPS, ...STROKE_SETTING_PROPS };
		const keys = kind === 'fill' ? FILL_KEYS : STROKE_KEYS;
		const NODE = { type: 'string', description: 'Id of the path (from vector.list).' } as const;
		const INDEX = { type: 'integer', minimum: 0, description: `Position of the ${kind} in the path's ${kind} stack, 0 at the bottom (from vector.getAppearance).` } as const;
		const listKey = `${kind}s`;
		return [
			{
				...base,
				id: `${prefix}add${Kind}`,
				label: `Add ${Kind}`,
				keywords: ['appearance', 'layer', kind, 'stack', 'multiple', 'paint'],
				description:
					kind === 'fill'
						? 'Adds a fill layer to paths (groups: every path inside), on top of the fill stack or at `index`. Fills draw bottom to top, all under the strokes. Returns each path\'s new fill stack.'
						: 'Adds a stroke layer to paths (groups: every path inside), on top of the stroke stack or at `index`, with its own width, alignment, dashes, caps, joins, arrowheads and profile (unset settings come from the stack\'s current top stroke). Strokes draw bottom to top, over every fill. Returns each path\'s new stroke stack.',
				params: {
					type: 'object',
					properties: {
						ids: { ...IDS, description: 'Paths or groups to add it to (default: the selection; groups give every path inside).' },
						...props,
						paint: { ...PAINT, description: `${PAINT.description} Default ${kind === 'fill' ? '#808080' : '#000000'}.` },
						index: { type: 'integer', minimum: 0, description: `Where in the stack to put it, 0 at the bottom (default: on top).` }
					},
					additionalProperties: false
				},
				undoable: true,
				enabled: enabledFor,
				run: (_ctx: unknown, params: ({ ids?: string[]; index?: number } & Record<string, unknown>) | undefined) => {
					const targets = ids(params);
					check(controller.addPaintLayer(kind, layerPatchOf(params ?? {}, keys), { ids: targets, index: params?.index }));
					return { nodes: pathsUnder(targets).map((id) => stackResult(id, kind)) };
				}
			},
			{
				...base,
				id: `${prefix}update${Kind}`,
				label: `Edit ${Kind}`,
				keywords: ['appearance', 'layer', kind, 'opacity', 'blend', 'hide', 'show'],
				description: `Changes ${kind} \`index\` of path \`nodeId\`: ${kind === 'fill' ? 'paint, opacity, blend mode, visibility' : 'paint, opacity, blend mode, visibility and any stroke setting (null removes an arrowhead, dashes or a profile)'}. Missing fields keep their value. Returns the path's ${kind} stack.`,
				params: { type: 'object', properties: { nodeId: NODE, index: INDEX, ...props }, required: ['nodeId', 'index'], additionalProperties: false },
				undoable: true,
				run: (_ctx: unknown, params: { nodeId: string; index: number } & Record<string, unknown>) => {
					layerIndex(params.nodeId, kind, params.index);
					const patch = layerPatchOf(params, keys);
					if (!Object.keys(patch).length) fail(`Pass at least one of: ${keys.join(', ')}.`);
					check(controller.updatePaintLayer(kind, params.index, patch, { ids: [params.nodeId] }));
					return stackResult(params.nodeId, kind);
				}
			},
			{
				...base,
				id: `${prefix}remove${Kind}`,
				label: `Remove ${Kind}`,
				keywords: ['appearance', 'layer', kind, 'delete'],
				description: `Removes ${kind} \`index\` from path \`nodeId\`. Returns the path's remaining ${kind} stack.`,
				params: { type: 'object', properties: { nodeId: NODE, index: INDEX }, required: ['nodeId', 'index'], additionalProperties: false },
				undoable: true,
				run: (_ctx: unknown, params: { nodeId: string; index: number }) => {
					layerIndex(params.nodeId, kind, params.index);
					check(controller.removePaintLayer(kind, params.index, { ids: [params.nodeId] }));
					return stackResult(params.nodeId, kind);
				}
			},
			{
				...base,
				id: `${prefix}move${Kind}`,
				label: `Reorder ${Kind}s`,
				keywords: ['appearance', 'layer', kind, 'order', 'reorder', 'stack'],
				description: `Moves ${kind} \`index\` of path \`nodeId\` to position \`to\` in its ${kind} stack (0 is the bottom). Returns the reordered ${listKey}.`,
				params: {
					type: 'object',
					properties: { nodeId: NODE, index: INDEX, to: { type: 'integer', minimum: 0, description: `New position, 0 at the bottom (clamped to the stack).` } },
					required: ['nodeId', 'index', 'to'],
					additionalProperties: false
				},
				undoable: true,
				run: (_ctx: unknown, params: { nodeId: string; index: number; to: number }) => {
					layerIndex(params.nodeId, kind, params.index);
					check(controller.movePaintLayer(kind, params.index, params.to, { ids: [params.nodeId] }));
					return stackResult(params.nodeId, kind);
				}
			}
		];
	};
	const FILTER_PARAMS = {
		type: 'object',
		description:
			'Filter parameters (missing ones keep their value or default; lengths in document units). dropShadow / innerShadow: color (CSS), opacity (0 to 1), offsetX, offsetY, blur (radius; reaches about 1.5 times it), spread (inner: choke). outerGlow / innerGlow: color, opacity, blur, spread. layerBlur: radius. feather: radius (edge fade width).',
		properties: {
			color: { type: 'string', description: 'Shadow or glow colour (CSS).' },
			opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Shadow or glow opacity, 0 to 1.' },
			offsetX: { type: 'number', description: 'Shadow offset to the right, document units.' },
			offsetY: { type: 'number', description: 'Shadow offset downwards, document units.' },
			blur: { type: 'number', minimum: 0, description: 'Shadow or glow blur radius, document units.' },
			spread: { type: 'number', minimum: 0, description: 'Grows the silhouette before blurring (inner shadow and glow: chokes inwards).' },
			radius: { type: 'number', minimum: 0, description: 'Layer blur radius, or feather width, document units.' }
		},
		additionalProperties: false
	} as const;
	const checkFilterParams = (type: VectorFilterType, params: Record<string, unknown> | undefined) => {
		const allowed = vectorFilterParamKeys(type);
		for (const key of Object.keys(params ?? {})) if (!allowed.includes(key)) fail(`${type} has no parameter "${key}"; it takes ${allowed.join(', ')}.`);
	};
	const filtersResult = (id: string) => ({ id, filters: controller.getNode(id)?.filters ?? [] });
	const filterOf = (nodeId: string, filterId: string) => {
		const node = controller.getNode(nodeId) ?? fail(`There is no node "${nodeId}".`);
		return node.filters?.find((f) => f.id === filterId) ?? fail(`Node "${nodeId}" has no filter "${filterId}"; it has ${(node.filters ?? []).map((f) => `"${f.id}" (${f.type})`).join(', ') || 'none'}.`);
	};
	const maskResult = (id: string) => ({ id, mask: vectorMaskSummary(controller.getNode(id)) ?? fail(`"${id}" is not a mask group.`) });
	/** Checks the objects a mask is made of before anything changes. */
	const maskInputs = (params: { ids?: string[]; maskId?: string } | undefined) => {
		const list = [...new Set(ids(params))];
		if (list.length < 2) fail(`Masking needs at least two objects (the mask and what it masks); got ${list.length}. Pass ids, or select more.`);
		for (const id of list) if (controller.getNode(id)!.locked) fail(`"${id}" is locked; ask the user to unlock it, or leave it out of ids.`);
		if (params?.maskId !== undefined && !list.includes(params.maskId)) fail(`maskId "${params.maskId}" must be one of ids (${list.map((id) => `"${id}"`).join(', ')}).`);
		return list;
	};
	const maskTargets = (params: { ids?: string[] } | undefined) => {
		const list = ids(params);
		const groups = list.map((id) => controller.getNode(id)).filter((n) => isVectorMaskGroup(n));
		if (!groups.length) fail(`None of ${list.map((id) => `"${id}"`).join(', ')} is a mask group. Mask groups have a \`mask\` in vector.list; make one with vector.makeClippingMask or vector.makeOpacityMask.`);
		return groups.map((g) => g!.id);
	};
	const MASK_INPUT = {
		ids: { ...IDS, description: 'The objects to mask with, two or more sharing a parent (default: the selection). The topmost becomes the mask unless maskId says otherwise.' },
		maskId: { type: 'string', description: 'Which of ids is the mask (default: the topmost).' },
		invert: { type: 'boolean', description: 'Show the contents only where the mask hides them (default false).' }
	} as const;
	const maskCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}makeClippingMask`,
			label: 'Make Clipping Mask',
			keywords: ['mask', 'clip', 'clipping', 'clip path', 'crop', 'inside'],
			shortcut: 'Mod+7',
			description:
				'Groups objects into a clipping mask group: the mask (the topmost object, or maskId) moves to the bottom of the new group and the others show only inside its outline (its paint is not drawn; every path in it counts, by its fill rule). Hit-testing, bounds, snapping and booleans use the clipped result. One undo step. Returns { id, mask: { type, invert, maskId, contents, enabled } }.',
			params: { type: 'object', properties: MASK_INPUT, additionalProperties: false },
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; maskId?: string; invert?: boolean } | undefined) => {
				const list = maskInputs(params);
				const r = controller.makeMask('clip', { ids: list, ...(params?.maskId ? { maskId: params.maskId } : {}), invert: params?.invert });
				if (!r.ok) fail(r.message);
				return maskResult((r as { id: string }).id);
			}
		},
		{
			...base,
			id: `${prefix}makeOpacityMask`,
			label: 'Make Opacity Mask',
			keywords: ['mask', 'opacity mask', 'alpha', 'luminance', 'fade', 'gradient mask', 'soft mask'],
			description:
				'Groups objects into an opacity mask group: the mask (the topmost object, or maskId) moves to the bottom of the new group and hides the others where it is dark (luminance: white shows, black hides) or transparent (alpha). A gradient mask fades the contents. One undo step. Returns { id, mask: { type, invert, maskId, contents, enabled } }.',
			params: {
				type: 'object',
				properties: { ...MASK_INPUT, type: { type: 'string', enum: ['luminance', 'alpha'], description: 'luminance (by brightness, the default) or alpha (by opacity).' } },
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; maskId?: string; invert?: boolean; type?: 'alpha' | 'luminance' } | undefined) => {
				const list = maskInputs(params);
				const r = controller.makeMask(params?.type ?? 'luminance', { ids: list, ...(params?.maskId ? { maskId: params.maskId } : {}), invert: params?.invert });
				if (!r.ok) fail(r.message);
				return maskResult((r as { id: string }).id);
			}
		},
		{
			...base,
			id: `${prefix}setMaskOptions`,
			label: 'Mask Options…',
			keywords: ['mask', 'clip', 'invert', 'alpha', 'luminance', 'opacity mask'],
			description:
				'Changes how mask groups mask: `type` clip (by outline), alpha or luminance, `invert`, and `enabled` (false hides the mask so the contents draw whole; true shows it again). Pass at least one. One undo step. Returns { groups: [{ id, mask }] }.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Mask group ids (default: the selection).' },
					type: { type: 'string', enum: ['clip', 'alpha', 'luminance'], description: 'clip (the mask\'s outline), alpha (its opacity) or luminance (its brightness).' },
					invert: { type: 'boolean', description: 'true: show the contents where the mask hides them.' },
					enabled: { type: 'boolean', description: 'false: turn the mask off (it is hidden and the contents draw whole); true: on again.' }
				},
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; type?: VectorMaskType; invert?: boolean; enabled?: boolean } | undefined) => {
				if (params?.type === undefined && params?.invert === undefined && params?.enabled === undefined) fail('Pass at least one of type, invert, enabled.');
				const groups = maskTargets(params);
				const patch = { ...(params?.type ? { type: params.type } : {}), ...(params?.invert !== undefined ? { invert: params.invert } : {}), ...(params?.enabled !== undefined ? { enabled: params.enabled } : {}) };
				check(controller.setMaskOptions(patch, { ids: groups }));
				return { groups: groups.map(maskResult) };
			}
		},
		{
			...base,
			id: `${prefix}releaseMask`,
			label: 'Release Mask',
			keywords: ['mask', 'clip', 'release', 'unmask', 'remove mask'],
			shortcut: 'Mod+Alt+7',
			description:
				'Releases mask groups: the mask goes back on top of the contents and draws as itself again; the group is replaced by its children unless it has filters, a blend mode or path effects (then it stays a plain group). One undo step. Returns { ids } of the released objects (the mask last).',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Mask group ids (default: the selection).' } }, additionalProperties: false },
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const groups = maskTargets(params);
				return { ids: controller.releaseMask({ ids: groups }) };
			}
		}
	];
	const appearanceCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}getAppearance`,
			label: 'Get Appearance',
			readOnly: true,
			keywords: ['appearance', 'fills', 'strokes', 'blend mode', 'filters', 'shadow'],
			description:
				'Reads a node\'s appearance: for paths the fill and stroke stacks (bottom to top, each with paint, opacity, blendMode, visible and, for strokes, their settings) and fill rule; for any node its blend mode, opacity and filters (with ids). Use the indexes and ids with the fill, stroke and filter commands.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'Node id (from vector.list).' } }, required: ['id'], additionalProperties: false },
			run: (_ctx: unknown, params: { id: string }) => appearanceOf(params.id)
		},
		...layerCommands('fill'),
		...layerCommands('stroke'),
		{
			...base,
			id: `${prefix}setBlendMode`,
			label: 'Blend Mode…',
			keywords: ['blend', 'multiply', 'screen', 'overlay', 'mix-blend-mode', 'composite'],
			description: 'Sets how whole nodes (paths or groups, with everything they draw) mix with what is under them. `normal` removes it. Returns each node\'s blend mode.',
			params: {
				type: 'object',
				properties: { ids: IDS, blendMode: { ...BLEND_MODE, description: 'The blend mode (CSS mix-blend-mode names; linear-dodge draws as plus-lighter).' } },
				required: ['blendMode'],
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; blendMode: VectorBlendMode }) => {
				const targets = ids(params);
				check(controller.setBlendMode(params.blendMode, { ids: targets }));
				return { nodes: targets.map((id) => ({ id, blendMode: controller.getNode(id)?.blendMode ?? 'normal' })) };
			}
		},
		{
			...base,
			id: `${prefix}addFilter`,
			label: 'Add Filter…',
			keywords: ['filter', 'drop shadow', 'inner shadow', 'glow', 'blur', 'feather', 'effect', 'appearance'],
			description:
				'Adds a visual filter `type` (dropShadow, innerShadow, outerGlow, innerGlow, layerBlur, feather) to nodes (paths or groups), at the end of each filter stack or at `index`. Filters never change geometry (bounds and hit-testing ignore them) and export as SVG filters. Returns each node\'s new filter id and its filter stack.',
			params: {
				type: 'object',
				properties: {
					type: { type: 'string', enum: VECTOR_FILTER_TYPES, description: 'The filter type.' },
					params: FILTER_PARAMS,
					index: { type: 'integer', minimum: 0, description: 'Position in the stack (default: last).' },
					ids: IDS
				},
				required: ['type'],
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { type: VectorFilterType; params?: Record<string, unknown>; index?: number; ids?: string[] }) => {
				if (!VECTOR_FILTER_TYPES.includes(params.type)) fail(`Unknown filter type "${params.type}"; use one of ${VECTOR_FILTER_TYPES.join(', ')}.`);
				checkFilterParams(params.type, params.params);
				const targets = ids(params);
				const created = controller.addFilter(params.type, { ids: targets, params: params.params, index: params.index });
				if (!created.length) fail('Nothing to add the filter to (blend steps take no filters).');
				return { nodes: targets.map((id, i) => ({ filterId: created[i], ...filtersResult(id) })) };
			}
		},
		{
			...base,
			id: `${prefix}updateFilter`,
			label: 'Edit Filter…',
			keywords: ['filter', 'shadow', 'glow', 'blur', 'feather', 'enable', 'disable'],
			description: 'Changes filter `filterId` of node `nodeId`: its `params` (merged; only the keys its type takes) and whether it is `enabled`. Returns the node\'s filter stack.',
			params: {
				type: 'object',
				properties: {
					nodeId: { type: 'string', description: 'Node id.' },
					filterId: { type: 'string', description: 'Filter id (from vector.addFilter or vector.getAppearance).' },
					params: FILTER_PARAMS,
					enabled: { type: 'boolean', description: 'false turns the filter off (kept in the stack).' }
				},
				required: ['nodeId', 'filterId'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { nodeId: string; filterId: string; params?: Record<string, unknown>; enabled?: boolean }) => {
				const filter = filterOf(params.nodeId, params.filterId);
				checkFilterParams(filter.type, params.params);
				if (params.params === undefined && params.enabled === undefined) fail('Pass params or enabled.');
				check(controller.updateFilter(params.nodeId, params.filterId, { params: params.params, enabled: params.enabled }));
				return filtersResult(params.nodeId);
			}
		},
		{
			...base,
			id: `${prefix}removeFilter`,
			label: 'Remove Filter',
			keywords: ['filter', 'delete', 'shadow', 'blur'],
			description: 'Removes filter `filterId` from node `nodeId`. Returns the node\'s remaining filters.',
			params: {
				type: 'object',
				properties: { nodeId: { type: 'string', description: 'Node id.' }, filterId: { type: 'string', description: 'Filter id.' } },
				required: ['nodeId', 'filterId'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { nodeId: string; filterId: string }) => {
				filterOf(params.nodeId, params.filterId);
				check(controller.removeFilter(params.nodeId, params.filterId));
				return filtersResult(params.nodeId);
			}
		},
		{
			...base,
			id: `${prefix}moveFilter`,
			label: 'Reorder Filters',
			keywords: ['filter', 'order', 'reorder'],
			description: 'Moves filter `filterId` of node `nodeId` to position `index` of its stack. Order matters within a kind: later drop shadows draw over earlier ones, later inner effects over earlier ones. Returns the reordered filters.',
			params: {
				type: 'object',
				properties: {
					nodeId: { type: 'string', description: 'Node id.' },
					filterId: { type: 'string', description: 'Filter id.' },
					index: { type: 'integer', minimum: 0, description: 'New position, 0 first (clamped to the stack).' }
				},
				required: ['nodeId', 'filterId', 'index'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { nodeId: string; filterId: string; index: number }) => {
				filterOf(params.nodeId, params.filterId);
				check(controller.moveFilter(params.nodeId, params.filterId, params.index));
				return filtersResult(params.nodeId);
			}
		}
	];


	// --- Text ----------------------------------------------------------------
	const round = (n: number) => Math.round(n * 100) / 100;
	/** A text node as agents read it: text, styles as ranges, frame, laid-out lines and bounds. */
	const textSummary = (id: string) => {
		const n = controller.getNode(id) ?? fail(`There is no node "${id}".`);
		if (n.type !== 'text') fail(`"${id}" is a ${n.type}, not text; vector.list shows each node's type.`);
		const t = n as VectorTextNode;
		const layout = layoutVectorText(t);
		const parent = vectorParentMatrix(controller.getDocument().nodes, id) ?? IDENTITY_MATRIX;
		const b = vectorNodeBounds(t, parent);
		let at = 0;
		const runs = (t.runs ?? []).flatMap((r) => {
			const range = { start: at, end: at + r.length };
			at += r.length;
			return Object.keys(r.style).length ? [{ ...range, style: r.style }] : [];
		});
		return {
			id,
			text: t.text,
			font: t.font,
			runs,
			paragraph: t.paragraph ?? {},
			frame: t.frame,
			orientation: t.orientation ?? 'horizontal',
			fill: t.fill ?? null,
			stroke: t.stroke ?? null,
			lines: layout.lines.map((l) => ({ start: l.start, end: l.end, text: t.text.slice(l.start, l.end) })),
			bounds: b && { x: round(b.x), y: round(b.y), width: round(b.width), height: round(b.height) },
			overflow: layout.overflow,
			outlines: vectorTextHasOutlines(),
			shaper: layout.shaper,
			missingFonts: layout.missingFonts
		};
	};
	const FONT_PROPS = {
		fontFamily: { type: 'string', description: 'Font family name ("Inter", "serif"). A family the text shaper lacks draws in a fallback and is listed in missingFonts (vector.listFonts shows what it has).' },
		fontWeight: { type: 'integer', minimum: 1, maximum: 1000, description: 'CSS weight: 400 regular, 700 bold.' },
		italic: { type: 'boolean', description: 'Italic (default false).' },
		fontSize: { type: 'number', minimum: 0.5, maximum: 5000, description: 'Size in document units (default 24).' },
		tracking: { type: ['number', 'null'], minimum: -1000, maximum: 10000, description: 'Letter spacing in 1/1000 em (0 default; null clears).' },
		leading: { type: ['number', 'null'], minimum: 0, maximum: 10000, description: 'Baseline-to-baseline distance in document units; null for auto (autoLeading × size).' },
		baselineShift: { type: ['number', 'null'], minimum: -5000, maximum: 5000, description: 'Raises (positive) or lowers the text, document units (0 default).' },
		underline: { type: 'boolean', description: 'Underline.' },
		strikethrough: { type: 'boolean', description: 'Strike through.' },
		upright: { type: 'boolean', description: 'Vertical text only: Latin and other horizontal-script characters stand upright, one under the other, instead of turned sideways (default false).' }
	} as const;
	const ORIENTATION = {
		type: 'string',
		enum: ['horizontal', 'vertical'],
		description: 'horizontal (default): lines left to right, stacked down. vertical: columns top to bottom, stacked right to left; CJK stands upright, Latin turns sideways unless styled upright. Point and area text only.'
	} as const;
	const PARAGRAPH_PROPS = {
		align: { type: 'string', enum: ['left', 'center', 'right', 'justify'], description: 'Alignment (default left). justify stretches area text lines but the last of a paragraph, and spreads path text over the path.' },
		autoLeading: { type: ['number', 'null'], minimum: 0.1, maximum: 10, description: 'Auto leading as a multiple of the font size (default 1.2).' },
		firstLineIndent: { type: ['number', 'null'], description: 'Extra indent of each paragraph\'s first line, document units.' },
		startIndent: { type: ['number', 'null'], description: 'Indent from the start edge, document units.' },
		endIndent: { type: ['number', 'null'], description: 'Indent from the end edge, document units.' },
		spaceBefore: { type: ['number', 'null'], description: 'Space above each paragraph but the first, document units.' },
		spaceAfter: { type: ['number', 'null'], description: 'Space below each paragraph, document units.' }
	} as const;
	const PATH_TEXT_PROPS = {
		start: { type: 'number', minimum: 0, description: 'Margin from the path\'s start where the text may begin (default 0).' },
		end: { type: 'number', minimum: 0, description: 'Margin from the path\'s end (default 0).' },
		flip: { type: 'boolean', description: 'Run the text the other way along the path, on its other side.' },
		orientation: { type: 'string', enum: ['rotate', 'upright'], description: 'rotate (default): characters turn with the path; upright: they stay level.' },
		baseline: { type: 'string', enum: ['baseline', 'ascender', 'descender', 'center'], description: 'What sits on the path (default baseline; ascender hangs the text below it).' }
	} as const;
	const RANGE_PROPS = {
		start: { type: 'integer', minimum: 0, description: 'Start of the range in UTF-16 code units (default 0; vector.getText gives the text and its runs).' },
		end: { type: 'integer', minimum: 0, description: 'End of the range, exclusive (default the text\'s length).' }
	} as const;
	const pick = (params: Record<string, unknown>, keys: readonly string[]) => {
		const out: Record<string, unknown> = {};
		for (const k of keys) if (params[k] !== undefined) out[k] = params[k];
		return out;
	};
	const textCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listFonts`,
			label: 'List Fonts',
			readOnly: true,
			keywords: ['font', 'typeface', 'family', 'text'],
			description:
				'Lists the font families the text shaper can draw, which shaper it is, and whether it gives glyph outlines (needed for Create Outlines, and for path effects and envelopes on text). Returns { shaper, outlines, families }.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => ({ shaper: controller.getTextShaper().id, outlines: vectorTextHasOutlines(), families: vectorTextFamilies() })
		},
		{
			...base,
			id: `${prefix}addText`,
			label: 'Add Text…',
			keywords: ['text', 'type', 'label', 'title', 'headline', 'caption', 'paragraph', 'words'],
			description:
				'Adds text: point text whose first baseline starts at (x, y), area text wrapped in a box (x, y, width, height), or text along `path` (SVG path data, document units). textOrientation vertical sets point or area text in columns running down, right to left: (x, y) is then the top of the first column\'s centre line, and area text fills its box from the right edge. Paragraphs are separated by "\\n". Paint defaults to black with no stroke; style it with fill / stroke here or vector.setStyle. One undo step. Returns vector.getText\'s summary of the new text (id, lines, bounds, overflow).',
			params: {
				type: 'object',
				properties: {
					text: { type: 'string', description: 'The text; "\\n" starts a new paragraph.' },
					x: { type: 'number', description: 'Point text: x of the first baseline\'s start; area text: the box\'s left (default 0).' },
					y: { type: 'number', description: 'Point text: y of the first baseline; area text: the box\'s top (default 0).' },
					width: { type: 'number', minimum: 0, description: 'Area text: the box width (with height).' },
					height: { type: 'number', minimum: 0, description: 'Area text: the box height; lines below it are hidden (overflow).' },
					path: { type: 'string', description: 'Text on a path: SVG path data of the line the text follows (its first subpath).' },
					...PATH_TEXT_PROPS,
					font: { type: 'object', properties: FONT_PROPS, additionalProperties: false, description: 'Character style (default the editor\'s text defaults: 24 sans-serif).' },
					paragraph: { type: 'object', properties: PARAGRAPH_PROPS, additionalProperties: false, description: 'Paragraph style.' },
					textOrientation: { ...ORIENTATION, description: `${ORIENTATION.description} Named textOrientation because orientation is the path text option.` },
					name: { type: 'string', description: 'Layer name (default the text\'s start).' },
					fill: PAINT,
					stroke: PAINT,
					strokeWidth: { type: 'number', minimum: 0, description: 'Stroke width (default 1).' },
					parentId: { type: 'string', description: 'A group (frame, master page, symmetry group) to add it into, on top of its children (default: the top of the document). On a master page, {page} and {pages} show each page\'s number and the page count.' }
				},
				required: ['text'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: Record<string, unknown> & { text: string }) => {
				const pathOptions = pick(params, Object.keys(PATH_TEXT_PROPS));
				if (params.path === undefined && Object.keys(pathOptions).length) fail(`${Object.keys(pathOptions).join(', ')} only apply to text on a path; pass path too.`);
				if ((params.width === undefined) !== (params.height === undefined)) fail('Area text needs both width and height; leave both out for point text.');
				let id = '';
				try {
					id = controller.addText({
						text: params.text,
						...pick(params, ['x', 'y', 'width', 'height', 'name', 'strokeWidth']),
						...(params.path !== undefined ? { path: params.path as string, pathOptions } : {}),
						...(params.font ? { font: params.font as Record<string, unknown> } : {}),
						...(params.paragraph ? { paragraph: params.paragraph as Record<string, unknown> } : {}),
						...(params.textOrientation !== undefined ? { orientation: params.textOrientation as 'horizontal' | 'vertical' } : {}),
						...(params.fill !== undefined ? { fill: checkPaint(params.fill, 'fill') } : {}),
						...(params.stroke !== undefined ? { stroke: checkPaint(params.stroke, 'stroke') } : {})
					}, parentOf(params.parentId as string | undefined));
				} catch (e) {
					fail(e instanceof Error ? e.message : String(e));
				}
				return textSummary(id);
			}
		},
		{
			...base,
			id: `${prefix}getText`,
			label: 'Get Text',
			readOnly: true,
			keywords: ['text', 'type', 'read', 'font', 'runs'],
			description:
				'Reads a text node: its text, base font, runs (styled ranges as { start, end, style } in UTF-16 code units; style fields override the font, fill a range\'s colour), paragraph style, frame (point / area / path), orientation (horizontal / vertical), fill and stroke, the laid-out lines (start, end, text), document bounds, overflow (text that does not fit its box or path), whether it draws as outlines, the shaper and missing fonts. Use the ranges with vector.setText and vector.setTextStyle.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'Text node id (from vector.list).' } }, required: ['id'], additionalProperties: false },
			run: (_ctx: unknown, params: { id: string }) => textSummary(params.id)
		},
		{
			...base,
			id: `${prefix}setText`,
			label: 'Set Text…',
			keywords: ['text', 'type', 'edit', 'replace', 'insert', 'delete'],
			description:
				'Replaces [start, end) of a text node\'s text with `text` (default the whole text; start = end inserts). Inserted characters take the style of the character before them. One undo step. Returns the text summary (vector.getText).',
			params: {
				type: 'object',
				properties: { id: { type: 'string', description: 'Text node id.' }, text: { type: 'string', description: 'The new characters ("" deletes the range).' }, ...RANGE_PROPS },
				required: ['id', 'text'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string; text: string; start?: number; end?: number }) => {
				check(controller.setText(params.id, params.text, { start: params.start, end: params.end }));
				return textSummary(params.id);
			}
		},
		{
			...base,
			id: `${prefix}setTextStyle`,
			label: 'Character Style…',
			keywords: ['font', 'bold', 'italic', 'size', 'tracking', 'kerning', 'leading', 'underline', 'colour', 'color', 'text'],
			description:
				'Sets character style fields (and `fill`, a colour or gradient for those characters) over [start, end) of a text node; the whole text (the default) changes the node\'s own font and fill. null clears tracking, leading and baseline shift. One undo step. Returns the text summary with its runs.',
			params: {
				type: 'object',
				properties: { id: { type: 'string', description: 'Text node id.' }, ...RANGE_PROPS, ...FONT_PROPS, fill: { ...PAINT, description: 'Paint of these characters (the whole text: the node\'s fill).' } },
				required: ['id'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: Record<string, unknown> & { id: string; start?: number; end?: number }) => {
				const patch = pick(params, [...Object.keys(FONT_PROPS), 'fill']);
				if (!Object.keys(patch).length) fail(`Pass at least one of ${[...Object.keys(FONT_PROPS), 'fill'].join(', ')}.`);
				if (patch.fill !== undefined) patch.fill = checkPaint(patch.fill, 'fill');
				check(controller.setTextStyle(params.id, patch, { start: params.start, end: params.end }));
				return textSummary(params.id);
			}
		},
		{
			...base,
			id: `${prefix}setParagraphStyle`,
			label: 'Paragraph Style…',
			keywords: ['align', 'centre', 'center', 'justify', 'indent', 'spacing', 'leading', 'paragraph'],
			description: 'Sets paragraph fields of a text node (all its paragraphs): align, autoLeading, indents and spacing; null clears one. One undo step. Returns the text summary.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'Text node id.' }, ...PARAGRAPH_PROPS }, required: ['id'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: Record<string, unknown> & { id: string }) => {
				const patch = pick(params, Object.keys(PARAGRAPH_PROPS));
				if (!Object.keys(patch).length) fail(`Pass at least one of ${Object.keys(PARAGRAPH_PROPS).join(', ')}.`);
				check(controller.setParagraphStyle(params.id, patch));
				return textSummary(params.id);
			}
		},
		{
			...base,
			id: `${prefix}setTextFrame`,
			label: 'Text Frame…',
			keywords: ['point text', 'area text', 'text box', 'wrap', 'resize text', 'path text', 'convert'],
			description:
				'Changes how a text node is set: kind point (no wrapping; x, y the first baseline), area (wrapped in a box; width / height default to its current size) or path (with `path` data in the node\'s own space, or the current path), plus the path options. Omitting kind keeps the current one and edits its fields. One undo step. Returns the text summary.',
			params: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'Text node id.' },
					kind: { type: 'string', enum: ['point', 'area', 'path'], description: 'The frame to switch to (default: keep).' },
					x: { type: 'number', description: 'Point: the first baseline\'s start; area: the box\'s left.' },
					y: { type: 'number', description: 'Point: the first baseline; area: the box\'s top.' },
					width: { type: 'number', minimum: 0, description: 'Area: box width.' },
					height: { type: 'number', minimum: 0, description: 'Area: box height.' },
					path: { type: 'string', description: 'Path: SVG path data of the line to follow, in the node\'s own space.' },
					...PATH_TEXT_PROPS
				},
				required: ['id'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: Record<string, unknown> & { id: string }) => {
				const { id, ...patch } = params;
				if (!Object.keys(patch).length) fail('Pass kind or a frame field to change.');
				check(controller.setTextFrame(id, patch));
				return textSummary(id);
			}
		},
		{
			...base,
			id: `${prefix}setTextOrientation`,
			label: 'Type Orientation',
			keywords: ['vertical text', 'vertical type', 'horizontal text', 'tategaki', 'columns', 'cjk', 'japanese', 'chinese', 'orientation'],
			description:
				'Sets point or area text horizontal (lines left to right) or vertical (columns top to bottom, stacked right to left; CJK upright, Latin turned sideways unless styled upright). The text, styles and frame stay. Text on a path cannot be vertical. One undo step. Returns the text summary with its orientation and lines (columns).',
			params: {
				type: 'object',
				properties: { id: { type: 'string', description: 'Text node id.' }, orientation: { ...ORIENTATION, description: 'horizontal or vertical.' } },
				required: ['id', 'orientation'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string; orientation: 'horizontal' | 'vertical' }) => {
				check(controller.setTextOrientation(params.id, params.orientation));
				return textSummary(params.id);
			}
		},
		{
			...base,
			id: `${prefix}typeOnPath`,
			label: 'Type on a Path',
			keywords: ['text on path', 'path text', 'curved text', 'circle text', 'text along'],
			description:
				'Turns a path node into text set along it (Type on a Path): the text takes the path\'s place and its first subpath (the path\'s paint is dropped; the text is black unless fill is given). One undo step. Returns the text summary (its id is new).',
			params: {
				type: 'object',
				properties: {
					pathId: { type: 'string', description: 'The path node to set text along (from vector.list).' },
					text: { type: 'string', description: 'The text (default empty).' },
					font: { type: 'object', properties: FONT_PROPS, additionalProperties: false, description: 'Character style (default the text defaults).' },
					paragraph: { type: 'object', properties: PARAGRAPH_PROPS, additionalProperties: false, description: 'Paragraph style; align places the text along the path.' },
					...PATH_TEXT_PROPS,
					fill: PAINT
				},
				required: ['pathId'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: Record<string, unknown> & { pathId: string }) => {
				const r = controller.typeOnPath(params.pathId, {
					...(params.text !== undefined ? { text: params.text as string } : {}),
					...(params.font ? { font: params.font as Record<string, unknown> } : {}),
					...(params.paragraph ? { paragraph: params.paragraph as Record<string, unknown> } : {}),
					pathOptions: pick(params, Object.keys(PATH_TEXT_PROPS)),
					...(params.fill !== undefined ? { fill: checkPaint(params.fill, 'fill') } : {})
				});
				check(r);
				return textSummary(r.id!);
			}
		},
		{
			...base,
			id: `${prefix}createOutlines`,
			label: 'Create Outlines',
			shortcut: 'Mod+Shift+O',
			keywords: ['outline text', 'text to paths', 'convert text', 'expand text', 'glyphs'],
			description:
				'Turns text (the given nodes, or text inside given groups; default the selection) into paths of its glyph outlines, keeping paint, effects, filters, placement and id (runs with their own fill become a group of paths). The text can no longer be edited as text. Needs a text shaper with outlines (vector.listFonts says); fails otherwise. One undo step. Returns { ids }.',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Text nodes or groups holding text (default: the selection).' } }, additionalProperties: false },
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const r = controller.createOutlines({ ids: ids(params) });
				check(r);
				return { ids: r.ids };
			}
		}
	];


	// --- Symbols ---------------------------------------------------------------
	const symbolSummary = (id: string) => {
		const sym = controller.getSymbols().find((x) => x.id === id) ?? fail(`There is no symbol "${id}"; vector.listSymbols lists them.`);
		const nodes: { id: string; type: string; name?: string }[] = [];
		const walk = (list: readonly VectorNode[]) => {
			for (const n of list) {
				nodes.push({ id: n.id, type: n.type, ...(n.name ? { name: n.name } : {}) });
				if (n.type === 'group') walk(n.children);
			}
		};
		walk(sym.nodes);
		const b = unionBoundsOf(sym.nodes);
		return { id: sym.id, name: sym.name, nodes, bounds: b, instances: controller.getSymbolInstances(sym.id) };
	};
	const unionBoundsOf = (list: readonly VectorNode[]) => {
		let x0 = Infinity;
		let y0 = Infinity;
		let x1 = -Infinity;
		let y1 = -Infinity;
		for (const n of list) {
			const b = vectorNodeBounds(n, IDENTITY_MATRIX);
			if (!b) continue;
			x0 = Math.min(x0, b.x);
			y0 = Math.min(y0, b.y);
			x1 = Math.max(x1, b.x + b.width);
			y1 = Math.max(y1, b.y + b.height);
		}
		return x0 < Infinity ? { x: round(x0), y: round(y0), width: round(x1 - x0), height: round(y1 - y0) } : null;
	};
	const MATRIX = { type: 'array', items: { type: 'number' }, minItems: 6, maxItems: 6, description: 'An affine matrix [a, b, c, d, e, f] (SVG order): x\' = a·x + c·y + e, y\' = b·x + d·y + f. Instances may scale and skew.' } as const;
	const symbolCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listSymbols`,
			label: 'List Symbols',
			readOnly: true,
			keywords: ['symbol', 'symbols', 'library', 'component', 'reuse', 'instance'],
			description:
				'Lists the document\'s symbols: id, name, the art\'s nodes (ids, types, names; use them for hidden overrides), its bounds in symbol space (around the registration point at 0, 0) and the ids of its instances. Also says which symbol is being edited in isolation, if any.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => ({ symbols: controller.getSymbols().map((x) => symbolSummary(x.id)), editing: controller.getState().symbolEdit?.symbolId ?? null })
		},
		{
			...base,
			id: `${prefix}makeSymbol`,
			label: 'Make Symbol',
			shortcut: 'F8',
			keywords: ['symbol', 'make symbol', 'component', 'reuse', 'library'],
			description:
				'Turns objects that share a parent (`ids`, default the selection) into a new symbol, its registration point at their centre, and puts an instance of it in their place (selected). One undo step. Returns { symbolId, instanceId, symbol } (the symbol summary of vector.listSymbols).',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Objects to make the symbol from (default: the selection).' }, name: { type: 'string', description: 'Symbol name (default "Symbol n").' } }, additionalProperties: false },
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; name?: string } | undefined) => {
				const r = controller.makeSymbol({ ids: ids(params), ...(params?.name ? { name: params.name } : {}) });
				check(r);
				return { symbolId: r.symbolId, instanceId: r.instanceId, symbol: symbolSummary(r.symbolId!) };
			}
		},
		{
			...base,
			id: `${prefix}placeSymbol`,
			label: 'Place Symbol…',
			keywords: ['symbol', 'instance', 'place', 'stamp', 'reuse'],
			description:
				'Places a new instance of symbol `symbolId` with its registration point at (x, y) (default the artboard centre), or through `transform` (which may scale, rotate and skew). Fails when the symbol is being edited and would contain itself. One undo step. Returns { id }.',
			params: {
				type: 'object',
				properties: {
					symbolId: { type: 'string', description: 'The symbol (from vector.listSymbols).' },
					x: { type: 'number', description: 'Where the registration point goes (document units).' },
					y: { type: 'number', description: 'Where the registration point goes (document units).' },
					transform: { ...MATRIX, description: 'Placement instead of x / y: an affine matrix [a, b, c, d, e, f] (scale and skew allowed).' },
					name: { type: 'string', description: 'Instance name (default the symbol\'s).' }
				},
				required: ['symbolId'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { symbolId: string; x?: number; y?: number; transform?: number[]; name?: string }) => {
				if (params.transform && (params.x !== undefined || params.y !== undefined)) fail('Pass either x / y or transform, not both.');
				const r = controller.placeSymbol(params.symbolId, {
					...(params.x !== undefined ? { x: params.x } : {}),
					...(params.y !== undefined ? { y: params.y } : {}),
					...(params.transform ? { transform: params.transform as unknown as VectorMatrix } : {}),
					...(params.name ? { name: params.name } : {})
				});
				check(r);
				return { id: r.id };
			}
		},
		{
			...base,
			id: `${prefix}setInstanceOptions`,
			label: 'Instance Options…',
			keywords: ['symbol', 'instance', 'override', 'tint', 'scale strokes', 'hide'],
			description:
				'Changes instances (`ids`, default the selection): `scaleStrokes` (strokes of the art scale with the instance, default true), and overrides — `fill` / `stroke` paint every fill or stroke of the art with one paint (null clears), `hidden` lists art node ids (from vector.listSymbols) not drawn ([] clears). Pass at least one. One undo step. Returns the instances as vector.list lists them.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Instance ids (default: the selection).' },
					scaleStrokes: { type: 'boolean', description: 'Strokes scale with the instance (true, default) or keep their width (false).' },
					fill: { ...PAINT, description: 'Paint for every fill of the art in these instances; null clears the override.' },
					stroke: { ...PAINT, description: 'Paint for every stroke of the art; null clears the override.' },
					hidden: { type: ['array', 'null'], items: { type: 'string' }, description: 'Ids of art nodes to hide in these instances; [] or null shows them all.' }
				},
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; scaleStrokes?: boolean; fill?: unknown; stroke?: unknown; hidden?: string[] | null } | undefined) => {
				const patch = {
					...(params?.scaleStrokes !== undefined ? { scaleStrokes: params.scaleStrokes } : {}),
					...(params?.fill !== undefined ? { fill: params.fill === null ? null : checkPaint(params.fill, 'fill') } : {}),
					...(params?.stroke !== undefined ? { stroke: params.stroke === null ? null : checkPaint(params.stroke, 'stroke') } : {}),
					...(params?.hidden !== undefined ? { hidden: params.hidden } : {})
				};
				if (!Object.keys(patch).length) fail('Pass at least one of scaleStrokes, fill, stroke, hidden.');
				const targetIds = ids(params);
				check(controller.setInstanceOptions(patch, { ids: targetIds }));
				const listed = list().nodes;
				return { instances: targetIds.map((id) => listed.find((n) => n.id === id)) };
			}
		},
		{
			...base,
			id: `${prefix}replaceSymbol`,
			label: 'Replace Symbol…',
			keywords: ['symbol', 'instance', 'swap', 'replace'],
			description: 'Makes instances (`ids`, default the selection) draw symbol `symbolId` instead, keeping their placement and colour overrides (hidden art ids are dropped). One undo step. Returns { ids }.',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Instance ids (default: the selection).' }, symbolId: { type: 'string', description: 'The symbol to draw (from vector.listSymbols).' } }, required: ['symbolId'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; symbolId: string }) => {
				const targetIds = ids(params);
				check(controller.replaceSymbol(params.symbolId, { ids: targetIds }));
				return { ids: targetIds };
			}
		},
		{
			...base,
			id: `${prefix}detachInstance`,
			label: 'Break Link to Symbol',
			keywords: ['symbol', 'instance', 'detach', 'break link', 'unlink', 'expand'],
			description: 'Replaces instances (`ids`, default the selection) by plain groups of their art as drawn (placement, scaled strokes and overrides baked in), no longer linked to the symbol. One undo step. Returns { ids } (the groups keep the instances\' ids).',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Instance ids (default: the selection).' } }, additionalProperties: false },
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const r = controller.detachInstances({ ids: ids(params) });
				check(r);
				return { ids: r.ids };
			}
		},
		{
			...base,
			id: `${prefix}renameSymbol`,
			label: 'Rename Symbol…',
			keywords: ['symbol', 'rename', 'name'],
			description: 'Renames symbol `symbolId`. One undo step. Returns the symbol summary.',
			params: { type: 'object', properties: { symbolId: { type: 'string', description: 'The symbol (from vector.listSymbols).' }, name: { type: 'string', minLength: 1, description: 'Its new name.' } }, required: ['symbolId', 'name'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { symbolId: string; name: string }) => {
				check(controller.renameSymbol(params.symbolId, params.name));
				return symbolSummary(params.symbolId);
			}
		},
		{
			...base,
			id: `${prefix}deleteSymbol`,
			label: 'Delete Symbol…',
			keywords: ['symbol', 'delete', 'remove'],
			description: 'Deletes symbol `symbolId`. Fails while instances use it unless `detach: true` turns them into plain groups first. One undo step. Returns { ok }.',
			params: { type: 'object', properties: { symbolId: { type: 'string', description: 'The symbol (from vector.listSymbols).' }, detach: { type: 'boolean', description: 'Turn its instances into groups first (default false: fail when it is used).' } }, required: ['symbolId'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { symbolId: string; detach?: boolean }) => {
				check(controller.deleteSymbol(params.symbolId, { detach: params.detach }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}editSymbol`,
			label: 'Edit Symbol',
			keywords: ['symbol', 'edit symbol', 'isolation', 'master'],
			description:
				'Enters isolation mode on a symbol (`id` of the symbol, or of one of its instances): the document then holds the symbol\'s art in its own space (registration point at 0, 0), so every vector.* command edits the art and every instance follows. Call vector.exitSymbolEdit when done. Not an undo step itself. Returns { symbolId, nodes } (vector.list for the art).',
			params: { type: 'object', properties: { id: { type: 'string', description: 'A symbol id (vector.listSymbols) or an instance id (vector.list).' } }, required: ['id'], additionalProperties: false },
			run: (_ctx: unknown, params: { id: string }) => {
				check(controller.editSymbol(params.id));
				return { symbolId: controller.getState().symbolEdit!.symbolId, nodes: list().nodes };
			}
		},
		{
			...base,
			id: `${prefix}exitSymbolEdit`,
			label: 'Exit Symbol',
			keywords: ['symbol', 'done', 'exit isolation'],
			description: 'Leaves isolation mode: back to the whole document, every instance of the edited symbol updated. Returns { symbolId } of the symbol that was edited (null when none was).',
			params: { type: 'object', properties: {}, additionalProperties: false },
			enabled: () => (controller.getState().symbolEdit ? true : 'No symbol is being edited.'),
			run: () => {
				const id = controller.getState().symbolEdit?.symbolId ?? null;
				controller.exitSymbolEdit();
				return { symbolId: id };
			}
		}
	];


	// --- Constraints -------------------------------------------------------------
	const CONSTRAINT_REF = {
		type: 'object',
		properties: {
			nodeId: { type: 'string', description: 'The path (from vector.list).' },
			subpath: { type: 'integer', minimum: 0, description: 'Subpath of the anchor (with index).' },
			index: { type: 'integer', minimum: 0, description: 'Anchor index in the subpath (with subpath).' },
			anchor: { type: 'string', description: 'The anchor\'s id instead of subpath / index (vector.listConstraints shows ids in use).' },
			handle: { type: 'string', enum: ['in', 'out'], description: 'The anchor\'s handle instead of the anchor point.' },
			segment: { type: 'boolean', description: 'The segment from the anchor to the next one (a line between them) instead of the point.' },
			circle: { type: 'boolean', description: 'The whole path as a circle (its centre and radius): for round closed paths, no anchor.' }
		},
		required: ['nodeId'],
		additionalProperties: false
	} as const;
	const constraintsSummary = () => {
		const state = controller.getState();
		const residuals = vectorConstraintResiduals(controller.getDocument());
		const env = vectorConstraintEnv(controller.getDocument());
		return {
			constraints: controller.getConstraints().map((c) => {
				let current: number | null = null;
				try {
					current = c.kind === 'distance' || c.kind === 'angle' || c.kind === 'radius' || c.kind === 'diameter' ? round(vectorConstraintValue(env, c)) : null;
				} catch {
					current = null;
				}
				const r = residuals.get(c.id);
				return { ...c, ...(current !== null ? { evaluated: current } : {}), satisfied: r !== null && r !== undefined && r <= 1e-6 * Math.max(state.document.width, state.document.height, 1) };
			}),
			parameters: controller.getParameters(),
			dof: controller.getConstraintDof(),
			issues: state.constraintIssues
		};
	};
	const SYMMETRY_PROPS = {
		mode: { type: 'string', enum: VECTOR_SYMMETRY_MODES, description: 'vertical (mirror left / right), horizontal (top / bottom), dual (four quarters), diagonal, or radial (turns round the centre).' },
		center: { type: 'object', properties: { x: { type: 'number', description: 'Document units (the group\'s space).' }, y: { type: 'number', description: 'Document units (the group\'s space).' } }, required: ['x', 'y'], additionalProperties: false, description: 'Where the axes cross.' },
		rotation: { type: 'number', description: 'Turn of the axes, degrees clockwise (default 0).' },
		copies: { type: 'integer', minimum: 2, maximum: 64, description: 'Radial: how many turns round the circle (default 6).' },
		mirror: { type: 'boolean', description: 'Radial: mirror each turn too, like a kaleidoscope (default false).' }
	} as const;
	const symmetryResult = (id: string) => {
		const n = controller.getNode(id);
		return n?.type === 'group' && n.symmetry ? { id, symmetry: n.symmetry, children: n.children.map((c) => c.id) } : fail(`"${id}" is not a symmetry group.`);
	};
	const symmetryCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}makeSymmetry`,
			label: 'Make Symmetry…',
			keywords: ['symmetry', 'mirror', 'kaleidoscope', 'radial', 'mandala', 'reflect', 'live symmetry'],
			description:
				'Puts objects sharing a parent (`ids`, default the selection) into a live symmetry group: it draws them with their mirrored or rotated copies, which follow every edit of the originals. center defaults to the objects\' centre (the artboard\'s with no objects: an empty group to add art to with parentId). One undo step. Returns { id, symmetry, children }.',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Objects to repeat (default: the selection; [] for an empty group).' }, ...SYMMETRY_PROPS, name: { type: 'string', description: 'Group name (default "Symmetry").' } }, required: ['mode'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; mode: VectorSymmetryMode; center?: { x: number; y: number }; rotation?: number; copies?: number; mirror?: boolean; name?: string }) => {
				const { ids: list, ...input } = params;
				const r = controller.makeSymmetry(input, list ? { ids: list } : {});
				if (!r.ok) fail(r.message);
				return symmetryResult((r as { id: string }).id);
			}
		},
		{
			...base,
			id: `${prefix}setSymmetry`,
			label: 'Symmetry Options…',
			keywords: ['symmetry', 'mirror', 'radial', 'axis', 'copies'],
			description: 'Changes symmetry groups (`ids`, default the selected one or the one holding the selection): mode, center, rotation, copies, mirror. Pass at least one. One undo step. Returns { groups }.',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Symmetry group ids (default: the selection).' }, ...SYMMETRY_PROPS }, additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[] } & Partial<VectorSymmetry> | undefined) => {
				const { ids: list, ...patch } = params ?? {};
				if (!Object.keys(patch).length) fail('Pass at least one of mode, center, rotation, copies, mirror.');
				check(controller.setSymmetry(patch, list ? { ids: list } : {}));
				const ids = list ?? controller.getState().selection.filter((id) => controller.getNode(id)?.type === 'group');
				return { groups: ids.filter((id) => (controller.getNode(id) as { symmetry?: unknown } | undefined)?.symmetry).map(symmetryResult) };
			}
		},
		{
			...base,
			id: `${prefix}releaseSymmetry`,
			label: 'Release Symmetry',
			keywords: ['symmetry', 'release', 'expand', 'bake'],
			description: 'Stops symmetry groups repeating their children. With expand: true the copies become real, editable objects in the group (new ids); otherwise they go. One undo step. Returns { ids } of the objects expanding added.',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Symmetry group ids (default: the selection).' }, expand: { type: 'boolean', description: 'Keep the copies as real objects (default false).' } }, additionalProperties: false },
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; expand?: boolean } | undefined) => {
				const r = controller.releaseSymmetry({ ...(params?.ids ? { ids: params.ids } : {}), ...(params?.expand ? { expand: true } : {}) });
				check(r);
				return { ids: r.ids ?? [] };
			}
		},
		{
			...base,
			id: `${prefix}enterSymmetry`,
			label: 'Draw Inside Symmetry',
			keywords: ['symmetry', 'draw inside', 'mirror drawing'],
			description: 'Hands the canvas to the user drawing inside a top-level symmetry group: new pen, pencil, shape and text art goes into it, mirrored as it is drawn, until vector.exitSymmetry or Escape. Returns { id }.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'The symmetry group.' } }, required: ['id'], additionalProperties: false },
			run: (_ctx: unknown, params: { id: string }) => {
				check(controller.enterSymmetry(params.id));
				return { id: params.id };
			}
		},
		{
			...base,
			id: `${prefix}exitSymmetry`,
			label: 'Stop Drawing Inside Symmetry',
			keywords: ['symmetry', 'exit'],
			description: 'New art goes on top of the document again (no symmetry group is entered). Returns { ok: true }.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => {
				controller.exitSymmetry();
				return { ok: true };
			}
		}
	];

	const LENS_AMOUNTS = VECTOR_LENS_TYPES.map((t) => `${t} ${VECTOR_LENS_SPECS[t].min}…${VECTOR_LENS_SPECS[t].max} ${VECTOR_LENS_SPECS[t].unit} (default ${VECTOR_LENS_SPECS[t].amount})`).join('; ');
	const lensCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}setLens`,
			label: 'Lens…',
			keywords: ['lens', 'magnify', 'fisheye', 'fish eye', 'invert', 'brighten', 'grayscale', 'heat map', 'wireframe', 'transparency', 'tint', 'loupe'],
			description:
				'Makes closed paths (`ids`, default the selection) lenses, or changes their lens: inside its outline, what is drawn below shows changed (magnify, fisheye, brighten, invert, tintedGrayscale, colorAdd, colorLimit, heatMap, wireframe, or the lens\'s own fill see-through for transparency). The lens follows every edit below it; its bounds stay its own shape. Pass type to make or switch a lens (missing values take that type\'s defaults); omit it to change amount or color of existing lenses. One undo step. Returns { lenses: [{ id, lens }] }.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Closed paths to make or change (default: the selection).' },
					type: { type: 'string', enum: [...VECTOR_LENS_TYPES], description: 'What the lens does. Required for a path that is not a lens yet.' },
					amount: { type: 'number', description: `Strength, by type: ${LENS_AMOUNTS}.` },
					color: { type: ['string', 'null'], description: 'CSS colour for tintedGrayscale, colorAdd, colorLimit and wireframe (default per type; ignored by the others).' }
				},
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; type?: VectorLensType; amount?: number; color?: string | null } | undefined) => {
				const { ids: list, ...patch } = params ?? {};
				if (!Object.keys(patch).length) fail('Pass at least one of type, amount, color.');
				const r = controller.setLens(patch, list ? { ids: list } : {});
				check(r);
				return { lenses: r.lenses ?? [] };
			}
		},
		{
			...base,
			id: `${prefix}removeLens`,
			label: 'Remove Lens',
			keywords: ['lens', 'remove', 'plain'],
			description: 'Makes lenses (`ids`, default the selection) plain paths again; ids that are not lenses are skipped. One undo step. Returns { ids } of the paths that stopped being lenses.',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Lens ids (default: the selection).' } }, additionalProperties: false },
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const r = controller.setLens(null, params?.ids ? { ids: params.ids } : {});
				check(r);
				return { ids: (r.lenses ?? []).map((l) => l.id) };
			}
		}
	];

	const BRUSH_PROPS = {
		ids: { ...IDS, description: 'Paths to distort (default: the selection, else every path the brush reaches).' },
		radius: { type: 'number', exclusiveMinimum: 0, description: 'Brush radius, document units (default: the distortSize setting, 20).' },
		strength: { type: 'number', minimum: 0, maximum: 1, description: 'Strength at the brush centre, 0–1, fading to 0 at the rim (default: the distortStrength setting, 0.5).' }
	} as const;
	const brushRun = (mode: VectorDistortBrushMode) => (_ctx: unknown, params: { points: [number, number][]; ids?: string[]; radius?: number; strength?: number; angle?: number; seed?: number }) => {
		const { points, ids: list, ...rest } = params;
		const r = controller.distortBrush(
			mode,
			points.map(([x, y]) => ({ x, y })),
			{ ...rest, ...(list ? { ids: list } : {}) }
		);
		check(r);
		return { ids: r.ids ?? [] };
	};
	const brush = (mode: VectorDistortBrushMode, label: string, keywords: string[], description: string, extra: Record<string, unknown> = {}, minPoints = 1): CommandSpec => ({
		...base,
		id: `${prefix}${mode}Brush`,
		label,
		keywords: ['distort', 'brush', 'corel', ...keywords],
		description: `${description} One undo step. Returns { ids } of the changed paths; fails, changing nothing, when the brush reaches no outline.`,
		params: { type: 'object', properties: { points: { ...POINTS, minItems: minPoints, description: minPoints > 1 ? 'The brush stroke [[x, y], …] in document units: at least two points.' : 'Where the brush dabs [[x, y], …], document units: one dab per point.' }, ...BRUSH_PROPS, ...extra }, required: ['points'], additionalProperties: false },
		undoable: true,
		run: brushRun(mode)
	});
	const distortCommands = (): CommandSpec[] => [
		brush('smudge', 'Smudge Brush…', ['smudge', 'push', 'drag', 'liquify'], 'Smudges outlines along a stroke: what is under the brush is pushed the way it moves, most at its centre (CorelDRAW\'s Smudge).', {}, 2),
		brush('twirl', 'Twirl Brush…', ['twirl', 'swirl', 'spiral', 'twist'], 'Twirls the outlines under the brush about each point (CorelDRAW\'s Twirl).', { angle: { type: 'number', description: 'Degrees turned at the brush centre per point, clockwise on screen; negative turns the other way (default 15).' } }),
		brush('attract', 'Attract Brush…', ['attract', 'pinch', 'pull', 'pucker'], 'Pulls the outlines under the brush toward each point (CorelDRAW\'s Attract).'),
		brush('repel', 'Repel Brush…', ['repel', 'bloat', 'push out', 'inflate'], 'Pushes the outlines under the brush away from each point (CorelDRAW\'s Repel).'),
		brush('roughen', 'Roughen Brush…', ['roughen', 'jagged', 'spiky', 'fur', 'grass'], 'Breaks the outlines under the brush into spikes (CorelDRAW\'s Roughen): use for fur, grass and torn edges.', { seed: { type: 'integer', description: 'Seed of the spikes (default 1): the same seed gives the same spikes.' } })
	];

	const PLANE = { type: 'string', enum: [...VECTOR_PERSPECTIVE_PLANES], description: 'A plane of the grid: floor, left and right (2 or 3 vanishing points), or floor, side and front (1 point).' } as const;
	const perspectiveResult = () => {
		const grid = controller.getPerspective();
		return { perspective: grid, planes: grid ? vectorPerspectivePlanes(grid) : [], drawingOn: controller.getState().perspectivePlane };
	};
	const perspectiveCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}getPerspective`,
			label: 'Perspective Grid',
			keywords: ['perspective', 'grid', 'vanishing point', 'horizon'],
			description: 'Reads the document\'s perspective grid: { perspective: { vanishingPoints, origin, isometric? ({ angle } for an isometric grid), gridSize, extent, visible } or null, planes (the planes it has), drawingOn (the plane new shapes are drawn on, or null) }.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => perspectiveResult()
		},
		{
			...base,
			id: `${prefix}setPerspective`,
			label: 'Perspective Grid…',
			keywords: ['perspective', 'grid', 'vanishing point', 'one point', 'two point', 'three point', 'horizon', 'drawing in perspective'],
			description:
				'Sets the document\'s perspective grid (CorelDRAW\'s Perspective Drawing): 1 vanishing point (planes floor, side, front), 2 (floor, left, right; walls recede to the first and second) or 3 (the third is where the walls\' verticals meet). Put the vanishing points on the horizon line and the origin below it, where the planes meet. For an isometric grid (planes floor, left, right, nothing recedes) give isometric: { angle } (30 is true isometric) and no vanishing points. One undo step. Returns the grid as vector.getPerspective does.',
			params: {
				type: 'object',
				properties: {
					vanishingPoints: { type: 'array', maxItems: 3, items: { ...POINT, description: 'A vanishing point (document units).' }, description: '1 to 3 vanishing points, document units; leave it out (or []) for an isometric grid.' },
					isometric: { type: 'object', properties: { angle: { type: 'number', minimum: 1, maximum: 89, description: 'Angle of the floor axes above the horizontal, in degrees (true isometric is thirty).' } }, required: ['angle'], additionalProperties: false, description: 'An isometric grid instead of vanishing points: parallel lines stay parallel.' },
					origin: { ...POINT, description: 'Where the planes meet (document units), not on a vanishing point.' },
					gridSize: { type: 'number', exclusiveMinimum: 0, description: 'Grid cell size at the origin, document units (default 20).' },
					extent: { type: 'integer', minimum: 1, maximum: 100, description: 'Cells drawn out from the origin along each axis (default 12).' },
					visible: { type: 'boolean', description: 'Show the grid on the canvas (default true).' }
				},
				required: ['origin'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: VectorPerspective) => {
				check(controller.setPerspective({ ...params, vanishingPoints: params.vanishingPoints ?? [] }));
				return perspectiveResult();
			}
		},
		{
			...base,
			id: `${prefix}removePerspective`,
			label: 'Remove Perspective Grid',
			keywords: ['perspective', 'grid', 'remove'],
			description: 'Removes the perspective grid (art already on its planes stays as drawn). One undo step. Returns { perspective: null }.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			undoable: true,
			run: () => {
				check(controller.setPerspective(null));
				return { perspective: null };
			}
		},
		{
			...base,
			id: `${prefix}setPerspectivePlane`,
			label: 'Draw on Perspective Plane',
			keywords: ['perspective', 'plane', 'draw', 'floor', 'wall'],
			description: 'Makes the Rectangle, Ellipse, Polygon and Star tools draw on a plane of the grid (their drag box is taken on the plane, so shapes recede with it), or flat again with plane null. Not an undo step. Returns the grid as vector.getPerspective does.',
			params: { type: 'object', properties: { plane: { ...PLANE, type: ['string', 'null'], enum: [...VECTOR_PERSPECTIVE_PLANES, null], description: `${PLANE.description} null draws flat.` } }, required: ['plane'], additionalProperties: false },
			run: (_ctx: unknown, params: { plane: VectorPerspectivePlane | null }) => {
				check(controller.setPerspectivePlane(params.plane));
				return perspectiveResult();
			}
		},
		{
			...base,
			id: `${prefix}attachToPerspective`,
			label: 'Attach to Perspective',
			keywords: ['perspective', 'attach', 'plane', 'project', 'wall', 'floor', 'sign'],
			description:
				'Lays objects (`ids`, default the selection) onto a plane of the grid: each is read flat relative to the grid origin (right and up) and projected, so art near the origin keeps its size and further art recedes. Draw or place the flat art beside the origin first. Text and instances must be outlines (vector.createOutlines). One undo step. Returns { ids }.',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Objects to project (default: the selection).' }, plane: PLANE }, required: ['plane'], additionalProperties: false },
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; plane: VectorPerspectivePlane }) => {
				const r = controller.attachToPerspective(params.plane, params.ids ? { ids: params.ids } : {});
				check(r);
				return { ids: r.ids ?? [] };
			}
		}
	];

	// Gradient paint a brushstroke samples dab by dab (the paint engine's PaintSource; no timed mappings).
	const BRUSH_PAINT = {
		anyOf: [
			{
				type: 'object',
				additionalProperties: false,
				required: ['type', 'color'],
				description: 'One colour instead of the layer colour (the layer colour still gives the alpha).',
				properties: {
					type: { type: 'string', enum: ['color'], description: 'Always "color".' },
					color: { type: 'string', pattern: '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$', description: 'The colour as #rrggbb.' }
				}
			},
			{
				type: 'object',
				additionalProperties: false,
				required: ['type', 'stops'],
				description: 'Gradient paint: the brush samples it dab by dab along the path.',
				properties: {
					type: { type: 'string', enum: ['gradient'], description: 'Always "gradient".' },
					stops: {
						type: 'array',
						minItems: 2,
						maxItems: 16,
						description: '2..16 stops sorted by offset.',
						items: {
							type: 'object',
							additionalProperties: false,
							required: ['offset', 'color'],
							properties: {
								offset: { type: 'number', minimum: 0, maximum: 1, description: 'Position 0..1 along the gradient.' },
								color: { type: 'string', description: 'The stop colour as #rrggbb, or "paint" (the layer colour) or "secondary" (white).', anyOf: [{ pattern: '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$' }, { enum: ['paint', 'secondary'] }] },
								opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Multiplies the brush flow where this colour is laid, 0..1 (default 1).' },
								midpoint: { type: 'number', minimum: 0.05, maximum: 0.95, description: 'Where between this stop and the next the colours are half mixed, 0.05..0.95 (default 0.5).' }
							}
						}
					},
					space: { type: 'string', enum: ['pigment', 'oklab', 'srgb'], description: 'How neighbouring stops mix: pigment (default; like paint, blue to yellow passes green), oklab (perceptual) or srgb (plain numbers).' },
					map: {
						type: 'object',
						additionalProperties: false,
						required: ['by'],
						description: 'What moves the stroke along the gradient (default distance, 300 document units, mirror).',
						properties: {
							by: {
								type: 'string',
								enum: ['distance', 'pressure', 'tilt', 'direction', 'across-tip', 'random'],
								description:
									'distance: document units (or dabs) travelled along the path; pressure: the pressure profile 0..1; tilt: no tilt on paths, so the start of the gradient; direction: direction of travel, once round per 360°; across-tip: left to right across the tip (a brush loaded with several colours); random: a seeded random point per dab (the layer seed). Paths have no timing, so velocity and time are not available.'
							},
							length: { type: 'number', minimum: 1, maximum: 100000, description: 'distance: document units (or dabs, with unit "dabs") per run through the gradient (default 300).' },
							repeat: { type: 'string', enum: ['clamp', 'repeat', 'mirror'], description: 'distance: past the end, clamp (hold the last colour), repeat (start again) or mirror (run back; default).' },
							unit: { type: 'string', enum: ['px', 'dabs'], description: 'distance: document units ("px", default) or dabs.' },
							every: { type: 'integer', minimum: 1, maximum: 500, description: 'random: dabs per random pick (default 1).' }
						}
					},
					softness: { type: 'number', minimum: 0, maximum: 1, description: 'How softly neighbouring stops blend: 1 smooth (default) .. 0 hard steps.' }
				}
			}
		]
	} as const;

	const BRUSH_SEED = { type: 'integer', minimum: 0, maximum: VECTOR_BRUSHSTROKE_MAX_SEED } as const;
	const BRUSH_PAPER = {
		type: 'object',
		properties: {
			pattern: { type: 'string', enum: [...GRAIN_PATTERNS], description: 'Grain pattern (default "sanded", a fine even tooth; "rough" and "cold-pressed" for watercolour paper, "canvas" and "linen" for a weave).' },
			seed: { ...BRUSH_SEED, description: 'Grain seed: another seed gives another sheet of the same paper (default 1).' },
			scale: { type: 'number', minimum: 0.25, maximum: 8, description: 'Grain scale: 1 is the pattern\'s natural size, 2 twice as coarse (default 1).' },
			depth: { type: 'number', minimum: 0, maximum: 1, description: 'How deep the grain is 0–1, times the brush\'s own grain response (default 0.5).' }
		},
		additionalProperties: false
	} as const;

	// The scheme and lock that decide whether brushstrokes take a brush's default colour.
	const brushColourResult = () => {
		const st = controller.getState();
		return { colorScheme: st.colorScheme, colorLocked: st.colorLocked };
	};
	const brushstrokeCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listBrushes`,
			label: 'Brushstroke Brushes',
			readOnly: true,
			keywords: ['brush', 'brushstroke', 'pencil', 'pastel', 'charcoal', 'ink', 'marker', 'natural media'],
			description: 'Lists the brushes a brushstroke can use (the dry presets, wet paint (watercolour, gouache, wet oils), the Mixer Brush, smudge and blender, then saved brushes from the brush library the vector profile admits): { brushes: [{ id, name, category, size, builtin }], colorScheme, colorLocked } (size: the brush\'s own diameter in document units; colorScheme picks the side of light / dark default colours; colorLocked: brushstrokes keep their colour, vector.setColorLocked).',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => ({ brushes: controller.listBrushstrokeBrushes().map((b) => ({ id: b.id, name: b.name, category: b.category, size: b.tip.size, builtin: vectorBrushstrokeBrush(b.id) !== null })), ...brushColourResult() })
		},
		{
			...base,
			id: `${prefix}addBrushstroke`,
			label: 'Add Brushstroke…',
			keywords: ['brushstroke', 'brush', 'natural media', 'pencil line', 'chalk', 'sketchy', 'hand-drawn', 'ink stroke'],
			description:
				'Paints paths (`ids`, default the selection; groups: every path inside) with a natural-media brush along their outline, as a stroke layer of kind brushstroke: `brushId` from vector.listBrushes, `size` (document units), an optional `pressure` profile (0–1 values spread from start to end, e.g. [0.2, 1, 0.2] for a tapered stroke), `color`, `opacity` and gradient `paint` sampled dab by dab along the path. Wet paint (watercolour, gouache, wet oils) bleeds and dries; the scene shows it as laid until it settles, exports wait for it. The Mixer Brush, smudge and blender act on the shapes beneath the stroke (fills, strokes and brushstrokes; not text, images or effects). Pass a `seed` for the brush\'s character (seeded size, angle, opacity and scatter jitter plus a paper grain: what makes pencil, pastel and charcoal look real), with `paper` to choose the grain or null for none; without a seed the brush paints plain, even dabs. The path stays editable; the strokes follow it. One undo step. Returns { paths: [{ id, strokes }] } (the brushstroke is a stroke layer; change it with vector.setBrushstroke, remove it with vector.removeStroke).',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Paths or groups (default: the selection).' },
					brushId: { type: 'string', description: 'Brush id from vector.listBrushes, e.g. "pencil-hb".' },
					size: { type: 'number', exclusiveMinimum: 0, maximum: 500, description: 'Brush diameter in document units (default: the brush\'s own).' },
					pressure: { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 }, minItems: 1, maxItems: 64, description: 'Pressure 0–1 along the length, spread evenly from start to end (default: full pressure).' },
					color: { type: 'string', description: 'CSS colour (default: the brush\'s own default colour, such as the ballpoint\'s blue, unless keepColour; else the path\'s stroke colour, else black).' },
					keepColour: { type: 'boolean', description: 'Ignore the brush\'s default colour and use the path\'s stroke colour (default false).' },
					opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Layer opacity 0–1 (default 1).' },
					index: { type: 'integer', minimum: 0, description: 'Position in the stroke stack, 0 the bottom (default: on top).' },
					seed: { ...BRUSH_SEED, description: 'Character seed 0–2147483647: turns on the brush\'s jitter and paper grain; the same seed always renders the same stroke (default: none, plain dabs).' },
					paper: { anyOf: [BRUSH_PAPER, { type: 'null' }], description: 'With `seed`: the paper the grain comes from { pattern, seed, scale, depth }, or null for jitter without grain (default: the sanded paper).' },
					paint: { ...BRUSH_PAINT, description: 'Gradient paint sampled dab by dab along the path instead of the colour, e.g. { type: "gradient", stops: [{ offset: 0, color: "#e11d48" }, { offset: 1, color: "#2563eb" }], map: { by: "distance", length: 200, repeat: "clamp" } } (default: the colour; a gradient layer colour or a gradient brush paints its own gradient).' }
				},
				required: ['brushId'],
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; brushId: string; size?: number; pressure?: number[]; color?: string; keepColour?: boolean; opacity?: number; index?: number; seed?: number; paper?: VectorBrushstrokePaper | null; paint?: VectorBrushstrokePaint }) => {
				const targets = params.ids ?? controller.getState().selection;
				check(
					controller.addBrushstroke(
						{
							brushId: params.brushId,
							...(params.size !== undefined ? { size: params.size } : {}),
							...(params.pressure ? { pressure: params.pressure } : {}),
							...(params.seed !== undefined ? { seed: params.seed } : {}),
							...(params.paper !== undefined ? { paper: params.paper } : {}),
							...(params.paint !== undefined ? { paint: params.paint } : {})
						},
						{ ...(params.ids ? { ids: params.ids } : {}), ...(params.index !== undefined ? { index: params.index } : {}), ...(params.color ? { color: params.color } : {}), ...(params.keepColour ? { keepColour: true } : {}), ...(params.opacity !== undefined ? { opacity: params.opacity } : {}) }
					)
				);
				const paths: unknown[] = [];
				for (const id of targets) {
					const n = controller.getNode(id);
					if (n?.type === 'path') paths.push(stackResult(id, 'stroke'));
				}
				return { paths };
			}
		},
		{
			...base,
			id: `${prefix}setBrushstroke`,
			label: 'Edit Brushstroke…',
			keywords: ['brushstroke', 'brush', 'size', 'pressure', 'taper'],
			description:
				'Changes the brushstroke at stroke layer `index` of path `id` (vector.getAppearance lists strokes; 0 is the bottom): `brushId` (the same id again takes that saved brush as the library has it now), `size` (null: the brush\'s own), `pressure` (null: full pressure), `color`, `opacity`, `seed` (turns the brush\'s character on; null: plain dabs), `paper` (replaced whole; null: no grain; {}: the default paper) and gradient `paint` (null: the colour). Pass at least one. One undo step. Returns { id, strokes }.',
			params: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'The path.' },
					index: { type: 'integer', minimum: 0, description: 'Stroke layer index of the brushstroke.' },
					brushId: { type: 'string', description: 'Another brush from vector.listBrushes.' },
					size: { type: ['number', 'null'], description: 'Diameter in document units, or null for the brush\'s own.' },
					pressure: { type: ['array', 'null'], items: { type: 'number', minimum: 0, maximum: 1 }, description: 'Pressure profile 0–1 from start to end, or null for full pressure.' },
					color: { type: 'string', description: 'CSS colour (with another brushId and no color, the new brush\'s default colour, if it has one, unless keepColour).' },
					keepColour: { type: 'boolean', description: 'With another brushId: keep the layer\'s colour instead of taking the new brush\'s default colour (default false).' },
					opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Layer opacity 0–1.' },
					seed: { anyOf: [BRUSH_SEED, { type: 'null' }], description: 'Character seed 0–2147483647 (jitter and paper grain; a new seed gives a new take on the same stroke), or null for plain dabs.' },
					paper: { anyOf: [BRUSH_PAPER, { type: 'null' }], description: 'The paper the grain comes from { pattern, seed, scale, depth } (applies with a seed), null for no grain, or {} for the default sanded paper.' },
					paint: { anyOf: [...BRUSH_PAINT.anyOf, { type: 'null' }], description: 'Gradient paint sampled dab by dab along the path (replaced whole), or null to paint the colour again.' }
				},
				required: ['id', 'index'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string; index: number; brushId?: string; size?: number | null; pressure?: number[] | null; color?: string; keepColour?: boolean; opacity?: number; seed?: number | null; paper?: VectorBrushstrokePaper | null; paint?: VectorBrushstrokePaint | null }) => {
				const { id, index, ...patch } = params;
				if (!Object.keys(patch).length) fail('Pass at least one of brushId, size, pressure, color, opacity, seed, paper, paint.');
				layerIndex(id, 'stroke', index);
				check(controller.setBrushstroke(index, patch, { ids: [id] }));
				return stackResult(id, 'stroke');
			}
		},
		{
			...base,
			id: `${prefix}setColorLocked`,
			label: 'Keep My Colour',
			keywords: ['lock colour', 'keep colour', 'brush colour', 'color lock', 'brushstroke'],
			description:
				'Locks or unlocks the brushstroke colour ("Keep my colour"): while locked, vector.addBrushstroke and vector.setBrushstroke with another brushId keep the colour (the path\'s stroke colour, or the layer\'s) instead of taking the brush\'s default colour; an explicit color still applies. Strokes already made are unchanged. Editor state, not an undo step. Returns { colorScheme, colorLocked }.',
			params: {
				type: 'object',
				properties: { locked: { type: 'boolean', description: 'true locks the colour, false unlocks it (the editor starts unlocked).' } },
				required: ['locked'],
				additionalProperties: false
			},
			run: (_ctx: unknown, params: { locked: boolean }) => {
				controller.setColorLocked(params.locked);
				return brushColourResult();
			}
		},
		{
			...base,
			id: `${prefix}setColorScheme`,
			label: 'Brush Colours for Light / Dark',
			keywords: ['colour scheme', 'dark mode', 'light mode', 'theme', 'brush colour'],
			description:
				'Sets the colour scheme that picks the side of a brush\'s light / dark default colour for brushstrokes made from now on (white chalk in dark, dark chalk in light). Strokes already made keep their colour. The host usually sets it to match its theme. Editor state, not an undo step. Returns { colorScheme, colorLocked }.',
			params: {
				type: 'object',
				properties: { scheme: { type: 'string', enum: ['light', 'dark'], description: 'light (dark chalk on a light background) or dark (light chalk on a dark one).' } },
				required: ['scheme'],
				additionalProperties: false
			},
			run: (_ctx: unknown, params: { scheme: 'light' | 'dark' }) => {
				controller.setColorScheme(params.scheme);
				return brushColourResult();
			}
		}
	];

	const pdfCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}exportPdf`,
			label: 'Export PDF',
			readOnly: true,
			keywords: ['pdf', 'export', 'print', 'vector pdf', 'artboards', 'pages'],
			description:
				'Returns the drawing as a vector PDF (real paths, gradients as PDF shadings) as a base64 data URL: one page of the artboard, or one page per artboard (top-level frame) with pages "artboards". Returns { pdf, pages, bytes, notes }; notes lists what was approximated or left out (filters, opacity masks, text without glyph outlines).',
			params: {
				type: 'object',
				properties: {
					pages: { type: 'string', enum: ['document', 'artboards'], description: 'document: one page of the artboard (default); artboards: a page per top-level frame.' },
					scale: { type: 'number', exclusiveMinimum: 0, description: 'PDF points per document unit (default 1).' },
					title: { type: 'string', description: 'Document title.' },
					compress: { type: 'boolean', description: 'Flate-compress page contents (default true).' }
				},
				additionalProperties: false
			},
			run: (_ctx: unknown, params: VectorPdfOptions | undefined) => {
				const r = controller.toPdf(params ?? {});
				return { pdf: `data:application/pdf;base64,${bytesToBase64(r.bytes)}`, pages: r.pages, bytes: r.bytes.length, notes: r.notes };
			}
		}
	];

	const lottieCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}exportLottie`,
			label: 'Export Lottie',
			readOnly: true,
			keywords: ['lottie', 'bodymovin', 'json', 'export', 'animation', 'after effects'],
			description:
				'Returns the document (or `ids`) as Lottie (Bodymovin v5 JSON): one shape layer whose groups mirror the nodes, path effects as live Lottie modifiers (trim, round corners, pucker & bloat, twist, zig zag, offset, merge, repeater) and gradients as gradient fills. Returns { lottie, notes } where notes lists what was approximated (filters, text without outlines, mesh gradients…).',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Nodes to export (default: the whole document).' },
					fps: { type: 'number', exclusiveMinimum: 0, description: 'Frames per second (default 30).' },
					frames: { type: 'integer', minimum: 1, description: 'Length in frames (default 1: a still).' },
					name: { type: 'string', description: 'The animation name (default "Vector").' }
				},
				additionalProperties: false
			},
			run: (_ctx: unknown, params: { ids?: string[]; fps?: number; frames?: number; name?: string } | undefined) => {
				if (params?.ids) for (const id of params.ids) if (!controller.getNode(id)) fail(`There is no node "${id}".`);
				return controller.toLottie(params ?? {});
			}
		},
		{
			...base,
			id: `${prefix}importLottie`,
			label: 'Import Lottie…',
			keywords: ['lottie', 'bodymovin', 'json', 'import', 'animation', 'after effects'],
			description:
				'Adds one frame of a Lottie animation (JSON object or text) as editable groups on top (or replaces the document with `replace`, taking its size). Shape modifiers become live path effects; image and text layers, mattes and expressions are left out. One undo step. Returns { ids, notes }.',
			params: {
				type: 'object',
				properties: {
					lottie: { description: 'The Lottie animation: a JSON object, or its text.', anyOf: [{ type: 'object' }, { type: 'string' }] },
					frame: { type: 'number', description: 'Which frame to read (default the in point).' },
					replace: { type: 'boolean', description: 'Replace the document instead of adding to it (default false).' }
				},
				required: ['lottie'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { lottie: unknown; frame?: number; replace?: boolean }) => {
				const r = controller.importLottie(params.lottie, { ...(params.frame !== undefined ? { frame: params.frame } : {}), ...(params.replace ? { replace: true } : {}) });
				check(r);
				return { ids: r.ids, notes: r.notes };
			}
		}
	];

	// Images for Image Trace and the stylise commands: a PNG data URL decodes at once (so the
	// commands stay synchronous and can run in atomic batches); anything else is a reference the
	// host's `resolveImage` loads, which makes the run asynchronous.
	const resolveImage = options.resolveImage;
	const IMAGE_WHAT = resolveImage ? 'an image (a PNG data URL, or a reference the editor loads)' : 'a PNG (base64 data URL)';
	const IMAGE_PARAM = {
		type: 'string',
		description: resolveImage
			? `The image: a data:image/png;base64,… URL, or ${options.imageReferences ?? 'an image URL'} (up to ${VECTOR_TRACE_MAX_PIXELS / 1e6} million pixels).`
			: 'The image as a data:image/png;base64,… URL (up to 4 million pixels).'
	} as const;
	const decodePngBytes = (bytes: Uint8Array, what: string): VectorTracePixels => {
		if (!isPng(bytes)) fail(`${what} is not a PNG.`);
		try {
			return decodePng(bytes, { maxPixels: VECTOR_TRACE_MAX_PIXELS });
		} catch (e) {
			return fail(`The PNG could not be read: ${(e as Error).message}`);
		}
	};
	const fromResolved = (ref: string, resolved: VectorResolvedImage | null | undefined): VectorTracePixels => {
		if (!resolved || typeof resolved !== 'object') return fail(`There is no image "${ref}".`);
		if ('image' in resolved && resolved.image) return resolved.image;
		if ('png' in resolved && typeof resolved.png === 'string') {
			const parsed = parseDataUrl(resolved.png);
			if (!parsed) fail(`The image "${ref}" was loaded as something other than a PNG data URL.`);
			return decodePngBytes(parsed!.bytes, `The image "${ref}"`);
		}
		if ('png' in resolved && resolved.png instanceof Uint8Array) return decodePngBytes(resolved.png, `The image "${ref}"`);
		return fail(`The image "${ref}" was loaded as nothing usable (expected { image } or { png }).`);
	};
	const withImage = <T,>(image: string, use: (pixels: VectorTracePixels) => T): T | Promise<T> => {
		if (typeof image !== 'string' || !image.trim()) fail('image is empty.');
		if (/^data:/i.test(image)) {
			const parsed = parseDataUrl(image);
			if (!parsed || !isPng(parsed.bytes)) fail(resolveImage ? 'image must be a PNG data URL (data:image/png;base64,…) or a reference to an image.' : 'image must be a PNG data URL (data:image/png;base64,…).');
			return use(decodePngBytes(parsed!.bytes, 'image'));
		}
		if (!resolveImage) return fail('image must be a PNG data URL (data:image/png;base64,…).');
		const ref = image.trim();
		const load = async () => {
			let resolved: VectorResolvedImage | null | undefined;
			try {
				resolved = await resolveImage(ref, { maxPixels: VECTOR_TRACE_MAX_PIXELS });
			} catch (e) {
				return fail(`The image "${ref}" could not be loaded: ${e instanceof Error ? e.message : String(e)}`);
			}
			return use(fromResolved(ref, resolved));
		};
		return load();
	};
	const imageResult = (r: VectorActionResult & { id?: string; ids?: string[] }) => {
		check(r);
		return {
			id: r.id,
			paths: r.ids!.map((id) => {
				const n = controller.getNode(id) as VectorPathNode;
				return { id, name: n.name, fill: n.fill, subpaths: n.subpaths.length };
			})
		};
	};

	const traceCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}traceImage`,
			label: 'Image Trace…',
			keywords: ['trace', 'image trace', 'live trace', 'vectorize', 'bitmap to vector', 'png to svg', 'autotrace', 'posterize'],
			description:
				'Traces ' + IMAGE_WHAT + ' into vector paths and adds them as one group: `threshold` mode makes one even-odd path where the image is dark (or opaque with channel alpha); `color` mode makes a stacked path per colour (median-cut to `colors`, the most common at the bottom). Placed with its top-left at x, y and `width` wide (default one unit per pixel). One undo step. Returns { id, paths: [{ id, name, fill, subpaths }] }.',
			params: {
				type: 'object',
				properties: {
					image: IMAGE_PARAM,
					mode: { type: 'string', enum: ['threshold', 'color'], description: 'threshold (one colour, default) or color (a path per colour).' },
					channel: { type: 'string', enum: ['luminance', 'alpha'], description: 'Threshold mode: trace dark pixels (luminance, default) or opaque ones (alpha).' },
					threshold: { type: 'number', minimum: 0, maximum: 1, description: 'Threshold mode: inside where darkness (or alpha) reaches this (default 0.5).' },
					color: { type: 'string', description: 'Threshold mode: the fill (default black).' },
					colors: { type: 'integer', minimum: 2, maximum: 32, description: 'Colour mode: how many colours (default 6).' },
					tolerance: { type: 'number', exclusiveMinimum: 0, description: 'How far the outline may stray from the pixels, in pixels (default 1; larger is simpler).' },
					minArea: { type: 'number', minimum: 0, description: 'Drop shapes smaller than this many square pixels (default 10).' },
					cornerRoundness: { type: 'number', minimum: 0, maximum: 1, description: '0: polygons with sharp corners; 1: smooth curves (default 0.5).' },
					x: { type: 'number', description: 'Left edge in document units (default 0).' },
					y: { type: 'number', description: 'Top edge in document units (default 0).' },
					width: { type: 'number', exclusiveMinimum: 0, description: 'Width in document units (default: the image width in pixels).' },
					name: { type: 'string', description: 'Group name (default "Image Trace").' }
				},
				required: ['image'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { image: string } & VectorTraceOptions & { x?: number; y?: number; width?: number; name?: string }) => {
				const { image, ...options } = params;
				return withImage(image, (pixels) => imageResult(controller.traceImage(pixels, options)));
			}
		}
	];

	const IMAGE_PLACE = {
		image: resolveImage ? IMAGE_PARAM : ({ type: 'string', description: 'The picture as a data:image/png;base64,… URL (up to 4 million pixels).' } as const),
		x: { type: 'number', description: 'Left edge in document units (default 0).' },
		y: { type: 'number', description: 'Top edge in document units (default 0).' },
		width: { type: 'number', exclusiveMinimum: 0, description: 'Width in document units (default: the image width in pixels).' },
		name: { type: 'string', description: 'Group name (default: the style\'s name).' }
	} as const;
	const stylize = (style: VectorStylizeStyle, label: string, keywords: string[], description: string, props: Record<string, unknown>): CommandSpec => ({
		...base,
		id: `${prefix}${style}Image`,
		label,
		keywords: ['stylize', 'stylise', 'bitmap to vector', 'artistic', 'png to svg', ...keywords],
		description: `${resolveImage ? description.replace('a PNG', IMAGE_WHAT) : description} Added as one group placed with its top-left at x, y and width wide; colours of one kind share a compound path. One undo step. Returns { id, paths: [{ id, name, fill, subpaths }] }.`,
		params: { type: 'object', properties: { ...IMAGE_PLACE, ...props }, required: ['image'], additionalProperties: false },
		undoable: true,
		run: (_ctx: unknown, params: { image: string } & VectorStylizeOptions & { x?: number; y?: number; width?: number; name?: string }) => {
			const { image, ...options } = params;
			return withImage(image, (pixels) => imageResult(controller.stylizeImage(pixels, style, options)));
		}
	});
	const CELL = (dflt: number, what: string) => ({ type: 'number', minimum: 1, description: `${what} in image pixels (default ${dflt}); larger draws fewer, bigger shapes.` });
	const PALETTE = (dflt: number) => ({ type: 'integer', minimum: 2, maximum: 32, description: `Palette size (default ${dflt}).` });
	const stylizeCommands = (): CommandSpec[] => [
		stylize('mosaic', 'Mosaic from Image…', ['mosaic', 'tiles', 'pixelate', 'pixel art'], 'Turns a PNG into mosaic tiles: a square or round tile per cell in the colour under it.', {
			cell: CELL(12, 'Tile size'),
			shape: { type: 'string', enum: ['square', 'circle'], description: 'Tile shape (default square).' },
			gap: { type: 'number', minimum: 0, maximum: 0.9, description: 'Grout between tiles as a fraction of the tile (default 0.1).' },
			colors: PALETTE(12)
		}),
		stylize('halftone', 'Halftone from Image…', ['halftone', 'dots', 'comic', 'pop art', 'screen print'], 'Turns a PNG into halftone dots on a turned grid, each dot\'s area following how dark the picture is there.', {
			cell: CELL(8, 'Dot spacing'),
			angle: { type: 'number', description: 'Screen angle in degrees (default 45).' },
			color: { type: ['string', 'null'], description: 'Ink colour (default black); null keeps the picture\'s colours, reduced to `colors`.' },
			colors: PALETTE(12)
		}),
		stylize('lowPoly', 'Low Poly from Image…', ['low poly', 'triangles', 'polygon art', 'geometric', 'faceted'], 'Turns a PNG into low-poly art: a jittered grid of triangles, each in the colour under it.', {
			cell: CELL(24, 'Triangle size'),
			jitter: { type: 'number', minimum: 0, maximum: 0.5, description: 'How far the grid points wander, as a fraction of a cell (default 0.35).' },
			seed: { type: 'integer', description: 'Seed of the wandering (default 1): the same seed gives the same triangles.' },
			colors: PALETTE(16)
		}),
		stylize('hatch', 'Engraving from Image…', ['engraving', 'hatch', 'hatching', 'line art', 'woodcut', 'banknote'], 'Turns a PNG into an engraving: parallel lines on a turned grid that swell where the picture is dark and break where it is light.', {
			cell: CELL(6, 'Line spacing'),
			angle: { type: 'number', description: 'Line angle in degrees (default 45).' },
			color: { type: 'string', description: 'Ink colour (default black).' }
		})
	];

	const shadingResult = (id: string) => ({ id, shading: controller.getShading(id) ?? fail(`"${id}" has no mesh or freeform fill.`) });
	const COLOR = { type: 'string', description: 'A CSS colour.' } as const;
	const FREEFORM_POINT = {
		type: 'object',
		properties: {
			x: { type: 'number', description: 'Document units.' },
			y: { type: 'number', description: 'Document units.' },
			color: COLOR,
			opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Opacity 0–1 (default 1).' },
			spread: { type: 'number', minimum: 0, maximum: 1, description: 'Radius of pure colour round the point, as a fraction of half the shape\'s longer side (default 0).' }
		},
		required: ['x', 'y', 'color'],
		additionalProperties: false
	} as const;
	const LINES = { type: 'array', items: { type: 'array', items: { type: 'integer', minimum: 0 }, minItems: 2 }, description: 'Lines, each the point indices (two or more) a smooth curve runs through; the colours flow along it.' } as const;
	const SCOPE_IDS = { type: 'array', items: { type: 'string' }, description: 'Limit to these nodes and everything inside them (default: the whole document and its background; not the selection).' } as const;
	const recolorResult = (result: VectorRecolorResult) => {
		if (!result.ok) return fail(result.message);
		return { changed: result.changed, replaced: result.replaced, locked: result.locked };
	};
	const colorCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listColors`,
			label: 'List Colors',
			readOnly: true,
			keywords: ['colors', 'colours', 'palette', 'swatches', 'inventory', 'recolor'],
			description:
				'Lists every colour the artwork uses: fills, strokes, gradient stops, mesh and freeform points, brush paint, text runs, lens tints, frame fills, instance overrides, effect and filter colours, and the background. Returns { colors: [{ hex, uses, nodeIds, roles }] }, most used first; hex is lowercase #rrggbb (#rrggbbaa when not opaque). Pass a hex to vector.recolor.',
			params: { type: 'object', properties: { ids: SCOPE_IDS }, additionalProperties: false },
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const result = controller.listColors(params?.ids);
				if (!result.ok) return fail(result.message);
				return { colors: result.colors };
			}
		},
		{
			...base,
			id: `${prefix}recolor`,
			label: 'Recolor Artwork…',
			keywords: ['recolor', 'recolour', 'replace color', 'swap colours', 'palette', 'theme', 'variant'],
			description:
				'Replaces colours everywhere they are used (fills, strokes, gradient stops, mesh and freeform points, text, effects, filters, the background) as one undo step. Each map entry turns `from` into `to`; `preserve` keeps each colour\'s tint, lightness or hue, and `tolerance` also catches near shades. Locked nodes are left alone. Returns { changed (node ids), replaced: [{ from, to, uses }], locked }. Fails, changing nothing, when no colour matches: call vector.listColors first.',
			params: {
				type: 'object',
				properties: {
					map: {
						type: 'array',
						minItems: 1,
						description: 'The colours to replace, each { from, to }.',
						items: {
							type: 'object',
							properties: {
								from: { type: 'string', description: 'A colour in use, as vector.listColors returns it (e.g. "#e63946").' },
								to: { type: 'string', description: 'Its new colour: hex ("#1d3557", or "#1d355780" with alpha) or rgb().' }
							},
							required: ['from', 'to'],
							additionalProperties: false
						}
					},
					preserve: {
						type: 'string',
						enum: [...VECTOR_RECOLOR_PRESERVE_MODES],
						description: '"exact" (default): matched colours become `to`. "tint": shift them by the step from `from` to `to`, so lighter and darker variants stay lighter and darker. "lightness": take `to`\'s hue and chroma, keep each colour\'s lightness. "hue": take `to`\'s hue only.'
					},
					tolerance: { type: 'number', minimum: 0, maximum: 1, description: 'OKLab distance within which a colour counts as `from` (default 0: that colour only; 0.05 catches near-identical shades, 0.15 a whole family).' },
					ids: SCOPE_IDS
				},
				required: ['map'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { map: VectorRecolorEntry[]; preserve?: VectorRecolorPreserve; tolerance?: number; ids?: string[] }) =>
				recolorResult(controller.recolor(params.map, { preserve: params.preserve, tolerance: params.tolerance, ids: params.ids }))
		},
		{
			...base,
			id: `${prefix}reduceColors`,
			label: 'Reduce Colors…',
			keywords: ['limit colors', 'reduce colours', 'simplify palette', 'fewer colors', 'posterize'],
			description:
				'Reduces the artwork to at most `count` colours as one undo step: the closest colours (OKLab) merge into the most used of them. Returns { changed, replaced: [{ from, to, uses }], locked, colors } where colors is how many remain. Fails when there are already `count` or fewer.',
			params: {
				type: 'object',
				properties: {
					count: { type: 'integer', minimum: 1, description: 'The most colours to keep.' },
					ids: SCOPE_IDS
				},
				required: ['count'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { count: number; ids?: string[] }) => {
				const result = controller.reduceColors(params.count, { ids: params.ids });
				if (!result.ok) return fail(result.message);
				return { changed: result.changed, replaced: result.replaced, locked: result.locked, colors: result.colors };
			}
		}
	];
	const globalColorCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listGlobalColors`,
			label: 'List Global Colors',
			readOnly: true,
			keywords: ['global colors', 'swatches', 'brand colours', 'named colors', 'palette'],
			description:
				'Lists the document\'s global colours: named colours whose uses are every stored colour equal to them. Returns { globalColors: [{ id, name, color, uses, nodeIds }] }. Pass an id to vector.setGlobalColor to change every use at once.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => ({ globalColors: controller.listGlobalColors() })
		},
		{
			...base,
			id: `${prefix}addGlobalColor`,
			label: 'Add Global Color…',
			keywords: ['global color', 'swatch', 'brand colour', 'named color', 'link colour'],
			description:
				'Adds a named global colour. Every fill, stroke, gradient stop and other stored colour equal to it (now or later) is one of its uses, so vector.setGlobalColor changes them all. Returns { id, name, color, uses }. Fails for a taken name or a colour another global colour has.',
			params: {
				type: 'object',
				properties: {
					name: { type: 'string', minLength: 1, description: 'Display name, e.g. "Brand blue". Must be unique in the document.' },
					color: { type: 'string', description: 'The colour: hex ("#1d3557", "#1d355780" with alpha) or rgb(). Usually one vector.listColors returns.' }
				},
				required: ['name', 'color'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { name: string; color: string }) => {
				const result = controller.addGlobalColor(params.name, params.color);
				if (!result.ok) return fail(result.message);
				return result.color;
			}
		},
		{
			...base,
			id: `${prefix}setGlobalColor`,
			label: 'Edit Global Color…',
			keywords: ['global color', 'swatch', 'brand colour', 'change colour everywhere', 'rename swatch'],
			description:
				'Changes a global colour\'s colour and / or name as one undo step. A new colour goes to every use, on locked nodes too (translucent uses keep their alpha). Returns { id, name, color, changed (node ids), uses }. Fails for an unknown id or a colour another global colour has.',
			params: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'The global colour, as vector.listGlobalColors returns it (e.g. "gc1").' },
					color: { type: 'string', description: 'Its new colour: hex or rgb(). Omit to keep it.' },
					name: { type: 'string', minLength: 1, description: 'Its new name. Omit to keep it.' }
				},
				required: ['id'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string; color?: string; name?: string }) => {
				const result = controller.setGlobalColor(params.id, { color: params.color, name: params.name });
				if (!result.ok) return fail(result.message);
				return { ...result.color, changed: result.changed, uses: result.uses };
			}
		},
		{
			...base,
			id: `${prefix}removeGlobalColor`,
			label: 'Remove Global Color',
			keywords: ['global color', 'swatch', 'unlink colour', 'delete swatch'],
			description: 'Removes a global colour. Its uses keep their colour but are no longer linked. Returns { id }.',
			params: {
				type: 'object',
				properties: { id: { type: 'string', description: 'The global colour, as vector.listGlobalColors returns it.' } },
				required: ['id'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string }) => {
				const result = controller.removeGlobalColor(params.id);
				if (!result.ok) return fail(result.message);
				return { id: params.id };
			}
		}
	];
	const PATTERN_SETTINGS = {
		tile: { type: 'string', enum: ['grid', 'brick', 'hex'], description: 'How copies are laid: "grid" (default), "brick" (every other row shifted by `offset`) or "hex" (rows ¾ of a cell apart, every other one shifted half a cell).' },
		width: { type: 'number', exclusiveMinimum: 0, description: 'Cell width in the symbol\'s units (default: the art\'s width, "size tile to art").' },
		height: { type: 'number', exclusiveMinimum: 0, description: 'Cell height in the symbol\'s units (default: the art\'s height).' },
		spacingX: { type: 'number', description: 'Extra gap between cells across, symbol units (default 0; negative overlaps).' },
		spacingY: { type: 'number', description: 'Extra gap between rows, symbol units (default 0).' },
		offset: { type: 'number', minimum: 0, maximum: 1, description: 'Brick tiles: how far every other row shifts, as a fraction of the cell width (default 0.5).' },
		scale: { type: 'number', minimum: 0.01, maximum: 100, description: 'Size of the motif on the shape (default 1).' },
		angle: { type: 'number', description: 'Rotation of the whole pattern, degrees clockwise (default 0).' },
		x: { type: 'number', description: 'Where a cell\'s origin (the symbol\'s registration point) sits, in the shape\'s own units (default 0). Move it to shift the pattern.' },
		y: { type: 'number', description: 'As x, down (default 0).' }
	} as const;
	const patternCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listPatterns`,
			label: 'List Patterns',
			readOnly: true,
			keywords: ['pattern', 'patterns', 'tile', 'repeat', 'texture'],
			description:
				'Lists every pattern fill and stroke: { patterns: [{ nodeId, role ("fill" or "stroke"), layer (index in a paint stack, or null), pattern (symbolId and tiling settings), symbolName }] }. The motif is the symbol: edit it (vector.editSymbol) to change every use.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => ({ patterns: controller.listPatterns() })
		},
		{
			...base,
			id: `${prefix}makePattern`,
			label: 'Make Pattern',
			keywords: ['pattern', 'make pattern', 'motif', 'tile', 'swatch'],
			description:
				'Turns objects that share a parent (`ids`, default the selection) into a pattern motif: a new symbol whose registration point is their centre. The objects leave the artboard. With `fill`, also fills those shapes with the pattern. One undo step. Returns { symbolId, filled (ids) }; pass symbolId to vector.setPattern.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Objects to make the motif from (default: the selection).' },
					name: { type: 'string', description: 'Symbol name (default "Pattern n").' },
					fill: { ...IDS, description: 'Shapes to fill with the new pattern straight away (grid tiling, size to art). Default: none.' }
				},
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; name?: string; fill?: string[] } | undefined) => {
				const fillIds = params?.fill ?? [];
				const motif = ids(params) ?? controller.getState().selection;
				for (const id of fillIds) if (!controller.getNode(id)) return fail(`There is no node "${id}" to fill.`);
				const overlap = fillIds.find((id) => motif.includes(id));
				if (overlap) return fail(`"${overlap}" can't be both in the motif and filled by it.`);
				// With `fill`, both changes merge into one undo step.
				const merge = fillIds.length ? `make-pattern-${Date.now()}` : undefined;
				const r = controller.makeSymbol({ ids: ids(params), name: params?.name?.trim() || `Pattern ${controller.getSymbols().length + 1}`, place: false, label: 'Make Pattern', ...(merge ? { merge } : {}) });
				check(r);
				let filled: string[] = [];
				if (fillIds.length) {
					const f = controller.setPattern({ symbolId: r.symbolId! }, { ids: fillIds, merge });
					controller.endMergedEdit();
					check(f);
					filled = f.ids ?? [];
				}
				return { symbolId: r.symbolId, filled };
			}
		},
		{
			...base,
			id: `${prefix}setPattern`,
			label: 'Pattern Fill…',
			keywords: ['pattern', 'pattern fill', 'pattern stroke', 'tile', 'repeat', 'brick', 'hex', 'texture'],
			description:
				'Fills (or strokes, with role "stroke") the shapes in `ids` (default the selection; groups pass it on) with a live pattern of symbol `symbolId`, tiled on a grid, brick or hex layout, scaled, rotated and offset. Editing the symbol updates every use. One undo step. Returns { pattern, ids (the paths painted) }.',
			params: {
				type: 'object',
				properties: {
					symbolId: { type: 'string', description: 'The motif: a symbol id from vector.listSymbols or vector.makePattern.' },
					ids: IDS,
					role: { type: 'string', enum: ['fill', 'stroke'], description: 'Which paint gets the pattern (default "fill").' },
					...PATTERN_SETTINGS
				},
				required: ['symbolId'],
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { symbolId: string; ids?: string[]; role?: 'fill' | 'stroke' } & Record<string, unknown>) => {
				const { ids: targetIds, role, ...settings } = params;
				const r = controller.setPattern(settings as never, { ...(targetIds ? { ids: targetIds } : {}), ...(role ? { role } : {}) });
				if (!r.ok) return fail(r.message);
				return { pattern: r.pattern, ids: r.ids };
			}
		},
		{
			...base,
			id: `${prefix}expandPattern`,
			label: 'Expand Pattern',
			keywords: ['pattern', 'expand', 'flatten pattern', 'release pattern'],
			description:
				'Replaces a shape\'s pattern fill with what it draws: a clipping group of the shape\'s outline and one instance of the symbol per copy (strokes kept on top). One undo step. Returns { groupId, instances }. Fails past 4000 copies: scale the pattern up first.',
			params: {
				type: 'object',
				properties: { id: { type: 'string', description: 'The shape with the pattern fill (vector.listPatterns).' } },
				required: ['id'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string }) => {
				const r = controller.expandPattern(params.id);
				if (!r.ok) return fail(r.message);
				return { groupId: r.groupId, instances: r.instances };
			}
		}
	];
	const shadingCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}getShading`,
			label: 'Get Mesh or Freeform Gradient',
			readOnly: true,
			keywords: ['mesh', 'gradient mesh', 'freeform', 'freeform gradient', 'points'],
			description:
				'Returns a path\'s mesh or freeform fill with its points in document units: { id, shading } where shading is { type: "mesh", rows, columns, points (row by row), colors, opacities? } or { type: "freeform", points: [{ x, y, color, opacity?, spread? }], lines? }. Point indices are what the edit commands take.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'The path (from vector.list).' } }, required: ['id'], additionalProperties: false },
			run: (_ctx: unknown, params: { id: string }) => shadingResult(params.id)
		},
		{
			...base,
			id: `${prefix}setMeshGradient`,
			label: 'Create Gradient Mesh…',
			keywords: ['mesh', 'gradient mesh', 'coons', 'patch', 'shading', 'realistic', 'smooth shading'],
			description:
				'Fills paths (`ids`, default the selection) with a gradient mesh over their bounds: rows × columns smooth patches whose points blend colours. Colour it with `colors` (one per point, (rows + 1) × (columns + 1), row by row) or the four `corners`, else the current fill colour, then move and recolour points with vector.setMeshPoint. One undo step. Returns { meshes: [{ id, shading }] }.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Paths to fill (default: the selection).' },
					rows: { type: 'integer', minimum: 1, maximum: 32, description: 'Patch rows.' },
					columns: { type: 'integer', minimum: 1, maximum: 32, description: 'Patch columns.' },
					colors: { type: 'array', items: COLOR, description: 'A colour per point, row by row ((rows + 1) × (columns + 1) of them).' },
					corners: { type: 'array', items: COLOR, minItems: 4, maxItems: 4, description: 'Top-left, top-right, bottom-right and bottom-left colours, blended across.' }
				},
				required: ['rows', 'columns'],
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; rows: number; columns: number; colors?: string[]; corners?: [string, string, string, string] }) => {
				const list = ids(params);
				check(controller.setMeshGradient({ rows: params.rows, columns: params.columns, ...(params.colors ? { colors: params.colors } : {}), ...(params.corners ? { corners: params.corners } : {}) }, { ids: list }));
				return { meshes: list.map(shadingResult) };
			}
		},
		{
			...base,
			id: `${prefix}setMeshPoint`,
			label: 'Edit Mesh Point',
			keywords: ['mesh', 'mesh point', 'colour', 'move point'],
			description: 'Moves point `index` (row by row, from vector.getShading) of a path\'s gradient mesh to x, y (document units, both or neither) and / or sets its colour and opacity. One undo step. Returns { id, shading }.',
			params: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'The path.' },
					index: { type: 'integer', minimum: 0, description: 'Point index, row by row.' },
					x: { type: 'number', description: 'New position (document units).' },
					y: { type: 'number', description: 'New position (document units).' },
					color: COLOR,
					opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Opacity 0–1.' }
				},
				required: ['id', 'index'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string; index: number; x?: number; y?: number; color?: string; opacity?: number }) => {
				const { id, index, ...patch } = params;
				if (!Object.keys(patch).length) fail('Pass at least one of x / y, color, opacity.');
				check(controller.setMeshPoint(id, index, patch));
				return shadingResult(id);
			}
		},
		{
			...base,
			id: `${prefix}setFreeformGradient`,
			label: 'Create Freeform Gradient…',
			keywords: ['freeform', 'freeform gradient', 'colour points', 'shading', 'blend colours'],
			description:
				'Fills paths (`ids`, default the selection) with a freeform gradient: colour `points` placed anywhere (document units) blending into each other, with optional `lines` that carry colour along smooth curves. Without points, four or more are placed inside each path, coloured along `colors` (default its fill to white). One undo step. Returns { gradients: [{ id, shading }] }.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Paths to fill (default: the selection).' },
					points: { type: 'array', items: FREEFORM_POINT, description: 'The colour points (document units).' },
					lines: LINES,
					colors: { type: 'array', items: COLOR, description: 'Without points: colours the placed points take, first to last.' }
				},
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; points?: VectorFreeformPoint[]; lines?: number[][]; colors?: string[] } | undefined) => {
				const { ids: _i, ...input } = params ?? {};
				const list = ids(params);
				check(controller.setFreeformGradient(input, { ids: list }));
				return { gradients: list.map(shadingResult) };
			}
		},
		{
			...base,
			id: `${prefix}addFreeformPoint`,
			label: 'Add Freeform Point',
			keywords: ['freeform', 'colour point', 'add point'],
			description: 'Adds a colour point to a path\'s freeform gradient at x, y (document units), coloured `color` (default: the colour there now). One undo step. Returns { id, index, shading }.',
			params: {
				type: 'object',
				properties: { id: { type: 'string', description: 'The path.' }, x: { type: 'number', description: 'Document units.' }, y: { type: 'number', description: 'Document units.' }, color: COLOR, opacity: FREEFORM_POINT.properties.opacity, spread: FREEFORM_POINT.properties.spread },
				required: ['id', 'x', 'y'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string; x: number; y: number; color?: string; opacity?: number; spread?: number }) => {
				const { id, ...point } = params;
				const r = controller.addFreeformPoint(id, point);
				check(r);
				return { ...shadingResult(id), index: r.index };
			}
		},
		{
			...base,
			id: `${prefix}setFreeformPoint`,
			label: 'Edit Freeform Point',
			keywords: ['freeform', 'colour point', 'move point', 'spread'],
			description: 'Changes point `index` (from vector.getShading) of a path\'s freeform gradient: x, y (document units, both or neither), color, opacity, spread. One undo step. Returns { id, shading }.',
			params: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'The path.' },
					index: { type: 'integer', minimum: 0, description: 'Point index.' },
					x: { type: 'number', description: 'New position (document units).' },
					y: { type: 'number', description: 'New position (document units).' },
					color: COLOR,
					opacity: FREEFORM_POINT.properties.opacity,
					spread: FREEFORM_POINT.properties.spread
				},
				required: ['id', 'index'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string; index: number; x?: number; y?: number; color?: string; opacity?: number; spread?: number }) => {
				const { id, index, ...patch } = params;
				if (!Object.keys(patch).length) fail('Pass at least one of x / y, color, opacity, spread.');
				check(controller.setFreeformPoint(id, index, patch));
				return shadingResult(id);
			}
		},
		{
			...base,
			id: `${prefix}removeFreeformPoint`,
			label: 'Remove Freeform Point',
			keywords: ['freeform', 'colour point', 'delete point'],
			description: 'Removes point `index` of a path\'s freeform gradient (never the last one); lines through it close up and later indices shift down. One undo step. Returns { id, shading }.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'The path.' }, index: { type: 'integer', minimum: 0, description: 'Point index.' } }, required: ['id', 'index'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { id: string; index: number }) => {
				check(controller.removeFreeformPoint(params.id, params.index));
				return shadingResult(params.id);
			}
		},
		{
			...base,
			id: `${prefix}setFreeformLines`,
			label: 'Freeform Lines',
			keywords: ['freeform', 'lines', 'colour lines', 'curve'],
			description: 'Replaces the lines of a path\'s freeform gradient (an empty list removes them): each line is the point indices a smooth curve runs through, carrying the colours along it. One undo step. Returns { id, shading }.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'The path.' }, lines: LINES }, required: ['id', 'lines'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { id: string; lines: number[][] }) => {
				check(controller.setFreeformLines(params.id, params.lines));
				return shadingResult(params.id);
			}
		}
	];

	const snapResult = () => {
		const { grid, objects, guides, threshold, angles, tracking, trackPolar, polarRelative } = controller.getState().snap;
		return { grid, objects, guides, threshold, angles: [...angles], tracking: tracking !== false, trackPolar: !!trackPolar, polarRelative: !!polarRelative };
	};
	const trackingCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}getSnapOptions`,
			label: 'Snap Options',
			readOnly: true,
			keywords: ['snap', 'grid', 'polar', 'tracking', 'angles', 'guides'],
			description: 'Returns the snap options: grid (0 = off), objects, guides, threshold (screen px), angles (polar / construction angles in degrees, counter-clockwise on the page), tracking, trackPolar, polarRelative.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => snapResult()
		},
		{
			...base,
			id: `${prefix}setSnapOptions`,
			label: 'Set Snap Options…',
			keywords: ['snap', 'grid', 'polar', 'polar tracking', 'object snap tracking', 'otrack', 'angles', 'increment'],
			description:
				'Changes how drawing snaps for people at the pointer (it does not move anything already drawn). polarIncrement sets angles to every multiple of it (plus additionalAngles). Pass at least one. Returns the options as vector.getSnapOptions does.',
			params: {
				type: 'object',
				properties: {
					grid: { type: 'number', minimum: 0, description: 'Grid size in document units; 0 turns the grid off.' },
					objects: { type: 'boolean', description: 'Snap to other objects, construction angles and tracking.' },
					guides: { type: 'boolean', description: 'Show smart guide lines and labels.' },
					threshold: { type: 'number', exclusiveMinimum: 0, description: 'How near a target pulls, in screen pixels (default 5).' },
					angles: { type: 'array', items: { type: 'number' }, description: 'Polar / construction angles in degrees (counter-clockwise on the page). Overrides polarIncrement.' },
					polarIncrement: { type: 'number', exclusiveMinimum: 0, maximum: 360, description: 'Polar tracking increment in degrees (e.g. 15, 30, 45, 90): sets angles to its multiples.' },
					additionalAngles: { type: 'array', items: { type: 'number' }, description: 'Extra polar angles in degrees, added to polarIncrement\'s.' },
					tracking: { type: 'boolean', description: 'Object snap tracking: resting the pointer on an anchor acquires it (default true).' },
					trackPolar: { type: 'boolean', description: 'Acquired points send paths at every polar angle, not only horizontal and vertical (default false).' },
					polarRelative: { type: 'boolean', description: 'The pen measures polar angles from its last segment (default false).' }
				},
				additionalProperties: false
			},
			run: (_ctx: unknown, params: { grid?: number; objects?: boolean; guides?: boolean; threshold?: number; angles?: number[]; polarIncrement?: number; additionalAngles?: number[]; tracking?: boolean; trackPolar?: boolean; polarRelative?: boolean } | undefined) => {
				const { polarIncrement, additionalAngles, ...rest } = params ?? {};
				if (!Object.keys(params ?? {}).length) fail('Pass at least one option.');
				if (rest.angles?.some((a) => !Number.isFinite(a))) fail('angles must be numbers (degrees).');
				if (additionalAngles && polarIncrement === undefined) fail('additionalAngles go with polarIncrement.');
				const angles = rest.angles ?? (polarIncrement !== undefined ? vectorPolarAngles(polarIncrement, additionalAngles) : undefined);
				controller.setSnap({ ...rest, ...(angles ? { angles } : {}) });
				return snapResult();
			}
		},
		{
			...base,
			id: `${prefix}addPathByDimensions`,
			label: 'Draw by Dimensions…',
			keywords: ['dimensions', 'length', 'angle', 'polar', 'typed', 'direct distance', 'polyline', 'cad', 'turtle'],
			description:
				'Adds a path drawn by typed dimensions, as in CAD: from start, each step goes { length, angle } (degrees, counter-clockwise on the page: 0 right, 90 up), { dx, dy } (an offset) or { x, y } (a position), all in document units. closed joins the last point to the first. Default style. One undo step; selects it. Returns { id, anchors }.',
			params: {
				type: 'object',
				properties: {
					start: { type: 'object', properties: { x: { type: 'number', description: 'Document units.' }, y: { type: 'number', description: 'Document units.' } }, required: ['x', 'y'], additionalProperties: false, description: 'The first point.' },
					steps: {
						type: 'array',
						minItems: 1,
						description: 'Each next point: { length, angle }, { dx, dy } or { x, y }.',
						items: {
							anyOf: [
								{ type: 'object', properties: { length: { type: 'number', description: 'Distance from the previous point.' }, angle: { type: 'number', description: 'Degrees counter-clockwise on the page (0 right, 90 up).' } }, required: ['length', 'angle'], additionalProperties: false },
								{ type: 'object', properties: { dx: { type: 'number', description: 'Offset right.' }, dy: { type: 'number', description: 'Offset down.' } }, required: ['dx', 'dy'], additionalProperties: false },
								{ type: 'object', properties: { x: { type: 'number', description: 'Position.' }, y: { type: 'number', description: 'Position.' } }, required: ['x', 'y'], additionalProperties: false }
							]
						}
					},
					closed: { type: 'boolean', description: 'Close the path (default false).' },
					name: { type: 'string', description: 'Path name (default "Path").' }
				},
				required: ['start', 'steps'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: Parameters<VectorEditorController['addPathByDimensions']>[0]) => {
				const r = controller.addPathByDimensions(params);
				if (!r.ok) fail(r.message);
				return { id: (r as { id: string }).id, anchors: r.anchors };
			}
		}
	];

	const connectorResult = (id: string) => controller.getConnectors().find((x) => x.id === id) ?? fail(`"${id}" is not a connector.`);
	const SIDE = { type: 'string', enum: VECTOR_CONNECTOR_SIDES, description: 'Which site: the middle of the object\'s top, right, bottom or left side (its own, unrotated bounds, turned with it), its centre, or auto (the side facing the other end, chosen again on every edit; the default).' } as const;
	const GLUED_END = {
		type: 'object',
		properties: { nodeId: { type: 'string', description: 'The object to glue to (not a connector).' }, side: SIDE },
		required: ['nodeId'],
		additionalProperties: false
	} as const;
	const CONNECTOR_END = {
		description: 'An end glued to an object, { nodeId, side? }, or a free point { x, y } in document units.',
		anyOf: [GLUED_END, { type: 'object', properties: { x: { type: 'number', description: 'Document units.' }, y: { type: 'number', description: 'Document units.' } }, required: ['x', 'y'], additionalProperties: false }]
	} as const;
	const ROUTE_PROPS = {
		route: { type: 'string', enum: VECTOR_CONNECTOR_ROUTES, description: 'straight (default), elbow (right angles, leaving and entering along the sides) or curved (an S-curve with handles along the sides).' },
		radius: { type: 'number', minimum: 0, description: 'Corner radius of an elbow route\'s bends, document units (default 0).' },
		gap: { type: 'number', minimum: 0, description: 'How far an elbow or curve runs straight out of a glued side before turning, document units (default 16).' }
	} as const;
	const connectorCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listConnectors`,
			label: 'List Connectors',
			readOnly: true,
			keywords: ['connector', 'connectors', 'arrows', 'links', 'edges', 'diagram', 'flowchart'],
			description:
				'Lists every connector: id, name, route, radius, and each end: the glued nodeId, its side setting and the side in use (resolvedSide), and where the end is (x, y, document units). An end without nodeId is free.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => ({ connectors: controller.getConnectors() })
		},
		{
			...base,
			id: `${prefix}listConnectionSites`,
			label: 'List Connection Sites',
			readOnly: true,
			keywords: ['connector', 'sites', 'anchors', 'ports', 'glue'],
			description: 'Returns the connection sites of an object: { sites: [{ side, x, y, nx, ny }] } in document units for top, right, bottom, left and centre (n is the outward normal). Empty for connectors, hidden objects or ones without extent.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'The object (from vector.list).' } }, required: ['id'], additionalProperties: false },
			run: (_ctx: unknown, params: { id: string }) => ({ sites: controller.getConnectionSites(params.id) ?? fail(`There is no node "${params.id}".`) })
		},
		{
			...base,
			id: `${prefix}connect`,
			label: 'Connect…',
			keywords: ['connector', 'connect', 'arrow', 'link', 'edge', 'flowchart', 'diagram', 'line between'],
			description:
				'Adds a connector between two objects (or free points): each glued end follows its object whenever it moves, resizes or turns, through every later edit. Default: straight, the default stroke, a triangle arrowhead at the end. One undo step; selects it. Returns the connector as vector.listConnectors lists it.',
			params: {
				type: 'object',
				properties: {
					start: CONNECTOR_END,
					end: CONNECTOR_END,
					...ROUTE_PROPS,
					name: { type: 'string', description: 'Connector name (default "Connector").' },
					stroke: PAINT,
					strokeWidth: { type: 'number', minimum: 0, description: 'Stroke width in document units (default the editor default).' },
					startArrow: { type: ['string', 'null'], enum: [...VECTOR_ARROWHEADS, null], description: 'Head at the start, or null for none (default none).' },
					endArrow: { type: ['string', 'null'], enum: [...VECTOR_ARROWHEADS, null], description: 'Head at the end, or null for none (default triangle).' }
				},
				required: ['start', 'end'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: Parameters<VectorEditorController['addConnector']>[0]) => {
				const r = controller.addConnector(params);
				if (!r.ok) fail(r.message);
				return connectorResult((r as { id: string }).id);
			}
		},
		{
			...base,
			id: `${prefix}setConnector`,
			label: 'Connector Options…',
			keywords: ['connector', 'glue', 'unglue', 'route', 'elbow', 'curved', 'straight', 'reconnect'],
			description:
				'Changes connectors (`ids`, default the selection): start / end glue an end to another object ({ nodeId, side? }) or unglue it (null; the end stays where it is); route, radius, gap set how they run. A plain open path given by id becomes a connector. Pass at least one. One undo step. Returns { connectors } as vector.listConnectors lists them.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Connector (or open path) ids (default: the selection).' },
					start: { anyOf: [GLUED_END, { type: 'null' }], description: 'Glue the start to { nodeId, side? }, or null to unglue it.' },
					end: { anyOf: [GLUED_END, { type: 'null' }], description: 'Glue the end to { nodeId, side? }, or null to unglue it.' },
					...ROUTE_PROPS
				},
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; start?: VectorConnectorEnd | null; end?: VectorConnectorEnd | null; route?: VectorConnectorRoute; radius?: number; gap?: number } | undefined) => {
				const { ids: list, ...patch } = params ?? {};
				if (!Object.keys(patch).length) fail('Pass at least one of start, end, route, radius, gap.');
				const targets = ids({ ids: list });
				check(controller.setConnector(patch, { ids: targets }));
				return { connectors: targets.map(connectorResult) };
			}
		}
	];

	const frameResult = (id: string) => controller.getFrames().find((f) => f.id === id) ?? fail(`"${id}" is not a frame.`);
	const FRAME_PAINT = { ...PAINT, description: `The frame's background, drawn below its children. ${PAINT.description}` };
	const pagesResult = () => controller.getPages();
	const pageCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listPages`,
			label: 'Pages',
			keywords: ['pages', 'master page', 'multipage', 'page numbers', 'document pages'],
			description: 'Lists the document\'s pages (top-level frames that are not master pages, in order) and its master pages: { pages: [{ id, name, number, masterId, bounds }], masters: [{ id, name, usedBy, bounds }] }. Place master art inside the master bounds.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => pagesResult()
		},
		{
			...base,
			id: `${prefix}addPage`,
			label: 'Add Page',
			keywords: ['page', 'add page', 'new page', 'insert page', 'multipage'],
			description:
				'Adds a page: a frame the size of the last page (or the document) right of the others, after page `after` (default last), using master `masterId` (default: the last page\'s master; null for none). The first page of a document without frames covers the artboard and takes its art in. Add art to it with parentId. One undo step. Returns { id } and the pages.',
			params: {
				type: 'object',
				properties: {
					name: { type: 'string', description: 'Page name (default "Page n").' },
					masterId: { type: ['string', 'null'], description: 'Master page id, or null for none (default: the last page\'s master).' },
					after: { type: 'string', description: 'Page id to insert after (default: at the end).' }
				},
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { name?: string; masterId?: string | null; after?: string } | undefined) => {
				const r = controller.addPage(params ?? {});
				check(r);
				return { id: (r as { id: string }).id, ...pagesResult() };
			}
		},
		{
			...base,
			id: `${prefix}addMasterPage`,
			label: 'Add Master Page',
			keywords: ['master page', 'template page', 'header', 'footer', 'page numbers'],
			description:
				'Adds an empty master page (a frame below the pages, not a page itself). Art added to it (parentId: its id) shows on every page using it, laid out by each object\'s resizing constraints; text there can show {page} and {pages}. `assignTo` page ids or "all" make pages use it. One undo step. Returns { id } and the pages.',
			params: {
				type: 'object',
				properties: {
					name: { type: 'string', description: 'Master name (default "Master A", "Master B", …).' },
					assignTo: { anyOf: [{ type: 'string', enum: ['all'] }, { ...IDS }], description: 'Pages that use it: "all" or page ids (default none).' }
				},
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { name?: string; assignTo?: string[] | 'all' } | undefined) => {
				const r = controller.addMasterPage(params ?? {});
				check(r);
				return { id: (r as { id: string }).id, ...pagesResult() };
			}
		},
		{
			...base,
			id: `${prefix}setPageMaster`,
			label: 'Apply Master Page',
			keywords: ['master page', 'apply master', 'page template'],
			description: 'Makes pages (`ids`, default the selected pages) use master page `masterId`, or none with null. One undo step. Returns the pages.',
			params: { type: 'object', properties: { ids: { ...IDS, description: 'Page ids (default: the selected pages).' }, masterId: { type: ['string', 'null'], description: 'Master page id, or null for none.' } }, required: ['masterId'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; masterId: string | null }) => {
				check(controller.setPageMaster(params.masterId, params.ids ? { ids: params.ids } : {}));
				return pagesResult();
			}
		},
		{
			...base,
			id: `${prefix}movePage`,
			label: 'Move Page',
			keywords: ['page order', 'reorder pages', 'move page'],
			description: 'Moves page `id` to position `index` (0-based) in the page order; page numbers follow. One undo step. Returns the pages.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'The page.' }, index: { type: 'integer', minimum: 0, description: 'New position, 0 for first.' } }, required: ['id', 'index'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { id: string; index: number }) => {
				check(controller.movePage(params.id, params.index));
				return pagesResult();
			}
		},
		{
			...base,
			id: `${prefix}goToPage`,
			label: 'Go to Page',
			keywords: ['go to page', 'navigate', 'show page', 'zoom to page'],
			description: 'Selects a page or master page and brings it into view for the user (fitted when the canvas size is given). Not an undo step. Returns { id }.',
			params: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'Page or master page id.' },
					canvasWidth: { type: 'number', exclusiveMinimum: 0, description: 'Canvas width in screen pixels, to fit the page (optional).' },
					canvasHeight: { type: 'number', exclusiveMinimum: 0, description: 'Canvas height in screen pixels, to fit the page (optional).' }
				},
				required: ['id'],
				additionalProperties: false
			},
			run: (_ctx: unknown, params: { id: string; canvasWidth?: number; canvasHeight?: number }) => {
				const size = params.canvasWidth && params.canvasHeight ? { width: params.canvasWidth, height: params.canvasHeight } : undefined;
				check(controller.goToPage(params.id, size ? { size } : {}));
				return { id: params.id };
			}
		}
	];

	const frameCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listFrames`,
			label: 'List Frames',
			readOnly: true,
			keywords: ['frame', 'frames', 'artboard', 'artboards', 'board', 'page', 'constraints'],
			description:
				'Lists every frame (top-level ones are artboards): id, name, parentId, artboard, frame { x, y, width, height, fill, clip } in its own space, bounds in document space, and its children with their resizing constraints (horizontal left|right|leftRight|center|scale, vertical top|bottom|topBottom|center|scale).',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => ({ frames: controller.getFrames() })
		},
		{
			...base,
			id: `${prefix}addFrame`,
			label: 'Add Frame…',
			keywords: ['frame', 'artboard', 'board', 'page', 'new artboard', 'canvas size'],
			description:
				'Adds an empty top-level frame (an artboard) at x, y with width × height (document units), white unless `fill` says otherwise, clipping its contents unless clip is false. With adopt: true the top-level objects it fully encloses move into it. Selects it. One undo step. Returns the frame as vector.listFrames lists it.',
			params: {
				type: 'object',
				properties: {
					x: { type: 'number', description: 'Left edge (document units).' },
					y: { type: 'number', description: 'Top edge (document units).' },
					width: { type: 'number', exclusiveMinimum: 0, description: 'Width (document units).' },
					height: { type: 'number', exclusiveMinimum: 0, description: 'Height (document units).' },
					name: { type: 'string', description: 'Frame name (default "Frame n").' },
					fill: FRAME_PAINT,
					clip: { type: 'boolean', description: 'Clip the children to the frame (default true).' },
					adopt: { type: 'boolean', description: 'Move the top-level objects wholly inside the rectangle into the frame (default false).' }
				},
				required: ['x', 'y', 'width', 'height'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { x: number; y: number; width: number; height: number; name?: string; fill?: VectorPaint; clip?: boolean; adopt?: boolean }) => {
				const r = controller.addFrame(params);
				if (!r.ok) fail(r.message);
				return frameResult((r as { id: string }).id);
			}
		},
		{
			...base,
			id: `${prefix}frameSelection`,
			label: 'Frame Selection',
			shortcut: 'Mod+Alt+G',
			keywords: ['frame', 'artboard', 'wrap', 'group', 'board', 'container'],
			description:
				'Puts objects that share a parent (`ids`, default the selection) into a new frame fitted to their bounds plus padding, in their place in the stacking order. No fill unless given; clips unless clip is false. Selects the frame. One undo step. Returns the frame as vector.listFrames lists it.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Objects to frame, sharing a parent (default: the selection).' },
					padding: { type: 'number', minimum: 0, description: 'Space around the objects inside the frame, document units (default 0).' },
					name: { type: 'string', description: 'Frame name (default "Frame n").' },
					fill: FRAME_PAINT,
					clip: { type: 'boolean', description: 'Clip the children to the frame (default true).' }
				},
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; padding?: number; name?: string; fill?: VectorPaint; clip?: boolean } | undefined) => {
				const r = controller.frameSelection({ ...params, ids: ids(params) });
				if (!r.ok) fail(r.message);
				return frameResult((r as { id: string }).id);
			}
		},
		{
			...base,
			id: `${prefix}setFrame`,
			label: 'Frame Options…',
			keywords: ['frame', 'artboard', 'resize', 'size', 'background', 'clip', 'clip content'],
			description:
				'Changes frames (`ids`, default the selected frame or the one holding the selection). x, y, width, height move and resize the rectangle (frame space); the children follow their resizing constraints instead of scaling (see vector.setResizing). fill sets the background (null for none); clip whether children outside are hidden. Pass at least one. One undo step. Returns { frames } as vector.listFrames lists them.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Frame ids (default: the selected frame, or the frame holding the selection).' },
					x: { type: 'number', description: 'New left edge (frame space, document units).' },
					y: { type: 'number', description: 'New top edge (frame space, document units).' },
					width: { type: 'number', exclusiveMinimum: 0, description: 'New width (document units).' },
					height: { type: 'number', exclusiveMinimum: 0, description: 'New height (document units).' },
					fill: FRAME_PAINT,
					clip: { type: 'boolean', description: 'true: hide children outside the frame; false: let them show.' }
				},
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; x?: number; y?: number; width?: number; height?: number; fill?: VectorPaint; clip?: boolean } | undefined) => {
				const { ids: list, ...patch } = params ?? {};
				if (!Object.keys(patch).length) fail('Pass at least one of x, y, width, height, fill, clip.');
				const before = new Set(controller.getFrames().map((f) => f.id));
				check(controller.setFrame(patch, list ? { ids: list } : {}));
				const targets = list ?? controller.getFrames().filter((f) => before.has(f.id) && (controller.getState().selection.includes(f.id) || f.children.some((c) => controller.getState().selection.includes(c.id)))).map((f) => f.id);
				return { frames: targets.map(frameResult) };
			}
		},
		{
			...base,
			id: `${prefix}setResizing`,
			label: 'Resizing Constraints…',
			keywords: ['constraints', 'resizing', 'pin', 'anchor', 'responsive', 'stretch', 'frame', 'artboard'],
			description:
				'Sets how objects directly inside a frame (`ids`, default the selection) follow it when the frame is resized: horizontal left (keep the left margin, the default), right, leftRight (keep both margins: stretch), center or scale; vertical top (default), bottom, topBottom, center or scale. Text keeps its font size (area text takes the new width). A missing axis keeps its value. One undo step. Returns { nodes: [{ id, horizontal, vertical }] }.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Objects directly inside a frame (default: the selection).' },
					horizontal: { type: 'string', enum: VECTOR_HORIZONTAL_RESIZING, description: 'left, right, leftRight (stretch), center or scale.' },
					vertical: { type: 'string', enum: VECTOR_VERTICAL_RESIZING, description: 'top, bottom, topBottom (stretch), center or scale.' }
				},
				additionalProperties: false
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[]; horizontal?: VectorHorizontalResizing; vertical?: VectorVerticalResizing } | undefined) => {
				const list = ids(params);
				check(controller.setResizing({ ...(params?.horizontal ? { horizontal: params.horizontal } : {}), ...(params?.vertical ? { vertical: params.vertical } : {}) }, { ids: list }));
				return { nodes: list.map((id) => ({ id, horizontal: controller.getNode(id)?.resizing?.horizontal ?? 'left', vertical: controller.getNode(id)?.resizing?.vertical ?? 'top' })) };
			}
		},
		{
			...base,
			id: `${prefix}exportFrameSvg`,
			label: 'Export Frame as SVG',
			readOnly: true,
			keywords: ['export', 'artboard', 'frame', 'svg', 'download', 'save'],
			description: 'Returns one frame (an artboard) as an SVG document of its own size, its top-left corner at the origin. Returns { svg, width, height }.',
			params: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'The frame (from vector.listFrames).' },
					precision: { type: 'integer', minimum: 0, maximum: 8, description: 'Decimal places in coordinates (default 3).' }
				},
				required: ['id'],
				additionalProperties: false
			},
			run: (_ctx: unknown, params: { id: string; precision?: number }) => {
				const f = frameResult(params.id);
				const svg = controller.frameToSvg(params.id, params.precision !== undefined ? { precision: params.precision } : {})!;
				return { svg, width: f.frame.width, height: f.frame.height };
			}
		}
	];

	const constraintCommands = (): CommandSpec[] => [
		{
			...base,
			id: `${prefix}listConstraints`,
			label: 'List Constraints',
			readOnly: true,
			keywords: ['constraints', 'dimensions', 'parametric', 'dof', 'degrees of freedom', 'cad'],
			description:
				'Reads the parametric state: every constraint (id, kind, refs with anchor ids, value expression, name, evaluated value, satisfied), the named parameters, the degrees of freedom left (dof, status unconstrained / under / fully / over, redundant equations, per path) and any conflicts the last solve reported. Constraints are solved after every edit.',
			params: { type: 'object', properties: {}, additionalProperties: false },
			run: () => constraintsSummary()
		},
		{
			...base,
			id: `${prefix}addConstraint`,
			label: 'Add Constraint…',
			keywords: ['constraint', 'coincident', 'parallel', 'perpendicular', 'horizontal', 'vertical', 'tangent', 'equal', 'distance', 'angle', 'radius', 'dimension', 'fix', 'cad'],
			description:
				'Adds a constraint and solves (geometry moves as little as possible). Refs: anchors by { nodeId, subpath, index } (or anchor id), `handle`, `segment: true` (the line from the anchor to the next), or `circle: true` (a round path). Kinds: coincident (2 points, point + segment, point + circle), collinear (2 segments), concentric (2 circles or circle + point), fix (any), parallel / perpendicular (2 segments), horizontal / vertical (a segment or 2 points), tangent (segment + circle, 2 circles, or 1 anchor: G1), smooth (1 anchor: G2), symmetric (2 points + a segment axis), equal (2 segments or 2 circles), distance (a segment, 2 points or point + segment; `axis`), angle (2 segments, degrees), radius / diameter (a circle). Dimensional kinds take `value` (an expression; default the current measure) and `name`. Fails, changing nothing, on a conflict or a redundant constraint, naming the constraints involved. One undo step. Returns { id, constraint }.',
			params: {
				type: 'object',
				properties: {
					kind: { type: 'string', enum: VECTOR_CONSTRAINT_KINDS, description: 'The constraint kind.' },
					refs: { type: 'array', items: CONSTRAINT_REF, minItems: 1, maxItems: 3, description: 'What it constrains, in the order the kind lists.' },
					value: { type: ['string', 'number'], description: 'Dimensional kinds: the value (document units, degrees for angle) or an expression of parameters ("w / 2").' },
					name: { type: 'string', description: 'Dimensional kinds: a name expressions can use (default d1, ang1, rad1, dia1, …).' },
					axis: { type: 'string', enum: ['aligned', 'horizontal', 'vertical'], description: 'distance: measured along the line between (default), horizontally or vertically.' }
				},
				required: ['kind', 'refs'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: VectorConstraintInput) => {
				const r = controller.addConstraint(params);
				check(r);
				return { id: r.id, constraint: controller.getConstraints().find((c) => c.id === r.id) };
			}
		},
		{
			...base,
			id: `${prefix}removeConstraint`,
			label: 'Remove Constraint',
			keywords: ['constraint', 'delete', 'remove', 'unconstrain'],
			description: 'Removes constraints by id (from vector.listConstraints); the geometry stays where it is. One undo step. Returns { ids }.',
			params: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Constraint ids.' } }, required: ['ids'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { ids: string[] }) => {
				check(controller.removeConstraints(params.ids));
				return { ids: params.ids };
			}
		},
		{
			...base,
			id: `${prefix}setConstraintValue`,
			label: 'Set Dimension…',
			keywords: ['dimension', 'value', 'parameter', 'expression', 'driving'],
			description:
				'Sets the value of a dimensional constraint (by id or name) or of a named parameter (creating it; null removes a parameter) and solves. Values are expressions: numbers, names, + - * /, parentheses, pi. Fails, changing nothing, when it does not evaluate or the constraints cannot meet it. One undo step. Returns the parametric summary (vector.listConstraints).',
			params: {
				type: 'object',
				properties: {
					key: { type: 'string', description: 'A dimensional constraint\'s id or name, or a parameter name.' },
					value: { type: ['string', 'number', 'null'], description: 'The new value or expression; null removes a parameter.' }
				},
				required: ['key', 'value'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { key: string; value: string | number | null }) => {
				check(controller.setConstraintValue(params.key, params.value));
				return constraintsSummary();
			}
		},
		{
			...base,
			id: `${prefix}autoConstrain`,
			label: 'Auto Constrain',
			keywords: ['auto constrain', 'infer', 'constraints', 'parametric', 'sketch'],
			description:
				'Adds the constraints a sketch already nearly satisfies (within `distanceTolerance` document units, default 0.5, and `angleTolerance` degrees, default 1): coincident points of different paths, concentric / tangent circles, a segment tangent to a circle, horizontal and vertical segments, collinear, perpendicular (connected) and parallel segments, equal lengths and radii. Skips any that would conflict or repeat others. `ids` limits it to some paths (default the selection, or all). One undo step. Returns { ids } of the constraints added.',
			params: {
				type: 'object',
				properties: {
					ids: { ...IDS, description: 'Paths or groups to constrain (default: the selection, or every path).' },
					distanceTolerance: { type: 'number', minimum: 0, description: 'How close points must be to count as coincident (document units, default 0.5).' },
					angleTolerance: { type: 'number', minimum: 0, maximum: 45, description: 'How close to level, square or parallel lines must be (degrees, default 1).' },
					kinds: { type: 'array', items: { type: 'string', enum: VECTOR_CONSTRAINT_KINDS }, description: 'Kinds to infer (default all).' }
				},
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; distanceTolerance?: number; angleTolerance?: number; kinds?: VectorConstraintKind[] } | undefined) => {
				const r = controller.autoConstrain(params ?? {});
				check(r);
				return { ids: r.ids };
			}
		}
	];

	return withVectorPlayback(controller, prefix, [
		{
			...base,
			id: `${prefix}list`,
			label: 'List Vector Nodes',
			readOnly: true,
			keywords: ['layers', 'shapes', 'document', 'outline'],
			description: 'Lists every node (paths and groups, depth first) with bounds, style, path data and selection.',
			run: list
		},
		{
			...base,
			id: `${prefix}select`,
			label: 'Select Nodes',
			keywords: ['pick', 'choose'],
			description: 'Selects nodes by id (empty list clears the selection).',
			params: { type: 'object', properties: { ids: { type: 'array', items: { type: 'string' } }, add: { type: 'boolean' } }, required: ['ids'] },
			run: (_ctx: unknown, params: { ids: string[]; add?: boolean }) => {
				for (const id of params.ids) if (!controller.getNode(id)) fail(`There is no node "${id}".`);
				if (!params.ids.length && !params.add) controller.clearSelection();
				else controller.select(params.ids, { add: params.add });
				return { selection: controller.getState().selection };
			}
		},
		{
			...base,
			id: `${prefix}addShape`,
			label: 'Add Shape…',
			keywords: ['rectangle', 'ellipse', 'circle', 'polygon', 'star', 'line', 'draw'],
			description: 'Adds a rectangle, ellipse, polygon, star or line in document units, using the current default style unless overridden.',
			params: {
				type: 'object',
				properties: {
					kind: { type: 'string', enum: ['rect', 'ellipse', 'polygon', 'star', 'line'] },
					x: { type: 'number' },
					y: { type: 'number' },
					width: { type: 'number', description: 'For a line: the x offset of its end.' },
					height: { type: 'number', description: 'For a line: the y offset of its end.' },
					cornerRadius: { type: 'number', minimum: 0, description: 'Live corner radius of a rect, polygon or star.' },
					cornerKind: { type: 'string', enum: VECTOR_CORNER_KINDS },
					sides: { type: 'integer', minimum: 3 },
					points: { type: 'integer', minimum: 3 },
					innerRatio: { type: 'number', minimum: 0, maximum: 1 },
					name: { type: 'string' },
					parentId: PARENT_ID,
					...STYLE_PROPS
				},
				required: ['kind', 'x', 'y', 'width', 'height']
			},
			undoable: true,
			run: (_ctx: unknown, params: VectorShapeInput & { parentId?: string }) => {
				const { parentId, ...input } = params;
				return { id: controller.addShape(input, parentOf(parentId)) };
			}
		},
		{
			...base,
			id: `${prefix}addPath`,
			label: 'Add Path…',
			keywords: ['svg', 'path data', 'bezier', 'curve'],
			description: 'Adds a path from SVG path data (`d`), in document units.',
			params: { type: 'object', properties: { d: { type: 'string' }, name: { type: 'string' }, parentId: PARENT_ID, ...STYLE_PROPS }, required: ['d'] },
			undoable: true,
			run: (_ctx: unknown, params: { d: string; name?: string; parentId?: string } & Record<string, unknown>) => {
				const id = controller.addPath(params.d, { ...pickStyle(params), ...(params.name ? { name: params.name } : {}) }, parentOf(params.parentId));
				const node = controller.getNode(id);
				if (node?.type === 'path' && !node.subpaths.length) {
					controller.undo();
					fail('The path data has no points.');
				}
				return { id };
			}
		},
		{
			...base,
			id: `${prefix}addImage`,
			label: 'Place Image…',
			keywords: ['image', 'picture', 'photo', 'raster', 'bitmap', 'png', 'jpeg', 'place', 'embed', 'link'],
			description:
				'Places a raster image over a box, in document units (or the parent group\'s space): `href` is an absolute URL, a site path (`/assets/…`) or a `data:` URL. `preserveAspectRatio` as in SVG (default `xMidYMid meet`: fit inside the box; `none` stretches; add `slice` to cover). Images move, rotate, scale, mask and export to SVG like shapes; they have no fill, stroke or path effects. Returns `{ id }`.',
			params: {
				type: 'object',
				properties: {
					href: { type: 'string', description: 'The picture: an absolute URL, a site path or a data: URL.' },
					x: { type: 'number', description: 'Left of the box (default 0).' },
					y: { type: 'number', description: 'Top of the box (default 0).' },
					width: { type: 'number', description: 'Box width, greater than 0.' },
					height: { type: 'number', description: 'Box height, greater than 0.' },
					preserveAspectRatio: { type: 'string', description: 'SVG preserveAspectRatio: "none", or an alignment (xMinYMin … xMaxYMax) optionally followed by "meet" or "slice" (default "xMidYMid meet").' },
					opacity: { type: 'number', description: 'Opacity 0 to 1 (default 1).' },
					name: { type: 'string', description: 'Layer name (default "Image").' },
					parentId: PARENT_ID
				},
				required: ['href', 'width', 'height']
			},
			undoable: true,
			run: (_ctx: unknown, params: { href: string; x?: number; y?: number; width: number; height: number; preserveAspectRatio?: string; opacity?: number; name?: string; parentId?: string }) => {
				const { parentId, ...input } = params;
				try {
					return { id: controller.addImage(input, parentOf(parentId)) };
				} catch (e) {
					fail((e as Error).message);
				}
			}
		},
		{
			...base,
			id: `${prefix}setStyle`,
			label: 'Set Style…',
			keywords: ['fill', 'stroke', 'colour', 'color', 'gradient', 'width'],
			description: 'Sets fill, stroke and stroke settings of nodes (groups apply to every path inside).',
			params: { type: 'object', properties: { ids: IDS, ...STYLE_PROPS } },
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[] } & Record<string, unknown>) => {
				const style = pickStyle(params);
				if (!Object.keys(style).length) fail('Pass at least one style property.');
				check(controller.setStyle(style, ids(params)));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}setGradient`,
			label: 'Gradient…',
			keywords: ['gradient', 'linear', 'radial', 'conic', 'angle', 'reflected', 'diamond', 'stops', 'midpoint', 'oklab', 'spread', 'focal', 'along stroke', 'across stroke', 'reverse'],
			description:
				'Edits the gradient of the fill (default) or stroke of paths (groups apply to every path inside): any gradient field (missing ones keep their value; a colour becomes a gradient from it to white), `aspect` (secondary axis over main axis), `reverse` (flip the stops and midpoints), `focal` / `width` null to remove them. Midpoints, smoothness and oklab / linear interpolation export to SVG as extra stops; conic and diamond gradients as patterns.',
			params: { type: 'object', properties: { ids: IDS, target: { type: 'string', enum: ['fill', 'stroke'] }, ...GRADIENT_PROPS, aspect: { type: 'number' }, reverse: { type: 'boolean' } } },
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: ({ ids?: string[]; target?: 'fill' | 'stroke' } & VectorGradientPatch) | undefined) => {
				const { ids: _i, target, ...patch } = params ?? {};
				if (patch.type !== undefined && !VECTOR_GRADIENT_TYPES.includes(patch.type)) fail(`Unknown gradient type "${patch.type}".`);
				if (patch.stops !== undefined && !(Array.isArray(patch.stops) && patch.stops.length)) fail('stops needs at least one { offset, color }.');
				check(controller.setGradient(patch, { ids: ids(params), target: target ?? 'fill' }));
				const id = ids(params)[0];
				const node = id ? controller.getNode(id) : undefined;
				const path = node?.type === 'path' ? node : undefined;
				return { ok: true, ...(path ? { gradient: path[target ?? 'fill'] } : {}) };
			}
		},
		...appearanceCommands(),
		...maskCommands(),
		...textCommands(),
		...symbolCommands(),
		...constraintCommands(),
		...frameCommands(),
		...pageCommands(),
		...connectorCommands(),
		...trackingCommands(),
		...shadingCommands(),
		...colorCommands(),
		...globalColorCommands(),
		...patternCommands(),
		...traceCommands(),
		...lottieCommands(),
		...pdfCommands(),
		...symmetryCommands(),
		...brushstrokeCommands(),
		...stylizeCommands(),
		...perspectiveCommands(),
		...lensCommands(),
		{
			...base,
			id: `${prefix}setCorners`,
			label: 'Corner Radius…',
			keywords: ['round', 'rounded', 'corners', 'radius', 'fillet', 'chamfer', 'live corners'],
			description:
				'Sets the live corner radius (and optionally `kind`: round, inverted or chamfer, and `smoothing`) of `anchors`, else the selected points (direct tool), else every corner of `ids` / the selection. Radius 0 makes corners sharp; radii shrink to fit short sides. `smoothing` (0–1) turns round corners between straight sides into squircles (Figma / iOS style continuous corners), easing into a shorter arc over (1 + smoothing) times the distance. The anchors stay editable.',
			params: {
				type: 'object',
				properties: {
					radius: { type: 'number', minimum: 0, description: 'Corner radius in document units (0: sharp).' },
					kind: { type: 'string', enum: VECTOR_CORNER_KINDS, description: 'round (default), inverted or chamfer.' },
					smoothing: { type: 'number', minimum: 0, maximum: 1, description: 'Squircle smoothing of round corners between straight sides, 0 (a circular arc, default) to 1 (0.6 is iOS-like).' },
					ids: IDS,
					anchors: ANCHORS
				}
			},
			undoable: true,
			run: (_ctx: unknown, params: { radius?: number; kind?: VectorCornerKind; smoothing?: number; ids?: string[]; anchors?: VectorAnchorRef[] } | undefined) => {
				const refs = params?.anchors ? anchorsOf(params.anchors) : undefined;
				const target = { refs, ids: params?.ids ? ids(params) : undefined };
				if (params?.radius !== undefined) check(controller.setCornerRadius(params.radius, { ...target, kind: params.kind, ...(params.smoothing !== undefined ? { smoothing: params.smoothing } : {}) }));
				else if (params?.kind) check(controller.setCornerKind(params.kind, target));
				if (params?.radius === undefined && params?.smoothing !== undefined) check(controller.setCornerSmoothing(params.smoothing, target));
				if (params?.radius === undefined && !params?.kind && params?.smoothing === undefined) fail('Pass `radius`, `kind` and / or `smoothing`.');
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}setWidthProfile`,
			label: 'Width Profile…',
			keywords: ['variable width', 'taper', 'tapered', 'pressure', 'profile', 'brush', 'calligraphy', 'bulge', 'thick', 'thin'],
			description:
				'Gives the stroke of paths a variable width: a `preset` (`uniform` removes the profile), explicit `points` ({ t, left, right }: side scales along each subpath), or a parametric `taper` (startLength / endLength as fractions of the path, startWidth / endWidth 0–1, startEase / endEase 0–1) and / or `wave` (amount 0–1, cycles, phase in degrees). Profiled strokes draw as filled outlines; Outline Stroke bakes them.',
			params: {
				type: 'object',
				properties: {
					ids: IDS,
					preset: { type: 'string', enum: VECTOR_WIDTH_PRESET_IDS },
					points: WIDTH_POINTS,
					taper: {
						type: 'object',
						properties: {
							startLength: { type: 'number', minimum: 0, maximum: 1 },
							endLength: { type: 'number', minimum: 0, maximum: 1 },
							startWidth: { type: 'number', minimum: 0, maximum: 1 },
							endWidth: { type: 'number', minimum: 0, maximum: 1 },
							startEase: { type: 'number', minimum: 0, maximum: 1 },
							endEase: { type: 'number', minimum: 0, maximum: 1 }
						}
					},
					wave: { type: 'object', properties: { amount: { type: 'number', minimum: 0, maximum: 1 }, cycles: { type: 'number', exclusiveMinimum: 0 }, phase: { type: 'number' } } }
				}
			},
			enabled: enabledFor,
			undoable: true,
			run: (
				_ctx: unknown,
				params: { ids?: string[]; preset?: VectorWidthPreset; points?: VectorWidthPoint[] | null; taper?: VectorTaperOptions; wave?: VectorWaveOptions } | undefined
			) => {
				const target = { ids: ids(params) };
				if (params?.preset) check(controller.setWidthProfile(params.preset, target));
				else if (params?.points !== undefined) check(controller.setWidthProfile(params.points ?? null, target));
				else if (params?.taper || params?.wave) check(controller.setWidthProfile({ taper: params.taper, wave: params.wave }, target));
				else fail('Pass `preset`, `points`, `taper` or `wave`.');
				const node = controller.getNode(target.ids[0]);
				return { ok: true, points: node?.type === 'path' ? (node.strokeWidthProfile ?? []) : [] };
			}
		},
		{
			...base,
			id: `${prefix}setWidthPoint`,
			label: 'Width Point…',
			keywords: ['width point', 'variable width', 'stroke width at', 'taper', 'profile'],
			description:
				'Sets one width point of a path\'s stroke profile numerically: `index` names an existing point (see `vector.setWidthProfile`\'s result), leave it out to add one at `t`. `left` / `right` are side widths in document units (how far the stroke reaches on each side), `t` the position along each subpath (0–1); a point moved onto another\'s `t` makes a step. Returns the profile.',
			params: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'The path.' },
					index: { type: 'integer', minimum: 0 },
					t: { type: 'number', minimum: 0, maximum: 1 },
					left: { type: 'number', minimum: 0 },
					right: { type: 'number', minimum: 0 }
				},
				required: ['id']
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string; index?: number; t?: number; left?: number; right?: number } | undefined) => {
				if (!params?.id) fail('Pass the path `id`.');
				check(controller.setWidthPoint({ nodeId: params!.id, index: params!.index ?? null }, { t: params!.t, left: params!.left, right: params!.right }));
				const node = controller.getNode(params!.id);
				return { ok: true, points: node?.type === 'path' ? (node.strokeWidthProfile ?? []) : [] };
			}
		},
		{
			...base,
			id: `${prefix}outlineStroke`,
			label: 'Outline Stroke',
			keywords: ['expand', 'stroke to path', 'outline', 'convert stroke'],
			description: 'Turns the stroke of paths into filled shapes of the area it paints (alignment, caps, joins, dashes and arrowheads included). Returns the new ids.',
			params: { type: 'object', properties: { ids: IDS } },
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const created = controller.outlineStroke({ ids: params?.ids ? ids(params) : undefined });
				if (!created.length) fail('No selected path has a stroke.');
				return { ids: created };
			}
		},
		{
			...base,
			id: `${prefix}distort`,
			label: 'Free Distort…',
			keywords: ['distort', 'perspective', 'free distort', 'corners', 'projective', 'keystone'],
			description:
				'Free Distort: moves the four corners of the selection box (clockwise from the top left, in the box’s own rotation) to `corners` in document units, distorting the nodes in perspective (straight lines stay straight; curves are followed within `tolerance`). The corners must make a convex quadrilateral. One undo step.',
			params: {
				type: 'object',
				properties: {
					ids: IDS,
					corners: { type: 'array', items: POINT, minItems: 4, maxItems: 4, description: 'New top-left, top-right, bottom-right and bottom-left corners.' },
					tolerance: { type: 'number', exclusiveMinimum: 0, description: 'How closely curves follow the distortion (document units, default 0.05).' }
				},
				required: ['corners']
			},
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; corners: { x: number; y: number }[]; tolerance?: number }) => {
				check(controller.distort(params.corners, { ids: ids(params), tolerance: params.tolerance }));
				const frame = controller.getState().selectionFrame;
				return { ok: true, bounds: frame ? { x: frame.x, y: frame.y, width: frame.width, height: frame.height } : null };
			}
		},
		{
			...base,
			id: `${prefix}skew`,
			label: 'Skew…',
			keywords: ['skew', 'shear', 'slant', 'oblique'],
			description:
				'Skews nodes along the selection box’s axes: `ax` degrees horizontally (vertical lines lean right for positive angles) and `ay` degrees vertically, about the box centre or `origin`. One undo step.',
			params: {
				type: 'object',
				properties: {
					ids: IDS,
					ax: { type: 'number', minimum: -89.9, maximum: 89.9 },
					ay: { type: 'number', minimum: -89.9, maximum: 89.9 },
					origin: POINT
				}
			},
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; ax?: number; ay?: number; origin?: { x: number; y: number } }) => {
				check(controller.skew(params.ax ?? 0, params.ay ?? 0, { ids: ids(params), origin: params.origin }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}envelope`,
			label: 'Envelope Distort…',
			keywords: ['envelope', 'warp', 'mesh', 'arc', 'arch', 'bulge', 'flag', 'wave', 'fish', 'rise', 'fisheye', 'inflate', 'squeeze', 'twist', 'shell', 'bend', 'distort'],
			description:
				'Envelope distortion that stays editable (a live `envelope` effect). Give `preset` (with `bend`, `horizontal`, `vertical` in percent, −100…100, and `orientation`) to warp, or `mesh` ({ rows, columns } and optionally `points`, the control grid row by row in the node’s own space) for an editable mesh; a node that already has an envelope is changed. `topObject: true` uses the topmost selected closed path as the envelope of the others; `release: true` removes the envelope and gives back its shape as a path; `expand: true` bakes it (Expand Appearance). One undo step.',
			params: {
				type: 'object',
				properties: {
					ids: IDS,
					preset: { type: 'string', enum: VECTOR_WARP_STYLES },
					bend: { type: 'number', minimum: -100, maximum: 100 },
					horizontal: { type: 'number', minimum: -100, maximum: 100 },
					vertical: { type: 'number', minimum: -100, maximum: 100 },
					orientation: { type: 'string', enum: ['horizontal', 'vertical'] },
					mesh: {
						type: 'object',
						properties: {
							rows: { type: 'integer', minimum: 1, maximum: 16 },
							columns: { type: 'integer', minimum: 1, maximum: 16 },
							points: { type: 'array', items: POINT, description: '(3·columns + 1) × (3·rows + 1) control points, row by row (node space).' }
						}
					},
					topObject: { type: 'boolean' },
					release: { type: 'boolean' },
					expand: { type: 'boolean' }
				}
			},
			enabled: enabledFor,
			undoable: true,
			run: (
				_ctx: unknown,
				params: {
					ids?: string[];
					preset?: string;
					bend?: number;
					horizontal?: number;
					vertical?: number;
					orientation?: 'horizontal' | 'vertical';
					mesh?: { rows?: number; columns?: number; points?: { x: number; y: number }[] };
					topObject?: boolean;
					release?: boolean;
					expand?: boolean;
				}
			) => {
				const target = ids(params);
				if (params.release) return { released: target, shapes: controller.releaseEnvelope({ ids: target }) };
				if (params.expand) return { expanded: controller.expandAppearance({ ids: target }) };
				if (params.topObject) {
					const r = controller.makeEnvelopeWithTopObject({ ids: target, rows: params.mesh?.rows, columns: params.mesh?.columns });
					check(r);
					return { nodeId: r.nodeId };
				}
				if (params.preset !== undefined && !(VECTOR_WARP_STYLES as readonly string[]).includes(params.preset)) fail(`Unknown warp preset "${params.preset}".`);
				const patch: Partial<VectorEnvelopeParams> = {};
				if (params.preset) patch.style = params.preset as VectorEnvelopeParams['style'];
				for (const k of ['bend', 'horizontal', 'vertical'] as const) if (params[k] !== undefined) patch[k] = params[k];
				if (params.orientation) patch.orientation = params.orientation;
				if (params.mesh) {
					if (params.preset) fail('Give either `preset` or `mesh`, not both.');
					patch.style = 'mesh';
					const columns = params.mesh.columns ?? 2;
					const rows = params.mesh.rows ?? 2;
					patch.columns = columns;
					patch.rows = rows;
					if (params.mesh.points) {
						const even = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);
						const mesh = { us: even(columns), vs: even(rows), points: params.mesh.points.map((p) => ({ x: p.x, y: p.y })) };
						if (!isValidVectorMesh(mesh)) fail(`A ${columns} × ${rows} mesh needs ${(3 * columns + 1) * (3 * rows + 1)} finite points.`);
						patch.mesh = mesh;
					}
				}
				const made = controller.envelope(patch, { ids: target });
				if (!made.length) fail('Nothing to envelope.');
				return { envelopes: made };
			}
		},
		{
			...base,
			id: `${prefix}transform`,
			label: 'Transform…',
			keywords: ['move', 'translate', 'scale', 'resize', 'rotate', 'flip'],
			description:
				'Moves (dx, dy), scales (sx, sy, along the selection box axes) and/or rotates (`rotate`: by degrees clockwise around the combined centre; `angle`: to an absolute rotation, each node around its own centre), in that order.',
			params: {
				type: 'object',
				properties: {
					ids: IDS,
					dx: { type: 'number' },
					dy: { type: 'number' },
					sx: { type: 'number' },
					sy: { type: 'number' },
					rotate: { type: 'number' },
					angle: { type: 'number' }
				}
			},
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; dx?: number; dy?: number; sx?: number; sy?: number; rotate?: number; angle?: number }) => {
				const target = ids(params);
				if (params.dx || params.dy) check(controller.translate(params.dx ?? 0, params.dy ?? 0, { ids: target }));
				if (params.sx !== undefined || params.sy !== undefined) check(controller.scale(params.sx ?? 1, params.sy ?? params.sx ?? 1, { ids: target }));
				if (params.rotate) check(controller.rotate(params.rotate, { ids: target }));
				if (params.angle !== undefined) check(controller.setRotation(params.angle, { ids: target }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}delete`,
			label: 'Delete',
			keywords: ['remove'],
			description: 'Deletes nodes.',
			params: { type: 'object', properties: { ids: IDS } },
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				check(controller.removeNodes(ids(params)));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}rename`,
			label: 'Rename Layer…',
			keywords: ['rename', 'name', 'layer', 'label'],
			description: 'Renames node `id` (a path, group, text or any layer) to `name`, as the Layers panel shows it. One undo step. Returns { id, name }.',
			params: { type: 'object', properties: { id: { type: 'string', description: 'The node (from vector.list).' }, name: { type: 'string', minLength: 1, description: 'Its new name.' } }, required: ['id', 'name'], additionalProperties: false },
			undoable: true,
			run: (_ctx: unknown, params: { id: string; name: string }) => {
				check(controller.rename(params.id, params.name));
				return { id: params.id, name: params.name };
			}
		},
		{
			...base,
			id: `${prefix}boolean`,
			label: 'Boolean Operation…',
			keywords: ['union', 'unite', 'subtract', 'intersect', 'exclude', 'combine', 'pathfinder'],
			description:
				'Combines two or more paths with union, subtract (upper shapes from the lowest), intersect or exclude. With `live`, the shapes stay editable operands of a live boolean group instead (a lone live group gets the operation; its operands get their own).',
			params: {
				type: 'object',
				properties: {
					operation: { type: 'string', enum: ['union', 'subtract', 'intersect', 'exclude'] },
					ids: IDS,
					live: { type: 'boolean', description: 'Keep the operands editable in a live boolean group (default false: one new path).' }
				},
				required: ['operation']
			},
			undoable: true,
			run: (_ctx: unknown, params: { operation: VectorBooleanOperation; ids?: string[]; live?: boolean }) => {
				const id = controller.booleanOp(params.operation, { ids: ids(params), live: params.live });
				if (!id) fail(params.live ? 'Select two or more nodes with one parent, a live boolean group or its operands.' : 'Select at least two overlapping paths (the result was empty).');
				return { id };
			}
		},
		{
			...base,
			id: `${prefix}addEffect`,
			label: 'Add Path Effect…',
			keywords: ['effect', 'trim', 'round corners', 'pucker', 'bloat', 'twist', 'zig zag', 'wiggle', 'offset', 'merge', 'repeater', 'appearance', 'live'],
			description: 'Adds a live path effect to the bottom of the effect stack of nodes (paths or groups). Effects apply top to bottom; effects after a repeater act on its copies. Returns the new effect ids.',
			params: {
				type: 'object',
				properties: {
					type: { type: 'string', enum: VECTOR_EFFECT_TYPES },
					params: { type: 'object', description: EFFECT_PARAMS_DESCRIPTION },
					index: { type: 'integer', minimum: 0, description: 'Position in the stack (default: last).' },
					ids: IDS
				},
				required: ['type']
			},
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { type: VectorEffectType; params?: Record<string, unknown>; index?: number; ids?: string[] }) => {
				if (!VECTOR_EFFECT_TYPES.includes(params.type)) fail(`Unknown effect type "${params.type}".`);
				const targets = ids(params);
				const created = controller.addEffect(params.type, { ids: targets, params: params.params, index: params.index });
				if (!created.length) fail('Nothing to add the effect to.');
				return { effects: targets.map((id, i) => ({ nodeId: id, effectId: created[i] })) };
			}
		},
		{
			...base,
			id: `${prefix}updateEffect`,
			label: 'Edit Path Effect…',
			keywords: ['effect', 'parameters', 'enable', 'disable', 'reorder'],
			description: 'Changes a path effect: its parameters, whether it is enabled, and its position in the stack.',
			params: {
				type: 'object',
				properties: {
					nodeId: { type: 'string' },
					effectId: { type: 'string' },
					params: { type: 'object', description: EFFECT_PARAMS_DESCRIPTION },
					enabled: { type: 'boolean' },
					index: { type: 'integer', minimum: 0, description: 'Move it to this position in the stack (0 applies first).' }
				},
				required: ['nodeId', 'effectId']
			},
			undoable: true,
			run: (_ctx: unknown, params: { nodeId: string; effectId: string; params?: Record<string, unknown>; enabled?: boolean; index?: number }) => {
				if (params.params !== undefined || params.enabled !== undefined) check(controller.updateEffect(params.nodeId, params.effectId, { params: params.params, enabled: params.enabled }));
				if (params.index !== undefined) check(controller.moveEffect(params.nodeId, params.effectId, params.index));
				return { effects: controller.getNode(params.nodeId)?.effects ?? [] };
			}
		},
		{
			...base,
			id: `${prefix}removeEffect`,
			label: 'Remove Path Effect',
			keywords: ['effect', 'delete'],
			description: 'Removes a path effect from a node.',
			params: { type: 'object', properties: { nodeId: { type: 'string' }, effectId: { type: 'string' } }, required: ['nodeId', 'effectId'] },
			undoable: true,
			run: (_ctx: unknown, params: { nodeId: string; effectId: string }) => {
				check(controller.removeEffect(params.nodeId, params.effectId));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}expandAppearance`,
			label: 'Expand Appearance',
			keywords: ['effects', 'bake', 'flatten', 'live boolean', 'expand'],
			description: 'Bakes the path effects and live booleans of nodes (and everything inside them) into plain paths.',
			params: { type: 'object', properties: { ids: IDS } },
			undoable: true,
			enabled: enabledFor,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const expanded = controller.expandAppearance({ ids: ids(params) });
				if (!expanded.length) fail('Nothing selected has path effects or a live boolean.');
				return { ids: expanded };
			}
		},
		{
			...base,
			id: `${prefix}blend`,
			label: 'Make Blend…',
			keywords: ['blend', 'morph', 'tween', 'interpolate', 'in-between', 'steps', 'transition'],
			description:
				'Blends two or more paths or groups (sharing a parent; bottom to top, or in the order given with keepOrder) into a live blend group: the in-betweens morph shape (anchors matched by arc length, the start and winding that twist least, rotation-aware so turning shapes turn) and paint (OKLab colours, gradients, stroke width, opacity, width profiles), and regenerate whenever a key changes. Spacing: `steps` (count between each pair of keys), `distance` (along the spine) or `smoothColor`. `starts` maps key ids to the anchor of their first subpath the blend starts from. Returns the blend id.',
			params: {
				type: 'object',
				properties: {
					ids: IDS,
					...BLEND_PROPS,
					keepOrder: { type: 'boolean', description: 'Blend in the order of `ids` instead of stacking order.' },
					starts: { type: 'object', additionalProperties: { type: 'integer', minimum: 0 }, description: 'Start anchor per key id.' }
				}
			},
			undoable: true,
			run: (_ctx: unknown, params: (VectorBlendOptions & { ids?: string[]; keepOrder?: boolean; starts?: Record<string, number> }) | undefined) => {
				checkBlendOptions(params);
				const id = controller.blend({ ...params, ids: ids(params) });
				if (!id) fail('Select two or more shapes that share a parent.');
				return { id };
			}
		},
		{
			...base,
			id: `${prefix}blendOptions`,
			label: 'Blend Options…',
			keywords: ['blend', 'steps', 'spacing', 'distance', 'smooth color', 'orientation', 'align to path'],
			description: 'Changes the spacing (steps, distance or smoothColor), step count, distance, orient-to-spine and linear morph of the given (or selected) blends; their steps regenerate.',
			params: { type: 'object', properties: { ids: IDS, ...BLEND_PROPS } },
			undoable: true,
			run: (_ctx: unknown, params: (VectorBlendOptions & { ids?: string[] }) | undefined) => {
				checkBlendOptions(params);
				const r = controller.setBlendOptions(params ?? {}, { ids: params?.ids });
				if (!r.ok) fail(r.message);
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}expandBlend`,
			label: 'Expand Blend',
			keywords: ['blend', 'expand', 'flatten', 'bake'],
			description: 'Expands the given (or selected) blends into plain groups of their keys and in-betweens (editable paths with fresh ids). Returns the group ids.',
			params: { type: 'object', properties: { ids: IDS } },
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const groups = controller.expandBlend({ ids: params?.ids });
				if (!groups.length) fail('Select a blend to expand.');
				return { ids: groups };
			}
		},
		{
			...base,
			id: `${prefix}releaseBlend`,
			label: 'Release Blend',
			keywords: ['blend', 'release', 'undo blend'],
			description: 'Releases the given (or selected) blends: the in-betweens go and the keys (plus a replaced spine, as an unpainted path) take the blend\'s place. Returns their ids.',
			params: { type: 'object', properties: { ids: IDS } },
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const released = controller.releaseBlend({ ids: params?.ids });
				if (!released.length) fail('Select a blend to release.');
				return { ids: released };
			}
		},
		{
			...base,
			id: `${prefix}replaceSpine`,
			label: 'Replace Spine',
			keywords: ['blend', 'spine', 'path', 'follow', 'along path'],
			description: 'With one blend and one path given (or selected): the path becomes the blend\'s spine (it is removed) and the keys move onto it, spread evenly by arc length; the in-betweens follow it.',
			params: { type: 'object', properties: { ids: IDS } },
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				const r = controller.replaceBlendSpine({ ids: params?.ids });
				if (!r.ok) fail(r.message);
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}pathfinder`,
			label: 'Pathfinder…',
			keywords: ['divide', 'trim', 'merge', 'crop', 'outline', 'minus back', 'split', 'faces'],
			description:
				'Pathfinder over the given paths (bottom to top): divide (every face its own shape, painted like the top-most shape over it; open unfilled paths cut), trim (hidden parts removed), merge (trim, then touching parts of one fill joined), crop (the top shape crops the others), outline (outlines cut into open strokes where they meet) or minusBack (the top shape minus everything below). Results replace the paths, grouped when there are several.',
			params: { type: 'object', properties: { operation: { type: 'string', enum: [...VECTOR_PATHFINDER_OPERATIONS] }, ids: IDS }, required: ['operation'] },
			undoable: true,
			run: (_ctx: unknown, params: { operation: VectorPathfinderOperation; ids?: string[] }) => {
				if (!VECTOR_PATHFINDER_OPERATIONS.includes(params.operation)) fail(`Unknown Pathfinder operation "${params.operation}".`);
				const created = controller.pathfinder(params.operation, { ids: ids(params) });
				if (!created.length) fail('Nothing came out: select paths that overlap (two or more, except for divide and outline).');
				return { ids: created, selection: [...controller.getState().selection] };
			}
		},
		{
			...base,
			id: `${prefix}shapeBuilderFaces`,
			label: 'List Shape Builder Faces',
			keywords: ['shape builder', 'regions', 'faces', 'planar'],
			description: 'Lists the faces the given paths divide the plane into: path data, area, a point inside and the ids of the paths filling each (empty when only outlines enclose it).',
			params: { type: 'object', properties: { ids: IDS } },
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => ({ faces: controller.getShapeBuilderFaces({ ids: ids(params) }) })
		},
		{
			...base,
			id: `${prefix}shapeBuilder`,
			label: 'Shape Builder',
			keywords: ['merge faces', 'build shape', 'combine regions', 'delete region'],
			description:
				'Shape Builder gesture over the faces of the given paths: `points` is the pointer path in document units (one point is a click; [[x, y], …]; use the points from shapeBuilderFaces). Merges the faces it touches into one shape, or with `erase: true` deletes them, the pieces of unfilled open paths and the edges of other outlines (cut where paths meet) within `tolerance`; a deleted edge opens its path there, and edges bounding a deleted face go with it. Shapes covering those faces lose that area. Returns the counts of faces, line pieces and edges.',
			params: {
				type: 'object',
				properties: { points: POINTS, erase: { type: 'boolean' }, tolerance: { type: 'number', minimum: 0 }, ids: IDS },
				required: ['points']
			},
			undoable: true,
			run: (_ctx: unknown, params: { points: [number, number][]; erase?: boolean; tolerance?: number; ids?: string[] }) => {
				const result = controller.shapeBuilder(params.points.map(([x, y]) => ({ x, y })), { ids: ids(params), erase: params.erase, tolerance: params.tolerance });
				check(result);
				return { merged: result.merged, faces: result.faces, lines: result.lines, edges: result.edges };
			}
		},
		{
			...base,
			id: `${prefix}fillRegion`,
			label: 'Fill Region',
			keywords: ['paint bucket', 'live paint', 'fill area', 'enclosed'],
			description:
				'Paint bucket: fills the area the visible outlines enclose around `point` (crossings split, nested shapes left as holes) with a new path in the current fill, below the selection or on top. `gap` closes gaps up to that size between loose ends.',
			params: { type: 'object', properties: { point: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[x, y] in document units.' }, gap: { type: 'number', minimum: 0 } }, required: ['point'] },
			undoable: true,
			run: (_ctx: unknown, params: { point: [number, number]; gap?: number }) => {
				const id = controller.fillRegion({ x: params.point[0], y: params.point[1] }, { gap: params.gap });
				if (!id) fail('No closed region surrounds that point.');
				return { id };
			}
		},
		{
			...base,
			id: `${prefix}align`,
			label: 'Align…',
			keywords: ['left', 'right', 'center', 'top', 'bottom', 'middle'],
			description: 'Aligns nodes to their combined bounds, or to the artboard (`to: "artboard"`, or when only one node is given).',
			params: {
				type: 'object',
				properties: { edge: { type: 'string', enum: ['left', 'center', 'right', 'top', 'middle', 'bottom'] }, to: { type: 'string', enum: ['selection', 'artboard'] }, ids: IDS },
				required: ['edge']
			},
			undoable: true,
			run: (_ctx: unknown, params: { edge: VectorAlign; to?: 'selection' | 'artboard'; ids?: string[] }) => {
				check(controller.align(params.edge, { ids: ids(params), to: params.to }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}distribute`,
			label: 'Distribute…',
			keywords: ['space', 'evenly', 'gaps'],
			description: 'Spaces three or more nodes with equal gaps.',
			params: { type: 'object', properties: { direction: { type: 'string', enum: ['horizontal', 'vertical'] }, ids: IDS }, required: ['direction'] },
			undoable: true,
			run: (_ctx: unknown, params: { direction: 'horizontal' | 'vertical'; ids?: string[] }) => {
				check(controller.distribute(params.direction, { ids: ids(params) }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}placeCallouts`,
			label: 'Place Callouts…',
			keywords: ['label', 'labels', 'callout', 'annotate', 'leader', 'overlap', 'collide', 'tidy'],
			description:
				'Moves labels (text, or any node) near what they describe, clear of the other art and of each other, and draws a thin leader line from each anchor to its label when they are apart. Each label gives its node `id` and an `anchor` point in document units, or an `anchorId` node (its top centre). Tries the `prefer` sides first (default above, right, below, left, then the corners), stepping outwards, inside the artboard. One undo step. Returns each label\'s new box, side, `ok` (false when no clear spot was left) and its leader id, and the total `clashes`. Refuses, changing nothing, an unknown or locked label, an unknown anchor node, or a label without an anchor.',
			params: {
				type: 'object',
				properties: {
					labels: {
						type: 'array',
						minItems: 1,
						maxItems: 200,
						description: 'The labels to place.',
						items: {
							type: 'object',
							properties: {
								id: { type: 'string', minLength: 1, description: 'The label node (usually text) to move.' },
								anchor: { type: 'object', properties: { x: { type: 'number', description: 'Document units.' }, y: { type: 'number', description: 'Document units.' } }, required: ['x', 'y'], additionalProperties: false, description: 'The point the label belongs to.' },
								anchorId: { type: 'string', minLength: 1, description: 'A node the label belongs to instead of a point (its top centre).' }
							},
							required: ['id'],
							additionalProperties: false
						}
					},
					prefer: { type: 'array', items: { type: 'string', enum: [...LABEL_SIDES] }, minItems: 1, description: 'Sides to try, best first (default above, right, below, left, then the corners; center puts a label on its anchor).' },
					leader: { type: 'boolean', description: 'Draw leader lines (default true).' },
					gap: { type: 'number', minimum: 0, description: 'Space kept between labels, document units (default 2).' },
					distance: { type: 'number', minimum: 0, description: 'First distance from the anchor, document units (default 12 with leaders, else 4).' }
				},
				required: ['labels'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { labels: { id: string; anchor?: Vec2; anchorId?: string }[]; prefer?: LabelSide[]; leader?: boolean; gap?: number; distance?: number }) => {
				const result = controller.placeCallouts(params.labels, { prefer: params.prefer, leader: params.leader, gap: params.gap, distance: params.distance });
				check(result);
				return { placed: result.placed, clashes: result.clashes };
			}
		},
		{
			...base,
			id: `${prefix}addIsoBoxes`,
			label: 'Add Isometric Blocks…',
			keywords: ['isometric', '2.5d', '3d', 'block', 'cube', 'stack', 'axonometric', 'architecture', 'infographic'],
			description:
				'Adds isometric (2.5D) blocks: each box in grid units (i runs down-right, j down-left, k up; each axis from low to high, k0 = k1 for a flat tile) becomes a group of editable face paths (Left, Right, Top), shaded from one `fill` (the top as given, the sides darker) or given per face, with optional `grid` lines on the faces at whole multiples of the step. All boxes go in one group, drawn back to front. `scale` is document units per grid unit (default 20), `angle` the axes\' slope (default 30), `origin` where (0, 0, 0) lands (default: the blocks centred on the artboard). One undo step. Returns the group `id` and, per box in input order, its group id, face ids, grid id and `outline` (its six-sided silhouette in document units, e.g. for vector.placeCallouts anchors). Refuses, adding nothing, a box whose axes do not run low to high, an angle outside 1 to 89 or a scale that is not positive.',
			params: {
				type: 'object',
				properties: {
					boxes: {
						type: 'array',
						minItems: 1,
						maxItems: 200,
						description: 'The blocks, in grid units.',
						items: {
							type: 'object',
							properties: {
								i0: { type: 'number', description: 'Start along i (down and to the right), grid units.' },
								i1: { type: 'number', description: 'End along i, more than i0.' },
								j0: { type: 'number', description: 'Start along j (down and to the left), grid units.' },
								j1: { type: 'number', description: 'End along j, more than j0.' },
								k0: { type: 'number', description: 'Bottom (k is up), grid units.' },
								k1: { type: 'number', description: 'Top, at least k0 (equal: a flat tile).' },
								fill: {
									anyOf: [
										{ type: 'string', description: 'A colour: the top as given, the left face 15% darker, the right 30% (hex colours; others are used on every face).' },
										{ type: 'object', properties: { top: { type: 'string', description: 'Top face colour.' }, left: { type: 'string', description: 'Left face colour.' }, right: { type: 'string', description: 'Right face colour.' } }, required: ['top', 'left', 'right'], additionalProperties: false, description: 'A colour per face.' }
									],
									description: 'Face colours (default a light grey).'
								},
								stroke: { type: ['string', 'null'], description: 'Edge colour (default a shade of each face; null for none).' },
								name: { type: 'string', minLength: 1, description: 'Layer name (default "Block <n>").' }
							},
							required: ['i0', 'i1', 'j0', 'j1', 'k0', 'k1'],
							additionalProperties: false
						}
					},
					angle: { type: 'number', minimum: 1, maximum: 89, description: 'Slope of the i and j axes, degrees (default 30: true isometric).' },
					scale: { type: 'number', exclusiveMinimum: 0, description: 'Document units per grid unit (default 20).' },
					origin: { type: 'object', properties: { x: { type: 'number', description: 'Document units.' }, y: { type: 'number', description: 'Document units.' } }, required: ['x', 'y'], additionalProperties: false, description: 'Where grid point (0, 0, 0) lands (default: the blocks centred on the artboard).' },
					grid: { type: 'number', exclusiveMinimum: 0, description: 'Draw grid lines on the faces every this many grid units (default none).' },
					name: { type: 'string', minLength: 1, description: 'Name of the group (default "Isometric").' }
				},
				required: ['boxes'],
				additionalProperties: false
			},
			undoable: true,
			run: (_ctx: unknown, params: { boxes: Parameters<VectorEditorController['addIsoBoxes']>[0]; angle?: number; scale?: number; origin?: Vec2; grid?: number; name?: string }) => {
				const result = controller.addIsoBoxes(params.boxes, { angle: params.angle, scale: params.scale, origin: params.origin, grid: params.grid, name: params.name });
				check(result);
				return { id: result.id, boxes: result.boxes };
			}
		},
		{
			...base,
			id: `${prefix}arrange`,
			label: 'Arrange…',
			keywords: ['order', 'front', 'back', 'forward', 'backward', 'z-index', 'stack'],
			description: 'Changes stacking order within each node’s parent.',
			params: { type: 'object', properties: { order: { type: 'string', enum: ['front', 'forward', 'backward', 'back'] }, ids: IDS }, required: ['order'] },
			undoable: true,
			run: (_ctx: unknown, params: { order: VectorArrange; ids?: string[] }) => {
				check(controller.arrange(params.order, { ids: ids(params) }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}moveLayer`,
			label: 'Move Layer…',
			keywords: ['reorder', 'layer', 'order', 'into group', 'out of group', 'reparent', 'nest', 'z-index'],
			description:
				'Moves one node to a position among its siblings (0 the bottom; default the top), as dragging it in the layers panel does. With `parentId` it moves into that group, or with null to the top level; it stays where it is on the canvas.',
			params: {
				type: 'object',
				properties: {
					id: { type: 'string', description: 'The node to move.' },
					index: { type: 'integer', minimum: 0, description: 'Position among its new siblings, bottom to top (default: the top).' },
					parentId: { type: ['string', 'null'], description: 'The group to move into, or null for the top level (default: its current parent).' }
				},
				required: ['id']
			},
			undoable: true,
			run: (_ctx: unknown, params: { id: string; index?: number; parentId?: string | null }) => {
				check(controller.moveNode(params.id, { index: params.index, parentId: params.parentId }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}group`,
			label: 'Group',
			shortcut: 'Mod+G',
			description: 'Groups nodes that share a parent.',
			params: { type: 'object', properties: { ids: IDS, name: { type: 'string' } } },
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; name?: string } | undefined) => {
				const id = controller.group({ ids: ids(params), name: params?.name });
				if (!id) fail('Only nodes that share a parent can be grouped.');
				return { id };
			}
		},
		{
			...base,
			id: `${prefix}ungroup`,
			label: 'Ungroup',
			shortcut: 'Mod+Shift+G',
			description: 'Replaces groups with their children.',
			params: { type: 'object', properties: { ids: IDS } },
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[] } | undefined) => {
				check(controller.ungroup({ ids: ids(params) }));
				return { selection: controller.getState().selection };
			}
		},
		{
			...base,
			id: `${prefix}deleteAnchors`,
			label: 'Delete Points',
			keywords: ['remove', 'anchor', 'point', 'node'],
			description:
				'Deletes anchors. With `keepShape` (default: the editor setting, on) the neighbouring handles are refitted so the outline keeps its shape; off, the neighbours are joined as they are.',
			params: { type: 'object', properties: { anchors: ANCHORS, keepShape: { type: 'boolean' } } },
			undoable: true,
			run: (_ctx: unknown, params: { anchors?: VectorAnchorRef[]; keepShape?: boolean } | undefined) => {
				check(controller.deleteAnchors(anchorsOf(params?.anchors), { keepShape: params?.keepShape }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}moveAnchor`,
			label: 'Move Point…',
			keywords: ['anchor', 'drag', 'curvature'],
			description: 'Moves one anchor to (x, y) in document units. `curvature: true` bends its two segments like the Curvature tool instead of carrying its handles along.',
			params: {
				type: 'object',
				properties: { nodeId: { type: 'string' }, subpath: { type: 'integer', minimum: 0 }, index: { type: 'integer', minimum: 0 }, x: { type: 'number' }, y: { type: 'number' }, curvature: { type: 'boolean' } },
				required: ['nodeId', 'subpath', 'index', 'x', 'y']
			},
			undoable: true,
			run: (_ctx: unknown, params: VectorAnchorRef & { x: number; y: number; curvature?: boolean }) => {
				check(controller.moveAnchor({ nodeId: params.nodeId, subpath: params.subpath, index: params.index }, { x: params.x, y: params.y }, { curvature: params.curvature }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}bendSegment`,
			label: 'Bend Segment…',
			keywords: ['curve', 'segment', 'drag'],
			description: 'Bends segment `segment` (from anchor `segment` to the next) so the curve passes through (x, y) at parameter `t` (default 0.5).',
			params: {
				type: 'object',
				properties: {
					nodeId: { type: 'string' },
					subpath: { type: 'integer', minimum: 0 },
					segment: { type: 'integer', minimum: 0 },
					x: { type: 'number' },
					y: { type: 'number' },
					t: { type: 'number', minimum: 0, maximum: 1 }
				},
				required: ['nodeId', 'subpath', 'segment', 'x', 'y']
			},
			undoable: true,
			run: (_ctx: unknown, params: { nodeId: string; subpath: number; segment: number; x: number; y: number; t?: number }) => {
				check(controller.bendSegment({ nodeId: params.nodeId, subpath: params.subpath, segment: params.segment }, { x: params.x, y: params.y }, params.t));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}join`,
			label: 'Join',
			shortcut: 'Mod+J',
			keywords: ['connect', 'close', 'merge', 'endpoints'],
			description: 'Joins the open subpaths of paths nearest endpoints first (ends within `tolerance` merge); a single open path is closed.',
			params: { type: 'object', properties: { ids: IDS, tolerance: { type: 'number', minimum: 0 } } },
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; tolerance?: number } | undefined) => {
				check(controller.joinPaths({ ids: params?.ids ? ids(params) : undefined, tolerance: params?.tolerance }));
				return { selection: controller.getState().selection };
			}
		},
		{
			...base,
			id: `${prefix}average`,
			label: 'Average Points…',
			shortcut: 'Mod+Alt+J',
			keywords: ['align', 'points', 'anchors', 'collapse'],
			description: 'Moves anchors onto their average position: the same y (`horizontal`), the same x (`vertical`) or the same point (`both`, default).',
			params: { type: 'object', properties: { axis: { type: 'string', enum: ['horizontal', 'vertical', 'both'] }, anchors: ANCHORS } },
			undoable: true,
			run: (_ctx: unknown, params: { axis?: VectorAverageAxis; anchors?: VectorAnchorRef[] } | undefined) => {
				check(controller.averageAnchors(params?.axis ?? 'both', anchorsOf(params?.anchors)));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}removeRedundantPoints`,
			label: 'Remove Redundant Points',
			keywords: ['simplify', 'clean up', 'anchors', 'collinear'],
			description: 'Drops anchors that can go without moving the outline more than `tolerance` document units (default 0.5).',
			params: { type: 'object', properties: { ids: IDS, tolerance: { type: 'number', minimum: 0 } } },
			enabled: enabledFor,
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; tolerance?: number } | undefined) => {
				check(controller.removeRedundantPoints({ ids: params?.ids ? ids(params) : undefined, tolerance: params?.tolerance }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}smooth`,
			label: 'Smooth Path',
			keywords: ['round', 'soften', 'handles', 'curves'],
			description: 'Pulls the handles of paths (or of the selected points) towards smooth tangents by `amount` (0–1, default 1).',
			params: { type: 'object', properties: { ids: IDS, amount: { type: 'number', minimum: 0, maximum: 1 }, anchors: ANCHORS } },
			undoable: true,
			run: (_ctx: unknown, params: { ids?: string[]; amount?: number; anchors?: VectorAnchorRef[] } | undefined) => {
				check(controller.smoothPaths({ ids: params?.ids ? ids(params) : undefined, amount: params?.amount, refs: params?.anchors }));
				return { ok: true };
			}
		},
		{
			...base,
			id: `${prefix}cut`,
			label: 'Cut Path (Scissors)…',
			keywords: ['scissors', 'split', 'open', 'break'],
			description: 'Scissors: cuts path `nodeId` at the outline point nearest (x, y), or cuts at `anchors`. A closed path opens; an open one splits in two.',
			params: { type: 'object', properties: { nodeId: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, anchors: ANCHORS } },
			undoable: true,
			run: (_ctx: unknown, params: { nodeId?: string; x?: number; y?: number; anchors?: VectorAnchorRef[] } | undefined) => {
				if (params?.nodeId !== undefined) {
					if (!controller.getNode(params.nodeId)) fail(`There is no node "${params.nodeId}".`);
					if (params.x === undefined || params.y === undefined) fail('Pass x and y with nodeId.');
					const created = controller.cutPathAt(params.nodeId, { x: params.x!, y: params.y! });
					if (!created) fail('Nothing to cut there (the end of an open path, or a locked path).');
					return { ids: created };
				}
				check(controller.cutAtAnchors(anchorsOf(params?.anchors)));
				return { ids: controller.getState().selection };
			}
		},
		{
			...base,
			id: `${prefix}knife`,
			label: 'Knife…',
			keywords: ['slice', 'cut', 'split', 'divide'],
			description: 'Cuts closed paths along a polyline wherever it crosses them edge to edge (no gap between pieces). Cuts `ids`, else the selection, else every path the line crosses.',
			params: { type: 'object', properties: { points: { ...POINTS, minItems: 2 }, ids: IDS }, required: ['points'] },
			undoable: true,
			run: (_ctx: unknown, params: { points: [number, number][]; ids?: string[] }) => {
				const created = controller.knife(params.points.map(([x, y]) => ({ x, y })), { ids: params.ids ? ids(params) : undefined });
				if (!created.length) fail('The knife did not cross any closed path from edge to edge.');
				return { ids: created };
			}
		},
		{
			...base,
			id: `${prefix}erase`,
			label: 'Erase…',
			keywords: ['eraser', 'rub out', 'remove'],
			description:
				'Erases a round stroke of diameter `size` (default: the eraser size setting) along a polyline: filled shapes lose the area, outlines are cut under it. Erases from `ids`, else the selection, else every path it reaches.',
			params: { type: 'object', properties: { points: POINTS, size: { type: 'number', exclusiveMinimum: 0 }, ids: IDS }, required: ['points'] },
			undoable: true,
			run: (_ctx: unknown, params: { points: [number, number][]; size?: number; ids?: string[] }) => {
				const changed = controller.erase(params.points.map(([x, y]) => ({ x, y })), { size: params.size, ids: params.ids ? ids(params) : undefined });
				if (!changed.length) fail('The eraser did not touch any path.');
				return { ids: changed.filter((id) => controller.getNode(id)) };
			}
		},
		...distortCommands(),
		{
			...base,
			id: `${prefix}setEditing`,
			label: 'Path Editing Options…',
			keywords: ['settings', 'curvature', 'pencil', 'smoothing', 'lazy mouse', 'shapes', 'eraser'],
			description:
				'Sets how editing behaves: `keepShapeOnDelete`, `curvatureMoves` (anchor drags bend like the Curvature tool), `pencilSmoothing` (lazy mouse, 0–1), `recognizeShapes` (pencil scribbles become lines, rectangles, ellipses, polygons), `eraserSize`, the Distort Brush settings `distortMode` (smudge, twirl, attract, repel, roughen), `distortSize` (radius) and `distortStrength` (0–1), and `pencilPressure` (`pen`: record pen pressure on pencil strokes as a width profile, `all`: any pointer reporting pressure, `off`).',
			params: {
				type: 'object',
				properties: {
					keepShapeOnDelete: { type: 'boolean' },
					curvatureMoves: { type: 'boolean' },
					pencilSmoothing: { type: 'number', minimum: 0, maximum: 1 },
					recognizeShapes: { type: 'boolean' },
					eraserSize: { type: 'number', exclusiveMinimum: 0 },
					pencilPressure: { type: 'string', enum: ['pen', 'all', 'off'] },
					distortMode: { type: 'string', enum: [...VECTOR_DISTORT_BRUSH_MODES], description: 'What the Distort Brush tool does when the user drags it.' },
					distortSize: { type: 'number', exclusiveMinimum: 0, description: 'Distort Brush radius, document units.' },
					distortStrength: { type: 'number', minimum: 0, maximum: 1, description: 'Distort Brush strength, 0–1.' }
				}
			},
			run: (_ctx: unknown, params: Record<string, unknown> | undefined) => {
				const patch: Record<string, unknown> = {};
				for (const key of ['keepShapeOnDelete', 'curvatureMoves', 'pencilSmoothing', 'recognizeShapes', 'eraserSize', 'pencilPressure', 'distortMode', 'distortSize', 'distortStrength']) if (params?.[key] !== undefined) patch[key] = params[key];
				controller.setEditing(patch);
				return { editing: controller.getState().editing };
			}
		},
		{
			...base,
			id: `${prefix}setTool`,
			label: 'Choose Tool…',
			keywords: ['pen', 'pencil', 'select', 'rectangle', 'ellipse'],
			description: 'Switches the canvas tool.',
			params: { type: 'object', properties: { tool: { type: 'string', enum: [...VECTOR_TOOLS] } }, required: ['tool'] },
			run: (_ctx: unknown, params: { tool: VectorTool }) => {
				controller.setTool(params.tool);
				return { tool: params.tool };
			}
		},
		{
			...base,
			id: `${prefix}exportSvg`,
			label: 'Export SVG',
			readOnly: true,
			keywords: ['download', 'save', 'markup'],
			description: 'Returns the document as SVG markup.',
			params: { type: 'object', properties: { precision: { type: 'integer', minimum: 0, maximum: 8 } } },
			run: (_ctx: unknown, params: { precision?: number } | undefined) => ({ svg: controller.toSvg({ precision: params?.precision }) })
		},
		{
			...base,
			id: `${prefix}importSvg`,
			label: 'Import SVG…',
			keywords: ['open', 'load', 'paste', 'markup'],
			description: 'Adds the shapes of SVG markup on top of the document (or replaces it with `replace: true`).',
			params: { type: 'object', properties: { svg: { type: 'string' }, replace: { type: 'boolean' } }, required: ['svg'] },
			undoable: true,
			run: (_ctx: unknown, params: { svg: string; replace?: boolean }) => {
				check(params.replace ? controller.loadSvg(params.svg) : controller.importSvg(params.svg));
				return { nodes: controller.getState().document.nodes.length, selection: controller.getState().selection };
			}
		}
	]);
}
