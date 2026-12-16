# [svelte] A Session That Emits Synchronously When Opened Loops an `$effect`

- **Issue / Symptom**: Opening the Svelte Content-Aware Fill workspace failed with `effect_update_depth_exceeded`. The Select and Mask workspace, written the same way, worked.
- **Root Cause**: The `$effect` subscribed `() => tick++` and called `session.open()`. `ContentAwareFillSession.open` emits before its first `await`, so `tick++`, which reads `tick`, ran inside the effect. The effect then depended on `tick` and reran every time it emitted. `SelectAndMaskSession.open` awaits the pixels before emitting, so it never hit this.
- **Solution / Workaround**: Run the subscribe-and-open inside `untrack(() => ...)` in the effect. Do this for any effect that starts something that may notify synchronously.
