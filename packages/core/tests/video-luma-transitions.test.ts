// Luma-map transitions (#654): the map and sweep maths, parsing, the canvas / SVG / ffmpeg renders
// agreeing on the masks, and the agent tools.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import { decodePng, parseDataUrl } from '../src/raster/png';
import {
	checkVideoProject,
	createVideoEditorToolProvider,
	drawVideoFrame,
	parseVideoLumaMap,
	parseVideoProject,
	parseVideoTransition,
	resolveVideoLuma,
	toVideoFfmpeg,
	videoFrameAt,
	videoFrameToSvg,
	videoLumaFfmpegMapExpr,
	videoLumaFfmpegMaskExpr,
	videoLumaGridSize,
	videoLumaMapDataUrl,
	videoLumaMapGrid,
	videoLumaMapValue,
	videoLumaMask,
	videoLumaMix,
	videoLumaNoise,
	videoLumaPresetOf,
	videoLumaRamps,
	videoLumaTransitionWith,
	videoTransitionWithType,
	VIDEO_LUMA_PRESET_NAMES,
	VIDEO_LUMA_PRESETS,
	VideoEditorController,
	type VideoLumaMap,
	type VideoProject
} from '../src/video-editor';

const hasFfmpeg = (() => {
	try {
		execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
		return true;
	} catch {
		return false;
	}
})();

/** Two colour clips cut at 1 s on one track, the second coming in through `transition`. */
const project = (luma: VideoLumaMap | undefined, extra: { width?: number; height?: number; duration?: number; assets?: unknown[] } = {}): VideoProject =>
	parseVideoProject({
		version: 1,
		width: extra.width ?? 160,
		height: extra.height ?? 90,
		fps: 10,
		assets: extra.assets ?? [],
		tracks: [
			{
				id: 'v1',
				kind: 'video',
				clips: [
					{ id: 'a', type: 'color', color: '#ff0000', start: 0, duration: 1000 },
					{ id: 'b', type: 'color', color: '#0000ff', start: 1000, duration: 1000, transition: { type: 'luma-map', duration: extra.duration ?? 1000, ...(luma ? { luma } : {}) } }
				]
			}
		]
	});

