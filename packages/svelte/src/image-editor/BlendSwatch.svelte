<script lang="ts">
  import { renderBlendModeSwatch, type BlendMode } from '@pixerate/editor/image-editor';

  interface Props {
    /** The blend mode to picture; `pass-through` is pictured as Normal. */
    mode: BlendMode | 'pass-through';
    /** Drawing size in canvas pixels; CSS sizes the element. */
    width?: number;
    height?: number;
    class?: string;
  }

  let { mode, width = 48, height = 36, class: className = '' }: Props = $props();

  let canvas = $state<HTMLCanvasElement | null>(null);
  $effect(() => {
    const ctx = canvas?.getContext('2d');
    if (!ctx) return;
    const data = renderBlendModeSwatch(mode === 'pass-through' ? 'normal' : mode, width, height);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  });
</script>

<canvas bind:this={canvas} {width} {height} class="block rounded-[4px] {className}" aria-hidden="true"></canvas>
