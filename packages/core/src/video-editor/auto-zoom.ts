import { videoCameraView, videoTransformOfView } from './camera.js';
import { videoClipAnimationProperties } from './clip-animation.js';
import type { VideoEdit } from './edit.js';
import { placeVideoRect } from './evaluate.js';
import { videoClipInputEvents } from './events.js';
import { isVideoKeyframes, VIDEO_SPRING_PRESETS, type VideoEase, type VideoKey, type VideoSpringPreset } from './keyframes.js';
import { planVideoEdits, type VideoEditPlan, type VideoEditPlanInput } from './plan.js';
import { findVideoClip } from './timeline.js';
import type { VideoAsset, VideoMediaClip, VideoProject } from './types.js';

/**
 * Automatic zooms from click events (#553): a screen recording's clicks (its asset's input events,
 * #552) mapped through the clip onto the timeline, gathered into windows that zoom in shortly
 * before a click, hold, and ease back out, written as the clip's `scale`, `x` and `y` keyframes
 * with spring eases (#551). The framing is the camera's (`videoCameraView` /
 * `videoTransformOfView`, as baked camera moves use), kept inside the picture so a zoom never
 * shows past its edge. `planVideoAutoZooms` returns it as an edit plan to review and apply as one
 * undo step; `findVideoAutoZooms` gives the zooms alone, for a review panel to toggle and adjust.
 */

/** Zoom limits and defaults. */
export const VIDEO_AUTO_ZOOM_MIN = 1;
export const VIDEO_AUTO_ZOOM_MAX = 4;
export const VIDEO_AUTO_ZOOM_DEFAULTS = { zoom: 2, leadInMs: 600, holdMs: 1500, mergeGapMs: 1000, follow: false, spring: 'gentle' as VideoSpringPreset } as const;
/** Least time a zoom must hold after its click before easing out; clicks with less room left in the clip are skipped. */
export const VIDEO_AUTO_ZOOM_MIN_HOLD = 300;
/** How often (ms) a following zoom keys its centre along the smoothed pointer path. */
export const VIDEO_AUTO_ZOOM_FOLLOW_STEP = 100;
/** The spring every pan and zoom-out uses: over-damped, so it never overshoots past the picture's edge. */
const SETTLE: VideoEase = { spring: 'slow' };

/** A point of the source picture, in its pixels from the top left. */
export interface VideoAutoZoomPoint {
	x: number;
	y: number;
}

/** A click a zoom lands on: timeline `time` (ms), source `t` (ms) and where (source pixels). */
export interface VideoAutoZoomClick {
	time: number;
	t: number;
	x: number;
	y: number;
	button: number;
}

/**
 * One proposed zoom, in timeline ms: it starts zooming in at `start`, is fully in at `zoomedAt`
 * (its first click), holds (panning to later clicks, or following the pointer) until `holdUntil`,
 * and is back out at `end`.
 */
export interface VideoAutoZoom {
	/** `zoom1`, `zoom2`… in time order; stable for the same clicks and options, whatever is excluded or overridden. */
	id: string;
	start: number;
	zoomedAt: number;
	holdUntil: number;
	end: number;
	/** The zoom level (1–4). */
	zoom: number;
	/** Where it centres (source pixels): the first click, or the override. */
	target: VideoAutoZoomPoint;
	/** Whether the centre follows the pointer during the hold. */
	follow: boolean;
	/** The clicks it covers, in time order (merged windows cover more than one). */
	clicks: VideoAutoZoomClick[];
	/** True when `target` was set by hand. */
	manualTarget?: boolean;
}

/** A click left out, and why. */
export interface VideoAutoZoomSkip {
	time: number;
	x: number;
	y: number;
	reason: string;
}

/** A per-zoom change for review: turn it off, give it its own level, or centre it on a point of your choosing. */
export interface VideoAutoZoomOverride {
	/** The zoom's id (`zoom1`…). */
	id: string;
	/** False leaves the zoom out. */
	enabled?: boolean;
	/** Its own level (clamped to 1–4). */
	zoom?: number;
	/** Centre on this point instead of the click (source pixels); the centre then stays put. */
	target?: VideoAutoZoomPoint;
}

