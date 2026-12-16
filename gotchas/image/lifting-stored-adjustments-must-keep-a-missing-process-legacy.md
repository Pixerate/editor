# [core/image-editor] Lifting Stored Adjustments Must Keep a Missing `process` Legacy

- **Issue / Symptom**: Old documents without `process` loaded on process 2 after the move to layers, so they looked different and were re-saved with `process: 2`.
- **Root Cause**: `{ ...DEFAULT_ADJUSTMENTS, ...stored }` fills a missing `process` with the new default (the same trap as the process-version entry below).
- **Solution / Workaround**: `layersFromLegacy` normalises stored adjustments the way `normalizeStoredAdjustments` does: defaults only when nothing is stored, otherwise `process: normalizeProcessVersion(stored.process)`.
