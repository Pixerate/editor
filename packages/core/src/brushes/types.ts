/**
 * The brush model: one brush type made of facets people and agents can reason about (what it is,
 * its tip, how it lays marks, how it feels, what the material does, light, motion and colour).
 * Every facet but identity and tip is optional and sparse: a missing field takes the default the
 * engine has always used, so a brush stores only what makes it what it is.
 *
 * Medium and variety are descriptive (browsing, filtering). What the renderer does is decided by
 * the tip, the marks and the behaviour: `resolveEngine` derives the engine, and `resolveBrush`
 * turns a brush into the flat form the paint engine reads (`ResolvedBrush`).
 *
 * Type-only imports keep this module free of the renderers.
 *
 * Adding a facet touches far more than this file (schema, normalize, resolve, host profiles, the
 * brush editor, the engine, the Swift port and a pixel scenario): follow
 * `.claude/skills/adding-brushes/SKILL.md`.
 */

import type { ColorValue } from '../color/dual';
import type { CultureSpecies } from '../paint/culture';
import type { PaintGradientSource } from '../paint/gradient-paint';
import type { MixingModel } from '../paint/exchange';
import type { BlendMode } from '../raster/blend';
import type { BrushRotation, ImpastoTool, LivePatternKind, PaintBrush, PaintFamily, WetMediumKind } from '../paint-editor/brushes';
import type { PaintEffectPaint } from '../paint-editor/effect-paint';
import type { DotRotation, DotTextureOrder, InvertMode, ParticleKind, ParticleRender, RibbonPairs, StickerFrameMode, VortexDirection } from '../paint-editor/mark-settings';
import type { StickerRef } from '../stickers/types';

/** `mark`: lays a material; `tool`: works on paint already down (erases, blends, smudges, wets…). */
export type BrushKind = 'mark' | 'tool';
export const BRUSH_KINDS: readonly BrushKind[] = ['mark', 'tool'];

/** What a mark brush lays: wet or thick `paint`, `ink`, a `dry` medium (pencil, pastel, charcoal) or a `spray`. */
export type BrushMedium = 'paint' | 'ink' | 'dry' | 'spray';
export const BRUSH_MEDIA: readonly BrushMedium[] = ['paint', 'ink', 'dry', 'spray'];

/** What a tool does to paint already down. */
export type BrushTool = 'eraser' | 'blender' | 'smudge' | 'water' | 'dryer' | 'blow' | 'blot' | 'wet-blend' | 'wet-drag' | 'knife';
export const BRUSH_TOOLS: readonly BrushTool[] = ['eraser', 'blender', 'smudge', 'water', 'dryer', 'blow', 'blot', 'wet-blend', 'wet-drag', 'knife'];

/**
 * The tip's shape. `round`, `flat` and `chisel` are ellipses (their `roundness` and `angle` set
 * the ellipse; the name is for people); `bristle` is a tuft of bristles; `stamp` lays shaped
 * dabs: an editor stamp, a sticker, or an image source (`source:<id>`, see `brushes/sources.ts`).
 */
export type BrushTipShape = 'round' | 'flat' | 'chisel' | 'bristle' | 'stamp';
export const BRUSH_TIP_SHAPES: readonly BrushTipShape[] = ['round', 'flat', 'chisel', 'bristle', 'stamp'];

/** How the tip is laid along the path. */
export type BrushMarksKind = 'continuous' | 'scatter' | 'particles' | 'objects' | 'antimatter' | 'scraper' | 'vortex' | 'ripple' | 'portal';
export const BRUSH_MARKS_KINDS: readonly BrushMarksKind[] = ['continuous', 'scatter', 'particles', 'objects', 'antimatter', 'scraper', 'vortex', 'ripple', 'portal'];

/** What the material does on the surface: stays where it lands (`dry`), flows and dries (`wet`) or stands up in relief (`thick`). */
export type BrushSurface = 'dry' | 'wet' | 'thick';
export const BRUSH_SURFACES: readonly BrushSurface[] = ['dry', 'wet', 'thick'];

/**
 * What a `stamp` tip lays: a sticker ref `provider:id` (`editor:star`, or a host library's
 * sticker) or an image source `source:<id>` from the brush library. Objects marks take only
 * stickers (each mark stays a sticker).
 */
export type BrushStamp = StickerRef;

/**
 * How tip grain sits: `moving` rolls with the tip along the stroke (it turns with the tip, and
 * every stroke shows it the same way); `texturised` stays put on the canvas, like a texture under
 * the paint, so overlapping strokes show the same grain.
 */
export type BrushGrainMode = 'moving' | 'texturised';
export const BRUSH_GRAIN_MODES: readonly BrushGrainMode[] = ['moving', 'texturised'];

/** Mirror each dab at random across these axes of the tip. */
export type BrushFlip = 'none' | 'x' | 'y' | 'xy';
export const BRUSH_FLIPS: readonly BrushFlip[] = ['none', 'x', 'y', 'xy'];

