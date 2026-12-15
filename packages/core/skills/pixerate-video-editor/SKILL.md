---
name: pixerate-video-editor
description: How to edit video projects in the Pixerate non-linear video editor through its agent tools - adding video, audio and image assets, building a rough cut on video and audio tracks, inserting, overwriting, moving, trimming, splitting and ripple-deleting clips, slip, slide and roll edits, lift and extract of a time range, razor cuts across tracks, sync-locked tracks, keyframed opacity, volume and transform, closing gaps, titles and colour clips, captions with SRT and VTT export, fades, volume and speed, crossfade, dip, wipe and luma-map transitions, J and L cuts, markers, checking the project, adjustment clips over tracks, clip masks, skin-tone protected LUTs, edit plans for review, provider effects (clip effects, effect clips, effect transitions), screen and camera layouts, rendering frames and contact sheets, and exporting ffmpeg or a CMX 3600 EDL. Use when video tools such as get_video_project, add_video_clip or edit_video are available, or when asked to cut, trim, assemble or export footage on a timeline.
---

# Pixerate video editor

A project is plain JSON: frame size, `fps`, a background, **assets** (video, audio or image
files with a `src` and, for video and audio, a `duration`), **tracks** listed top to bottom
(video tracks hold media, titles and colour clips; audio tracks hold sound; an earlier video
track draws over a later one), and **markers**. A clip has a `start` and `duration` on the
timeline; a media clip also has an `in` point into its asset, `speed`, `volume`, `muted`;
every clip can have `fadeIn`, `fadeOut`, `opacity`, `fit` and `transform`, and a
`transition` from the clip that ends where it starts on the same track.

A project may also hold nested **sequences** (`{ id, name, tracks }`, their own timeline from 0).
A **compound clip** (`type: "sequence"`, `sequence`, `in`) plays a stretch of one as a single
picture and a single sound: its opacity, transform, blend, grade, LUT, fades, transitions and
animations apply to the sequence's composite, and its `volume`, `muted` and fades to the
sequence's mix. Compound clips play at normal speed (no `speed` or ramp), and the clips inside a
sequence can be read (`list_video_sequences`) but not edited yet.

All times are milliseconds on the timeline (or into the source for `in`). The single-edit and
read tools also take a time as a string, read at the project's `fps`: seconds (`"12.5s"`),
frames (`"300f"`), SMPTE timecode as `get_video_frame` returns it (`"00:00:12:05"`, `;05` for
drop-frame at 29.97 / 59.94) or clock time (`"00:00:12.500"`); offsets (`delta`) may be signed
(`"-12f"`). Use frames or timecode to land exactly on a frame; `edit_video` ops take numbers only. Ids: tracks look
like `v1` / `a1`, clips like `c1`, markers `m1`; you may set your own ids when adding. Read
them from `get_video_project`; never invent them.

For errors, namespaced tool names and undo conventions, see `pixerate-agent-tools`.

## Workflow skills

For these jobs, load the workflow skill too: it has the method, the checks between steps and the pitfalls, and uses the tools below.

- `pixerate-talking-head-edit`: dialogue cleanup by transcript: fillers, pauses, stutters.
- `pixerate-bgm-alignment`: cutting to the beat, ducking music under speech, loudness.
- `pixerate-video-social-cut`: vertical reframes, the hook first, platform lengths, titles in the safe area.
- `pixerate-video-colour-grade`: correct and match shots, one look on an adjustment clip, LUTs and skin.
- `pixerate-video-montage`: selects on the beat, pacing, transitions, music and the ending.
- `pixerate-video-screen-demo`: screen recordings: zooms on clicks, dead time sped up, a frame style, export.
- `pixerate-video-review`: pre-delivery quality review — timeline checks, gaps, style, contact sheets, scopes and caption verification.

## Working method

1. **Read.** `get_video_project` for settings, assets, tracks, clips (with end and source range), a summary of each nested sequence, markers and
   issues. When there are compound clips, `list_video_sequences` shows what they contain. Set frame size and `fps` first with `set_video_settings` if
   the project is new; changing them later shifts frame-based limits.
2. **Bring in media.** `add_video_asset` for each file with `kind`, `src` and the source `duration` (without it trims cannot be checked and
   `check_video_project` warns `unknown-duration`). Give `poster` for video so rendered frames show a picture.
3. **Mark structure.** `add_video_marker` at beats, sections or review notes; clip edges snap to markers in the UI and markers make `seek_video`
   targets.
4. **Assemble in one batch.** Use `edit_video` for a rough cut: `add_asset`, `add_track`, then `add_clip` ops in order, with explicit clip ids so
   later ops (trim, transition) can name them. Run it with `dry_run: true` first; the error names the failing op.
5. **Refine** with the single tools: `trim_video_clip`, `split_video_clip`, `move_video_clip`, `update_video_clip`, `set_video_transition`,
   `delete_video_clips` / `close_video_gaps`; for timing between shots use the trim modes an editor would: `roll_video_edit` (move a cut),
   `slip_video_clip` (change what a shot shows), `slide_video_clip` (move a shot between its neighbours); for a whole stretch, `split_video_at`,
   `lift_video_range` or `extract_video_range`. Animate opacity, volume or position with `set_video_keyframes`.
6. **Cut by text** when the media has speech: `set_video_transcript` for each spoken asset (or
   check `transcriptWords` in `get_video_project`), `get_video_transcript` to read the edit, then
   `find_video_fillers`, `find_video_pauses` or `find_video_transcript_text` and pass the ranges
   you want gone to `remove_video_ranges` in one call. Re-read the transcript afterwards: every
   time after a cut has moved.
   For a screen recording with input events (pointer, clicks, keys), attach them with
   `set_video_asset_events` (or check `inputEvents` in `get_video_project`), then
   `get_video_asset_events` with `clip` or `track` and `kinds: ["click", "key"]` to see where
   on the timeline the person clicked and typed: places to zoom in, speed up typing or cut idle
   stretches. `plan_video_speed_ups` turns typing and idle stretches (or silences and pauses)
   into a speed ramp for review; then `plan_video_auto_zooms` turns the clicks into zooms,
   `set_video_cursor_style` draws a smooth, larger cursor with click effects from the pointer,
   `generate_video_keystroke_overlays` shows the shortcuts pressed, and `add_video_region_mask`
   blurs secrets (`sensitive`) or dims all but one area (`highlight`).
7. **Check.** `check_video_project` and fix every error and warning; `find_video_gaps` for
   unintended black or silence. With a house style (`get_style` with `domain: "video-editor"`),
   run `check_video_style`; `fix_video_style` applies the house frame rate, title sizes and
   transitions as one undo step.
8. **Look and listen.** `get_video_frame` at cuts and transitions for layers and audio gains as
   numbers; `render_video_frame` with `times` for a contact sheet of the sequence. Render
   after a batch, not after every edit.
9. **Export** when asked: `export_video_ffmpeg` (a command to run, not a render) or
   `export_video_edl` (one track) for finishing elsewhere. Read the returned notes. For a
   delivery loudness, have the host run `export_video_loudness_measure` first and pass what it
   prints as `loudness.measured`; one pass (`loudness` without `measured`) is fine for a draft.
10. **Plan first when the user should see it.** For anything big or judgement-heavy (a rough cut,
    a cleanup, cutting to music), propose it with `plan_video_edits` (or a `plan_*` tool from
    the dialogue and music skills) instead of applying it: the project does not change, the
    editor shows the plan with its length change and the stretches it cuts, and you apply it
    with `apply_video_edit_plan` once the user agrees (or `discard_video_edit_plan`).
    `list_video_edit_plans` shows what is waiting and whether the project changed since.
11. **Effects** (only when the host registered an effects provider; `search_effects` says
    `available: false` otherwise): `search_effects` with a `use`, then `describe_effect` for its
    controls, then `apply_effect` (filters and overlays on a clip), `set_video_effect_transition`
    or `add_video_effect_clip` (generators and titles). Tune with `update_effect` and
    `set_video_effect_keyframes`; check with `get_video_frame` (layers list `effects`) and
    `list_applied_effects`. **An effect along a path** (a beam along a border, a trail, words
    written on): `search_effects` with `accepts: ["path"]`, add it as a clip or clip effect, then
    `set_video_effect_path` with frame `points`, path data `d`, a clip's `mask` outline or `text`.
12. **Camera moves** (a provider with camera moves, such as Flair): a clip is the shot.
    `list_video_camera_moves` with a `role`, then `set_clip_camera_move`: `transition` moves
    from `from` to `framing` from the clip's start (a glide, whip pan, punch zoom); `hold`
    plays across the rest of the clip at `framing` (a Ken Burns drift on a still). The moves are
    baked into the clip's x, y, scale and rotation keys at the project's fps, two keys at a cut,
    so the preview and exports play them without the provider. Check with `get_video_frame`.
