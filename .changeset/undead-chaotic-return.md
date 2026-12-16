---
"@pixerate/editor": minor
"@pixerate/swift": minor
---

Undead paint seeps back unevenly, as living paint grows. A new `chaos` setting on the `undead` facet (0..1, default 0.5) controls it. When an undead stroke returns, a few seed points spaced unevenly along its path each grow a fragment out to meet their neighbours. The fragments wander off the line on smooth noise, and thin tendrils reach off the path. The return is seeded by the stroke's seed and the return's number, so every return differs but replays and exports paint the same. TypeScript and Swift paint the same pixels. With `chaos` 0 a stroke comes back as an exact copy, as it did before. `advance_undead` now also returns `riseStrokeIds`, every stroke a return laid. Presets: `grave-ink` 0.7 (ragged), `revenant` 0.3 (close to its old shape).
