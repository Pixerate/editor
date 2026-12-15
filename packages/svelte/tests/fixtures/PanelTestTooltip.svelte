<script lang="ts">
	import type { PanelTooltipProps } from '../../src/panel-layout';

	// A host tooltip for tests: marks its trigger and counts the trigger's clicks it sees.
	let { content, children }: PanelTooltipProps = $props();
</script>

<span data-tip={content}>
	{@render children({
		'data-tip-trigger': content,
		onclick: () => ((globalThis as { tipClicks?: number }).tipClicks = ((globalThis as { tipClicks?: number }).tipClicks ?? 0) + 1)
	})}
</span>
