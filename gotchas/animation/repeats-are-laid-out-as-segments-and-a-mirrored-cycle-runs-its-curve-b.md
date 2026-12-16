# [core/animation-editor] Repeats Are Laid Out as Segments, and a Mirrored Cycle Runs Its Curve Backwards

- **Issue / Symptom**: A mirrored repeat that swapped `from` and `to` played a different curve on the way back (an ease-in came back as an ease-in, not an ease-out). After a repeat, the next command started from the wrong value.
- **Root Cause**: Swapping the ends keeps the ease running forward. Real time reversal shows at `u` what the forward run showed at `1 − u`.
- **Solution / Workaround**:
  - `compileRepeated` compiles one cycle, then copies its segments for each further cycle. Later commands read values through the same tracks, so they start where the repeat ended.
  - A mirrored copy keeps its ends and sets `reverse`: `segmentProgress` evaluates the ease at `1 − u`.
  - The Flair export writes such a copy from its value at the start to its value at the end, with `reverseCubicBezier` (`[1 − x2, 1 − y2, 1 − x1, 1 − y1]`). A reversed spring has no curve, so it is sampled.
  - `offset` adds the cycle's change once per cycle, and only to numbers. Colours and shapes repeat like `loop`.
  - `duration` is one cycle. `motionCommandDuration` includes every repeat, and `motionCycleDuration` is one.
