---
name: pixerate-video-screen-demo
description: The screen demo workflow in the Pixerate video editor - turning a raw screen recording into a product demo or tutorial from its input events (clicks, keys, pointer): speeding up or cutting dead time, springy automatic zooms on clicks reviewed as a plan, a smooth, larger drawn cursor with click ripples, keyboard shortcut overlays, blurred secrets and highlighted areas, a webcam bubble or split, framing with padding, rounded corners, a shadow and a background, and exporting. Use when asked to polish a screen recording, make a product demo, walkthrough, tutorial or screencast, zoom where the user clicks, speed up idle or typing stretches, smooth or enlarge the cursor, show clicks or keystrokes, blur or pixelate an email, password or API key, spotlight part of the screen, show the webcam in a corner, or frame a recording, or when plan_video_auto_zooms, set_video_cursor_style, generate_video_keystroke_overlays and add_video_region_mask are available. Load with pixerate-video-editor, which lists every tool.
metadata:
  kind: workflow
  reference: pixerate-video-editor
---

# Polishing a screen demo

A screen recording is mostly waiting: the pointer travels, a page loads, someone types. The
viewer needs to see what was clicked, at a size they can read, and not watch the waiting. The
recording's input events (clicks, keys, pointer moves, kept on the asset in source time) say
exactly where the action is, so read them instead of guessing from frames. Zooms are keys on
the clip's scale, x and y in clip time: re-time first, zoom second.

This skill is the method. `pixerate-video-editor` has the full tool reference.

## Goal and quality bar

- Every important click is seen zoomed (about 2×) as it happens, arriving just before it and
  easing back out after; no zoom ever shows past the picture's edge. The glides in and out are
  motion-blurred so they do not strobe; titles and overlays stay sharp.
- Dead time (no clicks or keys for more than about 2 s) is cut or played at 3-8× with a short
  glide in and out, so the demo keeps moving; the actions themselves play at 1×.
- The cursor is easy to follow: drawn from the pointer events, smoothed, about 1.5-2× the
  recorded one, with a ripple on every click exactly where it happened, fading out when idle.
- Nothing private can be read in any frame: every email, key, token or customer name is under a
  `sensitive` region from a few frames before it appears until after it goes.
- Shortcuts pressed show as overlays (`⌘⇧P`) while they happen, clear of the action; plain typing
  does not, unless it is a typing tutorial.
- The picture is framed: a destination aspect, padding 0.06-0.1, rounded corners 16-32 px, a
  soft shadow and a calm background (`set_video_frame_style`).
- With a webcam, the presenter opens and closes full frame and sits in a small bubble (or a split)
  over the demo, moving between them with short spring transitions, never covering a click.
- `check_video_project` has no errors; the zooms apply as one undo step, so the user can take
  them back.

## Inputs to confirm

Ask when you cannot tell from the project; say what you assumed when you can.

- **Which clicks matter.** Default all; drop menu-opening or accidental clicks after review.
- **Zoom level.** 2× by default; 1.5× for a large, simple app; 2.5-3× for small controls.
- **Dead time.** Cut it (fastest) or speed it up (keeps continuity; the default for typing).
- **Destination.** 16:9 for the web, 9:16 or 4:5 for social: the frame style's `aspect`.
- **Secrets.** What on screen is private (ask; also look for emails, keys and tokens yourself).
- **Keystrokes.** Default shortcuts and special keys only; letters too for a typing tutorial.
- **Presenter.** With a webcam track: full frame for the intro and outro, a bubble during the
  demo by default; a split for a conversation; none when the user says so.
- **Cursor.** Default a drawn cursor (`smoothing` medium, `size` 1.5, a ripple); none when the
  recording has no pointer moves, only clicks. The recorded cursor stays in the video either way.

## Working method

1. **Read the events.** `get_video_project` for the recording's clip and asset (its
   `inputEvents`); without them, attach the recorder's log with `set_video_asset_events`. Then
   `get_video_asset_events` with `clip` and `kinds: ["click", "key"]` for timeline times.
   **Check:** the click count matches what the user expects; no `events-out-of-range` issue.
2. **Find the dead time.** `plan_video_speed_ups` on the clip with `source: ["typing",
   "idle-pointer"]` finds typing bursts (played at 3×) and stretches with no input for 2 s or
   more (6×), keeping 300 ms at normal speed after each action and before the next so cause and
   effect stay visible, with 300 ms glides in and out. Nothing changes yet. Show the user the
   `ranges` (what each is, its speed, the time it saves) and the clip's `saved`.
   **Check:** each range starts after one action and ends before the next; the plan's
   `newIssues` is empty.
