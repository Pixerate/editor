import { findVideoAudioSilences, type VideoAudioPeaks } from './audio.js';
import type { VideoEdit } from './edit.js';
import { videoClipTimeOfSource } from './events.js';
import { isVideoKeyframes, type VideoKey } from './keyframes.js';
import { planVideoEdits, type VideoEditPlan, type VideoEditPlanInput } from './plan.js';
import { videoClipSpeedAt, videoSpeedRampKeys, videoTimeRemapSpan, type VideoSpeedSegment } from './remap.js';
import { findVideoClip } from './timeline.js';
import type { VideoAsset, VideoMediaClip, VideoProject } from './types.js';

/**
 * Speed-ups instead of cuts (#554): stretches of a clip where nothing needs watching at normal
 * speed (silence, pauses between words, typing, an idle pointer) found in its source, then played
 * faster through a speed ramp (`timeRemap`) that glides in and out of each one, optionally with
 * the sound muted while it runs fast. The viewer still sees what happened, only quicker.
 *
 * Ranges are found in source time (ms of the asset), so they stay put whatever the clip's current
 * ramp does; `from` / `to` say where they play on the timeline now. `planVideoSpeedUps` returns
 * the ramp as an edit plan to review and apply as one undo step.
 *
 * Keyframes are in clip time, and a ramp changes which moment each clip time shows without moving
 * them, so a clip whose transform, opacity or volume is keyed is refused (re-time first, zoom
 * second). A clip that already has a ramp is refused unless `replaceRamp` is set, which rebuilds
 * the ramp from the source it plays at normal speed (so earlier speed-ups are kept only when
 * included again).
 */

/** Where the ranges come from. */
export type VideoSpeedUpSource = 'silence' | 'pauses' | 'typing' | 'idle-pointer';
export const VIDEO_SPEED_UP_SOURCES = ['silence', 'pauses', 'typing', 'idle-pointer'] as const;

/** One source or several as a checked list without repeats. Throws for an unknown source or an empty list. */
export function videoSpeedUpSources(source: VideoSpeedUpSource | readonly VideoSpeedUpSource[]): VideoSpeedUpSource[] {
	const list = typeof source === 'string' ? [source] : [...new Set(source)];
	if (!list.length) throw new Error(`Give at least one source: ${VIDEO_SPEED_UP_SOURCES.join(', ')}.`);
	const bad = list.find((x) => !VIDEO_SPEED_UP_SOURCES.includes(x));
	if (bad !== undefined) throw new Error(`"${bad}" is not a speed-up source; use one of ${VIDEO_SPEED_UP_SOURCES.join(', ')}.`);
	return list;
}

/** Defaults per source: the speed (× the clip's speed), the shortest stretch (source ms) and the normal-speed margin kept at each end (source ms). */
export const VIDEO_SPEED_UP_DEFAULTS: Record<VideoSpeedUpSource, { factor: number; minMs: number; keepMs: number }> = {
	silence: { factor: 4, minMs: 1000, keepMs: 200 },
	pauses: { factor: 4, minMs: 1000, keepMs: 150 },
	typing: { factor: 3, minMs: 1500, keepMs: 0 },
	'idle-pointer': { factor: 6, minMs: 2000, keepMs: 300 }
};
/** How long (timeline ms) each glide into and out of a fast stretch takes by default. */
export const VIDEO_SPEED_UP_RAMP_MS = 300;
/** Typing: key presses closer than this (ms) are one burst. */
export const VIDEO_SPEED_UP_TYPING_GAP_MS = 1000;
/** Typing: the least key presses per second a burst needs. */
export const VIDEO_SPEED_UP_MIN_KEY_RATE = 2;
/** Idle pointer: moves shorter than this (source pixels) are jitter, not activity. */
export const VIDEO_SPEED_UP_STILL_PX = 4;
/** The fastest a ramp plays (× normal). */
export const VIDEO_SPEED_UP_MAX_SPEED = 20;
/** How long (clip ms) the sound takes to dip out and back when muting. */
const MUTE_FADE_MS = 60;

