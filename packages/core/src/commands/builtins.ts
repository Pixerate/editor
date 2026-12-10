import type { HistoryState } from '../history/types.js';
import type { CanvasArrangeAction } from '../canvas/arrangeShortcuts.js';
import type { AlignEdge, DistributeAxis, DistributeMode, ZOrderOperation } from '../canvas/arrange.js';
import { DEFAULT_ARRANGE_SHORTCUTS } from '../canvas/arrangeShortcuts.js';
import type { CanvasBrush, CanvasBrushPaint, CanvasBrushPreset, CanvasBrushChoice } from '../canvas/brushTypes.js';
import {
	arrowGesture,
	bracketGesture,
	checkGesture,
	circleGesture,
	crossGesture,
	gestureSeed,
	gestureUnion,
	strikeGesture,
	underlineGesture,
	type GestureEnd,
	type GestureRect,
	type GestureSide,
	type GestureStroke
} from '../canvas/gestures.js';
import type { CommandParamsSchema, CommandSpec } from './registry.js';
import type { PlaybackPoint, PlaybackStep } from '../tools/playback.js';
import { ShortcutMap, type ShortcutBinding } from './shortcuts.js';
import type { KeyboardEventLike, Platform } from './chords.js';

// ---------------------------------------------------------------------------
// History
// ---------------------------------------------------------------------------

/** Minimal history surface (`HistoryManager` satisfies it). */
export interface HistoryCommandTarget {
	undo(): boolean | void;
	redo(): boolean | void;
	getState(): Pick<HistoryState, 'canUndo' | 'canRedo'> & Partial<Pick<HistoryState, 'undoName' | 'redoName'>>;
}

/** Default history bindings: `Mod+Z` undo; `Mod+Shift+Z` redo, plus `Mod+Y` off macOS. */
export const DEFAULT_HISTORY_SHORTCUTS: readonly ShortcutBinding[] = [
	{ command: 'undo', chord: 'Mod+Z' },
	{ command: 'redo', chord: 'Mod+Shift+Z' },
	{ command: 'redo', chord: 'Mod+Y', platforms: ['windows', 'linux'] }
];

export interface HistoryCommandOptions {
	/** Id prefix (default `history.`). */
	prefix?: string;
	group?: string;
	scope?: string;
}

/** `history.undo` / `history.redo` commands for a `HistoryManager` (disabled with a reason when empty). */
export function createHistoryCommands(history: HistoryCommandTarget, options: HistoryCommandOptions = {}): CommandSpec[] {
	const prefix = options.prefix ?? 'history.';
	const group = options.group ?? 'Edit';
	const shortcutsOf = (command: 'undo' | 'redo') =>
		DEFAULT_HISTORY_SHORTCUTS.filter((b) => b.command === command).map(({ command: _c, ...rest }) => rest);
	return [
		{
			id: `${prefix}undo`,
			label: 'Undo',
			group,
			keywords: ['revert', 'back'],
			description: 'Reverts the last change.',
			shortcut: shortcutsOf('undo'),
			...(options.scope ? { scope: options.scope } : {}),
			enabled: () => (history.getState().canUndo ? true : 'Nothing to undo.'),
			run: () => {
				history.undo();
				return { undone: true, state: history.getState() };
			}
		},
		{
			id: `${prefix}redo`,
			label: 'Redo',
			group,
			keywords: ['repeat', 'forward'],
			description: 'Re-applies the last undone change.',
			shortcut: shortcutsOf('redo'),
			...(options.scope ? { scope: options.scope } : {}),
			enabled: () => (history.getState().canRedo ? true : 'Nothing to redo.'),
			run: () => {
				history.redo();
				return { redone: true, state: history.getState() };
			}
		}
	];
}

let historyShortcutMap: ShortcutMap | null = null;

/**
 * Resolves a keydown event to `undo` / `redo` with the default history bindings
 * (`Mod` is ⌘ on macOS and Ctrl elsewhere). Events from text inputs and
 * contenteditable elements are ignored unless `allowInEditable`.
 */
export function matchHistoryShortcut(
	event: KeyboardEventLike,
	options: { platform?: Platform; allowInEditable?: boolean } = {}
): 'undo' | 'redo' | null {
	historyShortcutMap ??= new ShortcutMap(DEFAULT_HISTORY_SHORTCUTS);
	return (historyShortcutMap.resolve(event, options)?.command as 'undo' | 'redo' | undefined) ?? null;
}

// ---------------------------------------------------------------------------
// Canvas arrange
// ---------------------------------------------------------------------------

/** Minimal arrange controller surface (`createCanvasArrangeController` satisfies it). */
export interface ArrangeCommandTarget {
	align(edge: AlignEdge, ids?: Iterable<string>): unknown;
	distribute(axis: DistributeAxis, mode?: DistributeMode, ids?: Iterable<string>): unknown;
	reorder(operation: ZOrderOperation, ids?: Iterable<string>): unknown;
	lock(ids?: Iterable<string>): unknown;
	unlock(ids?: Iterable<string>): unknown;
}

export interface ArrangeCommandOptions {
	/** Id prefix (default `canvas.`). */
	prefix?: string;
	group?: string;
	/** Scope of the commands and their shortcuts (default `canvas`). Pass `null` for global. */
	scope?: string | null;
	/** Current selection, used for enablement ("Select at least two nodes"). */
	getSelectedIds?: () => string[];
	/** Scene navigation (`nextScene` / `previousScene`); those commands are only added when given. */
	scenes?: { next(): unknown; previous(): unknown };
	/** Use these bindings instead of `DEFAULT_ARRANGE_SHORTCUTS`. */
	bindings?: readonly { action: CanvasArrangeAction; label: string }[];
}

const ARRANGE_LABELS: Record<CanvasArrangeAction, string> = {
	alignLeft: 'Align Left',
	alignCenter: 'Align Horizontal Centers',
	alignRight: 'Align Right',
	alignTop: 'Align Top',
	alignMiddle: 'Align Vertical Centers',
	alignBottom: 'Align Bottom',
	distributeHorizontal: 'Distribute Horizontally',
	distributeVertical: 'Distribute Vertically',
	lock: 'Lock',
	unlock: 'Unlock',
	bringForward: 'Bring Forward',
	sendBackward: 'Send Backward',
	bringToFront: 'Bring to Front',
	sendToBack: 'Send to Back',
	nextScene: 'Next Scene',
	previousScene: 'Previous Scene'
};

const IDS_PARAMS: CommandParamsSchema = {
	type: 'object',
	properties: {
		ids: {
			type: 'array',
			items: { type: 'string' },
			description: 'Node ids to act on (default: the selection).'
		}
	}
};

/**
 * Commands for the canvas arrange actions (`canvas.alignLeft`, `canvas.bringToFront`, …)
 * with the default arrange shortcuts. Each accepts `{ ids? }`; enablement checks the
 * named ids, or the selection when none are named.
 */
export function createArrangeCommands(controller: ArrangeCommandTarget, options: ArrangeCommandOptions = {}): CommandSpec[] {
	const prefix = options.prefix ?? 'canvas.';
	const group = options.group ?? 'Arrange';
	const scope = options.scope === null ? undefined : options.scope ?? 'canvas';
	const bindings = options.bindings ?? DEFAULT_ARRANGE_SHORTCUTS;
	const count = (params?: { ids?: string[] }) => params?.ids?.length ?? options.getSelectedIds?.().length;
	const needs = (min: number, what: string) => (_: unknown, params?: { ids?: string[] }) => {
		const n = count(params);
		if (n === undefined || n >= min) return true;
		return min === 1 ? `Select a ${what} first.` : `Select at least ${min} ${what}s.`;
	};

	const run: Record<CanvasArrangeAction, (ids?: string[]) => unknown> = {
		alignLeft: (ids) => controller.align('left', ids),
		alignCenter: (ids) => controller.align('center', ids),
		alignRight: (ids) => controller.align('right', ids),
		alignTop: (ids) => controller.align('top', ids),
		alignMiddle: (ids) => controller.align('middle', ids),
		alignBottom: (ids) => controller.align('bottom', ids),
		distributeHorizontal: (ids) => controller.distribute('horizontal', 'gaps', ids),
		distributeVertical: (ids) => controller.distribute('vertical', 'gaps', ids),
		lock: (ids) => controller.lock(ids),
		unlock: (ids) => controller.unlock(ids),
		bringForward: (ids) => controller.reorder('bringForward', ids),
		sendBackward: (ids) => controller.reorder('sendBackward', ids),
		bringToFront: (ids) => controller.reorder('bringToFront', ids),
		sendToBack: (ids) => controller.reorder('sendToBack', ids),
		nextScene: () => options.scenes?.next(),
		previousScene: () => options.scenes?.previous()
	};

	const actions = Object.keys(ARRANGE_LABELS) as CanvasArrangeAction[];
	return actions
		.filter((action) => options.scenes || (action !== 'nextScene' && action !== 'previousScene'))
		.map((action): CommandSpec => {
			const isScene = action === 'nextScene' || action === 'previousScene';
			const enabled = isScene
				? undefined
				: action.startsWith('align')
					? needs(2, 'node')
					: action.startsWith('distribute')
						? needs(3, 'node')
						: needs(1, 'node');
			return {
				id: `${prefix}${action}`,
				label: ARRANGE_LABELS[action],
				group: isScene ? 'Scenes' : group,
				keywords: isScene ? ['scene', 'slide', 'page'] : action.startsWith('align') ? ['align'] : ['arrange', 'layer', 'order'],
				...(scope ? { scope } : {}),
				shortcut: bindings.filter((b) => b.action === action).map((b) => b.label),
				...(isScene ? {} : { params: IDS_PARAMS }),
				...(enabled ? { enabled } : {}),
				run: (_ctx: unknown, params: { ids?: string[] }) => run[action](params?.ids)
			};
		});
}

