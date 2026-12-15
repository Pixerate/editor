import React from 'react';
import type { PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { ErrorLine, button, panel, useAttempt } from './shared';

export interface ShyPanelProps {
  controller: PaintEditorController;
  className?: string;
}

/**
 * Shy panel (#839): pick the shy brush, list the shy strokes (how far the most moved part of each
 * sits from where it was laid) and calm them so later strokes no longer move them.
 */
export const ShyPanel: React.FC<ShyPanelProps> = ({ controller, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  // listShy gives each stroke's furthest moved part (shy paint bends locally); `state` re-renders it.
  const entries = state.document.shy ? controller.listShy().shy : [];
  return (
    <div className={`${panel} ${className ?? ''}`} data-testid="shy-panel">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-300">Shy ({entries.length})</span>
        <div className="flex gap-1">
          <button type="button" className={button} onClick={() => attempt(() => controller.setBrush({ id: 'wallflower' }))}>
            Shy brush
          </button>
          {entries.length > 0 && (
            <button type="button" className={button} onClick={() => attempt(() => controller.calmShy())}>
              Calm all
            </button>
          )}
        </div>
      </div>
      {!entries.length && <p className="text-[11px] text-slate-500">Paint with a shy brush, then paint near it: it moves away from the new stroke.</p>}
      {entries.map((e) => (
        <div key={e.id} className="flex items-center justify-between text-[11px]" data-shy={e.id}>
          <span className="font-mono text-slate-300">
            {e.id} · {e.strokeId} {e.offset.x || e.offset.y ? `moved up to ${e.offset.x}, ${e.offset.y} px` : 'at home'} · {e.retreats}×
          </span>
          <button type="button" aria-label={`Calm ${e.id}`} className="px-1 text-slate-400 hover:text-white" onClick={() => attempt(() => controller.calmShy({ ids: [e.id] }))}>
            ⊘
          </button>
        </div>
      ))}
      <ErrorLine error={error} />
    </div>
  );
};
