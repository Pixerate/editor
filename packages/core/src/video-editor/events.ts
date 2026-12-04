import { videoClipSourceTime } from './remap.js';
import { sortedVideoClips, videoAssetMap } from './timeline.js';
import { VIDEO_KEY_MODIFIERS, type VideoAsset, type VideoClip, type VideoInputEvents, type VideoKeyEvent, type VideoKeyModifier, type VideoMediaClip, type VideoPointerButtonEvent, type VideoPointerSample, type VideoProject } from './types.js';

/**
 * Input events of a screen recording: pointer moves, button presses and releases, and key presses,
 * kept on the asset in source time (ms) and source pixels, like a transcript. These helpers read
 * and tidy them (`parseVideoInputEvents`, `normalizeVideoInputEvents`), derive clicks from press
 * and release pairs (`videoInputClicks`), and map them through a clip's in point, speed or speed
 * ramp onto the timeline (`videoClipInputEvents`, `videoTrackInputEvents`). Events in source the
 * edit cuts out are left out of the timeline.
 */

/** The kinds of input event: pointer samples, button presses and releases, clicks (derived from press / release pairs) and key presses. */
export type VideoInputEventKind = 'pointer' | 'down' | 'up' | 'click' | 'key';
export const VIDEO_INPUT_EVENT_KINDS = ['pointer', 'down', 'up', 'click', 'key'] as const;

/** A press and its release with the same button: `t` and `x` / `y` where it was pressed, `end` when it was released, `moved` how far (source pixels) the pointer went in between. */
export interface VideoInputClick extends VideoPointerButtonEvent {
	end: number;
	moved: number;
}

/** One event of any kind, in source time (`t`, ms). */
export type VideoInputEvent = ({ kind: 'pointer' } & VideoPointerSample) | ({ kind: 'down' | 'up' } & VideoPointerButtonEvent) | ({ kind: 'click' } & VideoInputClick) | ({ kind: 'key' } & VideoKeyEvent);

/** An event where it plays on the timeline: `time` (and a click's `endTime`, when its release plays too) in timeline ms, `t` still in source ms. */
export type VideoTimelineInputEvent = VideoInputEvent & { time: number; endTime?: number; clip: string };

/** How many events of each kind (clicks derived from press / release pairs). */
export type VideoInputEventCounts = Record<VideoInputEventKind, number>;

// ---------------------------------------------------------------------------------------------
// Reading and tidying
// ---------------------------------------------------------------------------------------------

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (path: string, what: string): never => {
	throw new Error(`${path} ${what}.`);
};
const finite = (v: unknown, path: string, min?: number): number => {
	if (typeof v !== 'number' || !Number.isFinite(v)) return fail(path, 'must be a number');
	if (min !== undefined && v < min) fail(path, `must be at least ${min}`);
	return v;
};
const fields = (o: Record<string, unknown>, allowed: readonly string[], path: string) => {
	const unknown = Object.keys(o).find((k) => !allowed.includes(k));
	if (unknown) fail(`${path}.${unknown}`, `is not an event field; use ${allowed.join(', ')}`);
};
const EVENT_LISTS = ['pointer', 'down', 'up', 'keys'] as const;

/**
 * Input events from JSON, checked field by field (`path` names the first bad one in the error), then
 * tidied by `normalizeVideoInputEvents` (sorted, duplicates dropped). `t` is ms of the source (at
 * least 0), `x` / `y` source pixels from the top left, `button` 0 (main), 1 (middle) or 2
 * (secondary), `mods` any of shift, ctrl, alt, meta. `undefined` when there are no events.
 */
