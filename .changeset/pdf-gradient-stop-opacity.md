---
"@pixerate/editor": patch
"@pixerate/swift": patch
---

Vector PDF export keeps gradient stop opacity (#518): a gradient with translucent stops gets a luminosity soft mask (`SMask`) drawing the same gradient in grey, so fading block (long) shadows and other fading fills fade in PDF instead of being drawn opaque, and the "Gradient stop opacity has no PDF shading equivalent" note is gone. The Swift vector editor's PDF export does the same, byte for byte.
