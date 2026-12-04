<script lang="ts">
  import {
    findVideoClip,
    mergeVideoKeystrokeStyle,
    resolveVideoKeystrokeStyle,
    VIDEO_KEYSTROKE_LIMITS,
    VIDEO_TEXT_ANCHOR_LABELS,
    VIDEO_TEXT_ANCHORS,
    videoKeystrokeOverlayEdits,
    videoKeystrokeStyleEdits,
    videoKeystrokeTrack,
    type VideoEditorController,
    type VideoKeystrokeStyle
  } from '@pixerate/editor/video-editor';
  import { videoEditorStateOf } from './createVideoEditor.svelte.js';

  /**
   * Keystroke overlays for a screen recording clip (#561): generates a title per shortcut pressed
   * (`⌘⇧P`, `⌘Z ×3`) on the keystroke track from the asset's key events, and edits their style
   * (size, position, margin, colours, fades) and which keys show (letters, hidden combos).
   * Regenerating replaces only this clip's earlier overlays; each action is one undo step. Agents
   * use `generate_video_keystroke_overlays` and `set_video_keystroke_style`.
   */
  interface Props {
    controller: VideoEditorController;
    /** The media clip playing a screen recording with key events. */
    clip: string;
    class?: string;
  }

  let { controller, clip, class: className = '' }: Props = $props();
  const view = videoEditorStateOf(() => controller);
  const project = $derived(view.current.project);
  const readOnly = $derived(view.current.readOnly);
  let message = $state<string | null>(null);
  // Before there is a keystroke track the style is a draft, used by the first generation.
  let draft = $state<VideoKeystrokeStyle>({});
  const track = $derived(videoKeystrokeTrack(project));
  const style = $derived(resolveVideoKeystrokeStyle(track?.keystrokes ?? draft));
  const found = $derived(findVideoClip(project, clip)?.clip);
  const presses = $derived.by(() => {
    const asset = found?.type === 'media' ? project.assets.find((a) => a.id === found.asset) : undefined;
    return asset?.events?.keys?.length ?? 0;
  });
  const generated = $derived(
    track && found
      ? track.clips.filter((c) => c.type === 'text' && c.keystroke !== undefined && c.start < found.start + found.duration && c.start + c.duration > found.start).length
      : 0
  );
  const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
  const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';
  const L = VIDEO_KEYSTROKE_LIMITS;

  function change(patch: Record<string, unknown>, label: string) {
    try {
      if (!track) {
        draft = mergeVideoKeystrokeStyle($state.snapshot(draft) as VideoKeystrokeStyle, patch);
        message = null;
        return;
      }
      const r = controller.apply(videoKeystrokeStyleEdits(project, patch, track.id).edits, label);
      message = r.ok ? null : r.error;
    } catch (e) {
      message = (e as Error).message;
    }
  }
  function generate() {
    try {
      const plan = videoKeystrokeOverlayEdits(project, clip, track ? {} : { ...($state.snapshot(draft) as VideoKeystrokeStyle) });
      if (!plan.plan.overlays.length && !plan.removed.length) {
        message = `No shortcuts to show: ${plan.plan.skipped.typing} typing and ${plan.plan.skipped.hidden} hidden presses were left out.`;
        return;
      }
      const r = controller.apply(plan.edits, plan.removed.length ? 'Regenerate keystroke overlays' : 'Add keystroke overlays');
      const n = plan.plan.overlays.length;
      message = r.ok ? `${n} overlay${n === 1 ? '' : 's'}: ${plan.plan.overlays.map((o) => o.text).join(', ') || 'none'}` : r.error;
      if (r.ok) draft = {};
    } catch (e) {
      message = (e as Error).message;
    }
  }
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
</script>

