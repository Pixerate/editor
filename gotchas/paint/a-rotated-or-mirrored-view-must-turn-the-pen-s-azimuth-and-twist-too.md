# [core/paint-editor] A Rotated or Mirrored View Must Turn the Pen's Azimuth and Twist Too

- **Issue / Symptom**: With the canvas view rotated, a tilted pencil shaded in a different direction on screen than with the view upright, and barrel-rotation brushes turned the wrong way when the view was mirrored.
- **Root Cause**: Pointer Events report tilt, azimuth and twist in screen space. The view maps positions to document space, but nothing mapped the pen's orientation.
- **Solution / Workaround**: `pointerToPenPoint(event, x, y, view)` converts tilt to altitude / azimuth and then `viewPenToDocument` subtracts the view rotation (and reflects for mirroring) from the azimuth and twist. Bindings must pass the view; recorded strokes store document-space values, so replays do not depend on the view.
