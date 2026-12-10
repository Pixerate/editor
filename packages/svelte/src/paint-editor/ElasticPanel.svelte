<script lang="ts">
  import { type PaintEditorController } from '@pixerate/editor/paint-editor';
  import { attempt, button, paintEditorState, panel } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    /** Run the elastic clock in real time while the panel is shown (default true). */
    live?: boolean;
    class?: string;
  }
  let { controller, live = true, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  const elastic = $derived((void editor.current.document.elastic, controller.listElastic().elastic));
  const moving = $derived(elastic.some((e) => e.state === 'moving'));
  // The panel starts playing or paused as `live` says; the button toggles it after that.
  // svelte-ignore state_referenced_locally
  let playing = $state(live);
  let error = $state<string | null>(null);
  const run = (fn: () => unknown) => attempt(fn, (m) => (error = m));
  $effect(() => {
    if (!playing) return;
    const player = controller.playElastic();
    return () => player.stop();
  });
  /** Picks the rubber band, adding a stroke layer to paint it on when the active layer is not one. */
  const selectBrush = () => {
    const active = controller.document.activeLayerId;
    if (!active || !controller.isLiveStrokeLayer(active)) controller.addLayer({ type: 'strokes', name: 'Elastic' });
    controller.setBrush({ id: 'rubber-band' });
  };
  /** Plucks a stroke at the middle of its free points, 20 px up, and lets go. */
  const pluck = (e: (typeof elastic)[number]) => {
    const free = e.path.filter((_, i) => !((e.pins !== 'none' && i === 0) || (e.pins === 'ends' && i === e.path.length - 1)));
    const p = free[Math.floor(free.length / 2)];
    if (p) controller.pluckElastic({ id: e.id, x: p.x, y: p.y, dx: 0, dy: -20 });
  };
</script>

<!-- Elastic panel (#832): pick an elastic brush (on a stroke layer), run the elastic clock, pluck and cure springy strokes. -->
<div class={`${panel} ${className}`} data-testid="elastic-panel">
  <div class="flex items-center justify-between">
    <span class="font-medium text-slate-300">Elastic ({elastic.length})</span>
    <div class="flex gap-1">
      <button type="button" class={button} onclick={() => run(selectBrush)}>Elastic brush</button>
      <button type="button" class={button} aria-pressed={playing} onclick={() => (playing = !playing)}>{playing ? 'Pause' : 'Play'}</button>
      <button type="button" class={button} disabled={!moving} onclick={() => run(() => controller.advanceElastic(1))}>+1 s</button>
      {#if elastic.length > 0}
        <button type="button" class={button} onclick={() => run(() => controller.cureElastic())}>Cure all</button>
      {/if}
    </div>
  </div>
  {#if !elastic.length}
    <p class="text-[11px] text-slate-500">Paint with an elastic brush on a stroke layer: the stroke stays springy, pulling straight between its ends. Pluck it to make it ring; cure it to keep its shape.</p>
  {/if}
  {#each elastic as e (e.id)}
    <div class="flex items-center justify-between text-[11px]" data-elastic={e.id}>
      <span class="font-mono text-slate-300">{e.id} · {e.strokeId} {e.state} · tension {e.tension}</span>
      <span class="flex gap-1">
        <button type="button" aria-label={`Pluck ${e.id}`} class="px-1 text-slate-400 hover:text-white" onclick={() => run(() => pluck(e))}>↟</button>
        <button type="button" aria-label={`Cure ${e.id}`} class="px-1 text-slate-400 hover:text-white" onclick={() => run(() => controller.cureElastic({ ids: [e.id] }))}>✓</button>
      </span>
    </div>
  {/each}
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
