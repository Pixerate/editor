// Elastic intro / hold / outro retiming, exit-pinned clips and reference resolutions (#650).
import { describe, expect, it } from 'vitest';
import { ManualClock } from '../src/animation/clock';
import { elasticForward, elasticInverse, elasticRegionProblem, elasticTiming, referenceLayoutScale, referenceResolutionProblem } from '../src/animation/elastic';
import {
	AnimationEditorController,
	applyMotionEdits,
	checkMotionScene,
	compileMotionScene,
	compileMotionSceneAuthored,
	createAnimationEditorDocument,
	createAnimationEditorToolProvider,
	createMotionScene,
	fitMotionScene,
	fitMotionSceneEdits,
	motionLayoutScale,
	parseMotionScene,
	type MotionScene
} from '../src/animation-editor';
import { ToolRegistry } from '../src/tools';
import { rectSubpath, type VectorDocument } from '../src/vector';
import {
	checkVideoProject,
	createVideoEditorToolProvider,
	parseVideoProject,
	videoClipAsPlayed,
	videoClipExitTiming,
	videoClipStretchTime,
	videoFrameAt,
	videoValueAt,
	VideoEditorController,
	type VideoProject,
	type VideoTextClip
} from '../src/video-editor';

describe('elastic timing', () => {
	it('keeps the intro and outro at 1x and scales the middle', () => {
		const t = elasticTiming({ start: 500, end: 1500 }, 2000, 3000);
		expect(t).toMatchObject({ intro: 500, outro: 500, middle: 1000, playedIntro: 500, playedOutro: 500, playedMiddle: 2000, protectedSpeed: 1, middleSpeed: 0.5, compressed: false });
		expect(elasticForward(t, 250)).toBe(250);
		expect(elasticForward(t, 1000)).toBe(1500);
		expect(elasticForward(t, 1750)).toBe(2750);
		expect(elasticForward(t, 2000)).toBe(3000);
		for (const T of [0, 100, 500, 900, 2500, 2999, 3000]) expect(elasticForward(t, elasticInverse(t, T))).toBeCloseTo(T, 6);
		// Squeezing the middle works the same way.
		const short = elasticTiming({ start: 500, end: 1500 }, 2000, 1200);
		expect(short).toMatchObject({ playedIntro: 500, playedOutro: 500, playedMiddle: 200, compressed: false });
		expect(elasticForward(short, 1500)).toBe(700);
	});

	it('squeezes the intro and outro by the same factor below their sum, skipping the middle', () => {
		const t = elasticTiming({ start: 600, end: 1400 }, 2000, 600);
		expect(t.compressed).toBe(true);
		expect(t.playedIntro).toBeCloseTo(300);
		expect(t.playedOutro).toBeCloseTo(300);
		expect(t.playedMiddle).toBe(0);
		expect(t.protectedSpeed).toBeCloseTo(2);
		expect(t.middleSpeed).toBe(Infinity);
		expect(elasticForward(t, 600)).toBeCloseTo(300);
		expect(elasticForward(t, 1000)).toBeCloseTo(300);
		expect(elasticForward(t, 1700)).toBeCloseTo(450);
		expect(elasticInverse(t, 150)).toBeCloseTo(300);
		expect(elasticInverse(t, 450)).toBeCloseTo(1700);
		// Exactly at the minimum nothing is squeezed.
		expect(elasticTiming({ start: 600, end: 1400 }, 2000, 1200)).toMatchObject({ compressed: false, playedMiddle: 0, protectedSpeed: 1 });
	});

	it('freezes a hold point (start = end) when lengthened', () => {
		const t = elasticTiming({ start: 800, end: 800 }, 1600, 3000);
		expect(t).toMatchObject({ middle: 0, playedMiddle: 1400, middleSpeed: 0 });
		for (const T of [800, 1200, 2199]) expect(elasticInverse(t, T)).toBe(800);
		expect(elasticInverse(t, 3000)).toBe(1600);
	});

	it('says what is wrong with a region', () => {
		expect(elasticRegionProblem({ start: 900, end: 400 }, 2000)).toContain('after the outro starts');
		expect(elasticRegionProblem({ start: 0, end: 2500 }, 2000)).toContain('must start by the end, 2000 ms');
		expect(elasticRegionProblem({ start: -1, end: 10 }, 2000)).toContain('0 ms or later');
		expect(elasticRegionProblem({ start: 0, end: 2000 }, 2000)).toBeNull();
	});

	it('fits a reference resolution into 16:9, 9:16 and 1:1', () => {
		const ref = { width: 1920, height: 1080 };
		expect(referenceLayoutScale(ref, { width: 1920, height: 1080 })).toBe(1);
		expect(referenceLayoutScale(ref, { width: 1080, height: 1920 })).toBeCloseTo(0.5625);
		expect(referenceLayoutScale(ref, { width: 1080, height: 1080 })).toBeCloseTo(0.5625);
		expect(referenceLayoutScale(ref, { width: 3840, height: 2160 })).toBe(2);
		expect(referenceResolutionProblem({ width: 0, height: 10 })).toContain('width');
		expect(referenceResolutionProblem({ width: 10, height: 10, depth: 1 })).toContain('"depth"');
	});
});

