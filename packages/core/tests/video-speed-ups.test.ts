import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import {
	buildVideoAudioPeaks,
	createVideoEditorToolProvider,
	findVideoClip,
	findVideoSpeedUps,
	parseVideoProject,
	planVideoSpeedUps,
	videoClipInputEvents,
	videoClipSourceTime,
	videoClipSpeedAt,
	videoProjectDuration,
	videoSpeedUpSegments,
	videoValueAt,
	VideoEditorController,
	type VideoInputEvents,
	type VideoMediaClip,
	type VideoProject,
	type VideoTranscriptWord
} from '../src/video-editor';

/** Clicks (press at t, release 80 ms later) at the given source times. */
function clicks(times: number[], extra: Partial<VideoInputEvents> = {}): VideoInputEvents {
	return { down: times.map((t) => ({ t, x: 400, y: 300, button: 0 })), up: times.map((t) => ({ t: t + 80, x: 400, y: 300, button: 0 })), ...extra };
}

/** A project playing a 20 s recording on clip "rec" (start 0, in 0 unless given). */
function project(asset: Record<string, unknown> = {}, clip: Record<string, unknown> = {}, more: Record<string, unknown> = {}): VideoProject {
	return parseVideoProject({
		version: 1,
		width: 1920,
		height: 1080,
		fps: 30,
		assets: [{ id: 'screen', kind: 'video', src: 'screen.mp4', duration: 20000, width: 1920, height: 1080, ...asset }],
		tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'rec', type: 'media', asset: 'screen', start: 0, duration: 20000, ...clip }] }],
		...more
	});
}

const rec = (p: VideoProject) => findVideoClip(p, 'rec')!.clip as VideoMediaClip;
const FOUR_CLICKS = clicks([1500, 2500, 15000, 16500]);

/** 20 s of sound at 1 kHz: loud except where `quiet` says. */
function peaks(quiet: [number, number][]) {
	const rate = 1000;
	const samples = new Float32Array(20 * rate);
	for (let i = 0; i < samples.length; i++) samples[i] = quiet.some(([a, b]) => i >= a && i < b) ? 0 : i % 2 ? 0.5 : -0.5;
	return buildVideoAudioPeaks([samples], rate, 10);
}

