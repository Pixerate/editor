import { readFileSync } from "node:fs";
import path from "node:path";
import { BRUSH_HOSTS, BRUSH_TYPES, type BrushHost, type BrushType, type EvalTask, type FacetCheck, type TaskMode } from "./types.ts";

/**
 * A colour test for `$expr` checks: `r`, `g`, `b` are 0–255. The value is `#rrggbb`, or a light /
 * dark pair, whose light side (the colour on the paper the request means) is tested.
 */
const colour = (test: string): FacetCheck["expect"] => ({
  $expr: `((c) => typeof c === 'string' && /^#[0-9a-f]{6}/i.test(c) && (([r, g, b]) => ${test})([1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16))))(v && typeof v === 'object' ? v.light : v)`,
});
const defaultColour = (why: string, test: string): FacetCheck => ({ why, expect: { brush: { colour: { default: colour(test) } } } });

type Scratch = Omit<EvalTask, "mode" | "brushId"> & { brushId?: string };

/**
 * Scratch tasks: one or two per brush type, mostly in the paint editor, and a few for the hosts
 * that render less (canvas, vector, image). Each brief is a person's request; `checks` are what it
 * plainly asks for; `solution` is one good answer (the oracle replays it, and the tests prove the
 * checks pass after it).
 */
const SCRATCH: Scratch[] = [
  {
    id: "dry-graphite-4b",
    type: "dry",
    host: "paint",
    brief: "Make me a soft 4B graphite pencil for sketching: it should get darker the harder I press, widen when I tilt the pen, and catch the tooth of the paper.",
    checks: [
      { why: "a pencil", expect: { brush: { medium: "dry", variety: "pencil" } } },
      { why: "catches the paper grain", expect: { brush: { behaviour: { grain: { $min: 0.6 } } } } },
      { why: "darker with pressure", expect: { brush: { dynamics: { pressureOpacity: true } } } },
      { why: "widens with tilt", expect: { brush: { dynamics: { tiltSize: { $min: 0.3 } } } } },
    ],
    solution: [
      { tool: "list_brush_presets", args: { variety: "pencil" } },
      { tool: "create_brush", args: { id: "graphite-4b", name: "4B graphite", basedOn: "pencil-6b", behaviour: { grain: 0.75 } } },
      { tool: "preview_brush", args: { id: "graphite-4b" } },
    ],
  },
  {
    id: "dry-conte-canvas",
    type: "dry",
    host: "canvas",
    brief: "I draw sketchy brushed strokes on the canvas. Give me a rust-red Conté crayon: chunky, very grainy, with a slightly ragged edge.",
    checks: [
      { why: "a dry medium", expect: { brush: { medium: "dry" } } },
      { why: "very grainy", expect: { brush: { behaviour: { grain: { $min: 0.8 } } } } },
      { why: "chunky", expect: { brush: { tip: { size: { $min: 10 } } } } },
      defaultColour("rust red", "r > 110 && r > g + 40 && r > b + 40"),
    ],
    solution: [{ tool: "create_brush", args: { id: "conte-canvas", name: "Rust Conté", basedOn: "crayon", colour: { default: "#9a3b26" }, behaviour: { grain: 0.95 }, tip: { size: 16 }, dynamics: { sizeJitter: 0.15 } } }],
  },
  {
    id: "dry-pastel-image",
    type: "dry",
    host: "image",
    brief: "For the image editor: a soft chalk-pastel brush in off-white for adding grainy texture and highlights to photos.",
    checks: [
      { why: "a dry medium", expect: { brush: { medium: "dry" } } },
      // The image editor ignores paper grain (behaviour.grain) and tip grain: texture there comes from jitter and scatter.
      { why: "textured the way the image editor paints (jitter or scatter)", expect: { brush: { dynamics: { $expr: "['sizeJitter', 'opacityJitter', 'angleJitter', 'scatter'].some((k) => (v[k] ?? 0) >= 0.1)" } } } },
      defaultColour("off-white", "r > 225 && g > 225 && b > 215"),
    ],
    solution: [{ tool: "create_brush", args: { id: "pastel-image", name: "Off-white pastel", basedOn: "soft-pastel", colour: { default: "#f8f6f0" }, behaviour: { grain: 0 }, dynamics: { opacityJitter: 0.25, scatter: 0.08 } } }],
  },
  {
    id: "ink-dip-pen",
    type: "ink",
    host: "paint",
    brief: "A dip pen nib for calligraphy in sepia ink: hairline-thin when I move fast, swelling when I press.",
    checks: [
      { why: "an ink", expect: { brush: { medium: "ink" } } },
      { why: "thinner when fast", expect: { brush: { dynamics: { velocitySize: { $max: -0.1 } } } } },
      { why: "a fine nib", expect: { brush: { tip: { size: { $max: 10 } } } } },
      defaultColour("sepia", "r > b + 30 && r > 50 && r < 170"),
    ],
    solution: [{ tool: "create_brush", args: { id: "dip-pen", name: "Sepia dip pen", basedOn: "ink-pen", colour: { default: "#6b4423" }, dynamics: { minSize: 0.15 } } }],
  },
  {
    id: "ink-fineliner-vector",
    type: "ink",
    host: "vector",
    brief: "A 0.3 mm technical fineliner for crisp black line art in the vector editor: the same width all along, whatever the pressure.",
    checks: [
      { why: "an ink", expect: { brush: { medium: "ink" } } },
      { why: "no pressure to size", expect: { brush: { dynamics: { pressureSize: false } } } },
      { why: "a small tip", expect: { brush: { tip: { size: { $max: 5 } } } } },
      defaultColour("black", "r < 40 && g < 40 && b < 40"),
    ],
    solution: [{ tool: "create_brush", args: { id: "fineliner-vector", name: "0.3 fineliner", basedOn: "fineliner", colour: { default: "#000000" }, tip: { size: 2 }, dynamics: { pressureSize: false } } }],
  },
  {
    id: "wet-cerulean-bloom",
    type: "wet",
    host: "paint",
    brief: "A loose watercolour round for skies, in cerulean blue, that carries lots of water so washes bloom and bleed into each other.",
    checks: [
      { why: "watercolour on a wet surface", expect: { brush: { variety: "watercolor", behaviour: { surface: "wet" } } } },
      { why: "lots of water", expect: { brush: { behaviour: { wet: { water: { $min: 0.7 } } } } } },
      defaultColour("cerulean blue", "b > 120 && b > r + 50"),
    ],
    solution: [{ tool: "create_brush", args: { id: "cerulean-bloom", name: "Cerulean bloom", basedOn: "watercolor-round", colour: { default: "#2a7ab0" }, behaviour: { wet: { water: 0.85 } } } }],
  },
  {
    id: "wet-gouache-vector",
    type: "wet",
    host: "vector",
    brief: "An opaque gouache flat brush for flat poster colour in vector brushstrokes, in a warm cadmium yellow.",
    checks: [
      { why: "gouache on a wet surface", expect: { brush: { variety: "gouache", behaviour: { surface: "wet" } } } },
      { why: "a flat tip", expect: { brush: { tip: { shape: "flat" } } } },
      defaultColour("cadmium yellow", "r > 200 && g > 140 && b < 90"),
    ],
    solution: [{ tool: "create_brush", args: { id: "gouache-vector", name: "Cadmium gouache flat", basedOn: "gouache", colour: { default: "#f2b705" }, tip: { shape: "flat", roundness: 0.45, angle: 90 } } }],
  },
  {
    id: "thick-titanium-impasto",
    type: "thick",
    host: "paint",
    brief: "A heavy impasto brush that piles up ridges of buttery titanium-white oil paint with a strong gloss.",
    checks: [
      { why: "thick paint", expect: { brush: { behaviour: { surface: "thick" } } } },
      { why: "glossy", expect: { brush: { behaviour: { thick: { gloss: { $min: 0.5 } } } } } },
      defaultColour("titanium white", "r > 225 && g > 225 && b > 215"),
    ],
    solution: [{ tool: "create_brush", args: { id: "titanium-impasto", name: "Titanium impasto", basedOn: "impasto-brush", colour: { default: "#f5f3ee" }, behaviour: { thick: { gloss: 0.7 } } } }],
  },
  {
    id: "thick-sculptural-trowel",
    type: "thick",
    host: "paint",
    brief: "A heavy sculptural palette-trowel oil paint with deep cast shadows and collision creases (sculpt depth near 1) and high wet gloss.",
    checks: [
      { why: "thick impasto surface", expect: { brush: { behaviour: { surface: "thick" } } } },
      { why: "sculptural heavy depth", expect: { brush: { behaviour: { thick: { sculpt: { $min: 0.7 } } } } } },
      { why: "trowel applicator", expect: { brush: { behaviour: { thick: { applicator: "trowel" } } } } },
      { why: "wet gloss", expect: { brush: { behaviour: { thick: { gloss: { $min: 0.7 } } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "sculptural-trowel", name: "Sculptural trowel", basedOn: "heavy-impasto" } }],
  },
  {
    id: "metallic-gold-leaf",
    type: "metallic",
    host: "paint",
    brief: "Gold leaf paint: a flat brush that lays down very reflective, metallic gold.",
    checks: [
      { why: "strongly metallic", expect: { brush: { behaviour: { thick: { metallic: { $min: 0.8 } } } } } },
      defaultColour("gold", "r > 150 && g > 100 && r > b + 80 && g > b + 40"),
    ],
    solution: [{ tool: "create_brush", args: { id: "gold-leaf", name: "Gold leaf", basedOn: "metallic-paint", colour: { default: "#d4a017" } } }],
  },
  {
    id: "metallic-liquid-copper",
    type: "metallic",
    host: "paint",
    brief: "A thick reflective liquid copper paint that mirrors surrounding canvas colours with high gloss and metallic highlights.",
    checks: [
      { why: "environment reflection", expect: { brush: { behaviour: { thick: { reflection: { $min: 0.7 } } } } } },
      { why: "metallic", expect: { brush: { behaviour: { thick: { metallic: { $min: 0.8 } } } } } },
      defaultColour("copper", "r > 170 && g > 80 && g < r && b < 80"),
    ],
    solution: [{ tool: "create_brush", args: { id: "liquid-copper", name: "Liquid copper", basedOn: "liquid-metal", colour: { default: "#d97706" }, behaviour: { thick: { reflection: 0.95 } } } }],
  },
  {
    id: "spray-stencil-pink",
    type: "spray",
    host: "paint",
    brief: "A stencil spray can for street art: a hard-edged mist of fine droplets, in hot pink.",
    checks: [
      { why: "a spray of droplets", expect: { brush: { medium: "spray", marks: { kind: "scatter" } } } },
      defaultColour("hot pink", "r > 200 && b > 90 && g < 140"),
    ],
    solution: [{ tool: "create_brush", args: { id: "stencil-pink", name: "Hot pink can", basedOn: "spray-can", colour: { default: "#ff2d95" } } }],
  },
  {
    id: "glow-neon-tube",
    type: "glow",
    host: "paint",
    brief: "A neon-tube light brush for night scenes: an electric cyan core that glows onto the paper around it.",
    checks: [
      { why: "gives off light", expect: { brush: { light: { amount: { $min: 0.6 } } } } },
      defaultColour("cyan", "g > 150 && b > 150 && r < 130"),
    ],
    solution: [{ tool: "create_brush", args: { id: "neon-tube", name: "Cyan neon tube", basedOn: "neon-marker", colour: { default: "#22d3ee" } } }],
  },
  {
    id: "iridescent-beetle",
    type: "iridescent",
    host: "paint",
    brief: "A beetle-shell lacquer whose colour shifts from green to violet with the light, and shifts further the harder I press.",
    checks: [
      { why: "thin-film iridescence", expect: { brush: { iridescence: { thickness: { $min: 100 } } } } },
      { why: "pressure changes the film", expect: { brush: { iridescence: { pressureToThickness: { $min: 0.2 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "beetle", name: "Beetle lacquer", basedOn: "scarab-lacquer", iridescence: { pressureToThickness: 0.55 } } }],
  },
  {
    id: "iridescent-swirling-oil",
    type: "iridescent",
    host: "paint",
    brief: "A swirling oil-slick paint for the paint editor over a dark base: rainbow thin-film rings puddle across every stroke and settle into place after lifting the pen.",
    checks: [
      { why: "swirling oil contours", expect: { brush: { iridescence: { contour: { $min: 0.4 } } } } },
      { why: "post-stroke settling animation", expect: { brush: { iridescence: { settle: { $min: 0.5 } } } } },
      defaultColour("dark ink/oil base", "r < 60 && g < 60 && b < 75"),
    ],
    solution: [{ tool: "create_brush", args: { id: "swirling-oil", name: "Swirling oil slick", basedOn: "oil-slick", iridescence: { contour: 0.9, settle: 2.5 } } }],
  },
  {
    id: "strands-fox-fur",
    type: "strands",
    host: "paint",
    brief: "A fur brush for a fox's coat: each stroke lays many fine hairs that follow the stroke, in russet orange.",
    checks: [
      { why: "strands, not dabs", expect: { brush: { marks: { kind: "particles" } } } },
      defaultColour("russet orange", "r > 150 && r > g + 50 && g > b"),
    ],
    solution: [{ tool: "create_brush", args: { id: "fox-fur", name: "Fox fur", basedOn: "flow-fur", colour: { default: "#c2410c" } } }],
  },
  {
    id: "stickers-autumn-leaves",
    type: "stickers",
    host: "paint",
    brief: "A brush that scatters little autumn leaves along the stroke, in different sizes and keeping their own colours.",
    checks: [
      { why: "stamps as objects", expect: { brush: { tip: { shape: "stamp" }, marks: { kind: "objects" } } } },
      { why: "varied sizes", expect: { brush: { marks: { sizeJitter: { $min: 0.2 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "autumn-leaves", name: "Autumn leaves", basedOn: "sticker-leaves", marks: { kind: "objects", sizeJitter: 0.5 } } }],
  },
  {
    id: "living-lichen",
    type: "living",
    host: "paint",
    brief: "A lichen ink: after I paint it, branching fungus-like threads grow out from the stroke, glowing faintly green.",
    checks: [
      { why: "a living culture", expect: { brush: { culture: { $type: "object" } } } },
      { why: "glows", expect: { brush: { culture: { glow: { $min: 0.2 } } } } },
      defaultColour("green", "g > r && g > b"),
    ],
    solution: [{ tool: "create_brush", args: { id: "lichen", name: "Lichen ink", basedOn: "mycelial-ink", colour: { default: "#4d7c0f" }, culture: { glow: 0.5 } } }],
  },
  {
    id: "ink-ripple-pen",
    type: "ink",
    host: "paint",
    brief: "A ripple pen for the paint editor: each stroke repeats itself five times as time passes, every repeat a little fainter and shifted further to the right.",
    checks: [
      { why: "echoes", expect: { brush: { echo: { $type: "object" } } } },
      { why: "five repeats", expect: { brush: { echo: { count: { $min: 5, $max: 5 } } } } },
      { why: "drifts right", expect: { brush: { echo: { dx: { $min: 1 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "ripple-pen", name: "Ripple pen", basedOn: "echo-ink", echo: { count: 5, dx: 20, dy: 0 } } }],
  },
  {
    id: "ink-cycling-rainbow",
    type: "ink",
    host: "paint",
    brief: "A rapid-cycling rainbow marker for the paint editor: as soon as you finish a stroke, the spectrum spins rapidly through several turns before slowing down and settling onto a rainbow line.",
    checks: [
      { why: "post-stroke colour cycle duration", expect: { brush: { motion: { cycleDuration: { $min: 0.5, $max: 4 } } } } },
      { why: "spins several turns", expect: { brush: { motion: { cycleTurns: { $min: 2 } } } } },
      { why: "gradient paint source", expect: { brush: { colour: { default: { type: "gradient" } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "cycling-rainbow", name: "Cycling rainbow", basedOn: "prism-sweep", motion: { cycleDuration: 2, cycleTurns: 5 } } }],
  },
  {
    id: "volatile-drain-wash",
    type: "volatile",
    host: "paint",
    brief: "A watercolour wash for the paint editor whose own strokes pull the wet paint toward them, strongly enough to hold it against a tilted canvas.",
    checks: [
      { why: "lays gravity wells", expect: { brush: { gravity: { $type: "object" } } } },
      { why: "attracts", expect: { brush: { gravity: { sign: { $not: "repel" } } } } },
      { why: "cancels the tilt", expect: { brush: { gravity: { override: { $min: 0.5 } } } } },
      { why: "wet paint", expect: { brush: { behaviour: { surface: "wet" } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "drain-wash", name: "Drain wash", basedOn: "heavy-wash", gravity: { mass: 0.6, override: 0.8 } } }],
  },
  {
    id: "ethereal-haunting-ink",
    type: "ethereal",
    host: "paint",
    brief: "A haunting ink for the paint editor: erase it and it creeps back after about ten seconds, at full strength every time, and only gives up after its fourth return.",
    checks: [
      { why: "comes back", expect: { brush: { undead: { $type: "object" } } } },
      { why: "after about ten seconds", expect: { brush: { undead: { rise: { $min: 8, $max: 12 } } } } },
      { why: "full strength", expect: { brush: { undead: { fade: 0 } } } },
      { why: "four returns", expect: { brush: { undead: { lives: 4 } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "haunting-ink", name: "Haunting ink", basedOn: "grave-ink", undead: { rise: 10, fade: 0, lives: 4 } } }],
  },
  {
    id: "living-timid-ink",
    type: "living",
    host: "paint",
    brief: "A timid ink for the paint editor: it shies away only from the pen itself, not from paint, noticing it from about 50 px away, darting up to 20 px at a time, and drifting halfway home whenever it is left alone.",
    checks: [
      { why: "moves away", expect: { brush: { shy: { $type: "object" } } } },
      { why: "only the pen", expect: { brush: { shy: { afraid: "cursor" } } } },
      { why: "about 50 px", expect: { brush: { shy: { reach: { $min: 40, $max: 60 } } } } },
      { why: "up to 20 px", expect: { brush: { shy: { speed: { $min: 18, $max: 22 } } } } },
      { why: "halfway home", expect: { brush: { shy: { recover: { $min: 0.4, $max: 0.6 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "timid-ink", name: "Timid ink", basedOn: "wallflower", shy: { reach: 50, speed: 20, recover: 0.5, afraid: "cursor" } } }],
  },
  {
    id: "ethereal-secret-pen",
    type: "ethereal",
    host: "paint",
    brief: "A secret-message pen: the ink is invisible until the paint editor's UV blacklight shines on it, then it glows violet.",
    checks: [
      { why: "invisible fluorescent ink", expect: { brush: { fluorescence: { invisible: true } } } },
      defaultColour("violet", "b > 150 && r > 100 && g < 120"),
    ],
    solution: [{ tool: "create_brush", args: { id: "secret-pen", name: "Secret pen", basedOn: "uv-marker", colour: { default: "#a855f7" } } }],
  },
  {
    id: "ethereal-fluorescent-poster",
    type: "ethereal",
    host: "paint",
    brief: "A visible day-glo fluorescent acrylic brush for poster lettering: bright neon lime in normal daylight, not invisible ink, that also glows strongly under UV blacklight.",
    checks: [
      { why: "visible fluorescent paint", expect: { brush: { fluorescence: { amount: { $min: 0.7 }, invisible: { $not: true } } } } },
      { why: "thick acrylic body", expect: { brush: { behaviour: { surface: "thick" } } } },
      defaultColour("neon lime", "g > 200 && r > 140 && b < 90"),
    ],
    solution: [{ tool: "create_brush", args: { id: "fluorescent-poster", name: "Fluorescent poster", basedOn: "fluorescent-acrylic", colour: { default: "#ccff00" } } }],
  },
  {
    id: "volatile-tight-whirl",
    type: "volatile",
    host: "paint",
    brief: "A brush that drags the paint already on the canvas into a tight spiral of many turns where I draw.",
    checks: [
      { why: "a vortex", expect: { brush: { marks: { kind: "vortex" } } } },
      { why: "many turns", expect: { brush: { marks: { turns: { $min: 2 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "tight-whirl", name: "Tight whirl", basedOn: "vortex", marks: { kind: "vortex", turns: 4 } } }],
  },
  {
    id: "volatile-pond-ripple",
    type: "volatile",
    host: "paint",
    brief: "A water-ripple distortion brush that sends wide, glossy ripples outward across underlying paint without laying colour.",
    checks: [
      { why: "ripple marks", expect: { brush: { marks: { kind: "ripple" } } } },
      { why: "wide reach", expect: { brush: { marks: { reach: { $min: 5 } } } } },
      { why: "visible crest sheen", expect: { brush: { marks: { sheen: { $min: 0.4 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "pond-ripple", name: "Pond ripple", basedOn: "water-ripple", marks: { kind: "ripple", reach: 6, sheen: 0.55 } } }],
  },
  {
    id: "volatile-wide-portal",
    type: "volatile",
    host: "paint",
    brief: "A portal brush for the paint editor that draws wide portals, about 80 px across, so strokes into one come out of the others.",
    checks: [
      { why: "portal marks", expect: { brush: { marks: { kind: "portal" } } } },
      { why: "wide", expect: { brush: { tip: { size: { $min: 60 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "wide-portal", name: "Wide portal", basedOn: "portal-paint", tip: { size: 80 } } }],
  },
  {
    id: "reactive-heat-ink",
    type: "reactive",
    host: "paint",
    brief: "A heat-sensitive ink that paints deep green and turns bright yellow wherever the heat brush warms it.",
    checks: [
      { why: "thermochromic", expect: { brush: { thermochromic: { hotColor: colour("r > 200 && g > 170 && b < 120") } } } },
      defaultColour("deep green", "g > r + 20 && g > b && g < 140"),
    ],
    solution: [{ tool: "create_brush", args: { id: "heat-ink", name: "Green heat ink", basedOn: "thermo-ink", colour: { default: "#065f46" }, thermochromic: { hotColor: "#facc15" } } }],
  },
  {
    id: "reactive-cloud-foam",
    type: "reactive",
    host: "paint",
    brief: "An auto-puffing cloud foam brush for the paint editor: thick paint that immediately swells into pillowy, foamy ridges as soon as you finish a stroke without needing heat.",
    checks: [
      { why: "thick paint surface", expect: { brush: { behaviour: { surface: "thick" } } } },
      { why: "auto-puff enabled", expect: { brush: { puff: { instant: true } } } },
      { why: "foamy texture", expect: { brush: { puff: { foam: { $min: 0.5 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "cloud-foam", name: "Cloud foam", basedOn: "cloud-puff", puff: { foam: 0.8, instant: true } } }],
  },
  {
    id: "tool-soft-blender",
    type: "tool",
    host: "paint",
    brief: "A big, soft blending tool for smoothing pastel shading without adding any colour.",
    checks: [
      { why: "a blender tool", expect: { brush: { kind: "tool", tool: "blender" } } },
      { why: "big", expect: { brush: { tip: { size: { $min: 30 } } } } },
      { why: "soft", expect: { brush: { tip: { hardness: { $max: 0.5 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "soft-blender", name: "Soft blender", basedOn: "blender", tip: { size: 48, hardness: 0.3 } } }],
  },
  {
    id: "living-slow-rot",
    type: "living",
    host: "paint",
    brief: "A slow rot ink for the paint editor: anything it touches spreads through the paint already there at about 3 px a second, crossing gaps of up to 8 px (so 4 px over bare canvas from each side), turning the paint it reaches only halfway toward its colour, and dying out 200 px from where it was painted.",
    checks: [
      { why: "spreads through paint", expect: { brush: { infection: { $type: "object" } } } },
      { why: "about 3 px a second", expect: { brush: { infection: { rate: { $min: 2, $max: 4 } } } } },
      { why: "gaps of up to 8 px", expect: { brush: { infection: { jump: 4 } } } },
      { why: "halfway", expect: { brush: { infection: { strength: { $min: 0.4, $max: 0.6 } } } } },
      { why: "dies out at 200 px", expect: { brush: { infection: { reach: { $min: 180, $max: 220 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "slow-rot", name: "Slow rot", basedOn: "blight", infection: { rate: 3, jump: 4, strength: 0.5, reach: 200 } } }],
  },
  {
    id: "iridescent-copper-teal",
    type: "iridescent",
    host: "paint",
    brief: "A chameleon car paint for the paint editor over a near-black base: warm copper when you look straight at it, turning teal at a grazing angle, with the film the same thickness everywhere however hard I press.",
    checks: [
      { why: "a thin-film colourshift", expect: { brush: { iridescence: { $type: "object" } } } },
      { why: "copper face-on, teal grazing (solve_colourshift)", expect: { brush: { iridescence: { thickness: { $min: 690, $max: 730 }, ior: { $min: 1.85, $max: 2 } } } } },
      { why: "same thickness however hard I press", expect: { brush: { iridescence: { pressureToThickness: { $max: 0 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "copper-teal", name: "Copper teal", basedOn: "chameleon-copper-teal", iridescence: { thickness: 710, ior: 1.95, pressureToThickness: 0 } } }],
  },
  {
    id: "weathering-edge-highlight",
    type: "wet",
    host: "paint",
    brief: "A dry-brush highlighter for the paint editor, like model painters use: a pale paint that catches only the raised edges of the thick paint under it and stays out of the hollows, with a fairly broad, soft-edged tip.",
    checks: [
      { why: "reacts to the surface", expect: { brush: { weathering: { $type: "object" } } } },
      { why: "only the raised edges", expect: { brush: { weathering: { ridge: { $min: 0.8 } } } } },
      { why: "stays out of the hollows", expect: { brush: { weathering: { recess: { $max: 0.2 } } } } },
      { why: "broad", expect: { brush: { tip: { size: { $min: 16 } } } } },
      defaultColour("pale", "r + g + b > 600"),
    ],
    solution: [{ tool: "create_brush", args: { id: "edge-highlight", name: "Edge highlight", basedOn: "dry-brush-edge", colour: { default: "#f5f5f4" } } }],
  },
  {
    id: "living-guitar-string",
    type: "living",
    host: "paint",
    brief: "A guitar-string line for the paint editor: thin and hard-edged, held at both ends, pulling tight hard so it snaps straight quickly, and ringing for a long time when plucked before it settles.",
    checks: [
      { why: "stays springy", expect: { brush: { elastic: { $type: "object" } } } },
      { why: "pulls tight hard", expect: { brush: { elastic: { tension: { $min: 0.7 } } } } },
      { why: "rings for a long time", expect: { brush: { elastic: { damping: { $max: 0.1 } } } } },
      { why: "thin", expect: { brush: { tip: { size: { $max: 4 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "guitar-string", name: "Guitar string", basedOn: "rubber-band", tip: { size: 3 }, elastic: { tension: 0.9, damping: 0.05 } } }],
  },
  {
    id: "tool-undo-brush",
    type: "tool",
    host: "paint",
    brief: "An eraser that, instead of rubbing paint out, brings back what was there three steps ago wherever it passes, however hard I press, with a soft edge.",
    checks: [
      { why: "an eraser tool", expect: { brush: { kind: "tool", tool: "eraser" } } },
      { why: "turns back time", expect: { brush: { time: { $type: "object" } } } },
      { why: "three steps", expect: { brush: { time: { depth: 3 } } } },
      { why: "however hard I press", expect: { brush: { time: { pressure: false } } } },
      { why: "soft edge", expect: { brush: { tip: { hardness: { $max: 0.5 } } } } },
    ],
    solution: [{ tool: "create_brush", args: { id: "undo-brush", name: "Undo brush", basedOn: "time-eraser", time: { depth: 3, pressure: false } } }],
  },
];

/**
 * Reference tasks: a built-in preset is held out of the library, and the model sees only its
 * sample stroke. Words are added where a still stroke can't show what the brush does.
 */
const REFERENCE: { type: BrushType; host: BrushHost; preset: string; brief?: string }[] = [
  { type: "dry", host: "canvas", preset: "chalk" },
  { type: "dry", host: "image", preset: "charcoal-stick" },
  { type: "ink", host: "paint", preset: "brush-pen" },
  { type: "wet", host: "paint", preset: "watercolor-wash" },
  { type: "wet", host: "vector", preset: "gouache" },
  { type: "thick", host: "paint", preset: "paint-roller" },
  { type: "thick", host: "paint", preset: "acrylic", brief: "An everyday acrylic: opaque, so it covers the paint under it without mixing with it." },
  { type: "spray", host: "paint", preset: "airbrush" },
  { type: "glow", host: "paint", preset: "neon-marker" },
  { type: "iridescent", host: "paint", preset: "soap-film", brief: "Its colour is a thin-film shimmer that shifts with the light." },
  { type: "strands", host: "paint", preset: "hair-strands", brief: "Each stroke lays many separate fine strands that follow it, like hair; at this size they read as one streaky line." },
  { type: "stickers", host: "paint", preset: "sticker-confetti" },
  { type: "living", host: "paint", preset: "coral-ink", brief: "In wet paint, a pattern grows in it before it dries." },
  { type: "ethereal", host: "paint", preset: "ghost-gouache", brief: "A little while after it is laid, its own colour fades away." },
  { type: "volatile", host: "paint", preset: "whirlpool", brief: "It winds the paint already down around where you draw." },
  { type: "reactive", host: "paint", preset: "ferro-ink", brief: "It behaves like a magnetic liquid." },
  { type: "volatile", host: "paint", preset: "portal-paint", brief: "It lays no paint: each stroke makes a portal, and a stroke that goes into one portal comes out of the others." },
  { type: "volatile", host: "paint", preset: "gravity-well", brief: "It lays no paint: each stroke lays a well that pulls wet paint on the layer toward it." },
  { type: "iridescent", host: "paint", preset: "chameleon-magenta-green", brief: "A chameleon paint over a near-black base: magenta face-on, green at a grazing angle." },
  { type: "metallic", host: "paint", preset: "holographic-glitter", brief: "Chunky glitter whose flakes flash in rainbow colours as you tilt the view, over a dark base." },
  { type: "wet", host: "paint", preset: "grime-wash", brief: "A dark wash that runs into the hollows of thick paint and leaves the raised parts clean." },
  { type: "living", host: "paint", preset: "rubber-band", brief: "A springy line that pulls straight between its ends after you draw it, and rings when plucked." },
  { type: "living", host: "paint", preset: "contagion", brief: "As time passes, it spreads from the stroke through any paint it touches and turns it green; bare canvas stops it." },
  { type: "living", host: "paint", preset: "wallflower", brief: "Paint close to a stroke of it and the stroke moves away from the new one." },
  { type: "ethereal", host: "paint", preset: "grave-ink", brief: "Erase it or paint over it and it seeps back a few seconds later, fainter each time." },
  { type: "ink", host: "paint", preset: "echo-ink", brief: "As time passes, each stroke repeats itself a few times, fainter and drifting down and to the right." },
  { type: "tool", host: "paint", preset: "time-eraser", brief: "Where it passes, the layer comes back to how it looked a few undo steps ago; press harder to go further back." },
  { type: "tool", host: "paint", preset: "smudge", brief: "It works on paint already down rather than laying any." },
];

const scratch = (t: Scratch): EvalTask => ({ ...t, mode: "scratch", brushId: t.brushId ?? t.id.replace(/^[a-z]+-/, "") });
const reference = (r: (typeof REFERENCE)[number]): EvalTask => ({
  id: `ref-${r.preset}${r.host === "paint" ? "" : `-${r.host}`}`,
  type: r.type,
  mode: "reference",
  host: r.host,
  brushId: "my-brush",
  brief: r.brief ?? "",
  reference: { preset: r.preset },
});

export const BUILTIN_TASKS: readonly EvalTask[] = [...SCRATCH.map(scratch), ...REFERENCE.map(reference)];

/** Tasks from a JSON file: an array of tasks (see tasks/custom.example.json), checked. */
export function loadTaskFile(file: string): EvalTask[] {
  const raw = JSON.parse(readFileSync(path.resolve(file), "utf8")) as unknown;
  if (!Array.isArray(raw)) throw new Error(`${file} must hold an array of tasks.`);
  const tasks = raw.map((t, i) => {
    const where = `${file}: task ${i + 1}`;
    if (!t || typeof t !== "object") throw new Error(`${where} is not an object.`);
    const task = t as Partial<EvalTask>;
    if (typeof task.id !== "string" || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(task.id)) throw new Error(`${where} needs a kebab-case "id".`);
    if (!BRUSH_TYPES.includes(task.type as BrushType)) throw new Error(`${where} ("${task.id}"): "type" must be one of ${BRUSH_TYPES.join(", ")}.`);
    if (!BRUSH_HOSTS.includes((task.host ?? "paint") as BrushHost)) throw new Error(`${where} ("${task.id}"): "host" must be one of ${BRUSH_HOSTS.join(", ")}.`);
    const mode: TaskMode = task.reference ? "reference" : "scratch";
    if (mode === "scratch" && !task.brief) throw new Error(`${where} ("${task.id}") needs a "brief" or a "reference": { "preset" }.`);
    return { ...task, mode, host: task.host ?? "paint", brushId: task.brushId ?? "my-brush", brief: task.brief ?? "" } as EvalTask;
  });
  const dup = tasks.find((t, i) => tasks.findIndex((o) => o.id === t.id) !== i);
  if (dup) throw new Error(`${file}: two tasks have the id "${dup.id}".`);
  return tasks;
}

/** The tasks that match every filter given (an empty filter matches all). */
export function selectTasks(tasks: readonly EvalTask[], filter: { modes?: readonly TaskMode[]; types?: readonly string[]; hosts?: readonly string[]; ids?: readonly string[] }): EvalTask[] {
  const unknown = filter.ids?.filter((id) => !tasks.some((t) => t.id === id)) ?? [];
  if (unknown.length) throw new Error(`No task ${unknown.join(", ")}; --list shows them.`);
  const badType = filter.types?.find((t) => !BRUSH_TYPES.includes(t as BrushType));
  if (badType) throw new Error(`--type takes ${BRUSH_TYPES.join(", ")}; not "${badType}".`);
  const badHost = filter.hosts?.find((h) => !BRUSH_HOSTS.includes(h as BrushHost));
  if (badHost) throw new Error(`--host takes ${BRUSH_HOSTS.join(", ")}; not "${badHost}".`);
  return tasks.filter(
    (t) =>
      (!filter.modes?.length || filter.modes.includes(t.mode)) &&
      (!filter.types?.length || filter.types.includes(t.type)) &&
      (!filter.hosts?.length || filter.hosts.includes(t.host)) &&
      (!filter.ids?.length || filter.ids.includes(t.id)),
  );
}
