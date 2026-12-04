/**
 * Captions (#557): the words of a track's transcripts, broken into readable lines and shown as
 * title clips on a caption track (a video track with a `captions` style). Each caption carries its
 * words' timings in `caption`, so the renderers can reveal a line word by word, and the export
 * writes SubRip or WebVTT in timeline time.
 *
 * The caption track is linked to its transcripts by regeneration, not by a live binding: the
 * track keeps its rules (`maxChars`, `pauseMs`...), the `source` track it captions and a
 * `signature` of what it was generated from. `planVideoCaptions` is a pure function of the
 * transcripts (mapped through every trim, speed change, ramp and cut by `videoClipTimeOfSource`)
 * and those rules, so regenerating is reproducible, and `videoCaptionsStale` says when a later
 * edit to the transcript or the cut has made the captions out of date. Regenerating replaces the
 * captions on that track as one undo step.
 */
import type { VideoEdit } from './edit.js';
import { videoClipTimeOfSource } from './events.js';
import { videoTranscriptTrack, interpolateVideoTranscriptWords } from './transcript.js';
import { allVideoClipIds, findVideoClip, sortedVideoClips, videoAssetMap, videoClipEnd } from './timeline.js';
import {
	VIDEO_CAPTION_LINE_GROWTHS,
	VIDEO_CAPTION_REVEALS,
	VIDEO_CAPTION_WORD_ENTRANCES,
	VIDEO_TEXT_ANCHORS,
	type VideoCaptionCue,
	type VideoCaptionLineGrowth,
	type VideoCaptionReveal,
	type VideoCaptionStyle,
	type VideoCaptionWordEntrance,
	type VideoProject,
	type VideoTextAnchor,
	type VideoTextClip,
	type VideoTrack
} from './types.js';

export const VIDEO_CAPTION_DEFAULTS = {
	maxChars: 42,
	maxLines: 2,
	maxDuration: 6000,
	pauseMs: 600,
	fontSize: 56,
	fontFamily: 'system-ui, sans-serif',
	fontWeight: 700,
	color: '#ffffff',
	background: 'rgba(0,0,0,0.65)',
	anchor: 'bottom' as VideoTextAnchor,
	margin: 80,
	reveal: 'line' as VideoCaptionReveal,
	wordEntrance: 'appear' as VideoCaptionWordEntrance,
	lineGrowth: 'whole' as VideoCaptionLineGrowth,
	speakerLabels: false
};
export const VIDEO_CAPTION_LIMITS = {
	maxChars: { min: 8, max: 120 },
	maxLines: { min: 1, max: 2 },
	maxDuration: { min: 500, max: 20000 },
	pauseMs: { min: 50, max: 10000 },
	fontSize: { min: 8, max: 400 },
	fontWeight: { min: 100, max: 1000 },
	margin: { min: 0, max: 2000 }
} as const;
/** A caption stays up at least this long when the gap after it allows, ms. */
export const VIDEO_CAPTION_MIN_DURATION = 800;
/** How long a word takes to fade (and slide) in with `wordEntrance` fade or slide, ms. */
export const VIDEO_CAPTION_ENTRANCE_MS = { fade: 150, slide: 220 } as const;

/** Fields that change which captions there are: they take effect when captions are regenerated. */
export const VIDEO_CAPTION_LAYOUT_FIELDS = ['maxChars', 'maxLines', 'maxDuration', 'pauseMs', 'speakerLabels'] as const;
/** Fields that change how captions look: applied to every caption at once. */
export const VIDEO_CAPTION_LOOK_FIELDS = ['fontSize', 'fontFamily', 'fontWeight', 'color', 'background', 'anchor', 'margin'] as const;
/** Fields read from the track while drawing: they change every caption at once. */
export const VIDEO_CAPTION_REVEAL_FIELDS = ['reveal', 'wordEntrance', 'lineGrowth'] as const;
const STYLE_KEYS: string[] = [...VIDEO_CAPTION_LAYOUT_FIELDS, ...VIDEO_CAPTION_LOOK_FIELDS, ...VIDEO_CAPTION_REVEAL_FIELDS, 'source', 'signature'];

export const VIDEO_CAPTION_REVEAL_LABELS: Record<VideoCaptionReveal, string> = { line: 'Whole line', word: 'Word by word' };
export const VIDEO_CAPTION_WORD_ENTRANCE_LABELS: Record<VideoCaptionWordEntrance, string> = { appear: 'Appear', fade: 'Fade', slide: 'Slide up' };
export const VIDEO_CAPTION_LINE_GROWTH_LABELS: Record<VideoCaptionLineGrowth, string> = { whole: 'In place', left: 'From the left', center: 'From the centre' };

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const bad = (path: string, what: string): never => {
	throw new Error(`${path} ${what}.`);
};
const within = (v: unknown, path: string, { min, max }: { min: number; max: number }, integer = false): number | undefined => {
	if (v === undefined) return undefined;
	if (typeof v !== 'number' || !Number.isFinite(v)) return bad(path, 'must be a number');
	if (integer && !Number.isInteger(v)) bad(path, 'must be a whole number');
	if (v < min || v > max) bad(path, `must be between ${min} and ${max}`);
	return v;
};
const text = (v: unknown, path: string, what: string): string | undefined => {
	if (v === undefined) return undefined;
	if (typeof v !== 'string' || !v.trim()) return bad(path, `must be ${what}`);
	return v;
};
const oneOf = <T extends string>(v: unknown, options: readonly T[], path: string): T | undefined => {
	if (v === undefined) return undefined;
	if (!options.includes(v as T)) bad(path, `must be one of ${options.map((o) => `"${o}"`).join(', ')}`);
	return v as T;
};
const compact = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;

