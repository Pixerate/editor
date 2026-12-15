# Phrase-Aware Caption Line Breaks

Readable social and landscape captions break at natural syntactic boundaries rather than
arbitrary character counts.

## Rules of Thumb

1. **Keep short phrases together.** Avoid splitting an article/preposition from its noun
   (`in / the studio`), an auxiliary verb from its main verb (`will / launch`), or a modifier
   from the word it describes (`very / fast`).
2. **Balance two-line blocks.** When `maxLines` is `2`, aim for roughly even line widths rather
   than a long top line followed by a single orphan word.
3. **Target widths by frame:**
   - **9:16 vertical:** `maxLines: 1`, 20–28 characters so text stays clear of side crops and
     reads at a glance.
   - **4:5 or 1:1 feed:** `maxLines: 2`, 28–32 characters.
   - **16:9 landscape:** `maxLines: 2`, 36–42 characters (up to ~62 on single-line desktop cuts).
4. **Glossary pass before export.** Check `get_video_transcript` for proper nouns, product
   names, acronyms, and technical terms; fix misspellings in the transcript or with
   `edit_video_caption` before running `export_video_captions`.

---
*Phrase-aware caption line-breaking rules adapted under MIT License — Copyright (c) 2026 James Kelley.*
