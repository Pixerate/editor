/**
 * Motion blur from movement (#560). Pure maths, shared by the canvas and SVG renderers so they
 * agree: a picture's pose (its rect and rotation) is evaluated a half shutter either side of the
 * frame (`videoFrameAt` does it, so keyframes, entrances, camera moves, auto-zooms, layout
 * transitions and pushes all count), and a moving picture is drawn as `samples` copies spread
 * evenly along that path and averaged. A still picture, or one whose blur is 0, is drawn once.
 *
 * Camera moves keep their own blur (`VideoClipCamera.blur`, from the provider's `CameraView`),
 * which is a floor under the velocity's: where it streaks further, its streak is used.
 */
import type { VideoFrame, VideoLayer, VideoRect } from './evaluate.js';
import { videoValueAt } from './keyframes.js';
import type { VideoClip, VideoMotionBlur, VideoProject } from './types.js';

/** What a project without its own `samples` and `shutterAngle` uses. */
export const VIDEO_MOTION_BLUR_DEFAULTS = { samples: 8, shutterAngle: 180 } as const;
/** Ranges of the settings. */
export const VIDEO_MOTION_BLUR_LIMITS = { amount: { min: 0, max: 1 }, samples: { min: 2, max: 32 }, shutterAngle: { min: 1, max: 360 } } as const;
/** The longest streak drawn, as a fraction of the frame's diagonal (a cut or a whip would otherwise smear across the frame). */
export const VIDEO_MOTION_BLUR_MAX_STREAK = 0.25;
/** Streaks shorter than this, frame px, are not drawn: the picture is still. */
export const VIDEO_MOTION_BLUR_MIN_LENGTH = 0.5;

/** Where a picture is: its rect before rotation and its rotation (degrees clockwise about the rect's centre). */
export interface VideoMotionPose {
	rect: VideoRect;
	rotation: number;
}

/** What kind of streak a movement makes: along a line (a pan or slide), out from the centre (a zoom), or round it (a turn). */
export type VideoMotionBlurKind = 'directional' | 'radial' | 'rotational';

/** A movement measured between two poses. */
export interface VideoMotionBlurMeasure {
	/** How far the picture's furthest-moving corner travels, frame px (the streak's length). */
	length: number;
	/** How far its centre moves, frame px. */
	dx: number;
	dy: number;
	/** Its size at the end over its size at the start (1: no zoom). */
	scale: number;
	/** How far it turns, degrees. */
	rotation: number;
	/** Which way the centre moves, degrees on screen (0 right, 90 down); absent when it does not move. */
	angle?: number;
	/** The movement that travels furthest at the corners, or `none` under `VIDEO_MOTION_BLUR_MIN_LENGTH`. */
	kind: VideoMotionBlurKind | 'none';
}

/** A layer's motion blur at a moment: the copies go evenly from `from` to `to` (the layer's own pose is between them). */
export interface VideoLayerMotionBlur {
	from: VideoMotionPose;
	to: VideoMotionPose;
	/** How many copies are drawn. */
	samples: number;
	/** The streak's length, frame px. */
	length: number;
	kind: VideoMotionBlurKind;
	/** For a directional streak: which way, degrees on screen. */
	angle?: number;
	/** True when the camera move's own blur gave the streak (it was longer than the velocity's). */
	camera?: true;
}

/** A project's motion blur with the defaults filled in (amount 0 when it has none). */
export function videoMotionBlurSettings(project: Pick<VideoProject, 'motionBlur'>): Required<VideoMotionBlur> {
	const m = project.motionBlur;
	return { amount: m?.amount ?? 0, samples: m?.samples ?? VIDEO_MOTION_BLUR_DEFAULTS.samples, shutterAngle: m?.shutterAngle ?? VIDEO_MOTION_BLUR_DEFAULTS.shutterAngle };
}

/** A clip's motion blur amount: its own override, else the project's (0: off). */
export function videoClipMotionBlurAmount(project: Pick<VideoProject, 'motionBlur'>, clip: Pick<VideoClip, 'motionBlur'>): number {
	return clip.motionBlur ?? project.motionBlur?.amount ?? 0;
}

/** How long the shutter is open for `amount`, ms: amount × shutterAngle / 360 of a frame. */
export function videoMotionBlurExposure(project: Pick<VideoProject, 'motionBlur' | 'fps'>, amount: number): number {
	const { shutterAngle } = videoMotionBlurSettings(project);
	return (Math.max(0, amount) * shutterAngle) / 360 / (project.fps > 0 ? project.fps : 30) * 1000;
}

