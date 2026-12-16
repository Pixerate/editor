# [core/vector] Gather Snap Targets Before the Gesture Changes the Document

- **Issue / Symptom**: A shape being drawn snapped to its own growing bounds, and Alt-duplicating during a move snapped the copy to nothing where the originals stood (or to itself).
- **Root Cause**: Targets are gathered once per gesture from a document snapshot. The shape tool adds the new node on press, and Alt-drag swaps the drag's base document for one with duplicates, so targets taken from the wrong snapshot include (or exclude) the wrong nodes.
- **Solution / Workaround**: The shape tool gathers drawing targets *before* inserting its node and keeps them on the drag; a move drops its targets when it duplicates, so the next move gathers them again excluding the new selection (the originals become targets). The anchor drag excludes the moving anchors and the segments through them, and the handle drag excludes its path's bounds and segments, which move with the pointer.
