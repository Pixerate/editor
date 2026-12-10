import type { CameraMoveSpec, EffectValue } from '../effects/types.js';
import { VIDEO_GRADE_CONTROLS } from './grade.js';
import { checkVideoTimeRemap } from './remap.js';
import { parseVideoInputEvents } from './events.js';
import { parseVideoFrameStyle } from './frame-style.js';
import { parseVideoClipMotionBlur, parseVideoMotionBlur } from './motion-blur.js';
import { parseVideoCursorStyle } from './cursor.js';
import { parseVideoKeystrokeStyle } from './keystrokes.js';
import { parseVideoCaptionCue, parseVideoCaptionStyle } from './captions.js';
import { parseVideoRegionMasks } from './regions.js';
import { VIDEO_LAYOUT_LIMITS } from './layout.js';
import { parseVideoLumaMap } from './luma.js';
import { isVideoSpringEase, VIDEO_EASE_NAMES, VIDEO_SPRING_PRESETS, type VideoAnimatable, type VideoEase, type VideoKey, type VideoKeyframes, type VideoSpringEase } from './keyframes.js';
import { VIDEO_LAYOUT_ANCHORS, VIDEO_LAYOUT_SHAPES, VIDEO_LAYOUT_SPLIT_DIRECTIONS, VIDEO_LAYOUT_TYPES, type VideoLayoutOverlay, type VideoLayoutRange, type VideoLayoutSplit, type VideoLayoutTransition, VIDEO_ADJUSTMENT_SCOPES, VIDEO_STRETCH_CLIP_TYPES, type VideoClipStretch, VIDEO_MASK_SHAPES, VIDEO_TEXT_ANCHORS, type VideoClipMask, type VideoCameraFraming, type VideoClipCamera, VIDEO_BLEND_MODES, VIDEO_CLIP_ANIMATION_EFFECTS, VIDEO_CLIP_TYPES, VIDEO_FADE_CURVES, VIDEO_FITS, VIDEO_TRANSITION_TYPES, VIDEO_WIPE_DIRECTIONS, type VideoAsset, type VideoAssetProxy, type VideoClip, type VideoClipEffect, type VideoEffectRef, type VideoEffectValues, type VideoClipAnimation, type VideoGrade, type VideoGradeLut, type VideoMarker, type VideoProject, type VideoSequence, type VideoSpeaker, type VideoTrack, type VideoTranscriptWord, type VideoTransform, type VideoTransition } from './types.js';

const isObject = (v: unknown): v is Record<string, any> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (path: string, what: string): never => {
	throw new Error(`${path} ${what}.`);
};
const str = (v: unknown, path: string, optional = false): string | undefined => {
	if (v === undefined && optional) return undefined;
	if (typeof v !== 'string' || (!optional && !v.length)) fail(path, 'must be a non-empty string');
	return v as string;
};
const num = (v: unknown, path: string, { min, positive, optional, max }: { min?: number; positive?: boolean; optional?: boolean; max?: number } = {}): number | undefined => {
	if (v === undefined && optional) return undefined;
	if (typeof v !== 'number' || !Number.isFinite(v)) return fail(path, 'must be a number');
	if (positive && !(v > 0)) fail(path, 'must be greater than 0');
	if (min !== undefined && v < min) fail(path, `must be at least ${min}`);
	if (max !== undefined && v > max) fail(path, `must be at most ${max}`);
	return v;
};
const bool = (v: unknown, path: string): boolean | undefined => {
	if (v === undefined) return undefined;
	if (typeof v !== 'boolean') fail(path, 'must be true or false');
	return v as boolean;
};
const oneOf = <T extends string>(v: unknown, options: readonly T[], path: string, optional = true): T | undefined => {
	if (v === undefined && optional) return undefined;
	if (!options.includes(v as T)) fail(path, `must be one of ${options.map((o) => `"${o}"`).join(', ')}`);
	return v as T;
};
/** Copies only the defined keys, so parsed objects carry no `undefined` fields. */
const compact = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

export function parseVideoEase(v: unknown, path: string): VideoEase | undefined {
	if (v === undefined) return undefined;
	if (Array.isArray(v)) {
		if (v.length !== 4 || !v.every((n) => typeof n === 'number' && Number.isFinite(n))) fail(path, 'must be four numbers [x1, y1, x2, y2] (CSS cubic-bezier)');
		if (v[0] < 0 || v[0] > 1 || v[2] < 0 || v[2] > 1) fail(path, 'must have x1 and x2 between 0 and 1');
		return [v[0], v[1], v[2], v[3]];
	}
	if (v && typeof v === 'object') {
		const o = v as Record<string, unknown>;
		const extra = Object.keys(o).filter((k) => k !== 'spring' && k !== 'span');
		if (!('spring' in o) || extra.length) fail(path, `must be a name, four numbers or { spring } (got ${extra.length ? `"${extra[0]}"` : 'no "spring"'})`);
		let spring: VideoSpringEase['spring'];
		if (typeof o.spring === 'string') spring = oneOf(o.spring, VIDEO_SPRING_PRESETS, `${path}.spring`)!;
		else if (o.spring && typeof o.spring === 'object') {
			const sp = o.spring as Record<string, unknown>;
			const positive = (k: string, d?: number) => {
				const x = sp[k] ?? d;
				if (typeof x !== 'number' || !Number.isFinite(x) || x <= 0) fail(`${path}.spring.${k}`, 'must be a number above 0');
				return x as number;
			};
			const unknown = Object.keys(sp).find((k) => !['stiffness', 'damping', 'mass'].includes(k));
			if (unknown) fail(`${path}.spring`, `has an unknown field "${unknown}" (it takes stiffness, damping and mass)`);
			spring = { stiffness: positive('stiffness'), damping: positive('damping'), ...(sp.mass !== undefined ? { mass: positive('mass') } : {}) };
		} else return fail(`${path}.spring`, `must be a preset (${VIDEO_SPRING_PRESETS.map((x) => `"${x}"`).join(', ')}) or { stiffness, damping, mass }`);
		if (o.span === undefined) return { spring };
		const span = o.span as number[];
		if (!Array.isArray(span) || span.length !== 2 || !span.every((x) => typeof x === 'number' && Number.isFinite(x)) || !(span[0] >= 0 && span[0] < span[1] && span[1] <= 1)) fail(`${path}.span`, 'must be [from, to] with 0 <= from < to <= 1');
		return { spring, span: [span[0], span[1]] };
	}
	return oneOf(v, VIDEO_EASE_NAMES, path)! as VideoEase;
}

