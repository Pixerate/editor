import React, { useState } from 'react';
import {
  exportVideoCaptions,
  formatVideoSeconds,
  mergeVideoCaptionStyle,
  resolveVideoCaptionStyle,
  VIDEO_CAPTION_FORMATS,
  VIDEO_CAPTION_LIMITS,
  VIDEO_CAPTION_LINE_GROWTH_LABELS,
  VIDEO_CAPTION_LINE_GROWTHS,
  VIDEO_CAPTION_REVEAL_LABELS,
  VIDEO_CAPTION_REVEALS,
  VIDEO_CAPTION_WORD_ENTRANCE_LABELS,
  VIDEO_CAPTION_WORD_ENTRANCES,
  VIDEO_TEXT_ANCHOR_LABELS,
  VIDEO_TEXT_ANCHORS,
  videoCaptionClips,
  videoCaptionEdits,
  videoCaptionsStale,
  videoCaptionSourceTracks,
  videoCaptionStyleEdits,
  videoCaptionTracks,
  videoEditCaptionEdit,
  type VideoCaptionFormat,
  type VideoCaptionStyle,
  type VideoEditorController
} from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface VideoCaptionPanelProps {
  controller: VideoEditorController;
  /** The caption track to work on (default: the project's first caption track, or a new one). */
  track?: string;
  className?: string;
}

const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';
const button = 'h-7 rounded border border-border bg-background px-2 text-xs font-medium hover:bg-muted disabled:opacity-50';

/**
 * Captions from the transcript (#557): generates a caption track from a track's transcribed media
 * (through every cut, speed change and ramp), edits its style (font, size, position, box, the
 * word-by-word reveal) and its line-breaking rules, lists the captions for quick fixes, says when
 * the transcript or the cut has changed since they were made, and exports SubRip or WebVTT as text
 * and a download. Each action is one undo step. Agents use `generate_video_captions`,
 * `set_video_caption_style`, `edit_video_caption` and `export_video_captions`.
 */