export interface VideoAutoZoomOptions {
	/** Zoom level (default 2), clamped to 1–4. */
	zoom?: number;
	/** How long the zoom takes to arrive before a click (ms, default 600); the zoom out takes as long. */
	leadInMs?: number;
	/** How long it holds after the last click of its window (ms, default 1500). */
	holdMs?: number;
	/** Windows closer than this (ms, default 1000) merge into one zoom that pans between their clicks. */
	mergeGapMs?: number;
	/** Follow the pointer, spring-smoothed, during each hold instead of holding on the click (default false). */
	follow?: boolean;
	/** The spring the zoom in plays (default gentle); pans and zoom outs use an over-damped spring so the framing never passes the edge. */
	spring?: VideoSpringPreset;
	/** Only clicks of these buttons (0 main, 1 middle, 2 secondary; default all). */
	buttons?: readonly number[];
	/** Changes per zoom, by id, for review. */
	overrides?: readonly VideoAutoZoomOverride[];
}

/** The zooms worked out for a clip. */
export interface VideoAutoZoomResult {
	clip: string;
	asset: string;
	/** Every zoom, before overrides turn any off (each with its override applied). */
	zooms: VideoAutoZoom[];
	/** Ids of zooms turned off by an override. */
	excluded: string[];
	skipped: VideoAutoZoomSkip[];
	/** Things worth telling the reviewer. */
	notes: string[];
}

const round = (n: number) => Math.round(n * 1000) / 1000 || 0;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** A zoom level clamped to 1–4 (`NaN` gives the default). */
export const clampVideoAutoZoom = (z: number | undefined): number => (z === undefined || !Number.isFinite(z) ? VIDEO_AUTO_ZOOM_DEFAULTS.zoom : clamp(z, VIDEO_AUTO_ZOOM_MIN, VIDEO_AUTO_ZOOM_MAX));

function nonNegative(v: number | undefined, fallback: number, name: string): number {
	if (v === undefined) return fallback;
	if (!Number.isFinite(v) || v < 0) throw new Error(`"${name}" must be a number of ms, 0 or more (got ${v}).`);
	return v;
}

/** The clip and its asset, checked: a media clip playing a video with input events, whose x, y and scale the zooms may key. */
function zoomTarget(project: VideoProject, clipId: string): { clip: VideoMediaClip; asset: VideoAsset; notes: string[] } {
	const found = findVideoClip(project, clipId);
	if (!found) throw new Error(`There is no clip "${clipId}" on the project's tracks; get_video_project lists the clips.`);
	const clip = found.clip;
	if (clip.type !== 'media') throw new Error(`Clip "${clipId}" is a ${clip.type} clip; automatic zooms need a media clip playing a screen recording.`);
	const asset = project.assets.find((a) => a.id === clip.asset);
	if (!asset) throw new Error(`Clip "${clipId}" plays asset "${clip.asset}", which is not in the project.`);
	if (asset.kind !== 'video') throw new Error(`Clip "${clipId}" plays a ${asset.kind} asset; automatic zooms need a video (a screen recording).`);
	if (!asset.events) throw new Error(`Clip "${clipId}" plays asset "${asset.id}", which has no input events; attach the recording's clicks with set_video_asset_events first.`);
	if (clip.camera) throw new Error(`Clip "${clipId}" has a camera move baked into its transform; clear it with clear_clip_camera_move before planning zooms.`);
	const t = clip.transform ?? {};
	const keyed = (['scale', 'x', 'y', 'rotation'] as const).filter((p) => isVideoKeyframes(t[p]));
	if (keyed.length)
		throw new Error(`Clip "${clipId}" already keys its ${keyed.join(', ')}, which automatic zooms would replace. Remove those keyframes first (remove_video_keyframes), or zoom it by hand with set_video_keyframes.`);
	if (typeof t.rotation === 'number' && t.rotation !== 0) throw new Error(`Clip "${clipId}" is rotated ${t.rotation}°; automatic zooms frame an upright picture. Set its rotation to 0 first.`);
	const notes: string[] = [];
	const moved = [clip.animateIn, clip.animateOut].flatMap((a) => (a ? videoClipAnimationProperties(a).filter((p) => p !== 'opacity') : []));
	if (moved.length) notes.push(`The clip's entrance or exit animation moves its ${[...new Set(moved)].join(', ')}; once the zooms key them, the animation leaves those alone and only fades.`);
	return { clip, asset, notes };
}

