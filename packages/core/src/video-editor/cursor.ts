/**
 * A cursor layer drawn from a screen recording's pointer events (#558). The recorded system cursor
 * jitters, is small at 1080p, sits idle mid-frame and shows no clicks; a media clip's `cursor`
 * style (`VideoCursorStyle`) draws one of the editor's own over the picture instead, from the
 * asset's `events` (see `events.ts`).
 *
 * Everything here is a pure, deterministic function of the events and the style:
 *
 * - the raw path is the pointer samples with the presses and releases, linear between samples;
 * - shake removal holds the cursor still until the pointer moves more than `shake` px from where it rests;
 * - smoothing runs a critically damped spring after that path (per-range overrides change its
 *   stiffness), and is pinned back onto the raw path through every press (from the press to its
 *   release), easing in and out over `VIDEO_CURSOR_PIN_MS`, so clicks land exactly where they happened;
 * - idle hiding fades the cursor out once the pointer has rested `idleHideMs` (source ms) and in
 *   again when it moves;
 * - loop-back glides it to where it was at the clip's start over the clip's last `loopMs`;
 * - click effects play for `VIDEO_CURSOR_CLICK_MS` of timeline time from each press.
 *
 * Positions are in source pixels and times in source ms until `videoCursorStateAt`, which reads the
 * cursor at a timeline moment through the clip's in point, speed or ramp (`videoClipSourceTime`)
 * and places its clicks with `videoClipInputEvents`. The renderers draw what `videoCursorDrawing`
 * gives, so canvas and SVG agree.
 */
import { videoClipInputEvents, videoInputClicks } from './events.js';
import { videoClipSourceTime } from './remap.js';
import { findVideoClip } from './timeline.js';
import type { VideoAsset, VideoCursorClickEffect, VideoCursorSmoothing, VideoCursorSprite, VideoCursorStyle, VideoInputEvents, VideoMediaClip, VideoProject } from './types.js';

export const VIDEO_CURSOR_SMOOTHINGS = ['none', 'light', 'medium', 'smooth'] as const;
export const VIDEO_CURSOR_SPRITES = ['arrow', 'arrow-light', 'touch'] as const;
export const VIDEO_CURSOR_CLICK_EFFECTS = ['none', 'ripple', 'circle'] as const;

/** What each choice is, for pickers and the agent tool. */
export const VIDEO_CURSOR_SMOOTHING_LABELS: Record<VideoCursorSmoothing, string> = { none: 'None (raw pointer)', light: 'Light', medium: 'Medium', smooth: 'Smooth' };
export const VIDEO_CURSOR_SPRITE_LABELS: Record<VideoCursorSprite, string> = { arrow: 'Arrow (black)', 'arrow-light': 'Arrow (white)', touch: 'Touch (dot)' };
export const VIDEO_CURSOR_CLICK_EFFECT_LABELS: Record<VideoCursorClickEffect, string> = { none: 'None', ripple: 'Ripple', circle: 'Circle' };

/** The spring's natural frequency (Hz) for each smoothing preset: lower glides more. `none` follows the path. */
export const VIDEO_CURSOR_SMOOTHING_HZ: Record<VideoCursorSmoothing, number> = { none: 0, light: 4, medium: 2, smooth: 1 };

/** Bounds of the numeric fields. */
export const VIDEO_CURSOR_LIMITS = {
	size: { min: 0.25, max: 8 },
	shake: { min: 0, max: 200 },
	idleHideMs: { min: 0, max: 600000 },
	loopMs: { min: 0, max: 10000 },
	tilt: { min: 0, max: 45 }
} as const;

export const VIDEO_CURSOR_DEFAULTS = { smoothing: 'medium' as VideoCursorSmoothing, shake: 0, size: 1, sprite: 'arrow' as VideoCursorSprite, idleHideMs: 0, loopMs: 0, click: { effect: 'ripple' as VideoCursorClickEffect, color: '#3b82f6' }, tilt: 0 };

/** How long a click effect plays, timeline ms. */
export const VIDEO_CURSOR_CLICK_MS = 450;
/** How long smoothing takes to ease onto the raw path before a press and off it after the release, source ms (less when presses are closer). */
export const VIDEO_CURSOR_PIN_MS = 250;
/** How long the idle fade out and in take, source ms. */
export const VIDEO_CURSOR_FADE_MS = 150;
/** The spring's step, source ms. */
const STEP = 4;
/** How long the spring keeps running after the last sample, source ms (it settles well within this). */
const TAIL = 3000;

/** A style with every default filled in. */
export interface VideoResolvedCursorStyle {
	smoothing: VideoCursorSmoothing;
	smoothingRanges: { from: number; to: number; smoothing: VideoCursorSmoothing }[];
	shake: number;
	size: number;
	sprite: VideoCursorSprite;
	idleHideMs: number;
	loopMs: number;
	click: { effect: VideoCursorClickEffect; color: string };
	tilt: number;
}

