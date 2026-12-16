# [core/vector] Text Without Glyph Outlines Draws as SVG Text but Has Box Geometry

- **Issue / Symptom**: With the browser's (Canvas 2D) shaper, path effects and envelopes on text did nothing visible, and hit-testing, snapping and bounds used rectangles rather than letter shapes.
- **Root Cause**: Canvas 2D measures and draws text but cannot give glyph outlines. Without outlines, text renders as SVG `<text>` (placed character by character from our layout, so it matches the measurements), and its geometry is a box per line fragment (a box per character on a path).
- **Solution / Workaround**: Effects need geometry to act on, so `vectorAppearanceShapes` skips a text node's effects while it has no outlines (they stay stored and apply as soon as an outline shaper is set). Create Outlines refuses with the reason. Hosts that need effects on text or font-independent SVG load font files (`loadOpenTypeFont`) into `createOutlineTextShaper`; the demo's "Load fonts…" button does this.
