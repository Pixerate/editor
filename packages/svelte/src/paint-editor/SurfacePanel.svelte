<script lang="ts">
  import { GROUND_TIME_BUTTON, SURFACE_GROUPINGS, SURFACE_LIBRARY, readPath, surfaceSliders, type PaintEditorController } from '@pixerate/editor/paint-editor';
  import PaintSlider from './PaintSlider.svelte';
  import { attempt, paintEditorState } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    class?: string;
  }
  let { controller, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  const surface = $derived(editor.current.document.surface);
  const current = $derived.by(() => {
    void editor.current;
    return controller.getSurface().surface;
  });
  let error = $state<string | null>(null);
  const run = (fn: () => unknown) => attempt(fn, (m) => (error = m));
  const groups = SURFACE_GROUPINGS.map((g) => ({ ...g, list: SURFACE_LIBRARY.filter((s) => g.families.includes(s.family)) })).filter((g) => g.list.length);
</script>

<!-- What the painting is on (#966): the surface catalog by group, ordinary to strange, the current surface, and sliders for what it sets (each change one undo step). -->
<div class={`flex flex-col gap-1.5 ${className}`} data-testid="surface-panel">
  <span class="font-medium text-slate-300">Surface</span>
  {#each groups as g (g.id)}
    <div>
      <div class="mb-0.5 text-[10px] uppercase tracking-wide text-slate-500">{g.label}</div>
      <div class="flex flex-wrap gap-1" role="listbox" aria-label={`${g.label} surfaces`}>
        {#each g.list as s (s.id)}
          <button
            type="button"
            role="option"
            aria-selected={current.id === s.id}
            title={s.description}
            class={`rounded px-1.5 py-0.5 text-[11px] ${current.id === s.id ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
            onclick={() => run(() => controller.setSurface({ id: s.id }))}
          >
            {s.name}
          </button>
        {/each}
      </div>
    </div>
  {/each}
  <div class="text-slate-300" data-testid="surface-name">{current.name}</div>
  {#if surface}
    {#each surfaceSliders(surface) as c (c.path)}
      <PaintSlider control={c} value={readPath(surface.settings, c.path)} oncommit={(v) => run(() => controller.setSurfaceValue(c.path, v))} />
    {/each}
  {/if}
  {#if (surface?.settings as { memory?: unknown; life?: unknown } | undefined)?.memory || (surface?.settings as { life?: unknown } | undefined)?.life}
    <button
      type="button"
      data-testid="ground-time"
      title={GROUND_TIME_BUTTON.title}
      class="self-start rounded bg-slate-800 px-1.5 py-0.5 text-[11px] text-slate-200 hover:bg-slate-700"
      onclick={() => run(() => controller.advanceGroundTime(GROUND_TIME_BUTTON.hours))}
    >
      {GROUND_TIME_BUTTON.label}
    </button>
  {/if}
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
