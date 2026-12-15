import { clampOrigin, gluedOrigin, magnetPull, rectContains, rubberband, tuckSlidesVertically } from './geometry';
import { parseSavedPanelLayout, type PanelLayoutStorage, type SavedPanelLayout } from './storage';
import {
  DEFAULT_PANEL_METRICS,
  NO_PANEL_INSETS,
  type PanelEdgeHold,
  type PanelGlue,
  type PanelDock,
  type PanelId,
  type PanelInsets,
  type PanelLayoutMetrics,
  type PanelLiveDrag,
  type PanelPlacement,
  type PanelPoint,
  type PanelRect,
  type PanelSide,
  type PanelSize,
} from './types';

/** An immutable view of a layout. A new object after every change, so it suits any reactivity system. */
export interface PanelLayoutSnapshot {
  readonly open: readonly PanelId[];
  readonly folded: readonly PanelId[];
  readonly placements: Readonly<Record<PanelId, PanelPlacement>>;
  readonly tabGroups: Readonly<Record<PanelId, readonly PanelId[]>>;
  readonly activeTabs: Readonly<Record<PanelId, PanelId>>;
  readonly known: readonly PanelId[];
  /** The panels the host offers now, in its order; null when it offers every panel it opens. */
  readonly available: readonly PanelId[] | null;
  readonly live: PanelLiveDrag | null;
  readonly sizes: Readonly<Record<PanelId, PanelSize>>;
}

export interface PanelLayoutOptions {
  /** Where the layout is kept. Without one, it lasts as long as the store. */
  storage?: PanelLayoutStorage;
  /** The storage key: one per workspace (an image editor and a vector editor keep separate layouts). */
  key?: string;
  metrics?: Partial<PanelLayoutMetrics>;
  /** Milliseconds to gather changes before saving. 0 saves at once. */
  saveDelay?: number;
  /** Size of a tucked panel's handle before it is measured. */
  handleSize?: PanelSize;
  /**
   * Where each panel goes the first time it is offered and after `reset()`. Panels without a
   * dock stack in the right-hand column on their own.
   */
  defaultDock?: (panel: PanelId) => PanelDock | undefined;
}

type Listener = (snapshot: PanelLayoutSnapshot) => void;

interface Candidate {
  value: number;
  distance: number;
  hold?: PanelEdgeHold;
  host?: { panel: PanelId; side: PanelSide; frame: PanelRect };
}

const right = (r: PanelRect) => r.x + r.width;
const bottom = (r: PanelRect) => r.y + r.height;
const sameSize = (a: PanelSize | undefined, b: PanelSize) =>
  !!a && a.width === b.width && a.height === b.height;

/**
 * Which panels of a workspace are open, their stacking order, where the person has put them,
 * which are folded to their title bar, which are tucked to a workspace edge, and which share a
 * tabbed frame or are glued together. Any number of panels can be open at once.
 *
 * A tab group is keyed by its host: the group's placement, fold and stacking belong to the host,
 * and the host is what a renderer draws (`visibleRoots`), with its tabs from `tabs(host)`.
 *
 * Framework-free: subscribe for changes and read `getSnapshot()` or the query methods.
 */
export class PanelLayout {
  readonly metrics: PanelLayoutMetrics;
  /** Settles once storage has answered. Changes made before then win over what was saved. */
  readonly ready: Promise<void>;

  private open: PanelId[] = [];
  private folded = new Set<PanelId>();
  private placements: Record<PanelId, PanelPlacement> = {};
  private tabGroups: Record<PanelId, PanelId[]> = {};
  private activeTabs: Record<PanelId, PanelId> = {};
  private known: PanelId[] = [];
  private available: PanelId[] | null = null;
  private live: PanelLiveDrag | null = null;
  private sizes: Record<PanelId, PanelSize> = {};
  private handleSizes: Record<PanelId, PanelSize> = {};

  private readonly storage?: PanelLayoutStorage;
  private readonly key: string;
  private readonly saveDelay: number;
  private readonly handleSize: PanelSize;
  private readonly defaultDock?: (panel: PanelId) => PanelDock | undefined;
  private listeners = new Set<Listener>();
  private snapshot: PanelLayoutSnapshot;
  private touched = false;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  private lastBounds: PanelSize = { width: 0, height: 0 };
  private lastInsets: PanelInsets = NO_PANEL_INSETS;