/** Texture inside the tip (Procreate's grain source), separate from the paper grain. */
export interface BrushTipGrain {
  /** A built-in grain pattern (`rough`, `canvas`, `sanded`…) or an image source `source:<id>` (light parts are peaks). */
  source: string;
  /** Default `texturised`. */
  mode?: BrushGrainMode;
  /** Grain size: 1 is the pattern's or image's own size, 2 twice as coarse; 0.05..20 (default 1). */
  scale?: number;
  /** How much the grain takes out of the mark: 0 none .. 1 only the peaks paint (default 0.6). */
  depth?: number;
  /** Height contrast around the middle, 0..3 (default 1). */
  contrast?: number;
  /** Swap peaks and valleys (default false). */
  invert?: boolean;
}

/** The tuft of a `bristle` tip (each 0..1 unless noted). */
export interface BrushBristles {
  /** Bristles in the tuft, 3..128 (default 32). */
  count?: number;
  /** Stiff bristles follow the tip; soft ones lag and bend into curves at turns (default 0.5). */
  stiffness?: number;
  /** How far pressure spreads the tuft (default 0.5). */
  splay?: number;
  /** Each bristle's line width as a fraction of the tip size (default 0.06). */
  thickness?: number;
  /** Paint per bristle: 1 never runs dry; lower, bristles run out along the stroke (default 0.6). */
  load?: number;
  /** Random variation between bristles (default 0.4). */
  jitter?: number;
}

/** The tip: its shape and the dab it lays. */
export interface BrushTip {
  shape: BrushTipShape;
  /** Diameter in px, 1..2500 (default 20). */
  size?: number;
  /** Edge hardness 0 (soft) .. 1 (hard, default). */
  hardness?: number;
  /** Dab spacing as a fraction of the diameter, 0.01..10 (default 0.1). */
  spacing?: number;
  /** Tip angle in degrees, -360..360 (default 0). */
  angle?: number;
  /** Roundness 0.01..1: 1 round (default), lower a flat ellipse. */
  roundness?: number;
  /** Stroke opacity ceiling 0..1 (default 1). */
  opacity?: number;
  /** Build-up per dab 0..1 (default 1). */
  flow?: number;
  /** How the stroke paints onto the layer (default `normal`). */
  blend?: BlendMode;
  /** `bristle` tips: the tuft. */
  bristle?: BrushBristles;
  /** `stamp` tips: sticker or source refs (objects: any sticker, one picked at random per mark; particles: up to 4, in `marks.stampOrder`; continuous dabs: the first). */
  stamps?: BrushStamp[];
  /** Texture inside each dab (continuous and scatter marks). */
  grain?: BrushTipGrain;
}

/** Dabs laid along the path (the default). */
export interface BrushContinuousMarks {
  kind: 'continuous';
}

/** A spray: each dab lays a seeded scatter of droplets across the tip (a spray can). */
export interface BrushScatterMarks {
  kind: 'scatter';
  /** Droplets per dab, 0..1: 1 + density × 31 (default 0.5). */
  density?: number;
  /** Droplet size as a fraction of the tip size, 0.02..1 (default 0.12). */
  size?: number;
}

/** Particles that move with the pen and draw as they go (each 0..1 unless noted). */
export interface BrushParticleMarks {
  kind: 'particles';
  /** How the particles move (default `spring`). */
  physics?: ParticleKind;
  /** How they draw (default `line`). */
  render?: ParticleRender;
  /** Particles, 1..64 (default 12). */
  count?: number;
  /** Mark size as a fraction of the tip size (default 0.08). */
  size?: number;
  /** How far apart they start, as a fraction of the tip size (default 0.5). */
  spread?: number;
  /** Spring, string and elastic stiffness (default 0.4). */
  stiffness?: number;
  /** How quickly motion dies down (default 0.25). */
  damping?: number;
  /** Orbit and flow speed (default 0.5). */
  speed?: number;
  /** Pull downwards, -1 (up) .. 1 (default 0). */
  gravity?: number;
  /** Flow particles' lifetime (default 0.5). */
  life?: number;
  /** Sequence: spacing of the beads (default 0.3). */
  interval?: number;
  /** Ribbon: fill opacity between the paths (default 0.5). */
  ribbonFill?: number;
  /** Ribbon: which paths are joined (default `adjacent`). */
  ribbonPairs?: RibbonPairs;
  /** Wave: sideways swing as a fraction of the tip size (default 0: none). */
  waveAmplitude?: number;
  /** Wave: wavelength in px of pen travel, 4..2000 (default 60). */
  waveLength?: number;
  /** Wave: how far out of step the particles' waves are (default 0). */
  wavePhaseJitter?: number;
  /** Stamp tips: the stamps in turn or at random (default `sequence`). */
  stampOrder?: DotTextureOrder;
  /** Stamp tips: how each stamp turns (default `random`). */
  stampRotation?: DotRotation;
}

