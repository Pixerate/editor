# [core/video-editor] The Drawn Cursor Sits Over the Recorded One, and the ffmpeg Filter Export Leaves It Out

- **Issue / Symptom**: With a cursor style the recording shows two cursors, and the exported MP4 shows only the recorded one.
- **Root Cause**: The recorded cursor is pixels in the video and cannot be removed. The cursor layer is drawn by the preview's drawing (`drawVideoFrame`, `videoFrameToSvg`); ffmpeg's filter graph has no way to draw spring-smoothed vector paths per frame, so `toVideoFfmpeg` adds a note instead.
- **Solution / Workaround**: Make the drawn cursor clearly larger (`size` 1.5-2) so it reads as the cursor, and record with the system cursor hidden when possible. To export it, render frames with `renderVideoFrameExact` and pass them as `frames`.
