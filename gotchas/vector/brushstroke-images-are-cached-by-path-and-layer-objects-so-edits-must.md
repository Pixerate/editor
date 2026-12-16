# [core/vector] Brushstroke Images Are Cached By Path And Layer Objects, So Edits Must Make New Ones

- **Issue / Symptom**: After a brushstroke layer was changed in place (in a test, or in a host mutating a document), the canvas kept drawing the old stroke.
- **Root Cause**: `vectorBrushstrokeImages` caches per path object and layer object (a `WeakMap` of `Map`s), and the shared `BrushstrokeCache` keys on the samples, brush and colour. Mutating a layer object keeps the stale entry.
- **Solution / Workaround**: Change brushstrokes through `setBrushstroke` / `updatePaintLayer`, which make new path and layer objects, as every other edit does. Treat document nodes as immutable.
