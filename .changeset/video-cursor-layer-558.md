---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Cursor layer from pointer events (#558). A media clip's `cursor` style draws a cursor over a screen recording from its asset's pointer events: a spring-smoothed path (none, light, medium or smooth, with per-range overrides) pinned to the raw position through every press so clicks land exactly where they happened, shake removal, size, built-in vector sprites, hiding when idle, a glide back to the start before the clip ends, ripple or circle click effects and an optional tilt. The canvas preview and SVG frames draw it over the clip's picture with its transform, so zooms enlarge it; the ffmpeg filter export notes that it is left out. Agents use the new `set_video_cursor_style` and `preview_video_cursor_path` tools; React and Svelte get a `VideoCursorPanel`, shown in `VideoEditor` for a clip whose asset has pointer events.
