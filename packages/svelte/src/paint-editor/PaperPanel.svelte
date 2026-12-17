<script lang="ts">
  import { DEFAULT_BACKLIGHT_COLOR, LIGHT_SLIDERS, PAPER_FAMILIES, PAPER_LIBRARY, PAPER_SLIDERS, patchPath, readPath, renderPaper, type PaintEditorController } from '@pixerate/editor/paint-editor';
  import PaintSlider from './PaintSlider.svelte';
  import PixelCanvas from './PixelCanvas.svelte';
  import TimeMachinePanel from './TimeMachinePanel.svelte';
  import CulturePanel from './CulturePanel.svelte';
  import SurfacePanel from './SurfacePanel.svelte';
  import { attempt, button, paintEditorState, panel } from './paintEditorRune.svelte.js';

  interface Props {
    controller: PaintEditorController;
    class?: string;
  }
  let { controller, class: className = '' }: Props = $props();
  const editor = paintEditorState(() => controller);
  const paper = $derived(editor.current.document.paper);
  const canvas = $derived(editor.current.document.canvas);
  let error = $state<string | null>(null);
  const run = (fn: () => unknown) => attempt(fn, (m) => (error = m));
  const SWATCH = { x: 0, y: 0, width: 64, height: 40 };
  const lighting = $derived.by(() => {
    void editor.current;
    return controller.getLighting();
  });
  const pointLight = $derived(lighting.point ?? null);
  // A drag moves the light at most once a frame (pointer events can come several times a frame, and
  // each move relights the canvas); the press itself moves it at once.
  let pendingPoint: { x: number; y: number } | null = null;
  let pointFrame: number | null = null;
  const applyPoint = (p: { x: number; y: number }) => {
    const cur = controller.getLighting().point;
    if (cur && cur.x === p.x && cur.y === p.y) return;
    run(() => controller.setPointLight(p));
  };
  $effect(() => () => {
    if (pointFrame !== null) cancelAnimationFrame(pointFrame);
  });
  const movePointPad = (e: PointerEvent & { currentTarget: HTMLDivElement }, now = false) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return;
    const x = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * canvas.width);
    const y = Math.round(Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * canvas.height);
    if (now || typeof requestAnimationFrame !== 'function') {
      pendingPoint = null;
      applyPoint({ x, y });
      return;
    }
    pendingPoint = { x, y };
    pointFrame ??= requestAnimationFrame(() => {
      pointFrame = null;
      const p = pendingPoint;
      pendingPoint = null;
      if (p) applyPoint(p);
    });
  };
  const previews = new Map(PAPER_LIBRARY.map((p) => [p.preset, { ...SWATCH, data: renderPaper({ ...p, shading: Math.max(0.8, p.shading) }, SWATCH) }]));
</script>

