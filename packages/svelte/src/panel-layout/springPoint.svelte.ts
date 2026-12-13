import { PANEL_MOTION, springSettled, springStep, type PanelPoint, type SpringParams } from '@pixerate/editor/panel-layout';

export interface SpringPointMove {
	/** Jump there (on both axes, or on the axes named): for following a pointer 1:1. */
	instant?: boolean | { x?: boolean; y?: boolean };
	/** Start with this velocity (pixels per second), e.g. a drag's release velocity. */
	velocity?: PanelPoint;
	params?: SpringParams;
}

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const raf: ((cb: FrameRequestCallback) => number) | null =
	typeof requestAnimationFrame === 'function' ? requestAnimationFrame : null;
const caf: ((id: number) => void) | null = typeof cancelAnimationFrame === 'function' ? cancelAnimationFrame : null;

/**
 * A point that moves on a physical spring. Retargeting mid-flight keeps its velocity, so motion is
 * always interruptible. With `reduced()` true it eases out in `PANEL_MOTION.reduced.duration`
 * instead, with no overshoot and no carried velocity.
 */
export class SpringPoint {
	x = $state(0);
	y = $state(0);
	#vx = 0;
	#vy = 0;
	#target: PanelPoint;
	#params: SpringParams;
	#frame: number | null = null;
	#last = 0;
	#tween: { from: PanelPoint; start: number } | null = null;
	readonly #reduced: () => boolean;

	constructor(initial: PanelPoint, options: { params?: SpringParams; reduced?: () => boolean } = {}) {
		this.x = initial.x;
		this.y = initial.y;
		this.#target = { ...initial };
		this.#params = options.params ?? PANEL_MOTION.settle;
		this.#reduced = options.reduced ?? (() => false);
	}

	get target(): PanelPoint {
		return this.#target;
	}

	get moving(): boolean {
		return this.#frame !== null;
	}

	set(target: PanelPoint, move: SpringPointMove = {}): void {
		this.#target = { ...target };
		if (move.params) this.#params = move.params;
		const instantX = move.instant === true || (typeof move.instant === 'object' && !!move.instant.x);
		const instantY = move.instant === true || (typeof move.instant === 'object' && !!move.instant.y);
		if ((instantX && instantY) || !raf) {
			this.#stop();
			this.x = target.x;
			this.y = target.y;
			this.#vx = 0;
			this.#vy = 0;
			return;
		}
		if (instantX) {
			this.x = target.x;
			this.#vx = 0;
		}
		if (instantY) {
			this.y = target.y;
			this.#vy = 0;
		}
		if (this.#reduced()) {
			this.#vx = 0;
			this.#vy = 0;
			if (this.x === target.x && this.y === target.y) return;
			this.#tween = { from: { x: this.x, y: this.y }, start: now() };
		} else {
			this.#tween = null;
			if (move.velocity) {
				if (!instantX) this.#vx = move.velocity.x;
				if (!instantY) this.#vy = move.velocity.y;
			}
		}
		if (this.#frame === null) {
			this.#last = now();
			this.#frame = raf(this.#tick);
		}
	}

	#tick = () => {
		const t = now();
		// Long frames (a background tab) step at most 1/30 s so nothing jumps.
		const dt = Math.min(0.033, Math.max(0, (t - this.#last) / 1000));
		this.#last = t;
		const target = this.#target;
		if (this.#tween) {
			const p = Math.min(1, (t - this.#tween.start) / PANEL_MOTION.reduced.duration);
			const eased = 1 - (1 - p) * (1 - p);
			this.x = this.#tween.from.x + (target.x - this.#tween.from.x) * eased;
			this.y = this.#tween.from.y + (target.y - this.#tween.from.y) * eased;
			if (p >= 1) {
				this.#tween = null;
				this.#frame = null;
				return;
			}
		} else {
			const ax = springStep({ value: this.x, velocity: this.#vx }, target.x, this.#params, dt);
			const ay = springStep({ value: this.y, velocity: this.#vy }, target.y, this.#params, dt);
			this.#vx = ax.velocity;
			this.#vy = ay.velocity;
			if (springSettled(ax, target.x, { position: 0.1, velocity: 1 }) && springSettled(ay, target.y, { position: 0.1, velocity: 1 })) {
				this.x = target.x;
				this.y = target.y;
				this.#vx = 0;
				this.#vy = 0;
				this.#frame = null;
				return;
			}
			this.x = ax.value;
			this.y = ay.value;
		}
		this.#frame = raf!(this.#tick);
	};

	#stop() {
		if (this.#frame !== null) caf?.(this.#frame);
		this.#frame = null;
		this.#tween = null;
	}

	dispose(): void {
		this.#stop();
	}
}