/**
 * Keyframes `{ keys: [{ t, v, ease }] }`: at least one key, in time order (clip-relative ms; two
 * at one time make a jump), each value within `range`.
 */
export function parseVideoKeyframes(v: unknown, path: string, { min, max }: { min?: number; max?: number } = {}): VideoKeyframes {
	if (!isObject(v)) return fail(path, 'must be a number or keyframes { keys: [{ t, v, ease }] }');
	for (const key of Object.keys(v)) if (key !== 'keys') fail(`${path}.${key}`, 'is not a keyframes field (keys)');
	if (!Array.isArray(v.keys) || !v.keys.length) fail(`${path}.keys`, 'must be an array of at least one key { t, v, ease }');
	const keys = (v.keys as unknown[]).map((k, i): VideoKey => {
		const at = `${path}.keys[${i}]`;
		if (!isObject(k)) return fail(at, 'must be an object { t, v, ease }');
		for (const key of Object.keys(k)) if (!['t', 'v', 'ease'].includes(key)) fail(`${at}.${key}`, 'is not a key field (t, v, ease)');
		return compact({ t: num(k.t, `${at}.t`)!, v: num(k.v, `${at}.v`, { min, max })!, ease: parseVideoEase(k.ease, `${at}.ease`) });
	});
	for (let i = 1; i < keys.length; i++) {
		if (keys[i].t < keys[i - 1].t) fail(`${path}.keys[${i}].t`, `must not be before the key before (${keys[i - 1].t} ms); keys go in time order`);
		if (i >= 2 && keys[i].t === keys[i - 2].t) fail(`${path}.keys[${i}].t`, `is the third key at ${keys[i].t} ms; a time takes one key, or two for a jump (the value just before, then the value after)`);
	}
	return { keys };
}

/** A number within `range`, or keyframes for one. */
export function parseVideoAnimatable(v: unknown, path: string, range: { min?: number; max?: number; optional?: boolean } = {}): VideoAnimatable | undefined {
	if (v === undefined && range.optional) return undefined;
	const { min, max } = range;
	if (isObject(v)) return parseVideoKeyframes(v, path, { min, max });
	return num(v, path, { min, max });
}

export function parseVideoTransform(v: unknown, path: string): VideoTransform | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object { x, y, scale, rotation }');
	for (const key of Object.keys(v)) if (!['x', 'y', 'scale', 'rotation'].includes(key)) fail(`${path}.${key}`, 'is not a transform field (x, y, scale, rotation)');
	return compact({
		x: parseVideoAnimatable(v.x, `${path}.x`, { optional: true }),
		y: parseVideoAnimatable(v.y, `${path}.y`, { optional: true }),
		scale: parseVideoAnimatable(v.scale, `${path}.scale`, { optional: true, min: 0 }),
		rotation: parseVideoAnimatable(v.rotation, `${path}.rotation`, { optional: true })
	});
}

export function parseVideoTimeRemap(v: unknown, speed: unknown, path: string): VideoKeyframes | undefined {
	if (v === undefined) return undefined;
	const remap = parseVideoAnimatable(v, path, { optional: true, min: 0 });
	if (typeof remap === 'number' || remap === undefined) return fail(path, 'must be keyframes { keys: [{ t, v, ease }] } (v: ms of source after the in point)');
	if (speed !== undefined && speed !== 1) fail(path, 'cannot be used with a speed; a ramp sets the speed itself (remove "speed")');
	for (let i = 1; i < remap.keys.length; i++) if (remap.keys[i].t === remap.keys[i - 1].t) fail(`${path}.keys[${i}].t`, `must be later than the key before (${remap.keys[i - 1].t} ms); a speed ramp has one key per time`);
	try {
		checkVideoTimeRemap(remap, path);
	} catch (e) {
		throw new Error((e as Error).message.replace(/\.?$/, '.'));
	}
	return remap;
}

export function parseVideoClipAnimation(v: unknown, path: string, exit = path.endsWith('animateOut')): VideoClipAnimation | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, `must be an object { effect, duration, ease${exit ? ', at' : ''} }`);
	const fields = exit ? ['effect', 'duration', 'ease', 'at'] : ['effect', 'duration', 'ease'];
	const unknown = Object.keys(v).find((k) => !fields.includes(k));
	if (unknown) fail(`${path}.${unknown}`, unknown === 'at' ? 'is only for exits (animateOut): an entrance always starts at the clip\'s start' : `is not an animation field (${fields.join(', ')})`);
	const effect = oneOf(v.effect, VIDEO_CLIP_ANIMATION_EFFECTS, `${path}.effect`, false)!;
	const ease = parseVideoEase(v.ease, `${path}.ease`);
	if (effect === 'fade' && isVideoSpringEase(ease)) fail(`${path}.ease`, 'is a spring, which would overshoot the fade\'s opacity; give a fade a named ease or cubic-bezier points, or pick a moving effect (rise, zoom, pop...) for a spring');
	return compact({ effect, duration: num(v.duration, `${path}.duration`, { optional: true, positive: true }), ease, at: exit ? num(v.at, `${path}.at`, { optional: true, min: 0 }) : undefined });
}

