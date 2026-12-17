---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
"@pixerate/swift": minor
---

Add interactive GPU lighting (`ThickLightingWebGL` on WebGL2 and `ThickLightingMetalEngine` on Apple Metal), a movable 3D point light (`setPointLight` / `clearPointLight`), and emissive-paint light/shadow casting (`emissiveCast` + `extractLightEmitters`) with bit-exact CPU parity, agent tools (`set_point_light`, `clear_point_light`, `get_light_emitters`, `set_lighting.emissiveCast`), and React/Svelte/SwiftUI interactive light controls.
