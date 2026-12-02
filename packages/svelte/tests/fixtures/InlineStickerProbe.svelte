<script lang="ts">
  import type { InlineStickerViewState } from "@pixerate/editor";

  let { view }: { view: InlineStickerViewState } = $props();
</script>

<span class="probe-sticker" data-id={view.id} data-size={view.size}>{view.label ?? view.shortcode}</span>
