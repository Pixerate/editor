import { resolveVideoFrameStyle, type VideoResolvedFrameStyle } from './frame-style.js';
import { videoClipAsPlayed, videoClipStretchTime } from './elastic.js';
import { videoLayerCursor, type VideoLayerCursor } from './cursor.js';
import { videoClipSourceTime, videoClipSpeedAt } from './remap.js';
import { normalizeVideoGrade } from './grade.js';
import { videoLayerMask, type VideoLayerMask } from './mask.js';
import { applyVideoMotionBlur, type VideoLayerMotionBlur } from './motion-blur.js';
import { videoLayoutAt, videoLayoutMapRect, videoLayoutMask, type VideoLayoutMoment, type VideoLayoutRole } from './layout.js';
import { videoLayerRegions, videoRegionSourceSize, type VideoLayerRegion } from './regions.js';
import { videoValueAt } from './keyframes.js';
import { videoCaptionRevealWords, type VideoTextWord } from './captions.js';
import { sortedVideoClips, videoAssetMap, videoClipAfter, videoClipBefore, videoClipEnd, videoClipSpeed, videoAssetHasSound, videoSequenceMap } from './timeline.js';
import { videoTransitionAudioCurve } from './types.js';
import { resolveVideoLuma, type VideoLayerLuma } from './luma.js';
import type { EffectValue } from '../effects/types.js';
import { isVideoKeyframes } from './keyframes.js';
import type { VideoEffectValues } from './types.js';
import type { VideoAsset, VideoBlendMode, VideoCaptionLineGrowth, VideoGrade, VideoClip, VideoFadeCurve, VideoFit, VideoProject, VideoSequence, VideoTransition, VideoTextAnchor, VideoTextClip, VideoTrack, VideoWipeDirection } from './types.js';