export function resolveVideoCursorStyle(style: VideoCursorStyle | undefined): VideoResolvedCursorStyle {
	const d = VIDEO_CURSOR_DEFAULTS;
	return {
		smoothing: style?.smoothing ?? d.smoothing,
		smoothingRanges: (style?.smoothingRanges ?? []).map((r) => ({ ...r })),
		shake: style?.shake ?? d.shake,
		size: style?.size ?? d.size,
		sprite: style?.sprite ?? d.sprite,
		idleHideMs: style?.idleHideMs ?? d.idleHideMs,
		loopMs: style?.loopMs ?? d.loopMs,
		click: { effect: style?.click?.effect ?? d.click.effect, color: style?.click?.color ?? d.click.color },
		tilt: style?.tilt ?? d.tilt
	};
}

// ---------------------------------------------------------------------------------------------
// Reading and merging
// ---------------------------------------------------------------------------------------------

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (path: string, what: string): never => {
	throw new Error(`${path} ${what}.`);
};
const STYLE_KEYS = ['smoothing', 'smoothingRanges', 'shake', 'size', 'sprite', 'idleHideMs', 'loopMs', 'click', 'tilt'] as const;
const keys = (o: Record<string, unknown>, allowed: readonly string[], path: string) => {
	const unknown = Object.keys(o).find((k) => !allowed.includes(k));
	if (unknown) bad(`${path}.${unknown}`, `is not a cursor field; use ${allowed.join(', ')}`);
};
const within = (v: unknown, path: string, { min, max }: { min: number; max: number }): number | undefined => {
	if (v === undefined) return undefined;
	if (typeof v !== 'number' || !Number.isFinite(v)) return bad(path, 'must be a number');
	if (v < min || v > max) bad(path, `must be between ${min} and ${max}`);
	return v;
};
const choice = <T extends string>(v: unknown, options: readonly T[], path: string): T | undefined => {
	if (v === undefined) return undefined;
	if (!options.includes(v as T)) bad(path, `must be one of ${options.map((o) => `"${o}"`).join(', ')}`);
	return v as T;
};
const compact = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

/**
 * A cursor style from JSON, checked field by field (`path` names the first bad one in the error).
 * `undefined` when there is none. `{}` is a cursor with every default.
 */
export function parseVideoCursorStyle(v: unknown, path = 'cursor'): VideoCursorStyle | undefined {
	if (v === undefined) return undefined;
	if (!isObj(v)) return bad(path, `must be an object { ${STYLE_KEYS.join(', ')} }`);
	keys(v, STYLE_KEYS, path);
	let smoothingRanges: VideoCursorStyle['smoothingRanges'];
	if (v.smoothingRanges !== undefined) {
		if (!Array.isArray(v.smoothingRanges)) bad(`${path}.smoothingRanges`, 'must be a list of { from, to, smoothing } (source ms)');
		smoothingRanges = (v.smoothingRanges as unknown[]).map((r, i) => {
			const at = `${path}.smoothingRanges[${i}]`;
			if (!isObj(r)) return bad(at, 'must be an object { from, to, smoothing } (source ms)');
			keys(r, ['from', 'to', 'smoothing'], at);
			const from = within(r.from, `${at}.from`, { min: 0, max: Number.MAX_SAFE_INTEGER }) ?? bad(`${at}.from`, 'is needed (source ms)');
			const to = within(r.to, `${at}.to`, { min: 0, max: Number.MAX_SAFE_INTEGER }) ?? bad(`${at}.to`, 'is needed (source ms)');
			if (!(to > from)) bad(`${at}.to`, `must be after from (${from})`);
			const smoothing = choice(r.smoothing, VIDEO_CURSOR_SMOOTHINGS, `${at}.smoothing`) ?? bad(`${at}.smoothing`, `is needed: one of ${VIDEO_CURSOR_SMOOTHINGS.map((s) => `"${s}"`).join(', ')}`);
			return { from, to, smoothing };
		});
		if (!smoothingRanges.length) smoothingRanges = undefined;
	}
	let click: VideoCursorStyle['click'];
	if (v.click !== undefined) {
		if (!isObj(v.click)) bad(`${path}.click`, 'must be an object { effect, color }');
		const c = v.click as Record<string, unknown>;
		keys(c, ['effect', 'color'], `${path}.click`);
		const effect = choice(c.effect, VIDEO_CURSOR_CLICK_EFFECTS, `${path}.click.effect`) ?? bad(`${path}.click.effect`, `is needed: one of ${VIDEO_CURSOR_CLICK_EFFECTS.map((s) => `"${s}"`).join(', ')}`);
		if (c.color !== undefined && (typeof c.color !== 'string' || !c.color.trim())) bad(`${path}.click.color`, 'must be a CSS colour');
		click = compact({ effect, color: c.color as string | undefined });
	}
	const L = VIDEO_CURSOR_LIMITS;
	return compact({
		smoothing: choice(v.smoothing, VIDEO_CURSOR_SMOOTHINGS, `${path}.smoothing`),
		smoothingRanges,
		shake: within(v.shake, `${path}.shake`, L.shake),
		size: within(v.size, `${path}.size`, L.size),
		sprite: choice(v.sprite, VIDEO_CURSOR_SPRITES, `${path}.sprite`),
		idleHideMs: within(v.idleHideMs, `${path}.idleHideMs`, L.idleHideMs),
		loopMs: within(v.loopMs, `${path}.loopMs`, L.loopMs),
		click,
		tilt: within(v.tilt, `${path}.tilt`, L.tilt)
	});
}