export interface VideoSpeedUpOptions {
	/** Where the ranges come from: one source, or several (their ranges together in one ramp; where two overlap, the earlier wins). */
	source: VideoSpeedUpSource | readonly VideoSpeedUpSource[];
	/** How much faster than the clip's speed the stretches play (above 1; default per source, see `VIDEO_SPEED_UP_DEFAULTS`). */
	factor?: number;
	/** Shortest stretch to speed up, source ms (default per source). For typing, the shortest burst. */
	minMs?: number;
	/** Typing: key presses closer than this (ms) are one burst (default 1000). */
	gapMs?: number;
	/** Normal-speed margin kept at each end of a stretch, source ms (default per source), so the action before and after stays readable. */
	keepMs?: number;
	/** How long each glide in and out takes, timeline ms (default 300; 0 jumps straight to speed). */
	rampMs?: number;
	/** Silence: quieter than this peak level counts as silence, dBFS (default -40). */
	thresholdDb?: number;
	/** Typing: least key presses per second a burst needs (default 2). */
	minKeysPerSecond?: number;
	/** Idle pointer: pointer moves shorter than this (source px) do not count as activity (default 4). */
	stillPx?: number;
	/** Mute the clip's sound wherever it plays faster than this speed (× normal; default: never). */
	muteAbove?: number;
	/** Silence: the asset's sound levels (`controller.audioPeaks.load(asset)`). Required for `silence`. */
	peaks?: VideoAudioPeaks;
	/** Only speed up these ranges, by id (default all found). */
	include?: readonly string[];
	/** Rebuild a clip's existing speed ramp instead of refusing it: the clip then plays the source its ramp covers at normal speed, with only the included stretches sped up. */
	replaceRamp?: boolean;
	/** Move later material on sync-locked tracks up by the time saved (default true). */
	ripple?: boolean;
}

/** One stretch to speed up. */
export interface VideoSpeedUp {
	/** `speed1`, `speed2`… in source order; stable for the same clip, source and options. */
	id: string;
	source: VideoSpeedUpSource;
	/** Where it plays on the timeline now (ms). */
	from: number;
	to: number;
	/** The stretch of the asset (source ms). */
	sourceFrom: number;
	sourceTo: number;
	/** How much faster than the clip's base speed, and the resulting speed (× normal). */
	factor: number;
	speed: number;
	/** How much shorter the clip gets from this one alone, glides included (timeline ms). */
	saved: number;
	/** What it is, for a reviewer (e.g. "14 keys in 3.1 s"). */
	reason: string;
	/** Already playing fast in the clip's current ramp (a speed-up applied before). */
	applied?: boolean;
}

/** What the finder gives. */
export interface VideoSpeedUpResult {
	clip: string;
	asset: string;
	sources: VideoSpeedUpSource[];
	/** The clip's speed outside the stretches (1 when its ramp is replaced). */
	baseSpeed: number;
	/** The stretch of source the clip plays (asset ms). */
	span: { from: number; to: number };
	ranges: VideoSpeedUp[];
	notes: string[];
}

const round = (n: number) => Math.round(n * 1000) / 1000 || 0;

function number(v: number | undefined, fallback: number, name: string, min: number, max = Infinity): number {
	if (v === undefined) return fallback;
	if (!Number.isFinite(v) || v < min || v > max) throw new Error(`"${name}" must be a number from ${min} to ${max === Infinity ? 'any size' : max} (got ${v}).`);
	return v;
}

/** Whether volume keys are a mute this planner wrote: every value 0 or one other level. Returns that level, or null. */
export function videoSpeedUpMuteLevel(volume: unknown): number | null {
	if (!isVideoKeyframes(volume)) return null;
	const levels = new Set(volume.keys.map((k) => k.v).filter((v) => v !== 0));
	if (levels.size > 1 || !volume.keys.some((k) => k.v === 0)) return null;
	return levels.size ? [...levels][0] : 1;
}