/** Each mark stays an editable object (a sticker) on a sticker layer (each 0..1 unless noted). */
export interface BrushObjectMarks {
  kind: 'objects';
  /** About `density × 4` marks per tip diameter of travel (default 0.4). */
  density?: number;
  /** Random size change (default 0.4). */
  sizeJitter?: number;
  /** Random turn as a fraction of ±180° (default 1). */
  rotationJitter?: number;
  /** How far from the path marks land, in tip diameters, 0..2 (default 0.5). */
  scatter?: number;
  /** Random colour change, hue and lightness (default 0.2). */
  colourJitter?: number;
  /** Animated stickers: `perform` (default) advances through the frames in real time as the stroke is drawn; `random` picks a seeded frame per mark. */
  frameMode?: StickerFrameMode;
}

/** Animated blasts that invert, scorch and destroy paint across every visible layer where the tip touches paint. */
export interface BrushAntimatterMarks {
  kind: 'antimatter';
  /** Blast size, in tip radii, 1..6 (default 2.5). */
  blastRadius?: number;
  /** Stroke travel between blasts, in tip diameters, 0.5..8 (default 2). */
  blastSpacing?: number;
  /** Paint needed under the tip to fire, 0..1 (default 0.1). */
  threshold?: number;
  /** Strength of the colour inversion in the blast core, 0..1 (default 1). */
  invert?: number;
  /** Colour inversion mode: `rgb` (default) or `oklab` (flips lightness and hue so mid-grey changes too). */
  invertMode?: InvertMode;
  /** Strength of the soot ring, 0..1 (default 0.6). */
  scorch?: number;
  /** Paint destroyed at the centre — alpha removed, 0..1 (default 0.25). */
  annihilate?: number;
  /** How many sparks fly out from each blast, 0..1 (default 0.5). */
  sparks?: number;
  /** How far sparks fly, in tip diameters, 0.5..8 (default 3). */
  sparkReach?: number;
  /** Depth of the dent on layers with relief, 0..1 (default 0.5). */
  crater?: number;
  /** Seconds a blast plays on screen, 0..2 (default 0.7; 0 shows the result at once). */
  duration?: number;
}

/** Cuts down through the paint stack, layer by layer, stopping at locked layers or the paper. */
export interface BrushScraperMarks {
  kind: 'scraper';
  /** Layers removed per full-pressure pass, 0..1 (default 0.5). */
  depth?: number;
  /** Blade edge sharpness, 0 (feathered) .. 1 (razor-sharp, default 0.7). */
  sharpness?: number;
}

/** Vortex marks: the drawn path shapes a flow field that pulls and winds surrounding paint at pen-up. */
export interface BrushVortexMarks {
  kind: 'vortex';
  /** How far it pulls from the stroke, in tip radii, 1..8 (default 3). Pressure scales the local reach. */
  reach?: number;
  /** How far paint winds around the shape, in turns, 0.25..6 (default 1.5). */
  turns?: number;
  /** How strongly paint is drawn inward toward the stroke, 0..1 (default 0.3). */
  pull?: number;
  /** Winding direction: `follow` (default: loops turn as drawn, open strokes and points turn clockwise), `cw` or `ccw`. */
  direction?: VortexDirection;
  /** How much paint colour the stroke lays before winding, 0..1 (default 0: colourless, only moves paint). */
  ink?: number;
  /** Seconds the winding animation takes on screen, 0..3 (default 1.2; 0 shows the final result at once). */
  duration?: number;
}

/** Water-ripple marks: the drawn path sends damped concentric refraction ripples outward through the paint underneath. */
export interface BrushRippleMarks {
  kind: 'ripple';
  /** How far ripples spread outward from the stroke, in tip radii, 1..12 (default 4). Pressure scales the local reach. */
  reach?: number;
  /** Refraction strength of the ripples, 0..1 (default 0.55). */
  amplitude?: number;
  /** Distance between wave crests, in tip radii, 0.3..4 (default 1.1). */
  wavelength?: number;
  /** How quickly outer rings fade out, 0..1 (default 0.45). */
  damping?: number;
  /** Liquid specular sheen on wave crests and troughs, 0..1 (default 0.35; 0 is pure colourless refraction). */
  sheen?: number;
  /** Seconds the outward-propagating ripple animation plays on screen, 0..3 (default 1.0; 0 shows the final result at once). */
  duration?: number;
}

/**
 * Portal marks (#1011): the stroke lays no paint but makes a portal, its path plus the tip width.
 * Once there are two or more, a stroke that crosses into one also paints out of all the others.
 */
export interface BrushPortalMarks {
  kind: 'portal';
}

export type BrushMarks = BrushContinuousMarks | BrushScatterMarks | BrushParticleMarks | BrushObjectMarks | BrushAntimatterMarks | BrushScraperMarks | BrushVortexMarks | BrushRippleMarks | BrushPortalMarks;