/** A clip's elastic stretch (#650): `{ start, end, length }` in ms, 0 ≤ start ≤ end ≤ length. */
export function parseVideoClipStretch(v: unknown, path: string, type: string): VideoClipStretch | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object { start, end, length } in ms');
	const unknown = Object.keys(v).find((k) => !['start', 'end', 'length'].includes(k));
	if (unknown) fail(`${path}.${unknown}`, 'is not a stretch field (start, end, length)');
	if (!(VIDEO_STRETCH_CLIP_TYPES as readonly string[]).includes(type)) fail(path, `is not for ${type} clips, which play their source; only ${VIDEO_STRETCH_CLIP_TYPES.join(', ')} clips stretch elastically`);
	const length = num(v.length, `${path}.length`, { positive: true })!;
	const start = num(v.start, `${path}.start`, { min: 0 })!;
	const end = num(v.end, `${path}.end`, { min: 0 })!;
	if (start > end) fail(path, `has its intro ending at ${start} ms, after its outro starts at ${end} ms; "start" must be at or before "end"`);
	if (end > length) fail(`${path}.end`, `must be at most the authored length, ${length} ms`);
	return { start, end, length };
}

/** A title's reference frame size (#650): `{ width, height }` in pixels. */
export function parseVideoReference(v: unknown, path: string): { width: number; height: number } | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be { width, height } in pixels');
	const unknown = Object.keys(v).find((k) => k !== 'width' && k !== 'height');
	if (unknown) fail(`${path}.${unknown}`, 'is not a reference field (width, height)');
	return { width: num(v.width, `${path}.width`, { positive: true })!, height: num(v.height, `${path}.height`, { positive: true })! };
}

export function parseVideoGrade(v: unknown, path: string): VideoGrade | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object such as { exposure, contrast, saturation }');
	const known = new Set([...VIDEO_GRADE_CONTROLS.map((c) => c.key as string), 'lut']);
	const unknown = Object.keys(v).find((k) => !known.has(k));
	if (unknown) fail(`${path}.${unknown}`, `is not a grade setting; use ${[...known].join(', ')}`);
	return compact({ ...Object.fromEntries(VIDEO_GRADE_CONTROLS.map((c) => [c.key, num(v[c.key], `${path}.${c.key}`, { optional: true, min: c.min, max: c.max })])), lut: parseVideoGradeLut(v.lut, `${path}.lut`) }) as VideoGrade;
}

export function parseVideoGradeLut(v: unknown, path: string): VideoGradeLut | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object { src, strength } naming a .cube file');
	const unknown = Object.keys(v).find((k) => !['src', 'strength', 'name', 'preserveSkinTones'].includes(k));
	if (unknown) fail(`${path}.${unknown}`, 'is not a LUT setting; use src, strength, name, preserveSkinTones');
	return compact({ src: str(v.src, `${path}.src`)!, strength: num(v.strength, `${path}.strength`, { optional: true, min: 0, max: 1 }), name: str(v.name, `${path}.name`, true), preserveSkinTones: num(v.preserveSkinTones, `${path}.preserveSkinTones`, { optional: true, min: 0, max: 1 }) });
}

const MASK_KEYS = ['shape', 'x', 'y', 'width', 'height', 'rotation', 'feather', 'cornerRadius', 'inverted', 'points'];

/** A clip mask `{ shape, x, y, width, height, rotation, feather, cornerRadius, inverted, points }` (see `VideoClipMask`). */
export function parseVideoClipMask(v: unknown, path: string): VideoClipMask | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object such as { shape: "ellipse", x: 0.5, y: 0.5, width: 0.4, height: 0.6, feather: 20 }');
	const unknown = Object.keys(v).find((k) => !MASK_KEYS.includes(k));
	if (unknown) fail(`${path}.${unknown}`, `is not a mask setting; use ${MASK_KEYS.join(', ')}`);
	const shape = oneOf(v.shape, VIDEO_MASK_SHAPES, `${path}.shape`, false)!;
	let points: { x: number; y: number }[] | undefined;
	if (v.points !== undefined) {
		if (shape !== 'polygon') fail(`${path}.points`, 'is only for polygon masks');
		if (!Array.isArray(v.points) || v.points.length < 3) fail(`${path}.points`, 'must be a list of at least 3 { x, y } points');
		points = (v.points as unknown[]).map((p, i) => {
			if (!isObject(p)) return fail(`${path}.points[${i}]`, 'must be an object { x, y }');
			return { x: num(p.x, `${path}.points[${i}].x`)!, y: num(p.y, `${path}.points[${i}].y`)! };
		});
	} else if (shape === 'polygon') fail(`${path}.points`, 'is required for a polygon mask: at least 3 { x, y } points as fractions of the picture');
	return compact({
		shape,
		x: num(v.x, `${path}.x`, { optional: true }),
		y: num(v.y, `${path}.y`, { optional: true }),
		width: num(v.width, `${path}.width`, { optional: true, min: 0 }),
		height: num(v.height, `${path}.height`, { optional: true, min: 0 }),
		rotation: num(v.rotation, `${path}.rotation`, { optional: true }),
		feather: num(v.feather, `${path}.feather`, { optional: true, min: 0 }),
		cornerRadius: num(v.cornerRadius, `${path}.cornerRadius`, { optional: true, min: 0, max: 1 }),
		inverted: bool(v.inverted, `${path}.inverted`),
		points
	});
}

export function parseVideoTransition(v: unknown, path: string): VideoTransition | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object { type, duration }');
	const type = oneOf(v.type, VIDEO_TRANSITION_TYPES, `${path}.type`, false)!;
	if (type === 'effect' && v.effect === undefined) fail(`${path}.effect`, 'is required for an effect transition: { effect: "<effect id>", values }');
	if (type !== 'effect' && v.effect !== undefined) fail(`${path}.effect`, 'is only for transitions of type "effect"');
	if (type !== 'luma-map' && v.luma !== undefined) fail(`${path}.luma`, 'is only for transitions of type "luma-map"');
	return compact({
		type,
		duration: num(v.duration, `${path}.duration`, { positive: true })!,
		color: str(v.color, `${path}.color`, true),
		direction: oneOf(v.direction, VIDEO_WIPE_DIRECTIONS, `${path}.direction`),
		audioCurve: oneOf(v.audioCurve, VIDEO_FADE_CURVES, `${path}.audioCurve`),
		effect: v.effect === undefined ? undefined : parseVideoEffectRef(v.effect, `${path}.effect`, false),
		luma: v.luma === undefined ? undefined : parseVideoLumaMap(v.luma, `${path}.luma`)
	});
}

