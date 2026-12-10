import { isAnimationEasing } from '../animation/easing.js';
import { namedWithSuggestion } from './issues.js';
import { EFFECT_LAYER_ROLES } from '../effects/types.js';
import { effectSubjectKind } from '../effects/templates.js';
import { MOTION_COMMAND_TYPES, MOTION_DIRECTIONS, MOTION_ENTER_STYLES, MOTION_EXIT_STYLES, MOTION_REPEAT_MODES, MOTION_TRIGGERS, MOTION_TEXT_UNITS, MOTION_CASCADES, MOTION_DRIVEN_PROPERTIES, MOTION_BLENDS, MOTION_IRIS_SHAPES, MOTION_SPLIT_ORIENTATIONS, type MotionCommand, type MotionCommandType, type MotionScene, type MotionShot } from './types.js';

/**
 * Shape checking: whether a value is a well-formed scene, listing every problem at once.
 * Meaning (do the ids exist, does the timing work) is `checkMotionScene`'s job.
 */

export class MotionSceneFormatError extends Error {
	readonly problems: string[];
	constructor(problems: string[]) {
		super(`The scene is not well formed:\n${problems.map((p) => `- ${p}`).join('\n')}`);
		this.name = 'MotionSceneFormatError';
		this.problems = problems;
	}
}

const SCENE_KEYS = ['version', 'name', 'description', 'artwork', 'shots', 'clips', 'drivers', 'motionBlur', 'loop', 'trigger', 'fps', 'steps', 'beat', 'narration', 'target', 'stretch', 'controls', 'presets'];
const SHOT_KEYS = ['id', 'label', 'camera', 'at', 'run', 'hold', 'speed', 'layers', 'transition'];
const LAYER_KEYS = ['id', 'effect', 'preset', 'values', 'subject', 'role', 'rect', 'from', 'until', 'opacity', 'fade', 'provider', 'name'];
const TRANSITION_KEYS = ['effect', 'ms', 'preset', 'values', 'provider', 'name'];
const LAYER_ID = /^[A-Za-z_][\w.-]*$/;
const CAMERA_KEYS = ['x', 'y', 'width', 'height', 'frame', 'padding', 'ease', 'ms', 'geometric', 'in', 'during'];
const CAMERA_MOVE_KEYS = ['move', 'ms', 'preset', 'values'];
const BASE_KEYS = ['type', 'targets', 'duration', 'delay', 'stagger', 'with', 'ease', 'note', 'repeat', 'repeatMode', 'steps', 'split', 'cascade', 'source'];
const DRAW_ORDER_KEYS = ['order', 'pace', 'align', 'sortBy', 'origin'];
const COMMAND_KEYS: Record<string, string[]> = {
	enter: [...BASE_KEYS, ...DRAW_ORDER_KEYS, 'style', 'direction', 'distance', 'scale', 'shape', 'orientation'],
	exit: [...BASE_KEYS, ...DRAW_ORDER_KEYS, 'style', 'direction', 'distance'],
	draw: [...BASE_KEYS, ...DRAW_ORDER_KEYS, 'from', 'to', 'comet'],
	move: [...BASE_KEYS, 'by', 'to', 'via', 'pacing', 'times', 'blend'],
	rotate: [...BASE_KEYS, 'by', 'to', 'blend'],
	scale: [...BASE_KEYS, 'to', 'geometric', 'blend'],
	fade: [...BASE_KEYS, 'to'],
	style: [...BASE_KEYS, 'fill', 'stroke', 'strokeWidth'],
	morph: [...BASE_KEYS, 'into'],
	match: [...BASE_KEYS, 'into'],
	play: ['type', 'targets', 'delay', 'stagger', 'with', 'note', 'clip', 'speed'],
	follow: [...BASE_KEYS, 'path', 'rotate', 'from', 'to'],
	pulse: [...BASE_KEYS, 'amount', 'count', 'blend'],
	shake: [...BASE_KEYS, 'amount', 'count', 'axis', 'blend'],
	teeter: [...BASE_KEYS, 'angle', 'count', 'blend'],
	wave: [...BASE_KEYS, 'amount', 'count', 'blend'],
	wiggle: [...BASE_KEYS, 'amount', 'frequency', 'octaves', 'rotate', 'seed', 'blend'],
	'color-pulse': [...BASE_KEYS, 'color', 'paint', 'count'],
	effect: [...BASE_KEYS, 'effect', 'param', 'to'],
	wait: ['type', 'duration', 'with', 'note']
};
/** The fields each command type takes (`source` is set by applied effects, not written by hand). */
export const MOTION_COMMAND_FIELDS: Readonly<Record<MotionCommandType, readonly string[]>> = COMMAND_KEYS as Record<MotionCommandType, string[]>;

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isPoint = (v: unknown) => isObject(v) && isNum(v.x) && isNum(v.y);

