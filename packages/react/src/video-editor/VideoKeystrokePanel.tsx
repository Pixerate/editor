import React, { useState } from 'react';
import {
  findVideoClip,
  mergeVideoKeystrokeStyle,
  resolveVideoKeystrokeStyle,
  VIDEO_KEYSTROKE_LIMITS,
  VIDEO_TEXT_ANCHOR_LABELS,
  VIDEO_TEXT_ANCHORS,
  videoKeystrokeOverlayEdits,
  videoKeystrokeStyleEdits,
  videoKeystrokeTrack,
  type VideoEditorController,
  type VideoKeystrokeStyle
} from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface VideoKeystrokePanelProps {
  controller: VideoEditorController;
  /** The media clip playing a screen recording with key events. */
  clip: string;
  className?: string;
}

const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';

/**
 * Keystroke overlays for a screen recording clip (#561): generates a title per shortcut pressed
 * (`⌘⇧P`, `⌘Z ×3`) on the keystroke track from the asset's key events, and edits their style
 * (size, position, margin, colours, fades) and which keys show (letters, hidden combos).
 * Regenerating replaces only this clip's earlier overlays; each action is one undo step. Agents
 * use `generate_video_keystroke_overlays` and `set_video_keystroke_style`.
 */
export function VideoKeystrokePanel({ controller, clip, className = '' }: VideoKeystrokePanelProps) {
  const { project, readOnly } = useVideoEditorState(controller);
  const [message, setMessage] = useState<string | null>(null);
  // Before there is a keystroke track the style is a draft, used by the first generation.
  const [draft, setDraft] = useState<VideoKeystrokeStyle>({});
  const track = videoKeystrokeTrack(project);
  const stored = track?.keystrokes ?? draft;
  const style = resolveVideoKeystrokeStyle(stored);
  const found = findVideoClip(project, clip)?.clip;
  const asset = found?.type === 'media' ? project.assets.find((a) => a.id === found.asset) : undefined;
  const presses = asset?.events?.keys?.length ?? 0;
  const generated = track ? track.clips.filter((c) => c.type === 'text' && c.keystroke !== undefined && found && c.start < found.start + found.duration && c.start + c.duration > found.start).length : 0;

  const change = (patch: Record<string, unknown>, label: string) => {
    try {
      if (!track) {
        setDraft(mergeVideoKeystrokeStyle(draft, patch));
        setMessage(null);
        return;
      }
      const r = controller.apply(videoKeystrokeStyleEdits(project, patch, track.id).edits, label);
      setMessage(r.ok ? null : r.error);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const generate = () => {
    try {
      const plan = videoKeystrokeOverlayEdits(project, clip, track ? {} : { ...draft });
      if (!plan.plan.overlays.length && !plan.removed.length) {
        setMessage(`No shortcuts to show: ${plan.plan.skipped.typing} typing and ${plan.plan.skipped.hidden} hidden presses were left out.`);
        return;
      }
      const r = controller.apply(plan.edits, plan.removed.length ? 'Regenerate keystroke overlays' : 'Add keystroke overlays');
      setMessage(r.ok ? `${plan.plan.overlays.length} overlay${plan.plan.overlays.length === 1 ? '' : 's'}: ${plan.plan.overlays.map((o) => o.text).join(', ') || 'none'}` : r.error);
      if (r.ok) setDraft({});
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
  const L = VIDEO_KEYSTROKE_LIMITS;
  return (
    <div className={`flex flex-col gap-1.5 text-xs ${className}`} data-video-keystrokes="">
      <p className="text-[11px] text-muted-foreground">
        {presses} key press{presses === 1 ? '' : 'es'} recorded{generated ? `; ${generated} overlay${generated === 1 ? '' : 's'} on this clip` : ''}.
      </p>
      <label className="flex items-center gap-2">
        <input type="checkbox" aria-label="Show letters" disabled={readOnly} checked={style.showLetters} onChange={(e) => change({ showLetters: e.target.checked || null }, 'Change keystroke letters')} />
        <span>Show typing (letters) too</span>
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Hide</span>
        <input className={field} aria-label="Hidden shortcuts" placeholder="e.g. Meta+V, ⌘⇧P" disabled={readOnly} defaultValue={style.hidden.join(', ')} key={`h${style.hidden.join(',')}`} onBlur={(e) => {
          const list = e.currentTarget.value.split(',').map((s) => s.trim()).filter(Boolean);
          change({ hidden: list.length ? list : null }, 'Change hidden shortcuts');
        }} />
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Position</span>
        <select className={field} aria-label="Keystroke position" disabled={readOnly} value={style.anchor} onChange={(e) => change({ anchor: e.target.value }, 'Move keystroke overlays')}>
          {VIDEO_TEXT_ANCHORS.map((a) => (
            <option key={a} value={a}>
              {VIDEO_TEXT_ANCHOR_LABELS[a]}
            </option>
          ))}
        </select>
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Size (px)</span>
        <input className={field} type="number" min={L.fontSize.min} max={L.fontSize.max} step={2} aria-label="Keystroke size" disabled={readOnly} defaultValue={style.fontSize} key={`s${style.fontSize}`} onBlur={(e) => change({ fontSize: num(e.currentTarget.value) }, 'Resize keystroke overlays')} />
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Margin (px)</span>
        <input className={field} type="number" min={L.margin.min} max={L.margin.max} step={4} aria-label="Keystroke margin" disabled={readOnly} defaultValue={style.margin} key={`m${style.margin}`} onBlur={(e) => change({ margin: num(e.currentTarget.value) }, 'Change keystroke margin')} />
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Fade in / out</span>
        <span className="flex items-center gap-1">
          <input className={`${field} w-full`} type="number" min={0} max={L.fadeIn.max} step={20} aria-label="Keystroke fade in" disabled={readOnly} defaultValue={style.fadeIn} key={`fi${style.fadeIn}`} onBlur={(e) => change({ fadeIn: num(e.currentTarget.value) }, 'Change keystroke fade')} />
          <input className={`${field} w-full`} type="number" min={0} max={L.fadeOut.max} step={20} aria-label="Keystroke fade out" disabled={readOnly} defaultValue={style.fadeOut} key={`fo${style.fadeOut}`} onBlur={(e) => change({ fadeOut: num(e.currentTarget.value) }, 'Change keystroke fade')} />
        </span>
      </label>
      <label className={row}>
        <span className="text-muted-foreground">Colours</span>
        <span className="flex items-center gap-1">
          {/^#[0-9a-f]{6}$/i.test(style.color) && <input className={field} type="color" aria-label="Keystroke text colour" disabled={readOnly} value={style.color} onChange={(e) => change({ color: e.target.value }, 'Change keystroke colour')} />}
          <input className={`${field} flex-1`} aria-label="Keystroke box colour" disabled={readOnly} defaultValue={style.background} key={`b${style.background}`} onBlur={(e) => change({ background: e.currentTarget.value.trim() || null }, 'Change keystroke box colour')} />
        </span>
      </label>
      <button type="button" className="h-7 rounded border border-border bg-background px-2 text-xs font-medium hover:bg-muted disabled:opacity-50" disabled={readOnly || !presses} onClick={generate} data-generate-keystrokes="">
        {generated ? 'Regenerate overlays' : 'Generate overlays'}
      </button>
      {track && <p className="text-[11px] text-muted-foreground">Fades and which keys show apply when you regenerate.</p>}
      {message && (
        <p className="text-[11px] text-muted-foreground" role="status">
          {message}
        </p>
      )}
    </div>
  );
}
