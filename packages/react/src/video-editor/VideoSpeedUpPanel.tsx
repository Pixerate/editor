import React, { useEffect, useState } from 'react';
import {
  findVideoClip,
  findVideoSpeedUps,
  formatVideoSeconds,
  planVideoSpeedUps,
  VIDEO_SPEED_UP_DEFAULTS,
  VIDEO_SPEED_UP_SOURCES,
  videoSpeedUpHighlights,
  videoSpeedUpInclude,
  type VideoAudioPeaks,
  type VideoClipHighlight,
  type VideoEditorController,
  type VideoSpeedUp,
  type VideoSpeedUpOptions,
  type VideoSpeedUpSource,
} from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface VideoSpeedUpPanelProps {
  controller: VideoEditorController;
  /** The clip to speed up (default: the one selected clip). */
  clip?: string;
  /** Called with the found stretches as timeline highlights (empty when cleared), e.g. for `<VideoTimeline highlights>`. */
  onHighlightsChange?: (highlights: VideoClipHighlight[]) => void;
  className?: string;
}

const field = 'h-6 w-16 min-w-0 rounded border border-border bg-background px-1 text-xs disabled:opacity-50';
const btn = 'rounded border border-border px-2 py-0.5 text-xs disabled:opacity-40';
const LABELS: Record<VideoSpeedUpSource, string> = { silence: 'Silence', pauses: 'Pauses', typing: 'Typing', 'idle-pointer': 'Idle pointer' };

/**
 * Speed-ups instead of cuts (#554): pick a source (silence, pauses, typing, idle pointer), a
 * factor and a minimum length, "Find" to list the stretches, then "Apply" one or "Apply all" to
 * play them faster through the clip's speed ramp, each as one undo step.
 */
