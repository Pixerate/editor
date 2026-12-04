// Frame styling and aspect presets (#555): layout maths, the SVG / canvas / ffmpeg renders, and the tools.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ToolRegistry } from '../src/tools';
import {
	createVideoEditorToolProvider,
	drawVideoFrame,
	parseVideoProject,
	resolveVideoFrameStyle,
	toVideoFfmpeg,
	videoAspectSize,
	videoContentFraction,
	videoContactSheetSvg,
	videoFrameAt,
	videoFrameOutputSize,
	videoFrameToSvg,
	videoGradientEnds,
	VideoEditorController,
	type VideoFrameStyle,
	type VideoProject
} from '../src/video-editor';

const project = (frame?: VideoFrameStyle, extra: Record<string, unknown> = {}): VideoProject =>
	parseVideoProject({
		version: 1,
		width: 1920,
		height: 1080,
		fps: 30,
		background: '#111111',
		...(frame ? { frame } : {}),
		assets: [],
		tracks: [{ id: 'v1', kind: 'video', clips: [{ id: 'a', type: 'color', color: '#ff0000', start: 0, duration: 1000 }] }],
		...extra
	});

describe('frame layout', () => {
	it('sizes the output from an aspect preset, keeping the longer side, or the project plus padding', () => {
		const p = project();
		expect(videoAspectSize(p, '16:9')).toEqual({ width: 1920, height: 1080 });
		expect(videoAspectSize(p, '9:16')).toEqual({ width: 1080, height: 1920 });
		expect(videoAspectSize(p, '1:1')).toEqual({ width: 1920, height: 1920 });
		expect(videoAspectSize(p, '4:5')).toEqual({ width: 1536, height: 1920 });
		// auto: 0.1 of the output's shorter side on each edge, so the picture keeps its size.
		const auto = videoAspectSize(p, 'auto', 0.1);
		expect(auto).toEqual({ width: 2190, height: 1350 });
		const style = resolveVideoFrameStyle(project({ aspect: 'auto', padding: 0.1 }))!;
		expect(style.content).toEqual({ x: 135, y: 135, width: 1920, height: 1080 });
	});

	it('fits the picture inside the padding, centred, without cropping it', () => {
		const style = resolveVideoFrameStyle(project({ aspect: '9:16', padding: 0.05, cornerRadius: 24 }))!;
		expect({ width: style.width, height: style.height }).toEqual({ width: 1080, height: 1920 });
		// 1080 wide less 54 px each side; the 16:9 picture keeps its shape, centred vertically.
		expect(style.content).toEqual({ x: 54, y: 686.63, width: 972, height: 546.75 });
		expect(style.cornerRadius).toBe(24);
		// Radius is clamped to half the picture's shorter side.
		expect(resolveVideoFrameStyle(project({ cornerRadius: 4000 }))!.cornerRadius).toBe(540);
		expect(videoContentFraction(project({ aspect: '9:16', padding: 0.05 }))).toEqual({ left: 0.05, top: 686.63 / 1920, width: 0.9, height: 546.75 / 1920 });
		expect(videoContentFraction(project())).toEqual({ left: 0, top: 0, width: 1, height: 1 });
	});

	it('resolves the shadow, inset and background with defaults', () => {
		const style = resolveVideoFrameStyle(project({ shadow: {}, inset: { width: 2, color: '#ffffff' } }))!;
		expect(style.shadow).toEqual({ color: '#000000', opacity: 0.5, dx: 0, dy: 16, blur: 32 });
		expect(style.inset).toEqual({ width: 2, color: '#ffffff' });
		expect(style.background).toEqual({ type: 'color', color: '#111111' });
		expect(resolveVideoFrameStyle(project({ background: { type: 'gradient', from: '#000', to: '#fff' } }))!.background).toEqual({ type: 'gradient', from: '#000', to: '#fff', angle: 135 });
		expect(videoGradientEnds(90)).toEqual({ x1: 0, y1: 0.5, x2: 1, y2: 0.5 });
		expect(resolveVideoFrameStyle(project())).toBeNull();
		expect(videoFrameOutputSize(project({ width: 1000, height: 1000 }))).toEqual({ width: 1000, height: 1000 });
	});

	it('refuses a bad style with the field and what it takes', () => {
		expect(() => project({ aspect: '2:1' as never })).toThrow(/frame\.aspect must be one of "16:9"/);
		expect(() => project({ padding: 0.6 })).toThrow(/frame\.padding must be between 0 and 0\.45/);
		expect(() => project({ aspect: '1:1', width: 500 })).toThrow(/frame\.aspect sets the output size/);
		expect(() => project({ background: { type: 'gradient', from: '#000' } as never })).toThrow(/needs "from" and "to" colours/);
		expect(() => project({ shadow: { size: 3 } as never })).toThrow(/frame\.shadow\.size is not a field here/);
		expect(() => project({ inset: { color: '#fff' } as never })).toThrow(/frame\.inset\.width is needed/);
	});
});