  constructor(options: PanelLayoutOptions = {}) {
    this.metrics = { ...DEFAULT_PANEL_METRICS, ...options.metrics };
    this.storage = options.storage;
    this.key = options.key ?? 'panel-layout';
    this.saveDelay = options.saveDelay ?? 250;
    this.handleSize = options.handleSize ?? { width: 132, height: 38 };
    this.defaultDock = options.defaultDock;
    this.snapshot = this.makeSnapshot();
    this.ready = this.load();
  }

  // MARK: Subscription

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  getSnapshot(): PanelLayoutSnapshot {
    return this.snapshot;
  }

  /** Saves now any change still waiting for the save delay. */
  flush(): void {
    if (!this.saveTimer) return;
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.writeNow();
  }

  /** Saves what is pending and drops the listeners. */
  dispose(): void {
    this.flush();
    this.listeners.clear();
  }

  // MARK: Queries

  /** The host of the tab group `panel` is a tab in, or undefined when it heads its own group. */
  tabHost(panel: PanelId): PanelId | undefined {
    for (const [host, members] of Object.entries(this.tabGroups)) {
      if (members.includes(panel)) return host;
    }
    return undefined;
  }

  /** The panel that represents `panel`'s group: its tab host, or itself. */
  rootOf(panel: PanelId): PanelId {
    return this.tabHost(panel) ?? panel;
  }

  isAvailable(panel: PanelId): boolean {
    return this.available === null || this.available.includes(panel);
  }

  isOpen(panel: PanelId): boolean {
    return this.open.includes(panel);
  }

  /** Open and offered by the host now, so it is drawn (as a panel or a tab). */
  isShown(panel: PanelId): boolean {
    return this.isOpen(panel) && this.isAvailable(panel);
  }

  isFolded(panel: PanelId): boolean {
    return this.folded.has(this.rootOf(panel));
  }

  /** The panels drawn in `panel`'s group, host first, in tab order. */
  tabs(panel: PanelId): PanelId[] {
    const root = this.rootOf(panel);
    return [root, ...(this.tabGroups[root] ?? [])].filter((p) => this.isShown(p));
  }

  /** The tab showing in `panel`'s group. */
  activeTab(panel: PanelId): PanelId {
    const root = this.rootOf(panel);
    const tabs = this.tabs(root);
    const current = this.activeTabs[root];
    if (current && tabs.includes(current)) return current;
    return tabs[0] ?? root;
  }

  /** Group hosts to draw, back to front. A group is drawn while any of its panels is shown. */
  visibleRoots(): PanelId[] {
    return this.open.filter((p) => this.tabHost(p) === undefined && this.tabs(p).length > 0);
  }

  frontmost(): PanelId | undefined {
    const roots = this.visibleRoots();
    return roots[roots.length - 1];
  }

  /** The tuck of `panel`'s group, during a drag included. */
  tuckOf(panel: PanelId): PanelPlacement['tuck'] {
    return this.placementOf(this.rootOf(panel))?.tuck;
  }

  isTucked(panel: PanelId): boolean {
    return this.tuckOf(panel) !== undefined;
  }

  /** Where `panel`'s group is drawn now: its live drag placement, else where it was put. */
  placementOf(panel: PanelId): PanelPlacement | undefined {
    const root = this.rootOf(panel);
    return this.live?.panel === root ? this.live.placement : this.placements[root];
  }

  /** `panel`'s full size as last measured (its handle's when tucked is kept apart). */
  sizeOf(panel: PanelId): PanelSize {
    return this.sizes[this.rootOf(panel)] ?? this.metrics.defaultSize;
  }

  /** Panels glued to `panel`, those glued to them, and so on. */
  gluedTo(panel: PanelId): Set<PanelId> {
    const out = new Set<PanelId>();
    const queue = [panel];
    while (queue.length) {
      const host = queue.pop()!;
      for (const [p, place] of Object.entries(this.placements)) {
        if (place.glue?.host === host && !out.has(p) && p !== panel) {
          out.add(p);
          queue.push(p);
        }
      }
    }
    return out;
  }

  /**
   * Where `panel`'s group is drawn in a workspace of `bounds`: tucked as a handle on an edge, glued
   * beside its host, held against the edges it was put on, where the person left it, or else
   * stacked with the other unmoved panels in a column inside the right inset, below the top
   * inset, wrapping into a new column to the left when one is full.
   */
  frame(panel: PanelId, bounds: PanelSize, insets: PanelInsets = NO_PANEL_INSETS): PanelRect {
    this.lastBounds = bounds;
    this.lastInsets = insets;
    return this.solveFrame(this.rootOf(panel), bounds, insets, new Set());
  }

  // MARK: Availability

