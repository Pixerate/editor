import { describe, expect, it } from 'vitest';
import { ManualClock } from '../src/animation/clock';
import { ToolRegistry } from '../src/tools';
import {
	applyVideoEdits,
	checkVideoProject,
	createVideoEditorToolProvider,
	createVideoProject,
	formatVideoKey,
	normalizeVideoInputEvents,
	parseVideoInputEvents,
	parseVideoProject,
	videoClipEventTicks,
	videoClipInputEvents,
	videoClipTimeOfSource,
	videoInputClicks,
	videoInputEventCounts,
	videoInputEventList,
	videoSpeedRampKeys,
	videoTrackInputEvents,
	VideoEditorController,
	type VideoEdit,
	type VideoInputEvents,
	type VideoMediaClip,
	type VideoProject
} from '../src/video-editor';

/** A 10 s, 1280 × 720 screen recording: a click at 1 s, a drag from 3 s, keys at 2 s, 5 s and 8 s. */
const EVENTS: VideoInputEvents = {
	pointer: [
		{ t: 500, x: 100, y: 100 },
		{ t: 1000, x: 200, y: 150 },
		{ t: 3000, x: 400, y: 300 },
		{ t: 3500, x: 600, y: 300 }
	],
	down: [
		{ t: 1000, x: 200, y: 150, button: 0 },
		{ t: 3000, x: 400, y: 300, button: 0 }
	],
	up: [
		{ t: 1080, x: 200, y: 150, button: 0 },
		{ t: 3500, x: 600, y: 300, button: 0 }
	],
	keys: [
		{ t: 2000, key: 'k', mods: ['meta'] },
		{ t: 5000, key: 'Enter' },
		{ t: 8000, key: 's', mods: ['meta', 'shift'] }
	]
};

const ok = (p: VideoProject, edits: VideoEdit | VideoEdit[]) => {
	const r = applyVideoEdits(p, edits);
	if (!r.ok) throw new Error(r.error);
	return r.project;
};
const recording = (clip: Partial<VideoMediaClip> = {}) =>
	ok(createVideoProject({ width: 1280, height: 720, fps: 25 }), [
		{ op: 'add_asset', asset: { id: 'screen', kind: 'video', src: 'screen.mp4', duration: 10000, width: 1280, height: 720, events: EVENTS } },
		{ op: 'add_clip', track: 'v1', clip: { type: 'media', id: 'c', asset: 'screen', start: 0, duration: 10000, ...clip } as any }
	]);
const mediaClip = (p: VideoProject, id = 'c') => p.tracks.flatMap((t) => t.clips).find((c) => c.id === id) as VideoMediaClip;

describe('parseVideoInputEvents and normalizeVideoInputEvents', () => {
	it('sorts each list, drops exact repeats and orders modifiers', () => {
		const events = parseVideoInputEvents({
			pointer: [
				{ t: 30, x: 1, y: 1 },
				{ t: 10, x: 0, y: 0 },
				{ t: 30, x: 1, y: 1 }
			],
			keys: [
				{ t: 5, key: 'a', mods: ['meta', 'shift', 'meta'] },
				{ t: 5, key: 'a', mods: ['shift', 'meta'] },
				{ t: 6, key: 'b', mods: [] }
			],
			down: []
		});
		expect(events).toEqual({
			pointer: [
				{ t: 10, x: 0, y: 0 },
				{ t: 30, x: 1, y: 1 }
			],
			keys: [
				{ t: 5, key: 'a', mods: ['shift', 'meta'] },
				{ t: 6, key: 'b' }
			]
		});
		expect(parseVideoInputEvents({})).toBeUndefined();
		expect(parseVideoInputEvents(undefined)).toBeUndefined();
	});

	it('names the first bad field', () => {
		expect(() => parseVideoInputEvents([], 'a.events')).toThrow('a.events must be an object');
		expect(() => parseVideoInputEvents({ clicks: [] })).toThrow('events.clicks is not an event field');
		expect(() => parseVideoInputEvents({ pointer: [{ t: -1, x: 0, y: 0 }] })).toThrow('events.pointer[0].t must be at least 0');
		expect(() => parseVideoInputEvents({ down: [{ t: 0, x: 0, y: 0 }] })).toThrow('events.down[0].button must be a number');
		expect(() => parseVideoInputEvents({ up: [{ t: 0, x: 0, y: 0, button: 1.5 }] })).toThrow('must be a whole number');
		expect(() => parseVideoInputEvents({ keys: [{ t: 0, key: '' }] })).toThrow('events.keys[0].key must be a non-empty string');
		expect(() => parseVideoInputEvents({ keys: [{ t: 0, key: 'a', mods: ['cmd'] }] })).toThrow('events.keys[0].mods[0] must be one of shift, ctrl, alt, meta');
		expect(() => parseVideoInputEvents({ pointer: [{ t: 0, x: 0, y: 0, pressure: 1 }] })).toThrow('events.pointer[0].pressure is not an event field');
	});

	it('drops events past the duration and counts what it dropped', () => {
		const r = normalizeVideoInputEvents({ pointer: [{ t: 50, x: 0, y: 0 }, { t: 50, x: 0, y: 0 }, { t: 200, x: 0, y: 0 }], keys: [{ t: 150, key: 'x' }] }, { duration: 100 });
		expect(r).toEqual({ events: { pointer: [{ t: 50, x: 0, y: 0 }] }, duplicates: 1, pastEnd: 2 });
		expect(normalizeVideoInputEvents({ keys: [{ t: 150, key: 'x' }] }, { duration: 100 }).events).toBeUndefined();
	});

	it('is read with an asset and refused on an image', () => {
		const p = recording();
		expect(p.assets[0].events?.keys).toHaveLength(3);
		expect(() => parseVideoProject({ width: 640, height: 360, assets: [{ id: 'i', kind: 'image', src: 'x.png', events: { keys: [{ t: 0, key: 'a' }] } }], tracks: [] })).toThrow('assets[0].events are only for video and audio assets');
		// update_asset goes through the same parser.
		const r = applyVideoEdits(p, { op: 'update_asset', asset: 'screen', set: { events: { keys: [{ t: 0, key: '' }] } } as any });
		expect(r.ok).toBe(false);
		const cleared = ok(p, { op: 'update_asset', asset: 'screen', remove: ['events'] });
		expect(cleared.assets[0].events).toBeUndefined();
	});
});