// ---------------------------------------------------------------------------
// Canvas shape operations
// ---------------------------------------------------------------------------

/** Shape operations surface of the arrange controller (`createCanvasArrangeController` satisfies it). */
export interface ShapeCommandTarget {
	combineShapes(operation: 'unite' | 'intersect' | 'subtract' | 'exclude' | 'divide', ids?: Iterable<string>): unknown;
	canCombineShapes(ids?: Iterable<string>): boolean;
	offsetShapes(distance: number, ids?: Iterable<string>, options?: { join?: 'miter' | 'round' | 'bevel'; miterLimit?: number }): unknown;
	canOffsetShapes(ids?: Iterable<string>): boolean;
	outlineStroke(
		ids?: Iterable<string>,
		options?: { join?: 'miter' | 'round' | 'bevel'; cap?: 'butt' | 'round' | 'square'; miterLimit?: number }
	): unknown;
	canOutlineStroke(ids?: Iterable<string>): boolean;
}

export interface ShapeCommandOptions {
	/** Id prefix (default `canvas.`). */
	prefix?: string;
	group?: string;
	/** Scope (default `canvas`). Pass `null` for global. */
	scope?: string | null;
	/** Offset distance used when `canvas.offsetPath` is run without one (default 10). */
	defaultOffset?: number;
}

const SHAPE_COMMANDS = [
	{ op: 'unite', label: 'Unite Shapes', keywords: ['union', 'merge', 'boolean', 'combine'] },
	{ op: 'intersect', label: 'Intersect Shapes', keywords: ['intersection', 'boolean', 'combine'] },
	{ op: 'subtract', label: 'Subtract Shapes', keywords: ['difference', 'minus front', 'boolean', 'combine'] },
	{ op: 'exclude', label: 'Exclude Shapes', keywords: ['xor', 'boolean', 'combine'] },
	{ op: 'divide', label: 'Divide Shapes', keywords: ['split', 'pathfinder', 'boolean'] }
] as const;

const JOIN_PARAM = { type: 'string', enum: ['miter', 'round', 'bevel'], description: 'Corner style (default miter).' } as const;

/**
 * Palette / context-menu / agent commands for the shape operations: `canvas.unite`,
 * `canvas.intersect`, `canvas.subtract`, `canvas.exclude`, `canvas.divide`,
 * `canvas.offsetPath` (`{ distance, join?, miterLimit?, ids? }`) and `canvas.outlineStroke`
 * (`{ join?, cap?, miterLimit?, ids? }`). Each is one undoable step when the controller has a
 * history; enablement explains why a command cannot run.
 */
export function createShapeCommands(controller: ShapeCommandTarget, options: ShapeCommandOptions = {}): CommandSpec[] {
	const prefix = options.prefix ?? 'canvas.';
	const group = options.group ?? 'Shape';
	const scope = options.scope === null ? undefined : options.scope ?? 'canvas';
	const base = { group, ...(scope ? { scope } : {}) };
	const combine = SHAPE_COMMANDS.map(
		({ op, label, keywords }): CommandSpec => ({
			...base,
			id: `${prefix}${op}`,
			label,
			keywords: [...keywords],
			description: `${label.split(' ')[0]}s the selected shapes into a new path (curves are kept).`,
			params: IDS_PARAMS,
			enabled: (_ctx: unknown, params?: { ids?: string[] }) =>
				controller.canCombineShapes(params?.ids) ? true : 'Select at least two unlocked shapes.',
			run: (_ctx: unknown, params: { ids?: string[] }) => controller.combineShapes(op, params?.ids)
		})
	);
	return [
		...combine,
		{
			...base,
			id: `${prefix}offsetPath`,
			label: 'Offset Path…',
			keywords: ['inset', 'outset', 'grow', 'shrink', 'expand', 'contract'],
			description: 'Grows (positive distance) or shrinks (negative) the selected shapes.',
			params: {
				type: 'object',
				properties: {
					distance: { type: 'number', description: `Offset in canvas units (default ${options.defaultOffset ?? 10}).` },
					join: JOIN_PARAM,
					miterLimit: { type: 'number', description: 'Miter limit (default 4).' },
					ids: IDS_PARAMS.properties!.ids
				}
			},
			enabled: (_ctx: unknown, params?: { ids?: string[] }) =>
				controller.canOffsetShapes(params?.ids) ? true : 'Select an unlocked shape.',
			run: (_ctx: unknown, params: { distance?: number; join?: 'miter' | 'round' | 'bevel'; miterLimit?: number; ids?: string[] }) =>
				controller.offsetShapes(params?.distance ?? options.defaultOffset ?? 10, params?.ids, {
					...(params?.join ? { join: params.join } : {}),
					...(params?.miterLimit !== undefined ? { miterLimit: params.miterLimit } : {})
				})
		},
		{
			...base,
			id: `${prefix}outlineStroke`,
			label: 'Outline Stroke',
			keywords: ['expand stroke', 'stroke to path', 'convert stroke'],
			description: 'Converts the strokes of the selected shapes to filled shapes.',
			params: {
				type: 'object',
				properties: {
					join: JOIN_PARAM,
					cap: { type: 'string', enum: ['butt', 'round', 'square'], description: 'Line cap (default butt).' },
					miterLimit: { type: 'number', description: 'Miter limit (default 4).' },
					ids: IDS_PARAMS.properties!.ids
				}
			},
			enabled: (_ctx: unknown, params?: { ids?: string[] }) =>
				controller.canOutlineStroke(params?.ids) ? true : 'Select an unlocked shape with a stroke.',
			run: (
				_ctx: unknown,
				params: { join?: 'miter' | 'round' | 'bevel'; cap?: 'butt' | 'round' | 'square'; miterLimit?: number; ids?: string[] }
			) =>
				controller.outlineStroke(params?.ids, {
					...(params?.join ? { join: params.join } : {}),
					...(params?.cap ? { cap: params.cap } : {}),
					...(params?.miterLimit !== undefined ? { miterLimit: params.miterLimit } : {})
				})
		}
	];
}

// ---------------------------------------------------------------------------
// Canvas freehand drawing
// ---------------------------------------------------------------------------

/** Draw surface of the freehand draw controller (`createCanvasDrawController` satisfies it). */
export interface DrawCommandTarget {
	drawStroke(input: {
		points: readonly (readonly [number, number])[];
		tool?: 'pen' | 'highlighter';
		style?: { color?: string; width?: number; opacity?: number; brush?: CanvasBrush; brushSize?: number; paint?: CanvasBrushPaint };
		pressure?: readonly number[];
		tiltX?: readonly number[];
		tiltY?: readonly number[];
		streamline?: boolean;
	}): Promise<{ id: string; bounds: { x: number; y: number; width: number; height: number }; brush?: unknown }>;
	/** The presets and saved brushes a stroke can be brushed with (the canvas profile's; loads the paint engine). */
	listBrushes(): Promise<CanvasBrushPreset[]>;
	/** A node's box in canvas coordinates, so gestures can take `{ nodeId }` targets (without it they take boxes and points only). */
	nodeBounds?(id: string): { x: number; y: number; width: number; height: number } | undefined;
	/**
	 * The brush picker's state, for `canvas.selectBrush`, `canvas.setColorLocked` and
	 * `canvas.setColorScheme` (registered only when the target has all of these; the draw
	 * controller does).
	 */
	brushSettings?(): CanvasBrushChoice;
	selectBrush?(id: string | null, choice?: { keepColour?: boolean }): Promise<CanvasBrushPreset | null>;
	setColorLocked?(locked: boolean): void;
	setColorScheme?(scheme: 'light' | 'dark'): void;
}

