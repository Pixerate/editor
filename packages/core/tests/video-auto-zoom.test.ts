import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import {
	createVideoEditorToolProvider,
	findVideoAutoZooms,
	parseVideoProject,
	planVideoAutoZooms,
	placeVideoRect,
	videoAutoZoomKeys,
	videoFrameAt,
	videoSpeedRampKeys,
	videoValueAt,
	VideoEditorController,
	type VideoInputEvents,
	type VideoProject
} from '../src/video-editor';

/** Clicks (press at t, release 80 ms later) at the given source times and points. */
function clicks(list: { t: number; x: number; y: number; button?: number }[], pointer: VideoInputEvents['pointer'] = []): VideoInputEvents {
	return {
		pointer,
		down: list.map((c) => ({ t: c.t, x: c.x, y: c.y, button: c.button ?? 0 })),
		up: list.map((c) => ({ t: c.t + 80, x: c.x, y: c.y, button: c.button ?? 0 }))
	};
}

/** A 1920 × 1080 project playing a 20 s 1920 × 1080 recording on clip "rec" (start 0, in 0 unless given). */
function project(events: VideoInputEvents | undefined, clip: Record<string, unknown> = {}): VideoProject {
	return parseVideoProject({
		version: 1,
		width: 1920,
		height: 1080,
		fps: 30,
		assets: [{ id: 'screen', kind: 'video', src: 'screen.mp4', duration: 20000, width: 1920, height: 1080, ...(events ? { events } : {}) }],
		tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'rec', type: 'media', asset: 'screen', start: 0, duration: 20000, ...clip }] }]
	});
}

/** Where source point (x, y) of clip "rec" lands in the frame at time `t`. */
function landing(p: VideoProject, t: number, x: number, y: number) {
	const layer = videoFrameAt(p, t).layers.find((l) => l.clip === 'rec')!;
	return { x: layer.rect.x + (x / 1920) * layer.rect.width, y: layer.rect.y + (y / 1080) * layer.rect.height, rect: layer.rect };
}