/**
 * A cursor style with `patch` merged in: `null` removes a field (back to its default), `click`
 * merges into the current click. Checked; throws with the field's path when a value is bad.
 */
export function mergeVideoCursorStyle(current: VideoCursorStyle | undefined, patch: Record<string, unknown>): VideoCursorStyle {
	const next: Record<string, unknown> = { ...current };
	for (const [k, v] of Object.entries(patch)) {
		if (v === undefined) continue;
		if (v === null) delete next[k];
		else if (k === 'click' && isObj(v) && isObj(next.click)) next.click = { ...next.click, ...v };
		else next[k] = v;
	}
	return parseVideoCursorStyle(next, 'cursor') ?? {};
}

// ---------------------------------------------------------------------------------------------
// Paths in source time
// ---------------------------------------------------------------------------------------------

/** A point of a path: `t` source ms, `x` / `y` source px. */
export interface VideoCursorPoint {
	t: number;
	x: number;
	y: number;
}

/**
 * The raw pointer path: pointer samples, presses and releases in time order. At one moment a press
 * or release wins over a pointer sample, so the path passes exactly through every click.
 */
export function videoCursorRawPath(events: VideoInputEvents | undefined): VideoCursorPoint[] {
	if (!events) return [];
	const all = [...(events.pointer ?? []).map((e) => ({ e, rank: 0 })), ...(events.down ?? []).map((e) => ({ e, rank: 1 })), ...(events.up ?? []).map((e) => ({ e, rank: 1 }))].sort((a, b) => a.e.t - b.e.t || a.rank - b.rank);
	const out: VideoCursorPoint[] = [];
	for (const { e } of all) {
		const last = out[out.length - 1];
		if (last && last.t === e.t) out[out.length - 1] = { t: e.t, x: e.x, y: e.y };
		else out.push({ t: e.t, x: e.x, y: e.y });
	}
	return out;
}

/** Where a path is at source time `t`: linear between points, held before the first and after the last. */
export function videoCursorPathAt(path: readonly VideoCursorPoint[], t: number): { x: number; y: number } {
	if (!path.length) return { x: 0, y: 0 };
	if (t <= path[0].t) return { x: path[0].x, y: path[0].y };
	const last = path[path.length - 1];
	if (t >= last.t) return { x: last.x, y: last.y };
	let lo = 0;
	let hi = path.length - 1;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (path[mid].t <= t) lo = mid;
		else hi = mid;
	}
	const a = path[lo];
	const b = path[hi];
	const u = b.t > a.t ? (t - a.t) / (b.t - a.t) : 1;
	return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
}

/**
 * Shake removal: the cursor rests where it is until the pointer moves more than `threshold` px from
 * there, then jumps to the new position (the spring smooths the jump). Small back-and-forth
 * jitters disappear; real moves still arrive. Points listed in `exact` (times of presses and
 * releases) always keep their own position. A threshold of 0 returns the path unchanged.
 */
export function videoCursorRemoveShake(path: readonly VideoCursorPoint[], threshold: number, exact: ReadonlySet<number> = new Set()): VideoCursorPoint[] {
	if (!(threshold > 0) || !path.length) return path.map((p) => ({ ...p }));
	let rest = { x: path[0].x, y: path[0].y };
	return path.map((p) => {
		if (exact.has(p.t) || Math.hypot(p.x - rest.x, p.y - rest.y) > threshold) rest = { x: p.x, y: p.y };
		return { t: p.t, x: rest.x, y: rest.y };
	});
}

/** The smoothing preset at source time `t`: the last range covering it, else the style's own. */
export function videoCursorSmoothingAt(style: Pick<VideoResolvedCursorStyle, 'smoothing' | 'smoothingRanges'>, t: number): VideoCursorSmoothing {
	for (let i = style.smoothingRanges.length - 1; i >= 0; i--) {
		const r = style.smoothingRanges[i];
		if (t >= r.from && t < r.to) return r.smoothing;
	}
	return style.smoothing;
}

/** A path smoothed by a spring, sampled every `step` source ms from `t0`. */
export interface VideoCursorSpringPath {
	t0: number;
	step: number;
	xs: Float64Array;
	ys: Float64Array;
}

/**
 * The spring filter: a critically damped spring (x'' = ω²(target − x) − 2ωx') chasing `target`
 * from its first point, stepped every `STEP` ms until `TAIL` ms after its last, with ω from the
 * smoothing at each moment (`smoothingAt`). Where that is `none` the spring sits on the target.
 * Deterministic: a fixed step and no randomness.
 */
