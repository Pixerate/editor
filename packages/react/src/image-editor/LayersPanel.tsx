import React, { useEffect, useRef, useState } from 'react';
import type { ImageEditorController, ImageLayer, LayerMenuAction, LayerPanelRow, PixelBuffer } from '@pixerate/editor/image-editor';
import { LayerEffectsPanel } from './LayerEffectsPanel';
import { EdgeColorPanel } from './EdgeColorPanel';
import { VectorMaskEdgesPanel } from './VectorMaskEdgesPanel';
import { SmartObjectPanel } from './SmartObjectPanel';
import {
  BIT_DEPTH_OPTIONS,
  IMAGE_BLEND_MODES,
  PSD_FILE_ACCEPT,
  additiveMixRefusal,
  downloadPsd,
  dropPlacement,
  dropZone,
  maskThumbnailClick,
  vectorMaskThumbnail,
  vectorMaskThumbnailClick,
  layerThumbnailClick,
  openPsdFile,
  layerBadge,
  layerHasThumbnail,
  layerWarning,
  smartFilterRows,
  smartObjectBadge,
  layerEffectsBadge,
  layerMenu,
  layerPanelRows,
  runLayerMenuAction,
} from '@pixerate/editor/image-editor';
import { imageIconButtonClass, imageSelectClass } from './styles';

export interface LayersPanelProps {
  controller: ImageEditorController;
  /** Thumbnail size in px (default 32). */
  thumbnailSize?: number;
  /** Show Open PSD / Export PSD (default true). */
  psd?: boolean;
  /** Base name of exported PSD files (default `image`). */
  psdFileName?: string;
  /** Show the active layer's effects section (default true). */
  effects?: boolean;
  /** Show the active smart object's contents and smart filters section (default true). */
  smartObjects?: boolean;
  className?: string;
}
const rowClass = (active: boolean) =>
  `flex items-center gap-1.5 px-1.5 py-1 rounded cursor-pointer select-none ${active ? 'bg-primary/30 ring-1 ring-primary' : 'hover:bg-muted'}`;

/** Draws a thumbnail (RGBA pixels) into a small canvas; nothing without a 2D context. */
const Thumbnail: React.FC<{ pixels: PixelBuffer | null; size: number; label: string; title?: string; onClick?: (e: React.MouseEvent) => void; selected?: boolean; testId?: string }> = ({
  pixels,
  size,
  label,
  title,
  onClick,
  selected,
  testId,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !pixels || typeof ctx.createImageData !== 'function') return;
    canvas.width = pixels.width;
    canvas.height = pixels.height;
    const img = ctx.createImageData(pixels.width, pixels.height);
    img.data.set(pixels.data as ArrayLike<number>);
    ctx.putImageData(img, 0, 0);
  }, [pixels]);
  return (
    <canvas
      ref={ref}
      role={onClick ? 'button' : 'img'}
      aria-label={label}
      title={title}
      data-testid={testId}
      onClick={onClick}
      style={{ width: size, height: size }}
      className={`shrink-0 rounded bg-[repeating-conic-gradient(#334155_0%_25%,#1e293b_0%_50%)] [background-size:8px_8px] object-contain ${selected ? 'ring-2 ring-foreground' : 'ring-1 ring-border'}`}
    />
  );
};

/**
 * The layer stack, top first: visibility, thumbnails, names (double-click to rename), locks,
 * mask thumbnails (click to paint the mask, Shift-click to disable it, Ctrl/⌘-click to load it
 * as the selection, Alt-click to show it alone in grey, Alt+Shift-click as a red overlay; Ctrl/⌘-click a layer thumbnail to select its pixels), drag to reorder or drop
 * into a group, opacity / fill / blend / clipping for the active layer, and the layer menu
 * (right-click a row, or the ⋯ button), an fx badge on rows with effects (click to switch them
 * on or off) and the active layer's effects. Smart objects show a badge on their thumbnail
 * (double-click it to edit the contents), their smart filters under the row (each with its eye)
 * and the smart object section; while contents are open a bar says so, with Save and Discard.
 * Every action is one undo step on the controller.
 */
