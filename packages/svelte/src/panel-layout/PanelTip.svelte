<script lang="ts">
	import type { Snippet } from 'svelte';
	import { getPanelChrome } from './chrome.js';

	/** A control's tooltip: the host's (see `setPanelChrome`), or a plain `title`. */
	interface Props {
		content: string;
		side?: 'top' | 'bottom' | 'left' | 'right';
		children: Snippet<[Record<string, unknown>]>;
	}

	let { content, side = 'top', children: trigger }: Props = $props();
	const Tooltip = getPanelChrome().Tooltip;
</script>

{#if Tooltip}
	<Tooltip {content} {side}>
		{#snippet children(props)}{@render trigger(props)}{/snippet}
	</Tooltip>
{:else}
	{@render trigger({ title: content })}
{/if}
