---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Elastic intro / outro retiming and exit-pinned title clips (#650). A motion scene's `stretch` and a title, effect, colour or adjustment clip's `stretch` protect an intro and an outro that keep their pace while only the middle stretches or shrinks when the scene is fitted (`fit_animation` `mode: "elastic"`) or the clip trimmed; below `intro + outro` the middle is skipped and both squeeze in proportion. A clip's exit is pinned to its out point unless `animateOut.at` sets it by hand, and a text clip's `reference` frame size scales its type size and margin by `min(vw / w, vh / h)`. New agent tools `set_animation_stretch`, `clear_animation_stretch`, `set_video_clip_stretch`, `clear_video_clip_stretch`, `set_video_clip_exit_time` and `clear_video_clip_exit_time`; inspector controls in `SceneSettings` and `ClipInspector` for React and Svelte.
