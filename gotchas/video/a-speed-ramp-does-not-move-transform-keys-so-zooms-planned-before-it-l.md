# [core/video-editor] A Speed Ramp Does Not Move Transform Keys, So Zooms Planned Before It Land on the Wrong Moments

- **Issue / Symptom**: Automatic zooms (#553) applied to a screen recording, then a speed ramp to hurry the dead time: the zooms now arrive before or after their clicks.
- **Root Cause**: Keyframes are in clip time. `set_time_remap` changes which source time each clip moment shows (and the clip's length) but leaves the transform keys where they were; clicks are kept in source time and re-map, the keys do not. Cuts (`remove_video_ranges`, `split_clip`) are fine: splits keep each key on its frame.
- **Solution / Workaround**: Re-time first, zoom second: `planVideoAutoZooms` maps clicks through trims, speed and ramps. If the zooms are already in, remove the scale, x and y keys and plan again. The `pixerate-video-screen-demo` skill and `pixerate-video-editor` say so.