/** Whether any picture can blur: the project's amount or a clip's override on its own tracks is above 0. */
export function videoMotionBlurActive(project: Pick<VideoProject, 'motionBlur' | 'tracks'>): boolean {
	return (project.motionBlur?.amount ?? 0) > 0 || project.tracks.some((t) => t.clips.some((c) => (c.motionBlur ?? 0) > 0));
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (path: string, what: string): never => {
	throw new Error(`${path} ${what}.`);
};
const ranged = (v: unknown, path: string, { min, max }: { min: number; max: number }, integer = false): number | undefined => {
	if (v === undefined) return undefined;
	if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (integer && !Number.isInteger(v))) bad(path, `must be ${integer ? 'a whole number' : 'a number'} from ${min} to ${max}`);
	return v as number;
};

/** A project's `motionBlur` `{ amount, samples, shutterAngle }`, checked (errors name the field's path). */
export function parseVideoMotionBlur(v: unknown, path = 'motionBlur'): VideoMotionBlur | undefined {
	if (v === undefined) return undefined;
	if (!isObj(v)) return bad(path, 'must be an object { amount, samples, shutterAngle }');
	const unknown = Object.keys(v).find((k) => !['amount', 'samples', 'shutterAngle'].includes(k));
	if (unknown) bad(`${path}.${unknown}`, 'is not a motion blur field; use amount, samples or shutterAngle');
	if (v.amount === undefined) bad(`${path}.amount`, 'is needed: the strength 0–1 (0 is off)');
	const out: VideoMotionBlur = { amount: ranged(v.amount, `${path}.amount`, VIDEO_MOTION_BLUR_LIMITS.amount)! };
	const samples = ranged(v.samples, `${path}.samples`, VIDEO_MOTION_BLUR_LIMITS.samples, true);
	const shutterAngle = ranged(v.shutterAngle, `${path}.shutterAngle`, VIDEO_MOTION_BLUR_LIMITS.shutterAngle);
	if (samples !== undefined) out.samples = samples;
	if (shutterAngle !== undefined) out.shutterAngle = shutterAngle;
	return out;
}

/** A clip's `motionBlur` override, 0–1. */
export function parseVideoClipMotionBlur(v: unknown, path: string): number | undefined {
	return ranged(v, path, VIDEO_MOTION_BLUR_LIMITS.amount);
}

/**
 * The project's motion blur with `patch` merged in: given fields replace, null removes one. Null
 * when nothing is left. Refuses samples or a shutter without an amount.
 */
export function mergeVideoMotionBlur(current: VideoMotionBlur | undefined, patch: { amount?: number | null; samples?: number | null; shutterAngle?: number | null }): VideoMotionBlur | null {
	const next: Record<string, unknown> = { ...current };
	for (const k of ['amount', 'samples', 'shutterAngle'] as const) {
		const v = patch[k];
		if (v === null) delete next[k];
		else if (v !== undefined) next[k] = v;
	}
	if (!Object.keys(next).length) return null;
	if (next.amount === undefined) throw new Error('motionBlur.amount is needed with samples or shutterAngle: give an amount 0–1, or remove the others too.');
	return parseVideoMotionBlur(next, 'motionBlur')!;
}

// ---------------------------------------------------------------------------
// Poses and movement
// ---------------------------------------------------------------------------

/** A layer's pose. */
export const videoLayerPose = (layer: Pick<VideoLayer, 'rect' | 'rotation'>): VideoMotionPose => ({ rect: layer.rect, rotation: layer.rotation });

/** The four corners of a pose on the frame, clockwise from the top left. */
export function videoPoseCorners(pose: VideoMotionPose): [number, number][] {
	const { x, y, width: w, height: h } = pose.rect;
	const cx = x + w / 2;
	const cy = y + h / 2;
	const a = (pose.rotation * Math.PI) / 180;
	const cos = Math.cos(a);
	const sin = Math.sin(a);
	return [
		[-w / 2, -h / 2],
		[w / 2, -h / 2],
		[w / 2, h / 2],
		[-w / 2, h / 2]
	].map(([px, py]) => [cx + px * cos - py * sin, cy + px * sin + py * cos]);
}

/** How far the furthest-moving corner travels from `a` to `b`, frame px. */
export function videoPoseTravel(a: VideoMotionPose, b: VideoMotionPose): number {
	const ca = videoPoseCorners(a);
	const cb = videoPoseCorners(b);
	return Math.max(...ca.map(([x, y], i) => Math.hypot(cb[i][0] - x, cb[i][1] - y)));
}

