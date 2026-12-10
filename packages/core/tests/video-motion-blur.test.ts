// Motion blur from transform velocity (#560): the maths, frame evaluation, the canvas and SVG renders, export and the tools.
import { describe, expect, it, vi } from 'vitest';
import { ToolRegistry } from '../src/tools';
import { createFakeEffectProvider } from '../src/effects';
import {
	applyVideoEdits,
	applyVideoMotionBlur,
	createVideoEditorToolProvider,
	createVideoEffectsToolProvider,
	drawVideoFrame,
	measureVideoMotionBlur,
	mergeVideoMotionBlur,
	parseVideoProject,
	toVideoFfmpeg,
	videoFrameAt,
	videoFrameToSvg,
	videoLayerAtPose,
	videoMotionBlurCopies,
	videoMotionBlurExposure,
	videoMotionBlurPoses,
	videoMotionBlurSpread,
	videoPoseTravel,
	VideoEditorController,
	VIDEO_MOTION_BLUR_MAX_STREAK,
	type VideoLayer,
	type VideoMotionPose,
	type VideoProject
} from '../src/video-editor';

const W = 1280;
const H = 720;
const pose = (x: number, y: number, width = 400, height = 200, rotation = 0): VideoMotionPose => ({ rect: { x, y, width, height }, rotation });

/** A project with one colour clip moving as `clip` says, on a 30 fps timeline. */
const project = (clip: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): VideoProject =>
	parseVideoProject({
		version: 1,
		width: W,
		height: H,
		fps: 30,
		assets: [{ id: 'aud', kind: 'audio', src: 'a.mp3', duration: 4000 }],
		tracks: [
			{ id: 'v1', kind: 'video', clips: [{ id: 'box', type: 'color', color: '#ff0000', start: 0, duration: 2000, fit: 'none', ...clip }] },
			{ id: 'bg', kind: 'video', clips: [{ id: 'back', type: 'color', color: '#000000', start: 0, duration: 2000 }] },
			{ id: 'a1', kind: 'audio', clips: [{ id: 'music', asset: 'aud', start: 0, duration: 2000 }] }
		],
		...extra
	});
/** The box moving right `speed` px per ms (from x 0), as a pan. */
const pan = (speed: number, axis: 'x' | 'y' = 'x') => ({ transform: { [axis]: { keys: [{ t: 0, v: 0 }, { t: 2000, v: speed * 2000 }] } } });
const box = (p: VideoProject, t: number) => videoFrameAt(p, t).layers.find((l) => l.clip === 'box')!;