  /**
   * Tells the layout which panels the host offers now, in the order it would stack them (`null`:
   * every panel). A panel offered for the first time opens; one the person closed stays closed
   * until shown again; one no longer offered keeps its place, tabs and fold for when it returns.
   */
  setAvailable(panels: readonly PanelId[] | null): void {
    const next = panels ? [...new Set(panels)] : null;
    const same =
      next === null
        ? this.available === null
        : this.available !== null &&
          this.available.length === next.length &&
          this.available.every((p, i) => p === next[i]);
    const unseen = (next ?? []).filter((p) => !this.known.includes(p));
    if (same && unseen.length === 0) return;
    this.available = next;
    for (const p of unseen) {
      this.known.push(p);
      if (!this.open.includes(p)) this.open.unshift(p);
      this.joinDefaultGroup(p);
    }
    if (this.live && !this.isAvailable(this.live.panel) && this.tabs(this.live.panel).length === 0) {
      this.live = null;
    }
    this.commit(unseen.length > 0);
  }

  // MARK: Opening and closing

  /** Opens `panel` unfolded in front of the others, as the selected tab when it is in a group. */
  show(panel: PanelId): void {
    this.touched = true;
    this.remember(panel);
    const host = this.tabHost(panel);
    if (host) {
      if (!this.open.includes(panel)) this.open.push(panel);
      this.activeTabs[host] = panel;
      this.folded.delete(host);
      this.open = this.open.filter((p) => p !== host);
      this.open.push(host);
    } else {
      this.open = this.open.filter((p) => p !== panel);
      this.open.push(panel);
      if (this.tabGroups[panel]) this.activeTabs[panel] = panel;
      this.folded.delete(panel);
    }
    this.commit();
  }

  /**
   * Brings `panel` into view however it is hidden: opens it, unfolds its group, selects its tab,
   * pulls its group off the edge it is tucked against and brings it to the front.
   */
  reveal(panel: PanelId): void {
    this.show(panel);
    if (this.isTucked(panel)) this.untuck(panel);
  }

  /** Closes `panel`. Panels glued to it stay where they are drawn; its group's other tabs stay open. */
  close(panel: PanelId): void {
    this.touched = true;
    const host = this.tabHost(panel);
    if (host) {
      this.removeFromGroup(host, panel);
      this.open = this.open.filter((p) => p !== panel);
      if (this.live?.panel === panel) this.live = null;
      this.commit();
      return;
    }
    const members = this.tabGroups[panel];
    if (members?.length) {
      const newHost = this.promote(panel);
      if (this.folded.delete(panel)) this.folded.add(newHost);
    } else {
      this.unglue(new Set([panel]));
    }
    this.open = this.open.filter((p) => p !== panel);
    if (this.live?.panel === panel) this.live = null;
    this.commit();
  }

  toggle(panel: PanelId): void {
    if (this.isOpen(panel)) this.close(panel);
    else this.show(panel);
  }

  /**
   * Reveals `panel` when it is closed, folded, tucked or behind another tab; closes it when it is
   * already in plain view.
   */
  toggleOrReveal(panel: PanelId): void {
    const inView =
      this.isShown(panel) &&
      !this.isFolded(panel) &&
      !this.isTucked(panel) &&
      this.activeTab(panel) === panel;
    if (inView) this.close(panel);
    else this.reveal(panel);
  }

  closeAll(): void {
    this.touched = true;
    this.open = [];
    this.live = null;
    this.commit();
  }

  bringToFront(panel: PanelId): void {
    const root = this.rootOf(panel);
    if (!this.open.includes(root) || this.open[this.open.length - 1] === root) return;
    this.touched = true;
    this.open = this.open.filter((p) => p !== root);
    this.open.push(root);
    this.commit();
  }

  toggleFolded(panel: PanelId): void {
    this.setFolded(panel, !this.isFolded(panel));
  }

  setFolded(panel: PanelId, folded: boolean): void {
    const root = this.rootOf(panel);
    if (this.folded.has(root) === folded) return;
    this.touched = true;
    if (folded) this.folded.add(root);
    else this.folded.delete(root);
    this.commit();
  }

  // MARK: Tabs

  /** Selects `tab` in its group, unfolds the group and brings it to the front. */
  selectTab(tab: PanelId): void {
    this.touched = true;
    const root = this.rootOf(tab);
    this.activeTabs[root] = tab;
    this.folded.delete(root);
    this.raise(root);
    this.commit();
  }

