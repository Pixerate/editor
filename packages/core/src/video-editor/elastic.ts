/**
 * Elastic title and template clips (#650): a protected intro and outro that keep their pace when
 * the clip is trimmed or extended (`VideoClipBase.stretch`), exits pinned to the out point unless
 * timed by hand (`VideoClipAnimation.at`), and titles laid out for a reference frame size
 * (`VideoTextClip.reference`). `videoClipAsPlayed` applies all three, then the entrance and exit
 * keys, so previews, SVG frames and the ffmpeg export play a clip the same way.
 */
import { elasticForward, elasticInverse, elasticRegionProblem, elasticTiming, referenceLayoutScale, referenceResolutionProblem, type ElasticTiming } from '../animation/elastic.js';
import { videoClipAnimated, videoClipExitTiming } from './clip-animation.js';
import { isVideoKeyframes, videoKeyframesWithKeyAt, warpVideoAnimatable, type VideoAnimatable } from './keyframes.js';
import { VIDEO_STRETCH_CLIP_TYPES, type VideoClip, type VideoClipEffect, type VideoClipStretch, type VideoEffectValues, type VideoProject, type VideoTransform } from './types.js';

const EPS = 1e-6;

/** True for clip types that can be stretched elastically (titles, provider effects, colours, adjustments). */
export const videoClipStretchable = (clip: Pick<VideoClip, 'type'>): boolean => (VIDEO_STRETCH_CLIP_TYPES as readonly string[]).includes(clip.type);

/** Why a clip's stretch is unusable, or null when it is fine (or it has none). */
export function videoClipStretchProblem(clip: VideoClip, stretch: VideoClipStretch | undefined = clip.stretch): string | null {
	if (!stretch) return null;
	if (!videoClipStretchable(clip))
		return `Clip "${clip.id}" is a ${clip.type === 'media' ? 'media' : 'compound'} clip, which plays its source; only titles, provider effects, colours and adjustment clips stretch elastically. Retime media with speed or a speed ramp.`;
	if (!(Number.isFinite(stretch.length) && stretch.length > 0)) return 'The stretch\'s authored length must be a number of ms above 0.';
	const problem = elasticRegionProblem(stretch, stretch.length);
	return problem ? problem.replace('The outro must start by the end', 'The outro must start by the authored length') : null;
}

/** How a clip's stretch plays at its current duration, or null without a usable stretch. */
export function videoClipStretchTiming(clip: VideoClip): ElasticTiming | null {
	const st = clip.stretch;
	if (!st || videoClipStretchProblem(clip)) return null;
	return elasticTiming(st, st.length, clip.duration);
}

/** Authored clip time to show at clip time `clipTime` (ms): unchanged without a stretch. A provider effect's own time runs on it. */
export function videoClipStretchTime(clip: VideoClip, clipTime: number): number {
	const timing = videoClipStretchTiming(clip);
	return timing ? elasticInverse(timing, clipTime) : clipTime;
}

/**
 * The clip with its keyframes moved to its current duration through its stretch: keys in the
 * intro keep their times, keys in the outro keep their distance from the end, keys in the middle
 * scale. Keys are first added at the intro end and outro start on the curve they trace, so the
 * protected parts play exactly as authored. Opacity, transform, camera blur, a provider effect's
 * values and its clip effects are all moved. Returns the clip itself when nothing changes.
 */
export function videoClipStretched<T extends VideoClip>(clip: T): T {
	const timing = videoClipStretchTiming(clip);
	const st = clip.stretch;
	if (!timing || !st || Math.abs(timing.target - timing.source) < EPS) return clip;
	const f = (t: number) => elasticForward(timing, t);
	const warp = <V extends VideoAnimatable | undefined>(v: V): V => (isVideoKeyframes(v) ? warpVideoAnimatable(videoKeyframesWithKeyAt(videoKeyframesWithKeyAt(v, st.start), st.end), f) : v);
	const values = (vals: VideoEffectValues | undefined): VideoEffectValues | undefined =>
		vals && Object.fromEntries(Object.entries(vals).map(([k, v]) => [k, isVideoKeyframes(v) ? warp(v) : v]));
	const out: VideoClip = { ...clip };
	if (clip.opacity !== undefined) out.opacity = warp(clip.opacity);
	if (clip.transform) out.transform = Object.fromEntries(Object.entries(clip.transform).map(([k, v]) => [k, warp(v as VideoAnimatable | undefined)])) as VideoTransform;
	if (clip.camera) out.camera = { ...clip.camera, ...(clip.camera.blur !== undefined ? { blur: warp(clip.camera.blur) } : {}), ...(clip.camera.blurAngle !== undefined ? { blurAngle: warp(clip.camera.blurAngle) } : {}) };
	if (clip.effects) out.effects = clip.effects.map((e): VideoClipEffect => ({ ...e, ...(e.opacity !== undefined ? { opacity: warp(e.opacity) } : {}), ...(e.values ? { values: values(e.values) } : {}) }));
	if (out.type === 'effect' && out.values) out.values = values(out.values);
	return out as T;
}

