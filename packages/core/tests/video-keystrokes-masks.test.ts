// Keystroke overlays and region masks (#561): combo grouping and filtering, the overlay track, both renderers, the ffmpeg export (with a real render when ffmpeg is installed) and the tools.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import {
	applyVideoEdits,
	createVideoEditorToolProvider,
	drawVideoFrame,
	formatVideoKeyCombo,
	isVideoTypingKey,
	parseVideoKeyCombo,
	parseVideoProject,
	planVideoKeystrokeOverlays,
	toVideoFfmpeg,
	videoFrameAt,
	videoFrameToSvg,
	videoHighlightPath,
	videoKeyComboId,
	videoKeystrokeOverlayEdits,
	videoRegionBoundsAt,
	videoSpeedRampKeys,
	videoTextPlacement,
	VideoEditorController,
	type VideoInputEvents,
	type VideoMediaClip,
	type VideoProject,
	type VideoTextClip
} from '../src/video-editor';

/** Key presses in source ms: ⌘⇧P, typing "hi", ⌘Z three times quickly, a lone Shift, Enter, ⌘V, Esc. */
const KEYS: VideoInputEvents['keys'] = [
	{ t: 1000, key: 'P', mods: ['shift', 'meta'] },
	{ t: 2000, key: 'h' },
	{ t: 2100, key: 'I', mods: ['shift'] },
	{ t: 3000, key: 'z', mods: ['meta'] },
	{ t: 3300, key: 'z', mods: ['meta'] },
	{ t: 3600, key: 'z', mods: ['meta'] },
	{ t: 4000, key: 'Shift', mods: ['shift'] },
	{ t: 5000, key: 'Enter' },
	{ t: 5300, key: 'v', mods: ['meta'] },
	{ t: 9000, key: 'Escape' }
];

function project(clip: Record<string, unknown> = {}, keys = KEYS): VideoProject {
	return parseVideoProject({
		version: 1,
		width: 1920,
		height: 1080,
		fps: 30,
		assets: [{ id: 'screen', kind: 'video', src: 'screen.mp4', duration: 20000, width: 1920, height: 1080, events: { keys } }],
		tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'rec', type: 'media', asset: 'screen', start: 0, duration: 10000, ...clip }] }]
	});
}
const ok = (p: VideoProject, edits: Parameters<typeof applyVideoEdits>[1]) => {
	const r = applyVideoEdits(p, edits);
	if (!r.ok) throw new Error(r.error);
	return r.project;
};
const clipOf = (p: VideoProject, id = 'rec') => p.tracks.flatMap((t) => t.clips).find((c) => c.id === id) as VideoMediaClip;

/** A fake 2D context recording calls (numbers to a hundredth) and assignments. */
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

describe('key combos', () => {
	it('groups modifiers in a fixed order and reads combos however they are written', () => {
		expect(videoKeyComboId({ key: 'P', mods: ['meta', 'shift'] })).toBe('shift+meta+p');
		expect(videoKeyComboId({ key: ' ' })).toBe('space');
		expect(formatVideoKeyCombo('shift+meta+p')).toBe('⇧⌘P');
		expect(formatVideoKeyCombo('ctrl+alt+delete')).toBe('⌃⌥⌦');
		expect(formatVideoKeyCombo('shift+meta+p', 'words')).toBe('Shift+Cmd+P');
		expect(formatVideoKeyCombo('arrowleft', 'words')).toBe('Left');
		for (const s of ['Meta+Shift+P', 'cmd+shift+p', '⌘⇧P', 'Shift-Command-P']) expect(parseVideoKeyCombo(s)).toBe('shift+meta+p');
		expect(parseVideoKeyCombo('Ctrl++')).toBe('ctrl++');
		expect(parseVideoKeyCombo('esc')).toBe('escape');
		expect(() => parseVideoKeyCombo('hyper+x')).toThrow(/"hyper" in "hyper\+x" is not a modifier/);
		expect(() => parseVideoKeyCombo('')).toThrow(/cannot be empty/);
	});

	it('tells typing from shortcuts', () => {
		expect(isVideoTypingKey({ key: 'a' })).toBe(true);
		expect(isVideoTypingKey({ key: 'A', mods: ['shift'] })).toBe(true);
		expect(isVideoTypingKey({ key: ' ' })).toBe(true);
		expect(isVideoTypingKey({ key: 'Backspace' })).toBe(true);
		expect(isVideoTypingKey({ key: 'a', mods: ['meta'] })).toBe(false);
		expect(isVideoTypingKey({ key: 'Enter' })).toBe(false);
		expect(isVideoTypingKey({ key: 'ArrowLeft' })).toBe(false);
	});
});

