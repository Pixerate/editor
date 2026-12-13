---
'@pixerate/editor': patch
'@pixerate/swift': patch
---

Fix a second live ghost stroke in another colour turning into light paint. A live stroke (`beginStroke`, then `push` over several frames, as `PaintDirector` paints) starts its ghost before its first dab; when an earlier ghost of another colour was still fading, starting the new one finished the earlier one, so the wet tick found no tracer on the layer and dropped the new ghost. Its dabs then landed as light: the stroke never faded, `isLit` was true, and every later ghost stroke on the layer was refused until the light was cleared. The wet world now keeps a ghost whose stroke has laid no tracer yet (TypeScript and Swift).
