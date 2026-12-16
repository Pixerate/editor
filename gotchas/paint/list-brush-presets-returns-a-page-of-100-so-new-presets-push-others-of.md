# `list_brush_presets` returns a page of 100, so new presets push others off it

- **Issue / Symptom**: Adding the three chameleon presets (#862) broke `paint-light.test.ts`, which no longer found `antimatter-flare` among the light brushes.
- **Root Cause**: `list_brush_presets` defaults to `limit: 100`. The test read the first page, so any preset added earlier in the library pushes the last entries past it.
- **Solution / Workaround**: In tests that look for presets across the whole library, pass `limit: 200` (or a filter such as `family`) and don't depend on the default page.
