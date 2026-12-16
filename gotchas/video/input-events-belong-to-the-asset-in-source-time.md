# [core/video-editor] Input Events Belong to the Asset, in Source Time

- **Issue / Symptom**: Times of clicks and keys go stale after a trim, speed change or ramp if they are stored or shifted on the timeline.
- **Root Cause**: The edit changes which source time each timeline moment shows; only source time stays fixed.
- **Solution / Workaround**: Keep events on `VideoAsset.events` in source ms and map them when read (`videoClipInputEvents`, which inverts `videoClipSourceTime` by bisection for ramps, since a ramp only moves forwards). Never write timeline times back into the asset.