const ART: VectorDocument = { width: 400, height: 200, nodes: [{ id: 'box', type: 'path', fill: '#123456', subpaths: [rectSubpath({ x: 10, y: 10, width: 50, height: 50 })] }] };

/** Enter 0–600, hold to 1600 (one shot), exit 1600–2050, hold to 2650. */
const titleScene = (extra: Partial<MotionScene> = {}): MotionScene =>
	createMotionScene(ART, {
		name: 'title',
		shots: [
			{ id: 'in', run: [{ type: 'enter', targets: ['box'], duration: 600 }], hold: 1000 },
			{ id: 'out', run: [{ type: 'exit', targets: ['box'], duration: 450 }], hold: 600 }
		],
		...extra
	});

describe('elastic motion scenes', () => {
	it('retimes the compiled timeline: intro and outro segments keep their times and lengths', () => {
		const authored = compileMotionScene(titleScene());
		expect(authored.duration).toBe(2650);
		const stretched = compileMotionScene(titleScene({ stretch: { start: 600, end: 1600, duration: 5000 } }));
		expect(stretched.duration).toBe(5000);
		const enter = stretched.commands.find((c) => c.type === 'enter')!;
		const exit = stretched.commands.find((c) => c.type === 'exit')!;
		expect([enter.start, enter.end]).toEqual([0, 600]);
		// The outro keeps its distance from the end: 2650 - 1600 = 1050 ms.
		expect(exit.start).toBeCloseTo(5000 - 1050);
		expect(exit.end - exit.start).toBeCloseTo(450);
		expect(stretched.shots.map((s) => [s.id, Math.round(s.start), Math.round(s.end)])).toEqual([['in', 0, 3950], ['out', 3950, 5000]]);
		// The authored timeline is still there, and the scene without a duration plays as authored.
		expect(compileMotionSceneAuthored(titleScene({ stretch: { start: 600, end: 1600, duration: 5000 } })).duration).toBe(2650);
		expect(compileMotionScene(titleScene({ stretch: { start: 600, end: 1600 } })).duration).toBe(2650);
	});

	it('fits elastically by default once a stretch is set, and squeezes below the minimum', () => {
		const scene = titleScene({ stretch: { start: 600, end: 1600 } });
		const fit = fitMotionScene(scene, 4000);
		expect(fit).toMatchObject({ mode: 'elastic', duration: 4000, speeds: {} });
		expect(fit.scene.stretch).toEqual({ start: 600, end: 1600, duration: 4000 });
		expect(fit.scene.shots).toBe(scene.shots);
		// Below 600 + 1050 the intro and outro play faster by the same factor.
		const tight = fitMotionScene(scene, 825);
		expect(tight.elastic).toMatchObject({ compressed: true });
		expect(tight.elastic!.protectedSpeed).toBeCloseTo(2);
		expect(checkMotionScene(tight.scene).map((i) => i.code)).toContain('stretch-compressed');
		// Back to the authored length drops the duration.
		expect(fitMotionScene(fit.scene, 2650).scene.stretch).toEqual({ start: 600, end: 1600 });
		expect(fitMotionSceneEdits(scene, 4000)).toEqual([{ op: 'set_stretch', stretch: { start: 600, end: 1600, duration: 4000 } }]);
	});

	it('refuses speed fits while stretched, keep with elastic fits, and elastic fits without a stretch', () => {
		const scene = titleScene({ stretch: { start: 600, end: 1600 } });
		expect(() => fitMotionScene(scene, 4000, { mode: 'speed' })).toThrow(/mode "elastic", or clear the stretch/);
		expect(() => fitMotionScene(scene, 4000, { keep: ['in'] })).toThrow(/"keep" is for speed fits/);
		expect(() => fitMotionScene(titleScene(), 4000, { mode: 'elastic' })).toThrow(/no elastic stretch/);
		expect(fitMotionScene(titleScene(), 5300).mode).toBe('speed');
	});

	it('validates set_stretch against the authored length, all or nothing', () => {
		const scene = titleScene();
		const bad = applyMotionEdits(scene, [{ op: 'set_stretch', stretch: { start: 600, end: 9000 } }]);
		expect(bad.ok).toBe(false);
		expect(!bad.ok && bad.error).toContain('The scene lasts 2650 ms as authored');
		const backwards = applyMotionEdits(scene, [{ op: 'set_stretch', stretch: { start: 900, end: 400 } }]);
		expect(!backwards.ok && backwards.error).toContain('"stretch" must be');
		const ok = applyMotionEdits(scene, [{ op: 'set_stretch', stretch: { start: 600, end: 1600, duration: 3000 } }]);
		expect(ok.ok && ok.scene.stretch).toEqual({ start: 600, end: 1600, duration: 3000 });
		const cleared = applyMotionEdits(ok.ok ? ok.scene : scene, [{ op: 'set_stretch', stretch: null }]);
		expect(cleared.ok && 'stretch' in cleared.scene).toBe(false);
	});

	it('notes a command across a boundary and errors on a stretch past the end', () => {
		const codes = (s: MotionScene) => checkMotionScene(s).map((i) => i.code);
		expect(codes(titleScene({ stretch: { start: 300, end: 1600 } }))).toContain('stretch-splits-command');
		expect(codes(titleScene({ stretch: { start: 600, end: 1600 } }))).not.toContain('stretch-splits-command');
		expect(codes(titleScene({ stretch: { start: 600, end: 4000 } }))).toContain('stretch-out-of-range');
	});

	it('saves and reloads the stretch, and refuses a malformed one', () => {
		const scene = titleScene({ stretch: { start: 600, end: 1600, duration: 4000 } });
		const controller = new AnimationEditorController({ scene });
		const doc = createAnimationEditorDocument(controller);
		const saved = JSON.parse(JSON.stringify(doc.getDocument()));
		const other = new AnimationEditorController({ scene: titleScene() });
		createAnimationEditorDocument(other).loadDocument(saved, { history: 'reset' });
		expect(other.getScene().stretch).toEqual({ start: 600, end: 1600, duration: 4000 });
		expect(compileMotionScene(other.getScene()).duration).toBe(4000);
		expect(() => parseMotionScene({ ...saved, stretch: { start: 1, end: 0 } })).toThrow(/"stretch" must be/);
		expect(() => parseMotionScene({ ...saved, stretch: { start: 0, end: 10, speed: 2 } })).toThrow(/"stretch" must be/);
	});

	it('scales a scene to another viewport by its artwork size', () => {
		expect(motionLayoutScale(titleScene(), { width: 200, height: 400 })).toBe(0.5);
		expect(motionLayoutScale(titleScene(), { width: 800, height: 400 })).toBe(2);
	});
});

