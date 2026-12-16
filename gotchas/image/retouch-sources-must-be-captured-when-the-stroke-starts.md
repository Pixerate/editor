# [core/image-editor] Retouch Sources Must Be Captured When the Stroke Starts

- **Issue / Symptom**: A Healing Brush stroke sampling Current & Below or All came out matched to its own clone instead of to the photo, and a Clone Stamp stroke running over its own source copied the same pixels on and on.
- **Root Cause**: While a stroke is drawn, `_strokeUpdate` puts the live surface into `state.layers`, so a composite built at the end of the stroke (or a source that reads the live tiles) sees the stroke itself.
- **Solution / Workaround**: `retouchStroke` builds every `PixelSource` (the layer's pre-stroke surface, or a `TilePixelSource` over a compositor and the layer list as they were) in `beginStroke`, and the heal's `finalPaint` reads only those. Sources cache their tiles, so make a new one per stroke.