/** The clip and asset, checked: a media clip with motion or sound, with no keyed transform, opacity or volume (keys stay in clip time and would drift), and no ramp unless it may be replaced. */
function speedUpTarget(project: VideoProject, clipId: string, replaceRamp: boolean): { clip: VideoMediaClip; asset: VideoAsset; muteLevel: number | null } {
	const found = findVideoClip(project, clipId);
	if (!found) throw new Error(`There is no clip "${clipId}" on the project's tracks; get_video_project lists the clips.`);
	const clip = found.clip;
	if (clip.type === 'sequence') throw new Error(`Clip "${clipId}" is a compound clip, which plays its sequence at normal speed; speed up the clips inside the sequence instead.`);
	if (clip.type !== 'media') throw new Error(`Clip "${clipId}" is a ${clip.type} clip; speed-ups need a video or audio clip.`);
	const asset = project.assets.find((a) => a.id === clip.asset);
	if (!asset) throw new Error(`Clip "${clipId}" plays asset "${clip.asset}", which is not in the project.`);
	if (asset.kind === 'image') throw new Error(`Clip "${clipId}" is a still ("${asset.id}"), so it has no time to speed up.`);
	if (clip.camera) throw new Error(`Clip "${clipId}" has a camera move baked into its transform keys, which are in clip time and would drift off their moments; clear it with clear_clip_camera_move, speed up, then add the move again.`);
	if (clip.timeRemap && !replaceRamp)
		throw new Error(`Clip "${clipId}" already has a speed ramp, which speed-ups would replace. Pass replaceRamp: true to rebuild it (the clip then plays the source its ramp covers at normal speed, with only the included stretches sped up; slow motion and freezes in it are lost), or remove_video_speed_ramp first.`);
	const t = clip.transform ?? {};
	const keyed: string[] = (['scale', 'x', 'y', 'rotation'] as const).filter((p) => isVideoKeyframes(t[p]));
	if (isVideoKeyframes(clip.opacity)) keyed.push('opacity');
	let muteLevel: number | null = null;
	if (isVideoKeyframes(clip.volume)) {
		// A mute an earlier speed-up wrote is rewritten when its ramp is.
		muteLevel = replaceRamp && clip.timeRemap ? videoSpeedUpMuteLevel(clip.volume) : null;
		if (muteLevel === null) keyed.push('volume');
	}
	if (keyed.length)
		throw new Error(
			`Clip "${clipId}" keys its ${keyed.join(', ')}. Keyframes are in clip time and a speed change would leave them on the wrong moments (zooms would drift off their clicks). Speed up first and key afterwards: remove those keyframes (remove_video_keyframes), speed up, then plan the zooms (plan_video_auto_zooms) or key them again.`
		);
	return { clip, asset, muteLevel };
}

/** Where a clip plays source time `s` on the timeline now. */
function timelineOf(clip: VideoMediaClip, s: number, end: boolean): number {
	const t = videoClipTimeOfSource(clip, s);
	if (t !== null) return clip.start + t;
	// The out point itself (or past it): the clip's end; before the in point: its start.
	return end ? clip.start + clip.duration : clip.start;
}

