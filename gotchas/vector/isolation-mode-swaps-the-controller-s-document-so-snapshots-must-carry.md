# [core/vector] Isolation Mode Swaps the Controller's Document, So Snapshots Must Carry It

- **Issue / Symptom**: After leaving a symbol, Undo put the symbol's art in place of the whole document.
- **Root Cause**: Editing a symbol in isolation makes the controller's `doc` the art, so every command works unchanged; history snapshots taken there hold that art.
- **Solution / Workaround**: Snapshots keep the isolation context (`symbolEdit`, with the host document), and `restore` steps into or out of isolation with the view following (`viewInto` / `viewOutOf`). `toJSON`, `toSvg` and `onChange` compose the whole document (`storedDocument`). Entering and leaving are not undo steps themselves.