export function videoCursorSpring(target: readonly VideoCursorPoint[], smoothingAt: (t: number) => VideoCursorSmoothing): VideoCursorSpringPath {
	const t0 = target.length ? target[0].t : 0;
	const end = target.length ? target[target.length - 1].t + TAIL : 0;
	const n = Math.max(1, Math.ceil((end - t0) / STEP) + 1);
	const xs = new Float64Array(n);
	const ys = new Float64Array(n);
	if (!target.length) return { t0, step: STEP, xs, ys };
	let x = target[0].x;
	let y = target[0].y;
	let vx = 0;
	let vy = 0;
	xs[0] = x;
	ys[0] = y;
	const h = STEP / 1000;
	// Walk the target with a cursor of its own, since the times only rise.
	let j = 0;
	const goalAt = (t: number) => {
		while (j < target.length - 1 && target[j + 1].t <= t) j++;
		const a = target[j];
		if (j === target.length - 1 || t <= a.t) return a;
		const b = target[j + 1];
		const u = (t - a.t) / (b.t - a.t);
		return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
	};
	for (let i = 1; i < n; i++) {
		const t = t0 + i * STEP;
		const goal = goalAt(t);
		const hz = VIDEO_CURSOR_SMOOTHING_HZ[smoothingAt(t)];
		if (hz <= 0) {
			vx = (goal.x - x) / h;
			vy = (goal.y - y) / h;
			x = goal.x;
			y = goal.y;
		} else {
			const w = 2 * Math.PI * hz;
			// Semi-implicit Euler: stable at this step for every preset (ωh ≤ 0.1).
			vx += (w * w * (goal.x - x) - 2 * w * vx) * h;
			vy += (w * w * (goal.y - y) - 2 * w * vy) * h;
			x += vx * h;
			y += vy * h;
		}
		xs[i] = x;
		ys[i] = y;
	}
	return { t0, step: STEP, xs, ys };
}

/** Where a spring path is at source time `t` (linear between its steps, held outside them). */
export function videoCursorSpringAt(path: VideoCursorSpringPath, t: number): { x: number; y: number } {
	const f = (t - path.t0) / path.step;
	const last = path.xs.length - 1;
	if (f <= 0) return { x: path.xs[0], y: path.ys[0] };
	if (f >= last) return { x: path.xs[last], y: path.ys[last] };
	const i = Math.floor(f);
	const u = f - i;
	return { x: path.xs[i] + (path.xs[i + 1] - path.xs[i]) * u, y: path.ys[i] + (path.ys[i + 1] - path.ys[i]) * u };
}

/** Stretches of source time (ms) where the cursor must be on the raw path: each press to its release. */
export function videoCursorPins(events: VideoInputEvents | undefined): { from: number; to: number }[] {
	const clicks = videoInputClicks(events);
	const paired = new Set(clicks.map((c) => `${c.t}|${c.button}`));
	const pins = [...clicks.map((c) => ({ from: c.t, to: c.end })), ...(events?.down ?? []).filter((d) => !paired.has(`${d.t}|${d.button}`)).map((d) => ({ from: d.t, to: d.t })), ...(events?.up ?? []).map((u) => ({ from: u.t, to: u.t }))].sort((a, b) => a.from - b.from || a.to - b.to);
	// Merge overlaps.
	const out: { from: number; to: number }[] = [];
	for (const p of pins) {
		const last = out[out.length - 1];
		if (last && p.from <= last.to) last.to = Math.max(last.to, p.to);
		else out.push({ ...p });
	}
	return out;
}

const smoothstep = (u: number) => {
	const x = Math.min(1, Math.max(0, u));
	return x * x * (3 - 2 * x);
};

/**
 * How much of the raw path shows at source time `t` (0–1): 1 from a press to its release, easing
 * to 0 over `VIDEO_CURSOR_PIN_MS` before and after (or half the gap to the next pin, when closer),
 * so the smoothed cursor arrives exactly on every click.
 */
export function videoCursorPinWeight(pins: readonly { from: number; to: number }[], t: number): number {
	if (!pins.length) return 0;
	let lo = 0;
	let hi = pins.length;
	// First pin starting after t.
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (pins[mid].from <= t) lo = mid + 1;
		else hi = mid;
	}
	const prev = lo > 0 ? pins[lo - 1] : null;
	const next = lo < pins.length ? pins[lo] : null;
	if (prev && t <= prev.to) return 1;
	let w = 0;
	if (prev) {
		const span = Math.min(VIDEO_CURSOR_PIN_MS, next ? (next.from - prev.to) / 2 : Infinity);
		if (span > 0) w = Math.max(w, smoothstep(1 - (t - prev.to) / span));
	}
	if (next) {
		const span = Math.min(VIDEO_CURSOR_PIN_MS, prev ? (next.from - prev.to) / 2 : Infinity);
		if (span > 0) w = Math.max(w, smoothstep(1 - (next.from - t) / span));
	}
	return w;
}

/**
 * When the pointer did something (source ms): it moved more than `threshold` px (at least 2) from
 * where it last rested, or a button went down or up. Idle hiding counts from these.
 */
