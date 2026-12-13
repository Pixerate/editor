<script lang="ts">
  import type { ImageEditorController } from '@pixerate/editor/image-editor';
  import { LayerPanel } from '../../src/image-editor';

  let { controller, onAction }: { controller: ImageEditorController; onAction: (layerId: string) => void } = $props();
</script>

<LayerPanel {controller} panelId="properties" blendModesLabel="Mix">
  {#snippet blendActions({ layer, close })}
    <button
      type="button"
      data-testid="host-blend-action"
      onclick={() => {
        onAction(layer.id);
        close();
      }}>Fit it in</button
    >
  {/snippet}
</LayerPanel>
