<script lang="ts">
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
  import { videoEditorStateOf } from './createVideoEditor.svelte.js';

  /**
   * Captions from the transcript (#557): generates a caption track from a track's transcribed media
   * (through every cut, speed change and ramp), edits its style (font, size, position, box, the
   * word-by-word reveal) and its line-breaking rules, lists the captions for quick fixes, says when
   * the transcript or the cut has changed since they were made, and exports SubRip or WebVTT as text
   * and a download. Each action is one undo step. Agents use `generate_video_captions`,
   * `set_video_caption_style`, `edit_video_caption` and `export_video_captions`.
   */
  interface Props {
    controller: VideoEditorController;
    /** The caption track to work on (default: the project's first caption track, or a new one). */
    track?: string;
    class?: string;
  }

  let { controller, track: trackId = undefined, class: className = '' }: Props = $props();
  const view = videoEditorStateOf(() => controller);
  const project = $derived(view.current.project);
  const readOnly = $derived(view.current.readOnly);
  let message = $state<string | null>(null);
  // Before there is a caption track the style is a draft, used by the first generation.
  let draft = $state<VideoCaptionStyle>({});
  let format = $state<VideoCaptionFormat>('srt');
  let exported = $state<string | null>(null);
  let source = $state<string | undefined>(undefined);
  const tracks = $derived(videoCaptionTracks(project));
  const track = $derived(trackId ? tracks.find((t) => t.id === trackId) : tracks[0]);
  const sources = $derived(videoCaptionSourceTracks(project));
  const chosen = $derived(source ?? track?.captions?.source ?? sources[0]);
  const style = $derived(resolveVideoCaptionStyle(track?.captions ?? draft));
  const captions = $derived(track ? videoCaptionClips(track) : []);
  const stale = $derived(track ? videoCaptionsStale(project, track.id) : { stale: false });
  const field = 'h-6 min-w-0 rounded border border-border bg-background px-1 text-xs';
  const row = 'grid grid-cols-[5.5rem_minmax(0,1fr)] items-center gap-2';
  const button = 'h-7 rounded border border-border bg-background px-2 text-xs font-medium hover:bg-muted disabled:opacity-50';
  const L = VIDEO_CAPTION_LIMITS;

  function change(patch: Record<string, unknown>, label: string) {
    try {
      if (!track) {
        draft = mergeVideoCaptionStyle($state.snapshot(draft) as VideoCaptionStyle, patch);
        message = null;
        return;
      }
      const r = controller.apply(videoCaptionStyleEdits(project, patch, track.id).edits, label);
      message = r.ok ? null : r.error;
    } catch (e) {
      message = (e as Error).message;
    }
  }
  function generate() {
    try {
      const plan = videoCaptionEdits(project, { source: chosen, track: track?.id ?? trackId, patch: track ? {} : { ...($state.snapshot(draft) as VideoCaptionStyle) } });
      const r = controller.apply(plan.edits, plan.removed.length ? 'Regenerate captions' : 'Add captions');
      const n = plan.plan.captions.length;
      message = r.ok ? `${n} caption${n === 1 ? '' : 's'} from ${plan.plan.words} words.` : r.error;
      if (r.ok) {
        draft = {};
        exported = null;
      }
    } catch (e) {
      message = (e as Error).message;
    }
  }
  function editText(id: string, text: string, was: string) {
    if (text.trim() === was) return;
    try {
      const r = controller.apply(videoEditCaptionEdit(project, id, { text }).edit, 'Edit caption');
      message = r.ok ? null : r.error;
    } catch (e) {
      message = (e as Error).message;
    }
  }
  function doExport() {
    if (!track) return;
    try {
      exported = exportVideoCaptions(project, track.id, format);
      message = null;
    } catch (e) {
      message = (e as Error).message;
    }
  }
  const num = (raw: string) => (raw.trim() === '' ? null : Number(raw));
</script>

