---
"@pixerate/editor": minor
---

Video keyframes take spring eases (#551): `ease: { spring: 'gentle' | 'quick' | 'bouncy' | 'slow' | { stiffness, damping, mass } }` on `set_video_keyframes`, effect keyframes and documents. The spring (the animation editor's `springAt` and presets) is stretched to settle exactly at the next key whatever the gap, may overshoot, splits exactly (a `span` of the curve), is sampled for the ffmpeg export and refused on speed ramps when it would play backwards. New `VideoSpringEase`, `VIDEO_SPRING_PRESETS`, `VIDEO_SPRING_EASE_SCHEMA`, `isVideoSpringEase`, `isLinearVideoEase` and `videoSpringParams`; `videoEaseToAnimationEasing` takes the segment length to convert a spring for effect authoring.
