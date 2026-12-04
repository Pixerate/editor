import React, { useState } from 'react';
import { solveColourshift, type PaintEditorController } from '@pixerate/editor/paint-editor';
import { usePaintEditorState } from './usePaintEditor';
import { ErrorLine, button, panel, useAttempt } from './shared';

export interface ColourshiftPanelProps {
  controller: PaintEditorController;
  className?: string;
}

/**
 * Colourshift panel (#862): pick the colour a thin-film paint shows face-on and at a grazing angle,
 * see the colours the solved film really shows, and paint with it over a dark base (`solve_colourshift`).
 */
export const ColourshiftPanel: React.FC<ColourshiftPanelProps> = ({ controller, className }) => {
  const state = usePaintEditorState(controller);
  const [error, attempt] = useAttempt();
  const [face, setFace] = useState('#db2777');
  const [grazing, setGrazing] = useState('#16a34a');
  const [base, setBase] = useState('#111111');
  const s = solveColourshift(face, grazing, base);
  const apply = () =>
    attempt(() => {
      if (!state.brush.iridescence) controller.setBrush({ id: 'chameleon-magenta-green' });
      controller.setBrush({ iridescence: { ...s.iridescence, pressureToThickness: 0 } });
      controller.setColor(base);
    });
  const swatch = (c: string, label: string) => <span aria-label={label} className="inline-block h-3 w-3 rounded-sm border border-slate-600 align-middle" style={{ background: c }} />;
  return (
    <div className={`${panel} ${className ?? ''}`} data-testid="colourshift-panel">
      <span className="font-medium text-slate-300">Colourshift</span>
      <p className="text-[11px] text-slate-500">Choose the colour face-on and at a grazing angle; the film that comes closest is solved for you. Tilt the view to see it shift.</p>
      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-300">
        <label className="flex items-center gap-1">Face <input type="color" aria-label="Face-on colour" value={face} onChange={(e) => setFace(e.target.value)} /></label>
        <label className="flex items-center gap-1">Grazing <input type="color" aria-label="Grazing colour" value={grazing} onChange={(e) => setGrazing(e.target.value)} /></label>
        <label className="flex items-center gap-1">Base <input type="color" aria-label="Base colour" value={base} onChange={(e) => setBase(e.target.value)} /></label>
      </div>
      <p className="text-[11px] text-slate-400" data-colourshift-film>
        Shows {swatch(s.face.shows, 'Face-on colour shown')} → {swatch(s.grazing.shows, 'Grazing colour shown')} · {s.iridescence.thickness} nm, ior {s.iridescence.ior}
        {s.close ? '' : ' · not reachable, closest shown'}
      </p>
      <button type="button" className={button} onClick={apply}>
        Paint this colourshift
      </button>
      <ErrorLine error={error} />
    </div>
  );
};
