/**
 * Keyframes for a clip's opacity, volume and transform. A property is either a plain number or
 * `{ keys }`: values at clip-relative times (ms from the clip's start), each with the easing of the
 * segment that leaves it. Pure functions only, so previews, renders and exports agree.
 *
 * Easing is stored as CSS `cubic-bezier(x1, y1, x2, y2)` control points (named easings are the CSS
 * ones), which is also what After Effects / Lottie speed-and-influence handles convert to exactly,
 * or as a spring (`{ spring }`), which exports sample.
 */
import { SPRING_PRESETS, springAt, springSettleMs } from '../animation/easing.js';
import type { JsonSchema } from '../tools/schema.js';

/** The spring presets a video ease can name (the animation editor's `spring-*` presets). */
export const VIDEO_SPRING_PRESETS = ['gentle', 'quick', 'bouncy', 'slow'] as const;
export type VideoSpringPreset = (typeof VIDEO_SPRING_PRESETS)[number];

/**
 * A damped spring (`springAt`) stretched over the segment so it settles exactly at the next key,
 * whatever the segment's length: the shape is the spring's, the timing the keys'. Under-damped
 * springs overshoot the next value before settling on it.
 */
export interface VideoSpringEase {
	spring: VideoSpringPreset | { stiffness: number; damping: number; mass?: number };
	/**
	 * The part of the spring's curve this segment plays (0–1 of its settling time, default the
	 * whole). Splits set it so each half plays its own part of the same curve; leave it out.
	 */
	span?: [number, number];
}

/** How a segment moves from its key to the next: a named curve, `hold` (jump at the next key), CSS cubic-bezier points or a spring. */
export type VideoEase = 'linear' | 'hold' | 'ease-in' | 'ease-out' | 'ease-in-out' | [number, number, number, number] | VideoSpringEase;
export const VIDEO_EASE_NAMES = ['linear', 'hold', 'ease-in', 'ease-out', 'ease-in-out'] as const;

/** JSON Schema for a spring ease in tool arguments (see {@link VideoSpringEase}). */
export const VIDEO_SPRING_EASE_SCHEMA = {
	type: 'object',
	description: 'A spring that settles exactly at the next key, whatever the gap: gentle (soft, little overshoot), quick (snappy), bouncy (overshoots and wobbles), slow (long settle), or your own stiffness / damping / mass. Good for camera moves, zooms and pops.',
	properties: {
		spring: {
			anyOf: [
				{ type: 'string', enum: [...VIDEO_SPRING_PRESETS] },
				{
					type: 'object',
					properties: {
						stiffness: { type: 'number', exclusiveMinimum: 0, description: 'Spring stiffness (presets use 80-600; higher is snappier).' },
						damping: { type: 'number', exclusiveMinimum: 0, description: 'Damping (presets use 15-20; lower overshoots more).' },
						mass: { type: 'number', exclusiveMinimum: 0, description: 'Mass (default 1; higher is heavier and slower).' }
					},
					required: ['stiffness', 'damping'],
					additionalProperties: false
				}
			],
			description: 'A preset name or { stiffness, damping, mass }.'
		},
		span: { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 }, minItems: 2, maxItems: 2, description: 'Set by splits (the part of the curve this segment plays); leave it out.' }
	},
	required: ['spring'],
	additionalProperties: false
} as const;

/** JSON Schema for any video ease in tool arguments, with `description`. */
export const videoEaseSchema = (description: string): JsonSchema & { anyOf: readonly JsonSchema[] } => ({
	description,
	anyOf: [{ type: 'string', enum: [...VIDEO_EASE_NAMES] }, { type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 }, VIDEO_SPRING_EASE_SCHEMA as unknown as JsonSchema]
});

export const isVideoSpringEase = (ease: unknown): ease is VideoSpringEase => typeof ease === 'object' && ease !== null && !Array.isArray(ease) && 'spring' in ease;

/** Whether a segment with this ease moves in a straight line (linear or unset). */
export const isLinearVideoEase = (ease: VideoEase | undefined): boolean => ease === undefined || ease === 'linear';

/** A spring ease's parameters, as `springAt` takes them. */
export function videoSpringParams(ease: VideoSpringEase): { mass: number; stiffness: number; damping: number; velocity: number } {
	const s = ease.spring;
	if (typeof s === 'string') return { ...SPRING_PRESETS[`spring-${s}`] };
	return { mass: s.mass ?? 1, stiffness: s.stiffness, damping: s.damping, velocity: 0 };
}

