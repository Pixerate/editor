# [core/video-editor] Keystroke Overlays Are Timeline Clips: Generate Them After Re-timing

- **Issue / Symptom**: After a speed-up or cut, the `⌘Z` overlays showed at the old moments.
- **Root Cause**: Unlike regions and the cursor, overlays are real text clips on the keystroke track, placed in timeline time when generated.
- **Solution / Workaround**: Generate after the speed-ups and cuts, and regenerate after any later re-time: `generate_video_keystroke_overlays` replaces only the generated clips (those with a `keystroke` field) overlapping its source clip, in one undo step. `videoKeystrokeTrack` returns `null` (not `undefined`) when there is none.
