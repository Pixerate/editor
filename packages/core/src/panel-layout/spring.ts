/**
 * A physical spring for interface motion, described the way designers tune it: `response` (the
 * seconds one undamped oscillation takes) and `dampingFraction` (1 settles without overshoot, below
 * 1 bounces). Each step is solved exactly, so frame rate never changes the motion, and retargeting
 * mid-flight keeps the current velocity: motion is always interruptible.
 */
export interface SpringParams {
  response: number;
  dampingFraction: number;
}

/** One axis of a spring in flight: displacement from the target and velocity (units per second). */
export interface SpringAxis {
  value: number;
  velocity: number;
}

/**
 * Motion tokens for floating panels. `settle` carries a panel to where a drag or snap left it;
 * `snappy` folds, tucks and lifts; `smooth` resizes; `pop` opens small menus. `reduced` is the
 * plain ease-out that replaces every spring when the person asks for reduced motion.
 */
export const PANEL_MOTION = {
  /** A panel dropped in open space, coasting with its fling. */
  settle: { response: 0.22, dampingFraction: 0.82 },
  snappy: { response: 0.5, dampingFraction: 0.85 },
  smooth: { response: 0.26, dampingFraction: 1 },
  pop: { response: 0.18, dampingFraction: 0.85 },
  /** A panel dropped onto an edge or inset it snapped to: firm, no wobble. */
  snap: { response: 0.2, dampingFraction: 0.9 },
  /** A panel dropped flush against another it glues to: a touch of give as they meet. */
  glue: { response: 0.24, dampingFraction: 0.78 },
  /** Tucking against the workspace edge, or a handle sliding along it: a small overshoot. */
  tuck: { response: 0.32, dampingFraction: 0.68 },
  /** Pulling a panel out of its tuck. */
  untuck: { response: 0.28, dampingFraction: 0.8 },
  /** Snap guides and the tab-merge badge fading in and out. */
  guide: { response: 0.16, dampingFraction: 1 },
  /** Scale a panel briefly grows to as it glues to another or another joins it as a tab. */
  popScale: 1.035,
  /** Shadow while a panel is held, as a CSS box-shadow. */
  liftShadow: '0 22px 48px -14px rgb(0 0 0 / 0.38), 0 6px 14px -6px rgb(0 0 0 / 0.2)',
  reduced: { duration: 180, easing: 'cubic-bezier(0, 0, 0.58, 1)' },
  /** Scale while a panel is held. */
  lift: 1.015,
  /** Scale a panel grows from as it opens. */
  scaleFloor: 0.96,
  /** Crossfade between tabs. */
  swap: { duration: 150, blur: 2 },
} as const satisfies Record<string, unknown>;

/**
 * Advances a spring axis by `dt` seconds towards `target`. Returns the new value and velocity.
 */
export function springStep(
  axis: SpringAxis,
  target: number,
  { response, dampingFraction }: SpringParams,
  dt: number,
): SpringAxis {
  if (dt <= 0) return { ...axis };
  if (response <= 0) return { value: target, velocity: 0 };
  const omega = (2 * Math.PI) / response;
  const zeta = Math.max(0, dampingFraction);
  const x0 = axis.value - target;
  const v0 = axis.velocity;
  let x: number;
  let v: number;
  if (zeta < 1) {
    const a = zeta * omega;
    const wd = omega * Math.sqrt(1 - zeta * zeta);
    const A = x0;
    const B = (v0 + a * x0) / wd;
    const decay = Math.exp(-a * dt);
    const cos = Math.cos(wd * dt);
    const sin = Math.sin(wd * dt);
    x = decay * (A * cos + B * sin);
    v = decay * ((B * wd - a * A) * cos - (a * B + A * wd) * sin);
  } else if (zeta === 1) {
    const A = x0;
    const B = v0 + omega * x0;
    const decay = Math.exp(-omega * dt);
    x = decay * (A + B * dt);
    v = decay * (B - omega * (A + B * dt));
  } else {
    const root = Math.sqrt(zeta * zeta - 1);
    const r1 = -omega * (zeta - root);
    const r2 = -omega * (zeta + root);
    const c2 = (v0 - r1 * x0) / (r2 - r1);
    const c1 = x0 - c2;
    const e1 = Math.exp(r1 * dt);
    const e2 = Math.exp(r2 * dt);
    x = c1 * e1 + c2 * e2;
    v = r1 * c1 * e1 + r2 * c2 * e2;
  }
  return { value: target + x, velocity: v };
}

/** Whether a spring axis is close enough to `target`, and slow enough, to stop. */
export function springSettled(
  axis: SpringAxis,
  target: number,
  { position = 0.01, velocity = 0.05 } = {},
): boolean {
  return Math.abs(axis.value - target) < position && Math.abs(axis.velocity) < velocity;
}

/** Seconds a spring takes to settle from a unit step, at rest, to within `precision`. */
export function springDuration(params: SpringParams, precision = 0.001): number {
  const dt = 1 / 240;
  let axis: SpringAxis = { value: 0, velocity: 0 };
  for (let t = 0; t < 10; t += dt) {
    axis = springStep(axis, 1, params, dt);
    if (springSettled(axis, 1, { position: precision, velocity: precision * 10 })) return t + dt;
  }
  return 10;
}

/**
 * A spring from 0 to 1 at rest, as a CSS `linear()` easing and the duration it takes, so CSS
 * transitions and transitions in a component library can move on the same curve as dragged panels.
 */
export function springEasing(
  params: SpringParams,
  { samples = 40 } = {},
): { easing: string; duration: number; at: (t: number) => number } {
  const duration = springDuration(params);
  const values: number[] = [];
  const dt = duration / samples;
  let axis: SpringAxis = { value: 0, velocity: 0 };
  values.push(0);
  for (let i = 1; i <= samples; i++) {
    axis = springStep(axis, 1, params, dt);
    values.push(i === samples ? 1 : axis.value);
  }
  const at = (t: number) => {
    const clamped = Math.max(0, Math.min(1, t));
    const pos = clamped * samples;
    const i = Math.floor(pos);
    if (i >= samples) return 1;
    return values[i] + (values[i + 1] - values[i]) * (pos - i);
  };
  const easing = `linear(${values.map((v) => +v.toFixed(4)).join(', ')})`;
  return { easing, duration: Math.round(duration * 1000), at };
}
