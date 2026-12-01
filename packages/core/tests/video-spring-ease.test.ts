import { describe, expect, it } from 'vitest';
import { ManualClock } from '../src/animation/clock';
import { evaluateEasing } from '../src/animation/easing';
import { ToolRegistry } from '../src/tools';
import {
	checkVideoTimeRemap,
	parseVideoProject,
	createVideoEditorToolProvider,
	splitVideoAnimatable,
	VideoEditorController,
	videoEaseProgress,
	videoEaseToAnimationEasing,
	videoKeyframeBreakpoints,
	videoKeyframeFfmpegExpr,
	videoValueAt,
	type VideoEase,
	type VideoKeyframes
} from '../src/video-editor';

const springKeys = (ease: VideoEase, t1 = 1000): VideoKeyframes => ({ keys: [{ t: 0, v: 0, ease }, { t: t1, v: 100 }] });

describe('spring eases on video keyframes (#551)', () => {
	it('start at the key, settle exactly on the next, and keep their shape whatever the gap', () => {
		for (const spring of ['gentle', 'quick', 'bouncy', 'slow', { stiffness: 200, damping: 12, mass: 2 }] as const) {
			const ease: VideoEase = { spring };
			expect(videoEaseProgress(ease, 0)).toBe(0);
			expect(videoEaseProgress(ease, 1)).toBe(1);
			expect(videoEaseProgress(ease, 0.999)).toBeCloseTo(1, 2);
			for (const u of [0.1, 0.3, 0.6]) expect(videoValueAt(springKeys(ease, 400), 400 * u)).toBeCloseTo(videoValueAt(springKeys(ease, 4000), 4000 * u), 9);
		}
		// A bouncy spring overshoots the next value; a gentle one moves fast early, like an ease-out.
		const bouncy = Array.from({ length: 99 }, (_, i) => videoEaseProgress({ spring: 'bouncy' }, (i + 1) / 100));
		expect(Math.max(...bouncy)).toBeGreaterThan(1.05);
		expect(videoEaseProgress({ spring: 'gentle' }, 0.3)).toBeGreaterThan(0.5);
	});

	it('splits into two halves that play the same curve', () => {
		for (const spring of ['gentle', 'bouncy'] as const) {
			const prop: VideoKeyframes = { keys: [{ t: 0, v: 10, ease: { spring } }, { t: 800, v: 90 }] };
			for (const at of [120, 400, 680]) {
				const [left, right] = splitVideoAnimatable(prop, at);
				for (let t = 0; t <= 800; t += 20) {
					const half = t <= at ? videoValueAt(left, t) : videoValueAt(right, t - at);
					expect(half, `${spring} split at ${at}, t=${t}`).toBeCloseTo(videoValueAt(prop, t), 6);
				}
				// Splitting a half again stays exact.
				const [l2] = splitVideoAnimatable(right, (800 - at) / 2);
				expect(videoValueAt(l2, (800 - at) / 4)).toBeCloseTo(videoValueAt(prop, at + (800 - at) / 4), 6);
			}
		}
	});

	it('is sampled for the ffmpeg export, every breakpoint on the curve', () => {
		const prop = springKeys({ spring: 'bouncy' });
		const { points } = videoKeyframeBreakpoints(prop, 80);
		expect(points.length).toBeGreaterThan(10);
		for (const [t, v] of points) expect(v).toBeCloseTo(videoValueAt(prop, t), 9);
		expect(videoKeyframeFfmpegExpr(prop, '(t*1000)', 0, 80).match(/if\(lt/g)!.length).toBeGreaterThan(10);
	});

	it('becomes a time-scaled animation spring for effect authoring', () => {
		for (const duration of [300, 1200]) {
			const anim = videoEaseToAnimationEasing({ spring: 'quick' }, duration);
			for (const u of [0.1, 0.25, 0.5, 0.75]) expect(evaluateEasing(anim, u, duration)).toBeCloseTo(videoEaseProgress({ spring: 'quick' }, u), 2);
		}
		expect(videoEaseToAnimationEasing({ spring: 'quick', span: [0.2, 1] }, 500)).toBe('linear');
	});

	it('refuses a bouncy spring on a speed ramp, which would play backwards', () => {
		expect(() => checkVideoTimeRemap({ keys: [{ t: 0, v: 0, ease: { spring: 'bouncy' } }, { t: 1000, v: 1000 }] })).toThrow(/overshoots, which would play backwards/);
		expect(() => checkVideoTimeRemap({ keys: [{ t: 0, v: 0, ease: { spring: 'slow' } }, { t: 1000, v: 1000 }] })).not.toThrow();
	});

	it('set_video_keyframes takes springs and refuses bad ones with what to fix', async () => {
		const controller = new VideoEditorController({ clock: new ManualClock() });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { namespace: '' }));
		const call = (name: string, args: Record<string, unknown>) => registry.callTool(name, args);
		await call('add_video_clip', { track: 'v1', clip: { type: 'color', color: '#123456', duration: 2000 } });
		const ok = await call('set_video_keyframes', { clip: 'c1', property: 'scale', keys: [{ t: 0, v: 1, ease: { spring: 'bouncy' } }, { t: 600, v: 1.5, ease: { spring: { stiffness: 250, damping: 18 } } }, { t: 1200, v: 1 }] });
		expect(ok.isError, JSON.stringify(ok.content)).toBeFalsy();
		expect((ok.structuredContent as any).keys).toEqual([{ t: 0, v: 1, ease: { spring: 'bouncy' } }, { t: 600, v: 1.5, ease: { spring: { stiffness: 250, damping: 18 } } }, { t: 1200, v: 1 }]);
		const clip = controller.getProject().tracks[0].clips[0];
		expect(videoValueAt((clip as any).transform.scale, 300)).toBeGreaterThan(1.25);

		const text = async (args: Record<string, unknown>) => {
			const r = await call('set_video_keyframes', { clip: 'c1', property: 'opacity', ...args });
			expect(r.isError).toBe(true);
			return (r.content[0] as any).text as string;
		};
		// The schema refuses bad springs at the key's ease before anything changes...
		for (const ease of [{ spring: 'wobbly' }, { spring: { stiffness: 100, damping: 10, mass: 0 } }, { spring: { stiffness: 100 } }, { spring: 'gentle', bounce: 1 }]) {
			expect(await text({ keys: [{ t: 0, v: 0, ease }, { t: 100, v: 1 }] })).toMatch(/\/keys\/0\/ease: Does not match any allowed shape/);
		}
		expect(videoValueAt((controller.getProject().tracks[0].clips[0] as any).opacity, 50, 1)).toBe(1);
	});

	it('documents with bad springs are refused naming the field', () => {
		const project = (ease: unknown) => ({ version: 1, width: 64, height: 36, fps: 25, assets: [], tracks: [{ id: 'v1', kind: 'video', clips: [{ type: 'color', id: 'c', color: '#000', start: 0, duration: 400, opacity: { keys: [{ t: 0, v: 0, ease }, { t: 100, v: 1 }] } }] }] });
		const err = (ease: unknown) => {
			try {
				parseVideoProject(project(ease));
			} catch (e) {
				return (e as Error).message;
			}
			return '';
		};
		expect(err({ spring: 'wobbly' })).toMatch(/opacity\.keys\[0\]\.ease\.spring must be one of "gentle", "quick", "bouncy", "slow"/);
		expect(err({ spring: { stiffness: 100, damping: 10, mass: 0 } })).toMatch(/ease\.spring\.mass must be a number above 0/);
		expect(err({ spring: { stiffness: 100 } })).toMatch(/ease\.spring\.damping must be a number above 0/);
		expect(err({ spring: { stiffness: 1, damping: 1, bounce: 2 } })).toMatch(/unknown field "bounce"/);
		expect(err({ spring: 'gentle', span: [0.5, 0.2] })).toMatch(/ease\.span must be \[from, to\] with 0 <= from < to <= 1/);
		expect(err({ spring: 'gentle', bounce: 1 })).toMatch(/must be a name, four numbers or \{ spring \}/);
		expect(err({ spring: 'gentle', span: [0.25, 1] })).toBe('');
	});
});