/** Ranges of source (ms) from each source, before margins. */
function detect(clip: VideoMediaClip, asset: VideoAsset, o: VideoSpeedUpOptions, source: VideoSpeedUpSource, span: { from: number; to: number }, minMs: number): { from: number; to: number; reason: string }[] {
	const inSpan = (r: { from: number; to: number }) => ({ from: Math.max(span.from, r.from), to: Math.min(span.to, r.to) });
	const s = (ms: number) => `${(ms / 1000).toFixed(1)} s`;
	switch (source) {
		case 'silence': {
			if (asset.hasAudio === false) throw new Error(`Clip "${clip.id}" plays asset "${asset.id}", which has no sound to find silences in; use "idle-pointer" or "typing" for a silent screen recording.`);
			if (!o.peaks) throw new Error(`Finding silences in clip "${clip.id}" needs the sound levels of asset "${asset.id}" ("peaks", from controller.audioPeaks.load).`);
			const thresholdDb = number(o.thresholdDb, -40, 'thresholdDb', -100, 0);
			return findVideoAudioSilences(o.peaks, span.from, span.to, { thresholdDb, minDuration: minMs }).map((x) => ({ from: x.start, to: x.end, reason: `${s(x.end - x.start)} below ${thresholdDb} dB` }));
		}
		case 'pauses': {
			const words = asset.transcript;
			if (!words?.length) throw new Error(`Clip "${clip.id}" plays asset "${asset.id}", which has no transcript to find pauses in; attach one with set_video_transcript, or use "silence" to measure the sound.`);
			const sorted = [...words].sort((a, b) => a.start - b.start);
			const out: { from: number; to: number; reason: string }[] = [];
			for (let i = 1; i < sorted.length; i++) {
				const r = inSpan({ from: sorted[i - 1].end, to: sorted[i].start });
				if (r.to - r.from >= minMs) out.push({ ...r, reason: `${s(r.to - r.from)} pause after "${sorted[i - 1].word}"` });
			}
			return out;
		}
		case 'typing': {
			if (!asset.events) throw new Error(`Clip "${clip.id}" plays asset "${asset.id}", which has no input events; attach the recording's key presses with set_video_asset_events first.`);
			const keys = (asset.events.keys ?? []).filter((k) => !k.mods?.includes('ctrl') && !k.mods?.includes('meta') && k.t >= span.from && k.t <= span.to);
			if (!keys.length) throw new Error(`Clip "${clip.id}" plays no typing: asset "${asset.id}" has no key presses${asset.events.keys?.length ? ' in the stretch it plays (shortcuts with Ctrl or Meta do not count)' : ''}. Use "idle-pointer" for stretches without input.`);
			const gap = number(o.gapMs, VIDEO_SPEED_UP_TYPING_GAP_MS, 'gapMs', 0);
			const rate = number(o.minKeysPerSecond, VIDEO_SPEED_UP_MIN_KEY_RATE, 'minKeysPerSecond', 0);
			const bursts: { from: number; to: number; n: number }[] = [];
			for (const k of keys) {
				const last = bursts[bursts.length - 1];
				if (last && k.t - last.to < gap) {
					last.to = k.t;
					last.n++;
				} else bursts.push({ from: k.t, to: k.t, n: 1 });
			}
			return bursts.filter((b) => b.to - b.from >= minMs && b.n / ((b.to - b.from) / 1000) >= rate).map((b) => ({ from: b.from, to: b.to, reason: `${b.n} keys in ${s(b.to - b.from)}` }));
		}
		case 'idle-pointer': {
			if (!asset.events) throw new Error(`Clip "${clip.id}" plays asset "${asset.id}", which has no input events; attach the recording's pointer, clicks and keys with set_video_asset_events first.`);
			const still = number(o.stillPx, VIDEO_SPEED_UP_STILL_PX, 'stillPx', 0);
			const ev = asset.events;
			const active: number[] = [...(ev.down ?? []), ...(ev.up ?? []), ...(ev.keys ?? [])].map((e) => e.t);
			let last: { x: number; y: number } | null = null;
			for (const p of ev.pointer ?? []) {
				if (!last || Math.hypot(p.x - last.x, p.y - last.y) > still) {
					if (last) active.push(p.t);
					last = { x: p.x, y: p.y };
				}
			}
			const times = [...new Set(active.filter((t) => t > span.from && t < span.to))].sort((a, b) => a - b);
			const edges = [span.from, ...times, span.to];
			const out: { from: number; to: number; reason: string }[] = [];
			for (let i = 1; i < edges.length; i++) if (edges[i] - edges[i - 1] >= minMs) out.push({ from: edges[i - 1], to: edges[i], reason: `${s(edges[i] - edges[i - 1])} without input` });
			return out;
		}
	}
}