export interface DrawCommandOptions {
	/** Id prefix (default `canvas.`). */
	prefix?: string;
	group?: string;
	/** Scope of the commands (default `canvas`). Pass `null` for global. */
	scope?: string | null;
	/** Refuse drawing with this reason (e.g. a read-only canvas); `canvas.listBrushes` still runs. */
	readOnlyReason?: () => string | null | undefined;
}

const PROFILE_PARAM = (what: string, lo: number, hi: number) =>
	({
		type: 'array',
		minItems: 1,
		maxItems: 256,
		items: { type: 'number', minimum: lo, maximum: hi },
		description: `${what} spread evenly along the stroke's length: the first value at the start, the last at the end, linearly in between; one value is constant. Only with a brush.`
	}) as const;

const BRUSH_SETTINGS_PARAM = {
	type: 'object',
	additionalProperties: false,
	description: 'Tip settings instead of a preset.',
	properties: {
		size: { type: 'number', minimum: 1, maximum: 2500, description: 'Brush diameter in canvas units (default: `width` when given, else 3).' },
		hardness: { type: 'number', minimum: 0, maximum: 1, description: 'Edge hardness, 0 soft to 1 hard (default 1).' },
		spacing: { type: 'number', minimum: 0.01, maximum: 10, description: 'Dab spacing as a fraction of the diameter (default 0.1).' },
		angle: { type: 'number', minimum: -360, maximum: 360, description: 'Tip angle in degrees (default 0).' },
		roundness: { type: 'number', minimum: 0.01, maximum: 1, description: 'Tip roundness, 1 round to 0.01 flat (default 1).' },
		opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Opacity ceiling of the stroke 0..1 (default 1).' },
		flow: { type: 'number', minimum: 0, maximum: 1, description: 'Build-up per dab 0..1 (default 1).' },
		pressureSize: { type: 'boolean', description: 'Pressure scales the size (default true).' },
		pressureOpacity: { type: 'boolean', description: 'Pressure scales the opacity (default false).' }
	}
} as const;

const HEX_PARAM = '^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$';

/**
 * Gradient paint for a brushed stroke: the paint engine's `PaintSource` described structurally,
 * so commands never import the paint module (see GOTCHAS: the DTS build runs out of memory).
 * The canvas renderer validates it again (sorted stops, defaults) before anything is drawn.
 */
const BRUSH_PAINT_PARAM = {
	description:
		'Paint the brushed stroke with gradient paint (or one colour) instead of `color`, sampled dab by dab along the path; `color` still gives the alpha and fills "paint" stops. Only with `brush`. Example (blue to yellow over 200 canvas units, and back): { "type": "gradient", "stops": [{ "offset": 0, "color": "#1d4ed8" }, { "offset": 1, "color": "#facc15" }], "map": { "by": "distance", "length": 200, "repeat": "mirror" } }.',
	oneOf: [
		{
			type: 'object',
			additionalProperties: false,
			required: ['type', 'color'],
			description: 'One colour.',
			properties: {
				type: { type: 'string', enum: ['color'], description: 'Always "color".' },
				color: { type: 'string', pattern: HEX_PARAM, description: 'The colour as #rrggbb (or #rgb).' }
			}
		},
		{
			type: 'object',
			additionalProperties: false,
			required: ['type', 'stops'],
			description: 'Gradient paint: the brush samples it dab by dab as the stroke goes.',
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
							color: {
								type: 'string',
								description: 'The stop colour as #rrggbb, or "paint" (the stroke colour) or "secondary" (white).',
								anyOf: [{ pattern: HEX_PARAM }, { enum: ['paint', 'secondary'] }]
							},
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
					description: 'What moves the stroke along the gradient (default distance, 300 canvas units, mirror).',
					properties: {
						by: {
							type: 'string',
							enum: ['distance', 'pressure', 'tilt', 'direction', 'across-tip', 'random'],
							description:
								'distance: canvas units (or dabs) travelled along the path; pressure: the pressure profile 0..1; tilt: pen lean from the tilt profiles, upright 0 .. flat 1; direction: direction of travel, once round per 360°; across-tip: left to right across the tip (a brush loaded with several colours); random: a seeded random point per dab. Canvas strokes carry no timing, so velocity and time are not available.'
						},
						length: { type: 'number', minimum: 1, maximum: 100000, description: 'distance: canvas units (or dabs, with unit "dabs") per run through the gradient (default 300).' },
						repeat: { type: 'string', enum: ['clamp', 'repeat', 'mirror'], description: 'distance: past the end, clamp (hold the last colour), repeat (start again) or mirror (run back; default).' },
						unit: { type: 'string', enum: ['px', 'dabs'], description: 'distance: canvas units ("px", default) or dabs.' },
						every: { type: 'integer', minimum: 1, maximum: 500, description: 'random: dabs per random pick (default 1).' }
					}
				},
				softness: { type: 'number', minimum: 0, maximum: 1, description: 'How softly neighbouring stops blend: 1 smooth (default) .. 0 hard steps.' }
			}
		}
	]
} as const;

/**
 * Agent playback for `canvas.drawFreehand`: traces the stroke (canvas coordinates) with the
 * button down, through at most `max` of its points, paced by length (about 900 ms in all).
 */
export function planFreehandPlayback(points: unknown, max = 32): PlaybackStep[] | null {
	if (!Array.isArray(points)) return null;
	const all = points.filter((p): p is [number, number] => Array.isArray(p) && Number.isFinite(p[0]) && Number.isFinite(p[1])).map(([x, y]): PlaybackPoint => ({ x, y }));
	if (!all.length) return null;
	const step = (all.length - 1) / (max - 1);
	const picked = all.length <= max ? all : Array.from({ length: max }, (_, i) => all[Math.round(i * step)]!);
	const [first, ...rest] = picked;
	const gap = (p: PlaybackPoint, i: number) => {
		const prev = i ? rest[i - 1]! : first!;
		return Math.hypot(p.x - prev.x, p.y - prev.y);
	};
	const total = rest.reduce((sum, p, i) => sum + gap(p, i), 0);
	return [
		{ type: 'move', to: first! },
		{ type: 'press', gesture: 'path' },
		...rest.map((p, i): PlaybackStep => ({ type: 'drag', to: p, ms: total > 0 ? Math.max(16, (900 * gap(p, i)) / total) : 16 })),
		{ type: 'release' },
		{ type: 'commit' }
	];
}

/**
 * Agent / palette commands for freehand drawing: `canvas.drawFreehand` (a pen or highlighter
 * stroke through given points, optionally brushed with a dry paint preset and a pressure / tilt
 * profile; one undo step), the read-only `canvas.listBrushes` (the dry presets it accepts) and
 * the annotation gestures `canvas.circle`, `canvas.underline`, `canvas.arrow`, `canvas.bracket`,
 * `canvas.strike`, `canvas.cross` and `canvas.check` (hand-drawn marks around boxes, points or,
 * when the target has `nodeBounds`, nodes).
 */
