import { mergeVideoFrameStyle, resolveVideoFrameStyle, videoAspectSize, videoFrameOutputSize, VIDEO_ASPECT_PRESETS, VIDEO_ASPECT_PRESET_LABELS, VIDEO_FRAME_MAX_PADDING } from './frame-style.js';
import type { AgentTool, AgentToolProvider } from '../tools/registry.js';
import { describeVideoLayerMotionBlur, mergeVideoMotionBlur, videoClipMotionBlurAmount, videoMotionBlurExposure, videoMotionBlurSettings, VIDEO_MOTION_BLUR_DEFAULTS, VIDEO_MOTION_BLUR_LIMITS } from './motion-blur.js';
import { withVideoPlayback } from './playback.js';
import type { JsonSchema } from '../tools/schema.js';
import type { VideoIssue } from './check.js';
import type { VideoEditorController } from './controller.js';
import { VIDEO_EDIT_OPS, type VideoEdit, type VideoEditOutcome, type VideoEditResult } from './edit.js';
import { findVideoAudioSilences, videoAudioLevels, type VideoAudioPeaks } from './audio.js';
import { findVideoFillers, findVideoTranscriptPauses, findVideoTranscriptText, mergeVideoRanges, parseVideoTranscript, VIDEO_DEFAULT_FILLERS, videoRemoveRangesEdits, videoTimelineTranscript, videoTranscriptTrack, type VideoTranscriptRange } from './transcript.js';
import { normalizeVideoInputEvents, parseVideoInputEvents, VIDEO_INPUT_EVENT_KINDS, videoClipInputEvents, videoInputEventCounts, videoInputEventList, videoInputEventsOutOfRange, videoTrackInputEvents, type VideoInputEventKind } from './events.js';
import { videoFreezeFrameEdit, videoSpeedRampEdit, videoSpeedRampKeys } from './remap.js';
import { VIDEO_GRADE_CONTROLS, VIDEO_GRADE_PRESET_NAMES, videoGradeLook, videoGradePreset } from './grade.js';
import { describeVideoEditPlan, type VideoEditPlan } from './plan.js';
import { planVideoAutoZooms, type VideoAutoZoom } from './auto-zoom.js';
import { planVideoSpeedUps, VIDEO_SPEED_UP_SOURCES } from './speed-ups.js';
import { resolveVideoKeystrokeStyle, VIDEO_KEYSTROKE_FILTER_FIELDS, VIDEO_KEYSTROKE_LIMITS, videoKeystrokeOverlayEdits, videoKeystrokeStyleEdits, type VideoKeystrokeOverlay } from './keystrokes.js';
import { exportVideoCaptions, resolveVideoCaptionStyle, VIDEO_CAPTION_FORMATS, VIDEO_CAPTION_LAYOUT_FIELDS, VIDEO_CAPTION_LIMITS, videoCaptionClips, videoCaptionEdits, videoCaptionsStale, videoCaptionStyleEdits, videoCaptionTrack, videoEditCaptionEdit } from './captions.js';
import { VIDEO_REGION_LIMITS, VIDEO_REGION_MAX_KEYS, videoAddRegionMaskEdit, videoRegionTimelineRange, videoRemoveRegionMaskEdit, videoUpdateRegionMaskEdit, type VideoRegionMaskPatch, type VideoRegionMaskSpec } from './regions.js';
import { mergeVideoCursorStyle, resolveVideoCursorStyle, VIDEO_CURSOR_CLICK_EFFECTS, VIDEO_CURSOR_LIMITS, VIDEO_CURSOR_SMOOTHINGS, VIDEO_CURSOR_SPRITES, videoClipCursorPath, videoCursorTarget } from './cursor.js';
import { videoLumaTransitionWith, videoLutEdits } from './ui.js';
import { VIDEO_LAYOUT_DEFAULTS, VIDEO_LAYOUT_LIMITS, videoLayoutAt, videoLayoutSummaries, videoRemoveLayoutRangeEdit, videoSetLayoutRangeEdit, type VideoLayoutRangeSpec } from './layout.js';
import { videoFrameAt } from './evaluate.js';
import { describeVideoClipRetiming, videoClipClearExitTimeEdit, videoClipClearStretchEdit, videoClipExitTimeEdit, videoClipStretchEdit } from './elastic.js';
import { summarizeVideoScopes, type VideoPixels } from './scopes.js';
import { videoAssetProxy, videoProxyPlan } from './proxy.js';
import { videoEaseSchema, VIDEO_EASE_NAMES, VIDEO_SPRING_EASE_SCHEMA, VIDEO_SPRING_PRESETS, VIDEO_KEYFRAME_PROPERTIES, VIDEO_TRANSFORM_PROPERTIES, type VideoAnimatable, type VideoKeyframeProperty } from './keyframes.js';
import { videoContactSheetSvg, videoProjectSvg } from './render.js';
import { resolveVideoLuma, VIDEO_LUMA_DEFAULTS, VIDEO_LUMA_LIMITS, VIDEO_LUMA_MAP_FIELDS, VIDEO_LUMA_MAP_KINDS, VIDEO_LUMA_MAP_LABELS, VIDEO_LUMA_PRESET_NAMES, VIDEO_LUMA_PRESETS, type VideoLumaPreset } from './luma.js';
import { parseVideoTime, VIDEO_TIME_PATTERN, videoClipTypeLabel, allVideoTracks, findVideoClip, findVideoSequenceClip, findVideoGaps, findVideoSequenceCycle, formatVideoSeconds, formatVideoTimecode, sortedVideoClips, VIDEO_TIME_EPSILON, videoClipEnd, videoClipSourceRange, videoProjectDuration, videoSequenceChildren, videoSequenceDuration } from './timeline.js';
import { VIDEO_LAYOUT_ANCHORS, VIDEO_LAYOUT_SHAPES, VIDEO_LAYOUT_SPLIT_DIRECTIONS, VIDEO_LAYOUT_TYPES, VIDEO_CAPTION_LINE_GROWTHS, VIDEO_CAPTION_REVEALS, VIDEO_CAPTION_WORD_ENTRANCES, VIDEO_ADJUSTMENT_SCOPES, VIDEO_MASK_SHAPES, VIDEO_REGION_MASK_KINDS, VIDEO_REGION_MASK_STYLES, VIDEO_TEXT_ANCHORS, VIDEO_BLEND_MODES, VIDEO_CLIP_ANIMATION_EFFECTS, VIDEO_FADE_CURVES, VIDEO_FITS, VIDEO_PLACEMENT_MODES, VIDEO_TRANSITION_TYPES, VIDEO_WIPE_DIRECTIONS, type VideoAsset, type VideoCursorStyle, type VideoProject, type VideoSequence, type VideoSpeaker, type VideoTrack, type VideoTranscriptWord } from './types.js';

/** Times in results, to a tenth of a millisecond. */
const round = (ms: number) => Math.round(ms * 10) / 10;

