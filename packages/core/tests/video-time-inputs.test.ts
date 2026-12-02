import { describe, expect, it } from 'vitest';
import { ManualClock } from '../src/animation/clock';
import { ToolRegistry } from '../src/tools';
import { createVideoEditorToolProvider, formatVideoTimecode, parseVideoTime, VideoEditorController, VIDEO_TIME_PATTERN } from '../src/video-editor';

describe('parseVideoTime (#509)', () => {
	it('passes numbers through and reads seconds, frames and milliseconds', () => {
		expect(parseVideoTime(1234, 30)).toBe(1234);
		expect(parseVideoTime('12.5s', 30)).toBe(12500);
		expect(parseVideoTime('90f', 30)).toBe(3000);
		expect(parseVideoTime('12f', 24)).toBe(500);
		expect(parseVideoTime('250ms', 30)).toBe(250);
		expect(parseVideoTime(' 250 ', 30)).toBe(250);
		expect(parseVideoTime('-12f', 24)).toBe(-500);
		expect(parseVideoTime('+1s', 24)).toBe(1000);
	});

	it('reads SMPTE timecode and clock time at the project fps', () => {
		expect(parseVideoTime('00:00:12:05', 25)).toBe(12200);
		expect(parseVideoTime('01:00:00:00', 24)).toBe(3_600_000);
		expect(parseVideoTime('00:01:02', 30)).toBe(62000);
		expect(parseVideoTime('00:00:12.500', 30)).toBe(12500);
		// NTSC: frames at the exact 30000/1001 rate.
		expect(parseVideoTime('00:00:01:00', 29.97)).toBeCloseTo(1001, 6);
	});

	it('round-trips the timecode formatVideoTimecode writes, drop-frame included', () => {
		for (const fps of [24, 25, 30, 29.97, 59.94]) {
			for (const frame of [0, 1, 29, 1799, 1800, 1801, 17982, 17983, 107892, 215784]) {
				const ms = (frame * 1000 * (Math.round(fps) === fps ? 1 : 1001 / 1000)) / Math.round(fps);
				const tc = formatVideoTimecode(ms, fps);
				expect(formatVideoTimecode(parseVideoTime(tc, fps), fps), `${tc} @ ${fps}`).toBe(tc);
			}
		}
		// Drop-frame skips ;00 and ;01 at minute 1 (not minute 10).
		expect(parseVideoTime('00:01:00;02', 29.97)).toBeCloseTo((1800 * 1001) / 30, 6);
		expect(parseVideoTime('00:10:00;00', 29.97)).toBeCloseTo((17982 * 1001) / 30, 6);
	});

	it('refuses what it cannot read, saying what it accepts', () => {
		expect(() => parseVideoTime('soon', 30)).toThrow(/is not a time\. Give milliseconds \(12500\), seconds \("12.5s"\), frames \("375f"\)/);
		expect(() => parseVideoTime('00:00:01:30', 30)).toThrow(/frame 30, but there are 30 frames a second \(00 to 29\)/);
		expect(() => parseVideoTime('00:61:00:00', 30)).toThrow(/minutes or seconds past 59/);
		expect(() => parseVideoTime('00:00:01;00', 25)).toThrow(/drop-frame timecode \(";"\), which only 29.97 and 59.94 fps have/);
		expect(() => parseVideoTime('00:01:00;00', 29.97)).toThrow(/names a frame drop-frame timecode skips/);
	});

	it('VIDEO_TIME_PATTERN matches what parseVideoTime reads', () => {
		const re = new RegExp(VIDEO_TIME_PATTERN, 'u');
		for (const ok of ['12', '12.5s', '375f', '250ms', '-3f', '00:00:12:15', '00:00:12;15', '00:00:12.500', '1:02:03']) expect(re.test(ok), ok).toBe(true);
		for (const bad of ['soon', '12x', '1:2', '', '--1']) expect(re.test(bad), bad).toBe(false);
	});
});

describe('video tools take timecode, frames and seconds (#509)', () => {
	const setup = async () => {
		const controller = new VideoEditorController({ clock: new ManualClock() });
		const registry = new ToolRegistry({ validateArguments: true });
		registry.register(createVideoEditorToolProvider(controller));
		const call = async (name: string, args: Record<string, unknown>) => {
			const r = await registry.callTool(`video__${name}`, args);
			if (r.isError) throw new Error(`${name}: ${JSON.stringify(r.content)}`);
			return r.structuredContent as any;
		};
		await call('set_video_settings', { fps: 25 });
		await call('add_video_asset', { kind: 'video', src: 'a.mp4', duration: 30000 });
		return { registry, call, controller };
	};

	it('reads string times in nested and top-level arguments, and signed offsets', async () => {
		const { call, controller } = await setup();
		const added = await call('add_video_clip', { track: 'v1', clip: { type: 'media', asset: 'a', in: '00:00:02:00', duration: '10s', start: '25f' } });
		expect(added.clip).toMatchObject({ start: 1000, end: 11000, source: { in: 2000 } });
		const split = await call('split_video_clip', { clip: added.clip.id, at: '00:00:06:00' });
		expect(JSON.stringify(split)).toContain('6000');
		const slipped = await call('slip_video_clip', { clip: added.clip.id, delta: '-25f' });
		expect(JSON.stringify(slipped)).toMatch(/1000/);
		await call('add_video_marker', { time: '00:00:03.500', label: 'Here' });
		expect(controller.getProject().markers?.[0]).toMatchObject({ time: 3500, label: 'Here' });
	});

	it('refuses bad times before changing anything, with a message the model can act on', async () => {
		const { registry, controller } = await setup();
		const before = JSON.stringify(controller.getProject());
		const schemaFail = await registry.callTool('video__add_video_marker', { time: 'soon', label: 'x' });
		expect(schemaFail.isError).toBe(true);
		const frameFail = await registry.callTool('video__add_video_marker', { time: '00:00:01:25', label: 'x' });
		expect(frameFail.isError).toBe(true);
		expect((frameFail.content[0] as any).text).toMatch(/frame 25, but there are 25 frames a second/);
		const negative = await registry.callTool('video__add_video_marker', { time: '-1s', label: 'x' });
		expect(negative.isError).toBe(true);
		expect(JSON.stringify(controller.getProject())).toBe(before);
	});

	it('describes the string forms on time arguments', async () => {
		const { registry } = await setup();
		const tool = registry.listTools().tools.find((t) => t.name === 'video__split_video_clip')!;
		const at = (tool.inputSchema as any).properties.at;
		expect(at.description).toMatch(/milliseconds, or a string: seconds \("12.5s"\), frames \("375f"\), SMPTE timecode/);
		expect(at.anyOf.map((b: { type: string }) => b.type)).toEqual(['number', 'string']);
	});
});
