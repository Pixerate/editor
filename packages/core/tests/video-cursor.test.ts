// The cursor layer from pointer events (#558): paths on synthetic data, timeline sampling, both renderers, export and the tools.
import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import {
	createVideoEditorToolProvider,
	drawVideoFrame,
	mergeVideoCursorStyle,
	parseVideoCursorStyle,
	parseVideoProject,
	resolveVideoCursorStyle,
	toVideoFfmpeg,
	VIDEO_CURSOR_CLICK_MS,
	VIDEO_CURSOR_FADE_MS,
	videoClipCursorPath,
	videoClipSourceTime,
	videoCursorActivity,
	videoCursorClicksAt,
	videoCursorDrawing,
	videoCursorIdleOpacity,
	videoCursorLoopBlend,
	videoCursorPathAt,
	videoCursorPins,
	videoCursorPinWeight,
	videoCursorRawPath,
	videoCursorRemoveShake,
	videoCursorSpring,
	videoCursorSpringAt,
	videoCursorStateAt,
	videoFrameAt,
	videoFrameToSvg,
	videoSpeedRampKeys,
	VideoEditorController,
	type VideoCursorPoint,
	type VideoInputEvents,
	type VideoMediaClip,
	type VideoProject
} from '../src/video-editor';

/** A pointer sweeping right along y = 500 from x = 100 (t = 0) to x = 1700 (t = 4000), sampled every 20 ms, with a click at 2000 (x = 900). */
function sweep(): VideoInputEvents {
	const pointer = Array.from({ length: 201 }, (_, i) => ({ t: i * 20, x: 100 + i * 8, y: 500 }));
	return { pointer, down: [{ t: 2000, x: 900, y: 500, button: 0 }], up: [{ t: 2080, x: 900, y: 500, button: 0 }] };
}

function project(events: VideoInputEvents | undefined, clip: Record<string, unknown> = {}): VideoProject {
	return parseVideoProject({
		version: 1,
		width: 1920,
		height: 1080,
		fps: 30,
		assets: [{ id: 'screen', kind: 'video', src: 'screen.mp4', duration: 20000, width: 1920, height: 1080, ...(events ? { events } : {}) }],
		tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'rec', type: 'media', asset: 'screen', start: 0, duration: 8000, ...clip }] }]
	});
}
const clipOf = (p: VideoProject) => p.tracks[0].clips[0] as VideoMediaClip;
const assetOf = (p: VideoProject) => p.assets[0];

describe('cursor style parsing', () => {
	it('keeps valid fields and fills defaults when resolved', () => {
		const style = parseVideoCursorStyle({ smoothing: 'smooth', size: 1.5, sprite: 'touch', click: { effect: 'circle' }, smoothingRanges: [{ from: 0, to: 500, smoothing: 'none' }] });
		expect(style).toEqual({ smoothing: 'smooth', size: 1.5, sprite: 'touch', click: { effect: 'circle' }, smoothingRanges: [{ from: 0, to: 500, smoothing: 'none' }] });
		expect(resolveVideoCursorStyle({})).toEqual({ smoothing: 'medium', smoothingRanges: [], shake: 0, size: 1, sprite: 'arrow', idleHideMs: 0, loopMs: 0, click: { effect: 'ripple', color: '#3b82f6' }, tilt: 0 });
	});

	it('names the bad field in the project path', () => {
		expect(() => project(sweep(), { cursor: { size: 20 } })).toThrow('tracks[0].clips[0].cursor.size must be between 0.25 and 8.');
		expect(() => project(sweep(), { cursor: { glow: true } })).toThrow(/tracks\[0\]\.clips\[0\]\.cursor\.glow is not a cursor field/);
		expect(() => project(sweep(), { cursor: { smoothingRanges: [{ from: 500, to: 100, smoothing: 'none' }] } })).toThrow('tracks[0].clips[0].cursor.smoothingRanges[0].to must be after from (500).');
		expect(() => project(sweep(), { cursor: { click: { effect: 'sparkle' } } })).toThrow(/cursor\.click\.effect must be one of "none", "ripple", "circle"/);
		expect(() => project(sweep(), { cursor: { sprite: 'hand' } })).toThrow(/cursor\.sprite must be one of/);
	});

	it('merges a patch: null removes a field, click merges', () => {
		const merged = mergeVideoCursorStyle({ size: 2, click: { effect: 'circle', color: 'red' } }, { size: null, click: { color: 'blue' }, tilt: 10 });
		expect(merged).toEqual({ click: { effect: 'circle', color: 'blue' }, tilt: 10 });
		expect(() => mergeVideoCursorStyle({}, { shake: -1 })).toThrow('cursor.shake must be between 0 and 200.');
	});
});

