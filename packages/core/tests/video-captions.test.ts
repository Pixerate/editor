// Captions (#557): word-time interpolation, speakers, line breaking, timing through cuts and ramps, SRT / VTT export and import, the reveal in every renderer, and the tools.
import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import {
	applyVideoEdits,
	breakVideoCaptions,
	createVideoEditorToolProvider,
	drawVideoFrame,
	exportVideoCaptions,
	formatVideoCaptionTime,
	interpolateVideoTranscriptWords,
	parseVideoProject,
	parseVideoTranscript,
	planVideoCaptions,
	toVideoFfmpeg,
	videoCaptionEdits,
	videoCaptionRevealWords,
	videoCaptionsStale,
	videoCaptionSourceWords,
	videoCaptionStyleEdits,
	videoClipTimeOfSource,
	videoEditCaptionEdit,
	videoFrameAt,
	videoFrameToSvg,
	videoSpeedRampEdit,
	videoTextWordPlacement,
	VideoEditorController,
	type VideoCaptionWord,
	type VideoEdit,
	type VideoMediaClip,
	type VideoProject,
	type VideoTextClip,
	type VideoTranscriptWord
} from '../src/video-editor';

/** Ada: "Hello and welcome to the show." Bob: "Thanks for having me." Ada: "So today we talk about captions that follow the words exactly." */
const WORDS: VideoTranscriptWord[] = [
	['Hello', 500, 800, 'ada'],
	['and', 850, 1000, 'ada'],
	['welcome', 1050, 1400, 'ada'],
	['to', 1450, 1550, 'ada'],
	['the', 1600, 1700, 'ada'],
	['show.', 1750, 2100, 'ada'],
	['Thanks', 3000, 3300, 'bob'],
	['for', 3350, 3500, 'bob'],
	['having', 3550, 3900, 'bob'],
	['me.', 3950, 4300, 'bob'],
	['So', 5000, 5200, 'ada'],
	['today', 5250, 5600, 'ada'],
	['we', 5650, 5750, 'ada'],
	['talk', 5800, 6000, 'ada'],
	['about', 6050, 6300, 'ada'],
	['captions', 6350, 6800, 'ada'],
	['that', 6850, 7000, 'ada'],
	['follow', 7050, 7350, 'ada'],
	['the', 7400, 7500, 'ada'],
	['words', 7550, 7900, 'ada'],
	['exactly.', 7950, 8500, 'ada']
].map(([word, start, end, speaker]) => ({ word: word as string, start: start as number, end: end as number, speaker: speaker as string }));

function project(clips: Record<string, unknown>[] = [{ id: 'v', type: 'media', asset: 'talk', start: 0, duration: 10000 }], asset: Record<string, unknown> = {}): VideoProject {
	return parseVideoProject({
		version: 1,
		width: 1920,
		height: 1080,
		fps: 30,
		assets: [{ id: 'talk', kind: 'video', src: 'talk.mp4', duration: 20000, width: 1920, height: 1080, transcript: WORDS, speakers: [{ id: 'ada', name: 'Ada' }, { id: 'bob', name: 'Bob' }], ...asset }],
		tracks: [{ id: 'v1', kind: 'video', clips }]
	});
}
const ok = (p: VideoProject, edits: VideoEdit | VideoEdit[]) => {
	const r = applyVideoEdits(p, edits);
	if (!r.ok) throw new Error(r.error);
	return r.project;
};
const generated = (p: VideoProject, patch: Record<string, unknown> = {}) => ok(p, videoCaptionEdits(p, { patch }).edits);
const captions = (p: VideoProject) => p.tracks[0].clips as VideoTextClip[];

