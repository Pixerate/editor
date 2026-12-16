# [core/video-editor] A Rippled Speed-Up Is Refused When Another Track Holds a Clip Across the Clip's End

- **Issue / Symptom**: `plan_video_speed_ups` (or `VideoSpeedUpPanel`'s Apply) on a screen recording failed with "Rippling out 10.40 s–20.00 s would pull track "v2" out of sync", although only one clip was being sped up.
- **Root Cause**: A speed-up shortens the clip through `set_time_remap` with `ripple: true`, which closes the time it saves on every sync-locked track. A background or music clip on another sync-locked track that runs across that stretch cannot be closed up, so the whole edit is refused (all or nothing).
- **Solution / Workaround**: Plan with `ripple: false` (the clip ends earlier and leaves a gap), turn the other track's sync lock off (`update_video_track` with `syncLocked: false`), or trim that clip first. The planner appends the `ripple: false` hint to the error. Tests and demo projects with a full-length background clip need `syncLocked: false` on its track.
