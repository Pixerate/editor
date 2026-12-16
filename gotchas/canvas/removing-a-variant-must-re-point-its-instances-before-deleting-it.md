# [core/canvas] Removing a Variant Must Re-Point Its Instances Before Deleting It

- **Issue / Symptom**: Deleting a variant and re-pointing its instances to another variant in the same edit kept every override of the instances, including ones the two variants disagreed on (a fill that only made sense on the removed variant stuck).
- **Root Cause**: A variant switch filters overrides by diffing the old source layer (`data.componentSource`, in the old variant) against the new one. When the old variant is already gone, the source can't be found, so nothing is filtered.
- **Solution / Workaround**: `removeCanvasVariant` syncs twice: first it re-points the instances (and instance swap values) while the variant still exists, then deletes the variant's subtree. Likewise, when editing variant values (`setCanvasVariantProperties`, renames), write the explicit `data.component.variant` and the formatted name together, since a variant without `variant` falls back to parsing its name.