  /** Moves `panel` (and any tabs it hosts) into `target`'s group, selected. */
  combineAsTab(panel: PanelId, target: PanelId): void {
    const root = this.rootOf(target);
    if (panel === root) return;
    this.touched = true;
    const extra = this.tabGroups[panel] ?? [];
    delete this.tabGroups[panel];
    delete this.activeTabs[panel];
    const oldHost = this.tabHost(panel);
    if (oldHost) this.removeFromGroup(oldHost, panel);
    this.unglue(new Set([panel]));
    delete this.placements[panel];
    this.folded.delete(panel);

    const members = this.tabGroups[root] ?? [];
    for (const item of [panel, ...extra]) {
      if (item === root || members.includes(item)) continue;
      members.push(item);
      if (!this.open.includes(item)) this.open.push(item);
      this.remember(item);
    }
    this.tabGroups[root] = members;
    this.activeTabs[root] = panel;
    this.folded.delete(root);
    if (!this.open.includes(root)) this.open.push(root);
    this.raise(root);
    this.commit();
  }

  /** Takes `tab` out of its group as a panel of its own with its corner at `origin`. */
  detachTab(tab: PanelId, origin: PanelPoint): void {
    this.touched = true;
    const host = this.tabHost(tab);
    if (!host) {
      if (!this.tabGroups[tab]?.length) {
        this.placements[tab] = { origin };
        this.commit();
        return;
      }
      // The host leaves: its first tab takes over the group and its place.
      this.promote(tab);
      this.placements[tab] = { origin };
      this.folded.delete(tab);
      this.raise(tab);
      this.commit();
      return;
    }
    this.removeFromGroup(host, tab);
    if (!this.open.includes(tab)) this.open.push(tab);
    this.placements[tab] = { origin };
    this.folded.delete(tab);
    this.raise(tab);
    this.commit();
  }

  // MARK: Placing

  /** Puts `panel` at `origin`, free of edges and other panels. */
  move(panel: PanelId, origin: PanelPoint): void {
    this.place(panel, { origin });
  }

  place(panel: PanelId, placement: PanelPlacement): void {
    this.touched = true;
    const root = this.rootOf(panel);
    const { tabInto: _tabInto, ...kept } = placement;
    if (kept.glue && (kept.glue.host === root || this.gluedTo(root).has(kept.glue.host))) {
      delete kept.glue;
    }
    this.placements[root] = kept;
    this.commit();
  }

  /**
   * Puts every panel back where it starts, untucked and unfolded: in its default dock's column
   * and group, or the right-hand column on its own.
   */
  reset(): void {
    this.touched = true;
    this.placements = {};
    this.tabGroups = {};
    this.activeTabs = {};
    this.folded.clear();
    this.live = null;
    const offered = this.available ?? this.known;
    const order = [...offered, ...this.known.filter((k) => !offered.includes(k))];
    for (const p of order) this.joinDefaultGroup(p, order);
    this.commit();
  }

  /** Records how big `panel`'s group is drawn: its full panel, or its handle while tucked. */
  measure(panel: PanelId, size: PanelSize, { tucked = false } = {}): void {
    const root = this.rootOf(panel);
    const table = tucked ? this.handleSizes : this.sizes;
    if (sameSize(table[root], size)) return;
    table[root] = { width: size.width, height: size.height };
    this.commit(false);
  }

  // MARK: Tucking

  /** Tucks `panel`'s group against `side` of the workspace, `offset` along that edge. */
  tuck(panel: PanelId, side: PanelSide, offset: number): void {
    const root = this.rootOf(panel);
    const origin = this.placements[root]?.origin ?? { x: this.metrics.margin, y: this.metrics.margin };
    this.place(root, { origin, tuck: { side, offset } });
  }

  /** Slides a tucked group along its edge, with rubber-band resistance past the ends when asked. */
  slideTucked(panel: PanelId, offset: number, bounds: PanelSize, { rubberband: elastic = false } = {}): void {
    const root = this.rootOf(panel);
    const place = this.placements[root];
    if (!place?.tuck) return;
    const { margin } = this.metrics;
    const handle = this.handleSizes[root] ?? this.handleSize;
    const vertical = tuckSlidesVertically(place.tuck.side);
    const dimension = vertical ? bounds.height : bounds.width;
    const limit = Math.max(margin, dimension - margin - (vertical ? handle.height : handle.width));
    let next: number;
    if (elastic && offset < margin) next = margin + rubberband(offset - margin, dimension);
    else if (elastic && offset > limit) next = limit + rubberband(offset - limit, dimension);
    else next = Math.max(margin, Math.min(offset, limit));
    this.touched = true;
    this.placements[root] = { ...place, tuck: { ...place.tuck, offset: next } };
    this.commit();
  }