describe('findVideoSpeedUps', () => {
	it('idle-pointer: stretches with no input, less a margin next to the action but not at the clip ends', () => {
		const r = findVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: 'idle-pointer' });
		// Activity at 1500/1580, 2500/2580, 15000/15080, 16500/16580; gaps of at least 2 s: 2580–15000 and 16580–20000.
		expect(r.ranges.map((x) => [x.id, x.sourceFrom, x.sourceTo, x.from, x.to, x.speed])).toEqual([
			['speed1', 2880, 14700, 2880, 14700, 6],
			['speed2', 16880, 20000, 16880, 20000, 6]
		]);
		expect(r.ranges[0].reason).toBe('12.4 s without input');
		expect(findVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: 'idle-pointer' })).toEqual(r);
	});

	it('idle-pointer: pointer moves count as activity, jitter under stillPx does not', () => {
		const pointer = [{ t: 8000, x: 400, y: 300 }, { t: 8100, x: 402, y: 301 }, { t: 9000, x: 900, y: 600 }];
		const r = findVideoSpeedUps(project({ events: clicks([1000], { pointer }) }), 'rec', { source: 'idle-pointer', keepMs: 0 });
		// The first sample sets the position; the jitter at 8100 is not a move; 9000 is.
		expect(r.ranges.map((x) => [x.sourceFrom, x.sourceTo])).toEqual([
			[1080, 9000],
			[9000, 20000]
		]);
		expect(findVideoSpeedUps(project({ events: clicks([1000], { pointer }) }), 'rec', { source: 'idle-pointer', keepMs: 0, stillPx: 1 }).ranges.map((x) => x.sourceTo)).toEqual([8100, 20000]);
	});

	it('typing: bursts of keys closer than gapMs, long and fast enough; shortcuts do not count', () => {
		const keys = [...Array.from({ length: 16 }, (_, i) => ({ t: 5000 + i * 200, key: 'a' })), { t: 12000, key: 'b' }, { t: 12500, key: 's', mods: ['meta' as const] }, ...Array.from({ length: 4 }, (_, i) => ({ t: 15000 + i * 900, key: 'c' }))];
		const p = project({ events: { keys } });
		const r = findVideoSpeedUps(p, 'rec', { source: 'typing' });
		// 5000–8000 is 16 keys in 3 s; 15000–17700 is 4 keys in 2.7 s, under 2 a second.
		expect(r.ranges.map((x) => [x.sourceFrom, x.sourceTo, x.speed, x.reason])).toEqual([[5000, 8000, 3, '16 keys in 3.0 s']]);
		expect(findVideoSpeedUps(p, 'rec', { source: 'typing', minKeysPerSecond: 1 }).ranges).toHaveLength(2);
		// A smaller gap breaks the slow burst up into single keys, too short to keep.
		expect(findVideoSpeedUps(p, 'rec', { source: 'typing', minKeysPerSecond: 1, gapMs: 500 }).ranges).toHaveLength(1);
	});

	it('pauses: gaps between transcript words within the stretch the clip plays', () => {
		const transcript: VideoTranscriptWord[] = [
			{ word: 'first', start: 500, end: 1000 },
			{ word: 'second', start: 1200, end: 1600 },
			{ word: 'later', start: 6000, end: 6500 },
			{ word: 'end', start: 7000, end: 7400 }
		];
		const r = findVideoSpeedUps(project({ transcript }), 'rec', { source: 'pauses' });
		expect(r.ranges.map((x) => [x.sourceFrom, x.sourceTo, x.reason])).toEqual([[1750, 5850, '4.4 s pause after "second"']]);
		// Trimmed to start at 3 s in the source: the pause is cut at the in point (no margin there) and maps to the timeline.
		const t = findVideoSpeedUps(project({ transcript }, { in: 3000, duration: 17000, start: 1000 }), 'rec', { source: 'pauses' });
		expect(t.ranges.map((x) => [x.sourceFrom, x.sourceTo, x.from, x.to])).toEqual([[3000, 5850, 1000, 3850]]);
	});

	it('silence: measured stretches below the threshold', () => {
		const r = findVideoSpeedUps(project(), 'rec', { source: 'silence', peaks: peaks([[3000, 8000], [12000, 12500]]) });
		expect(r.ranges.map((x) => [x.sourceFrom, x.sourceTo, x.speed])).toEqual([[3200, 7800, 4]]);
		expect(() => findVideoSpeedUps(project(), 'rec', { source: 'silence' })).toThrow(/needs the sound levels/);
		expect(() => findVideoSpeedUps(project({ hasAudio: false }), 'rec', { source: 'silence', peaks: peaks([]) })).toThrow(/no sound/);
	});

	it('takes several sources into one list, each at its own default factor, skipping one without data', () => {
		const keys = Array.from({ length: 16 }, (_, i) => ({ t: 5000 + i * 200, key: 'a' }));
		const r = findVideoSpeedUps(project({ events: clicks([1000], { keys }) }), 'rec', { source: ['typing', 'idle-pointer'] });
		expect(r.sources).toEqual(['typing', 'idle-pointer']);
		expect(r.ranges.map((x) => [x.id, x.source, x.sourceFrom, x.sourceTo, x.speed])).toEqual([
			['speed1', 'idle-pointer', 1380, 4700, 6],
			['speed2', 'typing', 5000, 8000, 3],
			['speed3', 'idle-pointer', 8300, 20000, 6]
		]);
		const noKeys = findVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: ['typing', 'idle-pointer'] });
		expect(noKeys.ranges).toHaveLength(2);
		expect(noKeys.notes.join(' ')).toMatch(/no typing/);
		expect(() => findVideoSpeedUps(project(), 'rec', { source: ['typing', 'idle-pointer'] })).toThrow(/no input events/);
		expect(() => findVideoSpeedUps(project(), 'rec', { source: [] })).toThrow(/at least one source/);
		const plan = planVideoSpeedUps(project({ events: clicks([1000], { keys }) }), 'rec', { source: ['typing', 'idle-pointer'] });
		expect(plan.ok && plan.plan.title).toBe('Speed up 3 stretches');
	});

	it('says what is missing for each source, and refuses bad options', () => {
		expect(() => findVideoSpeedUps(project(), 'nope', { source: 'typing' })).toThrow(/no clip "nope"/);
		expect(() => findVideoSpeedUps(project(), 'rec', { source: 'typing' })).toThrow(/no input events/);
		expect(() => findVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: 'typing' })).toThrow(/no typing/);
		expect(() => findVideoSpeedUps(project(), 'rec', { source: 'idle-pointer' })).toThrow(/no input events/);
		expect(() => findVideoSpeedUps(project(), 'rec', { source: 'pauses' })).toThrow(/no transcript/);
		expect(() => findVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: 'idle-pointer', factor: 1 })).toThrow(/above 1/);
		expect(() => findVideoSpeedUps(project({ events: FOUR_CLICKS }, { speed: 2, duration: 10000 }), 'rec', { source: 'idle-pointer', factor: 12 })).toThrow(/at most 10/);
		expect(() => findVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: 'nap' as never })).toThrow(/not a speed-up source/);
	});
});

