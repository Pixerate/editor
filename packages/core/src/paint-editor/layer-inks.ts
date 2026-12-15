import type { TiledSurface } from '../raster/surface';

/**
 * The smart-ink and ferrofluid channels painted with a layer. Strokes that change several layers
 * through their own driver (antimatter, ripple) have no twin strokes to keep these in step with the
 * paint, so the driver takes them with each target and returns the ones it changed.
 */
export interface LayerInks {
  fluor?: TiledSurface;
  thermo?: TiledSurface;
  chroma?: TiledSurface;
  phosphor?: TiledSurface;
  ferro?: TiledSurface;
}