/** Pen feel. Every amount is 0 (off) .. 1 unless noted. */
export interface BrushDynamics {
  /** Pressure scales the size (default true). */
  pressureSize?: boolean;
  /** Pressure scales the opacity (default false). */
  pressureOpacity?: boolean;
  /** Position smoothing 0..0.95 (default 0). */
  smoothing?: number;
  /** Pressure smoothing 0..0.95 (default 0). */
  pressureSmoothing?: number;
  /** What turns the tip: a fixed angle, the stroke direction or the pen barrel (default `fixed`). */
  rotation?: BrushRotation;
  /** Size at zero pressure as a fraction of the full size (default 0). */
  minSize?: number;
  /** How much pressure scales flow (default 0). */
  pressureFlow?: number;
  /** Laying the pen down widens the tip, up to 2.5× (default 0). */
  tiltSize?: number;
  /** Laying the pen down flattens the tip (default 0). */
  tiltRoundness?: number;
  /** Laying the pen down lightens the mark (default 0). */
  tiltOpacity?: number;
  /** -1..1: positive grows the tip on fast strokes, negative thins it (default 0). */
  velocitySize?: number;
  /** -1..1: positive darkens fast marks, negative lightens them (default 0). */
  velocityOpacity?: number;
  /** Random size change per dab (default 0). */
  sizeJitter?: number;
  /** Random angle per dab, as a fraction of ±180° (default 0). */
  angleJitter?: number;
  /** Random opacity drop per dab (default 0). */
  opacityJitter?: number;
  /** Random offset across the stroke in diameters, 0..4 (default 0). */
  scatter?: number;
  /** Dabs laid at each spacing step, 1..16, each with its own jitter (default 1). */
  count?: number;
  /** Mirror each dab at random across these axes (default `none`): variety for image tips. */
  flip?: BrushFlip;
}

/** A Mixer Brush's paint reservoir: the brush is loaded with colour and mixes what it picks up into it. */
export interface BrushReservoir {
  /** How much paint it holds, 0..1 (default 0.5); below 1 it drains per dab. */
  load?: number;
  /** Refill with the paint colour at the start of each stroke (default true). */
  refill?: boolean;
  /** Load the current colour at all (default true; false: it only moves paint already down). */
  loadsColour?: boolean;
}

/** Paint exchange with the canvas: picking paint up and mixing it into what the brush lays. */
export interface BrushExchange {
  /** Pick-up ratio 0..1 (default 0; with a reservoir 0.5). */
  pickup?: number;
  /** Mix ratio 0..1 (default 0.5). */
  mix?: number;
  /** Keep the picked-up paint for the next stroke (default false). */
  dirty?: boolean;
  /** A reservoir makes this a Mixer Brush. */
  reservoir?: BrushReservoir;
}

/** Wet surface settings (each 0..1 unless noted). */
export interface BrushWet {
  /** The wet medium (default: the variety when it is one, else `watercolor`). */
  medium?: WetMediumKind;
  /** Water laid down (default 0.5). */
  water?: number;
  /** Pigment concentration (default 0.5). */
  pigment?: number;
  /** Body: 0 transparent .. 1 opaque (default 0). */
  body?: number;
  /** How much dried paint the water lifts again (default 0). */
  rewet?: number;
  /** Paint loading: 1 never runs out (default 1). */
  load?: number;
  /** Thinner: more transparent, runnier paint (default 0). */
  thinner?: number;
}

/** Thick (impasto) surface settings (each 0..1 unless noted). */
export interface BrushThick {
  /** What lays the paint (default `brush`). */
  applicator?: ImpastoTool;
  /** Relief per stroke (default 0.6). */
  thickness?: number;
  /** Sculptural heavy-body depth: 0 classic relief .. 1 deep cast shadows, cavity AO creases, 5×5 normals and wet clear-coat highlights (default 0). */
  sculpt?: number;
  /** Shine (default 0.4). */
  gloss?: number;
  /** Metallic highlights (default 0). */
  metallic?: number;
  /** Environment reflection strength: mirrors surrounding painted canvas and studio lighting (0..1, default 0). */
  reflection?: number;
  /** Optical Snell refraction & chromatic dispersion: bends and splits underlying paint into rainbow spectra (0..1, default 0). */
  refraction?: number;
  /** Paint loading (default 0.9). */
  load?: number;
  /** Thinner (default 0). */
  thinner?: number;
  /** Knife and brush: how much paint is dragged along (default 0.4). */
  drag?: number;
  /** Light paint: brighter rims, as on backlit glass (default 0). */
  rim?: number;
  /** Light paint: see-through middles (default 0). */
  clarity?: number;
}

/** What the material does on the surface, and how tools work. */
export interface BrushBehaviour {
  /** Default `dry`. */
  surface?: BrushSurface;
  /** Paper grain response 0 (ignores it) .. 1 (catches only the peaks), default 0. */
  grain?: number;
  /** How colours mix: `pigment` (Kubelka-Munk) or `rgb`. Default `pigment`; Mixer Brush and smudge `rgb`. */
  mixing?: MixingModel;
  exchange?: BrushExchange;
  /** `surface: 'wet'` and the wet tools. */
  wet?: BrushWet;
  /** `surface: 'thick'`. */
  thick?: BrushThick;
  /** Tools: how strongly the blender, smudge or wet tool works, 0..1 (default 0.5; smudge 0.7). */
  strength?: number;
  /** Blender: neighbourhood radius as a fraction of the tip diameter, 0..1 (default 0.35). */
  distance?: number;
  /** Smudge: share of the carried paint kept per dab, 0..1 (default 0.85). */
  length?: number;
}