describe('keystroke planning', () => {
	it('shows shortcuts and special keys, hides typing and lone modifiers, merges repeats', () => {
		const plan = planVideoKeystrokeOverlays(project(), 'rec');
		expect(plan.overlays.map((o) => o.text)).toEqual(['⇧⌘P', '⌘Z ×3', '↵', '⌘V', 'Esc']);
		expect(plan.skipped).toEqual({ typing: 2, hidden: 0, modifiers: 1 });
		const [p, z, enter, v, esc] = plan.overlays;
		expect(p).toMatchObject({ start: 1000, end: 2200, fadeIn: 120, fadeOut: 200, count: 1 });
		expect(z).toMatchObject({ start: 3000, end: 4800, count: 3, presses: [3000, 3300, 3600] });
		// Enter hands straight over to ⌘V: no fade between them.
		expect(enter).toMatchObject({ start: 5000, end: 5300, fadeOut: 0 });
		expect(v).toMatchObject({ start: 5300, fadeIn: 0 });
		// The last one is cut at the clip's end.
		expect(esc).toMatchObject({ start: 9000, end: 10000 });
	});

	it('honours showLetters, the hidden list and the merge window', () => {
		const letters = planVideoKeystrokeOverlays(project(), 'rec', { showLetters: true });
		expect(letters.overlays.map((o) => o.text)).toContain('H');
		expect(letters.overlays.map((o) => o.text)).toContain('⇧I');
		const hidden = planVideoKeystrokeOverlays(project(), 'rec', { hidden: ['cmd+v', '⌘⇧P'] });
		expect(hidden.overlays.map((o) => o.combo)).toEqual(['⌘Z', '↵', 'Esc']);
		expect(hidden.skipped.hidden).toBe(2);
		const apart = planVideoKeystrokeOverlays(project(), 'rec', { mergeMs: 100 });
		expect(apart.overlays.filter((o) => o.combo === '⌘Z').map((o) => o.count)).toEqual([1, 1, 1]);
	});

	it('maps presses through the clip\'s in point, speed and ramp', () => {
		const trimmed = planVideoKeystrokeOverlays(project({ in: 2500, start: 1000, duration: 5000 }), 'rec');
		// Source 3000 (⌘Z) shows at 1000 + 500.
		expect(trimmed.overlays[0]).toMatchObject({ combo: '⌘Z', start: 1500 });
		const fast = planVideoKeystrokeOverlays(project({ speed: 2, duration: 5000 }), 'rec');
		expect(fast.overlays[0]).toMatchObject({ combo: '⇧⌘P', start: 500 });
		const ramp = videoSpeedRampKeys([{ duration: 2000, speed: 1 }, { duration: 4000, speed: 2 }]);
		const ramped = planVideoKeystrokeOverlays(project({ timeRemap: { keys: ramp.keys }, duration: ramp.duration }), 'rec');
		expect(ramped.overlays.find((o) => o.combo === '⌘Z')!.start).toBeCloseTo(2500, 3);
	});

	it('refuses clips without key events with a useful error', () => {
		expect(() => planVideoKeystrokeOverlays(project({}, []), 'rec')).toThrow(/no key events; attach .* set_video_asset_events/);
		expect(() => planVideoKeystrokeOverlays(project(), 'nope')).toThrow(/no clip "nope"/);
	});

	it('generates title clips on a keystroke track and regenerates only its own overlays', () => {
		const first = videoKeystrokeOverlayEdits(project(), 'rec', { anchor: 'bottom-right' });
		expect(first.newTrack).toBe(true);
		const p1 = ok(project(), first.edits);
		const track = p1.tracks[0];
		expect(track).toMatchObject({ id: 'keys', name: 'Keystrokes', keystrokes: { anchor: 'bottom-right' } });
		expect(track.clips.map((c) => (c as VideoTextClip).text)).toEqual(['⇧⌘P', '⌘Z ×3', '↵', '⌘V', 'Esc']);
		expect(track.clips[0]).toMatchObject({ type: 'text', id: 'key1', keystroke: '⇧⌘P', anchor: 'bottom-right', margin: 64, fontSize: 44, fadeIn: 120 });
		// A clip of the user's own on the keystroke track, outside the recording, survives regeneration.
		const p2 = ok(p1, { op: 'add_clip', track: 'keys', clip: { type: 'text', id: 'mine', text: 'Hello', start: 12000, duration: 1000 } });
		const again = videoKeystrokeOverlayEdits(p2, 'rec', { hidden: ['Escape'] });
		expect(again.newTrack).toBe(false);
		expect(again.removed).toEqual(['key1', 'key2', 'key3', 'key4', 'key5']);
		const p3 = ok(p2, again.edits);
		const keys = p3.tracks[0];
		expect(keys.keystrokes).toEqual({ anchor: 'bottom-right', hidden: ['Escape'] });
		expect(keys.clips.map((c) => c.id)).toEqual(['key1', 'key2', 'key3', 'key4', 'mine']);
		// Round-trips through JSON.
		expect(parseVideoProject(JSON.parse(JSON.stringify(p3)))).toEqual(p3);
	});

	it('checks keystroke styles and only puts them on video tracks', () => {
		expect(() => project().tracks[0] && parseVideoProject({ ...project(), tracks: [{ id: 'k', kind: 'video', keystrokes: { fontSize: 2 }, clips: [] }] })).toThrow('tracks[0].keystrokes.fontSize must be between 8 and 400.');
		expect(() => parseVideoProject({ ...project(), tracks: [{ id: 'k', kind: 'video', keystrokes: { hidden: ['nope+x'] }, clips: [] }] })).toThrow(/keystrokes.hidden\[0\] is not a key combo/);
		const r = applyVideoEdits(project(), { op: 'add_track', track: { kind: 'audio', keystrokes: {} } });
		expect(r.ok).toBe(false);
	});
});

