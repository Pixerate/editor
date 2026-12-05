/**
 * A video project is plain JSON: the media it uses (assets), tracks of clips placed on a timeline,
 * and markers. Every time is in milliseconds; `fps` sets the frame grid edits snap to and exports use.
 *
 * Tracks are listed top to bottom as a timeline shows them: on screen, a clip on an earlier video
 * track draws over one on a later track. Clips on one track never overlap.
 */

import type { VideoAnimatable, VideoEase, VideoKeyframes } from './keyframes.js';
import type { CameraMoveSpec, EffectValue } from '../effects/types.js';
import type { VideoLumaMap } from './luma.js';

export type VideoAssetKind = 'video' | 'audio' | 'image';

/** A spoken word in an asset's transcript, timed in the source (ms). */
export interface VideoTranscriptWord {
	word: string;
	start: number;
	end: number;
	/** Who says it: an id in the asset's `speakers` table (diarization, #557). Absent: unknown or one speaker. */
	speaker?: string;
}

/** A person speaking in an asset (#557): words name them by `id`; captions and exports show `name`. */
export interface VideoSpeaker {
	id: string;
	name: string;
}

/** A modifier key held with a key press. */
export type VideoKeyModifier = 'shift' | 'ctrl' | 'alt' | 'meta';
export const VIDEO_KEY_MODIFIERS = ['shift', 'ctrl', 'alt', 'meta'] as const;

/** Where the pointer was at a moment of the source: `t` in ms of the source, `x` / `y` in source pixels from the top left. */
export interface VideoPointerSample {
	t: number;
	x: number;
	y: number;
}

/** A pointer button pressed or released: `button` 0 is the main (left) button, 1 the middle, 2 the secondary (right). */
export interface VideoPointerButtonEvent extends VideoPointerSample {
	button: number;
}

/** A key pressed at `t` ms of the source: `key` as the browser names it (`"a"`, `"Enter"`, `"ArrowLeft"`), with the modifiers held. */
export interface VideoKeyEvent {
	t: number;
	key: string;
	/** Modifiers held, in the order shift, ctrl, alt, meta (absent: none). */
	mods?: VideoKeyModifier[];
}

/**
 * What the person recording a screen did, timed in the source (ms) with positions in source
 * pixels: pointer moves, button presses (`down`) and releases (`up`), and key presses. Clicks are
 * derived from down / up pairs (see `videoInputClicks`). Kept on the asset, like a transcript, so it
 * stays right however the clips that use it are cut (see `normalizeVideoInputEvents`).
 */
export interface VideoInputEvents {
	pointer?: VideoPointerSample[];
	down?: VideoPointerButtonEvent[];
	up?: VideoPointerButtonEvent[];
	keys?: VideoKeyEvent[];
}

/** A smaller copy of an asset's media for the preview (see `VideoAsset.proxies`). */
export interface VideoAssetProxy {
	/** Its size as a fraction of the original (0.5 = half width and height). */
	scale: number;
	/** What the preview loads instead of the original. */
	src: string;
	width?: number;
	height?: number;
}

/** A piece of source media. The project refers to it by id; `src` is whatever the host can load. */
export interface VideoAsset {
	id: string;
	kind: VideoAssetKind;
	/** URL, blob URL, path or data URL (whatever the playback engine and exporter can open). */
	src: string;
	name?: string;
	/** Length of the source (ms). Required for video and audio; images have none. */
	duration?: number;
	/** Intrinsic size in pixels (video and image). Placement assumes the project size when missing. */
	width?: number;
	height?: number;
	/** Whether a video asset has sound (default true). */
	hasAudio?: boolean;
	/** A still to show for a video where its frames cannot be drawn (SVG renders, thumbnails). */
	poster?: string;
	/** What is said in it, word by word, timed in the source (see `parseVideoTranscript`). */
	transcript?: VideoTranscriptWord[];
	/** Who speaks in the transcript (`VideoTranscriptWord.speaker` ids), with display names (#557). */
	speakers?: VideoSpeaker[];
	/** Pointer, button and key events of a screen recording, timed in the source (see `VideoInputEvents`). Video and audio only. */
	events?: VideoInputEvents;
	/**
	 * Smaller copies of a video for smooth editing (see `videoProxyFfmpeg`). The preview plays the
	 * one its preview scale picks; exports and EDLs always use `src`. A proxy must have the same
	 * length and timing as the original.
	 */
	proxies?: VideoAssetProxy[];
}

export type VideoTrackKind = 'video' | 'audio';

export interface VideoTrack {
	id: string;
	kind: VideoTrackKind;
	name?: string;
	/** Silences every clip on the track. */
	muted?: boolean;
	/** Leaves the track's pictures out of the frame. */
	hidden?: boolean;
	/** Refuses edits to the track's clips. */
	locked?: boolean;
	/**
	 * Moves with ripple edits made on other sync-locked tracks, so it stays in sync (default true).
	 * Turn it off for a track that should stay put while the others ripple (e.g. a music bed).
	 */
	syncLocked?: boolean;
	/** Gain applied to every clip on the track (1 = unchanged, default 1). */
	volume?: number;
	/** Marks the track holding keystroke overlays (#561), with their style. */
	keystrokes?: VideoKeystrokeStyle;
	/** Marks a caption track (#557), generated from the transcripts of another track, with its style. */
	captions?: VideoCaptionStyle;
	clips: VideoClip[];
}

