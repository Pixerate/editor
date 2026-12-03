---
'@pixerate/editor': minor
'@pixerate/swift': minor
---

Surface terrain (#962) now shapes the paper the wet paint runs on, not only the push: its height is added to the paper height the wet simulation reads (`terrainHeight`, `withTerrainHeight`, `TERRAIN_HEIGHT_GAIN`), so rises hold the water off and drink less while hollows soak up the pigment. Ported to Swift.
