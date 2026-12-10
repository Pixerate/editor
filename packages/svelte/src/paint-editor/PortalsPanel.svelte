<script lang="ts">
  import { MAX_PORTALS, type PaintEditorController } from '@pixerate/editor/paint-editor';
  import { attempt, button, paintEditorState, panel } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    class?: string;
  }
  let { controller, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  const portals = $derived(editor.current.document.portals ?? []);
  let error = $state<string | null>(null);
  const run = (fn: () => unknown) => attempt(fn, (m) => (error = m));
</script>

<!-- Portals panel (#1011): pick the portal brush, list the portals, remove one or clear them all. -->
<div class={`${panel} ${className}`} data-testid="portals-panel">
  <div class="flex items-center justify-between">
    <span class="font-medium text-slate-300">Portals ({portals.length}/{MAX_PORTALS})</span>
    <div class="flex gap-1">
      <button type="button" class={button} disabled={portals.length >= MAX_PORTALS} onclick={() => run(() => controller.setBrush({ id: 'portal-paint' }))}>Portal brush</button>
      {#if portals.length > 0}
        <button type="button" class={button} onclick={() => run(() => controller.clearPortals())}>Clear portals</button>
      {/if}
    </div>
  </div>
  {#if portals.length < 2}
    <p class="text-[11px] text-slate-500">Paint two or more portals; a stroke into one comes out of all the others.</p>
  {/if}
  {#each portals as p (p.id)}
    <div class="flex items-center justify-between text-[11px]" data-portal={p.id}>
      <span class="font-mono text-slate-300">{p.id} ({Math.round(p.center.x)}, {Math.round(p.center.y)}) · {Math.round(p.angle)}°</span>
      <button type="button" aria-label={`Remove portal ${p.id}`} class="px-1 text-slate-400 hover:text-white" onclick={() => run(() => controller.removePortals([p.id]))}>×</button>
    </div>
  {/each}
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