/** Where a picture sits in the frame, after it has been fitted. Each field may be keyframed. */
export interface VideoTransform {
	/** Offset of the centre from the frame's centre, in pixels (default 0). */
	x?: VideoAnimatable;
	y?: VideoAnimatable;
	/** 1 = fitted size (default 1). */
	scale?: VideoAnimatable;
	/** Degrees clockwise (default 0). */
	rotation?: VideoAnimatable;
}

/** How a picture is fitted to the frame before its transform: like CSS `object-fit`. */
export type VideoFit = 'contain' | 'cover' | 'fill' | 'none';
export const VIDEO_FITS = ['contain', 'cover', 'fill', 'none'] as const;

/**
 * - `crossfade`: this clip fades up over the one before.
 * - `dip`: down into a colour and up out of it.
 * - `wipe`: an edge travels across, revealing this clip.
 * - `push`: this clip slides in, pushing the one before out.
 * - `slide`: this clip slides in over the one before, which stays put.
 * - `iris`: a circle opens from the centre, revealing this clip.
 * - `luma-map`: this clip shows through a grey map as a threshold sweeps it (noise, ramps, a clock
 *   or an image), with a soft edge and an optional coloured border (`VideoTransition.luma`).
 * - `effect`: a transition effect from the editor's effects provider (`VideoTransition.effect`).
 */
export type VideoTransitionType = 'crossfade' | 'dip' | 'wipe' | 'push' | 'slide' | 'iris' | 'luma-map' | 'effect';
export const VIDEO_TRANSITION_TYPES = ['crossfade', 'dip', 'wipe', 'push', 'slide', 'iris', 'luma-map', 'effect'] as const;

/**
 * Values of a provider effect's controls (see `@pixerate/editor/effects`): plain values, or
 * keyframes (clip-relative ms) for numeric controls.
 */
export type VideoEffectValues = Record<string, EffectValue | VideoKeyframes>;

/** A provider effect used by a transition or an effect clip. Kept in the project even without a provider. */
export interface VideoEffectRef {
	/** The provider's effect id. */
	effect: string;
	/** The provider it was applied with (its `id`). */
	provider?: string;
	/** The effect's name when it was applied, shown where no provider can draw it. */
	name?: string;
	values?: VideoEffectValues;
}

/**
 * A provider effect on a clip's picture (see `VideoClipBase.effects`). Effects run in order on the
 * picture as it comes from the source, before the clip's grade, placement, opacity and blend.
 */
export interface VideoClipEffect extends VideoEffectRef {
	/** Unique within the clip (e.g. `fx1`). */
	id: string;
	/** Default true. */
	enabled?: boolean;
	/** How much of the effect's result shows over its input, 0–1 (default 1), or keyframes. */
	opacity?: VideoAnimatable;
}
export type VideoWipeDirection = 'left' | 'right' | 'up' | 'down';
export const VIDEO_WIPE_DIRECTIONS = ['left', 'right', 'up', 'down'] as const;

/**
 * A transition into a clip from the clip that ends where it starts on the same track. It plays over
 * the cut, half before and half after, so both clips run past the cut into their handles (media
 * beyond the out point of the one before, before the in point of this one).
 */
export interface VideoTransition {
	type: VideoTransitionType;
	/** Length (ms), centred on the cut. */
	duration: number;
	/** For dip: the colour passed through (default black). */
	color?: string;
	/** For wipe, push and slide: the way the edge or picture travels (default right: in from the left). */
	direction?: VideoWipeDirection;
	/** For effect: the provider's transition effect and its values (plain values only). */
	effect?: VideoEffectRef;
	/** For luma-map (#654): the map and its edge (default: the `noise-dissolve` preset). */
	luma?: VideoLumaMap;
	/**
	 * Shape of the sound's fades through the transition (see `VideoFadeCurve`). Default
	 * `equal-power` for crossfades and wipes, where two sounds overlap and a linear mix dips in
	 * loudness halfway; `linear` for dips, where one sound fades out before the other fades in.
	 */
	audioCurve?: VideoFadeCurve;
}

/** The curve a transition's sound fades follow (its `audioCurve`, else the default for its type). */
export const videoTransitionAudioCurve = (t: VideoTransition): VideoFadeCurve => t.audioCurve ?? (t.type === 'dip' ? 'linear' : 'equal-power');

/**
 * How a clip's picture mixes with what is beneath it, as in CSS `mix-blend-mode` (`add` sums the
 * colours, `plus-lighter` in CSS). These are the modes the canvas preview, SVG frames and ffmpeg's
 * `blend` filter all share.
 */
export type VideoBlendMode = 'normal' | 'multiply' | 'screen' | 'overlay' | 'darken' | 'lighten' | 'color-dodge' | 'color-burn' | 'hard-light' | 'soft-light' | 'difference' | 'exclusion' | 'add';
export const VIDEO_BLEND_MODES = ['normal', 'multiply', 'screen', 'overlay', 'darken', 'lighten', 'color-dodge', 'color-burn', 'hard-light', 'soft-light', 'difference', 'exclusion', 'add'] as const;

/** A 3D LUT a grade applies after its other steps (see `VideoGrade.lut`). */
export interface VideoGradeLut {
	/** A `.cube` file: whatever the host can load (URL, path) and the exporter can open. */
	src: string;
	/** How much of the LUT's change to apply, 0–1 (default 1). */
	strength?: number;
	/** A label for the look (default the file's TITLE or name). */
	name?: string;
	/**
	 * How much of the LUT's change to hold back on skin tones, 0–1 (default 0): at 1 a pixel that
	 * looks like skin keeps its graded-but-un-LUT'd colour, so a heavy creative look leaves faces
	 * natural. Skin is found by chroma (see `videoSkinToneWeight`), with a soft edge.
	 */
	preserveSkinTones?: number;
}