/** Light the brush gives off with its colour. */
export interface BrushLight {
  /** Light per dab, 0..1 (default 0: none). */
  amount?: number;
  /** Pressure scales the light (default false). */
  pressure?: boolean;
  /** Suggested layer spill, applied when the layer has none of its own: radius 0..512 px (0 off), strength 0..2. */
  spill?: { radius?: number; strength?: number };
  /** Suggest a glow layer effect for the brush's layer (glow stays a layer effect). */
  glow?: boolean;
}

/**
 * UV-fluorescent ink: paint that emits its colour under the virtual UV blacklight (`uvLight`).
 * With `invisible: true`, the stroke lays no daylight paint and reveals only under UV.
 */
export interface BrushFluorescence {
  /** Fluorescence intensity under UV blacklight, 0..1 (default 0: none). */
  amount?: number;
  /** Invisible in normal light: lays no daylight paint and glows only under UV (default false). */
  invisible?: boolean;
}

/**
 * Thermochromic ink: paint that shifts smoothly toward `hotColor` where the canvas heat field
 * warms it past `threshold`.
 */
export interface BrushThermochromic {
  /** Colour (#rrggbb) the ink turns when heated above `threshold`. */
  hotColor?: string;
  /** Temperature 0.05..0.95 at which the colour shift is halfway (default 0.5). */
  threshold?: number;
}

/** Photochromic ink: paint that shifts smoothly toward `uvColor` while the UV light is on. */
export interface BrushPhotochromic {
  /** Colour (#rrggbb) the ink turns under UV. */
  uvColor?: string;
  /** UV light strength 0.05..0.95 at which the colour shift is halfway (default 0.3). */
  threshold?: number;
}

/** Hydrochromic ink: paint that shifts smoothly toward `wetColor` where the paper under it is wet. */
export interface BrushHydrochromic {
  /** Colour (#rrggbb) the ink turns where wet. */
  wetColor?: string;
  /** Wetness 0.05..0.95 at which the colour shift is halfway (default 0.3). */
  threshold?: number;
}

/**
 * Marbling (`marbling`, #1084): on a marbling bath (`start_marbling`), the stroke drops ink of its
 * colour along its path (`drop`) or drags the floating ink like a stylus or comb (`drag`); it lays
 * no paint of its own.
 */
export interface BrushMarbling {
  /** `drop` (default): tip-sized drops of the stroke colour along the stroke; `drag`: a stylus or comb moves the bath. */
  action?: 'drop' | 'drag';
  /** Comb teeth across the stroke, 1..40 (default 1, a stylus). */
  tines?: number;
  /** Distance between teeth in document pixels, 2..400 (default 16); for drops, the gap between drops is the tip size × spacing / 16. */
  spacing?: number;
  /** How far the ink moves per pixel the stroke travels, 0.05..3 (default 1). */
  strength?: number;
}

/** Glow-in-the-dark paint: phosphor that charges in the light and glows `color` in the dark. */
export interface BrushPhosphor {
  /** Colour (#rrggbb) it glows (default #7dff9a). */
  color?: string;
  /** How much phosphor the paint carries, 0..1 (default 0.8): how brightly it glows when charged. */
  amount?: number;
}

/** Structural colour: a thin dielectric film over the paint whose interference hue shifts with light and view angle. */
export interface BrushIridescence {
  /** Film thickness in nanometres, 100..1000 (default 400). */
  thickness?: number;
  /** How much pen pressure shifts the film thickness per dab, 0..1 (default 0). */
  pressureToThickness?: number;
  /** Refractive index of the film, 1.2..2.0 (default 1.5: soap film ~1.33, pearl ~1.53, scarab chitin ~1.65). */
  ior?: number;
  /** Swirling spatial oil-slick film thickness contours and stroke-edge meniscus, 0..1 (default 0). */
  contour?: number;
  /** Post-stroke settling duration (s) over which oil film contours flow into place, 0..10 (default 0). */
  settle?: number;
}

/** Glitter: small mirror flakes in the paint that flash where their tilt sends the light to the viewer. */
export interface BrushGlitter {
  /** How much of the surface the flakes cover, 0..1 (default 0.6). */
  amount?: number;
  /** Flake size in pixels: 1.5 (fine), 3, 6 or 10 (chunky); other values snap to the nearest (default 3). */
  size?: number;
  /** Rainbow (holographic) flakes instead of flakes in the paint's colour (default false). */
  holographic?: boolean;
}

/** Flocked velvet: a fuzzy matte pile laid in the stroke's direction, whose sheen shifts as the view tilts. */
export interface BrushFlock {
  /** Pile length, 0..1 (default 0.5): longer pile lies flatter and gives a wider, softer sheen. */
  pile?: number;
  /** How bright the sheen gets, 0..1 (default 0.6). */
  sheen?: number;
  /** How much the pile direction varies in patches, 0..1 (default 0; crushed velvet is high). */
  crush?: number;
}

