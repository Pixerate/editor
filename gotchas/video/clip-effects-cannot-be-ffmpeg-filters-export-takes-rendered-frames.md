# [core/video-editor] Clip Effects Cannot Be ffmpeg Filters: Export Takes Rendered Frames

- **Issue / Symptom**: A project with provider effects (from Flair, for example) cannot be expressed as an ffmpeg filter graph.
- **Root Cause**: Provider effects are arbitrary shaders or CPU code that run in the host. ffmpeg has no equivalent.
- **Solution / Workaround**: `toVideoFfmpeg` throws, naming the clips with enabled effects, unless `frames` is passed. With `frames`, the host renders every frame with `renderVideoFrameExact` (the preview's own drawing) to PNGs or to raw RGBA on a pipe. ffmpeg then takes those as the picture and still builds the sound graph. Turning the effects off (`enabled: false`) makes a quick draft export possible again.