const centre = (r: VideoRect) => [r.x + r.width / 2, r.y + r.height / 2] as const;

/** The pose `u` (0–1) of the way from `a` to `b`: centre, size and rotation in straight lines. */
export function lerpVideoPose(a: VideoMotionPose, b: VideoMotionPose, u: number): VideoMotionPose {
	const [ax, ay] = centre(a.rect);
	const [bx, by] = centre(b.rect);
	const w = a.rect.width + (b.rect.width - a.rect.width) * u;
	const h = a.rect.height + (b.rect.height - a.rect.height) * u;
	const cx = ax + (bx - ax) * u;
	const cy = ay + (by - ay) * u;
	return { rect: { x: cx - w / 2, y: cy - h / 2, width: w, height: h }, rotation: a.rotation + (b.rotation - a.rotation) * u };
}

/** Measures the movement from `from` to `to`: the streak's length, centre shift, zoom, turn, direction and kind. */
export function measureVideoMotionBlur(from: VideoMotionPose, to: VideoMotionPose): VideoMotionBlurMeasure {
	const [ax, ay] = centre(from.rect);
	const [bx, by] = centre(to.rect);
	const dx = bx - ax;
	const dy = by - ay;
	const scale = from.rect.width > 0 ? to.rect.width / from.rect.width : 1;
	const rotation = to.rotation - from.rotation;
	const length = videoPoseTravel(from, to);
	// What each part of the movement does to the corners, to name the kind that dominates.
	const half = Math.hypot(from.rect.width, from.rect.height) / 2;
	const parts: [VideoMotionBlurKind, number][] = [
		['directional', Math.hypot(dx, dy)],
		['radial', half * Math.abs(scale - 1)],
		['rotational', half * Math.abs((rotation * Math.PI) / 180)]
	];
	const kind = length < VIDEO_MOTION_BLUR_MIN_LENGTH ? 'none' : parts.reduce((m, p) => (p[1] > m[1] ? p : m))[0];
	const moved = Math.hypot(dx, dy) >= 1e-6;
	return { length, dx, dy, scale, rotation, ...(moved ? { angle: (Math.atan2(dy, dx) * 180) / Math.PI } : {}), kind };
}

/** `p` reflected through `at` (centre, size and rotation), size kept above 0. */
function mirror(at: VideoMotionPose, p: VideoMotionPose): VideoMotionPose {
	const [ax, ay] = centre(at.rect);
	const [px, py] = centre(p.rect);
	const w = Math.max(at.rect.width * 0.05, 2 * at.rect.width - p.rect.width);
	const h = Math.max(at.rect.height * 0.05, 2 * at.rect.height - p.rect.height);
	const cx = 2 * ax - px;
	const cy = 2 * ay - py;
	return { rect: { x: cx - w / 2, y: cy - h / 2, width: w, height: h }, rotation: 2 * at.rotation - p.rotation };
}

/** `p` pulled towards `at` by `k` (0: at `at`, 1: unchanged). */
const towards = (at: VideoMotionPose, p: VideoMotionPose, k: number) => lerpVideoPose(at, p, k);

export interface VideoMotionSpreadOptions {
	/** The share of the sampled path to keep (a clip's amount over the frame's largest), 0–1 (default 1). */
	keep?: number;
	/** The longest streak, frame px (default unbounded). */
	maxLength?: number;
	/** A side that moves this much further than the other is a jump (a cut), not movement: frame px (default 0). */
	jumpSlack?: number;
}

/**
 * The path a picture's copies are spread along, from its poses half a shutter before (`before`),
 * at (`at`) and after (`after`) the frame; null when it is still. A side missing (the clip starts
 * or ends inside the shutter) is the other side mirrored; so is a side that jumps (moves more than
 * four times as far as the other, plus `jumpSlack`), so a cut does not smear across the frame.
 */
export function videoMotionBlurSpread(before: VideoMotionPose | null, at: VideoMotionPose, after: VideoMotionPose | null, options: VideoMotionSpreadOptions = {}): { from: VideoMotionPose; to: VideoMotionPose } | null {
	if (!before && !after) return null;
	const slack = options.jumpSlack ?? 0;
	const dA = before ? videoPoseTravel(before, at) : null;
	const dB = after ? videoPoseTravel(at, after) : null;
	const jumps = (d: number | null, other: number | null) => d !== null && other !== null && d > 4 * other + slack;
	let from = before;
	let to = after;
	if (!from || jumps(dA, dB)) from = mirror(at, after!);
	else if (!to || jumps(dB, dA)) to = mirror(at, before!);
	const keep = Math.min(1, Math.max(0, options.keep ?? 1));
	let a = towards(at, from, keep);
	let b = towards(at, to!, keep);
	const length = videoPoseTravel(a, b);
	if (!(length >= VIDEO_MOTION_BLUR_MIN_LENGTH)) return null;
	if (options.maxLength !== undefined && length > options.maxLength) {
		const k = options.maxLength / length;
		a = towards(at, a, k);
		b = towards(at, b, k);
	}
	return { from: a, to: b };
}

