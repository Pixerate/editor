# [core/vector] Tracking Acquisition Runs on a Timer, so Tests Need Fake Timers

- **Issue / Symptom**: In tests, resting the pointer on an anchor never acquired it for tracking. In a page, a point was acquired even though the pointer had stopped moving.
- **Root Cause**: Acquisition happens when the pointer has rested on a point for 400 ms (`TRACKING_DWELL_MS`). It cannot wait for the next pointer move, because a resting pointer sends none, so the controller sets a `setTimeout`. The timer is cleared when the candidate changes, when tools switch, on `clearTracking` and on `destroy`.
- **Solution / Workaround**: Tests use `vi.useFakeTimers()` and `vi.advanceTimersByTime(TRACKING_DWELL_MS + 10)`, or call `acquireTrackingPoint` directly. Turn tracking off with `setSnap({ tracking: false })` where it is not wanted.