  /** Pulls a tucked group back out against the edge it was tucked on, unfolded and in front. */
  untuck(panel: PanelId, bounds?: PanelSize, insets?: PanelInsets): void {
    const root = this.rootOf(panel);
    const place = this.placements[root];
    if (!place?.tuck) return;
    const area =
      bounds ?? (this.lastBounds.width > 0 ? this.lastBounds : { width: 1024, height: 768 });
    const inset = insets ?? this.lastInsets;
    const { margin } = this.metrics;
    const size = this.sizeOf(root);
    const { side, offset } = place.tuck;
    const origin: PanelPoint =
      side === 'left'
        ? { x: Math.max(margin, inset.left), y: offset }
        : side === 'right'
          ? { x: area.width - Math.max(margin, inset.right) - size.width, y: offset }
          : side === 'top'
            ? { x: offset, y: Math.max(margin, inset.top) }
            : { x: offset, y: area.height - Math.max(margin, inset.bottom) - size.height };
    this.touched = true;
    this.placements[root] = { origin: clampOrigin(origin, size, area, margin) };
    this.folded.delete(root);
    this.raise(root);
    this.commit();
  }

  // MARK: Dragging

  /** While `panel`'s group is dragged with its corner at `origin`: where it would land now. */
  drag(panel: PanelId, origin: PanelPoint, bounds: PanelSize, insets: PanelInsets = NO_PANEL_INSETS): void {
    const root = this.rootOf(panel);
    this.lastBounds = bounds;
    this.lastInsets = insets;
    const placement = this.snap(root, origin, bounds, insets);
    if (this.live?.panel === root && samePlacement(this.live.placement, placement)) return;
    this.live = { panel: root, placement };
    this.commit(false);
  }

  /** Ends the drag: the group stays where it was pulled to, or joins the group it was dropped on. */
  endDrag(panel: PanelId): void {
    const root = this.rootOf(panel);
    const live = this.live;
    if (!live || live.panel !== root) return;
    this.live = null;
    if (live.placement.tabInto) this.combineAsTab(root, live.placement.tabInto);
    else this.place(root, live.placement);
  }

  /** Drops the drag in progress: the group goes back to where it was. */
  cancelDrag(): void {
    if (!this.live) return;
    this.live = null;
    this.commit(false);
  }

