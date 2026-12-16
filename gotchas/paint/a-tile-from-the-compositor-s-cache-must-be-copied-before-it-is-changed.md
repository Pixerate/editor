# [core/raster] A Tile From the Compositor's Cache Must Be Copied Before It Is Changed

- **Issue / Symptom**: An effect applied to a layer's content tile in the blend step (the live edge cast) can leak into later renders, or into other layers that share the tile.
- **Root Cause**: `contentTile` returns the surface's own tile data when the tile is aligned and unfiltered, and filtered tiles come from `contentCache`. Both are shared buffers, not copies.
- **Solution / Workaround**: Copy the tile (`new Uint8ClampedArray(content)`) before changing it, as `runStep` does for `edge.ambient`. Anything that depends only on the layer's own pixels and mask belongs in its pixel filters instead (`PixelFilterSpec`, cached per surface), as decontamination and despill do. The deep compositor draws those layers alone at 8 bits, so strip the live cast from the solo layer and apply it in float.
