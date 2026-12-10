import { resolveVideoFrameStyle, videoGradientEnds, videoRoundedRectExpr, type VideoResolvedFrameStyle } from './frame-style.js';
import { videoClipAsPlayed } from './elastic.js';
import { videoAssetHasPointer } from './cursor.js';
import { videoMotionBlurActive } from './motion-blur.js';
import { resolveVideoRegionMask, videoRegionUnionBounds } from './regions.js';
import { videoCaptionFfmpegSteps } from './captions.js';
import { videoClipHasLayout, videoLayoutSegments } from './layout.js';
import { placeVideoRect } from './evaluate.js';
import { videoIrisRadius } from './render.js';
import { parseVideoHexColor, resolveVideoLuma, videoLumaFfmpegMapExpr, videoLumaFfmpegMaskExpr, videoLumaGridSize } from './luma.js';
import { videoTimeRemapBreakpoints, videoTimeRemapSpan } from './remap.js';
import { normalizeVideoGradeLut, videoGradeFfmpegFilters } from './grade.js';
import { isVideoKeyframes, VIDEO_TRANSFORM_PROPERTIES, videoKeyframeFfmpegExpr, type VideoAnimatable, type VideoKeyframes } from './keyframes.js';
import { allVideoTracks, formatVideoTimecode, formatVideoTimecodeFrames, isVideoDropFrameRate, videoHourFrames, videoTimecodeFrames, sortedVideoClips, videoAssetMap, videoClipBefore, videoClipEnd, videoClipOverhang, videoClipSpeed, videoProjectDuration, videoAssetHasSound, videoSequenceDuration, videoSequenceMap } from './timeline.js';
import { videoTransitionAudioCurve } from './types.js';
import { videoClipEffectUses, type VideoEffectUse } from './effects.js';
import type { VideoAdjustmentClip, VideoWipeDirection, VideoAsset, VideoBlendMode, VideoClip, VideoFadeCurve, VideoMediaClip, VideoProject, VideoTextClip, VideoTrack } from './types.js';

// ---------------------------------------------------------------------------------------------
// CMX 3600 EDL
// ---------------------------------------------------------------------------------------------

export interface VideoEdlOptions {
	/** Track to export (default: the bottom video track, V1 in most NLEs). */
	track?: string;
	/** Record timecode of the timeline's start (ms; default timecode 01:00:00:00, the usual start). */
	recordStart?: number;
	/** Title line (default: the project's name). */
	title?: string;
	/** Drop-frame timecode (default on at 29.97 and 59.94 fps, where it is the norm; ignored at other rates). */
	dropFrame?: boolean;
}

/** Reel names are at most 8 characters, letters and digits. */
const reelName = (asset: VideoAsset | undefined) => (asset?.name ?? asset?.id ?? 'AX').replace(/\.[a-z0-9]+$/i, '').replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 8) || 'AX';

/**
 * One track as a CMX 3600 edit decision list, for conforming in another NLE: an event per clip with
 * source and record timecode at the project's frame rate (drop-frame at 29.97 and 59.94), dissolves (`D`) for crossfades, dips and
 * wipes (`W001`), `M2` lines for speed changes, and `* FROM CLIP NAME` comments. Titles, colour
 * clips and compound clips (not flattened yet) become black (`BL`) events; adjustment clips are left out.
 */
export function toVideoEdl(project: VideoProject, options: VideoEdlOptions = {}): string {
	const track = options.track !== undefined ? project.tracks.find((t) => t.id === options.track) : [...project.tracks].reverse().find((t) => t.kind === 'video');
	if (!track) throw new Error(options.track !== undefined ? `There is no track "${options.track}".` : 'The project has no video track.');
	const fps = project.fps;
	const dropFrame = (options.dropFrame ?? true) && isVideoDropFrameRate(fps);
	const tc = (ms: number) => formatVideoTimecode(ms, fps, dropFrame);
	// Record time counts from a timecode, not a clock time: an hour of 29.97 frames is not 01:00:00:00 in non-drop.
	const rec0 = options.recordStart !== undefined ? videoTimecodeFrames(options.recordStart, fps) : videoHourFrames(fps, dropFrame);
	const rtc = (ms: number) => formatVideoTimecodeFrames(rec0 + videoTimecodeFrames(ms, fps), fps, dropFrame);
	const assets = videoAssetMap(project);
	const channel = track.kind === 'video' ? 'V' : 'A';
	const lines = [`TITLE: ${(options.title ?? project.name ?? 'Untitled').toUpperCase()}`, `FCM: ${dropFrame ? 'DROP FRAME' : 'NON-DROP FRAME'}`, ''];
	let event = 0;
	const num = () => String(++event).padStart(3, '0');
	const sourceAt = (clip: VideoClip, time: number) => (clip.type === 'media' ? (clip.in ?? 0) + (time - clip.start) * videoClipSpeed(clip) : time - clip.start);
	const row = (n: string, reel: string, kind: string, srcIn: number, srcOut: number, recIn: number, recOut: number) =>
		`${n}  ${reel.padEnd(8)} ${channel.padEnd(5)} ${kind.padEnd(8)} ${tc(srcIn)} ${tc(srcOut)} ${rtc(recIn)} ${rtc(recOut)}`;
	for (const clip of sortedVideoClips(track)) {
		// An adjustment clip has no picture of its own to cut to: CMX 3600 cannot carry it.
		if (clip.type === 'adjustment') continue;
		const asset = clip.type === 'media' ? assets.get(clip.asset) : undefined;
		const reel = clip.type === 'media' ? reelName(asset) : 'BL';
		const end = videoClipEnd(clip);
		const before = clip.transition ? videoClipBefore(track, clip) : null;
		// The cut moves to where the transition starts; this clip's event begins there.
		const half = before && clip.transition!.type !== 'dip' ? clip.transition!.duration / 2 : 0;
		const next = sortedVideoClips(track).find((c) => c !== clip && Math.abs(c.start - end) < 0.5 && c.transition && c.transition.type !== 'dip');
		const recOut = next ? end - next.transition!.duration / 2 : end;
		const recIn = clip.start - half;
		const n = num();
		if (before) {
			const t = clip.transition!;
			const frames = String(Math.round((t.duration * fps) / 1000)).padStart(3, '0');
			const outReel = before.type === 'media' ? reelName(assets.get(before.asset)) : 'BL';
			const at = sourceAt(before, recIn);
			lines.push(row(n, outReel, 'C', at, at, recIn, recIn));
			lines.push(row(n, reel, `${t.type === 'crossfade' || t.type === 'dip' ? 'D' : 'W001'}    ${frames}`, sourceAt(clip, recIn), sourceAt(clip, recOut), recIn, recOut));
		} else lines.push(row(n, reel, 'C', sourceAt(clip, recIn), sourceAt(clip, recOut), recIn, recOut));
		if (clip.type === 'media' && videoClipSpeed(clip) !== 1) lines.push(`M2   ${reel.padEnd(8)} ${(videoClipSpeed(clip) * fps).toFixed(1).padStart(6)}      ${tc(sourceAt(clip, recIn))}`);
		if (clip.type === 'media') lines.push(`* FROM CLIP NAME: ${asset?.name ?? asset?.src ?? clip.asset}`);
		if (clip.type === 'text') lines.push(`* TITLE: ${clip.text.replace(/\n/g, ' ')}`);
		if (clip.type === 'color') lines.push(`* COLOR: ${clip.color}`);
		if (clip.type === 'effect') lines.push(`* EFFECT CLIP: ${clip.name ?? clip.effect} (${clip.effect})`);
		if (clip.transition?.type === 'effect') lines.push(`* EFFECT TRANSITION: ${clip.transition.effect?.name ?? clip.transition.effect?.effect}`);
		for (const e of clip.effects ?? []) if (e.enabled !== false) lines.push(`* EFFECT: ${e.name ?? e.effect} (${e.effect})`);
		// CMX 3600 has no nesting: a compound clip stands in as black, named, until EDLs flatten them.
		if (clip.type === 'sequence') lines.push(`* COMPOUND CLIP: ${clip.name ?? clip.sequence} (sequence ${clip.sequence} from ${tc(clip.in ?? 0)}, not flattened)`);
		lines.push('');
	}
	return lines.join('\n');
}

// ---------------------------------------------------------------------------------------------
// ffmpeg
// ---------------------------------------------------------------------------------------------

export interface VideoFfmpegOptions {
	/** Output file (default `output.mp4`). */
	output?: string;
	/** The path or URL ffmpeg should open for an asset (default its `src`). */
	resolve?: (asset: VideoAsset) => string;
	/** The path ffmpeg's `lut3d` should read for a grade's LUT `src` (default the `src`; it must be a local file). */
	resolveLut?: (src: string) => string;
	/** The path or URL ffmpeg should open for a frame style's background image (default its `src`). */
	resolveImage?: (src: string) => string;
	/** Default `libx264`. */
	videoCodec?: string;
	/** Default `aac`. */
	audioCodec?: string;
	/** x264 quality (default 18). */
	crf?: number;
	/** A font file for titles (drawtext's `fontfile`); default the system's font for the family. */
	fontFile?: string;
	/**
	 * Titles as images instead of `drawtext` (which needs an ffmpeg built with libfreetype; Homebrew's
	 * is not): return the path or URL of a transparent PNG the size of the frame showing the title as
	 * the preview draws it (`videoTitleFrame` + `drawVideoFrame`). It is overlaid like a still, with
	 * the title's opacity and fades.
	 */
	titleImage?: (clip: VideoTextClip, size: { width: number; height: number }) => string;
	/** Normalise the mix's loudness with ffmpeg's `loudnorm` (EBU R128). */
	loudness?: VideoLoudnessTarget;
	/**
	 * The picture as frames the host rendered, instead of ffmpeg's filters: one per frame of the
	 * project's frame grid from 0, each the project's size rounded up to even numbers, drawn with
	 * `renderVideoFrameExact` (the preview's own drawing, provider effects included). `input` is an
	 * image sequence pattern (`frames/%06d.png`, format `image2`, the default) or raw RGBA on a
	 * pipe (`pipe:0`, format `rawvideo`). The sound is still mixed by ffmpeg. Projects that use
	 * provider effects need this: ffmpeg cannot draw them, so without it the export is refused.
	 */
	frames?: { input: string; format?: 'image2' | 'rawvideo' };
}