3. **Speed up or cut it.** To drop a range, `discard_video_edit_plan` and plan again with
   `include` (the ids to keep); then `apply_video_edit_plan`. Add `muteAbove: 2` when the
   recording has sound that would chatter while fast. To cut a stretch instead (a wait nobody
   needs to see), `remove_video_ranges` with its `from` / `to`, which closes up every
   sync-locked track.
   **Check:** `get_video_asset_events` with `track` still lists every click you are keeping,
   at new times, and the project is shorter by the plan's `summary.durationDelta`.
4. **Plan the zooms.** `plan_video_auto_zooms` on each recording clip (after a cut there may be
   several): `zoom`, `leadInMs` 500-700, `holdMs` 1200-2000, `mergeGapMs` 1000-2500 (higher to
   stay zoomed through a busy stretch), `follow: true` when the action is a drag or the pointer
   moves while zoomed. Show the user the returned `zooms`.
   **Check:** every important click is covered by a zoom; `skipped` lists only clicks at the
   very end; the plan's `newIssues` is empty.
5. **Review and apply.** To drop a zoom, change its level or centre it on a point other than
   the click (a dialog that opens elsewhere), `discard_video_edit_plan` and plan again with
   `overrides` by zoom id. Then `apply_video_edit_plan`.
   **Check:** `get_video_frame` at a click's time shows the clip scaled (its rect larger than
   the frame) and the click near the frame's centre, or held at an edge.
   Then `set_video_motion_blur` `amount` 0.6-0.8, with `clip` / `clipAmount: 0` on titles.
   **Check:** `get_video_motion_blur` mid-glide lists the clip `radial` (or `directional` on a
   pan); at a held zoom it lists nothing.
6. **Draw the cursor.** `preview_video_cursor_path` on the clip (before any style: it previews
   the defaults) to see how far the raw pointer jumps; then `set_video_cursor_style` with
   `size` 1.5-2, `smoothing` `medium` (`smooth` for a slow tour), a `click` `{ effect: "ripple",
   color }` that stands out from the app, `idleHideMs` 2000, and `shake` 3-6 when the hand
   trembles. Where the user draws, drags or aims at small targets, give that stretch
   `smoothingRanges` with `none` (sample `t` gives its source times).
   **Check:** `preview_video_cursor_path` again: every entry of `clicks` has `drawnX` / `drawnY`
   equal to `x` / `y`, and `get_video_frame` at a click shows the layer's `cursor` with a click.
7. **Show the shortcuts.** `generate_video_keystroke_overlays` on the clip (after steps 2-3: it
   maps presses through the ramp), with `dryRun: true` first when unsure what it will show, an
   `anchor` clear of the action (default bottom; a corner when the action is at the bottom) and
   `hidden` for private shortcuts. Restyle with `set_video_keystroke_style`. Regenerate after
   any later re-time: it replaces its own overlays only.
   **Check:** the returned `overlays` hold the combos the user expects and `skipped.typing`
   counts the typing left out.
8. **Hide secrets, highlight.** For each private thing, `add_video_region_mask` kind
   `sensitive` with `bounds` in the recording's pixels plus 10-20 px, `from` a few frames before
   it appears, `to` after it goes, `blur` (or `style: "pixelate"`, `pixelSize`) at least the
   text's height; `keys` when it scrolls. To point at one panel, kind `highlight` with `dim`
   0.5-0.7 for the few seconds it matters.
   **Check:** `get_video_frame` at its first and last moments lists the region on the clip's
   layer; `render_video_frame` there shows nothing readable.
9. **Lay out the presenter** (with a webcam track). After every cut and speed-up (ranges do not
   move with ripples), `set_video_layout_range` from start to end with no gaps: `camera-full` for
   the intro, `camera-overlay` for the demo (`size` 0.22-0.28, an `anchor` the clicks avoid,
   `shrinkWhenZoomed: true`), `screen-only` where the bubble would cover a click, `split` for a
   conversation, `camera-full` to close; each later range `transition` 400-600 ms. The camera
   track must be above the screen's (`move_video_track`).
   **Check:** `list_video_layouts` lists the ranges back to back and `check_video_project` has no
   `layout-` warnings; `list_video_layouts` with `time` at a click shows the bubble's `window`
   clear of the click's place; `render_video_frame` inside each range.
10. **Frame it.** `set_video_frame_style` with the destination `aspect`, `padding`,
   `cornerRadius`, `shadow` and a gradient or blurred image `background`;
   `list_video_aspect_presets` names the aspects.
   **Check:** the result's `content` rect sits inside `output`; `render_video_frame` at a zoom.
