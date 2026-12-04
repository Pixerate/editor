---
name: pixerate-video-screen-demo
description: The screen demo workflow in the Pixerate video editor - turning a raw screen recording into a product demo or tutorial by reading its input events (clicks, keys, pointer), speeding up or cutting the dead time between actions, zooming in on each click with springy automatic zooms reviewed as a plan, framing it with padding, rounded corners, a shadow and a background, and exporting. Use when asked to polish a screen recording, make a product demo, walkthrough, tutorial or screencast, zoom in where the user clicks, add auto zooms, speed up idle or typing stretches, or frame a recording nicely, or when get_video_asset_events and plan_video_auto_zooms are available. Load with pixerate-video-editor, which lists every tool.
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
  easing back out after; no zoom ever shows past the picture's edge.
- Dead time (no clicks or keys for more than about 2 s) is cut or played at 3-8× with a short
  glide in and out, so the demo keeps moving; the actions themselves play at 1×.
- The picture is framed: a destination aspect, padding 0.06-0.1, rounded corners 16-32 px, a
  soft shadow and a calm background (`set_video_frame_style`).
- `check_video_project` has no errors; the zooms apply as one undo step, so the user can take
  them back.

## Inputs to confirm

Ask when you cannot tell from the project; say what you assumed when you can.

- **Which clicks matter.** Default all; drop menu-opening or accidental clicks after review.
- **Zoom level.** 2× by default; 1.5× for a large, simple app; 2.5-3× for small controls.
- **Dead time.** Cut it (fastest) or speed it up (keeps continuity; the default for typing).
- **Destination.** 16:9 for the web, 9:16 or 4:5 for social: the frame style's `aspect`.

## Working method

1. **Read the events.** `get_video_project` for the recording's clip and asset (its
   `inputEvents`); without them, attach the recorder's log with `set_video_asset_events`. Then
   `get_video_asset_events` with `clip` and `kinds: ["click", "key"]` for timeline times.
   **Check:** the click count matches what the user expects; no `events-out-of-range` issue.
2. **Find the dead time.** Gaps of more than about 2 s between consecutive click and key
   times, keeping 300-500 ms after an action and before the next so cause and effect stay
   visible.
   **Check:** each stretch you will change starts after one action and ends before the next.
3. **Speed up or cut it.** Cut with one `remove_video_ranges` call (it closes up every
   sync-locked track). Or speed it up with `set_video_speed_ramp` on the clip: 1× round the
   actions and 4-6× across each dead stretch, with 300 ms `toSpeed` glides between.
   **Check:** `get_video_asset_events` with `track` still lists every click you are keeping,
   at new times, and the project is shorter.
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
6. **Frame it.** `set_video_frame_style` with the destination `aspect`, `padding`,
   `cornerRadius`, `shadow` and a gradient or blurred image `background`;
   `list_video_aspect_presets` names the aspects.
   **Check:** the result's `content` rect sits inside `output`; `render_video_frame` at a zoom.
7. **Check and export.** `check_video_project`, then `export_video_ffmpeg`.

## Decision table

| Situation | Approach |
| --- | --- |
| Clicks a second or two apart (a form) | One zoom: raise `mergeGapMs` so it pans between them |
| A drag, a slider, drawing | `follow: true` for that clip |
| A click opens something elsewhere | `overrides` with a `target` on what opens |
| A full-screen app at 1080p | `zoom` 1.5-2 |
| Small controls, a 4K recording | `zoom` 2.5-3 |
| Long typing | A speed ramp at 2-3× (still readable), not a cut |
| Waiting for a load, an idle pointer | Cut it, or 6-8× |
| The clip already keys its scale, x or y | `remove_video_keyframes` on them, then plan |

## Recipes

**Zooms only.** `get_video_asset_events` (`clip`, `kinds: ["click"]`) →
`plan_video_auto_zooms` `{ clip }` → show the `zooms` → `apply_video_edit_plan` `{ plan }`.

**Speed up an idle stretch from 4 s to 14 s of a 20 s clip.** `set_video_speed_ramp` `{ clip,
segments: [{ duration: 4000, speed: 1 }, { duration: 2500, speed: 4 }, { duration: 6000,
speed: 1 }] }` (10 s of source at 4× plays in 2.5 s), then plan the zooms.

**Social version.** After the zooms, `set_video_frame_style` `{ aspect: "9:16", padding: 0.06,
cornerRadius: 24, shadow: { intensity: 0.4 }, background: { type: "gradient", from, to } }`.

## Pitfalls

- **Zooming before re-timing.** A speed ramp added after the zooms does not move their keys, so
  they land on the wrong moments. Ramp first; if the zooms are already in, run
  `remove_video_keyframes` on scale, x and y and plan again. Cuts with `remove_video_ranges`
  keep keys on their frames.
- **Zooming every click.** Menus, focus clicks and double clicks add motion without meaning.
  Review the list and turn those off with `overrides`.
- **Too short a lead-in.** Under about 300 ms the zoom lands after the click and the viewer
  misses it.
- **Bouncy springs everywhere.** The overshoot reads as playful; keep `gentle` for a product.
- **Cutting the reaction.** Keep a beat after each action so its result on screen is seen.
- **Times in the wrong clock.** `get_video_asset_events` with `asset` gives source ms; use
  `clip` or `track` for timeline times when choosing ranges.

## Tools used

- `get_video_project`, `get_video_asset_events`, `get_video_frame`, `render_video_frame`, `check_video_project`: read the recording, its clicks and keys, and check the result
- `set_video_asset_events`: attach the recorder's events when the asset has none
- `remove_video_ranges`, `set_video_speed_ramp`: cut or speed up dead time
- `plan_video_auto_zooms`, `apply_video_edit_plan`, `discard_video_edit_plan`: propose, review and apply the zooms
- `remove_video_keyframes`: clear old zoom keys before planning again
- `set_video_frame_style`, `list_video_aspect_presets`: frame the recording for its destination
- `export_video_ffmpeg`: deliver