  /**
   * Where `panel` lands with its corner dragged to `proposed`, in order:
   * 1. Pushed right up to the workspace border, it tucks against that edge.
   * 2. With its title bar's centre over another panel's header, it joins that panel as a tab.
   * 3. Otherwise each axis is pulled within `pull` pixels onto the nearest edge (the workspace's,
   *    an inset's, or another panel's), and flush against a panel it is glued to it.
   */
  snap(panel: PanelId, proposed: PanelPoint, bounds: PanelSize, insets: PanelInsets = NO_PANEL_INSETS): PanelPlacement {
    const size = this.sizeOf(panel);
    const { margin, gap, pull, magnet, tuckDistance, headerHeight } = this.metrics;

    if (bounds.width > size.width + margin * 2 && bounds.height > size.height + margin * 2) {
      const alongY = Math.max(margin, Math.min(proposed.y, bounds.height - 64));
      const alongX = Math.max(margin, Math.min(proposed.x, bounds.width - 140));
      if (proposed.x <= tuckDistance) {
        return { origin: { x: 0, y: alongY }, tuck: { side: 'left', offset: alongY } };
      }
      if (proposed.x + size.width >= bounds.width - tuckDistance) {
        return { origin: { x: bounds.width - size.width, y: alongY }, tuck: { side: 'right', offset: alongY } };
      }
      if (proposed.y <= tuckDistance) {
        return { origin: { x: alongX, y: 0 }, tuck: { side: 'top', offset: alongX } };
      }
      if (proposed.y + size.height >= bounds.height - tuckDistance) {
        return { origin: { x: alongX, y: bounds.height - size.height }, tuck: { side: 'bottom', offset: alongX } };
      }
    }

    const origin = clampOrigin(proposed, size, bounds, margin);
    const excluded = this.gluedTo(panel);
    excluded.add(panel);
    const others = this.visibleRoots()
      .filter((p) => !excluded.has(p) && !this.isTucked(p))
      .map((p) => ({ panel: p, frame: this.solveFrame(p, bounds, insets, new Set([panel])) }));

    const headerCentre = { x: proposed.x + size.width / 2, y: proposed.y + headerHeight / 2 };
    for (const { panel: other, frame: f } of others) {
      const zone: PanelRect = {
        x: f.x + 28,
        y: f.y + 4,
        width: Math.max(40, f.width - 56),
        height: Math.min(Math.max(44, f.height * 0.45), 96),
      };
      if (rectContains(zone, headerCentre)) return { origin, tabInto: other };
    }

    const xs: Candidate[] = [];
    const ys: Candidate[] = [];
    const insetsFor = (value: number) => [...new Set([margin, Math.max(margin, value)])];
    for (const inset of insetsFor(insets.left)) xs.push({ value: inset, distance: 0, hold: { far: false, inset } });
    for (const inset of insetsFor(insets.right)) {
      xs.push({ value: bounds.width - inset - size.width, distance: 0, hold: { far: true, inset } });
    }
    for (const inset of insetsFor(insets.top)) ys.push({ value: inset, distance: 0, hold: { far: false, inset } });
    for (const inset of insetsFor(insets.bottom)) {
      ys.push({ value: bounds.height - inset - size.height, distance: 0, hold: { far: true, inset } });
    }
    for (const { panel: other, frame: f } of others) {
      xs.push({ value: right(f) + gap, distance: 0, host: { panel: other, side: 'right', frame: f } });
      xs.push({ value: f.x - gap - size.width, distance: 0, host: { panel: other, side: 'left', frame: f } });
      xs.push({ value: f.x, distance: 0 });
      xs.push({ value: right(f) - size.width, distance: 0 });
      ys.push({ value: bottom(f) + gap, distance: 0, host: { panel: other, side: 'bottom', frame: f } });
      ys.push({ value: f.y - gap - size.height, distance: 0, host: { panel: other, side: 'top', frame: f } });
      ys.push({ value: f.y, distance: 0 });
      ys.push({ value: bottom(f) - size.height, distance: 0 });
    }
    const nearest = (cs: Candidate[], v: number): Candidate | undefined => {
      let best: Candidate | undefined;
      for (const c of cs) {
        const distance = Math.abs(c.value - v);
        if (distance > pull) continue;
        const candidate = { ...c, distance };
        // On a tie, another panel wins over the workspace: gluing is the likelier aim.
        if (
          !best ||
          distance < best.distance ||
          (distance === best.distance && candidate.host && !best.host)
        ) {
          best = candidate;
        }
      }
      return best;
    };
    /** Outside `pull` but within `magnet`, the nearest target draws the panel part of the way. */
    const attract = (cs: Candidate[], v: number): number => {
      if (magnet <= pull) return v;
      let target: number | undefined;
      let distance = Infinity;
      for (const c of cs) {
        const d = Math.abs(c.value - v);
        if (d <= magnet && d < distance) {
          distance = d;
          target = c.value;
        }
      }
      if (target === undefined) return v;
      return v + Math.sign(target - v) * magnetPull(distance, pull, magnet);
    };
    const x = nearest(xs, origin.x);
    const y = nearest(ys, origin.y);
    const snapped = { x: x?.value ?? attract(xs, origin.x), y: y?.value ?? attract(ys, origin.y) };
    const rect: PanelRect = { ...snapped, ...size };

    const glues: { distance: number; glue: PanelGlue }[] = [];
    if (y?.host && right(rect) > y.host.frame.x && rect.x < right(y.host.frame)) {
      glues.push({
        distance: y.distance,
        glue: { host: y.host.panel, side: y.host.side, offset: snapped.x - y.host.frame.x },
      });
    }
    if (x?.host && bottom(rect) > x.host.frame.y && rect.y < bottom(x.host.frame)) {
      glues.push({
        distance: x.distance,
        glue: { host: x.host.panel, side: x.host.side, offset: snapped.y - x.host.frame.y },
      });
    }
    glues.sort((a, b) => a.distance - b.distance);
    if (glues[0]) return { origin: snapped, glue: glues[0].glue };
    const placement: PanelPlacement = { origin: snapped };
    if (x?.hold) placement.holdX = x.hold;
    if (y?.hold) placement.holdY = y.hold;
    return placement;
  }

  // MARK: Internals