const isEffectValue = (x: unknown) =>
	typeof x === 'string' || typeof x === 'boolean' || (typeof x === 'number' && Number.isFinite(x)) || (Array.isArray(x) && x.every((n) => typeof n === 'number' && Number.isFinite(n)));

/**
 * Effect control values: plain values (numbers, strings, switches, number lists) or, when
 * `keyframes` is allowed, keyframes for numbers. Only their shape is checked here; the effect's
 * control schema needs the provider (`resolveEffectValues`).
 */
export function parseVideoEffectValues(v: unknown, path: string, keyframes = true): VideoEffectValues | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object of control values from describe_effect');
	const out: VideoEffectValues = {};
	for (const [k, x] of Object.entries(v)) {
		if (isEffectValue(x)) out[k] = Array.isArray(x) ? [...x] : x;
		else if (keyframes && isObject(x)) out[k] = parseVideoKeyframes(x, `${path}.${k}`);
		else fail(`${path}.${k}`, keyframes ? 'must be a number, string, true / false, a list of numbers, or keyframes { keys }' : 'must be a number, string, true / false or a list of numbers');
	}
	return out;
}

/** `{ effect, provider, name, values }`. */
export function parseVideoEffectRef(v: unknown, path: string, keyframes = true): VideoEffectRef {
	if (!isObject(v)) return fail(path, 'must be an object { effect, values }');
	const unknown = Object.keys(v).find((k) => !['effect', 'provider', 'name', 'values'].includes(k));
	if (unknown) fail(`${path}.${unknown}`, 'is not an effect field; use effect, provider, name, values');
	return compact({ effect: str(v.effect, `${path}.effect`)!, provider: str(v.provider, `${path}.provider`, true), name: str(v.name, `${path}.name`, true), values: parseVideoEffectValues(v.values, `${path}.values`, keyframes) });
}

/** A clip's effect stack: unique ids, each `{ id, effect, provider, name, enabled, opacity, values }`. */
export function parseVideoClipEffects(v: unknown, path: string): VideoClipEffect[] | undefined {
	if (v === undefined) return undefined;
	if (!Array.isArray(v)) return fail(path, 'must be a list of effects { id, effect, values }');
	const ids = new Set<string>();
	const out = v.map((e, i): VideoClipEffect => {
		const at = `${path}[${i}]`;
		if (!isObject(e)) return fail(at, 'must be an object { id, effect, values }');
		const unknown = Object.keys(e).find((k) => !['id', 'effect', 'provider', 'name', 'values', 'enabled', 'opacity'].includes(k));
		if (unknown) fail(`${at}.${unknown}`, 'is not a clip effect field; use id, effect, provider, name, values, enabled, opacity');
		const id = str(e.id, `${at}.id`)!;
		if (ids.has(id)) fail(`${at}.id`, `repeats "${id}"; each effect on a clip needs its own id`);
		ids.add(id);
		const { effect, provider, name, values } = parseVideoEffectRef({ effect: e.effect, provider: e.provider, name: e.name, values: e.values }, at);
		return compact({ id, effect, provider, name, values, enabled: bool(e.enabled, `${at}.enabled`), opacity: parseVideoAnimatable(e.opacity, `${at}.opacity`, { optional: true, min: 0, max: 1 }) });
	});
	return out.length ? out : undefined;
}

export function parseVideoTranscriptWords(v: unknown, path: string): VideoTranscriptWord[] | undefined {
	if (v === undefined) return undefined;
	if (!Array.isArray(v)) return fail(path, 'must be an array of { word, start, end } (ms in the source)');
	const words = v.map((w, i) => {
		if (!isObject(w)) return fail(`${path}[${i}]`, 'must be an object { word, start, end }');
		const word = str(w.word, `${path}[${i}].word`)!;
		const start = num(w.start, `${path}[${i}].start`, { min: 0 })!;
		const end = num(w.end, `${path}[${i}].end`, { min: start })!;
		const speaker = str(w.speaker, `${path}[${i}].speaker`, true);
		return speaker === undefined ? { word, start, end } : { word, start, end, speaker };
	});
	return words.sort((a, b) => a.start - b.start);
}

/** An asset's speaker table: `[{ id, name }]` with unique ids (#557). */
export function parseVideoSpeakers(v: unknown, path: string): VideoSpeaker[] | undefined {
	if (v === undefined) return undefined;
	if (!Array.isArray(v)) return fail(path, 'must be a list of speakers { id, name }');
	const ids = new Set<string>();
	return v.map((s, i) => {
		const at = `${path}[${i}]`;
		if (!isObject(s)) return fail(at, 'must be an object { id, name }');
		const unknown = Object.keys(s).find((k) => k !== 'id' && k !== 'name');
		if (unknown) fail(`${at}.${unknown}`, 'is not a speaker field; use id, name');
		const id = str(s.id, `${at}.id`)!;
		if (ids.has(id)) fail(`${at}.id`, `repeats "${id}"; each speaker needs its own id`);
		ids.add(id);
		return { id, name: str(s.name, `${at}.name`)! };
	});
}

