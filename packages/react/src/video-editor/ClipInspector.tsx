import React, { useState } from 'react';
import { ClipCameraMoves } from './ClipCameraMoves';
import { VideoEasePicker } from './VideoEasePicker';
import {
  findVideoClip,
  formatVideoSeconds,
  VIDEO_CLIP_ANIMATION_EFFECTS,
  VIDEO_CLIP_ANIMATION_LABELS,
  videoClipAnimationEase,
  isVideoSpringEase,
  normalizeVideoGrade,
  VIDEO_GRADE_CONTROLS,
  VIDEO_GRADE_PRESET_NAMES,
  videoGradeLook,
  videoLutEdits,
  VIDEO_BLEND_MODE_LABELS,
  VIDEO_BLEND_MODES,
  VIDEO_FADE_CURVE_LABELS,
  VIDEO_FADE_CURVES,
  VIDEO_TRANSITION_LABELS,
  VIDEO_TRANSITION_TYPES,
  VIDEO_WIPE_DIRECTIONS,
  videoTransitionHasDirection,
  videoFreezeFrameEdit,
  videoKeyframeRows,
  videoSlowMotionRamp,
  videoSpeedRampEdit,
  videoTransitionAudioCurve,
  videoKeyframeToggleEdit,
  videoKeyframeValueEdit,
  videoClipHeading,
  videoMaskEdit,
  videoSkinProtectionEdits,
  VIDEO_ADJUSTMENT_SCOPES,
  VIDEO_ADJUSTMENT_SCOPE_LABELS,
  VIDEO_MASK_SHAPES,
  VIDEO_MASK_SHAPE_LABELS,
  type VideoAdjustmentScope,
  type VideoMaskShape,
  type VideoClip,
  type VideoClipAnimationEffect,
  type VideoEditorController,
  type VideoFadeCurve,
  type VideoGradeLut,
  type VideoGradePreset,
  type VideoTransitionType,
  type VideoWipeDirection,
  type VideoTransition,
  type VideoLumaMap,
  type VideoLumaMapKind,
  type VideoLumaPreset,
  VIDEO_LUMA_DEFAULTS,
  VIDEO_LUMA_MAP_FIELDS,
  VIDEO_LUMA_MAP_KINDS,
  VIDEO_LUMA_MAP_LABELS,
  VIDEO_LUMA_PRESET_NAMES,
  VIDEO_LUMA_PRESETS,
  videoLumaPresetOf,
  videoLumaTransitionWith,
  videoTransitionWithType,
  describeVideoClipRetiming,
  videoClipClearExitTimeEdit,
  videoClipClearStretchEdit,
  videoClipExitTimeEdit,
  videoClipReferenceEdit,
  videoClipStretchable,
  videoClipStretchEdit,
  videoClipStretchParts,
  videoReferenceChoices,
  type VideoClipUpdateEdit,
} from '@pixerate/editor/video-editor';
import { useVideoEditorState } from './useVideoEditor';

export interface ClipInspectorProps {
  controller: VideoEditorController;
  className?: string;
}

const btn = 'rounded border border-border px-1.5 py-0.5 text-[11px] disabled:opacity-40';
const field = 'w-full rounded border border-border bg-transparent px-1 py-0.5 text-xs disabled:opacity-50';
const DEFAULT_TRANSITION = 500;

/** An input (or textarea) that commits on blur or Enter, and resets when its value changes from outside. */
function Commit({
  value,
  onCommit,
  multiline,
  ...rest
}: { value: string; onCommit: (raw: string) => void; multiline?: boolean } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'defaultValue'>) {
  const commit = (raw: string) => {
    if (raw !== value) onCommit(raw);
  };
  if (multiline)
    return (
      <textarea
        key={value}
        className={field}
        rows={2}
        defaultValue={value}
        disabled={rest.disabled}
        aria-label={rest['aria-label']}
        onBlur={(e) => commit(e.currentTarget.value)}
      />
    );
  return <input key={value} className={field} {...rest} defaultValue={value} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} onBlur={(e) => commit(e.currentTarget.value)} />;
}

/**
 * A luma-map transition's look (#654): a preset, the kind of map and its own fields (an image
 * asset, a noise seed, an angle), the edge's softness and a coloured border. One undo step each.
 */
