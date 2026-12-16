# [core/video-editor] A Clip Effect's Path Is in Its Source's Pixels, Not the Frame's

- **Issue / Symptom**: A path drawn on the preview, given to a clip effect as frame points, ran in the wrong place on a clip that was contained, moved, scaled or turned.
- **Root Cause**: Clip effects render over the clip's picture as it comes from the source (a media clip's own size), before placement. Effect clips render at the project frame and are placed over it. A path control's points are "frame pixels" of the picture the effect renders.
- **Solution / Workaround**: `setEffectPath` maps frame points through `videoClipPicture` / `framePointsToPicture` (undo the clip's rotation about its placed rect's centre, then scale into the source size) at the clip's first frame. Mask outlines (`videoClipMaskOutline`) are turned with their clip first. Animated placement uses the first frame's; give the path again after big moves.
