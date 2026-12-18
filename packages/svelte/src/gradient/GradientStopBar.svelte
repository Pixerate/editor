<script lang="ts">
  import { mixColors, parseColor } from '@pixerate/editor/color';
  import { type GradientInterpolation, type GradientStop } from '@pixerate/editor/gradient';

  interface Props {
    stops: readonly GradientStop[];
    selectedStopId?: string;
    interpolation?: GradientInterpolation;
    spaces?: readonly GradientInterpolation[];
    onSelectStop?: (id: string) => void;
    onselectstop?: (id: string) => void;
    onChangeStops?: (stops: GradientStop[], nextSelectedStopId?: string) => void;
    onchangestops?: (stops: GradientStop[], nextSelectedStopId?: string) => void;
    onChangeInterpolation?: (space: GradientInterpolation) => void;
    onchangeinterpolation?: (space: GradientInterpolation) => void;
    showInterpolation?: boolean;
    showReverse?: boolean;
    allowCollapseToSingle?: boolean;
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
    spaces = ['oklab', 'oklch', 'srgb'],
    onSelectStop,
    onselectstop,
    onChangeStops,
    onchangestops,
    onChangeInterpolation,
    onchangeinterpolation,
    showInterpolation = true,
    showReverse = true,
    allowCollapseToSingle = true,
    onGestureStart,
    ongesturestart,
    onGestureEnd,
    ongestureend,
    disabled = false,
    class: classProp,
    className,
  }: Props = $props();

  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const round2 = (v: number) => Math.round(v * 100) / 100;

  let wrapEl = $state<HTMLDivElement | null>(null);
  let canvasEl = $state<HTMLCanvasElement | null>(null);

  const sorted = $derived([...stops].sort((a, b) => a.offset - b.offset));
  const activeId = $derived(
    selectedStopId && stops.some((s) => s.id === selectedStopId)
      ? selectedStopId
      : (sorted[0]?.id ?? ''),
  );
  const canRemoveStop = $derived(sorted.length > (allowCollapseToSingle ? 1 : 2));
  const computedClass = $derived(
    ['pixerate-gradient-stop-bar', classProp, className].filter(Boolean).join(' '),
  );

  function sampleRamp(stopsIn: readonly GradientStop[], t: number, space: GradientInterpolation) {
    const ordered = [...stopsIn].sort((a, b) => a.offset - b.offset);
    if (ordered.length === 0) return { r: 0.42, g: 0.05, b: 0.68, a: 1 };
    if (ordered.length === 1) return parseColor(ordered[0].color) ?? { r: 0.42, g: 0.05, b: 0.68, a: 1 };
    const u = clamp(t, 0, 1);
    if (u <= ordered[0].offset) return parseColor(ordered[0].color) ?? { r: 0, g: 0, b: 0, a: 1 };
    if (u >= ordered[ordered.length - 1].offset) {
      return parseColor(ordered[ordered.length - 1].color) ?? { r: 0, g: 0, b: 0, a: 1 };
    }
    for (let i = 0; i < ordered.length - 1; i++) {
      const a = ordered[i];
      const b = ordered[i + 1];
      if (u <= b.offset) {
        const span = Math.max(1e-6, b.offset - a.offset);
        const local = clamp((u - a.offset) / span, 0, 1);
        const mixed = mixColors(a.color, b.color, local, { space });
        return (mixed ? parseColor(mixed) : null) ?? { r: 0, g: 0, b: 0, a: 1 };
      }
    }
    return { r: 0, g: 0, b: 0, a: 1 };
  }

  $effect(() => {
    const canvas = canvasEl;
    if (!canvas || sorted.length < 2) return;
    const w = (canvas.width = Math.max(160, canvas.clientWidth || 260));
    const h = (canvas.height = Math.max(20, canvas.clientHeight || 30));
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = ctx.createImageData(w, h);
    for (let x = 0; x < w; x++) {
      const c = sampleRamp(sorted, x / Math.max(1, w - 1), interpolation);
      const R = clamp(Math.round(c.r * 255), 0, 255);
      const G = clamp(Math.round(c.g * 255), 0, 255);
      const B = clamp(Math.round(c.b * 255), 0, 255);
      const A = clamp(Math.round((c.a ?? 1) * 255), 0, 255);
      for (let y = 0; y < h; y++) {
        const idx = (y * w + x) * 4;
        img.data[idx] = R;
        img.data[idx + 1] = G;
        img.data[idx + 2] = B;
        img.data[idx + 3] = A;
      }
    }
    ctx.putImageData(img, 0, 0);
  });

  function emitStops(next: GradientStop[], nextSelected?: string) {
    (onchangestops ?? onChangeStops)?.(next, nextSelected);
  }

  function handleBranchGradient() {
    if (disabled || stops.length === 0) return;
    const base = stops[0];
    const nextId = `s${Date.now().toString(36).slice(-4)}2`;
    const companion = mixColors(base.color, '#ffffff', 0.35, { space: 'oklab' }) ?? '#ffffff';
    emitStops(
      [
        { ...base, offset: 0 },
        { id: nextId, offset: 1, color: companion, midpoint: 0.5 },
      ],
      nextId,
    );
  }

  function insertStopAt(offsetIn: number) {
    if (disabled || stops.length >= 12) return;
    const offset = clamp(round2(offsetIn), 0, 1);
    const sampled = sampleRamp(stops, offset, interpolation);
    const hex = `#${[sampled.r, sampled.g, sampled.b]
      .map((c) => clamp(Math.round(c * 255), 0, 255).toString(16).padStart(2, '0'))
      .join('')}`;
    const id = `s${Date.now().toString(36).slice(-4)}${stops.length + 1}`;
    const next = [...stops, { id, offset, color: hex, midpoint: 0.5 }].sort((a, b) => a.offset - b.offset);
    emitStops(next, id);
  }

  function handleTrackClick(e: MouseEvent) {
    if (disabled || stops.length >= 12 || !wrapEl) return;
    const rect = wrapEl.getBoundingClientRect();
    if (rect.width <= 0) return;
    insertStopAt((e.clientX - rect.left) / rect.width);
  }

  function handleBeadPointerDown(e: PointerEvent, stop: GradientStop) {
    if (disabled) return;
    e.stopPropagation();
    e.preventDefault();
    (onselectstop ?? onSelectStop)?.(stop.id);
    (ongesturestart ?? onGestureStart)?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const rect = wrapEl?.getBoundingClientRect();
    let moved = false;

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };

    const onMove = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) moved = true;
      const minCount = allowCollapseToSingle ? 1 : 2;
      if (Math.abs(ev.clientY - startY) > 26 && stops.length > minCount) {
        cleanup();
        const filtered = stops.filter((s) => s.id !== stop.id);
        emitStops(filtered, filtered[0]?.id);
        (ongestureend ?? onGestureEnd)?.();
        return;
      }
      if (!moved || !rect || rect.width <= 0) return;
      const nextOffset = clamp(round2((ev.clientX - rect.left) / rect.width), 0, 1);
      const updated = stops
        .map((s) => (s.id === stop.id ? { ...s, offset: nextOffset } : s))
        .sort((a, b) => a.offset - b.offset);
      emitStops(updated, stop.id);
    };

    const onUp = () => {
      cleanup();
      (ongestureend ?? onGestureEnd)?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }
