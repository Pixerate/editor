/**
 * Screen and camera layouts (#556): stretches of the timeline that show a screen recording alone,
 * with the camera in a bubble, side by side with it, or the camera alone, moving between them
 * with an eased (spring by default) transition.
 *
 * Layouts are a project-level list (`VideoProject.layouts`), not a track: a range binds two of
 * the project's video tracks (or two clips on them) and places their pictures, so it holds no
 * clips of its own and spans tracks. Keeping it beside `frame` and `markers` leaves every track
 * consumer (edits, ripples, the timeline, EDL and ffmpeg) untouched.
 *
 * The resolver is pure: `videoLayoutAt` gives, for any moment, where each bound clip's picture
 * goes. A clip is placed by its own fit and transform in the composition as always; the layout
 * then maps that picture into its slot (scaling the clip's fitted box to cover or fit the slot,
 * centred) and cuts it to the slot's rounded rect or circle. So keys on the clip's own scale, x
 * and y (auto-zooms) still zoom the picture, inside its slot. `videoFrameAt` applies it, so the
 * canvas preview and SVG frames follow it; the ffmpeg export places each steady stretch with
 * crop, scale and a rounded alpha (`videoLayoutSegments`) and cuts transitions at the boundary.
 */
import { videoEaseProgress, videoValueAt } from './keyframes.js';
import { videoMaskPolygon, type VideoLayerMask } from './mask.js';
import { formatVideoSeconds, sortedVideoClips, videoClipEnd, VIDEO_TIME_EPSILON } from './timeline.js';
import { namedWithSuggestion } from '../animation-editor/issues.js';
import type { VideoEdit } from './edit.js';
import type { VideoEase } from './keyframes.js';
import type { VideoClip, VideoLayoutAnchor, VideoLayoutOverlay, VideoLayoutRange, VideoLayoutShape, VideoLayoutSplit, VideoLayoutTransition, VideoLayoutType, VideoProject, VideoTrack } from './types.js';

/** Bounds of each layout option (what the parser and tools accept). */
export const VIDEO_LAYOUT_LIMITS = {
	margin: { min: 0, max: 2000 },
	size: { min: 0.05, max: 1 },
	radius: { min: 0, max: 1 },
	aspect: { min: 0.25, max: 4 },
	shrinkTo: { min: 0.2, max: 1 },
	ratio: { min: 0.2, max: 0.8 },
	transition: { min: 1, max: 10000 }
} as const;

/** What a layout's missing options mean. */
export const VIDEO_LAYOUT_DEFAULTS = {
	anchor: 'bottom-right' as VideoLayoutAnchor,
	margin: 40,
	size: 0.28,
	shape: 'circle' as VideoLayoutShape,
	radius: 0.2,
	shrinkWhenZoomed: false,
	shrinkTo: 0.6,
	direction: 'auto' as const,
	ratio: 0.5,
	flip: false,
	ease: { spring: 'gentle' } as VideoEase
};

/** The screen zoom (its clip's scale) at which a `shrinkWhenZoomed` bubble reaches `shrinkTo`. */
export const VIDEO_LAYOUT_FULL_SHRINK_ZOOM = 2;

/** Labels for pickers and quick presets. */
export const VIDEO_LAYOUT_TYPE_LABELS: Record<VideoLayoutType, string> = { 'screen-only': 'Screen only', 'camera-overlay': 'Camera bubble', split: 'Split', 'camera-full': 'Camera full' };
export const VIDEO_LAYOUT_ANCHOR_LABELS: Record<VideoLayoutAnchor, string> = {
	'top-left': 'Top left',
	top: 'Top',
	'top-right': 'Top right',
	left: 'Left',
	right: 'Right',
	'bottom-left': 'Bottom left',
	bottom: 'Bottom',
	'bottom-right': 'Bottom right'
};

interface Rect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** A range's options with every default filled in (the split's direction worked out for the frame). */
export interface VideoResolvedLayoutOptions {
	overlay: Required<VideoLayoutOverlay>;
	split: { direction: 'horizontal' | 'vertical'; ratio: number; flip: boolean };
	transition: { duration: number; ease: VideoEase } | null;
}

export type VideoLayoutRole = 'screen' | 'camera';

/** Which role a clip plays in a range: a clip binding first, then its track's. */
export function videoLayoutRole(range: Pick<VideoLayoutRange, 'screen' | 'camera'>, track: string, clip: string): VideoLayoutRole | null {
	if (range.camera === clip) return 'camera';
	if (range.screen === clip) return 'screen';
	if (range.camera === track) return 'camera';
	if (range.screen === track) return 'screen';
	return null;
}

