<script lang="ts">
  import { getImageEditorControls, type ImageRangeProps } from './controls.js';

  let { value, min, max, step, label, disabled = false, oninput, onstart, onend, track, class: className = '' }: ImageRangeProps = $props();
  const Host = getImageEditorControls().Range;
</script>

{#if Host}
  <Host {value} {min} {max} {step} {label} {disabled} {oninput} {onstart} {onend} {track} class={className} />
{:else if track}
  <!-- The colour scale is the track: a gradient bar under a transparent input with its own thumb. -->
  <div class="relative flex h-5 w-full items-center {className}">
    <div class="pointer-events-none absolute inset-x-0 h-2 rounded-full border border-foreground/10" style:background={track} aria-hidden="true"></div>
    <input
      type="range"
      aria-label={label}
      {min}
      {max}
      {step}
      {value}
      {disabled}
      onpointerdown={() => onstart?.()}
      onpointerup={() => onend?.()}
      onkeydown={() => onstart?.()}
      onkeyup={() => onend?.()}
      oninput={(e) => oninput(Number((e.currentTarget as HTMLInputElement).value))}
      class="relative h-5 w-full cursor-pointer appearance-none bg-transparent disabled:opacity-40 [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border [&::-webkit-slider-thumb]:border-foreground/40 [&::-webkit-slider-thumb]:bg-white [&::-webkit-slider-thumb]:shadow [&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border [&::-moz-range-thumb]:border-foreground/40 [&::-moz-range-thumb]:bg-white [&::-moz-range-thumb]:shadow [&::-moz-range-track]:bg-transparent"
    />
  </div>
{:else}
  <input
    type="range"
    aria-label={label}
    {min}
    {max}
    {step}
    {value}
    {disabled}
    onpointerdown={() => onstart?.()}
    onpointerup={() => onend?.()}
    onkeydown={() => onstart?.()}
    onkeyup={() => onend?.()}
    oninput={(e) => oninput(Number((e.currentTarget as HTMLInputElement).value))}
    class="w-full accent-primary disabled:opacity-40 {className}"
  />
{/if}
