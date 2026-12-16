# [core/video-editor] An Adjustment Clip's `track` Field Overwrote the Track in Tool Results

- **Issue / Symptom**: Designing the adjustment clip with a `track` field (the track it targets) broke `get_video_project` and every tool result. Clip outputs are built as `{ track: <the track it is on>, ...clip }`, so the clip's own field replaced the track it sits on.
- **Root Cause**: Clip fields are spread into tool results and inspector rows alongside the location fields.
- **Solution / Workaround**: The target is `targetTrack`. Avoid clip fields named `track`, `end` or `source`, which tool outputs add.