/** The provider effects in a project's video tracks that ffmpeg's filters cannot draw. */
export function videoFfmpegUnsupportedEffects(project: VideoProject): VideoEffectUse[] {
	return allVideoTracks(project)
		.filter(({ track }) => track.kind === 'video' && !track.hidden)
		.flatMap(({ track }) => track.clips.flatMap(videoClipEffectUses))
		.filter((u) => u.enabled);
}

/**
 * What ffmpeg's filters cannot draw besides provider effects: clip masks, and adjustment clips
 * other than a plain grade (and LUT at full strength) over what is underneath or the whole frame
 * at full opacity. Each is one sentence naming the clip. Exports refuse them unless given `frames`.
 */
export function videoFfmpegUnsupportedFeatures(project: VideoProject): string[] {
	const out: string[] = [];
	for (const { track } of allVideoTracks(project)) {
		if (track.kind !== 'video' || track.hidden) continue;
		for (const clip of track.clips) {
			if (clip.mask) out.push(`clip "${clip.id}" has a mask`);
			if (clip.type !== 'adjustment') continue;
			const why: string[] = [];
			if ((clip.scope ?? 'underneath') === 'track') why.push('changes one track only');
			if (clip.opacity !== undefined && clip.opacity !== 1) why.push('is not at full opacity');
			if (clip.fadeIn || clip.fadeOut) why.push('fades');
			if (clip.blend && clip.blend !== 'normal') why.push('blends');
			if (clip.transition) why.push('has a transition');
			if (clip.animateIn || clip.animateOut) why.push('is animated');
			const lut = normalizeVideoGradeLut(clip.grade?.lut);
			if (lut && (lut.strength ?? 1) < 1) why.push('mixes its LUT at part strength');
			if (why.length) out.push(`adjustment clip "${clip.id}" ${why.join(', ')}`);
		}
	}
	return out;
}

/** A loudness to normalise the mix to (`loudnorm`'s I, TP and LRA). */
export interface VideoLoudnessTarget {
	/** Integrated loudness, in LUFS (default -14, as streaming services play; -16 for podcasts, -23 for EBU R128 broadcast). */
	integrated?: number;
	/** Highest true peak, in dBTP (default -1). */
	truePeak?: number;
	/** Loudness range, in LU (default 11). */
	range?: number;
	/**
	 * The mix as a first pass measured it (`toVideoLoudnessMeasure` then
	 * `parseVideoLoudnessMeasurement`). With it the second pass applies one fixed gain where it can
	 * (linear), so the dynamics are kept; without it `loudnorm` adjusts as it goes in one pass.
	 */
	measured?: VideoLoudnessMeasurement;
}

/** What a measuring pass found (`loudnorm`'s input_i, input_tp, input_lra, input_thresh and target_offset). */
export interface VideoLoudnessMeasurement {
	/** Integrated loudness (LUFS). */
	integrated: number;
	/** True peak (dBTP). */
	truePeak: number;
	/** Loudness range (LU). */
	range: number;
	/** Gating threshold (LUFS). */
	threshold: number;
	/** Offset for the second pass (LU). */
	offset: number;
}

/** `loudnorm` with a target, measuring (`print_format=json`) or applying a measurement; then back to 48 kHz (it outputs 192 kHz). */
function loudnormFilter(target: VideoLoudnessTarget = {}, measure = false): string {
	const I = target.integrated ?? -14;
	const TP = target.truePeak ?? -1;
	const LRA = target.range ?? 11;
	if (!(I >= -70 && I <= -5)) throw new Error(`The loudness target must be between -70 and -5 LUFS (got ${I}); -14 suits streaming, -23 broadcast.`);
	if (!(TP >= -9 && TP <= 0)) throw new Error(`The true peak ceiling must be between -9 and 0 dBTP (got ${TP}); -1 is usual.`);
	if (!(LRA >= 1 && LRA <= 50)) throw new Error(`The loudness range must be between 1 and 50 LU (got ${LRA}).`);
	const parts = [`loudnorm=I=${I}:TP=${TP}:LRA=${LRA}`];
	const m = target.measured;
	if (m && !measure) {
		for (const [k, v] of Object.entries(m)) if (!Number.isFinite(v)) throw new Error(`The measured ${k} is not a number (${v}); measure again, or leave "measured" out for a one-pass normalisation.`);
		parts.push(`measured_I=${m.integrated}:measured_TP=${m.truePeak}:measured_LRA=${m.range}:measured_thresh=${m.threshold}:offset=${m.offset}:linear=true`);
	}
	if (measure) parts.push('print_format=json');
	return `${parts.join(':')},aresample=48000`;
}

/**
 * Reads the loudness a measuring pass printed (the JSON `loudnorm` writes to stderr at the end of
 * `toVideoLoudnessMeasure`'s command). Throws when there is none, or when the mix is silent.
 */
export function parseVideoLoudnessMeasurement(output: string): VideoLoudnessMeasurement {
	const blocks = output.match(/\{[^{}]*"input_i"[^{}]*\}/g);
	if (!blocks) throw new Error('No loudness measurement found: pass the stderr of the command from toVideoLoudnessMeasure.');
	const json = JSON.parse(blocks[blocks.length - 1]) as Record<string, string>;
	const n = (k: string) => Number(json[k]);
	const m = { integrated: n('input_i'), truePeak: n('input_tp'), range: n('input_lra'), threshold: n('input_thresh'), offset: n('target_offset') };
	if (!Number.isFinite(m.integrated)) throw new Error('The mix is silent, so its loudness cannot be normalised.');
	return m;
}

export interface VideoFfmpegExport {
	/** Arguments after `ffmpeg` (pass to `spawn('ffmpeg', args)`; no shell quoting needed). */
	args: string[];
	/** The same as one shell command line, quoted for a POSIX shell. */
	command: string;
	/** The `-filter_complex` graph on its own. */
	filterComplex: string;
	/** Length rendered (ms). */
	duration: number;
	/** Anything the render only approximates. */
	notes: string[];
}

