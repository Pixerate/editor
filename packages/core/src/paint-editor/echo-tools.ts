/**
 * Echo tools (#838): see the echoes waiting on the echo clock, move the clock on so they paint,
 * and silence them. Echoes are scheduled by painting with a brush that has the `echo` facet
 * (`paint_stroke` / `stroke_path`, whose results list the echoes they scheduled).
 */

import type { PaintAgentTool } from './hosted';
import type { PaintEditorController } from './controller';
import { MAX_ECHO_ADVANCE } from './echo';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const ADVANCE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const SILENCE = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;
const EMPTY = { type: 'object', properties: {}, additionalProperties: false } as const;

export function createEchoTools(c: PaintEditorController): PaintAgentTool[] {
  return [
    {
      name: 'list_echoes',
      title: 'List echoes',
      description:
        'Lists the echoes waiting to paint, soonest first: each one\'s id (e1, e2, …), the strokeId it repeats, which echo of that stroke it is (n, 1 = the first), when it paints on the echo clock (at, simulated seconds) and how long until then (in, seconds). Also returns the echo clock. Echoes are scheduled by strokes painted with an echo brush; advance_echoes paints them. Changes nothing.',
      inputSchema: EMPTY,
      annotations: { title: 'List echoes', ...READ },
      handler: () => c.listEchoes(),
    },
    {
      name: 'advance_echoes',
      title: 'Advance echoes',
      description: `Moves the echo clock on by seconds of simulated time and paints every echo that falls due, oldest first: each is its stroke again, moved by the brush's echo drift once per echo and smaller and fainter by its decay, recorded as a new stroke. Echoes whose stroke or layer is gone, or whose layer is locked, are dropped and listed as skipped. Not an undo step (time passing never is); undoing the stroke removes its echoes. Returns the new clock, the echoes painted (id, strokeId, n, echoStrokeId, bounds), those skipped with the reason, how many still wait, and the bounds painted (px).`,
      inputSchema: {
        type: 'object',
        properties: {
          seconds: { type: 'number', exclusiveMinimum: 0, maximum: MAX_ECHO_ADVANCE, description: `Simulated seconds to move the echo clock on, above 0, at most ${MAX_ECHO_ADVANCE} (default 1). list_echoes says how long until each echo paints.` },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Advance echoes', ...ADVANCE },
      coordinates: { in: [], out: ['bounds', 'painted[].bounds'] },
      handler: ({ seconds }) => c.advanceEchoes({ seconds: seconds as number | undefined }),
    },
    {
      name: 'silence_echoes',
      title: 'Silence echoes',
      description:
        'Silences echoes that have not painted yet: every one, or only those of strokeId. Echoes already painted stay (they are strokes; undo or erase them). One undo step when any were silenced. Returns the ids silenced and how many still wait.',
      inputSchema: {
        type: 'object',
        properties: {
          strokeId: { type: 'string', description: 'Only silence the echoes of this stroke (an id from list_echoes or a paint_stroke result). Default: every waiting echo.' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Silence echoes', ...SILENCE },
      handler: ({ strokeId }) => c.silenceEchoes({ strokeId: strokeId as string | undefined }),
    },
  ];
}