export function parseVideoInputEvents(v: unknown, path = 'events'): VideoInputEvents | undefined {
	if (v === undefined) return undefined;
	if (!isObject(v)) return fail(path, 'must be an object { pointer, down, up, keys } of event lists');
	fields(v, EVENT_LISTS, path);
	const list = <T>(key: (typeof EVENT_LISTS)[number], item: (o: Record<string, unknown>, at: string) => T): T[] | undefined => {
		const raw = v[key];
		if (raw === undefined) return undefined;
		if (!Array.isArray(raw)) return fail(`${path}.${key}`, 'must be a list');
		return raw.map((o, i) => {
			const at = `${path}.${key}[${i}]`;
			if (!isObject(o)) return fail(at, key === 'keys' ? 'must be an object { t, key, mods }' : key === 'pointer' ? 'must be an object { t, x, y }' : 'must be an object { t, x, y, button }');
			return item(o, at);
		});
	};
	const point = (o: Record<string, unknown>, at: string): VideoPointerSample => ({ t: finite(o.t, `${at}.t`, 0), x: finite(o.x, `${at}.x`), y: finite(o.y, `${at}.y`) });
	const button = (o: Record<string, unknown>, at: string): VideoPointerButtonEvent => {
		fields(o, ['t', 'x', 'y', 'button'], at);
		const b = finite(o.button, `${at}.button`, 0);
		if (!Number.isInteger(b)) fail(`${at}.button`, 'must be a whole number (0 main, 1 middle, 2 secondary)');
		return { ...point(o, at), button: b };
	};
	const events: VideoInputEvents = {
		pointer: list('pointer', (o, at) => (fields(o, ['t', 'x', 'y'], at), point(o, at))),
		down: list('down', button),
		up: list('up', button),
		keys: list('keys', (o, at) => {
			fields(o, ['t', 'key', 'mods'], at);
			if (typeof o.key !== 'string' || !o.key.length) fail(`${at}.key`, 'must be a non-empty string (the key as the browser names it, e.g. "a" or "Enter")');
			let mods: VideoKeyModifier[] | undefined;
			if (o.mods !== undefined) {
				if (!Array.isArray(o.mods)) fail(`${at}.mods`, `must be a list of ${VIDEO_KEY_MODIFIERS.join(', ')}`);
				(o.mods as unknown[]).forEach((m, k) => {
					if (!VIDEO_KEY_MODIFIERS.includes(m as VideoKeyModifier)) fail(`${at}.mods[${k}]`, `must be one of ${VIDEO_KEY_MODIFIERS.join(', ')}`);
				});
				mods = o.mods as VideoKeyModifier[];
			}
			return { t: finite(o.t, `${at}.t`, 0), key: o.key as string, ...(mods ? { mods } : {}) };
		})
	};
	return normalizeVideoInputEvents(events).events;
}

export interface VideoInputNormalizeResult {
	/** The tidied events (`undefined` when none are left). */
	events: VideoInputEvents | undefined;
	/** Exact repeats dropped. */
	duplicates: number;
	/** Events after `duration` dropped. */
	pastEnd: number;
}

const modsKey = (mods: readonly VideoKeyModifier[] | undefined) => VIDEO_KEY_MODIFIERS.filter((m) => mods?.includes(m));

/**
 * Tidies input events: each list sorted by time (ties keep their order), exact repeats dropped,
 * modifiers in the order shift, ctrl, alt, meta without repeats, and with `duration` (the asset's
 * length, ms) events after its end dropped. Empty lists are left out.
 */
export function normalizeVideoInputEvents(events: VideoInputEvents, options: { duration?: number } = {}): VideoInputNormalizeResult {
	let duplicates = 0;
	let pastEnd = 0;
	const tidy = <T extends { t: number }>(list: readonly T[] | undefined, key: (e: T) => string, clean: (e: T) => T = (e) => ({ ...e })): T[] | undefined => {
		if (!list?.length) return undefined;
		const seen = new Set<string>();
		const out: T[] = [];
		const sorted = list.map((e, i) => [e, i] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]);
		for (const [raw] of sorted) {
			if (options.duration !== undefined && raw.t > options.duration) {
				pastEnd++;
				continue;
			}
			const e = clean(raw);
			const k = key(e);
			if (seen.has(k)) {
				duplicates++;
				continue;
			}
			seen.add(k);
			out.push(e);
		}
		return out.length ? out : undefined;
	};
	const pointKey = (e: VideoPointerSample) => `${e.t}|${e.x}|${e.y}`;
	const buttonKey = (e: VideoPointerButtonEvent) => `${e.t}|${e.x}|${e.y}|${e.button}`;
	const out: VideoInputEvents = {};
	const pointer = tidy(events.pointer, pointKey, (e) => ({ t: e.t, x: e.x, y: e.y }));
	const down = tidy(events.down, buttonKey, (e) => ({ t: e.t, x: e.x, y: e.y, button: e.button }));
	const up = tidy(events.up, buttonKey, (e) => ({ t: e.t, x: e.x, y: e.y, button: e.button }));
	const keys = tidy(
		events.keys,
		(e) => `${e.t}|${e.key}|${(e.mods ?? []).join('+')}`,
		(e) => {
			const mods = modsKey(e.mods);
			return { t: e.t, key: e.key, ...(mods.length ? { mods } : {}) };
		}
	);
	if (pointer) out.pointer = pointer;
	if (down) out.down = down;
	if (up) out.up = up;
	if (keys) out.keys = keys;
	return { events: Object.keys(out).length ? out : undefined, duplicates, pastEnd };
}

