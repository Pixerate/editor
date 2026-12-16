# Two clear brushes render the same blank thumbnail

- **Issue / Symptom**: Adding the `gravity-well` and `antigravity-well` presets (#840) failed `no two thumbnails are the same` in `tests/paint-blending.test.ts`: both thumbnails were plain paper.
- **Root Cause**: Both are clear tips (`tip.opacity: 0`) that lay only a gravity well, so their test strokes paint nothing, and every brush that paints nothing renders the same thumbnail.
- **Solution / Workaround**: `renderBrushThumbnail` draws a brush that lays no paint as its footprint in a colour that says what it does, as it already did for `portal-paint` (violet): a clear gravity brush is teal when it attracts and orange when it repels. A new paintless brush needs its own footprint colour or shape there.
