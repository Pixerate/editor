<script lang="ts">
  import {
    findVideoAutoZooms,
    formatVideoSeconds,
    planVideoAutoZooms,
    VIDEO_AUTO_ZOOM_DEFAULTS,
    VIDEO_AUTO_ZOOM_MAX,
    VIDEO_AUTO_ZOOM_MIN,
    type VideoAutoZoom,
    type VideoAutoZoomOverride,
    type VideoEditorController,
  } from '@pixerate/editor/video-editor';
  import { videoEditorStateOf } from './createVideoEditor.svelte.js';

  /**
   * Automatic zooms from a screen recording's clicks (#553): a row of parameters (zoom, lead-in,
   * hold, merge gap, follow), "Plan zooms" to list the proposed zooms, then per zoom a toggle, its
   * own level and a manual target point, and "Apply" to key them on the clip as one undo step.
   */
  interface Props {
    controller: VideoEditorController;
    /** The clip to zoom (default: the one selected clip). */
    clip?: string;
    class?: string;
  }

  let { controller, clip, class: className = '' }: Props = $props();
  const view = videoEditorStateOf(() => controller);
  const project = $derived(view.current.project);
  const readOnly = $derived(view.current.readOnly);
  const clipId = $derived(clip ?? (view.current.selection.length === 1 ? view.current.selection[0] : undefined));
  let zoom = $state<number>(VIDEO_AUTO_ZOOM_DEFAULTS.zoom);
  let leadInMs = $state<number>(VIDEO_AUTO_ZOOM_DEFAULTS.leadInMs);
  let holdMs = $state<number>(VIDEO_AUTO_ZOOM_DEFAULTS.holdMs);
  let mergeGapMs = $state<number>(VIDEO_AUTO_ZOOM_DEFAULTS.mergeGapMs);
  let follow = $state(false);
  let zooms = $state<{ clip: string; list: VideoAutoZoom[]; skipped: number } | null>(null);
  let overrides = $state<Record<string, VideoAutoZoomOverride>>({});
  let message = $state<string | null>(null);
  const shown = $derived(zooms && zooms.clip === clipId ? zooms : null);
  const field = 'h-6 w-16 min-w-0 rounded border border-border bg-background px-1 text-xs disabled:opacity-50';
  const btn = 'rounded border border-border px-2 py-0.5 text-xs disabled:opacity-40';
  const options = () => ({ zoom, leadInMs, holdMs, mergeGapMs, follow });
  const num = (raw: string, fallback: number) => (raw.trim() === '' || !Number.isFinite(Number(raw)) ? fallback : Number(raw));

  function plan() {
    if (!clipId) return;
    try {
      const r = findVideoAutoZooms(project, clipId, options());
      zooms = { clip: clipId, list: r.zooms, skipped: r.skipped.length };
      overrides = {};
      message = r.zooms.length ? null : r.skipped.length ? "Every click is too close to the clip's end to zoom on." : 'The clip plays no clicks.';
    } catch (e) {
      zooms = null;
      message = (e as Error).message;
    }
  }
  function override(id: string, patch: Partial<VideoAutoZoomOverride>) {
    overrides = { ...overrides, [id]: { ...overrides[id], ...patch, id } };
  }
  function setTarget(z: VideoAutoZoom, axis: 'x' | 'y', raw: string) {
    const o = overrides[z.id];
    if (raw.trim() === '') return override(z.id, { target: undefined });
    const base = { x: o?.target?.x ?? z.target.x, y: o?.target?.y ?? z.target.y };
    override(z.id, { target: { ...base, [axis]: num(raw, z.target[axis]) } });
  }
  function apply() {
    if (!clipId) return;
    const r = planVideoAutoZooms(project, clipId, { ...options(), overrides: Object.values($state.snapshot(overrides)) });
    if (!r.ok) return void (message = r.error);
    const proposed = controller.proposePlan(r.input);
    if (!proposed.ok) return void (message = proposed.error);
    const applied = controller.applyPlan(proposed.plan.id);
    if (!applied.ok) return void (message = applied.error);
    zooms = null;
    overrides = {};
    message = null;
  }
</script>

