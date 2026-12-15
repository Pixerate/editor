---
name: pixerate-video-review
description: Pre-delivery quality review workflow in the Pixerate video editor - verifying timeline health and gaps, house-style rules, visual contact sheets across cuts and text cards, colour scopes and clipping, caption and transcript accuracy, and reporting verified vs unverified coverage before export. Use when asked to review, audit, QC, QA, or check a finished video or rough cut before delivery or after fixes, or when check_video_project, render_video_frame, get_video_scopes and get_video_transcript are available. Load with pixerate-video-editor, which lists every tool.
metadata:
  kind: workflow
  reference: pixerate-video-editor
---

# Pre-delivery video review

Every edit needs a final quality pass against the actual timeline, frames, scopes and text
before export or delivery. Fix blocking issues first, re-verify the changed section, and report
clearly what was checked and what could not be verified from sampled frames alone.

This skill is the method. `pixerate-video-editor` has the full tool reference.

## Goal and quality bar

- Project integrity is clean: `check_video_project` reports zero errors and `find_video_gaps`
  shows no unintended black frames or dead air.
- House style matches: `check_video_style` passes (frame rate, aspect ratio, title sizing,
  transitions and brand palette).
- Picture and levels hold across shots: `render_video_frame` contact sheets show legible titles
  and captions inside safe areas with clean cuts, and `get_video_scopes` shows no unintended
  black frames or blown clipping.
- Copy and captions are exact: every on-screen title and caption matches the brief and
  `get_video_transcript`, and `export_video_captions` is not stale.
- Coverage is disclosed honestly: sampled frames and timeline data verify layout, copy and
  static colour, not continuous between-frame motion or external audio playback.

## Inputs to confirm

- **The brief or shot list:** required duration, target aspect ratio and exact on-screen copy.
- **House style or brand rules:** when available, load `get_style` with domain "video-editor".
- **Scope:** whether to apply safe fixes directly or report findings first.

## Working method

1. **Audit project health.** Run `get_video_project`, `check_video_project` and
   `find_video_gaps`. Check duration, resolution, frame rate and any missing assets or overlaps.
   **Check:** zero project errors and no unintended gaps.
2. **Check house style** when a style profile exists: run `check_video_style`. Apply mechanical
   fixes (frame rate, title sizes, transitions) with `fix_video_style` when asked.
   **Check:** remaining style findings are reviewed or resolved.
3. **Inspect frames across the timeline.** Build a list of timestamps: the opening frame, final
   frame, every cut boundary, every text or title card, and regular samples across long shots.
   Call `render_video_frame` with `times` for contact sheets and `get_video_frame` at cuts to
   verify layer order and audio gains.
   **Check:** no cropped subjects, broken transitions, overlapping text or off-safe-area titles.
4. **Measure levels and audio.** Run `get_video_scopes` on representative shots and suspected
   problem frames for clipping, black frames or sudden colour jumps; check `get_video_audio_levels`
   for silence gaps or excessive gain.
   **Check:** luma and channels stay inside valid ranges; dialogue and music levels balance.
5. **Verify copy and captions.** Read `get_video_transcript` and inspect every text clip and
   caption against the brief. If the cut changed after captioning, regenerate with
   `generate_video_captions` and check `export_video_captions` is up to date.
   **Check:** zero typos, no clipped words, and non-stale caption exports.
6. **Fix and re-check (cap at two cycles).** Apply targeted fixes (`close_video_gaps`,
   `update_video_clip`, `edit_video_caption`), then re-run `check_video_project` and
   `render_video_frame` on the modified timestamps. If a defect remains after two passes, report
   it clearly with its timestamp and severity instead of looping.
7. **Deliver the review note.** Summarize pass/needs-fix status, list any remaining issues
   (blocking vs minor with timestamps), and explicitly note coverage limits (for example,
   sampled-frame visual check without live audio playback).

## Decision table

| Finding | Fix |
| --- | --- |
| Unintended gap between clips | `close_video_gaps` across tracks |
| House-style frame rate or title mismatch | `fix_video_style` for mechanical fixes |
| Misspelled title or wrong position | `update_video_clip` on the text clip, then re-render that frame |
| Stale or missing caption export | `generate_video_captions`, then `export_video_captions` |
| Clipped highlights or sudden black frame | Adjust clip `grade` (`update_video_clip`) or trim the stray frame |
| Cut-in-progress or awkward transition frame | Adjust `set_video_transition` duration or trim clip handles |

## Recipes

**Quick pre-export audit.** `check_video_project` → `find_video_gaps` → `render_video_frame`
with `times` spanning start, cuts and end → `get_video_scopes` on the darkest and brightest shots.

**Close gaps and re-verify.** `find_video_gaps` → `close_video_gaps` → `check_video_project`
and `find_video_gaps` again to confirm zero gaps remain.

## Pitfalls

- **Reviewing only the first frame.** Sample every shot, cut and text card across the full
  duration.
- **Ignoring stale captions.** Editing clips invalidates earlier caption timings until
  `generate_video_captions` runs again.
- **Claiming full playback verification.** Frame sampling and timeline numbers cannot confirm
  smooth between-frame motion or audible artefacts after export; disclose what was checked.
- **Unlimited repair loops.** Cap automated fixes at two review cycles and escalate remaining
  issues with exact timestamps.

## Tools used

- `get_video_project`, `check_video_project`, `find_video_gaps`: inspect timeline structure and errors
- `check_video_style`, `fix_video_style`: audit and repair house-style rules
- `get_video_frame`, `render_video_frame`: inspect layer order, cuts and contact sheets
- `get_video_scopes`, `get_video_audio_levels`: measure luminance, clipping and audio levels
- `get_video_transcript`, `generate_video_captions`, `edit_video_caption`, `export_video_captions`: verify spoken copy and caption sync
- `close_video_gaps`, `update_video_clip`, `set_video_transition`, `undo_video`: apply and revert targeted fixes
