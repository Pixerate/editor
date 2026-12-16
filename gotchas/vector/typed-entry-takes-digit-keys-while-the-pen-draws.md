# [core/vector] Typed Entry Takes Digit Keys While the Pen Draws

- **Issue / Symptom**: Digit shortcuts did nothing while a pen path was in progress.
- **Root Cause**: Like CAD direct distance entry, `keyDown` turns `0`–`9`, `.`, `-` and `@` into a typed entry while the pen has a path open (`state.typedEntry`). Enter places the point, Backspace edits the entry and Escape drops it.
- **Solution / Workaround**: Bind digit shortcuts with a modifier, or finish the path first (Escape, or switch tools). Hosts that show the entry should read `overlay.typedEntry`.
