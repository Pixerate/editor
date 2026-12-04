import React, { useEffect, useState } from 'react';
import type { PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { ErrorLine, button, panel, useAttempt } from './shared';

export interface ElasticPanelProps {
  controller: PaintEditorController;
  /** Run the elastic clock in real time while the panel is shown (default true). */
  live?: boolean;
  className?: string;
}

/** Picks an elastic brush, adding a stroke layer to paint it on when the active layer is not one. */
export function selectElasticBrush(controller: PaintEditorController, id = 'rubber-band'): void {
  const active = controller.document.activeLayerId;
  if (!active || !controller.isLiveStrokeLayer(active)) controller.addLayer({ type: 'strokes', name: 'Elastic' });
  controller.setBrush({ id });
}

/** Plucks an elastic stroke at the middle of its free points, 20 px up, and lets go. */
export function pluckElasticMiddle(controller: PaintEditorController, id: string): void {
  const e = controller.listElastic().elastic.find((x) => x.id === id);
  if (!e) return;
  const free = e.path.filter((_, i) => !((e.pins !== 'none' && i === 0) || (e.pins === 'ends' && i === e.path.length - 1)));
  const p = free[Math.floor(free.length / 2)];
  if (p) controller.pluckElastic({ id, x: p.x, y: p.y, dx: 0, dy: -20 });
}

/**
 * Elastic panel (#832): pick an elastic brush (on a stroke layer), run the elastic clock (live, or
 * a second at a time), list the springy strokes, pluck them and cure them.
 */
export const ElasticPanel: React.FC<ElasticPanelProps> = ({ controller, live = true, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  const [playing, setPlaying] = useState(live);
  useEffect(() => {
    if (!playing) return;
    const player = controller.playElastic();
    return () => player.stop();
  }, [controller, playing]);
  void state.document.elastic;
  const { elastic } = controller.listElastic();
  const moving = elastic.some((e) => e.state === 'moving');
  return (
    <div className={`${panel} ${className ?? ''}`} data-testid="elastic-panel">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-300">Elastic ({elastic.length})</span>
        <div className="flex gap-1">
          <button type="button" className={button} onClick={() => attempt(() => selectElasticBrush(controller))}>
            Elastic brush
          </button>
          <button type="button" className={button} aria-pressed={playing} onClick={() => setPlaying((p) => !p)}>
            {playing ? 'Pause' : 'Play'}
          </button>
          <button type="button" className={button} disabled={!moving} onClick={() => attempt(() => controller.advanceElastic(1))}>
            +1 s
          </button>
          {elastic.length > 0 && (
            <button type="button" className={button} onClick={() => attempt(() => controller.cureElastic())}>
              Cure all
            </button>
          )}
        </div>
      </div>
      {!elastic.length && <p className="text-[11px] text-slate-500">Paint with an elastic brush on a stroke layer: the stroke stays springy, pulling straight between its ends. Pluck it to make it ring; cure it to keep its shape.</p>}
      {elastic.map((e) => (
        <div key={e.id} className="flex items-center justify-between text-[11px]" data-elastic={e.id}>
          <span className="font-mono text-slate-300">
            {e.id} · {e.strokeId} {e.state} · tension {e.tension}
          </span>
          <span className="flex gap-1">
            <button type="button" aria-label={`Pluck ${e.id}`} className="px-1 text-slate-400 hover:text-white" onClick={() => attempt(() => pluckElasticMiddle(controller, e.id))}>
              ↟
            </button>
            <button type="button" aria-label={`Cure ${e.id}`} className="px-1 text-slate-400 hover:text-white" onClick={() => attempt(() => controller.cureElastic({ ids: [e.id] }))}>
              ✓
            </button>
          </span>
        </div>
      ))}
      <ErrorLine error={error} />
    </div>
  );
};
