<script lang="ts">
  import { untrack } from 'svelte';
  import { type GradientInterpolation, type GradientStop } from '@pixerate/editor/gradient';
  import ColorOrb from '../color/ColorOrb.svelte';
  import ColorSuggestionsTray from '../color/ColorSuggestionsTray.svelte';
  import GradientStopBar from './GradientStopBar.svelte';

  interface Props {
    stops: readonly GradientStop[];
    selectedStopId?: string;
    interpolation?: GradientInterpolation;
    onChangeStops?: (stops: GradientStop[], nextSelectedStopId?: string) => void;
    onchangestops?: (stops: GradientStop[], nextSelectedStopId?: string) => void;
    onSelectStop?: (stopId: string) => void;
    onselectstop?: (stopId: string) => void;
    onChangeInterpolation?: (space: GradientInterpolation) => void;
    onchangeinterpolation?: (space: GradientInterpolation) => void;
    allowGradient?: boolean;
    alpha?: boolean;
    showSuggestions?: boolean;
    suggestionDelayMs?: number;
    pulseEffect?: boolean;
    onReleasePulse?: (hex: string) => void;
    onreleasepulse?: (hex: string) => void;
    onEyedropper?: () => void;
    oneyedropper?: () => void;
    eyedropperActive?: boolean;
    compact?: boolean;
    suggestionsPosition?: 'below' | 'above' | 'inline';
    onGestureStart?: () => void;
    ongesturestart?: () => void;
    onGestureEnd?: () => void;
    ongestureend?: () => void;
    disabled?: boolean;
    class?: string;
    className?: string;
  }

  let {
    stops,
    selectedStopId,
    interpolation = 'oklab',
    onChangeStops,
    onchangestops,
    onSelectStop,
    onselectstop,
    onChangeInterpolation,
    onchangeinterpolation,
    allowGradient = true,
    alpha = false,
    showSuggestions = true,
    suggestionDelayMs = 1500,
    pulseEffect = true,
    onReleasePulse,
    onreleasepulse,
    onEyedropper,
    oneyedropper,
    eyedropperActive = false,
    compact = false,
    suggestionsPosition = 'below',
    onGestureStart,
    ongesturestart,
    onGestureEnd,
    ongestureend,
    disabled = false,
    class: classProp,
    className,
  }: Props = $props();

  let internalSelectedId = $state(untrack(() => stops[0]?.id ?? 's1'));
  let dragging = $state(false);
  let suggestionsVisible = $state(false);
  let suggTimer: ReturnType<typeof setTimeout> | null = null;

  const activeId = $derived(
    selectedStopId && stops.some((s) => s.id === selectedStopId)
      ? selectedStopId
      : stops.some((s) => s.id === internalSelectedId)
        ? internalSelectedId
        : (stops[0]?.id ?? 's1'),
  );
  const activeStop = $derived(
    stops.find((s) => s.id === activeId) ?? stops[0] ?? { id: 's1', offset: 0, color: '#6a0dad' },
  );

  function hideSuggestionsNow() {
    if (suggTimer) {
      clearTimeout(suggTimer);
      suggTimer = null;
    }
    suggestionsVisible = false;
  }

  function scheduleSuggestions() {
    if (!showSuggestions || disabled) return;
    if (suggTimer) clearTimeout(suggTimer);
    suggTimer = setTimeout(() => {
      suggTimer = null;
      suggestionsVisible = true;
    }, Math.max(0, suggestionDelayMs));
  }

  $effect(() => {
    if (!showSuggestions || disabled) {
      hideSuggestionsNow();
      return;
    }
    scheduleSuggestions();
    return () => {
      if (suggTimer) clearTimeout(suggTimer);
    };
  });

  function handleGestureStart() {
    dragging = true;
    hideSuggestionsNow();
    (ongesturestart ?? onGestureStart)?.();
  }

  function handleGestureEnd() {
    dragging = false;
    (ongestureend ?? onGestureEnd)?.();
    scheduleSuggestions();
  }

  function selectStop(id: string) {
    internalSelectedId = id;
    (onselectstop ?? onSelectStop)?.(id);
  }

  function handleOrbChange(nextColor: string) {
    const nextStops = stops.map((s) => (s.id === activeId ? { ...s, color: nextColor } : s));
    (onchangestops ?? onChangeStops)?.(nextStops, activeId);
  }

  function handleAddSuggestionStop(hex: string) {
    if (!allowGradient || stops.length >= 12) return;
    const newId = `s${Date.now().toString(36).slice(-4)}${stops.length + 1}`;
    const nextStops: GradientStop[] =
      stops.length === 1
        ? [
            { ...stops[0], offset: 0 },
            { id: newId, offset: 1, color: hex, midpoint: 0.5 },
          ]
        : [...stops, { id: newId, offset: 0.5, color: hex, midpoint: 0.5 }].sort(
            (a, b) => a.offset - b.offset,
          );
    internalSelectedId = newId;
    (onchangestops ?? onChangeStops)?.(nextStops, newId);
  }

  function handleSelectPalette(colors: string[]) {
    if (!allowGradient || colors.length < 2) return;
    const nextStops: GradientStop[] = colors.map((color, idx) => ({
      id: `s${Date.now().toString(36).slice(-3)}${idx + 1}`,
      offset: Math.round((idx / (colors.length - 1)) * 1000) / 1000,
      color,
      midpoint: 0.5,
    }));
    internalSelectedId = nextStops[0].id;
    (onchangestops ?? onChangeStops)?.(nextStops, nextStops[0].id);
  }

  const computedClass = $derived(
    ['pixerate-luminous-fill-editor', classProp, className].filter(Boolean).join(' '),
  );
</script>

<div
  class={computedClass}
  style="position: relative; display: flex; flex-direction: column; gap: 9px; width: {compact ? '100%' : '280px'};"
>
  <ColorOrb
    value={activeStop.color}
    onchange={handleOrbChange}
    {alpha}
    showSuggestions={false}
    {pulseEffect}
    onReleasePulse={onreleasepulse ?? onReleasePulse}
    onEyedropper={oneyedropper ?? onEyedropper}
    {eyedropperActive}
    {compact}
    onGestureStart={handleGestureStart}
    onGestureEnd={handleGestureEnd}
    {disabled}
  />

  {#if allowGradient}
    <GradientStopBar
      {stops}
      selectedStopId={activeId}
      {interpolation}
      onSelectStop={selectStop}
      onChangeStops={(nextStops, nextSel) => {
        if (nextSel) internalSelectedId = nextSel;
        (onchangestops ?? onChangeStops)?.(nextStops, nextSel);
      }}
      onChangeInterpolation={onchangeinterpolation ?? onChangeInterpolation}
      onGestureStart={handleGestureStart}
      onGestureEnd={handleGestureEnd}
      {disabled}
    />
  {/if}

  {#if showSuggestions}
    <ColorSuggestionsTray
      baseColor={activeStop.color}
      visible={suggestionsVisible && !dragging}
      position={suggestionsPosition}
      onSelectColor={(hex) => {
        handleOrbChange(hex);
        (onreleasepulse ?? onReleasePulse)?.(hex);
      }}
      onAddStop={allowGradient ? handleAddSuggestionStop : undefined}
      onSelectPalette={allowGradient ? handleSelectPalette : undefined}
    />
  {/if}
</div>