function recorder() {
	const calls: string[] = [];
	const ctx: any = new Proxy(
		{ globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', filter: 'none', font: '', textAlign: 'left', textBaseline: 'top', strokeStyle: '', lineWidth: 1, measureText: (s: string) => ({ width: s.length * 10 }) },
		{
			get: (t: any, k: string) => (k in t ? t[k] : (...args: unknown[]) => calls.push(`${k}(${args.map((x) => (typeof x === 'number' ? Math.round(x * 100) / 100 : typeof x === 'string' ? x : typeof x)).join(',')})`)),
			set: (t: any, k: string, v: unknown) => {
				t[k] = v;
				calls.push(`${k}=${typeof v === 'number' ? Math.round(v * 1000) / 1000 : String(v)}`);
				return true;
			}
		}
	);
	return { ctx, calls };
}

describe('word-time interpolation', () => {
	it('shares a segment among its words by length', () => {
		expect(interpolateVideoTranscriptWords([{ word: 'a' }, { word: 'extraordinary' }], { start: 0, end: 1400 })).toEqual([
			{ word: 'a', start: 0, end: 100 },
			{ word: 'extraordinary', start: 100, end: 1400 }
		]);
	});

	it('keeps the times words have as anchors and fills in between', () => {
		expect(interpolateVideoTranscriptWords([{ word: 'one' }, { word: 'two', start: 1000 }, { word: 'three' }], { start: 0, end: 2000 })).toEqual([
			{ word: 'one', start: 0, end: 1000 },
			{ word: 'two', start: 1000, end: 1375 },
			{ word: 'three', start: 1375, end: 2000 }
		]);
		// Known ends anchor too, and speakers ride along.
		expect(interpolateVideoTranscriptWords([{ word: 'hi', end: 200, speaker: 's1' }, { word: 'there' }], { start: 0, end: 1000 })).toEqual([
			{ word: 'hi', start: 0, end: 200, speaker: 's1' },
			{ word: 'there', start: 200, end: 1000 }
		]);
		expect(() => interpolateVideoTranscriptWords([{ word: 'x' }], { start: NaN, end: 10 })).toThrow('numeric start and end');
	});

	it('times SRT cues and Whisper segments with gaps by length', () => {
		const srt = '1\n00:00:01,000 --> 00:00:02,000\nHello <i>big</i>\nworld\n';
		expect(parseVideoTranscript(srt)).toEqual({
			words: [
				{ word: 'Hello', start: 1000, end: 1385 },
				{ word: 'big', start: 1385, end: 1615 },
				{ word: 'world', start: 1615, end: 2000 }
			],
			approximate: true
		});
		const gappy = { segments: [{ start: 0, end: 2, words: [{ word: 'known', start: 0, end: 0.5 }, { word: 'lost' }, { word: 'end', start: 1.5, end: 2 }] }] };
		expect(parseVideoTranscript(gappy)).toEqual({
			words: [
				{ word: 'known', start: 0, end: 500 },
				{ word: 'lost', start: 500, end: 1500 },
				{ word: 'end', start: 1500, end: 2000 }
			],
			approximate: true
		});
		// Without segment times there is nothing to share out.
		expect(() => parseVideoTranscript({ segments: [{ words: [{ word: 'lost' }] }] })).toThrow('Word 1 needs a word and numeric start and end.');
	});
});

describe('speakers', () => {
	it('reads WebVTT voice tags, switching mid-cue', () => {
		const vtt = 'WEBVTT\n\n00:00.000 --> 00:01.000\n<v Ada Lovelace>Hi Bob</v> <v.loud Bob>Hey\n\n00:02.000 --> 00:03.000\n<v Ada Lovelace>Bye &amp; thanks\n';
		const r = parseVideoTranscript(vtt);
		expect(r.speakers).toEqual([
			{ id: 'ada-lovelace', name: 'Ada Lovelace' },
			{ id: 'bob', name: 'Bob' }
		]);
		expect(r.words.map((w) => [w.word, w.speaker])).toEqual([
			['Hi', 'ada-lovelace'],
			['Bob', 'ada-lovelace'],
			['Hey', 'bob'],
			['Bye', 'ada-lovelace'],
			['&', 'ada-lovelace'],
			['thanks', 'ada-lovelace']
		]);
	});

	it('reads diarized JSON (WhisperX) with a speaker table', () => {
		const json = { speakers: [{ id: 'SPEAKER_00', name: 'Host' }], segments: [{ start: 0, end: 1, speaker: 'SPEAKER_00', words: [{ word: 'Hi', start: 0, end: 0.4 }, { word: 'all', start: 0.5, end: 1, speaker: 'SPEAKER_01' }] }] };
		const r = parseVideoTranscript(json);
		expect(r.words).toEqual([
			{ word: 'Hi', start: 0, end: 400, speaker: 'SPEAKER_00' },
			{ word: 'all', start: 500, end: 1000, speaker: 'SPEAKER_01' }
		]);
		expect(r.speakers).toEqual([
			{ id: 'SPEAKER_00', name: 'Host' },
			{ id: 'SPEAKER_01', name: 'SPEAKER_01' }
		]);
	});

	it('checks the speaker table on assets', () => {
		expect(project().assets[0].speakers).toEqual([
			{ id: 'ada', name: 'Ada' },
			{ id: 'bob', name: 'Bob' }
		]);
		expect(() => project(undefined, { speakers: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }] })).toThrow('assets[0].speakers[1].id repeats "a"');
		expect(() => project(undefined, { speakers: [{ id: 'a' }] })).toThrow('assets[0].speakers[0].name');
		expect(() => project(undefined, { speakers: [{ id: 'a', name: 'A', colour: 'red' }] })).toThrow('is not a speaker field');
	});
});