export const LayersPanel: React.FC<LayersPanelProps> = ({ controller, thumbnailSize = 32, psd = true, psdFileName = 'image', effects = true, smartObjects = true, className }) => {
  const [, setTick] = useState(0);
  useEffect(() => controller.subscribe(() => setTick((n) => n + 1)), [controller]);
  const [error, setError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<string | null>(null);
  /** Warnings of the last PSD open or export. */
  const [psdNotes, setPsdNotes] = useState<string[]>([]);
  const fileInput = useRef<HTMLInputElement>(null);
  const psdTask = async (fn: () => Promise<string[]>) => {
    try {
      setError(null);
      setPsdNotes(await fn());
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  /** Whether the next slider change records an undo step (the first of a drag does, the rest replace it). */
  const commitNext = useRef(true);

  const state = controller.getState();
  const maskView = controller.getMaskView();
  const rows = layerPanelRows(state.layers, state.activeLayerId);
  const active = controller.getActiveLayer();

  const attempt = (fn: () => unknown) => {
    try {
      setError(null);
      fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const run = async (action: LayerMenuAction) => {
    setMenu(null);
    setError(await runLayerMenuAction(controller, action));
  };
  const prop = (key: 'opacity' | 'fillOpacity' | 'additiveMix', value: number) =>
    attempt(() => {
      controller.setLayerProperties(active!.id, { [key]: value }, commitNext.current);
      commitNext.current = false;
    });
  const sliderEvents = {
    onPointerDown: () => (commitNext.current = true),
    onPointerUp: () => (commitNext.current = true),
    onKeyDown: () => (commitNext.current = true),
  };

  const onDrop = (e: React.DragEvent, row: LayerPanelRow) => {
    e.preventDefault();
    const id = e.dataTransfer.getData('text/x-pixerate-layer') || drag;
    setDrag(null);
    if (!id) return;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const fraction = rect.height ? (e.clientY - rect.top) / rect.height : 0.5;
    const placement = dropPlacement(state.layers, id, row.layer.id, dropZone(fraction, row.layer.type === 'group'));
    if (placement) attempt(() => controller.moveLayer(id, placement));
  };

  const thumb = (layer: ImageLayer) => (layerHasThumbnail(layer) || layer.type === 'smart' ? controller.getLayerThumbnail(layer.id, { maxSide: 64 }) : null);
  const editing = state.editingContents ?? [];
  const maskThumb = (layer: ImageLayer) => (layer.mask && !layer.mask.source ? controller.getLayerThumbnail(layer.id, { maxSide: 64, mask: true }) : null);
  const vectorThumb = (layer: ImageLayer) =>
    layer.vectorMask ? vectorMaskThumbnail(layer.vectorMask, state.imageDimensions.width, state.imageDimensions.height, 64) : null;

  const locked = (layer: ImageLayer) => Boolean(layer.locks?.all || layer.locks?.pixels || layer.locks?.position || layer.locks?.transparency);

  return (
    <div className={`flex flex-col gap-2 text-xs text-foreground ${className ?? ''}`} data-testid="layers-panel" onClick={() => menu && setMenu(null)}>
      {editing.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 rounded bg-primary/15 px-2 py-1 text-foreground ring-1 ring-primary/40" role="status" data-testid="smart-editing">
          <span className="flex-1 min-w-0 truncate">Editing contents: {editing.map((e) => e.name).join(' › ')}</span>
          <button type="button" className={imageIconButtonClass} onClick={() => attempt(() => controller.closeSmartObjectContents(true))}>
            Save &amp; Close
          </button>
          <button type="button" className={imageIconButtonClass} onClick={() => attempt(() => controller.closeSmartObjectContents(false))}>
            Discard
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1" role="toolbar" aria-label="Layer actions">
        <button type="button" className={imageIconButtonClass} onClick={() => run('new-layer')}>New Layer</button>
        <button type="button" className={imageIconButtonClass} onClick={() => run('new-group')}>New Group</button>
        <button type="button" className={imageIconButtonClass} disabled={!active} onClick={() => run('duplicate')}>Duplicate</button>
        <button type="button" className={imageIconButtonClass} disabled={!active} onClick={() => run('add-mask')}>Add Mask</button>
        <button type="button" className={imageIconButtonClass} disabled={!active} onClick={() => run('delete')}>Delete</button>
        <button
          type="button"
          className={imageIconButtonClass}
          aria-label="Layer menu"
          aria-haspopup="menu"
          onClick={(e) => {
            e.stopPropagation();
            const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
            setMenu(menu ? null : { x: r.left, y: r.bottom });
          }}
        >
          ⋯
        </button>
        <select
          aria-label="Bits per channel"
          title="Image › Mode: bits per channel"
          className="rounded bg-muted px-1 py-0.5 text-[11px] text-foreground"
          value={controller.bitDepth}
          onChange={(e) => attempt(() => controller.setBitDepth(Number(e.target.value) as 8 | 16 | 32))}
        >
          {BIT_DEPTH_OPTIONS.map((o) => (
            <option key={o.depth} value={o.depth} title={o.title}>
              {o.label}
            </option>
          ))}
        </select>
        {psd && (
          <>
            <button type="button" className={imageIconButtonClass} onClick={() => fileInput.current?.click()}>Open PSD…</button>
            <button type="button" className={imageIconButtonClass} onClick={() => psdTask(async () => (await downloadPsd(controller, psdFileName)).warnings)}>Export PSD</button>
            <input
              ref={fileInput}
              type="file"
              accept={PSD_FILE_ACCEPT}
              className="hidden"
              data-testid="psd-file-input"
              aria-label="Open a PSD file"
              onChange={(e) => {
                const file = e.currentTarget.files?.[0];
                e.currentTarget.value = '';
                if (file) psdTask(() => openPsdFile(controller, file));
              }}
            />
          </>
        )}
      </div>
      {psdNotes.length > 0 && (
        <ul className="rounded bg-amber-500/10 text-amber-600 px-2 py-1 space-y-0.5" data-testid="psd-warnings" aria-label="PSD warnings">
          {psdNotes.map((n) => (
            <li key={n}>{n}</li>
          ))}
          <li>
            <button type="button" className="underline" onClick={() => setPsdNotes([])}>Dismiss</button>
          </li>
        </ul>
      )}

      {active && (
        <div className="grid grid-cols-2 gap-x-2 gap-y-1 items-center" data-testid="layer-properties">
          <label className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Opacity {Math.round(active.opacity * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              aria-label="Layer opacity"
              value={Math.round(active.opacity * 100)}
              {...sliderEvents}
              onChange={(e) => prop('opacity', Number(e.target.value) / 100)}
              className="accent-primary"
            />
          </label>
          <label className="flex flex-col gap-0.5">
            <span className="text-muted-foreground">Fill {Math.round(((active.type === 'pixel' || active.type === 'smart' ? active.fillOpacity : undefined) ?? 1) * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              aria-label="Layer fill"
              disabled={active.type !== 'pixel' && active.type !== 'smart'}
              value={Math.round(((active.type === 'pixel' || active.type === 'smart' ? active.fillOpacity : undefined) ?? 1) * 100)}
              {...sliderEvents}
              onChange={(e) => prop('fillOpacity', Number(e.target.value) / 100)}
              className="accent-primary disabled:opacity-40"
            />
          </label>
          <select
            aria-label="Layer blend mode"
            className={imageSelectClass}
            value={active.blend}
            onChange={(e) => attempt(() => controller.setLayerProperties(active.id, { blend: e.target.value as never }))}
          >
            {active.type === 'group' && <option value="pass-through">Pass Through</option>}
            {IMAGE_BLEND_MODES.map((m) => (
              <option key={m.id} value={m.id}>{m.label}</option>
            ))}
          </select>
          <label className="flex flex-col gap-0.5" title={additiveMixRefusal(active) ?? '100%: normal over; 0%: adds the layer\'s light (glows, light wraps)'}>
            <span className="text-muted-foreground">Over / Add {Math.round((active.additiveMix ?? 1) * 100)}%</span>
            <input
              type="range"
              min={0}
              max={100}
              aria-label="Layer additive mix"
              disabled={additiveMixRefusal(active) !== null && (active.additiveMix ?? 1) >= 1}
              value={Math.round((active.additiveMix ?? 1) * 100)}
              {...sliderEvents}
              onChange={(e) => prop('additiveMix', Number(e.target.value) / 100)}
              className="accent-primary disabled:opacity-40"
            />
          </label>
          <label className="flex items-center gap-1.5 text-foreground">
            <input
              type="checkbox"
              aria-label="Clip to layer below"
              checked={Boolean(active.clipped)}
              onChange={(e) => attempt(() => controller.setLayerProperties(active.id, { clipped: e.target.checked }))}
              className="accent-primary"
            />
            Clip to below
          </label>
          <div className="col-span-2 flex flex-wrap gap-2 text-muted-foreground" role="group" aria-label="Layer locks">
            {(['pixels', 'transparency', 'position', 'all'] as const).map((k) => (
              <label key={k} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  aria-label={`Lock ${k}`}
                  checked={Boolean(active.locks?.[k])}
                  onChange={(e) => attempt(() => controller.setLayerProperties(active.id, { locks: { ...active.locks, [k]: e.target.checked } }))}
                  className="accent-primary"
                />
                {k}
              </label>
            ))}
          </div>
        </div>
      )}

      {active && (active.type === 'pixel' || active.type === 'shape' || active.type === 'type' || active.type === 'smart') && (
        <EdgeColorPanel key={active.id} controller={controller} layer={active} className="border-t border-border pt-1.5" />
      )}
      {active?.vectorMask && <VectorMaskEdgesPanel controller={controller} layer={active} className="border-t border-border pt-1.5" />}

      {smartObjects && active?.type === 'smart' && <SmartObjectPanel controller={controller} className="border-t border-border pt-1.5" />}
      {effects && active && active.type !== 'adjustment' && <LayerEffectsPanel controller={controller} className="border-t border-border pt-1.5" />}

      <ul className="flex flex-col gap-0.5" role="tree" aria-label="Layers">
        {rows.map((row) => {
          const { layer } = row;
          const badge = smartObjectBadge(state.layers, layer);
          const filterRows = smartFilterRows(layer);
          return (
            <React.Fragment key={layer.id}>
            <li
              role="treeitem"
              aria-selected={row.active}
              aria-level={row.depth + 1}
              data-layer-id={layer.id}
              draggable={!layer.locks?.all}
              onDragStart={(e) => {
                e.dataTransfer.setData('text/x-pixerate-layer', layer.id);
                setDrag(layer.id);
              }}
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => onDrop(e, row)}
              tabIndex={0}
              onClick={() => attempt(() => controller.setActiveLayer(layer.id, 'pixels'))}
              onKeyDown={(e) => {
                if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) {
                  e.preventDefault();
                  attempt(() => controller.setActiveLayer(layer.id, 'pixels'));
                }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                controller.setActiveLayer(layer.id, state.activeLayerId === layer.id ? state.activeTarget : 'pixels');
                setMenu({ x: e.clientX, y: e.clientY });
              }}
              className={rowClass(row.active)}
              style={{ paddingLeft: 6 + row.depth * 14 }}
            >
              <button
                type="button"
                aria-label={layer.visible ? `Hide ${row.label}` : `Show ${row.label}`}
                aria-pressed={layer.visible}
                className="w-4 text-center text-foreground"
                onClick={(e) => {
                  e.stopPropagation();
                  attempt(() => controller.setLayerProperties(layer.id, { visible: !layer.visible }));
                }}
              >
                {layer.visible ? '●' : '○'}
              </button>
              {layer.type === 'group' && (
                <button
                  type="button"
                  aria-label={layer.collapsed ? `Expand ${row.label}` : `Collapse ${row.label}`}
                  className="w-3 text-muted-foreground"
                  onClick={(e) => {
                    e.stopPropagation();
                    attempt(() => controller.setLayerProperties(layer.id, { collapsed: !layer.collapsed }));
                  }}
                >
                  {layer.collapsed ? '▸' : '▾'}
                </button>
              )}
              {row.clipped && <span className="text-muted-foreground" aria-label="Clipped">↳</span>}
              {layerHasThumbnail(layer) ? (
                <span className="relative shrink-0">
                  <Thumbnail
                    pixels={thumb(layer)}
                    size={thumbnailSize}
                    label={`${row.label} pixels`}
                    testId="layer-thumbnail"
                    selected={row.active && state.activeTarget === 'pixels' && Boolean(layer.mask)}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey) {
                        e.stopPropagation();
                        attempt(() => layerThumbnailClick(controller, layer, e));
                      }
                    }}
                  />
                  {layer.type !== 'pixel' && (
                    <span
                      data-testid="layer-kind-badge"
                      className="absolute -bottom-1 -right-1 rounded bg-accent px-0.5 text-[8px] font-bold leading-tight text-foreground ring-1 ring-background"
                    >
                      {layerBadge(layer)}
                    </span>
                  )}
                </span>
              ) : badge ? (
                <span
                  className="relative shrink-0"
                  title={`${badge.label}. Double-click to edit its contents.`}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    attempt(() => controller.editSmartObjectContents(layer.id));
                  }}
                >
                  <Thumbnail
                    pixels={thumb(layer)}
                    size={thumbnailSize}
                    label={`${row.label} pixels`}
                    testId="layer-thumbnail"
                    selected={row.active && state.activeTarget === 'pixels' && Boolean(layer.mask)}
                    onClick={(e) => {
                      if (e.ctrlKey || e.metaKey) {
                        e.stopPropagation();
                        attempt(() => layerThumbnailClick(controller, layer, e));
                      }
                    }}
                  />
                  <span
                    className="absolute -bottom-1 -right-1 rounded bg-accent px-0.5 text-[8px] font-bold leading-tight text-foreground ring-1 ring-background"
                    role="img"
                    aria-label={badge.label}
                    data-testid="smart-object-badge"
                  >
                    {badge.instances > 1 ? '⧉' : '▣'}
                  </span>
                </span>
              ) : (
                <span
                  className="shrink-0 grid place-items-center rounded bg-muted text-[9px] text-muted-foreground ring-1 ring-border"
                  style={{ width: thumbnailSize, height: thumbnailSize }}
                >
                  {layerBadge(layer)}
                </span>
              )}
              {layer.mask && !layer.mask.source && (layer.type === 'pixel' || layer.type === 'smart') && (
                <button
                  type="button"
                  aria-label={`${layer.mask.linked === false ? 'Link' : 'Unlink'} ${row.label} mask`}
                  aria-pressed={layer.mask.linked !== false}
                  title={layer.mask.linked === false ? 'Mask unlinked: it stays put when the layer moves or transforms. Click to link.' : 'Mask linked: it moves with the layer. Click to unlink.'}
                  data-testid="layer-mask-link"
                  className={`shrink-0 text-[10px] leading-none ${layer.mask.linked === false ? 'text-muted-foreground/70' : 'text-foreground'}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    attempt(() => controller.setLayerMaskProps(layer.id, { linked: layer.mask!.linked === false }));
                  }}
                >
                  {layer.mask.linked === false ? '⛓︎̸' : '⛓︎'}
                </button>
              )}
              {layer.mask && (
                <Thumbnail
                  pixels={maskThumb(layer)}
                  size={thumbnailSize}
                  label={`${row.label} mask${layer.mask.enabled === false ? ' (disabled)' : ''}${maskView?.layerId === layer.id ? ' (shown)' : ''}`}
                  title="Alt-click: show the mask alone · Alt+Shift-click: as an overlay"
                  testId="layer-mask-thumbnail"
                  selected={row.active && state.activeTarget === 'mask'}
                  onClick={(e) => {
                    e.stopPropagation();
                    attempt(() => maskThumbnailClick(controller, layer, e));
                  }}
                />
              )}
              {layer.vectorMask && (
                <Thumbnail
                  pixels={vectorThumb(layer)}
                  size={thumbnailSize}
                  label={`${row.label} vector mask${layer.vectorMask.enabled === false ? ' (disabled)' : ''}`}
                  title="Ctrl/⌘-click: load the path as the selection · Shift-click: turn it off or on"
                  testId="layer-vector-mask-thumbnail"
                  onClick={(e) => {
                    e.stopPropagation();
                    attempt(() => vectorMaskThumbnailClick(controller, layer, e));
                  }}
                />
              )}
              {renaming === layer.id ? (
                <input
                  autoFocus
                  aria-label="Layer name"
                  defaultValue={layer.name || row.label}
                  className="flex-1 min-w-0 bg-background border border-border rounded px-1"
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    setRenaming(null);
                    if (e.target.value.trim() && e.target.value !== layer.name) attempt(() => controller.setLayerProperties(layer.id, { name: e.target.value }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
              ) : (
                <span
                  className={`flex-1 min-w-0 truncate ${layer.visible ? '' : 'text-muted-foreground'}`}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    setRenaming(layer.id);
                  }}
                >
                  {row.label}
                </span>
              )}
              {layerWarning(layer) && (
                <span role="img" data-testid="layer-warning" aria-label={layerWarning(layer)!} title={layerWarning(layer)!} className="text-[10px] text-amber-600">
                  ⚠
                </span>
              )}
              {layerEffectsBadge(layer) && (
                <button
                  type="button"
                  data-testid="layer-fx-badge"
                  aria-label={layerEffectsBadge(layer) === 'on' ? `Turn effects off for ${row.label}` : `Turn effects on for ${row.label}`}
                  aria-pressed={layerEffectsBadge(layer) === 'on'}
                  className={`text-[9px] italic font-semibold ${layerEffectsBadge(layer) === 'on' ? 'text-primary text-primary-text' : 'text-muted-foreground/70 line-through'}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    attempt(() => controller.setLayerEffectsEnabled(layer.id, layerEffectsBadge(layer) !== 'on'));
                  }}
                >
                  fx
                </button>
              )}
              {locked(layer) && <span aria-label="Locked" className="text-muted-foreground">🔒</span>}
              {layer.blend !== 'normal' && layer.blend !== 'pass-through' && <span className="text-[9px] text-muted-foreground">{layer.blend}</span>}
            </li>
            {layer.type === 'smart' && (filterRows.length > 0 || layer.smartFilters?.mask) && (
              <li
                role="treeitem"
                aria-level={row.depth + 2}
                aria-selected={false}
                className="flex items-center gap-1.5 px-1.5 py-0.5 text-muted-foreground"
                style={{ paddingLeft: 26 + row.depth * 14 }}
                data-testid="smart-filters-row"
              >
                <button
                  type="button"
                  aria-label={layer.smartFilters?.enabled === false ? `Show smart filters of ${row.label}` : `Hide smart filters of ${row.label}`}
                  aria-pressed={layer.smartFilters?.enabled !== false}
                  className="w-4 text-center"
                  onClick={() => attempt(() => controller.setSmartFiltersEnabled(layer.id, layer.smartFilters?.enabled === false))}
                >
                  {layer.smartFilters?.enabled === false ? '○' : '●'}
                </button>
                {layer.smartFilters?.mask && (
                  <Thumbnail
                    pixels={controller.getLayerThumbnail(layer.id, { maxSide: 64, filterMask: true })}
                    size={Math.round(thumbnailSize * 0.75)}
                    label={`${row.label} filter mask${layer.smartFilters.mask.enabled === false ? ' (disabled)' : ''}`}
                    testId="smart-filter-mask-thumbnail"
                    selected={row.active && state.activeTarget === 'filter-mask'}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (e.shiftKey) attempt(() => controller.setSmartFilterMask(layer.id, 'keep', { enabled: layer.smartFilters!.mask!.enabled === false }));
                      else attempt(() => controller.setActiveLayer(layer.id, 'filter-mask'));
                    }}
                  />
                )}
                <span>Smart Filters</span>
              </li>
            )}
            {filterRows.map((f) => (
              <li
                key={f.filter.id}
                role="treeitem"
                aria-level={row.depth + 2}
                aria-selected={false}
                className={`flex items-center gap-1.5 px-1.5 py-0.5 ${f.filter.enabled && layer.type === 'smart' && layer.smartFilters?.enabled !== false ? 'text-foreground' : 'text-muted-foreground'}`}
                style={{ paddingLeft: 40 + row.depth * 14 }}
                data-filter-id={f.filter.id}
              >
                <button
                  type="button"
                  aria-label={f.filter.enabled ? `Hide ${f.label}` : `Show ${f.label}`}
                  aria-pressed={f.filter.enabled}
                  className="w-4 text-center"
                  onClick={() => attempt(() => controller.updateSmartFilter(layer.id, f.filter.id, { enabled: !f.filter.enabled }))}
                >
                  {f.filter.enabled ? '●' : '○'}
                </button>
                <span className="flex-1 min-w-0 truncate">{f.label}</span>
                {f.filter.blend !== 'normal' && <span className="text-[9px] text-muted-foreground">{f.filter.blend}</span>}
              </li>
            ))}
            </React.Fragment>
          );
        })}
      </ul>

      {error && (
        <p role="alert" className="text-destructive">
          {error}
        </p>
      )}

      {menu && (
        <div
          role="menu"
          aria-label="Layer menu"
          className="fixed z-50 min-w-44 rounded border border-border bg-background py-1 shadow-xl"
          style={{ left: menu.x, top: menu.y }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => e.key === 'Escape' && setMenu(null)}
        >
          {layerMenu(controller).map((item) => (
            <button
              key={item.action}
              type="button"
              role="menuitem"
              disabled={!item.enabled}
              className="block w-full px-3 py-1 text-left hover:bg-muted disabled:opacity-40"
              onClick={() => run(item.action)}
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