describe('clicks', () => {
	it('pairs each press with the next release of its button', () => {
		expect(videoInputClicks(EVENTS)).toEqual([
			{ t: 1000, x: 200, y: 150, button: 0, end: 1080, moved: 0 },
			{ t: 3000, x: 400, y: 300, button: 0, end: 3500, moved: 200 }
		]);
		const messy: VideoInputEvents = {
			down: [
				{ t: 0, x: 0, y: 0, button: 0 },
				{ t: 10, x: 0, y: 0, button: 0 },
				{ t: 20, x: 5, y: 5, button: 2 }
			],
			up: [
				{ t: 5, x: 0, y: 0, button: 1 },
				{ t: 30, x: 0, y: 0, button: 0 },
				{ t: 40, x: 5, y: 5, button: 2 }
			]
		};
		// The press at 0 is pressed again before release; the middle release has no press.
		expect(videoInputClicks(messy).map((c) => [c.t, c.end, c.button])).toEqual([
			[10, 30, 0],
			[20, 40, 2]
		]);
		expect(videoInputEventCounts(EVENTS)).toEqual({ pointer: 4, down: 2, up: 2, click: 2, key: 3 });
	});

	it('lists every kind in time order and windows by source time', () => {
		const list = videoInputEventList(EVENTS, { kinds: ['click', 'key'], from: 1000, to: 5000 });
		expect(list.map((e) => `${e.kind}@${e.t}`)).toEqual(['click@1000', 'key@2000', 'click@3000', 'key@5000']);
		expect(formatVideoKey({ key: 's', mods: ['meta', 'shift'] })).toBe('Shift+Meta+S');
		expect(formatVideoKey({ key: ' ' })).toBe('Space');
	});
});

