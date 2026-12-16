# A surface's drink must not be written into a layer's own wet params (#965)
- **Issue / Symptom**: After leaving a `thirsty-blotter` surface, a layer still dries fast, or `get_wet_paint` shows an evaporation the layer was never given.
- **Root Cause**: Lane params reach the wet world in several places (`ensureLane`, `setParams`, snapshot restore, canvas resize). Adding the drink to the stored settings makes it stick.
- **Solution / Workaround**: Keep each layer's own params in its settings and add the drink only on the way to the world (`laneParams`); `setSurfaceClock` and every restore re-apply it with `applySurfaceParams`. The clock's `rate` scales only seconds into steps (`stepRate`), so replays and `advance_wet_paint` with `steps` stay exact.
