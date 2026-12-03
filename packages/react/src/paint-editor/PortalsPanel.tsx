import React from 'react';
import { MAX_PORTALS, type PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { ErrorLine, button, panel, useAttempt } from './shared';

export interface PortalsPanelProps {
  controller: PaintEditorController;
  className?: string;
}

/**
 * Portals panel (#1011): pick the portal brush, list the portals on the canvas (centre and angle),
 * remove one or clear them all. A stroke that crosses into one portal also paints out of the others.
 */
export const PortalsPanel: React.FC<PortalsPanelProps> = ({ controller, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  const portals = state.document.portals ?? [];
  return (
    <div className={`${panel} ${className ?? ''}`} data-testid="portals-panel">
      <div className="flex items-center justify-between">
        <span className="font-medium text-slate-300">
          Portals ({portals.length}/{MAX_PORTALS})
        </span>
        <div className="flex gap-1">
          <button type="button" className={button} disabled={portals.length >= MAX_PORTALS} onClick={() => attempt(() => controller.setBrush({ id: 'portal-paint' }))}>
            Portal brush
          </button>
          {portals.length > 0 && (
            <button type="button" className={button} onClick={() => attempt(() => controller.clearPortals())}>
              Clear portals
            </button>
          )}
        </div>
      </div>
      {portals.length < 2 && <p className="text-[11px] text-slate-500">Paint two or more portals; a stroke into one comes out of all the others.</p>}
      {portals.map((p) => (
        <div key={p.id} className="flex items-center justify-between text-[11px]" data-portal={p.id}>
          <span className="font-mono text-slate-300">
            {p.id} ({Math.round(p.center.x)}, {Math.round(p.center.y)}) · {Math.round(p.angle)}°
          </span>
          <button type="button" aria-label={`Remove portal ${p.id}`} className="px-1 text-slate-400 hover:text-white" onClick={() => attempt(() => controller.removePortals([p.id]))}>
            ×
          </button>
        </div>
      ))}
      <ErrorLine error={error} />
    </div>
  );
};
