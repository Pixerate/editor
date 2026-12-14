<script lang="ts">
  import {
    PaintCanvasPresenter,
    PaintGesture,
    documentToScreen,
    screenToDocument,
    drawWaterOverlay,
    fitZoom,
    visibleDocumentRect,
    VIEW_MARGIN,
    startDeviceTilt,
    startWetClock,
    startCultureCatchUp,
    guideOverlay,
    handlePaintShortcut,
    viewCssTransform,
    type PaintEditorController,
    type FillRegionOptions,
    type PaintPresence,
    type PaintProposals,
    type PaintAgentStrokes,
    type PaintAgentStrokesState,
    type PaintTool,
    paintAgentStrokePoints,
  } from '@pixerate/editor/paint-editor';
  import { untrack } from 'svelte';
  import { paintEditorState } from './paintEditorRune.svelte.js';
  import PaintPresenceLayer from './PaintPresenceLayer.svelte';
  import PaintProposalGhosts from './PaintProposalGhosts.svelte';
  import ReferencePanel from './ReferencePanel.svelte';

  interface Props {
    controller: PaintEditorController;
    /** The active tool (default brush). */
    tool?: PaintTool;
    /** Options for the Fill tool (`tool === 'fill'`). */
    fillOptions?: Omit<FillRegionOptions, 'x' | 'y' | 'points'>;
    /** Draw the symmetry axes and perspective lines (default true). */
    showGuides?: boolean;
    /** Fit the canvas in the viewport on mount (default true). */
    fitOnMount?: boolean;
    /** Called with a refusal (hidden or locked layer). */
    onerror?: (message: string | null) => void;
    /** Agent cursors to draw over the canvas (see `PaintDirector` and `createPaintDirector`). */
    presence?: PaintPresence;
    /**
     * Ids of `presence` actors whose cursor the canvas leaves out, because the host draws its own
     * figure for them at their position (read it from `presence`). Their strokes still play.
     */
    hiddenPresenceActors?: readonly string[];
    /** Paint an agent suggests, drawn over the canvas as ghosts (see `createPaintProposalState`). */
    proposals?: PaintProposals;
    /** Strokes an agent is painting live alongside the user's, drawn as soft lines (see `createPaintAgentStrokes`). */
    agentStrokes?: PaintAgentStrokes;
    /** Follow device orientation (gyroscope tilt on iPhone and iPad) for thin-film iridescence view tilt. */
    deviceTilt?: boolean;
    class?: string;
  }
  let { controller, tool = 'brush', fillOptions, showGuides = true, fitOnMount = true, onerror, presence, hiddenPresenceActors, proposals, agentStrokes, deviceTilt = false, class: className = '' }: Props = $props();
  let agentLines = $state.raw<PaintAgentStrokesState>({ strokes: [] });
  $effect(() => {
    const store = agentStrokes;
    if (!store) {
      agentLines = { strokes: [] };
      return;
    }
    agentLines = store.getState();
    return store.subscribe((next) => {
      agentLines = next;
    });
  });

  const editor = paintEditorState(() => controller);
  const snap = $derived(editor.current);
  let viewport = $state<HTMLDivElement | null>(null);
  let canvas = $state<HTMLCanvasElement | null>(null);
  let water = $state<HTMLCanvasElement | null>(null);
  let size = $state({ width: 800, height: 600 });
  let predicted = $state<Array<{ x: number; y: number }>>([]);
  let strokeDrag = $state<{ id: string; dx: number; dy: number } | null>(null);
  let magnetDrag: { id: string; moved: boolean } | null = null;
  const presenter = $derived(new PaintCanvasPresenter(controller));
  const gesture = $derived(
    new PaintGesture(controller, () => {
      const r = viewport?.getBoundingClientRect();
      return { left: r?.left ?? 0, top: r?.top ?? 0, width: r?.width || size.width, height: r?.height || size.height };
    })
  );
  $effect(() => {
    gesture.tool = tool;
    if (fillOptions) gesture.fillOptions = fillOptions;
  });
  const doc = $derived(snap.document.canvas);

  $effect(() => {
    const el = viewport;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      if (!el.clientWidth || !el.clientHeight) return;
      measured = true;
      size = { width: el.clientWidth, height: el.clientHeight };
    });
    ro.observe(el);
    return () => ro.disconnect();
  });

  // Fit once per canvas size, after the viewport has been measured (or at once where it cannot be).
  let fitted: string | null = null;
  let measured = $state(false);
  $effect(() => {
    const key = `${doc.width}x${doc.height}`;
    const s = size;
    if (!fitOnMount || fitted === key) return;
    if (typeof ResizeObserver !== 'undefined' && !measured) return;
    fitted = key;
    untrack(() => controller.setView({ zoom: fitZoom(doc, s), pan: { x: 0, y: 0 } }));
  });

  // Upload changed tiles whenever the state changes: once the viewport is measured, only the ones in view (#515).
  $effect(() => {
    const st = snap;
    const s = size;
    const ctx = canvas?.getContext('2d');
    untrack(() => {
      const visible = measured ? visibleDocumentRect(st.view, st.document.canvas, s, VIEW_MARGIN) : undefined;
      if (ctx && typeof ctx.createImageData === 'function') presenter.render(ctx as never, visible);
      else controller.takeDirty();
    });
  });

  // Wet paint flows with the display.
  $effect(() => {
    const c = controller;
    return untrack(() => startWetClock(c));
  });

  // Device orientation shifts viewTilt when opted in.
  $effect(() => {
    const c = controller;
    const on = deviceTilt;
    return on ? untrack(() => startDeviceTilt(c)) : undefined;
  });

  // The water overlay.
  $effect(() => {
    void snap;
    const ctx = water?.getContext('2d');
    untrack(() => {
      if (ctx && typeof ctx.createImageData === 'function') drawWaterOverlay(controller, ctx as never);
    });
  });

  // Live effect paint and biopaint cultures play while the canvas is mounted (idle when nothing is live or paused).
  $effect(() => {
    const c = controller;
    // Biopaint grown while closed catches up on mount and whenever another document is opened.
    const stopCatchUp = untrack(() => startCultureCatchUp(c));
    const player = untrack(() => c.playEffects());
    const cultures = untrack(() => c.playCultures());
    return () => {
      stopCatchUp();
      player.stop();
      cultures.stop();
    };
  });

  // Wheel needs a non-passive listener to prevent page scroll (see GOTCHAS).
  $effect(() => {
    const el = viewport;
    if (!el) return;
    const g = gesture;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      g.wheel(e);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  });

  const transform = $derived(viewCssTransform(snap.view, doc, size));
  const lines = $derived.by(() => {
    void snap;
    return showGuides ? guideOverlay(controller, strokeDrag) : [];
  });
