/**
 * Undead paint tools (#834): see the undead strokes the painting watches (resting or rising, with
 * the seconds until they come back), run the undead clock so due strokes seep back, and seal them so
 * they rest for good. Undead strokes are painted with a brush that has the `undead` facet
 * (`paint_stroke` / `stroke_path`); erasing or covering one schedules its return.
 */

import type { PaintAgentTool } from './hosted';
import type { PaintEditorController } from './controller';
import { MAX_UNDEAD_ADVANCE } from './undead';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const ADVANCE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const SEAL = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const EMPTY = { type: 'object', properties: {}, additionalProperties: false } as const;

export function createUndeadTools(c: PaintEditorController): PaintAgentTool[] {
  return [
    {
      name: 'list_undead',
      title: 'List undead paint',
      description: 'Lists the undead strokes the painting watches (strokes painted with an undead brush: grave-ink, revenant, or any brush with an undead facet), in the order they were laid: each one\'s id (u1, u2, …), strokeId, layerId, bounds (px), how many times it has risen, livesLeft, state (resting: undisturbed; rising: it was erased or covered and comes back) and in (simulated seconds until it rises, null while resting). Also the undead clock. Call it after erasing or covering paint to see what will come back. Changes nothing.',
      inputSchema: EMPTY,
      annotations: { title: 'List undead paint', ...READ },
      coordinates: { in: [], out: ['undead[].bounds'] },
      handler: () => c.listUndead(),
    },
    {
      name: 'advance_undead',
      title: 'Advance undead paint',
      description: `Moves the undead clock on by seconds (default 1, at most ${MAX_UNDEAD_ADVANCE}) and brings back the undead strokes that fall due: each seeps back over whatever erased or covered it, fainter by its fade, as unevenly as its chaos (fragments grown from a few seed points along its path that wander off the line, with thin tendrils; different each return, the same on replay; chaos 0 is an exact copy), recorded as new strokes. Not an undo step (undo the erase instead to stop a return). A stroke whose lives run out rests for good. Returns risen (with riseStrokeIds, every stroke the return laid, riseStrokeId the first, and bounds), skipped (locked or gone layers) and how many are still rising.`,
      inputSchema: {
        type: 'object',
        properties: {
          seconds: { type: 'number', exclusiveMinimum: 0, maximum: MAX_UNDEAD_ADVANCE, description: `Simulated seconds to move the undead clock on (above 0, at most ${MAX_UNDEAD_ADVANCE}; default 1).` },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Advance undead paint', ...ADVANCE },
      coordinates: { in: [], out: ['bounds', 'risen[].bounds'] },
      handler: ({ seconds }) => c.advanceUndead({ seconds: seconds as number | undefined }),
    },
    {
      name: 'seal_undead',
      title: 'Seal undead paint',
      description: 'Seals undead strokes so they rest for good and never come back: ids from list_undead (every id is checked first), or all when ids is left out. The paint stays as it is. One undo step. Returns the sealed ids and how many are still watched.',
      inputSchema: {
        type: 'object',
        properties: {
          ids: { type: 'array', minItems: 1, items: { type: 'string', description: 'Undead id from list_undead (u1, u2, …).' }, description: 'The undead strokes to seal (default: all of them).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Seal undead paint', ...SEAL },
      handler: ({ ids }) => c.sealUndead(ids === undefined ? {} : { ids: ids as string[] }),
    },
  ];
}
