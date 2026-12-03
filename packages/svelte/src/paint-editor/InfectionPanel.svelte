<script lang="ts">
  import type { PaintEditorController } from '@pixerate/editor/paint-editor';
  import { attempt, button, paintEditorState, panel } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    /** Run the infection clock in real time while the panel is shown (default true). */
    live?: boolean;
    class?: string;
  }
  let { controller, live = true, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  const infections = $derived((void editor.current.document.infection, controller.listInfections().infections));
  const spreading = $derived(infections.some((e) => e.state === 'spreading'));
  // The panel starts playing or paused as `live` says; the button toggles it after that.
  // svelte-ignore state_referenced_locally
  let playing = $state(live);
  let error = $state<string | null>(null);
  const run = (fn: () => unknown) => attempt(fn, (m) => (error = m));
  $effect(() => {
    if (!playing) return;
    const player = controller.playInfection();
    return () => player.stop();
  });
</script>

<!-- Infection panel (#831): pick the infection brush, run the infection clock, list and cure outbreaks. -->
<div class={`${panel} ${className}`} data-testid="infection-panel">
  <div class="flex items-center justify-between">
    <span class="font-medium text-slate-300">Infection ({infections.length})</span>
    <div class="flex gap-1">
      <button type="button" class={button} onclick={() => run(() => controller.setBrush({ id: 'contagion' }))}>Infection brush</button>
      <button type="button" class={button} aria-pressed={playing} onclick={() => (playing = !playing)}>{playing ? 'Pause' : 'Play'}</button>
      <button type="button" class={button} disabled={!spreading} onclick={() => run(() => controller.advanceInfection(1))}>+1 s</button>
      {#if infections.length > 0}
        <button type="button" class={button} onclick={() => run(() => controller.cureInfection())}>Cure all</button>
      {/if}
    </div>
  </div>
  {#if !infections.length}
    <p class="text-[11px] text-slate-500">Paint with an infection brush across other paint: as time passes it spreads through the paint it touches and turns it its colour. Bare canvas stops it.</p>
  {/if}
  {#each infections as e (e.id)}
    <div class="flex items-center justify-between text-[11px]" data-infection={e.id}>
      <span class="font-mono text-slate-300">
        <span class="mr-1 inline-block h-2 w-2 rounded-full align-middle" style:background={e.colour}></span>
        {e.id} · {e.strokeId} {e.state === 'spent' ? 'spent' : `${Math.round(e.reached)} / ${e.reach} px`} · {e.infected} px
      </span>
      <button type="button" aria-label={`Cure ${e.id}`} class="px-1 text-slate-400 hover:text-white" onclick={() => run(() => controller.cureInfection({ ids: [e.id] }))}>✚</button>
    </div>
  {/each}
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
