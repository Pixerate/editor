# [svelte/panel-layout] Two Pointer Events in the Same Millisecond Read as a Huge Fling

- **Issue / Symptom**: A short drag in a test (or a burst of coalesced events) threw the panel to the workspace edge and tucked it there.
- **Root Cause**: The release velocity divides the distance by the time between samples. Samples less than a millisecond apart give tens of thousands of pixels per second.
- **Solution / Workaround**: The velocity window is at least one frame (1/60 s), and a release more than 60 ms after the last move has no fling. In jsdom tests, mock `performance.now` to space events, and stub `ResizeObserver`, `Element.prototype.animate` and `clientWidth`/`clientHeight` (`tests/panel-layout.svelte.test.ts`).
