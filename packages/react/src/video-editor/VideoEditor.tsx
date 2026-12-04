import React, { useEffect, useState } from 'react';
import type { VideoClipHighlight, VideoEditorController, VideoEditorOptions } from '@pixerate/editor/video-editor';
import type { EffectProvider } from '@pixerate/editor/effects';
import { useEffects } from '../effects';
import { VideoEffectsPanel } from './VideoEffectsPanel';
import { ClipInspector } from './ClipInspector';
import { VideoFrameStylePanel } from './VideoFrameStylePanel';
import { VideoMotionBlurPanel } from './VideoMotionBlurPanel';
import { VideoAutoZoomPanel } from './VideoAutoZoomPanel';
import { VideoCursorPanel } from './VideoCursorPanel';
import { VideoKeystrokePanel } from './VideoKeystrokePanel';
import { VideoCaptionPanel } from './VideoCaptionPanel';
import { VideoLayoutPanel } from './VideoLayoutPanel';
import { VideoRegionMaskPanel } from './VideoRegionMaskPanel';
import { VideoSpeedUpPanel } from './VideoSpeedUpPanel';
import { videoClipCanHaveCursor, videoClipCanHaveRegions, videoClipCanSpeedUp, videoClipHasInputEvents, videoClipHasKeyEvents, videoCaptionSourceTracks, videoCaptionTracks, videoProjectCanHaveLayouts } from '@pixerate/editor/video-editor';
import { MediaBin } from './MediaBin';
import { TranscriptPanel } from './TranscriptPanel';
import { TranscriptEditor } from './TranscriptEditor';
import { EditPlanPreview } from './EditPlanPreview';
import { useVideoEditor } from './useVideoEditor';
import { VideoPreview } from './VideoPreview';
import { VideoScopes } from './VideoScopes';
import { VideoTimeline } from './VideoTimeline';
import type { AgentPlayback } from '@pixerate/editor/tools';
import { VideoTransport } from './VideoTransport';

export interface VideoEditorProps {
  /** The controller to edit. Without it one is created from `options` for the component's lifetime. */
  controller?: VideoEditorController;
  /** Options for the controller created when `controller` is not given. */
  options?: VideoEditorOptions;
  /**
   * Show the editing UI: the media bin's imports, the transport's edit buttons, timeline dragging
   * and track toggles, and the clip inspector (default true). False also makes the project read-only
   * while mounted.
   */
  editable?: boolean;
  /** Timeline zoom in pixels per second (with `onPxPerSecondChange` the host owns it). */
  pxPerSecond?: number;
  onPxPerSecondChange?: (pxPerSecond: number) => void;
  /** Canvas pixels per frame pixel for the preview (see `<VideoPreview resolution>`). */
  resolution?: number;
  /** List the project's issues under the timeline (default true). */
  showIssues?: boolean;
  /** Show the transcript panel for editing by text (default true). */
  showTranscript?: boolean;
  /**
   * How the transcript is shown: `panel` (default) is `<TranscriptPanel>`, which also loads
   * transcript files; `editor` marks fillers, pauses and stutters and plans cleanups for review
   * (`<TranscriptEditor>`).
   */
  transcriptMode?: 'editor' | 'panel';
  /** Show colour scopes (histogram, luma waveform, vectorscope) of the preview under it (default false). */
  showScopes?: boolean;
  /**
   * An effects provider (see `@pixerate/editor/effects`), registered with the controller while
   * mounted: clip effects, effect transitions and effect clips, with the effects panel. Optional:
   * without one the editor is as before (effects in a project show as placeholders).
   */
  effects?: EffectProvider | null;
  /** Show the effects panel (default: when a provider is given or the project has effects). */
  showEffects?: boolean;
  className?: string;
  /** Agent playback on the timeline (see `<VideoTimeline playback>`; default: the nearest `AgentPlaybackProvider`). */
  playback?: AgentPlayback | null;
  /** Bring the editor on screen (switch to its tab) before the agent acts. */
  onPlaybackReveal?: () => void | Promise<void>;
}

/**
 * A whole non-linear video editor for a `VideoEditorController`: the media bin, the preview, the
 * transport, the timeline and the clip inspector, with the project's issues listed under the
 * timeline. Every edit is one undo step; the controller's agent tools edit the same project.
 */