export function parseVideoAsset(v: unknown, path = 'asset'): VideoAsset {
	if (!isObject(v)) return fail(path, 'must be an object');
	const kind = oneOf(v.kind, ['video', 'audio', 'image'] as const, `${path}.kind`, false)!;
	const asset: VideoAsset = compact({
		id: str(v.id, `${path}.id`)!,
		kind,
		src: str(v.src, `${path}.src`)!,
		name: str(v.name, `${path}.name`, true),
		duration: num(v.duration, `${path}.duration`, { optional: true, positive: true }),
		width: num(v.width, `${path}.width`, { optional: true, positive: true }),
		height: num(v.height, `${path}.height`, { optional: true, positive: true }),
		hasAudio: bool(v.hasAudio, `${path}.hasAudio`),
		poster: str(v.poster, `${path}.poster`, true),
		transcript: parseVideoTranscriptWords(v.transcript, `${path}.transcript`),
		speakers: parseVideoSpeakers(v.speakers, `${path}.speakers`),
		events: parseVideoInputEvents(v.events, `${path}.events`),
		proxies: parseVideoAssetProxies(v.proxies, `${path}.proxies`)
	});
	if (kind !== 'video' && asset.proxies) fail(`${path}.proxies`, 'are only for video assets');
	if (kind === 'image' && asset.transcript) fail(`${path}.transcript`, 'is only for video and audio assets');
	if (kind === 'image' && asset.speakers) fail(`${path}.speakers`, 'are only for video and audio assets');
	if (kind === 'image' && asset.events) fail(`${path}.events`, 'are only for video and audio assets (a still has no time for them to happen in)');
	if (kind === 'image' && asset.duration !== undefined) fail(`${path}.duration`, 'is only for video and audio assets');
	return asset;
}

export function parseVideoAssetProxies(v: unknown, path: string): VideoAssetProxy[] | undefined {
	if (v === undefined) return undefined;
	if (!Array.isArray(v)) return fail(path, 'must be a list of { scale, src }');
	const out = v.map((p, i) => {
		const at = `${path}[${i}]`;
		if (!isObject(p)) return fail(at, 'must be an object { scale, src }');
		const unknown = Object.keys(p).find((k) => !['scale', 'src', 'width', 'height'].includes(k));
		if (unknown) fail(`${at}.${unknown}`, 'is not a proxy setting; use scale, src, width, height');
		const scale = num(p.scale, `${at}.scale`, { positive: true })!;
		if (scale >= 1) fail(`${at}.scale`, 'must be less than 1 (0.5 is half size)');
		return compact({ scale, src: str(p.src, `${at}.src`)!, width: num(p.width, `${at}.width`, { optional: true, positive: true }), height: num(p.height, `${at}.height`, { optional: true, positive: true }) });
	});
	const scales = new Set<number>();
	for (const [i, p] of out.entries()) {
		if (scales.has(p.scale)) fail(`${path}[${i}].scale`, `repeats ${p.scale}; give each proxy its own scale`);
		scales.add(p.scale);
	}
	return out.length ? out : undefined;
}

const CAMERA_KEYS = ['in', 'during', 'from', 'framing', 'ease', 'base', 'blur', 'blurAngle'];

function parseCameraFraming(v: unknown, path: string): VideoCameraFraming | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object { zoom, x, y }');
	const unknown = Object.keys(v).find((k) => !['zoom', 'x', 'y'].includes(k));
	if (unknown) fail(`${path}.${unknown}`, 'is not a framing field (zoom, x, y)');
	return compact({ zoom: num(v.zoom, `${path}.zoom`, { optional: true, positive: true }), x: num(v.x, `${path}.x`, { optional: true }), y: num(v.y, `${path}.y`, { optional: true }) });
}

function parseCameraMove(v: unknown, path: string, hold: boolean): CameraMoveSpec | undefined {
	if (v === undefined) return undefined;
	if (typeof v === 'string' && v) return v;
	if (!isObject(v) || typeof v.move !== 'string' || !v.move) return fail(path, 'must be a camera move\'s id, or { move, ms, preset, values }');
	const unknown = Object.keys(v).find((k) => !['move', 'ms', 'preset', 'values'].includes(k));
	if (unknown) fail(`${path}.${unknown}`, 'is not a camera move field (move, ms, preset, values)');
	if (hold && v.ms !== undefined) fail(`${path}.ms`, 'is not for a hold move, which plays across the rest of the clip');
	if (v.values !== undefined && !isObject(v.values)) fail(`${path}.values`, 'must be an object of the move\'s control values');
	return compact({ move: v.move, ms: num(v.ms, `${path}.ms`, { optional: true, min: 0 }), preset: str(v.preset, `${path}.preset`, true), values: v.values as Record<string, EffectValue> | undefined });
}

/** A clip's camera moves `{ in, during, from, framing, base }` (see `VideoClipCamera`). */
export function parseVideoClipCamera(v: unknown, path: string): VideoClipCamera | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object { in, during, from, framing, base }');
	const unknown = Object.keys(v).find((k) => !CAMERA_KEYS.includes(k));
	if (unknown) fail(`${path}.${unknown}`, `is not a camera field; use ${CAMERA_KEYS.join(', ')}`);
	if (v.in === undefined && v.during === undefined) fail(path, 'names no move: give "in", "during" or both, or remove the camera');
	if (v.ease !== undefined && v.in === undefined) fail(`${path}.ease`, 'retimes the move in, and there is none; set an "in" move or leave "ease" out');
	if (!isObject(v.base)) fail(`${path}.base`, 'must be the clip\'s transform before the moves were baked, { x, y, scale, rotation } as numbers');
	const base = v.base as Record<string, unknown>;
	const extra = Object.keys(base).find((k) => !['x', 'y', 'scale', 'rotation'].includes(k));
	if (extra) fail(`${path}.base.${extra}`, 'is not a transform field (x, y, scale, rotation)');
	return compact({
		in: parseCameraMove(v.in, `${path}.in`, false),
		during: parseCameraMove(v.during, `${path}.during`, true),
		from: parseCameraFraming(v.from, `${path}.from`),
		framing: parseCameraFraming(v.framing, `${path}.framing`),
		ease: parseVideoEase(v.ease, `${path}.ease`),
		base: compact({ x: num(base.x, `${path}.base.x`, { optional: true }), y: num(base.y, `${path}.base.y`, { optional: true }), scale: num(base.scale, `${path}.base.scale`, { optional: true, min: 0 }), rotation: num(base.rotation, `${path}.base.rotation`, { optional: true }) }),
		blur: parseVideoAnimatable(v.blur, `${path}.blur`, { optional: true, min: 0 }),
		blurAngle: parseVideoAnimatable(v.blurAngle, `${path}.blurAngle`, { optional: true, min: -360, max: 360 })
	}) as VideoClipCamera;
}