export interface VideoEditorToolProviderOptions {
	/** Provider id (unique per registry). Default `video`. */
	id?: string;
	/** Tool-name prefix (`<namespace>__<name>`); defaults to the provider id, `''` for bare names. */
	namespace?: string;
	/** The project cannot be edited: write tools are hidden and `get_video_project` says why. A string is the reason. */
	readOnly?: boolean | string | (() => boolean | string);
	/** Turns SVG into PNG (e.g. `rasterizeSvg`), so `render_video_frame` can return an image. */
	rasterize?: (svg: string, size: { width: number; height: number }) => Promise<{ data: string; mimeType: string }> | { data: string; mimeType: string };
	/**
	 * The rendered pixels of the frame at `time` (ms), for `get_video_scopes` (e.g. a frame decoded
	 * by ffmpeg on a server). Default: what the editor's `<VideoPreview>` draws, through
	 * `controller.previewPixels`, seeking it there and back when `time` is not the playhead.
	 */
	framePixels?: (time: number) => VideoPixels | null | Promise<VideoPixels | null>;
	/** How long `get_video_scopes` waits for the preview to finish drawing a frame (ms, default 5000). */
	framePixelsTimeout?: number;
	/**
	 * The agent playback surface its calls are acted out on (default `video`, where `VideoTimeline` attaches).
	 * Set it when one registry holds several editors of this kind, each attached under its own surface id.
	 */
	playbackSurface?: string;
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const WRITE_IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;

const object = (properties: Record<string, JsonSchema>, required: string[] = [], description?: string): JsonSchema & { type: 'object' } => ({
	type: 'object' as const,
	...(description ? { description } : {}),
	properties,
	...(required.length ? { required } : {}),
	additionalProperties: false
});

/** Time schemas (see {@link MS}, {@link DELTA}): their string forms are read to ms before a handler runs. */
const TIME_SCHEMAS = new WeakSet<object>();
const TIME_FORMS = 'or a string: seconds ("12.5s"), frames ("375f"), SMPTE timecode ("00:00:12:15", ";15" for drop-frame at 29.97 / 59.94) or clock time ("00:00:12.500"), all at the project\'s fps';
const timeSchema = <T extends object>(schema: T): T => (TIME_SCHEMAS.add(schema), schema);
const MS = (what: string) =>
	timeSchema({ anyOf: [{ type: 'number', minimum: 0 }, { type: 'string', pattern: VIDEO_TIME_PATTERN.replace('[+-]?', '\\+?') }], description: `${what}: milliseconds, ${TIME_FORMS}.` } as const);
const CLIP_ID = { type: 'string', minLength: 1, description: 'A clip id from get_video_project (e.g. "c1").' } as const;
const TRACK_ID = { type: 'string', minLength: 1, description: 'A track id from get_video_project (e.g. "v1" or "a1").' } as const;
const ASSET_ID = { type: 'string', minLength: 1, description: 'An asset id from get_video_project.' } as const;
const COLOR = (what: string) => ({ type: 'string', minLength: 1, description: `${what}: a CSS colour such as "#ffcc00".` }) as const;
const RIPPLE = {
	type: 'boolean',
	description:
		'Push (or pull) later material along by the change, keeping the cuts after it in sync (default false: refuse if it would overlap). When the track is sync-locked (the default), every other unlocked sync-locked track moves too: clips across the edit point are cut when time opens, and closing time is refused if another sync-locked track has a clip in that stretch.'
} as const;
const MODE = {
	type: 'string',
	enum: [...VIDEO_PLACEMENT_MODES],
	description:
		'What to do with clips already where it lands: "refuse" (default) fails with the next free place; "overwrite" cuts, trims or removes what is underneath on that track; "insert" cuts everything across the start and pushes later material along by its length on this track and every sync-locked track.'
} as const;
/** A length (above 0): `what` already says it is in ms; the string forms are added. */
const LENGTH = (what: string) =>
	timeSchema({ anyOf: [{ type: 'number', exclusiveMinimum: 0 }, { type: 'string', pattern: VIDEO_TIME_PATTERN.replace('[+-]?', '\\+?') }], description: `${what} Also ${TIME_FORMS}.` } as const);
const DELTA = (what: string) =>
	timeSchema({ anyOf: [{ type: 'number' }, { type: 'string', pattern: VIDEO_TIME_PATTERN }], description: `${what}, in timeline time: milliseconds, ${TIME_FORMS}, signed ("-12f"). Positive is later, negative earlier. It is clamped to what the media and neighbours allow; the result says how far it went.` } as const);

/** `value` with every argument under a time schema read to ms (strings through {@link parseVideoTime}). */
function readVideoTimes(schema: unknown, value: unknown, fps: number): unknown {
	if (!schema || typeof schema !== 'object') return value;
	if (TIME_SCHEMAS.has(schema)) return typeof value === 'string' ? parseVideoTime(value, fps) : value;
	const s = schema as { properties?: Record<string, unknown>; items?: unknown; anyOf?: unknown[]; oneOf?: unknown[] };
	// Each branch reads the times it names; numbers pass through the others unchanged.
	const branches = s.anyOf ?? s.oneOf;
	if (branches) return branches.reduce((v, branch) => readVideoTimes(branch, v, fps), value);
	if (Array.isArray(value)) return s.items ? value.map((v) => readVideoTimes(s.items, v, fps)) : value;
	if (!value || typeof value !== 'object' || !s.properties) return value;
	const out: Record<string, unknown> = { ...(value as Record<string, unknown>) };
	for (const [key, sub] of Object.entries(s.properties)) if (key in out) out[key] = readVideoTimes(sub, out[key], fps);
	return out;
}
const RANGE_TRACKS = { type: 'array', items: TRACK_ID, minItems: 1, uniqueItems: true, description: 'Tracks to work on (default: every unlocked track). Locked tracks are refused.' } as const;

const TRANSFORM = object(
	{
		x: { type: 'number', description: 'Offset of the centre to the right of the frame\'s centre, in pixels (default 0).' },
		y: { type: 'number', description: 'Offset of the centre below the frame\'s centre, in pixels (default 0).' },
		scale: { type: 'number', minimum: 0, description: 'Size after fitting (1 = fitted size, default 1).' },
		rotation: { type: 'number', description: 'Degrees clockwise (default 0).' }
	},
	[],
	'Where the picture sits after it is fitted.'
);
const UNIT = (what: string) => ({ type: 'number', minimum: 0, maximum: 1, description: what }) as const;
const LUMA = object(
	{
		map: { type: 'string', enum: [...VIDEO_LUMA_MAP_KINDS], description: 'Where the grey values come from: noise (seeded fractal noise: organic dissolves), linear (a ramp along angle: a soft wipe), radial (distance from center: a soft iris), angle (around center: a clock wipe), diamond (|dx| + |dy| from center) or image (an image asset\'s brightness). Dark parts reveal the incoming clip first. Required unless preset gives it.' },
		asset: { ...ASSET_ID, description: 'For image: the id of an image asset (a grey ramp or matte) from get_video_project, stretched over the frame.' },
		angle: { type: 'number', minimum: -360, maximum: 360, description: 'Degrees (default 0). For linear: the way the edge travels, clockwise from rightwards (0 = left to right, 90 = top to bottom, 180 = right to left). For angle: where the sweep starts, clockwise from 12 o\'clock.' },
		center: { type: 'array', items: { type: 'number', minimum: 0, maximum: 1 }, minItems: 2, maxItems: 2, description: 'For radial, angle and diamond: the centre [x, y] as fractions of the frame (default [0.5, 0.5]).' },
		seed: { type: 'integer', minimum: VIDEO_LUMA_LIMITS.seed.min, maximum: VIDEO_LUMA_LIMITS.seed.max, description: 'For noise: the pattern (default 1); the same seed always gives the same pattern, another seed another.' },
		scale: { type: 'number', minimum: VIDEO_LUMA_LIMITS.scale.min, maximum: VIDEO_LUMA_LIMITS.scale.max, description: 'For noise: blobs across the frame\'s width at the coarsest level (default 6; 2-4 is coarse, 10+ fine).' },
		octaves: { type: 'integer', minimum: VIDEO_LUMA_LIMITS.octaves.min, maximum: VIDEO_LUMA_LIMITS.octaves.max, description: 'For noise: levels of detail, each half the size of the last (default 3; more is more ragged).' },
		invert: { type: 'boolean', description: 'Reveal the light parts first instead of the dark (default false); reverses a linear or radial direction.' },
		softness: UNIT('Width of the soft edge as a share of the map\'s range, 0 (hard) to 1 (default 0.1; 0.2-0.4 is a feathered wipe).'),
		borderWidth: UNIT('Width of a coloured band just ahead of the edge, as a share of the map\'s range (default 0: no band; 0.02-0.05 is a thin line).'),
		borderSoftness: UNIT('Softness of the band\'s outer edge, 0 (crisp) to 1 (default 0.1).'),
		borderColor: { type: 'string', pattern: '^#([0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$', description: 'The band\'s colour as hex "#rrggbb" or "#rrggbbaa" (alpha); default white.' }
	},
	[],
	'For luma-map: the map and its edge. Fields given replace the preset\'s; fields left out take the preset\'s value, else the default.'
);
const TRANSITION = object(
	{
		type: { type: 'string', enum: VIDEO_TRANSITION_TYPES.filter((t) => t !== 'effect'), description: 'crossfade (this clip fades up over the one before), dip (down into a colour and up out of it), wipe (an edge travels across revealing this clip), push (this clip slides in and pushes the one before out), slide (this clip slides in over the one before), iris (a circle opens from the centre) or luma-map (this clip shows through a grey map as a threshold sweeps it: noise dissolves, soft and clock wipes, image mattes, with a soft edge and an optional coloured border; see preset and luma). For a transition effect from the effects provider use set_video_effect_transition.' },
		preset: { type: 'string', enum: [...VIDEO_LUMA_PRESET_NAMES], description: 'For luma-map: a named look to start from (list_video_transition_presets describes them): noise-dissolve (the default), soft-wipe, ink-bleed or radial-border-wipe. Fields in luma override it.' },
		luma: LUMA,
		duration: LENGTH('Length in ms, centred on the cut. Every type but dip needs half of it in media past the cut on both sides (handles); a dip needs none.'),
		color: COLOR('For dip: the colour passed through (default black)'),
		direction: { type: 'string', enum: [...VIDEO_WIPE_DIRECTIONS], description: 'For wipe, push and slide: the way the edge or picture travels (default right, coming in from the left).' },
		audioCurve: { type: 'string', enum: [...VIDEO_FADE_CURVES], description: 'Shape of the sound\'s fades through it: default equal-power for every type but dip (steady loudness while the two sounds overlap), linear for dip; or s-curve, exponential, logarithmic.' }
	},
	['type', 'duration'],
	'A transition from the clip that ends where this one starts on the same track.'
);
const LUT_SRC = { type: 'string', minLength: 1, description: 'A .cube 3D LUT file the host can load and ffmpeg can read: a URL or path, often from the user (e.g. "luts/teal-orange.cube").' } as const;
const LUT_STRENGTH = { type: 'number', minimum: 0, maximum: 1, description: 'How much of the LUT\'s change to apply, 0 (none) to 1 (full, the default); 0.3-0.7 for a subtler look.' } as const;
const SKIN = { type: 'number', minimum: 0, maximum: 1, description: 'How much of the LUT\'s change to hold back on skin tones, 0 (none, the default) to 1 (skin keeps its colour); 0.5-0.8 keeps faces natural under a heavy look. Applied in the preview and frame renders; ffmpeg\'s lut3d cannot, so the export notes it.' } as const;
const GRADE = object(
	{
		...Object.fromEntries(VIDEO_GRADE_CONTROLS.map((c) => [c.key, { type: 'number', minimum: c.min, maximum: c.max, description: c.description }])),
		lut: object({ src: LUT_SRC, strength: LUT_STRENGTH, name: { type: 'string', minLength: 1, description: 'A label for the look.' }, preserveSkinTones: SKIN }, ['src'], 'A 3D LUT applied after the other settings (set_video_lut checks the file first).')
	},
	[],
	'Colour correction of the picture, applied in order: exposure, contrast, saturation, hue, white balance (temperature, tint), then a LUT. Leave a setting out for no change; the object replaces the clip\'s whole grade.'
);
const ANIMATION = (when: string) =>
	object(
		{
			effect: { type: 'string', enum: [...VIDEO_CLIP_ANIMATION_EFFECTS], description: 'fade; rise (up into place) or drop (down into place); slide-left / slide-right (moving that way); zoom (grows into place); pop (grows past its size and settles). Each also fades; an exit plays the movement backwards.' },
			duration: LENGTH('Length in ms (default 500).'),
			ease: videoEaseSchema('The curve of the movement in place of the effect\'s own (rise, drop and slides ease out, pop overshoots): linear, ease-in, ease-out, ease-in-out, CSS cubic-bezier [x1, y1, x2, y2], or a spring { "spring": "gentle" | "quick" | "bouncy" | "slow" | { stiffness, damping, mass } } that settles exactly as the entrance ends. The fade keeps its own curve; on effect fade the ease is the fade\'s, and springs are refused there.')
		},
		['effect'],
		when
	);
const CLIP_COMMON: Record<string, JsonSchema> = {
	name: { type: 'string', description: 'A label for the clip.' },
	opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Opacity 0–1 (default 1). A number replaces any keyframes; set_video_keyframes animates it.' },
	transform: TRANSFORM,
	fit: { type: 'string', enum: [...VIDEO_FITS], description: 'How the picture fits the frame before the transform, as CSS object-fit (default contain for media, fill for colours).' },
	grade: GRADE,
	animateIn: ANIMATION('How the picture enters, from the clip\'s start (on top of any fade in). Titles usually rise, pop or fade in.'),
	animateOut: ANIMATION('How the picture leaves, ending at the clip\'s end.'),
	blend: { type: 'string', enum: [...VIDEO_BLEND_MODES], description: 'How the picture mixes with what is beneath it, as CSS mix-blend-mode (default normal): multiply darkens (shadows, textures), screen and add lighten (light leaks, flares, glows), overlay and soft-light add contrast, difference and exclusion invert.' },
	fadeIn: MS('Fade up from nothing (picture and sound) over this long'),
	fadeOut: MS('Fade down to nothing over this long'),
	motionBlur: { type: 'number', minimum: 0, maximum: 1, description: 'This clip\'s motion blur amount 0–1 over the project\'s (0 turns it off for the clip). set_video_motion_blur sets it too, and returns the resolved setting.' }
};
const MEDIA_FIELDS: Record<string, JsonSchema> = {
	in: MS('Where in the source it starts (default 0)'),
	speed: { type: 'number', minimum: 0.05, maximum: 20, description: 'Playback speed (default 1). Changing it keeps the stretch of source, so the clip gets shorter or longer.' },
	volume: { type: 'number', minimum: 0, maximum: 4, description: 'Gain (1 = unchanged, default 1). A number replaces any keyframes; set_video_keyframes animates it.' },
	muted: { type: 'boolean', description: 'Silence this clip (default false).' },
	fadeInCurve: { type: 'string', enum: [...VIDEO_FADE_CURVES], description: 'Shape of the sound\'s fade in (default linear; the picture always fades linearly): linear, equal-power (steady loudness, best for crossfades), s-curve (gentle at both ends), exponential (slow start, natural from silence) or logarithmic (fast start).' },
	fadeOutCurve: { type: 'string', enum: [...VIDEO_FADE_CURVES], description: 'Shape of the sound\'s fade out (default linear), the same choices as fadeInCurve; exponential sounds natural fading to silence.' }
};
const TEXT_FIELDS: Record<string, JsonSchema> = {
	text: { type: 'string', minLength: 1, description: 'The title\'s text ("\\n" breaks lines).' },
	color: COLOR('Text colour (default white)'),
	fontSize: { type: 'number', exclusiveMinimum: 0, description: 'Pixels (default 64).' },
	fontFamily: { type: 'string', description: 'CSS font family (default sans-serif).' },
	fontWeight: { type: 'number', minimum: 100, maximum: 1000, description: 'CSS weight (default 700).' },
	background: COLOR('A box behind the text (default none)'),
	anchor: { type: 'string', enum: [...VIDEO_TEXT_ANCHORS], description: 'Where the text sits in the frame: center (default), a side (top, bottom, left, right) or a corner (top-left, top-right, bottom-left, bottom-right). Its transform still moves it from there.' },
	margin: { type: 'number', minimum: 0, description: 'Space between the text (or its box) and the frame\'s edges on its anchored sides, px (default 0).' },
	reference: object(
		{ width: { type: 'number', exclusiveMinimum: 0, description: 'Width of the frame the title was laid out for, px (e.g. 1920).' }, height: { type: 'number', exclusiveMinimum: 0, description: 'Height of that frame, px (e.g. 1080).' } },
		['width', 'height'],
		'The frame size the title was laid out for: fontSize and margin are in its pixels and scale by min(project width / width, project height / height), so a title made at 1920 x 1080 fits a 1080 x 1920 or 1080 x 1080 project (default: none, project pixels). Remove it to use project pixels again.'
	)
};
const PLACEMENT: Record<string, JsonSchema> = {
	id: { type: 'string', minLength: 1, description: 'Id for the clip (default: a fresh one such as "c3").' },
	start: MS('Where it starts on the timeline (default: the end of the track)'),
	duration: LENGTH('Length on the timeline, in ms (default: the rest of the source for media, 5000 for stills, 3000 for titles and colours).')
};
const NEW_CLIP: JsonSchema = {
	description: 'The clip: media (a stretch of an asset), text (a title) or color (a solid fill).',
	oneOf: [
		object({ type: { const: 'media', description: 'A stretch of an asset.' }, asset: ASSET_ID, ...PLACEMENT, ...CLIP_COMMON, ...MEDIA_FIELDS }, ['type', 'asset'], 'A media clip.'),
		object({ type: { const: 'text', description: 'A title over the picture.' }, ...PLACEMENT, ...CLIP_COMMON, ...TEXT_FIELDS }, ['type', 'text'], 'A title.'),
		object({ type: { const: 'color', description: 'A solid colour filling the frame.' }, color: COLOR('The fill'), ...PLACEMENT, ...CLIP_COMMON }, ['type', 'color'], 'A colour.')
	]
};
const SETTINGS: Record<string, JsonSchema> = {
	name: { type: 'string', description: 'Project name.' },
	width: { type: 'integer', minimum: 16, maximum: 8192, description: 'Frame width in pixels.' },
	height: { type: 'integer', minimum: 16, maximum: 8192, description: 'Frame height in pixels.' },
	fps: { type: 'number', exclusiveMinimum: 0, maximum: 240, description: 'Frames per second (e.g. 24, 25, 30, 60).' },
	background: COLOR('What shows where no clip covers the frame (default black)')
};
const TRACK_FIELDS: Record<string, JsonSchema> = {
	name: { type: 'string', description: 'Track label.' },
	muted: { type: 'boolean', description: 'Silence every clip on it.' },
	hidden: { type: 'boolean', description: 'Leave its pictures out of the frame.' },
	locked: { type: 'boolean', description: 'Refuse edits to its clips.' },
	syncLocked: { type: 'boolean', description: 'Move with ripple edits on other sync-locked tracks so it stays in sync (default true). Turn off for a track that should stay put, e.g. a music bed.' },
	volume: { type: 'number', minimum: 0, maximum: 4, description: 'Gain for every clip on it (1 = unchanged).' }
};
const ASSET_FIELDS: Record<string, JsonSchema> = {
	src: { type: 'string', minLength: 1, description: 'URL, path or data URL the player and exporter can open.' },
	name: { type: 'string', description: 'Display name (e.g. the file name).' },
	duration: LENGTH('Length of the source in ms (required to check trims of video and audio).'),
	width: { type: 'number', exclusiveMinimum: 0, description: 'Pixel width (video and image; default the project width).' },
	height: { type: 'number', exclusiveMinimum: 0, description: 'Pixel height.' },
	hasAudio: { type: 'boolean', description: 'For video: whether it has sound (default true).' },
	poster: { type: 'string', description: 'For video: a still (URL) to show in rendered frames.' }
};

const KEY_PROPERTY = {
	type: 'string',
	enum: [...VIDEO_KEYFRAME_PROPERTIES],
	description: 'Which property: opacity (0–1), volume (media only, 0–4 gain), x / y (pixels from the frame\'s centre, right / down), scale (1 = fitted size) or rotation (degrees clockwise).'
} as const;
const KEYS: JsonSchema = {
	type: 'array',
	minItems: 1,
	maxItems: 500,
	description: 'The keys, replacing any the property had (any order, one per time). Before the first key the property holds the first value, after the last the last value.',
	items: object(
		{
			t: { type: 'number', description: 'Time in ms from the clip\'s start (clip time, not timeline time: 0 is the clip\'s first frame, its duration the end). Keys stay with the clip when it moves, is trimmed or split.' },
			v: { type: 'number', description: 'The value at that time, in the property\'s units.' },
			ease: {
				description: 'How the value moves from this key to the next (default linear): linear, hold (stays, then jumps at the next key), ease-in, ease-out, ease-in-out, CSS cubic-bezier points [x1, y1, x2, y2] with x1 and x2 in 0–1, or a spring { "spring": "gentle" | "quick" | "bouncy" | "slow" | { stiffness, damping, mass } } that settles at the next key (it may overshoot).',
				anyOf: [
					{ type: 'string', enum: [...VIDEO_EASE_NAMES] },
					{ type: 'array', items: { type: 'number' }, minItems: 4, maxItems: 4 },
					VIDEO_SPRING_EASE_SCHEMA
				]
			}
		},
		['t', 'v'],
		'One keyframe.'
	)
};

const issueSummary = (issues: readonly VideoIssue[]) => ({
	errors: issues.filter((i) => i.severity === 'error').length,
	warnings: issues.filter((i) => i.severity === 'warning').length,
	notes: issues.filter((i) => i.severity === 'note').length,
	lines: issues.map((i) => `${i.severity}: ${i.message}`)
});

/** An asset as agents see it: a transcript is summarised as its word count (get_video_transcript reads it), input events as counts per kind (get_video_asset_events reads them). */
const videoAssetOut = (a: VideoAsset) => {
	const { transcript, events, ...rest } = a;
	return { ...rest, ...(transcript ? { transcriptWords: transcript.length } : {}), ...(events ? { inputEvents: videoInputEventCounts(events) } : {}) };
};

/** Tracks as agents see them: each with its clips in time order, their ends and (media and compounds) the source they play. */
const describeVideoTracks = (tracks: readonly VideoTrack[], frame: { width: number; height: number }) =>
	tracks.map((t, index) => ({
		id: t.id,
		kind: t.kind,
		index,
		...(t.name ? { name: t.name } : {}),
		...(t.muted ? { muted: true } : {}),
		...(t.hidden ? { hidden: true } : {}),
		...(t.locked ? { locked: true } : {}),
		...(t.syncLocked === false ? { syncLocked: false } : {}),
		...(t.volume !== undefined ? { volume: t.volume } : {}),
		...(t.keystrokes ? { keystrokes: t.keystrokes } : {}),
		...(t.captions ? { captions: t.captions } : {}),
		clips: sortedVideoClips(t).map((c) => ({ ...c, end: videoClipEnd(c), ...(c.type === 'media' || c.type === 'sequence' ? { source: videoClipSourceRange(c) } : {}), ...describeVideoClipRetiming(c, frame) }))
	}));

/** The compound clips that play a sequence, wherever they are (the project's tracks or other sequences). */
const videoSequenceUsers = (project: VideoProject, id: string) =>
	allVideoTracks(project).flatMap(({ sequence, track }) =>
		track.clips.flatMap((c) => (c.type === 'sequence' && c.sequence === id ? [{ clip: c.id, ...(sequence ? { inSequence: sequence } : {}), track: track.id, start: c.start, end: videoClipEnd(c), source: videoClipSourceRange(c)! }] : []))
	);

/** A sequence as agents see it: its length, the sequences it nests, who plays it, and (with `tracks`) its tracks and clips. */
export function describeVideoSequence(project: VideoProject, sequence: VideoSequence, tracks = true) {
	const cycle = findVideoSequenceCycle(project, sequence.id);
	return {
		id: sequence.id,
		...(sequence.name ? { name: sequence.name } : {}),
		duration: videoSequenceDuration(sequence),
		clipCount: sequence.tracks.reduce((n, t) => n + t.clips.length, 0),
		nests: videoSequenceChildren(sequence),
		usedBy: videoSequenceUsers(project, sequence.id),
		...(cycle ? { cycle } : {}),
		...(tracks ? { tracks: describeVideoTracks(sequence.tracks, project) } : { trackCount: sequence.tracks.length })
	};
}

/** A project as agents see it: settings, assets, each track's clips in order with their times, and a summary of each sequence. */
export function describeVideoProject(project: VideoProject) {
	return {
		...(project.name ? { name: project.name } : {}),
		width: project.width,
		height: project.height,
		fps: project.fps,
		duration: videoProjectDuration(project),
		...(project.background ? { background: project.background } : {}),
		...(project.frame ? { frame: project.frame, output: videoFrameOutputSize(project) } : {}),
		...(project.layouts?.length ? { layouts: project.layouts } : {}),
		...(project.motionBlur ? { motionBlur: project.motionBlur } : {}),
		assets: project.assets.map(videoAssetOut),
		tracks: describeVideoTracks(project.tracks, project),
		...(project.sequences?.length ? { sequences: project.sequences.map((q) => describeVideoSequence(project, q, false)) } : {}),
		markers: project.markers ?? []
	};
}

/**
 * Agent tools for a `VideoEditorController`: read the project (assets, tracks with clips and their
 * times, gaps, what plays at a moment), check it, render frames, export to ffmpeg or an EDL, and
 * edit it a step at a time (add assets and tracks, add / move / trim / split / delete clips with
 * overwrite, insert and sync-locked ripple, slip / roll / slide, lift / extract a range, cut across
 * tracks, transitions, markers). Every write is checked first (unknown ids with "did you mean", overlaps,
 * trims past the source, locked tracks), applies as one undo step, and returns what it made and
 * the resulting length and issues. Write tools are hidden while the project is read-only.
 */
export function createVideoEditorToolProvider(controller: VideoEditorController, options: VideoEditorToolProviderOptions = {}): AgentToolProvider {
	const readOnlyReason = (): string | null => {
		const r = typeof options.readOnly === 'function' ? options.readOnly() : options.readOnly;
		if (r) return typeof r === 'string' ? r : 'This video project is read-only.';
		return controller.readOnlyReason();
	};
	const project = () => controller.getProject();
	const outcome = (result: VideoEditResult, extra: Record<string, unknown> = {}) => {
		if (!result.ok) throw new Error(result.error);
		return { ...extra, duration: videoProjectDuration(result.project), issues: issueSummary(result.issues) };
	};
	const apply = (edits: VideoEdit | VideoEdit[], label: string, extra?: (r: Extract<VideoEditResult, { ok: true }>) => Record<string, unknown>) => {
		const result = controller.apply(edits, label);
		return outcome(result, result.ok && extra ? extra(result) : {});
	};
	const clipOut = (p: VideoProject, id: string) => {
		for (const t of p.tracks) {
			const c = t.clips.find((x) => x.id === id);
			if (c) return { track: t.id, ...c, end: videoClipEnd(c), ...(c.type === 'media' || c.type === 'sequence' ? { source: videoClipSourceRange(c) } : {}), ...describeVideoClipRetiming(c, p) };
		}
		return null;
	};

	/** What a placement or ripple did besides the clip itself. */
	const placed = (o: VideoEditOutcome) => ({
		...(o.created?.length ? { created: o.created } : {}),
		...(o.trimmed?.length ? { trimmed: o.trimmed } : {}),
		...(o.removed?.length ? { removed: o.removed } : {}),
		...(o.rippled ? { rippled: o.rippled } : {})
	});
	const keysOut = (p: VideoProject, clip: string, property: VideoKeyframeProperty) => {
		const c = clipOut(p, clip) as any;
		const value: VideoAnimatable | undefined = (VIDEO_TRANSFORM_PROPERTIES as readonly string[]).includes(property) ? c?.transform?.[property] : c?.[property];
		return typeof value === 'object' ? { keys: value.keys } : { keys: [], value: value ?? null };
	};

	const getProject: AgentTool = {
		name: 'get_video_project',
		title: 'Read the video project',
		description:
			'Returns the whole project: frame size, fps, length (ms), assets (id, kind, src, duration), tracks top to bottom (an earlier video track draws over a later one) with each clip in time order (id, type, start, duration, end, source in/out for media and compound clips, fades, transition), a summary of each nested sequence (id, name, length, clip count, the sequences it nests, the compound clips that play it) and markers, plus the playhead, selection, issues and whether it can be edited. Compound clips (type "sequence") play a sequence\'s tracks as one picture and sound; list_video_sequences reads what is inside them.',
		inputSchema: object({}),
		annotations: { title: 'Read the video project', ...READ },
		handler: () => {
			const state = controller.getState();
			const reason = readOnlyReason();
			return { ...describeVideoProject(state.project), playhead: state.time, previewScale: state.previewScale, selection: state.selection, issues: issueSummary(state.issues), editable: !reason, ...(reason ? { readOnlyReason: reason } : {}) };
		}
	};

	const getFrame: AgentTool = {
		name: 'get_video_frame',
		title: 'What plays at a moment',
		description: 'Returns what plays at a time without changing anything: the pictures back to front (clip, track, asset, source time in ms, opacity, placement rect, rotation, any wipe or iris, and a drawn "cursor" in source px with its click effects) and the sounds (clip, source time, gain after volumes, fades and transitions). A compound clip is one picture with its sequence, the moment of the sequence it shows (sourceTime) and the sequence\'s own pictures as "layers"; its sounds are listed with clip paths such as "compound/inner".',
		inputSchema: object({ time: MS('Time from the start (default: the playhead)') }),
		annotations: { title: 'What plays at a moment', ...READ },
		handler: ({ time }) => {
			const frame = videoFrameAt(project(), time ?? controller.getState().time);
			return { ...frame, timecode: formatVideoTimecode(frame.time, project().fps) };
		}
	};

	const listSequences: AgentTool = {
		name: 'list_video_sequences',
		title: 'List nested sequences',
		description:
			'Lists the project\'s nested sequences, the tracks that compound clips (type "sequence") play as one picture and sound, without changing anything. For each: id, name, length (ms), the sequences it nests, the compound clips that play it (clip id, the track and sequence they sit on, timeline start and end, and the stretch of the sequence they play as source in / out) and its tracks with their clips, in the same shape as get_video_project. A sequence that contains itself lists the loop as "cycle". Clips inside sequences can be read here but not edited yet; edit the compound clip instead (move, trim, its opacity, blend, grade, volume).',
		inputSchema: object({ sequence: { type: 'string', minLength: 1, description: 'Only this sequence id (default: every sequence).' } }),
		annotations: { title: 'List nested sequences', ...READ },
		handler: ({ sequence }) => {
			const p = project();
			const all = p.sequences ?? [];
			if (sequence !== undefined) {
				const found = all.find((q) => q.id === sequence);
				if (!found) throw new Error(`There is no sequence "${sequence}"; ${all.length ? `the sequences are ${all.map((q) => `"${q.id}"`).join(', ')}` : 'the project has no sequences'}.`);
				return { sequences: [describeVideoSequence(p, found)] };
			}
			return { sequences: all.map((q) => describeVideoSequence(p, q)) };
		}
	};

	const findGaps: AgentTool = {
		name: 'find_video_gaps',
		title: 'Find gaps',
		description: 'Lists empty stretches between clips (and before the first) on every track or one track, as { track, start, end } in ms. close_video_gaps removes them.',
		inputSchema: object({ track: { ...TRACK_ID, description: 'Only this track (default all).' } }),
		annotations: { title: 'Find gaps', ...READ },
		handler: ({ track }) => {
			if (track !== undefined && !project().tracks.some((t) => t.id === track)) throw new Error(`There is no track "${track}"; the tracks are ${project().tracks.map((t) => `"${t.id}"`).join(', ')}.`);
			return { gaps: findVideoGaps(project(), track) };
		}
	};

	const checkProject: AgentTool = {
		name: 'check_video_project',
		title: 'Check the video project',
		description: 'Lists the project\'s problems, errors first, each with a code, the clip / track / asset it is about and how to fix it: missing assets, overlaps, clips past the end of their source, transitions without a cut or handles, fades or animations longer than the clip, animations a clip\'s own keyframes override, keyframes outside their clip, assets with no duration, unused assets.',
		inputSchema: object({}),
		annotations: { title: 'Check the video project', ...READ },
		handler: () => {
			const issues = controller.getState().issues;
			return { ...issueSummary(issues), issues };
		}
	};

	const renderFrame: AgentTool = {
		name: 'render_video_frame',
		title: 'Render a frame',
		description:
			'Draws the project at one moment (or several, as one labelled contact sheet) to check the picture, without changing it: SVG by default, PNG (format "png") when the host can rasterize. Images and video posters are drawn; video without a poster shows as a labelled box with its source timecode.',
		inputSchema: object({
			time: MS('Time from the start (default: the playhead)'),
			times: { type: 'array', items: { type: 'number', minimum: 0 }, minItems: 2, maxItems: 16, description: 'Several moments (ms) drawn as one contact sheet instead of "time".' },
			columns: { type: 'integer', minimum: 1, maximum: 8, description: 'With times: frames a row (default about square).' },
			format: { type: 'string', enum: ['svg', 'png'], description: 'svg (default) or png (only when the host supports it).' }
		}),
		annotations: { title: 'Render a frame', ...READ },
		handler: async ({ time, times, columns, format = 'svg' }) => {
			const p = project();
			// LUTs are drawn from their tables (approximated in SVG), so load the ones in use first.
			const lutSrcs = [...new Set(p.tracks.flatMap((t) => t.clips.map((c) => c.grade?.lut?.src).filter((x): x is string => !!x)))];
			const missing = (await Promise.all(lutSrcs.map((src) => controller.luts.load(src).then(() => null, (e: Error) => e.message)))).filter((m): m is string => !!m);
			const svgOptions = { lutFor: (src: string) => controller.luts.peek(src), ...(columns ? { columns } : {}) };
			const svg = times ? videoContactSheetSvg(p, times, svgOptions) : videoProjectSvg(p, time ?? controller.getState().time, svgOptions);
			const notes = [...missing.map((m) => `${m}; that LUT is left out of the picture.`), ...(lutSrcs.length > missing.length ? ['LUTs are drawn approximately in SVG (curves and a colour matrix); the preview and export apply them exactly.'] : [])];
			if (format === 'png') {
				if (!options.rasterize) throw new Error('This host cannot make PNG images; call render_video_frame with format "svg".');
				const size = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(svg)!;
				const image = await options.rasterize(svg, { width: Number(size[1]), height: Number(size[2]) });
				return { content: [{ type: 'image', data: image.data, mimeType: image.mimeType }, ...(notes.length ? [{ type: 'text' as const, text: notes.join(' ') }] : [])] };
			}
			return { svg, ...(notes.length ? { notes } : {}) };
		}
	};

	const LOUDNESS_TARGET: Record<string, JsonSchema> = {
		integrated: { type: 'number', minimum: -70, maximum: -5, description: 'Integrated loudness to reach, in LUFS (default -14, what streaming services play at; -16 for podcasts, -23 for EBU R128 broadcast).' },
		truePeak: { type: 'number', minimum: -9, maximum: 0, description: 'Highest true peak, in dBTP (default -1).' },
		range: { type: 'number', minimum: 1, maximum: 50, description: 'Loudness range, in LU (default 11).' }
	};
	const exportFfmpeg: AgentTool = {
		name: 'export_video_ffmpeg',
		title: 'Export an ffmpeg command',
		description:
			'Returns the ffmpeg command that renders the project to a file: { args (for spawn), command (one shell line), filterComplex, duration, notes on anything approximated }. With loudness, the mix is normalised to a target loudness (EBU R128); add loudness.measured from a measuring pass (export_video_loudness_measure) for an exact fixed gain. Fails when the project has no clips.',
		inputSchema: object({
			output: { type: 'string', minLength: 1, description: 'Output file name (default output.mp4).' },
			crf: { type: 'integer', minimum: 0, maximum: 51, description: 'x264 quality, lower is better (default 18).' },
			loudness: object(
				{
					...LOUDNESS_TARGET,
					measured: object(
						{
							integrated: { type: 'number', description: 'Measured integrated loudness, LUFS (loudnorm\'s "input_i").' },
							truePeak: { type: 'number', description: 'Measured true peak, dBTP ("input_tp").' },
							range: { type: 'number', description: 'Measured loudness range, LU ("input_lra").' },
							threshold: { type: 'number', description: 'Measured gating threshold, LUFS ("input_thresh").' },
							offset: { type: 'number', description: 'Offset for the second pass, LU ("target_offset").' }
						},
						['integrated', 'truePeak', 'range', 'threshold', 'offset'],
						'What the measuring pass printed (the JSON at the end of its stderr), for a linear second pass that keeps the dynamics. Leave out for one-pass normalisation.'
					)
				},
				[],
				'Normalise the mix\'s loudness (default: not normalised). An empty object uses -14 LUFS, -1 dBTP.'
			)
		}),
		annotations: { title: 'Export an ffmpeg command', ...READ },
		handler: ({ output, crf, loudness }) => controller.toFfmpeg({ ...(output ? { output } : {}), ...(crf !== undefined ? { crf } : {}), ...(loudness ? { loudness } : {}) })
	};

	const exportLoudnessMeasure: AgentTool = {
		name: 'export_video_loudness_measure',
		title: 'Export a loudness measuring command',
		description:
			'Returns the ffmpeg command for the first pass of a loudness normalisation: it mixes only the sound and prints its loudness as JSON at the end of stderr (input_i, input_tp, input_lra, input_thresh, target_offset) instead of writing a file. Pass those numbers as loudness.measured (integrated, truePeak, range, threshold, offset) to export_video_ffmpeg, with the same target. Fails when nothing makes a sound.',
		inputSchema: object(LOUDNESS_TARGET),
		annotations: { title: 'Export a loudness measuring command', ...READ },
		handler: (target) => controller.toLoudnessMeasure({ loudness: target })
	};

	const exportEdl: AgentTool = {
		name: 'export_video_edl',
		title: 'Export an EDL',
		description: 'Returns one track as a CMX 3600 edit decision list (text) for conforming in another editor: events with source and record timecode (drop-frame at 29.97 and 59.94 fps unless dropFrame is false), dissolves, speed changes and clip names.',
		inputSchema: object({
			track: { ...TRACK_ID, description: 'Track to export (default: the bottom video track).' },
			title: { type: 'string', description: 'TITLE line (default: the project name).' },
			dropFrame: { type: 'boolean', description: 'Drop-frame timecode (HH:MM:SS;FF). Default true at 29.97 and 59.94 fps, where it is the norm; ignored at other rates, which have no drop-frame form.' }
		}),
		annotations: { title: 'Export an EDL', ...READ },
		handler: ({ track, title, dropFrame }) => ({ edl: controller.toEdl({ ...(track ? { track } : {}), ...(title ? { title } : {}), ...(dropFrame !== undefined ? { dropFrame } : {}) }) })
	};

	const seek: AgentTool = {
		name: 'seek_video',
		title: 'Show a moment',
		description: 'Moves the playhead the person sees to a time, a clip\'s start or a marker, and plays or pauses. Does not change the project. Returns the playhead and the clips under it.',
		inputSchema: object({
			time: MS('Time from the start'),
			clip: { ...CLIP_ID, description: 'Go to the start of this clip instead of "time".' },
			marker: { type: 'string', minLength: 1, description: 'Go to this marker instead of "time".' },
			play: { type: 'boolean', description: 'true plays from there, false pauses (default: leave as is).' }
		}),
		annotations: { title: 'Show a moment', ...WRITE_IDEMPOTENT },
		handler: ({ time, clip, marker, play }) => {
			const p = project();
			if (clip !== undefined) {
				const c = clipOut(p, clip);
				if (!c) throw new Error(`There is no clip "${clip}".`);
				controller.seek(c.start);
			} else if (marker !== undefined) {
				const m = (p.markers ?? []).find((x) => x.id === marker);
				if (!m) throw new Error(`There is no marker "${marker}"; the markers are ${(p.markers ?? []).map((x) => `"${x.id}"`).join(', ') || 'none'}.`);
				controller.seek(m.time);
			} else if (time !== undefined) controller.seek(time);
			if (play === true) controller.play();
			if (play === false) controller.pause();
			const state = controller.getState();
			return { time: state.time, timecode: formatVideoTimecode(state.time, p.fps), playing: state.playing, clips: state.current };
		}
	};

	const setSettings: AgentTool = {
		name: 'set_video_settings',
		title: 'Change project settings',
		description: 'Sets the name, frame size, frame rate or background colour (one undo step). Returns the length and issues.',
		inputSchema: object(SETTINGS),
		annotations: { title: 'Change project settings', ...WRITE_IDEMPOTENT },
		handler: (args) => {
			if (!Object.keys(args).length) throw new Error('Give at least one setting to change (name, width, height, fps, background).');
			return apply({ op: 'set_settings', ...args }, 'Change settings');
		}
	};

	const frameStyleOut = (p: VideoProject) => {
		const resolved = resolveVideoFrameStyle(p);
		return { frame: p.frame ?? null, output: videoFrameOutputSize(p), content: resolved?.content ?? { x: 0, y: 0, width: p.width, height: p.height } };
	};
	const setFrameStyle: AgentTool = {
		name: 'set_video_frame_style',
		title: 'Style the frame',
		description:
			'Places the picture on a background with padding, rounded corners, a soft shadow and an inset border, at an output aspect (one undo step). The tracks are still composed at the project\'s size; the style only frames the result, and changing the aspect re-places it instead of cropping. Fields given are merged into the current style; null removes one; clear: true removes the whole style. Renders the same in the preview, SVG frames and the ffmpeg export. Returns { frame (the stored style), output ({ width, height } of the result), content (the rect the picture is drawn in, output px) }. list_video_aspect_presets gives the sizes each aspect makes.',
		inputSchema: object({
			aspect: { anyOf: [{ type: 'string', enum: [...VIDEO_ASPECT_PRESETS] }, { type: 'null' }], description: 'Output aspect: 16:9, 1:1, 4:3, 9:16, 3:4, 4:5 (keeping the project\'s longer side), or auto (the project\'s size plus the padding). null returns to the project\'s own size.' },
			width: { anyOf: [{ type: 'integer', minimum: 16, maximum: 16384 }, { type: 'null' }], description: 'A custom output width in px (instead of an aspect; give height too). null removes it.' },
			height: { anyOf: [{ type: 'integer', minimum: 16, maximum: 16384 }, { type: 'null' }], description: 'A custom output height in px (instead of an aspect; give width too). null removes it.' },
			padding: { anyOf: [{ type: 'number', minimum: 0, maximum: VIDEO_FRAME_MAX_PADDING }, { type: 'null' }], description: `Space round the picture as a fraction of the output's shorter side, 0–${VIDEO_FRAME_MAX_PADDING} (0.06–0.1 suits screen recordings). Default 0.` },
			cornerRadius: { anyOf: [{ type: 'number', minimum: 0, maximum: 4096 }, { type: 'null' }], description: 'Corner radius of the picture in output px (12–32 for a soft card look). Default 0.' },
			shadow: {
				anyOf: [
					object(
						{
							intensity: { type: 'number', minimum: 0, maximum: 1, description: 'Shadow opacity 0–1 (default 0.5).' },
							distance: { type: 'number', minimum: 0, maximum: 1000, description: 'How far it falls, px (default 16).' },
							angle: { type: 'number', minimum: -360, maximum: 360, description: 'Which way it falls, degrees: 90 straight down (default), 0 to the right.' },
							blur: { type: 'number', minimum: 0, maximum: 1000, description: 'Softness, px (default 32).' },
							color: COLOR('Shadow colour (default black)')
						},
						[],
						'A soft shadow under the picture.'
					),
					{ type: 'null' }
				],
				description: 'A soft shadow under the picture; null removes it.'
			},
			inset: { anyOf: [object({ width: { type: 'number', minimum: 0, maximum: 200, description: 'Border width, px.' }, color: COLOR('Border colour') }, ['width', 'color'], 'A border just inside the picture\'s edge.'), { type: 'null' }], description: 'A border inside the picture\'s edge; null removes it.' },
			background: {
				anyOf: [
					{ type: 'string', minLength: 1, description: 'A CSS colour.' },
					object({ type: { type: 'string', enum: ['gradient'], description: 'A linear gradient.' }, from: COLOR('Start colour'), to: COLOR('End colour'), angle: { type: 'number', minimum: -360, maximum: 360, description: 'CSS angle in degrees: 0 up, 90 right, 135 to the bottom right (default 135).' } }, ['type', 'from', 'to'], 'A linear gradient.'),
					object({ type: { type: 'string', enum: ['image'], description: 'An image.' }, src: { type: 'string', minLength: 1, description: 'The image URL or path (ffmpeg export opens it; pass resolveImage for blob or data URLs).' }, blur: { type: 'number', minimum: 0, maximum: 200, description: 'Blur, px (default 0; 20–60 makes a wallpaper soft).' } }, ['type', 'src'], 'An image covering the frame.'),
					{ type: 'null' }
				],
				description: 'What shows round the picture: a colour, a gradient or an image (default the project background colour); null returns to the default.'
			},
			clear: { type: 'boolean', description: 'Remove the whole frame style (the output is the plain composition again). Give nothing else with it.' }
		}),
		annotations: { title: 'Style the frame', ...WRITE_IDEMPOTENT },
		handler: (args) => {
			const fields = Object.keys(args).filter((k) => args[k] !== undefined);
			if (!fields.length) throw new Error('Give at least one of aspect, width, height, padding, cornerRadius, shadow, inset, background, or clear: true.');
			const project = controller.getProject();
			if (args.clear) {
				if (fields.length > 1) throw new Error('"clear" removes the whole style; give it alone, or leave it out to change parts of the style.');
				if (!project.frame) throw new Error('The project has no frame style to clear.');
				return apply({ op: 'set_settings', frame: null }, 'Clear frame style', (r) => frameStyleOut(r.project));
			}
			const frame = mergeVideoFrameStyle(project.frame, args);
			return apply({ op: 'set_settings', frame }, 'Style frame', (r) => frameStyleOut(r.project));
		}
	};

	const listAspectPresets: AgentTool = {
		name: 'list_video_aspect_presets',
		title: 'List aspect presets',
		description: 'Lists the output aspects set_video_frame_style takes, with what each is for and the output size it gives this project (with its current padding). Returns { presets: [{ aspect, label, width, height }], current (the aspect set, or null) }.',
		inputSchema: object({}),
		annotations: { title: 'List aspect presets', ...READ },
		handler: () => {
			const p = controller.getProject();
			return { presets: VIDEO_ASPECT_PRESETS.map((aspect) => ({ aspect, label: VIDEO_ASPECT_PRESET_LABELS[aspect], ...videoAspectSize(p, aspect, p.frame?.padding) })), current: p.frame?.aspect ?? null };
		}
	};

	const motionBlurOut = (p: VideoProject, clipId?: string) => {
		const settings = videoMotionBlurSettings(p);
		const overrides = p.tracks.flatMap((t) => t.clips.filter((c) => c.motionBlur !== undefined).map((c) => ({ clip: c.id, amount: c.motionBlur! })));
		const at = clipId ? p.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId) : undefined;
		return {
			motionBlur: p.motionBlur ?? null,
			resolved: { ...settings, exposureMs: Math.round(videoMotionBlurExposure(p, settings.amount) * 100) / 100 },
			overrides,
			...(at ? { clip: { clip: at.id, amount: videoClipMotionBlurAmount(p, at), override: at.motionBlur ?? null } } : {})
		};
	};
	const setMotionBlur: AgentTool = {
		name: 'set_video_motion_blur',
		title: 'Set motion blur',
		description:
			'Blurs moving pictures along the path their transform takes while the shutter is open (keyframes, entrances, camera moves, auto-zooms, layout transitions, pushes), so fast zooms and pans stop strobing; still pictures stay sharp (one undo step). Project fields given replace the current ones and null removes one: amount (0–1; null removes the whole setting), samples, shutterAngle. clip with clipAmount sets one clip\'s own amount over the project\'s (0 keeps that clip sharp; null removes the override). Drawn in the preview, SVG frames and renderVideoFrameExact; the plain ffmpeg export leaves it out (it notes this), so render frames for a blurred export. Returns { motionBlur (stored, or null), resolved ({ amount, samples, shutterAngle, exposureMs }), overrides ([{ clip, amount }]), clip ({ clip, amount (what it blurs with), override }) when one was given }. get_video_motion_blur shows the streaks at a moment.',
		inputSchema: object({
			amount: { anyOf: [{ type: 'number', minimum: 0, maximum: 1 }, { type: 'null' }], description: 'Strength 0–1: 1 is the whole shutter, 0.5 half of it, 0 off (0.5–1 suits zooms and slides). null removes the project setting (clip amounts stay).' },
			samples: {
				anyOf: [{ type: 'integer', minimum: VIDEO_MOTION_BLUR_LIMITS.samples.min, maximum: VIDEO_MOTION_BLUR_LIMITS.samples.max }, { type: 'null' }],
				description: `Copies drawn along each streak, ${VIDEO_MOTION_BLUR_LIMITS.samples.min}–${VIDEO_MOTION_BLUR_LIMITS.samples.max} (default ${VIDEO_MOTION_BLUR_DEFAULTS.samples}): more is smoother and slower; 12–16 for long streaks. null returns to the default.`
			},
			shutterAngle: {
				anyOf: [{ type: 'number', minimum: VIDEO_MOTION_BLUR_LIMITS.shutterAngle.min, maximum: VIDEO_MOTION_BLUR_LIMITS.shutterAngle.max }, { type: 'null' }],
				description: `How long the shutter is open, degrees of a frame (default ${VIDEO_MOTION_BLUR_DEFAULTS.shutterAngle}: half a frame, the film look; 90 crisper, 360 smeared). null returns to the default.`
			},
			clip: { ...CLIP_ID, description: 'A clip on the project\'s own video tracks to give its own amount (with clipAmount).' },
			clipAmount: { anyOf: [{ type: 'number', minimum: 0, maximum: 1 }, { type: 'null' }], description: 'That clip\'s amount 0–1 over the project\'s (0 keeps it sharp, e.g. a title or a talking head); null removes its override.' }
		}),
		annotations: { title: 'Set motion blur', ...WRITE_IDEMPOTENT },
		handler: (args) => {
			const { amount, samples, shutterAngle, clip, clipAmount } = args as { amount?: number | null; samples?: number | null; shutterAngle?: number | null; clip?: string; clipAmount?: number | null };
			const projectFields = { amount, samples, shutterAngle };
			const touchesProject = Object.values(projectFields).some((v) => v !== undefined);
			if (!touchesProject && clip === undefined && clipAmount === undefined) throw new Error('Give at least one of amount, samples, shutterAngle, or clip with clipAmount.');
			if ((clip === undefined) !== (clipAmount === undefined)) throw new Error(clip === undefined ? '"clipAmount" needs "clip": the id of the clip it is for.' : '"clip" needs "clipAmount": its amount 0–1 (0 keeps it sharp), or null to remove its override.');
			const p = project();
			const edits: VideoEdit[] = [];
			if (clip !== undefined) {
				const track = p.tracks.find((t) => t.clips.some((c) => c.id === clip));
				const at = track?.clips.find((c) => c.id === clip);
				if (!track || !at) {
					const nested = findVideoSequenceClip(p, clip);
					throw new Error(nested ? `Clip "${clip}" is inside a sequence; motion blur applies to the compound clip that plays it, so give that clip instead.` : `There is no clip "${clip}"; get_video_project lists the clips.`);
				}
				if (track.kind !== 'video') throw new Error(`Clip "${clip}" is on audio track "${track.id}" and has no picture to blur.`);
				if (at.type === 'adjustment') throw new Error(`Clip "${clip}" is an adjustment clip, which changes the pictures under it but does not move; give the clips it changes instead.`);
				if (clipAmount === null && at.motionBlur === undefined) throw new Error(`Clip "${clip}" has no motion blur override to remove.`);
				edits.push(clipAmount === null ? { op: 'update_clip', clip, remove: ['motionBlur'] } : { op: 'update_clip', clip, set: { motionBlur: clipAmount } });
			}
			if (touchesProject) {
				if (amount === null && !p.motionBlur) throw new Error('The project has no motion blur to remove.');
				// Removing the amount removes the whole setting.
				const next = amount === null ? null : mergeVideoMotionBlur(p.motionBlur, projectFields);
				edits.push({ op: 'set_settings', motionBlur: next });
			}
			return apply(edits, 'Motion blur', (r) => motionBlurOut(r.project, clip));
		}
	};