/** The scale a title's sizes play at (#650): `min` of the frame over its reference size, 1 without one. */
export function videoClipLayoutScale(clip: VideoClip, frame: Pick<VideoProject, 'width' | 'height'>): number {
	if (clip.type !== 'text' || !clip.reference || referenceResolutionProblem(clip.reference)) return 1;
	return referenceLayoutScale(clip.reference, frame);
}

/** The clip with a title's font size and margin scaled from its reference frame size to the project's. */
export function videoClipAtReference<T extends VideoClip>(clip: T, frame: Pick<VideoProject, 'width' | 'height'>): T {
	if (clip.type !== 'text' || !clip.reference) return clip;
	const k = videoClipLayoutScale(clip, frame);
	if (Math.abs(k - 1) < EPS) return clip;
	return { ...clip, fontSize: (clip.fontSize ?? 64) * k, ...(clip.margin ? { margin: clip.margin * k } : {}) };
}

/**
 * A clip as it plays (#650): stretched to its duration, laid out for the project's frame, then
 * with its entrance and exit written out as keys (an exit pinned to the out point or at its
 * hand-set time). What `videoFrameAt` and the ffmpeg export draw.
 */
export function videoClipAsPlayed<T extends VideoClip>(clip: T, project: Pick<VideoProject, 'width' | 'height'>): T {
	return videoClipAnimated(videoClipAtReference(videoClipStretched(clip), project), project) as T;
}

/**
 * How a clip is retimed, for agents and inspectors (#650): its stretch (authored and played
 * intro, middle and outro), its exit (start, end, pinned or set by hand) and its layout scale.
 * Empty for a clip with none of them.
 */
export function describeVideoClipRetiming(clip: VideoClip, frame: Pick<VideoProject, 'width' | 'height'>) {
	const r = (ms: number) => Math.round(ms * 10) / 10;
	const out: Record<string, unknown> = {};
	if (clip.stretch) {
		const problem = videoClipStretchProblem(clip);
		const t = videoClipStretchTiming(clip);
		out.elastic = problem || !t
			? { problem }
			: {
					intro: r(t.intro),
					middle: r(t.middle),
					outro: r(t.outro),
					playedIntro: r(t.playedIntro),
					playedMiddle: r(t.playedMiddle),
					playedOutro: r(t.playedOutro),
					...(t.compressed ? { compressed: true, protectedSpeed: Math.round(t.protectedSpeed * 1000) / 1000 } : {})
				};
	}
	const exit = videoClipExitTiming(clip);
	if (exit) out.exit = { start: r(exit.start), end: r(exit.end), pinned: exit.pinned };
	if (clip.type === 'text' && clip.reference) out.layoutScale = Math.round(videoClipLayoutScale(clip, frame) * 10000) / 10000;
	return out;
}

/** An `update_clip` edit (the shape `VideoEditorController.apply` takes). */
export interface VideoClipUpdateEdit {
	op: 'update_clip';
	clip: string;
	set?: Record<string, unknown>;
	remove?: string[];
}

/** The keyframed fields of a clip written as it plays now, so a stretch can be set or cleared without moving what shows. */
function bakedFields(clip: VideoClip): Record<string, unknown> {
	if (!clip.stretch) return {};
	const baked = videoClipStretched(clip) as unknown as Record<string, unknown>;
	const before = clip as unknown as Record<string, unknown>;
	const set: Record<string, unknown> = {};
	for (const k of ['opacity', 'transform', 'camera', 'effects', 'values']) if (baked[k] !== undefined && baked[k] !== before[k]) set[k] = baked[k];
	return set;
}

/**
 * The edit that protects a clip's first `intro` ms and last `outro` ms from retiming (#650), at
 * its current length: from then on trims and extensions keep them at 1× and stretch only the
 * middle. A clip that already has a stretch has it written into its keys first, so what plays
 * now stays. Throws, saying how to fix it, for a clip that cannot stretch or lengths that do not fit.
 */
export function videoClipStretchEdit(clip: VideoClip, intro: number, outro: number): VideoClipUpdateEdit {
	if (!videoClipStretchable(clip)) throw new Error(videoClipStretchProblem(clip, { start: 0, end: 0, length: 1 })!);
	if (!(Number.isFinite(intro) && intro >= 0 && Number.isFinite(outro) && outro >= 0)) throw new Error('"intro" and "outro" must be lengths in ms, 0 or more.');
	if (intro + outro > clip.duration + EPS)
		throw new Error(`The intro (${Math.round(intro)} ms) and outro (${Math.round(outro)} ms) together are longer than clip "${clip.id}" (${Math.round(clip.duration)} ms); protect at most ${Math.round(clip.duration)} ms in all, or lengthen the clip first.`);
	return { op: 'update_clip', clip: clip.id, set: { ...bakedFields(clip), stretch: { start: intro, end: Math.max(intro, clip.duration - outro), length: clip.duration } } };
}