export function parseVideoClip(v: unknown, path = 'clip'): VideoClip {
	if (!isObject(v)) return fail(path, 'must be an object');
	const type = oneOf(v.type ?? 'media', VIDEO_CLIP_TYPES, `${path}.type`, false)!;
	const base = {
		id: str(v.id, `${path}.id`)!,
		name: str(v.name, `${path}.name`, true),
		start: num(v.start, `${path}.start`, { min: 0 })!,
		duration: num(v.duration, `${path}.duration`, { positive: true })!,
		opacity: parseVideoAnimatable(v.opacity, `${path}.opacity`, { optional: true, min: 0, max: 1 }),
		transform: parseVideoTransform(v.transform, `${path}.transform`),
		fit: oneOf(v.fit, VIDEO_FITS, `${path}.fit`),
		blend: oneOf(v.blend, VIDEO_BLEND_MODES, `${path}.blend`),
		grade: parseVideoGrade(v.grade, `${path}.grade`),
		animateIn: parseVideoClipAnimation(v.animateIn, `${path}.animateIn`),
		animateOut: parseVideoClipAnimation(v.animateOut, `${path}.animateOut`),
		fadeIn: num(v.fadeIn, `${path}.fadeIn`, { optional: true, min: 0 }),
		fadeOut: num(v.fadeOut, `${path}.fadeOut`, { optional: true, min: 0 }),
		transition: parseVideoTransition(v.transition, `${path}.transition`),
		effects: parseVideoClipEffects(v.effects, `${path}.effects`),
		mask: parseVideoClipMask(v.mask, `${path}.mask`),
		camera: parseVideoClipCamera(v.camera, `${path}.camera`),
		motionBlur: parseVideoClipMotionBlur(v.motionBlur, `${path}.motionBlur`),
		stretch: parseVideoClipStretch(v.stretch, `${path}.stretch`, type)
	};
	if (type === 'media')
		return compact({
			type,
			...base,
			asset: str(v.asset, `${path}.asset`)!,
			in: num(v.in, `${path}.in`, { optional: true, min: 0 }),
			speed: num(v.speed, `${path}.speed`, { optional: true, min: 0.05, max: 20 }),
			volume: parseVideoAnimatable(v.volume, `${path}.volume`, { optional: true, min: 0, max: 4 }),
			muted: bool(v.muted, `${path}.muted`),
			timeRemap: parseVideoTimeRemap(v.timeRemap, v.speed, `${path}.timeRemap`),
			fadeInCurve: oneOf(v.fadeInCurve, VIDEO_FADE_CURVES, `${path}.fadeInCurve`),
			fadeOutCurve: oneOf(v.fadeOutCurve, VIDEO_FADE_CURVES, `${path}.fadeOutCurve`),
			cursor: parseVideoCursorStyle(v.cursor, `${path}.cursor`),
			regions: parseVideoRegionMasks(v.regions, `${path}.regions`)
		});
	if (type === 'sequence') {
		// The sound and pictures of a sequence are not re-timed yet, so a compound plays at normal speed.
		for (const key of ['speed', 'timeRemap'])
			if (v[key] !== undefined && !(key === 'speed' && v[key] === 1)) fail(`${path}.${key}`, 'is not supported on a compound clip (type "sequence"), which plays its sequence at normal speed; remove it, or change the speed of the clips inside the sequence');
		return compact({
			type,
			...base,
			sequence: str(v.sequence, `${path}.sequence`)!,
			in: num(v.in, `${path}.in`, { optional: true, min: 0 }),
			volume: parseVideoAnimatable(v.volume, `${path}.volume`, { optional: true, min: 0, max: 4 }),
			muted: bool(v.muted, `${path}.muted`),
			fadeInCurve: oneOf(v.fadeInCurve, VIDEO_FADE_CURVES, `${path}.fadeInCurve`),
			fadeOutCurve: oneOf(v.fadeOutCurve, VIDEO_FADE_CURVES, `${path}.fadeOutCurve`)
		});
	}
	if (type === 'text')
		return compact({
			type,
			...base,
			text: str(v.text, `${path}.text`)!,
			color: str(v.color, `${path}.color`, true),
			fontSize: num(v.fontSize, `${path}.fontSize`, { optional: true, positive: true }),
			fontFamily: str(v.fontFamily, `${path}.fontFamily`, true),
			fontWeight: num(v.fontWeight, `${path}.fontWeight`, { optional: true, min: 100, max: 1000 }),
			background: str(v.background, `${path}.background`, true),
			anchor: oneOf(v.anchor, VIDEO_TEXT_ANCHORS, `${path}.anchor`),
			margin: num(v.margin, `${path}.margin`, { optional: true, min: 0 }),
			reference: parseVideoReference(v.reference, `${path}.reference`),
			keystroke: str(v.keystroke, `${path}.keystroke`, true),
			caption: parseVideoCaptionCue(v.caption, `${path}.caption`)
		});
	if (type === 'adjustment') {
		const scope = oneOf(v.scope, VIDEO_ADJUSTMENT_SCOPES, `${path}.scope`);
		const targetTrack = str(v.targetTrack, `${path}.targetTrack`, true);
		if (scope === 'track' && !targetTrack) fail(`${path}.targetTrack`, 'is required when scope is "track": the id of the track whose pictures the adjustment changes');
		if (targetTrack !== undefined && scope !== 'track') fail(`${path}.targetTrack`, 'is only for scope "track"');
		return compact({ type, ...base, scope, targetTrack });
	}
	if (type === 'effect') {
		const ref = parseVideoEffectRef({ effect: v.effect, provider: v.provider, name: v.name === undefined ? undefined : v.name, values: v.values }, path);
		return compact({ type, ...base, ...ref, name: base.name });
	}
	return compact({ type, ...base, color: str(v.color, `${path}.color`)! });
}