function unknownKeys(value: Record<string, unknown>, known: readonly string[], where: string, problems: string[]) {
	for (const key of Object.keys(value)) if (!known.includes(key)) problems.push(`${where}: unknown field ${namedWithSuggestion(key, known)}.`);
}

/** Problems with one command's shape (empty when well formed). `where` prefixes each. */
export function commandShapeProblems(command: unknown, where: string): string[] {
	const problems: string[] = [];
	if (!isObject(command)) return [`${where} must be an object.`];
	const type = command.type;
	if (typeof type !== 'string' || !(MOTION_COMMAND_TYPES as readonly string[]).includes(type)) {
		return [`${where}: unknown type ${typeof type === 'string' ? namedWithSuggestion(type, MOTION_COMMAND_TYPES) : String(type)}; use one of ${MOTION_COMMAND_TYPES.join(', ')}.`];
	}
	unknownKeys(command, COMMAND_KEYS[type], `${where} (${type})`, problems);
	const p = (msg: string) => problems.push(`${where} (${type}): ${msg}`);
	const nonNegative = (key: string) => {
		if (command[key] !== undefined && !(isNum(command[key]) && (command[key] as number) >= 0)) p(`"${key}" must be a number of milliseconds ≥ 0.`);
	};
	const fraction = (key: string) => {
		if (command[key] !== undefined && !(isNum(command[key]) && (command[key] as number) >= 0 && (command[key] as number) <= 1)) p(`"${key}" must be a fraction from 0 to 1.`);
	};
	const optionalNumber = (key: string) => {
		if (command[key] !== undefined && !isNum(command[key])) p(`"${key}" must be a number.`);
	};
	if (command.with !== undefined && command.with !== 'after' && command.with !== 'previous') p(`"with" must be "after" or "previous".`);
	if (DRAW_ORDER_KEYS.some((k) => command[k] !== undefined)) {
		if ((type === 'enter' && command.style !== 'draw') || (type === 'exit' && command.style !== 'undraw')) p(`"order", "pace", "align", "sortBy" and "origin" go with drawing: style "${type === 'enter' ? 'draw' : 'undraw'}".`);
		if (command.order !== undefined && command.order !== 'together' && command.order !== 'sequence') p(`"order" must be "together" or "sequence" (one stroke after another).`);
		if (command.pace !== undefined && command.pace !== 'time' && command.pace !== 'speed') p(`"pace" must be "time" (each stroke takes the whole time) or "speed" (all at one speed).`);
		if (command.align !== undefined && command.align !== 'start' && command.align !== 'end') p(`"align" must be "start" or "end".`);
		if (command.sortBy !== undefined && command.sortBy !== 'document' && command.sortBy !== 'distance') p(`"sortBy" must be "document" or "distance".`);
		if (command.origin !== undefined && !isPoint(command.origin)) p(`"origin" must be { "x": number, "y": number } (document units).`);
	}
	if (command.note !== undefined && typeof command.note !== 'string') p(`"note" must be a string.`);
	if (command.source !== undefined) {
		const src = command.source;
		if (!isObject(src) || typeof src.instance !== 'string' || !src.instance || typeof src.effect !== 'string' || !src.effect) p(`"source" must be { instance, effect, provider?, name?, values? } (set by applyMotionEffect).`);
		else unknownKeys(src, ['instance', 'effect', 'provider', 'name', 'values'], `${where} (${type}) source`, problems);
	}
	if (type === 'wait') {
		if (!isNum(command.duration) || command.duration < 0) p(`"duration" must be a number of milliseconds ≥ 0.`);
		return problems;
	}
	if (!Array.isArray(command.targets) || command.targets.length === 0 || !command.targets.every((t) => typeof t === 'string' && t.length > 0)) p(`"targets" must be a non-empty list of node ids.`);
	nonNegative('duration');
	nonNegative('delay');
	nonNegative('stagger');
	if (command.ease !== undefined && !isAnimationEasing(command.ease)) p(`"ease" is not an easing; use a preset such as "ease-in-out" or "spring-bouncy", or { "type": "cubic-bezier", … } or { "type": "spring", … }.`);
	if (command.repeat !== undefined) {
		if (type === 'enter' || type === 'exit') p(`"repeat" is not for ${type} (it brings things in or out once); repeat an emphasis or a move instead.`);
		else if (!(Number.isInteger(command.repeat) && (command.repeat as number) >= 1 && (command.repeat as number) <= 1000)) p(`"repeat" must be a whole number from 1 to 1000.`);
	}
	if (command.blend !== undefined && !(MOTION_BLENDS as readonly unknown[]).includes(command.blend)) p(`"blend" must be "replace" (the change takes over) or "add" (a layer on top).`);
	if (command.split !== undefined && !(MOTION_TEXT_UNITS as readonly unknown[]).includes(command.split)) p(`"split" must be letter, word or line (for outlined text: a group of letter paths).`);
	if (command.cascade !== undefined && !(MOTION_CASCADES as readonly unknown[]).includes(command.cascade)) p(`"cascade" must be one of ${MOTION_CASCADES.join(', ')}.`);
	if (command.cascade !== undefined && command.split === undefined) p(`"cascade" goes with "split".`);
	if (command.repeatMode !== undefined && !(MOTION_REPEAT_MODES as readonly unknown[]).includes(command.repeatMode)) p(`"repeatMode" must be one of ${MOTION_REPEAT_MODES.join(', ')}.`);
	if (command.steps !== undefined && !(isNum(command.steps) && command.steps > 0 && command.steps <= 120)) p(`"steps" must be frames per second from above 0 to 120 (12 holds each pose for two frames at 24 fps).`);
	switch (type) {
		case 'enter':
		case 'exit': {
			const styles = type === 'enter' ? MOTION_ENTER_STYLES : MOTION_EXIT_STYLES;
			if (command.style !== undefined && !(typeof command.style === 'string' && (styles as readonly string[]).includes(command.style)))
				p(`"style" must be one of ${styles.join(', ')}${typeof command.style === 'string' ? ` (got ${namedWithSuggestion(command.style, styles)})` : ''}.`);
			if (command.direction !== undefined && !(MOTION_DIRECTIONS as readonly unknown[]).includes(command.direction)) p(`"direction" must be one of ${MOTION_DIRECTIONS.join(', ')}.`);
			optionalNumber('distance');
			if (command.scale !== undefined && !(isNum(command.scale) && command.scale >= 0)) p(`"scale" must be a number ≥ 0 (the starting scale for pop and zoom).`);
			if (command.shape !== undefined && !(MOTION_IRIS_SHAPES as readonly unknown[]).includes(command.shape)) p(`"shape" must be one of ${MOTION_IRIS_SHAPES.join(', ')} (the opening of an iris).`);
			if (command.orientation !== undefined && !(MOTION_SPLIT_ORIENTATIONS as readonly unknown[]).includes(command.orientation)) p(`"orientation" must be one of ${MOTION_SPLIT_ORIENTATIONS.join(', ')} (the line a split opens from).`);
			break;
		}
		case 'draw':
			fraction('from');
			fraction('to');
			fraction('comet');
			if (command.comet !== undefined && (command.from !== undefined || command.to !== undefined)) p(`"comet" runs the whole path; leave out "from" and "to".`);
			break;
		case 'move':
			if (command.by === undefined && command.to === undefined) p(`give "by" (an offset) or "to" (a point).`);
			if (command.by !== undefined && command.to !== undefined) p(`give "by" or "to", not both.`);
			if (command.by !== undefined && !isPoint(command.by)) p(`"by" must be { "x": number, "y": number }.`);
			if (command.to !== undefined && !isPoint(command.to)) p(`"to" must be { "x": number, "y": number }.`);
			if (command.via !== undefined && !(Array.isArray(command.via) && command.via.length > 0 && command.via.length <= 64 && command.via.every(isPoint))) p(`"via" must be a list of 1 to 64 points { "x": number, "y": number } (document units).`);
			if (command.pacing !== undefined && command.pacing !== 'even' && command.pacing !== 'equal') p(`"pacing" must be "even" (steady speed) or "equal" (each leg the same time).`);
			if (command.pacing !== undefined && command.via === undefined) p(`"pacing" goes with "via".`);
			if (command.times !== undefined) {
				const times = command.times as unknown;
				const via = Array.isArray(command.via) ? command.via.length : null;
				if (command.via === undefined) p(`"times" goes with "via".`);
				else if (!(Array.isArray(times) && times.length === via && times.every((t, i) => isNum(t) && t > 0 && t < 1 && (i === 0 || t > times[i - 1]))))
					p(`"times" must be ${via ?? 'one per waypoint'} rising fractions of the duration between 0 and 1 (one per "via" point).`);
			}
			break;
		case 'rotate':
			if (command.by === undefined && command.to === undefined) p(`give "by" or "to" (degrees).`);
			if (command.by !== undefined && command.to !== undefined) p(`give "by" or "to", not both.`);
			optionalNumber('by');
			optionalNumber('to');
			break;
		case 'scale':
			if (!(isNum(command.to) || isPoint(command.to))) p(`"to" must be a number or { "x": number, "y": number }.`);
			if (command.geometric !== undefined && typeof command.geometric !== 'boolean') p(`"geometric" must be true or false.`);
			break;
		case 'fade':
			if (!(isNum(command.to) && command.to >= 0 && command.to <= 1)) p(`"to" must be an opacity from 0 to 1.`);
			break;
		case 'style':
			if (command.fill === undefined && command.stroke === undefined && command.strokeWidth === undefined) p(`give at least one of "fill", "stroke" or "strokeWidth".`);
			if (command.fill !== undefined && typeof command.fill !== 'string') p(`"fill" must be a CSS colour.`);
			if (command.stroke !== undefined && typeof command.stroke !== 'string') p(`"stroke" must be a CSS colour.`);
			if (command.strokeWidth !== undefined && !(isNum(command.strokeWidth) && command.strokeWidth >= 0)) p(`"strokeWidth" must be a number ≥ 0.`);
			break;
		case 'play':
			if (typeof command.clip !== 'string' || !command.clip) p(`"clip" must be the name of one of the scene's clips.`);
			if (command.speed !== undefined && !(isNum(command.speed) && command.speed >= 0.05 && command.speed <= 20)) p(`"speed" must be a number from 0.05 to 20 (2 plays the clip twice as fast).`);
			break;
		case 'morph':
		case 'match':
			if (typeof command.into !== 'string' || !command.into) p(`"into" must be the id of a ${type === 'match' ? 'group to become' : 'node whose shape to take'}.`);
			break;
		case 'follow':
			if (typeof command.path !== 'string' || !command.path) p(`"path" must be the id of a path node.`);
			if (command.rotate !== undefined && typeof command.rotate !== 'boolean') p(`"rotate" must be true or false.`);
			fraction('from');
			fraction('to');
			break;
		case 'pulse':
		case 'shake':
		case 'teeter':
		case 'wave':
		case 'color-pulse':
			optionalNumber('amount');
			optionalNumber('angle');
			if (command.count !== undefined && !(Number.isInteger(command.count) && (command.count as number) >= 1)) p(`"count" must be a whole number ≥ 1.`);
			if (command.axis !== undefined && command.axis !== 'horizontal' && command.axis !== 'vertical') p(`"axis" must be "horizontal" or "vertical".`);
			if (command.color !== undefined && typeof command.color !== 'string') p(`"color" must be a CSS colour.`);
			if (command.paint !== undefined && command.paint !== 'fill' && command.paint !== 'stroke') p(`"paint" must be "fill" or "stroke".`);
			break;
		case 'wiggle':
			optionalNumber('amount');
			optionalNumber('rotate');
			if (command.frequency !== undefined && !(isNum(command.frequency) && command.frequency > 0)) p(`"frequency" must be a number of Hz > 0.`);
			if (command.octaves !== undefined && !(Number.isInteger(command.octaves) && (command.octaves as number) >= 1 && (command.octaves as number) <= 8)) p(`"octaves" must be a whole number from 1 to 8.`);
			if (command.seed !== undefined && !(Number.isInteger(command.seed) && (command.seed as number) >= 0)) p(`"seed" must be a whole number ≥ 0.`);
			break;
		case 'effect':
			if (typeof command.effect !== 'string' || !command.effect) p(`"effect" must be the id of one of the node's effects.`);
			if (typeof command.param !== 'string' || !command.param) p(`"param" must name a numeric parameter of the effect.`);
			if (!isNum(command.to)) p(`"to" must be a number.`);
			break;
	}
	return problems;
}

