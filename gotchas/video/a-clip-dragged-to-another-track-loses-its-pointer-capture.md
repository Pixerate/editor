# [react|svelte/video-editor] A Clip Dragged to Another Track Loses Its Pointer Capture

- **Issue / Symptom**: Dragging a clip into another track's row stopped following the pointer, and releasing it did nothing.
- **Root Cause**: The clip block is rendered inside its track's row. Once the drag preview moves it to another row, the framework remounts the block under a new parent, so the element that called `setPointerCapture` is gone and its `pointermove` / `pointerup` handlers never fire again.
- **Solution / Workaround**: Follow the drag with `pointermove`, `pointerup` and `pointercancel` listeners on `window`, added at pointer down and removed on release, instead of handlers on the clip element.
