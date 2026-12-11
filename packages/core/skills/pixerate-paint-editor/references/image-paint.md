# Image paint: painting a reference image into view

- **What it is.** A reference image the painting keeps, used as paint: each pixel a brush covers
  takes its colour from the image underneath, as if the picture lay under the canvas and the brush
  wiped the paper away. It is effect paint with the effect id `image.<id>` and no effects provider,
  so everything about effect paint fixed to the canvas holds (wet and impasto brushes drag through
  it, the image's transparency paints nothing, erasers and smudges ignore it).

- **Add, then choose.** `add_image_source` with `png` (base64, a data URL, or a URL the host's image
  resolver accepts) returns its `id`; `set_image_paint` with that `image` and a `fit` makes it the
  paint. `fill` (default) covers the canvas and crops, `fit` shows the whole picture (the margins
  paint nothing), `stretch` distorts it to the canvas, `none` keeps the image's own pixels from the
  top left. Send images at the canvas size (`get_canvas_info`) when you can: they are kept as given,
  up to 8192 px a side, and scaled each time they are painted.

- **Saved with the painting.** The image goes into the saved document as a PNG asset. Replays,
  `replay_strokes`, reloads and the Swift editor paint the same pixels without the host. Adding an
  image is one undo step; a ready image that strokes already paint with can't be replaced (add the
  new picture under a new id), and one in use can't be removed.

- **Pictures that are still being made.** A host that makes the picture elsewhere registers it
  first with `prepare_image_source` (`id`, `name`, `progress` 0..1, called again as it advances),
  then supplies it with `add_image_source` under the same `id`, or `fail_image_source` with a
  reason. The brush can be set to it straight away (`set_image_paint`), and the brush panel shows it
  as preparing, but strokes are refused (an `isError` result saying it is being prepared, with the
  progress, or why it failed) until it is ready. Check `get_image_paint` `blocked` before painting.
  Preparing and failed states are the editor's: they are not saved.

- **Making a picture from the canvas.** `get_canvas_snapshot` returns the composited canvas as a
  PNG data URL with a `hash` of its full-size pixels. `belowActive: true` leaves out the active
  layer and those above it (paint on a new top layer that reveals a picture made from what is
  under it). Keep the hash: a later snapshot with the same hash means those layers did not change,
  so a picture made from them is still current.

- **Pitfalls.** Choosing a brush that has a default colour, `set_color` or `set_paint` goes back to
  colour; set the image paint again afterwards. A stroke given its own `color` paints that colour.
