import { withAnimationPlayback } from './playback.js';
import { ANIMATION_EASING_PRESETS } from '../animation/easing.js';
import type { AgentTool, AgentToolProvider } from '../tools/registry.js';
import type { JsonSchema } from '../tools/schema.js';
import { parseVectorSvg } from '../vector/svg.js';
import type { VectorNode } from '../vector/types.js';
import { compileMotionScene, compileMotionSceneAuthored, indexMotionNodes, motionClipLayout, motionBeatAt, motionBeatTime } from './compile.js';
import { describeMotionStretch, fitMotionScene, motionStretchEdit, MOTION_FIT_MODES } from './fit.js';
import { toLottie } from './lottie.js';
import { motionContactSheetSvg, motionPath } from './onion.js';
import { motionTextLayout } from './text.js';
import { fromFlairSvgMotion, fromFlairVectorEffect, type FlairImportResult } from './flair-import.js';
import { fromPptxAnimation, type PptxAnimationImport } from './pptx.js';
import type { AnimationEditorController } from './controller.js';
import { MOTION_EDIT_OPS, resolveMotionEditRefs, type MotionEdit, type MotionEditResult } from './edit.js';
import { motionIssueLine, namedWithSuggestion, type MotionIssue } from './issues.js';
import { MOTION_COMMAND_FIELDS } from './parse.js';
import { MOTION_COMMAND_TYPES, MOTION_DIRECTIONS, MOTION_ENTER_STYLES, MOTION_EXIT_STYLES, MOTION_IRIS_SHAPES, MOTION_REPEAT_MODES, MOTION_BLENDS, MOTION_SPLIT_ORIENTATIONS, motionFlairPrimitive, type MotionCommand, type MotionCommandType, type MotionScene } from './types.js';

export interface AnimationEditorToolProviderOptions {
	/** Provider id (unique per registry). Default `animation`. */
	id?: string;
	/** Tool-name prefix (`<namespace>__<name>`); defaults to the provider id, `''` for bare names. */
	namespace?: string;
	/** The animation cannot be edited: write tools are hidden and `get_animation` says why. A string is the reason. */
	readOnly?: boolean | string | (() => boolean | string);
	/** Turns SVG into PNG (e.g. `rasterizeSvg`), so `render_animation_frame` can return an image. */
	rasterize?: (svg: string, size: { width: number; height: number }) => Promise<{ data: string; mimeType: string }> | { data: string; mimeType: string };
	/**
	 * The agent playback surface its calls are acted out on (default `animation`, where `AnimationEditor` attaches).
	 * Set it when one registry holds several editors of this kind, each attached under its own surface id.
	 */
	playbackSurface?: string;
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const WRITE_IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;

const object = (properties: Record<string, JsonSchema>, required: string[] = [], description?: string): JsonSchema & { type: 'object' } => ({
	type: 'object' as const,
	...(description ? { description } : {}),
	properties,
	...(required.length ? { required } : {}),
	additionalProperties: false
});

const SHOT_ID = { type: 'string', minLength: 1, description: 'A shot id from get_animation (e.g. "intro").' } as const;
const NODE_IDS = { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, description: 'Node ids from get_animation\'s "elements" (a group animates as one).' } as const;
const MS = (what: string) => ({ type: 'number', minimum: 0, description: `${what} in milliseconds.` }) as const;
const FRACTION = (what: string) => ({ type: 'number', minimum: 0, maximum: 1, description: what }) as const;
const POINT = (what: string) => object({ x: { type: 'number', description: 'Document units.' }, y: { type: 'number', description: 'Document units.' } }, ['x', 'y'], what);
const EASE: JsonSchema = {
	description: `Easing: a preset (${ANIMATION_EASING_PRESETS.join(', ')}), { "type": "cubic-bezier", "x1", "y1", "x2", "y2" }, { "type": "spring", … } or { "type": "elastic", … }. The spring presets are Figma's: gentle, quick, bouncy, slow. A command with a spring and no "duration" lasts until the spring settles. Default: a cubic ease-out for entrances, cubic ease-in-out for moves.`,
	anyOf: [
		{ type: 'string', enum: [...ANIMATION_EASING_PRESETS] },
		object({ type: { const: 'cubic-bezier', description: 'Curve kind.' }, x1: { type: 'number', description: 'Out handle x (0–1).' }, y1: { type: 'number', description: 'Out handle y.' }, x2: { type: 'number', description: 'In handle x (0–1).' }, y2: { type: 'number', description: 'In handle y.' } }, ['type', 'x1', 'y1', 'x2', 'y2']),
		object(
			{
				type: { const: 'spring', description: 'A damped spring (may overshoot).' },
				stiffness: { type: 'number', exclusiveMinimum: 0, description: 'Stiffness (default 170; quick 300, bouncy 600).' },
				damping: { type: 'number', minimum: 0, description: 'Damping (default 26; lower bounces more).' },
				mass: { type: 'number', exclusiveMinimum: 0, description: 'Mass (default 1).' },
				velocity: { type: 'number', description: 'Starting speed, in changes per second (default 0).' }
			},
			['type']
		),
		object(
			{
				type: { const: 'elastic', description: 'A decaying wobble.' },
				amplitude: { type: 'number', minimum: 0, description: 'Overshoot factor (default 1).' },
				period: { type: 'number', exclusiveMinimum: 0, description: 'Wobble period as a fraction of the length (default 0.3).' },
				mode: { type: 'string', enum: ['out', 'in', 'in-out'], description: 'Where it wobbles (default out).' }
			},
			['type']
		)
	]
};

const BASE: Record<string, JsonSchema> = {
	targets: NODE_IDS,
	duration: MS('Length for each target (each type has a default; draw follows the path length)'),
	delay: MS('Wait before starting (default 0)'),
	stagger: MS('Start each further target this much later (default 0)'),
	with: { type: 'string', enum: ['after', 'previous'], description: '"after" (default) starts when the commands before it finish; "previous" starts together with the command before.' },
	ease: EASE,
	note: { type: 'string', description: 'Why this command is here, in a few words.' },
	split: { type: 'string', enum: ['letter', 'word', 'line'], description: 'For outlined text (a group of letter paths): animate it a letter, word or line at a time in reading order, staggered (default 40 ms a letter, 120 a word, 300 a line). get_text_layout shows the units.' },
	cascade: { type: 'string', enum: ['forward', 'backward', 'center', 'edges', 'random'], description: 'With split: the order units go in (default forward; random is the same every time).' },
	repeat: { type: 'integer', minimum: 1, maximum: 1000, description: 'Play it this many times (default 1); "duration" is one cycle. Not for enter or exit.' },
	repeatMode: { type: 'string', enum: [...MOTION_REPEAT_MODES], description: 'loop (default) restarts each cycle, mirror plays every other one backwards, offset carries on from where the last ended (rotate by 90 with repeat 4 makes a full turn).' },
	steps: { type: 'number', exclusiveMinimum: 0, maximum: 120, description: 'Stepped time: hold on a grid of this many frames per second (12 = "on twos"). Default: the scene\'s steps, else smooth.' }
};
const BLEND = (fallback: 'replace' | 'add'): JsonSchema => ({
	type: 'string',
	enum: [...MOTION_BLENDS],
	description: `"add" makes it a layer over the pose that stacks with other changes (a shake on a slide); "replace" makes it a change the next one takes over from (default ${fallback}).`
});
const DRAW_ORDER: Record<string, JsonSchema> = {
	order: { type: 'string', enum: ['together', 'sequence'], description: 'For drawing a group or several paths: together (default) or sequence (one stroke after another, each for a time in proportion to its length).' },
	pace: { type: 'string', enum: ['time', 'speed'], description: 'With together: time (default, every stroke takes the whole time) or speed (all at one speed, so short strokes take less).' },
	align: { type: 'string', enum: ['start', 'end'], description: 'With pace speed: start them together (default) or finish them together.' },
	sortBy: { type: 'string', enum: ['document', 'distance'], description: 'With sequence: stacking order (default) or distance from origin (a radial reveal).' },
	origin: object({ x: { type: 'number', description: 'Document units.' }, y: { type: 'number', description: 'Document units.' } }, ['x', 'y'], 'With sortBy distance: where strokes are drawn out from (default the target\'s centre).')
};
const command = (type: string, description: string, extra: Record<string, JsonSchema> = {}, required: string[] = []): JsonSchema =>
	object({ type: { const: type, description }, ...BASE, ...extra }, ['type', 'targets', ...required], description);

/**
 * Full JSON Schema of each command type: every field with its range, default and meaning, self-contained.
 * `describe_animation_command` returns these; the write tools carry the compact {@link MOTION_COMMAND_SCHEMA}.
 */
export const MOTION_COMMAND_TYPE_SCHEMAS: Readonly<Record<MotionCommandType, JsonSchema>> = {
	enter: command('enter', 'Brings hidden targets in; they are hidden before this shot.', { ...DRAW_ORDER,
		style: {
			type: 'string',
			enum: [...MOTION_ENTER_STYLES],
			description:
				'fade (default), pop (scales up past full size and settles), grow (from nothing), slide, draw (outline drawn on, then the fill fades in), zoom (settles from larger), rise (rises a short way, overshooting a touch), or a reveal through a clip over the target\'s box: wipe (behind a travelling edge), iris (from the centre outwards) or split (from a line through the middle). Reveals need a box with a width and a height (not a lone straight line).'
		},
		direction: { type: 'string', enum: [...MOTION_DIRECTIONS], description: 'For slide: direction of travel (default up). For wipe: the way the edge travels (default right, revealing from the left).' },
		distance: { type: 'number', description: 'For slide (default 40) and rise (default 20): document units.' },
		scale: { type: 'number', minimum: 0, description: 'For pop (default 0.5) and zoom (default 1.6): the starting scale (1 = rest size).' },
		shape: { type: 'string', enum: [...MOTION_IRIS_SHAPES], description: 'For iris: open through a circle (default; an ellipse on a box that is not square) or a box.' },
		orientation: { type: 'string', enum: [...MOTION_SPLIT_ORIENTATIONS], description: 'For split: horizontal (default) opens up and down from a horizontal line through the middle; vertical opens left and right.' }
	}),
	exit: command('exit', 'Takes targets out.', { ...DRAW_ORDER,
		style: { type: 'string', enum: [...MOTION_EXIT_STYLES], description: 'fade (default), shrink, slide, undraw, or wipe (hides behind a travelling edge through a clip over the target\'s box: a wipe in, reversed).' },
		direction: { type: 'string', enum: [...MOTION_DIRECTIONS], description: 'For slide: direction of travel (default down). For wipe: the way the edge travels (default right, hiding from the left).' },
		distance: { type: 'number', description: 'For slide: document units (default 40).' }
	}),
	draw: command('draw', 'Draws strokes on (or off) to a fraction of their length.', { ...DRAW_ORDER, comet: FRACTION('A travelling stroke this fraction of the length long: it runs along the path and off the end (leave out from and to).'), to: FRACTION('Fraction drawn at the end (default 1).'), from: FRACTION('Fraction drawn at the start (default: what is drawn now).') }),
	move: command('move', 'Moves targets by an offset or so their centre lands on a point.', { via: { type: 'array', items: POINT('A point the centre passes through.'), minItems: 1, maxItems: 64, description: 'Waypoints (document units) the centre passes through on the way to "to" or "by", smoothly (velocity carries through each) and without overshooting any. Default length 700 ms + 400 per waypoint.' }, pacing: { type: 'string', enum: ['even', 'equal'], description: 'With via: even (default) keeps the speed steady along the path; equal gives each stretch the same time.' }, times: { type: 'array', items: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1 }, minItems: 1, maxItems: 64, description: 'With via: when the centre passes each waypoint, as rising fractions of the duration (0–1), one per waypoint; overrides pacing. Recorded takes set it.' }, blend: BLEND('replace'), by: POINT('Offset in document units.'), to: POINT('Point (document coordinates) for the centre.') }),
	rotate: command('rotate', 'Turns targets about their centre (degrees, clockwise).', { blend: BLEND('replace'), by: { type: 'number', description: 'Degrees to turn by.' }, to: { type: 'number', description: 'Angle to turn to, in degrees from rest.' } }),
	scale: command('scale', 'Scales targets about their centre (1 = rest size).', { blend: BLEND('replace'), to: { description: 'A factor, or { x, y } factors.', anyOf: [{ type: 'number' }, POINT('Factors per axis.')] }, geometric: { type: 'boolean', description: 'Grow by a steady factor, which reads as an even zoom (default false).' } }, ['to']),
	fade: command('fade', 'Changes opacity.', { to: FRACTION('Opacity at the end (0–1).') }, ['to']),
	style: command('style', 'Blends solid fill / stroke colours (in OKLab) and stroke width. On a group it changes every path in it.', {
		fill: { type: 'string', description: 'CSS colour (hex, rgb(), rgba()).' },
		stroke: { type: 'string', description: 'CSS colour (hex, rgb(), rgba()).' },
		strokeWidth: { type: 'number', minimum: 0, description: 'Document units.' }
	}),
	play: object(
		{
			type: { const: 'play', description: 'Plays a clip (set_animation_clip) on the targets: its commands, with "$" standing for each target, timed as in a shot.' },
			targets: NODE_IDS,
			clip: { type: 'string', minLength: 1, description: 'The clip\'s name (get_animation lists them).' },
			speed: { type: 'number', minimum: 0.05, maximum: 20, description: 'Play it this many times as fast (default 1).' },
			delay: BASE.delay,
			stagger: BASE.stagger,
			with: BASE.with,
			note: BASE.note
		},
		['type', 'targets', 'clip'],
		'Plays a clip on the targets.'
	),
	match: command('match', 'Smart Animate: tweens a group into another group (usually hidden), part by part. Parts pair by name, then by id with the group ids taken out (card-a-title ↔ card-b-title), then by kind in order; each takes its partner\'s shape, paint and place. Unpaired parts fade out; parts of "into" with no partner do not appear (check_animation lists them).', { into: { type: 'string', minLength: 1, description: 'Id of the group to become.' } }, ['into']),
	morph: command('morph', 'Morphs each target into the shape (and paint) of another node, which usually stays hidden.', { into: { type: 'string', minLength: 1, description: 'Id of the node whose shape to take.' } }, ['into']),
	follow: command('follow', 'Moves targets along a path node, centre on the path.', {
		path: { type: 'string', minLength: 1, description: 'Id of a path node (it can be hidden).' },
		rotate: { type: 'boolean', description: 'Turn with the path (default false); moves and shakes made meanwhile turn with it too.' },
		from: FRACTION('Where to start along the path (default 0).'),
		to: FRACTION('Where to end along the path (default 1).')
	}, ['path']),
	pulse: command('pulse', 'Scales up and back to draw the eye.', { blend: BLEND('add'), amount: { type: 'number', description: 'Extra scale at the peak (default 0.15).' }, count: { type: 'integer', minimum: 1, description: 'Pulses (default 1).' } }),
	shake: command('shake', 'Shakes side to side (or up and down), settling.', { blend: BLEND('add'),
		amount: { type: 'number', description: 'Document units (default 8).' },
		count: { type: 'integer', minimum: 1, description: 'Shakes (default 3).' },
		axis: { type: 'string', enum: ['horizontal', 'vertical'], description: 'Default horizontal.' }
	}),
	teeter: command('teeter', 'Rocks about the centre either way, settling.', { blend: BLEND('add'), angle: { type: 'number', description: 'Degrees either way (default 8).' }, count: { type: 'integer', minimum: 1, description: 'Rocks (default 3).' } }),
	wave: command('wave', 'Bobs up and down without settling, like something floating (default 1000 ms).', { blend: BLEND('add'), amount: { type: 'number', description: 'Height in document units (default 6).' }, count: { type: 'integer', minimum: 1, description: 'Bobs (default 2).' } }),
	wiggle: command('wiggle', 'Wanders about its place as smooth seeded noise, easing out of and back to rest (default 1500 ms). The same seed always wanders the same way.', { blend: BLEND('add'),
		amount: { type: 'number', description: 'Up to about this far, in document units (default 6).' },
		frequency: { type: 'number', exclusiveMinimum: 0, description: 'Wanders per second, in Hz (default 3).' },
		octaves: { type: 'integer', minimum: 1, maximum: 8, description: 'Layers of finer detail (default 2).' },
		rotate: { type: 'number', description: 'Also turns about the centre by up to about this many degrees (default 0).' },
		seed: { type: 'integer', minimum: 0, description: 'Default: one picked from the target id, so each target wanders its own way.' }
	}),
	'color-pulse': command('color-pulse', 'Tints solid paint toward a colour and back (mixed in OKLab). On a group it tints every path in it.', {
		color: { type: 'string', description: 'The tint, a CSS colour (default "#f59e0b").' },
		paint: { type: 'string', enum: ['fill', 'stroke'], description: 'Which paint (default fill).' },
		count: { type: 'integer', minimum: 1, description: 'Pulses (default 1).' }
	}),
	effect: command('effect', 'Tweens a numeric parameter of a live path effect on the targets (twist angle, wiggle time, zig zag size, trim offset…).', {
		effect: { type: 'string', minLength: 1, description: 'Effect id from get_animation\'s element "effects".' },
		param: { type: 'string', minLength: 1, description: 'A numeric parameter of that effect (listed with it).' },
		to: { type: 'number', description: 'Value at the end.' }
	}, ['effect', 'param', 'to']),
	wait: object(
		{ type: { const: 'wait', description: 'Waits.' }, duration: MS('How long'), with: BASE.with, note: BASE.note },
		['type', 'duration'],
		'Waits before the next command.'
	)
};

