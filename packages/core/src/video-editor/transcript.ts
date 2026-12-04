import type { VideoEdit } from './edit.js';
import { snapToVideoFrame, sortedVideoClips, videoAssetMap, videoClipEnd, videoClipSpeed, VIDEO_TIME_EPSILON } from './timeline.js';
import type { VideoProject, VideoSpeaker, VideoTranscriptWord } from './types.js';

/**
 * Text-based editing: an asset's transcript is a list of words timed in its source, so it stays
 * right however the clips that use it are cut. `videoTimelineTranscript` maps the words through the
 * clips onto the timeline; searches, fillers and pauses come back as timeline ranges that
 * `videoRemoveRangesEdits` cuts out in one step.
 */

// ---------------------------------------------------------------------------------------------
// Reading transcripts
// ---------------------------------------------------------------------------------------------

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** `HH:MM:SS,mmm`, `HH:MM:SS.mmm` or `MM:SS.mmm` as ms. */
function cueTime(s: string): number {
	const m = s.trim().match(/^(?:(\d+):)?(\d{1,2}):(\d{1,2})[.,](\d{1,3})$/);
	if (!m) throw new Error(`"${s.trim()}" is not a cue time (HH:MM:SS,mmm).`);
	return ((Number(m[1] ?? 0) * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4].padEnd(3, '0'));
}

/** A word whose times may be missing, before `interpolateVideoTranscriptWords` fills them in. */
export interface VideoTranscriptWordDraft {
	word: string;
	start?: number;
	end?: number;
	speaker?: string;
}

/**
 * Fills in missing word times inside a segment (#557). Each word takes a share of the segment
 * weighted by its length in characters, so "a" is quicker than "extraordinary". Times a word does
 * have are kept as anchors: the words between two anchors share the time between them, so a
 * line-level SRT cue, a coarse transcript with a few known words, or a Whisper segment with gaps
 * all become word-level timings. Times come out whole ms and in order, each word ending where the
 * next starts unless an anchor says otherwise.
 */
export function interpolateVideoTranscriptWords(words: readonly VideoTranscriptWordDraft[], segment: { start: number; end: number }): VideoTranscriptWord[] {
	if (!words.length) return [];
	if (!Number.isFinite(segment.start) || !Number.isFinite(segment.end)) throw new Error('A segment needs a numeric start and end to time its words.');
	const weights = words.map((w) => Math.max(1, [...w.word].length));
	const offsets: number[] = [];
	let total = 0;
	for (const w of weights) {
		offsets.push(total);
		total += w;
	}
	const known = (v: number | undefined): v is number => typeof v === 'number' && Number.isFinite(v);
	// Anchors in character space: the segment's ends and every time a word has.
	const anchors: { at: number; time: number }[] = [{ at: 0, time: segment.start }];
	words.forEach((w, i) => {
		if (known(w.start)) anchors.push({ at: offsets[i], time: w.start });
		if (known(w.end)) anchors.push({ at: offsets[i] + weights[i], time: w.end });
	});
	anchors.push({ at: total, time: Math.max(segment.end, segment.start) });
	anchors.sort((a, b) => a.at - b.at);
	const timeAt = (at: number): number => {
		let lo = anchors[0];
		let hi = anchors[anchors.length - 1];
		for (const a of anchors) {
			if (a.at <= at) lo = a;
			if (a.at >= at) {
				hi = a;
				break;
			}
		}
		if (hi.at === lo.at) return lo.time;
		return lo.time + ((hi.time - lo.time) * (at - lo.at)) / (hi.at - lo.at);
	};
	let last = segment.start;
	return words.map((w, i) => {
		const start = Math.max(last, Math.round(known(w.start) ? w.start : timeAt(offsets[i])));
		const end = Math.max(start, Math.round(known(w.end) ? w.end : timeAt(offsets[i] + weights[i])));
		last = start;
		return { word: w.word, start, end, ...(w.speaker !== undefined ? { speaker: w.speaker } : {}) };
	});
}

/** A speaker id made from a name: lower case, runs of other characters as "-" ("Dr. Ada Lovelace" → "dr-ada-lovelace"). */
export const videoSpeakerId = (name: string): string =>
	name
		.trim()
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]+/gu, '-')
		.replace(/^-+|-+$/g, '') || 'speaker';