const sec = (ms: number) => String(Math.round(ms) / 1000);
/** A number for an expression, to a hundredth. */
const fmtMs = (v: number) => String(Math.round(v * 100) / 100);
/** ffmpeg `blend` modes for the blend modes. */
const FFMPEG_BLEND: Record<Exclude<VideoBlendMode, 'normal'>, string> = {
	multiply: 'multiply',
	screen: 'screen',
	overlay: 'overlay',
	darken: 'darken',
	lighten: 'lighten',
	'color-dodge': 'dodge',
	'color-burn': 'burn',
	'hard-light': 'hardlight',
	'soft-light': 'softlight',
	difference: 'difference',
	exclusion: 'exclusion',
	add: 'addition'
};
/** `afade`'s curve for a fade shape (the same formulas as `videoFadeCurveGain`); nothing for linear, its default. */
const AFADE_CURVES: Record<VideoFadeCurve, string> = { linear: 'tri', 'equal-power': 'qsin', 's-curve': 'hsin', exponential: 'cub', logarithmic: 'ipar' };
const afadeCurve = (curve: VideoFadeCurve | undefined) => (curve && curve !== 'linear' ? `:curve=${AFADE_CURVES[curve]}` : '');
const even = (v: number) => Math.max(2, 2 * Math.round(v / 2));
/** Escapes a value for a filter option inside a filtergraph (option level, then graph level). */
export const ffmpegFilterValue = (s: string): string =>
	s
		.replace(/[\\':%]/g, (c) => `\\${c}`)
		.replace(/[\\'[\],;]/g, (c) => `\\${c}`);
const color = (c: string) => {
	const hex = /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(c);
	if (!hex) return c.replace(/[^A-Za-z0-9@.]/g, '');
	const h = hex[1].length === 3 ? [...hex[1]].map((x) => x + x).join('') : hex[1];
	return `0x${h.slice(0, 6)}${h.length === 8 ? `@${(parseInt(h.slice(6), 16) / 255).toFixed(3)}` : ''}`;
};
/** Quotes an argument for a POSIX shell when it needs it. */
export const videoShellQuote = (s: string) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, `'\\''`)}'`);

/** `atempo` only takes 0.5–2 (100 in newer builds), so larger changes chain several. */
function atempo(speed: number): string[] {
	const out: string[] = [];
	let s = speed;
	while (s > 2) {
		out.push('atempo=2');
		s /= 2;
	}
	while (s < 0.5) {
		out.push('atempo=0.5');
		s /= 0.5;
	}
	if (Math.abs(s - 1) > 1e-6) out.push(`atempo=${Math.round(s * 1e6) / 1e6}`);
	return out;
}

/**
 * A frame style in filters: the composition scaled into its rect (the inset border drawn, the
 * corners cut with a `geq` alpha mask), over a shadow (a blurred rounded rect) on the background
 * (a colour, a `gradients` source or a looped, cover-cropped and blurred image input). Ends in `[vout]`.
 */
function framedGraph(style: VideoResolvedFrameStyle, cur: string, o: { OW: number; OH: number; fps: number; D: number; inputs: string[][]; notes: string[]; resolveImage?: (src: string) => string }): string[] {
	const out: string[] = [];
	const { content: c, cornerRadius: r } = style;
	const cw = even(c.width);
	const ch = even(c.height);
	const cx = Math.round(c.x);
	const cy = Math.round(c.y);
	const dur = `r=${o.fps}:d=${sec(o.D)}`;
	const mask = (x: number, y: number, scaleAlpha: number) => `geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='${Math.round(scaleAlpha * 255)}*${videoRoundedRectExpr(x, y, cw, ch, r)}'`;
	const inset = style.inset ? `,drawbox=x=0:y=0:w=${cw}:h=${ch}:color=${color(style.inset.color)}:t=${Math.max(1, Math.round(style.inset.width))}` : '';
	out.push(`[${cur}]scale=${cw}:${ch},format=yuva420p${inset}${r > 0 ? `,${mask(0, 0, 1)}` : ''}[vf_content]`);
	const bg = style.background;
	if (bg.type === 'color') out.push(`color=c=${color(bg.color)}:s=${o.OW}x${o.OH}:${dur},format=yuva420p[vf_bg]`);
	else if (bg.type === 'gradient') {
		const e = videoGradientEnds(bg.angle);
		const px = (f: number, size: number) => Math.round(f * (size - 1));
		out.push(`gradients=s=${o.OW}x${o.OH}:c0=${color(bg.from)}:c1=${color(bg.to)}:x0=${px(e.x1, o.OW)}:y0=${px(e.y1, o.OH)}:x1=${px(e.x2, o.OW)}:y1=${px(e.y2, o.OH)}:n=2:speed=0:${dur},format=yuva420p[vf_bg]`);
	} else {
		const src = o.resolveImage ? o.resolveImage(bg.src) : bg.src;
		if (/^(blob|data):/i.test(src)) o.notes.push(`ffmpeg cannot open the frame background "${src.slice(0, 60)}"; save it and pass resolveImage to give its path.`);
		const index = o.inputs.length;
		o.inputs.push(['-loop', '1', '-t', sec(o.D), '-i', src]);
		out.push(`[${index}:v]scale=${o.OW}:${o.OH}:force_original_aspect_ratio=increase,crop=${o.OW}:${o.OH}${bg.blur > 0 ? `,gblur=sigma=${Math.round((bg.blur / 2) * 100) / 100}` : ''},fps=${o.fps},format=yuva420p[vf_bg]`);
	}
	let under = 'vf_bg';
	if (style.shadow) {
		const s = style.shadow;
		const m = 2 * Math.ceil(s.blur) + 2;
		const sw = even(cw + 2 * m);
		const sh = even(ch + 2 * m);
		out.push(`color=c=${color(s.color)}:s=${sw}x${sh}:${dur},format=yuva420p,${mask(m, m, s.opacity)}${s.blur > 0 ? `,gblur=sigma=${Math.round((s.blur / 2) * 100) / 100}` : ''}[vf_shadow]`);
		out.push(`[vf_bg][vf_shadow]overlay=x=${Math.round(cx + s.dx - m)}:y=${Math.round(cy + s.dy - m)}[vf_under]`);
		under = 'vf_under';
	}
	out.push(`[${under}][vf_content]overlay=x=${cx}:y=${cy},format=yuv420p[vout]`);
	if (style.inset && r > 0) o.notes.push('The frame\'s inset border is drawn square and then cut by the rounded corners, so it thins at the corners in the ffmpeg render.');
	return out;
}

/**
 * Region masks (#561) as filters on a media clip's source picture, before it is re-timed or scaled,
 * so bounds are source pixels and `enable` windows the source's own time (`t` from where the input
 * starts, `start` source ms): a sensitive region is split off, cropped, blurred (`boxblur`) or
 * pixelated (scaled down and up with `neighbor`) and overlaid back in place; a highlight dims the
 * four boxes around its region (`drawbox`). Keyed bounds become the box holding every key, with a
 * note. Returns the label of the masked picture.
 */
function videoRegionFfmpeg(graph: string[], notes: string[], input: string, clip: VideoMediaClip, size: { width: number; height: number }, window: (from: number, to: number) => [number, number] | null, tag: string): string {
	let cur = input;
	const highlights = (clip.regions ?? []).filter((r) => r.kind === 'highlight');
	for (let a = 0; a < highlights.length; a++)
		for (let b = a + 1; b < highlights.length; b++)
			if (highlights[a].from < highlights[b].to && highlights[b].from < highlights[a].to) {
				notes.push(`Clip "${clip.id}" has highlight regions "${highlights[a].id}" and "${highlights[b].id}" at the same time; ffmpeg dims outside each one separately, so each also dims the other (the preview dims outside both).`);
				a = highlights.length;
				break;
			}
	(clip.regions ?? []).forEach((raw, j) => {
		const span = window(raw.from, raw.to);
		if (!span) return;
		const r = resolveVideoRegionMask(raw);
		if (r.keys?.length) notes.push(`Region "${r.id}" on clip "${clip.id}" moves, which ffmpeg's crop cannot follow; the export ${r.kind === 'sensitive' ? 'hides' : 'highlights'} the box holding all its keys instead (frames rendered with renderVideoFrameExact follow it).`);
		const u = videoRegionUnionBounds(r);
		const x0 = Math.max(0, Math.floor(u.x));
		const y0 = Math.max(0, Math.floor(u.y));
		const x1 = Math.min(size.width, Math.ceil(u.x + u.width));
		const y1 = Math.min(size.height, Math.ceil(u.y + u.height));
		const w = x1 - x0;
		const h = y1 - y0;
		if (w < 2 || h < 2) return;
		const enable = `enable='between(t,${(span[0] / 1000).toFixed(3)},${(span[1] / 1000).toFixed(3)})'`;
		const id = `${tag}r${j}`;
		if (r.kind === 'highlight') {
			const box = (bx: number, by: number, bw: number, bh: number) => (bw > 0 && bh > 0 ? [`drawbox=x=${bx}:y=${by}:w=${bw}:h=${bh}:color=black@${Math.round(r.dim * 1000) / 1000}:t=fill:${enable}`] : []);
			const boxes = [...box(0, 0, size.width, y0), ...box(0, y1, size.width, size.height - y1), ...box(0, y0, x0, h), ...box(x1, y0, size.width - x1, h)];
			if (!boxes.length) return;
			graph.push(`[${cur}]${boxes.join(',')}[${id}]`);
			cur = id;
			return;
		}
		let hide: string;
		if (r.style === 'pixelate') {
			const c = Math.max(2, Math.round(r.pixelSize));
			hide = `scale=${Math.max(1, Math.round(w / c))}:${Math.max(1, Math.round(h / c))}:flags=neighbor,scale=${w}:${h}:flags=neighbor`;
		} else {
			// boxblur's radius is at most half the plane: the chroma planes are half the size in 4:2:0.
			const luma = Math.max(1, Math.min(Math.round(r.blur), Math.floor(Math.min(w, h) / 2) - 1));
			const chroma = Math.max(0, Math.min(luma, Math.floor(Math.min(w, h) / 4) - 1));
			hide = `boxblur=luma_radius=${luma}:luma_power=2:chroma_radius=${chroma}:chroma_power=2`;
		}
		graph.push(`[${cur}]split=2[${id}a][${id}b]`, `[${id}b]crop=${w}:${h}:${x0}:${y0},${hide}[${id}c]`, `[${id}a][${id}c]overlay=x=${x0}:y=${y0}:${enable}[${id}]`);
		cur = id;
	});
	return cur;
}

/**
 * The project as an ffmpeg command: each clip an input trimmed to what it plays (plus transition
 * overlap), scaled and placed as `videoFrameAt` places it, faded, and overlaid on a background in
 * track order between its start and end; titles with `drawtext`; sound delayed into place, faded,
 * mixed and trimmed to the project's length. Render on a server or with ffmpeg.wasm.
 */
export function toVideoFfmpeg(project: VideoProject, options: VideoFfmpegOptions = {}): VideoFfmpegExport {
	return buildFfmpeg(project, options, false);
}

/**
 * The first pass of a two-pass loudness normalisation: an ffmpeg command that mixes only the sound,
 * as `toVideoFfmpeg` would, and prints its loudness as JSON on stderr instead of writing a file.
 * Read it with `parseVideoLoudnessMeasurement` and pass it as `loudness.measured` to
 * `toVideoFfmpeg`. Throws when nothing on the timeline makes a sound.
 */
export function toVideoLoudnessMeasure(project: VideoProject, options: Pick<VideoFfmpegOptions, 'resolve' | 'loudness'> = {}): VideoFfmpegExport {
	return buildFfmpeg(project, { ...options, loudness: { ...options.loudness, measured: undefined } }, true);
}

function buildFfmpeg(project: VideoProject, options: VideoFfmpegOptions, measure: boolean): VideoFfmpegExport {
	const notes: string[] = [];
	const assets = videoAssetMap(project);
	const sequences = videoSequenceMap(project);
	const D = videoProjectDuration(project);
	if (D <= 0) throw new Error('The project has no clips, so there is nothing to render.');
	const W = even(project.width);
	const H = even(project.height);
	const fps = project.fps;
	const inputs: string[][] = [];
	const frames = measure ? undefined : options.frames;
	if (!measure && !frames) {
		const effects = videoFfmpegUnsupportedEffects(project);
		if (effects.length) {
			const list = effects
				.slice(0, 5)
				.map((u) => `${u.kind === 'generator' ? 'effect clip' : u.kind === 'transition' ? 'the transition into' : 'an effect on'} "${u.clip}" (${u.name ?? u.effect})`)
				.join(', ');
			throw new Error(
				`ffmpeg cannot draw provider effects, and this project uses ${effects.length}: ${list}${effects.length > 5 ? ', ...' : ''}. Render the picture frame by frame with renderVideoFrameExact (the preview's drawing, with the effects provider) to PNGs or raw RGBA and pass them as frames: { input: "frames/%06d.png" } (or { input: "pipe:0", format: "rawvideo" }); ffmpeg still mixes the sound. Or turn the effects off.`
			);
		}
	}
	if (!measure && !frames) {
		const features = videoFfmpegUnsupportedFeatures(project);
		if (features.length)
			throw new Error(
				`ffmpeg's filters cannot draw ${features.slice(0, 5).join('; ')}${features.length > 5 ? '; ...' : ''}. Render the picture frame by frame with renderVideoFrameExact (the preview's drawing) to PNGs or raw RGBA and pass them as frames: { input: "frames/%06d.png" }; ffmpeg still mixes the sound. Or remove the mask, or keep adjustment clips to a full-opacity grade over what is underneath or the whole frame.`
			);
	}
	// With a frame style the output is the style's size; frames rendered by the exact drawing are already that size.
	const frameStyle = resolveVideoFrameStyle(project);
	const OW = frameStyle ? even(frameStyle.width) : W;
	const OH = frameStyle ? even(frameStyle.height) : H;
	if (frames) {
		if (frames.format === 'rawvideo') inputs.push(['-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${OW}x${OH}`, '-framerate', String(fps), '-i', frames.input]);
		else inputs.push(['-framerate', String(fps), '-i', frames.input]);
	}
	const graph: string[] = measure || frames ? [] : [`color=c=${color(project.background ?? '#000000')}:s=${W}x${H}:r=${fps}:d=${sec(D)},format=yuva420p[base]`];
	let usesDrawtext = false;
	const animated = new Set<string>();
	const ramped = new Set<'sound'>();
	/**
	 * A ramped picture: each source frame moved to the clip time where the ramp first shows it (the
	 * ramp's inverse, as straight lines), `fps` repeating frames through slow stretches and freezes,
	 * and `tpad` holding the first and last frames before and after the ramp (and through handles).
	 */
	const rampedPicture = (remap: VideoKeyframes, lead: number, end: number): string[] => {
		const pts = videoTimeRemapBreakpoints(remap, 2000 / fps);
		const first = pts[0];
		const last = pts[pts.length - 1];
		const s = `(T*1000+${fmtMs(first.v)})`;
		let e = fmtMs(last.t - first.t);
		for (let i = pts.length - 2; i >= 0; i--) {
			const a = pts[i];
			const b = pts[i + 1];
			if (b.v - a.v < 1e-6) continue; // a freeze: its frames come from the next stretch
			e = `if(lt(${s},${fmtMs(b.v)}),${fmtMs(a.t - first.t)}+(${s}-${fmtMs(a.v)})*${fmtMs((b.t - a.t) / (b.v - a.v))},${e})`;
		}
		const before = lead + first.t;
		const after = Math.max(0, end - last.t);
		return ['setpts=PTS-STARTPTS', `setpts='(${e})/1000/TB'`, `fps=${fps}`, ...(before > 0.5 || after > 0.5 ? [`tpad=start_mode=clone:start_duration=${sec(before)}:stop_mode=clone:stop_duration=${sec(after + 1000 / fps)}`] : [`tpad=stop_mode=clone:stop_duration=${sec(1000 / fps)}`]), `trim=duration=${sec(lead + end)}`];
	};
	/**
	 * Ramped sound: the ramp cut into straight stretches, each played at its own speed with
	 * `atempo` (silence where it is frozen or slower than a tenth), joined with `concat`, with silence
	 * for the handles and holds around it. Gliding speed changes become small steps.
	 */
	const rampedSound = (remap: VideoKeyframes, input: string, output: string, lead: number, end: number): string[] => {
		const pts = videoTimeRemapBreakpoints(remap, Math.max(80, 2000 / fps));
		const first = pts[0];
		const last = pts[pts.length - 1];
		const n = ak;
		const fmtA = 'aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo';
		const silence = (ms: number) => `anullsrc=r=48000:cl=stereo,atrim=duration=${sec(ms)},${fmtA}`;
		const pieces: string[] = [];
		const out: string[] = [];
		const parts: string[] = [];
		if (lead + first.t > 0.5) parts.push(silence(lead + first.t));
		const played: { from: number; to: number; speed: number }[] = [];
		for (let i = 0; i + 1 < pts.length; i++) {
			const dt = pts[i + 1].t - pts[i].t;
			if (dt < 0.5) continue;
			const speed = (pts[i + 1].v - pts[i].v) / dt;
			if (speed < 0.1) parts.push(silence(dt));
			else {
				played.push({ from: pts[i].v - first.v, to: pts[i + 1].v - first.v, speed });
				parts.push(`#${played.length - 1}`);
			}
		}
		if (end - last.t > 0.5) parts.push(silence(end - last.t));
		if (played.length) out.push(`[${input}]asplit=${played.length}${played.map((_, k) => `[r${n}s${k}]`).join('')}`);
		parts.forEach((p, k) => {
			const label = `[r${n}p${k}]`;
			if (p.startsWith('#')) {
				const piece = played[Number(p.slice(1))];
				out.push(`[r${n}s${p.slice(1)}]atrim=start=${sec(piece.from)}:end=${sec(piece.to)},asetpts=PTS-STARTPTS,${atempo(piece.speed).join(',') || 'anull'},${fmtA}${label}`);
			} else out.push(`${p}${label}`);
			pieces.push(label);
		});
		out.push(`${pieces.join('')}concat=n=${pieces.length}:v=0:a=1${output}`);
		return out;
	};
	const blended = new Set<VideoBlendMode>();
	let k = 0;
	// Keyframes become piecewise-linear expressions; eased segments get a breakpoint every two frames.
	const step = 2000 / fps;
	const expr = (prop: VideoAnimatable | undefined, clipTime: string, fallback: number, what: string) => {
		if (isVideoKeyframes(prop)) animated.add(what);
		return videoKeyframeFfmpegExpr(prop, clipTime, fallback, step);
	};
	const input = (clip: VideoClip & { type: 'media' }, asset: VideoAsset, lead: number, tail: number) => {
		const speed = videoClipSpeed(clip);
		const src = options.resolve ? options.resolve(asset) : asset.src;
		const span = clip.duration + lead + tail;
		if (asset.kind === 'image') inputs.push(['-loop', '1', '-framerate', String(fps), '-t', sec(span), '-i', src]);
		else if (clip.timeRemap) {
			// A ramp reads just the source it plays (plus a frame); it holds its ends for any handles.
			const { from, to } = videoTimeRemapSpan(clip.timeRemap);
			inputs.push(['-ss', sec((clip.in ?? 0) + from), '-t', sec(to - from + 1000 / fps), '-i', src]);
		} else inputs.push(['-ss', sec((clip.in ?? 0) - lead * speed), '-t', sec(span * speed), '-i', src]);
		return inputs.length - 1;
	};
	let ak = 0;
	let q = 0;
	let layoutUsed = false;
	/**
	 * Lays `tracks` back to front on the stream `base` (`length` ms long, in the tracks' own time; none
	 * when no picture is needed) and makes each clip's sound, delayed into place in that time. A
	 * compound clip builds its sequence the same way, one level in.
	 */
	/**
	 * An adjustment clip's grade (and LUT) on the composite so far, only while it plays: each filter
	 * gets `enable`, so the stream passes unchanged outside the clip.
	 */
	const adjust = (cur: string, clip: VideoAdjustmentClip): string => {
		const enable = `enable='between(t,${sec(clip.start)},${sec(videoClipEnd(clip))})'`;
		const steps = videoGradeFfmpegFilters(clip.grade).map((f) => `${f}:${enable}`);
		const lut = normalizeVideoGradeLut(clip.grade?.lut);
		if (lut) {
			const path = options.resolveLut ? options.resolveLut(lut.src) : lut.src;
			if (/^(blob|data|https?):/i.test(path)) notes.push(`ffmpeg's lut3d reads only local files, and adjustment clip "${clip.id}"'s LUT is "${path.slice(0, 80)}"; save it and pass resolveLut to give its path.`);
			steps.push('format=gbrap', `lut3d=file=${ffmpegFilterValue(path)}:interp=tetrahedral:${enable}`);
			if (lut.preserveSkinTones) notes.push(`Adjustment clip "${clip.id}"'s LUT protects skin tones in the preview, which ffmpeg's lut3d cannot; render frames with renderVideoFrameExact to keep it.`);
		}
		if (!steps.length) return cur;
		const next = `adj${k++}`;
		graph.push(`[${cur}]format=rgba,${steps.join(',')},format=yuva420p[${next}]`);
		return next;
	};
	/**
	 * One part of a luma-map transition's mask (#654) as a full-frame gbrap stream labelled `label`:
	 * the map on its grid (procedural in `geq`, the same values as `videoLumaMapGrid`, or an image
	 * input made grey), the part's ramps at the progress through `from`–`to` (ms), then stretched
	 * over the frame, the mask in every plane, alpha too, for `maskedmerge`. Null (with a note) when
	 * the map's image is missing.
	 */
	const lumaMask = (l: ReturnType<typeof resolveVideoLuma>, part: 'reveal' | 'border', label: string, clipId: string, from: number, to: number, length: number): string | null => {
		const grid = videoLumaGridSize(project.width, project.height);
		let head: string;
		let value: string;
		if (l.map === 'image') {
			const asset = assets.get(l.asset ?? '');
			if (!asset) {
				if (part === 'reveal') notes.push(`The luma-map transition into "${clipId}" reads asset "${l.asset}", which is missing, so it cuts at the start of the transition instead.`);
				return null;
			}
			const src = options.resolve ? options.resolve(asset) : asset.src;
			if (/^(blob|data):/i.test(src)) notes.push(`ffmpeg cannot open the luma map "${src.slice(0, 60)}" of the transition into "${clipId}"; save it and pass resolve to give its path.`);
			const index = inputs.length;
			inputs.push(['-loop', '1', '-framerate', String(fps), '-t', sec(length), '-i', src]);
			head = `[${index}:v]scale=${grid.width}:${grid.height},format=gray,`;
			value = 'lum(X,Y)/255';
			if (part === 'reveal') notes.push(`The luma-map transition into "${clipId}" reads its image's brightness through ffmpeg's grey conversion, which weighs the colours a little differently from the preview.`);
		} else {
			head = `color=c=black:s=${grid.width}x${grid.height}:r=${fps}:d=${sec(length)},format=gray,`;
			value = videoLumaFfmpegMapExpr(l, `((X+0.5)*${project.width / grid.width})`, `((Y+0.5)*${project.height / grid.height})`, project.width, project.height)!;
		}
		const alpha = part === 'border' ? (parseVideoHexColor(l.borderColor)?.a ?? 1) : 1;
		graph.push(
			`${head}geq=lum='${videoLumaFfmpegMaskExpr(l, part, value, from / 1000, to / 1000, alpha)}',scale=${W}:${H}:flags=bilinear,split[${label}a][${label}b]`,
			`[${label}a]format=gbrp[${label}c]`,
			`[${label}c][${label}b]alphamerge[${label}]`
		);
		return label;
	};
	const compose = (tracks: readonly VideoTrack[], base: string | null, length: number, scope: { within: string[]; picture: boolean; sound: boolean }): { video: string | null; audio: string[] } => {
		let cur = base;
		const sounds: string[] = [];
		/** Adjustment clips over the whole frame: applied once every track is laid. */
		const adjustAll: VideoAdjustmentClip[] = [];
		// Back to front: later tracks are further back.
		for (const track of [...tracks].reverse()) {
			for (const raw of sortedVideoClips(track)) {
				if (raw.type === 'adjustment') {
					if (!scope.picture || track.kind !== 'video' || track.hidden) continue;
					if ((raw.scope ?? 'underneath') === 'all') adjustAll.push(raw);
					else if (cur) cur = adjust(cur, raw);
					continue;
				}
				// Entrance and exit animations go out as keyframes on opacity and the transform, after
				// any elastic stretch and reference frame size (#650).
				const clip = videoClipAsPlayed(raw, project);
				const { lead, tail } = videoClipOverhang(track, clip);
				const t0 = clip.start - lead;
				const span = clip.duration + lead + tail;
				const end = videoClipEnd(clip);
				const asset = clip.type === 'media' ? assets.get(clip.asset) : undefined;
				if (clip.type === 'media' && !asset) {
					notes.push(`Clip "${clip.id}" was left out: its asset "${clip.asset}" is missing.`);
					continue;
				}
				const shows = scope.picture && track.kind === 'video' && !track.hidden;
				// A compound is its sequence built as a sub-graph: the picture on a transparent full frame
				// and the sound as one mix, both cut to what the compound plays (plus transition overlap).
				let compound: { picture: string | null; sound: string | null } | null = null;
				if (clip.type === 'sequence') {
					const seq = sequences.get(clip.sequence);
					if (!seq || scope.within.includes(seq.id)) {
						notes.push(`Compound clip "${clip.id}" was left out: its sequence "${clip.sequence}" ${seq ? 'contains itself' : 'is missing'}.`);
						continue;
					}
					const from = (clip.in ?? 0) - lead;
					if (from < -0.5) notes.push(`Compound clip "${clip.id}"'s transition needs ${Math.round(-from)} ms of sequence "${seq.id}" before its start, which is not there; it shows nothing then.`);
					const length = Math.max(videoSequenceDuration(seq), from + span);
					const hears = scope.sound && !clip.muted && !track.muted;
					const n = q++;
					const nestedBase = shows ? `nb${n}` : null;
					if (nestedBase) graph.push(`color=c=black@0:s=${W}x${H}:r=${fps}:d=${sec(length)},format=yuva420p[${nestedBase}]`);
					const sub = compose(seq.tracks, nestedBase, length, { within: [...scope.within, seq.id], picture: shows, sound: hears });
					compound = { picture: null, sound: null };
					if (sub.video) {
						graph.push(`[${sub.video}]trim=start=${sec(Math.max(0, from))}:duration=${sec(span)},setpts=PTS-STARTPTS[sq${n}]`);
						compound.picture = `[sq${n}]`;
					}
					if (sub.audio.length) {
						graph.push(`${sub.audio.join('')}amix=inputs=${sub.audio.length}:normalize=0:duration=longest,apad,atrim=start=${sec(Math.max(0, from))}:end=${sec(from + span)}[sm${n}]`);
						compound.sound = `[sm${n}]`;
					}
				}
				let index: number | undefined;
				if (shows && asset && asset.kind !== 'audio') index = input(clip as VideoClip & { type: 'media' }, asset, lead, tail);
				const audible = clip.type === 'sequence' ? !!compound?.sound : videoAssetHasSound(asset);
				if (scope.sound && audible && (clip.type === 'media' || clip.type === 'sequence') && !clip.muted && !track.muted) {
					const trackGain = track.volume ?? 1;
					const volume = isVideoKeyframes(clip.volume) ? `volume='${trackGain}*(${expr(clip.volume, `(t*1000${lead ? `-${Math.round(lead)}` : ''})`, 1, 'volume')})':eval=frame` : `volume=${(clip.volume ?? 1) * trackGain}`;
					const ramp = clip.type === 'media' ? clip.timeRemap : undefined;
					const ai = compound ? -1 : (index ?? input(clip as VideoClip & { type: 'media' }, asset!, lead, tail));
					let source = compound?.sound ?? `[${ai}:a]`;
					if (ramp) {
						source = `[r${ak}]`;
						graph.push(...rampedSound(ramp, `${ai}:a`, source, lead, clip.duration + tail));
						ramped.add('sound');
					}
					const chain = [...(ramp ? [] : ['asetpts=PTS-STARTPTS', ...atempo(videoClipSpeed(clip))]), volume];
					const before = clip.transition ? videoClipBefore(track, clip) : null;
					const next = sortedVideoClips(track).find((c) => c !== clip && Math.abs(c.start - end) < 0.5 && c.transition);
					const inCurve = clip.transition ? afadeCurve(videoTransitionAudioCurve(clip.transition)) : '';
					const outCurve = next ? afadeCurve(videoTransitionAudioCurve(next.transition!)) : '';
					if (lead) chain.push(`afade=t=in:st=0:d=${sec(2 * lead)}${inCurve}`);
					if (tail) chain.push(`afade=t=out:st=${sec(span - 2 * tail)}:d=${sec(2 * tail)}${outCurve}`);
					if (before && clip.transition!.type === 'dip') chain.push(`afade=t=in:st=0:d=${sec(clip.transition!.duration / 2)}${inCurve}`);
					if (next?.transition!.type === 'dip') chain.push(`afade=t=out:st=${sec(span - next.transition!.duration / 2)}:d=${sec(next.transition!.duration / 2)}${outCurve}`);
					if (clip.fadeIn) chain.push(`afade=t=in:st=${sec(lead)}:d=${sec(clip.fadeIn)}${afadeCurve(clip.fadeInCurve)}`);
					if (clip.fadeOut) chain.push(`afade=t=out:st=${sec(lead + clip.duration - clip.fadeOut)}:d=${sec(clip.fadeOut)}${afadeCurve(clip.fadeOutCurve)}`);
					chain.push(`adelay=${Math.round(t0)}:all=1`);
					graph.push(`${source}${chain.join(',')}[a${ak}]`);
					sounds.push(`[a${ak++}]`);
				}
				if (!shows || (compound && !compound.picture)) continue;
				const enable = `enable='between(t,${sec(t0)},${sec(t0 + span)})'`;
				const next = `v${k++}`;
				// Clip time (ms) in a filter's `t`: timeline time on the composite, time from t0 on the clip's own chain.
				const onTimeline = `(t*1000-${Math.round(clip.start)})`;
				const onChain = (v: string) => `(${v}*1000${lead ? `-${Math.round(lead)}` : ''})`;
				const tf = clip.transform;
				const moving = VIDEO_TRANSFORM_PROPERTIES.some((p) => isVideoKeyframes(tf?.[p]));
				if (clip.type === 'text' && clip.caption && track.captions?.reveal === 'word' && options.titleImage) notes.push(`Caption "${clip.id}" goes out a line at a time: a title image cannot reveal its words one by one (leave titleImage out to reveal them with drawtext).`);
				if (clip.type === 'text' && options.titleImage) {
					// A title image has its transform baked in, unless the transform moves: then the image is drawn unplaced and moved here.
					inputs.push(['-loop', '1', '-framerate', String(fps), '-t', sec(span), '-i', options.titleImage(moving ? { ...clip, transform: undefined } : clip, { width: project.width, height: project.height })]);
					index = inputs.length - 1;
				} else if (clip.type === 'text') {
					usesDrawtext = true;
					if (scope.within.length) notes.push(`Title "${clip.id}" is inside a compound clip and drawn with drawtext, which leaves the sequence's transparent areas transparent, so it shows only over pictures in the sequence; pass titleImage to draw it anywhere.`);
					const op = isVideoKeyframes(clip.opacity) ? `clip(${expr(clip.opacity, onTimeline, 1, 'opacity')},0,1)` : String(clip.opacity ?? 1);
					const alpha = [op, clip.fadeIn ? `min(1,(t-${sec(clip.start)})/${sec(clip.fadeIn)})` : '', clip.fadeOut ? `min(1,(${sec(end)}-t)/${sec(clip.fadeOut)})` : ''].filter(Boolean).join('*');
					// An anchored title sits against its side inside the margin, its box (when it has one) too.
					const inset = Math.round((clip.margin ?? 0) + (clip.background ? (clip.fontSize ?? 64) / 2 : 0));
					const anchor = clip.anchor ?? 'center';
					const coord = (axis: 'x' | 'y') => {
						const v = tf?.[axis];
						const low = axis === 'x' ? anchor === 'left' || anchor.endsWith('-left') : anchor.startsWith('top');
						const high = axis === 'x' ? anchor === 'right' || anchor.endsWith('-right') : anchor.startsWith('bottom');
						const base = low ? String(inset) : high ? `${axis === 'x' ? 'w-text_w' : 'h-text_h'}-${inset}` : `(${axis === 'x' ? 'w-text_w' : 'h-text_h'})/2`;
						return isVideoKeyframes(v) ? `${axis}='${base}+(${expr(v, onTimeline, 0, 'position')})'` : `${axis}=${base}+${v ?? 0}`;
					};
					const fontSize = clip.fontSize ?? 64;
					// A caption revealed word by word (#557) goes out as one drawtext per word said, each showing the words so far.
					const reveal = clip.caption && track.captions ? videoCaptionFfmpegSteps(clip, track.captions) : null;
					if (reveal && !reveal.steps) notes.push(reveal.reason);
					else if (reveal?.steps && (track.captions?.wordEntrance ?? 'appear') !== 'appear') notes.push(`Caption "${clip.id}"'s words appear at once in the export, without their "${track.captions!.wordEntrance}" entrance (drawtext draws each step whole).`);
					const steps = reveal?.steps ?? null;
					const opts = [
						`text=${ffmpegFilterValue(clip.text)}`,
						options.fontFile ? `fontfile=${ffmpegFilterValue(options.fontFile)}` : `font=${ffmpegFilterValue(clip.fontFamily ?? 'sans-serif')}`,
						isVideoKeyframes(tf?.scale) ? `fontsize='${fontSize}*(${expr(tf.scale, onTimeline, 1, 'scale')})'` : `fontsize=${Math.round(fontSize * ((tf?.scale as number | undefined) ?? 1))}`,
						`fontcolor=${color(clip.color ?? '#ffffff')}`,
						coord('x'),
						coord('y'),
						`alpha='${alpha}'`,
						...(clip.background ? ['box=1', `boxcolor=${color(clip.background)}`, `boxborderw=${Math.round((clip.fontSize ?? 64) / 2)}`] : []),
						`enable='between(t,${sec(clip.start)},${sec(end)})'`
					];
					if (tf?.rotation) notes.push(`Title "${clip.id}" is drawn without its rotation (drawtext cannot rotate).`);
					if (videoGradeFfmpegFilters(clip.grade).length || normalizeVideoGradeLut(clip.grade?.lut)) notes.push(`Title "${clip.id}" is drawn without its grade (drawtext draws straight onto the picture); pass titleImage to grade titles.`);
					if (clip.blend && clip.blend !== 'normal') notes.push(`Title "${clip.id}" is drawn without its blend mode (drawtext draws straight onto the picture); pass titleImage to blend titles.`);
					if (steps?.length) {
						// Each step only while its words are the latest (half-open, so two steps never draw at once).
						const chain = steps.map((st) => `drawtext=${opts.map((o) => (o.startsWith('text=') ? `text=${ffmpegFilterValue(st.text)}` : o.startsWith('enable=') ? `enable='gte(t,${sec(st.from)})*lt(t,${sec(st.to)})'` : o)).join(':')}`);
						graph.push(`[${cur}]${chain.join(',')}[${next}]`);
					} else graph.push(`[${cur}]drawtext=${opts.join(':')}[${next}]`);
					cur = next;
					continue;
				}
				// A compound's picture is its sequence's whole frame, the project's size.
				const size = asset ? { width: asset.width ?? project.width, height: asset.height ?? project.height } : { width: project.width, height: project.height };
				// A title image already has the title placed (and turned) in a full frame, unless its transform moves.
				const placed = clip.type === 'text' && !moving ? undefined : tf;
				// Keyframed fields are left out of the fitted rect and animated by the filters below.
				const still = Object.fromEntries(Object.entries(placed ?? {}).filter(([, v]) => !isVideoKeyframes(v)));
				const fitMode = clip.type === 'text' ? 'fill' : (clip.fit ?? (clip.type === 'media' || clip.type === 'sequence' ? 'contain' : 'fill'));
				const rect = placeVideoRect(project, size, fitMode, still);
				// Layout ranges (#556) on the project's own tracks: the clip's steady placement in each stretch.
				const segments = !scope.within.length && videoClipHasLayout(project, track.id, clip.id) ? videoLayoutSegments(project, track.id, clip.id, placeVideoRect(project, size, fitMode), t0, t0 + span) : null;
				const laidOut = !!segments?.some((g) => g.placement !== null);
				const chain: string[] = [];
				let source: string;
				if (clip.type === 'color') source = `color=c=${color(clip.color)}:s=${even(rect.width)}x${even(rect.height)}:r=${fps}:d=${sec(span)}`;
				else if (compound?.picture) {
					source = compound.picture;
					chain.push(`scale=${even(rect.width)}:${even(rect.height)}`);
				} else {
					source = `[${index}:v]`;
					if (clip.type === 'media' && clip.regions?.length && asset) {
						// The input starts at `begin` ms of the source (an image loops from the clip's lead).
						const speed = videoClipSpeed(clip);
						const begin = clip.timeRemap ? (clip.in ?? 0) + videoTimeRemapSpan(clip.timeRemap).from : (clip.in ?? 0) - lead * speed;
						const window = (from: number, to: number): [number, number] | null => {
							const a = asset.kind === 'image' ? ((from - (clip.in ?? 0)) / speed + lead) : from - begin;
							const b = asset.kind === 'image' ? ((to - (clip.in ?? 0)) / speed + lead) : to - begin;
							return b > 0 ? [Math.max(0, a), b] : null;
						};
						source = `[${videoRegionFfmpeg(graph, notes, `${index}:v`, clip, { width: asset.width ?? project.width, height: asset.height ?? project.height }, window, `m${next}`)}]`;
					}
					if (clip.type === 'media' && clip.timeRemap) chain.push(...rampedPicture(clip.timeRemap, lead, clip.duration + tail), `scale=${even(rect.width)}:${even(rect.height)}`);
					else chain.push(`setpts=${videoClipSpeed(clip) !== 1 ? `(PTS-STARTPTS)/${videoClipSpeed(clip)}` : 'PTS-STARTPTS'}`, `fps=${fps}`, `scale=${even(rect.width)}:${even(rect.height)}`);
				}
				const grade = videoGradeFfmpegFilters(clip.grade);
				if (grade.length) chain.push('format=rgba', ...grade);
				const lut = normalizeVideoGradeLut(clip.grade?.lut);
				if (lut) {
					// The LUT runs on planar RGB after the other steps; at part strength the graded picture is
					// split and the LUT's result laid over it at that opacity (a straight mix).
					chain.push('format=gbrap');
					const path = options.resolveLut ? options.resolveLut(lut.src) : lut.src;
					if (/^(blob|data|https?):/i.test(path)) notes.push(`ffmpeg's lut3d reads only local files, and clip "${clip.id}"'s LUT is "${path.slice(0, 80)}"; save it and pass resolveLut to give its path.`);
					const file = ffmpegFilterValue(path);
					const into = `q${next}`;
					graph.push(`${source.startsWith('[') ? source : `${source},`}${chain.join(',')}[${into}]`);
					const lut3d = `lut3d=file=${file}:interp=tetrahedral`;
					if (lut.preserveSkinTones) notes.push(`Clip "${clip.id}"'s LUT protects skin tones in the preview, which ffmpeg's lut3d cannot; render frames with renderVideoFrameExact to keep it.`);
					if ((lut.strength ?? 1) >= 1) graph.push(`[${into}]${lut3d}[r${next}]`);
					else graph.push(`[${into}]split[o${next}][p${next}]`, `[p${next}]${lut3d}[s${next}]`, `[s${next}][o${next}]blend=all_mode=normal:all_opacity=${lut.strength}[r${next}]`);
					source = `[r${next}]`;
					chain.length = 0;
				}
				chain.push('format=yuva420p');
				if (isVideoKeyframes(clip.opacity)) chain.push(`geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='alpha(X,Y)*clip(${expr(clip.opacity, onChain('T'), 1, 'opacity')},0,1)'`);
				else if (clip.opacity !== undefined && clip.opacity < 1) chain.push(`colorchannelmixer=aa=${clip.opacity}`);
				if (clip.fadeIn) chain.push(`fade=t=in:st=${sec(lead)}:d=${sec(clip.fadeIn)}:alpha=1`);
				if (clip.fadeOut) chain.push(`fade=t=out:st=${sec(lead + clip.duration - clip.fadeOut)}:d=${sec(clip.fadeOut)}:alpha=1`);
				if (lead && clip.transition!.type === 'crossfade') chain.push(`fade=t=in:st=0:d=${sec(2 * lead)}:alpha=1`);
				if (lead && clip.transition!.type === 'wipe') {
					const d = sec(2 * lead);
					const p = `min(1,T/${d})`;
					const dir = clip.transition!.direction ?? 'right';
					const test = dir === 'right' ? `lt(X,W*${p})` : dir === 'left' ? `gt(X,W*(1-${p}))` : dir === 'down' ? `lt(Y,H*${p})` : `gt(Y,H*(1-${p}))`;
					chain.push(`geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(${test},alpha(X,Y),0)'`);
				}
				if (lead && clip.transition!.type === 'iris') {
					// The circle is on the frame's centre: in the picture's own pixels, offset by where it sits.
					const r = videoIrisRadius({ width: W, height: H }, 1);
					chain.push(`geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='if(lte(hypot(X+${Math.round(rect.x)}-${W / 2},Y+${Math.round(rect.y)}-${H / 2}),${Math.round(r)}*min(1,T/${sec(2 * lead)})),alpha(X,Y),0)'`);
				}
				const rotation = placed?.rotation;
				if (isVideoKeyframes(rotation)) chain.push(`rotate=a='(${expr(rotation, onChain('t'), 0, 'rotation')})*PI/180':c=black@0:ow='hypot(iw,ih)':oh=ow`);
				else if (rotation) chain.push(`rotate=${rotation}*PI/180:c=black@0:ow=rotw(${rotation}*PI/180):oh=roth(${rotation}*PI/180)`);
				// Animated scale goes last: geq and rotate keep the frame size they first see, so a size that
				// changes before them is frozen. Scaling the turned picture by iw / ih gives the same result.
				if (isVideoKeyframes(placed?.scale)) {
					const s = expr(placed.scale, onChain('t'), 1, 'scale');
					chain.push(`scale=w='max(2,trunc(iw*(${s})/2)*2)':h='max(2,trunc(ih*(${s})/2)*2)':eval=frame`);
				}
				chain.push(`setpts=PTS+${sec(t0)}/TB`);
				const cx = rect.x + rect.width / 2;
				const cy = rect.y + rect.height / 2;
				// Push and slide move the whole picture by a frame, eased as videoTransitionEase does.
				const shifts: Record<'x' | 'y', string[]> = { x: [], y: [] };
				const shiftBy = (direction: VideoWipeDirection | undefined, from: number, d: number, entering: boolean) => {
					const dir = direction ?? 'right';
					const axis = dir === 'left' || dir === 'right' ? 'x' : 'y';
					const size = axis === 'x' ? W : H;
					const sign = dir === 'left' || dir === 'up' ? -1 : 1;
					const ease = `(1-cos(PI*clip((t-${sec(from)})/${sec(d)},0,1)))/2`;
					shifts[axis].push(`${sign * size}*(${ease}${entering ? '-1' : ''})`);
				};
				const into = lead ? clip.transition!.type : undefined;
				if (into === 'push' || into === 'slide') shiftBy(clip.transition!.direction, clip.start - lead, 2 * lead, true);
				const after = tail ? sortedVideoClips(track).find((c) => c !== clip && Math.abs(c.start - end) < 0.5 && c.transition) : undefined;
				if (after?.transition!.type === 'push') shiftBy(after.transition!.direction, end - tail, 2 * tail, false);
				const at = (axis: 'x' | 'y', c: number) => {
					const v = placed?.[axis];
					const extra = shifts[axis].map((s) => `+${s}`).join('');
					return isVideoKeyframes(v) ? `${axis}='${Math.round(axis === 'x' ? project.width / 2 : project.height / 2)}+(${expr(v, onTimeline, 0, 'position')})-${axis === 'x' ? 'w' : 'h'}/2${extra}'` : `${axis}='${Math.round(c)}-${axis === 'x' ? 'w' : 'h'}/2${extra}'`;
				};
				graph.push(`${source.startsWith('[') ? source : `${source},`}${chain.join(',')}[l${next}]`);
				// A luma-map transition (#654) is mixed on the composite: the border band merged over what is
				// beneath, the incoming clip laid over a copy of that, and the two merged through the reveal mask.
				let lumaUnder: string | null = null;
				if (lead && clip.transition!.type === 'luma-map' && cur) {
					const l = resolveVideoLuma(clip.transition!.luma);
					const border = l.borderWidth > 0 ? lumaMask(l, 'border', `${next}lb`, clip.id, clip.start - lead, clip.start + lead, length) : null;
					if (border) {
						const c = parseVideoHexColor(l.borderColor)!;
						const hex = `#${[c.r, c.g, c.b].map((x) => x.toString(16).padStart(2, '0')).join('')}`;
						graph.push(`color=c=${color(hex)}:s=${W}x${H}:r=${fps}:d=${sec(length)},format=gbrap[${next}lc]`, `[${cur}]format=gbrap[${next}lp]`, `[${next}lp][${next}lc][${border}]maskedmerge[${next}lq]`);
						cur = `${next}lq`;
					}
					graph.push(`[${cur}]split[${next}lu][${next}lv]`);
					cur = `${next}lu`;
					lumaUnder = `${next}lv`;
				}
				if (laidOut) {
					// The clip on a transparent full frame as it is placed (zooms and all), then each steady
					// stretch of the layout: the slot's part of that frame cropped, scaled into the slot,
					// its corners cut with a geq alpha, and laid over while the stretch plays.
					layoutUsed = true;
					if (clip.blend && clip.blend !== 'normal') notes.push(`Clip "${clip.id}" is placed by a layout, and the export draws it without its "${clip.blend}" blend mode.`);
					const shown = segments!.filter((g) => g.placement !== 'hidden');
					if (shown.length) {
						graph.push(`color=c=black@0:s=${W}x${H}:r=${fps}:d=${sec(length)},format=yuva420p[lt${next}]`);
						graph.push(`[lt${next}][l${next}]overlay=${at('x', cx)}:${at('y', cy)}:eof_action=pass:${enable}${shown.length > 1 ? `,split=${shown.length}${shown.map((_, j) => `[ls${next}_${j}]`).join('')}` : `[ls${next}_0]`}`);
						let under = cur;
						shown.forEach((g, j) => {
							const out = j === shown.length - 1 ? next : `lo${next}_${j}`;
							const during = `enable='gte(t,${sec(g.from)})*lt(t,${sec(g.to)})'`;
							const p = g.placement;
							if (!p || p === 'hidden') graph.push(`[${under}][ls${next}_${j}]overlay=0:0:eof_action=pass:${during}[${out}]`);
							else {
								// The slot in the clip's full frame, kept inside that frame.
								const win = p.window;
								const x0 = Math.max(0, Math.floor((win.x - p.dx) / p.scale + 1e-6));
								const y0 = Math.max(0, Math.floor((win.y - p.dy) / p.scale + 1e-6));
								const x1 = Math.min(W, Math.ceil((win.x + win.width - p.dx) / p.scale - 1e-6));
								const y1 = Math.min(H, Math.ceil((win.y + win.height - p.dy) / p.scale - 1e-6));
								const px = Math.round(x0 * p.scale + p.dx);
								const py = Math.round(y0 * p.scale + p.dy);
								const pw = even((x1 - x0) * p.scale);
								const ph = even((y1 - y0) * p.scale);
								const corners = p.radius > 0.5 ? `,format=yuva420p,geq=lum='lum(X,Y)':cb='cb(X,Y)':cr='cr(X,Y)':a='alpha(X,Y)*${videoRoundedRectExpr(win.x - px, win.y - py, win.width, win.height, p.radius)}'` : '';
								graph.push(`[ls${next}_${j}]crop=${Math.max(2, x1 - x0)}:${Math.max(2, y1 - y0)}:${x0}:${y0},scale=${pw}:${ph}${corners}[lp${next}_${j}]`);
								graph.push(`[${under}][lp${next}_${j}]overlay=x=${px}:y=${py}:eof_action=pass:${during}[${out}]`);
							}
							under = out;
						});
						// Hidden throughout: the picture is still read (its label must be used), but never shown.
					} else graph.push(`[${cur}][l${next}]overlay=0:0:eof_action=pass:enable='0'[${next}]`);
				} else if (clip.blend && clip.blend !== 'normal') {
					// Place the layer on a transparent full frame, blend that with the composite in RGB, then
					// lay the blend over the composite through the layer's own alpha (its opacity and fades).
					graph.push(`color=c=black@0:s=${W}x${H}:r=${fps}:d=${sec(length)},format=yuva420p[t${next}]`);
					// Inside a sequence the backdrop can be transparent, and where it is the layer shows
					// unblended (CSS: (1 − backdrop alpha) × layer + backdrop alpha × blend).
					const clear = scope.within.length > 0;
					graph.push(`[t${next}][l${next}]overlay=${at('x', cx)}:${at('y', cy)}:eof_action=pass:${enable},format=gbrap,split${clear ? `=3` : ''}[f${next}][g${next}]${clear ? `[h${next}]` : ''}`);
					graph.push(`[${cur}]format=gbrap,split${clear ? `=3` : ''}[c${next}][d${next}]${clear ? `[e${next}]` : ''}`);
					// ffmpeg's dodge and burn divide by the first ("top") input, the others test it: measured against
					// the CSS formulas, dodge and burn match with the layer first, the rest with the composite first.
					const layerFirst = clip.blend === 'color-dodge' || clip.blend === 'color-burn';
					graph.push(`${layerFirst ? `[f${next}][c${next}]` : `[c${next}][f${next}]`}blend=all_mode=${FFMPEG_BLEND[clip.blend]}[b${next}]`);
					graph.push(`[g${next}]alphaextract[m${next}]`);
					if (clear) {
						graph.push(`[e${next}]alphaextract[ea${next}]`);
						graph.push(`[b${next}][ea${next}]alphamerge[bb${next}]`);
						graph.push(`[h${next}]format=gbrp[ho${next}]`);
						graph.push(`[ho${next}][bb${next}]overlay=format=gbrp[bm${next}]`);
						graph.push(`[bm${next}][m${next}]alphamerge[x${next}]`);
					} else graph.push(`[b${next}][m${next}]alphamerge[x${next}]`);
					graph.push(`[d${next}][x${next}]overlay=format=gbrp,format=yuva420p[${next}]`);
					blended.add(clip.blend);
				} else graph.push(`[${cur}][l${next}]overlay=${at('x', cx)}:${at('y', cy)}:eof_action=pass:${enable}[${next}]`);
				cur = next;
				if (lumaUnder) {
					const reveal = lumaMask(resolveVideoLuma(clip.transition!.luma), 'reveal', `${next}lr`, clip.id, clip.start - lead, clip.start + lead, length);
					if (reveal) {
						graph.push(`[${lumaUnder}]format=gbrap[${next}lw]`, `[${next}]format=gbrap[${next}lx]`, `[${next}lw][${next}lx][${reveal}]maskedmerge,format=yuva420p[${next}ly]`);
						cur = `${next}ly`;
					} else graph.push(`[${lumaUnder}]nullsink`);
				}
				const before = clip.transition ? videoClipBefore(track, clip) : null;
				if (before && clip.transition!.type === 'dip') {
					const d = clip.transition!.duration;
					const dip = `d${k}`;
					graph.push(`color=c=${color(clip.transition!.color ?? '#000000')}:s=${W}x${H}:r=${fps}:d=${sec(d)},format=yuva420p,fade=t=in:st=0:d=${sec(d / 2)}:alpha=1,fade=t=out:st=${sec(d / 2)}:d=${sec(d / 2)}:alpha=1,setpts=PTS+${sec(clip.start - d / 2)}/TB[l${dip}]`);
					graph.push(`[${cur}][l${dip}]overlay=eof_action=pass:enable='between(t,${sec(clip.start - d / 2)},${sec(clip.start + d / 2)})'[${dip}]`);
					cur = dip;
				}
			}
		}
		for (const clip of adjustAll) if (cur) cur = adjust(cur, clip);
		return { video: cur, audio: sounds };
	};
	const top = compose(project.tracks, measure || frames ? null : 'base', D, { within: [], picture: !measure && !frames, sound: true });
	const audio = top.audio;
	const cur = top.video;
	if (frames) graph.push(`[0:v]scale=${OW}:${OH},format=yuv420p,trim=duration=${sec(D)}[vout]`);
	else if (!measure && frameStyle) graph.push(...framedGraph(frameStyle, cur!, { OW, OH, fps, D, inputs, notes, resolveImage: options.resolveImage }));
	else if (!measure) graph.push(`[${cur}]format=yuv420p[vout]`);
	if (measure && !audio.length) throw new Error('Nothing on the timeline makes a sound, so there is no loudness to measure.');
	const loudness = options.loudness || measure ? `,${loudnormFilter(options.loudness, measure)}` : '';
	if (audio.length) graph.push(`${audio.join('')}amix=inputs=${audio.length}:normalize=0:duration=longest,apad,atrim=0:${sec(D)}${loudness}[aout]`);
	if (!measure && !frames) {
		// The cursor layer (#558) is drawn by the preview's drawing only; ffmpeg's filters leave it out.
		const cursored = [...project.tracks, ...(project.sequences ?? []).flatMap((q) => q.tracks)].flatMap((t) => (t.kind === 'video' && !t.hidden ? t.clips : [])).filter((c) => c.type === 'media' && c.cursor && videoAssetHasPointer(assets.get(c.asset)));
		if (cursored.length)
			notes.push(
				`The cursor layer on ${cursored.map((c) => `"${c.id}"`).slice(0, 5).join(', ')}${cursored.length > 5 ? ', ...' : ''} is not exported by ffmpeg's filters (the recorded cursor still shows); render the picture frame by frame with renderVideoFrameExact to PNGs or raw RGBA and pass them as frames: { input: "frames/%06d.png" } to include it.`
			);
		// Motion blur (#560) is drawn by the preview's drawing only: ffmpeg's filters draw each picture once, sharp.
		if (videoMotionBlurActive(project))
			notes.push(
				'Motion blur is not in ffmpeg\'s filter render, which draws every picture sharp; render the picture frame by frame with renderVideoFrameExact (which blurs moving pictures) to PNGs or raw RGBA and pass them as frames: { input: "frames/%06d.png" } to include it.'
			);
	}
	if (options.loudness && !audio.length) notes.push('Nothing makes a sound, so there was no loudness to normalise.');
	else if (options.loudness && !options.loudness.measured)
		notes.push('Loudness is normalised in one pass, which adjusts the level as it goes; for a fixed gain that keeps the dynamics, run toVideoLoudnessMeasure first and pass its result as loudness.measured.');
	if (allVideoTracks(project).some(({ track: t }) => t.clips.some((c) => c.type === 'media' && assets.get(c.asset)?.kind === 'video' && assets.get(c.asset)?.hasAudio === undefined)))
		notes.push('Video assets are assumed to have sound; set "hasAudio": false on any that do not, or ffmpeg will stop at a missing audio stream.');
	if (animated.size)
		notes.push(`Keyframed ${[...animated].sort().join(', ')} ${animated.size > 1 ? 'are' : 'is'} rendered as straight lines between keys, with eased segments sampled every two frames${animated.has('scale') ? '; animated scale needs ffmpeg 5 or later (scale with eval=frame)' : ''}.`);
	if (layoutUsed && (project.layouts ?? []).some((r) => r.transition))
		notes.push('Layout transitions are cut at the start of each range in ffmpeg\'s filter render (the preview eases them); render frames with renderVideoFrameExact and pass them as frames to keep them.');
	if (layoutUsed && (project.layouts ?? []).some((r) => r.type === 'camera-overlay' && r.overlay?.shrinkWhenZoomed))
		notes.push('The camera bubble keeps its full size through zooms in ffmpeg\'s filter render (shrinkWhenZoomed is drawn by the preview); render frames with renderVideoFrameExact to keep it.');
	if (blended.has('soft-light')) notes.push("ffmpeg's soft-light blend uses a slightly different formula from the browser's, so the render can differ a little from the preview.");
	if (ramped.has('sound')) notes.push('Sound through a speed ramp plays each stretch at its own speed, so a gliding change is heard in small steps (about every 80 ms), and freezes are silent.');
	if (usesDrawtext) notes.push('Titles use drawtext, which needs an ffmpeg built with libfreetype (Homebrew\'s is not: check `ffmpeg -filters | grep drawtext`); pass titleImage to render them as images instead.');
	const filterComplex = graph.join(';');
	if (measure) {
		const args = ['-hide_banner', '-nostats', ...inputs.flat(), '-filter_complex', filterComplex, '-map', '[aout]', '-f', 'null', '-'];
		return { args, command: ['ffmpeg', ...args].map(videoShellQuote).join(' '), filterComplex, duration: D, notes };
	}
	const args = [
		'-y',
		...inputs.flat(),
		'-filter_complex',
		filterComplex,
		'-map',
		'[vout]',
		...(audio.length ? ['-map', '[aout]', '-c:a', options.audioCodec ?? 'aac'] : ['-an']),
		'-c:v',
		options.videoCodec ?? 'libx264',
		...((options.videoCodec ?? 'libx264') === 'libx264' ? ['-crf', String(options.crf ?? 18), '-preset', 'medium'] : []),
		'-pix_fmt',
		'yuv420p',
		'-r',
		String(fps),
		'-t',
		sec(D),
		options.output ?? 'output.mp4'
	];
	return { args, command: ['ffmpeg', ...args].map(videoShellQuote).join(' '), filterComplex, duration: D, notes };
}