/**
 * The zooms for a clip's clicks (see the module comment): each click's window runs from
 * `leadInMs` before it to `holdMs` after; windows closer than `mergeGapMs` merge; clicks with too
 * little of the clip left after them to hold and ease out are skipped. Deterministic: the same
 * project and options give the same zooms and ids. Throws for an unknown clip, a clip without a
 * picture or input events, or one whose x, y, scale or rotation is already keyed.
 */
export function findVideoAutoZooms(project: VideoProject, clipId: string, options: VideoAutoZoomOptions = {}): VideoAutoZoomResult {
	const { clip, asset, notes } = zoomTarget(project, clipId);
	const zoom = clampVideoAutoZoom(options.zoom);
	if (options.zoom !== undefined && options.zoom !== zoom) notes.push(`Zoom ${options.zoom} is outside 1–4; using ${zoom}.`);
	const leadIn = nonNegative(options.leadInMs, VIDEO_AUTO_ZOOM_DEFAULTS.leadInMs, 'leadInMs');
	const hold = nonNegative(options.holdMs, VIDEO_AUTO_ZOOM_DEFAULTS.holdMs, 'holdMs');
	const mergeGap = nonNegative(options.mergeGapMs, VIDEO_AUTO_ZOOM_DEFAULTS.mergeGapMs, 'mergeGapMs');
	const follow = options.follow ?? false;
	const buttons = options.buttons ? new Set(options.buttons) : null;
	const end = clip.start + clip.duration;
	const skipped: VideoAutoZoomSkip[] = [];
	const clicks: VideoAutoZoomClick[] = [];
	for (const e of videoClipInputEvents(clip, asset, { kinds: ['click'] })) {
		if (e.kind !== 'click' || (buttons && !buttons.has(e.button))) continue;
		const c = { time: round(e.time), t: e.t, x: e.x, y: e.y, button: e.button };
		if (end - e.time < leadIn + VIDEO_AUTO_ZOOM_MIN_HOLD) skipped.push({ time: e.time, x: e.x, y: e.y, reason: `Only ${Math.round(end - e.time)} ms of the clip is left after it, too little to hold and ease out (${leadIn + VIDEO_AUTO_ZOOM_MIN_HOLD} ms).` });
		else clicks.push(c);
	}
	// Windows [t - leadIn, t + hold], merged when the gap between them is under mergeGap.
	const groups: { from: number; to: number; clicks: VideoAutoZoomClick[] }[] = [];
	for (const c of clicks) {
		const w = { from: c.time - leadIn, to: c.time + hold };
		const last = groups[groups.length - 1];
		if (last && w.from - last.to < mergeGap) {
			last.to = Math.max(last.to, w.to);
			last.clicks.push(c);
		} else groups.push({ ...w, clicks: [c] });
	}
	const overrides = new Map((options.overrides ?? []).map((o) => [o.id, o]));
	const known = new Set(groups.map((_, i) => `zoom${i + 1}`));
	const unknown = [...overrides.keys()].filter((id) => !known.has(id));
	if (unknown.length) throw new Error(`There is no zoom ${unknown.map((id) => `"${id}"`).join(', ')}; this plan's zooms are ${[...known].map((id) => `"${id}"`).join(', ') || 'none'}.`);
	const zooms: VideoAutoZoom[] = [];
	const excluded: string[] = [];
	groups.forEach((g, i) => {
		const id = `zoom${i + 1}`;
		const first = g.clicks[0];
		const last = g.clicks[g.clicks.length - 1];
		const start = Math.max(clip.start, first.time - leadIn);
		const holdUntil = Math.max(last.time, Math.min(last.time + hold, end - leadIn));
		const next = groups[i + 1];
		const out = Math.min(holdUntil + leadIn, end, next ? Math.max(holdUntil, next.clicks[0].time - leadIn) : Infinity);
		const o = overrides.get(id);
		const z: VideoAutoZoom = {
			id,
			start: round(start),
			zoomedAt: round(first.time),
			holdUntil: round(holdUntil),
			end: round(out),
			zoom: o?.zoom !== undefined ? clampVideoAutoZoom(o.zoom) : zoom,
			target: o?.target ? { x: o.target.x, y: o.target.y } : { x: first.x, y: first.y },
			follow: follow && !o?.target,
			clicks: g.clicks,
			...(o?.target ? { manualTarget: true } : {})
		};
		zooms.push(z);
		if (o?.enabled === false) excluded.push(id);
	});
	return { clip: clip.id, asset: asset.id, zooms, excluded, skipped, notes };
}