{#if !clipId}
  <p class="text-xs text-muted-foreground {className}" data-video-auto-zoom="">Select a screen recording clip to zoom on its clicks.</p>
{:else}
  <div class="flex flex-col gap-1.5 text-xs {className}" data-video-auto-zoom="">
    <div class="flex flex-wrap items-center gap-1.5" data-auto-zoom-params="">
      <label class="flex items-center gap-1">
        <span class="text-muted-foreground">Zoom</span>
        <input class={field} type="number" min={VIDEO_AUTO_ZOOM_MIN} max={VIDEO_AUTO_ZOOM_MAX} step="0.25" aria-label="Zoom level" disabled={readOnly} value={zoom} oninput={(e) => (zoom = num(e.currentTarget.value, VIDEO_AUTO_ZOOM_DEFAULTS.zoom))} />
      </label>
      <label class="flex items-center gap-1">
        <span class="text-muted-foreground">Lead-in (ms)</span>
        <input class={field} type="number" min="0" step="50" aria-label="Lead-in" disabled={readOnly} value={leadInMs} oninput={(e) => (leadInMs = num(e.currentTarget.value, VIDEO_AUTO_ZOOM_DEFAULTS.leadInMs))} />
      </label>
      <label class="flex items-center gap-1">
        <span class="text-muted-foreground">Hold (ms)</span>
        <input class={field} type="number" min="0" step="100" aria-label="Hold" disabled={readOnly} value={holdMs} oninput={(e) => (holdMs = num(e.currentTarget.value, VIDEO_AUTO_ZOOM_DEFAULTS.holdMs))} />
      </label>
      <label class="flex items-center gap-1">
        <span class="text-muted-foreground">Merge gap (ms)</span>
        <input class={field} type="number" min="0" step="100" aria-label="Merge gap" disabled={readOnly} value={mergeGapMs} oninput={(e) => (mergeGapMs = num(e.currentTarget.value, VIDEO_AUTO_ZOOM_DEFAULTS.mergeGapMs))} />
      </label>
      <label class="flex items-center gap-1">
        <input type="checkbox" aria-label="Follow the pointer" disabled={readOnly} checked={follow} onchange={(e) => (follow = e.currentTarget.checked)} />
        <span class="text-muted-foreground">Follow pointer</span>
      </label>
      <button type="button" class={btn} disabled={readOnly} onclick={plan} data-plan-zooms="">Plan zooms</button>
    </div>
    {#if shown && shown.list.length > 0}
      <ul class="flex flex-col gap-1" aria-label="Proposed zooms">
        {#each shown.list as z (z.id)}
          {@const o = overrides[z.id]}
          {@const on = o?.enabled !== false}
          <li class="flex flex-wrap items-center gap-1.5 rounded border border-border px-1.5 py-1 {on ? '' : 'opacity-50'}" data-zoom={z.id}>
            <input type="checkbox" aria-label="Use {z.id}" checked={on} disabled={readOnly} onchange={(e) => override(z.id, { enabled: e.currentTarget.checked })} />
            <span class="font-medium">{z.id}</span>
            <span class="tabular-nums text-muted-foreground">{formatVideoSeconds(z.start)}–{formatVideoSeconds(z.end)} · {z.clicks.length} click{z.clicks.length > 1 ? 's' : ''}</span>
            <input class={field} type="number" min={VIDEO_AUTO_ZOOM_MIN} max={VIDEO_AUTO_ZOOM_MAX} step="0.25" aria-label="{z.id} level" disabled={readOnly || !on} value={o?.zoom ?? z.zoom} oninput={(e) => override(z.id, { zoom: num(e.currentTarget.value, z.zoom) })} />
            <span class="text-muted-foreground">at</span>
            <input class={field} type="number" aria-label="{z.id} target x" placeholder={String(Math.round(z.target.x))} disabled={readOnly || !on} value={o?.target?.x ?? ''} oninput={(e) => setTarget(z, 'x', e.currentTarget.value)} />
            <input class={field} type="number" aria-label="{z.id} target y" placeholder={String(Math.round(z.target.y))} disabled={readOnly || !on} value={o?.target?.y ?? ''} oninput={(e) => setTarget(z, 'y', e.currentTarget.value)} />
          </li>
        {/each}
      </ul>
      {#if shown.skipped > 0}<p class="text-[11px] text-muted-foreground">{shown.skipped} click{shown.skipped > 1 ? 's' : ''} near the clip's end skipped.</p>{/if}
      <button type="button" class="{btn} self-start" disabled={readOnly} onclick={apply} data-apply-zooms="">Apply zooms</button>
    {/if}
    {#if message}<p class="text-[11px] text-destructive" role="alert">{message}</p>{/if}
  </div>
{/if}