  private solveFrame(panel: PanelId, bounds: PanelSize, insets: PanelInsets, visiting: Set<PanelId>): PanelRect {
    const { margin, gap } = this.metrics;
    const placement = this.live?.panel === panel ? this.live.placement : this.placements[panel];
    if (placement?.tuck) {
      const size = this.handleSizes[panel] ?? this.handleSize;
      const { side, offset } = placement.tuck;
      const alongY = Math.max(0, Math.min(offset, bounds.height - size.height));
      const alongX = Math.max(0, Math.min(offset, bounds.width - size.width));
      const origin =
        side === 'left'
          ? { x: 0, y: alongY }
          : side === 'right'
            ? { x: Math.max(0, bounds.width - size.width), y: alongY }
            : side === 'top'
              ? { x: alongX, y: 0 }
              : { x: alongX, y: Math.max(0, bounds.height - size.height) };
      return { ...origin, ...size };
    }
    const size = this.sizeOf(panel);
    if (placement) {
      const glue = placement.glue;
      if (
        glue &&
        !visiting.has(glue.host) &&
        this.visibleRoots().includes(glue.host) &&
        !this.isTucked(glue.host)
      ) {
        const host = this.solveFrame(glue.host, bounds, insets, new Set([...visiting, panel]));
        const o = gluedOrigin(glue, host, size, gap);
        return { ...clampOrigin(o, size, bounds, margin), ...size };
      }
      const o = { ...placement.origin };
      if (placement.holdX) {
        o.x = placement.holdX.far ? bounds.width - placement.holdX.inset - size.width : placement.holdX.inset;
      }
      if (placement.holdY) {
        o.y = placement.holdY.far ? bounds.height - placement.holdY.inset - size.height : placement.holdY.inset;
      }
      return { ...clampOrigin(o, size, bounds, margin), ...size };
    }
    const top = Math.max(margin, insets.top);
    const floor = bounds.height - Math.max(margin, insets.bottom);
    const side = this.dockSide(panel);
    // Unmoved panels stack in a column against their dock's inset, wrapping inwards when full.
    let edge = side === 'right' ? bounds.width - Math.max(margin, insets.right) : Math.max(margin, insets.left);
    let y = top;
    let columnWidth = 0;
    const originFor = (width: number) => ({ x: side === 'right' ? edge - width : edge, y });
    for (const p of this.stackOrder()) {
      if (this.placements[p] || this.dockSide(p) !== side) continue;
      const s = this.sizeOf(p);
      if (y > top && y + s.height > floor) {
        edge += side === 'right' ? -(columnWidth + gap) : columnWidth + gap;
        y = top;
        columnWidth = 0;
      }
      columnWidth = Math.max(columnWidth, s.width);
      if (p === panel) return { ...clampOrigin(originFor(s.width), size, bounds, margin), ...size };
      y += s.height + gap;
    }
    y = top;
    return { ...clampOrigin(originFor(size.width), size, bounds, margin), ...size };
  }

  /** Visible groups in the order the host lists their panels (the column order), not stacking order. */
  private stackOrder(): PanelId[] {
    const order = this.available ?? this.known;
    const rank = (root: PanelId) => {
      const ranks = this.tabs(root)
        .map((p) => order.indexOf(p))
        .filter((i) => i >= 0);
      return ranks.length ? Math.min(...ranks) : Number.MAX_SAFE_INTEGER;
    };
    return this.visibleRoots()
      .map((p, i) => ({ p, r: rank(p), i }))
      .sort((a, b) => a.r - b.r || a.i - b.i)
      .map(({ p }) => p);
  }

  /**
   * Opens `panel` as a tab of its default group's host: the first open panel of the group before
   * it in `order` that heads its own frame and has not been moved.
   */
  private joinDefaultGroup(panel: PanelId, order: readonly PanelId[] = this.known): void {
    const group = this.defaultDock?.(panel)?.group;
    if (!group || this.tabHost(panel) || this.tabGroups[panel]?.length) return;
    const before = order.slice(0, Math.max(0, order.indexOf(panel)));
    const host = before.find(
      (p) =>
        p !== panel &&
        this.open.includes(p) &&
        this.tabHost(p) === undefined &&
        !this.placements[p] &&
        this.defaultDock?.(p)?.group === group
    );
    if (!host) return;
    (this.tabGroups[host] ??= []).push(panel);
    this.activeTabs[host] ??= host;
    this.open = this.open.filter((p) => p !== panel);
    this.open.unshift(panel);
  }

  private dockSide(root: PanelId): 'left' | 'right' {
    return this.defaultDock?.(root)?.side ?? 'right';
  }

  private remember(panel: PanelId): void {
    if (!this.known.includes(panel)) this.known.push(panel);
  }

  private raise(root: PanelId): void {
    if (!this.open.includes(root)) return;
    this.open = this.open.filter((p) => p !== root);
    this.open.push(root);
  }

  private removeFromGroup(host: PanelId, panel: PanelId): void {
    const members = (this.tabGroups[host] ?? []).filter((p) => p !== panel);
    if (members.length === 0) {
      delete this.tabGroups[host];
      delete this.activeTabs[host];
    } else {
      this.tabGroups[host] = members;
      if (this.activeTabs[host] === panel) this.activeTabs[host] = members[members.length - 1];
    }
  }

