import React, { useState } from 'react';
import {
  findVideoAutoZooms,
  formatVideoSeconds,
  planVideoAutoZooms,
  VIDEO_AUTO_ZOOM_DEFAULTS,
  VIDEO_AUTO_ZOOM_MAX,
  VIDEO_AUTO_ZOOM_MIN,
  type VideoAutoZoom,
  type VideoAutoZoomOverride,
  type VideoEditorController,
} from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface VideoAutoZoomPanelProps {
  controller: VideoEditorController;
  /** The clip to zoom (default: the one selected clip). */
  clip?: string;
  className?: string;
}

const field = 'h-6 w-16 min-w-0 rounded border border-border bg-background px-1 text-xs disabled:opacity-50';
const btn = 'rounded border border-border px-2 py-0.5 text-xs disabled:opacity-40';

/**
 * Automatic zooms from a screen recording's clicks (#553): a row of parameters (zoom, lead-in,
 * hold, merge gap, follow), "Plan zooms" to list the proposed zooms, then per zoom a toggle, its
 * own level and a manual target point, and "Apply" to key them on the clip as one undo step.
 */
export function VideoAutoZoomPanel({ controller, clip, className = '' }: VideoAutoZoomPanelProps) {
  const { project, selection, readOnly } = useVideoEditorState(controller);
  const clipId = clip ?? (selection.length === 1 ? selection[0] : undefined);
  const [zoom, setZoom] = useState<number>(VIDEO_AUTO_ZOOM_DEFAULTS.zoom);
  const [leadInMs, setLeadIn] = useState<number>(VIDEO_AUTO_ZOOM_DEFAULTS.leadInMs);
  const [holdMs, setHold] = useState<number>(VIDEO_AUTO_ZOOM_DEFAULTS.holdMs);
  const [mergeGapMs, setMergeGap] = useState<number>(VIDEO_AUTO_ZOOM_DEFAULTS.mergeGapMs);
  const [follow, setFollow] = useState(false);
  const [zooms, setZooms] = useState<{ clip: string; list: VideoAutoZoom[]; skipped: number } | null>(null);
  const [overrides, setOverrides] = useState<Record<string, VideoAutoZoomOverride>>({});
  const [message, setMessage] = useState<string | null>(null);
  const options = { zoom, leadInMs, holdMs, mergeGapMs, follow };
  const shown = zooms && zooms.clip === clipId ? zooms : null;

  const plan = () => {
    if (!clipId) return;
    try {
      const r = findVideoAutoZooms(project, clipId, options);
      setZooms({ clip: clipId, list: r.zooms, skipped: r.skipped.length });
      setOverrides({});
      setMessage(r.zooms.length ? null : r.skipped.length ? 'Every click is too close to the clip\'s end to zoom on.' : 'The clip plays no clicks.');
    } catch (e) {
      setZooms(null);
      setMessage((e as Error).message);
    }
  };
  const override = (id: string, patch: Partial<VideoAutoZoomOverride>) => setOverrides((o) => ({ ...o, [id]: { ...o[id], ...patch, id } }));
  const apply = () => {
    if (!clipId) return;
    const r = planVideoAutoZooms(project, clipId, { ...options, overrides: Object.values(overrides) });
    if (!r.ok) return setMessage(r.error);
    const proposed = controller.proposePlan(r.input);
    if (!proposed.ok) return setMessage(proposed.error);
    const applied = controller.applyPlan(proposed.plan.id);
    if (!applied.ok) return setMessage(applied.error);
    setZooms(null);
    setOverrides({});
    setMessage(null);
  };
  const num = (raw: string, fallback: number) => (raw.trim() === '' || !Number.isFinite(Number(raw)) ? fallback : Number(raw));

  if (!clipId)
    return (
      <p className={`text-xs text-muted-foreground ${className}`} data-video-auto-zoom="">
        Select a screen recording clip to zoom on its clicks.
      </p>
    );
  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className}`} data-video-auto-zoom="">
      <div className="flex flex-wrap items-center gap-1.5" data-auto-zoom-params="">
        <label className="flex items-center gap-1">
          <span className="text-muted-foreground">Zoom</span>
          <input className={field} type="number" min={VIDEO_AUTO_ZOOM_MIN} max={VIDEO_AUTO_ZOOM_MAX} step={0.25} aria-label="Zoom level" disabled={readOnly} value={zoom} onChange={(e) => setZoom(num(e.target.value, VIDEO_AUTO_ZOOM_DEFAULTS.zoom))} />
        </label>
        <label className="flex items-center gap-1">
          <span className="text-muted-foreground">Lead-in (ms)</span>
          <input className={field} type="number" min={0} step={50} aria-label="Lead-in" disabled={readOnly} value={leadInMs} onChange={(e) => setLeadIn(num(e.target.value, VIDEO_AUTO_ZOOM_DEFAULTS.leadInMs))} />
        </label>
        <label className="flex items-center gap-1">
          <span className="text-muted-foreground">Hold (ms)</span>
          <input className={field} type="number" min={0} step={100} aria-label="Hold" disabled={readOnly} value={holdMs} onChange={(e) => setHold(num(e.target.value, VIDEO_AUTO_ZOOM_DEFAULTS.holdMs))} />
        </label>
        <label className="flex items-center gap-1">
          <span className="text-muted-foreground">Merge gap (ms)</span>
          <input className={field} type="number" min={0} step={100} aria-label="Merge gap" disabled={readOnly} value={mergeGapMs} onChange={(e) => setMergeGap(num(e.target.value, VIDEO_AUTO_ZOOM_DEFAULTS.mergeGapMs))} />
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" aria-label="Follow the pointer" disabled={readOnly} checked={follow} onChange={(e) => setFollow(e.target.checked)} />
          <span className="text-muted-foreground">Follow pointer</span>
        </label>
        <button type="button" className={btn} disabled={readOnly} onClick={plan} data-plan-zooms="">
          Plan zooms
        </button>
      </div>
      {shown && shown.list.length > 0 && (
        <>
          <ul className="flex flex-col gap-1" aria-label="Proposed zooms">
            {shown.list.map((z) => {
              const o = overrides[z.id];
              const on = o?.enabled !== false;
              return (
                <li key={z.id} className={`flex flex-wrap items-center gap-1.5 rounded border border-border px-1.5 py-1 ${on ? '' : 'opacity-50'}`} data-zoom={z.id}>
                  <input type="checkbox" aria-label={`Use ${z.id}`} checked={on} disabled={readOnly} onChange={(e) => override(z.id, { enabled: e.target.checked })} />
                  <span className="font-medium">{z.id}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {formatVideoSeconds(z.start)}–{formatVideoSeconds(z.end)} · {z.clicks.length} click{z.clicks.length > 1 ? 's' : ''}
                  </span>
                  <input className={field} type="number" min={VIDEO_AUTO_ZOOM_MIN} max={VIDEO_AUTO_ZOOM_MAX} step={0.25} aria-label={`${z.id} level`} disabled={readOnly || !on} value={o?.zoom ?? z.zoom} onChange={(e) => override(z.id, { zoom: num(e.target.value, z.zoom) })} />
                  <span className="text-muted-foreground">at</span>
                  <input className={field} type="number" aria-label={`${z.id} target x`} placeholder={String(Math.round(z.target.x))} disabled={readOnly || !on} value={o?.target?.x ?? ''} onChange={(e) => override(z.id, { target: e.target.value.trim() === '' ? undefined : { x: num(e.target.value, z.target.x), y: o?.target?.y ?? z.target.y } })} />
                  <input className={field} type="number" aria-label={`${z.id} target y`} placeholder={String(Math.round(z.target.y))} disabled={readOnly || !on} value={o?.target?.y ?? ''} onChange={(e) => override(z.id, { target: e.target.value.trim() === '' ? undefined : { x: o?.target?.x ?? z.target.x, y: num(e.target.value, z.target.y) } })} />
                </li>
              );
            })}
          </ul>
          {shown.skipped > 0 && <p className="text-[11px] text-muted-foreground">{shown.skipped} click{shown.skipped > 1 ? 's' : ''} near the clip's end skipped.</p>}
          <button type="button" className={`${btn} self-start`} disabled={readOnly} onClick={apply} data-apply-zooms="">
            Apply zooms
          </button>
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
