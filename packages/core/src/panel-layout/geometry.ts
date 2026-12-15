import type { PanelGlue, PanelPoint, PanelRect, PanelSide, PanelSize } from './types';

/** `origin` moved so a panel of `size` stays `margin` inside `bounds`. Its top-left wins when it cannot fit. */
export function clampOrigin(
  origin: PanelPoint,
  size: PanelSize,
  bounds: PanelSize,
  margin: number,
): PanelPoint {
  return {
    x: Math.max(margin, Math.min(origin.x, bounds.width - size.width - margin)),
    y: Math.max(margin, Math.min(origin.y, bounds.height - size.height - margin)),
  };
}

/**
 * Progressive resistance for an `overshoot` past a boundary, over a span of `dimension`: small
 * overshoots move at `coefficient` of the pointer, large ones approach `dimension` and never pass it.
 */
export function rubberband(overshoot: number, dimension: number, coefficient = 0.55): number {
  if (dimension <= 0 || overshoot === 0) return 0;
  return (overshoot * dimension * coefficient) / (dimension + coefficient * Math.abs(overshoot));
}

function rubberbandAxis(value: number, min: number, max: number, dimension: number): number {
  if (value < min) return min + rubberband(value - min, dimension);
  if (value > max) return max + rubberband(value - max, dimension);
  return value;
}

/** Like `clampOrigin`, but past the margin the panel follows with rubber-band resistance. */
export function rubberbandClamp(
  origin: PanelPoint,
  size: PanelSize,
  bounds: PanelSize,
  margin: number,
): PanelPoint {
  return {
    x: rubberbandAxis(origin.x, margin, Math.max(margin, bounds.width - size.width - margin), bounds.width),
    y: rubberbandAxis(origin.y, margin, Math.max(margin, bounds.height - size.height - margin), bounds.height),
  };
}

/**
 * How far a release at `velocity` (pixels per second) would coast, decelerating by
 * `decelerationRate` each millisecond (0.998 matches a touch scroll view's normal rate).
 */
export function momentumDistance(velocity: number, decelerationRate = 0.998): number {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/**
 * Where a panel released at `origin` with `velocity` (pixels per second) comes to rest: carried
 * forward by `factor` of its coast, then kept `margin` inside `bounds`. A low factor keeps a flick
 * from throwing panels across the workspace.
 */
export function projectRelease(
  origin: PanelPoint,
  velocity: PanelPoint,
  size: PanelSize,
  bounds: PanelSize,
  { margin = 0, factor = 0.35, decelerationRate = 0.998 } = {},
): PanelPoint {
  return clampOrigin(
    {
      x: origin.x + momentumDistance(velocity.x, decelerationRate) * factor,
      y: origin.y + momentumDistance(velocity.y, decelerationRate) * factor,
    },
    size,
    bounds,
    margin,
  );
}

/** The top-left corner of a panel of `size` glued by `glue` to a host drawn at `host`. */
export function gluedOrigin(glue: PanelGlue, host: PanelRect, size: PanelSize, gap: number): PanelPoint {
  switch (glue.side) {
    case 'bottom':
      return { x: host.x + glue.offset, y: host.y + host.height + gap };
    case 'top':
      return { x: host.x + glue.offset, y: host.y - gap - size.height };
    case 'right':
      return { x: host.x + host.width + gap, y: host.y + glue.offset };
    case 'left':
      return { x: host.x - gap - size.width, y: host.y + glue.offset };
  }
}

/**
 * The bar drawn between a host and the panel glued to its `side`: along the stretch they share,
 * less `cornerInset` at each end so it clears rounded corners.
 */
export function seamRect(
  host: PanelRect,
  panel: PanelRect,
  side: PanelSide,
  { thickness = 4, cornerInset = 18 } = {},
): PanelRect {
  if (side === 'top' || side === 'bottom') {
    const from = Math.max(host.x, panel.x) + cornerInset;
    const to = Math.min(host.x + host.width, panel.x + panel.width) - cornerInset;
    const y =
      side === 'bottom'
        ? (host.y + host.height + panel.y) / 2
        : (panel.y + panel.height + host.y) / 2;
    return { x: from, y: y - thickness / 2, width: Math.max(0, to - from), height: thickness };
  }
  const from = Math.max(host.y, panel.y) + cornerInset;
  const to = Math.min(host.y + host.height, panel.y + panel.height) - cornerInset;
  const x =
    side === 'right' ? (host.x + host.width + panel.x) / 2 : (panel.x + panel.width + host.x) / 2;
  return { x: x - thickness / 2, y: from, width: thickness, height: Math.max(0, to - from) };
}

/** Whether `point` lies inside `rect` (edges included). */
export function rectContains(rect: PanelRect, point: PanelPoint): boolean {
  return (
    point.x >= rect.x &&
    point.x <= rect.x + rect.width &&
    point.y >= rect.y &&
    point.y <= rect.y + rect.height
  );
}

/** How far a drag of `translation` moves inward, away from a workspace edge on `side`. */
export function inwardDistance(side: PanelSide, translation: PanelPoint): number {
  switch (side) {
    case 'left':
      return translation.x;
    case 'right':
      return -translation.x;
    case 'top':
      return translation.y;
    case 'bottom':
      return -translation.y;
  }
}

/** Whether a tuck on `side` slides vertically (the left and right edges) or horizontally. */
export function tuckSlidesVertically(side: PanelSide): boolean {
  return side === 'left' || side === 'right';
}

/**
 * How far magnetism draws a panel `distance` away from a target towards it, between `pull`
 * (where it snaps: drawn the whole way) and `magnet` (not at all). Eases in, so the pull grows
 * as the panel nears, and the panel never passes the target or moves against the pointer.
 */
export function magnetPull(distance: number, pull: number, magnet: number): number {
  if (distance <= pull) return distance;
  if (distance >= magnet || magnet <= pull) return 0;
  const t = (magnet - distance) / (magnet - pull);
  return pull * t * t;
}
