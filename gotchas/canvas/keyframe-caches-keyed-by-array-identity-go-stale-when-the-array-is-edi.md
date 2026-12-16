# [core/canvas] Keyframe Caches Keyed by Array Identity Go Stale When the Array Is Edited in Place

- **Issue / Symptom**: After `keys[0] = { ...keys[0], easing: 'hold' }`, `evaluateTrack(keys, t)` kept interpolating linearly.
- **Root Cause**: `normalizeKeyframes` (sort, drop invalid, merge duplicate times) is cached in a `WeakMap` keyed by the keyframe array so every frame does not re-sort. An in-place edit keeps the same array.
- **Solution / Workaround**: The cache stores a shallow copy of the elements and is reused only while every element is still the same object (an O(n) identity check, no sort). Editing functions always write new arrays and keyframe objects. Treat keyframe objects as immutable: mutating `k.time` in place is still not detected.