export function createDrawCommands(target: DrawCommandTarget, options: DrawCommandOptions = {}): CommandSpec[] {
	const prefix = options.prefix ?? 'canvas.';
	const group = options.group ?? 'Draw';
	const scope = options.scope === null ? undefined : options.scope ?? 'canvas';
	const base = { group, ...(scope ? { scope } : {}) };
	return [
		{
			...base,
			id: `${prefix}drawFreehand`,
			label: 'Draw Freehand Stroke',
			keywords: ['pen', 'highlighter', 'brush', 'sketch', 'draw', 'stroke', 'pencil', 'ink'],
			description:
				'Draws a freehand pen or highlighter stroke through points (canvas coordinates) as one path shape node, in one undo step. With `brush` it is painted with a dry brush (a preset or saved brush id from canvas.listBrushes, or tip settings) and `pressure` / `tiltX` / `tiltY` profiles shape it along its length; `paint` gives it gradient paint that changes colour along the stroke. Brushes the canvas cannot paint (wet, thick, particle and sticker brushes, tools, light) are refused with the reason and the ids it can use. Returns the new node `id`, its `bounds` and the stored `brush`.',
			params: {
				type: 'object',
				additionalProperties: false,
				required: ['points'],
				properties: {
					points: {
						type: 'array',
						minItems: 1,
						maxItems: 5000,
						items: { type: 'array', minItems: 2, maxItems: 2, items: { type: 'number' } },
						description: 'Stroke points as [x, y] pairs in canvas (flow) units, in drawing order. Use a point every few units along curves.'
					},
					tool: { type: 'string', enum: ['pen', 'highlighter'], description: 'Pen (default: blue, width 3) or highlighter (yellow, width 24, opacity 0.35); sets the defaults below.' },
					color: { type: 'string', description: 'Stroke colour, any CSS colour (default: the brush\'s default colour, such as the ballpoint\'s blue, else the tool\'s).' },
					width: { type: 'number', exclusiveMinimum: 0, maximum: 2500, description: 'Stroke width in canvas units (default from the tool). For brushed strokes it is the brush diameter; leave it out to use the preset\'s own size (canvas.listBrushes gives it).' },
					opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Stroke opacity 0..1 (default from the tool).' },
					brush: {
						description: 'Paint the stroke with a dry brush: a preset id such as "ink-pen", "pencil-hb", "brush-pen", "charcoal-stick", "soft-pastel", "marker" or "airbrush", a saved brush from the brush library (all ids: canvas.listBrushes), or tip settings. Omit for a plain vector stroke.',
						oneOf: [{ type: 'string', minLength: 1 }, BRUSH_SETTINGS_PARAM]
					},
					paint: BRUSH_PAINT_PARAM,
					pressure: PROFILE_PARAM('Pen pressure 0..1', 0, 1),
					tiltX: PROFILE_PARAM('Pen tilt along x in degrees (−90..90)', -90, 90),
					tiltY: PROFILE_PARAM('Pen tilt along y in degrees (−90..90)', -90, 90),
					streamline: { type: 'boolean', description: 'Smooth jittery points before fitting the path (default false).' }
				}
			},
			enabled: () => options.readOnlyReason?.() || true,
			plan: (_ctx: unknown, params: { points?: unknown }) => planFreehandPlayback(params.points),
			run: (
				_ctx: unknown,
				params: {
					points: [number, number][];
					tool?: 'pen' | 'highlighter';
					color?: string;
					width?: number;
					opacity?: number;
					brush?: CanvasBrush;
					paint?: CanvasBrushPaint;
					pressure?: number[];
					tiltX?: number[];
					tiltY?: number[];
					streamline?: boolean;
				}
			) =>
				target.drawStroke({
					points: params.points,
					...(params.tool ? { tool: params.tool } : {}),
					style: {
						...(params.color !== undefined ? { color: params.color } : {}),
						...(params.width !== undefined ? { width: params.width } : {}),
						...(params.width !== undefined && params.brush !== undefined ? { brushSize: params.width } : {}),
						...(params.opacity !== undefined ? { opacity: params.opacity } : {}),
						...(params.brush !== undefined ? { brush: params.brush } : {}),
						...(params.paint !== undefined ? { paint: params.paint } : {})
					},
					...(params.pressure ? { pressure: params.pressure } : {}),
					...(params.tiltX ? { tiltX: params.tiltX } : {}),
					...(params.tiltY ? { tiltY: params.tiltY } : {}),
					...(params.streamline ? { streamline: true } : {})
				})
		},
		{
			...base,
			id: `${prefix}listBrushes`,
			label: 'List Freehand Brushes',
			keywords: ['brushes', 'presets', 'paint', 'pencil', 'ink'],
			description: 'Read-only: the brushes canvas.drawFreehand accepts as `brush`: the dry presets, then saved brushes from the brush library the canvas can paint, as { id, name, category, size, builtin } (size is the brush\'s own diameter, which a brushed stroke uses unless `width` is given).',
			params: { type: 'object', additionalProperties: false, properties: {} },
			readOnly: true,
			run: async () => ({ brushes: await target.listBrushes() })
		},
		...createBrushChoiceCommands(target, base, prefix),
		...createGestureCommands(target, base, prefix, options)
	];
}

/**
 * The brush picker for agents: `canvas.selectBrush` (the current pen brush, taking its default
 * colour unless locked), `canvas.setColorLocked` ("Keep my colour") and `canvas.setColorScheme`.
 * Each returns the picker's settings. Editor state, not undo steps. None when the target has no picker.
 */
function createBrushChoiceCommands(target: DrawCommandTarget, base: { group: string; scope?: string }, prefix: string): CommandSpec[] {
	const { brushSettings, selectBrush, setColorLocked, setColorScheme } = target;
	if (!brushSettings || !selectBrush || !setColorLocked || !setColorScheme) return [];
	const settings = () => brushSettings();
	const RESULT = 'Returns { brush, color, colorScheme, colorLocked, colorFollowsScheme } (colorFollowsScheme: the colour is a brush\'s light / dark default and changes with the scheme).';
	return [
		{
			...base,
			id: `${prefix}selectBrush`,
			label: 'Choose Pen Brush',
			keywords: ['brush', 'pen', 'pick brush', 'chalk', 'pencil', 'ink'],
			description: `Chooses the brush the pen and highlighter draw with by hand (brushId from canvas.listBrushes, or null for a plain vector stroke), at the brush's own size. A brush with a default colour (the ballpoint's blue, the chalk's light / dark pair) makes it the stroke colour unless keepColour or the colour is locked (canvas.setColorLocked). Does not draw; canvas.drawFreehand takes its own brush. ${RESULT}`,
			params: {
				type: 'object',
				additionalProperties: false,
				required: ['brushId'],
				properties: {
					brushId: { type: ['string', 'null'], minLength: 1, description: 'A brush id from canvas.listBrushes, or null for a plain vector stroke.' },
					keepColour: { type: 'boolean', description: 'Keep the current stroke colour this once instead of taking the brush\'s default colour (default false).' }
				}
			},
			run: async (_ctx: unknown, params: { brushId: string | null; keepColour?: boolean }) => {
				await selectBrush(params.brushId, params.keepColour ? { keepColour: true } : {});
				return settings();
			}
		},
		{
			...base,
			id: `${prefix}setColorLocked`,
			label: 'Keep My Colour',
			keywords: ['lock colour', 'keep colour', 'brush colour', 'color lock'],
			description: `Locks or unlocks the stroke colour ("Keep my colour"): while locked, canvas.selectBrush keeps the current colour instead of taking a brush's default colour. ${RESULT}`,
			params: {
				type: 'object',
				additionalProperties: false,
				required: ['locked'],
				properties: { locked: { type: 'boolean', description: 'true locks the colour, false unlocks it (the canvas starts unlocked).' } }
			},
			run: (_ctx: unknown, params: { locked: boolean }) => {
				setColorLocked(params.locked);
				return settings();
			}
		},
		{
			...base,
			id: `${prefix}setColorScheme`,
			label: 'Brush Colours for Light / Dark',
			keywords: ['colour scheme', 'dark mode', 'light mode', 'theme', 'brush colour'],
			description: `Sets the colour scheme that picks the side of a brush's light / dark default colour (white chalk in dark, dark chalk in light). A stroke colour that came from such a default follows; strokes already drawn keep theirs, and canvas.drawFreehand resolves brush defaults for this scheme. The host usually sets it to match its theme. ${RESULT}`,
			params: {
				type: 'object',
				additionalProperties: false,
				required: ['scheme'],
				properties: { scheme: { type: 'string', enum: ['light', 'dark'], description: 'light (dark chalk on a light background) or dark (light chalk on a dark one).' } }
			},
			run: (_ctx: unknown, params: { scheme: 'light' | 'dark' }) => {
				setColorScheme(params.scheme);
				return settings();
			}
		}
	];
}

// ---------------------------------------------------------------------------
// Canvas annotation gestures
// ---------------------------------------------------------------------------

const GESTURE_RECT_PARAM = {
	type: 'object',
	additionalProperties: false,
	required: ['x', 'y', 'width', 'height'],
	description: 'A box in canvas units (top left x, y and its size), e.g. a node\'s bounds from get_editor_state or a stroke\'s `bounds`.',
	properties: {
		x: { type: 'number', description: 'Left edge, canvas units.' },
		y: { type: 'number', description: 'Top edge, canvas units.' },
		width: { type: 'number', minimum: 0, description: 'Width, canvas units.' },
		height: { type: 'number', minimum: 0, description: 'Height, canvas units.' }
	}
} as const;

const GESTURE_NODE_PARAM = {
	type: 'object',
	additionalProperties: false,
	required: ['nodeId'],
	description: 'A node on the canvas by id; its current box is used, so you need not read its position first.',
	properties: { nodeId: { type: 'string', minLength: 1, description: 'The node id (from get_editor_state or a result).' } }
} as const;

const GESTURE_POINT_PARAM = {
	type: 'array',
	minItems: 2,
	maxItems: 2,
	items: { type: 'number' },
	description: 'A point as [x, y] in canvas units.'
} as const;