describe('line breaking', () => {
	const words = (p = project()) => videoCaptionSourceWords(p, 'v1');

	it('breaks at speakers, sentences and line length, and balances two lines', () => {
		const c = breakVideoCaptions(words());
		expect(c.map((x) => x.text)).toEqual(['Hello and welcome to the show.', 'Thanks for having me.', 'So today we talk about captions\nthat follow the words exactly.']);
		expect(c.map((x) => [x.start, x.end, x.speaker])).toEqual([
			[500, 2100, 'Ada'],
			[3000, 4300, 'Bob'],
			[5000, 8500, 'Ada']
		]);
		expect(c[2].words[0]).toEqual({ text: 'So', start: 5000, end: 5200 });
	});

	it('keeps to maxChars and maxLines, splits at pauses and maxDuration, and holds short captions', () => {
		const one = breakVideoCaptions(words(), { maxLines: 1, maxChars: 20 });
		for (const c of one) for (const l of c.lines) expect(l.length).toBeLessThanOrEqual(20);
		expect(one.every((c) => c.lines.length === 1)).toBe(true);
		expect(one.map((c) => c.text)).toContain('Hello and welcome to');
		// A 300 ms gap splits with pauseMs 300.
		const gaps = breakVideoCaptions(words(), { pauseMs: 300 });
		expect(gaps[0].text).toBe('Hello and welcome to the show.');
		const short = breakVideoCaptions(words(), { maxDuration: 1000 });
		for (const c of short) expect(c.words[c.words.length - 1].end - c.words[0].start).toBeLessThanOrEqual(1000);
		// A lone short word is held to the minimum where the gap allows, never into the next.
		const held = breakVideoCaptions([{ text: 'Hi.', start: 0, end: 200, clip: 'c' }, { text: 'Yo.', start: 500, end: 700, clip: 'c' }], { pauseMs: 300 });
		expect(held.map((c) => [c.start, c.end])).toEqual([
			[0, 500],
			[500, 1300]
		]);
	});

	it('labels a caption with its speaker when the speaker changes', () => {
		const c = breakVideoCaptions(words(), { speakerLabels: true });
		expect(c.map((x) => x.text)).toEqual(['Ada: Hello and welcome to the show.', 'Bob: Thanks for having me.', 'Ada: So today we talk about captions\nthat follow the words exactly.']);
		expect(c[0].label).toBe('Ada:');
		// Without speakers there is no label.
		const plain: VideoCaptionWord[] = [{ text: 'Hi.', start: 0, end: 200, clip: 'c' }];
		expect(breakVideoCaptions(plain, { speakerLabels: true })[0].text).toBe('Hi.');
	});
});

describe('timing through the edit', () => {
	const firstOf = (p: VideoProject, word: string) => videoCaptionSourceWords(p, 'v1').find((w) => w.text === word)!;

	it('follows in points, speed and cuts', () => {
		// Speed 2 from source 0: "So" at source 5000 plays at 2500.
		expect(firstOf(project([{ id: 'v', type: 'media', asset: 'talk', start: 0, duration: 5000, speed: 2 }]), 'So')).toMatchObject({ start: 2500, end: 2600 });
		// Bob's line cut out: the second clip plays from source 4500 at 2500.
		const cut = project([
			{ id: 'a', type: 'media', asset: 'talk', start: 0, duration: 2500 },
			{ id: 'b', type: 'media', asset: 'talk', start: 2500, duration: 5500, in: 4500 }
		]);
		const plan = planVideoCaptions(cut);
		expect(plan.captions.map((c) => c.text)).toEqual(['Hello and welcome to the show.', 'So today we talk about captions\nthat follow the words exactly.']);
		expect(plan.captions[1]).toMatchObject({ start: 3000, end: 6500 });
		// A word cut in half keeps its place if its middle plays, clamped to the clip.
		const trimmed = videoCaptionSourceWords(project([{ id: 'v', type: 'media', asset: 'talk', start: 1000, duration: 2000, in: 600 }]), 'v1');
		expect(trimmed[0]).toMatchObject({ text: 'Hello', start: 1000, end: 1200 });
	});

	it('follows a speed ramp exactly', () => {
		const base = project();
		const ramped = ok(base, videoSpeedRampEdit(base.tracks[0].clips[0] as VideoMediaClip, [{ duration: 2000, speed: 1 }, { duration: 4000, speed: 2 }]));
		const clip = ramped.tracks[0].clips[0] as VideoMediaClip;
		const so = firstOf(ramped, 'So');
		// Source 5000 is 2000 ms at 1× and then 3000 ms of source at 2×: 3500 on the timeline.
		expect(so.start).toBeCloseTo(3500, 0);
		expect(so.start).toBeCloseTo(clip.start + videoClipTimeOfSource(clip, 5000)!, 6);
		const plan = planVideoCaptions(ramped);
		expect(plan.captions[2].start).toBeCloseTo(3500, 0);
		expect(plan.captions[2].end).toBeCloseTo(2000 + (8500 - 2000) / 2, 0);
	});
});

