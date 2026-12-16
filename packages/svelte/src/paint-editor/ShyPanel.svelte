<script lang="ts">
  import type { PaintEditorController } from '@pixerate/editor/paint-editor';
  import { attempt, button, paintEditorState, panel } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    class?: string;
  }
  let { controller, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  // listShy gives each stroke's furthest moved part (shy paint bends locally).
  const entries = $derived(editor.current.document.shy ? controller.listShy().shy : []);
  let error = $state<string | null>(null);
  const run = (fn: () => unknown) => attempt(fn, (m) => (error = m));
</script>

<!-- Shy panel (#839): pick the shy brush, list how far shy strokes have fled, and calm them. -->
<div class={`${panel} ${className}`} data-testid="shy-panel">
  <div class="flex items-center justify-between">
    <span class="font-medium text-slate-300">Shy ({entries.length})</span>
    <div class="flex gap-1">
      <button type="button" class={button} onclick={() => run(() => controller.setBrush({ id: 'wallflower' }))}>Shy brush</button>
      {#if entries.length > 0}
        <button type="button" class={button} onclick={() => run(() => controller.calmShy())}>Calm all</button>
      {/if}
    </div>
  </div>
  {#if !entries.length}
    <p class="text-[11px] text-slate-500">Paint with a shy brush, then paint near it: it moves away from the new stroke.</p>
  {/if}
  {#each entries as e (e.id)}
    <div class="flex items-center justify-between text-[11px]" data-shy={e.id}>
      <span class="font-mono text-slate-300">{e.id} · {e.strokeId} {e.offset.x || e.offset.y ? `moved up to ${e.offset.x}, ${e.offset.y} px` : 'at home'} · {e.retreats}×</span>
      <button type="button" aria-label={`Calm ${e.id}`} class="px-1 text-slate-400 hover:text-white" onclick={() => run(() => controller.calmShy({ ids: [e.id] }))}>⊘</button>
    </div>
  {/each}
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
