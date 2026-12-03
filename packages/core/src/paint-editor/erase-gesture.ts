/**
 * The eraser's live preview across layers (`PaintEditorController.beginErase`): one dab-engine
 * coverage map for the drag, laid over every layer the eraser can reach as the view draws it (wet
 * paint mid-flow, a colour scheme's replay of dual-colour paint, stroke and sticker layers), and
 * committed on release as real eraser strokes in one undo step.
 *
 * The mask works on layer tiles, never on composited output: tiles are immutable (`Tile`), so a
 * masked tile is cached against the very tile object it was made from and the coverage version of
 * the area it covers. A wet layer that flows between frames hands in new tiles and is masked
 * afresh; one that did not move keeps its cached result.
 */

import { applyStrokeToTile, type StrokeApply } from '../paint/brush';
import { finishTile, TILE, tileCoord, tileKey, tilesInRect, TiledSurface, type RasterRect, type Tile, type TileKey } from '../raster/surface';
import type { PaintBrush, PaintBrushInput } from './brushes';
import { DryStroke, type DryStrokeOptions, type PenPoint } from './engine';

/** What `beginErase` erases with and where. */
export interface PaintEraseInit {
  /**
   * An eraser preset (a brush whose engine is `eraser`). Default: the active brush when it is an
   * eraser, else the built-in hard eraser.
   */
  brushId?: string;
  /** Changes to that brush for this gesture only (as `paintStroke` takes them), e.g. `{ tip: { size: 40 } }`. */
  brush?: Omit<PaintBrushInput, 'id'>;
  /**
   * The layers to erase. Default: every visible pixel layer whose pixels are not locked (stroke,
   * wet, sticker and Pixie's layers included). Each must be a visible, unlocked pixel layer.
   */
  layerIds?: readonly string[];
  /** Jitter seed (default: a new one). The preview and the committed strokes use the same seed. */
  seed?: number;
  /** The undo step's name (default `Erase`). */
  label?: string;
  /** Remove the stickers the path touches on sticker layers (default true). Sticker layers are previewed like any other layer. */
  stickers?: boolean;
}

/** What an erase gesture did once released (`PaintEraseSession.end`). */
export interface PaintEraseResult {
  /** `true` when an undo step was recorded; `false` when the eraser crossed no paint. */
  changed: boolean;
  /** The undo step's name, when one was recorded. */
  label: string | null;
  /** The layers an eraser stroke changed, top first. */
  layerIds: string[];
  /** The recorded eraser strokes' ids (one per layer that kept a stroke). */
  strokeIds: string[];
  /** Stickers removed, by layer. */
  removedStickers: Record<string, string[]>;
  /** Layers left alone at commit, with the reason (removed, hidden or locked during the drag, or refused). */
  skipped: Array<{ layerId: string; reason: string }>;
  /** Everywhere the preview reached (document pixels), or `null` when it painted no dab. */
  bounds: RasterRect | null;
}

/** An eraser drag in progress (`PaintEditorController.beginErase`). */
export interface PaintEraseSession {
  /** The layers the gesture previews and erases. */
  readonly layerIds: readonly string[];
  /** The eraser it paints with (the preset with this gesture's changes). */
  readonly brush: PaintBrush;
  /** The jitter seed the preview and the committed strokes share. */
  readonly seed: number;
  /** Every raw sample so far (document pixels). */
  readonly points: readonly PenPoint[];
  /** Where the preview has erased so far (document pixels), or `null`. */
  readonly bounds: RasterRect | null;
  /** `erasing` while the pen is down, `committing` after `end` until it settles, then `done` or `cancelled`. */
  readonly state: 'erasing' | 'committing' | 'done' | 'cancelled';
  /** Adds pen samples: the view shows them erased at once, on every layer (no undo step yet). */
  push(points: readonly PenPoint[]): void;
  /**
   * Releases the pen: waits for wet paint to be between steps, erases the path from every layer it
   * crossed as one undo step, and keeps the preview until the view shows the result (a colour
   * scheme's replay included). Calling it again returns the same promise.
   */
  end(): Promise<PaintEraseResult>;
  /** Drops the gesture: nothing is erased and the view goes back to the paint as it is. */
  cancel(): void;
}

interface CachedTile {
  src: Tile;
  version: number;
  ox: number;
  oy: number;
  out: Tile | null;
}

interface CachedSurface {
  src: TiledSurface;
  version: number;
  ox: number;
  oy: number;
  out: TiledSurface;
}

/**
 * The preview's coverage and the masked layer surfaces made from it. Pure view state: it never
 * changes a document surface.
 */
export class EraserPreviewMask {
  private readonly dry: DryStroke;
  private readonly apply: Omit<StrokeApply, 'offset'>;
  /** Bumped on every batch of dabs. */
  private version = 0;
  /** The version each coverage tile (document space) last changed in. */
  private readonly tileVersions = new Map<TileKey, number>();
  private readonly tileCache = new Map<string, Map<TileKey, CachedTile>>();
  private readonly surfaceCache = new Map<string, CachedSurface>();
  bounds: RasterRect | null = null;

  constructor(brush: PaintBrush, options: DryStrokeOptions & { selection?: StrokeApply['selection'] }) {
    if (brush.engine !== 'eraser') throw new Error(`EraserPreviewMask needs an eraser brush, not ${brush.engine}.`);
    const { selection = null, ...dry } = options;
    this.dry = new DryStroke(brush, dry);
    this.apply = { mode: 'erase', color: [0, 0, 0, 255], background: [0, 0, 0, 0], opacity: brush.tip.opacity, blend: brush.tip.blend, lockTransparency: false, selection };
  }

