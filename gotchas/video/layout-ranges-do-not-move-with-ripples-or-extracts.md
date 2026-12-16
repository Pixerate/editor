# [core/video-editor] Layout Ranges Do Not Move With Ripples or Extracts

- **Issue / Symptom**: After a ripple delete, an extract or a speed-up of a screen recording, the camera bubble switched layout in the middle of a sentence or a click, and a camera-full intro covered part of the demo.
- **Root Cause**: `project.layouts` is a project-level list in timeline time, like markers on no track. The edit reducer shifts clips on sync-locked tracks but leaves the layout ranges where they are, so a cut moves the content under a range, not the range.
- **Solution / Workaround**: Lay out last, once the cut is final, or re-time the ranges with `set_video_layout_range` after a later cut. `list_video_layouts` shows each range's times, and `render_video_frame` inside each range confirms what it covers. The skills say the same.