export function videoCursorActivity(events: VideoInputEvents | undefined, threshold = 0): number[] {
	const raw = videoCursorRawPath(events);
	const buttons = new Set([...(events?.down ?? []), ...(events?.up ?? [])].map((e) => e.t));
	const still = Math.max(2, threshold);
	const out: number[] = [];
	let rest: VideoCursorPoint | null = null;
	for (const p of raw) {
		if (!rest || buttons.has(p.t) || Math.hypot(p.x - rest.x, p.y - rest.y) > still) {
			out.push(p.t);
			rest = p;
		}
	}
	return out;
}

/**
 * The cursor's opacity at source time `t` with idle hiding after `idleMs` (0: never hides): it fades
 * out over `VIDEO_CURSOR_FADE_MS` once the pointer has rested `idleMs`, and fades in over the same
 * when it moves again. Before the first activity it shows.
 */
export function videoCursorIdleOpacity(activity: readonly number[], t: number, idleMs: number): number {
	if (!(idleMs > 0) || !activity.length) return 1;
	let lo = 0;
	let hi = activity.length;
	while (lo < hi) {
		const mid = (lo + hi) >> 1;
		if (activity[mid] <= t) lo = mid + 1;
		else hi = mid;
	}
	const i = lo - 1;
	if (i < 0) return 1;
	const a = activity[i];
	const out = a + idleMs;
	if (t >= out) return 1 - Math.min(1, (t - out) / VIDEO_CURSOR_FADE_MS);
	// Coming back from hiding: fade in from wherever the fade out had got to.
	const before = i > 0 ? activity[i - 1] : null;
	if (before === null || a - before <= idleMs) return 1;
	const hidden = Math.min(1, (a - before - idleMs) / VIDEO_CURSOR_FADE_MS);
	return Math.min(1, 1 - hidden + (t - a) / VIDEO_CURSOR_FADE_MS);
}

/** Everything the cursor needs in source time, worked out once per events and smoothing settings. */
interface CursorTrack {
	raw: VideoCursorPoint[];
	spring: VideoCursorSpringPath;
	pins: { from: number; to: number }[];
	activity: number[];
}

const tracks = new WeakMap<VideoInputEvents, Map<string, CursorTrack>>();

/**
 * The cursor's source-time track for some events and a style, cached by the events object (edits
 * copy the project, so a changed asset has new events) and the settings that shape the path.
 */
function cursorTrack(events: VideoInputEvents, style: VideoResolvedCursorStyle): CursorTrack {
	const key = JSON.stringify([style.smoothing, style.smoothingRanges, style.shake]);
	let byKey = tracks.get(events);
	if (!byKey) tracks.set(events, (byKey = new Map()));
	const hit = byKey.get(key);
	if (hit) return hit;
	const raw = videoCursorRawPath(events);
	const exact = new Set([...(events.down ?? []), ...(events.up ?? [])].map((e) => e.t));
	const target = videoCursorRemoveShake(raw, style.shake, exact);
	const track: CursorTrack = { raw, spring: videoCursorSpring(target, (t) => videoCursorSmoothingAt(style, t)), pins: videoCursorPins(events), activity: videoCursorActivity(events, style.shake) };
	byKey.set(key, track);
	return track;
}

/** The cursor at source time `t` (source px): smoothed, pinned to the raw path at clicks, with its idle opacity. */
function sourceState(track: CursorTrack, style: VideoResolvedCursorStyle, t: number) {
	const pos = (at: number) => {
		const s = videoCursorSpringAt(track.spring, at);
		const w = videoCursorPinWeight(track.pins, at);
		if (w <= 0) return s;
		const r = videoCursorPathAt(track.raw, at);
		return w >= 1 ? r : { x: s.x + (r.x - s.x) * w, y: s.y + (r.y - s.y) * w };
	};
	const p = pos(t);
	let rotation = 0;
	if (style.tilt > 0) {
		// Horizontal speed (source px per second) over ±10 ms, leaning up to `tilt` degrees.
		const vx = (pos(t + 10).x - pos(t - 10).x) / 0.02;
		rotation = style.tilt * Math.tanh(vx / 1500);
	}
	return { x: p.x, y: p.y, raw: videoCursorPathAt(track.raw, t), opacity: videoCursorIdleOpacity(track.activity, t, style.idleHideMs), rotation };
}

// ---------------------------------------------------------------------------------------------
// On the timeline
// ---------------------------------------------------------------------------------------------

/** A click effect playing at a moment. */
export interface VideoCursorClickState {
	/** When the click happens, timeline ms. */
	time: number;
	/** Where, source px (the press's raw position). */
	x: number;
	y: number;
	effect: Exclude<VideoCursorClickEffect, 'none'>;
	color: string;
	/** How far through the effect (0–1). */
	progress: number;
}

/** The cursor of a clip at a timeline moment. */
export interface VideoCursorState {
	/** The source moment it shows, ms. */
	t: number;
	/** Where it is drawn, source px (smoothed). */
	x: number;
	y: number;
	/** Where the pointer really was, source px. */
	rawX: number;
	rawY: number;
	/** 0–1 after idle hiding and loop-back. */
	opacity: number;
	/** Tilt, degrees clockwise. */
	rotation: number;
	/** Click effects playing. */
	clicks: VideoCursorClickState[];
}