function LumaControls({ controller, clip, transition, disabled }: { controller: VideoEditorController; clip: VideoClip; transition: VideoTransition; disabled: boolean }) {
  const luma: VideoLumaMap = transition.luma ?? VIDEO_LUMA_PRESETS['noise-dissolve'].luma;
  const preset = videoLumaPresetOf(luma);
  const images = controller.getProject().assets.filter((a) => a.kind === 'image');
  const fields = VIDEO_LUMA_MAP_FIELDS[luma.map];
  const change = (c: Parameters<typeof videoLumaTransitionWith>[1], label: string) =>
    controller.apply({ op: 'set_transition', clip: clip.id, transition: videoLumaTransitionWith(transition, c) }, label);
  const numberField = (key: 'seed' | 'angle' | 'softness' | 'borderWidth', label: string, attrs: { min: number; max: number; step: number }) => (
    <Row label={label} name={`luma-${key}`}>
      <Commit
        type="number"
        {...attrs}
        value={String(luma[key] ?? VIDEO_LUMA_DEFAULTS[key])}
        aria-label={`Luma ${label.toLowerCase()}`}
        disabled={disabled}
        onCommit={(raw) => {
          const n = Number(raw);
          if (raw.trim() && Number.isFinite(n)) change({ patch: { [key]: Math.min(attrs.max, Math.max(attrs.min, n)) } }, `Change luma ${label.toLowerCase()}`);
        }}
      />
    </Row>
  );
  return (
    <>
      <Row label="Look" name="lumaPreset">
        <select className={field} value={preset ?? ''} disabled={disabled} aria-label="Luma preset" onChange={(e) => e.target.value && change({ preset: e.target.value as VideoLumaPreset }, 'Set luma preset')}>
          {!preset && <option value="">Custom</option>}
          {VIDEO_LUMA_PRESET_NAMES.map((p) => (
            <option key={p} value={p} title={VIDEO_LUMA_PRESETS[p].description}>
              {VIDEO_LUMA_PRESETS[p].label}
            </option>
          ))}
        </select>
      </Row>
      <Row label="Map" name="lumaMap">
        <select
          className={field}
          value={luma.map}
          disabled={disabled}
          aria-label="Luma map"
          onChange={(e) => {
            const map = e.target.value as VideoLumaMapKind;
            if (map === 'image' && !images.length) return;
            change({ map, ...(map === 'image' ? { asset: images[0].id } : {}) }, 'Change luma map');
          }}
        >
          {VIDEO_LUMA_MAP_KINDS.map((m) => (
            <option key={m} value={m} disabled={m === 'image' && !images.length}>
              {VIDEO_LUMA_MAP_LABELS[m]}
            </option>
          ))}
        </select>
      </Row>
      {fields.includes('asset') && (
        <Row label="Map image" name="lumaAsset">
          <select className={field} value={luma.asset ?? ''} disabled={disabled} aria-label="Luma map image" onChange={(e) => change({ asset: e.target.value }, 'Change luma map image')}>
            {images.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name ?? a.id}
              </option>
            ))}
          </select>
        </Row>
      )}
      {fields.includes('seed') && numberField('seed', 'Seed', { min: 0, max: 999999, step: 1 })}
      {fields.includes('angle') && numberField('angle', 'Angle', { min: -360, max: 360, step: 15 })}
      {numberField('softness', 'Softness', { min: 0, max: 1, step: 0.05 })}
      {numberField('borderWidth', 'Border', { min: 0, max: 1, step: 0.01 })}
      {(luma.borderWidth ?? 0) > 0 && (
        <Row label="Border colour" name="lumaBorderColor">
          <Commit
            value={luma.borderColor ?? VIDEO_LUMA_DEFAULTS.borderColor}
            aria-label="Luma border colour"
            disabled={disabled}
            onCommit={(raw) => raw.trim() && change({ patch: { borderColor: raw.trim() } }, 'Change luma border colour')}
          />
        </Row>
      )}
      <Row label="Invert" name="lumaInvert">
        <input
          type="checkbox"
          className="justify-self-start"
          checked={!!luma.invert}
          disabled={disabled}
          aria-label="Invert luma map"
          onChange={(e) => change({ patch: { invert: e.target.checked || undefined } }, 'Invert luma map')}
        />
      </Row>
    </>
  );
}

/**
 * A grade's LUT: a `.cube` path or URL (checked by loading it), or a file read in place (its name
 * becomes the `src`, so keep the file beside the export), its strength, and a button to remove it.
 */