/** Problems with a scene's `clips`: names, and each clip's commands (which may target `"$"` but not play clips). */
export function clipsShapeProblems(clips: unknown): string[] {
	if (!isObject(clips)) return ['Scene: "clips" must be an object of named clips { "pop": { "run": [ … ] } }.'];
	const problems: string[] = [];
	for (const [name, clip] of Object.entries(clips)) {
		const where = `Clip "${name}"`;
		if (!/^[A-Za-z_][\w-]*$/.test(name)) problems.push(`${where}: a clip name is letters, digits, "_" or "-" (e.g. "pop-in").`);
		if (!isObject(clip) || !Array.isArray(clip.run)) {
			problems.push(`${where} must be { "description"?, "run": [commands] }.`);
			continue;
		}
		unknownKeys(clip, ['description', 'run'], where, problems);
		if (clip.description !== undefined && typeof clip.description !== 'string') problems.push(`${where}: "description" must be a string.`);
		clip.run.forEach((command, i) => {
			if (isObject(command) && command.type === 'play') problems.push(`${where}, command ${i + 1}: a clip cannot play another clip; copy its commands in instead.`);
			else problems.push(...commandShapeProblems(command, `${where}, command ${i + 1}`));
		});
	}
	return problems;
}

/** Problems with a scene's `drivers`. */
export function driversShapeProblems(drivers: unknown): string[] {
	if (!Array.isArray(drivers)) return ['Scene: "drivers" must be a list of { target, property, source: { node, property }, factor?, offset?, clamp? }.'];
	const problems: string[] = [];
	const props = MOTION_DRIVEN_PROPERTIES as readonly unknown[];
	drivers.forEach((d, i) => {
		const where = `Driver ${i + 1}`;
		if (!isObject(d)) return void problems.push(`${where} must be an object.`);
		unknownKeys(d, ['target', 'property', 'source', 'factor', 'offset', 'clamp'], where, problems);
		if (typeof d.target !== 'string' || !d.target) problems.push(`${where}: "target" must be the id of the node that follows.`);
		if (!props.includes(d.property)) problems.push(`${where}: "property" must be one of ${MOTION_DRIVEN_PROPERTIES.join(', ')}.`);
		if (!isObject(d.source) || typeof d.source.node !== 'string' || !d.source.node || !props.includes(d.source.property)) problems.push(`${where}: "source" must be { "node": id, "property": one of ${MOTION_DRIVEN_PROPERTIES.join(', ')} }.`);
		if (d.factor !== undefined && !isNum(d.factor)) problems.push(`${where}: "factor" must be a number.`);
		if (d.offset !== undefined && !isNum(d.offset)) problems.push(`${where}: "offset" must be a number.`);
		if (d.clamp !== undefined && !(Array.isArray(d.clamp) && d.clamp.length === 2 && d.clamp.every(isNum) && d.clamp[0] <= d.clamp[1])) problems.push(`${where}: "clamp" must be [min, max].`);
	});
	return problems;
}

