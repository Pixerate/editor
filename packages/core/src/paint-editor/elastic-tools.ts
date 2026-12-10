/**
 * Elastic paint tools (#832): see the strokes that are still springy (each one's chain of points),
 * pluck one, run the elastic clock so they relax toward straight, and cure them so they keep their
 * shape. Elastic strokes are painted with a brush that has the `elastic` facet (rubber-band,
 * slack-line) on a stroke layer (`add_layer` type strokes, then `paint_stroke` / `stroke_path`).
 */

import type { PaintAgentTool } from './hosted';
import type { PaintEditorController } from './controller';
import { ELASTIC_PLUCK_REACH, MAX_ELASTIC_ADVANCE, MAX_ELASTIC_PLUCK } from './elastic';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const STEP = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const CURE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const EMPTY = { type: 'object', properties: {}, additionalProperties: false } as const;

export function createElasticTools(c: PaintEditorController): PaintAgentTool[] {
  return [
    {
      name: 'list_elastic',
      title: 'List elastic paint',
      description: 'Lists the elastic strokes that are still springy (each painted with an elastic brush, such as rubber-band or slack-line, on a stroke layer), in the order they were laid: each one\'s id (e1, e2, …), strokeId, layerId, tension, damping, pins (ends, start or none), state (moving or settled) and path (its chain of points {x, y}, document pixels, from the start of the stroke). Also the elastic clock. Changes nothing.',
      inputSchema: EMPTY,
      annotations: { title: 'List elastic paint', ...READ },
      coordinates: { out: ['elastic[].path[]'] },
      handler: () => c.listElastic(),
    },
    {
      name: 'pluck_elastic',
      title: 'Pluck elastic paint',
      description: `Plucks an elastic stroke: pulls its free point nearest (x, y) (within ${ELASTIC_PLUCK_REACH} px; pinned ends don't move) by (dx, dy) and lets go, so it springs back and rings as the elastic clock runs (advance_elastic). The stroke is redrawn bent there at once. One undo step. Returns the node index plucked, the stroke's new path and the changed bounds.`,
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Elastic id from list_elastic (e1, e2, …).' },
          x: { type: 'number', description: 'Where to grab, document px (x); the nearest free point of the stroke\'s path is taken.' },
          y: { type: 'number', description: 'Where to grab, document px (y).' },
          dx: { type: 'number', description: `How far to pull it across, px (positive right; the pull is at most ${MAX_ELASTIC_PLUCK} px long).` },
          dy: { type: 'number', description: `How far to pull it down, px (positive down; the pull is at most ${MAX_ELASTIC_PLUCK} px long).` },
        },
        required: ['id', 'x', 'y', 'dx', 'dy'],
        additionalProperties: false,
      },
      annotations: { title: 'Pluck elastic paint', ...STEP },
      coordinates: { in: [''], out: ['bounds', 'path[]'] },
      handler: ({ id, x, y, dx, dy }) => c.pluckElastic({ id: id as string, x: x as number, y: y as number, dx: dx as number, dy: dy as number }),
    },
    {
      name: 'advance_elastic',
      title: 'Advance elastic paint',
      description: `Moves the elastic clock on by seconds (default 1, at most ${MAX_ELASTIC_ADVANCE}) in fixed 1/30 s steps: each moving elastic stroke pulls toward straight between its pins by its tension, slows by its damping, and is redrawn along its new path; it settles when it stops moving. Not an undo step (cure_elastic keeps a shape). Strokes on locked layers wait. Returns moved (per stroke: state, path, bounds), skipped, how many are still moving, and the changed bounds.`,
      inputSchema: {
        type: 'object',
        properties: {
          seconds: { type: 'number', exclusiveMinimum: 0, maximum: MAX_ELASTIC_ADVANCE, description: `Simulated seconds to move the elastic clock on (above 0, at most ${MAX_ELASTIC_ADVANCE}; default 1).` },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Advance elastic paint', ...STEP },
      coordinates: { in: [], out: ['bounds', 'moved[].bounds', 'moved[].path[]'] },
      handler: ({ seconds }) => c.advanceElastic({ seconds: seconds as number | undefined }),
    },
    {
      name: 'cure_elastic',
      title: 'Cure elastic paint',
      description: 'Cures elastic strokes so they stop moving and keep the shape they have, as ordinary strokes on their stroke layer: ids from list_elastic (every id is checked first), or all when ids is left out. One undo step. Returns the cured ids and how many are still springy.',
      inputSchema: {
        type: 'object',
        properties: {
          ids: { type: 'array', minItems: 1, items: { type: 'string', description: 'Elastic id from list_elastic (e1, e2, …).' }, description: 'The strokes to cure (default: all of them).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Cure elastic paint', ...CURE },
      handler: ({ ids }) => c.cureElastic(ids === undefined ? {} : { ids: ids as string[] }),
    },
  ];
}