/** The spring's position at `u` (0–1) of its settling time. */
function springCurve(ease: VideoSpringEase): (u: number) => number {
	const params = videoSpringParams(ease);
	const settle = springSettleMs(params);
	return (u) => springAt(params, (u * settle) / 1000);
}

function springProgress(ease: VideoSpringEase, p: number): number {
	const S = springCurve(ease);
	const [a, b] = ease.span ?? [0, 1];
	const from = S(a);
	const range = S(b) - from;
	// Normalised by where the span ends, so the segment lands exactly on the next key.
	return Math.abs(range) < 1e-12 ? p : (S(a + p * (b - a)) - from) / range;
}

export interface VideoKey {
	/** Clip-relative time (ms from the clip's start). */
	t: number;
	v: number;
	/** The segment from this key to the next (default linear). Ignored on the last key. */
	ease?: VideoEase;
}

export interface VideoKeyframes {
	/** In time order, at least one. Two keys at one time make a jump: the value just before, then the value from there on. */
	keys: VideoKey[];
}

/** A number, or keyframes for it. */
export type VideoAnimatable = number | VideoKeyframes;

/** The clip properties that can be keyframed: `opacity`, `volume` (media) and the transform's fields. */
export type VideoKeyframeProperty = 'opacity' | 'volume' | 'x' | 'y' | 'scale' | 'rotation';
export const VIDEO_KEYFRAME_PROPERTIES = ['opacity', 'volume', 'x', 'y', 'scale', 'rotation'] as const;
export const VIDEO_TRANSFORM_PROPERTIES = ['x', 'y', 'scale', 'rotation'] as const;

/** Each property's default and allowed range. */
export const VIDEO_KEYFRAME_LIMITS: Record<VideoKeyframeProperty, { default: number; min?: number; max?: number }> = {
	opacity: { default: 1, min: 0, max: 1 },
	volume: { default: 1, min: 0, max: 4 },
	x: { default: 0 },
	y: { default: 0 },
	scale: { default: 1, min: 0 },
	rotation: { default: 0 }
};

const NAMED: Record<'ease-in' | 'ease-out' | 'ease-in-out', [number, number, number, number]> = {
	'ease-in': [0.42, 0, 1, 1],
	'ease-out': [0, 0, 0.58, 1],
	'ease-in-out': [0.42, 0, 0.58, 1]
};

export const isVideoKeyframes = (v: unknown): v is VideoKeyframes => typeof v === 'object' && v !== null && Array.isArray((v as VideoKeyframes).keys);

/** The cubic-bezier points for an ease (`null` for linear and hold). */
export function videoEaseBezier(ease: VideoEase | undefined): [number, number, number, number] | null {
	if (ease === undefined || ease === 'linear' || ease === 'hold' || isVideoSpringEase(ease)) return null;
	return Array.isArray(ease) ? ease : NAMED[ease];
}

const bez = (a: number, b: number, s: number) => 3 * a * (1 - s) * (1 - s) * s + 3 * b * (1 - s) * s * s + s * s * s;
const bezSlope = (a: number, b: number, s: number) => 3 * a * (1 - s) * (1 - s) + 6 * (b - a) * (1 - s) * s + 3 * (1 - b) * s * s;

/** The curve parameter where a cubic-bezier's x is `x`: Newton's method, then bisection if that fails. */
function bezierParam(x1: number, x2: number, x: number): number {
	let s = x;
	for (let i = 0; i < 8; i++) {
		const err = bez(x1, x2, s) - x;
		if (Math.abs(err) < 1e-7) return s;
		const d = bezSlope(x1, x2, s);
		if (Math.abs(d) < 1e-6) break;
		s -= err / d;
		if (s < 0 || s > 1) break;
	}
	let lo = 0;
	let hi = 1;
	s = x;
	for (let i = 0; i < 60; i++) {
		const v = bez(x1, x2, s);
		if (Math.abs(v - x) < 1e-9) break;
		if (v < x) lo = s;
		else hi = s;
		s = (lo + hi) / 2;
	}
	return s;
}

/** How far (0–1 in, any y out) an ease has got at progress `p` (0–1) through its segment. */
export function videoEaseProgress(ease: VideoEase | undefined, p: number): number {
	if (p <= 0) return 0;
	if (p >= 1) return ease === 'hold' ? 0 : 1;
	if (ease === 'hold') return 0;
	if (isVideoSpringEase(ease)) return springProgress(ease, p);
	const b = videoEaseBezier(ease);
	if (!b) return p;
	return bez(b[1], b[3], bezierParam(b[0], b[2], p));
}

