# [core/canvas] A Drop Changes Nothing the Change Feed Compares, So Followers Never Heard the Gesture End

- **Issue / Symptom**: An agent following the canvas (jazz) stopped responding after the user dragged a node. It waited forever for the drag to finish.
- **Root Cause**: During a drag, each move is reported with `inGesture: true`. The drop often only clears `dragging`, a runtime field the feed ignores when diffing, so `check()` found no change and reported nothing. Followers never got a change with `inGesture: false`.
- **Solution / Workaround**: The feed remembers whether the last snapshot was mid-gesture and reports the first change after a gesture as `gestureEnded: true`, even when nothing else changed (empty arrays). Followers that wait for gestures should treat `gestureEnded` as the end of the user's action.