const gestureBox = (what: string) => ({ description: what, oneOf: [GESTURE_RECT_PARAM, GESTURE_NODE_PARAM] });
const gestureEnd = (what: string) => ({ description: what, oneOf: [GESTURE_RECT_PARAM, GESTURE_NODE_PARAM, GESTURE_POINT_PARAM] });
const gestureBoxes = (what: string) => ({
	type: 'array',
	minItems: 1,
	maxItems: 100,
	items: { oneOf: [GESTURE_RECT_PARAM, GESTURE_NODE_PARAM] },
	description: `${what} Each is a box { x, y, width, height } or a node { nodeId }; the gesture spans the box around all of them.`
});

const GESTURE_STYLE_PARAMS = {
	tool: { type: 'string', enum: ['pen', 'highlighter'], description: 'Pen (default: blue, width 3) or highlighter (yellow, width 24, opacity 0.35); sets the defaults below.' },
	color: { type: 'string', description: 'Stroke colour, any CSS colour (default: the brush\'s default colour, such as the ballpoint\'s blue, else the tool\'s).' },
	width: { type: 'number', exclusiveMinimum: 0, maximum: 2500, description: 'Stroke width in canvas units (default from the tool; with a brush, the preset\'s own size).' },
	opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Stroke opacity 0..1 (default from the tool).' },
	brush: {
		description: 'Paint the mark with a dry brush: a preset id such as "ink-pen", "marker", "pencil-hb" or "brush-pen", a saved brush (all ids: canvas.listBrushes), or tip settings. Brushed marks get an uneven hand pressure. Omit for a plain vector stroke.',
		oneOf: [{ type: 'string', minLength: 1 }, BRUSH_SETTINGS_PARAM]
	},
	seed: { type: 'integer', minimum: 0, maximum: 4294967295, description: 'Seed for the hand-drawn wobble (default: derived from the other params, so the same request draws the same mark). Change it for a different take.' }
} as const;

type GestureTarget = GestureRect | { nodeId: string } | [number, number];

interface GestureStyleParams {
	tool?: 'pen' | 'highlighter';
	color?: string;
	width?: number;
	opacity?: number;
	brush?: CanvasBrush;
	seed?: number;
}

/**
 * Agent / palette commands that annotate the canvas like a designer marking up a print:
 * `canvas.circle`, `canvas.underline`, `canvas.arrow`, `canvas.bracket`, `canvas.strike`,
 * `canvas.cross` and `canvas.check`. Each generates a hand-drawn path around boxes, points or
 * nodes (`canvas/gestures.ts`) and draws it through `drawStroke` like `canvas.drawFreehand`:
 * one stroke node, one undo step, and a playback plan that traces the path.
 */
function createGestureCommands(target: DrawCommandTarget, base: { group: string; scope?: string }, prefix: string, options: DrawCommandOptions): CommandSpec[] {
	const box = (value: GestureTarget, name: string): GestureRect => {
		if (Array.isArray(value)) throw new Error(`${name} must be a box { x, y, width, height } or a node { nodeId }, not a point.`);
		if ('nodeId' in value) {
			if (!target.nodeBounds) throw new Error(`This canvas cannot look up nodes: pass ${name} as a box { x, y, width, height } (a node's bounds from get_editor_state).`);
			const rect = target.nodeBounds(value.nodeId);
			if (!rect) throw new Error(`Unknown node "${value.nodeId}" in ${name}: use an id from get_editor_state.`);
			return rect;
		}
		return value;
	};
	const end = (value: GestureTarget, name: string): GestureEnd => (Array.isArray(value) ? [value[0], value[1]] : box(value, name));
	const boxes = (values: GestureTarget[], name: string) => gestureUnion(values.map((v, i) => box(v, `${name}[${i}]`)));

	const gesture = <P extends GestureStyleParams>(spec: {
		name: string;
		label: string;
		keywords: string[];
		description: string;
		required: string[];
		properties: Record<string, unknown>;
		make: (params: P, seed: number) => GestureStroke;
	}): CommandSpec => {
		const seedOf = (params: P) => params.seed ?? gestureSeed({ gesture: spec.name, ...params });
		const generate = (params: P) => {
			const seed = seedOf(params);
			return { seed, stroke: spec.make(params, seed) };
		};
		return {
			...base,
			id: `${prefix}${spec.name}`,
			label: spec.label,
			keywords: ['annotate', 'mark up', 'hand-drawn', ...spec.keywords],
			description: `${spec.description} Drawn as one hand-drawn pen or highlighter stroke node (one undo step), with a seeded wobble. Returns the new node \`id\`, its \`bounds\`, the stored \`brush\` (when brushed) and the \`seed\` used.`,
			params: {
				type: 'object',
				additionalProperties: false,
				required: spec.required,
				properties: { ...spec.properties, ...GESTURE_STYLE_PARAMS }
			},
			enabled: () => options.readOnlyReason?.() || true,
			plan: (_ctx: unknown, params: P) => {
				try {
					return planFreehandPlayback(generate(params).stroke.points);
				} catch {
					return null;
				}
			},
			run: async (_ctx: unknown, params: P) => {
				const { seed, stroke } = generate(params);
				const result = await target.drawStroke({
					points: stroke.points,
					...(params.tool ? { tool: params.tool } : {}),
					style: {
						...(params.color !== undefined ? { color: params.color } : {}),
						...(params.width !== undefined ? { width: params.width } : {}),
						...(params.width !== undefined && params.brush !== undefined ? { brushSize: params.width } : {}),
						...(params.opacity !== undefined ? { opacity: params.opacity } : {}),
						...(params.brush !== undefined ? { brush: params.brush } : {})
					},
					...(params.brush !== undefined ? { pressure: stroke.pressure } : {})
				});
				return { ...result, seed };
			}
		};
	};

	return [
		gesture<GestureStyleParams & { around: GestureTarget[]; padding?: number }>({
			name: 'circle',
			label: 'Circle Around',
			keywords: ['circle', 'ring', 'loop', 'highlight', 'pick', 'ellipse'],
			description: 'Circles boxes or nodes with a loose, slightly open ellipse that never cuts into them: the way to point out a pick or the thing you are talking about.',
			required: ['around'],
			properties: {
				around: gestureBoxes('What to circle.'),
				padding: { type: 'number', minimum: 0, maximum: 500, description: 'Space between them and the loop, canvas units (default 8).' }
			},
			make: (p, seed) => circleGesture(boxes(p.around, 'around'), seed, { ...(p.padding !== undefined ? { padding: p.padding } : {}) })
		}),
		gesture<GestureStyleParams & { under: GestureTarget; offset?: number; wave?: boolean }>({
			name: 'underline',
			label: 'Underline',
			keywords: ['underline', 'emphasis', 'line under', 'squiggle'],
			description: 'Underlines a box or node with a stroke just below its bottom edge, a little longer or shorter than it: for stressing a line of text or a value.',
			required: ['under'],
			properties: {
				under: gestureBox('What to underline: a box { x, y, width, height } or a node { nodeId }.'),
				offset: { type: 'number', minimum: 0, maximum: 200, description: 'Gap below the bottom edge, canvas units (default 4).' },
				wave: { type: 'boolean', description: 'A wavy (squiggly) underline instead of a straight one (default false).' }
			},
			make: (p, seed) => underlineGesture(box(p.under, 'under'), seed, { ...(p.offset !== undefined ? { offset: p.offset } : {}), ...(p.wave ? { wave: true } : {}) })
		}),
		gesture<GestureStyleParams & { from: GestureTarget; to: GestureTarget; curve?: number; gap?: number }>({
			name: 'arrow',
			label: 'Arrow',
			keywords: ['arrow', 'point', 'connect', 'from', 'to', 'pointer'],
			description: 'Draws a curved arrow with a hand-drawn head from one thing to another: a box or node is reached at its nearest edge, a point exactly. For linking a swatch to where it is used, or pointing from a note to its subject.',
			required: ['from', 'to'],
			properties: {
				from: gestureEnd('Where the arrow starts: a box, a node { nodeId } or a point [x, y].'),
				to: gestureEnd('Where the arrow points: a box, a node { nodeId } or a point [x, y].'),
				curve: { type: 'number', minimum: -1, maximum: 1, description: 'Bend of the shaft −1..1: how far its middle bulges, as a fraction of half its length; positive bends to the left of travel, 0 is straight (default: a gentle seeded bend, about 0.1).' },
				gap: { type: 'number', minimum: 0, maximum: 200, description: 'Space between a box end and the arrow, canvas units (default 6).' }
			},
			make: (p, seed) =>
				arrowGesture(end(p.from, 'from'), end(p.to, 'to'), seed, { ...(p.curve !== undefined ? { curve: p.curve } : {}), ...(p.gap !== undefined ? { gap: p.gap } : {}) })
		}),
		gesture<GestureStyleParams & { around: GestureTarget[]; side: GestureSide; shape?: 'curly' | 'square'; padding?: number; depth?: number }>({
			name: 'bracket',
			label: 'Bracket',
			keywords: ['bracket', 'brace', 'group', 'curly', 'span'],
			description: 'Brackets boxes or nodes on one side with a curly or square bracket spanning them end to end: for grouping a set of items or a range of lines, usually with a note beside it.',
			required: ['around', 'side'],
			properties: {
				around: gestureBoxes('What to bracket.'),
				side: { type: 'string', enum: ['left', 'right', 'top', 'bottom'], description: 'Which side the bracket goes on.' },
				shape: { type: 'string', enum: ['curly', 'square'], description: 'Curly brace (default) or square bracket.' },
				padding: { type: 'number', minimum: 0, maximum: 500, description: 'Gap between them and the bracket, canvas units (default 8).' },
				depth: { type: 'number', exclusiveMinimum: 0, maximum: 500, description: 'How far the bracket reaches out, canvas units (default: from the span, 6..20).' }
			},
			make: (p, seed) =>
				bracketGesture(boxes(p.around, 'around'), p.side, seed, {
					...(p.shape ? { shape: p.shape } : {}),
					...(p.padding !== undefined ? { padding: p.padding } : {}),
					...(p.depth !== undefined ? { depth: p.depth } : {})
				})
		}),
		gesture<GestureStyleParams & { over: GestureTarget }>({
			name: 'strike',
			label: 'Strike Through',
			keywords: ['strike', 'strikethrough', 'cross out', 'line through', 'delete'],
			description: 'Strikes a line through the middle of a box or node, a little past both ends: for text or a value to drop. It only marks it; nothing is deleted.',
			required: ['over'],
			properties: { over: gestureBox('What to strike through: a box { x, y, width, height } or a node { nodeId }.') },
			make: (p, seed) => strikeGesture(box(p.over, 'over'), seed)
		}),
		gesture<GestureStyleParams & { over: GestureTarget }>({
			name: 'cross',
			label: 'Cross Out',
			keywords: ['cross', 'x', 'reject', 'no', 'wrong', 'cross out'],
			description: 'Crosses out a box or node with an X from corner to corner: for a rejected option. It only marks it; nothing is deleted. One stroke, so the pen runs back over part of the first diagonal before drawing the second.',
			required: ['over'],
			properties: { over: gestureBox('What to cross out: a box { x, y, width, height } or a node { nodeId }.') },
			make: (p, seed) => crossGesture(box(p.over, 'over'), seed)
		}),
		gesture<GestureStyleParams & { at: GestureTarget; size?: number }>({
			name: 'check',
			label: 'Check Mark',
			keywords: ['check', 'tick', 'approve', 'yes', 'done', 'ok'],
			description: 'Draws a tick mark in the middle of a box or node, or centred on a point: for an approved option or a done item.',
			required: ['at'],
			properties: {
				at: gestureEnd('Where the tick goes: a box, a node { nodeId } (its centre) or a point [x, y].'),
				size: { type: 'number', exclusiveMinimum: 0, maximum: 2000, description: 'Height of the tick, canvas units (default: 60% of the box\'s smaller side, 12..48; 20 at a point).' }
			},
			make: (p, seed) => checkGesture(end(p.at, 'at'), seed, { ...(p.size !== undefined ? { size: p.size } : {}) })
		})
	];
}

