# [core/image-editor] EngineData Runs Cover One More Character Than the Text

- **Issue / Symptom**: Text read from a `TySh` lost its last character's style, or Photoshop refused a written file.
- **Root Cause**: EngineData's `Editor/Text` always ends with an extra `\r`, and the last paragraph run and the last style run each cover it; the descriptor's `Txt ` does not. Line breaks are `\r`. Box text keeps its own origin in `BoxBounds`, separate from the `TySh` transform.
- **Solution / Workaround**: Read the text from `Txt ` (else the engine text minus its last `\r`), fit runs to it with `fitRuns`, and write the engine text with the extra `\r` and both last runs one longer (`buildEngineData`). Box text folds `BoxBounds`' top-left into our transform so our box starts at (0, 0). EngineData sizes are text-space units, which are our pixels, so no resolution conversion is needed for type (unlike `vstk` widths in points).