describe('planVideoSpeedUps', () => {
	it('ramps into and out of each stretch, playing the whole source and saving what it says', () => {
		const p = project({ events: FOUR_CLICKS });
		const r = planVideoSpeedUps(p, 'rec', { source: 'idle-pointer' });
		if (!r.ok) throw new Error(r.error);
		const clip = rec(r.project);
		// Normal speed before the first stretch, full speed in its middle, gliding in between.
		expect(videoClipSpeedAt(clip, 1000)).toBeCloseTo(1, 3);
		expect(videoClipSpeedAt(clip, 2880 + 150)).toBeGreaterThan(1.5);
		expect(videoClipSpeedAt(clip, 2880 + 150)).toBeLessThan(5.5);
		expect(videoClipSpeedAt(clip, 2880 + 1000)).toBeCloseTo(6, 3);
		// The clip still plays the whole 20 s of source, ending where it did in the source.
		expect(videoClipSourceTime(clip, clip.duration)).toBeCloseTo(20000, 3);
		// Each stretch: L source ms play in 2 × 300 ms glides (at 3.5× on average) and the rest at 6×.
		const fast = (L: number) => 600 + (L - 7 * 300) / 6;
		expect(r.clipDurationAfter).toBeCloseTo(20000 - (11820 - fast(11820)) - (3120 - fast(3120)), 3);
		expect(r.saved).toBeCloseTo(r.ranges[0].saved + r.ranges[1].saved, 3);
		// The plan's summary matches what applying it does.
		expect(clip.duration).toBeCloseTo(r.clipDurationAfter, 3);
		expect(r.plan.summary.durationAfter).toBeCloseTo(videoProjectDuration(r.project), 6);
		expect(r.plan.summary.durationDelta).toBeCloseTo(-r.saved, 3);
		expect(r.plan.summary.clipsChanged).toEqual(['rec']);
		expect(r.plan.title).toBe('Speed up 2 idle stretches');
		expect(r.plan.ranges?.map((x) => [x.from, x.to, x.reason])).toEqual([
			[2880, 14700, 'speed-up'],
			[16880, 20000, 'speed-up']
		]);
		// Every click still plays, the last ones earlier.
		const times = videoClipInputEvents(clip, r.project.assets[0], { kinds: ['click'] }).map((e) => Math.round(e.time));
		expect(times).toHaveLength(4);
		expect(times.slice(0, 2)).toEqual([1500, 2500]);
		expect(times[2]).toBeLessThan(15000 - 9000);
	});

	it('shortens the glides of a stretch too short for them and jumps with rampMs 0', () => {
		const { segments, windows, duration } = videoSpeedUpSegments({ from: 0, to: 10000 }, 1, [{ sourceFrom: 4000, sourceTo: 5000, speed: 4 }], 300);
		// 1000 ms of source cannot hold two 300 ms glides (1500 ms at 2.5×): each glide gets 200 ms.
		expect(windows).toEqual([{ start: 4000, ramp: 200, hold: 0, speed: 4 }]);
		expect(segments.map((s) => [s.duration, s.speed, s.toSpeed])).toEqual([
			[4000, 1, undefined],
			[200, 1, 4],
			[200, 4, 1],
			[5000, 1, undefined]
		]);
		expect(duration).toBe(9400);
		expect(videoSpeedUpSegments({ from: 0, to: 10000 }, 1, [{ sourceFrom: 4000, sourceTo: 6000, speed: 4 }], 0).duration).toBe(8500);
	});

	it('keeps a trimmed, double-speed clip on its source and plays the stretches at factor × its speed', () => {
		const p = project({ events: FOUR_CLICKS }, { in: 1000, speed: 2, duration: 9500 });
		const r = planVideoSpeedUps(p, 'rec', { source: 'idle-pointer', factor: 3 });
		if (!r.ok) throw new Error(r.error);
		expect(r.ranges.map((x) => x.speed)).toEqual([6, 6]);
		const clip = rec(r.project);
		expect(videoClipSourceTime(clip, 0)).toBeCloseTo(1000, 3);
		expect(videoClipSourceTime(clip, clip.duration)).toBeCloseTo(20000, 3);
		expect(videoClipSpeedAt(clip, 200)).toBeCloseTo(2, 3);
		expect(clip.duration).toBeCloseTo(r.clipDurationAfter, 3);
	});

	it('mutes the sound where it plays faster than muteAbove, dipping where the glide crosses it', () => {
		const r = planVideoSpeedUps(project({ events: FOUR_CLICKS }, { volume: 0.8 }), 'rec', { source: 'idle-pointer', muteAbove: 2 });
		if (!r.ok) throw new Error(r.error);
		expect(r.muted?.above).toBe(2);
		const clip = rec(r.project);
		expect(videoValueAt(clip.volume, 1000, 1)).toBeCloseTo(0.8, 6);
		// 2× is a fifth of the way through the 1×→6× glide: 60 ms in.
		expect(videoValueAt(clip.volume, 2880 + 60, 1)).toBe(0);
		expect(videoValueAt(clip.volume, 2880 + 1000, 1)).toBe(0);
		const back = 2880 + 600 + (11820 - 2100) / 6 - 60;
		expect(videoValueAt(clip.volume, back + 100, 1)).toBeCloseTo(0.8, 6);
		// The last stretch runs to the clip's end: muted until its glide out drops under 2×.
		expect(videoValueAt(clip.volume, clip.duration - 100, 1)).toBe(0);
		expect(r.plan.edits.map((e) => e.op)).toEqual(['set_time_remap', 'set_keyframes']);
		const none = planVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: 'idle-pointer', muteAbove: 8 });
		expect(none.ok && none.muted).toBe(null);
		expect(none.ok && none.notes.join(' ')).toMatch(/faster than 8×/);
	});

	it('refuses keyed transforms, opacity or volume, naming the order to work in', () => {
		const keyed = { keys: [{ t: 0, v: 1 }, { t: 1000, v: 2 }] };
		const r = planVideoSpeedUps(project({ events: FOUR_CLICKS }, { transform: { scale: keyed } }), 'rec', { source: 'idle-pointer' });
		expect(r.ok).toBe(false);
		expect(!r.ok && r.error).toMatch(/keys its scale.*Speed up first.*plan_video_auto_zooms/);
		const v = planVideoSpeedUps(project({ events: FOUR_CLICKS }, { volume: { keys: [{ t: 0, v: 1 }, { t: 1000, v: 0.5 }] } }), 'rec', { source: 'idle-pointer' });
		expect(!v.ok && v.error).toMatch(/keys its volume/);
	});

	it('refuses an existing ramp unless replaceRamp, then marks what is already fast and rebuilds it', () => {
		const first = planVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: 'idle-pointer', include: ['speed1'], muteAbove: 2 });
		if (!first.ok) throw new Error(first.error);
		expect(first.excluded).toEqual(['speed2']);
		const again = planVideoSpeedUps(first.project, 'rec', { source: 'idle-pointer' });
		expect(!again.ok && again.error).toMatch(/already has a speed ramp.*replaceRamp/);
		const found = findVideoSpeedUps(first.project, 'rec', { source: 'idle-pointer', replaceRamp: true });
		// Same source ranges and ids; the first plays fast already, and shows where it plays now.
		expect(found.ranges.map((x) => [x.id, x.sourceFrom, x.sourceTo, !!x.applied])).toEqual([
			['speed1', 2880, 14700, true],
			['speed2', 16880, 20000, false]
		]);
		expect(found.ranges[1].from).toBeCloseTo(16880 - first.ranges[0].saved, 3);
		// Adding the second rebuilds the ramp (and the mute) to what planning both at once gives.
		const both = planVideoSpeedUps(first.project, 'rec', { source: 'idle-pointer', include: ['speed1', 'speed2'], replaceRamp: true, muteAbove: 2 });
		const direct = planVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: 'idle-pointer', muteAbove: 2 });
		if (!both.ok || !direct.ok) throw new Error('plans failed');
		expect(rec(both.project).timeRemap).toEqual(rec(direct.project).timeRemap);
		expect(rec(both.project).volume).toEqual(rec(direct.project).volume);
		// Without muting this time, the old mute goes with its ramp.
		const unmuted = planVideoSpeedUps(first.project, 'rec', { source: 'idle-pointer', replaceRamp: true });
		if (!unmuted.ok) throw new Error(unmuted.error);
		expect(rec(unmuted.project).volume).toBeUndefined();
		// Also when the old mute dips near the clip's start, at its own level.
		const atStart = planVideoSpeedUps(project({ events: clicks([5000]) }, { volume: 0.7 }), 'rec', { source: 'idle-pointer', muteAbove: 2 });
		if (!atStart.ok) throw new Error(atStart.error);
		expect(videoValueAt(rec(atStart.project).volume, 200, 1)).toBe(0);
		const restored = planVideoSpeedUps(atStart.project, 'rec', { source: 'idle-pointer', replaceRamp: true });
		if (!restored.ok) throw new Error(restored.error);
		expect(rec(restored.project).volume).toBe(0.7);
	});

	it('says how to speed up without rippling when another sync-locked track would go out of sync', () => {
		const p = project({ events: FOUR_CLICKS });
		p.tracks.push({ id: 'v2', kind: 'video', clips: [{ id: 'bg', type: 'color', color: '#000', start: 0, duration: 20000 }] });
		const r = planVideoSpeedUps(p, 'rec', { source: 'idle-pointer' });
		expect(!r.ok && r.error).toMatch(/out of sync.*ripple: false/);
		const gap = planVideoSpeedUps(p, 'rec', { source: 'idle-pointer', ripple: false });
		if (!gap.ok) throw new Error(gap.error);
		expect(rec(gap.project).duration).toBeCloseTo(gap.clipDurationAfter, 6);
		expect(gap.plan.summary.durationDelta).toBe(0);
	});

	it('says why when there is nothing to do', () => {
		const none = planVideoSpeedUps(project({ events: clicks([1000, 3000, 5000, 7000, 9000, 11000, 13000, 15000, 17000, 19000]) }), 'rec', { source: 'idle-pointer' });
		expect(!none.ok && none.error).toMatch(/no idle stretches of at least 2000 ms.*minMs/);
		const bad = planVideoSpeedUps(project({ events: FOUR_CLICKS }), 'rec', { source: 'idle-pointer', include: ['speed9'] });
		expect(!bad.ok && bad.error).toMatch(/no range "speed9"; this clip's ranges are "speed1", "speed2"/);
	});
});