/** A rectangle in frame pixels. */
export interface VideoRect {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** One picture in a frame, in draw order (first is at the back). */
export interface VideoLayer {
	/**
	 * The clip it comes from, or `transition:<clip>` for a dip's colour. Inside a compound clip it is
	 * the path of clip ids from the project's own track (`compound/inner`), so the same sequence
	 * played twice gives distinct layers.
	 */
	clip: string;
	/** The track it is on (inside a compound: the sequence's track). */
	track: string;
	type: VideoClip['type'];
	/** For media: the asset, its kind and `src`, and the moment of the source to show (ms). */
	asset?: string;
	assetKind?: VideoAsset['kind'];
	src?: string;
	/** For media: the moment of the source to show (ms); for a compound: the moment of its sequence. */
	sourceTime?: number;
	/** For a compound: the sequence it plays. */
	sequence?: string;
	/**
	 * For a compound: the sequence's frame at `sourceTime`, back to front in the sequence's own frame
	 * (the project's size, transparent where nothing covers it). They are drawn together as one
	 * picture, which this layer's rect, rotation, opacity, blend, grade, wipe and iris then apply to.
	 */
	layers?: VideoLayer[];
	/** 0–1, after fades and transitions. */
	opacity: number;
	/** Where the fitted picture sits before rotation (its centre is the rotation centre). */
	rect: VideoRect;
	/** Degrees clockwise about the rect's centre. */
	rotation: number;
	/** For a wipe: the part shown is the `progress` (0–1) of the rect from the edge opposite `direction`. */
	wipe?: { direction: VideoWipeDirection; progress: number };
	/** For an iris: only a circle on the frame's centre shows, its radius `progress` (0–1) of the way to the frame's corners. */
	iris?: { progress: number };
	/** For a luma-map transition (#654): the incoming picture, or the border colour under it, masked through the map in frame pixels. */
	luma?: VideoLayerLuma;
	/** For text: what to draw. */
	text?: {
		text: string;
		color: string;
		fontSize: number;
		fontFamily: string;
		fontWeight: number;
		background?: string;
		anchor?: VideoTextAnchor;
		margin?: number;
		/** A caption revealed word by word (#557): each word of `text` with how far it has come in; the renderers place them one by one. */
		words?: VideoTextWord[];
		/** Where a line being revealed sits: at its final place (`whole`), growing from its left edge, or centred as it grows. */
		growth?: VideoCaptionLineGrowth;
	};
	/** For colour clips and dips. */
	color?: string;
	/** How it mixes with the layers beneath (absent = normal). */
	blend?: VideoBlendMode;
	/** Colour correction (absent = none). */
	grade?: VideoGrade;
	/** The clip's enabled provider effects, in order, with values at this moment (see `VideoClipEffect`). */
	effects?: VideoLayerEffect[];
	/** The clip's mask, resolved to an outline in frame pixels (before `rotation`): only what it keeps shows. */
	mask?: VideoLayerMask;
	/**
	 * For an adjustment clip: the scope it changed (`layers` holds the pictures it changed, drawn as
	 * one picture like a compound's, which its grade, effects and mask then apply to).
	 */
	adjustment?: { scope: 'underneath' | 'all' | 'track'; track?: string };
	/** For an effect clip: the provider effect drawing the picture, at `time` ms into the clip. */
	generator?: { effect: string; name?: string; values: Record<string, EffectValue>; time: number };
	/**
	 * For a clip coming in through an effect transition: the provider transition from the outgoing
	 * clip's layer (`from`, drawn in its place) to this one, `progress` (0–1) and `time` ms through it.
	 */
	transitionEffect?: { effect: string; name?: string; values: Record<string, EffectValue>; progress: number; time: number; from: VideoLayer | null };
	/**
	 * For a media clip with a cursor style (#558): the cursor drawn over its picture, in source
	 * pixels, placed through `rect` and turned with `rotation` (see `videoCursorDrawing`).
	 */
	cursor?: VideoLayerCursor;
	/**
	 * For a media clip with region masks (#561): the ones showing now, in frame pixels before
	 * `rotation`. Drawn into the picture (inside its grade, mask and opacity): sensitive regions
	 * blurred or pixelated, everything outside highlight regions dimmed.
	 */
	regions?: VideoLayerRegion[];
	/**
	 * For a clip a layout range places (#556): the range, the role the clip plays in it and, while
	 * the layout is moving in, how far through (0–1). `rect` and `mask` are already the layout's.
	 */
	layout?: { range: string; role: VideoLayoutRole; transition?: number };
	/**
	 * Motion blur (#560) on a moving picture when it has an amount (`VideoProject.motionBlur`, a
	 * clip's `motionBlur`): the renderers draw `samples` copies evenly from `from` to `to` and
	 * average them (see `videoMotionBlurCopies`). Absent when it is still or blur is off.
	 */
	motionBlur?: VideoLayerMotionBlur;
}

/** One provider effect on a layer at a moment. */
export interface VideoLayerEffect {
	/** The effect's id within its clip. */
	id: string;
	effect: string;
	name?: string;
	/** 0–1 after keyframes. */
	opacity: number;
	values: Record<string, EffectValue>;
	/** Ms into the clip. */
	time: number;
}

/** Effect values at clip-relative `clipTime` (ms): keyframed numbers resolved. */
export function videoEffectValuesAt(values: VideoEffectValues | undefined, clipTime: number): Record<string, EffectValue> {
	const out: Record<string, EffectValue> = {};
	for (const [k, v] of Object.entries(values ?? {})) out[k] = isVideoKeyframes(v) ? videoValueAt(v, clipTime, 0) : v;
	return out;
}

/** One sound playing at a moment. */
export interface VideoAudioSource {
	/** The clip it comes from (inside a compound: the path of clip ids, `compound/inner`). */
	clip: string;
	/** The track it is on (inside a compound: the sequence's track). */
	track: string;
	asset: string;
	src: string;
	/** The moment of the source playing (ms). */
	sourceTime: number;
	/** Gain after clip and track volume, fades and transitions, and those of any compound it plays in (0 = silent). */
	gain: number;
	speed: number;
}

export interface VideoFrame {
	time: number;
	/** The composition's size (the project's): layers are placed in it. With `style`, the output is `style.width` × `style.height`. */
	width: number;
	height: number;
	background: string;
	/** The project's frame style, worked out: the output size and where the composition is drawn (absent when it has none). */
	style?: VideoResolvedFrameStyle;
	layers: VideoLayer[];
	audio: VideoAudioSource[];
}

/** A transform's values at clip-relative time `clipTime` (ms), keyframes resolved and defaults filled in. */
export function videoTransformAt(transform: VideoClip['transform'], clipTime = 0): { x: number; y: number; scale: number; rotation: number } {
	return { x: videoValueAt(transform?.x, clipTime, 0), y: videoValueAt(transform?.y, clipTime, 0), scale: videoValueAt(transform?.scale, clipTime, 1), rotation: videoValueAt(transform?.rotation, clipTime, 0) };
}

/** Places a picture of `size` in the frame by `fit`, then the clip's transform at clip-relative `clipTime` (ms). */
export function placeVideoRect(frame: { width: number; height: number }, size: { width: number; height: number }, fit: VideoFit = 'contain', transform: VideoClip['transform'] = {}, clipTime = 0): VideoRect {
	let w = size.width;
	let h = size.height;
	if (fit === 'fill') {
		w = frame.width;
		h = frame.height;
	} else if (fit !== 'none') {
		const k = fit === 'cover' ? Math.max(frame.width / w, frame.height / h) : Math.min(frame.width / w, frame.height / h);
		w *= k;
		h *= k;
	}
	const t = videoTransformAt(transform, clipTime);
	w *= t.scale;
	h *= t.scale;
	const cx = frame.width / 2 + t.x;
	const cy = frame.height / 2 + t.y;
	return { x: cx - w / 2, y: cy - h / 2, width: w, height: h };
}

/** A title's text and style with the defaults filled in. */
export function videoTextStyle(clip: VideoTextClip): NonNullable<VideoLayer['text']> {
	return {
		text: clip.text,
		color: clip.color ?? '#ffffff',
		fontSize: clip.fontSize ?? 64,
		fontFamily: clip.fontFamily ?? 'sans-serif',
		fontWeight: clip.fontWeight ?? 700,
		...(clip.background ? { background: clip.background } : {}),
		...(clip.anchor && clip.anchor !== 'center' ? { anchor: clip.anchor } : {}),
		...(clip.margin ? { margin: clip.margin } : {})
	};
}

/**
 * A frame holding only one title, fully opaque on a transparent background, placed as the preview
 * places it: draw it with `drawVideoFrame` and save the canvas as a PNG to give the ffmpeg export
 * titles without `drawtext` (`VideoFfmpegOptions.titleImage`). Fades and opacity are left to the export.
 * A keyframed transform is placed as it is at `clipTime` (the export passes titles with keyframed
 * transforms without them, and moves the image itself).
 */
export function videoTitleFrame(project: VideoProject, clip: VideoTextClip, clipTime = 0): VideoFrame {
	const layer: VideoLayer = { clip: clip.id, track: '', type: 'text', opacity: 1, rect: placeVideoRect(project, project, 'fill', clip.transform, clipTime), rotation: videoTransformAt(clip.transform, clipTime).rotation, text: videoTextStyle(clip) };
	return { time: clip.start, width: project.width, height: project.height, background: 'rgba(0,0,0,0)', layers: [layer], audio: [] };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** How far a push or slide has moved at `progress` (0–1): eased in and out, (1 − cos πp) / 2. */
export const videoTransitionEase = (progress: number): number => (1 - Math.cos(Math.PI * clamp01(progress))) / 2;

/** Gain of a fade shape `x` of the way up (0–1); a fade out uses the time left, so it mirrors the fade in. */
export function videoFadeCurveGain(curve: VideoFadeCurve | undefined, x: number): number {
	const t = clamp01(x);
	switch (curve) {
		case 'equal-power':
			return Math.sin((t * Math.PI) / 2);
		case 's-curve':
			return (1 - Math.cos(t * Math.PI)) / 2;
		case 'exponential':
			return t * t * t;
		case 'logarithmic':
			return 1 - (1 - t) * (1 - t);
		default:
			return t;
	}
}

/** Fade-in / fade-out multiplier for a clip at timeline `time`: linear for pictures, shaped for sound. */
function fadeGain(clip: VideoClip, time: number, sound = false): number {
	let g = 1;
	const shape = sound && (clip.type === 'media' || clip.type === 'sequence') ? clip : undefined;
	if (clip.fadeIn) g *= videoFadeCurveGain(shape?.fadeInCurve, (time - clip.start) / clip.fadeIn);
	if (clip.fadeOut) g *= videoFadeCurveGain(shape?.fadeOutCurve, (videoClipEnd(clip) - time) / clip.fadeOut);
	return g;
}

/**
 * A media or compound clip's own gain at clip time `clipTime` (ms): its volume (or volume keyframes) times its
 * shaped fades. Leaves out track volume and transitions, which depend on the timeline around it.
 */
export function videoClipSoundGain(clip: VideoClip, clipTime: number): number {
	const volume = clip.type === 'media' || clip.type === 'sequence' ? videoValueAt(clip.volume, clipTime, 1) : 1;
	return volume * fadeGain(clip, clip.start + Math.min(Math.max(clipTime, 0), clip.duration), true);
}

interface Active {
	clip: VideoClip;
	/** 0–1 mix through a transition (1 = fully this clip); undefined outside one. */
	incoming?: { progress: number; type: NonNullable<VideoClip['transition']>['type']; transition: NonNullable<VideoClip['transition']> };
	outgoing?: { progress: number; type: NonNullable<VideoClip['transition']>['type']; next: VideoClip };
}

/** The clips of a track playing at `time`, with any transition they are in (outgoing first). */
function activeOnTrack(track: VideoTrack, time: number): Active[] {
	const out: Active[] = [];
	for (const clip of sortedVideoClips(track)) {
		const before = clip.transition ? videoClipBefore(track, clip) : null;
		const lead = before ? clip.transition!.duration / 2 : 0;
		const next = videoClipAfter(track, clip);
		const tail = next?.transition ? next.transition.duration / 2 : 0;
		if (time < clip.start - lead || time >= videoClipEnd(clip) + tail) continue;
		const a: Active = { clip };
		if (lead && time < clip.start + lead) a.incoming = { progress: clamp01((time - (clip.start - lead)) / (2 * lead)), type: clip.transition!.type, transition: clip.transition! };
		if (tail && time >= videoClipEnd(clip) - tail) a.outgoing = { progress: clamp01((time - (videoClipEnd(clip) - tail)) / (2 * tail)), type: next!.transition!.type, next: next! };
		out.push(a);
	}
	return out;
}

const sourceTimeAt = (clip: VideoClip, time: number) => (clip.type === 'media' ? videoClipSourceTime(clip, time - clip.start) : 0);

/**
 * What plays at `time` (ms): the pictures to draw, back to front, with their placement, opacity
 * and the moment of source each shows, and the sounds with their gain. A pure function of the
 * project and the time, so previews, exporters and agents all agree on every frame. A compound
 * clip is one layer holding its sequence's frame (`layers`), and its sounds are mixed in with the
 * compound's volume, fades and transitions. Moving pictures get their motion blur
 * (`VideoLayer.motionBlur`) unless `options.motionBlur` is false.
 */
export function videoFrameAt(project: VideoProject, time: number, options: { motionBlur?: boolean } = {}): VideoFrame {
	const layout = videoLayoutAt(project, time);
	const { layers, audio } = tracksAt(project, project.tracks, time, { assets: videoAssetMap(project), sequences: videoSequenceMap(project), within: [], prefix: '', layout });
	const style = resolveVideoFrameStyle(project);
	const frame: VideoFrame = { time, width: project.width, height: project.height, background: project.background ?? '#000000', ...(style ? { style } : {}), layers, audio };
	// Motion blur (#560) samples the frame half a shutter either side; those samples are not blurred themselves.
	return options.motionBlur === false ? frame : applyVideoMotionBlur(project, frame, (t) => videoFrameAt(project, t, { motionBlur: false }));
}

interface Scope {
	assets: Map<string, VideoAsset>;
	sequences: Map<string, VideoSequence>;
	/** The sequences being evaluated around this one, outermost first (a compound of one of them would loop). */
	within: string[];
	/** Prepended to clip ids: the compound clips around, `a/b/`. */
	prefix: string;
	/** The layout at this moment, for the project's own tracks only (#556). */
	layout?: VideoLayoutMoment | null;
}

/** The layers and sounds of `tracks` at `time` (in their own timeline). */
function tracksAt(project: VideoProject, tracks: readonly VideoTrack[], time: number, scope: Scope): { layers: VideoLayer[]; audio: VideoAudioSource[] } {
	const { assets, prefix } = scope;
	let layers: VideoLayer[] = [];
	const audio: VideoAudioSource[] = [];
	/** Adjustment clips whose scope reaches tracks not drawn yet: applied once every track is. */
	const deferred: { layer: VideoLayer; keepBase: boolean }[] = [];
	// Later tracks are further back, so draw from the last track to the first.
	for (let ti = tracks.length - 1; ti >= 0; ti--) {
		const track = tracks[ti];
		for (const { clip, incoming, outgoing } of activeOnTrack(track, time)) {
			// A dip plays the outgoing clip down into its colour and this one up out of it, so neither
			// runs past the cut (and needs no handles).
			if (incoming?.type === 'dip' && incoming.progress < 0.5) continue;
			if (outgoing?.type === 'dip' && outgoing.progress >= 0.5) continue;
			const inside = Math.min(Math.max(time, clip.start), videoClipEnd(clip));
			const fade = fadeGain(clip, inside);
			const level = (t: { type: string; progress: number }, transition: VideoTransition, into: boolean) =>
				videoFadeCurveGain(videoTransitionAudioCurve(transition), t.type === 'dip' ? Math.abs(1 - 2 * t.progress) : into ? t.progress : 1 - t.progress);
			// Sound crossfades through a crossfade or wipe (equal power by default), and dips with the picture.
			const mix = (incoming ? level(incoming, incoming.transition, true) : 1) * (outgoing ? level(outgoing, outgoing.next.transition!, false) : 1);
			const asset = clip.type === 'media' ? assets.get(clip.asset) : undefined;
			const sourceTime = clip.type === 'sequence' ? (clip.in ?? 0) + time - clip.start : sourceTimeAt(clip, time);
			// Keyframes are in clip time, held before the first key and after the last.
			const clipTime = time - clip.start;
			let nested: { layers: VideoLayer[]; audio: VideoAudioSource[] } | null = null;
			if (clip.type === 'sequence') {
				const seq = scope.sequences.get(clip.sequence);
				// A missing sequence, or one that would contain itself, plays nothing (checkVideoProject reports both).
				if (!seq || scope.within.includes(seq.id)) continue;
				nested = tracksAt(project, seq.tracks, sourceTime, { ...scope, within: [...scope.within, seq.id], prefix: `${prefix}${clip.id}/`, layout: null });
			}
			const audible = videoAssetHasSound(asset);
			if (audible && clip.type === 'media' && !clip.muted && !track.muted) {
				const gain = videoValueAt(clip.volume, clipTime, 1) * (track.volume ?? 1) * fadeGain(clip, inside, true) * mix;
				audio.push({ clip: prefix + clip.id, track: track.id, asset: asset!.id, src: asset!.src, sourceTime, gain, speed: videoClipSpeedAt(clip, clipTime) });
			}
			if (nested && clip.type === 'sequence' && !clip.muted && !track.muted) {
				const gain = videoValueAt(clip.volume, clipTime, 1) * (track.volume ?? 1) * fadeGain(clip, inside, true) * mix;
				for (const a of nested.audio) audio.push({ ...a, gain: a.gain * gain });
			}
			if (track.kind !== 'video' || track.hidden) continue;
			if (clip.type === 'media' && (!asset || asset.kind === 'audio')) continue;
			// An adjustment clip with nothing to apply changes nothing.
			if (clip.type === 'adjustment' && !normalizeVideoGrade(clip.grade) && !clip.mask && !(clip.effects ?? []).some((e) => e.enabled !== false)) continue;
			if (nested && !nested.layers.length) continue;
			// Entrance and exit animations are keyframes on the picture's opacity and transform; an
			// elastic stretch and a reference frame size are applied first (#650).
			const shown = videoClipAsPlayed(clip, project);
			// A stretched provider effect runs on its authored time.
			const effectTime = videoClipStretchTime(clip, clipTime);
			let opacity = videoValueAt(shown.opacity, clipTime, 1) * fade;
			let wipe: VideoLayer['wipe'];
			let dip: { color: string; opacity: number } | null = null;
			let iris: VideoLayer['iris'];
			let luma: VideoLayerLuma | undefined;
			let effectIn: Active['incoming'];
			// Push and slide move whole pictures by a frame, eased in and out.
			let shift = 0;
			let shiftDirection: VideoWipeDirection = 'right';
			if (incoming) {
				if (incoming.type === 'crossfade') opacity *= incoming.progress;
				else if (incoming.type === 'wipe') wipe = { direction: incoming.transition.direction ?? 'right', progress: incoming.progress };
				else if (incoming.type === 'iris') iris = { progress: incoming.progress };
				else if (incoming.type === 'luma-map') {
					const map = resolveVideoLuma(incoming.transition.luma);
					const src = map.map === 'image' ? assets.get(map.asset ?? '')?.src : undefined;
					luma = { part: 'reveal', progress: incoming.progress, luma: map, ...(src ? { src } : {}) };
				}
				else if (incoming.type === 'effect') effectIn = incoming;
				else if (incoming.type === 'push' || incoming.type === 'slide') {
					shiftDirection = incoming.transition.direction ?? 'right';
					shift = videoTransitionEase(incoming.progress) - 1;
				} else dip = { color: incoming.transition.color ?? '#000000', opacity: (1 - incoming.progress) * 2 };
			}
			if (outgoing?.type === 'dip') dip = { color: outgoing.next.transition!.color ?? '#000000', opacity: outgoing.progress * 2 };
			if (outgoing?.type === 'push') {
				shiftDirection = outgoing.next.transition!.direction ?? 'right';
				shift = videoTransitionEase(outgoing.progress);
			}
			// A compound's picture is its sequence's whole frame, the project's size.
			const size = clip.type === 'media' ? { width: asset!.width ?? project.width, height: asset!.height ?? project.height } : { width: project.width, height: project.height };
			const fit = clip.fit ?? (clip.type === 'media' || clip.type === 'sequence' ? 'contain' : 'fill');
			const placed = placeVideoRect(project, size, clip.type === 'text' ? 'fill' : fit, shown.transform, clipTime);
			const across = shiftDirection === 'left' || shiftDirection === 'right';
			const sign = shiftDirection === 'left' || shiftDirection === 'up' ? -1 : 1;
			const shifted = shift ? { ...placed, ...(across ? { x: placed.x + sign * shift * project.width } : { y: placed.y + sign * shift * project.height }) } : placed;
			// A layout range (#556) moves the picture as placed (zooms and all) into its slot and cuts it to the slot.
			const laid = scope.layout && clip.type !== 'adjustment' ? scope.layout.place(track.id, clip.id, placeVideoRect(project, size, clip.type === 'text' ? 'fill' : fit)) : null;
			if (laid && laid.opacity <= 0) continue;
			const rect = laid ? videoLayoutMapRect(laid, shifted) : shifted;
			if (laid) opacity *= laid.opacity;
			const layer: VideoLayer = { clip: prefix + clip.id, track: track.id, type: clip.type, opacity: clamp01(opacity), rect, rotation: videoValueAt(shown.transform?.rotation, clipTime, 0) };
			if (laid) layer.layout = { range: laid.range, role: laid.role, ...(laid.transition !== undefined ? { transition: laid.transition } : {}) };
			if (wipe) layer.wipe = wipe;
			if (iris) layer.iris = iris;
			if (luma) layer.luma = luma;
			if (clip.blend && clip.blend !== 'normal') layer.blend = clip.blend;
			const grade = normalizeVideoGrade(clip.grade);
			if (grade) layer.grade = grade;
			if (clip.type === 'media') Object.assign(layer, { asset: asset!.id, assetKind: asset!.kind, src: asset!.src, sourceTime });
			if (clip.type === 'media' && clip.regions?.length) {
				const regions = videoLayerRegions(clip.regions, sourceTime, rect, videoRegionSourceSize(asset, project));
				if (regions.length) layer.regions = regions;
			}
			if (clip.type === 'media' && clip.cursor) {
				const cursor = videoLayerCursor(clip, asset, time, project);
				if (cursor) layer.cursor = cursor;
			}
			if (clip.type === 'sequence') Object.assign(layer, { sequence: clip.sequence, sourceTime, layers: nested!.layers });
			if (clip.type === 'text') {
				layer.text = videoTextStyle(shown as VideoTextClip);
				// A caption on a caption track revealed word by word (#557).
				const words = clip.caption && track.captions ? videoCaptionRevealWords(clip, track.captions, clipTime) : null;
				if (words) Object.assign(layer.text, { words, growth: track.captions?.lineGrowth ?? 'whole' });
			}
			if (clip.type === 'color') layer.color = clip.color;
			if (shown.type === 'effect') layer.generator = { effect: shown.effect, ...(shown.name ? { name: shown.name } : {}), values: videoEffectValuesAt(shown.values, clipTime), time: Math.max(0, effectTime) };
			const effects = (shown.effects ?? [])
				.filter((e) => e.enabled !== false)
				.map((e): VideoLayerEffect => ({ id: e.id, effect: e.effect, ...(e.name ? { name: e.name } : {}), opacity: clamp01(videoValueAt(e.opacity, clipTime, 1)), values: videoEffectValuesAt(e.values, clipTime), time: effectTime }))
				.filter((e) => e.opacity > 0);
			if (effects.length) layer.effects = effects;
			if (clip.type === 'adjustment') {
				// The whole frame, unmoved: an adjustment changes pictures, it does not place one.
				layer.rect = { x: 0, y: 0, width: project.width, height: project.height };
				layer.rotation = 0;
				const adjScope = clip.scope ?? 'underneath';
				layer.adjustment = { scope: adjScope, ...(clip.targetTrack ? { track: clip.targetTrack } : {}) };
				if (clip.mask) layer.mask = videoLayerMask(clip.mask, layer.rect);
				// The unadjusted pictures stay beneath where the adjusted copy does not cover them fully.
				const keepBase = layer.opacity < 1 || !!layer.blend || !!layer.mask || !!layer.wipe || !!layer.iris || !!layer.luma;
				if (layer.opacity <= 0) continue;
				if (adjScope === 'underneath') {
					if (!layers.length) continue;
					layer.layers = keepBase ? [...layers] : layers.splice(0);
					layers.push(layer);
				} else deferred.push({ layer, keepBase });
				continue;
			}
			// The layout's slot replaces the clip's own mask while it cuts the picture.
			const slot = laid ? videoLayoutMask(laid, project) : null;
			if (slot) layer.mask = slot;
			else if (clip.mask) layer.mask = videoLayerMask(clip.mask, layer.rect);
			if (effectIn) {
				// The outgoing clip's layer is drawn by the transition instead of on its own.
				const before = videoClipBefore(track, clip);
				const i = before ? layers.findIndex((l) => l.clip === prefix + before.id && l.track === track.id) : -1;
				const from = i >= 0 ? layers.splice(i, 1)[0] : null;
				const t = effectIn.transition;
				layer.transitionEffect = { effect: t.effect!.effect, ...(t.effect!.name ? { name: t.effect!.name } : {}), values: videoEffectValuesAt(t.effect!.values, 0), progress: effectIn.progress, time: effectIn.progress * t.duration, from };
			}
			// A luma-map border (#654): the colour over the frame, masked to the band ahead of the edge, under the incoming clip.
			if (luma && luma.luma.borderWidth > 0 && luma.progress > 0 && luma.progress < 1)
				layers.push({ clip: `transition:${prefix}${clip.id}`, track: track.id, type: 'color', color: luma.luma.borderColor, opacity: 1, rect: { x: 0, y: 0, width: project.width, height: project.height }, rotation: 0, luma: { ...luma, part: 'border' } });
			if (layer.opacity > 0) layers.push(layer);
			if (dip && dip.opacity > 0) layers.push({ clip: `transition:${prefix}${incoming ? clip.id : outgoing!.next.id}`, track: track.id, type: 'color', color: dip.color, opacity: clamp01(dip.opacity), rect: { x: 0, y: 0, width: project.width, height: project.height }, rotation: 0 });
		}
	}
	for (const { layer, keepBase } of deferred) {
		if (layer.adjustment!.scope === 'all') {
			if (!layers.length) continue;
			layer.layers = [...layers];
			layers = keepBase ? [...layers, layer] : [layer];
			continue;
		}
		// Scope "track": the target track's pictures, which sit together in the draw order.
		const target = layer.adjustment!.track;
		const first = layers.findIndex((l) => l.track === target);
		if (first < 0) continue;
		let last = first;
		while (last + 1 < layers.length && layers[last + 1].track === target) last++;
		const run = layers.slice(first, last + 1);
		layer.layers = run;
		layers = [...layers.slice(0, first), ...(keepBase ? run : []), layer, ...layers.slice(last + 1)];
	}
	return { layers, audio };
}

/**
 * Layers as drawn without an effects provider: an effect transition becomes a crossfade (the
 * outgoing layer, then this one faded up by the progress). Clip effects are left on the layers,
 * where they are simply not drawn.
 */
export function videoLayersWithoutTransitionEffects(layers: readonly VideoLayer[]): VideoLayer[] {
	return layers.flatMap((l) => {
		const t = l.transitionEffect;
		if (!t) return [l];
		const { transitionEffect: _t, ...rest } = l;
		const self = { ...rest, opacity: rest.opacity * t.progress };
		return t.from ? [t.from, self] : [self];
	});
}

/**
 * Every layer of a frame that draws a picture of its own, compounds opened up (each compound's
 * layers in place of it), back to front. Hosts use it to find the media a frame needs.
 */
export function videoFrameLeafLayers(layers: readonly VideoLayer[]): VideoLayer[] {
	return layers.flatMap((l) => [...(l.transitionEffect?.from ? videoFrameLeafLayers([l.transitionEffect.from]) : []), ...(l.layers ? videoFrameLeafLayers(l.layers) : [l])]);
}
