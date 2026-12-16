# [demo/video-editor] A Clip Added to the Video Tab's Sample Project Breaks the Agent Scripts

- **Issue / Symptom**: Adding the screen-recording clip (#552) to `apps/demo/src/videoSample.ts` made `videoScripts.test.ts` fail: the tighten and night-look scripts refused their ripples, and the project stayed 12 s long after a cut that should have made it 10 s.
- **Root Cause**: A new track is sync-locked by default, so every ripple on `v1` also cuts or moves it, and closing time is refused when it has a clip in the stretch. The project's length is the end of its last clip on any track, hidden tracks included.
- **Solution / Workaround**: Give a demo-only track `syncLocked: false` (and `hidden: true` if it must not change the picture), and keep its clip ending at or before what the scripts expect the edit to end at. Run `apps/demo` tests after changing the sample.