/** Caption text without markup: tags such as `<i>` dropped, entities such as `&amp;` read. */
const cueText = (text: string) =>
	text
		.replace(/<[^>]+>/g, ' ')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&nbsp;/g, ' ')
		.replace(/&amp;/g, '&');

const VOICE = /^<v(?:\.[^\s>]*)?\s+([^>]+)>$/;

/**
 * A cue's words with their speakers, timed by `interpolateVideoTranscriptWords`. WebVTT voice tags
 * (`<v Ada>`, `<v.loud Ada>`) name the speaker of the words after them; `speakers` collects them.
 */
function cueWords(text: string, start: number, end: number, speakers?: Map<string, string>): VideoTranscriptWord[] {
	const drafts: VideoTranscriptWordDraft[] = [];
	let speaker: string | undefined;
	for (const part of text.split(/(<v(?:\.[^\s>]*)?\s+[^>]+>|<\/v>)/)) {
		const voice = part.match(VOICE);
		if (voice) {
			const name = voice[1].trim();
			speaker = videoSpeakerId(name);
			if (speakers && !speakers.has(speaker)) speakers.set(speaker, name);
			continue;
		}
		if (part === '</v>') {
			speaker = undefined;
			continue;
		}
		for (const word of cueText(part).split(/\s+/).filter(Boolean)) drafts.push({ word, ...(speaker !== undefined ? { speaker } : {}) });
	}
	return interpolateVideoTranscriptWords(drafts, { start, end });
}

/** What `parseVideoTranscript` reads: the words, whether their times were interpolated, and who speaks. */
export interface VideoParsedTranscript {
	words: VideoTranscriptWord[];
	/** True when some word times were filled in by `interpolateVideoTranscriptWords` (captions, segments without word times). */
	approximate: boolean;
	/** The speakers the words name, when the file says who speaks (VTT voice tags, diarized JSON). */
	speakers?: VideoSpeaker[];
}

/**
 * A transcript from text a speech-to-text service or captioning tool wrote: Whisper-style JSON
 * (`{ segments: [{ words: [{ word, start, end }] }] }` or `{ words: [...] }`, times in seconds, or a
 * plain `[{ word, start, end }]` array in ms), SubRip (`.srt`) or WebVTT. Captions have no word
 * timings, so each cue's time is shared among its words by length (`approximate: true`); so is a
 * segment's, for words that have no times. Speakers come from WebVTT voice tags (`<v Ada>`) and
 * from a `speaker` on JSON words or segments (WhisperX), named by a top-level `speakers` table
 * `[{ id, name }]` when there is one. Throws when it finds no words.
 */