/** Problems with one shot's shape. */
export function shotShapeProblems(shot: unknown, where: string): string[] {
	if (!isObject(shot)) return [`${where} must be an object.`];
	const problems: string[] = [];
	unknownKeys(shot, SHOT_KEYS, where, problems);
	if (typeof shot.id !== 'string' || !/^[A-Za-z0-9_][\w.-]*$/.test(shot.id)) problems.push(`${where}: "id" must be letters, digits, "_", "-" or "." (e.g. "intro").`);
	const name = typeof shot.id === 'string' ? `Shot "${shot.id}"` : where;
	if (shot.label !== undefined && typeof shot.label !== 'string') problems.push(`${name}: "label" must be a string.`);
	if (shot.hold !== undefined && !(isNum(shot.hold) && shot.hold >= 0)) problems.push(`${name}: "hold" must be a number of milliseconds ≥ 0.`);
	if (shot.speed !== undefined && !(isNum(shot.speed) && shot.speed >= 0.05 && shot.speed <= 20)) problems.push(`${name}: "speed" must be a number from 0.05 to 20 (2 plays it twice as fast).`);
	if (shot.at !== undefined) {
		const at = shot.at;
		const given = isObject(at) ? (['beat', 'word', 'ms'] as const).filter((k) => at[k] !== undefined) : [];
		if (!isObject(at) || given.length !== 1) problems.push(`${name}: "at" must give one of { "beat": number }, { "word": index } or { "ms": number }.`);
		else {
			unknownKeys(at, ['beat', 'word', 'ms'], `${name} at`, problems);
			const k = given[0];
			if (!isNum(at[k]) || (at[k] as number) < 0 || (k === 'word' && !Number.isInteger(at[k]))) problems.push(`${name}: "at.${k}" must be ${k === 'word' ? 'a word index ≥ 0' : 'a number ≥ 0'}.`);
		}
	}
	if (shot.camera !== undefined) {
		const c = shot.camera;
		if (!isObject(c)) problems.push(`${name}: "camera" must be an object.`);
		else {
			unknownKeys(c, CAMERA_KEYS, `${name} camera`, problems);
			const isRect = ['x', 'y', 'width', 'height'].every((k) => isNum(c[k]));
			if (typeof c.frame === 'string') {
				if (c.padding !== undefined && !isNum(c.padding)) problems.push(`${name} camera: "padding" must be a number.`);
			} else if (!isRect && (c.in === undefined && c.during === undefined || ['x', 'y', 'width', 'height', 'padding'].some((k) => c[k] !== undefined)))
				problems.push(`${name} camera: give { x, y, width, height } or { frame: "<node id>" }, or only a move ("in" or "during") to keep the framing.`);
			for (const field of ['in', 'during'] as const) {
				const m = c[field];
				if (m === undefined) continue;
				if (typeof m === 'string') {
					if (!m) problems.push(`${name} camera: "${field}" must name a camera move.`);
					continue;
				}
				if (!isObject(m) || typeof m.move !== 'string' || !m.move) {
					problems.push(`${name} camera: "${field}" is a camera move's id, or { "move": id, "ms"?, "preset"?, "values"? }.`);
					continue;
				}
				unknownKeys(m, CAMERA_MOVE_KEYS, `${name} camera ${field}`, problems);
				if (m.ms !== undefined && (field === 'during' || !(isNum(m.ms) && m.ms >= 0)))
					problems.push(field === 'during' ? `${name} camera: a move while the shot holds plays across the shot's "hold"; set the hold instead of "during.ms".` : `${name} camera: "in.ms" must be a number ≥ 0.`);
				if (m.preset !== undefined && typeof m.preset !== 'string') problems.push(`${name} camera: "${field}.preset" is a preset's name.`);
				if (m.values !== undefined && !isObject(m.values)) problems.push(`${name} camera: "${field}.values" is an object of the move's control values.`);
			}
			if (c.ease !== undefined && !isAnimationEasing(c.ease)) problems.push(`${name} camera: "ease" is not an easing.`);
			if (c.ms !== undefined && !(isNum(c.ms) && c.ms >= 0)) problems.push(`${name} camera: "ms" must be a number ≥ 0.`);
			if (c.geometric !== undefined && typeof c.geometric !== 'boolean') problems.push(`${name} camera: "geometric" must be true or false.`);
		}
	}
	if (!Array.isArray(shot.run)) problems.push(`${name}: "run" must be a list of commands (it may be empty).`);
	else shot.run.forEach((command, i) => problems.push(...commandShapeProblems(command, `${name}, command ${i + 1}`)));
	problems.push(...shotLayersShapeProblems(shot, name));
	return problems;
}

