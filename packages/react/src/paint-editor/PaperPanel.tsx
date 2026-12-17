import React, { useEffect, useMemo, useRef } from 'react';
import { DEFAULT_BACKLIGHT_COLOR, LIGHT_SLIDERS, PAPER_FAMILIES, PAPER_LIBRARY, PAPER_SLIDERS, patchPath, readPath, renderPaper, type PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { TimeMachinePanel } from './TimeMachinePanel';
import { CulturePanel } from './CulturePanel';
import { SurfacePanel } from './SurfacePanel';
import { CommitColorInput, ErrorLine, PaintSlider, PixelCanvas, panel, useAttempt } from './shared';

export interface PaperPanelProps {
  controller: PaintEditorController;
  className?: string;
}

const SWATCH = { x: 0, y: 0, width: 64, height: 40 };

/**
 * The paper library by family (each a generated grain preview) and the current paper's colour,
 * grain depth, scale, shading and contrast, the wet-media properties, metallic sheen and backlight
 * with its colour (each change one undo step; sliders commit on release); then the light for thick paint and metallic
 * paper (not an undo step) and Flatten relief for the active layer. The UV blacklight, heat, magnets
 * and view tilt for specialty paint are in `SpecialtyPanel`.
 */
export const PaperPanel: React.FC<PaperPanelProps> = ({ controller, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  const paper = state.document.paper;
  const canvas = state.document.canvas;
  const lighting = controller.getLighting();
  const pointLight = lighting.point ?? null;
  const previews = useMemo(() => new Map(PAPER_LIBRARY.map((p) => [p.preset, { ...SWATCH, data: renderPaper({ ...p, shading: Math.max(0.8, p.shading) }, SWATCH) }])), []);
  // A drag moves the light at most once a frame (pointer events can come several times a frame, and
  // each move relights the canvas); the press itself moves it at once.
  const pendingPoint = useRef<{ x: number; y: number } | null>(null);
  const pointFrame = useRef<number | null>(null);
  const applyPoint = (p: { x: number; y: number }) => {
    const cur = controller.getLighting().point;
    if (cur && cur.x === p.x && cur.y === p.y) return;
    attempt(() => controller.setPointLight(p));
  };
  useEffect(() => () => {
    if (pointFrame.current !== null) cancelAnimationFrame(pointFrame.current);
  }, []);
  const movePointPad = (e: React.PointerEvent<HTMLDivElement>, now = false) => {
    const r = e.currentTarget.getBoundingClientRect();
    if (!(r.width > 0 && r.height > 0)) return;
    const x = Math.round(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * canvas.width);
    const y = Math.round(Math.max(0, Math.min(1, (e.clientY - r.top) / r.height)) * canvas.height);
    if (now || typeof requestAnimationFrame !== 'function') {
      pendingPoint.current = null;
      applyPoint({ x, y });
      return;
    }
    pendingPoint.current = { x, y };
    pointFrame.current ??= requestAnimationFrame(() => {
      pointFrame.current = null;
      const p = pendingPoint.current;
      pendingPoint.current = null;
      if (p) applyPoint(p);
    });
  };

  return (
    <div className={`${panel} ${className ?? ''}`} data-testid="paper-panel">
      <SurfacePanel controller={controller} />
      {PAPER_FAMILIES.map((family) => (
        <div key={family}>
          <div className="mb-0.5 text-[10px] uppercase tracking-wide text-slate-500">{family}</div>
          <div className="flex flex-wrap gap-1" role="listbox" aria-label={`${family} papers`}>
            {PAPER_LIBRARY.filter((p) => p.family === family).map((p) => (
              <button
                key={p.preset}
                type="button"
                role="option"
                aria-selected={paper.preset === p.preset}
                title={p.name}
                className={`rounded p-0.5 ${paper.preset === p.preset ? 'ring-2 ring-indigo-500' : 'ring-1 ring-slate-700 hover:ring-slate-500'}`}
                onClick={() => attempt(() => controller.setPaper({ preset: p.preset }))}
              >
                <PixelCanvas pixels={previews.get(p.preset) ?? null} label={p.name} style={{ width: 48, height: 30 }} />
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="text-slate-300">{paper.name}</div>
      <label className="flex items-center justify-between">
        <span className="text-slate-400">Colour</span>
        <CommitColorInput label="Paper colour" value={paper.color} onCommit={(v) => attempt(() => controller.setPaper({ color: v }))} className="h-6 w-10 rounded bg-transparent" />
      </label>
      {PAPER_SLIDERS.map((c) => (
        <PaintSlider key={c.path} control={c} value={readPath(paper, c.path)} onCommit={(v) => attempt(() => controller.setPaper(patchPath(paper as never, c.path, v) as never))} />
      ))}
      <label className="flex items-center justify-between">
        <span className="text-slate-400">Backlight colour</span>
        <CommitColorInput label="Backlight colour" value={paper.backlightColor ?? DEFAULT_BACKLIGHT_COLOR} onCommit={(v) => attempt(() => controller.setPaper({ backlightColor: v }))} className="h-6 w-10 rounded bg-transparent" />
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={paper.tiling === 'mirror'} onChange={(e) => attempt(() => controller.setPaper({ tiling: e.target.checked ? 'mirror' : 'repeat' }))} /> Mirror tiling
      </label>
      <button type="button" className="self-start px-2 py-1 rounded text-[11px] bg-slate-800 text-slate-200 hover:bg-slate-700" onClick={() => attempt(() => controller.setPaper({ seed: paper.seed + 1 }))}>
        New sheet
      </button>
      <div className="flex flex-col gap-1.5" data-testid="light-panel">
        <span className="font-medium text-slate-300">Light (thick paint, iridescence, metallic paper)</span>
        {LIGHT_SLIDERS.map((c) => (
          <PaintSlider key={c.path} control={c} value={readPath(lighting, c.path) ?? 0} onChange={(v) => attempt(() => controller.setLighting({ [c.path]: v }))} />
        ))}
        <label className="flex items-center gap-2 pt-1">
          <input
            type="checkbox"
            checked={Boolean(pointLight)}
            onChange={(e) => attempt(() => (e.target.checked ? controller.setPointLight({ x: Math.round(canvas.width / 2), y: Math.round(canvas.height / 2) }) : controller.clearPointLight()))}
          />
          Movable point light
        </label>
        {pointLight ? (
          <div className="flex flex-col gap-1.5 rounded bg-slate-900/60 p-2">
            <div
              data-testid="point-light-pad"
              role="slider"
              aria-label="Point light position"
              aria-valuetext={`${Math.round(pointLight.x)}, ${Math.round(pointLight.y)}`}
              tabIndex={0}
              className="relative h-24 w-full cursor-crosshair touch-none rounded border border-slate-700 bg-slate-950"
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture?.(e.pointerId);
                movePointPad(e, true);
              }}
              onPointerMove={(e) => {
                if (e.buttons & 1) movePointPad(e);
              }}
            >
              <div
                className="pointer-events-none absolute h-3 w-3 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-white"
                style={{
                  left: `${Math.max(0, Math.min(100, (pointLight.x / Math.max(1, canvas.width)) * 100))}%`,
                  top: `${Math.max(0, Math.min(100, (pointLight.y / Math.max(1, canvas.height)) * 100))}%`,
                  backgroundColor: pointLight.color,
                }}
              />
            </div>
            <label className="flex items-center justify-between">
              <span className="text-slate-400">Point colour</span>
              <input
                type="color"
                aria-label="Point light colour"
                value={pointLight.color}
                onChange={(e) => attempt(() => controller.setPointLight({ color: e.currentTarget.value }))}
                className="h-6 w-10 rounded bg-transparent"
              />
            </label>
            <PaintSlider control={{ path: 'point.z', label: 'Point height', min: 12, max: 1000, step: 2 }} value={pointLight.z} onChange={(v) => attempt(() => controller.setPointLight({ z: v }))} />
            <PaintSlider control={{ path: 'point.intensity', label: 'Point intensity', min: 0, max: 4, step: 0.05 }} value={pointLight.intensity} onChange={(v) => attempt(() => controller.setPointLight({ intensity: v }))} />
            <PaintSlider control={{ path: 'point.radius', label: 'Point radius', min: 16, max: 1024, step: 8 }} value={pointLight.radius} onChange={(v) => attempt(() => controller.setPointLight({ radius: v }))} />
          </div>
        ) : null}
        <button type="button" className="self-start px-2 py-1 rounded text-[11px] bg-slate-800 text-slate-200 hover:bg-slate-700" onClick={() => attempt(() => controller.flattenRelief())}>
          Flatten relief
        </button>
      </div>
      <TimeMachinePanel controller={controller} />
      <CulturePanel controller={controller} />
      <ErrorLine error={error} />
    </div>
  );
};
