# [react|svelte/image-editor] Agent Playback Mixes the Canvas and the Panels in One Coordinate Space

- **Issue / Symptom**: The agent's cursor has to reach both the image (document pixels, zoomed and panned on the canvas) and the editor's own tabs and sliders (plain DOM), but a playback surface has one coordinate space.
- **Root Cause**: Plans speak document pixels, while the panels sit outside the canvas, where no document point is drawn.
- **Solution / Workaround**: The surface stays in document pixels, and `locate` maps a panel element's client rectangle *into* document pixels with `canvasToImagePoint`. The layer maps every point back out with `imageToCanvasPoint`, relative to the editor's root, so a point outside the image still lands on the right control. Panels change the layout (the Paint tab's side panel is taller), so map at draw time from live refs, never from a cached rectangle.