/**
 * Colour correction for a clip's picture (see `VIDEO_GRADE_CONTROLS` for ranges). Applied in a fixed
 * order: exposure, contrast, saturation, hue, white balance (temperature and tint), then the LUT.
 */
export interface VideoGrade {
	/** Stops: +1 doubles every channel (default 0). */
	exposure?: number;
	/** -1 (flat grey) to 1 (twice as steep), around mid grey (default 0). */
	contrast?: number;
	/** -1 (black and white) to 1 (twice as saturated); default 0. */
	saturation?: number;
	/** Hue rotation in degrees (default 0). */
	hue?: number;
	/** -1 (cool) to 1 (warm); default 0. */
	temperature?: number;
	/** -1 (green) to 1 (magenta); default 0. */
	tint?: number;
	/** A 3D LUT (a `.cube` file) applied last, mixed in at its `strength`. */
	lut?: VideoGradeLut;
}

/**
 * How a clip enters or leaves: `fade`; `rise` (up into place) or `drop` (down into place);
 * `slide-left` / `slide-right` (in moving that way); `zoom` (grows into place); `pop` (grows past its
 * size and settles). Each also fades. An exit plays the same movement backwards.
 */
export type VideoClipAnimationEffect = 'fade' | 'rise' | 'drop' | 'slide-left' | 'slide-right' | 'zoom' | 'pop';
export const VIDEO_CLIP_ANIMATION_EFFECTS = ['fade', 'rise', 'drop', 'slide-left', 'slide-right', 'zoom', 'pop'] as const;

/** An entrance or exit animation (see `VideoClipAnimationEffect`). */
export interface VideoClipAnimation {
	effect: VideoClipAnimationEffect;
	/** Length (ms, default 500). */
	duration?: number;
	/**
	 * The curve of the movement (x, y and scale), in place of the effect's own: a named ease,
	 * cubic-bezier points or a spring (`{ spring: 'gentle' }`), which settles exactly as the
	 * entrance ends (an exit's spring settles where it leaves to). The fade that comes with every
	 * effect keeps its own curve, so a spring's overshoot never shows in opacity; on `fade`, which
	 * has no movement, the ease is the fade's (springs are refused there).
	 */
	ease?: VideoEase;
	/**
	 * Exits only (#650): when the exit starts, ms from the clip's start, set by hand. Without it the
	 * exit is pinned to the out point (it starts `duration` before the clip ends, however the clip
	 * is trimmed or extended). With it the exit stays at this time through trims of the end (a trim
	 * of the start moves it with the clip's keys), held after the entrance and so it ends by the
	 * clip's end; the picture stays gone after it. Remove it to pin the exit to the out point again.
	 */
	at?: number;
}

/**
 * Elastic retiming of a title or template clip (#650): keyframes (opacity, transform, a provider
 * effect's values and its own time) were authored for a clip `length` ms long, with a protected
 * intro `[0, start]` and outro `[end, length]`. At any other duration the intro and outro play at
 * 1× and only the middle stretches or squeezes, so trims and extensions keep the entrance and
 * exit intact. Below `intro + outro` the middle is skipped and both ends squeeze by the same
 * factor (`elasticTiming`). For clips with no source: titles, provider effects, colours and
 * adjustment clips.
 */
export interface VideoClipStretch {
	/** End of the protected intro, ms from the clip's start as authored. */
	start: number;
	/** Start of the protected outro, ms from the clip's start as authored (at or after `start`). */
	end: number;
	/** The clip length its keys were authored for, ms. */
	length: number;
}

/** The clip types that can be stretched elastically: those with no source to play. */
export const VIDEO_STRETCH_CLIP_TYPES = ['text', 'effect', 'color', 'adjustment'] as const;

interface VideoClipBase {
	id: string;
	name?: string;
	/** Where it starts on the timeline (ms). */
	start: number;
	/** How long it lasts on the timeline (ms). */
	duration: number;
	/** 0–1 (default 1), or keyframes (`{ keys: [{ t, v, ease }] }`, `t` in ms from the clip's start). */
	opacity?: VideoAnimatable;
	transform?: VideoTransform;
	/** Default contain. */
	fit?: VideoFit;
	/** How the picture mixes with what is beneath it (default normal). */
	blend?: VideoBlendMode;
	/** Colour correction of the picture. */
	grade?: VideoGrade;
	/** How the picture enters, from the clip's start (on top of any fade in). */
	animateIn?: VideoClipAnimation;
	/** How the picture leaves, up to the clip's end. */
	animateOut?: VideoClipAnimation;
	/** Fade in from nothing over this long (ms), pictures and sound. */
	fadeIn?: number;
	/** Fade out over this long (ms). */
	fadeOut?: number;
	/** Transition from the clip before (see `VideoTransition`). */
	transition?: VideoTransition;
	/** Provider effects on the picture, applied in order (see `VideoClipEffect`). */
	effects?: VideoClipEffect[];
	/** A shape that cuts the picture out (see `VideoClipMask`). */
	mask?: VideoClipMask;
	/** Provider camera moves baked into the transform's keyframes (see `VideoClipCamera`). */
	camera?: VideoClipCamera;
	/**
	 * This clip's motion blur amount (#560), 0–1, over the project's `motionBlur.amount`: 0 turns it
	 * off for the clip, and a clip can blur when the project does not (with the project's or the
	 * default samples and shutter).
	 */
	motionBlur?: number;
	/** Elastic retiming for titles and templates (see `VideoClipStretch`); not on media or compound clips. */
	stretch?: VideoClipStretch;
}

