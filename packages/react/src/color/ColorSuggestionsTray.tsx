import React, { useEffect, useMemo, useState } from "react";
import { suggestColors } from "@pixerate/editor/color";

export interface ColorSuggestionsTrayProps {
  /** Base colour used to derive balanced OKLCH companions and palettes. */
  baseColor: string;
  /** Whether the tray is visible (controls the interruptible entrance/exit CSS transition). */
  visible: boolean;
  /** Number of companion swatches (1..8, default 4). */
  count?: number;
  /** Number of 3-colour palette ribbons (0..4, default 2). */
  paletteCount?: number;
  /** Called when a companion colour chip is clicked. */
  onSelectColor: (hex: string) => void;
  /** Optional handler to append a suggestion chip directly as a gradient stop (`+` button shown only when provided). */
  onAddStop?: (hex: string) => void;
  /** Optional handler when a 3-colour palette ribbon is clicked. */
  onSelectPalette?: (colors: string[]) => void;
  /** Anchored placement relative to the picker, or inline flow. Default `'below'`. */
  position?: "below" | "above" | "inline";
  /** Additional CSS class name. */
  className?: string;
}

const EASE_OUT = "cubic-bezier(0.23, 1, 0.32, 1)";
const STAGGER_MS = [0, 40, 75, 105] as const;