</script>

{#if sorted.length < 2 && allowCollapseToSingle}
  {@const baseColor = sorted[0]?.color ?? '#6a0dad'}
  <div
    class={computedClass}
    style="height: 30px; border-radius: 10px; padding: 3px 4px 3px 8px; background: var(--pixerate-color-surface, rgba(255, 255, 255, 0.07)); border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14)); display: flex; align-items: center; justify-content: space-between; gap: 8px; opacity: {disabled ? 0.6 : 1};"
  >
    <span
      style="display: inline-flex; align-items: center; gap: 7px; font-size: 11px; font-weight: 500; color: var(--pixerate-color-muted, rgba(244, 244, 247, 0.68));"
    >
      <span
        aria-hidden="true"
        style="width: 14px; height: 14px; border-radius: 999px; border: 2px solid #ffffff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.45); background: {baseColor}; flex-shrink: 0;"
      ></span>
      <span>Solid colour</span>
    </span>
    <button
      type="button"
      {disabled}
      onclick={handleBranchGradient}
      style="height: 22px; padding: 0 9px; border-radius: 7px; border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14)); background: var(--pixerate-color-surface, rgba(255, 255, 255, 0.09)); color: inherit; font: inherit; font-size: 11px; font-weight: 500; cursor: {disabled ? 'default' : 'pointer'};"
    >
      + Gradient
    </button>
  </div>
{:else}
  <div class={computedClass} style="display: flex; flex-direction: column; gap: 6px; opacity: {disabled ? 0.6 : 1};">
    <div
      bind:this={wrapEl}
      role="button"
      tabindex={disabled ? -1 : 0}
      aria-label="Add gradient stop"
      onclick={handleTrackClick}
      onkeydown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          insertStopAt(0.5);
        }
      }}
      style="position: relative; height: 30px; border-radius: 11px; border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14)); cursor: {disabled ? 'default' : 'copy'}; touch-action: none;"
    >
      <canvas
        bind:this={canvasEl}
        style="position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 10px; display: block;"
      ></canvas>
      <div style="position: absolute; inset: 0; pointer-events: none;">
        {#each sorted as st, idx (st.id)}
          {@const selected = st.id === activeId}
          <button
            type="button"
            aria-label="Gradient stop {idx + 1} at {Math.round(st.offset * 100)}%"
            aria-pressed={selected}
            onpointerdown={(e) => handleBeadPointerDown(e, st)}
            onclick={(e) => e.stopPropagation()}
            style="pointer-events: auto; position: absolute; top: 50%; left: {st.offset * 100}%; width: 18px; height: 18px; border-radius: 999px; border: 2.5px solid #ffffff; background-color: {st.color}; box-shadow: {selected ? '0 0 0 2.5px var(--pixerate-color-accent, #c800de), 0 3px 9px rgba(0,0,0,0.55)' : '0 2px 6px rgba(0,0,0,0.5), 0 0 0 1px rgba(0,0,0,0.3)'}; transform: translate(-50%, -50%) scale({selected ? 1.18 : 1}); cursor: {disabled ? 'default' : 'grab'}; padding: 0; z-index: {selected ? 4 : 2};"
          ></button>
        {/each}
      </div>
    </div>

    {#if showInterpolation || showReverse || canRemoveStop}
      <div style="display: flex; align-items: center; justify-content: space-between; gap: 5px;">
        {#if showInterpolation && (onchangeinterpolation ?? onChangeInterpolation)}
          <div
            role="group"
            aria-label="Interpolation colour space"
            style="display: inline-flex; align-items: center; gap: 2px; padding: 2px; border-radius: 8px; background: var(--pixerate-color-surface, rgba(255, 255, 255, 0.07)); border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14));"
          >
            {#each spaces as sp (sp)}
              {@const active = interpolation === sp}
              {@const label = sp === 'oklab' ? 'OKLab' : sp === 'oklch' ? 'OKLCH' : sp === 'srgb' ? 'sRGB' : 'Linear'}
              <button
                type="button"
                aria-pressed={active}
                {disabled}
                onclick={() => (onchangeinterpolation ?? onChangeInterpolation)?.(sp)}
                style="border: 0; background: {active ? 'rgba(255, 255, 255, 0.14)' : 'transparent'}; color: {active ? 'inherit' : 'var(--pixerate-color-muted, rgba(244, 244, 247, 0.68))'}; font: inherit; font-size: 10.5px; font-weight: {active ? 600 : 500}; padding: 3px 7px; border-radius: 6px; cursor: pointer;"
              >
                {label}
              </button>
            {/each}
          </div>
        {:else}
          <span></span>
        {/if}

        <div style="display: flex; align-items: center; gap: 4px;">
          {#if showReverse}
            <button
              type="button"
              aria-label="Reverse gradient"
              title="Reverse gradient"
              {disabled}
              onclick={() =>
                emitStops(
                  stops.map((s) => ({ ...s, offset: round2(1 - s.offset) })).sort((a, b) => a.offset - b.offset),
                )}
              style="width: 24px; height: 24px; border-radius: 7px; border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14)); background: var(--pixerate-color-surface, rgba(255, 255, 255, 0.07)); color: inherit; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0;"
            >
              ⇄
            </button>
          {/if}
          {#if canRemoveStop}
            <button
              type="button"
              aria-label="Remove selected stop"
              {disabled}
              onclick={() => {
                const remaining = stops.filter((s) => s.id !== activeId);
                emitStops(remaining, remaining[0]?.id);
              }}
              style="height: 24px; padding: 0 7px; border-radius: 7px; border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14)); background: var(--pixerate-color-surface, rgba(255, 255, 255, 0.07)); color: inherit; font: inherit; font-size: 10.5px; cursor: pointer;"
            >
              × Stop
            </button>
          {/if}
        </div>
      </div>
    {/if}
  </div>
{/if}