/**
 * Where a camera looks at a clip's picture: `zoom` × the picture as placed (default 1), centred
 * on the point `x`, `y` pixels from the frame's centre (default 0, 0).
 */
export interface VideoCameraFraming {
	zoom?: number;
	x?: number;
	y?: number;
}

/**
 * Camera moves from the effects provider played on a clip, the clip being the shot: `in` (a
 * `transition` move, such as a glide or whip pan) moves from `from` to `framing` over its `ms`
 * from the clip's start, and `during` (a `hold` move, such as a Ken Burns drift) plays across the
 * rest of the clip at `framing`. They are baked into the clip's x, y, scale and rotation keys
 * (one per frame, two at a cut), so previews, renders and exports play them without the provider;
 * `base` keeps the transform from before, put back when the moves are cleared. Set them with
 * `VideoEditorController.setClipCameraMove`, which bakes them; edit the keys directly and the
 * moves no longer describe them.
 */
export interface VideoClipCamera {
	in?: CameraMoveSpec;
	during?: CameraMoveSpec;
	/** Where `in` starts (default the whole picture). */
	from?: VideoCameraFraming;
	/** Where `in` arrives and `during` plays (default the whole picture). */
	framing?: VideoCameraFraming;
	/**
	 * Retimes the move in: how far along its path the camera is at each moment, as a named ease,
	 * cubic-bezier points or a spring (`{ spring: 'gentle' }`) that settles as the move ends. Past
	 * the end (a spring's overshoot) the camera carries on the way it arrived and comes back. Not
	 * for moves that cut (a whip pan).
	 */
	ease?: VideoEase;
	/** The clip's transform before the moves were baked. */
	base: { x?: number; y?: number; scale?: number; rotation?: number };
	/**
	 * The moves' own motion blur (#560), baked with the transform: stage (frame) pixels in clip ms,
	 * absent when the moves have none. Drawn while motion blur is on for the clip, as a floor under
	 * the blur its velocity gives.
	 */
	blur?: VideoAnimatable;
	/** Which way that blur streaks, degrees on screen (0 across, 90 down); absent: every way from the centre (a zoom or turn). */
	blurAngle?: VideoAnimatable;
}

/**
 * The shape of a clip mask: `rectangle` (with `cornerRadius`), `ellipse`, `linear` (a straight
 * split: what is on the side the angle points away from shows) or `polygon` (`points`).
 */
export type VideoMaskShape = 'rectangle' | 'ellipse' | 'linear' | 'polygon';
export const VIDEO_MASK_SHAPES = ['rectangle', 'ellipse', 'linear', 'polygon'] as const;

/**
 * A parametric mask on a clip's picture: only the inside of the shape shows (the outside with
 * `inverted`). Positions and sizes are fractions of the clip's placed picture (0–1 across its
 * width and height), so the mask moves, scales and turns with the clip.
 */
export interface VideoClipMask {
	shape: VideoMaskShape;
	/** Centre of the shape (or a point on a linear split's edge), as fractions of the picture (default 0.5, 0.5). */
	x?: number;
	y?: number;
	/** Size as fractions of the picture's width and height (default 0.5 each; unused by linear). */
	width?: number;
	height?: number;
	/** Degrees clockwise (default 0). For linear, 0 shows the top half. */
	rotation?: number;
	/** Soft edge width, in frame pixels (default 0). */
	feather?: number;
	/** Rectangle corners, as a fraction of half the shorter side (0–1, default 0). */
	cornerRadius?: number;
	/** Show the outside of the shape instead. */
	inverted?: boolean;
	/** For polygon: at least 3 points, as fractions of the picture. */
	points?: { x: number; y: number }[];
}

/**
 * The shape of a sound fade, the same curves ffmpeg's `afade` draws, so previews and exports agree.
 * With `x` running 0→1 through a fade in (1→0 through a fade out), the gain is:
 * - `linear`: x (ffmpeg `tri`). Dips in loudness in the middle of a crossfade.
 * - `equal-power`: sin(x·π/2) (`qsin`). Keeps loudness steady; the usual choice for crossfades.
 * - `s-curve`: (1 − cos(x·π))/2 (`hsin`). Gentle at both ends.
 * - `exponential`: x³ (`cub`). Slow start; a natural-sounding fade in from silence.
 * - `logarithmic`: 1 − (1 − x)² (`ipar`). Fast start, slow finish.
 */
export type VideoFadeCurve = 'linear' | 'equal-power' | 's-curve' | 'exponential' | 'logarithmic';
export const VIDEO_FADE_CURVES = ['linear', 'equal-power', 's-curve', 'exponential', 'logarithmic'] as const;

