/**
 * JSON Schema of a `Brush`: strict (`additionalProperties: false` at every level), every field
 * described with its units and default. `normalizeBrushSpec` clamps and checks against the same
 * ranges, so the schema, the normaliser and the engine agree.
 */

import type { JsonSchema } from '../tools/schema';
import { PAINT_GRADIENT_JSON_SCHEMA } from '../paint/gradient-paint';
import { BLEND_MODES } from '../raster/blend';
import { BRUSH_ID, BRUSH_ROTATIONS, CULTURE_SPECIES, IMPASTO_TOOLS, LIVE_PATTERN_KINDS, MAX_BRUSH_SIZE, PAINT_FAMILIES, WET_MEDIA } from '../paint-editor/brushes';
import { DOT_ROTATIONS, DOT_TEXTURE_ORDERS, INVERT_MODES, MAX_DOT_TEXTURES, MAX_STICKER_STAMPS, PARTICLE_KINDS, PARTICLE_RENDERS, RIBBON_PAIRS, STAMP_KINDS, STICKER_FRAME_MODES, VORTEX_DIRECTIONS } from '../paint-editor/mark-settings';
import { GRAIN_PATTERNS } from '../paint/grain';
import { BRUSH_FLIPS, BRUSH_GRAIN_MODES, BRUSH_KINDS, BRUSH_MEDIA, BRUSH_SURFACES, BRUSH_TIP_SHAPES, BRUSH_TOOLS, GHOST_TRIGGERS, PUFF_STYLES } from './types';

/** Most colours in a brush's palette. */
export const MAX_BRUSH_PALETTE = 16;

/** Variety and tag ids: lowercase letters, digits and dashes. */
export const BRUSH_WORD = /^[a-z0-9][a-z0-9-]{0,39}$/;

const unit = (description: string): JsonSchema => ({ type: 'number', minimum: 0, maximum: 1, description });
const num = (minimum: number, maximum: number, description: string): JsonSchema => ({ type: 'number', minimum, maximum, description });
const int = (minimum: number, maximum: number, description: string): JsonSchema => ({ type: 'integer', minimum, maximum, description });
const bool = (description: string): JsonSchema => ({ type: 'boolean', description });
const oneOf = (values: readonly string[], description: string): JsonSchema => ({ type: 'string', enum: [...values], description });
const object = (description: string, properties: Record<string, JsonSchema>, required?: string[]): JsonSchema => ({
  type: 'object',
  description,
  properties,
  ...(required ? { required } : {}),
  additionalProperties: false,
});

const MIXING = oneOf(['pigment', 'rgb'], 'How colours mix: pigment (Kubelka-Munk, blue and yellow make green) or rgb (straight averages). Default pigment; a Mixer Brush and the smudge tool default to rgb.');

/** A sticker ref `provider:id`, or a bare editor stamp (read as `editor:<stamp>`). */
export const BRUSH_STAMP_PATTERN = `^(?:[^:\\s]+:\\S+|${STAMP_KINDS.join('|')})$`;

const STAMP: JsonSchema = {
  type: 'string',
  pattern: BRUSH_STAMP_PATTERN,
  description: `A sticker ref provider:id (find_stickers lists them; the editor's own are ${STAMP_KINDS.map((k) => `editor:${k}`).join(', ')}), or an image source source:<id> (list_brush_sources lists them; add_brush_source makes one from an image). A bare editor stamp (star) means editor:star.`,
};

/** Tip grain sources: the built-in patterns (not the flat `smooth`) or an image source `source:<id>`. */
export const TIP_GRAIN_PATTERNS = GRAIN_PATTERNS.filter((p) => p !== 'smooth');
export const BRUSH_GRAIN_SOURCE_PATTERN = `^(?:source:[a-z0-9][a-z0-9-]{0,63}|${TIP_GRAIN_PATTERNS.join('|')})$`;

const TIP_GRAIN = object(
  "Texture inside the tip (a grain source), separate from the paper's grain: each dab is multiplied by it. Continuous and scatter marks of round and stamp tips.",
  {
    source: { type: 'string', pattern: BRUSH_GRAIN_SOURCE_PATTERN, description: `The texture: a built-in pattern (${TIP_GRAIN_PATTERNS.join(', ')}) or an image source source:<id> (list_brush_sources); light parts are peaks, which paint.` },
    mode: oneOf(BRUSH_GRAIN_MODES, 'texturised (default): the grain stays put on the canvas, a texture under the paint; moving: it rolls along with the tip, turning with it.'),
    scale: num(0.05, 20, "Grain size: 1 is the pattern's or image's own size, 2 twice as coarse (default 1)."),
    depth: unit('How much the grain takes out of each dab: 0 none, 1 only the peaks paint (default 0.6).'),
    contrast: num(0, 3, 'Height contrast around the middle: below 1 softer, above 1 harsher (default 1).'),
    invert: bool('Swap peaks and valleys (default false).'),
  },
  ['source'],
);

const BRISTLES = object('Bristle tips: the tuft. Missing fields take their defaults.', {
  count: int(3, 128, 'Bristles in the tuft (default 32).'),
  stiffness: unit('Stiff bristles follow the tip; soft ones lag and bend into curves at turns (default 0.5).'),
  splay: unit('How far pressure spreads the tuft (default 0.5).'),
  thickness: unit("Each bristle's line width as a fraction of the tip size (default 0.06)."),
  load: unit('Paint per bristle: 1 never runs dry; lower, bristles run out along the stroke, a dry brush (default 0.6).'),
  jitter: unit('Random variation between bristles: length, paint, position (default 0.4).'),
});

