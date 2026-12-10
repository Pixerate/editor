<script lang="ts">
  import { solveColourshift, type PaintEditorController } from '@pixerate/editor/paint-editor';
  import { attempt, button, paintEditorState, panel } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    class?: string;
  }
  let { controller, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  let face = $state('#db2777');
  let grazing = $state('#16a34a');
  let base = $state('#111111');
  const s = $derived(solveColourshift(face, grazing, base));
  let error = $state<string | null>(null);
  const apply = () =>
    attempt(
      () => {
        if (!editor.current.brush.iridescence) controller.setBrush({ id: 'chameleon-magenta-green' });
        controller.setBrush({ iridescence: { ...s.iridescence, pressureToThickness: 0 } });
        controller.setColor(base);
      },
      (m) => (error = m),
    );
</script>

<!-- Colourshift panel (#862): pick the face-on and grazing colours, see what the solved film shows, paint with it. -->
<div class={`${panel} ${className}`} data-testid="colourshift-panel">
  <span class="font-medium text-slate-300">Colourshift</span>
  <p class="text-[11px] text-slate-500">Choose the colour face-on and at a grazing angle; the film that comes closest is solved for you. Tilt the view to see it shift.</p>
  <div class="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
    <label class="flex items-center gap-1">Face <input type="color" aria-label="Face-on colour" bind:value={face} /></label>
    <label class="flex items-center gap-1">Grazing <input type="color" aria-label="Grazing colour" bind:value={grazing} /></label>
    <label class="flex items-center gap-1">Base <input type="color" aria-label="Base colour" bind:value={base} /></label>
  </div>
  <p class="text-[11px] text-slate-400" data-colourshift-film>
    Shows <span aria-label="Face-on colour shown" class="inline-block h-3 w-3 rounded-sm border border-slate-600 align-middle" style:background={s.face.shows}></span>
    → <span aria-label="Grazing colour shown" class="inline-block h-3 w-3 rounded-sm border border-slate-600 align-middle" style:background={s.grazing.shows}></span>
    · {s.iridescence.thickness} nm, ior {s.iridescence.ior}{s.close ? '' : ' · not reachable, closest shown'}
  </p>
  <button type="button" class={button} onclick={apply}>Paint this colourshift</button>
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