/** Whether a media clip's asset has pointer positions a cursor can be drawn from. */
export function videoAssetHasPointer(asset: VideoAsset | undefined): boolean {
	const e = asset?.events;
	return !!(e && (e.pointer?.length || e.down?.length || e.up?.length));
}

const clicksCache = new WeakMap<VideoMediaClip, { events: VideoInputEvents | undefined; clicks: { time: number; x: number; y: number }[] }>();

/** A clip's presses on the timeline (time ms, source px), cached by the clip object. */
function timelineClicks(clip: VideoMediaClip, asset: VideoAsset) {
	const hit = clicksCache.get(clip);
	if (hit && hit.events === asset.events) return hit.clicks;
	const clicks = videoClipInputEvents(clip, asset, { kinds: ['down'] }).map((e) => ({ time: e.time, x: (e as { x: number }).x, y: (e as { y: number }).y }));
	clicksCache.set(clip, { events: asset.events, clicks });
	return clicks;
}

const easeInOut = (u: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, u)))) / 2;

/**
 * The click effects playing at timeline `time`: each press of the clip (mapped through its trim,
 * speed and ramp) plays for `VIDEO_CURSOR_CLICK_MS` from when it happens.
 */
export function videoCursorClicksAt(clicks: readonly { time: number; x: number; y: number }[], time: number, click: VideoResolvedCursorStyle['click']): VideoCursorClickState[] {
	if (click.effect === 'none') return [];
	const out: VideoCursorClickState[] = [];
	for (const c of clicks) {
		const p = (time - c.time) / VIDEO_CURSOR_CLICK_MS;
		if (p >= 0 && p < 1) out.push({ time: c.time, x: c.x, y: c.y, effect: click.effect, color: click.color, progress: p });
	}
	return out;
}

/**
 * Loop-back: over the clip's last `loopMs` (clip ms) the cursor glides from where it is to `start`
 * (its state at the clip's start), eased in and out, so the clip's last frame meets its first.
 */
export function videoCursorLoopBlend<T extends { x: number; y: number; opacity: number; rotation: number }>(state: T, start: { x: number; y: number; opacity: number; rotation: number }, clipTime: number, duration: number, loopMs: number): T {
	if (!(loopMs > 0)) return state;
	const L = Math.min(loopMs, duration);
	const u = easeInOut((clipTime - (duration - L)) / L);
	if (u <= 0) return state;
	const mix = (a: number, b: number) => a + (b - a) * u;
	return { ...state, x: mix(state.x, start.x), y: mix(state.y, start.y), opacity: mix(state.opacity, start.opacity), rotation: mix(state.rotation, start.rotation) };
}

/**
 * The cursor of a media clip at timeline `time` (ms), or `null` when the clip has no cursor style
 * or its asset no pointer events: the source moment through the clip's in point, speed or ramp,
 * the smoothed and pinned position, idle opacity, tilt, loop-back and the click effects playing.
 */
export function videoCursorStateAt(clip: VideoMediaClip, asset: VideoAsset | undefined, time: number): VideoCursorState | null {
	if (!clip.cursor || !asset?.events || !videoAssetHasPointer(asset)) return null;
	const style = resolveVideoCursorStyle(clip.cursor);
	const track = cursorTrack(asset.events, style);
	const clipTime = time - clip.start;
	const t = videoClipSourceTime(clip, clipTime);
	const s = sourceState(track, style, t);
	let state = { x: s.x, y: s.y, opacity: s.opacity, rotation: s.rotation };
	if (style.loopMs > 0) {
		const start = sourceState(track, style, videoClipSourceTime(clip, 0));
		state = videoCursorLoopBlend(state, start, clipTime, clip.duration, style.loopMs);
	}
	return { t, x: state.x, y: state.y, rawX: s.raw.x, rawY: s.raw.y, opacity: state.opacity, rotation: state.rotation, clicks: videoCursorClicksAt(timelineClicks(clip, asset), time, style.click) };
}

/** A sample of `videoClipCursorPath`. */
export interface VideoCursorSample {
	/** Timeline ms. */
	time: number;
	/** Source ms shown. */
	t: number;
	x: number;
	y: number;
	rawX: number;
	rawY: number;
	opacity: number;
	visible: boolean;
	rotation: number;
	clicks: VideoCursorClickState[];
}

export interface VideoCursorPathResult {
	clip: string;
	asset: string;
	/** The style with defaults filled in. */
	style: VideoResolvedCursorStyle;
	samples: VideoCursorSample[];
	/** Presses in the range: where they happen (timeline ms, source px) and where the drawn cursor is then (it matches). */
	clicks: { time: number; x: number; y: number; drawnX: number; drawnY: number }[];
}

/**
 * A clip's cursor sampled every `step` ms from `from` to `to` (timeline ms; default the clip's
 * span), with its presses in that range. With no cursor style on the clip, `style` previews one
 * (default every default). Throws for an unknown clip, a clip that is not a video with pointer
 * events, a range outside the clip or more than 2000 samples.
 */