/**
 * Clicks from press and release pairs: each press is paired with the next release of the same
 * button (at or after it, before that button is pressed again). Presses never released and
 * releases never pressed make no click. In time order.
 */
export function videoInputClicks(events: VideoInputEvents | undefined): VideoInputClick[] {
	if (!events?.down?.length || !events.up?.length) return [];
	const timeline = [...events.down.map((e) => ({ e, down: true })), ...events.up.map((e) => ({ e, down: false }))].sort((a, b) => a.e.t - b.e.t || Number(b.down) - Number(a.down));
	const pending = new Map<number, VideoPointerButtonEvent>();
	const out: VideoInputClick[] = [];
	for (const { e, down } of timeline) {
		if (down) pending.set(e.button, e);
		else {
			const press = pending.get(e.button);
			if (!press) continue;
			pending.delete(e.button);
			out.push({ t: press.t, x: press.x, y: press.y, button: press.button, end: e.t, moved: Math.round(Math.hypot(e.x - press.x, e.y - press.y) * 10) / 10 });
		}
	}
	return out.sort((a, b) => a.t - b.t);
}

/** How many events of each kind an asset holds (clicks derived from press / release pairs). */
export function videoInputEventCounts(events: VideoInputEvents | undefined): VideoInputEventCounts {
	return { pointer: events?.pointer?.length ?? 0, down: events?.down?.length ?? 0, up: events?.up?.length ?? 0, click: videoInputClicks(events).length, key: events?.keys?.length ?? 0 };
}

export interface VideoInputEventFilter {
	/** Kinds to include (default all). */
	kinds?: readonly VideoInputEventKind[];
	/** Only events at or after this time (ms; source time for an asset, timeline time on the timeline). */
	from?: number;
	/** Only events at or before this time (ms). */
	to?: number;
}

/** An asset's events of the chosen kinds between `from` and `to` (source ms) as one list in time order, each with its `kind`. */
export function videoInputEventList(events: VideoInputEvents | undefined, filter: VideoInputEventFilter = {}): VideoInputEvent[] {
	if (!events) return [];
	const kinds = new Set(filter.kinds ?? VIDEO_INPUT_EVENT_KINDS);
	const from = filter.from ?? -Infinity;
	const to = filter.to ?? Infinity;
	const out: VideoInputEvent[] = [];
	const add = (e: VideoInputEvent) => e.t >= from && e.t <= to && out.push(e);
	if (kinds.has('pointer')) for (const e of events.pointer ?? []) add({ kind: 'pointer', ...e });
	if (kinds.has('down')) for (const e of events.down ?? []) add({ kind: 'down', ...e });
	if (kinds.has('up')) for (const e of events.up ?? []) add({ kind: 'up', ...e });
	if (kinds.has('click')) for (const e of videoInputClicks(events)) add({ kind: 'click', ...e });
	if (kinds.has('key')) for (const e of events.keys ?? []) add({ kind: 'key', ...e });
	// Stable: kinds at one moment keep the order above (pointer, down, up, click, key).
	return out.map((e, i) => [e, i] as const).sort((a, b) => a[0].t - b[0].t || a[1] - b[1]).map(([e]) => e);
}

/**
 * How many of an asset's events lie past its duration, and (when its size is known) how many
 * pointer positions lie outside its picture. Used by `checkVideoProject` (`events-out-of-range`).
 */
export function videoInputEventsOutOfRange(asset: VideoAsset): { pastEnd: number; outside: number } {
	const ev = asset.events;
	if (!ev) return { pastEnd: 0, outside: 0 };
	const all: { t: number; x?: number; y?: number }[] = [...(ev.pointer ?? []), ...(ev.down ?? []), ...(ev.up ?? []), ...(ev.keys ?? [])];
	const pastEnd = asset.duration === undefined ? 0 : all.filter((e) => e.t > asset.duration!).length;
	const { width, height } = asset;
	const outside =
		width === undefined && height === undefined
			? 0
			: all.filter((e) => e.x !== undefined && e.y !== undefined && ((width !== undefined && (e.x < 0 || e.x > width)) || (height !== undefined && (e.y < 0 || e.y > height)))).length;
	return { pastEnd, outside };
}

// ---------------------------------------------------------------------------------------------
// Events on the timeline
// ---------------------------------------------------------------------------------------------

/**
 * The clip time (ms from the clip's start) at which a media clip first shows source time `source`
 * (ms), through its in point and speed or its speed ramp, or `null` when the clip does not play it
 * (before its in point, at or after its out point). In a freeze, the moment the freeze starts.
 */
