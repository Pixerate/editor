# [svelte/effects] An `$effect` Re-runs When the Object a Getter Reads Through Changes, Not Only Its Result

- **Issue / Symptom**: Dragging an effect layer's Frame slider stopped after a few pixels; the drag couldn't continue.
- **Root Cause**: The panel passes `() => generator?.effect`. Inside `$effect` that getter subscribes to the `generator` derived, and every edit of the layer replaces the generator object, so the effect re-ran on each scrub step even though the id string was unchanged. It cleared `description`, `effectLayerTiming` returned null, and `{#if timing}` unmounted the slider under the pointer.
- **Solution / Workaround**: Read getter arguments through `$derived` before the `$effect` (`const id = $derived(effect())`), so it only re-runs when the value changes. Don't clear async-loaded state that live controls depend on when the input is the same.
