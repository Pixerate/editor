# [core/video-editor] Region Masks Are in Source Time and Pixels, So Never Move Them to Follow a Zoom

- **Issue / Symptom**: A blur over an email drifted off it during an auto-zoom, or started too late after a speed-up, when its bounds were written in frame pixels or its times on the timeline.
- **Root Cause**: Zooms, speed changes, ramps and trims change where and when the recording's pixels appear in the frame; a box fixed in frame space or timeline time does not follow them.
- **Solution / Workaround**: `VideoMediaClip.regions` store `from` / `to` / `keys[].t` in the asset's source ms and bounds in its source pixels (like input events). `videoLayerRegions` maps them into the layer's rect each frame, and the renderers draw them inside the layer's picture. The tools take timeline times and convert; never shift regions after a re-time or zoom.
