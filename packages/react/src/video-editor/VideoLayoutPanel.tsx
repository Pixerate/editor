import React, { useState } from 'react';
import {
  resolveVideoLayoutOptions,
  VIDEO_LAYOUT_ANCHOR_LABELS,
  VIDEO_LAYOUT_ANCHORS,
  VIDEO_LAYOUT_LIMITS,
  VIDEO_LAYOUT_SPLIT_DIRECTIONS,
  VIDEO_LAYOUT_TYPE_LABELS,
  VIDEO_LAYOUT_TYPES,
  videoLayoutDefaultBindings,
  videoLayoutQuickSpec,
  videoLayoutRangeAt,
  videoRemoveLayoutRangeEdit,
  videoSetLayoutRangeEdit,
  type VideoEditorController,
  type VideoLayoutAnchor,
  type VideoLayoutRangeSpec,
  type VideoLayoutType
} from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface VideoLayoutPanelProps {
  controller: VideoEditorController;
  className?: string;
}

const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';
const button = 'h-7 rounded border border-border bg-background px-2 text-xs font-medium hover:bg-muted disabled:opacity-50';
const fmt = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

/**
 * Screen and camera layouts over time (#556): quick presets (Screen only, Camera bubble, Split,
 * Camera full) switch the layout range under the playhead or add one there, and the range under
 * the playhead is edited in place (its tracks, bubble corner, size and shape, split direction and
 * ratio, transition) or removed. Each action is one undo step. Agents use
 * `set_video_layout_range`, `list_video_layouts` and `remove_video_layout_range`.
 */
