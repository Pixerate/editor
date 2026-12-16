# [core/paint-editor] Replaying a Wet Stroke Point by Point Re-syncs the Whole Display Each Time

- **Issue / Symptom**: Replaying 50 watercolour strokes on 1024² took about three times as long as painting them, each stroke slower as the wet area grew.
- **Root Cause**: `replayItem` pushed every point on its own; each push updates the wet display, and a stroke painted with `paintStroke` records all its points at one clock.
- **Solution / Workaround**: Points applied at the same clock go in as one push (the same dabs: the driver applies them in order between batches). The scheme replay caps that at 8 points and 2 wet steps between yields (`pointChunk`, `wetChunk`), so no single piece blocks the host for long; `advanceWet` has a fixed cost per call (full display sync), so smaller chunks make the whole replay slower.
