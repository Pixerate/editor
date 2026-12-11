/**
 * Image paint tools (#1092): add reference images to the painting, follow ones the host is still
 * preparing, paint with one (brushes reveal its pixels as if it lay under the canvas), and read a
 * snapshot of the canvas with a content hash for a host that makes images from it.
 */

import type { PaintAgentTool } from './hosted';
import type { PaintEditorController } from './controller';
import { IMAGE_PAINT_FITS, type ImagePaintFit } from './image-paint';
import type { PixelImage } from './controller';

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const SET = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const REMOVE = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;
const EMPTY = { type: 'object', properties: {}, additionalProperties: false } as const;
const ID = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$', description: 'Image id from list_image_sources (1..64 letters, digits, - or _).' } as const;

export function createImagePaintTools(c: PaintEditorController): PaintAgentTool[] {
  return [
    {
      name: 'add_image_source',
      title: 'Add a reference image to paint with',
      description:
        'Adds a reference image to the painting for image paint (set_image_paint): brushes then paint its pixels into view. The image is saved with the painting, so replays and other editors paint the same pixels. With the id of an image being prepared (prepare_image_source) or failed, this supplies its pixels and it becomes ready; with the id of a ready image no stroke paints with yet, it replaces it. One undo step. Returns the image: id, name, state "ready", width, height, strokes and paint (whether the paint is it).',
      inputSchema: {
        type: 'object',
        properties: {
          png: { type: 'string', minLength: 1, description: 'The image as a PNG, base64 or a data:image/png URL (up to 8192 px a side).' },
          id: { ...ID, description: 'Its id: one being prepared to supply it, or a new one (default img1, img2, …).' },
          name: { type: 'string', minLength: 1, description: 'A name for people (default the prepared name, or "Image N").' },
        },
        required: ['png'],
        additionalProperties: false,
      },
      image: 'png',
      annotations: { title: 'Add a reference image to paint with', ...WRITE },
      handler: (a) => c.addImageSource(a as { png?: string; pixels?: PixelImage; id?: string; name?: string }),
    },
    {
      name: 'prepare_image_source',
      title: 'Register an image being prepared',
      description:
        'Registers an image whose pixels are still being made (a render, a download), so set_image_paint can choose it now; call it again with progress to report how far along it is. Strokes that paint with it are refused, saying it is being prepared, until add_image_source supplies the pixels under the same id (or fail_image_source says why it can\'t). Not saved and not an undo step. Returns the image: id, name, state "preparing", progress.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { ...ID, description: 'Its id (default a new img1, img2, …); the same id again updates it.' },
          name: { type: 'string', minLength: 1, description: 'A name for people (default "Image N").' },
          progress: { type: 'number', minimum: 0, maximum: 1, description: 'How far along it is, 0..1 (default unknown).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Register an image being prepared', ...SET },
      handler: (a) => c.prepareImageSource(a as { id?: string; name?: string; progress?: number }),
    },
    {
      name: 'fail_image_source',
      title: 'Mark a prepared image as failed',
      description:
        'Marks an image being prepared as failed, with the reason strokes that paint with it then report. add_image_source with its id can still supply it later. Not saved and not an undo step. Returns the image: id, name, state "failed", reason.',
      inputSchema: {
        type: 'object',
        properties: {
          id: ID,
          reason: { type: 'string', minLength: 1, description: 'Why it could not be prepared, for people and agents.' },
        },
        required: ['id', 'reason'],
        additionalProperties: false,
      },
      annotations: { title: 'Mark a prepared image as failed', ...SET },
      handler: ({ id, reason }) => c.failImageSource(id as string, reason as string),
    },
    {
      name: 'list_image_sources',
      title: 'List reference images',
      description:
        'Lists the images image paint can paint with: each one\'s id, name, state (ready, preparing or failed), width and height (ready), progress (preparing, 0..1, when known), reason (failed), strokes (how many recorded strokes paint with it) and paint (whether the paint is it). Changes nothing.',
      inputSchema: EMPTY,
      annotations: { title: 'List reference images', ...READ },
      handler: () => ({ images: c.listImageSources() }),
    },
    {
      name: 'remove_image_source',
      title: 'Remove a reference image',
      description:
        'Removes an image: one the painting keeps (one undo step), or one being prepared or failed. Refused while strokes or the paint use it, saying which. Returns the removed id and name.',
      inputSchema: { type: 'object', properties: { id: ID }, required: ['id'], additionalProperties: false },
      annotations: { title: 'Remove a reference image', ...REMOVE },
      handler: ({ id }) => c.removeImageSource(id as string),
    },
    {
      name: 'set_image_paint',
      title: 'Paint with a reference image',
      description:
        'Makes brushes paint a reference image into view, as if it lay under the canvas: each pixel takes its colour (and alpha) from the image, laid on the canvas with fit. Wet and impasto brushes drag through it. An image still being prepared can be chosen: strokes are refused, saying so, until it is ready. set_color or set_paint goes back to colour. Not an undo step. Returns the image paint: image, name, fit, state, progress or reason, and blocked (why a stroke can\'t paint now, or null).',
      inputSchema: {
        type: 'object',
        properties: {
          image: { ...ID, description: 'The image id from list_image_sources (or add_image_source / prepare_image_source).' },
          fit: { type: 'string', enum: [...IMAGE_PAINT_FITS], description: 'How it lies on the canvas: fill covers the canvas, cropping (default); fit shows the whole image inside it; stretch scales it to the canvas size; none keeps its own pixels from the top left.' },
        },
        required: ['image'],
        additionalProperties: false,
      },
      annotations: { title: 'Paint with a reference image', ...SET },
      handler: ({ image, fit }) => c.setImagePaint({ image: image as string, fit: fit as ImagePaintFit | undefined }),
    },
    {
      name: 'get_image_paint',
      title: 'Get the image paint',
      description: 'The reference image brushes paint with: image, name, fit, state (ready, preparing or failed), progress or reason, and blocked (why a stroke can\'t paint now, or null). image is null when the paint is not an image. Changes nothing.',
      inputSchema: EMPTY,
      annotations: { title: 'Get the image paint', ...READ },
      handler: () => c.getImagePaint() ?? { image: null },
    },
    {
      name: 'get_canvas_snapshot',
      title: 'Snapshot the canvas',
      description:
        'The canvas as a PNG data URL for sending elsewhere (to make a reference image from it, say): every layer, the layers below the active one (belowActive), or the given layerIds, with the paper unless paper is false, wet paint dried where it is, scaled so its longest side is at most maxSide. Also returns hash, 8 hex digits of the full-size pixels: compare it with a later snapshot\'s to tell whether those layers changed. Changes nothing. Returns png, width, height, hash and layerIds (null for every layer).',
      inputSchema: {
        type: 'object',
        properties: {
          belowActive: { type: 'boolean', description: 'Only the layers below the active one (default false).' },
          layerIds: { type: 'array', minItems: 1, items: { type: 'string', description: 'Layer id from list_layers.' }, description: 'Only these layers (default every layer). Not with belowActive.' },
          maxSide: { type: 'integer', minimum: 16, maximum: 4096, description: 'Longest side of the PNG in pixels (default 1024; the hash is of the full size).' },
          paper: { type: 'boolean', description: 'Include the paper (default true).' },
        },
        additionalProperties: false,
      },
      annotations: { title: 'Snapshot the canvas', ...READ },
      handler: ({ belowActive, layerIds, maxSide, paper }) => {
        if (belowActive && layerIds) throw new Error('Give belowActive or layerIds, not both.');
        return c.canvasSnapshot({ layers: belowActive ? 'below-active' : ((layerIds as string[] | undefined) ?? 'all'), maxSide: maxSide as number | undefined, paper: paper as boolean | undefined });
      },
    },
  ];
}