describe('SubRip and WebVTT', () => {
	it('formats times and escapes text', () => {
		expect(formatVideoCaptionTime(3723004.4, 'srt')).toBe('01:02:03,004');
		expect(formatVideoCaptionTime(59999.6, 'vtt')).toBe('00:01:00.000');
		expect(formatVideoCaptionTime(-5, 'vtt')).toBe('00:00:00.000');
		let p = generated(project());
		p = ok(p, videoEditCaptionEdit(p, 'cap1', { text: 'A <b> & B --> C\n\nnext' }).edit);
		const srt = exportVideoCaptions(p, undefined, 'srt');
		expect(srt.split('\n\n')[0]).toBe('1\n00:00:00,500 --> 00:00:02,100\nA <b> & B -> C\nnext');
		const vtt = exportVideoCaptions(p, 'captions', 'vtt');
		expect(vtt.startsWith('WEBVTT\n\n00:00:00.500 --> 00:00:02.100\n<v Ada>A &lt;b&gt; &amp; B --&gt; C\nnext\n\n')).toBe(true);
		expect(vtt).toContain('\n00:00:03.000 --> 00:00:04.300\n<v Bob>Thanks for having me.\n');
	});

	it('round-trips through the transcript reader, speakers included', () => {
		const p = generated(project(), { speakerLabels: true });
		const srt = exportVideoCaptions(p, undefined, 'srt');
		expect(srt).toContain('2\n00:00:03,000 --> 00:00:04,300\nBob: Thanks for having me.\n');
		const fromSrt = parseVideoTranscript(srt);
		expect(fromSrt.words.filter((w) => !w.word.endsWith(':')).map((w) => w.word)).toEqual(WORDS.map((w) => w.word));
		const vtt = exportVideoCaptions(p, undefined, 'vtt');
		// The label gives way to a voice tag.
		expect(vtt).toContain('<v Ada>Hello and welcome to the show.');
		const back = parseVideoTranscript(vtt);
		expect(back.words.map((w) => w.word)).toEqual(WORDS.map((w) => w.word));
		expect(back.words.map((w) => w.speaker)).toEqual(WORDS.map((w) => w.speaker));
		expect(back.speakers).toEqual([
			{ id: 'ada', name: 'Ada' },
			{ id: 'bob', name: 'Bob' }
		]);
		// Every word lands inside its caption's time, shared by length.
		for (const w of back.words) {
			const c = captions(p).find((x) => x.start <= w.start + 0.5 && x.start + x.duration >= w.end - 0.5);
			expect(c, w.word).toBeDefined();
		}
		expect(back.words[10]).toMatchObject({ word: 'So', start: 5000 });
	});

	it('refuses an unknown format or a track that is not a caption track', () => {
		const p = generated(project());
		expect(() => exportVideoCaptions(p, undefined, 'ass' as 'srt')).toThrow('"ass" is not a caption format');
		expect(() => exportVideoCaptions(p, 'v1', 'srt')).toThrow('Track "v1" is not a caption track; the caption tracks are "captions"');
		expect(() => exportVideoCaptions(project(), undefined, 'srt')).toThrow('There is no caption track yet');
	});
});