/** The clips a binding names: every clip of a top-level track, or the one clip. */
function boundClips(project: VideoProject, binding: string): { track: VideoTrack; clips: VideoClip[] } | null {
	const track = project.tracks.find((t) => t.id === binding);
	if (track) return { track, clips: sortedVideoClips(track) };
	for (const t of project.tracks) {
		const c = t.clips.find((x) => x.id === binding);
		if (c) return { track: t, clips: [c] };
	}
	return null;
}

/** The bound picture's width / height (its first media clip's asset), for a rounded bubble's default aspect. */
function bindingAspect(project: VideoProject, binding: string): number | null {
	const found = boundClips(project, binding);
	for (const c of found?.clips ?? []) {
		if (c.type !== 'media') continue;
		const a = project.assets.find((x) => x.id === c.asset);
		if (a?.width && a.height) return a.width / a.height;
	}
	return null;
}

/** A range's options with defaults filled in. */
export function resolveVideoLayoutOptions(project: Pick<VideoProject, 'width' | 'height' | 'assets' | 'tracks'>, range: VideoLayoutRange): VideoResolvedLayoutOptions {
	const D = VIDEO_LAYOUT_DEFAULTS;
	const o = range.overlay ?? {};
	const s = range.split ?? {};
	const shape = o.shape ?? D.shape;
	const aspect = shape === 'circle' ? 1 : (o.aspect ?? bindingAspect(project as VideoProject, range.camera) ?? 16 / 9);
	const direction = (s.direction ?? D.direction) === 'auto' ? (project.width >= project.height ? 'horizontal' : 'vertical') : (s.direction as 'horizontal' | 'vertical');
	return {
		overlay: { anchor: o.anchor ?? D.anchor, margin: o.margin ?? D.margin, size: o.size ?? D.size, shape, radius: shape === 'circle' ? 1 : (o.radius ?? D.radius), aspect, shrinkWhenZoomed: o.shrinkWhenZoomed ?? D.shrinkWhenZoomed, shrinkTo: o.shrinkTo ?? D.shrinkTo },
		split: { direction, ratio: s.ratio ?? D.ratio, flip: s.flip ?? D.flip },
		transition: range.transition ? { duration: range.transition.duration, ease: range.transition.ease ?? D.ease } : null
	};
}

/** Where a role goes in a range: its slot (composition px), corner radius (fraction of half the shorter side), how the picture fills it, and the point a bubble shrinks towards. */
export interface VideoLayoutSlot {
	slot: Rect;
	radius: number;
	fit: 'contain' | 'cover';
	pivot: [number, number];
}

/** A camera bubble's rect and the point on it held by its anchor. */
function bubble(frame: { width: number; height: number }, o: Required<VideoLayoutOverlay>): { rect: Rect; pivot: [number, number] } {
	const m = Math.min(o.margin, Math.min(frame.width, frame.height) / 2 - 1);
	let h = o.size * Math.min(frame.width, frame.height);
	let w = h * o.aspect;
	// Keep it inside the margins.
	const k = Math.min(1, (frame.width - 2 * m) / w, (frame.height - 2 * m) / h);
	w *= Math.max(0, k);
	h *= Math.max(0, k);
	const a = o.anchor;
	const x = a.endsWith('left') ? m : a.endsWith('right') ? frame.width - m - w : (frame.width - w) / 2;
	const y = a.startsWith('top') ? m : a.startsWith('bottom') ? frame.height - m - h : (frame.height - h) / 2;
	const px = a.endsWith('left') ? x : a.endsWith('right') ? x + w : x + w / 2;
	const py = a.startsWith('top') ? y : a.startsWith('bottom') ? y + h : y + h / 2;
	return { rect: { x, y, width: w, height: h }, pivot: [px, py] };
}

