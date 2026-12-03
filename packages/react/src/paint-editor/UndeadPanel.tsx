import React, { useEffect, useState } from 'react';
import type { PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { ErrorLine, button, panel, useAttempt } from './shared';

export interface UndeadPanelProps {
  controller: PaintEditorController;
  /** Run the undead clock in real time while the panel is shown (default true). */
  live?: boolean;
  className?: string;
}

/**
 * Undead panel (#834): pick the undead brush, run the undead clock (live, or a second at a time),
 * list the undead strokes (resting, or rising after they were erased or covered) and seal them.
 */
export const UndeadPanel: React.FC<UndeadPanelProps> = ({ controller, live = true, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  const [playing, setPlaying] = useState(live);
  useEffect(() => {
    if (!playing) return;
    const player = controller.playUndead();
    return () => player.stop();
  }, [controller, playing]);
  const undead = state.document.undead;
  const entries = undead?.entries ?? [];
  const clock = undead?.clock ?? 0;
  const rising = entries.some((e) => e.at !== null);
  return (
    <div className={`${panel} ${className ?? ''}`} data-testid="undead-panel">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-300">Undead ({entries.length})</span>
        <div className="flex gap-1">
          <button type="button" className={button} onClick={() => attempt(() => controller.setBrush({ id: 'grave-ink' }))}>
            Undead brush
          </button>
          <button type="button" className={button} aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className={button} disabled={!rising} onClick={() => attempt(() => controller.advanceUndead(1))}>
            +1 s
          </button>
          {entries.length > 0 && (
            <button type="button" className={button} onClick={() => attempt(() => controller.sealUndead())}>
              Seal all
            </button>
          )}
        </div>
      </div>
      {!entries.length && <p className="text-[11px] text-slate-500">Paint with an undead brush, then erase or cover it: it seeps back, fainter each time, until it is sealed.</p>}
      {entries.map((e) => (
        <div key={e.id} className="flex items-center justify-between text-[11px]" data-undead={e.id}>
          <span className="font-mono text-slate-300">
            {e.id} · {e.strokeId} {e.at === null ? 'resting' : `rises in ${Math.max(0, e.at - clock).toFixed(1)} s`}
          </span>
          <button type="button" aria-label={`Seal ${e.id}`} className="px-1 text-slate-400 hover:text-white" onClick={() => attempt(() => controller.sealUndead({ ids: [e.id] }))}>
            ⊘
          </button>
        </div>
      ))}
      <ErrorLine error={error} />
    </div>
  );
};