describe('findVideoAutoZooms', () => {
	it('builds lead-in / hold windows round each click and merges close ones, deterministically', () => {
		const p = project(clicks([{ t: 2000, x: 400, y: 300 }, { t: 2900, x: 800, y: 500 }, { t: 9000, x: 1500, y: 900 }]));
		const a = findVideoAutoZooms(p, 'rec');
		// 2000 and 2900: [1400, 3500] and [2300, 4400] overlap, so they merge; 9000 stands alone.
		expect(a.zooms.map((z) => ({ id: z.id, start: z.start, zoomedAt: z.zoomedAt, holdUntil: z.holdUntil, end: z.end, clicks: z.clicks.length, zoom: z.zoom }))).toEqual([
			{ id: 'zoom1', start: 1400, zoomedAt: 2000, holdUntil: 4400, end: 5000, clicks: 2, zoom: 2 },
			{ id: 'zoom2', start: 8400, zoomedAt: 9000, holdUntil: 10500, end: 11100, clicks: 1, zoom: 2 }
		]);
		expect(a.zooms[0].target).toEqual({ x: 400, y: 300 });
		expect(findVideoAutoZooms(p, 'rec')).toEqual(a);
		// A gap of 4000 ms between windows is under mergeGapMs 5000: one zoom.
		expect(findVideoAutoZooms(p, 'rec', { mergeGapMs: 5000 }).zooms).toHaveLength(1);
		// No merging at all with a short hold and no gap.
		expect(findVideoAutoZooms(p, 'rec', { holdMs: 100, leadInMs: 100, mergeGapMs: 0 }).zooms).toHaveLength(3);
	});

	it('skips clicks too close to the clip end, and clamps the zoom to 1–4', () => {
		const p = project(clicks([{ t: 5000, x: 400, y: 300 }, { t: 19700, x: 800, y: 500 }]));
		const a = findVideoAutoZooms(p, 'rec', { zoom: 9 });
		expect(a.zooms).toHaveLength(1);
		expect(a.zooms[0].zoom).toBe(4);
		expect(a.notes.join(' ')).toMatch(/outside 1–4; using 4/);
		expect(a.skipped).toEqual([expect.objectContaining({ time: 19700, x: 800, y: 500 })]);
		expect(findVideoAutoZooms(p, 'rec', { zoom: 0.2 }).zooms[0].zoom).toBe(1);
	});

	it('maps clicks through trims and speed ramps onto the timeline', () => {
		const ev = clicks([{ t: 1000, x: 10, y: 10 }, { t: 6000, x: 960, y: 540 }]);
		// Trimmed to source 4–20 s and placed at 1 s: the 1 s click is cut out, 6 s plays at 3 s.
		const trimmed = findVideoAutoZooms(project(ev, { start: 1000, in: 4000, duration: 16000 }), 'rec');
		expect(trimmed.zooms.map((z) => z.zoomedAt)).toEqual([3000]);
		// Double speed: source 6 s plays at 3 s.
		const times = (r: ReturnType<typeof findVideoAutoZooms>) => r.zooms.flatMap((z) => z.clicks.map((c) => c.time));
		expect(times(findVideoAutoZooms(project(ev, { speed: 2, duration: 10000 }), 'rec'))).toEqual([500, 3000]);
		// A ramp: 4 s at 1× then 2×: source 6 s is at 4 s + 1 s = 5 s.
		const ramp = videoSpeedRampKeys([{ duration: 4000, speed: 1 }, { duration: 8000, speed: 2 }]);
		const ramped = findVideoAutoZooms(project(ev, { duration: 12000, timeRemap: { keys: ramp.keys } }), 'rec');
		expect(times(ramped)).toEqual([1000, 5000]);
	});

	it('refuses clips it cannot zoom, naming the fix', () => {
		expect(() => findVideoAutoZooms(project(undefined), 'rec')).toThrow(/no input events; attach .* set_video_asset_events/);
		expect(() => findVideoAutoZooms(project(clicks([])), 'nope')).toThrow(/no clip "nope"/);
		const keyed = project(clicks([{ t: 2000, x: 1, y: 1 }]), { transform: { scale: { keys: [{ t: 0, v: 1 }, { t: 1000, v: 1.2 }] } } });
		expect(() => findVideoAutoZooms(keyed, 'rec')).toThrow(/already keys its scale.*remove_video_keyframes/);
		expect(() => findVideoAutoZooms(project(clicks([{ t: 2000, x: 1, y: 1 }]), { transform: { rotation: 10 } }), 'rec')).toThrow(/rotated/);
		expect(() => findVideoAutoZooms(project(clicks([{ t: 2000, x: 1, y: 1 }])), 'rec', { overrides: [{ id: 'zoom9' }] })).toThrow(/no zoom "zoom9".*"zoom1"/);
	});

	it('applies overrides by id without renumbering the others', () => {
		const p = project(clicks([{ t: 2000, x: 400, y: 300 }, { t: 9000, x: 1500, y: 900 }]));
		const a = findVideoAutoZooms(p, 'rec', { overrides: [{ id: 'zoom1', enabled: false }, { id: 'zoom2', zoom: 3, target: { x: 100, y: 100 } }] });
		expect(a.excluded).toEqual(['zoom1']);
		expect(a.zooms[1]).toMatchObject({ id: 'zoom2', zoom: 3, target: { x: 100, y: 100 }, manualTarget: true });
	});
});

