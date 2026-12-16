# [core/paint-editor] New Engine Fields Stay Off Brushes That Don't Use Them

- **Issue / Symptom**: Adding `dynamics.count`, `dynamics.flip` or `tipGrain` to every resolved `PaintBrush` changed `resolved.json`, the recorded paint documents and every Swift contract test, though no preset used them.
- **Root Cause**: The conformance contracts and documents compare the whole resolved brush, so a new always-present field with a default is a change for every brush.
- **Solution / Workaround**: `normalizePaintBrush` writes `count`, `flip` and `tipGrain` only when they are not the defaults (one dab, no flip, no grain), and the facet → engine map (`BRUSH_FIELDS`) maps them like any other field. Keep later engine additions optional the same way, so ports (Swift) only need them for the brushes that use them.
