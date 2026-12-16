# [swift/vector] SVG import caches by `ObjectIdentifier`: keep synthesized elements alive

- **Issue / Symptom**: Porting `patternPaint`, the foreign `<pattern>`'s content is read through `symbolFor` on a copy of the element renamed to `symbol`. Once the copy is released, a later element can be allocated at the same address and `symbolFor` returns the wrong (cached) symbol.
- **Root Cause**: The TS caches per element object in a `Map`/`WeakMap`, which keeps or forgets the key safely. The Swift `SvgImporter` keys `symbolOfElement` and `patternPaints` by `ObjectIdentifier`, which is only an address and says nothing about lifetime.
- **Solution / Workaround**: Keep any `SvgElement` built during import alive for the importer's lifetime (`patternSymbolElements`) before caching anything under its `ObjectIdentifier`.
