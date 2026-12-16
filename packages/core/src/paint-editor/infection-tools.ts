/**
 * Infection paint tools (#831): see the outbreaks the painting watches (how far each front has gone
 * and how much paint it has turned), run the infection clock so they spread through the paint
 * already there, and cure them so they stop. Outbreaks start from strokes painted with a brush that
 * has the `infection` facet (`paint_stroke` / `stroke_path`).
 */

import type { PaintAgentTool } from './hosted';
import type { PaintEditorController } from './controller';
import { MAX_INFECTION_ADVANCE } from './infection';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const ADVANCE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const CURE = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const EMPTY = { type: 'object', properties: {}, additionalProperties: false } as const;

export function createInfectionTools(c: PaintEditorController): PaintAgentTool[] {
  return [
    {
      name: 'list_infections',
      title: 'List infection paint',
      description: 'Lists the outbreaks the painting watches (each started by a stroke painted with an infection brush: contagion, blight, or any brush with an infection facet), in the order they started: each one\'s id (i1, i2, …), strokeId, layerId, colour (what infected paint shifts toward), rate (px per simulated second), reach (px it stops at), reached (px its front has gone from the stroke\'s path, at most reach), infected (pixels it has recoloured) and state (spreading or spent; an outbreak with chaos stays spreading after reached hits reach while its late pockets are caught). Also the infection clock. Changes nothing.',
      inputSchema: EMPTY,
      annotations: { title: 'List infection paint', ...READ },
      handler: () => c.listInfections(),
    },
    {
      name: 'advance_infection',
      title: 'Advance infection paint',
      description: `Moves the infection clock on by seconds (default 1, at most ${MAX_INFECTION_ADVANCE}): each outbreak still spreading moves its front out from its stroke's path by rate px a second, only through paint on its layer (and gaps up to twice the brush's jump), and shifts the paint it reaches toward its colour. With the brush\'s chaos it grows unevenly, like a culture: fingers run ahead at rate, it branches round some paint and leaves pockets that are caught later, so caught paint is mottled for a while (seeded by the stroke, so replays match). Bare canvas stops it; paint laid later behind the front stays as it is. Not an undo step (cure_infection stops it). Outbreaks on locked or wet layers wait. Returns spread (per outbreak: reached px, infected pixels this time, bounds), skipped, how many are still spreading, and the changed bounds.`,
      inputSchema: {
        type: 'object',
        properties: {
          seconds: { type: 'number', exclusiveMinimum: 0, maximum: MAX_INFECTION_ADVANCE, description: `Simulated seconds to move the infection clock on (above 0, at most ${MAX_INFECTION_ADVANCE}; default 1).` },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Advance infection paint', ...ADVANCE },
      coordinates: { in: [], out: ['bounds', 'spread[].bounds'] },
      handler: ({ seconds }) => c.advanceInfection({ seconds: seconds as number | undefined }),
    },
    {
      name: 'cure_infection',
      title: 'Cure infection paint',
      description: 'Cures outbreaks so they stop spreading: ids from list_infections (every id is checked first), or all when ids is left out. The paint they already turned stays as it is. One undo step. Returns the cured ids and how many are still watched.',
      inputSchema: {
        type: 'object',
        properties: {
          ids: { type: 'array', minItems: 1, items: { type: 'string', description: 'Infection id from list_infections (i1, i2, …).' }, description: 'The outbreaks to cure (default: all of them).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Cure infection paint', ...CURE },
      handler: ({ ids }) => c.cureInfection(ids === undefined ? {} : { ids: ids as string[] }),
    },
  ];
}
