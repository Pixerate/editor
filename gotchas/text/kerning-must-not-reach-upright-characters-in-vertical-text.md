# [core/text] Kerning Must Not Reach Upright Characters in Vertical Text

- **Issue / Symptom**: Upright CJK glyphs drifted off the column centre when a kerned pair (or any pair the shaper kerns) sat next to each other.
- **Root Cause**: Advances come from `shaper.measure` over a whole style segment, so the caret after a character includes kerning with its neighbour. Upright characters are centred on the column by their horizontal advance; using the segment's caret difference took a kern meant for side-by-side glyphs.
- **Solution / Workaround**: Layout measures each upright character on its own (`shaper.measure(char)`) for its width, and takes its advance down the column from `shaper.vertical` (`vhea` / `vmtx`), or ascent + descent when the shaper has none. Sideways characters keep the segment's (kerned) advances, as horizontal text does.
