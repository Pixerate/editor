# @pixerate/swift

## 0.150.0

### Minor Changes

- 5f5b31f: Add perceptual OKLab colour naming (`nameColor`, `STUDIO_COLOR_NAMES`, `name_color`), creative OKLCH companion & palette suggestions (`suggestColors`, `suggest_colors`), the Luminous Color Orb picker (`ColorOrb` / `LuminousColorOrbView` with optional opacity slider and optional release-pulse hook), standalone/inline `GradientStopBar` / `GradientStopBarView`, composable `LuminousFillEditor` / `LuminousFillEditorView`, and the native `PixerateColor` & `PixerateColorUI` Swift libraries.

## 0.149.1

### Patch Changes

- 5aa40d3: Fix new layers taking the id of a layer already in a painting reopened after a restart. Swift numbered layer ids from 1 at every launch, so hiding, editing or selecting one of the two acted on both. Ids now include the clock, as they do in the TypeScript core.

## 0.149.0

### Minor Changes

- 40c1556: Layer pictures for a layers list: `PaintEditorController.layerPictures(maxSide:)` returns a `PaintLayerPicture` for each layer, showing its paint without the paper. Taking them is cheap; `rgba()` and `png()` do the drawing and can run on any thread. `isSame(as:)` says when a picture already drawn still holds.

## 0.148.0

### Minor Changes

- fcbcb91: Add interactive GPU lighting (`ThickLightingWebGL` on WebGL2 and `ThickLightingMetalEngine` on Apple Metal), a movable 3D point light (`setPointLight` / `clearPointLight`), and emissive-paint light/shadow casting (`emissiveCast` + `extractLightEmitters`) with bit-exact CPU parity, agent tools (`set_point_light`, `clear_point_light`, `get_light_emitters`, `set_lighting.emissiveCast`), and React/Svelte/SwiftUI interactive light controls.

### Patch Changes

- fcbcb91: GPU lighting keeps each editor's layer textures apart and frees them when a layer or editor goes away, stays within a memory budget (`GPU_LIGHTING_PIXEL_BUDGET`, past which layers light on the CPU), and during a stroke uploads and relights only the tiles that changed. The view recomposites in full when light emitters change (no stale lighting at the dirty rect's edge), point-light drags in the panels apply once a frame, metallic paint looks the same live as in exports, a zero-intensity point light no longer weakens sculpt shadows, and Metal readback synchronizes managed textures on Intel and AMD Macs.

## 0.147.0

### Minor Changes

- c377fba: Add the `marshmallow` puff style (`puff.style`: `'porous'` | `'marshmallow'`) with smooth `puffSmax` metaball sphere billowing, satin skin (`PUFF_MARSHMALLOW_GLOSS`), warm subsurface-scattered creases, heat-activated `ThickChannels.puffStyle` support, two presets (`marshmallow-puff` and `expanding-foam`), and full TypeScript/Swift parity.

## 0.146.0

### Minor Changes

- e6f2254: Add optical refractive prism paint (`impasto.refraction` / `ThickChannels.refraction`) with a faceted `prism` applicator, 6-band Cauchy Snell spectral dispersion over cached `RefractionBackdrop` layers, updated `prism-paint` preset, new `crystal-lens` preset, UI `Refraction` slider, and full TypeScript/Swift parity.

## 0.145.0

### Minor Changes

- 64f6aef: Add sculptural heavy impasto paint (`behaviour.thick.sculpt` / `impasto.sculpt` and `applicator: 'trowel'`) with cast shadows, cavity AO creases, 5×5 normals, curvature-boosted wet gloss, across-tip trowel marbling, and presets `heavy-impasto`, `heavy-trowel`, and `heavy-mound`.

## 0.144.0

### Minor Changes

- 0f0cc79: Molten encaustic wax drips on a tilted canvas. Instead of spreading downhill as an even film that thinned to a translucent glaze within about 10 px, the wax sags to its downhill edge, carrying its colour, and breaks into a few seeded drips (`waxDripLane`, the same canvas and tilt always give the same ones) that run straight downhill as opaque beads with an opaque trail while the canvas under them stays past the melt point. Runnier wax drips sooner and faster (Wax glaze furthest, Beeswax impasto barely sags); drips stop on a cool canvas or when the wax feeding them is spent, and volume is kept. With the heat held on an upright canvas, flow-1 wax drips 100 px or more within a few hundred passes. Flat canvases behave as before. New exports: `waxDripLane`, `waxDripBead`, `WaxDripLane`. The Swift engine matches the TypeScript pixels; the `encaustic` scenario gains an upright drip step.

  Also: the optional `prosemirror-markdown` peer is pinned to `1.14.0`. Version 1.14.1 drops the opening `**` of bold text that holds an escaped pipe in a GFM table cell, and changes how heading cross-references survive a markdown round trip. The pin will be loosened once a later release passes those round trips.

## 0.143.1

### Patch Changes

- 344d76c: PixerateMarkdown: an empty task item saved without a space after its box (`- [ ]` then a line break) no longer has a task marker that includes the line break (`\n`, or `\r` in a CRLF file). An editor that hides the marker no longer hides the break, so the caret can rest on the empty task's line.

## 0.143.0

### Minor Changes

- bc034f4: Undead paint seeps back unevenly, as living paint grows. A new `chaos` setting on the `undead` facet (0..1, default 0.5) controls it. When an undead stroke returns, a few seed points spaced unevenly along its path each grow a fragment out to meet their neighbours. The fragments wander off the line on smooth noise, and thin tendrils reach off the path. The return is seeded by the stroke's seed and the return's number, so every return differs but replays and exports paint the same. TypeScript and Swift paint the same pixels. With `chaos` 0 a stroke comes back as an exact copy, as it did before. `advance_undead` now also returns `riseStrokeIds`, every stroke a return laid. Presets: `grave-ink` 0.7 (ragged), `revenant` 0.3 (close to its old shape).

## 0.142.3

### Patch Changes

- c565450: Antimatter blasts burn UV, thermochromic, photochromic, hydrochromic and glow-in-the-dark ink, and ferrofluid, with the paint they belong to. These effects used to stay behind under the blast.

## 0.142.2

### Patch Changes

- 3647a2e: Text mechanics: `its` before a past participle waits for the next word. `its found objects` and `its painted walls` stay possessive, while `How its found.`, `its done by hand` and `its gone now` become `it's`; `its been` is always `it's`. `its` after a verb with an object or a preposition (`I like its painted.`, `with its hidden.`) stays. A closing quote or bracket between a clause's last word and its stop (`"How its found".`, `(how its done).`) no longer hides the word from the check. The Swift engine matches.

## 0.142.1

### Patch Changes

- 9d2d900: Every thermochromic, photochromic and hydrochromic stroke on a layer now reacts to heat, sunlight or water. A new stroke used to drop the earlier strokes' ink from the layer's channel wherever they sat in other 256 px tiles, so only the latest stroke changed colour.

## 0.142.0

### Minor Changes

- c18c1e2: Shy paint now flinches locally. When a later stroke comes near a shy stroke, only the part nearest it bends or bulges away. The shift falls off smoothly with distance from the nearest point, so the far parts stay exactly where they were laid, and the paint stays joined where the moved part meets the still part. A new `falloff` setting on the `shy` facet (8..400 px, default 48) sets how far along the stroke one flinch spreads. The bend is never narrower than twice the move.

  `shyMoves` now reports `at` (the point it flinched from) and `area` (the pixels that changed). `moved` is the move of the part that moved most, and `offset` is the furthest any part sits from where it was laid. `list_shy` reports `falloff` and the same `offset`. Saved shy entries carry each part's shift as `bend`, and documents saved before this change still load. `recover` brings each part home by its own distance. The shy panels in React, Svelte and SwiftUI show the furthest move. `moveShyFootprint` is replaced by `warpShyFootprint`, `shyShape` and `shyBend`.

## 0.141.1

### Patch Changes

- ec3c274: A stroke painted live now shows the ground's surface deposit rule (patchy gesso, waxed board, …) while the pen is down, as pen-up lays it, instead of full-strength paint that turns patchy at pen-up.

## 0.141.0

### Minor Changes

- b982488: Molten encaustic wax now runs out of its stroke. Where the heat passes its melt point, wax spreads onto neighbouring bare paper or ordinary paint, carrying its colour, height and settings, so those pixels become wax that melts, sets and reheats like any other. It keeps its volume, so it thins as it spreads, and stops once it is down to a floor set by the `encaustic.flow` setting (`waxRunFloor`: 3 height levels at flow 1, 33 at 0.5, 123 at 0). `Wax glaze` (flow 0.9) runs thin and far, `Encaustic wax` (0.6) a few pixels, `Wax stick` (0.45) a little, and `Beeswax impasto` (0.3) hardly leaves its stroke. On a tilted canvas (`set_canvas_tilt`) molten wax runs downhill. It still sets as it cools, and `clear_heat` sets it at once. `paint_heat` and `advance_heat` report `ran`, the pixels the wax ran onto, for each layer in `melted`. `meltWax`, `waxBytes`, `waxMeltOf`, `waxRunFloor`, `waxTilt` and `MAX_WAX_PASSES` are now exported from `@pixerate/editor/paint-editor`. The Swift engine matches the TypeScript pixels.

## 0.140.1

### Patch Changes

- 8fba159: Effect paints painted live, stroke by stroke: a vortex on wet paint (`wet-vortex`, or any vortex over a wet wash) now winds the wet paint round the shape at pen-up, as a dry vortex winds pixels, before the water keeps turning; a live stroke's result reports the shy paint it moved (`shyMoves`); and a live weathering stroke shows only the paint it will keep instead of vanishing at pen-up. Puff, undead, gravity, shy, elastic, weathering and wet vortex presets gain descriptions that say what each needs to show its effect.

## 0.140.0

### Minor Changes

- 941270c: Add post-stroke gradient colour cycling (`motion.cycleDuration` and `motion.cycleTurns`), `gradientCyclePhase` and `PaintGradientSampler` phase shifting across TypeScript and Swift, `PaintEditorController` gradient cycle playback, and the `prism-sweep` and `prism-paint` rainbow presets.
- ab71145: Add reflective liquid metal paint (`behaviour.thick.reflection` / `impasto.reflection`) with cached 1/4-res surroundings + studio environment reflections (`ReflectionEnv`), Fresnel & horizon shading, cross-layer live updates, JSON serialization, presets (`liquid-metal`, `liquid-gold`, `liquid-chrome`), and bit-exact Swift parity.
- f43a1ae: Upgrade puff paint relief with multi-scale pillowed lobes (`puffLobeAt`) and deeply carved cellular pores with cavity ambient occlusion, add `puff.instant` auto-puff on stroke completion (`bakeInstantPuff`), and ship the `cloud-puff` and `sponge-puff` presets across TypeScript and Swift.
- 2843439: Add water-ripple distortion paint (`marks.kind: 'ripple'`, `engine: 'ripple'`) with concentric damped radial wave displacement, specular crest sheen, multi-layer targeting at and below the active layer, view-only outward wavefront animation, presets `water-ripple` and `shockwave-ripple`, and full Swift parity. Light, relief (reflection included), smart inks and ferrofluid move with the paint they belong to.

## 0.139.0

### Minor Changes

- 03389ee: Add oil-slick thin-film iridescence contours (`iridescence.contour`), post-stroke flowing film settle playback (`iridescence.settle`), and the `oil-slick` built-in preset across TypeScript and Swift.

## 0.138.0

### Minor Changes

- e6b243d: Add visible day-glo fluorescent paint presets (`fluorescent-acrylic`, `fluorescent-marker`, `fluorescent-spray`, and `fluorescent-bristle`) that show vivid daylight colour with subtle self-luminance and glow brightly under the UV blacklight.

### Patch Changes

- 298606d: Update antimatter blast view animation (`duration`) to erupt with starburst flames, billowing dark smoke wisps, a shock ring, and cooling embers during detonation before settling onto the committed crater.

## 0.137.2

### Patch Changes

- 28b566f: Fix a live ghost stroke that lasts longer than its linger turning into light paint. A ghost's fade counts down from when its stroke begins, so a slow stroke saw its ghost finish while it was still painting, and the rest of its tracer was laid as light: that part never faded, the layer read as lit, and later ghost strokes on it were refused. The stroke now starts its ghost again before laying tracer when its ghost has finished (`immediate` ghosts; agent-triggered ghosts don't count down while held). Adds `WetWorld.hasGhost` in TypeScript.

## 0.137.1

### Patch Changes

- cfac9f9: Fix a second live ghost stroke in another colour turning into light paint. A live stroke (`beginStroke`, then `push` over several frames, as `PaintDirector` paints) starts its ghost before its first dab; when an earlier ghost of another colour was still fading, starting the new one finished the earlier one, so the wet tick found no tracer on the layer and dropped the new ghost. Its dabs then landed as light: the stroke never faded, `isLit` was true, and every later ghost stroke on the layer was refused until the light was cleared. The wet world now keeps a ghost whose stroke has laid no tracer yet (TypeScript and Swift).

## 0.137.0

### Minor Changes