	const getMotionBlur: AgentTool = {
		name: 'get_video_motion_blur',
		title: 'Read the motion blur at a moment',
		description:
			'Shows how moving pictures blur at a time without changing anything: the setting (stored, resolved with the shutter in ms, and clip overrides) and each blurred picture\'s streak in "layers": { clip, track, kind (directional for a pan or slide, radial for a zoom, rotational for a turn), length (frame px), angle (degrees on screen, 0 right, 90 down, for directional), samples, camera (true when the camera move\'s own blur gave it) }. Still pictures, and those whose amount is 0, are not listed. Use it after set_video_motion_blur to check a zoom or slide blurs, and by how much.',
		inputSchema: object({ time: MS('Time from the start (default: the playhead)') }),
		annotations: { title: 'Read the motion blur at a moment', ...READ },
		handler: ({ time }) => {
			const p = project();
			const at = time ?? controller.getState().time;
			const frame = videoFrameAt(p, at);
			return { time: at, timecode: formatVideoTimecode(at, p.fps), ...motionBlurOut(p), layers: frame.layers.flatMap((l) => describeVideoLayerMotionBlur(l) ?? []) };
		}
	};

	const addAsset: AgentTool = {
		name: 'add_video_asset',
		title: 'Add media',
		description: 'Adds a video, audio or image file to the project so clips can use it (one undo step). Give the duration of video and audio so trims can be checked. Returns the asset id.',
		inputSchema: object({ id: { type: 'string', minLength: 1, description: 'Id for it (default: from its name or file name).' }, kind: { type: 'string', enum: ['video', 'audio', 'image'], description: 'What it is.' }, ...ASSET_FIELDS }, ['kind', 'src']),
		annotations: { title: 'Add media', ...WRITE },
		handler: (asset) => apply({ op: 'add_asset', asset: asset as any }, 'Add media', (r) => ({ asset: r.outcomes[0].asset }))
	};

	const updateAsset: AgentTool = {
		name: 'update_video_asset',
		title: 'Change media details',
		description: 'Changes an asset\'s src, name, duration, size, sound or poster (e.g. relinking moved media). Clips that now run past its end are refused. Returns the asset.',
		inputSchema: object({ asset: ASSET_ID, set: object(ASSET_FIELDS, [], 'Fields to replace.'), remove: { type: 'array', items: { type: 'string', enum: ['name', 'duration', 'width', 'height', 'hasAudio', 'poster', 'transcript', 'speakers', 'events', 'proxies'] }, description: 'Fields to clear (transcript removes its words, speakers its speaker names, events its input events, proxies its proxies).' } }, ['asset']),
		annotations: { title: 'Change media details', ...WRITE_IDEMPOTENT },
		handler: ({ asset, set, remove }) => apply({ op: 'update_asset', asset, set, remove }, 'Change media', (r) => ({ asset: videoAssetOut(r.project.assets.find((a) => a.id === asset)!) }))
	};

	const removeAsset: AgentTool = {
		name: 'remove_video_asset',
		title: 'Remove media',
		description: 'Removes an asset no clip uses (one undo step); refused while clips use it, naming them. Returns the remaining asset ids.',
		inputSchema: object({ asset: ASSET_ID }, ['asset']),
		annotations: { title: 'Remove media', ...DESTRUCTIVE },
		handler: ({ asset }) => apply({ op: 'remove_asset', asset }, 'Remove media', (r) => ({ removed: asset, assets: r.project.assets.map((a) => a.id) }))
	};

	const addTrack: AgentTool = {
		name: 'add_video_track',
		title: 'Add a track',
		description: 'Adds an empty video or audio track (one undo step). By default a video track goes on top (drawing over the others) and an audio track at the bottom. Returns its id and the track order.',
		inputSchema: object({ kind: { type: 'string', enum: ['video', 'audio'], description: 'Video (pictures, titles, colours) or audio.' }, id: { type: 'string', minLength: 1, description: 'Id (default "v2", "a2", …).' }, at: { type: 'integer', minimum: 0, description: 'Position, 0 = top.' }, ...TRACK_FIELDS }, ['kind']),
		annotations: { title: 'Add a track', ...WRITE },
		handler: ({ kind, id, at, ...fields }) => apply({ op: 'add_track', track: { kind, ...(id ? { id } : {}), ...fields }, at }, 'Add track', (r) => ({ track: r.outcomes[0].track, tracks: r.project.tracks.map((t) => t.id) }))
	};

	const updateTrack: AgentTool = {
		name: 'update_video_track',
		title: 'Change a track',
		description: 'Renames, mutes, hides, locks, sync-locks or sets the volume of a track (one undo step). Returns the track\'s settings.',
		inputSchema: object({ track: TRACK_ID, set: object(TRACK_FIELDS, [], 'Fields to replace.'), remove: { type: 'array', items: { type: 'string', enum: ['name', 'muted', 'hidden', 'locked', 'syncLocked', 'volume'] }, description: 'Fields to clear.' } }, ['track']),
		annotations: { title: 'Change a track', ...WRITE_IDEMPOTENT },
		handler: ({ track, set, remove }) =>
			apply({ op: 'update_track', track, set, remove }, 'Change track', (r) => {
				const { clips, ...t } = r.project.tracks.find((x) => x.id === track)!;
				return { track: { ...t, clips: clips.length } };
			})
	};

	const removeTrack: AgentTool = {
		name: 'remove_video_track',
		title: 'Remove a track',
		description: 'Deletes a track and every clip on it (one undo step; refused when locked). Returns the clips removed with it.',
		inputSchema: object({ track: TRACK_ID }, ['track']),
		annotations: { title: 'Remove a track', ...DESTRUCTIVE },
		handler: ({ track }) => apply({ op: 'remove_track', track }, 'Remove track', (r) => ({ removed: track, clips: r.outcomes[0].clips }))
	};

	const moveTrack: AgentTool = {
		name: 'move_video_track',
		title: 'Reorder a track',
		description: 'Moves a track to a new position (0 = top; an earlier video track draws over later ones). Returns the track order.',
		inputSchema: object({ track: TRACK_ID, to: { type: 'integer', minimum: 0, description: 'New position, 0 = top.' } }, ['track', 'to']),
		annotations: { title: 'Reorder a track', ...WRITE_IDEMPOTENT },
		handler: ({ track, to }) => apply({ op: 'move_track', track, to }, 'Move track', (r) => ({ tracks: r.project.tracks.map((t) => t.id) }))
	};

	const addClip: AgentTool = {
		name: 'add_video_clip',
		title: 'Add a clip',
		description:
			'Puts a clip on a track (one undo step): media (a stretch of an asset from its "in" point), a title or a colour. With no start it goes at the end of the track. Where it lands on other clips, mode decides: refuse (default, with the next free place), overwrite (replace what is underneath) or insert (push later material along on every sync-locked track). Returns the clip with its end and source range, plus any clips it cut (created), trimmed or removed and the tracks it rippled.',
		inputSchema: object({ track: TRACK_ID, clip: NEW_CLIP, mode: MODE, ripple: { type: 'boolean', description: 'Same as mode "insert" (kept for older callers; default false).' } }, ['track', 'clip']),
		annotations: { title: 'Add a clip', ...WRITE },
		handler: ({ track, clip, mode, ripple }) => apply({ op: 'add_clip', track, clip, mode, ripple }, mode === 'overwrite' ? 'Overwrite clip' : mode === 'insert' || ripple ? 'Insert clip' : 'Add clip', (r) => ({ clip: clipOut(r.project, r.outcomes[0].clip!), ...placed(r.outcomes[0]) }))
	};

	const moveClip: AgentTool = {
		name: 'move_video_clip',
		title: 'Move a clip',
		description:
			'Moves a clip to a new start and/or another track of the same kind (one undo step), leaving a gap where it was. Where it lands on other clips, mode decides: refuse (default, naming the clip and the next free place), overwrite or insert. Returns the clip, plus any clips it cut (created), trimmed or removed and the tracks it rippled.',
		inputSchema: object({ clip: CLIP_ID, start: MS('New start on the timeline (default: unchanged)'), track: { ...TRACK_ID, description: 'Track to move it to (default: its own).' }, mode: MODE }, ['clip']),
		annotations: { title: 'Move a clip', ...WRITE },
		handler: ({ clip, start, track, mode }) => {
			if (start === undefined && track === undefined) throw new Error('Give "start", "track" or both.');
			return apply({ op: 'move_clip', clip, start, track, mode }, mode === 'overwrite' ? 'Overwrite clip' : mode === 'insert' ? 'Insert clip' : 'Move clip', (r) => ({ clip: clipOut(r.project, clip), ...placed(r.outcomes[0]) }));
		}
	};

	const trimClip: AgentTool = {
		name: 'trim_video_clip',
		title: 'Trim a clip',
		description:
			'Moves one edge of a clip to a timeline time (one undo step): "start" also moves its source in point, "end" its out point. Refused past the ends of the source (the error says how far it can go) or below one frame. With ripple the clip keeps its start and the later clips on the track move by the change, so no gap or overlap opens. Returns the clip.',
		inputSchema: object({ clip: CLIP_ID, edge: { type: 'string', enum: ['start', 'end'], description: 'Which edge to move.' }, to: MS('Where that edge goes on the timeline'), ripple: RIPPLE }, ['clip', 'edge', 'to']),
		annotations: { title: 'Trim a clip', ...WRITE_IDEMPOTENT },
		handler: ({ clip, edge, to, ripple }) => apply({ op: 'trim_clip', clip, edge, to, ripple }, ripple ? 'Ripple trim' : 'Trim clip', (r) => ({ clip: clipOut(r.project, clip), ...placed(r.outcomes[0]) }))
	};

	const splitClip: AgentTool = {
		name: 'split_video_clip',
		title: 'Split a clip',
		description: 'Cuts a clip in two at a timeline time (at least a frame from either end), as one undo step. The left part keeps the id, fade in and transition; the right part gets a new id and the fade out. Returns both parts.',
		inputSchema: object({ clip: CLIP_ID, at: MS('Where to cut, on the timeline'), id: { type: 'string', minLength: 1, description: 'Id for the right part (default "<clip>-1").' } }, ['clip', 'at']),
		annotations: { title: 'Split a clip', ...WRITE },
		handler: ({ clip, at, id }) => apply({ op: 'split_clip', clip, at, id }, 'Split clip', (r) => ({ left: clipOut(r.project, clip), right: clipOut(r.project, r.outcomes[0].clip!) }))
	};

	const deleteClips: AgentTool = {
		name: 'delete_video_clips',
		title: 'Delete clips',
		description:
			'Removes clips (one undo step). With ripple the later material moves up to close the gaps they leave: on every sync-locked track when they were on one (refused, naming the clip, if another sync-locked track has something in a gap), else on their own track. Returns the ids removed and the tracks rippled.',
		inputSchema: object(
			{ clips: { type: 'array', items: CLIP_ID, minItems: 1, description: 'Clip ids.' }, ripple: { type: 'boolean', description: 'Close the gaps they leave, on every sync-locked track (default false).' } },
			['clips']
		),
		annotations: { title: 'Delete clips', ...DESTRUCTIVE },
		handler: ({ clips, ripple }) => apply({ op: 'delete_clips', clips, ripple }, ripple ? 'Ripple delete' : 'Delete clips', (r) => ({ removed: clips, ...(r.outcomes[0].rippled ? { rippled: r.outcomes[0].rippled } : {}) }))
	};

	const updateClip: AgentTool = {
		name: 'update_video_clip',
		title: 'Change a clip',
		description:
			'Changes a clip\'s properties (one undo step): opacity, transform, fit, blend mode, colour grade, entrance and exit animations, fades, motion blur amount, name; for media volume, mute, the sound\'s fade curves, speed (keeps the stretch of source, so the length changes) or asset; for compound clips in point, volume, mute and fade curves (no speed); for titles text and style; for colours the colour; for adjustment clips the scope and target track (masks: set_video_clip_mask). Fields in "remove" go back to their defaults. Use move / trim for timing. Returns the clip.',
		inputSchema: object(
			{
				clip: CLIP_ID,
				set: object({ ...CLIP_COMMON, ...MEDIA_FIELDS, asset: { ...ASSET_ID, description: 'For media: play another asset (same in point).' }, ...TEXT_FIELDS, color: COLOR('Text colour, or a colour clip\'s fill'), scope: { type: 'string', enum: [...VIDEO_ADJUSTMENT_SCOPES], description: 'For adjustment clips: which pictures it changes, underneath (default), all or track.' }, targetTrack: { ...TRACK_ID, description: 'For adjustment clips with scope "track": the track whose pictures it changes.' } }, [], 'Fields to replace (only those that fit the clip\'s type).'),
				remove: { type: 'array', items: { type: 'string', enum: ['name', 'opacity', 'transform', 'fit', 'blend', 'grade', 'animateIn', 'animateOut', 'fadeIn', 'fadeOut', 'motionBlur', 'fadeInCurve', 'fadeOutCurve', 'in', 'speed', 'volume', 'muted', 'fontSize', 'fontFamily', 'fontWeight', 'background', 'anchor', 'margin', 'reference', 'scope', 'targetTrack'] }, description: 'Fields to reset to their defaults (an adjustment clip going from scope "track" to another scope must also remove targetTrack).' }
			},
			['clip']
		),
		annotations: { title: 'Change a clip', ...WRITE_IDEMPOTENT },
		handler: ({ clip, set, remove }) => {
			const current = clipOut(project(), clip);
			if (current && set) {
				const allowed = new Set(['name', 'opacity', 'transform', 'fit', 'blend', 'grade', 'animateIn', 'animateOut', 'fadeIn', 'fadeOut', 'motionBlur', ...(current.type === 'media' ? ['in', 'speed', 'volume', 'muted', 'asset', 'fadeInCurve', 'fadeOutCurve'] : current.type === 'sequence' ? ['in', 'volume', 'muted', 'fadeInCurve', 'fadeOutCurve'] : current.type === 'text' ? Object.keys(TEXT_FIELDS) : ['color'])]);
				const wrong = Object.keys(set).filter((k) => !allowed.has(k));
				if (wrong.length) throw new Error(`${wrong.map((k) => `"${k}"`).join(', ')} cannot be set on a ${current.type} clip; it takes ${[...allowed].join(', ')}.`);
			}
			return apply({ op: 'update_clip', clip, set, remove }, 'Change clip', (r) => ({ clip: clipOut(r.project, clip) }));
		}
	};

	/** Clips a grade can change: pictures, on video tracks. */
	const gradeTargets = (ids: string[]) => {
		const p = project();
		for (const id of ids) {
			const at = findVideoClip(p, id);
			if (!at) throw new Error(`There is no clip "${id}"; get_video_project lists the clips.`);
			const { clip } = at;
			if (at.track.kind !== 'video' || (clip.type === 'media' && p.assets.find((a) => a.id === clip.asset)?.kind === 'audio'))
				throw new Error(`Clip "${id}" is sound only; grades change pictures. Pass clips on video tracks.`);
		}
	};

	const applyGradePreset: AgentTool = {
		name: 'apply_video_grade_preset',
		title: 'Apply a colour look',
		description:
			'Gives clips a named colour look at a strength (one undo step), replacing their grade settings (a LUT stays): warm, cool, punchy (more contrast and colour), faded (lifted and muted), black-and-white, bleach-bypass (desaturated, contrasty), day-for-night (dark and blue). Returns each clip\'s resulting grade; tweak it with update_video_clip set.grade.',
		inputSchema: object(
			{
				clips: { type: 'array', items: CLIP_ID, minItems: 1, description: 'Clips on video tracks to grade.' },
				preset: { type: 'string', enum: [...VIDEO_GRADE_PRESET_NAMES], description: 'The look.' },
				amount: { type: 'number', minimum: 0, maximum: 1, description: 'Strength, 0 (none) to 1 (full, the default); 0.5 is a subtler version.' }
			},
			['clips', 'preset']
		),
		annotations: { title: 'Apply a colour look', ...WRITE_IDEMPOTENT },
		handler: ({ clips, preset, amount }) => {
			gradeTargets(clips);
			// A clip's LUT stays: the look replaces only the grade's settings.
			const edits: VideoEdit[] = clips.map((clip: string) => {
				const grade = videoGradeLook(findVideoClip(project(), clip)!.clip.grade, preset, amount ?? 1);
				return grade ? { op: 'update_clip', clip, set: { grade } } : { op: 'update_clip', clip, remove: ['grade'] };
			});
			return apply(edits, `Apply ${preset} look`, (r) => ({ clips: clips.map((id: string) => ({ id, grade: findVideoClip(r.project, id)?.clip.grade ?? null })) }));
		}
	};

	const copyGrade: AgentTool = {
		name: 'copy_video_grade',
		title: 'Copy a colour grade',
		description:
			'Gives clips the same colour grade as another clip (one undo step), to match shots in a scene; a source with no grade clears theirs. Returns the grade copied and the clips changed.',
		inputSchema: object({ from: { ...CLIP_ID, description: 'The clip whose grade to copy.' }, to: { type: 'array', items: CLIP_ID, minItems: 1, description: 'Clips on video tracks to give it to.' } }, ['from', 'to']),
		annotations: { title: 'Copy a colour grade', ...WRITE_IDEMPOTENT },
		handler: ({ from, to }) => {
			gradeTargets([from, ...to]);
			const grade = findVideoClip(project(), from)!.clip.grade;
			const edits: VideoEdit[] = to.map((clip: string) => (grade ? { op: 'update_clip', clip, set: { grade: { ...grade } } } : { op: 'update_clip', clip, remove: ['grade'] }));
			return apply(edits, 'Copy grade', () => ({ grade: grade ?? null, clips: to }));
		}
	};


	const setLut: AgentTool = {
		name: 'set_video_lut',
		title: 'Apply a LUT',
		description:
			'Gives clips a 3D LUT (a .cube file) at a strength, applied after the rest of their grade (one undo step); their other grade settings stay. Reads the file first and fails, changing nothing, if it cannot be loaded or is not a 3D .cube. Returns the LUT\'s title and size and each clip\'s resulting grade. Remove it with remove_video_lut.',
		inputSchema: object(
			{
				clips: { type: 'array', items: CLIP_ID, minItems: 1, uniqueItems: true, description: 'Clips on video tracks to grade.' },
				src: LUT_SRC,
				strength: LUT_STRENGTH,
				name: { type: 'string', minLength: 1, description: 'A label for the look (default the file\'s TITLE).' },
				preserve_skin_tones: SKIN
			},
			['clips', 'src']
		),
		annotations: { title: 'Apply a LUT', readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: true },
		handler: async ({ clips, src, strength, name, preserve_skin_tones }) => {
			if (strength === 0) throw new Error('A strength of 0 changes nothing; pass a strength above 0, or remove the LUT with remove_video_lut.');
			gradeTargets(clips);
			const lut = await controller.luts.load(src);
			const label = name ?? lut.title;
			const setting = { src, ...(strength !== undefined && strength !== 1 ? { strength } : {}), ...(label ? { name: label } : {}), ...(preserve_skin_tones ? { preserveSkinTones: preserve_skin_tones } : {}) };
			return apply(videoLutEdits(project(), clips, setting), 'Apply LUT', (r) => ({ lut: { src, ...(lut.title ? { title: lut.title } : {}), size: lut.size }, clips: clips.map((id: string) => ({ id, grade: findVideoClip(r.project, id)?.clip.grade ?? null })) }));
		}
	};