const isLayerTime = (t: unknown): boolean => (isNum(t) && t >= 0) || (isObject(t) && Object.keys(t).length === 1 && Number.isInteger(t.shots) && (t.shots as number) >= 1);

/** Problems with a shot's `layers` and `transition`. */
export function shotLayersShapeProblems(shot: Record<string, unknown>, name: string): string[] {
	const problems: string[] = [];
	if (shot.layers !== undefined) {
		if (!Array.isArray(shot.layers)) problems.push(`${name}: "layers" must be a list of layers.`);
		else
			shot.layers.forEach((layer: unknown, i: number) => {
				const where = `${name}, layer ${i + 1}`;
				if (!isObject(layer)) return void problems.push(`${where} must be an object.`);
				unknownKeys(layer, LAYER_KEYS, where, problems);
				if (typeof layer.id !== 'string' || !LAYER_ID.test(layer.id)) problems.push(`${where}: "id" must be letters, digits, "_", "-" or "." (e.g. "layer1").`);
				if (layer.effect === undefined && layer.subject === undefined) problems.push(`${where} needs an "effect", a "subject" or both.`);
				if (layer.effect !== undefined && (typeof layer.effect !== 'string' || !layer.effect)) problems.push(`${where}: "effect" must be an effect id.`);
				if (layer.subject !== undefined) {
					const kind = effectSubjectKind(layer.subject);
					if (kind === 'video') problems.push(`${where}: an animation layer cannot play a video; use { "image" }, { "svg" }, { "text" } or { "slot" } (the video editor plays video).`);
					else if (!kind || !String((layer.subject as Record<string, unknown>)[kind]).trim()) problems.push(`${where}: "subject" must be { "image": url }, { "svg": markup }, { "text": words } or { "slot": name }.`);
				}
				if (layer.role !== undefined && !EFFECT_LAYER_ROLES.includes(layer.role as never)) problems.push(`${where}: "role" must be one of ${EFFECT_LAYER_ROLES.join(', ')}.`);
				if (layer.rect !== undefined) {
					const r = layer.rect;
					if (!isObject(r) || !['x', 'y', 'width', 'height'].every((k) => isNum(r[k])) || !((r.width as number) > 0 && (r.height as number) > 0)) problems.push(`${where}: "rect" must be { x, y, width, height } in artwork units, width and height > 0.`);
				}
				for (const k of ['from', 'until'] as const) if (layer[k] !== undefined && !isLayerTime(layer[k])) problems.push(`${where}: "${k}" must be ms ≥ 0 after the shot starts, or { "shots": n } (n ≥ 1: when the n-th shot after this one starts).`);
				if (layer.opacity !== undefined && !(isNum(layer.opacity) && layer.opacity >= 0 && layer.opacity <= 1)) problems.push(`${where}: "opacity" must be a number from 0 to 1.`);
				if (layer.fade !== undefined && !(isNum(layer.fade) && layer.fade >= 0)) problems.push(`${where}: "fade" must be ms ≥ 0.`);
				if (layer.preset !== undefined && typeof layer.preset !== 'string') problems.push(`${where}: "preset" is a preset's name.`);
				if (layer.values !== undefined && !isObject(layer.values)) problems.push(`${where}: "values" is an object of the effect's control values.`);
				for (const k of ['provider', 'name'] as const) if (layer[k] !== undefined && typeof layer[k] !== 'string') problems.push(`${where}: "${k}" must be a string.`);
			});
	}
	if (shot.transition !== undefined) {
		const t = shot.transition;
		if (!isObject(t) || typeof t.effect !== 'string' || !t.effect) problems.push(`${name}: "transition" is { "effect": id, "ms"?, "preset"?, "values"? }.`);
		else {
			unknownKeys(t, TRANSITION_KEYS, `${name} transition`, problems);
			if (t.ms !== undefined && !(isNum(t.ms) && t.ms > 0 && t.ms <= 60000)) problems.push(`${name} transition: "ms" must be a number from 1 to 60000.`);
			if (t.preset !== undefined && typeof t.preset !== 'string') problems.push(`${name} transition: "preset" is a preset's name.`);
			if (t.values !== undefined && !isObject(t.values)) problems.push(`${name} transition: "values" is an object of the effect's control values.`);
		}
	}
	return problems;
}