describe('elastic animation tools', () => {
	const tools = () => {
		const controller = new AnimationEditorController({ scene: titleScene() });
		const registry = new ToolRegistry();
		registry.register(createAnimationEditorToolProvider(controller));
		const call = async (name: string, args: Record<string, unknown> = {}) => {
			const r = await registry.callTool(name, args);
			if (r.isError) throw new Error(`${name}: ${JSON.stringify(r.content)}`);
			return r.structuredContent as any;
		};
		const fail = async (name: string, args: Record<string, unknown> = {}) => {
			const r = await registry.callTool(name, args);
			expect(r.isError, `${name} should fail`).toBe(true);
			return JSON.stringify(r.content);
		};
		return { controller, call, fail };
	};

	it('protects an intro and outro, fits elastically, reports the parts and clears, one undo step each', async () => {
		const { controller, call, fail } = tools();
		const set = await call('set_animation_stretch', { intro: 600, outro: 1050 });
		expect(set.stretch).toMatchObject({ start: 600, end: 1600, authoredDuration: 2650, intro: 600, middle: 1000, outro: 1050 });
		const dry = await call('fit_animation', { seconds: 6, dry_run: true });
		expect(dry).toMatchObject({ dry_run: true, mode: 'elastic', duration: 6000 });
		expect(controller.getScene().stretch?.duration).toBeUndefined();
		const fit = await call('fit_animation', { seconds: 6 });
		expect(fit).toMatchObject({ mode: 'elastic', duration: 6000, stretch: { playedIntro: 600, playedOutro: 1050, playedMiddle: 4350 } });
		expect(fit.shots.at(-1)).toMatchObject({ id: 'out', end: 6000 });
		const read = await call('get_animation', { includeElements: false });
		expect(read).toMatchObject({ duration: 6000, stretch: { duration: 6000, playedDuration: 6000 } });
		expect(await fail('fit_animation', { seconds: 6, mode: 'speed' })).toContain('clear the stretch');
		expect(await fail('fit_animation', { seconds: 6, keep: ['in'] })).toContain('\\"keep\\" is for speed fits');
		controller.undo();
		expect(controller.getScene().stretch).toEqual({ start: 600, end: 1600 });
		const cleared = await call('clear_animation_stretch');
		expect(cleared).toMatchObject({ authoredDuration: 2650, duration: 2650 });
		expect(await fail('clear_animation_stretch')).toContain('no stretch to clear');
	});

	it('refuses an intro and outro longer than the scene, and unknown arguments', async () => {
		const { fail } = tools();
		expect(await fail('set_animation_stretch', { intro: 2000, outro: 1000 })).toContain('protect at most 2650 ms');
		expect(await fail('set_animation_stretch', { intro: 100 })).toContain('outro');
		expect(await fail('set_animation_stretch', { intro: 100, outro: 100, speed: 2 })).toContain('speed');
		expect(await fail('fit_animation', { seconds: 3, mode: 'elastic' })).toContain('no elastic stretch');
	});
});