// ---------------------------------------------------------------------------
// Canvas components and instances
// ---------------------------------------------------------------------------

type ComponentActionResult = { ok: true; ids: string[] } | { ok: false; reason: string };

/** Components surface of the components controller (`createCanvasComponentsController` satisfies it). */
export interface ComponentCommandTarget {
	createComponent(ids?: Iterable<string>): ComponentActionResult;
	canCreateComponent(ids?: Iterable<string>): true | string;
	combineAsVariants(ids?: Iterable<string>): ComponentActionResult;
	canCombineAsVariants(ids?: Iterable<string>): true | string;
	createInstance(componentId: string, options?: { parentId?: string; position?: { x: number; y: number }; properties?: Record<string, boolean | string> }): ComponentActionResult;
	canCreateInstance(componentId?: string, parentId?: string): true | string;
	detachInstance(ids?: Iterable<string>): ComponentActionResult;
	canDetachInstance(ids?: Iterable<string>): true | string;
	resetOverrides(id?: string, group?: string): ComponentActionResult;
	canResetOverrides(id?: string): true | string;
	pushOverrides(id?: string): ComponentActionResult;
	canPushOverrides(id?: string): true | string;
	swapInstance(componentId: string, ids?: Iterable<string>): ComponentActionResult;
	canSwapInstance(componentId?: string, ids?: Iterable<string>): true | string;
	setInstanceProperties(properties: Record<string, unknown>, ids?: Iterable<string>): ComponentActionResult;
	canSetInstanceProperties(ids?: Iterable<string>): true | string;
	restoreMainComponent(id?: string): ComponentActionResult;
	canRestoreMainComponent(id?: string): true | string;
	goToMainComponent(id?: string): string | undefined;
	canGoToMainComponent(id?: string): true | string;
	list(): unknown;
	inspect(id?: string): unknown;
	// Variant editing (optional so older targets keep type-checking; the controller has them all).
	addVariant?(
		setId?: string,
		options?: { from?: string; variant?: Record<string, string>; position?: { x: number; y: number }; defaultValue?: string }
	): ComponentActionResult;
	canAddVariant?(setId?: string, options?: { from?: string; variant?: Record<string, string> }): true | string;
	removeVariant?(variantId?: string): ComponentActionResult;
	canRemoveVariant?(variantId?: string): true | string;
	setVariantProperties?(values: Record<string, string>, variantId?: string, options?: { defaultValue?: string }): ComponentActionResult;
	canSetVariantProperties?(values?: Record<string, string>, variantId?: string): true | string;
	renameVariantProperty?(name: string, newName: string, setId?: string): ComponentActionResult;
	canRenameVariantProperty?(name?: string, newName?: string, setId?: string): true | string;
	renameVariantValue?(property: string, value: string, newValue: string, setId?: string): ComponentActionResult;
	canRenameVariantValue?(property?: string, value?: string, newValue?: string, setId?: string): true | string;
}

/** The variant-editing part of a `ComponentCommandTarget` (present on the components controller). */
type VariantCommandTarget = Required<
	Pick<
		ComponentCommandTarget,
		| 'addVariant'
		| 'canAddVariant'
		| 'removeVariant'
		| 'canRemoveVariant'
		| 'setVariantProperties'
		| 'canSetVariantProperties'
		| 'renameVariantProperty'
		| 'canRenameVariantProperty'
		| 'renameVariantValue'
		| 'canRenameVariantValue'
	>
>;

/** Whether a command target can edit variants. */
export function hasVariantCommands(controller: ComponentCommandTarget): controller is ComponentCommandTarget & VariantCommandTarget {
	return typeof controller.addVariant === 'function' && typeof controller.removeVariant === 'function';
}

const SET_ID_PARAM = { type: 'string', description: 'Component set (or one of its variants) to act on (default: the selection’s set).' } as const;
const VARIANT_ID_PARAM = { type: 'string', description: 'Variant to act on (default: the first selected variant).' } as const;
const VARIANT_VALUES_PARAM = {
	type: 'object',
	description: 'Variant property → value, e.g. { "Size": "Medium" }. New property names are added to every variant.',
	additionalProperties: { type: 'string' }
} as const;