describe('luma map maths', () => {
	it('sweeps from nothing to everything, dark parts first, with the border ahead of the edge', () => {
		const luma: VideoLumaMap = { map: 'linear', softness: 0.1, borderWidth: 0.05, borderSoftness: 0.02 };
		for (let v = 0; v <= 1; v += 0.05) {
			expect(videoLumaMix(v, 0, luma)).toEqual({ reveal: 0, border: 0 });
			expect(videoLumaMix(v, 1, luma)).toEqual({ reveal: 1, border: 0 });
		}
		const mid = (v: number) => videoLumaMix(v, 0.5, luma);
		expect(mid(0.1).reveal).toBe(1);
		expect(mid(0.9).reveal).toBe(0);
		// Reveal falls as the map gets lighter; the band peaks just past the edge, on the unrevealed side.
		const values = Array.from({ length: 101 }, (_, i) => i / 100);
		const reveals = values.map((v) => mid(v).reveal);
		reveals.slice(1).forEach((r, i) => expect(r).toBeLessThanOrEqual(reveals[i]));
		const peak = values[values.map((v) => mid(v).border).reduce((best, b, i, all) => (b > all[best] ? i : best), 0)];
		const edge = values.find((v) => mid(v).reveal < 0.5)!;
		expect(peak).toBeGreaterThan(edge);
		expect(peak - edge).toBeLessThan(0.1);
		expect(Math.max(...values.map((v) => mid(v).border))).toBeGreaterThan(0.9);
		// No band without a width; invert reveals the light parts first.
		expect(videoLumaMix(0.6, 0.5, { map: 'linear' }).border).toBe(0);
		expect(videoLumaMix(0.9, 0.5, { map: 'linear', invert: true }).reveal).toBe(1);
		expect(videoLumaMix(0.1, 0.5, { map: 'linear', invert: true }).reveal).toBe(0);
		// The ramps are straight lines in the map value: reveal and hole add up to 1.
		const r = videoLumaRamps(0.3, luma);
		expect(r.reveal.slope).toBe(-1 / 0.1);
		expect(r.hole.slope + r.reveal.slope).toBe(0);
		expect(r.hole.intercept + r.reveal.intercept).toBeCloseTo(1, 12);
	});

	it('makes a hard edge from softness 0 that still ramps over one step of the map', () => {
		const hard = videoLumaRamps(0.5, { map: 'linear', softness: 0 });
		expect(Math.abs(hard.reveal.slope)).toBe(500);
		expect(videoLumaMix(0.49, 0.5, { map: 'linear', softness: 0 }).reveal).toBe(1);
		expect(videoLumaMix(0.51, 0.5, { map: 'linear', softness: 0 }).reveal).toBe(0);
	});

	it('evaluates the procedural maps where they should be 0 and 1', () => {
		const W = 200;
		const H = 100;
		expect(videoLumaMapValue({ map: 'linear' }, 0, 50, W, H)).toBeCloseTo(0);
		expect(videoLumaMapValue({ map: 'linear' }, 200, 50, W, H)).toBeCloseTo(1);
		expect(videoLumaMapValue({ map: 'linear', angle: 90 }, 100, 0, W, H)).toBeCloseTo(0);
		expect(videoLumaMapValue({ map: 'linear', angle: 180 }, 0, 50, W, H)).toBeCloseTo(1);
		expect(videoLumaMapValue({ map: 'radial' }, 100, 50, W, H)).toBe(0);
		expect(videoLumaMapValue({ map: 'radial' }, 0, 0, W, H)).toBeCloseTo(1);
		expect(videoLumaMapValue({ map: 'radial', center: [0, 0] }, 200, 100, W, H)).toBeCloseTo(1);
		expect(videoLumaMapValue({ map: 'diamond' }, 200, 100, W, H)).toBeCloseTo(1);
		expect(videoLumaMapValue({ map: 'diamond' }, 150, 50, W, H)).toBeCloseTo(50 / 150);
		// The clock starts at 12 and runs clockwise.
		expect(videoLumaMapValue({ map: 'angle' }, 100, 0, W, H)).toBeCloseTo(0);
		expect(videoLumaMapValue({ map: 'angle' }, 200, 50, W, H)).toBeCloseTo(0.25);
		expect(videoLumaMapValue({ map: 'angle' }, 100, 100, W, H)).toBeCloseTo(0.5);
		expect(videoLumaMapValue({ map: 'angle' }, 0, 50, W, H)).toBeCloseTo(0.75);
		expect(videoLumaMapValue({ map: 'angle', angle: 90 }, 200, 50, W, H)).toBeCloseTo(0);
		expect(videoLumaMapValue({ map: 'image', asset: 'x' }, 0, 0, W, H)).toBeNull();
	});

	it('makes deterministic, seeded noise spread evenly over 0–1', () => {
		const at = (seed: number) => Array.from({ length: 400 }, (_, i) => videoLumaNoise((i % 20) * 9.5 + 0.5, Math.floor(i / 20) * 4.5 + 0.5, 190, 6, 3, seed));
		expect(at(3)).toEqual(at(3));
		expect(at(3)).not.toEqual(at(4));
		const many = Array.from({ length: 4000 }, (_, i) => videoLumaNoise((i % 80) * 24 + 0.5, Math.floor(i / 80) * 21 + 0.5, 1920, 6, 3, 1 + (i % 3)));
		for (const v of many) expect(v >= 0 && v <= 1).toBe(true);
		// The logistic curve flattens the octaves' bell: each quarter of the range holds a fair share.
		for (let q = 0; q < 4; q++) {
			const share = many.filter((v) => v >= q / 4 && v < (q + 1) / 4).length / many.length;
			expect(share).toBeGreaterThan(0.12);
			expect(share).toBeLessThan(0.38);
		}
	});

	it('samples the grid at cell centres and caches it, and masks it as the ramps say', () => {
		const grid = videoLumaGridSize(1920, 1080);
		expect(grid).toEqual({ width: 256, height: 144 });
		expect(videoLumaGridSize(160, 90)).toEqual({ width: 160, height: 90 });
		const values = videoLumaMapGrid({ map: 'linear' }, 160, 90)!;
		expect(values).toHaveLength(160 * 90);
		expect(values[0]).toBe(Math.round((0.5 / 160) * 255));
		expect(videoLumaMapGrid({ map: 'linear' }, 160, 90)).toBe(values);
		const mask = videoLumaMask(values, 0.5, { map: 'linear', softness: 0.2 }, 'reveal');
		values.forEach((v, i) => expect(mask[i]).toBe(Math.round(255 * videoLumaMix(v / 255, 0.5, { map: 'linear', softness: 0.2 }).reveal)));
		expect(videoLumaMask(values, 0.5, { map: 'linear' }, 'border').every((x) => x === 0)).toBe(true);
	});
});

