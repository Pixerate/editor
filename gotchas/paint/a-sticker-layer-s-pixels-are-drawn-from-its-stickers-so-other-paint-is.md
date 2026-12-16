# [core/paint-editor] A Sticker Layer's Pixels Are Drawn From Its Stickers, So Other Paint Is Refused There

- **Issue / Symptom**: Editing a sticker after painting a pencil line on the same layer would wipe the line.
- **Root Cause**: Every sticker edit redraws the layer from its sticker list (`stickerSurface`), the only way to keep stickers editable objects with exact pixels.
- **Solution / Workaround**: Sticker spray needs an empty layer (or a sticker layer), and other brushes and fills on a sticker layer are refused with a message to add a layer. Sticker edits record a `stickers` paint event with the whole list, so replays rebuild the same layer.
