<script lang="ts">
	import { untrack, type Snippet } from 'svelte';
	import {
		PANEL_MOTION,
		inwardDistance,
		momentumDistance,
		projectRelease,
		tuckSlidesVertically,
		type PanelId,
		type PanelInsets,
		type PanelPoint,
		type PanelSide,
		type PanelSize
	} from '@pixerate/editor/panel-layout';
	import type { PanelLayoutState } from './panelLayoutState.svelte.js';
	import { SpringPoint } from './springPoint.svelte.js';
	import { panelPresence, springCurve, springTransition, tabSwap } from './motion.js';
	import { getPanelChrome, panelClass, withTip } from './chrome.js';
	import PanelTip from './PanelTip.svelte';

	/**
	 * One floating panel (or tab group) of a `PanelWorkspace`: drag its title bar to move it,
	 * double-click it or use the chevron to fold it, drop it on another panel's header to join it
	 * as a tab, push it to the workspace border to tuck it there as a handle, or close it. A folded
	 * tab group shows one row per tab, still one group. Its look and tooltips come from the host's
	 * chrome (`setPanelChrome`) when there is one.
	 */
	interface Props {
		layout: PanelLayoutState;
		/** The group host this panel draws. */
		root: PanelId;
		bounds: PanelSize;
		insets: PanelInsets;
		titleOf: (id: PanelId) => string;
		/** Velocities of drags that just ended, by panel, so the panel that lands carries its fling. */
		releases: Map<PanelId, PanelPoint>;
		reduced?: boolean;
		zIndex?: number;
		width?: number;
		icon?: Snippet<[PanelId]>;
		children: Snippet<[PanelId]>;
	}

	let {
		layout,
		root,
		bounds,
		insets,
		titleOf,
		releases,
		reduced = false,
		zIndex = 0,
		width = 288,
		icon,
		children
	}: Props = $props();

	const HEADER = 44;
	const DRAG_START = 4;
	const TAB_DETACH = 28;
	const PULL_OUT = 28;
	const PULL_OUT_SPEED = 110;
	const SLIDE_START = 2;

	const tabs = $derived(layout.tabs(root));
	const active = $derived(layout.activeTab(root));
	const folded = $derived(layout.isFolded(root));
	const tuck = $derived(layout.tuckOf(root));
	const frame = $derived(layout.frame(root, bounds, insets));
	const live = $derived(layout.live?.panel === root ? layout.live.placement : null);
	const isTabTarget = $derived(layout.live?.placement.tabInto === root);
	const lifted = $derived(!!live && !tuck);
	const uid = $props.id();
	const chrome = getPanelChrome();
	const cls = (part: Parameters<typeof panelClass>[1]) => panelClass(chrome, part);

	/** Keeps the selected tab in view when the tab strip is scrolled. */
	function scrollWhenActive(on: boolean) {
		return (el: HTMLElement) => {
			if (on) el.scrollIntoView?.({ block: 'nearest', inline: 'nearest', behavior: reduced ? 'auto' : 'smooth' });
		};
	}
	/** A folded group: a row for each tab under the title bar. */
	const stackedRows = $derived(folded && tabs.length > 1 ? tabs.filter((t) => t !== active) : []);

	const spring = new SpringPoint(untrack(() => ({ x: frame.x, y: frame.y })), {
		params: PANEL_MOTION.settle,
		reduced: () => reduced
	});
	$effect(() => () => spring.dispose());

	// Follow the pointer 1:1 on an axis while dragging free; spring onto snaps and drops.
	$effect(() => {
		const target = { x: frame.x, y: frame.y };
		const placement = live;
		untrack(() => {
			if (placement && !placement.tuck) {
				const snappedX = !!placement.glue || !!placement.holdX;
				const snappedY = !!placement.glue || !!placement.holdY;
				spring.set(target, { instant: { x: !snappedX, y: !snappedY } });
				return;
			}
			const velocity = releases.get(root);
			releases.delete(root);
			spring.set(target, { velocity, params: settleParams(layout.placementOf(root)) });
		});
	});

	/** How a panel comes to rest depends on what it landed on. */
	function settleParams(placement: ReturnType<typeof layout.placementOf>) {
		if (placement?.tuck) return PANEL_MOTION.tuck;
		if (placement?.glue) return PANEL_MOTION.glue;
		if (placement?.holdX || placement?.holdY) return PANEL_MOTION.snap;
		return PANEL_MOTION.settle;
	}

	// A short pop when another panel joins this group as a tab, or this panel glues to another.
	let seenTabs = untrack(() => tabs.length);
	let seenGlue = untrack(() => layout.placementOf(root)?.glue?.host);
	$effect(() => {
		const count = tabs.length;
		const glueHost = live ? seenGlue : layout.placementOf(root)?.glue?.host;
		untrack(() => {
			const joined = count > seenTabs;
			const glued = !!glueHost && glueHost !== seenGlue;
			seenTabs = count;
			seenGlue = glueHost;
			if ((joined || glued) && card && !reduced && typeof card.animate === 'function') {
				const curve = springCurve(PANEL_MOTION.pop);
				card.animate([{ scale: String(PANEL_MOTION.popScale) }, { scale: '1' }], {
					duration: curve.duration,
					easing: curve.easing
				});
			}
		});
	});

	let card = $state<HTMLElement | null>(null);
	let handle = $state<HTMLElement | null>(null);

	// Report the drawn size: the full panel's, or the handle's while tucked.
	$effect(() => {
		const el = tuck ? handle : card;
		if (!el || typeof ResizeObserver === 'undefined') {
			if (el) layout.measure(root, { width: el.offsetWidth || width, height: el.offsetHeight || HEADER }, { tucked: !!tuck });
			return;
		}
		const tucked = !!tuck;
		const report = () => layout.measure(root, { width: el.offsetWidth, height: el.offsetHeight }, { tucked });
		report();
		const observer = new ResizeObserver(report);
		observer.observe(el);
		return () => observer.disconnect();
	});

	const growFrom = $derived.by(() => {
		if (frame.x + frame.width >= bounds.width - insets.right - 48) return 'top right';
		if (frame.x <= insets.left + 48) return 'top left';
		if (frame.y <= insets.top + 48) return 'top center';
		return frame.x + frame.width / 2 < bounds.width / 2 ? 'top left' : 'top right';
	});

	// MARK: Pointer tracking

	interface Sample {
		t: number;
		x: number;
		y: number;
	}

	function velocityOf(samples: Sample[]): PanelPoint {
		const last = samples[samples.length - 1];
		if (!last || performance.now() - last.t > 60) return { x: 0, y: 0 };
		const first = samples.find((s) => last.t - s.t <= 100) ?? last;
		// At least one frame, so two events in the same millisecond never read as a huge fling.
		const dt = Math.max(1 / 60, (last.t - first.t) / 1000);
		if (first === last) return { x: 0, y: 0 };
		return { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
	}

	let suppressClick = false;

	/** Follows one pointer on the window until it lifts, so a drag survives this panel re-rendering. */
	function track(
		down: PointerEvent,
		handlers: {
			move: (d: PanelPoint, distance: number) => void;
			end: (d: PanelPoint, velocity: PanelPoint, moved: boolean) => void;
			cancel: () => void;
		}
	) {
		const samples: Sample[] = [{ t: performance.now(), x: down.clientX, y: down.clientY }];
		let moved = false;
		const onMove = (e: PointerEvent) => {
			if (e.pointerId !== down.pointerId) return;
			samples.push({ t: performance.now(), x: e.clientX, y: e.clientY });
			if (samples.length > 12) samples.shift();
			const d = { x: e.clientX - down.clientX, y: e.clientY - down.clientY };
			moved = true;
			handlers.move(d, Math.hypot(d.x, d.y));
		};
		const finish = (e: PointerEvent, cancelled: boolean) => {
			if (e.pointerId !== down.pointerId) return;
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onCancel);
			window.removeEventListener('keydown', onKey, true);
			if (cancelled) handlers.cancel();
			else handlers.end({ x: e.clientX - down.clientX, y: e.clientY - down.clientY }, velocityOf(samples), moved);
		};
		const onUp = (e: PointerEvent) => finish(e, false);
		const onCancel = (e: PointerEvent) => finish(e, true);
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return;
			e.preventDefault();
			window.removeEventListener('pointermove', onMove);
			window.removeEventListener('pointerup', onUp);
			window.removeEventListener('pointercancel', onCancel);
			window.removeEventListener('keydown', onKey, true);
			handlers.cancel();
		};
		window.addEventListener('pointermove', onMove);
		window.addEventListener('pointerup', onUp);
		window.addEventListener('pointercancel', onCancel);
		window.addEventListener('keydown', onKey, true);
	}

	const add = (a: PanelPoint, b: PanelPoint) => ({ x: a.x + b.x, y: a.y + b.y });

	function release(id: PanelId, at: PanelPoint, velocity: PanelPoint, margin = 0) {
		const projected = projectRelease(at, velocity, layout.sizeOf(id), bounds, { margin });
		if (!reduced) releases.set(id, velocity);
		layout.drag(id, projected, bounds, insets);
		layout.endDrag(id);
	}

	// MARK: Title bar

	function onHeaderPointerDown(e: PointerEvent) {
		if (e.button !== 0 || !e.isPrimary) return;
		const target = e.target as Element;
		if (target.closest('[data-panel-control]')) return;
		const tabEl = target.closest<HTMLElement>('[data-panel-tab]');
		const tab = tabs.length > 1 && tabEl ? tabEl.dataset.panelTab! : null;
		const start = { x: frame.x, y: frame.y };
		let dragging = false;
		let detached: PanelId | null = null;
		track(e, {
			move: (d, distance) => {
				if (!dragging) {
					if (distance < DRAG_START) return;
					dragging = true;
					if (!tab) layout.bringToFront(root);
				}
				if (tab) {
					if (!detached && distance > TAB_DETACH) {
						detached = tab;
						layout.detachTab(tab, add(start, d));
					}
					if (detached) layout.drag(detached, add(start, d), bounds, insets);
					return;
				}
				layout.drag(root, add(start, d), bounds, insets);
			},
			end: (d, velocity) => {
				if (!dragging) return;
				suppressClick = true;
				setTimeout(() => (suppressClick = false), 0);
				if (tab) {
					if (detached) release(detached, add(start, d), velocity);
					return;
				}
				release(root, add(start, d), velocity);
			},
			cancel: () => layout.cancelDrag()
		});
	}

	function onHeaderClickCapture(e: MouseEvent) {
		if (!suppressClick) return;
		suppressClick = false;
		e.stopPropagation();
		e.preventDefault();
	}

	function onGripKey(e: KeyboardEvent) {
		const step = e.shiftKey ? 48 : 8;
		const delta =
			e.key === 'ArrowLeft'
				? { x: -step, y: 0 }
				: e.key === 'ArrowRight'
					? { x: step, y: 0 }
					: e.key === 'ArrowUp'
						? { x: 0, y: -step }
						: e.key === 'ArrowDown'
							? { x: 0, y: step }
							: null;
		if (!delta) return;
		e.preventDefault();
		layout.bringToFront(root);
		layout.move(root, add({ x: frame.x, y: frame.y }, delta));
	}

	function onTabKey(e: KeyboardEvent, index: number) {
		const next = e.key === 'ArrowRight' ? index + 1 : e.key === 'ArrowLeft' ? index - 1 : null;
		if (next === null) return;
		e.preventDefault();
		const tab = tabs[(next + tabs.length) % tabs.length];
		layout.selectTab(tab);
		const el = (e.currentTarget as HTMLElement).parentElement?.querySelector<HTMLElement>(`[data-panel-tab="${CSS.escape(tab)}"]`);
		el?.focus();
	}

	function tuckNearest() {
		const side: PanelSide = frame.x + frame.width / 2 < bounds.width / 2 ? 'left' : 'right';
		layout.tuck(root, side, frame.y);
	}

	// MARK: Tucked handle

	function edgeBase(side: PanelSide, offset: number): PanelPoint {
		const size = layout.sizeOf(root);
		switch (side) {
			case 'left':
				return { x: 0, y: offset };
			case 'right':
				return { x: bounds.width - size.width, y: offset };
			case 'top':
				return { x: offset, y: 0 };
			case 'bottom':
				return { x: offset, y: bounds.height - Math.max(220, size.height) };
		}
	}

	function onHandlePointerDown(e: PointerEvent) {
		if (e.button !== 0 || !e.isPrimary || !tuck) return;
		const { side, offset } = tuck;
		const vertical = tuckSlidesVertically(side);
		let sliding = false;
		let pulledFrom: PanelPoint | null = null;
		track(e, {
			move: (d, distance) => {
				if (!sliding) {
					if (distance < SLIDE_START) return;
					sliding = true;
					layout.bringToFront(root);
				}
				if (pulledFrom || inwardDistance(side, d) > PULL_OUT) {
					if (!pulledFrom) {
						pulledFrom = edgeBase(side, offset);
						layout.untuck(root, bounds, insets);
					}
					layout.drag(root, add(pulledFrom, d), bounds, insets);
				} else {
					layout.slideTucked(root, offset + (vertical ? d.y : d.x), bounds, { rubberband: true });
				}
			},
			end: (d, velocity) => {
				if (!sliding) return;
				suppressClick = true;
				setTimeout(() => (suppressClick = false), 0);
				if (pulledFrom) {
					release(root, add(pulledFrom, d), velocity);
				} else if (inwardDistance(side, d) > PULL_OUT || inwardDistance(side, velocity) > PULL_OUT_SPEED) {
					const base = edgeBase(side, offset);
					layout.untuck(root, bounds, insets);
					release(root, add(base, d), velocity, layout.store.metrics.margin);
				} else {
					const along = offset + (vertical ? d.y : d.x);
					const coast = momentumDistance(vertical ? velocity.y : velocity.x) * 0.35;
					layout.slideTucked(root, along + coast, bounds);
				}
			},
			cancel: () => {
				if (pulledFrom) layout.cancelDrag();
				else layout.slideTucked(root, offset, bounds);
			}
		});
	}

	function onHandleClick() {
		if (suppressClick) {
			suppressClick = false;
			return;
		}
		layout.untuck(root, bounds, insets);
	}

	const handleCorners: Record<PanelSide, string> = {
		left: 'rounded-r-2xl border-l-0',
		right: 'rounded-l-2xl border-r-0',
		top: 'rounded-b-2xl border-t-0',
		bottom: 'rounded-t-2xl border-b-0'
	};

	const controlClass = `inline-flex size-8 shrink-0 items-center justify-center ${cls('control')}`;

	function openTab(tab: PanelId) {
		if (suppressClick) return;
		layout.selectTab(tab);
		layout.setFolded(root, false);
	}
