<script lang="ts">
  import {
    findVideoClip,
    mergeVideoCursorStyle,
    resolveVideoCursorStyle,
    VIDEO_CURSOR_CLICK_EFFECT_LABELS,
    VIDEO_CURSOR_CLICK_EFFECTS,
    VIDEO_CURSOR_LIMITS,
    VIDEO_CURSOR_SMOOTHING_LABELS,
    VIDEO_CURSOR_SMOOTHINGS,
    VIDEO_CURSOR_SPRITE_LABELS,
    VIDEO_CURSOR_SPRITES,
    type VideoEdit,
    type VideoEditorController
  } from '@pixerate/editor/video-editor';
  import { videoEditorStateOf } from './createVideoEditor.svelte.js';

  /**
   * A screen recording clip's drawn cursor (#558): a cursor drawn from the asset's pointer events,
   * smoothed (clicks stay exactly where they happened), sized, with a sprite, click effects, idle
   * hiding, loop-back, shake removal and tilt. The recorded cursor stays in the video. Every change
   * is one undo step. Agents use `set_video_cursor_style` and `preview_video_cursor_path`.
   */
  interface Props {
    controller: VideoEditorController;
    /** The media clip playing a screen recording with pointer events. */
    clip: string;
    class?: string;
  }

  let { controller, clip, class: className = '' }: Props = $props();
  const view = videoEditorStateOf(() => controller);
  const project = $derived(view.current.project);
  const readOnly = $derived(view.current.readOnly);
  const found = $derived(findVideoClip(project, clip)?.clip);
  const current = $derived(found?.type === 'media' ? found.cursor : undefined);
  const style = $derived(resolveVideoCursorStyle(current));
  let message = $state<string | null>(null);
  const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
  const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';
  const L = VIDEO_CURSOR_LIMITS;

  function apply(edit: VideoEdit, label: string) {
    const r = controller.apply(edit, label);
    message = r.ok ? null : r.error;
  }
  function change(patch: Record<string, unknown>, label: string) {
    try {
      apply({ op: 'update_clip', clip, set: { cursor: mergeVideoCursorStyle(current, patch) } }, label);
    } catch (e) {
      message = (e as Error).message;
    }
  }
  const num = (raw: string) => (raw.trim() === '' || Number(raw) === 0 ? null : Number(raw));
</script>

<div class="flex flex-col gap-1.5 text-xs {className}" data-video-cursor="">
  <label class="flex items-center gap-2">
    <input
      type="checkbox"
      aria-label="Draw cursor"
      disabled={readOnly}
      checked={!!current}
      onchange={(e) => (e.currentTarget.checked ? apply({ op: 'update_clip', clip, set: { cursor: {} } }, 'Add cursor') : apply({ op: 'update_clip', clip, remove: ['cursor'] }, 'Remove cursor'))}
    />
    <span class="font-medium">Draw cursor from pointer events</span>
  </label>
  {#if current}
    <label class={row}>
      <span class="text-muted-foreground">Smoothing</span>
      <select class={field} aria-label="Cursor smoothing" disabled={readOnly} value={style.smoothing} onchange={(e) => change({ smoothing: e.currentTarget.value }, 'Change cursor smoothing')}>
        {#each VIDEO_CURSOR_SMOOTHINGS as s (s)}<option value={s}>{VIDEO_CURSOR_SMOOTHING_LABELS[s]}</option>{/each}
      </select>
    </label>
    <label class={row}>
      <span class="text-muted-foreground">Size</span>
      {#key style.size}
        <input class={field} type="number" min={L.size.min} max={L.size.max} step="0.25" aria-label="Cursor size" disabled={readOnly} value={style.size} onblur={(e) => change({ size: e.currentTarget.value.trim() === '' ? null : Number(e.currentTarget.value) }, 'Change cursor size')} />
      {/key}
    </label>
    <label class={row}>
      <span class="text-muted-foreground">Cursor</span>
      <select class={field} aria-label="Cursor sprite" disabled={readOnly} value={style.sprite} onchange={(e) => change({ sprite: e.currentTarget.value }, 'Change cursor')}>
        {#each VIDEO_CURSOR_SPRITES as s (s)}<option value={s}>{VIDEO_CURSOR_SPRITE_LABELS[s]}</option>{/each}
      </select>
    </label>
    <label class={row}>
      <span class="text-muted-foreground">Clicks</span>
      <span class="flex items-center gap-1">
        <select class="{field} flex-1" aria-label="Click effect" disabled={readOnly} value={style.click.effect} onchange={(e) => change({ click: { effect: e.currentTarget.value } }, 'Change click effect')}>
          {#each VIDEO_CURSOR_CLICK_EFFECTS as s (s)}<option value={s}>{VIDEO_CURSOR_CLICK_EFFECT_LABELS[s]}</option>{/each}
        </select>
        {#if style.click.effect !== 'none' && /^#[0-9a-f]{6}$/i.test(style.click.color)}
          <input class={field} type="color" aria-label="Click colour" disabled={readOnly} value={style.click.color} onchange={(e) => change({ click: { effect: style.click.effect, color: e.currentTarget.value } }, 'Change click colour')} />
        {/if}
      </span>
    </label>
    <label class={row}>
      <span class="text-muted-foreground">Hide idle (ms)</span>
      {#key style.idleHideMs}
        <input class={field} type="number" min="0" max={L.idleHideMs.max} step="250" placeholder="Never" aria-label="Hide when idle" disabled={readOnly} value={style.idleHideMs || ''} onblur={(e) => change({ idleHideMs: num(e.currentTarget.value) }, 'Change cursor idle hiding')} />
      {/key}
    </label>
    <label class={row}>
      <span class="text-muted-foreground">Loop back (ms)</span>
      {#key style.loopMs}
        <input class={field} type="number" min="0" max={L.loopMs.max} step="100" placeholder="Off" aria-label="Loop back" disabled={readOnly} value={style.loopMs || ''} onblur={(e) => change({ loopMs: num(e.currentTarget.value) }, 'Change cursor loop-back')} />
      {/key}
    </label>
    <label class={row}>
      <span class="text-muted-foreground">Shake (px)</span>
      {#key style.shake}
        <input class={field} type="number" min="0" max={L.shake.max} step="1" placeholder="Off" aria-label="Shake removal" disabled={readOnly} value={style.shake || ''} onblur={(e) => change({ shake: num(e.currentTarget.value) }, 'Change cursor shake removal')} />
      {/key}
    </label>
    <label class={row}>
      <span class="text-muted-foreground">Tilt (°)</span>
      {#key style.tilt}
        <input class={field} type="number" min="0" max={L.tilt.max} step="1" placeholder="Off" aria-label="Cursor tilt" disabled={readOnly} value={style.tilt || ''} onblur={(e) => change({ tilt: num(e.currentTarget.value) }, 'Change cursor tilt')} />
      {/key}
    </label>
    <p class="text-[11px] text-muted-foreground">The recorded cursor stays in the video; clicks land exactly where they happened.</p>
  {/if}
  {#if message}<p class="text-[11px] text-destructive" role="alert">{message}</p>{/if}
</div>
