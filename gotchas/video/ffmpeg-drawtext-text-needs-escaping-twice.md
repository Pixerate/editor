# [core/video-editor] ffmpeg `drawtext` Text Needs Escaping Twice

- **Issue / Symptom**: A title with a colon, apostrophe or comma (`It's 10:30, live`) breaks the ffmpeg render with "No option name near…" or a truncated title, even though the args are passed without a shell.
- **Root Cause**: A filtergraph is parsed at two levels: the graph splits on `,` `;` `[` `]` and quotes, then each filter splits its options on `:` and drawtext expands `%`. Each level consumes one layer of backslashes.
- **Solution / Workaround**: Escape option-level characters (`\ ' : %`) first, then graph-level characters (`\ ' [ ] , ;`) — `ffmpegFilterValue` does both in that order. Do not add shell quoting on top when passing `args` to `spawn`; only `command` (the one-line string) is shell-quoted.
