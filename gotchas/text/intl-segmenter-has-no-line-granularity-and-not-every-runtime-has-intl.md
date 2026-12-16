# [core/typography] `Intl.Segmenter` Has No Line Granularity, and Not Every Runtime Has `Intl.Segmenter`

- **Issue / Symptom**: Splitting text "into lines" for animation cannot use `Intl.Segmenter` (it offers `grapheme`, `word` and `sentence` only), and older runtimes throw on `new Intl.Segmenter`.
- **Root Cause**: Where a line wraps depends on the renderer's measure, which a DOM-free module does not know.
- **Solution / Workaround**: `segmentText(text, 'line')` splits on hard breaks (`\r\n`, `\n`, `\r`, U+2028/2029) and, with `maxCharacters`, wraps greedily at word boundaries, keeping UTF-16 offsets into the original string. Without `Intl.Segmenter` it falls back to code points and Unicode-property regexes. Hosts that know their layout should split by their own line boxes.