describe('videoAutoZoomKeys', () => {
	it('springs in onto the click, holds, and eases out, the click landing in the frame centre', () => {
		const p = project(clicks([{ t: 2000, x: 1200, y: 400 }]));
		const r = planVideoAutoZooms(p, 'rec');
		if (!r.ok) throw new Error(r.error);
		const after = r.project;
		const scale = (after.tracks[0].clips[0].transform!.scale as { keys: { t: number; v: number; ease?: unknown }[] }).keys;
		expect(scale).toEqual([
			{ t: 1400, v: 1, ease: { spring: 'gentle' } },
			{ t: 2000, v: 2 },
			{ t: 3500, v: 2, ease: { spring: 'slow' } },
			{ t: 4100, v: 1 }
		]);
		// At the click, (1200, 400) sits at the frame's centre.
		const at = landing(after, 2000, 1200, 400);
		expect(at.x).toBeCloseTo(960, 3);
		expect(at.y).toBeCloseTo(540, 3);
		// Before and after, the clip is as it was.
		expect(landing(after, 1000, 0, 0).rect).toEqual(landing(p, 1000, 0, 0).rect);
		expect(landing(after, 5000, 0, 0).rect).toEqual(landing(p, 5000, 0, 0).rect);
	});

	it('keeps the framing inside the picture for clicks near an edge, all through the zoom', () => {
		const p = project(clicks([{ t: 2000, x: 20, y: 1070 }]));
		const r = planVideoAutoZooms(p, 'rec', { zoom: 3, spring: 'bouncy' });
		if (!r.ok) throw new Error(r.error);
		for (let t = 1300; t <= 4200; t += 25) {
			const { rect } = landing(r.project, t, 0, 0);
			expect(rect.x).toBeLessThanOrEqual(1e-6);
			expect(rect.y).toBeLessThanOrEqual(1e-6);
			expect(rect.x + rect.width).toBeGreaterThanOrEqual(1920 - 1e-6);
			expect(rect.y + rect.height).toBeGreaterThanOrEqual(1080 - 1e-6);
		}
		// Fully in, the picture's bottom-left corner is the frame's.
		const { rect } = landing(r.project, 2000, 0, 0);
		expect(rect.x).toBeCloseTo(0, 3);
		expect(rect.y + rect.height).toBeCloseTo(1080, 3);
	});

	it('centres a letterboxed picture where the zoomed view is wider than it', () => {
		// A 1920 × 400 strip in a 1920 × 1080 frame (contain): at 2× the view is 540 high, taller than the strip.
		const p = parseVideoProject({
			version: 1,
			width: 1920,
			height: 1080,
			fps: 30,
			assets: [{ id: 'screen', kind: 'video', src: 's.mp4', duration: 20000, width: 1920, height: 400, events: clicks([{ t: 2000, x: 1700, y: 20 }]) }],
			tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'rec', type: 'media', asset: 'screen', start: 0, duration: 20000 }] }]
		});
		const keys = videoAutoZoomKeys(p, 'rec', findVideoAutoZooms(p, 'rec').zooms);
		// y stays centred (no key needed); x is clamped to the right edge: the view's right side is the picture's.
		expect(keys.y).toBeUndefined();
		const x = videoValueAt({ keys: keys.x! }, 2000);
		const rect = placeVideoRect({ width: 1920, height: 1080 }, { width: 1920, height: 400 }, 'contain', { x, scale: 2 });
		expect(rect.x + rect.width).toBeCloseTo(1920, 3);
	});

	it('pans between merged clicks and follows the smoothed pointer with follow', () => {
		const pointer = Array.from({ length: 41 }, (_, i) => ({ t: 2000 + i * 50, x: 600 + i * 10, y: 500 }));
		const p = project(clicks([{ t: 2000, x: 600, y: 500 }, { t: 3000, x: 1000, y: 500 }], pointer));
		const pan = planVideoAutoZooms(p, 'rec');
		if (!pan.ok) throw new Error(pan.error);
		expect(landing(pan.project, 3000, 1000, 500).x).toBeCloseTo(960, 3);
		const follow = planVideoAutoZooms(p, 'rec', { follow: true });
		if (!follow.ok) throw new Error(follow.error);
		const xs = (follow.project.tracks[0].clips[0].transform!.x as { keys: { t: number; v: number }[] }).keys;
		expect(xs.length).toBeGreaterThan(10);
		// The smoothed centre trails the pointer but follows it: the 2 s pointer point is centred, then later ones near the centre.
		const at = landing(follow.project, 3500, 600 + 30 * 10, 500).x;
		expect(Math.abs(at - 960)).toBeLessThan(120);
	});

	it('leaves a manual target fixed and drops zooms at 1×', () => {
		const p = project(clicks([{ t: 2000, x: 600, y: 500 }, { t: 3000, x: 1000, y: 500 }]));
		const r = planVideoAutoZooms(p, 'rec', { overrides: [{ id: 'zoom1', target: { x: 960, y: 540 } }] });
		if (!r.ok) throw new Error(r.error);
		expect(r.project.tracks[0].clips[0].transform?.x).toBeUndefined();
		expect(r.project.tracks[0].clips[0].transform?.y).toBeUndefined();
		const none = planVideoAutoZooms(p, 'rec', { overrides: [{ id: 'zoom1', zoom: 1 }] });
		expect(none).toMatchObject({ ok: false, error: expect.stringMatching(/turned off or at 1×/) });
	});
});

