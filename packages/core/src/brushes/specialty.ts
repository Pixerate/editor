/**
 * Specialty brushes: reactive and simulated paint (ferrofluid, UV-fluorescent and thermochromic
 * ink, thin-film iridescence, glitter, ghost paint, mutation paint, live reaction-diffusion patterns) that
 * only shows its effect when the canvas environment is set up for it (magnets, the UV blacklight,
 * heat, a tilted view, an agent). `BRUSH_SPECIALTIES` describes each kind; `brushSpecialties`
 * names the kinds a facet brush has. Plain data with no renderer, so library browsers, the brush
 * editor, the paint editor's guides and other implementations (`ui.json`) share it.
 */

import type { Brush } from './types';

/** A kind of specialty paint, by the facet that makes it. */
export type BrushSpecialtyKind = 'ferro' | 'fluorescence' | 'thermochromic' | 'photochromic' | 'hydrochromic' | 'phosphor' | 'marbling' | 'iridescence' | 'glitter' | 'puff' | 'encaustic' | 'flock' | 'ghost' | 'mutation' | 'livePatterns';

/** One specialty kind, as the library browser, brush editor and guides describe it. */
export interface BrushSpecialtyInfo {
  id: BrushSpecialtyKind;
  /** Display name (`Ferrofluid`, `UV-fluorescent ink`…). */
  label: string;
  /** The library browser's sub-group heading (`Ferrofluid`, `UV-fluorescent`…). */
  group: string;
  /** One line on what the paint does, for the brush editor. */
  summary: string;
  /** How to paint with it and which canvas controls bring the effect out. */
  howToUse: string;
}

/** Every specialty kind, in the order the library, editor and guides list them. */
export const BRUSH_SPECIALTIES: readonly BrushSpecialtyInfo[] = [
  {
    id: 'ferro',
    label: 'Ferrofluid',
    group: 'Ferrofluid',
    summary: 'Lays liquid magnetic paint that magnets pull into glossy 3D spikes.',
    howToUse: 'Paint a pool of ferrofluid, then add a magnet near it: the liquid flows toward the magnet and rises into Rosensweig spikes. Move or retune magnets to reshape them, and cure the spikes to keep them as permanent relief.',
  },
  {
    id: 'fluorescence',
    label: 'UV-fluorescent ink',
    group: 'UV-fluorescent',
    summary: 'Glows in its own colour under the UV blacklight.',
    howToUse: 'Paint as usual, then switch the UV blacklight on: the room dims and fluorescent strokes glow and spill light in their colour. Invisible ink lays nothing you can see in daylight, so it only shows under UV.',
  },
  {
    id: 'thermochromic',
    label: 'Thermochromic ink',
    group: 'Thermochromic',
    summary: 'Shifts toward its hot colour where the canvas is warm.',
    howToUse: 'Paint with the ink, then warm the canvas: where the heat passes the ink’s threshold it shifts toward its hot colour. Step the heat to let it spread and cool, or cool the canvas to bring the cold colour back.',
  },
  {
    id: 'photochromic',
    label: 'Photochromic ink',
    group: 'Photochromic',
    summary: 'Ink that changes colour in the sun (under the UV light) and back again in the shade.',
    howToUse: 'Paint with it, then turn on the UV light: the ink shifts to its UV colour, and back when the light goes off. With the light\'s ambient at 1 it is sunlight, so you see the colour at full brightness; under the blacklight it shows dimmed. Paint it pale (near the paper) for marks that only appear in the sun.',
  },
  {
    id: 'hydrochromic',
    label: 'Hydrochromic ink',
    group: 'Hydrochromic',
    summary: 'Ink that changes colour where the paper is wet, and back as it dries.',
    howToUse: 'Paint with it, then brush water over it (Add water, on this layer or one above): the ink shows its wet colour wherever the paper is wet, and fades back as the water dries. Paint it pale (near the paper) for a "magic water" picture that appears when wet.',
  },
  {
    id: 'phosphor',
    label: 'Glow-in-the-dark paint',
    group: 'Glow-in-the-dark',
    summary: 'Paint that soaks up light and glows in its own colour in the dark, fading as time passes.',
    howToUse: 'Paint with it in a lit room (it charges in the light), then turn the room light off: the paint glows, with a soft halo, and everything that gives no light goes dark. Let time pass and the glow fades; turn the light (or the UV light) back on to recharge it. The Darkroom surface starts in the dark.',
  },
  {
    id: 'marbling',
    label: 'Marbling',
    group: 'Marbling',
    summary: 'Ink floating on a bath: drops spread into rings, and a stylus or comb drags them into patterns.',
    howToUse: 'Start a bath on a layer, then drop ink with an Ink drop brush: each drop pushes the rings already there outward. Drag a Stylus or Comb through the bath to feather and comb the rings, or start from a classic pattern. Print the bath when you are done to keep the pattern as paint.',
  },
  {
    id: 'iridescence',
    label: 'Thin-film iridescence',
    group: 'Iridescence',
    summary: 'A thin film whose interference colours shift with the viewing angle.',
    howToUse: 'Paint a coat, then tilt the view (or move the light, or turn on device tilt): the film’s interference colours sweep across the spectrum as the angle changes. Pressure varies the film thickness on brushes that follow it. To get a colourshift between two colours (green to purple), solve the film for them (solve_colourshift) and paint it over a dark base.',
  },
  {
    id: 'glitter',
    label: 'Glitter',
    group: 'Glitter',
    summary: 'Tiny mirror flakes in the paint that sparkle as the light or view moves.',
    howToUse: 'Paint a coat, then tilt the view (or move the light, or turn on device tilt): each flake flashes when its angle sends the light to you, so the sparkle moves across the paint. Fine flakes read as a shimmer, chunky ones as separate glints. Holographic flakes flash in rainbow colours; on thin-film iridescence the flakes take the film\'s colour shift. A dark paint under the flakes makes the flashes stand out.',
  },
  {
    id: 'puff',
    label: 'Puff paint',
    group: 'Puff paint',
    summary: 'Thick paint that swells into a raised, soft, foamy bead when you heat it.',
    howToUse: 'Paint lines or dots, then heat them (the heat brush, or a heated surface): where the heat passes the paint\'s threshold it puffs up into a matte, slightly paler foam, for good. Heat part of a stroke to puff just that part. A low threshold puffs with a little warmth; a high one needs the heat right on it.',
  },
  {
    id: 'encaustic',
    label: 'Encaustic wax',
    group: 'Encaustic wax',
    summary: 'Hot wax paint that melts, flows and blends when you heat it, then sets.',
    howToUse: 'Paint thick strokes of wax, then heat them (the heat brush, or let time pass while it is warm): where the heat passes the wax\'s melt point it goes molten, its ridges slump and level, neighbouring colours run into each other, and it ends glossier. Molten wax also runs out of its stroke onto the paper or paint around it, thinning as it goes, further the runnier it is (flow). Tilt the canvas and keep the heat on, and it gathers at its downhill edge into drips that run down as opaque beads, further the runnier it is, until they reach a cool part of the canvas. It sets as it cools, and melts again whenever you reheat it. Paint a block of colours side by side and melt them together.',
  },
  {
    id: 'flock',
    label: 'Flocked velvet',
    group: 'Flocked velvet',
    summary: 'A soft, fuzzy velvet pile whose sheen moves as you tilt the view.',
    howToUse: 'Paint strokes: the pile lies the way each stroke went. Face-on it looks deep and matte; tilt the view (or move the light, or turn on device tilt) and a soft sheen sweeps across it. Pile brushed different ways catches the light differently, so strokes painted in opposite directions show as light and dark bands, and circles make a swirl. Longer pile gives a wider, softer sheen; crushed velvet varies the direction in patches. Dark or rich colours look most like velvet.',
  },
  {
    id: 'ghost',
    label: 'Ghost paint',
    group: 'Ghost paint',
    summary: 'Wet paint that smears what it touches, then fades away.',
    howToUse: 'Drag it through wet or dried paint on the layer: it pushes and lifts that paint while its own colour shows, then its pigment fades away and only the smear stays. Invisible ink is a ghost paint with no colour of its own.',
  },
  {
    id: 'mutation',
    label: 'Mutation paint',
    group: 'Mutation paint',
    summary: 'Your stroke sinks away once an agent claims it and paints its answer.',
    howToUse: 'Paint a mark and pause: after a moment it becomes a mutation request. A connected agent claims it, your paint sinks away and the agent paints its answer. With no agent connected the stroke stays as ordinary paint.',
  },
  {
    id: 'livePatterns',
    label: 'Live patterns',
    group: 'Live patterns',
    summary: 'Reaction-diffusion patterns grow in the wet paint and freeze as it dries.',
    howToUse: 'Paint a wet wash: spots, stripes, coral, maze or worm patterns grow inside it while it is wet and freeze where it dries. Seed the pattern to start growth in a spot, and keep wet time running so it develops.',
  },
];