describe('frame rendering', () => {
	const styled = project({ aspect: '1:1', padding: 0.1, cornerRadius: 40, shadow: { blur: 20 }, inset: { width: 4, color: '#ffffff' }, background: { type: 'gradient', from: '#0000ff', to: '#00ff00' } });

	it('wraps the composition in the style in SVG', () => {
		const svg = videoFrameToSvg(videoFrameAt(styled, 0));
		expect(svg).toMatch(/^<svg xmlns="http:\/\/www.w3.org\/2000\/svg" viewBox="0 0 1920 1920"/);
		expect(svg).toContain('<linearGradient id="vf-bg"');
		expect(svg).toContain('<clipPath id="vf-clip"><rect x="192" y="528" width="1536" height="864" rx="40"/>');
		expect(svg).toContain('<svg x="192" y="528" width="1536" height="864" viewBox="0 0 1920 1080" preserveAspectRatio="none">');
		expect(svg).toContain('filter="url(#vf-shadow)"');
		expect(svg).toContain('stroke="#ffffff" stroke-width="4"');
		// The contact sheet keeps the output's shape.
		expect(videoContactSheetSvg(styled, [0], { columns: 1, width: 100 })).toContain('width="100" height="100"');
	});

	it('draws the composition into its rect on the canvas, through a scratch canvas', () => {
		const calls: string[] = [];
		const fake = (): any =>
			new Proxy(
				{ canvas: {}, globalAlpha: 1, globalCompositeOperation: 'source-over', fillStyle: '', filter: 'none', font: '', textAlign: 'left', textBaseline: 'top', strokeStyle: '', lineWidth: 1 },
				{
					get: (t: any, k: string) =>
						k in t
							? t[k]
							: (...args: unknown[]) => {
									calls.push(`${k}(${args.map((a) => (typeof a === 'number' ? Math.round(a) : typeof a)).join(',')})`);
									return k === 'createLinearGradient' ? { addColorStop: () => {} } : undefined;
								},
					set: (t: any, k: string, v: unknown) => ((t[k] = v), true)
				}
			);
		const scratch = { canvas: { scratch: true } as unknown as CanvasImageSource, ctx: fake() };
		const sizes: number[][] = [];
		drawVideoFrame(fake(), videoFrameAt(styled, 0), () => null, 0.5, { scratch: (w, h, slot) => (sizes.push([w, h, slot]), scratch) });
		// The composition is drawn at the content rect's resolution (1536 × 864 at half scale).
		expect(sizes).toContainEqual([768, 432, 9000]);
		expect(calls).toContain('createLinearGradient(281,281,1639,1639)');
		expect(calls).toContain('drawImage(object,0,0,768,432,192,528,1536,864)');
		expect(calls.filter((c) => c.startsWith('arcTo')).length).toBeGreaterThanOrEqual(8);
		expect(calls).toContain('stroke()');
	});

	it('exports the style through ffmpeg, which renders it', () => {
		const { args, filterComplex } = toVideoFfmpeg(styled, { output: 'out.mp4' });
		expect(filterComplex).toContain('scale=1536:864,format=yuva420p,drawbox=');
		expect(filterComplex).toContain('gradients=s=1920x1920');
		expect(filterComplex).toContain('[vf_bg][vf_shadow]overlay=');
		expect(filterComplex).toMatch(/\[vf_under\]\[vf_content\]overlay=x=192:y=528,format=yuv420p\[vout\]$/);
		const plain = toVideoFfmpeg(project()).filterComplex;
		expect(plain).not.toContain('vf_');
		let ffmpeg = true;
		try {
			execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' });
		} catch {
			ffmpeg = false;
		}
		if (!ffmpeg) return;
		// A small render: the corners are background, the centre the red picture.
		const dir = mkdtempSync(join(tmpdir(), 'vf-'));
		const small = project({ aspect: '1:1', padding: 0.1, cornerRadius: 12, shadow: { blur: 6 }, background: '#0000ff' }, { width: 160, height: 90 });
		const raw = join(dir, 'f.rgb');
		const cmd = toVideoFfmpeg(small, { output: join(dir, 'o.mp4') });
		const graphArgs = cmd.args.slice(0, cmd.args.indexOf('-map'));
		execFileSync('ffmpeg', ['-y', ...graphArgs.slice(1), '-map', '[vout]', '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', raw], { stdio: 'ignore' });
		const px = readFileSync(raw);
		const at = (x: number, y: number) => [...px.subarray((y * 160 + x) * 3, (y * 160 + x) * 3 + 3)];
		expect(px.length).toBe(160 * 160 * 3);
		const [r0, , b0] = at(2, 2);
		expect(b0).toBeGreaterThan(180);
		expect(r0).toBeLessThan(60);
		const [r1, g1, b1] = at(80, 80);
		expect(r1).toBeGreaterThan(180);
		expect(g1 + b1).toBeLessThan(120);
		writeFileSync(join(dir, 'done'), '');
	});
});