/** A framing to key: zoom and centre (source pixels), or `null` for the clip's own transform. */
interface Stop {
	t: number;
	view: { zoom: number; at: VideoAutoZoomPoint } | null;
	ease?: VideoEase;
}

/**
 * The pointer path through a zoom's hold, spring-smoothed (critically damped, about a 250 ms
 * settle) and sampled every `VIDEO_AUTO_ZOOM_FOLLOW_STEP` ms: timeline ms and source pixels.
 */
function followPath(clip: VideoMediaClip, asset: VideoAsset, z: VideoAutoZoom): { t: number; at: VideoAutoZoomPoint }[] {
	const raw = videoClipInputEvents(clip, asset, { kinds: ['pointer', 'click'], from: z.zoomedAt, to: z.holdUntil }).map((e) => ({ t: e.time, x: (e as { x: number }).x, y: (e as { y: number }).y }));
	raw.unshift({ t: z.zoomedAt, x: z.target.x, y: z.target.y });
	const at = (t: number): VideoAutoZoomPoint => {
		let i = 0;
		while (i < raw.length - 1 && raw[i + 1].t <= t) i++;
		const a = raw[i];
		const b = raw[i + 1];
		if (!b || b.t <= a.t) return { x: a.x, y: a.y };
		const u = (t - a.t) / (b.t - a.t);
		return { x: a.x + (b.x - a.x) * u, y: a.y + (b.y - a.y) * u };
	};
	// Critically damped spring: x'' = w²(target - x) - 2w x'.
	const w = 2 * Math.PI * 1.5;
	const dt = 5;
	const pos = { ...z.target };
	const vel = { x: 0, y: 0 };
	const out: { t: number; at: VideoAutoZoomPoint }[] = [];
	let next = z.zoomedAt + VIDEO_AUTO_ZOOM_FOLLOW_STEP;
	for (let t = z.zoomedAt; t < z.holdUntil - 1e-6; ) {
		const step = Math.min(dt, z.holdUntil - t);
		const goal = at(t + step);
		const h = step / 1000;
		for (const k of ['x', 'y'] as const) {
			vel[k] += (w * w * (goal[k] - pos[k]) - 2 * w * vel[k]) * h;
			pos[k] += vel[k] * h;
		}
		t += step;
		if (t >= next - 1e-6 || t >= z.holdUntil - 1e-6) {
			out.push({ t, at: { x: pos.x, y: pos.y } });
			next += VIDEO_AUTO_ZOOM_FOLLOW_STEP;
		}
	}
	return out;
}

/** The framing stops of one zoom (timeline ms). */
function zoomStops(clip: VideoMediaClip, asset: VideoAsset, z: VideoAutoZoom, spring: VideoSpringPreset, leadIn: number): Stop[] {
	const stops: Stop[] = [];
	const view = (at: VideoAutoZoomPoint) => ({ zoom: z.zoom, at });
	if (z.zoomedAt > z.start) stops.push({ t: z.start, view: null, ease: { spring } });
	stops.push({ t: z.zoomedAt, view: view(z.target) });
	if (z.follow) {
		for (const p of followPath(clip, asset, z)) stops.push({ t: p.t, view: view(p.at) });
	} else if (!z.manualTarget) {
		// Pan to each later click, arriving as it happens.
		let prev = z.clicks[0];
		for (const c of z.clicks.slice(1)) {
			if (c.x === prev.x && c.y === prev.y) continue;
			const from = Math.max(stops[stops.length - 1].t, c.time - leadIn);
			if (from > stops[stops.length - 1].t) stops.push({ t: from, view: stops[stops.length - 1].view });
			stops[stops.length - 1].ease = SETTLE;
			stops.push({ t: c.time, view: view({ x: c.x, y: c.y }) });
			prev = c;
		}
	}
	const last = stops[stops.length - 1];
	if (z.holdUntil > last.t) stops.push({ t: z.holdUntil, view: last.view });
	if (z.end > z.holdUntil) {
		stops[stops.length - 1].ease = SETTLE;
		stops.push({ t: z.end, view: null });
	}
	return stops;
}