13. **Sequence templates** (a provider with templates): for a ready-made opening, reveal or
    countdown, `list_templates`, then `describe_template` for its slots, then `fill_template`
    with `values` (start from its `exampleValues`) and `at`. It lands on new tracks above the
    others as one undo step: each shot's bottom layer on a base track carrying the shot's
    transition, other layers as effect, picture and text clips by role. Open slots come back as
    grey placeholder clips (`placeholders`); put the real picture over one with
    `add_video_asset` and `add_video_clip` in `overwrite` mode. Camera moves are not carried
    over: add them with `set_clip_camera_move`.

## Best practices

- **Cut on action.** Place a cut during a movement (a turn, a door opening) so continuity of motion hides it; `split_video_clip` at the action, then
  trim the outgoing and incoming sides.
- **Avoid jump cuts.** Two consecutive shots of the same subject from nearly the same framing read as a glitch. Change angle or size, cover the cut
  with B-roll on a higher video track, or make it deliberate.
- **J and L cuts.** Let sound lead or trail the picture: put the media's sound on an audio track (a clip of the same video asset), mute the video clip
  (`muted: true`), and then `roll_video_edit` the audio cut earlier (J) or later (L) than the picture cut. This smooths dialogue and scene changes.
- **Transitions sparingly.** A straight cut is the default. Use `crossfade` for passage of time or a soft scene change, `dip` (to black, or a `color`)
  for a section break, `wipe` rarely. Keep them short (300-1000 ms). `push` and `slide` suit graphics, montages and social edits more than drama;
  `iris` is a stylised period or comic effect. `luma-map` reveals through a grey map: start from a `preset` (`noise-dissolve` organic, `soft-wipe`, `ink-bleed`
  with a dark edge, `radial-border-wipe` with a ring; `list_video_transition_presets`) and tune `luma` (`softness`, `borderWidth` 0.02-0.05 for a line, `borderColor`);
  an image map needs an image asset. Every type but `dip` needs handles: half the duration of unused media past the cut on both clips; `dip` needs none.
- **Elastic titles and templates.** A title, provider effect, colour or adjustment clip that will be trimmed or extended keeps its keyed entrance and exit with `set_video_clip_stretch` (the `intro` and `outro` ms to protect at its current length): trims then stretch only the middle of its keys and effect time, and a start trim refits the template; below `intro + outro` both ends squeeze alike (`stretch-compressed`). `animateIn` / `animateOut` are fixed-length and the exit is pinned to the out point unless `set_video_clip_exit_time` holds it (`clear_video_clip_exit_time` pins it again). A title made for one frame shape and used in others takes `reference: { width, height }` (`update_video_clip`): `fontSize` and `margin` scale by min(width ratio, height ratio). `get_video_project` reports `elastic`, `exit` and `layoutScale`.
- **Insert vs overwrite.** `add_video_clip` and `move_video_clip` take `mode`: `refuse` (default; the error names the next free place), `overwrite` (replace
  what is underneath, like an overwrite edit) or `insert` (push later material along). Use `ripple: true` on trim and delete, and `extract_video_range` rather
  than `lift_video_range`, to keep everything after the edit in sync with no gap. Ripple and insert move every unlocked sync-locked track, so dialogue and its
  picture stay together; turn `syncLocked` off with `update_video_track` for a music bed that should stay put.
- **Trim with the right tool.** To change *when* a cut happens without moving anything else,
  `roll_video_edit`; to change *which* moment a shot shows, `slip_video_clip`; to move a shot
  earlier or later between two others, `slide_video_clip`. All three keep the timeline
  gapless and report the delta they actually applied (clamped to available media).
- **Keyframes sparingly.** Use `set_video_keyframes` for a push-in (`scale` 1 to 1.1 over the shot), a duck under dialogue (`volume`), or a fade that is not at
  an edge; ease (`ease-in-out`) rather than linear for motion. Simple fades at the clip edges are `fadeIn` / `fadeOut`. For camera moves, push-ins, zooms and
  pops prefer a spring ease (`{ "spring": "gentle" }` for a soft settle, `"quick"` for a snap, `"bouncy"` for a playful overshoot) over a bezier: it moves like
  a physical camera and still lands on the next key. Keep springs off `volume` and speed ramps. The same goes for a provider camera move in
  (`set_clip_camera_move` `ease`) and a title's `animateIn` / `animateOut` (`ease`): a `pop` or `zoom` with `{ "spring": "quick" }` lands crisply; save `bouncy`
  for playful work.
- **Tighten dialogue by text first.** With a transcript, remove fillers and pauses with the find
  tools and one `remove_video_ranges`; review the fillers list first (a "you know" can be
  meant). Keep 150-300 ms around words (`keep`) so speech breathes. Without a transcript, use the
  sound itself, below.
- **Screen recordings: read the input, not the pixels.** Clicks and key presses are exact; find them with `get_video_asset_events` (`clip` or `track` for
  timeline times, `kinds: ["click", "key"]`, since pointer moves are many) instead of guessing from frames. Events are kept in the source, so they stay right
  through trims, speed changes and ramps: re-read after an edit rather than shifting times yourself. Times are ms of the recording and positions its pixels; a
  recorder that logs seconds or screen points needs converting before `set_video_asset_events` (its `warning` and `events-out-of-range` say when positions look
  wrong).
- **Zoom on clicks with a plan, not by hand.** `plan_video_auto_zooms` on the recording's clip proposes a zoom per click (merged when close), springing in
  `leadInMs` before it, holding `holdMs`, easing out, and kept inside the picture. Show the user its `zooms`, apply with `apply_video_edit_plan`; to drop one,
  change its level or centre it elsewhere, discard and plan again with `overrides` by zoom id. Zoom 1.5-2 for a full-screen app, 2.5-3 for small controls. Speed
  up dead time first: the planner maps clicks through cuts and ramps, but its keys are in clip time, and a speed ramp added afterwards does not move them (cuts
  with `remove_video_ranges` do keep them on their frames). A clip whose scale, x or y is already keyed is refused: remove those keys first, or
  `remove_video_keyframes` and plan again after a re-time.
- **Draw the cursor from the pointer.** `set_video_cursor_style` draws a smoothed cursor with click effects from the asset's pointer events: `size` 1.5-2 at
  1080p, `smoothing` medium (`none` in `smoothingRanges` for precise drags), `idleHideMs` 1500-3000, `loopMs` for loops, `shake` 3-6 for a shaky hand. Clicks
  stay exactly on the raw position; check with `preview_video_cursor_path`. The recorded cursor cannot be removed (both show), and the plain ffmpeg export
  leaves the drawn one out with a note: render frames to keep it.
- **Hide secrets, draw attention.** Scrub the recording for anything private (emails, API keys, tokens, names, customer data) and cover each with
  `add_video_region_mask` kind `sensitive`: bounds in the recording's pixels with a margin of 10-20 px, `from` a few frames before it appears and `to` after
  it goes, `blur` or `pixelSize` at least the text's height. Regions are in source time and pixels, so they follow zooms, speed-ups and cuts; give `keys` when
  the secret scrolls. Check with `render_video_frame` at its first and last moments; the ffmpeg export covers a moving region's whole path. `highlight` (dim
  0.4-0.7) points at one panel for a few seconds; keep highlights apart in time. A blur never removes a secret from the source file.
- **Caption from the transcript, never by hand.** Finish the cut first, then `generate_video_captions` (it maps words through trims, speed, ramps
  and cuts). Fix a misheard word in the transcript (it survives regeneration) or one line with `edit_video_caption`; restyle with `set_video_caption_style`.
  After any later cut or transcript change `export_video_captions` says `stale`: regenerate. 32-42 chars × 2 lines landscape, 20-28 × 1 vertical; `reveal: "word"` with `lineGrowth: "center"` survives ffmpeg.
