// Screen and camera layouts (#556): parsing, the pure resolver (slots, transitions, the shrink while zoomed, zooms inside a slot), the canvas, SVG and ffmpeg renderers (with a real render when ffmpeg is installed), checks, edits and the tools.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import {
	applyVideoEdits,
	checkVideoProject,
	createVideoEditorToolProvider,
	drawVideoFrame,
	parseVideoProject,
	toVideoFfmpeg,
	videoEaseProgress,
	videoFrameAt,
	videoFrameToSvg,
	videoLayoutAt,
	videoLayoutQuickSpec,
	videoLayoutSegments,
	videoLayoutShrinkFactor,
	videoMaskContains,
	videoMaskSvgPath,
	videoSetLayoutRangeEdit,
	VideoEditorController,
	type VideoLayoutRange,
	type VideoProject
} from '../src/video-editor';

const SCREEN = { id: 'screen', kind: 'video', src: 'screen.mp4', duration: 20000, width: 1920, height: 1080, hasAudio: false, events: { down: [{ t: 2000, x: 100, y: 100, button: 0 }] } };
const CAMERA = { id: 'cam', kind: 'video', src: 'cam.mp4', duration: 20000, width: 1280, height: 720 };

/** A 1920 × 1080 project: the camera track above the screen track, both 10 s. */
function project(layouts: unknown[] = [], screenClip: Record<string, unknown> = {}): VideoProject {
	return parseVideoProject({
		version: 1,
		width: 1920,
		height: 1080,
		fps: 30,
		assets: [SCREEN, CAMERA],
		tracks: [
			{ id: 'camera', kind: 'video', clips: [{ id: 'face', type: 'media', asset: 'cam', start: 0, duration: 10000 }] },
			{ id: 'scr', kind: 'video', clips: [{ id: 'rec', type: 'media', asset: 'screen', start: 0, duration: 10000, ...screenClip }] }
		],
		layouts
	});
}
const range = (r: Partial<VideoLayoutRange> & Pick<VideoLayoutRange, 'id' | 'start' | 'end' | 'type'>) => ({ screen: 'scr', camera: 'camera', ...r });
const layer = (p: VideoProject, time: number, clip: string) => videoFrameAt(p, time).layers.find((l) => l.clip === clip);
const r2 = (v: number) => Math.round(v * 100) / 100;
const rect2 = (r: { x: number; y: number; width: number; height: number }) => ({ x: r2(r.x), y: r2(r.y), width: r2(r.width), height: r2(r.height) });

describe('parsing layouts', () => {
	it('reads ranges sorted, with their options', () => {
		const p = project([range({ id: 'b', start: 4000, end: 8000, type: 'split', split: { ratio: 0.6 } }), range({ id: 'a', start: 0, end: 4000, type: 'camera-overlay', overlay: { anchor: 'top-left', shape: 'rounded', radius: 0.3 }, transition: { duration: 500, ease: { spring: 'quick' } } })]);
		expect(p.layouts!.map((r) => r.id)).toEqual(['a', 'b']);
		expect(p.layouts![0]).toMatchObject({ overlay: { anchor: 'top-left', shape: 'rounded', radius: 0.3 }, transition: { duration: 500, ease: { spring: 'quick' } } });
	});

	it('names the bad field', () => {
		const bad = (r: Record<string, unknown>, message: RegExp) => expect(() => project([r])).toThrow(message);
		bad(range({ id: 'a', start: 0, end: 1000, type: 'pip' as never }), /^layouts\[0\]\.type must be one of "screen-only"/);
		bad(range({ id: 'a', start: 1000, end: 500, type: 'split' }), /^layouts\[0\]\.end must be after the start/);
		bad({ ...range({ id: 'a', start: 0, end: 1000, type: 'split' }), camera: 'scr' }, /^layouts\[0\]\.camera names "scr", the same as the screen/);
		bad(range({ id: 'a', start: 0, end: 1000, type: 'split', split: { ratio: 0.95 } }), /^layouts\[0\]\.split\.ratio must be at most 0\.8/);
		bad(range({ id: 'a', start: 0, end: 1000, type: 'camera-overlay', overlay: { corner: 'top' } as never }), /^layouts\[0\]\.overlay\.corner is not a field here; use anchor, margin/);
		bad(range({ id: 'a', start: 0, end: 1000, type: 'camera-overlay', overlay: { size: 0 } }), /^layouts\[0\]\.overlay\.size must be at least 0\.05/);
		bad(range({ id: 'a', start: 0, end: 1000, type: 'split', transition: { duration: 0 } }), /^layouts\[0\]\.transition\.duration must be greater than 0/);
		bad(range({ id: 'a', start: 0, end: 1000, type: 'split', transition: { duration: 300, ease: 'bounce' as never } }), /^layouts\[0\]\.transition\.ease must be one of/);
		expect(() => project([range({ id: 'a', start: 0, end: 3000, type: 'split' }), range({ id: 'b', start: 2000, end: 5000, type: 'split' })])).toThrow(/^layouts\[1\] \("b", 2000-5000 ms\) overlaps "a" \(0-3000 ms\)/);
		expect(() => project([range({ id: 'a', start: 0, end: 3000, type: 'split' }), range({ id: 'a', start: 3000, end: 5000, type: 'split' })])).toThrow(/^layouts\[1\]\.id repeats "a"/);
	});
});