/**
 * The clip's `scale`, `x` and `y` keys (clip ms) for zooms, with the picture kept in frame: each
 * framing's centre is moved just enough that the view stays inside the picture as placed (or
 * centred on it, along a side where the zoomed view is wider than the picture). Properties the
 * zooms leave unchanged are left out.
 */
export function videoAutoZoomKeys(project: VideoProject, clipId: string, zooms: readonly VideoAutoZoom[], options: Pick<VideoAutoZoomOptions, 'spring' | 'leadInMs'> = {}): Partial<Record<'scale' | 'x' | 'y', VideoKey[]>> {
	const { clip, asset } = zoomTarget(project, clipId);
	const spring = options.spring ?? VIDEO_AUTO_ZOOM_DEFAULTS.spring;
	if (!VIDEO_SPRING_PRESETS.includes(spring)) throw new Error(`"${spring}" is not a spring; use one of ${VIDEO_SPRING_PRESETS.join(', ')}.`);
	const leadIn = options.leadInMs ?? VIDEO_AUTO_ZOOM_DEFAULTS.leadInMs;
	const stage = { width: project.width, height: project.height };
	const t = clip.transform ?? {};
	const base = { x: typeof t.x === 'number' ? t.x : 0, y: typeof t.y === 'number' ? t.y : 0, scale: typeof t.scale === 'number' ? t.scale : 1 };
	const size = { width: asset.width ?? project.width, height: asset.height ?? project.height };
	const rect = placeVideoRect(stage, size, clip.fit ?? 'contain', base, 0);
	const cx = stage.width / 2;
	const cy = stage.height / 2;
	const transformOf = (v: Stop['view']) => {
		if (!v) return base;
		// The point on the stage, then the framing centred on it, kept inside the picture.
		const px = rect.x + (v.at.x / size.width) * rect.width;
		const py = rect.y + (v.at.y / size.height) * rect.height;
		const hw = stage.width / (2 * v.zoom);
		const hh = stage.height / (2 * v.zoom);
		const fx = rect.width >= 2 * hw ? clamp(px, rect.x + hw, rect.x + rect.width - hw) - cx : rect.x + rect.width / 2 - cx;
		const fy = rect.height >= 2 * hh ? clamp(py, rect.y + hh, rect.y + rect.height - hh) - cy : rect.y + rect.height / 2 - cy;
		const r = videoTransformOfView(videoCameraView({ zoom: v.zoom, x: fx, y: fy }, stage), base, stage);
		return { x: r.x, y: r.y, scale: r.scale };
	};
	const stops = [...zooms].sort((a, b) => a.start - b.start).flatMap((z) => (z.zoom > 1 ? zoomStops(clip, asset, z, spring, leadIn) : []));
	const out: Partial<Record<'scale' | 'x' | 'y', VideoKey[]>> = {};
	for (const p of ['scale', 'x', 'y'] as const) {
		const keys: VideoKey[] = stops.map((s) => ({ t: round(s.t - clip.start), v: transformOf(s.view)[p], ...(s.ease ? { ease: s.ease } : {}) }));
		// Drop keys inside a run of one value (keeping the run's ends), and eases on flat segments.
		const tidy: VideoKey[] = [];
		keys.forEach((k, i) => {
			const prev = keys[i - 1];
			const next = keys[i + 1];
			if (prev && next && prev.v === k.v && next.v === k.v) return;
			const kept = tidy[tidy.length - 1];
			// One zoom ending where the next starts: one key there, not two.
			if (kept && Math.abs(kept.t - k.t) < 1e-6 && kept.v === k.v) tidy.pop();
			tidy.push(next && next.v === k.v ? { t: k.t, v: k.v } : k);
		});
		if (tidy.some((k) => k.v !== base[p])) out[p] = tidy;
	}
	return out;
}