describe('motion blur maths', () => {
	it('measures nothing for a still picture', () => {
		const m = measureVideoMotionBlur(pose(10, 10), pose(10, 10));
		expect(m).toMatchObject({ length: 0, dx: 0, dy: 0, scale: 1, rotation: 0, kind: 'none' });
		expect(m.angle).toBeUndefined();
		expect(videoMotionBlurSpread(pose(10, 10), pose(10, 10), pose(10, 10))).toBeNull();
	});

	it('names a pan directional, along the way it moves', () => {
		const right = measureVideoMotionBlur(pose(0, 0), pose(20, 0));
		expect(right).toMatchObject({ length: 20, dx: 20, dy: 0, kind: 'directional', angle: 0 });
		expect(measureVideoMotionBlur(pose(0, 0), pose(0, 30)).angle).toBe(90);
		expect(measureVideoMotionBlur(pose(0, 0), pose(-10, -10)).angle).toBe(-135);
	});

	it('names a zoom radial: the corners move out from the centre', () => {
		// 400 × 200 to 440 × 220 about the same centre: each corner moves half the diagonal growth.
		const zoom = measureVideoMotionBlur(pose(0, 0), pose(-20, -10, 440, 220));
		expect(zoom.kind).toBe('radial');
		expect(zoom.scale).toBeCloseTo(1.1);
		expect(zoom.dx).toBeCloseTo(0);
		expect(zoom.length).toBeCloseTo(Math.hypot(20, 10));
		expect(zoom.angle).toBeUndefined();
	});

	it('names a turn rotational', () => {
		const spin = measureVideoMotionBlur(pose(0, 0, 400, 200, 0), pose(0, 0, 400, 200, 10));
		expect(spin.kind).toBe('rotational');
		expect(spin.rotation).toBe(10);
		expect(spin.length).toBeCloseTo(2 * Math.hypot(200, 100) * Math.sin((5 * Math.PI) / 180));
	});

	it('scales the streak with speed and with the amount kept', () => {
		const at = pose(100, 100);
		const slow = videoMotionBlurSpread(pose(95, 100), at, pose(105, 100))!;
		const fast = videoMotionBlurSpread(pose(90, 100), at, pose(110, 100))!;
		expect(videoPoseTravel(slow.from, slow.to)).toBeCloseTo(10);
		expect(videoPoseTravel(fast.from, fast.to)).toBeCloseTo(20);
		const half = videoMotionBlurSpread(pose(90, 100), at, pose(110, 100), { keep: 0.5 })!;
		expect(videoPoseTravel(half.from, half.to)).toBeCloseTo(10);
		// Capped, about the picture's own pose.
		const capped = videoMotionBlurSpread(pose(0, 100), at, pose(200, 100), { maxLength: 50 })!;
		expect(videoPoseTravel(capped.from, capped.to)).toBeCloseTo(50);
		expect(capped.from.rect.x).toBeCloseTo(75);
	});

	it('mirrors a missing side, and a side that jumps (a cut), instead of smearing across it', () => {
		const at = pose(100, 100);
		const start = videoMotionBlurSpread(null, at, pose(110, 100))!;
		expect(start.from.rect.x).toBeCloseTo(90);
		// The picture cuts 500 px away just after the frame: the streak follows the 10 px it moved before.
		const cut = videoMotionBlurSpread(pose(90, 100), at, pose(600, 100), { jumpSlack: 5 })!;
		expect(videoPoseTravel(cut.from, cut.to)).toBeCloseTo(20);
		expect(cut.to.rect.x).toBeCloseTo(110);
	});

	it('spreads the copies evenly and carries the mask and regions with each', () => {
		const poses = videoMotionBlurPoses({ from: pose(0, 0), to: pose(30, 0, 400, 200, 6), samples: 4 });
		expect(poses.map((p) => p.rect.x)).toEqual([0, 10, 20, 30]);
		expect(poses.map((p) => p.rotation)).toEqual([0, 2, 4, 6]);
		const layer: VideoLayer = {
			clip: 'c',
			track: 't',
			type: 'color',
			opacity: 0.5,
			blend: 'screen',
			rect: { x: 0, y: 0, width: 100, height: 100 },
			rotation: 0,
			mask: { points: [[0, 0], [50, 0], [50, 50]], feather: 4, inverted: false },
			regions: [{ id: 'r', kind: 'sensitive', points: [[10, 10], [20, 10], [20, 20], [10, 20]], rect: { x: 10, y: 10, width: 10, height: 10 } }],
			motionBlur: { from: pose(-10, 0, 100, 100), to: pose(10, 0, 100, 100), samples: 3, length: 20, kind: 'directional', angle: 0 }
		};
		const moved = videoLayerAtPose(layer, pose(20, 5, 200, 200));
		expect(moved.mask!.points).toEqual([[20, 5], [120, 5], [120, 105]]);
		expect(moved.regions![0].rect).toEqual({ x: 40, y: 25, width: 20, height: 20 });
		expect(moved.motionBlur).toBeUndefined();
		const copies = videoMotionBlurCopies(layer);
		expect(copies.map((c) => c.rect.x)).toEqual([-10, 0, 10]);
		expect(copies.every((c) => c.opacity === 1 && !c.blend && !c.motionBlur)).toBe(true);
		expect(videoMotionBlurCopies({ ...layer, motionBlur: undefined })).toEqual([]);
	});
});