  /** `host` leaves its group: the first tab becomes the host and takes its place, tab and glue. */
  private promote(host: PanelId): PanelId {
    const members = [...(this.tabGroups[host] ?? [])];
    delete this.tabGroups[host];
    const newHost = members.shift()!;
    if (members.length) this.tabGroups[newHost] = members;
    const active = this.activeTabs[host];
    delete this.activeTabs[host];
    if (members.length) this.activeTabs[newHost] = active && active !== host ? active : newHost;
    const old = this.placements[host];
    if (old) this.placements[newHost] = old;
    else if (this.lastBounds.width > 0) {
      const f = this.solveFrame(host, this.lastBounds, this.lastInsets, new Set());
      this.placements[newHost] = { origin: { x: f.x, y: f.y } };
    }
    delete this.placements[host];
    for (const [p, place] of Object.entries(this.placements)) {
      if (place.glue?.host === host) this.placements[p] = { ...place, glue: { ...place.glue, host: newHost } };
    }
    if (!this.open.includes(newHost)) this.open.push(newHost);
    return newHost;
  }

  /** Panels glued to any of `hosts` stay where they are drawn now, free. */
  private unglue(hosts: Set<PanelId>): void {
    for (const [p, place] of Object.entries(this.placements)) {
      if (!place.glue || !hosts.has(place.glue.host)) continue;
      if (this.lastBounds.width <= 0) {
        this.placements[p] = { origin: place.origin };
        continue;
      }
      const f = this.solveFrame(p, this.lastBounds, this.lastInsets, new Set());
      this.placements[p] = { origin: { x: f.x, y: f.y } };
    }
  }

  private makeSnapshot(): PanelLayoutSnapshot {
    const tabGroups: Record<PanelId, PanelId[]> = {};
    for (const [k, v] of Object.entries(this.tabGroups)) tabGroups[k] = [...v];
    return Object.freeze({
      open: [...this.open],
      folded: [...this.folded],
      placements: { ...this.placements },
      tabGroups,
      activeTabs: { ...this.activeTabs },
      known: [...this.known],
      available: this.available ? [...this.available] : null,
      live: this.live,
      sizes: { ...this.sizes },
    });
  }

  private commit(persist = true): void {
    this.snapshot = this.makeSnapshot();
    for (const listener of this.listeners) listener(this.snapshot);
    if (persist) this.scheduleSave();
  }

  private toSaved(): SavedPanelLayout {
    const tabGroups: Record<PanelId, PanelId[]> = {};
    for (const [k, v] of Object.entries(this.tabGroups)) tabGroups[k] = [...v];
    return {
      version: 1,
      open: [...this.open],
      folded: [...this.folded],
      placements: JSON.parse(JSON.stringify(this.placements)),
      tabGroups,
      activeTabs: { ...this.activeTabs },
      known: [...this.known],
    };
  }

  private scheduleSave(): void {
    if (!this.storage) return;
    if (this.saveDelay <= 0) {
      this.writeNow();
      return;
    }
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.writeNow();
    }, this.saveDelay);
  }

  private writeNow(): void {
    try {
      const result = this.storage?.save(this.key, this.toSaved());
      if (result && typeof (result as Promise<void>).catch === 'function') {
        (result as Promise<void>).catch(() => undefined);
      }
    } catch {
      // A storage failure loses the layout, never the session.
    }
  }

  private async load(): Promise<void> {
    if (!this.storage) return;
    let raw: unknown;
    try {
      raw = this.storage.load(this.key);
      if (raw && typeof (raw as Promise<unknown>).then === 'function') raw = await raw;
    } catch {
      return;
    }
    const saved = parseSavedPanelLayout(raw);
    if (!saved || this.touched) return;
    this.open = saved.open;
    this.folded = new Set(saved.folded);
    this.placements = saved.placements;
    this.tabGroups = saved.tabGroups;
    this.activeTabs = saved.activeTabs;
    const seen = new Set(saved.known);
    // Panels offered before storage answered and not seen in the saved layout still open.
    for (const p of this.known) {
      if (!seen.has(p)) {
        saved.known.push(p);
        if (!this.open.includes(p)) this.open.unshift(p);
      }
    }
    this.known = saved.known;
    this.commit(false);
  }
}

function samePlacement(a: PanelPlacement, b: PanelPlacement): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Creates a panel layout. See `PanelLayout`. */
export function createPanelLayout(options: PanelLayoutOptions = {}): PanelLayout {
  return new PanelLayout(options);
}