export function VideoSpeedUpPanel({ controller, clip, onHighlightsChange, className = '' }: VideoSpeedUpPanelProps) {
  const { project, selection, readOnly } = useVideoEditorState(controller);
  const clipId = clip ?? (selection.length === 1 ? selection[0] : undefined);
  const [source, setSource] = useState<VideoSpeedUpSource>('idle-pointer');
  const [factor, setFactor] = useState<number>(VIDEO_SPEED_UP_DEFAULTS['idle-pointer'].factor);
  const [minMs, setMinMs] = useState<number>(VIDEO_SPEED_UP_DEFAULTS['idle-pointer'].minMs);
  const [mute, setMute] = useState(false);
  const [found, setFound] = useState<{ clip: string; ranges: VideoSpeedUp[]; options: VideoSpeedUpOptions; notes: string[] } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const shown = found && found.clip === clipId ? found : null;

  useEffect(() => {
    onHighlightsChange?.(shown ? videoSpeedUpHighlights(shown.clip, shown.ranges) : []);
  }, [shown, onHighlightsChange]);
  useEffect(() => () => onHighlightsChange?.([]), [onHighlightsChange]);

  const pickSource = (s: VideoSpeedUpSource) => {
    setSource(s);
    setFactor(VIDEO_SPEED_UP_DEFAULTS[s].factor);
    setMinMs(VIDEO_SPEED_UP_DEFAULTS[s].minMs);
  };
  /** The asset's sound levels, for silence. */
  const peaksFor = async (id: string): Promise<VideoAudioPeaks | undefined> => {
    if (source !== 'silence') return undefined;
    const c = findVideoClip(controller.getProject(), id)?.clip;
    const asset = c?.type === 'media' ? controller.getProject().assets.find((a) => a.id === c.asset) : undefined;
    return asset && asset.hasAudio !== false && asset.kind !== 'image' ? controller.audioPeaks.load(asset) : undefined;
  };
  const find = async (options?: VideoSpeedUpOptions) => {
    if (!clipId) return;
    try {
      const o: VideoSpeedUpOptions = options ?? { source, factor, minMs, replaceRamp: true, ...(mute ? { muteAbove: 2 } : {}), peaks: await peaksFor(clipId) };
      const r = findVideoSpeedUps(controller.getProject(), clipId, o);
      setFound({ clip: clipId, ranges: r.ranges, options: o, notes: r.notes });
      setMessage(r.ranges.length ? null : 'Nothing long enough to speed up; lower the min length.');
    } catch (e) {
      setFound(null);
      setMessage((e as Error).message);
    }
  };
  const apply = (id?: string) => {
    if (!shown) return;
    const r = planVideoSpeedUps(controller.getProject(), shown.clip, { ...shown.options, include: videoSpeedUpInclude(shown.ranges, id) });
    if (!r.ok) return setMessage(r.error);
    const proposed = controller.proposePlan(r.input);
    if (!proposed.ok) return setMessage(proposed.error);
    const applied = controller.applyPlan(proposed.plan.id);
    if (!applied.ok) return setMessage(applied.error);
    setMessage(null);
    // Read the ranges again: they play at new times, and the applied ones are marked.
    if (id === undefined) setFound(null);
    else void find(shown.options);
  };
  const num = (raw: string, fallback: number) => (raw.trim() === '' || !Number.isFinite(Number(raw)) ? fallback : Number(raw));

  if (!clipId)
    return (
      <p className={`text-xs text-muted-foreground ${className}`} data-video-speed-up="">
        Select a video or audio clip to speed up its dead time.
      </p>
    );
  const pending = shown?.ranges.filter((r) => !r.applied) ?? [];
  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className}`} data-video-speed-up="">
      <div className="flex flex-wrap items-center gap-1.5" data-speed-up-params="">
        <label className="flex items-center gap-1">
          <span className="text-muted-foreground">Source</span>
          <select className="h-6 rounded border border-border bg-background px-1 text-xs" aria-label="Speed-up source" disabled={readOnly} value={source} onChange={(e) => pickSource(e.target.value as VideoSpeedUpSource)}>
            {VIDEO_SPEED_UP_SOURCES.map((s) => (
              <option key={s} value={s}>
                {LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1">
          <span className="text-muted-foreground">Factor</span>
          <input className={field} type="number" min={1.25} max={20} step={0.5} aria-label="Speed-up factor" disabled={readOnly} value={factor} onChange={(e) => setFactor(num(e.target.value, VIDEO_SPEED_UP_DEFAULTS[source].factor))} />
        </label>
        <label className="flex items-center gap-1">
          <span className="text-muted-foreground">Min (ms)</span>
          <input className={field} type="number" min={0} step={100} aria-label="Minimum length" disabled={readOnly} value={minMs} onChange={(e) => setMinMs(num(e.target.value, VIDEO_SPEED_UP_DEFAULTS[source].minMs))} />
        </label>
        <label className="flex items-center gap-1">
          <input type="checkbox" aria-label="Mute when fast" disabled={readOnly} checked={mute} onChange={(e) => setMute(e.target.checked)} />
          <span className="text-muted-foreground">Mute above 2×</span>
        </label>
        <button type="button" className={btn} disabled={readOnly} onClick={() => void find()} data-find-speed-ups="">
          Find
        </button>
      </div>
      {shown && shown.ranges.length > 0 && (
        <>
          <ul className="flex flex-col gap-1" aria-label="Speed-up suggestions">
            {shown.ranges.map((r) => (
              <li key={r.id} className={`flex flex-wrap items-center gap-1.5 rounded border border-border px-1.5 py-1 ${r.applied ? 'opacity-60' : ''}`} data-speed-up={r.id} data-applied={r.applied ? '' : undefined}>
                <span className="font-medium">{r.id}</span>
                <span className="tabular-nums text-muted-foreground">
                  {formatVideoSeconds(r.from)}–{formatVideoSeconds(r.to)} · {Math.round(r.speed * 100) / 100}× · saves {(r.saved / 1000).toFixed(1)} s
                </span>
                <span className="text-muted-foreground">{r.reason}</span>
                {r.applied ? (
                  <span className="text-muted-foreground">applied</span>
                ) : (
                  <button type="button" className={`${btn} ml-auto`} disabled={readOnly} onClick={() => apply(r.id)} data-apply-speed-up={r.id}>
                    Apply
                  </button>
                )}
              </li>
            ))}
          </ul>
          {shown.notes.length > 0 && <p className="text-[11px] text-muted-foreground">{shown.notes.join(' ')}</p>}
          <button type="button" className={`${btn} self-start`} disabled={readOnly || !pending.length} onClick={() => apply()} data-apply-all-speed-ups="">
            Apply all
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
