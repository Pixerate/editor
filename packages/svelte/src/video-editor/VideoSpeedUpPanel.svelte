<script lang="ts">
  import {
    findVideoClip,
    findVideoSpeedUps,
    formatVideoSeconds,
    planVideoSpeedUps,
    VIDEO_SPEED_UP_DEFAULTS,
    VIDEO_SPEED_UP_SOURCES,
    videoSpeedUpHighlights,
    videoSpeedUpInclude,
    type VideoAudioPeaks,
    type VideoClipHighlight,
    type VideoEditorController,
    type VideoSpeedUp,
    type VideoSpeedUpOptions,
    type VideoSpeedUpSource,
  } from '@pixerate/editor/video-editor';
  import { videoEditorStateOf } from './createVideoEditor.svelte.js';

  /**
   * Speed-ups instead of cuts (#554): pick a source (silence, pauses, typing, idle pointer), a
   * factor and a minimum length, "Find" to list the stretches, then "Apply" one or "Apply all" to
   * play them faster through the clip's speed ramp, each as one undo step.
   */
  interface Props {
    controller: VideoEditorController;
    /** The clip to speed up (default: the one selected clip). */
    clip?: string;
    /** Called with the found stretches as timeline highlights (empty when cleared), e.g. for `<VideoTimeline highlights>`. */
    onhighlightschange?: (highlights: VideoClipHighlight[]) => void;
    class?: string;
  }

  let { controller, clip, onhighlightschange, class: className = '' }: Props = $props();
  const view = videoEditorStateOf(() => controller);
  const readOnly = $derived(view.current.readOnly);
  const clipId = $derived(clip ?? (view.current.selection.length === 1 ? view.current.selection[0] : undefined));
  let source = $state<VideoSpeedUpSource>('idle-pointer');
  let factor = $state<number>(VIDEO_SPEED_UP_DEFAULTS['idle-pointer'].factor);
  let minMs = $state<number>(VIDEO_SPEED_UP_DEFAULTS['idle-pointer'].minMs);
  let mute = $state(false);
  let found = $state.raw<{ clip: string; ranges: VideoSpeedUp[]; options: VideoSpeedUpOptions; notes: string[] } | null>(null);
  let message = $state<string | null>(null);
  const shown = $derived(found && found.clip === clipId ? found : null);
  const pending = $derived(shown?.ranges.filter((r) => !r.applied) ?? []);
  const field = 'h-6 w-16 min-w-0 rounded border border-border bg-background px-1 text-xs disabled:opacity-50';
  const btn = 'rounded border border-border px-2 py-0.5 text-xs disabled:opacity-40';
  const LABELS: Record<VideoSpeedUpSource, string> = { silence: 'Silence', pauses: 'Pauses', typing: 'Typing', 'idle-pointer': 'Idle pointer' };
  const num = (raw: string, fallback: number) => (raw.trim() === '' || !Number.isFinite(Number(raw)) ? fallback : Number(raw));

  $effect(() => {
    onhighlightschange?.(shown ? videoSpeedUpHighlights(shown.clip, shown.ranges) : []);
  });
  $effect(() => () => onhighlightschange?.([]));

  function pickSource(s: VideoSpeedUpSource) {
    source = s;
    factor = VIDEO_SPEED_UP_DEFAULTS[s].factor;
    minMs = VIDEO_SPEED_UP_DEFAULTS[s].minMs;
  }
  /** The asset's sound levels, for silence. */
  async function peaksFor(id: string): Promise<VideoAudioPeaks | undefined> {
    if (source !== 'silence') return undefined;
    const c = findVideoClip(controller.getProject(), id)?.clip;
    const asset = c?.type === 'media' ? controller.getProject().assets.find((a) => a.id === c.asset) : undefined;
    return asset && asset.hasAudio !== false && asset.kind !== 'image' ? controller.audioPeaks.load(asset) : undefined;
  }
  async function find(options?: VideoSpeedUpOptions) {
    const id = clipId;
    if (!id) return;
    try {
      const o: VideoSpeedUpOptions = options ?? { source, factor, minMs, replaceRamp: true, ...(mute ? { muteAbove: 2 } : {}), peaks: await peaksFor(id) };
      const r = findVideoSpeedUps(controller.getProject(), id, o);
      found = { clip: id, ranges: r.ranges, options: o, notes: r.notes };
      message = r.ranges.length ? null : 'Nothing long enough to speed up; lower the min length.';
    } catch (e) {
      found = null;
      message = (e as Error).message;
    }
  }
  function apply(id?: string) {
    if (!shown) return;
    const r = planVideoSpeedUps(controller.getProject(), shown.clip, { ...shown.options, include: videoSpeedUpInclude(shown.ranges, id) });
    if (!r.ok) return void (message = r.error);
    const proposed = controller.proposePlan(r.input);
    if (!proposed.ok) return void (message = proposed.error);
    const applied = controller.applyPlan(proposed.plan.id);
    if (!applied.ok) return void (message = applied.error);
    message = null;
    // Read the ranges again: they play at new times, and the applied ones are marked.
    if (id === undefined) found = null;
    else void find(shown.options);
  }