describe('the caption track', () => {
	it('generates a styled track, records its source and signature, and regenerates in place', () => {
		const p = generated(project(), { anchor: 'top', fontSize: 48 });
		const track = p.tracks[0];
		expect(track).toMatchObject({ id: 'captions', kind: 'video', name: 'Captions', captions: { anchor: 'top', fontSize: 48, source: 'v1' } });
		expect(track.captions!.signature).toMatch(/^[0-9a-f]{8}$/);
		expect(captions(p).map((c) => c.id)).toEqual(['cap1', 'cap2', 'cap3']);
		expect(captions(p)[2]).toMatchObject({ type: 'text', start: 5000, duration: 3500, anchor: 'top', fontSize: 48, margin: 80, caption: { speaker: 'Ada' } });
		expect(captions(p)[2].caption!.words[1]).toEqual({ text: 'today', start: 250, end: 600 });
		expect(videoCaptionsStale(p)).toEqual({ stale: false });
		const again = videoCaptionEdits(p, { patch: { maxLines: 1 } });
		expect(again).toMatchObject({ track: 'captions', newTrack: false, removed: ['cap1', 'cap2', 'cap3'] });
		const q = ok(p, again.edits);
		expect(q.tracks).toHaveLength(2);
		expect(captions(q).every((c) => !c.text.includes('\n'))).toBe(true);
		expect(q.tracks[0].captions).toMatchObject({ anchor: 'top', maxLines: 1 });
	});

	it('goes stale when the transcript or the cut changes, but not for hand edits', () => {
		const p = generated(project());
		const edited = ok(p, videoEditCaptionEdit(p, 'cap2', { text: 'Thanks for having me!' }).edit);
		expect(videoCaptionsStale(edited).stale).toBe(false);
		const words = WORDS.map((w) => (w.word === 'show.' ? { ...w, word: 'programme.' } : w));
		const retyped = ok(p, { op: 'update_asset', asset: 'talk', set: { transcript: words } });
		expect(videoCaptionsStale(retyped)).toMatchObject({ stale: true, reason: expect.stringContaining('generate_video_captions again') });
		const trimmed = ok(p, { op: 'trim_clip', clip: 'v', edge: 'start', to: 4500 });
		expect(videoCaptionsStale(trimmed).stale).toBe(true);
		const fresh = ok(retyped, videoCaptionEdits(retyped).edits);
		expect(captions(fresh)[0].text).toBe('Hello and welcome to the programme.');
		expect(videoCaptionsStale(fresh).stale).toBe(false);
	});

	it('restyles every caption at once and saves the rules for later', () => {
		const p = generated(project());
		const r = videoCaptionStyleEdits(p, { color: '#ffcc00', background: 'none', reveal: 'word', maxChars: 30 });
		const q = ok(p, r.edits);
		expect(r.restyled).toEqual(['cap1', 'cap2', 'cap3']);
		expect(captions(q).every((c) => c.color === '#ffcc00' && c.background === undefined)).toBe(true);
		expect(q.tracks[0].captions).toMatchObject({ reveal: 'word', maxChars: 30, background: 'none' });
		expect(() => videoCaptionStyleEdits(p, { source: 'v1' })).toThrow('"source" is written by generate_video_captions');
		expect(() => videoCaptionStyleEdits(p, { reveal: 'letter' })).toThrow('captions.reveal must be one of "line", "word"');
		expect(() => videoCaptionStyleEdits(p, { maxLines: 3 })).toThrow('captions.maxLines must be between 1 and 2');
		expect(() => videoCaptionStyleEdits(project(), { color: 'red' })).toThrow('There is no caption track yet');
	});

	it('edits one caption, re-timing its words', () => {
		const p = generated(project());
		const { clip } = videoEditCaptionEdit(p, 'cap3', { start: 4500, end: 8000 });
		expect(clip).toMatchObject({ start: 4500, duration: 3500, caption: { edited: true } });
		expect(clip.caption!.words[0]).toEqual({ text: 'So', start: 0, end: 200 });
		const typo = videoEditCaptionEdit(p, 'cap2', { text: 'Thanks for having me!!' }).clip;
		expect(typo.caption!.words.map((w) => [w.text, w.start])).toEqual([
			['Thanks', 0],
			['for', 350],
			['having', 550],
			['me!!', 950]
		]);
		const reworded = videoEditCaptionEdit(p, 'cap2', { text: 'Glad to be here' }).clip;
		expect(reworded.caption!.words.map((w) => w.text)).toEqual(['Glad', 'to', 'be', 'here']);
		expect(reworded.caption!.words[3].end).toBe(1300);
		expect(() => videoEditCaptionEdit(p, 'cap2', { start: 1000 })).toThrow('would overlap "cap1"');
		expect(() => videoEditCaptionEdit(p, 'cap2', { end: 2000 })).toThrow('before it starts');
		expect(() => videoEditCaptionEdit(p, 'v', { text: 'x' })).toThrow('Clip "v" is not a caption');
		expect(() => videoEditCaptionEdit(p, 'nope', { text: 'x' })).toThrow('There is no clip "nope"');
		expect(() => videoEditCaptionEdit(p, 'cap2', { text: '  ' })).toThrow('needs some text');
		expect(() => videoEditCaptionEdit(p, 'cap2', {})).toThrow('Nothing to change');
	});

	it('refuses captions on an audio track or with nothing transcribed', () => {
		const p = ok(project(), { op: 'add_track', track: { id: 'a1', kind: 'audio' } });
		expect(() => videoCaptionEdits(p, { track: 'a1' })).toThrow('Track "a1" is an audio track');
		expect(() => applyVideoEdits(p, { op: 'update_track', track: 'a1', set: { captions: {} } })).not.toThrow();
		expect(applyVideoEdits(p, { op: 'update_track', track: 'a1', set: { captions: {} } })).toMatchObject({ ok: false, error: expect.stringContaining('only a video track can hold them') });
		const bare = project(undefined, { transcript: undefined, speakers: undefined });
		expect(() => planVideoCaptions(bare)).toThrow('No clip plays a transcribed asset');
	});
});

