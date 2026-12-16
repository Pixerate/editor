# [color/gradient] Svelte 5 Effect vs Controller Subscription Initial State

- **Issue / Symptom**: In Svelte 5 with runes, subscribing to `GradientController` inside `$effect` with an initial `$state<GradientState>(controller.state)` can trigger reactive dependency cycle warnings or stale reads if the parent re-passes a new controller instance.
- **Root Cause**: Reading `controller.state` in field initializers captures the instance once, but reading it inside `$effect` subscribes asynchronously after the first DOM render pass.
- **Solution / Workaround**: Initialize state with `$state.raw<GradientState | null>(null)`, manage `controller.subscribe` within `$effect` (unsubscribing on cleanup), and use a derived `$derived safeState = gradientState ?? controller.state` for immediate first-render stability.
