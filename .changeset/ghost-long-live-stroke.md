---
'@pixerate/editor': patch
'@pixerate/swift': patch
---

Fix a live ghost stroke that lasts longer than its linger turning into light paint. A ghost's fade counts down from when its stroke begins, so a slow stroke saw its ghost finish while it was still painting, and the rest of its tracer was laid as light: that part never faded, the layer read as lit, and later ghost strokes on it were refused. The stroke now starts its ghost again before laying tracer when its ghost has finished (`immediate` ghosts; agent-triggered ghosts don't count down while held). Adds `WetWorld.hasGhost` in TypeScript.
