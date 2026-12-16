# [core|swift/paint] Settings Outside the History Need Their Own Undo Field When a Step Owns Them (#960)

- **Issue / Symptom**: `setUvLight`, `setSymmetry` and `setAge` are not undo steps, so a step that changes them alongside the document (a surface) left the light and guides behind on undo while the paper went back.
- **Root Cause**: A history entry restores `before` / `after` documents. The age rides in the document (`withAge`, compared by identity in TS and by value in Swift), but the UV light and the guides live on the controller.
- **Solution / Workaround**: After `commit`, set the new entry's `uvLight` and `guides` (`{ before, after }`) as `extendCanvas` does for guides; `undo` / `redo` restore them. Set `this.age` and pass the document through `withAge` *before* committing, so the entry's documents differ in `age`. Validate every part of the change before the first assignment, so a failure changes nothing.