<div class="flex flex-col gap-1.5 text-xs {className}" data-video-keystrokes="">
  <p class="text-[11px] text-muted-foreground">
    {presses} key press{presses === 1 ? '' : 'es'} recorded{generated ? `; ${generated} overlay${generated === 1 ? '' : 's'} on this clip` : ''}.
  </p>
  <label class="flex items-center gap-2">
    <input type="checkbox" aria-label="Show letters" disabled={readOnly} checked={style.showLetters} onchange={(e) => change({ showLetters: e.currentTarget.checked || null }, 'Change keystroke letters')} />
    <span>Show typing (letters) too</span>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Hide</span>
    {#key style.hidden.join(',')}
      <input
        class={field}
        aria-label="Hidden shortcuts"
        placeholder="e.g. Meta+V, ⌘⇧P"
        disabled={readOnly}
        value={style.hidden.join(', ')}
        onblur={(e) => {
          const list = e.currentTarget.value.split(',').map((s) => s.trim()).filter(Boolean);
          change({ hidden: list.length ? list : null }, 'Change hidden shortcuts');
        }}
      />
    {/key}
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Position</span>
    <select class={field} aria-label="Keystroke position" disabled={readOnly} value={style.anchor} onchange={(e) => change({ anchor: e.currentTarget.value }, 'Move keystroke overlays')}>
      {#each VIDEO_TEXT_ANCHORS as a (a)}<option value={a}>{VIDEO_TEXT_ANCHOR_LABELS[a]}</option>{/each}
    </select>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Size (px)</span>
    {#key style.fontSize}
      <input class={field} type="number" min={L.fontSize.min} max={L.fontSize.max} step="2" aria-label="Keystroke size" disabled={readOnly} value={style.fontSize} onblur={(e) => change({ fontSize: num(e.currentTarget.value) }, 'Resize keystroke overlays')} />
    {/key}
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Margin (px)</span>
    {#key style.margin}
      <input class={field} type="number" min={L.margin.min} max={L.margin.max} step="4" aria-label="Keystroke margin" disabled={readOnly} value={style.margin} onblur={(e) => change({ margin: num(e.currentTarget.value) }, 'Change keystroke margin')} />
    {/key}
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Fade in / out</span>
    <span class="flex items-center gap-1">
      {#key style.fadeIn}
        <input class="{field} w-full" type="number" min="0" max={L.fadeIn.max} step="20" aria-label="Keystroke fade in" disabled={readOnly} value={style.fadeIn} onblur={(e) => change({ fadeIn: num(e.currentTarget.value) }, 'Change keystroke fade')} />
      {/key}
      {#key style.fadeOut}
        <input class="{field} w-full" type="number" min="0" max={L.fadeOut.max} step="20" aria-label="Keystroke fade out" disabled={readOnly} value={style.fadeOut} onblur={(e) => change({ fadeOut: num(e.currentTarget.value) }, 'Change keystroke fade')} />
      {/key}
    </span>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Colours</span>
    <span class="flex items-center gap-1">
      {#if /^#[0-9a-f]{6}$/i.test(style.color)}
        <input class={field} type="color" aria-label="Keystroke text colour" disabled={readOnly} value={style.color} onchange={(e) => change({ color: e.currentTarget.value }, 'Change keystroke colour')} />
      {/if}
      {#key style.background}
        <input class="{field} flex-1" aria-label="Keystroke box colour" disabled={readOnly} value={style.background} onblur={(e) => change({ background: e.currentTarget.value.trim() || null }, 'Change keystroke box colour')} />
      {/key}
    </span>
  </label>
  <button type="button" class="h-7 rounded border border-border bg-background px-2 text-xs font-medium hover:bg-muted disabled:opacity-50" disabled={readOnly || !presses} onclick={generate} data-generate-keystrokes="">
    {generated ? 'Regenerate overlays' : 'Generate overlays'}
  </button>
  {#if track}<p class="text-[11px] text-muted-foreground">Fades and which keys show apply when you regenerate.</p>{/if}
  {#if message}<p class="text-[11px] text-muted-foreground" role="status">{message}</p>{/if}
</div>