export function parseVideoTrack(v: unknown, path = 'track'): VideoTrack {
	if (!isObject(v)) return fail(path, 'must be an object');
	if (v.clips !== undefined && !Array.isArray(v.clips)) fail(`${path}.clips`, 'must be an array');
	return compact({
		id: str(v.id, `${path}.id`)!,
		kind: oneOf(v.kind, ['video', 'audio'] as const, `${path}.kind`, false)!,
		name: str(v.name, `${path}.name`, true),
		muted: bool(v.muted, `${path}.muted`),
		hidden: bool(v.hidden, `${path}.hidden`),
		locked: bool(v.locked, `${path}.locked`),
		syncLocked: bool(v.syncLocked, `${path}.syncLocked`),
		volume: num(v.volume, `${path}.volume`, { optional: true, min: 0, max: 4 }),
		keystrokes: parseVideoKeystrokeStyle(v.keystrokes, `${path}.keystrokes`),
		captions: parseVideoCaptionStyle(v.captions, `${path}.captions`),
		clips: ((v.clips ?? []) as unknown[]).map((c, i) => parseVideoClip(c, `${path}.clips[${i}]`))
	});
}

/** A nested sequence `{ id, name, tracks }` (see `VideoSequence`). */
export function parseVideoSequence(v: unknown, path = 'sequence'): VideoSequence {
	if (!isObject(v)) return fail(path, 'must be an object { id, name, tracks }');
	if (v.tracks !== undefined && !Array.isArray(v.tracks)) fail(`${path}.tracks`, 'must be an array');
	const sequence: VideoSequence = compact({
		id: str(v.id, `${path}.id`)!,
		name: str(v.name, `${path}.name`, true),
		tracks: ((v.tracks ?? []) as unknown[]).map((t, i) => parseVideoTrack(t, `${path}.tracks[${i}]`))
	});
	const seen = new Set<string>();
	for (const t of sequence.tracks) {
		if (seen.has(t.id)) throw new Error(`Two tracks in sequence "${sequence.id}" share the id "${t.id}"; ids must be unique.`);
		seen.add(t.id);
	}
	return sequence;
}

export function parseVideoMarker(v: unknown, path = 'marker'): VideoMarker {
	if (!isObject(v)) return fail(path, 'must be an object');
	return compact({ id: str(v.id, `${path}.id`)!, time: num(v.time, `${path}.time`, { min: 0 })!, label: str(v.label, `${path}.label`, true), color: str(v.color, `${path}.color`, true) });
}

/** Rejects fields a layout object does not have, naming the first. */
const onlyKeys = (v: Record<string, unknown>, keys: readonly string[], path: string) => {
	const unknown = Object.keys(v).find((k) => !keys.includes(k));
	if (unknown) fail(`${path}.${unknown}`, `is not a field here; use ${keys.join(', ')}`);
};

/**
 * One layout range (#556): `{ id, start, end, type, screen, camera, overlay, split, transition }`,
 * every option checked against `VIDEO_LAYOUT_LIMITS`. Whether `screen` and `camera` name real
 * tracks or clips is left to `checkVideoProject` (and checked by the edit that sets a range).
 */
export function parseVideoLayoutRange(v: unknown, path = 'layout'): VideoLayoutRange {
	if (!isObject(v)) return fail(path, 'must be an object { id, start, end, type, screen, camera }');
	onlyKeys(v, ['id', 'start', 'end', 'type', 'screen', 'camera', 'overlay', 'split', 'transition'], path);
	const L = VIDEO_LAYOUT_LIMITS;
	const start = num(v.start, `${path}.start`, { min: 0 })!;
	const end = num(v.end, `${path}.end`)!;
	if (!(end > start)) fail(`${path}.end`, `must be after the start (${start} ms)`);
	const screen = str(v.screen, `${path}.screen`)!;
	const camera = str(v.camera, `${path}.camera`)!;
	if (screen === camera) fail(`${path}.camera`, `names "${camera}", the same as the screen; bind the camera to another track or clip`);
	let overlay: VideoLayoutOverlay | undefined;
	if (v.overlay !== undefined) {
		const o = v.overlay;
		const at = `${path}.overlay`;
		if (!isObject(o)) return fail(at, 'must be an object');
		onlyKeys(o, ['anchor', 'margin', 'size', 'shape', 'radius', 'aspect', 'shrinkWhenZoomed', 'shrinkTo'], at);
		overlay = compact({
			anchor: oneOf(o.anchor, VIDEO_LAYOUT_ANCHORS, `${at}.anchor`),
			margin: num(o.margin, `${at}.margin`, { optional: true, ...L.margin }),
			size: num(o.size, `${at}.size`, { optional: true, ...L.size }),
			shape: oneOf(o.shape, VIDEO_LAYOUT_SHAPES, `${at}.shape`),
			radius: num(o.radius, `${at}.radius`, { optional: true, ...L.radius }),
			aspect: num(o.aspect, `${at}.aspect`, { optional: true, ...L.aspect }),
			shrinkWhenZoomed: bool(o.shrinkWhenZoomed, `${at}.shrinkWhenZoomed`),
			shrinkTo: num(o.shrinkTo, `${at}.shrinkTo`, { optional: true, ...L.shrinkTo })
		});
	}
	let split: VideoLayoutSplit | undefined;
	if (v.split !== undefined) {
		const o = v.split;
		const at = `${path}.split`;
		if (!isObject(o)) return fail(at, 'must be an object');
		onlyKeys(o, ['direction', 'ratio', 'flip'], at);
		split = compact({ direction: oneOf(o.direction, VIDEO_LAYOUT_SPLIT_DIRECTIONS, `${at}.direction`), ratio: num(o.ratio, `${at}.ratio`, { optional: true, ...L.ratio }), flip: bool(o.flip, `${at}.flip`) });
	}
	let transition: VideoLayoutTransition | undefined;
	if (v.transition !== undefined) {
		const o = v.transition;
		const at = `${path}.transition`;
		if (!isObject(o)) return fail(at, 'must be an object { duration, ease }');
		onlyKeys(o, ['duration', 'ease'], at);
		transition = compact({ duration: num(o.duration, `${at}.duration`, { positive: true, max: L.transition.max })!, ease: parseVideoEase(o.ease, `${at}.ease`) });
	}
	return compact({ id: str(v.id, `${path}.id`)!, start, end, type: oneOf(v.type, VIDEO_LAYOUT_TYPES, `${path}.type`, false)!, screen, camera, overlay, split, transition });
}