export function videoClipCursorPath(project: VideoProject, clipId: string, options: { from?: number; to?: number; step?: number; style?: VideoCursorStyle } = {}): VideoCursorPathResult {
	const { clip, asset } = videoCursorTarget(project, clipId);
	const style = options.style ?? clip.cursor ?? {};
	const shown: VideoMediaClip = { ...clip, cursor: style };
	const end = clip.start + clip.duration;
	const from = options.from ?? clip.start;
	const to = options.to ?? end;
	const step = options.step ?? 100;
	if (!(step > 0)) throw new Error(`"step" must be more than 0 ms (got ${step}).`);
	if (from < clip.start || to > end || !(to >= from)) throw new Error(`The range ${from}–${to} ms must lie within clip "${clipId}" (${clip.start}–${end} ms on the timeline), with "to" not before "from".`);
	const count = Math.floor((to - from) / step + 1e-9) + 1;
	if (count > 2000) throw new Error(`That is ${count} samples; ask for at most 2000 (a larger step or a shorter range).`);
	const r = (n: number) => Math.round(n * 100) / 100 || 0;
	const samples: VideoCursorSample[] = [];
	for (let i = 0; i < count; i++) {
		// Within the clip: the last sample is a hair before its end, which is the next clip's.
		const time = Math.min(from + i * step, end - 1e-3);
		const s = videoCursorStateAt(shown, asset, time)!;
		samples.push({ time: r(from + i * step), t: r(s.t), x: r(s.x), y: r(s.y), rawX: r(s.rawX), rawY: r(s.rawY), opacity: r(s.opacity), visible: s.opacity > 0, rotation: r(s.rotation), clicks: s.clicks.map((c) => ({ ...c, time: r(c.time), progress: r(c.progress) })) });
	}
	const clicks = timelineClicks(shown, asset)
		.filter((c) => c.time >= from && c.time <= to)
		.map((c) => {
			const s = videoCursorStateAt(shown, asset, c.time)!;
			return { time: r(c.time), x: c.x, y: c.y, drawnX: r(s.x), drawnY: r(s.y) };
		});
	return { clip: clip.id, asset: asset.id, style: resolveVideoCursorStyle(style), samples, clicks };
}

/** The clip and its asset, checked: a media clip playing a video with pointer events. */
export function videoCursorTarget(project: VideoProject, clipId: string): { clip: VideoMediaClip; asset: VideoAsset } {
	const found = findVideoClip(project, clipId);
	if (!found) throw new Error(`There is no clip "${clipId}" on the project's tracks; get_video_project lists the clips.`);
	const clip = found.clip;
	if (clip.type !== 'media') throw new Error(`Clip "${clipId}" is a ${clip.type} clip; a cursor layer needs a media clip playing a screen recording.`);
	const asset = project.assets.find((a) => a.id === clip.asset);
	if (!asset) throw new Error(`Clip "${clipId}" plays asset "${clip.asset}", which is not in the project.`);
	if (asset.kind !== 'video') throw new Error(`Clip "${clipId}" plays a ${asset.kind} asset; a cursor layer needs a video (a screen recording).`);
	if (!videoAssetHasPointer(asset)) throw new Error(`Clip "${clipId}" plays asset "${asset.id}", which has no pointer events; attach the recording's pointer moves and clicks with set_video_asset_events first.`);
	return { clip, asset };
}

/** Whether a clip plays a video with pointer events, so it can have a cursor layer (for showing a cursor panel). */
export function videoClipCanHaveCursor(project: VideoProject, clipId: string | undefined): boolean {
	if (!clipId) return false;
	const clip = findVideoClip(project, clipId)?.clip;
	if (clip?.type !== 'media') return false;
	const asset = project.assets.find((a) => a.id === clip.asset);
	return asset?.kind === 'video' && videoAssetHasPointer(asset);
}

// ---------------------------------------------------------------------------------------------
// Drawing
// ---------------------------------------------------------------------------------------------

/** A sprite shape in sprite units (source px at size 1) about the hotspot (0, 0). */
type SpriteShape = { kind: 'poly'; points: [number, number][]; fill: string; stroke: string; width: number } | { kind: 'circle'; x: number; y: number; r: number; fill: string; stroke: string; width: number };

const ARROW: [number, number][] = [
	[0, 0],
	[0, 22],
	[5.2, 17.3],
	[8.8, 25.6],
	[12.4, 24],
	[8.9, 15.9],
	[15.8, 15.9]
];

/** The built-in sprites as vector shapes, the hotspot at (0, 0). */
export const VIDEO_CURSOR_SPRITE_SHAPES: Record<VideoCursorSprite, readonly SpriteShape[]> = {
	arrow: [{ kind: 'poly', points: ARROW, fill: '#000000', stroke: '#ffffff', width: 1.6 }],
	'arrow-light': [{ kind: 'poly', points: ARROW, fill: '#ffffff', stroke: '#000000', width: 1.4 }],
	touch: [{ kind: 'circle', x: 0, y: 0, r: 11, fill: 'rgba(255,255,255,0.75)', stroke: 'rgba(0,0,0,0.55)', width: 1.5 }]
};

