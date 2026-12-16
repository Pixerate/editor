# [core/paint] Stop Colours "paint" / "secondary" Must Be Resolved Before a Stroke Is Recorded
- **Issue / Symptom**: A replayed gradient stroke would follow whatever the editor colours are at replay time.
- **Root Cause**: Gradients may name the editor's colours (presets that follow the chosen colours, migrated multi-colour brushes without colours of their own).
- **Solution / Workaround**: `resolvePaintGradient` replaces them with the stroke's colours when it starts, and the stroke records the resolved gradient (`RecordedStroke.paint`); replays pass it back as `paint`, which wins over the brush's and the editor's.
