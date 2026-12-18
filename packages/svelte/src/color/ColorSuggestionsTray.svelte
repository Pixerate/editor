<script lang="ts">
  import { onMount } from 'svelte';
  import { suggestColors } from '@pixerate/editor/color';

  interface Props {
    baseColor: string;
    visible: boolean;
    count?: number;
    paletteCount?: number;
    onSelectColor?: (hex: string) => void;
    onselectcolor?: (hex: string) => void;
    onAddStop?: (hex: string) => void;
    onaddstop?: (hex: string) => void;
    onSelectPalette?: (colors: string[]) => void;
    onselectpalette?: (colors: string[]) => void;
    position?: 'below' | 'above' | 'inline';
    class?: string;
    className?: string;
  }

  let {
    baseColor,
    visible,
    count = 4,
    paletteCount = 2,
    onSelectColor,
    onselectcolor,
    onAddStop,
    onaddstop,
    onSelectPalette,
    onselectpalette,
    position = 'below',
    class: classProp,
    className,
  }: Props = $props();

  const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
  const STAGGER_MS = [0, 40, 75, 105];

  let reducedMotion = $state(false);
  onMount(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    reducedMotion = mq.matches;
    const onChange = (event: MediaQueryListEvent) => {
      reducedMotion = event.matches;
    };
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', onChange);
      return () => mq.removeEventListener('change', onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  });

  const suggestions = $derived(suggestColors(baseColor, { count, paletteCount }));
  const handleSelectColor = $derived(onselectcolor ?? onSelectColor);
  const handleAddStop = $derived(onaddstop ?? onAddStop);
  const handleSelectPalette = $derived(onselectpalette ?? onSelectPalette);

  const isAbove = $derived(position === 'above');
  const isInline = $derived(position === 'inline');
  const hiddenY = $derived(isAbove ? '6px' : '-6px');
  const computedClass = $derived(
    ['pixerate-color-suggestions', classProp, className].filter(Boolean).join(' '),
  );
</script>

{#if suggestions}
  <div
    role="region"
    aria-label="Colour suggestions"
    aria-hidden={!visible}
    data-suggestions={visible ? 'visible' : 'hidden'}
    class={computedClass}
    style="box-sizing: border-box; padding: 10px 11px; border-radius: 16px; background: var(--pixerate-color-orb-bg, rgba(20, 21, 27, 0.88)); border: 1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14)); box-shadow: 0 18px 42px rgba(0, 0, 0, 0.36); backdrop-filter: blur(22px) saturate(1.4); -webkit-backdrop-filter: blur(22px) saturate(1.4); display: flex; flex-direction: column; gap: 7px; position: {isInline ? 'relative' : 'absolute'}; {isInline ? '' : `left: 0; right: 0; ${isAbove ? 'bottom: calc(100% + 8px);' : 'top: calc(100% + 8px);'} z-index: 35;`} transform-origin: {isAbove ? 'bottom center' : 'top center'}; opacity: {visible ? 1 : 0}; transform: {reducedMotion ? 'none' : visible ? 'translateY(0) scale(1)' : `translateY(${hiddenY}) scale(0.96)`}; pointer-events: {visible ? 'auto' : 'none'}; transition: {reducedMotion ? 'opacity 160ms linear' : visible ? `opacity 220ms ${EASE_OUT}, transform 220ms ${EASE_OUT}` : `opacity 150ms ${EASE_OUT}, transform 150ms ${EASE_OUT}`};"
  >
    <div
      style="display: flex; align-items: center; justify-content: space-between; font-size: 10px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.055em; color: var(--pixerate-color-muted, rgba(244, 244, 247, 0.56));"
    >
      <span>Suggestions</span>
      {#if handleAddStop}
        <span style="font-weight: 500; opacity: 0.78;">+ adds to gradient</span>
      {/if}
    </div>

    <div
      style="display: grid; grid-template-columns: repeat({Math.min(4, Math.max(1, suggestions.swatches.length))}, 1fr); gap: 6px;"
    >
      {#each suggestions.swatches as sw, idx (`${sw.role}-${idx}`)}
        {@const delay = visible && !reducedMotion ? STAGGER_MS[idx % STAGGER_MS.length] : 0}
        <div
          style="position: relative; height: 30px; border-radius: 9px; border: 1px solid rgba(255, 255, 255, 0.18); overflow: hidden; display: flex; align-items: stretch; background-color: {sw.hex}; opacity: {visible ? 1 : 0}; transform: {reducedMotion ? 'none' : visible ? 'translateY(0) scale(1)' : 'translateY(6px) scale(0.95)'}; transition: {reducedMotion ? 'opacity 160ms linear' : visible ? `opacity 220ms ${EASE_OUT} ${delay}ms, transform 220ms ${EASE_OUT} ${delay}ms` : `opacity 140ms ${EASE_OUT} 0ms, transform 140ms ${EASE_OUT} 0ms`};"
        >
          <button
            type="button"
            aria-label="{sw.label}: {sw.name} ({sw.hex})"
            title="{sw.name} · {sw.label} ({sw.hex.toUpperCase()})"
            onclick={() => handleSelectColor?.(sw.hex)}
            style="flex: 1; border: 0; background: transparent; cursor: pointer; padding: 0;"
          ></button>
          {#if handleAddStop}
            <button
              type="button"
              aria-label="Add {sw.name} as gradient stop"
              title="Add {sw.hex.toUpperCase()} as gradient stop"
              onclick={(e) => {
                e.stopPropagation();
                handleAddStop?.(sw.hex);
              }}
              style="position: absolute; right: 3px; top: 3px; width: 15px; height: 15px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.45); background: rgba(15, 16, 22, 0.62); color: #ffffff; font-size: 11px; line-height: 1; display: flex; align-items: center; justify-content: center; cursor: pointer; padding: 0;"
            >
              +
            </button>
          {/if}
        </div>
      {/each}
    </div>

    {#if suggestions.palettes.length > 0 && handleSelectPalette}
      <div
        style="display: grid; grid-template-columns: repeat({Math.min(2, suggestions.palettes.length)}, 1fr); gap: 6px;"
      >
        {#each suggestions.palettes as pal, idx (pal.id)}
          {@const delay = visible && !reducedMotion ? 130 + idx * 20 : 0}
          <button
            type="button"
            aria-label="{pal.name} palette"
            onclick={() => handleSelectPalette?.(pal.colors)}
            style="height: 22px; border-radius: 8px; border: 1px solid rgba(255, 255, 255, 0.14); background: linear-gradient(90deg, {pal.colors.join(', ')}); cursor: pointer; padding: 0; overflow: hidden; position: relative; opacity: {visible ? 1 : 0}; transform: {reducedMotion ? 'none' : visible ? 'translateY(0) scale(1)' : 'translateY(6px) scale(0.95)'}; transition: {reducedMotion ? 'opacity 160ms linear' : visible ? `opacity 220ms ${EASE_OUT} ${delay}ms, transform 220ms ${EASE_OUT} ${delay}ms` : `opacity 140ms ${EASE_OUT} 0ms, transform 140ms ${EASE_OUT} 0ms`};"
          >
            <span
              style="position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-size: 9.5px; font-weight: 600; color: #ffffff; text-shadow: 0 1px 3px rgba(0, 0, 0, 0.7); background: linear-gradient(to bottom, rgba(0,0,0,0.08), rgba(0,0,0,0.28));"
            >
              {pal.name}
            </span>
          </button>
        {/each}
      </div>
    {/if}
  </div>
{/if}