<div class="flex flex-col gap-1.5 text-xs {className}" data-video-captions="">
  <p class="text-[11px] text-muted-foreground">
    {track ? `${captions.length} caption${captions.length === 1 ? '' : 's'} on "${track.name ?? track.id}".` : sources.length ? 'No captions yet.' : 'Attach a transcript to the media to make captions.'}
  </p>
  {#if stale.stale}
    <p class="text-[11px] text-amber-600" data-captions-stale="">The transcript or the cut changed since these captions were made: regenerate to reflow them.</p>
  {/if}
  {#if sources.length > 1}
    <label class={row}>
      <span class="text-muted-foreground">From track</span>
      <select class={field} aria-label="Caption source" disabled={readOnly} value={chosen} onchange={(e) => (source = e.currentTarget.value)}>
        {#each sources as s (s)}<option value={s}>{project.tracks.find((t) => t.id === s)?.name ?? s}</option>{/each}
      </select>
    </label>
  {/if}
  <label class={row}>
    <span class="text-muted-foreground">Reveal</span>
    <select class={field} aria-label="Caption reveal" disabled={readOnly} value={style.reveal} onchange={(e) => change({ reveal: e.currentTarget.value }, 'Change caption reveal')}>
      {#each VIDEO_CAPTION_REVEALS as r (r)}<option value={r}>{VIDEO_CAPTION_REVEAL_LABELS[r]}</option>{/each}
    </select>
  </label>
  {#if style.reveal === 'word'}
    <label class={row}>
      <span class="text-muted-foreground">Words</span>
      <select class={field} aria-label="Word entrance" disabled={readOnly} value={style.wordEntrance} onchange={(e) => change({ wordEntrance: e.currentTarget.value }, 'Change word entrance')}>
        {#each VIDEO_CAPTION_WORD_ENTRANCES as w (w)}<option value={w}>{VIDEO_CAPTION_WORD_ENTRANCE_LABELS[w]}</option>{/each}
      </select>
    </label>
    <label class={row}>
      <span class="text-muted-foreground">Line grows</span>
      <select class={field} aria-label="Line growth" disabled={readOnly} value={style.lineGrowth} onchange={(e) => change({ lineGrowth: e.currentTarget.value }, 'Change line growth')}>
        {#each VIDEO_CAPTION_LINE_GROWTHS as g (g)}<option value={g}>{VIDEO_CAPTION_LINE_GROWTH_LABELS[g]}</option>{/each}
      </select>
    </label>
  {/if}
  <label class={row}>
    <span class="text-muted-foreground">Position</span>
    <select class={field} aria-label="Caption position" disabled={readOnly} value={style.anchor} onchange={(e) => change({ anchor: e.currentTarget.value }, 'Move captions')}>
      {#each VIDEO_TEXT_ANCHORS as a (a)}<option value={a}>{VIDEO_TEXT_ANCHOR_LABELS[a]}</option>{/each}
    </select>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Size / margin</span>
    <span class="flex items-center gap-1">
      {#key style.fontSize}
        <input class="{field} w-full" type="number" min={L.fontSize.min} max={L.fontSize.max} step="2" aria-label="Caption size" disabled={readOnly} value={style.fontSize} onblur={(e) => change({ fontSize: num(e.currentTarget.value) }, 'Resize captions')} />
      {/key}
      {#key style.margin}
        <input class="{field} w-full" type="number" min={L.margin.min} max={L.margin.max} step="4" aria-label="Caption margin" disabled={readOnly} value={style.margin} onblur={(e) => change({ margin: num(e.currentTarget.value) }, 'Change caption margin')} />
      {/key}
    </span>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Font</span>
    {#key style.fontFamily}
      <input class={field} aria-label="Caption font" disabled={readOnly} value={style.fontFamily} onblur={(e) => change({ fontFamily: e.currentTarget.value.trim() || null }, 'Change caption font')} />
    {/key}
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Colours</span>
    <span class="flex items-center gap-1">
      {#if /^#[0-9a-f]{6}$/i.test(style.color)}
        <input class={field} type="color" aria-label="Caption text colour" disabled={readOnly} value={style.color} onchange={(e) => change({ color: e.currentTarget.value }, 'Change caption colour')} />
      {/if}
      {#key style.background}
        <input class="{field} flex-1" aria-label="Caption box colour" placeholder="none" disabled={readOnly} value={style.background} onblur={(e) => change({ background: e.currentTarget.value.trim() || null }, 'Change caption box')} />
      {/key}
    </span>
  </label>
  <label class={row}>
    <span class="text-muted-foreground">Line length</span>
    <span class="flex items-center gap-1">
      {#key style.maxChars}
        <input class="{field} w-full" type="number" min={L.maxChars.min} max={L.maxChars.max} aria-label="Caption max characters" disabled={readOnly} value={style.maxChars} onblur={(e) => change({ maxChars: num(e.currentTarget.value) }, 'Change caption line length')} />
      {/key}
      <select class="{field} w-full" aria-label="Caption lines" disabled={readOnly} value={String(style.maxLines)} onchange={(e) => change({ maxLines: Number(e.currentTarget.value) }, 'Change caption lines')}>
        <option value="1">1 line</option>
        <option value="2">2 lines</option>
      </select>
    </span>
  </label>
  <label class="flex items-center gap-2">
    <input type="checkbox" aria-label="Speaker labels" disabled={readOnly} checked={style.speakerLabels} onchange={(e) => change({ speakerLabels: e.currentTarget.checked || null }, 'Change speaker labels')} />
    <span>Name the speaker when it changes</span>
  </label>
  <button type="button" class={button} disabled={readOnly || !sources.length} onclick={generate} data-generate-captions="">
    {track ? 'Regenerate captions' : 'Generate captions'}
  </button>
  {#if track}<p class="text-[11px] text-muted-foreground">Line length, lines and speaker labels apply when you regenerate.</p>{/if}
  {#if captions.length}
    <ol class="flex max-h-48 flex-col gap-1 overflow-y-auto" aria-label="Captions" data-caption-list="">
      {#each captions as c (c.id)}
        <li class="grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-1" data-caption={c.id}>
          <button type="button" class="text-left text-[11px] tabular-nums text-muted-foreground hover:underline" onclick={() => controller.seek(c.start)}>{formatVideoSeconds(c.start)}</button>
          {#key c.text}
            <textarea class="min-h-6 min-w-0 resize-y rounded border border-border bg-background px-1 text-xs" rows={c.text.split('\n').length} aria-label="Caption {c.id}" disabled={readOnly} value={c.text} onblur={(e) => editText(c.id, e.currentTarget.value, c.text)}></textarea>
          {/key}
        </li>
      {/each}
    </ol>
  {/if}
  {#if track}
    <div class="flex items-center gap-1">
      <select class={field} aria-label="Caption format" value={format} onchange={(e) => ((format = e.currentTarget.value as VideoCaptionFormat), (exported = null))}>
        {#each VIDEO_CAPTION_FORMATS as f (f)}<option value={f}>{f === 'srt' ? 'SubRip (.srt)' : 'WebVTT (.vtt)'}</option>{/each}
      </select>
      <button type="button" class={button} onclick={doExport} data-export-captions="">Export</button>
      {#if exported !== null}
        <a class="text-xs underline" href="data:text/{format === 'vtt' ? 'vtt' : 'plain'};charset=utf-8,{encodeURIComponent(exported)}" download="captions.{format}" data-download-captions="">Download</a>
      {/if}
    </div>
  {/if}
  {#if exported !== null}
    <textarea class="h-24 rounded border border-border bg-background p-1 font-mono text-[11px]" readonly aria-label="Exported captions" value={exported}></textarea>
  {/if}
  {#if message}<p class="text-[11px] text-muted-foreground" role="status">{message}</p>{/if}
</div>