describe('luma map parsing', () => {
	it('parses a map and a transition, and names the path of what is wrong', () => {
		expect(parseVideoLumaMap({ map: 'noise', seed: 4, scale: 10, octaves: 2, softness: 0.2, borderWidth: 0.05, borderColor: '#FFCC00' }, 'luma')).toEqual({ map: 'noise', seed: 4, scale: 10, octaves: 2, softness: 0.2, borderWidth: 0.05, borderColor: '#ffcc00' });
		expect(parseVideoTransition({ type: 'luma-map', duration: 500, luma: { map: 'radial', center: [0.2, 0.8] } }, 't')).toEqual({ type: 'luma-map', duration: 500, luma: { map: 'radial', center: [0.2, 0.8] } });
		const bad: [unknown, string][] = [
			[{ map: 'swirl' }, 'luma.map must be one of "noise", "linear", "radial", "angle", "diamond", "image".'],
			[{ map: 'linear', seed: 2 }, 'luma.seed is only for "noise" maps (this one is "linear").'],
			[{ map: 'noise', centre: [0.5, 0.5] }, 'luma.centre is not a luma map field'],
			[{ map: 'image' }, 'luma.asset is required for an image map'],
			[{ map: 'noise', octaves: 2.5 }, 'luma.octaves must be a whole number.'],
			[{ map: 'noise', softness: 2 }, 'luma.softness must be between 0 and 1.'],
			[{ map: 'radial', center: [0.5] }, 'luma.center must be [x, y]'],
			[{ map: 'linear', borderColor: 'red' }, 'luma.borderColor must be a hex colour'],
			[{ map: 'linear', invert: 'yes' }, 'luma.invert must be true or false.']
		];
		for (const [v, message] of bad) expect(() => parseVideoLumaMap(v, 'luma')).toThrow(message);
		expect(() => parseVideoTransition({ type: 'wipe', duration: 500, luma: { map: 'noise' } }, 'clip.transition')).toThrow('clip.transition.luma is only for transitions of type "luma-map".');
		expect(() => parseVideoTransition({ type: 'luma-map', duration: 500, luma: { map: 'noise', seed: -1 } }, 'clip.transition')).toThrow('clip.transition.luma.seed must be between 0 and 999999.');
	});

	it('resolves defaults (the noise dissolve without a map) and recognises presets', () => {
		expect(resolveVideoLuma(undefined)).toEqual(resolveVideoLuma(VIDEO_LUMA_PRESETS['noise-dissolve'].luma));
		for (const name of VIDEO_LUMA_PRESET_NAMES) expect(videoLumaPresetOf(VIDEO_LUMA_PRESETS[name].luma)).toBe(name);
		expect(videoLumaPresetOf({ ...VIDEO_LUMA_PRESETS['soft-wipe'].luma, softness: 0.31 })).toBeNull();
	});
});

