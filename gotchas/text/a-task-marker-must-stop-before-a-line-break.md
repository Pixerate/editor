# [swift/markdown] A Task Marker Must Stop Before a Line Break

- **Issue / Symptom**: In Swash's Formatted view, clicking an empty task item saved as `- [ ]` with no trailing space put the caret on the next line.
- **Root Cause**: `MarkdownBlockParser.postProcess` accepts a space, tab or line break after `]` and made the task marker run through that character, so the marker was `[ ]\n` (or `[ ]\r` in a CRLF file). Editors hide markers, so the line break was hidden with it and the line had nowhere for the caret to rest.
- **Solution / Workaround**: The marker takes a trailing space or tab but stops at `]` when a line break follows. `ParserChecks.markerCases` covers LF and CRLF. Swash also trims trailing CR/LF from list markers in its styler (Swash GOTCHAS #210), so either fix alone keeps the caret on the line.
