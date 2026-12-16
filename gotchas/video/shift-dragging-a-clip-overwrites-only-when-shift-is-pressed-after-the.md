# [svelte/video-editor] Shift-Dragging a Clip Overwrites Only When Shift Is Pressed After the Drag Starts

- **Issue / Symptom**: In the Svelte timeline, holding Shift before pressing on a clip adds it to the selection and the drag does nothing; overwrite only happens if Shift is pressed once the clip is moving.
- **Root Cause**: Svelte's `onclipdown` treats Shift / Cmd / Ctrl at pointer-down as additive selection and turns editing off for that gesture. The placement mode (Alt = insert, Shift = overwrite) is read from each pointer-move, so a modifier held from the start never reaches a drag.
- **Solution / Workaround**: Press Shift after the drag has started (tests send `shiftKey` on the move and up events only). React reads the modifiers on move and up too, so the same gesture works in both.