describe('cursor paths on synthetic data', () => {
	it('builds the raw path through every press and release', () => {
		const raw = videoCursorRawPath({ pointer: [{ t: 0, x: 0, y: 0 }, { t: 100, x: 50, y: 50 }], down: [{ t: 100, x: 60, y: 40, button: 0 }] });
		expect(raw).toEqual([{ t: 0, x: 0, y: 0 }, { t: 100, x: 60, y: 40 }]);
		expect(videoCursorPathAt(raw, 50)).toEqual({ x: 30, y: 20 });
		expect(videoCursorPathAt(raw, -10)).toEqual({ x: 0, y: 0 });
		expect(videoCursorPathAt(raw, 1000)).toEqual({ x: 60, y: 40 });
	});

	it('removes jitter under the threshold and keeps real moves', () => {
		const jitter: VideoCursorPoint[] = Array.from({ length: 50 }, (_, i) => ({ t: i * 10, x: 500 + (i % 2 ? 2 : -2), y: 300 + (i % 3) - 1 }));
		const still = videoCursorRemoveShake(jitter, 5);
		expect(new Set(still.map((p) => `${p.x},${p.y}`)).size).toBe(1);
		const moved = videoCursorRemoveShake([...jitter, { t: 600, x: 560, y: 300 }], 5);
		expect(moved[moved.length - 1]).toEqual({ t: 600, x: 560, y: 300 });
		// Off by default; exact times keep their own position.
		expect(videoCursorRemoveShake(jitter, 0)).toEqual(jitter);
		expect(videoCursorRemoveShake(jitter, 5, new Set([30]))[3]).toEqual(jitter[3]);
	});

	it('smooths a step with a spring: more smoothing lags more, none follows, and it is deterministic', () => {
		const step: VideoCursorPoint[] = [{ t: 0, x: 0, y: 0 }, { t: 1000, x: 0, y: 0 }, { t: 1001, x: 1000, y: 0 }, { t: 3000, x: 1000, y: 0 }];
		const at = (s: 'none' | 'light' | 'medium' | 'smooth', t: number) => videoCursorSpringAt(videoCursorSpring(step, () => s), t).x;
		expect(at('none', 1100)).toBeCloseTo(1000, 6);
		expect(at('light', 1100)).toBeGreaterThan(at('medium', 1100));
		expect(at('medium', 1100)).toBeGreaterThan(at('smooth', 1100));
		expect(at('smooth', 1100)).toBeGreaterThan(0);
		// Critically damped: never past the target, settled within the tail.
		const smooth = videoCursorSpring(step, () => 'smooth');
		expect(Math.max(...smooth.xs)).toBeLessThanOrEqual(1000 + 1e-6);
		expect(videoCursorSpringAt(smooth, 5900).x).toBeCloseTo(1000, 1);
		expect(videoCursorSpring(step, () => 'medium')).toEqual(videoCursorSpring(step, () => 'medium'));
	});

	it('pins the smoothed cursor to the raw position from each press to its release', () => {
		const ev = sweep();
		const pins = videoCursorPins(ev);
		expect(pins).toEqual([{ from: 2000, to: 2080 }]);
		expect(videoCursorPinWeight(pins, 2000)).toBe(1);
		expect(videoCursorPinWeight(pins, 2040)).toBe(1);
		expect(videoCursorPinWeight(pins, 1500)).toBe(0);
		expect(videoCursorPinWeight(pins, 1900)).toBeGreaterThan(0);
		expect(videoCursorPinWeight(pins, 1900)).toBeLessThan(1);
		// Heavy smoothing and shake removal still land on the click exactly.
		const p = project(ev, { cursor: { smoothing: 'smooth', shake: 12 } });
		const s = videoCursorStateAt(clipOf(p), assetOf(p), 2000)!;
		expect([s.x, s.y]).toEqual([900, 500]);
		// Away from the click the smooth cursor lags behind the sweep.
		const away = videoCursorStateAt(clipOf(p), assetOf(p), 1000)!;
		expect(away.x).toBeLessThan(away.rawX - 20);
	});

	it('uses per-range smoothing overrides', () => {
		const p = project(sweep(), { cursor: { smoothing: 'smooth', smoothingRanges: [{ from: 2800, to: 3600, smoothing: 'none' }] } });
		const inside = videoCursorStateAt(clipOf(p), assetOf(p), 3200)!;
		expect(inside.x).toBeCloseTo(inside.rawX, 6);
		const outside = videoCursorStateAt(clipOf(p), assetOf(p), 1200)!;
		expect(Math.abs(outside.x - outside.rawX)).toBeGreaterThan(20);
	});

	it('fades out after the pointer rests and back in when it moves', () => {
		expect(videoCursorIdleOpacity([0, 100], 500, 1000)).toBe(1);
		expect(videoCursorIdleOpacity([0, 100], 1100, 1000)).toBe(1);
		expect(videoCursorIdleOpacity([0, 100], 1100 + VIDEO_CURSOR_FADE_MS / 2, 1000)).toBeCloseTo(0.5);
		expect(videoCursorIdleOpacity([0, 100], 3000, 1000)).toBe(0);
		expect(videoCursorIdleOpacity([0, 100, 5000], 5000, 1000)).toBe(0);
		expect(videoCursorIdleOpacity([0, 100, 5000], 5000 + VIDEO_CURSOR_FADE_MS / 2, 1000)).toBeCloseTo(0.5);
		expect(videoCursorIdleOpacity([0, 100, 5000], 5200, 1000)).toBe(1);
		// Off: always shown.
		expect(videoCursorIdleOpacity([0], 99999, 0)).toBe(1);
		// Activity counts moves past the threshold and presses, not jitter.
		const ev: VideoInputEvents = { pointer: [{ t: 0, x: 0, y: 0 }, { t: 100, x: 1, y: 0 }, { t: 200, x: 30, y: 0 }], down: [{ t: 300, x: 30, y: 0, button: 0 }] };
		expect(videoCursorActivity(ev, 0)).toEqual([0, 200, 300]);
		// On a clip: still after the sweep ends at 4000.
		const p = project(sweep(), { cursor: { idleHideMs: 1000 } });
		expect(videoCursorStateAt(clipOf(p), assetOf(p), 3000)!.opacity).toBe(1);
		expect(videoCursorStateAt(clipOf(p), assetOf(p), 6000)!.opacity).toBe(0);
	});

	it('glides back to the start position before the clip ends', () => {
		const start = { x: 0, y: 0, opacity: 1, rotation: 0 };
		const now = { x: 100, y: 50, opacity: 0, rotation: 10 };
		expect(videoCursorLoopBlend(now, start, 400, 1000, 500)).toEqual(now);
		const half = videoCursorLoopBlend(now, start, 750, 1000, 500);
		for (const [k, v] of Object.entries({ x: 50, y: 25, opacity: 0.5, rotation: 5 })) expect(half[k as keyof typeof half]).toBeCloseTo(v, 9);
		expect(videoCursorLoopBlend(now, start, 1000, 1000, 500)).toEqual({ x: 0, y: 0, opacity: 1, rotation: 0 });
		const p = project(sweep(), { cursor: { loopMs: 600 } });
		const first = videoCursorStateAt(clipOf(p), assetOf(p), 0)!;
		const last = videoCursorStateAt(clipOf(p), assetOf(p), 8000 - 1e-6)!;
		expect(last.x).toBeCloseTo(first.x, 3);
		expect(last.y).toBeCloseTo(first.y, 3);
		expect(videoCursorStateAt(clipOf(p), assetOf(p), 7000)!.x).toBeCloseTo(1700, 0);
	});

	it('plays click effects for their length in timeline time', () => {
		const clicks = [{ time: 1000, x: 10, y: 20 }];
		expect(videoCursorClicksAt(clicks, 999, { effect: 'ripple', color: 'red' })).toEqual([]);
		expect(videoCursorClicksAt(clicks, 1000 + VIDEO_CURSOR_CLICK_MS / 2, { effect: 'ripple', color: 'red' })).toEqual([{ time: 1000, x: 10, y: 20, effect: 'ripple', color: 'red', progress: 0.5 }]);
		expect(videoCursorClicksAt(clicks, 1000 + VIDEO_CURSOR_CLICK_MS, { effect: 'ripple', color: 'red' })).toEqual([]);
		expect(videoCursorClicksAt(clicks, 1100, { effect: 'none', color: 'red' })).toEqual([]);
	});

	it('tilts with horizontal speed when asked', () => {
		const p = project(sweep(), { cursor: { tilt: 15, smoothing: 'none' } });
		const moving = videoCursorStateAt(clipOf(p), assetOf(p), 1000)!;
		expect(moving.rotation).toBeGreaterThan(0);
		expect(moving.rotation).toBeLessThanOrEqual(15);
		expect(videoCursorStateAt(clipOf(p), assetOf(p), 7000)!.rotation).toBeCloseTo(0, 6);
	});
});