function variantCommands(controller: ComponentCommandTarget & VariantCommandTarget, prefix: string, base: Partial<CommandSpec>): CommandSpec[] {
	return [
		{
			...base,
			id: `${prefix}addVariant`,
			label: 'Add Variant',
			keywords: ['variant', 'new variant', 'duplicate variant', 'component set'],
			description: 'Adds a variant to a component set by duplicating one (default: the selected or default variant) with new property values.',
			params: {
				type: 'object',
				properties: {
					setId: SET_ID_PARAM,
					from: { type: 'string', description: 'Variant to duplicate (default: the selected variant, else the default one).' },
					variant: VARIANT_VALUES_PARAM,
					x: { type: 'number', description: 'X in the set’s space (default: next to the source).' },
					y: { type: 'number', description: 'Y in the set’s space.' }
				}
			},
			enabled: (_ctx: unknown, params?: { setId?: string; from?: string; variant?: Record<string, string> }) =>
				controller.canAddVariant(params?.setId, {
					...(params?.from !== undefined ? { from: params.from } : {}),
					...(params?.variant ? { variant: params.variant } : {})
				}),
			run: (_ctx: unknown, params?: { setId?: string; from?: string; variant?: Record<string, string>; x?: number; y?: number }) =>
				outcome(
					controller.addVariant(params?.setId, {
						...(params?.from !== undefined ? { from: params.from } : {}),
						...(params?.variant ? { variant: params.variant } : {}),
						...(params?.x !== undefined || params?.y !== undefined ? { position: { x: params?.x ?? 0, y: params?.y ?? 0 } } : {})
					})
				)
		} as CommandSpec,
		{
			...base,
			id: `${prefix}removeVariant`,
			label: 'Remove Variant',
			keywords: ['delete variant', 'variant'],
			description: 'Removes a variant; its instances switch to the closest remaining variant, keeping overrides.',
			params: { type: 'object', properties: { id: VARIANT_ID_PARAM } },
			enabled: (_ctx: unknown, params?: { id?: string }) => controller.canRemoveVariant(params?.id),
			run: (_ctx: unknown, params?: { id?: string }) => outcome(controller.removeVariant(params?.id))
		} as CommandSpec,
		{
			...base,
			id: `${prefix}setVariantProperties`,
			label: 'Edit Variant Properties…',
			keywords: ['rename variant', 'variant values', 'variant'],
			description: 'Sets a variant’s property values (refusing a combination another variant has).',
			params: { type: 'object', properties: { values: VARIANT_VALUES_PARAM, id: VARIANT_ID_PARAM }, required: ['values'] },
			enabled: (_ctx: unknown, params?: { values?: Record<string, string>; id?: string }) => controller.canSetVariantProperties(params?.values, params?.id),
			run: (_ctx: unknown, params: { values: Record<string, string>; id?: string }) => outcome(controller.setVariantProperties(params.values, params?.id))
		} as CommandSpec,
		{
			...base,
			id: `${prefix}renameVariantProperty`,
			label: 'Rename Variant Property…',
			keywords: ['rename property', 'variant property'],
			description: 'Renames a variant property across a component set.',
			params: {
				type: 'object',
				properties: { name: { type: 'string' }, newName: { type: 'string' }, setId: SET_ID_PARAM },
				required: ['name', 'newName']
			},
			enabled: (_ctx: unknown, params?: { name?: string; newName?: string; setId?: string }) =>
				controller.canRenameVariantProperty(params?.name, params?.newName, params?.setId),
			run: (_ctx: unknown, params: { name: string; newName: string; setId?: string }) =>
				outcome(controller.renameVariantProperty(params.name, params.newName, params?.setId))
		} as CommandSpec,
		{
			...base,
			id: `${prefix}renameVariantValue`,
			label: 'Rename Variant Value…',
			keywords: ['rename value', 'variant value'],
			description: 'Renames a value of a variant property across a component set.',
			params: {
				type: 'object',
				properties: { property: { type: 'string' }, value: { type: 'string' }, newValue: { type: 'string' }, setId: SET_ID_PARAM },
				required: ['property', 'value', 'newValue']
			},
			enabled: (_ctx: unknown, params?: { property?: string; value?: string; newValue?: string; setId?: string }) =>
				controller.canRenameVariantValue(params?.property, params?.value, params?.newValue, params?.setId),
			run: (_ctx: unknown, params: { property: string; value: string; newValue: string; setId?: string }) =>
				outcome(controller.renameVariantValue(params.property, params.value, params.newValue, params?.setId))
		} as CommandSpec
	];
}

export interface ComponentCommandOptions {
	/** Id prefix (default `canvas.`). */
	prefix?: string;
	group?: string;
	/** Scope (default `canvas`). Pass `null` for global. */
	scope?: string | null;
}

const outcome = (result: ComponentActionResult) => {
	if (!result.ok) throw new Error(result.reason);
	return { ids: result.ids };
};

const ID_PARAM = { type: 'string', description: 'Instance (or layer inside one) to act on (default: the first selected node).' } as const;

/**
 * Palette / context-menu / agent commands for components and instances:
 * `canvas.createComponent`, `canvas.combineAsVariants`, `canvas.createInstance`
 * (`{ componentId, parentId?, x?, y?, properties? }`), `canvas.detachInstance`,
 * `canvas.resetOverrides` (`{ id?, group? }`), `canvas.pushOverrides`, `canvas.goToMainComponent`,
 * `canvas.swapInstance` (`{ componentId, ids? }`), `canvas.setInstanceProperties`
 * (`{ properties, ids? }`: variant and component property values), `canvas.restoreMainComponent`,
 * the variant editors `canvas.addVariant` (`{ setId?, from?, variant?, x?, y? }`),
 * `canvas.removeVariant` (`{ id? }`), `canvas.setVariantProperties` (`{ values, id? }`),
 * `canvas.renameVariantProperty` (`{ name, newName, setId? }`) and `canvas.renameVariantValue`
 * (`{ property, value, newValue, setId? }`) when the target has them, and the read-only `canvas.listComponents` / `canvas.inspectInstance`. Each action is one
 * undoable step when the controller has a history; enablement explains why it cannot run.
 */
