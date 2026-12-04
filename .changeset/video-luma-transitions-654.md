---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Luma-map wipe transitions (#654). A new `luma-map` transition type reveals the incoming clip through a grey map as a threshold sweeps it: seeded fractal noise, a linear ramp, a radial or diamond distance, a clock angle, or an image asset's brightness (`transition.luma`), with `invert`, a soft edge (`softness`) and an optional coloured border band ahead of the edge (`borderWidth`, `borderSoftness`, `borderColor`). Presets `noise-dissolve`, `soft-wipe`, `ink-bleed` and `radial-border-wipe` (`VIDEO_LUMA_PRESETS`, `videoLumaPreset`). The canvas preview, SVG frames and the ffmpeg export draw the same map and ramps; an image map's asset is checked and cannot be removed while a transition uses it. Agents set it with `set_video_transition` (`preset`, `luma`; the result includes the resolved map) and read the looks with the new `list_video_transition_presets` tool. React and Svelte `ClipInspector` get luma controls (look, map, map image, seed, angle, softness, border and colour, invert); `videoTransitionWithType` and `videoLumaTransitionWith` are the shared helpers.
