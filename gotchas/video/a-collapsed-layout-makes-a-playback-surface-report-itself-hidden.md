# [react|svelte/video-editor] A Collapsed Layout Makes a Playback Surface Report Itself Hidden

- **Issue / Symptom**: Video scripts in a narrow demo pane ran with no agent cursor.
- **Root Cause**: At narrow widths the editor's grid column collapses to zero width, so the timeline's box is 0 px wide and the surface's `visible()` (box has a size) is false. Playback then runs calls instantly, as designed.
- **Solution / Workaround**: This is intended (there is nothing on screen to point at). Check playback at a desktop width; give hosts a layout where the timeline keeps a width.
