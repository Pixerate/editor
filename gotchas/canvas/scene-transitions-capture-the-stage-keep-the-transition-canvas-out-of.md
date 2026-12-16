# [core/canvas] Scene Transitions Capture the Stage: Keep the Transition Canvas Out of the Second Capture

- **Issue / Symptom**: A provider transition between canvas scenes needs a picture of the view before and after the jump. If the canvas that plays the transition sits on the stage when the "after" view is captured, the after frame contains the before frame, and the transition dissolves into itself.
- **Root Cause**: `transitionCanvasView` covers the stage with its canvas as soon as the "before" view is captured (so the jump is hidden), and `rasterizeElement` captures every descendant of the stage.
- **Solution / Workaround**: The transition canvas is marked `data-capture="overlay"`, which is in `CAPTURE_OVERLAY_SELECTORS`, so captures leave it out. Any other layer you put over the stage during a transition needs the same mark. If capturing fails (no provider, an unknown effect, a capture error), `transitionCanvasView` removes its canvas and just jumps.
