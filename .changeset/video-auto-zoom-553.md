---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Automatic zooms from click events (#553). `planVideoAutoZooms` turns a screen recording clip's clicks into zooms: a window from a lead-in before each click to a hold after, close windows merged into one zoom that pans between clicks, clicks too near the clip's end skipped, a 1-4× zoom centred on the click (or the spring-smoothed pointer path with `follow`) and kept inside the picture, with spring eases in and out. The zooms are written as the clip's scale, x and y keyframes and proposed as an edit plan that applies as one undo step; clips that already key those are refused. New agent tool `plan_video_auto_zooms` (with per-zoom `overrides`), a new workflow skill `pixerate-video-screen-demo` (events, dead time, zooms, frame style, export), and `VideoAutoZoomPanel` in React and Svelte, shown in `VideoEditor` when the selected clip's asset has input events.