  /** Feeds raw samples (already through the stroke's input filter); returns the document rectangles that changed. */
  push(points: readonly PenPoint[]): RasterRect[] {
    return this.track(this.dry.push(points));
  }

  /** Ends the stroke (a tap lays its one dab); returns the document rectangles that changed. */
  finish(): RasterRect[] {
    return this.track(this.dry.finish());
  }

  private track(rects: RasterRect[]): RasterRect[] {
    const dirty = this.dry.coverage.takeDirty();
    if (dirty.length) {
      this.version++;
      for (const key of dirty) this.tileVersions.set(key, this.version);
    }
    for (const r of rects) this.bounds = union(this.bounds, r);
    return rects;
  }

  /** The newest coverage version over a layer tile placed at document `rect`, or `-1` when no coverage reaches it. */
  private versionOver(rect: RasterRect): number {
    let v = -1;
    for (const { tx, ty } of tilesInRect(rect)) {
      const t = this.tileVersions.get(tileKey(tx, ty));
      if (t !== undefined && t > v) v = t;
    }
    return v;
  }

  /** The layer tiles (layer space) that coverage reaches for a layer at `offset`. */
  private reachedTiles(ox: number, oy: number): TileKey[] {
    const keys = new Set<TileKey>();
    for (const key of this.tileVersions.keys()) {
      const { tx, ty } = tileCoord(key);
      for (const t of tilesInRect({ x: tx * TILE - ox, y: ty * TILE - oy, width: TILE, height: TILE })) keys.add(tileKey(t.tx, t.ty));
    }
    return [...keys];
  }

  /**
   * `surface` (a layer's pixels as the view draws them, at `offset`) with the eraser's coverage so far
   * taken out. Returns `surface` itself when the eraser has not reached any of its pixels, and the
   * same object for the same input and coverage, so the compositor's caches hold.
   */
  mask(layerId: string, surface: TiledSurface, offset: { x: number; y: number }): TiledSurface {
    if (surface.channels !== 4 || this.version === 0) return surface;
    const ox = offset.x;
    const oy = offset.y;
    const cachedSurface = this.surfaceCache.get(layerId);
    if (cachedSurface && cachedSurface.src === surface && cachedSurface.version === this.version && cachedSurface.ox === ox && cachedSurface.oy === oy) return cachedSurface.out;
    let tiles = this.tileCache.get(layerId);
    if (!tiles) this.tileCache.set(layerId, (tiles = new Map()));
    let out: Map<TileKey, Tile> | null = null;
    for (const key of this.reachedTiles(ox, oy)) {
      const src = surface.tiles.get(key);
      if (!src) continue;
      const { tx, ty } = tileCoord(key);
      const version = this.versionOver({ x: tx * TILE + ox, y: ty * TILE + oy, width: TILE, height: TILE });
      if (version < 0) continue;
      let hit = tiles.get(key);
      // Keyed on the source tile object (tiles are never mutated once shared) and the coverage
      // version: a wet frame that moved this tile hands in a new object and is masked again.
      if (!hit || hit.src !== src || hit.version !== version || hit.ox !== ox || hit.oy !== oy) {
        hit = { src, version, ox, oy, out: this.maskTile(src, tx, ty, ox, oy) };
        tiles.set(key, hit);
      }
      if (hit.out === src) continue;
      out ??= new Map(surface.tiles);
      if (hit.out) out.set(key, hit.out);
      else out.delete(key);
    }
    const result = out ? new TiledSurface(4, out, surface.defaultValue) : surface;
    this.surfaceCache.set(layerId, { src: surface, version: this.version, ox, oy, out: result });
    return result;
  }

  private maskTile(src: Tile, tx: number, ty: number, ox: number, oy: number): Tile | null {
    if (src.uniform !== null && (src.uniform & 255) === 0) return src;
    const data = applyStrokeToTile(this.dry.coverage, src.data, 4, tx, ty, { ...this.apply, offset: { x: ox, y: oy } });
    // Exactly what the committed eraser stroke does to the layer (it scales alpha only).
    let changed = false;
    for (let i = 3; i < data.length && !changed; i += 4) if (data[i] !== src.data[i]) changed = true;
    if (!changed) return src;
    return finishTile(data, 4, 0);
  }

  /** Whether the coverage so far would take any alpha out of `surface` (at `offset`): the layers worth an eraser stroke. */
  touches(surface: TiledSurface, offset: { x: number; y: number }): boolean {
    if (surface.channels !== 4 || this.version === 0) return false;
    const cov = this.dry.coverage;
    const sel = this.apply.selection;
    for (const key of this.reachedTiles(offset.x, offset.y)) {
      const src = surface.tiles.get(key);
      if (!src) continue;
      if (src.uniform !== null && (src.uniform & 255) === 0) continue;
      const { tx, ty } = tileCoord(key);
      const x0 = tx * TILE + offset.x;
      const y0 = ty * TILE + offset.y;
      for (let y = 0; y < TILE; y++) {
        for (let x = 0; x < TILE; x++) {
          if (src.data[(y * TILE + x) * 4 + 3] === 0) continue;
          const dx = x0 + x;
          const dy = y0 + y;
          if (cov.get(dx, dy) <= 0) continue;
          if (sel && (dx < 0 || dy < 0 || dx >= sel.width || dy >= sel.height || sel.data[dy * sel.width + dx] === 0)) continue;
          return true;
        }
      }
    }
    return false;
  }
}

function union(a: RasterRect | null, b: RasterRect): RasterRect {
  if (!a) return { ...b };
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, width: Math.max(a.x + a.width, b.x + b.width) - x, height: Math.max(a.y + a.height, b.y + b.height) - y };
}