function LutControls({ controller, clip, disabled }: { controller: VideoEditorController; clip: VideoClip; disabled: boolean }) {
  const [message, setMessage] = useState<string | null>(null);
  const lut = clip.grade?.lut;
  const apply = (setting: VideoGradeLut | null, label: string) => {
    const r = controller.apply(videoLutEdits(controller.getProject(), [clip.id], setting), label);
    setMessage(r.ok ? null : r.error);
  };
  const choose = async (src: string) => {
    if (!src) return lut && apply(null, 'Remove LUT');
    try {
      const table = await controller.luts.load(src);
      apply({ src, ...(lut?.strength !== undefined ? { strength: lut.strength } : {}), ...(table.title ? { name: table.title } : {}) }, 'Apply LUT');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
  };
  const readFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const table = controller.luts.set(file.name, await file.text());
      apply({ src: file.name, ...(lut?.strength !== undefined ? { strength: lut.strength } : {}), ...(table.title ? { name: table.title } : {}) }, 'Apply LUT');
    } catch (e) {
      setMessage(`${file.name}: ${e instanceof Error ? e.message : String(e)}`);
    }
  };
  return (
    <>
      <Row label="LUT" name="grade.lut">
        <div className="flex min-w-0 gap-1">
          <Commit value={lut?.src ?? ''} placeholder="look.cube" aria-label="LUT file" disabled={disabled} onCommit={(raw) => void choose(raw.trim())} />
          <label className={`${btn} cursor-pointer whitespace-nowrap`} title="Load a .cube file">
            Load
            <input type="file" accept=".cube" className="sr-only" disabled={disabled} aria-label="Load a .cube LUT" onChange={(e) => void readFile(e.currentTarget.files?.[0])} />
          </label>
          {lut && (
            <button type="button" className={btn} disabled={disabled} aria-label="Remove LUT" onClick={() => apply(null, 'Remove LUT')}>
              ✕
            </button>
          )}
        </div>
      </Row>
      {lut && (
        <Row label="LUT strength" name="grade.lut.strength">
          <Commit
            type="number"
            min={0}
            max={1}
            step={0.05}
            value={String(lut.strength ?? 1)}
            aria-label="LUT strength"
            disabled={disabled}
            onCommit={(raw) => {
              const n = Number(raw);
              // A strength of 0 changes nothing, so it takes the LUT off.
              if (raw.trim() && Number.isFinite(n)) apply(n > 0 ? { ...lut, strength: Math.min(1, n) } : null, n > 0 ? 'Change LUT strength' : 'Remove LUT');
            }}
          />
        </Row>
      )}
      {lut && (
        <Row label="Protect skin" name="grade.lut.preserveSkinTones">
          <Commit
            type="number"
            min={0}
            max={1}
            step={0.1}
            value={String(lut.preserveSkinTones ?? 0)}
            aria-label="Protect skin tones"
            title="How much of the LUT to hold back on skin tones (0 to 1)"
            disabled={disabled}
            onCommit={(raw) => {
              const n = Number(raw);
              if (raw.trim() && Number.isFinite(n)) {
                const r = controller.apply(videoSkinProtectionEdits(controller.getProject(), [clip.id], n), n > 0 ? 'Protect skin tones' : 'Stop protecting skin tones');
                setMessage(r.ok ? null : r.error);
              }
            }}
          />
        </Row>
      )}
      {message && (
        <p className="text-xs text-red-500" role="alert" data-lut-error="">
          {message}
        </p>
      )}
    </>
  );
}

/**
 * Retiming (#650): when the exit starts (empty: pinned to the out point), the protected intro and
 * outro of an elastic title or template, and the frame size a title was laid out for. One undo
 * step each; refusals show their reason.
 */
function ClipRetiming({ controller, clip, disabled }: { controller: VideoEditorController; clip: VideoClip; disabled: boolean }) {
  const [message, setMessage] = useState<string | null>(null);
  const project = controller.getProject();
  const run = (make: () => VideoClipUpdateEdit, label: string) => {
    try {
      const r = controller.apply(make(), label);
      setMessage(r.ok ? null : r.error);
    } catch (e) {
      setMessage((e as Error).message);
    }
  };
  const parts = videoClipStretchParts(clip);
  const info = describeVideoClipRetiming(clip, project) as { elastic?: { playedIntro?: number; playedMiddle?: number; playedOutro?: number; compressed?: boolean } };
  const setPart = (which: 'intro' | 'outro', raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed && !parts) return;
    const n = trimmed ? Number(trimmed) : 0;
    if (!Number.isFinite(n) || n < 0) return setMessage('The intro and outro are lengths in ms, 0 or more.');
    run(() => videoClipStretchEdit(clip, which === 'intro' ? n : (parts?.intro ?? 0), which === 'outro' ? n : (parts?.outro ?? 0)), 'Set clip stretch');
  };
  const ref = clip.type === 'text' ? clip.reference : undefined;
  const refKey = ref ? `${ref.width}x${ref.height}` : '';
  const sizes = videoReferenceChoices(project, ref);
  return (
    <>
      {clip.animateOut && (
        <Row label="Exit at (ms)" name="animateOut.at">
          <Commit
            type="number"
            min={0}
            step={100}
            value={clip.animateOut.at !== undefined ? String(clip.animateOut.at) : ''}
            placeholder="pinned to end"
            title="When the exit starts, from the clip's start; empty pins it to the out point"
            aria-label="Exit at"
            disabled={disabled}
            onCommit={(raw) => (raw.trim() ? run(() => videoClipExitTimeEdit(clip, Number(raw)), 'Set exit time') : clip.animateOut?.at !== undefined && run(() => videoClipClearExitTimeEdit(clip), 'Pin exit to out point'))}
          />
        </Row>
      )}
      {videoClipStretchable(clip) && (
        <Row label="Elastic (ms)" name="stretch">
          <span className="flex min-w-0 items-center gap-1" data-stretch="">
            {(['intro', 'outro'] as const).map((which) => (
              <Commit key={which} type="number" min={0} step={100} value={parts ? String(Math.round(parts[which])) : ''} placeholder={which} title={`Protected ${which}: keeps its pace when the clip is trimmed`} aria-label={which === 'intro' ? 'Protected intro' : 'Protected outro'} disabled={disabled} onCommit={(raw) => setPart(which, raw)} />
            ))}
            <button type="button" className={btn} disabled={disabled || !parts} aria-label="Clear stretch" onClick={() => run(() => videoClipClearStretchEdit(clip), 'Clear clip stretch')}>
              ✕
            </button>
          </span>
        </Row>
      )}
      {info.elastic && info.elastic.playedMiddle !== undefined && (
        <p className="text-[10px] text-muted-foreground" data-stretch-info="">
          Plays {Math.round(info.elastic.playedIntro!)} / {Math.round(info.elastic.playedMiddle)} / {Math.round(info.elastic.playedOutro!)} ms{info.elastic.compressed ? ' (squeezed below the protected length)' : ''}
        </p>
      )}
      {clip.type === 'text' && (
        <Row label="Laid out for" name="reference">
          <select
            className={field}
            value={refKey}
            disabled={disabled}
            aria-label="Laid out for"
            title="The frame size the title was made for: its size and margin scale to this project's frame"
            onChange={(e) => {
              const size = sizes.find((p) => `${p.width}x${p.height}` === e.target.value);
              run(() => videoClipReferenceEdit(clip, size ? { width: size.width, height: size.height } : null), size ? 'Set title reference' : 'Remove title reference');
            }}
          >
            <option value="">Project pixels</option>
            {sizes.map((p) => (
              <option key={`${p.label}`} value={`${p.width}x${p.height}`}>
                {p.label}
              </option>
            ))}
          </select>
        </Row>
      )}
      {message && (
        <p className="text-xs text-red-500" role="alert" data-retiming-error="">
          {message}
        </p>
      )}
    </>
  );
}