/** The slots of a range's type: null for a role it hides. */
export function videoLayoutSlots(project: Pick<VideoProject, 'width' | 'height' | 'assets' | 'tracks'>, range: VideoLayoutRange): Record<VideoLayoutRole, VideoLayoutSlot | null> {
	const W = project.width;
	const H = project.height;
	const full: Rect = { x: 0, y: 0, width: W, height: H };
	const centre = (r: Rect): [number, number] => [r.x + r.width / 2, r.y + r.height / 2];
	const opts = resolveVideoLayoutOptions(project, range);
	switch (range.type) {
		case 'screen-only':
			return { screen: { slot: full, radius: 0, fit: 'contain', pivot: centre(full) }, camera: null };
		case 'camera-full':
			return { screen: null, camera: { slot: full, radius: 0, fit: 'cover', pivot: centre(full) } };
		case 'camera-overlay': {
			const b = bubble(project, opts.overlay);
			return { screen: { slot: full, radius: 0, fit: 'contain', pivot: centre(full) }, camera: { slot: b.rect, radius: opts.overlay.radius, fit: 'cover', pivot: b.pivot } };
		}
		case 'split': {
			const { direction, ratio, flip } = opts.split;
			let screen: Rect;
			let camera: Rect;
			if (direction === 'horizontal') {
				const sw = ratio * W;
				screen = { x: flip ? W - sw : 0, y: 0, width: sw, height: H };
				camera = { x: flip ? 0 : sw, y: 0, width: W - sw, height: H };
			} else {
				const sh = ratio * H;
				screen = { x: 0, y: flip ? H - sh : 0, width: W, height: sh };
				camera = { x: 0, y: flip ? 0 : sh, width: W, height: H - sh };
			}
			return { screen: { slot: screen, radius: 0, fit: 'contain', pivot: centre(screen) }, camera: { slot: camera, radius: 0, fit: 'cover', pivot: centre(camera) } };
		}
	}
}

/**
 * Where a bound clip's picture goes at a moment: every point `p` of its picture as the clip
 * places it in the composition moves to `p × scale + (dx, dy)`, and only `window` (with corners of
 * `radius` px) shows, at `opacity` (0 hides it).
 */
export interface VideoLayoutPlacement {
	range: string;
	role: VideoLayoutRole;
	scale: number;
	dx: number;
	dy: number;
	window: Rect;
	radius: number;
	opacity: number;
	/** 0–1 through the transition into `range` (absent when settled). */
	transition?: number;
}

type Geometry = Omit<VideoLayoutPlacement, 'range' | 'role' | 'transition'>;

/** The geometry of a slot for a clip whose fitted picture (without its transform) is `box`. */
function fitInto(slot: VideoLayoutSlot, box: Rect): Geometry {
	const s = slot.slot;
	const bw = Math.max(1e-6, box.width);
	const bh = Math.max(1e-6, box.height);
	const scale = slot.fit === 'cover' ? Math.max(s.width / bw, s.height / bh) : Math.min(s.width / bw, s.height / bh);
	return {
		scale,
		dx: s.x + s.width / 2 - (box.x + bw / 2) * scale,
		dy: s.y + s.height / 2 - (box.y + bh / 2) * scale,
		window: { ...s },
		radius: (slot.radius * Math.min(s.width, s.height)) / 2,
		opacity: 1
	};
}

/** A slot scaled by `f` about its pivot (a bubble shrinking towards its anchor). */
function shrunk(slot: VideoLayoutSlot, f: number): VideoLayoutSlot {
	if (f >= 1) return slot;
	const [px, py] = slot.pivot;
	const s = slot.slot;
	return { ...slot, slot: { x: px + (s.x - px) * f, y: py + (s.y - py) * f, width: s.width * f, height: s.height * f } };
}

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** The screen's zoom at `time`: the scale (keyed or not) of the clip its binding plays then. */
export function videoLayoutScreenZoom(project: VideoProject, screen: string, time: number): number {
	const found = boundClips(project, screen);
	const clip = found?.clips.find((c) => time >= c.start - VIDEO_TIME_EPSILON && time < videoClipEnd(c));
	return clip ? videoValueAt(clip.transform?.scale, time - clip.start, 1) : 1;
}

/** How much a `shrinkWhenZoomed` bubble is shrunk at a screen zoom (1 at 1×, `shrinkTo` at 2× and beyond). */
export function videoLayoutShrinkFactor(overlay: Pick<Required<VideoLayoutOverlay>, 'shrinkWhenZoomed' | 'shrinkTo'>, zoom: number): number {
	if (!overlay.shrinkWhenZoomed) return 1;
	const amount = clamp01((zoom - 1) / (VIDEO_LAYOUT_FULL_SHRINK_ZOOM - 1));
	return 1 - (1 - overlay.shrinkTo) * amount;
}

/** One layout state for a role at a moment (null: hidden). `zoom` is the screen's scale (1 to ignore the shrink). */
function roleGeometry(project: VideoProject, range: VideoLayoutRange, role: VideoLayoutRole, box: Rect, zoom: number): Geometry | null {
	let slot = videoLayoutSlots(project, range)[role];
	if (!slot) return null;
	if (role === 'camera' && range.type === 'camera-overlay') slot = shrunk(slot, videoLayoutShrinkFactor(resolveVideoLayoutOptions(project, range).overlay, zoom));
	return fitInto(slot, box);
}