/** The index of the last key at or before `t` (-1 before the first). */
function keyBefore(keys: readonly VideoKey[], t: number): number {
	let lo = 0;
	let hi = keys.length - 1;
	if (t < keys[0].t) return -1;
	while (lo < hi) {
		const mid = (lo + hi + 1) >> 1;
		if (keys[mid].t <= t) lo = mid;
		else hi = mid - 1;
	}
	return lo;
}

/**
 * A property's value at clip-relative time `clipTime` (ms): the number itself, or the keys
 * interpolated (held before the first and after the last). `fallback` is used when it is unset.
 */
export function videoValueAt(prop: VideoAnimatable | undefined, clipTime: number, fallback = 0): number {
	if (prop === undefined) return fallback;
	if (typeof prop === 'number') return prop;
	const { keys } = prop;
	if (!keys.length) return fallback;
	const i = keyBefore(keys, clipTime);
	if (i < 0) return keys[0].v;
	if (i >= keys.length - 1) return keys[keys.length - 1].v;
	const a = keys[i];
	const b = keys[i + 1];
	if (a.ease === 'hold') return a.v;
	return a.v + (b.v - a.v) * videoEaseProgress(a.ease, (clipTime - a.t) / (b.t - a.t));
}

/** A property's keys (a plain number or unset gives none). */
export const videoKeysOf = (prop: VideoAnimatable | undefined): VideoKey[] => (isVideoKeyframes(prop) ? prop.keys : []);

/** Shifts every key by `dt` ms (or scales times by `k` first); numbers pass through. */
export function retimeVideoAnimatable<T extends VideoAnimatable | undefined>(prop: T, dt: number, k = 1): T {
	if (!isVideoKeyframes(prop)) return prop;
	return { keys: prop.keys.map((key) => ({ ...key, t: key.t * k + dt })) } as T;
}

/** Splits a cubic-bezier ease at progress `p`, giving the eases of the two halves (renormalised). */
function splitEase(ease: VideoEase | undefined, p: number): [VideoEase | undefined, VideoEase | undefined] {
	if (ease === 'hold') return ['hold', 'hold'];
	if (isVideoSpringEase(ease)) {
		// Each half plays its own part of the same spring curve.
		const [a, z] = ease.span ?? [0, 1];
		const m = a + (z - a) * p;
		return [{ ...ease, span: [a, m] }, { ...ease, span: [m, z] }];
	}
	const b = videoEaseBezier(ease);
	if (!b) return [ease, ease];
	const s = bezierParam(b[0], b[2], p);
	const lerp = (u: [number, number], v: [number, number], k: number): [number, number] => [u[0] + (v[0] - u[0]) * k, u[1] + (v[1] - u[1]) * k];
	const P0: [number, number] = [0, 0];
	const P1: [number, number] = [b[0], b[1]];
	const P2: [number, number] = [b[2], b[3]];
	const P3: [number, number] = [1, 1];
	const A = lerp(P0, P1, s);
	const B = lerp(P1, P2, s);
	const C = lerp(P2, P3, s);
	const AB = lerp(A, B, s);
	const BC = lerp(B, C, s);
	const M = lerp(AB, BC, s);
	const r = (v: number) => Math.round(v * 1e6) / 1e6;
	// Each half is rescaled to run 0–1 in both x and y; one with no rise has nothing to ease.
	const left: VideoEase | undefined = Math.abs(M[1]) < 1e-9 ? 'linear' : [r(A[0] / M[0]), r(A[1] / M[1]), r(AB[0] / M[0]), r(AB[1] / M[1])];
	const dx = 1 - M[0];
	const dy = 1 - M[1];
	const right: VideoEase | undefined = Math.abs(dy) < 1e-9 ? 'linear' : [r((BC[0] - M[0]) / dx), r((BC[1] - M[1]) / dy), r((C[0] - M[0]) / dx), r((C[1] - M[1]) / dy)];
	return [left, right];
}

/**
 * Splits keyframes at clip time `at`: the keys before it (with a key added at `at`) and the keys
 * after it, moved to start at 0 (with a key added at 0). Eased segments across the cut are split
 * into two curves that trace the same path, so the two halves play exactly as the whole did.
 */