describe('motion blur in the frame', () => {
	it('blurs nothing, and evaluates nothing more, when blur is off or the picture is still', () => {
		expect(box(project(pan(1)), 1000).motionBlur).toBeUndefined();
		expect(box(project({}, { motionBlur: { amount: 1 } }), 1000).motionBlur).toBeUndefined();
		const frameAt = vi.fn();
		const off = project(pan(1));
		applyVideoMotionBlur(off, videoFrameAt(off, 1000), frameAt);
		expect(frameAt).not.toHaveBeenCalled();
		// The music and the still background never blur.
		const p = project(pan(1), { motionBlur: { amount: 1 } });
		expect(videoFrameAt(p, 1000).layers.filter((l) => l.motionBlur).map((l) => l.clip)).toEqual(['box']);
	});

	it('streaks a pan along its direction, as long as the shutter lets it travel', () => {
		const p = project(pan(1), { motionBlur: { amount: 1 } });
		// 180° at 30 fps: the shutter is open 1/60 s, 16.7 ms, so 1 px/ms streaks 16.7 px.
		expect(videoMotionBlurExposure(p, 1)).toBeCloseTo(16.667, 2);
		const b = box(p, 1000).motionBlur!;
		expect(b).toMatchObject({ kind: 'directional', samples: 8 });
		expect(b.angle).toBeCloseTo(0);
		expect(b.length).toBeCloseTo(16.667, 1);
		// The picture's own pose sits in the middle of the streak.
		expect((b.from.rect.x + b.to.rect.x) / 2).toBeCloseTo(box(p, 1000).rect.x);
		const down = box(project(pan(1, 'y'), { motionBlur: { amount: 1 } }), 1000).motionBlur!;
		expect(down.angle).toBeCloseTo(90);
	});

	it('grows with speed, the amount and the shutter angle', () => {
		const at = (clip: Record<string, unknown>, blur: Record<string, unknown>) => box(project(clip, { motionBlur: blur }), 1000).motionBlur!.length;
		const base = at(pan(1), { amount: 1 });
		expect(at(pan(2), { amount: 1 }) / base).toBeCloseTo(2, 2);
		expect(at(pan(1), { amount: 0.5 }) / base).toBeCloseTo(0.5, 2);
		expect(at(pan(1), { amount: 1, shutterAngle: 360 }) / base).toBeCloseTo(2, 2);
		expect(box(project(pan(1), { motionBlur: { amount: 1, samples: 12 } }), 1000).motionBlur!.samples).toBe(12);
	});

	it('blurs a zoom out from the centre', () => {
		const p = project({ transform: { scale: { keys: [{ t: 0, v: 1 }, { t: 1000, v: 3 }] } } }, { motionBlur: { amount: 1 } });
		const b = box(p, 500).motionBlur!;
		expect(b.kind).toBe('radial');
		expect(b.angle).toBeUndefined();
		expect(b.to.rect.width).toBeGreaterThan(b.from.rect.width);
	});

	it('takes a clip amount over the project one, either way', () => {
		expect(box(project({ ...pan(1), motionBlur: 0 }, { motionBlur: { amount: 1 } }), 1000).motionBlur).toBeUndefined();
		const own = box(project({ ...pan(1), motionBlur: 0.5 }), 1000).motionBlur!;
		expect(own.length).toBeCloseTo(16.667 / 2, 1);
	});

	it('does not smear across a cut in the keys, and caps a whip', () => {
		const cut = project({ transform: { x: { keys: [{ t: 0, v: 0 }, { t: 1000, v: 100 }, { t: 1000, v: 900 }, { t: 2000, v: 1000 }] } } }, { motionBlur: { amount: 1 } });
		// Just before the jump the streak is the 0.1 px/ms the box moves, not the 800 px it jumps.
		expect(box(cut, 995).motionBlur?.length ?? 0).toBeLessThan(5);
		const whip = box(project(pan(100), { motionBlur: { amount: 1 } }), 1000).motionBlur!;
		expect(whip.length).toBeCloseTo(VIDEO_MOTION_BLUR_MAX_STREAK * Math.hypot(W, H), 1);
	});

	it('blurs an entrance animation and a push transition, which move through the frame', () => {
		const rising = project({ animateIn: { effect: 'rise', duration: 600 } }, { motionBlur: { amount: 1 } });
		const b = box(rising, 200).motionBlur!;
		expect(b.kind).toBe('directional');
		expect(Math.abs(b.angle!)).toBeCloseTo(90, 0);
	});

	it('keeps a camera move\'s own blur as a floor, only while motion blur is on', () => {
		const cam = { camera: { in: 'fake.whip', base: {}, blur: { keys: [{ t: 0, v: 40 }, { t: 2000, v: 40 }] }, blurAngle: 0 } };
		expect(box(project(cam), 1000).motionBlur).toBeUndefined();
		const b = box(project(cam, { motionBlur: { amount: 0.5 } }), 1000).motionBlur!;
		expect(b).toMatchObject({ kind: 'directional', camera: true });
		expect(b.length).toBeCloseTo(20);
		// Without an angle it streaks every way from the centre.
		const radial = box(project({ camera: { in: 'fake.whip', base: {}, blur: 40 } }, { motionBlur: { amount: 1 } }), 1000).motionBlur!;
		expect(radial.kind).toBe('radial');
		// A pan streaking further than the camera's blur keeps its own streak.
		const fast = box(project({ ...pan(10), camera: { in: 'fake.whip', base: {}, blur: 5 } }, { motionBlur: { amount: 1 } }), 1000).motionBlur!;
		expect(fast.camera).toBeUndefined();
	});
});