/** A clip as it is placed without a layout. */
const natural = (project: Pick<VideoProject, 'width' | 'height'>): Geometry => ({ scale: 1, dx: 0, dy: 0, window: { x: 0, y: 0, width: project.width, height: project.height }, radius: 0, opacity: 1 });

/** Whether a geometry leaves the picture as it is (so nothing needs doing). */
export const isNaturalVideoLayoutPlacement = (g: Geometry, project: Pick<VideoProject, 'width' | 'height'>): boolean =>
	g.opacity >= 1 && Math.abs(g.scale - 1) < 1e-9 && Math.abs(g.dx) < 1e-6 && Math.abs(g.dy) < 1e-6 && g.radius <= 1e-6 && g.window.x <= 1e-6 && g.window.y <= 1e-6 && g.window.width >= project.width - 1e-6 && g.window.height >= project.height - 1e-6;

function mix(a: Geometry, b: Geometry, t: number): Geometry {
	return {
		scale: Math.max(0, lerp(a.scale, b.scale, t)),
		dx: lerp(a.dx, b.dx, t),
		dy: lerp(a.dy, b.dy, t),
		window: { x: lerp(a.window.x, b.window.x, t), y: lerp(a.window.y, b.window.y, t), width: Math.max(0, lerp(a.window.width, b.window.width, t)), height: Math.max(0, lerp(a.window.height, b.window.height, t)) },
		radius: Math.max(0, lerp(a.radius, b.radius, t)),
		opacity: clamp01(lerp(a.opacity, b.opacity, t))
	};
}

/** The layout in force at a moment: the range, and the one it is moving in from (null: none, the tracks as placed). */
export interface VideoLayoutMoment {
	range: VideoLayoutRange;
	/** While the transition into `range` plays: the range before it (null when nothing comes before), and how far through it is. */
	from?: VideoLayoutRange | null;
	/** 0–1 through the transition (linear in time; `eased` is after its ease). */
	progress?: number;
	eased?: number;
	/**
	 * Where a clip's picture goes now: `track` and `clip` say which clip; `box` is where its fit puts
	 * its picture in the composition, without its own transform. Null when the range (and, in a
	 * transition, the one before) does not bind it; opacity 0 when it hides it.
	 */
	place(track: string, clip: string, box: Rect): VideoLayoutPlacement | null;
}

/** The ranges sorted by start. */
const sortedRanges = (project: Pick<VideoProject, 'layouts'>) => [...(project.layouts ?? [])].sort((a, b) => a.start - b.start);

/**
 * The transition window into range `i` of `ranges`: centred on its start, half its duration
 * either side, clamped to the room before (the range before it, or the gap) and its own length.
 */
export function videoLayoutTransitionWindow(ranges: readonly VideoLayoutRange[], i: number): { from: number; to: number; before: VideoLayoutRange | null } | null {
	const r = ranges[i];
	if (!r.transition) return null;
	const prev = i > 0 ? ranges[i - 1] : null;
	const adjacent = prev && Math.abs(prev.end - r.start) <= VIDEO_TIME_EPSILON ? prev : null;
	const room = adjacent ? adjacent.end - adjacent.start : r.start - (prev ? prev.end : 0);
	const half = Math.min(r.transition.duration / 2, room, r.end - r.start);
	if (!(half > 0)) return null;
	return { from: r.start - half, to: r.start + half, before: adjacent };
}

/**
 * The layout at `time` (ms), or null when no range covers it. Pure: previews, frame renders and
 * agents all place pictures the same way. With `settled`, transitions are ignored (a cut at each
 * range's start) and so is the shrink while zoomed: what the ffmpeg export draws.
 */