describe('drawing captions', () => {
	const revealed = (style: Record<string, unknown>) => generated(project(), { reveal: 'word', ...style });

	it('reveals words as they are said, with their entrance', () => {
		const p = revealed({ wordEntrance: 'fade' });
		const clip = captions(p)[0];
		// 300 ms in ("Hello" from 0, "and" from 350): Hello fading in, the rest not yet said.
		const words = videoCaptionRevealWords(clip, p.tracks[0].captions, 75)!;
		expect(words.map((w) => [w.text, w.started])).toEqual([
			['Hello', true],
			['and', false],
			['welcome', false],
			['to', false],
			['the', false],
			['show.', false]
		]);
		expect(words[0].opacity).toBeGreaterThan(0.5);
		expect(words[0].opacity).toBeLessThan(1);
		expect(words[1].opacity).toBe(0);
		const slide = videoCaptionRevealWords(clip, { reveal: 'word', wordEntrance: 'slide' }, 50)!;
		expect(slide[0].dy).toBeGreaterThan(0);
		expect(videoCaptionRevealWords(clip, { reveal: 'line' }, 50)).toBeNull();
		// A label of several words still lines up with the timed words.
		const long = generated(project(undefined, { speakers: [{ id: 'ada', name: 'Ada Lovelace' }, { id: 'bob', name: 'Bob' }] }), { reveal: 'word', speakerLabels: true });
		expect(videoCaptionRevealWords(captions(long)[0], long.tracks[0].captions, 0)!.slice(0, 4).map((w) => [w.text, w.opacity])).toEqual([
			['Ada', 1],
			['Lovelace:', 1],
			['Hello', 1],
			['and', 0]
		]);
		// Speaker labels show from the start.
		const labelled = generated(project(), { reveal: 'word', speakerLabels: true });
		expect(videoCaptionRevealWords(captions(labelled)[0], labelled.tracks[0].captions, 0)!.slice(0, 2).map((w) => [w.text, w.opacity])).toEqual([
			['Ada:', 1],
			['Hello', 1]
		]);
	});

	it('places words at their final place, from the left, or centred as the line grows', () => {
		const rect = { x: 0, y: 0, width: 1000, height: 500 };
		const t = { text: 'aa bb', color: '#fff', fontSize: 10, fontFamily: 'sans-serif', fontWeight: 700, background: '#000', words: [{ text: 'aa', line: 0, opacity: 1, dy: 0, started: true }, { text: 'bb', line: 0, opacity: 0, dy: 0, started: false }] };
		const width = (s: string) => s.length * 10;
		// The whole line is 50 wide, centred at 500: "aa" at 475 in every growth but center.
		const whole = videoTextWordPlacement(rect, { ...t, growth: 'whole' }, width);
		expect(whole.words).toEqual([{ text: 'aa', x: 475, y: 250, opacity: 1 }]);
		expect(whole.box).toMatchObject({ x: 470, width: 60 });
		const left = videoTextWordPlacement(rect, { ...t, growth: 'left' }, width);
		expect(left.words[0].x).toBe(475);
		expect(left.box).toMatchObject({ x: 470, width: 30 });
		const center = videoTextWordPlacement(rect, { ...t, growth: 'center' }, width);
		expect(center.words[0].x).toBe(490);
		expect(center.box).toMatchObject({ x: 485, width: 30 });
	});

	it('draws the reveal on the canvas and in SVG, and the whole line otherwise', () => {
		const p = revealed({ lineGrowth: 'center' });
		const frame = videoFrameAt(p, 1100);
		const layer = frame.layers.find((l) => l.type === 'text')!;
		expect(layer.text?.growth).toBe('center');
		expect(layer.text?.words?.filter((w) => w.started).map((w) => w.text)).toEqual(['Hello', 'and', 'welcome']);
		const svg = videoFrameToSvg(frame);
		expect(svg).toContain('>welcome</text>');
		expect(svg).not.toContain('>show.</text>');
		const { ctx, calls } = recorder();
		drawVideoFrame(ctx, frame, () => null);
		expect(calls.filter((c) => c.startsWith('fillText(')).map((c) => c.split(',')[0])).toEqual(['fillText(Hello', 'fillText(and', 'fillText(welcome']);
		const line = videoFrameAt(generated(project()), 1100);
		expect(line.layers.find((l) => l.type === 'text')!.text?.words).toBeUndefined();
		expect(videoFrameToSvg(line)).toContain('>Hello and welcome to the show.</tspan>');
	});

	it('exports the reveal through drawtext where it can, and notes where it cannot', () => {
		const centred = toVideoFfmpeg(revealed({ lineGrowth: 'center' }));
		expect(centred.filterComplex).toContain('text=Hello and:');
		expect(centred.filterComplex).toContain("enable='gte(t,0.85)*lt(t,1.05)'");
		expect(centred.notes.join(' ')).not.toContain('Caption "cap1"');
		const whole = toVideoFfmpeg(revealed({}));
		expect(whole.filterComplex).not.toContain('text=Hello and:');
		expect(whole.notes.join(' ')).toContain('Caption "cap1" is revealed word by word with lineGrowth "whole"');
		const faded = toVideoFfmpeg(revealed({ lineGrowth: 'center', wordEntrance: 'slide' }));
		expect(faded.notes.join(' ')).toContain('without their "slide" entrance');
		const images = toVideoFfmpeg(revealed({ lineGrowth: 'center' }), { titleImage: () => 'title.png' });
		expect(images.notes.join(' ')).toContain('a title image cannot reveal its words');
	});
});

