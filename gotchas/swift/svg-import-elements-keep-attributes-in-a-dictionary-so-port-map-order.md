# [swift] SVG Import Elements Keep Attributes in a Dictionary, So Port `Map`-Order Searches by Walking the Tree
- **Issue / Symptom**: `ownInstance` in `svg.ts` finds the symbol a `<g data-vector-instance>` names with `[...byId.values()].find(…)`, which depends on the order `byId` was filled (document order, the first element per `id`). The Swift importer's `byId` is a dictionary.
- **Root Cause**: Swift dictionaries are unordered; iterating `byId.values` would pick an arbitrary match when two of our symbols claim the same id.
- **Solution / Workaround**: `SvgImport.swift` walks the tree in document order (`ownSymbolElements`) and keeps an element only when `byId[id] === el`, which is the same set in the same order. Do the same for any other `Map` iteration in the importer.
