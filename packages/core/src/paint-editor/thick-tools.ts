/**
 * Agent tools for thick paint and light: impasto strokes are painted with `paint_stroke` and an
 * impasto brush; these tools move the light, read and flatten a layer's relief, read, spill and
 * clear light paint, and switch instant drying of wet strokes.
 */

import type { PaintAgentTool, PaintOrigin } from './hosted';
import type { PaintEditorController } from './controller';
import { brushSpecialtyGuides, type BrushSpecialtyGuide } from './specialty-guides';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const SET = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const LAYER_ID = { type: 'string', description: 'Pixel layer id from list_layers (default the active layer).' } as const;

/** A guide's action arguments in host coordinates (`origin`: where document (0, 0) is on the host canvas). */
function hostedGuide(g: BrushSpecialtyGuide, origin: PaintOrigin | undefined): BrushSpecialtyGuide {
  if (!origin || (!origin.x && !origin.y)) return g;
  const at = (p: { x: number; y: number }) => ({ ...p, x: p.x + origin.x, y: p.y + origin.y });
  return {
    ...g,
    actions: g.actions.map((a) => {
      if (a.tool === 'add_magnet') return { ...a, arguments: at(a.arguments as { x: number; y: number }) };
      if (a.tool === 'paint_heat' || a.tool === 'seed_live_patterns') return { ...a, arguments: { ...a.arguments, points: (a.arguments.points as Array<{ x: number; y: number }>).map(at) } };
      return a;
    }),
  };
}

