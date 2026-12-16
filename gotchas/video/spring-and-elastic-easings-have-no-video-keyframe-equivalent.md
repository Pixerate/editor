# [core/video-editor] Spring and Elastic Easings Have No Video Keyframe Equivalent

- **Issue / Symptom**: Writing an effect authored with spring or elastic keyframes back to a clip effect failed, because video keys only take linear, hold, the CSS named eases and cubic-bezier.
- **Root Cause**: Springs and elastics are physical simulations, not curves through two handles.
- **Solution / Workaround**: `videoEffectValuesFromDocument` samples those segments into 12 linear steps and says so in `notes`. Non-numeric keyframed controls (colours) keep their first value, also noted. Converting video keys to an authoring document is lossless (`videoEaseToAnimationEasing`).