export function videoLayoutAt(project: VideoProject, time: number, options: { settled?: boolean } = {}): VideoLayoutMoment | null {
	const ranges = sortedRanges(project);
	if (!ranges.length) return null;
	const zoomFor = (r: VideoLayoutRange) => (options.settled || r.type !== 'camera-overlay' ? 1 : videoLayoutScreenZoom(project, r.screen, time));
	const steady = (r: VideoLayoutRange, role: VideoLayoutRole | null, box: Rect): Geometry | 'hidden' | null => {
		if (!role) return null;
		return roleGeometry(project, r, role, box, zoomFor(r)) ?? 'hidden';
	};
	if (!options.settled)
		for (let i = 0; i < ranges.length; i++) {
			const w = videoLayoutTransitionWindow(ranges, i);
			if (!w || time < w.from || time >= w.to) continue;
			const range = ranges[i];
			const from = w.before;
			const progress = (time - w.from) / (w.to - w.from);
			const eased = videoEaseProgress(range.transition!.ease ?? VIDEO_LAYOUT_DEFAULTS.ease, progress);
			return {
				range,
				from,
				progress,
				eased,
				place(track, clip, box) {
					const roleTo = videoLayoutRole(range, track, clip);
					const roleFrom = from ? videoLayoutRole(from, track, clip) : null;
					if (!roleTo && !roleFrom) return null;
					const a = (from ? steady(from, roleFrom, box) : null) ?? natural(project);
					const b = steady(range, roleTo, box) ?? natural(project);
					if (a === 'hidden' && b === 'hidden') return { range: range.id, role: (roleTo ?? roleFrom)!, ...natural(project), opacity: 0, transition: progress };
					const start = a === 'hidden' ? { ...(b as Geometry), opacity: 0 } : a;
					const end = b === 'hidden' ? { ...(a as Geometry), opacity: 0 } : b;
					return { range: roleTo ? range.id : from!.id, role: (roleTo ?? roleFrom)!, ...mix(start, end, eased), transition: progress };
				}
			};
		}
	const range = ranges.find((r) => time >= r.start - VIDEO_TIME_EPSILON && time < r.end - VIDEO_TIME_EPSILON);
	if (!range) return null;
	return {
		range,
		place(track, clip, box) {
			const role = videoLayoutRole(range, track, clip);
			const g = steady(range, role, box);
			if (!g || !role) return null;
			if (g === 'hidden') return { range: range.id, role, ...natural(project), opacity: 0 };
			return { range: range.id, role, ...g };
		}
	};
}

/** A rect moved through a placement. */
export function videoLayoutMapRect(p: Pick<VideoLayoutPlacement, 'scale' | 'dx' | 'dy'>, r: Rect): Rect {
	return { x: r.x * p.scale + p.dx, y: r.y * p.scale + p.dy, width: r.width * p.scale, height: r.height * p.scale };
}

/** The placement's window as a layer mask (its rounded rect or circle), or null when it cuts nothing off the frame. */
export function videoLayoutMask(p: Pick<VideoLayoutPlacement, 'window' | 'radius'>, project: Pick<VideoProject, 'width' | 'height'>): VideoLayerMask | null {
	const w = p.window;
	if (p.radius <= 1e-6 && w.x <= 1e-6 && w.y <= 1e-6 && w.x + w.width >= project.width - 1e-6 && w.y + w.height >= project.height - 1e-6) return null;
	const half = Math.min(w.width, w.height) / 2;
	const cornerRadius = half > 0 ? Math.min(1, p.radius / half) : 0;
	return { points: videoMaskPolygon({ shape: 'rectangle', x: 0.5, y: 0.5, width: 1, height: 1, cornerRadius }, w), feather: 0, inverted: false };
}

/** A steady stretch of a clip for the ffmpeg export: placed by `placement`, hidden, or as it is (null). */
export interface VideoLayoutSegment {
	from: number;
	to: number;
	placement: VideoLayoutPlacement | 'hidden' | null;
}

/**
 * A bound clip's time from `from` to `to` (timeline ms) cut at every range boundary, each piece
 * with its settled placement (no transitions, no shrink): how the ffmpeg export places it.
 * Neighbouring pieces placed alike are merged.
 */
export function videoLayoutSegments(project: VideoProject, track: string, clip: string, box: Rect, from: number, to: number): VideoLayoutSegment[] {
	const cuts = new Set<number>([from, to]);
	for (const r of project.layouts ?? []) for (const t of [r.start, r.end]) if (t > from && t < to) cuts.add(t);
	const times = [...cuts].sort((a, b) => a - b);
	const out: VideoLayoutSegment[] = [];
	for (let i = 0; i + 1 < times.length; i++) {
		const a = times[i];
		const b = times[i + 1];
		if (b - a < 1e-6) continue;
		const moment = videoLayoutAt(project, (a + b) / 2, { settled: true });
		const p = moment?.place(track, clip, box) ?? null;
		const placement = !p || isNaturalVideoLayoutPlacement(p, project) ? null : p.opacity <= 0 ? 'hidden' : p;
		const last = out[out.length - 1];
		if (last && JSON.stringify(last.placement) === JSON.stringify(placement)) last.to = b;
		else out.push({ from: a, to: b, placement });
	}
	return out;
}

/** Whether any range binds a clip (by its own id or its track's). */
export function videoClipHasLayout(project: Pick<VideoProject, 'layouts'>, track: string, clip: string): boolean {
	return (project.layouts ?? []).some((r) => videoLayoutRole(r, track, clip) !== null);
}

