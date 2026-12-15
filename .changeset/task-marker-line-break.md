---
"@pixerate/swift": patch
---

PixerateMarkdown: an empty task item saved without a space after its box (`- [ ]` then a line break) no longer has a task marker that includes the line break (`\n`, or `\r` in a CRLF file). An editor that hides the marker no longer hides the break, so the caret can rest on the empty task's line.
