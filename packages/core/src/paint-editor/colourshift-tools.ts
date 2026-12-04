/**
 * Colourshift tool (#862): solve the thin film for a colour pair, so an agent can pick
 * iridescence by the colours it should shift between and check the match before painting.
 */

import type { PaintAgentTool } from './hosted';
import { PaintEditorError } from './controller';
import { solveColourshift } from './colourshift';

const HEX = '^#[0-9a-fA-F]{6}$';

export function createColourshiftTools(): PaintAgentTool[] {
  return [
    {
      name: 'solve_colourshift',
      title: 'Solve colourshift',
      description: 'Finds the thin film (iridescence thickness in nm and ior) whose colour comes closest to face face-on and to grazing at a grazing angle (60°), over a base colour (default #111111; colourshift reads best over a dark base, and interference is weak over light ones). Returns iridescence { thickness, ior } to set on a brush (set_brush or create_brush with iridescence, pressureToThickness 0 so the colours stay as solved, and colour.default the base), face and grazing ({ wanted, shows, distance }: the colour the film really shows and its RGB distance, 0..441), and close (both within 60). Not every pair is reachable: check shows before painting, and try a nearby pair when close is false. On the canvas the colours sweep between face and grazing as the view tilts and the light moves. Changes nothing.',
      inputSchema: {
        type: 'object',
        properties: {
          face: { type: 'string', pattern: HEX, description: 'The colour wanted face-on, #rrggbb.' },
          grazing: { type: 'string', pattern: HEX, description: 'The colour wanted at a grazing angle (60° from face-on), #rrggbb.' },
          base: { type: 'string', pattern: HEX, description: 'The paint colour under the film, #rrggbb (default #111111).' },
        },
        required: ['face', 'grazing'],
        additionalProperties: false,
      },
      annotations: { title: 'Solve colourshift', readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      handler: ({ face, grazing, base }) => {
        try {
          return solveColourshift(face as string, grazing as string, (base as string | undefined) ?? '#111111');
        } catch (e) {
          throw new PaintEditorError((e as Error).message);
        }
      },
    },
  ];
}
