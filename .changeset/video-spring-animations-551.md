---
"@pixerate/editor": minor
"@pixerate/editor-react": minor
"@pixerate/editor-svelte": minor
---

Spring and other eases on video clip entrances and exits (`animateIn.ease` / `animateOut.ease`, driving the movement while the fade keeps its own curve) and on camera moves in (`camera.ease`, `set_clip_camera_move` `ease`: retimes the baked move along its path, overshooting the way it arrived). New `VideoEasePicker` in React and Svelte, with a curve preview, in the clip inspector and camera moves panel; core helpers `videoEaseCurvePath`, `VIDEO_EASE_CHOICES`, `videoClipAnimationEase` and `videoEaseSchema` (#551).