describe('frame style tools', () => {
	const setup = () => {
		const controller = new VideoEditorController({ project: project() });
		const registry = new ToolRegistry();
		registry.register(createVideoEditorToolProvider(controller, { namespace: '' }));
		const call = async (name: string, args: Record<string, unknown> = {}) => {
			const r = await registry.callTool(name, args);
			return { isError: !!r.isError, data: r.structuredContent as any, text: r.content.map((c: any) => c.text).join(' ') };
		};
		return { controller, call };
	};

	it('lists the aspect presets with the sizes they give', async () => {
		const { call } = setup();
		const { data } = await call('list_video_aspect_presets');
		expect(data.current).toBeNull();
		expect(data.presets.find((p: any) => p.aspect === '9:16')).toEqual({ aspect: '9:16', label: '9:16 (Reels, Shorts, TikTok)', width: 1080, height: 1920 });
		expect(data.presets.map((p: any) => p.aspect)).toEqual(['16:9', '1:1', '4:3', '9:16', '3:4', '4:5', 'auto']);
	});

	it('sets, merges and clears the style, one undo step each, returning what it makes', async () => {
		const { controller, call } = setup();
		const set = await call('set_video_frame_style', { aspect: '9:16', padding: 0.05, cornerRadius: 24, shadow: { blur: 40 }, background: { type: 'gradient', from: '#1e3a8a', to: '#9333ea' } });
		expect(set.isError).toBe(false);
		expect(set.data).toMatchObject({
			frame: { aspect: '9:16', padding: 0.05, cornerRadius: 24, shadow: { blur: 40 }, background: { type: 'gradient', from: '#1e3a8a', to: '#9333ea' } },
			output: { width: 1080, height: 1920 },
			content: { x: 54, y: 686.63, width: 972, height: 546.75 }
		});
		const merged = await call('set_video_frame_style', { shadow: { intensity: 0.3 }, cornerRadius: null });
		expect(merged.data.frame).toEqual({ aspect: '9:16', padding: 0.05, shadow: { blur: 40, intensity: 0.3 }, background: { type: 'gradient', from: '#1e3a8a', to: '#9333ea' } });
		const custom = await call('set_video_frame_style', { width: 1200, height: 800 });
		expect(custom.data.frame.aspect).toBeUndefined();
		expect(custom.data.output).toEqual({ width: 1200, height: 800 });
		expect((await call('get_video_project')).data.output).toEqual({ width: 1200, height: 800 });
		controller.undo();
		expect(controller.getProject().frame?.aspect).toBe('9:16');
		const cleared = await call('set_video_frame_style', { clear: true });
		expect(cleared.data).toMatchObject({ frame: null, output: { width: 1920, height: 1080 }, content: { x: 0, y: 0, width: 1920, height: 1080 } });
		expect(controller.getProject().frame).toBeUndefined();
	});

	it('refuses bad requests without changing anything', async () => {
		const { controller, call } = setup();
		expect((await call('set_video_frame_style', {})).text).toMatch(/Give at least one of aspect/);
		expect((await call('set_video_frame_style', { clear: true })).text).toMatch(/no frame style to clear/);
		expect((await call('set_video_frame_style', { width: 1000 })).text).toMatch(/Give both width and height/);
		expect((await call('set_video_frame_style', { aspect: '2:1' })).isError).toBe(true);
		expect((await call('set_video_frame_style', { background: { type: 'image' } })).isError).toBe(true);
		await call('set_video_frame_style', { padding: 0.1 });
		expect((await call('set_video_frame_style', { clear: true, padding: 0.2 })).text).toMatch(/give it alone/);
		expect(controller.getProject().frame).toEqual({ padding: 0.1 });
	});
});
