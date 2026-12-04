import React, { useState } from 'react';
import { mergeVideoFrameStyle, VIDEO_ASPECT_PRESET_LABELS, VIDEO_ASPECT_PRESETS, VIDEO_FRAME_MAX_PADDING, videoFrameOutputSize, type VideoEditorController, type VideoFrameStyle } from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface VideoFrameStylePanelProps {
  controller: VideoEditorController;
  className?: string;
}

const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
type BackgroundKind = 'default' | 'color' | 'gradient' | 'image';

/**
 * The project's frame style (#555): the output aspect, padding round the picture, corner radius, a
 * soft shadow, an inset border and the background (colour, gradient or image). The tracks keep
 * their size; the style frames the result. Every change is one undo step.
 */
export function VideoFrameStylePanel({ controller, className = '' }: VideoFrameStylePanelProps) {
  const { project, readOnly } = useVideoEditorState(controller);
  const [message, setMessage] = useState<string | null>(null);
  const frame: VideoFrameStyle = project.frame ?? {};
  const output = videoFrameOutputSize(project);
  const change = (patch: Record<string, unknown>, label: string) => {
    try {
      const next = mergeVideoFrameStyle(project.frame, patch);
      const r = controller.apply({ op: 'set_settings', frame: next }, label);
      setMessage(r.ok ? null : r.error);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const bg = frame.background;
  const kind: BackgroundKind = bg === undefined ? 'default' : typeof bg === 'string' ? 'color' : bg.type;
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className}`} data-video-frame-style="">
      <div className="flex items-center justify-between">
        <span className="font-medium">Frame</span>
        <span className="tabular-nums text-muted-foreground" data-frame-output="">
          {output.width} × {output.height}
        </span>
      </div>
      <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
        <span className="text-muted-foreground">Aspect</span>
        <select className={field} aria-label="Frame aspect" disabled={readOnly} value={frame.aspect ?? ''} onChange={(e) => change({ aspect: e.target.value || null }, 'Change frame aspect')}>
          <option value="">Project size</option>
          {VIDEO_ASPECT_PRESETS.map((a) => (
            <option key={a} value={a}>
              {VIDEO_ASPECT_PRESET_LABELS[a]}
            </option>
          ))}
        </select>
      </label>
      <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
        <span className="text-muted-foreground">Padding</span>
        <input className={field} type="number" min={0} max={VIDEO_FRAME_MAX_PADDING} step={0.01} placeholder="0" aria-label="Frame padding" disabled={readOnly} defaultValue={frame.padding ?? ''} key={`p${frame.padding}`} onBlur={(e) => change({ padding: num(e.currentTarget.value) }, 'Change frame padding')} />
      </label>
      <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
        <span className="text-muted-foreground">Corners (px)</span>
        <input className={field} type="number" min={0} step={2} placeholder="0" aria-label="Frame corner radius" disabled={readOnly} defaultValue={frame.cornerRadius ?? ''} key={`r${frame.cornerRadius}`} onBlur={(e) => change({ cornerRadius: num(e.currentTarget.value) }, 'Change frame corners')} />
      </label>
      <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
        <span className="text-muted-foreground">Shadow</span>
        <span className="flex items-center gap-1">
          <input type="checkbox" aria-label="Frame shadow" disabled={readOnly} checked={!!frame.shadow} onChange={(e) => change({ shadow: e.target.checked ? {} : null }, e.target.checked ? 'Add frame shadow' : 'Remove frame shadow')} />
          {frame.shadow && (
            <input className={`${field} flex-1`} type="range" min={0} max={1} step={0.05} aria-label="Shadow intensity" disabled={readOnly} value={frame.shadow.intensity ?? 0.5} onChange={(e) => change({ shadow: { intensity: Number(e.target.value) } }, 'Change shadow')} />
          )}
        </span>
      </label>
      <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2">
        <span className="text-muted-foreground">Background</span>
        <select
          className={field}
          aria-label="Frame background"
          disabled={readOnly}
          value={kind}
          onChange={(e) => {
            const k = e.target.value as BackgroundKind;
            const next = k === 'default' ? null : k === 'color' ? '#1e293b' : k === 'gradient' ? { type: 'gradient', from: '#1e3a8a', to: '#9333ea' } : { type: 'image', src: (typeof bg === 'object' && bg.type === 'image' ? bg.src : '') || 'wallpaper.jpg', blur: 40 };
            change({ background: next }, 'Change frame background');
          }}
        >
          <option value="default">Project background</option>
          <option value="color">Colour</option>
          <option value="gradient">Gradient</option>
          <option value="image">Image</option>
        </select>
      </label>
      {kind === 'color' && (
        <input className={field} type="color" aria-label="Background colour" disabled={readOnly} value={String(bg)} onChange={(e) => change({ background: e.target.value }, 'Change frame background')} />
      )}
      {kind === 'gradient' && typeof bg === 'object' && bg.type === 'gradient' && (
        <span className="flex items-center gap-1">
          <input className={field} type="color" aria-label="Gradient start" disabled={readOnly} value={bg.from} onChange={(e) => change({ background: { ...bg, from: e.target.value } }, 'Change frame background')} />
          <input className={field} type="color" aria-label="Gradient end" disabled={readOnly} value={bg.to} onChange={(e) => change({ background: { ...bg, to: e.target.value } }, 'Change frame background')} />
        </span>
      )}
      {kind === 'image' && typeof bg === 'object' && bg.type === 'image' && (
        <input className={field} type="text" aria-label="Background image URL" disabled={readOnly} defaultValue={bg.src} key={bg.src} onBlur={(e) => e.currentTarget.value.trim() && change({ background: { ...bg, src: e.currentTarget.value.trim() } }, 'Change frame background')} />
      )}
      {project.frame && !readOnly && (
        <button type="button" className="self-start rounded border border-border px-2 py-0.5" onClick={() => change(Object.fromEntries(Object.keys(project.frame!).map((k) => [k, null])), 'Clear frame style')}>
          Clear frame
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
