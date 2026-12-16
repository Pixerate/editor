# [core/image-editor] Anti-Aliased Edges Counted as Soft in `inspect_mask_edge`

- **Issue / Symptom**: `inspect_mask_edge` reported "Very soft" (`softFraction` 1) for a clean Magic Wand or ellipse selection of a hard-edged object, so its `issues` were never empty for curved subjects.
- **Root Cause**: Every partly selected pixel in the edge band counted as soft. Anti-aliasing makes every pixel on a curved or diagonal edge partly selected, and the wand's anti-aliasing ramps over two pixels.
- **Solution / Workaround**: A partly selected pixel counts as soft only when it has no fully selected and no unselected pixel within 2 px, so the measure picks up feathered and matted transitions and not anti-aliasing. When writing a mask metric, test it on an anti-aliased hard edge as well as on a soft one.
