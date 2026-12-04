---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Frame styles for video projects (#555). `project.frame` sets the output aspect (a preset such as 9:16 or an exact size) and frames the composition inside it with padding, rounded corners, a soft shadow, an inset border and a colour, gradient or blurred image background. The canvas preview, SVG frames and the ffmpeg export draw it the same way. Agents use the new `set_video_frame_style` and `list_video_aspect_presets` tools; React and Svelte get a `VideoFrameStylePanel`, shown in `VideoEditor`.