describe('resolving layouts', () => {
	it('leaves clips alone outside every range and for clips it does not bind', () => {
		const p = project([range({ id: 'a', start: 2000, end: 4000, type: 'split' })]);
		expect(videoLayoutAt(p, 1000)).toBeNull();
		expect(layer(p, 1000, 'face')!.layout).toBeUndefined();
		expect(layer(p, 1000, 'face')!.rect).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
	});

	it('screen-only hides the camera and leaves the screen as placed', () => {
		const p = project([range({ id: 'a', start: 0, end: 10000, type: 'screen-only' })]);
		const f = videoFrameAt(p, 1000);
		expect(f.layers.map((l) => l.clip)).toEqual(['rec']);
		expect(f.layers[0].rect).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
		expect(f.layers[0].mask).toBeUndefined();
	});

	it('camera-full covers the frame with the camera and hides the screen', () => {
		const p = project([range({ id: 'a', start: 0, end: 10000, type: 'camera-full' })]);
		const f = videoFrameAt(p, 1000);
		expect(f.layers.map((l) => l.clip)).toEqual(['face']);
	});

	it('camera-overlay puts the camera in a circle in the corner, covering it', () => {
		const p = project([range({ id: 'a', start: 0, end: 10000, type: 'camera-overlay' })]);
		const face = layer(p, 1000, 'face')!;
		// 0.28 of 1080 = 302.4 px, 40 px from the bottom right; the 16:9 picture covers it.
		expect(rect2(face.rect)).toEqual({ x: 1460, y: 737.6, width: 537.6, height: 302.4 });
		expect(face.layout).toEqual({ range: 'a', role: 'camera' });
		const m = face.mask!;
		// A circle: its centre and edge midpoints are in, the slot's corner is out.
		expect(videoMaskContains(m, 1728.8, 888.8)).toBe(true);
		expect(videoMaskContains(m, 1578, 888.8)).toBe(true);
		expect(videoMaskContains(m, 1580, 740)).toBe(false);
		expect(videoMaskContains(m, 1500, 888.8)).toBe(false);
		// The screen fills the frame under it, untouched.
		expect(layer(p, 1000, 'rec')!.rect).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
		expect(layer(p, 1000, 'rec')!.mask).toBeUndefined();
	});

	it('places a rounded bubble at an anchor with the camera aspect by default', () => {
		const p = project([range({ id: 'a', start: 0, end: 10000, type: 'camera-overlay', overlay: { anchor: 'top', shape: 'rounded', radius: 0.5, size: 0.25, margin: 20 } })]);
		const face = layer(p, 1000, 'face')!;
		// 270 high, 480 wide (16:9 like the camera), centred along the top, 20 px down.
		expect(rect2(face.rect)).toEqual({ x: 720, y: 20, width: 480, height: 270 });
		expect(videoMaskContains(face.mask!, 721, 21)).toBe(false);
		expect(videoMaskContains(face.mask!, 960, 21)).toBe(true);
	});

	it('splits side by side in a wide frame and stacked in a tall one, the screen contained and the camera covering', () => {
		const p = project([range({ id: 'a', start: 0, end: 10000, type: 'split' })]);
		expect(rect2(layer(p, 1000, 'rec')!.rect)).toEqual({ x: 0, y: 270, width: 960, height: 540 });
		const face = layer(p, 1000, 'face')!;
		expect(rect2(face.rect)).toEqual({ x: 480, y: 0, width: 1920, height: 1080 });
		expect(videoMaskContains(face.mask!, 961, 500)).toBe(true);
		expect(videoMaskContains(face.mask!, 959, 500)).toBe(false);
		const flipped = project([range({ id: 'a', start: 0, end: 10000, type: 'split', split: { flip: true, ratio: 0.6 } })]);
		expect(rect2(layer(flipped, 1000, "rec")!.rect)).toEqual({ x: 768, y: 216, width: 1152, height: 648 });
		const tall = parseVideoProject({ ...project([range({ id: 'a', start: 0, end: 10000, type: 'split' })]), width: 1080, height: 1920 });
		// Stacked: the screen in the top half (1080 × 960), contained; the camera below.
		expect(rect2(layer(tall, 1000, 'rec')!.rect)).toEqual({ x: 0, y: 176.25, width: 1080, height: 607.5 });
		expect(videoMaskContains(layer(tall, 1000, 'face')!.mask!, 540, 1000)).toBe(true);
		expect(videoMaskContains(layer(tall, 1000, 'face')!.mask!, 540, 900)).toBe(false);
	});

	it('binds one clip instead of a track, the clip binding winning', () => {
		const p = project([{ id: 'a', start: 0, end: 10000, type: 'camera-overlay', screen: 'scr', camera: 'face' }]);
		expect(layer(p, 1000, 'face')!.layout?.role).toBe('camera');
	});

	it('keeps the screen clip\'s own zoom inside its slot', () => {
		// Keys from an auto-zoom: 2× about the centre at 2 s.
		const zoom = { scale: { keys: [{ t: 0, v: 1 }, { t: 2000, v: 2 }] }, x: { keys: [{ t: 0, v: 0 }, { t: 2000, v: 200 }] } };
		const p = project([range({ id: 'a', start: 0, end: 10000, type: 'split' })], { transform: zoom });
		const rec = layer(p, 2000, 'rec')!;
		// As placed: 3840 × 2160 centred 200 px right; mapped into the left half at half size.
		expect(rect2(rec.rect)).toEqual({ x: -380, y: 0, width: 1920, height: 1080 });
		// Cut to the slot, so the zoom never spills over the camera.
		expect(videoMaskContains(rec.mask!, 959, 540)).toBe(true);
		expect(videoMaskContains(rec.mask!, 961, 540)).toBe(false);
	});

	it('eases between ranges with a spring, centred on the boundary', () => {
		const p = project([range({ id: 'a', start: 0, end: 4000, type: 'screen-only' }), range({ id: 'b', start: 4000, end: 10000, type: 'camera-overlay', transition: { duration: 1000 } })]);
		const settled = layer(p, 5000, 'face')!;
		// Before the window the camera is hidden; half-way through it fades in at the bubble.
		expect(layer(p, 3400, 'face')).toBeUndefined();
		const m = videoLayoutAt(p, 4000)!;
		expect(m.range.id).toBe('b');
		expect(m.from!.id).toBe('a');
		expect(m.progress).toBeCloseTo(0.5);
		const eased = videoEaseProgress({ spring: 'gentle' }, 0.5);
		expect(m.eased).toBeCloseTo(eased);
		const mid = layer(p, 4000, 'face')!;
		expect(mid.opacity).toBeCloseTo(Math.min(1, eased));
		expect(rect2(mid.rect)).toEqual(rect2(settled.rect));
		expect(mid.layout).toEqual({ range: 'b', role: 'camera', transition: 0.5 });
		// Overlay to split: the bubble grows into the right half and the screen shrinks into the left.
		const q = project([range({ id: 'a', start: 0, end: 4000, type: 'camera-overlay' }), range({ id: 'b', start: 4000, end: 10000, type: 'split', transition: { duration: 1000, ease: 'linear' } })]);
		const half = layer(q, 4000, 'rec')!;
		expect(rect2(half.rect)).toEqual({ x: 0, y: 135, width: 1440, height: 810 });
		const face = layer(q, 4000, 'face')!;
		const a = layer(q, 3000, 'face')!.rect;
		const b = layer(q, 6000, 'face')!.rect;
		expect(rect2(face.rect)).toEqual(rect2({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, width: (a.width + b.width) / 2, height: (a.height + b.height) / 2 }));
		expect(face.opacity).toBe(1);
	});

	it('moves in from the tracks as placed after a gap, within the room there is', () => {
		const p = project([range({ id: 'a', start: 3000, end: 10000, type: 'camera-overlay', transition: { duration: 4000, ease: 'linear' } })]);
		// Half of 4000 is 2000 either side, clamped to the 3000 before and the range: from 1000 to 5000.
		const m = videoLayoutAt(p, 1000)!;
		expect(m.from).toBeNull();
		expect(m.progress).toBe(0);
		expect(layer(p, 999, 'face')!.layout).toBeUndefined();
		const start = layer(p, 1000, 'face')!;
		expect(rect2(start.rect)).toEqual({ x: 0, y: 0, width: 1920, height: 1080 });
		expect(layer(p, 3000, 'face')!.rect.width).toBeCloseTo((1920 + 537.6) / 2);
	});

	it('shrinks the bubble towards its anchor while the screen is zoomed in', () => {
		expect(videoLayoutShrinkFactor({ shrinkWhenZoomed: true, shrinkTo: 0.5 }, 1)).toBe(1);
		expect(videoLayoutShrinkFactor({ shrinkWhenZoomed: true, shrinkTo: 0.5 }, 1.5)).toBe(0.75);
		expect(videoLayoutShrinkFactor({ shrinkWhenZoomed: true, shrinkTo: 0.5 }, 3)).toBe(0.5);
		expect(videoLayoutShrinkFactor({ shrinkWhenZoomed: false, shrinkTo: 0.5 }, 3)).toBe(1);
		const zoom = { scale: { keys: [{ t: 1000, v: 1 }, { t: 2000, v: 2 }] } };
		const p = project([range({ id: 'a', start: 0, end: 10000, type: 'camera-overlay', overlay: { shrinkWhenZoomed: true, shrinkTo: 0.5 } })], { transform: zoom });
		const full = layer(p, 500, 'face')!;
		const small = layer(p, 2500, 'face')!;
		expect(small.rect.width).toBeCloseTo(full.rect.width / 2);
		// The bubble's bottom-right corner (the anchor) stays put.
		const corner = (l: typeof full) => [r2(Math.max(...l.mask!.points.map((q) => q[0]))), r2(Math.max(...l.mask!.points.map((q) => q[1])))];
		expect(corner(small)).toEqual(corner(full));
		expect(corner(full)).toEqual([1880, 1040]);
		const settled = videoLayoutAt(p, 2500, { settled: true })!.place('camera', 'face', { x: 0, y: 0, width: 1920, height: 1080 })!;
		expect(settled.window.width).toBeCloseTo(302.4);
	});

	it('cuts a clip into steady stretches for the export', () => {
		const p = project([range({ id: 'a', start: 0, end: 3000, type: 'camera-overlay' }), range({ id: 'b', start: 3000, end: 6000, type: 'screen-only', transition: { duration: 800 } }), range({ id: 'c', start: 6000, end: 8000, type: 'camera-overlay' })]);
		const segs = videoLayoutSegments(p, 'camera', 'face', { x: 0, y: 0, width: 1920, height: 1080 }, 0, 10000);
		expect(segs.map((s) => [s.from, s.to, s.placement === 'hidden' ? 'hidden' : s.placement ? 'laid' : 'natural'])).toEqual([
			[0, 3000, 'laid'],
			[3000, 6000, 'hidden'],
			[6000, 8000, 'laid'],
			[8000, 10000, 'natural']
		]);
	});
});

