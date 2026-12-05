import type { AgentTool } from '../tools/registry.js';
import { vectorMaskBounds } from './layers/vector-mask';
import type { ImageEditorController } from './controller';
import { contentBounds } from '../raster/surface';
import { findLayer, type ImageLayer, type LayerFilter, type RasterMask } from './layers/model';
import { LayerOperationError, requireLayer, type LayerPlacement } from './layers/ops';
import { adjustmentKindLabel } from './adjustment-layers';
import { IMAGE_BLEND_MODES } from './blend';
import type { BlendMode } from './blend';
import type { CropBox } from './types';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const WRITE_IDEMPOTENT = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const DESTRUCTIVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;

const round = (n: number, digits = 3) => Math.round(n * 10 ** digits) / 10 ** digits;

/** A short description of a mask for agents (no pixels). */
export function maskSummary(mask: RasterMask | undefined): Record<string, unknown> | null {
  if (!mask) return null;
  const out: Record<string, unknown> = {
    kind: mask.source ? 'depth' : 'raster',
    enabled: mask.enabled !== false,
    linked: mask.linked !== false,
    density: mask.density ?? 1,
    feather: mask.feather ?? 0,
  };
  if (!mask.source) {
    out.defaultValue = mask.defaultValue;
    out.paintedBounds = contentBounds(mask.surface);
  }
  return out;
}

/**
 * A plain description of a layer (and its children) for agents: ids, types, names, document
 * bounds, visibility, opacity, fill, blend, additive mix (while below 1), clipping, locks, mask,
 * vector mask and effects summaries and whether it is active. `boundsOf` gives a pixel layer's document bounds.
 */
export function describeLayer(
  layer: ImageLayer,
  activeId: string | null,
  boundsOf: (layer: ImageLayer) => CropBox | null
): Record<string, unknown> {
  const out: Record<string, unknown> = {
    id: layer.id,
    type: layer.type,
    name: layer.name || (layer.type === 'adjustment' ? adjustmentKindLabel(layer.kind) : ''),
    visible: layer.visible,
    opacity: round(layer.opacity),
    blend: layer.blend,
    clipped: Boolean(layer.clipped),
    locks: layer.locks ? { ...layer.locks } : {},
    mask: maskSummary(layer.mask),
    vectorMask: layer.vectorMask
      ? {
          enabled: layer.vectorMask.enabled !== false,
          linked: layer.vectorMask.linked !== false,
          inverted: layer.vectorMask.inverted === true,
          density: layer.vectorMask.density ?? 1,
          feather: layer.vectorMask.feather ?? 0,
          components: layer.vectorMask.components.length,
          bounds: vectorMaskBounds(layer.vectorMask)
        }
      : null,
    effects: layer.effects
      ? { enabled: layer.effects.enabled, scale: layer.effects.scale ?? 1, items: layer.effects.items.map((e) => ({ id: e.id, kind: e.kind, enabled: e.enabled })) }
      : null,
    active: layer.id === activeId,
  };
  if (typeof layer.additiveMix === 'number' && layer.additiveMix < 1) out.additiveMix = round(layer.additiveMix);
  switch (layer.type) {
    case 'pixel':
      out.bounds = boundsOf(layer);
      out.offset = { ...layer.offset };
      out.fillOpacity = round(layer.fillOpacity ?? 1);
      out.filters = (layer.filters ?? []).map((f) => ({ ...f }));
      if (layer.source === 'document') out.source = 'document';
      break;
    case 'adjustment':
      out.kind = layer.kind;
      out.params = JSON.parse(JSON.stringify(layer.params));
      break;
    case 'annotation':
      out.annotation = { id: layer.annotation.id, type: layer.annotation.type };
      break;
    case 'group':
      out.collapsed = Boolean(layer.collapsed);
      out.children = layer.children.map((c) => describeLayer(c, activeId, boundsOf));
      break;
    case 'shape':
      out.bounds = boundsOf(layer);
      out.fillOpacity = round(layer.fillOpacity ?? 1);
      out.shape = {
        components: layer.components.map((c) => ({ op: c.op, kind: c.live?.kind ?? 'path' })),
        fill: layer.fill ? layer.fill.type : null,
        stroke: layer.stroke ? { width: layer.stroke.width, paint: layer.stroke.paint.type } : null,
      };
      if (layer.annotation) out.annotation = { id: layer.annotation.id, type: layer.annotation.type };
      break;
    case 'type':
      out.bounds = boundsOf(layer);
      out.fillOpacity = round(layer.fillOpacity ?? 1);
      out.text = {
        text: layer.text.length > 80 ? `${layer.text.slice(0, 80)}…` : layer.text,
        frame: layer.frame.kind,
        ...(layer.orientation === 'vertical' ? { orientation: 'vertical' } : {}),
        runs: layer.runs.length,
        rendering: layer.rendering === 'stored' ? 'stored' : 'live',
        missingFonts: layer.missingFonts ?? [],
      };
      if (layer.annotation) out.annotation = { id: layer.annotation.id, type: layer.annotation.type };
      break;
    case 'smart':
      out.bounds = boundsOf(layer);
      out.fillOpacity = round(layer.fillOpacity ?? 1);
      out.contents = { id: layer.contents.id, name: layer.contents.name, kind: layer.contents.kind, width: layer.contents.width, height: layer.contents.height };
      out.smartFilters = (layer.smartFilters?.filters ?? []).map((f) => ({ id: f.id, kind: f.kind, enabled: f.enabled }));
      out.filterMask = maskSummary(layer.smartFilters?.mask);
      break;
  }
  return out;
}

