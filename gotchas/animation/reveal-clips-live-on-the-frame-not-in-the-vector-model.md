# [core/animation-editor] Reveal Clips Live on the Frame, Not in the Vector Model

- **Issue / Symptom**: `wipe`, `iris` and `split` (Flair's `entrance.wipe` / `iris` / `split` and `exit.wipe`) need a clip path, but a frame is a `VectorDocument`, which has no clips. Clipping in document units would also disagree with Flair as soon as the node moves or scales.
- **Root Cause**: Flair reveals through a `<clipPath clipPathUnits="objectBoundingBox">` on a wrapper group, so the clip is in the units of the wrapped element's current box (0–1 across it) and follows the element. Its padding (`stroke reach / box + 0.02`, at most 1) is a share of the box, and a box with no width or height (a lone straight line) cannot be clipped.
- **Solution / Workaround**:
  - The clip rides beside the document: `clipRect` (`[x, y, width, height]`) and `clipCircle` (`[cx, cy, r]`) tracks in unit-box space, rounded to 4 places like Flair's `clipParts`, and `MotionFrame.clips` by node id. `motionFrameToSvg` (and so both `<AnimationStage>`s) writes the wrapper through `vectorDocumentToSvg`'s `wrap` option. Anything that draws a `MotionFrame` without `motionFrameToSvg` must apply `clips` itself.
  - The Flair export writes the same wrappers (`<id>--reveal`, `<id>--iris`, clip `…-clip`, shape `…-clip-shape`) and animates only the shape attributes that change. Clip wrappers sit outside the follow wrappers, so the box they measure is the node as it moves, as in the editor.
  - A clip stays after its reveal (open, or shut after a wipe out). Every `enter` opens leftover clips at once, and a reveal sets opacity at its start, or a later fade in (whose `from` holds back to time 0) would hide it all along.
  - A reveal of a node with no box fades instead, and `checkMotionScene` warns `reveal-no-box`.
