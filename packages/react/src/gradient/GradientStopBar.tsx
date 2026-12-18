import React, { useEffect, useMemo, useRef } from "react";
import { mixColors, parseColor } from "@pixerate/editor/color";
import { type GradientInterpolation, type GradientStop } from "@pixerate/editor/gradient";

export interface GradientStopBarProps {
  /** 1 stop renders the compact Solid strip with `+ Gradient`; 2+ stops render the inline ramp & stop beads. */
  stops: readonly GradientStop[];
  /** Currently selected stop id. */
  selectedStopId?: string;
  /** Interpolation colour space (`oklab`, `oklch`, `srgb`, `srgb-linear`). */
  interpolation?: GradientInterpolation;
  /** Interpolation choices shown when 2+ stops exist. */
  spaces?: readonly GradientInterpolation[];
  /** Called when the user selects a stop bead. */
  onSelectStop: (id: string) => void;
  /** Called whenever stops are added, moved, reversed, or removed. */
  onChangeStops: (stops: GradientStop[], nextSelectedStopId?: string) => void;
  /** Called when the interpolation space changes. */
  onChangeInterpolation?: (space: GradientInterpolation) => void;
  /** Show interpolation space segmented control when 2+ stops exist. Default `true`. */
  showInterpolation?: boolean;
  /** Show reverse-stops icon button when 2+ stops exist. Default `true`. */
  showReverse?: boolean;
  /** Allow switching from 1 stop -> 2 stops and collapsing 2 stops -> 1 stop. Default `true`. */
  allowCollapseToSingle?: boolean;
  /** Continuous drag lifecycle hooks. */
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
  /** Disable all interactions. Default `false`. */
  disabled?: boolean;
  /** Additional CSS class name. */
  className?: string;
}

const DEFAULT_SPACES: readonly GradientInterpolation[] = ["oklab", "oklch", "srgb"];
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

function sampleRamp(stopsIn: readonly GradientStop[], t: number, space: GradientInterpolation) {
  const stops = [...stopsIn].sort((a, b) => a.offset - b.offset);
  if (stops.length === 0) return { r: 0.42, g: 0.05, b: 0.68, a: 1 };
  if (stops.length === 1) return parseColor(stops[0].color) ?? { r: 0.42, g: 0.05, b: 0.68, a: 1 };
  const u = clamp(t, 0, 1);
  if (u <= stops[0].offset) return parseColor(stops[0].color) ?? { r: 0, g: 0, b: 0, a: 1 };
  if (u >= stops[stops.length - 1].offset) {
    return parseColor(stops[stops.length - 1].color) ?? { r: 0, g: 0, b: 0, a: 1 };
  }
  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    if (u <= b.offset) {
      const span = Math.max(1e-6, b.offset - a.offset);
      const local = clamp((u - a.offset) / span, 0, 1);
      const mixed = mixColors(a.color, b.color, local, { space });
      return (mixed ? parseColor(mixed) : null) ?? { r: 0, g: 0, b: 0, a: 1 };
    }
  }
  return { r: 0, g: 0, b: 0, a: 1 };
}

