# Three kit

The three kit is a script inlined into a sandboxed page. It sets `window.pixerateThree`, which holds the Pixerate editor's 3-D chart renderer (three.js, WebGL) and a mount for the `chart-3d` paradigm. The page loads nothing from the network, so the kit is all there is besides your own code. It needs WebGL: where the browser has none, show the type's fallback (a table) instead.

Most hosts don't write a page at all: `uiParadigms()` from `@pixerate/editor/chart` gives `chart-3d`, whose `page(data, { kits: { 'three-kit': THREE_KIT } })` returns the whole page.

| Export | What it does | Returns |
| --- | --- | --- |
| `version` | The kit's version, bumped when its exports or the page contract change. | String |
| `mountChart3d(element, { data, theme, colors })` | Fills the element with a 3-D bar chart of `data` (`chart-3d`'s data: `categories`, `series`, `title`, `unit`, `view`), its labels as HTML, and a tooltip and spoken description for the focused bar (point at it, or use the arrow keys). Draws once per change and again on resize. In a frame it answers the host's `control` (`id: 'view'`) and `theme` messages and sends `ready`, or `error` when it can't draw. | `{ setView(view), setTheme(mode, colors), drawn, destroy() }` |
| `renderChart3d(canvas, spec, options)` | The renderer itself, for a chart spec with `view3d` (`@pixerate/editor/three`). | The renderer |
| `views` | The camera views `mountChart3d` offers: `front`, `angled` and `top`, as azimuth, elevation and depth. | Object |

## Rules

- Draw only when something changes; the renderer has no clock.
- Keep the chart's chrome (the view picker, a legend you add) outside the page: the host draws it in its own aesthetic and sends `control` messages.
- Compare heights against the axis, not by eye: perspective, light and shadow are decoration.