// ---------------------------------------------------------------------------------------------
// Style
// ---------------------------------------------------------------------------------------------

/** A caption style from JSON, checked field by field (`path` names the first bad one). `undefined` when there is none. */
export function parseVideoCaptionStyle(v: unknown, path = 'captions'): VideoCaptionStyle | undefined {
	if (v === undefined) return undefined;
	if (!isObj(v)) return bad(path, `must be an object { ${STYLE_KEYS.join(', ')} }`);
	const unknown = Object.keys(v).find((k) => !STYLE_KEYS.includes(k));
	if (unknown) bad(`${path}.${unknown}`, `is not a caption style field; use ${STYLE_KEYS.join(', ')}`);
	const L = VIDEO_CAPTION_LIMITS;
	if (v.speakerLabels !== undefined && typeof v.speakerLabels !== 'boolean') bad(`${path}.speakerLabels`, 'must be true or false');
	return compact({
		maxChars: within(v.maxChars, `${path}.maxChars`, L.maxChars, true),
		maxLines: within(v.maxLines, `${path}.maxLines`, L.maxLines, true),
		maxDuration: within(v.maxDuration, `${path}.maxDuration`, L.maxDuration),
		pauseMs: within(v.pauseMs, `${path}.pauseMs`, L.pauseMs),
		speakerLabels: v.speakerLabels as boolean | undefined,
		fontSize: within(v.fontSize, `${path}.fontSize`, L.fontSize),
		fontFamily: text(v.fontFamily, `${path}.fontFamily`, 'a CSS font family'),
		fontWeight: within(v.fontWeight, `${path}.fontWeight`, L.fontWeight),
		color: text(v.color, `${path}.color`, 'a CSS colour'),
		background: text(v.background, `${path}.background`, 'a CSS colour or "none"'),
		anchor: oneOf(v.anchor, VIDEO_TEXT_ANCHORS, `${path}.anchor`),
		margin: within(v.margin, `${path}.margin`, L.margin),
		reveal: oneOf(v.reveal, VIDEO_CAPTION_REVEALS, `${path}.reveal`),
		wordEntrance: oneOf(v.wordEntrance, VIDEO_CAPTION_WORD_ENTRANCES, `${path}.wordEntrance`),
		lineGrowth: oneOf(v.lineGrowth, VIDEO_CAPTION_LINE_GROWTHS, `${path}.lineGrowth`),
		source: text(v.source, `${path}.source`, 'a track id'),
		signature: text(v.signature, `${path}.signature`, 'a string')
	});
}

/** A caption style with `patch` merged in: `null` removes a field (back to its default). Checked. */
export function mergeVideoCaptionStyle(current: VideoCaptionStyle | undefined, patch: Record<string, unknown>): VideoCaptionStyle {
	const next: Record<string, unknown> = { ...current };
	for (const [k, v] of Object.entries(patch)) {
		if (v === undefined) continue;
		if (v === null) delete next[k];
		else next[k] = v;
	}
	return parseVideoCaptionStyle(next, 'captions') ?? {};
}

export type VideoResolvedCaptionStyle = typeof VIDEO_CAPTION_DEFAULTS;

/** A caption style with every default filled in (without `source` and `signature`). */
export function resolveVideoCaptionStyle(style: VideoCaptionStyle | undefined): VideoResolvedCaptionStyle {
	const { source: _source, signature: _signature, ...rest } = style ?? {};
	return { ...VIDEO_CAPTION_DEFAULTS, ...compact(rest) };
}

/** The title fields a caption gets from a style (its look; text and timing come from the plan). */
export function videoCaptionTextFields(style: VideoCaptionStyle | undefined): Pick<VideoTextClip, 'fontSize' | 'color' | 'background' | 'fontFamily' | 'fontWeight' | 'anchor' | 'margin'> {
	const s = resolveVideoCaptionStyle(style);
	return { fontSize: s.fontSize, color: s.color, ...(s.background !== 'none' ? { background: s.background } : {}), fontFamily: s.fontFamily, fontWeight: s.fontWeight, anchor: s.anchor, margin: s.margin };
}