export function createComponentCommands(controller: ComponentCommandTarget, options: ComponentCommandOptions = {}): CommandSpec[] {
	const prefix = options.prefix ?? 'canvas.';
	const group = options.group ?? 'Components';
	const scope = options.scope === null ? undefined : options.scope ?? 'canvas';
	const base = { group, ...(scope ? { scope } : {}) };
	const idParams: CommandParamsSchema = { type: 'object', properties: { id: ID_PARAM } };
	return [
		{
			...base,
			id: `${prefix}createComponent`,
			label: 'Create Component',
			keywords: ['component', 'symbol', 'main component', 'reusable'],
			description: 'Turns the selected frame into a main component, or wraps the selection in one.',
			params: IDS_PARAMS,
			shortcut: 'Mod+Alt+K',
			enabled: (_ctx: unknown, params?: { ids?: string[] }) => controller.canCreateComponent(params?.ids),
			run: (_ctx: unknown, params: { ids?: string[] }) => outcome(controller.createComponent(params?.ids))
		},
		{
			...base,
			id: `${prefix}combineAsVariants`,
			label: 'Combine as Variants',
			keywords: ['component set', 'variant', 'variants'],
			description: 'Wraps the selected components in a component set.',
			params: IDS_PARAMS,
			enabled: (_ctx: unknown, params?: { ids?: string[] }) => controller.canCombineAsVariants(params?.ids),
			run: (_ctx: unknown, params: { ids?: string[] }) => outcome(controller.combineAsVariants(params?.ids))
		},
		{
			...base,
			id: `${prefix}createInstance`,
			label: 'Create Instance',
			keywords: ['instance', 'insert component', 'use component'],
			description: 'Places an instance of a component (or a component set’s default variant).',
			params: {
				type: 'object',
				properties: {
					componentId: { type: 'string', description: 'Component or component set id.' },
					parentId: { type: 'string', description: 'Frame to place it in (default: the canvas).' },
					x: { type: 'number', description: 'X in the parent’s space (default: next to the main).' },
					y: { type: 'number', description: 'Y in the parent’s space.' },
					properties: { type: 'object', description: 'Variant and component property values.', additionalProperties: true }
				},
				required: ['componentId']
			},
			enabled: (_ctx: unknown, params?: { componentId?: string; parentId?: string }) =>
				params?.componentId === undefined ? true : controller.canCreateInstance(params.componentId, params.parentId),
			run: (_ctx: unknown, params: { componentId: string; parentId?: string; x?: number; y?: number; properties?: Record<string, boolean | string> }) =>
				outcome(
					controller.createInstance(params.componentId, {
						...(params.parentId !== undefined ? { parentId: params.parentId } : {}),
						...(params.x !== undefined || params.y !== undefined ? { position: { x: params.x ?? 0, y: params.y ?? 0 } } : {}),
						...(params.properties ? { properties: params.properties } : {})
					})
				)
		},
		{
			...base,
			id: `${prefix}detachInstance`,
			label: 'Detach Instance',
			keywords: ['unlink', 'break instance'],
			description: 'Turns the selected instances into plain frames that keep their look.',
			params: IDS_PARAMS,
			shortcut: 'Mod+Alt+B',
			enabled: (_ctx: unknown, params?: { ids?: string[] }) => controller.canDetachInstance(params?.ids),
			run: (_ctx: unknown, params: { ids?: string[] }) => outcome(controller.detachInstance(params?.ids))
		},
		{
			...base,
			id: `${prefix}resetOverrides`,
			label: 'Reset All Changes',
			keywords: ['reset instance', 'reset overrides', 'revert'],
			description: 'Resets the overrides of an instance (or of a layer, or one override group) to its main.',
			params: {
				type: 'object',
				properties: {
					id: ID_PARAM,
					group: { type: 'string', description: 'One override group to reset, e.g. "data.label" or "shape.fill" (default: all).' }
				}
			},
			enabled: (_ctx: unknown, params?: { id?: string }) => controller.canResetOverrides(params?.id),
			run: (_ctx: unknown, params: { id?: string; group?: string }) => outcome(controller.resetOverrides(params?.id, params?.group))
		},
		{
			...base,
			id: `${prefix}pushOverrides`,
			label: 'Push Changes to Main Component',
			keywords: ['push overrides', 'update main component'],
			description: 'Copies the instance’s overrides to its main component and every other instance.',
			params: idParams,
			enabled: (_ctx: unknown, params?: { id?: string }) => controller.canPushOverrides(params?.id),
			run: (_ctx: unknown, params: { id?: string }) => outcome(controller.pushOverrides(params?.id))
		},
		{
			...base,
			id: `${prefix}goToMainComponent`,
			label: 'Go to Main Component',
			keywords: ['main component', 'find main', 'reveal'],
			description: 'Selects the main component of the selected instance.',
			params: idParams,
			enabled: (_ctx: unknown, params?: { id?: string }) => controller.canGoToMainComponent(params?.id),
			run: (_ctx: unknown, params: { id?: string }) => {
				const main = controller.goToMainComponent(params?.id);
				if (!main) throw new Error('The main component was not found.');
				return { id: main };
			}
		},
		{
			...base,
			id: `${prefix}swapInstance`,
			label: 'Swap Instance…',
			keywords: ['replace instance', 'swap component'],
			description: 'Makes the selected instances show another component, keeping matching overrides.',
			params: {
				type: 'object',
				properties: {
					componentId: { type: 'string', description: 'Component or component set to swap to.' },
					ids: IDS_PARAMS.properties!.ids
				},
				required: ['componentId']
			},
			enabled: (_ctx: unknown, params?: { componentId?: string; ids?: string[] }) => controller.canSwapInstance(params?.componentId, params?.ids),
			run: (_ctx: unknown, params: { componentId: string; ids?: string[] }) => outcome(controller.swapInstance(params.componentId, params?.ids))
		},
		{
			...base,
			id: `${prefix}setInstanceProperties`,
			label: 'Set Instance Properties…',
			keywords: ['variant', 'switch variant', 'component property', 'toggle'],
			description: 'Sets variant properties (switching variants) and component property values of the selected instances.',
			params: {
				type: 'object',
				properties: {
					properties: { type: 'object', description: 'Property name → value (variant value, boolean, text or component id).', additionalProperties: true },
					ids: IDS_PARAMS.properties!.ids
				},
				required: ['properties']
			},
			enabled: (_ctx: unknown, params?: { ids?: string[] }) => controller.canSetInstanceProperties(params?.ids),
			run: (_ctx: unknown, params: { properties: Record<string, unknown>; ids?: string[] }) =>
				outcome(controller.setInstanceProperties(params.properties, params?.ids))
		},
		{
			...base,
			id: `${prefix}restoreMainComponent`,
			label: 'Restore Main Component',
			keywords: ['missing main', 'recover component'],
			description: 'Turns an instance whose main was deleted back into the main component.',
			params: idParams,
			enabled: (_ctx: unknown, params?: { id?: string }) => controller.canRestoreMainComponent(params?.id),
			run: (_ctx: unknown, params: { id?: string }) => outcome(controller.restoreMainComponent(params?.id))
		},
		{
			...base,
			id: `${prefix}listComponents`,
			label: 'List Components',
			keywords: ['components', 'variants', 'assets'],
			description: 'Lists the components and component sets (with their variant options).',
			readOnly: true,
			run: () => controller.list()
		},
		{
			...base,
			id: `${prefix}inspectInstance`,
			label: 'Inspect Instance',
			keywords: ['instance', 'overrides', 'properties'],
			description: 'Describes an instance: its main, variant, property values and overrides.',
			params: idParams,
			readOnly: true,
			enabled: (_ctx: unknown, params?: { id?: string }) => (controller.inspect(params?.id) ? true : 'Select an instance.'),
			run: (_ctx: unknown, params: { id?: string }) => controller.inspect(params?.id) ?? null
		},
		...(hasVariantCommands(controller) ? variantCommands(controller, prefix, base) : [])
	];
}

// ---------------------------------------------------------------------------
// Spreadsheet table actions
// ---------------------------------------------------------------------------

/** Spreadsheet controller surface used by `createSpreadsheetCommands`. */
export interface SpreadsheetCommandTarget {
	selectedRange: unknown;
	getFilterState(): { enabled: boolean; rules: readonly unknown[] };
	toggleFilters(): void;
	clearFilters(): void;
	unhideAll(): void;
	mergeCells(): boolean;
	unmergeCells(): boolean;
	transposeRange(): boolean;
	/** Turns a style flag on for the selection, or off when all of it has it; null without a selection. */
	toggleRangeStyle(flag: 'bold' | 'italic' | 'underline' | 'strike' | 'wrap'): boolean | null;
	/** Removes every style and border from the selection; false without one. */
	clearRangeStyle(): boolean;
}

export interface SpreadsheetCommandOptions {
	/** Id prefix (default `spreadsheet.`). */
	prefix?: string;
	/** Scope (default `spreadsheet`). Pass `null` for global. */
	scope?: string | null;
}

/** Turns a controller's `false` (nothing changed) into a failure the palette and agents see. */
function orFail(changed: boolean, message: string): true {
	if (!changed) throw new Error(message);
	return true;
}

/**
 * Palette / agent commands for common spreadsheet table actions (no default shortcuts).
 * Merge, unmerge and transpose act on the user's selection; agents should use the
 * `merge_cells` / `unmerge_cells` / `transpose_range` tools, which take a range.
 */
export function createSpreadsheetCommands(
	controller: SpreadsheetCommandTarget,
	options: SpreadsheetCommandOptions = {}
): CommandSpec[] {
	const prefix = options.prefix ?? 'spreadsheet.';
	const scope = options.scope === null ? undefined : options.scope ?? 'spreadsheet';
	const hasRange = () => (controller.selectedRange ? true : 'Select a range first.');
	const base = { group: 'Table', ...(scope ? { scope } : {}) };
	return [
		{ ...base, id: `${prefix}toggleFilters`, label: 'Toggle Filters', keywords: ['filter'], run: () => controller.toggleFilters() },
		{
			...base,
			id: `${prefix}clearFilters`,
			label: 'Clear Filters',
			keywords: ['filter', 'reset'],
			enabled: () => (controller.getFilterState().rules.length > 0 ? true : 'No filters to clear.'),
			run: () => controller.clearFilters()
		},
		{ ...base, id: `${prefix}unhideAll`, label: 'Unhide All Rows and Columns', keywords: ['show', 'hidden'], run: () => controller.unhideAll() },
		{
			...base,
			id: `${prefix}mergeCells`,
			label: 'Merge Cells',
			keywords: ['combine'],
			enabled: hasRange,
			run: () =>
				orFail(controller.mergeCells(), 'Cannot merge the selection: it is a single cell, or it partly overlaps a merge or a spill range.')
		},
		{
			...base,
			id: `${prefix}unmergeCells`,
			label: 'Unmerge Cells',
			keywords: ['split'],
			enabled: hasRange,
			run: () => orFail(controller.unmergeCells(), 'There are no merged cells in the selection.')
		},
		{
			...base,
			id: `${prefix}transposeRange`,
			label: 'Transpose Range',
			keywords: ['rotate', 'swap rows columns'],
			enabled: hasRange,
			run: () =>
				orFail(controller.transposeRange(), 'Cannot transpose the selection: it is a single cell, or a merge or a spill range is in the way.')
		},
		...(
			[
				['toggleBold', 'Bold', 'bold', ['strong', 'weight', 'format']],
				['toggleItalic', 'Italic', 'italic', ['slant', 'format']],
				['toggleUnderline', 'Underline', 'underline', ['format']],
				['toggleWrap', 'Wrap Text', 'wrap', ['line break', 'format']]
			] as const
		).map(([id, label, flag, keywords]) => ({
			...base,
			group: 'Format',
			id: `${prefix}${id}`,
			label,
			keywords: [...keywords],
			enabled: hasRange,
			run: () => controller.toggleRangeStyle(flag)
		})),
		{
			...base,
			group: 'Format',
			id: `${prefix}clearFormatting`,
			label: 'Clear Formatting',
			keywords: ['style', 'reset', 'plain'],
			enabled: hasRange,
			run: () => orFail(controller.clearRangeStyle(), 'Select a range first.')
		}
	];
}
