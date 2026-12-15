# Panel layout

Floating, dockable panels for any editor workspace. The model is in `@pixerate/editor/panel-layout`
(plain TypeScript, no DOM). The Svelte chrome is in `@pixerate/editor-svelte/panel-layout`.

## What people can do

- **Open several panels at once.** Panels the person has not moved stack in a column inside the
  right inset, below the top inset, and wrap into a new column to the left when one is full. They
  stack in the order the host offers them, not in stacking order, so clicking a panel never
  reshuffles the column.
- **Float** a panel by dragging its title bar. A release carries the panel forward by a share of
  its fling (`projectRelease`), and a spring carries the release velocity into the settle.
- **Snap** within 24 px onto the workspace margin, the insets (a tool rail, a top bar) or another
  panel's edges. A panel held against an edge keeps its distance from that edge when the workspace
  resizes, and a guide along that edge shows it while dragging.
- **Magnetism:** from 56 px (`magnet`) down to the snap distance, the nearest edge draws the panel
  part of the way, more the nearer it comes (`magnetPull`), so it eases in rather than jumping. It
  never passes the edge or moves against the pointer. Set `magnet` to `pull` or less to turn it off.
- **Glue** a panel by dropping it flush against another. It follows its host when the host moves or
  folds. Closing the host leaves the panels glued to it where they are.
- **Make tabs** by dropping a panel's title bar on another panel's header. When the workspace has an
  `icon` snippet, only the selected tab shows its title; the others show their icon, so several fit. Drag a tab out more than
  28 px to separate it again.
- **Fold** a panel to its title bar with the chevron, or by double-clicking the title bar. A folded
  tab group shows a row for each of its other tabs under the title bar: it still moves, glues and
  tucks as one, and clicking a row unfolds the group on that tab.
- **Tuck** a panel against a workspace edge by pushing it all the way to the border, or with the
  tuck button. It becomes a small handle there:
  - drag the handle along the edge to slide it (with rubber-banding past the ends);
  - pull it inward more than 28 px, or flick it inward, to take the panel out;
  - click it to show the panel.
- **Keyboard:** the grip button moves the panel 8 px per arrow key, or 48 px with Shift. Tabs are a
  tablist (Left and Right switch tabs). Escape cancels a drag.

## Panels that come and go

Hosts often decide which panels apply (to the active tool, the selected layer). Pass them with
`setAvailable(ids)`, in stacking order. `PanelWorkspace` does this from its `panels` prop.

- A panel offered for the first time opens.
- A panel the person closed stays closed until something shows it again (`show`, `reveal`).
- A panel that is no longer offered keeps its place, tabs and fold for when it comes back.
- A panel glued to a host that is not drawn falls back to its own position.

### Where panels start

Without more, unmoved panels stack in one column on the right. `defaultDock` decides where each
panel starts, the first time it is offered and after `reset()`:

```ts
createPanelLayout({
  defaultDock: (id) =>
    id === "layers" ? { side: "left" } : { side: "right", group: "inspectors" },
});
```

- `side` stacks the panel in a column against the left or right inset.
- Panels with the same `group` open as tabs of the group's first panel, in the order they are
  offered. A panel offered later joins that group too, unless the person has moved the group,
  in which case it starts on its own.

`reveal(id)` brings a panel into view however it is hidden: it opens the panel, unfolds its group,
selects its tab, untucks it and brings it to the front. Use it when a tool or an agent points at a
panel.

## Keeping the arrangement

```ts
import {
  createPanelLayout,
  webPanelStorage,
} from "@pixerate/editor/panel-layout";

const layout = createPanelLayout({
  storage: webPanelStorage(),
  key: `panels:${userId}:image`,
});
```

A storage adapter is `{ load(key), save(key, value) }`, and either method may be async. The layout
validates what it loads (`parseSavedPanelLayout`), so a broken or outdated entry is dropped and
never throws. Saves are gathered for `saveDelay` ms (default 250). Drags and measurements are not
saved. Changes made before an async `load` answers win over what was saved.

## Svelte