const LAYER_ID = { type: 'string', description: 'Layer id from list_layers.' } as const;
const PLACEMENT = {
  aboveId: { type: 'string', description: 'Put the layer directly above this layer (same group).' },
  belowId: { type: 'string', description: 'Put the layer directly below this layer (same group).' },
  parentId: { type: 'string', description: 'Put the layer inside this group (at index, default its top).' },
  index: { type: 'integer', minimum: 0, description: 'Position among the siblings, 0 = bottom (with parentId, or at the top level).' },
} as const;
const BLEND = { type: 'string', enum: IMAGE_BLEND_MODES.map((m) => m.id), description: 'Blend mode (default normal).' } as const;

function placementFrom(args: Record<string, unknown>): LayerPlacement {
  const p: LayerPlacement = {};
  if (typeof args.aboveId === 'string') p.aboveId = args.aboveId;
  if (typeof args.belowId === 'string') p.belowId = args.belowId;
  if (typeof args.parentId === 'string') p.parentId = args.parentId;
  if (typeof args.index === 'number') p.index = args.index;
  return p;
}

/**
 * Agent tools for the image editor's layer stack: `list_layers`, `set_active_layer`,
 * `add_pixel_layer`, `duplicate_layer`, `remove_layer`, `move_layer`, `set_layer_properties`,
 * `group_layers`, `ungroup_layer`, `merge_down`, `merge_visible`, `flatten_image`, `offset_layer`,
 * `add_layer_mask`, `apply_layer_mask`, `remove_layer_mask`, `set_layer_mask_properties`,
 * `layer_via_copy`, `add_layer_filter`, `update_layer_filter` and `remove_layer_filter`. Each write
 * is one undo step, validates before changing anything and returns what it changed.
 */
