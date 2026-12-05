// Protected regions adapted from effectcraft-main/crates/render/src/eval.rs (`responsive_source_time`), MIT OR Apache-2.0, © ArtCraft Team and contributors.
import { compileMotionScene, compileMotionSceneAuthored, motionStretchTiming } from './compile.js';
import { elasticRegionProblem, elasticTiming, referenceLayoutScale, type ElasticTiming } from '../animation/elastic.js';
import { namedWithSuggestion } from './issues.js';
import type { MotionScene } from './types.js';
import type { MotionEdit } from './edit.js';

/**
 * How a fit changes the scene: `speed` sets shots' speeds (the whole scene keeps its proportions);
 * `elastic` sets the scene's `stretch.duration`, so its protected intro and outro keep their pace
 * and only the middle changes (#650).
 */
export type MotionFitMode = 'speed' | 'elastic';
export const MOTION_FIT_MODES: readonly MotionFitMode[] = ['speed', 'elastic'];

export interface MotionFitOptions {
	/** Shot ids that keep their pace (a logo hold, a line of narration); the others absorb the change. Speed fits only. */
	keep?: readonly string[];
	/** Default `elastic` when the scene has a `stretch`, else `speed`. */
	mode?: MotionFitMode;
}

export interface MotionFit {
	scene: MotionScene;
	/** The length after fitting, ms (within a few ms of the target: speeds are rounded). */
	duration: number;
	/** The new `speed` of every shot that changed (none for an elastic fit). */
	speeds: Record<string, number>;
	/** How the fit was made. */
	mode: MotionFitMode;
	/** For an elastic fit: how the intro, middle and outro play at the new length. */
	elastic?: ElasticTiming;
}

/** Speeds are kept within this range. */
export const MOTION_SPEED_RANGE: readonly [number, number] = [0.05, 20];

/**
 * Fits a scene to `ms` by setting its shots' `speed`: the shots in `keep` play as they are and
 * the rest stretch or squeeze by the same factor, so their timing keeps its proportions (the
 * responsive time of After Effects' protected regions). Throws, changing nothing, when the
 * kept shots alone outlast the target or a speed would leave `MOTION_SPEED_RANGE`.
 */
export function fitMotionScene(scene: MotionScene, ms: number, options: MotionFitOptions = {}): MotionFit {
	if (!(Number.isFinite(ms) && ms > 0)) throw new Error('Give the length to fit as a number of milliseconds above 0.');
	const mode = options.mode ?? (scene.stretch ? 'elastic' : 'speed');
	if (mode === 'elastic') return fitMotionSceneElastic(scene, ms, options);
	if (scene.stretch)
		throw new Error('The scene has an elastic stretch, whose times are in the scene as authored; changing shot speeds would move them. Fit it with mode "elastic", or clear the stretch (clear_animation_stretch) first.');
	const ids = scene.shots.map((s) => s.id);
	const keep = new Set(options.keep ?? []);
	for (const id of keep) if (!ids.includes(id)) throw new Error(`There is no shot ${namedWithSuggestion(id, ids)} to keep.`);
	const timeline = compileMotionScene(scene);
	let kept = 0;
	let rest = 0;
	timeline.shots.forEach((t) => (keep.has(t.id) ? (kept += t.end - t.start) : (rest += t.end - t.start)));
	if (rest <= 0) throw new Error(keep.size ? 'Every shot is kept, so nothing can change pace; keep fewer shots.' : 'The scene has no length to fit; add shots first.');
	if (ms <= kept) throw new Error(`The kept shots alone last ${Math.round(kept)} ms, so the scene cannot fit ${Math.round(ms)} ms; keep fewer shots or give at least ${Math.ceil(kept) + 1} ms.`);
	const k = (ms - kept) / rest;
	const speeds: Record<string, number> = {};
	const shots = scene.shots.map((shot) => {
		if (keep.has(shot.id)) return shot;
		const speed = Math.round(((shot.speed ?? 1) / k) * 10000) / 10000;
		if (speed < MOTION_SPEED_RANGE[0] || speed > MOTION_SPEED_RANGE[1])
			throw new Error(`Fitting ${Math.round(ms)} ms would play shot "${shot.id}" at ${speed}× (speeds run ${MOTION_SPEED_RANGE[0]}–${MOTION_SPEED_RANGE[1]}); aim nearer the current ${Math.round(timeline.duration)} ms.`);
		speeds[shot.id] = speed;
		const { speed: _old, ...rest } = shot;
		return speed === 1 ? rest : { ...rest, speed };
	});
	const fitted: MotionScene = { ...scene, shots };
	return { scene: fitted, duration: compileMotionScene(fitted).duration, speeds, mode: 'speed' };
}

/**
 * The elastic fit (#650): sets `stretch.duration` to `ms`, keeping the intro and outro at their
 * authored pace and stretching or squeezing the middle. Below `intro + outro` the middle is
 * skipped and the intro and outro squeeze by the same factor (`elastic.compressed`). Fitting to
 * the authored length removes `duration`. Throws, changing nothing, without a usable stretch.
 */