/** JSON Schema of one command, each type its own strict branch (self-contained, for validating outside the tools). */
export const MOTION_COMMAND_SCHEMA: JsonSchema = {
	description: `A command (one of ${MOTION_COMMAND_TYPES.join(', ')}). Commands in a shot play one after another unless "with": "previous".`,
	oneOf: MOTION_COMMAND_TYPES.map((type) => MOTION_COMMAND_TYPE_SCHEMAS[type])
};

/** A reference to a shared shape in the tool's `$defs` (see `withDefs`). */
type DefName = 'point' | 'ease' | 'command' | 'camera' | 'shot';
const REF = (name: DefName, description?: string): JsonSchema => ({ $ref: `#/$defs/${name}`, ...(description ? { description } : {}) });

const firstSentence = (text: string) => /^.*?[.;](?=\s|$)/.exec(text)?.[0] ?? text;
const COMMAND_TYPE_LINES = MOTION_COMMAND_TYPES.map((type) => `${type}: ${firstSentence(MOTION_COMMAND_TYPE_SCHEMAS[type].description ?? '')}`);

/** Easing as the write tools carry it: the curve kinds in one object (the per-type schemas keep a strict branch for each). */
const EASE_COMPACT: JsonSchema = {
	description: 'Easing: a preset, or a curve { "type": "cubic-bezier", x1, y1, x2, y2 }, { "type": "spring", stiffness, damping, mass, velocity } (spring presets are Figma\'s; with no "duration" it lasts until it settles) or { "type": "elastic", amplitude, period, mode }. Default: ease-out for entrances, ease-in-out for moves.',
	anyOf: [
		{ type: 'string', enum: [...ANIMATION_EASING_PRESETS] },
		object(
			{
				type: { type: 'string', enum: ['cubic-bezier', 'spring', 'elastic'], description: 'Curve kind.' },
				x1: { type: 'number', description: 'cubic-bezier: out handle x (0–1).' },
				y1: { type: 'number', description: 'cubic-bezier: out handle y.' },
				x2: { type: 'number', description: 'cubic-bezier: in handle x (0–1).' },
				y2: { type: 'number', description: 'cubic-bezier: in handle y.' },
				stiffness: { type: 'number', exclusiveMinimum: 0, description: 'spring: default 170.' },
				damping: { type: 'number', minimum: 0, description: 'spring: default 26, lower bounces more.' },
				mass: { type: 'number', exclusiveMinimum: 0, description: 'spring: default 1.' },
				velocity: { type: 'number', description: 'spring: starting speed (default 0).' },
				amplitude: { type: 'number', minimum: 0, description: 'elastic: overshoot (default 1).' },
				period: { type: 'number', exclusiveMinimum: 0, description: 'elastic: fraction of the length (default 0.3).' },
				mode: { type: 'string', enum: ['out', 'in', 'in-out'], description: 'elastic: default out.' }
			},
			['type']
		)
	]
};

/**
 * The command shape the write tools carry: every field of every type listed once, so a tool
 * definition stays small. The per-type rules (which fields go with which type, ranges, required
 * fields) are checked when the edit is applied, with errors naming the shot, command and field;
 * `describe_animation_command` returns a type's full schema.
 */
