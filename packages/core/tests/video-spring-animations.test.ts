// Spring and other eases on clip entrance / exit animations and on camera moves in (#551).
import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import { createFakeEffectProvider, type CameraView } from '../src/effects';
import {
	bakeVideoClipCamera,
	createVideoEditorToolProvider,
	createVideoEffectsToolProvider,
	findVideoClip,
	parseVideoProject,
	toVideoFfmpeg,
	videoClipAnimated,
	videoClipAnimationEase,
	videoEaseChoiceIndex,
	videoEaseCurvePath,
	videoEaseProgress,
	videoFrameAt,
	videoTransformOfView,
	videoValueAt,
	VideoEditorController,
	VIDEO_EASE_CHOICES,
	type VideoClip,
	type VideoKeyframes,
	type VideoProject
} from '../src/video-editor';

const stage = { width: 320, height: 180 };
const FPS = 25;
const camera = createFakeEffectProvider({ camera: true });

const project = (clip: Record<string, unknown> = {}): VideoProject =>
	parseVideoProject({
		version: 1,
		width: stage.width,
		height: stage.height,
		fps: FPS,
		assets: [],
		tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'a', type: 'color', color: '#ff0000', start: 0, duration: 2000, ...clip }] }]
	});
const clipOf = (p: VideoProject) => findVideoClip(p, 'a')!.clip as VideoClip;

