# @pixerate/editor-svelte

## 0.267.0

### Minor Changes

- 5f5b31f: Add perceptual OKLab colour naming (`nameColor`, `STUDIO_COLOR_NAMES`, `name_color`), creative OKLCH companion & palette suggestions (`suggestColors`, `suggest_colors`), the Luminous Color Orb picker (`ColorOrb` / `LuminousColorOrbView` with optional opacity slider and optional release-pulse hook), standalone/inline `GradientStopBar` / `GradientStopBarView`, composable `LuminousFillEditor` / `LuminousFillEditorView`, and the native `PixerateColor` & `PixerateColorUI` Swift libraries.

### Patch Changes

- Updated dependencies [5f5b31f]
  - @pixerate/editor@0.429.0

## 0.266.1

### Patch Changes

- Updated dependencies [75ef978]
  - @pixerate/editor@0.428.1

## 0.266.0

### Minor Changes

- fcbcb91: Add interactive GPU lighting (`ThickLightingWebGL` on WebGL2 and `ThickLightingMetalEngine` on Apple Metal), a movable 3D point light (`setPointLight` / `clearPointLight`), and emissive-paint light/shadow casting (`emissiveCast` + `extractLightEmitters`) with bit-exact CPU parity, agent tools (`set_point_light`, `clear_point_light`, `get_light_emitters`, `set_lighting.emissiveCast`), and React/Svelte/SwiftUI interactive light controls.

### Patch Changes

- fcbcb91: GPU lighting keeps each editor's layer textures apart and frees them when a layer or editor goes away, stays within a memory budget (`GPU_LIGHTING_PIXEL_BUDGET`, past which layers light on the CPU), and during a stroke uploads and relights only the tiles that changed. The view recomposites in full when light emitters change (no stale lighting at the dirty rect's edge), point-light drags in the panels apply once a frame, metallic paint looks the same live as in exports, a zero-intensity point light no longer weakens sculpt shadows, and Metal readback synchronizes managed textures on Intel and AMD Macs.
- Updated dependencies [fcbcb91]
- Updated dependencies [fcbcb91]
  - @pixerate/editor@0.428.0

## 0.265.15

### Patch Changes

- Updated dependencies [c377fba]
  - @pixerate/editor@0.427.0

## 0.265.14

### Patch Changes

- Updated dependencies [ff68d51]
  - @pixerate/editor@0.426.2

## 0.265.13

### Patch Changes

- 5c979d8: `createCanvasGraph` draws an animated node at its target when it lands. The landing reused the node object the animation had been moving, which Svelte Flow skips as unchanged, so nodes added with `animateFromPosition` could stay drawn a little short of where they were placed, unevenly spaced or overlapping, until something else replaced them.

## 0.265.12

### Patch Changes

- Updated dependencies [1fc6a6d]
  - @pixerate/editor@0.426.1

## 0.265.11

### Patch Changes

- Updated dependencies [e6f2254]
  - @pixerate/editor@0.426.0

## 0.265.10

### Patch Changes

- Updated dependencies [a1be4d3]
  - @pixerate/editor@0.425.0

## 0.265.9

### Patch Changes

- Updated dependencies [4bdf179]
  - @pixerate/editor@0.424.1

## 0.265.8

### Patch Changes

- Updated dependencies [64f6aef]
  - @pixerate/editor@0.424.0

## 0.265.7

### Patch Changes

- Updated dependencies [0f0cc79]
  - @pixerate/editor@0.423.0

## 0.265.6

### Patch Changes

- Updated dependencies [bc034f4]
  - @pixerate/editor@0.422.0

## 0.265.5

### Patch Changes

- Updated dependencies [34ff57b]
  - @pixerate/editor@0.421.0

## 0.265.4

### Patch Changes

- Updated dependencies [268f03a]
  - @pixerate/editor@0.420.0

## 0.265.3

### Patch Changes

- Updated dependencies [c565450]
  - @pixerate/editor@0.419.3

## 0.265.2

### Patch Changes

- Updated dependencies [3647a2e]
  - @pixerate/editor@0.419.2

## 0.265.1

### Patch Changes

- Updated dependencies [9d2d900]
  - @pixerate/editor@0.419.1

## 0.265.0

### Minor Changes

- c18c1e2: Shy paint now flinches locally. When a later stroke comes near a shy stroke, only the part nearest it bends or bulges away. The shift falls off smoothly with distance from the nearest point, so the far parts stay exactly where they were laid, and the paint stays joined where the moved part meets the still part. A new `falloff` setting on the `shy` facet (8..400 px, default 48) sets how far along the stroke one flinch spreads. The bend is never narrower than twice the move.

  `shyMoves` now reports `at` (the point it flinched from) and `area` (the pixels that changed). `moved` is the move of the part that moved most, and `offset` is the furthest any part sits from where it was laid. `list_shy` reports `falloff` and the same `offset`. Saved shy entries carry each part's shift as `bend`, and documents saved before this change still load. `recover` brings each part home by its own distance. The shy panels in React, Svelte and SwiftUI show the furthest move. `moveShyFootprint` is replaced by `warpShyFootprint`, `shyShape` and `shyBend`.

### Patch Changes

- Updated dependencies [c18c1e2]
  - @pixerate/editor@0.419.0

## 0.264.3

### Patch Changes

- Updated dependencies [ec3c274]
  - @pixerate/editor@0.418.1

## 0.264.2

### Patch Changes

- Updated dependencies [b982488]
  - @pixerate/editor@0.418.0

## 0.264.1

### Patch Changes

- Updated dependencies [8fba159]
  - @pixerate/editor@0.417.1

## 0.264.0

### Minor Changes

- ab71145: Add reflective liquid metal paint (`behaviour.thick.reflection` / `impasto.reflection`) with cached 1/4-res surroundings + studio environment reflections (`ReflectionEnv`), Fresnel & horizon shading, cross-layer live updates, JSON serialization, presets (`liquid-metal`, `liquid-gold`, `liquid-chrome`), and bit-exact Swift parity.
- 2843439: Add water-ripple distortion paint (`marks.kind: 'ripple'`, `engine: 'ripple'`) with concentric damped radial wave displacement, specular crest sheen, multi-layer targeting at and below the active layer, view-only outward wavefront animation, presets `water-ripple` and `shockwave-ripple`, and full Swift parity. Light, relief (reflection included), smart inks and ferrofluid move with the paint they belong to.

### Patch Changes

- Updated dependencies [941270c]
- Updated dependencies [ab71145]
- Updated dependencies [f43a1ae]
- Updated dependencies [2843439]
  - @pixerate/editor@0.417.0

## 0.263.2

### Patch Changes

- Updated dependencies [03389ee]
  - @pixerate/editor@0.416.0

## 0.263.1

### Patch Changes

- Updated dependencies [298606d]
- Updated dependencies [e6b243d]
  - @pixerate/editor@0.415.0

## 0.263.0

### Minor Changes

- 04eba6e: Floating panels: magnetism as a panel nears an edge, snap guides, per-gesture spring timings, a pop as panels glue or join as tabs, and a deeper lift shadow. `defaultDock` places panels in left or right columns and groups them as tabs until they are moved. A folded tab group stacks a row per tab. `setPanelChrome` (or `PanelWorkspace`'s `chrome`) gives panels the host's classes and tooltips. Image editor sliders with a colour meaning draw their scale as the track (`ImageRangeProps.track`).

### Patch Changes

- Updated dependencies [04eba6e]
  - @pixerate/editor@0.414.0

## 0.262.2

### Patch Changes

- 3774e47: `createCanvasGraph` no longer saves nodes mid-flight. A node added with `animateFromPosition` used to be saved at the position it starts from (and nodes still flying when another was added at the position they were passing through), so the stale position was synced and could stop the node short of its slot. Saves now wait until every animating node has landed, an animated add saves once its nodes reach their targets, and without `requestAnimationFrame` nodes go straight to their targets.

## 0.262.1

### Patch Changes

- Updated dependencies [e80f5f2]
  - @pixerate/editor@0.413.1

## 0.262.0

### Minor Changes

- ca28017: Layer Properties can now change a layer's blend mode. The read-only "Blend Mode" line is replaced by `BlendModePicker`: a disclosure showing the current mode as a small swatch, which opens to every image blend mode as swatch tiles in their groups (Pass Through first for groups). Hovering a tile with a mouse previews the mode on the canvas without history; choosing one is one undo step. Hosts can put their own ways to blend the layer above the modes: `LayerPanel`'s `blendActions` snippet (Svelte) or `BlendModePicker`'s `actions` (React), with `blendModesLabel` / `modesLabel` for the heading. Core adds `IMAGE_BLEND_MODE_GROUPS`, `imageBlendModeInfo` and `renderBlendModeSwatch`.

### Patch Changes

- Updated dependencies [ca28017]
  - @pixerate/editor@0.413.0

## 0.261.0

### Minor Changes

- 01fce9c: Floating, dockable panels for any editor workspace. `@pixerate/editor/panel-layout` is a headless layout store (`createPanelLayout`). With it, several panels can be open at once and the person can:

  - float them, snap them to edges, insets and each other, and glue them together;
  - group them as tabs;
  - fold them to their title bar, or tuck them to an edge as a handle.

  The host decides which panels exist (`setAvailable`), and the arrangement is kept through a storage adapter. It also has the spring, momentum and rubber-band maths a renderer needs (`springStep`, `springEasing`, `PANEL_MOTION`, `projectRelease`, `rubberband`). `@pixerate/editor-svelte/panel-layout` adds `PanelWorkspace` and `FloatingPanel`. Their interruptible spring motion respects reduced motion, and they cover keyboard moves and tablists.

### Patch Changes

- Updated dependencies [01fce9c]
  - @pixerate/editor@0.412.0

## 0.260.3

### Patch Changes

- Updated dependencies [28b566f]
  - @pixerate/editor@0.411.6

## 0.260.2

### Patch Changes

- Updated dependencies [cfac9f9]
  - @pixerate/editor@0.411.5

## 0.260.1

### Patch Changes

- Updated dependencies [3649c22]
  - @pixerate/editor@0.411.4

## 0.260.0

### Minor Changes

- 37f1884: Paint canvases can leave out chosen agents' cursors: `hiddenPresenceActors` on `<PaintCanvas>` and `<PaintEditor>` (React, Svelte) and `PaintCanvasView(hiddenPresenceActors:)` / `PaintPresenceOverlay(hidden:)` (Swift). A host that draws its own figure for an agent at its `PaintPresence` position uses it so the agent isn't shown twice; the agent's strokes still play live.

## 0.259.8

### Patch Changes

- Updated dependencies [3acad8d]
  - @pixerate/editor@0.411.3

## 0.259.7

### Patch Changes

- Updated dependencies [87104f7]
  - @pixerate/editor@0.411.2

## 0.259.6

### Patch Changes

- Updated dependencies [534540a]
  - @pixerate/editor@0.411.1

## 0.259.5

### Patch Changes

- Updated dependencies [7aa8260]
  - @pixerate/editor@0.411.0

## 0.259.4

### Patch Changes

- Updated dependencies [b55c83b]
  - @pixerate/editor@0.410.0

## 0.259.3

### Patch Changes

- c4ebede: Text drawn in the primary color (links, active toolbar buttons, formula hints, layer badges) now also carries `text-primary-text`. Hosts can define an optional `primary-text` theme color, such as a darker shade that passes WCAG AA, to recolor that text without changing `primary` fills. Hosts without it are unchanged.

## 0.259.2

### Patch Changes

- 84c4f8a: Image paint. Brushes can paint the pixels of any reference image into view, as if the picture lay under the canvas: add the image (`addImageSource`, `add_image_source`: a PNG, or a URL the host's image resolver accepts), then `setImagePaint` / `set_image_paint` with a `fit` (fill, fit, stretch or none). It works like effect paint fixed to the canvas, with no effects provider: wet and impasto brushes drag through it and the image's transparency paints nothing. The image is saved with the painting, so replays, reloads and the Swift editor paint the same pixels. A host still making the picture can register it as preparing (with progress) or failed; the brush can be set to it, strokes are refused with the reason until it is ready, and the colour panel's paint well shows its state, with a fit menu. `canvasSnapshot` / `get_canvas_snapshot` returns the canvas (all layers, the layers below the active one, or chosen layers) as a PNG with a content hash, for a host that makes a picture from the painting. Agent tools: `add_image_source`, `prepare_image_source`, `fail_image_source`, `list_image_sources`, `remove_image_source`, `set_image_paint`, `get_image_paint`, `get_canvas_snapshot`.
- Updated dependencies [84c4f8a]
  - @pixerate/editor@0.409.0

## 0.259.1

### Patch Changes

- bc2897c: Flocked velvet. The new `flock` brush facet (`pile`, `sheen`, `crush`) lays a fuzzy, matte pile that lies the way each stroke went. Tilting the view or moving the light sweeps a soft sheen across it, and pile brushed in different directions catches the light differently, so strokes painted in opposite directions read as light and dark bands that swap as the view tilts. Crushed velvet turns the pile in smooth patches. Presets Velvet, Crushed velvet, Flock powder and Velvet ink, and a Specialty guide. It works on the same brushes as glitter except vortex marks, and agents use `set_brush` with `set_view_tilt` and `set_lighting`.
- Updated dependencies [bc2897c]
  - @pixerate/editor@0.408.0

## 0.259.0

### Minor Changes

- e80c2df: `getLayerThumbnail` / `getLayerThumbnailDataURL` take `fit: 'content'`, which frames a pixel layer's own pixels (its content bounds with a small margin) instead of the whole canvas, so a small subject on a large layer stays visible. `LayersPanel` takes `thumbnailFit` to use it, and keeps a thumbnail's aspect ratio inside its square.

### Patch Changes

- Updated dependencies [e80c2df]
  - @pixerate/editor@0.407.0

## 0.258.9

### Patch Changes

- 670bcfd: Encaustic wax. The new `encaustic` brush facet (`melt`, `flow`, `blend`) on thick paint marks its strokes as wax: where `paint_heat` passes the wax's melt point it melts, its relief slumps and levels, neighbouring wax colours run together and it ends glossier. It keeps flowing on each `advance_heat` step while it stays hot, sets as it cools, and melts again whenever it is reheated. Wax flows only into other wax. Presets Encaustic wax, Wax glaze, Beeswax impasto and Wax stick, a Specialty guide, and `melted` in the results of `paint_heat` and `advance_heat`.
- Updated dependencies [670bcfd]
  - @pixerate/editor@0.406.0

## 0.258.8

### Patch Changes

- 02d781e: Marbling (suminagashi). `start_marbling` turns a layer into a bath of ink on water; drops spread into rings that push earlier ink aside, and straight combs or a curved stylus drag it into feathered, chevron and nonpareil patterns. Each drop is kept as an outline moved forward by every later operation, so edges stay sharp and a new drop costs about the size of the outlines, not the canvas. The new brushes Ink drop, Stylus, Comb and Wide comb (the `marbling` facet) marble by hand; agents use `drop_marbling_ink`, `comb_marbling`, `drag_marbling`, `apply_marbling_pattern` (stone, nonpareil, feathered), `get_marbling` and `print_marbling`, which keeps the pattern as paint.
- Updated dependencies [02d781e]
  - @pixerate/editor@0.405.0

## 0.258.7

### Patch Changes

- d9e388e: Raster images in the vector editor: a new `VectorImageNode` (`type: 'image'`) holds an `href` (an absolute URL, a site path such as `/assets/…`, or a `data:` URL) drawn over a box (`x`, `y`, `width`, `height`) with SVG `preserveAspectRatio`, plus any node's opacity, blend mode, filters and `transform`. `parseVectorSvg` reads `<image href|xlink:href>` (it used to drop them) and `vectorDocumentToSvg` writes them back as `<image>`, so layered SVGs of raster layers and editable text round-trip through the vector editor. Images render (`VectorRenderImage`, drawn by `<VectorCanvas>` in React and Svelte), select and hit-test by their box, and move, rotate and scale like other nodes (a positive scale changes the box; a mirror or skew stays in the transform). New agent command `vector.addImage`; `vector.list` reports an image's `href`, `box` and `preserveAspectRatio`; the `image` layer kind. PDF and Lottie exports leave images out with a note. Swift: the same image nodes headlessly (`vector.addImage`, bounds, hit-testing, transforms, render data, SVG `<image>` import and export, the `image` layer kind), so the new `images` conformance scenario runs on both.
- Updated dependencies [d9e388e]
  - @pixerate/editor@0.404.0

## 0.258.6

### Patch Changes

- 0b333fb: Glow-in-the-dark paint and the room light. The new `phosphor` brush facet (presets Glow paint, Glow pen and Faint glow) soaks up light and glows in its own colour in the dark, fading as time passes. `set_room_light` dims the room so that only paint that gives light shows: glow-in-the-dark paint, light paint, and fluorescent ink under the UV light. `advance_glow` lets the glow fade or recharge, and the new Darkroom surface starts with the lights off. The paint panels in React and Svelte gain a room light slider and a Let time pass button.
- Updated dependencies [0b333fb]
  - @pixerate/editor@0.403.0

## 0.258.5

### Patch Changes

- 3e57b70: Photochromic and hydrochromic ink: `photochromic { uvColor, threshold }` and `hydrochromic { wetColor, threshold }` brush facets lay ink that shifts toward a second colour under the UV light or sunlight (`set_uv_light`, `ambient` 1 for sunlight) or where the paper under it is wet (any wet paint, e.g. the Add water tool), and back again in the shade or as it dries. Both share a new per-layer chroma channel (`doc.chroma`, saved as `chroma`), painted by a twin of the stroke and following the layer through every edit; new paint covers the ink and erasers take it away. New presets `sun-ink`, `sun-tint`, `magic-water-ink` and `rain-reveal`; Photochromic and Hydrochromic specialty kinds with brush editor controls and guides that offer sunlight, the blacklight and the Add water brush; the `chromic` module (`ChromaCache`, `chromaCode`, `decodeChroma`, …) is exported from `/paint-editor`. The Swift port matches the TypeScript pixels.
- Updated dependencies [3e57b70]
  - @pixerate/editor@0.402.0

## 0.258.4

### Patch Changes

- 851c87e: Keep trailing punctuation attached to inline variables and instructions on line wrap by rendering them with `inline` (`box-decoration-clone` and `whitespace-nowrap` on plain variables) instead of `inline-flex`.
- Updated dependencies [851c87e]
  - @pixerate/editor@0.401.1

## 0.258.3

### Patch Changes

- 7f246c3: Puff paint: a `puff` brush facet for thick paint (`expansion`, `threshold`, `foam`) lays paint that swells into a raised, matte, slightly paler and bubbly bead where the canvas heat passes its threshold, like fabric puff paint under a heat gun. Strokes lay an unpuffed charge in a new optional puff channel of the layer's thick paint (saved, moved, warped and erased with it); `paint_heat` and `advance_heat` puff it once, for good, baking it into the relief, and return `puffed` (layer, bounds, pixels). New presets `puff-paint`, `foamy-puff` and `quick-puff`; a Puff paint specialty kind with brush editor controls and a heat guide; thumbnails show puff brushes puffed; hosts without the paint editor's heat refuse it. The Swift port matches the TypeScript pixels.
- Updated dependencies [7f246c3]
  - @pixerate/editor@0.401.0

## 0.258.2

### Patch Changes

- 596aaa8: Glitter paint: a `glitter` brush facet (`amount`, `size` 1.5 / 3 / 6 / 10 px, `holographic`) lays mirror flakes in the paint that flash one by one as the light or view tilt moves. Flakes live in the layer's film channel, so they save, undo, move and warp with it, and each flake's place and tilt come from a hash of its cell, so every render matches. Holographic flakes flash in rainbow colours, and flakes on a thin film take its colours. New presets `fine-glitter`, `gold-glitter`, `holographic-glitter` and `colourshift-flake`; a Glitter specialty kind with brush editor controls and a Tilt view guide; agents set it through `set_brush` / `create_brush`, and `check_brush` refuses it on hosts that lay no film. The Specialty panel's tilt section is now titled "Iridescence, glitter & view tilt".
- Updated dependencies [596aaa8]
  - @pixerate/editor@0.400.0

## 0.258.1

### Patch Changes

- Updated dependencies [b19963e]
  - @pixerate/editor@0.399.1

## 0.258.0

### Minor Changes

- 15febdb: Image editor: over-to-additive layer mixing, two energy blend modes, alpha-correct pass-through groups and one aspect-crop solver (#652).

  - **`additiveMix`** (0..1, default 1) on any pixel, shape, type, smart object, annotation or isolated group layer blends between the normal composite (1) and adding the layer's light to what is below (0) in one pass, for glows and light wraps. The 8-, 16- and 32-bit compositors agree (`blendTile`'s new `additiveMix` argument, `additiveMixPixel`). It is saved only below 1, refused with the reason on adjustment layers, pass-through groups, pigment layers and layers with layer effects (`additiveMixRefusal`), and written to PSD as an ordinary composite with a warning. `set_layer_properties` takes `additiveMix` (one undo step) and `list_layers` reports it while below 1. The React and Svelte `<LayersPanel>` have an Over / Add slider.
  - **`hypotenuse`** (`√(Cb² + Cs²)`) and **`geometric`** (the harmonic mean `2·Cb·Cs / (Cb + Cs)`, 0 where both are 0, under the name compositing apps use) are image-only blend modes: `IMAGE_BLEND_MODES` (with `isImageBlendMode`, `normalizeImageBlendMode`, `IMAGE_ONLY_BLEND_MODES`) lists them after `BLEND_MODES`, which the paint editor, brushes, layer effects and their conformance contracts keep unchanged. Layers, adjustment layers and smart filters accept them; PSD export writes them as Screen and Darken with a warning.
  - **Pass-through group opacity** now mixes in premultiplied alpha where the group changes a pixel's alpha, so content over transparency keeps its colour instead of darkening toward black (red at half opacity was dark red). Pixels whose alpha the group leaves alone mix exactly as before. The Swift raster compositors (`PixerateRaster`) match.
  - The crop panel's aspect presets and the `aspect-ratio` house-style check now use `solveAspectCrop`, the solver behind `crop_to_aspect`, which also refuses a single edge that leaves no room for the box.

  Adjustment layers (curves, levels, colour adjustments) already run on straight-alpha pixels, so an anti-aliased edge gets exactly the opaque result; tests now hold that at 8, 16 and 32 bits, and no pre-divide option is needed.

### Patch Changes

- Updated dependencies [15febdb]
  - @pixerate/editor@0.399.0

## 0.257.0

### Minor Changes

- 5988b16: Image editor: procedural wire and scratch removal (#651). `removeWireOrScratch` (and the pure `removeWireOrScratchPixels`) rebuilds a corridor along a polyline from perpendicular samples on both sides, keeping gradients (`cross-fade`) or the edge the line runs along (`edge-blend`), and puts back the surrounding grain above a threshold. Deterministic, selection-limited, one undo step. New `remove_wire_or_scratch` agent tool returning the layer, the changed bounds and the number of changed pixels, and a Wire / Scratch tool in the Retouch group of the React and Svelte editors (click or drag the path, then Apply or Enter; width, sample distance, blend and grain in `<BrushOptionsBar>`).

### Patch Changes

- Updated dependencies [5988b16]
  - @pixerate/editor@0.398.0

## 0.256.0

### Minor Changes

- 0c15568: Elastic intro / outro retiming and exit-pinned title clips (#650). A motion scene's `stretch` and a title, effect, colour or adjustment clip's `stretch` protect an intro and an outro that keep their pace while only the middle stretches or shrinks when the scene is fitted (`fit_animation` `mode: "elastic"`) or the clip trimmed; below `intro + outro` the middle is skipped and both squeeze in proportion. A clip's exit is pinned to its out point unless `animateOut.at` sets it by hand, and a text clip's `reference` frame size scales its type size and margin by `min(vw / w, vh / h)`. New agent tools `set_animation_stretch`, `clear_animation_stretch`, `set_video_clip_stretch`, `clear_video_clip_stretch`, `set_video_clip_exit_time` and `clear_video_clip_exit_time`; inspector controls in `SceneSettings` and `ClipInspector` for React and Svelte.

### Patch Changes

- Updated dependencies [0c15568]
  - @pixerate/editor@0.397.0

## 0.255.0

### Minor Changes

- b4fe5a7: Word footnotes, Word citation fields, Markdown citation import and a citation picker (#1036).

  - **DOCX export** writes footnotes as Word footnotes (`w:footnoteReference` plus `word/footnotes.xml` with its separators), so Chicago-note citations land in them instead of a flattened list. `report.written` counts `footnotes` and `citationFields`.
  - **`citationFields: true`** writes citations as Word `CITATION` fields in citation content controls and bibliographies as a `BIBLIOGRAPHY` field, with the sources in Word's source list (`customXml`). The rendered text stays as each field's result.
  - **DOCX import** reads footnotes and endnotes back as footnote nodes by default (`notes: "list"` keeps the old list after a rule). `Footnotes` also parses `ol[data-type="footnotes"]`.
  - **Markdown import** reads Pandoc citations (`[@key]`, `[@key, p. 12]`, `[see @a; @b]`, `[-@key]`, narrative `@key`) of known sources back into citations, in the editor's Markdown parser and in `markdownToTipTapHtml` (`citationSources`, `onCitations`). Unknown keys stay as text and are reported (`editor.storage.citation.markdownImport`). New `findPandocCitations`, `findDocumentPandocCitations`, `applyPandocCitations`, the `convertPandocCitations` command and the `convert_pandoc_citations` agent tool.
  - **UI**: `CitationSourcesPanel` (list, add, edit, import and remove sources; switch the style) and `CitationPicker` (search, locator, prefix, suffix, leave out the author, preview, insert) in React and Svelte, with `useCitationSources` / `createCitationSources` over the core `createCitationSourcesStore` and form helpers. The `citation` slash item passes `suppressAuthor`.

- 21fd3c3: Luma-map wipe transitions (#654). A new `luma-map` transition type reveals the incoming clip through a grey map as a threshold sweeps it: seeded fractal noise, a linear ramp, a radial or diamond distance, a clock angle, or an image asset's brightness (`transition.luma`), with `invert`, a soft edge (`softness`) and an optional coloured border band ahead of the edge (`borderWidth`, `borderSoftness`, `borderColor`). Presets `noise-dissolve`, `soft-wipe`, `ink-bleed` and `radial-border-wipe` (`VIDEO_LUMA_PRESETS`, `videoLumaPreset`). The canvas preview, SVG frames and the ffmpeg export draw the same map and ramps; an image map's asset is checked and cannot be removed while a transition uses it. Agents set it with `set_video_transition` (`preset`, `luma`; the result includes the resolved map) and read the looks with the new `list_video_transition_presets` tool. React and Svelte `ClipInspector` get luma controls (look, map, map image, seed, angle, softness, border and colour, invert); `videoTransitionWithType` and `videoLumaTransitionWith` are the shared helpers.
- 1fea730: Motion blur from transform velocity (#560). `project.motionBlur` (`{ amount, samples, shutterAngle }`) and a clip's own `motionBlur` amount smear moving pictures along the path their transform takes while the shutter is open: keyframes, entrances, camera moves, auto-zooms, layout transitions and pushes all count, still pictures stay sharp, and a cut does not smear. `videoFrameAt` puts the streak on each moving layer (`VideoLayer.motionBlur`); the canvas preview and SVG frames draw the same averaged copies, and `renderVideoFrameExact` includes it. Camera moves now keep their own blur (`camera.blur` / `blurAngle`) instead of dropping it. The plain ffmpeg export leaves motion blur out and says so in its notes. Agents use the new `set_video_motion_blur` and `get_video_motion_blur` tools (and `motionBlur` in `set_settings` and `update_clip`); React and Svelte get a `VideoMotionBlurPanel` in `VideoEditor` and a clip amount in `ClipInspector`.

### Patch Changes

- Updated dependencies [b4fe5a7]
- Updated dependencies [21fd3c3]
- Updated dependencies [1fea730]
  - @pixerate/editor@0.396.0

## 0.254.0

### Minor Changes

- b2ec7c8: A layout track for screen and camera (#556). `project.layouts` lists ranges over time, each `screen-only`, `camera-overlay`, `split` or `camera-full`. A range binds a screen and a camera: a top-level video track, or a picture clip on one. A camera bubble has an anchor, margin, size, a circle or rounded shape and an aspect, and can shrink while the screen is zoomed by its auto-zoom keys. A split goes side by side or stacked, with a ratio and a flip. Ranges cannot overlap. Each one can switch in with a spring-eased `transition`, centred on its start, from the previous range, or from the tracks as placed after a gap. `videoFrameAt` applies the layout through a pure resolver (`videoLayoutAt`), so the canvas preview and SVG frames place, mask and hide the pictures alike. The ffmpeg export places each steady stretch with crop, scale, a rounded alpha and timed overlays; it cuts transitions and leaves out the shrink, and says so in `notes`. `check_video_project` warns about an unknown binding and a camera under its screen. Agents use the new `set_video_layout_range`, `list_video_layouts` and `remove_video_layout_range` tools, and `edit_video` gains the `set_layout_range` and `remove_layout_range` ops. Layout ranges stay at their timeline times through ripples and extracts. React and Svelte get `VideoLayoutPanel`, with quick presets for the range at the playhead, shown in `VideoEditor` with two video tracks or layout ranges.

### Patch Changes

- Updated dependencies [b2ec7c8]
  - @pixerate/editor@0.395.0

## 0.253.0

### Minor Changes

- 4c37a3e: Styled caption tracks with SubRip and WebVTT export (#557). `generate_video_captions` turns the transcripts of a track's media into captions on a caption track, following every trim, speed change, speed ramp and cut. Lines break at a maximum length, number of lines, duration, pauses and speaker changes, and two-line captions are balanced. The track keeps the style, the source track and a signature of what it was generated from, so `videoCaptionsStale` and `export_video_captions` report when a later transcript or cut change needs a regeneration. Regenerating replaces the track's captions as one undo step. The style covers font, size, colours, a background box, anchor and margin, a word-by-word `reveal` with `wordEntrance` (appear, fade, slide) and `lineGrowth` (whole, left, centre), and optional speaker labels. The canvas preview, SVG frames and ffmpeg export burn the captions in; ffmpeg keeps a word reveal where drawtext can place it and otherwise exports a line at a time with a note. `exportVideoCaptions` writes SubRip or WebVTT in timeline time, naming speakers with VTT voice tags. Transcript words gain an optional `speaker`, and assets gain a `speakers` table. WebVTT voice tags and WhisperX speakers are read on import. Missing word times are now interpolated by character length between known anchors in a cue or segment, replacing the even spread, so imported SRT and VTT word timings change slightly. Agents use the new `generate_video_captions`, `set_video_caption_style`, `edit_video_caption` and `export_video_captions` tools, and `set_video_transcript` takes speakers. React and Svelte get `VideoCaptionPanel`, shown in `VideoEditor` when the media has a transcript.

### Patch Changes

- Updated dependencies [4c37a3e]
  - @pixerate/editor@0.394.0

## 0.252.0

### Minor Changes

- 3ab5596: Keystroke overlays and region masks for screen recordings (#561). The shortcuts pressed in a screen recording, read from its asset's key events through the clip's trim, speed and ramp, become title clips such as `⇧⌘P` or `⌘Z ×3` on a keystroke track that keeps their style. Typing is left out unless letters are shown, hidden combos are dropped and repeats merge. Regenerating replaces only that clip's earlier overlays, as one undo step. Text clips gain an `anchor` (a side or corner) and a `margin`, drawn the same by canvas, SVG and ffmpeg. A media clip's `regions` blur or pixelate part of its picture (`sensitive`) or dim everything outside it (`highlight`), with static or keyframed bounds in source time and pixels, so they follow trims, speed changes and zooms. The canvas preview and SVG frames draw them inside the layer's picture, and the ffmpeg export uses crop, boxblur or a pixelating scale, overlay and drawbox. Agents use the new `generate_video_keystroke_overlays`, `set_video_keystroke_style`, `add_video_region_mask`, `update_video_region_mask` and `remove_video_region_mask` tools; React and Svelte get `VideoKeystrokePanel` and `VideoRegionMaskPanel`, shown in `VideoEditor`.

### Patch Changes

- Updated dependencies [3ab5596]
  - @pixerate/editor@0.393.0

## 0.251.0

### Minor Changes

- 12c72e3: Automatic zooms from click events (#553). `planVideoAutoZooms` turns a screen recording clip's clicks into zooms: a window from a lead-in before each click to a hold after, close windows merged into one zoom that pans between clicks, clicks too near the clip's end skipped, a 1-4× zoom centred on the click (or the spring-smoothed pointer path with `follow`) and kept inside the picture, with spring eases in and out. The zooms are written as the clip's scale, x and y keyframes and proposed as an edit plan that applies as one undo step; clips that already key those are refused. New agent tool `plan_video_auto_zooms` (with per-zoom `overrides`), a new workflow skill `pixerate-video-screen-demo` (events, dead time, zooms, frame style, export), and `VideoAutoZoomPanel` in React and Svelte, shown in `VideoEditor` when the selected clip's asset has input events.
- 043de50: Cursor layer from pointer events (#558). A media clip's `cursor` style draws a cursor over a screen recording from its asset's pointer events: a spring-smoothed path (none, light, medium or smooth, with per-range overrides) pinned to the raw position through every press so clicks land exactly where they happened, shake removal, size, built-in vector sprites, hiding when idle, a glide back to the start before the clip ends, ripple or circle click effects and an optional tilt. The canvas preview and SVG frames draw it over the clip's picture with its transform, so zooms enlarge it; the ffmpeg filter export notes that it is left out. Agents use the new `set_video_cursor_style` and `preview_video_cursor_path` tools; React and Svelte get a `VideoCursorPanel`, shown in `VideoEditor` for a clip whose asset has pointer events.
- fdc7651: Video assets can carry the input events of a screen recording (#552). `VideoAsset.events` holds pointer moves, button presses and releases, and key presses, timed in source ms with positions in source pixels. `parseVideoInputEvents` and `normalizeVideoInputEvents` check the events and tidy them: they are sorted, exact repeats are dropped, and events past the asset's end are dropped. `videoInputClicks` pairs presses with releases into clicks. `videoClipInputEvents` and `videoTrackInputEvents` map events through a clip's in point, speed and speed ramp onto the timeline, and leave out events the edit cuts. `checkVideoProject` reports `events-out-of-range` for events past an asset's duration or positions outside its size. Two new agent tools work with the events: `set_video_asset_events` attaches them in one undo step and returns the counts per kind, and the read-only `get_video_asset_events` reads them by asset, clip or track, windowed by time and kind. `update_video_asset` can now clear them with `remove: ["events"]`. In React and Svelte, `<VideoTimeline>` draws a thin event lane (`data-video-event-lane`) on clips whose asset has events, with a tick for each click and key press.
- 69178c5: Speed up dead time instead of cutting it (#554). `planVideoSpeedUps` finds stretches of a clip's source from silence (measured sound), pauses between transcript words, typing bursts (key presses closer than `gapMs`, long and fast enough) or an idle pointer (no clicks, keys or pointer moves), one source or several, keeps a normal-speed margin next to the action, and plays each stretch at `factor`× the clip's speed through a speed ramp with short glides in and out. With `muteAbove` it dips the clip's volume where it plays faster. It reports the time each stretch and the whole clip saves, and proposes the ramp as an edit plan applied as one undo step. Clips whose transform, opacity or volume is keyed are refused (keys are in clip time and would drift: speed up before zooming), and so is an existing speed ramp unless `replaceRamp` rebuilds it. New agent tool `plan_video_speed_ups` (with `include` to keep only some ranges); the `pixerate-video-screen-demo` workflow skill uses it for dead time. `VideoSpeedUpPanel` in React and Svelte (source, factor, min length, Find, Apply per range and Apply all), shown in `VideoEditor` for a video or audio clip, with the found stretches marked on the clip in `VideoTimeline` (new `highlights` prop).

### Patch Changes

- Updated dependencies [cfe444b]
- Updated dependencies [12c72e3]
- Updated dependencies [043de50]
- Updated dependencies [fdc7651]
- Updated dependencies [69178c5]
  - @pixerate/editor@0.392.0

## 0.250.0

### Minor Changes

- 78f1673: Frame styles for video projects (#555). `project.frame` sets the output aspect (a preset such as 9:16 or an exact size) and frames the composition inside it with padding, rounded corners, a soft shadow, an inset border and a colour, gradient or blurred image background. The canvas preview, SVG frames and the ffmpeg export draw it the same way. Agents use the new `set_video_frame_style` and `list_video_aspect_presets` tools; React and Svelte get a `VideoFrameStylePanel`, shown in `VideoEditor`.
- 9dff8de: Spring and other eases on video clip entrances and exits (`animateIn.ease` / `animateOut.ease`, driving the movement while the fade keeps its own curve) and on camera moves in (`camera.ease`, `set_clip_camera_move` `ease`: retimes the baked move along its path, overshooting the way it arrived). New `VideoEasePicker` in React and Svelte, with a curve preview, in the clip inspector and camera moves panel; core helpers `videoEaseCurvePath`, `VIDEO_EASE_CHOICES`, `videoClipAnimationEase` and `videoEaseSchema` (#551).

### Patch Changes

- Updated dependencies [78f1673]
- Updated dependencies [9dff8de]
  - @pixerate/editor@0.391.0

## 0.249.4

### Patch Changes

- Updated dependencies [477baa9]
  - @pixerate/editor@0.390.0

## 0.249.3

### Patch Changes

- Updated dependencies [b1deb84]
  - @pixerate/editor@0.389.0

## 0.249.2

### Patch Changes

- Updated dependencies [5d269a3]
  - @pixerate/editor@0.388.0

## 0.249.1

### Patch Changes

- Updated dependencies [82d0bc2]
  - @pixerate/editor@0.387.0

## 0.249.0

### Minor Changes

- ddb3ab4: Open and save Excel workbooks (#571). `importXlsxWorkbook` / `importXlsxIntoSpreadsheet` read every sheet's values, formulas (shared and array formulas, `_xlfn.` functions), number formats and dates, cell styles (theme and indexed colours, fills, borders, alignment, wrap), merges, defined names, column widths, row heights, hidden rows and columns and frozen panes, as one undo step, with a `dropped` report of everything left out (conditional formatting, data validation, charts, comments, tables, ...) and of formulas that fail here but had a value in Excel. `exportXlsxWorkbook` / `exportSpreadsheetToXlsx` write the same set with cached values, array ranges and `fullCalcOnLoad`. `.xlsx` is registered with the spreadsheet import adapters. Agents get `createSpreadsheetFileToolProvider` (`list_open_files`, `import_xlsx_file`, `export_xlsx_file`); `SpreadsheetController.getSheetSpills` lists a sheet's dynamic arrays with their values. React `useSpreadsheetEditor` and Svelte `createReactiveSpreadsheet` gain `importXlsx` and `exportXlsx`.

### Patch Changes

- Updated dependencies [ddb3ab4]
  - @pixerate/editor@0.386.0

## 0.248.0

### Minor Changes

- 6306529: Spreadsheet cell styles (#566): bold, italic, underline, strikethrough, text and fill colour, horizontal and vertical alignment, wrap and borders per cell, stored in `document.styles`. The controller gains `setRangeStyle`, `toggleRangeStyle`, `setRangeBorders`, `clearRangeStyle` and readers, each one undo step; styles move with their cells through sort, transpose, autofill and row or column edits, and travel through copy and paste (HTML in and out, with values-only and formats-only paste). Agents get `set_range_style`, `set_range_borders` and `clear_range_style`, `get_range` reports `styles`, and `spreadsheet.toggleBold` / `toggleItalic` / `toggleUnderline` / `toggleWrap` / `clearFormatting` commands act on the selection. React and Svelte render the styles and add `<SpreadsheetFormatToolbar />` (`showFormatToolbar` on the editor) with Ctrl/Cmd+B/I/U.

### Patch Changes

- Updated dependencies [6306529]
  - @pixerate/editor@0.385.0

## 0.247.0

### Minor Changes

- 9e12639: Charts can be drawn as small multiples (#567): `facet: { by, columns, sharedY }` splits a bar, line or area chart into a grid of matching panels, one per series (titled in its colour, no legend) or one per category (every series in each, with the legend). Panels fit the width (at least 140 px each) or take a number per row, share one value range unless `sharedY` is false, and label categories along the bottom row only. Layout warns `panels-small` when panels get too small and `facets-skipped` when the chart cannot be split. New agent tools `set_chart_facets` and `remove_chart_facets`, a Panels control in the React, Svelte and SwiftUI inspectors, and Office export notes that it saves one chart. Dragging values is off inside panels.

### Patch Changes

- Updated dependencies [9e12639]
  - @pixerate/editor@0.384.0

## 0.246.0

### Minor Changes

- 844e91f: Charts: a `direct` legend position names each line or area series at the end of its line, in its colour, instead of a legend. Close line ends are pushed apart, and charts that cannot take them (bars, horizontal, a secondary axis, trendlines, a reversed category axis, or names wider than 30% of the chart) draw the legend at the top with a `legend-moved` warning that says why. Office export writes a series-name label on each line's last point with no legend, and import reads that back as `direct`. The React, Svelte and SwiftUI inspectors list the new position (#572).

### Patch Changes

- Updated dependencies [844e91f]
  - @pixerate/editor@0.383.0

## 0.245.0

### Minor Changes

- 936e636: Weathering paint (#861, surface-aware deposit): a new `weathering` brush facet (`recess`, `ridge`, `metal`) lays paint where the surface under it lets it, read from the layer's thick paint: washes settle in hollows, dry-brushing catches raised edges, rust blooms on metal. Presets `grime-wash`, `dry-brush-edge` and `rust-bloom`; `paint_stroke` reports `weathering.kept`. The brush editor shows the controls in React, Svelte and Swift.

### Patch Changes

- Updated dependencies [936e636]
  - @pixerate/editor@0.382.0

## 0.244.0

### Minor Changes

- 24f9ffb: Elastic paint (#832): strokes that stay springy after the pen lifts. A brush with the new `elastic` facet (`tension`, `damping`, `pins`; presets `rubber-band` and `slack-line`) paints on a stroke layer. As the elastic clock runs, the stroke pulls toward straight between its pins and settles, and is redrawn along its new path. Agent tools `list_elastic`, `pluck_elastic`, `advance_elastic` and `cure_elastic`, and an `<ElasticPanel>` in React and Svelte (`PaintElasticPanel` in Swift).

### Patch Changes

- Updated dependencies [24f9ffb]
  - @pixerate/editor@0.381.0

## 0.243.0

### Minor Changes

- 78a4fdf: Colourshift paint (#862): choose a thin-film iridescent paint by the colours it should show. `solve_colourshift` finds the film thickness and refractive index whose face-on and grazing colours over a base come closest to a pair, and returns the colours it really shows and whether they are close. Adds the `chameleon-magenta-green`, `chameleon-copper-teal` and `chameleon-blue-gold` presets and a colour-pair `<ColourshiftPanel>` in React and Svelte (and `PaintColourshiftPanel` in Swift).

### Patch Changes

- Updated dependencies [78a4fdf]
  - @pixerate/editor@0.380.0

## 0.242.0

### Minor Changes

- 03079a5: Infection paint (#831): a new `infection` brush facet (`rate`, `jump`, `strength`, `reach`) makes a stroke start an outbreak. As the infection clock runs, the outbreak spreads from the stroke's path only through paint already on its layer, crossing gaps up to twice `jump`, and shifts each pixel it reaches toward the stroke's colour. Bare canvas stops it. Distances are integer chamfer distances, so every implementation reaches the same pixels. Presets `contagion` and `blight`. New agent tools `list_infections`, `advance_infection` (not an undo step) and `cure_infection` (one undo step). React and Svelte `<InfectionPanel>` and Swift `PaintInfectionPanel` sit in the specialty panel and run the clock live. Ported to Swift.

### Patch Changes

- Updated dependencies [03079a5]
  - @pixerate/editor@0.379.0

## 0.241.0

### Minor Changes

- d0264a3: Time paint (#829): a new `time` facet on the eraser tool (`depth` 1..50 undo steps, `pressure`) makes it a local undo. Where it passes, the layer comes back to how it was that many undo steps ago, weighted by the eraser's own coverage, in one undo step. It reaches only as far as the undo history. Presets `time-eraser` and `rewind`. `paint_stroke` and `stroke_path` report `time` (`depth`, `reached`, `before`). Wet layers and stroke layers are refused. React and Svelte `<BrushEditor>` show the time controls for erasers. Ported to Swift.

### Patch Changes

- Updated dependencies [d0264a3]
  - @pixerate/editor@0.378.0

## 0.240.0

### Minor Changes

- 82ea86c: Shy paint (#839): a new `shy` brush facet (`reach`, `speed`, `recover`, `afraid`) makes a stroke move away from later strokes. When a stroke's pen path (`cursor`) or its paint on the same layer (`paint`) comes within `reach`, the shy stroke's paint moves away by whole pixels in that stroke's undo step, the nearer the further, and the canvas edge holds it. With `recover` it creeps home when left alone. Presets `wallflower` and `skittish`. `paint_stroke` and `stroke_path` report `shyMoves`; new agent tools `list_shy` and `calm_shy`. React and Svelte `<ShyPanel>` and Swift `PaintShyPanel` sit in the specialty panel. Ported to Swift.

### Patch Changes

- Updated dependencies [82ea86c]
  - @pixerate/editor@0.377.0

## 0.239.0

### Minor Changes

- 3b3b96b: Undead paint (#834): a new `undead` brush facet (`rise`, `fade`, `lives`) makes a stroke come back after it is erased or painted over: it seeps back through whatever covered it after `rise` simulated seconds, fainter each time, until its lives run out or it is sealed. Presets `grave-ink` and `revenant`. The painting watches its undead strokes (saved with it); undoing the erase cancels the return. New agent tools `list_undead`, `advance_undead` and `seal_undead`; `PaintEditorController.playUndead()` runs the undead clock live. React and Svelte `<UndeadPanel>` and Swift `PaintUndeadPanel` sit in the specialty panel. Ported to Swift.

### Patch Changes

- Updated dependencies [3b3b96b]
  - @pixerate/editor@0.376.0

## 0.238.0

### Minor Changes

- de4c4c7: Gravity paint (#840): a new `gravity` brush facet (`mass`, `reach`, `sign` attract or repel, `override`) makes a stroke lay a gravity well along its path that pulls wet paint on its layer toward it, or pushes it away, as wet time runs, and can cancel the canvas tilt within its reach. Presets `gravity-well` and `antigravity-well` (clear tips that lay only a well) and `heavy-wash`. Wells are saved with the painting and are undo steps; new agent tools `list_gravity_wells`, `update_gravity_well` and `remove_gravity_wells`, and `paint_stroke` / `stroke_path` return the well they laid. React and Svelte `<GravityPanel>` and Swift `PaintGravityPanel` sit in the specialty panel. Ported to Swift.

### Patch Changes

- Updated dependencies [de4c4c7]
  - @pixerate/editor@0.375.0

## 0.237.0

### Minor Changes

- c9e0872: Echo paint (#838): a new `echo` brush facet (`count`, `delay`, `decay` and a drift of `dx`, `dy`, `rotate`, `scale`) makes a stroke repeat itself as simulated time passes, each echo smaller, fainter and moved further. Presets `echo-ink` and `afterimage`. The stroke schedules its echoes on the painting's echo clock in the same undo step; new agent tools `list_echoes`, `advance_echoes` and `silence_echoes`, and `paint_stroke` / `stroke_path` return the echoes they scheduled. `PaintEditorController.playEchoes()` runs the clock live; React and Svelte `<EchoesPanel>` and Swift `PaintEchoesPanel` sit in the specialty panel. Ported to Swift.

### Patch Changes

- Updated dependencies [c9e0872]
  - @pixerate/editor@0.374.0

## 0.236.0

### Minor Changes

- cc3770b: Portal paint (#1011): the `portal-paint` brush (`marks.kind: 'portal'`) lays no paint but makes a portal from its stroke, at most 6 per painting. With two or more, a dab, eraser, mixer, blender, smudge, particle, bristle, impasto or wet paint stroke that crosses into one portal also paints out of every other portal, turned by the difference in their angles, until the pen lifts (one hop). Exits are recorded with the stroke (`portalExits`), so undo, save, load and replay keep them. New agent tools `list_portals`, `remove_portals` and `clear_portals`; `paint_stroke` and `stroke_path` return the new `portal` or the `portalExits` a stroke opened, and `list_strokes` counts them. React and Svelte get a `PortalsPanel` in the specialty panel and portal outlines on the canvas. Ported to Swift.

### Patch Changes

- Updated dependencies [cc3770b]
  - @pixerate/editor@0.373.0

## 0.235.5

### Patch Changes

- Updated dependencies [e5a56fa]
  - @pixerate/editor@0.372.0

## 0.235.4

### Patch Changes

- Updated dependencies [ac1ca6a]
  - @pixerate/editor@0.371.0

## 0.235.3

### Patch Changes

- Updated dependencies [032ecc4]
  - @pixerate/editor@0.370.0

## 0.235.2

### Patch Changes

- 8249deb: Accept React Flow 13 (`@xyflow/react` `^12.0.0 || ^13.0.0`) and Svelte Flow 2 (`@xyflow/svelte` `^1.6.0 || ^2.0.0`) as optional peers. With React Flow 13, `onNodesChange` receives a `NodeChangeset`: pass `changeset.toArray()` to `snapPositionChanges`, `snapResizeChanges` and `noteChanges`, and apply the result with `new NodeChangeset(changes).applyTo(nodes)`.

## 0.235.1

### Patch Changes

- Updated dependencies [8fa3e87]
  - @pixerate/editor@0.369.0

## 0.235.0

### Minor Changes

- b1533c5: Living grounds (#965): a surface with `life` sows mycelium spores into the lowest paint layer as ground time passes, on paint where it finds some, and grows them through the paint like biopaint, also while the painting is closed. New `mould-linen` surface, `get_ground_life` tool, `life` on `set_surface` and in `advance_ground_time` results, life sliders, and the surface panels' "Let an hour pass" button on living grounds. Ported to Swift.

### Patch Changes

- Updated dependencies [b1533c5]
  - @pixerate/editor@0.368.0

## 0.234.0

### Minor Changes

- 0c53133: Paint surfaces can remember (#965): with `memory`, paint an eraser, a clear or a smudge takes off a pixel layer is remembered and comes back under the paint as ground time passes (`halfLife` ground hours, at the clock's rate), all of it (`show` 1, healing) or a ghost (a palimpsest), and with `whileClosed` also while the painting is closed: saving records the time and opening a canvas catches up. New time surfaces `healing-gesso` and `palimpsest-vellum`, Healing half-life and Remembered surface sliders, a "Let an hour pass" button in the surface panel, and the `get_ground_memory`, `advance_ground_time`, `catch_up_ground_time` and `forget_ground_memory` agent tools.

### Patch Changes

- Updated dependencies [0c53133]
  - @pixerate/editor@0.367.0

## 0.233.6

### Patch Changes

- Updated dependencies [e4e879a]
  - @pixerate/editor@0.366.0

## 0.233.5

### Patch Changes

- Updated dependencies [04133c6]
  - @pixerate/editor@0.365.0

## 0.233.4

### Patch Changes

- Updated dependencies [64b46b3]
- Updated dependencies [c3c1686]
  - @pixerate/editor@0.364.0

## 0.233.3

### Patch Changes

- Updated dependencies [5aaca0d]
  - @pixerate/editor@0.363.0

## 0.233.2

### Patch Changes

- Updated dependencies [a887626]
  - @pixerate/editor@0.362.0

## 0.233.1

### Patch Changes

- Updated dependencies [5b3653a]
  - @pixerate/editor@0.361.0

## 0.233.0

### Minor Changes

- 4c7a879: Surface UI (#966): `SURFACE_SLIDERS` (the paint UI contract's `sliders.surface`) and `surfaceSliders(surface)` give the sliders for what the current surface sets (UV light, ageing, symmetry), and `PaintEditorController.setSurfaceValue(path, value)` changes one of them as one undo step, keeping everything else the surface applied. React and Svelte add `<SurfacePanel>` (the catalog by group and those sliders), shown at the top of `<PaperPanel>`. Swift's `PaintEditorModel` adds `surface`, `setSurface`, `surfaceSliders`, `surfaceValue` and `setSurfaceValue`.

### Patch Changes

- Updated dependencies [4c7a879]
  - @pixerate/editor@0.360.0

## 0.232.2

### Patch Changes

- Updated dependencies [af04131]
  - @pixerate/editor@0.359.0

## 0.232.1

### Patch Changes

- Updated dependencies [7f43af0]
  - @pixerate/editor@0.358.0

## 0.232.0

### Minor Changes

- 24610fc: Add `InlineSticker` atomic inline TipTap node extension (`@pixerate/editor` / `@pixerate/editor/extensions`) with `:shortcode:` text serialization, `insertInlineSticker` command, optional `resolveShortcode` input/paste rules, and framework node-view mounts (`createReactInlineStickerNodeView` in `@pixerate/editor-react` and `createSvelteInlineStickerNodeView` in `@pixerate/editor-svelte`). Agents get `list_inline_stickers`, `insert_inline_sticker` and `remove_inline_sticker` from `createRichTextToolProvider` when the editor has the node, and `createRichTextPreset({ inlineStickers })` installs it. `getInlineStickerNodes` reports the editor's configured `size` for stickers without their own.

### Patch Changes

- Updated dependencies [24610fc]
  - @pixerate/editor@0.357.0

## 0.231.0

### Minor Changes

- 870012f: Removes the deprecated `AgentPresenceLayer` (React and Svelte canvas entries) and the `AgentPresence` type (`@pixerate/editor/agent`) (#521). Nothing rendered them; draw agent cursors with `PresenceLayer` and agent playback (`createAgentPlayback` with `useCanvasPlaybackSurface` / `createCanvasPlaybackSurface`), which plays every canvas tool call.

### Patch Changes

- Updated dependencies [4333911]
- Updated dependencies [5b14c5f]
- Updated dependencies [2f73a81]
- Updated dependencies [439507d]
- Updated dependencies [870012f]
- Updated dependencies [96cb1b4]
- Updated dependencies [faa2139]
- Updated dependencies [a7df07c]
- Updated dependencies [fd3486b]
  - @pixerate/editor@0.356.0

## 0.230.1

### Patch Changes

- e876fce: Use semantic Tailwind design tokens (`foreground`, `muted`, `input`, `primary`, `destructive`) in `StickerLibraryPicker`, `StickerInsertPanel` and the paint editor's sticker picker, so sticker panels follow the host theme. Selected chips now use the theme's `primary` colour instead of indigo, and the tint checkbox uses `accent-primary`.

  `PaintEditor`'s root now carries the `dark` class. Its own chrome is always dark slate, so for apps whose theme switches on `.dark` (as shadcn's does) this makes token-styled panels inside it, and any content you render inside it, use the dark tokens and `dark:` variants. Themes that don't key on `.dark` are unaffected.

## 0.230.0

### Minor Changes

- 0e44d03: Add `isEditorElementActive` in `@pixerate/editor`, so host apps can tell whether the user is typing in an editor or text field without querying `.ProseMirror` themselves. A read-only editor does not count. Add a SvelteKit `beforeNavigate` adapter to `createNavigationGuard`, and an `intercept(url)` for router guards to `useNavigationGuard`. After `confirmLeave()`, both guards let only the confirmed URL through, once, through the new core `createNavigationBypass`. Return the router's promise from `onNavigate` to end that allowance when the navigation settles. Tab closes stay guarded throughout.

### Patch Changes

- Updated dependencies [0e44d03]
- Updated dependencies [cdaf2bc]
  - @pixerate/editor@0.355.0

## 0.229.13

### Patch Changes

- Updated dependencies [1a19f49]
  - @pixerate/editor@0.354.0

## 0.229.12

### Patch Changes

- Updated dependencies [9bc0424]
  - @pixerate/editor@0.353.0

## 0.229.11

### Patch Changes

- Updated dependencies [7856858]
  - @pixerate/editor@0.352.0

## 0.229.10

### Patch Changes

- Updated dependencies [55053ec]
  - @pixerate/editor@0.351.0

## 0.229.9

### Patch Changes

- Updated dependencies [528080c]
  - @pixerate/editor@0.350.0

## 0.229.8

### Patch Changes

- 0eb6898: Accept `@dagrejs/dagre` 3 as a peer dependency (`^1.1.8 || ^3.1.4`). The layouts use only `graphlib.Graph` and `layout`, which both majors provide.
- Updated dependencies [0eb6898]
  - @pixerate/editor@0.349.2

## 0.229.7

### Patch Changes

- Updated dependencies [454bf5d]
  - @pixerate/editor@0.349.1

## 0.229.6

### Patch Changes

- Updated dependencies [4c6568a]
  - @pixerate/editor@0.349.0

## 0.229.5

### Patch Changes

- adea80e: Canvas proposal ghosts now carry the `pixerate-proposal` class in Svelte Flow too. `createCanvasProposals().withGhosts` (and so `createCanvasProposalState().view`) sets both `className` (React Flow) and `class` (Svelte Flow) on ghost nodes and edges, merged with any existing value of each. React behaviour is unchanged.
- Updated dependencies [adea80e]
  - @pixerate/editor@0.348.1

## 0.229.4

### Patch Changes

- Updated dependencies [61b0d8c]
  - @pixerate/editor@0.348.0

## 0.229.3

### Patch Changes

- Updated dependencies [667f162]
  - @pixerate/editor@0.347.0

## 0.229.2

### Patch Changes

- Updated dependencies [c67d654]
  - @pixerate/editor@0.346.1

## 0.229.1

### Patch Changes

- Updated dependencies [32ecd1c]
  - @pixerate/editor@0.346.0

## 0.229.0

### Minor Changes

- ecae5c9: Image editor: Generative Fill. Hosts set a `GenerativeFillProvider` (`generativeFill` option or `setGenerativeFillProvider`); `controller.generativeFill(prompt)` sends the layer composite, the selection as a mask and its bounds to it and puts the result on a new layer limited to the selection, as one undo step. Agents get the `generative_fill` tool, and the Selection panel (`<SelectionOptionsBar>`) shows a prompt field and Generative Fill button when a provider is set.

### Patch Changes

- Updated dependencies [ecae5c9]
  - @pixerate/editor@0.345.0

## 0.228.1

### Patch Changes

- Updated dependencies [fa9257b]
  - @pixerate/editor@0.344.1

## 0.228.0

### Minor Changes

- f9dace2: Move to TipTap v3 (#921). Consumers must upgrade every `@tiptap/*` package to `^3.35.0` together (one ProseMirror copy).

  - **Peer dependencies:** `@tiptap/*` peers are now `^3.35.0`. `@pixerate/editor` imports moved extensions from TipTap's combined packages, so `@tiptap/extensions` (Placeholder, CharacterCount) and `@tiptap/extension-list` (task lists) replace `@tiptap/extension-placeholder`, `-character-count`, `-task-list` and `-task-item`; tables come from `@tiptap/extension-table` alone, and colour from `@tiptap/extension-text-style`. `@tiptap/extension-underline`, `-color`, `-table-row`, `-table-header` and `-table-cell` are no longer peers. The React and Svelte packages no longer list `@tiptap/extension-placeholder`.
  - **Bubble menus:** `BubbleMenu` and `TableBubbleMenu` (React and Svelte) take Floating UI `options` (placement, offset, flip, shift, …) and `appendTo` in place of `tippyOptions`; tippy.js is gone.
  - **Behaviour kept from v2:** the rich-text preset and prompt editor turn off StarterKit v3's trailing paragraph; the preset keeps its own Link (with the `[text](url)` input rule) and takes Underline from StarterKit; the prompt editor has no Link or Underline. React's `useEditor` and `usePromptEditor` keep re-rendering on every transaction (`shouldRerenderOnTransaction: true`; pass `false` to opt out). Internal `setContent` calls pass `emitUpdate` explicitly; in your own code note that v3's `setContent` emits updates by default.
  - `tiptap-markdown` is bundled at 0.9.0 (TipTap v3). `editor.storage.markdown` and `editor.storage.richClipboard` are typed through `@tiptap/core`'s `Storage`.
  - Fixes for v3 copying extension options: `EditorController`'s plain-text mode now reaches `FileImport` through `editor.storage.fileImport.asPlainText`, and the prompt editor's placeholder stays live through a function. New `promptEditorPlaceholder(editor)` reads the placeholder a prompt editor shows. Editors created without an `element` (headless `EditorController`, Svelte `usePromptEditor` before `mount`) keep a detached view as in v2.
  - HTML output: table cells no longer write the default `colspan="1" rowspan="1"`, and inline colours keep the value as written (`#ff0000`) instead of the browser's `rgb()`.

### Patch Changes

- Updated dependencies [f9dace2]
  - @pixerate/editor@0.344.0

## 0.227.0

### Minor Changes

- 948beda: Transform-aware caret scrolling: the caret now stays in view while typing when the editor's scroll container is drawn scaled (a pan/zoom canvas, a SvelteFlow node, a diagram card), where ProseMirror's own scrolling over- or under-shoots by the scale. `TransformAwareScroll` (with `createTransformAwareScrollPlugin`, `scrollCaretIntoView` and `calculateTransformScrollAdjustment`) is in `@pixerate/editor` and on by default in `createRichTextPreset`, so React and Svelte editors get it too; it only acts when the scroll container is scaled and otherwise leaves scrolling to ProseMirror. Turn it off with `transformAwareScroll: false` (a preset option, and a shorthand on Svelte's `initiateEditor` and `EditableTextNodeEditor`).

### Patch Changes

- Updated dependencies [948beda]
  - @pixerate/editor@0.343.0

## 0.226.1

### Patch Changes

- 4f8c1a2: The paint canvas composites only the tiles in view (#515): `PaintCanvasPresenter.render(ctx, visible)` takes the visible part of the canvas (`visibleDocumentRect(view, canvas, viewport, VIEW_MARGIN)`), so a slider drag or a stroke on a large canvas costs what is on screen; tiles out of view are composited when they come into view. React's and Svelte's `PaintCanvas` and Swift's `PaintCanvasView` pass it once the viewport is measured. The raster compositor now patches a tile's dirty part only when that tile was composited in its previous call; a tile left out (out of view) is composited whole, so a change made while it was out of view is never lost.
- Updated dependencies [4f8c1a2]
  - @pixerate/editor@0.342.0

## 0.226.0

### Minor Changes

- 571966f: Strokes on pixel layers stay selectable and editable (#902). A pixel layer keeps the strokes painted on it since its last flattening point (a stroke or change that can't be redrawn exactly: wet, thick, sticker, smudge, blender, pick-up, scraper or antimatter paint, a fill, clear, filter, transform, merge or import) over the pixels under them, so `updateStroke`, `editStrokePoints`, `reorderStroke`, `removeStrokes`, `liveStrokeAt`, the Select stroke tool and `StrokePanel` work on them as on a stroke layer. Edits change the stroke log itself, so replays, high-resolution exports and the other colour scheme show them. New `editableStrokes`, `allEditableStrokes`, `editableStroke` and `isStrokeEditable`; `list_strokes` reports `live` for them and `notEditable` (why) for baked strokes. Documents save each layer's editable strokes (`strokeTails`: the ids and the pixels under them) when they save the stroke log.

### Patch Changes

- Updated dependencies [571966f]
  - @pixerate/editor@0.341.0

## 0.225.6

### Patch Changes

- Updated dependencies [13e3c9b]
  - @pixerate/editor@0.340.2

## 0.225.5

### Patch Changes

- Updated dependencies [db57a7f]
  - @pixerate/editor@0.340.1

## 0.225.4

### Patch Changes

- Updated dependencies [c515484]
- Updated dependencies [1236765]
  - @pixerate/editor@0.340.0

## 0.225.3

### Patch Changes

- Updated dependencies [2fd1ffb]
  - @pixerate/editor@0.339.1

## 0.225.2

### Patch Changes

- d0740b3: Canvas capture surfaces take `layers`: elements drawn outside the flow's viewport (ink, paint), each with its bounds in flow coordinates. `content` frames them with the nodes, and every re-framed region (content, selection, nodes, rect) draws them in this frame, under or over the nodes as on screen. `useCanvasCapture` reads the latest `layers`; `createCanvasCapture` passes them through.
- Updated dependencies [d0740b3]
  - @pixerate/editor@0.339.0

## 0.225.1

### Patch Changes

- Updated dependencies [b00502d]
- Updated dependencies [662e53a]
  - @pixerate/editor@0.338.1

## 0.225.0

### Minor Changes

- 8935455: House style for Markdown text, a text change feed and text proposals (#890).

  - `markdownStyleState(source)` reads the blocks of Markdown source for the document house-style checks, with UTF-16 source offsets and only the prose (never code, math, HTML, tables, front matter, link addresses or syntax). `checkMarkdownStyle` runs them and narrows each certain fix to the words it changes, so emphasis and links keep their syntax; the brand's colour and font checks are reported as skipped. `createMarkdownStyleToolProvider` offers `check_rich_text_style` / `fix_rich_text_style` over a text host (fix is one undo step and refuses on a read-only text). `richTextStyleDomain` is now also exported from `@pixerate/editor/tools`.
  - `createTextChangeFeed` reports what changed in a text (range, removed and inserted text), the selection, who made it (`user` or `agent:<id>`), word and line boundaries, and when a typing burst ends.
  - `createTextProposals` stages replacements an agent suggests, accepted as one undo step by the proposer or dismissed; they follow the text as the person writes and report how each ended. Agent tools: `propose_text_edit`, `list_text_proposals`, `accept_text_proposal`, `reject_text_proposal` (`createTextProposalToolProvider`).
  - React: `useTextProposals`, `useTextChangeFeed`. Svelte: `createTextProposalState`, `createTextChangeWatcher`.
  - `richTextBlockPos` takes an `end` flag so a range's end never takes in what lies between two segments.
  - `@pixerate/conformance` has a new `markdown-style` domain for the Swift port.

### Patch Changes

- Updated dependencies [8935455]
  - @pixerate/editor@0.338.0

## 0.224.27

### Patch Changes

- Updated dependencies [f89855f]
  - @pixerate/editor@0.337.5

## 0.224.26

### Patch Changes

- Updated dependencies [8cbf861]
  - @pixerate/editor@0.337.4

## 0.224.25

### Patch Changes

- Updated dependencies [85a243c]
  - @pixerate/editor@0.337.3

## 0.224.24

### Patch Changes

- Updated dependencies [9a95964]
  - @pixerate/editor@0.337.2

## 0.224.23

### Patch Changes

- Updated dependencies [c4e7c21]
  - @pixerate/editor@0.337.1

## 0.224.22

### Patch Changes

- Updated dependencies [95b008c]
  - @pixerate/editor@0.337.0

## 0.224.21

### Patch Changes

- 8b347ba: Fix `FloatingHorizontalScrollbar` cancelling smooth scrolls on its target. The bar mirrored the target's position into itself, but its guard flag cleared in `requestAnimationFrame` before the bar's own scroll event arrived. That late event then wrote the stale position back onto the target, which stopped a smooth `scrollTo` after its first frame. The bar now ignores scroll events that only echo the position it mirrored.

## 0.224.20

### Patch Changes

- Updated dependencies [6f5f67b]
  - @pixerate/editor@0.336.0

## 0.224.19

### Patch Changes

- Updated dependencies [0d8233e]
  - @pixerate/editor@0.335.1

## 0.224.18

### Patch Changes

- Updated dependencies [c29a613]
  - @pixerate/editor@0.335.0

## 0.224.17

### Patch Changes

- Updated dependencies [518a2b1]
  - @pixerate/editor@0.334.1

## 0.224.16

### Patch Changes

- Updated dependencies [23c5e5a]
  - @pixerate/editor@0.334.0

## 0.224.15

### Patch Changes

- Updated dependencies [8445ba8]
  - @pixerate/editor@0.333.0

## 0.224.14

### Patch Changes

- Updated dependencies [ca52899]
- Updated dependencies [4beaf1c]
  - @pixerate/editor@0.332.0

## 0.224.13

### Patch Changes

- Updated dependencies [3205122]
  - @pixerate/editor@0.331.1

## 0.224.12

### Patch Changes

- Updated dependencies [6c8cb5d]
  - @pixerate/editor@0.331.0

## 0.224.11

### Patch Changes

- 2f668f9: Agents' edits to text can be drawn with a text treatment from the effects provider (#887).

  - Effects contract (`/effects`): a `text-treatment` kind and use. A provider with `capabilities.supportsTextTreatments` implements `textTreatmentPlan(id, { stage, time, target, reduceMotion? }, values?)`, which returns a layer plan for one stage of an edit (`caret`, `checking`, `selecting`, `typing`, `landed`) over the host's line rectangles. `defaultTextTreatment` names the one editors use until one is chosen. Also new: `checkTextTreatmentRequest`, `textTreatmentPlanProblems`, `planTextTreatment`, and conformance checks in `checkEffectProvider`. `createFakeEffectProvider({ textTreatments: true })` adds `fake.soft` and `fake.underline`.
  - `builtInTextTreatmentPlan` is the built-in treatment: the editors' current look, plus a soft sweep while checking. Hosts draw it when there is no provider.
  - `planAgentTyping` takes `edit.check` and `checkMs` (default 480): a `check` step before the selection, which a treatment draws as its checking sweep. `typeAgentText` takes `check` too.
  - Rich text: `setAgentTextTreatments(editor, { provider, treatment?, reduceMotion? })` draws each agent's stages in an overlay behind and above the text. Each agent can choose its own treatment (`AgentCaretInput.treatment`, the rich-text tools' `presence.treatment`) and is drawn in its own colour. Reduce Motion is followed. Without a provider that has treatments, carets are decorations as before. `AgentCaret` now has its `stage`.
  - React and Svelte: effect thumbnails label text treatments.
  - `@pixerate/conformance`: the `agent-text` domain gains `treatment-plans.json` (the built-in treatment's plans) and plans with a check step.
  - Swift (`PixerateCore`):
    - `AgentTypingStep.check`, `AgentTextEdit.check` and `AgentTypingOptions.checkMs`.
    - `AgentCaretStore` keeps each caret's stage, the range it checks or has typed, and when its stage began and its changes landed.
    - `AgentTextDirector` takes a `treatment` and records each stage.
    - `TextTreatmentPlan` and its types, `TextTreatmentProvider`, `BuiltInTextTreatment` (matches every plan in the contract), and `AgentTextTreatments.plans`, which turns the carets into plans for a `TextTreatmentRenderer`.

- Updated dependencies [2f668f9]
  - @pixerate/editor@0.330.0

## 0.224.10

### Patch Changes

- Updated dependencies [c0ecb5a]
  - @pixerate/editor@0.329.0

## 0.224.9

### Patch Changes

- Updated dependencies [62015f6]
  - @pixerate/editor@0.328.0

## 0.224.8

### Patch Changes

- Updated dependencies [67c1713]
- Updated dependencies [3127d96]
- Updated dependencies [39fce31]
- Updated dependencies [4190f16]
  - @pixerate/editor@0.327.0

## 0.224.7

### Patch Changes

- Updated dependencies [228e72e]
  - @pixerate/editor@0.326.0

## 0.224.6

### Patch Changes

- Updated dependencies [410498a]
  - @pixerate/editor@0.325.0

## 0.224.5

### Patch Changes

- Updated dependencies [5a88253]
  - @pixerate/editor@0.324.0

## 0.224.4

### Patch Changes

- Updated dependencies [e59c853]
  - @pixerate/editor@0.323.2

## 0.224.3

### Patch Changes

- Updated dependencies [67a5230]
  - @pixerate/editor@0.323.1

## 0.224.2

### Patch Changes

- Updated dependencies [c5be0fa]
  - @pixerate/editor@0.323.0

## 0.224.1

### Patch Changes

- Updated dependencies [b0d19ba]
  - @pixerate/editor@0.322.0

## 0.224.0

### Minor Changes

- d7f544c: Data-visual motion and interaction (closes #812).

  - **Draw-on in pieces** (`/animation`): `drawPieces(pieces, { total, at, span, ease })` plans one visual line drawn as several paths (a thin lead-in then a thick span, a strand's back and front runs). Each piece is `{ from, to }` along a shared length; `drawAt(p)` gives every piece's visible length, `stroke-dasharray` and whether it shows, so the pieces draw on as one continuous stroke. Frame-pure: `p = 1` is exactly the line at rest. Any animation easing (springs stay inside the line) or a function. `windows` says where each piece starts and ends in the progress, and `drawPiecesToFlair` turns the plan into Flair draw-ons.
  - **Linked focus** (`/tools`): `createLinkFocus({ marks, links, order, labels, dim })` is a headless model. Each mark has keys (`[item]`, `[tag]`, `[item, tag]`); focusing a key lights the marks whose keys are all the key or linked to it (many-to-many), and dims the rest. Arrow keys walk the keys like a chart, Home / End jump, Escape clears, and `describe()` gives a screen-reader sentence. `linkFocusLit` is the pure version.
  - React `useLinkFocus` and Svelte `linkFocusOf`: hover, focus-within and Escape bindings with per-mark opacity and a live description.
  - Page kit 1.1.0: `drawPieces`, `linkFocus` and `linkFocusLit` in `window.pixerateKit`, with guide rows.
  - Swift: `DrawPieces`, `drawPiecesToFlair`, `LinkFocusModel` and `linkFocusLit` in PixerateCore, checked against fixtures recorded from the TypeScript.
  - Demo: a Linked focus view on the Page kit tab (projects and skills, hover and arrow keys, draw-on).

### Patch Changes

- Updated dependencies [d7f544c]
  - @pixerate/editor@0.321.0

## 0.223.12

### Patch Changes

- Updated dependencies [9b3b124]
- Updated dependencies [be1ee7f]
  - @pixerate/editor@0.320.2

## 0.223.11

### Patch Changes

- Updated dependencies [9aaa243]
  - @pixerate/editor@0.320.1

## 0.223.10

### Patch Changes

- Updated dependencies [237caec]
  - @pixerate/editor@0.320.0

## 0.223.9

### Patch Changes

- Updated dependencies [3d4f019]
  - @pixerate/editor@0.319.0

## 0.223.8

### Patch Changes

- Updated dependencies [518f091]
  - @pixerate/editor@0.318.8

## 0.223.7

### Patch Changes

- Updated dependencies [9209cc8]
  - @pixerate/editor@0.318.7

## 0.223.6

### Patch Changes

- Updated dependencies [f1b7882]
  - @pixerate/editor@0.318.6

## 0.223.5

### Patch Changes

- Updated dependencies [992264e]
  - @pixerate/editor@0.318.5

## 0.223.4

### Patch Changes

- Updated dependencies [d4d7c16]
  - @pixerate/editor@0.318.4

## 0.223.3

### Patch Changes

- Updated dependencies [f417bf9]
  - @pixerate/editor@0.318.3

## 0.223.2

### Patch Changes

- Updated dependencies [f508669]
  - @pixerate/editor@0.318.2

## 0.223.1

### Patch Changes

- Updated dependencies [2912c39]
  - @pixerate/editor@0.318.1

## 0.223.0

### Minor Changes

- 497133b: Smart object UI in React and Svelte, in parity. A new `<SmartObjectPanel>` shows the active smart object's contents (name, size, linked instances) with Edit Contents, Replace Contents… (an image or a PSD), Export Contents, New via Copy and Rasterize; its smart filter stack (add Develop or Blur, the stack switch, each filter's eye, order, remove, and blend mode, opacity and settings when expanded, a slider drag being one undo step); and the filter mask (add, from selection, enable, link, paint, remove). `<LayersPanel>` shows it for smart objects (`smartObjects` prop, default true), badges smart object thumbnails (linked instances marked; double-click to Edit Contents), lists the smart filters under the row with their eyes and the filter mask thumbnail, enables Fill for smart objects, and shows a bar with Save & Close / Discard while contents are open. The layer menu gains Convert to Smart Object, Edit Contents, New Smart Object via Copy and Add Smart Filter Mask. Core adds the shared view model (`smartObjectPanel`, `smartObjectBadge`, `smartFilterControls`, `SMART_FILTER_MENU`), the file helpers `replaceSmartObjectContentsFromFile` and `downloadSmartObjectContents`, and `getLayerThumbnail({ filterMask: true })`. The `set_active_layer` agent tool now takes `target: "filter-mask"` (the panel's Paint button), refused with a reason when the layer has no smart filter mask, and `list_layers` documents the smart object fields it already returned.

### Patch Changes

- Updated dependencies [497133b]
  - @pixerate/editor@0.318.0

## 0.222.1

### Patch Changes

- Updated dependencies [dcfa8fc]
  - @pixerate/editor@0.317.1

## 0.222.0

### Minor Changes

- a651e98: Mermaid family pictures can be edited by dragging, as in Ursula: Gantt bars to new dates or rows (a selected bar's grip resizes it, its knob onto another task adds a dependency), journey faces to a new score, quadrant points, participants, journey tasks, timeline periods and sequence messages to reorder, mindmap topics onto a new parent, a gitGraph branch tip onto another to merge, and C4 / architecture nodes anywhere, into or out of groups. `withDiagramDragHandles`, `planDiagramDrag` and `previewDiagramDrag` (core) do the work; `<MermaidFamilyScene onDragEnd>` with `useMermaidDiagram().drop` / `createMermaidDiagram().drop` wire it up. Agents get `reorder_diagram_node` (and `planDiagramReorder`) and `set_diagram_node_parent`.

### Patch Changes

- Updated dependencies [a651e98]
  - @pixerate/editor@0.317.0

## 0.221.0

### Minor Changes

- eda3c4b: Light / dark (dual-colour) strokes on pixel layers, wet paint included, now follow the viewer's colour scheme (#720 part 2). The view replays the stroke log with each pair in the scheme's side into a view-only editor, so wet paint mixes the dark sides as the simulation mixed the light ones. It builds lazily in the background (the layer shows its own pixels until then), follows new strokes, events and live strokes without a full replay, and rolls back to checkpoints on undo and redo. A layer holding pixels the stroke log doesn't have (merged, moved, transformed or imported pixels) keeps its colours: `PaintDocumentState.unlogged` records why, saved with documents that hold dual-colour strokes. `setColorScheme` stays view-only: the document, history and saved file never change. New `colorSchemeView()`, `colorSchemeViewReady()`, `PaintEditorState.colorSchemeView`, the `get_color_scheme_view` agent tool and kept / updating marks in the React and Svelte layers panels. Replays push a wet stroke's points applied at one clock together (same pixels, faster).

### Patch Changes

- Updated dependencies [eda3c4b]
  - @pixerate/editor@0.316.0

## 0.220.5

### Patch Changes

- Updated dependencies [84bbd38]
  - @pixerate/editor@0.315.0

## 0.220.4

### Patch Changes

- Updated dependencies [ea99a83]
  - @pixerate/editor@0.314.0

## 0.220.3

### Patch Changes

- Updated dependencies [1fd7b26]
- Updated dependencies [1fd7b26]
  - @pixerate/editor@0.313.2

## 0.220.2

### Patch Changes

- Updated dependencies [ade8ec3]
  - @pixerate/editor@0.313.1

## 0.220.1

### Patch Changes

- Updated dependencies [9c1ed71]
  - @pixerate/editor@0.313.0

## 0.220.0

### Minor Changes

- a23396a: An isometric perspective grid for the vector editor (closes #799).

  - `VectorPerspective.isometric: { angle }` (1–89°, 30 is true isometric) with no vanishing points: planes floor, left and right, mapped in parallel (affine maps), so art keeps its size anywhere on a plane and grid lines never clip at a horizon. Drawing on a plane, laying art onto it and the grid lines work as for the other grids.
  - `vector.setPerspective` takes `isometric` (vanishing points are no longer required), and refuses vanishing points with it; `vectorIsometricPerspectivePreset(width, height, angle?)` starts one for a page.
  - React and Svelte `VectorPerspectivePanel` have an Iso preset next to 1-pt, 2-pt and 3-pt.
  - Swift: the same grid, sanitizing, plane maps and preset, with the isometric scenario extended.

### Patch Changes

- Updated dependencies [a23396a]
  - @pixerate/editor@0.312.0

## 0.219.9

### Patch Changes

- Updated dependencies [ddc9833]
  - @pixerate/editor@0.311.0

## 0.219.8

### Patch Changes

- Updated dependencies [d278a50]
  - @pixerate/editor@0.310.0

## 0.219.7

### Patch Changes

- Updated dependencies [f7d5072]
  - @pixerate/editor@0.309.0

## 0.219.6

### Patch Changes

- Updated dependencies [6055c5e]
  - @pixerate/editor@0.308.0

## 0.219.5

### Patch Changes

- Updated dependencies [edfaf6f]
  - @pixerate/editor@0.307.0

## 0.219.4

### Patch Changes

- Updated dependencies [471ff06]
  - @pixerate/editor@0.306.0

## 0.219.3

### Patch Changes

- Updated dependencies [5ba8418]
  - @pixerate/editor@0.305.0

## 0.219.2

### Patch Changes

- Updated dependencies [97a4735]
- Updated dependencies [97a4735]
- Updated dependencies [97a4735]
- Updated dependencies [97a4735]
- Updated dependencies [97a4735]
- Updated dependencies [97a4735]
  - @pixerate/editor@0.304.0

## 0.219.1

### Patch Changes

- Updated dependencies [97245c4]
  - @pixerate/editor@0.303.0

## 0.219.0

### Minor Changes

- f06932c: House style for documents (#778): a `rich-text` style domain (`richTextStyleDomain`, from `@pixerate/editor`).

  - `rich-text.json` sets heading case (`sentence`, `title`, `upper`, keeping acronyms, words with digits and `properNouns`), the deepest heading level, list item endings, curly or straight quotes, terms to avoid (with replacements), the thousands separator and the date format. Checks: `heading-case`, `heading-levels`, `list-punctuation`, `quotes`, `terms`, `number-format`, `date-format`, plus the shared `palette-only`, `min-contrast` and `fonts-allowed` on the document's text colours and fonts. A brand gives documents its fonts and palette.
  - `richTextStyleState(doc)` reads a ProseMirror document into blocks and styled runs with positions; findings target `{ from, to }` ranges for `replace_range`, with the `replacement` when the fix is certain.
  - Agent tools: `check_rich_text_style`, and `fix_rich_text_style`, which applies every certain fix as one undo step (hidden on a read-only document). `createRichTextStyleToolProvider`.
  - React and Svelte: `useRichTextStyleFindings(styles, editor, scope?)`; `useStyleFindings` takes an optional `scope`.

### Patch Changes

- Updated dependencies [f06932c]
  - @pixerate/editor@0.302.0

## 0.218.0

### Minor Changes

- dfd74a5: House style in the editors (#776).

  - `styleSwatches(style)` lists the colours (profile palette, brand palette, brand roles) and fonts a house style offers, in picker order; `get_style` returns them as `swatches`, so agents pick from the same set as people.
  - `StyleDomain.defaults` and `styleDefaults(domain, style)` give new work its starting patch; charts use `chartStylePatch`. New agent tool `apply_chart_style` applies it as one undo step (refused on a read-only chart, `readOnly` option).
  - `STYLE_AGENT_INSTRUCTIONS`: domain-neutral prompt text for hosts while a house style is active.
  - React and Svelte: `useStyleSwatches(styles, domain, scope?)`, and `ChartEditor` / `ChartInspector` take `swatches` shown beside each series colour.
  - Swift: `apply_chart_style` in `createChartStyleToolProvider` (hidden on a read-only chart, `ChartStyleToolProviderOptions.readOnly`), with the `style-apply` scenario.

### Patch Changes

- Updated dependencies [dfd74a5]
  - @pixerate/editor@0.301.0

## 0.217.1

### Patch Changes

- Updated dependencies [52bbc40]
  - @pixerate/editor@0.300.0

## 0.217.0

### Minor Changes

- 6217143: House style: one-of-a-kind groups and scoped skills (#773).

  - A style skill can join a group (`group: look` in frontmatter, or `group` in store state). Of the switched-on skills in a group only the first applies. `resolver.choose(name, { layer, scope })` switches one on and its rivals off in one write to the most specific writable layer (`StyleStore.setState`), and refuses, writing nothing, for an ungrouped skill, a read-only layer or a rival a required layer keeps on. `resolver.chosen(group)` and `resolver.choices()` read the choice; `StyleSkillInfo` gains `group`, `scope` and `chosen`.
  - A skill's state can carry `scope: string[]`; scoped skills apply only when `resolve` / `check` / `list` are asked for one of their scopes. The style and check tool providers take a host-set `scope` option.
  - Agent tools `list_style_choices` and `choose_style`.
  - React and Svelte: `useStyleChoices(styles, scope?)` for pickers.

### Patch Changes

- Updated dependencies [6217143]
  - @pixerate/editor@0.299.0

## 0.216.8

### Patch Changes

- Updated dependencies [f6fe15f]
  - @pixerate/editor@0.298.0

## 0.216.7

### Patch Changes

- Updated dependencies [27412b9]
- Updated dependencies [27412b9]
  - @pixerate/editor@0.297.0

## 0.216.6

### Patch Changes

- Updated dependencies [979e41f]
  - @pixerate/editor@0.296.2

## 0.216.5

### Patch Changes

- Updated dependencies [6be3243]
  - @pixerate/editor@0.296.1

## 0.216.4

### Patch Changes

- Updated dependencies [0508c20]
- Updated dependencies [d83f2c3]
  - @pixerate/editor@0.296.0

## 0.216.3

### Patch Changes

- Updated dependencies [43300da]
  - @pixerate/editor@0.295.0

## 0.216.2

### Patch Changes

- Updated dependencies [434fb80]
  - @pixerate/editor@0.294.1

## 0.216.1

### Patch Changes

- e9a5463: Stroke layers take erasers and light paint (#720, part 1). An eraser stroke is recorded with the layer's other strokes and redrawn with them, so editing, moving or removing the strokes under it (or the eraser itself) redraws exactly, and a partly erased dual-colour pen or highlighter stroke follows the colour scheme with only what is left. Light (the highlighter's glow, neon and other `light.amount` brushes) is redrawn with the strokes through each stroke's grey light twin, so it moves, dims and disappears with them; a stroke layer's spill takes the colours the scheme shows. Region redraws are no longer clipped to the canvas, so paint and light a stroke laid past the canvas edge go when the stroke does. Wet paint is still refused on stroke layers. `evolutionStrokeRefusal` refuses breeding eraser strokes (the evolution panels use it). The Swift paint editor does the same.
- Updated dependencies [e9a5463]
  - @pixerate/editor@0.294.0

## 0.216.0

### Minor Changes

- dc0ba39: Specialty brushes are separated from standard media, with guided setup (#729).

  - `@pixerate/editor/brushes`: `BRUSH_SPECIALTIES`, `brushSpecialties` and `isSpecialtyBrush` name the specialty paint a brush lays (ferrofluid, UV-fluorescent and thermochromic ink, thin-film iridescence, ghost, mutation and live patterns). `brushLibraryGroups` files those brushes in a `specialty` group by kind (their `medium` is unchanged). `brushEditorSections` keeps the Light section to glowing light paint (its secondary controls only once the brush lays light), takes live patterns out of Behaviour, and adds an opt-in `specialty` section: a toggle per kind the host paints (`fluorescence.enabled`, `thermochromic.enabled`, `iridescence`, `ferro.enabled`, `ghost.enabled`, `mutation.enabled`, the `livePatterns.pattern` choice with `none`), its settings once it is on, and a `hint` saying how to use it. `setBrushEditorValue` handles those paths.
  - `@pixerate/editor/paint-editor`: `brushSpecialtyGuides(state)` gives, per specialty of the active brush, how to use it, whether the canvas is ready (UV blacklight, heat against the ink's threshold, magnets, view tilt, a mutation agent, wet time) and quick actions, each naming the agent tool and arguments that do it; `runBrushSpecialtyAction`, `paintBrushSpecialties`, `specialtyInPlay` and `warmCanvasHeat` go with it. New agent tool `get_specialty_guides`. Agent playback opens the new Specialty panel for the UV, heat, magnet and view tilt tools. The paint `ui.json` contract lists `specialties`.
  - React and Svelte: `SpecialtyGuideCard` at the top of `BrushPanel` (with `onOpenSpecialtyPanel` / `onopenspecialtypanel`), a new `SpecialtyPanel` and a Specialty tab in `PaintEditor` (marked while specialty paint is in play) holding the UV blacklight and heat, magnets (`FerroPanel`) and the view tilt, which leave `PaperPanel`. `BrushEditor` shows control hints; `BrushLibraryBrowser` lists specialty brushes by kind.
  - Swift: `get_specialty_guides`, `brushSpecialtyGuides`, `runBrushSpecialtyAction`, `PaintSpecialtyGuideCard` in `PaintBrushPanel`, `PaintSpecialtyPanel` as a Specialty tab, `PaintViewTiltPanel`, and a Specialty group in the brush picker.

### Patch Changes

- Updated dependencies [dc0ba39]
  - @pixerate/editor@0.293.0

## 0.215.1

### Patch Changes

- Updated dependencies [2b21111]
  - @pixerate/editor@0.292.0

## 0.215.0

### Minor Changes

- 76d5b33: Effect paint hints (#757). An effect summary can carry a `paint` hint (`map` path, stroke or canvas, up to two `colors` controls, `values`, `live`, `repeat`, `size`), and a provider can declare `capabilities.paintHints` to say only hinted effects suit paint. With it, the paint editor's paint browser (React and Svelte `PaintEffectsPanel`, Swift `PaintProviderEffectsPanel`), `search_effects` with the new `place: "paint"` and `set_effect_paint` offer only hinted effects; `set_effect_paint` refuses the rest and points to an effect layer or fill. Effect layers, fills and the paper are unchanged, and providers without the capability behave as before. Picking a hinted effect starts from its hint: its map and repeat, its values, the paint and secondary colours in its colour controls, and live; explicit arguments win. `checkEffectProvider` checks hints against the controls. Authored effects keep a hint in their document (`EffectAuthoringDocument.paint`, new tool `effect_authoring_set_paint_hint`), and the pixel expression templates carry one. `EffectsBrowser` (React and Svelte) takes a `filter`. `createFakeEffectProvider({ paintHints: true })` / `FakeEffectProvider(paintHints: true)` hint `fake.gradient` and `fake.trail`.

### Patch Changes

- Updated dependencies [76d5b33]
  - @pixerate/editor@0.291.0

## 0.214.1

### Patch Changes

- Updated dependencies [d963d8f]
  - @pixerate/editor@0.290.0

## 0.214.0

### Minor Changes

- 6d8a75a: Effects written at run time can now be used as paint (#750). **Pixel expressions** are a bounded per-pixel language (no loops, no memory or API access, a cost cap) that this package evaluates itself, so agents can write effects even where generated code may not run. `createPixelEffectProvider` has templates that open with source editing, and the generic authoring session now edits source through an optional backend. The paint editor keeps authored effects in the painting with their source (`authored.<name>` ids). They work as effect paint, paper, effect layers, fills and light, and replay anywhere. New tools: `open_effect_authoring`, `save_authored_effect`, `list_authored_effects`, `remove_authored_effect` and `close_effect_authoring`. New options: an `authoredEffects` policy (`off` / `replay` (default) / `author`), `rawShaders` and `authoredEffectLimits`. The React and Svelte paint effects panels list authored effects. Swift ports the language (CPU, and Metal through generated MSL), the authoring contract and session, the tools and authored effects in paint documents.

### Patch Changes

- Updated dependencies [6d8a75a]
  - @pixerate/editor@0.289.0

## 0.213.7

### Patch Changes

- Updated dependencies [aa73f87]
  - @pixerate/editor@0.288.0

## 0.213.6

### Patch Changes

- Updated dependencies [b729314]
  - @pixerate/editor@0.287.0

## 0.213.5

### Patch Changes

- Updated dependencies [9dc6ae9]
  - @pixerate/editor@0.286.2

## 0.213.4

### Patch Changes

- 9d81db4: Paint editor fixes:

  - Replayed strokes keep their own brush id: `list_strokes` reported a replayed antimatter stroke (or any replay while another brush was active) with the active brush's id (`pencil-6b`) next to the stroke brush's name. Fixed in TS and Swift.
  - Swift brush normalization drops `iridescence` from `marks.kind: "antimatter"` brushes as TS does, with the same messages.
  - Biopaint catches up on growth while closed whenever the document is replaced, not only when the canvas mounts: new `controller.onDocumentReplaced(listener)` (fired by `loadJSON`, `loadJSONAsync` and `newCanvas`) and `startCultureCatchUp(controller)`, used by the React and Svelte `PaintCanvas`; Swift adds `onDocumentReplaced` and `PaintEditorModel` catches up on it.
  - The `time-machine` conformance scenario paints with real presets, so ageing, X-ray and the scraper now run over real paint. That exposed a Swift scraper rounding difference (half-to-even instead of `Math.round`'s half-up on alpha and impasto height), now fixed.

- Updated dependencies [9d81db4]
  - @pixerate/editor@0.286.1

## 0.213.3

### Patch Changes

- Updated dependencies [cd109b1]
- Updated dependencies [cd109b1]
  - @pixerate/editor@0.286.0

## 0.213.2

### Patch Changes

- Updated dependencies [a1c15e8]
  - @pixerate/editor@0.285.2

## 0.213.1

### Patch Changes

- Updated dependencies [6352bfa]
  - @pixerate/editor@0.285.1

## 0.213.0

### Minor Changes

- d2098bd: feat(paint): add biopaint mycelial ink (`culture` brush facet, `mycelial-ink`, `rot`, and `foxfire` presets, deterministic integer colony simulation, `get_cultures`, `grow_cultures`, `remove_cultures`, and `set_culture_options` tools, high-res replay events, and React, Svelte, and Swift `CulturePanel` / `PaintCulturePanel` controls) (#684)

### Patch Changes

- Updated dependencies [d2098bd]
  - @pixerate/editor@0.285.0

## 0.212.0

### Minor Changes

- 88a0172: feat(paint): add vortex paint brush engine (`marks.kind: 'vortex'`), Euclidean distance + Lamb-Oseen displacement field (`paint/displacement.ts`), wet fluid swirl (`WetWorld.swirl`), and `vortex` / `ink-vortex` / `whirlpool` / `wet-vortex` presets (#683)

### Patch Changes

- Updated dependencies [88a0172]
  - @pixerate/editor@0.284.0

## 0.211.0

### Minor Changes

- fed3058: feat(paint): add painting time machine with non-destructive ageing preview, X-ray radiograph view, and multi-layer paint scraper brush (`set_age`, `get_age`, `bake_age`, `render_xray`, `set_xray_view`, `paint-scraper`)

### Patch Changes

- Updated dependencies [fed3058]
  - @pixerate/editor@0.283.0

## 0.210.0

### Minor Changes

- c45467b: feat(paint): add antimatter paint engine (`marks.kind: 'antimatter'`) with multi-layer fuel sensing, noise-edged radial blast fields, RGB and OKLab colour inversion, alpha annihilation, scorch rings, relief craters, ballistic sparks, view-only blast expansion animation, and presets (`antimatter`, `antimatter-flare`, `antimatter-charge`) (#682)

### Patch Changes

- Updated dependencies [c45467b]
  - @pixerate/editor@0.282.0

## 0.209.0

### Minor Changes

- 385d9bf: Animated canvas edges: travelling dots, marching dashes, beams and pulses. An edge's animation lives in `edge.data.animation` (kind, speed in canvas units per second or a duration, direction, colour, size, count, length, gap, glow, track opacity, paused), so it saves, copies and undoes with the edge. Core adds `getCanvasEdgePath` (the same paths xyflow draws), `measureSvgPath`, `getCanvasEdgeAnimationRender` (framework-neutral SVG + SMIL), `sampleCanvasEdgeAnimation` (a frame at any time, without a browser) and the agent tools `list_edge_animations`, `set_edge_animation` and `clear_edge_animation` (`createCanvasEdgeAnimationToolProvider`, one undo step per call). React and Svelte add `<AnimatedEdge>` (register it as a React Flow / Svelte Flow edge type; `data.pathType` picks the path) and `<EdgeAnimation>` for your own edges. Both hold the first frame when the user prefers reduced motion.

### Patch Changes

- Updated dependencies [385d9bf]
  - @pixerate/editor@0.281.0

## 0.208.2

### Patch Changes

- Updated dependencies [2980b3e]
  - @pixerate/editor@0.280.0

## 0.208.1

### Patch Changes

- d7eda00: Serialize WebGPU wet-paint tile shading and await in-flight lead-frame display shading before starting post-batch shading so the `"wet shaded read"` readback buffer is never submitted while mapped.
- Updated dependencies [d7eda00]
  - @pixerate/editor@0.279.1

## 0.208.0

### Minor Changes

- 6087c67: Add `sanitizeCanvasDocument`, `applyGraphDifferences`, and companion `extras` support to `createCanvasEditorDocument`, and reactive remote persistence controllers (`createEditorRemoteSync`, Svelte `createEditorSync` and React `useEditorSync`). `save` receives the diff from the last saved snapshot and the `baseVersion` it builds on; returning `{ conflict: true }` from a compare-and-set write calls `onConflict` to merge and save again (or reports an `EditorRemoteConflictError`).

  Autosave takes a `baseVersion` (`createAutosaveController`, `createEditorAutosave`, Svelte `createAutosave` / `createEditorAutosave`, React `useAutosave` / `useEditorAutosave`): it is stored in each snapshot's meta, and the recovery check retires snapshots made on an older server version instead of offering them. `createEditorAutosave` adds `recoverIfNewer`.

### Patch Changes

- Updated dependencies [6087c67]
  - @pixerate/editor@0.279.0

## 0.207.1

### Patch Changes

- Updated dependencies [ebf2341]
  - @pixerate/editor@0.278.0

## 0.207.0

### Minor Changes

- 00a53de: Add ferrofluid paint and magnets (`ferro` brush facet with `amount`, `wavelength` and `threshold`, built-in presets `ferrofluid` and `ferro-ink`, per-layer liquid ferrofluid channel `doc.ferro[layerId]`, document magnets `doc.magnets`, analytical dipole magnetic field and tilted hexagonal Rosensweig relief spikes shaded by `LitCache` / `lightTile`, deterministic advection of liquid ferrofluid toward added or moved magnets, `cure_ferrofluid` to bake active spikes into permanent impasto relief, agent tools `add_magnet`, `update_magnet`, `remove_magnets`, `list_magnets`, `get_ferrofluid` and `cure_ferrofluid`, React/Svelte/Swift `<FerroPanel>` / `PaintFerroPanel` and canvas magnet overlays).

### Patch Changes

- Updated dependencies [00a53de]
  - @pixerate/editor@0.277.0

## 0.206.0

### Minor Changes

- 25834f2: Add reaction-diffusion live patterns (`livePatterns`) that grow inside wet paint and freeze when the paint dries (#644):

  - Add the `livePatterns` brush facet (`pattern`: `'spots' | 'stripes' | 'coral' | 'maze' | 'worms'`, `feed`, `kill`, `scale`, `contrast`, `secondColor`, `relief`) and built-in brush presets `turing-wash` and `coral-ink`.
  - Add a per-wet-layer half-resolution Gray-Scott field (`U, V`) in `packages/core/src/paint/live-patterns.ts` (outside the wet kernel) that steps during `advance_wet_paint` only where the wet world still holds water (`rho + sw > DRY_EPS`), shades wet and dried tiles (`secondColor` blend or pigment contrast), and optionally writes impasto height (`relief > 0`) into `doc.thick[layerId]`.
  - Add agent tools `get_live_patterns`, `set_live_patterns`, and `seed_live_patterns`, wet undo snapshots, document serialization/replay support, React/Svelte/Swift `WetPanel` controls, agent skill references, conformance scenario `live-patterns`, and the full Swift port in `PixeratePaint` and `PixeratePaintUI`.

### Patch Changes

- Updated dependencies [25834f2]
  - @pixerate/editor@0.276.0

## 0.205.1

### Patch Changes

- Updated dependencies [13ef0ed]
  - @pixerate/editor@0.275.1

## 0.205.0

### Minor Changes

- 7b7c216: Add mutation paint (`mutation` facet with `settle`, `patience` and `fade`; presets `mutation-wash` and `mutation-ink`): wet or dry paint strokes that settle into a pending mutation request (`onMutationRequest`, React `useMutationRequests`, Svelte `createMutationRequestStore`), sink away when claimed by an agent via `read_mutation` (releasing held wet ghost fade or fading a temporary dry layer), and are answered by the agent's presence cursor via `answer_mutation` (or kept as ordinary paint on `decline_mutation` or timeout). Includes `createMutationTools` (`list_mutations`, `read_mutation`, `answer_mutation`, `decline_mutation`), the `pixerate-paint-mutation` workflow skill with evals, Settle / Patience / Fade brush panel controls and agent connection status in React, Svelte and Swift, and full Swift parity.
- 59d0cd4: Add structural colour thin-film iridescence brush facet (`iridescence`), `ThickChannels.film` surface channel, built-in iridescent brush presets (`scarab-lacquer`, `soap-film`, `pearl-glaze`), view tilt shading (`set_view_tilt` / `get_view_tilt`), and opt-in `deviceTilt` gyroscope/orientation tracking across TypeScript core, React, Svelte, and Swift.
- 7809354: Add UV-fluorescent and thermochromic smart inks to the paint editor (`fluorescence` and `thermochromic` brush facets, `uv-marker` and `thermo-ink` presets, virtual UV blacklight view/document settings, coarse canvas heat field with diffusion, Newtonian cooling, and wet-paint drying, plus `set_uv_light`, `get_uv_light`, `paint_heat`, `advance_heat`, `clear_heat`, and `get_heat` agent tools and UI controls across React, Svelte, and Swift).

### Patch Changes

- Updated dependencies [7b7c216]
- Updated dependencies [59d0cd4]
- Updated dependencies [7809354]
  - @pixerate/editor@0.275.0

## 0.204.0

### Minor Changes

- 0a20011: feat(paint): Evolutionary strokes: breed and mutate stroke variants (`RecordedStroke` genomes) as pending paint proposals with smoothed point jitter, OKLCH colour drift, brush facet drift, seed reroll, crossover, agent tools (`breed_strokes`, `breed_proposal`, `get_proposal_genome`), React/Svelte `EvolutionPanel` UI, contact-sheet export, and Swift parity.

### Patch Changes

- Updated dependencies [0a20011]
  - @pixerate/editor@0.274.0

## 0.203.0

### Minor Changes

- f8806de: Add reference-layer region fill (`fillRegion` / `fill_region`) with morphological gap closing (`closeGap` 0..32 px), boundary expansion under anti-aliased line art (`expand` -16..16 px), soft boundary antialiasing, paper grain modulation, and optional watercolour wash fill (`wet: true`), plus enclosed region detection (`findUnfilledRegions` / `find_unfilled_regions`) and an interactive Fill tool (`G`, drag to adjust tolerance) across TypeScript, React, Svelte, and Swift.

### Patch Changes

- Updated dependencies [f8806de]
  - @pixerate/editor@0.273.0

## 0.202.1

### Patch Changes

- Updated dependencies [6ec9a09]
  - @pixerate/editor@0.272.1

## 0.202.0

### Minor Changes

- 0646d72: Add ghost paint and invisible ink (`ghost` facet with `linger` and `smear`): wet paint that flows and mixes visibly with the colours it meets while wet, then fades away completely without leaving a trace of its own colour, leaving only the smear where it lifted and dragged the paint already on the layer. Includes presets `ghost-wash`, `ghost-gouache`, `ghost-oil` and `invisible-ink`, `ghost.remaining` per layer in `get_wet_paint`, Linger and Smear sliders in React, Svelte and Swift brush panels, and full Swift parity.

### Patch Changes

- Updated dependencies [0646d72]
  - @pixerate/editor@0.272.0

## 0.201.0

### Minor Changes

- a2b66e5: Add path-native effect paint (`map: { by: 'path' }`) for effects with a `format: 'svg-path'` control, passing each stroke's centreline in canvas pixels (simplified to at most 256 points) to the effect's path control, with UI placement ("Along the stroke (native)") in React and Svelte and full Swift parity. A stroke painted by hand shows the effect along the path drawn so far while it is drawn (Swift: `needsPathPreview` / `renderPreview()`, which `PaintGesture` runs) and is painted along its whole path when it ends: `strokeRendering` (TS) and `needsPathRender` / `renderPath()` (Swift) cover providers that render asynchronously. `EffectRenderer` gains an optional `renderSync`.

### Patch Changes

- Updated dependencies [a2b66e5]
  - @pixerate/editor@0.271.0

## 0.200.0

### Minor Changes

- 320fd4d: **History: remove stale steps with `dropSteps`.**

  - `HistoryManager.dropSteps(match)` removes the undo and redo steps `match` picks without running them, for steps whose changes no longer apply (remote content replaced what they change, a layer was reloaded). The other steps keep their order, a gesture merging into a removed step ends, and a mark on a removed step is no longer valid. It reports a `drop` commit event and returns how many steps were removed. Until now, integrators had to skip such steps by hand or reach into private fields.
  - History entries (`getEntries`, commit events) now carry the step's `tag`.
  - React `useHistory().dropSteps`, Svelte `createHistory().dropSteps` and Swift `HistoryManager.dropSteps` match.

  **Canvas: gesture undo keeps work done since.**

  - `createCanvasGestureRecorder` undo and redo now put back only the nodes and edges the gesture changed. Before, they restored the whole canvas from before the drag, which removed nodes and edges a collaborator or an agent had added since and undid their moves. A node the gesture changed is replaced only if it is still there (undoing a move does not bring back a node deleted since), and one the gesture added or removed is removed or put back at its index.

### Patch Changes

- Updated dependencies [320fd4d]
  - @pixerate/editor@0.270.0

## 0.199.3

### Patch Changes

- Updated dependencies [b1acb12]
- Updated dependencies [ac58b3b]
  - @pixerate/editor@0.269.2

## 0.199.2

### Patch Changes

- 9641f05: Fix `FloatingHorizontalScrollbar` keeping a stale `left` and `width` when its target resizes without a window or target event. It now re-measures through a `ResizeObserver` on `targetElement`, which follows the prop and disconnects on destroy.

## 0.199.1

### Patch Changes

- Updated dependencies [5a619e0]
  - @pixerate/editor@0.269.1

## 0.199.0

### Minor Changes

- 88bc003: Import the brush packs people already own (#569).

  - `import_brush_pack` agent tool, `importBrushPack(library, bytes, options)`, `readBrushPack` and `importBrushFile` (a `.json` library file or a pack, by name).
  - Photoshop `.abr` (versions 1, 2, 6, 7 and 10, `readAbr`): sampled tips become image sources and stamp-tip brushes, computed tips round or flat brushes, with preset names and spacing where the file has them.
  - Procreate `.brush` and `.brushset`: each brush's shape becomes its image tip and its grain its tip grain, with its name and spacing.
  - Licence and terms files in a pack, and the licence passed in, are kept on every source and returned as `licence`; what isn't mapped (dynamics, pencil curves, patterns, dual brushes, wet settings) is returned as `unsupported`. Packs are read defensively, with size limits.
  - React and Svelte `BrushPanel` Import… also takes `.abr`, `.brush` and `.brushset` files.

- e7c25db: Add `usePromptEditor` (and alias `createPromptEditor`) to `@pixerate/editor-svelte`: the Svelte 5 counterpart of React's `usePromptEditor`, with the same options, milestones, slash-command keys, plain-text clipboard handling, `loadingIndicator` and echo-safe controlled `content` (#500).

  The prompt editor itself now lives in `@pixerate/editor` (`createPromptEditorOptions`, `syncPromptEditor`, `promptEditorConfigKey`, `promptMilestones`, `resolvePromptTemplateColorMap`, `PromptEditorConfig`), and both framework hooks are thin wrappers over it. React's `usePromptEditor` behaves as before.

### Patch Changes

- Updated dependencies [88bc003]
- Updated dependencies [e7c25db]
  - @pixerate/editor@0.269.0

## 0.198.2

### Patch Changes

- fcae5ae: Add complete `typesVersions` subpath mappings across `@pixerate/editor`, `@pixerate/editor-react`, and `@pixerate/editor-svelte` for `moduleResolution: "node"` (`node10`) compatibility (#501).
- Updated dependencies [fcae5ae]
  - @pixerate/editor@0.268.2

## 0.198.1

### Patch Changes

- Updated dependencies [f821bc2]
  - @pixerate/editor@0.268.1

## 0.198.0

### Minor Changes

- 87a74c0: Image brush tips and tip grain, like Procreate's shape and grain sources (#569).

  - Brush image sources: `BrushLibrary.addSource`, `listSources` and `getSource` keep images (a PNG read from its transparency, dark or light parts, stored as a grey mask of at most 512 px with its licence and origin). Library files carry the sources their brushes name. `makeBrushSource`, `readBrushSource`, `decodeBrushSource`, `brushSourceRef`, `addBrushSourceFromFile`, `imageFileToPngDataUrl` and `withBrushSource`.
  - A stamp tip lays an image source with `tip.stamps: ['source:<id>']` (continuous dabs, sprays and particle dots); its hardness fades it towards its edges. Objects marks still take stickers only.
  - `tip.grain`: texture inside each dab, a built-in pattern or an image source, `texturised` (fixed to the canvas) or `moving` (rolls with the tip), with `scale`, `depth`, `contrast` and `invert`.
  - `dynamics.count` (dabs per spacing step) and `dynamics.flip` (random mirroring).
  - The paint engine's `PaintBrush` gains optional `tipGrain`, `dynamics.count` and `dynamics.flip`; brushes without them resolve as before. Recorded strokes keep the source refs and saved paintings carry the sources (`brushSources`), so replays, time-lapses and high-resolution exports match. `PaintEditorController.brushSources` and `stampArt`; `paintBrushPreviewRenderer(paper, { library })` draws image tips in previews.
  - Host profiles gain `tipGrain` and `dabCount`: the paint editor paints both; the image editor, canvas and vector strokes paint without them (a warning). `brushEditorSections` adds a Grain section and, for stamp tips, count, scatter, rotation and size jitter and flip, and offers the library's sources.
  - Agent tools `add_brush_source` and `list_brush_sources`; `create_brush`, `update_brush` and `set_brush` take the new facets, and image sources the library doesn't have are refused with the closest ids.
  - React and Svelte `BrushEditor`: `sources` and `onAddSource` / `onaddsource`, with "Add image tip…" and "Add grain image…"; `BrushLibraryEditor` and the paint `BrushPanel` store picked images in the library.

### Patch Changes

- Updated dependencies [87a74c0]
  - @pixerate/editor@0.268.0

## 0.197.0

### Minor Changes

- aeedd05: Add path-node and words controls to `AnimationEffectsPanel` in React and Svelte, plus `AnimationEditorController.setVectorEffectPath` and its `set_vector_effect_path` agent tool in core, so an applied vector effect can be run along a path node (landing on it) or words in place, in one undo step (#496).
- 3155b37: Canvas and vector get the paint editor's "Keep my colour" lock, and a canvas colour taken from a brush's light / dark default follows the colour scheme (#589).

  - Canvas draw controller: `setColorLocked` / `colorLocked` (and a `colorLocked` option), which `selectBrush` respects; a colour taken from a light / dark default resolves again on `setColorScheme` until another colour is set; `colorScheme` and `brushSettings()`. Agents get `canvas.selectBrush`, `canvas.setColorLocked` and `canvas.setColorScheme` from `createDrawCommands`.
  - Vector controller: `setColorLocked`, a `colorLocked` option, and `colorScheme` / `colorLocked` in the state; `addBrushstroke` and `setBrushstroke` keep the colour while locked. Strokes already made never change. Agents get `vector.setColorLocked` and `vector.setColorScheme`, and `vector.listBrushes` reports both.
  - React `useCanvasDraw`: `colorLocked`, `setColorLocked`, `brushSettings` and an `initialColorLocked` option. Svelte `createCanvasDraw`: `colorLocked`, `setColorLocked`, `colorScheme` and `brushSettings`.
  - `<VectorAppearancePanel>` (React and Svelte) has a "Keep my colour" toggle under brushstrokes.

### Patch Changes

- Updated dependencies [f6b0b95]
- Updated dependencies [aeedd05]
- Updated dependencies [3155b37]
- Updated dependencies [365d86e]
- Updated dependencies [de3ed2e]
- Updated dependencies [b5b703d]
  - @pixerate/editor@0.267.0

## 0.196.3

### Patch Changes

- Updated dependencies [b2acbe5]
  - @pixerate/editor@0.266.2

## 0.196.2

### Patch Changes

- Updated dependencies [69c6c8e]
  - @pixerate/editor@0.266.1

## 0.196.1

### Patch Changes

- Updated dependencies [4df5a1a]
  - @pixerate/editor@0.266.0

## 0.196.0

### Minor Changes

- f0f8598: Brush previews read on what they are drawn on.

  - `brushPreviewColours(brush, { paper, profile })` gives a preview's background and a stroke colour with at least 3:1 contrast against it: the brush's default for that background (a light / dark pair takes its side), else a colour for the medium. `brushPreviewsOnDark`: light paint previews on dark paper, but a multiply highlighter previews on its paper.
  - `BrushPreviewRenderer` can say what it draws on (`paper`; `paintBrushPreviewRenderer` does). Canvas brush swatches take a `background` and colour each brush for it.
  - `BrushLibraryEditor` takes `previewPaper` (the box behind transparent previews) and chooses its preview colour with `brushPreviewColours`; `previewColor` is now only an override. `BrushEditor` takes `previewBackground`. Paint `BrushPanel` thumbnails colour each brush for the paper.
  - The ballpoint, gel pen and fineliner defaults are light / dark pairs, so they stay visible in dark-scheme editors.

### Patch Changes

- Updated dependencies [f0f8598]
  - @pixerate/editor@0.265.0

## 0.195.1

### Patch Changes

- Updated dependencies [c4ecc8d]
  - @pixerate/editor@0.264.1

## 0.195.0

### Minor Changes

- ea91a07: One brush editor for every editor that paints, scoped to what each host can use.

  - `BrushEditor` moved to `@pixerate/editor-react/brushes` and `@pixerate/editor-svelte/brushes` (still exported from `paint-editor`). It takes a brush, a host profile, a preview (pixels or an image URL) and `onSave` / `onSaveAs`, and names what the brush has that the host can't use.
  - New `BrushLibraryEditor` on a brush library: edits a saved brush in place, saves built-ins as a copy, and starts new brushes for the host.
  - `brushEditorSections` now lists only the sections, controls and options a host profile uses (no velocity on canvas, no grain or pick-up in the image editor, no engine controls for an engine the host lacks).
  - Core: `brushEditorScope`, `checkBrushEdit`, `withKeptIssues`, `newBrushFor`, `saveBrushEdit`, `brushIdFromName`, `isBrushLibrary`, `degrade(…, { ignored })`, `paintBrushPreviewRenderer`, and vector `brushLibrary` / `refreshBrushes`.
  - `update_brush` keeps facets the host can't use that the brush already had (returned as `kept`) and refuses only changes that add them.
  - `vector.setBrushstroke` / `setBrushstroke` with the same `brushId` takes the saved brush as the library has it now.
  - "Edit brush…" in the image `BrushOptionsBar`, and a library picker plus "Edit brush…" on vector brushstrokes in `VectorAppearancePanel`. Their previews come from a new `brushPreview` option on the image and vector controllers (or a `renderBrushPreview` prop).

### Patch Changes

- Updated dependencies [ea91a07]
  - @pixerate/editor@0.264.0

## 0.194.0

### Minor Changes

- af0e180: Sticker provider contract additions (#488):

  - **AI-generated art.** `StickerSummary.aiGenerated?: boolean`; `checkStickerProvider` rejects a value that isn't a boolean. `find_stickers` and `describe_sticker` return it, and the React and Svelte `StickerLibraryPicker` label such art "AI".
  - **Light / dark variants.** `StickerSummary.variants?: ("light" | "dark")[]` (always with `light`) and `load(id, { variant })`, defaulting to `light`. A variant the sticker lacks is refused with an `unsupported_variant` `StickerError` that names the ones it has (`checkStickerVariant` does it for providers). The old, unused `StickerDescription.variants` (`{ id, name }[]`) is replaced by this field. `insert_sticker` takes `variant` and otherwise uses the dark art when the host's background is dark (`dark` option on `createVectorStickerHost`, `createImageStickerHost` and `createCanvasStickerHost`), and returns the variant used. The paint editor's sticker brush sprays dark variants on a dark colour scheme, and each sticker keeps the variant it was drawn in (`Sticker.variant`).
  - **Collections.** `StickerSummary.collection`, `StickerSearchOptions.collection` and an optional `listCollections()`. `combineStickerProviders` namespaces collection ids as `provider:collection`. `find_stickers` filters by `collection` and returns the collections, the `StickerBrowser` has `setCollection`, and the pickers show a collection filter.
  - The fake provider has AI-generated stickers, dark variants and collections to test against.
  - Swift: `find_stickers` takes `collection` (from the regenerated contract) and refuses it, as the editor's own stickers are in no collection.

### Patch Changes

- Updated dependencies [af0e180]
  - @pixerate/editor@0.263.0

## 0.193.2

### Patch Changes

- Updated dependencies [9347e94]
  - @pixerate/editor@0.262.1

## 0.193.1

### Patch Changes

- Updated dependencies [0cf743e]
  - @pixerate/editor@0.262.0

## 0.193.0

### Minor Changes

- 3c9ea2f: Brush a path in the paint editor (#516): the `stroke_path` agent tool and `PaintEditorController.strokePath` brush SVG path data with the active brush (or `brushId` / `brush`) as if drawn by hand along it. Each subpath becomes one recorded stroke, sampled every `spacing` px, with an optional `pressure` profile spread along it (a taper). The whole path is one undo step. `samplePath` and `PATH_STROKE_TAPERS` are exported. React and Svelte add `<PathStrokePanel>`, shown in `<PaintEditor>`'s Layers tab.

### Patch Changes

- Updated dependencies [3c9ea2f]
  - @pixerate/editor@0.261.0

## 0.192.0

### Minor Changes

- 6e1f86d: Brush default colours reach the canvas and vector editors, and stamp tips and spray work on every dab brush.

  - Canvas: `selectBrush(id, { keepColour })` picks a brush with its size and default colour (light / dark pairs resolve for the new `colorScheme` option and `setColorScheme`). `drawStroke` and `canvas.drawFreehand` with a brush and no colour paint in the brush's default colour. `CanvasBrushPreset.defaultColor` lists it. React `useCanvasDraw` takes `colorScheme` and returns `selectBrush`; Svelte `createCanvasDraw` returns `selectBrush` and `setColorScheme`.
  - Vector: `addBrushstroke` and `setBrushstroke` (another brush) take the brush's default colour unless `keepColour` or a `color` is given, also as `vector.addBrushstroke` / `vector.setBrushstroke` params. New `colorScheme` option and `setColorScheme`, and `vectorBrushstrokeDefaultColour`.
  - Paint: stamp tips and spray (`marks: scatter`) now also paint on brushes that pick paint up or use gradient paint, instead of round dabs. Scatter marks are kept on pick-up brushes; only bristle, wet, thick and Mixer brushes drop them.

### Patch Changes

- Updated dependencies [6e1f86d]
- Updated dependencies [52bf258]
  - @pixerate/editor@0.260.0

## 0.191.1

### Patch Changes

- Updated dependencies [038f314]
  - @pixerate/editor@0.259.0

## 0.191.0

### Minor Changes

- 97a642c: Live paint strokes, so an agent can paint along with the user:

  - `PaintEditorController.onStrokeSample` streams the user's stroke as it is painted (begin, each batch of samples, then end or cancel, with the brush and colour). `getLiveStroke` and the agent tool `get_live_stroke` give a snapshot.
  - `createPaintAgentStrokes` holds an agent's companion strokes in progress. `PaintCanvas` and `PaintEditor` draw them live (`agentStrokes`) until they are painted, in React and Svelte.

### Patch Changes

- Updated dependencies [97a642c]
  - @pixerate/editor@0.258.0

## 0.190.0

### Minor Changes

- 6536303: Brush colours, stamp tips, spray and new presets.

  - **Colour defaults.**
    - Choosing a brush with a solid or light / dark `colour.default` makes it the paint colour, unless the colour is locked: `setColorLocked`, `set_color` `locked`, and "Keep my colour" in the brush panel.
    - Light / dark colours resolve for the controller's `colorScheme` (option and `setColorScheme`). A colour taken from a brush follows scheme changes.
    - `colour.own` brushes paint their own colour, resolved when the stroke starts and recorded with it, so replays stay exact.
    - The image editor's `setBrushPreset` sets the foreground from the default (`keepColour`, `colorScheme` options and tool arguments).
    - `brushColourHex` is exported from `@pixerate/editor/brushes`.
  - **Brush Editor.** The default colour can be a light / dark pair, and palette entries are edited in place, light / dark pairs included (React and Svelte).
  - **Stamp tips.**
    - `tip.shape: 'stamp'` with continuous marks lays every dab in the shape of its first stamp. The stamp is an editor stamp or any sticker ref from the sticker library, in the paint colour (engine `PaintBrush.stamp`).
    - Textured particle dots take library stickers too.
    - The paint editor's library tools refuse a sticker its sticker library can't load, with the closest refs (the `stickers` option of `createBrushLibraryToolProvider`).
  - **Spray.** `marks: { kind: 'scatter', density, size }` lays seeded droplets across the tip (engine `PaintBrush.spray`). Paint editor only.
  - **Presets.**
    - New: Ballpoint, Gel pen, Fineliner (ink), Crayon, Chalk (dry, with a light / dark default) and Spray can.
    - The neon marker gets a palette.
    - Canvas, vector and the image editor list the new dry and ink presets.

### Patch Changes

- Updated dependencies [6536303]
  - @pixerate/editor@0.257.0

## 0.189.0

### Minor Changes

- 27c6c4d: Painting alongside an agent:

  - `PaintEditorController` records who made each undo step (`withOrigin`, `getOrigin`), reports steps (`onCommit`), groups changes into one undo step (`group`) and previews paint without changing anything (`previewPaint`). It works as a `createOriginMiddleware` history target.
  - `createPaintChangeFeed`: strokes, fills and layers added, removed or changed, and the start and end of each stroke, with who made them. React `usePaintChangeFeed`, Svelte `createPaintChangeWatcher`.
  - `createPaintProposals`: paint an agent suggests (strokes, a wash, an echo of the user's strokes), shown as a ghost and accepted as one undo step on a layer of its own. Agent tools `propose_paint`, `list_paint_proposals`, `accept_paint_proposal` and `reject_paint_proposal` (`createPaintProposalToolProvider`). React `usePaintProposals`, Svelte `createPaintProposalState`. `PaintCanvas` and `PaintEditor` draw ghosts (`proposals`).

### Patch Changes

- Updated dependencies [27c6c4d]
  - @pixerate/editor@0.256.0

## 0.188.0

### Minor Changes

- eb49de0: Canvas, vector and the image editor paint from the shared brush library.

  - **Canvas.** Brushed freehand strokes use the presets `CANVAS_PROFILE` admits, which replaces the hand-written filter. The listed set is unchanged.
    - `createCanvasDrawController` (and React `useCanvasDraw` / Svelte `createCanvasDraw`) takes a `brushLibrary`. Its saved brushes work in `drawStroke`, `canvas.drawFreehand` and the gestures, and are listed by `listBrushes` / `canvas.listBrushes` (`listCanvasBrushes(library)`).
    - A stroke drawn with a saved brush keeps a copy (`brush.spec`), so it renders without the library. Hand-drawn strokes take `style.brushSpec`.
    - Refusals now say why and name the ids to use, for example "Brush 'watercolor-round' (Watercolour round) can't brush a canvas stroke: Canvas has no wet surface. …".
    - New: `resolveCanvasBrushSpec`, and `renderCanvasBrushPreview` for the library tools' `preview_brush`.
  - **Vector.** Brushstrokes use the presets `VECTOR_PROFILE` admits, which replaces the hand-written filter. The listed set is unchanged.
    - `VectorEditorController` takes a `brushLibrary`, with new `listBrushstrokeBrushes()` and `whenBrushesLoaded()`.
    - A saved brush is kept in the layer (`brush.spec`).
    - `vector.listBrushes` lists saved brushes with `builtin`.
    - Refusals say why (a preset the profile refuses) or give the closest ids (an unknown one).
  - **Image editor.**
    - The `brushLibrary` option, with `setBrushPreset(id)` and `listBrushPresets()`. A preset sets the tool it needs (brush, Mixer Brush or eraser), its brush and mixer settings, and its own gradient.
    - `PaintOptions.brushPreset` records the preset, until the brush is changed by hand.
    - New agent tool `set_brush_preset`; `get_paint` returns `brushPreset`.
  - **Brushes.** `snapshotBrushLibrary` keeps a synchronous copy of a library, for hosts that read synchronously.
  - **UI.**
    - React and Svelte get a `brushes` subpath: `BrushLibraryBrowser` (moved from paint-editor, which re-exports it; thumbnails may be image URLs) and `useBrushLibrary` / `brushLibraryState`.
    - `<BrushOptionsBar>` gains Brush presets.
    - The vector brushstroke menu lists saved brushes.
    - `useCanvasBrushes` / `createCanvasBrushes` take a `library` and list its saved brushes with their `spec`.

  **Migrating:**

  - **Canvas and vector errors:** the refusal messages changed. Wet and other refused presets are now explained ("can't brush a canvas stroke: …", "can't paint a brushstroke: …") instead of saying "not a dry brush" or "Unknown brush".
  - **`vectorBrushstrokeBrush(id)`:** it returns presets only. Use `vectorBrushstrokeBrushOf(brushstroke)` for a layer's brush.

### Patch Changes

- Updated dependencies [eb49de0]
  - @pixerate/editor@0.255.0

## 0.187.2

### Patch Changes

- Updated dependencies [4e63733]
  - @pixerate/editor@0.254.1

## 0.187.1

### Patch Changes

- 2dce77f: Effects providers can offer timing effects: a new `timing` effect kind (and `timing` use) that retimes video footage instead of drawing pixels (speed changes, ramps, reverses, freezes, echoes, long exposures). Providers set `capabilities.supportsTiming` and implement two synchronous, pure methods: `timingLength(id, footageMs, values?)`, the retimed clip's length in ms, and `timingSample(id, { time, footage, fps? }, values?)`, which returns `{ frames: [{ time, weight }], blend: 'average' | 'lighten' }`: footage frame starts held within the footage, distinct, earliest first, at most `TIMING_MAX_FRAMES` (128), weights adding up to 1. The host decodes and blends the frames; `blendTimingFrames` is the reference blend for `EffectPixels`. `normaliseTimingSample`, `timingSampleProblems`, `checkTimingRequest` and `checkTimingFootage` are new helpers, `checkEffectProvider` checks timing effects when `supportsTiming` is set, and `createFakeEffectProvider({ timing: true })` adds three. `search_effects` filters by `kind: 'timing'`; the React and Svelte effect browsers leave timing effects out unless asked for the `timing` use, and their thumbnails label them "Timing".
- Updated dependencies [2dce77f]
  - @pixerate/editor@0.254.0

## 0.187.0

### Minor Changes

- f9401c8: The paint editor paints from the shared brush library, and gets a brush editor.

  - **Controller.** `PaintEditorController` takes a `brushLibrary` option (`@pixerate/editor/brushes`; default a library in memory). Pass one library to every editor so a brush saved in one shows in all of them. New methods: `setBrushFacets(patch, id?, unset?)`, `setBrushSpec(brush)`, `getBrushSpec(id?)`, `brushChanges(patch, from?)` and `whenBrushesLoaded()`.
  - **Documents.** Paint documents are now version 2: recorded strokes and live strokes store facet brushes. Version 1 documents still load and replay to the same pixels; an editor that only reads version 1 refuses version 2 documents.
  - **UI.** `<BrushEditor>` and `<BrushLibraryBrowser>` in React and Svelte, built on the new `brushEditorSections` and `brushLibraryGroups` from `@pixerate/editor/brushes`. `<BrushPanel>` now uses both: a library grouped by medium and variety with a filter, and the active brush edited by facet with a live preview and "Save brush".
  - **Agent tools.** `createPaintBrushLibraryToolProvider(controller)` gives the brush library's tools (`list_brush_presets`, `describe_brush`, `create_brush`, `update_brush`, `duplicate_brush`, `remove_brush`, `export_brushes`, `import_brushes`, `check_brush`, `preview_brush`) on the editor's library, with previews painted on the editor's paper.

  **Migrating:**

  - **Tools removed from `createPaintEditorToolProvider`:** `list_brushes`, `save_brush`, `remove_brush`, `export_brushes`, `import_brushes` and `render_brush_thumbnail`. Register `createPaintBrushLibraryToolProvider(controller)` and use, in that order:
    - `list_brush_presets`;
    - `create_brush` (or `get_brush`, then `create_brush` with its `brush`);
    - `remove_brush`;
    - `export_brushes`, which returns `{ file }` in v2;
    - `import_brushes`, which takes `{ file, overwrite }`;
    - `preview_brush`.
  - **`set_brush` takes facets** (`tip`, `marks`, `dynamics`, `behaviour`, `light`, `motion`, `colour`, `unset`) and returns `{ brush, engine, problems }`. `get_brush` returns `{ brush, engine, category, builtin, strokePaint }`. `paint_stroke` and `update_stroke` take facets for `brush` too. The flat fields are refused. Where they went:

    | Old field        | New field                         |
    | ---------------- | --------------------------------- |
    | `particle`       | `marks`, with `kind: 'particles'` |
    | `impasto`        | `behaviour.thick`                 |
    | `behavior`       | `behaviour.exchange`              |
    | `paint`          | `colour.default`                  |
    | `paint: null`    | `unset: ['colour']`               |
    | `sticker.stamps` | `tip.stamps`                      |
    | `rotation`       | `dynamics.rotation`               |
    | `grain`          | `behaviour.grain`                 |

    `pixerate-paint-editor/references/brush-facets.md` maps every setting.

  - **Async controller methods:** `saveBrush`, `removeBrush`, `exportBrushes` and `importBrushes` return promises. `exportBrushes` writes version 2 files.
  - **Error hints:** errors that used to point to `list_brushes` now point to `list_brush_presets`.

### Patch Changes

- Updated dependencies [f9401c8]
  - @pixerate/editor@0.253.0

## 0.186.2

### Patch Changes

- Updated dependencies [159ee1c]
  - @pixerate/editor@0.252.0

## 0.186.1

### Patch Changes

- Updated dependencies [5f6f78b]
  - @pixerate/editor@0.251.0

## 0.186.0

### Minor Changes

- 1110392: Insert stickers into the vector, image and canvas editors, and treat them with effects in the image editor.

  - `insert_sticker` (`createStickerToolProvider({ provider, insert })`, `insertSticker()`) puts one sticker from any sticker library into an editor through a `StickerInsertHost`, at a place and size, tinted when tintable, one undo step:
    - `createVectorStickerHost`: a group of editable paths;
    - `createImageStickerHost`: a pixel layer;
    - `createCanvasStickerHost`: a shape node from the sticker's outline.
  - Image editor: `apply_effect` also takes any effect with a picture input, of any use; the layer is its picture (a sticker into a holo-foil treatment). New `layerImageInput` helper, and an `applyImageInputs` option on the shared effect tools.
  - React and Svelte: a new `stickers` subpath with `StickerLibraryPicker` (any library, searchable, paged, by category) and `StickerInsertPanel`. The paint editor's `StickerPicker` is now built on it.

### Patch Changes

- Updated dependencies [1110392]
  - @pixerate/editor@0.250.0

## 0.185.0

### Minor Changes

- 0fcf275: Sticker libraries: a sticker provider contract, the editor's stamps as the built-in set, and any sticker as a paint brush stamp.

  - New dependency-free subpath `@pixerate/editor/stickers`:
    - `StickerProvider` (paged list and search, categories, describe, load as SVG or PNG, licences, tintable art);
    - `editorStickers()` (the editor's own stamps, with SVG outlines contoured from their shapes and PNGs);
    - `createFakeStickerProvider`, `combineStickerProviders` (refs `provider:id`), `checkStickerProvider`, `StickersSlot`, `StickerBrowser`;
    - the `find_stickers` / `describe_sticker` agent tools (`createStickerToolProvider`).
  - Paint editor: `setStickersProvider` (default `editorStickers()`), `prepareStickers`, `stickerArtStatus` and the `rasterizeSticker` option. Sticker brushes (`sticker.stamps`) and stickers (`ref`) take refs to any sticker; provider art is loaded once, cached and tinted when tintable. Bare stamps in saved brushes and documents read as `editor:` refs and paint the same pixels. `Sticker.stamp` is now optional (editor stamps only) and `toggleStickerRef` replaces `toggleStamp`.
  - Agent tools: `set_brush`, `paint_stroke`, `add_stickers` and `update_sticker` take refs, load their art first and refuse unknown ones with the closest refs; the paint provider adds `find_stickers` and `describe_sticker`.
  - React and Svelte: a searchable, paged `StickerPicker` in `BrushPanel` (the sticker brush's stickers) and `StickerPanel` (changing a placed sticker).

### Patch Changes

- Updated dependencies [0fcf275]
  - @pixerate/editor@0.249.0

## 0.184.0

### Minor Changes

- 53237e9: Paint editor layer effects: the image editor's live layer styles (outer and inner glow, shadows, stroke, bevel, satin, overlays) on paint layers.

  - `PaintEditorController` gains `getLayerEffects`, `addLayerEffect`, `updateLayerEffect` (with `commitToHistory` for drags), `removeLayerEffect`, `setLayerEffectsEnabled` and `setLayerEffects`; `list_layers` reports how many effects a layer has. Effects are drawn from the layer's pixels, saved, duplicated with the layer and written to PSD as layer styles.
  - The paint tool provider gains `list_layer_effects`, `add_layer_effect`, `update_layer_effect`, `remove_layer_effect` and `set_layer_effects_enabled`, shared with the image editor through the new `createLayerEffectTools(host, options)` (`LayerEffectsHost`).
  - React and Svelte `PaintLayersPanel` show a Layer Style section: the image editor's `LayerEffectsPanel`, whose `controller` is now any `LayerEffectsController`.

### Patch Changes

- Updated dependencies [53237e9]
  - @pixerate/editor@0.248.0

## 0.183.0

### Minor Changes

- 98e8f56: Particle brushes: ribbons, waves, elastic and fuzzy strands, textured dots, and Light brushes built on light paint.

  - `particle.render: 'ribbon'` fills the band between neighbouring particles' paths (`ribbonFill`, `ribbonPairs` `adjacent` | `first-last`), seamlessly, with the paths as its edges.
  - Waves on any kind and render: `waveAmplitude` (fraction of the tip), `waveLength` (px), `waveSpeed` (by stroke time) and `wavePhaseJitter`.
  - New kinds `elastic` (strands that stretch and snap back) and `fuzzy` (strands that wind, out of step).
  - Textured dots: `dotTextures` (up to four sticker stamps), `dotTextureOrder` `sequence` | `random`, `dotRotation` `follow` | `random` | `fixed`.
  - New Light presets that lay light paint: Light ribbon, Flame ribbon, Neon strand, Smoke ribbon, Bokeh dots, Twinkle sparks.
  - `set_brush` / `get_brush` take and return the new settings; React and Svelte `BrushPanel` show ribbon, wave and dot-texture controls (`toggleDotTexture`, `RIBBON_PAIR_LABELS`, `DOT_TEXTURE_ORDER_LABELS`, `DOT_ROTATION_LABELS`).

  Existing particle brushes paint the same pixels as before.

### Patch Changes

- Updated dependencies [98e8f56]
  - @pixerate/editor@0.247.0

## 0.182.1

### Patch Changes

- Updated dependencies [03c0849]
  - @pixerate/editor@0.246.0

## 0.182.0

### Minor Changes

- d178138: Agents can now work alongside the user on the canvas: suggest additions instead of making them, follow what the user changes, and tell their edits apart from the user's.

  - **History origin.** Undo steps record who made them: `Command.origin` (`user` by default, `agent:<id>` for an agent), `HistoryManager.withOrigin(origin, fn)` for everything `fn` records, and `HistoryEntry.origin`. A gesture or a coalesced `executeMerged` never folds in another origin's change. `agentOrigin` / `originAgentId` build and read origins.
  - **Commit feed.** `HistoryManager.onCommit(listener)` hears each change as it lands (`execute`, `merge`, `undo`, `redo`, `revert`, `clear`) with the step and who made it, including every step of a `goTo`.
  - **Origin middleware.** `createOriginMiddleware({ histories })` (`@pixerate/editor/tools`) records the changes a write tool makes as the calling agent's (`agent:<actor.id>`).
  - **Canvas proposals.** `createCanvasProposals` stages agent-suggested nodes and edges as ghosts (`withGhosts`) that are accepted as one undo step, made by the proposer, or rejected without a trace. Placement is beside an anchor or in free space in view. The agent tools `propose_nodes`, `list_proposals`, `accept_proposal` and `reject_proposal` come from `createCanvasProposalToolProvider`. React: `useCanvasProposals`. Svelte: `createCanvasProposalState`.
  - **Canvas change feed.** `createCanvasChangeFeed` reports nodes, edges and the selection added, removed or edited, with the origin of the history step behind each change (else `user`) and whether a drag is in progress. React: `useCanvasChangeFeed`. Svelte: `createCanvasChangeWatcher`.

  `HistoryEntry` gains a required `origin` field: code that builds `HistoryEntry` objects itself must set it.

### Patch Changes

- Updated dependencies [d178138]
  - @pixerate/editor@0.245.0

## 0.181.0

### Minor Changes

- 7800fe7: Paint editor: glowing watercolour and backlit paper.

  - **Glowing watercolour:** wet paint brushes (watercolour, gouache, wet oil) take `light.amount` and `light.pressure`. The light is a fifth mass channel in the wet simulation, so it flows, bleeds, pools, granulates and blooms with the pigment. Blot lifts it, wet blend and wet smudge move it, and re-wetting lifts dried light. When the paint dries, the light settles into the layer's light paint. Glowing paint shows its own hue, so a glowing glaze reads on dark paper. Plain wet paint over glowing paint dims it. Without light, the simulation gives exactly the bits it gave before. New Glow wash preset.
  - **Backlit paper:** `backlight` (0..1) and `backlightColor` on the paper (`set_paper`, `get_paper`), and a Stained glass paper preset. Transparent glazes let the light through in their own colour; opaque paint and thick paint block it, and impasto clarity lets some through. The light through paint spills around it. Nothing is repainted. PSD export writes a "Backlight" Linear Dodge (Add) layer at the top.
  - **Wet bakes:** gouache and oil now bake with their opacity in alpha (the same look over the paper), so backlight can tell them from glazes.
  - **Wet engine:** two more planes per tile, about 7% more memory and 8% more time per step. The wet memory limit is now 328 tiles of 256 px (it was 352).
  - **React and Svelte:** the Light slider for wet paint brushes, and Backlight with its colour in the paper panel.

### Patch Changes

- Updated dependencies [7800fe7]
  - @pixerate/editor@0.244.0

## 0.180.0

### Minor Changes

- 3a884f8: Paint editor: light paint.

  - **Laying light:** any dab, particle, bristle, Mixer Brush or impasto brush lays light with `light.amount` (and `light.pressure`) into a per-layer light channel (`doc.light`).
  - **It moves like paint:** a twin of each stroke on a lit layer moves the light, so plain paint over glowing paint dims it, erasers remove it, and smudges, blenders, the knife, the Mixer Brush and pick-up brushes carry it with the colour.
  - **Rendering:** the paint glows in its own colour whatever the lighting, and spills, blurred, onto everything around and below it (per-layer `radius` and `strength`, saved with the document, not undo steps).
  - **Glassy impasto:** `impasto.rim` brightens a bead's light at its edges, and `impasto.clarity` lets its middle show the layers below (stored in material B and A).
  - **Presets:** a Light category: glow gel, neon marker, light airbrush and spark trail. Brush thumbnails show light on dark paper.
  - **Layer operations:** light is undone, saved and loaded, replayed, duplicated, merged down, cleared and dimmed by fills.
  - **PSD export:** layers are written with their glow, plus a "‹layer› light" Linear Dodge (Add) layer for spill.
  - **Not yet:** wet and sticker brushes and stroke layers refuse light above 0.
  - **Agent tools:** `get_light`, `set_light_spill` and `clear_light`; `set_brush` takes `light`, `impasto.rim` and `impasto.clarity`, and `list_brushes` reports each brush's light.
  - **React and Svelte:** Light (and Rim, Clarity) sliders and a pressure toggle in the brush panel, and a Light section (spill, Clear light) in the layers panel.

### Patch Changes

- Updated dependencies [3a884f8]
  - @pixerate/editor@0.243.0

## 0.179.0

### Minor Changes

- 3b93772: Effects along a path.

  - **Effects contract:**
    - `EffectSummary.accepts` and `EffectSearchOptions.accepts: ['path']` find effects with a control that draws along a path given at run time.
    - `pathControlsOf(description)` names those controls.
    - An optional `EffectProvider.pathFromText` writes words as single-stroke path data.
    - `checkEffectProvider` checks that path controls and `accepts` agree.
    - The fake provider gains `fake.trail` (an overlay) and `fake.route` (a vector effect), both drawn along a path, and writes words as paths.
  - **Video editor:** `setEffectPath` gives an effect clip or clip effect its path from frame points, path data, a clip's mask outline or words. Points are mapped into the picture the effect renders, so a clip effect follows its moved clip. New agent tool `set_video_effect_path`; `search_effects` takes `accepts`, and `describe_effect` returns `pathControls`.
  - **Animation editor:** `addVectorEffect` / `add_vector_effect` take `path: { node }` (the node's world outline; the picture lands on the node at scale 1) or `path: { text }`.
  - **React and Svelte:** `VideoEffectsPanel` shows a Path row for path effects (Draw path on the preview, Use mask outline, Write words, Clear path), and `VideoPreview` takes the pointer while a path is drawn.

### Patch Changes

- Updated dependencies [3b93772]
  - @pixerate/editor@0.242.0

## 0.178.0

### Minor Changes

- c1509ba: Paint editor: effect paint can be laid along each stroke, and can play live.

  - **Along the stroke:** `setEffectPaint({ map: { by: 'stroke', length, repeat } })` renders the effect as a strip and paints each pixel with the colour at its distance along the stroke and place across the tip (repeat, mirror or clamp), for dab, particle, bristle, mixer, wet and impasto brushes and sprayed stickers. Replays stay exact, and scaled replays scale the length.
  - **Live:** with `live: true`, strokes on a stroke layer keep playing the effect in the view. The document is unchanged. Only the live strokes' areas are redrawn each frame, at most `fps` a second, with one render in flight and at most 8 live effects per painting.
  - **API:** `setEffectPlayback`, `getAnimation`, `showEffectTime`, `playEffects`, `renderAnimationFrame` and `withEffectTime`.
  - **Agent tools:** `set_effect_paint` takes `map` and `live`, the new `set_effect_playback` plays or pauses live paint, and `export_image` / `export_psd` take `time`.
  - **React and Svelte:** the effects panel gets "Along the stroke" (length, repeat) and "Live" options and a play/pause row with a frame rate. The canvas plays live paint while it is mounted.

### Patch Changes

- Updated dependencies [fc3d4a9]
- Updated dependencies [c1509ba]
  - @pixerate/editor@0.241.0

## 0.177.0

### Minor Changes

- 3b5216c: Paint editor: live stroke layers. A stroke layer (`addLayer({ type: 'strokes' })`, `convertToLiveStrokes`) keeps its strokes as data and draws its pixels from them, so a stroke's brush, settings, colour, paint, seed and points can be changed after painting (`updateStroke`, `editStrokePoints`), and strokes can be reordered, deleted or picked by point (`reorderStroke`, `removeStrokes`, `liveStrokeAt`). Edits redraw exactly, only where they change, and are saved, undone and replayed. `rasterizeLiveStrokes` turns the layer into plain pixels. Dab, particle, bristle and Mixer Brush strokes that pick up no paint are allowed; other brushes, fills and effects are refused with the way out. New agent tools: `stroke_at`, `update_stroke`, `edit_stroke_points`, `reorder_stroke`, `remove_strokes`, `convert_to_stroke_layer` and `rasterize_stroke_layer`; `add_layer` takes `type: "strokes"` and `list_strokes` takes `live` and `layerId`. React and Svelte add `StrokePanel`, a New stroke layer button and a Select stroke tool (V) that picks and drags strokes. Rotating strokes now keeps their brush size exact.

### Patch Changes

- Updated dependencies [3b5216c]
  - @pixerate/editor@0.240.0

## 0.176.1

### Patch Changes

- Updated dependencies [e4cd56f]
  - @pixerate/editor@0.239.0

## 0.176.0

### Minor Changes

- 07bf432: Paint editor stickers can be placed, picked and dragged. Core adds `addStickers`, `stickerAt`, `selectSticker` (with `selectedSticker` in the editor state), `previewSticker` / `cancelStickerPreview` for live drags that drop as one undo step, and the `add_stickers` and `sticker_at` agent tools. Sticker edits now redraw only the tiles they touch. A new Stickers tool (S) places the active brush's first stamp with a click, and picks and drags stickers on the canvas. The picked sticker is outlined, and `StickerPanel` follows the canvas pick and has X/Y fields, in React and Svelte.

### Patch Changes

- Updated dependencies [a4dfcd7]
- Updated dependencies [5973789]
- Updated dependencies [07bf432]
  - @pixerate/editor@0.238.0

## 0.175.0

### Minor Changes

- 226b226: `LoadingNode` no longer renders the ⏳ emoji. Its placeholder is now an accessible `<span role="status" aria-label="Loading…">` around an SVG spinner drawn in `currentColor` (so text colour utilities tint it), and it no longer uses `animate-pulse`. Configure it with `LoadingNode.configure({ label, HTMLAttributes, renderIndicator, nodeView })`; `loadingSpinnerSpec()` is the default indicator. React adds `usePromptEditor({ loadingIndicator, loadingLabel })` and `createReactLoadingNodeView(Component)`; Svelte adds `createSvelteLoadingNodeView(Component)` for a design-system loader inside the placeholder.

### Patch Changes

- Updated dependencies [226b226]
  - @pixerate/editor@0.237.0

## 0.174.1

### Patch Changes

- Updated dependencies [dd34713]
  - @pixerate/editor@0.236.0

## 0.174.0

### Minor Changes

- c103a64: Fill a provider's sequence templates in the animation and video editors.

  - `fillEffectTemplate` does the following in order:
    1. checks the values against the template's slots, refusing every problem at once;
    2. fills the template;
    3. checks the sequence against the provider's catalog before anything loads.
  - `AnimationEditorController.fillTemplate` makes a new scene from a template, or appends its shots scaled to the artwork (`motionShotsFromSequence`). Layers, transitions, framings and camera moves carry over; titles and captions become overlay word layers.
  - `VideoEditorController.fillTemplate` puts a template on new tracks at a time (`videoEditsFromSequence`). Each shot's bottom layer goes on a base track carrying the shots' transitions; other layers become effect, picture and text clips by role. Open slots become named placeholder clips.
  - Each fill is one undo step.
  - New agent tools on both editors' effect tool providers: `list_templates`, `describe_template` (with a values JSON Schema and example values) and `fill_template`.
  - New `<EffectTemplates>` component for React and Svelte: a form built from the slots and checked as you type, shown in `<AnimationEffectsPanel>` and `<VideoEffectsPanel>`.
  - The helpers `effectSequenceTiming` and `effectLayerSpan`.

### Patch Changes

- Updated dependencies [c103a64]
- Updated dependencies [c103a64]
  - @pixerate/editor@0.235.0

## 0.173.0

### Minor Changes

- ce4b889: The canvas editor document takes new options. `getViewport` / `setViewport` save and restore the view with the document; panning doesn't count as a change. `omitNodeKeys` / `omitEdgeKeys` leave the host's own fields out. `validateNode` adds host checks to loads. `normalize`, `formatVersion` and `migrations` upgrade older host shapes. `assets` keeps inline images in node data out of the JSON. `canvasDocumentContentKey` is exported, and `useCanvasEditorDocument` and `createCanvasDocument` accept the same options.

### Patch Changes

- Updated dependencies [ce4b889]
  - @pixerate/editor@0.234.0

## 0.172.0

### Minor Changes

- 67d072d: Animation editor: shot layers and catalog transitions, as Flair's scenes have them. A shot's `layers` are provider effects (a generator background, a filter applied to a picture, SVG or words, an overlay or title) or bare subjects, with a role (background under the artwork, subject or overlay over it), a placement on the artwork or the full screen, `from` / `until`, opacity and fade. A shot's `transition` blends the last frame of the shot before into it through a provider transition (`from` / `to` / `progress`); with no camera move in, the camera cuts. Frames stay SVG: `MotionLayersEngine` renders layer and transition pictures through the provider and draws them in as images (`browserMotionLayerHost` in the browser, `layerHost` to supply your own), and `toSvgExact` waits for them; `render_animation_frame` draws exact frames. Without a provider, effect layers are left out and transitions crossfade. New: `motionLayersAt`, `motionLayerSpans`, `motionTransitionAt`, `checkMotionShotLayers` (issue codes `layer-*` and `transition-*`), `AnimationEditorController.addShotLayer` / `updateShotLayer` / `moveShotLayer` / `removeShotLayer` / `setShotTransition` / `clearShotTransition` / `shotLayers`, the agent tools `list_shot_layers`, `add_shot_layer`, `update_shot_layer`, `move_shot_layer`, `remove_shot_layer`, `set_shot_transition` and `clear_shot_transition`, and `<ShotLayers>` / `<ShotTransition>` (in `<ShotInspector>`) for React and Svelte.

### Patch Changes

- Updated dependencies [67d072d]
  - @pixerate/editor@0.233.0

## 0.171.2

### Patch Changes

- Updated dependencies [45f73d9]
  - @pixerate/editor@0.232.0

## 0.171.1

### Patch Changes

- Updated dependencies [8be7c92]
  - @pixerate/editor@0.231.1

## 0.171.0

### Minor Changes

- 1375fd2: Video editor: camera moves from the effects provider. A clip is the shot: a `transition` move (a glide, whip pan, punch zoom) moves from `from` to `framing` from the clip's start, and a `hold` move (a Ken Burns drift) plays across the rest of it. `VideoEditorController.setClipCameraMove` / `clearClipCameraMove` bake the clip's moves with `sampleEffectCameraMove` at the project's frame rate into its x, y, scale and rotation keys over its transform (kept in `camera.base`, put back when the moves are cleared), so previews and exports play them without the provider. Keyframes may now hold two keys at one time, a jump, so a move's cut never tweens; speed ramps still take one key per time. New: `VideoClipCamera`, `bakeVideoClipCamera`, `videoTransformOfView`, the `camera-stale` check, the agent tools `list_video_camera_moves`, `set_clip_camera_move` and `clear_clip_camera_move`, and `<ClipCameraMoves>` (in `<ClipInspector>`) for React and Svelte.

### Patch Changes

- Updated dependencies [1375fd2]
  - @pixerate/editor@0.231.0

## 0.170.0

### Minor Changes

- 406d0be: Animation editor: camera moves from the effects provider. A shot's camera can name a move it gets in with (`camera.in`, a `transition` move such as a glide or whip pan) and a move it makes while it holds (`camera.during`, a `hold` move such as a Ken Burns drift), as Flair's scenes do, each with a preset, values and (for a move in) a length. With a provider that has camera moves (`capabilities.supportsCamera`), the stage plays them per frame through `cameraView`, with tilt and turn on the stage element and roll and motion blur in the frame's SVG; a hold move's last view carries into the next move. Without one they are kept and the camera eases between framings. New: `motionCameraViewAt`, `motionCameraWindows`, `checkMotionCameraMoves`, `AnimationEditorController.setShotCameraMove` / `clearShotCameraMove` / `cameraMoves`, the agent tools `list_camera_moves`, `set_shot_camera_move` and `clear_shot_camera_move`, and `<ShotCameraMoves>` (in `<ShotInspector>`) for React and Svelte. The Flair export tags each camera change a move makes with `<move>@<shot>`, and with `options.effects` samples the move exactly, keeping a cut a jump. Effects helpers: `resolveCameraMoveSpec`, `cameraMovesFor`, `cameraViewOfBox`, `cameraBoxOfView` and the `CameraMoveSpec` type.

### Patch Changes

- Updated dependencies [406d0be]
  - @pixerate/editor@0.230.0

## 0.169.0

### Minor Changes

- ac62994: Image editor tools grouped by intent. `IMAGE_TOOL_GROUPS` is now Move, Select, Crop, Draw (Brush, Pencil, Mixer), Erase (Eraser, History Brush), Retouch (with `sections` Fix, Tone and Detail), Shape, Paths (Pen, Path Selection, Direct Selection), Type and Eyedropper. The `line`, `arrow`, `rect` and `circle` annotations leave the toolbar (the Shape tool's live shapes cover them) but still draw for API callers, and `pen` is labelled Pencil.

  - `imageToolVariants(tool)`: the selection tools (`SELECTION_TOOLS`) and shape kinds a toolbar can offer as tools of their own.
  - `imageToolPanels(tool, layer, options)`: the panels for the active tool and layer, the tool's own first. Brush Options only show with a paint tool, Selection and Channels with Select, Composition Size with Crop and Paths with the path tools. `imageToolPanelIds` and `imagePanelTool` also cover Channels.
  - `imageToolUsesColor(tool)`: whether a tool puts down a colour the host chooses.
  - New `eyedropper` tool (shortcut I, canvas mode `sample`). `controller.sampleColor(point, { size, setForeground })` reads the composite colour, the `sample_color` agent tool calls it, and `ImageEditorCanvas` picks colours in `sample` mode (`onsample` in Svelte, `onSample` in React).
  - `layerPanels` lists a `color` panel ("Color Adjustments") for pixel and smart layers. Svelte's `LayerPanel` renders it with the histogram and colour adjustment sliders, without Add Adjustment Layer.
  - Svelte `LayerPanel` takes bindable `selectionOptions`, `shapeOptions` and `typeOptions`, so a host can share them with the canvas. Before this, options picked in the Selection or Shape panel never reached the host's canvas.
  - `PresenceLayer` takes a `cursor` snippet (Svelte) or `renderCursor` (React) to draw a host's own agent cursor, and `ImageEditorCanvas` passes one through (`presenceCursor` / `renderPresenceCursor`).
  - The `margin` fit keeps a gutter of at least `MARGIN_FIT_MIN_GUTTER` (36 px), so the Free Transform rotate handle stays inside a small view.
  - `BrushOptionsBar`, `SelectionOptionsBar` and `ShapeOptionsBar` take `showTools` (default true; Svelte and React), and Svelte `LayerPanel` passes it through. A host whose toolbar already offers the paint tools, selection tools and shape kinds can leave those pickers out.
  - Refine Edge, Edge Colour and Separate Subject's on/off options go through the host's `Checkbox` control (`setImageEditorControls`) like the other panels' options.

### Patch Changes

- Updated dependencies [ac62994]
  - @pixerate/editor@0.229.0

## 0.168.2

### Patch Changes

- Updated dependencies [8292083]
  - @pixerate/editor@0.228.2

## 0.168.1

### Patch Changes

- Updated dependencies [1e3b9ee]
  - @pixerate/editor@0.228.1

## 0.168.0

### Minor Changes

- cbffa48: Add hand-drawn annotation gestures to `createDrawCommands`: `canvas.circle`, `canvas.underline`, `canvas.arrow`, `canvas.bracket`, `canvas.strike`, `canvas.cross` and `canvas.check`. Each takes boxes, points or `{ nodeId }` targets, generates a seeded hand-drawn path (`circleGesture`, `arrowGesture`, … in `@pixerate/editor/canvas`) and draws it through `drawStroke` as one stroke node and one undo step, with a playback plan that traces it. The draw controller gains `nodeBounds(id)` (exposed by `useCanvasDraw` and `createCanvasDraw`) so gestures can resolve node ids. `createCommandToolProvider` gains `tools` / `toolName` options that list chosen commands as tools of their own, with their params as the input schema.

### Patch Changes

- Updated dependencies [cbffa48]
  - @pixerate/editor@0.228.0

## 0.167.1

### Patch Changes

- 5a1d031: Canvas effects that cannot be drawn now say why instead of vanishing. `canvasEffectStatus` (and `CanvasEffectsController.status`) reports an effect saved from another provider; the React and Svelte effect layers draw a faint hatch with the reason for that and for failed renders, and `CanvasEffectsPanel` shows it. The shared `list_applied_effects` tool now marks effects saved from another provider `available: false`, with a `reason`, in every editor.
- Updated dependencies [5a1d031]
  - @pixerate/editor@0.227.1

## 0.167.0

### Minor Changes

- da955df: Paint with provider effects in the paint editor. `PaintEditorController.setEffectPaint({ effect, values, time })` renders a generator, overlay or title effect once at the canvas size, and dab, particle and bristle brushes then take each pixel's colour (and alpha) from it, fixed to the canvas; the Mixer Brush and pick-up brushes sample it per dab. Wet, impasto and sticker brushes refuse it with a fix, and erasers, blenders and smudges ignore it. `setColor` and `setPaint` end it, and a stroke's own `paint` can be an effect. Strokes record the effect in `stroke.paint`; `replayStrokes`, time-lapses and high-resolution exports render missing effects first (`prepareEffectPaints`, `prepareStrokeEffects`) and name the effect and provider when they cannot. New agent tool `set_effect_paint`; `list_applied_effects`, `update_effect` and `remove_effect` take the target `paint`. `PaintEffectsPanel` (React and Svelte) has a Paint placement with the effect's controls, and the `ColorPanel` paint well shows the effect's thumbnail.

### Patch Changes

- Updated dependencies [da955df]
  - @pixerate/editor@0.227.0

## 0.166.0

### Minor Changes

- 5dd1868: Keep a layer's transparency under provider filter effects in the image editor. An effect smart filter can have `preserveTransparency`. With it set, the effect's result is drawn over the layer and takes the layer's alpha, so a shader no longer fills transparent pixels. A missing value means false, so existing documents render as before.

  - `applyEffectFilter` and `updateEffectFilter` accept `preserveTransparency`. The `apply_effect` tool also takes `preserveTransparency` (default true, stored on the new filter) and `blend`. `update_effect` can change both, and `list_applied_effects` reports `preserveTransparency`.
  - `addEffectLayer` / `add_effect_layer` and `addAdjustmentLayer` / `add_adjustment_layer` take `clipped`. It clips the new layer to the layer below in the same undo step and is refused when nothing is below it. The tools return `clipped`.
  - The shared effect tools (`createEffectToolProvider`) let an editor add its own `apply_effect` and `update_effect` arguments (`applyOptions`, `updateOptions`).
  - React and Svelte `ImageProviderEffectsPanel`: each effect filter has a "Keep transparency" checkbox, and filters added from the panel keep the layer's transparency. A new "Add effect layer…" row has a "Clip to layer below" option.

### Patch Changes

- Updated dependencies [5dd1868]
  - @pixerate/editor@0.226.0

## 0.165.12

### Patch Changes

- Updated dependencies [b9cfbdd]
  - @pixerate/editor@0.225.0

## 0.165.11

### Patch Changes

- Updated dependencies [0678ee7]
  - @pixerate/editor@0.224.1

## 0.165.10

### Patch Changes

- ec0641f: Effects providers can offer camera moves: a new `camera` effect kind (and `camera` use) that moves a scene's camera instead of drawing pixels. A camera effect's summary has `camera: { role: 'transition' | 'hold', durationMs, cut? }`. Providers set `capabilities.supportsCamera` and implement `cameraView(id, { from, to, u, ms, stage }, values?)`, a synchronous, pure function returning a `CameraView` (`{ zoom, scrollX, scrollY, tilt?, turn?, roll?, perspective?, blur?, blurAngle? }`), and may implement `sampleCameraMove` to return keyframes. `checkEffectProvider` checks camera moves and lets their `createRenderer` refuse; `sampleEffectCameraMove`, `sampleCameraViews`, `isCameraView` and `effectOffered` are new helpers, and `createFakeEffectProvider({ camera: true })` adds three camera moves. `search_effects` filters by `kind: 'camera'` and reports each move's role, length and cut. The React and Svelte effect browsers leave camera moves out unless asked for the `camera` use, and their thumbnails label them "Camera".
- Updated dependencies [ec0641f]
  - @pixerate/editor@0.224.0

## 0.165.9

### Patch Changes

- Updated dependencies [9d96fad]
  - @pixerate/editor@0.223.9

## 0.165.8

### Patch Changes

- Updated dependencies [47de004]
  - @pixerate/editor@0.223.8

## 0.165.7

### Patch Changes

- Updated dependencies [fa328b7]
  - @pixerate/editor@0.223.7

## 0.165.6

### Patch Changes

- Updated dependencies [81e3e52]
  - @pixerate/editor@0.223.6

## 0.165.5

### Patch Changes

- Updated dependencies [a9eda9b]
  - @pixerate/editor@0.223.5

## 0.165.4

### Patch Changes

- Updated dependencies [32b30de]
  - @pixerate/editor@0.223.4

## 0.165.3

### Patch Changes

- Updated dependencies [c26ae65]
  - @pixerate/editor@0.223.3

## 0.165.2

### Patch Changes

- Updated dependencies [76d94ff]
  - @pixerate/editor@0.223.2

## 0.165.1

### Patch Changes

- Updated dependencies [1326174]
  - @pixerate/editor@0.223.1

## 0.165.0

### Minor Changes

- 6ae71cc: Hosts that build their own image editor sidebar from `layerPanels` now get every selection and masking panel the editor's own `ImageEditor` shows, and agents find workflow skills from discovery.

  - **Panels:** `layerPanels` adds `channels` and `paths` after `selection` for every layer and with none, and shows `mask` ("Mask & Edges") for a layer with a painted or a vector mask. Svelte's `LayerPanel` renders them: `selection` now includes Refine Edge (Check Edge, Show Last Change, Separate Subject, only uncertain areas), `channels` the Channels panel, `paths` the Paths panel, and `mask` the vector mask's soft edges and the layer's Edge Colour. Before, `mask` rendered a placeholder.
  - **Tool panels:** `imageToolPanel` maps the Pen, Path Selection and Direct Selection tools to `paths`.
  - **Playback:** `compare_selections`, the selection recipe tools, `freeze_selection` and `separate_subject` play in the Select panel, and `set_edge_*` in Layers. A test now fails when a new write tool has no playback panel.
  - **Workflow skills in discovery:** `listSkills` reads `metadata.kind` and `metadata.reference` (`SkillInfo.kind`, `SkillInfo.reference`; `parseSkillFrontmatter` returns `metadata`). `list_toolsets` lists each toolset's workflow skills as `workflows`, and `get_skill` and `pixerate-agent-tools` say to read the one that matches the job.
  - **Skill evals for agent harnesses:** the workflow skill eval runner is exported from `@pixerate/editor/tools`: `listSkillEvals`, `imageEvalFixturePixels`, `callEvalTool`, `failedEvalChecks`, `matchesEvalExpectation` and the `SkillEval` types. An app runs the same `evals/*.json` with its own agent in place of the known-good solution.

### Patch Changes

- Updated dependencies [6ae71cc]
  - @pixerate/editor@0.223.0

## 0.164.5

### Patch Changes

- Updated dependencies [de331fc]
  - @pixerate/editor@0.222.3

## 0.164.4

### Patch Changes

- Updated dependencies [d05e3aa]
  - @pixerate/editor@0.222.2

## 0.164.3

### Patch Changes

- Updated dependencies [1f0ff66]
  - @pixerate/editor@0.222.1

## 0.164.2

### Patch Changes

- Updated dependencies [36aa7fe]
  - @pixerate/editor@0.222.0

## 0.164.1

### Patch Changes

- Updated dependencies [ef9f3e9]
  - @pixerate/editor@0.221.1

## 0.164.0

### Minor Changes

- 948eb43: Live selections, a prototype of #392 item B. A selection now keeps its recipe, the steps that made it, beside its bitmap. The bitmap is still what every other command uses.

  **Recording:** each of these commands records a JSON step when it changes the selection:
  - marquees and polygons
  - the magic wand
  - Color Range and its presets
  - Select All and Inverse
  - modify
  - a plain colour refine

  A replacing shape starts a new recipe. Any other change drops the recipe, leaving the selection frozen: quick, object, subject, sky and focus selections, Quick Mask painting, loaded masks and channels, or refining with edits.

  **Editing:** `get_selection_recipe`, `edit_selection_step`, `insert_selection_step`, `remove_selection_step` and `freeze_selection` (plus the matching controller methods and `setSelectionRecipe`) change a step and replay the recipe from scratch as one undo step. Steps are checked first and nothing changes on an error.

  **Saving:** recipes are part of undo history and saved in documents.

  **Core:** `readRecipeStep`, `replaySelectionRecipe`, `describeRecipeStep` and `recipeStepSetting`.

  **React and Svelte:** `SelectionRecipePanel` (Selection steps in the Selection panel) lists the steps, edits each one's mode and main setting, removes steps and freezes.

### Patch Changes

- Updated dependencies [948eb43]
  - @pixerate/editor@0.221.0

## 0.163.0

### Minor Changes

- 0253e7d: Hybrid vector masks (#392, item 1). Each segment of a vector mask can now have its own edge, so one mask can hold sharp sides and hair:
  - **`hard`** (the default) is the path's own edge.
  - **`feather`** blurs across the curve by `radius` px.
  - **`matte`** solves a corridor from `inner` px inside to `outer` px outside the path. It uses the colour-guided filter against the layer's own pixels (the Background's come from the source image).

  Where modes meet they blend over a few pixels, with no seam. The work happens only in tiles along the path, so a 12 MP mask with soft edges renders in a few hundred ms. It's cached with the layer.

  **API changes:**
  - **Model:** `VectorMask.edges`.
  - **Core:** `hybridVectorMaskCoverage` and `validVectorMaskEdges`.
  - **Controller:** `controller.setVectorMaskEdge`.
  - **Agent tool:** `set_vector_mask_edge`. `get_vector_mask` now also returns `edges` and `segmentCount`.
  - **Other tools:** `inspect_mask_edge`, `compare_selections` and rasterizing see the hybrid coverage.

  **Saving:**
  - Edges are saved in documents.
  - They're dropped when a new path no longer has their segment.
  - PSD export bakes a hybrid mask into the pixel mask, with a warning.

  **Canvas:** Alt+Shift-click a vector mask segment with Direct Selection to cycle hard → feather → matte. Feathered segments are drawn amber and dashed, matte ones magenta.

  **React and Svelte:** a `VectorMaskEdgesPanel` in the Layers panel lists the soft edges and edits their settings.

### Patch Changes

- Updated dependencies [0253e7d]
  - @pixerate/editor@0.220.0

## 0.162.2

### Patch Changes

- Updated dependencies [11c5222]
  - @pixerate/editor@0.219.2

## 0.162.1

### Patch Changes

- Updated dependencies [7835e34]
  - @pixerate/editor@0.219.1

## 0.162.0

### Minor Changes

- 57e639d: Separate Subject (#392, item 3). The new `separate_subject` tool and `controller.separateSubject({ layerId, dilate, fill, seed, signal, onProgress })` split the selected subject from its background in one undo step:
  - **Subject layer:** a copy of the layer masked by the selection, placed on top and made active.
  - **Background plate:** a second copy with the subject's area, grown by `dilate` (default 8 px), Content-Aware Filled. With `fill: 'none'` the area is left transparent instead.
  - **Fill area channel:** an alpha channel marking the filled area, so a bad patch can be loaded and filled again.
  - **Source layer:** hidden.

  The fill is computed before anything changes, so cancelling leaves the document as it was. The same `seed` gives the same plate.

  React and Svelte add `SeparateSubjectPanel` (Separate Subject in the Refine Edge panel), with a grow amount, a fill on/off option, progress and Cancel.

  Content-Aware Fill now reports real progress while it fills, weighted by each level's size, instead of jumping from 0% to done. `contentAwareFill` takes an `onProgress` option.

### Patch Changes

- Updated dependencies [57e639d]
  - @pixerate/editor@0.219.0

## 0.161.2

### Patch Changes

- Updated dependencies [e553890]
  - @pixerate/editor@0.218.1

## 0.161.1

### Patch Changes

- Updated dependencies [ded4294]
  - @pixerate/editor@0.218.0

## 0.161.0

### Minor Changes

- 25e8142: Compare two selections (#392, item D).

  **What it does:** the new `compare_selections` tool and `controller.compareSelections(a, b, { minArea, show })` report what changed between two selections. Each of `a` and `b` can be:
  - the current selection
  - the selection a number of undo steps back (`a` defaults to one step back)
  - a saved channel
  - a layer's painted or vector mask

  **What it returns:**
  - the added and removed area, with the largest pieces and their bounds
  - the IoU
  - the coverage change, which also catches edges that only softened
  - whether the two are identical

  **On the canvas:** with `show` (the default), added area is tinted green and removed area red until the selection next changes. This is view state only, with no undo step. `controller.clearSelectionDiff()` hides it.

  **Core:** `compareSelectionMasks`, `selectionDiffPixels` and `controller.selectionFrom(source)`.

  **React and Svelte:** a "Show Last Change" button (`SelectionChangeCheck`) in the Refine Edge panel.

### Patch Changes

- Updated dependencies [25e8142]
  - @pixerate/editor@0.217.0

## 0.160.0

### Minor Changes

- 8845aa3: Smart selections report where they are unsure, and refinement can work only there (#392, item C).

  - **New results:** `select_subject`, `select_object`, `select_sky` and `quick_select` now also return:
    - `uncertainRegions`: up to 20 regions with bounds, area and confidence, least confident first
    - `uncertainCount`
    - `edgeConfidence`

    These are the stretches of the new selection's edge with no image edge under them.

  - **Core:** `controller.selectionUncertainty()` and the pure `selectionUncertainty(mask, pixels)` return the trimap's unknown band as a mask plus the regions.
  - **Refine:** `refine_selection` and `refineSelectionTo` take `regions` (rectangles) and refine only inside them, leaving the rest of the selection as it was. Regions that miss the image are rejected before anything changes.
  - **React and Svelte:** the Refine Edge panel adds "Only uncertain areas".

### Patch Changes

- Updated dependencies [8845aa3]
  - @pixerate/editor@0.216.0

## 0.159.0

### Minor Changes

- 2b2558e: Live edge colour on a cutout (#392, item 2). These are layer properties applied when compositing, so nothing is baked:
  - **Decontamination:** unmixes the old background from a soft mask edge. It uses the pixels the mask hides.
  - **Despill:** takes the old background's hue out of the edge and keeps luminance. It's a heuristic and leaves bounced light alone.
  - **Live cast:** tints the edge with what is behind the layer, sampled live, or with a fixed colour.

  API changes:
  - **Core:** a generic `LayerEdgeColor` (`layer.edge`) in the raster engine. The 8-bit and 16/32-bit compositors apply the live cast. Decontamination and despill run with the layer's own filters, over the canvas (`applyEdgeUnmix`, `despillEdge`).
  - **Controller:** `getEdgeColor` and `setEdgeColor`, which validate before changing anything and record one undo step.
  - **Agent tools:** `get_edge_color`, `set_edge_decontamination`, `set_edge_despill` and `set_edge_ambient`.
  - **Documents:** settings are saved in documents. PSD export bakes decontamination and despill into the pixels and warns that the live cast is left out.
  - **React and Svelte:** an `EdgeColorPanel` (Edge Colour in the Layers panel) with one undo step per slider drag.

### Patch Changes

- Updated dependencies [2b2558e]
  - @pixerate/editor@0.215.0

## 0.158.0

### Minor Changes

- 2e75a6a: Measure a mask's edge without looking at it (#392, item A). The new read-only `inspect_mask_edge` tool and `controller.inspectMaskEdge(target, { layerId, minArea })` report on the selection, a layer's painted mask or its vector mask:
  - `haloScore`: old background left just inside the edge
  - `edgeAlignment`: the share of the edge on strong image edges
  - `jaggedness`: outline turning beyond what closing it needs, per 100 px
  - `softFraction`
  - `holes` and `islands`
  - up to five `worst` regions, ready for `capture_view`
  - `issues` with suggested fixes, judged against `MASK_EDGE_THRESHOLDS`

  The analysis is the pure `inspectMaskEdge(mask, pixels)` in core. React and Svelte add `MaskEdgeCheck` (a Check Edge button with the scores and findings) to the Refine Edge panel. The masking workflow skill now measures the edge before and after cleanup.

### Patch Changes

- Updated dependencies [2e75a6a]
  - @pixerate/editor@0.214.0

## 0.157.0

### Minor Changes

- 1461fa9: On-canvas path editing: the Pen (`path-pen`), Path Selection (`path-select`) and Direct Selection (`direct-select`) tools edit the active path, the active shape layer or the active layer's vector mask. Drag anchors, handles and segments (each drag one undo step), select with a marquee or Shift, Alt-click to convert an anchor, Delete removes selected anchors; the Pen draws new subpaths (a new Work Path when nothing is targeted), drags out handles, closes on the first anchor and adds or deletes anchors on an existing path. Core adds `PathEditGesture`, `RenderOptions.pathEdit`, and `pathEditTarget`, `getPathEditComponents`, `setPathEditComponents` and `startWorkPath` on the controller. Both canvases route the tools and draw the overlay, the editors' Annotations tab offers them, and clicking empty space in the Paths panel deselects the path.

### Patch Changes

- Updated dependencies [1461fa9]
  - @pixerate/editor@0.213.0

## 0.156.0

### Minor Changes

- 87ab257: Content-Aware Fill can output to a duplicate layer. `output: 'duplicate-layer'` paints the fill into a copy of the layer, above it, as one undo step; this is in `content_aware_fill`, the controller (`ContentAwareFillOutput`) and the workspace's Output To.

  The workspace's sampling area can now be painted anywhere in the image. Images up to 4 MP show whole; on larger ones the view starts with room around the selection of twice its larger side, at least 256 px each way, and Expand View (`ContentAwareFillSession.expandView`) doubles it up to the whole image, keeping what was painted.

### Patch Changes

- Updated dependencies [87ab257]
  - @pixerate/editor@0.212.0

## 0.155.0

### Minor Changes

- a977596: Document paths and a Paths panel for the image editor. Paths are vector outlines kept with the document but on no layer: the Work Path, which Make Work Path traces from the selection and replaces each time until it's saved, and saved paths.

  - **What you can do with one:** load it as a selection (Shift adds, Alt subtracts), fill or stroke it on a pixel layer without touching the selection, turn it into a vector mask, rename it (renaming saves the Work Path), duplicate or delete it.
  - **Saved with the document:** paths are in undo history, `toJSON` and PSD files, as image resources 2000–2997 for saved paths and 1025 for the Work Path.
  - **UI:** `<PathsPanel>` in React and Svelte shows outline thumbnails, under Channels.
  - **Agent tools:** `list_paths`, `get_path`, `make_work_path`, `add_path`, `set_path_geometry`, `rename_path`, `duplicate_path`, `delete_path`, `fill_path` and `stroke_path`. `path_to_selection` and `add_vector_mask` take a `pathId`.
  - **Controller:** `getPaths`, `getPath`, `setActivePath`, `makeWorkPath`, `addPath`, `setPathGeometry`, `renamePath`, `duplicatePath`, `deletePath`, `loadPathAsSelection`, `fillPath`, `strokePath` and `addVectorMaskFromPath`.
  - **Other new exports:** `DocumentPath`, `pathSvgData`, `pathBounds`, `readPaths`, `serializePaths` and `readShapeComponents`.

### Patch Changes

- Updated dependencies [a977596]
- Updated dependencies [5945227]
- Updated dependencies [35d0860]
- Updated dependencies [5a0abd9]
  - @pixerate/editor@0.211.0

## 0.154.0

### Minor Changes

- 3654142: The Content-Aware Fill workspace. React and Svelte add `<ContentAwareFillWorkspace>`, which opens from "Content-Aware Fill…" in the selection options bar when something is selected.

  - **Source view:** the selection's surroundings, with the sampling area (where the fill may copy from) in green.
  - **Sampling area:** painted with the Sampling Brush (Alt subtracts), or set with the Auto and Rectangular presets.
  - **Preview:** a live preview next to the source view.
  - **Fill settings:** Seed with Try Another, Output To (new or current layer), Live Preview, and Hand and Zoom.
  - **OK and Cancel:** OK fills as one undo step; Cancel and Escape change nothing.

  The core holds the logic in `ContentAwareFillSession`. The engine's `contentAwareFill` gains `exclude`, pixels no source patch may cover. Agents get the same choice through `content_aware_fill` with `sampleRects`, `excludeRects` and `samplingChannelId`, and the tool now runs in the selection worker when there is one. Also new on the controller: the `samplingArea` option, `prepareContentAwareFill`, `previewContentAwareFill` (no changes made) and `contentAwareFillAsync`, plus the `ContentAwareFillPlan` type.

### Patch Changes

- Updated dependencies [3654142]
  - @pixerate/editor@0.210.0

## 0.153.0

### Minor Changes

- 51d0d6e: Select and Mask can output to a new document. `refine_selection` and `refineSelectionTo` gain two outputs:

  - `new-document`: the cut-out pixels on transparency.
  - `new-document-with-mask`: a copy of the layer masked by the selection.

  Both can be decontaminated. The editor builds a one-layer document the size of the image with the new `controller.documentFromSelection`, which also works on its own, and hands it to the host's document opener: the `openDocument` option or `setDocumentOpener`, a `DocumentOpener` taking `(document, { name, from })` that may return an id. The current document doesn't change and gets no undo step. The result carries `documentId`. Without an opener, these outputs are refused with the reason and hidden in the React and Svelte Refine Edge panel and the Select and Mask workspace; `canOpenDocuments` tells which applies. `REFINE_OUTPUTS` marks them with `needsDocuments`. The demo downloads the new document as a file.

### Patch Changes

- Updated dependencies [51d0d6e]
  - @pixerate/editor@0.209.0

## 0.152.0

### Minor Changes

- e3f1c08: The long selections can run in a Web Worker, and they report progress and can be cancelled. This covers Select Subject without a model, Object Selection, Focus Area, Select Sky, Quick Selection strokes and the Select and Mask preview.

  - **Using a worker:** pass a factory as the `selectionWorker` option or to `controller.setSelectionWorker`, e.g. with Vite `import SelectionWorker from '@pixerate/editor/image-editor/selection-worker?worker'` and `() => new SelectionWorker()`. The new `./image-editor/selection-worker` entry starts the worker side. Without a worker, the jobs run on the page as before.
  - **Images:** the image is sent to the worker once per pixel buffer and kept there.
  - **Progress:** the algorithms report their stages through `onProgress` (`SelectionProgress`). The controller methods accept `onProgress` and `signal`.
  - **Cancelling:** cancelling terminates the worker and rejects with an `AbortError`, leaving the selection unchanged; the next job starts a fresh worker. The agent tools pass the tool call's signal.
  - **UI:** React and Svelte show a progress bar with the current stage and a Cancel button for Select Subject, Select Sky and Focus Area. The Select and Mask workspace shows "Updating preview…" while the worker computes it.
  - **New exports:** `SelectionWorkerClient`, `startSelectionWorker`, `runSelectionJob`, `serializeMask`, `deserializeMask`, `controller.runSelectionJob` and `hasSelectionWorker`, and the types `SelectionJob`, `SelectionJobResult`, `SelectionWorkerLike`, `SelectionWorkerFactory`, `SerializedMask` and `SelectionProgress`.

### Patch Changes

- Updated dependencies [e3f1c08]
  - @pixerate/editor@0.208.0

## 0.151.0

### Minor Changes

- 68bee37: The Select and Mask workspace. React and Svelte add `<SelectAndMaskWorkspace>`, a full-window workspace that opens from a "Select and Mask…" button in the selection options bar.

  - **Tools:** Quick Selection, Refine Edge Brush, Brush, Object Selection, Lasso, Hand and Zoom.
  - **Views:** Onion Skin, Marching Ants, Overlay, On Black, On White, Black & White and On Layers, with Photoshop's keys (O, M, V, A, T, K, Y and F to cycle), opacity, Show Edge (J) and Show Original (P/X).
  - **Settings:** Real-Time Refinement, High Quality Preview, edge detection and refinement, Output To, Decontaminate Colors and Remember Settings.
  - **Preview:** a live preview on a copy reduced to 1024 px.

  OK runs the same `refineSelectionTo` call an agent makes, as one undo step. Cancel and Escape change nothing, and Ctrl/⌘+Z undoes a stroke inside the workspace. The core holds the logic in a framework-free `SelectAndMaskSession`, which manages settings, strokes, the preview, view rendering, keys and commit. `RefineEdit` gains `lasso` and `object` kinds, so every workspace tool has an agent equivalent in `refine_selection` `edits`. New exports: `SelectAndMaskSession`, `SELECT_AND_MASK_VIEWS`, `SELECT_AND_MASK_TOOLS`, `DEFAULT_SELECT_AND_MASK_SETTINGS`, `forgetSelectAndMaskSettings` and the `SelectAndMaskSettings`, `SelectAndMaskView` and `SelectAndMaskTool` types.

### Patch Changes

- Updated dependencies [68bee37]
  - @pixerate/editor@0.207.0

## 0.150.0

### Minor Changes

- 5de591a: The Select and Mask workspace's strokes as data, plus object-aware refinement. `refine_selection` and `refineSelectionTo` take `edits`, which are applied in order before refining:

  - `quick-select`: grows to the region's edges.
  - `brush`: paints the selection in or out with a round brush, with a `hardness` setting.
  - `refine-brush`: marks hair or fur so the edge is re-estimated there, even beyond the radius. This uses a new `band` input to `refineCoverage` and `refineSelection`.

  With edits, refining can start from an empty selection. `refineMode: 'object'` asks the host segmentation model for the object in the selection's bounds and refines from its outline, kept to near the selection. The result reports `refineMode`. React and Svelte add an Object aware option to the Refine Edge panel when a model is set; the brushes get their UI in the workspace. New exports: `applyRefineEdits`, `brushStrokeMask`, `REFINE_EDIT_KINDS` and the `RefineEdit` type.

### Patch Changes

- Updated dependencies [5de591a]
  - @pixerate/editor@0.206.0

## 0.149.0

### Minor Changes

- 82e4c37: Select and Mask outputs and Decontaminate Colors. `refine_selection` and `controller.refineSelectionTo(params, output, { layerId, decontaminate })` refine the selection and put the result in one of four places, as one undo step:

  - `selection`: the refined selection (the default).
  - `layer-mask`: a mask on the layer, then deselect.
  - `new-layer`: Layer via Copy, with the source layer hidden.
  - `new-layer-with-mask`: a masked copy of the layer, with the source layer hidden.

  Decontaminate Colors (`decontaminate` 0..100, new-layer outputs only) replaces the old background's colour in soft edges with the subject's own colour. Edge pixels that are mostly subject are unmixed using the local background colour; ones that are mostly background take the subject's local colour. The colours are read from the source layer. The Refine Edge panel in React and Svelte has Output to and Decontaminate colors controls. New exports: `decontaminateColors`, `REFINE_OUTPUTS` and the `RefineOutput` and `RefineOutputResult` types.

### Patch Changes

- Updated dependencies [82e4c37]
  - @pixerate/editor@0.205.0

## 0.148.3

### Patch Changes

- Updated dependencies [a092150]
  - @pixerate/editor@0.204.0

## 0.148.2

### Patch Changes

- Updated dependencies [8a96fa6]
  - @pixerate/editor@0.203.0

## 0.148.1

### Patch Changes

- Updated dependencies [453eef5]
  - @pixerate/editor@0.202.0

## 0.148.0

### Minor Changes

- 7bb43e3: Select › Sky for the image editor. Each pixel is scored on colour (blue, or bright and grey when overcast), smoothness and height in the frame. The sky is grown down from the top rows through high-scoring pixels without crossing an edge, patches of the same colour seen through gaps are added, and the edge is fitted with the colour guided filter. React and Svelte have a Select Sky button in the selection options bar. Agents use `select_sky` (`threshold`, `softness`, `mode`), which returns a note when no sky is found. New exports: `findSky`, `controller.selectSky` and `SkyCommandOptions`.

### Patch Changes

- Updated dependencies [7bb43e3]
  - @pixerate/editor@0.201.0

## 0.147.0

### Minor Changes

- baf2e9d: Select › Focus Area for the image editor: selects the parts of the image that are in focus. It measures the local energy of the Laplacian above the image's measured noise floor, splits it into in and out of focus (Otsu, moved by In-Focus Range), closes small gaps, and fits the edge to the image with the colour guided filter. The selection options bar in React and Svelte has a Focus Area section with In-focus range, Image noise level and Soften edge. Agents use `select_focus_area` (`range`, `noise`, `softness`, `mode`), which also returns the noise level it measured. New exports: `focusArea`, `workPlanes`, `workLuma`, `softMaskToSelection`, `controller.selectFocusArea` and `FocusAreaCommandOptions`. Reduced copies of an image are now cached per size.

### Patch Changes

- Updated dependencies [baf2e9d]
  - @pixerate/editor@0.200.0

## 0.146.0

### Minor Changes

- 30e01c6: Select Subject works without a segmentation model. `selectSubject()` then finds the subject that stands out most, classically: SLIC superpixels, saliency (how unlike the image's border each patch is, times its local contrast, with a mild centre preference), Otsu's threshold, then GrabCut along the edges. A description can't choose the subject this way, so the result says `method: 'saliency'` with a note. With a model, nothing changes except that the result now includes `method: 'model'`. The Select Subject button is always in the selection options bar in React and Svelte; the description field shows only when a model is set.

  The `select_subject` agent tool is now one of the selection tools in `createImageEditorToolProvider` and is always listed. `target` is required only when a model is set, and there's a new `enhanceEdge` option. `createImageSegmentationToolProvider` is deprecated and lists no tools, so a host that registers both providers doesn't get the tool twice. New exports: `findSubject`, `slicSuperpixels`, `superpixelSaliency`, `otsuThreshold`, `grabCutLabels` and `keepMainPieces`.

### Patch Changes

- Updated dependencies [30e01c6]
  - @pixerate/editor@0.199.0

## 0.145.0

### Minor Changes

- 9d03dd6: Object Selection for the image editor: drag a box loosely around an object, or click on it, and the object is selected. GrabCut fits colour models (mixtures of five Gaussians) to the object and its background, then relabels pixels with a graph cut along edges, and repeats until the labels settle. It runs on the same reduced copy as Quick Selection and is scaled back up with an anti-aliased edge. Sample all layers and Auto-enhance are in the selection options bar in React and Svelte. Agents use `select_object` with `rect` or `point`. New exports: `selectObjectIn`, `ColorGmm`, `smoothnessWeights`, `controller.selectObject` and `SelectObjectCommandOptions`. The shared reduced-copy code moved to `selection/segment/work.ts`; its exports are unchanged.

### Patch Changes

- Updated dependencies [9d03dd6]
  - @pixerate/editor@0.198.0

## 0.144.0

### Minor Changes

- b9e2028: Quick Selection for the image editor. Each brush stroke grows into the region it is painted on, out to its edges: a graph cut (Boykov–Kolmogorov max-flow) on a copy reduced to 512 px, with colour models of the stroke and its surroundings, then scaled back up with the edge anti-aliased at full size. With New and a selection already there, strokes add; Alt subtracts. Size, Sample all layers and Auto-enhance are in the selection options bar in React and Svelte. Agents use `quick_select` (`strokes`, `size`, `mode`, `sampleAllLayers`, `enhanceEdge`), one undo step for all its strokes. New exports: `GridGraph`, `quickSelectStroke`, `workImage`, `controller.quickSelect` and `QuickSelectCommandOptions`.

### Patch Changes

- Updated dependencies [b9e2028]
  - @pixerate/editor@0.197.0

## 0.143.1

### Patch Changes

- Updated dependencies [8624806]
  - @pixerate/editor@0.196.0

## 0.143.0

### Minor Changes

- bd36d56: Magnetic Lasso for the image editor. The outline follows the edges of the image (live-wire: gradient, Laplacian zero-crossings and edge direction, whichever side is darker) from the last anchor to the pointer, and places anchors as it goes. Width, Contrast and Frequency are in the selection options bar in React and Svelte. Agents get the same with `select_polygon` `snapToEdges: { width, contrast }`, which snaps a rough outline to the edges. New exports: `EdgeMap`, `snapToEdge`, `liveWire`, `snapPolygonToEdges`, `simplifyPixelPath`, `magneticAnchorSpacing` and `controller.snapToEdges`.

### Patch Changes

- Updated dependencies [bd36d56]
  - @pixerate/editor@0.195.0

## 0.142.1

### Patch Changes

- Updated dependencies [d923ddc]
  - @pixerate/editor@0.194.0

## 0.142.0

### Minor Changes

- d21fbe3: Vertical writing in the shared text layout. Type layers and vector text nodes take `orientation: 'vertical'`: lines become columns running top to bottom, stacked right to left; CJK stands upright, Latin and other horizontal scripts turn 90° clockwise unless styled `upright`. Layout uses the font's `vhea` / `vmtx` (and `VORG`) metrics and `vert` alternates when the outline shaper has them (the OpenType reader now parses them), falling back to the ascent and descent, turned brackets and corner punctuation nudged to the upper right. Caret, hit testing, selection and arrow keys run down the columns (`caretAt(...).from` / `to`, `textSelectionQuads`, `textArrowStep`, `textLineMove`). PSD type imports and exports `Ornt` `Vrtc` (and upright Latin through `BaselineDirection`) so vertical type round-trips, as do JSON and SVG. New agent tools `set_text_orientation` and `vector.setTextOrientation`, an `orientation` option on `add_text_layer`, `textOrientation` on `vector.addText`, and an `upright` style field. React and Svelte `TypeOptionsBar` and `VectorTextPanel` gain Horizontal / Vertical and Upright Latin controls.

  The Vertical Type Mask (`selectTextShape` with `orientation: 'vertical'`, `select_text_shape`) now uses this layout instead of stacking characters into one centred column: (x, y) is the top of the first column, line breaks start new columns, a box is allowed, and Latin turns sideways as it does in Photoshop.

### Patch Changes

- Updated dependencies [d21fbe3]
  - @pixerate/editor@0.193.0

## 0.141.0

### Minor Changes

- c3b9c8d: Type masks. `selectTextShape` (the Horizontal and Vertical Type Mask) selects the shape of text laid out as `addTextLayer` would place it (font, size, weight, tracking, box, rotation), combined by mode, with feather and anti-aliasing, without adding a layer, as one undo step. It works with any text shaper, because it uses the drawn glyphs' coverage rather than their outlines. Vertical type masks stack the characters in one column centred on the click; real vertical text layout is a follow-up in the shared text module. New agent tool `select_text_shape`. The selection tools gain `type` and `type-vertical` (a click places the text), with `typeText`, `typeSize` and `typeFamily` options, and the React and Svelte `SelectionOptionsBar` show Type Mask and Vertical Type Mask with text, size and font fields.

### Patch Changes

- Updated dependencies [c3b9c8d]
  - @pixerate/editor@0.192.0

## 0.140.0

### Minor Changes

- 313b60f: Selections ⇄ paths. `selectionToPath` (Make Work Path) traces the selection's outline into closed Bézier subpaths in document pixels, holes included (fill even-odd), within `tolerance` px (default 0.5), with square corners kept square. It returns compact SVG path data. `pathToSelection` (Make Selection) fills a path into the selection by mode, with feather and anti-aliasing. `addVectorMask(id, 'selection')`, the agent tool `add_vector_mask` `from: "selection"`, and a new Layers panel menu item "Add Vector Mask from Selection" turn the selection into a sharp, editable vector mask. New agent tools: `selection_to_path` (read-only) and `path_to_selection`. Lower level: `selectionToSubpaths`, `subpathsToSvgPath`, and `traceField` (now exported) with `squareCorners`. `getVectorMask` bounds now measure the curves rather than their handles.

### Patch Changes

- Updated dependencies [313b60f]
  - @pixerate/editor@0.191.0

## 0.139.0

### Minor Changes

- e40e913: Vector masks (Layer › Vector Mask). Any layer except a shape layer can have a path that reveals it and stays sharp at any size: `vectorMask` on the layer holds shape components (live shapes or Bézier subpaths in document pixels) with `inverted`, `enabled`, `linked`, `density` and `feather`. The compositor multiplies it with the raster mask, so both apply. A linked vector mask moves with its layer and follows Free Transform, flips, 90° turns and warps. It is saved in the document JSON, and PSD files now keep vector masks on pixel, type, smart object, group and adjustment layers instead of dropping them. Density and feather are read from PSD but not written yet. Controller: `addVectorMask`, `setVectorMaskPath`, `setVectorMaskProps`, `removeVectorMask`, `rasterizeVectorMask`, `selectionFromVectorMask` and `getVectorMask`. Agent tools: `get_vector_mask`, `add_vector_mask`, `set_vector_mask_path`, `set_vector_mask_properties`, `rasterize_vector_mask` and `remove_vector_mask`, and `load_selection_from_mask` takes `source: "vector"`. `list_layers` summarises each layer's vector mask. The React and Svelte `LayersPanel` show a vector mask thumbnail (Ctrl/⌘-click loads the path as the selection, Shift-click turns it off) and menu items to add (Reveal All / Hide All), disable, rasterize and delete one.

### Patch Changes

- Updated dependencies [e40e913]
  - @pixerate/editor@0.190.0

## 0.138.0

### Minor Changes

- a3ca1b2: Mask views, as in Photoshop. Alt-click a layer's mask thumbnail to show the mask alone in grey, and Alt+Shift-click it (or press the backslash key) to show what it hides as a red overlay over the image; do the same again to go back. `setMaskView` / `getMaskView` on the controller (view state: no undo step, not saved), `handleMaskViewKey` for hosts, and the agent tool `set_mask_view`. `capture_view` draws the mask view when `includeOverlays` is true, so an agent can check a mask. The React and Svelte `LayersPanel` mark the shown mask in its thumbnail's label.

### Patch Changes

- Updated dependencies [a3ca1b2]
  - @pixerate/editor@0.189.0

## 0.137.1

### Patch Changes

- Updated dependencies [2760ba2]
  - @pixerate/editor@0.188.0

## 0.137.0

### Minor Changes

- 3fb84ba: Save and load selections and masks as image files. `exportMaskImage` writes the selection, an alpha channel or a layer's painted mask as a full-size greyscale PNG (white = selected; `invert`, `maxSide`), encoded in code so it works without a canvas, and `loadChannelFromImage` reads a mask image of any size into a new alpha channel. New agent tools `export_mask_image` (read-only) and `load_channel_from_image`. The React and Svelte `ChannelsPanel` gain Import… (a file into a new channel named after it) and Export PNG (the active channel, else the selection), built on the framework-free `openMaskFile` and `downloadMaskImage`. The image editor skill's painting detail moved to `references/painting.md`.

### Patch Changes

- Updated dependencies [3fb84ba]
  - @pixerate/editor@0.187.0

## 0.136.0

### Minor Changes

- 20aa672: Image editor: alpha channels (saved selections) and an editable Quick Mask.

  - **Alpha channels:**
    - `state.channels` holds `AlphaChannel { id, name, mask, color, opacity, indicates, visible }`. Channels are part of undo history and are saved in `toJSON` (RLE, like the selection).
    - Controller: `saveSelection`, `loadSelectionFromChannel`, `setChannelProperties`, `duplicateChannel`, `deleteChannel`, `getChannels` and `describeChannels`.
    - Visible channels draw as their tint (`QuickMaskStyle.indicates` covers the selected or masked area).
    - Agent tools: `list_channels`, `save_selection`, `load_selection_from_channel`, `set_channel_properties`, `duplicate_channel` and `delete_channel`.
  - **PSD:** alpha channels are written and read as extra merged-image planes, with their names (resources 1006 and 1045) and colour, opacity and what the colour indicates (1077). `PsdImportResult.alphaChannels` and `PsdExportInput.alphaChannels` carry them.
  - **Quick Mask mode:**
    - `setQuickMaskMode(on)` / `quickMaskEditing`, and the tool `set_quick_mask`.
    - While it is on, `paint_stroke`, `fill_pixels`, `clear_pixels`, `stroke_selection` and the retouch tools, called without a layer, paint the selection itself through the new `quick-mask` paint target. White selects and black deselects, and each edit is one undo step.
    - An empty selection shows fully tinted.
    - Q toggles the mode on the canvas (`handleQuickMaskKey`, and in `handlePaintShortcut`).
  - **React and Svelte:** a new `ChannelsPanel` in the Select & Mask tab.
    - It has thumbnails and an eye to show each channel.
    - A click loads a channel (Shift adds, Alt subtracts); a double-click renames it.
    - Buttons: Save Selection, Add to Channel, Duplicate, Delete and Quick Mask.
  - **Skills:** both image skills cover channels and Quick Mask.

### Patch Changes

- Updated dependencies [20aa672]
  - @pixerate/editor@0.186.0

## 0.135.0

### Minor Changes

- 966e27e: Image editor: operations that respect the selection.

  - **Adjustment layers and filters follow the selection:**
    - `AdjustmentLayerInit.useSelection` masks a new adjustment layer by an active selection. It defaults to false in the API for compatibility. The `add_adjustment_layer` tool and the panels pass true, and the result says `masked`.
    - `applyEffectFilter` and `addSmartFilter` take `useSelection`, which sets the smart filter mask from the selection in the same undo step. `apply_effect` always does this; `add_smart_filter` does unless `useSelection: false`.
  - **Edit › Stroke:** `strokeSelection({ width, location })` and `selectionRing`, built from the exact distance transform. Tool `stroke_selection`.
  - **Crop to the selection:** `cropToSelection()` and the tool `crop_to_selection`.
  - **Content-Aware Fill of the selection:** `contentAwareFill({ output, sampleRadius, seed })`, which reuses the PatchMatch fill from Spot Healing. It is deterministic for a seed and works on 8-bit documents only. Tool `content_aware_fill`.
  - **Pixel clipboard:**
    - `copyPixels({ merged })`, `cutPixels`, and `pastePixels(mode)` with modes `new-layer`, `in-place`, `into` and `outside`.
    - `getClipboard` / `setClipboard`.
    - Tools `copy_pixels`, `cut_pixels` and `paste_pixels`. Paste Into and Cut are each one undo step.
  - **Select-mode shortcuts:** `handleSelectionShortcut` handles Ctrl/⌘ C (with Shift, Copy Merged), X, V (with Shift, in place; with Alt+Shift, into), D, Shift+D and Shift+I. The React and Svelte canvases route these keys.
  - **`SelectionOptionsBar`:** Stroke with a width and location, Crop to Selection, Content-Aware Fill, Copy, Copy Merged, Cut, Paste, Paste in Place, Paste Into and Paste Outside.
  - **Skills:** `pixerate-image-editor` documents the tools, and its Free Transform guidance moves to `references/free-transform.md`. `pixerate-image-selection-masking` gains recipes for removing an object, outlining a cutout, cropping to a subject and pasting into a shape.

### Patch Changes

- Updated dependencies [966e27e]
  - @pixerate/editor@0.185.0

## 0.134.0

### Minor Changes

- 6fde02b: Image editor selections: one agent tool per operation, Color Range presets and tool, and a selection-masking workflow skill.

  - New agent tools: `select_all`, `deselect`, `invert_selection`, `select_rect`, `select_ellipse`, `select_polygon`, `magic_wand` (with `distance`), `select_color_range` (samples or a preset, `fuzziness`, `localized`, `invert`), `load_selection_from_image`, `load_selection_from_mask` and `set_selection_display`. `select_region` and `select_by_color` still work but are deprecated and will be removed in the next minor release.
  - Core: `colorRangePreset` / `skinToneRange` and `COLOR_RANGE_PRESETS`, `controller.selectColorRangePreset`, `invert` on selection commands, `controller.setSelectionDisplay` / `getSelectionDisplay` (`'ants' | 'quickMask' | 'none'`), `invert` on `selectionFromLayerMask`, and `maskThumbnailClick`.
  - `SelectionGesture` and `SelectionToolOptions`: a `range` (Color Range) tool, where a click samples a colour, Shift-click adds one and Alt-click removes one; `feather`, `fuzziness`, `localized` and `rangeInvert` options.
  - React and Svelte: `SelectionOptionsBar` gains the wand's colour distance, a Feather field, Color Range options and presets, and an Ants / Quick Mask / Hidden display switch (new `selectionDisplay` prop). In `LayersPanel`, Ctrl/⌘-click on a mask thumbnail loads the mask as the selection (with Shift to add, Alt to subtract).
  - Skills: new workflow skill `pixerate-image-selection-masking`; `pixerate-image-editor` documents the new tools.

- cee9b4f: Image editor: the simple selection tools Photoshop has and we lacked.

  - **Polygonal lasso** (`polygon` tool in `SelectionGesture`):
    - Click to add corners. Shift snaps to 45°. Drag for a free-hand stretch.
    - Double-click, Enter or a click on the first corner closes it. Backspace removes a corner and Escape cancels (`gesture.key`).
    - The React and Svelte canvases route the keys and keep the outline showing between clicks.
  - **Single row and column marquees** (`row` / `column` tools), `controller.selectLine` and the agent tool `select_line`.
  - **Reselect:** `controller.reselect` / `canReselect` and the tool `reselect`.
  - **Grow and Similar, by colour:**
    - `growSelection` / `selectSimilar` in core, the same on the controller, and the tools `grow_selection` / `select_similar`.
    - The distance-based operation is now called Expand / Contract: `modify_selection` `op` takes `expand` / `contract`, and `grow` / `shrink` still work as aliases.
  - **Select a layer's pixels:**
    - `controller.selectLayerTransparency`, the tool `select_layer_transparency` and `layerThumbnailClick`.
    - Ctrl/⌘-click a layer thumbnail in `LayersPanel`, with Shift to add and Alt to subtract.
    - A "Select Layer Pixels" item in the layer menu.
  - **New mask sources:** `addLayerMask` and `add_layer_mask` take `from: 'hide-selection'` and `'transparency'`. The layer menu gets "Add Mask Hiding Selection" and "Add Mask from Transparency".
  - **Options bar:** Reselect, Grow and Similar buttons, Expand and Contract labels, and a hint for the polygonal lasso.
  - **Skills:** `pixerate-image-editor` and `pixerate-image-selection-masking` cover the new tools.

### Patch Changes

- Updated dependencies [6fde02b]
- Updated dependencies [cee9b4f]
  - @pixerate/editor@0.184.0

## 0.133.3

### Patch Changes

- Updated dependencies [729335f]
  - @pixerate/editor@0.183.0

## 0.133.2

### Patch Changes

- Updated dependencies [99db240]
  - @pixerate/editor@0.182.0

## 0.133.1

### Patch Changes

- Updated dependencies [44c2095]
  - @pixerate/editor@0.181.0

## 0.133.0

### Minor Changes

- 900847a: Image editor selections:

  - Marching ants stay one screen pixel wide when a host shows the canvas zoomed by a CSS transform (`hostScale`); they were drawn one CSS pixel wide, so a scaled studio drew them several pixels thick. The draft lasso path gets the same fix.
  - The ants march: `startMarchingAnts(tick)` steps `RenderOptions.antsOffset` every `MARCHING_ANTS_STEP_MS` (standing still under `prefers-reduced-motion`), and the Svelte and React `ImageEditorCanvas` run it while a selection shows.
  - `select_region` takes `shape: 'polygon'` with `points` (the lasso), so agents can select a subject's contour instead of its bounding box; `layer_via_copy` says the new layer takes the selection's shape.
  - `layerPanels` offers the Selection panel with any layer active, not only with none.
  - Select › Subject: a pluggable `SegmentationProvider` (`segmentation` option / `setSegmentationProvider`) and `ImageEditorController.selectSubject(target, { mode, maxSegments })`. It sends the flattened image and a description, then selects the outlines the provider returns (polygons, or whole-image masks of any size) as one undo step. `createImageSegmentationToolProvider(controller)` adds the `select_subject` agent tool, which is listed only while a provider is set. `SelectionOptionsBar` (Svelte and React) shows a subject field and a Select Subject button when a provider is set. `segmentToSelection` / `segmentsToSelection` are exported.

### Patch Changes

- Updated dependencies [900847a]
  - @pixerate/editor@0.180.0

## 0.132.0

### Minor Changes

- 9c65fc4: Image editor: the selected-layer frame and Free Transform now show a rotate handle on a stem above the top edge, like the vector editor's selection box. Dragging it rotates about the reference point (Shift snaps to 15°). The handle sits a fixed 24 screen pixels out (`TRANSFORM_ROTATE_HANDLE_OFFSET`), follows the frame as it turns, stays outside flipped frames, and is hidden in Warp mode. `TransformOverlay` gains `rotate`, `TransformHandle` gains `'rotate'`, and `quadFrameOverlay` takes an optional `rotateOffset`. Dragging outside the frame still rotates as before.

### Patch Changes

- Updated dependencies [9c65fc4]
  - @pixerate/editor@0.179.0

## 0.131.0

### Minor Changes

- 68204f0: Layer styles (drop shadow, stroke, glow…) are now part of Layer Properties, and Effects means provider effects only. `layerPanels()` no longer returns the `effects` (Layer Effects) or `smart-filters` panels, with or without an effects provider. The `properties` panel holds the layer's Layer Style, and Svelte's `<LayerPanel panelId="properties">` renders it for every layer except adjustment layers. `<ImageProviderEffectsPanel>` (React and Svelte) shows an effect layer's controls and the layer's filters, added with an "Add filter…" button. It no longer lists or adds layer styles. `<LayerEffectsPanel>` is titled "Layer Style", and its menu is labelled "Add style". `LayerPanel` still renders the `effects` and `smart-filters` ids for hosts that ask for them directly. Agent tools are unchanged.

### Patch Changes

- Updated dependencies [68204f0]
  - @pixerate/editor@0.178.0

## 0.130.3

### Patch Changes

- e1f0fe0: The effect layer frame slider keeps working through a whole drag. `effectDescriptionOf` reloaded (and cleared) the effect's description on every edit of the layer, which took the frame controls off the page mid-drag; it now reloads only when the provider or the effect id changes.

## 0.130.2

### Patch Changes

- Updated dependencies [bdc2130]
  - @pixerate/editor@0.177.1

## 0.130.1

### Patch Changes

- Updated dependencies [17663ce]
  - @pixerate/editor@0.177.0

## 0.130.0

### Minor Changes

- 9de2389: Effect layers: transparent backgrounds, still frames or animation, changing the effect, and one Effects panel.

  - Effects contract: `EffectSummary.backgroundOpacity` names a 0–1 control that fades the effect's own background (checked by `checkEffectProvider`). `addEffectLayer` sets it to 0 when the layer has others below it, unless `values` set it; the fake gradient has one (`opacity`).
  - `updateEffectLayer(id, { effect })` changes an effect layer's effect in one undo step (its defaults plus `values`; a name the user gave is kept).
  - Effect layers are a still frame (`time`) or play in an animation (`animate: { duration }`, saved with the document). `getAnimation()` reports the animating layers and the animation's length; `renderAnimationFrame(time)` renders the document at a time into it without changing it. `effectLayerTiming` gives the panels' view.
  - Agent tools: `add_effect_layer` takes `animate`; new `set_effect_layer` changes an effect layer's effect, frame or animation.
  - One Effects panel (`ImageProviderEffectsPanel`): an effect layer's effect (Change…, Rasterize), Still frame / Animate with a frame scrubber and length, and its controls; then the layer's filters and layer styles, added from one Add menu. `layerPanels(layer, { effects: true })` no longer lists Layer Effects or Smart Filters separately, and no longer shows Effects with no layer selected: new effect layers come from the layers panel. `LayerEffectsPanel` takes `heading={false}` to drop its own title and Add menu.
  - Fix: effect controls whose schema is an `anyOf` (Flair's colours: sRGB channels or a CSS string) were left out of `effectParameterFields`, so effect panels showed no colour controls; they are now edited as the shape of their default.

### Patch Changes

- Updated dependencies [9de2389]
  - @pixerate/editor@0.176.0

## 0.129.0

### Minor Changes

- 6f4da8b: Image editor panels take the host's own colour control. `ImageEditorControls` gains `Color` (`ImageColorProps`: `value`, `label`, `alpha`, `disabled`, `onChange`/`oninput`, `onStart`/`onEnd`), used for every colour well in the image editor (brush FG / BG, shape fill and stroke, text colour, layer-effect colours, photo filter and black & white tint, annotation colour); without one they stay native colour inputs. Parameter panels gain a matching `color` slot (`ParameterColorProps`), and `imageEditorParameterComponents` maps the host's `Color` to it, so effect-parameter colours use the host's picker too.

## 0.128.5

### Patch Changes

- e0fd35c: Effect parameter controls: commit typed values on Tab and native `change` as well as blur and Enter, and revert a refused edit every time it is retried. Theme the inputs, selects, buttons and sliders with `--pixerate-parameter-*` tokens (`input-bg`, `input-fg`, `select-bg`, `select-fg`, `button-fg`, `border`, `accent`), defined once in core as `parameterThemeStyles` / `parameterThemeStyleText`. Hosts can pass their own `input`, `slider` and `select` through a `components` prop or `ParameterComponentsProvider` / `setParameterComponents`. The image editor's host `Range` / `Select` are used for effect parameters, with values kept as their original types (`matchParameterOptionValue`).
- Updated dependencies [e0fd35c]
  - @pixerate/editor@0.175.0

## 0.128.4

### Patch Changes

- Updated dependencies [01baa4c]
  - @pixerate/editor@0.174.1

## 0.128.3

### Patch Changes

- 4d75a85: Chart tooltips fall back to `--background` / `--foreground` when the host defines only one of `--popover` and `--popover-foreground`, so the text stays readable in dark themes that leave `--popover-foreground` out.

## 0.128.2

### Patch Changes

- 767f494: Add shared `@pixerate/markdown-conformance` package containing Markdown editing fixtures and format-command manifest.
  Expose `createFormatCommands` and `formatCommandsFor` across `@pixerate/editor`, `@pixerate/editor-react`, and `@pixerate/editor-svelte` with full cross-framework parity and schema validation.
- Updated dependencies [767f494]
  - @pixerate/editor@0.174.0

## 0.128.1

### Patch Changes

- Updated dependencies [f76d71c]
  - @pixerate/editor@0.173.0

## 0.128.0

### Minor Changes

- fb070dd: Chart tooltips. `<ChartCanvas tooltip>` shows the bar, point or slice under the pointer, and `tooltip="category"` shows every series anywhere in a bar, line or area chart's category band. Values are written with the series or axis format, with shares on 100% stacked and pie charts. Pass `renderTooltip` (React) or a `tooltipContent` snippet (Svelte) for custom content. The tooltip hides while a point is dragged. Core adds `chartTooltipAt`, `chartTooltipFor`, `sameChartTooltip`, `chartCategoryAtPoint` and `ChartScene.categoryScale`, and the chart tool provider adds a read-only `get_chart_tooltip` tool.
- fb070dd: **Breaking for rich-text users:** TipTap, ProseMirror and markdown-it are now optional peer dependencies instead of dependencies, so apps that only use charts, spreadsheets, canvases, images or the other subpath entries no longer install them. Apps that use rich text or prompts (the root entries, and core's `/extensions`, `/serializers`, `/agent` and `/compare`) must install them; each package README has the install line. `@tiptap/core`, `@tiptap/pm` and `@tiptap/react` are optional peers too.

### Patch Changes

- Updated dependencies [fb070dd]
- Updated dependencies [fb070dd]
  - @pixerate/editor@0.172.0

## 0.127.1

### Patch Changes

- 23e0bd8: `ImageEditorCanvas` pans by the distance the pointer moves on screen when its host is scaled (e.g. an expanded studio inside a zoomed-out canvas), instead of overshooting by the host's scale.

## 0.127.0

### Minor Changes

- e9076b2: Effect layers and provider effects for hosts that build their own layer UI. `newLayerOptions` offers an "Effect Layer…" option (`pick: 'effect'`) when the editor has an effects provider, and `addLayerOfKind(controller, 'effect', { effect })` adds it. `layerPanels(layer, { effects: true })` includes a `provider-effects` panel, also with no layer active, which Svelte's `LayerPanel` renders as `ImageProviderEffectsPanel`. `EFFECT_LAYER_USES` names the effect uses an effect layer draws.

### Patch Changes

- Updated dependencies [e9076b2]
  - @pixerate/editor@0.171.0

## 0.126.0

### Minor Changes

- eee1ff2: Image editor overlay chrome keeps its size on screen under a host's CSS zoom. `measureCanvasViewport()` returns `hostScale` (screen pixels per CSS pixel from transforms on the element), and the new `RenderOptions.hostScale` draws the crop and Free Transform frames and handles, the brush cursor, the clone source marker and the text caret that much smaller. `ImageEditorCanvas` (React and Svelte) passes it, so the handles of a canvas inside a zoomed canvas node no longer grow with the zoom. The crop and transform handles are also a little smaller (8px instead of 10px) and the transform frame thinner.

  Svelte `ImageEditorCanvas` takes `panMode`: a host's hand tool, where a primary drag pans the view in every mode (as holding Space does) and the canvas's own gestures pause, with a grab cursor.

### Patch Changes

- Updated dependencies [eee1ff2]
  - @pixerate/editor@0.170.0

## 0.125.0

### Minor Changes

- 852d68c: Agent playback: staged changes. A plan can put `stage` steps after its `commit`: the handler then starts at `commit` while the cursor keeps playing, and each `stage` step lets one `await context.stage?.()` in the handler through (`ToolCallContext.stage`, absent without playback). A tool that adds several things (swatches, a row of nodes) adds them one by one as the cursor reaches each.

  Image editor: the Free Transform overlay (and transform mode's layer frame) is drawn like the crop box, with a white frame, the crop's white handles edged in blue and a small reference point instead of the large crosshair.

  Image editor panels take the host's own form controls. `setImageEditorControls({ Checkbox, Range, Select })` (Svelte) and `<ImageEditorControlsProvider controls={...}>` (React) make the panels' checkboxes, range sliders and dropdowns (`ControlSlider`, canvas size, layer effects, brush, shape, selection and adjustment layer panels) render the host's components; any not given stay plain inputs. The wrappers `ImageCheckbox`, `ImageRange` and `ImageSelect` are exported.

  Svelte `LayerPanel`: the panels follow the controller (the active layer's name, opacity and kind update after each change, not only when the panel mounts), and the Properties opacity slider works in the control's 0–1 range (it set opacity to 1% or less before).

### Patch Changes

- Updated dependencies [852d68c]
  - @pixerate/editor@0.169.0

## 0.124.1

### Patch Changes

- 7dd63d6: Effect authoring previews no longer go stale or blank for some effects (#359).

  - `createEffectAuthoringSession` starts the playhead at half the effect's length, as catalog thumbnails do, so entrance-style effects and transitions open on a frame that shows them. Pass the new `startTime` option to start elsewhere.
  - When `createPreview` cannot make a pixel renderer (for example a vector effect the provider only draws as SVG), the session records why in the new `EffectAuthoringState.previewError`. `effect_authoring_describe` returns it with the playhead `time`, and `effect_authoring_view` refuses with that reason instead of capturing a blank frame.
  - `EffectAuthoringEditor` (React and Svelte) clears the canvas when the session changes, catches preview and frame failures instead of leaving an unhandled rejection, and shows the reason over the preview while parameters, keyframes and the timeline stay usable.

- Updated dependencies [7dd63d6]
  - @pixerate/editor@0.168.0

## 0.124.0

### Minor Changes

- a38ff4a: Chart editor: choropleth maps, for parity with Ursula's chart documents. The new `choropleth` type shades the regions of a registered map (`map`, default `europe`) by the first series, in `mapSteps` equal classes (breaks rounded for the legend) or at `mapThresholds`; categories name regions by ISO alpha-3 code or by name, unmatched ones are reported, regions without data are grey, microstates get markers, and the class legend and the map's credit run along the bottom. Without a registered map or any match the chart draws bars and says why. Maps are registered with `registerChartMap` (`getChartMap`, `listChartMaps`, `matchChartMapRegions`, `chartMapBreaks`, `chartMapClass`, `chartMapRamp`); the new `@pixerate/editor/chart-maps` entry point ships `EUROPE_CHART_MAP`, Europe from Natural Earth 1:50m countries (public domain, via world-atlas 2.0.2) in Lambert azimuthal equal-area, generated by `scripts/build-europe-chart-map.mjs`, so the main chart bundle stays free of map data. New agent tool `list_chart_map_regions` and command `chart.mapRegions`; `update_chart` takes `map`, `mapSteps` and `mapThresholds`. The React and Svelte inspectors add Map, Classes and Breaks. Highlight now also dims map regions.

### Patch Changes

- Updated dependencies [a38ff4a]
  - @pixerate/editor@0.167.0

## 0.123.0

### Minor Changes

- 8affb13: Chart editor: bar chart races, for parity with Ursula's chart documents. The new `barrace` type reads categories as time points and series as names and draws the top `raceTopN` names at one moment as ranked horizontal bars; values ease and places slide between time points, gaps carry the last value, and bar keys follow the series so scenes blend. The moment is controller view state (`ChartState.raceFrame`, `racePlaying`) set with `setRaceFrame`, `playRace` and `pauseRace` (the `raceTicker` option swaps the clock), and `layoutChart` takes `raceFrame` to draw any moment. New helpers `chartRaceRanking`, `chartRaceValueAt`, `chartRaceMoment`; agent tools `get_chart_race_ranking`, `set_chart_race_frame` and `play_chart_race`, `render_chart` takes `time`, and `chart.raceRanking`, `chart.setRaceFrame`, `chart.playRace` and `chart.pauseRace` commands. The recommender suggests a race for many series over time. The React and Svelte canvases draw the moment shown, and the inspectors add Play / Pause, a time scrubber and a Bars setting.

### Patch Changes

- Updated dependencies [8affb13]
  - @pixerate/editor@0.166.0

## 0.122.0

### Minor Changes

- a446d15: Chart editor: Sankey diagrams, for parity with Ursula's chart documents. New `spec.links` (flows between named nodes) is the chart's data when set: the categories become the nodes (in `sankeyNodes` order) and the first series how much passes through each. `normalizeChartLinks` refuses self-flows, repeated pairs and loops with sentences. The new `sankey` type puts nodes in columns by the chains of flows into them, sizes nodes and flows on one scale, colours flows by `sankeyLinkColor` (`source`, `target`, `gray`), keeps a highlighted node's flows bright, and draws its table as bars until it has flows. New controller methods `setLinks`, `importLinksTable`, `addLink`, `updateLink`, `removeLink`, helpers `chartSankeyNodes`, `chartSankeyNodeValues`, `chartLinksFromTable`, `setChartLinkField`, `addChartLink`, and agent tools `set_chart_links`, `import_chart_links_csv`, `add_chart_link`, `update_chart_link`, `remove_chart_link` with matching `chart.*` commands. Cell edits are refused while the data is flows. The React and Svelte data grids show flows as a Source / Target / Value table (`ChartLinksGrid`), and the inspectors a flow colour option.
- 480aa51: Garbage-collect unreferenced editor assets in storage (#348). `collectEditorAssetGarbage(storage, { keep, dryRun, only })` deletes the stored `pixerate.assets:` entries that no stored document, index or autosave snapshot refers to, keeping registries, documents and references passed in `keep`, and never racing a write in flight (leases in this realm, Web Locks across tabs). `StorageAdapter` gains an optional `keys(prefix)`, implemented by the memory, localStorage, IndexedDB and OPFS adapters and passed through `withStorageFailures` and `withEditorAssets`; `EditorAssetRegistry` gains an optional `refs()`. `createEditorDocumentStore` collects after `remove` and exposes `collectAssetGarbage()`; `createEditorAutosave` (core and Svelte) and React `useEditorAutosave` collect after `markClean` and `discard`, keeping the assets the open document uses (option `collectAssetGarbage`, default on). Image and paint document tools add `find_unreferenced_<kind>_assets` and `delete_unreferenced_<kind>_assets` when the store's storage can list keys.
- 567ebc0: Add house-style skills: preferences and rules a host hands agents at runtime, per editor domain. `createStyleResolver` merges layers of style skills (org, workspace, user, ...; locked and required layers, per-field profile merge with sources, `$token` references resolved against design tokens), `memoryStyleStore` holds them, and `createStyleToolProvider` adds `list_styles`, `get_style`, `get_style_file` and `get_style_schema`. Charts (`chartStyleDomain`, `check_chart_style`: palette-only, distinguishable, min-contrast, allowed-type) and design tokens (`tokensStyleDomain`, `createTokenStyleSource`, `check_tokens_style`: required-variables, name-pattern, required-modes, contrast-pairs) are the first domains. Discovery views (`discovery.styles`) mark toolsets that have a house style. React and Svelte add `useStyle`, `useStyleFindings` and `<StyleFindings>`.

### Patch Changes

- Updated dependencies [7c27b77]
- Updated dependencies [a446d15]
- Updated dependencies [480aa51]
- Updated dependencies [567ebc0]
  - @pixerate/editor@0.165.0

## 0.121.0

### Minor Changes

- a9e487c: Canvas node explosion: new `createCanvasExplosionState` rune (declarative `activeId` / `collapsingId`, `shouldRenderChildren`, timed collapse, cleaned up with its component) for canvases derived with `$derived`. `createCanvasExplosion` now runs on core's `computeCanvasExplosionLayout`: the displacement math and its option types come from `@pixerate/editor/canvas` (the local copy is gone; `calculateDirectionalDisplacement` gains `minY` / `maxY` enforcement and row lanes), the caller's child objects are no longer mutated, parent edges get stable ids (`explode:<parent>:<child>`) instead of random UUIDs, the dagre strategy ranks children by their parent edges, a second `explodeNode` while one is animating is refused, and `explodeNode` throws when a child id is already on the canvas. The explosion layout, state controller and agent tools are re-exported.

### Patch Changes

- Updated dependencies [cc1ea14]
  - @pixerate/editor@0.164.0

## 0.120.0

### Minor Changes

- 4fb0033: Chart editor: annotations from Ursula's chart documents. New spec fields `referenceLines` and `referenceBands` (targets and ranges on the value, secondary or numeric x axis), `series.callouts` (a boxed label with a leader line pinned to a bar or point), `highlight` (named categories and series stay bright, the rest are muted), `note` (a source line under the chart) and `varyColors` (one palette colour per category on a one-series chart, read from and written to Office `c:varyColors`). Bar, line, area, scatter and bubble charts draw the references and callouts; highlight and the note work on every type. New controller methods (`addReferenceLine`, `updateReferenceLine`, `removeReferenceLine`, the same for bands, `setCallout`, `setHighlight`, `setNote`) and `suggestChartReferences`; new agent tools `add_chart_reference_line`, `update_chart_reference_line`, `remove_chart_reference_line`, the same for bands, `set_chart_callout` and `highlight_chart`, with matching `chart.*` commands; `update_chart` takes the new fields. The React and Svelte inspectors gain a Note field, a Colour by category toggle, an Annotations section and a Callout field for the selected point. Fix: point colours, x values, bubble sizes and custom error amounts now move with their category when categories are added, removed or reordered.
- 2530bc6: Chart editor: slope, Likert and parliament charts, for parity with Ursula's chart documents. `slope` joins each category from the first series (before) to the second (after), labelled at both ends and draggable. `likert` draws each category as a diverging bar of its answers (most negative first) as shares of its total, coloured with the colour-blind-safe PuOr scheme (`chartLikertColor`), with `likertNeutral` (`split` or `separate`) and `likertSort` (`none`, `positive`, `negative`). `parliament` draws the first series as seats in a hemicycle with the majority line and the total, with `parliamentArc`, `parliamentMajority` and `parliamentLabel`. All are set through `update_chart` / `chart.update`, recommended by `recommendChartTypes` when the data suits them, described by `describeChart`, kept through Mermaid, and written to Office as the closest classic chart with an issue. The React and Svelte inspectors show the new options.
- 415dbde: Chart editor: grouped data, nested treemaps and sunburst charts, for parity with Ursula's chart documents. New `spec.tree` (groups and items up to six levels, sibling names unique) is the chart's data when set: the categories become its top-level names and the first series their totals. A treemap with a tree nests each group's rectangles under a header; the new `sunburst` type draws a ring per level (or the first series as one ring) with `sunburstLabel` under the total. New controller methods `setTree`, `setTreeRows`, `importTreeTable`, `addTreeNode`, `updateTreeNode`, `removeTreeNode`, helpers in `@pixerate/editor/chart` (`normalizeChartTree`, `chartTreeToRows`, `chartTreeFromRows`, `chartTreeFromTable`, `chartTreeFromSeries` and the row-editing helpers), and agent tools `set_chart_tree`, `import_chart_tree_csv`, `add_chart_tree_node`, `update_chart_tree_node`, `remove_chart_tree_node` with matching `chart.*` commands; `get_chart` returns `treeTable`. Cell edits are refused while the data is grouped; `setData` and imports replace it. The React and Svelte data grids show grouped data as a Group / Level / Item / Value table (`ChartTreeGrid`, with `+ Level`, Ungroup, and Group items for treemaps and sunbursts). Office chartex treemaps and sunbursts now import with their levels (sunbursts were drawn as flat treemaps); exports write group totals. `addCategory` now returns `{ ok: false, message }` when it is refused.

### Patch Changes

- Updated dependencies [4fb0033]
- Updated dependencies [2530bc6]
- Updated dependencies [415dbde]
- Updated dependencies [8146df0]
  - @pixerate/editor@0.163.0

## 0.119.1

### Patch Changes

- Updated dependencies [53d9906]
  - @pixerate/editor@0.162.1

## 0.119.0

### Minor Changes

- 8fdb31c: New `@pixerate/editor-svelte/typography` subpath: `<FontPicker>` (a searchable combobox of families shown in their own face, category filter, weight and style selects, live preview, load status), `<TypographyControl>` (the picker plus size, line height and letter spacing) and `fontPickerOf` (follows a core `FontPickerModel` with runes). Pass a shared model to let agents drive the same control through `createFontPickerToolProvider`. Effect parameter panels show font controls (`format: "font"`) as a font choice. Re-exports `@pixerate/editor/typography`.

### Patch Changes

- Updated dependencies [b514d51]
  - @pixerate/editor@0.162.0

## 0.118.0

### Minor Changes

- 36dcd23: Video editor: adjustment clips, masks, skin-tone protected LUTs, plan-first edits, transcript cleanup, ducking, loudness and beats.

  - **Adjustment clips** (`type: 'adjustment'`, `scope`: `underneath` / `all` / `track` with `targetTrack`): their grade, provider effects and mask apply to the composite of the pictures in scope while they play, in the preview, SVG frames and the ffmpeg export (a full-opacity grade or LUT over what is underneath or the whole frame; anything else needs rendered frames). Their effects open in the effect authoring editor (`openVideoClipEffectAuthoring`, `videoClipEffectDocument`, `videoEffectValuesFromDocument`), with video keys and animation easings converted both ways.
  - **Clip masks** (`mask`: rectangle with corner radius, ellipse, linear split, polygon; position, size, rotation, feather, invert) in the preview and SVG (`videoMaskPolygon`, `videoLayerMask`, `videoMaskContains`).
  - **Skin-tone protection** for LUTs (`preserveSkinTones`, `videoSkinToneWeight`) in the preview and frame renders; the ffmpeg export notes it.
  - **Edit plans**: `planVideoEdits`, `diffVideoProjects`, and `controller.proposePlan` / `applyPlan` / `discardPlan` with `state.plans`, re-checked when the project changed since.
  - **Transcript cleanup**: `findVideoRepetitions`, `detectVideoDisfluencies`, `videoCutsWithMargin` and `TranscriptVideoController` (playhead word, selection, text offsets to times, delete or plan words, one-click disfluency cuts, cleanup plans).
  - **Mix**: BS.1770 loudness in peaks (`VideoAudioPeaks.loudness`, `measureVideoLoudness`, `videoAudioLoudness`, `videoLoudnessGain`), ducking keys (`videoSpeechRanges`, `videoDuckingKeys`) and beats (`findVideoAudioBeats`, `nearestVideoBeat`).
  - **Agent tools**: `add_video_adjustment_clip`, `set_video_clip_mask`, `remove_video_clip_mask`, `set_video_skin_protection`, `plan_video_edits`, `list_video_edit_plans`, `apply_video_edit_plan`, `discard_video_edit_plan` (and `preserve_skin_tones` on `set_video_lut`); `createVideoDialogueToolProvider` (`find_video_disfluencies`, `plan_video_dialogue_cleanup`; skill `pixerate-talking-head-edit`); `createVideoMusicToolProvider` (`find_video_beats`, `plan_video_beat_snap`, `duck_video_music`, `measure_video_loudness`, `normalize_video_loudness`; skill `pixerate-bgm-alignment`).
  - **React and Svelte**: `TranscriptEditor` (in `VideoEditor` with `transcriptMode="editor"`; the default stays `TranscriptPanel`), `EditPlanPreview`, an "Adjustment" button in `VideoTransport`, adjustment scope, mask and skin protection rows in `ClipInspector`, "author" in `VideoEffectsPanel`, `useVideoDialogueTools`, `useVideoMusicTools`, `useTranscriptVideoController` / `transcriptVideoOf`.

### Patch Changes

- Updated dependencies [36dcd23]
  - @pixerate/editor@0.161.0

## 0.117.1

### Patch Changes

- ab63ed6: Image editor transform mode frames shape, type and smart object layers too (`ImageEditorController.getLayerFrame`, `quadFrameOverlay`), and a press anywhere inside a frame moves the layer, its centre included (`FreeTransformTool.down` option `reference: false`).
- Updated dependencies [ab63ed6]
  - @pixerate/editor@0.160.0

## 0.117.0

### Minor Changes

- cec991d: Image editor transform mode: the canvas draws the active layer's frame and opens a Free Transform only for the length of a drag (one undo step when something changed), so other edits never meet an open transform. Pressing away from the frame picks the layer there, or none. Adds `boxFrameOverlay`, `boxFrameHit` and `FreeTransformTool.modified`.

### Patch Changes

- Updated dependencies [cec991d]
  - @pixerate/editor@0.159.0

## 0.116.0

### Minor Changes

- a0085ab: Support hit testing, canvas resize, dynamic layer panel descriptors, and transform mode gestures in image editor

### Patch Changes

- Updated dependencies [a0085ab]
  - @pixerate/editor@0.158.0

## 0.115.0

### Minor Changes

- 475ff71: Chart editor: radar charts keep Mermaid's `ticks` and `graticule`. New `radarTicks` (an even ring count, or `null` for round-number rings) and `radarGraticule` (`polygon` or `circle`) spec fields are drawn by the radar layout, read and written by `chartFromMermaid` / `chartToMermaid`, settable through `update_chart` / `chart.update`, and shown as Rings and Grid in the React and Svelte inspectors. A `radar-beta` block without `graticule` now imports as `circle` (Mermaid's default), and polygon rings are written as `graticule polygon`.

### Patch Changes

- Updated dependencies [475ff71]
  - @pixerate/editor@0.157.0

## 0.114.1

### Patch Changes

- Updated dependencies [9adede5]
  - @pixerate/editor@0.156.0

## 0.114.0

### Minor Changes

- 6a2d38e: Bring the save / load / undo contract to the image and paint editors, with pixels kept as assets.

  - `createEditorAssetRegistry()` (`/persistence`): a synchronous, content-addressed store for inline images. With `defineEditorDocument({ assets })`, documents hold `pixerate-asset:` references instead of PNG data URLs and base64, and loads swap them back (refusing references that are not loaded). `withEditorAssets(storage, registry)`, `persistEditorAssets` and `preloadEditorAssets` move the bytes to and from storage; autosave and `createEditorDocumentStore` use them automatically.
  - `createImageEditorDocument(controller)` (kind `image`; agent loads are one undo step) and `createPaintEditorDocument(controller)` (kind `paint`; opening clears history; read-only mid-stroke or mid wet step). `get_image_document` / `get_paint_document` never return pixel data.
  - `ImageEditorController`: `documentRevision` and `clearHistory()`. `PaintEditorController`: `documentRevision` and `busyReason()`.
  - Paint's `save_document` and `open_document` tools are deprecated in favour of the shared `*_paint_document` tools and will be removed in a later minor version.
  - React: `useImageEditor()` and `usePaintEditor()` return `editorDocument`. Svelte: `createReactiveImageEditor()` and `createReactivePaintEditor()` return `editorDocument`.

### Patch Changes

- Updated dependencies [6a2d38e]
  - @pixerate/editor@0.155.0

## 0.113.0

### Minor Changes

- 2fc90ff: Bring the save / load / undo contract to the canvas.

  - `createCanvasEditorDocument({ getNodes, setNodes, getEdges, setEdges, history, scenes? })` (kind `canvas`): the nodes and edges held by the host (without selection or measurement) plus saved scenes, loads checked for duplicate ids, dangling edges and missing parents, one undo step in the shared history. Agents get `get_canvas_document`, `load_canvas_document`, `undo_canvas`, `redo_canvas` and the save / open tools.
  - `createCanvasGestureRecorder(...)`: `begin()` / `end("Move")` around a gesture the flow library applies itself (a node drag), recorded as one undo step.
  - React: `useCanvasEditorDocument({ nodes, edges, setNodes, setEdges, history, scenes })`. Svelte: `createCanvasDocument({ getNodes, setNodes, getEdges, setEdges, history, scenes })`. Both also count changes the history does not see, but not selection or drag frames.

### Patch Changes

- Updated dependencies [2fc90ff]
  - @pixerate/editor@0.154.0

## 0.112.0

### Minor Changes

- a7ba1eb: Bring the save / load / undo contract to the rich text, spreadsheet and design-token editors.

  - `createRichTextEditorDocument(editor)` (root entry, kind `rich_text`: ProseMirror JSON checked against the schema; opening starts a fresh undo history), `createSpreadsheetEditorDocument(controller)` (kind `spreadsheet`: the whole workbook) and `createTokensEditorDocument(store)` (kind `tokens`: agent loads also refuse broken and cyclic aliases). Each gets `undo_<kind>` / `redo_<kind>` with the shared document tools.
  - `SpreadsheetController`: `subscribe(listener)`, `loadWorkbook(workbook, { undoable: true })` (one undo step), and `undo()` / `redo()` now return whether anything happened.
  - New `pixerate-tokens` agent skill.
  - React: `useSpreadsheetEditor()` and `useTokens()` return `editorDocument`; new `useRichTextEditorDocument(editor)`.
  - Svelte: `createReactiveSpreadsheet()` and `createTokens()` return `editorDocument`.

### Patch Changes

- Updated dependencies [a7ba1eb]
  - @pixerate/editor@0.153.0

## 0.111.1

### Patch Changes

- Updated dependencies [0ae2073]
  - @pixerate/editor@0.152.0

## 0.111.0

### Minor Changes

- 4b4fd44: Bring the save / load / undo contract to the chart, animation, video, parameters and vector editors.

  - `createChartEditorDocument`, `createAnimationEditorDocument`, `createVideoEditorDocument`, `createParametersEditorDocument` and `createVectorEditorDocument` (kinds `chart`, `animation`, `video`, `parameters`, `vector`), for `createEditorAutosave`, `createEditorDocumentStore` and `createDocumentToolProvider`. The vector editor's document tools add `undo_vector` / `redo_vector`.
  - `ChartController.replace(spec)` and `ParametersController.replace(snapshot)`: replace the whole chart or parameter set as one undo step, all-or-nothing.
  - `defineEditorDocument`: an editor's `load` can return `problems` (parts repaired with defaults); they land in the `LoadReport`.
  - React: `useChartEditor`, `useAnimationEditor`, `useVideoEditor`, `useParameters` and `useVectorEditor` return `editorDocument`.
  - Svelte: `createChartEditor`, `createAnimationEditor`, `createVideoEditor`, `createParameters` and `createVectorEditor` return `editorDocument`.

### Patch Changes

- Updated dependencies [4b4fd44]
  - @pixerate/editor@0.151.0

## 0.110.1

### Patch Changes

- c67147c: Image editor: a newly loaded image (and a document saved without an active layer) opens with its topmost paintable pixel layer active, which is the Background for a new image, so the first brush stroke, fill or `paint_stroke` works without picking a layer. Deleting the active layer moves to the nearest paintable layer below it, and `remove_layer` returns the new `activeLayerId`. Paint refusals now carry a person-facing message (`LayerOperationError.userMessage`, `userErrorMessage()`), which `ImageEditorCanvas`'s `onError` / `onerror` and the brush bar's Fill show (e.g. "Pick a layer to paint on in the Layers panel."). Agent tools keep the message that names tools. `ImageEditorCanvas` (React and Svelte) now stays sharp on high-DPI screens and when a host scales it with a CSS transform. The new `measureCanvasViewport` sizes the backing store from `getBoundingClientRect()` × `devicePixelRatio`. `RenderOptions.pixelRatio` draws through that scale, and layout and pointer mapping stay in CSS pixels. `watchCanvasViewport` measures again on resize and after transitions.
- Updated dependencies [c67147c]
  - @pixerate/editor@0.150.1

## 0.110.0

### Minor Changes

- bf2cd2d: `ImageEditorCanvas` draws the crop box (crop mode) and the marquee (select mode) while an agent drags them out, as it does for a user's drag. New in `@pixerate/editor/tools`: `trackPresenceDrag`, which follows a presence store for an agent's drag. New in `@pixerate/editor/image-editor`: `agentDragDraft`, which turns that drag into the canvas's draft crop or selection path.

### Patch Changes

- Updated dependencies [bf2cd2d]
  - @pixerate/editor@0.150.0

## 0.109.1

### Patch Changes

- de9d04b: `EditableTextNodeEditor`: bold, italic, underline, links and inline code keep the colour of the text around them, so making coloured or gradient text bold no longer resets its colour.

## 0.109.0

### Minor Changes

- 33ce77e: The image editor follows the host's theme. `ImageEditor` and every image-editor panel (adjustment layers, layers, layer effects, colour profile, brush, selection, Refine Edge, Free Transform, shape and type bars, provider effects, curves, sliders) now use shadcn theme tokens (`bg-background`, `bg-muted`, `border-border`, `text-muted-foreground`, `bg-primary`, `text-destructive`, …) instead of the fixed slate / indigo palette, through class constants shared in `image-editor/styles.ts`. Hosts need the theme colours the README lists (with `accent`, `primary-foreground` and `accent-foreground`). `AdjustmentLayersPanel`, `ControlSlider`, `CurvesEditor` and `ImageEffectControls` take `className` (Svelte `class`); the editor's tabs are a `tablist` whose open tab has `aria-selected="true"`. The curve's line and points use `var(--foreground)` / `var(--background)`.
- b10b6ab: App chrome on canvas and element playback surfaces. `useCanvasPlaybackSurface` / `createCanvasPlaybackSurface` and `useElementPlaybackSurface` / `createElementPlaybackSurface` take `locate(ref)` (a rectangle in surface coordinates), `locateElement(ref)` (an element anywhere on the page, whose client box is mapped into surface coordinates through the surface's `fromViewport`) and `open(ref)`, so a host's HUD, toolbar or panels can answer `{ kind: 'panel' | 'control', id }` refs and open steps. The surface's own locator runs first; the element surface's `selectors` are now optional. `usePlaybackSurface` / `createPlaybackSurface` define `open` on the attached surface only when the options give one, so `AgentPlayback` skips `open` steps on surfaces that can't open anything instead of clicking nothing and waiting 220 ms. Core adds `PlaybackChromeOptions`, `PlaybackClientRect`, `playbackRectFromClient` and `locatePlaybackChrome` to `@pixerate/editor/tools`.

### Patch Changes

- Updated dependencies [2a49499]
- Updated dependencies [b10b6ab]
  - @pixerate/editor@0.149.0

## 0.108.0

### Minor Changes

- 65f5873: `ImageEditorCanvas`: the image editor's canvas as its own component, for apps with their own chrome. It has the render loop (sized by its container), every pointer gesture (crop, select, paint with its shortcuts, annotations, shape and type layers with the hidden textarea, Free Transform), the overlays, the agent's cursor and the playback surface. Props: `editor`, `mode` (`crop` / `select` / `paint` / `annotate` / `none`), `fit`, `selectionOptions`, `shapeOptions`, `typeOptions`, `annotationColor`, `annotationWidth`, `cropRatio`, `onError` (Svelte `onerror`), `typeSession` (React with `onTypeSessionChange`, Svelte bindable), `transformTool`, `playback`, `playbackId`, `onPlaybackReveal` (Svelte `onplaybackreveal`), and `chromeRoot`, `locate`, `locateElement` and `open` so a host's chrome answers panel, control and layer refs. `ImageEditor` is now `ImageEditorCanvas` plus its tabs and panels, with no change in behaviour. React's `ImageEditor` gains the `fit` prop Svelte already had. `ImageEffectControls` is exported in both packages. `PresenceLayer` takes `clip` (default true; `false` lets a cursor leave the layer's box).

## 0.107.0

### Minor Changes

- 6a70d44: Add general-purpose effect authoring support across core, React, and Svelte:
  - Contract types `supportsAuthoring` and `openAuthoring` in `@pixerate/editor/effects`.
  - `createEffectAuthoringSession`, a generic session over any provider: observable state, control values, keyframe tracks with easing, playback, undo/redo, presets, and saved documents that are validated when reopened. Source editing (`setSource`, compile issues) is part of the session contract for providers that support it; the generic session has none.
  - `effectSampleInputs` for previews of filters and transitions.
  - 15 MCP-annotated agent tools and the `pixerate-effect-authoring` skill.
  - React bindings: `useEffectAuthoring` hook and `<EffectAuthoringEditor />`.
  - Svelte bindings: `effectAuthoringOf` store and `<EffectAuthoringEditor />`.

### Patch Changes

- Updated dependencies [6a70d44]
  - @pixerate/editor@0.148.0

## 0.106.0

### Minor Changes

- f81828c: Add dual colour support (`DualColor`, `light-dark()`, `deriveDualColor`, `checkDualColorContrast`, `dualColorsToCss`), agent tools (`derive_dual_color`, `check_dual_color_contrast`, `export_dual_colors_css`), `DualColorPicker`, and theme scheme observation (`useColorScheme`, `createColorScheme`).
- 2c08d7b: Add accessible `ColorPicker` component with 2D area, hue & alpha sliders, hex/CSS text inputs, swatch grid, recent colours, contrast badge against `contrastAgainst`, and EyeDropper support.
- 244f673: Parameter colour fields (`ParameterColor`) now open the shared `ColorPicker` in a popover instead of the native `<input type="color">`. The hex box stays inline. A field's swatches and its alpha slider (`alpha: true`) moved from below the field into the popover, so they are no longer visible until the swatch button is clicked. Gesture callbacks fire once per drag as before.
- cde624d: Add `GradientEditor` and `FillPicker` components to `@pixerate/editor-svelte/gradient`. `FillPicker` reports every gradient edit through `onchange`, follows a new `value` without adding an undo step, forwards drag gestures, and passes `showPresets` / `showCss` to the gradient editor.

### Patch Changes

- Updated dependencies [eac0ca4]
- Updated dependencies [f81828c]
- Updated dependencies [8646b9a]
- Updated dependencies [c784c86]
- Updated dependencies [2c08d7b]
- Updated dependencies [991d283]
- Updated dependencies [0fc89a6]
  - @pixerate/editor@0.147.0

## 0.105.0

### Minor Changes

- d95bd25: Add one save / load / undo contract for editors, starting with the diagram editor.

  - `@pixerate/editor/persistence`: `EditorDocument` and `defineEditorDocument` (whole-document JSON, loads that are checked and migrated first and change nothing on failure, a revision per document change, undo / redo), editor files that name their editor (`serializeEditorDocument`, `parseEditorDocument`), `createEditorAutosave` (crash recovery for any editor document), `createEditorDocumentStore` (named saves on any storage adapter) and `createDocumentToolProvider`, the same agent tools for every editor: `get_<kind>_document`, `load_<kind>_document` (one undo step), `undo_<kind>`, `redo_<kind>` and, with a store, `save_<kind>_document`, `list_saved_<kind>_documents` and `open_saved_<kind>_document`.
  - `@pixerate/editor/diagram`: `createDiagramEditorDocument(controller)` (kind `diagram`, document `{ source }`).
  - React: `useEditorAutosave(doc, options)` in `/persistence`; `useMermaidDiagram()` returns `editorDocument`.
  - Svelte: `createEditorAutosave(doc, options)` in `/persistence`; `createMermaidDiagram()` returns `editorDocument`.

### Patch Changes

- Updated dependencies [d95bd25]
  - @pixerate/editor@0.146.0

## 0.104.0

### Minor Changes

- 2075d2b: Record animation takes live. Press Record and perform on the stage: drag elements to move them, scale them about their centre or turn them, and change the picked element's fill, stroke and opacity. Stop keeps the performance as one new shot, one undo step, made of ordinary commands. A path becomes one `move` through `via` waypoints reached at the recorded times (the new `times` field). Scales, turns, fades and stroke widths become a few eased commands. Paints change when they were picked.

  - Core: `AnimationEditorController.startRecording`, `recordSample`, `beginRecordGesture` / `updateRecordGesture` / `endRecordGesture`, `stopRecording`, `cancelRecording`, `recordTake`, `pose`, `clientToDocument` and `state.recording`; `motionTakeShot`, `motionNodePose`, `simplifyTimedSamples`, `motionClientToDocument`; `AnimationPlayer.liveTime`; the `record_animation_take` agent tool.
  - React and Svelte: `<AnimationRecordPanel>` and `<AnimationStage recordMode>`, built into `<AnimationEditor>`.

### Patch Changes

- Updated dependencies [2075d2b]
  - @pixerate/editor@0.145.0

## 0.103.3

### Patch Changes

- Updated dependencies [9fb0b8b]
  - @pixerate/editor@0.144.0

## 0.103.2

### Patch Changes

- Updated dependencies [23a822a]
  - @pixerate/editor@0.143.0

## 0.103.1

### Patch Changes

- 398692c: Republish the agent playback release (#317), whose publish to npm failed with a registry outage (E503). No code changes beyond 0.142.0 / 0.93.0 / 0.103.0.
- Updated dependencies [398692c]
  - @pixerate/editor@0.142.1

## 0.103.0

### Minor Changes

- 12bcbb1: Agent playback for the chart and paint editors, sharing one cursor with their directors, and `runToolScript` in core.

  - **Chart:**
    - `createChartToolProvider` plans its calls (`withChartPlayback`, `planChartToolPlayback`). Inspector options, the data grid and the toolbar are clicked.
    - With a director, `set_chart_values` and `select_chart_element` play through it (`playback: 'self'`).
    - `chartPointRef` and `locateChartPoint` find points.
  - **Paint:**
    - Both paint tool providers plan their writes (`withPaintPlayback`, `planPaintToolPlayback`, `paintPlaybackPanel`). Each write opens its side panel and points at the control.
    - With a director, strokes, fills and replays play through it.
  - **React and Svelte:**
    - `ChartEditor` and `PaintEditor` take `playback`, `playbackId` and a reveal callback.
    - Given the director's presence, they share it with playback (one cursor) and draw it over their panels.
    - `usePlaybackSurface` / `createPlaybackSurface` accept a shared presence store.
    - Paint panels carry `data-paint-tab` and `data-paint-panel`.
  - **Rich text:** `insert_chart` shows the agent's caret where the chart goes in.
  - **Scripts:** `runToolScript` (with `toolResultValue` and `toolResultError`) plays scripted agent turns (notes and tool calls) through any `ToolSource`. With `playback`, notes show on the cursor.

- c3277af: Agent playback for the spreadsheet, video, animation and parameters editors.

  - **Spreadsheet:**
    - `createSpreadsheetToolProvider` plans its writes (`planSpreadsheetToolPlayback`). `set_cell` is clicked and typed, `set_range` dragged across its block, and row or column edits mark their rows or columns.
    - It plays on the `spreadsheet` surface (option `playbackSurface`). `parseSpreadsheetPlaybackRef` reads cell, row and column refs.
  - **Video:**
    - Both video tool providers plan every write (`withVideoPlayback`, `planVideoToolPlayback`). The cursor drags clips to new times or tracks, pulls trims, clicks tracks where clips go in, and clicks the ruler for splits, seeks and markers.
    - Times are `videoTimeRef` / `parseVideoTimeRef` refs.
  - **Animation:**
    - Both animation tool providers (`withAnimationPlayback`, `planAnimationToolPlayback`) play on the `animation` surface.
    - The cursor clicks the shot a call names and visits the stage elements its commands target.
  - **Parameters:**
    - `parameters.set` visits each control it changes and types the value (`planParameterSetPlayback`, `withParameterPlayback`).
    - Every parameter command plays on the `parameters` surface.
  - **Robustness:** a surface rectangle or plan point with a non-finite number is treated as not found, so a bad lookup can no longer hang a tool call.
  - **React and Svelte:**
    - `SpreadsheetEditor`, `VideoTimeline` / `VideoEditor`, `AnimationEditor` and `ParametersPanel` take `playback` (default: the playback context), `playbackId`, and a reveal callback (`onPlaybackReveal` / `onplaybackreveal`).
    - New `useElementPlaybackSurface` (React) and `createElementPlaybackSurface` (Svelte) for plain DOM components.
    - The Svelte timeline's lanes also carry `data-track-lane`, as in React.

### Patch Changes

- Updated dependencies [12bcbb1]
- Updated dependencies [c3277af]
  - @pixerate/editor@0.142.0

## 0.102.0

### Minor Changes

- 329748a: Agent playback: every tool call can be acted out by the agent's cursor, from any caller (scripted agents, `callTool`, MCP clients), with no per-tool code.

  - `@pixerate/editor/tools`:
    - `createAgentPlayback({ speed, reads, linger, clock, actor })`. Install it with `playback.install(registry)` or `registry.use(playback.middleware)`.
    - `ToolRegistry.use(middleware)` and `ToolCallContext.actor` (`callTool(name, args, { actor })`). `createMcpServer` names the actor after the client's `clientInfo`.
    - Tools may declare a pure `plan(args, state)` returning cursor steps, or `playback: 'self' | false`. Without a plan, playback visits the ids named in the arguments and rings what the result created.
    - With no surface attached, calls run instantly with identical results. `createInstantPresenceClock` and `playback.record()` support tests.
    - The presence primitives (`PresenceStore`, `PerformanceQueue`, …) now live in `tools`. `animation` re-exports them.
  - Commands: `CommandSpec.plan` and `playbackSurface`. `run_command` and `run_commands` play on the command's surface (its scope, or its id prefix).
  - Canvas:
    - `createEditorMcpToolProvider` plans its edits from the planner's model steps (`planCanvasToolPlayback`): the cursor clicks where a new node lands, drags edges and rings moved nodes.
    - `createCanvasPlaybackLocator` finds nodes and edges.
    - The provider takes new `playbackSurface` and `rectOptions` options.
  - React:
    - `PresenceLayer`, `AgentPlaybackProvider` / `useAgentPlayback`, `usePlaybackSurface` and `useCanvasPlaybackSurface`.
    - `useAgentToolProvider(registry, provider, { playback })` installs the playback.
  - Svelte: `PresenceLayer`, `setAgentPlayback` / `getAgentPlayback`, `createPlaybackSurface`, `createCanvasPlaybackSurface`, and the `useAgentToolProvider` `playback` option.
  - Deprecated: `AgentPresence` and `AgentPresenceLayer`. Use `PresenceLayer` with a playback surface.

- 8836a51: Agent playback for the image editor: every image tool call can be acted out by the agent's cursor.

  - Core:
    - `createImageEditorToolProvider` and `createImageEffectsToolProvider` plan each write with `planImageToolPlayback` and play on the `image` surface.
    - Before each write the cursor opens the tool's panel. Then it traces `points`, drags out boxes, clicks positions, visits the sliders `set_adjustments` moves, or visits the layers a call names.
    - New `withImagePlayback`, `createImagePlaybackLocator` and `imagePlaybackPanel`.
    - A generic `open` playback step and `PlaybackSurface.open` let a plan open part of the editor.
    - Results that return `layerId` or `layer.id` are ringed after the call.
  - React and Svelte:
    - `ImageEditor` takes `playback` (default: the playback context), `playbackId` (default `image`) and a reveal callback (`onPlaybackReveal` / `onplaybackreveal`).
    - It draws the cursor over the canvas and its panels, and its tabs carry `data-image-tab`.

- d84c258: Agent playback for the vector editor: every `vector.*` command can be acted out by the agent's cursor.

  - Core:
    - `createVectorCommands` plans the commands that make something at a place. `addShape` is dragged out corner to corner, `addPath` is traced, `addText` is clicked in (or dragged as a box) and typed, `placeSymbol` and the image stylizers are placed, `setTextStyle` drags across its range and `setMeshPoint` drags the point.
    - Every vector command plays on the `vector` surface; commands that take `ids` visit those nodes.
    - New `createVectorPlaybackLocator` and `withVectorPlayback`.
  - React and Svelte: `VectorCanvas` takes `playback` (default: the playback context), `playbackId` (default `vector`) and a reveal callback (`onPlaybackReveal` / `onplaybackreveal`), and draws the cursor over the canvas.

### Patch Changes

- Updated dependencies [329748a]
- Updated dependencies [8836a51]
- Updated dependencies [d84c258]
  - @pixerate/editor@0.141.0

## 0.101.4

### Patch Changes

- Updated dependencies [97693e8]
  - @pixerate/editor@0.140.4

## 0.101.3

### Patch Changes

- Updated dependencies [45f9e6d]
  - @pixerate/editor@0.140.3

## 0.101.2

### Patch Changes

- Updated dependencies [726d60c]
  - @pixerate/editor@0.140.2

## 0.101.1

### Patch Changes

- 4f18536: Mitigate GHSA-cp6q-959q-f8rh (TipTap `mergeAttributes()` prototype pollution) within TipTap 2. The TipTap peer dependency floor rises from `^2.11.5` to `^2.27.3`, the 2.x release that carries TipTap's fix. Our nodes and marks now render through the new `safeMergeAttributes`, and untrusted JSON loses own `__proto__`, `constructor` and `prototype` keys (via the new `stripPrototypeKeys`) at `EditorController` content, the rich clipboard (`application/x.pixerate.document+json`), `compareDocuments`, `CommentStore.parse`, the persistence loaders, the style registry, and every agent tool call through `ToolRegistry.callTool`. So an own `__proto__` key from document JSON can no longer become rendered DOM attributes (such as `onerror`), even with an older TipTap.
- Updated dependencies [4f18536]
  - @pixerate/editor@0.140.1

## 0.101.0

### Minor Changes

- eba5cc6: Make agent tools easier to find in large catalogues.

  - **Breaking: tool names are namespaced by default.** `ToolRegistry` now exposes every tool as `<namespace>__<name>`, using the provider's `namespace` or else its `id` (`chart__get_chart`, `image-editor__add_layer`), so names no longer change when another editor mounts. Calls by bare name still work when only one tool has that name; an ambiguous bare name fails with the full names to choose from. Pass `new ToolRegistry({ namespaces: 'on-collision' })` for the old behaviour, or `namespace: ''` on a provider to keep its bare names.
  - **Toolsets.** Providers carry a `title`, `description` and `skill`, and every built-in provider sets them. `registry.toolsets()` groups tools by namespace.
  - **Scoped views.** `registry.view({ toolsets, readOnly })` shows an agent only some toolsets or only read tools, refusing the rest with the reason; `setToolsets` follows the focused editor. Views are tool sources, so `createMcpServer`, `connectToolBridge` and `useToolBridge` accept them.
  - **Discovery.** `registry.view({ discovery: { skills } })` lists only `list_toolsets`, `search_tools`, `enable_tools`, `disable_tools` and `get_skill` until the agent enables what it needs. `searchTools` ranks tools for a plain-words task.
  - **Skills over MCP.** `createMcpServer(source, { skills, instructions: toolsetInstructions })` serves the agent skills as MCP prompts and `skill://` resources and describes the toolsets on `initialize`. The MCP bridge serves the packaged skills by default (`loadSkillFiles()` in `@pixerate/editor/bridge`).
  - **React and Svelte:** `useToolRegistryView` in both; `useToolBridge` accepts a view.

### Patch Changes

- Updated dependencies [eba5cc6]
- Updated dependencies [752aad5]
- Updated dependencies [2459a49]
  - @pixerate/editor@0.140.0

## 0.100.1

### Patch Changes

- c691641: Smaller packages with type declarations that resolve for every consumer. Declarations are now written by `tsc`, one file per module, instead of tsup's bundler, which ran out of memory. Every `exports` entry gives `require` its own `.d.cts` types, so CommonJS projects on `moduleResolution: "node16"` no longer get TS1479 when they import a subpath. Source maps are no longer published, which shrinks `@pixerate/editor` from 52 MB to 22 MB unpacked. `@pixerate/editor-svelte/chart` exports `ChartInspectorSection` from a `.ts` module, so `node16` consumers can import it. The exported names and types are unchanged.
- Updated dependencies [c691641]
  - @pixerate/editor@0.139.1

## 0.100.0

### Minor Changes

- 242f8f7: Vector brushstrokes can now have their brush's character: seeded size, angle, opacity and scatter jitter, and a procedural paper grain.

  - `VectorBrushstroke` gains an optional `seed` (an integer) and `paper` (`{ pattern, seed, scale, depth }`, or `null` for no grain). Only a layer with a seed renders with character, through `renderBrushstroke`'s `character` option with the grain in the path's own space. Layers without a seed render exactly as before, so existing documents keep their look.
  - `sanitizeVectorBrushstroke` keeps the new fields, and they round-trip through SVG. New exports: `sanitizeVectorBrushstrokePaper`, `vectorBrushstrokeCharacterError`, `randomVectorBrushstrokeSeed` and `VECTOR_BRUSHSTROKE_MAX_SEED`.
  - `addBrushstroke` and `setBrushstroke` take `seed` and `paper`. In a `setBrushstroke` patch, `seed: null` removes the seed and `paper: {}` restores the default paper. `getVectorAppearancePanel` reports each brushstroke's `seed` and `grain`.
  - React and Svelte: brushstrokes added from `VectorAppearancePanel` get a random seed, and each brushstroke row has a grain toggle.
  - Agents: `vector.addBrushstroke` and `vector.setBrushstroke` take described `seed` and `paper` arguments.

### Patch Changes

- Updated dependencies [242f8f7]
  - @pixerate/editor@0.139.0

## 0.99.0

### Minor Changes

- 4e82172: Brushed strokes now look like their brush. Before, charcoal, pastel and pencil on the canvas all drew a plain round line.

  - `renderBrushstroke(…, { character })` renders a brush's character: its size, angle, opacity and scatter jitter, seeded so a stroke always gives the same bytes, and a procedural paper grain. The grain is sampled where the stroke lies on the paper (`origin`, `unit`), so neighbouring strokes share one sheet. It is applied once to the finished stroke and keeps texture at full pressure, which is what a mouse reports. Without `character`, output is unchanged. `paintPathStroke` and `pathStrokeDabs` gain the matching `jitter` and `grain` options.
  - The paper grain (`PaperGrain`, `grainHeights`, `grainCatch`) and the seeded noise (`TileableNoise`, `randSigned`, `seedFromString`) now live in `@pixerate/editor/paint`. The paint editor re-exports them unchanged.
  - Canvas: new brushed strokes store a `brush.seed` and render with character. They use the preset's own size unless a size is chosen (`FreehandStrokeStyle.brushSize`, stored as `brush.size`). Strokes saved before have no seed, so they render exactly as before, at the stroke width. `renderShapeBrushstroke` takes the node's `origin` and `unit` for the grain. The React and Svelte `ShapeNode` pass the node's position. `renderCanvasBrushSwatch` draws a brush-menu preview, and `useCanvasBrushes` / `createCanvasBrushes` accept `{ swatches }`.
  - Agents: `canvas.drawFreehand` with a `brush` uses the preset's size unless `width` is given.

### Patch Changes

- Updated dependencies [4e82172]
  - @pixerate/editor@0.138.0

## 0.98.0

### Minor Changes

- 685fce3: Brushstrokes on vector paths: a `brushstroke` stroke layer paints a path with a natural-media brush from the paint editor's library through the shared brushstroke renderer, with a size and a pressure profile; drawn on both canvases and exported to SVG (images, data round-trips) and PDF (image objects). New `addBrushstroke`, `setBrushstroke`, `vector.listBrushes` / `addBrushstroke` / `setBrushstroke`, and brushstroke rows in the appearance panels.

### Patch Changes

- Updated dependencies [685fce3]
  - @pixerate/editor@0.137.0

## 0.97.0

### Minor Changes

- 6971e80: Distortion brushes in the vector editor: a Distort Brush tool (D) that smudges, twirls, attracts, repels or roughens the outlines under a soft round brush, like CorelDRAW's distortion tools, with `vector.smudgeBrush` / `twirlBrush` / `attractBrush` / `repelBrush` / `roughenBrush` for agents and the brush options and circle in both bindings.
- e48d6ad: Generative prompts in the vector editor through `@pixerate/editor/generation`: `generateVectorArt` / `regenerateVectorArt` plan a prompt against a model, call the host's generator, and add the SVG (or the traced or stylised picture) as one editable group with its provenance; agent tools `list_vector_art_models`, `generate_vector_art` and `regenerate_vector_art` (idempotency keys required); `<VectorGeneratePanel>` and `useVectorGenerationTools` in React and Svelte.

### Patch Changes

- 45d710e: Bitmap-to-vector stylise in the vector editor: turn a PNG into mosaic tiles, halftone dots, low-poly triangles or engraving lines (`stylizeImage`, `stylizeVectorImage` and `vector.mosaicImage` / `halftoneImage` / `lowPolyImage` / `hatchImage`); the trace panels offer the styles.
- Updated dependencies [6971e80]
- Updated dependencies [e48d6ad]
- Updated dependencies [45d710e]
  - @pixerate/editor@0.136.0

## 0.96.0

### Minor Changes

- 3922096: Image editor: Clone Source transforms. The Clone Stamp and Healing Brush can lay the source scaled (width and height, negative to mirror) and rotated about the stroke start, sampled bilinearly. New in core: `controller.setCloneTransform`, `paint.cloneTransform`, `TransformedPixelSource` and `cloneSamplePoint`. Agents get the `set_clone_transform` tool, and `get_retouch_options` now returns the transform. The React and Svelte options bars have Source W, Source H and Source angle sliders, Flip H / Flip V and Reset transform. The clone source marker follows the transform.

### Patch Changes

- Updated dependencies [3922096]
  - @pixerate/editor@0.135.0

## 0.95.0

### Minor Changes

- c0d64fd: Multipage vector documents with master pages: the top-level frames are pages, and master pages draw their art (laid out by resizing constraints, with `{page}` / `{pages}` in text) on every page that uses them, in the canvas and every export. New `addPage`, `addMasterPage`, `setPageMaster`, `movePage`, `goToPage`, the `vector.*Page*` commands, `parentId` on `vector.addText`, and `<VectorPagesPanel>` in React and Svelte. The skill's pitfalls moved to `references/pitfalls.md`.

### Patch Changes

- Updated dependencies [c0d64fd]
  - @pixerate/editor@0.134.0

## 0.94.0

### Minor Changes

- b7ec850: Drawing in perspective in the vector editor: 1-, 2- and 3-point perspective grids whose floor and wall planes shapes are drawn on and flat art is attached to, like CorelDRAW's Perspective Drawing. New `setPerspective`, `setPerspectivePlane`, `attachToPerspective`, the `vector.*Perspective*` commands, the grid on the canvas and `<VectorPerspectivePanel>` in React and Svelte.

### Patch Changes

- Updated dependencies [4f8039d]
- Updated dependencies [dccb717]
- Updated dependencies [090b87f]
- Updated dependencies [b7ec850]
  - @pixerate/editor@0.133.0

## 0.93.1

### Patch Changes

- Updated dependencies [6fab591]
- Updated dependencies [e1a6801]
- Updated dependencies [7f213f2]
  - @pixerate/editor@0.132.0

## 0.93.0

### Minor Changes

- fceeaca: Lens objects in the vector editor: a closed path that shows what is drawn below it magnified, fish-eyed, recoloured (brighten, invert, tinted grayscale, colour add, colour limit, heat map), as wireframe or through a see-through fill, like CorelDRAW's Lens. The lens follows edits below it and exports to SVG, PDF and Lottie. New `setLens`, `vector.setLens` / `vector.removeLens` and `<VectorLensPanel>` in React and Svelte.

### Patch Changes

- Updated dependencies [fceeaca]
  - @pixerate/editor@0.131.0

## 0.92.2

### Patch Changes

- Updated dependencies [8e1700d]
- Updated dependencies [218817c]
  - @pixerate/editor@0.130.0

## 0.92.1

### Patch Changes

- Updated dependencies [aaa0bcd]
  - @pixerate/editor@0.129.0

## 0.92.0

### Minor Changes

- 90caea3: Gradient paint for brushed freehand strokes on the canvas. A brushed stroke's `brush.paint` (and `FreehandStrokeStyle.paint`) takes a `PaintSource`-shaped value: one colour, or a gradient sampled dab by dab along the path by distance (in canvas units, the same at every zoom), pressure, tilt, direction, across the tip or at random. The stroke colour still gives the alpha and fills `paint` stops. `canvas.drawFreehand` takes an optional, strictly validated `paint` and returns it normalised; `velocity` and `time` mappings are refused because canvas strokes record no timing. New `validateCanvasBrushPaint` and the `CanvasBrushPaint` types, re-exported from the React and Svelte packages; `useCanvasDraw` / `createCanvasDraw` carry `style.paint`.

### Patch Changes

- Updated dependencies [90caea3]
  - @pixerate/editor@0.128.0

## 0.91.0

### Minor Changes

- ea85c96: Canvas provider effects: with an optional `EffectProvider`, shape nodes take an effect fill (clipped to the shape) or an overlay, with live play / hold, opacity and one undo step per change, and canvas scenes take a provider transition played over captured views when stepping into them. Adds `createCanvasEffectsController`, `createCanvasEffectsToolProvider` (`set_canvas_effect_mode`, `list_scene_transitions`, `set_scene_transition` plus the shared effect tools), `runCanvasNodeEffect` and `transitionCanvasView` in core; `useCanvasEffects`, `<CanvasEffectsProvider>`, `<CanvasEffectsPanel>` and a `transitions` option on `useCanvasScenes` in React; `createCanvasEffects`, `setCanvasEffectsProvider`, `<CanvasEffectsPanel>` and a `transitions` option on `createCanvasScenes` in Svelte.

### Patch Changes

- Updated dependencies [ea85c96]
  - @pixerate/editor@0.127.0

## 0.90.0

### Minor Changes

- 480c798: Paint provider effects: with an optional `EffectProvider`, the paint editor takes effect paper (a generator drawn over the sheet and under the paint, multiplied by default so the paper's grain shows), effect layers (`addEffectLayer`, redrawn with `updateEffectLayer`, `rasterizeEffectLayer`), effect fills (`fillLayerWithEffect`) and light baked onto dried paint (`applyLightEffect`, any filter effect; thick paint keeps its relief). Each change is one undo step (a slider drag is one) and effect paper and effect layers are saved with the document. Adds `createPaintEffectsToolProvider` (`set_paper_effect`, `add_effect_layer`, `fill_layer_with_effect` and the shared effect tools) in core, and `<PaintEffectsPanel>`, `usePaintEffectsTools` and an Effects tab in `<PaintEditor>` (shown when a provider is registered) in React and Svelte.

### Patch Changes

- Updated dependencies [480c798]
  - @pixerate/editor@0.126.0

## 0.89.0

### Minor Changes

- 64ae3fb: Provider effects in the animation and vector editors.

  - **Animation editor.** `applyMotionEffect` animates nodes with a provider motion effect. Its changes become ordinary commands tagged with `source`, so they preview, export to Flair and import like any command. `addVectorEffect` adds a vector effect's own picture as an artwork group with its shots. `updateMotionEffect` makes an effect again in place, and `removeMotionEffect` takes it out.
  - **Vector editor.** `addVectorEffect`, `updateVectorEffect` and `detachVectorEffect` work with groups tagged `providerEffect`.
  - **Agent tools.** New providers are `createAnimationEffectsToolProvider` (which adds `add_vector_effect`) and `createVectorEffectsToolProvider`.
  - **UI.** React and Svelte add `<AnimationEffectsPanel>`, `<VectorProviderEffectsPanel>`, an `effects` prop on `<AnimationEditor>` and `<VectorEditor>`, `useAnimationEffectsTools` and `useVectorEffectsTools`. `<EffectsBrowser>` gains a `kinds` filter.
  - **Fake provider.** It gains `fake.badge`, a vector effect with its own picture.

### Patch Changes

- Updated dependencies [64ae3fb]
  - @pixerate/editor@0.125.0

## 0.88.1

### Patch Changes

- e501ee0: Keep GPU effect providers within the browser's WebGL context limit. `EffectRendererPool` keeps at most four live renderers (`maxRenderers`) and disposes the least recently used one once its renders finish; the video and image effects engines render through it. `renderEffectThumbnail` renders one thumbnail at a time and caches the results per provider. Before this, browsing Flair's catalog lost contexts and left thumbnails and clip effects blank. `<EffectsBrowser>` now scrolls its grid within a fixed height.
- Updated dependencies [e501ee0]
  - @pixerate/editor@0.124.1

## 0.88.0

### Minor Changes

- d995e9d: Optional provider effects in the image editor. With an `EffectProvider` (`effects` option, `setEffectsProvider` / `useEffects`), filter effects become `effect` smart filters (`applyEffectFilter`; a pixel, shape or type layer converts to a smart object in the same undo step) with blend, opacity, order and the filter mask. Generator, overlay and title effects become effect layers (`addEffectLayer` / `updateEffectLayer` / `rasterizeEffectLayer`): pixel layers with a `generator`, rendered at the document's size and bit depth. Effect filters render in the background (`ImageEffectsEngine`). Without a provider they pass pixels through, and effect layers keep their pixels; both round-trip through JSON. New agent tools via `createImageEffectsToolProvider`: the shared effect tools plus `add_effect_layer`. React and Svelte add `<ImageProviderEffectsPanel>`, `<ImageEditor effects>` and `useImageEffectsTools`.
- 27b6502: Optional provider effects in the video editor. With an `EffectProvider` (`effects` option, `setEffectsProvider` / `useEffects`), clips get an ordered effect stack (`effects`, with enabled, opacity and keyframable values), transitions can use a provider effect (`type: 'effect'`), and effect clips (`type: 'effect'`) draw generators, titles and overlays. Effects render frame-exact through the provider, cached per frame (`VideoEffectsEngine`), in the preview and in `renderVideoFrameExact`. `toVideoFfmpeg` refuses projects with enabled provider effects unless it gets the rendered `frames`. Without a provider, projects keep their effects and show them as placeholders. New agent tools: `search_effects`, `describe_effect`, `list_applied_effects`, `apply_effect`, `update_effect`, `remove_effect`, `add_video_effect_clip`, `set_video_effect_transition` and `set_video_effect_keyframes` (`createVideoEffectsToolProvider`; the shared `createEffectToolProvider` is in `@pixerate/editor/effects`). React and Svelte add a new `effects` subpath with `<EffectsBrowser>`, `<EffectParameters>`, `<EffectThumbnail>` and `useEffects`, plus `<VideoEffectsPanel>`, `<VideoEditor effects>` and `useVideoEffectsTools`.

### Patch Changes

- Updated dependencies [244ccba]
- Updated dependencies [bd1ff5f]
- Updated dependencies [d995e9d]
- Updated dependencies [27b6502]
  - @pixerate/editor@0.124.0

## 0.87.0

### Minor Changes

- 09befd1: Brushed freehand strokes on the canvas, opt-in. `FreehandStrokeStyle.brush` takes a dry paint preset id (`ink-pen`, `pencil-hb`, …) or tip settings. The stroke stays a path shape node and gains `data.shape.brush`, with pressure and tilt profiles along its length taken from the pen, so selecting, erasing, grouping and export work as before. It is drawn with the paint engine's `renderBrushstroke` and re-rendered when the path, the brush or the zoom bucket changes. The paint engine loads only when the first brushed stroke is drawn. Strokes without a brush are unchanged.

  - Core: `renderShapeBrushstroke`, `getBrushedShapeSvg` (SVG with the image embedded), `listCanvasBrushes`, `pointerPenSample`. The draw controller takes pen samples in `startStroke` / `continueStroke`, and its `drawStroke` draws a whole stroke in one undo step.
  - Agents: `createDrawCommands` adds `canvas.drawFreehand` (points, tool, colour, width, opacity, `brush`, and `pressure` / `tiltX` / `tiltY` profiles; wet brushes are refused) and `canvas.listBrushes`.
  - React: `<ShapeNode>` draws brushed shapes, `<ShapeNodeZoomProvider>` keeps them sharp, `useCanvasBrushes` lists the brushes, and `<CanvasDrawLayer>` passes pen pressure and tilt (coalesced events for brushed strokes).
  - Svelte: the same, with `setShapeNodeZoom` and `createCanvasBrushes`.

- aea6c2c: Gradient paint: a colour slot can hold a gradient (`PaintSource`) that brushes sample dab by dab, by distance dragged out (the default: 300 px, mirrored), pressure, tilt, speed, direction, time, across the tip or at random, mixed as pigment, Oklab or sRGB, with opacity stops, midpoints and softness. Every colour engine paints it (dab, Mixer Brush, watercolour and gouache, oil and impasto, particles, bristles, stickers), in the paint editor (`setPaint`, `paint` on strokes, `brush.paint`, gradient swatches) and the image editor's brush (`PaintOptions.paint`, also on masks and at 16 / 32 bits). Strokes record the resolved gradient, so replays and re-renders are exact.

  The multi-colour brush is now a brush's own gradient (`brush.paint`): `behavior.multicolor` is still accepted on input and in old documents and presets, converted to the gradient that paints the same pixels, and reported back as a read-only view when the gradient has a multi-colour equivalent. New agent tools: `set_paint` (both editors), `get_paint` (image editor); `paint_stroke` takes `paint`, `set_brush` takes `paint`, `get_brush` returns `paint` and `strokePaint`, `add_swatch` takes `paint`. React and Svelte add `PaintGradientEditor` to the colour panel, the brush panel (replacing the multi-colour controls) and the image editor's brush options.

- b89d301: Wet media: Engine B, a WebGPU accelerator for large wet areas. With `navigator.gpu` and at least 16 wet tiles (256 px), the wet step and the display shading also run in WebGPU compute shaders on the CPU engine's tile layout, and every stale tile is shaded at once instead of in main-thread JavaScript. Between strokes the GPU runs up to 16 steps ahead within the batch the CPU is computing, so large washes keep moving on screen. The CPU engine stays the authority: drying, saving, export and replay are byte-identical with the GPU on or off, and the display stays within 1/255. New in `/paint`: `createWetGpuEngine`, `wetGpuSupport`, `WetGpuEngine`, `WetWorld.attachGpu` and `displayGpu`. New in the paint editor: the `gpu` and `gpuMinTiles` wet options, `setWetEngine`, `wetEngine`, `engine` in `wetState`, `wetEngineSummary`, and the `set_wet_engine` agent tool. React and Svelte `WetPanel` get an engine select (GPU for large washes, or CPU only) and a status line.

### Patch Changes

- Updated dependencies [09befd1]
- Updated dependencies [280b767]
- Updated dependencies [aea6c2c]
- Updated dependencies [b89d301]
  - @pixerate/editor@0.123.0

## 0.86.3

### Patch Changes

- Updated dependencies [ef69e0c]
  - @pixerate/editor@0.122.0

## 0.86.2

### Patch Changes

- Updated dependencies [65b098b]
  - @pixerate/editor@0.121.0

## 0.86.1

### Patch Changes

- Updated dependencies [ee7b0c3]
  - @pixerate/editor@0.120.0

## 0.86.0

### Minor Changes

- 023d27d: Live vector symmetry groups.

  - **Modes:** mirror (vertical, horizontal, four quarters or diagonal) or radial, with an optional kaleidoscope mirror. Copies follow every edit.
  - **Draw inside:** new pen, pencil, shape and text art goes into the group and is mirrored as it is drawn.
  - **Release or Expand:** stop repeating, or keep the copies as real objects.
  - **New agent commands:** `vector.makeSymmetry`, `vector.setSymmetry`, `vector.releaseSymmetry`, `vector.enterSymmetry` and `vector.exitSymmetry`.
  - `vector.addShape` and `vector.addPath` take a `parentId`.
  - **New components:** `VectorSymmetryPanel` for React and Svelte.

### Patch Changes

- 2de12be: A live Contour path effect: concentric offset steps (inside, outside or to the centre) whose colours blend toward end colours, like CorelDRAW's Contour. Effect parameters gain a `color` kind, and the effects panels edit it.
- Updated dependencies [3e194c8]
- Updated dependencies [9dcd2eb]
- Updated dependencies [2de12be]
- Updated dependencies [023d27d]
  - @pixerate/editor@0.119.0

## 0.85.2

### Patch Changes

- 7f8d2f4: Faster vector rendering.

  - **Reuse:** `getVectorSceneRenderData` reuses render data for nodes an edit did not touch.
  - **Culling:** with `viewportSize`, nodes off screen are left out.
  - **Level of detail:** groups, text and instances under 2 screen pixels draw as one rectangle. The `lod` option sets the threshold.
  - **Canvases:** both canvases pass their size and skip unchanged nodes.

- Updated dependencies [7f8d2f4]
  - @pixerate/editor@0.118.0

## 0.85.1

### Patch Changes

- Updated dependencies [f5971d7]
- Updated dependencies [416c888]
- Updated dependencies [9eeae92]
- Updated dependencies [0048753]
  - @pixerate/editor@0.117.0

## 0.85.0

### Minor Changes

- 116de0e: Oils and thick paint in the paint editor. Wet oil runs on the wet simulation as a thick, slow-drying medium that blends into the wet paint it meets (`wet.medium`: watercolour, gouache or oil, with paint loading and thinner). Thick paint (`engine: 'impasto'`) gives a layer height and material channels (gloss, metallic) lit at render time by a movable light: impasto brush, paint tube, palette knife, roller, gloop pen and metallic paint, with paint loading and thinners. Instant dry, metallic paper, and relief and lighting saved with the document. New agent tools `set_lighting`, `get_relief`, `flatten_relief` and `set_instant_dry`; React and Svelte add impasto and medium menus in `<BrushPanel>`, a light section in `<PaperPanel>` and Instant dry in `<WetPanel>`.
- 3344fab: Procedural brushes, bristles, stickers and stencils in the paint editor. Particle brushes (`engine: 'particle'`: spring-and-mass strings, springs, orbits and flow particles, drawn as dots, lines or bead sequences), bristle brushes that splay, flatten, bend and run dry bristle by bristle, and sticker spray of procedural stamps that stay editable objects on a sticker layer (`list_stickers`, `update_sticker`, `arrange_stickers`, `remove_stickers`). Stencils: ruler and arc guides that strokes follow, and line and shape masks (`add_stencil`, `update_stencil`, `remove_stencils`), recorded with strokes so replays keep them. `@pixerate/editor/paint` adds `paintPathStroke` / `pathStrokeDabs` for brushstrokes along polyline paths with pressure and tilt profiles. React and Svelte add particle, bristle and stamp controls, stencil buttons and outlines, and `<StickerPanel>`.
- 116de0e: Time-lapse and high-resolution replay in the paint editor. `timeLapse()` repaints the painting from its recorded strokes and events (fills, clears, flattened relief and wet-media events at their simulation clock; wet strokes point by point, so wet paint flows as it did) and returns PNG frames, a video project of the frames and the ffmpeg command from the video editor's export path (`timeLapseZip` packs them); `renderHighRes({ scale })` repaints at 2–8× instead of upscaling. Fills, clears and relief flattening are now recorded for replays (`paintEvents`), and wet events record where they fall between strokes. New agent tools `export_time_lapse` and `export_high_res`; React and Svelte toolbars add Time-lapse and PNG 2×.
- 66ab4c4: Wet media in the paint editor (watercolour first). A lattice Boltzmann water and pigment simulation (`WetWorld` in `@pixerate/editor/paint`) runs on sparse 256 px tiles in WebAssembly SIMD, in Web Workers on shared memory when the page is cross-origin isolated and on one thread otherwise, with a TypeScript kernel that gives the same bits; the ~8 KB kernels load lazily as a separate chunk. Results are deterministic across browsers, kernels and thread counts. The paint editor gets wet brushes (Watercolour round, Wash brush, Watercolour rigger, Gouache) and wet tools (Add water, Dry, Blow, Wet blend, Wet smudge, Blot) with wet-in-wet, edge darkening, granulation, blooms, colour bleed, glazing, re-wetting, canvas tilt with drips and flow maps; dry now, pause, speed and a water overlay; wet paint dries deterministically on save and export, and undo restores the wet state. New agent tools: `get_wet_paint`, `advance_wet_paint`, `dry_paint`, `wet_paper`, `set_wet_settings`, `set_flow_map`, `set_canvas_tilt`, `pause_wet_paint`, `set_water_overlay`. React and Svelte add `<WetPanel>`, a wet tool menu in `<BrushPanel>`, and the wet clock and water overlay in `<PaintCanvas>`.
- 78e6f18: Gradient meshes and freeform gradients for vector paths.

  - Meshes are smooth Coons patches over a lattice of coloured points. Freeform gradients are colour points with spreads and lines.
  - Both render as SVG pattern tiles, move with their paths and round-trip through SVG.
  - In the Gradient tool, drag points to move them, click to add a freeform point and Alt-click to remove one.
  - New controller methods: `setMeshGradient`, `setMeshPoint`, `setFreeformGradient`, `addFreeformPoint`, `setFreeformPoint`, `removeFreeformPoint`, `setFreeformLines` and `getShading`.
  - New agent commands, one per controller method.
  - New `VectorShadingPanel` components for React and Svelte.

- 2a89b60: Vector Image Trace turns raster pixels into paths.

  - **Black and white:** traces by darkness or by alpha.
  - **Colour:** stacked paths, one per colour, after median-cut quantising.
  - **Options:** tolerance, minimum area and corner roundness.
  - **New API and agent command:** `traceImage`, `traceVectorImage` and `vector.traceImage`, which takes a PNG data URL.
  - **New components:** `VectorTracePanel` for React and Svelte.

### Patch Changes

- Updated dependencies [116de0e]
- Updated dependencies [3344fab]
- Updated dependencies [116de0e]
- Updated dependencies [66ab4c4]
- Updated dependencies [78e6f18]
- Updated dependencies [2a89b60]
  - @pixerate/editor@0.116.0

## 0.84.0

### Minor Changes

- 051ea82: Add CMYK and Lab document modes. CMYK PSDs now open through their embedded CMYK profile (or the default coated CMYK) instead of a plain ink approximation, and keep CMYK mode; Lab PSDs keep Lab mode. `setColorMode('cmyk' | 'lab' | 'rgb', { profile, intent })` (and the `set_color_mode` agent tool) keeps editing in RGB, soft-proofs a CMYK document through its profile, and makes `toPsd` write CMYK (with the profile in resource 1039) or Lab channels. `<ColorProfilePanel>` gets a Mode menu in React and Svelte.

### Patch Changes

- Updated dependencies [051ea82]
  - @pixerate/editor@0.115.0

## 0.83.0

### Minor Changes

- 08884db: Add colour management. New `@pixerate/editor/cms`: a TypeScript ICC engine (ICC v2 / v4 profiles with matrix/TRC, grey and LUT tags, ICC v4.3 writing, transforms with all four rendering intents and black point compensation, soft-proof chains, gamut checks, built-in sRGB, Display P3, Adobe RGB- and ProPhoto-compatible, Rec. 2020, grey, Lab and a synthetic coated CMYK, and embedded profiles in PNG / JPEG / PSD). The image editor gets a document colour profile (working space) in history and JSON, `assignProfile` / `convertToProfile` with intents and BPC, a colour-managed viewport, `setProofSetup` soft proofing with a gamut warning, profiles read from and written to PSD and embedded in PNG / JPEG exports, `convertColors`, and the `get_color_profile`, `assign_profile`, `convert_to_profile`, `set_proof_setup` and `convert_colors` agent tools. React and Svelte get `<ColorProfilePanel>` in the Layers tab.
- 3a2fc3d: Add 16-bit and 32-bit float layers, additively. `@pixerate/editor/raster` tiles may carry deep samples (`Uint16Array` sRGB or `Float32Array` linear light) next to their 8-bit rendering, so every 8-bit consumer, the paint editor included, works unchanged; new `deepTile`, `readDeepRegion`, `writeDeepRegion`, `convertSurfaceDepth`, `surfaceFromDeepPixels` and sample conversions. The image editor gets a document bit depth (`setBitDepth`, `bitDepth`, Image › Mode as one undo step), opens and saves 16- and 32-bit PSDs at their depth (layers in Lr16 / Lr32), keeps deep samples in v3 JSON, and exposes `set_bit_depth` plus `bitDepth` in `get_image_info` to agents. React and Svelte `<LayersPanel>` show a Bits per channel menu.
- e0f9a18: Vector connectors: open paths whose ends are glued to other objects' sides or centres.

  - Connectors follow those objects through every edit.
  - Routes can be straight, elbow (with an optional bend radius) or curved. `auto` sides pick the side facing the other end.
  - A Connector tool (X) shows connection sites as you draw. Settings round-trip through SVG.
  - New controller methods: `addConnector`, `setConnector`, `getConnectors` and `getConnectionSites`.
  - New agent commands: `vector.connect`, `vector.setConnector`, `vector.listConnectors` and `vector.listConnectionSites`.
  - New `VectorConnectorPanel` components for React and Svelte.

- 8438ea7: Vector constraints: CAD-style geometric constraints and dimensions between anchors, segments and round paths (coincident, collinear, concentric, fix, parallel, perpendicular, horizontal, vertical, tangent, smooth G2, symmetric, equal, distance, angle, radius, diameter) with named parameters and expressions, solved after every edit (edited geometry moving least), conflicts and redundancy refused, degrees of freedom, Auto Constrain, stable anchor ids, canvas glyphs and `vector.*Constraint` agent commands. React and Svelte add `VectorConstraintsPanel`.
- 056722d: Vector live corners: squircle corner smoothing (`corner.smoothing`, `setCornerSmoothing`, `smoothing` on `vector.setCorners`), Figma / iOS style continuous corners at any angle, with a Smoothing slider in the React and Svelte style panels.
- 48ba7ca: Vector frames and artboards with resizing constraints.

  - A group with `frame` set draws a background and clips its children, and selects and snaps by its rectangle. Top-level frames are artboards, and their names show on the canvas.
  - New ways to make and edit frames: the Frame tool (F), `addFrame`, `frameSelection` and `setFrame`.
  - When a frame is resized, its children follow their `resizing` constraints: left, right, left & right, centre or scale, and the vertical equivalents.
  - `frameToSvg` exports a single artboard. SVG export and import round-trip frames.
  - New agent commands: `vector.listFrames`, `vector.addFrame`, `vector.frameSelection`, `vector.setFrame`, `vector.setResizing` and `vector.exportFrameSvg`.
  - New `VectorFramePanel` components for React and Svelte.

- fa91d30: Vector symbols and instances: `VectorDocument.symbols` and `instance` nodes that draw a symbol through a transform that may scale and skew, Make Symbol, Place, Replace, Detach, per-instance tints and hidden parts, Edit Symbol in isolation mode (the document dimmed behind, undo stepping in and out), SVG `<symbol>` / `<use>` export and import (foreign `<use>` included) and `vector.*Symbol` agent commands. React and Svelte add `VectorSymbolsPanel` and draw isolation mode in the canvas.
- 1747793: Vector text: point, area and path text nodes in `@pixerate/editor/vector`, with styled runs, paragraph styles, the Type and Type on a Path tools, on-canvas editing, Create Outlines, SVG text export / import and `vector.*Text` agent commands. Text lays out with the engine of the image editor's type layers, now shared in `src/text` (the image editor re-exports it unchanged), and a built-in OpenType reader (`parseOpenTypeFont`, `loadOpenTypeFont`) gives the outline shaper glyphs from TrueType, CFF and WOFF files. React and Svelte add `VectorTextPanel` and `VectorTextElement`, and the canvases take typing through a hidden textarea.
- 6224007: CAD-style drawing aids in the vector editor: object snap tracking, polar increments and typed dimensions.

  - **Object snap tracking:** rest on an anchor to acquire it. It then sends alignment paths, plus an open path's extension, and points snap where those paths cross.
  - **Polar tracking:** pick an increment (`vectorPolarAngles`), optionally measured from the last segment.
  - **Typed entry while the pen draws:** a distance, `length<angle`, an `@offset` or a position. `placePenPoint` does the same from code, and `addPathByDimensions` draws a whole path from dimensions.
  - **New agent commands:** `vector.getSnapOptions`, `vector.setSnapOptions` and `vector.addPathByDimensions`.
  - **Bindings:** the canvases draw tracking markers and the typed entry, and the toolbars gain a polar increment picker.

### Patch Changes

- Updated dependencies [08884db]
- Updated dependencies [aade46b]
- Updated dependencies [3a2fc3d]
- Updated dependencies [e0f9a18]
- Updated dependencies [8438ea7]
- Updated dependencies [056722d]
- Updated dependencies [48ba7ca]
- Updated dependencies [dbed701]
- Updated dependencies [fa91d30]
- Updated dependencies [1747793]
- Updated dependencies [6224007]
  - @pixerate/editor@0.114.0

## 0.82.0

### Minor Changes

- 320bfb0: Add the image editor's retouching tools on the shared brush engine: Clone Stamp (aligned or non-aligned source point, sampling the layer, the layers up to it or all layers), Healing Brush and Spot Healing Brush (Poisson seamless cloning, proximity match or a smooth fill), Smudge, Dodge and Burn (shadows / midtones / highlights, exposure, Protect Tones) and Sponge (saturate / desaturate, vibrance). They respect pressure, the selection, locks and mask targeting, and each stroke is one undo step. `@pixerate/editor/paint` exports the kernels (`applyRetouchToTile`, `RetouchDabStroke`, `healPixels`, `spotHealPixels`, `seamlessClone`, `dodgeBurn`, `sponge`). The image editor gains `setCloneSource`, `setPaintOptions({ retouch })`, Alt-click to set the source, shortcuts S / J / Shift+J / O / Shift+O, and ten agent tools (`clone_stamp`, `heal_brush`, `spot_heal`, `smudge`, `dodge`, `burn`, `sponge`, `get_retouch_options`, `set_retouch_options`, `set_clone_source`). `<BrushOptionsBar>` shows each tool's options in React and Svelte.

### Patch Changes

- Updated dependencies [320bfb0]
  - @pixerate/editor@0.113.0

## 0.81.0

### Minor Changes

- 1069f21: Shape and type tools in the React and Svelte image editors. `<ImageEditor>` gains a Shape tool (drag to draw live rectangles, ellipses, polygons, stars and lines; Shift for squares, circles and 45° lines, Alt from the centre) and a Type tool (click for point text, drag for a paragraph box, click existing text to edit it on the canvas with a caret, selection, arrow keys, Backspace / Delete, Enter, Cmd/Ctrl+A and IME input; Esc finishes). New `<ShapeOptionsBar>` (kind, fill, stroke, width, radius, sides, points, line weight and arrowhead; edits the active shape too) and `<TypeOptionsBar>` (font from the editor's fonts, size, bold, italic, colour, alignment; styles the selection while editing). `<LayersPanel>` shows thumbnails with a badge for shape and type layers and warns about missing fonts. Core adds the shared logic (`ShapeDrawGesture`, `applyShapeOptions`, `TypeToolGesture`, `TextEditSession`, `typeLayerAt`, `layerHasThumbnail`, `layerWarning`), the `shape` and `type` tools and the renderer's `textEdit` overlay. The demo's Image tab adds a poster agent script.

### Patch Changes

- Updated dependencies [84adf61]
- Updated dependencies [1069f21]
  - @pixerate/editor@0.112.0

## 0.80.1

### Patch Changes

- Updated dependencies [890d424]
  - @pixerate/editor@0.111.0

## 0.80.0

### Minor Changes

- a48e5ce: Paint editor blending UI, in parity for React and Svelte. `BrushPanel` gains an engine section from the shared `brushEngineControls`: blender strength and blend distance, smudge strength and length, pick-up and mix ratios, Mixer Brush load, Pigment / RGB mixing, a dirty-brush toggle, multi-colour mode, colours, order, softness and dabs per colour, and a swatch of what the brush carries with Load / Clean. It also has a brush blend menu grouped into Standard and Paint modes. The `ColorPanel` mixing pad gains a pick sample size, a Mix button for the paint and second colours in parts, and Keep pad with a list of kept pads. Core adds the shared helpers `brushEngineControls`, `multiColorSliders`, `patchBrushValue`, `brushLoadColor`, `PAD_SAMPLE_SIZES` and `padSampleRadius`, and the palette knife becomes a pigment smudge that drags streaks of both paints.

### Patch Changes

- Updated dependencies [b15241c]
- Updated dependencies [a48e5ce]
  - @pixerate/editor@0.110.0

## 0.79.1

### Patch Changes

- Updated dependencies [401f685]
  - @pixerate/editor@0.109.0

## 0.79.0

### Minor Changes

- 079cf0b: Paint editor agents now work directly on the canvas. `PaintDirector` acts out `paint_stroke` live with the agent's cursor (paced by the points' times, still one undo step), rubs `fill_layer` across the sheet and starts `replay_strokes` from the strokes it copies. Pass `director` to `createPaintEditorToolProvider`, and `presence` to `<PaintEditor>` / `<PaintCanvas>` (React `usePaintDirector`, Svelte `createPaintDirector`). `PaintEditorController.checkPoints` is now public.
- 4a4809e: Masks and clipping in the vector editor (`@pixerate/editor/vector`). A group with `mask: { type: 'clip' | 'alpha' | 'luminance', invert? }` uses its first (bottom) child as the mask: a clipping mask shows the other children inside the mask's outline, an opacity mask by its alpha or brightness, and `invert` swaps them. Hiding the mask turns it off. Hit-testing, bounds, snapping, outlines, booleans and the Pathfinder use the masked result, and open paths are cut where they cross the clip. The group's filters, opacity and blend mode apply to the masked result, and its path effects to the contents. SVG export writes `<clipPath>` / `<mask>` (with a lossless round-trip), and import now reads `clip-path` and `mask` references instead of skipping them. The controller adds `makeMask`, `releaseMask`, `setMaskOptions`, `editMask` and `editMaskContents` (Mod+7 and Mod+Alt+7), and agents get `vector.makeClippingMask`, `vector.makeOpacityMask`, `vector.setMaskOptions` and `vector.releaseMask`; `vector.list` reports each mask group's `mask`. Scene render data gives masked groups a `mask` (`VectorRenderMask`), and the overlay gives mask indicators (`masks`). React and Svelte draw masks in `VectorCanvas` (`VectorMaskedNodes`), add `VectorMaskPanel` to the style panel (make, release, type, invert, on / off, Edit Mask, Edit Contents), and add mask actions to `VectorToolbar`. `eraseFromOutline` takes `keep: 'inside'` to keep the parts inside a region.

### Patch Changes

- Updated dependencies [079cf0b]
- Updated dependencies [4a4809e]
  - @pixerate/editor@0.108.0

## 0.78.1

### Patch Changes

- ccb32d4: Add four painterly blend modes to the shared blend set: `watercolor` (transparent washes that multiply per wavelength through the pigment model's spectra, so blue over yellow glazes green), `tint` (the source's colour on the backdrop's Oklab lightness, gently near white and black), `highlight` (coloured light added with a soft shoulder that never clips) and `shadow` (light taken away with ambient fill, so shading never crushes to black). They are ordinary `B(Cb, Cs)` modes, so the compositor, adjustment layers, effects and brushes all support them. `BlendModeInfo` gains `painterly`, `standard` and `description`; new `PAINTERLY_BLEND_MODES`, `isPainterlyBlendMode` and `standardBlendMode`. The paint editor's PSD export writes pigment and painterly layers as their nearest standard mode (watercolor and shadow as Multiply, tint as Color, highlight as Screen) with a warning, and a new `list_blend_modes` agent tool describes every mode. The React and Svelte layer panels group the blend menu into Standard and Paint modes (`BLEND_MENU_GROUPS`).
- Updated dependencies [ccb32d4]
  - @pixerate/editor@0.107.0

## 0.78.0

### Minor Changes

- 251520e: Add UI-agnostic image editor filter/crop presets (`IMAGE_FILTER_PRESETS`, `IMAGE_CROP_PRESETS`), depth mask controls (`DEPTH_MASK_CONTROLS`), normalized layer extraction (`extractNormalizedLayerItems`), and Svelte 5 safe canvas graph snapshotting (`snapshotCanvasGraph`).

### Patch Changes

- Updated dependencies [251520e]
  - @pixerate/editor@0.106.0

## 0.77.0

### Minor Changes

- a747f70: Paint editor components for React (`@pixerate/editor-react/paint-editor`) and Svelte (`@pixerate/editor-svelte/paint-editor`), in parity. Both include `PaintEditor`, `usePaintEditor` / `createReactivePaintEditor`, `PaintCanvas`, `PaintToolbar`, `BrushPanel`, `PaperPanel`, `ColorPanel` and `PaintLayersPanel`. `PaintCanvas` is a document-sized canvas that uploads only the tiles that changed, shown through the view's zoom, rotation and mirroring. It reads pen pressure, tilt and twist, uses coalesced events and draws a predicted tail, with palm rejection, middle-button pan, wheel zoom and Shift+wheel rotation. It draws guide overlays and floating reference images. `PaintToolbar` covers tools, history, view, symmetry, perspective, tracing and reference images, hand, save / open and PNG / JPEG / PSD. `BrushPanel` has the library with thumbnails, settings, save, import and export. `PaperPanel` has the library and grain settings, which commit once on release. `ColorPanel` has an RYB / RGB wheel with harmonies, swatches and the mixing pad. Core adds the framework-free logic they share: `PaintGesture`, `PaintCanvasPresenter`, `handlePaintShortcut`, `guideOverlay`, the slider tables, `renderColorWheel`, `decodeImageBlob` and `downloadBytes`.

### Patch Changes

- Updated dependencies [d4d4b6b]
- Updated dependencies [a747f70]
- Updated dependencies [205cba0]
  - @pixerate/editor@0.105.0

## 0.76.3

### Patch Changes

- Updated dependencies [d7c732e]
  - @pixerate/editor@0.104.0

## 0.76.2

### Patch Changes

- Updated dependencies [cc1964d]
  - @pixerate/editor@0.103.0

## 0.76.1

### Patch Changes

- Updated dependencies [8e64a1d]
  - @pixerate/editor@0.102.0

## 0.76.0

### Minor Changes

- 6893ce8: Vector appearance stack: paths can stack several fills and strokes (`fills` / `strokes`, bottom to top, fills under strokes), each with its own paint, opacity, blend mode and visibility, and each stroke with its own width, alignment, dashes, caps, joins, arrowheads and profile. `fill` / `stroke` stay as shorthands for the top layer, so existing documents and commands keep working. Nodes get a `blendMode` (the CSS `mix-blend-mode` set, named as in the image editor) and `filters`: drop shadow, inner shadow, outer and inner glow, layer blur and feather, drawn as one SVG filter per node in both canvases and in SVG export (with lossless round-trip; `fill-opacity`, `mix-blend-mode`, `feDropShadow` and blur filters are read from other SVGs, and `mergeStackedShapes` merges same-outline shapes into a stack). Hit-testing uses the topmost visible paint; Outline Stroke outlines each stroke layer; the gradient editor and tool can work on any layer. New controller methods (`addPaintLayer`, `updatePaintLayer`, `removePaintLayer`, `movePaintLayer`, `setPaintLayers`, `setBlendMode`, `addFilter`, `updateFilter`, `removeFilter`, `moveFilter`), agent commands (`vector.getAppearance`, `vector.addFill` / `updateFill` / `removeFill` / `moveFill`, the same for strokes, `vector.setBlendMode`, `vector.addFilter` / `updateFilter` / `removeFilter` / `moveFilter`, and `fills` / `strokes` on `setStyle`, `addShape` and `addPath`), and a `VectorAppearancePanel` in the React and Svelte style panels.

### Patch Changes

- Updated dependencies [6893ce8]
  - @pixerate/editor@0.101.0

## 0.75.0

### Minor Changes

- 2283b91: Warp in the Free Transform UI: a Warp mode in `FreeTransformTool` and both `<FreeTransformOptionsBar>`s draws the Bézier mesh (grid lines, anchors, handles) through the transform's corners. Drag an anchor or handle (the grid stays smooth across its lines) or pull anywhere inside the mesh. The bar offers Photoshop's fifteen presets with bend, horizontal and vertical distortion and orientation, and a Default / 3 × 3 / 5 × 5 grid. The warp and the corner transform commit together as one undo step. New exports: `WARP_STYLE_OPTIONS`, `WARP_GRID_OPTIONS`, `WarpBar`.

### Patch Changes

- Updated dependencies [2283b91]
  - @pixerate/editor@0.100.0

## 0.74.0

### Minor Changes

- 0768e49: Free Transform UI in React and Svelte: `<ImageEditor>` opens a Free Transform with Ctrl/Cmd+T or the Free Transform / Transform Selection buttons, draws the frame, eight handles and a movable reference point on the canvas, and shows `<FreeTransformOptionsBar>` (mode switch: Free, Rotate, Skew, Distort, Perspective; reference-point locator; X / Y, W / H % with a proportional chain, angle, H / V skew; interpolation; Commit / Cancel). Drags follow Photoshop: corners scale proportionally (Shift frees them, Alt scales from the reference point), sides scale one axis, Ctrl/Cmd distorts a corner or skews a side, Ctrl/Cmd+Alt+Shift makes perspective, outside rotates (Shift in 15° steps), inside moves; Enter commits, Esc cancels, arrows nudge. The shared model is `FreeTransformTool` in `@pixerate/editor/image-editor`, and the renderer draws it through the new `freeTransform` render option. `<LayersPanel>` gains a mask link (chain) button and a Link / Unlink Layer Mask menu item.

### Patch Changes

- Updated dependencies [0768e49]
  - @pixerate/editor@0.99.0

## 0.73.1

### Patch Changes

- Updated dependencies [a0e5115]
  - @pixerate/editor@0.98.0

## 0.73.0

### Minor Changes

- 348bdfe: Layer effects in the layers panel, in React and Svelte alike. `<LayersPanel>` shows an fx badge on every layer with effects (click it to switch them on or off) and an effects section for the active layer. A new `<LayerEffectsPanel>` holds that section and can also be used on its own. It has the master switch, Scale Effects, an "Add effect" menu, and each effect with its own toggle, remove button and every setting (sliders, colours, toggles, choices; a slider drag is one undo step). Core gains the shared view model: `layerEffectsPanel`, `layerEffectsBadge`, `LAYER_EFFECT_MENU`, `layerEffectControls` and `effectControlChange`.

### Patch Changes

- Updated dependencies [4aff6d9]
- Updated dependencies [348bdfe]
  - @pixerate/editor@0.97.0

## 0.72.1

### Patch Changes

- Updated dependencies [282d096]
- Updated dependencies [282d096]
  - @pixerate/editor@0.96.0

## 0.72.0

### Minor Changes

- 48866a3: Add a Mixer Brush. `@pixerate/editor/paint` gains `MixerStroke`: a reservoir loaded with paint plus a pickup well that takes up the canvas colour under each dab, with `wet`, `load`, `mix`, `loadEachStroke`, `cleanEachStroke` and `mixing: 'rgb' | 'pigment'` (Kubelka-Munk, so blue dragged through yellow goes green). The image editor adds the `mixer` paint tool (Shift+B) to `beginStroke` / `paintStroke` and `PaintGesture`, with `setPaintOptions({ mixer })`, `loadMixerBrush`, `cleanMixerBrush` and `emptyMixerBrush`; strokes respect the selection and locks and are one undo step. Agents get `tool: "mixer"` and `mixer` settings on `paint_stroke`, plus `get_mixer_brush`, `load_mixer_brush` and `clean_mixer_brush`. React and Svelte `<BrushOptionsBar>` show the Mixer tool with Wet / Load / Mix sliders, Load / Clean buttons, load and clean each stroke toggles and an RGB / Pigment toggle.

### Patch Changes

- Updated dependencies [48866a3]
- Updated dependencies [dd3d255]
  - @pixerate/editor@0.95.0

## 0.71.2

### Patch Changes

- Updated dependencies [755657f]
  - @pixerate/editor@0.94.0

## 0.71.1

### Patch Changes

- Updated dependencies [b4fb1bf]
  - @pixerate/editor@0.93.0

## 0.71.0

### Minor Changes

- 2111e79: Video editor: nested sequences (compound clips), phase 1. A project can hold `sequences` of `{ id, name, tracks }`, and a compound clip (`type: 'sequence'`, `sequence`, `in`) plays a stretch of one as a single picture and a single sound. `parseVideoProject` reads them (clip ids are unique across the project and its sequences; `speed` and `timeRemap` on a compound are refused for now), and `checkVideoProject` checks sequences' tracks like the project's own and reports `missing-sequence`, `sequence-cycle`, `unused-sequence` and a compound that plays past its sequence's end (`source-overrun`); transitions into a compound need sequence time either side of the cut. `videoFrameAt` makes a compound one layer (`type: 'sequence'`, `sequence`, `sourceTime`, `layers`) to which its opacity, transform, blend, grade, LUT, fades, transitions and animations apply, and mixes its sequence's sound in through its volume and fades; nested layers and sounds are named by clip path (`comp/inner`). The canvas preview draws a compound's layers on an offscreen canvas (`VideoDrawOptions.scratch` now takes a slot per nesting level), SVG frames as an isolated `<g>` with the group filter, and `toVideoFfmpeg` builds each compound's sequence as a sub-graph on a transparent frame placed with the usual per-clip chain, checked against the preview's evaluation on a real ffmpeg. Trims, splits and slips of a compound move its `in`; clips inside sequences are read-only until phase 2, and EDLs mark compounds with a comment. New: `VideoSequence`, `VideoSequenceClip`, `videoSequenceDuration`, `videoSequenceMap`, `findVideoSequenceCycle`, `allVideoTracks`, `findVideoSequenceClip`, `videoFrameLeafLayers`, `describeVideoSequence`, and the agent tool `list_video_sequences`; `get_video_project` summarises sequences. The React and Svelte `VideoTimeline` label compound clips with their sequence, and `ClipInspector` shows the sequence and a mute switch for them.

### Patch Changes

- Updated dependencies [2111e79]
  - @pixerate/editor@0.92.0

## 0.70.0

### Minor Changes

- 951daf7: Video editor: an optional frame cache with prefetch for the preview, after Blender's sequencer cache. `VideoFrameCache` holds decoded source frames keyed by the file the preview plays (asset or proxy) and the source frame, so clips of one asset share them and edits never invalidate them. It prefetches the window ahead of the playhead (behind when scrubbing back), nearest first, a few at a time, within a memory budget. Eviction drops the frames furthest from the playhead, counting frames behind it as further, and never touches the prefetch window. Pass it as the controller's `frameCache` (or the engine's). `VideoPreviewEngine` then draws cached frames while paused, scrubbing or mid-seek, and keeps the frames it shows. Also new: `createVideoElementDecoder` (a browser decoder on hidden `<video>` elements), and `planVideoPrefetch`, `videoCacheEvictions` and `videoFrameRequestsAt` as pure helpers. New agent tool `get_video_preview_cache` reports the cache and which stretches play without waiting. The React and Svelte `VideoTimeline` draw the cached stretches under the ruler.
- 951daf7: Video editor: proxies. Video assets take `proxies` (`[{ scale, src, width?, height? }]`), smaller copies the preview plays instead of the original. The export, EDL and source times always use the original. The controller has a preview scale (`previewScale` option, `setPreviewScale`, `state.previewScale`): `auto` (by the canvas's shown size, the default), `full`, or a fraction that picks the smallest proxy at least that large. `VideoPreviewEngine` follows it and switches elements as it changes. `videoProxyFfmpeg` and `videoProxyPlan` build ffmpeg commands that make proxies: scaled to even sizes, H.264 with a short keyframe interval and no B-frames so seeks are cheap, sound kept, `faststart`. New agent tools `plan_video_proxies`, `set_video_proxies` and `set_video_preview_scale`; `get_video_project` reports the preview scale. The React and Svelte `VideoTransport` add a preview-size control when any asset has proxies, and `MediaBin` marks assets that have them. `videoShellQuote` is now exported.

### Patch Changes

- Updated dependencies [951daf7]
- Updated dependencies [951daf7]
  - @pixerate/editor@0.91.0

## 0.69.0

### Minor Changes

- 4f981e2: Image editor layer integrations. In documents with more than one pixel layer or group (`isMultiLayer`), `applyInpaintedImage` adds the result as a new layer above the active layer (limited to the selection) and `applyBackgroundRemovedImage` masks the active pixel layer with the result's alpha; single-layer documents keep replacing the Background, and both take `{ target: 'new-layer' | 'replace' }`. `toAIInputDataURL` gives hooks the matching input (the composite in new-layer mode). New `rasterizeLayer` (annotation layers to pixels, layer filters baked) with the `rasterize_layer` agent tool and a Rasterize Layer menu item; selection tools take `sample: 'composite' | 'active-layer'` (also on `select_by_color`); `toJSON({ assets: 'external', store })` and `loadJSONAsync(data, { store })` keep v3 layer pixels in an `ImageEditorAssetStore`. React and Svelte: an AI result target selector and a sample selector in `<SelectionOptionsBar>`.
- 4f981e2: Image editor: open and export Photoshop PSD / PSB files on top of the layer stack (a TypeScript port of a photocraft-psd subset). `loadPsd(bytes)` opens a file as the document (one undo step): pixel, group and adjustment layers (our ten kinds), user masks with density and feather, 26 blend modes, opacity, fill, clipping, visibility and locks map directly; type, smart-object, fill and shape layers come in as their stored pixels, and CMYK, Lab, grayscale, indexed, bitmap, 16- and 32-bit files are converted to 8-bit RGB, each loss reported as a warning naming the layers. `toPsd()` writes an 8-bit RGB PSD (PSB above 30 000 px) with real layers, groups, adjustment layers and masks, baking filters and depth masks. Documents without a source image (an opened PSD, a v3 document) now render. New agent tools `inspect_psd`, `import_psd` and `export_psd`; Open PSD… / Export PSD buttons in `<LayersPanel>` (React and Svelte, `psd` and `psdFileName` props); `readPsd`, `writePsd`, `importPsd`, `exportPsd`, `openPsdFile` and `downloadPsd` exports. `pnpm test:corpus` runs the reader and writer over 490 public PSDs.

### Patch Changes

- Updated dependencies [4f981e2]
- Updated dependencies [4f981e2]
  - @pixerate/editor@0.90.0

## 0.68.0

### Minor Changes

- 97fa696: Image editor layers: operations, agent tools and a layers panel. The controller gains `addPixelLayer` (empty, colour or image), `addGroup`, `duplicateLayer`, `removeLayer`, `moveLayer`, `setLayerProperties` (name, visibility, opacity, fill, blend, clipping, locks), `groupLayers` / `ungroupLayer`, `mergeDown`, `mergeVisible`, `flattenImage`, `offsetLayer`, `addLayerMask` / `applyLayerMask` / `removeLayerMask` / `setLayerMaskProps`, `layerViaCopy` (copy or cut), layer filters (`addLayerFilter`, `updateLayerFilter`, `removeLayerFilter`) and `getLayerThumbnail`; each validates first, throws a `LayerOperationError` with the reason, and is one undo step. New agent tools: `set_active_layer`, `add_pixel_layer`, `duplicate_layer`, `remove_layer`, `move_layer`, `set_layer_properties`, `group_layers`, `add_group`, `ungroup_layer`, `merge_down`, `merge_visible`, `flatten_image`, `offset_layer`, `add_layer_mask`, `apply_layer_mask`, `remove_layer_mask`, `set_layer_mask_properties`, `layer_via_copy`, `add_layer_filter`, `update_layer_filter` and `remove_layer_filter`; `add_adjustment_layer` takes `aboveId` / `parentId` and `render_preview` takes `layerId`. React and Svelte get `<LayersPanel>` (thumbnails, drag to reorder and nest, visibility, locks, opacity, fill, blend, clipping, mask thumbnails, layer menu), also as a Layers tab in `<ImageEditor>`.
- 97fa696: Image editor painting: a brush engine ported from photocraft, in the new shared `@pixerate/editor/paint` subpath (round computed tip with size, hardness, angle, roundness and spacing; opacity versus flow build-up; smoothing; pen pressure to size and opacity), Brush and Eraser strokes on pixel layers and layer masks (black hides, white reveals) limited by the selection and by transparency locks, Edit › Fill and Clear, and the Move tool. `beginStroke` returns a live stroke session (one undo step per stroke); `paintStroke`, `fillPixels`, `clearPixels`, `setPaintOptions`, `swapPaintColors` and `resetPaintColors` drive it, and `PaintGesture` / `handlePaintShortcut` give hosts the pointer handling and Photoshop shortcuts (B, E, V, [ ], Shift+[ ], 0–9, D, X). New agent tools `paint_stroke`, `fill_pixels` and `clear_pixels`. React and Svelte get `<BrushOptionsBar>` and a Paint tab in `<ImageEditor>` with pointer capture, coalesced events and a brush cursor.

### Patch Changes

- 504ac33: Add ImageEditorFit mode ('contain' | 'margin') to image editor geometry and renderer to allow edge-to-edge canvas fill without artificial letterboxing margins
- Updated dependencies [504ac33]
- Updated dependencies [97fa696]
- Updated dependencies [97fa696]
- Updated dependencies [97fa696]
- Updated dependencies [97fa696]
  - @pixerate/editor@0.89.0

## 0.67.0

### Minor Changes

- c78c7cc: Video editor: 3D LUTs on grades. `VideoGrade.lut` (`{ src, strength, name }`) applies a `.cube` file after the grade's other steps, mixed in at its strength. New `parseVideoCubeLut` (title, domain, input range; errors give the line), tetrahedral `applyVideoLut` and `applyVideoLutToPixels`, `videoLutFromFunction`, `videoLutToCube`, `videoLutSvgApproximation`, `videoGradeLook` (a preset that keeps the LUT), `videoLutEdits`, and `VideoLutCache` (`controller.luts`, with a `luts` loader option). The canvas preview draws LUT layers on a scratch canvas and runs them through the table (frames count as incomplete until the LUT loads). SVG frames approximate a LUT with curves and a colour matrix. The ffmpeg export uses `lut3d` (with `split` + `blend` at part strength, and `resolveLut` for file paths), checked against a real ffmpeg. New agent tools `set_video_lut` (reads the file first) and `remove_video_lut`; `apply_video_grade_preset` keeps a clip's LUT, and `render_video_frame` draws LUTs and says when one is approximate or missing. The React and Svelte `ClipInspector` add a LUT row (path or file, strength, remove).

### Patch Changes

- Updated dependencies [c78c7cc]
  - @pixerate/editor@0.88.0

## 0.66.0

### Minor Changes

- ed6d944: Video editor: colour scopes. Pure functions on RGBA pixels give a histogram (`videoHistogram`), a Rec. 709 luma waveform (`videoLumaWaveform`) and a vectorscope (`videoVectorscope`), sampled to a fixed cost, plus exposure figures (`videoExposureStats`: luma mean, median and percentiles, the share crushed or blown and per channel, saturation, average colour) with notes on what to fix (`videoExposureNotes`, `summarizeVideoScopes`), and drawn scope images (`videoScopeImage`). `VideoPreviewEngine` publishes the pixels it draws to `controller.previewPixels` (`VideoPreviewPixels`), marking frames whose media is still loading or seeking as incomplete. New agent tool `get_video_scopes` measures the rendered frame at any time, waiting for every picture to load; hosts without a preview pass `framePixels` (e.g. a frame decoded by ffmpeg). React and Svelte add `<VideoScopes>` and `<VideoEditor showScopes>`.

### Patch Changes

- Updated dependencies [ed6d944]
  - @pixerate/editor@0.87.0

## 0.65.0

### Minor Changes

- 68d6ff1: Video editor: speed ramps and freeze frames. Media clips take `timeRemap`: keys mapping clip time to source time after the in point. The slope is the speed, a flat stretch is a freeze, and eased keys glide between speeds (`videoSpeedRampKeys` builds them from `[{ duration, speed, toSpeed }]`, with ramps eased exactly). Ramps stay on the same frames of source through trims, splits and slips. `videoClipSourceTime` and `videoClipSpeedAt` read them, and the preview pauses and seeks through speeds browsers refuse. The ffmpeg export re-times the picture with `setpts` + `fps` + `tpad` and steps the sound with `atempo` pieces (checked frame by frame against a real render). New `set_time_remap` edit op, agent tools `set_video_speed_ramp`, `add_video_freeze_frame` and `remove_video_speed_ramp`, helpers `videoSpeedRampEdit`, `videoFreezeFrameEdit` and `videoSlowMotionRamp`. The React and Svelte `ClipInspector` add "Freeze 1 s here", "Slow-mo ramp" and "Remove ramp".

### Patch Changes

- Updated dependencies [68d6ff1]
  - @pixerate/editor@0.86.0

## 0.64.0

### Minor Changes

- a1474b8: Video editor: text-based editing. Assets take a `transcript` of words timed in the source, so it stays right however clips are cut; `parseVideoTranscript` reads Whisper-style JSON (word timings), SubRip and WebVTT (words spread across each cue). `videoTimelineTranscript` maps the words through clips, in points and speed onto the timeline, and `findVideoTranscriptText`, `findVideoFillers` (longest phrase first) and `findVideoTranscriptPauses` return timeline ranges that `videoRemoveRangesEdits` cuts out last first as one undo step. New agent tools `set_video_transcript`, `get_video_transcript`, `find_video_transcript_text`, `find_video_fillers`, `find_video_pauses` and `remove_video_ranges` (`get_video_project` lists a transcript as its word count). New `<TranscriptPanel>` in React and Svelte, also shown in `<VideoEditor>` (`showTranscript`): click a word to go to it, Shift-click to select a run and delete it, remove fillers, tighten pauses, and load transcript files per asset.

### Patch Changes

- Updated dependencies [a1474b8]
  - @pixerate/editor@0.85.0

## 0.63.0

### Minor Changes

- 9aea92b: Video editor: blend modes. Clips take `blend` (`normal`, `multiply`, `screen`, `overlay`, `darken`, `lighten`, `color-dodge`, `color-burn`, `hard-light`, `soft-light`, `difference`, `exclusion`, `add`), the modes CSS `mix-blend-mode`, the canvas and ffmpeg's `blend` filter share. `videoFrameAt` layers carry it, SVG frames and `drawVideoFrame` apply it, and the ffmpeg export blends each layer with the composite in RGB and lays the result back through the layer's alpha, so opacity, fades and partial coverage still apply (checked pixel by pixel against the CSS formulas; soft-light differs slightly in ffmpeg and says so in the notes). `update_video_clip` sets it, and the React and Svelte `ClipInspector` have a Blend menu. `VIDEO_BLEND_MODES` and `VIDEO_BLEND_MODE_LABELS` are exported.
- 9aea92b: Video editor: entrance and exit animations. Clips take `animateIn` / `animateOut: { effect, duration }` with effects `fade`, `rise`, `drop`, `slide-left`, `slide-right`, `zoom` and `pop` (which overshoots and settles). They are written out as keyframes on opacity, x, y and scale (`videoClipAnimated`), so previews, SVG frames and the ffmpeg export, drawtext titles included, play them the same way (checked against a real ffmpeg render). A property the clip keys itself is left alone and noted (`animation-keyed`); entrance plus exit longer than the clip are shortened and warned about (`animations-too-long`). Splits keep the entrance on the left part and the exit on the right. `update_video_clip` sets them, and the React and Svelte `ClipInspector` have Animate in / Animate out menus.
- 9aea92b: Video editor: colour grades. Clips take `grade: { exposure, contrast, saturation, hue, temperature, tint }`, applied as a fixed series of clamped colour-matrix steps that the canvas (CSS filters, with white balance as an SVG `feColorMatrix` the preview engine adds to the page), SVG frames and the ffmpeg export (`lutrgb`, `colorchannelmixer`) all share, so they agree (checked against a real ffmpeg render). `VIDEO_GRADE_CONTROLS` drives the schema, inspectors and clamping; `VIDEO_GRADE_PRESETS` (warm, cool, punchy, faded, black-and-white, bleach-bypass, day-for-night) apply at a strength with `videoGradePreset`; `applyVideoGrade`, `videoGradeCssFilter`, `videoGradeSvgFilter` and `videoGradeFfmpegFilters` are exported. New agent tools `apply_video_grade_preset` and `copy_video_grade`; `update_video_clip` sets `grade`. The React and Svelte `ClipInspector` add a look menu and a slider per setting. `drawVideoFrame` takes a `defineSvgFilter` option and `VideoPreviewEngine` a matching one.
- 9aea92b: Video editor: transitions take an `audioCurve` for the sound's fades through them, and crossfades and wipes now default to `equal-power`, so loudness holds steady across the cut instead of dipping by 3 dB halfway (dips stay linear). The preview, `videoFrameAt` and the ffmpeg export (`afade` curves) agree. `videoTransitionAudioCurve` is exported, `set_video_transition` takes `audioCurve`, and the React and Svelte `ClipInspector` show a "Transition sound" menu.
- 9aea92b: Video editor: push, slide and iris transitions. `push` slides the incoming clip in and the outgoing one out, `slide` brings the incoming clip in over the outgoing one, both eased and in any `direction`; `iris` opens a circle from the frame's centre. `videoFrameAt` moves the layers' rects (or gives them an `iris`), SVG frames and the canvas clip to the circle, and the ffmpeg export moves overlays with eased expressions and masks the iris with `geq` (checked against a real ffmpeg render); EDLs mark them as wipes. `VIDEO_TRANSITION_LABELS`, `videoTransitionHasDirection`, `videoTransitionEase` and `videoIrisRadius` are exported. The React and Svelte `ClipInspector` list the new types and show a direction menu for wipe, push and slide.

### Patch Changes

- Updated dependencies [9aea92b]
- Updated dependencies [9aea92b]
- Updated dependencies [9aea92b]
- Updated dependencies [9aea92b]
- Updated dependencies [9aea92b]
- Updated dependencies [9aea92b]
  - @pixerate/editor@0.84.0

## 0.62.0

### Minor Changes

- 658832b: Video editor: shaped sound fades. Media clips take `fadeInCurve` / `fadeOutCurve` (`linear`, `equal-power`, `s-curve`, `exponential`, `logarithmic`), the same curves ffmpeg's `afade` draws, so `videoFrameAt`, playback and the ffmpeg export agree (checked against a real ffmpeg render). Pictures still fade linearly. `videoFadeCurveGain`, `VIDEO_FADE_CURVES` and `VIDEO_FADE_CURVE_LABELS` are exported; `update_video_clip` sets and removes the curves; splits keep the fade-in curve on the left part and the fade-out curve on the right. The React and Svelte `ClipInspector` show a curve menu for each fade a media clip has.
- 658832b: Video editor: waveforms, sound levels and silence detection. `buildVideoAudioPeaks` turns decoded audio into a min / max peak pyramid that answers any stretch exactly at any zoom (`videoAudioPeakRange`, `videoAudioPeakSpans`); `videoClipWaveform` / `videoClipWaveformPath` draw what a clip plays through its in point, speed, volume and fades; `videoAudioLevels` and `findVideoAudioSilences` measure it. `VideoEditorController` gets an `audioPeaks` cache (`VideoAudioPeaksCache`, decoding each asset once with Web Audio by default, or with the `audioPeaks` loader you pass). New agent tools `get_video_audio_levels` and `find_video_silences` read a clip (timeline times, ready for `extract_video_range`) or an asset. The React and Svelte `VideoTimeline` draw waveforms in audio clips, with a `waveforms` prop (`audio`, `all` or `none`). `videoAssetHasSound` and `videoClipShowsWaveform` are exported.

### Patch Changes

- Updated dependencies [658832b]
- Updated dependencies [658832b]
- Updated dependencies [658832b]
- Updated dependencies [658832b]
  - @pixerate/editor@0.83.0

## 0.61.0

### Minor Changes

- d7e9278: Agents can take screenshots with a new `capture_view` tool. It captures the viewport, all content, the selection, items by id or a rect, as PNG or JPEG. The result has the image plus the captured rect and pixel scale, so a point in the image maps back to surface coordinates. Selection boxes, resize handles and agent cursors are left out unless `includeOverlays` is set.

  - Core (`/tools`): `createCaptureTool` / `createCaptureToolProvider` over any `CaptureSurface`, `rasterizeElement` (a DOM element drawn through an SVG `foreignObject`, no dependencies) and `createElementCaptureSurface` for any DOM view.
  - Canvas (`/canvas`): `createCanvasCaptureToolProvider` for React Flow / Svelte Flow canvases, in canvas units, framing nodes by id wherever the view is scrolled.
  - Image editor: `capture_view` is part of `createImageEditorToolProvider`. It works in natural image pixels, the same space as the selection tools, zooms up to 8× with hard pixel edges and can shade unselected pixels. `ImageEditorController.renderSourceView` renders the edited image without crop or rotation.
  - React: `useCanvasCapture`. Svelte: `createCanvasCapture`.

### Patch Changes

- Updated dependencies [d7e9278]
  - @pixerate/editor@0.82.0

## 0.60.1

### Patch Changes

- Updated dependencies [ed897da]
- Updated dependencies [ed897da]
  - @pixerate/editor@0.81.0

## 0.60.0

### Minor Changes

- 2e5b361: feat(core): professional edits for the video editor. New ops `slip_clip`, `roll_edit` and `slide_clip` (clamped to the media and neighbours, returning the delta applied), `lift_range`, `extract_range` and `split_at` (across tracks), each with its own agent tool (`slip_video_clip`, `roll_video_edit`, `slide_video_clip`, `lift_video_range`, `extract_video_range`, `split_video_at`). `add_clip` and `move_clip` take `mode: 'refuse' | 'overwrite' | 'insert'` (`ripple: true` on `add_clip` is now the same as `insert`, which cuts clips across the insert point instead of refusing). Tracks have `syncLocked` (default true): ripple inserts, trims, deletes and extracts now move every unlocked sync-locked track together (cutting clips across an opened edit point), and a ripple that would close time where another sync-locked track still has a clip is refused with the fix — turn `syncLocked` off on a music bed to keep the old per-track behaviour. Edit outcomes report `created`, `trimmed`, `removed`, `rippled` and `delta`. The React and Svelte timelines insert with Alt and overwrite with Shift while dragging a clip (`planVideoClipDrag` `placement`, `videoDragLabel`).

### Patch Changes

- Updated dependencies [2e5b361]
  - @pixerate/editor@0.80.0

## 0.59.0

### Minor Changes

- 6b082fd: feat(core,react,svelte): keyframes for video clips. A clip's `opacity`, `volume` and `transform` `x` / `y` / `scale` / `rotation` may now be `{ keys: [{ t, v, ease }] }` in clip time (ms from the clip's start), with `linear`, `hold`, `ease-in`, `ease-out`, `ease-in-out` or CSS cubic-bezier `[x1, y1, x2, y2]` easing. `videoValueAt` evaluates them for `videoFrameAt`, the canvas / SVG renderers and agents; the ffmpeg export bakes them to piecewise-linear expressions (alpha via `geq`, overlay x/y, `rotate` angle, `scale` with `eval=frame`, `volume` with `eval=frame`). Split partitions keys and inserts boundary keys (subdividing eased segments exactly), trimming the head and rate stretches keep keys on their frames, and `checkVideoProject` warns about `keyframes-outside-clip`. New `set_keyframes` edit op, `set_video_keyframes` / `remove_video_keyframes` agent tools, and keyframe toggles (add / remove at the playhead, type to set the key there) in the React and Svelte `<ClipInspector>`.

### Patch Changes

- Updated dependencies [6b082fd]
  - @pixerate/editor@0.79.0

## 0.58.0

### Minor Changes

- 3b6da42: feat(canvas,image-editor,vector): add `PIXERATE_BRAND_GRADIENT`, `isolateCanvasGestures`, UI-agnostic agent presence trajectory/rotation math and `AgentCursorPresence`, region mosaic/blur image filters (`applyRegionMosaic`, `applyRegionBlur`), and CSS transform scale compensation in `VectorCanvas`

### Patch Changes

- b15c054: Add computeDragBounds and computeDragBoundsFromPoints with modifier key options (Shift to constrain 1:1, Alt/Option to draw from center)
- Updated dependencies [b15c054]
- Updated dependencies [3b6da42]
  - @pixerate/editor@0.78.0

## 0.57.1

### Patch Changes

- Updated dependencies [ac38891]
  - @pixerate/editor@0.77.0

## 0.57.0

### Minor Changes

- 9e22068: Add a UI-agnostic video editor (`@pixerate/editor/video-editor`). Projects are plain JSON: video, audio and image assets on video and audio tracks, with media clips (in point, speed, volume, fades, opacity, fit, transform), titles, colour clips and markers. `applyVideoEdits` adds, moves, trims (with ripple), splits, deletes (with ripple) and closes gaps all or nothing, and never adds an error; crossfade, dip and wipe transitions play over the cut, with handle checks that say the longest transition that fits. `videoFrameAt` gives the layers and sounds at any moment, `VideoPreviewEngine` plays a project on a canvas in the browser, `VideoEditorController` adds undo, playback, selection and snapping, and projects export to an ffmpeg command or a CMX 3600 EDL. `createVideoEditorToolProvider` exposes 29 agent tools. React (`@pixerate/editor-react/video-editor`) and Svelte (`@pixerate/editor-svelte/video-editor`) add `<VideoEditor>`, `<VideoPreview>`, `<VideoTimeline>`, `<VideoTransport>`, `<ClipInspector>`, `<MediaBin>` and `useVideoEditor` / `createVideoEditor` with `useVideoEditorTools`.

### Patch Changes

- Updated dependencies [9e22068]
  - @pixerate/editor@0.76.0

## 0.56.2

### Patch Changes

- Updated dependencies [27c66fe]
  - @pixerate/editor@0.75.0

## 0.56.1

### Patch Changes

- Updated dependencies [b8500f6]
  - @pixerate/editor@0.74.0

## 0.56.0

### Minor Changes

- 015ef78: Animation scenes can have motion blur.

  - **Setting:** `scene.motionBlur` takes `shutter` (degrees, default 180) and `samples` (default 8, at most 32).
  - **Sampling:** each frame on the stage, in `render_animation_frame` and in contact sheets averages moments across the shutter (`motionBlurTimes`). There are more moments for faster motion and none when nothing moves, added exactly with `plus-lighter`.
  - **Unchanged:** `motionFrameToSvg` and the Flair and Lottie exports stay sharp, and the exports say so.
  - **Agents:** `set_animation_settings` sets or clears `motionBlur`.
  - **React and Svelte:** `SceneSettings` has a Motion blur select.

### Patch Changes

- Updated dependencies [015ef78]
  - @pixerate/editor@0.73.0

## 0.55.0

### Minor Changes

- c3f10fd: Animation scenes get drivers: properties that follow other nodes' properties.

  - **What they're for:** parallax, a wheel turning as it rolls, a shadow fading as something rises.
  - **How they work:** `scene.drivers` maps a source's change from rest, times `factor` plus `offset` and clamped, onto the target's x, y, rotation, scale or opacity, on top of its own commands. Chains are followed.
  - **Checks:** a loop between drivers is a `driver-cycle` error, and unknown nodes are named with "did you mean".
  - **Export:** Flair and Lottie sample driven properties wherever their sources change.
  - **Core:** `motionPropertyValue`, `applyMotionDrivers` and `motionDriverSources`. `formatMotionDrivers` and `parseMotionDrivers` read and write drivers one a line (`dot.x <- box.x * 0.5`).
  - **Agents:** a new `set_animation_drivers` tool, and `get_animation` lists drivers.
  - **React and Svelte:** `SceneSettings` has a Drivers box.

### Patch Changes

- Updated dependencies [c3f10fd]
  - @pixerate/editor@0.72.0

## 0.54.5

### Patch Changes

- Updated dependencies [2f6469d]
  - @pixerate/editor@0.71.0

## 0.54.4

### Patch Changes

- Updated dependencies [9728f84]
  - @pixerate/editor@0.70.0

## 0.54.3

### Patch Changes

- Updated dependencies [ea2b6d9]
  - @pixerate/editor@0.69.0

## 0.54.2

### Patch Changes

- Updated dependencies [97b6868]
  - @pixerate/editor@0.68.0

## 0.54.1

### Patch Changes

- Updated dependencies [21866a8]
  - @pixerate/editor@0.67.1

## 0.54.0

### Minor Changes

- 3c7b434: Animation scenes can play on a trigger: `trigger` is `click`, `hover`, `press` or `scroll`.

  - **Click export:** the Flair export turns each shot into a Flair step timed from the shot's start. The first shot plays on load, and each click plays the next.
  - **Hover, press and scroll:** these play, rewind or scrub the whole scene.
  - **Effects:** `toFlairVectorEffect` and the export tools carry the trigger, `FlairMotionExport.trigger` says what to pass to `SvgPlayer`, and `export*` options take `trigger` (null for none).
  - **Import:** Flair imports keep an effect's trigger.
  - **Lottie:** the Lottie export notes that it plays through.
  - **Checks:** `trigger-loop`, `click-one-shot` and `click-cue`.
  - **Agents:** `set_animation_settings` and `get_animation` handle `trigger`.
  - **React and Svelte:** the scene settings panel has a "Plays on" select.

### Patch Changes

- Updated dependencies [3c7b434]
  - @pixerate/editor@0.67.0

## 0.53.1

### Patch Changes

- Updated dependencies [aeeac37]
  - @pixerate/editor@0.66.1

## 0.53.0

### Minor Changes

- 28493c5: The animation editor can now be used by hand, not just played.

  - **`<AnimationEditor>`** (React and Svelte) brings together the stage, a playhead scrubber and panels for editing commands, shots and scene settings, with undo and redo (⌘Z / ⇧⌘Z). Pass `editable={false}` to get a player with no editing.
  - **`<PlayheadScrubber>`**: a time ruler with shot bands, beat-grid and narration marks, drag or arrow keys to scrub, play / pause, and a loop mode.
  - **`<CommandList>`**: a shot's commands in order. Add, reorder, duplicate and delete commands, and change `with` and `delay` inline.
  - **`<CommandInspector>`**: a form generated from `MOTION_COMMAND_SCHEMA`, the schema the agent tools take. Enums appear as selects, numbers show their units and limits, and nodes and targets have pickers. It shows the Flair primitive each command plays.
  - **`<EasePicker>`**: easing presets, including the springs, with a curve preview sampled from `evaluateEasing`. A spring is drawn over the time it takes to settle.
  - **Stage picking**: click an element in `<AnimationStage>` (`onPick` / `onpick`) to pick it, or shift-click to add it to or remove it from the selected command's targets. Picked elements and targets are outlined (`highlight`).
  - **`<ShotInspector>`**: a shot's label, hold, speed and camera framing, a cue picker for `at` (a beat or a narration word), and buttons to add, move and delete shots.
  - **`<SceneSettings>`**: loop, frame rate, stepped time, target length with a Fit button (`fitMotionScene`), a beat grid, and narration words.
  - Every change is one `controller.apply` edit, so it is one undo step. When an edit is refused, the reason is shown.
  - **Core:** the components share helpers: `motionCommandFields`, `parseMotionFieldInput`, `motionFieldEdit`, `defaultMotionCommand`, `motionCommandRows`, `duplicateMotionCommandEdit`, `motionEasingCurve` / `motionEasingPath`, `motionNodeAtElement`, `highlightMotionSvg`, `motionRulerTicks`, `fitMotionSceneEdits`, `motionCueChoices`, `parseMotionNarration` and `formatMotionNarration`.
  - **New edit and agent tool:** `move_command` reorders a command within its shot as one undo step.
  - **Flair import:** preset colours written as `[r, g, b]` channel arrays, as Flair's catalog writes them, are now read as hex.

### Patch Changes

- Updated dependencies [28493c5]
  - @pixerate/editor@0.66.0

## 0.52.0

### Minor Changes

- 2751617: The animation stage shows motion on a still.

  - **Onion skin:** faded ghost frames either side of the playhead. Ghosts are a set time apart, or fall on the moments commands start and end, and fade with distance.
  - **Motion paths:** a dashed line where each node's centre travels, with a dot where each change starts or ends.
  - **Core:** `motionGhosts`, `motionPath`, `motionMovingIds`, `motionPathsSvg` and `motionStageSvg`. `controller.toSvg` takes `onionSkin`, `motionPaths` and `motionPathColor`.
  - **React and Svelte:** `<AnimationStage>` and `<AnimationEditor>` take `onionSkin` and `motionPaths`.
  - **Agents:** `render_animation_frame` takes `onion_skin` and `motion_paths`, and a new read tool, `get_motion_path`, returns the path as numbers.
  - **Demo:** the animation tab has toggles for both.

### Patch Changes

- Updated dependencies [2751617]
  - @pixerate/editor@0.65.0

## 0.51.9

### Patch Changes

- Updated dependencies [333ad75]
  - @pixerate/editor@0.64.0

## 0.51.8

### Patch Changes

- Updated dependencies [2da00e7]
  - @pixerate/editor@0.63.0

## 0.51.7

### Patch Changes

- Updated dependencies [70ae8ed]
  - @pixerate/editor@0.62.0

## 0.51.6

### Patch Changes

- Updated dependencies [82031d8]
  - @pixerate/editor@0.61.0

## 0.51.5

### Patch Changes

- Updated dependencies [2feef94]
- Updated dependencies [c3503c6]
  - @pixerate/editor@0.60.0

## 0.51.4

### Patch Changes

- Updated dependencies [24703a8]
  - @pixerate/editor@0.59.0

## 0.51.3

### Patch Changes

- 49ce811: `ChartEditor`: beside the canvas, the inspector now scrolls within the canvas's height instead of stretching the editor to fit every section.

## 0.51.2

### Patch Changes

- Updated dependencies [5af1e38]
- Updated dependencies [5af1e38]
  - @pixerate/editor@0.58.0

## 0.51.1

### Patch Changes

- Updated dependencies [f362946]
  - @pixerate/editor@0.57.0

## 0.51.0

### Minor Changes

- 391d3d0: Mermaid diagrams reach parity with Ursula: pie, mindmap, quadrant, C4, architecture, sequence, gitGraph, Gantt, timeline, journey, XY and radar diagrams are now editable statement by statement (lossless, like flowcharts), with family layouts and their own pictures (`mermaidToScene`, also used by `mermaidToSvg`, thumbnails and PNG export). `parseSankey` and `parseTreemap` read sankey and treemap data. `familyUI` describes each family's shapes, defaults and data fields, and `checkFieldData` validates them. Agents get `set_diagram_node_data`, `set_diagram_edge_data`, `set_diagram_settings` and `set_diagram_title`, and `get_diagram` lists the fields and values. React and Svelte add `<MermaidFamilyScene>`, plus `scene` and `renameTarget` on `useMermaidDiagram` / `createMermaidDiagram` (which also take `{ sceneTheme, layoutOptions }` as a second argument).

### Patch Changes

- Updated dependencies [391d3d0]
  - @pixerate/editor@0.56.0

## 0.50.0

### Minor Changes

- f945529: Publish the vector animation editor (`@pixerate/editor/animation-editor`, `@pixerate/editor-react/animation-editor`, `@pixerate/editor-svelte/animation-editor`) and Mermaid diagram export. The 0.54.0 / 0.41.0 / 0.49.0 packages on npm were built before these landed (a release that failed part-way had already published those versions), so they do not contain them even though their changelogs list them.

### Patch Changes

- Updated dependencies [f945529]
  - @pixerate/editor@0.55.0

## 0.49.0

### Minor Changes

- ea93937: Mermaid diagrams can now be exported and previewed (ported from Ursula's thumbnails and PNG export). `mermaidToSvg` draws a standalone SVG that matches the canvas layout, with Mermaid styles, arrow heads and labels. `mermaidThumbnailSvg` fits it to a box. `rasterizeSvg` and `downloadDiagramPng` make PNGs in the browser. `createDiagramToolProvider({ renderSvg, rasterize })` adds a `render_diagram` agent tool. React and Svelte add `<MermaidThumbnail>`.
- 14bd63e: Add an MCP bridge (ported from Ursula): `@pixerate/editor/bridge` (Node only, no dependencies) runs one MCP server over stdio that drives editors open in a browser over a localhost WebSocket. It has an origin allowlist, an optional token, `list_editors`, an `editor` argument for picking an editor, cancellation, timeouts and port retry. The `pixerate-mcp-bridge` CLI starts it. Pages connect their `ToolRegistry` with `connectToolBridge` (`@pixerate/editor/tools`), which re-sends the tool list on change and reconnects after the bridge restarts. React and Svelte add `useToolBridge`.
- e4a0275: Add a UI-agnostic animation editor for vector artwork (`@pixerate/editor/animation-editor`), modelled on Lingo's scenes. A `MotionScene` is the vector editor's artwork plus shots of commands (enter, exit, draw, move, rotate, scale, fade, style, morph, follow a path, pulse, shake, live path-effect tweens) and camera moves, with timing taken from the content. `motionFrameAt` / `motionFrameToSvg` draw any frame, `checkMotionScene` reports coded issues with "did you mean" suggestions, `AnimationEditorController` edits all-or-nothing with undo and plays on an injectable clock, and `createAnimationEditorToolProvider` gives agents 22 tools. `toFlairSvgMotion`, `toFlairVectorEffect` and `toFlairEffectDocument` export to Flair's vector motion, catalog effects (with colour controls and presets) and effect editor. React adds `useAnimationEditor`, `useAnimationEditorTools`, `<AnimationEditor>`, `<AnimationStage>` and `<ShotTimeline>` (`@pixerate/editor-react/animation-editor`); Svelte adds `createAnimationEditor`, `useAnimationEditorTools` and the same components (`@pixerate/editor-svelte/animation-editor`).

### Patch Changes

- Updated dependencies [ea93937]
- Updated dependencies [14bd63e]
- Updated dependencies [e4a0275]
  - @pixerate/editor@0.54.0

## 0.48.0

### Minor Changes

- 883d9d7: Charts: error bars, logarithmic axes and reversed axes.

  - Series take `errorBars` (bar, line, area, scatter) and `xErrorBars` (scatter / bubble x): `fixed`, `percent`, `stddev` (around the series mean, as Excel), `stderr` or `custom` plus / minus amounts, with `direction` and `cap`. Drawn as `error-bar` marks, on stack tops when stacked, and included in the axis range. `chartErrorAmounts`, `describeChartErrorBars`, `chartErrorBarsOfType`.
  - Value axes and the scatter x axis take `scale: "log"` with `logBase` (2–1000, default 10): power or 1-2-5 ticks (`niceLogScale`), values of 0 or less skipped with a `values-skipped` warning, refused with percent stacking. `ChartValueScale.logBase`, `chartScaleToPixel` / `chartScaleFromPixel`; drags move by ratio and ↑ ↓ step by a tenth of a power.
  - Every axis takes `reverse: true`.
  - Office import / export reads and writes `c:errBars`, `c:logBase` and `c:orientation maxMin` (no longer reported as unsupported); Mermaid keeps them in the `%% @pixerate` comment.
  - `update_chart` / `update_chart_series` (tools and commands) describe the new fields; summaries and descriptions mention log and reversed axes and error bars.
  - `<ChartInspector>` (React and Svelte): Reverse and Log scale toggles with a log base on axes, and error bar type, amount, custom amounts, direction and caps on the selected series.

- 3acb651: Agent edits to Mermaid diagrams can now be acted out by a cursor (ported from Ursula's remote control): `DiagramDirector` moves, clicks, drags, connects and types on the canvas, draws a whole-diagram write statement by statement (`draftFrames`), and commits each call as one undo step (rolled back if the diagram changed underneath). Pass it to `createDiagramToolProvider({ director })`. The presence store, clock, cursor tween and per-actor queue (`PresenceStore`, `PerformanceQueue`, `createInstantPresenceClock`) move to `@pixerate/editor/animation` and are shared with `ChartDirector`, which now hides cursors after `linger` as documented. React adds `useDiagramDirector` and `<DiagramPresenceLayer>`; Svelte adds `createDiagramDirector` and `<DiagramPresenceLayer>`.
- d01edac: Add Mermaid diagrams (ported from Ursula): `@pixerate/editor/diagram` parses and writes flowchart, state, class and ER diagrams losslessly (untouched statements round-trip byte for byte, edits rewrite only what they touch, positions in a `%% @pixerate` comment; Ursula's `@ursula` comment is still read), with `DiagramController` (validated, undoable edits), `findMermaidSources` and 19 agent tools (`createDiagramToolProvider`). `@pixerate/editor/canvas` adds `mermaidToCanvas` (dagre layout with nested groups, stored positions blended with new nodes), `mermaidMovesFromCanvas`, `DiagramStream` for diagrams that are still being written, and Mermaid shape geometry. React adds `useMermaidDiagram`, `useMermaidStream`, `<MermaidDiagramNode>` and `<MermaidDiagramGroup>`; Svelte adds `createMermaidDiagram`, `createMermaidStream` and the same components.

### Patch Changes

- Updated dependencies [883d9d7]
- Updated dependencies [3acb651]
- Updated dependencies [d01edac]
  - @pixerate/editor@0.53.0

## 0.47.0

### Minor Changes

- 52ae1ba: Read charts from Excel, PowerPoint and Word files. `extractOfficeCharts` (and `extractXlsxCharts`, `extractPptxCharts`, `extractDocxCharts`) in `@pixerate/editor/chart` return every chart in a file as a `ChartSpec` with where it sits: the sheet and anchor cell in a workbook, the slide number in a deck. DrawingML and Office 2016 chartex charts are both read. `createOfficeChartToolProvider` gives agents `list_open_files`, `list_file_charts`, `get_file_chart` and `load_file_chart`, and React and Svelte register it with `useOfficeChartToolProvider`.

### Patch Changes

- Updated dependencies [52ae1ba]
  - @pixerate/editor@0.52.0

## 0.46.0

### Minor Changes

- e3c9c3e: Chart PNG previews. Core adds `rasterizeChartSvg` (resolves CSS-variable paints with `resolveChartSvgPaints`, so charts no longer draw black, then draws through a canvas at 2× with the longest side ≤ 1024 px), `createChartRasterizer`, `downloadChartPng` and `chartFileName`. `render_chart` now says when an image is worth its tokens, returns the layout warnings with SVG and PNG results, and the React and Svelte `useChartToolProvider` pass a browser rasterizer by default so `render_chart { format: "png" }` works out of the box (`rasterize: false` turns it off). `<ChartEditor>` gains a Download PNG toolbar button (`pngOptions`).

### Patch Changes

- Updated dependencies [e3c9c3e]
  - @pixerate/editor@0.51.0

## 0.45.0

### Minor Changes

- 39d5cba: feat(canvas,image-editor,vector): add `PIXERATE_BRAND_GRADIENT`, UI-agnostic agent presence trajectory/rotation math and `AgentCursorPresence`, region mosaic/blur image filters (`applyRegionMosaic`, `applyRegionBlur`), and CSS transform scale compensation in `VectorCanvas`

### Patch Changes

- Updated dependencies [39d5cba]
  - @pixerate/editor@0.50.0

## 0.44.1

### Patch Changes

- Updated dependencies [c286ab1]
  - @pixerate/editor@0.49.0

## 0.44.0

### Minor Changes

- 5c63bdd: Charts in documents: `createRichTextPreset({ chart: true })` adds a `chart` block node (a `ChartSpec` in `data-chart`, a static SVG in HTML, a ` ```mermaid ` block in markdown) and an inline `sparkline` node, with `insertChart`, `updateChart` and `insertSparkline` commands and `getDocumentCharts`. DOCX imports insert embedded charts as chart nodes when the schema has them (otherwise a caption and a data table, as before, now after the paragraph). `createReactChartNodeView` and `createSvelteChartNodeView` draw each chart with `<ChartCanvas>`: read-only until clicked, then editable with the inspector and data grid, with every edit an editor undo step. `createRichTextToolProvider` adds `list_document_charts`, `insert_chart`, `update_chart_in_document` and `insert_sparkline`. Adds `chartSceneToDomSpec` for drawing charts in ProseMirror `renderHTML`.

### Patch Changes

- Updated dependencies [5c63bdd]
  - @pixerate/editor@0.48.0

## 0.43.0

### Minor Changes

- 151685e: Chart editor: bubble, radar, waterfall, histogram, box, funnel and treemap charts; a secondary value axis; numeric-x scatter; date axes; trendlines with fits; marker shapes, per-point colours, label positions, bar spacing, fixed tick steps and spreadsheet format codes; presets and colour-blind checks; Mermaid and Office chart XML import and export, with charts in DOCX imports; streaming views, agent presence cursors and sparklines; layout warnings, summaries and accessible SVG; drag snapping, fine adjustment and Escape to cancel. Adds `createChartToolProvider` (28 agent tools) with `useChartToolProvider` in React and Svelte. `run_commands` takes `$N.path` result references and `atomic` batches, and schema errors suggest the argument you meant.

### Patch Changes

- Updated dependencies [151685e]
  - @pixerate/editor@0.47.0

## 0.42.1

### Patch Changes

- 31d12f7: Fix chart editor correctness bugs. Tick labels now use as many decimals as the step needs (a 2.5 step labels `0.0 | 2.5 | 5.0`, a 0.025 percent step labels `2.5%`). `niceScale` computes ticks as `first + i·step`, so ranges near 1e16 no longer emit duplicate ticks, and non-finite or ±`Number.MAX_VALUE` ranges stay finite. Stacked data labels pick dark or light text by the fill's luminance and are skipped when the segment is too short. No-op edits, and drags that end where they started, no longer record an undo step. `layoutChart` takes a `valueDomain` option and `ChartPointDrag` exposes `valueDomain`; the React and Svelte canvases pass it during a drag so the value axis no longer rescales under the pointer.
- Updated dependencies [31d12f7]
  - @pixerate/editor@0.46.1

## 0.42.0

### Minor Changes

- 2dc922d: Add a UI-agnostic chart editor (`@pixerate/editor/chart`, `@pixerate/editor-react/chart`, `@pixerate/editor-svelte/chart`). Bar, line, area, scatter, pie and donut charts (combos, stacked and 100% stacked, horizontal bars, smooth / step lines) are described by a validated JSON `ChartSpec`. `layoutChart` turns a spec into DOM-free drawing primitives with click targets, and `chartToSvg` exports them. `ChartController` edits data and presentation with selection, drag gestures and undo. The interaction helpers (`startChartPointDrag`, `handleChartKey`) are shared by both frameworks, and `createChartCommands` provides agent tools. React and Svelte add `ChartEditor`, `ChartCanvas` (click to select, drag bars and points, keyboard editing), `ChartDataGrid` (spreadsheet paste, CSV import), `ChartInspector`, and `useChartEditor` / `createChartEditor` with `useChartCommands`.

### Patch Changes

- Updated dependencies [2dc922d]
  - @pixerate/editor@0.46.0

## 0.41.1

### Patch Changes

- Updated dependencies [07d4fab]
  - @pixerate/editor@0.45.0

## 0.41.0

### Minor Changes

- da26571: Add distort tools and live envelopes to the vector editor.

  - Free Distort mode of the selection box (`setFreeDistort`, `state.freeDistort`): dragging a corner distorts the selection in perspective by an exact homography (Shift+Alt+Mod: symmetric perspective), a side moves its two corners and Mod-dragging a side skews along it. `distort(corners)` and `skew(ax, ay)` do the same from code, on rotated nodes too (mapped in document space, written back into each node's own space). One undo step per gesture.
  - Adaptive path mapping (`mapVectorSubpaths`, `mapVectorPoints`, `mapBezierPath`): curves stay Bézier paths through any map within a tolerance, refitted to fewer anchors where possible; straight lines stay straight under a projective map. User-space gradient handles are mapped with the shape. Homography helpers: `vectorHomography`, `applyVectorHomography`, `orderVectorQuad`.
  - A non-destructive `envelope` effect: Photoshop's fifteen warp presets (arc, arc lower / upper, arch, bulge, shell lower / upper, flag, wave, fish, rise, fisheye, inflate, squeeze, twist) with bend, horizontal / vertical distortion and orientation, or an editable bicubic mesh of rows × columns (split exactly with de Casteljau). Expand Appearance bakes it; Release gives its shape back as a path; Make with Top Object uses a closed path's outline as the envelope. Controller `envelope`, `makeEnvelopeWithTopObject`, `releaseEnvelope`; mesh helpers in `warp.ts`.
  - An Envelope tool (U) that drags the mesh's anchors and handles, or pulls the surface from inside a patch, drawn in the overlay of both canvases.
  - Agent commands `vector.distort`, `vector.skew` and `vector.envelope`.
  - React and Svelte: a Distort toggle in `VectorToolbar` (`showDistort`), `VectorEnvelopePanel` (in `VectorStylePanel`: Make with Warp / Mesh / Top Object, warp preset, bend and distortion sliders, orientation, mesh rows and columns, Release, Expand), and the Free Distort quad and envelope mesh on `VectorCanvas`. The Effects panel lists an envelope without its parameters, which the Envelope panel edits.

### Patch Changes

- Updated dependencies [da26571]
  - @pixerate/editor@0.44.0

## 0.40.0

### Minor Changes

- 2663d50: Upgrade gradients in the vector editor.

  - Gradient paints (`VectorGradient`, a superset of the canvas package's `CanvasGradientDef`, which is unchanged) gain conic, reflected and diamond styles; stop midpoints; sRGB / linear-light / Oklab interpolation and smoothness; pad / reflect / repeat spread; a radial focal point, focal radius and aspect; explicit start / end / aspect frames in the shape's box or its own space (the angle / centre shorthand still works, and node-space gradients follow scale and skew); and `strokeMode` (within, along or across a stroke).
  - Rendering and SVG export stay DOM-free and plain SVG: midpoints and colour spaces become extra stops, conic and diamond gradients and stroke modes become `<pattern>`s of linear-gradient tiles, and every field round-trips through `data-vector-gradient`. Import reads `fx`, `fy`, `fr`, `spreadMethod`, `gradientTransform`, `gradientUnits="userSpaceOnUse"` and `href` inheritance. `vectorPaintToSvg` now returns `{ value, defs }` and `scene.defs` holds `VectorPaintDef`s (gradients and patterns).
  - A Gradient tool (G): drag to set the vector, handles for start, end / radius, aspect and focal point, click the bar to add a stop, drag stops along it or off it to delete them, drag midpoints; one undo step per gesture.
  - Controller `setGradient`, `setGradientStop`, `addGradientStop`, `removeGradientStop`, `reverseGradient`, `setGradientTarget` and `selectGradientStop`; agent command `vector.setGradient` and a gradient paint schema for `vector.setStyle`; blends mix the new fields.
  - React and Svelte: `VectorGradientEditor` (in `VectorStylePanel`: type, stops with colour, opacity, position and midpoint, colour space, smoothness, spread, stroke mode, reverse), `VectorGradientAnnotator` on the canvas, and `VectorGradientDefs` rendering patterns.

### Patch Changes

- Updated dependencies [2663d50]
- Updated dependencies [57c2fa0]
  - @pixerate/editor@0.43.0

## 0.39.0

### Minor Changes

- d8d1c26: Add non-destructive path effects and live booleans to the vector editor.

  - Paths and groups carry an editable effect stack (`effects`: Trim Paths simultaneous / individual, Round Corners, Pucker & Bloat, Twist, Zig Zag, seeded Wiggle Paths, Offset Paths with copies, Merge Paths, Repeater with an opacity ramp and fractional copies), stacked as in After Effects: effects act on every path above them and effects after a repeater act on its copies. `expandVectorAppearance` evaluates them in one cached place that rendering, hit-testing, bounds, snapping, booleans, the Pathfinder, Outline Stroke and SVG export read; anchors stay editable.
  - Controller: `addEffect`, `updateEffect` (slider drags merge into one undo step with `{ merge }` / `endMergedEdit`), `moveEffect`, `removeEffect`, `expandAppearance`, and `booleanOp(op, { live })` for live boolean groups whose operands stay editable, each with its own operation, folded with a prefix cache. The destructive `booleanOp` stays the default.
  - Agent commands `vector.addEffect`, `vector.updateEffect`, `vector.removeEffect`, `vector.expandAppearance` and a `live` option on `vector.boolean`; SVG export keeps effects and live booleans for round-tripping.
  - React and Svelte: an Effects section in `VectorStylePanel` (also `VectorEffectsPanel`) and a Live toggle for the toolbar's boolean buttons.

### Patch Changes

- Updated dependencies [d8d1c26]
  - @pixerate/editor@0.42.0

## 0.38.0

### Minor Changes

- a774bc8: Add live blends and path morphing to the vector editor.

  - `createVectorMorph` / `interpolateVectorPaths`: anchors inserted by arc length, the start and winding chosen by best fit and shape context, Procrustes in-betweens that turn rather than collapse, contours growing from points, open/closed pairs, live corners, rigid transforms, and paint (OKLab colours, resampled gradients, stroke width, opacity, dashes, width profiles). `evaluateVectorPathKeyframes` morphs path keyframes with the animation easings.
  - Blend groups (`blend`, `setBlendOptions`, `replaceBlendSpine`, `expandBlend`, `releaseBlend`, `addBlendKey`): keys plus in-betweens regenerated whenever a key changes, spaced by steps, distance or smooth colour, optionally following a replaced spine and oriented to it. A Blend tool (J), a spine overlay, `vector.blend` / `vector.blendOptions` / `vector.expandBlend` / `vector.releaseBlend` / `vector.replaceSpine` commands, and SVG round-trip.
  - React and Svelte: a Blend group in `VectorToolbar` (`showBlend`) and spine / Blend tool rendering in `VectorCanvas`.

### Patch Changes

- Updated dependencies [a774bc8]
  - @pixerate/editor@0.41.0

## 0.37.0

### Minor Changes

- e30e81c: Vector editor: more of the Width tool and profile-aware arrowheads.

  - Width tool: Alt-drag a width point's centre to slide a copy; dropping a slid point onto another makes a discontinuous point (the width steps there); Shift-click adds or removes width points from a multi-selection, dragging one of several selected points moves or widens them together, and Delete removes them all.
  - **Breaking:** `VectorEditorState.selectedWidthPoint` (one ref or null) is now `selectedWidthPoints` (a list, all on one path). New `selectWidthPoints(refs)` and `removeWidthPoints(refs?)`.
  - Width Point Edit: double-click a width point or a stroke with the width tool to edit its position and left / right side widths numerically. Headless as `state.widthPointEdit` with `openWidthPointEdit`, `commitWidthPointEdit`, `closeWidthPointEdit` and `setWidthPoint({ nodeId, index? }, { t, left, right })`, plus a `vector.setWidthPoint` agent command; React and Svelte `<VectorCanvas>` show the new `<VectorWidthPointEditor>` beside the point.
  - Arrowheads on variable-width strokes are sized from the profile's width at their end, with the stroke width as a floor (a taper to nothing still gets a full-size head).

### Patch Changes

- Updated dependencies [e30e81c]
  - @pixerate/editor@0.40.0

## 0.36.0

### Minor Changes

- a06095a: Shape Builder: Alt now erases the edges of closed outlines too, not only the pieces of unfilled open paths. The nearer of a line piece and an outline edge within tolerance is taken; an erased edge opens a closed subpath there, splits an open one or removes a subpath it runs all the way round, a filled open subpath runs round its invisible closing edge without it ever coming back, and an edge bounding a face deleted in the same gesture goes with that face. Results stay in each node's own space with its transform, `shapeBuilder()` and the `vector.shapeBuilder` command report the `edges` erased, and the overlay's `builder.lines` shows them. Hovered and dragged faces now get a 45° hatch (`builder.hatches`, from the new `hatchPath` helper) over the translucent fill, drawn by the React and Svelte canvases as `data-vector-builder-hatch`. New pathops helpers: `cutOutPiece`, `contourEnclosesArea`, `hatchPath`.

### Patch Changes

- Updated dependencies [a06095a]
  - @pixerate/editor@0.39.0

## 0.35.0

### Minor Changes

- 19884fe: Add Pathfinder extras, a Shape Builder tool and click-to-fill regions to the vector editor.

  - `VectorEditorController.pathfinder('divide' | 'trim' | 'merge' | 'crop' | 'outline' | 'minusBack')` in document space (rotated nodes, holes, live corners; unfilled stroked paths take part as their stroke's area), plus the `vector.pathfinder` command.
  - Shape Builder tool (M): hover highlights the face under the pointer, click or drag merges faces into one shape, Alt deletes faces and line pieces; `shapeBuilder`, `getShapeBuilderFaces` and the `vector.shapeBuilder` / `vector.shapeBuilderFaces` commands.
  - Paint Bucket tool (B) and `fillRegion`: fills the region the visible outlines enclose (crossings split, islands as holes, optional `editing.fillGap`), plus `vector.fillRegion`.
  - Core geometry: `pathfinder`, `PlanarMap`, `planarSplit`, `pathBooleanSelect` and `interiorPoint` in `@pixerate/editor/canvas`.
  - Overlay `builder` data; React and Svelte canvases draw the face highlights and both toolbars gain a Pathfinder group and a Gaps toggle.

### Patch Changes

- Updated dependencies [19884fe]
  - @pixerate/editor@0.38.0

## 0.34.0

### Minor Changes

- df0c7f3: Variable-width (tapered / profiled) strokes for the vector editor: `strokeWidthProfile` with left / right side scales and monotone interpolation, presets (taper start / end / both, bulge, pinch, teardrop, wave, pressure) and parametric taper / wave generators; exact outlines refitted to Bézier curves (caps, joins, dashes, live corners, arrowheads and alignment) used for rendering, hit-testing, SVG export (round-trips the profile) and Outline Stroke; a Width tool (W) with draggable width points; pencil strokes record pen pressure; a `vector.setWidthProfile` agent command; and a profile picker with reset in both style panels. The polygon boolean engine classifies edges with a band index, making large overlays much faster.

### Patch Changes

- Updated dependencies [df0c7f3]
  - @pixerate/editor@0.37.0

## 0.33.0

### Minor Changes

- 6e84d7b: Vector editor: live corners and stroke options. Any corner anchor can carry a radius (`anchor.corner = { radius, kind }`, kinds `round`, `inverted`, `chamfer`); the anchors stay sharp and `expandVectorCorners` (called by `subpathsToBezier`) draws the cut at render, hit-test, bounds, boolean, outline and export time, as a true arc at any angle that also follows curved sides and shrinks to fit short ones. The rectangle, polygon and star tools (and `<rect rx>` on import) now set corner radii instead of baking curves (`rectSubpath(bounds, radius)` returns four anchors with corners), `setCornerRadius` / `setCornerKind` edit them, and the direct tool shows draggable corner widgets (Alt-click cycles the kind). Strokes gain `strokeAlign` (`center`, `inside`, `outside`; closed shapes only) and arrowheads (`startArrow` / `endArrow`: triangle, arrow, open, circle, square, bar; `arrowAlign` `extend` / `tip`; `startArrowScale` / `endArrowScale`), drawn by both `VectorCanvas`es with clip paths / masks, respected by hit-testing, and exported to SVG as a double-width stroke with a clip or mask plus filled heads (or `{ strokes: 'outline' }`), which import merges back. New `outlineStroke()` action (toolbar ⊡) and helpers `vectorStrokeParts`, `vectorStrokeOutline`, `vectorCorners`, `getVectorCornerWidgets`. `getVectorSelectionStyle` reports the new fields, both `VectorStylePanel`s edit alignment, heads and corner radius / kind, and the agent commands add the fields to `vector.setStyle` plus `vector.setCorners` and `vector.outlineStroke`.

### Patch Changes

- Updated dependencies [6e84d7b]
  - @pixerate/editor@0.36.0

## 0.32.0

### Minor Changes

- 79c9606: Vector editor: path editing upgrades. Deleting points now keeps the shape (the neighbouring handles are refitted to follow the removed segments as closely as possible; `deleteAnchors(refs, { keepShape: false })` or `setEditing({ keepShapeOnDelete: false })` turns it off). Dragging a segment with the direct tool bends it through the pointer (a click still selects it); `bendSegment(ref, to, t)`. Dragging a lone point can bend its two segments like the Curvature tool (`setEditing({ curvatureMoves: true })`, Alt during the drag flips it; `moveAnchor(ref, to, { curvature })`). New clean-up actions: `joinPaths` (Mod+J), `averageAnchors` (Mod+Alt+J), `removeRedundantPoints`, `smoothPaths` and `cutAtAnchors`. New tools: Scissors (C, cut a path at a point), Knife (K, cut filled shapes along a freehand stroke with no gap between the pieces) and Eraser (E, rub out a round stroke from fills and outlines; `eraserSize`), also as `cutPathAt`, `knife(points)` and `erase(points)`. The pencil gains lazy-mouse smoothing (`pencilSmoothing`) and optional ink-to-shape recognition (`recognizeShapes`: lines, rectangles, ellipses, polygons). Everything edits in each node's own space, so rotated nodes work. New agent commands `vector.deleteAnchors`, `vector.moveAnchor`, `vector.bendSegment`, `vector.join`, `vector.average`, `vector.removeRedundantPoints`, `vector.smooth`, `vector.cut`, `vector.knife`, `vector.erase` and `vector.setEditing`; geometry helpers in `pathEdit` / `pathCut` / `ink` (`removeAnchorKeepingShape`, `bendSegment`, `curvatureMoveAnchor`, `cutSubpathAt`, `joinSubpaths`, `knifePath`, `eraseFromFill`, `LazyMouse`, `recognizeInkShape`, …) and `fitCubicWithTangents` in the curve fitter. The `e` key now picks the eraser (the ellipse tool stays on `o`). Both `VectorCanvas`es draw the knife and eraser strokes, the pencil string and the scissors cut point, and both `VectorToolbar`s add a path-editing group (`showPathEdit`).

### Patch Changes

- Updated dependencies [79c9606]
  - @pixerate/editor@0.35.0

## 0.31.0

### Minor Changes

- 8f7604e: Vector editor: smart guides and object snapping. Moves, selection-box resizes, anchor and handle drags, the pen and the shape tools snap to other objects' anchors, paths, path intersections (curve–curve included), perpendicular and tangent points, bounding-box edges and centres, the artboard and construction angles; moves also space themselves evenly between neighbours, and resizes and new shapes match other objects' widths and heights. Everything works in document space, so rotated nodes snap exactly. `snap` options are now `{ grid, objects, guides, threshold, angles }` (objects and guides on by default, 5 px pull), hold Cmd / Ctrl during a drag to bypass snapping, and `toggleSnapping()` flips object snapping. `state.guides` and `getVectorOverlayRenderData(...).guides` expose the labelled guide lines ("anchor", "centre", "intersect", "path", "align", gap and size labels). New `VectorSnapTargets` (gathered once per gesture, bisection lookups) for custom tools, and `segmentIntersections` in the path ops. The React and Svelte `VectorCanvas` draw the guides (`guideColor` prop) and both `VectorToolbar`s add a snapping toggle (`showSnap`).

### Patch Changes

- Updated dependencies [8f7604e]
  - @pixerate/editor@0.34.0

## 0.30.1

### Patch Changes

- dcc38d0: Vector editor: nodes get an optional rigid `transform` (rotation + translation) so rotated shapes and groups keep a rotated selection box. `transformVectorNode` now composes the matrix, keeps the rotation in `transform` and bakes scale / skew / mirroring into the anchors (stroke widths and hit tolerances stay exact). Resize handles, `scale` and `flip` work along the selection's own axes, `setRotation` sets an absolute angle (also as `angle` on the `vector.transform` command, and `rotation` in `vector.list`), anchors and handles are edited in each node's own space, booleans and combine work in document space, SVG import keeps rotations and export writes `transform="matrix(…)"`. New helpers: `decomposeRigid`, `matrixRotation`, `vectorNodeRotation`, `vectorWorldMatrix`, `vectorParentMatrix`, `vectorPathWorldBezier`, `invertMatrix`, `getAnchorWorld`, `getVectorSelectionFrame` and `getVectorSelectionBoxGeometry`. The React and Svelte canvases render node transforms and the rotated selection box.
- Updated dependencies [dcc38d0]
  - @pixerate/editor@0.33.0

## 0.30.0

### Minor Changes

- 4f79b3b: Add a UI-agnostic vector editor. `@pixerate/editor/vector` has a document model of Bézier paths (corner / smooth / symmetric anchors, compound paths, groups, gradients), a headless `VectorEditorController` with select, direct-select, pen, pencil, rectangle, ellipse, polygon, star and line tools driven by pointer and key events, transforms with selection handles, boolean operations, align / distribute, grouping, stacking, grid snapping, copy / paste, a viewport and one undo step per gesture, plus scene / overlay render data, DOM-free SVG import / export and `createVectorCommands` for agents. `@pixerate/editor-react/vector` and `@pixerate/editor-svelte/vector` add `VectorEditor`, `VectorCanvas`, `VectorToolbar` and `VectorStylePanel` with `useVectorEditor` / `createVectorEditor` and `useVectorCommands`.

### Patch Changes

- Updated dependencies [4f79b3b]
  - @pixerate/editor@0.32.0

## 0.29.0

### Minor Changes

- bf3ebff: Support linear and radial gradients for canvas shapes and freehand drawing, and fix endcaps preservation on stroke completion.

  - Added gradient data models, angle-to-coordinate calculations, presets (`CANVAS_GRADIENT_PRESETS`), and SVG `<defs>` generation in core.
  - Updated `ShapePaint` and shape render pipelines to support gradient fills and strokes across React (`ShapeNode`) and Svelte (`ShapeNode.svelte`).
  - Added live gradient rendering preview to `CanvasDrawLayer` in both React and Svelte.
  - Fixed an issue where freehand pen/highlighter linecaps and joins were stripped upon finishing a stroke or creating single-point dots.

### Patch Changes

- Updated dependencies [bf3ebff]
  - @pixerate/editor@0.31.0

## 0.28.0

### Minor Changes

- a41385b: Add freehand drawing tools (pen, highlighter, eraser) for xyflow canvas:
  - `@pixerate/editor/canvas`: Streamline point smoothing, Bézier curve fitting to ShapeNode, eraser hit-testing, and headless CanvasDrawController with undo/redo history and batch deletion
  - `@pixerate/editor-react/canvas`: `useCanvasDraw` hook and `<CanvasDrawLayer>` interactive SVG overlay with live stroke preview, spacebar pan override, and viewport transforms
  - `@pixerate/editor-svelte/canvas`: `createCanvasDraw` rune and `<CanvasDrawLayer>` Svelte 5 component with reactive SVG overlay and cross-framework parity

### Patch Changes

- Updated dependencies [a41385b]
- Updated dependencies [9c8ab5d]
  - @pixerate/editor@0.30.0

## 0.27.0

### Minor Changes

- 41af28c: Add `@pixerate/editor-svelte/parameters`: `createParameters` and `useParameterCommands`, the field controls `ParameterSlider` (slider + number box), `ParameterToggle`, `ParameterSelect`, `ParameterColor`, `ParameterVector`, `ParameterImage`, `ParameterText`, `KeyframeDiamond` and `ParameterFieldControl`, and `ParametersPanel`, which renders a whole parameter schema with groups, presets, undo / reset / randomize and keyframe diamonds.

### Patch Changes

- Updated dependencies [41af28c]
  - @pixerate/editor@0.29.0

## 0.26.1

### Patch Changes

- ca79b03: Add the `@pixerate/editor/tools` subpath: `ToolRegistry`, `createToolRegistry`, `ToolRegistryError`, the agent tool types, `validateJsonSchema` and the static `EDITOR_MCP_TOOLS` definitions, with no TipTap, ProseMirror or dagre imports. Hosts that only combine tool providers (for example `createCommandToolProvider`) no longer need TipTap installed. `@pixerate/editor/agent` still re-exports all of it, and the TipTap-bound providers (`createRichTextToolProvider`, `createEditorMcpToolProvider`, ...) stay there. The React and Svelte tool-provider helpers now import their types from `/tools`.
- Updated dependencies [e06ae39]
- Updated dependencies [ca79b03]
  - @pixerate/editor@0.28.0

## 0.26.0

### Minor Changes

- 40d8cb2: Edit the variants of a canvas component set. Core adds `addCanvasVariant` (duplicate a variant with new ids and property values; new property names are added to every variant; duplicate combinations are refused; laid out next to the source or by the set's auto layout), `removeCanvasVariant` (refuses the last variant; instances switch to the closest variant, keeping overrides), `setCanvasVariantProperties`, `renameCanvasVariantProperty`, `renameCanvasVariantValue` and `getNextVariantValues`. The components controller gains undoable `addVariant`, `removeVariant`, `setVariantProperties`, `renameVariantProperty` and `renameVariantValue` with `can…` reasons, registered as `canvas.*` commands and agent tools (`add_variant`, `remove_variant`, `set_variant_properties`, `rename_variant_property`, `rename_variant_value`). React and Svelte `CanvasComponentsPanel` take an optional `components` (and `onError` / `onerror`) to show "+ Variant" on sets, inline property / value renames, and a per-variant menu (also on right click) to edit, duplicate or remove a variant.

### Patch Changes

- 40d8cb2: Spreadsheet defined names now survive the single-document save path. Apps that only save the document passed to `onDocumentChange` (including through `useSpreadsheetEditor` and `createReactiveSpreadsheet`) lost every defined name on reload. Each sheet document now has an optional `names` array: all the workbook-scoped names plus that sheet's own sheet-scoped names. The controller updates it on every change, including define, rename, delete, undo and redo.

  `new SpreadsheetController({ document })`, `loadDocument` and `addSheet({ document })` read these names back. Any `sheetId` in a document's names means "this sheet". When a workbook is loaded, `workbook.names` wins over the same names repeated in `sheets[*].names`, and names found only in sheet documents are added (the first sheet wins). `getWorkbook()` is unchanged: names stay in `names` only. Saved documents and workbooks without these fields load as before. `new SpreadsheetController({ workbook })` no longer changes the `id`, `name` or `names` of the sheet objects passed in.

- Updated dependencies [40d8cb2]
- Updated dependencies [40d8cb2]
- Updated dependencies [40d8cb2]
- Updated dependencies [40d8cb2]
  - @pixerate/editor@0.27.0

## 0.25.1

### Patch Changes

- Updated dependencies [41b2435]
  - @pixerate/editor@0.26.1

## 0.25.0

### Minor Changes

- 723b347: Add Figma-style components and instances to the canvas. `@pixerate/editor/canvas` turns a frame (or a wrapped selection) into a main component (`data.component`), places instances (`data.instance`) whose layers are real nodes copied from the main with stable source ids (`data.componentSource`), records edits inside instances as per-layer overrides (`data.componentOverrides`: text, fills, styles, visibility, auto layout padding / gap, token bindings, …) and rebuilds every instance when its main changes, keeping overrides and layer ids (`syncCanvasComponents(before, after)`). Component sets hold variants (`combineCanvasComponentsAsVariants`; switching variants keeps overrides the variants agreed on), and component properties drive layers (boolean → visibility, text → a `data` field, instance swap → a nested instance's main). Also: nested instances, swap, detach (keeps the look), reset overrides (all, per layer or per group), push overrides to the main, a "missing main" state when a main is deleted with `restoreCanvasMainComponent`, cycle prevention, deleting a layer inside an instance hides it, token bindings and per-instance modes inside instances, and links that survive JSON, copy / paste and duplication. `createCanvasComponentsController` makes each action one undoable step with `can…` checks giving disabled reasons; `createComponentCommands` (`@pixerate/editor/commands`) and `createCanvasComponentToolProvider` (`@pixerate/editor/agent`) expose them to the palette and agents. React adds `useCanvasComponents`, `<CanvasComponentsPanel>` and `<CanvasInstanceInspector>`; Svelte adds `createCanvasComponents`, `<CanvasComponentsPanel>` and `<CanvasInstanceInspector>`. Portions ported from FigCraft (MIT OR Apache-2.0).
- 723b347: Add keyframe animation for canvas nodes. `@pixerate/editor/canvas` stores per-property tracks in `node.data.animation` (so they copy, paste and duplicate with the node) for x, y, width, height, rotation, scale, opacity, fill, stroke, stroke width, corner radius and a motion path. Keyframes use hold, linear, CSS `cubic-bezier` presets or springs; colours interpolate in OKLab with premultiplied alpha; unsorted and duplicate keyframe times are handled. `evaluateAnimation` / `applyAnimation` return evaluated copies without touching the source and compose with `resolveCanvasTokens`. Editing helpers (`setKeyframe`, `updateKeyframe`, `deleteKeyframes`, `setKeyframeEasing`, `setTrackEnabled`, `moveKeyframes`, `scaleKeyframes`, `snapKeyframeDelta`, `copyKeyframes` / `pasteKeyframes`, `recordAnimationChanges`, `animateNode`) never apply partial edits. `AnimationPlayer` plays on an injected `Clock` with loop, ping-pong and playback rate. Export covers `sampleAnimationFrames`, CSS `@keyframes` (`exportCssAnimation`) and Web Animations (`toWebAnimations`). `createCanvasAnimationController` adds record mode, undoable edits and keyframe drags with snapping. `@pixerate/editor/commands` adds `createCanvasAnimationCommands`, which agents can also call as tools (for example `canvas.animation.animateNode`). React adds `useCanvasAnimation` and `<AnimationTimeline>`. Svelte adds `createCanvasAnimation` and `<AnimationTimeline>`. Portions ported from FilmCraft (MIT OR Apache-2.0).
- 723b347: Word (.docx) export and review import.

  - Core: new `@pixerate/editor/export` subpath (also re-exported from the root): `exportDocx(editorOrJSON, { styles, comments, author, privacy, title, remoteImages })` writes a dependency-free `.docx` with paragraph styles (`styles.xml` with `basedOn` / `next` / `link`), formatting, links, bullet / ordered / task lists, block quotes, code blocks, embedded images, tables (`gridSpan` / `vMerge` / header rows), tracked insertions, deletions, moves, formatting and block changes with authors and dates, and comments with replies and resolved state; returns a report of anything dropped. `privacy: "strip-authors"` anonymises names. Also `exportDocxBlob`, `createDocxParts`, `DocxExportController`, `downloadBlob`, `writeZip`.
  - Core: the DOCX importer reads comments (replies, resolved, author ids from `people.xml`) into `DocumentImport.comments` with `data-comment-id` ranges, tracked changes as review marks with `trackedChanges: "marks"`, and `styles.xml` into `DocumentImport.styles` (a style registry) with `data-style` on styled paragraphs; `Block Text` paragraphs become block quotes and `Code` paragraphs code blocks. `applyImportedReviewData` loads comments and styles into an editor (`importFilesIntoEditor` does it automatically). The HTML sanitizer now keeps `<ins>`.
  - React: `useDocxExport` and `ExportDocxButton`. Svelte: `createDocxExport` and `ExportDocxButton`.

- 723b347: Tables in the rich-text editor.

  - **Behaviour change:** `createRichTextPreset` now includes tables by default (TipTap's `table`, `tableRow`, `tableHeader`, `tableCell` nodes): resizable columns, header rows/columns/cells, `colspan` / `rowspan` (kept from pasted HTML and from DOCX and PDF import, which were previously flattened into paragraphs), cell `align` and `backgroundColor`, and table node selection. Pass `table: false` to keep the old flattening, or `table: { … }` to configure them. `createRichTextToolProvider` now also lists an `edit_table` tool when the schema has tables.
  - New table API: `TABLE_ACTIONS`, `getTableActionState` (with reasons such as "Place the cursor in a table first."), `runTableAction`, `getTableState`, `createTableStore`, `createTableCommands` (command registry: `table.insertTable`, `table.addRowAfter`, `table.mergeCells`, `table.toggleHeaderRow`, `table.goToNextCell`, `table.setCellAlignment`, …), `DEFAULT_TABLE_TOOLBAR`, `shouldShowTableBubbleMenu`, `createTableExtensions`.
  - Export: plain text writes table rows as lines of tab-separated cells; markdown writes GFM pipe tables (header alignment, escaped `|`) when representable and HTML otherwise; GFM tables in markdown import as tables. The HTML sanitizer now allows `colgroup`, `col` and `colwidth`.
  - Track changes: inserted and deleted rows, columns and tables are tracked as whole-block changes (reject removes inserted ones, accept removes deleted ones); header toggles are tracked block changes; merging/splitting cells is disabled while tracking. Whole-block changes inside tables are described as "Inserted 2 table cells".
  - React: `TableToolbar`, `TableBubbleMenu`, `InsertTableGrid`, `useTableMenu`. Svelte: `TableToolbar`, `TableBubbleMenu`, `InsertTableGrid`, `createTableMenu`.

- 723b347: Faster recalculation for formulas over ranges, and virtualised rendering of large sheets.

  - **Range-aware dependency graph** (`@pixerate/editor`): ranges are stored whole in an interval index (per column, plus a per-sheet index for ranges wider than 64 columns) instead of one key per cell, so `=SUM(A1:A50000)` and `=SUM(A:A)` are one entry each and an edit finds its dependents in O(log n + k). Only the dirty subgraph is recalculated, in topological order, with cycles, spills, cross-sheet / 3-D / defined-name references and LAMBDA unchanged. New: `IntervalIndex`, `extractReferenceDependencies`, `rangeDependencyKey`, `DependencyGraph.dependsOn` / `setVolatile` / `getVolatileKeys` / `detachSpilledCell` / `getIndexStats`, `getEvaluationPlan(keys, { includeVolatile })`, and `SpreadsheetController.getRecalculationStats()` (formulas evaluated by the last recalculation). `DependencyGraph.getDependencies` now returns range keys (`A1:A3`, `A:`) rather than every cell of a range.
  - **Volatile functions** (`NOW`, `TODAY`, `RAND`, `RANDBETWEEN`, `RANDARRAY`, also through defined names) now recalculate on every edit, as in Excel.
  - **Bulk loads**: CSV import, `importRows`, paste and autofill register formulas once and recalculate in one plan (one full evaluation when the grid grows); row and column lookups by id no longer scan the sheet, so a 50k-row CSV import goes from ~23 s to ~0.5 s.
  - **Single-cell edits** are undone from a record of that cell instead of a whole-sheet snapshot (an edit on a 50k-cell sheet: ~25 ms → ~0.2 ms).
  - **Evaluation fast paths**: `SUM`, `PRODUCT`, `AVERAGE`, `COUNT`, `COUNTA`, `MIN` and `MAX` read range arguments without materialising blank cells (`EvaluationContext.resolveRange` gets an optional `{ skipBlanks }` hint), large ranges read by several formulas are resolved once per recalculation, and formulas are parsed once for registration and evaluation.
  - **Fixes**: a blocked dynamic array no longer becomes `#CYCLE!` through its blockers, and stale spill edges no longer cause false cycles after re-entering an anchor or typing into a spilled cell.
  - **Virtualised rendering**: new core helpers `measureSpreadsheetView`, `getSpreadsheetViewWindow`, `getSpreadsheetScrollToCell` and `shouldVirtualizeSpreadsheet`. React (`useSpreadsheetViewport`) and Svelte (`createSpreadsheetViewport`) `SpreadsheetEditor`s render only the visible rows and columns plus overscan for sheets over 200 rows or 60 columns (`virtualize` prop: `'auto'` | `true` | `false`), keeping frozen panes, merged cells, row groups, conditional formats, selection, column resizing and keyboard navigation (the active cell scrolls into view). Smaller sheets render as before. `SpreadsheetGroupRow` accepts `labelColumns`, `leadingColumns`, `leftSpace` and `rightSpace` for windowed columns.

### Patch Changes

- 723b347: Fix scrolled rows showing through frozen rows in `SpreadsheetEditor`. The grid table used `border-collapse: collapse`, whose shared row borders are not repainted with sticky (frozen) cells, so thin slivers of the rows scrolling underneath appeared along each frozen row. The table now uses separate borders with zero spacing and draws each row's bottom border on its cells.
- Updated dependencies [723b347]
- Updated dependencies [723b347]
- Updated dependencies [723b347]
- Updated dependencies [723b347]
- Updated dependencies [723b347]
  - @pixerate/editor@0.26.0

## 0.24.0

### Minor Changes

- c96cabb: Add curve-preserving path operations for the canvas. A new Bézier path engine (`pathBoolean`, `unitePaths`, `intersectPaths`, `subtractPaths`, `excludePaths`, `dividePaths`, `normalizeBezierPath`) intersects curves directly (subdivision with Newton polishing, tangencies, coincident edges and T-junctions resolved; nonzero / evenodd fill rules) and rebuilds results from exact sub-curves of the inputs, falling back to the polygon engine (reported as `engine` / `fallbackReason`) only when it cannot resolve the input. Adds `offsetPath` (inset / outset with miter, round or bevel joins and loop removal), `outlineStroke` (SVG joins, caps, miter limit and dashes to a clean filled path) and arc-length / area / hit-test utilities (`bezierPathLength`, `bezierPathPointAtLength`, `bezierPathArea`, `pointInBezierPath`, …).

  Behaviour change: `combineShapeNodes` (and the arrange controller's Unite / Intersect / Subtract / Exclude / Divide) now use the curve engine by default, so results keep exact arcs and straight sides instead of fitted polylines; pass `engine: 'polygon'` (or `curves: 'lines'`) for the previous behaviour. Results also report `engine`.

  New undoable shape commands: `arrange.offsetShapes(distance, ids?, options?)` and `arrange.outlineStroke(ids?, options?)` (with `canOffsetShapes` / `canOutlineStroke`) in core, `useCanvasArrange` (React) and `createCanvasArrange` (Svelte); pure `offsetShapeNodes`, `outlineShapeNodeStrokes` and `applyShapeReplacement`; and `createShapeCommands` for the command palette / context menus. Portions ported from VectorCraft (MIT OR Apache-2.0).

- c96cabb: Add design tokens (Figma-style variables) with modes such as light / dark. The new dependency-free `@pixerate/editor/tokens` subpath has collections, modes (default, add / duplicate / reorder / remove), typed colour / number / string / boolean variables with per-mode values, aliases across collections with cycle and type checks, scopes for pickers, `resolveToken` with diagnostics, an undoable `TokenStore` with change events and transactions, W3C Design Tokens JSON import / export (merging by name, keeping ids, modes in `$extensions`) and CSS custom properties per mode (`exportTokensCss`, `getTokenCssVariables`). Deleting a variable or collection detaches aliases to their values. `@pixerate/editor/canvas` binds node properties (fill, stroke, stroke width, opacity, corner radius, auto layout gap and padding, text colour and size, visibility) to variables via `data.tokenBindings`, with an explicit mode per frame or group (`data.tokenModes`) inherited by descendants; bound values are written into the nodes (`resolveCanvasTokens`), survive copy / paste and duplication, and `detachTokenBindings` keeps the last value when a variable is deleted. React adds the `./tokens` subpath (`useTokens`, `useTokenStore`, `<TokensPanel>`) and `useCanvasTokens`, `<TokenBindingPicker>` and `<TokenModeSwitcher>` in `./canvas`; Svelte adds the same (`createTokens`, `<TokensPanel>`, `createCanvasTokens`, `<TokenBindingPicker>`, `<TokenModeSwitcher>`). Portions ported from FigCraft (MIT OR Apache-2.0).
- c96cabb: Image editor selections and masks. Core (`@pixerate/editor/image-editor`): 8-bit `SelectionMask` selections with magic wand (scanline fill, RGB or perceptual tolerance, contiguous / global, sample merged), colour / tone / hue range, rectangle / ellipse / lasso, replace / add / subtract / intersect, grow / shrink (exact distance transform), feather, border, smooth, invert, and guided-filter Refine Edge (radius, smart radius, smooth, feather, contrast, shift edge) for snapping coarse AI masks to image edges. Selections are undoable, saved run-length encoded as an optional `selection` key, shown as marching ants or a Quick Mask tint, and included in `toMaskDataURL()`. Adjustment layers get an optional `mask` with non-destructive density and feather (`applySelectionAsLayerMask`, `selectionFromLayerMask`), resampled through crop / rotation / flips. Selection- and mask-free documents serialize exactly as before. New agent tools: `get_selection`, `select_region`, `select_by_color`, `modify_selection`, `refine_selection`, `apply_selection_as_mask`. React and Svelte: `SelectionOptionsBar`, `RefineEdgePanel` and a Select & Mask tab in `ImageEditor`.
- c96cabb: PDF import now recovers document structure from the page layout. The new pure `analyzePdfLayout` reads multi-column pages in column order, removes running headers, footers and page numbers, re-joins hyphenated words, and detects headings (levels from font-size and weight clusters against the body size), bulleted and numbered lists (nesting by indent, ordered `start`), and tables from ruling lines (with spanning cells) or aligned column gaps (spanning header/totals rows, header rows from bold or labels over numbers). `createPdfImportAdapter` uses it by default, reads ruling lines and font weights from pdf.js, and returns a `structure` report (counts, confidences, detected items); `structure: false` (at creation or per import via the new `adapterOptions: { pdf: { structure: false } }` on `importFile`, `importFilesIntoEditor`, the file-import controller and the `FileImport` extension) restores the plain paragraph import. New helpers: `pdfLayoutBlocksToHtml`, `pdfTextItemsToRuns`, `pdfOperatorListToRules`, `summarizeImportStructure`. React's `useFileImport` and Svelte's `createFileImport` expose `structureSummary`.
- c96cabb: Generation records and Recreate, and asset mentions with roles.

  - Core (`/generation`): `createGenerationRecord` (built on provenance, plus template/capability/prompt hashes, original settings, seed, assets with roles and content hashes, lineage). `recreateRequest(record, { templates, capabilities, assets, mode: "exact" | "latest" })` returns the re-planned request and a drift report (template changed/deleted, model missing/changed, setting unsupported/changed, asset missing/changed). Also adds `variationRequest`, `createGenerationRecordStore` on the persistence storage adapters (filter by model/template/asset/role, prune, subscribe), and `hashText` / `hashCapabilities`. `recreateRequest(provenance)` keeps its old behaviour.
  - Roles are extensible: models may declare custom roles. Each role can list accepted media (`accepts`). Aliases such as `style` and `start-frame` map to built-in roles. `planGenerationRequest` accepts `mentions` and validates them per role. `validateAssetMentions`, `describeAssetMentions` and `getAssetRoleOptions` are new. Agent schemas list custom roles and `mediaType`.
  - Mentions: opt-in `@handle:role` text syntax (`extractMentions(text, { details: true, roles: true })`, `preprocessMarkdownMentions(…, { roles })`). `findTextMentions` and `setMentionRoleInText` are new. The Mention node has an `assetRole` attribute (`data-role`), with `setMentionRoleAt` / `getMentionNodes`. `htmlToPlainText` writes `@label:role`. Output without roles is unchanged.
  - React and Svelte: `<AssetMentionChips>` (role badges, role picker popover), `<GenerationHistory>` (drift report, Recreate exact/latest, Variation), `useGenerationRecords` / `createGenerationRecords`.

- c96cabb: Add spreadsheet conditional formatting and data validation (ported from GridCraft).

  Conditional formatting (`@pixerate/editor/spreadsheet`): cell value comparisons (with formula operands), formula rules with relative references (`=$A1>10` formats whole rows), text contains / not contains / begins / ends with, blanks, errors, duplicates / unique, top / bottom N and N%, above / below average (with standard deviations), dates occurring, 2- and 3-colour scales and data bars (min / max / number / percent / percentile / formula anchors), and icon sets (12 sets, file or default thresholds, reversed, value hidden). Rules apply in priority order with stop if true. `evaluateConditionalFormats(sheet, rules)` returns a per-cell overlay (fill, font colour, bold / italic / underline / strikethrough, data-bar fraction and colour, icon); `ConditionalFormatEngine.update` re-evaluates only affected cells after edits. The controller stores rules in `document.table.conditionalFormats` and adds undoable `addConditionalFormat`, `updateConditionalFormat`, `deleteConditionalFormat`, `moveConditionalFormat`, `clearConditionalFormats`, plus `getConditionalFormatOverlay` / `getConditionalFormat`. Rule ranges and rule formulas follow inserted and deleted rows and columns.

  Data validation: whole number, decimal, list (literal or from a range), date, time, text length and custom formula rules, with ignore blank, input messages and stop / warning / information alerts (`document.table.dataValidations`, undoable `addDataValidation`, `updateDataValidation`, `deleteDataValidation`, `clearDataValidation`). `commitEditing()` now validates and returns a `SpreadsheetCommitResult`: invalid input keeps the editor open and sets `validationPrompt`, answered with `resolveValidationPrompt('accept' | 'retry' | 'cancel')`. New `commitCellInput` validates formula-bar and dropdown input; `setCellValue`, paste and import do not validate. Also `validateCellInput`, `getValidationListValues`, `findInvalidCells` and "circle invalid data" (`setInvalidDataCircles`, `isInvalidDataCircled`).

  React and Svelte grids render fills, font styles, data bars, icons and invalid-data circles, show a dropdown arrow on list-validated cells (also Alt+Down), the input message, and validation alert dialogs. The context menu gains conditional formatting and data validation items, including compact "Conditional formatting…" and "Data validation…" managers (`SpreadsheetConditionalFormatPanel`, `SpreadsheetDataValidationPanel`, `SpreadsheetValidationDialog`; menu items with `panel` are opened through the context menu's `onOpenPanel`).

- c96cabb: Spreadsheet LAMBDA functions, defined names and multiple sheets (ported from GridCraft's calc engine and workbook model).

  **LAMBDA.** `LAMBDA(params…, body)` creates function values with lexical scoping (closures keep their LET variables). Call them inline (`=LAMBDA(x, x+1)(2)`), through LET (`=LET(f, LAMBDA(x, x*2), f(3))`) or a defined name (`=Double(4)`, recursion included), or pass them, or a built-in by name, to `MAP`, `REDUCE`, `SCAN`, `BYROW`, `BYCOL` and `MAKEARRAY`. `ISOMITTED` checks for left-out arguments (`f(1,)`); empty arguments now parse everywhere. Wrong argument counts are `#VALUE!`, an uncalled lambda in a cell is `#CALC!`, and recursion deeper than `MAX_LAMBDA_DEPTH` (1000) is `#NUM!`. New exports `FormulaLambda`, `isFormulaLambda`; `EvaluationContext` gains `resolveName` and `resolveSheetSpan`, and its resolvers receive an optional sheet name.

  **Defined names.** `defineName(name, refersTo, { sheet?, comment? })` for workbook- or sheet-scoped ranges, constants, formulas and lambdas; `renameName` rewrites the formulas (and other names) that use it; `deleteName` leaves `#NAME?`. Names are validated like Excel (`validateDefinedName`: not cell- or R1C1-like). Formulas depend on the cells a name refers to, so edits recalculate them; `getNames`, `getName`, `getNameSuggestions` and `evaluateFormula(formula, { sheet })`. Formula autocomplete suggests names (`getFormulaHints(input, caret, { names })`, `<FormulaHints names>`).

  **Sheets.** A `SpreadsheetController` is now a workbook (a single-sheet controller works exactly as before; `document` is the active sheet): `addSheet`, `renameSheet`, `moveSheet`, `deleteSheet` (not the last), `duplicateSheet` (with its sheet-scoped names), `setActiveSheet`, `getSheets`, `getWorkbook`/`loadWorkbook` and the `workbook`, `onWorkbookChange` and `onActiveSheetChange` options. Formulas reference other sheets (`Sheet2!A1`, `'My Sheet'!A1:B2`, `Data!A1#`, `Data!Rate`) and 3-D ranges (`SUM(Sheet1:Sheet3!A1)`). Renaming a sheet rewrites references to it, deleting one turns them into `#REF!` (3-D spans shrink), and inserting/deleting rows or columns, sorting and transposing rewrite references from other sheets too. Undo snapshots the changed sheet (undoing switches to it) or, for sheet and name operations, the whole workbook. CSV/row imports take a `sheet` option. New helpers: `validateSheetName`, `quoteSheetName`, `renameSheetInFormula`, `deleteSheetInFormula`, `renameNameInFormula`, `getSheetTabMenuItems`, `getNameManagerRows`; `shiftFormulaReferences` / `remapFormulaReferences` accept a sheet filter, and menu items can ask to `confirm`.

  **React and Svelte.** `<SheetTabs>` (click to switch, double-click to rename, drag to reorder, context menu with insert/rename/duplicate/move/delete-with-confirm, `+` to add), `<NameManager>` (list with values, add/edit/rename/delete), `showSheetTabs` on `<SpreadsheetEditor>`, and `sheets`, `activeSheetId`, `names` plus the sheet and name actions on `useSpreadsheetEditor` / `createReactiveSpreadsheet`.

- c96cabb: Tracked moves and paragraph styles.

  - **Tracked moves** (`TrackChanges`): with tracking on, a cut followed by a paste of the same text, or a drag within the document, of at least a sentence (`isMoveSized`; configurable with the `isMove` and `trackMoves` options) is recorded as one move. Both ends are `insertion`/`deletion` marks sharing a `moveId` (`data-move-id`) and styled with a green double strike/underline (`moveHTMLAttributes`). `getTrackedChanges` lists a move once (`type: "move"` with `move.from`/`move.to`); new `acceptMove(id)`/`rejectMove(id)` commands (and `acceptChange`/`rejectChange`/accept-all) remove the source or the destination, taking an emptied top-level paragraph with it. New `selectChange(id)` command and `trackedChangeLabel` helper. `getEditorText` resolves moved paragraphs without leaving empty lines. Block changes of a paragraph style read "Changed style to …".
  - **`compareDocuments({ detectMoves: true })`** records a uniquely identical top-level paragraph deleted in one place and inserted elsewhere as a move; the summary has a new `moves` count.
  - **Paragraph styles**: `createStyleRegistry` / `StyleRegistry` with built-in Normal, Title, Subtitle, Heading 1–6, Quote, Code and List Paragraph styles (plus linked and Emphasis/Strong character styles), `basedOn` chains (cycle-safe), `next` styles, document defaults, cascade resolution, user styles, JSON round-trip and a scoped stylesheet (`toCSS`). The `ParagraphStyles` extension (`paragraphStyles` preset option) adds a `styleId` attribute (`data-style`) to paragraphs, headings and code blocks, a `characterStyle` mark, `setParagraphStyle`, `clearParagraphStyle`, `setCharacterStyle`, `unsetCharacterStyle`, `updateParagraphStyleFromSelection` and `createParagraphStyleFromSelection` commands, next-style on Enter and CSS injection. Headings without a `styleId` map to Heading N, so existing documents are unchanged.
  - **React**: `StylesGallery` (dropdown or gallery, update/new style from selection) and `useParagraphStyles`; `TrackedChangesList`; `useTrackChanges` gains `select`, `acceptMove` and `rejectMove`.
  - **Svelte**: `StylesGallery` and `createParagraphStyles`; `TrackedChangesList`; `createTrackChanges` gains `select`, `acceptMove` and `rejectMove`.

### Patch Changes

- Updated dependencies [c96cabb]
- Updated dependencies [c96cabb]
- Updated dependencies [c96cabb]
- Updated dependencies [c96cabb]
- Updated dependencies [c96cabb]
- Updated dependencies [c96cabb]
- Updated dependencies [c96cabb]
- Updated dependencies [c96cabb]
- Updated dependencies [c96cabb]
  - @pixerate/editor@0.25.0

## 0.23.0

### Minor Changes

- fd0c687: Add autosave, crash recovery and document migration (`@pixerate/editor/persistence`).

  - Core: `createAutosaveController` (debounced crash-recovery snapshots with a hydration gate, exponential retry, `flushNow` for `pagehide`, `checkRecovery` / `discardRecovery`, and `markClean` that only retires a snapshot this session wrote), the pure `createRecoveryPolicy` state machine, `createRevisionTracker` (revisions from a `HistoryManager` and `bindDirtyToHistory`), storage adapters (`createMemoryStorage`, `createLocalStorageAdapter`, `createIndexedDbAdapter`, `createOpfsAdapter` with temp-file rename or pointer-swap writes, all feature-detected and with injectable failures), and `migrateDocument` / `loadSections` / `loadDocument` with a `LoadReport` (step-wise migration, per-section fallback, read-only newer versions, unknown keys preserved).
  - Core: `loadImageEditorDocument` in `@pixerate/editor/image-editor` loads `SerializedImageEditorState` with a `LoadReport`; valid state is returned unchanged.
  - React: `useAutosave` and `<RecoveryPrompt>` (`@pixerate/editor-react/persistence`).
  - Svelte: `createAutosave` and `<RecoveryPrompt>` (`@pixerate/editor-svelte/persistence`).

- fd0c687: Add Figma-style auto layout and constraints for canvas sub-flows. Frames are nodes with `data.layout` (horizontal, vertical or grid; gap, padding, wrap, main / cross / content alignment including space-between and baseline, hug / fill / fixed sizing, min / max, `fr` grid tracks with spans and anchors); children take `data.childLayout` (sizing, limits, absolute positioning and constraints). Core adds the pure `layoutFrame`, `layoutAll`, `layoutUp`, `applyConstraints`, `makeSizingCoherent`, `getAutoLayoutGrid`, `getAutoLayoutInsertTarget` and `moveLayoutChild`, plus `createCanvasAutoLayoutController`, which relayouts frames after nodes are added, removed, resized or reordered (one undo step with the triggering action) and reorders children dragged within their frame. React gets `useCanvasAutoLayout`, Svelte `createCanvasAutoLayout`, and the arrange controller an `autoLayout` option. Portions ported from FigCraft (MIT OR Apache-2.0).
- fd0c687: Compare two documents into tracked changes.

  - `@pixerate/editor` (also `@pixerate/editor/compare`): `diffSequences` / `diffChanges` (Myers diff with common prefix/suffix stripping and patience anchors for long inputs), `compareDocuments(original, revised, options)` returning the revised document with the differences as `insertion` / `deletion` / `formatChange` marks and `blockChange` records plus a summary (`insertions`, `deletions`, `formatChanges`, `blockChanges`, `notHonoured`), and `compareHtml`. Options: `granularity: "word" | "char"`, `ignoreCase`, `ignoreWhitespace`, `formatting`, `author`, `date`. Accepting all changes yields the revised document, rejecting all the original.
  - New `DocumentCompare` extension (added by the rich-text preset with `trackChanges`) with the `setContentFromComparison(original, revised)` command, and `applyDocumentComparison(editor, …)` / `compareInEditor`; the content is set without being tracked.
  - Track changes: `blockChange` records can carry `operation: "insert" | "delete"` for wholly inserted/deleted blocks (accepting a deletion or rejecting an insertion removes the block and emptied containers). They render with `data-block-operation` and the new `blockInsertedClass` / `blockDeletedClass` options, and are described as "Inserted Paragraph" / "Deleted 2 blocks". Exports (`getEditorText`, Markdown, `resolveTrackedChanges`) resolve them like inline changes.
  - React: `useDocumentCompare(editor)`; Svelte: `createDocumentCompare(editor)`.

- fd0c687: Add an Excel number-format engine (ported from GridCraft's numfmt): `NumberFormat.parse` never throws and supports up to four sections, `[>=100]` conditions, `[Red]`/`[ColorN]` colours, `,` scaling, `%`, scientific `E+`, `?` padding, fractions (`# ??/??`), `_x` spacing, `*x` fill, elapsed `[h]`/`[m]`/`[s]`, the `@` text section, date/time tokens and Excel's 15-significant-digit rounding (`2.675` → `2.68`); codes over 255 characters display as General. Also `formatNumberFormatValue`, `formatTextFunction`, `formatGeneralFit`, `builtinNumberFormat`/`builtinNumberFormatId` (ids 0–49), `numberFormatColorToCss`, `NUMBER_FORMAT_PRESETS` and `CellFormat` ↔ code mapping helpers.

  `TEXT()` now uses the engine (text that is neither a number nor a date is returned unchanged, as in Excel, instead of `#VALUE!`). `formatCellForDisplay(cell)` returns the text, colour and whether the value is numeric; `formatCellDisplay` uses it, and numbers in cells with a `currency` / `percentage` / `date` `CellFormat` but no code use that kind's code. New `SpreadsheetColumn.numberFormat`, `CellData.explicitNumberFormat`, and undoable `setCellNumberFormat(range, code)` / `setColumnNumberFormat(colId, code)` on the controller (also on the React and Svelte spreadsheet state). Context menu items can be `checked` and ask for `input` (`runSpreadsheetMenuItem`).

  React and Svelte grids render formatted values right-aligned for numbers with `[Red]`-style colours, and the table context menu gains "Format cells" presets (General, Number, Currency, Percent, Date, Time) and a Custom… code prompt.

- fd0c687: Add `@pixerate/editor/generation`: declarative model capability descriptors (media kind, prompt limits counted on resolved text, negative/system prompts, aspect ratios, resolutions, quality, output count, durations, seeds, reference inputs by role with per-role and total limits, edit/inpaint modes, extra numeric/enum/boolean params, timing). `planGenerationRequest(request, caps, { strategy })` snaps, clamps, truncates and drops unsupported values with a report of every adjustment and error (`error`, `nearest`, `downgrade`, `upgrade` strategies). `capabilitiesToJsonSchema`, `mergeCapabilities`, and `createGenerationToolProvider` add `list_models`, `plan_generation`, `estimate_generation` and an idempotent `generate` (deduplicated by `idempotencyKey`) to a `ToolRegistry`. `createProvenance` / `serializeProvenance` / `parseProvenance` / `recreateRequest` record pinned template versions, values, the resolved prompt and source map, and the planned settings. Also adds `createBatchResolver`, `estimateJobProgress`, `expectedDurationFor`, and headless form helpers (`getGenerationControls`, `getReferenceSlots`).

  React (`@pixerate/editor-react/generation`): `useGenerationPlan`, `<GenerationSettings>`, `<JobProgress>` and `useJobProgress`. Svelte (`@pixerate/editor-svelte/generation`): `createGenerationPlan`, `<GenerationSettings>`, `<JobProgress>` and `createJobProgress`.

- fd0c687: Image editor: non-destructive adjustment layers, Photoshop blend modes, a histogram, a control table and agent tools.

  - **Adjustment layers**: `ImageAdjustments.layers?: AdjustmentLayer[]` (`{ id, kind, params, enabled, opacity, blend, name? }`), evaluated bottom to top after the base adjustments (and before blur) on the encoded result, each blended over the layers below with its blend mode and opacity. Kinds: `curves` (master + R/G/B natural-spline curves), `levels` (per channel then master, Photoshop whole-level stretch and soft gamma toe), `hueSaturation` (master + six trapezoid hue ranges, colorize), `vibrance`, `colorBalance`, `blackWhite` (with tint), `photoFilter`, `invert`, `posterize`, `threshold`, matching Photoshop ground truth. Each layer is compiled once per parameter change (per-channel kinds into LUTs). Controller: `addAdjustmentLayer`, `updateAdjustmentLayer` (with `commitToHistory = false` for drags), `removeAdjustmentLayer`, `moveAdjustmentLayer`, `toggleAdjustmentLayer`, `clearAdjustmentLayers`, `getAdjustmentLayers`, all undoable. States with layers serialize as schema `version: 2`; states without layers still serialize as version 1, byte for byte, and render exactly as before. `migrateSerializedImageEditorState` normalises stored states. `resetAdjustments()` now keeps adjustment layers (it resets the sliders).
  - **Blend modes** (`BLEND_MODES`, `blendChannel`, `blendRgb`, `blendPixel`, `blendImageData`, `canvasCompositeOperation`): all 26 Photoshop modes including Photoshop soft light, vivid / linear / pin light, hard mix, subtract, divide, darker / lighter colour and hue / saturation / color / luminosity with a hardened ClipColor, composited with the W3C formula. Annotations accept an optional `blend`: drawn with `globalCompositeOperation` where the canvas matches, with a scalar fallback otherwise.
  - **Histogram**: `computeHistogram(imageData)` (R, G, B and luminance bins, clipping counts, transparent pixels excluded), `histogramPath`, and `controller.getHistogram()` / `subscribeHistogram()` for the rendered preview after adjustments.
  - **Control table**: `IMAGE_ADJUSTMENT_CONTROLS` and `ADJUSTMENT_LAYER_CONTROLS` (`ControlSpec`: id, label, section, range, step, default, decimals, track), with `clampControlValue`, `formatControlValue`, `getControlPath` / `setControlPath`.
  - **Agent tools**: `createImageEditorToolProvider(controller)` for `ToolRegistry`: `get_adjustments`, `list_controls`, `set_adjustments {values, label}` (clamped, echoed, one undo step; base ids or `layers.<id>.<control>`), `add_adjustment_layer`, `render_preview {maxSide}`, with complete MCP annotations.
  - **React / Svelte**: `<Histogram>`, `<AdjustmentLayersPanel>` (add / reorder / show / remove layers, blend and opacity, curves editor with draggable points over the histogram, levels per channel, hue range selector, colour balance tones), `<CurvesEditor>` and `<ControlSlider>`. The image editor's Adjustments tab renders its sliders from the control table and shows the histogram and the layers panel. `useImageEditor` and `createReactiveImageEditor` gain `histogram` and the layer methods.

- fd0c687: Mail merge on top of the prompt grammar.

  - **Comparison conditions**: `{?amount>100}…{/amount}`, `{?status=paid}…{/status}`, `{!tier<>"gold"}…{/tier}` with `= <> != < > <= >=`, compared numerically when both sides are numbers and as case-insensitive text otherwise. The section is closed by the bare variable name, so existing prompts (including `{?a>1}…{/a>1}`) resolve exactly as before. Malformed comparisons stay literal and are reported as `invalid-condition`. Tokens carry `comparison: { operator, operand }`; new helpers `compareConditionValues`, `parseComparison`, `conditionSubject`, `formatConditionalTag`, `describeConditionalTag`, `parseConditionExpression`, `evaluateConditionExpression`. `extractVariables` flags `usedInComparison`, and such variables are no longer `conditionOnly` form fields. `GradientText` decorates comparisons and flags malformed ones.
  - **Data sources**: `parseDataSource(text | rows | objects, { delimiter, hasHeader, format, maxRecords, maxFields })` reads CSV/TSV (delimiter auto-detect) and JSON into `{ fields, records, warnings }` with header normalisation, padding and caps. `matchFields(variables, fields)` maps variables to fields case-/space-insensitively and through aliases (`FirstName`/`First`/`GivenName`, …); `recordToValues` builds prompt values.
  - **Merging**: `mergeRecords(template, source, { mapping, skipIf, separator, maxOutputs, maxLength, from, to })` resolves one output per record with source maps, skips records with a condition or function, and reports diagnostics. `serializeMergeOutputs` writes text or JSON.
  - **React / Svelte**: `<MergePreview />` (paste or pick CSV/JSON, editable field mapping, Prev/Next record preview, Merge all with copy/download) plus `useMergePreview` / `createMergePreview`. `TemplateRenderer` shows comparison tags.

- fd0c687: Word-style Find and Replace for the rich-text editor.

  - New `FindReplace` extension (opt-in `createRichTextPreset({ findReplace: true })`): commands `setSearch`, `openFindReplace`, `closeFindReplace`, `findNext`, `findPrevious`, `replaceCurrent`, `replaceAll` (one undo step) and `clearSearch`; Mod+F / Mod+H open the find state, F3 / Mod+G step. Matches are decorated with `pixerate-find-match` and `pixerate-find-match-current`. `getFindReplaceState(editor)`, `getFindReplaceStore(editor)` (cached snapshots), `formatFindStatus`, `FIND_OPTION_TOGGLES`.
  - Options: match case, whole words, match prefix / suffix, ignore punctuation / white space, Word `^` special characters (`^p`, `^t`, `^l`, `^?`, `^#`, `^$`, `^w`, `^13`, `^u8212`, … and `^&` / `^c` in the replacement), Word wildcards (`?`, `*`, `[a-z]`, `[!x]`, `{n,m}`, `@`, `<`, `>`, groups with `\1`–`\9` in the replacement), a raw regex mode and a literal mode.
  - Patterns compile with `compileFindPattern` and run on a linear-time Pike VM, so no Find text can backtrack catastrophically; searches are bounded by a time budget and match cap (`truncated`). Invalid patterns return a structured `{ code, message }` error instead of throwing. Regex mode uses `RegExp` and rejects nested repetition.
  - Searching skips tracked-deleted text (matches never span a deletion; word boundaries see the live text), reads paragraphs together only when the pattern contains `^p`, and replacements made while Track Changes is on become tracked changes. A paragraph mark in the replacement splits the paragraph. `searchDocument(doc, query, options)` and `applyReplacements(tr, matches)` are exported for custom flows.
  - `createFindReplaceCommands(editor)` returns command-registry specs (`findReplace.open`, `.openReplace`, `.find`, `.next`, `.previous`, `.replaceAll`) for menus, the palette and agents.
  - React: `FindReplaceBar` and `useFindReplace(editor)`.
  - Svelte: `FindReplaceBar` and the `createFindReplace(editor)` rune.

### Patch Changes

- Updated dependencies [fd0c687]
- Updated dependencies [fd0c687]
- Updated dependencies [fd0c687]
- Updated dependencies [fd0c687]
- Updated dependencies [fd0c687]
- Updated dependencies [fd0c687]
- Updated dependencies [fd0c687]
- Updated dependencies [fd0c687]
- Updated dependencies [fd0c687]
  - @pixerate/editor@0.24.0

## 0.22.0

### Minor Changes

- 5a37e61: Canvas distance measuring, resize / grid snapping and Bézier curve fitting.

  - **Measuring**: `measureBetween(a, b)` (inside, overlapping and separated boxes, labelled lines plus dashed extension lines), `measureToLine`, `measureSelection(nodes, selectedIds, hoveredId)` and `measureLabel`. `GuideLine` gains the `measure` / `extension` kinds and an optional `label`, which both `<CanvasGuidesLayer>`s draw (new `measureColor` prop). Alt-hover hooks: React `useCanvasMeasure`, Svelte `createCanvasMeasure`.
  - **Resize snapping**: `snapResize(rect, handle, targets, options)` keeps the opposite edge / corner fixed, snaps corner axes independently, rejects snaps that collapse or flip the box, and supports `keepAspectRatio`, `minWidth` / `minHeight`. The arrange controller adds `snapResizeChanges` (React Flow `dimensions` changes), `beginResize` / `resize` / `endResize`, and the Svelte rune adds `resizerHandlers(id)` for `<NodeResizer>`. Locked nodes are not resized.
  - **Grid snapping**: `snapToGrid` and the `gridSize` / `gridOrigin` guide options for drag and resize snapping.
  - **Curve fitting**: `fitCubics`, `fitPathData`, `fitFreehandPath` (Schneider-style with corner preservation). `polygonToSvgPath` takes `curves: 'fit'`, and `combineShapeNodes` now fits curves by default (`curves: 'lines'` restores straight segments), so booleans of curved shapes stay smooth.

- 5a37e61: Add one command system for shortcuts, a command palette and agent tools.

  - **Core (`@pixerate/editor/commands`, new subpath with no third-party imports)**:
    - `CommandRegistry`: commands have `enabled(ctx, params)` that returns `true` or a reason, JSON Schema `params` (unknown keys are rejected with a message naming the accepted ones), `undoable` (runs inside `history.batch`, so a failure rolls back its partial changes), and structured `execute` / `executeAsync` results. It also provides `list({ scope, enabledOnly })` and `subscribe` / `invalidate`.
    - `ShortcutMap`: platform-neutral chords (`Mod` is ⌘ on macOS and Ctrl elsewhere) matched on `event.code`, scoped bindings that win over global ones, a guard against firing in text inputs, user overrides, `findConflicts(platform)` and `formatShortcut`.
    - Palette helpers: `rankCommands`, `fuzzyMatch` and `pushRecent`, plus `createCommandPaletteController`.
    - `createCommandToolProvider`: exposes `list_commands`, `run_command` and `run_commands` (ordered, not atomic) to a `ToolRegistry`.
    - Built-in command helpers: `createHistoryCommands`, `createArrangeCommands` and `createSpreadsheetCommands`.
  - **Core (agent)**: every built-in agent tool (rich text, spreadsheet and the static editor tools) now has a `title` and the complete set of MCP annotation hints.
  - **Core (canvas)**: `matchArrangeShortcut` now uses `ShortcutMap`. Its exports are unchanged and `Mod` still matches ⌘ or Ctrl. Without Alt, a letter key that produces a different Latin letter (AZERTY, QWERTZ, Dvorak) now matches that letter instead of its physical position.
  - **React** (`@pixerate/editor-react/commands`, also exported from the root entry): adds `CommandPalette`, `useCommandPalette` (optional `hotkey`, e.g. `Mod+K`), `useCommandShortcuts` and `useRegisterCommands`.
  - **Svelte** (`@pixerate/editor-svelte/commands`, also exported from the root entry): adds `CommandPalette`, `createCommandPalette`, `createCommandShortcuts` and `useRegisterCommands`.
  - **History shortcuts**: `useHistoryShortcuts` and `createHistoryShortcuts` now use the shared history keymap and match `event.code`. Mod+Z, Mod+Shift+Z and Mod+Y (off macOS) work as before. Chords with extra modifiers, such as Mod+Alt+Z, no longer trigger undo.

- 5a37e61: History gestures, undo marks, memory budget, History-panel entries and dirty-vs-saved tracking.

  - `HistoryManager.executeMerged(cmd, { key })` folds consecutive merged executes with the same key into one undo step regardless of timing; any other recorded command, undo, redo, `revertTo`, `goTo`, `clear` or `endGesture()` ends the gesture. `beginGesture(key)` / `endGesture()` hold a gesture so every merged execute joins one step. Tag-only `executeMerged` keeps its 300 ms time window.
  - `mark()` / `revertTo(mark)` take back every step since the mark without leaving anything on the redo stack (Escape-cancel); a mark that has left the history is a no-op returning 0. `isMarkValid(mark)`.
  - `maxBytes` with a `sizeOf(command)` hook (or `command.byteSize`) drops the oldest steps beyond the budget but always keeps the newest; `getByteSize()`.
  - `getEntries()` (`{ id, label, index, current, undone }`) and `goTo(index)` for History panels; `getRevision()`.
  - `DirtyTracker` gains `normalize`, a revision-keyed `isDirty(value, revision)` cache, stateful `update` / `dirty` / `markClean` / `subscribe`, and re-entrant `suppress(fn)` (also `withoutDirty`). `bindDirtyToHistory` keeps it in step with a `HistoryManager`, so undoing back to the saved state is clean again. Also exported from `@pixerate/editor/history`.
  - `SpreadsheetController` caps its snapshot undo at `maxHistoryBytes` (default 64 MiB) in addition to 50 steps, and exposes `getHistoryByteSize()` / `getHistoryDepth()`.
  - React: `useHistory()` returns `entries`, `goTo`, `mark`, `revertTo`, `beginGesture`, `endGesture`; new `useHistoryDirty()`.
  - Svelte: `createHistory()` gains the same members; new `createHistoryDirty()` rune.

- 5a37e61: Image editor: proper white balance, LUT-based tone without intermediate clipping, and process versions. `ImageAdjustments` gains optional `tint` (−100 green … +100 magenta) and `process` (`1 | 2`). Process 2 (the default for new edits and Reset) decodes sRGB to linear float once, applies exposure and a Bradford white-balance matrix relative to "as shot" (`temperature` maps to Kelvin at one mired per unit around 6500 K; `tint` is Duv × 3000), then per-channel tone LUTs (highlight shoulder, contrast S-curve anchored at black / grey / white, brightness midtone lift), luminance-preserving saturation in linear light, and a LUT encode, clamping only at the end. Adjustments saved without `process` keep the frozen legacy rendering (`applyLegacyAdjustments`) and serialize exactly as before; `controller.upgradeProcess()` / `isProcessOutdated` (also on `useImageEditor` and `createReactiveImageEditor`) move an edit to the current process in one undo step. New `@pixerate/editor/image-editor` exports: `tempTintToXy`, `xyToTempTint`, `wbMatrix`, `whiteBalanceMatrix`, `whiteBalanceFromSample` (neutral-point eyedropper), `temperatureToKelvin`, `kelvinToTemperature`, `toneCurve`, `buildToneLut`, `normalizeProcessVersion`, `applyProcess2Adjustments` and friends. The React and Svelte image editors add a Tint slider and an "Update" notice for legacy edits. Note: `DEFAULT_ADJUSTMENTS` now carries `process: 2`, so `applyAdjustments(img, { ...DEFAULT_ADJUSTMENTS, … })` renders with process 2; pass `process: 1` for the old output.

### Patch Changes

- 5a37e61: Spreadsheet: typed cell input is now parsed into typed values, and comparisons follow Excel.

  - New `parseCellInput(raw)` (numbers with `$`, `%`, thousands separators, scientific notation, `(100)` negatives, fractions such as `1 1/2`; dates such as `3/4/2026`, `4-Mar-2026`, `Mar 4, 2026`; times; TRUE/FALSE; error literals; a leading `'` forces text) and `parseNumberText(text)`. Dates stay ISO text (`2026-03-04`); a time on its own becomes a fraction of a day.
  - `setCellValue`, TSV/CSV import, `importRows`, clipboard paste and autofill store the typed value in `value` and keep `raw` as typed. Cells get an automatic `numberFormat` (new optional `CellData` field) and, when the column format is unset or `text`, a matching `format` (`currency`, `percentage`, `date`, `number`). Documents saved with numeric-string values are re-parsed from `raw` on load.
  - Writes to bound number/boolean/date fields are coerced by the field type before `updateRecord`; string and enum fields still receive the text as typed. Values read from data sources are never re-parsed.
  - `compareValues` follows Excel: numbers < text < booleans < errors, numbers compared at 15 significant digits (`=0.1+0.2=0.3` is TRUE), blanks as 0/""/FALSE, ISO dates chronologically (and as serials against numbers). New `sortCompareValues` (blanks last), `compareNumbers`, `numberToText`. `&` and other text coercion print numbers with up to 15 significant digits; arithmetic coerces numeric text such as `"1,000"`, `"50%"` and date text.
  - Table sort uses Excel's type order; filters and criteria (`SUMIF`, `COUNTIFS`…) read operands with the typed-input rules (`">1,000"`, `"10%"`, `">=3/1/2026"`).
  - New `formatCellDisplay(cell)`, used by the React and Svelte grids, CSV/TSV export and clipboard text, shows typed values as entered (`10%`, `$1,200.50`, `3/4/2026`) and booleans as TRUE/FALSE.

- Updated dependencies [5a37e61]
- Updated dependencies [5a37e61]
- Updated dependencies [5a37e61]
- Updated dependencies [5a37e61]
- Updated dependencies [5a37e61]
  - @pixerate/editor@0.23.0

## 0.21.0

### Minor Changes

- be14fc8: Add Freeform-style shape boolean operations (Unite / Intersect / Subtract / Exclude / Divide) for canvas shape nodes. Core (`@pixerate/editor/canvas`) gains a dependency-free polygon boolean engine for multi-polygons with holes (`polygonBoolean`, `unionPolygons`, `intersectPolygons`, `subtractPolygons`, `xorPolygons`, `dividePolygons`), shape geometry (`data.shape` descriptions for rect / rounded rect, ellipse, regular polygon, star and SVG path data; `parseSvgPath`, `flattenSvgPath`, `shapeToPolygon`, `polygonToSvgPath`, `simplifyRing`, `getShapeRenderData`), `combineShapeNodes` / `canCombineShapeNodes`, and `combineShapes` / `unite` / `intersect` / `subtract` / `exclude` / `divide` / `canCombineShapes` on the arrange controller (one undo step with `HistoryManager`). `useCanvasArrange` and `createCanvasArrange` expose the new actions, and both packages add a headless `ShapeNode` component for React Flow / SvelteFlow.
- be14fc8: Add dependency-free DOCX, PDF and zipped-export import adapters.

  - **DOCX** is now a built-in `document` adapter (`docxImportAdapter`, `createDocxImportAdapter`, `docxToDocumentImport`): headings, run formatting, hyperlinks (incl. `HYPERLINK` fields), nested lists, tables, line breaks, tabs, footnotes / endnotes and embedded images, sanitized with `sanitizeImportedHtml`. Tracked changes import as accepted by default (`trackedChanges: "original"` to reject). `getImportAccept("document")` now includes `.docx`, `.docm`, `.dotx` and the WordprocessingML MIME types, so React `useFileImport` / `useEditor({ fileImport })` and Svelte `createFileImport` / the `fileImport` prop import Word files automatically.
  - **PDF** (opt-in): `createPdfImportAdapter(pdfjs)` takes an injected pdf.js-compatible object and groups text items into lines and paragraphs; `pdfTextItemsToParagraphs` is exported.
  - **Zipped exports** (opt-in): `zipImportAdapter` / `createZipImportAdapter` import `.zip` archives of markdown / HTML / text / DOCX files with a heading per file and report skipped entries.
  - **ZIP reader**: `readZip` / `ZipArchive` / `ZipError` parse ZIP (incl. ZIP64) and inflate with `DecompressionStream`, with entry-count, uncompressed-size, path-traversal, encryption and CRC-32 checks.
  - `ImportErrorCode` gains `invalid_file` and `unsupported_environment`; `ImportError`s thrown by adapters now keep their code instead of being wrapped as `adapter_failed`. `ImportContext` exposes the running `registry`.

- be14fc8: Spreadsheet dynamic arrays and date arithmetic.

  - **Spilling**: a formula returning several values (`=A1:A3`, `=A1:A3*2`, `=SEQUENCE(3)`, `INDEX(..., 0, n)`, 2D `XLOOKUP` results) spills into the cells below and to the right. Spilled cells keep an empty `raw`, carry `CellData.spillAnchor` and are not stored in the document. A blocked spill (non-empty cell, merged cells, another spill, or the edge of the sheet; the grid never grows) shows `#SPILL!` with a message naming the blocking cell. Typing into a spilled cell blocks the array; clearing it restores the spill. New controller methods `getSpillAt(row, col)` and `getSpills()` return `SpreadsheetSpill` objects.
  - **Recalculation**: spill ranges join the dependency graph (`DependencyGraph.setSpillEdges`), so dependents of spilled cells recalculate when the array changes size, and cycles through spills are `#CYCLE!`.
  - **`A1#` spill references** in the lexer (`SPILL_REF`), parser (`SpillRef`), evaluator (`EvaluationContext.resolveSpill`) and reference rewriting (insert/delete, paste/autofill offsets, sort/transpose remaps, clipboard JSON).
  - **Array functions**: FILTER, SORT, SORTBY, UNIQUE, SEQUENCE, TRANSPOSE, RANDARRAY and LET; element-wise arithmetic, comparison and `&` on arrays with broadcasting; scalar functions such as IF, LEN, ROUND and IFERROR apply element by element (`FormulaFunctionDefinition.elementwise`); implicit intersection `@`. New error codes `#SPILL!` and `#CALC!`. `evaluateWithDiagnostics` now also returns multi-value results in `array` (`value` is still the top-left value). LAMBDA is not implemented.
  - **Dates**: `date + n` / `date - n` return ISO dates, `date - date` returns days, and ISO dates compare chronologically. TRIM collapses inner runs of spaces like Excel.
  - **Table operations**: sorting, merging and transposing a range that touches a spill are refused; CSV/TSV export writes spilled values; copying spilled cells without their anchor pastes them as values.
  - **React / Svelte**: the spreadsheet editors draw a border around the active spill range and show the anchor's formula greyed out in the formula bar for spilled cells.

- be14fc8: Track formatting, block-structure and code-block edits in suggestion mode.

  - Core: `TrackChanges` now records formatting changes on existing text (mark added/removed/changed, e.g. bold, links, highlight, font size) with a `formatChange` mark holding the author, id and the `before` / `after` formatting, and textblock changes (paragraph ↔ heading, heading level, code block, alignment, list wrap/lift/indent/outdent, list type, blockquote) with a `blockChange` node attribute holding the previous type, attributes and wrappers. Accept/reject (single and all) handle every kind as one undo step; reject restores the previous formatting, type and nesting. Insertions and deletions inside code blocks are tracked as well. New options `trackFormatting`, `trackBlocks`, `trackCodeBlocks`, `blockTypes`, `ignoredMarks`, `ignoredBlockAttributes`, `formatChangeHTMLAttributes` and `blockChangeClass`.
  - `TrackedChange.type` adds `"format"` and `"block"`; every change has a human-readable `description` ("Formatted: Bold", "Changed Paragraph to Heading 2"), plus `format` / `block` details. New exports: `TrackedFormatChange`, `FORMAT_CHANGE_MARK_NAME`, `BLOCK_CHANGE_ATTRIBUTE`, `describeFormatChange`, `describeBlockChange` and the related types.
  - Serializers export the new formatting and block types by default and the original ones with `trackedChanges: "original"`. Pasted content drops format and block records.
  - React / Svelte: `ReviewToolbar` shows the current change's author and description (`showDescription`, `descriptionClassName` / `descriptionClass`).

### Patch Changes

- be14fc8: Fix UI bugs found in the browser:

  - Spreadsheet (React): text typed into a cell is committed again on Enter, Tab and blur (`setDraftValue` now updates the controller's draft).
  - Spreadsheet (React, Svelte): typing on a selected cell no longer doubles the first character, the cell editor is focused (Svelte), focus returns to the grid after Enter / Tab / Escape, sticky header and row-number cells are opaque, the context menu stays inside the viewport (new `clampMenuPosition` helper), and a denied clipboard write in the copy fallback no longer causes an unhandled rejection.
  - Canvas: the snapped position is kept when a drag ends (React Flow's drag-stop change and SvelteFlow's drop no longer restore the raw pointer position), and `snapPositionChanges` accepts React Flow's `NodeChange[]` (id-less `add` changes).

- Updated dependencies [be14fc8]
- Updated dependencies [be14fc8]
- Updated dependencies [be14fc8]
- Updated dependencies [be14fc8]
- Updated dependencies [be14fc8]
  - @pixerate/editor@0.22.0

## 0.20.0

### Minor Changes

- dd09aac: Per-feature entries so a spreadsheet- or image-only app does not take canvas dependencies.

  - **`@dagrejs/dagre` is now an optional peer dependency** of all three packages instead of a hard dependency of `@pixerate/editor` and `@pixerate/editor-svelte`. It is only used by the canvas entries; if you use `@pixerate/editor/canvas`, `@pixerate/editor-react/canvas`, `@pixerate/editor-svelte/canvas` or the agent canvas planner, add it to your app: `npm install @dagrejs/dagre`.
  - **New `./spreadsheet` subpath** in `@pixerate/editor-react` and `@pixerate/editor-svelte`. It imports only the framework and `@pixerate/editor/spreadsheet`, so it bundles no TipTap, markdown or dagre code. The root entries still re-export the spreadsheet components.
  - The React and Svelte spreadsheet and history bindings now import from the narrow `@pixerate/editor/spreadsheet` and `@pixerate/editor/history` subpaths instead of the root entry.
  - `@pixerate/editor` and `@pixerate/editor-react` are marked `sideEffects: false` so bundlers can drop unused root exports.
  - `tiptap-markdown` (already bundled into `@pixerate/editor`) moved to `devDependencies`, so it is no longer installed separately.

### Patch Changes

- Updated dependencies [dd09aac]
  - @pixerate/editor@0.21.0

## 0.19.0

### Minor Changes

- a626b31: Add Freeform-style canvas arrangement features. Core (`@pixerate/editor/canvas`) gains `alignNodes`, `distributeNodes` (equal gaps or equal centres), `matchSize`, node locking (`lockNodes` / `unlockNodes` / `isLocked`), z-order helpers (`reorderNodes` for bring forward / send backward / bring to front / send to back), smart guides with snap-to-shape (`computeSnapGuides`, `createGuideIndex`, `snapNodeDrag`, edge, centre and equal-spacing guides), connector snapping (`findConnectorSnap`, `nearestHandlePositions`), a headless Scenes store (`CanvasScenesStore`, `fitViewportToNodes`), arrange keyboard shortcuts (`matchArrangeShortcut`) and a shared `createCanvasArrangeController` with optional `HistoryManager` undo. React adds `useCanvasArrange`, `useCanvasArrangeShortcuts`, `useCanvasScenes` and `<CanvasGuidesLayer>`. Svelte adds `createCanvasArrange`, `createCanvasArrangeShortcuts`, `createCanvasScenes` and `<CanvasGuidesLayer>`.
- a626b31: Add document-structure features for the rich-text editor, all opt-in via new `createRichTextPreset` options (`outline`, `tableOfContents`, `footnotes`, `bookmarks`, `crossReferences`, `autocorrect`); existing consumers see no behaviour change.

  - **Outline**: `Outline` extension gives headings stable `id` attributes and keeps a heading outline in plugin state (`getOutline`, `buildOutlineTree`, `getActiveHeading`, `createOutlineStore`, `navigateToHeading`, `focusHeading` / `scrollToHeading` commands).
  - **Table of contents**: `TableOfContents` atom block with linked entries refreshed on every change, `insertTableOfContents` command, `[[toc]]` markdown round-trip.
  - **Footnotes**: `FootnoteReference`, `Footnotes` and `Footnote` nodes with automatic numbering, reordering and pruning; `insertFootnote`, `updateFootnote`, `deleteFootnote`, `goToFootnote`, `goToFootnoteReference` commands; `[^n]` markdown export and import.
  - **Bookmarks and cross-references**: `Bookmark` mark (`setBookmark`, `removeBookmark`, `renameBookmark`, `goToBookmark`) and `CrossReference` node that shows its target's current text and a broken state when the target is removed.
  - **Autocorrect**: `Autocorrect` extension with a rule registry (smart quotes, symbols, fractions, sentence capitalization, two initial capitals), an exceptions list, Word-like undo of a correction, and no corrections in code or prompt tokens. `SmilieReplacer` is unchanged; its smilies are also available as `smilieAutocorrectRules`.
  - `documentStructureCommandItems` / `getDocumentStructureCommandItems` for slash menus and toolbars.
  - React: `OutlinePanel` component and `useOutline` hook. Svelte: `OutlinePanel` component and `createOutline` rune.

- a626b31: Add file import adapters, a rich-text clipboard MIME type and a dynamic agent tool registry.

  - **Import adapters** (`@pixerate/editor`): `registerImportAdapter`, `findImportAdapter`, `importFile`, `getImportAccept` and `ImportAdapterRegistry`, with built-in markdown, HTML (sanitized), plain-text and RTF adapters for the `document` target. DOCX/PDF/zip or CSV → spreadsheet adapters can be registered. New serializers: `sanitizeHtml`, `sanitizeImportedHtml`, `plainTextToParagraphHtml`, `rtfToPlainText`.
  - **Drag-and-drop / picker import**: opt-in `FileImport` extension (`createRichTextPreset({ fileImport: true })`), `importFilesIntoEditor`, `FileImportController`; React `useFileImport` and `useEditor({ fileImport })` / `usePromptEditor({ fileImport })`; Svelte `createFileImport` and the `fileImport` prop on `EditableTextNodeEditor`.
  - **Rich clipboard**: opt-in `RichClipboard` extension writes `application/x.pixerate.document+json` (slice JSON + schema signature) on copy/cut and prefers it on paste when schemas match; `richClipboard` option in React `useEditor` and on the Svelte editor.
  - **Agent tool registry** (`@pixerate/editor/agent`): `ToolRegistry` with MCP-shaped `listTools` / `callTool`, JSON-Schema-lite argument validation (`validateJsonSchema`), structured errors, namespacing on name collisions and coalesced `onListChanged`. Providers: `createRichTextToolProvider`, `createSpreadsheetToolProvider`, `createEditorMcpToolProvider`. The planner gains `toolCallToAgentCommand`, `planToolCall` and a `tool:call` command / `step:tool_call` step. React and Svelte `useAgentToolProvider`.
  - Fix (Svelte): `EditableTextNodeEditor` no longer passes `undefined` `onUpdate`/`onCreate` to TipTap, which made editor updates throw when those props were omitted.

- a626b31: Prompt grammar: variable defaults, descriptions, conditional sections and resolution with values.

  - `{name|default|description}` variables (FILLIN-style). The tokenizer exposes `defaultValue` and `description` on variable tokens, and `\|`, `\{`, `\}`, `\\` escapes are supported.
  - `{?name}…{/name}` and `{!name}…{/name}` conditional sections, emitted as `conditional` tokens. They nest, and they work inside template bodies with cycle detection. Unbalanced tags stay literal text and are reported as diagnostics (`tokenizePromptWithDiagnostics`, `getPromptDiagnostics`).
  - New `values` option on `resolveTemplates` / `resolveTemplatesWithMapping`, and a new `resolvePrompt()` that returns `{ text, map, diagnostics }`. Source maps gain `variable` and `conditional` segments. Without `values`, output is unchanged.
  - Headless fill-in form helpers: `extractVariables`, `getVariableFormFields`, `compactVariableValues`, plus `evaluatePromptTokens` for renderers.
  - `GradientText` styles variables that have defaults, balanced conditional tags, and unbalanced conditional tags (each differently).
  - React and Svelte: `TemplateRenderer` accepts `values` and `bindings` and renders the new tokens. New `VariableForm` component.
  - `extractVariableNames` now strips defaults and includes names used by conditions. `resolveVariables` honors defaults and sections.

- a626b31: Add review features for the rich-text editor: comments and tracked changes.

  - Core: `Comments` extension (`comment` mark + `addComment` / `resolveComment` / `deleteComment` / `setActiveComment` / `focusComment`) backed by a headless, server-free `CommentStore` (threads, replies, resolve, orphan detection, `toJSON` / `load`). `TrackChanges` extension (suggestion mode) with `insertion` / `deletion` marks, `setTrackChanges` / `toggleTrackChanges`, `acceptChange` / `rejectChange` / `acceptAllChanges` / `rejectAllChanges` (single undo steps), `selectNextChange` / `selectPreviousChange`, and `getTrackedChanges`. Both are opt-in via `createRichTextPreset({ comments, trackChanges })`.
  - Serializers: `htmlToPlainText`, `getEditorText` and `getEditorMarkdown` accept `{ trackedChanges: "accepted" | "original" | "all" }` and default to `"accepted"`, so suggested deletions never leak into exported text. New `resolveTrackedChanges(doc, view)`.
  - React: `CommentsPanel`, `ReviewToolbar`, `CommentButton`, `useComments`, `useTrackChanges`.
  - Svelte: `CommentsPanel`, `ReviewToolbar`, `CommentButton`, `createComments`, `createTrackChanges`.

- a626b31: Spreadsheet formula engine: function registry, 70 new functions, diagnostics and autocomplete.

  - **Function registry** (`@pixerate/editor`): every formula function now has a category, description and argument specs. Use `registerFormulaFunction` / `unregisterFormulaFunction` to add or override functions, `listFormulaFunctions` / `searchFormulaFunctions` for function browsers, and `getFormulaSignature` (e.g. `SUMIF(range, criteria, [sum_range])`) / `getFormulaSignatureParts` for hints. The existing 16 functions moved onto the registry unchanged.
  - **New functions**: IFERROR, IFNA, AND, OR, NOT, XOR, IFS, SWITCH, SUMIF(S), COUNTIF(S), AVERAGEIF(S), MAXIFS, MINIFS, COUNTBLANK, INDEX, MATCH, XLOOKUP, VLOOKUP, HLOOKUP, LEFT, RIGHT, MID, FIND, SEARCH, SUBSTITUTE, REPLACE, REPT, TEXTJOIN, PROPER, EXACT, VALUE, TEXT, ROUNDUP, ROUNDDOWN, INT, MOD, POWER, SQRT, PRODUCT, MEDIAN, MODE, STDEV, VAR, LARGE, SMALL, RANK, CEILING, FLOOR, SIGN, PI, RAND, RANDBETWEEN, NOW, DATE, YEAR, MONTH, DAY, WEEKDAY, EDATE, EOMONTH, NETWORKDAYS, DATEDIF, ISBLANK, ISNUMBER, ISTEXT, ISERROR, ISNA. Criteria support `">5"`, `"<>x"`, `"=a"` and `*` / `?` wildcards.
  - **Diagnostics**: `FormulaEvaluator.evaluateWithDiagnostics()` returns `{ value, error, message }` with argument-indexed messages (`Argument 1 of SUMIF must be a range.`), unknown-function, argument-count and circular/self-reference messages. Cells get an optional `CellData.errorMessage`, and `CellData.error` now carries the code for value errors such as `#DIV/0!` (previously only set for `#CYCLE!` and malformed formulas). Wrong argument counts now return `#ERROR!` instead of throwing.
  - **Autocomplete**: `getFormulaCaretContext`, `getFormulaHints` and `applyFormulaSuggestion` in core; new `FormulaHints` components in React and Svelte, wired into the cell editor and formula bar of `SpreadsheetEditor` (ArrowUp/Down to choose, Tab or click to accept, Escape to close). Error cells show their message as a tooltip.

- a626b31: Spreadsheet table operations, CSV and rich clipboard.

  - `SpreadsheetController` gains undoable table operations: `sortRows` (multi-column, stable, numbers before text, blanks last; whole table or a range; header/footer rows stay put), filters (`addFilterRule`, `setFilterRules`, `updateFilterRule`, `removeFilterRule`, `clearFilters`, `setFiltersEnabled`, `toggleFilters`), header/footer/frozen row and column counts, `hideRows`/`hideColumns`/`unhideRows`/`unhideColumns`/`unhideAll`, `mergeCells`/`unmergeCells` (selection, navigation and editing respect merges), `autofill` (number/date series, "Item 1" → "Item 2", formulas with relative references shifted), categories (`groupRowsBy`, `setGroupSummary`, `toggleGroupCollapsed`, `getGroups`) and `transposeRange`. Sort and transpose keep formula references pointing at the moved cells, and merges follow row/column inserts and deletes.
  - `getViewModel()` / `buildSpreadsheetView()` describe what to render: visible rows (with group headers) and columns in display order, frozen offsets and merged-cell spans. Keyboard navigation follows the view, skipping hidden, filtered and collapsed rows.
  - New RFC 4180 CSV module (`parseCsv`, `serializeCsv`, `parseTsv`, `serializeTsv`) and `importFromCsv` / `exportToCsv`.
  - New spreadsheet clipboard: `copyToClipboardData` writes `text/plain` (TSV), `text/html` (a table) and `application/x.pixerate.spreadsheet+json` (raw inputs and formulas); `pasteClipboardData` prefers that format (formulas re-based to the target), then HTML tables, then TSV.
  - New core helpers: `offsetFormulaReferences`, `remapFormulaReferences`, `mapFormulaReferences`, `fillSeries`, `computeFillTarget`, `compareCellValues`, `matchesFilterRule`, `aggregateValues`, `getSpreadsheetMenuItems`, `bindSpreadsheetTableActions`.
  - React (`useSpreadsheetEditor`, `<SpreadsheetEditor />`) and Svelte (`createReactiveSpreadsheet`, `<SpreadsheetEditor />`) expose every table action plus `viewModel`, and render frozen panes (sticky), merged cells, hidden rows/columns, filtered-column markers and collapsible category headers with summaries. Both add a right-click table menu, a fill handle for autofill, and copy/paste of all three clipboard formats. Mod+C now lets the browser's `copy` event write the rich formats, falling back to `navigator.clipboard.writeText` (TSV) when no copy event fires.

### Patch Changes

- Updated dependencies [a626b31]
- Updated dependencies [a626b31]
- Updated dependencies [a626b31]
- Updated dependencies [a626b31]
- Updated dependencies [a626b31]
- Updated dependencies [a626b31]
- Updated dependencies [a626b31]
- Updated dependencies [a626b31]
  - @pixerate/editor@0.20.0

## 0.18.0

### Minor Changes

- 76593c8: Fix image editor geometry under rotate/flip/crop and make AI edits undoable.

  **`@pixerate/editor` (image editor)**

  - The crop box and annotations now live in one coordinate space: natural pixels of the source image. A single forward/inverse transform (90° rotations, flips, crop, fit scale, zoom, pan) drives rendering, export, hit-testing, viewport metrics and mask generation.
    - `canvasToImagePoint` now accounts for rotation, flips and the crop offset, and `imageToCanvasPoint` is its exact inverse. Results are no longer rounded to whole pixels.
    - The crop overlay and `getViewportMetrics().cropRect` are correct at 90°/270°. For example, the left half of an 800×600 image drawn at 90° is now 600×400, not 300×800.
    - `hitTestCrop` returns the crop handle in image space, so dragging a crop on a flipped or rotated image moves the correct edge. `getCropCursor(handle, transform?)` and `calculateCropDrag(..., aspectRatio, transform?)` take an optional transform so the cursor and the on-screen aspect ratio match what the user sees. `applyCropPreset` treats its ratio as the on-screen aspect.
    - The depth mask gets the same rotate/flip transform as the image.
    - Annotations stay attached to the image content when the image is rotated, flipped or cropped, and are clipped to the visible region. Annotations saved by earlier versions while a crop or rotation was active were stored in display space, so they may appear shifted.
  - `renderMask` is aligned with the natural-size source image. Its output is strictly black and white: annotations are never drawn in their own colours or opacity, and edges are thresholded. Negative circle radii no longer throw.
  - `applyInpaintedImage` and `applyBackgroundRemovedImage` are each a single undoable step. Undo restores the previous source image (URL and element), dimensions and annotations, and redo applies the edit again. If the new image has different dimensions, the crop and annotations are rescaled. `reset()` still returns to the image that was originally loaded.
  - New `renderSource()` / `toSourceDataURL()` return the untransformed source image, which is the image the mask lines up with.
  - The base-render cache key now includes `depthMask.maskSource` and the identity of the source image, so changing either re-renders the base image instead of showing a stale one.
  - `rotate`, `setRotation`, `flipHorizontal` and `flipVertical` now create a new `transform` object instead of changing the existing one, so subscribers that memoize by reference see the change.
  - There is now one `getAnnotationBounds` (in the geometry module). `ImageEditorRenderer#getAnnotationBounds` delegates to it and is deprecated.
  - When the controller is constructed with an image element, `sourceUrl` is now set from that element's `src`.

  **`@pixerate/editor-react` / `@pixerate/editor-svelte`**

  - The built-in AI panel now sends the untransformed source image (`toSourceDataURL()`) to `onInpaint` / `onRemoveBackground`, so the image and the mask line up, and the returned image replaces the source without crop, rotation or adjustments being applied twice.
  - The crop cursor and the aspect-locked crop drag respect rotation and flips.
  - `useImageEditor()` and `createReactiveImageEditor()` expose `toSourceDataURL()`.

### Patch Changes

- Updated dependencies [76593c8]
  - @pixerate/editor@0.19.0

## 0.17.5

### Patch Changes

- 1166e77: Fix several canvas, history and agent-planner engine bugs.

  - **`StreamingLayoutManager`**: `pushStreamUpdate` is now a real throttle (leading + trailing edge) instead of a debounce, so layouts keep running at most once per `throttleMs` during a continuous stream. Glides now animate known nodes from their current position to the newly computed layout. Previously every known node was pinned to its current position, so no glide ever ran. Only `layoutOptions.storedPositions` are treated as pinned. Added `getTargetPositions()`.
  - **`runMultiNodeTransition`** (core and the Svelte fork): no longer mutates the input nodes, and handles object styles (React Flow / xyflow) as well as CSS-string styles. Before this fix, an object `style` threw an error. **Behavior change:** updated node copies are passed to `onUpdate(nodes)` and `onComplete(nodes)`, in the same order as `transitions`. If your code read the mutated input nodes, merge these copies by `id` instead. A new `styleFormat: 'string' | 'object'` option controls the style created for nodes that have none (default `'string'`). `useCanvasExplosion` (React) passes `'object'`. Added the `withStyleOpacity` helper and the `CanvasNodeStyle` type. `CanvasNode.style` is now `string | Record<string, any>`.
  - **Canvas clipboard**: `isValidCanvasNode` now requires `position.x` and `position.y` to be finite numbers. A string like `"1e3"` is rejected. A non-array or malformed `edges` payload is ignored instead of crashing. `remapPastedNodes` remaps `parentId` (and the legacy `parentNode`) to the new parent ID when the parent was pasted too. In that case the child keeps its parent-relative position. Added `isValidCanvasEdge`. The Svelte `createCanvasClipboard` paste handler gets the same fixes.
  - **`HistoryManager`**: if `batch(fn)` throws, the commands that already ran in the batch are rolled back in reverse order, nothing is pushed, and the error is rethrown. If a command's `undo`/`redo` throws, the command stays on its original stack and the error is rethrown.
  - **Agent planner**: `canvas:add_node` accepts the schema's `side` values `top` and `bottom`, plus `above` and `below`. Before, `top` was treated as below. `canvas:layout` now defaults `incremental` to `true`, as the `edit_canvas` tool schema says. An unknown `nearNodeId` no longer adds a dangling edge. Added `normalizeSide`.

- Updated dependencies [1166e77]
  - @pixerate/editor@0.18.0

## 0.17.4

### Patch Changes

- Updated dependencies [ee94411]
  - @pixerate/editor@0.17.0

## 0.17.3

### Patch Changes

- 6b0aaed: Fix the image editor reverting AI edits, and `useHistory` losing history:

  - **React `useImageEditor` / `<ImageEditor src>` and Svelte `<ImageEditor src>`:** applying an inpainting or background-removal result no longer immediately reloads the original `src`. Previously the image was reloaded whenever the editor's source differed from `src`, which was always true after an AI edit. The image now reloads only when `src` itself changes.
  - **Svelte `createReactiveImageEditor`:** new `destroy()` method that stops syncing controller state. `<ImageEditor>` now calls it for its internal editor on unmount; previously that subscription leaked.
  - **React `useHistory`:** passing options inline (`useHistory({ maxDepth: 10 })`) no longer creates a new `HistoryManager`, and wipes the history, on every render. Options are read on the first render.

## 0.17.2

### Patch Changes

- a8f80dd: Fix spreadsheet keyboard handling in React and Svelte:

  - **Formula bar:** keystrokes no longer fall through to the grid. Previously Backspace in the formula bar cleared the active cell, arrow keys moved the cursor, and Enter re-opened the cell editor. In React, typing in the formula bar now actually edits the value; it commits on Enter or blur and is discarded on Escape. The formula bar is read-only for read-only sheets and columns.
  - **Redo:** Cmd/Ctrl+Shift+Z now redoes (with Shift held, `e.key` is `"Z"`), and Ctrl+Y is supported.
  - **Copy:** Cmd/Ctrl+C copies the selected range instead of the whole sheet. `SpreadsheetController.exportToTsv(range?)` accepts an optional range.
  - **React column resize:** `onColumnResize` now fires when the pointer stops moving before mouseup. Previously the effect re-subscribed after every width update and lost the drag state.
  - **React `useSpreadsheetEditor`:** the initial `document` now reflects the controller, so `<SpreadsheetEditor />` without a document renders the default grid immediately instead of an empty table. The `onDocumentChange`, `onSelectionChange` and `onCellCommit` callbacks are no longer captured once at mount.

- Updated dependencies [a8f80dd]
  - @pixerate/editor@0.16.2

## 0.17.1

### Patch Changes

- Updated dependencies [0a1a841]
  - @pixerate/editor@0.16.1

## 0.17.0

### Minor Changes

- 869b4d4: **Breaking:** TipTap's core packages are now peer dependencies, so your app and these packages share a single TipTap/ProseMirror instance. Install them alongside the editor packages (npm 7+ and pnpm install peer dependencies automatically):

  ```bash
  # core / Svelte
  npm install @tiptap/core@^2.11.5 @tiptap/pm@^2.11.5
  # React
  npm install @tiptap/core@^2.11.5 @tiptap/pm@^2.11.5 @tiptap/react@^2.11.5
  ```

  Previously each package pulled in its own `@tiptap/core` and `@tiptap/pm`, and `@pixerate/editor-react` allowed TipTap v3 while core required v2. That could install two ProseMirror copies, which breaks `instanceof` checks and loads v2 extensions into a v3 editor. The untested `^3.0.0` range has been removed from `@pixerate/editor-react`; all packages now target TipTap `^2.11.5`.

### Patch Changes

- Updated dependencies [869b4d4]
  - @pixerate/editor@0.16.0

## 0.16.2

### Patch Changes

- c949fd9: **Breaking (core):** the root `@pixerate/editor` entry no longer re-exports the canvas, agent or image editor modules. Import them from their subpaths:

  ```diff
  - import { ensureLayout, ImageEditorController, planAgentCommand } from "@pixerate/editor";
  + import { ensureLayout } from "@pixerate/editor/canvas";
  + import { ImageEditorController } from "@pixerate/editor/image-editor";
  + import { planAgentCommand } from "@pixerate/editor/agent";
  ```

  The root entry therefore no longer loads `@dagrejs/dagre` or the Canvas 2D image renderer. The core build now uses code splitting, so subpath entries share a single copy of common modules. Previously each entry bundled its own copy, which created duplicate singletons such as `globalImageCache` and broke `instanceof` checks across entries. The React and Svelte image editors now import from `@pixerate/editor/image-editor`.

- Updated dependencies [c949fd9]
  - @pixerate/editor@0.15.0

## 0.16.1

### Patch Changes

- ac4f459: Add package READMEs (installation, API overview and Tailwind styling requirements) so the npm package pages are no longer empty.
- Updated dependencies [ac4f459]
  - @pixerate/editor@0.14.3

## 0.16.0

### Minor Changes

- a91ad86: Ship Svelte components as sources built with `@sveltejs/package`, replacing the precompiled `tsup` + `esbuild-svelte` bundle.

  - **SSR works**: components are compiled by your bundler for both client and server. Previously the package shipped client-only output, so SvelteKit SSR threw `document is not defined`.
  - **Component styles are included**: scoped `<style>` blocks (editor placeholder, spreadsheet column-resize handle) were previously emitted to an unexported `dist/index.css` and silently lost.
  - **Accurate generated types**: `.d.ts` files are generated from the source instead of hand-written. This fixes unresolved `ImageOptions` / `HistoryManager` / `ReactiveImageEditor` types and adds missing declarations, including `AgentPresenceLayer`, `createStreamingCanvas`, `ensureLayout`, `placeBeside`, `ManualClock`, `DockStrategy`, the `ImageEditor` AI hook props and the `BubbleMenu` `shouldShow` / `tippyOptions` / `updateDelay` / `pluginKey` props.
  - **No longer coupled to Svelte internals**: the compiled output depended on private `svelte/internal/client` APIs from the exact Svelte version used to build it.
  - **Breaking:** the `svelte` peer dependency is now `^5.0.0`. The previous `^4.0.0 || ^5.0.0` range was inaccurate, since every component uses runes.

## 0.15.3

### Patch Changes

- Updated dependencies [ea4dd6d]
  - @pixerate/editor@0.14.2

## 0.15.2

### Patch Changes

- Updated dependencies [6a369fc]
  - @pixerate/editor@0.14.1

## 0.15.1

### Patch Changes

- Updated dependencies [743f096]
  - @pixerate/editor@0.14.0

## 0.15.0

### Minor Changes

- 47db314: Add AI inpainting and background removal hooks and tool panel support:
  - **Core Canvas 2D Engine**:
    - Add `renderMask(options)` and `toMaskDataURL(options)` to render binary black-and-white inpaint masks from active crop boxes and/or vector annotations (pen strokes dilated, rects/circles filled).
    - Add `applyInpaintedImage(newDataUrl)` and `applyBackgroundRemovedImage(newDataUrl)` on `ImageEditorController` with history tracking and auto-cleanup.
    - Define `InpaintOptions`, `RemoveBackgroundOptions`, `InpaintHook`, `RemoveBackgroundHook`, and `ImageEditorAIHooks`.
  - **Svelte 5 Support**:
    - Add `onInpaint`, `onRemoveBackground`, and `aiHooks` props to `ImageEditor.svelte`.
    - Add AI Tools sidebar panel with background removal button/spinner, inpainting prompt textarea, target mask mode switcher (drawn shapes vs crop box), inpaint trigger button, and status/error indicators.
    - Expose mask rendering and AI application methods on `createReactiveImageEditor`.
  - **React Support**:
    - Expose mask rendering and AI application methods on `useImageEditor` hook.
    - Add 1:1 matching AI Tools sidebar panel, props, and handlers to `ImageEditor.tsx`.

### Patch Changes

- Updated dependencies [47db314]
  - @pixerate/editor@0.13.0

## 0.14.0

### Minor Changes

- ce828f8: Add UI-agnostic Canvas 2D image editor engine with cross-framework parity across Vanilla JS, React, and Svelte 5:
  - **Core Canvas 2D Engine**: persistent interactive crop overlay with 8 resize handles, aspect ratio locking, geometric hit-testing, transformations (rotate, flip), color adjustments (brightness, contrast, saturation, exposure, temperature, blur, opacity), drawing and annotation vector layers with live draft camera projection (pen, rect, circle, arrow, line, text), zoom/pan viewport, live compare mode, and JSON state serialization.
  - **Gleamforge Depth Alpha Masking**: threshold and brightness depth alpha blending with softness, invert, and `removeAlpha`.
  - **React Support**: `useImageEditor` hook and `<ImageEditor />` component with interactive crop box dragging, handle resizing, live annotation preview, top toolbars, and side control panels.
  - **Svelte 5 Support**: `createReactiveImageEditor` rune helper and `<ImageEditor />` component with 1:1 functional parity.

### Patch Changes

- Updated dependencies [ce828f8]
  - @pixerate/editor@0.12.0

## 0.13.0

### Minor Changes

- ce112c2: Add deterministic animation clock, streaming view stabilization, and agent vision/narration features:
  - Core: `Clock`, `realClock`, and `ManualClock` for step-by-step frame animation testing and deterministic trajectories.
  - Core: Streaming stabilization math including `layoutBounds`, `canvasHeight`, `estimateCanvasHeight`, `blendLayout`, and `connectedOnly`.
  - Core: `MCP_TOOL_VIEW_EDITOR` and `EXPORT_EXCLUDED_SELECTORS` for multimodal evaluation without cursor artifact loops.
  - Core: Choreography `say` and `wait` command planning with `note` support on `AgentPresence`.
  - React & Svelte: `AgentPresenceLayer` speech bubbles and presence exclusion classes.
  - React & Svelte: `useStreamingCanvas` and `createStreamingCanvas` with `connectedOnly` and `clock` options.

### Patch Changes

- Updated dependencies [ce112c2]
  - @pixerate/editor@0.11.0

## 0.12.0

### Minor Changes

- 09e2459: Add canvas math primitives, smart collision-avoiding layout, agent planning & MCP tools, streaming canvas gliding, and slot component inversion:

  - **Core Canvas Extraction**: Extracted graph layout, trajectory animations, directional displacement, and clipboard serialization into `@pixerate/editor/canvas`.
  - **Smart Layout & Collision Avoidance**: Implemented `ensureLayout` (centroid-based incremental layout blending) and `placeBeside` (spiral raycast collision avoidance).
  - **React Canvas Parity**: Implemented `useCanvasGraph`, `useCanvasLayout`, `useCanvasClipboard`, `useCanvasShortcuts`, `useCanvasDocking`, and `useCanvasExplosion` in `@pixerate/editor-react/canvas`.
  - **Agent Director & MCP Layer**: Added `planAgentCommand`, MCP tool definitions (`get_editor_state`, `edit_canvas`, `edit_prompt`), and `<AgentPresenceLayer />` for visual multi-agent cursor choreography in both React and Svelte.
  - **Streaming Viewers**: Added `StreamingLayoutManager`, `useStreamingCanvas` (React), and `createStreamingCanvas` (Svelte) for throttled auto-layout with tweened node gliding during rapid streams.
  - **Slot-Based Inversion**: Added `EditorSlotsProvider` and `useEditorSlots` to allow zero-fork injection of custom design system components.

### Patch Changes

- Updated dependencies [09e2459]
  - @pixerate/editor@0.10.0

## 0.11.1

### Patch Changes

- Updated dependencies [3f1e332]
  - @pixerate/editor@0.9.0

## 0.11.0

### Minor Changes

- a51d55a: Add canvas node synchronization, multi-drag coordination, selection helpers, and floating horizontal scrollbar

  - `createCanvasNodeSync`: Headless rune for synchronizing reactive item collections into SvelteFlow nodes/edges with untracked node reads to prevent effect cycle crashes, handle normalization (`normalizeNodeHandles`), and dimension preservation (`preserveNodeMeasurements`).
  - `createCanvasMultiDrag`: Multi-node drag coordination rune with leader-follower relative offset tracking, dynamic z-indexing, fan-out rotations (`fanning`), and coordinate restoration on canceled drops.
  - `createCanvasSelection` & `getMarqueeSelectionPreset`: Canvas marquee drag-to-select configuration presets and Escape-key deselect helpers.
  - `FloatingHorizontalScrollbar`: Docked overlay horizontal scrollbar for wide canvas viewports with bidirectional sync and custom viewport bounds.

## 0.10.1

### Patch Changes

- Updated dependencies [4bcf5f0]
  - @pixerate/editor@0.8.1

## 0.10.0

### Minor Changes

- fba3d0d: feat(history): add generalizable undo/redo HistoryManager with React and Svelte adapters

  - Introduced framework-agnostic `HistoryManager` with bounded undo/redo stacks, atomic `batch()` transactions, continuous-event coalescing (`executeMerged`), and `createSnapshotCommand()` helper.
  - Added `@pixerate/editor-react` hooks: `useHistory()` (powered by `useSyncExternalStore`) and `useHistoryShortcuts()` with active input focus guards.
  - Added `@pixerate/editor-svelte` adapters: `createHistory()` (dual Svelte 5 rune and store contract support) and `createHistoryShortcuts()`.
  - 100% backward compatible and completely optional for consumers to adopt.

### Patch Changes

- Updated dependencies [fba3d0d]
  - @pixerate/editor@0.8.0

## 0.9.0

### Minor Changes

- 943b59c: Add dirty state tracking and navigation guards across Core, React, and Svelte packages:

  - **Core (`@pixerate/editor`)**:
    - Add `DirtyTracker` and `createDirtyTracker` utilities for baseline tracking and structural equality comparison (`defaultIsEqual`).
    - Add `isDirty()`, `setCheckpoint()`, `resetDirty()`, and `getBaselineContent()` to `EditorController`.
  - **React (`@pixerate/editor-react`)**:
    - Add `useNavigationGuard` hook to guard against tab close/external unloads (`beforeunload`) and intercept internal link clicks with confirmation dialog support.
    - Add `useDismissGuard` hook to guard modal dialogs and edit sessions on `Escape` key or explicit dismissal triggers.
    - Re-export dirty tracking utilities from core.
  - **Svelte (`@pixerate/editor-svelte`)**:
    - Add `navigationGuard` Svelte action (`use:navigationGuard`) intercepting internal link clicks and external unloads.
    - Add `createNavigationGuard` Svelte 5 rune state manager for programmatic navigation interception.
    - Re-export dirty tracking utilities from core and provide complete TypeScript typings.

### Patch Changes

- Updated dependencies [943b59c]
  - @pixerate/editor@0.7.0

## 0.8.1

### Patch Changes

- db73d55: feat(image): add maxBase64Size enforcement, onUploadError callback, and optimistic node cleanup on upload failure
- Updated dependencies [db73d55]
  - @pixerate/editor@0.6.1

## 0.8.0

### Minor Changes

- 25f0707: feat: add Image extension and clipboard paste/drop handling to editor and EditableTextNodeEditor

### Patch Changes

- Updated dependencies [25f0707]
  - @pixerate/editor@0.6.0

## 0.7.2

### Patch Changes

- 8a2e88d: fix(svelte): expose autofocus prop on EditableTextNodeEditor in index.d.ts

## 0.7.1

### Patch Changes

- f1aee60: fix(svelte): disable default autofocus in initiateEditor and expose autofocus prop on EditableTextNodeEditor

## 0.7.0

### Minor Changes

- 132f54b: Add multi-target disambiguation (`dockStrategy`, `resolvePrimaryDockTarget`) and `exclusiveHover` management to `createCanvasDocking`

## 0.6.1

### Patch Changes

- Updated dependencies [f0924c4]
  - @pixerate/editor@0.5.1

## 0.6.0

### Minor Changes

- e32b1ff: Add built-in optional Markdown support, serializers, and controller synchronization:
  - Export `Markdown` extension and `MarkdownOptions` configuration in `@pixerate/editor`.
  - Add `markdown?: MarkdownOptions | boolean` to `createRichTextPreset`.
  - Export `markdownToTipTapHtml` and `getEditorMarkdown` from `@pixerate/editor/serializers`.
  - Add `markdownMode`, `getMarkdown()`, `setMarkdown()`, and `onMarkdownChange` to `EditorController`.
  - Expose `markdown` and `richTextOptions` in `EditableTextNodeEditor` in `@pixerate/editor-svelte`.

### Patch Changes

- Updated dependencies [e32b1ff]
  - @pixerate/editor@0.5.0

## 0.5.5

### Patch Changes

- 7fbba7f: Add comprehensive multi-frame animation tests verifying continuous position advancement, edge opacity synchronization, and sibling node isolation.

## 0.5.4

### Patch Changes

- b422853: Fix node position and opacity synchronization during explosion and collapse transitions without freezing or breaking object references

## 0.5.3

### Patch Changes

- 05f9932: Animate opacity alongside position during canvas node explosion and collapse transitions, maintaining sibling node visibility with linearPositionTrajectory

## 0.5.2

### Patch Changes

- ed4f16c: Ensure vertical canvas displacement expands symmetrically by displacing nodes both above and below equally

## 0.5.1

### Patch Changes

- 43d61e0: Add vertical row displacement to canvas explosion solvers:
  - Add `'vertical'` to `DisplacementDirection` in `@pixerate/editor-svelte/canvas` to expand exploded rows vertically without horizontal coordinate shifts.
  - Symmetrically shift nodes above upward and nodes below downward based on child cluster bounding box.
  - Support `minY` constraint to prevent upward displacement from clipping past top boundaries or headers, transferring unmet upward displacement to downward clearance.

## 0.5.0

### Minor Changes

- 0c99010: Add canvas node explosion and collapse capabilities to `@pixerate/editor-svelte/canvas`:
  - `createCanvasExplosion` rune managing node expansion lifecycle, snapshots, and reversibility.
  - Spatial layout displacement solvers: `calculateDirectionalDisplacement` and `calculateReflowDisplacement` (Dagre-based).
  - Parametric trajectory path generators: `createFanOutTrajectory`, `linearTrajectory`, and `createBezierTrajectory`.
  - Multi-node coordinated transition runner `runMultiNodeTransition` with zero per-frame array allocations.

## 0.4.0

### Minor Changes

- 1412e85: Add headless Svelte 5 runes canvas toolkit under `@pixerate/editor-svelte/canvas`. Includes `createCanvasGraph`, `createCanvasClipboard`, `createCanvasDocking`, `createCanvasShortcuts`, `createCanvasInteractions`, and Dagre hierarchical layout utilities.

## 0.3.12

### Patch Changes

- e556a34: Configure placeholder extension via richTextOptions in initiateEditor to prevent duplicate extension warning in TipTap.

## 0.3.11

### Patch Changes

- 0557d6b: Support double-clicking column header edge to size to fit in spreadsheet view
- Updated dependencies [0557d6b]
  - @pixerate/editor@0.4.5

## 0.3.10

### Patch Changes

- aa0d0e4: Add dark:prose-invert, dark placeholder styling, and editorClass prop to EditableTextNodeEditor

## 0.3.9

### Patch Changes

- 878ae7a: Ensure spreadsheet columns can be reduced and collapsed with explicit inline styles and style block rules on table cells, and align controller min width constraint to 30px
- Updated dependencies [878ae7a]
  - @pixerate/editor@0.4.4

## 0.3.8

### Patch Changes

- d848090: Allow spreadsheet columns to collapse below text natural width with text truncation and max-w-0 on table cells

## 0.3.7

### Patch Changes

- 7c71228: Optimize spreadsheet column resize performance with requestAnimationFrame and transition-colors, and improve column header hover cursor and divider visual indicator

## 0.3.6

### Patch Changes

- 3d69855: Fix column resize handle positioning and hit area centering over column borders across Tailwind environments.

## 0.3.5

### Patch Changes

- Updated dependencies [5faaf5d]
  - @pixerate/editor@0.4.3

## 0.3.4

### Patch Changes

- 336456c: Add onColumnResize to SpreadsheetEditorProps in TypeScript definitions and React implementation.

## 0.3.3

### Patch Changes

- efe499a: Enhance SpreadsheetEditor column resizing with enlarged hit target, visual hover and active indicator guidelines, global drag cursor styles, trailing spacer column to avoid automatic full-width stretching, and onColumnResize callback.
- Updated dependencies [73a0740]
  - @pixerate/editor@0.4.2

## 0.3.2

### Patch Changes

- 3fa68c9: Add `loadDocument` and `syncWithDataSource` methods to `SpreadsheetController`, `createReactiveSpreadsheet`, and `useSpreadsheetEditor`. Deep clones loaded documents to prevent reactive proxy mutation cascades.
- Updated dependencies [3fa68c9]
  - @pixerate/editor@0.4.1

## 0.3.1

### Patch Changes

- 692082a: Fix FormulaBar sheetState binding and add showFormulaBar/class props to SpreadsheetEditor
- 86a3944: Fix SpreadsheetEditor customCellRenderer snippet argument passing to support both positional and object destructuring, and add readonly prop alias.

## 0.3.0

### Minor Changes

- 3edfea4: Add generic spreadsheet editor with pure TypeScript formula engine, reactive dependency graph, data source two-way binding, and cross-framework Svelte 5 and React components.

### Patch Changes

- Updated dependencies [3edfea4]
  - @pixerate/editor@0.4.0

## 0.2.5

### Patch Changes

- c0348c6: Add native Mention extension with atomic inline node, extraction, and serializers; add Notion markdown input rules for TaskItem and Link; fix BubbleMenu plugin registration and sizing.
- Updated dependencies [c0348c6]
  - @pixerate/editor@0.3.0

## 0.2.4

### Patch Changes

- 470bd25: Point svelte entry and export condition to pre-bundled dist/index.js instead of raw TypeScript src/index.ts to ensure compatibility with Vite optimize-svelte and Storybook Svelte bundler.

## 0.2.3

### Patch Changes

- Updated dependencies [fac79d3]
  - @pixerate/editor@0.2.3

## 0.2.2

### Patch Changes

- Updated dependencies [c1113ed]
  - @pixerate/editor@0.2.2

## 0.2.1

### Patch Changes

- Updated dependencies [169b363]
  - @pixerate/editor@0.2.1

## 0.2.0

### Minor Changes

- 654701d: Initial release of the UI-agnostic rich text and prompt media editing engine with JavaScript, React, and Svelte packages.

### Patch Changes

- Updated dependencies [654701d]
  - @pixerate/editor@0.2.0
