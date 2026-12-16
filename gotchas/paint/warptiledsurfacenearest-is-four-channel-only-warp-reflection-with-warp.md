# [core/paint-editor] `warpTiledSurfaceNearest` Is Four-Channel Only: Warp Reflection With `warpTiledSurfaceChannel`

- **Issue / Symptom**: A vortex over liquid metal wiped almost all of its mirror finish (about 96 % of the `reflection` channel), though height and colour wound correctly. Nothing throws in TypeScript.
- **Root Cause**: `warpTiledSurfaceNearest` indexes its source as RGBA (`* 4`) whatever `source.channels` is. Most optional thick channels (film, puff, wax, flock) have 4 channels, but `ThickChannels.reflection` has 1, so most reads fell past the end of the buffer, gave `undefined` and were written as 0. The same index in Swift is out of range.
- **Solution / Workaround**: Warp one-channel surfaces (height, light, ferro, reflection, culture masks) with `warpTiledSurfaceChannel`, and keep `warpTiledSurfaceNearest` for packed RGBA state. When adding a thick channel, test each warp by comparing the channel's bytes before and after, not only that the channel still exists.