/** A 1920 x 1080 project with a 4 s title fading in over 0–500 and out over 3500–4000. */
const project = (title: Partial<VideoTextClip> = {}): VideoProject => ({
	version: 1,
	width: 1920,
	height: 1080,
	fps: 25,
	assets: [],
	tracks: [
		{
			id: 'v1',
			kind: 'video',
			clips: [{ id: 't1', type: 'text', text: 'Hello', start: 0, duration: 4000, opacity: { keys: [{ t: 0, v: 0 }, { t: 500, v: 1 }, { t: 3500, v: 1 }, { t: 4000, v: 0 }] }, ...title } as VideoTextClip]
		}
	]
});

const clipOf = (p: VideoProject, id = 't1') => p.tracks.flatMap((t) => t.clips).find((c) => c.id === id)!;

describe('elastic video clips', () => {
	it('keeps the intro and outro keys of a stretched title when it is trimmed or extended', () => {
		const controller = new VideoEditorController({ clock: new ManualClock(), project: project({ stretch: { start: 500, end: 3500, length: 4000 } }) });
		expect(controller.apply({ op: 'trim_clip', clip: 't1', edge: 'end', to: 10000 }, 'Extend').ok).toBe(true);
		const shown = videoClipAsPlayed(clipOf(controller.getProject()), controller.getProject());
		expect(shown.opacity).toEqual({ keys: [{ t: 0, v: 0 }, { t: 500, v: 1 }, { t: 9500, v: 1 }, { t: 10000, v: 0 }] });
		expect(videoFrameAt(controller.getProject(), 9750).layers[0].opacity).toBeCloseTo(0.5);
		// A trim of the start refits the template: the keys are not moved with it.
		expect(controller.apply({ op: 'trim_clip', clip: 't1', edge: 'start', to: 2000 }, 'Trim head').ok).toBe(true);
		const after = clipOf(controller.getProject());
		expect(after.opacity).toEqual(project().tracks[0].clips[0].opacity);
		expect(videoFrameAt(controller.getProject(), 2250).layers[0].opacity).toBeCloseTo(0.5);
		expect(checkVideoProject(controller.getProject()).map((i) => i.code)).not.toContain('keyframes-outside-clip');
	});

	it('squeezes intro and outro alike below their sum, and warns', () => {
		const p = project({ duration: 500, stretch: { start: 500, end: 3500, length: 4000 } });
		const shown = videoClipAsPlayed(clipOf(p), p);
		expect(videoValueAt(shown.opacity, 125)).toBeCloseTo(0.5);
		expect(videoValueAt(shown.opacity, 250)).toBeCloseTo(1);
		expect(videoValueAt(shown.opacity, 375)).toBeCloseTo(0.5);
		expect(checkVideoProject(p).find((i) => i.code === 'stretch-compressed')?.message).toContain('both play 2× as fast');
	});

	it('runs a stretched provider effect on its authored time and keys', () => {
		const p: VideoProject = { ...project(), tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'fx', type: 'effect', effect: 'lower-third', start: 0, duration: 6000, values: { reveal: { keys: [{ t: 0, v: 0 }, { t: 400, v: 1 }, { t: 1600, v: 1 }, { t: 2000, v: 0 }] } }, stretch: { start: 400, end: 1600, length: 2000 } }] }] };
		const fx = clipOf(p, "fx");
		expect(videoClipStretchTime(fx, 200)).toBe(200);
		expect(videoClipStretchTime(fx, 5800)).toBe(1800);
		expect(videoClipStretchTime(fx, 3000)).toBeCloseTo(1000);
		const frame = videoFrameAt(p, 5800);
		expect(frame.layers[0].generator).toMatchObject({ time: 1800 });
		expect(frame.layers[0].generator!.values.reveal).toBeCloseTo(0.5);
	});

	it('bakes the stretch into the keys when a stretched clip is split', () => {
		const controller = new VideoEditorController({ clock: new ManualClock(), project: project({ duration: 8000, stretch: { start: 500, end: 3500, length: 4000 } }) });
		expect(controller.apply({ op: 'split_clip', clip: 't1', at: 6000 }, 'Split').ok).toBe(true);
		const [left, right] = controller.getProject().tracks[0].clips;
		expect(left.stretch).toBeUndefined();
		expect(right.stretch).toBeUndefined();
		expect(videoValueAt(right.opacity, 1750)).toBeCloseTo(0.5);
	});

	it('refuses a stretch on a media clip and a stretch that does not fit, when loading', () => {
		const media = { ...project(), assets: [{ id: 'a', kind: 'video', src: 'a.mp4', duration: 9000 }], tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'm', type: 'media', asset: 'a', start: 0, duration: 1000, stretch: { start: 0, end: 0, length: 1000 } }] }] };
		expect(() => parseVideoProject(media)).toThrow(/stretch is not for media clips/);
		expect(() => parseVideoProject(project({ stretch: { start: 900, end: 400, length: 4000 } }))).toThrow(/"start" must be at or before "end"/);
		expect(() => parseVideoProject(project({ stretch: { start: 0, end: 5000, length: 4000 } }))).toThrow(/at most the authored length/);
		expect(() => parseVideoProject(project({ animateIn: { effect: 'fade', at: 100 } as never }))).toThrow(/only for exits/);
		const round = parseVideoProject(JSON.parse(JSON.stringify(project({ stretch: { start: 500, end: 3500, length: 4000 }, reference: { width: 1920, height: 1080 }, animateOut: { effect: 'fade', at: 1000 } }))));
		expect(clipOf(round)).toMatchObject({ stretch: { start: 500, end: 3500, length: 4000 }, reference: { width: 1920, height: 1080 }, animateOut: { effect: 'fade', at: 1000 } });
	});
});

