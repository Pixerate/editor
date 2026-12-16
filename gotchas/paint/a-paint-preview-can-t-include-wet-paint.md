# [core/paint-editor] A Paint Preview Can't Include Wet Paint

- **Issue / Symptom**: Previewing a watercolour stroke would leave the wet simulation changed after the preview rolled the document back.
- **Root Cause**: `previewPaint` restores the document, history and counters, but the wet simulation (`WetWorld`, workers) has state of its own that isn't part of the document.
- **Solution / Workaround**: `sessionFor` refuses wet brushes while `previewing`, before the simulation is touched. Paint proposals accept only dry engines (dab, particle, bristle, mixer without pickup).