export function ColorSuggestionsTray({
  baseColor,
  visible,
  count = 4,
  paletteCount = 2,
  onSelectColor,
  onAddStop,
  onSelectPalette,
  position = "below",
  className,
}: ColorSuggestionsTrayProps) {
  const suggestions = useMemo(
    () => suggestColors(baseColor, { count, paletteCount }),
    [baseColor, count, paletteCount],
  );

  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReducedMotion(mq.matches);
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    if (typeof mq.addEventListener === "function") {
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    }
    mq.addListener?.(onChange);
    return () => mq.removeListener?.(onChange);
  }, []);

  if (!suggestions) return null;

  const isAbove = position === "above";
  const isInline = position === "inline";
  const hiddenY = isAbove ? "6px" : "-6px";

  const trayStyle: React.CSSProperties = {
    boxSizing: "border-box",
    padding: "10px 11px",
    borderRadius: "16px",
    background: "var(--pixerate-color-orb-bg, rgba(20, 21, 27, 0.88))",
    border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
    boxShadow: "0 18px 42px rgba(0, 0, 0, 0.36)",
    backdropFilter: "blur(22px) saturate(1.4)",
    WebkitBackdropFilter: "blur(22px) saturate(1.4)",
    display: "flex",
    flexDirection: "column",
    gap: "7px",
    position: isInline ? "relative" : "absolute",
    ...(isInline
      ? {}
      : {
          left: 0,
          right: 0,
          ...(isAbove ? { bottom: "calc(100% + 8px)" } : { top: "calc(100% + 8px)" }),
          zIndex: 35,
        }),
    transformOrigin: isAbove ? "bottom center" : "top center",
    opacity: visible ? 1 : 0,
    transform: reducedMotion
      ? "none"
      : visible
        ? "translateY(0) scale(1)"
        : `translateY(${hiddenY}) scale(0.96)`,
    pointerEvents: visible ? "auto" : "none",
    transition: reducedMotion
      ? "opacity 160ms linear"
      : visible
        ? `opacity 220ms ${EASE_OUT}, transform 220ms ${EASE_OUT}`
        : `opacity 150ms ${EASE_OUT}, transform 150ms ${EASE_OUT}`,
  };

  return (
    <div
      role="region"
      aria-label="Colour suggestions"
      aria-hidden={!visible}
      data-suggestions={visible ? "visible" : "hidden"}
      className={className ? `pixerate-color-suggestions ${className}` : "pixerate-color-suggestions"}
      style={trayStyle}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          fontSize: "10px",
          fontWeight: 700,
          textTransform: "uppercase",
          letterSpacing: "0.055em",
          color: "var(--pixerate-color-muted, rgba(244, 244, 247, 0.56))",
        }}
      >
        <span>Suggestions</span>
        {onAddStop && <span style={{ fontWeight: 500, opacity: 0.78 }}>+ adds to gradient</span>}
      </div>

      <div
        style={{
          display: "grid",
          gridTemplateColumns: `repeat(${Math.min(4, Math.max(1, suggestions.swatches.length))}, 1fr)`,
          gap: "6px",
        }}
      >
        {suggestions.swatches.map((sw, idx) => {
          const delay = visible && !reducedMotion ? STAGGER_MS[idx % STAGGER_MS.length] : 0;
          return (
            <div
              key={`${sw.role}-${idx}`}
              style={{
                position: "relative",
                height: "30px",
                borderRadius: "9px",
                border: "1px solid rgba(255, 255, 255, 0.18)",
                overflow: "hidden",
                display: "flex",
                alignItems: "stretch",
                backgroundColor: sw.hex,
                opacity: visible ? 1 : 0,
                transform: reducedMotion
                  ? "none"
                  : visible
                    ? "translateY(0) scale(1)"
                    : "translateY(6px) scale(0.95)",
                transition: reducedMotion
                  ? "opacity 160ms linear"
                  : visible
                    ? `opacity 220ms ${EASE_OUT} ${delay}ms, transform 220ms ${EASE_OUT} ${delay}ms`
                    : `opacity 140ms ${EASE_OUT} 0ms, transform 140ms ${EASE_OUT} 0ms`,
              }}
            >
              <button
                type="button"
                aria-label={`${sw.label}: ${sw.name} (${sw.hex})`}
                title={`${sw.name} · ${sw.label} (${sw.hex.toUpperCase()})`}
                onClick={() => onSelectColor(sw.hex)}
                style={{
                  flex: 1,
                  border: 0,
                  background: "transparent",
                  cursor: "pointer",
                  padding: 0,
                }}
              />
              {onAddStop && (
                <button
                  type="button"
                  aria-label={`Add ${sw.name} as gradient stop`}
                  title={`Add ${sw.hex.toUpperCase()} as gradient stop`}
                  onClick={(e) => {
                    e.stopPropagation();
                    onAddStop(sw.hex);
                  }}
                  style={{
                    position: "absolute",
                    right: "3px",
                    top: "3px",
                    width: "15px",
                    height: "15px",
                    borderRadius: "999px",
                    border: "1px solid rgba(255, 255, 255, 0.45)",
                    background: "rgba(15, 16, 22, 0.62)",
                    color: "#ffffff",
                    fontSize: "11px",
                    lineHeight: 1,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    cursor: "pointer",
                    padding: 0,
                  }}
                >
                  +
                </button>
              )}
            </div>
          );
        })}
      </div>

      {suggestions.palettes.length > 0 && onSelectPalette && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: `repeat(${Math.min(2, suggestions.palettes.length)}, 1fr)`,
            gap: "6px",
          }}
        >
          {suggestions.palettes.map((pal, idx) => {
            const delay = visible && !reducedMotion ? 130 + idx * 20 : 0;
            return (
              <button
                key={pal.id}
                type="button"
                aria-label={`${pal.name} palette`}
                onClick={() => onSelectPalette(pal.colors)}
                style={{
                  height: "22px",
                  borderRadius: "8px",
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                  background: `linear-gradient(90deg, ${pal.colors.join(", ")})`,
                  cursor: "pointer",
                  padding: 0,
                  overflow: "hidden",
                  position: "relative",
                  opacity: visible ? 1 : 0,
                  transform: reducedMotion
                    ? "none"
                    : visible
                      ? "translateY(0) scale(1)"
                      : "translateY(6px) scale(0.95)",
                  transition: reducedMotion
                    ? "opacity 160ms linear"
                    : visible
                      ? `opacity 220ms ${EASE_OUT} ${delay}ms, transform 220ms ${EASE_OUT} ${delay}ms`
                      : `opacity 140ms ${EASE_OUT} 0ms, transform 140ms ${EASE_OUT} 0ms`,
                }}
              >
                <span
                  style={{
                    position: "absolute",
                    inset: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "9.5px",
                    fontWeight: 600,
                    color: "#ffffff",
                    textShadow: "0 1px 3px rgba(0, 0, 0, 0.7)",
                    background: "linear-gradient(to bottom, rgba(0,0,0,0.08), rgba(0,0,0,0.28))",
                  }}
                >
                  {pal.name}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
