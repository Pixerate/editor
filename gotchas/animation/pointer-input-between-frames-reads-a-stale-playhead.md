# [core/animation] Pointer Input Between Frames Reads a Stale Playhead

- **Issue / Symptom**: Recorded takes came out with drags quantised to frame times, and with a `ManualClock` every sample recorded since the last frame landed on the same time (a whole drag became an instant jump).
- **Root Cause**: `AnimationPlayer.currentTime` is the time at the last frame it ticked. Pointer events arrive between frames, and a `ManualClock` only ticks the player when `advance` resolves its frame promises, so the clock had moved on but the playhead had not.
- **Solution / Workaround**: Read `player.liveTime` (the playhead at the clock's time now) for input timestamps. `currentTime` stays the right value for drawing. In tests, `await clock.advance(ms)`: it is async and ticks frames only after it settles.