- **Show the shortcuts.** `generate_video_keystroke_overlays` after the re-time and cuts (it
  maps presses through them; regenerate after any later re-time), `hidden` for anything private
  (a password manager's shortcut), `showLetters` only for a typing tutorial; restyle with
  `set_video_keystroke_style`, placing them clear of the action (a corner when it is at the bottom).
- **Speed up or cut.** Dead time can go two ways. Cut it (`remove_video_ranges`, or a cleanup plan) when nothing in it matters: a false start, a long "um", a
  wait between takes, a load screen the viewer has seen before. Speed it up (`plan_video_speed_ups`) when it shows how you got somewhere: typing a command
  (2-3×, still readable), a page loading or a progress bar (6-8×), the pointer travelling to the next control, a pause in a screen demo where the picture keeps
  changing. A speed-up keeps continuity (no jump in the picture) and every click; a cut is shorter. Pick `source` from what you have: `typing` and
  `idle-pointer` need input events, `pauses` a transcript, `silence` only the sound; pass `["typing", "idle-pointer"]` to do a screen recording's dead time in
  one ramp. Review the `ranges` with the user (drop some with `include`), add `muteAbove: 2` when the sound would chatter (ramped sound is stepped), and apply.
  Re-time before you key: the planner refuses clips whose transform, opacity or volume is keyed, because keys are in clip time and would drift off their
  moments; speed up first, then `plan_video_auto_zooms`. A clip that already has a ramp is refused unless `replaceRamp: true` (which rebuilds it from the source
  at normal speed; ranges marked `applied` are fast in the old ramp, so include them again to keep them). For a talking head, where the picture barely changes,
  cut the pauses (`pixerate-talking-head-edit`); speed them up when the picture keeps moving under the narration (a screen demo, a process shot).
- **Tighten dialogue by ear, in numbers.** `find_video_silences` on an interview or voiceover clip lists the pauses in timeline time; extract the long ones
  (keep 150-300 ms either side so speech does not sound clipped: shrink each range before `extract_video_range`, and extract from the last pause back to the
  first, or re-read, because each extract moves what follows). Use `get_video_audio_levels` to find where a line starts before trimming or splitting at it.
- **Speed ramps for emphasis.** Ramp into slow motion just before the moment that matters (a
  jump, a reveal) and back out after it: `set_video_speed_ramp` with a 300-600 ms glide (`toSpeed`)
  rather than a hard change, and slow motion around 0.25-0.5. A freeze frame (1-2 s) suits a
  title or a "that's me" moment; add it with `add_video_freeze_frame`. Ramped sound is stepped
  and silent in freezes, so lay music or effects under ramped shots instead of their own sound.
- **Close gaps.** Unintended gaps play as background colour and silence. `find_video_gaps`, then `close_video_gaps` or ripple deletes. Leave gaps only where you
  want black.
- **Cut on frames.** Put starts, trims and splits on frame boundaries (multiples of 1000 / fps ms; 41.667 at 24 fps, 33.333 at 30). Edits do not round for you.
- **Audio levels.** Dialogue is the reference; keep music under it (volume around 0.2-0.4 under
  speech, more between lines) and avoid gains above 1 that clip. Per-clip `volume` and track
  `volume` multiply. Give every audio clip that starts or ends mid-sound a short `fadeIn` /
  `fadeOut` (10-50 ms) to avoid clicks; fade music beds over 1-3 s. Shape sound fades with
  `fadeInCurve` / `fadeOutCurve`: `equal-power` where two sounds overlap (it keeps loudness
  steady, where linear dips in the middle; transitions' `audioCurve` already defaults to it for
  crossfades and wipes), `exponential` to fade music out to silence
  naturally, `s-curve` for a gentle start and finish. Linear is the default.
- **Delivery loudness.** Normalise the final mix rather than pushing clip volumes: -14 LUFS for
  web and streaming, -16 for podcasts, -23 (EBU R128) or -24 (ATSC) for broadcast, with true
  peaks at or under -1 dBTP. Two passes keep the dynamics; one pass rides the level.
- **Grade in two passes: correct, then look.** First balance each shot so a scene matches
  (`update_video_clip` `grade`: fix exposure and white balance against the best shot, then
  `copy_video_grade` from it to the rest of the scene), then add a look with
  `apply_video_grade_preset` at a modest `amount` (0.3-0.6), or a `.cube` look the user has with
  `set_video_lut` (often at `strength` 0.5-0.8: film emulation and creative LUTs are strong at
  full strength). A LUT runs after the grade's settings, so correct exposure and white balance
  first; LUTs built for log footage expect a flat picture and look crushed on normal video. Check with `render_video_frame` at a
  few times side by side. Skin tones are the reference: avoid strong `hue` or `tint` on people.
- **Adjustment clips for looks across shots.** Rather than grading every clip of a scene the
  same, `add_video_adjustment_clip` on a track above them with the look (`grade`, a `preset` at
  an `amount`, or effects with `apply_effect` on the adjustment clip): it changes everything
  underneath while it plays, so trims and new shots pick the look up. Scope `all` includes
  titles and tracks above it; scope `track` limits it to one track. Fade it in and out
  (`fadeIn` / `fadeOut`) to ease a look on, and give it a mask to limit it to part of the frame.
- **Masks for spot changes.** `set_video_clip_mask` cuts a clip to a shape (`ellipse` for a
  face or a vignette, `rectangle` with `corner_radius` for picture-in-picture, `linear` for a
  split screen or a graduated sky, `polygon` for anything else) with a `feather` of 20-80 px so
  the edge does not show. On an adjustment clip the mask limits the adjustment, so a feathered
  ellipse over a face brightens just the face.
- **Protect skin under heavy looks.** Creative LUTs push faces orange or green. Give the LUT
  `preserve_skin_tones` (0.5-0.8) in `set_video_lut`, or `set_video_skin_protection` afterwards,
  so skin keeps its colour while the rest takes the look. Skin is found by colour, so warm
  beige props are protected too; check with `render_video_frame`.
- **Measure, don't eyeball.** Where the host shows a preview, `get_video_scopes` reads the real
  picture: keep `clipped.highlights` under about 1% and `clipped.shadows` under about 2% unless
  the look calls for it, and aim for a mean luma of roughly 0.35-0.55 for ordinary scenes. A
  balanced shot's `average` colour is close to grey, so a strong tint there is a cast to fix
  with `temperature` and `tint`. Measure before and after each grade, and compare shots in a
  scene by their `stats` rather than by eye. The figures are of the rendered frame, after
  grades, blends and titles.
- **Blend overlays, don't key them.** Light leaks, flares, film burns and glows shot on black go on
  a higher video track with `blend: "screen"` (or `add` for a hotter look), so the black drops
  out; textures, paper and dust on white use `multiply`. Lower the clip's `opacity` to taste.
  A blend affects everything beneath the clip on lower tracks.
- **Titles.** Bring titles in and out with `animateIn` / `animateOut` rather than hand-made
  keyframes: `rise` or `fade` for lower thirds, `pop` for a playful callout, `zoom` for a slow
  reveal; 300-600 ms in, a little quicker out. Keep text inside the title-safe area (about 90% of the frame), hold it at least as
  long as it takes to read twice, and use `background` for contrast over busy footage.
- **Pacing.** Vary shot length with content; trim heads and tails of every clip to the
  essential action rather than using whole source files.
- **Proxies for heavy footage.** When the preview stutters on 4K or long-GOP camera files, run
  `plan_video_proxies` (half size; quarter for 6K and up), ask the host to run the commands,
  attach each result with `set_video_proxies`, and leave `set_video_preview_scale` on `auto` (or
  pick a fraction). Proxies change only what the preview plays: the export, the EDL and every
  time you read stay on the originals.
- **Let the cache fill before a review.** With a frame cache, `get_video_preview_cache` shows
  which stretches play without waiting. Before asking the person to watch a passage, seek to its
  start and let the prefetch window fill. Frames are keyed by the source, so trims and moves keep
  them; switching the preview scale or relinking an asset starts afresh.
- **Check before export.** Always run `check_video_project` and fix errors first: the ffmpeg
  command renders exactly what is on the timeline.
- **Lay out screen and camera with layouts, not masks.** For a talking head over a screen recording, one `set_video_layout_range` per stretch:
  `camera-full` for the intro and outro, `camera-overlay` (circle, `size` 0.22-0.3, in the corner the screen leaves empty) while the screen matters,
  `split` for a conversation or a side-by-side, `screen-only` for dense detail. Bind tracks, not clips (splits make new clip ids), keep the camera
  track above the screen, cover the whole timeline (outside every range both tracks show as placed) and give each later range a `transition` of
  400-600 ms (gentle spring by default). Auto-zooms zoom the screen inside its slot; add `shrinkWhenZoomed` so the bubble gets out of the way. Ranges
  stay put through ripples and cuts: lay out after the edit is final, and check with `list_video_layouts` and `render_video_frame`. ffmpeg's filter
  render cuts the transitions and keeps the bubble full size (its notes say so); render frames to keep them.
- **Blur what moves fast.** Zooms, slides, pushes and camera moves strobe without it: `set_video_motion_blur` `amount` 0.5-1 (180° shutter) smears
  only what moves; `clipAmount` 0 keeps a title sharp. Check with `get_video_motion_blur`. ffmpeg's filter render leaves it out: render frames.
- **Frame screen recordings and talking heads.** Full bleed looks raw. With `set_video_frame_style`, give `padding` 0.06-0.1, `cornerRadius` 16-32, a soft
  `shadow` (`{ "intensity": 0.4, "blur": 40 }`) and a calm gradient or a blurred wallpaper behind. Change the destination with `aspect` (9:16 for Reels and
  Shorts, 1:1 or 4:5 for feeds), which re-places the picture instead of cropping it; check `content` in the result, and keep titles inside it. Use
  `set_video_settings` width / height only to change the composition itself.

## Tool reference

### Read

| Tool | Use it to |
| --- | --- |
| `check_video_style` | Check the edit against the house style: frame aspect ratio and rate, length, title sizes, transition types and lengths, and the brand's colours and fonts on titles. Returns findings with a `target` (`{ clip, set? }`, `{ clip, transition }` or `{ project: true, set? }`), `fixable`, and the checks that `ran` and were `skipped`. |
| `fix_video_style` | Apply every certain house-style fix (frame rate, title sizes, transitions) as one undo step. Returns `fixed` and the findings `left`. Hidden on a read-only project. |
| `list_video_aspect_presets` | List the output aspects `set_video_frame_style` takes (16:9, 1:1, 4:3, 9:16, 3:4, 4:5, auto) with what each is for and the output size it gives this project. Returns `{ presets: [{ aspect, label, width, height }], current }`. |
| `get_video_project` | Start here. Returns frame size, fps, length (ms), assets (id, kind, src, duration), tracks top to bottom with each clip in time order (id, type, start, duration, end, source in/out, fades, transition), a summary of each nested sequence (`sequences`: id, length, clip count, `nests`, `usedBy`), markers, playhead, selection, issues and whether it can be edited. |
| `list_video_sequences` | Read the nested sequences compound clips play (or one `sequence`): length, the sequences each nests, `usedBy` (the compound clips that play it, with timeline start / end and the stretch of the sequence as `source`), any `cycle`, and its tracks and clips in the `get_video_project` shape. Call it before trimming, slipping or grading a compound clip, to know what it holds. |
| `get_video_frame` | Inspect a `time` (ms) as data: pictures back to front (clip, track, asset, source time, opacity, placement rect, rotation, wipe) and sounds (clip, source time, gain after volumes, fades and transitions). A compound clip is one picture whose `layers` are its sequence's, with `sourceTime` in sequence time; its sounds carry clip paths like `comp/inner`. Use to verify a cut, layer order or J/L cut without images. |
| `get_video_asset_events` | Read a screen recording's input events in time order: `asset` for source times (`t`, ms of the recording), or `clip` / `track` for the events those clips play on the timeline (`time` in timeline ms, a click's `endTime`), through in points, speed and ramps; events cut out are left out. `kinds` (pointer, down, up, click, key; default all), `from` / `to` and `limit` (default 1000, with `more`) narrow it. Returns `counts` per kind and the events (click: `x`, `y`, `button`, `end`, `moved`; key: `key`, `mods`). |
| `get_video_transcript` | Read what the timeline says on one `track` (default: the first audio track with transcribed media): the text, and each word with its timeline `start` / `end` ms, `clip` and `speaker` (when known). `from` / `to` narrow it; `limit` (default 1000) with `more`. Words cut out of the edit are not listed. |
| `find_video_transcript_text` | Find every place a word or phrase (`query`, case and punctuation ignored) is said, as `{ from, to, text }` timeline ranges for `remove_video_ranges`, `split_video_at` or `seek_video`. |
| `find_video_fillers` | Find filler words (um, uh, erm, you know, I mean…; or your own `fillers`) as timeline ranges, longest phrase first, with their `total` ms. Review before cutting. |
| `find_video_pauses` | Find gaps between words longer than `min` (default 700 ms), less `keep` (default 150 ms) next to each word, snapped inward to frames, as timeline ranges with their `total`. |
| `find_video_gaps` | List empty stretches between clips (and before the first) as `{ track, start, end }` ms, on every track or one `track`. Then `close_video_gaps` or ripple. |
| `check_video_project` | After every batch and before export. Lists issues errors first with a code (`missing-asset`, `wrong-track`, `overlap`, `source-overrun`, `transition-without-cut`, `transition-too-long`, `transition-handles`, `fades-too-long`, `unknown-duration`, `events-out-of-range`, `unused-asset`, `marker-past-end`, `empty`), what it is about and how to fix it. |
| `render_video_frame` | Look at the picture at `time`, or at 2-16 `times` as one labelled contact sheet (`columns` 1-8). SVG by default; `format: "png"` only when the host can rasterize. Video without a `poster` shows as a labelled box with its source timecode. |
| `get_video_scopes` | Measure the rendered picture at `time` (default the playhead; another time is shown briefly and the playhead put back) as colour scopes do: luma `stats` (0-1 mean, median, min, max, p1, p99), the share `clipped` to black or white (and per channel), saturation, the `average` colour, a `histogram` of `bins` steps (default 16), the luma spread of `columns` strips left to right (`waveform`, default 8), the main `vectorscope` hue (red ≈ 103°, skin ≈ 123°) and `notes` on what to fix. Call it before and after grading. Fails with a reason when the host shows no preview (then use `render_video_frame`). |
| `get_video_preview_cache` | Read the preview's frame cache when the host has one: frames and bytes against `maxBytes`, hits and misses, frames still decoding (`pending`), the prefetch window (ms), and `cachedRanges` between `from` and `to` (stretches that play and scrub without waiting). Says `enabled: false` without a cache. Changes nothing. |
| `plan_video_proxies` | Get the ffmpeg commands that make proxies (default `scale` 0.5) of video assets lacking one at that scale (or of `assets`): scaled H.264 with a keyframe every `gop` frames (default 12) so scrubbing is quick, sound kept. Each has `{ asset, args, command, proxy }`; attach `proxy` with `set_video_proxies` once the host has run it. Changes nothing. |
| `export_video_ffmpeg` | Get the ffmpeg command that renders the project: `args` (for spawn), `command` (one shell line), `filterComplex`, duration and notes on approximations. `output` default output.mp4, `crf` x264 quality 0-51 (default 18, lower is better). `loudness` normalises the mix (`integrated` LUFS default -14, `truePeak` dBTP default -1, `range`); with `loudness.measured` from `export_video_loudness_measure` it applies one fixed gain. Fails when there are no clips. |
| `export_video_loudness_measure` | First pass of loudness normalisation: the ffmpeg command that mixes only the sound and prints its loudness as JSON at the end of stderr. Takes the same target (`integrated` LUFS, `truePeak`, `range`) as the export. Map `input_i`, `input_tp`, `input_lra`, `input_thresh`, `target_offset` to `loudness.measured` for `export_video_ffmpeg`. |
| `export_video_captions` | A caption track (default the first) as `format` `srt` or `vtt` text in timeline time (VTT names speakers with `<v>` tags). Read-only. Returns `{ text, count, stale, reason }`: when `stale`, run `generate_video_captions` first. |
| `get_video_motion_blur` | Read the blur at `time`: the setting (`resolved` with `exposureMs`, clip `overrides`) and each blurred picture's streak in `layers` (`kind` directional / radial / rotational, `length` px, `angle`, `samples`, `camera`). Still pictures are not listed. Read-only. |
| `list_video_layouts` | Read the screen and camera layout ranges in time order with `resolved` options, settled `slots` (`{ screen, camera }` rects with corner radius, null when hidden) and `transitionWindow`; with `time`, also `at`: the range, a transition's `from` / `progress` and each bound clip's `placements` (rect, window, opacity). Read-only. |
| `export_video_edl` | Get one `track` (default the bottom video track) as a CMX 3600 EDL with source and record timecode, dissolves, speed changes and clip names, for conforming in another editor. `title` defaults to the project name. At 29.97 and 59.94 fps it writes drop-frame timecode (`HH:MM:SS;FF`, `FCM: DROP FRAME`), as other editors expect; `dropFrame: false` forces non-drop. |

