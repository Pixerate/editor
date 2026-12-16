# [swift/paint] A New Thick-Paint Channel Must Be Named at Every `ThickChannels(` Site in Swift

- **Issue / Symptom**: A new optional thick channel (puff's, then encaustic wax's) silently vanished after a vortex stroke, a scrape, ferrofluid, antimatter, a layer move or a live-stroke film rebuild in Swift.
- **Root Cause**: Swift rebuilds `ThickChannels` by naming each field at about nine sites (antimatter, scraper, ferro, vortex, the two layer translates, the two live-stroke film rebuilds, the impasto `channels()`), where TypeScript mostly spreads the old channels; any site that doesn't name the new field drops it.
- **Solution / Workaround**: When adding a channel, grep `ThickChannels(` in `packages/swift/Sources/PixeratePaint` and pass it at every site, and give the scenario a step that moves or warps the layer after laying it.
