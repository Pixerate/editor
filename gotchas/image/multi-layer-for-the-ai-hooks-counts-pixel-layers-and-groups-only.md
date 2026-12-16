# [core/image-editor] "Multi-Layer" for the AI Hooks Counts Pixel Layers and Groups Only

- **Issue / Symptom**: Counting every layer would switch old documents with adjustment layers or annotation scribbles to the new-layer behaviour, changing how inpainting worked for them.
- **Root Cause**: Since phase 1, adjustment layers and annotations are layers, but they were never separate images.
- **Solution / Workaround**: `isMultiLayer` counts pixel layers and groups. The UI shows which behaviour "Auto" will use, and `target` overrides it.
