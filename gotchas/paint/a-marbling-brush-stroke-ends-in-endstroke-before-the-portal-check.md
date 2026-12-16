# [swift/paint] A Marbling Brush Stroke Ends in `endStroke`, Before the Portal Check

- **Issue / Symptom**: A marbling brush stroke in Swift added nothing to the bath, or was treated as a portal stroke.
- **Root Cause**: TypeScript turns the stroke's path into bath operations inside `paintStroke`, where it still holds the stroke session. Swift's `paintStroke` goes through `runStroke` and `endStroke`, which don't hand the session back, and a marbling session runs on the portal engine, so the portal branch claimed it first.
- **Solution / Workaround**: `endStroke` checks for a marbling session *before* the portal check, saves the path in `endedMarblingStroke` and returns early; `paintStroke` and the live stroke's `end()` then call `finishMarblingStroke` with it. Marbling maths uses the `JS.*` helpers (`JS.hypot`, `JS.cos`, `JS.sin`, `JS.round`, `JS.ceil`) so outlines land on the same points as TypeScript.
