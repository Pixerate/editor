# [core/tools] Playback Waits Must Be Timed by the Clock, Not Counted in Frames

- **Issue / Symptom**: In a background tab, a glide of 50 frames took 50 seconds and blocked the tool call.
- **Root Cause**: Browsers throttle `setTimeout` in hidden tabs to about once a second, and suspend `requestAnimationFrame`.
- **Solution / Workaround**: `AgentPlayback` tweens by elapsed `clock.now()` (a throttled tab just draws fewer frames, never takes longer), and the canvas surfaces report `visible() === false` while `document.visibilityState` is `hidden`, so calls then run instantly. Never make a tool call wait on animation frames.