/** What `planVideoAutoZooms` gives: the plan (with its id `plan`), the project it would make, the zooms and notes. */
export type VideoAutoZoomPlanResult =
	| { ok: true; plan: VideoEditPlan; input: VideoEditPlanInput; project: VideoProject; zooms: VideoAutoZoom[]; applied: VideoAutoZoom[]; excluded: string[]; skipped: VideoAutoZoomSkip[]; notes: string[] }
	| { ok: false; error: string };

/**
 * Automatic zooms for a clip's clicks as an edit plan (see the module comment): `set_keyframes`
 * on its scale, x and y, reviewed before it applies as one undo step (`VideoEditorController.proposePlan`
 * with `input`, then `applyPlan`). `ok: false` with a reason when there is nothing to zoom on (no
 * clicks, all skipped or turned off) or the clip cannot be zoomed.
 */
export function planVideoAutoZooms(project: VideoProject, clipId: string, options: VideoAutoZoomOptions = {}): VideoAutoZoomPlanResult {
	let found: VideoAutoZoomResult;
	try {
		found = findVideoAutoZooms(project, clipId, options);
	} catch (e) {
		return { ok: false, error: (e as Error).message };
	}
	const off = new Set(found.excluded);
	const applied = found.zooms.filter((z) => !off.has(z.id) && z.zoom > 1);
	if (!found.zooms.length) {
		const why = found.skipped.length ? ` The ${found.skipped.length} click${found.skipped.length > 1 ? 's are' : ' is'} too close to the clip's end.` : ' The clip plays no clicks (check get_video_asset_events with kinds ["click"]).';
		return { ok: false, error: `There is nothing to zoom on in clip "${clipId}".${why}` };
	}
	if (!applied.length) return { ok: false, error: `Every zoom is turned off or at 1×, so the plan would change nothing; turn one back on or give it a zoom above 1.` };
	const keys = videoAutoZoomKeys(project, clipId, applied, options);
	const edits: VideoEdit[] = (['scale', 'x', 'y'] as const).flatMap((p) => (keys[p] ? [{ op: 'set_keyframes' as const, clip: clipId, property: p, keys: keys[p]! }] : []));
	const clicks = applied.reduce((n, z) => n + z.clicks.length, 0);
	const input: VideoEditPlanInput = {
		title: `Zoom in on ${clicks} click${clicks > 1 ? 's' : ''}`,
		description: `${applied.length} zoom${applied.length > 1 ? 's' : ''} on clip "${clipId}", keyed on its scale, x and y with spring eases; the framing stays inside the picture.${found.skipped.length ? ` ${found.skipped.length} click${found.skipped.length > 1 ? 's' : ''} near the end skipped.` : ''}`,
		source: 'plan_video_auto_zooms',
		edits,
		ranges: applied.map((z) => ({ from: z.start, to: z.end, reason: 'zoom', text: `${z.id}: ${z.zoom}× on ${z.clicks.length} click${z.clicks.length > 1 ? 's' : ''}${z.follow ? ', following the pointer' : ''}` }))
	};
	const r = planVideoEdits(project, input);
	if (!r.ok) return r;
	return { ok: true, plan: r.plan, input, project: r.project, zooms: found.zooms, applied, excluded: found.excluded, skipped: found.skipped, notes: found.notes };
}

/** Whether a clip plays a video asset with input events, so it can have automatic zooms (for showing a zoom panel). */
export function videoClipHasInputEvents(project: VideoProject, clipId: string | undefined): boolean {
	if (!clipId) return false;
	const clip = findVideoClip(project, clipId)?.clip;
	if (clip?.type !== 'media') return false;
	const asset = project.assets.find((a) => a.id === clip.asset);
	return asset?.kind === 'video' && !!asset.events;
}