describe('cursor on the timeline', () => {
	it('maps timeline time through the in point and speed', () => {
		// in 1000, speed 2: timeline 500 shows source 2000, the click.
		const p = project(sweep(), { in: 1000, speed: 2, duration: 4000, cursor: {} });
		const s = videoCursorStateAt(clipOf(p), assetOf(p), 500)!;
		expect(s.t).toBe(2000);
		expect([s.x, s.y]).toEqual([900, 500]);
		expect(s.clicks).toEqual([expect.objectContaining({ time: 500, x: 900, y: 500, effect: 'ripple', progress: 0 })]);
	});

	it('maps timeline time through a speed ramp', () => {
		const ramp = videoSpeedRampKeys([{ duration: 1000, speed: 1 }, { duration: 1000, speed: 3 }]);
		const p = parseVideoProject({ ...project(sweep()), tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'rec', type: 'media', asset: 'screen', start: 0, duration: ramp.duration, timeRemap: { keys: ramp.keys }, cursor: {} }] }] });
		const clip = clipOf(p);
		for (const time of [0, 700, 1300, 1900]) expect(videoCursorStateAt(clip, assetOf(p), time)!.t).toBeCloseTo(videoClipSourceTime(clip, time), 6);
		const path = videoClipCursorPath(p, 'rec', { step: 250 });
		const click = path.clicks[0];
		expect([click.drawnX, click.drawnY]).toEqual([900, 500]);
	});

	it('samples a path with the clicks where they happened', () => {
		const p = project(sweep(), { cursor: { smoothing: 'smooth' } });
		const r = videoClipCursorPath(p, 'rec', { from: 1000, to: 3000, step: 500 });
		expect(r.samples.map((s) => s.time)).toEqual([1000, 1500, 2000, 2500, 3000]);
		expect(r.samples[2]).toMatchObject({ x: 900, y: 500, rawX: 900, visible: true });
		expect(r.clicks).toEqual([{ time: 2000, x: 900, y: 500, drawnX: 900, drawnY: 500 }]);
		expect(r.style.smoothing).toBe('smooth');
		expect(() => videoClipCursorPath(p, 'rec', { from: 0, to: 9000 })).toThrow(/must lie within clip "rec"/);
		expect(() => videoClipCursorPath(p, 'rec', { step: 1 })).toThrow(/at most 2000/);
		expect(() => videoClipCursorPath(project(undefined), 'rec')).toThrow(/no pointer events/);
	});
});

