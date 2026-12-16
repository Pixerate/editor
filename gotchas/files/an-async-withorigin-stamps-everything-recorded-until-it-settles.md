# [core/history] An Async `withOrigin` Stamps Everything Recorded Until It Settles

- **Issue / Symptom**: With `createOriginMiddleware`, a user edit made while an agent's tool call was running could be recorded as `agent:<id>`.
- **Root Cause**: There is no async context in browsers: `withOrigin` keeps the origin on a stack until the handler's promise settles, so every command recorded on that history in the meantime takes it.
- **Solution / Workaround**: Register the middleware after agent playback (`registry.use` order), so it wraps only the handler and not the time a call waits in an actor's queue. Where it matters, give commands an explicit `origin` (proposals do: `accept` records the proposer's origin on the command itself).
