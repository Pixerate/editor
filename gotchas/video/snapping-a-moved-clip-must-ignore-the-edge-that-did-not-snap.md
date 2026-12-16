# [core/video-editor] Snapping a Moved Clip Must Ignore the Edge That Did Not Snap

- **Issue / Symptom**: Dragging a clip so its end lands near another clip's start did not snap; the clip stayed exactly where the pointer left it.
- **Root Cause**: `planVideoClipDrag` snaps both the head and the tail and keeps whichever moved the clip less. An edge with no snap point nearby "moves" it by 0, so it always won.
- **Solution / Workaround**: Only edges that actually snapped (a non-zero shift) compete; with none, the raw position is kept.