describe('anchored titles', () => {
	const rect = { x: 0, y: 0, width: 1920, height: 1080 };
	const text = { text: '⌘K', color: '#fff', fontSize: 40, fontFamily: 'sans-serif', fontWeight: 600 };
	it('places text against a side or corner inside the margin', () => {
		expect(videoTextPlacement(rect, text, () => 50)).toMatchObject({ align: 'center', x: 960, lines: [{ y: 540 }] });
		const br = videoTextPlacement(rect, { ...text, anchor: 'bottom-right', margin: 64, background: '#000' }, () => 50);
		expect(br.align).toBe('right');
		// The box's right and bottom edges sit on the margin.
		expect(br.box!.x + br.box!.width).toBeCloseTo(1920 - 64, 6);
		expect(br.box!.y + br.box!.height).toBeCloseTo(1080 - 64, 6);
		const tl = videoTextPlacement(rect, { ...text, anchor: 'top-left', margin: 10 }, () => 50);
		expect(tl).toMatchObject({ align: 'left', x: 10, lines: [{ y: 10 + 24 }] });
	});

	it('draws the same place on the canvas, in SVG and in drawtext', () => {
		const p = ok(project(), { op: 'add_clip', track: 'v1', clip: { type: 'text', id: 't', text: 'Hi', start: 12000, duration: 1000, fontSize: 40, anchor: 'bottom-left', margin: 30 } });
		const frame = videoFrameAt(p, 12500);
		expect(frame.layers[0].text).toMatchObject({ anchor: 'bottom-left', margin: 30 });
		const { ctx, calls } = recorder();
		drawVideoFrame(ctx, frame, () => null);
		expect(calls).toContain('textAlign=left');
		expect(calls).toContain('fillText(Hi,30,1026)');
		expect(videoFrameToSvg(frame)).toContain('<text x="30" text-anchor="start"');
		expect(videoFrameToSvg(frame)).toContain('<tspan x="30" y="1026">Hi</tspan>');
		const ff = toVideoFfmpeg(p).filterComplex;
		expect(ff).toContain('x=30+0');
		expect(ff).toContain('y=h-text_h-30+0');
	});
});