describe('plan_video_speed_ups tool', () => {
	const setup = (p: VideoProject, audio?: () => ReturnType<typeof peaks>) => {
		const controller = new VideoEditorController({ project: p, ...(audio ? { audioPeaks: async () => audio() } : {}) });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { id: 'video', namespace: '' }));
		return { controller, registry };
	};

	it('proposes a plan whose summary matches the result of applying it, as one undo step', async () => {
		const { controller, registry } = setup(project({ events: FOUR_CLICKS }));
		const r = await registry.callTool('plan_video_speed_ups', { clip: 'rec', source: 'idle-pointer', factor: 5 });
		expect(r.isError).toBeFalsy();
		const out = r.structuredContent as { plan: { id: string; title: string; summary: { durationDelta: number; durationAfter: number } }; ranges: { id: string; speed: number; from: number; to: number }[]; clip: { durationBefore: number; durationAfter: number; saved: number }; hint: string };
		expect(out.plan.title).toBe('Speed up 2 idle stretches');
		expect(out.ranges.map((x) => [x.id, x.speed, x.from, x.to])).toEqual([
			['speed1', 5, 2880, 14700],
			['speed2', 5, 16880, 20000]
		]);
		expect(out.clip.durationBefore).toBe(20000);
		expect(out.plan.summary.durationDelta).toBeCloseTo(-out.clip.saved, 0);
		expect(out.hint).toMatch(/apply_video_edit_plan/);
		expect(controller.getProject().tracks[0].clips[0]).not.toHaveProperty('timeRemap');
		const applied = await registry.callTool('apply_video_edit_plan', { plan: out.plan.id });
		expect(applied.isError).toBeFalsy();
		expect(videoProjectDuration(controller.getProject())).toBeCloseTo(out.plan.summary.durationAfter, 3);
		expect(rec(controller.getProject()).duration).toBeCloseTo(out.clip.durationAfter, 0);
		controller.undo();
		expect(rec(controller.getProject()).duration).toBe(20000);
		expect(rec(controller.getProject()).timeRemap).toBeUndefined();
	});

	it('loads the sound for silence, and takes include', async () => {
		const { registry } = setup(project(), () => peaks([[3000, 8000], [10000, 14000]]));
		const r = await registry.callTool('plan_video_speed_ups', { clip: 'rec', source: 'silence', include: ['speed2'] });
		expect(r.isError).toBeFalsy();
		const out = r.structuredContent as { plan: { title: string }; ranges: { id: string; included?: boolean }[] };
		expect(out.plan.title).toBe('Speed up 1 silence');
		expect(out.ranges).toEqual([expect.objectContaining({ id: 'speed1', included: false }), expect.not.objectContaining({ included: false })]);
	});

	it('refuses an unknown clip, missing events or transcript, and a bad factor, proposing nothing', async () => {
		const { controller, registry } = setup(project());
		const call = async (args: Record<string, unknown>, pattern: RegExp) => {
			const r = await registry.callTool('plan_video_speed_ups', args);
			expect(r.isError, JSON.stringify(args)).toBe(true);
			expect(JSON.stringify(r.content)).toMatch(pattern);
		};
		await call({ clip: 'nope', source: 'idle-pointer' }, /no clip \\"nope\\"/);
		await call({ clip: 'rec', source: 'typing' }, /no input events/);
		await call({ clip: 'rec', source: 'idle-pointer' }, /no input events/);
		await call({ clip: 'rec', source: 'pauses' }, /no transcript/);
		await call({ clip: 'rec', source: 'idle-pointer', factor: 0.5 }, /factor/);
		await call({ clip: 'rec', source: 'idle-pointer', factor: 30 }, /factor/);
		await call({ clip: 'rec', source: 'naps' }, /source/);
		await call({ clip: 'rec', source: 'idle-pointer', operation: 'speed' }, /operation/);
		expect(controller.getState().plans).toEqual([]);
		const typed = setup(project({ events: FOUR_CLICKS }));
		const r = await typed.registry.callTool('plan_video_speed_ups', { clip: 'rec', source: 'typing' });
		expect(r.isError).toBe(true);
		expect(JSON.stringify(r.content)).toMatch(/no key presses/);
	});
});