const COMMAND: JsonSchema = object(
	{
		type: {
			type: 'string',
			enum: [...MOTION_COMMAND_TYPES],
			description: `${COMMAND_TYPE_LINES.join(' ')} The fields from blend on say which types take them; play takes no duration, ease, split, cascade, repeat or steps, and wait only duration, with and note. describe_animation_command gives a type's full schema.`
		},
		targets: { ...NODE_IDS, description: 'Node ids from get_animation\'s "elements" (a group animates as one; "$" in a clip). Required except for wait.' },
		duration: MS('Length for each target (each type has a default; draw follows the path length)'),
		delay: MS('Wait before starting (default 0)'),
		stagger: MS('Start each further target this much later (default 0)'),
		with: BASE.with,
		ease: REF('ease', 'Easing (default ease-out for entrances, ease-in-out for moves).'),
		note: BASE.note,
		split: { type: 'string', enum: ['letter', 'word', 'line'], description: 'Outlined text (a group of letter paths): animate a letter, word or line at a time, staggered. get_text_layout shows the units.' },
		cascade: { type: 'string', enum: ['forward', 'backward', 'center', 'edges', 'random'], description: 'With split: the order units go in (default forward).' },
		repeat: { type: 'integer', minimum: 1, maximum: 1000, description: 'Play it this many times (default 1); "duration" is one cycle. Not for enter or exit.' },
		repeatMode: { type: 'string', enum: [...MOTION_REPEAT_MODES], description: 'With repeat: loop (default), mirror (every other cycle backwards) or offset (carry on from where the last ended).' },
		steps: { type: 'number', exclusiveMinimum: 0, maximum: 120, description: 'Stepped time, frames per second to hold on (12 = "on twos"). Default: the scene\'s steps, else smooth.' },
		blend: { type: 'string', enum: [...MOTION_BLENDS], description: 'move, rotate, scale, emphasis: "replace" is a change the next takes over from (default for move, rotate, scale), "add" a layer over the pose (default for emphasis).' },
		style: { type: 'string', enum: [...new Set([...MOTION_ENTER_STYLES, ...MOTION_EXIT_STYLES])], description: `enter: ${MOTION_ENTER_STYLES.join(', ')} (default fade). exit: ${MOTION_EXIT_STYLES.join(', ')} (default fade).` },
		direction: { type: 'string', enum: [...MOTION_DIRECTIONS], description: 'enter / exit slide or wipe: the way it travels (default up for enter slide, down for exit slide, right for wipe).' },
		distance: { type: 'number', description: 'enter / exit slide (default 40), enter rise (default 20): document units.' },
		scale: { type: 'number', minimum: 0, description: 'enter pop (default 0.5) or zoom (default 1.6): the starting scale.' },
		shape: { type: 'string', enum: [...MOTION_IRIS_SHAPES], description: 'enter iris: open through a circle (default) or a box.' },
		orientation: { type: 'string', enum: [...MOTION_SPLIT_ORIENTATIONS], description: 'enter split: the line it opens from (default horizontal).' },
		order: { type: 'string', enum: ['together', 'sequence'], description: 'draw, enter draw, exit undraw on several strokes: together (default) or sequence (one after another).' },
		pace: { type: 'string', enum: ['time', 'speed'], description: 'With order together: every stroke takes the whole time (default) or all go at one speed.' },
		align: { type: 'string', enum: ['start', 'end'], description: 'With pace speed: start together (default) or finish together.' },
		sortBy: { type: 'string', enum: ['document', 'distance'], description: 'With order sequence: stacking order (default) or distance from origin.' },
		origin: REF('point', 'With sortBy distance: where strokes are drawn out from (default the target\'s centre).'),
		from: FRACTION('draw: fraction drawn at the start (default: what is drawn now). follow: where to start along the path (default 0).'),
		to: { anyOf: [{ type: 'number' }, REF('point')], description: 'move: point for the centre. rotate: angle in degrees. scale: factor or { x, y } factors (required). fade: opacity 0–1 (required). draw: fraction drawn (default 1). follow: where to end on the path (default 1). effect: the value (required).' },
		by: { anyOf: [{ type: 'number' }, REF('point')], description: 'move: offset { x, y } in document units. rotate: degrees to turn by.' },
		comet: FRACTION('draw: a travelling stroke this fraction of the length long (leave out from and to).'),
		via: { type: 'array', items: REF('point'), minItems: 1, maxItems: 64, description: 'move: waypoints the centre passes through smoothly on the way to "to" or "by".' },
		pacing: { type: 'string', enum: ['even', 'equal'], description: 'move with via: steady speed (even, default) or the same time per stretch (equal).' },
		times: { type: 'array', items: { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1 }, description: 'move with via: rising fractions of the duration (0–1) at which each waypoint is passed; overrides pacing.' },
		geometric: { type: 'boolean', description: 'scale: grow by a steady factor, an even zoom (default false).' },
		fill: { type: 'string', description: 'style: fill colour, CSS (hex, rgb(), rgba()).' },
		stroke: { type: 'string', description: 'style: stroke colour, CSS.' },
		strokeWidth: { type: 'number', minimum: 0, description: 'style: stroke width, document units.' },
		clip: { type: 'string', minLength: 1, description: 'play: the clip\'s name (required).' },
		speed: { type: 'number', minimum: 0.05, maximum: 20, description: 'play: this many times as fast (default 1).' },
		into: { type: 'string', minLength: 1, description: 'match: id of the group to become. morph: id of the node whose shape to take (required).' },
		path: { type: 'string', minLength: 1, description: 'follow: id of a path node (required; it can be hidden).' },
		rotate: { type: ['boolean', 'number'], description: 'follow: turn with the path (boolean, default false). wiggle: also turn by up to this many degrees (default 0).' },
		amount: { type: 'number', description: 'pulse: extra scale at the peak (default 0.15). shake (8), wave (6), wiggle (6): document units.' },
		count: { type: 'integer', minimum: 1, description: 'pulse, shake, teeter, wave, color-pulse: how many times.' },
		axis: { type: 'string', enum: ['horizontal', 'vertical'], description: 'shake: default horizontal.' },
		angle: { type: 'number', description: 'teeter: degrees either way (default 8).' },
		frequency: { type: 'number', exclusiveMinimum: 0, description: 'wiggle: wanders per second, Hz (default 3).' },
		octaves: { type: 'integer', minimum: 1, maximum: 8, description: 'wiggle: layers of finer detail (default 2).' },
		seed: { type: 'integer', minimum: 0, description: 'wiggle: noise seed (default: from the target id).' },
		color: { type: 'string', description: 'color-pulse: the tint, a CSS colour (default "#f59e0b").' },
		paint: { type: 'string', enum: ['fill', 'stroke'], description: 'color-pulse: which paint (default fill).' },
		effect: { type: 'string', minLength: 1, description: 'effect: effect id from get_animation\'s element "effects" (required).' },
		param: { type: 'string', minLength: 1, description: 'effect: a numeric parameter of that effect (required).' }
	},
	['type'],
	'A command. Commands in a shot play one after another unless "with": "previous".'
);

const GEOMETRIC_CAMERA: JsonSchema = { type: 'boolean', description: 'Zoom at a steady rate, so a big zoom does not rush at the start (default false).' };
const CAMERA: JsonSchema = {
	description: 'Where the camera looks: a rectangle { x, y, width, height } in document units, or { frame: "<node id>", padding } to frame a node (fitted to the artwork\'s shape). It eases there over "ms" (default 1000); the first shot cuts.',
	anyOf: [
		object({ x: { type: 'number', description: 'Left.' }, y: { type: 'number', description: 'Top.' }, width: { type: 'number', exclusiveMinimum: 0, description: 'Width.' }, height: { type: 'number', exclusiveMinimum: 0, description: 'Height.' }, ease: REF('ease'), ms: MS('Camera move length'), geometric: GEOMETRIC_CAMERA }, ['x', 'y', 'width', 'height']),
		object({ frame: { type: 'string', minLength: 1, description: 'Node id to frame.' }, padding: { type: 'number', description: 'Margin around it (default 24).' }, ease: REF('ease'), ms: MS('Camera move length'), geometric: GEOMETRIC_CAMERA }, ['frame'])
	]
};

const SHOT_FIELDS: Record<string, JsonSchema> = {
	label: { type: 'string', description: 'What happens, in a few words.' },
	camera: REF('camera'),
	run: { type: 'array', items: REF('command'), description: 'Commands, in order.' },
	hold: MS('Hold after the commands (default 600)'),
	speed: { type: 'number', minimum: 0.05, maximum: 20, description: 'Play the whole shot this many times as fast (default 1; 0.5 is half speed). fit_animation sets it.' },
	at: object(
		{ beat: { type: 'number', minimum: 0, description: 'Beat number on the scene\'s beat grid, from 0 (2.5 is the "and" of beat 3).' }, word: { type: 'integer', minimum: 0, description: 'Index of a narration word, from 0.' }, ms: { type: 'number', minimum: 0, description: 'A time in ms.' } },
		[],
		'Start this shot on a cue (give one of beat, word or ms); the shot before holds until then. get_timing_grid lists beats and words.'
	)
};
const SHOT: JsonSchema = object({ id: { type: 'string', pattern: '^[A-Za-z0-9_][\\w.-]*$', description: 'Unique shot id, e.g. "intro".' }, ...SHOT_FIELDS }, ['id', 'run'], 'A shot.');
const CONTROL: JsonSchema = object(
	{
		name: { type: 'string', pattern: '^[A-Za-z_]\\w*$', description: 'Identifier, e.g. "accent".' },
		type: { const: 'color', description: 'Controls are colours.' },
		default: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'A #rrggbb colour the scene uses; the control stands for every use of it.' },
		label: { type: 'string', description: 'Label in a controls panel.' }
	},
	['name', 'type', 'default'],
	'A colour parameter of the Flair effect made from the scene.'
);
const PRESET: JsonSchema = object({ name: { type: 'string', minLength: 1, description: 'Preset name.' }, values: { type: 'object', additionalProperties: { type: 'string' }, description: 'Control name → colour.' } }, ['name', 'values'], 'Named control values.');

/** Shapes the tools share, carried once per tool as `$defs` (see `withDefs`). */
const DEFS: Record<DefName, JsonSchema> = {
	point: POINT('A point (or offset) in document units.'),
	ease: EASE_COMPACT,
	command: COMMAND,
	camera: CAMERA,
	shot: SHOT
};

/** Adds the `$defs` a tool's input schema refers to, directly or through other defs. */
function withDefs<T extends JsonSchema>(schema: T): T {
	const used = new Set<DefName>();
	const visit = (value: unknown) => {
		for (const [, name] of JSON.stringify(value).matchAll(/"#\/\$defs\/(\w+)"/g)) {
			if (used.has(name as DefName)) continue;
			used.add(name as DefName);
			visit(DEFS[name as DefName]);
		}
	};
	visit(schema);
	if (!used.size) return schema;
	return { ...schema, $defs: Object.fromEntries((Object.keys(DEFS) as DefName[]).filter((n) => used.has(n)).map((n) => [n, DEFS[n]])) };
}

const SETTINGS: Record<string, JsonSchema> = {
	name: { type: 'string', minLength: 1, description: 'Short name, e.g. "logo-reveal".' },
	description: { type: ['string', 'null'], description: 'What it shows; null clears.' },
	loop: { type: 'string', enum: ['none', 'loop', 'ping-pong'], description: 'Playback past the end (default none).' },
	trigger: {
		anyOf: [{ type: 'string', enum: ['click', 'hover', 'press', 'scroll'] }, { type: 'null' }],
		description: 'Play in answer to the viewer when exported to Flair: click (nothing plays until a click; each click plays the next shot, then the first again), hover or press (plays while the pointer is over or down, rewinds when it leaves), scroll (scrubs as it scrolls past). null plays on its own (default). The editor previews it played through.'
	},
	fps: { type: 'number', minimum: 1, maximum: 120, description: 'Sampling rate for exports (default 30).' },
	steps: { anyOf: [{ type: 'number', exclusiveMinimum: 0, maximum: 120 }, { type: 'null' }], description: 'Stepped time for every command without its own: changes hold on a grid of this many frames per second (12 = "on twos" at 24 fps) for a hand-drawn look; null makes it smooth again (default).' },
	motionBlur: {
		anyOf: [object({ shutter: { type: 'number', exclusiveMinimum: 0, maximum: 720, description: 'Shutter angle in degrees of a frame (default 180; 360 is a whole frame, more blur).' }, samples: { type: 'integer', minimum: 2, maximum: 32, description: 'Most moments a frame averages (default 8).' } }), { type: 'null' }],
		description: 'Motion blur on the stage and in rendered frames (not exported to Flair or Lottie); null turns it off.'
	},
	beat: {
		anyOf: [
			object({ bpm: { type: 'number', minimum: 1, maximum: 1000, description: 'Beats a minute.' }, offset: { type: 'number', description: 'When beat 0 falls, ms (default 0).' }, meter: { type: 'integer', minimum: 1, description: 'Beats a bar (default 4).' } }, ['bpm']),
			{ type: 'null' }
		],
		description: 'A beat grid (music or a voiceover\'s rhythm) that shots can be cued to with "at": { "beat": n }; null clears.'
	},
	narration: {
		anyOf: [
			object({ words: { type: 'array', items: object({ text: { type: 'string', description: 'The word.' }, start: { type: 'number', minimum: 0, description: 'When it is said, ms.' }, end: { type: 'number', minimum: 0, description: 'When it ends, ms.' } }, ['text', 'start']), description: 'Words in time order, from a TTS or speech-to-text word timing.' } }, ['words']),
			{ type: 'null' }
		],
		description: 'A voiceover\'s word timings that shots can be cued to with "at": { "word": index }; null clears.'
	},
	target: { anyOf: [{ type: 'array', items: { type: 'number', minimum: 0 }, minItems: 2, maxItems: 2 }, { type: 'null' }], description: 'Wanted length [min, max] in seconds; null clears.' }
};

