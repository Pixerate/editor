---
'@pixerate/editor': minor
'@pixerate/editor-react': patch
'@pixerate/editor-svelte': patch
'@pixerate/swift': minor
---

Glow-in-the-dark paint and the room light. The new `phosphor` brush facet (presets Glow paint, Glow pen and Faint glow) soaks up light and glows in its own colour in the dark, fading as time passes. `set_room_light` dims the room so that only paint that gives light shows: glow-in-the-dark paint, light paint, and fluorescent ink under the UV light. `advance_glow` lets the glow fade or recharge, and the new Darkroom surface starts with the lights off. The paint panels in React and Svelte gain a room light slider and a Let time pass button.