/** A project's layout ranges: each checked, sorted by start, with unique ids and no two overlapping. */
export function parseVideoLayouts(v: unknown, path = 'layouts'): VideoLayoutRange[] | undefined {
	if (v === undefined) return undefined;
	if (!Array.isArray(v)) return fail(path, 'must be a list of layout ranges');
	if (!v.length) return undefined;
	const ranges = v.map((r, i) => parseVideoLayoutRange(r, `${path}[${i}]`));
	const seen = new Set<string>();
	ranges.forEach((r, i) => {
		if (seen.has(r.id)) fail(`${path}[${i}].id`, `repeats "${r.id}"; each layout range needs its own id`);
		seen.add(r.id);
	});
	const sorted = [...ranges].sort((a, b) => a.start - b.start);
	for (let i = 1; i < sorted.length; i++) {
		const a = sorted[i - 1];
		const b = sorted[i];
		if (b.start < a.end - 1e-6) fail(`${path}[${ranges.indexOf(b)}]`, `("${b.id}", ${b.start}-${b.end} ms) overlaps "${a.id}" (${a.start}-${a.end} ms); layout ranges cannot overlap, so start it at ${a.end} or end "${a.id}" at ${b.start}`);
	}
	return sorted;
}

/**
 * Reads a project from JSON text or an object, checking every field. Throws an error naming the
 * first bad field (`tracks[0].clips[2].duration must be greater than 0.`). Ids must be unique
 * within assets, tracks, sequences, clips (across the project and its sequences) and markers.
 * Overlaps, missing media and sequences, and sequences that contain themselves are left to
 * `checkVideoProject`, so a project with problems can still be opened and fixed.
 */
export function parseVideoProject(input: unknown): VideoProject {
	let v = input;
	if (typeof v === 'string') {
		try {
			v = JSON.parse(v);
		} catch (error) {
			throw new Error(`The project is not valid JSON: ${(error as Error).message}`);
		}
	}
	if (!isObject(v)) return fail('The project', 'must be an object');
	if (v.version !== undefined && v.version !== 1) fail('version', 'must be 1');
	for (const key of ['assets', 'tracks', 'sequences', 'markers']) if (v[key] !== undefined && !Array.isArray(v[key])) fail(key, 'must be an array');
	const project: VideoProject = compact({
		version: 1 as const,
		name: str(v.name, 'name', true),
		width: num(v.width, 'width', { positive: true })!,
		height: num(v.height, 'height', { positive: true })!,
		fps: num(v.fps ?? 30, 'fps', { positive: true, max: 240 })!,
		background: str(v.background, 'background', true),
		frame: parseVideoFrameStyle(v.frame, 'frame'),
		layouts: parseVideoLayouts(v.layouts, 'layouts'),
		motionBlur: parseVideoMotionBlur(v.motionBlur, 'motionBlur'),
		assets: ((v.assets ?? []) as unknown[]).map((a, i) => parseVideoAsset(a, `assets[${i}]`)),
		tracks: ((v.tracks ?? []) as unknown[]).map((t, i) => parseVideoTrack(t, `tracks[${i}]`)),
		sequences: v.sequences === undefined ? undefined : (v.sequences as unknown[]).map((q, i) => parseVideoSequence(q, `sequences[${i}]`)),
		markers: v.markers === undefined ? undefined : (v.markers as unknown[]).map((m, i) => parseVideoMarker(m, `markers[${i}]`))
	});
	const unique = (ids: string[], what: string) => {
		const seen = new Set<string>();
		for (const id of ids) {
			if (seen.has(id)) throw new Error(`Two ${what} share the id "${id}"; ids must be unique.`);
			seen.add(id);
		}
	};
	unique(project.assets.map((a) => a.id), 'assets');
	unique(project.tracks.map((t) => t.id), 'tracks');
	unique((project.sequences ?? []).map((q) => q.id), 'sequences');
	// Clip ids are unique across the project and every sequence, so an id names one clip.
	unique([...project.tracks, ...(project.sequences ?? []).flatMap((q) => q.tracks)].flatMap((t) => t.clips.map((c) => c.id)), 'clips');
	unique((project.markers ?? []).map((m) => m.id), 'markers');
	return project;
}

export interface CreateVideoProjectOptions {
	name?: string;
	/** Default 1920. */
	width?: number;
	/** Default 1080. */
	height?: number;
	/** Default 30. */
	fps?: number;
	background?: string;
}

/** An empty project with one video track (`v1`) and one audio track (`a1`). */
export function createVideoProject(options: CreateVideoProjectOptions = {}): VideoProject {
	return compact({
		version: 1 as const,
		name: options.name,
		width: options.width ?? 1920,
		height: options.height ?? 1080,
		fps: options.fps ?? 30,
		background: options.background,
		assets: [],
		tracks: [
			{ id: 'v1', kind: 'video' as const, name: 'Video 1', clips: [] },
			{ id: 'a1', kind: 'audio' as const, name: 'Audio 1', clips: [] }
		]
	});
}
