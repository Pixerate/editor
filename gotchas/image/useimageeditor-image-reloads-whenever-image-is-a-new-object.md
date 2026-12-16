# [react/image-editor] `useImageEditor({ image })` Reloads Whenever `image` Is a New Object

- **Issue / Symptom**: A test host doing `useImageEditor({ image: fakeImage(20, 10) })` hung the render (the test timed out on the first `act`).
- **Root Cause**: The hook reloads the source when `options.image` changes identity; `loadImage` notifies, the host re-renders, builds a new image object, and the cycle repeats.
- **Solution / Workaround**: Pass a stable `image` (a string, or an element created once outside the render). Selection tools also need pixels: a new source clears the sampled pixels, so call `controller.setSamplePixels(...)` after loading when there is no canvas (tests, workers, cross-origin images).
