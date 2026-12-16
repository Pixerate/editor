# [swift/vector] The House-Style Tools Are Listed With Their Provider's Prefix in a Swift Vector Registry

- **Issue / Symptom**: `check_vector_style` was not in `ToolRegistry.listTools()` of `VectorEditorModel`; the listed names are `vector-style__check_vector_style` and `vector-style__fix_vector_style`, although the scenarios call `check_vector_style`.
- **Root Cause**: `createVectorStyleToolProvider` takes no namespace option, so the provider id prefixes its tools. `ToolRegistry.callTool` also accepts a bare name when exactly one tool has it (`lookup`), which is how the conformance host's scenarios call them.
- **Solution / Workaround**: Look for the prefixed names in a tool list (the agent panel shows them); calls work by either name. Bare names would collide once two providers share a tool name, so don't rely on them in new code.
