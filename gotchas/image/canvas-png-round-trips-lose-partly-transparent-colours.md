# [core/image-editor] Canvas PNG Round Trips Lose Partly Transparent Colours

- **Issue / Symptom**: Painted pixels with alpha below 255 came back with slightly different colours after saving layers as PNG through a canvas and loading them again.
- **Root Cause**: Canvas 2D stores premultiplied alpha, so `putImageData` / `toDataURL` / `getImageData` round colours of partly transparent pixels (and drop the colour of transparent ones). `toDataURL` is also the only synchronous canvas encoder, and there is none in Node or workers.
- **Solution / Workaround**: Layer assets use the TypeScript PNG codec in `raster/png.ts` (with `raster/zlib.ts`), which is exact, synchronous and DOM-free. Encodings are memoised per surface, so saving unchanged layers costs nothing.
