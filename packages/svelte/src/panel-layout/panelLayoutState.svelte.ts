import {
	PanelLayout,
	type PanelId,
	type PanelInsets,
	type PanelLayoutOptions,
	type PanelLayoutSnapshot,
	type PanelPlacement,
	type PanelPoint,
	type PanelRect,
	type PanelSide,
	type PanelSize
} from '@pixerate/editor/panel-layout';

/**
 * A `PanelLayout` as runes: every query re-runs in effects and templates when the layout changes.
 * Pass an existing store to share it, or options to create one. Call `dispose()` when done (it
 * saves anything pending).
 */
export class PanelLayoutState {
	readonly store: PanelLayout;
	#snapshot = $state.raw<PanelLayoutSnapshot>(null as unknown as PanelLayoutSnapshot);
	#unsubscribe: () => void;

	constructor(source: PanelLayout | PanelLayoutOptions = {}) {
		this.store = source instanceof PanelLayout ? source : new PanelLayout(source);
		this.#snapshot = this.store.getSnapshot();
		this.#unsubscribe = this.store.subscribe((snapshot) => (this.#snapshot = snapshot));
	}

	/** The latest snapshot (reactive). */
	get snapshot(): PanelLayoutSnapshot {
		return this.#snapshot;
	}

	get live() {
		return this.#snapshot.live;
	}

	get ready(): Promise<void> {
		return this.store.ready;
	}

	// Queries: each reads the snapshot first so it tracks changes.

	visibleRoots(): PanelId[] {
		void this.#snapshot;
		return this.store.visibleRoots();
	}
	frontmost(): PanelId | undefined {
		void this.#snapshot;
		return this.store.frontmost();
	}
	tabs(panel: PanelId): PanelId[] {
		void this.#snapshot;
		return this.store.tabs(panel);
	}
	activeTab(panel: PanelId): PanelId {
		void this.#snapshot;
		return this.store.activeTab(panel);
	}
	tabHost(panel: PanelId): PanelId | undefined {
		void this.#snapshot;
		return this.store.tabHost(panel);
	}
	isOpen(panel: PanelId): boolean {
		void this.#snapshot;
		return this.store.isOpen(panel);
	}
	isShown(panel: PanelId): boolean {
		void this.#snapshot;
		return this.store.isShown(panel);
	}
	isFolded(panel: PanelId): boolean {
		void this.#snapshot;
		return this.store.isFolded(panel);
	}
	isTucked(panel: PanelId): boolean {
		void this.#snapshot;
		return this.store.isTucked(panel);
	}
	tuckOf(panel: PanelId) {
		void this.#snapshot;
		return this.store.tuckOf(panel);
	}
	placementOf(panel: PanelId): PanelPlacement | undefined {
		void this.#snapshot;
		return this.store.placementOf(panel);
	}
	sizeOf(panel: PanelId): PanelSize {
		void this.#snapshot;
		return this.store.sizeOf(panel);
	}
	frame(panel: PanelId, bounds: PanelSize, insets?: PanelInsets): PanelRect {
		void this.#snapshot;
		return this.store.frame(panel, bounds, insets);
	}

	// Changes.

	setAvailable = (panels: readonly PanelId[] | null) => this.store.setAvailable(panels);
	show = (panel: PanelId) => this.store.show(panel);
	reveal = (panel: PanelId) => this.store.reveal(panel);
	close = (panel: PanelId) => this.store.close(panel);
	toggle = (panel: PanelId) => this.store.toggle(panel);
	toggleOrReveal = (panel: PanelId) => this.store.toggleOrReveal(panel);
	closeAll = () => this.store.closeAll();
	bringToFront = (panel: PanelId) => this.store.bringToFront(panel);
	toggleFolded = (panel: PanelId) => this.store.toggleFolded(panel);
	setFolded = (panel: PanelId, folded: boolean) => this.store.setFolded(panel, folded);
	selectTab = (tab: PanelId) => this.store.selectTab(tab);
	combineAsTab = (panel: PanelId, target: PanelId) => this.store.combineAsTab(panel, target);
	detachTab = (tab: PanelId, origin: PanelPoint) => this.store.detachTab(tab, origin);
	move = (panel: PanelId, origin: PanelPoint) => this.store.move(panel, origin);
	place = (panel: PanelId, placement: PanelPlacement) => this.store.place(panel, placement);
	reset = () => this.store.reset();
	measure = (panel: PanelId, size: PanelSize, options?: { tucked?: boolean }) =>
		this.store.measure(panel, size, options);
	tuck = (panel: PanelId, side: PanelSide, offset: number) => this.store.tuck(panel, side, offset);
	slideTucked = (panel: PanelId, offset: number, bounds: PanelSize, options?: { rubberband?: boolean }) =>
		this.store.slideTucked(panel, offset, bounds, options);
	untuck = (panel: PanelId, bounds?: PanelSize, insets?: PanelInsets) => this.store.untuck(panel, bounds, insets);
	drag = (panel: PanelId, origin: PanelPoint, bounds: PanelSize, insets?: PanelInsets) =>
		this.store.drag(panel, origin, bounds, insets);
	endDrag = (panel: PanelId) => this.store.endDrag(panel);
	cancelDrag = () => this.store.cancelDrag();
	flush = () => this.store.flush();

	dispose(): void {
		this.#unsubscribe();
		this.store.dispose();
	}
}

/** Creates a reactive panel layout. See `PanelLayoutState`. */
export function createPanelLayoutState(source: PanelLayout | PanelLayoutOptions = {}): PanelLayoutState {
	return new PanelLayoutState(source);
}
