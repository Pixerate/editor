# [core/paint] A Glaze Must Be Shaded Over What Is Below as the Compositor Blends It

- **Issue / Symptom**: Blue glazed over a dried yellow wash came out blue-grey instead of green.
- **Root Cause**: The film was laid over the layer pixel mixed with the paper in *linear* light, but the compositor blends a semi-transparent pixel over the paper in *encoded* sRGB. A dark yellow channel at alpha 0.9 is 10 % of the paper in linear light (bright) but 0.1 × 255 encoded (dark), so the glaze saw a much lighter yellow than the screen showed.
- **Solution / Workaround**: `filmPixel` / `shadeTile` blend the pixel over the paper in encoded values first (`a·C + (1 − a)·P`) and only then convert to linear (`srgbByteToLinear` interpolates the byte table). The result goes back as colour plus alpha over the paper colour (exact over the paper), never lowering the pixel's own alpha.
