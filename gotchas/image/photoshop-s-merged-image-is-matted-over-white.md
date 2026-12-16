# [core/image-editor] Photoshop's Merged Image Is Matted Over White

- **Issue / Symptom**: Partly transparent pixels of a PSD's merged image read lighter than the layers composite to (a red layer at 80 % read as `255, 51, 51, 204`, not `255, 0, 0, 204`), and our exported merged image looked darker in viewers that use it.
- **Root Cause**: Photoshop stores the merged image's colour blended over white where it is transparent (`c × a + 255 × (1 − a)`). The PSD spec does not say so.
- **Solution / Workaround**: `matteWhite` before writing the merged image, `unmatteWhite` after reading one with alpha (`psd/pixels.ts`). Without a merged alpha channel the file is simply flattened over white; compare against our composite flattened the same way.