/**
 * The stretches of a clip to speed up (see the module comment), in source order with stable ids,
 * each with where it plays now, its speed and the time it saves. Deterministic. Throws for an
 * unknown or unsuitable clip, missing data for the source (no transcript, events, key presses or
 * sound levels), or a bad option.
 */
export function findVideoSpeedUps(project: VideoProject, clipId: string, options: VideoSpeedUpOptions): VideoSpeedUpResult {
	const sources = videoSpeedUpSources(options.source);
	const { clip, asset } = speedUpTarget(project, clipId, options.replaceRamp ?? false);
	const notes: string[] = [];
	const base = clip.timeRemap ? 1 : (clip.speed ?? 1);
	const inPoint = clip.in ?? 0;
	const span = clip.timeRemap ? { from: inPoint + videoTimeRemapSpan(clip.timeRemap).from, to: inPoint + videoTimeRemapSpan(clip.timeRemap).to } : { from: inPoint, to: inPoint + clip.duration * base };
	if (clip.timeRemap) notes.push(`The clip's current ramp is replaced: it plays ${Math.round(span.to - span.from)} ms of source at normal speed outside the stretches sped up.`);
	const rampMs = number(options.rampMs, VIDEO_SPEED_UP_RAMP_MS, 'rampMs', 0, 5000);
	const candidates: { from: number; to: number; reason: string; source: VideoSpeedUpSource; factor: number }[] = [];
	const skipped: string[] = [];
	for (const source of sources) {
		const d = VIDEO_SPEED_UP_DEFAULTS[source];
		const factor = options.factor ?? d.factor;
		if (!Number.isFinite(factor) || factor <= 1) throw new Error(`"factor" must be above 1 (1 would change nothing; use cuts to remove a stretch); got ${options.factor}.`);
		if (base * factor > VIDEO_SPEED_UP_MAX_SPEED + 1e-9) throw new Error(`"factor" ${factor} on a clip playing at ${base}× would play at ${round(base * factor)}×, above the ${VIDEO_SPEED_UP_MAX_SPEED}× a ramp allows; use at most ${round(VIDEO_SPEED_UP_MAX_SPEED / base)}.`);
		const minMs = number(options.minMs, d.minMs, 'minMs', 0);
		const keep = number(options.keepMs, d.keepMs, 'keepMs', 0);
		let found: ReturnType<typeof detect>;
		try {
			found = detect(clip, asset, options, source, span, minMs);
		} catch (e) {
			// With several sources, one without its data is skipped (and said so) while another has some.
			if (sources.length === 1) throw e;
			skipped.push((e as Error).message);
			continue;
		}
		for (const r of found) {
			// The margin is kept next to the action, not at the clip's own ends.
			const from = r.from <= span.from + 1e-6 ? r.from : r.from + keep;
			const to = r.to >= span.to - 1e-6 ? r.to : r.to - keep;
			if (to - from >= 50) candidates.push({ from, to, reason: r.reason, source, factor });
		}
	}
	if (skipped.length === sources.length) throw new Error(skipped.join(' '));
	notes.push(...skipped);
	candidates.sort((a, b) => a.from - b.from || sources.indexOf(a.source) - sources.indexOf(b.source));
	const ranges: VideoSpeedUp[] = [];
	for (const { from, to, reason, source, factor } of candidates) {
		const prev = ranges[ranges.length - 1];
		if (prev && from < prev.sourceTo) continue;
		const speed = base * factor;
		const L = to - from;
		const R = Math.min(rampMs, L / (base + speed));
		const fast = 2 * R + (L - (base + speed) * R) / speed;
		const id = `speed${ranges.length + 1}`;
		let applied = false;
		if (clip.timeRemap) {
			const at = videoClipTimeOfSource(clip, (from + to) / 2);
			applied = at !== null && videoClipSpeedAt(clip, at) > 1.01;
		}
		ranges.push({ id, source, from: round(timelineOf(clip, from, false)), to: round(timelineOf(clip, to, true)), sourceFrom: round(from), sourceTo: round(to), factor, speed, saved: round(L / base - fast), reason, ...(applied ? { applied: true } : {}) });
	}
	return { clip: clip.id, asset: asset.id, sources, baseSpeed: base, span, ranges, notes };
}

