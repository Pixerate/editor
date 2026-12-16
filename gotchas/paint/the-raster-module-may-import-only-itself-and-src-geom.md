# [core/raster] The Raster Module May Import Only Itself and `src/geom`

- **Issue / Symptom**: `raster-module.test.ts` rejected `raster/transform.ts` for importing the homography maths.
- **Root Cause**: The isolation test allowed only relative imports inside `src/raster`. The projective maps and warp meshes live in `src/geom`, shared by the vector editor, the image editor and the raster resampler.
- **Solution / Workaround**: The test also accepts imports that resolve into `src/geom`, and checks that `src/geom` imports nothing but itself. Keep `src/geom` free of DOM and editor imports. The vector modules re-export the moved functions under their old `vector…` names, so their API is unchanged.