/** JSON Schema of one `edit_animation` op. */
const EDIT_OP: JsonSchema = {
	description: `One edit (${MOTION_EDIT_OPS.filter((o) => o !== 'replace_scene' && o !== 'set_artwork').join(', ')}), shaped like the tool of the same name with an "op" field.`,
	oneOf: [
		object({ op: { const: 'set_settings', description: 'Like set_animation_settings.' }, ...SETTINGS }, ['op']),
		object({ op: { const: 'insert_shots', description: 'Like insert_shots.' }, shots: { type: 'array', items: REF('shot'), minItems: 1, description: 'Shots to add.' }, at: { type: 'integer', minimum: 0, description: 'Position (default: the end).' } }, ['op', 'shots']),
		object({ op: { const: 'update_shot', description: 'Like update_shot.' }, shot: SHOT_ID, set: object({ id: SHOT.properties!.id, ...SHOT_FIELDS }, [], 'Fields to replace.'), remove: { type: 'array', items: { type: 'string', enum: ['label', 'camera', 'hold', 'speed', 'at'] }, description: 'Fields to clear.' } }, ['op', 'shot']),
		object({ op: { const: 'delete_shots', description: 'Like delete_shots.' }, shots: { type: 'array', items: SHOT_ID, minItems: 1, description: 'Shot ids.' } }, ['op', 'shots']),
		object({ op: { const: 'move_shot', description: 'Like move_shot.' }, shot: SHOT_ID, to: { type: 'integer', minimum: 0, description: 'New position (0 = first).' } }, ['op', 'shot', 'to']),
		object({ op: { const: 'add_commands', description: 'Like add_commands.' }, shot: SHOT_ID, commands: { type: 'array', items: REF('command'), minItems: 1, description: 'Commands to add.' }, at: { type: 'integer', minimum: 0, description: 'Index in the shot\'s run (default: the end).' } }, ['op', 'shot', 'commands']),
		object({ op: { const: 'update_command', description: 'Like update_command.' }, shot: SHOT_ID, command: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'string', pattern: '^\\$(\\d+|last)[.\\[]' }], description: 'Index in the shot\'s run, or a reference to an earlier op\'s outcome such as "$0.indexes[0]".' }, set: { type: 'object', description: 'Command fields to replace.' }, remove: { type: 'array', items: { type: 'string' }, description: 'Command fields to clear.' } }, ['op', 'shot', 'command']),
		object({ op: { const: 'move_command', description: 'Like move_command.' }, shot: SHOT_ID, command: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'string', pattern: '^\\$(\\d+|last)[.\\[]' }], description: 'Index in the shot\'s run, or a reference to an earlier op\'s outcome such as "$0.indexes[0]".' }, to: { type: 'integer', minimum: 0, description: 'New index in the run (0 = first).' } }, ['op', 'shot', 'command', 'to']),
		object({ op: { const: 'delete_commands', description: 'Like delete_commands.' }, shot: SHOT_ID, commands: { type: 'array', items: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'string', pattern: '^\\$(\\d+|last)[.\\[]' }], description: 'An index, or a reference to an earlier op\'s outcome such as "$0.indexes[0]".' }, minItems: 1, description: 'Indexes in the shot\'s run.' } }, ['op', 'shot', 'commands']),
		object({ op: { const: 'set_controls', description: 'Like set_controls.' }, controls: { type: 'array', items: CONTROL, description: 'Controls (empty clears).' }, presets: { type: 'array', items: PRESET, description: 'Presets (empty clears).' } }, ['op', 'controls']),
		object(
			{
				op: { const: 'set_stretch', description: 'Like set_animation_stretch / clear_animation_stretch, in authored times.' },
				stretch: {
					anyOf: [
						object({ start: MS('Where the protected intro ends, in the scene as authored,'), end: MS('Where the protected outro starts, in the scene as authored (at or after start),'), duration: { type: 'number', exclusiveMinimum: 0, description: 'The length to play at, in milliseconds (default: as authored).' } }, ['start', 'end']),
						{ type: 'null' }
					],
					description: 'The elastic stretch, or null to clear it.'
				}
			},
			['op', 'stretch']
		)
	]
};

function describeElement(node: VectorNode, ancestors: string[]) {
	const effects = (node.effects ?? []).map((e) => ({
		id: e.id,
		type: e.type,
		numericParams: Object.fromEntries(Object.entries(e.params as unknown as Record<string, unknown>).filter(([, v]) => typeof v === 'number'))
	}));
	return {
		id: node.id,
		type: node.type,
		...(node.name ? { name: node.name } : {}),
		...(ancestors.length ? { parent: ancestors[ancestors.length - 1] } : {}),
		...(node.visible === false ? { hidden: true } : {}),
		...(node.type === 'path' && typeof node.fill === 'string' ? { fill: node.fill } : {}),
		...(node.type === 'path' && typeof node.stroke === 'string' ? { stroke: node.stroke } : {}),
		...(node.type === 'group' ? { children: node.children.map((c) => c.id) } : {}),
		...(effects.length ? { effects } : {})
	};
}

const round = (n: number) => Math.round(n * 10) / 10;

/** The elements of a scene's artwork, as agents see them. */
export function describeMotionElements(scene: MotionScene) {
	return [...indexMotionNodes(scene.artwork.nodes).values()].map((e) => ({
		...describeElement(e.node, e.ancestors),
		...(e.bounds ? { bounds: { x: round(e.bounds.x), y: round(e.bounds.y), width: round(e.bounds.width), height: round(e.bounds.height) } } : {})
	}));
}

/** A scene's shots with their timing, as agents see them. */
export function describeMotionShots(scene: MotionScene) {
	const timeline = compileMotionScene(scene);
	return scene.shots.map((shot, i) => {
		const t = timeline.shots[i];
		return {
			id: shot.id,
			...(shot.label ? { label: shot.label } : {}),
			start: t.start,
			end: t.end,
			...(shot.camera ? { camera: shot.camera } : {}),
			...(shot.hold !== undefined ? { hold: shot.hold } : {}),
			...(t.cue !== undefined ? { cue: Math.round(t.cue) } : {}),
			...(t.missedBy !== undefined ? { missedBy: Math.round(t.missedBy) } : {}),
			commands: shot.run.map((c, index) => {
				const ct = timeline.commands.find((x) => x.shotIndex === i && x.command === index)!;
				const primitive = motionFlairPrimitive(c);
				return { index, ...c, start: ct.start, end: ct.end, ...(primitive ? { flairPrimitive: primitive } : {}) };
			})
		};
	});
}

const issueSummary = (issues: readonly MotionIssue[]) => ({
	errors: issues.filter((i) => i.severity === 'error').length,
	warnings: issues.filter((i) => i.severity === 'warning').length,
	notes: issues.filter((i) => i.severity === 'note').length,
	lines: issues.map((i) => `${i.severity}: ${motionIssueLine(i)}`)
});

/**
 * Agent tools for an `AnimationEditorController`: read the scene (artwork elements, shots with
 * their timing, issues), render a frame, export to Flair, and change it a step at a time. Every
 * write is checked first (unknown ids with "did you mean", malformed commands), applies as one
 * undo step, and returns the resulting timing and any new issues. Write tools are hidden while
 * the animation is read-only.
 */
