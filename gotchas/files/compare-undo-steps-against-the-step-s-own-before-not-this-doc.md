# Compare undo steps against the step's own `before`, not `this.doc`

- **Issue / Symptom**: While adding undead paint (#834), a hook in `commit` that looks for pixels a step changed could miss strokes that are committed with an explicit `before` (live strokes, wet operations).
- **Root Cause**: `commit(label, next, before)` is handed the document the undo step starts from. During a live stroke `this.doc` may already hold some of the stroke's work, so `next` compared with `this.doc` shows less change than the step really made.
- **Solution / Workaround**: Hooks that diff a step (`withUndead`) take the step's `before` (`flushed.before` in TS, `before` in Swift) as their base. `withGroundMemory` keeps `this.doc` because it records loss as the user sees it; pick the base on purpose for each new hook.
