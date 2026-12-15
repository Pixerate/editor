---
'@pixerate/editor': minor
---

Infection paint now grows like a living culture rather than a flood. A new `chaos` setting on the `infection` brush facet (0..1, default 0.5) gives every pixel a seeded cost and a seeded hold. The front runs ahead in fingers through cheap paint, branches round dear paint, and leaves pockets that are caught later, so a caught stroke is mottled for a while before it is covered. `rate` is now the pace of the leading fingers. With chaos, an outbreak keeps spreading after it reaches `reach` (`infectionEnd`) until every pocket is caught, so in the end it turns exactly the paint an even front does, and never bare canvas. `chaos: 0` spreads evenly, as before. The spread is seeded by the stroke, so replays and exports match, and the Swift port matches pixel for pixel. `blight` is wilder (`chaos` 0.8). New exports: `infectionEnd`, `infectionCost`, `infectionHold`, `CHAOS_COST`, `CHAOS_HOLD`, and an optional `chaos` argument to `spreadInfection`.
