---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Keystroke overlays and region masks for screen recordings (#561). The shortcuts pressed in a screen recording, read from its asset's key events through the clip's trim, speed and ramp, become title clips such as `⇧⌘P` or `⌘Z ×3` on a keystroke track that keeps their style. Typing is left out unless letters are shown, hidden combos are dropped and repeats merge. Regenerating replaces only that clip's earlier overlays, as one undo step. Text clips gain an `anchor` (a side or corner) and a `margin`, drawn the same by canvas, SVG and ffmpeg. A media clip's `regions` blur or pixelate part of its picture (`sensitive`) or dim everything outside it (`highlight`), with static or keyframed bounds in source time and pixels, so they follow trims, speed changes and zooms. The canvas preview and SVG frames draw them inside the layer's picture, and the ffmpeg export uses crop, boxblur or a pixelating scale, overlay and drawbox. Agents use the new `generate_video_keystroke_overlays`, `set_video_keystroke_style`, `add_video_region_mask`, `update_video_region_mask` and `remove_video_region_mask` tools; React and Svelte get `VideoKeystrokePanel` and `VideoRegionMaskPanel`, shown in `VideoEditor`.
