// Property tests over the video edit model (#509): what a split, slip there-and-back and undo
// leave behind, on clips with speed ramps (time remaps), keyframes and compound (nested sequence)
// clips. The edit-sequence properties for overlaps and insert/extract are in
// video-editor-pro-edits.test.ts.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { ManualClock } from '../src/animation/clock';
import { applyVideoEdits, parseVideoProject, videoClipEnd, videoFrameAt, VideoEditorController, type VideoClip, type VideoEdit, type VideoKey, type VideoProject } from '../src/video-editor';

const FPS = 25;
const FRAME = 1000 / FPS;
const frames = (min: number, max: number) => fc.integer({ min, max }).map((f) => f * FRAME);
const ease = fc.constantFrom<VideoKey['ease']>(undefined, 'ease-in', 'ease-out', 'ease-in-out', [0.2, 0, 0.1, 1]);

/** A never-backwards ramp over `duration`: keys at clip times, values rising (or flat: a freeze). */
const rampArb = (duration: number) =>
	fc.array(fc.record({ at: fc.double({ min: 0.05, max: 0.95, noNaN: true }), speed: fc.constantFrom(0, 0.5, 1, 2, 3), ease }), { minLength: 1, maxLength: 3 }).map((parts) => {
		const times = [...new Set(parts.map((p) => Math.round((p.at * duration) / FRAME) * FRAME))].filter((t) => t > 0 && t < duration).sort((a, b) => a - b);
		const keys: VideoKey[] = [{ t: 0, v: 0, ease: parts[0].ease }];
		let v = 0;
		let last = 0;
		[...times, duration].forEach((t, i) => {
			v += (t - last) * parts[i % parts.length].speed;
			last = t;
			keys.push({ t, v, ...(parts[(i + 1) % parts.length].ease ? { ease: parts[(i + 1) % parts.length].ease } : {}) });
		});
		return keys;
	});

const keysArb = (duration: number, min: number, max: number) =>
	fc.array(fc.record({ t: frames(0, Math.round(duration / FRAME)), v: fc.integer({ min: min * 100, max: max * 100 }).map((x) => x / 100), ease }), { minLength: 1, maxLength: 4 }).map((ks) => {
		const seen = new Set<number>();
		return ks.filter((k) => !seen.has(k.t) && seen.add(k.t)).sort((a, b) => a.t - b.t).map((k) => (k.ease ? k : { t: k.t, v: k.v }));
	});

/**
 * A project with, on v1, a media clip (optionally ramped and keyframed) then a compound clip that
 * plays a sequence of a colour clip and another media clip; audio from the media on a1.
 */
const projectArb = fc
	.record({ length: frames(10, 120), compoundLength: frames(10, 80), in: frames(0, 200), seqIn: frames(0, 40), gap: frames(0, 20) })
	.chain((base) =>
		fc.record({
			base: fc.constant(base),
			ramp: fc.option(rampArb(base.length), { nil: undefined }),
			opacity: fc.option(keysArb(base.length, 0, 1), { nil: undefined }),
			x: fc.option(keysArb(base.length, -200, 200), { nil: undefined }),
			volume: fc.option(keysArb(base.length, 0, 2), { nil: undefined })
		})
	)
	.map(({ base, ramp, opacity, x, volume }): VideoProject => {
		const media: Record<string, unknown> = { type: 'media', id: 'm', asset: 'film', in: base.in, start: 0, duration: base.length };
		if (ramp) media.timeRemap = { keys: ramp };
		if (opacity) media.opacity = { keys: opacity };
		if (x) media.transform = { x: { keys: x } };
		if (volume) media.volume = { keys: volume };
		const compoundStart = base.length + base.gap;
		return parseVideoProject({
			width: 320,
			height: 180,
			fps: FPS,
			assets: [{ id: 'film', kind: 'video', src: 'film.mp4', duration: 600000, width: 320, height: 180 }],
			sequences: [
				{
					id: 's1',
					tracks: [
						{ id: 'sv', kind: 'video', clips: [{ type: 'color', id: 'sc', color: '#0f0', start: 0, duration: 1200 }, { type: 'media', id: 'sm', asset: 'film', in: 5000, start: 1200, duration: 4000 }] },
						{ id: 'sa', kind: 'audio', clips: [{ type: 'media', id: 'sma', asset: 'film', in: 5000, start: 1200, duration: 4000 }] }
					]
				}
			],
			tracks: [
				{ id: 'v1', kind: 'video', clips: [media, { type: 'sequence', id: 'q', sequence: 's1', in: base.seqIn, start: compoundStart, duration: base.compoundLength }] },
				{ id: 'a1', kind: 'audio', clips: [] }
			]
		});
	});

/**
 * Whether `a` and `b` match, numbers within `tol`. A split stores its eases' control points to 6
 * decimals, so source times on a long ramp can move by a fraction of a millisecond: far below a frame.
 */
function close(a: unknown, b: unknown, tol = 0.05, path = ''): string | null {
	if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= tol ? null : `${path}: ${a} vs ${b}`;
	if (Array.isArray(a) && Array.isArray(b)) {
		if (a.length !== b.length) return `${path}: ${a.length} items vs ${b.length}`;
		for (let i = 0; i < a.length; i++) {
			const d = close(a[i], b[i], tol, `${path}[${i}]`);
			if (d) return d;
		}
		return null;
	}
	if (a && b && typeof a === 'object' && typeof b === 'object') {
		const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
		for (const k of keys) {
			const d = close((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k], tol, `${path}.${k}`);
			if (d) return d;
		}
		return null;
	}
	return Object.is(a, b) ? null : `${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`;
}

