# [core/animation-editor] Flair's Click Trigger Plays Nothing Until the First Click, Then Steps 0 and 1 Together

- **Issue / Symptom**: The first click-trigger export put shot 0 on step 0, expecting it to play on load. In Flair's player (checked in a browser with 0.40) nothing played on load, and the first click played shots 0 and 1 together. A hover-triggered scene with several steps would play only its first.
- **Root Cause**: A triggered `SvgPlayer` does not autoplay. It draws time 0 and waits. Each click (`advance`) records a step start at the current time and plays. Step 0 starts at time 0, which the first click is also at, so steps 0 and 1 start together. After the last step a click goes back to step 1. Hover, press and scroll ignore steps altogether.
- **Solution / Workaround**:
  - For `click`, `toFlairSvgMotion` puts shot n on step n + 1 (each change's `delay` measured from its shot's start) and leaves step 0 empty. Each click plays one shot, and after the last the first plays again. Other triggers keep everything on step 0.
  - For a toggle, make the last shot put things back the way the scene starts.
  - Importing a click effect (`clickSteps`) folds step 0 into the first shot, the way Flair plays it.
  - The checks note a looped triggered scene (`trigger-loop`), a one-shot click scene (`click-one-shot`) and cues on click (`click-cue`, since clicks decide when shots start).
  - Flair's `EffectDocument` has no trigger, so `toFlairEffectDocument` keeps the steps but plays through.