describe('luma-map frames', () => {
	const luma: VideoLumaMap = { map: 'linear', softness: 0.1, borderWidth: 0.1, borderSoftness: 0.05, borderColor: '#00ff00' };

	it('evaluates the incoming clip with a reveal and a border layer under it', () => {
		const frame = videoFrameAt(project(luma), 1000);
		expect(frame.layers.map((l) => [l.clip, l.luma?.part])).toEqual([
			['a', undefined],
			['transition:b', 'border'],
			['b', 'reveal']
		]);
		expect(frame.layers[1]).toMatchObject({ type: 'color', color: '#00ff00', rect: { x: 0, y: 0, width: 160, height: 90 } });
		expect(frame.layers[2].luma).toMatchObject({ progress: 0.5, luma: { map: 'linear', softness: 0.1 } });
		// No band without a width, nor at the ends.
		expect(videoFrameAt(project({ map: 'linear' }), 1000).layers.map((l) => l.clip)).toEqual(['a', 'b']);
		expect(videoFrameAt(project(luma), 1500).layers.map((l) => l.clip)).toEqual(['b']);
	});

	/** A canvas stand-in that records draws and keeps what is put into each canvas's pixels. */
	const fake = (log: string[], name: string, size: { w: number; h: number }, puts: Map<string, Uint8ClampedArray>): any => {
		const state: any = { canvas: { name }, globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', filter: 'none', font: '', textAlign: 'left', textBaseline: 'top', strokeStyle: '', lineWidth: 1 };
		return new Proxy(state, {
			get: (t: any, k: string) =>
				k in t
					? t[k]
					: (...args: any[]) => {
							if (k === 'fillRect' || k === 'drawImage') log.push(`${name}.${k}(${args.map((a) => (typeof a === 'number' ? Math.round(a * 10) / 10 : (a?.name ?? typeof a))).join(',')}) a=${Math.round(t.globalAlpha * 1000) / 1000} op=${t.globalCompositeOperation} fill=${t.fillStyle}`);
							if (k === 'getImageData') return { data: new Uint8ClampedArray(args[2] * args[3] * 4) };
							if (k === 'putImageData') puts.set(name, args[0].data);
							return k === 'measureText' ? { width: 10 } : undefined;
						},
			set: (t: any, k: string, v: unknown) => ((t[k] = v), true)
		});
	};
	const drawCanvas = (frame: ReturnType<typeof videoFrameAt>) => {
		const log: string[] = [];
		const puts = new Map<string, Uint8ClampedArray>();
		const masks: Uint8ClampedArray[] = [];
		const scratches = new Map<number, any>();
		drawVideoFrame(fake(log, 'main', { w: 160, h: 90 }, puts), frame, () => null, 1, {
			scratch: (w, h, slot) => {
				if (!scratches.has(slot)) scratches.set(slot, { canvas: { name: `s${slot}` }, ctx: fake(log, `s${slot}`, { w, h }, puts) });
				return scratches.get(slot);
			}
		});
		return { log, puts, masks };
	};

	/** The masks an SVG frame applies: each mask's map image decoded and run through its filter's ramps, by part. */
	const svgMasks = (svg: string) => {
		const images = new Map([...svg.matchAll(/<image id="([^"]+)" href="([^"]+)"/g)].map((m) => [m[1], m[2]]));
		const filters = new Map([...svg.matchAll(/<filter id="(lf[^"]+)"[^>]*>(.*?)<\/filter>/g)].map((m) => [m[1], m[2]]));
		const out: Record<string, number[]> = {};
		for (const m of svg.matchAll(/<mask id="(lm[^"]+)"[^>]*><use href="#([^"]+)" filter="url\(#([^)]+)\)"\/><\/mask>/g)) {
			const png = decodePng(parseDataUrl(images.get(m[2])!.replace(/&amp;/g, '&'))!.bytes, { keepGray: true });
			const grey = png.channels === 1 ? png.data : png.data.filter((_, i) => i % 4 === 0);
			const ramps = [...filters.get(m[3])!.matchAll(/<feFuncR type="linear" slope="([^"]+)" intercept="([^"]+)"\/>/g)].map((r) => ({ slope: Number(r[1]), intercept: Number(r[2]) }));
			const at = (r: { slope: number; intercept: number }, v: number) => Math.min(1, Math.max(0, r.slope * v + r.intercept));
			const part = new RegExp(`mask="url\\(#${m[1]}\\)" data-luma="(\\w+)"`).exec(svg)![1];
			out[part] = [...grey].map((g) => Math.round(255 * (ramps.length === 1 ? at(ramps[0], g / 255) : at(ramps[0], g / 255) * at(ramps[1], g / 255))));
		}
		return out;
	};

	for (const map of [{ map: 'linear' }, { map: 'noise', scale: 4, seed: 9 }, { map: 'angle', angle: 30 }, { map: 'radial', center: [0.3, 0.6], invert: true }, { map: 'diamond' }] as VideoLumaMap[]) {
		it(`masks the same on the canvas and in the SVG (${map.map})`, () => {
			const frame = videoFrameAt(project({ ...map, softness: 0.15, borderWidth: 0.08, borderSoftness: 0.1, borderColor: '#00ff0080' }), 900);
			const { log, puts } = drawCanvas(frame);
			const grid = videoLumaGridSize(160, 90);
			// Both masks are worked out on the map's grid and stretched over the frame with destination-in.
			expect(log.filter((l) => l.includes(`drawImage(s7000,0,0,${grid.width},${grid.height},0,0,160,90)`) && l.includes('op=destination-in'))).toHaveLength(2);
			expect(log.some((l) => l.startsWith('s1.fillRect(0,0,160,90)') && l.includes('fill=#00ff0080'))).toBe(true);
			const svg = videoFrameToSvg(frame);
			expect(svg).toContain('color-interpolation-filters="sRGB"');
			expect((svg.match(/<image id=/g) ?? []).length).toBe(1);
			const fromSvg = svgMasks(svg);
			expect(Object.keys(fromSvg).sort()).toEqual(['border', 'reveal']);
			// The canvas's last two mask puts are the border then the reveal: alpha of each grid pixel.
			const values = videoLumaMapGrid(frame.layers[2].luma!.luma, 160, 90)!;
			const canvasReveal = videoLumaMask(values, frame.layers[2].luma!.progress, frame.layers[2].luma!.luma, 'reveal');
			const put = puts.get('s7000')!;
			const alpha = [...put].filter((_, i) => i % 4 === 3);
			expect(alpha).toEqual([...canvasReveal]);
			// SVG and canvas agree to within the rounding of the product.
			let worst = 0;
			fromSvg.reveal.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - canvasReveal[i]))));
			const canvasBorder = videoLumaMask(values, frame.layers[1].luma!.progress, frame.layers[1].luma!.luma, 'border');
			fromSvg.border.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - canvasBorder[i]))));
			expect(worst).toBeLessThanOrEqual(1);
			expect(canvasReveal.some((x) => x === 255) && canvasReveal.some((x) => x === 0)).toBe(true);
			expect(canvasBorder.some((x) => x > 200)).toBe(true);
		});
	}

	it('falls back to a crossfade without scratch canvases or a map image', () => {
		const frame = videoFrameAt(project(luma), 1250);
		const log: string[] = [];
		drawVideoFrame(fake(log, 'main', { w: 160, h: 90 }, new Map()), frame, () => null);
		expect(log.filter((l) => l.includes('fill=#0000ff'))[0]).toContain('a=0.75');
		expect(log.some((l) => l.includes('fill=#00ff00'))).toBe(false);
		// An image map whose asset is missing draws as a crossfade in the SVG too.
		const svg = videoFrameToSvg(videoFrameAt(project({ map: 'image', asset: 'gone' }), 1250));
		expect(svg).toContain('<g opacity="0.75"><rect x="0" y="0" width="160" height="90" fill="#0000ff"/></g>');
	});

	it('reads an image map through a saturate-0 filter in the SVG', () => {
		const p = project({ map: 'image', asset: 'matte' }, { assets: [{ id: 'matte', kind: 'image', src: 'matte.png', width: 160, height: 90 }] });
		const svg = videoFrameToSvg(videoFrameAt(p, 1000));
		expect(svg).toContain('<image id="lmi1" href="matte.png" x="0" y="0" width="160" height="90" preserveAspectRatio="none"/>');
		expect(svg).toContain('<feColorMatrix type="saturate" values="0" result="v"/><feComponentTransfer in="v">');
	});
});