export function VideoEditor({ controller: given, options, editable = true, pxPerSecond, onPxPerSecondChange, resolution, showIssues = true, showTranscript = true, transcriptMode = 'panel', showScopes = false, effects, showEffects, className = '', playback, onPlaybackReveal }: VideoEditorProps) {
  const { controller, state } = useVideoEditor(given ?? options ?? {});
  useEffects(controller, effects);
  const [highlights, setHighlights] = useState<VideoClipHighlight[]>([]);
  const effectsShown = showEffects ?? !!(state.effectsProvider || state.project.tracks.some((t) => t.clips.some((c) => c.type === 'effect' || c.type === 'adjustment' || c.effects?.length || c.transition?.type === 'effect')));
  useEffect(() => {
    if (editable) return;
    const was = controller.getState().readOnly;
    controller.setReadOnly(true);
    return () => controller.setReadOnly(was);
  }, [controller, editable]);
  const { issues } = state;
  const issueList = showIssues && issues.length > 0 && (
    <ul className="space-y-0.5 text-xs" aria-label="Video issues" data-video-issues="">
      {issues.map((issue, i) => (
        <li key={i} className={issue.severity === 'error' ? 'text-red-500' : issue.severity === 'warning' ? 'text-amber-500' : 'text-muted-foreground'} data-issue={issue.code}>
          {issue.message}
        </li>
      ))}
    </ul>
  );
  return (
    <div className={`flex flex-col gap-3 ${className}`} data-video-editor="">
      <div className={`grid gap-3 ${editable ? 'lg:grid-cols-[16rem_minmax(0,1fr)_18rem]' : ''}`}>
        {editable && <MediaBin controller={controller} className="min-w-0" />}
        <div className="flex min-w-0 flex-col gap-2">
          <VideoPreview controller={controller} resolution={resolution} className="rounded-md border border-border" />
          <VideoTransport controller={controller} editable={editable} />
          {showScopes && <VideoScopes controller={controller} />}
        </div>
        {editable && (
          <div className="flex min-w-0 flex-col gap-3">
            <ClipInspector controller={controller} className="min-w-0" />
            {effectsShown && <VideoEffectsPanel controller={controller} className="min-w-0" />}
            {state.selection.length === 1 && videoClipCanSpeedUp(state.project, state.selection[0]) && (
              <details className="rounded-md border border-border p-2" data-speed-up-section="">
                <summary className="cursor-pointer text-xs font-medium">Speed up dead time</summary>
                <VideoSpeedUpPanel controller={controller} clip={state.selection[0]} onHighlightsChange={setHighlights} className="mt-2" />
              </details>
            )}
            {state.selection.length === 1 && videoClipHasInputEvents(state.project, state.selection[0]) && (
              <details className="rounded-md border border-border p-2" data-auto-zoom-section="" open>
                <summary className="cursor-pointer text-xs font-medium">Zoom on clicks</summary>
                <VideoAutoZoomPanel controller={controller} clip={state.selection[0]} className="mt-2" />
              </details>
            )}
            {state.selection.length === 1 && videoClipCanHaveCursor(state.project, state.selection[0]) && (
              <details className="rounded-md border border-border p-2" data-cursor-section="">
                <summary className="cursor-pointer text-xs font-medium">Cursor</summary>
                <VideoCursorPanel controller={controller} clip={state.selection[0]} className="mt-2" />
              </details>
            )}
            {state.selection.length === 1 && videoClipHasKeyEvents(state.project, state.selection[0]) && (
              <details className="rounded-md border border-border p-2" data-keystrokes-section="">
                <summary className="cursor-pointer text-xs font-medium">Keystrokes</summary>
                <VideoKeystrokePanel controller={controller} clip={state.selection[0]} className="mt-2" />
              </details>
            )}
            {state.selection.length === 1 && videoClipCanHaveRegions(state.project, state.selection[0]) && (
              <details className="rounded-md border border-border p-2" data-regions-section="">
                <summary className="cursor-pointer text-xs font-medium">Hide and highlight</summary>
                <VideoRegionMaskPanel controller={controller} clip={state.selection[0]} className="mt-2" />
              </details>
            )}
            {(videoCaptionSourceTracks(state.project).length > 0 || videoCaptionTracks(state.project).length > 0) && (
              <details className="rounded-md border border-border p-2" data-captions-section="">
                <summary className="cursor-pointer text-xs font-medium">Captions</summary>
                <VideoCaptionPanel controller={controller} className="mt-2" />
              </details>
            )}
            {videoProjectCanHaveLayouts(state.project) && (
              <details className="rounded-md border border-border p-2" data-layout-section="">
                <summary className="cursor-pointer text-xs font-medium">Screen and camera layout</summary>
                <VideoLayoutPanel controller={controller} className="mt-2" />
              </details>
            )}
            <details className="rounded-md border border-border p-2" data-frame-style-section="">
              <summary className="cursor-pointer text-xs font-medium">Frame style</summary>
              <VideoFrameStylePanel controller={controller} className="mt-2" />
            </details>
            <details className="rounded-md border border-border p-2" data-motion-blur-section="">
              <summary className="cursor-pointer text-xs font-medium">Motion blur</summary>
              <VideoMotionBlurPanel controller={controller} className="mt-2" />
            </details>
          </div>
        )}
      </div>
      <VideoTimeline controller={controller} editable={editable} highlights={highlights} pxPerSecond={pxPerSecond} onPxPerSecondChange={onPxPerSecondChange} playback={playback} onPlaybackReveal={onPlaybackReveal} />
      <EditPlanPreview controller={controller} editable={editable} />
      {showTranscript && (transcriptMode === 'editor' ? <TranscriptEditor controller={controller} editable={editable} /> : <TranscriptPanel controller={controller} editable={editable} />)}
      {issueList}
    </div>
  );
}