describe('motion blur renders', () => {
	const p = project(pan(3), { motionBlur: { amount: 1, samples: 6 } });
	const frame = videoFrameAt(p, 1000);
	const layer = frame.layers.find((l) => l.clip === 'box')!;

	it('draws the copies in SVG, averaged with plus-lighter in an isolated group', () => {
		const svg = videoFrameToSvg(frame);
		expect(svg).toContain('<g data-motion-blur="box" style="isolation:isolate">');
		expect(svg.match(/<g opacity="0.1667" style="mix-blend-mode:plus-lighter">/g)).toHaveLength(6);
		expect(svg.match(/fill="#ff0000"/g)).toHaveLength(6);
		// The still background clip is drawn once, plainly (the other black fill is the frame's background).
		expect(svg.match(/fill="#000000"/g)).toHaveLength(2);
		// No blur, no group.
		expect(videoFrameToSvg(videoFrameAt(project(pan(3)), 1000))).not.toContain('data-motion-blur');
	});

	/** A fake 2D context logging calls (with the alpha and composite they ran with) and fillRects' x. */
	const fake = (log: string[], name: string): any => {
		const state: any = { canvas: { name }, globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', filter: 'none', font: '', textAlign: 'left', textBaseline: 'top', strokeStyle: '', lineWidth: 1 };
		return new Proxy(state, {
			get: (t: any, k: string) =>
				k in t
					? t[k]
					: (...args: any[]) => {
							if (k === 'fillRect' || k === 'drawImage') log.push(`${name}.${k}(${args.map((a) => (typeof a === 'number' ? Math.round(a * 10) / 10 : (a?.name ?? typeof a))).join(',')}) a=${Math.round(t.globalAlpha * 1000) / 1000} op=${t.globalCompositeOperation} fill=${t.fillStyle}`);
							return k === 'measureText' ? { width: 10 } : k === 'getImageData' ? { data: new Uint8ClampedArray(4) } : undefined;
						},
			set: (t: any, k: string, v: unknown) => ((t[k] = v), true)
		});
	};

	it('draws the same copies on the canvas, each on its own, added at 1/n, then laid down once', () => {
		const log: string[] = [];
		const scratches = new Map<number, any>();
		drawVideoFrame(fake(log, 'main'), frame, () => null, 1, { scratch: (_w, _h, slot) => scratches.get(slot) ?? (scratches.set(slot, { canvas: { name: `s${slot}` }, ctx: fake(log, `s${slot}`) }), scratches.get(slot)) });
		const copyRects = log.filter((l) => l.startsWith('s5001.fillRect') && l.includes('fill=#ff0000'));
		expect(copyRects).toHaveLength(6);
		expect(log.filter((l) => l.startsWith('s5000.drawImage(s5001') && l.includes('a=0.167 op=lighter'))).toHaveLength(6);
		expect(log.filter((l) => l.startsWith('main.drawImage(s5000'))).toHaveLength(1);
		// The renderers agree on the streak: the copies' left edges in the SVG and on the canvas.
		const svgXs = [...videoFrameToSvg(frame).matchAll(/plus-lighter"><rect x="([\d.-]+)"/g)].map((m) => Number(m[1]));
		const canvasXs = copyRects.map((l) => Number(l.match(/fillRect\(([\d.-]+)/)![1]));
		expect(svgXs).toHaveLength(6);
		canvasXs.forEach((x, i) => expect(x).toBeCloseTo(svgXs[i], 0));
		// The extent is the streak's length, along its direction.
		expect(Math.max(...canvasXs) - Math.min(...canvasXs)).toBeCloseTo(layer.motionBlur!.length, 0);
		expect(Math.max(...svgXs) - Math.min(...svgXs)).toBeCloseTo(layer.motionBlur!.length, 0);
	});

	it('draws the picture once, sharp, without scratch canvases, and does no extra work when nothing moves', () => {
		const log: string[] = [];
		drawVideoFrame(fake(log, 'main'), frame, () => null, 1);
		expect(log.filter((l) => l.includes('fill=#ff0000'))).toHaveLength(1);
		const still: string[] = [];
		const slots: number[] = [];
		drawVideoFrame(fake(still, 'main'), videoFrameAt(project({}, { motionBlur: { amount: 1 } }), 1000), () => null, 1, { scratch: (_w, _h, slot) => (slots.push(slot), { canvas: {} as CanvasImageSource, ctx: fake(still, 'x') }) });
		expect(slots).toEqual([]);
	});
});

describe('motion blur settings and export', () => {
	it('parses and refuses settings with the field named', () => {
		expect(project({}, { motionBlur: { amount: 0.5, samples: 12, shutterAngle: 270 } }).motionBlur).toEqual({ amount: 0.5, samples: 12, shutterAngle: 270 });
		expect(() => project({}, { motionBlur: { amount: 2 } })).toThrow('motionBlur.amount must be a number from 0 to 1.');
		expect(() => project({}, { motionBlur: { amount: 1, samples: 2.5 } })).toThrow('motionBlur.samples must be a whole number from 2 to 32.');
		expect(() => project({}, { motionBlur: { amount: 1, shutterAngle: 0 } })).toThrow('motionBlur.shutterAngle must be a number from 1 to 360.');
		expect(() => project({}, { motionBlur: { samples: 8 } })).toThrow(/motionBlur\.amount is needed/);
		expect(() => project({}, { motionBlur: { amount: 1, speed: 2 } })).toThrow(/motionBlur\.speed is not a motion blur field/);
		expect(() => project({ motionBlur: -1 })).toThrow('tracks[0].clips[0].motionBlur must be a number from 0 to 1.');
		expect(() => project({ camera: { in: 'fake.whip', base: {}, blur: -1 } })).toThrow(/tracks\[0\]\.clips\[0\]\.camera\.blur must be at least 0/);
	});

	it('merges a patch, null removing a field, and refuses samples without an amount', () => {
		expect(mergeVideoMotionBlur(undefined, { amount: 0.5 })).toEqual({ amount: 0.5 });
		expect(mergeVideoMotionBlur({ amount: 0.5, samples: 12 }, { samples: null, shutterAngle: 90 })).toEqual({ amount: 0.5, shutterAngle: 90 });
		expect(mergeVideoMotionBlur({ amount: 0.5 }, { amount: null })).toBeNull();
		expect(() => mergeVideoMotionBlur(undefined, { samples: 4 })).toThrow(/amount is needed/);
	});

	it('sets it through set_settings and update_clip edits', () => {
		const p = project(pan(1));
		const r = applyVideoEdits(p, [
			{ op: 'set_settings', motionBlur: { amount: 0.75 } },
			{ op: 'update_clip', clip: 'box', set: { motionBlur: 0 } }
		]);
		expect(r.ok && r.project.motionBlur).toEqual({ amount: 0.75 });
		expect(r.ok && (r.project.tracks[0].clips[0] as any).motionBlur).toBe(0);
		const off = applyVideoEdits(r.ok ? r.project : p, [{ op: 'set_settings', motionBlur: null }, { op: 'update_clip', clip: 'box', remove: ['motionBlur'] }]);
		expect(off.ok && off.project.motionBlur).toBeUndefined();
		const bad = applyVideoEdits(p, [{ op: 'set_settings', motionBlur: { amount: 3 } }]);
		expect(bad.ok).toBe(false);
	});

	it('notes that the plain ffmpeg export leaves it out and renderVideoFrameExact keeps it', () => {
		expect(toVideoFfmpeg(project(pan(1), { motionBlur: { amount: 1 } })).notes.join(' ')).toMatch(/Motion blur is not in ffmpeg's filter render.*renderVideoFrameExact/);
		expect(toVideoFfmpeg(project(pan(1))).notes.join(' ')).not.toMatch(/Motion blur/);
	});
});

describe('motion blur tools', () => {
	const setup = (readOnly = false) => {
		const controller = new VideoEditorController({ project: project(pan(1)) });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { namespace: '', readOnly }));
		const call = async (name: string, args: Record<string, unknown> = {}) => {
			const r = await registry.callTool(name, args);
			return { isError: !!r.isError, data: r.structuredContent as any, text: r.content.map((c: any) => c.text).join(' ') };
		};
		return { controller, registry, call };
	};

	it('sets, merges and removes the project setting, returning it resolved', async () => {
		const { controller, call } = setup();
		const set = await call('set_video_motion_blur', { amount: 0.8, samples: 12 });
		expect(set.isError).toBe(false);
		expect(set.data).toMatchObject({ motionBlur: { amount: 0.8, samples: 12 }, resolved: { amount: 0.8, samples: 12, shutterAngle: 180, exposureMs: 13.33 }, overrides: [] });
		const merged = await call('set_video_motion_blur', { samples: null, shutterAngle: 90 });
		expect(merged.data.motionBlur).toEqual({ amount: 0.8, shutterAngle: 90 });
		expect((await call('get_video_project')).data.motionBlur).toEqual({ amount: 0.8, shutterAngle: 90 });
		controller.undo();
		expect(controller.getProject().motionBlur).toEqual({ amount: 0.8, samples: 12 });
		const removed = await call('set_video_motion_blur', { amount: null });
		expect(removed.data).toMatchObject({ motionBlur: null, resolved: { amount: 0, exposureMs: 0 } });
	});

	it('sets a clip override with the project setting in one undo step', async () => {
		const { controller, call } = setup();
		const r = await call('set_video_motion_blur', { amount: 1, clip: 'box', clipAmount: 0.25 });
		expect(r.data).toMatchObject({ motionBlur: { amount: 1 }, overrides: [{ clip: 'box', amount: 0.25 }], clip: { clip: 'box', amount: 0.25, override: 0.25 } });
		controller.undo();
		expect(controller.getProject().motionBlur).toBeUndefined();
		expect((controller.getProject().tracks[0].clips[0] as any).motionBlur).toBeUndefined();
		await call('set_video_motion_blur', { clip: 'box', clipAmount: 0.5 });
		const cleared = await call('set_video_motion_blur', { clip: 'box', clipAmount: null });
		expect(cleared.data).toMatchObject({ overrides: [], clip: { clip: 'box', amount: 0, override: null } });
		// update_video_clip sets it too.
		expect((await call('update_video_clip', { clip: 'box', set: { motionBlur: 0.3 } })).data.clip.motionBlur).toBe(0.3);
	});

	it('reads the streaks at a moment', async () => {
		const { call } = setup();
		expect((await call('get_video_motion_blur', { time: 1000 })).data.layers).toEqual([]);
		await call('set_video_motion_blur', { amount: 1 });
		const read = await call('get_video_motion_blur', { time: '1s' });
		expect(read.isError).toBe(false);
		expect(read.data).toMatchObject({ time: 1000, resolved: { amount: 1, samples: 8, shutterAngle: 180 }, layers: [{ clip: 'box', track: 'v1', kind: 'directional', angle: 0, samples: 8 }] });
		expect(read.data.layers[0].length).toBeCloseTo(16.7, 1);
	});

	it('refuses bad requests without changing anything', async () => {
		const { controller, call } = setup();
		expect((await call('set_video_motion_blur', {})).text).toMatch(/Give at least one of amount/);
		expect((await call('set_video_motion_blur', { clipAmount: 0.5 })).text).toMatch(/"clipAmount" needs "clip"/);
		expect((await call('set_video_motion_blur', { clip: 'box' })).text).toMatch(/"clip" needs "clipAmount"/);
		expect((await call('set_video_motion_blur', { clip: 'nope', clipAmount: 1 })).text).toMatch(/There is no clip "nope"/);
		expect((await call('set_video_motion_blur', { clip: 'music', clipAmount: 1 })).text).toMatch(/audio track "a1" and has no picture/);
		expect((await call('set_video_motion_blur', { clip: 'box', clipAmount: null })).text).toMatch(/no motion blur override to remove/);
		expect((await call('set_video_motion_blur', { amount: null })).text).toMatch(/no motion blur to remove/);
		expect((await call('set_video_motion_blur', { samples: 12 })).text).toMatch(/amount is needed/);
		expect((await call('set_video_motion_blur', { amount: 2 })).isError).toBe(true);
		expect((await call('set_video_motion_blur', { amount: 1, samples: 1 })).isError).toBe(true);
		expect((await call('set_video_motion_blur', { amount: 1, extra: true })).isError).toBe(true);
		expect(controller.getProject().motionBlur).toBeUndefined();
		expect(controller.getState().canUndo).toBe(false);
	});

	it('keeps the read tool and hides the write tool when read-only', async () => {
		const { registry, call } = setup(true);
		const names = registry.listTools().tools.map((t) => t.name);
		expect(names).toContain('get_video_motion_blur');
		expect(names).not.toContain('set_video_motion_blur');
		expect((await call('set_video_motion_blur', { amount: 1 })).isError).toBe(true);
	});

	it('keeps a camera move\'s blur on the clip when it bakes the move', async () => {
		const controller = new VideoEditorController({ project: project({}, { motionBlur: { amount: 1 } }), effects: createFakeEffectProvider({ camera: true }) });
		const registry = new ToolRegistry();
		registry.register(createVideoEffectsToolProvider(controller, { namespace: '' }));
		const r = await registry.callTool('set_clip_camera_move', { clip: 'box', role: 'transition', move: 'fake.whip', ms: 400, framing: { zoom: 2, x: 40 } });
		expect(r.isError).toBeFalsy();
		const cam = (r.structuredContent as any).camera;
		expect(cam.blur).toBeDefined();
		expect(cam.blurAngle).toBeDefined();
		expect(controller.getProject().tracks[0].clips[0].camera?.blur).toEqual(cam.blur);
		// At the whip's cut the picture streaks with the camera's blur.
		const at = videoFrameAt(controller.getProject(), 200).layers.find((l) => l.clip === 'box')!;
		expect(at.motionBlur?.length).toBeGreaterThan(5);
		// Re-baking without blur takes it off.
		const clean = await registry.callTool('set_clip_camera_move', { clip: 'box', role: 'transition', move: 'fake.whip', ms: 400, values: { blur: 0 } });
		expect((clean.structuredContent as any).camera.blur).toBeUndefined();
	});
});
