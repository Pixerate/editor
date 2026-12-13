<script module lang="ts">
  import type { ImageLayer as Layer } from '@pixerate/editor/image-editor';
  /** What the `actions` snippet gets: the layer, and a way to close the picker. */
  export interface BlendModePickerActionsContext {
    layer: Layer;
    close: () => void;
  }
</script>

<script lang="ts">
  import {
    IMAGE_BLEND_MODE_GROUPS,
    imageBlendModeInfo,
    type BlendMode,
    type ImageEditorController,
    type ImageLayer,
  } from '@pixerate/editor/image-editor';
  import type { Snippet } from 'svelte';
  import BlendSwatch from './BlendSwatch.svelte';

  type LayerBlend = BlendMode | 'pass-through';

  interface Props {
    controller: ImageEditorController;
    /** The layer whose blend mode this shows and changes. */
    layer: ImageLayer;
    /**
     * More ways to blend the layer, shown above the modes when the picker is open (an app's
     * generative "fit into the scene" actions, for example). Gets the layer and `close`.
     */
    actions?: Snippet<[BlendModePickerActionsContext]>;
    /** The heading above the mode tiles; default "Blend mode". */
    modesLabel?: string;
    /** Open at first; default false. */
    open?: boolean;
    class?: string;
  }

  let { controller, layer, actions, modesLabel = 'Blend mode', open = $bindable(false), class: className = '' }: Props = $props();

  const current = $derived(layer.blend as LayerBlend);
  const locked = $derived(!!layer.locks?.all);
  const label = $derived(current === 'pass-through' ? 'Pass Through' : (imageBlendModeInfo(current)?.label ?? current));
  const summary = $derived(
    current === 'normal'
      ? 'On top, colours unchanged'
      : current === 'pass-through'
        ? 'The group’s layers blend as if ungrouped'
        : 'Mixed with what’s underneath',
  );
  const groups = $derived(
    layer.type === 'group'
      ? [{ id: 'pass-through', label: 'Group', modes: ['pass-through'] as LayerBlend[] }, ...IMAGE_BLEND_MODE_GROUPS]
      : IMAGE_BLEND_MODE_GROUPS,
  );

  /** The mode the layer had before a hover preview, while one is showing. */
  let previewFrom: { id: string; mode: LayerBlend } | null = null;

  function apply(mode: LayerBlend, history: boolean) {
    try {
      controller.setLayerProperties(layer.id, { blend: mode as never }, history);
    } catch {
      // Refused (locked layer): the tiles are disabled then, so this is a race; leave it.
    }
  }

  function preview(mode: LayerBlend) {
    if (locked) return;
    if (!previewFrom) previewFrom = { id: layer.id, mode: current };
    if (mode !== current) apply(mode, false);
  }

  function endPreview() {
    if (!previewFrom) return;
    const { id, mode } = previewFrom;
    previewFrom = null;
    if (id === layer.id && current !== mode) apply(mode, false);
  }

  function choose(mode: LayerBlend) {
    endPreview();
    if (mode !== current) apply(mode, true);
    open = false;
  }

  function close() {
    endPreview();
    open = false;
  }

  function onKeydown(e: KeyboardEvent) {
    if (e.key === 'Escape' && open) {
      e.stopPropagation();
      close();
    }
  }

  // A preview never outlives the picker or its layer. (Track the id, not the layer: every change,
  // the preview's own included, hands the picker a new layer object.)
  const layerId = $derived(layer.id);
  $effect(() => {
    void layerId;
    return () => endPreview();
  });
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="blend-picker flex flex-col gap-2 {className}" data-open={open || undefined} onkeydown={onKeydown}>
  <button
    type="button"
    class="flex w-full items-center gap-2.5 rounded-md border border-border bg-foreground/[0.03] p-1.5 text-left transition-colors hover:bg-foreground/[0.06] aria-expanded:border-primary/60"
    aria-expanded={open}
    data-blend-summary
    onclick={() => (open ? close() : (open = true))}
  >
    <BlendSwatch mode={current} class="h-8 w-11 shrink-0" />
    <!-- The visible text names the button (WCAG label-in-name); this prefix says what it is. -->
    <span class="blend-picker-sr">Blend mode: </span>
    <span class="flex min-w-0 flex-1 flex-col">
      <span class="text-xs font-semibold text-foreground">{label}</span>
      <span class="truncate text-[11px] text-muted-foreground">{summary}</span>
    </span>
    <span class="blend-picker-chevron text-base text-muted-foreground" aria-hidden="true">›</span>
  </button>

  <div class="blend-picker-body" inert={!open}>
    <div class="overflow-hidden">
      <div class="flex flex-col gap-2 pt-1">
        {#if actions}{@render actions({ layer, close })}{/if}
        <div class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{modesLabel}</div>
        <!-- svelte-ignore a11y_no_static_element_interactions -->
        <div class="flex flex-col gap-2" role="group" aria-label={modesLabel} onpointerleave={endPreview}>
          {#each groups as group (group.id)}
            {#if group.id !== 'normal' || layer.type === 'group'}
              <div class="text-[10px] text-muted-foreground">{group.label}</div>
            {/if}
            <div class="grid grid-cols-3 gap-1.5">
              {#each group.modes as mode (mode)}
                {@const info = mode === 'pass-through' ? undefined : imageBlendModeInfo(mode)}
                <button
                  type="button"
                  class="blend-picker-tile flex flex-col items-center gap-1 rounded-md border border-transparent bg-foreground/[0.03] p-1 text-[10.5px] text-muted-foreground transition-[border-color,transform] aria-pressed:border-primary aria-pressed:text-foreground disabled:opacity-40"
                  aria-pressed={current === mode}
                  title={info?.description}
                  disabled={locked}
                  data-blend-mode={mode}
                  onpointerenter={(e) => e.pointerType === 'mouse' && preview(mode)}
                  onclick={() => choose(mode)}
                >
                  <BlendSwatch {mode} class="aspect-[4/3] w-full" />
                  <span class="leading-tight">{mode === 'pass-through' ? 'Pass Through' : (info?.label ?? mode)}</span>
                </button>
              {/each}
            </div>
          {/each}
        </div>
      </div>
    </div>
  </div>
</div>

<style>
  .blend-picker-body {
    display: grid;
    grid-template-rows: 0fr;
    visibility: hidden;
    transition:
      grid-template-rows 220ms cubic-bezier(0.23, 1, 0.32, 1),
      visibility 0s linear 220ms;
  }
  .blend-picker[data-open] .blend-picker-body {
    grid-template-rows: 1fr;
    visibility: visible;
    transition:
      grid-template-rows 220ms cubic-bezier(0.23, 1, 0.32, 1),
      visibility 0s;
  }
  .blend-picker-chevron {
    transition: transform 200ms cubic-bezier(0.23, 1, 0.32, 1);
  }
  .blend-picker[data-open] .blend-picker-chevron {
    transform: rotate(90deg);
  }
  .blend-picker-sr {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
    white-space: nowrap;
  }
  .blend-picker-tile:active {
    transform: scale(0.97);
  }
  @media (prefers-reduced-motion: reduce) {
    .blend-picker-body,
    .blend-picker-chevron {
      transition: none;
    }
  }
</style>
