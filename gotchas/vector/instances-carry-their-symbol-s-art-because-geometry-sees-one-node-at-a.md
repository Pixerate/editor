# [core/vector] Instances Carry Their Symbol's Art, Because Geometry Sees One Node at a Time

- **Issue / Symptom**: Bounds, hit-testing, rendering and export of an instance came back empty, or stale after the symbol changed.
- **Root Cause**: Every geometry helper takes a node, not the document, so an instance cannot look its symbol up. A module-level lookup would also go stale whenever an edit creates a new instance object (moves spread the node).
- **Solution / Workaround**: Instances carry `art`, the symbol's own `nodes` array, resolved by `resolveVectorSymbols` in the controller's `refreshed()` (with the blend refresh) and on load; spreads carry it along. Storage strips it (`toJSON`, `stripVectorSymbolArt`), and `vectorDocumentToSvg` resolves documents that come without it. Code that builds documents outside the controller should call `resolveVectorSymbols` before measuring instances.
