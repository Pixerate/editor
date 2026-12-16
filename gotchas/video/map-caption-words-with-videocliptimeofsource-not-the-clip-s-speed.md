# [core/video-editor] Map Caption Words With `videoClipTimeOfSource`, Not the Clip's Speed

- **Issue / Symptom**: Captions drifted later and later through a speed ramp, while the cut transcript (`videoTimelineTranscript`) looked right on clips at a constant speed.
- **Root Cause**: `videoTimelineTranscript` maps words with the clip's single speed (`videoClipSpeed`), which is only right without a `timeRemap`.
- **Solution / Workaround**: `videoCaptionSourceWords` maps each word's start and end with `videoClipTimeOfSource` (it bisects the ramp) and keeps a word only when its middle plays. Use it, or that function, for anything that has to land on a word through a ramp.
