# [core/paint] Sequential Retouching on a Mask Needs an RGBA View, and an Empty Mask Tile Is Black, Not Transparent

- **Issue / Symptom**: The Smudge did nothing on a "hide all" mask, and on other masks it skipped whole tiles.
- **Root Cause**: `TileMedium` and `SmudgeTip` work on RGBA tiles, where a missing tile means transparent and a locked layer skips transparent pixels. A mask has one byte per pixel, and a missing tile (default 0) holds the value black.
- **Solution / Workaround**: `PaintStrokeSession` wraps a one-channel target in `rgbaViewOfGrey`: it expands every tile it reads (an empty one as zeros) to opaque grey RGBA with transparency locked, and `flush` writes the red channel back through `writeTile` after each push. The Sponge refuses masks, since a mask has no saturation.