export function createAnimationEditorToolProvider(controller: AnimationEditorController, options: AnimationEditorToolProviderOptions = {}): AgentToolProvider {
	const readOnlyReason = (): string | null => {
		const r = typeof options.readOnly === 'function' ? options.readOnly() : options.readOnly;
		if (r) return typeof r === 'string' ? r : 'This animation is read-only.';
		return controller.readOnlyReason();
	};
	const scene = () => controller.getScene();
	const outcome = (result: MotionEditResult, extra: Record<string, unknown> = {}) => {
		if (!result.ok) throw new Error(result.error);
		const timeline = compileMotionScene(result.scene);
		return {
			...extra,
			duration: timeline.duration,
			shots: timeline.shots.map((s) => ({ id: s.id, start: s.start, end: s.end })),
			issues: issueSummary(result.issues),
			...(result.hints.length ? { hints: result.hints } : {})
		};
	};
	const apply = (edits: MotionEdit | MotionEdit[], label: string, extra?: (s: MotionScene) => Record<string, unknown>) => {
		const result = controller.apply(edits, label);
		return outcome(result, result.ok && extra ? extra(result.scene) : {});
	};

	const getAnimation: AgentTool = {
		name: 'get_animation',
		title: 'Read the animation',
		description:
			'Returns the vector animation: its name, artwork size, length (ms), loop mode, the artwork\'s elements (id, type, name, parent, bounds, solid paints, live effects with their numeric parameters), every shot with its commands and their start/end times (and, where Flair has one, the Flair motion primitive a command plays as "flairPrimitive", e.g. "entrance.pop"), Flair controls, and a summary of issues. Use the ids it returns with the write tools.',
		inputSchema: object({ includeElements: { type: 'boolean', description: 'Include the artwork\'s elements (default true).' } }),
		annotations: { title: 'Read the animation', ...READ },
		handler: ({ includeElements = true }) => {
			const s = scene();
			const reason = readOnlyReason();
			return {
				name: s.name,
				...(s.description ? { description: s.description } : {}),
				artwork: { width: s.artwork.width, height: s.artwork.height },
				duration: compileMotionScene(s).duration,
				loop: s.loop ?? 'none',
				...(s.trigger ? { trigger: s.trigger } : {}),
				...(s.target ? { target: s.target } : {}),
				...(s.stretch ? { stretch: describeMotionStretch(s) } : {}),
				...(includeElements ? { elements: describeMotionElements(s) } : {}),
				shots: describeMotionShots(s),
				...(s.clips ? { clips: Object.fromEntries(Object.entries(s.clips).map(([name, c]) => [name, { ...(c.description ? { description: c.description } : {}), commands: c.run.length, length: Math.round(motionClipLayout(s, name, '$').length) }])) } : {}),
				...(s.drivers ? { drivers: s.drivers } : {}),
				...(s.motionBlur ? { motionBlur: s.motionBlur } : {}),
				...(s.controls ? { controls: s.controls } : {}),
				...(s.presets ? { presets: s.presets } : {}),
				issues: issueSummary(controller.getState().issues),
				...(reason ? { readOnly: reason } : {})
			};
		}
	};

	const describeCommand: AgentTool = {
		name: 'describe_animation_command',
		title: 'Describe command types',
		description:
			'Returns the full JSON Schema of each given command type: every field it takes with its type, range, default and meaning, and which are required. The write tools list every field once in short; call this before writing a type you have not used yet or when a write rejects a field. Returns { commands: [{ type, schema }] }.',
		inputSchema: object(
			{ types: { type: 'array', items: { type: 'string', enum: [...MOTION_COMMAND_TYPES] }, minItems: 1, uniqueItems: true, description: `Command types, e.g. ["enter", "move"] (any of ${MOTION_COMMAND_TYPES.join(', ')}).` } },
			['types']
		),
		annotations: { title: 'Describe command types', ...READ },
		handler: ({ types }) => {
			for (const type of types as string[])
				if (!(MOTION_COMMAND_TYPES as readonly string[]).includes(type)) throw new Error(`There is no command type ${namedWithSuggestion(type, MOTION_COMMAND_TYPES)}; use one of ${MOTION_COMMAND_TYPES.join(', ')}.`);
			return { commands: (types as MotionCommandType[]).map((type) => ({ type, schema: MOTION_COMMAND_TYPE_SCHEMAS[type] })) };
		}
	};

	const getShot: AgentTool = {
		name: 'get_shot',
		title: 'Read one shot',
		description: 'Returns one shot as stored (id, label, camera, run, hold) with its start/end and each command\'s start/end in ms.',
		inputSchema: object({ shot: SHOT_ID }, ['shot']),
		annotations: { title: 'Read one shot', ...READ },
		handler: ({ shot }) => {
			const found = describeMotionShots(scene()).find((s) => s.id === shot);
			if (!found) throw new Error(`There is no shot "${shot}"; the shots are ${scene().shots.map((s) => `"${s.id}"`).join(', ') || 'none yet'}.`);
			return found;
		}
	};

	const findElements: AgentTool = {
		name: 'find_animation_elements',
		title: 'Find artwork elements',
		description: 'Finds artwork elements whose id or name contains the text (case-insensitive). Returns their id, type, name, parent, bounds, paints and live effects.',
		inputSchema: object({ query: { type: 'string', minLength: 1, description: 'Text to look for in ids and names.' }, limit: { type: 'integer', minimum: 1, maximum: 200, description: 'Most results (default 20).' } }, ['query']),
		annotations: { title: 'Find artwork elements', ...READ },
		handler: ({ query, limit = 20 }) => {
			const q = String(query).toLowerCase();
			const all = describeMotionElements(scene());
			const elements = all.filter((e) => e.id.toLowerCase().includes(q) || ('name' in e && String(e.name).toLowerCase().includes(q)));
			return { elements: elements.slice(0, limit), total: elements.length };
		}
	};

	const checkAnimation: AgentTool = {
		name: 'check_animation',
		title: 'Check the animation',
		description:
			'Lists the animation\'s problems: each with a stable code (unknown-target, overlap, out-of-frame, too-fast, enter-visible…), severity (error / warning / note), the shot and command index it is in, the node ids it is about, measured vs needed values, and a message saying how to fix it.',
		inputSchema: object({}),
		annotations: { title: 'Check the animation', ...READ },
		handler: () => {
			const issues = controller.getState().issues;
			return { ...issueSummary(issues), issues };
		}
	};

	const renderFrame: AgentTool = {
		name: 'render_animation_frame',
		title: 'Render a frame',
		description:
			'Draws the animation at one moment (or, with times, several moments as one labelled contact sheet) without changing it, to check it: standalone SVG by default, or a PNG image (format "png") when the host can rasterize. Give a time in ms, or a shot and where in it.',
		inputSchema: object({
			time: MS('Time from the start'),
			shot: { ...SHOT_ID, description: 'Render a moment of this shot instead of "time".' },
			at: { type: 'string', enum: ['start', 'middle', 'end'], description: 'With shot: which moment (default end: everything drawn, before the next shot).' },
			format: { type: 'string', enum: ['svg', 'png'], description: 'svg (default) or png (only when the host supports it).' },
			onion_skin: object(
				{
					before: { type: 'integer', minimum: 0, maximum: 12, description: 'Ghost frames before the moment (default 2).' },
					after: { type: 'integer', minimum: 0, maximum: 12, description: 'Ghost frames after it (default 0).' },
					spacing: { anyOf: [{ type: 'number', exclusiveMinimum: 0 }, { type: 'string', enum: ['commands'] }], description: 'Ms between ghosts (default 83, every other frame at 24 fps), or "commands" for the moments commands start and end.' }
				},
				[],
				'Draw faded frames either side of the moment, to see motion in one picture.'
			),
			times: { type: 'array', items: { type: 'number', minimum: 0 }, minItems: 2, maxItems: 16, description: 'Several moments (ms) to draw as one contact sheet, each labelled with its time and shot, instead of one frame. Overrides time and shot.' },
			columns: { type: 'integer', minimum: 1, maximum: 8, description: 'With times: frames a row (default about square).' },
			motion_paths: { anyOf: [{ type: 'boolean' }, { type: 'array', items: { type: 'string', minLength: 1 } }], description: 'Draw where nodes travel (dashed, with a dot where each change starts or ends): true for every node whose place changes, or a list of ids.' }
		}),
		annotations: { title: 'Render a frame', ...READ },
		handler: async ({ time, shot, at = 'end', format = 'svg', onion_skin, motion_paths, times, columns }) => {
			const s = scene();
			let t = time ?? controller.getState().time;
			if (shot !== undefined) {
				const timing = compileMotionScene(s).shots.find((x) => x.id === shot);
				if (!timing) throw new Error(`There is no shot "${shot}"; the shots are ${s.shots.map((x) => `"${x.id}"`).join(', ') || 'none yet'}.`);
				t = at === 'start' ? timing.start : at === 'middle' ? (timing.commandsStart + timing.commandsEnd) / 2 : Math.max(timing.start, timing.end - 1);
			}
			if (Array.isArray(motion_paths)) {
				const known = new Set(describeMotionElements(s).map((e) => e.id));
				for (const id of motion_paths) if (!known.has(id)) throw new Error(`There is no element ${namedWithSuggestion(id, known)} to draw a motion path for.`);
			}
			const overlays = { ...(onion_skin ? { onionSkin: onion_skin } : {}), ...(motion_paths ? { motionPaths: motion_paths } : {}) };
			if (times) {
				const sheet = motionContactSheetSvg(s, times, { pretty: false, ...overlays, ...(columns ? { columns } : {}) });
				if (format === 'png') {
					if (!options.rasterize) throw new Error('This host cannot make PNG images; call render_animation_frame with format "svg".');
					const size = /width="(\d+)" height="(\d+)"/.exec(sheet)!;
					const image = await options.rasterize(sheet, { width: Number(size[1]), height: Number(size[2]) });
					return { content: [{ type: 'image', data: image.data, mimeType: image.mimeType }] };
				}
				return { times, svg: sheet };
			}
			const svg = await controller.toSvgExact(t, { pretty: false, ...overlays });
			if (format === 'png') {
				if (!options.rasterize) throw new Error('This host cannot make PNG images; call render_animation_frame with format "svg".');
				const image = await options.rasterize(svg, { width: s.artwork.width, height: s.artwork.height });
				return { content: [{ type: 'image', data: image.data, mimeType: image.mimeType }] };
			}
			return { time: t, svg };
		}
	};

	const CURVES_DESCRIPTION =
		'Write cubic-bezier easings (ease, ease-in, ease-out, ease-in-out, back eases, custom curves) as one change with ease: [x1, y1, x2, y2] (default true). Needs Flair 0.36 or later; false samples them into linear steps for older Flair.';
	const FLAIR_DESCRIPTION =
		'The Flair version to export for (default 0.39): springs and stepped time need 0.39, behaviours 0.38, cubic-bezier curves 0.36; older versions get those sampled into linear steps.';
	const BEHAVIORS_DESCRIPTION =
		'Write pulses, shakes, teeters, waves, wiggles and colour pulses as one change with a Flair behavior, so they play exactly (default true; needs Flair 0.38 or later). False samples them into linear steps for older Flair.';

	const getTimingGrid: AgentTool = {
		name: 'get_timing_grid',
		title: 'Read the beat grid and narration',
		description:
			'Returns the beats (number, time in ms, bar and beat in the bar) and narration words (index, text, start, end) between two times, to cue shots to with "at". Also says which shot plays at each. Without a beat grid or narration, that part is empty and says how to add one.',
		inputSchema: object({
			from: { type: 'number', minimum: 0, description: 'From this time, ms (default 0).' },
			to: { type: 'number', minimum: 0, description: 'Up to this time, ms (default: the end of the animation, or of the narration if later).' },
			limit: { type: 'integer', minimum: 1, maximum: 1000, description: 'At most this many beats and words each (default 200).' }
		}),
		annotations: { title: 'Read the beat grid and narration', ...READ },
		handler: ({ from = 0, to, limit = 200 }) => {
			const s = scene();
			const timeline = compileMotionScene(s);
			const words = s.narration?.words ?? [];
			const end = to ?? Math.max(timeline.duration, words.length ? (words[words.length - 1].end ?? words[words.length - 1].start) : 0);
			const shotAt = (ms: number) => timeline.shots.find((x) => ms >= x.start && ms < x.end)?.id;
			const beats: { beat: number; ms: number; bar: number; beatInBar: number; shot?: string }[] = [];
			if (s.beat && s.beat.bpm > 0) {
				const first = Math.max(0, Math.ceil(motionBeatAt(s.beat, from).beat - 1e-9));
				for (let b = first; beats.length < limit; b++) {
					const ms = motionBeatTime(s.beat, b);
					if (ms > end) break;
					const at = motionBeatAt(s.beat, ms);
					const shot = shotAt(ms);
					beats.push({ beat: b, ms: Math.round(ms), bar: at.bar, beatInBar: at.beatInBar, ...(shot ? { shot } : {}) });
				}
			}
			const listed = words
				.map((w, index) => ({ index, text: w.text, start: w.start, ...(w.end !== undefined ? { end: w.end } : {}), ...(shotAt(w.start) ? { shot: shotAt(w.start) } : {}) }))
				.filter((w) => w.start >= from && w.start <= end)
				.slice(0, limit);
			return {
				from,
				to: Math.round(end),
				...(s.beat ? { grid: s.beat, beats } : { beats: [], hint: 'No beat grid: set_animation_settings with { "beat": { "bpm": 120 } }.' }),
				...(words.length ? { words: listed } : { words: [], narrationHint: 'No narration: set_animation_settings with { "narration": { "words": [{ "text", "start" }, …] } }.' })
			};
		}
	};

	const getTextLayout: AgentTool = {
		name: 'get_text_layout',
		title: 'Read outlined text as letters, words and lines',
		description:
			'Returns how a group of letter paths (text converted to outlines) reads: its lines, each a list of words, each a list of letter ids, in reading order — the units a command with "split": "letter" | "word" | "line" animates. Errors if the element is not a group with paths.',
		inputSchema: object({ group: { type: 'string', minLength: 1, description: 'Element id of the group of letters.' } }, ['group']),
		annotations: { title: 'Read outlined text as letters, words and lines', ...READ },
		handler: ({ group }) => {
			const s = scene();
			const nodes = indexMotionNodes(s.artwork.nodes);
			if (!nodes.has(group)) throw new Error(`There is no element ${namedWithSuggestion(group, [...nodes.keys()])}.`);
			const layout = motionTextLayout(nodes, group);
			if (!layout) throw new Error(`"${group}" is not a group of paths; convert the text to outlines (one path a letter) and group it.`);
			return { group, letters: layout.lines.reduce((n, l) => n + l.words.reduce((m, w) => m + w.letters.length, 0), 0), ...layout };
		}
	};

	const getMotionPath: AgentTool = {
		name: 'get_motion_path',
		title: 'Read where a node travels',
		description:
			'Returns where a node\'s centre is over time, in document units (sampled), and where it is each time a change that moves it starts or ends. Use it to check a path, spacing or arc without reading pictures; render_animation_frame with motion_paths draws it.',
		inputSchema: object({
			node: { type: 'string', minLength: 1, description: 'Element id from get_animation.' },
			from: { type: 'number', minimum: 0, description: 'From this time, ms (default 0).' },
			to: { type: 'number', minimum: 0, description: 'To this time, ms (default the end).' },
			step: { type: 'number', exclusiveMinimum: 0, description: 'Ms between samples (default 33; at most 400 samples).' }
		}, ['node']),
		annotations: { title: 'Read where a node travels', ...READ },
		handler: ({ node, from, to, step }) => {
			const s = scene();
			const ids = describeMotionElements(s).map((e) => e.id);
			if (!ids.includes(node)) throw new Error(`There is no element ${namedWithSuggestion(node, ids)}.`);
			return motionPath(s, node, { from, to, step });
		}
	};

	const exportFlairMotion: AgentTool = {
		name: 'export_flair_motion',
		title: 'Export as Flair vector motion',
		description:
			'Returns the animation as a Flair SvgMotion ({ svg, animate }) that Flair\'s SvgPlayer plays, plus its hold, how many changes were sampled into linear steps, and notes on anything not carried over.',
		inputSchema: object({
			fps: { type: 'number', minimum: 1, maximum: 120, description: 'Sampling rate for changes Flair cannot express exactly (default: the scene\'s fps, else 30).' },
			curves: { type: 'boolean', description: CURVES_DESCRIPTION },
			behaviors: { type: 'boolean', description: BEHAVIORS_DESCRIPTION },
			flair: { type: 'string', pattern: '^\\d+\\.\\d+(\\.\\d+)?$', description: FLAIR_DESCRIPTION }
		}),
		annotations: { title: 'Export as Flair vector motion', ...READ },
		handler: ({ fps, curves, behaviors, flair }) => controller.toFlairMotion({ ...(fps ? { fps } : {}), ...(curves === undefined ? {} : { curves }), ...(behaviors === undefined ? {} : { behaviors }), ...(flair ? { flair } : {}) })
	};

	const exportLottie: AgentTool = {
		name: 'export_lottie',
		title: 'Export as Lottie',
		description:
			'Returns the animation as Lottie (Bodymovin JSON, v5) for lottie-web and the mobile Lottie players: one shape layer whose groups mirror the artwork, a marker per shot, eased changes as keyframes with bezier easing and the rest sampled. Also returns how many keyframes were sampled and notes on anything not carried over (gradients, dashes, reveal clips, morphs that change point counts).',
		inputSchema: object({ fps: { type: 'number', minimum: 1, maximum: 120, description: 'Frame rate (default: the scene\'s fps, else 30).' } }),
		annotations: { title: 'Export as Lottie', ...READ },
		handler: ({ fps }) => toLottie(scene(), fps ? { fps } : {})
	};

	const exportFlairEffect: AgentTool = {
		name: 'export_flair_effect',
		title: 'Export as a Flair effect',
		description:
			'Returns the animation as a Flair catalog vector effect: { kind: "vector", id, name, description, category, tags, motion, hold, presets }, with each colour control declared as a {{name: color}} placeholder. Add it to a Flair catalog or load it in Flair\'s effect editor.',
		inputSchema: object({
			id: { type: 'string', pattern: '^[a-z0-9]+(-[a-z0-9]+)*$', description: 'Kebab-case id (default: from the scene\'s name).' },
			name: { type: 'string', minLength: 1, description: 'Display name (default: the scene\'s name).' },
			description: { type: 'string', description: 'One sentence (default: the scene\'s description).' },
			category: { type: 'string', minLength: 1, description: 'Flair catalog category, e.g. icon, loader, ui, data, text, morph (default icon).' },
			tags: { type: 'array', items: { type: 'string' }, description: 'Search tags (default none).' },
			curves: { type: 'boolean', description: CURVES_DESCRIPTION },
			behaviors: { type: 'boolean', description: BEHAVIORS_DESCRIPTION },
			flair: { type: 'string', pattern: '^\\d+\\.\\d+(\\.\\d+)?$', description: FLAIR_DESCRIPTION }
		}),
		annotations: { title: 'Export as a Flair effect', ...READ },
		handler: (args) => controller.toFlairEffect(args)
	};

	const setArtworkSvg: AgentTool = {
		name: 'set_animation_artwork_svg',
		title: 'Replace the artwork with SVG',
		description:
			'Replaces the artwork with an SVG (paths, shapes, groups, gradients; one undo step). Give every element you will animate an id: commands target ids. Shots that name ids the new artwork lacks are refused. Returns the elements.',
		inputSchema: object({ svg: { type: 'string', minLength: 1, description: 'A standalone <svg> with a viewBox.' } }, ['svg']),
		annotations: { title: 'Replace the artwork with SVG', ...DESTRUCTIVE },
		handler: ({ svg }) => {
			let artwork;
			try {
				artwork = parseVectorSvg(svg);
			} catch (error) {
				throw new Error(`The SVG could not be read: ${(error as Error).message}. Nothing was changed.`);
			}
			return apply({ op: 'set_artwork', artwork }, 'Replace artwork', (s) => ({ elements: describeMotionElements(s) }));
		}
	};

	const importPptx: AgentTool = {
		name: 'import_pptx_animation',
		title: 'Import a PowerPoint slide\'s animation',
		description:
			'Replaces the whole animation with a PowerPoint slide (one undo step): its shapes become the artwork and its animation pane becomes shots, a shot per click (with previous / after previous, delays, repeats and acceleration kept; the scene plays on click). Text, pictures and charts are left out and effects with no match fade, with notes. Returns the shots, notes and issues. With dry_run it only reports them.',
		inputSchema: object(
			{
				data: { type: 'string', minLength: 1, description: 'The .pptx file, base64-encoded.' },
				slide: { type: 'integer', minimum: 1, description: 'Which slide (1 = first, default 1).' },
				dry_run: { type: 'boolean', description: 'Report without replacing anything (default false).' }
			},
			['data']
		),
		annotations: { title: 'Import a PowerPoint slide\'s animation', ...DESTRUCTIVE },
		handler: async ({ data, slide, dry_run = false }) => {
			let result: PptxAnimationImport;
			try {
				const bytes = Uint8Array.from(atob(data.replace(/\s+/g, '')), (c) => c.charCodeAt(0));
				result = await fromPptxAnimation(bytes, slide ? { slide } : {});
			} catch (error) {
				throw new Error(`The slide could not be imported: ${(error as Error).message} Nothing was changed.`);
			}
			const report = { slides: result.slides, notes: result.notes, issues: issueSummary(result.issues), shots: describeMotionShots(result.scene).map(({ id, start, end, commands }) => ({ id, start, end, commands: commands.length })) };
			if (dry_run) return { dry_run: true, ...report, hint: 'Nothing was replaced; call again without dry_run to import.' };
			const applied = controller.apply({ op: 'replace_scene', scene: result.scene }, 'Import PowerPoint slide');
			return outcome(applied, applied.ok ? { ...report, elements: describeMotionElements(result.scene) } : {});
		}
	};

	const importFlairEffect: AgentTool = {
		name: 'import_flair_effect',
		title: 'Import a Flair effect',
		description:
			'Replaces the whole animation with a Flair vector effect or SvgMotion (one undo step): its SVG becomes the artwork, {{name: color}} placeholders become colour controls, and each Flair step becomes a shot of commands (fade, enter, style, move, rotate, scale, draw, follow, pulse, shake, teeter, wave, wiggle, color-pulse). Returns the shots, the elements, notes on anything not carried over and the issues. With dry_run it only reports what the import would give.',
		inputSchema: object(
			{
				effect: { type: 'object', description: 'A Flair catalog vector effect { kind: "vector", id, name, motion: { svg, animate }, hold?, presets? }. Give this or "motion".' },
				motion: { type: 'object', description: 'A Flair SvgMotion { svg, animate }. Give this or "effect".' },
				name: { type: 'string', minLength: 1, description: 'Name for the scene (default: the effect\'s id, else "from-flair").' },
				dry_run: { type: 'boolean', description: 'Report without replacing anything (default false).' }
			},
			[]
		),
		annotations: { title: 'Import a Flair effect', ...DESTRUCTIVE },
		handler: ({ effect, motion, name, dry_run = false }) => {
			if ((effect === undefined) === (motion === undefined)) throw new Error('Give exactly one of "effect" (a Flair vector effect) or "motion" (a Flair SvgMotion). Nothing was changed.');
			let result: FlairImportResult;
			try {
				result = effect !== undefined ? fromFlairVectorEffect(effect, name ? { name } : {}) : fromFlairSvgMotion(motion, name ? { name } : {});
			} catch (error) {
				throw new Error(`The Flair effect could not be imported: ${(error as Error).message} Nothing was changed.`);
			}
			const report = { notes: result.notes, issues: issueSummary(result.issues), shots: describeMotionShots(result.scene).map(({ id, start, end, commands }) => ({ id, start, end, commands: commands.length })) };
			if (dry_run) return { dry_run: true, ...report, hint: 'Nothing was replaced; call again without dry_run to import.' };
			const applied = controller.apply({ op: 'replace_scene', scene: result.scene }, 'Import Flair effect');
			return outcome(applied, applied.ok ? { ...report, elements: describeMotionElements(result.scene) } : {});
		}
	};

	const fitAnimation: AgentTool = {
		name: 'fit_animation',
		title: 'Fit the animation to a length',
		description:
			'Makes the animation last a given time (one undo step). Mode "speed" sets shots\' speed: shots in "keep" play as they are and the others stretch or squeeze together, keeping their proportions. Mode "elastic" (the default once set_animation_stretch has protected an intro and outro) keeps the intro and outro at their authored pace and stretches or squeezes only the middle; below intro + outro the middle is skipped and both ends play faster by the same factor (check_animation warns: stretch-compressed). Returns the new length, the mode, each changed shot\'s speed (speed mode) or the intro / middle / outro timing (elastic mode), and the shots\' timing. With dry_run it only reports them.',
		inputSchema: object(
			{
				seconds: { type: 'number', exclusiveMinimum: 0, description: 'The length to fit, in seconds.' },
				mode: { type: 'string', enum: [...MOTION_FIT_MODES], description: 'speed (change shot speeds; refused while the scene has a stretch) or elastic (keep the stretch\'s intro and outro, change the middle). Default elastic when the scene has a stretch, else speed.' },
				keep: { type: 'array', items: SHOT_ID, description: 'Speed mode only: shots that keep their pace, e.g. a logo hold (default none).' },
				dry_run: { type: 'boolean', description: 'Report without changing anything (default false).' }
			},
			['seconds']
		),
		annotations: { title: 'Fit the animation to a length', ...WRITE_IDEMPOTENT },
		handler: ({ seconds, mode, keep, dry_run = false }) => {
			const current = controller.getState().scene;
			const fit = fitMotionScene(current, seconds * 1000, { keep: keep ?? [], ...(mode ? { mode } : {}) });
			const report = fit.mode === 'elastic' ? { mode: fit.mode, duration: fit.duration, stretch: describeMotionStretch(fit.scene) } : { mode: fit.mode, duration: fit.duration, speeds: fit.speeds };
			if (dry_run) return { dry_run: true, ...report, hint: 'Nothing was changed; call again without dry_run to fit.' };
			if (fit.mode === 'elastic') return apply({ op: 'set_stretch', stretch: fit.scene.stretch ?? null }, 'Fit to length', () => report);
			const edits = Object.entries(fit.speeds).map(([shot, speed]) => (speed === 1 ? { op: 'update_shot' as const, shot, remove: ['speed' as const] } : { op: 'update_shot' as const, shot, set: { speed } }));
			return apply(edits, 'Fit to length', () => report);
		}
	};

	const setStretch: AgentTool = {
		name: 'set_animation_stretch',
		title: 'Protect an intro and outro from retiming',
		description:
			'Marks a protected intro and outro (one undo step): the first "intro" ms and the last "outro" ms as authored keep their pace when fit_animation later retimes the scene in elastic mode, and only the middle changes. intro + outro may cover everything, which makes the point between them a hold that freezes when lengthened. Put the boundaries in holds between commands: a command across one is retimed by its ends (check_animation notes stretch-splits-command). Keeps any fitted target. Returns the stretch (authored, intro, outro, middle, played and speeds) and the timing.',
		inputSchema: object(
			{
				intro: MS('How much of the start to protect, from 0'),
				outro: MS('How much of the end to protect, back from the authored end')
			},
			['intro', 'outro']
		),
		annotations: { title: 'Protect an intro and outro from retiming', ...WRITE_IDEMPOTENT },
		handler: ({ intro, outro }) => apply(motionStretchEdit(scene(), intro, outro), 'Set stretch', (next) => ({ stretch: describeMotionStretch(next) }))
	};

	const clearStretch: AgentTool = {
		name: 'clear_animation_stretch',
		title: 'Stop protecting the intro and outro',
		description: 'Removes the elastic stretch (one undo step), so the animation plays at its authored length again and fit_animation changes shot speeds. Fails when there is none. Returns the authored length that now plays and the timing.',
		inputSchema: object({}),
		annotations: { title: 'Stop protecting the intro and outro', ...DESTRUCTIVE },
		handler: () => {
			const s = scene();
			if (!s.stretch) throw new Error('The animation has no stretch to clear.');
			return apply({ op: 'set_stretch', stretch: null }, 'Clear stretch', (next) => ({ authoredDuration: compileMotionSceneAuthored(next).duration }));
		}
	};

	const recordTake: AgentTool = {
		name: 'record_animation_take',
		title: 'Record a performed take',
		description:
			'Performs changes live and keeps them as a new shot (one undo step), the way a person records by dragging, resizing, turning and recolouring on the stage: give timed samples of where elements are and how they look, and they become smooth commands that play the performance back (a path is one move through waypoints at the recorded times; scales, turns, fades and stroke widths a few eased commands; paints change as picked). Returns the shot id, where it starts, its commands with their start and end times, and how many samples were kept. With dry_run it returns the shot without adding it.',
		inputSchema: object(
			{
				samples: {
					type: 'array',
					minItems: 1,
					maxItems: 5000,
					description: 'Values at moments of the take, in any order. Before an element\'s first sample a property keeps its pose and the change into the first sample is instant, so start a movement with a sample at the element\'s current pose (get_motion_path\'s last point) to have it travel from there.',
					items: object(
						{
							node: { type: 'string', minLength: 1, description: 'Element id from get_animation.' },
							t: MS('Time from the start of the take'),
							x: { type: 'number', description: 'Centre x, document units (with y).' },
							y: { type: 'number', description: 'Centre y, document units (with x).' },
							scaleX: { type: 'number', exclusiveMinimum: 0, description: 'Horizontal scale from rest (1 = rest size; give scaleX alone for a uniform scale).' },
							scaleY: { type: 'number', exclusiveMinimum: 0, description: 'Vertical scale from rest (1 = rest size).' },
							rotation: { type: 'number', description: 'Turn from rest, degrees clockwise (keep counting past 360 for more turns).' },
							opacity: FRACTION('Opacity, 0–1.'),
							fill: { type: 'string', description: 'Fill colour, e.g. "#0ea5e9".' },
							stroke: { type: 'string', description: 'Stroke colour, e.g. "#0f172a".' },
							strokeWidth: { type: 'number', minimum: 0, description: 'Stroke width, document units.' }
						},
						['node', 't']
					)
				},
				length: MS('How long the take ran (default: the last sample); the shot holds after its last change until then'),
				id: { ...SHOT_ID, description: 'Id for the new shot (default "take", "take-2"…).' },
				label: { type: 'string', description: 'Label for the new shot (default "Recorded take").' },
				at: { type: 'integer', minimum: 0, description: 'Position among the shots, 0 = first (default: the end); the take starts where that shot starts.' },
				tolerance: { type: 'number', exclusiveMinimum: 0, description: 'How closely commands follow the samples, as a multiple of 1 document unit, 0.01 of scale or opacity, 0.5° and 0.25 of stroke width (default 1; lower keeps more points).' },
				dry_run: { type: 'boolean', description: 'Return the shot without adding it (default false).' }
			},
			['samples']
		),
		annotations: { title: 'Record a performed take', ...WRITE },
		handler: ({ samples, length, id, label, at, tolerance, dry_run = false }) => {
			const result = controller.recordTake({ samples, length }, { id, label, at, tolerance, dryRun: dry_run });
			if (!result.ok) throw new Error(result.error);
			const s = dry_run ? scene() : controller.getScene();
			const report = { shot: result.shot.id, at: result.at, start: Math.round(result.start), samples: result.samples };
			if (dry_run) return { dry_run: true, ...report, run: result.shot.run, hold: result.shot.hold, hint: 'Nothing was changed; call again without dry_run to add the shot.' };
			const timeline = compileMotionScene(s);
			const described = describeMotionShots(s).find((x) => x.id === result.shot.id)!;
			return {
				...report,
				commands: described.commands.map((c) => ({ index: c.index, type: c.type, targets: 'targets' in c ? c.targets : [], start: c.start, end: c.end })),
				duration: timeline.duration,
				issues: issueSummary(result.issues)
			};
		}
	};

	const PROP: JsonSchema = { type: 'string', enum: ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'], description: 'x / y (offset, document units), rotation (degrees), scaleX / scaleY or opacity (1 = rest).' };
	const setDrivers: AgentTool = {
		name: 'set_animation_drivers',
		title: 'Make properties follow others',
		description:
			'Replaces the drivers (empty clears them): each makes a target\'s property follow a source node\'s property, as a change from rest — target change = source change · factor + offset, clamped — added to offsets and turns, multiplied into scales and opacity, on top of the target\'s own commands. For parallax (x follows x · 0.5), a wheel turning as it rolls (rotation follows x · 360 / (2π·radius)), a shadow fading as a ball rises (opacity follows y · 0.005). One undo step; loops between drivers are refused by check_animation. Returns the timing and issues.',
		inputSchema: object(
			{
				drivers: {
					type: 'array',
					maxItems: 64,
					items: object(
						{
							target: { type: 'string', minLength: 1, description: 'Element id that follows.' },
							property: PROP,
							source: object({ node: { type: 'string', minLength: 1, description: 'Element id it follows.' }, property: PROP }, ['node', 'property'], 'What it follows.'),
							factor: { type: 'number', description: 'Multiplies the source\'s change (default 1).' },
							offset: { type: 'number', description: 'Added to the change (default 0).' },
							clamp: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: 'Limits the change to [min, max].' }
						},
						['target', 'property', 'source'],
						'One property following another.'
					),
					description: 'Every driver (the list replaces the current one).'
				}
			},
			['drivers']
		),
		annotations: { title: 'Make properties follow others', ...WRITE_IDEMPOTENT },
		handler: ({ drivers }) => apply({ op: 'set_drivers', drivers }, 'Set drivers')
	};

	const setClip: AgentTool = {
		name: 'set_animation_clip',
		title: 'Define a reusable clip',
		description:
			'Defines, replaces or (with clip null) deletes a named clip: commands written against the target "$" that a play command plays on any node, e.g. a "pop-settle" or "attention" used many times. One undo step. Returns the clip\'s length and the timing.',
		inputSchema: object(
			{
				name: { type: 'string', pattern: '^[A-Za-z_][\\w-]*$', description: 'Clip name, e.g. "pop-settle".' },
				clip: {
					anyOf: [object({ description: { type: 'string', description: 'What it does, in a few words.' }, run: { type: 'array', items: REF('command'), minItems: 1, description: 'Commands, timed as in a shot; target "$" for the node it is played on. Clips cannot play clips.' } }, ['run']), { type: 'null' }],
					description: 'The clip, or null to delete it (refused while a play command uses it).'
				}
			},
			['name', 'clip']
		),
		annotations: { title: 'Define a reusable clip', ...WRITE_IDEMPOTENT },
		handler: ({ name, clip }) => apply({ op: 'set_clip', name, clip }, clip === null ? 'Delete clip' : 'Set clip', (s) => (clip === null ? { deleted: name } : { clip: name, length: Math.round(motionClipLayout(s, name, '$').length) }))
	};

	const copyAnimation: AgentTool = {
		name: 'copy_animation',
		title: 'Copy one node\'s animation to others',
		description:
			'Copies every command that animates "from" (in all shots, or the ones given) so it also animates "to": each copy goes right after its original and starts with it. One undo step. Returns how many commands were copied per shot. For motion you will reuse often, a clip (set_animation_clip + play) is tidier.',
		inputSchema: object(
			{
				from: { type: 'string', minLength: 1, description: 'Element id whose commands to copy.' },
				to: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, description: 'Element ids to give the same motion.' },
				shots: { type: 'array', items: SHOT_ID, description: 'Only these shots (default all).' },
				stagger: MS('Start each copy this much after the one before (default 0)')
			},
			['from', 'to']
		),
		annotations: { title: 'Copy one node\'s animation to others', ...WRITE },
		handler: ({ from, to, shots, stagger }) => {
			const s = scene();
			const ids = describeMotionElements(s).map((e) => e.id);
			for (const id of [from, ...to]) if (!ids.includes(id)) throw new Error(`There is no element ${namedWithSuggestion(id, ids)}. Nothing was changed.`);
			if (to.includes(from)) throw new Error(`"to" includes "${from}" itself; give other elements. Nothing was changed.`);
			const only = shots ? new Set<string>(shots) : null;
			if (only) for (const id of only) if (!s.shots.some((x) => x.id === id)) throw new Error(`There is no shot ${namedWithSuggestion(id, s.shots.map((x) => x.id))}. Nothing was changed.`);
			const copied: Record<string, number> = {};
			const edits: MotionEdit[] = [];
			for (const shot of s.shots) {
				if (only && !only.has(shot.id)) continue;
				const run: MotionCommand[] = [];
				let n = 0;
				for (const c of shot.run) {
					run.push(c);
					if (c.type === 'wait' || !c.targets.includes(from)) continue;
					const { delay: _delay, ...rest } = c;
					run.push({ ...rest, targets: to, with: 'previous', ...(stagger ? { stagger } : {}) } as MotionCommand);
					n++;
				}
				if (n) {
					copied[shot.id] = n;
					edits.push({ op: 'update_shot', shot: shot.id, set: { run } });
				}
			}
			if (!edits.length) throw new Error(`No command animates "${from}"${only ? ' in those shots' : ''}; nothing to copy.`);
			return apply(edits, 'Copy animation', () => ({ copied }));
		}
	};

	const insertShots: AgentTool = {
		name: 'insert_shots',
		title: 'Add shots',
		description: 'Adds shots (one undo step) at a position (default: the end). Returns every shot\'s new timing and any issues.',
		inputSchema: object({ shots: { type: 'array', items: REF('shot'), minItems: 1, description: 'Shots to add.' }, at: { type: 'integer', minimum: 0, description: 'Position, 0 = first (default: the end).' } }, ['shots']),
		annotations: { title: 'Add shots', ...WRITE },
		handler: ({ shots, at }) => apply({ op: 'insert_shots', shots, at }, 'Add shots', () => ({ added: shots.map((s: { id: string }) => s.id) }))
	};

	const updateShot: AgentTool = {
		name: 'update_shot',
		title: 'Change a shot',
		description: 'Replaces the fields of one shot given in "set" (label, camera, run, hold, id) and clears those in "remove". Returns the new timing and issues.',
		inputSchema: object(
			{
				shot: SHOT_ID,
				set: object({ id: SHOT.properties!.id, ...SHOT_FIELDS }, [], 'Fields to replace.'),
				remove: { type: 'array', items: { type: 'string', enum: ['label', 'camera', 'hold', 'speed', 'at'] }, description: 'Fields to clear.' }
			},
			['shot']
		),
		annotations: { title: 'Change a shot', ...WRITE_IDEMPOTENT },
		handler: ({ shot, set, remove }) => apply({ op: 'update_shot', shot, set, remove }, 'Change shot')
	};

	const deleteShots: AgentTool = {
		name: 'delete_shots',
		title: 'Delete shots',
		description: 'Removes shots by id (one undo step). Returns the remaining timing.',
		inputSchema: object({ shots: { type: 'array', items: SHOT_ID, minItems: 1, description: 'Shot ids.' } }, ['shots']),
		annotations: { title: 'Delete shots', ...DESTRUCTIVE },
		handler: ({ shots }) => apply({ op: 'delete_shots', shots }, 'Delete shots')
	};

	const moveShot: AgentTool = {
		name: 'move_shot',
		title: 'Reorder a shot',
		description: 'Moves a shot to a new position (0 = first). Returns the new timing.',
		inputSchema: object({ shot: SHOT_ID, to: { type: 'integer', minimum: 0, description: 'New position, 0 = first.' } }, ['shot', 'to']),
		annotations: { title: 'Reorder a shot', ...WRITE_IDEMPOTENT },
		handler: ({ shot, to }) => apply({ op: 'move_shot', shot, to }, 'Move shot')
	};

	const addCommands: AgentTool = {
		name: 'add_commands',
		title: 'Add commands to a shot',
		description: 'Adds commands to a shot\'s run (one undo step), at an index (default: the end). Returns the indexes they got, their timing and any issues.',
		inputSchema: object({ shot: SHOT_ID, commands: { type: 'array', items: REF('command'), minItems: 1, description: 'Commands to add.' }, at: { type: 'integer', minimum: 0, description: 'Index in the run (default: the end).' } }, ['shot', 'commands']),
		annotations: { title: 'Add commands to a shot', ...WRITE },
		handler: ({ shot, commands, at }) => {
			const before = scene().shots.find((s) => s.id === shot)?.run.length ?? 0;
			const first = at ?? before;
			return apply({ op: 'add_commands', shot, commands, at }, 'Add commands', (s) => {
				const shots = describeMotionShots(s);
				const added = shots.find((x) => x.id === shot)!.commands.slice(first, first + commands.length);
				return { added: added.map((c) => ({ index: c.index, type: c.type, start: c.start, end: c.end })) };
			});
		}
	};

	const updateCommand: AgentTool = {
		name: 'update_command',
		title: 'Change a command',
		description: 'Replaces fields of one command (by shot and index) given in "set" and clears those in "remove". Returns the command as it now stands with its timing.',
		inputSchema: object(
			{
				shot: SHOT_ID,
				command: { type: 'integer', minimum: 0, description: 'Index in the shot\'s run (from get_animation).' },
				set: { type: 'object', description: 'Command fields to replace (describe_animation_command lists each type\'s fields).' },
				remove: { type: 'array', items: { type: 'string' }, description: 'Optional fields to clear (e.g. "delay").' }
			},
			['shot', 'command']
		),
		annotations: { title: 'Change a command', ...WRITE_IDEMPOTENT },
		handler: ({ shot, command, set, remove }) =>
			apply({ op: 'update_command', shot, command, set, remove }, 'Change command', (s) => ({ command: describeMotionShots(s).find((x) => x.id === shot)!.commands[command] }))
	};

	const deleteCommands: AgentTool = {
		name: 'delete_commands',
		title: 'Delete commands',
		description: 'Removes commands from a shot by index (one undo step). Later commands move up. Returns the new timing.',
		inputSchema: object({ shot: SHOT_ID, commands: { type: 'array', items: { type: 'integer', minimum: 0 }, minItems: 1, description: 'Indexes in the shot\'s run.' } }, ['shot', 'commands']),
		annotations: { title: 'Delete commands', ...DESTRUCTIVE },
		handler: ({ shot, commands }) => apply({ op: 'delete_commands', shot, commands }, 'Delete commands')
	};

	const moveCommand: AgentTool = {
		name: 'move_command',
		title: 'Reorder a command',
		description:
			'Moves one command to a new index in its shot\'s run (0 = first), as one undo step; the others close up around it. A command with "with": "previous" then starts with its new neighbour. Returns the command\'s new index, its old one and the shot\'s timing.',
		inputSchema: object(
			{
				shot: SHOT_ID,
				command: { type: 'integer', minimum: 0, description: 'Index of the command in the shot\'s run (from get_animation).' },
				to: { type: 'integer', minimum: 0, description: 'Its new index, 0 = first (at most the last index).' }
			},
			['shot', 'command', 'to']
		),
		annotations: { title: 'Reorder a command', ...WRITE },
		handler: ({ shot, command, to }) =>
			apply({ op: 'move_command', shot, command, to }, 'Move command', (s) => ({ shot, command: to, from: command, commands: describeMotionShots(s).find((x) => x.id === shot)!.commands.map((c) => ({ index: c.index, type: c.type, start: c.start, end: c.end })) }))
	};

	const setSettings: AgentTool = {
		name: 'set_animation_settings',
		title: 'Change animation settings',
		description: 'Sets the name, description, loop mode, trigger (click, hover, press or scroll), export frame rate, stepped time, beat grid, narration word timings or target length. Returns the timing.',
		inputSchema: object(SETTINGS),
		annotations: { title: 'Change animation settings', ...WRITE_IDEMPOTENT },
		handler: (args) => apply({ op: 'set_settings', ...args }, 'Change settings')
	};

	const setControls: AgentTool = {
		name: 'set_animation_controls',
		title: 'Set Flair controls',
		description:
			'Sets the colour controls (and presets) a Flair effect made from this animation exposes: each control stands for every use of its default colour. Replaces the existing controls; an empty list clears them. Returns the issues.',
		inputSchema: object({ controls: { type: 'array', items: CONTROL, description: 'Controls (empty clears).' }, presets: { type: 'array', items: PRESET, description: 'Presets (empty clears; omit to keep).' } }, ['controls']),
		annotations: { title: 'Set Flair controls', ...WRITE_IDEMPOTENT },
		handler: ({ controls, presets }) => apply({ op: 'set_controls', controls, presets }, 'Set controls')
	};

	const editAnimation: AgentTool = {
		name: 'edit_animation',
		title: 'Make several edits at once',
		description:
			'Applies several edits in order as one undo step, all or nothing: if one fails, nothing changes and the error names the op ("op 2 (add_commands): …"). A later op can use what an earlier one made: "$0.indexes[0]" is the index of the first command op 1 added, "$last.shot" the shot the op before changed. Returns each op\'s outcome (shot, shots, indexes, clip), the timing and issues. With dry_run it only reports them.',
		inputSchema: object({ ops: { type: 'array', items: EDIT_OP, minItems: 1, description: 'Edits, applied in order.' }, dry_run: { type: 'boolean', description: 'Check without applying (default false).' } }, ['ops']),
		annotations: { title: 'Make several edits at once', ...WRITE },
		handler: ({ ops, dry_run = false }) => {
			// Later ops may refer to what earlier ones made ("$0.indexes[0]").
			const refs = resolveMotionEditRefs(controller.getScene(), ops);
			if (!refs.ok) throw new Error(refs.error);
			const result = controller.apply(refs.edits, 'Edit animation', { dryRun: dry_run });
			return outcome(result, { outcomes: refs.outcomes, ...(dry_run ? { dry_run: true, hint: 'Nothing was applied; call again without dry_run to apply.' } : {}) });
		}
	};

	const writeAnimation: AgentTool = {
		name: 'write_animation',
		title: 'Replace the animation\'s shots',
		description:
			'Replaces every shot (and optionally the settings and controls), keeping the artwork, as one undo step. For small changes prefer the per-operation tools. Returns the timing and issues.',
		inputSchema: object({ shots: { type: 'array', items: REF('shot'), description: 'All shots, in order.' }, ...SETTINGS, controls: { type: 'array', items: CONTROL, description: 'Colour controls.' }, presets: { type: 'array', items: PRESET, description: 'Presets.' } }, ['shots']),
		annotations: { title: 'Replace the animation\'s shots', ...DESTRUCTIVE },
		handler: ({ shots, controls, presets, ...settings }) => {
			const current = scene();
			const next: MotionScene = { ...current, shots };
			const edits: MotionEdit[] = [{ op: 'replace_scene', scene: next }];
			if (Object.keys(settings).length) edits.push({ op: 'set_settings', ...settings });
			if (controls) edits.push({ op: 'set_controls', controls, presets });
			return apply(edits, 'Replace animation');
		}
	};

	const seekAnimation: AgentTool = {
		name: 'seek_animation',
		title: 'Show a moment',
		description: 'Moves the playhead the person sees to a time or the start of a shot, and plays or pauses. Does not change the animation. Returns the playhead time and shot.',
		inputSchema: object({ time: MS('Time from the start'), shot: { ...SHOT_ID, description: 'Go to the start of this shot instead of "time".' }, play: { type: 'boolean', description: 'true plays from there, false pauses (default: leave as is).' } }),
		annotations: { title: 'Show a moment', ...WRITE_IDEMPOTENT },
		handler: ({ time, shot, play }) => {
			if (shot !== undefined && !controller.seekShot(shot)) throw new Error(`There is no shot "${shot}"; the shots are ${scene().shots.map((s) => `"${s.id}"`).join(', ') || 'none yet'}.`);
			if (shot === undefined && time !== undefined) controller.seek(time);
			if (play === true) controller.play();
			if (play === false) controller.pause();
			const state = controller.getState();
			return { time: state.time, shot: state.currentShot, playing: state.playing };
		}
	};

	const undo: AgentTool = {
		name: 'undo_animation',
		title: 'Undo an animation edit',
		description: 'Undoes the last edit. Returns whether something was undone and its label.',
		inputSchema: object({}),
		annotations: { title: 'Undo an animation edit', ...WRITE },
		handler: () => {
			const label = controller.getState().undoLabel;
			const undone = controller.undo();
			return { undone, ...(undone ? { label } : {}) };
		}
	};

	const redo: AgentTool = {
		name: 'redo_animation',
		title: 'Redo an animation edit',
		description: 'Redoes the last undone edit. Returns whether something was redone and its label.',
		inputSchema: object({}),
		annotations: { title: 'Redo an animation edit', ...WRITE },
		handler: () => {
			const label = controller.getState().redoLabel;
			const redone = controller.redo();
			return { redone, ...(redone ? { label } : {}) };
		}
	};

	// Shared shapes (commands, shots, easing) go in each tool's $defs once instead of inline at every use.
	const finish = (tools: AgentTool[]) => tools.map((tool) => ({ ...tool, inputSchema: withDefs(tool.inputSchema) }));
	const reads = finish([getAnimation, getShot, describeCommand, findElements, getTextLayout, getMotionPath, getTimingGrid, checkAnimation, renderFrame, exportFlairMotion, exportFlairEffect, exportLottie, seekAnimation]);
	const writes = finish([setArtworkSvg, importPptx, setDrivers, setClip, copyAnimation, fitAnimation, setStretch, clearStretch, recordTake, importFlairEffect, insertShots, updateShot, deleteShots, moveShot, addCommands, updateCommand, deleteCommands, moveCommand, setSettings, setControls, editAnimation, writeAnimation, undo, redo]);

	return withAnimationPlayback({
		id: options.id ?? 'animation',
		namespace: options.namespace,
		title: 'Animation editor',
		description: 'Vector animation: artwork, shots, animation commands and their timing, Flair and Lottie import and export, PowerPoint import.',
		skill: 'pixerate-animation-editor',
		tools: () => (readOnlyReason() ? reads : [...reads, ...writes]),
		subscribe: (notify) => {
			let last = readOnlyReason();
			return controller.subscribe(() => {
				const now = readOnlyReason();
				if (now !== last) {
					last = now;
					notify();
				}
			});
		}
	}, options.playbackSurface);
}
