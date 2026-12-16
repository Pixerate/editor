# [core/tools] A NaN Playback Target Hung the Tool Call Forever

- **Issue / Symptom**: A tool call under agent playback never returned; the test runner sat silent until its timeout.
- **Root Cause**: A surface's `locate` built a rectangle from a lookup that missed (`rows[undefined]`), so a coordinate was `NaN`. The glide loop stops when its progress reaches 1, and `NaN >= 1` is never true, so it waited one frame after another for ever.
- **Solution / Workaround**: `AgentPlayback` treats a rectangle with any non-finite number as "not found", never glides toward or from a non-finite point, and skips a `type` step whose duration is not a positive finite number. Locators may return null freely; never let a missed lookup turn into `NaN`.
