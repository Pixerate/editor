import React, { useState } from 'react';
import { mergeVideoMotionBlur, VIDEO_MOTION_BLUR_DEFAULTS, VIDEO_MOTION_BLUR_LIMITS, videoMotionBlurExposure, videoMotionBlurSettings, type VideoEditorController } from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface VideoMotionBlurPanelProps {
  controller: VideoEditorController;
  className?: string;
}

const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';

/**
 * The project's motion blur (#560): an amount that smears moving pictures along the path their
 * transform takes while the shutter is open, the copies drawn along each streak and the shutter
 * angle. Still pictures stay sharp; clips set their own amount in the inspector. Every change is
 * one undo step.
 */
export function VideoMotionBlurPanel({ controller, className = '' }: VideoMotionBlurPanelProps) {
  const { project, readOnly } = useVideoEditorState(controller);
  const [message, setMessage] = useState<string | null>(null);
  const settings = videoMotionBlurSettings(project);
  const change = (patch: { amount?: number | null; samples?: number | null; shutterAngle?: number | null }, label: string) => {
    try {
      // Removing the amount turns motion blur off altogether.
      const next = patch.amount === null ? null : mergeVideoMotionBlur(project.motionBlur, patch);
      const r = controller.apply({ op: 'set_settings', motionBlur: next }, label);
      setMessage(r.ok ? null : r.error);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
  const on = !!project.motionBlur && project.motionBlur.amount > 0;
  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className}`} data-video-motion-blur="">
      <div className="flex items-center justify-between">
        <span className="font-medium">Motion blur</span>
        <span className="tabular-nums text-muted-foreground" data-motion-blur-exposure="">
          {on ? `${Math.round(videoMotionBlurExposure(project, settings.amount) * 10) / 10} ms shutter` : 'Off'}
        </span>
      </div>
      <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
        <span className="text-muted-foreground">Amount</span>
        <span className="flex items-center gap-1">
          <input className={`${field} flex-1`} type="range" min={0} max={1} step={0.05} aria-label="Motion blur amount" disabled={readOnly} value={settings.amount} onChange={(e) => change({ amount: Number(e.target.value) }, 'Change motion blur')} />
          <span className="w-8 text-right tabular-nums">{settings.amount.toFixed(2)}</span>
        </span>
      </label>
      <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
        <span className="text-muted-foreground">Samples</span>
        <input className={field} type="number" min={VIDEO_MOTION_BLUR_LIMITS.samples.min} max={VIDEO_MOTION_BLUR_LIMITS.samples.max} step={1} placeholder={String(VIDEO_MOTION_BLUR_DEFAULTS.samples)} aria-label="Motion blur samples" disabled={readOnly || !project.motionBlur} defaultValue={project.motionBlur?.samples ?? ''} key={`s${project.motionBlur?.samples}`} onBlur={(e) => change({ samples: num(e.currentTarget.value) }, 'Change motion blur samples')} />
      </label>
      <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
        <span className="text-muted-foreground">Shutter (°)</span>
        <input className={field} type="number" min={VIDEO_MOTION_BLUR_LIMITS.shutterAngle.min} max={VIDEO_MOTION_BLUR_LIMITS.shutterAngle.max} step={15} placeholder={String(VIDEO_MOTION_BLUR_DEFAULTS.shutterAngle)} aria-label="Motion blur shutter angle" disabled={readOnly || !project.motionBlur} defaultValue={project.motionBlur?.shutterAngle ?? ''} key={`a${project.motionBlur?.shutterAngle}`} onBlur={(e) => change({ shutterAngle: num(e.currentTarget.value) }, 'Change motion blur shutter')} />
      </label>
      {project.motionBlur && !readOnly && (
        <button type="button" className="self-start rounded border border-border px-2 py-0.5" onClick={() => change({ amount: null }, 'Turn off motion blur')}>
          Turn off
        </button>
      )}
      {message && (
        <p className="text-[11px] text-destructive" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