/** A fake 2D context recording calls (numbers to a hundredth). */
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

describe('rendering layouts', () => {
	const bubble = () => project([range({ id: 'a', start: 0, end: 10000, type: 'camera-overlay' })]);

	it('cuts the same outline on the canvas and in SVG', () => {
		const frame = videoFrameAt(bubble(), 1000);
		const face = frame.layers.find((l) => l.clip === 'face')!;
		const svg = videoFrameToSvg(frame, { imageFor: () => 'f.png' });
		expect(svg).toContain(`d="${videoMaskSvgPath(face.mask!)}"`);
		const main = recorder();
		const scratch = recorder();
		drawVideoFrame(main.ctx, frame, () => ({}) as CanvasImageSource, 1, { scratch: () => ({ canvas: {} as CanvasImageSource, ctx: scratch.ctx }) });
		for (const [i, [x, y]] of face.mask!.points.entries()) expect(scratch.calls).toContain(`${i ? 'lineTo' : 'moveTo'}(${r2(x)},${r2(y)})`);
		expect(scratch.calls).toContain('globalCompositeOperation=destination-in');
		expect(scratch.calls).toContain('drawImage(object,1460,737.6,537.6,302.4)');
	});

	it('exports each steady stretch with crop, scale, a round alpha and an overlay, noting what it leaves out', () => {
		const ff = toVideoFfmpeg(project([range({ id: 'a', start: 0, end: 4000, type: 'screen-only' }), range({ id: 'b', start: 4000, end: 10000, type: 'camera-overlay', overlay: { shrinkWhenZoomed: true }, transition: { duration: 600 } })]));
		const g = ff.filterComplex;
		// The camera on its own transparent frame, then only from 4 s: its covered part cropped, scaled into the bubble and cut round.
		expect(g).toContain("[lt");
		expect(g).toMatch(/crop=1080:1080:420:0,scale=302:302,format=yuva420p,geq=lum='lum\(X,Y\)':cb='cb\(X,Y\)':cr='cr\(X,Y\)':a='alpha\(X,Y\)\*between\(X,/);
		expect(g).toMatch(/overlay=x=1578:y=738:eof_action=pass:enable='gte\(t,4\)\*lt\(t,10\)'/);
		expect(ff.notes.join(' ')).toMatch(/Layout transitions are cut at the start of each range/);
		expect(ff.notes.join(' ')).toMatch(/shrinkWhenZoomed/);
		// Without layouts the export is as before.
		expect(toVideoFfmpeg(project()).filterComplex).not.toContain('[lt');
	});

	it('renders through ffmpeg: the camera in a circle in the corner, the screen around it', () => {
		let ffmpeg = true;
		try {
			execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
		} catch {
			ffmpeg = false;
		}
		if (!ffmpeg) return;
		const dir = mkdtempSync(join(tmpdir(), 'vl-'));
		// A dark grey "screen" and a white "camera", 160 × 90, 1 s.
		const make = (name: string, lum: number) => {
			const file = join(dir, name);
			execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', `nullsrc=s=160x90:r=10:d=1`, '-vf', `geq=lum=${lum}:cb=128:cr=128,format=yuv420p`, '-c:v', 'libx264', '-qp', '0', file], { stdio: 'ignore' });
			return file;
		};
		const screen = make('screen.mp4', 60);
		const camera = make('camera.mp4', 235);
		const render = (layouts: unknown[]) => {
			const p = parseVideoProject({
				version: 1,
				width: 160,
				height: 90,
				fps: 10,
				assets: [
					{ id: 's', kind: 'video', src: screen, duration: 1000, width: 160, height: 90, hasAudio: false },
					{ id: 'c', kind: 'video', src: camera, duration: 1000, width: 160, height: 90, hasAudio: false }
				],
				tracks: [
					{ id: 'cam', kind: 'video', clips: [{ id: 'face', type: 'media', asset: 'c', start: 0, duration: 1000 }] },
					{ id: 'scr', kind: 'video', clips: [{ id: 'rec', type: 'media', asset: 's', start: 0, duration: 1000 }] }
				],
				layouts
			});
			const cmd = toVideoFfmpeg(p, { output: join(dir, 'o.mp4') });
			const raw = join(dir, 'f.gray');
			const graphArgs = cmd.args.slice(0, cmd.args.indexOf('-map'));
			execFileSync('ffmpeg', ['-y', ...graphArgs.slice(1), '-map', '[vout]', '-ss', '0.5', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', raw], { stdio: 'ignore' });
			const px = readFileSync(raw);
			return (x: number, y: number) => px[y * 160 + x];
		};
		// A 40 px circle 8 px from the bottom right: x 112-152, y 42-82, centred at (132, 62).
		const at = render([{ id: 'a', start: 0, end: 1000, type: 'camera-overlay', screen: 'scr', camera: 'cam', overlay: { size: 40 / 90, margin: 8 } }]);
		expect(at(132, 62)).toBeGreaterThan(200);
		expect(at(20, 20)).toBeLessThan(90);
		// The bubble's square corner is outside the circle: the screen shows there.
		expect(at(114, 44)).toBeLessThan(90);
		const split = render([{ id: 'a', start: 0, end: 1000, type: 'split', screen: 'scr', camera: 'cam' }]);
		expect(split(120, 45)).toBeGreaterThan(200);
		expect(split(40, 45)).toBeLessThan(90);
	});
});

describe('layout checks and edits', () => {
	it('warns when the camera track is below the screen for a bubble, and when a binding is gone', () => {
		const p = project([range({ id: 'a', start: 0, end: 10000, type: 'camera-overlay' })]);
		expect(checkVideoProject(p).filter((i) => i.code.startsWith('layout'))).toEqual([]);
		const under = applyVideoEdits(p, { op: 'move_track', track: 'camera', to: 1 });
		if (!under.ok) throw new Error(under.error);
		expect(under.issues.find((i) => i.code === 'layout-camera-under-screen')).toMatchObject({ severity: 'warning', layout: 'a', track: 'camera' });
		const gone = applyVideoEdits(p, { op: 'remove_track', track: 'camera' });
		if (!gone.ok) throw new Error(gone.error);
		expect(gone.issues.find((i) => i.code === 'layout-unknown-binding')?.message).toMatch(/Layout range "a" cannot place its camera/);
	});

	it('sets and removes ranges as edits, refusing overlaps and bad bindings', () => {
		const p = project([range({ id: 'a', start: 0, end: 4000, type: 'split' })]);
		const add = applyVideoEdits(p, { op: 'set_layout_range', range: range({ id: 'b', start: 4000, end: 8000, type: 'camera-full' }) });
		expect(add.ok && add.project.layouts!.map((r) => r.id)).toEqual(['a', 'b']);
		const overlap = applyVideoEdits(p, { op: 'set_layout_range', range: range({ id: 'b', start: 3000, end: 8000, type: 'camera-full' }) });
		expect(!overlap.ok && overlap.error).toMatch(/overlaps "a" \(split, 0\.00 s-4\.00 s\); ranges cannot overlap: it could start at 4\.00 s/);
		const audio = applyVideoEdits({ ...p, tracks: [...p.tracks, { id: 'a1', kind: 'audio', clips: [] }] }, { op: 'set_layout_range', range: { ...range({ id: 'b', start: 4000, end: 8000, type: 'split' }), camera: 'a1' } });
		expect(!audio.ok && audio.error).toMatch(/Track "a1" is an audio track; bind the camera to a video track/);
		const removed = applyVideoEdits(p, { op: 'remove_layout_range', range: 'a' });
		expect(removed.ok && removed.project.layouts).toBeUndefined();
		const unknown = applyVideoEdits(p, { op: 'remove_layout_range', range: 'z' });
		expect(unknown.ok).toBe(false);
	});

	it('merges a patch into a range and builds quick presets at the playhead', () => {
		const p = project([range({ id: 'a', start: 0, end: 4000, type: 'camera-overlay', overlay: { anchor: 'top-left', size: 0.2 } })]);
		const { range: next } = videoSetLayoutRangeEdit(p, { id: 'a', overlay: { size: null, shape: 'rounded' } });
		expect(next.overlay).toEqual({ anchor: 'top-left', shape: 'rounded' });
		expect(videoSetLayoutRangeEdit(p, { id: 'a', overlay: null }).range.overlay).toBeUndefined();
		// Under the playhead: switch that range; elsewhere: a new range up to the next one or 5 s.
		expect(videoLayoutQuickSpec(p, 1000, 'split')).toEqual({ id: 'a', type: 'split' });
		expect(videoLayoutQuickSpec(p, 6000, 'split')).toEqual({ start: 6000, end: 10000, type: 'split', screen: 'scr', camera: 'camera' });
		const fresh = project();
		expect(videoLayoutQuickSpec(fresh, 0, 'camera-overlay')).toMatchObject({ screen: 'scr', camera: 'camera', end: 5000 });
	});
});

describe('layout tools', () => {
	const setup = (p: VideoProject, readOnly = false) => {
		const controller = new VideoEditorController({ project: p });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { id: 'video', namespace: '', readOnly }));
		const call = async (name: string, args: Record<string, unknown>) => {
			const r = await registry.callTool(name, args);
			return { isError: !!r.isError, data: r.structuredContent as any, text: (r.content as { text?: string }[]).map((c) => c.text ?? "").join(" ") };
		};
		return { controller, registry, call };
	};

	it('set_video_layout_range adds a range, returns its id and slots, and undoes in one step', async () => {
		const { controller, call } = setup(project());
		const r = await call('set_video_layout_range', { start: '0s', end: '4s', type: 'camera-overlay', screen: 'scr', camera: 'camera', overlay: { anchor: 'bottom-left' } });
		expect(r.isError, r.text).toBe(false);
		expect(r.data).toMatchObject({ id: 'layout1', created: true, range: { start: 0, end: 4000, type: 'camera-overlay', overlay: { anchor: 'bottom-left' } }, resolved: { overlay: { shape: 'circle', size: 0.28 } }, ranges: [{ id: 'layout1', start: 0, end: 4000, type: 'camera-overlay' }] });
		expect(r.data.slots.screen).toEqual({ x: 0, y: 0, width: 1920, height: 1080, radius: 0 });
		expect(r.data.slots.camera).toEqual({ x: 40, y: 737.6, width: 302.4, height: 302.4, radius: 151.2 });
		// The next range takes the bindings of the last one and eases in.
		const next = await call('set_video_layout_range', { start: 4000, end: 8000, type: 'split', transition: { duration: 600 } });
		expect(next.isError, next.text).toBe(false);
		expect(next.data).toMatchObject({ id: 'layout2', range: { screen: 'scr', camera: 'camera' }, transitionWindow: { from: 3700, to: 4300, fromRange: 'layout1' } });
		// Changing one: merged, same id.
		const changed = await call('set_video_layout_range', { id: 'layout2', split: { ratio: 0.7 }, transition: null });
		expect(changed.data).toMatchObject({ id: 'layout2', created: false, range: { split: { ratio: 0.7 } } });
		expect(changed.data.range.transition).toBeUndefined();
		controller.undo();
		expect(controller.getProject().layouts![1].transition).toEqual({ duration: 600 });
		controller.undo();
		controller.undo();
		expect(controller.getProject().layouts).toBeUndefined();
	});

	it('refuses bad arguments with what to do, changing nothing', async () => {
		const { controller, call } = setup(project([range({ id: 'a', start: 0, end: 4000, type: 'split' })]));
		const before = JSON.stringify(controller.getProject());
		const cases: [Record<string, unknown>, RegExp][] = [
			[{ start: 3000, end: 6000, type: 'camera-full' }, /overlaps "a".*it could start at 4\.00 s/],
			[{ start: 5000, end: 6000, type: 'camera-full', camera: 'cmaera' }, /no track or clip "cmaera" \(did you mean "camera"\?\)/],
			[{ start: 5000, end: 6000, type: 'camera-full', screen: 'camera' }, /both "camera"/],
			[{ start: 5000, type: 'split' }, /A new layout range needs "end"/],
			[{ id: 'nope', type: 'split' }, /There is no layout range "nope"/],
			[{ start: 6000, end: 5000, type: 'split' }, /must end after it starts/],
			[{ start: 5000, end: 6000, type: 'pip' }, /type/],
			[{ start: 5000, end: 6000, type: 'split', split: { ratio: 2 } }, /ratio/],
			[{ start: 5000, end: 6000, type: 'camera-overlay', overlay: { anchor: 'middle' } }, /anchor/],
			[{ start: 5000, end: 6000, type: 'split', extra: 1 }, /extra/]
		];
		for (const [args, message] of cases) {
			const r = await call('set_video_layout_range', args);
			expect(r.isError, JSON.stringify(args)).toBe(true);
			expect(r.text).toMatch(message);
		}
		const first = setup(project());
		const none = await first.call('set_video_layout_range', { start: 0, end: 1000, type: 'split' });
		expect(none.isError).toBe(true);
		expect(none.text).toMatch(/Name the screen track or clip.*"camera", "scr"/);
		expect(JSON.stringify(controller.getProject())).toBe(before);
	});

	it('list_video_layouts resolves the ranges and, with a time, the placements', async () => {
		const { call } = setup(project([range({ id: 'a', start: 0, end: 4000, type: 'screen-only' }), range({ id: 'b', start: 4000, end: 10000, type: 'camera-overlay', transition: { duration: 1000, ease: 'linear' } })]));
		const all = await call('list_video_layouts', {});
		expect(all.data.ranges.map((r: any) => [r.id, r.slots.camera === null])).toEqual([
			['a', true],
			['b', false]
		]);
		expect(all.data.at).toBeUndefined();
		const mid = await call('list_video_layouts', { time: 4000 });
		expect(mid.data.at).toMatchObject({ time: 4000, range: 'b', from: 'a', progress: 0.5 });
		expect(mid.data.at.placements).toContainEqual(expect.objectContaining({ clip: 'face', role: 'camera', range: 'b', opacity: 0.5, transition: 0.5 }));
		const settled = await call('list_video_layouts', { time: 6000 });
		const face = settled.data.at.placements.find((x: any) => x.clip === 'face');
		expect(face.window).toMatchObject({ width: 302.4, height: 302.4 });
	});

	it('remove_video_layout_range removes one, and write tools hide when read-only', async () => {
		const { controller, call } = setup(project([range({ id: 'a', start: 0, end: 4000, type: 'split' }), range({ id: 'b', start: 4000, end: 8000, type: 'split' })]));
		const r = await call('remove_video_layout_range', { id: 'a' });
		expect(r.data).toMatchObject({ removed: 'a', remaining: ['b'] });
		expect((await call('remove_video_layout_range', { id: 'a' })).text).toMatch(/There is no layout range "a"/);
		expect((await call('remove_video_layout_range', {})).isError).toBe(true);
		controller.undo();
		expect(controller.getProject().layouts!.map((x) => x.id)).toEqual(['a', 'b']);
		const ro = setup(project([range({ id: 'a', start: 0, end: 4000, type: 'split' })]), true);
		expect((await ro.call('list_video_layouts', {})).isError).toBe(false);
		expect((await ro.call('set_video_layout_range', { id: 'a', type: 'camera-full' })).isError).toBe(true);
		expect((await ro.call('remove_video_layout_range', { id: 'a' })).isError).toBe(true);
	});
});