describe('cursor rendering', () => {
	const layerAt = (p: VideoProject, t: number) => videoFrameAt(p, t).layers.find((l) => l.clip === 'rec')!;

	it('puts the cursor on the media layer, placed through the clip transform so zooms enlarge it', () => {
		const plain = project(sweep(), { cursor: { smoothing: 'none' } });
		const zoomed = project(sweep(), { cursor: { smoothing: 'none' }, transform: { scale: 2 } });
		const a = videoCursorDrawing(layerAt(plain, 1000))!;
		const b = videoCursorDrawing(layerAt(zoomed, 1000))!;
		const width = (d: typeof a) => {
			const s = d.shapes.find((x) => x.kind === 'path')!;
			if (s.kind !== 'path') throw new Error();
			const xs = s.points.map((q) => q[0]);
			return Math.max(...xs) - Math.min(...xs);
		};
		expect(width(b)).toBeCloseTo(width(a) * 2, 6);
		// No cursor without a style.
		expect(layerAt(project(sweep()), 1000).cursor).toBeUndefined();
	});

	it('draws the same shapes in the same places on the canvas and in SVG', () => {
		const p = project(sweep(), { cursor: { size: 2, tilt: 10, click: { effect: 'ripple', color: '#ff0000' } }, transform: { rotation: 5 } });
		const frame = videoFrameAt(p, 2100);
		const drawing = videoCursorDrawing(frame.layers.find((l) => l.clip === 'rec')!)!;
		expect(drawing.shapes.map((s) => s.kind)).toEqual(['circle', 'path']);
		const svg = videoFrameToSvg(frame);
		const group = svg.match(/<g data-cursor="rec"[^>]*>(.*?)<\/g>/)![0];
		expect(group).toContain('transform="rotate(5 960 540)"');
		const calls: string[] = [];
		const fake: any = new Proxy(
			{ globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', filter: 'none', font: '', textAlign: 'left', textBaseline: 'top', strokeStyle: '', lineWidth: 1 },
			{
				get: (t: any, k: string) => (k in t ? t[k] : (...args: unknown[]) => calls.push(`${k}(${args.map((x) => (typeof x === 'number' ? Math.round(x * 100) / 100 : typeof x)).join(',')})`)),
				set: (t: any, k: string, v: unknown) => ((t[k] = v), true)
			}
		);
		drawVideoFrame(fake, frame, () => null, 1);
		const r2 = (v: number) => Math.round(v * 100) / 100;
		for (const s of drawing.shapes) {
			if (s.kind === 'circle') {
				expect(calls).toContain(`arc(${r2(s.x)},${r2(s.y)},${r2(s.r)},0,${r2(2 * Math.PI)})`);
				expect(group).toContain(`<circle cx="${r2(s.x)}" cy="${r2(s.y)}" r="${r2(s.r)}"`);
			} else {
				expect(calls).toContain(`moveTo(${r2(s.points[0][0])},${r2(s.points[0][1])})`);
				for (const [x, y] of s.points.slice(1)) expect(calls).toContain(`lineTo(${r2(x)},${r2(y)})`);
				expect(group).toContain(`d="M${s.points.map(([x, y]) => `${r2(x)} ${r2(y)}`).join(' L')} Z"`);
			}
		}
		// Hidden when idle: neither renderer draws the sprite.
		const idle = project(sweep(), { cursor: { idleHideMs: 500, click: { effect: 'none' } } });
		const quiet = videoFrameAt(idle, 7000);
		expect(videoCursorDrawing(quiet.layers[0])).toBeNull();
		expect(videoFrameToSvg(quiet)).not.toContain('data-cursor');
	});

	it('notes that the ffmpeg export leaves the cursor out', () => {
		const r = toVideoFfmpeg(project(sweep(), { cursor: {} }), { output: 'out.mp4' });
		expect(r.notes.join('\n')).toMatch(/cursor layer on "rec" is not exported/);
		expect(toVideoFfmpeg(project(sweep()), { output: 'out.mp4' }).notes.join('\n')).not.toMatch(/cursor/);
	});
});

describe('cursor tools', () => {
	const setup = (p: VideoProject, readOnly = false) => {
		const controller = new VideoEditorController({ project: p });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { id: 'video', namespace: '', readOnly }));
		return { controller, registry };
	};

	it('set_video_cursor_style adds, changes and clears the cursor, one undo step each', async () => {
		const { controller, registry } = setup(project(sweep()));
		const add = await registry.callTool('set_video_cursor_style', { clip: 'rec', size: 1.5, click: { effect: 'circle' } });
		expect(add.isError).toBeFalsy();
		expect(add.structuredContent).toMatchObject({ clip: 'rec', cursor: { size: 1.5, click: { effect: 'circle' } }, resolved: { size: 1.5, smoothing: 'medium', click: { effect: 'circle', color: '#3b82f6' } } });
		const change = await registry.callTool('set_video_cursor_style', { clip: 'rec', size: null, smoothing: 'smooth', smoothingRanges: [{ from: 1000, to: 2000, smoothing: 'none' }] });
		expect(change.structuredContent).toMatchObject({ cursor: { smoothing: 'smooth', click: { effect: 'circle' } }, resolved: { size: 1 } });
		controller.undo();
		expect(clipOf(controller.getProject()).cursor).toEqual({ size: 1.5, click: { effect: 'circle' } });
		const clear = await registry.callTool('set_video_cursor_style', { clip: 'rec', clear: true });
		expect(clear.structuredContent).toMatchObject({ cursor: null, resolved: null });
		expect(clipOf(controller.getProject()).cursor).toBeUndefined();
		// With no fields on a clip without a cursor: every default.
		const plain = await registry.callTool('set_video_cursor_style', { clip: 'rec' });
		expect(plain.structuredContent).toMatchObject({ cursor: {}, resolved: { sprite: 'arrow' } });
	});

	it('set_video_cursor_style refuses bad input and changes nothing', async () => {
		const { controller, registry } = setup(project(sweep()));
		const err = async (args: Record<string, unknown>, pattern: RegExp) => {
			const r = await registry.callTool('set_video_cursor_style', args);
			expect(r.isError).toBe(true);
			expect(JSON.stringify(r.content)).toMatch(pattern);
		};
		await err({ clip: 'nope', size: 2 }, /no clip \\"nope\\"/);
		await err({ clip: 'rec', size: 20 }, /size/);
		await err({ clip: 'rec', sprite: 'hand' }, /sprite/);
		await err({ clip: 'rec', smoothingRanges: [{ from: 900, to: 100, smoothing: 'none' }] }, /cursor.smoothingRanges\[0\].to must be after from/);
		await err({ clip: 'rec', clear: true }, /no cursor layer to clear/);
		await err({ clip: 'rec', glow: 1 }, /glow/);
		expect(clipOf(controller.getProject()).cursor).toBeUndefined();
		const none = setup(project(undefined));
		const r = await none.registry.callTool('set_video_cursor_style', { clip: 'rec', size: 2 });
		expect(r.isError).toBe(true);
		expect(JSON.stringify(r.content)).toMatch(/no pointer events/);
	});

	it('preview_video_cursor_path samples in timeline time, also on a read-only project', async () => {
		const { registry } = setup(project(sweep(), { cursor: { smoothing: 'smooth' } }), true);
		expect(registry.listTools().tools.map((t) => t.name)).not.toContain('set_video_cursor_style');
		const r = await registry.callTool('preview_video_cursor_path', { clip: 'rec', from: '1s', to: 3000, step: 1000 });
		expect(r.isError).toBeFalsy();
		const out = r.structuredContent as { samples: { time: number; x: number; visible: boolean }[]; clicks: unknown[] };
		expect(out.samples.map((s) => s.time)).toEqual([1000, 2000, 3000]);
		expect(out.samples[1]).toMatchObject({ x: 900, visible: true });
		expect(out.clicks).toEqual([{ time: 2000, x: 900, y: 500, drawnX: 900, drawnY: 500 }]);
		const bad = await registry.callTool('preview_video_cursor_path', { clip: 'rec', from: 0, to: 20000 });
		expect(bad.isError).toBe(true);
		expect(JSON.stringify(bad.content)).toMatch(/must lie within clip/);
		const step = await registry.callTool('preview_video_cursor_path', { clip: 'rec', step: 0 });
		expect(step.isError).toBe(true);
		const none = setup(project(undefined));
		const empty = await none.registry.callTool('preview_video_cursor_path', { clip: 'rec' });
		expect(empty.isError).toBe(true);
		expect(JSON.stringify(empty.content)).toMatch(/no pointer events/);
	});
});