export function splitVideoAnimatable<T extends VideoAnimatable | undefined>(prop: T, at: number): [T, T] {
	if (!isVideoKeyframes(prop)) return [prop, prop];
	const keys = prop.keys;
	const eps = 1e-6;
	const v = videoValueAt(prop, at);
	const i = keyBefore(keys, at);
	const exact = i >= 0 && Math.abs(keys[i].t - at) < eps;
	let leftEase: VideoEase | undefined;
	let rightEase: VideoEase | undefined;
	if (exact) rightEase = keys[i].ease;
	else if (i >= 0 && i < keys.length - 1) {
		const a = keys[i];
		[leftEase, rightEase] = splitEase(a.ease, (at - a.t) / (keys[i + 1].t - a.t));
	}
	const before = keys.slice(0, exact ? i : i + 1).map((k) => ({ ...k }));
	if (before.length && leftEase !== undefined) before[before.length - 1] = withEase(before[before.length - 1], leftEase);
	const left: VideoKey[] = [...before, { t: at, v }];
	const right: VideoKey[] = [withEase({ t: 0, v }, rightEase), ...keys.slice(i + 1).map((k) => ({ ...k, t: k.t - at }))];
	return [{ keys: left } as T, { keys: right } as T];
}

/**
 * The keyframes with a key added at clip time `at`, on the curve they already trace (the segment
 * across `at` is split as `splitVideoAnimatable` splits it), so they play exactly as before. No
 * change when `at` is outside the keys or already has one; numbers pass through.
 */
export function videoKeyframesWithKeyAt<T extends VideoAnimatable | undefined>(prop: T, at: number): T {
	if (!isVideoKeyframes(prop)) return prop;
	const keys = prop.keys;
	const eps = 1e-6;
	if (keys.length < 2 || at <= keys[0].t + eps || at >= keys[keys.length - 1].t - eps || keys.some((k) => Math.abs(k.t - at) < eps)) return prop;
	const [l, r] = splitVideoAnimatable(prop as VideoKeyframes, at);
	const lk = l.keys;
	const rk = r.keys;
	return { keys: [...lk.slice(0, -1), withEase(lk[lk.length - 1], rk[0].ease), ...rk.slice(1).map((k) => ({ ...k, t: k.t + at }))] } as T;
}

/**
 * The keyframes with every key time moved by `fn` (which must never run backwards). Keys that
 * land on one time keep only the first and last of them (a jump), so a squeezed stretch of keys
 * collapses cleanly; numbers pass through.
 */
export function warpVideoAnimatable<T extends VideoAnimatable | undefined>(prop: T, fn: (t: number) => number): T {
	if (!isVideoKeyframes(prop)) return prop;
	const moved = prop.keys.map((k) => ({ ...k, t: fn(k.t) }));
	const out: VideoKey[] = [];
	for (let i = 0; i < moved.length; i++) {
		const sameAsBefore = i > 0 && Math.abs(moved[i].t - moved[i - 1].t) < 1e-6;
		const sameAsAfter = i < moved.length - 1 && Math.abs(moved[i + 1].t - moved[i].t) < 1e-6;
		// Inside a run of keys at one time, only its first and last stay.
		if (sameAsBefore && sameAsAfter) continue;
		out.push(moved[i]);
	}
	return { keys: out } as T;
}

const withEase = (key: VideoKey, ease: VideoEase | undefined): VideoKey => {
	const { ease: _old, ...rest } = key;
	return ease === undefined || ease === 'linear' ? rest : { ...rest, ease };
};

/**
 * The keys sorted by time. Two keys may share a time (a jump, as at a camera move's cut: the
 * value just before, then the value from there on) unless `jumps` is false; three never can.
 */
export function sortVideoKeys(keys: readonly VideoKey[], options: { jumps?: boolean } = {}): VideoKey[] {
	// A stable sort keeps a jump's two keys in the order given.
	const sorted = [...keys].sort((a, b) => a.t - b.t);
	const problem = videoKeyTimesProblem(sorted, options.jumps !== false);
	if (problem) throw new Error(problem);
	return sorted;
}

/** What is wrong with sorted keys' times (more than two at a time, or two when `jumps` is false), or null. */
export function videoKeyTimesProblem(keys: readonly VideoKey[], jumps = true): string | null {
	for (let i = 1; i < keys.length; i++) {
		if (Math.abs(keys[i].t - keys[i - 1].t) >= 1e-6) continue;
		if (!jumps) return `Two keys are at ${keys[i].t} ms; give each key its own time.`;
		if (i >= 2 && Math.abs(keys[i].t - keys[i - 2].t) < 1e-6) return `Three keys are at ${keys[i].t} ms; a time takes one key, or two for a jump (the value just before, then the value after).`;
	}
	return null;
}

/**
 * Keys with one set (or replaced) at `t`: a plain value becomes keys holding it and the new one.
 * For a keyframe toggle or "add key at playhead".
 */
export function setVideoKey(prop: VideoAnimatable | undefined, key: VideoKey, fallback: number): VideoKeyframes {
	const keys = isVideoKeyframes(prop) ? prop.keys.filter((k) => Math.abs(k.t - key.t) >= 1e-6) : [];
	if (!isVideoKeyframes(prop)) {
		const v = prop ?? fallback;
		if (key.t !== 0) keys.push({ t: 0, v });
	}
	return { keys: sortVideoKeys([...keys, key]) };
}

