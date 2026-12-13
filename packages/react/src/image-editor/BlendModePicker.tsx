import React, { useEffect, useRef, useState } from 'react';
import type { BlendMode, ImageEditorController, ImageLayer } from '@pixerate/editor/image-editor';
import { IMAGE_BLEND_MODE_GROUPS, imageBlendModeInfo, renderBlendModeSwatch } from '@pixerate/editor/image-editor';

type LayerBlend = BlendMode | 'pass-through';

const SR_ONLY: React.CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  margin: -1,
  overflow: 'hidden',
  clip: 'rect(0 0 0 0)',
  whiteSpace: 'nowrap',
};

export interface BlendSwatchProps {
  /** The blend mode to picture; `pass-through` is pictured as Normal. */
  mode: LayerBlend;
  /** Drawing size in canvas pixels; CSS sizes the element. */
  width?: number;
  height?: number;
  className?: string;
}

/** A small picture of what a blend mode does: a teal disc blended over a warm gradient. */
export const BlendSwatch: React.FC<BlendSwatchProps> = ({ mode, width = 48, height = 36, className }) => {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const ctx = ref.current?.getContext('2d');
    if (!ctx) return;
    const data = renderBlendModeSwatch(mode === 'pass-through' ? 'normal' : mode, width, height);
    ctx.putImageData(new ImageData(new Uint8ClampedArray(data), width, height), 0, 0);
  }, [mode, width, height]);
  return <canvas ref={ref} width={width} height={height} aria-hidden="true" className={`block rounded-[4px] ${className ?? ''}`} />;
};

/** What `actions` gets: the layer, and a way to close the picker. */
export interface BlendModePickerActionsContext {
  layer: ImageLayer;
  close: () => void;
}

export interface BlendModePickerProps {
  controller: ImageEditorController;
  /** The layer whose blend mode this shows and changes. */
  layer: ImageLayer;
  /**
   * More ways to blend the layer, shown above the modes when the picker is open (an app's
   * generative "fit into the scene" actions, for example).
   */
  actions?: (context: BlendModePickerActionsContext) => React.ReactNode;
  /** The heading above the mode tiles; default "Blend mode". */
  modesLabel?: string;
  /** Open at first; default false. */
  defaultOpen?: boolean;
  className?: string;
}

/**
 * A layer's blend mode as a disclosure: closed, one row with a swatch of the mode; open, the host's
 * `actions` and then every image blend mode as a swatch tile, grouped. Hovering a tile with a mouse
 * previews it on the canvas without history; choosing one is one undo step and closes the picker.
 */
export const BlendModePicker: React.FC<BlendModePickerProps> = ({ controller, layer, actions, modesLabel = 'Blend mode', defaultOpen = false, className }) => {
  const [open, setOpen] = useState(defaultOpen);
  const previewFrom = useRef<{ id: string; mode: LayerBlend } | null>(null);
  const latest = useRef(layer);
  latest.current = layer;

  const current = layer.blend as LayerBlend;
  const locked = !!layer.locks?.all;
  const label = current === 'pass-through' ? 'Pass Through' : (imageBlendModeInfo(current)?.label ?? current);
  const summary =
    current === 'normal' ? 'On top, colours unchanged' : current === 'pass-through' ? 'The group’s layers blend as if ungrouped' : 'Mixed with what’s underneath';
  const groups: { id: string; label: string; modes: readonly LayerBlend[] }[] =
    layer.type === 'group' ? [{ id: 'pass-through', label: 'Group', modes: ['pass-through'] }, ...IMAGE_BLEND_MODE_GROUPS] : [...IMAGE_BLEND_MODE_GROUPS];

  const apply = (mode: LayerBlend, history: boolean) => {
    try {
      controller.setLayerProperties(latest.current.id, { blend: mode as never }, history);
    } catch {
      // Refused (locked layer): the tiles are disabled then.
    }
  };
  const endPreview = () => {
    const from = previewFrom.current;
    if (!from) return;
    previewFrom.current = null;
    if (from.id === latest.current.id && latest.current.blend !== from.mode) apply(from.mode, false);
  };
  const preview = (mode: LayerBlend) => {
    if (locked) return;
    if (!previewFrom.current) previewFrom.current = { id: layer.id, mode: current };
    if (mode !== latest.current.blend) apply(mode, false);
  };
  const choose = (mode: LayerBlend) => {
    endPreview();
    if (mode !== latest.current.blend) apply(mode, true);
    setOpen(false);
  };
  const close = () => {
    endPreview();
    setOpen(false);
  };

  // A preview never outlives the picker or its layer.
  useEffect(() => () => endPreview(), [layer.id]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div
      className={`blend-picker flex flex-col gap-2 ${className ?? ''}`}
      data-open={open || undefined}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <button
        type="button"
        className="flex w-full items-center gap-2.5 rounded-md border border-border bg-foreground/[0.03] p-1.5 text-left transition-colors hover:bg-foreground/[0.06] aria-expanded:border-primary/60"
        aria-expanded={open}
        data-blend-summary=""
        onClick={() => (open ? close() : setOpen(true))}
      >
        <BlendSwatch mode={current} className="h-8 w-11 shrink-0" />
        {/* The visible text names the button (WCAG label-in-name); this prefix says what it is. */}
        <span style={SR_ONLY}>Blend mode: </span>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-xs font-semibold text-foreground">{label}</span>{' '}
          <span className="truncate text-[11px] text-muted-foreground">{summary}</span>
        </span>
        <span
          aria-hidden="true"
          className="text-base text-muted-foreground transition-transform duration-200 motion-reduce:transition-none"
          style={{ transform: open ? 'rotate(90deg)' : undefined }}
        >
          ›
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 pt-1">
          {actions?.({ layer, close })}
          <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">{modesLabel}</div>
          <div className="flex flex-col gap-2" role="group" aria-label={modesLabel} onPointerLeave={endPreview}>
            {groups.map((group) => (
              <React.Fragment key={group.id}>
                {(group.id !== 'normal' || layer.type === 'group') && <div className="text-[10px] text-muted-foreground">{group.label}</div>}
                <div className="grid grid-cols-3 gap-1.5">
                  {group.modes.map((mode) => {
                    const info = mode === 'pass-through' ? undefined : imageBlendModeInfo(mode);
                    return (
                      <button
                        key={mode}
                        type="button"
                        className="flex flex-col items-center gap-1 rounded-md border border-transparent bg-foreground/[0.03] p-1 text-[10.5px] text-muted-foreground transition-[border-color,transform] active:scale-[0.97] aria-pressed:border-primary aria-pressed:text-foreground disabled:opacity-40"
                        aria-pressed={current === mode}
                        title={info?.description}
                        disabled={locked}
                        data-blend-mode={mode}
                        onPointerEnter={(e) => e.pointerType === 'mouse' && preview(mode)}
                        onClick={() => choose(mode)}
                      >
                        <BlendSwatch mode={mode} className="aspect-[4/3] w-full" />
                        <span className="leading-tight">{mode === 'pass-through' ? 'Pass Through' : (info?.label ?? mode)}</span>
                      </button>
                    );
                  })}
                </div>
              </React.Fragment>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
