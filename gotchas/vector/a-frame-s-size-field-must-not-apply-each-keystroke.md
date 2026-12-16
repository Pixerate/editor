# [core/vector] A Frame's Size Field Must Not Apply Each Keystroke

- **Issue / Symptom**: Typing a new width such as 400 into a frame's size field squashed children that stretch with the frame (`leftRight` / `topBottom`), and their margins came back wrong.
- **Root Cause**: Resizing a frame lays its children out again by their constraints. Applied on every keystroke, the frame went through widths 4, 40 and 400. At width 4 a stretched child's span became a sliver, and its margins could not be recovered from that.
- **Solution / Workaround**: Both frame panels apply x, y, width and height on Enter or blur (React: an uncontrolled input keyed by the value; Svelte: `onchange`), never per keystroke. Code that drives `setFrame` in steps should go straight to the final size, or start every step from the original document.