/** A stretch of an asset. */
export interface VideoMediaClip extends VideoClipBase {
	type: 'media';
	asset: string;
	/** Where in the source it starts (ms, default 0). */
	in?: number;
	/** Playback speed (default 1): it uses `duration × speed` of the source. */
	speed?: number;
	/**
	 * A speed ramp: keys mapping clip time to source time after the in point (`v` ms from `in`), so
	 * a key's slope is the speed there, a flat stretch is a freeze frame and eased keys ramp between
	 * speeds. Never runs backwards. Before the first key and after the last the picture holds. Takes
	 * the place of `speed` (see `videoSpeedRampKeys` for building one from speeds).
	 */
	timeRemap?: VideoKeyframes;
	/** Gain (1 = unchanged, default 1), or keyframes. */
	volume?: VideoAnimatable;
	/** Silences this clip. */
	muted?: boolean;
	/** Shape of the sound's fade in (default linear). The picture always fades linearly. */
	fadeInCurve?: VideoFadeCurve;
	/** Shape of the sound's fade out (default linear). */
	fadeOutCurve?: VideoFadeCurve;
	/**
	 * A cursor drawn from its asset's pointer events (#558) over the picture: smoothed, sized and
	 * with click effects (see `VideoCursorStyle`). Only drawn when the asset has pointer events.
	 */
	cursor?: VideoCursorStyle;
	/**
	 * Region masks over the picture (#561): blur or pixelate a secret (`sensitive`), or dim
	 * everything but one area (`highlight`). Placed in the source's time and pixels, like input
	 * events, so they stay on what they cover through trims, speed changes, ramps and zooms.
	 */
	regions?: VideoRegionMask[];
}

/** What a region mask does: `sensitive` hides what is inside it, `highlight` dims what is outside it. */
export type VideoRegionMaskKind = 'sensitive' | 'highlight';
export const VIDEO_REGION_MASK_KINDS = ['sensitive', 'highlight'] as const;
/** How a sensitive region hides what is inside it. */
export type VideoRegionMaskStyle = 'blur' | 'pixelate';
export const VIDEO_REGION_MASK_STYLES = ['blur', 'pixelate'] as const;

/** A rectangle of a source's picture, in source pixels from its top left. */
export interface VideoRegionBounds {
	x: number;
	y: number;
	width: number;
	height: number;
}

/** Where a moving region is at source time `t` (ms); the bounds move in straight lines between keys. */
export interface VideoRegionKey extends VideoRegionBounds {
	t: number;
}

/**
 * A region mask on a media clip's picture (#561). Its time (`from` / `to`) and keys are in source
 * ms and its bounds in source pixels, so it stays on what it covers however the clip is cut, sped
 * up or zoomed. Drawn after the picture's own pixels, inside its grade, mask and opacity.
 */
export interface VideoRegionMask {
	/** Unique within the clip (e.g. `region1`). */
	id: string;
	kind: VideoRegionMaskKind;
	name?: string;
	/** When it starts and ends, source ms (`to` after `from`). */
	from: number;
	to: number;
	/** Where it is (source px), when it has no keys. */
	bounds: VideoRegionBounds;
	/** Bounds that move: at least two, in time order; held before the first and after the last. Replaces `bounds` while present. */
	keys?: VideoRegionKey[];
	/** For sensitive: blur (default) or pixelate. */
	style?: VideoRegionMaskStyle;
	/** For sensitive blur: the blur radius, source px (default 24). */
	blur?: number;
	/** For sensitive pixelate: the size of each block, source px (default 16). */
	pixelSize?: number;
	/** For highlight: how dark everything outside the region gets, 0–1 (default 0.6). */
	dim?: number;
}

/** How much a drawn cursor's path is smoothed: `none` follows the raw pointer, `smooth` glides most. */
export type VideoCursorSmoothing = 'none' | 'light' | 'medium' | 'smooth';
/** The built-in cursor pictures, drawn as vector paths so they stay sharp at any size. */
export type VideoCursorSprite = 'arrow' | 'arrow-light' | 'touch';
/** What a click shows: nothing, a ring spreading out, or a filled circle that fades. */
export type VideoCursorClickEffect = 'none' | 'ripple' | 'circle';

/**
 * A cursor layer drawn from a screen recording's pointer events (#558), in place of a jittery,
 * small or idle recorded cursor (which stays in the picture: it cannot be removed). Positions are
 * the asset's, in source pixels, so the cursor follows zooms and crops of the clip. At every click
 * the drawn cursor sits exactly on the raw position. Ranges and idle times are in source ms.
 */
export interface VideoCursorStyle {
	/** How much the path is smoothed (a critically damped spring filter; default `medium`). */
	smoothing?: VideoCursorSmoothing;
	/** Other smoothing over stretches of the source (`from` / `to` source ms); a later range wins where they overlap. */
	smoothingRanges?: { from: number; to: number; smoothing: VideoCursorSmoothing }[];
	/** Moves shorter than this (source px) from where the cursor rests are ignored, so small jitters vanish (default 0: off). */
	shake?: number;
	/** Size, × the sprite's natural size in source pixels (default 1). */
	size?: number;
	/** Which cursor picture to draw (default `arrow`). */
	sprite?: VideoCursorSprite;
	/** Fade the cursor out after the pointer has been still this long (source ms; absent or 0: never). */
	idleHideMs?: number;
	/** Glide back to where it was at the clip's start over this many ms before the clip ends, so a loop is seamless (absent or 0: off). */
	loopMs?: number;
	/** What a click shows (default a ripple in `#3b82f6`). */
	click?: { effect: VideoCursorClickEffect; color?: string };
	/** Tilt with horizontal speed, up to this many degrees (absent or 0: upright). */
	tilt?: number;
}