/** A caption's cue from JSON: `{ words: [{ text, start, end }], speaker?, edited? }`, word times in clip ms. */
export function parseVideoCaptionCue(v: unknown, path = 'caption'): VideoCaptionCue | undefined {
	if (v === undefined) return undefined;
	if (!isObj(v)) return bad(path, 'must be an object { words, speaker, edited }');
	const unknown = Object.keys(v).find((k) => !['words', 'speaker', 'edited'].includes(k));
	if (unknown) bad(`${path}.${unknown}`, 'is not a caption field; use words, speaker, edited');
	if (!Array.isArray(v.words)) bad(`${path}.words`, 'must be a list of { text, start, end } (clip ms)');
	const words = (v.words as unknown[]).map((w, i) => {
		const at = `${path}.words[${i}]`;
		if (!isObj(w)) return bad(at, 'must be an object { text, start, end }');
		const t = text(w.text, `${at}.text`, 'a word');
		const start = within(w.start, `${at}.start`, { min: 0, max: Number.MAX_SAFE_INTEGER });
		const end = within(w.end, `${at}.end`, { min: start ?? 0, max: Number.MAX_SAFE_INTEGER });
		if (t === undefined || start === undefined || end === undefined) return bad(at, 'needs text, start and end');
		return { text: t, start, end };
	});
	if (v.edited !== undefined && typeof v.edited !== 'boolean') bad(`${path}.edited`, 'must be true or false');
	return compact({ words, speaker: text(v.speaker, `${path}.speaker`, 'a speaker name'), edited: v.edited as boolean | undefined });
}

// ---------------------------------------------------------------------------------------------
// Words on the timeline
// ---------------------------------------------------------------------------------------------

/** A word where it plays on the timeline (ms), with its speaker's name and the clip that plays it. */
export interface VideoCaptionWord {
	text: string;
	start: number;
	end: number;
	clip: string;
	speaker?: string;
}

/**
 * The words a track plays, in timeline time: every transcribed media clip's words whose middle it
 * plays, through its in point, speed or speed ramp (a freeze holds the word; a cut drops it), with
 * the speaker named from the asset's speaker table. Unlike `videoTimelineTranscript`, ramps are
 * followed exactly, so captions stay on the words through speed changes.
 */
export function videoCaptionSourceWords(project: VideoProject, track: string): VideoCaptionWord[] {
	const t = project.tracks.find((x) => x.id === track);
	if (!t) throw new Error(`There is no track "${track}"; the tracks are ${project.tracks.map((x) => `"${x.id}"`).join(', ')}.`);
	const assets = videoAssetMap(project);
	const out: VideoCaptionWord[] = [];
	for (const clip of sortedVideoClips(t)) {
		if (clip.type !== 'media') continue;
		const asset = assets.get(clip.asset);
		if (!asset?.transcript?.length) continue;
		const names = new Map((asset.speakers ?? []).map((s) => [s.id, s.name]));
		const end = videoClipEnd(clip);
		for (const w of asset.transcript) {
			if (videoClipTimeOfSource(clip, (w.start + w.end) / 2) === null) continue;
			const a = videoClipTimeOfSource(clip, w.start);
			const b = videoClipTimeOfSource(clip, w.end);
			const start = a === null ? clip.start : clip.start + a;
			const stop = b === null ? end : Math.min(end, clip.start + b);
			out.push({ text: w.word, start, end: Math.max(start, stop), clip: clip.id, ...(w.speaker !== undefined ? { speaker: names.get(w.speaker) ?? w.speaker } : {}) });
		}
	}
	return out.sort((x, y) => x.start - y.start);
}

// ---------------------------------------------------------------------------------------------
// Breaking into captions
// ---------------------------------------------------------------------------------------------

/** One caption as planned: its lines, its words (timeline ms), when it shows and who speaks. */
export interface VideoPlannedCaption {
	/** What it shows: the lines joined with "\n", the first starting with "Name:" when it carries a speaker label. */
	text: string;
	lines: string[];
	start: number;
	end: number;
	words: { text: string; start: number; end: number }[];
	speaker?: string;
	/** The speaker label shown before the first word ("Ada:"), when `speakerLabels` puts one there. */
	label?: string;
}

type Rules = Pick<VideoResolvedCaptionStyle, 'maxChars' | 'maxLines' | 'maxDuration' | 'pauseMs' | 'speakerLabels'>;