export function parseVideoTranscript(input: string | unknown): VideoParsedTranscript {
	let data: unknown = input;
	const voices = new Map<string, string>();
	const withSpeakers = (out: VideoParsedTranscript): VideoParsedTranscript => (voices.size ? { ...out, speakers: [...voices].map(([id, name]) => ({ id, name })) } : out);
	if (typeof input === 'string') {
		const text = input.replace(/^﻿/, '').trim();
		if (text.startsWith('{') || text.startsWith('[')) {
			try {
				data = JSON.parse(text);
			} catch {
				throw new Error('The transcript looks like JSON but is not valid JSON.');
			}
		} else {
			// SubRip or WebVTT: blocks of an optional id, a "start --> end" line and text lines.
			const words: VideoTranscriptWord[] = [];
			for (const block of text.replace(/\r\n?/g, '\n').split(/\n{2,}/)) {
				const lines = block.split('\n');
				const at = lines.findIndex((l) => l.includes('-->'));
				if (at < 0) continue;
				const [a, b] = lines[at].split('-->');
				words.push(...cueWords(lines.slice(at + 1).join(' '), cueTime(a), cueTime(b.trim().split(/\s+/)[0]), voices));
			}
			if (!words.length) throw new Error('No words found: expected Whisper-style JSON with word timings, SubRip (.srt) or WebVTT.');
			return withSpeakers({ words, approximate: true });
		}
	}
	const seconds = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 1000) : NaN);
	const speakerOf = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : typeof v === 'number' ? String(v) : undefined);
	const note = (id: string | undefined) => {
		if (id !== undefined && !voices.has(id)) voices.set(id, id);
		return id;
	};
	if (isRecord(data) && Array.isArray(data.speakers))
		for (const s of data.speakers) {
			const id = isRecord(s) ? speakerOf(s.id) : undefined;
			if (id !== undefined) voices.set(id, String((s as Record<string, unknown>).name ?? id).trim() || id);
		}
	let approximate = false;
	const draftsOf = (list: unknown[], toMs: (v: unknown) => number, segmentSpeaker: string | undefined, at: number): VideoTranscriptWordDraft[] =>
		list.map((w, i) => {
			if (!isRecord(w)) throw new Error(`Word ${at + i + 1} is not an object { word, start, end }.`);
			const word = String(w.word ?? w.text ?? '').trim();
			if (!word) throw new Error(`Word ${at + i + 1} needs a word and numeric start and end.`);
			const start = toMs(w.start);
			const end = toMs(w.end);
			const speaker = note(speakerOf(w.speaker) ?? segmentSpeaker);
			return {
				word,
				...(Number.isFinite(start) ? { start } : {}),
				...(Number.isFinite(end) ? { end: Number.isFinite(start) ? Math.max(start, end) : end } : {}),
				...(speaker !== undefined ? { speaker } : {})
			};
		});
	/** Words that must all have times (there is no segment to share out). */
	const timed = (drafts: VideoTranscriptWordDraft[], at: number): VideoTranscriptWord[] =>
		drafts.map((d, i) => {
			if (d.start === undefined || d.end === undefined) throw new Error(`Word ${at + i + 1} needs a word and numeric start and end.`);
			return d as VideoTranscriptWord;
		});
	let words: VideoTranscriptWord[] = [];
	if (Array.isArray(data)) words = timed(draftsOf(data, (v) => (typeof v === 'number' ? v : NaN), undefined, 0), 0);
	else if (isRecord(data) && Array.isArray(data.words)) words = timed(draftsOf(data.words, seconds, undefined, 0), 0);
	else if (isRecord(data) && Array.isArray(data.segments)) {
		for (const s of data.segments.filter(isRecord)) {
			const speaker = note(speakerOf(s.speaker));
			const bounds = { start: seconds(s.start), end: seconds(s.end) };
			const drafts = Array.isArray(s.words)
				? draftsOf(s.words, seconds, speaker, words.length)
				: String(s.text ?? '')
						.split(/\s+/)
						.filter(Boolean)
						.map((word): VideoTranscriptWordDraft => ({ word, ...(speaker !== undefined ? { speaker } : {}) }));
			if (drafts.every((d) => d.start !== undefined && d.end !== undefined)) words.push(...timed(drafts, words.length));
			else if (Number.isFinite(bounds.start) && Number.isFinite(bounds.end)) {
				approximate = true;
				words.push(...interpolateVideoTranscriptWords(drafts, bounds));
			} else words.push(...timed(drafts, words.length));
		}
		if (!words.length) throw new Error('No words found in the segments.');
	}
	if (!words.length) throw new Error('No words found: expected Whisper-style JSON with word timings, SubRip (.srt) or WebVTT.');
	return withSpeakers({ words: words.sort((a, b) => a.start - b.start), approximate });
}

// ---------------------------------------------------------------------------------------------
// Words on the timeline
// ---------------------------------------------------------------------------------------------

/** A word where it plays on the timeline. */
export interface VideoTimelineWord {
	word: string;
	/** Timeline times (ms). */
	start: number;
	end: number;
	/** The clip that plays it. */
	clip: string;
	track: string;
	/** Its index in the asset's transcript. */
	index: number;
	/** Who says it (a speaker id of the asset), when the transcript says. */
	speaker?: string;
}

/**
 * The track whose words make the timeline transcript: `track` if given, else the first audio track
 * with a transcribed clip, else the first video track with one. `null` when nothing is transcribed.
 */