/** A title. */
export interface VideoTextClip extends VideoClipBase {
	type: 'text';
	text: string;
	/** CSS colour (default white). */
	color?: string;
	/** Pixels (default 64). */
	fontSize?: number;
	/** Default sans-serif. */
	fontFamily?: string;
	/** Default 700. */
	fontWeight?: number;
	/** Box behind the text (CSS colour); none by default. */
	background?: string;
	/** Where the text sits in its frame: the centre (default), a side or a corner (see `VideoTextAnchor`). */
	anchor?: VideoTextAnchor;
	/** Space between the text and the frame's edges on its anchored sides, px (default 0). */
	margin?: number;
	/**
	 * The frame size the title was laid out for (#650). Its `fontSize` and `margin` are in that
	 * frame's pixels and scale by `min(width / reference.width, height / reference.height)` in the
	 * project's frame, so a title made for 16:9 fits 9:16 and 1:1 too. Absent: project pixels.
	 */
	reference?: { width: number; height: number };
	/** Set on a keystroke overlay (#561): the key combo it shows. Regenerating overlays replaces these clips. */
	keystroke?: string;
	/** Set on a caption (#557): its words' timings and speaker. Regenerating captions replaces these clips. */
	caption?: VideoCaptionCue;
}

/** A caption's words, timed in clip ms, in the order they appear in its text (after any speaker label). */
export interface VideoCaptionCue {
	words: { text: string; start: number; end: number }[];
	/** The speaker's display name, when the transcript says who speaks. */
	speaker?: string;
	/** Set when the caption was edited by hand (`edit_video_caption`); regenerating replaces it all the same. */
	edited?: boolean;
}

/** How a caption's words come on: the whole line at once, or each word as it is said. */
export type VideoCaptionReveal = 'line' | 'word';
export const VIDEO_CAPTION_REVEALS = ['line', 'word'] as const;
/** How each word enters when words are revealed: at once, fading in, or fading in while sliding up. */
export type VideoCaptionWordEntrance = 'appear' | 'fade' | 'slide';
export const VIDEO_CAPTION_WORD_ENTRANCES = ['appear', 'fade', 'slide'] as const;
/** Where a line being revealed word by word sits: at its final place (`whole`), growing from its left edge, or centred as it grows. */
export type VideoCaptionLineGrowth = 'whole' | 'left' | 'center';
export const VIDEO_CAPTION_LINE_GROWTHS = ['whole', 'left', 'center'] as const;

/**
 * A caption track's style and line-breaking rules (#557), kept on the track so regenerating gives
 * the same captions. `source` and `signature` are written by generation: the track whose
 * transcripts it captions, and a fingerprint of what it generated from, so a later change to the
 * transcript or the cut shows the captions as stale.
 */
export interface VideoCaptionStyle {
	/** Longest line, characters (default 42). */
	maxChars?: number;
	/** Lines per caption, 1 or 2 (default 2). */
	maxLines?: number;
	/** Longest a caption stays up, ms (default 6000). */
	maxDuration?: number;
	/** A gap between words at least this long starts a new caption, ms (default 600). */
	pauseMs?: number;
	/** Text size, px (default 56). */
	fontSize?: number;
	/** Default `system-ui, sans-serif`. */
	fontFamily?: string;
	/** Default 700. */
	fontWeight?: number;
	/** Text colour (default white). */
	color?: string;
	/** The box behind each caption (default a translucent black); `"none"` for no box. */
	background?: string;
	/** Where captions sit (default `bottom`). */
	anchor?: VideoTextAnchor;
	/** Space from the frame's edges, px (default 80). */
	margin?: number;
	/** `line` (default) shows a caption whole; `word` reveals each word as it is said. */
	reveal?: VideoCaptionReveal;
	/** How each word enters with `reveal: "word"` (default `appear`). */
	wordEntrance?: VideoCaptionWordEntrance;
	/** Where a line being revealed sits (default `whole`). */
	lineGrowth?: VideoCaptionLineGrowth;
	/** Start a caption with "Name:" when its speaker changes (default false). */
	speakerLabels?: boolean;
	/** The track whose transcripts the captions come from (written by generation). */
	source?: string;
	/** A fingerprint of the words and rules the captions were generated from (written by generation). */
	signature?: string;
}