	const removeLut: AgentTool = {
		name: 'remove_video_lut',
		title: 'Remove a LUT',
		description: 'Takes the LUT off clips\' grades (one undo step), keeping their other grade settings. Fails if none of them has one. Returns each clip\'s resulting grade.',
		inputSchema: object({ clips: { type: 'array', items: CLIP_ID, minItems: 1, uniqueItems: true, description: 'Clips whose LUT to remove.' } }, ['clips']),
		annotations: { title: 'Remove a LUT', ...WRITE_IDEMPOTENT },
		handler: ({ clips }) => {
			gradeTargets(clips);
			const p = project();
			const withLut = clips.filter((id: string) => findVideoClip(p, id)!.clip.grade?.lut);
			if (!withLut.length) throw new Error(`None of ${clips.map((c: string) => `"${c}"`).join(', ')} has a LUT; get_video_project shows each clip's grade.`);
			return apply(videoLutEdits(p, withLut, null), 'Remove LUT', (r) => ({ clips: clips.map((id: string) => ({ id, grade: findVideoClip(r.project, id)?.clip.grade ?? null })) }));
		}
	};

	// -----------------------------------------------------------------------------------------
	// Proxies
	// -----------------------------------------------------------------------------------------

	const PROXY_SCALE = { type: 'number', exclusiveMinimum: 0, exclusiveMaximum: 1, description: 'Proxy size as a fraction of the original: 0.5 (half width and height, the default) or 0.25 for very large footage.' } as const;
	const planProxies: AgentTool = {
		name: 'plan_video_proxies',
		title: 'Plan proxy files',
		description:
			'Returns the ffmpeg commands that make smaller proxy copies of video assets for smooth preview playback, without changing anything: one per video asset (or each of "assets") that has no proxy at that scale yet, each with { asset, args, command, proxy }. Proxies are scaled, H.264 with a keyframe every few frames so scrubbing is quick, and keep the sound. After the host runs a command, attach its "proxy" with set_video_proxies. The export always uses the originals.',
		inputSchema: object({
			scale: PROXY_SCALE,
			assets: { type: 'array', items: ASSET_ID, minItems: 1, uniqueItems: true, description: 'Only these video assets (default: every video asset without a proxy at this scale).' },
			gop: { type: 'integer', minimum: 1, maximum: 300, description: 'Frames between keyframes (default 12): fewer makes seeking cheaper and files larger.' },
			crf: { type: 'integer', minimum: 0, maximum: 51, description: 'x264 quality, lower is better (default 28: proxies are for editing).' }
		}),
		annotations: { title: 'Plan proxy files', ...READ },
		handler: ({ scale, assets, gop, crf }) => {
			const commands = videoProxyPlan(project(), { scale, assets, gop, crf });
			return { scale: scale ?? 0.5, commands, ...(commands.length ? {} : { note: 'Every video asset already has a proxy at this scale.' }) };
		}
	};

	const setProxies: AgentTool = {
		name: 'set_video_proxies',
		title: 'Attach proxies',
		description:
			'Sets a video asset\'s proxies, the smaller copies the preview plays instead of the original (one undo step); an empty list removes them. Each proxy must match the original\'s length and timing (plan_video_proxies makes such files). The export, EDL and source times always use the original. Returns the asset.',
		inputSchema: object(
			{
				asset: { ...ASSET_ID, description: 'A video asset id from get_video_project.' },
				proxies: {
					type: 'array',
					maxItems: 8,
					description: 'Its proxies, one per scale (empty removes them all).',
					items: object({ scale: PROXY_SCALE, src: { type: 'string', minLength: 1, description: 'Where the preview loads the proxy from (URL or path).' }, width: { type: 'number', exclusiveMinimum: 0, description: 'Its width in pixels.' }, height: { type: 'number', exclusiveMinimum: 0, description: 'Its height in pixels.' } }, ['scale', 'src'], 'One proxy.')
				}
			},
			['asset', 'proxies']
		),
		annotations: { title: 'Attach proxies', ...WRITE_IDEMPOTENT },
		handler: ({ asset, proxies }) => {
			const a = project().assets.find((x) => x.id === asset);
			if (!a) throw new Error(`There is no asset "${asset}"; the assets are ${project().assets.map((x) => `"${x.id}"`).join(', ') || 'none'}.`);
			if (a.kind !== 'video') throw new Error(`Asset "${asset}" is ${a.kind === 'image' ? 'an image' : 'audio'}; only video assets have proxies.`);
			const edit: VideoEdit = proxies.length ? { op: 'update_asset', asset, set: { proxies } } : { op: 'update_asset', asset, remove: ['proxies'] };
			return apply(edit, proxies.length ? 'Attach proxies' : 'Remove proxies', (r) => ({ asset: videoAssetOut(r.project.assets.find((x) => x.id === asset)!) }));
		}
	};

	const setPreviewScale: AgentTool = {
		name: 'set_video_preview_scale',
		title: 'Set the preview size',
		description:
			'Sets how large a picture the preview plays, without changing the project (no undo step): "full" plays the originals, a fraction (0.5, 0.25) plays the smallest proxy at least that large (or the original where there is none), "auto" (the default) picks by the size the preview is shown at. Use a proxy scale when playback stutters on large footage. Returns the setting and, for each video asset, what the preview plays at a fixed scale.',
		inputSchema: object(
			{ scale: { anyOf: [{ type: 'string', enum: ['auto', 'full'] }, { type: 'number', exclusiveMinimum: 0, maximum: 1 }], description: '"auto", "full", or a fraction above 0 up to 1 (0.5 is half size).' } },
			['scale']
		),
		annotations: { title: 'Set the preview size', ...WRITE_IDEMPOTENT },
		handler: ({ scale }) => {
			controller.setPreviewScale(scale);
			const s = controller.getState().previewScale;
			const fixed = s === 'full' ? 1 : typeof s === 'number' ? s : null;
			const plays = fixed === null ? undefined : project().assets.filter((a) => a.kind === 'video').map((a) => ({ asset: a.id, src: videoAssetProxy(a, fixed)?.src ?? a.src, proxy: !!videoAssetProxy(a, fixed) }));
			return { previewScale: s, ...(plays ? { plays } : { note: 'auto picks the smallest proxy at least as large as the preview canvas shows, so it depends on the preview\'s size.' }) };
		}
	};

	const previewCache: AgentTool = {
		name: 'get_video_preview_cache',
		title: 'Read the preview\'s frame cache',
		description:
			'Reports the preview\'s cache of decoded frames, without changing anything: whether the host has one, how many frames and bytes it holds against its budget, hits and misses, frames still decoding, how far ahead it prefetches (ms), and the stretches of the timeline between "from" and "to" whose frames are all cached (these play and scrub without waiting). Use it to tell whether stuttering is the cache filling, and before asking the person to review a passage. With no cache, says so.',
		inputSchema: object({ from: MS('Start of the stretch to report cached ranges for (default 0)'), to: MS('End of it (default: the end of the project)') }),
		annotations: { title: 'Read the preview\'s frame cache', ...READ },
		handler: ({ from, to }) => {
			const cache = controller.frameCache;
			if (!cache) return { enabled: false, reason: 'The host has not given this editor a frame cache (VideoEditorController frameCache), so the preview decodes each frame as it plays.' };
			if (from !== undefined && to !== undefined && !(to > from)) throw new Error(`"to" (${to} ms) must be after "from" (${from} ms).`);
			const ranges = cache.cachedRanges(project(), { from, to });
			return { enabled: true, ...cache.stats(), cachedRanges: ranges };
		}
	};

	// -----------------------------------------------------------------------------------------
	// Text-based editing
	// -----------------------------------------------------------------------------------------

	const TRANSCRIPT_TRACK = { ...TRACK_ID, description: 'Track whose words to read (default: the first audio track with a transcribed clip, else the first video track with one).' };
	const RANGE_OUT = (r: VideoTranscriptRange) => ({ from: round(r.from), to: round(r.to), text: r.text });
	const timelineWords = (track?: string) => {
		const words = videoTimelineTranscript(project(), { track });
		if (!words.length) throw new Error(track ? `No clip on track "${track}" plays a transcribed asset; attach one with set_video_transcript.` : 'No clip plays a transcribed asset; attach a transcript to the media with set_video_transcript first.');
		return words;
	};

	const setTranscript: AgentTool = {
		name: 'set_video_transcript',
		title: 'Attach a transcript',
		description:
			'Attaches what is said in a video or audio asset, word by word, so the edit can be cut by text (one undo step). Pass "text" (Whisper-style JSON with word timings, SubRip or WebVTT, as the file says it) or "words" ([{ word, start, end }] in ms of the source). Captions have no word timings, so each cue\'s time is shared among its words by length (approximate); Whisper segments without word times are too. Speakers come from WebVTT <v Name> tags, a "speaker" on JSON words or segments (WhisperX), or "speaker" on each word with a "speakers" table of names. Replaces any transcript and speaker table the asset had. Returns the word count, whether timings are approximate, the speakers, and the first and last words.',
		inputSchema: object(
			{
				asset: { ...ASSET_ID, description: 'A video or audio asset.' },
				text: { type: 'string', minLength: 1, description: 'The transcript file\'s contents: Whisper-style JSON (times in seconds), .srt or .vtt. Pass this or words.' },
				words: { type: 'array', minItems: 1, items: object({ word: { type: 'string', minLength: 1, description: 'The word as said.' }, start: { type: 'number', minimum: 0, description: 'Start in ms of the source.' }, end: { type: 'number', minimum: 0, description: 'End in ms of the source.' }, speaker: { type: 'string', minLength: 1, description: 'Who says it: a speaker id (name it in "speakers").' } }, ['word', 'start', 'end'], 'One word.'), description: 'Words with source times in ms. Pass this or text.' },
				speakers: { type: 'array', maxItems: 100, items: object({ id: { type: 'string', minLength: 1, description: 'The id the words use (e.g. "SPEAKER_00" from WhisperX, or "ada" from a <v Ada> tag).' }, name: { type: 'string', minLength: 1, description: 'The name captions show, e.g. "Ada".' } }, ['id', 'name'], 'One speaker.'), description: 'Names for the speakers the words use (default: the names the file gives, else the ids). Replaces the asset\'s speaker table.' }
			},
			['asset']
		),
		annotations: { title: 'Attach a transcript', ...WRITE_IDEMPOTENT },
		handler: ({ asset, text, words, speakers }) => {
			if ((text === undefined) === (words === undefined)) throw new Error('Pass either "text" (a transcript file\'s contents) or "words", not both.');
			const a = project().assets.find((x) => x.id === asset);
			if (!a) throw new Error(`There is no asset "${asset}"; the assets are ${project().assets.map((x) => `"${x.id}"`).join(', ') || 'none'}.`);
			if (a.kind === 'image') throw new Error(`Asset "${asset}" is an image and has no sound to transcribe.`);
			const parsed: { words: VideoTranscriptWord[]; approximate: boolean; speakers?: VideoSpeaker[] } = text !== undefined ? parseVideoTranscript(text) : { words, approximate: false };
			const list = parsed.words;
			const table = (speakers as VideoSpeaker[] | undefined) ?? parsed.speakers ?? [...new Set(list.flatMap((w) => (w.speaker !== undefined ? [w.speaker] : [])))].map((id) => ({ id, name: id }));
			const unknown = speakers ? [...new Set(list.flatMap((w) => (w.speaker !== undefined && !table.some((s) => s.id === w.speaker) ? [w.speaker] : [])))] : [];
			if (unknown.length) throw new Error(`The words name speaker${unknown.length > 1 ? 's' : ''} ${unknown.map((u) => `"${u}"`).join(', ')}, which "speakers" does not; add ${unknown.length > 1 ? 'them' : 'it'} as { id, name }.`);
			return apply({ op: 'update_asset', asset, set: { transcript: list, ...(table.length ? { speakers: table } : {}) }, ...(!table.length && a.speakers ? { remove: ['speakers'] } : {}) }, 'Attach transcript', () => ({
				asset,
				words: list.length,
				approximate: parsed.approximate,
				...(table.length ? { speakers: table } : {}),
				first: list[0],
				last: list[list.length - 1],
				...(a.duration !== undefined && list[list.length - 1].end > a.duration + VIDEO_TIME_EPSILON ? { warning: `The transcript runs to ${list[list.length - 1].end} ms, past the asset's ${a.duration} ms: is it for this asset?` } : {})
			}));
		}
	};

	const getTranscript: AgentTool = {
		name: 'get_video_transcript',
		title: 'Read the transcript',
		description:
			'Returns what the timeline says, in order, from the transcripts of the media its clips play on one track: the text, and each word with its timeline start and end (ms) and the clip that plays it, so ranges can go straight to remove_video_ranges or split_video_at. Words cut out of the edit are not included.',
		inputSchema: object({
			track: TRANSCRIPT_TRACK,
			from: MS('Only words from this timeline time (default 0)'),
			to: MS('Only words up to this timeline time (default the end)'),
			limit: { type: 'integer', minimum: 1, maximum: 5000, description: 'Most words to return (default 1000); "more" says if there are others.' }
		}),
		annotations: { title: 'Read the transcript', ...READ },
		handler: ({ track, from, to, limit }) => {
			const all = timelineWords(track).filter((w) => w.end > (from ?? 0) && w.start < (to ?? Infinity));
			const words = all.slice(0, limit ?? 1000);
			return { track: words[0]?.track ?? videoTranscriptTrack(project(), track), text: words.map((w) => w.word).join(' '), words: words.map((w) => ({ word: w.word, start: round(w.start), end: round(w.end), clip: w.clip, ...(w.speaker !== undefined ? { speaker: w.speaker } : {}) })), more: all.length > words.length };
		}
	};

	// -----------------------------------------------------------------------------------------
	// Input events (screen recordings)
	// -----------------------------------------------------------------------------------------