function fitMotionSceneElastic(scene: MotionScene, ms: number, options: MotionFitOptions): MotionFit {
	if (options.keep?.length) throw new Error('"keep" is for speed fits; an elastic fit keeps the intro and outro set by the stretch. Leave "keep" out, or fit with mode "speed".');
	const stretch = scene.stretch;
	if (!stretch) throw new Error('The scene has no elastic stretch to fit with; set one (set_animation_stretch) with the intro and outro to protect, or fit with mode "speed".');
	const authored = compileMotionSceneAuthored(scene);
	const timing = motionStretchTiming({ ...scene, stretch: { start: stretch.start, end: stretch.end, duration: ms } }, authored);
	if (!timing) throw new Error(`The stretch (intro to ${Math.round(stretch.start)} ms, outro from ${Math.round(stretch.end)} ms) no longer fits the scene, which lasts ${Math.round(authored.duration)} ms as authored; set it again with set_animation_stretch.`);
	const { duration: _old, ...region } = stretch;
	const next = Math.abs(ms - authored.duration) < 0.5 ? region : { ...region, duration: Math.round(ms * 10) / 10 };
	const fitted: MotionScene = { ...scene, stretch: next };
	return { scene: fitted, duration: compileMotionScene(fitted).duration, speeds: {}, mode: 'elastic', elastic: timing };
}

const r1 = (ms: number) => Math.round(ms * 10) / 10;

/**
 * A scene's elastic stretch as agents and inspectors see it (#650): the authored length, the
 * intro, middle and outro authored and as played, the speeds, and whether it is squeezed below
 * the protected minimum. `problem` says why a stretch is ignored. Undefined without a stretch.
 */
export function describeMotionStretch(scene: MotionScene) {
	const st = scene.stretch;
	if (!st) return undefined;
	const authored = compileMotionSceneAuthored(scene).duration;
	const problem = elasticRegionProblem(st, authored);
	if (problem) return { start: st.start, end: st.end, ...(st.duration !== undefined ? { duration: st.duration } : {}), authoredDuration: r1(authored), problem };
	const t = elasticTiming(st, authored, st.duration ?? authored);
	return {
		start: st.start,
		end: st.end,
		...(st.duration !== undefined ? { duration: st.duration } : {}),
		authoredDuration: r1(authored),
		playedDuration: r1(t.target),
		intro: r1(t.intro),
		middle: r1(t.middle),
		outro: r1(t.outro),
		playedIntro: r1(t.playedIntro),
		playedMiddle: r1(t.playedMiddle),
		playedOutro: r1(t.playedOutro),
		middleSpeed: Number.isFinite(t.middleSpeed) ? Math.round(t.middleSpeed * 1000) / 1000 : 'skipped',
		...(t.compressed ? { compressed: true, protectedSpeed: Math.round(t.protectedSpeed * 1000) / 1000 } : {})
	};
}

/**
 * The scale to draw a scene at in a viewport of another shape (#650): its artwork's size is its
 * reference resolution, so this is `min(viewport.width / artwork.width, viewport.height /
 * artwork.height)`, the scale that shows all of it (see `referenceLayoutScale`).
 */
export function motionLayoutScale(scene: Pick<MotionScene, 'artwork'>, viewport: { width: number; height: number }): number {
	return referenceLayoutScale(scene.artwork, viewport);
}

/**
 * The edit that protects the first `intro` ms and last `outro` ms of a scene as authored from
 * retiming (#650), keeping any fitted length; `set_animation_stretch` and inspectors use it.
 * Throws, saying how to fix it, when they do not fit the scene.
 */
export function motionStretchEdit(scene: MotionScene, intro: number, outro: number): MotionEdit {
	if (!(Number.isFinite(intro) && intro >= 0 && Number.isFinite(outro) && outro >= 0)) throw new Error('The intro and outro must be lengths in ms, 0 or more.');
	const authored = compileMotionSceneAuthored(scene).duration;
	if (!scene.shots.length || authored <= 0) throw new Error('The animation has no length yet; add shots before protecting an intro and outro.');
	const r = (ms: number) => Math.round(ms * 10) / 10;
	if (intro + outro > authored + 0.5)
		throw new Error(`The intro (${r(intro)} ms) and outro (${r(outro)} ms) together are longer than the animation, which lasts ${r(authored)} ms as authored; protect at most ${r(authored)} ms in all.`);
	return { op: 'set_stretch', stretch: { start: intro, end: Math.max(intro, authored - outro), ...(scene.stretch?.duration !== undefined ? { duration: scene.stretch.duration } : {}) } };
}

/** A scene's protected intro and outro lengths as authored (ms), for inspectors; null without a stretch. */
export function motionStretchParts(scene: MotionScene): { intro: number; outro: number } | null {
	const st = scene.stretch;
	if (!st) return null;
	return { intro: st.start, outro: Math.max(0, compileMotionSceneAuthored(scene).duration - st.end) };
}