/** Problems with a scene's shape (empty when well formed). */
export function motionSceneShapeProblems(input: unknown): string[] {
	if (!isObject(input)) return ['The scene must be an object.'];
	const problems: string[] = [];
	unknownKeys(input, SCENE_KEYS, 'Scene', problems);
	if (input.version !== 1) problems.push('Scene: "version" must be 1.');
	if (typeof input.name !== 'string' || !input.name) problems.push('Scene: "name" must be a non-empty string.');
	if (input.description !== undefined && typeof input.description !== 'string') problems.push('Scene: "description" must be a string.');
	const art = input.artwork;
	if (!isObject(art) || !isNum(art.width) || !isNum(art.height) || !(art.width > 0) || !(art.height > 0) || !Array.isArray(art.nodes))
		problems.push('Scene: "artwork" must be a vector document { width, height, nodes }.');
	if (input.clips !== undefined) problems.push(...clipsShapeProblems(input.clips));
	if (input.drivers !== undefined) problems.push(...driversShapeProblems(input.drivers));
	if (input.motionBlur !== undefined) {
		const b = input.motionBlur;
		if (!isObject(b) || Object.keys(b).some((k) => k !== 'shutter' && k !== 'samples') || (b.shutter !== undefined && !(isNum(b.shutter) && b.shutter > 0 && b.shutter <= 720)) || (b.samples !== undefined && !(Number.isInteger(b.samples) && (b.samples as number) >= 2 && (b.samples as number) <= 32)))
			problems.push('Scene: "motionBlur" must be { "shutter"?: degrees above 0 up to 720 (default 180), "samples"?: 2 to 32 (default 8) }.');
	}
	if (input.trigger !== undefined && !(MOTION_TRIGGERS as readonly unknown[]).includes(input.trigger)) problems.push(`Scene: "trigger" must be one of ${MOTION_TRIGGERS.join(', ')}.`);
	if (input.loop !== undefined && !['none', 'loop', 'ping-pong'].includes(input.loop as string)) problems.push('Scene: "loop" must be "none", "loop" or "ping-pong".');
	if (input.fps !== undefined && !(isNum(input.fps) && input.fps > 0 && input.fps <= 120)) problems.push('Scene: "fps" must be a number from 1 to 120.');
	if (input.beat !== undefined) {
		const b = input.beat;
		if (!isObject(b) || !(isNum(b.bpm) && b.bpm >= 1 && b.bpm <= 1000) || (b.offset !== undefined && !isNum(b.offset)) || (b.meter !== undefined && !(Number.isInteger(b.meter) && (b.meter as number) >= 1)))
			problems.push('Scene: "beat" must be { "bpm": 1–1000, "offset"?: ms, "meter"?: beats a bar }.');
	}
	if (input.narration !== undefined) {
		const n = input.narration;
		if (!isObject(n) || !Array.isArray(n.words) || !n.words.every((w, i, all) => isObject(w) && typeof w.text === 'string' && isNum(w.start) && w.start >= 0 && (w.end === undefined || (isNum(w.end) && w.end >= w.start)) && (i === 0 || w.start >= ((all[i - 1] as Record<string, number>).start ?? 0))))
			problems.push('Scene: "narration" must be { "words": [{ "text", "start": ms, "end"?: ms }, …] } in time order.');
	}
	if (input.steps !== undefined && !(isNum(input.steps) && input.steps > 0 && input.steps <= 120)) problems.push('Scene: "steps" must be frames per second from above 0 to 120.');
	if (input.target !== undefined && !(Array.isArray(input.target) && input.target.length === 2 && input.target.every(isNum) && input.target[0] <= input.target[1]))
		problems.push('Scene: "target" must be [min, max] seconds.');
	if (input.stretch !== undefined) {
		const st = input.stretch;
		if (!isObject(st) || Object.keys(st).some((k) => !['start', 'end', 'duration'].includes(k)) || !isNum(st.start) || !isNum(st.end) || st.start < 0 || st.end < st.start || (st.duration !== undefined && !(isNum(st.duration) && st.duration > 0)))
			problems.push('Scene: "stretch" must be { "start": ms the intro ends, "end": ms the outro starts (at or after start), "duration"?: ms to play at, above 0 }, in ms of the scene as authored.');
	}
	if (input.controls !== undefined) {
		if (!Array.isArray(input.controls)) problems.push('Scene: "controls" must be a list.');
		else
			input.controls.forEach((c, i) => {
				if (!isObject(c) || typeof c.name !== 'string' || !/^[A-Za-z_]\w*$/.test(c.name) || c.type !== 'color' || typeof c.default !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(c.default))
					problems.push(`Scene: control ${i + 1} must be { name (an identifier), type: "color", default: "#rrggbb", label? }.`);
			});
	}
	if (input.presets !== undefined && !(Array.isArray(input.presets) && input.presets.every((p) => isObject(p) && typeof p.name === 'string' && isObject(p.values))))
		problems.push('Scene: "presets" must be a list of { name, values }.');
	if (!Array.isArray(input.shots)) problems.push('Scene: "shots" must be a list.');
	else input.shots.forEach((shot, i) => problems.push(...shotShapeProblems(shot, `Shot ${i + 1}`)));
	if (Array.isArray(input.shots)) {
		const seen = new Set<string>();
		for (const shot of input.shots as { id?: unknown; layers?: unknown }[])
			if (isObject(shot) && Array.isArray(shot.layers))
				for (const layer of shot.layers as { id?: unknown }[])
					if (isObject(layer) && typeof layer.id === 'string') {
						if (seen.has(layer.id)) problems.push(`Layer id "${layer.id}" is used twice; layer ids are unique in the scene.`);
						seen.add(layer.id);
					}
	}
	return problems;
}

/** Reads a scene from JSON (a string or a parsed value). Throws `MotionSceneFormatError` listing every problem. */
export function parseMotionScene(input: unknown): MotionScene {
	let value = input;
	if (typeof input === 'string') {
		try {
			value = JSON.parse(input);
		} catch (error) {
			throw new MotionSceneFormatError([`The scene is not valid JSON: ${(error as Error).message}`]);
		}
	}
	const problems = motionSceneShapeProblems(value);
	if (problems.length) throw new MotionSceneFormatError(problems);
	return value as MotionScene;
}

/** Writes a scene as JSON. */
export function motionSceneToJson(scene: MotionScene, space: number | string = 2): string {
	return JSON.stringify(scene, null, space);
}

/** Whether `shot` is a well-formed shot. */
export const isMotionShot = (shot: unknown): shot is MotionShot => shotShapeProblems(shot, 'Shot').length === 0;
/** Whether `command` is a well-formed command. */
export const isMotionCommand = (command: unknown): command is MotionCommand => commandShapeProblems(command, 'Command').length === 0;
