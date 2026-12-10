/**
 * Gravity well tools (#840): list the wells gravity-paint strokes laid, retune or move one, and
 * remove (cure) them. Wells are laid by painting with a brush that has the `gravity` facet
 * (`paint_stroke` / `stroke_path`, whose results return the well); advance_wet_paint lets the water
 * respond.
 */

import type { PaintAgentTool } from './hosted';
import type { PaintEditorController } from './controller';
import { MAX_GRAVITY_WELLS, type GravitySign } from './gravity';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const UPDATE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const REMOVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;
const EMPTY = { type: 'object', properties: {}, additionalProperties: false } as const;
const COORDS = ['wells[].bounds', 'wells[].points[]'];

export function createGravityTools(c: PaintEditorController): PaintAgentTool[] {
  return [
    {
      name: 'list_gravity_wells',
      title: 'List gravity wells',
      description: `Lists the gravity wells on the canvas in the order they were laid (strokes with a gravity brush: gravity-well, antigravity-well, heavy-wash): each one's id (g1, g2, …), layerId, mass (0..1), reach (px), sign (attract or repel), override (0..1: how much of the tilt it cancels within its reach), bounds of its pull and path points (px). Wells pull only wet paint on their own layer; a colourless well is invisible in renders. Also returns how many more can be laid (at most ${MAX_GRAVITY_WELLS}). Changes nothing.`,
      inputSchema: EMPTY,
      annotations: { title: 'List gravity wells', ...READ },
      coordinates: { in: [], out: COORDS },
      handler: () => {
        const wells = c.listGravityWells();
        return { wells, remaining: Math.max(0, MAX_GRAVITY_WELLS - wells.length) };
      },
    },
    {
      name: 'update_gravity_well',
      title: 'Update gravity well',
      description: 'Retunes or moves one gravity well by id from list_gravity_wells: any of mass, reach, sign and override, and dx / dy to move its path. Everything is checked before anything changes. The water responds as wet time passes (advance_wet_paint). One undo step. Returns the well as it is now.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Gravity well id from list_gravity_wells (g1, g2, …).' },
          mass: { type: 'number', minimum: 0, maximum: 1, description: 'Strength of the pull at the path, 0..1 (default: unchanged).' },
          reach: { type: 'number', minimum: 2, maximum: 2000, description: 'How far the pull reaches, px, 2..2000 (default: unchanged).' },
          sign: { type: 'string', enum: ['attract', 'repel'], description: 'attract pulls wet paint toward the path; repel pushes it away (default: unchanged).' },
          override: { type: 'number', minimum: 0, maximum: 1, description: 'How much of the canvas tilt the well cancels within its reach, 0..1 (default: unchanged).' },
          dx: { type: 'number', minimum: -10000, maximum: 10000, description: 'Move the path right by this many px (default 0).' },
          dy: { type: 'number', minimum: -10000, maximum: 10000, description: 'Move the path down by this many px (default 0).' },
        },
        required: ['id'],
        additionalProperties: false,
      },
      annotations: { title: 'Update gravity well', ...UPDATE },
      coordinates: { in: [], out: ['bounds', 'points[]'] },
      handler: ({ id, mass, reach, sign, override, dx, dy }) =>
        c.updateGravityWell(id as string, { mass: mass as number | undefined, reach: reach as number | undefined, sign: sign as GravitySign | undefined, override: override as number | undefined, dx: dx as number | undefined, dy: dy as number | undefined }),
    },
    {
      name: 'remove_gravity_wells',
      title: 'Remove gravity wells',
      description: 'Removes (cures) gravity wells by id from list_gravity_wells; every id is checked before any is removed. Wet paint stays where it has flowed to. One undo step. Returns the removed ids and the wells left.',
      inputSchema: {
        type: 'object',
        properties: {
          ids: { type: 'array', minItems: 1, items: { type: 'string', description: 'Gravity well id from list_gravity_wells.' }, description: 'The wells to remove (at least one).' },
        },
        required: ['ids'],
        additionalProperties: false,
      },
      annotations: { title: 'Remove gravity wells', ...REMOVE },
      coordinates: { in: [], out: COORDS },
      handler: ({ ids }) => c.removeGravityWells(ids as string[]),
    },
  ];
}
