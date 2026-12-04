---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Speed up dead time instead of cutting it (#554). `planVideoSpeedUps` finds stretches of a clip's source from silence (measured sound), pauses between transcript words, typing bursts (key presses closer than `gapMs`, long and fast enough) or an idle pointer (no clicks, keys or pointer moves), one source or several, keeps a normal-speed margin next to the action, and plays each stretch at `factor`× the clip's speed through a speed ramp with short glides in and out. With `muteAbove` it dips the clip's volume where it plays faster. It reports the time each stretch and the whole clip saves, and proposes the ramp as an edit plan applied as one undo step. Clips whose transform, opacity or volume is keyed are refused (keys are in clip time and would drift: speed up before zooming), and so is an existing speed ramp unless `replaceRamp` rebuilds it. New agent tool `plan_video_speed_ups` (with `include` to keep only some ranges); the `pixerate-video-screen-demo` workflow skill uses it for dead time. `VideoSpeedUpPanel` in React and Svelte (source, factor, min length, Find, Apply per range and Apply all), shown in `VideoEditor` for a video or audio clip, with the found stretches marked on the clip in `VideoTimeline` (new `highlights` prop).
