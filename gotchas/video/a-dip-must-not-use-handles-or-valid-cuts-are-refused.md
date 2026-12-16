# [core/video-editor] A Dip Must Not Use Handles, or Valid Cuts Are Refused

- **Issue / Symptom**: Setting a dip-to-black between two clips trimmed to the very ends of their media was refused for lack of handles, and the preview played a moment of the next clip's audio before the cut.
- **Root Cause**: Crossfades and wipes play both clips past the cut (half the transition each side), so they need media beyond the out and in points. A dip only shows the outgoing clip before the cut and the incoming one after it, under the colour, but the shared overhang code treated it like a crossfade.
- **Solution / Workaround**: `videoClipOverhang`, `checkVideoProject` and the ffmpeg export treat a dip as needing no handles, and `videoFrameAt` skips the hidden half of each clip for pictures and sound. Any new transition type must decide which side of the cut each clip plays on and update all of these together.
