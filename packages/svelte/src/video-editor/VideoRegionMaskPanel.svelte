<script lang="ts">
  import {
    findVideoClip,
    formatVideoSeconds,
    resolveVideoRegionMask,
    VIDEO_REGION_KIND_LABELS,
    VIDEO_REGION_LIMITS,
    VIDEO_REGION_MASK_KINDS,
    VIDEO_REGION_MASK_STYLES,
    VIDEO_REGION_STYLE_LABELS,
    videoAddRegionMaskEdit,
    videoRegionTimelineRange,
    videoRemoveRegionMaskEdit,
    videoUpdateRegionMaskEdit,
    type VideoEdit,
    type VideoEditorController,
    type VideoRegionMaskKind,
    type VideoRegionMaskPatch
  } from '@pixerate/editor/video-editor';
  import { videoEditorStateOf } from './createVideoEditor.svelte.js';

  /**
   * Region masks on a media clip (#561): add a sensitive region (blurred or pixelated inside) or a
   * highlight (everything outside dimmed) at the playhead, list them with their times, and edit
   * kind, bounds (the recording's pixels) and strength, or remove them. Each change is one undo
   * step. Agents use `add_video_region_mask`, `update_video_region_mask` and `remove_video_region_mask`.
   */
  interface Props {
    controller: VideoEditorController;
    /** The media clip whose picture the regions cover. */
    clip: string;
    class?: string;
  }

  let { controller, clip, class: className = '' }: Props = $props();
  const view = videoEditorStateOf(() => controller);
  const project = $derived(view.current.project);
  const readOnly = $derived(view.current.readOnly);
  const time = $derived(view.current.time);
  const media = $derived.by(() => {
    const found = findVideoClip(project, clip)?.clip;
    return found?.type === 'media' ? found : undefined;
  });
  const regions = $derived((media?.regions ?? []).map((raw) => resolveVideoRegionMask(raw)));
  let message = $state<string | null>(null);
  const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
  const button = 'h-6 rounded border border-border bg-background px-2 text-xs hover:bg-muted disabled:opacity-50';
  /** How long a region added at the playhead lasts (ms), cut at the clip's end. */
  const ADD_LENGTH = 3000;
  const L = VIDEO_REGION_LIMITS;
  const BOUNDS = ['x', 'y', 'width', 'height'] as const;

  function run(make: () => { edit: VideoEdit }, label: string) {
    try {
      const r = controller.apply(make().edit, label);
      message = r.ok ? null : r.error;
    } catch (e) {
      message = (e as Error).message;
    }
  }
  function add(kind: VideoRegionMaskKind) {
    const m = media;
    if (!m) return;
    const end = m.start + m.duration;
    const from = time >= m.start && time < end ? time : m.start;
    run(() => videoAddRegionMaskEdit(project, clip, { kind, from, to: Math.min(end, from + ADD_LENGTH) }), kind === 'sensitive' ? 'Hide region' : 'Highlight region');
  }
  const update = (id: string, patch: VideoRegionMaskPatch, label: string) => run(() => videoUpdateRegionMaskEdit(project, clip, id, patch), label);
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
</script>

<div class="flex flex-col gap-1.5 text-xs {className}" data-video-regions="">
  <div class="flex gap-1">
    <button type="button" class={button} disabled={readOnly || !media} onclick={() => add('sensitive')} data-add-region="sensitive">Hide region</button>
    <button type="button" class={button} disabled={readOnly || !media} onclick={() => add('highlight')} data-add-region="highlight">Highlight region</button>
  </div>
  {#if !regions.length}<p class="text-[11px] text-muted-foreground">No regions. Hide blurs what is inside; highlight dims what is outside.</p>{/if}
  {#if media}
    {#each regions as r (r.id)}
      {@const span = videoRegionTimelineRange(media, r)}
      {@const keyed = !!r.keys?.length}
      <div class="flex flex-col gap-1 rounded border border-border p-1.5" data-region={r.id}>
        <div class="flex items-center gap-1">
          <select class="{field} flex-1" aria-label="Region {r.id} kind" disabled={readOnly} value={r.kind} onchange={(e) => update(r.id, { kind: e.currentTarget.value as VideoRegionMaskKind }, 'Change region kind')}>
            {#each VIDEO_REGION_MASK_KINDS as k (k)}<option value={k}>{VIDEO_REGION_KIND_LABELS[k]}</option>{/each}
          </select>
          <button type="button" class={button} aria-label="Remove region {r.id}" disabled={readOnly} onclick={() => run(() => videoRemoveRegionMaskEdit(project, clip, r.id), 'Remove region')}>Remove</button>
        </div>
        <span class="text-[11px] text-muted-foreground">
          {r.name ? `${r.name} · ` : ''}{span ? `${formatVideoSeconds(span.from)} – ${formatVideoSeconds(span.to)}` : 'Not in the clip'}{keyed ? ` · moves (${r.keys!.length} keys)` : ''}
        </span>
        <div class="grid grid-cols-4 gap-1" title="x, y, width, height in the recording's pixels">
          {#each BOUNDS as k (k)}
            {#key r.bounds[k]}
              <input
                class="{field} w-full"
                type="number"
                step="1"
                aria-label="Region {r.id} {k}"
                disabled={readOnly || keyed}
                value={Math.round(r.bounds[k])}
                onblur={(e) => {
                  const v = Number(e.currentTarget.value);
                  if (e.currentTarget.value.trim() === '' || v === r.bounds[k]) return;
                  update(r.id, { bounds: { ...r.bounds, [k]: v } }, 'Move region');
                }}
              />
            {/key}
          {/each}
        </div>
        {#if r.kind === 'sensitive'}
          <div class="flex items-center gap-1">
            <select class="{field} flex-1" aria-label="Region {r.id} style" disabled={readOnly} value={r.style} onchange={(e) => update(r.id, { style: e.currentTarget.value as 'blur' | 'pixelate' }, 'Change region style')}>
              {#each VIDEO_REGION_MASK_STYLES as s (s)}<option value={s}>{VIDEO_REGION_STYLE_LABELS[s]}</option>{/each}
            </select>
            {#if r.style === 'pixelate'}
              {#key r.pixelSize}
                <input class="{field} w-16" type="number" min={L.pixelSize.min} max={L.pixelSize.max} step="2" aria-label="Region {r.id} pixel size" disabled={readOnly} value={r.pixelSize} onblur={(e) => update(r.id, { pixelSize: num(e.currentTarget.value) }, 'Change region strength')} />
              {/key}
            {:else}
              {#key r.blur}
                <input class="{field} w-16" type="number" min={L.blur.min} max={L.blur.max} step="2" aria-label="Region {r.id} blur" disabled={readOnly} value={r.blur} onblur={(e) => update(r.id, { blur: num(e.currentTarget.value) }, 'Change region strength')} />
              {/key}
            {/if}
          </div>
        {:else}
          <label class="flex items-center gap-1">
            <span class="text-muted-foreground">Dim</span>
            {#key r.dim}
              <input class="{field} w-16" type="number" min="0" max="1" step="0.05" aria-label="Region {r.id} dim" disabled={readOnly} value={r.dim} onblur={(e) => update(r.id, { dim: num(e.currentTarget.value) }, 'Change region dim')} />
            {/key}
          </label>
        {/if}
      </div>
    {/each}
  {/if}
  {#if message}<p class="text-[11px] text-destructive" role="alert">{message}</p>{/if}
</div>
