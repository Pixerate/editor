# [core/image-editor] Selections Are Immutable Masks Shared by History; Layer Masks Are RLE Strings

- **Issue / Symptom**: Encoding the selection into every undo snapshot made each slider commit cost O(pixels); a `Uint8Array` inside an adjustment layer did not survive the `JSON.parse(JSON.stringify(...))` copies the controller makes of layers; adding a `selection: null` or `mask: undefined` key would have changed how every existing document serializes.
- **Root Cause**: History entries are built from `serializeState()` on every recorded change, layers are deep-copied as JSON everywhere, and saved documents are compared as JSON.
- **Solution / Workaround**:
  1. `SelectionMask` objects are never mutated; every operation returns a new one, and history entries keep a reference next to the serialized state (`HistoryEntry.selection`). Only `toJSON()` run-length encodes it, and only when something is selected.
  2. `AdjustmentLayer.mask` stores the RLE string (`{ width, height, rle, density?, feather?, enabled? }`); `decodeLayerMask` / `layerMaskCoverage` decode on render behind a small LRU keyed by the string. `normalizeAdjustmentLayer` only sets `mask` when it is usable and leaves default density / feather / enabled out.
  3. The renderer's base key includes a hash of the mask (`layerMaskKey`), and `buildLayerMaskPlanes` returns `undefined` for mask-free stacks so they take the old code path.
  4. Layer masks live in natural pixels like annotations: `projectMaskCoverage` unprojects each base pixel through the same `ImageProjection` as the image (crop, rotation, flips), so never draw a mask with hand-rolled transforms.