/** Encaustic wax: thick paint that melts where the canvas is hot, flows and blends while molten, then sets. */
export interface BrushEncaustic {
  /** Canvas temperature at which it melts, 0.05..0.95 (default 0.4; paint_heat lays 1 at its centre). */
  melt?: number;
  /** How runny it is when molten, 0..1 (default 0.6): how fast its relief slumps and levels, and how far it runs out of its stroke onto bare paper or paint. */
  flow?: number;
  /** How much neighbouring colours mix when molten, 0..1 (default 0.5). */
  blend?: number;
}

export const PUFF_STYLES = ['porous', 'marshmallow'] as const;
export type PuffStyle = (typeof PUFF_STYLES)[number];

/** Puff paint: thick paint that swells into a raised, matte, foamy bead where the canvas is heated. */
export interface BrushPuff {
  /** How high it puffs, 0..1 (default 0.7). */
  expansion?: number;
  /** Canvas temperature at which it puffs, 0.05..0.95 (default 0.5; paint_heat lays 1 at its centre). */
  threshold?: number;
  /** How bubbly the puffed surface is, 0 (smooth) .. 1 (foamy) (default 0.5). */
  foam?: number;
  /** Puff immediately when each stroke finishes without needing heat (default false). */
  instant?: boolean;
  /** Surface style: 'porous' (default matte cellular foam) or 'marshmallow' (smooth billowing metaball domes with satin skin). */
  style?: PuffStyle;
}

/** When a ghost brush's fade starts: immediately (`immediate`, default) or once claimed by an agent (`agent`). */
export type GhostTrigger = 'immediate' | 'agent';
export const GHOST_TRIGGERS: readonly GhostTrigger[] = ['immediate', 'agent'];

/** Ghost paint: wet paint whose colour fades away after `linger` seconds, leaving only what it smeared. */
export interface BrushGhost {
  /** Seconds of simulated time before the ghost paint has fully faded, 0.5..60 (default 4). */
  linger?: number;
  /** How much the ghost paint drags and lifts the paint it passes through, 0..1 (default 0.3). */
  smear?: number;
  /** When the fade starts: `immediate` (default) or `agent` (waits until claimed by `read_mutation`). */
  trigger?: GhostTrigger;
}

/** Mutation paint: your stroke sinks away once claimed by an agent, which paints its own answer. */
export interface BrushMutation {
  /** Seconds after the last stroke before it counts as finished, 0.5..10 (default 1.5). */
  settle?: number;
  /** Seconds to wait for an agent before giving up and keeping the paint, 5..300 (default 45). */
  patience?: number;
  /** Seconds the paint takes to sink away once claimed, 0.5..10 (default 2). */
  fade?: number;
}

/** Liquid ferrofluid paint that rises into glossy Rosensweig spikes near magnets until cured. */
export interface BrushFerro {
  /** Ferrofluid per dab, 0..1 (default 0: none). */
  amount?: number;
  /** Capillary wavelength (spike-to-spike spacing) in pixels, 4..64 (default 16). */
  wavelength?: number;
  /** Critical magnetic field |B| threshold where spikes begin to rise, 0.01..0.95 (default 0.12). */
  threshold?: number;
}

/** Animation after painting. */
export interface BrushMotion {
  /** Effect paint keeps playing on stroke layers. */
  live?: boolean;
  /** Suggested playback rate, 1..60 frames per second. */
  fps?: number;
  /** Particle waves: how fast they run, 0..1 (default 0). */
  waveSpeed?: number;
  /** Post-stroke gradient colour cycle duration in seconds, 0..10 (default 0: off). */
  cycleDuration?: number;
  /** Full gradient colour cycles before settling, 0.25..20 (default 3). */
  cycleTurns?: number;
}

/**
 * Gray-Scott reaction-diffusion patterns (`spots`, `stripes`, `coral`, `maze`, `worms`) that grow
 * inside wet paint (`behaviour.surface: 'wet'`) and freeze where the paint dries.
 */
export interface BrushLivePatterns {
  /** Named Pearson feed/kill preset (`spots`, `stripes`, `coral`, `maze`, `worms`; default `spots`). */
  pattern?: LivePatternKind;
  /** Gray-Scott feed rate F, 0.01..0.1 (default from `pattern`). */
  feed?: number;
  /** Gray-Scott kill rate k, 0.03..0.08 (default from `pattern`). */
  kill?: number;
  /** Spatial scale of the pattern (diffusion multiplier), 0.5..4 (default 1). */
  scale?: number;
  /** Visual contrast of the V concentration field, 0..2 (default 1). */
  contrast?: number;
  /** Second colour (#rrggbb) that V blends the wet paint towards, or `null` to modulate pigment contrast (default `null`). */
  secondColor?: string | null;
  /** Impasto relief written to the layer's thick height map as patterns grow, 0..1 (default 0). */
  relief?: number;
}

/**
 * Echo paint (`echo`, #838): the stroke repeats after a delay, each echo smaller and fainter by
 * `decay` and moved on by the drift. Dab, Mixer Brush, particle, bristle and impasto marks.
 */