/** The ramp's stretches (timeline ms from the clip's start) for sped-up source ranges, and where each fast stretch and its glides sit on the new clip. */
export function videoSpeedUpSegments(span: { from: number; to: number }, base: number, ranges: readonly Pick<VideoSpeedUp, 'sourceFrom' | 'sourceTo' | 'speed'>[], rampMs = VIDEO_SPEED_UP_RAMP_MS): { segments: VideoSpeedSegment[]; windows: { start: number; ramp: number; hold: number; speed: number }[]; duration: number } {
	const segments: VideoSpeedSegment[] = [];
	const windows: { start: number; ramp: number; hold: number; speed: number }[] = [];
	let p = span.from;
	let t = 0;
	const push = (s: VideoSpeedSegment) => {
		if (s.duration > 1e-9) {
			segments.push(s);
			t += s.duration;
		}
	};
	for (const r of [...ranges].sort((a, b) => a.sourceFrom - b.sourceFrom)) {
		push({ duration: (r.sourceFrom - p) / base, speed: base });
		const L = r.sourceTo - r.sourceFrom;
		const R = Math.min(rampMs, L / (base + r.speed));
		const hold = (L - (base + r.speed) * R) / r.speed;
		windows.push({ start: t, ramp: R, hold, speed: r.speed });
		push({ duration: R, speed: base, toSpeed: r.speed });
		push({ duration: hold, speed: r.speed });
		push({ duration: R, speed: r.speed, toSpeed: base });
		p = r.sourceTo;
	}
	push({ duration: (span.to - p) / base, speed: base });
	return { segments, windows, duration: t };
}

/**
 * Volume keys (clip ms) that dip the sound to 0 wherever the new ramp plays faster than `above`,
 * at `level` elsewhere: during each glide the speed changes evenly, so the dip starts where it
 * crosses `above`. Empty when no stretch gets that fast.
 */
export function videoSpeedUpMuteKeys(windows: readonly { start: number; ramp: number; hold: number; speed: number }[], base: number, above: number, level: number, duration = Infinity): VideoKey[] {
	const keys: VideoKey[] = [];
	for (const w of windows) {
		if (w.speed <= above) continue;
		// Where the glide in passes `above` (the glide out mirrors it).
		const cross = base >= above || w.ramp <= 0 ? 0 : (w.ramp * (above - base)) / (w.speed - base);
		const off = w.start + cross;
		const on = w.start + 2 * w.ramp + w.hold - cross;
		const prev = keys.length ? keys[keys.length - 1].t : -Infinity;
		const fadeOut = Math.max(prev, off - MUTE_FADE_MS, 0);
		if (fadeOut < off) keys.push({ t: round(fadeOut), v: level });
		keys.push({ t: round(off), v: 0 });
		// A stretch running to the clip's end stays muted to the end.
		if (on < duration - 1e-6) keys.push({ t: round(on), v: 0 }, { t: round(Math.min(on + MUTE_FADE_MS, duration)), v: level });
	}
	return keys;
}

/** What `planVideoSpeedUps` gives: the plan, the project it makes, every range found, those it speeds up, and the clip's length before and after. */
export type VideoSpeedUpPlanResult =
	| {
			ok: true;
			plan: VideoEditPlan;
			input: VideoEditPlanInput;
			project: VideoProject;
			ranges: VideoSpeedUp[];
			applied: VideoSpeedUp[];
			excluded: string[];
			/** The clip's length now and after, and how much shorter it gets (timeline ms). */
			clipDurationBefore: number;
			clipDurationAfter: number;
			saved: number;
			/** Whether the plan mutes the fast stretches, and where (clip ms of the new clip). */
			muted: { above: number; keys: VideoKey[] } | null;
			notes: string[];
	  }
	| { ok: false; error: string };