</script>

<div
	class="pixerate-floating-panel absolute top-0 left-0 pointer-events-auto"
	data-panel-root={root}
	data-panel-tucked={tuck ? tuck.side : undefined}
	data-panel-folded={folded ? 'true' : undefined}
	data-panel-dragging={live ? 'true' : undefined}
	style:transform="translate3d({spring.x}px, {spring.y}px, 0)"
	style:z-index={live ? 1000 : zIndex}
	role="presentation"
	onpointerdown={() => layout.bringToFront(root)}
>
	{#if tuck}
		{@const extra = tabs.length - 1}
		<PanelTip content="Slide along the edge, pull out or click to show" side={tuck.side === 'left' ? 'right' : tuck.side === 'right' ? 'left' : tuck.side === 'top' ? 'bottom' : 'top'}>
			{#snippet children(tip)}
				<button
					bind:this={handle}
					type="button"
					class="flex touch-none items-center gap-1.5 px-3 py-2 text-xs font-semibold whitespace-nowrap select-none focus-visible:outline-2 focus-visible:outline-ring {cls('handle')} {handleCorners[tuck.side]}"
					aria-label="Show {titleOf(active)}{extra > 0 ? ` and ${extra} more` : ''}"
					{...withTip(tip, { onpointerdown: onHandlePointerDown, onclick: onHandleClick })}
					in:panelPresence={{ reduced, origin: tuck.side, scale: 0.94, from: tuck.side }}
				>
					{#if tuck.side === 'right'}<span class="h-5 w-1 rounded-full {cls('grip')}" aria-hidden="true"></span>{/if}
					{#if tuck.side === 'bottom'}<span class="h-1 w-5 rounded-full {cls('grip')}" aria-hidden="true"></span>{/if}
					{#if icon}<span class="inline-flex size-4 items-center justify-center" aria-hidden="true">{@render icon(active)}</span>{/if}
					<span>{titleOf(active)}{extra > 0 ? ` +${extra}` : ''}</span>
					{#if tuck.side === 'left'}<span class="h-5 w-1 rounded-full {cls('grip')}" aria-hidden="true"></span>{/if}
					{#if tuck.side === 'top'}<span class="h-1 w-5 rounded-full {cls('grip')}" aria-hidden="true"></span>{/if}
				</button>
			{/snippet}
		</PanelTip>
	{:else}
		<div
			role="group"
			bind:this={card}
			class="relative flex flex-col overflow-hidden rounded-[18px] {cls('surface')}"
			style:width="{width}px"
			style:transform={lifted && !reduced ? `scale(${PANEL_MOTION.lift})` : undefined}
			style:box-shadow={lifted ? PANEL_MOTION.liftShadow : undefined}
			style:transition={springTransition(['transform', 'box-shadow'], PANEL_MOTION.snappy, reduced)}
			aria-labelledby="{uid}-title"
			in:panelPresence={{ reduced, origin: growFrom }}
		>
			<!-- svelte-ignore a11y_no_static_element_interactions -->
			<div
				data-panel-header
				class="flex shrink-0 touch-none items-center gap-2 pr-2 pl-1.5 select-none"
				style:height="{HEADER}px"
				onpointerdown={onHeaderPointerDown}
				onclickcapture={onHeaderClickCapture}
				ondblclick={(e) => {
					if (!(e.target as Element).closest('[data-panel-control]')) layout.toggleFolded(root);
				}}
			>
				<PanelTip content="Drag to move; drop on another panel to make tabs">
					{#snippet children(tip)}
						<button
							type="button"
							class="flex h-8 w-5 shrink-0 cursor-grab items-center justify-center rounded-md focus-visible:outline-2 focus-visible:outline-ring active:cursor-grabbing"
							aria-label="Move {titleOf(active)} panel (arrow keys)"
							{...withTip(tip, { onkeydown: onGripKey })}
						>
							<span class="h-[18px] w-1 rounded-full {cls('grip')}" aria-hidden="true"></span>
						</button>
					{/snippet}
				</PanelTip>
				{#if tabs.length === 1 || stackedRows.length}
					{#if icon}<span class="inline-flex size-4 shrink-0 items-center justify-center text-muted-foreground" aria-hidden="true">{@render icon(active)}</span>{/if}
					<h2 id="{uid}-title" class="min-w-0 flex-1 cursor-grab truncate text-sm font-semibold">
						{titleOf(active)}{#if stackedRows.length}<span class="sr-only">, {stackedRows.map(titleOf).join(', ')}</span>{/if}
					</h2>
				{:else}
					<h2 id="{uid}-title" class="sr-only">{tabs.map(titleOf).join(', ')}</h2>
					<div role="tablist" aria-label="Tabs" class="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto [scrollbar-width:none]">
						{#each tabs as tab, i (tab)}
							{@const on = tab === active}
							<PanelTip content="{titleOf(tab)} (drag out to separate)">
								{#snippet children(tip)}
									<button
										type="button"
										role="tab"
										id="{uid}-tab-{i}"
										aria-selected={on}
										aria-controls="{uid}-body"
										tabindex={on ? 0 : -1}
										data-panel-tab={tab}
										{@attach scrollWhenActive(on)}
										class="flex shrink-0 items-center gap-1 rounded-full border {icon && !on ? 'px-1.5' : 'px-2.5'} py-1 text-xs whitespace-nowrap focus-visible:outline-2 focus-visible:outline-ring {on
											? cls('tabActive')
											: cls('tab')}"
										{...withTip(tip, { onclick: () => layout.selectTab(tab), onkeydown: (e: KeyboardEvent) => onTabKey(e, i) })}
									>
										{#if icon}<span class="inline-flex size-3.5 items-center justify-center" aria-hidden="true">{@render icon(tab)}</span>{/if}
										<!-- With icons, only the active tab spells out its title, so several fit the strip. -->
										<span class={icon && !on ? 'sr-only' : undefined}>{titleOf(tab)}</span>
									</button>
								{/snippet}
							</PanelTip>
						{/each}
					</div>
				{/if}
				<div class="flex shrink-0 items-center gap-1.5">
					<PanelTip content="Tuck to the edge">
						{#snippet children(tip)}
					<button
						type="button"
						data-panel-control
						class={controlClass}
						aria-label="Tuck {titleOf(active)} to the edge"
						{...withTip(tip, { onclick: tuckNearest })}
					>
						<svg viewBox="0 0 16 16" class="size-3.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
							<path d="M13.5 2.5v11M3 8h7M7 4.5 10.5 8 7 11.5" />
						</svg>
					</button>
						{/snippet}
					</PanelTip>
					<PanelTip content={folded ? 'Unfold' : 'Fold'}>
						{#snippet children(tip)}
					<button
						type="button"
						data-panel-control
						class={controlClass}
						aria-label="{folded ? 'Unfold' : 'Fold'} {titleOf(active)}"
						aria-expanded={!folded}
						aria-controls="{uid}-body"
						{...withTip(tip, { onclick: () => layout.toggleFolded(root) })}
					>
						<svg
							viewBox="0 0 16 16"
							class="size-3.5"
							style:transform={folded ? 'rotate(180deg)' : undefined}
							style:transition={springTransition(['transform'], PANEL_MOTION.snappy, reduced)}
							fill="none"
							stroke="currentColor"
							stroke-width="1.75"
							stroke-linecap="round"
							stroke-linejoin="round"
							aria-hidden="true"
						>
							<path d="M4 10l4-4 4 4" />
						</svg>
					</button>
						{/snippet}
					</PanelTip>
					<PanelTip content="Close">
						{#snippet children(tip)}
					<button
						type="button"
						data-panel-control
						class={controlClass}
						aria-label={tabs.length > 1 ? `Close the ${titleOf(active)} tab` : `Close ${titleOf(active)}`}
						{...withTip(tip, { onclick: () => layout.close(active) })}
					>
						<svg viewBox="0 0 16 16" class="size-3.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
							<path d="M4 4l8 8M12 4l-8 8" />
						</svg>
					</button>
						{/snippet}
					</PanelTip>
				</div>
			</div>
			{#if stackedRows.length}
				<!-- svelte-ignore a11y_no_static_element_interactions -->
				<div
					data-panel-folded-stack
					class="flex touch-none flex-col border-t border-border/60 py-1 select-none"
					onpointerdown={onHeaderPointerDown}
					onclickcapture={onHeaderClickCapture}
				>
					{#each stackedRows as tab (tab)}
						<button
							type="button"
							data-panel-folded-row={tab}
							class="mx-1 flex h-8 items-center gap-2 rounded-lg px-2.5 text-left text-xs font-medium focus-visible:outline-2 focus-visible:outline-ring {cls('foldedRow')}"
							aria-label="Show {titleOf(tab)}"
							onclick={() => openTab(tab)}
							in:panelPresence={{ reduced, origin: 'top center', scale: 0.98 }}
						>
							{#if icon}<span class="inline-flex size-3.5 shrink-0 items-center justify-center" aria-hidden="true">{@render icon(tab)}</span>{/if}
							<span class="truncate">{titleOf(tab)}</span>
						</button>
					{/each}
				</div>
			{/if}
			<div
				class="grid"
				style:grid-template-rows={folded ? '0fr' : '1fr'}
				style:transition={springTransition(['grid-template-rows'], PANEL_MOTION.snappy, reduced)}
			>
				<div class="min-h-0 overflow-hidden" inert={folded ? true : undefined}>
					<div
						id="{uid}-body"
						role={tabs.length > 1 ? 'tabpanel' : 'region'}
						aria-labelledby={tabs.length > 1 ? `${uid}-tab-${tabs.indexOf(active)}` : `${uid}-title`}
						class="overflow-y-auto overscroll-contain border-t border-border/60"
						style:max-height="{Math.max(120, bounds.height - 24 - HEADER)}px"
					>
						{#key active}
							<div class="p-3.5" in:tabSwap={{ reduced }}>
								{@render children(active)}
							</div>
						{/key}
					</div>
				</div>
			</div>
			{#if isTabTarget}
				<div class="pointer-events-none absolute inset-0 rounded-[18px] bg-primary/5 ring-2 ring-primary ring-inset" aria-hidden="true"></div>
			{/if}
		</div>
	{/if}
</div>
