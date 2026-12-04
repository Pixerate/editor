<script lang="ts">
  import { mergeVideoFrameStyle, VIDEO_ASPECT_PRESET_LABELS, VIDEO_ASPECT_PRESETS, VIDEO_FRAME_MAX_PADDING, videoFrameOutputSize, type VideoEditorController, type VideoFrameBackground, type VideoFrameStyle } from '@pixerate/editor/video-editor';
  import { videoEditorStateOf } from './createVideoEditor.svelte.js';

  /**
   * The project's frame style (#555): the output aspect, padding round the picture, corner radius, a
   * soft shadow, an inset border and the background (colour, gradient or image). The tracks keep
   * their size; the style frames the result. Every change is one undo step.
   */
  interface Props {
    controller: VideoEditorController;
    class?: string;
  }

  let { controller, class: className = '' }: Props = $props();
  const view = videoEditorStateOf(() => controller);
  const project = $derived(view.current.project);
  const readOnly = $derived(view.current.readOnly);
  const frame: VideoFrameStyle = $derived(project.frame ?? {});
  const output = $derived(videoFrameOutputSize(project));
  const bg = $derived(frame.background);
  const kind = $derived<'default' | 'color' | 'gradient' | 'image'>(bg === undefined ? 'default' : typeof bg === 'string' ? 'color' : bg.type);
  const gradient = $derived(typeof bg === 'object' && bg.type === 'gradient' ? bg : null);
  const image = $derived(typeof bg === 'object' && bg.type === 'image' ? bg : null);
  let message = $state<string | null>(null);
  const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
  const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';

  function change(patch: Record<string, unknown>, label: string) {
    try {
      const next = mergeVideoFrameStyle(project.frame, patch);
      const r = controller.apply({ op: 'set_settings', frame: next }, label);
      message = r.ok ? null : r.error;
    } catch (e) {
      message = (e as Error).message;
    }
  }
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
  function setKind(k: string) {
    const next: VideoFrameBackground | null =
      k === 'default' ? null : k === 'color' ? '#1e293b' : k === 'gradient' ? { type: 'gradient', from: '#1e3a8a', to: '#9333ea' } : { type: 'image', src: image?.src || 'wallpaper.jpg', blur: 40 };
    change({ background: next }, 'Change frame background');
  }
</script>

<div class="flex flex-col gap-1.5 text-xs {className}" data-video-frame-style="">
  <div class="flex items-center justify-between">
    <span class="font-medium">Frame</span>
    <span class="tabular-nums text-muted-foreground" data-frame-output="">{output.width} × {output.height}</span>
  </div>
  <label class={row}>
    <span class="text-muted-foreground">Aspect</span>
    <select class={field} aria-label="Frame aspect" disabled={readOnly} value={frame.aspect ?? ''} onchange={(e) => change({ aspect: e.currentTarget.value || null }, 'Change frame aspect')}>
      <option value="">Project size</option>
      {#each VIDEO_ASPECT_PRESETS as a (a)}<option value={a}>{VIDEO_ASPECT_PRESET_LABELS[a]}</option>{/each}
    </select>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Padding</span>
    {#key frame.padding}
      <input class={field} type="number" min="0" max={VIDEO_FRAME_MAX_PADDING} step="0.01" placeholder="0" aria-label="Frame padding" disabled={readOnly} value={frame.padding ?? ''} onblur={(e) => change({ padding: num(e.currentTarget.value) }, 'Change frame padding')} />
    {/key}
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Corners (px)</span>
    {#key frame.cornerRadius}
      <input class={field} type="number" min="0" step="2" placeholder="0" aria-label="Frame corner radius" disabled={readOnly} value={frame.cornerRadius ?? ''} onblur={(e) => change({ cornerRadius: num(e.currentTarget.value) }, 'Change frame corners')} />
    {/key}
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Shadow</span>
    <span class="flex items-center gap-1">
      <input type="checkbox" aria-label="Frame shadow" disabled={readOnly} checked={!!frame.shadow} onchange={(e) => change({ shadow: e.currentTarget.checked ? {} : null }, e.currentTarget.checked ? 'Add frame shadow' : 'Remove frame shadow')} />
      {#if frame.shadow}
        <input class="{field} flex-1" type="range" min="0" max="1" step="0.05" aria-label="Shadow intensity" disabled={readOnly} value={frame.shadow.intensity ?? 0.5} onchange={(e) => change({ shadow: { intensity: Number(e.currentTarget.value) } }, 'Change shadow')} />
      {/if}
    </span>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Background</span>
    <select class={field} aria-label="Frame background" disabled={readOnly} value={kind} onchange={(e) => setKind(e.currentTarget.value)}>
      <option value="default">Project background</option>
      <option value="color">Colour</option>
      <option value="gradient">Gradient</option>
      <option value="image">Image</option>
    </select>
  </label>
  {#if kind === 'color'}
    <input class={field} type="color" aria-label="Background colour" disabled={readOnly} value={String(bg)} onchange={(e) => change({ background: e.currentTarget.value }, 'Change frame background')} />
  {:else if gradient}
    <span class="flex items-center gap-1">
      <input class={field} type="color" aria-label="Gradient start" disabled={readOnly} value={gradient.from} onchange={(e) => change({ background: { ...gradient, from: e.currentTarget.value } }, 'Change frame background')} />
      <input class={field} type="color" aria-label="Gradient end" disabled={readOnly} value={gradient.to} onchange={(e) => change({ background: { ...gradient, to: e.currentTarget.value } }, 'Change frame background')} />
    </span>
  {:else if image}
    {#key image.src}
      <input class={field} type="text" aria-label="Background image URL" disabled={readOnly} value={image.src} onblur={(e) => e.currentTarget.value.trim() && change({ background: { ...image, src: e.currentTarget.value.trim() } }, 'Change frame background')} />
    {/key}
  {/if}
  {#if project.frame && !readOnly}
    <button type="button" class="self-start rounded border border-border px-2 py-0.5" onclick={() => change(Object.fromEntries(Object.keys(project.frame ?? {}).map((k) => [k, null])), 'Clear frame style')}>Clear frame</button>
  {/if}
  {#if message}<p class="text-[11px] text-destructive" role="alert">{message}</p>{/if}
</div>