- 3649c22: The Swift brush editor can add your own image as a brush tip or grain (#1111): "Add image tip…" and "Add grain image…" in `PaintBrushEditor` pick an image file (or, on iOS, a photo), store it in the brush library as a source and apply it to the active brush. New `addBrushSource` / `brushSourcePNG` read any image ImageIO can decode as PNG, `withBrushSource` matches TypeScript (checked against the new `editor-sources.json` contract), and `PaintEditorModel.addBrushImage` leaves the brush unchanged when an image can't be used, with the reason in `error`.

## 0.136.1

### Patch Changes

- d209ee8: Saving a painting in Swift migrates each distinct brush once instead of once per stroke (`BrushMigrations`). The strokes of one drag or one `paint_strokes` batch share a brush, so a save of a few thousand strokes no longer stalls the main thread for half a second after every change; `recordedStrokeJSON` also no longer migrates a brush it then replaces. The saved JSON is unchanged.

## 0.136.0

### Minor Changes

- 37f1884: Paint canvases can leave out chosen agents' cursors: `hiddenPresenceActors` on `<PaintCanvas>` and `<PaintEditor>` (React, Svelte) and `PaintCanvasView(hiddenPresenceActors:)` / `PaintPresenceOverlay(hidden:)` (Swift). A host that draws its own figure for an agent at its `PaintPresence` position uses it so the agent isn't shown twice; the agent's strokes still play live.

## 0.135.1

### Patch Changes

- 87104f7: Irregular papers (cold-pressed, hot-pressed, rough, vellum, ingres, sanded, gesso) no longer show a repeating tile: their grain blends a second, prime-sized tile over the first and repeats plainly instead of mirrored, which made a kaleidoscope pattern across large sheets (#1114). Woven and laid papers keep their exact repeat.

## 0.135.0

### Minor Changes

- 0d38045: Swift: `PaintBrushEditor` shows a live preview stroke of the brush as edited, redrawn off the main thread after each edit (#1110). New `PaintEditorController.brushThumbnail` (as TypeScript's) and `brushPreviewJob`, which takes the brush, paper, colour and image art so the render can run on another thread.
- 534540a: Swift: agent playback for paint (#1120). `PaintDirector` acts out `stroke`, `strokes`, `fill`, `fill-region`, `replay`, `point` and `say` with an agent's cursor on the main actor, a frame at a time on an injectable clock, painting each stroke through the live-stroke path so the result matches painting at once; a big batch is sped up evenly to `maxPerformanceMs`, and `cancel(_:)` keeps the strokes laid with none left half-open. `PaintPresence` holds each actor's pen position, pen state and note for SwiftUI, `withPaintPlayback` and `PaintEditorModel(director:)` route the directed tools through it, and `PaintCanvasView` draws the cursors (`PaintPresenceOverlay`). New `PaintEditorController.groupLive` paints one undo step over time.

  Core: `createPaintConformanceHost` takes `director: true`, which plays the directed tools through a `PaintDirector` on an instant clock (the `director-playback` scenario).

## 0.134.0

### Minor Changes

- 7aa8260: Add `trace_image_strokes`, a paint tool that traces an image, or a masked region of it, into painterly strokes and returns them unpainted, ready for `paint_strokes`. It traces the tracing image, a PNG fitted to the canvas as the tracing image is, or a layer; masks by polygons, a colour range or a lightness range; and has three modes: `flow` (strokes grown both ways along the image's direction field until the colour drifts, the mask ends or the length runs out), `fixed-angle` and `contours` (outlines, longest first). Strokes carry a pressure curve, timings and a colour from the simplified image that can be jittered, warmed or lightened. The image's analysis is cached per image, and the same seed gives the same strokes in TypeScript and Swift (`traceImageStrokes`, `traceField`, `traceStrokes`), checked by the `trace-image-strokes` scenario.

  The `pixerate-paint-from-reference` workflow skill now traces each zone with `trace_image_strokes` instead of an external tracer.

## 0.133.0

### Minor Changes

- 0d38045: Swift: `PaintBrushEditor` shows a live preview stroke of the brush as edited, redrawn off the main thread after each edit (#1110). New `PaintEditorController.brushThumbnail` (as TypeScript's) and `brushPreviewJob`, which takes the brush, paper, colour and image art so the render can run on another thread.

## 0.132.0

### Minor Changes

- b55c83b: Add `paint_strokes`, a paint tool that paints many strokes in one call as one undo step: one brush and layer, each stroke its own points and optional colour, paint and seed (up to 2000 strokes). Every stroke is checked before any is painted, it plays live with an agent director, and a tracing image that samples colours gives each stroke without a colour the picture's colour where it starts. The Swift paint editor has it too, and the `batch-strokes` scenario checks both.

  Add the `pixerate-paint-from-reference` workflow skill: a loose painting from a photo or picture, with the reference as a tracing image, zones read by eye, layers in painting order, a dried wash, directional passes sent with `paint_strokes`, and accents with unusual paints.

## 0.131.0

### Minor Changes

- eb06947: Swift brush editor (#1100): `PaintBrushEditor` in `PixeratePaintUI` edits every facet of the active brush, including each specialty paint, from `brushEditorSections`, `brushEditorScope` and `setBrushEditorValue`, now ported to `PixeratePaint` and checked against the TypeScript editor's fixtures. `PaintEditorController.setBrushSpec` applies a whole edited brush. The brush panel shows the editor under the brush picker.

## 0.130.1

### Patch Changes

- 83e27a2: Swift paint now matches TypeScript in three places it had drifted (#1098, #1099):

  - A wet Blot stroke lifts the thin film (iridescence, glitter) and flocked velvet pile that wet strokes laid, as well as the wet paint.
  - A vortex stroke that carries no thermochromic or fluorescent ink swirls the ink already on the layer without adding any.
  - Filling a layer at opacity 0.5 or more removes its thermochromic ink, as it already did for photochromic, hydrochromic and glow-in-the-dark ink.

  Two new paint conformance scenarios, `wet-blot-film` and `reactive-ink-vortex-fill`, cover them.

## 0.130.0

### Minor Changes

- 84c4f8a: Image paint. Brushes can paint the pixels of any reference image into view, as if the picture lay under the canvas: add the image (`addImageSource`, `add_image_source`: a PNG, or a URL the host's image resolver accepts), then `setImagePaint` / `set_image_paint` with a `fit` (fill, fit, stretch or none). It works like effect paint fixed to the canvas, with no effects provider: wet and impasto brushes drag through it and the image's transparency paints nothing. The image is saved with the painting, so replays, reloads and the Swift editor paint the same pixels. A host still making the picture can register it as preparing (with progress) or failed; the brush can be set to it, strokes are refused with the reason until it is ready, and the colour panel's paint well shows its state, with a fit menu. `canvasSnapshot` / `get_canvas_snapshot` returns the canvas (all layers, the layers below the active one, or chosen layers) as a PNG with a content hash, for a host that makes a picture from the painting. Agent tools: `add_image_source`, `prepare_image_source`, `fail_image_source`, `list_image_sources`, `remove_image_source`, `set_image_paint`, `get_image_paint`, `get_canvas_snapshot`.

## 0.129.0

### Minor Changes

- bc2897c: Flocked velvet. The new `flock` brush facet (`pile`, `sheen`, `crush`) lays a fuzzy, matte pile that lies the way each stroke went. Tilting the view or moving the light sweeps a soft sheen across it, and pile brushed in different directions catches the light differently, so strokes painted in opposite directions read as light and dark bands that swap as the view tilts. Crushed velvet turns the pile in smooth patches. Presets Velvet, Crushed velvet, Flock powder and Velvet ink, and a Specialty guide. It works on the same brushes as glitter except vortex marks, and agents use `set_brush` with `set_view_tilt` and `set_lighting`.

## 0.128.0

### Minor Changes

- 670bcfd: Encaustic wax. The new `encaustic` brush facet (`melt`, `flow`, `blend`) on thick paint marks its strokes as wax: where `paint_heat` passes the wax's melt point it melts, its relief slumps and levels, neighbouring wax colours run together and it ends glossier. It keeps flowing on each `advance_heat` step while it stays hot, sets as it cools, and melts again whenever it is reheated. Wax flows only into other wax. Presets Encaustic wax, Wax glaze, Beeswax impasto and Wax stick, a Specialty guide, and `melted` in the results of `paint_heat` and `advance_heat`.

## 0.127.0

### Minor Changes

- 02d781e: Marbling (suminagashi). `start_marbling` turns a layer into a bath of ink on water; drops spread into rings that push earlier ink aside, and straight combs or a curved stylus drag it into feathered, chevron and nonpareil patterns. Each drop is kept as an outline moved forward by every later operation, so edges stay sharp and a new drop costs about the size of the outlines, not the canvas. The new brushes Ink drop, Stylus, Comb and Wide comb (the `marbling` facet) marble by hand; agents use `drop_marbling_ink`, `comb_marbling`, `drag_marbling`, `apply_marbling_pattern` (stone, nonpareil, feathered), `get_marbling` and `print_marbling`, which keeps the pattern as paint.

## 0.126.0

### Minor Changes

- d9e388e: Raster images in the vector editor: a new `VectorImageNode` (`type: 'image'`) holds an `href` (an absolute URL, a site path such as `/assets/…`, or a `data:` URL) drawn over a box (`x`, `y`, `width`, `height`) with SVG `preserveAspectRatio`, plus any node's opacity, blend mode, filters and `transform`. `parseVectorSvg` reads `<image href|xlink:href>` (it used to drop them) and `vectorDocumentToSvg` writes them back as `<image>`, so layered SVGs of raster layers and editable text round-trip through the vector editor. Images render (`VectorRenderImage`, drawn by `<VectorCanvas>` in React and Svelte), select and hit-test by their box, and move, rotate and scale like other nodes (a positive scale changes the box; a mirror or skew stays in the transform). New agent command `vector.addImage`; `vector.list` reports an image's `href`, `box` and `preserveAspectRatio`; the `image` layer kind. PDF and Lottie exports leave images out with a note. Swift: the same image nodes headlessly (`vector.addImage`, bounds, hit-testing, transforms, render data, SVG `<image>` import and export, the `image` layer kind), so the new `images` conformance scenario runs on both.

## 0.125.0

### Minor Changes

- 0b333fb: Glow-in-the-dark paint and the room light. The new `phosphor` brush facet (presets Glow paint, Glow pen and Faint glow) soaks up light and glows in its own colour in the dark, fading as time passes. `set_room_light` dims the room so that only paint that gives light shows: glow-in-the-dark paint, light paint, and fluorescent ink under the UV light. `advance_glow` lets the glow fade or recharge, and the new Darkroom surface starts with the lights off. The paint panels in React and Svelte gain a room light slider and a Let time pass button.

## 0.124.0

### Minor Changes

- 3e57b70: Photochromic and hydrochromic ink: `photochromic { uvColor, threshold }` and `hydrochromic { wetColor, threshold }` brush facets lay ink that shifts toward a second colour under the UV light or sunlight (`set_uv_light`, `ambient` 1 for sunlight) or where the paper under it is wet (any wet paint, e.g. the Add water tool), and back again in the shade or as it dries. Both share a new per-layer chroma channel (`doc.chroma`, saved as `chroma`), painted by a twin of the stroke and following the layer through every edit; new paint covers the ink and erasers take it away. New presets `sun-ink`, `sun-tint`, `magic-water-ink` and `rain-reveal`; Photochromic and Hydrochromic specialty kinds with brush editor controls and guides that offer sunlight, the blacklight and the Add water brush; the `chromic` module (`ChromaCache`, `chromaCode`, `decodeChroma`, …) is exported from `/paint-editor`. The Swift port matches the TypeScript pixels.

## 0.123.0

### Minor Changes

- 7f246c3: Puff paint: a `puff` brush facet for thick paint (`expansion`, `threshold`, `foam`) lays paint that swells into a raised, matte, slightly paler and bubbly bead where the canvas heat passes its threshold, like fabric puff paint under a heat gun. Strokes lay an unpuffed charge in a new optional puff channel of the layer's thick paint (saved, moved, warped and erased with it); `paint_heat` and `advance_heat` puff it once, for good, baking it into the relief, and return `puffed` (layer, bounds, pixels). New presets `puff-paint`, `foamy-puff` and `quick-puff`; a Puff paint specialty kind with brush editor controls and a heat guide; thumbnails show puff brushes puffed; hosts without the paint editor's heat refuse it. The Swift port matches the TypeScript pixels.

## 0.122.0

### Minor Changes

- 596aaa8: Glitter paint: a `glitter` brush facet (`amount`, `size` 1.5 / 3 / 6 / 10 px, `holographic`) lays mirror flakes in the paint that flash one by one as the light or view tilt moves. Flakes live in the layer's film channel, so they save, undo, move and warp with it, and each flake's place and tilt come from a hash of its cell, so every render matches. Holographic flakes flash in rainbow colours, and flakes on a thin film take its colours. New presets `fine-glitter`, `gold-glitter`, `holographic-glitter` and `colourshift-flake`; a Glitter specialty kind with brush editor controls and a Tilt view guide; agents set it through `set_brush` / `create_brush`, and `check_brush` refuses it on hosts that lay no film. The Specialty panel's tilt section is now titled "Iridescence, glitter & view tilt".

## 0.121.2

### Patch Changes

- b19963e: Text mechanics: stop the comma checks firing on correct text. An opening "However" before a pronoun or an -ly word ("However you look at it", "However strongly you feel") and an opening "Yes" before anything but a short list of followers ("Yes votes won") keep no comma, and neither do "Oh no", "Sam thanks you" or "Management thanks everyone". Greeting and direct-address commas ("Hi, Sam", "Thanks, John") now wait for the word after the name and skip titles ("Hey Jude is a song", "Good Luck Charms are", "Hello World", "Welcome Home") and headings. The clause commas before and, or, for and so skip a participle that modifies the noun before it ("the families affected by the fire"), "so" meaning "so that" ("so I could leave early") and an infinitive with an adverb ("to quickly get started").

## 0.121.1

### Patch Changes

- 15febdb: Image editor: over-to-additive layer mixing, two energy blend modes, alpha-correct pass-through groups and one aspect-crop solver (#652).

  - **`additiveMix`** (0..1, default 1) on any pixel, shape, type, smart object, annotation or isolated group layer blends between the normal composite (1) and adding the layer's light to what is below (0) in one pass, for glows and light wraps. The 8-, 16- and 32-bit compositors agree (`blendTile`'s new `additiveMix` argument, `additiveMixPixel`). It is saved only below 1, refused with the reason on adjustment layers, pass-through groups, pigment layers and layers with layer effects (`additiveMixRefusal`), and written to PSD as an ordinary composite with a warning. `set_layer_properties` takes `additiveMix` (one undo step) and `list_layers` reports it while below 1. The React and Svelte `<LayersPanel>` have an Over / Add slider.
  - **`hypotenuse`** (`√(Cb² + Cs²)`) and **`geometric`** (the harmonic mean `2·Cb·Cs / (Cb + Cs)`, 0 where both are 0, under the name compositing apps use) are image-only blend modes: `IMAGE_BLEND_MODES` (with `isImageBlendMode`, `normalizeImageBlendMode`, `IMAGE_ONLY_BLEND_MODES`) lists them after `BLEND_MODES`, which the paint editor, brushes, layer effects and their conformance contracts keep unchanged. Layers, adjustment layers and smart filters accept them; PSD export writes them as Screen and Darken with a warning.
  - **Pass-through group opacity** now mixes in premultiplied alpha where the group changes a pixel's alpha, so content over transparency keeps its colour instead of darkening toward black (red at half opacity was dark red). Pixels whose alpha the group leaves alone mix exactly as before. The Swift raster compositors (`PixerateRaster`) match.
  - The crop panel's aspect presets and the `aspect-ratio` house-style check now use `solveAspectCrop`, the solver behind `crop_to_aspect`, which also refuses a single edge that leaves no room for the box.

  Adjustment layers (curves, levels, colour adjustments) already run on straight-alpha pixels, so an anti-aliased edge gets exactly the opaque result; tests now hold that at 8, 16 and 32 bits, and no pre-divide option is needed.

## 0.121.0

### Minor Changes

- cfe444b: Pattern paints in the Swift vector editor (#568, #1037): `listPatterns`, `setPattern`, `expandPattern` and Make Pattern (`makeSymbol(place: false)`) on `VectorEditorController` with the `vector.listPatterns`, `vector.makePattern`, `vector.setPattern` and `vector.expandPattern` commands; patterns draw in the render data, SVG and PDF as their symbol's motif tiled on a grid, brick or hex layout, follow transforms, round-trip through SVG (foreign `<pattern>`s import as symbols) and export to Lottie as the motif's first colour. Merged edits (`merge` keys, `endMergedEdit`) on the controller.

## 0.120.0

### Minor Changes

- 5d269a3: Global colours for vector documents (#573): `vector.addGlobalColor`, `vector.setGlobalColor`, `vector.removeGlobalColor` and `vector.listGlobalColors` keep named colours in `doc.globalColors`. They are linked by value, so every stored colour equal to one is a use of it; editing one recolours every use (locked nodes too) as one undo step, and a whole-document `vector.recolor` carries the global colours along. `vector.listColors` marks global colours with `global`. The Swift vector editor has the same commands.

## 0.119.0

### Minor Changes

- 82d0bc2: Recolor artwork (#573): `vector.listColors` lists every colour a drawing uses (fills, strokes, gradient stops, mesh and freeform points, brush paint, text, lenses, frames, instance overrides, effects, filters and the background) with its nodes and roles; `vector.recolor` replaces colours everywhere as one undo step, exactly or keeping each colour's tint, lightness or hue, with an OKLab `tolerance` for near shades, skipping and reporting locked nodes; `vector.reduceColors` merges the closest colours until a given number remain. The helpers (`collectVectorColors`, `planVectorRecolor`, `recolorVectorColor`, `reduceVectorColors`, `mapVectorNodeColors`) are exported, and the Swift vector editor has the same commands.

## 0.118.0

### Minor Changes

- 9e12639: Charts can be drawn as small multiples (#567): `facet: { by, columns, sharedY }` splits a bar, line or area chart into a grid of matching panels, one per series (titled in its colour, no legend) or one per category (every series in each, with the legend). Panels fit the width (at least 140 px each) or take a number per row, share one value range unless `sharedY` is false, and label categories along the bottom row only. Layout warns `panels-small` when panels get too small and `facets-skipped` when the chart cannot be split. New agent tools `set_chart_facets` and `remove_chart_facets`, a Panels control in the React, Svelte and SwiftUI inspectors, and Office export notes that it saves one chart. Dragging values is off inside panels.

## 0.117.0

### Minor Changes

- 844e91f: Charts: a `direct` legend position names each line or area series at the end of its line, in its colour, instead of a legend. Close line ends are pushed apart, and charts that cannot take them (bars, horizontal, a secondary axis, trendlines, a reversed category axis, or names wider than 30% of the chart) draw the legend at the top with a `legend-moved` warning that says why. Office export writes a series-name label on each line's last point with no legend, and import reads that back as `direct`. The React, Svelte and SwiftUI inspectors list the new position (#572).

## 0.116.0

### Minor Changes

- 03079a5: Infection paint (#831): a new `infection` brush facet (`rate`, `jump`, `strength`, `reach`) makes a stroke start an outbreak. As the infection clock runs, the outbreak spreads from the stroke's path only through paint already on its layer, crossing gaps up to twice `jump`, and shifts each pixel it reaches toward the stroke's colour. Bare canvas stops it. Distances are integer chamfer distances, so every implementation reaches the same pixels. Presets `contagion` and `blight`. New agent tools `list_infections`, `advance_infection` (not an undo step) and `cure_infection` (one undo step). React and Svelte `<InfectionPanel>` and Swift `PaintInfectionPanel` sit in the specialty panel and run the clock live. Ported to Swift.

## 0.115.0

### Minor Changes

- d0264a3: Time paint (#829): a new `time` facet on the eraser tool (`depth` 1..50 undo steps, `pressure`) makes it a local undo. Where it passes, the layer comes back to how it was that many undo steps ago, weighted by the eraser's own coverage, in one undo step. It reaches only as far as the undo history. Presets `time-eraser` and `rewind`. `paint_stroke` and `stroke_path` report `time` (`depth`, `reached`, `before`). Wet layers and stroke layers are refused. React and Svelte `<BrushEditor>` show the time controls for erasers. Ported to Swift.

## 0.114.0

### Minor Changes

- 82ea86c: Shy paint (#839): a new `shy` brush facet (`reach`, `speed`, `recover`, `afraid`) makes a stroke move away from later strokes. When a stroke's pen path (`cursor`) or its paint on the same layer (`paint`) comes within `reach`, the shy stroke's paint moves away by whole pixels in that stroke's undo step, the nearer the further, and the canvas edge holds it. With `recover` it creeps home when left alone. Presets `wallflower` and `skittish`. `paint_stroke` and `stroke_path` report `shyMoves`; new agent tools `list_shy` and `calm_shy`. React and Svelte `<ShyPanel>` and Swift `PaintShyPanel` sit in the specialty panel. Ported to Swift.

## 0.113.0

### Minor Changes

- 3b3b96b: Undead paint (#834): a new `undead` brush facet (`rise`, `fade`, `lives`) makes a stroke come back after it is erased or painted over: it seeps back through whatever covered it after `rise` simulated seconds, fainter each time, until its lives run out or it is sealed. Presets `grave-ink` and `revenant`. The painting watches its undead strokes (saved with it); undoing the erase cancels the return. New agent tools `list_undead`, `advance_undead` and `seal_undead`; `PaintEditorController.playUndead()` runs the undead clock live. React and Svelte `<UndeadPanel>` and Swift `PaintUndeadPanel` sit in the specialty panel. Ported to Swift.

## 0.112.0

### Minor Changes

- de4c4c7: Gravity paint (#840): a new `gravity` brush facet (`mass`, `reach`, `sign` attract or repel, `override`) makes a stroke lay a gravity well along its path that pulls wet paint on its layer toward it, or pushes it away, as wet time runs, and can cancel the canvas tilt within its reach. Presets `gravity-well` and `antigravity-well` (clear tips that lay only a well) and `heavy-wash`. Wells are saved with the painting and are undo steps; new agent tools `list_gravity_wells`, `update_gravity_well` and `remove_gravity_wells`, and `paint_stroke` / `stroke_path` return the well they laid. React and Svelte `<GravityPanel>` and Swift `PaintGravityPanel` sit in the specialty panel. Ported to Swift.

## 0.111.0

### Minor Changes

- c9e0872: Echo paint (#838): a new `echo` brush facet (`count`, `delay`, `decay` and a drift of `dx`, `dy`, `rotate`, `scale`) makes a stroke repeat itself as simulated time passes, each echo smaller, fainter and moved further. Presets `echo-ink` and `afterimage`. The stroke schedules its echoes on the painting's echo clock in the same undo step; new agent tools `list_echoes`, `advance_echoes` and `silence_echoes`, and `paint_stroke` / `stroke_path` return the echoes they scheduled. `PaintEditorController.playEchoes()` runs the clock live; React and Svelte `<EchoesPanel>` and Swift `PaintEchoesPanel` sit in the specialty panel. Ported to Swift.

## 0.110.0

### Minor Changes

- cc3770b: Portal paint (#1011): the `portal-paint` brush (`marks.kind: 'portal'`) lays no paint but makes a portal from its stroke, at most 6 per painting. With two or more, a dab, eraser, mixer, blender, smudge, particle, bristle, impasto or wet paint stroke that crosses into one portal also paints out of every other portal, turned by the difference in their angles, until the pen lifts (one hop). Exits are recorded with the stroke (`portalExits`), so undo, save, load and replay keep them. New agent tools `list_portals`, `remove_portals` and `clear_portals`; `paint_stroke` and `stroke_path` return the new `portal` or the `portalExits` a stroke opened, and `list_strokes` counts them. React and Svelte get a `PortalsPanel` in the specialty panel and portal outlines on the canvas. Ported to Swift.

## 0.109.0

### Minor Changes

- e5a56fa: Surface deposit rules (#964): `set_surface` takes `deposit: { pattern, low, scale, angle, repel, bead, seed }`, how the ground takes dry mark strokes. A multiplier map (`noise` patches, `bands` or `rings`) keeps from `low` to all of each stroke's paint, and `repel` beads paint thinner than that share of full strength into droplets and lifts it between them. The rule is applied when a stroke is committed and recorded with it (`RecordedStroke.deposit`), so replays lay the same paint on any surface. New surfaces `waxed-board` and `patchy-gesso`; surface sliders for `deposit.low`, `deposit.repel` and `deposit.scale`. Ported to Swift.

## 0.108.0

### Minor Changes

- 032ecc4: Surface water (#962): `set_surface` takes `water: { viscosity, evaporation }`, caps every wet layer (new ones too) runs under, so a slant, current or terrain moves paint visibly on a full-size sheet. The slanted easel, whirlpool basin and rolling hills surfaces now set thin, slow-drying water (0.08 / 0.15); paintings already on them keep the settings they saved. `get_wet_paint` reports `surfaceWater`; new surface sliders for both caps. Ported to Swift.

## 0.107.1

### Patch Changes

- f1ff029: Swift paint: a new canvas no longer carries the unknown top-level fields of the document that was open before it. `newCanvas` now clears the kept `extensions`, as the TypeScript `newCanvas` does, so saving the new painting does not write the old document's fields into it.

## 0.107.0

### Minor Changes

- 8fa3e87: Surface terrain (#962) now shapes the paper the wet paint runs on, not only the push: its height is added to the paper height the wet simulation reads (`terrainHeight`, `withTerrainHeight`, `TERRAIN_HEIGHT_GAIN`), so rises hold the water off and drink less while hollows soak up the pigment. Ported to Swift.

## 0.106.0

### Minor Changes

- b1533c5: Living grounds (#965): a surface with `life` sows mycelium spores into the lowest paint layer as ground time passes, on paint where it finds some, and grows them through the paint like biopaint, also while the painting is closed. New `mould-linen` surface, `get_ground_life` tool, `life` on `set_surface` and in `advance_ground_time` results, life sliders, and the surface panels' "Let an hour pass" button on living grounds. Ported to Swift.

## 0.105.0

### Minor Changes

- 0c53133: Paint surfaces can remember (#965): with `memory`, paint an eraser, a clear or a smudge takes off a pixel layer is remembered and comes back under the paint as ground time passes (`halfLife` ground hours, at the clock's rate), all of it (`show` 1, healing) or a ghost (a palimpsest), and with `whileClosed` also while the painting is closed: saving records the time and opening a canvas catches up. New time surfaces `healing-gesso` and `palimpsest-vellum`, Healing half-life and Remembered surface sliders, a "Let an hour pass" button in the surface panel, and the `get_ground_memory`, `advance_ground_time`, `catch_up_ground_time` and `forget_ground_memory` agent tools.

## 0.104.0

### Minor Changes

- e4e879a: Paint surfaces can set a `clock` (#965): `rate` runs wet time faster or slower on the ground (live, and `advance_wet_paint` with `seconds`), and `drink` adds to every wet layer's evaporation, a thirsty ground. New time-family surfaces `thirsty-blotter`, `honey-board` and `quickening-ground`, `set_surface` `clock`, Time rate and Thirst surface sliders, and `surfaceClock` in `get_wet_paint`.

## 0.103.0

### Minor Changes

- 04133c6: Paint surfaces can set `magnetism` (#963): the painting's magnets then pull every wet layer's ordinary paint towards them (or push it away below 0), not only ferrofluid, and follow magnets added later. New catalog entry `lodestone-board`, `set_surface` `magnetism`, a Magnetism surface slider, and `surfaceMagnetism` in `get_wet_paint`.

## 0.102.0

### Minor Changes

- 64b46b3: Paint surfaces can carry deposit rules (#964): a `warp` (twist, pinch, bulge or wave) bends every new stroke as it is laid, and `mirrors` add copies of every new stroke about the canvas centre on top of the symmetry guide's (at most 63). Both are recorded in the stroke, so replay paints them unchanged. New catalog entries `whirl-card` and `hall-of-mirrors`, `set_surface` `warp` and `mirrors`, and surface sliders for warp strength and the mirror segments and rotation.
- c3c1686: Surfaces can set a terrain for wet paint (#962). `set_surface` takes `terrain: { kind, depth?, scale?, angle?, seed? }`. The kind is `basin` (lowest at the canvas centre), `dome`, `ridges` (parallel ridges `scale` px apart across `angle`) or `hills` (seeded, about `scale` px across). The terrain's downhill is added to every wet layer's flow (a layer's own flow map and the surface's current included), so washes run off rises and pool in hollows. New Rolling hills field surface. The terrain is saved with the surface and follows undo, redo and load; it adds `terrain.depth` / `terrain.scale` surface sliders, and `get_wet_paint` reports `surfaceTerrain`. New `terrainField`, `normalizeTerrain` and `withTerrain` in the wet flow module, computed with + − × ÷ only. Ported to Swift.

## 0.101.0

### Minor Changes

- 5aaca0d: Surfaces can set a current for wet paint (#962). `set_surface` takes `flow: { kind, strength?, angle?, clockwise?, scale?, seed? }` (the `set_flow_map` fields; a surface's current has no `center`, so swirl and radial currents turn about the canvas centre). The new Whirlpool basin field surface carries wet paint round the centre. The current is the flow map of every wet layer without its own, new layers included; a layer's own `set_flow_map` wins, and `none` hands it back to the current. It undoes, redoes, saves and loads with the surface, survives `extendCanvas`, gets a `flow.strength` surface slider, and `get_wet_paint` reports `surfaceFlow`. Ported to Swift.

## 0.100.0

### Minor Changes

- a887626: Surfaces can set a tilt bias for wet paint (#963). `set_surface` takes `tilt: { angle, direction }`, and the new Slanted easel field surface slants its paper 20° towards the bottom. The bias adds to the canvas tilt (`set_canvas_tilt`, which tablet hosts drive from the accelerometer) as a vector, so a slanted ground keeps working however the device is held. `get_wet_paint` reports `surfaceTilt` and the `effectiveTilt` the water follows when the surface sets one. It undoes, redoes, saves and loads with the surface, and gets `tilt.angle` / `tilt.direction` surface sliders. New `combineTilt` in the wet model. Ported to Swift.

## 0.99.0

### Minor Changes

- 5b3653a: Surfaces can hold heat sources (#963). `set_surface` takes `heat: [{ x, y, radius?, temperature? }]` (up to 16; radius 1..512 px, default 64; temperature 0..1, default 0.8), and the new Hotplate field surface holds one at its centre. The canvas warms around the sources at once, drying wet paint where it reaches the dry threshold, in the same undo step, and `advance_heat` holds them warm after every step so the heat field settles around them instead of cooling to nothing. Another surface stops holding them and their warmth cools. New `holdHeatSources`, `normalizeSurfaceHeat` and `surfaceHeatSources` helpers; `advanceHeatField` takes the sources to hold. Ported to Swift.

## 0.98.0

### Minor Changes

- 4c7a879: Surface UI (#966): `SURFACE_SLIDERS` (the paint UI contract's `sliders.surface`) and `surfaceSliders(surface)` give the sliders for what the current surface sets (UV light, ageing, symmetry), and `PaintEditorController.setSurfaceValue(path, value)` changes one of them as one undo step, keeping everything else the surface applied. React and Svelte add `<SurfacePanel>` (the catalog by group and those sliders), shown at the top of `<PaperPanel>`. Swift's `PaintEditorModel` adds `surface`, `setSurface`, `surfaceSliders`, `surfaceValue` and `setSurfaceValue`.

## 0.97.0

### Minor Changes

- af04131: `setSurface` / `set_surface` apply a whole surface as one undo step (#960): its paper with `paper` settings on top, and the UV light, ageing preview, symmetry and magnets it sets, each overridable per call. A surface owns what it sets, so switching surfaces puts what the old one set and the new one doesn't back to its default, and undo brings the UV light and symmetry back too (they are otherwise outside the history). Everything is checked before anything changes, and the applied settings are kept on the surface (`surface.settings`). The catalog gains four field surfaces: magnet slab, blacklight board, old master panel and kaleidoscope card. Swift matches.

## 0.96.0

### Minor Changes

- 7f43af0: Paint surfaces (#967, #959): a paint document can say what the painting is on beyond the paper's numbers. `PaintDocumentState.surface` names a ground (`id`, `name`, `family`, `tier`) whose ground is the paper; it is saved as the document's `surface` key, and keys a later version adds (rule settings) are kept as read. `SURFACE_LIBRARY` is the shared catalog (a grounded surface for every paper so far), grouped ordinary to strange by `SURFACE_GROUPINGS` (the paint UI contract's `surfaceGroupings`). `setSurface` puts the painting on one, its paper and the surface as one undo step; `setPaper` leaves a grounded surface and `newCanvas` without a paper keeps it. Agent tools: `list_surfaces`, `get_surface`, `set_surface`. Swift has the same model, catalog and tools.

## 0.95.1

### Patch Changes

- 439507d: Vector PDF export keeps gradient stop opacity (#518): a gradient with translucent stops gets a luminosity soft mask (`SMask`) drawing the same gradient in grey, so fading block (long) shadows and other fading fills fade in PDF instead of being drawn opaque, and the "Gradient stop opacity has no PDF shading equivalent" note is gone. The Swift vector editor's PDF export does the same, byte for byte.
- 96cb1b4: Tool argument errors explain a failed `anyOf` / `oneOf` with the branch made for the value's type (then the one with the fewest errors), so a bad object gets the object branch's errors (`/paint/type Expected one of "color", got "bogus"`) instead of `Expected string`. The Swift validator matches.
- fe5d95e: Xcode `#Preview`s for every public SwiftUI view in the paint, chart and vector editors and the Swift demo (#909), on shared debug-only preview models (`paintPreviewModel`, `vectorPreviewModel`). `EffectAuthoringTests` builds with Swift 6.2's region checks.
- faa2139: A tool a provider hides for now says why when it is called (#509). `AgentToolProvider` takes an optional `unavailableTool(name)` returning the reason a tool it has is not listed (a write tool on a read-only document); calling that tool then fails with `Tool "video__add_video_clip" is not available now: The video project is read-only.` instead of "Unknown tool", still as an `unknown_tool` error. New `unavailableToolMessage`. The video editor's tool provider uses it for its write tools. The Swift `ToolRegistry` and `AgentToolProvider` match.

## 0.95.0

### Minor Changes

- cdaf2bc: Paper regions (#961): a paper can hold up to four regions, generated patterns (`patches`, `bands`, `speckle`) where the sheet has its own absorption, permeability, roughness, grain depth or colour. Wax resist, sized patches, gesso bands and glue specks. The wet kernels (TypeScript, WebAssembly, WebGPU, Swift, C and Metal) read each cell's differences from three new slot planes, which stay at zero without regions so existing paintings simulate bit for bit as before. Dry media and grain fills read the region's grain depth per pixel. Regions are saved with the paper and move with it when the canvas grows. Agents set them with `set_paper` `regions` and read the paper at a point with the new `sample_paper` tool.

## 0.94.0

### Minor Changes

- 9bc0424: Port final-sentence `.?!` boundary scanning and `When`/`Where` subordinate-clause disambiguation (including imperative `do`/`don't`/`have` main clauses and `nil`/`.other` tagger fallbacks) into `textMechanicsEditsAt` and `TextMechanics.terminalPunctuation`, with shared `@pixerate/conformance` typing scenarios.

## 0.93.0

### Minor Changes

- 7856858: Add `clause-comma-and`, `clause-comma-or`, `clause-comma-so`, `clause-comma-yet`, and `clause-comma-for` text mechanics checks for commas before coordinating conjunctions joining two clauses.

## 0.92.0

### Minor Changes

- 55053ec: Add `opening-comma` and `greeting-comma` text mechanics checks for commas after sentence-opening interjections, conjunctive adverbs, transitional phrases, direct address, and greetings (`Hi, Sam`), keeping `clause-comma` for conjunctions.

## 0.91.0

### Minor Changes

- e8e9e13: Add `MCPAppBridge` (`PixerateCore`) and reusable SwiftUI `MCPAgentServerSettingsSections` / `MCPAgentServerSettingsView` (new `PixerateCoreUI` library) to manage embedded MCP server settings, target lifecycle, and `initialize` client actor attribution.

## 0.90.2

### Patch Changes

- 454bf5d: Improve `TextMechanics` recall and precision on ambiguous contractions (`its`/`it's`, `ill`/`I'll`, `id`/`I'd`) and closing-sentence terminal punctuation (`?` vs `.`).

## 0.90.1

### Patch Changes

- 16c6d40: `PaintSaveSnapshot.thumbnailPng()` now composites the thumbnail as well as encoding it, so `saveSnapshot(thumbnailMaxSide:)` only collects the layers to draw on the controller's thread. Before, it composited the whole canvas there, which was most of what a save still cost the main thread. The thumbnail is unchanged: still exactly what `exportPng(scale:)` returned when the snapshot was taken.

## 0.90.0

### Minor Changes

- eb80393: Save without blocking the main thread: `PaintEditorController.saveSnapshot(strokeLog:thumbnailMaxSide:)` reads the document where the controller lives and leaves its PNGs to encode. `PaintSaveSnapshot.document()` then returns exactly what `toJSON(strokeLog:)` would have, and `thumbnailPng()` returns the same bytes as `exportPng(scale:)`. Both can run on any thread, and the PNGs encode in parallel. `PngDeferral` (PixerateRaster) is the mechanism underneath: inside `PngDeferral.run`, `pngDataUrl` records the pixels and returns a placeholder. The layer PNG cache and sticker thumbnails never keep a placeholder.

## 0.89.1

### Patch Changes

- 6f3d9f0: Swift paint editor UI: `PaintCanvasView` redraws after every change again. Since 0.85.2 a change that was not a stroke (a new canvas, hiding a layer, opening a document, undo) left the old picture on screen until the next touch or view change, because the tiles moved into the `GeometryReader` content, which SwiftUI re-runs only when what it captures changes. It now captures the model's `revision`.

## 0.89.0

### Minor Changes

- 0af256f: PixerateMarkdown: conform `FormatCommand` to `Hashable` with a `.checkList` alias and add `FormatCommandEdits.activeFormats(at:in:)` for inspecting active inline formats and list types at any caret or selection.

## 0.88.0

### Minor Changes

- 81efbb1: Swift paint editor UI: draw pending paint proposals as ghosts on `PaintCanvasView` (`<PaintCanvas proposals>` on the web). `PaintEditorModel.showProposals(_:)` takes a `PaintProposals` store, keeps `proposalGhosts` (each proposal's ghost image, rect, title, rationale and origin) in step with it, and registers the proposal tools in the model's registry. The canvas draws each ghost translucent with a dashed edge, without hit testing; the host draws accept and dismiss controls from `proposalGhosts`.

## 0.87.0

### Minor Changes

- 131a0bf: Swift paint editor: port `createPaintChangeFeed` as `PaintChangeFeed`, with what it needs from `PaintEditorController`: history origins (`withOrigin`, `currentOrigin`), commit events (`onCommit`, heard before `subscribe`'s listeners, as in TS), and `stroking`. `PaintProposals` gains `subscribe` and `clear(origin:)`, and `accept` records its step under the proposal's origin, notifying after the step has committed.

## 0.86.0

### Minor Changes

- 61b0d8c: Fallbacks for the chart types, data visuals and diagram families offered as UI components (Pixerate/surreal-ui#38): every descriptor now names `fallback: 'table'`, and each component has `fallback(data)`, which returns `{ implements: 'table', props }` in the shape of `@pixerate/schemas` `UiFallback` and `UiTableProps` (2.6.0), for where the drawing can't be shown (no script or SVG, a screen reader's table view, a host without the provider). Charts become categories by series with the unit in the caption, `lineage`, `braid` and `weave` list their items, `flow` gives each step and where it leads, `timeline` each period and its events, and `mindmap` each branch, topic and detail. `UiFallback`, `UiTableProps` and `tableFallback` are exported from `/chart`. Swift's `ChartUiComponent.fallback(_:)` gives the same table for the four Swift-ready chart types. The content hashes include the example's fallback, so every UI component's `contentHash` changes.

## 0.85.4

### Patch Changes

- fa9257b: Text mechanics fix the word inside closing emphasis markers (#899): `*dont* `, `_i dont know_ `, `~cant~ ` and `**dont** ` get their apostrophe and capital I with the markers left as they are, in both the prose and chat profiles. The identifier check ignores emphasis that opens a token, while `file_dont` and `snake_case_` stay untouched. A closed bold word that starts a paragraph now gets its sentence capital (`**Bold** start`), like one still being typed. New `textMechanicsWordEnd` (Swift `TextMechanics.wordEnd(at:ns:)`) gives the end of the word a boundary closes.

## 0.85.3

### Patch Changes

- 8da4295: Scraper brushes now resolve `dynamics.count`, `dynamics.flip` and `tip.grain` as the TypeScript core does. Before, a scraper with several dabs per step laid one in Swift.

## 0.85.2

### Patch Changes

- 4f8c1a2: The paint canvas composites only the tiles in view (#515): `PaintCanvasPresenter.render(ctx, visible)` takes the visible part of the canvas (`visibleDocumentRect(view, canvas, viewport, VIEW_MARGIN)`), so a slider drag or a stroke on a large canvas costs what is on screen; tiles out of view are composited when they come into view. React's and Svelte's `PaintCanvas` and Swift's `PaintCanvasView` pass it once the viewport is measured. The raster compositor now patches a tile's dirty part only when that tile was composited in its previous call; a tile left out (out of view) is composited whole, so a change made while it was out of view is never lost.

## 0.85.1

### Patch Changes

- cbd11a0: The first wet frame after a stroke no longer stalls (#826): tiles the water spreads into fill their paper heights on every core and read the paper's height function once per tile instead of once per cell, which took the first step from 25–35 ms to 4–10 ms on a 2048 × 1536 canvas with the same pixels. The specialty paint benchmark now covers vortex and antimatter (over paint laid first), reports the first frame and which frame was worst, and takes `SPECIALTY_BENCH_CORES` to run the engine on fewer cores as a stand-in for an iPad.

## 0.85.0

### Minor Changes

- 571966f: Strokes on pixel layers stay selectable and editable (#902). A pixel layer keeps the strokes painted on it since its last flattening point (a stroke or change that can't be redrawn exactly: wet, thick, sticker, smudge, blender, pick-up, scraper or antimatter paint, a fill, clear, filter, transform, merge or import) over the pixels under them, so `updateStroke`, `editStrokePoints`, `reorderStroke`, `removeStrokes`, `liveStrokeAt`, the Select stroke tool and `StrokePanel` work on them as on a stroke layer. Edits change the stroke log itself, so replays, high-resolution exports and the other colour scheme show them. New `editableStrokes`, `allEditableStrokes`, `editableStroke` and `isStrokeEditable`; `list_strokes` reports `live` for them and `notEditable` (why) for baked strokes. Documents save each layer's editable strokes (`strokeTails`: the ids and the pixels under them) when they save the stroke log.

## 0.84.3

### Patch Changes

- f15c5e6: The Swift paint view composites faster with the same pixels (#824): `blendTile` blends a tile's rows on several cores, ferrofluid lighting lights its tiles on every core, and wet light updates report the area they change (the changed light tiles grown by how far the spill reaches, or the old and new spill regions when the light's bounds move) instead of the whole canvas, so a dab stroke painted in the same frame keeps its sub-tile rectangles. Glow-wash's composite drops from 8.9 to 7.2 ms a frame on an M4 Pro.

## 0.84.2

### Patch Changes

- 13e3c9b: Paint documents now save `wet.clock` whenever their stroke log has wet paint, not only when the clock is past the log. When a document saved without complete `unlogged` marks is opened, a layer whose document saved its wet clock is checked exactly, wet areas included, so pixels imported or merged entirely under paint that was still wet are found and the layer keeps its colours instead of being replayed without them (#883). Older documents without `wet.clock` are checked as before.

## 0.84.1

### Patch Changes

- b6efc19: Swift's brush `degrade` now matches the TypeScript core: it removes a `colour` left empty, takes `ignored: true` to strip what a host paints without, and drops a palette's foreign colours. A new test compares Swift's host profiles and `checkBrush` on every preset with the brushes contracts (`profiles.json`, `checks.json`).

## 0.84.0

### Minor Changes

- c515484: The style resolver in Swift (#890): `PixerateCore` ports `createStyleResolver` (`StyleResolver` over `StyleLayer`s of `StyleStore`s, `MemoryStyleStore`; locked and required layers, skill state, one-of-a-kind groups, scopes, `extends`, `$token` references through a `StyleTokenSource`, profiles in frontmatter and file limits), the strict frontmatter YAML reader (`parseYaml`, `parseFrontmatter`), `HouseStyle(resolved:)` for the domains' check tools, and `createStyleToolProvider` with `list_styles`, `get_style`, `get_style_file` and `get_style_schema`. Profile migrations and the authoring and choice tools are not ported.

  `@pixerate/conformance` has a new `style` domain (`styleContracts()` in `@pixerate/editor/tools`): the read tools as recorded calls over layered memory stores, and what `get_style_schema` returns for each domain.

- 1236765: The text change feed and text proposals in Swift (#890): `PixerateCore` ports `createTextChangeFeed` (`TextChangeFeed`, `diffText`, `textChangeBoundary`), `createTextProposals` (`TextProposals`) and `createTextProposalToolProvider` (`propose_text_edit`, `list_text_proposals`, `accept_text_proposal`, `reject_text_proposal`). `PixerateMarkdownTools` puts them on a Markdown host (`createMarkdownTextProposals`, `createMarkdownTextChangeFeed`), and `MarkdownTextChange` gains an `origin`, which `MarkdownTextBuffer` records (`undoOrigins`), so an accepted proposal is one step made by its proposer.

  `@pixerate/conformance` has a new `text-proposals` domain (`textProposalContracts()` in `@pixerate/editor/tools`): the feed, proposals and their tools as step scenarios.

## 0.83.0

### Minor Changes

- 2fd1ffb: House style on Markdown text in Swift (#890): `PixerateMarkdown` ports the TS Markdown reader (`markdownProseMap`, `markdownStyleState`, `narrowMarkdownStyleTarget`, `markdownStyleEdits`, `applyMarkdownStyleEdits`) with `JSRegExp` for JavaScript-compatible patterns, and `PixerateMarkdownTools` ports the rich-text checks (`richTextStyleChecks`, `applyTextCase`, `richTextHouseStyle`, `checkMarkdownStyle`) and `createMarkdownStyleToolProvider` (`check_rich_text_style`, `fix_rich_text_style`). They reproduce every case of `domains/markdown-style`.

  The TS core fixes three bugs in Markdown house style that the new contract cases found: a setext heading's underline no longer reads as an atom, a heading that starts with a code span no longer gets U+FFFC written into it by its fix, and an insertion right after a replacement (a list item's full stop after a closing quote) is no longer left for a second run.

## 0.82.0

### Minor Changes

- 4e6da10: PixerateMarkdown: port HTML paste sourceURL and Confluence / Jira media placeholders from Swash, and add activeLink and URL normalization helpers.

## 0.81.0

### Minor Changes

- 00bfe0e: PixerateCore can host MCP itself: `MCPHTTPServer` is an in-process Streamable HTTP MCP server on 127.0.0.1 (Network.framework), so a Swift app serves its tools to MCP clients without `pixerate-mcp-bridge`. `MCPToolRouter` routes `tools/call` to one of several targets (open documents, canvases), each with its own `ToolRegistry`, through an optional target argument added to every tool, lists them with `list_<plural>`, and always advertises a fixed catalogue; `MCPServerController` is an observable start / stop / restart model with a status and a `"type": "http"` MCP config snippet. Each app passes its own default port (there is no shared default, so it doesn't collide with the bridge on 4477). The transport rules (local-only Host / Origin, `application/json` POSTs, 404 before the token, constant-time Bearer token with a 401 challenge, MCP 2025-06-18 / 2025-03-26 / 2024-11-05 negotiation) are `MCPHTTP`, extracted from Swash.

## 0.80.0

### Minor Changes

- 662e53a: PixerateMarkdownTools (#609): agent tools for a Markdown text in Swift with the web Markdown tools' names, schemas and results — `get_text`, `find_text`, `insert_text`, `replace_text`, `replace_range`, `replace_selection`, `set_selection`, `format_text`, `set_block_type`, the manifest's `format.*` commands through `list_commands` / `run_command` / `run_commands`, and `check_text_mechanics` / `fix_text_mechanics` — over a `MarkdownTextHost` (or the in-memory `MarkdownTextBuffer`), ready to register in a `ToolRegistry` and serve through `ToolBridgeClient`. `FormatCommandDefinition` now carries the manifest's `params` schema. The `pixerate-rich-text` skill covers Markdown source editors and their positions.

## 0.79.2

### Patch Changes

- f89855f: `preview_brush` without `color` now draws in the colour the brush panel previews with (`brushPreviewColours`): a light / dark `colour.default` takes the side for the renderer's paper (dark paper for brushes that give off light) instead of falling back to slate, and a colour that would not read is made darker or lighter. The result's `structuredContent` adds `color`, the #rrggbb it drew in. The Swift paint editor's `preview_brush` does the same (`brushPreviewColours` in `PixeratePaint`).

## 0.79.1

### Patch Changes

- 9a95964: Brushes made `basedOn` a preset no longer keep the base's `family` when their own facets give another: `create_brush` drops the copied family and derives it again (`impasto-brush` made metallic files under `metallic`, `ink-pen` with light under `glow`, `watercolor-round` with live patterns under `living`), and `update_brush` does the same for a family that only restated the brush's old facets. A `family` the caller passes, or one a brush was given on purpose, is kept. The Swift brush library tools do the same.

## 0.79.0

### Minor Changes

- 6f5f67b: Chart UI components in Swift (#819). The sparkline, bar chart, line chart and donut chart are now drawn by the Swift package too:

  - **Swift:** `chartUiComponents()` in PixerateChart lists them with their `UiDescriptor`, colour role uses, default colours and example size. `render(data, options)` returns the same SVG as the TypeScript `render`, byte for byte, and `drawing(data, options)` gives the laid-out scene with its accessible name and description. Data and sizes are refused with the same messages. `chartPaletteWithAccent` is ported. `ChartUiComponentView` in PixerateChartUI draws a component on a SwiftUI `Canvas` at the view's size, following the colour scheme unless a theme is given.
  - **TypeScript:** these four types' descriptors now list `swiftui` in `platforms` and set `swiftReady: true`, so their `contentHash`es change (the data visuals `lineage`, `braid` and `weave` stay web only). `CHART_UI_SWIFT_READY` and `chartUiExampleSize` are exported.
  - **Conformance:** the chart contracts gain `ui-components.json` (the Swift-ready components and their descriptors), which Swift reads. `chart-ui-components-vectors.json` records renders and refusals for Swift to match.

## 0.78.1

### Patch Changes

- 0d8233e: Text mechanics: the `dashes` check picks the dash by how `--` is typed. Spaced (`word -- word`) it becomes an en dash; between words (`word--word`) an em dash, as most American writers mean it. `---` is always an em dash.

## 0.78.0

### Minor Changes

- c29a613: Move, scale, rotate and flip a pixel layer: `transformLayer` (and the `transform_layer` agent tool) resamples a layer's paint about an origin (default the centre of its painted area) in one undo step. Wet paint is dried first; layers with relief, light, UV or thermochromic ink, ferrofluid, a culture or a mask are refused for now. Swift matches, with a conformance scenario.

## 0.77.0

### Minor Changes

- 23c5e5a: Text mechanics (#892): typography, Markdown still being typed, and a fuller chat profile, moved from Swash's open pull requests into the editor.

  - New checks, off unless the host turns them on (`TEXT_MECHANICS_OFF_BY_DEFAULT`): `curly-quotes` (straight quotes and apostrophes become curly in prose, including in the apostrophes other fixes write), `dashes` (`--` and `---` between words become en and em dashes, never a `--flag`), and `ellipses` (`...` → `…`).
  - Markdown still being typed is left alone: a table row before its delimiter row, a link reference definition, a link or image address not yet closed, and front matter not yet closed.
  - The `chat` profile leaves chat shorthand (`lol`, `idk`, `tbh`…) to the writer, skips spelling corrections that only change case, never touches Slack syntax (`<@user>`, `<!here>`), and runs no typography.
  - 19 new typing scenarios in `@pixerate/conformance`; the Swift port in PixerateMarkdown reproduces them all.

## 0.76.1

### Patch Changes

- ba2ea30: Fix `PaintCanvasView` on macOS drawing tile rows in reverse order (a placed picture or long strokes showed as shifted 256 px bands): `PaintTilesLayerView` is now flipped, so AppKit keeps its layer geometry y-down.

## 0.76.0

### Minor Changes

- 8445ba8: Text mechanics checks for Markdown text (#892): the small, certain fixes a writer expects as they type, moved from Swash's writing partner into the editor so every Pixerate editor can use them.

  - `textMechanicsEditsAt(text, boundary, options)` (`/tools`): the fixes after a word boundary is typed. Capital I, missing apostrophes (`its`, `id` and `ill` only where a word-class tagger reads them as contractions), sentence capitals, a full stop or question mark at the end of a finished line, `OK`, a comma before a "but" that starts a clause, and spelling from a checker the host supplies. Code, math, HTML, tables, links' addresses and URLs are never changed. A `chat` profile turns the prose-only checks off for Slack. `textMechanicsFindings` checks a whole text as if it had been typed, and `textMechanicsCheckedRange` gives the range being checked.
  - `markdownProseMap(source)`: where the prose is in Markdown source.
  - `createTextMechanicsToolProvider(host)`: `check_text_mechanics` and, when the text can be edited, `fix_text_mechanics` (one undo step).
  - `@pixerate/conformance`: a new `text-mechanics` domain with 80 typing scenarios, checked ranges and whole-text findings, exported by `textMechanicsContracts()` and checked by a core test.
  - Swift (`PixerateMarkdown`): `TextMechanics` reproduces every scenario over `MarkdownDocument`, with `naturalLanguageTagger` for Apple's NaturalLanguage tagger.

## 0.75.0

### Minor Changes

- ca52899: New brush preset **Antimatter beam**: blasts every half tip, large and overlapping, with few sparks and a short flash, so a stroke burns a continuous line through the paint instead of a row of separate craters.

## 0.74.1

### Patch Changes

- 3205122: The Select stroke tool picks the stroke under the pointer on any visible stroke layer (the active layer first, then top-down) and makes that layer active, instead of refusing when another layer is active.

## 0.74.0

### Minor Changes

- 6c8cb5d: Place an image on a layer of its own to paint over: `placeImage` (and the `place_image` agent tool) decodes a PNG, scales it to fit inside the canvas (`contain`, the default) or to fill it and crop (`cover`), centred, and puts it on a new pixel layer above the active one in one undo step. `resampleImage` scales RGBA on premultiplied colour, averaging when shrinking. Swift matches, with a conformance scenario.

## 0.73.0

### Minor Changes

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

## 0.72.0

### Minor Changes

- c0ecb5a: Particles and relief in the chart's 3-D view, so agents can set them (#806, #807).

  - `ChartView3d` takes `particles` (`{ unit, order }`) and `relief` (`{ amount, scale, octaves, seed }`). `update_chart` `view3d` sets them; later updates merge into them, and `null` turns either off. Values out of range are refused with what fits (`view3d.relief.amount must be a fraction from 0 to 0.25.`); unknown fields are named.
  - `createChart3dScene` / `renderChart3d` draw a chart's own `view3d.particles` and `view3d.relief`, unless the host passes `particles` or `relief` itself.
  - Office files keep the 3-D view and say particles and relief were left out.
  - The chart skill's `update_chart` row and the "decoration is not data" note cover them; the `view3d` conformance scenario sets, merges, refuses and clears them.
  - Swift: `ChartView3d` keeps `particles` and `relief`, normalised and merged the same way, so documents round-trip.

## 0.71.0

### Minor Changes

- 62015f6: Seeded noise and heightfield surfaces for 3-D data pictures (closes #807).

  - `noise2`, `noise3`, `fbm2`, `fbm3` (`/tools`, also `/three`): value and gradient noise in 2-D and 3-D and fractal sums (`octaves`, `lacunarity`, `gain`), seeded, always within [-1, 1]. Integer hashing and plain arithmetic only, so the Swift port gives the same numbers bit for bit (shared fixtures).
  - `heightfield(height, { x0, x1, z0, z1, resolution, base })` (`/tools`): a surface `y = height(x, z)` closed by side walls and a floor into a watertight solid (every edge shared by two triangles, all facing out) with smooth normals; `heightfieldGeometry(field)` (`/three`) makes three.js geometry of it.
  - 3-D charts take `relief: { amount, scale, octaves, seed }`: area tops become heightfields sculpted by fractal noise in proportion to the value, so no thickness changes by more than `amount` (default 4%, at most 25%). `scene.relief` / the renderer's `relief` give the stated bound and the error actually drawn; `setProgress(p)` grows the relief in (frame-pure). Picking and focus work on sculpted areas.
  - The chart skill says when decoration is not data and how to caption it. Demo: Relief on the Charts tab's 3-D view, with the stated and drawn error.
  - Swift: `noise2`, `noise3`, `fbm2`, `fbm3` in PixerateGeometry.

## 0.70.0

### Minor Changes

- 67c1713: Agents' text edits play out the same way in TypeScript and Swift (#878).

  - `planAgentTyping(edit, options)` (`/tools`): the pure planner behind `typeAgentText`. It selects what an edit replaces, types it in ~30 fps frames (60 characters a second, at most 1.5 s), then commits. It knows no editor. `typeAgentText` now takes its timing from it, with no change in behaviour. `agentTypingDuration`, and the defaults as constants.
  - `@pixerate/conformance`: a new `agent-text` domain (`manifest.json`, `typing-plans.json`) with the plans for a set of edits, exported by `agentTextContracts()` and checked by a core test.
  - Swift (`PixerateCore`):
    - `planAgentTyping` reproduces every plan in the contract.
    - `AgentTextDirector` plays an edit on any `AgentTextTarget`: the agent's caret selects the range, the typing shows as previews outside the undo history, the original goes back, and the edit commits as one undo step. Calls run one after another per agent. An edit by the person inside the range (`noteEdit`), an unreported change, or cancelling stops the call and leaves the text as it was.
    - `AgentCaretStore`: carets, selections and changed-text tints for a host to draw, mapped through other people's edits.
    - `PresenceClock`, with `RealPresenceClock` and `InstantPresenceClock`.

### Patch Changes

- 39fce31: Paint editor: pixel layers whose pixels the stroke log can't rebuild stay marked `unlogged` after reopening, whatever saved the document (#720).

  - Saves keep the `unlogged` marks whenever there are any (not only with dual-colour strokes), and add `unloggedComplete: true` when the save keeps the stroke log and the marks are known to be complete. The saved file is the same in either colour scheme.
  - A document opened without that flag (saved before the marks, or without its log) marks each pixel layer with pixels that no logged stroke or event names at once ("Opened from an older document", "Opened without its stroke log"). A layer the log does name is checked the first time the colour scheme needs it: the log as opened is replayed in the background (the frozen scheme replay, every stroke as recorded) and compared with the opened pixels, within 8/255 per premultiplied channel and leaving out paint the replay still has wet. A layer that doesn't match keeps its colours instead of losing its imported or merged pixels in the other scheme.
  - Documents saved by #843 with marks but without the flag are checked the same way for their unmarked layers.
  - `get_color_scheme_view` reports a layer being checked as `replay` `building` with a `reason`, then `ready` or `kept` with why. The check is view state: it is never saved or undone.
  - Swift: the same saving, opening and check (`SchemeReplay(frozen:)`, `openLedger`, `runOpenedCheck`). Conformance: new `color-scheme-older-document` scenario; saved documents in the recorded scenarios gain `unloggedComplete`.

- 4190f16: Paint editor: replays of wet paint keep to the wet clock it was painted at, across pen-up, saves and sessions (#720), so the other colour scheme of a reopened wet painting matches painting it fresh in that scheme.

  - A wet stroke whose pen lifted after the simulation ran on past its last point records the clock its end was applied at (`RecordedStroke.endStep`, saved only then). The colour-scheme replay (live and after a reload), `renderHighRes` and the time-lapse step to it before ending the stroke.
  - Paint that flowed on after the last logged stroke or event is replayed after a reload: saves write the wet clock (`wet.clock`) when it is past the latest clock the saved log records, inline and through the asset store. `renderHighRes` and the time-lapse of the live painting let the paint flow on to the editor's clock too.
  - The wet clock no longer starts again at 0 when a document is reopened (or when the simulation is made again after a resize or a new canvas): it goes on from the saved clock (else the log's latest), so strokes of a later session come after those of an earlier one. Before, the scheme view of a document painted across sessions never got ready (its replay rolled back for ever). The opened log ends with a `dry` of every layer at that clock (the save dried the paint there), which a save of the unchanged document doesn't write.
  - Documents saved before this, painted across sessions (clocks that start again at 0), are put in order when opened: a `dry` at each session break, and the later session's clocks moved to go on from the next multiple of the wet free interval. Documents without these cases keep their pixels and saved files.
  - Swift: the same recording, saving, opening and replays. Conformance: new `color-scheme-wet-clock` scenario.

## 0.69.0

### Minor Changes

- 228e72e: House style for 3-D charts (closes #810). The chart profile (`chart.json`) takes a `three` section, so a brand restyles 3-D pictures the way it restyles flat ones:

  - `materials`: `mark` (bars) and `ribbon` (lines and areas; `transmission` for glass) with roughness, metalness, opacity and transmission; `floor` and `wall` with a `color` too; a `highlight` glow on focused marks.
  - `light`: a `preset` (`studio`, the default; `soft`; `rim`; `flat`) with `intensity` and an optional key `azimuth` / `elevation`.
  - `shadow` (`enabled`, `softness`), `ambientOcclusion` (contact darkening under bars) and `background`.
  - `version: 1`. A profile without the section, or with an empty one, draws exactly as before; a section from a newer version is refused with a message. Colours take `$token` references like the rest of the profile.
  - `resolveChart3dStyle`, `DEFAULT_CHART_3D_STYLE`, `CHART_3D_LIGHT_PRESETS`, `CHART_3D_STYLE_SCHEMA` (`/chart`); `Chart3dOptions.style` for `createChart3dScene` and `renderChart3d`, which expose the resolved `style` and `background`.
  - Checks: `three-contrast` (label text against the 3-D background and floor, palette against the floor and wall; only charts with a 3-D view), and `checkChart3dLabelContrast(labels, sample)` (`/three`) for the rendered picture.
  - The style-authoring skill has a 3-D recipe. Demo: two house styles (Matte paper, Glass night) on the Charts tab's 3-D view.
  - Swift: the chart profile reads the `three` section and runs `three-contrast` the same way; the chart style scenarios are re-recorded with the new check in their messages.

## 0.68.0

### Minor Changes

- c5be0fa: Paint documents saved with an asset store keep their stroke data in the store. `toJSONExternal(store)` now writes the stroke log, the wet and paint events, and each stroke layer's strokes as content-addressed JSON runs (`{ chunks: [id] }`, blobs of type `application/json` with `width` / `height` 0, ids `json-<hash>-<length>`), cut so a save after one more stroke stores one new run. The document stays a few kilobytes however many strokes it holds (100 long pen strokes: 2.6 MB inline, 3 KB external). `loadJSONAsync` reads them back, reports a run it can't read as a load problem, and remembers the runs it read, so the next save to the same store uploads only what changed. The inline `toJSON` format is unchanged, and external documents with inline strokes still load.

  New `strokes: 'replay'` option for `toJSON`, `toJSONExternal` and `createPaintEditorDocument`: it saves the stroke log only when the colour-scheme replay needs it (light / dark paint on a pixel layer), with strokes kept on stroke layers written as references (`{ liveStroke, layerId }`) instead of copies. `strokes: true` / `false` are unchanged. Swift: the same stroke data runs and ids in `toJSONExternal` / `loadJSONAsync`, and `StrokeLogOption` (`toJSON(strokeLog:)`, `toJSONExternal(_:strokeLog:)`, `createPaintEditorDocument(strokeLog:)`).

## 0.67.0

### Minor Changes

- d7f544c: Data-visual motion and interaction (closes #812).

  - **Draw-on in pieces** (`/animation`): `drawPieces(pieces, { total, at, span, ease })` plans one visual line drawn as several paths (a thin lead-in then a thick span, a strand's back and front runs). Each piece is `{ from, to }` along a shared length; `drawAt(p)` gives every piece's visible length, `stroke-dasharray` and whether it shows, so the pieces draw on as one continuous stroke. Frame-pure: `p = 1` is exactly the line at rest. Any animation easing (springs stay inside the line) or a function. `windows` says where each piece starts and ends in the progress, and `drawPiecesToFlair` turns the plan into Flair draw-ons.
  - **Linked focus** (`/tools`): `createLinkFocus({ marks, links, order, labels, dim })` is a headless model. Each mark has keys (`[item]`, `[tag]`, `[item, tag]`); focusing a key lights the marks whose keys are all the key or linked to it (many-to-many), and dims the rest. Arrow keys walk the keys like a chart, Home / End jump, Escape clears, and `describe()` gives a screen-reader sentence. `linkFocusLit` is the pure version.
  - React `useLinkFocus` and Svelte `linkFocusOf`: hover, focus-within and Escape bindings with per-mark opacity and a live description.
  - Page kit 1.1.0: `drawPieces`, `linkFocus` and `linkFocusLit` in `window.pixerateKit`, with guide rows.
  - Swift: `DrawPieces`, `drawPiecesToFlair`, `LinkFocusModel` and `linkFocusLit` in PixerateCore, checked against fixtures recorded from the TypeScript.
  - Demo: a Linked focus view on the Page kit tab (projects and skills, hover and arrow keys, draw-on).

## 0.66.2

### Patch Changes

- be1ee7f: Tool argument validation (`validateJsonSchema`) no longer treats `Object.prototype` names such as `toString` or `constructor` as declared properties or present required ones: with `additionalProperties: false` they are reported as unknown properties (#766).

## 0.66.1

### Patch Changes

- 9aaa243: The chart's fallback XML parser leaves unknown entities such as `&toString;` and character references past U+10FFFF or to a surrogate as text, instead of decoding `Object.prototype` members or throwing `RangeError: Invalid code point` out of `extractOfficeCharts` (#767).

## 0.66.0

### Minor Changes

- 3d4f019: Geometry and typography for data visuals (closes #811, closes #813).

  - **Connectors** (`/tools`): `elbow(from, to, { level, radius, axis })` draws one rounded orthogonal connector with a chosen turn level; `fanElbows(root, targets, { gap, step, radius, lead, axis })` draws nested elbows from one root to a row of targets that never cross (the outermost turns nearest the root, step and radius shrink to fit); `roundedPolyline` rounds right-angle corners of any polyline. Each returns its pieces, `M`/`L`/`A` path data that pathops reads, and an exact length.
  - **Helices** (`/tools`): `helix([from, to], { amplitude, turns, phase, envelope })` winds a strand around an axis with its depth (envelopes `pinch`, `start`, `end` or a function); `splitByDepth(points, depth)` cuts it into front and back runs exactly where it crosses the axis plane, each with its range along the strand, for over/under braids and ropes.
  - **Fitting text** (`/typography`): `fitText(words, width, { measure, min, max, step, tracking })` finds the largest whole- or half-pixel size at which every word fits a column, tightening tracking at `min` down to a floor when asked, and names the word that set the limit; `staggerRows` says when a row needs two staggered rows; `estimatedMeasure(category)` estimates widths without a renderer. The caller measures text, so the steps are pure. New agent tool `fit_text_to_width` in the typography tools.
  - Swift: `elbow`, `fanElbows`, `roundedPolyline`, `helix`, `splitByDepth`, `fitText`, `staggerRows` and a CoreText `coreTextMeasure` in PixerateGeometry, checked against fixtures recorded from the TypeScript.

## 0.65.5

### Patch Changes

- 518f091: Opening a paint or image editor document with a malformed annotation layer no longer refuses the whole document with a bare `TypeError` (#848). The annotation migration checks every field it reads (a pen's `points`, a text's `text`, geometry, `strokeWidth`, `opacity`, `rotation`, `fontSize`, `fontFamily`, `fontWeight`), reports `Layer "X": the annotation could not be read (points must be an array of { x, y } points.)` and leaves only that layer out. Wrong types that used to load as `NaN` geometry are reported the same way, and an arrow without `strokeWidth` gets the 12 px arrowhead of a 1 px canvas line instead of `NaN`. The Swift paint editor reports the same problems, and the `document-load-vector-layers` scenario covers them.

## 0.65.4

### Patch Changes

- 9209cc8: The image editor's `parseCssColor` no longer reads `Object.prototype` names such as `constructor` and `__proto__` as colours; shape and type layers using them are refused with a colour problem (#849).

## 0.65.3

### Patch Changes

- f1b7882: Vector masks stored as SVG path data now save → reopen → save unchanged: anchor lists keep their anchor `type` (`corner`, `smooth`, `symmetric`), and the closing anchor merged from SVG path data writes `in` before `out`, like every other anchor. The Swift paint editor reads and writes them the same way, and `document-load-vector-layers` now reloads its SVG-path masks.

## 0.65.2

### Patch Changes

- 992264e: Strokes on a pixel layer offset more than about 8.4 million px from the canvas no longer alias onto another tile of that layer (#852). Paint code that keys tiles straight from pixel coordinates now stops at the surface tile range, as `tilesInRect` does: reads past it see the default and writes drop the pixel. That covers brush coverage, the paint exchange used by the mixer, blender, smudge and sponge, clone and heal sources, culture growth, thick paint, antimatter, the scraper, procedural fills, backlight, the viewport's mip lookups and mesh warps. The wet engine already worked in canvas space. New exports: `tileKeyIn(tx, ty)`, which returns `tileKey` for a tile in range and otherwise `NO_TILE_KEY` (−1, a key no tile has). The Swift paint editor matches.

## 0.65.1

### Patch Changes

- f417bf9: Paint documents no longer alias tiles far off the canvas (#852). Surfaces hold −8388608..8388607 px on each axis (the range a tile key round-trips): `tilesInRect` stops at it, so reads past it see the default, writes drop pixels past it and no loop runs for ever past 2^53 px. A saved channel (light, fluorescent, thermochromic, ferrofluid, thick paint), culture occupancy, layer asset or deep samples that reach past it are refused with a load problem ("it lies outside the surface range, …") instead of being saved at another tile or as a blank PNG. New exports: `MIN_TILE`, `MAX_TILE`, `MIN_SURFACE_PIXEL`, `MAX_SURFACE_PIXEL`, `SURFACE_RANGE_MESSAGE`, `tileInRange`, `checkSurfaceRange` and `surfaceFromSavedPixels`. The Swift paint editor matches, and the `document-load-edge-cases` scenario records the refusals and channels on the range's first and last tiles.

## 0.65.0

### Minor Changes

- 55882c8: Swift paint editor: light / dark (dual-colour) paint follows the viewer's colour scheme, as in the TS core (#718, #720).

  - Strokes record a light / dark pair: `PaintStrokeInit.dualColor`, `setColor(dual:)`, the `set_color` tool's `dualColor`, a brush's light / dark default, and `updateStroke(dualColor:)`. A plain colour drops the pair.
  - Stroke layers keep each pair's light side in the document and show the `setColorScheme` side in the view (display, image and PSD exports, the stroke being drawn); the document, history and saved file don't change with the scheme.
  - Pixel layers, wet paint included, show the scheme's side through a replay of the stroke log into a view-only editor (`SchemeReplay`): built in the background by the host's clock (`runSchemeReplay`; `PaintEditorModel.runSchemeReplayClock` in the editor view), kept current from new strokes and events, a live stroke followed point by point, undo and redo rolled back to checkpoints. Layers holding pixels the log doesn't have are marked (`PaintDocumentState.unlogged`, saved as the `unlogged` extension with documents that hold dual-colour strokes) and keep their colours.
  - `colorSchemeView()`, `colorSchemeViewReady()` and the `get_color_scheme_view` agent tool (with `wait`); the layers panel marks kept (◐) and updating (⟳) layers; `PaintEditorView` follows the system appearance (`followsColorScheme`), and the Swift demo has a scheme switch.
  - A paint colour that came from a light / dark brush default now follows `setColorScheme` even when the colour is locked, as in the TS core.
  - `replayItem`, `advanceReplayClock` and `replayStrokeInit` are split out of `replayPainting`; a wet stroke's points applied at one clock are pushed together, as in TS.
  - Conformance: the `color-scheme-replay` scenario's Swift skip is removed; all 69 paint scenarios pass in Swift.

## 0.64.0

### Minor Changes

- 2912c39: The Swift editors can save, list and open documents and clean up their stored images, as the TS core does (follow-up to #742). `PixerateCore` adds named documents (`createEditorDocumentStore`, `SavedEditorDocument`), asset garbage collection (`collectEditorAssetGarbage`, `tryCollectEditorAssetGarbage`, `collectRetiredEditorAssets`, `withEditorAssets`, with write leases so a save in flight keeps its assets), and the store tools of `createDocumentToolProvider`: `save_<kind>_document`, `list_saved_<kind>_documents`, `open_saved_<kind>_document` and, for documents with assets on storage that lists its keys, `find_unreferenced_<kind>_assets` / `delete_unreferenced_<kind>_assets`, with the TS results and messages. `EditorStorage` gains `kind`, `remove` and key listing (`listsKeys`, `keys(_:)`); `MemoryEditorStorage` keeps insertion order like the TS memory storage, and `DirectoryEditorStorage` stores one file per key in a folder.

  Paint registers them with the host's store: `createPaintDocumentToolProvider(_:store:)` and `PaintEditorModel(documentStore:)`, which the Swift demo passes a folder in Application Support, as the TS demo's paint tab passes its IndexedDB store.

  The paint contract now lists the store tools (its conformance host has a memory document store with a fixed clock), and the new `document-store` paint scenario calls every one of them.

## 0.63.0

### Minor Changes

- 2b1bb28: Swift paint documents read the image editor's vector parts as the TS core does (#742). Vector masks on pixel layers and groups are read through a port of `readShapeComponents` (live rectangles, ellipses, polygons, stars and lines, anchor lists with handles and live corners, SVG path data, hybrid edges), kept on `RasterLayer.vectorMask` and saved back; a damaged one is left out with the TS core's message. Shape and type layers are checked with the image editor's validation (components, live shapes, paints, gradients, patterns, strokes, text and paragraph styles, PSD blocks, stored pixels) and report its problem before the paint editor leaves them out, and annotation layers are reported as the shape, type or annotation layers the image editor migrates them to. `PixerateRaster` adds `JS.tan` (V8's `Math.tan`, bit-exact), and `PixeratePaint` now depends on `PixerateGeometry`.

  The new `document-load-vector-layers` paint scenario checks all of it.

### Patch Changes

- 2b1bb28: Swift paint documents now open the last three edge cases the way the TS core does (#742). Saved channels far off the canvas are no longer refused: their tiles get the keys TS gives them, including keys that round past 2^53 (`jsTileKey`; `tileKey` switches to it outside ±2^30 tiles). Deep 16- and 32-bit samples with a fractional, text, boolean or array `width` or `height` are written where JavaScript arithmetic puts them (`writeDeepRegionUnchecked`), and an array `deep` is reported as TS reports it. A saved wet event with a non-integer `at` (`1.5`, `"0.25"`, `true`) replays at that value among the strokes instead of at 0 (`WetEvent.replayAt`).

  The new `document-load-edge-cases` paint scenario checks all three.

## 0.62.0

### Minor Changes

- 06ed24f: Swift paint documents read the image editor's vector parts as the TS core does (#742). Vector masks on pixel layers and groups are read through a port of `readShapeComponents` (live rectangles, ellipses, polygons, stars and lines, anchor lists with handles and live corners, SVG path data, hybrid edges), kept on `RasterLayer.vectorMask` and saved back; a damaged one is left out with the TS core's message. Shape and type layers are checked with the image editor's validation (components, live shapes, paints, gradients, patterns, strokes, text and paragraph styles, PSD blocks, stored pixels) and report its problem before the paint editor leaves them out, and annotation layers are reported as the shape, type or annotation layers the image editor migrates them to. `PixerateRaster` adds `JS.tan` (V8's `Math.tan`, bit-exact), and `PixeratePaint` now depends on `PixerateGeometry`.

  The new `document-load-vector-layers` paint scenario checks all of it.

## 0.61.0

### Minor Changes

- dcfa8fc: Swift paint documents with external assets and their agent tools (#742). `PixeratePaint` adds external asset stores (`PaintAssetStore`, `PaintEditorController.toJSONExternal` and `loadJSONAsync`, with the TS core's asset ids, references and problems), `createPaintEditorDocument` (the `pixerate.editor-document` contract of kind `paint`: images as content-addressed asset references, revisions from the controller's new `documentRevision`, opening clears the history, read-only mid-stroke), `editorDocument(assets:name:)` / `openEditorDocument(_:assets:)` so an envelope reopens in Swift, and `createPaintDocumentToolProvider` with `get_paint_document` / `load_paint_document` (also registered by `PaintEditorModel`). `PixerateCore` adds `EditorAssetRegistry`, `externalizeAssets`, `internalizeAssets`, `collectAssetRefs`, `persistEditorAssets` / `preloadEditorAssets` over an `EditorStorage` (`MemoryEditorStorage`), `EditorDocumentSpec` `subscribe` and `assets`, `EditorDocument.destroy()`, and `createDocumentToolProvider` (`get_<kind>_document`, `load_<kind>_document`, `undo_<kind>`, `redo_<kind>`; `EditorDocumentHistory` now reports `documentHistoryState()`).

  The paint contracts list the `paint-document` provider (`get_paint_document`, `load_paint_document`), `createPaintConformanceHost` registers it, and the new `document-tools` paint scenario calls both tools.

## 0.60.0

### Minor Changes

- 08b16f2: The Swift paint editor's Effects and Layer styles panels are easier to read. Effect controls are labelled like the web panels ("Scale", not "UScale": `humanizeParameterId` and `effectControlLabel` are new in `PixeratePaint`), choices show readable names, and pickers keep their label on iPadOS. Effect paint has one "Follows" choice (canvas, stroke, path) in place of two switches, shows the effect's name, and no longer wraps its repeat menu. Layer styles show the "Show styles" switch only once a layer has styles. Both panels take `showsHeading: false` for hosts that title the panel themselves.

## 0.59.1

### Patch Changes

- cda37b9: Specialty paints cost far less per frame in the Swift paint editor, with the same pixels as before.

  - **Light paint** (glow-wash, foxfire): a lit layer's glow tiles and spill are kept between frames (`LightCache`, as `light.ts` has), and the spill is blurred on every core. A 2048 × 1536 canvas with one long glow-wash stroke went from 116 ms to 20 ms a frame; foxfire growth from 52 ms to 3 ms.
  - **Live patterns** (turing-wash, coral-ink): the Gray-Scott step runs on every core, swaps its fields instead of copying them, and reads which cells are wet a tile at a time (`WetTileMask`; `LivePatternField.step` takes `wetTile` and `threads`, and `steppedTiles` lists the tiles it advanced). Only those tiles are shaded again. turing-wash went from 37 ms to 9 ms a frame, coral-ink from 32 ms to 8 ms.
  - **Pattern relief and thick paint**: relief is written only into tiles whose pattern or height changed, and stale thick-paint tiles are lit on every core.
  - `readRegion` and `writeRegion` copy whole rows.
  - `SpecialtyPaintBenchTests` measures a frame of each specialty brush (`SPECIALTY_BENCH=1 swift test -c release -Xswiftc -enable-testing --filter SpecialtyPaintBenchTests`).

## 0.59.0

### Minor Changes

- 64dd989: Add `PixerateVectorUI`, the vector editor's SwiftUI views for macOS 14 and iOS 17 (#625): `VectorEditorView` with a CoreGraphics canvas (`VectorCanvasView`, `VectorSceneDrawer`) that takes mouse, trackpad, Apple Pencil, touch and keyboard input (`VectorCanvasGesture`: select, move, resize, marquee, Direct Selection, the shape and Frame tools, Pen, Pencil, Scissors, Knife, Eraser, Shape Builder, Paint Bucket, Blend, Type and the distortion brush, each drag one undo step), a toolbar, layers and appearance panels rendered from the generated vector UI tables (`VectorUITables`, `VectorContracts.uiTables()`), `CoreTextVectorShaper` for real fonts, and `VectorEditorModel`, which owns the `ToolRegistry` so agents and the user edit the same document (servable over the MCP bridge). `PixerateVector` gains `vectorLayerRows` (the layers panel's rows). The Swift demo has a Vector tab with an agent panel.

## 0.58.0

### Minor Changes

- 1fd7b26: The Swift paint editor reads the house style: `check_paint_style`, `fix_paint_style` and `check_brush_style` (part of #791).

  - The paint contracts list the `paint-style` and `brush-style` providers, and the paint conformance host takes `setup.style` (`paint-editor.json`), `setup.brushStyle` (`brushes.json`), `setup.brand` (`brand.json`) and `setup.readOnly` (`PaintStyleSetup`), with eight new scenarios (`style-paint-checks`, `style-paint-fix`, `style-paint-brand`, `style-paint-skips`, `style-paint-invalid`, `style-paint-readonly`, `style-paint-none`, `style-brush-checks`).
  - `PixeratePaint` ports `paint-editor/style.ts` and `brushes/style.ts`: the `paper`, `brushes` and `max-layers` checks and the paint surface (the current colour, swatches, one colour per stroke), the `brushes`, `media` and `source-licences` checks and the surface of brush colours, profiles derived from the brand's palette, and `PaintHouseStyles`, which reports every file a skill leaves out in both domains, as `createStyleResolver` does.
  - `loadStyleProfile` in `PixerateCore` drops a string `$schema` before validating, as the TS loader does.

- 1fd7b26: The Swift vector editor reads the house style (part of #791): `createVectorStyleToolProvider` in `PixerateVector` gives `check_vector_style` and `fix_vector_style` on a style skill's `vector.json` and `brand.json`, with the stroke-widths and corner-radii checks, the shared palette-only, min-contrast, distinguishable and fonts-allowed checks on the vector style surface, the profile derived from the brand, and a fix that snaps stroke widths and corner radii as one undo step and keeps the selection. The vector conformance host registers the house-style tools and takes `style`, `brand` and `background` in its setup, with six new scenarios.

## 0.57.0

### Minor Changes

- ade8ec3: Swift charts read the house style's `brand.json` (part of #791).

  - `ChartStyleResolver(skill:layer:chartJson:brandJson:)` validates `brand.json` as `createStyleResolver` does (its schema, and its `checks` list against the shared checks), derives the chart profile from it (`chartStyleFromBrand`: palette, theme colours and a font stack), merges the skill's own `chart.json` over that, and runs the brand's checks after the profile's own. A brand that fails validation is left out with the same issue message as in the TS core.
  - `fonts-allowed` is a chart check in Swift too: the chart surface has no fonts, so it runs with no findings once a font is named and is skipped with the reason otherwise.
  - `PixerateCore` gains the brand helpers (`BRAND_COLOR_ROLES`, `brandColor`, `brandColors`, `brandPalette`, `brandFonts`, `BRAND_PROFILE_SCHEMA`, `SHARED_STYLE_CHECK_OPTIONS`) for the other domains to share.
  - The chart conformance host takes `setup.brand`, with two new scenarios: `style-brand` and `style-brand-invalid`.

## 0.56.0

### Minor Changes

- 9c1ed71: Office export of 3-D charts (#795): a chart with a 3-D view is written as Office's `bar3DChart`, `line3DChart` (with its hidden series axis) or `area3DChart`, with `c:view3D` (`rotX`, `rotY`, `depthPercent` in whole numbers), so it opens in 3-D in Office and reads back with its view. Office draws one 3-D group on one value axis, so a chart that mixes series types or uses the secondary axis is still saved flat, and the writer says why. Swift writes the same XML.

## 0.55.0

### Minor Changes

- a23396a: An isometric perspective grid for the vector editor (closes #799).

  - `VectorPerspective.isometric: { angle }` (1–89°, 30 is true isometric) with no vanishing points: planes floor, left and right, mapped in parallel (affine maps), so art keeps its size anywhere on a plane and grid lines never clip at a horizon. Drawing on a plane, laying art onto it and the grid lines work as for the other grids.
  - `vector.setPerspective` takes `isometric` (vanishing points are no longer required), and refuses vanishing points with it; `vectorIsometricPerspectivePreset(width, height, angle?)` starts one for a page.
  - React and Svelte `VectorPerspectivePanel` have an Iso preset next to 1-pt, 2-pt and 3-pt.
  - Swift: the same grid, sanitizing, plane maps and preset, with the isometric scenario extended.

## 0.54.0

### Minor Changes

- d278a50: Charts: a 3-D view (part of #795).

  - `ChartSpec.view3d?: { azimuth, elevation, depth }` (Office's `view3D`: turn 0–360°, eye height 0–90°, depth as a multiple of the bar width 0.2–20; defaults 20, 15 and 1 in `CHART_VIEW3D_DEFAULTS`). Absent means a flat chart, so existing documents are unchanged. `update_chart` (and `ChartController.update`) sets it, merges a partial view into the current one, and clears it with `null`; out-of-range values are refused with what is allowed.
  - Office 3-D bar, line and area charts now import with their view (`rotY`, `rotX`, `depthPercent`) instead of being noted as drawn flat; a view from below the floor is drawn from floor level and noted. 3-D pie and surface charts are still drawn flat. Writing a chart with a 3-D view to Office XML saves it flat and says so.
  - Swift: the same field, normalisation, update and Office import, with a new `view3d` conformance scenario and 3-D Office vectors.

## 0.53.0

### Minor Changes

- 6055c5e: Isometric (2.5D) projection for the vector and diagram editors (part of #799).

  - `isoProjector({ angle, scale, origin })` (`@pixerate/editor/tools`) maps grid points (i, j, k) to the page and gives a box's visible faces (top, right, left; a flat tile has only its top) with path data, its corners, its six-sided outline (an obstacle for label placement) and grid lines on whole multiples of a step, so a partial block lines up with whole ones. `isoOrder` sorts boxes back to front (wholly behind along an axis first, then farther, then input order; a cycle is broken at the farthest box), and `isoFaceColors` / `isoShade` shade one fill for the faces.
  - Vector: `vector.addIsoBoxes` (`VectorEditorController.addIsoBoxes`) adds editable blocks, each a group of face paths with optional grid lines, all in one group drawn back to front and centred on the artboard by default, as one undo step. Ported to the Swift vector editor with a conformance scenario.
  - Diagrams: `mermaidToSvg(doc, { projection: 'isometric' })` and `render_diagram` `projection: "isometric"` draw a laid-out diagram as blocks standing on their groups' floor tiles, with edges along the floor.

## 0.52.0

### Minor Changes

- edfaf6f: Label placement around obstacles (#792).

  - `placeLabels(labels, options)` (`@pixerate/editor/tools`): places labels near their anchors, clear of obstacles (boxes, points, segments, polygons; `labelHull` for convex hulls), of each other and of other labels' anchors. Each label tries its preferred sides (`prefer`, the corners and `center` too), stepping outwards from `distance` to `reach` and inside `bounds`, one line first and then its `wrapped` size. The most constrained labels go first, a clashing spot is used only when no clear one exists, and clashing labels go first in up to `passes` more rounds. Optional leader lines; the same input always gives the same result. Pure geometry: callers pass sizes.
  - Chart callouts are placed together with it, clear of the bars, points and each other, instead of being nudged one at a time (in TypeScript and Swift, which match exactly).
  - Diagram SVG export (`mermaidToSvg`): an edge label sits on its edge, or beside it when a node or another label is there.
  - Vector: `vector.placeCallouts` moves label nodes clear of the other art and each other and draws leader lines, as one undo step (`VectorEditorController.placeCallouts`); ported to the Swift vector editor with a conformance scenario.

## 0.51.0

### Minor Changes

- dfd74a5: House style in the editors (#776).

  - `styleSwatches(style)` lists the colours (profile palette, brand palette, brand roles) and fonts a house style offers, in picker order; `get_style` returns them as `swatches`, so agents pick from the same set as people.
  - `StyleDomain.defaults` and `styleDefaults(domain, style)` give new work its starting patch; charts use `chartStylePatch`. New agent tool `apply_chart_style` applies it as one undo step (refused on a read-only chart, `readOnly` option).
  - `STYLE_AGENT_INSTRUCTIONS`: domain-neutral prompt text for hosts while a house style is active.
  - React and Svelte: `useStyleSwatches(styles, domain, scope?)`, and `ChartEditor` / `ChartInspector` take `swatches` shown beside each series colour.
  - Swift: `apply_chart_style` in `createChartStyleToolProvider` (hidden on a read-only chart, `ChartStyleToolProviderOptions.readOnly`), with the `style-apply` scenario.

## 0.50.3

### Patch Changes

- 27412b9: House style: a style profile that is itself a `$token` reference (`chart.json` set to `{ "$token": "…" }`) no longer crashes `createStyleResolver`. The profile is left out with an issue saying why, and `get_style` / `check_chart_style` keep working (#768).

## 0.50.2

### Patch Changes

- 979e41f: House style: a style profile that is itself a `$token` reference (`chart.json` set to `{ "$token": "…" }`) no longer crashes `createStyleResolver`. The profile is left out with an issue saying why, and `get_style` / `check_chart_style` keep working (#768).

## 0.50.1

### Patch Changes

- 6be3243: Large sticker brushes spread out, and thick paint that also paints light works in Swift.

  - **Stickers at large sizes.** Past `STICKER_REACH` (64 px) a sticker brush's spacing now eases from its density toward `STICKER_LARGE_SPACING` (0.9 diameters) by `STICKER_SPREAD_SIZE` (256 px), so big stickers lie side by side along the path instead of piling onto one another. Scatter still stops at the reach, so they keep tracing the stroke. `stickerSpacing(density, size)` gives the spacing.
  - **Swift: thick paint with light.** A stroke whose light twin paints with an engine other than dab, particle, bristle and the exchange engines (the glow gel, or any impasto brush on a layer that already holds light) now lays plain dabs as in `stroke.ts`, instead of failing with "…which the Swift paint editor does not paint with yet".

- 763779b: Live biopaint growth is lighter on the main thread. Each growth frame now redraws only the tiles its new threads and digested paint touched, instead of the whole colony, and it no longer rescans each colony's occupancy for bounds it doesn't use. `runCultureClock(frameInterval:)` lets a host grow at a lower frame rate; growth speed stays the same.
- 5978a5c: The Metal-vs-CPU pixel expression tests no longer fail on a cold iOS simulator. They compare pixels, so they now allow the GPU compile up to 120 s instead of the 2 s production budget. Metal's first compile on a fresh CI simulator could take longer than that. Renderer behaviour is unchanged.

## 0.50.0

### Minor Changes

- 0508c20: Effect paint keeps translucent effects translucent, and stroke strips can keep their proportions.

  - **Effect alpha is a ceiling.** A dab used to multiply its coverage by the effect's alpha, and overlapping dabs then built a 20%-alpha glow up to solid colour. `sampleEffectField` now hands the alpha to `CoverageBuffer.accumulate` as a per-pixel ceiling (`limits`), so a stroke ends at the effect's own alpha however densely its dabs overlap.
  - **`map.width` for stroke strips.** A stroke-mapped effect strip was rendered `map.length` px wide, so its 256 rows squeezed across the tip with an aspect that was right only for a 256 px brush. The optional `width` (16..4096) sets the strip's rendered width apart from `length`, the stroke px per repeat: a host keeps the effect's proportions by setting `length` to `width × tip / EFFECT_STRIP_HEIGHT`.

- d83f2c3: Write and save authored effects in the Swift paint editor, and let agents look at them (#752).

  - Swift: `EffectAuthoringEditor`, a SwiftUI effect authoring editor matching React's and Svelte's `<EffectAuthoringEditor>` (toolbar with play, undo, redo and save preset; a preview drawn by `PixelMetalRenderer` for `pixel` sources when Metal is available, else on the CPU; the source with line numbers and issue markers; parameters with a keyframe toggle per control; a timeline), on `EffectAuthoringModel`, which follows the session an agent may also be changing. macOS 14 and iOS 17.
  - Swift: with the `author` policy, the paint editor's Effects tab offers New effect (from the `pixel.*` templates) and Edit on each authored effect, opening the editor in a sheet with Save to painting (`saveAuthoredEffect`). Hidden for `replay` and `off`.
  - Core and Swift: the paint editor's authoring tools now include `effect_authoring_view`, a PNG of the open effect at the playhead (or at `time`), in the painting's aspect with its longest side at most 256 px (`paintAuthoringViewSize`, `captureAuthoringPreview` in Swift). The `effect-authoring` conformance scenario covers it.
  - Swift: `effectAuthoringViewHandler`, `EffectAuthoringToolHost.capture`, and `effectSamplePicture` / `effectSampleInputs` (sample pictures for filter and transition previews), as in the TS core.

## 0.49.0

### Minor Changes

- 43300da: Pixel expressions can read an input picture with `sample(p)` (#754), so an effect written at run time can be a filter. `p` is a vec2 in uv (pixel centres, y down, as `uv`); the result is the `source` input as a straight-alpha vec4, bilinear with colour weighted by alpha and clamped to the edge, and transparent when there is no input. It counts 4 steps in the per-pixel cap, and the checker refuses a non-vec2 argument or the wrong number of arguments. A program that calls `sample` describes itself with `uses: ['filter']` and an image input `source` (and keeps no paint hint); any other stays a generator. In the paint editor an authored filter runs on a layer's dried paint with `apply_effect`, and the trial render times it on a picture. New exports: `pixelSample`, `pixelProgramSamples`, `PIXEL_SOURCE_INPUT`, and an optional `source` argument to `PixelEvaluator.render`. The Swift evaluator matches the TS one exactly, and the generated Metal kernel takes the source as `buffer(2)` with its size after the controls (`PixelMSLSource.sourceSizeOffset`).

## 0.48.0

### Minor Changes

- 434fb80: Swift chart port gaps (#719). `PixerateCore.readZip` is now a line-by-line port of `import/zip.ts`: the TS error messages, the size limit counted on the bytes actually read (a deck with a large video and one chart opens), the first of two same-named entries wins, directory names get the unsafe-path check, `unsafePaths` is `.error` / `.skip`, encrypted entries fail only when read, and ZIP64 entries without an extra field keep their 32-bit sizes. `ZipEntry` is a struct with the TS fields, and `ZipArchive` has `get`, `read(entry)` and `extractedSize`. The brush pack reader moved to `PixeratePaint` as `readBrushZip` (`BrushZipEntry`, `BrushZipError`), matching `brushes/import/zip.ts`. House-style `chart.json` profiles are validated against the chart profile schema and each check's options schema, so a bad profile is left out with the TS issue message (`ChartStyleResolver(skill:layer:chartJson:)`). Smaller fixes: code-unit string handling in the Mermaid, Sankey and treemap readers and the Office reader; NFC and NFD names kept apart (`JSKey`); `NaN` and `Infinity` written as JS writes them in SVG, OOXML and messages (`JSONValue.jsString`); `chartRasterSize` no longer traps on non-finite sizes; XML character references past U+10FFFF and `&toString;` behave as in the TS fallback parser; bar race playback keeps the end it started with; setup and tool base64 accepted as `atob` accepts it; and the PNG and SwiftUI chart renderers apply a mark's opacity to fill and stroke as one group and read `#rrggbbaa` alpha. `@pixerate/editor` exports `chartFallbackDomParser`, the XML parser its chart contracts use without a `DOMParser`; new chart conformance scenarios cover invalid style profiles and base64 setup files.

## 0.47.0

### Minor Changes

- 0b737c4: Swift `PaintEditorController.loadJSON` reads more of a paint document the way the TypeScript core does (#742): dual-colour stroke sides in any CSS colour (named, `rgb()`, `hsl()`, `oklab()`, `oklch()`, `color()`, normalised to hex by the new `parseCssColor` / `normalizeCssColor` / `normalizeCssDualColor` in `PixerateRaster`); saved wet and paint events kept verbatim; culture tips whose fields are not numbers kept as NaN; saved channel rects (light, fluorescence, thermochromic, thick paint, ferrofluid) read unchecked; deep 16- and 32-bit pixels and masks decoded and saved again; pixel-layer effect generators kept (`RasterLayer.generator`); and image editor smart objects, unknown adjustment kinds and annotation layers without an annotation reported with the image editor's messages. Conformance values are compared as JSON (`JSONValue.asJSON`).

## 0.46.0

### Minor Changes

- e9a5463: Stroke layers take erasers and light paint (#720, part 1). An eraser stroke is recorded with the layer's other strokes and redrawn with them, so editing, moving or removing the strokes under it (or the eraser itself) redraws exactly, and a partly erased dual-colour pen or highlighter stroke follows the colour scheme with only what is left. Light (the highlighter's glow, neon and other `light.amount` brushes) is redrawn with the strokes through each stroke's grey light twin, so it moves, dims and disappears with them; a stroke layer's spill takes the colours the scheme shows. Region redraws are no longer clipped to the canvas, so paint and light a stroke laid past the canvas edge go when the stroke does. Wet paint is still refused on stroke layers. `evolutionStrokeRefusal` refuses breeding eraser strokes (the evolution panels use it). The Swift paint editor does the same.

## 0.45.0

### Minor Changes

- dc0ba39: Specialty brushes are separated from standard media, with guided setup (#729).

  - `@pixerate/editor/brushes`: `BRUSH_SPECIALTIES`, `brushSpecialties` and `isSpecialtyBrush` name the specialty paint a brush lays (ferrofluid, UV-fluorescent and thermochromic ink, thin-film iridescence, ghost, mutation and live patterns). `brushLibraryGroups` files those brushes in a `specialty` group by kind (their `medium` is unchanged). `brushEditorSections` keeps the Light section to glowing light paint (its secondary controls only once the brush lays light), takes live patterns out of Behaviour, and adds an opt-in `specialty` section: a toggle per kind the host paints (`fluorescence.enabled`, `thermochromic.enabled`, `iridescence`, `ferro.enabled`, `ghost.enabled`, `mutation.enabled`, the `livePatterns.pattern` choice with `none`), its settings once it is on, and a `hint` saying how to use it. `setBrushEditorValue` handles those paths.
  - `@pixerate/editor/paint-editor`: `brushSpecialtyGuides(state)` gives, per specialty of the active brush, how to use it, whether the canvas is ready (UV blacklight, heat against the ink's threshold, magnets, view tilt, a mutation agent, wet time) and quick actions, each naming the agent tool and arguments that do it; `runBrushSpecialtyAction`, `paintBrushSpecialties`, `specialtyInPlay` and `warmCanvasHeat` go with it. New agent tool `get_specialty_guides`. Agent playback opens the new Specialty panel for the UV, heat, magnet and view tilt tools. The paint `ui.json` contract lists `specialties`.
  - React and Svelte: `SpecialtyGuideCard` at the top of `BrushPanel` (with `onOpenSpecialtyPanel` / `onopenspecialtypanel`), a new `SpecialtyPanel` and a Specialty tab in `PaintEditor` (marked while specialty paint is in play) holding the UV blacklight and heat, magnets (`FerroPanel`) and the view tilt, which leave `PaperPanel`. `BrushEditor` shows control hints; `BrushLibraryBrowser` lists specialty brushes by kind.
  - Swift: `get_specialty_guides`, `brushSpecialtyGuides`, `runBrushSpecialtyAction`, `PaintSpecialtyGuideCard` in `PaintBrushPanel`, `PaintSpecialtyPanel` as a Specialty tab, `PaintViewTiltPanel`, and a Specialty group in the brush picker.

## 0.44.0

### Minor Changes

- 2b21111: Paint families, a palette knife tool, and sticker brushes that trace the path at large sizes.

  - **Paint families.** Brushes gain a second facet beside their medium `category`: `family`, what the paint does (`dry`, `ink`, `wet`, `thick`, `metallic`, `spray`, `glow`, `iridescent`, `strands`, `stickers`, `living`, `ethereal`, `volatile`, `reactive`). Every preset declares one, and `resolveFamily` derives it for brushes that don't; tools have none. `PaintBrush.family`, `PAINT_FAMILIES`, `PAINT_GROUPINGS.byMedium` / `byFamily` (ordered groups with an id, label and member rule; also in the paint UI contract as `paintGroupings`) and `paintBrushGroup` let a host group its library either way. `list_brush_presets` filters by `family` and reports it, as does `describe_brush`, and the brush editor has a Family choice.
  - **Palette knife tool.** `palette-knife` is now a tool (`kind: 'tool'`, `tool: 'knife'`) that carries no paint: it scrapes and spreads the thick paint already on the layer (`brushTakesPaint` is false). Its category is `smudge`. The paint-loaded knife mark is retired; a saved brush based on it keeps working as a thick mark brush.
  - **Stickers at large sizes.** Sticker spacing and scatter scale with the sticker only up to `STICKER_REACH` (64 px), so big stickers stay on the stroke instead of landing far apart and off the path, and a stroke always ends with a sticker at its end.

## 0.43.0

### Minor Changes

- 76d5b33: Effect paint hints (#757). An effect summary can carry a `paint` hint (`map` path, stroke or canvas, up to two `colors` controls, `values`, `live`, `repeat`, `size`), and a provider can declare `capabilities.paintHints` to say only hinted effects suit paint. With it, the paint editor's paint browser (React and Svelte `PaintEffectsPanel`, Swift `PaintProviderEffectsPanel`), `search_effects` with the new `place: "paint"` and `set_effect_paint` offer only hinted effects; `set_effect_paint` refuses the rest and points to an effect layer or fill. Effect layers, fills and the paper are unchanged, and providers without the capability behave as before. Picking a hinted effect starts from its hint: its map and repeat, its values, the paint and secondary colours in its colour controls, and live; explicit arguments win. `checkEffectProvider` checks hints against the controls. Authored effects keep a hint in their document (`EffectAuthoringDocument.paint`, new tool `effect_authoring_set_paint_hint`), and the pixel expression templates carry one. `EffectsBrowser` (React and Svelte) takes a `filter`. `createFakeEffectProvider({ paintHints: true })` / `FakeEffectProvider(paintHints: true)` hint `fake.gradient` and `fake.trail`.

## 0.42.0

### Minor Changes

- d963d8f: Effects authoring: `EffectAuthoringDocument` has an optional `provider` object for the provider's own data (such as code compiled ahead of time from the document's source). The generic authoring session (TypeScript and Swift) gives it back unchanged from `exportDocument`, so it survives a paint editor's save, reopen and save again, and drops it when the source is edited, since it may describe the old source (undo brings it back). A `provider` that is not an object is refused as `invalid_values`.

## 0.41.0

### Minor Changes

- 6d8a75a: Effects written at run time can now be used as paint (#750). **Pixel expressions** are a bounded per-pixel language (no loops, no memory or API access, a cost cap) that this package evaluates itself, so agents can write effects even where generated code may not run. `createPixelEffectProvider` has templates that open with source editing, and the generic authoring session now edits source through an optional backend. The paint editor keeps authored effects in the painting with their source (`authored.<name>` ids). They work as effect paint, paper, effect layers, fills and light, and replay anywhere. New tools: `open_effect_authoring`, `save_authored_effect`, `list_authored_effects`, `remove_authored_effect` and `close_effect_authoring`. New options: an `authoredEffects` policy (`off` / `replay` (default) / `author`), `rawShaders` and `authoredEffectLimits`. The React and Svelte paint effects panels list authored effects. Swift ports the language (CPU, and Metal through generated MSL), the authoring contract and session, the tools and authored effects in paint documents.

## 0.40.0

### Minor Changes

- 13e0fb5: Swift paint editor: an Effects tab (`PaintProviderEffectsPanel`) for effect paper, effect layers, fills, light and effect paint, shown while an effects provider is registered; live effect paint plays in `PaintEditorView` (`playEffects`, `showEffectTime`); `export_image` and `export_psd` take `time` to export at a moment of live effects (`withEffectTime`, `renderAnimationFrame`). A new `live-effect-paint` conformance scenario covers sticker effect paint, live strokes and the timed exports.

## 0.39.1

### Patch Changes

- 351972c: Public initializers for option structs hosts build outside the module: `ReplayOptions` (so `replayStrokes` is callable without `@testable import`), `BrushHostProfile`, `MixerSettings`, `ExchangeRates`, `BlenderSettings`, `SmudgeSettings`, `WetPaperInput`, `PaintDabParams`, `VectorWiggleParams` and `VectorArtContext` (#747).

## 0.39.0

### Minor Changes

- aa73f87: Render one sticker stamp exactly as the paint canvas draws it, for brush and sticker previews (#738). `renderStickerStamp(art, { colour, size, frame, rotation })` (TS, `@pixerate/editor/paint-editor`) and `renderStickerStamp(_:colour:size:frame:rotation:)` (Swift) return `size × size` straight RGBA: a tintable sticker as a flat silhouette in the paint colour shaped by the art's alpha, any other in its own pixels, the frame wrapped to the art's frame count (negative frames from the last), turned clockwise about the centre. `renderStickerStampFrom(provider, ref, options)` (TS) and `renderStickerStamp(_:ref:…)` (Swift) load the art through `StickerArtCache.ensure` first, and draw editor stamps too. The canvas now tints and picks frames through the same shared helpers (`tintStickerArt`, `stickerArtFrame`), so previews and strokes can't drift; Swift matches the TS bytes.

## 0.38.0

### Minor Changes

- b729314: Swift paint editor: open saved paintings with `PaintEditorController.loadJSON`, matching the TypeScript loader. It reads layers and their assets, strokes, wet and paint events, wet settings, thick paint, light, UV and thermochromic ink, heat, ferrofluid and magnets, cultures, age, sticker layers (with animated frames), stroke layers, image sources, effect layers and effect paper, guides, swatches and mixing pads. It returns what could not be read in the TypeScript core's words, and keeps fields it does not know so they are written back. `PaintConformanceHost` now supports save → load steps (#739).

## 0.37.1

### Patch Changes

- 9dc6ae9: Paint time machine: ageing (`set_age`: varnish, fading, cracks, dust) is now one pass over the composite instead of inside each layer, in TypeScript and Swift. Multiply and Overlay layers are no longer yellowed twice, and light-spill (Linear Dodge) layers no longer pick up dust and bleach and brighten. Normal layers age as before. `bake_age` now bakes a layer that, over the painting, gives exactly what the preview showed (a Multiply glaze or a translucent wash over the paper no longer bakes to its own colour), and paint in hidden groups no longer counts as painted for the cracks.

## 0.37.0

### Minor Changes

- 47bba16: Swift paint editor: sticker drags preview without an undo step and drop as one (`previewSticker`, `cancelStickerPreview`), as in the TypeScript core.

## 0.36.1

### Patch Changes

- 9d81db4: Paint editor fixes:

  - Replayed strokes keep their own brush id: `list_strokes` reported a replayed antimatter stroke (or any replay while another brush was active) with the active brush's id (`pencil-6b`) next to the stroke brush's name. Fixed in TS and Swift.
  - Swift brush normalization drops `iridescence` from `marks.kind: "antimatter"` brushes as TS does, with the same messages.
  - Biopaint catches up on growth while closed whenever the document is replaced, not only when the canvas mounts: new `controller.onDocumentReplaced(listener)` (fired by `loadJSON`, `loadJSONAsync` and `newCanvas`) and `startCultureCatchUp(controller)`, used by the React and Svelte `PaintCanvas`; Swift adds `onDocumentReplaced` and `PaintEditorModel` catches up on it.
  - The `time-machine` conformance scenario paints with real presets, so ageing, X-ray and the scraper now run over real paint. That exposed a Swift scraper rounding difference (half-to-even instead of `Math.round`'s half-up on alpha and impasto height), now fixed.

## 0.36.0

### Minor Changes

- cd109b1: feat(stickers,paint): port `StickerProvider`, `combineStickerProviders`, `createFakeStickerProvider`, and `StickerArtCache` to Swift (`PixeratePaint`), and add animated sticker support (`animated`, `frameCount`, `frameDelay`, `frame`, and `marks.frameMode: 'perform' | 'random'`) across TypeScript and Swift (#728)

### Patch Changes

- cd109b1: fix(stickers,paint): a placed sticker's `frame` is checked against its art (`add_stickers` / `update_sticker` refuse a frame past the last, or above 0 on a static sticker, naming how many it has), frame 0 is left out instead of saved as `0` (also when a saved document has it), restamping a sticker without `frame` goes back to its first frame, and loading drops a `frame` that is not a whole number above 0. The brush editor has an "Animated frames" choice (`marks.frameMode`) for sticker brushes, in React, Svelte and the Swift brush panel. The paint conformance host takes `setup.stickers: "fake"` (the editor's stickers with the fake library), and a new `animated-stickers` scenario checks Swift against TypeScript for both frame modes (#728). In Swift, `canPaint` again leaves out brushes whose library stickers the sticker library doesn't have, or whose art failed to load.

## 0.35.0

### Minor Changes

- a1c15e8: feat(swift): live biopaint growth in the Swift paint editor (`PaintEditorController.playCultures(now:)` returning a `PaintCulturePlayer`, driven by `PaintEditorModel.runCultureClock()` in `PaintEditorView`). Each uninterrupted run commits as one "Culture growth" undo step with its `culture-grow` replay events, flushed before any other command, undo, redo, `set_age` or save; replays (`render_xray` with `strokes`, `export_high_res`, time-lapse) include growth not yet committed; pause and speed apply. Fix (TS and Swift): wet paint flowing on another layer no longer splits a live growth run and drops its replay events (#731).

## 0.34.0

### Minor Changes

- e3cbe1e: Vortex paint winds on screen in Swift (#733): `integrateVelocityFieldFrames` keeps `VORTEX_KEYFRAMES` snapshots of the integration, `vortexWindingField` blends neighbouring keyframes, and the controller plays the view-only animation (`marks.duration`) from `stepVortexAnimations`, which `PaintEditorModel.tick` calls on the editor clock. It ends on the committed pixels, and undo, redo or another stroke on the layer drops it, as in TypeScript.

## 0.33.0

### Minor Changes

- 6352bfa: feat(swift): play the antimatter blast expansion animation (`marks.duration`) in the Swift paint editor, matching TypeScript: `AntimatterStrokeDriver.renderAtTime` / `rebaseTime` / `hasBlasts` (frames from the stroke's heat field, with the mid-blast flash and shock ring), `PaintEditorController.tickBlastAnimation` / `hasActiveBlastAnimation` (view-only frames over the committed layers, keeping pre-stroke light and relief where a frame leaves them alone; cleared by undo, redo, a new canvas or stroke), driven by `PaintEditorModel.tick` on the `PaintEditorView` clock (#732)

  docs(core): the paint editor skill's antimatter reference explains that `duration` only animates the view.

## 0.32.0

### Minor Changes

- d2098bd: feat(paint): add biopaint mycelial ink (`culture` brush facet, `mycelial-ink`, `rot`, and `foxfire` presets, deterministic integer colony simulation, `get_cultures`, `grow_cultures`, `remove_cultures`, and `set_culture_options` tools, high-res replay events, and React, Svelte, and Swift `CulturePanel` / `PaintCulturePanel` controls) (#684)

## 0.31.0

### Minor Changes

- 88a0172: feat(paint): add vortex paint brush engine (`marks.kind: 'vortex'`), Euclidean distance + Lamb-Oseen displacement field (`paint/displacement.ts`), wet fluid swirl (`WetWorld.swirl`), and `vortex` / `ink-vortex` / `whirlpool` / `wet-vortex` presets (#683)

## 0.30.0

### Minor Changes

- fed3058: feat(paint): add painting time machine with non-destructive ageing preview, X-ray radiograph view, and multi-layer paint scraper brush (`set_age`, `get_age`, `bake_age`, `render_xray`, `set_xray_view`, `paint-scraper`)

## 0.29.0

### Minor Changes

- c45467b: feat(paint): add antimatter paint engine (`marks.kind: 'antimatter'`) with multi-layer fuel sensing, noise-edged radial blast fields, RGB and OKLab colour inversion, alpha annihilation, scorch rings, relief craters, ballistic sparks, view-only blast expansion animation, and presets (`antimatter`, `antimatter-flare`, `antimatter-charge`) (#682)

## 0.28.0

### Minor Changes

- b3b12be: Port chart controller, commands, agent tools, style checker, and conformance scenario runner (#701).
- b3b12be: Port chart layout, scene generation, sparklines, streaming, tooltips, and hit-testing/interaction helpers to `PixerateChart` (#700).
- b3b12be: Port chart model, number formats, scales, stats, trendlines, error bars, presets, recommendations, summaries, links, trees, maps, and CSV helpers (`PixerateChart` and `PixerateCore`).
- b3b12be: Port Office chart import and export (`PixerateCore` ZIP reader, DrawingML `c:chartSpace` and `cx:chartSpace` OOXML reader and writer, `.xlsx`/`.pptx`/`.docx` chart extraction, and `office-charts` tool provider) to Swift (#702).
- b3b12be: Port chart SVG export (`chartSceneToSvg`, `chartToSvg`, `chartSceneToDomSpec`, `sparklineToSvg`), raster helpers (`resolveChartSvgPaints`, `chartRasterSize`, `chartFileName`), diagram Sankey/Treemap parsers (`parseSankey`, `parseTreemap`, `treemapValue`), and Mermaid chart export/import (`chartToMermaid`, `chartFromMermaid`, `findMermaidCharts`) to Swift (#698).
- b3b12be: Add the `PixerateChartUI` target (`ChartEditorView`, `ChartView`, `ChartInspectorView`, `ChartTooltipOverlay`, `ChartEditorModel`, `coreTextChartMeasureText`, `ChartDisplayTicker`, `rasterizeChartScene` / `makeChartCoreGraphicsRasterizer`) and a Chart tab in `apps/swift-demo` (#699).

## 0.27.0

### Minor Changes

- 00a53de: Add ferrofluid paint and magnets (`ferro` brush facet with `amount`, `wavelength` and `threshold`, built-in presets `ferrofluid` and `ferro-ink`, per-layer liquid ferrofluid channel `doc.ferro[layerId]`, document magnets `doc.magnets`, analytical dipole magnetic field and tilted hexagonal Rosensweig relief spikes shaded by `LitCache` / `lightTile`, deterministic advection of liquid ferrofluid toward added or moved magnets, `cure_ferrofluid` to bake active spikes into permanent impasto relief, agent tools `add_magnet`, `update_magnet`, `remove_magnets`, `list_magnets`, `get_ferrofluid` and `cure_ferrofluid`, React/Svelte/Swift `<FerroPanel>` / `PaintFerroPanel` and canvas magnet overlays).

## 0.26.0

### Minor Changes

- 25834f2: Add reaction-diffusion live patterns (`livePatterns`) that grow inside wet paint and freeze when the paint dries (#644):

  - Add the `livePatterns` brush facet (`pattern`: `'spots' | 'stripes' | 'coral' | 'maze' | 'worms'`, `feed`, `kill`, `scale`, `contrast`, `secondColor`, `relief`) and built-in brush presets `turing-wash` and `coral-ink`.
  - Add a per-wet-layer half-resolution Gray-Scott field (`U, V`) in `packages/core/src/paint/live-patterns.ts` (outside the wet kernel) that steps during `advance_wet_paint` only where the wet world still holds water (`rho + sw > DRY_EPS`), shades wet and dried tiles (`secondColor` blend or pigment contrast), and optionally writes impasto height (`relief > 0`) into `doc.thick[layerId]`.
  - Add agent tools `get_live_patterns`, `set_live_patterns`, and `seed_live_patterns`, wet undo snapshots, document serialization/replay support, React/Svelte/Swift `WetPanel` controls, agent skill references, conformance scenario `live-patterns`, and the full Swift port in `PixeratePaint` and `PixeratePaintUI`.

## 0.25.0

### Minor Changes

- 7b7c216: Add mutation paint (`mutation` facet with `settle`, `patience` and `fade`; presets `mutation-wash` and `mutation-ink`): wet or dry paint strokes that settle into a pending mutation request (`onMutationRequest`, React `useMutationRequests`, Svelte `createMutationRequestStore`), sink away when claimed by an agent via `read_mutation` (releasing held wet ghost fade or fading a temporary dry layer), and are answered by the agent's presence cursor via `answer_mutation` (or kept as ordinary paint on `decline_mutation` or timeout). Includes `createMutationTools` (`list_mutations`, `read_mutation`, `answer_mutation`, `decline_mutation`), the `pixerate-paint-mutation` workflow skill with evals, Settle / Patience / Fade brush panel controls and agent connection status in React, Svelte and Swift, and full Swift parity.
- 59d0cd4: Add structural colour thin-film iridescence brush facet (`iridescence`), `ThickChannels.film` surface channel, built-in iridescent brush presets (`scarab-lacquer`, `soap-film`, `pearl-glaze`), view tilt shading (`set_view_tilt` / `get_view_tilt`), and opt-in `deviceTilt` gyroscope/orientation tracking across TypeScript core, React, Svelte, and Swift.
- 7809354: Add UV-fluorescent and thermochromic smart inks to the paint editor (`fluorescence` and `thermochromic` brush facets, `uv-marker` and `thermo-ink` presets, virtual UV blacklight view/document settings, coarse canvas heat field with diffusion, Newtonian cooling, and wet-paint drying, plus `set_uv_light`, `get_uv_light`, `paint_heat`, `advance_heat`, `clear_heat`, and `get_heat` agent tools and UI controls across React, Svelte, and Swift).

## 0.24.0

### Minor Changes

- 0a20011: feat(paint): Evolutionary strokes: breed and mutate stroke variants (`RecordedStroke` genomes) as pending paint proposals with smoothed point jitter, OKLCH colour drift, brush facet drift, seed reroll, crossover, agent tools (`breed_strokes`, `breed_proposal`, `get_proposal_genome`), React/Svelte `EvolutionPanel` UI, contact-sheet export, and Swift parity.

## 0.23.0

### Minor Changes

- f8806de: Add reference-layer region fill (`fillRegion` / `fill_region`) with morphological gap closing (`closeGap` 0..32 px), boundary expansion under anti-aliased line art (`expand` -16..16 px), soft boundary antialiasing, paper grain modulation, and optional watercolour wash fill (`wet: true`), plus enclosed region detection (`findUnfilledRegions` / `find_unfilled_regions`) and an interactive Fill tool (`G`, drag to adjust tolerance) across TypeScript, React, Svelte, and Swift.

## 0.22.0

### Minor Changes

- 0646d72: Add ghost paint and invisible ink (`ghost` facet with `linger` and `smear`): wet paint that flows and mixes visibly with the colours it meets while wet, then fades away completely without leaving a trace of its own colour, leaving only the smear where it lifted and dragged the paint already on the layer. Includes presets `ghost-wash`, `ghost-gouache`, `ghost-oil` and `invisible-ink`, `ghost.remaining` per layer in `get_wet_paint`, Linger and Smear sliders in React, Svelte and Swift brush panels, and full Swift parity.

## 0.21.0

### Minor Changes

- a2b66e5: Add path-native effect paint (`map: { by: 'path' }`) for effects with a `format: 'svg-path'` control, passing each stroke's centreline in canvas pixels (simplified to at most 256 points) to the effect's path control, with UI placement ("Along the stroke (native)") in React and Svelte and full Swift parity. A stroke painted by hand shows the effect along the path drawn so far while it is drawn (Swift: `needsPathPreview` / `renderPreview()`, which `PaintGesture` runs) and is painted along its whole path when it ends: `strokeRendering` (TS) and `needsPathRender` / `renderPath()` (Swift) cover providers that render asynchronously. `EffectRenderer` gains an optional `renderSync`.

## 0.20.1

### Patch Changes

- c2a283c: Fix `ArraySlice<UInt16>` concatenation type mismatch in `replaceVectorText`.

## 0.20.0

### Minor Changes

- 2683e36: **Swift vector editor: PDF, Lottie, Image Trace and stylise (#624).**

  - Vector PDF export (`Pdf.swift`, from `vector/pdf.ts`): `vectorDocumentToPdf` draws the scene render data as PDF paths, with linear and radial gradients as shadings, pattern paints as their tiles, opacity and blend modes as graphics states, clip masks, a page per artboard, `scale`, `title` and Flate compression; the bytes match the TS file. Notes name what is left out (filters, opacity masks, stop opacity, text without outlines).
  - Lottie export and import (`Lottie.swift`, from `vector/lottie.ts`): `vectorDocumentToLottie` with path effects as live shape modifiers and gradients as gradient fills, and `parseVectorLottie` / `lottieValueAt` reading one frame (eased and held keyframes, transforms and parenting, precomps, solids, additive masks, modifiers as live effects).
  - Image Trace (`Trace.swift`, from `vector/trace.ts`): `traceVectorImage` in threshold and colour modes, `vectorTraceContours`, `quantizeVectorTraceColors`; and the bitmap-to-vector styles (`Stylize.swift`, from `vector/stylize.ts`): `stylizeVectorImage` with mosaic, halftone, low poly and engraving.
  - The controller has `toPdf`, `toLottie`, `importLottie`, `traceImage` and `stylizeImage`; `vector.exportPdf`, `vector.exportLottie`, `vector.importLottie`, `vector.traceImage`, `vector.mosaicImage`, `vector.halftoneImage`, `vector.lowPolyImage` and `vector.hatchImage` run, so every vector command now has a Swift run, and the `import-export` scenario passes (14 of 15 vector scenarios).
  - `JS.acos` ports V8's `Math.acos` bit for bit on arm64; curve fitting, live corners and variable-width strokes use it instead of Foundation's.

- 94446bf: **Swift vector editor: text (#624).**

  - The shared text engine (`TextLayout.swift`, from `src/text`): `layoutText` with styled runs, paragraphs, line breaking (spaces, break characters, between CJK characters), alignment and justification, tracking, leading, indents, spacing, baseline shift and vertical writing (CJK upright, Latin sideways or upright), carets, hit testing, selection quads, decorations and fragment outlines.
  - A `VectorTextShaper` protocol (`resolve`, `metrics`, `measure` over UTF-16 code units, optional `outline`, `vertical` and `families`) with `MetricTextShaper` (`createMetricTextShaper`: per-class advances, 0.8 / 0.2 em ascent and descent, bold 5 % wider) as the default; `setVectorTextShaper` swaps it, and the conformance host forces the metric shaper.
  - Text nodes (`VectorText.swift`, from `vector/text.ts`): runs and styles, path measuring, point, area and path text layout with vertical orientation (`layoutVectorText`), glyph boxes or outlines (`vectorTextPaths`), carets, spans, validation (`patchVectorCharacterStyle`, `patchVectorParagraphStyle`, `sanitizeVectorTextFrame`, `sanitizeVectorTextFields`) and the pure edits, including `bakeVectorTextGeometry`.
  - Text now bounds, transforms (scale bakes into font sizes), blends (as its glyphs), draws in render data (SVG text spans, or outlines with an outline shaper), exports to SVG (`<g data-vector-text>`, or outlines with effects) and imports (our own text, live text with effects, and foreign `<text>` as point text); frames lay out point, area and path text children, and master pages fill `{page}` / `{pages}` in text.
  - The controller has `addText`, `createTextNode`, `setText`, `setTextStyle`, `styleTexts`, `setParagraphStyle`, `setTextFrame`, `setTextOrientation`, `typeOnPath`, `createOutlines`, `getTextLayout`, `setTextShaper`, `setTextDefaults` and the text panel's data (`textPanel`). The 10 text commands run, and the `text` scenario passes (13 of 15 vector scenarios).

- 3dcb648: **Swift vector editor: effect and generation agent tools; the vector domain is fully ported (#624).**

  - Provider vector effects (`ControllerEffects.swift`, from `vector/controller.ts`): `addVectorEffect`, `updateVectorEffect`, `detachVectorEffect`, `vectorEffectGroups` and the effects slot (`effectsProvider`, `setEffectsProvider`, `useEffects`). A vector effect's SVG is read with the SVG importer into a group that keeps its `providerEffect` and draws as a plain group in render data and SVG export.
  - `createVectorEffectsToolProvider` (`search_effects`, `describe_effect`, `list_applied_effects`, `apply_effect`, `update_effect`, `remove_effect`) on the shared effect tools, now `effectToolHandlers` with an `EffectToolHost` in `PixeratePaint`, which `createPaintEffectsToolProvider` uses too. `VectorEffectProvider` adds `applyVectorEffect`; `FakeEffectProvider` implements it (`badge`, `route`, `fade-in`) as the TS fake does.
  - Generation (`Generate.swift`, from `vector/generate.ts`): `generateVectorArt`, `regenerateVectorArt` (keeps the group's id, place and transform), `replaceGeneratedArt`, `vectorArtModels`, idempotency keys, `createVectorGenerationToolProvider` (`list_vector_art_models`, `generate_vector_art`, `regenerate_vector_art`) and `FAKE_VECTOR_ART_MODELS` / `fakeVectorArtGenerator`. SVG export writes `data-vector-generation` and SVG import reads it back.
  - Generation planning in `PixerateCore` for any domain (`generation/capabilities.ts`, `plan.ts`, `provenance.ts`, `hash.ts`): `ModelCapabilities`, `planGenerationRequest` with every strategy, `createProvenance` (prompts as written; templates and values are not ported), `parseProvenance`, `stableStringify`. `jsToFixed` moved to `PixerateCore`.
  - `VectorConformanceHost` registers both providers; all 15 vector scenarios pass, and `VectorConformanceTests` fails if a vector scenario is skipped.

## 0.19.3

### Patch Changes

- f09621b: Fix regressions from the wet painting speed-up:

  - Capped wet shading goes back to the longest-unshaded tile first. Per-slot stamps were compared across tiles, so on canvases with more than 24 stale tiles the older tiles stopped updating.
  - Tiles freed by drying or baking are now in the dirty rectangles, so the canvas no longer keeps their old pixels.
  - `tick` keeps the steps it could not run, as the TypeScript core does, instead of dropping the backlog.
  - `PaintEditorModel.brushes` follows library edits that keep a brush's id.
  - `finishTile` no longer rebinds array storage to detect uniform tiles.

## 0.19.2

### Patch Changes

- 1816d5c: Speed up live wet and dry painting in the Swift paint engine and UI without changing simulation or rendering results:

  - Track wet-tile shading validity per slot (`slotStamp`) and per changed base/light tile (`!==`) instead of invalidating all active tiles in the lane on every brush dab, and emit the exact changed tile rectangles from `updateSurfaces` so pointer moves only shade and recomposite the touched tiles (~22× faster pointer moves on multi-tile wet canvases).
  - Route `PaintLiveStroke.push`, `PaintWetLayers.tick`, `advance`, and `dry` through `syncDisplaysGpu` when the Metal shader is active, parallelize CPU tile shading across `wetParallel`, and flush tile halo border copies lazily in parallel before `step` and `snapshot`.
  - Add a bit-identical fast path in `pixerate_wet_step` for dry 4-cell blocks inside active tiles and skip neighbour pigment face loads on dry cells, plus raw-pointer fast paths in `WetFilm.shadeTile`, `RasterCompositor.blendTile`, `TiledSurface.contentBounds` (memoized), and `PaintCanvasPresenter.render`.
  - Separate canvas frame ticks (`revision`) from non-canvas UI state (`stateRevision`) in `PaintEditorModel`, read wet panel sliders via `wetLayerSettings` instead of scanning every active tile via `world.stats`, and make the wet simulation loop adaptive during live strokes.

## 0.19.1

### Patch Changes

- 551c558: Painting in the Swift paint canvas is smoother. `PaintCanvasPresenter` keeps the painting as one BGRA image per tile (`tiles()`), and `PaintCanvasView` shows the tiles as Core Animation layers, so a stroke rebuilds and uploads only the tiles it changed instead of converting and copying the whole canvas every frame. A live stroke tells the view where its dabs landed, so changed tiles are recomposited only there (as the TypeScript controller's `takeDirty` does), and each changed tile is finished once per frame instead of once per dab.

## 0.19.0

### Minor Changes

- 1803639: **Swift vector editor: constraints (#624).**

  - The constraint solver (`ConstraintSolve.swift`, `ConstraintLM.swift`): every constraint kind (coincident, collinear, concentric, fix, parallel, perpendicular, horizontal, vertical, tangent, smooth, symmetric, equal) and dimension (distance aligned / horizontal / vertical, angle, radius, diameter) over anchors by stable id, handles, segments and round paths, solved per connected component by the damped minimum-norm Gauss–Newton solver, with what was just edited moving least. Ported operation for operation, so solves take the same iterations and land on the same coordinates as the TS core.
  - Values are expressions over named parameters (`ConstraintExpr.swift`: `VectorExprEnv`, `evalVectorExpression`, `formatVectorValue`). `addVectorConstraint` names and measures new dimensions and refuses conflicting or redundant constraints, naming the ones involved; `vectorConstraintDof` reports the degrees of freedom left per drawing and per path; `purgeVectorConstraints` drops constraints whose anchors are gone.
  - Auto Constrain (`ConstraintAuto.swift`: `inferVectorConstraints`, `autoConstrainVector`, `withVectorAnchorIds`) and the glyph, action and panel data (`ConstraintGlyphs.swift`).
  - The controller solves the constraints after every edit and has `addConstraint`, `removeConstraints`, `setConstraintValue`, `autoConstrain`, `getConstraints`, `getParameters`, `getConstraintDof`, `constraintIssues` and `constraintPanel`. The 5 constraint commands run, and the `constraints` scenario passes (11 of 15 vector scenarios).

- da5e4d2: **Swift vector editor: frames, pages, connectors, snapping options and perspective grids (#624).**

  - Frames (`Frames.swift`): `vectorFrameDrawn` (a frame as its clip group of fill, master art and children), `sanitizeVectorFrame`, `sanitizeVectorResizing`, `vectorBoundsInside`, `vectorFrameDocument`; frames now draw, bound and mask through it in appearance, masks, render data (a clip mask in render data) and SVG export (a `<g data-vector-frame>` with its clip path) and import.
  - Pages and master pages (`Pages.swift`): `vectorPages`, `vectorMasterPages`, `vectorMasterArt` (laid out by resizing constraints, `{page}` / `{pages}` filled in) and `resolveVectorMasterPages`, run after every edit and stripped from saved documents.
  - Connectors (`Connectors.swift`): connection sites, straight / elbow / curved routes, `routeVectorConnector` and `rerouteVectorConnectors` after every edit (after the constraint solve), glue to deleted objects dropped; `data-vector-connector` and `data-vector-resizing` in the SVG round trip.
  - Perspective grids (`Perspective.swift`): planes, plane maps, flat-to-plane and back, projected paths, grid lines and presets; `vectorPolarAngles` (`Snap.swift`) and the TS snap defaults.
  - The controller has `addFrame`, `frameSelection`, `setFrame`, `setResizing`, `getFrames`, `frameToSvg`, `addPage`, `addMasterPage`, `setPageMaster`, `movePage`, `goToPage`, `getPages`, `addConnector`, `setConnector`, `getConnectors`, `getConnectionSites`, `setConnectorRoute`, `setSnap`, `setPerspective`, `setPerspectivePlane`, `attachToPerspective`, and a `viewport` that `goToPage`, `setViewport` and `zoomToFit` move. The 23 frame, page, connector, snapping and perspective commands run, and the `frames-pages-connectors` scenario passes (12 of 15 vector scenarios).

- c514aa5: **Swift vector editor: symbols and instances (#624).**

  - Symbols (`Symbols.swift`): instances carry their symbol's art (`resolveVectorSymbols` after every change, `stripVectorSymbolArt` for saved documents) and draw it as a plain group (`vectorInstanceDrawn`): the rotation on the group, scale and skew baked into the art, strokes scaled with the instance unless `scaleStrokes` is off, fill / stroke tints and hidden art nodes applied. Nested symbols resolve through each other, and a symbol that would contain itself draws nothing (`vectorSymbolUses`).
  - Instances take part in bounds, appearance, Expand Appearance, blends (instance keys blend as their art), render data and SVG export, as a `<use>` of a `<symbol>` in `defs` or, where `<use>` cannot draw an instance exactly, as its drawn art in a `<g data-vector-instance>`. SVG import reads them back, with unused symbols, and turns a `<use>` of any element into an instance.
  - The controller has `makeSymbol`, `placeSymbol`, `setInstanceOptions`, `replaceSymbol`, `detachInstances`, `renameSymbol`, `deleteSymbol`, `editSymbol` and `exitSymbolEdit` (isolation mode, with undo stepping in and out), `getSymbols`, `getSymbolInstances`, `symbolEditState`, and the symbols panel's data (`symbolsPanel`, `symbolEditBackground`). `vector.list` lists instances.
  - The 10 symbol commands run, and the `symbols` scenario passes (10 of 15 vector scenarios).

## 0.18.0

### Minor Changes

- 1864d55: **Swift vector editor: blends, envelopes and live symmetry (#624).**

  - Morphs (`Blend.swift`): `createVectorMorph` and `interpolateVectorPaths` bring two paths or groups to matching anchors (arc-length refinement, the start and winding that cost least by Procrustes fit and shape contexts) and interpolate them, turning rather than collapsing; paints mix in OKLab (`interpolateVectorColor`, `interpolateVectorPaint`, resampled gradient stops), and stroke widths, dashes, arrowhead scales and width profiles interpolate (`interpolateVectorStyle`).
  - Live blend groups (`BlendGroup.swift`): steps, distance and smooth-colour spacing, replaced spines with orientation to the spine, expand and release. The controller regenerates a blend's steps after every change and has `blend`, `setBlendOptions`, `replaceBlendSpine`, `expandBlend` and `releaseBlend`; `vector.list` lists blend options.
  - Envelopes (`Warp.swift`): the fifteen warp presets, Bézier meshes (fit, evaluate, split, resize, from an outline, outline) and the Envelope effect, drawn in bounds, render data and SVG export. The controller has `envelope`, `makeEnvelopeWithTopObject` and `releaseEnvelope`; `updateEffect` turns a preset into the mesh it stood for, transforms that skew or mirror do too, and Free Distort maps envelope meshes and blend spines.
  - Live symmetry (`Symmetry.swift`): mirror, four-quarter, diagonal and radial (kaleidoscope) symmetry groups drawn with their copies in bounds, render data and SVG export; `makeSymmetry`, `setSymmetry`, `releaseSymmetry` (with expand), `enterSymmetry` and `exitSymmetry`.
  - SVG export writes blends (`data-vector-blend`), and SVG import reads back blends, symmetry groups and path effects.
  - The 11 blend, envelope and symmetry commands run, and the `blends-and-envelopes` scenario passes (9 of 15 vector scenarios).

- 55858eb: **Swift vector editor: paint and appearance (#624).**

  - Gradients: `setGradient` (a colour becomes a gradient; type changes, `aspect`, `reverse`, stops), with `parseVectorColor`, `applyVectorGradientPatch` and `defaultVectorGradient`.
  - Fill and stroke stacks: `addPaintLayer`, `updatePaintLayer`, `removePaintLayer`, `movePaintLayer` and `setPaintLayers`; `addShape`, `addPath` and `setStyle` now take gradient paints and whole `fills` / `strokes` stacks, and shape defaults may hold stacks.
  - Blend modes and filters: `setBlendMode`, `addFilter`, `updateFilter`, `removeFilter` and `moveFilter`, with the filters drawn as SVG filters in the scene render data and the SVG export (`vectorFilterSvg`, `vectorFilterMarkup`).
  - Path effects (`PathEffects.swift`, `applyVectorEffects`): Trim Paths, Round Corners, Pucker & Bloat, Twist, Zig Zag, Wiggle Paths, Offset Paths, Merge Paths, Repeater, Contour and Block Shadow, with `addEffect`, `updateEffect`, `removeEffect`, `moveEffect` and Expand Appearance. They follow baked transforms and are drawn in render data and SVG export. Envelope, Extrude and Bevel still throw `VectorNotPorted`.
  - Masks: `makeMask` (clipping and opacity masks), `setMaskOptions` and `releaseMask`; mask groups are bounded, listed and used by booleans and the Pathfinder as their masked result.
  - Lenses: `setLens`, with backdrops resolved after every edit and stripped from saved documents, and `vectorLensDrawn`.
  - The 26 commands behind these run, and the `paint-and-appearance` scenario passes (6 of 15 vector scenarios).

- 7822816: **Swift vector editor: gradient meshes, freeform gradients and the rest of the gradient paint servers (#624).**

  - Gradient meshes and freeform gradients (`Shading.swift`): Coons patches through a lattice of coloured points (`createVectorMeshGradient`, `vectorMeshPointAt`, `vectorMeshColorAt`, `vectorMeshLines`), freeform colour fields with spreads and lines (`vectorFreeformField`, `sampleVectorFreeform`, `autoVectorFreeformGradient`), their checks (`sanitizeVectorShadedPaint`), point edits and transforms. They are drawn in render data and SVG export as patterns of flat tiles and strips (`vectorShadedSvgDefs`), and SVG import reads them back.
  - The controller has `setMeshGradient`, `setMeshPoint`, `setFreeformGradient`, `addFreeformPoint`, `setFreeformPoint`, `removeFreeformPoint`, `setFreeformLines` and `getShading`, and the 8 commands behind them run. Mesh and freeform paints passed to `setStyle`, `addShape` and paint stacks are checked instead of throwing.
  - Every gradient now has a paint server: stop midpoints, smoothness and linear / Oklab interpolation are expanded into stops (`expandVectorGradientStops`, `vectorGradientRamp`), reflected gradients with a pad or repeat spread become stop periods (`expandVectorGradientSpread`), conic and diamond gradients become patterns of gradient tiles, and gradients along or across a stroke become patterns of slices (`vectorStrokeGradientDefs`). `VectorPaintDef` is now an enum of a gradient element or a `VectorSvgPatternDef`.
  - Free Distort now takes gradient, mesh and freeform paints: node-space gradient handles and mesh / freeform points follow the map (`mapVectorPaint`); box gradients follow the new bounds.
  - The `gradients-and-shading` scenario passes (8 of 15 vector scenarios).

- a262d64: **Swift vector editor: strokes, corners and brushstrokes (#624).**

  - Width profiles (`Width.swift`): presets, side scales with monotone interpolation, width points (`insertWidthPoint`, `setWidthPoint`, `removeWidthPoints`), taper / wave and pressure generators. The controller has `setWidthProfile` and `setWidthPoint`; stroke layers, shape defaults and SVG import keep profiles.
  - Variable-width outlines (`variableStrokeOutline`, `variableStrokeRings`) and stroke parts (`vectorStrokeParts`, `vectorStrokeOutlinePath`, `hitTestVectorStroke`): alignment, arrowheads (`tip` and `extend`), caps, joins and dashes, matching the TS core exactly. Opacity masks, filter reach and the Pathfinder now take aligned, arrowed and profiled strokes.
  - `outlineStroke`: one filled path per stroke layer above a copy that keeps the fill.
  - Live corners in the controller: `setCornerRadius`, `setCornerKind` and `setCornerSmoothing`.
  - Brushstrokes as data: `addBrushstroke`, `setBrushstroke`, `setColorScheme` and `setColorLocked`, with the brushes the vector profile admits (`vectorBrushstrokeBrushes`), their checks and default colours. `PixerateVector` now depends on `PixeratePaint`. Drawing brushstrokes in render data and SVG export (the raster brush engine along a path) still throws `VectorNotPorted`, as do aligned, arrowed and profiled strokes in render data and SVG export.
  - The 9 commands behind these run, and the `strokes-and-corners` scenario passes (7 of 15 vector scenarios).

## 0.17.0

### Minor Changes

- 320fd4d: **History: remove stale steps with `dropSteps`.**

  - `HistoryManager.dropSteps(match)` removes the undo and redo steps `match` picks without running them, for steps whose changes no longer apply (remote content replaced what they change, a layer was reloaded). The other steps keep their order, a gesture merging into a removed step ends, and a mark on a removed step is no longer valid. It reports a `drop` commit event and returns how many steps were removed. Until now, integrators had to skip such steps by hand or reach into private fields.
  - History entries (`getEntries`, commit events) now carry the step's `tag`.
  - React `useHistory().dropSteps`, Svelte `createHistory().dropSteps` and Swift `HistoryManager.dropSteps` match.

  **Canvas: gesture undo keeps work done since.**

  - `createCanvasGestureRecorder` undo and redo now put back only the nodes and edges the gesture changed. Before, they restored the whole canvas from before the drag, which removed nodes and edges a collaborator or an agent had added since and undid their moves. A node the gesture changed is replaced only if it is still there (undoing a move does not bring back a node deleted since), and one the gesture added or removed is removed or put back at its index.

## 0.16.0

### Minor Changes

- b1acb12: **Swift vector editor: the controller and its commands (#622).**

  - `VectorEditorController` in `PixerateVector`: the document, selection, tool, editing options and defaults, with one undo step per change on its `HistoryManager`. Transforms (move, scale, rotate, set rotation), skew, Free Distort, align, distribute, arrange, group, ungroup, layer moves, booleans and live booleans, Pathfinder, the Shape Builder, the paint bucket, anchor edits (move, bend, delete keeping the shape), Join, Average, Smooth, Remove Redundant Points, Scissors, Knife, Eraser, the distortion brushes (smudge, twirl, attract, repel, roughen), drawing by dimensions, and SVG export of plain paths and groups.
  - `createVectorCommands`: all 150 vector commands, with their label, group, keywords, description, params schema and shortcut read from the contract (`commands.json`) and their TS enablement. The commands the controller does not have yet fail with "not ported to Swift yet (#624)".
  - `VectorConformanceHost` and `VectorConformanceTests`: the `shapes-and-paths`, `arrange-and-transform`, `booleans-and-pathfinder` and `path-editing` scenarios pass; the other ten are skipped (#624).
  - Live boolean groups now draw and are bounded as their folded operands (`expandVectorAppearance`, `vectorAppearanceShapes`).

  **Core:** `vectorContracts()` now writes each command's own `undoable` and `readOnly` flags, and `params` only for commands that take some. Before, 31 commands that run outside history were listed as undoable, and `vector.list` had an empty params schema.

- ac58b3b: **Swift vector editor: scene render data and SVG (#623).**

  - `getVectorSceneRenderData` / `VectorEditorController.sceneRenderData` in `PixerateVector`: the document-space paths, groups and paint servers the canvases draw, as the TS returns them, for paths and groups, transforms, opacity, blend modes, linear and radial gradients, paint stacks and live booleans.
  - Paint stacks (`vectorFills`, `vectorStrokes`, `withVectorFills`, `withVectorStrokes`, `normalizeVectorPaintStacks`, `vectorPaintLayerNodes`, the sanitizers) and gradient paint servers (`vectorPaintToSvg`, `vectorGradientSvgDefs`, `sanitizeVectorGradient`).
  - `vectorDocumentToSvg` now writes gradients (with `data-vector-gradient`), paint stacks (`<g data-vector-path>`), blend modes, filter stacks whose filters draw nothing, and live booleans (drawn shapes plus the hidden source) as the TS does.
  - SVG import: `parseVectorSvg` and the `vector.importSvg` command (add or replace): shapes, groups, transforms, `viewBox`, presentation attributes, `<style>` rules and `style` declarations, fill and stroke opacity, gradients through `href` chains, clip paths and masks as mask groups, and this editor's own export. Features not ported yet throw "not ported to Swift yet (#624)".
  - The conformance runner reads the `render` step flag and compares `render()` of the host. The new `svg-round-trip` scenario passes, with the four ported scenarios' render steps; the SVG steps of `import-export` replay on their own.
  - `String.jsParseFloat` and `String.jsToNumber` in `PixerateCore`: `parseFloat` and `Number` of strings as V8 reads them.

  **Core:** conformance steps take an optional `render: true`: the recorder writes `expect.render` from the host's new optional `render()`, and the replay tests compare it like a result. The vector conformance host renders `getVectorSceneRenderData` of its controller's state. New vector scenario `svg-round-trip`.

## 0.15.0

### Minor Changes

- e59fa5e: **Swift:** the first part of the Swift vector editor (#622).

  **Commands in `PixerateCore`**
  - `CommandRegistry`, `createCommandToolProvider` (`list_commands`, `run_command`, `run_commands` with `$N.path` references and atomic batches) and the palette ranking (`rankCommands`), ported from the TS core with the same results and messages.
  - Shortcut chords are formatted per platform.

  **`PixerateVector`, a new target**
  - **Document model:** `VectorDocument`, `VectorNode`, `VectorSymbol`, `VectorSubpath`, `VectorAnchor`. It reads and writes documents exactly as the TS core's `toJSON` does: key order, omitted keys, and unknown members kept.
  - **Geometry:**
    - anchors ↔ Bézier;
    - SVG path data;
    - live corners;
    - bounds, transforms and anchor edits;
    - the shape builders.

  Both are checked against vectors written by the TS core.

## 0.14.0

### Minor Changes

- 8827291: Swift paint editor: brush pack import. `importBrushPack` / `readBrushPack` read Photoshop `.abr` (versions 1, 2, 6, 7 and 10) and Procreate `.brush` / `.brushset` packs into brushes and image sources, with the `unsupported` list and licence notes, through defensive `.abr`, ZIP and binary plist readers; the `import_brush_pack` tool adds them to the library in one import. The `brush-pack-import` paint scenario passes, so no paint scenario is skipped in Swift any more (#646).

## 0.13.0

### Minor Changes

- 879a492: Swift paint editor: stamp tips (editor stamps and image sources) in the dab, pick-up, spray and particle paths, image brush sources (`BrushLibrary.addSource` / `listSources` / `getSource`, `sources` in library files, the `add_brush_source` and `list_brush_sources` tools, unknown `source:` refs refused), tip grain (`tip.grain`: texturised and moving, scale, depth, contrast, invert), `dynamics.count` and `dynamics.flip`, the `tipGrain` / `dabCount` profile capabilities, and `brushSources` in saved paintings. Stamp tips are now in `PaintEditorView`'s brush picker. The `brush-tips-and-grain` and new `stamp-tips` paint scenarios pass (#646).

## 0.12.0

### Minor Changes

- 7f04a07: Add `PixerateGeometry`, the Swift port of the vector editor's path operations (#621): the Bézier path model, curve-preserving booleans with the polygon fallback, stroke outlines, the planar map, Pathfinder, hatching, curve fitting and shape geometry, checked against test vectors from the TS core. `JSONValue.jsNumber` is now public.

## 0.11.0

### Minor Changes

- de3ed2e: Play `stroke_path` through `PaintDirector` when a director is passed (`{ kind: 'strokes' }`), pacing each subpath with the agent cursor and committing all subpaths as one undo step, `PaintEditorController.group` now accepts an async function (the step stays open, refusing other changes, until it settles; changes after an `await` go through its `within` argument), and add `speed` (`0.01..100` px/ms) to `samplePath` and `stroke_path` (#587).

### Patch Changes

- b5b703d: Vector brushstrokes paint with wet, mixer, smudge and blender brushes and with gradient paint (#519). Wet paint (watercolour, gouache, wet oils) runs the wet simulation in the stroke's own area for a fixed number of steps and dries, so the result is the same on every render; the scene shows the paint as laid while it settles in the background (`onVectorBrushstrokesSettled`, `settleVectorBrushstrokes`), and SVG and PDF exports wait for it. The Mixer Brush, smudge and blender act on a CPU backdrop of the fills, strokes and brushstrokes beneath the stroke (`rasterizeVectorBackdrop`), re-rendered when anything beneath changes. Gradient paint is sampled dab by dab along the path: the new `brush.paint` on a brushstroke (`vector.addBrushstroke` / `vector.setBrushstroke` `paint`; `velocity` and `time` mappings are refused), a gradient layer paint laid along, across or within the stroke, or a brush's own gradient. `VECTOR_PROFILE` now admits wet surfaces, the Mixer Brush reservoir and the blender and smudge tools.

  Swift: `VECTOR_PROFILE` matches (wet surfaces, the reservoir, blender and smudge tools).

## 0.10.0

### Minor Changes

- a7d3f4f: **Swift:** wet paint steps about 15× faster, with the same bits (#607). On an M4 Pro, a fully wet 2048² canvas now takes 15 ms a step instead of 223 ms.

  - **Threads:** `WetWorld` steps tiles on every core and refills their halos the same way. `WetWorld.threads` changes only the speed.
  - **SIMD:** each tile steps four cells at a time in a new C target, `PixerateWetKernel`, the counterpart of the core's WebAssembly SIMD kernel.
  - **Same results:** saved paintings, exports and conformance results are unchanged. Tests compare the SIMD kernel with the scalar one, and several threads with one, bit for bit.

## 0.9.2

### Patch Changes

- 69f399c: Brush thumbnails preview multiply light brushes (the highlighter) on their paper, as the TypeScript core does. `update_brush` keeps facets the host can't use that the brush already had (`kept`), matching the TypeScript tools (#612).

## 0.9.1

### Patch Changes

- c4ecc8d: **Paint editor (TypeScript core and Swift):**

  - **`set_effect_playback` keeps the setting a call leaves out.** `{ playing: false }` keeps the frame rate, and `{ fps: 12 }` keeps the play state. Before, the setting left out was unset (#602).
  - **`export_high_res` works on paintings with stroke-mapped effect paint.** The replay now renders the effect paint the scaled strokes ask for, so a 2× export no longer fails with "is not rendered at this canvas size" (#603).

## 0.9.0

### Minor Changes

- 0c3b944: Add `PixerateMarkdown`, the Markdown engine shared with Swash (#546), as a Foundation-only library product. It has a CommonMark 0.31.2 + GFM parser with exact source ranges for every node and syntax marker, the HTML renderer, HTML → Markdown paste conversion (on iOS too), the code highlighter, outlines and statistics. It also has the editing engine on raw Markdown: format toggles, links, list continuation, indent / outdent, Backspace and math braces, plus the format-command manifest from `@pixerate/markdown-conformance`. Its tests run the CommonMark and GFM spec examples and the shared Markdown editing corpus.

## 0.8.1

### Patch Changes

- af0e180: Sticker provider contract additions (#488):

  - **AI-generated art.** `StickerSummary.aiGenerated?: boolean`; `checkStickerProvider` rejects a value that isn't a boolean. `find_stickers` and `describe_sticker` return it, and the React and Svelte `StickerLibraryPicker` label such art "AI".
  - **Light / dark variants.** `StickerSummary.variants?: ("light" | "dark")[]` (always with `light`) and `load(id, { variant })`, defaulting to `light`. A variant the sticker lacks is refused with an `unsupported_variant` `StickerError` that names the ones it has (`checkStickerVariant` does it for providers). The old, unused `StickerDescription.variants` (`{ id, name }[]`) is replaced by this field. `insert_sticker` takes `variant` and otherwise uses the dark art when the host's background is dark (`dark` option on `createVectorStickerHost`, `createImageStickerHost` and `createCanvasStickerHost`), and returns the variant used. The paint editor's sticker brush sprays dark variants on a dark colour scheme, and each sticker keeps the variant it was drawn in (`Sticker.variant`).
  - **Collections.** `StickerSummary.collection`, `StickerSearchOptions.collection` and an optional `listCollections()`. `combineStickerProviders` namespaces collection ids as `provider:collection`. `find_stickers` filters by `collection` and returns the collections, the `StickerBrowser` has `setCollection`, and the pickers show a collection filter.
  - The fake provider has AI-generated stickers, dark variants and collections to test against.
  - Swift: `find_stickers` takes `collection` (from the regenerated contract) and refuses it, as the editor's own stickers are in no collection.

## 0.8.0

### Minor Changes

- 9347e94: **Swift:** Metal now shades the display of large wet areas (#604). With `set_wet_engine` `auto` (the default) and at least `minTiles` live tiles (16), `WetMetalEngine` shades every stale wet tile in one command buffer. It reads the CPU engine's tiles in place on shared memory, so nothing is uploaded. A fully wet 2048² canvas shades in 10 ms instead of 119 ms on an M4 Pro.

  - **Results are unchanged.** The CPU engine stays the authority, so drying, saving, export and replay are byte-identical with the GPU on or off. The display stays within 1/255 of the CPU's.
  - **Engine reports:** `set_wet_engine` and `get_wet_paint` now report the engine's real state (`not-started`, `standby`, `active`, `unavailable`, `failed`, `off`) and the GPU's name.
  - **Shader source:** the kernel is the core's `WGSL_SHADE`, translated to Metal by `pnpm gen:msl` (naga).

  **Core:** the `set_wet_engine` and `get_wet_paint` descriptions now say that Engine B is WebGPU in browsers and Metal in the Swift editors.

## 0.7.0

### Minor Changes

- 5c9669f: The Swift paint editor paints wet media (watercolour, gouache, wet oils and the wet tools on the TypeScript wet kernel's maths, bit-exact), thick paint lit at render time, light paint with rim, clarity and spill, and metallic and backlit paper. Agents get the wet, thick and light tools; `PaintEditorView` gets wet, light and spill panels and ticks the simulation. All 23 paint conformance scenarios pass.

## 0.6.0

### Minor Changes

- a2eed75: The Swift paint editor writes PSD files (`exportPsd`, `export_psd`), exports time-lapses and high-resolution repaints (`export_time_lapse`, `export_high_res`), paints with the particle and bristle brushes, and takes provider effects through `EffectProvider` (with `FakeEffectProvider`): effect paper, effect layers, effect fills, light baked onto dried paint and effect paint, with every `paint-effects` tool (`createPaintEffectsToolProvider`). Sticker brushes spray the editor's stickers onto sticker layers, and the sticker tools place, pick, change, arrange and remove them (`EditorStickers`, `Sticker`). `PaintEditorView` gets an Export menu (PNG, PNG at 2×, PSD) and particle, bristle and sticker brushes in its brush picker. 21 of the 23 paint scenarios now pass in Swift.

## 0.5.0

### Minor Changes

- ab3c272: Add `PixeratePaintUI`, the native paint editor UI for macOS 14 and iOS 17. It has:

  - `PaintEditorView`, which puts the toolbar, the brush column, the canvas and the colour, paper, layers and layer-style panels together;
  - `PaintCanvasView`: CoreGraphics drawing with zoom, pan, rotation and mirroring, tile-by-tile redraw, and guide overlays;
  - input from the mouse, trackpad and tablet on macOS, and from touch and Apple Pencil on iOS (pressure, tilt, roll, coalesced and predicted touches, palm rejection);
  - panels rendered from the generated contract tables, and keyboard shortcuts from the contract commands;
  - `PaintEditorModel`, an observable view model. It owns the editor's agent `ToolRegistry`, so changes made by agents and by the user both show up.

  `PaintEditorController` gains change notifications (`subscribe`), live strokes from pointer input (`beginStroke`, `PaintLiveStroke`), `compositeTiles`, `swapColors`, `brushes` / `canPaint` and `liveStrokeArea`. `PixeratePaint` also adds view and pen-input helpers: `screenToDocument`, `documentToScreen`, `fitZoom`, `pointerToPenPoint`, `isPalmTouch`, and the guide-line functions.

  New demo: a macOS app in `apps/swift-demo` (`swift run --package-path apps/swift-demo`) with an agent panel that connects the editor to `pixerate-mcp-bridge`.

## 0.4.0

### Minor Changes

- d948b60: Port the paint editor's dry engine to Swift (`PixeratePaint`, #540). It runs on `PixerateRaster` and passes 16 of 23 paint conformance scenarios pixel-exactly. It includes `PaintEditorController` (canvas, paper, layers, fills, undo / redo), dry brushes with paper grain and pen dynamics, blenders, smudge and the Mixer Brush, recorded strokes, replays, brushed paths and live stroke layers, symmetry, perspective and stencils, tracing and reference images, harmonies, swatches and the mixing pad, light paint from dry brushes, layer styles, saved documents and PNG export, paint proposals, and the brush library. The agent tool providers serve the tools that are ported. `PaintConformanceHost` runs the scenarios.

## 0.3.0

### Minor Changes

- 8579396: Swift generated from the contracts (#537). `scripts/gen-swift.mjs` (`pnpm gen:swift`) writes `PixeratePaint/Generated/`: `PaintToolName` (every paint tool and its provider), an `…Arguments` struct per tool with `paintToolArguments(_:_:)`, `PaintCommandID`, `PaintUITables` and `PaintContractVersions`. The new `PixerateContracts` target bundles `@pixerate/conformance` (contracts and recorded scenarios) as resources, and `PaintContracts` reads the paint contracts. `PixerateCore` can read tool definitions, providers and commands from contract JSON (`McpToolDefinition(json:)`, `ToolProviderContract`, `ShortcutCommand`) and typed tool arguments from a `JSONObject`.
- 8579396: Swift conformance runner and CI (#538). The new `PixerateConformance` target replays a domain's recorded scenarios against a `ConformanceHost`, with the same normalization rules as the TypeScript runner, and compares results, documents and pixels (with its own PNG decoder for straight RGBA). `swift test` replays every paint scenario and reports passed, failed and skipped counts; until the paint editor is ported (#540), every paint scenario is marked `skip.swift`. A new Swift workflow checks the generated Swift and builds and tests on macOS and in an iOS simulator.
- 8579396: Swift port of the raster module (#539). The new `PixerateRaster` target (Foundation only) is a faithful port of `@pixerate/editor/raster`: tiled copy-on-write surfaces with 16- and 32-bit deep samples, every blend mode including pigment mixing and the painterly modes, Gaussian blur, curves, transforms and mesh warps, the cached per-tile `RasterCompositor` and the float `DeepCompositor` with editor profiles, all ten layer effects with their model, validation and panel view model, patterns, the synchronous PNG and zlib codec, and the viewport maths. It produces the same pixels and the same PNG / zlib bytes as the TypeScript core: `packages/core/tests/swift-raster-vectors.test.ts` writes `Tests/PixerateRasterTests/Fixtures/raster-vectors.json` and the Swift tests reproduce every vector. JavaScript's number semantics are ported along with it (`JS`: `Math.round`, `Uint8ClampedArray` stores, and V8's fdlibm `exp`, `log2`, `cbrt`, `sin`, `cos`, `atan2`, `hypot`).

## 0.2.0

### Minor Changes

- 344d1ae: Swift editors can be driven over the MCP bridge (#542). `ToolBridgeClient` in `PixerateCore` connects a `ToolRegistry` to `pixerate-mcp-bridge` (protocol 1, token in `?token=`, `URLSessionWebSocketTask`), sends the tool list on connect and when it changes, answers calls through `callTool` (cancelled calls send no result) and reconnects with back-off, as `connectToolBridge` does in TypeScript.

## 0.1.0

### Minor Changes

- 58047bd: Swift generated from the contracts (#537). `scripts/gen-swift.mjs` (`pnpm gen:swift`) writes `PixeratePaint/Generated/`: `PaintToolName` (every paint tool and its provider), an `…Arguments` struct per tool with `paintToolArguments(_:_:)`, `PaintCommandID`, `PaintUITables` and `PaintContractVersions`. The new `PixerateContracts` target bundles `@pixerate/conformance` (contracts and recorded scenarios) as resources, and `PaintContracts` reads the paint contracts. `PixerateCore` can read tool definitions, providers and commands from contract JSON (`McpToolDefinition(json:)`, `ToolProviderContract`, `ShortcutCommand`) and typed tool arguments from a `JSONObject`.
- a333203: Swift conformance runner and CI (#538). The new `PixerateConformance` target replays a domain's recorded scenarios against a `ConformanceHost`, with the same normalization rules as the TypeScript runner, and compares results, documents and pixels (with its own PNG decoder for straight RGBA). `swift test` replays every paint scenario and reports passed, failed and skipped counts; until the paint editor is ported (#540), every paint scenario is marked `skip.swift`. A new Swift workflow checks the generated Swift and builds and tests on macOS and in an iOS simulator.
- b8f7180: Swift scaffold: the root `Package.swift` and `PixerateCore` (Foundation only), ported from the TS core and checked against its outputs.

  - The `pixerate.editor-document` envelope with step-by-step migrations and load reports.
  - Undo / redo with gestures, marks, batches, origins (`user` / `agent:<id>`, `withOrigin`, sync and async) and `onCommit` events.
  - The seeded RNG, bit-exact with `paint/rand.ts`.
  - JSON Schema validation with the TS messages.
  - `ToolRegistry` with MCP-shaped results, middleware and `originMiddleware`.