</script>

<!-- The canvas is a painting surface (role application): it takes pointer and key input. -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div
  bind:this={viewport}
  tabindex="0"
  role="application"
  aria-label="Paint canvas"
  data-testid="paint-canvas"
  class={`relative overflow-hidden bg-slate-950 outline-none touch-none select-none ${className}`}
  style={`cursor: ${tool === 'pan' ? 'grab' : tool === 'eyedropper' ? 'copy' : tool === 'stroke' ? 'default' : 'crosshair'}`}
  onpointerdown={(e) => {
    viewport?.focus();
    if (gesture.down(e)) (e.target as Element).setPointerCapture?.(e.pointerId);
    onerror?.(gesture.error);
  }}
  onpointermove={(e) => {
    gesture.move(e);
    if (gesture.predicted.length || predicted.length) predicted = gesture.predicted.map((p) => ({ x: p.x, y: p.y }));
    if (gesture.strokeDrag || strokeDrag) strokeDrag = gesture.strokeDrag;
  }}
  onpointerup={(e) => {
    gesture.up(e);
    predicted = [];
    strokeDrag = null;
    onerror?.(gesture.error);
  }}
  onpointercancel={() => {
    gesture.cancel();
    predicted = [];
    strokeDrag = null;
  }}
  onkeydown={(e) => {
    if (handlePaintShortcut(controller, gesture, e)) e.preventDefault();
  }}