/** A camera move's own blur on a clip at clip time `clipTime`: its length (frame px) and direction (absent: every way). */
export function videoCameraBlurAt(clip: Pick<VideoClip, 'camera'>, clipTime: number): { length: number; angle?: number } | null {
	const c = clip.camera;
	if (!c?.blur) return null;
	const length = videoValueAt(c.blur, clipTime, 0);
	if (!(length > 0)) return null;
	return { length, ...(c.blurAngle !== undefined ? { angle: videoValueAt(c.blurAngle, clipTime, 0) } : {}) };
}

/** The spread a camera blur of `length` px gives a pose: along `angle`, or a zoom out from its centre. */
export function videoCameraBlurSpread(at: VideoMotionPose, length: number, angle?: number): { from: VideoMotionPose; to: VideoMotionPose } {
	const { rect } = at;
	if (angle !== undefined) {
		const a = (angle * Math.PI) / 180;
		const dx = (Math.cos(a) * length) / 2;
		const dy = (Math.sin(a) * length) / 2;
		return { from: { ...at, rect: { ...rect, x: rect.x - dx, y: rect.y - dy } }, to: { ...at, rect: { ...rect, x: rect.x + dx, y: rect.y + dy } } };
	}
	// Every way: the corners move length / 2 in and out along the diagonal.
	const half = Math.hypot(rect.width, rect.height) / 2;
	const f = half > 0 ? Math.min(0.9, length / 2 / half) : 0;
	const sized = (k: number): VideoMotionPose => {
		const [cx, cy] = centre(rect);
		const w = rect.width * k;
		const h = rect.height * k;
		return { ...at, rect: { x: cx - w / 2, y: cy - h / 2, width: w, height: h } };
	};
	return { from: sized(1 - f), to: sized(1 + f) };
}

/** Builds a layer's blur from a spread. */
function layerBlur(spread: { from: VideoMotionPose; to: VideoMotionPose }, samples: number, camera: boolean): VideoLayerMotionBlur | null {
	const m = measureVideoMotionBlur(spread.from, spread.to);
	if (m.kind === 'none') return null;
	return { from: spread.from, to: spread.to, samples, length: m.length, kind: m.kind, ...(m.kind === 'directional' && m.angle !== undefined ? { angle: m.angle } : {}), ...(camera ? { camera: true as const } : {}) };
}

const layerKey = (l: Pick<VideoLayer, 'clip' | 'track'>) => `${l.clip}\u0000${l.track}`;

/**
 * Puts motion blur on a frame's moving layers (`VideoLayer.motionBlur`), in place: evaluates the
 * frame half the longest shutter either side with `frameAt` (which must not blur, or it would
 * recurse) and spreads each picture's copies along the path it takes, scaled to its clip's
 * amount, kept under `VIDEO_MOTION_BLUR_MAX_STREAK` and never across a cut. Pictures on the
 * project's own tracks blur (a compound clip as one picture); adjustment clips, dips and effect
 * transitions do not. Does nothing (and evaluates nothing) when no picture has an amount.
 */