/** Radius of a click effect at size 1, source px. */
const CLICK_RADIUS = 28;

/** The cursor of a layer, as `videoFrameAt` puts it on a media layer. */
export interface VideoLayerCursor {
	/** Source px. */
	x: number;
	y: number;
	/** The source picture's size, px (the asset's, else the project's). */
	sourceWidth: number;
	sourceHeight: number;
	sprite: VideoCursorSprite;
	size: number;
	/** Tilt, degrees clockwise. */
	rotation: number;
	opacity: number;
	clicks: { x: number; y: number; effect: 'ripple' | 'circle'; color: string; progress: number }[];
}

/** One thing to draw for a cursor, in frame pixels (before the layer's rotation). */
export type VideoCursorShape =
	| { kind: 'path'; points: [number, number][]; fill: string; stroke: string; width: number; opacity: number }
	| { kind: 'circle'; x: number; y: number; r: number; fill: string | null; stroke: string | null; width: number; opacity: number };

/** What the renderers draw for a layer's cursor: shapes in frame pixels, turned by `rotation` degrees about (`cx`, `cy`) like the layer's picture. */
export interface VideoCursorDrawing {
	rotation: number;
	cx: number;
	cy: number;
	shapes: VideoCursorShape[];
}

/**
 * A layer's cursor as shapes in frame pixels: click effects under the sprite, all placed through
 * the layer's rect (so zooms and crops of the clip move and grow them) and faded by the layer's
 * opacity. `null` when there is nothing to draw. Shared by the canvas and SVG renderers.
 */
export function videoCursorDrawing(layer: { rect: { x: number; y: number; width: number; height: number }; rotation: number; opacity: number; cursor?: VideoLayerCursor }): VideoCursorDrawing | null {
	const c = layer.cursor;
	if (!c) return null;
	const { rect } = layer;
	const kx = rect.width / c.sourceWidth;
	const ky = rect.height / c.sourceHeight;
	const k = Math.sqrt(Math.abs(kx * ky));
	const at = (x: number, y: number): [number, number] => [rect.x + x * kx, rect.y + y * ky];
	const shapes: VideoCursorShape[] = [];
	for (const e of c.clicks) {
		const [x, y] = at(e.x, e.y);
		const p = e.progress;
		const out = 1 - (1 - p) * (1 - p);
		const R = CLICK_RADIUS * c.size * k;
		if (e.effect === 'ripple') shapes.push({ kind: 'circle', x, y, r: R * (0.25 + 0.75 * out), fill: null, stroke: e.color, width: 3 * c.size * k * (1 - 0.5 * p), opacity: layer.opacity * (1 - p) });
		else shapes.push({ kind: 'circle', x, y, r: R * 0.65 * (0.6 + 0.4 * Math.min(1, out * 2)), fill: e.color, stroke: null, width: 0, opacity: layer.opacity * 0.45 * (1 - p) });
	}
	const opacity = layer.opacity * c.opacity;
	if (opacity > 0) {
		const [hx, hy] = at(c.x, c.y);
		const s = c.size * k;
		const rad = (c.rotation * Math.PI) / 180;
		const cos = Math.cos(rad);
		const sin = Math.sin(rad);
		const place = (px: number, py: number): [number, number] => [hx + (px * cos - py * sin) * s, hy + (px * sin + py * cos) * s];
		for (const sh of VIDEO_CURSOR_SPRITE_SHAPES[c.sprite]) {
			if (sh.kind === 'poly') shapes.push({ kind: 'path', points: sh.points.map(([px, py]) => place(px, py)), fill: sh.fill, stroke: sh.stroke, width: sh.width * s, opacity });
			else {
				const [x, y] = place(sh.x, sh.y);
				shapes.push({ kind: 'circle', x, y, r: sh.r * s, fill: sh.fill, stroke: sh.stroke, width: sh.width * s, opacity });
			}
		}
	}
	return shapes.length ? { rotation: layer.rotation, cx: rect.x + rect.width / 2, cy: rect.y + rect.height / 2, shapes } : null;
}

/** The cursor for a media layer of `clip` at timeline `time` (see `videoCursorStateAt`), or `null`. */
export function videoLayerCursor(clip: VideoMediaClip, asset: VideoAsset | undefined, time: number, project: { width: number; height: number }): VideoLayerCursor | null {
	const s = videoCursorStateAt(clip, asset, time);
	if (!s) return null;
	const style = resolveVideoCursorStyle(clip.cursor);
	return {
		x: s.x,
		y: s.y,
		sourceWidth: asset?.width ?? project.width,
		sourceHeight: asset?.height ?? project.height,
		sprite: style.sprite,
		size: style.size,
		rotation: s.rotation,
		opacity: s.opacity,
		clicks: s.clicks.map((c) => ({ x: c.x, y: c.y, effect: c.effect, color: c.color, progress: c.progress }))
	};
}