11. **Check and export.** `check_video_project`, then `export_video_ffmpeg`. Its plain filter
    render leaves the drawn cursor and motion blur out (it says so in `notes`), hides a moving
    region's whole path, and cuts layout transitions with the bubble kept full size; to keep them exact, render frames with the preview's drawing (`renderVideoFrameExact`)
    and pass them as `frames`.

## Decision table

| Situation | Approach |
| --- | --- |
| Clicks a second or two apart (a form) | One zoom: raise `mergeGapMs` so it pans between them |
| A drag, a slider, drawing | `follow: true` for that clip |
| A click opens something elsewhere | `overrides` with a `target` on what opens |
| A full-screen app at 1080p | `zoom` 1.5-2 |
| Small controls, a 4K recording | `zoom` 2.5-3 |
| Long typing | `plan_video_speed_ups` with `source: "typing"`, `factor` 2-3 (still readable), not a cut |
| Waiting for a load, an idle pointer | `plan_video_speed_ups` with `source: "idle-pointer"`, `factor` 6-8; or cut it |
| Narration with long pauses over a moving picture | `plan_video_speed_ups` with `source: "pauses"` (or `"silence"` without a transcript) |
| The sound chatters while fast | `muteAbove: 2` |
| The clip already has a speed ramp | `replaceRamp: true`, including the ranges marked `applied` to keep them |
| The recorded cursor jitters or is hard to see | `set_video_cursor_style` with `size` 1.5-2, `smoothing` medium, `shake` 3-6 |
| Drawing, dragging, precise aiming | `smoothingRanges` with `none` over that stretch (source ms) |
| The pointer rests for long stretches | `idleHideMs` 1500-3000 |
| A clip that loops (a hero video, a GIF) | `loopMs` 500-800 so the cursor ends where it began |
| A mobile or touch demo | `sprite: "touch"`, `click` `{ effect: "circle" }` |
| An email, API key or password on screen | `add_video_region_mask` `sensitive`, bounds plus a margin, from a few frames before it shows |
| The secret scrolls or moves | The same with `keys` at the moments it moves |
| One panel matters for a few seconds | `add_video_region_mask` `highlight`, `dim` 0.5-0.7, over just those seconds |
| Shortcuts drive the demo | `generate_video_keystroke_overlays` (shortcuts and special keys only) |
| A typing tutorial | `generate_video_keystroke_overlays` with `showLetters: true` |
| A shortcut must stay private, or one repeats constantly | `hidden: ["Meta+V"]`, or `mergeMs` up to merge the repeats |
| The action is at the bottom of the screen | `anchor: "top-right"` (or another corner) |
| A webcam over a screen demo | `set_video_layout_range` `camera-overlay`, circle, `shrinkWhenZoomed: true` |
| An intro or outro to camera | `camera-full` ranges either side, with a `transition` into the next |
| Two people, or the face matters as much as the screen | `split` (`ratio` 0.6-0.7 when the screen has small text) |
| The bubble would cover a click | another `anchor` for that range, or `screen-only` over the click |
| Zooms or pans strobe, look choppy | `set_video_motion_blur` `amount` 0.6-0.8 (more `samples` for long glides) |
| A title or overlay blurs as it animates in | `clip` with `clipAmount: 0` on it |
| The clip already keys its scale, x or y (zooms already in) | `remove_video_keyframes` on them, speed up if needed, then plan the zooms |

## Recipes

**Zooms only.** `get_video_asset_events` (`clip`, `kinds: ["click"]`) →
`plan_video_auto_zooms` `{ clip }` → show the `zooms` → `apply_video_edit_plan` `{ plan }` →
`set_video_motion_blur` `{ amount: 0.7 }` → `get_video_motion_blur` `{ time }` mid-glide.

**Speed up the dead time, then zoom.** `plan_video_speed_ups` `{ clip, source: ["typing",
"idle-pointer"] }` → show the `ranges` → `apply_video_edit_plan` `{ plan }` →
`plan_video_auto_zooms` `{ clip }` → `apply_video_edit_plan`.

**One stretch by hand.** When the user names the times, `set_video_speed_ramp` `{ clip,
segments: [{ duration: 4000, speed: 1 }, { duration: 2500, speed: 4 }, { duration: 6000,
speed: 1 }] }` (10 s of source at 4× plays in 2.5 s).

**Cursor.** `preview_video_cursor_path` `{ clip }` → `set_video_cursor_style` `{ clip, size:
1.5, smoothing: "medium", click: { effect: "ripple", color: "#f59e0b" }, idleHideMs: 2000 }` →
`preview_video_cursor_path` `{ clip }` (the `clicks` land on `drawnX` / `drawnY`).

