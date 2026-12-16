# [core/video-editor] ffmpeg Region Filters Run Before Re-timing, in Input Time

- **Issue / Symptom**: An exported blur appeared at the wrong moment on a trimmed or sped-up clip, or covered the wrong pixels after scaling.
- **Root Cause**: The region filters (split, crop, boxblur or a pixelating scale, overlay; drawbox for highlights) run on the raw input before `setpts` and `scale`, so `enable='between(t,…)'` is in the input's clock, which starts at `in - lead*speed` (or `in + span.from` for a ramp), and boxblur refuses a luma radius above `min(w,h)/2-1` (chroma `min/4-1`).
- **Solution / Workaround**: Build windows with the clip's input start, clamp at 0 and clamp the blur radii. A keyframed region exports as the box holding every key, and overlapping highlights draw separately; both add a note. Render frames with the preview's drawing to export them exactly.