const LABELS: Record<VideoSpeedUpSource, [string, string]> = { silence: ['silence', 'silences'], pauses: ['pause', 'pauses'], typing: ['typing burst', 'typing bursts'], 'idle-pointer': ['idle stretch', 'idle stretches'] };

/**
 * Speed-ups for a clip as an edit plan (see the module comment): `set_time_remap` on the clip with
 * a glide in and out of each stretch, and with `muteAbove`, `set_keyframes` on its volume dipping
 * the sound out where it plays faster. Reviewed before it applies as one undo step
 * (`VideoEditorController.proposePlan` with `input`, then `applyPlan`). `ok: false` with a reason
 * when nothing is found, the clip cannot be sped up, or the edit does not apply.
 */
export function planVideoSpeedUps(project: VideoProject, clipId: string, options: VideoSpeedUpOptions): VideoSpeedUpPlanResult {
	let found: VideoSpeedUpResult;
	let target: ReturnType<typeof speedUpTarget>;
	try {
		found = findVideoSpeedUps(project, clipId, options);
		target = speedUpTarget(project, clipId, options.replaceRamp ?? false);
	} catch (e) {
		return { ok: false, error: (e as Error).message };
	}
	const { clip, asset, muteLevel } = target;
	const notes = [...found.notes];
	if (!found.ranges.length) {
		const what = found.sources.map((x) => `${LABELS[x][1]} of at least ${options.minMs ?? VIDEO_SPEED_UP_DEFAULTS[x].minMs} ms`).join(' or ');
		return { ok: false, error: `Clip "${clipId}" has no ${what} to speed up; lower "minMs"${found.sources.includes('typing') ? ' (for typing, lower "minKeysPerSecond" or raise "gapMs")' : ''}, or try another source.` };
	}
	const known = new Set(found.ranges.map((r) => r.id));
	const unknown = (options.include ?? []).filter((id) => !known.has(id));
	if (unknown.length) return { ok: false, error: `There is no range ${unknown.map((id) => `"${id}"`).join(', ')}; this clip's ranges are ${[...known].map((id) => `"${id}"`).join(', ')}.` };
	const include = options.include ? new Set(options.include) : null;
	const applied = include ? found.ranges.filter((r) => include.has(r.id)) : found.ranges;
	const excluded = found.ranges.filter((r) => !applied.includes(r)).map((r) => r.id);
	if (!applied.length) return { ok: false, error: '"include" lists no ranges, so the plan would change nothing; include at least one id.' };
	let rampMs: number;
	let above: number | undefined;
	try {
		rampMs = number(options.rampMs, VIDEO_SPEED_UP_RAMP_MS, 'rampMs', 0, 5000);
		above = options.muteAbove === undefined ? undefined : number(options.muteAbove, 0, 'muteAbove', 0, VIDEO_SPEED_UP_MAX_SPEED);
	} catch (e) {
		return { ok: false, error: (e as Error).message };
	}
	const base = found.baseSpeed;
	const { segments, windows, duration } = videoSpeedUpSegments(found.span, base, applied, rampMs);
	const ramp = videoSpeedRampKeys(segments);
	const offset = found.span.from - (clip.in ?? 0);
	const edits: VideoEdit[] = [{ op: 'set_time_remap', clip: clip.id, keys: ramp.keys.map((k) => ({ ...k, v: k.v + offset })), duration, ripple: options.ripple ?? true }];
	let muted: { above: number; keys: VideoKey[] } | null = null;
	const level = muteLevel ?? (typeof clip.volume === 'number' ? clip.volume : 1);
	if (above !== undefined) {
		const keys = videoSpeedUpMuteKeys(windows, base, above, level, duration);
		if (asset.hasAudio === false) notes.push(`Asset "${asset.id}" has no sound, so there is nothing to mute.`);
		else if (clip.muted) notes.push(`Clip "${clip.id}" is muted already, so nothing more is muted.`);
		else if (!keys.length) notes.push(`No stretch plays faster than ${above}×, so nothing is muted.`);
		else {
			muted = { above, keys };
			edits.push({ op: 'set_keyframes', clip: clip.id, property: 'volume', keys });
		}
	}
	if (!muted && muteLevel !== null) {
		// The old mute belonged to the old ramp: put the level back.
		// Set the level outright: removing the keys would keep the value at the clip's start, which may be a dip.
		edits.push(level === 1 ? { op: 'update_clip', clip: clip.id, remove: ['volume'] } : { op: 'update_clip', clip: clip.id, set: { volume: level } });
		notes.push('The mute from the earlier speed-up is removed with its ramp.');
	}
	const saved = clip.duration - duration;
	const kinds = [...new Set(applied.map((x) => x.source))];
	const [one, many] = kinds.length === 1 ? LABELS[kinds[0]] : ['stretch', 'stretches'];
	const input: VideoEditPlanInput = {
		title: `Speed up ${applied.length} ${applied.length > 1 ? many : one}`,
		description: `${applied.length} stretch${applied.length > 1 ? 'es' : ''} of clip "${clip.id}" at ${[...new Set(applied.map((x) => `${round(x.speed)}×`))].join(' and ')} with ${Math.round(rampMs)} ms glides in and out, ${(saved / 1000).toFixed(1)} s shorter${muted ? `, muted above ${above}×` : ''}.`,
		source: 'plan_video_speed_ups',
		edits,
		ranges: applied.map((r) => ({ from: r.from, to: r.to, reason: 'speed-up', text: `${r.id}: ${round(r.speed)}× (${r.reason}), saves ${(r.saved / 1000).toFixed(1)} s` }))
	};
	const r = planVideoEdits(project, input);
	if (!r.ok) {
		// A ripple that would pull another sync-locked track out of sync: say the speed-up's own way out too.
		if ((options.ripple ?? true) && /out of sync/.test(r.error)) return { ok: false, error: `${r.error} For a speed-up, plan again with ripple: false to leave a gap after the clip instead.` };
		return r;
	}
	return { ok: true, plan: r.plan, input, project: r.project, ranges: found.ranges, applied, excluded, clipDurationBefore: clip.duration, clipDurationAfter: round(duration), saved: round(saved), muted, notes };
}