describe('luma-map ffmpeg export', () => {
	it('mixes on the composite through grid masks stretched over the frame', () => {
		const { filterComplex, notes } = toVideoFfmpeg(project({ map: 'noise', borderWidth: 0.05, borderColor: '#ffffff' }));
		expect(filterComplex).toContain('maskedmerge');
		expect(filterComplex).toContain("color=c=black:s=160x90:r=10:d=2,format=gray,geq=lum='if(lt(T,0.5),0,if(gte(T,1.5),255,");
		expect(filterComplex).toContain('scale=160:90:flags=bilinear');
		expect(notes.join(' ')).not.toContain('luma');
		const image = toVideoFfmpeg(project({ map: 'image', asset: 'matte' }, { assets: [{ id: 'matte', kind: 'image', src: 'matte.png', width: 160, height: 90 }] }));
		expect(image.args.join(' ')).toContain('-loop 1 -framerate 10 -t 2 -i matte.png');
		expect(image.notes.join(' ')).toContain('grey conversion');
	});

	it.skipIf(!hasFfmpeg)('computes the same mask values in geq as the canvas does', () => {
		const dir = mkdtempSync(join(tmpdir(), 'luma-'));
		for (const map of [{ map: 'noise', scale: 5, octaves: 3, seed: 3 }, { map: 'angle', angle: 45 }, { map: 'linear', angle: 30, invert: true }, { map: 'diamond', center: [0.2, 0.4] }] as VideoLumaMap[]) {
			const l: VideoLumaMap = { ...map, softness: 0.2, borderWidth: 0.1, borderSoftness: 0.1 };
			const W = 64;
			const H = 36;
			const value = videoLumaFfmpegMapExpr(l, '((X+0.5)*1)', '((Y+0.5)*1)', W, H)!;
			for (const part of ['reveal', 'border'] as const) {
				const raw = join(dir, `${map.map}-${part}.gray`);
				// The frame at T = 0.4 s of a 0–1 s sweep: progress 0.4.
				execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', `color=c=black:s=${W}x${H}:r=10:d=1,format=gray,geq=lum='${videoLumaFfmpegMaskExpr(l, part, value, 0, 1)}'`, '-vf', 'select=eq(n\\,4)', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', raw]);
				const got = readFileSync(raw);
				const want = videoLumaMask(videoLumaMapGrid(l, W, H)!, 0.4, l, part);
				let worst = 0;
				want.forEach((v, i) => (worst = Math.max(worst, Math.abs(v - got[i]))));
				expect(worst, `${map.map} ${part}`).toBeLessThanOrEqual(1);
			}
		}
	});

	it.skipIf(!hasFfmpeg)('renders the wipe, the border and both clips through ffmpeg', () => {
		const dir = mkdtempSync(join(tmpdir(), 'luma-'));
		const p = project({ map: 'linear', softness: 0.02, borderWidth: 0.12, borderSoftness: 0.02, borderColor: '#00ff00' });
		const cmd = toVideoFfmpeg(p, { output: join(dir, 'o.mp4') });
		const raw = join(dir, 'f.rgb');
		const graphArgs = cmd.args.slice(0, cmd.args.indexOf('-map'));
		// Frame 10 (1 s): halfway through the sweep.
		execFileSync('ffmpeg', ['-y', '-v', 'error', ...graphArgs, '-map', '[vout]', '-ss', '1', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw]);
		const px = readFileSync(raw);
		const at = (x: number, y: number) => [...px.subarray((y * 160 + x) * 3, (y * 160 + x) * 3 + 3)];
		const frame = videoFrameAt(p, 1000);
		const l = frame.layers[2].luma!;
		const mix = (x: number) => videoLumaMix(videoLumaMapValue(l.luma, x + 0.5, 45, 160, 90)!, l.progress, l.luma);
		const blueAt = [...Array(160).keys()].find((x) => mix(x).reveal < 0.5)!;
		const [r0, , b0] = at(Math.max(0, blueAt - 12), 45);
		expect(b0).toBeGreaterThan(180);
		expect(r0).toBeLessThan(60);
		const green = [...Array(160).keys()].filter((x) => mix(x).border > 0.9);
		expect(green.length).toBeGreaterThan(5);
		const [rg, gg, bg] = at(green[Math.floor(green.length / 2)], 45);
		expect(gg).toBeGreaterThan(180);
		expect(rg + bg).toBeLessThan(120);
		const [r1, , b1] = at(155, 45);
		expect(r1).toBeGreaterThan(180);
		expect(b1).toBeLessThan(60);
	});
});