const TIP = object(
  'The tip: its shape and the dab it lays.',
  {
    shape: oneOf(BRUSH_TIP_SHAPES, 'round, flat, chisel: an ellipse set by roundness and angle (the name is for people); bristle: a tuft of bristles (see bristle); stamp: dabs shaped like a stamp, a sticker or an image source (see stamps), also laid as sprays, objects or particles.'),
    size: num(1, MAX_BRUSH_SIZE, 'Diameter in px (default 20).'),
    hardness: unit('Edge hardness, 0 soft .. 1 hard (default 1). Image-source stamps fade towards their edges below 1.'),
    spacing: num(0.01, 10, 'Dab spacing as a fraction of the diameter: 0.05 smooth, 1 dotted (default 0.1).'),
    angle: num(-360, 360, 'Tip angle in degrees, counter-clockwise; added to the stroke direction or barrel with dynamics.rotation (default 0).'),
    roundness: num(0.01, 1, 'Roundness: 1 round (default), lower a flat ellipse (pastel, chisel).'),
    opacity: unit('Stroke opacity ceiling: overlapping dabs never exceed it (default 1).'),
    flow: unit('Build-up per dab towards the opacity: low flow builds softly, like an airbrush (default 1).'),
    blend: oneOf(
      BLEND_MODES.map((m) => m.id),
      'How the stroke paints onto the layer (default normal). pigment mixes like real paint; multiply darkens like marker ink; watercolor glazes; tint, highlight and shadow recolour, light and shade.',
    ),
    bristle: BRISTLES,
    stamps: {
      type: 'array',
      minItems: 1,
      maxItems: MAX_STICKER_STAMPS,
      items: STAMP,
      description: `Stamp tips: stickers or image sources (source:<id>). Continuous dabs and sprays lay the first; objects take only stickers and pick one at random per mark (default editor:star; repeats count once); particles use the first ${MAX_DOT_TEXTURES} in marks.stampOrder, and repeats weight the order.`,
    },
    grain: TIP_GRAIN,
  },
  ['shape'],
);

const CONTINUOUS = object('Dabs laid along the path (the default).', { kind: { type: 'string', const: 'continuous', description: 'Always "continuous".' } }, ['kind']);

const PARTICLES = object(
  'Particles that move with the pen and draw as they go. Missing fields take their defaults.',
  {
    kind: { type: 'string', const: 'particles', description: 'Always "particles".' },
    physics: oneOf(
      PARTICLE_KINDS,
      'How the particles move (default spring). string: strands dragged behind the pen (hair, fur); spring: on springs to the pen, overshooting; orbit: circling the pen (curls); flow: thrown into a swirling flow until they fade; elastic: links that stretch and snap back; fuzzy: winding strings waving out of step.',
    ),
    render: oneOf(PARTICLE_RENDERS, 'How they draw (default line). dot: a mark per step; line: a continuous line each; sequence: beads spaced along each path; ribbon: the band between neighbouring paths filled.'),
    count: int(1, 64, 'Particles (flow: thrown per tip of travel). Default 12.'),
    size: unit('Mark size as a fraction of the tip size; ribbon: its edge width (default 0.08).'),
    spread: unit('How far apart they start, as a fraction of the tip size; ribbon: its width (default 0.5).'),
    stiffness: unit('Spring, string and elastic stiffness: stiff follows closely, soft swings wide (default 0.4).'),
    damping: unit('How quickly motion dies down (default 0.25).'),
    speed: unit('Orbit and flow speed (default 0.5).'),
    gravity: num(-1, 1, 'Pull downwards; negative pulls up (default 0).'),
    life: unit('Flow particles: how long they live (default 0.5).'),
    interval: unit('Sequence: spacing of the beads (default 0.3).'),
    ribbonFill: unit('Ribbon: fill opacity between the paths, relative to their edges (default 0.5; 0 only edges).'),
    ribbonPairs: oneOf(RIBBON_PAIRS, 'Ribbon: adjacent (default) joins each particle to its neighbour; first-last makes one band between the outermost two.'),
    waveAmplitude: unit('Wave: sideways swing as a fraction of the tip size (default 0: no wave).'),
    waveLength: num(4, 2000, 'Wave: wavelength in px of pen travel (default 60).'),
    wavePhaseJitter: unit("Wave: how far out of step the particles' waves are; 0 in step, 1 random phases (default 0)."),
    stampOrder: oneOf(DOT_TEXTURE_ORDERS, 'Stamp tips: sequence (default) uses the stamps in turn; random picks one per dot, seeded.'),
    stampRotation: oneOf(DOT_ROTATIONS, "Stamp tips: follow turns each with its particle's motion; random (default); fixed uses the tip angle."),
  },
  ['kind'],
);

const SCATTER = object(
  'A spray (a spray can): each dab lays a seeded scatter of droplets across the tip; jitter and size come from dynamics and the tip. Missing fields take their defaults.',
  {
    kind: { type: 'string', const: 'scatter', description: 'Always "scatter".' },
    density: unit('Droplets per dab: 1 + density × 31 (default 0.5).'),
    size: num(0.02, 1, 'Droplet size as a fraction of the tip size (default 0.12).'),
  },
  ['kind'],
);

const OBJECTS = object(
  'Each mark stays an editable object (a sticker) on a sticker layer; needs a stamp tip. Missing fields take their defaults.',
  {
    kind: { type: 'string', const: 'objects', description: 'Always "objects".' },
    density: unit('About density × 4 marks per tip diameter of travel; 0.25 ≈ one per diameter (default 0.4).'),
    sizeJitter: unit('Random size change (default 0.4).'),
    rotationJitter: unit('Random turn as a fraction of ±180° (default 1).'),
    scatter: num(0, 2, 'How far from the path marks land, in tip diameters (default 0.5).'),
    colourJitter: unit('Random colour change: at 1 up to ±40° of hue and ±0.15 OKLab lightness (default 0.2).'),
    frameMode: oneOf(STICKER_FRAME_MODES, 'Animated stickers: perform (default) advances through the frames in real time as the stroke is drawn; random picks a seeded frame per mark.'),
  },
  ['kind'],
);

const ANTIMATTER = object(
  'Antimatter paint: where the tip touches paint across any visible layer, it detonates — inverting colours in the core, removing alpha, burning a soot ring, denting thick relief, clearing core light, and throwing sparks on the active layer. Missing fields take their defaults.',
  {
    kind: { type: 'string', const: 'antimatter', description: 'Always "antimatter".' },
    blastRadius: num(1, 6, 'Blast size, in tip radii (default 2.5).'),
    blastSpacing: num(0.5, 8, 'Stroke travel between blasts, in tip diameters (default 2).'),
    threshold: unit('Paint needed under the tip to fire (default 0.1).'),
    invert: unit('Strength of the colour inversion in the blast core (default 1).'),
    invertMode: oneOf(INVERT_MODES, 'Colour inversion mode: rgb (default, channel complement) or oklab (flips lightness and hue so mid-grey changes too).'),
    scorch: unit('Strength of the soot ring around the blast (default 0.6).'),
    annihilate: unit('Paint destroyed at the centre — alpha removed, unless the layer has lockTransparency (default 0.25).'),
    sparks: unit('How many sparks fly out from each blast on the active layer (default 0.5; 0: none).'),
    sparkReach: num(0.5, 8, 'How far sparks fly, in tip diameters (default 3).'),
    crater: unit('Depth of the crater dent and raised rim on layers with thick relief (default 0.5).'),
    duration: num(0, 2, 'Seconds a blast plays on screen (default 0.7; 0 shows the result at once).'),
  },
  ['kind'],
);

