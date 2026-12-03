---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
"@pixerate/swift": minor
---

Paint surfaces can remember (#965): with `memory`, paint an eraser, a clear or a smudge takes off a pixel layer is remembered and comes back under the paint as ground time passes (`halfLife` ground hours, at the clock's rate), all of it (`show` 1, healing) or a ghost (a palimpsest), and with `whileClosed` also while the painting is closed: saving records the time and opening a canvas catches up. New time surfaces `healing-gesso` and `palimpsest-vellum`, Healing half-life and Remembered surface sliders, a "Let an hour pass" button in the surface panel, and the `get_ground_memory`, `advance_ground_time`, `catch_up_ground_time` and `forget_ground_memory` agent tools.
