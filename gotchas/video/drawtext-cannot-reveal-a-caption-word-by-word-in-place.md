# [core/video-editor] drawtext Cannot Reveal a Caption Word by Word in Place

- **Issue / Symptom**: A word-by-word caption with `lineGrowth: "whole"` (or `"left"` on a centred caption) cannot keep its words in their final places in the ffmpeg export.
- **Root Cause**: drawtext measures only the text it draws (`text_w`), so it cannot place the first words where the full line will put them. Steps with `between(t,a,b)` also overlap on the shared frame, drawing a translucent box twice.
- **Solution / Workaround**: `videoCaptionFfmpegSteps` exports the reveal as one drawtext per word (the words said so far) only for `lineGrowth: "center"` on a centred caption or `"left"` on a left-anchored one, with half-open `gte(t,a)*lt(t,b)` windows; otherwise it exports the whole line and adds a note. Entrances (fade, slide) go out as `appear`, also with a note.
