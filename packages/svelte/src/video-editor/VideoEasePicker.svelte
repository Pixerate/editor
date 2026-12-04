<script lang="ts">
  import { VIDEO_EASE_CHOICES, videoEaseChoiceIndex, videoEaseCurvePath, isVideoSpringEase, type VideoEase } from '@pixerate/editor/video-editor';

  interface Props {
    /** The ease set, or undefined for the default. */
    value: VideoEase | undefined;
    /** The curve the default plays, drawn in the preview when nothing is set. */
    fallback?: VideoEase;
    /** Label for "no ease set" (default "Default"). */
    defaultLabel?: string;
    /** Leave the springs out (an opacity fade can't overshoot). */
    noSprings?: boolean;
    label: string;
    disabled?: boolean;
    /** The ease picked, or null for the default. */
    onchange: (ease: VideoEase | null) => void;
    class?: string;
  }

  let { value, fallback, defaultLabel = 'Default', noSprings = false, label, disabled = false, onchange, class: className = '' }: Props = $props();

  const choices = $derived(VIDEO_EASE_CHOICES.map((c, i) => ({ ...c, i })).filter((c) => !noSprings || !isVideoSpringEase(c.ease)));
  const index = $derived(videoEaseChoiceIndex(value, VIDEO_EASE_CHOICES));
  const custom = $derived(value !== undefined && index < 0);

  function pick(v: string) {
    if (v === 'custom') return;
    onchange(v === '' ? null : VIDEO_EASE_CHOICES[Number(v)].ease);
  }
</script>

<!--
  An ease picker for video animations and camera moves: the named eases and the spring presets,
  with a small drawing of the curve (overshoot included). A custom curve set elsewhere shows as
  "Custom" and is kept until another is picked.
-->
<span class="flex min-w-0 items-center gap-1 {className}" data-ease-picker={label}>
  <select class="h-6 min-w-0 flex-1 rounded border border-border bg-background px-1 text-xs" aria-label={label} {disabled} value={custom ? 'custom' : index < 0 ? '' : String(index)} onchange={(e) => pick(e.currentTarget.value)}>
    <option value="">{defaultLabel}</option>
    {#if custom}<option value="custom">Custom</option>{/if}
    {#each choices as c (c.i)}
      <option value={String(c.i)}>{c.label}</option>
    {/each}
  </select>
  <svg width="28" height="16" viewBox="-1 -1 30 18" aria-hidden="true" class="shrink-0 text-muted-foreground" data-ease-curve="">
    <path d={videoEaseCurvePath(value ?? fallback, 28, 16)} fill="none" stroke="currentColor" stroke-width="1.25" />
  </svg>
</span>