export function GradientStopBar({
  stops,
  selectedStopId,
  interpolation = "oklab",
  spaces = DEFAULT_SPACES,
  onSelectStop,
  onChangeStops,
  onChangeInterpolation,
  showInterpolation = true,
  showReverse = true,
  allowCollapseToSingle = true,
  onGestureStart,
  onGestureEnd,
  disabled = false,
  className,
}: GradientStopBarProps) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stopsRef = useRef(stops);
  stopsRef.current = stops;

  const sorted = useMemo(() => [...stops].sort((a, b) => a.offset - b.offset), [stops]);
  const activeId = selectedStopId && stops.some((s) => s.id === selectedStopId) ? selectedStopId : sorted[0]?.id ?? "";

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || sorted.length < 2) return;
    const w = (canvas.width = Math.max(160, canvas.clientWidth || 260));
    const h = (canvas.height = Math.max(20, canvas.clientHeight || 30));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const img = ctx.createImageData(w, h);
    for (let x = 0; x < w; x++) {
      const c = sampleRamp(sorted, x / Math.max(1, w - 1), interpolation);
      const R = clamp(Math.round(c.r * 255), 0, 255);
      const G = clamp(Math.round(c.g * 255), 0, 255);
      const B = clamp(Math.round(c.b * 255), 0, 255);
      const A = clamp(Math.round((c.a ?? 1) * 255), 0, 255);
      for (let y = 0; y < h; y++) {
        const idx = (y * w + x) * 4;
        img.data[idx] = R;
        img.data[idx + 1] = G;
        img.data[idx + 2] = B;
        img.data[idx + 3] = A;
      }
    }
    ctx.putImageData(img, 0, 0);
  }, [interpolation, sorted]);

  const handleBranchGradient = () => {
    if (disabled || stops.length === 0) return;
    const base = stops[0];
    const nextId = `s${Date.now().toString(36).slice(-4)}2`;
    const companion = mixColors(base.color, "#ffffff", 0.35, { space: "oklab" }) ?? "#ffffff";
    onChangeStops(
      [
        { ...base, offset: 0 },
        { id: nextId, offset: 1, color: companion, midpoint: 0.5 },
      ],
      nextId,
    );
  };

  if (sorted.length < 2 && allowCollapseToSingle) {
    const baseColor = sorted[0]?.color ?? "#6a0dad";
    return (
      <div
        className={className ? `pixerate-gradient-stop-bar ${className}` : "pixerate-gradient-stop-bar"}
        style={{
          height: "30px",
          borderRadius: "10px",
          padding: "3px 4px 3px 8px",
          background: "var(--pixerate-color-surface, rgba(255, 255, 255, 0.07))",
          border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "8px",
          opacity: disabled ? 0.6 : 1,
        }}
      >
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: "7px",
            fontSize: "11px",
            fontWeight: 500,
            color: "var(--pixerate-color-muted, rgba(244, 244, 247, 0.68))",
          }}
        >
          <span
            aria-hidden="true"
            style={{
              width: "14px",
              height: "14px",
              borderRadius: "999px",
              border: "2px solid #ffffff",
              boxShadow: "0 1px 4px rgba(0, 0, 0, 0.45)",
              background: baseColor,
              flexShrink: 0,
            }}
          />
          <span>Solid colour</span>
        </span>
        <button
          type="button"
          disabled={disabled}
          onClick={handleBranchGradient}
          style={{
            height: "22px",
            padding: "0 9px",
            borderRadius: "7px",
            border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
            background: "var(--pixerate-color-surface, rgba(255, 255, 255, 0.09))",
            color: "inherit",
            font: "inherit",
            fontSize: "11px",
            fontWeight: 500,
            cursor: disabled ? "default" : "pointer",
          }}
        >
          + Gradient
        </button>
      </div>
    );
  }

  const handleTrackClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (disabled || stopsRef.current.length >= 12) return;
    const rect = wrapRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return;
    const offset = clamp(round2((e.clientX - rect.left) / rect.width), 0, 1);
    const sampled = sampleRamp(stopsRef.current, offset, interpolation);
    const hex = `#${[sampled.r, sampled.g, sampled.b]
      .map((c) => clamp(Math.round(c * 255), 0, 255).toString(16).padStart(2, "0"))
      .join("")}`;
    const id = `s${Date.now().toString(36).slice(-4)}${stopsRef.current.length + 1}`;
    const next = [...stopsRef.current, { id, offset, color: hex, midpoint: 0.5 }].sort(
      (a, b) => a.offset - b.offset,
    );
    onChangeStops(next, id);
  };

  const handleBeadPointerDown = (e: React.PointerEvent<HTMLButtonElement>, stop: GradientStop) => {
    if (disabled) return;
    e.stopPropagation();
    e.preventDefault();
    onSelectStop(stop.id);
    onGestureStart?.();
    const startX = e.clientX;
    const startY = e.clientY;
    const rect = wrapRef.current?.getBoundingClientRect();
    let moved = false;

    const cleanup = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };

    const onMove = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - startX, ev.clientY - startY) > 4) moved = true;
      const minCount = allowCollapseToSingle ? 1 : 2;
      if (Math.abs(ev.clientY - startY) > 26 && stopsRef.current.length > minCount) {
        cleanup();
        const filtered = stopsRef.current.filter((s) => s.id !== stop.id);
        onChangeStops(filtered, filtered[0]?.id);
        onGestureEnd?.();
        return;
      }
      if (!moved || !rect || rect.width <= 0) return;
      const nextOffset = clamp(round2((ev.clientX - rect.left) / rect.width), 0, 1);
      const updated = stopsRef.current
        .map((s) => (s.id === stop.id ? { ...s, offset: nextOffset } : s))
        .sort((a, b) => a.offset - b.offset);
      onChangeStops(updated, stop.id);
    };

    const onUp = () => {
      cleanup();
      onGestureEnd?.();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const canRemoveStop = sorted.length > (allowCollapseToSingle ? 1 : 2);

  return (
    <div
      className={className ? `pixerate-gradient-stop-bar ${className}` : "pixerate-gradient-stop-bar"}
      style={{ display: "flex", flexDirection: "column", gap: "6px", opacity: disabled ? 0.6 : 1 }}
    >
      <div
        ref={wrapRef}
        onClick={handleTrackClick}
        style={{
          position: "relative",
          height: "30px",
          borderRadius: "11px",
          border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
          cursor: disabled ? "default" : "copy",
          touchAction: "none",
        }}
      >
        <canvas
          ref={canvasRef}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            borderRadius: "10px",
            display: "block",
          }}
        />
        <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
          {sorted.map((st, idx) => {
            const selected = st.id === activeId;
            return (
              <button
                key={st.id}
                type="button"
                aria-label={`Gradient stop ${idx + 1} at ${Math.round(st.offset * 100)}%`}
                aria-pressed={selected}
                onPointerDown={(e) => handleBeadPointerDown(e, st)}
                onClick={(e) => e.stopPropagation()}
                style={{
                  pointerEvents: "auto",
                  position: "absolute",
                  top: "50%",
                  left: `${st.offset * 100}%`,
                  width: "18px",
                  height: "18px",
                  borderRadius: "999px",
                  border: "2.5px solid #ffffff",
                  backgroundColor: st.color,
                  boxShadow: selected
                    ? "0 0 0 2.5px var(--pixerate-color-accent, #c800de), 0 3px 9px rgba(0,0,0,0.55)"
                    : "0 2px 6px rgba(0,0,0,0.5), 0 0 0 1px rgba(0,0,0,0.3)",
                  transform: `translate(-50%, -50%) scale(${selected ? 1.18 : 1})`,
                  cursor: disabled ? "default" : "grab",
                  padding: 0,
                  zIndex: selected ? 4 : 2,
                }}
              />
            );
          })}
        </div>
      </div>

      {(showInterpolation || showReverse || canRemoveStop) && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: "5px" }}>
          {showInterpolation && onChangeInterpolation ? (
            <div
              role="group"
              aria-label="Interpolation colour space"
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "2px",
                padding: "2px",
                borderRadius: "8px",
                background: "var(--pixerate-color-surface, rgba(255, 255, 255, 0.07))",
                border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
              }}
            >
              {spaces.map((sp) => {
                const active = interpolation === sp;
                const label = sp === "oklab" ? "OKLab" : sp === "oklch" ? "OKLCH" : sp === "srgb" ? "sRGB" : "Linear";
                return (
                  <button
                    key={sp}
                    type="button"
                    aria-pressed={active}
                    disabled={disabled}
                    onClick={() => onChangeInterpolation(sp)}
                    style={{
                      border: 0,
                      background: active ? "rgba(255, 255, 255, 0.14)" : "transparent",
                      color: active ? "inherit" : "var(--pixerate-color-muted, rgba(244, 244, 247, 0.68))",
                      font: "inherit",
                      fontSize: "10.5px",
                      fontWeight: active ? 600 : 500,
                      padding: "3px 7px",
                      borderRadius: "6px",
                      cursor: disabled ? "default" : "pointer",
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ) : (
            <span />
          )}

          <div style={{ display: "flex", alignItems: "center", gap: "4px" }}>
            {showReverse && (
              <button
                type="button"
                aria-label="Reverse gradient"
                title="Reverse gradient"
                disabled={disabled}
                onClick={() =>
                  onChangeStops(
                    stops.map((s) => ({ ...s, offset: round2(1 - s.offset) })).sort((a, b) => a.offset - b.offset),
                  )
                }
                style={{
                  width: "24px",
                  height: "24px",
                  borderRadius: "7px",
                  border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
                  background: "var(--pixerate-color-surface, rgba(255, 255, 255, 0.07))",
                  color: "inherit",
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                ⇄
              </button>
            )}
            {canRemoveStop && (
              <button
                type="button"
                aria-label="Remove selected stop"
                disabled={disabled}
                onClick={() => {
                  const remaining = stops.filter((s) => s.id !== activeId);
                  onChangeStops(remaining, remaining[0]?.id);
                }}
                style={{
                  height: "24px",
                  padding: "0 7px",
                  borderRadius: "7px",
                  border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
                  background: "var(--pixerate-color-surface, rgba(255, 255, 255, 0.07))",
                  color: "inherit",
                  font: "inherit",
                  fontSize: "10.5px",
                  cursor: "pointer",
                }}
              >
                × Stop
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
