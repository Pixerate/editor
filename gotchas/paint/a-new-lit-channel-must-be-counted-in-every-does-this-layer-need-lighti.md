# [core/paint-editor] A New Lit Channel Must Be Counted in Every "Does This Layer Need Lighting?" Check

- **Issue / Symptom**: Flocked velvet was laid (the layer's `ThickChannels.flock` had tiles) but the composite showed plain paint: no sheen, no change with the view tilt.
- **Root Cause**: The lighting pass is skipped for layers that need none, and that is decided in more than one place: `LitCache.lit` returns the colour unlit without relief or film, and the controller's composite (`hasThick` before `cache.lit`) checks height, material and film tiles only. A layer whose only lit channel is new never reaches `lightTile`.
- **Solution / Workaround**: When a channel changes how a layer is lit, add it to `hasThickChannels`, to `LitCache.lit`'s early return and cache inputs, and to the controller's `hasThick` check, and test the render of a layer that has only that channel.