export function applyVideoMotionBlur(project: VideoProject, frame: VideoFrame, frameAt: (time: number) => VideoFrame): VideoFrame {
	if (!videoMotionBlurActive(project)) return frame;
	const clips = new Map<string, VideoClip>();
	for (const t of project.tracks) for (const c of t.clips) clips.set(`${c.id}\u0000${t.id}`, c);
	const wanted: { layer: VideoLayer; clip: VideoClip; amount: number }[] = [];
	for (const layer of frame.layers) {
		if (layer.type === 'adjustment' || layer.transitionEffect) continue;
		const clip = clips.get(layerKey(layer));
		if (!clip) continue;
		const amount = videoClipMotionBlurAmount(project, clip);
		if (amount > 0) wanted.push({ layer, clip, amount });
	}
	if (!wanted.length) return frame;
	const most = Math.max(...wanted.map((w) => w.amount));
	const half = videoMotionBlurExposure(project, most) / 2;
	if (!(half > 0)) return frame;
	const index = (f: VideoFrame) => new Map(f.layers.map((l) => [layerKey(l), l]));
	const before = index(frameAt(frame.time - half));
	const after = index(frameAt(frame.time + half));
	const { samples } = videoMotionBlurSettings(project);
	const diagonal = Math.hypot(frame.width, frame.height);
	const maxLength = VIDEO_MOTION_BLUR_MAX_STREAK * diagonal;
	for (const { layer, clip, amount } of wanted) {
		const key = layerKey(layer);
		const pose = (l: VideoLayer | undefined) => (l && !l.transitionEffect ? videoLayerPose(l) : null);
		let spread = videoMotionBlurSpread(pose(before.get(key)), videoLayerPose(layer), pose(after.get(key)), { keep: amount / most, maxLength, jumpSlack: 0.05 * diagonal });
		let camera = false;
		const cam = videoCameraBlurAt(clip, frame.time - clip.start);
		if (cam) {
			const length = Math.min(maxLength, cam.length * amount);
			if (length >= VIDEO_MOTION_BLUR_MIN_LENGTH && length > (spread ? videoPoseTravel(spread.from, spread.to) : 0)) {
				spread = videoCameraBlurSpread(videoLayerPose(layer), length, cam.angle);
				camera = true;
			}
		}
		const blur = spread ? layerBlur(spread, samples, camera) : null;
		if (blur) layer.motionBlur = blur;
	}
	return frame;
}

/** The poses a layer's copies are drawn at, evenly from `from` to `to`. */
export function videoMotionBlurPoses(blur: Pick<VideoLayerMotionBlur, 'from' | 'to' | 'samples'>): VideoMotionPose[] {
	const n = Math.max(2, Math.round(blur.samples));
	return Array.from({ length: n }, (_, i) => lerpVideoPose(blur.from, blur.to, i / (n - 1)));
}

/**
 * The layer moved to `pose`: its rect and rotation, and its mask and regions (frame pixels before
 * rotation) carried along with the picture. Its motion blur is dropped.
 */
export function videoLayerAtPose(layer: VideoLayer, pose: VideoMotionPose): VideoLayer {
	const { motionBlur: _m, ...rest } = layer;
	const [ax, ay] = centre(layer.rect);
	const [bx, by] = centre(pose.rect);
	const kx = layer.rect.width > 0 ? pose.rect.width / layer.rect.width : 1;
	const ky = layer.rect.height > 0 ? pose.rect.height / layer.rect.height : 1;
	const map = ([x, y]: [number, number]): [number, number] => [bx + (x - ax) * kx, by + (y - ay) * ky];
	const out: VideoLayer = { ...rest, rect: pose.rect, rotation: pose.rotation };
	if (layer.mask) out.mask = { ...layer.mask, points: layer.mask.points.map(map), feather: layer.mask.feather * Math.min(kx, ky) };
	if (layer.regions)
		out.regions = layer.regions.map((r) => {
			const [x0, y0] = map([r.rect.x, r.rect.y]);
			return { ...r, points: r.points.map(map), rect: { x: x0, y: y0, width: r.rect.width * kx, height: r.rect.height * ky } };
		});
	return out;
}

/**
 * The copies a blurred layer is drawn as, back to front: each at full opacity with no blend and no
 * cursor (the renderers average them, then lay the result down with the layer's opacity and blend,
 * and draw the cursor once, sharp, on top). Empty when the layer has no blur.
 */
export function videoMotionBlurCopies(layer: VideoLayer): VideoLayer[] {
	if (!layer.motionBlur) return [];
	const { blend: _b, cursor: _c, ...plain } = layer;
	return videoMotionBlurPoses(layer.motionBlur).map((p) => ({ ...videoLayerAtPose(plain as VideoLayer, p), opacity: 1 }));
}

/** What a layer's blur looks like to an agent: clip, track, kind, length (px), angle, samples, and whether the camera gave it. */
export function describeVideoLayerMotionBlur(layer: VideoLayer): { clip: string; track: string; kind: VideoMotionBlurKind; length: number; angle?: number; samples: number; camera?: true } | null {
	const b = layer.motionBlur;
	if (!b) return null;
	const r = (v: number) => Math.round(v * 10) / 10;
	return { clip: layer.clip, track: layer.track, kind: b.kind, length: r(b.length), ...(b.angle !== undefined ? { angle: r(b.angle) } : {}), samples: b.samples, ...(b.camera ? { camera: true as const } : {}) };
}