export interface BrushEcho {
  /** How many echoes follow the stroke, 1..8 (default 3). */
  count?: number;
  /** Simulated seconds between echoes, 0.1..10 (default 1). */
  delay?: number;
  /** How much size and opacity each echo loses against the one before, 0..0.9 (default 0.3). */
  decay?: number;
  /** How far each echo moves right of the one before, px, -500..500 (default 16). */
  dx?: number;
  /** How far each echo moves down from the one before, px, -500..500 (default 16). */
  dy?: number;
  /** How far each echo turns against the one before, degrees clockwise, -90..90 (default 0). */
  rotate?: number;
  /** How much each echo grows against the one before, 0.5..1.5 (default 1). */
  scale?: number;
}

/**
 * Gravity paint (`gravity`, #840): the stroke lays a gravity well along its path that pulls wet paint
 * on its layer toward it (or pushes it away), and can cancel the tilt within its reach. Dab, wet
 * paint, Mixer Brush, impasto and bristle marks; a clear tip (`tip.opacity` 0) lays only the well.
 */
export interface BrushGravity {
  /** Strength of the pull at the path, 0..1 (default 0.5); pen pressure scales it. */
  mass?: number;
  /** How far the pull reaches, in tip radii, 1..40 (default 8). */
  reach?: number;
  /** `attract` (default) pulls wet paint in; `repel` pushes it away. */
  sign?: 'attract' | 'repel';
  /** How much of the tilt the well cancels within its reach, 0..1 (default 0: tilt and well add). */
  override?: number;
}

/**
 * Undead paint (`undead`, #834): erase or paint over the stroke and it seeps back after `rise`
 * simulated seconds, fainter by `fade` each time, up to `lives` times or until it is sealed, as
 * unevenly as `chaos`. Dab,
 * Mixer Brush, impasto, particle and bristle marks; not wet paint or tools.
 */
export interface BrushUndead {
  /** Simulated seconds after it is erased or covered before it seeps back, 0.5..60 (default 5). */
  rise?: number;
  /** Opacity each return loses against the stroke, 0..0.9 (default 0.25). */
  fade?: number;
  /** How many times it comes back, 1..9 (default 3). */
  lives?: number;
  /**
   * How unevenly it seeps back, 0..1 (default 0.5): 0 returns as an exact copy of the stroke;
   * higher creeps back from a few seed points in fragments that wander off the path, with thin
   * tendrils, different on every return.
   */
  chaos?: number;
}

/**
 * Infection paint (`infection`, #831): the stroke starts an outbreak that spreads from its path
 * through paint already on its layer (crossing bare canvas only up to `jump` px from paint), shifting what it
 * reaches toward the stroke's colour, at `rate` px a simulated second (at least; with `chaos`
 * fingers run ahead and pockets are left behind, like a culture), up to `reach` px. Dab,
 * Mixer Brush, impasto, particle and bristle marks; not wet paint or tools.
 */
/**
 * Elastic paint (`elastic`, #832): the stroke stays springy after the pen lifts. It lives on a
 * stroke layer (its pixels are redrawn from its points); a chain along its path pulls toward
 * straight with `tension` and settles with `damping`, held at its `pins`. Dab, Mixer Brush,
 * particle and bristle marks; not wet or thick paint or tools.
 */
/**
 * Weathering paint (`weathering`, #861): the paint goes where the surface under it lets it, read
 * from the layer's thick paint: `recess` keeps it to hollows, `ridge` to raised edges, `metal` to
 * metallic paint (each 0..1; 1 lays it only there). Dab, Mixer Brush, particle and bristle marks
 * on pixel layers; not wet or thick paint or tools.
 */
export interface BrushWeathering {
  /** How much it keeps to recesses, 0..1 (default 1). */
  recess?: number;
  /** How much it keeps to ridges and raised edges, 0..1 (default 0). */
  ridge?: number;
  /** How much it keeps to metallic paint, 0..1 (default 0). */
  metal?: number;
}

export interface BrushElastic {
  /** How hard the stroke pulls toward straight, 0.05..1 (default 0.4). */
  tension?: number;
  /** How quickly it settles, 0.01..1 (default 0.25; low rings for a long time). */
  damping?: number;
  /** Which ends are held: both ends, the start only, or none (default `ends`). */
  pins?: 'ends' | 'start' | 'none';
}

export interface BrushInfection {
  /** How fast the front moves through paint, px per simulated second, 1..60 (default 8). */
  rate?: number;
  /** How far it reaches over bare canvas from paint, px, 0..12 (default 2): it crosses gaps up to twice this wide. */
  jump?: number;
  /** How far infected paint shifts toward the stroke's colour, 0..1 (default 0.75). */
  strength?: number;
  /** How far from the stroke's path it spreads before it stops, px, 8..1000 (default 300). */
  reach?: number;
  /**
   * How unevenly it grows, 0..1 (default 0.5): 0 a smooth front that recolours caught strokes
   * evenly; higher runs fingers ahead down some paint, branches and leaves pockets that are caught
   * later, so caught strokes go mottled before they are covered. Seeded by the stroke, so replays
   * match; by `reach` it has caught the same paint as with 0.
   */
  chaos?: number;
}

/**
 * Time paint (`time`, #829): an eraser that, instead of taking paint away, brings the layer back
 * to how it looked `depth` undo steps ago where it passes (a local undo). Eraser tools only.
 */
