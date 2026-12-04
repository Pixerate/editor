---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Spreadsheet cell styles (#566): bold, italic, underline, strikethrough, text and fill colour, horizontal and vertical alignment, wrap and borders per cell, stored in `document.styles`. The controller gains `setRangeStyle`, `toggleRangeStyle`, `setRangeBorders`, `clearRangeStyle` and readers, each one undo step; styles move with their cells through sort, transpose, autofill and row or column edits, and travel through copy and paste (HTML in and out, with values-only and formats-only paste). Agents get `set_range_style`, `set_range_borders` and `clear_range_style`, `get_range` reports `styles`, and `spreadsheet.toggleBold` / `toggleItalic` / `toggleUnderline` / `toggleWrap` / `clearFormatting` commands act on the selection. React and Svelte render the styles and add `<SpreadsheetFormatToolbar />` (`showFormatToolbar` on the editor) with Ctrl/Cmd+B/I/U.