describe('caption tools', () => {
	const setup = (p: VideoProject, readOnly = false) => {
		const controller = new VideoEditorController({ project: p });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { id: 'video', namespace: '', readOnly }));
		const call = async (name: string, args: Record<string, unknown>) => {
			const r = await registry.callTool(name, args);
			return { isError: !!r.isError, data: r.structuredContent as any, text: JSON.stringify(r.content) };
		};
		return { controller, registry, call };
	};

	it('generate_video_captions returns the ids and line count as one undo step, and regenerates in place', async () => {
		const { controller, call } = setup(project());
		const dry = await call('generate_video_captions', { dryRun: true });
		expect(dry.data).toMatchObject({ dryRun: true, newTrack: true, count: 3, lines: 4, words: 21 });
		expect(controller.getProject().tracks).toHaveLength(1);
		const r = await call('generate_video_captions', { maxChars: 32, fontSize: 64 });
		expect(r.isError).toBe(false);
		expect(r.data).toMatchObject({ track: 'captions', newTrack: true, source: 'v1', ids: ['cap1', 'cap2', 'cap3'], count: 3, lines: 4, removed: [], style: { maxChars: 32, fontSize: 64 } });
		expect(r.data.captions[1]).toEqual({ id: 'cap2', text: 'Thanks for having me.', start: 3000, end: 4300, speaker: 'Bob' });
		await call('edit_video_caption', { clip: 'cap1', text: 'Hi and welcome.' });
		const again = await call('generate_video_captions', { maxLines: 1 });
		expect(again.data).toMatchObject({ newTrack: false, removed: ['cap1', 'cap2', 'cap3'], editedRemoved: 1 });
		expect(again.data.count).toBeGreaterThan(3);
		expect(again.data.lines).toBe(again.data.count);
		controller.undo();
		expect(controller.getProject().tracks[0].clips).toHaveLength(3);
		controller.undo();
		controller.undo();
		expect(controller.getProject().tracks).toHaveLength(1);
	});

	it('generate_video_captions refuses bad input and changes nothing', async () => {
		const { controller, call } = setup(project());
		const err = async (name: string, args: Record<string, unknown>, pattern: RegExp) => {
			const r = await call(name, args);
			expect(r.isError, name).toBe(true);
			expect(r.text).toMatch(pattern);
		};
		await err('generate_video_captions', { maxChars: 2 }, /maxChars/);
		await err('generate_video_captions', { source: 'nope' }, /There is no track \\"nope\\"/);
		await err('generate_video_captions', { reveal: 'letter' }, /reveal/);
		await err('generate_video_captions', { extra: 1 }, /extra/);
		const bare = setup(project(undefined, { transcript: undefined, speakers: undefined }));
		const r = await bare.call('generate_video_captions', {});
		expect(r.isError).toBe(true);
		expect(r.text).toMatch(/set_video_transcript/);
		expect(controller.getProject().tracks).toHaveLength(1);
	});

	it('set_video_caption_style restyles at once and says when to regenerate', async () => {
		const { controller, call } = setup(project());
		const none = await call('set_video_caption_style', { color: '#fff' });
		expect(none.isError).toBe(true);
		expect(none.text).toMatch(/There is no caption track yet/);
		await call('generate_video_captions', {});
		const look = await call('set_video_caption_style', { anchor: 'top', reveal: 'word', lineGrowth: 'center' });
		expect(look.data).toMatchObject({ track: 'captions', restyled: ['cap1', 'cap2', 'cap3'], regenerate: false, resolved: { anchor: 'top', reveal: 'word', maxChars: 42 } });
		expect((controller.getProject().tracks[0].clips[0] as VideoTextClip).anchor).toBe('top');
		const rule = await call('set_video_caption_style', { maxChars: 30 });
		expect(rule.data.regenerate).toBe(true);
		const reset = await call('set_video_caption_style', { anchor: null });
		expect(reset.data.resolved.anchor).toBe('bottom');
		expect((await call('set_video_caption_style', {})).text).toMatch(/Nothing to change/);
		expect((await call('set_video_caption_style', { track: 'v1', color: '#fff' })).text).toMatch(/not a caption track/);
	});

	it('edit_video_caption fixes text and timing and returns the words', async () => {
		const { controller, call } = setup(project());
		await call('generate_video_captions', {});
		const r = await call('edit_video_caption', { clip: 'cap2', text: 'Thanks for having us.', end: '4.5s' });
		expect(r.data).toMatchObject({ id: 'cap2', track: 'captions', text: 'Thanks for having us.', start: 3000, end: 4500 });
		expect(r.data.words[3].text).toBe('us.');
		expect(r.data.words[3].start).toBeCloseTo(3000 + (950 * 1500) / 1300, 0);
		controller.undo();
		expect((controller.getProject().tracks[0].clips[1] as VideoTextClip).text).toBe('Thanks for having me.');
		for (const [args, pattern] of [
			[{ clip: 'v', text: 'x' }, /is not a caption/],
			[{ clip: 'cap2', start: 0 }, /would overlap \\"cap1\\"/],
			[{ clip: 'cap2' }, /Nothing to change/],
			[{ clip: 'cap2', text: '' }, /text/]
		] as const) {
			const bad = await call('edit_video_caption', args);
			expect(bad.isError, JSON.stringify(args)).toBe(true);
			expect(bad.text).toMatch(pattern);
		}
	});

	it('export_video_captions returns SRT or VTT without changing anything, and says when it is stale', async () => {
		const { controller, call } = setup(project());
		const none = await call('export_video_captions', { format: 'srt' });
		expect(none.isError).toBe(true);
		await call('generate_video_captions', {});
		const before = controller.getProject();
		const srt = await call('export_video_captions', { format: 'srt' });
		expect(srt.data).toMatchObject({ track: 'captions', format: 'srt', count: 3, stale: false });
		expect(srt.data.text.startsWith('1\n00:00:00,500 --> 00:00:02,100\nHello and welcome to the show.\n\n2\n')).toBe(true);
		const vtt = await call('export_video_captions', { format: 'vtt', track: 'captions' });
		expect(vtt.data.text).toContain('<v Bob>Thanks for having me.');
		expect(controller.getProject()).toBe(before);
		await call('trim_video_clip', { clip: 'v', edge: 'start', to: 4500 });
		const stale = await call('export_video_captions', { format: 'srt' });
		expect(stale.data).toMatchObject({ stale: true, reason: expect.stringContaining('generate_video_captions') });
		expect((await call('export_video_captions', { format: 'ass' })).isError).toBe(true);
	});

	it('set_video_transcript keeps speakers, and get_video_transcript returns them', async () => {
		const { controller, call } = setup(project(undefined, { transcript: undefined, speakers: undefined }));
		const vtt = 'WEBVTT\n\n00:00:00.500 --> 00:00:02.000\n<v Ada>Hello there.\n';
		const r = await call('set_video_transcript', { asset: 'talk', text: vtt });
		expect(r.data).toMatchObject({ words: 2, approximate: true, speakers: [{ id: 'ada', name: 'Ada' }] });
		expect(controller.getProject().assets[0].speakers).toEqual([{ id: 'ada', name: 'Ada' }]);
		const words = await call('set_video_transcript', { asset: 'talk', words: [{ word: 'Hi', start: 0, end: 300, speaker: 's0' }], speakers: [{ id: 's0', name: 'Host' }] });
		expect(words.data.speakers).toEqual([{ id: 's0', name: 'Host' }]);
		const read = await call('get_video_transcript', {});
		expect(read.data.words[0]).toMatchObject({ word: 'Hi', speaker: 's0' });
		const bad = await call('set_video_transcript', { asset: 'talk', words: [{ word: 'Hi', start: 0, end: 300, speaker: 'x' }], speakers: [{ id: 's0', name: 'Host' }] });
		expect(bad.isError).toBe(true);
		expect(bad.text).toMatch(/speaker \\"x\\", which \\"speakers\\" does not/);
	});

	it('hides the write tools while read-only and keeps the export', async () => {
		const ro = setup(generated(project()), true);
		const names = ro.registry.listTools().tools.map((t) => t.name);
		for (const n of ['generate_video_captions', 'set_video_caption_style', 'edit_video_caption']) expect(names).not.toContain(n);
		expect(names).toContain('export_video_captions');
		expect((await ro.call('export_video_captions', { format: 'vtt' })).isError).toBe(false);
	});

	it('get_video_project shows the caption track', async () => {
		const { call } = setup(generated(project()));
		const p = (await call('get_video_project', {})).data;
		expect(p.tracks[0]).toMatchObject({ id: 'captions', captions: { source: 'v1' } });
		expect(p.tracks[0].clips[0].caption.words[0]).toEqual({ text: 'Hello', start: 0, end: 300 });
	});
});
