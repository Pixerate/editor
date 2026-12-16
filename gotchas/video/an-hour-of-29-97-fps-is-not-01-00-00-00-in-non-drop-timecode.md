# [core/video-editor] An Hour of 29.97 fps Is Not `01:00:00:00` in Non-Drop Timecode

- **Issue / Symptom**: With drop-frame turned off at 29.97 fps, an EDL's record timecode started at `00:59:56:12` instead of `01:00:00:00`.
- **Root Cause**: The record start was a clock time (3,600,000 ms). Non-drop timecode counts 30 labels a second while only 29.97 frames pass, so an hour of real time is 107,892 frames, which non-drop labels `00:59:56:12`. Drop-frame skips labels so that it matches the clock.
- **Solution / Workaround**: Count timecode positions in frames, not milliseconds: `videoHourFrames(fps, dropFrame)` gives the frame count of `01:00:00:00` (107,892 in drop-frame, 108,000 in non-drop), and `formatVideoTimecodeFrames` formats a frame count. Count frames at the exact NTSC rate (30000/1001), not a rounded 29.97.