**Secrets and shortcuts.** `add_video_region_mask` `{ clip, kind: "sensitive", bounds: { x,
y, width, height }, from, to, blur: 30 }` → `generate_video_keystroke_overlays` `{ clip,
hidden: ["Meta+V"] }` → `get_video_frame` `{ time: from }` (the layer lists the region).

**Presenter.** `set_video_layout_range` `{ start: 0, end: 3000, type: "camera-full", screen,
camera }` → `{ start: 3000, end, type: "camera-overlay", overlay: { size: 0.25,
shrinkWhenZoomed: true }, transition: { duration: 500 } }` → `list_video_layouts` `{ time }`.

**Social version.** After the zooms, `set_video_frame_style` `{ aspect: "9:16", padding: 0.06,
cornerRadius: 24, shadow: { intensity: 0.4 }, background: { type: "gradient", from, to } }`.

## Pitfalls

- **Zooming before re-timing.** A speed ramp added after the zooms does not move their keys, so
  they land on the wrong moments, and `plan_video_speed_ups` refuses a clip whose scale, x or
  y is keyed. Speed up first; if the zooms are already in, run `remove_video_keyframes` on
  scale, x and y, speed up, and plan the zooms again. Cuts with `remove_video_ranges`
  keep keys on their frames.
- **Zooming every click.** Menus, focus clicks and double clicks add motion without meaning.
  Review the list and turn those off with `overrides`.
- **Too short a lead-in.** Under about 300 ms the zoom lands after the click and the viewer
  misses it.
- **Bouncy springs everywhere.** The overshoot reads as playful; keep `gentle` for a product.
- **Cutting the reaction.** Keep a beat after each action so its result on screen is seen
  (`keepMs`, default 300 for idle stretches).
- **Two speed-up plans on one clip.** Applying a second plan rebuilds the clip's ramp: plan
  every source in one call (a `source` list) rather than one after another.
- **Expecting the recorded cursor to go.** It is baked into the video; the drawn cursor sits on
  top of it. Make the drawn one clearly bigger, and record with the system cursor hidden next
  time.
- **Smoothing a precise action.** A smooth spring rounds off a drawing or a drag: give that
  stretch `smoothingRanges` with `none`. Clicks themselves are always exact.
- **Exporting with the filter render.** It leaves the drawn cursor and motion blur out; render
  frames for them.
- **A region that starts on the secret.** A frame or two of it shows before the blur: start
  `from` a few frames earlier and end `to` later. A region is in the recording's pixels, not the
  frame's: it follows zooms by itself, so never move it to follow one.
- **Keystrokes before the re-time.** Overlays are clips on the timeline; generate them after the
  speed-ups and cuts, and regenerate after any later re-time.
- **Laying out before the cut.** Layout ranges are timeline times and stay put through ripples,
  speed-ups and cuts: lay out last, or move the ranges after a re-time. Leave no gaps: outside
  every range both tracks show as placed, the camera full frame over the demo.
- **Times in the wrong clock.** `get_video_asset_events` with `asset` gives source ms; use
  `clip` or `track` for timeline times when choosing ranges.

## Tools used

- `get_video_project`, `get_video_asset_events`, `get_video_frame`, `render_video_frame`, `check_video_project`: read the recording, its clicks and keys, and check the result
- `set_video_asset_events`: attach the recorder's events when the asset has none
- `plan_video_speed_ups`: find typing and idle stretches and propose speeding them up
- `remove_video_ranges`, `set_video_speed_ramp`: cut dead time, or ramp a stretch by hand
- `plan_video_auto_zooms`, `apply_video_edit_plan`, `discard_video_edit_plan`: propose, review and apply the speed-ups and the zooms
- `remove_video_keyframes`: clear old zoom keys before planning again
- `set_video_cursor_style`, `preview_video_cursor_path`: draw a smooth, larger cursor with click effects, and check its path
- `generate_video_keystroke_overlays`, `set_video_keystroke_style`: show the shortcuts pressed, and restyle them
- `add_video_region_mask`, `update_video_region_mask`, `remove_video_region_mask`: blur or pixelate secrets, highlight one area
- `set_video_layout_range`, `list_video_layouts`, `remove_video_layout_range`, `move_video_track`: lay out the presenter's camera over time
- `set_video_frame_style`, `list_video_aspect_presets`: frame the recording for its destination
- `set_video_motion_blur`, `get_video_motion_blur`: blur the zooms' glides so they do not strobe, and check the streaks
- `export_video_ffmpeg`: deliver