const SCRAPER = object(
  'A scraper blade that cuts down through the visible paint stack layer by layer, removing alpha and thick height and carrying leftover depth into the layer below, stopping at locked layers or the paper. Missing fields take their defaults.',
  {
    kind: { type: 'string', const: 'scraper', description: 'Always "scraper".' },
    depth: unit('Layers removed per full-pressure pass, 0..1 (default 0.5). Any depth left after emptying the top visible layer carries into the layer below.'),
    sharpness: unit('Blade edge sharpness, 0 feathered .. 1 razor-sharp (default 0.7).'),
  },
  ['kind'],
);

const PORTAL = object(
  'Portal marks: the stroke lays no paint but makes a portal (its path plus the tip width; at most 6 per painting). Once there are two or more, a dry, mixer, impasto or wet paint stroke that crosses into one portal also paints out of every other portal, turned by the difference in their angles, until the pen lifts.',
  {
    kind: { type: 'string', const: 'portal', description: 'Always "portal".' },
  },
  ['kind'],
);

const VORTEX = object(
  'Vortex paint: the stroke you draw is the shape of a vortex (a point whirlpool, an open racetrack, or a closed loop) that pulls in and winds surrounding paint at pen-up. Missing fields take their defaults.',
  {
    kind: { type: 'string', const: 'vortex', description: 'Always "vortex".' },
    reach: num(1, 8, 'How far the vortex pulls from the stroke, in tip radii (default 3). Pressure scales the local reach.'),
    turns: num(0.25, 6, 'How far paint winds around the shape, in turns (default 1.5).'),
    pull: unit('How strongly paint is drawn inward toward the stroke: 0 pure spin, 1 strong whirlpool contraction (default 0.3).'),
    direction: oneOf(VORTEX_DIRECTIONS, 'Winding direction: follow (default: closed loops turn the way they were drawn; open strokes and points turn clockwise), cw (clockwise) or ccw (counter-clockwise).'),
    ink: unit('How much paint colour the stroke lays before winding: 0 is colourless and only moves existing paint; > 0 lays colour and winds it (default 0).'),
    duration: num(0, 3, 'Seconds the view-only winding animation takes on screen; 0 shows the final result at once (default 1.2).'),
  },
  ['kind'],
);

const RIPPLE = object(
  'Water-ripple distortion: the drawn path sends damped concentric refraction ripples and liquid crest sheen outward through the paint underneath at pen-up. Missing fields take their defaults.',
  {
    kind: { type: 'string', const: 'ripple', description: 'Always "ripple".' },
    reach: num(1, 12, 'How far ripples spread outward from the stroke, in tip radii (default 4). Pressure scales the local reach.'),
    amplitude: unit('Refraction strength of the ripples (default 0.55).'),
    wavelength: num(0.3, 4, 'Distance between wave crests, in tip radii (default 1.1).'),
    damping: unit('How quickly outer rings fade out (default 0.45).'),
    sheen: unit('Liquid specular sheen on wave crests and troughs (default 0.35; 0 is pure colourless refraction).'),
    duration: num(0, 3, 'Seconds the outward-propagating ripple animation plays on screen; 0 shows the final result at once (default 1).'),
  },
  ['kind'],
);

const DYNAMICS = object('Pen feel: pressure, tilt, velocity, jitter, rotation and smoothing. Every amount 0 (off) .. 1 unless noted; missing fields take their defaults.', {
  pressureSize: bool('Pressure scales the size, down to minSize (default true).'),
  pressureOpacity: bool('Pressure scales the opacity (default false).'),
  smoothing: num(0, 0.95, 'Position smoothing of the input (default 0).'),
  pressureSmoothing: num(0, 0.95, 'Pressure smoothing, separate from position smoothing (default 0).'),
  rotation: oneOf(BRUSH_ROTATIONS, 'What turns the tip: fixed (tip.angle, default), stroke (direction of travel) or barrel (pen barrel rotation).'),
  minSize: unit('Size at zero pressure as a fraction of the full size, with pressureSize (default 0).'),
  pressureFlow: unit('How much pressure scales flow (default 0).'),
  tiltSize: unit('Laying the pen down widens the tip, up to 2.5× (default 0).'),
  tiltRoundness: unit('Laying the pen down flattens the tip along the tilt, side-of-the-pencil shading (default 0).'),
  tiltOpacity: unit('Laying the pen down lightens the mark (default 0).'),
  velocitySize: num(-1, 1, 'Positive grows the tip on fast strokes, negative thins it; needs timed points (default 0).'),
  velocityOpacity: num(-1, 1, 'Positive darkens fast marks, negative lightens them; needs timed points (default 0).'),
  sizeJitter: unit('Random size change per dab (default 0).'),
  angleJitter: unit('Random angle per dab, as a fraction of ±180° (default 0).'),
  opacityJitter: unit('Random opacity drop per dab (default 0).'),
  scatter: num(0, 4, 'Random offset across the stroke, in diameters (default 0).'),
  count: int(1, 16, 'Dabs laid at each spacing step, each with its own jitter and scatter (default 1). Dab brushes.'),
  flip: oneOf(BRUSH_FLIPS, 'Mirror each dab at random across x, y or both (default none): variety for image and stamp tips.'),
});

const EXCHANGE = object('Paint exchange with the canvas: picking up paint and mixing it into what the brush lays. Paint brushes on a dry, wet or thick surface and Mixer Brushes.', {
  pickup: unit('Pick-up ratio: how much of the paint under each dab the brush lifts and carries (default 0; with a reservoir 0.5).'),
  mix: unit("Mix ratio: how much of the carried paint goes into what the brush lays, against its own colour (default 0.5)."),
  dirty: bool('Keep the carried paint after the stroke, so the next one starts with the last colour touched (default false).'),
  reservoir: object('A paint reservoir makes this a Mixer Brush (an empty object takes every default).', {
    load: unit('How much paint the reservoir holds; below 1 it drains per dab and long strokes run dry (default 0.5).'),
    refill: bool('Refill with the paint colour before each stroke (default true).'),
    loadsColour: bool('Load the current colour at all (default true; false: it only moves paint already down).'),
  }),
});

