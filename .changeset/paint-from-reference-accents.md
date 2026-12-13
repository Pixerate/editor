---
"@pixerate/editor": patch
---

`pixerate-paint-from-reference`: accents are short marks found from the image (`minLightness` masks), never canvas-spanning strokes; glow-in-the-dark means the phosphor brushes, shown with `set_room_light` 0; blend before detail, compare each pass with the reference, and keep a reference layer under the paint. Adds a glow-in-the-dark eval.