/** Whether a clip is a video or audio clip whose time can be sped up (for showing a speed-up panel). */
export function videoClipCanSpeedUp(project: VideoProject, clipId: string | undefined): boolean {
	if (!clipId) return false;
	const clip = findVideoClip(project, clipId)?.clip;
	if (clip?.type !== 'media') return false;
	const kind = project.assets.find((a) => a.id === clip.asset)?.kind;
	return kind === 'video' || kind === 'audio';
}

/** A stretch marked on a clip in the timeline (timeline ms), e.g. a suggested speed-up. */
export interface VideoClipHighlight {
	clip: string;
	from: number;
	to: number;
	/** Shown as its tooltip. */
	label?: string;
	/** Drawn as done rather than suggested. */
	applied?: boolean;
}

/** Speed-up ranges as timeline highlights on their clip. */
export function videoSpeedUpHighlights(clip: string, ranges: readonly VideoSpeedUp[]): VideoClipHighlight[] {
	return ranges.map((r) => ({ clip, from: r.from, to: r.to, label: `${r.id}: ${round(r.speed)}× (${r.reason})`, ...(r.applied ? { applied: true } : {}) }));
}

/** The range ids a speed-up plan should include to apply `id` on top of the ranges already fast in the clip's ramp (all of them without `id`). */
export function videoSpeedUpInclude(ranges: readonly VideoSpeedUp[], id?: string): string[] {
	return id === undefined ? ranges.map((r) => r.id) : ranges.filter((r) => r.applied || r.id === id).map((r) => r.id);
}