describe('events on the timeline', () => {
	it('maps through a trim and a move, dropping events cut out', () => {
		// Plays source 2000–6000 from timeline 1000.
		const p = recording({ in: 2000, duration: 4000, start: 1000 });
		const c = mediaClip(p);
		expect(videoClipTimeOfSource(c, 2000)).toBe(0);
		expect(videoClipTimeOfSource(c, 1999)).toBeNull();
		expect(videoClipTimeOfSource(c, 6000)).toBeNull();
		const events = videoClipInputEvents(c, p.assets[0], { kinds: ['click', 'key'] });
		expect(events.map((e) => [e.kind, e.t, e.time])).toEqual([
			['key', 2000, 1000],
			['click', 3000, 2000],
			['key', 5000, 4000]
		]);
		expect(events[1]).toMatchObject({ endTime: 2500, clip: 'c' });
		// Timeline window.
		expect(videoClipInputEvents(c, p.assets[0], { kinds: ['key'], from: 1500 }).map((e) => e.time)).toEqual([4000]);
	});

	it('maps through speed and a speed ramp with a freeze', () => {
		const fast = recording({ speed: 2, duration: 5000 });
		expect(videoClipInputEvents(mediaClip(fast), fast.assets[0], { kinds: ['key'] }).map((e) => e.time)).toEqual([1000, 2500, 4000]);

		// 2 s at normal speed, a 1 s freeze, then 2× for the rest.
		const ramp = videoSpeedRampKeys([
			{ duration: 2000, speed: 1 },
			{ duration: 1000, speed: 0 },
			{ duration: 4000, speed: 2 }
		]);
		const p = ok(recording({ duration: 10000 }), { op: 'set_time_remap', clip: 'c', keys: ramp.keys, duration: ramp.duration });
		const c = mediaClip(p);
		const keys = videoClipInputEvents(c, p.assets[0], { kinds: ['key'] });
		// Key at source 2000 shows where the freeze starts; 5000 is 3000 into the 2× stretch → 3000 + 1500; 8000 → 3000 + 3000.
		expect(keys.map((e) => Math.round(e.time))).toEqual([2000, 4500, 6000]);
		const clicks = videoClipInputEvents(c, p.assets[0], { kinds: ['click'] });
		expect(clicks.map((e) => Math.round(e.time))).toEqual([1000, 3500]);
		expect(Math.round(clicks[1].endTime!)).toBe(3750);
	});

	it('reads a track in order and makes lane ticks for clicks and keys', () => {
		const p = ok(recording({ in: 0, duration: 3000 }), { op: 'add_clip', track: 'v1', clip: { type: 'media', id: 'd', asset: 'screen', start: 3000, in: 7000, duration: 3000 } });
		expect(videoTrackInputEvents(p, 'v1', { kinds: ['key', 'click'] }).map((e) => [e.clip, e.kind, e.time])).toEqual([
			['c', 'click', 1000],
			['c', 'key', 2000],
			['d', 'key', 4000]
		]);
		expect(() => videoTrackInputEvents(p, 'nope')).toThrow('There is no track "nope"');
		expect(videoClipEventTicks(mediaClip(p, 'd'), p.assets[0])).toEqual([{ t: 1000, kind: 'key', label: 'Shift+Meta+S' }]);
		expect(videoClipEventTicks(mediaClip(p), p.assets[0])[0]).toEqual({ t: 1000, kind: 'click', label: 'Click at 200, 150' });
		expect(videoClipEventTicks(mediaClip(p), undefined)).toEqual([]);
	});
});

describe('events-out-of-range', () => {
	it('flags events past the duration and positions outside the picture', () => {
		expect(checkVideoProject(recording()).some((i) => i.code === 'events-out-of-range')).toBe(false);
		const shorter = ok(recording({ duration: 4000 }), { op: 'update_asset', asset: 'screen', set: { duration: 6000 } });
		const issue = checkVideoProject(shorter).find((i) => i.code === 'events-out-of-range');
		expect(issue).toMatchObject({ severity: 'warning', asset: 'screen' });
		expect(issue!.message).toContain('1 input event after its 6.00 s end');
		const small = ok(recording({ duration: 4000 }), { op: 'update_asset', asset: 'screen', set: { width: 500 } });
		expect(checkVideoProject(small).find((i) => i.code === 'events-out-of-range')!.message).toContain('2 pointer positions outside its 500 × 720 picture');
	});
});