const WET = object('Wet surface (watercolour, gouache, wet oil) and the wet tools. Missing fields take their defaults.', {
  medium: oneOf(WET_MEDIA, "The wet medium; a layer takes the medium's wet settings the first time it holds wet paint (default: the variety when it is watercolor, gouache or oil, else watercolor)."),
  water: unit('Wetness: water laid, 0.2 a damp brush .. 1 dripping (default 0.5).'),
  pigment: unit('Pigment concentration: 0 clear water .. 1 straight from the tube (default 0.5).'),
  body: unit('Body: 0 transparent watercolour .. 1 opaque gouache (default 0).'),
  rewet: unit('How much dried paint the water lifts again: 0 staining (default 0).'),
  load: unit('Paint loading: 1 never runs out; lower, the brush runs dry along a long stroke (default 1).'),
  thinner: unit('Thinner (water or solvent): more transparent, runnier paint (default 0).'),
});

const THICK = object('Thick surface (impasto: paint with relief, lit by the canvas lighting). Missing fields take their defaults.', {
  applicator: oneOf(IMPASTO_TOOLS, 'What lays the paint (default brush). brush: bristle ridges; tube: blobs squeezed from the tube; knife: scrapes the relief flat and smears; roller: a flat stippled band; gloop: a thick glossy bead; trowel: thick pillowed heavy-body slab with scalloped rolled edge berms and across-tip marbling; prism: a faceted crystal ridge.'),
  thickness: unit('How far the paint stands up (default 0.6).'),
  sculpt: unit('Sculptural heavy-body depth: 0 classic relief .. 1 deep cast shadows, cavity AO creases, 5×5 normals and wet clear-coat highlights (default 0).'),
  gloss: unit('Shine: 0 matte .. 1 wet-looking gloss (default 0.4).'),
  metallic: unit('Metallic: highlights take the paint colour, gold, copper, silver (default 0).'),
  reflection: unit('Environment reflection: mirrors surrounding painted canvas and studio lighting (0 none .. 1 liquid chrome, default 0).'),
  refraction: unit('Optical refraction & chromatic dispersion: bends underlying paint and splits edges into spectral rainbows (0 none .. 1 crystal prism, default 0).'),
  load: unit('Paint loading: 1 never runs out; lower, the stroke thins as the brush empties (default 0.9).'),
  thinner: unit('Thinner: flatter, more transparent paint (default 0).'),
  drag: unit('Knife and brush: how much of the paint under the tool is dragged along (default 0.4).'),
  rim: unit('Light paint: light is stronger where the bead turns away, as on backlit glass (default 0).'),
  clarity: unit('Glassy paint: the middle of a bead lets the layers below show through (default 0).'),
});

const BEHAVIOUR = object('What the material does on the surface, and how tools work. Missing fields take their defaults.', {
  surface: oneOf(BRUSH_SURFACES, 'dry (default): stays where it lands; wet: flows, pools and dries (see wet); thick: stands up in relief (see thick).'),
  grain: unit('Paper grain response: 0 ignores the grain, 1 catches only its peaks at light pressure (pencil, pastel, charcoal). Default 0.'),
  mixing: MIXING,
  exchange: EXCHANGE,
  wet: WET,
  thick: THICK,
  strength: unit('Tools: how strongly the blender, smudge or wet tool works per dab (default 0.5; smudge 0.7).'),
  distance: unit('Blender: how far away colours are mixed in, as a fraction of the tip diameter (default 0.35).'),
  length: unit('Smudge: how far paint is dragged, the share of carried paint kept per dab (default 0.85).'),
});

const LIGHT = object('Light the brush gives off with its colour (glow and spill). Give light brushes dark paper.', {
  amount: unit('Light per dab, scaled by its coverage and flow (default 0: none).'),
  pressure: bool('Pressure scales the light (default false).'),
  spill: object('Suggested spill for the layer, applied when it has none of its own.', {
    radius: num(0, 512, 'How far the light reaches, px; 0 turns spill off (a highlighter).'),
    strength: num(0, 2, 'How strong the spill is.'),
  }),
  glow: bool('Suggest a glow layer effect for the layer (glow stays a layer effect).'),
});

const FLUORESCENCE = object('UV-fluorescent ink: glows in its colour under the virtual UV blacklight (set_uv_light); invisible in normal light when invisible is true.', {
  amount: unit('Fluorescence intensity under UV blacklight, 0 (none) .. 1.'),
  invisible: bool('Invisible ink in normal light: lays no daylight paint and glows only under UV (default false).'),
});