>
  <canvas
    bind:this={canvas}
    width={doc.width}
    height={doc.height}
    class="absolute left-0 top-0 shadow-2xl"
    style={`transform: ${transform}; transform-origin: 0 0; image-rendering: ${snap.view.zoom > 2 ? 'pixelated' : 'auto'}`}
  ></canvas>
  {#if snap.wet.overlay}
    <canvas
      bind:this={water}
      width={doc.width}
      height={doc.height}
      data-testid="paint-water-overlay"
      class="absolute left-0 top-0 pointer-events-none opacity-60"
      style={`transform: ${transform}; transform-origin: 0 0`}
    ></canvas>
  {/if}
  <svg class="absolute left-0 top-0 pointer-events-none overflow-visible" width={doc.width} height={doc.height} style={`transform: ${transform}; transform-origin: 0 0`} aria-hidden="true">
    {#each lines as l, i (i)}
      <line
        x1={l.from.x}
        y1={l.from.y}
        x2={l.to.x}
        y2={l.to.y}
        stroke={l.kind === 'symmetry' ? '#22d3ee' : l.kind === 'stencil' ? '#fbbf24' : l.kind === 'stroke' || l.kind === 'sticker' ? '#818cf8' : l.kind === 'vortex' || l.kind === 'vortex-reach' ? '#38bdf8' : l.kind === 'ripple' || l.kind === 'ripple-reach' ? '#06b6d4' : l.kind === 'portal' || l.kind === 'portal-angle' ? '#a855f7' : '#f472b6'}
        stroke-opacity={l.kind === 'vortex' || l.kind === 'ripple' || l.kind === 'portal-angle' ? 0.9 : l.kind === 'portal' ? 0.85 : l.kind === 'symmetry' || l.kind === 'stencil' || l.kind === 'stroke' || l.kind === 'sticker' ? 0.8 : l.kind === 'vortex-reach' || l.kind === 'ripple-reach' ? 0.45 : 0.35}
        stroke-width={(l.kind === 'vortex' || l.kind === 'ripple' || l.kind === 'portal' || l.kind === 'portal-angle' ? 1.5 : 1) / snap.view.zoom}
        stroke-dasharray={l.kind === 'symmetry' ? `${6 / snap.view.zoom} ${4 / snap.view.zoom}` : l.kind === 'vortex-reach' || l.kind === 'ripple-reach' ? `${4 / snap.view.zoom} ${4 / snap.view.zoom}` : undefined}
      />
    {/each}
    {#each agentLines.strokes as s (s.id)}
      <polyline data-agent-stroke={s.id} points={paintAgentStrokePoints(s)} fill="none" stroke={s.color} stroke-opacity={s.opacity ?? 0.6} stroke-width={s.size} stroke-linecap="round" stroke-linejoin="round" />
    {/each}
    {#if predicted.length > 0}
      <polyline points={predicted.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke={snap.color} stroke-opacity="0.5" stroke-width={Math.max(1, snap.brush.tip.size / 2)} stroke-linecap="round" />
    {/if}
  </svg>
  {#each snap.guides.references.filter((r) => r.visible) as r (r.id)}
    <ReferencePanel {controller} reference={r} />
  {/each}
  {#if showGuides}
    {#each snap.document.magnets ?? [] as m (m.id)}
      {@const p = documentToScreen(snap.view, doc, size, m.x, m.y)}
      <button
        type="button"
        aria-label={`Magnet ${m.id}`}
        data-testid={`paint-magnet-${m.id}`}
        data-magnet={m.id}
        title={`Magnet ${m.id} (${Math.round(m.x)}, ${Math.round(m.y)})`}
        class="absolute -translate-x-1/2 -translate-y-1/2 flex h-5 w-5 items-center justify-center rounded-full border border-indigo-300 bg-slate-900/90 text-[9px] font-bold text-indigo-200 shadow cursor-move"
        style={`left: ${p.x}px; top: ${p.y}px`}
        onpointerdown={(e) => {
          e.stopPropagation();
          magnetDrag = { id: m.id, moved: false };
          (e.target as Element).setPointerCapture?.(e.pointerId);
        }}
        onpointermove={(e) => {
          if (!magnetDrag || magnetDrag.id !== m.id) return;
          e.stopPropagation();
          const r = viewport?.getBoundingClientRect();
          const box = { width: r?.width || size.width, height: r?.height || size.height };
          const pt = screenToDocument(snap.view, doc, box, e.clientX - (r?.left ?? 0), e.clientY - (r?.top ?? 0));
          controller.updateMagnet(m.id, { x: Math.round(pt.x * 100) / 100, y: Math.round(pt.y * 100) / 100 }, !magnetDrag.moved);
          magnetDrag.moved = true;
        }}
        onpointerup={(e) => {
          e.stopPropagation();
          magnetDrag = null;
        }}
        onpointercancel={() => {
          magnetDrag = null;
        }}
      >
        {m.strength >= 0 ? 'N' : 'S'}
      </button>
    {/each}
  {/if}
  {#if proposals}<PaintProposalGhosts {proposals} {transform} zoom={snap.view.zoom} />{/if}
  {#if presence}<PaintPresenceLayer {presence} hidden={hiddenPresenceActors} view={snap.view} canvas={doc} viewport={size} />{/if}
  <div class="absolute bottom-1 right-2 text-[10px] text-slate-500 pointer-events-none" data-testid="paint-view-status">
    {Math.round(snap.view.zoom * 100)}% · {Math.round(snap.view.rotation)}°{snap.view.mirror ? ' · mirrored' : ''}
  </div>
</div>
