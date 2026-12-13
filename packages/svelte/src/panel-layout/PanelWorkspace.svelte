<script lang="ts">
	import type { Snippet } from 'svelte';
	import { fade } from 'svelte/transition';
	import { NO_PANEL_INSETS, PANEL_MOTION, seamRect, type PanelId, type PanelInsets, type PanelPoint, type PanelRect } from '@pixerate/editor/panel-layout';
	import type { PanelLayoutState } from './panelLayoutState.svelte.js';
	import FloatingPanel from './FloatingPanel.svelte';
	import { createPrefersReducedMotion } from '../canvas/prefersReducedMotion.svelte.js';
	import { panelPresence } from './motion.js';
	import type { PanelDescriptor } from './types.js';

	/**
	 * A workspace of floating panels over whatever it covers (a canvas). It fills its positioned
	 * parent and lets pointer events through except on panels. Offer panels with `panels`, in the
	 * order they stack before the person moves them; render each panel's content with `panel`.
	 * Several panels can be open at once.
	 */
	interface Props {
		layout: PanelLayoutState;
		panels: PanelDescriptor[];
		/** Room fixed chrome takes; unmoved panels stack inside it and snapping pulls to it. */
		insets?: PanelInsets;
		/** Panel width in pixels. */
		panelWidth?: number;
		/** Follow `prefers-reduced-motion` (default) or force reduced motion on or off. */
		reducedMotion?: boolean;
		class?: string;
		/** Accessible name of the workspace region. */
		label?: string;
		panel: Snippet<[PanelId]>;
		icon?: Snippet<[PanelId]>;
	}

	let {
		layout,
		panels,
		insets = NO_PANEL_INSETS,
		panelWidth = 288,
		reducedMotion,
		class: className = '',
		label = 'Panels',
		panel,
		icon
	}: Props = $props();

	const prefersReduced = createPrefersReducedMotion();
	const reduced = $derived(reducedMotion ?? prefersReduced.current);

	let width = $state(0);
	let height = $state(0);
	const bounds = $derived({ width, height });

	const titles = $derived(new Map(panels.map((p) => [p.id, p.title])));
	const titleOf = (id: PanelId) => titles.get(id) ?? id;
	const releases = new Map<PanelId, PanelPoint>();

	$effect(() => {
		layout.setAvailable(panels.map((p) => p.id));
	});

	const roots = $derived(layout.visibleRoots());

	function frameOf(id: PanelId): PanelRect {
		return layout.frame(id, bounds, insets);
	}

	/** Seams between glued panels that are both in view. */
	const seams = $derived.by(() => {
		if (width <= 0) return [];
		const out: { id: PanelId; rect: PanelRect; live: boolean }[] = [];
		const visible = new Set(roots);
		const liveId = layout.live?.panel;
		for (const id of roots) {
			const glue = layout.placementOf(id)?.glue;
			if (!glue || !visible.has(glue.host) || layout.isTucked(id) || layout.isTucked(glue.host)) continue;
			out.push({ id, rect: seamRect(frameOf(glue.host), frameOf(id), glue.side), live: id === liveId });
		}
		return out;
	});

	const tabTarget = $derived.by(() => {
		const into = layout.live?.placement.tabInto;
		return into && roots.includes(into) && width > 0 ? frameOf(into) : null;
	});
</script>

<div
	class="pixerate-panel-workspace pointer-events-none absolute inset-0 {className}"
	role="region"
	aria-label={label}
	bind:clientWidth={width}
	bind:clientHeight={height}
>
	{#if width > 0 && height > 0}
		{#each seams as seam (seam.id)}
			<div
				class="pointer-events-none absolute top-0 left-0 rounded-full {seam.live ? 'bg-primary shadow-[0_0_8px] shadow-primary/60' : 'bg-foreground/20'}"
				style:transform="translate({seam.rect.x}px, {seam.rect.y}px)"
				style:width="{seam.rect.width}px"
				style:height="{seam.rect.height}px"
				aria-hidden="true"
				transition:fade={{ duration: reduced ? PANEL_MOTION.reduced.duration : 120 }}
			></div>
		{/each}
		{#each roots as root, i (root)}
			<FloatingPanel
				{layout}
				{root}
				{bounds}
				{insets}
				{titleOf}
				{releases}
				{reduced}
				{icon}
				zIndex={i + 1}
				width={panelWidth}
			>
				{#snippet children(id)}{@render panel(id)}{/snippet}
			</FloatingPanel>
		{/each}
		{#if tabTarget}
			<div
				class="pointer-events-none absolute top-0 left-0 z-[1001] flex items-center gap-1.5 rounded-full border border-border bg-background/95 px-2.5 py-1 text-xs font-semibold text-foreground shadow-lg backdrop-blur"
				style:transform="translate({tabTarget.x + tabTarget.width / 2 - 68}px, {Math.max(8, tabTarget.y - 30)}px)"
				role="status"
				in:panelPresence={{ reduced, origin: 'bottom center', scale: 0.94 }}
			>
				<svg viewBox="0 0 16 16" class="size-3.5" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true">
					<rect x="2.5" y="4.5" width="11" height="9" rx="2" /><path d="M5 2.5h6M8 7v4M6 9h4" />
				</svg>
				Combine as tab
			</div>
		{/if}
	{/if}
</div>
