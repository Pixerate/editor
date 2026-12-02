import React from 'react';
import { SURFACE_GROUPINGS, SURFACE_LIBRARY, readPath, surfaceSliders, type PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { ErrorLine, PaintSlider, useAttempt } from './shared';

export interface SurfacePanelProps {
  controller: PaintEditorController;
  className?: string;
}

/**
 * What the painting is on (#966): the surface catalog by group, ordinary to strange (groups with no
 * surfaces yet are skipped), the current surface, and sliders for what it sets (UV light, ageing,
 * symmetry). Choosing a surface or releasing a slider is one undo step.
 */
export const SurfacePanel: React.FC<SurfacePanelProps> = ({ controller, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  const surface = state.document.surface;
  const current = controller.getSurface().surface;
  return (
    <div className={`flex flex-col gap-1.5 ${className ?? ''}`} data-testid="surface-panel">
      <span className="font-medium text-slate-300">Surface</span>
      {SURFACE_GROUPINGS.map((g) => {
        const list = SURFACE_LIBRARY.filter((s) => g.families.includes(s.family));
        if (!list.length) return null;
        return (
          <div key={g.id}>
            <div className="mb-0.5 text-[10px] uppercase tracking-wide text-slate-500">{g.label}</div>
            <div className="flex flex-wrap gap-1" role="listbox" aria-label={`${g.label} surfaces`}>
              {list.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="option"
                  aria-selected={current.id === s.id}
                  title={s.description}
                  className={`rounded px-1.5 py-0.5 text-[11px] ${current.id === s.id ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-200 hover:bg-slate-700'}`}
                  onClick={() => attempt(() => controller.setSurface({ id: s.id }))}
                >
                  {s.name}
                </button>
              ))}
            </div>
          </div>
        );
      })}
      <div className="text-slate-300" data-testid="surface-name">{current.name}</div>
      {surface
        ? surfaceSliders(surface).map((c) => (
            <PaintSlider key={c.path} control={c} value={readPath(surface.settings, c.path)} onCommit={(v) => attempt(() => controller.setSurfaceValue(c.path, v))} />
          ))
        : null}
      <ErrorLine error={error} />
    </div>
  );
};