```svelte
<script lang="ts">
  import { PanelWorkspace, createPanelLayoutState, webPanelStorage } from '@pixerate/editor-svelte/panel-layout';

  const layout = createPanelLayoutState({ storage: webPanelStorage(), key: 'panels:image' });
  $effect(() => () => layout.dispose());
</script>

<div class="relative h-full">
  <Canvas />
  <PanelWorkspace {layout} panels={[{ id: 'layers', title: 'Layers' }, { id: 'colour', title: 'Colour' }]} insets={{ left: 72, right: 0, top: 56, bottom: 0 }}>
    {#snippet panel(id)}
      {#if id === 'layers'}<LayersPanel />{:else}<ColourPanel />{/if}
    {/snippet}
  </PanelWorkspace>
</div>
```

The workspace fills its positioned parent and passes pointer events through to the canvas except on
panels. It is styled with the shadcn theme tokens the other components use.

### Your own look and tooltips

Give panels your design system's surfaces, buttons and tooltips with `setPanelChrome` above the
workspace, or its `chrome` prop:

```ts
setPanelChrome({
  classes: {
    surface: "glass glass-border shadow-xl",
    control: "rounded-lg hover:bg-foreground/10",
  },
  Tooltip: MyTooltip,
});
```

- Each class in `classes` replaces the default look of its part: `surface`, `handle`, `control`,
  `grip`, `tab`, `tabActive`, `foldedRow`, `badge` (`DEFAULT_PANEL_CLASSES` lists the defaults).
  Layout and size stay the component's.
- `Tooltip` wraps every control (grip, tabs, tuck, fold, close, the edge handle). It receives
  `content`, `side` and a `children` snippet to call with the trigger's props, as bits-ui's
  `child` snippets do. The panel merges those props with its own: event handlers from both run.
  Without a `Tooltip`, controls get a `title`.

## Motion

`PANEL_MOTION` holds the tokens:

| Token        | Value                         | Used for                                                    |
| :----------- | :---------------------------- | :---------------------------------------------------------- |
| `settle`     | response 0.22 s, damping 0.82 | A panel dropped in open space, with its fling               |
| `snap`       | response 0.2 s, damping 0.9   | A panel dropped onto an edge or inset                       |
| `glue`       | response 0.24 s, damping 0.78 | A panel dropped against another it glues to                 |
| `tuck`       | response 0.32 s, damping 0.68 | Tucking to an edge: a small overshoot                       |
| `untuck`     | response 0.28 s, damping 0.8  | Pulling a panel out of its tuck                             |
| `guide`      | response 0.16 s, damping 1    | Snap guides fading in and out                               |
| `popScale`   | 1.035                         | A short pop when a panel glues or another joins it as a tab |
| `liftShadow` | CSS box-shadow                | The deeper shadow while a panel is held                     |
| `snappy`     | response 0.5 s, damping 0.85  | Lifting, folding, tucking, appearing                        |
| `smooth`     | response 0.26 s, damping 1    | Resizing                                                    |
| `pop`        | response 0.18 s, damping 0.85 | Small menus and badges                                      |
| `reduced`    | 180 ms ease-out               | Replaces every spring under reduced motion                  |
| `lift`       | 1.015                         | Scale while a panel is held                                 |
| `scaleFloor` | 0.96                          | Scale a panel grows from as it appears                      |
| `swap`       | 150 ms, 2 px blur             | Crossfade between tabs                                      |

- **Springs:** `springStep` solves a damped spring exactly for any time step, so frame rate never
  changes the motion. Retargeting keeps the current velocity, so every movement can be interrupted.
- **CSS:** `springEasing` turns a spring into a CSS `linear()` easing and a duration, so CSS
  transitions move on the same curves.
- **While dragging:** a panel follows the pointer 1:1 on each axis that is not snapped, and springs
  onto the axes that are.
- **Reduced motion:** when `prefers-reduced-motion` is set (or `reducedMotion` is passed), positions
  ease out over 180 ms, nothing lifts or scales, and transitions only fade.
