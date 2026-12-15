/**
 * Types for a workspace of floating panels: where each panel sits, what it is glued to, which
 * window edge it is tucked against, and which panels share a tabbed frame.
 *
 * Coordinates are in workspace pixels: `x` grows to the right and `y` grows down, from the
 * workspace's top-left corner.
 */

/** A panel's id. The host decides what ids exist; the layout never hardcodes any. */
export type PanelId = string;

/** A side of a panel or of the workspace. Physical, not logical: floating positions do not mirror. */
export type PanelSide = 'top' | 'bottom' | 'left' | 'right';

export interface PanelPoint {
  x: number;
  y: number;
}

export interface PanelSize {
  width: number;
  height: number;
}

export interface PanelRect extends PanelPoint, PanelSize {}

/**
 * A panel held at a distance from a workspace edge, so it stays there as the workspace resizes:
 * `inset` pixels in from the left (or top) edge, or from the right (or bottom) edge when `far`.
 */
export interface PanelEdgeHold {
  far: boolean;
  inset: number;
}

/** A panel glued against `host`'s `side`, `offset` pixels along it from the host's left (or top). */
export interface PanelGlue {
  host: PanelId;
  side: PanelSide;
  offset: number;
}

/**
 * A panel tucked against a workspace edge as a small handle. `offset` runs along that edge:
 * `y` for the left and right edges, `x` for the top and bottom ones.
 */
export interface PanelTuck {
  side: PanelSide;
  offset: number;
}

/**
 * Where the user put a panel. Tucked, it shows as a handle on a workspace edge; glued, it follows
 * its host; held (`holdX` / `holdY`), it keeps its distance from those edges; otherwise it keeps
 * `origin`, its top-left corner. While a drag hovers another panel's header, `tabInto` names the
 * panel it joins as a tab when dropped.
 */
export interface PanelPlacement {
  origin: PanelPoint;
  holdX?: PanelEdgeHold;
  holdY?: PanelEdgeHold;
  glue?: PanelGlue;
  tuck?: PanelTuck;
  tabInto?: PanelId;
}

/** Room fixed chrome (a tool rail, a top bar) takes. Panels keep clear of it unless dragged over. */
export interface PanelInsets {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The panel being dragged and where it would land now. */
export interface PanelLiveDrag {
  panel: PanelId;
  placement: PanelPlacement;
}

/** Spacing the layout works with. */
export interface PanelLayoutMetrics {
  /** Between glued or stacked panels. */
  gap: number;
  /** Between a floating panel and the workspace edge. */
  margin: number;
  /** How near an edge or panel pulls a dragged panel onto it. */
  pull: number;
  /**
   * How near an edge or panel starts drawing a dragged panel towards it: between this and `pull`
   * the panel is pulled part of the way, more the nearer it comes, until it snaps. At `pull` or
   * below, magnetism is off.
   */
  magnet: number;
  /** How near the workspace border a dragged panel's edge must come to tuck against it. */
  tuckDistance: number;
  /** Size assumed for a panel that has not been measured yet. */
  defaultSize: PanelSize;
  /** Height of a panel's title bar: the band whose centre a drag carries over another panel's header. */
  headerHeight: number;
}

export const DEFAULT_PANEL_METRICS: PanelLayoutMetrics = {
  gap: 10,
  margin: 12,
  pull: 24,
  magnet: 56,
  tuckDistance: 2,
  defaultSize: { width: 288, height: 44 },
  headerHeight: 44,
};

export const NO_PANEL_INSETS: PanelInsets = { left: 0, right: 0, top: 0, bottom: 0 };

/**
 * Where a panel goes until the person moves it: stacked in a column against the left or right
 * inset, and, with a `group`, opened as a tab of the first panel of that group.
 */
export interface PanelDock {
  side: 'left' | 'right';
  group?: string;
}