// ---------------------------------------------------------------------------------------------
// Bindings, checks and edits (shared by the tools and the UI)
// ---------------------------------------------------------------------------------------------

/** Why `binding` cannot be a layout's screen or camera (null when it can): it must be a top-level video track, or a picture clip on one. */
export function videoLayoutBindingProblem(project: VideoProject, binding: string, role: VideoLayoutRole): string | null {
	const track = project.tracks.find((t) => t.id === binding);
	if (track) return track.kind === 'video' ? null : `Track "${binding}" is an audio track; bind the ${role} to a video track.`;
	for (const t of project.tracks) {
		const c = t.clips.find((x) => x.id === binding);
		if (!c) continue;
		if (t.kind !== 'video') return `Clip "${binding}" is on audio track "${t.id}"; bind the ${role} to a video track or a clip on one.`;
		if (c.type === 'text' || c.type === 'adjustment') return `Clip "${binding}" is a ${c.type === 'text' ? 'title' : 'adjustment clip'}; bind the ${role} to a picture: a video track, or a media or compound clip.`;
		return null;
	}
	const inside = (project.sequences ?? []).some((q) => q.tracks.some((t) => t.id === binding || t.clips.some((c) => c.id === binding)));
	if (inside) return `"${binding}" is inside a nested sequence; layouts place the project's own tracks, so bind the ${role} to a top-level video track or the compound clip.`;
	const names = [...project.tracks.filter((t) => t.kind === 'video').map((t) => t.id), ...project.tracks.filter((t) => t.kind === 'video').flatMap((t) => t.clips.map((c) => c.id))];
	return `There is no track or clip ${namedWithSuggestion(binding, names)} to bind the ${role} to; the video tracks are ${project.tracks.filter((t) => t.kind === 'video').map((t) => `"${t.id}"`).join(', ') || 'none'}.`;
}

/** The top-level track a binding draws on (itself, or the clip's track). */
export function videoLayoutBindingTrack(project: Pick<VideoProject, 'tracks'>, binding: string): VideoTrack | null {
	return project.tracks.find((t) => t.id === binding) ?? project.tracks.find((t) => t.clips.some((c) => c.id === binding)) ?? null;
}

/** Why a range cannot go in the project as it stands (null when it can): bad bindings, or another range it overlaps. */
export function videoLayoutRangeProblem(project: VideoProject, range: VideoLayoutRange): string | null {
	for (const role of ['screen', 'camera'] as const) {
		const problem = videoLayoutBindingProblem(project, range[role], role);
		if (problem) return problem;
	}
	const others = sortedRanges(project).filter((r) => r.id !== range.id);
	const hit = others.find((r) => range.start < r.end - VIDEO_TIME_EPSILON && r.start < range.end - VIDEO_TIME_EPSILON);
	if (hit) {
		const after = others.filter((r) => r.start >= hit.end - VIDEO_TIME_EPSILON).reduce((m, r) => Math.min(m, r.start), Infinity);
		const free = range.start < hit.start ? `it could end at ${formatVideoSeconds(hit.start)}` : `it could start at ${formatVideoSeconds(hit.end)}${Number.isFinite(after) ? ` (and end by ${formatVideoSeconds(after)})` : ''}`;
		return `Layout range ${formatVideoSeconds(range.start)}-${formatVideoSeconds(range.end)} overlaps "${hit.id}" (${hit.type}, ${formatVideoSeconds(hit.start)}-${formatVideoSeconds(hit.end)}); ranges cannot overlap: ${free}, or change or remove "${hit.id}" first.`;
	}
	return null;
}

/**
 * Guesses which tracks are the screen and the camera: the screen is the first video track whose
 * media has input events or is named like a screen recording, the camera the first other video
 * track with media (one named like a camera first).
 */
export function videoLayoutDefaultBindings(project: VideoProject): { screen?: string; camera?: string } {
	const video = project.tracks.filter((t) => t.kind === 'video' && t.clips.some((c) => c.type === 'media' || c.type === 'sequence'));
	const hasEvents = (t: VideoTrack) => t.clips.some((c) => c.type === 'media' && !!project.assets.find((a) => a.id === c.asset)?.events);
	const named = (t: VideoTrack, re: RegExp) => re.test(`${t.id} ${t.name ?? ''}`);
	const used = project.layouts?.[project.layouts.length - 1];
	if (used) return { screen: used.screen, camera: used.camera };
	const screen = video.find(hasEvents) ?? video.find((t) => named(t, /screen|record|capture|demo/i)) ?? video[video.length - 1];
	const rest = video.filter((t) => t !== screen);
	const camera = rest.find((t) => named(t, /cam|face|presenter|speaker|talking|head/i)) ?? rest[0];
	return { ...(screen ? { screen: screen.id } : {}), ...(camera ? { camera: camera.id } : {}) };
}