const SENTENCE_END = /[.!?…]["'”’)\]]*$/;
const lineLength = (words: readonly string[], label?: string) => words.reduce((n, w) => n + [...w].length, 0) + Math.max(0, words.length - 1) + (label ? [...label].length + 1 : 0);

/** The best place to split a caption's words over two lines: both fit, then as even as can be, the top line no longer. */
function balance(words: string[], label: string | undefined, maxChars: number): [string[], string[]] | null {
	let best: { k: number; score: number } | null = null;
	for (let k = 1; k < words.length; k++) {
		const a = lineLength(words.slice(0, k), label);
		const b = lineLength(words.slice(k));
		if (a > maxChars || b > maxChars) continue;
		const score = Math.max(a, b) * 2 + (a > b ? 1 : 0);
		if (!best || score < best.score) best = { k, score };
	}
	return best ? [words.slice(0, best.k), words.slice(best.k)] : null;
}

/**
 * Words broken into captions: a new caption where the speaker changes, at a pause of at least
 * `pauseMs`, before it would last longer than `maxDuration`, when it would need more than
 * `maxLines` lines of `maxChars`, and after a sentence ends once it is half full. Two-line captions
 * are balanced. Each caption shows from its first word to its last, held to at least
 * `VIDEO_CAPTION_MIN_DURATION` where the gap before the next allows. Pure: the same words and
 * rules give the same captions.
 */
export function breakVideoCaptions(words: readonly VideoCaptionWord[], rules: Partial<Rules> = {}): VideoPlannedCaption[] {
	const r: Rules = { ...VIDEO_CAPTION_DEFAULTS, ...compact(rules) };
	const out: VideoPlannedCaption[] = [];
	let cur: { words: VideoCaptionWord[]; lines: string[][]; label?: string; speaker?: string } | null = null;
	let lastSpeaker: string | undefined;
	const flush = () => {
		if (!cur) return;
		let lines = cur.lines;
		if (lines.length === 2) lines = balance([...lines[0], ...lines[1]], cur.label, r.maxChars) ?? lines;
		const shown = lines.map((l, i) => (i === 0 && cur!.label ? [`${cur!.label}`, ...l] : l).join(' '));
		out.push({
			text: shown.join('\n'),
			lines: shown,
			start: cur.words[0].start,
			end: cur.words[cur.words.length - 1].end,
			words: cur.words.map((w) => ({ text: w.text, start: w.start, end: w.end })),
			...(cur.speaker !== undefined ? { speaker: cur.speaker } : {}),
			...(cur.label ? { label: cur.label } : {})
		});
		lastSpeaker = cur.speaker;
		cur = null;
	};
	for (const w of words) {
		if (cur) {
			const last: VideoCaptionWord = cur.words[cur.words.length - 1];
			if (w.speaker !== last.speaker || w.start - last.end >= r.pauseMs || w.end - cur.words[0].start > r.maxDuration) flush();
		}
		if (cur) {
			const line = cur.lines[cur.lines.length - 1];
			if (lineLength([...line, w.text], cur.lines.length === 1 ? cur.label : undefined) <= r.maxChars) line.push(w.text);
			else if (cur.lines.length < r.maxLines) cur.lines.push([w.text]);
			else flush();
		}
		if (!cur) {
			const label: string | undefined = r.speakerLabels && w.speaker !== undefined && w.speaker !== lastSpeaker ? `${w.speaker}:` : undefined;
			cur = { words: [], lines: [[w.text]], ...(label ? { label } : {}), ...(w.speaker !== undefined ? { speaker: w.speaker } : {}) };
		}
		cur.words.push(w);
		if (SENTENCE_END.test(w.text) && lineLength(cur.lines.flat(), cur.label) >= r.maxChars / 2) flush();
	}
	flush();
	// Hold short captions up where the next one allows, never into it.
	for (let i = 0; i < out.length; i++) {
		const c = out[i];
		const next = out[i + 1]?.start ?? Infinity;
		c.end = Math.max(c.start + 1, Math.min(Math.max(c.end, c.start + VIDEO_CAPTION_MIN_DURATION), next));
	}
	return out;
}

/** A short fingerprint of captions (FNV-1a over their text and whole-ms times): equal when they would come out the same. */
export function videoCaptionSignature(captions: readonly Pick<VideoPlannedCaption, 'text' | 'start' | 'end'>[], source = ''): string {
	let h = 0x811c9dc5;
	const feed = (s: string) => {
		for (let i = 0; i < s.length; i++) {
			h ^= s.charCodeAt(i);
			h = Math.imul(h, 0x01000193) >>> 0;
		}
	};
	feed(source);
	for (const c of captions) feed(`|${c.text}|${Math.round(c.start)}|${Math.round(c.end)}`);
	return h.toString(16).padStart(8, '0');
}

export interface VideoCaptionPlan {
	/** The track whose transcripts were captioned. */
	source: string;
	style: VideoResolvedCaptionStyle;
	captions: VideoPlannedCaption[];
	/** How many words the source plays. */
	words: number;
	signature: string;
}

/** The tracks that play transcribed media, so captions can be made from them (for a source picker). */
export function videoCaptionSourceTracks(project: VideoProject): string[] {
	const assets = videoAssetMap(project);
	return project.tracks.filter((t) => t.clips.some((c) => c.type === 'media' && assets.get(c.asset)?.transcript?.length)).map((t) => t.id);
}

/** The track whose transcripts a caption track uses: `source`, the track's own `source`, else the transcript track. Throws when nothing is transcribed. */
export function videoCaptionSource(project: VideoProject, source?: string): string {
	if (source !== undefined && !project.tracks.some((t) => t.id === source)) throw new Error(`There is no track "${source}"; the tracks are ${project.tracks.map((t) => `"${t.id}"`).join(', ')}.`);
	const id = source ?? videoTranscriptTrack(project);
	if (!id) throw new Error('No clip plays a transcribed asset; attach a transcript to the media with set_video_transcript first.');
	return id;
}

/** The captions a track's transcripts make with `style` (see `breakVideoCaptions`). Throws when the track plays no transcribed words. */
export function planVideoCaptions(project: VideoProject, options: { source?: string; style?: VideoCaptionStyle } = {}): VideoCaptionPlan {
	const source = videoCaptionSource(project, options.source ?? options.style?.source);
	const words = videoCaptionSourceWords(project, source);
	if (!words.length) throw new Error(`No clip on track "${source}" plays transcribed words; attach a transcript with set_video_transcript, or pass the track that plays the speech as "source".`);
	const style = resolveVideoCaptionStyle(options.style);
	const captions = breakVideoCaptions(words, style);
	return { source, style, captions, words: words.length, signature: videoCaptionSignature(captions, source) };
}

// ---------------------------------------------------------------------------------------------
// The caption track
// ---------------------------------------------------------------------------------------------

/** The project's caption tracks (video tracks with a caption style), top first. */
export const videoCaptionTracks = (project: Pick<VideoProject, 'tracks'>): VideoTrack[] => project.tracks.filter((t) => t.captions);

/** The generated captions on a track (title clips with a `caption`), in time order. */
export const videoCaptionClips = (track: VideoTrack): VideoTextClip[] => sortedVideoClips(track).filter((c): c is VideoTextClip => c.type === 'text' && c.caption !== undefined);

/** A caption track by id, or the first one. Throws with the ids there are when there is none. */
export function videoCaptionTrack(project: VideoProject, trackId?: string): VideoTrack {
	const tracks = videoCaptionTracks(project);
	if (trackId !== undefined) {
		const t = project.tracks.find((x) => x.id === trackId);
		if (!t) throw new Error(`There is no track "${trackId}"; the tracks are ${project.tracks.map((x) => `"${x.id}"`).join(', ') || 'none'}.`);
		if (!t.captions) throw new Error(`Track "${trackId}" is not a caption track; ${tracks.length ? `the caption tracks are ${tracks.map((x) => `"${x.id}"`).join(', ')}` : 'generate_video_captions makes one'}.`);
		return t;
	}
	if (!tracks.length) throw new Error('There is no caption track yet; generate_video_captions makes one from the transcripts.');
	return tracks[0];
}

/**
 * Whether a caption track is out of date: what its source would generate now (with its rules) no
 * longer matches the signature it was generated with, because a transcript or the cut changed.
 * Hand edits to captions do not make it stale. `reason` says why in words.
 */
export function videoCaptionsStale(project: VideoProject, trackId?: string): { stale: boolean; reason?: string } {
	const track = videoCaptionTrack(project, trackId);
	const style = track.captions!;
	if (!style.signature) return { stale: false };
	try {
		const plan = planVideoCaptions(project, { style });
		return plan.signature === style.signature ? { stale: false } : { stale: true, reason: `The transcript or the cut of track "${plan.source}" changed since the captions were generated; generate_video_captions again to reflow them.` };
	} catch (e) {
		return { stale: true, reason: (e as Error).message };
	}
}

export interface VideoCaptionEdits {
	/** Apply them together as one undo step (`controller.apply(edits)`). */
	edits: VideoEdit[];
	plan: VideoCaptionPlan;
	/** The caption track (made by the edits when `newTrack`). */
	track: string;
	newTrack: boolean;
	/** The ids the new captions get, in time order. */
	ids: string[];
	/** Captions generated earlier on the track that the edits remove (hand-edited ones included). */
	removed: string[];
	/** How many of the removed captions had been edited by hand. */
	editedRemoved: number;
}

/**
 * The edits that (re)generate captions: the caption track (`track`, else the caption track already
 * captioning `source`, else a new "Captions" video track at the top) with `patch` merged into its
 * style and the source and signature recorded, every caption generated earlier on it removed, and
 * one title clip per caption added. Other clips on the track stay; one in the way makes it refuse.
 */
export function videoCaptionEdits(project: VideoProject, options: { source?: string; track?: string; patch?: Record<string, unknown> } = {}): VideoCaptionEdits {
	let existing: VideoTrack | undefined;
	if (options.track !== undefined) {
		existing = project.tracks.find((t) => t.id === options.track);
		if (existing && existing.kind !== 'video') throw new Error(`Track "${existing.id}" is an audio track; captions are pictures, so give a video track or a new id.`);
	} else {
		const tracks = videoCaptionTracks(project);
		const wanted = options.source ?? videoTranscriptTrack(project) ?? undefined;
		existing = tracks.find((t) => t.captions?.source === wanted) ?? (options.source === undefined ? tracks[0] : undefined);
	}
	const merged = mergeVideoCaptionStyle(existing?.captions, { ...(options.patch ?? {}), signature: null });
	const plan = planVideoCaptions(project, { source: options.source ?? existing?.captions?.source, style: merged });
	const style: VideoCaptionStyle = { ...merged, source: plan.source, signature: plan.signature };
	const old = existing ? videoCaptionClips(existing) : [];
	const removed = old.map((c) => c.id);
	const taken = new Set(allVideoClipIds(project).filter((id) => !removed.includes(id)));
	const trackIds = project.tracks.map((t) => t.id);
	let trackId = existing?.id ?? options.track;
	if (!trackId) for (let n = 1; !trackId; n++) if (!trackIds.includes(n === 1 ? 'captions' : `captions${n}`)) trackId = n === 1 ? 'captions' : `captions${n}`;
	const edits: VideoEdit[] = [];
	if (existing) edits.push({ op: 'update_track', track: trackId, set: { captions: style } });
	else edits.push({ op: 'add_track', track: { id: trackId, kind: 'video', name: 'Captions', captions: style }, at: 0 });
	if (removed.length) edits.push({ op: 'delete_clips', clips: removed });
	const look = videoCaptionTextFields(style);
	const ids: string[] = [];
	for (const c of plan.captions) {
		let n = 1;
		while (taken.has(`cap${n}`)) n++;
		const id = `cap${n}`;
		taken.add(id);
		ids.push(id);
		const cue: VideoCaptionCue = { words: c.words.map((w) => ({ text: w.text, start: Math.max(0, w.start - c.start), end: Math.max(0, w.end - c.start) })), ...(c.speaker !== undefined ? { speaker: c.speaker } : {}) };
		edits.push({ op: 'add_clip', track: trackId, clip: { type: 'text', id, text: c.text, start: c.start, duration: c.end - c.start, ...look, caption: cue } });
	}
	return { edits, plan, track: trackId, newTrack: !existing, ids, removed, editedRemoved: old.filter((c) => c.caption?.edited).length };
}

/**
 * The edits that restyle a caption track: its style with `patch` merged in, and the look (font,
 * size, colours, box, anchor, margin) applied to every caption on it. Reveal settings are read from
 * the track while drawing, so they apply at once too; the line-breaking rules (`maxChars`,
 * `maxLines`, `maxDuration`, `pauseMs`, `speakerLabels`) are saved for the next generation.
 */
export function videoCaptionStyleEdits(project: VideoProject, patch: Record<string, unknown>, trackId?: string): { edits: VideoEdit[]; track: string; style: VideoCaptionStyle; restyled: string[] } {
	const track = videoCaptionTrack(project, trackId);
	for (const k of ['source', 'signature']) if (k in patch) throw new Error(`"${k}" is written by generate_video_captions; pass "source" there to caption another track.`);
	const style = mergeVideoCaptionStyle(track.captions, patch);
	const look = videoCaptionTextFields(style);
	const clips = videoCaptionClips(track);
	const edits: VideoEdit[] = [{ op: 'update_track', track: track.id, set: { captions: style } }];
	for (const c of clips) edits.push({ op: 'update_clip', clip: c.id, set: { ...look }, ...(look.background === undefined && c.background !== undefined ? { remove: ['background'] } : {}) });
	return { edits, track: track.id, style, restyled: clips.map((c) => c.id) };
}

/** A caption's words in clip ms from its text: kept when the words are the same (a re-time), else shared out by length. */
function retimeCaptionWords(cue: VideoCaptionCue, oldDuration: number, newText: string | undefined, newDuration: number): VideoCaptionCue['words'] {
	const scale = oldDuration > 0 ? newDuration / oldDuration : 1;
	const scaled = cue.words.map((w) => ({ text: w.text, start: Math.min(newDuration, w.start * scale), end: Math.min(newDuration, w.end * scale) }));
	if (newText === undefined) return scaled;
	const tokens = newText.split(/\s+/).filter(Boolean);
	const label = labelTokens(newText, cue.speaker);
	const body = tokens.slice(label);
	if (body.length === scaled.length) return body.map((t, i) => ({ ...scaled[i], text: t }));
	return interpolateVideoTranscriptWords(body.map((word) => ({ word })), { start: 0, end: newDuration }).map((w) => ({ text: w.word, start: w.start, end: w.end }));
}

/**
 * The edit that changes one caption's text or timing (timeline ms), as one undo step. Its word
 * timings follow: re-timing scales them, a text with the same words keeps them, other text shares
 * the caption's time among the new words by length. Refused for a clip that is not a caption, an
 * empty text, an end before the start, or times that overlap another clip on the track.
 */
export function videoEditCaptionEdit(project: VideoProject, clipId: string, change: { text?: string; start?: number; end?: number }): { edit: VideoEdit; clip: VideoTextClip } {
	const found = findVideoClip(project, clipId);
	if (!found) throw new Error(`There is no clip "${clipId}"; export_video_captions or get_video_project lists the captions.`);
	const clip = found.clip;
	if (clip.type !== 'text' || !clip.caption) throw new Error(`Clip "${clipId}" is not a caption; edit titles with update_video_clip, and captions made by generate_video_captions here.`);
	if (change.text === undefined && change.start === undefined && change.end === undefined) throw new Error('Nothing to change: give "text", "start" or "end".');
	if (change.text !== undefined && !change.text.trim()) throw new Error('A caption needs some text; delete the clip with delete_video_clips to remove it.');
	const start = change.start ?? clip.start;
	const end = change.end ?? videoClipEnd(clip);
	if (!(end - start >= 1)) throw new Error(`The caption would end (${Math.round(end)} ms) before it starts (${Math.round(start)} ms); give an end after the start.`);
	const clash = found.track.clips.find((c) => c.id !== clip.id && c.start < end - 0.5 && videoClipEnd(c) > start + 0.5);
	if (clash) throw new Error(`From ${Math.round(start)} to ${Math.round(end)} ms the caption would overlap "${clash.id}" (${Math.round(clash.start)}-${Math.round(videoClipEnd(clash))} ms) on track "${found.track.id}"; edit that one first, or keep within the gap.`);
	const newText = change.text?.replace(/\r\n?/g, '\n').trim();
	const words = retimeCaptionWords(clip.caption, clip.duration, newText, end - start);
	const caption: VideoCaptionCue = { ...clip.caption, words, edited: true };
	const next: VideoTextClip = { ...clip, ...(newText !== undefined ? { text: newText } : {}), start, duration: end - start, caption };
	return { edit: { op: 'update_clip', clip: clip.id, set: { ...(newText !== undefined ? { text: newText } : {}), start, duration: end - start, caption } }, clip: next };
}

// ---------------------------------------------------------------------------------------------
// SubRip and WebVTT
// ---------------------------------------------------------------------------------------------

export type VideoCaptionFormat = 'srt' | 'vtt';
export const VIDEO_CAPTION_FORMATS = ['srt', 'vtt'] as const;

/** A caption time stamp: `HH:MM:SS,mmm` for SubRip, `HH:MM:SS.mmm` for WebVTT. Negative times are 0. */
export function formatVideoCaptionTime(ms: number, format: VideoCaptionFormat): string {
	const t = Math.max(0, Math.round(ms));
	const pad = (n: number, w = 2) => String(n).padStart(w, '0');
	const h = Math.floor(t / 3600000);
	const m = Math.floor(t / 60000) % 60;
	const s = Math.floor(t / 1000) % 60;
	return `${pad(h)}:${pad(m)}:${pad(s)}${format === 'srt' ? ',' : '.'}${pad(t % 1000, 3)}`;
}

/** A caption's lines for a cue: no blank lines (they end a cue), no "-->" (it reads as a timing line); WebVTT's &, < and > escaped. */
function cueLines(text: string, format: VideoCaptionFormat): string[] {
	return text
		.split('\n')
		.map((l) => l.replace(/\s+/g, ' ').trim())
		.filter(Boolean)
		.map((l) => (format === 'vtt' ? l.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') : l.replace(/-->/g, '->')));
}

/**
 * A caption track as SubRip (`srt`) or WebVTT (`vtt`) text, in timeline time: one cue per caption
 * in time order, numbered from 1 in SubRip. WebVTT names each caption's speaker with a voice tag
 * (`<v Ada>`) in place of a "Name:" label in the text; SubRip keeps the text as shown. Throws for a
 * track that is not a caption track.
 */
export function exportVideoCaptions(project: VideoProject, trackId: string | undefined, format: VideoCaptionFormat): string {
	if (!VIDEO_CAPTION_FORMATS.includes(format)) throw new Error(`"${format}" is not a caption format; use "srt" or "vtt".`);
	const track = videoCaptionTrack(project, trackId);
	const cues: string[] = [];
	videoCaptionClips(track).forEach((c, i) => {
		const speaker = c.caption?.speaker;
		const shown = format === 'vtt' && speaker && c.text.startsWith(`${speaker}:`) ? c.text.slice(speaker.length + 1) : c.text;
		const lines = cueLines(shown, format);
		if (!lines.length) return;
		if (format === 'vtt' && speaker) lines[0] = `<v ${speaker.replace(/[<>&\n]/g, ' ').trim()}>${lines[0]}`;
		const timing = `${formatVideoCaptionTime(c.start, format)} --> ${formatVideoCaptionTime(Math.max(c.start + 1, videoClipEnd(c)), format)}`;
		cues.push(format === 'srt' ? [String(i + 1), timing, ...lines].join('\n') : [timing, ...lines].join('\n'));
	});
	const body = cues.join('\n\n');
	return format === 'vtt' ? `WEBVTT\n\n${body}${body ? '\n' : ''}` : body ? `${body}\n` : '';
}

// ---------------------------------------------------------------------------------------------
// Drawing a word-by-word reveal
// ---------------------------------------------------------------------------------------------

/** One word of a caption being revealed, as the renderers draw it. */
export interface VideoTextWord {
	text: string;
	/** Which line of the caption it is on (from 0). */
	line: number;
	/** 0-1: 0 before it is said, rising with its entrance. */
	opacity: number;
	/** How far below its place it is, px (sliding up into place). */
	dy: number;
	/** Whether it has started: with `lineGrowth` left or centre, only words that have started take up room. */
	started: boolean;
}

/** The text's tokens per line: the words the renderers place one by one. */
const tokensByLine = (text: string) => text.split('\n').map((l) => l.split(/\s+/).filter(Boolean));

/** How many tokens a caption's speaker label ("Ada Lovelace:") takes before its first word: 0 when its text does not start with one. */
const labelTokens = (text: string, speaker: string | undefined) => (speaker !== undefined && text.trimStart().startsWith(`${speaker}:`) ? `${speaker}:`.split(/\s+/).filter(Boolean).length : 0);

/**
 * The words of a caption at `clipTime` (ms from its start) for a word-by-word reveal, or `null` when
 * it shows whole (`reveal: "line"`, or its text no longer matches its timed words). A speaker label
 * before the first word is always shown.
 */
export function videoCaptionRevealWords(clip: Pick<VideoTextClip, 'text' | 'caption' | 'fontSize'>, style: VideoCaptionStyle | undefined, clipTime: number): VideoTextWord[] | null {
	const s = resolveVideoCaptionStyle(style);
	if (s.reveal !== 'word' || !clip.caption) return null;
	const lines = tokensByLine(clip.text);
	const tokens = lines.flatMap((l, line) => l.map((text) => ({ text, line })));
	const timed = clip.caption.words;
	const lead = tokens.length - timed.length;
	if (!timed.length || (lead !== 0 && lead !== labelTokens(clip.text, clip.caption.speaker))) return null;
	const size = clip.fontSize ?? 64;
	return tokens.map((tk, i) => {
		const w = timed[i - lead];
		if (!w) return { ...tk, opacity: 1, dy: 0, started: true };
		const since = clipTime - w.start;
		const started = since >= 0;
		if (s.wordEntrance === 'appear') return { ...tk, opacity: started ? 1 : 0, dy: 0, started };
		const length = VIDEO_CAPTION_ENTRANCE_MS[s.wordEntrance];
		const p = Math.min(1, Math.max(0, since / length));
		const eased = 1 - (1 - p) ** 3;
		return { ...tk, opacity: started ? eased : 0, dy: s.wordEntrance === 'slide' ? (1 - eased) * size * 0.35 : 0, started };
	});
}

/**
 * How a caption's word-by-word reveal goes out through ffmpeg's drawtext: one step per word, each
 * showing the words said so far, from that word's start to the next's. drawtext cannot measure a
 * line it is not drawing, so this works where the shown words alone place the line: growth from the
 * centre on a centred caption, or from the left on a left-anchored one. Elsewhere it is `null` and
 * the caption goes out whole (the export notes it). Entrances are drawn as `appear`.
 */
export function videoCaptionFfmpegSteps(clip: VideoTextClip, style: VideoCaptionStyle | undefined): { steps: { text: string; from: number; to: number }[] } | { steps: null; reason: string } | null {
	const s = resolveVideoCaptionStyle(style);
	if (s.reveal !== 'word' || !clip.caption) return null;
	const anchor = clip.anchor ?? 'center';
	const align = anchor === 'left' || anchor.endsWith('-left') ? 'left' : anchor === 'right' || anchor.endsWith('-right') ? 'right' : 'center';
	if (!((s.lineGrowth === 'center' && align === 'center') || (s.lineGrowth === 'left' && align === 'left')))
		return { steps: null, reason: `Caption "${clip.id}" is revealed word by word with lineGrowth "${s.lineGrowth}" on a ${align}-aligned caption, which drawtext cannot place (it measures only the text it draws); it goes out a line at a time. Use lineGrowth "center" for centred captions (or "left" with a left anchor) to keep the reveal in the export.` };
	const lines = tokensByLine(clip.text);
	const tokens = lines.flatMap((l, line) => l.map((text) => ({ text, line })));
	const timed = clip.caption.words;
	const lead = tokens.length - timed.length;
	if (!timed.length || (lead !== 0 && lead !== labelTokens(clip.text, clip.caption.speaker))) return { steps: null, reason: `Caption "${clip.id}"'s text no longer matches its timed words, so it goes out whole.` };
	const upTo = (n: number) => {
		const shown = tokens.slice(0, n);
		const out: string[][] = [];
		for (const t of shown) (out[t.line] ??= []).push(t.text);
		return out.filter(Boolean).map((l) => l.join(' ')).join('\n');
	};
	const steps: { text: string; from: number; to: number }[] = [];
	const end = videoClipEnd(clip);
	if (lead && timed[0].start > 0.5) steps.push({ text: upTo(lead), from: clip.start, to: clip.start + timed[0].start });
	timed.forEach((w, i) => {
		const from = i === 0 && !lead ? clip.start : clip.start + w.start;
		const to = i + 1 < timed.length ? clip.start + timed[i + 1].start : end;
		if (to - from > 0.5) steps.push({ text: upTo(lead + i + 1), from, to });
	});
	return { steps };
}