<!-- The paper library by family and the current paper's settings (each change one undo step), and the light for thick paint. The UV blacklight, heat, magnets and view tilt are in SpecialtyPanel. -->
<div class={`${panel} ${className}`} data-testid="paper-panel">
  <SurfacePanel {controller} />
  {#each PAPER_FAMILIES as family (family)}
    <div>
      <div class="mb-0.5 text-[10px] uppercase tracking-wide text-slate-500">{family}</div>
      <div class="flex flex-wrap gap-1" role="listbox" aria-label={`${family} papers`}>
        {#each PAPER_LIBRARY.filter((p) => p.family === family) as p (p.preset)}
          <button
            type="button"
            role="option"
            aria-selected={paper.preset === p.preset}
            title={p.name}
            class={`rounded p-0.5 ${paper.preset === p.preset ? 'ring-2 ring-indigo-500' : 'ring-1 ring-slate-700 hover:ring-slate-500'}`}
            onclick={() => run(() => controller.setPaper({ preset: p.preset }))}
          >
            <PixelCanvas pixels={previews.get(p.preset) ?? null} label={p.name} style="width: 48px; height: 30px" />
          </button>
        {/each}
      </div>
    </div>
  {/each}
  <div class="text-slate-300">{paper.name}</div>
  <label class="flex items-center justify-between">
    <span class="text-slate-400">Colour</span>
    <input type="color" aria-label="Paper colour" value={paper.color} onchange={(e) => run(() => controller.setPaper({ color: e.currentTarget.value }))} class="h-6 w-10 rounded bg-transparent" />
  </label>
  {#each PAPER_SLIDERS as c (c.path)}
    <PaintSlider control={c} value={readPath(paper, c.path)} oncommit={(v) => run(() => controller.setPaper(patchPath(paper as never, c.path, v) as never))} />
  {/each}
  <label class="flex items-center justify-between">
    <span class="text-slate-400">Backlight colour</span>
    <input type="color" aria-label="Backlight colour" value={paper.backlightColor ?? DEFAULT_BACKLIGHT_COLOR} onchange={(e) => run(() => controller.setPaper({ backlightColor: e.currentTarget.value }))} class="h-6 w-10 rounded bg-transparent" />
  </label>
  <label class="flex items-center gap-2">
    <input type="checkbox" checked={paper.tiling === 'mirror'} onchange={(e) => run(() => controller.setPaper({ tiling: e.currentTarget.checked ? 'mirror' : 'repeat' }))} /> Mirror tiling
  </label>
  <button type="button" class={`self-start ${button}`} onclick={() => run(() => controller.setPaper({ seed: paper.seed + 1 }))}>New sheet</button>
  <div class="flex flex-col gap-1.5" data-testid="light-panel">
    <span class="font-medium text-slate-300">Light (thick paint, iridescence, metallic paper)</span>
    {#each LIGHT_SLIDERS as c (c.path)}
      <PaintSlider control={c} value={readPath(lighting, c.path) ?? 0} onchange={(v) => run(() => controller.setLighting({ [c.path]: v }))} />
    {/each}
    <label class="flex items-center gap-2 pt-1">
      <input
        type="checkbox"
        checked={Boolean(pointLight)}
        onchange={(e) => run(() => (e.currentTarget.checked ? controller.setPointLight({ x: Math.round(canvas.width / 2), y: Math.round(canvas.height / 2) }) : controller.clearPointLight()))}
      />
      Movable point light
    </label>
    {#if pointLight}
      <div class="flex flex-col gap-1.5 rounded bg-slate-900/60 p-2">
        <div
          data-testid="point-light-pad"
          role="slider"
          aria-label="Point light position"
          aria-valuenow={Math.round(pointLight.x)}
          aria-valuetext={`${Math.round(pointLight.x)}, ${Math.round(pointLight.y)}`}
          tabindex="0"
          class="relative h-24 w-full cursor-crosshair touch-none rounded border border-slate-700 bg-slate-950"
          onpointerdown={(e) => {
            e.currentTarget.setPointerCapture?.(e.pointerId);
            movePointPad(e, true);
          }}
          onpointermove={(e) => {
            if (e.buttons & 1) movePointPad(e);
          }}
        >
          <div
            class="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white"
            style={`left: ${Math.max(0, Math.min(100, (pointLight.x / Math.max(1, canvas.width)) * 100))}%; top: ${Math.max(0, Math.min(100, (pointLight.y / Math.max(1, canvas.height)) * 100))}%; background-color: ${pointLight.color};`}
          ></div>
        </div>
        <label class="flex items-center justify-between">
          <span class="text-slate-400">Point colour</span>
          <input
            type="color"
            aria-label="Point light colour"
            value={pointLight.color}
            onchange={(e) => run(() => controller.setPointLight({ color: e.currentTarget.value }))}
            class="h-6 w-10 rounded bg-transparent"
          />
        </label>
        <PaintSlider control={{ path: 'point.z', label: 'Point height', min: 12, max: 1000, step: 2 }} value={pointLight.z} onchange={(v) => run(() => controller.setPointLight({ z: v }))} />
        <PaintSlider control={{ path: 'point.intensity', label: 'Point intensity', min: 0, max: 4, step: 0.05 }} value={pointLight.intensity} onchange={(v) => run(() => controller.setPointLight({ intensity: v }))} />
        <PaintSlider control={{ path: 'point.radius', label: 'Point radius', min: 16, max: 1024, step: 8 }} value={pointLight.radius} onchange={(v) => run(() => controller.setPointLight({ radius: v }))} />
      </div>
    {/if}
    <button type="button" class={`self-start ${button}`} onclick={() => run(() => controller.flattenRelief())}>Flatten relief</button>
  </div>
  <TimeMachinePanel {controller} />
  <CulturePanel {controller} />
  {#if error}<p role="alert" class="text-[11px] text-rose-400">{error}</p>{/if}
</div>