/** Whether a layout panel has anything to do: the project has layout ranges, or two video tracks with media to lay out. */
export function videoProjectCanHaveLayouts(project: Pick<VideoProject, 'tracks' | 'layouts'>): boolean {
	if (project.layouts?.length) return true;
	return project.tracks.filter((t) => t.kind === 'video' && t.clips.some((c) => c.type === 'media' || c.type === 'sequence')).length >= 2;
}

/** Fields of a range to set: `null` removes an option group or one of its fields. */
export interface VideoLayoutRangeSpec {
	/** The range to change; leave out to add one. */
	id?: string;
	start?: number;
	end?: number;
	type?: VideoLayoutType;
	screen?: string;
	camera?: string;
	overlay?: { [K in keyof VideoLayoutOverlay]?: VideoLayoutOverlay[K] | null } | null;
	split?: { [K in keyof VideoLayoutSplit]?: VideoLayoutSplit[K] | null } | null;
	transition?: VideoLayoutTransition | null;
}

/** A fresh `layoutN` id. */
function freshLayoutId(project: Pick<VideoProject, 'layouts'>): string {
	const ids = new Set((project.layouts ?? []).map((r) => r.id));
	let n = 1;
	while (ids.has(`layout${n}`)) n++;
	return `layout${n}`;
}

function mergeGroup<T extends object>(current: T | undefined, patch: { [K in keyof T]?: T[K] | null } | null | undefined): T | undefined {
	if (patch === undefined) return current;
	if (patch === null) return undefined;
	const out: Record<string, unknown> = { ...(current ?? {}) };
	for (const [k, v] of Object.entries(patch)) {
		if (v === null) delete out[k];
		else if (v !== undefined) out[k] = v;
	}
	return Object.keys(out).length ? (out as T) : undefined;
}

/**
 * The edit that adds a range (no `id`) or changes one, checked first: an unknown id, a missing
 * start, end or type for a new range, an end before the start, bindings that are not top-level
 * video tracks or picture clips, and an overlap with another range each throw an error saying how
 * to fix it. New ranges without `screen` / `camera` take the last range's bindings.
 */
export function videoSetLayoutRangeEdit(project: VideoProject, spec: VideoLayoutRangeSpec): { edit: VideoEdit; range: VideoLayoutRange; created: boolean } {
	const ranges = project.layouts ?? [];
	let current: VideoLayoutRange | undefined;
	if (spec.id !== undefined) {
		current = ranges.find((r) => r.id === spec.id);
		if (!current) throw new Error(`There is no layout range ${namedWithSuggestion(spec.id, ranges.map((r) => r.id))}; the ranges are ${ranges.map((r) => `"${r.id}"`).join(', ') || 'none'}. Leave "id" out to add a range.`);
	}
	if (!current) {
		const missing = (['start', 'end', 'type'] as const).filter((k) => spec[k] === undefined);
		if (missing.length) throw new Error(`A new layout range needs ${missing.map((m) => `"${m}"`).join(', ')}; give the time span and one of screen-only, camera-overlay, split, camera-full.`);
	}
	const last = ranges[ranges.length - 1];
	const screen = spec.screen ?? current?.screen ?? last?.screen;
	const camera = spec.camera ?? current?.camera ?? last?.camera;
	if (screen === undefined || camera === undefined) {
		const video = project.tracks.filter((t) => t.kind === 'video').map((t) => `"${t.id}"`);
		throw new Error(`Name the ${screen === undefined ? 'screen' : 'camera'} track or clip ("${screen === undefined ? 'screen' : 'camera'}"); the first range has nothing to take it from. The video tracks are ${video.join(', ') || 'none'}.`);
	}
	const next: VideoLayoutRange = {
		id: current?.id ?? freshLayoutId(project),
		start: spec.start ?? current!.start,
		end: spec.end ?? current!.end,
		type: spec.type ?? current!.type,
		screen,
		camera
	};
	if (!(next.start >= 0)) throw new Error(`"start" must be 0 or later (got ${next.start}).`);
	if (!(next.end > next.start)) throw new Error(`The range must end after it starts: ${formatVideoSeconds(next.start)} to ${formatVideoSeconds(next.end)}.`);
	if (screen === camera) throw new Error(`The screen and the camera are both "${screen}"; bind them to different tracks or clips.`);
	const overlay = mergeGroup(current?.overlay, spec.overlay);
	const split = mergeGroup(current?.split, spec.split);
	const transition = spec.transition === undefined ? current?.transition : (spec.transition ?? undefined);
	if (overlay) next.overlay = overlay as VideoLayoutOverlay;
	if (split) next.split = split as VideoLayoutSplit;
	if (transition) next.transition = transition;
	const problem = videoLayoutRangeProblem(project, next);
	if (problem) throw new Error(problem);
	return { edit: { op: 'set_layout_range', range: next }, range: next, created: !current };
}

