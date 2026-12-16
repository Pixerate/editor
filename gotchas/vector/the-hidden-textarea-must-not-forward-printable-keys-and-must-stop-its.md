# [react|svelte/vector] The Hidden Textarea Must Not Forward Printable Keys, and Must Stop Its Events

- **Issue / Symptom**: Typing "v" into text switched to the Select tool, and typed characters were inserted twice.
- **Root Cause**: The canvas `<svg>` handles tool shortcuts on `keydown`, and the textarea sits inside it, so its key events bubbled to the canvas; forwarding every key to `controller.keyDown` also inserted characters that the textarea's `input` event delivers again.
- **Solution / Workaround**: The textarea stops propagation of its key and clipboard events, lets printable keys (no Cmd / Ctrl) through to the browser so they arrive as `input` (and as `compositionend` for IME), and forwards only editing keys and shortcuts to `controller.keyDown`, whose text mode handles them (and swallows other Mod shortcuts while editing). Keys typed while the canvas itself has focus are inserted by the controller.
