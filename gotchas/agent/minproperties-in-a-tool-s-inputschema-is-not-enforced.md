# [Core/Tools] `minProperties` in a tool's `inputSchema` is not enforced

- **Issue / Symptom**: `set_range_style` declared `style: { minProperties: 1 }`, yet `{ style: {} }` passed validation and the tool reported success without styling anything.
- **Root Cause**: `validateJsonSchema` (`packages/core/src/tools/schema.ts`) implements the JSON Schema subset the tools use (`type`, `required`, `additionalProperties`, `enum`, ranges, items). Unknown keywords such as `minProperties` are ignored, silently.
- **Solution / Workaround**: Check emptiness in the tool itself and throw a useful error ("The style is empty: give at least one of …"). Leave unsupported keywords out of schemas, so the schema does not promise a check that never runs.