/** The edit that removes a range; throws when there is none by that id. */
export function videoRemoveLayoutRangeEdit(project: VideoProject, id: string): { edit: VideoEdit; remaining: string[] } {
	const ranges = project.layouts ?? [];
	if (!ranges.some((r) => r.id === id)) throw new Error(`There is no layout range ${namedWithSuggestion(id, ranges.map((r) => r.id))}; the ranges are ${ranges.map((r) => `"${r.id}"`).join(', ') || 'none'}.`);
	return { edit: { op: 'remove_layout_range', range: id }, remaining: ranges.filter((r) => r.id !== id).map((r) => r.id) };
}

/** The range covering `time` (ms), if any. */
export function videoLayoutRangeAt(project: Pick<VideoProject, 'layouts'>, time: number): VideoLayoutRange | null {
	return sortedRanges(project).find((r) => time >= r.start - VIDEO_TIME_EPSILON && time < r.end - VIDEO_TIME_EPSILON) ?? null;
}

/** Default length (ms) of a range a quick preset adds. */
export const VIDEO_LAYOUT_QUICK_LENGTH = 5000;

/**
 * What a quick preset does at the playhead: switch the range under it to `type`, or add a range
 * of `type` from the playhead up to the next range, at most `VIDEO_LAYOUT_QUICK_LENGTH` ms (to the
 * project's end when that is later than the playhead), bound as `bindings` (default the last
 * range's, else `videoLayoutDefaultBindings`).
 */
export function videoLayoutQuickSpec(project: VideoProject, time: number, type: VideoLayoutType, bindings: { screen?: string; camera?: string } = {}): VideoLayoutRangeSpec {
	const under = videoLayoutRangeAt(project, time);
	if (under) return { id: under.id, type, ...(bindings.screen ? { screen: bindings.screen } : {}), ...(bindings.camera ? { camera: bindings.camera } : {}) };
	const next = sortedRanges(project).find((r) => r.start > time + VIDEO_TIME_EPSILON);
	const projectEnd = Math.max(0, ...project.tracks.flatMap((t) => t.clips.map(videoClipEnd)));
	let end = time + VIDEO_LAYOUT_QUICK_LENGTH;
	if (projectEnd > time + 1) end = Math.min(end, projectEnd);
	if (next) end = Math.min(end, next.start);
	const guess = videoLayoutDefaultBindings(project);
	return { start: time, end, type, screen: bindings.screen ?? guess.screen, camera: bindings.camera ?? guess.camera };
}

/** A range as agents and panels read it: its options with defaults, where each role sits (null: hidden) and its transition window. */
export interface VideoLayoutRangeSummary extends VideoLayoutRange {
	resolved: VideoResolvedLayoutOptions;
	/** Settled slots (composition px; a bubble at full size, `radius` in px), null for a role the range hides. */
	slots: Record<VideoLayoutRole, { x: number; y: number; width: number; height: number; radius: number } | null>;
	/** When the transition into it plays (timeline ms), if it has one with room to play; `fromRange` is the range it moves from (null: the tracks as placed). */
	transitionWindow?: { from: number; to: number; fromRange: string | null };
}

/** Every range of a project, in time order, with defaults, slots and transition windows filled in. */
export function videoLayoutSummaries(project: VideoProject): VideoLayoutRangeSummary[] {
	const ranges = sortedRanges(project);
	const r2 = (v: number) => Math.round(v * 100) / 100;
	return ranges.map((range, i) => {
		const slots = videoLayoutSlots(project, range);
		const out = (s: VideoLayoutSlot | null) => (s ? { x: r2(s.slot.x), y: r2(s.slot.y), width: r2(s.slot.width), height: r2(s.slot.height), radius: r2((s.radius * Math.min(s.slot.width, s.slot.height)) / 2) } : null);
		const w = videoLayoutTransitionWindow(ranges, i);
		return { ...range, resolved: resolveVideoLayoutOptions(project, range), slots: { screen: out(slots.screen), camera: out(slots.camera) }, ...(w ? { transitionWindow: { from: w.from, to: w.to, fromRange: w.before?.id ?? null } } : {}) };
	});
}