describe('planVideoAutoZooms', () => {
	it('returns an edit plan of scale, x and y keyframes with its zooms as ranges', () => {
		const p = project(clicks([{ t: 2000, x: 400, y: 300 }]));
		const r = planVideoAutoZooms(p, 'rec');
		if (!r.ok) throw new Error(r.error);
		expect(r.plan.title).toBe('Zoom in on 1 click');
		expect(r.plan.edits.map((e) => (e as { property: string }).property)).toEqual(['scale', 'x', 'y']);
		expect(r.plan.summary).toMatchObject({ clipsChanged: ['rec'], durationDelta: 0, newIssues: [] });
		expect(r.plan.ranges).toEqual([{ from: 1400, to: 4100, reason: 'zoom', text: 'zoom1: 2× on 1 click' }]);
	});

	it('says why when there is nothing to zoom on', () => {
		expect(planVideoAutoZooms(project(clicks([])), 'rec')).toMatchObject({ ok: false, error: expect.stringMatching(/no input events/) });
		const late = project(clicks([{ t: 19900, x: 1, y: 1 }]));
		expect(planVideoAutoZooms(late, 'rec')).toMatchObject({ ok: false, error: expect.stringMatching(/nothing to zoom on.*too close to the clip's end/) });
	});
});

describe('plan_video_auto_zooms tool', () => {
	const setup = (p: VideoProject) => {
		const controller = new VideoEditorController({ project: p });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { id: 'video', namespace: '' }));
		return { controller, registry };
	};

	it('proposes a plan that applies as one undo step', async () => {
		const { controller, registry } = setup(project(clicks([{ t: 2000, x: 400, y: 300 }, { t: 9000, x: 1500, y: 900 }])));
		const r = await registry.callTool('plan_video_auto_zooms', { clip: 'rec', zoom: 2.5, holdMs: 1000 });
		expect(r.isError).toBeFalsy();
		const out = r.structuredContent as { plan: { id: string; title: string }; zooms: { id: string; zoom: number; start: number; end: number }[]; hint: string };
		expect(out.plan.title).toBe('Zoom in on 2 clicks');
		expect(out.zooms.map((z) => [z.id, z.zoom, z.start, z.end])).toEqual([
			['zoom1', 2.5, 1400, 3600],
			['zoom2', 2.5, 8400, 10600]
		]);
		expect(controller.getProject().tracks[0].clips[0].transform).toBeUndefined();
		const applied = await registry.callTool('apply_video_edit_plan', { plan: out.plan.id });
		expect(applied.isError).toBeFalsy();
		expect(controller.getProject().tracks[0].clips[0].transform?.scale).toMatchObject({ keys: expect.any(Array) });
		controller.undo();
		expect(controller.getProject().tracks[0].clips[0].transform).toBeUndefined();
	});

	it('takes overrides by zoom id', async () => {
		const { registry } = setup(project(clicks([{ t: 2000, x: 400, y: 300 }, { t: 9000, x: 1500, y: 900 }])));
		const r = await registry.callTool('plan_video_auto_zooms', { clip: 'rec', overrides: [{ id: 'zoom1', enabled: false }, { id: 'zoom2', zoom: 3 }] });
		expect(r.isError).toBeFalsy();
		const out = r.structuredContent as { plan: { title: string }; zooms: { id: string; enabled?: boolean; zoom: number }[] };
		expect(out.plan.title).toBe('Zoom in on 1 click');
		expect(out.zooms).toEqual([expect.objectContaining({ id: 'zoom1', enabled: false }), expect.objectContaining({ id: 'zoom2', zoom: 3 })]);
	});

	it('refuses an unknown clip, a clip without events, and a zoom out of range', async () => {
		const { controller, registry } = setup(project(undefined));
		const unknown = await registry.callTool('plan_video_auto_zooms', { clip: 'nope' });
		expect(unknown.isError).toBe(true);
		expect(JSON.stringify(unknown.content)).toMatch(/no clip \\"nope\\"/);
		const none = await registry.callTool('plan_video_auto_zooms', { clip: 'rec' });
		expect(none.isError).toBe(true);
		expect(JSON.stringify(none.content)).toMatch(/no input events/);
		const big = await registry.callTool('plan_video_auto_zooms', { clip: 'rec', zoom: 5 });
		expect(big.isError).toBe(true);
		expect(JSON.stringify(big.content)).toMatch(/zoom/);
		const extra = await registry.callTool('plan_video_auto_zooms', { clip: 'rec', operation: 'zoom' });
		expect(extra.isError).toBe(true);
		expect(controller.getState().plans).toEqual([]);
	});

	it('refuses a clip whose transform is already keyed, changing nothing', async () => {
		const { controller, registry } = setup(project(clicks([{ t: 2000, x: 400, y: 300 }]), { transform: { x: { keys: [{ t: 0, v: 0 }, { t: 500, v: 100 }] } } }));
		const r = await registry.callTool('plan_video_auto_zooms', { clip: 'rec' });
		expect(r.isError).toBe(true);
		expect(JSON.stringify(r.content)).toMatch(/already keys its x/);
		expect(controller.getState().plans).toEqual([]);
	});
});