describe('eased entrances and exits', () => {
	it('drive the movement with the animation\'s ease, keeping the fade\'s own curve', () => {
		const p = project({ animateIn: { effect: 'zoom', duration: 600, ease: { spring: 'bouncy' } }, animateOut: { effect: 'rise', ease: 'linear' } });
		const animated = videoClipAnimated(clipOf(p), p);
		const scale = animated.transform!.scale as VideoKeyframes;
		expect(scale.keys[0]).toEqual({ t: 0, v: 0.6, ease: { spring: 'bouncy' } });
		// A bouncy spring grows past full size before settling.
		const peak = Math.max(...Array.from({ length: 60 }, (_, i) => videoValueAt(scale, i * 10)));
		expect(peak).toBeGreaterThan(1.02);
		expect(videoValueAt(scale, 600)).toBe(1);
		// Opacity keeps zoom's own ease-out and never passes 1.
		const opacity = animated.opacity as VideoKeyframes;
		expect(opacity.keys[0].ease).toBe('ease-out');
		expect(Math.max(...Array.from({ length: 60 }, (_, i) => videoValueAt(opacity, i * 10)))).toBeLessThanOrEqual(1);
		// The exit's movement is linear as asked; its fade keeps rise's ease-in.
		expect((animated.transform!.y as VideoKeyframes).keys.find((k) => k.t === 1500)?.ease).toBe('linear');
		expect(opacity.keys.find((k) => k.t === 1500)?.ease).toBe('ease-in');
	});

	it('play the same in a frame and in the ffmpeg export', () => {
		const p = project({ animateIn: { effect: 'zoom', duration: 600, ease: { spring: 'bouncy' } } });
		const scale = videoClipAnimated(clipOf(p), p).transform!.scale as VideoKeyframes;
		for (const t of [40, 120, 240, 400]) expect(videoFrameAt(p, t).layers[0].rect.width).toBeCloseTo(stage.width * videoValueAt(scale, t), 6);
		const ffmpeg = toVideoFfmpeg(p).args.join(' ');
		// The spring is sampled into many linear pieces, not one ease.
		expect((ffmpeg.match(/if\(lt/g) ?? []).length).toBeGreaterThan(10);
	});

	it('ease a plain fade\'s opacity, refusing springs there', () => {
		const p = project({ animateIn: { effect: 'fade', ease: 'ease-in' } });
		expect((videoClipAnimated(clipOf(p), p).opacity as VideoKeyframes).keys[0].ease).toBe('ease-in');
		expect(() => project({ animateIn: { effect: 'fade', ease: { spring: 'gentle' } } })).toThrow(/animateIn\.ease is a spring, which would overshoot the fade's opacity/);
		expect(() => project({ animateIn: { effect: 'pop', ease: { spring: 'wobbly' } } })).toThrow(/animateIn\.ease\.spring must be one of "gentle"/);
		expect(() => project({ animateIn: { effect: 'pop', ease: { spring: { stiffness: 100, damping: 10, mass: 0 } } } })).toThrow(/mass must be a number above 0/);
		expect(() => project({ animateIn: { effect: 'pop', speed: 2 } })).toThrow(/animateIn\.speed is not an animation field/);
	});

	it('are set and refused through update_video_clip', async () => {
		const controller = new VideoEditorController({ project: project() });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { namespace: '' }));
		const ok = await registry.callTool('update_video_clip', { clip: 'a', set: { animateIn: { effect: 'pop', ease: { spring: 'quick' } } } });
		expect(ok.isError).toBeFalsy();
		expect((ok.structuredContent as any).clip.animateIn).toEqual({ effect: 'pop', ease: { spring: 'quick' } });
		const bad = await registry.callTool('update_video_clip', { clip: 'a', set: { animateIn: { effect: 'fade', ease: { spring: 'quick' } } } });
		expect(bad.isError).toBe(true);
		expect(bad.content.map((c: any) => c.text).join(' ')).toMatch(/overshoot the fade's opacity/);
		expect(clipOf(controller.getProject()).animateIn).toEqual({ effect: 'pop', ease: { spring: 'quick' } });
	});
});

describe('eased camera moves in', () => {
	const from = { zoom: 1, scrollX: 0, scrollY: 0 };
	it('retime the move along its path: same frames, the view the spring has reached', async () => {
		const p = project();
		const framing = { zoom: 2, x: 40 };
		const plain = await bakeVideoClipCamera(clipOf(p), { in: { move: 'fake.glide', ms: 800 }, framing, base: {} }, p, camera);
		const eased = await bakeVideoClipCamera(clipOf(p), { in: { move: 'fake.glide', ms: 800 }, framing, ease: { spring: 'gentle' }, base: {} }, p, camera);
		// The same frame times (runs where the spring has settled collapse to their ends).
		const plainTimes = (plain.transform.scale as VideoKeyframes).keys.map((k) => k.t);
		for (const k of (eased.transform.scale as VideoKeyframes).keys) expect(plainTimes).toContain(k.t);
		// At each frame the eased move shows the plain move at the spring's progress.
		for (const t of [80, 200, 400]) {
			const u = videoEaseProgress({ spring: 'gentle' }, t / 800);
			expect(videoValueAt(eased.transform.scale, t, 1)).toBeCloseTo(videoValueAt(plain.transform.scale, u * 800, 1), 2);
		}
		expect(videoValueAt(eased.transform.scale, 800, 1)).toBeCloseTo(2, 6);
	});

	it('overshoot the framing with a bouncy spring and come back', async () => {
		const p = project();
		const bake = await bakeVideoClipCamera(clipOf(p), { in: { move: 'fake.glide', ms: 800 }, framing: { zoom: 2 }, ease: { spring: 'bouncy' }, base: {} }, p, camera);
		const scales = (bake.transform.scale as VideoKeyframes).keys.map((k) => k.v);
		expect(Math.max(...scales)).toBeGreaterThan(2.02);
		expect(scales[scales.length - 1]).toBeCloseTo(2, 6);
		const view: CameraView = { ...from, zoom: 2 };
		expect(videoTransformOfView(view, {}, stage).scale).toBe(2);
	});

	it('are refused for moves that cut, and without a move in', async () => {
		const p = project();
		await expect(bakeVideoClipCamera(clipOf(p), { in: { move: 'fake.whip', ms: 400 }, ease: { spring: 'gentle' }, base: {} }, p, camera)).rejects.toThrow(/cuts partway, so it can't be eased/);
		expect(() => project({ camera: { during: 'fake.drift', ease: 'ease-in', base: {} } })).toThrow(/camera\.ease retimes the move in, and there is none/);
	});

	it('are set, cleared and refused through set_clip_camera_move', async () => {
		const controller = new VideoEditorController({ project: project(), effects: camera });
		const registry = new ToolRegistry();
		registry.register(createVideoEffectsToolProvider(controller, { namespace: '' }));
		const text = (r: any) => r.content.map((c: any) => c.text).join(' ');
		const set = await registry.callTool('set_clip_camera_move', { clip: 'a', role: 'transition', move: 'fake.glide', ms: 600, framing: { zoom: 2 }, ease: { spring: 'bouncy' } });
		expect(set.isError).toBeFalsy();
		expect((set.structuredContent as any).camera.ease).toEqual({ spring: 'bouncy' });
		const kept = await registry.callTool('set_clip_camera_move', { clip: 'a', role: 'transition', move: 'fake.glide', ms: 500 });
		expect((kept.structuredContent as any).camera.ease).toEqual({ spring: 'bouncy' });
		const cleared = await registry.callTool('set_clip_camera_move', { clip: 'a', role: 'transition', move: 'fake.glide', ease: null });
		expect((cleared.structuredContent as any).camera.ease).toBeUndefined();
		expect(text(await registry.callTool('set_clip_camera_move', { clip: 'a', role: 'hold', move: 'fake.drift', ease: 'ease-in' }))).toMatch(/"ease" retimes the move in \(role transition\)/);
		expect(text(await registry.callTool('set_clip_camera_move', { clip: 'a', role: 'transition', move: 'fake.whip', ms: 400, ease: { spring: 'gentle' } }))).toMatch(/cuts partway/);
		const bad = await registry.callTool('set_clip_camera_move', { clip: 'a', role: 'transition', move: 'fake.glide', ease: { spring: 'wobbly' } });
		expect(bad.isError).toBe(true);
		// Clearing the move in drops its ease too.
		await registry.callTool('set_clip_camera_move', { clip: 'a', role: 'transition', move: 'fake.glide', ease: 'ease-out' });
		await registry.callTool('set_clip_camera_move', { clip: 'a', role: 'hold', move: 'fake.drift' });
		const left = await registry.callTool('clear_clip_camera_move', { clip: 'a', role: 'transition' });
		expect((left.structuredContent as any).camera).toEqual(expect.not.objectContaining({ ease: expect.anything() }));
	});
});

describe('ease picker helpers', () => {
	it('draw the curve, overshoot included, and find a choice', () => {
		expect(videoEaseCurvePath('linear', 10, 10, 2)).toBe('M0 10L5 5L10 0');
		const bouncy = videoEaseCurvePath({ spring: 'bouncy' }, 28, 16);
		// Stretched to fit the overshoot: it starts at the bottom and settles below the top.
		expect(bouncy.startsWith('M0 16')).toBe(true);
		expect(bouncy.endsWith('L28 0')).toBe(false);
		expect(videoEaseChoiceIndex({ spring: 'bouncy' }, VIDEO_EASE_CHOICES)).toBe(VIDEO_EASE_CHOICES.findIndex((c) => c.label === 'Spring (bouncy)'));
		expect(videoEaseChoiceIndex([0.1, 0.2, 0.3, 0.4], VIDEO_EASE_CHOICES)).toBe(-1);
		expect(videoClipAnimationEase({ effect: 'pop' })).toEqual([0.34, 1.56, 0.64, 1]);
		expect(videoClipAnimationEase({ effect: 'rise' }, true)).toBe('ease-in');
	});
});
