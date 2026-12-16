# [core/image-editor] Browsers Decode Images to sRGB, So an Opened Image's Own Profile Is Not Kept

- **Issue / Symptom**: A Display P3 JPEG opened with `loadImage` showed as sRGB in `get_color_profile`, and assigning its embedded profile afterwards made it look oversaturated.
- **Root Cause**: An `<img>` drawn to a 2D canvas is colour-managed by the browser into the canvas's sRGB space, so the pixels the editor reads are already sRGB numbers. The file's profile no longer describes them.
- **Solution / Workaround**: Keep sRGB for images that came through the browser decoder (the default). Only PSDs (decoded by us) take their embedded profile as the document's. To keep a wide-gamut working space for a photo, `convert_to_profile` after opening (out-of-sRGB colours are already clipped), or decode the file yourself without colour conversion and `assignProfile(readJpegIcc(bytes))`.