/** Keys with the one at `t` removed; the value it then holds when none are left. */
export function removeVideoKey(prop: VideoKeyframes, t: number): VideoAnimatable {
	const keys = prop.keys.filter((k) => Math.abs(k.t - t) >= 1e-6);
	return keys.length ? { keys } : prop.keys[0].v;
}

// ---------------------------------------------------------------------------------------------
// ffmpeg expressions
// ---------------------------------------------------------------------------------------------

const fmt = (v: number) => {
	const r = Math.round(v * 1e4) / 1e4;
	return Object.is(r, -0) ? '0' : String(r);
};

/** `+n` or `-n`, so expressions never read `--n`. */
const signed = (v: number) => (fmt(v).startsWith('-') ? fmt(v) : `+${fmt(v)}`);

/**
 * Breakpoints `[clipTime, value]` tracing a property as straight lines: linear segments as they
 * are, holds as steps, eased segments sampled every `step` ms (about two frames).
 */
export function videoKeyframeBreakpoints(prop: VideoKeyframes, step: number): { points: [number, number][]; holds: Set<number> } {
	const { keys } = prop;
	const points: [number, number][] = [];
	const holds = new Set<number>();
	for (let i = 0; i < keys.length; i++) {
		const a = keys[i];
		points.push([a.t, a.v]);
		const b = keys[i + 1];
		if (!b) break;
		if (a.ease === 'hold') {
			holds.add(points.length - 1);
			continue;
		}
		if (isLinearVideoEase(a.ease)) continue;
		const n = Math.max(1, Math.ceil((b.t - a.t) / step));
		for (let k = 1; k < n; k++) {
			const t = a.t + ((b.t - a.t) * k) / n;
			points.push([t, videoValueAt(prop, t)]);
		}
	}
	return { points, holds };
}

/**
 * An ffmpeg expression for a property, given `time`: an expression for the clip-relative time in
 * ms (e.g. `(t*1000-1500)`). Piecewise linear `if(lt(…))` chains; eased segments are baked to
 * breakpoints every `step` ms.
 */
export function videoKeyframeFfmpegExpr(prop: VideoAnimatable | undefined, time: string, fallback: number, step: number): string {
	if (!isVideoKeyframes(prop)) return fmt(prop ?? fallback);
	const { points, holds } = videoKeyframeBreakpoints(prop, step);
	if (points.length === 1 || points.every(([, v]) => v === points[0][1])) return fmt(points[0][1]);
	let expr = fmt(points[points.length - 1][1]);
	for (let i = points.length - 2; i >= 0; i--) {
		const [t0, v0] = points[i];
		const [t1, v1] = points[i + 1];
		// A jump (two keys at one time) is never inside its own zero-length segment.
		const seg = holds.has(i) || v0 === v1 || t1 <= t0 ? fmt(v0) : `${fmt(v0)}${signed((v1 - v0) / (t1 - t0))}*(${time}${signed(-t0)})`;
		expr = `if(lt(${time},${fmt(t1)}),${seg},${expr})`;
	}
	return `if(lt(${time},${fmt(points[0][0])}),${fmt(points[0][1])},${expr})`;
}

/**
 * An SVG path `d` drawing an ease's curve in a `width` × `height` box (progress across, value up),
 * for ease pickers. The value axis runs from 0 to 1, stretched to fit any overshoot.
 */
export function videoEaseCurvePath(ease: VideoEase | undefined, width: number, height: number, samples = 40): string {
	const ys = Array.from({ length: samples + 1 }, (_, i) => videoEaseProgress(ease, i / samples));
	const lo = Math.min(0, ...ys);
	const hi = Math.max(1, ...ys);
	const r = (n: number) => Math.round(n * 100) / 100;
	return ys.map((y, i) => `${i ? 'L' : 'M'}${r((i / samples) * width)} ${r(height - ((y - lo) / (hi - lo)) * height)}`).join('');
}

/** The eases an ease picker offers, with labels (the spring presets last). */
export const VIDEO_EASE_CHOICES: readonly { label: string; ease: VideoEase }[] = [
	{ label: 'Linear', ease: 'linear' },
	{ label: 'Ease in', ease: 'ease-in' },
	{ label: 'Ease out', ease: 'ease-out' },
	{ label: 'Ease in-out', ease: 'ease-in-out' },
	...VIDEO_SPRING_PRESETS.map((p) => ({ label: `Spring (${p})`, ease: { spring: p } as VideoEase }))
];