/** The recording with a sensitive region (pixels 100–500 × 200–260, source 1–4 s) and a highlight (source 5–8 s). */
const masked = (clip: Record<string, unknown> = {}) =>
	project({
		regions: [
			{ id: 'key', kind: 'sensitive', from: 1000, to: 4000, bounds: { x: 100, y: 200, width: 400, height: 60 }, blur: 20 },
			{ id: 'panel', kind: 'highlight', from: 5000, to: 8000, bounds: { x: 960, y: 0, width: 960, height: 540 }, dim: 0.5 }
		],
		...clip
	});

describe('region masks', () => {
	it('parses, checks and interpolates regions', () => {
		const region = { id: 'r', kind: 'sensitive', from: 0, to: 2000, bounds: { x: 0, y: 0, width: 10, height: 10 }, keys: [{ t: 0, x: 0, y: 0, width: 10, height: 10 }, { t: 1000, x: 100, y: 50, width: 30, height: 10 }] };
		const p = project({ regions: [region] });
		const r = clipOf(p).regions![0];
		expect(videoRegionBoundsAt(r, 500)).toEqual({ x: 50, y: 25, width: 20, height: 10 });
		expect(videoRegionBoundsAt(r, 5000)).toEqual({ x: 100, y: 50, width: 30, height: 10 });
		expect(() => project({ regions: [{ ...region, to: 0 }] })).toThrow('tracks[0].clips[0].regions[0].to must be after from (0).');
		expect(() => project({ regions: [{ ...region, dim: 0.5 }] })).toThrow('tracks[0].clips[0].regions[0].dim is only for highlight regions.');
		expect(() => project({ regions: [region, region] })).toThrow(/repeats "r"/);
		expect(() => project({ regions: [{ ...region, glow: 1 }] })).toThrow(/glow is not a region mask field/);
	});

	it('puts the showing regions on the layer, in frame pixels, following the source through speed and zoom', () => {
		const at = (p: VideoProject, t: number) => videoFrameAt(p, t).layers.find((l) => l.clip === 'rec')!;
		expect(at(masked(), 500).regions).toBeUndefined();
		const layer = at(masked(), 2000);
		expect(layer.regions).toHaveLength(1);
		expect(layer.regions![0]).toMatchObject({ id: 'key', kind: 'sensitive', style: 'blur', blur: 20, rect: { x: 100, y: 200, width: 400, height: 60 } });
		expect(layer.regions![0].points[0]).toEqual([100, 200]);
		// At double speed the same source moment is at half the timeline time.
		expect(at(masked({ speed: 2, duration: 5000 }), 1000).regions![0].id).toBe('key');
		// Zoomed 2× about the centre: the region doubles with the picture.
		const zoomed = at(masked({ transform: { scale: 2 } }), 2000).regions![0];
		expect(zoomed.rect).toMatchObject({ x: -760, y: -140, width: 800, height: 120 });
		expect(zoomed.blur).toBe(40);
	});

	it('draws the same outlines on the canvas and in SVG', () => {
		const p = masked({ transform: { rotation: 5 } });
		const frame = videoFrameAt(p, 2000);
		const region = frame.layers[0].regions![0];
		const r2 = (v: number) => Math.round(v * 100) / 100;
		const svg = videoFrameToSvg(frame, { imageFor: () => 'frame.png' });
		expect(svg).toContain(`<clipPath id="rc0-0"><path d="${region.points.map(([x, y], i) => `${i ? 'L' : 'M'}${r2(x)} ${r2(y)}`).join('')}Z"/></clipPath>`);
		expect(svg).toContain('<feGaussianBlur stdDeviation="20"/>');
		expect(svg).toMatch(/<g data-region="key" clip-path="url\(#rc0-0\)"><image href="frame.png"[^>]*filter="url\(#rf0-0\)"\/><\/g>/);
		// Inside the layer's rotation group, so the region turns with the picture.
		expect(svg).toMatch(/<g transform="rotate\(5 960 540\)">.*data-region="key"/);
		const { ctx, calls } = recorder();
		const picture = {} as CanvasImageSource;
		drawVideoFrame(ctx, frame, () => picture);
		for (const [i, [x, y]] of region.points.entries()) expect(calls).toContain(`${i ? 'lineTo' : 'moveTo'}(${r2(x)},${r2(y)})`);
		expect(calls).toContain('filter=blur(20px)');
		expect(calls.filter((c) => c === 'drawImage(object,0,0,1920,1080)')).toHaveLength(2);

		// The highlight: the picture's rect with the region cut out, even-odd, at its dim.
		const hl = videoFrameAt(p, 6000);
		const dim = videoHighlightPath(hl.layers[0])!;
		expect(dim.dim).toBe(0.5);
		expect(videoFrameToSvg(hl)).toContain(`<path data-region="highlight" d="${dim.d}" fill-rule="evenodd" fill="#000000" opacity="0.5"/>`);
		const h = recorder();
		drawVideoFrame(h.ctx, hl, () => picture);
		expect(h.calls).toContain('fill(evenodd)');
		expect(h.calls).toContain('globalAlpha=0.5');
		expect(h.calls).toContain('moveTo(960,0)');
	});

	it('falls back to an opaque fill where a picture cannot be blurred, so the secret never shows', () => {
		const frame = videoFrameAt(masked(), 2000);
		expect(videoFrameToSvg(frame)).toContain('<path data-region="key" d="M100 200L500 200L500 260L100 260Z" fill="#6b7280"/>');
		const pix = videoFrameAt(masked({ regions: [{ id: 'p', kind: 'sensitive', style: 'pixelate', pixelSize: 20, from: 0, to: 5000, bounds: { x: 100, y: 200, width: 400, height: 60 } }] }), 2000);
		// Pixelating needs a scratch canvas: without one the region is filled.
		const none = recorder();
		drawVideoFrame(none.ctx, pix, () => ({}) as CanvasImageSource);
		expect(none.calls).toContain('fillRect(100,200,400,60)');
		// With one, the picture goes down to a cell per block and back up, unsmoothed.
		const sizes: number[][] = [];
		const scratch = recorder();
		const done = recorder();
		drawVideoFrame(done.ctx, pix, () => ({}) as CanvasImageSource, 1, { scratch: (w, h, slot) => (sizes.push([w, h, slot]), { canvas: {} as CanvasImageSource, ctx: scratch.ctx }) });
		expect(sizes).toContainEqual([20, 3, 7000]);
		expect(scratch.calls).toContain('setTransform(0.05,0,0,0.05,-5,-10)');
		expect(done.calls).toContain('imageSmoothingEnabled=false');
		expect(done.calls).toContain('drawImage(object,0,0,20,3,100,200,400,60)');
		expect(videoFrameToSvg(pix, { imageFor: () => 'f.png' })).toContain('<feMorphology operator="dilate" radius="10"/>');
	});

	it('exports sensitive regions with crop, boxblur and overlay, highlights with drawbox', () => {
		const ff = toVideoFfmpeg(masked());
		expect(ff.filterComplex).toContain("[0:v]split=2[mv0r0a][mv0r0b]");
		expect(ff.filterComplex).toContain('[mv0r0b]crop=400:60:100:200,boxblur=luma_radius=20:luma_power=2:chroma_radius=14:chroma_power=2[mv0r0c]');
		expect(ff.filterComplex).toContain("[mv0r0a][mv0r0c]overlay=x=100:y=200:enable='between(t,1.000,4.000)'[mv0r0]");
		expect(ff.filterComplex).toContain("drawbox=x=0:y=540:w=1920:h=540:color=black@0.5:t=fill:enable='between(t,5.000,8.000)'");
		expect(ff.filterComplex).toContain("drawbox=x=0:y=0:w=960:h=540:color=black@0.5:t=fill");
		expect(ff.notes.join(' ')).not.toMatch(/region/i);
		// Keyed bounds: the box holding every key, with a note.
		const moving = toVideoFfmpeg(project({ regions: [{ id: 'm', kind: 'sensitive', from: 0, to: 4000, bounds: { x: 0, y: 0, width: 10, height: 10 }, keys: [{ t: 0, x: 100, y: 100, width: 50, height: 20 }, { t: 2000, x: 300, y: 150, width: 50, height: 20 }] }] }));
		expect(moving.filterComplex).toContain('crop=250:70:100:100');
		expect(moving.notes.join(' ')).toMatch(/Region "m" on clip "rec" moves/);
		// The window is in the input's own time: a clip starting at 2 s of its source starts its input there.
		const trimmed = toVideoFfmpeg(masked({ in: 2000, duration: 5000 }));
		expect(trimmed.filterComplex).toContain("enable='between(t,0.000,2.000)'");
	});

	it('renders through ffmpeg: blurred inside, sharp outside; dimmed outside a highlight', () => {
		let ffmpeg = true;
		try {
			execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
		} catch {
			ffmpeg = false;
		}
		if (!ffmpeg) return;
		const dir = mkdtempSync(join(tmpdir(), 'vr-'));
		const src = join(dir, 'checker.mp4');
		// A 160 × 90 black and white checkerboard of 4 px squares, 2 s long.
		execFileSync('ffmpeg', ['-y', '-f', 'lavfi', '-i', 'nullsrc=s=160x90:r=10:d=2', '-vf', "geq=lum='if(mod(floor(X/4)+floor(Y/4),2),235,16)':cb=128:cr=128,format=yuv420p", '-c:v', 'libx264', '-qp', '0', src], { stdio: 'ignore' });
		const render = (regions: unknown[]) => {
			const p = parseVideoProject({
				version: 1,
				width: 160,
				height: 90,
				fps: 10,
				assets: [{ id: 'c', kind: 'video', src, duration: 2000, width: 160, height: 90, hasAudio: false }],
				tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'rec', type: 'media', asset: 'c', start: 0, duration: 2000, regions }] }]
			});
			const cmd = toVideoFfmpeg(p, { output: join(dir, 'o.mp4') });
			const raw = join(dir, 'f.gray');
			const graphArgs = cmd.args.slice(0, cmd.args.indexOf('-map'));
			execFileSync('ffmpeg', ['-y', ...graphArgs.slice(1), '-map', '[vout]', '-ss', '0.5', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', raw], { stdio: 'ignore' });
			const px = readFileSync(raw);
			return (x: number, y: number) => px[y * 160 + x];
		};
		// Spread of values in a box: a checkerboard spreads wide, a blur narrows it.
		const spread = (at: (x: number, y: number) => number, x0: number, y0: number, x1: number, y1: number) => {
			const v: number[] = [];
			for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) v.push(at(x, y));
			return Math.max(...v) - Math.min(...v);
		};
		const blurred = render([{ id: 'r', kind: 'sensitive', from: 0, to: 2000, bounds: { x: 40, y: 20, width: 80, height: 50 }, blur: 8 }]);
		expect(spread(blurred, 0, 0, 30, 15)).toBeGreaterThan(150);
		expect(spread(blurred, 55, 35, 105, 55)).toBeLessThan(60);
		const pixelated = render([{ id: 'r', kind: 'sensitive', style: 'pixelate', pixelSize: 16, from: 0, to: 2000, bounds: { x: 32, y: 16, width: 64, height: 48 } }]);
		// Inside one 16 px block every pixel is the same.
		expect(spread(pixelated, 34, 18, 46, 30)).toBeLessThan(12);
		const lit = render([{ id: 'h', kind: 'highlight', from: 0, to: 2000, bounds: { x: 40, y: 20, width: 80, height: 50 }, dim: 0.75 }]);
		// The bright squares stay bright inside and are dimmed to a quarter outside.
		const brightest = (at: (x: number, y: number) => number, x0: number, y0: number) => Math.max(...[0, 1, 2, 3, 4, 5, 6, 7].map((d) => at(x0 + d, y0)));
		expect(brightest(lit, 60, 40)).toBeGreaterThan(200);
		expect(brightest(lit, 2, 2)).toBeLessThan(90);
	});
});