export function VideoLayoutPanel({ controller, className = '' }: VideoLayoutPanelProps) {
  const { project, time, readOnly } = useVideoEditorState(controller);
  const [message, setMessage] = useState<string | null>(null);
  // Bindings for the next range added where none covers the playhead.
  const [draft, setDraft] = useState<{ screen?: string; camera?: string }>({});
  const range = videoLayoutRangeAt(project, time);
  const guess = videoLayoutDefaultBindings(project);
  const screen = range?.screen ?? draft.screen ?? guess.screen ?? '';
  const camera = range?.camera ?? draft.camera ?? guess.camera ?? '';
  const tracks = project.tracks.filter((t) => t.kind === 'video');
  const resolved = range ? resolveVideoLayoutOptions(project, range) : null;
  const ranges = [...(project.layouts ?? [])].sort((a, b) => a.start - b.start);
  const L = VIDEO_LAYOUT_LIMITS;

  const set = (spec: VideoLayoutRangeSpec, label: string) => {
    try {
      const { edit, range: next, created } = videoSetLayoutRangeEdit(project, spec);
      const r = controller.apply([edit], label);
      setMessage(r.ok ? (created ? `Added ${VIDEO_LAYOUT_TYPE_LABELS[next.type].toLowerCase()} from ${fmt(next.start)} to ${fmt(next.end)}.` : null) : r.error);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const quick = (type: VideoLayoutType) => set(videoLayoutQuickSpec(project, time, type, range ? {} : { screen: screen || undefined, camera: camera || undefined }), `Layout: ${VIDEO_LAYOUT_TYPE_LABELS[type]}`);
  const edit = (patch: Omit<VideoLayoutRangeSpec, 'id'>, label: string) => range && set({ id: range.id, ...patch }, label);
  const bind = (role: 'screen' | 'camera', id: string) => {
    if (range) edit({ [role]: id }, role === 'screen' ? 'Change layout screen' : 'Change layout camera');
    else setDraft({ ...draft, [role]: id });
  };
  const remove = () => {
    if (!range) return;
    try {
      const r = controller.apply([videoRemoveLayoutRangeEdit(project, range.id).edit], 'Remove layout range');
      setMessage(r.ok ? null : r.error);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const num = (raw: string, scale = 1) => (raw.trim() === '' ? null : Number(raw) / scale);
  const sec = (ms: number) => Math.round(ms) / 1000;

  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className}`} data-video-layouts="">
      <div className="grid grid-cols-2 gap-1" role="group" aria-label="Layout presets">
        {VIDEO_LAYOUT_TYPES.map((type) => (
          <button
            key={type}
            type="button"
            className={`${button} ${range?.type === type ? 'border-primary' : ''}`}
            aria-pressed={range?.type === type}
            disabled={readOnly || !screen || !camera}
            data-layout-preset={type}
            onClick={() => quick(type)}
          >
            {VIDEO_LAYOUT_TYPE_LABELS[type]}
          </button>
        ))}
      </div>
      <label className={row}>
        <span className="text-muted-foreground">Screen</span>
        <select className={field} aria-label="Layout screen track" disabled={readOnly} value={screen} onChange={(e) => bind('screen', e.target.value)}>
          {!screen && <option value="">None</option>}
          {tracks.map((t) => <option key={t.id} value={t.id}>{t.name ?? t.id}</option>)}
        </select>
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Camera</span>
        <select className={field} aria-label="Layout camera track" disabled={readOnly} value={camera} onChange={(e) => bind('camera', e.target.value)}>
          {!camera && <option value="">None</option>}
          {tracks.map((t) => <option key={t.id} value={t.id}>{t.name ?? t.id}</option>)}
        </select>
      </label>
      {range && resolved ? (
        <div className="flex flex-col gap-1.5" data-layout-range={range.id}>
          <p className="text-[11px] text-muted-foreground">
            {VIDEO_LAYOUT_TYPE_LABELS[range.type]} from {fmt(range.start)} to {fmt(range.end)}.
          </p>
          <label className={row}>
            <span className="text-muted-foreground">Start / end (s)</span>
            <span className="flex items-center gap-1">
              <input key={`s${range.start}`} className={`${field} w-full`} type="number" min="0" step="0.1" aria-label="Layout start" disabled={readOnly} defaultValue={sec(range.start)} onBlur={(e) => { const raw = num(e.target.value, 0.001); const v = raw === null ? null : Math.round(raw); if (v !== null && v !== range.start) edit({ start: v }, 'Move layout range'); }} />
              <input key={`e${range.end}`} className={`${field} w-full`} type="number" min="0" step="0.1" aria-label="Layout end" disabled={readOnly} defaultValue={sec(range.end)} onBlur={(e) => { const raw = num(e.target.value, 0.001); const v = raw === null ? null : Math.round(raw); if (v !== null && v !== range.end) edit({ end: v }, 'Move layout range'); }} />
            </span>
          </label>
          {range.type === 'camera-overlay' && (
            <>
              <label className={row}>
                <span className="text-muted-foreground">Corner</span>
                <select className={field} aria-label="Bubble position" disabled={readOnly} value={resolved.overlay.anchor} onChange={(e) => edit({ overlay: { anchor: e.target.value as VideoLayoutAnchor } }, 'Move camera bubble')}>
                  {VIDEO_LAYOUT_ANCHORS.map((a) => <option key={a} value={a}>{VIDEO_LAYOUT_ANCHOR_LABELS[a]}</option>)}
                </select>
              </label>
              <label className={row}>
                <span className="text-muted-foreground">Size (%)</span>
                <input key={`z${resolved.overlay.size}`} className={field} type="number" min={L.size.min * 100} max={L.size.max * 100} step="1" aria-label="Bubble size" disabled={readOnly} defaultValue={Math.round(resolved.overlay.size * 100)} onBlur={(e) => edit({ overlay: { size: num(e.target.value, 100) } }, 'Resize camera bubble')} />
              </label>
              <label className={row}>
                <span className="text-muted-foreground">Shape</span>
                <select className={field} aria-label="Bubble shape" disabled={readOnly} value={resolved.overlay.shape} onChange={(e) => edit({ overlay: { shape: e.target.value as 'circle' | 'rounded' } }, 'Change camera bubble shape')}>
                  <option value="circle">Circle</option>
                  <option value="rounded">Rounded rectangle</option>
                </select>
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" aria-label="Shrink while zoomed" disabled={readOnly} checked={resolved.overlay.shrinkWhenZoomed} onChange={(e) => edit({ overlay: { shrinkWhenZoomed: e.target.checked || null } }, 'Change camera bubble shrink')} />
                <span>Shrink while the screen is zoomed</span>
              </label>
            </>
          )}
          {range.type === 'split' && (
            <>
              <label className={row}>
                <span className="text-muted-foreground">Direction</span>
                <select className={field} aria-label="Split direction" disabled={readOnly} value={range.split?.direction ?? 'auto'} onChange={(e) => edit({ split: { direction: e.target.value as 'auto' | 'horizontal' | 'vertical' } }, 'Change split direction')}>
                  {VIDEO_LAYOUT_SPLIT_DIRECTIONS.map((d) => <option key={d} value={d}>{d === 'auto' ? 'Auto' : d === 'horizontal' ? 'Side by side' : 'Stacked'}</option>)}
                </select>
              </label>
              <label className={row}>
                <span className="text-muted-foreground">Screen share (%)</span>
                <input key={`r${resolved.split.ratio}`} className={field} type="number" min={L.ratio.min * 100} max={L.ratio.max * 100} step="5" aria-label="Split ratio" disabled={readOnly} defaultValue={Math.round(resolved.split.ratio * 100)} onBlur={(e) => edit({ split: { ratio: num(e.target.value, 100) } }, 'Change split ratio')} />
              </label>
              <label className="flex items-center gap-2">
                <input type="checkbox" aria-label="Camera first" disabled={readOnly} checked={resolved.split.flip} onChange={(e) => edit({ split: { flip: e.target.checked || null } }, 'Flip split')} />
                <span>Camera first</span>
              </label>
            </>
          )}
          <label className={row}>
            <span className="text-muted-foreground">Transition (ms)</span>
            <input
              key={`t${range.transition?.duration ?? ''}`}
              className={field}
              type="number"
              min="0"
              max={L.transition.max}
              step="50"
              aria-label="Layout transition"
              placeholder="Cut"
              disabled={readOnly}
              defaultValue={range.transition?.duration ?? ''}
              onBlur={(e) => {
                const v = num(e.target.value);
                if (v === (range.transition?.duration ?? null)) return;
                edit({ transition: v ? { ...range.transition, duration: v } : null }, 'Change layout transition');
              }}
            />
          </label>
          <button type="button" className={button} disabled={readOnly} data-remove-layout="" onClick={remove}>
            Remove this range
          </button>
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground">No layout at the playhead: the tracks show as placed. Pick a preset to add one here.</p>
      )}
      {ranges.length > 0 && (
        <ol className="flex flex-col gap-0.5" aria-label="Layout ranges">
          {ranges.map((r) => (
            <li key={r.id}>
              <button type="button" className={`w-full rounded px-1 text-left hover:bg-muted ${r.id === range?.id ? 'bg-muted' : ''}`} data-layout-item={r.id} onClick={() => controller.seek(r.start)}>
                {fmt(r.start)}–{fmt(r.end)} {VIDEO_LAYOUT_TYPE_LABELS[r.type]}
              </button>
            </li>
          ))}
        </ol>
      )}
      {message && <p className="text-[11px] text-muted-foreground" role="status">{message}</p>}
    </div>
  );
}