### Write

| Tool | Use it to |
| --- | --- |
| `get_video_audio_levels` | Measure a media `clip`'s source sound (timeline times) or an `asset`'s (source times) between `from` and `to`: peak dBFS in each of `buckets` (default 50, up to 500) equal stretches, and the loudest peak. Levels are the recording before clip volume and fades. Use it to find where speech or a beat starts or to judge loudness. The first call for an asset decodes its file. |
| `find_video_silences` | List stretches of a `clip` or `asset` that stay below `thresholdDb` (default -40) for at least `minDuration` ms (default 300). For a clip the `{ start, end }` are timeline times that go straight into `extract_video_range` (cut a pause, closing up) or `split_video_at`. |
| `set_video_preview_scale` | Set what the preview plays (no undo step, allowed while read-only): `"full"` originals, a fraction (0.5, 0.25) for the smallest proxy at least that large, or `"auto"` (default, by the preview's shown size). Returns what each video asset plays at a fixed scale. |
| `set_video_proxies` | Set a video `asset`'s `proxies` (`[{ scale, src, width?, height? }]`, one per scale; empty removes them) in one undo step. A proxy must match the original's length and timing; exports always use the original. |
| `seek_video` | Show the person a moment: `time`, a `clip`'s start or a `marker`, with `play` true or false. Does not change the project. Returns the playhead and clips under it. |
| `set_video_transcript` | Attach what is said in a video or audio `asset`: `text` (a Whisper JSON, .srt or .vtt file's contents) or `words` (`[{ word, start, end, speaker }]` ms of the source) with `speakers` (`[{ id, name }]`). SRT / VTT cues and untimed segment words share their time by length (`approximate`); `<v Name>` tags and WhisperX `speaker` fields become speakers. Returns the word count, speakers and first and last words. Clear it with `update_video_asset` `remove: ["transcript"]`. |
| `set_video_asset_events` | Attach input events to a video or audio `asset` (usually a screen recording), replacing any it had, in one undo step: `pointer` (`[{ t, x, y }]`), `down` / `up` (`[{ t, x, y, button }]`, button 0 main, 1 middle, 2 secondary) and `keys` (`[{ t, key, mods? }]`, mods shift, ctrl, alt, meta); `t` in ms of the source, `x` / `y` in its pixels. Sorts them, drops repeats and events past the asset's end, and pairs presses with releases into clicks. Returns `counts` per kind, `dropped` and the `span`, with a `warning` for positions outside the picture. Clear them with `update_video_asset` `remove: ["events"]`. |
| `remove_video_ranges` | Cut `ranges` (`[{ from, to }]` timeline ms, as the find tools return them) out and close them up on every sync-locked track, as one undo step: merged where they touch, extracted last first. Returns how many stretches and how much time went, and the new length. |
| `set_video_settings` | Set `name`, `width` / `height` (pixels, 16-8192), `fps` (e.g. 24, 25, 30, 60) or `background` colour. One undo step. |
| `set_video_frame_style` | Frame the picture: `aspect` (output size from a preset; the composition is re-placed, never cropped) or `width` / `height`, `padding` (fraction of the shorter side, 0-0.45), `cornerRadius` px, `shadow` `{ intensity, distance, angle, blur, color }`, `inset` `{ width, color }`, `background` (colour, `{ type: "gradient", from, to, angle }` or `{ type: "image", src, blur }`). Merges into the current style; `null` removes a field, `clear: true` the style. One undo step. Returns `{ frame, output, content }`. |
| `set_video_motion_blur` | Blur moving pictures along the path their transform takes while the shutter is open: `amount` 0-1, `samples` 2-32 (8), `shutterAngle` 1-360 (180); `null` removes a field (`amount: null` the setting). `clip` + `clipAmount` (0 keeps it sharp, null removes) sets one clip's own. One undo step. Returns `{ motionBlur, resolved, overrides, clip }`. Not in the plain ffmpeg export (`renderVideoFrameExact` frames are). |
| `add_video_asset` | Register a file: `kind` (video, audio, image), `src` (URL, path or data URL), `duration` ms (required in practice for video and audio), optional `id`, `name`, `width`, `height`, `hasAudio` (default true for video), `poster`. Returns the asset id. |
| `update_video_asset` | Relink or correct an asset via `set` (src, name, duration, size, hasAudio, poster) and `remove`. Refused if clips would then run past its end. |
| `remove_video_asset` | Remove an asset no clip uses; refused while clips use it, naming them. Use to clear `unused-asset` notes. |
| `add_video_track` | Add an empty `video` or `audio` track (optional `id`, `at` position 0 = top, `name`, `muted`, `hidden`, `locked`, `volume`). Video tracks go on top and audio at the bottom by default. |
| `update_video_track` | Rename, mute, hide, lock, sync-lock or set the gain (`volume` 0-4) of a track via `set` / `remove`. Lock tracks you must not disturb; set `syncLocked: false` on a track that ripple and insert edits should leave in place (a music bed). |
| `remove_video_track` | Delete a track and every clip on it (refused when locked). Returns the clips removed. |
| `move_video_track` | Reorder a track to `to` (0 = top); an earlier video track draws over later ones. |
| `add_video_clip` | Put a clip on a `track`: `media` (`asset`, `in` default 0, `duration` default rest of source; stills 5000), `text` title (`text`, `color`, `fontSize` 64, `fontFamily`, `fontWeight` 700, `background`; default 3000 ms) or `color`. No `start` appends at the end. `mode`: `refuse` (default, names the next free place), `overwrite` (replaces what is underneath) or `insert` (pushes later material along on every sync-locked track). Returns the clip plus any clips it cut, trimmed or removed. |
| `move_video_clip` | Move a `clip` to a new `start` and/or another track of the same kind, leaving a gap where it was. `mode` as for `add_video_clip` (default `refuse`). To move a shot between its neighbours without a gap, use `slide_video_clip` instead. |
| `trim_video_clip` | Move one `edge` (`start` also moves the in point, `end` the out point) `to` a timeline time. Refused past the source ends (the error says how far it can go) or below one frame. `ripple: true` keeps the clip's start and shifts later clips by the change. |
| `split_video_clip` | Cut a `clip` in two `at` a timeline time (at least a frame from each end). The left keeps the id, fade in and transition; the right gets `id` (default `<clip>-1`) and the fade out. |
| `slip_video_clip` | Show a different stretch of a media clip's source without moving it: `delta` ms (positive shows later media). Clamped to the media and what transitions need; returns the new source range and the delta applied. |
| `roll_video_edit` | Move the cut between two touching clips (`left`, `right`) by `delta` ms: one gets longer as the other gets shorter, nothing else moves. Use for J / L cuts and tightening a cut. Returns both clips, the new cut time and the delta applied. |
| `slide_video_clip` | Move a `clip` by `delta` ms keeping its content, trimming its neighbours so no gap opens (or moving through a gap where it has no neighbour). Returns the clip, its neighbours and the delta applied. |
| `split_video_at` | Razor: cut every clip running across time `at` on all unlocked tracks or the given `tracks`, as one undo step. Refused when nothing crosses that time. Returns the `{ left, right }` pairs (right parts get new ids). |
| `lift_video_range` | Empty `from`..`to` ms on all unlocked tracks or the given `tracks`, leaving a gap: clips inside are deleted, clips across an edge trimmed, a clip across both cut in two. Returns what was removed, trimmed and created. |
| `extract_video_range` | Remove `from`..`to` ms and close it up: as lift, then later material moves earlier on those and every sync-locked track. Refused (naming the clip) when a sync-locked track outside `tracks` has material there. Use to cut a section out of a finished sequence. |
| `delete_video_clips` | Remove `clips`; `ripple: true` pulls later clips up to close the gaps (a ripple delete). |
| `update_video_clip` | Change properties via `set`: opacity, transform (`x`, `y` px from centre, `scale`, `rotation`), `fit` (contain default for media, cover, fill, none), `animateIn` / `animateOut` (`{ effect: fade, rise, drop, slide-left, slide-right, zoom or pop, duration ms default 500, ease }`; `ease` replaces the movement's curve: a name, cubic-bezier points or a spring `{ "spring": "gentle" | "quick" | "bouncy" | "slow" }` that settles as the entrance ends; the fade keeps its own curve, and `fade` refuses springs), `grade` (`exposure` stops -3-3, `contrast`, `saturation`, `temperature`, `tint` -1-1, `hue` degrees; replaces the whole grade), `blend` (normal, multiply, screen, overlay, darken, lighten, color-dodge, color-burn, hard-light, soft-light, difference, exclusion, add), `fadeIn` / `fadeOut`, name; media `volume` (0-4), `muted`, `fadeInCurve` / `fadeOutCurve` (the sound's fade shape: linear, equal-power, s-curve, exponential, logarithmic), `speed` (0.05-20, keeps the source range so the length changes), `asset`; title text and style, and a title's `reference` `{ width, height }` (the frame it was laid out for: `fontSize` and `margin` scale to the project's frame); colour. `remove` resets to defaults. Not for timing (`set_video_clip_exit_time` times an exit). |
| `set_video_lut` | Give `clips` (on video tracks) a 3D LUT: `src` a `.cube` file the host can load and ffmpeg can read, `strength` 0-1 (default 1). Reads the file first and fails without changing anything if it cannot be loaded or is not a 3D `.cube`. Keeps the clips' other grade settings; the LUT runs after them. One undo step; returns the LUT's `title` and `size` and each clip's grade. Copies with `copy_video_grade`. |
| `set_video_skin_protection` | Hold the LUT back on skin tones for `clips` that already have one: `amount` 0-1 (0 turns protection off). Fails for clips without a LUT (add one with `set_video_lut`). One undo step; returns each clip's LUT setting. The preview and frame renders apply it; ffmpeg's `lut3d` cannot, so the export notes it. |
| `add_video_adjustment_clip` | Add an adjustment clip on a video `track` (`start`, `duration` default 3000 ms): no picture of its own, but its `grade` (or a `preset` at `amount`), effects (`apply_effect` on it) and mask change the pictures in its `scope` while it plays: `underneath` (tracks below it, default), `all` (the whole frame) or `track` with `target_track`. Returns the clip; a hint says when it has nothing to apply yet. Edit it like any clip (`update_video_clip` `grade`, `scope`, `targetTrack`; trims; fades). |
| `set_video_clip_mask` | Cut a clip's picture to a `shape` (`rectangle`, `ellipse`, `linear`, `polygon` with `points`): `x`, `y` centre and `width`, `height` as fractions of the clip's placed picture (default 0.5 each), `rotation` degrees, `feather` px, `corner_radius` 0-1 (rectangles), `inverted` to keep the outside. Replaces any mask; one undo step; returns the clip. On an adjustment clip it limits the adjustment. ffmpeg exports then need rendered frames. |
| `remove_video_clip_mask` | Take a clip's mask off (one undo step). Fails if it has none. |
| `set_video_clip_stretch` | Make a title, provider effect, colour or adjustment `clip` elastic: its first `intro` ms and last `outro` ms (at its current length) keep their pace on every trim or extension, and only the middle of its keys and effect time stretches. Media and compound clips are refused. Returns the clip with `elastic` (authored and played intro, middle, outro). Set it before trimming a template to many lengths. |
| `clear_video_clip_stretch` | Remove a clip's stretch, writing its keys as they play now (nothing moves). Fails when there is none. |
| `set_video_clip_exit_time` | Start a clip's `animateOut` `at` ms from its start instead of pinning it to the out point; trims of the end leave it there. Needs an exit; `at` before the clip's end. Returns the clip with `exit` `{ start, end, pinned: false }`. |
| `clear_video_clip_exit_time` | Pin the exit to the out point again (the default), so it ends at the clip's end on every trim. Fails when already pinned. Returns `exit` `{ pinned: true }`. |
| `remove_video_lut` | Take the LUT off `clips`' grades, keeping their other settings (one undo step). Fails if none has one. |
| `apply_video_grade_preset` | Give `clips` (on video tracks) a named look at an `amount` 0-1 (default 1), replacing their grade settings (a LUT stays): warm, cool, punchy, faded, black-and-white, bleach-bypass, day-for-night. One undo step; returns each clip's grade to fine-tune with `update_video_clip`. |
| `copy_video_grade` | Match shots: give the `to` clips the grade of the `from` clip (one undo step; a source with no grade clears theirs). Returns the grade copied. |
| `set_video_speed_ramp` | Play a video or audio `clip` through `segments` of speed from its first frame: `[{ duration ms, speed, toSpeed? }]`; `toSpeed` glides evenly to a new speed over the stretch, speed 0 is a freeze. The clip's length becomes the segments' total; `ripple` (default true) moves later material. Returns the clip with its `timeRemap` and source range. |
| `add_video_freeze_frame` | Hold the frame a clip shows at timeline time `at` for `duration` ms, then play on; the clip gets longer and (with `ripple`, default) later material moves along. Works with or without a ramp. |
| `remove_video_speed_ramp` | Put a ramped clip back to normal speed from where its ramp started, keeping its length (or a new `duration`). |
| `set_video_keyframes` | Animate one `property` of a `clip` (`opacity` 0-1, `volume` 0-4 for media, `x` / `y` px from centre, `scale`, `rotation` degrees) with `keys` `[{ t, v, ease? }]`, replacing its keys. `t` is clip time (ms from the clip's start), so keys travel with the clip. `ease`: linear (default), hold, ease-in, ease-out, ease-in-out, cubic-bezier points, or a spring `{ "spring": "gentle" | "quick" | "bouncy" | "slow" | { stiffness, damping, mass } }` that settles exactly at the next key (bouncy overshoots; refused on speed ramps when it would play backwards). Returns the sorted keys. |
| `remove_video_keyframes` | Remove all keys of a clip `property`, leaving the value it had at the clip's start. |
| `set_video_transition` | Set the transition into a `clip` from the clip ending where it starts on the same track: `{ type: crossfade, dip, wipe, push, slide, iris or luma-map, duration ms centred on the cut, color (dip, default black), direction (wipe, push, slide; default right), audioCurve (the sound's fades: equal-power by default for crossfade and wipe, linear for dip), preset and luma (luma-map: map noise / linear / radial / angle / diamond / image with its seed, scale, octaves, angle, center or asset; invert, softness, borderWidth, borderSoftness, borderColor; fields override the preset) }`, or `null` to remove. Returns the clip and, for luma-map, the map with defaults filled in. Render a frame mid-transition to check it. When handles are short the error gives the longest that fits. |
| `list_video_transition_presets` | List the luma-map presets (`preset`, label, description, the `luma` each sets), the map kinds with the fields each takes, and the defaults. Read-only; call before choosing a luma-map look. |
| `close_video_gaps` | Slide clips on a `track` earlier so no gaps remain, from time `from` (default the start). Returns the clips that moved. |
| `add_video_marker` | Add a marker at `time` with `label`, `color` and optional `id`, for beats, sections or review notes. Returns its id. |
| `remove_video_marker` | Remove a `marker` by id. |
| `plan_video_edits` | Propose `ops` (as for `edit_video`) with a `title` (also the undo label), an optional `description` and the `ranges` it cuts, without applying them. Fails, keeping nothing, if they do not apply. Returns the plan: id, summary (`durationBefore`, `durationAfter`, `durationDelta`, `clipsAdded`, `clipsRemoved`, `clipsChanged`, `newIssues`), ranges and a one-line `text`. The editor shows it for review. Follow with `apply_video_edit_plan` or `discard_video_edit_plan`. |
| `plan_video_auto_zooms` | Propose zooms on a screen recording `clip`'s clicks as a plan for review (nothing changes until `apply_video_edit_plan`, one undo step). Each click's window runs `leadInMs` (default 600) before it to `holdMs` (default 1500) after; windows closer than `mergeGapMs` (default 1000) merge and pan between clicks; clicks too near the clip's end are skipped. `zoom` 1-4 (default 2), `follow` tracks the smoothed pointer, `spring` the zoom-in curve, `buttons` filters clicks. Written as the clip's scale, x and y keys, kept inside the picture; refused when they are already keyed. Returns the plan, `zooms` (`{ id, start, zoomedAt, holdUntil, end, zoom, target, clicks }`), `skipped` and `notes`. Re-plan with `overrides` (`[{ id, enabled, zoom, target }]`) after review. |
| `plan_video_speed_ups` | Propose speeding up a video or audio `clip`'s dead time instead of cutting it, as a plan for review (nothing changes until `apply_video_edit_plan`, one undo step). `source`: `silence` (sound below `thresholdDb`, default -40), `pauses` (gaps between transcript words), `typing` (key bursts closer than `gapMs`, default 1000, at least `minKeysPerSecond`, default 2; Ctrl / Meta shortcuts do not count) or `idle-pointer` (no clicks, keys or pointer moves over `stillPx`), or a list of them for one ramp (a source without its data is then skipped with a note). Stretches of at least `minMs` (default 1000-2000 by source) less `keepMs` at each end play at `factor`× the clip's speed (default 4, typing 3, idle 6) with `rampMs` glides (default 300); `muteAbove` dips the sound where it plays faster. Refused when the clip keys its transform, opacity or volume, or has a ramp without `replaceRamp`. Returns the plan (its `summary.durationDelta` is the project's change), `ranges` (`{ id, from, to, sourceFrom, sourceTo, speed, saved, reason, applied }`), the clip's `durationBefore`, `durationAfter` and `saved`, `muted` and `notes`. Re-plan with `include` (range ids) after review. Call before `plan_video_auto_zooms`. |
| `set_video_cursor_style` | Draw a cursor over a screen recording `clip` from its asset's pointer events, or change it (one undo step): `smoothing` none / light / medium (default) / smooth, `smoothingRanges` `[{ from, to, smoothing }]` in source ms, `shake` px ignored, `size` 0.25-8 (default 1), `sprite` arrow / arrow-light / touch (vector, sharp at any size), `idleHideMs` (fade out when still), `loopMs` (glide back to the start before the end), `click` `{ effect: none / ripple / circle, color }`, `tilt` degrees. Merges into the current style; `null` removes a field, `clear: true` the cursor. Clicks stay exactly on the raw position. Needs pointer events (`set_video_asset_events`). Returns `{ clip, cursor, resolved }`. Check with `preview_video_cursor_path`. |
| `preview_video_cursor_path` | Read-only: sample a `clip`'s drawn cursor every `step` ms (default 100) from `from` to `to` (timeline; default the clip), through its trim, speed and ramp, with its style or the defaults. Returns `style` and `samples` (`{ time, t (source ms), x, y, rawX, rawY, opacity, visible, rotation, clicks }`) and `clicks` (`{ time, x, y, drawnX, drawnY }`). Use before and after `set_video_cursor_style`; sample `t` gives source times for `smoothingRanges`. |
| `generate_video_keystroke_overlays` | Turn a screen recording `clip`'s key presses (through its trim, speed and ramp) into title clips such as `⇧⌘P` or `⌘Z ×3` on the keystroke track (made at the top the first time; it keeps the style). Typing is left out unless `showLetters`; `hidden` combos (`"Meta+V"`, `"⌘⇧P"`) are dropped; repeats within `mergeMs` merge. Takes the style fields of `set_video_keystroke_style`. Regenerating replaces this clip's earlier overlays only; `dryRun` changes nothing. One undo step; returns `overlays` (`{ id, text, combo, count, start, end }`), `removed`, `skipped`. Needs key events. |
| `set_video_keystroke_style` | Change the keystroke track's style (`null` resets a field): `fontSize`, `anchor` (center, a side or a corner; default bottom), `margin` px, `color`, `background`, `fontFamily` apply to every overlay at once; `fadeIn` / `fadeOut`, `showLetters`, `hidden`, `mergeMs`, `holdMs` are saved for the next `generate_video_keystroke_overlays` (`regenerate: true` says so). Returns `{ track, style, resolved, restyled }`. |
| `generate_video_captions` | Caption the transcribed media on `source` (default the transcript track) as title clips on a caption track (`track`; made at the top the first time, keeps the style). Breaks at `maxChars` / `maxLines`, `maxDuration`, `pauseMs` and speaker changes; takes every `set_video_caption_style` field. Regenerating replaces that track's captions, one undo step; `dryRun` previews. Returns `{ ids, count, lines, captions, removed, editedRemoved }`. |
| `set_video_caption_style` | Restyle a caption track (`null` resets): font, `fontSize`, `color`, `background` (`"none"`), `anchor`, `margin` and the reveal (`reveal` line / word, `wordEntrance` appear / fade / slide, `lineGrowth` whole / left / center) apply at once; `maxChars`, `maxLines`, `maxDuration`, `pauseMs`, `speakerLabels` wait for `generate_video_captions` (`regenerate: true`). |
| `edit_video_caption` | Change one caption `clip`'s `text` (`\n` for a second line), `start` or `end`; its word timings follow. Refused on overlap. Lost on regeneration: fix the transcript for lasting changes. Returns the caption and its words. |
| `add_video_region_mask` | Cover part of a media `clip`'s picture: `kind` `sensitive` (blur, or `style: "pixelate"`, inside) or `highlight` (`dim` 0-1, default 0.6, outside); `bounds` `{ x, y, width, height }` in the recording's pixels or moving `keys` `[{ time, x, y, width, height }]`; `from` / `to` timeline ms (default the clip); `blur` (default 24) / `pixelSize` (16) source px. Stored in source time and pixels. One undo step; returns `{ clip, id, region, timeline }`. |
| `update_video_region_mask` | Change region `id` on `clip`: any field of `add_video_region_mask`; `null` removes `keys`, `name` or a strength; a new `kind` drops the other kind's settings. Returns `{ clip, id, region, timeline }`. |
| `remove_video_region_mask` | Remove region `id` from `clip` (one undo step). Returns `{ removed, remaining }`. |
| `set_video_layout_range` | Add (no `id`; needs `start`, `end`, `type`) or change a layout range: `type` screen-only, camera-overlay, split or camera-full; `screen` / `camera` track (or clip) ids, default the last range's; `overlay` (`anchor`, `margin`, `size`, `shape` circle / rounded, `radius`, `aspect`, `shrinkWhenZoomed`, `shrinkTo`), `split` (`direction`, `ratio` the screen's share, `flip`), `transition` (`duration`, `ease`; null cuts), merged, null removes. Refused on overlap or a bad binding. Returns `{ id, created, range, resolved, slots, transitionWindow, ranges }`. |
| `remove_video_layout_range` | Remove layout range `id` (one undo step); the tracks show as placed there again. Returns `{ removed, remaining }`. |
| `list_video_edit_plans` | The plans waiting for review, oldest first, each with its summary, ranges and `stale` (the project changed since it was made; it is re-checked when applied). |
| `apply_video_edit_plan` | Apply an open `plan` as one undo step labelled with its title and close it. A stale plan is checked again and refused, changing nothing, if its edits no longer apply. Returns the outcomes, length, issues and `stale`. |
| `discard_video_edit_plan` | Close an open `plan` without applying it. Returns the plans still open. |
| `edit_video` | Apply up to 200 ops in order as one all-or-nothing undo step: `set_settings`, `add_asset { asset }`, `update_asset`, `remove_asset`, `add_track { track: { kind, id }, at }`, `update_track`, `remove_track`, `move_track`, `add_clip { track, clip, mode }`, `move_clip { clip, start, track, mode }`, `trim_clip`, `split_clip`, `delete_clips`, `update_clip`, `set_transition`, `slip_clip`, `roll_edit`, `slide_clip`, `lift_range`, `extract_range`, `split_at`, `set_keyframes { clip, property, keys }` (null keys remove), `set_time_remap { clip, keys (clip ms to source ms after the in point; null removes), duration, ripple }`, `close_gaps`, `add_marker { marker: { time, label } }`, `update_marker`, `remove_marker`; other fields match the single tools. `dry_run: true` validates only. The default for a rough cut. |
| `undo_video` | Undo your last edit (one tool call or one `edit_video` batch). |
| `redo_video` | Redo the edit you just undid. |

### Effects

These tools come from `createVideoEffectsToolProvider` and work when the host registered an
effects provider (for example Flair). Without one, `search_effects` and `describe_effect` return
`available: false` with the reason, `list_applied_effects` still lists what the project holds,
and every write tool is refused with the reason.

| Tool | Use it to |
| --- | --- |
| `search_effects` | Find effects: words in `query`, filtered by `kind`, `category`, `use` (filter, overlay for clips; transition; generator, title) or `accepts: ["path"]` (effects that draw along a path you give). Returns ids, names, uses, whether they are transparent or loop, and their length. Camera moves (`kind` camera) are listed but go on clips with `set_clip_camera_move`, not `apply_effect`. Timing effects (`kind` timing: speed changes, reverses, freezes, echoes) are listed but cannot be applied to clips yet (`appliesHere` false). Call `describe_effect` next. |
| `describe_effect` | Read one effect's `controls` (a strict JSON Schema: names, types, ranges, units), `defaults`, `presets` and `inputs`, and whether it `appliesHere` (as a clip effect). Use the names and ranges for values. |
| `list_applied_effects` | See the effects in the project per clip, in order: clip effects (`fx1`...), an effect clip's own effect (`generator`) and an effect transition (`transition`), with their saved values and `available` (false when the provider lacks it: drawn as a placeholder). |
| `apply_effect` | Add a filter or overlay effect to a clip's stack (`target` clip id, `effect`, `values`, `index`, `enabled`, `opacity`). Effects run in order on the clip's picture before its grade and placement. Returns the effect's new id and the clip's effects. |
| `update_effect` | Change an applied effect: `values` merged over its own (null resets a control), `enabled`, `opacity`, `index` (reorder). For `generator` and `transition` only `values`. Returns the effect now. |
| `remove_effect` | Take an effect off a clip (`transition` removes an effect transition; an effect clip is deleted with `delete_video_clips`). Returns what was removed and what is left. |
| `add_video_effect_clip` | Put a generator, title or overlay effect on a video `track` as a clip filling the frame (`start`, `duration` default the effect's own length, `values`, `mode`). Transparent effects show the tracks beneath. Returns the clip id. |
| `set_video_effect_transition` | Use a transition effect from the effects provider into a `clip` from the one ending where it starts (`duration` centred on the cut, `values`). Needs handles like a crossfade. For a cross dissolve, dip, wipe, push, slide or iris use the built-in `set_video_transition` instead. |
| `set_video_effect_path` | Give an effect that draws along a path (`describe_effect` `pathControls`) its path, on an effect clip (`instance` "generator") or a clip effect: frame `points` `[x0, y0, …]` (mapped into the picture the effect renders, so a clip effect follows its moved or scaled clip), path data `d` (`""` clears), a clip's `mask` outline, or `text` the provider writes. One undo step. Returns the control and the value it took. |
| `set_video_effect_keyframes` | Animate one number `control` of a clip effect (or an effect clip's `generator`) with `keys` in clip ms, or `null` to stop animating it. |
| `list_video_camera_moves` | List the provider's camera moves for a `role` (`transition` into a clip, `hold` across it) with `durationMs` and `cut`. Returns `available: false` without camera moves. Call before `set_clip_camera_move`. |
| `set_clip_camera_move` | Play a camera move on a clip's picture (`clip`, `role`, `move`, `ms` for a transition, `preset`, `values`, `from` and `framing` as `{ zoom, x, y }`, `ease` for a transition: retimes the move along its path, e.g. `{ "spring": "gentle" }` to settle like a camera operator, `"bouncy"` to overshoot the framing and come back; `null` clears it; refused for moves that cut): baked into its transform keys, one per frame, two at a cut. Returns the camera (with the move's `blur` keys, drawn while `set_video_motion_blur` is on), key counts, `cuts`, `windows` and `notes` (tilt and turn cannot be baked). Refuses a clip keyed by hand. |
| `clear_clip_camera_move` | Remove a clip's move for a `role` and re-bake the other; with none left the transform goes back to what it was. |
| `list_templates` | List the provider's sequence templates (`query`, `tags`): ids, names, shot counts, lengths. Returns `available: false` without templates. Call before `describe_template`. |
| `describe_template` | Read a template's slots (type, label, default, limits), its `valuesSchema` and `exampleValues`. Call before `fill_template`. |
| `fill_template` | Fill a template (`template`, `values`, `name`, `at` ms) and put it on new tracks at `at` as one undo step. Every value that does not fit is refused at once. Returns the new `tracks`, `clips`, `assets`, `start`, `end`, `placeholders` by open slot, and `notes`. |

### Save and open

The host may add the shared document tools (see `pixerate-agent-tools`). A video document is the `VideoProject` (assets point at their media; the media itself is not copied); the playhead is not part of it.

| Tool | Use |
| --- | --- |
| `get_video_document` | Take a copy of the whole video project as `{ kind, formatVersion, revision, document }` before a risky rewrite, or to hand it on. To read the video project, use `get_video_project`: it is smaller and says more. Refuses very large documents. |
| `load_video_document` | Put back a copy from `get_video_document` (its `document`, or the whole result). Checked first: when anything is wrong nothing changes and the error says what. One undo step (`undo_video` brings the previous project back). Refused while the editor is read-only. To change part of a project use `edit_video` or the per-operation tools. |
| `save_video_document` | Save the video project under a `name` in the host's storage (the same name replaces that copy). Returns the `key`. Only listed when the host has storage. Save when the user asks, not after every edit. |
| `list_saved_video_documents` | List saved video projects (`key`, `name`, `savedAt`), newest first. |
| `open_saved_video_document` | Replace the video project with a saved one by `key`. One undo step. Ask before opening over changes the user has not saved. |

## Pitfalls

- **A stretched clip's keys are in its authored length.** Key it before `set_video_clip_stretch` (keys set later are read against the authored length too); splitting it writes the stretch into its keys first, so both halves play what showed and neither is elastic.
- **Path points are frame pixels**, as on the preview: `set_video_effect_path` maps them into the
  picture the effect renders. Do not pass a clip effect points in its source's pixels yourself, and
  give it the path again after moving or scaling the clip a lot (it maps the clip's first frame).
- **Camera moves are baked keys.** After trimming or splitting a clip, `check_video_project`
  reports `camera-stale`: set the move again to re-bake it. Editing the clip's x, y, scale or
  rotation keys by hand leaves the moves no longer describing them; clear the moves first.
- **A cut is two keys at one time** (the value just before, then the value after). Keys may
  share a time only in pairs; a speed ramp never takes one.
- **An adjustment clip changes only tracks below it** (scope `underneath`). Put it on a new top
  track (`add_video_track` with `at: 0`), or use scope `all`. Adjustment clips have no sound and
  are left out of EDLs; ffmpeg exports draw a plain grade or full-strength LUT at full opacity
  over what is underneath or the whole frame, and refuse anything else (fades, part opacity,
  scope `track`, masks) unless the host renders frames with `renderVideoFrameExact`.
- **Plans go stale.** A plan is worked out against the project as it was. Applying it after
  other edits re-checks it; if it no longer applies, discard it and plan again rather than
  forcing the old ops through `edit_video`.
- With agent playback on, the cursor drags a moved or trimmed clip to its new time, clicks a track where a clip goes in, and clicks the ruler where a split, seek or marker lands. Give real `start` / `at` times in ms; results are unchanged.
- **Effects need rendered frames to export.** ffmpeg cannot draw provider effects, so
  `export_video_ffmpeg` refuses a project with enabled effects unless the host renders the
  picture frame by frame (`renderVideoFrameExact`) and passes `frames`. Tell the user, or turn
  the effects off (`update_effect` with `enabled: false`) for a quick draft export.
- **Effects render a frame later.** The preview draws a clip without its effect until the
  provider's picture for that frame arrives; `get_video_frame` and the project are always
  exact. Effects are cached per frame of the project's frame grid.
- **Values are checked, keys too.** Out-of-range or unknown controls are refused with the
  control's description; only number controls can be keyframed, and transition values cannot.
- **Effects survive without a provider.** A project opened where no provider (or a different
  one) is registered keeps every effect id and value, shows effect clips as labelled boxes and
  effect transitions as crossfades, and saves them back unchanged.
- **Edits never add errors.** Any edit that would create an overlap, a source overrun or an
  impossible transition is refused whole (unless you asked for `mode: "overwrite"` or
  `"insert"`); read the message (it names the next free place or the longest trim /
  transition that fits) and retry with those numbers.
- **Animations write keyframes for you.** `animateIn` / `animateOut` move opacity, x, y and scale;
  if the clip keys one of those itself, the animation leaves it alone (`animation-keyed`), and
  entrance plus exit longer than the clip are shortened (`animations-too-long`).
- **Numbers replace keyframes.** Setting `opacity` or `volume` as a plain
  number (in `add_video_clip` or `update_video_clip`) drops that property's keys; animate with
  `set_video_keyframes` after the static settings, not before.
- **Slip, slide and roll clamp.** They move as far as the media allows and say how far in
  `delta`; check it instead of assuming the full amount was applied.
- **Times move after a cut.** Ranges from the find tools are valid for the timeline as it was;
  pass them all to one `remove_video_ranges` (it cuts last first), or find again after each cut.
- **`edit_video` has no result references.** Unlike `edit_animation`, ops cannot say `$0.id`;
  set clip, track and marker ids yourself when later ops in the batch need them.
- **`edit_video` op shapes differ slightly** from the single tools: `add_asset` wraps the asset
  as `{ asset: { id, kind, src, ... } }`, `add_track` as `{ track: { kind, ... } }` and
  `add_marker` as `{ marker: { time, label } }`.
- **Same kind of track.** A clip moves only between tracks of its kind; images, titles and colours
  never go on audio tracks, audio files never on video tracks (`wrong-track`).
- **A ramp replaces `speed`.** Setting `speed` on a ramped clip is refused; change the ramp or
  `remove_video_speed_ramp` first. Trims and splits keep a ramp on the same frames of source;
  lengthening a ramped clip past its ramp holds the end frame.
- **Speed changes length.** Setting `speed` keeps the source stretch, so the clip gets shorter or
  longer and can collide with the next one; ripple or move clips after.
- **Transitions need a butt cut.** The incoming clip must start exactly where the previous one ends
  on the same track (`transition-without-cut`); close the gap first. Splitting keeps it on the left part.
- **Fades are per clip.** `fadeIn + fadeOut` longer than the clip warns `fades-too-long`; fades
  affect picture and sound together. Fade curves shape only the sound (media clips); the picture
  always fades linearly. Splitting keeps the fade-in curve on the left part and the fade-out
  curve on the right.
- **Compound clips are one picture.** A grade, blend or opacity on a compound changes the
  sequence's composite, not each clip in it, so a multiply on a compound multiplies the whole
  nested frame over what is beneath (and leaves its transparent parts untouched). Trimming,
  splitting and slipping a compound move its `in` through the sequence; it can never play past
  the sequence's end (`source-overrun`), a transition into it needs sequence time either side of
  the cut like media handles, and `speed` or a ramp on it is refused. A compound whose sequence
  is missing (`missing-sequence`) or contains itself (`sequence-cycle`) plays nothing.
- **Clips inside sequences are read-only for now.** Write tools refuse a clip id inside a
  sequence with a message naming it; change the compound clip instead. The EDL lists a compound
  as a black event with a `* COMPOUND CLIP` comment (CMX 3600 has no nesting).
- **Locked tracks** refuse edits to their clips; unlock with `update_video_track` only if the user
  wants that track changed.
- **Read-only**: when `get_video_project` says the project cannot be edited, write tools are
  hidden; read, render and export still work. Tell the user rather than working around it.
- **LUTs are files.** `set_video_lut` needs a `src` both the preview (a URL it can fetch) and
  ffmpeg (a local path; the host maps it with `resolveLut`) can read; the export notes a URL it
  cannot. SVG frames from `render_video_frame` draw a LUT approximately (curves and a colour
  matrix), so judge a LUT's exact colours with `get_video_scopes` or the preview.
- **Scopes need real pixels.** `get_video_scopes` reads what the host's preview draws, so it
  fails when nothing is showing the project or the media cannot load in time, and a canvas
  with media from another origin served without CORS cannot be read. Video drawn as a
  placeholder box is never measured: the tool waits for every picture to load.
- **Exports are commands, not files.** `export_video_ffmpeg` returns a command for the host to
  run; the EDL covers one track only. Report the notes on anything approximated.
