# [core/style] A Brand Font Needs a Fallback Stack Before It Reaches a Chart Theme

- **Issue / Symptom**: A chart derived from `brand.json` (`fonts.body: "Inter"`) drew its labels in a serif face in the `pixerate-style preview` page and in SVG exports on machines without Inter.
- **Root Cause**: A brand names one family, but SVG `font-family` with a single unavailable family falls back to the user agent's default, which is a serif.
- **Solution / Workaround**: `chartStyleFromBrand` turns a single family into a stack (`Inter, system-ui, sans-serif`, quoting names with spaces); a brand font that is already a stack is kept as is. Do the same in any `themeFromBrand` that writes a CSS font family.
