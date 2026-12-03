import React, { useEffect, useState } from 'react';
import type { PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { ErrorLine, button, panel, useAttempt } from './shared';

export interface EchoesPanelProps {
  controller: PaintEditorController;
  /** Run the echo clock in real time while the panel is shown (default true). */
  live?: boolean;
  className?: string;
}

/**
 * Echoes panel (#838): pick the echo brush, run the echo clock (live, or a second at a time), list
 * the echoes waiting and silence them. A stroke with an echo brush repeats itself, fainter and
 * drifting, as simulated time passes.
 */
export const EchoesPanel: React.FC<EchoesPanelProps> = ({ controller, live = true, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  const [playing, setPlaying] = useState(live);
  useEffect(() => {
    if (!playing) return;
    const player = controller.playEchoes();
    return () => player.stop();
  }, [controller, playing]);
  const echoes = state.document.echoes;
  const pending = echoes?.pending ?? [];
  const clock = echoes?.clock ?? 0;
  return (
    <div className={`${panel} ${className ?? ''}`} data-testid="echoes-panel">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-300">
          Echoes ({pending.length}) · {clock.toFixed(1)} s
        </span>
        <div className="flex gap-1">
          <button type="button" className={button} onClick={() => attempt(() => controller.setBrush({ id: 'echo-ink' }))}>
            Echo brush
          </button>
          <button type="button" className={button} aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className={button} disabled={!pending.length} onClick={() => attempt(() => controller.advanceEchoes(1))}>
            +1 s
          </button>
          {pending.length > 0 && (
            <button type="button" className={button} onClick={() => attempt(() => controller.silenceEchoes())}>
              Silence
            </button>
          )}
        </div>
      </div>
      {!pending.length && <p className="text-[11px] text-slate-500">Paint with an echo brush; its stroke repeats, fainter and drifting, as time passes.</p>}
      {pending.slice(0, 8).map((e) => (
        <div key={e.id} className="flex items-center justify-between text-[11px]" data-echo={e.id}>
          <span className="font-mono text-slate-300">
            {e.id} · {e.strokeId} #{e.n} in {Math.max(0, e.at - clock).toFixed(1)} s
          </span>
          <button type="button" aria-label={`Silence the echoes of ${e.strokeId}`} className="px-1 text-slate-400 hover:text-white" onClick={() => attempt(() => controller.silenceEchoes({ strokeId: e.strokeId }))}>
            ×
          </button>
        </div>
      ))}
      <ErrorLine error={error} />
    </div>
  );
};
