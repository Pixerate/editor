# [core/image-editor] Hybrid Mask Edges Are Addressed by Segment Index

- **Issue / Symptom**: After an anchor was inserted on a vector mask's subpath, a soft (feather or matte) edge moved to the neighbouring segment.
- **Root Cause**: `VectorMask.edges` names segments by `{ component, subpath, segment }` index. Inserting or deleting an anchor renumbers the segments after it. The path tools edit components without knowing about edges, and nothing in an anchor identifies its segment.
- **Solution / Workaround**: Edges that no longer address a segment are dropped (`validVectorMaskEdges`) whenever the path is replaced or edited. Ones that still address a segment keep their index, so check `get_vector_mask` `edges` after adding or removing anchors and set them again. A lasting fix would give segments ids that travel with their anchors.