describe('input event tools', () => {
	const setup = (readOnly = false) => {
		const controller = new VideoEditorController({ clock: new ManualClock() });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { namespace: '', readOnly: () => readOnly }));
		const call = async (name: string, args: Record<string, unknown> = {}) => {
			const r = await registry.callTool(name, args);
			if (r.isError) throw new Error(`${name}: ${JSON.stringify(r.content)}`);
			return r.structuredContent as any;
		};
		const fail = async (name: string, args: Record<string, unknown> = {}) => {
			const r = await registry.callTool(name, args);
			expect(r.isError, `${name} should fail`).toBe(true);
			return r.content.map((c) => ('text' in c ? c.text : '')).join('\n');
		};
		return { controller, registry, call, fail };
	};

	it('attaches events as one undo step and reads them by asset, clip and track', async () => {
		const { controller, call } = setup();
		await call('add_video_asset', { id: 'screen', kind: 'video', src: 'screen.mp4', duration: 10000, width: 1280, height: 720 });
		const before = controller.getState().undoLabel;
		const set = await call('set_video_asset_events', { asset: 'screen', ...EVENTS, keys: [...EVENTS.keys!, { t: 2000, key: 'k', mods: ['meta'] }, { t: 12000, key: 'q' }] });
		expect(set).toMatchObject({ asset: 'screen', counts: { pointer: 4, down: 2, up: 2, click: 2, key: 3 }, dropped: { duplicates: 1, pastEnd: 1 }, span: { from: 500, to: 8000 } });
		expect(set.warning).toBeUndefined();
		expect(controller.getState().undoLabel).not.toBe(before);
		expect((await call('get_video_project')).assets[0]).toMatchObject({ inputEvents: { click: 2, key: 3 } });
		expect((await call('get_video_project')).assets[0].events).toBeUndefined();

		const all = await call('get_video_asset_events', { asset: 'screen', kinds: ['key', 'click'], from: '1s', to: 5000 });
		expect(all).toMatchObject({ asset: 'screen', timeline: false, counts: { key: 2, click: 2, pointer: 0 }, more: false });
		expect(all.events[0]).toEqual({ kind: 'click', t: 1000, x: 200, y: 150, button: 0, end: 1080, moved: 0 });

		await call('add_video_clip', { track: 'v1', clip: { type: 'media', id: 'c', asset: 'screen', start: 500, in: 2000, duration: 4000 } });
		const onClip = await call('get_video_asset_events', { clip: 'c', kinds: ['key'] });
		expect(onClip).toMatchObject({ clip: 'c', track: 'v1', asset: 'screen', timeline: true, counts: { key: 2 } });
		expect(onClip.events.map((e: any) => [e.t, e.time])).toEqual([
			[2000, 500],
			[5000, 3500]
		]);
		const onTrack = await call('get_video_asset_events', { track: 'v1', limit: 2 });
		expect(onTrack).toMatchObject({ track: 'v1', more: true });
		expect(onTrack.events).toHaveLength(2);

		controller.undo();
		controller.undo();
		expect(controller.getProject().assets[0].events).toBeUndefined();
	});

	it('refuses bad input with a reason and changes nothing', async () => {
		const { controller, call, fail } = setup();
		await call('add_video_asset', { id: 'screen', kind: 'video', src: 'screen.mp4', duration: 1000 });
		await call('add_video_asset', { id: 'still', kind: 'image', src: 'still.png' });
		const project = controller.getProject();
		expect(await fail('set_video_asset_events', { asset: 'screen' })).toContain('Pass at least one of pointer, down, up or keys');
		expect(await fail('set_video_asset_events', { asset: 'nope', keys: [{ t: 0, key: 'a' }] })).toContain('There is no asset "nope"');
		expect(await fail('set_video_asset_events', { asset: 'still', keys: [{ t: 0, key: 'a' }] })).toContain('is an image');
		expect(await fail('set_video_asset_events', { asset: 'screen', keys: [] })).toContain('Every list given is empty');
		expect(await fail('set_video_asset_events', { asset: 'screen', keys: [{ t: 2, key: 'a' }, { t: 1, key: 'b', mods: ['cmd'] }] })).toMatch(/mods/);
		expect(await fail('set_video_asset_events', { asset: 'screen', pointer: [{ t: 0, x: 0 }] })).toMatch(/y/);
		expect(await fail('set_video_asset_events', { asset: 'screen', keys: [{ t: 5000, key: 'a' }] })).toContain('Every event is after asset "screen"\'s 1000 ms end');
		expect(controller.getProject()).toBe(project);

		expect(await fail('get_video_asset_events')).toContain('Give an asset');
		expect(await fail('get_video_asset_events', { asset: 'screen', track: 'v1' })).toContain('only one of asset, clip or track');
		expect(await fail('get_video_asset_events', { asset: 'screen' })).toContain('has no input events; attach them with set_video_asset_events');
		expect(await fail('get_video_asset_events', { asset: 'screen', from: 500, to: 100 })).toContain('swap them');
		expect(await fail('get_video_asset_events', { clip: 'nope' })).toContain('There is no clip "nope"');
		expect(await fail('get_video_asset_events', { track: 'v1' })).toContain('No media clip on track "v1"');
		expect(await fail('get_video_asset_events', { track: 'zz' })).toContain('There is no track "zz"');
		expect(await fail('get_video_asset_events', { asset: 'screen', kinds: ['scroll'] })).toBeTruthy();
		await call('add_video_clip', { track: 'v1', clip: { type: 'text', id: 't', text: 'Hi', start: 0, duration: 500 } });
		expect(await fail('get_video_asset_events', { clip: 't' })).toContain('is a text clip');
	});

	it('warns when positions fall outside the picture', async () => {
		const { call } = setup();
		await call('add_video_asset', { id: 'screen', kind: 'video', src: 'screen.mp4', duration: 1000, width: 100, height: 100 });
		expect((await call('set_video_asset_events', { asset: 'screen', pointer: [{ t: 0, x: 150, y: 10 }] })).warning).toContain('1 pointer position is outside');
	});

	it('hides the write tool on a read-only project but still reads', async () => {
		const { registry } = setup(true);
		const names = registry.listTools().tools.map((t) => t.name);
		expect(names).toContain('get_video_asset_events');
		expect(names).not.toContain('set_video_asset_events');
	});
});
