/**
 * Image paint (#1092): brushes paint the pixels of a reference image the host supplies (an
 * imported photo, a render made elsewhere, another document) into view, as if the picture lay
 * hidden under the canvas. It is effect paint whose picture comes from the document instead of an
 * effect provider: the image is kept in the painting (`PaintDocumentState.paintImages`, saved as a
 * PNG asset), and painting with it is effect paint with the reserved effect id `image.<id>`, so
 * strokes, wet and impasto brushes, replays, stroke layers and the Swift editor all paint the same
 * pixels without asking the host again.
 *
 * A host can register an image as *preparing* before its pixels exist (with progress), then
 * supply them or mark it failed. That state is the editor's, not the document's: while an image is
 * preparing or failed, a stroke that paints with it is refused with the reason.
 */

/** Straight-alpha RGBA (the controller's `PixelImage`). */
interface PixelImage {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/** Effect ids of image paint start with this; the rest is the image's id. */
export const IMAGE_PAINT_PREFIX = 'image.';
/** The provider id image paint records (image paint needs no effects provider). */
export const IMAGE_PAINT_PROVIDER = 'image';

/** How the image lies on the canvas. */
export const IMAGE_PAINT_FITS = ['fill', 'fit', 'stretch', 'none'] as const;
export type ImagePaintFit = (typeof IMAGE_PAINT_FITS)[number];

/** An image the painting keeps for image paint. */
export interface PaintImage {
  id: string;
  name: string;
  /** The image as a PNG data URL (saved as an asset). */
  src: string;
  width: number;
  height: number;
}

/** Where an image is: ready (its pixels are in the painting), preparing (the host is making it) or failed. */
export type PaintImageState = 'ready' | 'preparing' | 'failed';

/** An image paint source and its state, as `list_image_sources` reports it. */
export interface PaintImageInfo {
  id: string;
  name: string;
  state: PaintImageState;
  /** Ready images: their size in px. */
  width?: number;
  height?: number;
  /** Preparing images: how far along, 0..1, when the host said. */
  progress?: number;
  /** Failed images: why. */
  reason?: string;
  /** How many recorded strokes paint with it. */
  strokes: number;
  /** Whether the editor's paint is this image. */
  paint: boolean;
}

/** What strokes paint with when they paint with an image, and its state. */
export interface PaintImagePaintInfo {
  image: string;
  name: string;
  fit: ImagePaintFit;
  state: PaintImageState;
  progress?: number;
  reason?: string;
  /** Why a stroke can't paint with it now, or `null` when it can. */
  blocked: string | null;
}

/** Whether an effect id is image paint (`image.<id>`). */
export const isImagePaintEffectId = (effect: string): boolean => effect.startsWith(IMAGE_PAINT_PREFIX) && effect.length > IMAGE_PAINT_PREFIX.length;

/** The image id an `image.<id>` effect paints with. */
export const imagePaintImageId = (effect: string): string => effect.slice(IMAGE_PAINT_PREFIX.length);

/** The effect id that paints with image `id`. */
export const imagePaintEffectId = (id: string): string => `${IMAGE_PAINT_PREFIX}${id}`;

/** An image id: letters, digits, `-` and `_`, 1..64 characters. */
export const IMAGE_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** A fit checked; throws a sentence naming the fits. */
export function readImagePaintFit(raw: unknown): ImagePaintFit {
  if (raw === undefined || raw === null) return 'fill';
  if (!IMAGE_PAINT_FITS.includes(raw as never)) throw new Error(`fit ${JSON.stringify(raw)} is not a fit; use fill (cover the canvas, cropping), fit (the whole image inside the canvas), stretch (to the canvas size) or none (its own pixels from the top left).`);
  return raw as ImagePaintFit;
}

/**
 * Where an image of `w`×`h` lies on a `cw`×`ch` canvas with `fit`: its scaled size and top-left
 * corner in canvas pixels (whole pixels, centred for fill and fit).
 */
export function imagePaintPlacement(w: number, h: number, cw: number, ch: number, fit: ImagePaintFit): { x: number; y: number; width: number; height: number } {
  if (fit === 'none') return { x: 0, y: 0, width: w, height: h };
  if (fit === 'stretch') return { x: 0, y: 0, width: cw, height: ch };
  const k = fit === 'fill' ? Math.max(cw / w, ch / h) : Math.min(cw / w, ch / h);
  const width = Math.max(1, Math.round(w * k));
  const height = Math.max(1, Math.round(h * k));
  return { x: Math.round((cw - width) / 2), y: Math.round((ch - height) / 2), width, height };
}

/**
 * The image laid on a `cw`×`ch` canvas (straight-alpha RGBA, transparent where the image is not):
 * `scaled` is the image already resampled to the placement's size.
 */
export function imagePaintCanvas(scaled: PixelImage, place: { x: number; y: number }, cw: number, ch: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(cw * ch * 4);
  const x0 = Math.max(0, place.x);
  const y0 = Math.max(0, place.y);
  const x1 = Math.min(cw, place.x + scaled.width);
  const y1 = Math.min(ch, place.y + scaled.height);
  if (x1 <= x0 || y1 <= y0) return out;
  for (let y = y0; y < y1; y++) {
    const from = ((y - place.y) * scaled.width + (x0 - place.x)) * 4;
    out.set(scaled.data.subarray(from, from + (x1 - x0) * 4), (y * cw + x0) * 4);
  }
  return out;
}

/** Saved images: `{ [id]: { name, src, width, height } }`, or `null` without any. */
export function paintImagesToJSON(images: Readonly<Record<string, PaintImage>>): Record<string, unknown> | null {
  const out: Record<string, unknown> = {};
  for (const [id, img] of Object.entries(images)) out[id] = { name: img.name, src: img.src, width: img.width, height: img.height };
  return Object.keys(out).length ? out : null;
}

/** Saved images read leniently: entries that can't be read are dropped with a problem. */
export function readPaintImages(raw: unknown): { images: Record<string, PaintImage>; problems: string[] } {
  const images: Record<string, PaintImage> = {};
  const problems: string[] = [];
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    if (raw !== undefined) problems.push('"paintImages" is not an object of images; image paint images were dropped.');
    return { images, problems };
  }
  for (const [id, v] of Object.entries(raw as Record<string, unknown>)) {
    const r = v as Record<string, unknown> | null;
    const ok =
      IMAGE_ID_PATTERN.test(id) &&
      r &&
      typeof r === 'object' &&
      typeof r.src === 'string' &&
      r.src.startsWith('data:') &&
      Number.isInteger(r.width) &&
      Number.isInteger(r.height) &&
      (r.width as number) > 0 &&
      (r.height as number) > 0;
    if (!ok) {
      problems.push(`Image paint image "${id}" could not be read; strokes painted with it keep their pixels but can't be replayed.`);
      continue;
    }
    images[id] = { id, name: typeof r.name === 'string' && r.name.trim() ? r.name : id, src: r.src as string, width: r.width as number, height: r.height as number };
  }
  return { images, problems };
}

/** FNV-1a of bytes, as 8 hex digits (a canvas snapshot's content hash). */
export function fnv1aHex(bytes: ArrayLike<number>, seed = 0x811c9dc5): string {
  let h = seed >>> 0;
  for (let i = 0; i < bytes.length; i++) {
    h ^= bytes[i] & 0xff;
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}