/** Where a title sits in the frame: `center`, a side (`top`, `bottom`, `left`, `right`) or a corner (`top-left`...). */
export type VideoTextAnchor = 'center' | 'top' | 'bottom' | 'left' | 'right' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export const VIDEO_TEXT_ANCHORS = ['center', 'top', 'bottom', 'left', 'right', 'top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;

/**
 * How keystroke overlays look and which keys they show (#561), kept on their track so
 * regenerating them gives the same result. Each overlay is a title clip on that track.
 */
export interface VideoKeystrokeStyle {
	/** Text size, px (default 44). */
	fontSize?: number;
	/** Where the combos show (default `bottom`). */
	anchor?: VideoTextAnchor;
	/** Space from the frame's edges, px (default 64). */
	margin?: number;
	/** Fade in and out, ms (default 120 and 200). */
	fadeIn?: number;
	fadeOut?: number;
	/** Text colour (default white) and the box behind it (default a dark translucent slate). */
	color?: string;
	background?: string;
	/** Default `system-ui, sans-serif`. */
	fontFamily?: string;
	/** Show plain typing (letters, digits, space, backspace) too (default false: only shortcuts and special keys). */
	showLetters?: boolean;
	/** Combos never shown, as "Meta+Shift+P", "cmd+shift+p" or "⌘⇧P". */
	hidden?: string[];
	/** Presses of the same combo closer than this merge into one overlay with a count, ms (default 700). */
	mergeMs?: number;
	/** How long an overlay stays after its last press, ms (default 1200). */
	holdMs?: number;
}

/** What shows behind a styled frame: a CSS colour, a linear gradient (CSS angle, default 135) or an image (cover, optionally blurred, px). */
export type VideoFrameBackground = string | { type: 'gradient'; from: string; to: string; angle?: number } | { type: 'image'; src: string; blur?: number };

/**
 * How the picture sits in the output (#555): the project's tracks are composed at its `width` ×
 * `height` as always, then drawn scaled to fit inside `padding` on a `background`, with rounded
 * corners, a shadow and an inset border. The output size is an `aspect` preset (ratios keep the
 * project's longer side; `auto` is the project's size plus the padding) or `width` × `height`
 * (default the project's). Changing the aspect re-places the picture; nothing is cropped.
 */
export interface VideoFrameStyle {
	aspect?: '16:9' | '1:1' | '4:3' | '9:16' | '3:4' | '4:5' | 'auto';
	/** Output size in px, when there is no `aspect`. */
	width?: number;
	height?: number;
	/** Space round the picture, as a fraction of the output's shorter side (0–0.45, default 0). */
	padding?: number;
	/** Corner radius of the picture, output px (default 0). */
	cornerRadius?: number;
	/** A soft shadow under the picture: `intensity` 0–1 (default 0.5), `distance` px (16), `angle` degrees (90, straight down), `blur` px (32), `color` (black). */
	shadow?: { intensity?: number; distance?: number; angle?: number; blur?: number; color?: string };
	/** A border just inside the picture's edge. */
	inset?: { width: number; color: string };
	/** Default the project's `background` colour. */
	background?: VideoFrameBackground;
}

/** What a layout range shows (#556): the screen alone, the screen with the camera in a bubble, both side by side, or the camera alone. */
export type VideoLayoutType = 'screen-only' | 'camera-overlay' | 'split' | 'camera-full';
export const VIDEO_LAYOUT_TYPES = ['screen-only', 'camera-overlay', 'split', 'camera-full'] as const;

/** Where a camera bubble sits: a corner or the middle of a side. */
export type VideoLayoutAnchor = 'top-left' | 'top' | 'top-right' | 'left' | 'right' | 'bottom-left' | 'bottom' | 'bottom-right';
export const VIDEO_LAYOUT_ANCHORS = ['top-left', 'top', 'top-right', 'left', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;

export type VideoLayoutShape = 'circle' | 'rounded';
export const VIDEO_LAYOUT_SHAPES = ['circle', 'rounded'] as const;

/** Which way a split divides the frame: `horizontal` side by side, `vertical` one above the other, `auto` by the frame (side by side when it is at least as wide as tall). */
export type VideoLayoutSplitDirection = 'auto' | 'horizontal' | 'vertical';
export const VIDEO_LAYOUT_SPLIT_DIRECTIONS = ['auto', 'horizontal', 'vertical'] as const;

/** The camera bubble of a `camera-overlay` range. Defaults in `VIDEO_LAYOUT_DEFAULTS`. */
export interface VideoLayoutOverlay {
	/** Corner or side it sits against (default bottom-right). */
	anchor?: VideoLayoutAnchor;
	/** Space between the bubble and the frame's edges, px (default 40). */
	margin?: number;
	/** Height of the bubble as a fraction of the frame's shorter side (default 0.28). */
	size?: number;
	/** `circle` (default) or `rounded` (a rectangle with rounded corners). */
	shape?: VideoLayoutShape;
	/** For `rounded`: corner radius as a fraction of half the bubble's shorter side, 0–1 (default 0.2). */
	radius?: number;
	/** For `rounded`: width / height (default the camera picture's own, else 16:9). A circle is always square. */
	aspect?: number;
	/** Scale the bubble down towards its anchor while the screen is zoomed in (its scale keys, e.g. from auto-zooms). Default false. */
	shrinkWhenZoomed?: boolean;
	/** With `shrinkWhenZoomed`: the bubble's size, as a fraction of its own, once the screen is zoomed 2× or more (default 0.6). */
	shrinkTo?: number;
}

/** How a `split` range divides the frame. */
export interface VideoLayoutSplit {
	/** Default auto. */
	direction?: VideoLayoutSplitDirection;
	/** The screen's share of the frame, 0.2–0.8 (default 0.5). */
	ratio?: number;
	/** Put the camera first (left or top) instead of the screen (default false). */
	flip?: boolean;
}

/** An eased move into a range from what shows before it, centred on the range's start like a clip transition. */
export interface VideoLayoutTransition {
	/** Length in ms (half before the start, half after; clamped to the room either side). */
	duration: number;
	/** Default `{ spring: "gentle" }`. */
	ease?: VideoEase;
}

/**
 * A stretch of the timeline with one layout of a screen and a camera (#556). `screen` and
 * `camera` each name a top-level video track (every clip on it follows) or one clip on such a
 * track. Outside every range, and for clips not bound, the tracks play as placed.
 */
export interface VideoLayoutRange {
	id: string;
	/** Timeline ms; the range covers `start` up to `end`. */
	start: number;
	end: number;
	type: VideoLayoutType;
	/** A track or clip id: the screen recording. */
	screen: string;
	/** A track or clip id: the camera (talking head). */
	camera: string;
	overlay?: VideoLayoutOverlay;
	split?: VideoLayoutSplit;
	/** How it moves in from what shows before (absent: a cut). */
	transition?: VideoLayoutTransition;
}

/** A solid colour filling the frame. */
export interface VideoColorClip extends VideoClipBase {
	type: 'color';
	color: string;
}

/**
 * A compound clip: a nested sequence (see `VideoProject.sequences`) played as one picture and one
 * sound. It plays the sequence's own time from `in`, at normal speed. Its opacity, transform, blend,
 * grade, fades, transitions and animations apply to the sequence's composite, not to each of its
 * clips; its volume and fades apply to the sequence's mixed sound.
 */
export interface VideoSequenceClip extends VideoClipBase {
	type: 'sequence';
	/** The id of the sequence it plays (in `project.sequences`). */
	sequence: string;
	/** Where in the sequence's time it starts (ms, default 0). */
	in?: number;
	/** Gain on the sequence's sound (1 = unchanged, default 1), or keyframes. */
	volume?: VideoAnimatable;
	/** Silences the sequence's sound. */
	muted?: boolean;
	/** Shape of the sound's fade in (default linear). */
	fadeInCurve?: VideoFadeCurve;
	/** Shape of the sound's fade out (default linear). */
	fadeOutCurve?: VideoFadeCurve;
}

/**
 * A picture drawn by a provider effect (a generator, title or overlay), filling the frame. Without
 * a provider it shows as a placeholder and keeps its effect id and values.
 */
export interface VideoEffectClip extends VideoClipBase, VideoEffectRef {
	type: 'effect';
}

/**
 * Which pictures an adjustment clip changes: `underneath` (every video track below its own, the
 * default, as adjustment layers work in most editors), `all` (the whole frame, tracks above it
 * included) or `track` (only the pictures of `targetTrack`).
 */
export type VideoAdjustmentScope = 'underneath' | 'all' | 'track';
export const VIDEO_ADJUSTMENT_SCOPES = ['underneath', 'all', 'track'] as const;

/**
 * An adjustment clip: no picture of its own, but while it plays its grade, provider effects and
 * mask apply to the composite of the pictures in its scope (see `VideoAdjustmentScope`). Its
 * opacity (and fades) mix the adjusted picture over the unadjusted one. Lives on a video track.
 */
export interface VideoAdjustmentClip extends VideoClipBase {
	type: 'adjustment';
	/** Default `underneath`. */
	scope?: VideoAdjustmentScope;
	/** For scope `track`: the id of the track whose pictures it changes. */
	targetTrack?: string;
}

export type VideoClip = VideoMediaClip | VideoTextClip | VideoColorClip | VideoSequenceClip | VideoEffectClip | VideoAdjustmentClip;
export type VideoClipType = VideoClip['type'];

/**
 * How a clip is placed where others already are: `refuse` an overlap (the default), `overwrite`
 * what is underneath (cutting, trimming or removing it), or `insert` (cut everything across the
 * point and push later material along on every sync-locked track).
 */
export type VideoPlacementMode = 'refuse' | 'overwrite' | 'insert';
export const VIDEO_PLACEMENT_MODES = ['refuse', 'overwrite', 'insert'] as const;
export const VIDEO_CLIP_TYPES = ['media', 'text', 'color', 'sequence', 'effect', 'adjustment'] as const;

export interface VideoMarker {
	id: string;
	time: number;
	label?: string;
	/** CSS colour. */
	color?: string;
}

/**
 * A nested sequence: tracks of clips with their own timeline from 0, played inside the project by
 * compound clips (`type: 'sequence'`). Its frame is the project's frame size, transparent where no
 * clip covers it. A sequence may hold compound clips of other sequences, but never itself (directly
 * or through others).
 */
export interface VideoSequence {
	id: string;
	name?: string;
	tracks: VideoTrack[];
}

/**
 * Motion blur from movement (#560): each picture is smeared along the path its transform (keys,
 * entrances, camera moves, auto-zooms, layout transitions, pushes) takes while the shutter is
 * open, by drawing `samples` copies across that path and averaging them. A still picture is drawn
 * once, as without blur.
 */
export interface VideoMotionBlur {
	/** Strength 0–1: 1 is the whole shutter, 0.5 half of it, 0 off (clips can override it). */
	amount: number;
	/** Copies drawn across the path, 2–32 (default 8): more is smoother and slower. */
	samples?: number;
	/** How long the shutter is open, degrees of a frame, 1–360 (default 180: half a frame, the film look). */
	shutterAngle?: number;
}

export interface VideoProject {
	version: 1;
	name?: string;
	/** Frame size in pixels. */
	width: number;
	height: number;
	/** Frames per second: the grid edits snap to and exports use. */
	fps: number;
	/** What shows where no clip covers the frame (default black). */
	background?: string;
	/** How the picture sits in the output: padding, corners, shadow, background, aspect (see `VideoFrameStyle`). */
	frame?: VideoFrameStyle;
	/** Screen and camera layouts over time, sorted and not overlapping (see `VideoLayoutRange`). */
	layouts?: VideoLayoutRange[];
	/** Motion blur from each picture's movement (see `VideoMotionBlur`); absent: none, unless a clip sets its own. */
	motionBlur?: VideoMotionBlur;
	assets: VideoAsset[];
	tracks: VideoTrack[];
	/** Nested sequences that compound clips play (see `VideoSequence`). */
	sequences?: VideoSequence[];
	markers?: VideoMarker[];
}
