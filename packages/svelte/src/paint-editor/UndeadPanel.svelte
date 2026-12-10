<script lang="ts">
  import type { PaintEditorController } from '@pixerate/editor/paint-editor';
  import { attempt, button, paintEditorState, panel } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    /** Run the undead clock in real time while the panel is shown (default true). */
    live?: boolean;
    class?: string;
  }
  let { controller, live = true, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  const entries = $derived(editor.current.document.undead?.entries ?? []);
  const clock = $derived(editor.current.document.undead?.clock ?? 0);
  const rising = $derived(entries.some((e) => e.at !== null));
  // The panel starts playing or paused as `live` says; the button toggles it after that.
  // svelte-ignore state_referenced_locally
  let playing = $state(live);
  let error = $state<string | null>(null);
  const run = (fn: () => unknown) => attempt(fn, (m) => (error = m));
  $effect(() => {
    if (!playing) return;
    const player = controller.playUndead();
    return () => player.stop();
  });
</script>

<!-- Undead panel (#834): pick the undead brush, run the undead clock, list and seal undead strokes. -->
<div class={`${panel} ${className}`} data-testid="undead-panel">
  <div class="flex items-center justify-between">
    <span class="font-medium text-slate-300">Undead ({entries.length})</span>
    <div class="flex gap-1">
      <button type="button" class={button} onclick={() => run(() => controller.setBrush({ id: 'grave-ink' }))}>Undead brush</button>
      <button type="button" class={button} aria-pressed={playing} onclick={() => (playing = !playing)}>{playing ? 'Pause' : 'Play'}</button>
      <button type="button" class={button} disabled={!rising} onclick={() => run(() => controller.advanceUndead(1))}>+1 s</button>
      {#if entries.length > 0}
        <button type="button" class={button} onclick={() => run(() => controller.sealUndead())}>Seal all</button>
      {/if}
    </div>
  </div>
  {#if !entries.length}
    <p class="text-[11px] text-slate-500">Paint with an undead brush, then erase or cover it: it seeps back, fainter each time, until it is sealed.</p>
  {/if}
  {#each entries as e (e.id)}
    <div class="flex items-center justify-between text-[11px]" data-undead={e.id}>
      <span class="font-mono text-slate-300">{e.id} · {e.strokeId} {e.at === null ? 'resting' : `rises in ${Math.max(0, e.at - clock).toFixed(1)} s`}</span>
      <button type="button" aria-label={`Seal ${e.id}`} class="px-1 text-slate-400 hover:text-white" onclick={() => run(() => controller.sealUndead({ ids: [e.id] }))}>⊘</button>
    </div>
  {/each}
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
