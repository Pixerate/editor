---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Motion blur from transform velocity (#560). `project.motionBlur` (`{ amount, samples, shutterAngle }`) and a clip's own `motionBlur` amount smear moving pictures along the path their transform takes while the shutter is open: keyframes, entrances, camera moves, auto-zooms, layout transitions and pushes all count, still pictures stay sharp, and a cut does not smear. `videoFrameAt` puts the streak on each moving layer (`VideoLayer.motionBlur`); the canvas preview and SVG frames draw the same averaged copies, and `renderVideoFrameExact` includes it. Camera moves now keep their own blur (`camera.blur` / `blurAngle`) instead of dropping it. The plain ffmpeg export leaves motion blur out and says so in its notes. Agents use the new `set_video_motion_blur` and `get_video_motion_blur` tools (and `motionBlur` in `set_settings` and `update_clip`); React and Svelte get a `VideoMotionBlurPanel` in `VideoEditor` and a clip amount in `ClipInspector`.
