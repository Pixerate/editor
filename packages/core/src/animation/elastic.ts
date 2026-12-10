/**
 * Elastic retiming (#650): an animation authored at one length played at another, with a
 * protected intro `[0, start]` and outro `[end, source]` that keep their authored pace while
 * only the middle `[start, end]` stretches or squeezes. Used by motion scenes
 * (`MotionScene.stretch`) and by video title and template clips (`VideoClipBase.stretch`).
 *
 * Below the protected minimum (`target < intro + outro`) the middle is gone and the intro and
 * outro are squeezed by the same factor, `target / (intro + outro)`, so the animation always
 * fills the length it is given and both ends still play in full (only faster). A middle of no
 * length (`start === end`) is a hold point: lengthening freezes the frame there.
 */

/** A protected intro and outro, in ms of the animation as authored. */
export interface ElasticRegion {
	/** End of the protected intro (ms from the start, as authored). */
	start: number;
	/** Start of the protected outro (ms from the start, as authored). */
	end: number;
}

/** How an elastic region plays at a target length. */
export interface ElasticTiming {
	/** The authored length (ms). */
	source: number;
	/** The length it plays at (ms). */
	target: number;
	/** Authored intro and outro lengths (ms). */
	intro: number;
	outro: number;
	/** Their played lengths (ms): the same as authored, unless the target is below `intro + outro`. */
	playedIntro: number;
	playedOutro: number;
	/** The middle's authored and played lengths (ms). */
	middle: number;
	playedMiddle: number;
	/** Speed of the intro and outro: 1, or above 1 when squeezed below the minimum. */
	protectedSpeed: number;
	/** Speed of the middle (authored ms per played ms): 0 when it holds a frame, `Infinity` when it is skipped. */
	middleSpeed: number;
	/** True when the target is below `intro + outro`, so the intro and outro play faster. */
	compressed: boolean;
}

/** Why an elastic region does not fit an authored length, or null when it does. */
export function elasticRegionProblem(region: ElasticRegion, source: number): string | null {
	const { start, end } = region;
	if (!(Number.isFinite(start) && Number.isFinite(end))) return 'The intro end and outro start must be numbers of ms.';
	if (!(Number.isFinite(source) && source > 0)) return 'The animation has no length to stretch; give it some first.';
	if (start < 0) return `The intro must end at 0 ms or later (got ${round(start)} ms).`;
	if (end > source + 1e-6) return `The outro must start by the end, ${round(source)} ms (got ${round(end)} ms).`;
	if (start > end + 1e-6) return `The intro ends at ${round(start)} ms, after the outro starts at ${round(end)} ms; the intro must end at or before the outro starts.`;
	return null;
}

const round = (ms: number) => Math.round(ms * 10) / 10;

/** How `region` of an animation `source` ms long plays at `target` ms (see the module notes for the rule below the minimum). */
export function elasticTiming(region: ElasticRegion, source: number, target: number): ElasticTiming {
	const intro = Math.max(0, region.start);
	const outro = Math.max(0, source - region.end);
	const middle = Math.max(0, region.end - region.start);
	const floor = intro + outro;
	if (target < floor) {
		const k = floor > 0 ? target / floor : 0;
		return { source, target, intro, outro, middle, playedIntro: intro * k, playedOutro: outro * k, playedMiddle: 0, protectedSpeed: k > 0 ? 1 / k : Infinity, middleSpeed: middle > 0 ? Infinity : 0, compressed: true };
	}
	const playedMiddle = target - floor;
	return { source, target, intro, outro, middle, playedIntro: intro, playedOutro: outro, playedMiddle, protectedSpeed: 1, middleSpeed: playedMiddle > 0 ? middle / playedMiddle : middle > 0 ? Infinity : 0, compressed: false };
}

/**
 * Maps authored time `t` (ms) to played time: the intro and outro keep their pace, the middle
 * scales. Monotonic, so it can move keyframes and segment ends without reordering them.
 */
export function elasticForward(timing: ElasticTiming, t: number): number {
	const { intro, middle, playedIntro, playedMiddle, source, target } = timing;
	if (t <= intro) return intro > 0 ? (t / intro) * playedIntro : t;
	const end = intro + middle;
	if (t < end) return playedIntro + (middle > 0 ? ((t - intro) / middle) * playedMiddle : 0);
	const outro = source - end;
	if (t >= source) return target + (t - source);
	return target - (outro > 0 ? ((source - t) / outro) * timing.playedOutro : 0);
}

/**
 * Maps played time `T` (ms) back to authored time: what to show at `T`. A middle of no length
 * holds its frame while it is stretched; a middle squeezed to nothing is skipped.
 */
export function elasticInverse(timing: ElasticTiming, T: number): number {
	const { intro, middle, playedIntro, playedMiddle, playedOutro, source, target } = timing;
	if (T <= playedIntro) return playedIntro > 0 ? (T / playedIntro) * intro : T;
	if (T < playedIntro + playedMiddle) return intro + (playedMiddle > 0 ? ((T - playedIntro) / playedMiddle) * middle : 0);
	if (T >= target) return source + (T - target);
	const outro = source - intro - middle;
	return source - (playedOutro > 0 ? ((target - T) / playedOutro) * outro : 0);
}

/** A picture's size it was laid out for, in pixels. */
export interface ReferenceResolution {
	width: number;
	height: number;
}

/**
 * The scale that fits something laid out at `reference` into `viewport` without cropping:
 * `min(viewport.width / reference.width, viewport.height / reference.height)`. A title authored
 * at 1920 × 1080 plays at 0.5625 × in a 1080 × 1920 (9:16) frame and at 1 × in 1920 × 1080.
 */
export function referenceLayoutScale(reference: ReferenceResolution, viewport: { width: number; height: number }): number {
	if (!(reference.width > 0 && reference.height > 0)) return 1;
	return Math.min(viewport.width / reference.width, viewport.height / reference.height);
}

/** Why a reference resolution is unusable, or null when it is fine. */
export function referenceResolutionProblem(reference: unknown): string | null {
	if (typeof reference !== 'object' || reference === null || Array.isArray(reference)) return 'The reference resolution must be { width, height } in pixels.';
	const r = reference as Record<string, unknown>;
	const extra = Object.keys(r).find((k) => k !== 'width' && k !== 'height');
	if (extra) return `"${extra}" is not part of a reference resolution; give { width, height } in pixels.`;
	for (const k of ['width', 'height'] as const) if (!(typeof r[k] === 'number' && Number.isFinite(r[k]) && (r[k] as number) > 0)) return `The reference resolution's ${k} must be a number of pixels above 0.`;
	return null;
}
