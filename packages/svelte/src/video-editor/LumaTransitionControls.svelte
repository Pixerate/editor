<script lang="ts">
  import {
    VIDEO_LUMA_DEFAULTS,
    VIDEO_LUMA_MAP_FIELDS,
    VIDEO_LUMA_MAP_KINDS,
    VIDEO_LUMA_MAP_LABELS,
    VIDEO_LUMA_PRESET_NAMES,
    VIDEO_LUMA_PRESETS,
    videoLumaPresetOf,
    videoLumaTransitionWith,
    type VideoAsset,
    type VideoEditorController,
    type VideoLumaMap,
    type VideoLumaMapKind,
    type VideoLumaPreset,
    type VideoTransition
  } from '@pixerate/editor/video-editor';

  interface Props {
    controller: VideoEditorController;
    /** The incoming clip's id. */
    clip: string;
    /** Its luma-map transition. */
    transition: VideoTransition;
    /** The project's assets (image ones can be the map). */
    assets: readonly VideoAsset[];
    disabled?: boolean;
    /** The inspector's input class. */
    input?: string;
  }

  let { controller, clip, transition, assets, disabled = false, input = '' }: Props = $props();
  const luma = $derived<VideoLumaMap>(transition.luma ?? VIDEO_LUMA_PRESETS['noise-dissolve'].luma);
  const preset = $derived(videoLumaPresetOf(luma));
  const fields = $derived(VIDEO_LUMA_MAP_FIELDS[luma.map]);
  const images = $derived(assets.filter((a) => a.kind === 'image'));
  type NumberKey = 'seed' | 'angle' | 'softness' | 'borderWidth';
  const NUMBERS: Record<NumberKey, { label: string; min: number; max: number; step: number }> = {
    seed: { label: 'Seed', min: 0, max: 999999, step: 1 },
    angle: { label: 'Angle', min: -360, max: 360, step: 15 },
    softness: { label: 'Softness', min: 0, max: 1, step: 0.05 },
    borderWidth: { label: 'Border', min: 0, max: 1, step: 0.01 }
  };
  const shown = $derived((['seed', 'angle', 'softness', 'borderWidth'] as NumberKey[]).filter((k) => (k !== 'seed' && k !== 'angle') || (fields as readonly string[]).includes(k)));

  function change(c: Parameters<typeof videoLumaTransitionWith>[1], label: string) {
    controller.apply({ op: 'set_transition', clip, transition: videoLumaTransitionWith(transition, c) }, label);
  }
  function setMap(map: VideoLumaMapKind) {
    if (map === 'image' && !images.length) return;
    change({ map, ...(map === 'image' ? { asset: images[0].id } : {}) }, 'Change luma map');
  }
  function setNumber(key: NumberKey, raw: string) {
    const n = Number(raw);
    const { min, max, label } = NUMBERS[key];
    if (raw.trim() && Number.isFinite(n)) change({ patch: { [key]: Math.min(max, Math.max(min, n)) } }, `Change luma ${label.toLowerCase()}`);
  }
</script>

<!-- A luma-map transition's look (#654): a preset, the map and its own fields, the edge's softness and a coloured border. One undo step each. -->
<span class="text-muted-foreground">Look</span>
<select class={input} aria-label="Luma preset" {disabled} value={preset ?? ''} onchange={(e) => e.currentTarget.value && change({ preset: e.currentTarget.value as VideoLumaPreset }, 'Set luma preset')} data-field="lumaPreset">
  {#if !preset}<option value="">Custom</option>{/if}
  {#each VIDEO_LUMA_PRESET_NAMES as p (p)}
    <option value={p} title={VIDEO_LUMA_PRESETS[p].description}>{VIDEO_LUMA_PRESETS[p].label}</option>
  {/each}
</select>
<span class="text-muted-foreground">Map</span>
<select class={input} aria-label="Luma map" {disabled} value={luma.map} onchange={(e) => setMap(e.currentTarget.value as VideoLumaMapKind)} data-field="lumaMap">
  {#each VIDEO_LUMA_MAP_KINDS as m (m)}
    <option value={m} disabled={m === 'image' && !images.length}>{VIDEO_LUMA_MAP_LABELS[m]}</option>
  {/each}
</select>
{#if fields.includes('asset')}
  <span class="text-muted-foreground">Map image</span>
  <select class={input} aria-label="Luma map image" {disabled} value={luma.asset ?? ''} onchange={(e) => change({ asset: e.currentTarget.value }, 'Change luma map image')} data-field="lumaAsset">
    {#each images as a (a.id)}
      <option value={a.id}>{a.name ?? a.id}</option>
    {/each}
  </select>
{/if}
{#each shown as key (key)}
  <span class="text-muted-foreground">{NUMBERS[key].label}</span>
  <input class={input} type="number" min={NUMBERS[key].min} max={NUMBERS[key].max} step={NUMBERS[key].step} aria-label="Luma {NUMBERS[key].label.toLowerCase()}" {disabled} value={luma[key] ?? VIDEO_LUMA_DEFAULTS[key]} onchange={(e) => setNumber(key, e.currentTarget.value)} data-field="luma-{key}" />
{/each}
{#if (luma.borderWidth ?? 0) > 0}
  <span class="text-muted-foreground">Border colour</span>
  <input class={input} aria-label="Luma border colour" {disabled} value={luma.borderColor ?? VIDEO_LUMA_DEFAULTS.borderColor} onchange={(e) => e.currentTarget.value.trim() && change({ patch: { borderColor: e.currentTarget.value.trim() } }, 'Change luma border colour')} data-field="lumaBorderColor" />
{/if}
<span class="text-muted-foreground">Invert</span>
<input type="checkbox" class="justify-self-start" aria-label="Invert luma map" {disabled} checked={!!luma.invert} onchange={(e) => change({ patch: { invert: e.currentTarget.checked || undefined } }, 'Invert luma map')} data-field="lumaInvert" />
