# [core/paint-editor] A Change Feed Must Hear the Commit Before the Change, and a Group Only at Its End

- **Issue / Symptom**: The paint change feed tagged an accepted agent proposal, and agent strokes, as the user's.
- **Root Cause**: The controller notified state listeners (`emit`) before commit listeners (`onCommit`), so the feed diffed the document before it knew who made the step. Inside `group`, each inner change emitted on its own, before the group's single commit.
- **Solution / Workaround**: `commit`, `undo`, `redo` and merges call `notifyCommit` before `emit`. Inside `group`, inner changes don't emit; the group emits once, after its commit event. Keep that order in any new path that records a step.