describe('keystroke and region tools', () => {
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

	it('generate_video_keystroke_overlays returns the ids and combos, one undo step, and regenerates in place', async () => {
		const { controller, call } = setup(project());
		const dry = await call('generate_video_keystroke_overlays', { clip: 'rec', dryRun: true });
		expect(dry.data).toMatchObject({ dryRun: true, newTrack: true, overlays: [{ text: '⇧⌘P', start: 1000, end: 2200 }, {}, {}, {}, {}] });
		expect(controller.getProject().tracks).toHaveLength(1);
		const r = await call('generate_video_keystroke_overlays', { clip: 'rec', anchor: 'top-right', fontSize: 36 });
		expect(r.isError).toBe(false);
		expect(r.data).toMatchObject({ clip: 'rec', track: 'keys', newTrack: true, removed: [], skipped: { typing: 2, hidden: 0, modifiers: 1 } });
		expect(r.data.overlays.map((o: any) => [o.id, o.combo])).toEqual([
			['key1', '⇧⌘P'],
			['key2', '⌘Z'],
			['key3', '↵'],
			['key4', '⌘V'],
			['key5', 'Esc']
		]);
		const again = await call('generate_video_keystroke_overlays', { clip: 'rec', hidden: ['Meta+V'] });
		expect(again.data).toMatchObject({ newTrack: false, removed: ['key1', 'key2', 'key3', 'key4', 'key5'], style: { anchor: 'top-right', fontSize: 36, hidden: ['Meta+V'] } });
		expect(again.data.overlays).toHaveLength(4);
		controller.undo();
		expect(controller.getProject().tracks[0].clips).toHaveLength(5);
		controller.undo();
		expect(controller.getProject().tracks).toHaveLength(1);
	});

	it('generate_video_keystroke_overlays refuses bad input and changes nothing', async () => {
		const { controller, call } = setup(project());
		const err = async (args: Record<string, unknown>, pattern: RegExp) => {
			const r = await call('generate_video_keystroke_overlays', args);
			expect(r.isError).toBe(true);
			expect(r.text).toMatch(pattern);
		};
		await err({ clip: 'nope' }, /no clip \\"nope\\"/);
		await err({ clip: 'rec', fontSize: 2 }, /fontSize/);
		await err({ clip: 'rec', anchor: 'middle' }, /anchor/);
		await err({ clip: 'rec', hidden: ['hyper+q'] }, /not a key combo/);
		await err({ clip: 'rec', hidden: ['cmd+shift+p', 'cmd+z', 'enter', 'cmd+v', 'esc'] }, /no presses to show/);
		expect(controller.getProject().tracks).toHaveLength(1);
		const none = setup(project({}, []));
		const r = await none.call('generate_video_keystroke_overlays', { clip: 'rec' });
		expect(r.text).toMatch(/no key events/);
	});

	it('set_video_keystroke_style restyles every overlay and saves filters for the next generation', async () => {
		const { controller, call } = setup(project());
		const before = await call('set_video_keystroke_style', { fontSize: 50 });
		expect(before.text).toMatch(/no keystroke track yet; generate_video_keystroke_overlays makes one/);
		await call('generate_video_keystroke_overlays', { clip: 'rec' });
		const r = await call('set_video_keystroke_style', { anchor: 'bottom-left', color: '#ffcc00', showLetters: true });
		expect(r.data).toMatchObject({ track: 'keys', style: { anchor: 'bottom-left', color: '#ffcc00', showLetters: true }, resolved: { fontSize: 44, margin: 64 }, restyled: ['key1', 'key2', 'key3', 'key4', 'key5'], regenerate: true });
		const clip = controller.getProject().tracks[0].clips[0] as VideoTextClip;
		expect(clip).toMatchObject({ anchor: 'bottom-left', color: '#ffcc00', text: '⇧⌘P' });
		const reset = await call('set_video_keystroke_style', { color: null });
		expect(reset.data.style.color).toBeUndefined();
		expect((controller.getProject().tracks[0].clips[0] as VideoTextClip).color).toBe('#ffffff');
		const empty = await call('set_video_keystroke_style', {});
		expect(empty.text).toMatch(/Nothing to change/);
		const wrong = await call('set_video_keystroke_style', { track: 'v1', fontSize: 40 });
		expect(wrong.text).toMatch(/Track \\"v1\\" is not a keystroke track; the keystroke track is \\"keys\\"/);
	});

	it('add, update and remove a region mask, each one undo step', async () => {
		const { controller, call } = setup(project({ in: 1000, duration: 8000 }));
		const add = await call('add_video_region_mask', { clip: 'rec', kind: 'sensitive', bounds: { x: 100, y: 200, width: 400, height: 60 }, from: '1s', to: 3000, name: 'API key' });
		expect(add.isError).toBe(false);
		// Stored in source time: the clip starts 1 s into its source.
		expect(add.data).toMatchObject({ clip: 'rec', id: 'region1', region: { kind: 'sensitive', from: 2000, to: 4000, name: 'API key' }, timeline: { from: 1000, to: 3000 } });
		const second = await call('add_video_region_mask', { clip: 'rec', kind: 'highlight', bounds: { x: 0, y: 0, width: 960, height: 540 }, dim: 0.7 });
		expect(second.data).toMatchObject({ id: 'region2', timeline: { from: 0, to: 8000 } });
		const up = await call('update_video_region_mask', { clip: 'rec', id: 'region1', style: 'pixelate', pixelSize: 24, keys: [{ time: 1000, x: 100, y: 200, width: 400, height: 60 }, { time: '2s', x: 100, y: 300, width: 400, height: 60 }] });
		expect(up.data.region).toMatchObject({ style: 'pixelate', pixelSize: 24, keys: [{ t: 2000 }, { t: 3000, y: 300 }] });
		const toHighlight = await call('update_video_region_mask', { clip: 'rec', id: 'region1', kind: 'highlight', keys: null });
		expect(toHighlight.data.region).toEqual({ id: 'region1', kind: 'highlight', name: 'API key', from: 2000, to: 4000, bounds: { x: 100, y: 200, width: 400, height: 60 } });
		const rm = await call('remove_video_region_mask', { clip: 'rec', id: 'region2' });
		expect(rm.data).toMatchObject({ clip: 'rec', removed: 'region2', remaining: ['region1'] });
		controller.undo();
		expect(clipOf(controller.getProject()).regions!.map((r) => r.id)).toEqual(['region1', 'region2']);
		controller.undo();
		expect(clipOf(controller.getProject()).regions![0].kind).toBe('sensitive');
	});

	it('region tools refuse bad input and change nothing; read-only hides them', async () => {
		const { controller, call } = setup(project());
		const err = async (name: string, args: Record<string, unknown>, pattern: RegExp) => {
			const r = await call(name, args);
			expect(r.isError).toBe(true);
			expect(r.text).toMatch(pattern);
		};
		const bounds = { x: 10, y: 10, width: 100, height: 20 };
		await err('add_video_region_mask', { clip: 'rec', kind: 'sensitive' }, /Give \\"bounds\\"/);
		await err('add_video_region_mask', { clip: 'rec', kind: 'secret', bounds }, /kind/);
		await err('add_video_region_mask', { clip: 'rec', kind: 'sensitive', bounds, dim: 0.5 }, /\\"dim\\" is only for highlight regions/);
		await err('add_video_region_mask', { clip: 'rec', kind: 'sensitive', bounds: { x: 5000, y: 10, width: 100, height: 20 } }, /lies outside the picture, which is 1920 × 1080/);
		await err('add_video_region_mask', { clip: 'rec', kind: 'sensitive', bounds, from: 20000 }, /must lie within clip \\"rec\\"/);
		await err('add_video_region_mask', { clip: 'rec', kind: 'sensitive', bounds, from: 3000, to: 1000 }, /\\"to\\" must be after \\"from\\"/);
		await err('add_video_region_mask', { clip: 'rec', kind: 'sensitive', bounds, blur: 1000 }, /blur/);
		await err('update_video_region_mask', { clip: 'rec', id: 'region9', blur: 10 }, /has no region \\"region9\\"; it has none/);
		expect(clipOf(controller.getProject()).regions).toBeUndefined();
		await call('add_video_region_mask', { clip: 'rec', kind: 'highlight', bounds });
		await err('update_video_region_mask', { clip: 'rec', id: 'region1' }, /Nothing to change/);
		await err('update_video_region_mask', { clip: 'rec', id: 'region1', blur: 10 }, /only for sensitive regions/);
		await err('remove_video_region_mask', { clip: 'rec', id: 'nope' }, /its regions are \\"region1\\"/);
		const ro = setup(project(), true);
		const names = ro.registry.listTools().tools.map((t) => t.name);
		for (const n of ['generate_video_keystroke_overlays', 'set_video_keystroke_style', 'add_video_region_mask', 'update_video_region_mask', 'remove_video_region_mask']) expect(names).not.toContain(n);
	});

	it('get_video_project shows the keystroke track and the regions', async () => {
		const { call } = setup(masked());
		await call('generate_video_keystroke_overlays', { clip: 'rec' });
		const p = (await call('get_video_project', {})).data;
		expect(p.tracks[0]).toMatchObject({ id: 'keys', keystrokes: {} });
		expect(p.tracks[1].clips[0].regions.map((r: any) => r.id)).toEqual(['key', 'panel']);
	});
});
