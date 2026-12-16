# [svelte/panel-layout] A Wrapper That Renders a Snippet Named `children` Can't Also Destructure Its Own `children`

- **Issue / Symptom**: In a Svelte 5 component that passes a `children` snippet into a child component while taking one itself (`PanelTip.svelte`): The tooltip wrapper renders itself forever (stack overflow), or renders the wrong content.
- **Root Cause**: Inside `<Tooltip>{#snippet children(props)}{@render children(props)}{/snippet}</Tooltip>`, the inner `children` snippet shadows the prop of the same name, so the snippet renders itself.
- **Solution / Workaround**: Rename the prop when destructuring (`let { children: trigger } = $props()`) and render `trigger` inside the inner snippet.