	const EVENT_T = { type: 'number', minimum: 0, description: 'When it happened, in ms of the source (0 = the recording\'s first frame).' } as const;
	const EVENT_X = { type: 'number', description: 'Pointer position in source pixels from the left edge of the recording.' } as const;
	const EVENT_Y = { type: 'number', description: 'Pointer position in source pixels from the top edge of the recording.' } as const;
	const EVENT_BUTTON = { type: 'integer', minimum: 0, maximum: 31, description: 'The button: 0 main (left), 1 middle, 2 secondary (right).' } as const;
	const BUTTON_EVENT = (what: string) => object({ t: EVENT_T, x: EVENT_X, y: EVENT_Y, button: EVENT_BUTTON }, ['t', 'x', 'y', 'button'], what);
	const EVENT_LIST = (items: JsonSchema, what: string): JsonSchema => ({ type: 'array', maxItems: 200000, items, description: what });
	const EVENT_KINDS = {
		type: 'array',
		minItems: 1,
		uniqueItems: true,
		items: { type: 'string', enum: [...VIDEO_INPUT_EVENT_KINDS] },
		description: 'Kinds to return (default all): pointer (moves), down / up (button presses and releases), click (a press paired with its release, with end and moved), key (key presses with mods).'
	} as const;
	const findAsset = (id: string) => {
		const a = project().assets.find((x) => x.id === id);
		if (!a) throw new Error(`There is no asset "${id}"; the assets are ${project().assets.map((x) => `"${x.id}"`).join(', ') || 'none'}.`);
		return a;
	};
	const TIME_KEYS = new Set(['t', 'time', 'end', 'endTime']);
	const eventOut = (e: object) => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, typeof v === 'number' && TIME_KEYS.has(k) ? round(v) : v]));

	const setAssetEvents: AgentTool = {
		name: 'set_video_asset_events',
		title: 'Attach input events',
		description:
			'Attaches what the person did while a screen recording was made to its video (or audio) asset, as one undo step: pointer moves, button presses (down) and releases (up), and key presses, each timed in ms of the source with positions in source pixels. Replaces every event the asset had; clear them with update_video_asset remove ["events"]. The events are sorted, exact repeats dropped and events past the asset\'s duration dropped. Clicks are derived from down / up pairs of the same button. Returns the counts per kind (pointer, down, up, click, key), how many were dropped and why, the source span the events cover, and a warning when positions fall outside the asset\'s size.',
		inputSchema: object(
			{
				asset: { ...ASSET_ID, description: 'A video or audio asset (usually a screen recording) from get_video_project.' },
				pointer: EVENT_LIST(object({ t: EVENT_T, x: EVENT_X, y: EVENT_Y }, ['t', 'x', 'y'], 'One pointer position.'), 'Pointer positions sampled while it moved (any order).'),
				down: EVENT_LIST(BUTTON_EVENT('One button press.'), 'Button presses (any order).'),
				up: EVENT_LIST(BUTTON_EVENT('One button release.'), 'Button releases (any order); each pairs with the press of the same button before it to make a click.'),
				keys: EVENT_LIST(
					object(
						{
							t: EVENT_T,
							key: { type: 'string', minLength: 1, description: 'The key as the browser names it (KeyboardEvent.key): "a", "Enter", "ArrowLeft", " " for space.' },
							mods: { type: 'array', uniqueItems: true, items: { type: 'string', enum: ['shift', 'ctrl', 'alt', 'meta'] }, description: 'Modifiers held (default none): shift, ctrl, alt, meta (Cmd on a Mac).' }
						},
						['t', 'key'],
						'One key press.'
					),
					'Key presses (any order).'
				)
			},
			['asset']
		),
		annotations: { title: 'Attach input events', ...WRITE_IDEMPOTENT },
		handler: ({ asset, pointer, down, up, keys }) => {
			const lists = { pointer, down, up, keys } as Record<string, unknown[] | undefined>;
			const given = Object.fromEntries(Object.entries(lists).filter(([, v]) => v !== undefined));
			if (!Object.keys(given).length) throw new Error('Pass at least one of pointer, down, up or keys. To clear an asset\'s events use update_video_asset with remove ["events"].');
			const a = findAsset(asset);
			if (a.kind === 'image') throw new Error(`Asset "${asset}" is an image; input events need a video (or audio) asset with time for them to happen in.`);
			let parsed;
			try {
				parsed = parseVideoInputEvents(given, 'events');
			} catch (e) {
				throw new Error(`${(e as Error).message.replace(/^events\./, '')} Nothing was changed.`);
			}
			if (!parsed) throw new Error('Every list given is empty; pass at least one event. To clear an asset\'s events use update_video_asset with remove ["events"].');
			const total = Object.values(given).reduce((n, l) => n + (l?.length ?? 0), 0);
			const tidy = normalizeVideoInputEvents(parsed, { duration: a.duration });
			if (!tidy.events) throw new Error(`Every event is after asset "${asset}"'s ${a.duration} ms end, so nothing was changed; are the times in ms (not seconds) of this asset's source?`);
			const events = tidy.events;
			const list = videoInputEventList(events, { kinds: ['pointer', 'down', 'up', 'key'] });
			const { outside } = videoInputEventsOutOfRange({ ...a, events });
			return apply({ op: 'update_asset', asset, set: { events } }, 'Attach input events', () => ({
				asset,
				counts: videoInputEventCounts(events),
				dropped: { duplicates: total - tidy.pastEnd - list.length, pastEnd: tidy.pastEnd },
				span: { from: round(list[0].t), to: round(list[list.length - 1].t) },
				...(outside ? { warning: `${outside} pointer position${outside > 1 ? 's are' : ' is'} outside the asset's ${a.width ?? '?'} × ${a.height ?? '?'} pixels: are they in this recording's pixels (not the screen's points)?` } : {})
			}));
		}
	};

	const getAssetEvents: AgentTool = {
		name: 'get_video_asset_events',
		title: 'Read input events',
		description:
			'Reads the input events (pointer moves, button presses and releases, clicks, key presses) of a screen recording, in time order. Give "asset" for its events in source time (ms of the recording), or "clip" or "track" for the events those clips play mapped onto the timeline through each clip\'s in point, speed and speed ramp ("time" in timeline ms, "t" still in source ms, a click\'s "endTime" when its release plays too); events the edit cuts out are left out. Narrow with "kinds" and "from" / "to" (source ms for an asset, timeline ms for a clip or track). Returns the events, the counts per kind in the window, and "more" when "limit" cut the list short. Changes nothing.',
		inputSchema: object({
			asset: { ...ASSET_ID, description: 'Read this asset\'s events in source time. Give exactly one of asset, clip or track.' },
			clip: { ...CLIP_ID, description: 'Read the events this media clip plays, on the timeline. Give exactly one of asset, clip or track.' },
			track: { ...TRACK_ID, description: 'Read the events every media clip on this track plays, on the timeline. Give exactly one of asset, clip or track.' },
			kinds: EVENT_KINDS,
			from: MS('Only events from this time (default the start): source time for an asset, timeline time for a clip or track'),
			to: MS('Only events up to this time (default the end): source time for an asset, timeline time for a clip or track'),
			limit: { type: 'integer', minimum: 1, maximum: 10000, description: 'Most events to return (default 1000); "more" says if there are others. Pointer moves are many: leave them out with "kinds" unless you need the path.' }
		}),
		annotations: { title: 'Read input events', ...READ },
		handler: ({ asset, clip, track, kinds, from, to, limit }) => {
			const named = [asset, clip, track].filter((x) => x !== undefined).length;
			if (named !== 1) throw new Error(named ? 'Give only one of asset, clip or track.' : 'Give an asset (events in source time), a clip or a track (events on the timeline).');
			if (from !== undefined && to !== undefined && from > to) throw new Error(`"from" (${from} ms) is after "to" (${to} ms); swap them.`);
			const filter = { kinds: kinds as VideoInputEventKind[] | undefined, from, to };
			const p = project();
			let events: { kind: VideoInputEventKind }[];
			let where: Record<string, unknown>;
			if (asset !== undefined) {
				const a = findAsset(asset);
				if (!a.events) throw new Error(`Asset "${asset}" has no input events; attach them with set_video_asset_events.`);
				events = videoInputEventList(a.events, filter);
				where = { asset, ...(a.duration !== undefined ? { duration: a.duration } : {}), timeline: false };
			} else if (clip !== undefined) {
				const found = findVideoClip(p, clip);
				if (!found) throw new Error(`There is no clip "${clip}" on the project's tracks; get_video_project lists the clips.`);
				const c = found.clip;
				if (c.type !== 'media') throw new Error(`Clip "${clip}" is a ${c.type} clip; only media clips play an asset's input events.`);
				const a = p.assets.find((x) => x.id === c.asset);
				if (!a?.events) throw new Error(`Clip "${clip}" plays asset "${c.asset}", which has no input events; attach them with set_video_asset_events.`);
				events = videoClipInputEvents(c, a, filter);
				where = { clip, track: found.track.id, asset: c.asset, timeline: true };
			} else {
				events = videoTrackInputEvents(p, track, filter);
				const t = p.tracks.find((x) => x.id === track)!;
				if (!t.clips.some((c) => c.type === 'media' && p.assets.find((x) => x.id === c.asset)?.events)) throw new Error(`No media clip on track "${track}" plays an asset with input events; attach them with set_video_asset_events.`);
				where = { track, timeline: true };
			}
			const counts = Object.fromEntries(VIDEO_INPUT_EVENT_KINDS.map((k) => [k, 0])) as Record<VideoInputEventKind, number>;
			for (const e of events) counts[e.kind]++;
			const shown = events.slice(0, limit ?? 1000);
			return { ...where, counts, events: shown.map(eventOut), more: events.length > shown.length };
		}
	};

	const findText: AgentTool = {
		name: 'find_video_transcript_text',
		title: 'Find words in the transcript',
		description: 'Lists every place a word or phrase is said on the timeline (case and punctuation ignored) as { from, to, text } ranges in timeline ms, ready for remove_video_ranges, split_video_at or seek_video.',
		inputSchema: object({ query: { type: 'string', minLength: 1, description: 'The word or phrase.' }, track: TRANSCRIPT_TRACK }, ['query']),
		annotations: { title: 'Find words in the transcript', ...READ },
		handler: ({ query, track }) => ({ matches: findVideoTranscriptText(timelineWords(track), query).map(RANGE_OUT) })
	};

	const findFillers: AgentTool = {
		name: 'find_video_fillers',
		title: 'Find filler words',
		description: `Lists filler words and phrases on the timeline as { from, to, text } ranges in timeline ms, longest phrase first so "you know" is found whole. Default fillers: ${VIDEO_DEFAULT_FILLERS.join(', ')} ("like" and "so" are left out as too often meant). Check them, then pass the ones to cut to remove_video_ranges.`,
		inputSchema: object({ track: TRANSCRIPT_TRACK, fillers: { type: 'array', minItems: 1, items: { type: 'string', minLength: 1 }, description: 'Words or phrases to treat as fillers instead of the defaults.' } }),
		annotations: { title: 'Find filler words', ...READ },
		handler: ({ track, fillers }) => {
			const found = findVideoFillers(timelineWords(track), fillers);
			return { fillers: found.map(RANGE_OUT), total: round(found.reduce((n, r) => n + r.to - r.from, 0)) };
		}
	};

	const findPauses: AgentTool = {
		name: 'find_video_pauses',
		title: 'Find pauses between words',
		description:
			'Lists the gaps between consecutive words on the timeline (within one clip) longer than "min", less "keep" next to each word so speech is not clipped, snapped inward to frames, as { from, to } ranges in timeline ms ready for remove_video_ranges. Uses word timings; find_video_silences measures the sound instead.',
		inputSchema: object({
			track: TRANSCRIPT_TRACK,
			min: LENGTH('Shortest gap that counts, in ms (default 700).'),
			keep: { type: 'number', minimum: 0, description: 'Silence to keep after the word before and before the word after, in ms (default 150).' }
		}),
		annotations: { title: 'Find pauses between words', ...READ },
		handler: ({ track, min, keep }) => {
			const found = findVideoTranscriptPauses(timelineWords(track), { min, keep, fps: project().fps });
			return { pauses: found.map(RANGE_OUT), total: round(found.reduce((n, r) => n + r.to - r.from, 0)) };
		}
	};

	const removeRanges: AgentTool = {
		name: 'remove_video_ranges',
		title: 'Cut out stretches',
		description:
			'Cuts stretches of the timeline out and closes them up, as one undo step: the ranges are merged where they touch and extracted from the last to the first, so the times from find_video_fillers, find_video_pauses, find_video_transcript_text or find_video_silences can be passed as they are. Like extract_video_range, every sync-locked track moves with the cut. Returns how many stretches and how much time were removed and the new length.',
		inputSchema: object(
			{
				ranges: { type: 'array', minItems: 1, maxItems: 500, items: object({ from: MS('Start, on the timeline'), to: MS('End, on the timeline'), text: { type: 'string', description: 'Ignored: the words in the stretch, as the find tools return them.' } }, ['from', 'to'], 'A stretch to remove.'), description: 'The stretches, in any order (timeline ms).' },
				tracks: { type: 'array', items: TRACK_ID, minItems: 1, description: 'Tracks to cut (default every unlocked track).' }
			},
			['ranges']
		),
		annotations: { title: 'Cut out stretches', ...DESTRUCTIVE },
		handler: ({ ranges, tracks }) => {
			const bad = (ranges as { from: number; to: number }[]).findIndex((r) => !(r.to > r.from));
			if (bad >= 0) throw new Error(`Range ${bad + 1} is empty or backwards (${ranges[bad].from}–${ranges[bad].to} ms); "to" must be after "from".`);
			const merged = mergeVideoRanges(ranges);
			const before = videoProjectDuration(project());
			return apply(videoRemoveRangesEdits(merged, tracks), merged.length > 1 ? `Cut ${merged.length} stretches` : 'Cut stretch', (r) => ({ removed: merged.length, time: round(before - videoProjectDuration(r.project)), duration: videoProjectDuration(r.project) }));
		}
	};

	// -----------------------------------------------------------------------------------------
	// Speed ramps and freeze frames
	// -----------------------------------------------------------------------------------------

	/** A media clip a ramp can change, with its asset. */
	const rampTarget = (id: string) => {
		const at = findVideoClip(project(), id);
		if (!at) throw new Error(`There is no clip "${id}"; get_video_project lists the clips.`);
		const { clip } = at;
		if (clip.type === 'sequence') throw new Error(`Clip "${id}" is a compound clip, which plays its sequence at normal speed; change the speed of the clips inside the sequence instead.`);
		if (clip.type !== 'media') throw new Error(`Clip "${id}" is a ${videoClipTypeLabel(clip)}, so it has no source to change the speed of; use a video or audio clip.`);
		if (project().assets.find((a) => a.id === clip.asset)?.kind === 'image') throw new Error(`Clip "${id}" is a still, so it has no motion to change the speed of.`);
		return clip;
	};
	const rampOut = (r: Extract<VideoEditResult, { ok: true }>, id: string) => {
		const outcome = r.outcomes[r.outcomes.length - 1];
		return { clip: clipOut(r.project, id), ...(outcome.rippled ? { rippled: outcome.rippled } : {}), duration: videoProjectDuration(r.project) };
	};
	const RIPPLE_RAMP = { type: 'boolean', description: 'Move later material on every sync-locked track by the change in length (default true); false refuses if the clip would overlap the next one.' } as const;

	const setSpeedRamp: AgentTool = {
		name: 'set_video_speed_ramp',
		title: 'Ramp the speed',
		description:
			'Plays a video or audio clip through stretches of speed, from its first frame: e.g. [{ duration: 1500, speed: 1 }, { duration: 500, speed: 1, toSpeed: 0.25 }, { duration: 2000, speed: 0.25 }] for a slow-motion ramp. "toSpeed" glides evenly to a new speed over the stretch; speed 0 is a freeze frame. The clip\'s length becomes the stretches\' total (one undo step). Replaces any ramp or speed it had. Returns the clip (with its timeRemap keys and source range).',
		inputSchema: object(
			{
				clip: CLIP_ID,
				segments: {
					type: 'array',
					minItems: 1,
					maxItems: 100,
					description: 'The stretches in order, from the clip\'s start.',
					items: object(
						{
							duration: LENGTH('Length of the stretch on the timeline, in ms.'),
							speed: { type: 'number', minimum: 0, maximum: 20, description: 'Speed at its start: 1 normal, 0.5 half speed (slow motion), 2 double, 0 a freeze frame.' },
							toSpeed: { type: 'number', minimum: 0, maximum: 20, description: 'Glide evenly to this speed by the stretch\'s end (default: stay at speed). A ramp between two speeds.' }
						},
						['duration', 'speed'],
						'One stretch.'
					)
				},
				ripple: RIPPLE_RAMP
			},
			['clip', 'segments']
		),
		annotations: { title: 'Ramp the speed', ...WRITE_IDEMPOTENT },
		handler: ({ clip, segments, ripple }) => {
			// Starts from the moment of source the clip shows at its first frame now.
			const edit = videoSpeedRampEdit(rampTarget(clip), segments, ripple ?? true);
			return apply(edit, 'Speed ramp', (r) => ({ ...rampOut(r, clip), source: Math.round(videoSpeedRampKeys(segments).source) }));
		}
	};

	const addFreeze: AgentTool = {
		name: 'add_video_freeze_frame',
		title: 'Add a freeze frame',
		description:
			'Holds the frame a video clip shows at a timeline time for a while, then plays on (one undo step): the clip gets longer by the hold, and with ripple (default) everything after it on sync-locked tracks moves along. Works on clips with or without a speed ramp. Returns the clip.',
		inputSchema: object(
			{
				clip: CLIP_ID,
				at: MS('Timeline time of the frame to hold (inside the clip)'),
				duration: LENGTH('How long to hold it, in ms.'),
				ripple: RIPPLE_RAMP
			},
			['clip', 'at', 'duration']
		),
		annotations: { title: 'Add a freeze frame', ...WRITE },
		handler: ({ clip, at, duration, ripple }) => {
			const c = rampTarget(clip);
			const t = at - c.start;
			if (t < 0 || t > c.duration) throw new Error(`${formatVideoSeconds(at)} is outside clip "${clip}" (${formatVideoSeconds(c.start)}–${formatVideoSeconds(videoClipEnd(c))}); pick a time inside it.`);
			return apply(videoFreezeFrameEdit(c, t, duration, ripple ?? true), 'Freeze frame', (r) => rampOut(r, clip));
		}
	};

	const removeRamp: AgentTool = {
		name: 'remove_video_speed_ramp',
		title: 'Remove a speed ramp',
		description: 'Puts a ramped clip back to normal speed from the moment its ramp started (one undo step), keeping its length unless "duration" is given. Returns the clip.',
		inputSchema: object({ clip: CLIP_ID, duration: LENGTH('New length in ms (default: unchanged).'), ripple: RIPPLE_RAMP }, ['clip']),
		annotations: { title: 'Remove a speed ramp', ...WRITE },
		handler: ({ clip, duration, ripple }) => {
			rampTarget(clip);
			return apply({ op: 'set_time_remap', clip, keys: null, ...(duration !== undefined ? { duration } : {}), ripple: ripple ?? true }, 'Remove speed ramp', (r) => rampOut(r, clip));
		}
	};

	const setTransition: AgentTool = {
		name: 'set_video_transition',
		title: 'Set a transition',
		description:
			'Sets (or with null removes) a built-in transition into a clip from the clip that ends where it starts on the same track: crossfade (a cross dissolve), dip to a colour, wipe, push, slide, iris, or luma-map (a reveal through a grey map: a preset such as noise-dissolve or radial-border-wipe, or your own map, edge softness and border colour). One undo step. Use set_video_effect_transition only for a transition effect from the effects provider. Every type but dip plays half before and half after the cut, so both clips need that much media past the cut; when they do not, the error says the longest that fits. Returns { clip, luma (for luma-map: the map with every default filled in) }.',
		inputSchema: object({ clip: { ...CLIP_ID, description: 'The incoming clip (the one after the cut).' }, transition: { anyOf: [TRANSITION, { type: 'null' }], description: 'The transition, or null to remove it.' } }, ['clip', 'transition']),
		annotations: { title: 'Set a transition', ...WRITE_IDEMPOTENT },
		handler: ({ clip, transition }) => {
			let t = transition;
			if (t) {
				const { preset, luma, ...rest } = t;
				if (t.type !== 'luma-map' && (preset !== undefined || luma !== undefined)) throw new Error(`"${preset !== undefined ? 'preset' : 'luma'}" is only for luma-map transitions; leave it out for a ${t.type}, or set type "luma-map".`);
				if (t.type === 'luma-map') {
					const base = preset ? VIDEO_LUMA_PRESETS[preset as VideoLumaPreset].luma : luma?.map ? { map: luma.map } : VIDEO_LUMA_PRESETS['noise-dissolve'].luma;
					// A different map kind than the preset's starts from that kind, keeping the preset's edge.
					const start = luma?.map && luma.map !== base.map ? videoLumaTransitionWith({ type: 'luma-map', duration: 1, luma: base }, { map: luma.map }).luma! : base;
					t = { ...rest, luma: { ...start, ...(luma ?? {}) } };
				} else t = rest;
			}
			return apply({ op: 'set_transition', clip, transition: t }, transition ? 'Set transition' : 'Remove transition', (r) => {
				const out = clipOut(r.project, clip);
				const stored = findVideoClip(r.project, clip)?.clip.transition;
				return { clip: out, ...(stored?.type === 'luma-map' ? { luma: resolveVideoLuma(stored.luma) } : {}) };
			});
		}
	};

	const listTransitionPresets: AgentTool = {
		name: 'list_video_transition_presets',
		title: 'List luma-map transition presets',
		description:
			'Lists the named looks set_video_transition takes as preset for a luma-map transition, with what each looks like and the map it sets, and the map kinds with the fields each takes. Read-only. Returns { presets: [{ preset, label, description, luma }], maps: [{ map, label, fields }], defaults }.',
		inputSchema: object({}),
		annotations: { title: 'List luma-map transition presets', ...READ },
		handler: () => ({
			presets: VIDEO_LUMA_PRESET_NAMES.map((preset) => ({ preset, label: VIDEO_LUMA_PRESETS[preset].label, description: VIDEO_LUMA_PRESETS[preset].description, luma: VIDEO_LUMA_PRESETS[preset].luma })),
			maps: VIDEO_LUMA_MAP_KINDS.map((map) => ({ map, label: VIDEO_LUMA_MAP_LABELS[map], fields: [...VIDEO_LUMA_MAP_FIELDS[map], 'invert', 'softness', 'borderWidth', 'borderSoftness', 'borderColor'] })),
			defaults: VIDEO_LUMA_DEFAULTS
		})
	};

	const slipClip: AgentTool = {
		name: 'slip_video_clip',
		title: 'Slip a clip',
		description:
			'Shows a different stretch of a video or audio clip\'s source without moving it on the timeline: its in and out points both move by delta (one undo step). Clamped to the media past either end, keeping what its transitions need. Returns the clip (with its new source range) and the delta applied.',
		inputSchema: object({ clip: CLIP_ID, delta: DELTA('How far to move the source (positive shows later media)') }, ['clip', 'delta']),
		annotations: { title: 'Slip a clip', ...WRITE },
		handler: ({ clip, delta }) => apply({ op: 'slip_clip', clip, delta }, 'Slip clip', (r) => ({ clip: clipOut(r.project, clip), delta: r.outcomes[0].delta }))
	};

	const rollEdit: AgentTool = {
		name: 'roll_video_edit',
		title: 'Roll a cut',
		description:
			'Moves the cut between two clips that meet on one track (one undo step): the left one\'s out point and the right one\'s in point move together, so nothing else moves and no gap opens. Clamped to each clip\'s media and at least a frame of each. Returns both clips, the new cut time and the delta applied.',
		inputSchema: object({ left: { ...CLIP_ID, description: 'The clip before the cut (from get_video_project).' }, right: { ...CLIP_ID, description: 'The clip after the cut, starting where "left" ends.' }, delta: DELTA('How far to move the cut') }, ['left', 'right', 'delta']),
		annotations: { title: 'Roll a cut', ...WRITE },
		handler: ({ left, right, delta }) =>
			apply({ op: 'roll_edit', left, right, delta }, 'Roll edit', (r) => {
				const after = clipOut(r.project, right)!;
				return { left: clipOut(r.project, left), right: after, cut: after.start, delta: r.outcomes[0].delta };
			})
	};

	const slideClip: AgentTool = {
		name: 'slide_video_clip',
		title: 'Slide a clip',
		description:
			'Moves a clip along its track keeping its content, trimming the clips either side so the stretch stays gapless (one undo step): the one before gets longer as the one after gets shorter, or the other way. Without a neighbour on one side it moves through the gap there. Clamped to the neighbours\' media and at least a frame of each. Returns the clip, its neighbours and the delta applied.',
		inputSchema: object({ clip: CLIP_ID, delta: DELTA('How far to move it') }, ['clip', 'delta']),
		annotations: { title: 'Slide a clip', ...WRITE },
		handler: ({ clip, delta }) =>
			apply({ op: 'slide_clip', clip, delta }, 'Slide clip', (r) => {
				const ids = r.outcomes[0].clips!;
				const i = ids.indexOf(clip);
				return { clip: clipOut(r.project, clip), ...(i > 0 ? { before: clipOut(r.project, ids[0]) } : {}), ...(i < ids.length - 1 ? { after: clipOut(r.project, ids[ids.length - 1]) } : {}), delta: r.outcomes[0].delta };
			})
	};

	const rangeArgs = object({ from: MS('Start of the range on the timeline'), to: MS('End of the range on the timeline (after "from")'), tracks: RANGE_TRACKS }, ['from', 'to']);
	const rangeOut = (o: VideoEditOutcome) => ({ removed: o.removed ?? [], trimmed: o.trimmed ?? [], created: o.created ?? [], ...(o.rippled ? { rippled: o.rippled } : {}) });

	const liftRange: AgentTool = {
		name: 'lift_video_range',
		title: 'Lift a range',
		description:
			'Empties a stretch of time on some or all tracks, leaving a gap (one undo step): clips inside are deleted, clips across an edge are trimmed to it, and a clip across both is cut in two. Returns the clips removed, trimmed and created (right-hand parts of cuts).',
		inputSchema: rangeArgs,
		annotations: { title: 'Lift a range', ...DESTRUCTIVE },
		handler: ({ from, to, tracks }) => apply({ op: 'lift_range', from, to, tracks }, 'Lift', (r) => rangeOut(r.outcomes[0]))
	};

	const extractRange: AgentTool = {
		name: 'extract_video_range',
		title: 'Extract a range',
		description:
			'Removes a stretch of time and closes it up (one undo step): like lift, then everything after it moves earlier by its length on those tracks and every sync-locked track. Refused, naming the clip, when a sync-locked track left out of "tracks" has something in the range. Returns the clips removed, trimmed and created and the tracks that moved.',
		inputSchema: rangeArgs,
		annotations: { title: 'Extract a range', ...DESTRUCTIVE },
		handler: ({ from, to, tracks }) => apply({ op: 'extract_range', from, to, tracks }, 'Extract', (r) => rangeOut(r.outcomes[0]))
	};

	const splitAt: AgentTool = {
		name: 'split_video_at',
		title: 'Cut across tracks',
		description:
			'Cuts every clip that runs across a time on some or all tracks (a razor through the timeline), as one undo step. Each left part keeps its id, fade in and transition; each right part gets a new id and the fade out. Refused when no clip runs across that time. Returns the pairs { left, right }.',
		inputSchema: object({ at: MS('Where to cut, on the timeline'), tracks: RANGE_TRACKS }, ['at']),
		annotations: { title: 'Cut across tracks', ...WRITE },
		handler: ({ at, tracks }) =>
			apply({ op: 'split_at', at, tracks }, 'Split', (r) => {
				const o = r.outcomes[0];
				return { cuts: o.clips!.map((left, i) => ({ left: clipOut(r.project, left), right: clipOut(r.project, o.created![i]) })) };
			})
	};

	const setKeyframes: AgentTool = {
		name: 'set_video_keyframes',
		title: 'Animate a clip property',
		description:
			'Animates one property of a clip with keyframes (one undo step), replacing any keys it had: opacity, volume, or the transform\'s x, y, scale and rotation. Times are clip time (ms from the clip\'s start), so a key at 0 is the clip\'s first frame; get_video_project gives each clip\'s duration. Plays in the preview, renders and the ffmpeg export. Returns the property\'s keys, sorted.',
		inputSchema: object({ clip: CLIP_ID, property: KEY_PROPERTY, keys: KEYS }, ['clip', 'property', 'keys']),
		annotations: { title: 'Animate a clip property', ...WRITE_IDEMPOTENT },
		handler: ({ clip, property, keys }) => apply({ op: 'set_keyframes', clip, property, keys }, `Keyframe ${property}`, (r) => ({ clip, property, ...keysOut(r.project, clip, property) }))
	};

	const removeKeyframes: AgentTool = {
		name: 'remove_video_keyframes',
		title: 'Stop animating a clip property',
		description:
			'Removes all of a property\'s keyframes (one undo step), leaving it at the value it had at the clip\'s start. Returns the remaining keys (none) and that value (null for the default).',
		inputSchema: object({ clip: CLIP_ID, property: KEY_PROPERTY }, ['clip', 'property']),
		annotations: { title: 'Stop animating a clip property', ...WRITE_IDEMPOTENT },
		handler: ({ clip, property }) => apply({ op: 'set_keyframes', clip, property, keys: null }, `Remove ${property} keyframes`, (r) => ({ clip, property, ...keysOut(r.project, clip, property) }))
	};

	const closeGaps: AgentTool = {
		name: 'close_video_gaps',
		title: 'Close gaps',
		description: 'Slides the clips on a track earlier so no gaps are left between them (from a time on, default the start), as one undo step. Returns the clips that moved.',
		inputSchema: object({ track: TRACK_ID, from: MS('Only close gaps after this time (default 0)') }, ['track']),
		annotations: { title: 'Close gaps', ...WRITE_IDEMPOTENT },
		handler: ({ track, from }) => apply({ op: 'close_gaps', track, from }, 'Close gaps', (r) => ({ moved: r.outcomes[0].clips }))
	};

	const addMarker: AgentTool = {
		name: 'add_video_marker',
		title: 'Add a marker',
		description: 'Adds a named marker at a time (one undo step), e.g. a beat or a note for review. Clip edges snap to markers. Returns its id.',
		inputSchema: object({ time: MS('Where it goes'), label: { type: 'string', description: 'What it marks.' }, color: COLOR('Marker colour'), id: { type: 'string', minLength: 1, description: 'Id (default "m1", "m2", …).' } }, ['time']),
		annotations: { title: 'Add a marker', ...WRITE },
		handler: (marker) => apply({ op: 'add_marker', marker: marker as any }, 'Add marker', (r) => ({ marker: r.outcomes[0].marker }))
	};

	const removeMarker: AgentTool = {
		name: 'remove_video_marker',
		title: 'Remove a marker',
		description: 'Removes a marker by id (one undo step). Returns the remaining markers.',
		inputSchema: object({ marker: { type: 'string', minLength: 1, description: 'Marker id from get_video_project.' } }, ['marker']),
		annotations: { title: 'Remove a marker', ...DESTRUCTIVE },
		handler: ({ marker }) => apply({ op: 'remove_marker', marker }, 'Remove marker', (r) => ({ markers: r.project.markers ?? [] }))
	};

	const EDIT_OP: JsonSchema = {
		type: 'object',
		description: `One edit: { "op": one of ${VIDEO_EDIT_OPS.filter((o) => o !== 'replace_project').join(', ')}, …its fields }. Fields match the single tools: add_clip { track, clip, mode, ripple }, move_clip { clip, start, track, mode }, trim_clip { clip, edge, to, ripple }, split_clip { clip, at, id }, delete_clips { clips, ripple }, update_clip { clip, set, remove }, set_transition { clip, transition }, set_keyframes { clip, property, keys (null removes) }, set_time_remap { clip, keys (clip ms → source ms after the in point; null removes), duration, ripple }, slip_clip { clip, delta }, roll_edit { left, right, delta }, slide_clip { clip, delta }, lift_range { from, to, tracks }, extract_range { from, to, tracks }, split_at { at, tracks }, close_gaps { track, from }, add_asset { asset }, update_asset { asset, set, remove }, remove_asset { asset }, add_track { track: { kind, id, … }, at }, update_track { track, set, remove }, remove_track { track }, move_track { track, to }, add_marker { marker: { time, label } }, update_marker { marker, set }, remove_marker { marker }, set_layout_range { range: a whole layout range { id, start, end, type, screen, camera, overlay, split, transition }; set_video_layout_range merges a patch instead }, remove_layout_range { range (its id) }, set_settings { name, width, height, fps, background, frame (a frame style, null removes it), motionBlur ({ amount, samples, shutterAngle }, null removes it) }; update_clip also takes motionBlur (a clip's amount 0–1, 0 off).`,
		properties: { op: { type: 'string', enum: VIDEO_EDIT_OPS.filter((o) => o !== 'replace_project'), description: 'Which edit.' } },
		required: ['op']
	};

	const editVideo: AgentTool = {
		name: 'edit_video',
		title: 'Make several edits at once',
		description:
			'Applies several edits in order as one undo step, all or nothing: if one fails nothing changes and the error names the op ("op 2 (trim_clip): …"). Use it for a rough cut (assets, then clips) or anything that only makes sense together. Returns each op\'s outcome (the clip, clips, track, asset or marker it made or changed), the length and issues. With dry_run it only reports them.',
		inputSchema: object({ ops: { type: 'array', items: EDIT_OP, minItems: 1, maxItems: 200, description: 'Edits, applied in order.' }, dry_run: { type: 'boolean', description: 'Check without applying (default false).' } }, ['ops']),
		annotations: { title: 'Make several edits at once', ...WRITE },
		handler: ({ ops, dry_run = false }) => {
			if (ops.some((o: { op: string }) => o.op === 'replace_project')) throw new Error('edit_video cannot replace the whole project; use the individual ops.');
			const result = controller.apply(ops as VideoEdit[], 'Edit video', { dryRun: dry_run });
			return outcome(result, result.ok ? { outcomes: result.outcomes, ...(dry_run ? { dry_run: true, hint: 'Nothing was applied; call again without dry_run to apply.' } : {}) } : {});
		}
	};

	const undo: AgentTool = {
		name: 'undo_video',
		title: 'Undo a video edit',
		description: 'Undoes the last edit. Returns whether something was undone and its label.',
		inputSchema: object({}),
		annotations: { title: 'Undo a video edit', ...WRITE },
		handler: () => {
			const label = controller.getState().undoLabel;
			const undone = controller.undo();
			return { undone, ...(undone ? { label } : {}) };
		}
	};

	const redo: AgentTool = {
		name: 'redo_video',
		title: 'Redo a video edit',
		description: 'Redoes the last undone edit. Returns whether something was redone and its label.',
		inputSchema: object({}),
		annotations: { title: 'Redo a video edit', ...WRITE },
		handler: () => {
			const label = controller.getState().redoLabel;
			const redone = controller.redo();
			return { redone, ...(redone ? { label } : {}) };
		}
	};

	/** The source stretch a level or silence query reads, and how to map its times back. */
	const soundRange = (args: { clip?: string; asset?: string; from?: number; to?: number }) => {
		const p = project();
		if ((args.clip === undefined) === (args.asset === undefined)) throw new Error('Pass either "clip" (a media clip, times on the timeline) or "asset" (times in the source), not both.');
		let asset: VideoAsset | undefined;
		let toSource = (t: number) => t;
		let toOut = (t: number) => t;
		let from: number;
		let to: number;
		if (args.clip !== undefined) {
			const found = findVideoClip(p, args.clip);
			if (!found) throw new Error(`There is no clip "${args.clip}"; get_video_project lists the clips.`);
			const c = found.clip;
			if (c.type === 'sequence') throw new Error(`Clip "${c.id}" is a compound clip; its sound is the mix of its sequence "${c.sequence}", so read the levels of the media in it (list_video_sequences lists its clips and assets).`);
			if (c.type !== 'media') throw new Error(`Clip "${c.id}" is a ${c.type} clip and has no sound; pass a media clip.`);
			asset = p.assets.find((a) => a.id === c.asset);
			const speed = c.speed ?? 1;
			toSource = (t: number) => (c.in ?? 0) + (t - c.start) * speed;
			toOut = (s: number) => c.start + (s - (c.in ?? 0)) / speed;
			from = Math.max(c.start, args.from ?? c.start);
			to = Math.min(videoClipEnd(c), args.to ?? videoClipEnd(c));
		} else {
			asset = p.assets.find((a) => a.id === args.asset);
			if (!asset) throw new Error(`There is no asset "${args.asset}"; the assets are ${p.assets.map((a) => `"${a.id}"`).join(', ') || 'none'}.`);
			from = args.from ?? 0;
			to = args.to ?? asset.duration ?? 0;
		}
		if (!asset) throw new Error(`Clip "${args.clip}" uses a missing asset.`);
		if (asset.kind === 'image' || asset.hasAudio === false) throw new Error(`Asset "${asset.id}" has no sound.`);
		if (!(to > from)) throw new Error(`The stretch to read is empty (${from}–${to} ms); "to" must be after "from"${args.clip !== undefined ? ' and both inside the clip' : asset.duration === undefined ? ', and the asset has no duration, so pass "to"' : ''}.`);
		return { asset, from, to, toSource, toOut };
	};
	const SOUND_TARGET = {
		clip: { ...CLIP_ID, description: 'A media clip: read the stretch of source it plays, with times on the timeline. Pass this or asset.' },
		asset: { ...ASSET_ID, description: 'A video or audio asset: read its source, with times in the source. Pass this or clip.' },
		from: MS('Start of the stretch (default: the clip\'s start, or 0 for an asset)'),
		to: MS('End of the stretch (default: the clip\'s end, or the asset\'s duration)')
	};
	const SOUND_ANNOTATIONS = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true } as const;

	const audioLevels: AgentTool = {
		name: 'get_video_audio_levels',
		title: 'Read sound levels',
		description:
			'Measures how loud the source sound is over a clip or an asset, without changing anything: the peak level in dBFS (0 = full scale, -100 = silence) for each of "buckets" equal stretches, plus the loudest peak. Levels are the recording as it is, before clip volume and fades. Use it to find where speech or a beat starts, or to judge whether a clip is too loud. The first call for an asset decodes its file, which can take a moment.',
		inputSchema: object({ ...SOUND_TARGET, buckets: { type: 'integer', minimum: 1, maximum: 500, description: 'How many equal stretches to measure (default 50).' } }),
		annotations: { title: 'Read sound levels', ...SOUND_ANNOTATIONS },
		handler: async (args) => {
			const r = soundRange(args);
			const peaks = await controller.audioPeaks.load(r.asset);
			const levels = videoAudioLevels(peaks, r.toSource(r.from), r.toSource(r.to), args.buckets ?? 50).map((l) => ({ start: round(r.toOut(l.start)), end: round(r.toOut(l.end)), peakDb: l.peakDb }));
			return { asset: r.asset.id, from: r.from, to: r.to, peakDb: Math.max(...levels.map((l) => l.peakDb)), levels };
		}
	};

	const findSilences: AgentTool = {
		name: 'find_video_silences',
		title: 'Find silences',
		description:
			'Lists the stretches of a clip or an asset whose source sound stays below a level for at least a minimum length, as { start, end } ms (timeline times for a clip, so they can go straight to extract_video_range or split_video_at; source times for an asset). Use it to cut pauses, dead air or the gaps between takes. The first call for an asset decodes its file.',
		inputSchema: object({
			...SOUND_TARGET,
			thresholdDb: { type: 'number', minimum: -100, maximum: 0, description: 'Quieter than this peak level counts as silence, in dBFS (default -40; -50 for a quiet room, -30 over background noise).' },
			minDuration: LENGTH('Shortest silence to report, in ms (default 300).')
		}),
		annotations: { title: 'Find silences', ...SOUND_ANNOTATIONS },
		handler: async (args) => {
			const r = soundRange(args);
			const peaks = await controller.audioPeaks.load(r.asset);
			const silences = findVideoAudioSilences(peaks, r.toSource(r.from), r.toSource(r.to), { thresholdDb: args.thresholdDb, minDuration: args.minDuration }).map((x) => ({ start: round(r.toOut(x.start)), end: round(r.toOut(x.end)) }));
			return { asset: r.asset.id, from: r.from, to: r.to, silences, total: round(silences.reduce((n, x) => n + x.end - x.start, 0)) };
		}
	};


	/** The pixels of the frame at `time`: the host's, or the preview's (seeking it there and back). */
	const pixelsAt = async (time: number): Promise<VideoPixels> => {
		if (options.framePixels) {
			const px = await options.framePixels(time);
			if (!px) throw new Error(`The host could not render the frame at ${Math.round(time)} ms; use render_video_frame to look at it instead.`);
			return px;
		}
		const feed = controller.previewPixels;
		if (!feed.attached) throw new Error('No preview is showing this project, so there are no pixels to measure. The host must show a <VideoPreview> for this editor (or pass framePixels to the tool provider); until then use get_video_frame and render_video_frame.');
		const state = controller.getState();
		if (Math.abs(time - state.time) < 0.5) return (await feed.next(state.time, options.framePixelsTimeout)).pixels;
		const { time: before, playing } = state;
		if (playing) controller.pause();
		controller.seek(time);
		try {
			return (await feed.next(controller.getState().time, options.framePixelsTimeout)).pixels;
		} finally {
			controller.seek(before);
			if (playing) controller.play();
		}
	};

	const getScopes: AgentTool = {
		name: 'get_video_scopes',
		title: 'Measure a frame with scopes',
		description:
			'Measures the rendered picture at a moment as colour scopes would, without changing the project: luma (0 = black, 1 = white) mean, median, min, max and 1st / 99th percentiles; the share of pixels crushed to black or blown to white (and per channel); saturation; the average colour (a cast shows as a tint); a coarse luma and RGB histogram; the luma spread of vertical strips left to right (a waveform); the main hue and strength on a vectorscope; and notes on what to fix. Use it before and after grading (update_video_clip grade, apply_video_grade_preset) to check exposure and colour. Needs the pixels the host draws: fails with a reason when no preview is showing.',
		inputSchema: object({
			time: MS('Time from the start to measure (default: the playhead). Another time is shown briefly and the playhead put back'),
			bins: { type: 'integer', minimum: 2, maximum: 64, description: 'Histogram steps, darkest first (default 16).' },
			columns: { type: 'integer', minimum: 1, maximum: 32, description: 'Waveform strips across the picture, left to right (default 8).' }
		}),
		annotations: { title: 'Measure a frame with scopes', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
		handler: async ({ time, bins, columns }) => {
			const p = project();
			const end = videoProjectDuration(p);
			const t = time ?? controller.getState().time;
			if (time !== undefined && time > end) throw new Error(`Time ${time} ms is past the end of the project (${end} ms).`);
			const pixels = await pixelsAt(t);
			return { time: t, timecode: formatVideoTimecode(t, p.fps), width: pixels.width, height: pixels.height, ...summarizeVideoScopes(pixels, { bins, columns }) };
		}
	};

	// -----------------------------------------------------------------------------------------
	// Adjustment clips, masks and skin-tone protection
	// -----------------------------------------------------------------------------------------

	const MASK_FIELDS: Record<string, JsonSchema> = {
		shape: { type: 'string', enum: [...VIDEO_MASK_SHAPES], description: 'rectangle (with corner_radius), ellipse, linear (a straight split: the side above the line at rotation 0 shows) or polygon (points).' },
		x: { type: 'number', description: 'Centre across the clip\'s picture, 0 (left edge) to 1 (right edge); default 0.5.' },
		y: { type: 'number', description: 'Centre down the clip\'s picture, 0 (top) to 1 (bottom); default 0.5.' },
		width: { type: 'number', minimum: 0, description: 'Width as a fraction of the picture\'s width (default 0.5). Unused by linear.' },
		height: { type: 'number', minimum: 0, description: 'Height as a fraction of the picture\'s height (default 0.5). Unused by linear.' },
		rotation: { type: 'number', description: 'Degrees clockwise (default 0).' },
		feather: { type: 'number', minimum: 0, description: 'Soft edge width in frame pixels (default 0 = hard edge).' },
		corner_radius: { type: 'number', minimum: 0, maximum: 1, description: 'For rectangle: corner rounding as a fraction of half the shorter side (default 0).' },
		inverted: { type: 'boolean', description: 'Show the outside of the shape instead of the inside (default false).' },
		points: { type: 'array', minItems: 3, maxItems: 200, items: object({ x: { type: 'number', description: 'Across the picture, 0–1.' }, y: { type: 'number', description: 'Down the picture, 0–1.' } }, ['x', 'y'], 'A corner of the polygon.'), description: 'For polygon (required): its corners in order, as fractions of the clip\'s picture.' }
	};

	const addAdjustment: AgentTool = {
		name: 'add_video_adjustment_clip',
		title: 'Add an adjustment clip',
		description:
			'Adds an adjustment clip to a video track (one undo step): it has no picture, but while it plays its grade (and any effects added later with apply_effect, and a mask from set_video_clip_mask) change the composite of the pictures in its scope: "underneath" (every video track below its own, the default), "all" (the whole frame) or "track" (only target_track). Put it on a track above what it should change, usually a new top track. Give the look as "grade" and/or "preset" (a named look at "amount"). Returns the clip (id, start, duration, end, scope).',
		inputSchema: object(
			{
				track: { ...TRACK_ID, description: 'A video track to put it on; tracks below it are "underneath".' },
				start: MS('Where it starts on the timeline (default: the end of the track)'),
				duration: LENGTH('How long it lasts, in ms (default 3000).'),
				scope: { type: 'string', enum: [...VIDEO_ADJUSTMENT_SCOPES], description: 'Which pictures it changes: underneath (default), all or track.' },
				target_track: { ...TRACK_ID, description: 'For scope "track" (required then): the track whose pictures it changes.' },
				grade: GRADE,
				preset: { type: 'string', enum: [...VIDEO_GRADE_PRESET_NAMES], description: 'A named look to start from (grade settings given override it).' },
				amount: { type: 'number', minimum: 0, maximum: 1, description: 'Strength of the preset, 0–1 (default 1).' },
				name: { type: 'string', minLength: 1, description: 'A label for the clip (e.g. "Night look").' },
				id: { type: 'string', minLength: 1, description: 'Your own id for the clip (default: a fresh one such as "c7").' },
				mode: MODE
			},
			['track']
		),
		annotations: { title: 'Add an adjustment clip', ...WRITE },
		handler: ({ track, start, duration, scope, target_track, grade, preset, amount, name, id, mode }) => {
			const t = project().tracks.find((x) => x.id === track);
			if (t && t.kind !== 'video') throw new Error(`Track "${track}" is an audio track; adjustment clips change pictures, so put it on a video track.`);
			if (scope === 'track' && !target_track) throw new Error('Scope "track" needs target_track: the id of the track whose pictures it changes.');
			if (target_track !== undefined && scope !== 'track') throw new Error('target_track is only for scope "track"; leave it out or set scope to "track".');
			const look = { ...(preset ? videoGradePreset(preset, amount ?? 1) : {}), ...(grade ?? {}) };
			const clip = { type: 'adjustment' as const, ...(id ? { id } : {}), ...(name ? { name } : {}), ...(start !== undefined ? { start } : {}), duration: duration ?? 3000, ...(scope ? { scope } : {}), ...(target_track ? { targetTrack: target_track } : {}), ...(Object.keys(look).length ? { grade: look } : {}) };
			return apply({ op: 'add_clip', track, clip, mode }, 'Add adjustment clip', (r) => ({ clip: clipOut(r.project, r.outcomes[0].clip!), ...placed(r.outcomes[0]), ...(Object.keys(look).length ? {} : { hint: 'It changes nothing yet: give it a grade (update_video_clip), effects (apply_effect) or a mask.' }) }));
		}
	};

	const maskTarget = (id: string) => {
		const at = findVideoClip(project(), id);
		if (!at) throw new Error(`There is no clip "${id}"; get_video_project lists the clips.`);
		if (at.track.kind !== 'video') throw new Error(`Clip "${id}" is on audio track "${at.track.id}"; masks cut pictures, so pass a clip on a video track.`);
		return at;
	};

	const setMask: AgentTool = {
		name: 'set_video_clip_mask',
		title: 'Mask a clip',
		description:
			'Cuts a clip\'s picture to a shape (one undo step): only the inside shows, or the outside when inverted, with a soft edge of "feather" pixels. Positions are fractions of the clip\'s placed picture, so the mask follows the clip\'s transform. On an adjustment clip it limits the adjustment to the shape (e.g. brighten a face). Replaces any mask the clip had. Returns the clip with its mask. ffmpeg exports need rendered frames for masks.',
		inputSchema: object({ clip: CLIP_ID, ...MASK_FIELDS }, ['clip', 'shape']),
		annotations: { title: 'Mask a clip', ...WRITE_IDEMPOTENT },
		handler: ({ clip, corner_radius, ...fields }) => {
			maskTarget(clip);
			if (fields.shape === 'polygon' && !fields.points) throw new Error('A polygon mask needs "points": at least 3 { x, y } corners as fractions of the picture.');
			if (fields.shape !== 'polygon' && fields.points) throw new Error('"points" is only for shape "polygon".');
			if (corner_radius !== undefined && fields.shape !== 'rectangle') throw new Error('"corner_radius" is only for shape "rectangle".');
			const mask = { ...fields, ...(corner_radius !== undefined ? { cornerRadius: corner_radius } : {}) };
			return apply({ op: 'update_clip', clip, set: { mask } }, 'Mask clip', (r) => ({ clip: clipOut(r.project, clip) }));
		}
	};

	const removeMask: AgentTool = {
		name: 'remove_video_clip_mask',
		title: 'Remove a clip\'s mask',
		description: 'Takes a clip\'s mask off, so its whole picture shows again (one undo step). Fails if it has none. Returns the clip.',
		inputSchema: object({ clip: CLIP_ID }, ['clip']),
		annotations: { title: 'Remove a clip\'s mask', ...DESTRUCTIVE },
		handler: ({ clip }) => {
			const at = maskTarget(clip);
			if (!at.clip.mask) throw new Error(`Clip "${clip}" has no mask.`);
			return apply({ op: 'update_clip', clip, remove: ['mask'] }, 'Remove mask', (r) => ({ clip: clipOut(r.project, clip) }));
		}
	};

	/** A clip on the project's tracks, for the retiming tools. */
	const retimeTarget = (id: string) => {
		const at = findVideoClip(project(), id);
		if (!at) {
			const nested = findVideoSequenceClip(project(), id);
			throw new Error(nested ? `Clip "${id}" is inside sequence "${nested.sequence.id}", and clips inside sequences cannot be edited yet.` : `There is no clip "${id}"; get_video_project lists the clips.`);
		}
		return at.clip;
	};
	const retimed = (clip: string) => (r: Extract<VideoEditResult, { ok: true }>) => ({ clip: clipOut(r.project, clip) });

	const setStretch: AgentTool = {
		name: 'set_video_clip_stretch',
		title: 'Protect a title\'s intro and outro from retiming',
		description:
			'Makes a title, provider effect (template), colour or adjustment clip elastic (one undo step): its first "intro" ms and last "outro" ms, at its current length, keep their pace whenever the clip is trimmed or extended, and only the middle of its keyframes (opacity, transform, effect values) and its effect\'s own time stretches or squeezes. Below intro + outro both ends play faster by the same factor (check_video_project warns: stretch-compressed). Its entrance and exit animations are already fixed-length. A clip that already has a stretch keeps what plays now. Media and compound clips are refused (retime them with speed or set_video_speed_ramp). Returns the clip with "elastic" (authored and played intro, middle, outro).',
		inputSchema: object({ clip: CLIP_ID, intro: MS('How much of the start to protect'), outro: MS('How much of the end to protect') }, ['clip', 'intro', 'outro']),
		annotations: { title: 'Protect a title\'s intro and outro from retiming', ...WRITE_IDEMPOTENT },
		handler: ({ clip, intro, outro }) => apply(videoClipStretchEdit(retimeTarget(clip), intro, outro), 'Set clip stretch', retimed(clip))
	};

	const clearStretch: AgentTool = {
		name: 'clear_video_clip_stretch',
		title: 'Stop a clip refitting to its length',
		description: 'Removes a clip\'s elastic stretch (one undo step): its keys are written as they play at its current length, so nothing moves now, and later trims keep keys on their timeline moments again. Fails when it has none. Returns the clip.',
		inputSchema: object({ clip: CLIP_ID }, ['clip']),
		annotations: { title: 'Stop a clip refitting to its length', ...DESTRUCTIVE },
		handler: ({ clip }) => apply(videoClipClearStretchEdit(retimeTarget(clip)), 'Clear clip stretch', retimed(clip))
	};

	const setExitTime: AgentTool = {
		name: 'set_video_clip_exit_time',
		title: 'Time a clip\'s exit by hand',
		description:
			'Starts a clip\'s exit animation (animateOut) at a hand-set moment, in ms from the clip\'s start (one undo step), instead of pinning it to the out point. Trimming the end leaves it there; trimming the start moves it with the clip\'s keys so it stays on its moment. It is held after the entrance and so it ends by the clip\'s end (check_video_project notes exit-time-clamped). Fails without an exit or past the clip\'s end. Returns the clip with "exit" { start, end, pinned: false }.',
		inputSchema: object({ clip: CLIP_ID, at: MS('When the exit starts, from the clip\'s start') }, ['clip', 'at']),
		annotations: { title: 'Time a clip\'s exit by hand', ...WRITE_IDEMPOTENT },
		handler: ({ clip, at }) => apply(videoClipExitTimeEdit(retimeTarget(clip), at), 'Set exit time', retimed(clip))
	};

	const clearExitTime: AgentTool = {
		name: 'clear_video_clip_exit_time',
		title: 'Pin a clip\'s exit to its out point',
		description: 'Removes a hand-set exit time (one undo step), so the exit ends at the clip\'s out point again on every trim or extension (the default). Fails when it is already pinned or there is no exit. Returns the clip with "exit" { start, end, pinned: true }.',
		inputSchema: object({ clip: CLIP_ID }, ['clip']),
		annotations: { title: 'Pin a clip\'s exit to its out point', ...WRITE_IDEMPOTENT },
		handler: ({ clip }) => apply(videoClipClearExitTimeEdit(retimeTarget(clip)), 'Pin exit to out point', retimed(clip))
	};

	const setSkin: AgentTool = {
		name: 'set_video_skin_protection',
		title: 'Protect skin tones from a LUT',
		description:
			'Holds a LUT back on skin tones for clips that already have one (one undo step): at "amount" 1 skin keeps its colour while the rest of the picture takes the full look; 0 turns the protection off. Skin is found by colour, so warm orange or beige objects are protected too. Fails for clips without a LUT (add one with set_video_lut first). Returns each clip\'s LUT setting.',
		inputSchema: object({ clips: { type: 'array', items: CLIP_ID, minItems: 1, uniqueItems: true, description: 'Clips with a LUT.' }, amount: { ...SKIN, description: 'How much of the LUT to hold back on skin, 0 (off) to 1 (all of it).' } }, ['clips', 'amount']),
		annotations: { title: 'Protect skin tones from a LUT', ...WRITE_IDEMPOTENT },
		handler: ({ clips, amount }) => {
			gradeTargets(clips);
			const edits: VideoEdit[] = [];
			for (const id of clips as string[]) {
				const clip = findVideoClip(project(), id)!.clip;
				const lut = clip.grade?.lut;
				if (!lut) throw new Error(`Clip "${id}" has no LUT to protect skin from; add one with set_video_lut first.`);
				const { preserveSkinTones: _p, ...rest } = lut;
				edits.push({ op: 'update_clip', clip: id, set: { grade: { ...clip.grade, lut: amount > 0 ? { ...rest, preserveSkinTones: amount } : rest } } });
			}
			return apply(edits, amount > 0 ? 'Protect skin tones' : 'Stop protecting skin tones', (r) => ({ clips: clips.map((id: string) => ({ id, lut: findVideoClip(r.project, id)?.clip.grade?.lut ?? null })) }));
		}
	};

	// -----------------------------------------------------------------------------------------
	// Edit plans: propose, review, apply
	// -----------------------------------------------------------------------------------------

	const planOut = (plan: VideoEditPlan) => ({
		id: plan.id,
		title: plan.title,
		...(plan.description ? { description: plan.description } : {}),
		...(plan.source ? { source: plan.source } : {}),
		summary: { ...plan.summary, newIssues: issueSummary(plan.summary.newIssues) },
		...(plan.ranges ? { ranges: plan.ranges.map((r) => ({ ...r, from: round(r.from), to: round(r.to) })) } : {}),
		edits: plan.edits.length,
		stale: controller.isPlanStale(plan.id),
		text: describeVideoEditPlan(plan)
	});
	const PLAN_ID = { type: 'string', minLength: 1, description: 'A plan id from plan_video_edits, a plan_* tool or list_video_edit_plans (e.g. "plan1").' } as const;

	const planEdits: AgentTool = {
		name: 'plan_video_edits',
		title: 'Propose edits for review',
		description:
			'Works out a batch of edits without applying them and keeps it as a plan for review: the project does not change. The plan says what it would do (length before and after, clips added, removed and changed, problems it would add) and shows in the editor for the user to accept or discard. Use it for anything the user should see before it happens (a rough cut, a cleanup, a re-time). Fails, keeping nothing, if the edits do not apply. Apply it with apply_video_edit_plan. Returns the plan.',
		inputSchema: object(
			{
				title: { type: 'string', minLength: 1, maxLength: 120, description: 'What the plan does, shown to the user and used as the undo label (e.g. "Tighten the intro").' },
				description: { type: 'string', maxLength: 2000, description: 'Why, and anything the reviewer should check.' },
				ops: { type: 'array', items: EDIT_OP, minItems: 1, maxItems: 500, description: 'The edits, in order, as for edit_video.' },
				ranges: { type: 'array', maxItems: 500, items: object({ from: MS('Start, on the timeline'), to: MS('End, on the timeline'), text: { type: 'string', description: 'What is said there.' }, reason: { type: 'string', description: 'Why it is in the plan (e.g. "filler").' } }, ['from', 'to'], 'A stretch the plan cuts or changes.'), description: 'The stretches it cuts or changes, for the review view (optional).' }
			},
			['title', 'ops']
		),
		annotations: { title: 'Propose edits for review', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
		handler: ({ title, description, ops, ranges }) => {
			if (ops.some((o: { op: string }) => o.op === 'replace_project')) throw new Error('A plan cannot replace the whole project; use the individual ops.');
			const r = controller.proposePlan({ title, description, edits: ops as VideoEdit[], ranges, source: 'agent' });
			if (!r.ok) throw new Error(r.error);
			return { plan: planOut(r.plan), hint: `Nothing changed yet. Ask the user to review it, then call apply_video_edit_plan with plan "${r.plan.id}" (or discard_video_edit_plan).` };
		}
	};

	const listPlans: AgentTool = {
		name: 'list_video_edit_plans',
		title: 'List proposed edit plans',
		description: 'Lists the plans waiting for review, oldest first: id, title, summary (length change, clips added, removed and changed, new problems), the stretches they cut, and whether the project changed since each was made (stale: it is checked again when applied).',
		inputSchema: object({}),
		annotations: { title: 'List proposed edit plans', ...READ },
		handler: () => ({ plans: controller.getState().plans.map(planOut) })
	};

	const applyPlan: AgentTool = {
		name: 'apply_video_edit_plan',
		title: 'Apply an edit plan',
		description:
			'Applies a proposed plan as one undo step (labelled with its title) and closes it. A plan made before the project changed is checked again first and refused, changing nothing, if its edits no longer apply. Returns what it did (each op\'s outcome), the new length and issues, and whether it was stale.',
		inputSchema: object({ plan: PLAN_ID }, ['plan']),
		annotations: { title: 'Apply an edit plan', ...DESTRUCTIVE },
		handler: ({ plan }) => {
			const r = controller.applyPlan(plan);
			if (!r.ok) throw new Error(r.error);
			return { plan: r.plan.id, title: r.plan.title, stale: r.stale, outcomes: r.outcomes, duration: videoProjectDuration(r.project), issues: issueSummary(r.issues) };
		}
	};

	const discardPlan: AgentTool = {
		name: 'discard_video_edit_plan',
		title: 'Discard an edit plan',
		description: 'Closes a proposed plan without applying it; the project is unchanged. Returns the plans still open.',
		inputSchema: object({ plan: PLAN_ID }, ['plan']),
		annotations: { title: 'Discard an edit plan', readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
		handler: ({ plan }) => {
			if (!controller.discardPlan(plan)) throw new Error(`There is no open plan "${plan}"; the open plans are ${controller.getState().plans.map((p) => `"${p.id}"`).join(', ') || 'none'}.`);
			return { discarded: plan, open: controller.getState().plans.map((p) => p.id) };
		}
	};

	const POINT = (what: string) => object({ x: { type: 'number', description: 'Pixels from the source picture\'s left edge.' }, y: { type: 'number', description: 'Pixels from the source picture\'s top edge.' } }, ['x', 'y'], what);
	const planAutoZooms: AgentTool = {
		name: 'plan_video_auto_zooms',
		title: 'Propose zooms on clicks',
		description:
			'Proposes automatic zooms for a screen recording clip from its asset\'s click events, as one plan for review: nothing changes until apply_video_edit_plan, which applies it as one undo step. Each click (mapped through the clip\'s trim, speed and ramp) gets a window from leadInMs before it to holdMs after; windows closer than mergeGapMs merge into one zoom that pans between its clicks; clicks too near the clip\'s end to hold and ease out are skipped. Each zoom springs in to "zoom"× centred on the click (or, with follow, on the spring-smoothed pointer path), holds, and eases back out, kept inside the picture so it never shows past the edge. Written as the clip\'s scale, x and y keyframes; a clip that already keys them (or has a camera move) is refused. Returns the plan (id, title, summary), the zooms ({ id, start, zoomedAt, holdUntil, end (timeline ms), zoom, target (source px), follow, clicks }), skipped clicks and notes. To review: call again with "overrides" (by zoom id) to drop a zoom, change its level or centre it on another point, then discard the old plan.',
		inputSchema: object(
			{
				clip: { ...CLIP_ID, description: 'The media clip playing the screen recording (its asset must have input events: set_video_asset_events).' },
				zoom: { type: 'number', minimum: 1, maximum: 4, description: 'Zoom level, 1-4 (default 2; 1.5 for a gentle push, 2.5-3 for small UI).' },
				leadInMs: { type: 'number', minimum: 0, maximum: 5000, description: 'How long the zoom takes to arrive before each click, ms (default 600); the zoom out takes as long.' },
				holdMs: { type: 'number', minimum: 0, maximum: 30000, description: 'How long the zoom holds after the last click of its window, ms (default 1500).' },
				mergeGapMs: { type: 'number', minimum: 0, maximum: 30000, description: 'Windows closer than this merge into one zoom that pans between their clicks, ms (default 1000). Raise it to stay zoomed through a busy stretch.' },
				follow: { type: 'boolean', description: 'Follow the pointer, spring-smoothed, while zoomed in, instead of holding on the click (default false). Good for drags and typing that moves the caret.' },
				spring: { type: 'string', enum: [...VIDEO_SPRING_PRESETS], description: 'The spring the zoom in plays: gentle (default), quick, bouncy (overshoots further in, then settles) or slow. Pans and zoom outs always use an over-damped spring so the framing never passes the edge.' },
				buttons: { type: 'array', items: { type: 'integer', minimum: 0, maximum: 2 }, minItems: 1, uniqueItems: true, description: 'Only clicks of these buttons: 0 main, 1 middle, 2 secondary (default all).' },
				overrides: {
					type: 'array',
					maxItems: 200,
					items: object(
						{
							id: { type: 'string', minLength: 1, description: 'A zoom id from an earlier call (e.g. "zoom2"); the ids stay the same while clip and options are unchanged.' },
							enabled: { type: 'boolean', description: 'false leaves this zoom out (default true).' },
							zoom: { type: 'number', minimum: 1, maximum: 4, description: 'This zoom\'s own level, 1-4.' },
							target: POINT('Centre this zoom here instead of on the click (source pixels); the centre then stays put.')
						},
						['id'],
						'A change to one proposed zoom.'
					),
					description: 'Per-zoom changes after review: drop a zoom, give it its own level, or a manual target point.'
				},
				title: { type: 'string', minLength: 1, maxLength: 120, description: 'The plan\'s title and undo label (default "Zoom in on N clicks").' }
			},
			['clip']
		),
		annotations: { title: 'Propose zooms on clicks', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
		handler: (args) => {
			const r = planVideoAutoZooms(project(), args.clip, { zoom: args.zoom, leadInMs: args.leadInMs, holdMs: args.holdMs, mergeGapMs: args.mergeGapMs, follow: args.follow, spring: args.spring, buttons: args.buttons, overrides: args.overrides });
			if (!r.ok) throw new Error(r.error);
			const proposed = controller.proposePlan({ ...r.input, ...(args.title ? { title: args.title } : {}) });
			if (!proposed.ok) throw new Error(proposed.error);
			const off = new Set(r.excluded);
			const zoomOut = (z: VideoAutoZoom) => ({ ...z, start: round(z.start), zoomedAt: round(z.zoomedAt), holdUntil: round(z.holdUntil), end: round(z.end), clicks: z.clicks.map((c) => ({ ...c, time: round(c.time) })), ...(off.has(z.id) ? { enabled: false } : {}) });
			return {
				plan: planOut(proposed.plan),
				zooms: r.zooms.map(zoomOut),
				...(r.skipped.length ? { skipped: r.skipped.map((s) => ({ ...s, time: round(s.time) })) } : {}),
				...(r.notes.length ? { notes: r.notes } : {}),
				hint: `Nothing changed yet. Show the user the zooms, then call apply_video_edit_plan with plan "${proposed.plan.id}" (or discard_video_edit_plan and plan again with overrides).`
			};
		}
	};

	const planSpeedUps: AgentTool = {
		name: 'plan_video_speed_ups',
		title: 'Propose speed-ups for dead time',
		description:
			'Proposes speeding up the dead time of a video or audio clip instead of cutting it, as one plan for review: nothing changes until apply_video_edit_plan, which applies it as one undo step. "source" picks what counts as dead time: "silence" (the sound stays below thresholdDb), "pauses" (gaps between transcript words), "typing" (bursts of key presses closer than gapMs, at least minKeysPerSecond) or "idle-pointer" (no clicks, keys or pointer moves). Ranges are found in the clip\'s source, shrunk by keepMs at each end so the action stays at normal speed, and played at "factor"× the clip\'s speed through a speed ramp that glides in and out over rampMs; with muteAbove the sound dips out wherever it plays faster than that. Refused when the clip keys its transform, opacity or volume (keys are in clip time and would drift: speed up before zooming), or has a speed ramp unless replaceRamp is true. Returns the plan (id, title, summary with the project\'s durationDelta), the ranges ({ id, from, to (timeline ms now), sourceFrom, sourceTo (source ms), speed, saved (ms), reason, applied }), the clip\'s durationBefore, durationAfter and saved, what is muted, and notes. To review: call again with "include" (range ids) to keep only some, then discard the old plan.',
		inputSchema: object(
			{
				clip: { ...CLIP_ID, description: 'The video or audio clip to speed up (get_video_project lists clips).' },
				source: {
					anyOf: [
						{ type: 'string', enum: [...VIDEO_SPEED_UP_SOURCES] },
						{ type: 'array', items: { type: 'string', enum: [...VIDEO_SPEED_UP_SOURCES] }, minItems: 1, uniqueItems: true }
					],
					description: 'What counts as dead time: "silence" (measured sound), "pauses" (between transcript words; needs a transcript), "typing" (key bursts; needs input events with keys) or "idle-pointer" (no input; needs input events). A list (e.g. ["typing", "idle-pointer"]) puts all their ranges in one ramp, each at its own default factor; a source without its data is then skipped with a note.'
				},
				factor: { type: 'number', exclusiveMinimum: 1, maximum: 20, description: 'How many times faster than the clip\'s speed the stretches play, above 1 (default 4 for silence and pauses, 3 for typing, 6 for idle-pointer). 2-3 keeps typing readable; 6-8 for waiting.' },
				minMs: { type: 'number', minimum: 0, maximum: 600000, description: 'Shortest stretch to speed up, source ms (default 1000 for silence and pauses, 1500 for typing, 2000 for idle-pointer).' },
				gapMs: { type: 'number', minimum: 0, maximum: 60000, description: 'Typing only: key presses closer than this are one burst, ms (default 1000).' },
				keepMs: { type: 'number', minimum: 0, maximum: 10000, description: 'Normal-speed margin kept at each end of a stretch (not at the clip\'s own ends), source ms (default 200 silence, 150 pauses, 0 typing, 300 idle-pointer).' },
				rampMs: { type: 'number', minimum: 0, maximum: 5000, description: 'How long each glide into and out of a fast stretch takes, timeline ms (default 300; 0 jumps).' },
				thresholdDb: { type: 'number', minimum: -100, maximum: 0, description: 'Silence only: quieter than this peak level counts as silence, dBFS (default -40).' },
				minKeysPerSecond: { type: 'number', minimum: 0, maximum: 50, description: 'Typing only: least key presses per second a burst needs (default 2).' },
				stillPx: { type: 'number', minimum: 0, maximum: 1000, description: 'Idle-pointer only: pointer moves shorter than this, source pixels, do not count as activity (default 4).' },
				muteAbove: { type: 'number', exclusiveMinimum: 0, maximum: 20, description: 'Mute the clip\'s sound wherever it plays faster than this speed, × normal (default: never mute). 2 is a good value for screen recordings with room noise.' },
				include: { type: 'array', items: { type: 'string', minLength: 1 }, minItems: 1, maxItems: 500, uniqueItems: true, description: 'Only speed up these ranges, by id from an earlier call (e.g. ["speed1", "speed3"]; default all found). Ids are stable while clip, source and options are unchanged.' },
				replaceRamp: { type: 'boolean', description: 'Rebuild the clip\'s existing speed ramp instead of refusing (default false): it then plays the source its ramp covers at normal speed with only the included stretches fast. Ranges already fast in it are marked applied, so include them again to keep them.' },
				ripple: { type: 'boolean', description: 'Move later material on sync-locked tracks up by the time saved (default true); false leaves a gap after the clip.' },
				title: { type: 'string', minLength: 1, maxLength: 120, description: 'The plan\'s title and undo label (default "Speed up N idle stretches" and so on).' }
			},
			['clip', 'source']
		),
		annotations: { title: 'Propose speed-ups for dead time', readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
		handler: async (args) => {
			let peaks: VideoAudioPeaks | undefined;
			if (args.source === 'silence') {
				const c = findVideoClip(project(), args.clip)?.clip;
				const asset = c?.type === 'media' ? project().assets.find((a) => a.id === c.asset) : undefined;
				if (asset && asset.kind !== 'image' && asset.hasAudio !== false) peaks = await controller.audioPeaks.load(asset);
			}
			const r = planVideoSpeedUps(project(), args.clip, { source: args.source, factor: args.factor, minMs: args.minMs, gapMs: args.gapMs, keepMs: args.keepMs, rampMs: args.rampMs, thresholdDb: args.thresholdDb, minKeysPerSecond: args.minKeysPerSecond, stillPx: args.stillPx, muteAbove: args.muteAbove, include: args.include, replaceRamp: args.replaceRamp, ripple: args.ripple, peaks });
			if (!r.ok) throw new Error(r.error);
			const proposed = controller.proposePlan({ ...r.input, ...(args.title ? { title: args.title } : {}) });
			if (!proposed.ok) throw new Error(proposed.error);
			const used = new Set(r.applied.map((x) => x.id));
			return {
				plan: planOut(proposed.plan),
				ranges: r.ranges.map((x) => ({ ...x, from: round(x.from), to: round(x.to), sourceFrom: round(x.sourceFrom), sourceTo: round(x.sourceTo), saved: round(x.saved), ...(used.has(x.id) ? {} : { included: false }) })),
				clip: { id: args.clip, durationBefore: round(r.clipDurationBefore), durationAfter: round(r.clipDurationAfter), saved: round(r.saved) },
				...(r.muted ? { muted: { above: r.muted.above, keys: r.muted.keys.length } } : {}),
				...(r.notes.length ? { notes: r.notes } : {}),
				hint: `Nothing changed yet. Show the user the ranges, then call apply_video_edit_plan with plan "${proposed.plan.id}" (or discard_video_edit_plan and plan again with include).`
			};
		}
	};

	const nullable = (schema: JsonSchema, description: string): JsonSchema => ({ anyOf: [schema, { type: 'null' }], description });
	const CURSOR_SMOOTHING = { type: 'string', enum: [...VIDEO_CURSOR_SMOOTHINGS] } as const;
	const L = VIDEO_CURSOR_LIMITS;
	const setCursorStyle: AgentTool = {
		name: 'set_video_cursor_style',
		title: 'Style the drawn cursor',
		description:
			'Draws a cursor over a screen recording clip from its asset\'s pointer events, or changes how it looks (one undo step). The drawn cursor is smoothed, sized and shows clicks; it is pinned to the raw pointer through every press, so clicks land exactly where they happened. The recorded cursor baked into the video cannot be removed: it still shows underneath. Fields given are merged into the clip\'s current cursor style (a clip without one gets every default first); null removes a field (back to its default); clear: true removes the cursor layer. Drawn in the preview, SVG frames and frame-by-frame renders; the plain ffmpeg export leaves it out with a note. Returns { clip, cursor (the stored style, or null), resolved (every field with its default) }. Check the motion with preview_video_cursor_path.',
		inputSchema: object(
			{
				clip: { ...CLIP_ID, description: 'The media clip playing the screen recording (its asset needs pointer events: set_video_asset_events).' },
				smoothing: nullable(CURSOR_SMOOTHING, 'How much the path is smoothed by a spring: none (raw), light, medium (default) or smooth (glides most). null returns to medium.'),
				smoothingRanges: nullable(
					{
						type: 'array',
						maxItems: 200,
						items: object(
							{
								from: { type: 'number', minimum: 0, description: 'Start, source ms (preview_video_cursor_path gives the source time "t" of each sample).' },
								to: { type: 'number', minimum: 0, description: 'End, source ms (after from).' },
								smoothing: { ...CURSOR_SMOOTHING, description: 'Smoothing over this stretch.' }
							},
							['from', 'to', 'smoothing'],
							'Other smoothing over a stretch of the source.'
						)
					},
					'Per-range overrides, replacing any already set (a later range wins where they overlap): e.g. none while drawing or dragging precisely, smooth through long moves. null removes them.'
				),
				shake: nullable({ type: 'number', minimum: L.shake.min, maximum: L.shake.max }, `Ignore moves shorter than this from where the cursor rests, source px, ${L.shake.min}-${L.shake.max} (default 0: off; 3-6 removes hand tremor). null turns it off.`),
				size: nullable({ type: 'number', minimum: L.size.min, maximum: L.size.max }, `Size, × the sprite's natural size (about 26 source px tall), ${L.size.min}-${L.size.max} (default 1; 1.5-2 reads well on a 1080p recording). It grows with zooms. null returns to 1.`),
				sprite: nullable({ type: 'string', enum: [...VIDEO_CURSOR_SPRITES] }, 'The cursor picture, drawn as vector paths (sharp at any size): arrow (black with a white edge, default), arrow-light (white with a black edge) or touch (a translucent dot, for mobile-style demos). null returns to arrow.'),
				idleHideMs: nullable({ type: 'number', minimum: L.idleHideMs.min, maximum: L.idleHideMs.max }, 'Fade the cursor out once the pointer has been still this long, source ms (default 0: never; 1500-3000 is usual); it fades back in when the pointer moves. null turns it off.'),
				loopMs: nullable({ type: 'number', minimum: L.loopMs.min, maximum: L.loopMs.max }, 'Glide back to where the cursor was at the clip\'s start over this many ms before the clip ends, so a looping clip is seamless (default 0: off; 500-800 is usual). null turns it off.'),
				click: nullable(
					object({ effect: { type: 'string', enum: [...VIDEO_CURSOR_CLICK_EFFECTS], description: 'none, ripple (a ring spreading out, default) or circle (a filled circle that fades).' }, color: COLOR('Effect colour (default "#3b82f6")') }, [], 'What a click shows.'),
					'What a click shows for 450 ms: { effect, color }, merged into the current one. null returns to a blue ripple.'
				),
				tilt: nullable({ type: 'number', minimum: L.tilt.min, maximum: L.tilt.max }, `Lean the cursor with its horizontal speed, up to this many degrees, ${L.tilt.min}-${L.tilt.max} (default 0: upright; 10-15 feels lively). null turns it off.`),
				clear: { type: 'boolean', description: 'Remove the cursor layer from the clip (give nothing else with it).' }
			},
			['clip']
		),
		annotations: { title: 'Style the drawn cursor', ...WRITE_IDEMPOTENT },
		handler: (args) => {
			const { clip: id, clear, ...patch } = args as Record<string, unknown> & { clip: string; clear?: boolean };
			const { clip } = videoCursorTarget(project(), id);
			const fields = Object.keys(patch).filter((k) => patch[k] !== undefined);
			const out = (p: VideoProject) => {
				const c = clipOut(p, id) as { cursor?: VideoCursorStyle } | null;
				return { clip: id, cursor: c?.cursor ?? null, resolved: c?.cursor ? resolveVideoCursorStyle(c.cursor) : null };
			};
			if (clear) {
				if (fields.length) throw new Error('"clear" removes the whole cursor layer; give it alone, or leave it out to change parts of the style.');
				if (!clip.cursor) throw new Error(`Clip "${id}" has no cursor layer to clear.`);
				return apply({ op: 'update_clip', clip: id, remove: ['cursor'] }, 'Remove cursor', (r) => out(r.project));
			}
			if (!fields.length && clip.cursor) throw new Error(`Clip "${id}" already has a cursor layer; give the fields to change (smoothing, size, sprite, click...), or clear: true to remove it.`);
			const cursor = mergeVideoCursorStyle(clip.cursor, patch);
			return apply({ op: 'update_clip', clip: id, set: { cursor } }, clip.cursor ? 'Style cursor' : 'Add cursor', (r) => out(r.project));
		}
	};

	const previewCursorPath: AgentTool = {
		name: 'preview_video_cursor_path',
		title: 'Preview the drawn cursor\'s path',
		description:
			'Samples a clip\'s drawn cursor between two timeline times, through its trim, speed and ramp, without changing anything. Uses the clip\'s cursor style, or the defaults when it has none yet (to preview before set_video_cursor_style). Returns { clip, asset, style (resolved), samples: [{ time (timeline ms), t (source ms), x, y (drawn, source px), rawX, rawY (the recorded pointer), opacity, visible, rotation (tilt degrees), clicks (effects playing: { time, x, y, effect, color, progress 0-1 }) }], clicks: [{ time, x, y, drawnX, drawnY }] (each press in the range and where the drawn cursor is then: they match) }. Compare x, y with rawX, rawY to judge the smoothing; samples\' "t" gives source times for smoothingRanges.',
		inputSchema: object(
			{
				clip: { ...CLIP_ID, description: 'The media clip playing the screen recording (its asset needs pointer events).' },
				from: MS('Start of the range on the timeline (default the clip\'s start)'),
				to: MS('End of the range on the timeline (default the clip\'s end)'),
				step: { type: 'number', minimum: 1, maximum: 60000, description: 'Time between samples, ms (default 100). At most 2000 samples.' }
			},
			['clip']
		),
		annotations: { title: 'Preview the drawn cursor\'s path', ...READ },
		handler: (args) => videoClipCursorPath(project(), args.clip, { from: args.from, to: args.to, step: args.step })
	};

	const K = VIDEO_KEYSTROKE_LIMITS;
	const KEYSTROKE_STYLE: Record<string, JsonSchema> = {
		fontSize: nullable({ type: 'number', minimum: K.fontSize.min, maximum: K.fontSize.max }, `Text size, px, ${K.fontSize.min}-${K.fontSize.max} (default 44; 36-56 reads well at 1080p). null returns to the default.`),
		anchor: nullable({ type: 'string', enum: [...VIDEO_TEXT_ANCHORS] }, 'Where the combos show: center, top, bottom (default), left, right or a corner such as bottom-right. Keep them clear of what the viewer must read. null returns to bottom.'),
		margin: nullable({ type: 'number', minimum: K.margin.min, maximum: K.margin.max }, 'Space between the overlay\'s box and the frame\'s edges, px (default 64). null returns to the default.'),
		fadeIn: nullable({ type: 'number', minimum: K.fadeIn.min, maximum: K.fadeIn.max }, 'Fade in, ms (default 120). Applied when overlays are generated; none where one combo hands straight over to the next. null returns to the default.'),
		fadeOut: nullable({ type: 'number', minimum: K.fadeOut.min, maximum: K.fadeOut.max }, 'Fade out, ms (default 200). Applied when overlays are generated. null returns to the default.'),
		color: nullable(COLOR('Text colour (default "#ffffff")'), 'Text colour. null returns to white.'),
		background: nullable(COLOR('Box behind the text (default "rgba(15,23,42,0.85)", a dark slate)'), 'The box behind each combo. null returns to the default.'),
		fontFamily: nullable({ type: 'string', minLength: 1 }, 'CSS font family (default "system-ui, sans-serif"; the symbols ⌘⇧⌥⌃ need a font that has them). null returns to the default.'),
		showLetters: nullable({ type: 'boolean' }, 'Also show plain typing: letters, digits, space, backspace, with or without shift (default false: only shortcuts and special keys such as Enter, Esc, Tab and arrows). Takes effect when overlays are generated. null returns to false.'),
		hidden: nullable({ type: 'array', maxItems: 200, items: { type: 'string', minLength: 1, description: 'A combo: "Meta+V", "cmd+shift+p", "Ctrl-Alt-Del" or "⌘⇧P".' } }, 'Combos never shown, e.g. a password manager\'s shortcut or "Meta+V" while pasting secrets (default none). Replaces the list. Takes effect when overlays are generated. null clears it.'),
		mergeMs: nullable({ type: 'number', minimum: K.mergeMs.min, maximum: K.mergeMs.max }, 'Presses of the same combo closer than this merge into one overlay with a count ("⌘Z ×3"), ms (default 700). Takes effect when overlays are generated. null returns to the default.'),
		holdMs: nullable({ type: 'number', minimum: K.holdMs.min, maximum: K.holdMs.max }, 'How long an overlay stays after its last press, ms (default 1200); the next combo replaces it sooner. Takes effect when overlays are generated. null returns to the default.')
	};
	const overlayOut = (o: VideoKeystrokeOverlay, id?: string) => ({ ...(id ? { id } : {}), text: o.text, combo: o.combo, count: o.count, start: round(o.start), end: round(o.end) });

	const generateKeystrokes: AgentTool = {
		name: 'generate_video_keystroke_overlays',
		title: 'Show the keys pressed',
		description:
			'Turns the key presses of a screen recording clip (its asset\'s key events, mapped through the clip\'s trim, speed and ramp) into keystroke overlays: one title clip per combo, such as "⌘⇧P" or "⌘Z ×3", on the keystroke track (a video track at the top named "Keystrokes", made the first time, which keeps the style). Modifiers are grouped into combos, plain typing is left out unless showLetters, hidden combos are dropped and quick repeats merge with a count. Regenerating replaces the overlays made earlier over this clip and leaves every other clip alone; it is refused if another clip is in the way on the keystroke track. Style fields given are merged into the track\'s style first (null removes one). One undo step. With dryRun: true nothing changes and the overlays are only returned. Returns { clip, track, newTrack, overlays: [{ id, text, combo, count, start, end }] (timeline ms), removed (earlier overlay ids), skipped: { typing, hidden, modifiers }, style }. Restyle them later with set_video_keystroke_style.',
		inputSchema: object(
			{
				clip: { ...CLIP_ID, description: 'The media clip playing the screen recording (its asset needs key events: set_video_asset_events).' },
				...KEYSTROKE_STYLE,
				dryRun: { type: 'boolean', description: 'Only return the overlays it would make, without changing anything (default false).' }
			},
			['clip']
		),
		annotations: { title: 'Show the keys pressed', ...WRITE_IDEMPOTENT },
		handler: (args) => {
			const { clip, dryRun, ...patch } = args as Record<string, unknown> & { clip: string; dryRun?: boolean };
			const plan = videoKeystrokeOverlayEdits(project(), clip, patch);
			const base = { clip, track: plan.track, newTrack: plan.newTrack, skipped: plan.plan.skipped, style: plan.plan.style };
			if (dryRun) return { ...base, dryRun: true, overlays: plan.plan.overlays.map((o) => overlayOut(o)), removed: plan.removed };
			if (!plan.plan.overlays.length && !plan.removed.length)
				throw new Error(`Clip "${clip}" has no presses to show: ${plan.plan.skipped.typing} typing, ${plan.plan.skipped.hidden} hidden and ${plan.plan.skipped.modifiers} lone modifier presses were left out. Pass showLetters: true to show typing, or empty "hidden".`);
			return apply(plan.edits, plan.removed.length ? 'Regenerate keystroke overlays' : 'Add keystroke overlays', () => ({ ...base, overlays: plan.plan.overlays.map((o, i) => overlayOut(o, plan.ids[i])), removed: plan.removed }));
		}
	};

	const setKeystrokeStyle: AgentTool = {
		name: 'set_video_keystroke_style',
		title: 'Style the keystroke overlays',
		description:
			'Changes how keystroke overlays look and which keys they show (one undo step). The fields are merged into the keystroke track\'s style (null removes one, back to its default), and the look (fontSize, anchor, margin, colours, font) is applied at once to every overlay on the track. fadeIn, fadeOut and the filters (showLetters, hidden, mergeMs, holdMs) are saved and take effect when generate_video_keystroke_overlays runs again. Returns { track, style (stored), resolved (every field with its default), restyled (overlay ids), regenerate (true when a saved field needs generate_video_keystroke_overlays) }.',
		inputSchema: object({ track: { ...TRACK_ID, description: 'The keystroke track (default: the project\'s keystroke track, from generate_video_keystroke_overlays).' }, ...KEYSTROKE_STYLE }, []),
		annotations: { title: 'Style the keystroke overlays', ...WRITE_IDEMPOTENT },
		handler: (args) => {
			const { track, ...patch } = args as Record<string, unknown> & { track?: string };
			const fields = Object.keys(patch).filter((k) => patch[k] !== undefined);
			if (!fields.length) throw new Error('Nothing to change: give at least one style field (fontSize, anchor, margin, fadeIn, fadeOut, color, background, fontFamily, showLetters, hidden, mergeMs or holdMs).');
			const plan = videoKeystrokeStyleEdits(project(), patch, track);
			const regenerate = fields.some((f) => ['fadeIn', 'fadeOut', ...VIDEO_KEYSTROKE_FILTER_FIELDS].includes(f));
			return apply(plan.edits, 'Style keystroke overlays', () => ({ track: plan.track, style: plan.style, resolved: resolveVideoKeystrokeStyle(plan.style), restyled: plan.restyled, regenerate }));
		}
	};

	// -----------------------------------------------------------------------------------------
	// Captions (#557)
	// -----------------------------------------------------------------------------------------

	const CL = VIDEO_CAPTION_LIMITS;
	const CAPTION_STYLE: Record<string, JsonSchema> = {
		maxChars: nullable({ type: 'integer', minimum: CL.maxChars.min, maximum: CL.maxChars.max }, `Longest line, characters, ${CL.maxChars.min}-${CL.maxChars.max} (default 42; 32-42 for landscape, 20-28 for a vertical frame). Takes effect when captions are generated. null returns to the default.`),
		maxLines: nullable({ type: 'integer', minimum: CL.maxLines.min, maximum: CL.maxLines.max }, 'Lines per caption, 1 or 2 (default 2; 1 for punchy social captions). Takes effect when captions are generated. null returns to the default.'),
		maxDuration: nullable({ type: 'number', minimum: CL.maxDuration.min, maximum: CL.maxDuration.max }, `Longest a caption stays up, ms, ${CL.maxDuration.min}-${CL.maxDuration.max} (default 6000). Takes effect when captions are generated. null returns to the default.`),
		pauseMs: nullable({ type: 'number', minimum: CL.pauseMs.min, maximum: CL.pauseMs.max }, 'A silence between words at least this long starts a new caption, ms (default 600). Takes effect when captions are generated. null returns to the default.'),
		speakerLabels: nullable({ type: 'boolean' }, 'Start a caption with "Name:" whenever the speaker changes (default false; needs speakers in the transcript). WebVTT export names speakers with <v> tags either way. Takes effect when captions are generated. null returns to false.'),
		fontSize: nullable({ type: 'number', minimum: CL.fontSize.min, maximum: CL.fontSize.max }, `Text size, px, ${CL.fontSize.min}-${CL.fontSize.max} (default 56; about 5% of the frame height). null returns to the default.`),
		fontFamily: nullable({ type: 'string', minLength: 1 }, 'CSS font family (default "system-ui, sans-serif"). null returns to the default.'),
		fontWeight: nullable({ type: 'number', minimum: CL.fontWeight.min, maximum: CL.fontWeight.max }, 'Font weight, 100-1000 (default 700). null returns to the default.'),
		color: nullable(COLOR('Text colour (default "#ffffff")'), 'Text colour. null returns to white.'),
		background: nullable({ type: 'string', minLength: 1 }, 'The box behind each caption: a CSS colour (default "rgba(0,0,0,0.65)") or "none" for no box (then keep the text readable with a heavy weight over a calm picture). null returns to the default.'),
		anchor: nullable({ type: 'string', enum: [...VIDEO_TEXT_ANCHORS] }, 'Where captions sit: bottom (default), top, center, a side or a corner. null returns to bottom.'),
		margin: nullable({ type: 'number', minimum: CL.margin.min, maximum: CL.margin.max }, 'Space between the caption\'s box and the frame\'s edges, px (default 80; about 350 at the bottom of a 1920-high vertical frame to clear the app\'s buttons). null returns to the default.'),
		reveal: nullable({ type: 'string', enum: [...VIDEO_CAPTION_REVEALS] }, '"line" (default) shows each caption whole; "word" reveals each word as it is said. Applies at once. null returns to line.'),
		wordEntrance: nullable({ type: 'string', enum: [...VIDEO_CAPTION_WORD_ENTRANCES] }, 'With reveal "word": how each word comes on: appear (default), fade (150 ms) or slide (fades in rising into place, 220 ms). The ffmpeg export draws them as appear. Applies at once. null returns to appear.'),
		lineGrowth: nullable({ type: 'string', enum: [...VIDEO_CAPTION_LINE_GROWTHS] }, 'With reveal "word": whole (default; words appear at their final places), left (the line grows from its final left edge) or center (only the words said are laid out, centred, so the line grows outward). The ffmpeg export keeps a word reveal only with center on a centred caption or left on a left-anchored one; otherwise it goes out a line at a time, with a note. Applies at once. null returns to whole.')
	};
	const captionOut = (id: string, text: string, start: number, end: number, speaker?: string) => ({ id, text, start: round(start), end: round(end), ...(speaker !== undefined ? { speaker } : {}) });

	const generateCaptions: AgentTool = {
		name: 'generate_video_captions',
		title: 'Generate captions',
		description:
			'Makes captions from the transcripts of the media on one track (mapped through every trim, speed change, ramp and cut, so they land on the words as they play), as title clips on a caption track: a video track named "Captions" at the top, made the first time, which keeps the style, the source track and a signature of what was generated. Lines break at maxChars, captions at maxLines, maxDuration, pauses of pauseMs and speaker changes, and after a sentence once half full; two-line captions are balanced. Regenerating replaces every caption generated earlier on that track (hand edits included; the result counts them) and leaves other clips alone. Style fields given are merged into the track\'s style first (null removes one). One undo step. With dryRun: true nothing changes and the captions are only returned. Returns { track, newTrack, source, ids (caption clip ids in time order), count (captions), lines (text lines in all), words (words captioned), captions: [{ id, text, start, end, speaker }] (timeline ms; at most 200 listed), removed (earlier caption ids), editedRemoved, style }. Then check one with render_video_frame and fix a line with edit_video_caption.',
		inputSchema: object(
			{
				source: { ...TRACK_ID, description: 'The track whose media is captioned (default: the caption track\'s source, else the first audio track with a transcribed clip, else the first video track with one). Its media needs transcripts (set_video_transcript).' },
				track: { ...TRACK_ID, description: 'The caption track to (re)generate (default: the caption track already captioning the source, else a new "Captions" track). A new id makes a new caption track, e.g. one per language.' },
				...CAPTION_STYLE,
				dryRun: { type: 'boolean', description: 'Only return the captions it would make, without changing anything (default false).' }
			},
			[]
		),
		annotations: { title: 'Generate captions', ...WRITE_IDEMPOTENT },
		handler: (args) => {
			const { source, track, dryRun, ...patch } = args as Record<string, unknown> & { source?: string; track?: string; dryRun?: boolean };
			const plan = videoCaptionEdits(project(), { source, track, patch });
			const list = (ids?: string[]) => plan.plan.captions.slice(0, 200).map((c, i) => captionOut(ids?.[i] ?? `(new ${i + 1})`, c.text, c.start, c.end, c.speaker));
			const base = { track: plan.track, newTrack: plan.newTrack, source: plan.plan.source, count: plan.plan.captions.length, lines: plan.plan.captions.reduce((n, c) => n + c.lines.length, 0), words: plan.plan.words, removed: plan.removed, editedRemoved: plan.editedRemoved, style: resolveVideoCaptionStyle(plan.plan.style) };
			if (dryRun) return { ...base, dryRun: true, captions: list() };
			return apply(plan.edits, plan.removed.length ? 'Regenerate captions' : 'Add captions', () => ({ ...base, ids: plan.ids, captions: list(plan.ids) }));
		}
	};

	const setCaptionStyle: AgentTool = {
		name: 'set_video_caption_style',
		title: 'Style the captions',
		description:
			'Changes how a caption track\'s captions look and how they break (one undo step). The fields are merged into the track\'s style (null removes one, back to its default). The look (font, size, weight, colours, box, anchor, margin) is applied at once to every caption on the track, and so is the reveal (reveal, wordEntrance, lineGrowth), which is drawn from the track. The line-breaking rules (maxChars, maxLines, maxDuration, pauseMs, speakerLabels) are saved and take effect when generate_video_captions runs again. Returns { track, style (stored), resolved (every field with its default), restyled (caption ids), regenerate (true when a saved rule needs generate_video_captions) }.',
		inputSchema: object({ track: { ...TRACK_ID, description: 'The caption track (default: the first caption track, from generate_video_captions).' }, ...CAPTION_STYLE }, []),
		annotations: { title: 'Style the captions', ...WRITE_IDEMPOTENT },
		handler: (args) => {
			const { track, ...patch } = args as Record<string, unknown> & { track?: string };
			const fields = Object.keys(patch).filter((k) => patch[k] !== undefined);
			if (!fields.length) throw new Error(`Nothing to change: give at least one style field (${Object.keys(CAPTION_STYLE).join(', ')}).`);
			const plan = videoCaptionStyleEdits(project(), patch, track);
			const regenerate = fields.some((f) => (VIDEO_CAPTION_LAYOUT_FIELDS as readonly string[]).includes(f));
			return apply(plan.edits, 'Style captions', () => ({ track: plan.track, style: plan.style, resolved: resolveVideoCaptionStyle(plan.style), restyled: plan.restyled, regenerate }));
		}
	};

	const editCaption: AgentTool = {
		name: 'edit_video_caption',
		title: 'Edit a caption',
		description:
			'Changes one caption\'s text or timing (timeline ms), as one undo step: fix a misheard word, reword a line ("\\n" breaks it), or nudge when it shows. Its word timings follow (same words keep theirs; new words share the caption\'s time by length), so a word-by-word reveal still works. Refused for a clip that is not a caption, an empty text, an end before the start, or times that would overlap another clip on the track (the message names it). The caption is marked edited; generate_video_captions replaces it all the same, so fix the transcript (set_video_transcript) for changes that must survive a regeneration. Returns { id, track, text, start, end, words: [{ text, start, end }] (timeline ms) }.',
		inputSchema: object(
			{
				clip: { ...CLIP_ID, description: 'The caption\'s clip id, from generate_video_captions (e.g. "cap3").' },
				text: { type: 'string', minLength: 1, description: 'The new text; "\\n" starts a second line. Leave out to keep it.' },
				start: MS('New start on the timeline (default: unchanged)'),
				end: MS('New end on the timeline (default: unchanged)')
			},
			['clip']
		),
		annotations: { title: 'Edit a caption', ...WRITE_IDEMPOTENT },
		handler: ({ clip, text, start, end }) => {
			const { edit, clip: next } = videoEditCaptionEdit(project(), clip, { text, start, end });
			return apply(edit, 'Edit caption', (r) => ({
				id: next.id,
				track: findVideoClip(r.project, next.id)?.track.id,
				text: next.text,
				start: round(next.start),
				end: round(videoClipEnd(next)),
				words: next.caption!.words.map((w) => ({ text: w.text, start: round(next.start + w.start), end: round(next.start + w.end) }))
			}));
		}
	};

	const exportCaptions: AgentTool = {
		name: 'export_video_captions',
		title: 'Export captions',
		description:
			'Returns a caption track as SubRip (srt) or WebVTT (vtt) text, in timeline time, for upload next to the video or for another editor. One cue per caption in time order; SubRip times as HH:MM:SS,mmm and numbered from 1, WebVTT as HH:MM:SS.mmm after a WEBVTT header, with speakers as <v Name> voice tags and &, < and > escaped. Changes nothing. Returns { track, format, count (cues), text, stale (true when the transcript or the cut changed since the captions were generated), reason (why it is stale) }. When stale, run generate_video_captions first.',
		inputSchema: object(
			{
				format: { type: 'string', enum: [...VIDEO_CAPTION_FORMATS], description: '"srt" (SubRip, the most widely accepted) or "vtt" (WebVTT, for the web; keeps speakers as voice tags).' },
				track: { ...TRACK_ID, description: 'The caption track (default: the first caption track).' }
			},
			['format']
		),
		annotations: { title: 'Export captions', ...READ },
		handler: ({ format, track }) => {
			const p = project();
			const t = videoCaptionTrack(p, track);
			const stale = videoCaptionsStale(p, t.id);
			return { track: t.id, format, count: videoCaptionClips(t).length, text: exportVideoCaptions(p, t.id, format), stale: stale.stale, ...(stale.reason ? { reason: stale.reason } : {}) };
		}
	};

	const RL = VIDEO_REGION_LIMITS;
	const BOUNDS_FIELDS: Record<string, JsonSchema> = {
		x: { type: 'number', description: 'Left edge, source px from the recording\'s left.' },
		y: { type: 'number', description: 'Top edge, source px from the recording\'s top.' },
		width: { type: 'number', exclusiveMinimum: 0, description: 'Width, source px.' },
		height: { type: 'number', exclusiveMinimum: 0, description: 'Height, source px.' }
	};
	const BOUNDS = object(
		BOUNDS_FIELDS,
		['x', 'y', 'width', 'height'],
		'A rectangle of the recording in its own pixels (the same pixels as pointer events), so it stays on what it covers through zooms and crops.'
	);
	const REGION_KEYS = {
		type: 'array',
		minItems: 2,
		maxItems: VIDEO_REGION_MAX_KEYS,
		items: object(
			{ time: MS('When the region is here, on the timeline within the clip'), ...BOUNDS_FIELDS },
			['time', 'x', 'y', 'width', 'height'],
			'Where the region is at one moment.'
		),
		description: 'Bounds that move (to follow something that scrolls or moves): at least two, the region moving in straight lines between them and holding before the first and after the last. Stored in source time, so cuts and speed changes keep them on the content. They take the place of "bounds". The ffmpeg export covers the box holding every key (with a note).'
	} as const;
	const REGION_FIELDS: Record<string, JsonSchema> = {
		name: { type: 'string', minLength: 1, description: 'A label, e.g. "API key".' },
		style: { type: 'string', enum: [...VIDEO_REGION_MASK_STYLES], description: 'For sensitive: blur (default) or pixelate (blocks; reads as deliberately hidden).' },
		blur: { type: 'number', minimum: RL.blur.min, maximum: RL.blur.max, description: `For sensitive blur: radius, source px, ${RL.blur.min}-${RL.blur.max} (default 24; make it at least the text\'s height so nothing can be read).` },
		pixelSize: { type: 'number', minimum: RL.pixelSize.min, maximum: RL.pixelSize.max, description: `For sensitive pixelate: block size, source px, ${RL.pixelSize.min}-${RL.pixelSize.max} (default 16; at least the text\'s height).` },
		dim: { type: 'number', minimum: RL.dim.min, maximum: RL.dim.max, description: 'For highlight: how dark everything outside gets, 0-1 (default 0.6; 0.4-0.7 keeps the context readable).' }
	};
	const regionOut = (p: VideoProject, clipId: string, id: string) => {
		const c = findVideoClip(p, clipId)?.clip;
		const region = c?.type === 'media' ? c.regions?.find((r) => r.id === id) : undefined;
		if (!c || c.type !== 'media' || !region) return null;
		return { clip: clipId, id, region, timeline: videoRegionTimelineRange(c, region) };
	};

	const addRegionMask: AgentTool = {
		name: 'add_video_region_mask',
		title: 'Hide or highlight a region',
		description:
			'Adds a region mask to a media clip\'s picture (one undo step): kind "sensitive" blurs or pixelates what is inside the region (an email address, an API key, a name), kind "highlight" dims everything outside it to draw the eye. Bounds are in the recording\'s own pixels and the times are stored in its source time, so the region stays on what it covers through trims, speed-ups and zooms. Drawn in the preview, SVG frames, frame renders and the ffmpeg export. Returns { clip, id, region (as stored: from / to in source ms), timeline: { from, to } (where it shows on the timeline) }. Check it with render_video_frame at a moment inside it.',
		inputSchema: object(
			{
				clip: { ...CLIP_ID, description: 'The media clip whose picture it covers (a video or image).' },
				kind: { type: 'string', enum: [...VIDEO_REGION_MASK_KINDS], description: 'sensitive (hide what is inside) or highlight (dim what is outside).' },
				bounds: BOUNDS,
				keys: REGION_KEYS,
				from: MS('When it starts, on the timeline within the clip (default the clip\'s start). Start a sensitive region a few frames before the secret appears'),
				to: MS('When it ends, on the timeline within the clip (default the clip\'s end)'),
				...REGION_FIELDS
			},
			['clip', 'kind']
		),
		annotations: { title: 'Hide or highlight a region', ...WRITE },
		handler: (args) => {
			const { clip, ...spec } = args as VideoRegionMaskSpec & { clip: string };
			if (!spec.bounds && !spec.keys) throw new Error('Give "bounds" (where the region is, in the recording\'s pixels) or "keys" (where it is over time).');
			const { edit, region } = videoAddRegionMaskEdit(project(), clip, spec);
			return apply(edit, spec.kind === 'sensitive' ? 'Hide region' : 'Highlight region', (r) => regionOut(r.project, clip, region.id)!);
		}
	};

	const updateRegionMask: AgentTool = {
		name: 'update_video_region_mask',
		title: 'Change a region mask',
		description:
			'Changes a region mask on a clip (one undo step): its kind, bounds, keys, times or strength. Fields left out stay; null removes keys (back to fixed bounds), name, style, blur, pixelSize or dim (back to their defaults). Changing kind drops the other kind\'s settings. Returns { clip, id, region, timeline: { from, to } }.',
		inputSchema: object(
			{
				clip: { ...CLIP_ID, description: 'The clip holding the region.' },
				id: { type: 'string', minLength: 1, description: 'The region\'s id, from add_video_region_mask or the clip\'s "regions" in get_video_project (e.g. "region1").' },
				kind: { type: 'string', enum: [...VIDEO_REGION_MASK_KINDS], description: 'sensitive (hide what is inside) or highlight (dim what is outside).' },
				bounds: BOUNDS,
				keys: nullable(REGION_KEYS, `${REGION_KEYS.description} null removes them.`),
				from: MS('New start, on the timeline within the clip'),
				to: MS('New end, on the timeline within the clip'),
				...Object.fromEntries(Object.entries(REGION_FIELDS).map(([k, v]) => [k, nullable(v, `${(v as { description: string }).description} null removes it.`)]))
			},
			['clip', 'id']
		),
		annotations: { title: 'Change a region mask', ...WRITE_IDEMPOTENT },
		handler: (args) => {
			const { clip, id, ...patch } = args as VideoRegionMaskPatch & { clip: string; id: string };
			const { edit } = videoUpdateRegionMaskEdit(project(), clip, id, patch);
			return apply(edit, 'Change region', (r) => regionOut(r.project, clip, id)!);
		}
	};

	const removeRegionMask: AgentTool = {
		name: 'remove_video_region_mask',
		title: 'Remove a region mask',
		description: 'Removes a region mask from a clip (one undo step; undo brings it back). Returns { clip, removed (its id), remaining (the clip\'s other region ids) }.',
		inputSchema: object({ clip: { ...CLIP_ID, description: 'The clip holding the region.' }, id: { type: 'string', minLength: 1, description: 'The region\'s id (e.g. "region1").' } }, ['clip', 'id']),
		annotations: { title: 'Remove a region mask', ...DESTRUCTIVE },
		handler: ({ clip, id }) => {
			const { edit, remaining } = videoRemoveRegionMaskEdit(project(), clip, id);
			return apply(edit, 'Remove region', () => ({ clip, removed: id, remaining }));
		}
	};

	const LL = VIDEO_LAYOUT_LIMITS;
	const LD = VIDEO_LAYOUT_DEFAULTS;
	const LAYOUT_BINDING = (role: 'screen' | 'camera', what: string) => ({ type: 'string', minLength: 1, description: `The ${role}: a video track id (every clip on it follows the layout; best, since cuts keep it) or one picture clip's id on a top-level video track, e.g. "${what}". Default: the range's current ${role}, else the last range's.` }) as const;
	const layoutRangeOut = (p: VideoProject, id: string) => {
		const summary = videoLayoutSummaries(p).find((r) => r.id === id)!;
		return { id, range: (p.layouts ?? []).find((r) => r.id === id)!, resolved: summary.resolved, slots: summary.slots, ...(summary.transitionWindow ? { transitionWindow: summary.transitionWindow } : {}) };
	};
	const setLayoutRange: AgentTool = {
		name: 'set_video_layout_range',
		title: 'Set a screen and camera layout',
		description:
			'Adds a layout range (leave out "id") or changes one, as one undo step: for a stretch of the timeline, how the screen recording and the camera show: "screen-only" (the camera hidden), "camera-overlay" (the screen full, the camera in a circle or rounded bubble in a corner), "split" (side by side, or stacked in a tall frame) or "camera-full" (the screen hidden). The screen and camera are bound by track id (or one clip). The bound pictures keep their own zoom keys (auto-zooms zoom the screen inside its slot) and are cut to their slot; outside every range the tracks play as placed. A transition eases in from what shows before (spring by default), centred on the range\'s start. Option groups are merged into the range\'s (null removes a field or the whole group). Refused, with the fix, for an unknown id, track or clip, a title, adjustment or audio binding, the same track for both, an end before the start, or an overlap with another range. Returns { id, created, range (as stored), resolved (every option with its default), slots ({ screen, camera }: settled rects in composition px with radius, null when hidden), transitionWindow, ranges ([{ id, start, end, type }]) }. Check with render_video_frame inside the range and list_video_layouts.',
		inputSchema: object({
			id: { type: 'string', minLength: 1, description: 'The range to change, from list_video_layouts (e.g. "layout1"). Leave out to add a range (then start, end and type are needed).' },
			start: MS('Where the range starts on the timeline'),
			end: MS('Where it ends (exclusive; after start)'),
			type: { type: 'string', enum: [...VIDEO_LAYOUT_TYPES], description: 'screen-only, camera-overlay (a camera bubble over the screen), split (side by side) or camera-full.' },
			screen: LAYOUT_BINDING('screen', 'screen'),
			camera: LAYOUT_BINDING('camera', 'camera'),
			overlay: nullable(
				object(
					{
						anchor: nullable({ type: 'string', enum: [...VIDEO_LAYOUT_ANCHORS] }, `Corner or side the bubble sits against (default ${LD.anchor}). Keep it clear of what the screen shows there.`),
						margin: nullable({ type: 'number', minimum: LL.margin.min, maximum: LL.margin.max }, `Space between the bubble and the frame's edges, composition px (default ${LD.margin}).`),
						size: nullable({ type: 'number', minimum: LL.size.min, maximum: LL.size.max }, `Bubble height as a fraction of the frame's shorter side (default ${LD.size}; 0.2-0.3 keeps the screen readable).`),
						shape: nullable({ type: 'string', enum: [...VIDEO_LAYOUT_SHAPES] }, 'circle (default) or rounded (a rectangle with rounded corners).'),
						radius: nullable({ type: 'number', minimum: LL.radius.min, maximum: LL.radius.max }, `For rounded: corner radius as a fraction of half the bubble's shorter side, 0-1 (default ${LD.radius}).`),
						aspect: nullable({ type: 'number', minimum: LL.aspect.min, maximum: LL.aspect.max }, 'For rounded: width / height of the bubble (default the camera picture\'s own, else 16:9; e.g. 1 square, 0.8 portrait).'),
						shrinkWhenZoomed: nullable({ type: 'boolean' }, 'Shrink the bubble towards its anchor while the screen is zoomed in (by its scale keys, e.g. auto-zooms), so it does not cover the detail (default false).'),
						shrinkTo: nullable({ type: 'number', minimum: LL.shrinkTo.min, maximum: LL.shrinkTo.max }, `With shrinkWhenZoomed: the bubble's size once the screen is zoomed 2x or more, as a fraction of its own (default ${LD.shrinkTo}).`)
					},
					[],
					'The camera bubble for camera-overlay.'
				),
				'The camera bubble for camera-overlay: fields merged into the range\'s; null removes the group (all defaults). Kept when the type changes, so switching back restores it.'
			),
			split: nullable(
				object(
					{
						direction: nullable({ type: 'string', enum: [...VIDEO_LAYOUT_SPLIT_DIRECTIONS] }, 'horizontal (side by side), vertical (stacked) or auto (default: side by side when the frame is at least as wide as tall, stacked otherwise).'),
						ratio: nullable({ type: 'number', minimum: LL.ratio.min, maximum: LL.ratio.max }, `The screen's share of the frame, ${LL.ratio.min}-${LL.ratio.max} (default ${LD.ratio}; 0.6-0.7 when the screen holds small text).`),
						flip: nullable({ type: 'boolean' }, 'Put the camera first (left or top) instead of the screen (default false).')
					},
					[],
					'How a split divides the frame.'
				),
				'How a split divides the frame: fields merged into the range\'s; null removes the group.'
			),
			transition: nullable(
				object(
					{
						duration: LENGTH(`Length in ms, centred on the range's start (half before, half after; clamped to the room either side). 300-700 reads as a smooth move; at most ${LL.transition.max}.`),
						ease: videoEaseSchema('How it moves (default { "spring": "gentle" }); "quick" for a snappier switch, an ease-in-out for no overshoot.')
					},
					['duration'],
					'An eased move into this range from what shows before it.'
				),
				'An eased move into this range from the range before it (or from the tracks as placed, after a gap); null makes it a cut.'
			)
		}),
		annotations: { title: 'Set a screen and camera layout', ...WRITE },
		handler: (args) => {
			const { edit, range, created } = videoSetLayoutRangeEdit(project(), args as VideoLayoutRangeSpec);
			return apply(edit, created ? 'Add layout' : 'Change layout', (r) => ({
				...layoutRangeOut(r.project, range.id),
				created,
				ranges: (r.project.layouts ?? []).map((x) => ({ id: x.id, start: x.start, end: x.end, type: x.type }))
			}));
		}
	};

	const listLayouts: AgentTool = {
		name: 'list_video_layouts',
		title: 'List screen and camera layouts',
		description:
			'Lists the layout ranges in time order without changing anything: each { id, start, end, type, screen, camera, overlay, split, transition (as stored), resolved (every option with its default), slots ({ screen, camera }: settled rects in composition px with corner radius px; null for a role the range hides), transitionWindow ({ from, to, fromRange }) }. With "time", also what the layout does then: { time, range (null outside every range), from and progress while a transition plays, placements: [{ clip, track, role, range, rect (where the picture is drawn), window (the slot it is cut to), opacity, transition }] } after zooms, the shrink while zoomed and transitions.',
		inputSchema: object({ time: MS('Also resolve the layout at this moment (default: only list the ranges)') }),
		annotations: { title: 'List screen and camera layouts', ...READ },
		handler: ({ time }) => {
			const p = project();
			const ranges = videoLayoutSummaries(p);
			if (time === undefined) return { ranges };
			const moment = videoLayoutAt(p, time);
			const r2 = (v: number) => Math.round(v * 100) / 100;
			const box = (pts: [number, number][]) => {
				const xs = pts.map((q) => q[0]);
				const ys = pts.map((q) => q[1]);
				return { x: r2(Math.min(...xs)), y: r2(Math.min(...ys)), width: r2(Math.max(...xs) - Math.min(...xs)), height: r2(Math.max(...ys) - Math.min(...ys)) };
			};
			const placements = videoFrameAt(p, time)
				.layers.filter((l) => l.layout)
				.map((l) => ({ clip: l.clip, track: l.track, role: l.layout!.role, range: l.layout!.range, rect: { x: r2(l.rect.x), y: r2(l.rect.y), width: r2(l.rect.width), height: r2(l.rect.height) }, window: l.mask ? box(l.mask.points) : { x: 0, y: 0, width: p.width, height: p.height }, opacity: r2(l.opacity), ...(l.layout!.transition !== undefined ? { transition: r2(l.layout!.transition) } : {}) }));
			return {
				ranges,
				at: { time, range: moment?.range.id ?? null, ...(moment?.progress !== undefined ? { from: moment.from?.id ?? null, progress: r2(moment.progress) } : {}), placements }
			};
		}
	};

	const removeLayoutRange: AgentTool = {
		name: 'remove_video_layout_range',
		title: 'Remove a layout range',
		description: 'Removes a layout range (one undo step; undo brings it back): over its stretch the screen and camera play as their tracks place them again, and a transition into the range after it now starts from them. Returns { removed (its id), remaining (the other range ids) }.',
		inputSchema: object({ id: { type: 'string', minLength: 1, description: 'The range\'s id, from list_video_layouts (e.g. "layout2").' } }, ['id']),
		annotations: { title: 'Remove a layout range', ...DESTRUCTIVE },
		handler: ({ id }) => {
			const { edit, remaining } = videoRemoveLayoutRangeEdit(project(), id);
			return apply(edit, 'Remove layout', () => ({ removed: id, remaining }));
		}
	};

	const reads = [getProject,listAspectPresets, listTransitionPresets, listLayouts, getMotionBlur, listPlans, listSequences, getFrame, getTranscript, exportCaptions, getAssetEvents, previewCursorPath, findText, findFillers, findPauses, findGaps, checkProject, renderFrame, getScopes, previewCache, planProxies, exportFfmpeg, exportLoudnessMeasure, exportEdl, audioLevels, findSilences, seek, setPreviewScale];
	const writes = [setSettings, setFrameStyle, setMotionBlur, addAsset, updateAsset, removeAsset, setProxies, addTrack, updateTrack, removeTrack, moveTrack, addClip, moveClip, trimClip, splitClip, deleteClips, updateClip, setTransition, setSpeedRamp, addFreeze, removeRamp, setTranscript, setAssetEvents, removeRanges, applyGradePreset, copyGrade, setLut, removeLut, setSkin, addAdjustment, setMask, removeMask, setStretch, clearStretch, setExitTime, clearExitTime, planEdits, planAutoZooms, planSpeedUps, setCursorStyle, generateKeystrokes, setKeystrokeStyle, generateCaptions, setCaptionStyle, editCaption, addRegionMask, updateRegionMask, removeRegionMask, setLayoutRange, removeLayoutRange, applyPlan, discardPlan, setKeyframes, removeKeyframes, slipClip, rollEdit, slideClip, liftRange, extractRange, splitAt, closeGaps, addMarker, removeMarker, editVideo, undo, redo];

	const writeNames = new Set(writes.map((t) => t.name));
	const provider = withVideoPlayback({
		id: options.id ?? 'video',
		namespace: options.namespace,
		title: 'Video editor',
		description: 'Non-linear video editing: assets, tracks and clips, trims, ripples and gaps, transitions and speed, grading and LUTs, keyframes, audio, transcripts, input events of screen recordings, markers, and EDL or ffmpeg export.',
		skill: 'pixerate-video-editor',
		tools: () => (readOnlyReason() ? reads : [...reads, ...writes]),
		unavailableTool: (name) => (writeNames.has(name) ? readOnlyReason() : null),
		subscribe: (notify) => {
			let last = readOnlyReason();
			return controller.subscribe(() => {
				const now = readOnlyReason();
				if (now !== last) {
					last = now;
					notify();
				}
			});
		}
	}, options.playbackSurface);
	// Time arguments may be timecode, frames or seconds: handlers and playback plans see ms.
	const timed = (tool: AgentTool): AgentTool => {
		const read = (args: Record<string, unknown>) => readVideoTimes(tool.inputSchema, args, project().fps) as Record<string, any>;
		// A bad time fails in the handler, with its message; the plan just acts out the raw arguments.
		const readOr = (args: Record<string, unknown>) => {
			try {
				return read(args);
			} catch {
				return args;
			}
		};
		return { ...tool, handler: (args, context) => tool.handler(read(args), context), ...(tool.plan ? { plan: (args, state) => tool.plan!(readOr(args), state) } : {}) };
	};
	const tools = provider.tools;
	return { ...provider, tools: typeof tools === 'function' ? () => tools().map(timed) : tools.map(timed) };
}