export interface BrushTime {
  /** How many undo steps back it brings the layer, 1..50 (default 5). */
  depth?: number;
  /** Whether pressure scales the depth, so a light touch goes back less (default true). */
  pressure?: boolean;
}

/**
 * Shy paint (`shy`, #839): a later stroke that comes within `reach` of the stroke makes the part of
 * it nearest that stroke flinch away by up to `speed` px (the pen path of any stroke, `cursor`, or
 * the paint of a mark stroke on its layer, `paint`, or both). The flinch falls off over `falloff`
 * px along the stroke, so it bends away there and its far parts stay put. With `recover` it creeps
 * back when left alone.
 * Dab, Mixer Brush, particle and bristle marks; not wet or thick paint or tools.
 */
export interface BrushShy {
  /** How far away it notices, px from its edge, 4..120 (default 24). */
  reach?: number;
  /** The most it retreats from one stroke, px, 1..40 (default 8). */
  speed?: number;
  /** The fraction of the way home it creeps back each time a stroke leaves it alone, 0..1 (default 0). */
  recover?: number;
  /** What it shrinks from: `cursor`, `paint` or `both` (default). */
  afraid?: 'cursor' | 'paint' | 'both';
  /** How far one flinch spreads along the stroke, px from its point nearest the intruder, 8..400 (default 48); beyond it the stroke stays put. */
  falloff?: number;
}

/**
 * Biopaint (`culture`): living ink that seeds spores along a brush stroke, grows outward as
 * branching threads, steers towards paint on the layer and digests what it crosses.
 */
export interface BrushCulture {
  /** Living species (default `mycelium`). */
  species?: CultureSpecies;
  /** How far a colony spreads on bare canvas in tip diameters, 1..100 (default 12). */
  reach?: number;
  /** How often threads fork, 0..1 (default 0.4). */
  branching?: number;
  /** How much threads meander, 0..1 (default 0.35). */
  wander?: number;
  /** How strongly threads steer towards paint, 0..1 (default 0.5). */
  appetite?: number;
  /** How much paint is consumed as threads cross it, 0..1 (default 0.25). */
  digest?: number;
  /** Chance a thread fuses into another thread it meets rather than deflecting, 0..1 (default 0.7). */
  fuse?: number;
  /** Thread width as a fraction of tip size, 0.02..0.5 (default 0.08). */
  thickness?: number;
  /** Bioluminescence written to `doc.light`, 0..1 (default 0). */
  glow?: number;
}

/**
 * A colour a brush can carry: a solid colour (hex, `#rrggbbaa`, `rgba()` or a light / dark
 * `DualColor`), a gradient, or effect paint.
 */
export type BrushPaint = ColorValue | PaintGradientSource | PaintEffectPaint;

/** The brush's colours. The user's colour still wins unless `own` is set. */
export interface BrushColour {
  /**
   * The colour the brush starts with. A gradient is always painted (its `paint` / `secondary`
   * stops take the user's colours); a solid colour or effect paint is suggested to the host.
   */
  default?: BrushPaint;
  /** Up to 16 suggested colours. */
  palette?: BrushPaint[];
  /** The brush always paints its own colour (a rainbow marker). */
  own?: boolean;
}

/** A brush: identity, what it is, and its facets. */
export interface Brush {
  /** Library id: lowercase letters, digits and dashes, up to 64 characters. */
  id: string;
  /** Display name, up to 80 characters. */
  name: string;
  description?: string;
  tags?: string[];
  kind: BrushKind;
  /** Marks only: what it lays. */
  medium?: BrushMedium;
  /** What kind of that medium (`oil`, `watercolor`, `pencil`, `highlighter`…): lowercase letters, digits and dashes. */
  variety?: string;
  /** Marks only: what the paint does, for grouping by family (default: derived, `resolveFamily`). */
  family?: PaintFamily;
  /** Tools only: what it does. */
  tool?: BrushTool;
  tip: BrushTip;
  marks?: BrushMarks;
  dynamics?: BrushDynamics;
  behaviour?: BrushBehaviour;
  light?: BrushLight;
  fluorescence?: BrushFluorescence;
  thermochromic?: BrushThermochromic;
  photochromic?: BrushPhotochromic;
  hydrochromic?: BrushHydrochromic;
  phosphor?: BrushPhosphor;
  marbling?: BrushMarbling;
  iridescence?: BrushIridescence;
  glitter?: BrushGlitter;
  puff?: BrushPuff;
  encaustic?: BrushEncaustic;
  flock?: BrushFlock;
  ghost?: BrushGhost;
  mutation?: BrushMutation;
  ferro?: BrushFerro;
  motion?: BrushMotion;
  livePatterns?: BrushLivePatterns;
  culture?: BrushCulture;
  echo?: BrushEcho;
  gravity?: BrushGravity;
  undead?: BrushUndead;
  shy?: BrushShy;
  time?: BrushTime;
  infection?: BrushInfection;
  elastic?: BrushElastic;
  weathering?: BrushWeathering;
  colour?: BrushColour;
}

/** The flat form the paint engine reads: every engine block, filled. */
export type ResolvedBrush = PaintBrush;