describe('exit-pinned clips', () => {
	it('pins the exit to the out point on every trim, unless timed by hand', () => {
		const controller = new VideoEditorController({ clock: new ManualClock(), project: project({ opacity: undefined, animateIn: { effect: 'fade', duration: 400 }, animateOut: { effect: 'fade', duration: 600 } }) });
		expect(videoClipExitTiming(clipOf(controller.getProject()))).toEqual({ start: 3400, end: 4000, pinned: true });
		controller.apply({ op: 'trim_clip', clip: 't1', edge: 'end', to: 7000 }, 'Extend');
		expect(videoClipExitTiming(clipOf(controller.getProject()))).toEqual({ start: 6400, end: 7000, pinned: true });
		controller.apply({ op: 'update_clip', clip: 't1', set: { animateOut: { effect: 'fade', duration: 600, at: 2000 } } }, 'Time exit');
		controller.apply({ op: 'trim_clip', clip: 't1', edge: 'end', to: 9000 }, 'Extend again');
		expect(videoClipExitTiming(clipOf(controller.getProject()))).toEqual({ start: 2000, end: 2600, pinned: false });
		expect(videoFrameAt(controller.getProject(), 5000).layers).toHaveLength(0);
		// A trim of the start keeps the exit on its moment of the timeline.
		controller.apply({ op: 'trim_clip', clip: 't1', edge: 'start', to: 500 }, 'Trim head');
		expect(clipOf(controller.getProject()).animateOut?.at).toBe(1500);
		// Shorter than the hand-set time: held so it ends by the clip's end, with a note.
		controller.apply({ op: 'trim_clip', clip: 't1', edge: 'end', to: 1800 }, 'Shorten');
		expect(videoClipExitTiming(clipOf(controller.getProject()))).toEqual({ start: 700, end: 1300, pinned: false });
		expect(checkVideoProject(controller.getProject()).map((i) => i.code)).toContain('exit-time-clamped');
	});

	it('moves a hand-set exit with the right part of a split', () => {
		const controller = new VideoEditorController({ clock: new ManualClock(), project: project({ opacity: undefined, animateOut: { effect: 'fade', duration: 300, at: 3000 } }) });
		controller.apply({ op: 'split_clip', clip: 't1', at: 1000 }, 'Split');
		const [left, right] = controller.getProject().tracks[0].clips;
		expect(left.animateOut).toBeUndefined();
		expect(right.animateOut).toEqual({ effect: 'fade', duration: 300, at: 2000 });
	});
});