const THERMOCHROMIC = object('Thermochromic ink: shifts smoothly toward hotColor where the canvas heat field warms it past threshold.', {
  hotColor: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Colour (#rrggbb) the ink turns when heated.' },
  threshold: num(0.05, 0.95, 'Temperature 0.05..0.95 at which the colour shift is halfway (default 0.5).'),
});

const PHOTOCHROMIC = object('Photochromic ink: shifts smoothly toward uvColor while the UV light is on (set_uv_light; with ambient 1 it is sunlight, so the colour shows at full brightness) and back when it goes off. Lay it pale or near the paper colour for ink that appears in the sun. Needs uvColor.', {
  uvColor: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Colour (#rrggbb) the ink turns under UV.' },
  threshold: num(0.05, 0.95, 'UV light strength 0.05..0.95 at which the colour shift is halfway (default 0.3).'),
});

const HYDROCHROMIC = object('Hydrochromic ink: shifts smoothly toward wetColor where the paper under it is wet (water from the Add water tool or a wet wash, on any layer) and back as it dries. Lay it pale or near the paper colour for "magic water" ink that appears when wet. Needs wetColor; laid dry (not on wet brushes).', {
  wetColor: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Colour (#rrggbb) the ink turns where wet.' },
  threshold: num(0.05, 0.95, 'Wetness 0.05..0.95 at which the colour shift is halfway (default 0.3).'),
});

const MARBLING = object('Marbling: on a marbling bath (start_marbling), the stroke drops ink of its colour along its path (action drop: tip-sized drops) or drags the floating ink like a stylus or comb (action drag: tines teeth spacing apart, reach half the tip size). It lays no paint of its own, and works only on a bath. Missing fields take their defaults.', {
  action: { type: 'string', enum: ['drop', 'drag'], description: 'drop (default): drops of the stroke colour along the stroke; drag: a stylus or comb moves the bath.' },
  tines: { type: 'integer', minimum: 1, maximum: 40, description: 'Comb teeth across the stroke, 1..40 (default 1, a stylus).' },
  spacing: num(2, 400, 'Distance between teeth, document pixels 2..400 (default 16); for drops, the gap between drops is the tip size x spacing / 16.'),
  strength: num(0.05, 3, 'How far the ink moves per pixel the stroke travels, 0.05..3 (default 1).'),
});

const PHOSPHOR = object('Glow-in-the-dark paint: phosphor that charges in the light and glows in its own colour in the dark (set_room_light level 0; advance_glow lets the glow fade, light recharges it). The paint keeps its daylight colour; pale green or pale blue reads as real glow paint. Missing fields take their defaults.', {
  color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Colour (#rrggbb) it glows (default #7dff9a).' },
  amount: num(0, 1, 'How much phosphor the paint carries, 0..1 (default 0.8): how brightly it glows when charged.'),
});

const IRIDESCENCE = object('Structural colour: a thin dielectric film over the paint whose interference hue shifts with the light and view tilt. Missing fields take their defaults.', {
  thickness: num(100, 1000, 'Film thickness in nanometres, 100..1000 (default 400).'),
  pressureToThickness: unit('How much pen pressure shifts the film thickness per dab, 0..1 (default 0: uniform thickness).'),
  ior: num(1.2, 2.0, 'Refractive index of the film, 1.2..2.0 (default 1.5; water/soap ~1.33, pearl ~1.55, beetle lacquer ~1.65).'),
  contour: unit('Swirling spatial oil-slick film thickness contours and stroke-edge meniscus, 0..1 (default 0: flat film).'),
  settle: num(0, 10, 'Post-stroke settling duration in seconds over which oil film contours flow and settle, 0..10 (default 0: instant).'),
});

const GLITTER = object('Glitter: small mirror flakes in the paint, each tilted a little from flat, that flash and sparkle as the light or view tilt changes. Shares the layer\'s film channel with iridescence: on a film the flakes take its colour (colourshift flake). Missing fields take their defaults.', {
  amount: unit('How much of the surface the flakes cover, 0..1 (default 0.6).'),
  size: num(1, 16, 'Flake size in pixels: 1.5 (fine), 3, 6 or 10 (chunky); other values snap to the nearest (default 3).'),
  holographic: { type: 'boolean', description: 'Rainbow (holographic) flakes instead of flakes in the paint colour (default false).' },
});

const FLOCK = object('Flocked velvet: a fuzzy, matte pile of fibres laid in the direction of each stroke, with a soft sheen that shifts as the light or view tilt changes; pile brushed different ways catches the light differently (light along the pile, darker against it). Lies in the layer\'s film channel like glitter, so on the same brushes (not vortex marks). Missing fields take their defaults.', {
  pile: unit('Pile length, 0..1 (default 0.5): longer pile lies flatter and gives a wider, softer sheen.'),
  sheen: unit('How bright the sheen gets, 0..1 (default 0.6).'),
  crush: unit('How much the pile direction varies in patches, 0..1 (default 0; crushed velvet is high).'),
});

const ENCAUSTIC = object('Encaustic wax: thick paint that melts where the canvas heat (paint_heat, advance_heat) passes its melt point, flows (its relief slumps and levels), blends with neighbouring wax and runs out of its stroke onto neighbouring bare paper or paint (thinning as it goes; on a tilted canvas it gathers at its downhill edge into a few opaque drips that run downhill while the canvas under them stays hot) while molten, and sets again as it cools; it melts again whenever reheated. Thick paint only (behaviour.surface "thick"). Paint editor only.', {
  melt: num(0.05, 0.95, 'Canvas temperature at which it melts, 0.05..0.95 (default 0.4; paint_heat lays 1 at its centre, falling off to its radius).'),
  flow: unit('How runny it is when molten, 0..1 (default 0.6): how fast its relief slumps and levels, and how far it runs out of its stroke (it spreads until it is down to a floor of 3 height levels at 1, 33 at 0.5, 123 at 0; 0.9 runs, 0.3 hardly leaves its stroke; on a tilted canvas runnier wax also drips sooner and faster).'),
  blend: unit('How much neighbouring colours mix when molten, 0..1 (default 0.5).'),
});

const PUFF = object('Puff paint: thick paint that swells into a raised, matte, foamy bead where the canvas heat (paint_heat, advance_heat, a heated surface) passes its threshold, like fabric puff paint under a heat gun. Strokes lay it flat unless instant is set; heating (or auto-puff on finish) puffs it once, for good. Needs behaviour.surface "thick". Missing fields take their defaults.', {
  expansion: unit('How high it puffs, 0..1 (default 0.7).'),
  threshold: num(0.05, 0.95, 'Canvas temperature at which it puffs, 0.05..0.95 (default 0.5; paint_heat lays 1 at its centre, falling off to its radius).'),
  foam: unit('How bubbly the puffed surface is, 0 (smooth) .. 1 (foamy) (default 0.5).'),
  instant: { type: 'boolean', description: 'Puff immediately when each stroke finishes without needing heat (default false).' },
  style: oneOf(PUFF_STYLES, 'Surface style: "porous" (default, matte cellular foam) or "marshmallow" (smooth billowing metaball domes with satin skin and subsurface-scattered creases).'),
});

const GHOST = object('Ghost paint: wet paint that flows and mixes visibly while wet, then fades away without leaving its colour, keeping only the smear it made in the paint it touched (needs behaviour.surface "wet").', {
  linger: num(0.5, 60, 'Seconds of simulated time before the ghost paint has fully faded (default 4).'),
  smear: unit('How much the ghost paint drags and lifts the paint it passes through: 0 none .. 1 full (default 0.3).'),
  trigger: oneOf(GHOST_TRIGGERS, 'When the fade starts: immediate (default) counts down as soon as the paint is laid; agent holds the fade until read_mutation claims the stroke.'),
});

const MUTATION = object('Mutation paint: you paint something and pause; once an agent claims it with read_mutation, your paint sinks away and the agent paints its own answer (any wet or dry paint brush that lays its own colour without reading paint beneath).', {
  settle: num(0.5, 10, 'Seconds after the last stroke before it counts as finished and raises a mutation request (default 1.5).'),
  patience: num(5, 300, 'Seconds to wait for an agent before giving up and keeping the paint as ordinary paint (default 45).'),
  fade: num(0.5, 10, 'Seconds the paint takes to sink away once claimed by read_mutation (default 2).'),
});

const FERRO = object('Liquid ferrofluid paint: rises into glossy Rosensweig spikes near magnets until cured.', {
  amount: unit('How much liquid ferrofluid the brush lays per dab (default 0: none).'),
  wavelength: num(4, 64, 'Capillary wavelength (spike-to-spike spacing) in pixels (default 16).'),
  threshold: num(0.01, 0.95, 'Critical magnetic field |B| threshold where spikes begin to rise (default 0.12).'),
});

const MOTION = object('Animation after painting.', {
  live: bool('Effect paint keeps playing on stroke layers (default false).'),
  fps: int(1, 60, 'Suggested playback rate in frames per second.'),
  waveSpeed: unit('Particle waves: how fast they run by stroke time; 0 they stand still (default 0), 1 about four a second.'),
  cycleDuration: num(0, 10, 'Seconds a gradient stroke rapidly cycles its colours after painting before settling (0: off, default 0).'),
  cycleTurns: num(0.25, 20, 'Full gradient cycles swept while decelerating to the settled stroke (default 3).'),
});

const LIVE_PATTERNS = object('Gray-Scott reaction-diffusion patterns (spots, stripes, coral, maze, worms) that grow inside wet paint (behaviour.surface: wet) and freeze where the paint dries.', {
  pattern: oneOf(LIVE_PATTERN_KINDS, 'Named Pearson feed/kill preset: spots (default, dividing mitosis spots), stripes (labyrinthine stripes), coral (branching dendrites), maze (winding channels) or worms (vermicular tracks).'),
  feed: num(0.01, 0.1, 'Gray-Scott feed rate F (0.01..0.1; default from pattern).'),
  kill: num(0.03, 0.08, 'Gray-Scott kill rate k (0.03..0.08; default from pattern).'),
  scale: num(0.5, 4, 'Spatial scale of the pattern (diffusion multiplier, 0.5..4, default 1).'),
  contrast: num(0, 2, 'Visual contrast of the V concentration field (0..2, default 1).'),
  secondColor: {
    type: ['string', 'null'],
    pattern: '^#[0-9a-fA-F]{6}$',
    description: 'Optional second colour (#rrggbb) that V blends the wet paint towards; null or omitted modulates pigment density/contrast.',
  },
  relief: unit('Impasto relief height written to the layer thick map as patterns grow (0..1, default 0).'),
});

const CULTURE = object('Biopaint: living mycelial ink that seeds spores along a brush stroke, grows outward as branching hyphal threads, steers towards paint on the layer and digests what it crosses.', {
  species: oneOf(CULTURE_SPECIES, 'Living species (default mycelium).'),
  reach: num(1, 100, 'How far a colony spreads on bare canvas in tip diameters (1..100, default 12).'),
  branching: unit('How often threads fork (0..1, default 0.4).'),
  wander: unit('How much threads meander (0..1, default 0.35).'),
  appetite: unit('How strongly threads steer towards paint on the layer (0..1, default 0.5).'),
  digest: unit('How much paint is consumed as threads cross it; 0 grows over paint without changing it (0..1, default 0.25).'),
  fuse: unit('Chance a thread fuses into another thread it meets rather than deflecting (0..1, default 0.7).'),
  thickness: num(0.02, 0.5, 'Thread width as a fraction of tip size (0.02..0.5, default 0.08).'),
  glow: unit('Bioluminescence written to doc.light along grown threads (0..1, default 0).'),
});

const ECHO = object('Echo paint: the stroke repeats after a delay, each echo smaller and fainter and moved on by the drift (dab, Mixer Brush, particle, bristle and impasto marks). advance_echoes runs the echo clock; silence_echoes stops pending echoes.', {
  count: { type: 'integer', minimum: 1, maximum: 8, description: 'How many echoes follow the stroke (1..8, default 3).' },
  delay: num(0.1, 10, 'Simulated seconds between echoes (0.1..10, default 1).'),
  decay: num(0, 0.9, 'How much size and opacity each echo loses against the one before (0..0.9, default 0.3).'),
  dx: num(-500, 500, 'How far each echo moves right of the one before, in px (-500..500, default 16).'),
  dy: num(-500, 500, 'How far each echo moves down from the one before, in px (-500..500, default 16).'),
  rotate: num(-90, 90, 'How far each echo turns against the one before, in degrees clockwise about the stroke centre (-90..90, default 0).'),
  scale: num(0.5, 1.5, 'How much each echo grows against the one before, about the stroke centre (0.5..1.5, default 1).'),
});

const GRAVITY = object('Gravity paint: the stroke lays a gravity well along its path that pulls wet paint on its layer toward it, or pushes it away (dab, wet paint, Mixer Brush, impasto and bristle marks; tip.opacity 0 lays only the well). list_gravity_wells, update_gravity_well and remove_gravity_wells change wells after they are laid.', {
  mass: num(0, 1, 'Strength of the pull at the path, 0..1 (default 0.5); pen pressure scales it.'),
  reach: num(1, 40, 'How far the pull reaches, in tip radii (1..40, default 8), falling smoothly to nothing.'),
  sign: oneOf(['attract', 'repel'], 'attract (default) pulls wet paint toward the path; repel pushes it away.'),
  override: num(0, 1, 'How much of the canvas tilt the well cancels within its reach (0..1, default 0: tilt and well add; 1: only the well acts at the path).'),
});

const UNDEAD = object('Undead paint: erase or paint over the stroke and it seeps back after a while, fainter each time, until its lives run out or it is sealed (dab, Mixer Brush, impasto, particle and bristle marks; not wet paint or tools). list_undead, advance_undead and seal_undead see, run and lay it to rest.', {
  rise: num(0.5, 60, 'Simulated seconds after the stroke is erased or covered before it seeps back (0.5..60, default 5).'),
  fade: num(0, 0.9, 'How much opacity each return loses against the stroke (0..0.9, default 0.25; 0 comes back at full strength).'),
  lives: num(1, 9, 'How many times it comes back before it rests for good (1..9, default 3; rounded).'),
  chaos: num(0, 1, 'How unevenly it seeps back, like living paint growing (0..1, default 0.5): 0 comes back as an exact copy of the stroke; higher creeps back from a few seed points in fragments that wander off the path, with thin tendrils, different on every return but the same on replay.'),
});

const INFECTION = object('Infection paint: the stroke starts an outbreak that spreads from its path through paint already on its layer as the infection clock runs, shifting the paint it reaches toward the stroke\'s colour with an uneven, branching front (chaos); bare canvas more than twice jump wide stops it (dab, Mixer Brush, impasto, particle and bristle marks; not wet paint or tools). list_infections, advance_infection and cure_infection see, run and stop it.', {
  rate: num(1, 60, 'How fast the front moves through paint, px per simulated second (1..60, default 8).'),
  jump: num(0, 12, 'How far it reaches over bare canvas from paint, px, so it crosses gaps up to twice this wide (0..12, default 2; 0 spreads only through touching paint; rounded).'),
  strength: num(0, 1, 'How far infected paint shifts toward the stroke\'s colour (0..1, default 0.75; 1 turns it the stroke\'s colour).'),
  reach: num(8, 1000, 'How far from the stroke\'s path it spreads before it stops, px (8..1000, default 300; rounded).'),
  chaos: unit('How unevenly it grows, like a living culture (0..1, default 0.5): 0 is a smooth front that recolours caught paint evenly; higher sends fingers ahead through some paint, branches round other patches and leaves pockets that are caught later, so caught strokes go mottled before they are covered. rate is then the pace through the slowest paint (fingers run up to 1 + 3 x chaos times faster). Seeded by the stroke, so replays match; by reach it has caught the same paint as with 0.'),
});

const WEATHERING = object('Weathering paint: the paint goes where the surface under it lets it, as model washes, dry-brushing and rust do, read from the layer\'s thick paint before the stroke: recess keeps it to hollows, ridge to raised edges, metal to metallic paint; each pixel keeps the product of (1 - w + w x share). On a flat layer recess and ridge paint has nowhere to go (paint_stroke reports weathering.kept). Dab, Mixer Brush, particle and bristle marks on pixel layers; not wet or thick paint or tools.', {
  recess: unit('How much the paint keeps to recesses, lower than the paint around them (0..1, default 1; 1 lays it only in hollows).'),
  ridge: unit('How much it keeps to ridges and raised edges (0..1, default 0; 1 lays it only on ridges, like dry-brushing).'),
  metal: unit('How much it keeps to metallic paint (0..1, default 0; 1 lays it only on metal, like rust).'),
});

const ELASTIC = object('Elastic paint: the stroke stays springy after the pen lifts, a chain along its path pulling toward straight between its pins and settling as the elastic clock runs; it must be painted on a stroke layer (add_layer type strokes), which redraws it as it moves (dab, Mixer Brush, particle and bristle marks; not wet or thick paint or tools). list_elastic, pluck_elastic, advance_elastic and cure_elastic see, pluck, run and stop it.', {
  tension: num(0.05, 1, 'How hard the stroke pulls toward straight (0.05..1, default 0.4; 1 snaps straight in about a second).'),
  damping: num(0.01, 1, 'How quickly it settles (0.01..1, default 0.25; low values ring for a long time).'),
  pins: oneOf(['ends', 'start', 'none'], 'Which ends are held: ends (both, default; it straightens between them), start (the end swings free) or none (it straightens without being held).'),
});

const SHY = object('Shy paint: a later stroke that comes within reach makes the part of the stroke nearest it flinch away, bending its paint away there in the same undo step while parts further than falloff stay put (dab, Mixer Brush, particle and bristle marks; not wet or thick paint or tools). paint_stroke reports the moves (shyMoves); list_shy and calm_shy see and calm them.', {
  reach: num(4, 120, 'How far away it notices a stroke, px from its edge (4..120, default 24).'),
  speed: num(1, 40, 'The most its nearest part retreats from one stroke, px; the nearer the stroke, the further (1..40, default 8).'),
  recover: num(0, 1, 'The fraction of the way home it creeps back each time a later stroke leaves it alone (0..1, default 0: it stays where it fled).'),
  afraid: oneOf(['cursor', 'paint', 'both'], 'What it shrinks from: cursor (the pen path of any later stroke, any layer), paint (paint a later mark stroke lays on its layer, measured from that paint\'s edge) or both (default).'),
  falloff: num(8, 400, 'How far one flinch spreads along the stroke, px from its point nearest the stroke that scared it (8..400, default 48): the move fades smoothly to nothing there, so the stroke bends away and its far parts stay put. Never less than twice the move, so the paint stays joined. Large values move a short stroke almost as one piece.'),
});

const TIME = object('Time paint: an eraser that brings the layer back to how it looked depth undo steps ago where it passes, instead of taking paint away (a local undo; eraser tools only, kind tool and tool eraser). It reaches back only as far as the editor\'s undo history; the stroke result reports time { depth, reached, before }. Wet paint and stroke layers refuse it.', {
  depth: num(1, 50, 'How many undo steps back it brings the layer (1..50, default 5; rounded).'),
  pressure: { type: 'boolean', description: 'Whether pressure scales the depth, so a light touch goes back less and a firm one the full depth (default true).' },
});

const SOLID: JsonSchema = {
  type: 'string',
  pattern: '^(#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})|rgba?\\(\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*(,\\s*(0|1|0?\\.\\d+)\\s*)?\\))$',
  description: 'A solid colour: #rrggbb, #rrggbbaa or rgba(r, g, b, a).',
};

const DUAL: JsonSchema = object('A colour for each colour scheme; the host picks one when the stroke starts and records it.', { light: SOLID, dark: SOLID }, ['light', 'dark']);

const EFFECT: JsonSchema = object(
  'Effect paint: the brush paints an effect (search_effects).',
  {
    type: { type: 'string', const: 'effect', description: 'Always "effect".' },
    effect: { type: 'string', minLength: 1, description: 'The effect id.' },
    provider: { type: 'string', description: "The provider's id when it was chosen." },
    values: { type: 'object', description: 'Every control value (number, string, boolean or a number list).' },
    time: { type: 'number', minimum: 0, description: 'Which moment of an animated effect, ms.' },
    map: object(
      'Lay the effect along each stroke instead of fixing it to the canvas.',
      {
        by: { type: 'string', const: 'stroke', description: 'Always "stroke".' },
        length: num(16, 4096, 'Strip length: px of stroke per repeat of the effect.'),
        repeat: oneOf(['repeat', 'mirror', 'clamp'], 'Past the strip end: start again, run back or hold.'),
      },
      ['by', 'length', 'repeat'],
    ),
    live: bool('On a stroke layer the stroke keeps playing the effect.'),
  },
  ['type', 'effect', 'provider', 'values', 'time'],
);

const PAINT: JsonSchema = {
  description: 'A colour a brush can carry: a solid colour, a light / dark pair, a gradient or effect paint.',
  anyOf: [SOLID, DUAL, PAINT_GRADIENT_JSON_SCHEMA as unknown as JsonSchema, EFFECT],
};

const COLOUR = object("The brush's colours. The user's colour still wins unless own is set.", {
  default: {
    ...PAINT,
    description: "The colour the brush starts with. A gradient is always painted (its paint / secondary stops take the user's colours); a solid colour or effect paint is suggested to the host.",
  },
  palette: { type: 'array', maxItems: MAX_BRUSH_PALETTE, items: PAINT, description: `Up to ${MAX_BRUSH_PALETTE} suggested colours.` },
  own: bool('The brush always paints its own colour (a rainbow marker); default false.'),
});

/** JSON Schema of a `Brush`. */
export const BRUSH_JSON_SCHEMA: JsonSchema = object(
  'A brush made of facets. Only id, name, kind and tip.shape are required; every other field takes the default for its engine.',
  {
    id: { type: 'string', pattern: BRUSH_ID.source, description: 'Library id: lowercase letters, digits and dashes, up to 64 characters.' },
    name: { type: 'string', minLength: 1, maxLength: 80, description: 'Display name.' },
    description: { type: 'string', maxLength: 500, description: 'What the brush is for, in a sentence.' },
    tags: { type: 'array', maxItems: 16, uniqueItems: true, items: { type: 'string', pattern: BRUSH_WORD.source, description: 'A tag: lowercase letters, digits and dashes.' }, description: 'Search tags.' },
    kind: oneOf(BRUSH_KINDS, 'mark: lays a material (see medium); tool: works on paint already down (see tool).'),
    medium: oneOf(BRUSH_MEDIA, 'Marks: what it lays. paint (dry, wet or thick), ink, dry (pencil, pastel, charcoal) or spray (airbrush). Descriptive: the tip, marks and behaviour decide how it renders.'),
    variety: { type: 'string', pattern: BRUSH_WORD.source, description: 'What kind of the medium: oil, watercolor, gouache, pencil, pastel, charcoal, airbrush, marker, highlighter… A wet brush whose variety is watercolor, gouache or oil paints that medium.' },
    family: oneOf(
      PAINT_FAMILIES,
      'Marks: what the paint does, for grouping a library by family instead of medium: dry, ink, wet, thick, metallic, spray, glow (light paint), iridescent, strands (hair, fur, curls, ribbons), stickers, living (grows or mutates), ethereal (ghost, invisible), volatile (antimatter, vortices) or reactive (heat, magnets). Default: derived from the other facets. Tools have none.',
    ),
    tool: oneOf(
      BRUSH_TOOLS,
      'Tools: eraser removes paint; blender mixes the colours under the tip; smudge drags paint along; water lays clear water (lifts dried paint with behaviour.wet.rewet); dryer dries wet paint; blow pushes water along; blot takes wet paint up; wet-blend evens out wet pigment; wet-drag drags wet paint; knife scrapes and spreads thick paint already down without adding any (behaviour.thick.drag sets how far it carries).',
    ),
    tip: TIP,
    marks: { description: 'How the tip is laid along the path (default continuous): continuous dabs, a scatter of spray droplets, particles, objects (editable stickers), antimatter (detonations that invert, scorch and destroy paint across every visible layer), a scraper blade that cuts down through layers, vortex (winds surrounding paint into a vortex of the drawn shape), ripple (damped concentric water-refraction ripples outward through existing paint), or portal (makes a portal that strokes pass through to the other portals).', oneOf: [CONTINUOUS, SCATTER, PARTICLES, OBJECTS, ANTIMATTER, SCRAPER, VORTEX, RIPPLE, PORTAL] },
    dynamics: DYNAMICS,
    behaviour: BEHAVIOUR,
    light: LIGHT,
    fluorescence: FLUORESCENCE,
    thermochromic: THERMOCHROMIC,
    photochromic: PHOTOCHROMIC,
    hydrochromic: HYDROCHROMIC,
    phosphor: PHOSPHOR,
    marbling: MARBLING,
    iridescence: IRIDESCENCE,
    glitter: GLITTER,
    puff: PUFF,
    encaustic: ENCAUSTIC,
    flock: FLOCK,
    ghost: GHOST,
    mutation: MUTATION,
    ferro: FERRO,
    motion: MOTION,
    livePatterns: LIVE_PATTERNS,
    culture: CULTURE,
    echo: ECHO,
    gravity: GRAVITY,
    undead: UNDEAD,
    shy: SHY,
    infection: INFECTION,
    elastic: ELASTIC,
    weathering: WEATHERING,
    time: TIME,
    colour: COLOUR,
  },
  ['id', 'name', 'kind', 'tip'],
);

/** The facet schemas, for tools that take one facet. */
export const BRUSH_FACET_SCHEMAS = {
  tip: TIP,
  tipGrain: TIP_GRAIN,
  marks: { continuous: CONTINUOUS, scatter: SCATTER, particles: PARTICLES, objects: OBJECTS, antimatter: ANTIMATTER, scraper: SCRAPER, vortex: VORTEX, ripple: RIPPLE, portal: PORTAL },
  dynamics: DYNAMICS,
  behaviour: BEHAVIOUR,
  light: LIGHT,
  fluorescence: FLUORESCENCE,
  thermochromic: THERMOCHROMIC,
  photochromic: PHOTOCHROMIC,
  hydrochromic: HYDROCHROMIC,
  phosphor: PHOSPHOR,
  marbling: MARBLING,
  iridescence: IRIDESCENCE,
  glitter: GLITTER,
  puff: PUFF,
  encaustic: ENCAUSTIC,
  flock: FLOCK,
  ghost: GHOST,
  mutation: MUTATION,
  ferro: FERRO,
  motion: MOTION,
  livePatterns: LIVE_PATTERNS,
  culture: CULTURE,
  echo: ECHO,
  gravity: GRAVITY,
  undead: UNDEAD,
  shy: SHY,
  infection: INFECTION,
  elastic: ELASTIC,
  weathering: WEATHERING,
  time: TIME,
  colour: COLOUR,
  paint: PAINT,
} as const;
