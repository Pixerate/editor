---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Video assets can carry the input events of a screen recording (#552). `VideoAsset.events` holds pointer moves, button presses and releases, and key presses, timed in source ms with positions in source pixels. `parseVideoInputEvents` and `normalizeVideoInputEvents` check the events and tidy them: they are sorted, exact repeats are dropped, and events past the asset's end are dropped. `videoInputClicks` pairs presses with releases into clicks. `videoClipInputEvents` and `videoTrackInputEvents` map events through a clip's in point, speed and speed ramp onto the timeline, and leave out events the edit cuts. `checkVideoProject` reports `events-out-of-range` for events past an asset's duration or positions outside its size. Two new agent tools work with the events: `set_video_asset_events` attaches them in one undo step and returns the counts per kind, and the read-only `get_video_asset_events` reads them by asset, clip or track, windowed by time and kind. `update_video_asset` can now clear them with `remove: ["events"]`. In React and Svelte, `<VideoTimeline>` draws a thin event lane (`data-video-event-lane`) on clips whose asset has events, with a tick for each click and key press.
