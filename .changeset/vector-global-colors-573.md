---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Global colours for vector documents (#573): `vector.addGlobalColor`, `vector.setGlobalColor`, `vector.removeGlobalColor` and `vector.listGlobalColors` keep named colours in `doc.globalColors`. They are linked by value, so every stored colour equal to one is a use of it; editing one recolours every use (locked nodes too) as one undo step, and a whole-document `vector.recolor` carries the global colours along. `vector.listColors` marks global colours with `global`. The Swift vector editor has the same commands.
