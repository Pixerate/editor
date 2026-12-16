# [demo/image-editor] The Demo Shows a Crop by Default, So Edge Effects Look Missing

- **Issue / Symptom**: In the demo's Image tab, an inner glow or inner stroke on the Background showed on the top and left edges only. The new effects section was also missing until the packages were rebuilt.
- **Root Cause**: The sample photo opens with a freeform crop over part of the image, so the right and bottom edges in view are the crop's, not the layer's, and effects are drawn at the layer's edges. Separately, the demo imports `@pixerate/editor-react` and `@pixerate/editor` from their `dist`, so a running dev server shows the last build.
- **Solution / Workaround**: Clear the crop (Transform & Crop › Clear Crop) before judging effects at the image edges. Run `pnpm --filter @pixerate/editor --filter @pixerate/editor-react build` and reload after changing the packages.