export function createImageLayerTools(controller: ImageEditorController): AgentTool[] {
  const describe = (id: string) => {
    const s = controller.getState();
    const loc = findLayer(s.layers, id);
    if (!loc) return null;
    return {
      ...describeLayer(loc.layer, s.activeLayerId, (x) => controller.getLayerBounds(x.id)),
      parentId: loc.parent?.id ?? null,
      index: loc.index,
    };
  };
  const exists = (id: unknown, what = 'layerId') => {
    if (typeof id !== 'string' || !id) throw new LayerOperationError(`${what} is required (a layer id from list_layers).`);
    requireLayer(controller.getLayers(), id);
    return id;
  };

  const listLayers: AgentTool = {
    name: 'list_layers',
    title: 'List image layers',
    description:
      'Returns the layer stack bottom to top as a tree: id, type (pixel, adjustment, group, shape, type, smart, annotation; smart objects also give their contents, smart filters and filter mask), name, document bounds (pixel, shape, type and smart layers), visible, opacity, fillOpacity, blend, additiveMix (only while below 1), clipped, locks, a mask summary, a vector mask summary (enabled, linked, inverted, density, feather in px, component count and path bounds; the path from get_vector_mask), an effects summary (master switch, scale, effect ids and kinds; details from list_layer_effects), filters (pixel layers), kind and params (adjustment layers), a shape summary (component operations and kinds, fill and stroke paint types; details from get_shape_layer), a text summary (the text, point or box frame, run count, live or stored pixels, missing fonts; details from get_text_layer), children (groups) and which layer is active. Also returns the active layer id and target (pixels, mask or filter-mask) and the canvas size.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'List image layers', ...READ },
    handler: () => {
      const s = controller.getState();
      return {
        canvas: { ...s.imageDimensions },
        activeLayerId: s.activeLayerId,
        activeTarget: s.activeTarget,
        layers: s.layers.map((l) => describeLayer(l, s.activeLayerId, (x) => controller.getLayerBounds(x.id))),
      };
    },
  };

  const setActive: AgentTool = {
    name: 'set_active_layer',
    title: 'Set the active layer',
    description:
      'Makes a layer active (the base sliders of set_adjustments then edit its develop filter when it is a pixel layer) and chooses whether painting targets its pixels, its mask or, on a smart object, its smart filter mask. View state, not an undo step. Returns the active layer and the resulting activeTarget.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { ...LAYER_ID, description: 'Layer to activate (from list_layers).' },
        target: { type: 'string', enum: ['pixels', 'mask', 'filter-mask'], description: 'Paint target (default pixels; mask needs a layer mask; filter-mask needs a smart object with a smart filter mask).' },
      },
      required: ['layerId'],
      additionalProperties: false,
    },
    annotations: { title: 'Set the active layer', ...WRITE_IDEMPOTENT },
    handler: ({ layerId, target }) => {
      const id = exists(layerId);
      const layer = controller.getLayer(id)!;
      if (target === 'mask' && !layer.mask) throw new LayerOperationError(`Layer "${layer.name || id}" has no mask; add one with add_layer_mask.`);
      if (target === 'filter-mask' && !(layer.type === 'smart' && layer.smartFilters?.mask)) {
        throw new LayerOperationError(
          layer.type === 'smart'
            ? `Smart object "${layer.name || id}" has no smart filter mask; add one with set_smart_filter_mask.`
            : `Layer "${layer.name || id}" is not a smart object, so it has no smart filter mask; use target pixels or mask.`
        );
      }
      controller.setActiveLayer(id, (target as 'pixels' | 'mask' | 'filter-mask' | undefined) ?? 'pixels');
      return { layer: describe(id), activeTarget: controller.getState().activeTarget };
    },
  };

  const addPixelLayer: AgentTool = {
    name: 'add_pixel_layer',
    title: 'Add a pixel layer',
    description:
      'Adds a pixel layer and makes it active: empty (default), filled with color over the canvas, or holding an image (PNG data URL or base64 PNG; other formats and URLs only in a browser) placed at x, y. Goes above the active layer unless aboveId / belowId / parentId / index is given. One undo step. Returns the new layer with its id, bounds and position.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Layer name (default "Layer N").' },
        color: { type: 'string', description: 'Fill colour #rrggbb or #rrggbbaa; omit for an empty layer.' },
        image: { type: 'string', description: 'Image to place: PNG data URL or base64 PNG (or any URL in a browser).' },
        x: { type: 'integer', description: 'Left of the image in document pixels (default 0).' },
        y: { type: 'integer', description: 'Top of the image in document pixels (default 0).' },
        opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Layer opacity 0..1 (default 1).' },
        blend: BLEND,
        ...PLACEMENT,
      },
      additionalProperties: false,
    },
    annotations: { title: 'Add a pixel layer', ...WRITE },
    handler: async (args) => {
      if (args.color !== undefined && args.image !== undefined) throw new LayerOperationError('Give color or image, not both.');
      for (const k of ['aboveId', 'belowId', 'parentId'] as const) if (args[k] !== undefined) exists(args[k], k);
      const init = {
        name: args.name as string | undefined,
        x: args.x as number | undefined,
        y: args.y as number | undefined,
        opacity: args.opacity as number | undefined,
        blend: args.blend as BlendMode | undefined,
        ...placementFrom(args),
      };
      const id =
        typeof args.image === 'string'
          ? await controller.addPixelLayerFromImage(args.image, init)
          : controller.addPixelLayer({ ...init, color: args.color as string | undefined });
      return { layer: describe(id) };
    },
  };

  const duplicate: AgentTool = {
    name: 'duplicate_layer',
    title: 'Duplicate a layer',
    description: 'Duplicates a layer (groups with their children) directly above it and makes the copy active. One undo step. Returns the copy with its new id.',
    inputSchema: {
      type: 'object',
      properties: { layerId: LAYER_ID, name: { type: 'string', description: 'Name of the copy (default "<name> copy").' } },
      required: ['layerId'],
      additionalProperties: false,
    },
    annotations: { title: 'Duplicate a layer', ...WRITE },
    handler: ({ layerId, name }) => ({ layer: describe(controller.duplicateLayer(exists(layerId), name as string | undefined)) }),
  };

  const remove: AgentTool = {
    name: 'remove_layer',
    title: 'Delete a layer',
    description:
      'Deletes a layer (a group with its children). Refused for a layer locked with all. Prefer hiding it (set_layer_properties visible false) when it may be wanted back. Deleting the active layer makes the nearest paintable pixel layer below it active (else the topmost one). One undo step. Returns the removed id, the remaining top-level ids and the active layer id afterwards.',
    inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Delete a layer', ...DESTRUCTIVE },
    handler: ({ layerId }) => {
      const id = exists(layerId);
      controller.removeLayer(id);
      return { removed: id, layers: controller.getLayers().map((l) => l.id), activeLayerId: controller.getState().activeLayerId };
    },
  };

  const move: AgentTool = {
    name: 'move_layer',
    title: 'Move a layer in the stack',
    description:
      'Moves a layer above or below another layer (aboveId / belowId, in that layer\'s group), into a group (parentId, optional index), or to an index at the top level. Give exactly one of aboveId, belowId, parentId, or index alone. One undo step. Returns the new parentId and index.',
    inputSchema: {
      type: 'object',
      properties: { layerId: LAYER_ID, ...PLACEMENT },
      required: ['layerId'],
      additionalProperties: false,
    },
    annotations: { title: 'Move a layer in the stack', ...WRITE },
    handler: (args) => {
      const id = exists(args.layerId);
      return { layerId: id, ...controller.moveLayer(id, placementFrom(args)) };
    },
  };

  const setProps: AgentTool = {
    name: 'set_layer_properties',
    title: 'Set layer properties',
    description:
      'Changes a layer\'s name, visible, opacity (0..1), fillOpacity (0..1, pixel layers: fades the pixels but not masks), blend (pass-through is for groups), additiveMix (1 normal over .. 0 additive), clipped (clip to the layer below), locks ({pixels, transparency, position, all}) or collapsed (groups). Only the given fields change. Refused (except visible, locks and collapsed) on a layer locked with all. One undo step. Returns the layer after the change (additiveMix is listed while below 1).',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: LAYER_ID,
        name: { type: 'string', description: 'New name.' },
        visible: { type: 'boolean', description: 'Show (true) or hide (false).' },
        opacity: { type: 'number', minimum: 0, maximum: 1, description: 'Layer opacity 0..1.' },
        fillOpacity: { type: 'number', minimum: 0, maximum: 1, description: 'Fill 0..1 (pixel layers).' },
        blend: { type: 'string', enum: [...IMAGE_BLEND_MODES.map((m) => m.id), 'pass-through'], description: 'Blend mode; pass-through for groups only. hypotenuse is sqrt(below² + layer²); geometric is the harmonic mean 2·below·layer / (below + layer).' },
        additiveMix: {
          type: 'number',
          minimum: 0,
          maximum: 1,
          description: 'Over-to-additive mix 0..1 (default 1): 1 is the normal composite, 0 adds the layer\'s light to what is below without darkening it, values between blend the two in one pass. Not for adjustment layers, pass-through groups, the pigment mode or layers with layer effects.',
        },
        clipped: { type: 'boolean', description: 'Clip to the nearest unclipped layer below.' },
        locks: {
          type: 'object',
          description: 'Locks to set (missing keys are unlocked).',
          properties: {
            pixels: { type: 'boolean', description: 'Refuse painting and filling.' },
            transparency: { type: 'boolean', description: 'Painting keeps alpha.' },
            position: { type: 'boolean', description: 'Refuse moving.' },
            all: { type: 'boolean', description: 'Everything, including properties and deletion.' },
          },
          additionalProperties: false,
        },
        collapsed: { type: 'boolean', description: 'Collapse a group in the layers panel.' },
      },
      required: ['layerId'],
      additionalProperties: false,
    },
    annotations: { title: 'Set layer properties', ...WRITE_IDEMPOTENT },
    handler: (args) => {
      const id = exists(args.layerId);
      const props: Record<string, unknown> = {};
      for (const k of ['name', 'visible', 'opacity', 'fillOpacity', 'blend', 'additiveMix', 'clipped', 'locks', 'collapsed']) if (args[k] !== undefined) props[k] = args[k];
      if (!Object.keys(props).length) throw new LayerOperationError('Give at least one property to change.');
      controller.setLayerProperties(id, props);
      return { layer: describe(id) };
    },
  };

  const group: AgentTool = {
    name: 'group_layers',
    title: 'Group layers',
    description:
      'Puts sibling layers (same group or top level) into a new pass-through group at the position of the topmost one, keeping their order. One undo step. Returns the group with its id and children.',
    inputSchema: {
      type: 'object',
      properties: {
        layerIds: { type: 'array', items: { type: 'string' }, minItems: 1, description: 'Ids of the layers to group (from list_layers).' },
        name: { type: 'string', description: 'Group name (default "Group").' },
      },
      required: ['layerIds'],
      additionalProperties: false,
    },
    annotations: { title: 'Group layers', ...WRITE },
    handler: ({ layerIds, name }) => {
      const ids = (layerIds as string[]).map((id) => exists(id, 'layerIds[]'));
      return { group: describe(controller.groupLayers(ids, name as string | undefined)) };
    },
  };

  const addGroup: AgentTool = {
    name: 'add_group',
    title: 'Add an empty group',
    description:
      'Adds an empty group (pass-through unless blend is given) above the active layer, or at aboveId / belowId / parentId / index, and makes it active. Move layers into it with move_layer parentId, or use group_layers to group existing layers. One undo step. Returns the group.',
    inputSchema: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Group name (default "Group").' },
        blend: { type: 'string', enum: [...IMAGE_BLEND_MODES.map((m) => m.id), 'pass-through'], description: 'Blend mode (default pass-through).' },
        ...PLACEMENT,
      },
      additionalProperties: false,
    },
    annotations: { title: 'Add an empty group', ...WRITE },
    handler: (args) => {
      for (const k of ['aboveId', 'belowId', 'parentId'] as const) if (args[k] !== undefined) exists(args[k], k);
      return { group: describe(controller.addGroup({ name: args.name as string | undefined, blend: args.blend as never, ...placementFrom(args) })) };
    },
  };

  const ungroup: AgentTool = {
    name: 'ungroup_layer',
    title: 'Ungroup a group',
    description: 'Replaces a group by its children at its position (the group\'s own opacity, blend and mask are dropped). One undo step. Returns the child ids bottom to top.',
    inputSchema: { type: 'object', properties: { layerId: { ...LAYER_ID, description: 'Group id.' } }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Ungroup a group', ...WRITE },
    handler: ({ layerId }) => ({ childIds: controller.ungroupLayer(exists(layerId)) }),
  };

  const mergeDown: AgentTool = {
    name: 'merge_down',
    title: 'Merge a layer down',
    description:
      'Composites a layer (pixel, adjustment, group or annotation) onto the pixel layer directly below it. The lower layer keeps its name, opacity and blend; masks, fill and filters are baked into its pixels. Refused when the layer below is not a pixel layer or is locked, or when the layer is hidden. One undo step. Returns the merged layer.',
    inputSchema: { type: 'object', properties: { layerId: { ...LAYER_ID, description: 'The upper layer to merge down.' } }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Merge a layer down', ...DESTRUCTIVE },
    handler: async ({ layerId }) => ({ layer: describe(await controller.mergeDown(exists(layerId))) }),
  };

  const mergeVisible: AgentTool = {
    name: 'merge_visible',
    title: 'Merge visible layers',
    description: 'Composites every visible top-level layer into one normal pixel layer at the position of the lowest of them; hidden layers stay. One undo step. Returns the merged layer.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'Merge visible layers', ...DESTRUCTIVE },
    handler: async () => ({ layer: describe(await controller.mergeVisible()) }),
  };

  const flatten: AgentTool = {
    name: 'flatten_image',
    title: 'Flatten the image',
    description: 'Composites every visible layer into one Background pixel layer and discards hidden layers. Crop, rotation and output opacity stay. One undo step. Returns the Background layer.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'Flatten the image', ...DESTRUCTIVE },
    handler: async () => ({ layer: describe(await controller.flattenImage()) }),
  };

  const offset: AgentTool = {
    name: 'offset_layer',
    title: 'Move a layer\'s pixels',
    description:
      'Moves a pixel layer (and its mask) to an absolute offset x, y or by dx, dy, in document pixels (integers). Refused when its position is locked. One undo step. Returns the new offset and document bounds.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: LAYER_ID,
        x: { type: 'integer', description: 'New horizontal offset in document pixels.' },
        y: { type: 'integer', description: 'New vertical offset in document pixels.' },
        dx: { type: 'integer', description: 'Move right by this many pixels (negative: left).' },
        dy: { type: 'integer', description: 'Move down by this many pixels (negative: up).' },
      },
      required: ['layerId'],
      additionalProperties: false,
    },
    annotations: { title: 'Move a layer\'s pixels', ...WRITE },
    handler: ({ layerId, x, y, dx, dy }) => {
      const id = exists(layerId);
      if ([x, y, dx, dy].every((v) => v === undefined)) throw new LayerOperationError('Give x and y, or dx and dy.');
      if ((x !== undefined || y !== undefined) && (dx !== undefined || dy !== undefined)) throw new LayerOperationError('Give x / y or dx / dy, not both.');
      return { layerId: id, ...controller.offsetLayer(id, { x: x as number | undefined, y: y as number | undefined, dx: dx as number | undefined, dy: dy as number | undefined }) };
    },
  };

  const addMask: AgentTool = {
    name: 'add_layer_mask',
    title: 'Add a layer mask',
    description:
      'Adds a mask to any layer, replacing an existing one: from reveal-all (white, paint black to hide), hide-all (black, paint white to reveal), selection (Reveal Selection: the selection\'s coverage), hide-selection (its inverse) or transparency (the layer\'s own alpha, for pixel, shape, type and smart object layers). density 0..1 and feather px soften it non-destructively. One undo step. Returns the mask summary.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: LAYER_ID,
        from: { type: 'string', enum: ['reveal-all', 'hide-all', 'selection', 'hide-selection', 'transparency'], description: 'What the mask starts as (default reveal-all).' },
        density: { type: 'number', minimum: 0, maximum: 1, description: 'Mask density 0..1 (default 1).' },
        feather: { type: 'number', minimum: 0, maximum: 1000, description: 'Feather σ in px (default 0).' },
      },
      required: ['layerId'],
      additionalProperties: false,
    },
    annotations: { title: 'Add a layer mask', ...WRITE },
    handler: ({ layerId, from, density, feather }) => {
      const id = exists(layerId);
      const mask = controller.addLayerMask(id, (from as 'reveal-all' | 'hide-all' | 'selection' | 'hide-selection' | 'transparency' | undefined) ?? 'reveal-all', {
        density: density as number | undefined,
        feather: feather as number | undefined,
      });
      return { layerId: id, mask: maskSummary(mask) };
    },
  };

  const applyMask: AgentTool = {
    name: 'apply_layer_mask',
    title: 'Apply a layer mask',
    description: "Bakes a pixel layer's mask into its pixels (alpha × coverage, including density and feather) and removes the mask. Pixel layers only; refused when its pixels are locked. One undo step. Returns the layer.",
    inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Apply a layer mask', ...DESTRUCTIVE },
    handler: async ({ layerId }) => {
      const id = exists(layerId);
      await controller.applyLayerMask(id);
      return { layer: describe(id) };
    },
  };

  const removeMask: AgentTool = {
    name: 'remove_layer_mask',
    title: 'Delete a layer mask',
    description: "Deletes a layer's mask without applying it (the layer shows everywhere again). Disable it instead with set_layer_mask_properties enabled false to keep it. One undo step. Returns the layer.",
    inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Delete a layer mask', ...DESTRUCTIVE },
    handler: ({ layerId }) => {
      const id = exists(layerId);
      controller.removeLayerMask(id);
      return { layer: describe(id) };
    },
  };

  const maskView: AgentTool = {
    name: 'set_mask_view',
    title: 'Show a layer mask',
    description:
      "Shows a layer's mask on the canvas to check it: gray (the mask alone, white = revealed, as Alt-clicking its thumbnail does), overlay (a red tint over what it hides, as the backslash key does) or off (the image again). It changes only the view: no undo step, nothing saved, and render_preview and exports still show the image. Look with capture_view includeOverlays true, then turn it off. Fails when the layer has no painted mask. Returns the view.",
    inputSchema: {
      type: 'object',
      properties: {
        view: { type: 'string', enum: ['gray', 'overlay', 'off'], description: 'gray, overlay or off.' },
        layerId: { ...LAYER_ID, description: 'The layer whose mask to show (default the active layer; see list_layers). Ignored for off.' },
      },
      required: ['view'],
      additionalProperties: false,
    },
    annotations: { title: 'Show a layer mask', ...WRITE_IDEMPOTENT },
    handler: ({ view, layerId }) => {
      if (view !== 'gray' && view !== 'overlay' && view !== 'off') throw new Error(`Unknown view "${String(view)}". Use gray, overlay or off.`);
      const id = view === 'off' || layerId === undefined ? undefined : exists(layerId);
      const shown = controller.setMaskView(view, id);
      return { view: shown?.mode ?? 'off', layerId: shown?.layerId ?? null };
    },
  };

  const AMOUNT = (what: string) => ({ type: 'number', minimum: 0, maximum: 100, description: `${what}, in percent 0-100; 0 turns it off.` }) as const;
  const EDGE_RETURNS = 'Returns the layer\'s effective edge colour: { layerId, decontaminate, despill, ambient (percent), ambientSource }.';

  const getEdge: AgentTool = {
    name: 'get_edge_color',
    title: 'Read edge colour',
    description: `A layer's edge colour settings, applied when compositing: decontaminate, despill and ambient (percent) and ambientSource (auto or #rrggbb). ${EDGE_RETURNS}`,
    inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Read edge colour', ...READ },
    handler: ({ layerId }) => controller.getEdgeColor(String(layerId)),
  };

  const setDecontaminate: AgentTool = {
    name: 'set_edge_decontamination',
    title: 'Decontaminate edge colour',
    description: `Removes the old background's colour from a cutout's soft edge at composite time (nothing is baked; change or turn it off any time): each partly hidden edge pixel is unmixed from the background next to it (the pixels the layer's mask hides). Needs a pixel layer whose mask (painted or vector) has a soft band, e.g. add_layer_mask from a refined selection. Check with inspect_mask_edge (haloScore) and capture_view. One undo step. ${EDGE_RETURNS}`,
    inputSchema: { type: 'object', properties: { layerId: LAYER_ID, amount: AMOUNT('How much to replace edge colour with the subject\'s own (80-100 typical)') }, required: ['layerId', 'amount'], additionalProperties: false },
    annotations: { title: 'Decontaminate edge colour', ...WRITE_IDEMPOTENT },
    handler: ({ layerId, amount }) => controller.setEdgeColor(String(layerId), { decontaminate: amount as number }),
  };

  const setDespill: AgentTool = {
    name: 'set_edge_despill',
    title: 'Despill edge colour',
    description: `Limits how much of the old background's hue a cutout's soft edge carries (a green-screen or coloured-wall fringe), at composite time: the edge colour's component toward the background's hue is taken out, luminance kept, most at the outer edge. A heuristic: it does not remove light that bounced onto the subject itself. Needs a pixel layer whose mask has a soft band. Pixels fully inside the mask never change. One undo step. ${EDGE_RETURNS}`,
    inputSchema: { type: 'object', properties: { layerId: LAYER_ID, amount: AMOUNT('How much of the background hue to take out (50-100 typical)') }, required: ['layerId', 'amount'], additionalProperties: false },
    annotations: { title: 'Despill edge colour', ...WRITE_IDEMPOTENT },
    handler: ({ layerId, amount }) => controller.setEdgeColor(String(layerId), { despill: amount as number }),
  };

  const setAmbient: AgentTool = {
    name: 'set_edge_ambient',
    title: 'Cast the scene onto an edge',
    description: `Tints a cutout's soft edge with what is behind it now, live at composite time, so a subject moved onto a new background picks up its colour at the edge (more where the edge is more transparent). source auto samples the layers below as they change; #rrggbb uses a fixed colour. Works on soft-edged masks or partly transparent pixels (pixel, shape, type and smart object layers). One undo step. ${EDGE_RETURNS}`,
    inputSchema: {
      type: 'object',
      properties: {
        layerId: LAYER_ID,
        amount: AMOUNT('How far edge colour moves toward the background (20-50 typical)'),
        source: { type: 'string', pattern: '^(auto|#[0-9a-fA-F]{6})$', description: 'auto (default): what is behind the layer, sampled live; or a fixed #rrggbb.' },
      },
      required: ['layerId', 'amount'],
      additionalProperties: false,
    },
    annotations: { title: 'Cast the scene onto an edge', ...WRITE_IDEMPOTENT },
    handler: ({ layerId, amount, source }) => controller.setEdgeColor(String(layerId), { ambient: amount as number, ambientColor: (source as string | undefined) ?? 'auto' }),
  };

  const maskProps: AgentTool = {
    name: 'set_layer_mask_properties',
    title: 'Set layer mask properties',
    description:
      "Changes a layer mask's density (0..1), feather (px), enabled flag or linked flag; its pixels are kept. An unlinked mask (linked false) stays in place when the layer is moved, transformed or warped; transform it alone with transform_layer target mask. One undo step. Returns the mask summary.",
    inputSchema: {
      type: 'object',
      properties: {
        layerId: LAYER_ID,
        density: { type: 'number', minimum: 0, maximum: 1, description: 'Density 0..1.' },
        feather: { type: 'number', minimum: 0, maximum: 1000, description: 'Feather σ in px.' },
        enabled: { type: 'boolean', description: 'false ignores the mask but keeps it.' },
        linked: { type: 'boolean', description: 'false unlinks the mask from the layer pixels (it stays put when they move or transform); true links it again.' },
      },
      required: ['layerId'],
      additionalProperties: false,
    },
    annotations: { title: 'Set layer mask properties', ...WRITE_IDEMPOTENT },
    handler: ({ layerId, density, feather, enabled, linked }) => {
      const id = exists(layerId);
      if ([density, feather, enabled, linked].every((v) => v === undefined)) throw new LayerOperationError('Give density, feather, enabled or linked.');
      const mask = controller.setLayerMaskProps(id, {
        density: density as number | undefined,
        feather: feather as number | undefined,
        enabled: enabled as boolean | undefined,
        linked: linked as boolean | undefined,
      });
      return { layerId: id, mask: maskSummary(mask) };
    },
  };

  const viaCopy: AgentTool = {
    name: 'layer_via_copy',
    title: 'New layer from the selection',
    description:
      'Layer via Copy: copies the selected pixels of a pixel layer (layerId, default the active layer) to a new layer directly above it and makes it active. cut: true also removes them from the source (Layer via Cut). Needs a selection; the new layer takes the selection’s shape, so select the subject’s outline (select_region polygon, select_by_color) to isolate it, not its bounding box. One undo step. Returns the new layer.',
    inputSchema: {
      type: 'object',
      properties: {
        layerId: { ...LAYER_ID, description: 'Pixel layer to copy from (default the active layer).' },
        cut: { type: 'boolean', description: 'Remove the pixels from the source too (default false).' },
        name: { type: 'string', description: 'Name of the new layer.' },
      },
      additionalProperties: false,
    },
    annotations: { title: 'New layer from the selection', ...WRITE },
    handler: ({ layerId, cut, name }) => {
      if (layerId !== undefined) exists(layerId);
      return { layer: describe(controller.layerViaCopy({ layerId: layerId as string | undefined, cut: cut === true, name: name as string | undefined })) };
    },
  };

  const rasterize: AgentTool = {
    name: 'rasterize_layer',
    title: 'Rasterize a layer',
    description:
      'Rasterize Layer: turns a shape or type layer into a pixel layer holding what it shows now (same id, name, opacity, blend, fill, mask and effects; its paths are gone, so later transforms resample pixels), turns an annotation layer into a pixel layer (needs a browser), rasterizes a smart object, or bakes a pixel layer\'s filters (develop, blur) into its pixels. One undo step. Returns the layer.',
    inputSchema: { type: 'object', properties: { layerId: LAYER_ID }, required: ['layerId'], additionalProperties: false },
    annotations: { title: 'Rasterize a layer', ...DESTRUCTIVE },
    handler: async ({ layerId }) => ({ layer: describe(await controller.rasterizeLayer(exists(layerId))) }),
  };

  const filterArgs = {
    enabled: { type: 'boolean', description: 'false keeps the filter but skips it.' },
    radius: { type: 'number', minimum: 0, maximum: 50, description: 'blur: box radius in px (default 2).' },
    brightness: { type: 'number', minimum: -100, maximum: 100, description: 'develop: -100..100 (default 0).' },
    contrast: { type: 'number', minimum: -100, maximum: 100, description: 'develop: -100..100 (default 0).' },
    saturation: { type: 'number', minimum: -100, maximum: 100, description: 'develop: -100..100 (default 0).' },
    exposure: { type: 'number', minimum: -100, maximum: 100, description: 'develop: -100..100 (default 0).' },
    temperature: { type: 'number', minimum: -100, maximum: 100, description: 'develop: -100..100 (default 0).' },
    tint: { type: 'number', minimum: -100, maximum: 100, description: 'develop: -100..100 green to magenta (default 0).' },
  } as const;
  const filterValues = (args: Record<string, unknown>) => {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(filterArgs)) if (args[k] !== undefined) out[k] = args[k];
    return out;
  };

  const addFilter: AgentTool = {
    name: 'add_layer_filter',
    title: 'Add a layer filter',
    description:
      'Adds a live filter to a pixel layer: develop (the base sliders: brightness, contrast, saturation, exposure, temperature, tint) or blur (radius px). One of each kind per layer, applied bottom to top before the mask. One undo step. Returns the layer\'s filters with their ids.',
    inputSchema: {
      type: 'object',
      properties: { layerId: LAYER_ID, kind: { type: 'string', enum: ['develop', 'blur'], description: 'Filter kind.' }, ...filterArgs },
      required: ['layerId', 'kind'],
      additionalProperties: false,
    },
    annotations: { title: 'Add a layer filter', ...WRITE },
    handler: (args) => {
      const id = exists(args.layerId);
      const filters = controller.addLayerFilter(id, { kind: args.kind as LayerFilter['kind'], ...filterValues(args) } as never);
      return { layerId: id, filters };
    },
  };

  const updateFilter: AgentTool = {
    name: 'update_layer_filter',
    title: 'Change a layer filter',
    description: "Changes one filter of a pixel layer (only the given values; the kind cannot change). One undo step. Returns the layer's filters.",
    inputSchema: {
      type: 'object',
      properties: { layerId: LAYER_ID, filterId: { type: 'string', description: 'Filter id from list_layers or add_layer_filter.' }, ...filterArgs },
      required: ['layerId', 'filterId'],
      additionalProperties: false,
    },
    annotations: { title: 'Change a layer filter', ...WRITE_IDEMPOTENT },
    handler: (args) => {
      const id = exists(args.layerId);
      const changes = filterValues(args);
      if (!Object.keys(changes).length) throw new LayerOperationError('Give at least one value to change.');
      return { layerId: id, filters: controller.updateLayerFilter(id, args.filterId as string, changes) };
    },
  };

  const removeFilter: AgentTool = {
    name: 'remove_layer_filter',
    title: 'Remove a layer filter',
    description: "Removes one filter from a pixel layer. One undo step. Returns the layer's remaining filters.",
    inputSchema: {
      type: 'object',
      properties: { layerId: LAYER_ID, filterId: { type: 'string', description: 'Filter id from list_layers.' } },
      required: ['layerId', 'filterId'],
      additionalProperties: false,
    },
    annotations: { title: 'Remove a layer filter', ...DESTRUCTIVE },
    handler: ({ layerId, filterId }) => {
      const id = exists(layerId);
      return { layerId: id, filters: controller.removeLayerFilter(id, filterId as string) };
    },
  };

  return [
    listLayers,
    setActive,
    addPixelLayer,
    duplicate,
    remove,
    move,
    setProps,
    group,
    addGroup,
    ungroup,
    mergeDown,
    mergeVisible,
    flatten,
    offset,
    addMask,
    applyMask,
    removeMask,
    maskView,
    maskProps,
    getEdge,
    setDecontaminate,
    setDespill,
    setAmbient,
    viaCopy,
    rasterize,
    addFilter,
    updateFilter,
    removeFilter,
  ];
}