describe('reference resolutions for titles', () => {
	it('scales a title laid out at 1920 x 1080 into a vertical frame, in previews and exports', () => {
		const p: VideoProject = { ...project({ opacity: undefined, fontSize: 80, margin: 40, reference: { width: 1920, height: 1080 } }), width: 1080, height: 1920 };
		const text = videoFrameAt(p, 1000).layers[0].text!;
		expect(text.fontSize).toBeCloseTo(45);
		expect(text.margin).toBeCloseTo(22.5);
		const square = { ...p, width: 1080, height: 1080 };
		expect(videoFrameAt(square, 1000).layers[0].text!.fontSize).toBeCloseTo(45);
		expect(videoFrameAt({ ...p, width: 1920, height: 1080 }, 1000).layers[0].text!.fontSize).toBe(80);
	});
});

describe('elastic video tools', () => {
	const tools = (p: VideoProject = project()) => {
		const controller = new VideoEditorController({ clock: new ManualClock(), project: p });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller));
		const call = async (name: string, args: Record<string, unknown> = {}) => {
			const r = await registry.callTool(name, args);
			if (r.isError) throw new Error(`${name}: ${JSON.stringify(r.content)}`);
			return r.structuredContent as any;
		};
		const fail = async (name: string, args: Record<string, unknown> = {}) => {
			const r = await registry.callTool(name, args);
			expect(r.isError, `${name} should fail`).toBe(true);
			return JSON.stringify(r.content);
		};
		return { controller, call, fail };
	};

	it('sets and clears a stretch, returning the parts as played, one undo step each', async () => {
		const { controller, call, fail } = tools();
		const set = await call('set_video_clip_stretch', { clip: 't1', intro: '0.5s', outro: 500 });
		expect(set.clip).toMatchObject({ stretch: { start: 500, end: 3500, length: 4000 }, elastic: { intro: 500, middle: 3000, outro: 500, playedMiddle: 3000 } });
		const trimmed = await call('trim_video_clip', { clip: 't1', edge: 'end', to: 8000 });
		expect(trimmed.clip.elastic).toMatchObject({ playedIntro: 500, playedMiddle: 7000, playedOutro: 500 });
		const read = await call('get_video_project');
		expect(read.tracks[0].clips[0].elastic).toMatchObject({ playedMiddle: 7000 });
		// Clearing writes the keys as they play now.
		const cleared = await call('clear_video_clip_stretch', { clip: 't1' });
		expect(cleared.clip.stretch).toBeUndefined();
		expect(cleared.clip.opacity.keys.map((k: { t: number }) => k.t)).toEqual([0, 500, 7500, 8000]);
		controller.undo();
		expect(clipOf(controller.getProject()).stretch).toEqual({ start: 500, end: 3500, length: 4000 });
		expect(await fail('clear_video_clip_stretch', { clip: 't1-nope' })).toContain('There is no clip');
	});

	it('refuses stretches that cannot work, saying why', async () => {
		const p: VideoProject = { ...project(), assets: [{ id: 'a', kind: 'video', src: 'a.mp4', duration: 9000 }], tracks: [...project().tracks, { id: 'v2', kind: 'video', clips: [{ id: 'm', type: 'media', asset: 'a', start: 0, duration: 1000 }] }] };
		const { fail } = tools(p);
		expect(await fail('set_video_clip_stretch', { clip: 'm', intro: 100, outro: 100 })).toContain('Retime media with speed or a speed ramp');
		expect(await fail('set_video_clip_stretch', { clip: 't1', intro: 3000, outro: 2000 })).toContain('protect at most 4000 ms');
		expect(await fail('set_video_clip_stretch', { clip: 't1', intro: 100 })).toContain('outro');
		expect(await fail('clear_video_clip_stretch', { clip: 't1' })).toContain('has no stretch');
	});

	it('times an exit by hand and pins it again', async () => {
		const { call, fail } = tools(project({ opacity: undefined }));
		expect(await fail('set_video_clip_exit_time', { clip: 't1', at: 1000 })).toContain('has no exit animation');
		await call('update_video_clip', { clip: 't1', set: { animateOut: { effect: 'rise', duration: 400 } } });
		const timed = await call('set_video_clip_exit_time', { clip: 't1', at: 2000 });
		expect(timed.clip.exit).toEqual({ start: 2000, end: 2400, pinned: false });
		const extended = await call('trim_video_clip', { clip: 't1', edge: 'end', to: 6000 });
		expect(extended.clip.exit).toEqual({ start: 2000, end: 2400, pinned: false });
		expect(await fail('set_video_clip_exit_time', { clip: 't1', at: 6000 })).toContain('must start before 6000 ms');
		const pinned = await call('clear_video_clip_exit_time', { clip: 't1' });
		expect(pinned.clip.exit).toEqual({ start: 5600, end: 6000, pinned: true });
		expect(await fail('clear_video_clip_exit_time', { clip: 't1' })).toContain('already pinned');
	});

	it('sets and removes a title reference through update_video_clip', async () => {
		const { call, fail } = tools({ ...project(), width: 1080, height: 1920 });
		const set = await call('update_video_clip', { clip: 't1', set: { reference: { width: 1920, height: 1080 } } });
		expect(set.clip.layoutScale).toBeCloseTo(0.5625);
		expect(await fail('update_video_clip', { clip: 't1', set: { reference: { width: 1920 } } })).toContain('height');
		const removed = await call('update_video_clip', { clip: 't1', remove: ['reference'] });
		expect(removed.clip.reference).toBeUndefined();
	});
});