export function createPaintThickTools(c: PaintEditorController, options: { origin?: PaintOrigin } = {}): PaintAgentTool[] {
  return [
    {
      name: 'get_specialty_guides',
      title: 'Read how to use the brush’s specialty paint',
      description:
        'Reads guides for the specialty paint the active brush lays (ferro: ferrofluid, fluorescence: UV-fluorescent ink, thermochromic ink, photochromic ink (shifts under UV or sunlight), hydrochromic ink (shifts where wet), phosphor: glow-in-the-dark paint, marbling: drops and combs on a bath, iridescence: thin-film, glitter, puff paint, encaustic wax, ghost paint, mutation paint, livePatterns: reaction-diffusion), one per kind, empty for standard brushes and tools: title, howToUse (how strokes behave), status (whether the canvas is set up now: UV blacklight, room light, heat, magnets, view tilt, a mutation agent, wet time), ready (the effect shows right away) and actions, the quick setups that apply now, each with the tool to call and its arguments (set_uv_light, set_brush, set_room_light, advance_glow, start_marbling, apply_marbling_pattern, print_marbling, paint_heat, advance_heat, clear_heat, add_magnet, cure_ferrofluid, set_view_tilt, seed_live_patterns). Call it after set_brush with a specialty brush, run an action’s tool with its arguments, then call it again to check ready. Changes nothing. Returns brushId, specialties and guides.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: 'Read how to use the brush’s specialty paint', ...READ },
      handler: () => {
        const state = c.getState();
        const guides = brushSpecialtyGuides(state).map((g) => hostedGuide(g, options.origin));
        return { brushId: state.brush.id, specialties: guides.map((g) => g.kind), guides };
      },
    },
    {
      name: 'get_light',
      title: 'Read a layer’s light paint',
      description: 'Reads a layer’s light paint (laid by brushes with light.amount above 0): whether it has any, where it is (bounds, document pixels), its brightest value (peak 0..255) and its spill (radius px, strength). Changes nothing.',
      inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, additionalProperties: false },
      annotations: { title: 'Read a layer’s light paint', ...READ },
      coordinates: { out: ['bounds'] },
      handler: ({ layerId }) => c.lightOf(layerId),
    },
    {
      name: 'set_light_spill',
      title: 'Set how far a layer’s light spills',
      description: 'Sets how far a layer’s light paint spills onto the paint and paper around it, in each stroke’s own colour: radius (px, 0 turns spill off, default 24) and strength (0..2, default 1). Nothing is repainted; saved with the document, not an undo step. Returns the layer’s spill.',
      inputSchema: {
        type: 'object',
        properties: {
          layerId: LAYER_ID,
          radius: { type: 'number', minimum: 0, maximum: 512, description: 'How far the light reaches, px (0 turns spill off; default 24).' },
          strength: { type: 'number', minimum: 0, maximum: 2, description: 'How strong the spill is, 0..2 (default 1).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Set how far a layer’s light spills', ...SET },
      handler: ({ layerId, radius, strength }) => c.setLightSpill(layerId, { radius, strength }),
    },
    {
      name: 'clear_light',
      title: 'Clear a layer’s light',
      description: 'Takes a layer’s light paint away; its paint keeps its colour (and relief). One undo step. Returns whether anything was cleared.',
      inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, additionalProperties: false },
      annotations: { title: 'Clear a layer’s light', ...WRITE },
      handler: ({ layerId }) => c.clearLight(layerId),
    },
    {
      name: 'set_lighting',
      title: 'Move the light',
      description:
        'Sets where the light comes from for thick paint (impasto relief), thin-film iridescence and metallic paper: azimuth (degrees clockwise from the top of the canvas; 315 is top left), elevation (5 grazing, deep shadows .. 90 straight on, no relief), relief (0 flat .. 1 strong) and emissiveCast (0..1, how strongly visible light-paint strokes light the paper and paint around them and cast shadows from thick relief; default 0). Nothing is repainted: the relief and iridescence are lit at render time. Saved with the document, not an undo step. Returns the lighting.',
      inputSchema: {
        type: 'object',
        properties: {
          azimuth: { type: 'number', minimum: -360, maximum: 360, description: 'Light direction in degrees clockwise from the top of the canvas (default 315).' },
          elevation: { type: 'number', minimum: 5, maximum: 90, description: 'Light height above the canvas in degrees (default 40).' },
          relief: { type: 'number', minimum: 0, maximum: 1, description: 'How strongly the relief shows (default 0.7).' },
          emissiveCast: { type: 'number', minimum: 0, maximum: 1, description: 'How strongly painted light-emitting strokes cast coloured light onto the paper and paint around them, with shadows where there is relief, 0..1 (default 0).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Move the light', ...SET },
      coordinates: { out: ['point'] },
      handler: (a) => c.setLighting(a),
    },
    {
      name: 'set_point_light',
      title: 'Place or move the point light',
      description:
        'Places or moves a 3D movable point light source over the canvas at (x, y) in document pixels, lighting the paper and every visible paint layer near it: thin paint and paper brighten in its colour with distance, and thick and sculptural paint also take radial relief highlights and heightfield shadows. While it is on, the directional light drops to about a fifth, so the canvas away from it goes dark (raise radius or intensity to light more of it). Layers blended multiply, screen, darken, lighten, dodge, burn, watercolor, shadow or highlight are left unlit. Saved with the document, not an undo step. Returns the updated lighting including point.',
      inputSchema: {
        type: 'object',
        properties: {
          x: { type: 'number', description: 'Horizontal position of the point light, in document pixels.' },
          y: { type: 'number', description: 'Vertical position of the point light, in document pixels.' },
          z: { type: 'number', minimum: 12, maximum: 1000, description: 'Height above the canvas, in pixels 12..1000 (default 95).' },
          color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Point light colour (#rrggbb; default #fff5e6).' },
          intensity: { type: 'number', minimum: 0, maximum: 4, description: 'Point light brightness multiplier, 0..4 (default 1.5).' },
          radius: { type: 'number', minimum: 16, maximum: 4096, description: 'Falloff radius in pixels, 16..4096 (default 260).' },
        },
        required: ['x', 'y'],
        additionalProperties: false,
      },
      annotations: { title: 'Place or move the point light', ...SET },
      coordinates: { in: [''], out: ['point'] },
      handler: (a) => c.setPointLight(a as { x: number; y: number; z?: number; color?: string; intensity?: number; radius?: number }),
    },
    {
      name: 'clear_point_light',
      title: 'Clear the point light',
      description:
        'Removes the movable 3D point light source so the paper and paint return to the directional light at full strength. Saved with the document, not an undo step. Returns the updated lighting.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: 'Clear the point light', ...SET },
      handler: () => c.clearPointLight(),
    },
    {
      name: 'get_light_emitters',
      title: 'Read localized scene lights and emitters',
      description:
        'Reads the active movable point light (or null), the emissiveCast strength (0..1) and up to 16 localized coloured point emitters extracted from visible light-paint layers (x, y, z, radius, color, intensity, layerId). Changes nothing.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: 'Read localized scene lights and emitters', ...READ },
      coordinates: { out: ['emitters[]', 'point'] },
      handler: () => c.getLightEmitters(),
    },
    {
      name: 'set_view_tilt',
      title: 'Tilt the view angle for iridescence',
      description:
        'Tilts the viewer’s look angle for thin-film iridescence and specular highlights: x (-1 left .. 1 right, default 0) and y (-1 top .. 1 bottom, default 0). Moves the view vector, not the light, so iridescent paint (brushes with iridescence, such as scarab-lacquer, soap-film, pearl-glaze) shifts hue across the spectrum as the angle changes. Editor state (not saved with the document, not an undo step). Returns the view tilt.',
      inputSchema: {
        type: 'object',
        properties: {
          x: { type: 'number', minimum: -1, maximum: 1, description: 'Horizontal view tilt, -1 (left) .. 1 (right); default 0.' },
          y: { type: 'number', minimum: -1, maximum: 1, description: 'Vertical view tilt, -1 (top) .. 1 (bottom); default 0.' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Tilt the view angle for iridescence', ...SET },
      handler: (a) => c.setViewTilt(a),
    },
    {
      name: 'get_view_tilt',
      title: 'Read the view tilt',
      description: 'Reads the viewer’s look angle for thin-film iridescence and specular highlights: x and y in -1..1 (0, 0 is straight on). Changes nothing.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: 'Read the view tilt', ...READ },
      handler: () => c.getViewTilt(),
    },
    {
      name: 'get_relief',
      title: 'Read a layer’s relief',
      description: 'Reads a layer’s thick paint: where the relief is (bounds, layer pixels), its highest point (0..255) and the lighting. relief is null when the layer is flat. Changes nothing.',
      inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, additionalProperties: false },
      annotations: { title: 'Read a layer’s relief', ...READ },
      coordinates: { out: ['relief.bounds'] },
      handler: ({ layerId }) => ({ relief: c.reliefOf(layerId), lighting: c.getLighting() }),
    },
    {
      name: 'flatten_relief',
      title: 'Flatten thick paint',
      description: 'Removes a layer’s relief and material (gloss, metallic): the paint keeps its colour but lies flat. One undo step. Returns the layer id and whether anything was flattened.',
      inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, additionalProperties: false },
      annotations: { title: 'Flatten thick paint', ...WRITE },
      handler: ({ layerId }) => c.flattenRelief(layerId),
    },
    {
      name: 'set_instant_dry',
      title: 'Dry wet strokes at once',
      description: 'Switches instant drying: on, every wet stroke (watercolour, gouache, oil) dries as soon as it ends, in the same undo step, so strokes stay exactly where they are laid; off (default), wet paint keeps moving until it dries. Editor state. Returns instantDry.',
      inputSchema: { type: 'object', properties: { on: { type: 'boolean', description: 'true dries every wet stroke as it ends.' } }, required: ['on'], additionalProperties: false },
      annotations: { title: 'Dry wet strokes at once', ...SET },
      handler: ({ on }) => ({ instantDry: c.setInstantDry(on) }),
    },
    {
      name: 'set_uv_light',
      title: 'Set UV blacklight',
      description:
        'Switches the virtual UV blacklight (on) and sets its glow strength (0..2, default 1) and ambient daylight level (0..1, default 0.15). When on, the paper and daylight paint dim to ambient and fluorescent strokes (fluorescence.amount > 0, including invisible UV ink) glow and spill in their own colour, and photochromic ink shifts toward its uvColor once strength passes its threshold (with ambient 1 the light is sunlight: no dimming). Saved with the document, not an undo step. Returns the UV light settings and fluorescentLayerIds.',
      inputSchema: {
        type: 'object',
        properties: {
          on: { type: 'boolean', description: 'Whether the UV blacklight is switched on (default false).' },
          strength: { type: 'number', minimum: 0, maximum: 2, description: 'UV emission and spill strength, 0..2 (default 1).' },
          ambient: { type: 'number', minimum: 0, maximum: 1, description: 'How much normal daylight remains under UV, 0 (pitch dark) .. 1 (full daylight, default 0.15).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Set UV blacklight', ...SET },
      handler: (a) => ({ ...c.setUvLight(a), fluorescentLayerIds: c.fluorescentLayerIds() }),
    },
    {
      name: 'get_uv_light',
      title: 'Read UV blacklight',
      description: 'Reads the virtual UV blacklight settings (on, strength, ambient) and the ids of layers that hold UV-fluorescent ink (fluorescentLayerIds). Changes nothing.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: 'Read UV blacklight', ...READ },
      handler: () => ({ ...c.getUvLight(), fluorescentLayerIds: c.fluorescentLayerIds() }),
    },
    {
      name: 'start_marbling',
      title: 'Start a marbling bath',
      description:
        'Turns a pixel layer into a marbling bath (suminagashi): its pixels become still water of the ground colour, ready for drop_marbling_ink, comb_marbling, drag_marbling, apply_marbling_pattern or a marbling brush (Ink drop, Stylus, Comb). Ordinary brushes refuse a bath until it is printed (print_marbling). One undo step. Returns the bath: layerId, ground, operations (0), drops, combLines, dragSteps, inks, inSync.',
      inputSchema: {
        type: 'object',
        properties: {
          layerId: LAYER_ID,
          ground: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Colour (#rrggbb) of the bath water and the paper it prints on (default #f4efe4, warm white).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Start a marbling bath', ...WRITE, destructiveHint: true },
      handler: (a) => c.startMarbling({ layerId: a.layerId as string | undefined, ground: a.ground as string | undefined }),
    },
    {
      name: 'drop_marbling_ink',
      title: 'Drop ink on the bath',
      description:
        'Drops ink of one colour and radius at each point on a marbling bath (start_marbling first), in order. Each drop spreads into a disc and pushes everything already floating outward into rings, keeping its area, so dropping at the same point again and again makes concentric rings (a bullseye). One undo step. Returns the bath (operations, drops, inks, ...) and dropped.',
      inputSchema: {
        type: 'object',
        properties: {
          points: { type: 'array', minItems: 1, maxItems: 500, items: { type: 'object', properties: { x: { type: 'number', description: 'Document x in pixels.' }, y: { type: 'number', description: 'Document y in pixels.' } }, required: ['x', 'y'], additionalProperties: false }, description: 'Where to drop ink, in order (document pixels), 1..500 points.' },
          radius: { type: 'number', minimum: 1, maximum: 2000, description: 'Radius each drop spreads to, document pixels 1..2000.' },
          color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$', description: 'Ink colour, #rrggbb.' },
          layerId: LAYER_ID,
        },
        required: ['points', 'radius', 'color'],
        additionalProperties: false,
      },
      annotations: { title: 'Drop ink on the bath', ...WRITE },
      handler: (a) => c.dropMarblingInk({ points: a.points as { x: number; y: number }[], radius: a.radius as number, color: a.color as string, layerId: a.layerId as string | undefined }),
    },
    {
      name: 'comb_marbling',
      title: 'Comb the bath straight across',
      description:
        'Draws a straight comb pass across the whole marbling bath from `from` to `to`: `tines` teeth (1 is a single stylus line) `spacing` apart, centred on the line, each dragging the floating ink along the pass by its length × `strength`, less with distance (halved at `sharpness` pixels). Back-and-forth passes make get-gel and chevron patterns; a fine comb after them makes nonpareil. Exact and quick at any count. One undo step. Returns the bath and teeth (lines added).',
      inputSchema: {
        type: 'object',
        properties: {
          from: { ...{ type: 'object', properties: { x: { type: 'number', description: 'Document x in pixels.' }, y: { type: 'number', description: 'Document y in pixels.' } }, required: ['x', 'y'], additionalProperties: false }, description: 'Start of the pass (document pixels).' },
          to: { ...{ type: 'object', properties: { x: { type: 'number', description: 'Document x in pixels.' }, y: { type: 'number', description: 'Document y in pixels.' } }, required: ['x', 'y'], additionalProperties: false }, description: 'End of the pass (document pixels); the pass direction is from → to, at least 1 pixel long.' },
          tines: { type: 'integer', minimum: 1, maximum: 200, description: 'Number of teeth, 1..200 (default 1, a stylus line).' },
          spacing: { type: 'number', minimum: 1, maximum: 2000, description: 'Distance between teeth, document pixels 1..2000 (default 24).' },
          strength: { type: 'number', exclusiveMinimum: 0, maximum: 2, description: 'How far ink on a tooth moves, as a fraction of the pass length, more than 0 up to 2 (default 0.25).' },
          sharpness: { type: 'number', minimum: 0.5, maximum: 500, description: 'Distance from a tooth at which its pull halves, document pixels 0.5..500 (default 6): small is a fine, sharp tooth.' },
          layerId: LAYER_ID,
        },
        required: ['from', 'to'],
        additionalProperties: false,
      },
      annotations: { title: 'Comb the bath straight across', ...WRITE },
      handler: (a) => c.combMarbling({ from: a.from as { x: number; y: number }, to: a.to as { x: number; y: number }, tines: a.tines as number | undefined, spacing: a.spacing as number | undefined, strength: a.strength as number | undefined, sharpness: a.sharpness as number | undefined, layerId: a.layerId as string | undefined }),
    },
    {
      name: 'drag_marbling',
      title: 'Drag a stylus or comb along a path',
      description:
        'Drags a stylus (`tines` 1) or a comb held across the path (`tines` teeth `spacing` apart) along `points` through the marbling bath: ink within `reach` of a tooth moves along the path by the distance travelled × `strength`, for hearts, swirls and curls. Long paths cost more to draw than comb_marbling; use comb_marbling for straight passes. One undo step. Returns the bath and steps (drag steps added).',
      inputSchema: {
        type: 'object',
        properties: {
          points: { type: 'array', minItems: 2, maxItems: 2000, items: { type: 'object', properties: { x: { type: 'number', description: 'Document x in pixels.' }, y: { type: 'number', description: 'Document y in pixels.' } }, required: ['x', 'y'], additionalProperties: false }, description: 'The path (document pixels), 2..2000 points.' },
          tines: { type: 'integer', minimum: 1, maximum: 40, description: 'Number of teeth, 1..40 (default 1, a stylus).' },
          spacing: { type: 'number', minimum: 2, maximum: 400, description: 'Distance between teeth across the path, document pixels 2..400 (default 16).' },
          reach: { type: 'number', minimum: 2, maximum: 400, description: 'How far from a tooth the ink is pulled, document pixels 2..400 (default 12).' },
          strength: { type: 'number', minimum: 0.05, maximum: 3, description: 'How far the ink moves per pixel travelled, 0.05..3 (default 1).' },
          layerId: LAYER_ID,
        },
        required: ['points'],
        additionalProperties: false,
      },
      annotations: { title: 'Drag a stylus or comb along a path', ...WRITE },
      handler: (a) => c.dragMarbling({ points: a.points as { x: number; y: number }[], tines: a.tines as number | undefined, spacing: a.spacing as number | undefined, reach: a.reach as number | undefined, strength: a.strength as number | undefined, layerId: a.layerId as string | undefined }),
    },
    {
      name: 'apply_marbling_pattern',
      title: 'Marble a classic pattern',
      description:
        'Adds the drops and combs of a classic marbling pattern over the whole bath, with the given inks in turn: stone (scattered drops pushing each other aside), nonpareil (stone, raked back and forth, then a fine comb) or feathered (bands of ink combed through in alternating directions). The same seed gives the same pattern. Add your own drops or combs after it. One undo step. Returns the bath and added (operations added).',
      inputSchema: {
        type: 'object',
        properties: {
          pattern: { type: 'string', enum: ['stone', 'nonpareil', 'feathered'], description: 'The pattern.' },
          inks: { type: 'array', minItems: 1, maxItems: 8, items: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' }, description: 'Ink colours (#rrggbb) used in turn, 1..8 (default navy, brick, ochre and teal).' },
          seed: { type: 'integer', minimum: 0, maximum: 4294967295, description: 'Seed for where the drops fall, 0..4294967295 (default 1).' },
          layerId: LAYER_ID,
        },
        required: ['pattern'],
        additionalProperties: false,
      },
      annotations: { title: 'Marble a classic pattern', ...WRITE },
      handler: (a) => c.applyMarblingPattern({ pattern: a.pattern as 'stone', inks: a.inks as string[] | undefined, seed: a.seed as number | undefined, layerId: a.layerId as string | undefined }),
    },
    {
      name: 'get_marbling',
      title: 'Read the marbling baths',
      description: 'Lists the marbling baths (or one layer\'s): each with layerId, ground, operations, drops, combLines, dragSteps, inks (colour and drop count, most first) and inSync (false when another edit changed the layer since the bath was drawn: print it or undo that edit). Changes nothing.',
      inputSchema: { type: 'object', properties: { layerId: { type: 'string', description: 'Only this layer (from list_layers); default every bath.' } }, additionalProperties: false },
      annotations: { title: 'Read the marbling baths', ...READ },
      handler: (a) => ({ baths: c.getMarbling(a.layerId as string | undefined) }),
    },
    {
      name: 'print_marbling',
      title: 'Print the marbling',
      description: 'Lays the sheet on the bath: the pattern stays on the layer as ordinary paint and the bath ends, so other brushes can paint on it and a new bath can be started (start_marbling). One undo step. Returns layerId and operations (how many the bath held).',
      inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, additionalProperties: false },
      annotations: { title: 'Print the marbling', ...WRITE },
      handler: (a) => c.printMarbling(a.layerId as string | undefined),
    },
    {
      name: 'set_room_light',
      title: 'Set the room light',
      description:
        'Sets how much ordinary light is in the room: level 1 is lit (the default), 0 is dark. As the room dims, the paper and every paint that gives no light dim with it, so in the dark only light paint (light.amount), glow-in-the-dark paint (the phosphor brush facet) and, under the UV light, fluorescent ink show. Glow-in-the-dark paint charges in light and fades in the dark as time passes (advance_glow). Combines with set_uv_light (daylight = level x the UV ambient while UV is on). Saved with the document, not an undo step. Returns level, the glow charge (0..1), daylight (0..1, how much ordinary colour shows), glowing (0..1, how brightly phosphor glows now) and phosphorLayerIds.',
      inputSchema: {
        type: 'object',
        properties: { level: { type: 'number', minimum: 0, maximum: 1, description: 'Ordinary light in the room, 0 (dark) .. 1 (lit, default 1).' } },
        required: ['level'],
        additionalProperties: false,
      },
      annotations: { title: 'Set the room light', ...SET },
      handler: (a) => ({ ...c.setRoomLight({ level: a.level as number }), ...c.getGlow(), phosphorLayerIds: c.phosphorLayerIds() }),
    },
    {
      name: 'get_room_light',
      title: 'Read the room light',
      description: 'Reads the room light level (0 dark .. 1 lit), the glow-in-the-dark charge (0..1), daylight (0..1, how much ordinary colour shows with the UV light), glowing (0..1, how brightly phosphor glows now) and the ids of layers that hold glow-in-the-dark paint (phosphorLayerIds). Changes nothing.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: 'Read the room light', ...READ },
      handler: () => ({ ...c.getRoomLight(), ...c.getGlow(), phosphorLayerIds: c.phosphorLayerIds() }),
    },
    {
      name: 'advance_glow',
      title: 'Let time pass for glow-in-the-dark paint',
      description:
        'Lets seconds pass (0..3600, default 30) for glow-in-the-dark paint: its charge moves toward the light it sees (the room light plus three times the UV strength), charging quickly in light (half the gap per second or so in full light) and fading in the dark (to about a third of its excess per 60 s). Charge is one value for the whole painting. Time passing, not an undo step; saved with the document. Returns charge, daylight, glowing (how brightly phosphor glows now) and seconds.',
      inputSchema: {
        type: 'object',
        properties: { seconds: { type: 'number', exclusiveMinimum: 0, maximum: 3600, description: 'Seconds to let pass, more than 0 up to 3600 (default 30).' } },
        additionalProperties: false,
      },
      annotations: { title: 'Let time pass for glow-in-the-dark paint', ...WRITE },
      handler: (a) => c.advanceGlow((a.seconds as number | undefined) ?? 30),
    },
    {
      name: 'paint_heat',
      title: 'Warm or cool the canvas',
      description:
        'Applies a heat brush along points on the document’s coarse heat field (radius in document pixels, default 24; temperature 0 cools .. 1 warms, default 1). Thermochromic strokes (thermochromic.hotColor) shift smoothly toward their hot colour where local temperature crosses their threshold, wet paint under hot tiles (temperature >= 0.5) dries in place, and puff paint (the puff brush facet) puffs where the heat passes its threshold, swelling into raised matte foam for good, and encaustic wax (the encaustic brush facet) melts where the heat passes its melt point: its relief slumps and levels, neighbouring wax colours blend, and it runs out of its stroke onto the bare paper or paint around it (thinning as it spreads, further the higher its flow; on a tilted canvas, set_canvas_tilt, it gathers at its downhill edge into a few seeded drips that run downhill as opaque beads while the canvas under them stays past the melt point), ending glossier (it sets again as it cools and melts again when reheated). One undo step. Returns the heat field stats (max, mean, hotCells, bounds), any dried wet layers, puffed: the layers whose puff paint puffed (layerId, bounds in document pixels, pixels), and melted: the layers whose wax melted, each with layerId, bounds (document pixels, covering the wax that ran out), pixels (how many were molten) and ran (how many pixels with no wax the molten wax ran onto).',
      inputSchema: {
        type: 'object',
        properties: {
          points: {
            type: 'array',
            minItems: 1,
            description: 'Polyline of document positions to warm or cool along.',
            items: {
              type: 'object',
              properties: {
                x: { type: 'number', description: 'Document x in pixels.' },
                y: { type: 'number', description: 'Document y in pixels.' },
              },
              required: ['x', 'y'],
              additionalProperties: false,
            },
          },
          radius: { type: 'number', minimum: 1, maximum: 512, description: 'Heat falloff radius in document pixels, 1..512 (default 24).' },
          temperature: { type: 'number', minimum: 0, maximum: 1, description: 'Target temperature along the stroke, 0 (cool) .. 1 (hot, default 1).' },
        },
        required: ['points'],
        additionalProperties: false,
      },
      annotations: { title: 'Warm or cool the canvas', ...WRITE },
      coordinates: { in: ['points'], out: ['bounds', 'dried[].bounds', 'puffed[].bounds', 'melted[].bounds'] },
      handler: ({ points, radius, temperature }) => c.paintHeat({ points, radius, temperature }),
    },
    {
      name: 'advance_heat',
      title: 'Spread and cool heat',
      description:
        'Advances the document’s heat field by steps (1..200, default 10) of thermal diffusion and Newtonian cooling, so warm patches spread outward and fade back toward cold paint; the surface’s heat sources (set_surface heat, the hotplate surface) stay warm, so the canvas settles around them instead of going cold. Any wet paint under hot cells dries, puff paint puffs where the heat now passes its threshold (fresh puff strokes on a warm canvas puff on the next step), and encaustic wax that is still past its melt point keeps flowing, blending and running out of its stroke (more steps, further; it sets once the heat falls below its melt point). Not an undo step (time passing never is). Returns steps, the updated heat stats (max, mean, hotCells, bounds), any dried wet layers, puffed (layerId, bounds, pixels per layer that puffed) and melted (layerId, bounds, pixels and ran: the pixels with no wax it ran onto, per layer whose wax was molten).',
      inputSchema: {
        type: 'object',
        properties: {
          steps: { type: 'integer', minimum: 1, maximum: 200, description: 'Diffusion and cooling steps to run, 1..200 (default 10).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Spread and cool heat', ...SET },
      coordinates: { out: ['bounds', 'dried[].bounds', 'puffed[].bounds', 'melted[].bounds'] },
      handler: ({ steps }) => c.advanceHeat(steps),
    },
    {
      name: 'clear_heat',
      title: 'Cool the whole canvas',
      description: 'Cools the entire document heat field back to 0 at once so all thermochromic paint returns to its cold colour. One undo step when the canvas was warm. Returns { cleared }.',
      inputSchema: { type: 'object', properties: {}, additionalProperties: false },
      annotations: { title: 'Cool the whole canvas', ...WRITE },
      handler: () => c.clearHeat(),
    },
    {
      name: 'get_heat',
      title: 'Read canvas heat',
      description: 'Reads the document’s heat field stats (max, mean, hotCells, bounds), optional temperature samples (0..1) at points in document pixels, and thermochromicLayerIds. Changes nothing.',
      inputSchema: {
        type: 'object',
        properties: {
          points: {
            type: 'array',
            description: 'Optional document positions (px) at which to sample the local temperature (0..1).',
            items: {
              type: 'object',
              properties: {
                x: { type: 'number', description: 'Document x in pixels.' },
                y: { type: 'number', description: 'Document y in pixels.' },
              },
              required: ['x', 'y'],
              additionalProperties: false,
            },
          },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Read canvas heat', ...READ },
      coordinates: { in: ['points'], out: ['bounds', 'samples'] },
      handler: ({ points }) => ({ ...c.getHeat(points), thermochromicLayerIds: c.thermochromicLayerIds() }),
    },
  ];
}
