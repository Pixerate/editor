import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type ColorPickerState,
  formatHex,
  hsvToRgb,
  nameColor,
  parseColor,
  pickerAlphaBackground,
  pickerKeyStep,
  pickerStateFromAlpha,
  pickerStateFromColor,
  pickerStateFromHue,
  pickerStateToHex,
} from "@pixerate/editor/color";
import { ColorSuggestionsTray } from "./ColorSuggestionsTray";

export interface ColorOrbProps {
  /** Current colour value (any valid CSS colour string). */
  value: string;
  /** Called whenever the colour changes. */
  onChange: (value: string) => void;
  /** Whether the optional alpha/opacity slider is shown and alpha hex values emitted. Default `false`. */
  alpha?: boolean;
  /** Render the top header pill (swatch preview, perceptual name, editable hex, optional eyedropper). Default `true`. */
  showHeader?: boolean;
  /** Display the perceptual colour name beside the hex field in the header. Default `true`. */
  showName?: boolean;
  /** Display the delayed OKLCH suggestion tray when idle. Default `true`. */
  showSuggestions?: boolean;
  /** Idle delay in ms before showing suggestions after drag release. Default `1500`. */
  suggestionDelayMs?: number;
  /** Play the optional built-in colour-matched release shockwave pulse on pointerup. Default `true`. */
  pulseEffect?: boolean;
  /** Optional external callback fired on drag release (e.g. to trigger a Flair Metal effect). */
  onReleasePulse?: (hex: string) => void;
  /** Optional eyedropper trigger handler (renders an eyedropper button in the header when provided). */
  onEyedropper?: () => void;
  /** Whether an external eyedropper tool is currently active. */
  eyedropperActive?: boolean;
  /** Optional handler to add a suggested swatch directly as a gradient stop. */
  onAddSuggestion?: (hex: string) => void;
  /** Optional handler when a suggested 3-colour palette ribbon is picked. */
  onSelectPalette?: (colors: string[]) => void;
  /** Compact geometry for tight inspector embedding. Default `false`. */
  compact?: boolean;
  /** Called when a continuous drag or keyboard interaction starts. */
  onGestureStart?: () => void;
  /** Called when a continuous drag or keyboard interaction ends. */
  onGestureEnd?: () => void;
  /** Disable all pointer and keyboard interactions. Default `false`. */
  disabled?: boolean;
  /** Placement for the suggestions tray. Default `'below'`. */
  suggestionsPosition?: "below" | "above" | "inline";
  /** Additional CSS class name. */
  className?: string;
  /** Optional DOM id. */
  id?: string;
  /** Accessible label for the colour orb region. */
  "aria-label"?: string;
}

const DEFAULT_STATE: ColorPickerState = { h: 274, s: 0.92, v: 0.68, alpha: 1 };
const CHECKER_BG =
  "linear-gradient(45deg, #3f3f46 25%, transparent 25%), linear-gradient(-45deg, #3f3f46 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #3f3f46 75%), linear-gradient(-45deg, transparent 75%, #3f3f46 75%)";

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mod = (v: number, m: number) => ((v % m) + m) % m;

function arcPoint(cx: number, cy: number, radius: number, deg: number) {
  const rad = (deg * Math.PI) / 180;
  return { x: cx + Math.cos(rad) * radius, y: cy + Math.sin(rad) * radius };
}

