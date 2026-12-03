import React from 'react';
import type { PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { ErrorLine, button, panel, useAttempt } from './shared';

export interface GravityPanelProps {
  controller: PaintEditorController;
  className?: string;
}

/**
 * Gravity panel (#840): pick a gravity brush, list the wells strokes laid, flip a well between
 * attract and repel, and remove (cure) wells. Wells pull wet paint on their layer as wet time runs.
 */
export const GravityPanel: React.FC<GravityPanelProps> = ({ controller, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  const wells = state.document.gravityWells ?? [];
  return (
    <div className={`${panel} ${className ?? ''}`} data-testid="gravity-panel">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-300">Gravity wells ({wells.length})</span>
        <div className="flex gap-1">
          <button type="button" className={button} onClick={() => attempt(() => controller.setBrush({ id: 'gravity-well' }))}>
            Well
          </button>
          <button type="button" className={button} onClick={() => attempt(() => controller.setBrush({ id: 'antigravity-well' }))}>
            Antigravity
          </button>
          {wells.length > 0 && (
            <button type="button" className={button} onClick={() => attempt(() => controller.removeGravityWells(wells.map((w) => w.id)))}>
              Clear
            </button>
          )}
        </div>
      </div>
      {!wells.length && <p className="text-[11px] text-slate-500">Draw a well, then paint wet paint near it: the water flows toward it (or away, with antigravity).</p>}
      {wells.map((w) => (
        <div key={w.id} className="flex items-center justify-between text-[11px]" data-well={w.id}>
          <span className="font-mono text-slate-300">
            {w.id} · {w.sign} · mass {w.mass.toFixed(2)} · {Math.round(w.reach)} px
          </span>
          <span className="flex gap-1">
            <button type="button" aria-label={`Make ${w.id} ${w.sign === 'repel' ? 'attract' : 'repel'}`} className="px-1 text-slate-400 hover:text-white" onClick={() => attempt(() => controller.updateGravityWell(w.id, { sign: w.sign === 'repel' ? 'attract' : 'repel' }))}>
              ⇅
            </button>
            <button type="button" aria-label={`Remove ${w.id}`} className="px-1 text-slate-400 hover:text-white" onClick={() => attempt(() => controller.removeGravityWells([w.id]))}>
              ×
            </button>
          </span>
        </div>
      ))}
      <ErrorLine error={error} />
    </div>
  );
};
