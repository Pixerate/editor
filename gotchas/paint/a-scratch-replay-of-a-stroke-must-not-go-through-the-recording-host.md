# A scratch replay of a stroke must not go through the recording host

- **Issue / Symptom**: While adding time paint (#829), replaying the eraser stroke on a scratch copy of the layer (to measure its coverage) would shift every later stroke id by one and break recorded scenarios, even though the scratch document is thrown away.
- **Root Cause**: The stroke session's normal host calls `record()`, which advances the controller's stroke counter and notes painted bounds. That state lives on the controller, not the document, so a throwaway document does not contain it.
- **Solution / Workaround**: Run scratch sessions with a host that only captures the surface (TS `timeSurface`), or in Swift read `session.surfaceAfter` after `end()` without calling `endStroke`/`record`. Pass `deposit: null` and `portalExits: []` so the replay does not touch the ground or the portals either.
