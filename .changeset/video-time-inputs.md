---
"@pixerate/editor": minor
---

Video editor tools take times as timecode, frames or seconds as well as milliseconds (#509). Every time, length and offset argument of the single-edit and read tools (`start`, `in`, `at`, `time`, `from` / `to`, `duration`, `delta`, …) also accepts `"12.5s"`, `"300f"`, SMPTE timecode (`"00:00:12:05"`, `;05` drop-frame at 29.97 / 59.94) or clock time (`"00:00:12.500"`), read at the project's fps before the handler and playback plan see them; a bad time is refused with what is accepted. New `parseVideoTime` and `VIDEO_TIME_PATTERN` (the inverse of `formatVideoTimecode`).
