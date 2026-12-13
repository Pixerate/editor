import type { TransitionConfig } from 'svelte/transition';
import { PANEL_MOTION, springEasing, type PanelSide, type SpringParams } from '@pixerate/editor/panel-layout';

const cache = new Map<string, ReturnType<typeof springEasing>>();

/** A spring as a CSS easing and duration (cached). */
export function springCurve(params: SpringParams): ReturnType<typeof springEasing> {
	const key = `${params.response}:${params.dampingFraction}`;
	let curve = cache.get(key);
	if (!curve) {
		curve = springEasing(params);
		cache.set(key, curve);
	}
	return curve;
}

/** A CSS `transition` value for `properties` on a spring, or the reduced-motion ease-out. */
export function springTransition(properties: string[], params: SpringParams, reduced: boolean): string {
	if (reduced) {
		const { duration, easing } = PANEL_MOTION.reduced;
		return properties.map((p) => `${p} ${duration}ms ${easing}`).join(', ');
	}
	const { duration, easing } = springCurve(params);
	return properties.map((p) => `${p} ${duration}ms ${easing}`).join(', ');
}

const easeOut = (t: number) => 1 - (1 - t) * (1 - t);

export interface PanelTransitionOptions {
	reduced?: boolean;
	/** `transform-origin` the panel grows from. */
	origin?: string;
	/** Scale it starts from. */
	scale?: number;
	/** Slide in from this edge (a tucked handle). */
	from?: PanelSide;
}

/**
 * A panel appearing or leaving: grows from `scale` and fades in on the snappy spring. With
 * reduced motion it only fades.
 */
export function panelPresence(node: Element, options: PanelTransitionOptions = {}): TransitionConfig {
	const { reduced = false, origin = 'top right', scale = PANEL_MOTION.scaleFloor, from } = options;
	if (reduced) {
		return { duration: PANEL_MOTION.reduced.duration, easing: easeOut, css: (t) => `opacity: ${t}` };
	}
	const curve = springCurve(PANEL_MOTION.snappy);
	const el = node as HTMLElement;
	el.style.transformOrigin = origin;
	const shift = 16;
	const dx = from === 'left' ? -shift : from === 'right' ? shift : 0;
	const dy = from === 'top' ? -shift : from === 'bottom' ? shift : 0;
	return {
		duration: Math.min(curve.duration, 450),
		easing: (t) => curve.at(t),
		css: (t) => {
			const u = 1 - t;
			return `opacity: ${Math.min(1, t * 1.6)}; transform: translate(${dx * u}px, ${dy * u}px) scale(${scale + (1 - scale) * t})`;
		}
	};
}

/** A tab's content replacing another's: a short blurred crossfade, or a plain fade with reduced motion. */
export function tabSwap(_node: Element, { reduced = false }: { reduced?: boolean } = {}): TransitionConfig {
	const { duration, blur } = PANEL_MOTION.swap;
	return {
		duration,
		easing: easeOut,
		css: reduced ? (t) => `opacity: ${t}` : (t) => `opacity: ${t}; filter: blur(${(1 - t) * blur}px)`
	};
}
