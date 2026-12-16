# [core|swift/brushes] `preview_brush` Showed Light / Dark Brush Colours in Slate

- **Issue / Symptom**: An agent saved a rust-red brush as `colour.default: { light: "#a0402a", dark: "#c8603f" }`, as the brush skills recommend, and `preview_brush` drew it in slate (`#1f2937`), so the agent (and an eval's judge) judged the wrong colour.
- **Root Cause**: The handler only read a plain `#rrggbb` string default; a light / dark pair fell through to a fixed fallback. The brush panels used `brushPreviewColours`, so the UI and the tool disagreed.
- **Solution / Workaround**: Without a `color` argument, `preview_brush` uses `brushPreviewColours(brush, { profile, paper: render.paper })` (Swift: `brushPreviewColours(_:paper:profile:)` with the document's paper), the same as the panels, and returns the colour it drew in as `structuredContent.color`. Any new preview path should pick its colour the same way rather than reading `colour.default` itself.
