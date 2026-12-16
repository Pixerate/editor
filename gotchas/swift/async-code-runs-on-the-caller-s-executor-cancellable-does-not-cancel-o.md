# [swift] Async Code Runs on the Caller's Executor; `Cancellable` Does Not Cancel on Release

- **Issue / Symptom**: `swift build` refused `ToolRegistry.callTool` ("sending 'call' risks causing data races"), and a dropped `onCommit` result would have unsubscribed at once.
- **Root Cause**: Under Swift 6, a nonisolated `async` function runs on the generic executor, so calling non-`Sendable` handlers, histories and registries from it crosses isolation. Separately, a `Cancellable` that cancels in `deinit` (as Combine's `AnyCancellable` does) ends a subscription as soon as its result is ignored, unlike the TS unsubscribe functions.
- **Solution / Workaround**: `Package.swift` enables `NonisolatedNonsendingByDefault`, so async code runs on its caller's executor, as JavaScript's does. Keep new targets on the same `settings`. `PixerateCore.Cancellable` only cancels when `cancel()` is called.