/** The specialty kinds a facet brush has, in `BRUSH_SPECIALTIES` order (empty for standard brushes and tools). */
export function brushSpecialties(brush: Brush): BrushSpecialtyKind[] {
  if (brush.kind === 'tool') return [];
  const has: Record<BrushSpecialtyKind, boolean> = {
    ferro: (brush.ferro?.amount ?? 0) > 0,
    fluorescence: (brush.fluorescence?.amount ?? 0) > 0,
    thermochromic: brush.thermochromic !== undefined,
    photochromic: brush.photochromic?.uvColor !== undefined,
    hydrochromic: brush.hydrochromic?.wetColor !== undefined,
    phosphor: brush.phosphor !== undefined,
    marbling: brush.marbling !== undefined,
    iridescence: brush.iridescence !== undefined,
    glitter: brush.glitter !== undefined && (brush.glitter.amount ?? 0.6) > 0,
    puff: brush.puff !== undefined && (brush.puff.expansion ?? 0.7) > 0,
    encaustic: brush.encaustic !== undefined,
    flock: brush.flock !== undefined,
    ghost: brush.ghost !== undefined,
    mutation: brush.mutation !== undefined,
    livePatterns: brush.livePatterns !== undefined && (brush.livePatterns.pattern as string | undefined) !== 'none',
  };
  return BRUSH_SPECIALTIES.map((s) => s.id).filter((id) => has[id]);
}

/** Whether a brush is a specialty brush (it has at least one `brushSpecialties` kind). */
export function isSpecialtyBrush(brush: Brush): boolean {
  return brushSpecialties(brush).length > 0;
}

/** The description of one specialty kind. */
export function brushSpecialtyInfo(kind: BrushSpecialtyKind): BrushSpecialtyInfo {
  return BRUSH_SPECIALTIES.find((s) => s.id === kind)!;
}