</script>

{#if !clipId}
  <p class="text-xs text-muted-foreground {className}" data-video-speed-up="">Select a video or audio clip to speed up its dead time.</p>
{:else}
  <div class="flex flex-col gap-1.5 text-xs {className}" data-video-speed-up="">
    <div class="flex flex-wrap items-center gap-1.5" data-speed-up-params="">
      <label class="flex items-center gap-1">
        <span class="text-muted-foreground">Source</span>
        <select class="h-6 rounded border border-border bg-background px-1 text-xs" aria-label="Speed-up source" disabled={readOnly} value={source} onchange={(e) => pickSource(e.currentTarget.value as VideoSpeedUpSource)}>
          {#each VIDEO_SPEED_UP_SOURCES as s (s)}<option value={s}>{LABELS[s]}</option>{/each}
        </select>
      </label>
      <label class="flex items-center gap-1">
        <span class="text-muted-foreground">Factor</span>
        <input class={field} type="number" min="1.25" max="20" step="0.5" aria-label="Speed-up factor" disabled={readOnly} value={factor} oninput={(e) => (factor = num(e.currentTarget.value, VIDEO_SPEED_UP_DEFAULTS[source].factor))} />
      </label>
      <label class="flex items-center gap-1">
        <span class="text-muted-foreground">Min (ms)</span>
        <input class={field} type="number" min="0" step="100" aria-label="Minimum length" disabled={readOnly} value={minMs} oninput={(e) => (minMs = num(e.currentTarget.value, VIDEO_SPEED_UP_DEFAULTS[source].minMs))} />
      </label>
      <label class="flex items-center gap-1">
        <input type="checkbox" aria-label="Mute when fast" disabled={readOnly} checked={mute} onchange={(e) => (mute = e.currentTarget.checked)} />
        <span class="text-muted-foreground">Mute above 2×</span>
      </label>
      <button type="button" class={btn} disabled={readOnly} onclick={() => void find()} data-find-speed-ups="">Find</button>
    </div>
    {#if shown && shown.ranges.length > 0}
      <ul class="flex flex-col gap-1" aria-label="Speed-up suggestions">
        {#each shown.ranges as r (r.id)}
          <li class="flex flex-wrap items-center gap-1.5 rounded border border-border px-1.5 py-1 {r.applied ? 'opacity-60' : ''}" data-speed-up={r.id} data-applied={r.applied ? '' : undefined}>
            <span class="font-medium">{r.id}</span>
            <span class="tabular-nums text-muted-foreground">{formatVideoSeconds(r.from)}–{formatVideoSeconds(r.to)} · {Math.round(r.speed * 100) / 100}× · saves {(r.saved / 1000).toFixed(1)} s</span>
            <span class="text-muted-foreground">{r.reason}</span>
            {#if r.applied}
              <span class="text-muted-foreground">applied</span>
            {:else}
              <button type="button" class="{btn} ml-auto" disabled={readOnly} onclick={() => apply(r.id)} data-apply-speed-up={r.id}>Apply</button>
            {/if}
          </li>
        {/each}
      </ul>
      {#if shown.notes.length > 0}<p class="text-[11px] text-muted-foreground">{shown.notes.join(' ')}</p>{/if}
      <button type="button" class="{btn} self-start" disabled={readOnly || !pending.length} onclick={() => apply()} data-apply-all-speed-ups="">Apply all</button>
    {/if}
    {#if message}<p class="text-[11px] text-destructive" role="alert">{message}</p>{/if}
  </div>
{/if}