export function videoTranscriptTrack(project: VideoProject, track?: string): string | null {
	if (track !== undefined) {
		if (!project.tracks.some((t) => t.id === track)) throw new Error(`There is no track "${track}"; the tracks are ${project.tracks.map((t) => `"${t.id}"`).join(', ')}.`);
		return track;
	}
	const assets = videoAssetMap(project);
	const transcribed = (t: VideoProject['tracks'][number]) => t.clips.some((c) => c.type === 'media' && assets.get(c.asset)?.transcript?.length);
	return (project.tracks.find((t) => t.kind === 'audio' && transcribed(t)) ?? project.tracks.find(transcribed))?.id ?? null;
}

/**
 * The words the timeline plays on one track, in order: each transcribed media clip's words whose
 * middle falls inside the stretch of source it plays, moved to timeline time through its in point
 * and speed and clamped to the clip.
 */
export function videoTimelineTranscript(project: VideoProject, options: { track?: string } = {}): VideoTimelineWord[] {
	const id = videoTranscriptTrack(project, options.track);
	if (!id) return [];
	const track = project.tracks.find((t) => t.id === id)!;
	const assets = videoAssetMap(project);
	const out: VideoTimelineWord[] = [];
	for (const clip of sortedVideoClips(track)) {
		if (clip.type !== 'media') continue;
		const words = assets.get(clip.asset)?.transcript;
		if (!words?.length) continue;
		const speed = videoClipSpeed(clip);
		const from = clip.in ?? 0;
		const to = from + clip.duration * speed;
		const toTimeline = (s: number) => Math.min(videoClipEnd(clip), Math.max(clip.start, clip.start + (s - from) / speed));
		words.forEach((w, index) => {
			const mid = (w.start + w.end) / 2;
			if (mid < from || mid >= to) return;
			out.push({ word: w.word, start: toTimeline(w.start), end: toTimeline(w.end), clip: clip.id, track: track.id, index, ...(w.speaker !== undefined ? { speaker: w.speaker } : {}) });
		});
	}
	return out;
}

// ---------------------------------------------------------------------------------------------
// Finding things to cut
// ---------------------------------------------------------------------------------------------

/** A stretch of the timeline (ms) and the words in it. */
export interface VideoTranscriptRange {
	from: number;
	to: number;
	text: string;
}

/** A word as compared: lower case, without surrounding punctuation. */
export const normalizeVideoWord = (word: string): string => word.toLowerCase().replace(/^[^\p{L}\p{N}']+|[^\p{L}\p{N}']+$/gu, '');

const rangeOf = (words: readonly VideoTimelineWord[], i: number, n: number): VideoTranscriptRange => ({ from: words[i].start, to: words[i + n - 1].end, text: words.slice(i, i + n).map((w) => w.word).join(' ') });

/** Every place a phrase is said (case and punctuation ignored), as timeline ranges. */
export function findVideoTranscriptText(words: readonly VideoTimelineWord[], query: string): VideoTranscriptRange[] {
	const q = query.split(/\s+/).map(normalizeVideoWord).filter(Boolean);
	if (!q.length) throw new Error('Search for at least one word.');
	const norm = words.map((w) => normalizeVideoWord(w.word));
	const out: VideoTranscriptRange[] = [];
	for (let i = 0; i + q.length <= norm.length; i++) if (q.every((x, k) => norm[i + k] === x)) out.push(rangeOf(words, i, q.length));
	return out;
}

