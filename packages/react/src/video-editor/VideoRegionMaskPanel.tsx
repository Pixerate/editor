import React, { useState } from 'react';
import {
  findVideoClip,
  formatVideoSeconds,
  resolveVideoRegionMask,
  VIDEO_REGION_KIND_LABELS,
  VIDEO_REGION_LIMITS,
  VIDEO_REGION_MASK_KINDS,
  VIDEO_REGION_MASK_STYLES,
  VIDEO_REGION_STYLE_LABELS,
  videoAddRegionMaskEdit,
  videoRegionTimelineRange,
  videoRemoveRegionMaskEdit,
  videoUpdateRegionMaskEdit,
  type VideoEdit,
  type VideoEditorController,
  type VideoRegionMaskKind,
  type VideoRegionMaskPatch
} from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface VideoRegionMaskPanelProps {
  controller: VideoEditorController;
  /** The media clip whose picture the regions cover. */
  clip: string;
  className?: string;
}

const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
const button = 'h-6 rounded border border-border bg-background px-2 text-xs hover:bg-muted disabled:opacity-50';
/** How long a region added at the playhead lasts (ms), cut at the clip's end. */
const ADD_LENGTH = 3000;

/**
 * Region masks on a media clip (#561): add a sensitive region (blurred or pixelated inside) or a
 * highlight (everything outside dimmed) at the playhead, list them with their times, and edit
 * kind, bounds (the recording's pixels) and strength, or remove them. Each change is one undo
 * step. Agents use `add_video_region_mask`, `update_video_region_mask` and `remove_video_region_mask`.
 */
export function VideoRegionMaskPanel({ controller, clip, className = '' }: VideoRegionMaskPanelProps) {
  const { project, readOnly, time } = useVideoEditorState(controller);
  const [message, setMessage] = useState<string | null>(null);
  const found = findVideoClip(project, clip)?.clip;
  const media = found?.type === 'media' ? found : undefined;
  const regions = media?.regions ?? [];
  const run = (make: () => { edit: VideoEdit }, label: string) => {
    try {
      const r = controller.apply(make().edit, label);
      setMessage(r.ok ? null : r.error);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const add = (kind: VideoRegionMaskKind) => {
    if (!media) return;
    const end = media.start + media.duration;
    const from = time >= media.start && time < end ? time : media.start;
    run(() => videoAddRegionMaskEdit(project, clip, { kind, from, to: Math.min(end, from + ADD_LENGTH) }), kind === 'sensitive' ? 'Hide region' : 'Highlight region');
  };
  const update = (id: string, patch: VideoRegionMaskPatch, label: string) => run(() => videoUpdateRegionMaskEdit(project, clip, id, patch), label);
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
  const L = VIDEO_REGION_LIMITS;
  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className}`} data-video-regions="">
      <div className="flex gap-1">
        <button type="button" className={button} disabled={readOnly || !media} onClick={() => add('sensitive')} data-add-region="sensitive">
          Hide region
        </button>
        <button type="button" className={button} disabled={readOnly || !media} onClick={() => add('highlight')} data-add-region="highlight">
          Highlight region
        </button>
      </div>
      {!regions.length && <p className="text-[11px] text-muted-foreground">No regions. Hide blurs what is inside; highlight dims what is outside.</p>}
      {media &&
        regions.map((raw) => {
          const r = resolveVideoRegionMask(raw);
          const span = videoRegionTimelineRange(media, r);
          const keyed = !!r.keys?.length;
          const bound = (k: 'x' | 'y' | 'width' | 'height') => (
            <input
              className={`${field} w-full`}
              type="number"
              step={1}
              aria-label={`Region ${r.id} ${k}`}
              disabled={readOnly || keyed}
              defaultValue={Math.round(r.bounds[k])}
              key={`${r.id}${k}${r.bounds[k]}`}
              onBlur={(e) => {
                const v = Number(e.currentTarget.value);
                if (e.currentTarget.value.trim() === '' || v === r.bounds[k]) return;
                update(r.id, { bounds: { ...r.bounds, [k]: v } }, 'Move region');
              }}
            />
          );
          return (
            <div key={r.id} className="flex flex-col gap-1 rounded border border-border p-1.5" data-region={r.id}>
              <div className="flex items-center gap-1">
                <select className={`${field} flex-1`} aria-label={`Region ${r.id} kind`} disabled={readOnly} value={r.kind} onChange={(e) => update(r.id, { kind: e.target.value as VideoRegionMaskKind }, 'Change region kind')}>
                  {VIDEO_REGION_MASK_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {VIDEO_REGION_KIND_LABELS[k]}
                    </option>
                  ))}
                </select>
                <button type="button" className={button} aria-label={`Remove region ${r.id}`} disabled={readOnly} onClick={() => run(() => videoRemoveRegionMaskEdit(project, clip, r.id), 'Remove region')}>
                  Remove
                </button>
              </div>
              <span className="text-[11px] text-muted-foreground">
                {r.name ? `${r.name} · ` : ''}
                {span ? `${formatVideoSeconds(span.from)} – ${formatVideoSeconds(span.to)}` : 'Not in the clip'}
                {keyed ? ` · moves (${r.keys!.length} keys)` : ''}
              </span>
              <div className="grid grid-cols-4 gap-1" title="x, y, width, height in the recording's pixels">
                {bound('x')}
                {bound('y')}
                {bound('width')}
                {bound('height')}
              </div>
              {r.kind === 'sensitive' ? (
                <div className="flex items-center gap-1">
                  <select className={`${field} flex-1`} aria-label={`Region ${r.id} style`} disabled={readOnly} value={r.style} onChange={(e) => update(r.id, { style: e.target.value as 'blur' | 'pixelate' }, 'Change region style')}>
                    {VIDEO_REGION_MASK_STYLES.map((s) => (
                      <option key={s} value={s}>
                        {VIDEO_REGION_STYLE_LABELS[s]}
                      </option>
                    ))}
                  </select>
                  {r.style === 'pixelate' ? (
                    <input className={`${field} w-16`} type="number" min={L.pixelSize.min} max={L.pixelSize.max} step={2} aria-label={`Region ${r.id} pixel size`} disabled={readOnly} defaultValue={r.pixelSize} key={`${r.id}p${r.pixelSize}`} onBlur={(e) => update(r.id, { pixelSize: num(e.currentTarget.value) }, 'Change region strength')} />
                  ) : (
                    <input className={`${field} w-16`} type="number" min={L.blur.min} max={L.blur.max} step={2} aria-label={`Region ${r.id} blur`} disabled={readOnly} defaultValue={r.blur} key={`${r.id}b${r.blur}`} onBlur={(e) => update(r.id, { blur: num(e.currentTarget.value) }, 'Change region strength')} />
                  )}
                </div>
              ) : (
                <label className="flex items-center gap-1">
                  <span className="text-muted-foreground">Dim</span>
                  <input className={`${field} w-16`} type="number" min={0} max={1} step={0.05} aria-label={`Region ${r.id} dim`} disabled={readOnly} defaultValue={r.dim} key={`${r.id}d${r.dim}`} onBlur={(e) => update(r.id, { dim: num(e.currentTarget.value) }, 'Change region dim')} />
                </label>
              )}
            </div>
          );
        })}
      {message && (
        <p className="text-[11px] text-destructive" role="alert">
          {message}
        </p>
      )}
    </div>
  );
}
