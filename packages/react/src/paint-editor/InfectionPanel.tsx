import React, { useEffect, useState } from 'react';
import type { PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { ErrorLine, button, panel, useAttempt } from './shared';

export interface InfectionPanelProps {
  controller: PaintEditorController;
  /** Run the infection clock in real time while the panel is shown (default true). */
  live?: boolean;
  className?: string;
}

/**
 * Infection panel (#831): pick the infection brush, run the infection clock (live, or a second at
 * a time), list the outbreaks (how far each front has gone and how much paint it has turned) and
 * cure them.
 */
export const InfectionPanel: React.FC<InfectionPanelProps> = ({ controller, live = true, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  const [playing, setPlaying] = useState(live);
  useEffect(() => {
    if (!playing) return;
    const player = controller.playInfection();
    return () => player.stop();
  }, [controller, playing]);
  void state.document.infection;
  const { infections } = controller.listInfections();
  const spreading = infections.some((e) => e.state === 'spreading');
  return (
    <div className={`${panel} ${className ?? ''}`} data-testid="infection-panel">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-300">Infection ({infections.length})</span>
        <div className="flex gap-1">
          <button type="button" className={button} onClick={() => attempt(() => controller.setBrush({ id: 'contagion' }))}>
            Infection brush
          </button>
          <button type="button" className={button} aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className={button} disabled={!spreading} onClick={() => attempt(() => controller.advanceInfection(1))}>
            +1 s
          </button>
          {infections.length > 0 && (
            <button type="button" className={button} onClick={() => attempt(() => controller.cureInfection())}>
              Cure all
            </button>
          )}
        </div>
      </div>
      {!infections.length && <p className="text-[11px] text-slate-500">Paint with an infection brush across other paint: as time passes it spreads through the paint it touches and turns it its colour. Bare canvas stops it.</p>}
      {infections.map((e) => (
        <div key={e.id} className="flex items-center justify-between text-[11px]" data-infection={e.id}>
          <span className="font-mono text-slate-300">
            <span className="mr-1 inline-block h-2 w-2 rounded-full align-middle" style={{ background: e.colour }} />
            {e.id} · {e.strokeId} {e.state === 'spent' ? 'spent' : `${Math.round(e.reached)} / ${e.reach} px`} · {e.infected} px
          </span>
          <button type="button" aria-label={`Cure ${e.id}`} className="px-1 text-slate-400 hover:text-white" onClick={() => attempt(() => controller.cureInfection({ ids: [e.id] }))}>
            ✚
          </button>
        </div>
      ))}
      <ErrorLine error={error} />
    </div>
  );
};
