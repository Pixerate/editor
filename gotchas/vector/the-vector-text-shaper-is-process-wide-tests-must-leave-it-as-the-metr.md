# [swift/vector-ui] The Vector Text Shaper Is Process-Wide: Tests Must Leave It as the Metric Shaper

- **Issue / Symptom**: Vector conformance and layout tests can change results when another test sets `CoreTextVectorShaper` (real fonts give other line breaks and outlines).
- **Root Cause**: `setVectorTextShaper` sets one shaper for the process (as `setTextShaper` does in the TS core); `VectorEditorModel` sets `CoreTextVectorShaper` by default, and every test target runs in one process.
- **Solution / Workaround**: Tests build `VectorEditorModel(textShaper: nil)`, and a test that sets the CoreText shaper calls `setVectorTextShaper(nil)` in `tearDown`. `VectorConformanceHost` sets the metric shaper itself.