export function ColorOrb({
  value,
  onChange,
  alpha = false,
  showHeader = true,
  showName = true,
  showSuggestions = true,
  suggestionDelayMs = 1500,
  pulseEffect = true,
  onReleasePulse,
  onEyedropper,
  eyedropperActive = false,
  onAddSuggestion,
  onSelectPalette,
  compact = false,
  onGestureStart,
  onGestureEnd,
  disabled = false,
  suggestionsPosition = "below",
  className,
  id,
  "aria-label": ariaLabel = "Luminous colour orb",
}: ColorOrbProps) {
  const [pickerState, setPickerState] = useState<ColorPickerState>(
    () => pickerStateFromColor(value) ?? DEFAULT_STATE,
  );
  const [isDragging, setIsDragging] = useState(false);
  const [suggestionsVisible, setSuggestionsVisible] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [textDraft, setTextDraft] = useState(() =>
    pickerStateToHex(pickerStateFromColor(value) ?? DEFAULT_STATE, false).toUpperCase(),
  );
  const [isInvalid, setIsInvalid] = useState(false);

  const stateRef = useRef(pickerState);
  stateRef.current = pickerState;

  const orbRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const alphaRef = useRef<HTMLDivElement>(null);
  const pulseCanvasRef = useRef<HTMLCanvasElement>(null);
  const pulsesRef = useRef<Array<{ t: number; color: string }>>([]);
  const pulseRafRef = useRef<number | null>(null);
  const suggTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const orbSize = compact ? 192 : 204;
  const discSize = compact ? 144 : 154;
  const arcR = compact ? 84 : 90;
  const mid = orbSize / 2;

  const hideSuggestionsNow = useCallback(() => {
    if (suggTimerRef.current) {
      clearTimeout(suggTimerRef.current);
      suggTimerRef.current = null;
    }
    setSuggestionsVisible(false);
  }, []);

  const scheduleSuggestions = useCallback(() => {
    if (!showSuggestions || disabled) return;
    if (suggTimerRef.current) clearTimeout(suggTimerRef.current);
    suggTimerRef.current = setTimeout(() => {
      suggTimerRef.current = null;
      setSuggestionsVisible(true);
    }, Math.max(0, suggestionDelayMs));
  }, [disabled, showSuggestions, suggestionDelayMs]);

  useEffect(() => {
    if (!showSuggestions || disabled) {
      hideSuggestionsNow();
      return;
    }
    scheduleSuggestions();
    return () => {
      if (suggTimerRef.current) clearTimeout(suggTimerRef.current);
    };
  }, [showSuggestions, disabled, scheduleSuggestions, hideSuggestionsNow]);

  useEffect(() => {
    if (isDragging) return;
    const derived = pickerStateFromColor(value, stateRef.current);
    if (derived) {
      setPickerState(derived);
      if (!isTyping) {
        setTextDraft(pickerStateToHex({ ...derived, alpha: 1 }, false).toUpperCase());
        setIsInvalid(false);
      }
    }
  }, [value, isDragging, isTyping]);

  useEffect(() => {
    return () => {
      if (pulseRafRef.current !== null) cancelAnimationFrame(pulseRafRef.current);
      if (suggTimerRef.current) clearTimeout(suggTimerRef.current);
    };
  }, []);

  const triggerReleasePulse = useCallback(
    (hex: string) => {
      onReleasePulse?.(hex);
      if (!pulseEffect) return;
      if (typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) {
        return;
      }
      const canvas = pulseCanvasRef.current;
      if (!canvas) return;
      pulsesRef.current.push({ t: performance.now(), color: hex });
      if (pulsesRef.current.length > 4) pulsesRef.current.shift();
      if (pulseRafRef.current !== null) return;

      const tick = (now: number) => {
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          pulseRafRef.current = null;
          return;
        }
        const size = (canvas.width = canvas.clientWidth || orbSize + 48);
        canvas.height = size;
        const cMid = size / 2;
        const baseR = compact ? 82 : 88;
        ctx.clearRect(0, 0, size, size);
        pulsesRef.current = pulsesRef.current.filter((p) => now - p.t < 520);

        for (const p of pulsesRef.current) {
          const u = clamp((now - p.t) / 520, 0, 1);
          const ease = 1 - Math.pow(1 - u, 3);
          const rgb = parseColor(p.color) ?? { r: 0.42, g: 0.05, b: 0.68, a: 1 };
          const rgbStr = `${Math.round(rgb.r * 255)}, ${Math.round(rgb.g * 255)}, ${Math.round(rgb.b * 255)}`;
          ctx.save();
          ctx.strokeStyle = `rgba(${rgbStr}, ${(1 - u) * 0.78})`;
          ctx.lineWidth = 4.5 * (1 - u * 0.7);
          ctx.shadowColor = `rgba(${rgbStr}, 0.9)`;
          ctx.shadowBlur = 16 * (1 - u);
          ctx.beginPath();
          ctx.arc(cMid, cMid, baseR + ease * 24, 0, Math.PI * 2);
          ctx.stroke();

          const echoU = clamp((u - 0.08) / 0.92, 0, 1);
          if (echoU > 0) {
            const echoEase = 1 - Math.pow(1 - echoU, 3);
            ctx.strokeStyle = `rgba(${rgbStr}, ${(1 - echoU) * 0.36})`;
            ctx.lineWidth = 2;
            ctx.shadowBlur = 8 * (1 - echoU);
            ctx.beginPath();
            ctx.arc(cMid, cMid, baseR + 4 + echoEase * 30, 0, Math.PI * 2);
            ctx.stroke();
          }
          ctx.restore();
        }

        if (pulsesRef.current.length > 0) {
          pulseRafRef.current = requestAnimationFrame(tick);
        } else {
          pulseRafRef.current = null;
        }
      };

      pulseRafRef.current = requestAnimationFrame(tick);
    },
    [compact, onReleasePulse, orbSize, pulseEffect],
  );

  const emitChange = useCallback(
    (next: ColorPickerState) => {
      stateRef.current = next;
      setPickerState(next);
      setTextDraft(pickerStateToHex({ ...next, alpha: 1 }, false).toUpperCase());
      setIsInvalid(false);
      const emitted = pickerStateToHex(alpha ? next : { ...next, alpha: 1 }, false);
      onChange(emitted);
      return emitted;
    },
    [alpha, onChange],
  );

  const currentSolidHex = useMemo(
    () => pickerStateToHex({ ...pickerState, alpha: 1 }, false),
    [pickerState],
  );
  const currentEmittedHex = useMemo(
    () => pickerStateToHex(alpha ? pickerState : { ...pickerState, alpha: 1 }, false),
    [alpha, pickerState],
  );
  const pureHueHex = useMemo(
    () => formatHex(hsvToRgb({ h: pickerState.h, s: 1, v: 1, alpha: 1 })),
    [pickerState.h],
  );
  const colorName = useMemo(
    () => (showName ? nameColor(currentSolidHex)?.name ?? "" : ""),
    [currentSolidHex, showName],
  );

  const handleOrbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const target = orbRef.current;
    if (!target) return;
    try {
      target.setPointerCapture?.(e.pointerId);
    } catch {}
    setIsDragging(true);
    hideSuggestionsNow();
    onGestureStart?.();

    const rect = target.getBoundingClientRect();
    const updateAt = (clientX: number, clientY: number) => {
      if (rect.width <= 0 || rect.height <= 0) return;
      const nx = clamp((clientX - rect.left) / rect.width, 0, 1);
      const ny = clamp((clientY - rect.top) / rect.height, 0, 1);
      const s = clamp((nx - 0.12) / 0.76, 0, 1);
      const v = clamp(1 - (ny - 0.14) / 0.72, 0, 1);
      emitChange({ ...stateRef.current, s, v });
    };

    updateAt(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => updateAt(ev.clientX, ev.clientY);
    const onUp = (ev: PointerEvent) => {
      try {
        target.releasePointerCapture?.(ev.pointerId);
      } catch {}
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setIsDragging(false);
      onGestureEnd?.();
      triggerReleasePulse(pickerStateToHex({ ...stateRef.current, alpha: 1 }, false));
      scheduleSuggestions();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleArcPointerDown = (e: React.PointerEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const svg = svgRef.current;
    if (!svg) return;
    try {
      svg.setPointerCapture?.(e.pointerId);
    } catch {}
    setIsDragging(true);
    hideSuggestionsNow();
    onGestureStart?.();

    const rect = svg.getBoundingClientRect();
    const updateHueAt = (clientX: number, clientY: number) => {
      if (rect.width <= 0 || rect.height <= 0) return;
      const lx = ((clientX - rect.left) / rect.width) * orbSize - mid;
      const ly = ((clientY - rect.top) / rect.height) * orbSize - mid;
      let deg = mod((Math.atan2(ly, lx) * 180) / Math.PI, 360);
      if (deg > 270) deg = 15;
      const t = clamp((165 - clamp(deg, 15, 165)) / 150, 0, 1);
      emitChange(pickerStateFromHue(stateRef.current, t === 1 ? 0.9999 : t));
    };

    updateHueAt(e.clientX, e.clientY);
    const onMove = (ev: PointerEvent) => updateHueAt(ev.clientX, ev.clientY);
    const onUp = (ev: PointerEvent) => {
      try {
        svg.releasePointerCapture?.(ev.pointerId);
      } catch {}
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      setIsDragging(false);
      onGestureEnd?.();
      triggerReleasePulse(pickerStateToHex({ ...stateRef.current, alpha: 1 }, false));
      scheduleSuggestions();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const handleAlphaPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return;
    e.preventDefault();
    const track = alphaRef.current;
    if (!track) return;
    try {
      track.setPointerCapture?.(e.pointerId);
    } catch {}
    onGestureStart?.();
    const rect = track.getBoundingClientRect();
    const updateAt = (clientX: number) => {
      if (rect.width <= 0) return;
      const t = clamp((clientX - rect.left) / rect.width, 0, 1);
      emitChange(pickerStateFromAlpha(stateRef.current, t));
    };
    updateAt(e.clientX);
    const onMove = (ev: PointerEvent) => updateAt(ev.clientX);
    const onUp = (ev: PointerEvent) => {
      try {
        track.releasePointerCapture?.(ev.pointerId);
      } catch {}
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      onGestureEnd?.();
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
  };

  const commitTextDraft = () => {
    setIsTyping(false);
    const parsed = pickerStateFromColor(textDraft, stateRef.current);
    if (parsed) {
      setIsInvalid(false);
      const next = alpha ? { ...parsed, alpha: stateRef.current.alpha } : { ...parsed, alpha: 1 };
      emitChange(next);
      triggerReleasePulse(pickerStateToHex({ ...next, alpha: 1 }, false));
    } else {
      setIsInvalid(true);
    }
  };

  // Precompute upper colour crown & bottom hue arc geometry
  const uStart = arcPoint(mid, mid, arcR, 195);
  const uEnd = arcPoint(mid, mid, arcR, 345);
  const bStart = arcPoint(mid, mid, arcR, 165);
  const bEnd = arcPoint(mid, mid, arcR, 15);
  const hueKnob = arcPoint(mid, mid, arcR, 165 - (pickerState.h / 360) * 150);

  const hueSegments = useMemo(() => {
    const out: Array<{ d: string; color: string }> = [];
    for (let i = 0; i < 36; i++) {
      const p0 = arcPoint(mid, mid, arcR, 165 - (i / 36) * 150);
      const p1 = arcPoint(mid, mid, arcR, 165 - ((i + 1.05) / 36) * 150);
      const col = formatHex(hsvToRgb({ h: (i / 36) * 360, s: 1, v: 1, alpha: 1 }));
      out.push({ d: `M ${p0.x} ${p0.y} A ${arcR} ${arcR} 0 0 0 ${p1.x} ${p1.y}`, color: col });
    }
    return out;
  }, [arcR, mid]);

  const crownRgb = parseColor(currentSolidHex) ?? { r: 0.42, g: 0.05, b: 0.68, a: 1 };
  const crownGlow = `rgba(${Math.round(crownRgb.r * 255)}, ${Math.round(crownRgb.g * 255)}, ${Math.round(crownRgb.b * 255)}, ${isDragging ? 0.72 : 0.42})`;

  return (
    <div
      id={id}
      role="group"
      aria-label={ariaLabel}
      className={className ? `pixerate-color-orb ${className}` : "pixerate-color-orb"}
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        gap: compact ? "8px" : "9px",
        userSelect: "none",
        opacity: disabled ? 0.6 : 1,
        pointerEvents: disabled ? "none" : "auto",
      }}
    >
      {showHeader && (
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "6px",
          }}
        >
          <div
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              padding: "3px 8px 3px 4px",
              borderRadius: "999px",
              background: "var(--pixerate-color-surface, rgba(255, 255, 255, 0.07))",
              border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
              height: "28px",
              minWidth: 0,
              flex: 1,
            }}
          >
            <span
              aria-hidden="true"
              style={{
                width: "18px",
                height: "18px",
                borderRadius: "999px",
                border: "1.5px solid rgba(255, 255, 255, 0.55)",
                background: currentEmittedHex,
                flexShrink: 0,
              }}
            />
            {showName && (
              <span
                style={{
                  fontSize: "11px",
                  fontWeight: 500,
                  color: "var(--pixerate-color-muted, rgba(244, 244, 247, 0.68))",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  minWidth: 0,
                }}
              >
                {colorName}
              </span>
            )}
            <input
              type="text"
              value={textDraft}
              disabled={disabled}
              aria-label="Hex colour value"
              aria-invalid={isInvalid ? "true" : undefined}
              onChange={(e) => {
                setIsTyping(true);
                setTextDraft(e.target.value);
                setIsInvalid(false);
              }}
              onBlur={commitTextDraft}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  commitTextDraft();
                  e.currentTarget.blur();
                } else if (e.key === "Escape") {
                  setIsTyping(false);
                  setTextDraft(currentSolidHex.toUpperCase());
                  setIsInvalid(false);
                  e.currentTarget.blur();
                }
              }}
              style={{
                width: "58px",
                border: 0,
                background: "transparent",
                color: isInvalid ? "#f87171" : "inherit",
                fontFamily: '"SF Mono", ui-monospace, Menlo, monospace',
                fontVariantNumeric: "tabular-nums",
                fontSize: "11px",
                fontWeight: 600,
                outline: "none",
                marginLeft: "auto",
                textAlign: "right",
                padding: 0,
              }}
            />
          </div>

          {onEyedropper && (
            <button
              type="button"
              aria-label="Sample colour from canvas"
              aria-pressed={eyedropperActive}
              onClick={onEyedropper}
              style={{
                width: "28px",
                height: "28px",
                borderRadius: "8px",
                border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
                background: eyedropperActive
                  ? "var(--pixerate-color-accent, #c800de)"
                  : "var(--pixerate-color-surface, rgba(255, 255, 255, 0.07))",
                color: eyedropperActive ? "#ffffff" : "inherit",
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                cursor: "pointer",
                padding: 0,
                flexShrink: 0,
              }}
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d="m2 22 1-1h3l9-9" />
                <path d="M3 21v-3l9-9" />
                <path d="m15 6 3.4-3.4a2.1 2.1 0 1 1 3 3L18 9l.4.4a2.1 2.1 0 1 1-3 3l-3.8-3.8a2.1 2.1 0 1 1 3-3l.4.4Z" />
              </svg>
            </button>
          )}
        </div>
      )}

      {/* Luminous Orb Stage */}
      <div
        style={{
          position: "relative",
          width: `${orbSize}px`,
          height: `${orbSize}px`,
          margin: "0 auto",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <canvas
          ref={pulseCanvasRef}
          aria-hidden="true"
          style={{
            position: "absolute",
            inset: "-24px",
            width: "calc(100% + 48px)",
            height: "calc(100% + 48px)",
            pointerEvents: "none",
            zIndex: 1,
          }}
        />

        <div
          ref={orbRef}
          role="slider"
          tabIndex={disabled ? -1 : 0}
          aria-label="Saturation and brightness orb"
          aria-valuenow={Math.round(pickerState.v * 100)}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuetext={`Saturation ${Math.round(pickerState.s * 100)}%, Brightness ${Math.round(pickerState.v * 100)}%`}
          onPointerDown={handleOrbPointerDown}
          onKeyDown={(e) => {
            const next = pickerKeyStep(stateRef.current, "area", e.key, e.shiftKey);
            if (next) {
              e.preventDefault();
              emitChange(next);
            }
          }}
          style={{
            position: "relative",
            width: `${discSize}px`,
            height: `${discSize}px`,
            borderRadius: "999px",
            cursor: disabled ? "default" : "crosshair",
            touchAction: "none",
            overflow: "hidden",
            zIndex: 2,
            outline: "none",
            boxShadow: "0 12px 28px rgba(0, 0, 0, 0.36), 0 0 0 1.5px rgba(255, 255, 255, 0.20) inset",
            background: `radial-gradient(circle at 34% 26%, rgba(255,255,255,0.42), transparent 52%), linear-gradient(to top, rgba(0,0,0,0.90), transparent 68%), linear-gradient(to right, rgba(255,255,255,0.88), ${pureHueHex})`,
          }}
        >
          <div
            style={{
              position: "absolute",
              left: `${clamp(pickerState.s * 76 + 12, 12, 88)}%`,
              top: `${clamp((1 - pickerState.v) * 72 + 14, 14, 86)}%`,
              width: "19px",
              height: "19px",
              borderRadius: "999px",
              border: "2.5px solid #ffffff",
              boxShadow: "0 0 0 1.5px rgba(0, 0, 0, 0.5), 0 3px 8px rgba(0, 0, 0, 0.42)",
              transform: "translate(-50%, -50%)",
              pointerEvents: "none",
              backgroundColor: currentSolidHex,
            }}
          />
        </div>

        <svg
          ref={svgRef}
          viewBox={`0 0 ${orbSize} ${orbSize}`}
          style={{
            position: "absolute",
            inset: 0,
            width: "100%",
            height: "100%",
            zIndex: 3,
            overflow: "visible",
            pointerEvents: "none",
          }}
        >
          <path
            d={`M ${uStart.x} ${uStart.y} A ${arcR} ${arcR} 0 0 1 ${uEnd.x} ${uEnd.y}`}
            fill="none"
            stroke="rgba(255, 255, 255, 0.14)"
            strokeWidth={10}
            strokeLinecap="round"
          />
          <path
            d={`M ${uStart.x} ${uStart.y} A ${arcR} ${arcR} 0 0 1 ${uEnd.x} ${uEnd.y}`}
            fill="none"
            stroke={currentSolidHex}
            strokeWidth={isDragging ? 14 : 9.5}
            strokeLinecap="round"
            style={{
              opacity: isDragging ? 1 : 0.96,
              filter: `drop-shadow(0 0 ${isDragging ? 12 : 6}px ${crownGlow})`,
              transition:
                "stroke-width 170ms cubic-bezier(0.23, 1, 0.32, 1), opacity 170ms cubic-bezier(0.23, 1, 0.32, 1)",
            }}
          />
          {hueSegments.map((seg, i) => (
            <path key={i} d={seg.d} fill="none" stroke={seg.color} strokeWidth={7} strokeLinecap="round" />
          ))}
          <path
            d={`M ${bStart.x} ${bStart.y} A ${arcR} ${arcR} 0 0 0 ${bEnd.x} ${bEnd.y}`}
            fill="none"
            stroke="transparent"
            strokeWidth={26}
            style={{ pointerEvents: "auto", cursor: "pointer" }}
            onPointerDown={handleArcPointerDown}
          />
          <circle
            cx={hueKnob.x}
            cy={hueKnob.y}
            r={7.5}
            fill={pureHueHex}
            stroke="#ffffff"
            strokeWidth={2.5}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label="Hue"
            aria-valuenow={Math.round(pickerState.h)}
            aria-valuemin={0}
            aria-valuemax={360}
            onPointerDown={handleArcPointerDown}
            onKeyDown={(e) => {
              const next = pickerKeyStep(stateRef.current, "hue", e.key, e.shiftKey);
              if (next) {
                e.preventDefault();
                emitChange(next);
              }
            }}
            style={{ pointerEvents: "auto", cursor: "grab", outline: "none" }}
          />
        </svg>
      </div>

      {/* Optional Alpha / Opacity Slider */}
      {alpha && (
        <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
          <div
            ref={alphaRef}
            role="slider"
            tabIndex={disabled ? -1 : 0}
            aria-label="Opacity"
            aria-valuenow={Math.round(pickerState.alpha * 100)}
            aria-valuemin={0}
            aria-valuemax={100}
            onPointerDown={handleAlphaPointerDown}
            onKeyDown={(e) => {
              const next = pickerKeyStep(stateRef.current, "alpha", e.key, e.shiftKey);
              if (next) {
                e.preventDefault();
                emitChange(next);
              }
            }}
            style={{
              position: "relative",
              flex: 1,
              height: "14px",
              borderRadius: "999px",
              backgroundImage: CHECKER_BG,
              backgroundSize: "8px 8px",
              backgroundPosition: "0 0, 0 4px, 4px -4px, -4px 0",
              border: "1px solid var(--pixerate-color-orb-border, rgba(255, 255, 255, 0.14))",
              cursor: disabled ? "default" : "pointer",
              touchAction: "none",
              outline: "none",
              overflow: "hidden",
            }}
          >
            <div style={{ position: "absolute", inset: 0, background: pickerAlphaBackground(pickerState) }} />
            <div
              style={{
                position: "absolute",
                top: "50%",
                left: `${pickerState.alpha * 100}%`,
                width: "14px",
                height: "14px",
                borderRadius: "999px",
                border: "2px solid #ffffff",
                boxShadow: "0 1px 4px rgba(0, 0, 0, 0.5)",
                transform: "translate(-50%, -50%)",
                backgroundColor: currentSolidHex,
                pointerEvents: "none",
              }}
            />
          </div>
          <span
            style={{
              width: "36px",
              textAlign: "right",
              fontFamily: '"SF Mono", ui-monospace, Menlo, monospace',
              fontVariantNumeric: "tabular-nums",
              fontSize: "11px",
              color: "var(--pixerate-color-muted, rgba(244, 244, 247, 0.68))",
              flexShrink: 0,
            }}
          >
            {Math.round(pickerState.alpha * 100)}%
          </span>
        </div>
      )}

      {showSuggestions && (
        <ColorSuggestionsTray
          baseColor={currentSolidHex}
          visible={suggestionsVisible && !isDragging}
          onSelectColor={(hex) => {
            const parsed = parseColor(hex);
            if (!parsed) return;
            const next = pickerStateFromColor(hex, stateRef.current);
            if (!next) return;
            const withAlpha = alpha ? { ...next, alpha: stateRef.current.alpha } : { ...next, alpha: 1 };
            emitChange(withAlpha);
            triggerReleasePulse(hex);
          }}
          onAddStop={onAddSuggestion}
          onSelectPalette={onSelectPalette}
          position={suggestionsPosition}
        />
      )}
    </div>
  );
}