/** Filler words and phrases removed by default. "like" and "so" are left out: too often meant. */
export const VIDEO_DEFAULT_FILLERS = ['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'er', 'ah', 'hmm', 'mm', 'you know', 'i mean'] as const;

/** Fillers in the transcript, longest phrase first ("you know" before "you"), as timeline ranges. */
export function findVideoFillers(words: readonly VideoTimelineWord[], fillers: readonly string[] = VIDEO_DEFAULT_FILLERS): VideoTranscriptRange[] {
	const phrases = fillers
		.map((f) => f.split(/\s+/).map(normalizeVideoWord).filter(Boolean))
		.filter((p) => p.length)
		.sort((a, b) => b.length - a.length);
	const norm = words.map((w) => normalizeVideoWord(w.word));
	const out: VideoTranscriptRange[] = [];
	for (let i = 0; i < norm.length; ) {
		const hit = phrases.find((p) => i + p.length <= norm.length && p.every((x, k) => norm[i + k] === x));
		if (hit) {
			out.push(rangeOf(words, i, hit.length));
			i += hit.length;
		} else i++;
	}
	return out;
}

export interface VideoPauseOptions {
	/** Shortest gap between words that counts as a pause (ms, default 700). */
	min?: number;
	/** Silence to keep next to each word so speech does not sound clipped (ms, default 150). */
	keep?: number;
	/** Frame rate to snap the cut inward to (default: none). */
	fps?: number;
}

/** Gaps between consecutive words on the same clip longer than `min`, less `keep` either side, as timeline ranges. */
export function findVideoTranscriptPauses(words: readonly VideoTimelineWord[], options: VideoPauseOptions = {}): VideoTranscriptRange[] {
	const min = options.min ?? 700;
	const keep = options.keep ?? 150;
	const out: VideoTranscriptRange[] = [];
	for (let i = 1; i < words.length; i++) {
		const a = words[i - 1];
		const b = words[i];
		if (a.clip !== b.clip || b.start - a.end < min) continue;
		let from = a.end + keep;
		let to = b.start - keep;
		if (options.fps) {
			// Snap inward, so the cut never eats into the kept silence.
			const f = 1000 / options.fps;
			from = snapToVideoFrame(Math.ceil(from / f - 1e-9) * f, options.fps);
			to = snapToVideoFrame(Math.floor(to / f + 1e-9) * f, options.fps);
		}
		if (to - from > VIDEO_TIME_EPSILON) out.push({ from, to, text: `(pause after "${a.word}")` });
	}
	return out;
}

/** Ranges sorted and merged where they touch or overlap. */
export function mergeVideoRanges(ranges: readonly { from: number; to: number }[]): { from: number; to: number }[] {
	const sorted = ranges.filter((r) => r.to - r.from > VIDEO_TIME_EPSILON).map((r) => ({ from: r.from, to: r.to })).sort((a, b) => a.from - b.from);
	const out: { from: number; to: number }[] = [];
	for (const r of sorted) {
		const last = out[out.length - 1];
		if (last && r.from <= last.to + VIDEO_TIME_EPSILON) last.to = Math.max(last.to, r.to);
		else out.push(r);
	}
	return out;
}

/**
 * The edits that cut ranges out of the timeline and close them up: one `extract_range` per merged
 * range, last first, so earlier ranges keep their times. Apply them together as one undo step.
 */
export function videoRemoveRangesEdits(ranges: readonly { from: number; to: number }[], tracks?: string[]): VideoEdit[] {
	return mergeVideoRanges(ranges)
		.reverse()
		.map((r) => ({ op: 'extract_range' as const, from: r.from, to: r.to, ...(tracks ? { tracks } : {}) }));
}

/** The timeline stretch from word `a` to word `b` (either order), for deleting a selection of words. */
export function videoWordsRange(words: readonly VideoTimelineWord[], a: number, b: number): { from: number; to: number } {
	const [i, j] = a <= b ? [a, b] : [b, a];
	return { from: words[i].start, to: words[j].end };
}

/** The edit that attaches a transcript file's text to an asset (see `parseVideoTranscript`). Throws a readable error for text it cannot read. */
export function videoTranscriptEdit(assetId: string, text: string): VideoEdit {
	const parsed = parseVideoTranscript(text);
	return { op: 'update_asset', asset: assetId, set: { transcript: parsed.words, ...(parsed.speakers ? { speakers: parsed.speakers } : {}) } };
}

/** The word playing at a timeline time, as its index in `words`, or -1. */
export function videoWordAt(words: readonly VideoTimelineWord[], time: number): number {
	let lo = 0;
	let hi = words.length - 1;
	while (lo <= hi) {
		const mid = (lo + hi) >> 1;
		if (words[mid].end <= time) lo = mid + 1;
		else if (words[mid].start > time) hi = mid - 1;
		else return mid;
	}
	return -1;
}

// ---------------------------------------------------------------------------------------------
// Repetitions and disfluencies
// ---------------------------------------------------------------------------------------------

export interface VideoRepetitionOptions {
	/** Longest phrase to look for repeated (words, default 3). */
	maxPhrase?: number;
	/** Longest gap between a phrase and its repeat that still counts as a stutter (ms, default 1000). */
	maxGap?: number;
}

/**
 * Words said twice in a row ("I I think", "we should we should"), as timeline ranges covering the
 * first saying and the gap up to the repeat, so cutting them leaves the phrase said once. Longer
 * phrases are tried first; "I I I" gives two ranges. Some repeats are meant ("very very"): check them.
 */
export function findVideoRepetitions(words: readonly VideoTimelineWord[], options: VideoRepetitionOptions = {}): VideoTranscriptRange[] {
	const max = Math.max(1, options.maxPhrase ?? 3);
	const maxGap = options.maxGap ?? 1000;
	const norm = words.map((w) => normalizeVideoWord(w.word));
	const out: VideoTranscriptRange[] = [];
	for (let i = 0; i < norm.length; i++) {
		for (let n = Math.min(max, Math.floor((norm.length - i) / 2)); n >= 1; n--) {
			let same = true;
			for (let k = 0; k < n && same; k++) same = !!norm[i + k] && norm[i + k] === norm[i + n + k];
			if (!same || words[i + n].start - words[i + n - 1].end > maxGap) continue;
			out.push({ from: words[i].start, to: words[i + n].start, text: words.slice(i, i + n).map((w) => w.word).join(' ') });
			i += n - 1;
			break;
		}
	}
	return out;
}

export type VideoDisfluencyKind = 'filler' | 'pause' | 'repetition';
export const VIDEO_DISFLUENCY_KINDS = ['filler', 'pause', 'repetition'] as const;

/** Something to tidy out of speech: where it is (timeline ms), what kind and what was said. */
export interface VideoDisfluency extends VideoTranscriptRange {
	kind: VideoDisfluencyKind;
	/** Indexes in the word list of the first and last word it covers (for a pause: the words either side). */
	words: [number, number];
}

export interface VideoDisfluencyOptions {
	/** Which kinds to look for (default all). */
	kinds?: readonly VideoDisfluencyKind[];
	/** Filler words and phrases (default `VIDEO_DEFAULT_FILLERS`). */
	fillers?: readonly string[];
	/** How pauses are measured (default: over 700 ms, keeping 150 ms of breath either side). */
	pauses?: VideoPauseOptions;
	repetitions?: VideoRepetitionOptions;
}

/**
 * Fillers, long pauses and stutters in one pass, in time order, each with the words it covers, so
 * a transcript can mark them and an agent can review them before cutting. Overlapping finds are
 * all kept (a filler inside a repetition): `mergeVideoRanges` joins them when they are cut.
 */
export function detectVideoDisfluencies(words: readonly VideoTimelineWord[], options: VideoDisfluencyOptions = {}): VideoDisfluency[] {
	const kinds = new Set(options.kinds ?? VIDEO_DISFLUENCY_KINDS);
	const startIndex = (time: number) => Math.max(0, words.findIndex((w) => w.start >= time - VIDEO_TIME_EPSILON));
	const out: VideoDisfluency[] = [];
	if (kinds.has('filler'))
		for (const r of findVideoFillers(words, options.fillers)) {
			const first = startIndex(r.from);
			out.push({ ...r, kind: 'filler', words: [first, first + r.text.split(' ').length - 1] });
		}
	if (kinds.has('repetition'))
		for (const r of findVideoRepetitions(words, options.repetitions)) {
			const first = startIndex(r.from);
			out.push({ ...r, kind: 'repetition', words: [first, first + r.text.split(' ').length - 1] });
		}
	if (kinds.has('pause'))
		for (const r of findVideoTranscriptPauses(words, options.pauses)) {
			const after = words.findIndex((w) => w.start >= r.to - VIDEO_TIME_EPSILON);
			out.push({ ...r, kind: 'pause', words: [Math.max(0, after - 1), Math.max(0, after)] });
		}
	return out.sort((a, b) => a.from - b.from || a.to - b.to);
}

/** Cut ranges shrunk by `keep` ms at each end, so a little breath stays either side; ranges that vanish are dropped. */
export function videoCutsWithMargin<T extends { from: number; to: number }>(ranges: readonly T[], keep: number): T[] {
	return ranges.map((r) => ({ ...r, from: r.from + keep, to: r.to - keep })).filter((r) => r.to - r.from > VIDEO_TIME_EPSILON);
}