/** What plays at `t` with clip ids left out (a split renames the right part). */
const seen = (p: VideoProject, t: number) => {
	const strip = (o: Record<string, unknown>) => {
		const { clip: _clip, ...rest } = o;
		return Object.fromEntries(Object.entries(rest).map(([k, v]) => [k, Array.isArray(v) ? v.map((x) => (x && typeof x === 'object' ? strip(x as Record<string, unknown>) : x)) : v]));
	};
	const f = videoFrameAt(p, t);
	return { layers: f.layers.map((l) => strip(l as unknown as Record<string, unknown>)), audio: f.audio.map((a) => strip(a as unknown as Record<string, unknown>)) };
};
const clipsOf = (p: VideoProject) => p.tracks.flatMap((t) => t.clips);
/** The project with `in: 0` written out where it was left to its default (the same clip). */
const withIns = (p: VideoProject): VideoProject => ({ ...p, tracks: p.tracks.map((t) => ({ ...t, clips: t.clips.map((c) => ('in' in c || c.type === 'media' || c.type === 'sequence' ? { ...c, in: (c as { in?: number }).in ?? 0 } : c) as VideoClip) })) });

describe('video edit properties (#509)', () => {
	it('splitting a ramped, keyframed or compound clip anywhere inside it changes nothing that plays', () => {
		fc.assert(
			fc.property(projectArb, fc.constantFrom('m', 'q'), fc.double({ min: 0.01, max: 0.99, noNaN: true }), (p, id, where) => {
				const clip = clipsOf(p).find((c) => c.id === id)!;
				const at = clip.start + Math.max(1, Math.min(Math.round((clip.duration * where) / FRAME), Math.round(clip.duration / FRAME) - 1)) * FRAME;
				if (!(at > clip.start && at < videoClipEnd(clip))) return;
				const r = applyVideoEdits(p, { op: 'split_clip', clip: id, at });
				if (!r.ok) throw new Error(r.error);
				expect(clipsOf(r.project).length).toBe(clipsOf(p).length + 1);
				// Every frame, both sides of the cut, the cut frame included.
				const end = Math.max(...clipsOf(p).map(videoClipEnd));
				for (let t = 0; t < end; t += FRAME) expect(close(seen(r.project, t), seen(p, t)), `t=${t} split ${id} at ${at}`).toBeNull();
			}),
			{ numRuns: 150 }
		);
	});

	it('slipping a clip and slipping it back restores it when nothing was clamped', () => {
		fc.assert(
			fc.property(projectArb, fc.constantFrom('m', 'q'), frames(-30, 30), (p, id, delta) => {
				const there = applyVideoEdits(p, { op: 'slip_clip', clip: id, delta });
				if (!there.ok) return;
				const inOf = (q: VideoProject) => (clipsOf(q).find((c) => c.id === id) as { in?: number }).in ?? 0;
				const moved = inOf(there.project) - inOf(p);
				if (moved === 0) return;
				const back = applyVideoEdits(there.project, { op: 'slip_clip', clip: id, delta: -moved });
				if (!back.ok) throw new Error(back.error);
				expect(withIns(back.project)).toEqual(withIns(p));
			}),
			{ numRuns: 150 }
		);
	});

	it('undo walks any sequence of edits back to the start, and redo forward to the end', () => {
		const editArb = (p: VideoProject): fc.Arbitrary<VideoEdit> => {
			const ids = clipsOf(p).map((c) => c.id);
			return fc.oneof(
				fc.record({ id: fc.constantFrom(...ids), at: frames(1, 200) }).map(({ id, at }): VideoEdit => ({ op: 'split_clip', clip: id, at })),
				fc.record({ id: fc.constantFrom(...ids), delta: frames(-20, 20) }).map(({ id, delta }): VideoEdit => ({ op: 'slip_clip', clip: id, delta })),
				fc.record({ id: fc.constantFrom(...ids), start: frames(0, 300) }).map(({ id, start }): VideoEdit => ({ op: 'move_clip', clip: id, start, mode: 'overwrite' })),
				fc.record({ id: fc.constantFrom(...ids), edge: fc.constantFrom<'start' | 'end'>('start', 'end'), to: frames(0, 300), ripple: fc.boolean() }).map(({ id, edge, to, ripple }): VideoEdit => ({ op: 'trim_clip', clip: id, edge, to, ripple })),
				fc.record({ from: frames(0, 150), length: frames(1, 40) }).map(({ from, length }): VideoEdit => ({ op: 'extract_range', from, to: from + length })),
				fc.record({ id: fc.constantFrom(...ids), keys: keysArb(1000, 0, 1) }).map(({ id, keys }): VideoEdit => ({ op: 'set_keyframes', clip: id, property: 'opacity', keys })),
				rampArb(1000).map((keys): VideoEdit => ({ op: 'set_time_remap', clip: 'm', keys })),
				fc.constant<VideoEdit>({ op: 'set_time_remap', clip: 'm', keys: null })
			);
		};
		fc.assert(
			fc.property(projectArb.chain((p) => fc.tuple(fc.constant(p), fc.array(editArb(p), { minLength: 1, maxLength: 12 }))), ([p, edits]) => {
				const c = new VideoEditorController({ clock: new ManualClock(), project: p });
				const start = c.getProject();
				const states = [start];
				for (const edit of edits) {
					const r = c.apply(edit);
					if (r.ok && c.getProject() !== states[states.length - 1]) states.push(c.getProject());
				}
				for (let i = states.length - 1; i > 0; i--) {
					expect(c.getProject()).toEqual(states[i]);
					expect(c.undo()).toBe(true);
				}
				expect(c.getProject()).toEqual(start);
				for (let i = 1; i < states.length; i++) {
					expect(c.redo()).toBe(true);
					expect(c.getProject()).toEqual(states[i]);
				}
			}),
			{ numRuns: 120 }
		);
	});
});
