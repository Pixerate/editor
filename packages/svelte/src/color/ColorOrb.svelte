<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import {
    type ColorPickerState,
    formatHex,
    hsvToRgb,
    nameColor,
    parseColor,
    pickerAlphaBackground,
    pickerKeyStep,
    pickerStateFromAlpha,
    pickerStateFromColor,
    pickerStateFromHue,
    pickerStateToHex,
  } from '@pixerate/editor/color';
  import ColorSuggestionsTray from './ColorSuggestionsTray.svelte';

  interface Props {
    value: string;
    onchange?: (value: string) => void;
    onChange?: (value: string) => void;
    alpha?: boolean;
    showHeader?: boolean;
    showName?: boolean;
    showSuggestions?: boolean;
    suggestionDelayMs?: number;
    pulseEffect?: boolean;
    onReleasePulse?: (hex: string) => void;
    onreleasepulse?: (hex: string) => void;
    onEyedropper?: () => void;
    oneyedropper?: () => void;
    eyedropperActive?: boolean;
    onAddSuggestion?: (hex: string) => void;
    onaddsuggestion?: (hex: string) => void;
    onSelectPalette?: (colors: string[]) => void;
    onselectpalette?: (colors: string[]) => void;
    compact?: boolean;
    suggestionsPosition?: 'below' | 'above' | 'inline';
    ongesturestart?: () => void;
    onGestureStart?: () => void;
    ongestureend?: () => void;
    onGestureEnd?: () => void;
    disabled?: boolean;
    class?: string;
    className?: string;
    id?: string;
    'aria-label'?: string;
  }

  let {
    value,
    onchange,
    onChange,
    alpha = false,
    showHeader = true,
    showName = true,
    showSuggestions = true,
    suggestionDelayMs = 1500,
    pulseEffect = true,
    onReleasePulse,
    onreleasepulse,
    onEyedropper,
    oneyedropper,
    eyedropperActive = false,
    onAddSuggestion,
    onaddsuggestion,
    onSelectPalette,
    onselectpalette,
    compact = false,
    suggestionsPosition = 'below',
    ongesturestart,
    onGestureStart,
    ongestureend,
    onGestureEnd,
    disabled = false,
    class: classProp,
    className,
    id,
    'aria-label': ariaLabel = 'Luminous colour orb',
  }: Props = $props();

  const DEFAULT_STATE: ColorPickerState = { h: 274, s: 0.92, v: 0.68, alpha: 1 };
  const CHECKER_BG =
    'linear-gradient(45deg, #3f3f46 25%, transparent 25%), linear-gradient(-45deg, #3f3f46 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #3f3f46 75%), linear-gradient(-45deg, transparent 75%, #3f3f46 75%)';

  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const mod = (v: number, m: number) => ((v % m) + m) % m;

  function arcPoint(cx: number, cy: number, radius: number, deg: number) {
    const rad = (deg * Math.PI) / 180;
    return { x: cx + Math.cos(rad) * radius, y: cy + Math.sin(rad) * radius };
  }

  let pickerState = $state<ColorPickerState>(
    untrack(() => pickerStateFromColor(value) ?? DEFAULT_STATE),
  );
  let isDragging = $state(false);
  let suggestionsVisible = $state(false);
  let isTyping = $state(false);
  let textDraft = $state(
    untrack(() => pickerStateToHex(pickerStateFromColor(value) ?? DEFAULT_STATE, false).toUpperCase()),
  );
  let isInvalid = $state(false);

  let orbEl = $state<HTMLDivElement | null>(null);
  let svgEl = $state<SVGSVGElement | null>(null);
  let alphaEl = $state<HTMLDivElement | null>(null);
  let pulseCanvasEl = $state<HTMLCanvasElement | null>(null);

  let pulses: Array<{ t: number; color: string }> = [];
  let pulseRaf: number | null = null;
  let suggTimer: ReturnType<typeof setTimeout> | null = null;

  const orbSize = $derived(compact ? 192 : 204);
  const discSize = $derived(compact ? 144 : 154);
  const arcR = $derived(compact ? 84 : 90);
  const mid = $derived(orbSize / 2);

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

  $effect(() => {
    const incoming = value;
    if (isDragging) return;
    const derived = pickerStateFromColor(incoming, untrack(() => pickerState));
    if (derived) {
      pickerState = derived;
      if (!untrack(() => isTyping)) {
        textDraft = pickerStateToHex({ ...derived, alpha: 1 }, false).toUpperCase();
        isInvalid = false;
      }
    }
  });

  onDestroy(() => {
    if (pulseRaf !== null) cancelAnimationFrame(pulseRaf);
    if (suggTimer) clearTimeout(suggTimer);
  });

  function triggerReleasePulse(hex: string) {
    (onreleasepulse ?? onReleasePulse)?.(hex);
    if (!pulseEffect) return;
    if (typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const canvas = pulseCanvasEl;
    if (!canvas) return;
    pulses.push({ t: performance.now(), color: hex });
    if (pulses.length > 4) pulses.shift();
    if (pulseRaf !== null) return;

    const tick = (now: number) => {
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        pulseRaf = null;
        return;
      }
      const size = (canvas.width = canvas.clientWidth || orbSize + 48);
      canvas.height = size;
      const cMid = size / 2;
      const baseR = compact ? 82 : 88;
      ctx.clearRect(0, 0, size, size);
      pulses = pulses.filter((p) => now - p.t < 520);

      for (const p of pulses) {
        const u = clamp((now - p.t) / 520, 0, 1);
        const ease = 1 - Math.pow(1 - u, 3);
        const rgb = parseColor(p.color) ?? { r: 0.42, g: 0.05, b: 0.68, a: 1 };
        const rgbStr = `${Math.round(rgb.r * 255)}, ${Math.round(rgb.g * 255)}, ${Math.round(rgb.b * 255)}`;
        ctx.save();
        ctx.strokeStyle = `rgba(${rgbStr}, ${(1 - u) * 0.78})`;
        ctx.lineWidth = 4.5 * (1 - u * 0.7);
        ctx.shadowColor = `rgba(${rgbStr}, 0.9)`;
        ctx.shadowBlur = 16 * (1 - u);
        ctx.beginPath();
        ctx.arc(cMid, cMid, baseR + ease * 24, 0, Math.PI * 2);
        ctx.stroke();

        const echoU = clamp((u - 0.08) / 0.92, 0, 1);
        if (echoU > 0) {
          const echoEase = 1 - Math.pow(1 - echoU, 3);
          ctx.strokeStyle = `rgba(${rgbStr}, ${(1 - echoU) * 0.36})`;
          ctx.lineWidth = 2;
          ctx.shadowBlur = 8 * (1 - echoU);
          ctx.beginPath();
          ctx.arc(cMid, cMid, baseR + 4 + echoEase * 30, 0, Math.PI * 2);
          ctx.stroke();
        }
        ctx.restore();
      }

      if (pulses.length > 0) pulseRaf = requestAnimationFrame(tick);
      else pulseRaf = null;
    };

    pulseRaf = requestAnimationFrame(tick);
  }

  function emitChange(next: ColorPickerState) {
    pickerState = next;
    textDraft = pickerStateToHex({ ...next, alpha: 1 }, false).toUpperCase();
    isInvalid = false;
    const emitted = pickerStateToHex(alpha ? next : { ...next, alpha: 1 }, false);
    (onchange ?? onChange)?.(emitted);
  }

  const currentSolidHex = $derived(pickerStateToHex({ ...pickerState, alpha: 1 }, false));
  const currentEmittedHex = $derived(
    pickerStateToHex(alpha ? pickerState : { ...pickerState, alpha: 1 }, false),
  );
  const pureHueHex = $derived(formatHex(hsvToRgb({ h: pickerState.h, s: 1, v: 1, alpha: 1 })));
  const colorName = $derived(showName ? (nameColor(currentSolidHex)?.name ?? '') : '');
  const uStart = $derived(arcPoint(mid, mid, arcR, 195));
  const uEnd = $derived(arcPoint(mid, mid, arcR, 345));
  const bStart = $derived(arcPoint(mid, mid, arcR, 165));
  const bEnd = $derived(arcPoint(mid, mid, arcR, 15));
  const hueKnob = $derived(arcPoint(mid, mid, arcR, 165 - (pickerState.h / 360) * 150));

  const hueSegments = $derived.by(() => {
    const out: Array<{ d: string; color: string }> = [];
    for (let i = 0; i < 36; i++) {
      const p0 = arcPoint(mid, mid, arcR, 165 - (i / 36) * 150);
      const p1 = arcPoint(mid, mid, arcR, 165 - ((i + 1.05) / 36) * 150);
      const col = formatHex(hsvToRgb({ h: (i / 36) * 360, s: 1, v: 1, alpha: 1 }));
      out.push({ d: `M ${p0.x} ${p0.y} A ${arcR} ${arcR} 0 0 0 ${p1.x} ${p1.y}`, color: col });
    }
    return out;
  });

  const crownGlow = $derived.by(() => {
    const rgb = parseColor(currentSolidHex) ?? { r: 0.42, g: 0.05, b: 0.68, a: 1 };
    return `rgba(${Math.round(rgb.r * 255)}, ${Math.round(rgb.g * 255)}, ${Math.round(rgb.b * 255)}, ${isDragging ? 0.72 : 0.42})`;
  });

  function handleOrbPointerDown(e: PointerEvent) {
    if (disabled || !orbEl) return;
    e.preventDefault();
    try {
      orbEl.setPointerCapture?.(e.pointerId);
    } catch {}
    isDragging = true;
    hideSuggestionsNow();
    (ongesturestart ?? onGestureStart)?.();
    const rect = orbEl.getBoundingClientRect();

    const updateAt = (clientX: number, clientY: number) => {
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = clamp((clientX - rect.left) / rect.width, 0, 1);
      const ny = clamp((clientY - rect.top) / rect.height, 0, 1);
      emitChange({
        ...pickerState,
        s: clamp((nx - 0.12) / 0.76, 0, 1),
        v: clamp(1 - (ny - 0.14) / 0.72, 0, 1),
      });
    };

    updateAt(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => updateAt(ev.clientX, ev.clientY);
    const onUp = (ev: PointerEvent) => {
      try {
        orbEl?.releasePointerCapture?.(ev.pointerId);
      } catch {}
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      isDragging = false;
      (ongestureend ?? onGestureEnd)?.();
      triggerReleasePulse(currentSolidHex);
      scheduleSuggestions();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function handleArcPointerDown(e: PointerEvent) {
    if (disabled || !svgEl) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      svgEl.setPointerCapture?.(e.pointerId);
    } catch {}
    isDragging = true;
    hideSuggestionsNow();
    (ongesturestart ?? onGestureStart)?.();
    const rect = svgEl.getBoundingClientRect();

    const updateHueAt = (clientX: number, clientY: number) => {
      if (rect.width <= 0 || rect.height <= 0) return;
      const lx = ((clientX - rect.left) / rect.width) * orbSize - mid;
      const ly = ((clientY - rect.top) / rect.height) * orbSize - mid;
      let deg = mod((Math.atan2(ly, lx) * 180) / Math.PI, 360);
      if (deg > 270) deg = 15;
      const t = clamp((165 - clamp(deg, 15, 165)) / 150, 0, 1);
      emitChange(pickerStateFromHue(pickerState, t === 1 ? 0.9999 : t));
    };

    updateHueAt(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => updateHueAt(ev.clientX, ev.clientY);
    const onUp = (ev: PointerEvent) => {
      try {
        svgEl?.releasePointerCapture?.(ev.pointerId);
      } catch {}
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      isDragging = false;
      (ongestureend ?? onGestureEnd)?.();
      triggerReleasePulse(currentSolidHex);
      scheduleSuggestions();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function handleAlphaPointerDown(e: PointerEvent) {
    if (disabled || !alphaEl) return;
    e.preventDefault();
    try {
      alphaEl.setPointerCapture?.(e.pointerId);
    } catch {}
    (ongesturestart ?? onGestureStart)?.();
    const rect = alphaEl.getBoundingClientRect();
    const updateAt = (clientX: number) => {
      if (rect.width <= 0) return;
      emitChange(pickerStateFromAlpha(pickerState, clamp((clientX - rect.left) / rect.width, 0, 1)));
    };
    updateAt(e.clientX);
    const onMove = (ev: PointerEvent) => updateAt(ev.clientX);
    const onUp = (ev: PointerEvent) => {
      try {
        alphaEl?.releasePointerCapture?.(ev.pointerId);
      } catch {}
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      (ongestureend ?? onGestureEnd)?.();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  function commitTextDraft() {
    isTyping = false;
    const parsed = pickerStateFromColor(textDraft, pickerState);
    if (parsed) {
      isInvalid = false;
      const next = alpha ? { ...parsed, alpha: pickerState.alpha } : { ...parsed, alpha: 1 };
      emitChange(next);
      triggerReleasePulse(pickerStateToHex({ ...next, alpha: 1 }, false));
    } else {
      isInvalid = true;
    }
  }

  const computedClass = $derived(['pixerate-color-orb', classProp, className].filter(Boolean).join(' '));
  const eyedropperHandler = $derived(oneyedropper ?? onEyedropper);
</script>

<div
  {id}
  role="group"
  aria-label={ariaLabel}
  class={computedClass}
  style="position: relative; display: flex; flex-direction: column; gap: {compact ? '8px' : '9px'}; user-select: none; opacity: {disabled ? 0.6 : 1}; pointer-events: {disabled ? 'none' : 'auto'};"
>
  {#if showHeader}
    <div style="display: flex; align-items: center; justify-content: space-between; gap: 6px;">
      <div
        style="display: inline-flex; align-items: center; gap: 6px; padding: 3px 8px 3px 4px; border-radius: 999px; background: var(--pixerate-color-surface, rgba(255, 255, 255, 0.07)); border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14)); height: 28px; min-width: 0; flex: 1;"
      >
        <span
          aria-hidden="true"
          style="width: 18px; height: 18px; border-radius: 999px; border: 1.5px solid rgba(255, 255, 255, 0.55); background: {currentEmittedHex}; flex-shrink: 0;"
        ></span>
        {#if showName}
          <span
            style="font-size: 11px; font-weight: 500; color: var(--pixerate-color-muted, rgba(244, 244, 247, 0.68)); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-width: 0;"
          >
            {colorName}
          </span>
        {/if}
        <input
          type="text"
          value={textDraft}
          {disabled}
          aria-label="Hex colour value"
          aria-invalid={isInvalid ? 'true' : undefined}
          oninput={(e) => {
            isTyping = true;
            textDraft = e.currentTarget.value;
            isInvalid = false;
          }}
          onblur={commitTextDraft}
          onkeydown={(e) => {
            if (e.key === 'Enter') {
              commitTextDraft();
              e.currentTarget.blur();
            } else if (e.key === 'Escape') {
              isTyping = false;
              textDraft = currentSolidHex.toUpperCase();
              isInvalid = false;
              e.currentTarget.blur();
            }
          }}
          style="width: 58px; border: 0; background: transparent; color: {isInvalid ? '#f87171' : 'inherit'}; font-family: 'SF Mono', ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; font-size: 11px; font-weight: 600; outline: none; margin-left: auto; text-align: right; padding: 0;"
        />
      </div>

      {#if eyedropperHandler}
        <button
          type="button"
          aria-label="Sample colour from canvas"
          aria-pressed={eyedropperActive}
          onclick={() => eyedropperHandler()}
          style="width: 28px; height: 28px; border-radius: 8px; border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14)); background: {eyedropperActive ? 'var(--pixerate-color-accent, #c800de)' : 'var(--pixerate-color-surface, rgba(255, 255, 255, 0.07))'}; color: {eyedropperActive ? '#ffffff' : 'inherit'}; display: inline-flex; align-items: center; justify-content: center; cursor: pointer; padding: 0; flex-shrink: 0;"
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="2"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="m2 22 1-1h3l9-9" />
            <path d="M3 21v-3l9-9" />
            <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />
          </svg>
        </button>
      {/if}
    </div>
  {/if}

  <div
    style="position: relative; width: {orbSize}px; height: {orbSize}px; margin: 0 auto; display: flex; align-items: center; justify-content: center;"
  >
    <canvas
      bind:this={pulseCanvasEl}
      aria-hidden="true"
      style="position: absolute; inset: -24px; width: calc(100% + 48px); height: calc(100% + 48px); pointer-events: none; z-index: 1;"
    ></canvas>

    <div
      bind:this={orbEl}
      role="slider"
      tabindex={disabled ? -1 : 0}
      aria-label="Saturation and brightness orb"
      aria-valuenow={Math.round(pickerState.v * 100)}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext="Saturation {Math.round(pickerState.s * 100)}%, Brightness {Math.round(pickerState.v * 100)}%"
      onpointerdown={handleOrbPointerDown}
      onkeydown={(e) => {
        const next = pickerKeyStep(pickerState, 'area', e.key, e.shiftKey);
        if (next) {
          e.preventDefault();
          emitChange(next);
        }
      }}
      style="position: relative; width: {discSize}px; height: {discSize}px; border-radius: 999px; cursor: {disabled ? 'default' : 'crosshair'}; touch-action: none; overflow: hidden; z-index: 2; outline: none; box-shadow: 0 12px 28px rgba(0, 0, 0, 0.36), 0 0 0 1.5px rgba(255, 255, 255, 0.20) inset; background: radial-gradient(circle at 34% 26%, rgba(255,255,255,0.42), transparent 52%), linear-gradient(to top, rgba(0,0,0,0.90), transparent 68%), linear-gradient(to right, rgba(255,255,255,0.88), {pureHueHex});"
    >
      <div
        style="position: absolute; left: {clamp(pickerState.s * 76 + 12, 12, 88)}%; top: {clamp((1 - pickerState.v) * 72 + 14, 14, 86)}%; width: 19px; height: 19px; border-radius: 999px; border: 2.5px solid #ffffff; box-shadow: 0 0 0 1.5px rgba(0, 0, 0, 0.5), 0 3px 8px rgba(0, 0, 0, 0.42); transform: translate(-50%, -50%); pointer-events: none; background-color: {currentSolidHex};"
      ></div>
    </div>

    <svg
      bind:this={svgEl}
      viewBox="0 0 {orbSize} {orbSize}"
      style="position: absolute; inset: 0; width: 100%; height: 100%; z-index: 3; overflow: visible; pointer-events: none;"
    >
      <path
        d="M {uStart.x} {uStart.y} A {arcR} {arcR} 0 0 1 {uEnd.x} {uEnd.y}"
        fill="none"
        stroke="rgba(255, 255, 255, 0.14)"
        stroke-width="10"
        stroke-linecap="round"
      />
      <path
        d="M {uStart.x} {uStart.y} A {arcR} {arcR} 0 0 1 {uEnd.x} {uEnd.y}"
        fill="none"
        stroke={currentSolidHex}
        stroke-width={isDragging ? 14 : 9.5}
        stroke-linecap="round"
        style="opacity: {isDragging ? 1 : 0.96}; filter: drop-shadow(0 0 {isDragging ? 12 : 6}px {crownGlow}); transition: stroke-width 170ms cubic-bezier(0.23, 1, 0.32, 1), opacity 170ms cubic-bezier(0.23, 1, 0.32, 1);"
      />
      {#each hueSegments as seg, i (i)}
        <path d={seg.d} fill="none" stroke={seg.color} stroke-width="7" stroke-linecap="round" />
      {/each}
      <path
        d="M {bStart.x} {bStart.y} A {arcR} {arcR} 0 0 0 {bEnd.x} {bEnd.y}"
        fill="none"
        stroke="transparent"
        stroke-width="26"
        role="presentation"
        style="pointer-events: auto; cursor: pointer;"
        onpointerdown={handleArcPointerDown}
      />
      <circle
        cx={hueKnob.x}
        cy={hueKnob.y}
        r="7.5"
        fill={pureHueHex}
        stroke="#ffffff"
        stroke-width="2.5"
        role="slider"
        tabindex={disabled ? -1 : 0}
        aria-label="Hue"
        aria-valuenow={Math.round(pickerState.h)}
        aria-valuemin={0}
        aria-valuemax={360}
        onpointerdown={handleArcPointerDown}
        onkeydown={(e) => {
          const next = pickerKeyStep(pickerState, 'hue', e.key, e.shiftKey);
          if (next) {
            e.preventDefault();
            emitChange(next);
          }
        }}
        style="pointer-events: auto; cursor: grab; outline: none;"
      />
    </svg>
  </div>

  {#if alpha}
    <div style="display: flex; align-items: center; gap: 8px;">
      <div
        bind:this={alphaEl}
        role="slider"
        tabindex={disabled ? -1 : 0}
        aria-label="Opacity"
        aria-valuenow={Math.round(pickerState.alpha * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
        onpointerdown={handleAlphaPointerDown}
        onkeydown={(e) => {
          const next = pickerKeyStep(pickerState, 'alpha', e.key, e.shiftKey);
          if (next) {
            e.preventDefault();
            emitChange(next);
          }
        }}
        style="position: relative; flex: 1; height: 14px; border-radius: 999px; background-image: {CHECKER_BG}; background-size: 8px 8px; background-position: 0 0, 0 4px, 4px -4px, -4px 0; border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14)); cursor: {disabled ? 'default' : 'pointer'}; touch-action: none; outline: none; overflow: hidden;"
      >
        <div style="position: absolute; inset: 0; background: {pickerAlphaBackground(pickerState)};"></div>
        <div
          style="position: absolute; top: 50%; left: {pickerState.alpha * 100}%; width: 14px; height: 14px; border-radius: 999px; border: 2px solid #ffffff; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.5); transform: translate(-50%, -50%); background-color: {currentSolidHex}; pointer-events: none;"
        ></div>
      </div>
      <span
        style="width: 36px; text-align: right; font-family: 'SF Mono', ui-monospace, Menlo, monospace; font-variant-numeric: tabular-nums; font-size: 11px; color: var(--pixerate-color-muted, rgba(244, 244, 247, 0.68)); flex-shrink: 0;"
      >
        {Math.round(pickerState.alpha * 100)}%
      </span>
    </div>
  {/if}

  {#if showSuggestions}
    <ColorSuggestionsTray
      baseColor={currentSolidHex}
      visible={suggestionsVisible && !isDragging}
      position={suggestionsPosition}
      onSelectColor={(hex) => {
        const next = pickerStateFromColor(hex, pickerState);
        if (!next) return;
        emitChange(alpha ? { ...next, alpha: pickerState.alpha } : { ...next, alpha: 1 });
        triggerReleasePulse(hex);
      }}
      onAddStop={onaddsuggestion ?? onAddSuggestion}
      onSelectPalette={onselectpalette ?? onSelectPalette}
    />
  {/if}
</div>
