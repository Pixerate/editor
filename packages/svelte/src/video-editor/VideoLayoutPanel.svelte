<script lang="ts">
  import {
    resolveVideoLayoutOptions,
    VIDEO_LAYOUT_ANCHOR_LABELS,
    VIDEO_LAYOUT_ANCHORS,
    VIDEO_LAYOUT_LIMITS,
    VIDEO_LAYOUT_SPLIT_DIRECTIONS,
    VIDEO_LAYOUT_TYPE_LABELS,
    VIDEO_LAYOUT_TYPES,
    videoLayoutDefaultBindings,
    videoLayoutQuickSpec,
    videoLayoutRangeAt,
    videoRemoveLayoutRangeEdit,
    videoSetLayoutRangeEdit,
    type VideoEditorController,
    type VideoLayoutAnchor,
    type VideoLayoutRangeSpec,
    type VideoLayoutType
  } from '@pixerate/editor/video-editor';
  import { videoEditorStateOf } from './createVideoEditor.svelte.js';

  /**
   * Screen and camera layouts over time (#556): quick presets (Screen only, Camera bubble, Split,
   * Camera full) switch the layout range under the playhead or add one there, and the range under
   * the playhead is edited in place (its tracks, bubble corner, size and shape, split direction and
   * ratio, transition) or removed. Each action is one undo step. Agents use
   * `set_video_layout_range`, `list_video_layouts` and `remove_video_layout_range`.
   */
  interface Props {
    controller: VideoEditorController;
    class?: string;
  }

  let { controller, class: className = '' }: Props = $props();
  const view = videoEditorStateOf(() => controller);
  const project = $derived(view.current.project);
  const time = $derived(view.current.time);
  const readOnly = $derived(view.current.readOnly);
  let message = $state<string | null>(null);
  // Bindings for the next range added where none covers the playhead.
  let draft = $state<{ screen?: string; camera?: string }>({});
  const range = $derived(videoLayoutRangeAt(project, time));
  const guess = $derived(videoLayoutDefaultBindings(project));
  const screen = $derived(range?.screen ?? draft.screen ?? guess.screen ?? '');
  const camera = $derived(range?.camera ?? draft.camera ?? guess.camera ?? '');
  const tracks = $derived(project.tracks.filter((t) => t.kind === 'video'));
  const resolved = $derived(range ? resolveVideoLayoutOptions(project, range) : null);
  const ranges = $derived([...(project.layouts ?? [])].sort((a, b) => a.start - b.start));
  const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
  const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';
  const button = 'h-7 rounded border border-border bg-background px-2 text-xs font-medium hover:bg-muted disabled:opacity-50';
  const L = VIDEO_LAYOUT_LIMITS;
  const fmt = (ms: number) => `${(ms / 1000).toFixed(2)} s`;
  const sec = (ms: number) => Math.round(ms) / 1000;
  const num = (raw: string, scale = 1) => (raw.trim() === '' ? null : Number(raw) / scale);
  const ms = (raw: string) => {
    const v = num(raw, 0.001);
    return v === null ? null : Math.round(v);
  };

  function set(spec: VideoLayoutRangeSpec, label: string) {
    try {
      const { edit, range: next, created } = videoSetLayoutRangeEdit(project, spec);
      const r = controller.apply([edit], label);
      message = r.ok ? (created ? `Added ${VIDEO_LAYOUT_TYPE_LABELS[next.type].toLowerCase()} from ${fmt(next.start)} to ${fmt(next.end)}.` : null) : r.error;
    } catch (e) {
      message = (e as Error).message;
    }
  }
  function quick(type: VideoLayoutType) {
    set(videoLayoutQuickSpec(project, time, type, range ? {} : { screen: screen || undefined, camera: camera || undefined }), `Layout: ${VIDEO_LAYOUT_TYPE_LABELS[type]}`);
  }
  function edit(patch: Omit<VideoLayoutRangeSpec, 'id'>, label: string) {
    if (range) set({ id: range.id, ...patch }, label);
  }
  function bind(role: 'screen' | 'camera', id: string) {
    if (range) edit({ [role]: id }, role === 'screen' ? 'Change layout screen' : 'Change layout camera');
    else draft = { ...draft, [role]: id };
  }
  function remove() {
    if (!range) return;
    try {
      const r = controller.apply([videoRemoveLayoutRangeEdit(project, range.id).edit], 'Remove layout range');
      message = r.ok ? null : r.error;
    } catch (e) {
      message = (e as Error).message;
    }
  }