/** The edit that stops a clip refitting (#650): its keys are written as they play at its current length, then the stretch goes. Throws without one. */
export function videoClipClearStretchEdit(clip: VideoClip): VideoClipUpdateEdit {
	if (!clip.stretch) throw new Error(`Clip "${clip.id}" has no stretch to clear.`);
	const set = bakedFields(clip);
	return { op: 'update_clip', clip: clip.id, ...(Object.keys(set).length ? { set } : {}), remove: ['stretch'] };
}

/**
 * The edit that starts a clip's exit at `at` ms from its start by hand (#650), so trims of its
 * end leave the exit where it is. Throws without an exit, or for a time outside the clip.
 */
export function videoClipExitTimeEdit(clip: VideoClip, at: number): VideoClipUpdateEdit {
	if (!clip.animateOut) throw new Error(`Clip "${clip.id}" has no exit animation to time; give it one first (update_video_clip set.animateOut).`);
	if (!(Number.isFinite(at) && at >= 0)) throw new Error('"at" must be a time in ms from the clip\'s start, 0 or more.');
	if (at >= clip.duration - EPS) throw new Error(`Clip "${clip.id}" is ${Math.round(clip.duration)} ms long, so its exit must start before ${Math.round(clip.duration)} ms (got ${Math.round(at)} ms).`);
	return { op: 'update_clip', clip: clip.id, set: { animateOut: { ...clip.animateOut, at } } };
}

/** The edit that pins a clip's exit to its out point again (#650). Throws when it is pinned already. */
export function videoClipClearExitTimeEdit(clip: VideoClip): VideoClipUpdateEdit {
	if (!clip.animateOut) throw new Error(`Clip "${clip.id}" has no exit animation.`);
	if (clip.animateOut.at === undefined) throw new Error(`Clip "${clip.id}"'s exit is already pinned to its out point.`);
	const { at: _at, ...rest } = clip.animateOut;
	return { op: 'update_clip', clip: clip.id, set: { animateOut: rest } };
}

/** Reference frame sizes inspectors offer for titles (#650). */
export const VIDEO_REFERENCE_PRESETS: readonly { label: string; width: number; height: number }[] = [
	{ label: '1920 × 1080 (16:9)', width: 1920, height: 1080 },
	{ label: '1080 × 1920 (9:16)', width: 1080, height: 1920 },
	{ label: '1080 × 1080 (1:1)', width: 1080, height: 1080 }
];

/**
 * The frame sizes an inspector's "laid out for" picker offers: the presets, the project's own
 * frame when it is not one of them, and the title's current reference when it is neither.
 */
export function videoReferenceChoices(frame: Pick<VideoProject, 'width' | 'height'>, current?: { width: number; height: number }): { label: string; width: number; height: number }[] {
	const same = (a: { width: number; height: number }, b: { width: number; height: number }) => a.width === b.width && a.height === b.height;
	const out = [...VIDEO_REFERENCE_PRESETS];
	if (!out.some((p) => same(p, frame))) out.push({ label: `This frame (${frame.width} × ${frame.height})`, width: frame.width, height: frame.height });
	if (current && !out.some((p) => same(p, current))) out.push({ label: `${current.width} × ${current.height}`, width: current.width, height: current.height });
	return out;
}

/** The edit that sets (or, with null, removes) the frame size a title was laid out for (#650). Throws for a clip that is not a title or a size that is not usable. */
export function videoClipReferenceEdit(clip: VideoClip, reference: { width: number; height: number } | null): VideoClipUpdateEdit {
	if (clip.type !== 'text') throw new Error(`Clip "${clip.id}" is a ${clip.type} clip; only titles take a reference frame size.`);
	if (reference === null) return { op: 'update_clip', clip: clip.id, remove: ['reference'] };
	const problem = referenceResolutionProblem(reference);
	if (problem) throw new Error(problem);
	return { op: 'update_clip', clip: clip.id, set: { reference: { width: reference.width, height: reference.height } } };
}

/** A stretched clip's protected intro and outro lengths as authored (ms), for inspectors; null without a stretch. */
export function videoClipStretchParts(clip: VideoClip): { intro: number; outro: number } | null {
	const st = clip.stretch;
	return st ? { intro: st.start, outro: Math.max(0, st.length - st.end) } : null;
}
