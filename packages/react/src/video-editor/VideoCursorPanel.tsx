import React, { useState } from 'react';
import {
  findVideoClip,
  mergeVideoCursorStyle,
  resolveVideoCursorStyle,
  VIDEO_CURSOR_CLICK_EFFECT_LABELS,
  VIDEO_CURSOR_CLICK_EFFECTS,
  VIDEO_CURSOR_LIMITS,
  VIDEO_CURSOR_SMOOTHING_LABELS,
  VIDEO_CURSOR_SMOOTHINGS,
  VIDEO_CURSOR_SPRITE_LABELS,
  VIDEO_CURSOR_SPRITES,
  type VideoEditorController
} from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface VideoCursorPanelProps {
  controller: VideoEditorController;
  /** The media clip playing a screen recording with pointer events. */
  clip: string;
  className?: string;
}

const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';

/**
 * A screen recording clip's drawn cursor (#558): a cursor drawn from the asset's pointer events,
 * smoothed (clicks stay exactly where they happened), sized, with a sprite, click effects, idle
 * hiding, loop-back, shake removal and tilt. The recorded cursor stays in the video. Every change
 * is one undo step. Agents use `set_video_cursor_style` and `preview_video_cursor_path`.
 */
export function VideoCursorPanel({ controller, clip, className = '' }: VideoCursorPanelProps) {
  const { project, readOnly } = useVideoEditorState(controller);
  const [message, setMessage] = useState<string | null>(null);
  const found = findVideoClip(project, clip)?.clip;
  const current = found?.type === 'media' ? found.cursor : undefined;
  const style = resolveVideoCursorStyle(current);
  const apply = (edit: Parameters<VideoEditorController['apply']>[0], label: string) => {
    const r = controller.apply(edit, label);
    setMessage(r.ok ? null : r.error);
  };
  const change = (patch: Record<string, unknown>, label: string) => {
    try {
      apply({ op: 'update_clip', clip, set: { cursor: mergeVideoCursorStyle(current, patch) } }, label);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const num = (raw: string) => (raw.trim() === '' || Number(raw) === 0 ? null : Number(raw));
  const L = VIDEO_CURSOR_LIMITS;
  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className}`} data-video-cursor="">
      <label className="flex items-center gap-2">
        <input
          type="checkbox"
          aria-label="Draw cursor"
          disabled={readOnly}
          checked={!!current}
          onChange={(e) => (e.target.checked ? apply({ op: 'update_clip', clip, set: { cursor: {} } }, 'Add cursor') : apply({ op: 'update_clip', clip, remove: ['cursor'] }, 'Remove cursor'))}
        />
        <span className="font-medium">Draw cursor from pointer events</span>
      </label>
      {current && (
        <>
          <label className={row}>
            <span className="text-muted-foreground">Smoothing</span>
            <select className={field} aria-label="Cursor smoothing" disabled={readOnly} value={style.smoothing} onChange={(e) => change({ smoothing: e.target.value }, 'Change cursor smoothing')}>
              {VIDEO_CURSOR_SMOOTHINGS.map((s) => (
                <option key={s} value={s}>
                  {VIDEO_CURSOR_SMOOTHING_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className={row}>
            <span className="text-muted-foreground">Size</span>
            <input className={field} type="number" min={L.size.min} max={L.size.max} step={0.25} aria-label="Cursor size" disabled={readOnly} defaultValue={style.size} key={`s${style.size}`} onBlur={(e) => change({ size: e.currentTarget.value.trim() === '' ? null : Number(e.currentTarget.value) }, 'Change cursor size')} />
          </label>
          <label className={row}>
            <span className="text-muted-foreground">Cursor</span>
            <select className={field} aria-label="Cursor sprite" disabled={readOnly} value={style.sprite} onChange={(e) => change({ sprite: e.target.value }, 'Change cursor')}>
              {VIDEO_CURSOR_SPRITES.map((s) => (
                <option key={s} value={s}>
                  {VIDEO_CURSOR_SPRITE_LABELS[s]}
                </option>
              ))}
            </select>
          </label>
          <label className={row}>
            <span className="text-muted-foreground">Clicks</span>
            <span className="flex items-center gap-1">
              <select className={`${field} flex-1`} aria-label="Click effect" disabled={readOnly} value={style.click.effect} onChange={(e) => change({ click: { effect: e.target.value } }, 'Change click effect')}>
                {VIDEO_CURSOR_CLICK_EFFECTS.map((s) => (
                  <option key={s} value={s}>
                    {VIDEO_CURSOR_CLICK_EFFECT_LABELS[s]}
                  </option>
                ))}
              </select>
              {style.click.effect !== 'none' && /^#[0-9a-f]{6}$/i.test(style.click.color) && (
                <input className={field} type="color" aria-label="Click colour" disabled={readOnly} value={style.click.color} onChange={(e) => change({ click: { effect: style.click.effect, color: e.target.value } }, 'Change click colour')} />
              )}
            </span>
          </label>
          <label className={row}>
            <span className="text-muted-foreground">Hide idle (ms)</span>
            <input className={field} type="number" min={0} max={L.idleHideMs.max} step={250} placeholder="Never" aria-label="Hide when idle" disabled={readOnly} defaultValue={style.idleHideMs || ''} key={`i${style.idleHideMs}`} onBlur={(e) => change({ idleHideMs: num(e.currentTarget.value) }, 'Change cursor idle hiding')} />
          </label>
          <label className={row}>
            <span className="text-muted-foreground">Loop back (ms)</span>
            <input className={field} type="number" min={0} max={L.loopMs.max} step={100} placeholder="Off" aria-label="Loop back" disabled={readOnly} defaultValue={style.loopMs || ''} key={`l${style.loopMs}`} onBlur={(e) => change({ loopMs: num(e.currentTarget.value) }, 'Change cursor loop-back')} />
          </label>
          <label className={row}>
            <span className="text-muted-foreground">Shake (px)</span>
            <input className={field} type="number" min={0} max={L.shake.max} step={1} placeholder="Off" aria-label="Shake removal" disabled={readOnly} defaultValue={style.shake || ''} key={`k${style.shake}`} onBlur={(e) => change({ shake: num(e.currentTarget.value) }, 'Change cursor shake removal')} />
          </label>
          <label className={row}>
            <span className="text-muted-foreground">Tilt (°)</span>
            <input className={field} type="number" min={0} max={L.tilt.max} step={1} placeholder="Off" aria-label="Cursor tilt" disabled={readOnly} defaultValue={style.tilt || ''} key={`t${style.tilt}`} onBlur={(e) => change({ tilt: num(e.currentTarget.value) }, 'Change cursor tilt')} />
          </label>
          <p className="text-[11px] text-muted-foreground">The recorded cursor stays in the video; clicks land exactly where they happened.</p>
        </>
      )}
      {message && (
        <p className="text-[11px] text-destructive" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
