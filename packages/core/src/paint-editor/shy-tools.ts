/**
 * Shy paint tools (#839): see the shy strokes the painting watches (where each sits now and how
 * often it has flinched) and calm them so they stay put. Shy strokes are painted with a brush that has
 * the `shy` facet (`paint_stroke` / `stroke_path`); a later stroke that comes within reach makes the
 * part of one nearest it bend away in that stroke's undo step, reported as `shyMoves`.
 */

import type { PaintAgentTool } from './hosted';
import type { PaintEditorController } from './controller';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const CALM = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const EMPTY = { type: 'object', properties: {}, additionalProperties: false } as const;

export function createShyTools(c: PaintEditorController): PaintAgentTool[] {
  return [
    {
      name: 'list_shy',
      title: 'List shy paint',
      description: 'Lists the shy strokes the painting watches (strokes painted with a shy brush: wallflower, skittish, or any brush with a shy facet), in the order they were laid: each one\'s id (y1, y2, …), strokeId, layerId, offset (whole px the most moved part of it now sits from where it was laid: shy paint bends locally, so other parts moved less and far parts not at all), retreats (how many times it has flinched), bounds (where its paint is now, px; null when its stroke is gone), reach (px from its edge it notices a stroke within), afraid (cursor, paint or both) and falloff (px along the stroke one flinch spreads from the point nearest the intruder). Call it before painting near shy paint, to see what will move. Changes nothing.',
      inputSchema: EMPTY,
      annotations: { title: 'List shy paint', ...READ },
      coordinates: { in: [], out: ['shy[].bounds', 'shy[].offset'] },
      handler: () => c.listShy(),
    },
    {
      name: 'calm_shy',
      title: 'Calm shy paint',
      description: 'Calms shy strokes so later strokes no longer move them: ids from list_shy (every id is checked first), or all when ids is left out. Their paint stays where it is now. One undo step. Calm a shy stroke before painting close to it when it must stay put. Returns the calmed ids and how many are still shy.',
      inputSchema: {
        type: 'object',
        properties: {
          ids: { type: 'array', minItems: 1, items: { type: 'string', description: 'Shy id from list_shy (y1, y2, …).' }, description: 'The shy strokes to calm (default: all of them).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Calm shy paint', ...CALM },
      handler: ({ ids }) => c.calmShy(ids === undefined ? {} : { ids: ids as string[] }),
    },
  ];
}
