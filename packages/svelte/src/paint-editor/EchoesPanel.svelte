<script lang="ts">
  import type { PaintEditorController } from '@pixerate/editor/paint-editor';
  import { attempt, button, paintEditorState, panel } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    /** Run the echo clock in real time while the panel is shown (default true). */
    live?: boolean;
    class?: string;
  }
  let { controller, live = true, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  const pending = $derived(editor.current.document.echoes?.pending ?? []);
  const clock = $derived(editor.current.document.echoes?.clock ?? 0);
  // The panel starts playing or paused as `live` says; the button toggles it after that.
  // svelte-ignore state_referenced_locally
  let playing = $state(live);
  let error = $state<string | null>(null);
  const run = (fn: () => unknown) => attempt(fn, (m) => (error = m));
  $effect(() => {
    if (!playing) return;
    const player = controller.playEchoes();
    return () => player.stop();
  });
</script>

<!-- Echoes panel (#838): pick the echo brush, run the echo clock, list and silence waiting echoes. -->
<div class={`${panel} ${className}`} data-testid="echoes-panel">
  <div class="flex items-center justify-between">
    <span class="font-medium text-slate-300">Echoes ({pending.length}) · {clock.toFixed(1)} s</span>
    <div class="flex gap-1">
      <button type="button" class={button} onclick={() => run(() => controller.setBrush({ id: 'echo-ink' }))}>Echo brush</button>
      <button type="button" class={button} aria-pressed={playing} onclick={() => (playing = !playing)}>{playing ? 'Pause' : 'Play'}</button>
      <button type="button" class={button} disabled={!pending.length} onclick={() => run(() => controller.advanceEchoes(1))}>+1 s</button>
      {#if pending.length > 0}
        <button type="button" class={button} onclick={() => run(() => controller.silenceEchoes())}>Silence</button>
      {/if}
    </div>
  </div>
  {#if !pending.length}
    <p class="text-[11px] text-slate-500">Paint with an echo brush; its stroke repeats, fainter and drifting, as time passes.</p>
  {/if}
  {#each pending.slice(0, 8) as e (e.id)}
    <div class="flex items-center justify-between text-[11px]" data-echo={e.id}>
      <span class="font-mono text-slate-300">{e.id} · {e.strokeId} #{e.n} in {Math.max(0, e.at - clock).toFixed(1)} s</span>
      <button type="button" aria-label={`Silence the echoes of ${e.strokeId}`} class="px-1 text-slate-400 hover:text-white" onclick={() => run(() => controller.silenceEchoes({ strokeId: e.strokeId }))}>×</button>
    </div>
  {/each}
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
