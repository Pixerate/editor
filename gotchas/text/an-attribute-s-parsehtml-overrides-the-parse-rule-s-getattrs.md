# [core/extensions] An Attribute's `parseHTML` Overrides the Parse Rule's `getAttrs`

- **Issue / Symptom**: A ```` ```mermaid ```` block parsed into a chart node with an empty spec, although the `pre` parse rule's `getAttrs` returned the spec read from the code.
- **Root Cause**: TipTap wraps every parse rule: it calls the rule's `getAttrs`, then each attribute's own `parseHTML(element)`, and spreads the attribute values over the rule's. Only `null` / `undefined` leave the rule's value in place, so `parseHTML: (el) => read(el) ?? fallback` always wins.
- **Solution / Workaround**: When a node has several parse rules, attribute `parseHTML` must return `null` when its source is missing (the chart's `spec` and `height` do); the attribute `default` still applies when neither sets it.
