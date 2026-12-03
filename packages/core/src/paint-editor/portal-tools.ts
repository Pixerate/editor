/**
 * Portal tools (#1011): list the portals painted with the portal-paint brush, and remove some or
 * all of them. Portals are made by painting (`paint_stroke` / `stroke_path` with `portal-paint`),
 * which returns the new portal; a stroke that goes through one reports its `portalExits`.
 */

import type { PaintAgentTool } from './hosted';
import type { PaintEditorController } from './controller';
import { MAX_PORTALS, portalBounds, type PaintPortal } from './portals';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const REMOVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;
const CLEAR = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false } as const;
const EMPTY = { type: 'object', properties: {}, additionalProperties: false } as const;

const describePortal = (p: PaintPortal) => ({ id: p.id, center: p.center, angle: p.angle, width: p.width, bounds: portalBounds(p), points: p.points });

export function createPortalTools(c: PaintEditorController): PaintAgentTool[] {
  return [
    {
      name: 'list_portals',
      title: 'List portals',
      description: `Lists the portals on the canvas in the order they were painted (portal-paint brush): each one's id, center (px), angle (degrees clockwise: the direction it was drawn in; exits turn by the difference between two portals' angles), width (px), bounds and path points (px). A stroke that crosses into one portal also paints out of every other one. Also returns how many more can be painted (at most ${MAX_PORTALS}). Changes nothing.`,
      inputSchema: EMPTY,
      annotations: { title: 'List portals', ...READ },
      coordinates: { in: [], out: ['portals[].center', 'portals[].bounds', 'portals[].points[]'] },
      handler: () => {
        const portals = c.listPortals().map(describePortal);
        return { portals, remaining: Math.max(0, MAX_PORTALS - portals.length) };
      },
    },
    {
      name: 'remove_portals',
      title: 'Remove portals',
      description:
        'Removes portals by id from list_portals. Every id is checked before any is removed. Strokes already painted keep the paint that came out of the removed portals; later strokes only go through the portals that are left (with fewer than two, nothing comes out anywhere). One undo step. Returns the removed ids and the portals left.',
      inputSchema: {
        type: 'object',
        properties: {
          ids: { type: 'array', minItems: 1, items: { type: 'string', description: 'Portal id from list_portals (p1, p2, …).' }, description: 'The portals to remove (at least one).' },
        },
        required: ['ids'],
        additionalProperties: false,
      },
      annotations: { title: 'Remove portals', ...REMOVE },
      coordinates: { in: [], out: ['portals[].center', 'portals[].bounds', 'portals[].points[]'] },
      handler: ({ ids }) => {
        const r = c.removePortals(ids as string[]);
        return { removed: r.removed, portals: r.portals.map(describePortal) };
      },
    },
    {
      name: 'clear_portals',
      title: 'Clear portals',
      description: 'Removes every portal from the canvas (nothing when there are none). Painted strokes keep their exits. One undo step. Returns how many were removed.',
      inputSchema: EMPTY,
      annotations: { title: 'Clear portals', ...CLEAR },
      handler: () => c.clearPortals(),
    },
  ];
}
