<script lang="ts">
  import type { PaintEditorController } from '@pixerate/editor/paint-editor';
  import { attempt, button, paintEditorState, panel } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    class?: string;
  }
  let { controller, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  const wells = $derived(editor.current.document.gravityWells ?? []);
  let error = $state<string | null>(null);
  const run = (fn: () => unknown) => attempt(fn, (m) => (error = m));
</script>

<!-- Gravity panel (#840): pick a gravity brush, list the wells, flip attract / repel, remove them. -->
<div class={`${panel} ${className}`} data-testid="gravity-panel">
  <div class="flex items-center justify-between">
    <span class="font-medium text-slate-300">Gravity wells ({wells.length})</span>
    <div class="flex gap-1">
      <button type="button" class={button} onclick={() => run(() => controller.setBrush({ id: 'gravity-well' }))}>Well</button>
      <button type="button" class={button} onclick={() => run(() => controller.setBrush({ id: 'antigravity-well' }))}>Antigravity</button>
      {#if wells.length > 0}
        <button type="button" class={button} onclick={() => run(() => controller.removeGravityWells(wells.map((w) => w.id)))}>Clear</button>
      {/if}
    </div>
  </div>
  {#if !wells.length}
    <p class="text-[11px] text-slate-500">Draw a well, then paint wet paint near it: the water flows toward it (or away, with antigravity).</p>
  {/if}
  {#each wells as w (w.id)}
    <div class="flex items-center justify-between text-[11px]" data-well={w.id}>
      <span class="font-mono text-slate-300">{w.id} · {w.sign} · mass {w.mass.toFixed(2)} · {Math.round(w.reach)} px</span>
      <span class="flex gap-1">
        <button type="button" aria-label={`Make ${w.id} ${w.sign === 'repel' ? 'attract' : 'repel'}`} class="px-1 text-slate-400 hover:text-white" onclick={() => run(() => controller.updateGravityWell(w.id, { sign: w.sign === 'repel' ? 'attract' : 'repel' }))}>⇅</button>
        <button type="button" aria-label={`Remove ${w.id}`} class="px-1 text-slate-400 hover:text-white" onclick={() => run(() => controller.removeGravityWells([w.id]))}>×</button>
      </span>
    </div>
  {/each}
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