</script>

<div class="flex flex-col gap-1.5 text-xs {className}" data-video-layouts="">
  <div class="grid grid-cols-2 gap-1" role="group" aria-label="Layout presets">
    {#each VIDEO_LAYOUT_TYPES as type (type)}
      <button
        type="button"
        class="{button} {range?.type === type ? 'border-primary' : ''}"
        aria-pressed={range?.type === type}
        disabled={readOnly || !screen || !camera}
        data-layout-preset={type}
        onclick={() => quick(type)}
      >
        {VIDEO_LAYOUT_TYPE_LABELS[type]}
      </button>
    {/each}
  </div>
  <label class={row}>
    <span class="text-muted-foreground">Screen</span>
    <select class={field} aria-label="Layout screen track" disabled={readOnly} value={screen} onchange={(e) => bind('screen', e.currentTarget.value)}>
      {#if !screen}<option value="">None</option>{/if}
      {#each tracks as t (t.id)}<option value={t.id}>{t.name ?? t.id}</option>{/each}
    </select>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Camera</span>
    <select class={field} aria-label="Layout camera track" disabled={readOnly} value={camera} onchange={(e) => bind('camera', e.currentTarget.value)}>
      {#if !camera}<option value="">None</option>{/if}
      {#each tracks as t (t.id)}<option value={t.id}>{t.name ?? t.id}</option>{/each}
    </select>
  </label>
  {#if range && resolved}
    {@const current = range}
    <div class="flex flex-col gap-1.5" data-layout-range={current.id}>
      <p class="text-[11px] text-muted-foreground">{VIDEO_LAYOUT_TYPE_LABELS[current.type]} from {fmt(current.start)} to {fmt(current.end)}.</p>
      <label class={row}>
        <span class="text-muted-foreground">Start / end (s)</span>
        <span class="flex items-center gap-1">
          {#key current.start}
            <input class="{field} w-full" type="number" min="0" step="0.1" aria-label="Layout start" disabled={readOnly} value={sec(current.start)} onblur={(e) => { const v = ms(e.currentTarget.value); if (v !== null && v !== current.start) edit({ start: v }, 'Move layout range'); }} />
          {/key}
          {#key current.end}
            <input class="{field} w-full" type="number" min="0" step="0.1" aria-label="Layout end" disabled={readOnly} value={sec(current.end)} onblur={(e) => { const v = ms(e.currentTarget.value); if (v !== null && v !== current.end) edit({ end: v }, 'Move layout range'); }} />
          {/key}
        </span>
      </label>
      {#if current.type === 'camera-overlay'}
        <label class={row}>
          <span class="text-muted-foreground">Corner</span>
          <select class={field} aria-label="Bubble position" disabled={readOnly} value={resolved.overlay.anchor} onchange={(e) => edit({ overlay: { anchor: e.currentTarget.value as VideoLayoutAnchor } }, 'Move camera bubble')}>
            {#each VIDEO_LAYOUT_ANCHORS as a (a)}<option value={a}>{VIDEO_LAYOUT_ANCHOR_LABELS[a]}</option>{/each}
          </select>
        </label>
        <label class={row}>
          <span class="text-muted-foreground">Size (%)</span>
          {#key resolved.overlay.size}
            <input class={field} type="number" min={L.size.min * 100} max={L.size.max * 100} step="1" aria-label="Bubble size" disabled={readOnly} value={Math.round(resolved.overlay.size * 100)} onblur={(e) => edit({ overlay: { size: num(e.currentTarget.value, 100) } }, 'Resize camera bubble')} />
          {/key}
        </label>
        <label class={row}>
          <span class="text-muted-foreground">Shape</span>
          <select class={field} aria-label="Bubble shape" disabled={readOnly} value={resolved.overlay.shape} onchange={(e) => edit({ overlay: { shape: e.currentTarget.value as 'circle' | 'rounded' } }, 'Change camera bubble shape')}>
            <option value="circle">Circle</option>
            <option value="rounded">Rounded rectangle</option>
          </select>
        </label>
        <label class="flex items-center gap-2">
          <input type="checkbox" aria-label="Shrink while zoomed" disabled={readOnly} checked={resolved.overlay.shrinkWhenZoomed} onchange={(e) => edit({ overlay: { shrinkWhenZoomed: e.currentTarget.checked || null } }, 'Change camera bubble shrink')} />
          <span>Shrink while the screen is zoomed</span>
        </label>
      {:else if current.type === 'split'}
        <label class={row}>
          <span class="text-muted-foreground">Direction</span>
          <select class={field} aria-label="Split direction" disabled={readOnly} value={current.split?.direction ?? 'auto'} onchange={(e) => edit({ split: { direction: e.currentTarget.value as 'auto' | 'horizontal' | 'vertical' } }, 'Change split direction')}>
            {#each VIDEO_LAYOUT_SPLIT_DIRECTIONS as d (d)}<option value={d}>{d === 'auto' ? 'Auto' : d === 'horizontal' ? 'Side by side' : 'Stacked'}</option>{/each}
          </select>
        </label>
        <label class={row}>
          <span class="text-muted-foreground">Screen share (%)</span>
          {#key resolved.split.ratio}
            <input class={field} type="number" min={L.ratio.min * 100} max={L.ratio.max * 100} step="5" aria-label="Split ratio" disabled={readOnly} value={Math.round(resolved.split.ratio * 100)} onblur={(e) => edit({ split: { ratio: num(e.currentTarget.value, 100) } }, 'Change split ratio')} />
          {/key}
        </label>
        <label class="flex items-center gap-2">
          <input type="checkbox" aria-label="Camera first" disabled={readOnly} checked={resolved.split.flip} onchange={(e) => edit({ split: { flip: e.currentTarget.checked || null } }, 'Flip split')} />
          <span>Camera first</span>
        </label>
      {/if}
      <label class={row}>
        <span class="text-muted-foreground">Transition (ms)</span>
        {#key current.transition?.duration}
          <input
            class={field}
            type="number"
            min="0"
            max={L.transition.max}
            step="50"
            aria-label="Layout transition"
            placeholder="Cut"
            disabled={readOnly}
            value={current.transition?.duration ?? ''}
            onblur={(e) => {
              const v = num(e.currentTarget.value);
              if (v === (current.transition?.duration ?? null)) return;
              edit({ transition: v ? { ...current.transition, duration: v } : null }, 'Change layout transition');
            }}
          />
        {/key}
      </label>
      <button type="button" class={button} disabled={readOnly} data-remove-layout="" onclick={remove}>Remove this range</button>
    </div>
  {:else}
    <p class="text-[11px] text-muted-foreground">No layout at the playhead: the tracks show as placed. Pick a preset to add one here.</p>
  {/if}
  {#if ranges.length}
    <ol class="flex flex-col gap-0.5" aria-label="Layout ranges">
      {#each ranges as r (r.id)}
        <li>
          <button type="button" class="w-full rounded px-1 text-left hover:bg-muted {r.id === range?.id ? 'bg-muted' : ''}" data-layout-item={r.id} onclick={() => controller.seek(r.start)}>
            {fmt(r.start)}–{fmt(r.end)} {VIDEO_LAYOUT_TYPE_LABELS[r.type]}
          </button>
        </li>
      {/each}
    </ol>
  {/if}
  {#if message}<p class="text-[11px] text-muted-foreground" role="status">{message}</p>{/if}
</div>