describe('luma-map editing and tools', () => {
	const setup = (p = project(undefined)) => {
		const controller = new VideoEditorController({ project: p });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { namespace: '' }));
		const call = async (name: string, args: Record<string, unknown> = {}) => {
			const r = await registry.callTool(name, args);
			return { isError: !!r.isError, data: r.structuredContent as any, text: r.content.map((c: any) => c.text).join(' ') };
		};
		return { controller, call };
	};

	it('sets a preset, overrides its fields, and returns the resolved map', async () => {
		const { controller, call } = setup();
		const r = await call('set_video_transition', { clip: 'b', transition: { type: 'luma-map', duration: 800, preset: 'ink-bleed', luma: { seed: 42 } } });
		expect(r.isError).toBe(false);
		expect(r.data.luma).toMatchObject({ map: 'noise', seed: 42, scale: 3, octaves: 5, borderColor: '#111111' });
		expect(controller.getProject().tracks[0].clips[1].transition).toEqual({ type: 'luma-map', duration: 800, luma: { ...VIDEO_LUMA_PRESETS['ink-bleed'].luma, seed: 42 } });
		// Another kind of map than the preset's keeps the preset's edge and border.
		const ring = await call('set_video_transition', { clip: 'b', transition: { type: 'luma-map', duration: 800, preset: 'radial-border-wipe', luma: { map: 'diamond' } } });
		expect(ring.data.luma).toMatchObject({ map: 'diamond', borderWidth: 0.03, borderColor: '#ffffff' });
		// Without a preset or map: the noise dissolve.
		const plain = await call('set_video_transition', { clip: 'b', transition: { type: 'luma-map', duration: 800 } });
		expect(plain.data.luma).toEqual(resolveVideoLuma(VIDEO_LUMA_PRESETS['noise-dissolve'].luma));
		// One undo step each.
		controller.undo();
		expect(controller.getProject().tracks[0].clips[1].transition?.luma?.map).toBe('diamond');
	});

	it('refuses wrong arguments with errors that say how to fix them', async () => {
		const { call } = setup(project(undefined, { assets: [{ id: 'clip', kind: 'video', src: 'x.mp4', duration: 5000 }] }));
		const cases: [Record<string, unknown>, string][] = [
			[{ type: 'wipe', duration: 500, preset: 'soft-wipe' }, '"preset" is only for luma-map transitions'],
			[{ type: 'luma-map', duration: 500, preset: 'swirl' }, 'preset'],
			[{ type: 'luma-map', duration: 500, luma: { map: 'linear', seed: 3 } }, 'transition.luma.seed is only for "noise" maps'],
			[{ type: 'luma-map', duration: 500, luma: { map: 'noise', borderColor: 'green' } }, 'borderColor'],
			[{ type: 'luma-map', duration: 500, luma: { map: 'image', asset: 'nope' } }, 'There is no asset "nope"'],
			[{ type: 'luma-map', duration: 500, luma: { map: 'image', asset: 'clip' } }, 'must be an image'],
			[{ type: 'luma-map', duration: 500, luma: { map: 'noise', softness: 3 } }, 'softness']
		];
		for (const [transition, message] of cases) {
			const r = await call('set_video_transition', { clip: 'b', transition });
			expect(r.isError, JSON.stringify(transition)).toBe(true);
			expect(r.text).toContain(message);
		}
	});

	it('keeps an image map in the project: checked, and its asset cannot be removed', async () => {
		const { controller, call } = setup(project(undefined, { assets: [{ id: 'matte', kind: 'image', src: 'matte.png' }] }));
		expect((await call('set_video_transition', { clip: 'b', transition: { type: 'luma-map', duration: 500, luma: { map: 'image', asset: 'matte' } } })).isError).toBe(false);
		const removed = await call('remove_video_asset', { asset: 'matte' });
		expect(removed.isError).toBe(true);
		expect(removed.text).toContain('luma map of the transition into "b"');
		expect(checkVideoProject(controller.getProject()).some((i) => i.code === 'unused-asset')).toBe(false);
		const broken = project({ map: 'image', asset: 'gone' });
		expect(checkVideoProject(broken).find((i) => i.code === 'missing-asset')?.message).toContain('luma-map transition into "b" reads asset "gone"');
	});

	it('lists the presets and map kinds', async () => {
		const { call } = setup();
		const r = await call('list_video_transition_presets');
		expect(r.data.presets.map((p: any) => p.preset)).toEqual([...VIDEO_LUMA_PRESET_NAMES]);
		expect(r.data.maps.find((m: any) => m.map === 'noise').fields).toEqual(['seed', 'scale', 'octaves', 'invert', 'softness', 'borderWidth', 'borderSoftness', 'borderColor']);
	});

	it('changes type, preset and map kind for the inspectors', () => {
		const t = videoTransitionWithType({ type: 'wipe', duration: 700, direction: 'left' }, 'luma-map', 500);
		expect(t).toEqual({ type: 'luma-map', duration: 700, direction: 'left', luma: VIDEO_LUMA_PRESETS['noise-dissolve'].luma });
		expect(videoTransitionWithType(t, 'crossfade', 500)).toEqual({ type: 'crossfade', duration: 700, direction: 'left' });
		const ring = videoLumaTransitionWith(t, { preset: 'radial-border-wipe' });
		expect(ring.luma).toEqual(VIDEO_LUMA_PRESETS['radial-border-wipe'].luma);
		expect(videoLumaTransitionWith(ring, { map: 'image', asset: 'matte' }).luma).toEqual({ map: 'image', asset: 'matte', softness: 0.02, borderWidth: 0.03, borderSoftness: 0.2, borderColor: '#ffffff' });
		expect(videoLumaTransitionWith(ring, { patch: { borderWidth: undefined, softness: 0.4 } }).luma).toEqual({ map: 'radial', softness: 0.4, borderSoftness: 0.2, borderColor: '#ffffff' });
		expect(() => parseVideoTransition(videoLumaTransitionWith(ring, { map: 'noise' }), 't')).not.toThrow();
	});

	it('keeps procedural map images small and cached', () => {
		const url = videoLumaMapDataUrl({ map: 'linear' }, 1920, 1080)!;
		expect(url.startsWith('data:image/png;base64,')).toBe(true);
		expect(videoLumaMapDataUrl({ map: 'linear' }, 1920, 1080)).toBe(url);
		expect(url.length).toBeLessThan(20000);
		expect(videoLumaMapDataUrl({ map: 'image', asset: 'x' }, 10, 10)).toBeNull();
	});
});
