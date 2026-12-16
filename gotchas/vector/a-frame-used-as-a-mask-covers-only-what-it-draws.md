# [core/vector] A Frame Used as a Mask Covers Only What It Draws
- **Issue / Symptom**: A clip group whose mask is an empty frame without a fill hides all its contents, although the frame has a rectangle and bounds.
- **Root Cause**: `vectorMaskRegionShapes` swaps a frame for `vectorFrameDrawn` (a clip group of its fill and children), so the region is the fill and the children clipped to the rectangle. The rectangle itself is only the clip, which covers nothing on its own.
- **Solution / Workaround**: Give a frame used as a mask a fill (or contents) where it should let art through. The Swift port follows the TS (`VectorModelTests.testUnportedFeaturesThrow` pins it).