function Row({ label, name, children }: { label: string; name: string; children: React.ReactNode }) {
  return (
    <label className="grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2 text-xs" data-field={name}>
      <span className="text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}

/**
 * Edits the one selected clip: its name, fades, opacity, volume and transform (each with a keyframe
 * toggle at the playhead: ◆ adds a key holding the value there or removes the one there; typing a
 * value on a keyed property sets the key at the playhead); volume, speed and mute for media;
 * text, colour, size and background for titles; colour for colour clips; the transition into
 * it; and its camera moves (`ClipCameraMoves`). Each change is one undo step (`update_clip` / `set_transition`), committed on blur or change.
 */
export function ClipInspector({ controller, className = '' }: ClipInspectorProps) {
  const state = useVideoEditorState(controller);
  const { project, selection, readOnly, time } = state;
  if (selection.length !== 1)
    return (
      <p className={`text-xs text-muted-foreground ${className}`} data-clip-inspector="">
        {selection.length ? `${selection.length} clips selected. Select one clip to edit it.` : 'Select a clip on the timeline to edit it.'}
      </p>
    );
  const at = findVideoClip(project, selection[0]);
  if (!at) return null;
  const clip: VideoClip = at.clip;
  const disabled = readOnly || !!at.track.locked;

  const set = (key: string, value: unknown, label = `Change ${key}`) => {
    if (value === undefined || value === '') controller.apply({ op: 'update_clip', clip: clip.id, remove: [key] }, label);
    else controller.apply({ op: 'update_clip', clip: clip.id, set: { [key]: value } }, label);
  };
  const num = (key: string, raw: string, label?: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return set(key, undefined, label);
    const n = Number(trimmed);
    if (Number.isFinite(n)) set(key, n, label);
  };
  const text = (key: string, label?: string) => {
    const value = (clip as unknown as Record<string, unknown>)[key];
    return (
      <Commit value={value === undefined ? '' : String(value)} aria-label={label ?? key} disabled={disabled} onCommit={(raw) => set(key, raw.trim() || undefined, `Change ${label ?? key}`)} />
    );
  };
  const number = (key: string, label: string, attrs: { min?: number; max?: number; step?: number } = {}) => {
    const value = (clip as unknown as Record<string, unknown>)[key];
    return <Commit type="number" value={value === undefined ? '' : String(value)} aria-label={label} disabled={disabled} onCommit={(raw) => num(key, raw, `Change ${label.toLowerCase()}`)} {...attrs} />;
  };

  const transition = clip.transition;
  return (
    <div className={`flex flex-col gap-1.5 ${className}`} data-clip-inspector="" data-clip-id={clip.id}>
      <div className="flex items-center gap-2 text-xs">
        <span className="font-medium">{videoClipHeading(clip)}</span>
        <code className="text-muted-foreground">{clip.id}</code>
        {at.track.locked && <span className="text-amber-500">locked track</span>}
      </div>
      <Row label="Name" name="name">
        {text('name', 'Name')}
      </Row>
      <Row label="Start" name="start">
        <span className="tabular-nums text-xs">{formatVideoSeconds(clip.start)}</span>
      </Row>
      <Row label="Duration" name="duration">
        <span className="tabular-nums text-xs">{formatVideoSeconds(clip.duration)}</span>
      </Row>
      {videoKeyframeRows(project, clip.id, time).map((row) => (
        <Row key={row.property} label={row.label} name={row.property}>
          <span className="flex min-w-0 items-center gap-1" data-keyframe-row={row.property}>
            <Commit
              type="number"
              value={row.keyed || (row.property === 'opacity' ? clip.opacity : row.property === 'volume' ? (clip as { volume?: unknown }).volume : clip.transform?.[row.property]) !== undefined ? String(row.value) : ''}
              placeholder={String(row.value)}
              aria-label={row.label}
              disabled={disabled}
              min={row.min}
              max={row.max}
              step={row.step}
              onCommit={(raw) => {
                const n = Number(raw);
                if (raw.trim() && !Number.isFinite(n)) return;
                const edit = videoKeyframeValueEdit(project, clip.id, row.property, time, raw.trim() ? n : undefined);
                if (edit) controller.apply(edit, row.keyed ? `Keyframe ${row.label.toLowerCase()}` : `Change ${row.label.toLowerCase()}`);
              }}
            />
            <button
              type="button"
              className={`shrink-0 rounded px-1 text-xs disabled:opacity-50 ${row.onKey ? 'text-amber-500' : row.keyed ? 'text-foreground' : 'text-muted-foreground'}`}
              aria-label={`${row.onKey ? 'Remove' : 'Add'} ${row.label.toLowerCase()} keyframe at playhead`}
              aria-pressed={row.onKey}
              title={row.keyed ? `${row.keys} key${row.keys === 1 ? '' : 's'}; ${row.onKey ? 'remove the one' : 'add one'} at the playhead` : 'Animate: add a key at the playhead'}
              disabled={disabled}
              data-keyframe-toggle={row.property}
              onClick={() => {
                const edit = videoKeyframeToggleEdit(project, clip.id, row.property, time);
                if (edit) controller.apply(edit, `${row.onKey ? 'Remove' : 'Add'} ${row.label.toLowerCase()} keyframe`);
              }}
            >
              {row.onKey ? '◆' : '◇'}
            </button>
            {row.keyed && (
              <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground" data-keyframe-count={row.property}>
                {row.keys}
              </span>
            )}
          </span>
        </Row>
      ))}
      {at.track.kind === 'video' && clip.type !== 'adjustment' && (
        <Row label="Motion blur" name="motionBlur">
          <input
            className={field}
            type="number"
            min={0}
            max={1}
            step={0.1}
            placeholder={`Project (${project.motionBlur?.amount ?? 0})`}
            aria-label="Clip motion blur"
            title="This clip's motion blur amount 0-1 (0 keeps it sharp); empty follows the project"
            disabled={disabled}
            defaultValue={clip.motionBlur ?? ''}
            key={`mb${clip.id}${clip.motionBlur}`}
            onBlur={(e) => num('motionBlur', e.currentTarget.value, 'Change clip motion blur')}
          />
        </Row>
      )}
      {at.track.kind === 'video' && (
        <Row label="Blend" name="blend">
          <select className={field} value={clip.blend ?? 'normal'} disabled={disabled} aria-label="Blend mode" onChange={(e) => set('blend', e.target.value === 'normal' ? undefined : e.target.value, 'Change blend mode')}>
            {VIDEO_BLEND_MODES.map((m) => (
              <option key={m} value={m}>
                {VIDEO_BLEND_MODE_LABELS[m]}
              </option>
            ))}
          </select>
        </Row>
      )}
      {at.track.kind === 'video' && (
        <>
          <Row label="Look" name="gradePreset">
            <select
              className={field}
              value=""
              disabled={disabled}
              aria-label="Apply a look"
              onChange={(e) => {
                const grade = videoGradeLook(clip.grade, e.target.value as VideoGradePreset);
                if (grade) controller.apply({ op: 'update_clip', clip: clip.id, set: { grade } }, `Apply ${e.target.value} look`);
              }}
            >
              <option value="">{clip.grade ? 'Graded' : 'None'}</option>
              {VIDEO_GRADE_PRESET_NAMES.map((name) => (
                <option key={name} value={name}>
                  {name.replace(/-/g, ' ')}
                </option>
              ))}
            </select>
          </Row>
          {VIDEO_GRADE_CONTROLS.map((c) => (
            <Row key={c.key} label={c.label} name={`grade.${c.key}`}>
              <Commit
                type="number"
                min={c.min}
                max={c.max}
                step={c.step}
                value={clip.grade?.[c.key] === undefined ? '' : String(clip.grade[c.key])}
                placeholder="0"
                aria-label={c.label}
                disabled={disabled}
                onCommit={(raw) => {
                  const n = raw.trim() ? Number(raw) : 0;
                  if (!Number.isFinite(n)) return;
                  // Out-of-range values are clamped to the control's range.
                  const grade = normalizeVideoGrade({ ...clip.grade, [c.key]: n });
                  set('grade', grade, `Change ${c.label.toLowerCase()}`);
                }}
              />
            </Row>
          ))}
          <LutControls controller={controller} clip={clip} disabled={disabled} />
        </>
      )}
      {clip.type === 'adjustment' && (
        <>
          <Row label="Changes" name="scope">
            <select
              className={field}
              value={clip.scope ?? 'underneath'}
              disabled={disabled}
              aria-label="Adjustment scope"
              onChange={(e) => {
                const scope = e.target.value as VideoAdjustmentScope;
                const target = project.tracks.find((t) => t.kind === 'video' && t.id !== at.track.id)?.id;
                if (scope === 'track') controller.apply({ op: 'update_clip', clip: clip.id, set: { scope, targetTrack: clip.targetTrack ?? target ?? at.track.id } }, 'Change adjustment scope');
                else controller.apply({ op: 'update_clip', clip: clip.id, ...(scope === 'underneath' ? { remove: ['scope', 'targetTrack'] } : { set: { scope }, remove: ['targetTrack'] }) }, 'Change adjustment scope');
              }}
            >
              {VIDEO_ADJUSTMENT_SCOPES.map((s) => (
                <option key={s} value={s}>
                  {VIDEO_ADJUSTMENT_SCOPE_LABELS[s]}
                </option>
              ))}
            </select>
          </Row>
          {clip.scope === 'track' && (
            <Row label="Track" name="targetTrack">
              <select className={field} value={clip.targetTrack ?? ''} disabled={disabled} aria-label="Adjusted track" onChange={(e) => set('targetTrack', e.target.value, 'Change adjusted track')}>
                {project.tracks
                  .filter((t) => t.kind === 'video')
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name ?? t.id}
                    </option>
                  ))}
              </select>
            </Row>
          )}
        </>
      )}
      {at.track.kind === 'video' && (
        <>
          <Row label="Mask" name="mask">
            <select
              className={field}
              value={clip.mask?.shape ?? ''}
              disabled={disabled}
              aria-label="Mask shape"
              onChange={(e) => {
                const shape = e.target.value as VideoMaskShape | '';
                const points = [
                  { x: 0.5, y: 0.2 },
                  { x: 0.8, y: 0.8 },
                  { x: 0.2, y: 0.8 },
                ];
                const { points: _p, cornerRadius: _c, ...rest } = clip.mask ?? { shape: 'ellipse' as const };
                controller.apply(videoMaskEdit(clip.id, shape ? { ...rest, shape, ...(shape === 'polygon' ? { points } : {}) } : null), shape ? 'Mask clip' : 'Remove mask');
              }}
            >
              <option value="">None</option>
              {VIDEO_MASK_SHAPES.map((s) => (
                <option key={s} value={s}>
                  {VIDEO_MASK_SHAPE_LABELS[s]}
                </option>
              ))}
            </select>
          </Row>
          {clip.mask &&
            (
              [
                ['width', 'Mask width', 0.05],
                ['height', 'Mask height', 0.05],
                ['feather', 'Feather (px)', 5],
                ['rotation', 'Mask angle', 5],
              ] as const
            ).map(([key, label, step]) => (
              <Row key={key} label={label} name={`mask.${key}`}>
                <Commit
                  type="number"
                  step={step}
                  min={key === 'rotation' ? undefined : 0}
                  value={clip.mask![key] === undefined ? '' : String(clip.mask![key])}
                  placeholder={key === 'feather' || key === 'rotation' ? '0' : '0.5'}
                  aria-label={label}
                  disabled={disabled}
                  onCommit={(raw) => {
                    const n = Number(raw);
                    if (raw.trim() && !Number.isFinite(n)) return;
                    const { [key]: _old, ...rest } = clip.mask!;
                    controller.apply(videoMaskEdit(clip.id, raw.trim() ? { ...rest, [key]: n } : rest), 'Change mask');
                  }}
                />
              </Row>
            ))}
          {clip.mask && (
            <Row label="Invert mask" name="mask.inverted">
              <input
                type="checkbox"
                className="justify-self-start"
                checked={!!clip.mask.inverted}
                disabled={disabled}
                aria-label="Invert mask"
                onChange={(e) => {
                  const { inverted: _i, ...rest } = clip.mask!;
                  controller.apply(videoMaskEdit(clip.id, e.target.checked ? { ...rest, inverted: true } : rest), 'Invert mask');
                }}
              />
            </Row>
          )}
        </>
      )}
      {at.track.kind === 'video' &&
        (['animateIn', 'animateOut'] as const).map((key) => {
          const animation = clip[key];
          return (
            <React.Fragment key={key}>
              <Row label={key === 'animateIn' ? 'Animate in' : 'Animate out'} name={key}>
                <select
                  className={field}
                  value={animation?.effect ?? ''}
                  disabled={disabled}
                  aria-label={key === 'animateIn' ? 'Animate in' : 'Animate out'}
                  onChange={(e) => {
                    const effect = e.target.value as VideoClipAnimationEffect | '';
                    // A spring can't drive a plain fade's opacity, so switching to fade drops it.
                    const keep = animation && !(effect === 'fade' && isVideoSpringEase(animation.ease)) ? animation : { ...animation, ease: undefined };
                    set(key, effect ? { ...keep, effect } : undefined, key === 'animateIn' ? 'Change entrance' : 'Change exit');
                  }}
                >
                  <option value="">None</option>
                  {VIDEO_CLIP_ANIMATION_EFFECTS.map((effect) => (
                    <option key={effect} value={effect}>
                      {VIDEO_CLIP_ANIMATION_LABELS[effect]}
                    </option>
                  ))}
                </select>
              </Row>
              {animation && (
                <Row label={key === 'animateIn' ? 'Entrance ease' : 'Exit ease'} name={`${key}.ease`}>
                  <VideoEasePicker
                    label={key === 'animateIn' ? 'Entrance ease' : 'Exit ease'}
                    value={animation.ease}
                    fallback={videoClipAnimationEase(animation, key === 'animateOut')}
                    noSprings={animation.effect === 'fade'}
                    disabled={disabled}
                    onChange={(ease) => {
                      const { ease: _old, ...rest } = animation;
                      set(key, ease ? { ...rest, ease } : rest, key === 'animateIn' ? 'Change entrance ease' : 'Change exit ease');
                    }}
                  />
                </Row>
              )}
            </React.Fragment>
          );
        })}
      {at.track.kind === 'video' && <ClipRetiming key={clip.id} controller={controller} clip={clip} disabled={disabled} />}
      <Row label="Fade in (ms)" name="fadeIn">
        {number('fadeIn', 'Fade in', { min: 0, step: 100 })}
      </Row>
      <Row label="Fade out (ms)" name="fadeOut">
        {number('fadeOut', 'Fade out', { min: 0, step: 100 })}
      </Row>
      {clip.type === 'media' && (
        <>
          <Row label="Speed" name="speed">
            {clip.timeRemap ? (
              <span className="flex items-center gap-1" data-ramped="">
                <span className="text-muted-foreground">ramped</span>
                <button type="button" className={btn} disabled={disabled} onClick={() => controller.apply({ op: 'set_time_remap', clip: clip.id, keys: null, ripple: true }, 'Remove speed ramp')}>
                  Remove ramp
                </button>
              </span>
            ) : (
              number('speed', 'Speed', { min: 0.1, step: 0.25 })
            )}
          </Row>
          {project.assets.find((a) => a.id === clip.asset)?.kind !== 'image' && (
            <Row label="Retime" name="retime">
              <span className="flex flex-wrap gap-1">
                <button
                  type="button"
                  className={btn}
                  disabled={disabled || time < clip.start || time > clip.start + clip.duration}
                  title="Hold the frame at the playhead for a second, pushing later clips along"
                  onClick={() => controller.apply(videoFreezeFrameEdit(clip, time - clip.start, 1000), 'Freeze frame')}
                >
                  Freeze 1 s here
                </button>
                <button type="button" className={btn} disabled={disabled} title="Normal speed, then a glide into 0.3× slow motion" onClick={() => controller.apply(videoSpeedRampEdit(clip, videoSlowMotionRamp(clip.duration)), 'Speed ramp')}>
                  Slow-mo ramp
                </button>
              </span>
            </Row>
          )}
          <Row label="Muted" name="muted">
            <input type="checkbox" className="justify-self-start" checked={!!clip.muted} disabled={disabled} aria-label="Muted" onChange={(e) => set('muted', e.target.checked || undefined, e.target.checked ? 'Mute clip' : 'Unmute clip')} />
          </Row>
          {(['fadeInCurve', 'fadeOutCurve'] as const).map((key) =>
            (key === 'fadeInCurve' ? clip.fadeIn : clip.fadeOut) ? (
              <Row key={key} label={key === 'fadeInCurve' ? 'Fade in sound' : 'Fade out sound'} name={key}>
                <select
                  className={field}
                  value={clip[key] ?? 'linear'}
                  disabled={disabled}
                  aria-label={key === 'fadeInCurve' ? 'Fade in curve' : 'Fade out curve'}
                  onChange={(e) => {
                    const curve = e.target.value as VideoFadeCurve;
                    set(key, curve === 'linear' ? undefined : curve, key === 'fadeInCurve' ? 'Change fade in curve' : 'Change fade out curve');
                  }}
                >
                  {VIDEO_FADE_CURVES.map((c) => (
                    <option key={c} value={c}>
                      {VIDEO_FADE_CURVE_LABELS[c]}
                    </option>
                  ))}
                </select>
              </Row>
            ) : null,
          )}
        </>
      )}
      {clip.type === 'text' && (
        <>
          <Row label="Text" name="text">
            <Commit multiline value={clip.text} aria-label="Text" disabled={disabled} onCommit={(raw) => set('text', raw, 'Change text')} />
          </Row>
          <Row label="Colour" name="color">
            {text('color', 'Colour')}
          </Row>
          <Row label="Font size" name="fontSize">
            {number('fontSize', 'Font size', { min: 1, step: 2 })}
          </Row>
          <Row label="Background" name="background">
            {text('background', 'Background')}
          </Row>
        </>
      )}
      {clip.type === 'sequence' && (
        <>
          <Row label="Sequence" name="sequence">
            <span className="truncate" title="A compound clip plays its sequence as one picture and sound; its clips cannot be edited here yet">
              {project.sequences?.find((q) => q.id === clip.sequence)?.name ?? clip.sequence} · from {formatVideoSeconds(clip.in ?? 0)}
            </span>
          </Row>
          <Row label="Muted" name="muted">
            <input type="checkbox" className="justify-self-start" checked={!!clip.muted} disabled={disabled} aria-label="Muted" onChange={(e) => set('muted', e.target.checked || undefined, e.target.checked ? 'Mute clip' : 'Unmute clip')} />
          </Row>
        </>
      )}
      {clip.type === 'effect' && (
        <Row label="Effect" name="effect">
          <span className="truncate text-xs" title="Change its controls in the Effects panel">
            {clip.name ?? clip.effect}
          </span>
        </Row>
      )}
      {clip.type === 'color' && (
        <Row label="Colour" name="color">
          <Commit value={clip.color} aria-label="Colour" disabled={disabled} onCommit={(raw) => raw.trim() && set('color', raw.trim(), 'Change colour')} />
        </Row>
      )}
      <Row label="Transition in" name="transition">
        <select
          className={field}
          value={transition?.type ?? ''}
          disabled={disabled}
          aria-label="Transition"
          onChange={(e) => {
            const type = e.target.value as Exclude<VideoTransitionType, 'effect'> | '';
            // A provider transition's effect (or a luma map) does not carry over to a type that does not take it.
            controller.apply(
              { op: 'set_transition', clip: clip.id, transition: type ? videoTransitionWithType(transition, type, DEFAULT_TRANSITION) : null },
              type ? 'Set transition' : 'Remove transition',
            );
          }}
        >
          <option value="">None</option>
          {VIDEO_TRANSITION_TYPES.filter((t) => t !== 'effect' || transition?.type === 'effect').map((t) => (
            <option key={t} value={t}>
              {t === 'effect' ? `Effect: ${transition?.effect?.name ?? transition?.effect?.effect}` : VIDEO_TRANSITION_LABELS[t]}
            </option>
          ))}
        </select>
      </Row>
      {transition && (
        <Row label="Length (ms)" name="transitionDuration">
          <Commit
            type="number"
            min={1}
            step={100}
            value={String(transition.duration)}
            aria-label="Transition length"
            disabled={disabled}
            onCommit={(raw) => {
              const n = Number(raw);
              if (raw.trim() && Number.isFinite(n) && n > 0) controller.apply({ op: 'set_transition', clip: clip.id, transition: { ...transition, duration: n } }, 'Change transition length');
            }}
          />
        </Row>
      )}
      {transition?.type === 'luma-map' && <LumaControls controller={controller} clip={clip} transition={transition} disabled={disabled} />}
      {transition && videoTransitionHasDirection(transition.type) && (
        <Row label="Direction" name="transitionDirection">
          <select
            className={field}
            value={transition.direction ?? 'right'}
            disabled={disabled}
            aria-label="Transition direction"
            onChange={(e) => controller.apply({ op: 'set_transition', clip: clip.id, transition: { ...transition, direction: e.target.value as VideoWipeDirection } }, 'Change transition direction')}
          >
            {VIDEO_WIPE_DIRECTIONS.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </Row>
      )}
      {transition && (
        <Row label="Transition sound" name="transitionAudioCurve">
          <select
            className={field}
            value={videoTransitionAudioCurve(transition)}
            disabled={disabled}
            aria-label="Transition sound curve"
            onChange={(e) => {
              const { audioCurve: _, ...rest } = transition;
              const curve = e.target.value as VideoFadeCurve;
              // The type's own default is stored as no curve, so it follows the type if that changes.
              const next = curve === videoTransitionAudioCurve(rest) ? rest : { ...rest, audioCurve: curve };
              controller.apply({ op: 'set_transition', clip: clip.id, transition: next }, 'Change transition sound');
            }}
          >
            {VIDEO_FADE_CURVES.map((c) => (
              <option key={c} value={c}>
                {VIDEO_FADE_CURVE_LABELS[c]}
              </option>
            ))}
          </select>
        </Row>
      )}
      <ClipCameraMoves controller={controller} clip={clip.id} />
    </div>
  );
}