export function videoClipTimeOfSource(clip: VideoMediaClip, source: number): number | null {
	const eps = 1e-6;
	if (!clip.timeRemap) {
		const t = (source - (clip.in ?? 0)) / (clip.speed ?? 1);
		return t >= -eps && t < clip.duration - eps ? Math.max(0, t) : null;
	}
	// A ramp only moves forwards (checkVideoTimeRemap), so the source time rises with clip time: bisect.
	if (source < videoClipSourceTime(clip, 0) - eps) return null;
	let lo = 0;
	let hi = clip.duration;
	if (videoClipSourceTime(clip, hi) < source - eps) return null;
	for (let i = 0; i < 48 && hi - lo > 1e-4; i++) {
		const mid = (lo + hi) / 2;
		if (videoClipSourceTime(clip, mid) >= source - eps) hi = mid;
		else lo = mid;
	}
	const t = videoClipSourceTime(clip, lo) >= source - eps ? lo : hi;
	return t < clip.duration - 1e-3 ? t : null;
}

/**
 * A media clip's asset events moved onto the timeline: each event whose source time the clip plays,
 * with its timeline `time` (and a click's `endTime` when its release plays too), in time order.
 * Events the edit cuts out (before the in point, after the out point) are left out. `from` / `to`
 * are timeline ms.
 */
export function videoClipInputEvents(clip: VideoClip, asset: VideoAsset | undefined, filter: VideoInputEventFilter = {}): VideoTimelineInputEvent[] {
	if (clip.type !== 'media' || !asset?.events) return [];
	const from = filter.from ?? -Infinity;
	const to = filter.to ?? Infinity;
	const out: VideoTimelineInputEvent[] = [];
	for (const e of videoInputEventList(asset.events, { kinds: filter.kinds })) {
		const at = videoClipTimeOfSource(clip, e.t);
		if (at === null) continue;
		const time = clip.start + at;
		if (time < from || time > to) continue;
		const end = e.kind === 'click' ? videoClipTimeOfSource(clip, e.end) : null;
		out.push({ ...e, time, ...(end !== null ? { endTime: clip.start + end } : {}), clip: clip.id });
	}
	return out;
}

/** The events every media clip on a track plays, on the timeline in time order (see `videoClipInputEvents`). Throws for an unknown track. */
export function videoTrackInputEvents(project: VideoProject, trackId: string, filter: VideoInputEventFilter = {}): VideoTimelineInputEvent[] {
	const track = project.tracks.find((t) => t.id === trackId);
	if (!track) throw new Error(`There is no track "${trackId}"; the tracks are ${project.tracks.map((t) => `"${t.id}"`).join(', ')}.`);
	const assets = videoAssetMap(project);
	return sortedVideoClips(track).flatMap((c) => (c.type === 'media' ? videoClipInputEvents(c, assets.get(c.asset), filter) : []));
}

const MOD_LABELS: Record<VideoKeyModifier, string> = { shift: 'Shift', ctrl: 'Ctrl', alt: 'Alt', meta: 'Meta' };

/** A key press as people write it: `"Meta+Shift+K"`, `"Enter"`, `"Space"`. */
export function formatVideoKey(e: Pick<VideoKeyEvent, 'key' | 'mods'>): string {
	const key = e.key === ' ' ? 'Space' : e.key.length === 1 ? e.key.toUpperCase() : e.key;
	return [...modsKey(e.mods).map((m) => MOD_LABELS[m]), key].join('+');
}

/** A mark on a clip's event lane: `t` in ms from the clip's start, what it is, and a label for its tooltip. */
export interface VideoClipEventTick {
	t: number;
	kind: 'click' | 'key';
	label: string;
}

const BUTTON_LABELS = ['Click', 'Middle-click', 'Right-click'];

/** The clicks and key presses a media clip plays, as marks for a timeline's event lane (clip-relative ms). Empty when its asset has none. */
export function videoClipEventTicks(clip: VideoClip, asset: VideoAsset | undefined): VideoClipEventTick[] {
	const ticks: VideoClipEventTick[] = [];
	for (const e of videoClipInputEvents(clip, asset, { kinds: ['click', 'key'] })) {
		if (e.kind === 'key') ticks.push({ t: e.time - clip.start, kind: 'key', label: formatVideoKey(e) });
		else if (e.kind === 'click') ticks.push({ t: e.time - clip.start, kind: 'click', label: `${BUTTON_LABELS[e.button] ?? `Button ${e.button} click`} at ${Math.round(e.x)}, ${Math.round(e.y)}` });
	}
	return ticks;
}