export function VideoCaptionPanel({ controller, track: trackId, className = '' }: VideoCaptionPanelProps) {
  const { project, readOnly } = useVideoEditorState(controller);
  const [message, setMessage] = useState<string | null>(null);
  // Before there is a caption track the style is a draft, used by the first generation.
  const [draft, setDraft] = useState<VideoCaptionStyle>({});
  const [format, setFormat] = useState<VideoCaptionFormat>('srt');
  const [exported, setExported] = useState<string | null>(null);
  const tracks = videoCaptionTracks(project);
  const track = trackId ? tracks.find((t) => t.id === trackId) : tracks[0];
  const sources = videoCaptionSourceTracks(project);
  const [source, setSource] = useState<string | undefined>(undefined);
  const chosen = source ?? track?.captions?.source ?? sources[0];
  const style = resolveVideoCaptionStyle(track?.captions ?? draft);
  const captions = track ? videoCaptionClips(track) : [];
  const stale = track ? videoCaptionsStale(project, track.id) : { stale: false };

  const change = (patch: Record<string, unknown>, label: string) => {
    try {
      if (!track) {
        setDraft(mergeVideoCaptionStyle(draft, patch));
        setMessage(null);
        return;
      }
      const r = controller.apply(videoCaptionStyleEdits(project, patch, track.id).edits, label);
      setMessage(r.ok ? null : r.error);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const generate = () => {
    try {
      const plan = videoCaptionEdits(project, { source: chosen, track: track?.id ?? trackId, patch: track ? {} : { ...draft } });
      const r = controller.apply(plan.edits, plan.removed.length ? 'Regenerate captions' : 'Add captions');
      const n = plan.plan.captions.length;
      setMessage(r.ok ? `${n} caption${n === 1 ? '' : 's'} from ${plan.plan.words} words.` : r.error);
      if (r.ok) {
        setDraft({});
        setExported(null);
      }
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const editText = (id: string, text: string, was: string) => {
    if (text.trim() === was) return;
    try {
      const r = controller.apply(videoEditCaptionEdit(project, id, { text }).edit, 'Edit caption');
      setMessage(r.ok ? null : r.error);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const doExport = () => {
    if (!track) return;
    try {
      setExported(exportVideoCaptions(project, track.id, format));
      setMessage(null);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
  const L = VIDEO_CAPTION_LIMITS;
  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className}`} data-video-captions="">
      <p className="text-[11px] text-muted-foreground">
        {track ? `${captions.length} caption${captions.length === 1 ? '' : 's'} on "${track.name ?? track.id}".` : sources.length ? 'No captions yet.' : 'Attach a transcript to the media to make captions.'}
      </p>
      {stale.stale && (
        <p className="text-[11px] text-amber-600" data-captions-stale="">
          The transcript or the cut changed since these captions were made: regenerate to reflow them.
        </p>
      )}
      {sources.length > 1 && (
        <label className={row}>
          <span className="text-muted-foreground">From track</span>
          <select className={field} aria-label="Caption source" disabled={readOnly} value={chosen} onChange={(e) => setSource(e.target.value)}>
            {sources.map((s) => (
              <option key={s} value={s}>
                {project.tracks.find((t) => t.id === s)?.name ?? s}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className={row}>
        <span className="text-muted-foreground">Reveal</span>
        <select className={field} aria-label="Caption reveal" disabled={readOnly} value={style.reveal} onChange={(e) => change({ reveal: e.target.value }, 'Change caption reveal')}>
          {VIDEO_CAPTION_REVEALS.map((r) => (
            <option key={r} value={r}>
              {VIDEO_CAPTION_REVEAL_LABELS[r]}
            </option>
          ))}
        </select>
      </label>
      {style.reveal === 'word' && (
        <>
          <label className={row}>
            <span className="text-muted-foreground">Words</span>
            <select className={field} aria-label="Word entrance" disabled={readOnly} value={style.wordEntrance} onChange={(e) => change({ wordEntrance: e.target.value }, 'Change word entrance')}>
              {VIDEO_CAPTION_WORD_ENTRANCES.map((w) => (
                <option key={w} value={w}>
                  {VIDEO_CAPTION_WORD_ENTRANCE_LABELS[w]}
                </option>
              ))}
            </select>
          </label>
          <label className={row}>
            <span className="text-muted-foreground">Line grows</span>
            <select className={field} aria-label="Line growth" disabled={readOnly} value={style.lineGrowth} onChange={(e) => change({ lineGrowth: e.target.value }, 'Change line growth')}>
              {VIDEO_CAPTION_LINE_GROWTHS.map((g) => (
                <option key={g} value={g}>
                  {VIDEO_CAPTION_LINE_GROWTH_LABELS[g]}
                </option>
              ))}
            </select>
          </label>
        </>
      )}
      <label className={row}>
        <span className="text-muted-foreground">Position</span>
        <select className={field} aria-label="Caption position" disabled={readOnly} value={style.anchor} onChange={(e) => change({ anchor: e.target.value }, 'Move captions')}>
          {VIDEO_TEXT_ANCHORS.map((a) => (
            <option key={a} value={a}>
              {VIDEO_TEXT_ANCHOR_LABELS[a]}
            </option>
          ))}
        </select>
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Size / margin</span>
        <span className="flex items-center gap-1">
          <input className={`${field} w-full`} type="number" min={L.fontSize.min} max={L.fontSize.max} step={2} aria-label="Caption size" disabled={readOnly} defaultValue={style.fontSize} key={`s${style.fontSize}`} onBlur={(e) => change({ fontSize: num(e.currentTarget.value) }, 'Resize captions')} />
          <input className={`${field} w-full`} type="number" min={L.margin.min} max={L.margin.max} step={4} aria-label="Caption margin" disabled={readOnly} defaultValue={style.margin} key={`m${style.margin}`} onBlur={(e) => change({ margin: num(e.currentTarget.value) }, 'Change caption margin')} />
        </span>
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Font</span>
        <input className={field} aria-label="Caption font" disabled={readOnly} defaultValue={style.fontFamily} key={`f${style.fontFamily}`} onBlur={(e) => change({ fontFamily: e.currentTarget.value.trim() || null }, 'Change caption font')} />
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Colours</span>
        <span className="flex items-center gap-1">
          {/^#[0-9a-f]{6}$/i.test(style.color) && <input className={field} type="color" aria-label="Caption text colour" disabled={readOnly} value={style.color} onChange={(e) => change({ color: e.target.value }, 'Change caption colour')} />}
          <input className={`${field} flex-1`} aria-label="Caption box colour" placeholder="none" disabled={readOnly} defaultValue={style.background} key={`b${style.background}`} onBlur={(e) => change({ background: e.currentTarget.value.trim() || null }, 'Change caption box')} />
        </span>
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Line length</span>
        <span className="flex items-center gap-1">
          <input className={`${field} w-full`} type="number" min={L.maxChars.min} max={L.maxChars.max} aria-label="Caption max characters" disabled={readOnly} defaultValue={style.maxChars} key={`c${style.maxChars}`} onBlur={(e) => change({ maxChars: num(e.currentTarget.value) }, 'Change caption line length')} />
          <select className={`${field} w-full`} aria-label="Caption lines" disabled={readOnly} value={style.maxLines} onChange={(e) => change({ maxLines: Number(e.target.value) }, 'Change caption lines')}>
            <option value={1}>1 line</option>
            <option value={2}>2 lines</option>
          </select>
        </span>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" aria-label="Speaker labels" disabled={readOnly} checked={style.speakerLabels} onChange={(e) => change({ speakerLabels: e.target.checked || null }, 'Change speaker labels')} />
        <span>Name the speaker when it changes</span>
      </label>
      <button type="button" className={button} disabled={readOnly || !sources.length} onClick={generate} data-generate-captions="">
        {track ? 'Regenerate captions' : 'Generate captions'}
      </button>
      {track && <p className="text-[11px] text-muted-foreground">Line length, lines and speaker labels apply when you regenerate.</p>}
      {captions.length > 0 && (
        <ol className="flex max-h-48 flex-col gap-1 overflow-y-auto" aria-label="Captions" data-caption-list="">
          {captions.map((c) => (
            <li key={c.id} className="grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-1" data-caption={c.id}>
              <button type="button" className="text-left text-[11px] tabular-nums text-muted-foreground hover:underline" onClick={() => controller.seek(c.start)}>
                {formatVideoSeconds(c.start)}
              </button>
              <textarea className="min-h-6 min-w-0 resize-y rounded border border-border bg-background px-1 text-xs" rows={c.text.split('\n').length} aria-label={`Caption ${c.id}`} disabled={readOnly} defaultValue={c.text} key={`${c.id}:${c.text}`} onBlur={(e) => editText(c.id, e.currentTarget.value, c.text)} />
            </li>
          ))}
        </ol>
      )}
      {track && (
        <div className="flex items-center gap-1">
          <select className={field} aria-label="Caption format" value={format} onChange={(e) => (setFormat(e.target.value as VideoCaptionFormat), setExported(null))}>
            {VIDEO_CAPTION_FORMATS.map((f) => (
              <option key={f} value={f}>
                {f === 'srt' ? 'SubRip (.srt)' : 'WebVTT (.vtt)'}
              </option>
            ))}
          </select>
          <button type="button" className={button} onClick={doExport} data-export-captions="">
            Export
          </button>
          {exported !== null && (
            <a className="text-xs underline" href={`data:text/${format === 'vtt' ? 'vtt' : 'plain'};charset=utf-8,${encodeURIComponent(exported)}`} download={`captions.${format}`} data-download-captions="">
              Download
            </a>
          )}
        </div>
      )}
      {exported !== null && <textarea className="h-24 rounded border border-border bg-background p-1 font-mono text-[11px]" readOnly aria-label="Exported captions" value={exported} />}
      {message && (
        <p className="text-[11px] text-muted-foreground" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
