import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type GradientInterpolation, type GradientStop } from "@pixerate/editor/gradient";
import { ColorOrb } from "../color/ColorOrb";
import { ColorSuggestionsTray } from "../color/ColorSuggestionsTray";
import { GradientStopBar } from "./GradientStopBar";

export interface LuminousFillEditorProps {
  /** Gradient or solid stops (`1` stop = solid colour, `2+` stops = gradient). */
  stops: readonly GradientStop[];
  /** Currently active stop id edited by the Luminous Orb. */
  selectedStopId?: string;
  /** Interpolation space used when 2+ stops exist. Default `'oklab'`. */
  interpolation?: GradientInterpolation;
  /** Called when stops are updated. */
  onChangeStops: (stops: GradientStop[], nextSelectedStopId?: string) => void;
  /** Called when the selected stop changes. */
  onSelectStop?: (stopId: string) => void;
  /** Called when the interpolation space changes. */
  onChangeInterpolation?: (space: GradientInterpolation) => void;
  /** Enable inline GradientStopBar & `+ Gradient` / `+` suggestion stop additions. Default `true`. */
  allowGradient?: boolean;
  /** Show optional opacity/alpha slider on the Luminous Orb. Default `false`. */
  alpha?: boolean;
  /** Show delayed OKLCH colour and palette suggestions. Default `true`. */
  showSuggestions?: boolean;
  /** Idle settle delay before showing suggestions. Default `1500` ms. */
  suggestionDelayMs?: number;
  /** Optional colour-matched canvas pulse on drag release. Default `true`. */
  pulseEffect?: boolean;
  /** Optional external Flair/shader hook fired on drag release. */
  onReleasePulse?: (hex: string) => void;
  /** Optional eyedropper button handler. */
  onEyedropper?: () => void;
  /** Whether external eyedropper mode is active. */
  eyedropperActive?: boolean;
  /** Compact geometry for tight inspector cards. Default `false`. */
  compact?: boolean;
  /** Placement for the suggestions tray. Default `'below'`. */
  suggestionsPosition?: "below" | "above" | "inline";
  /** Continuous interaction hooks. */
  onGestureStart?: () => void;
  onGestureEnd?: () => void;
  /** Disable all interactions. Default `false`. */
  disabled?: boolean;
  /** Additional CSS class name. */
  className?: string;
}

export function LuminousFillEditor({
  stops,
  selectedStopId,
  interpolation = "oklab",
  onChangeStops,
  onSelectStop,
  onChangeInterpolation,
  allowGradient = true,
  alpha = false,
  showSuggestions = true,
  suggestionDelayMs = 1500,
  pulseEffect = true,
  onReleasePulse,
  onEyedropper,
  eyedropperActive = false,
  compact = false,
  suggestionsPosition = "below",
  onGestureStart,
  onGestureEnd,
  disabled = false,
  className,
}: LuminousFillEditorProps) {
  const [internalSelectedId, setInternalSelectedId] = useState(() => stops[0]?.id ?? "s1");
  const [dragging, setDragging] = useState(false);
  const [suggestionsVisible, setSuggestionsVisible] = useState(false);
  const suggTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeId =
    selectedStopId && stops.some((s) => s.id === selectedStopId)
      ? selectedStopId
      : stops.some((s) => s.id === internalSelectedId)
        ? internalSelectedId
        : (stops[0]?.id ?? "s1");

  const stopsRef = useRef(stops);
  stopsRef.current = stops;

  const activeStop = useMemo(
    () => stops.find((s) => s.id === activeId) ?? stops[0] ?? { id: "s1", offset: 0, color: "#6a0dad" },
    [activeId, stops],
  );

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

  const handleGestureStart = useCallback(() => {
    setDragging(true);
    hideSuggestionsNow();
    onGestureStart?.();
  }, [hideSuggestionsNow, onGestureStart]);

  const handleGestureEnd = useCallback(() => {
    setDragging(false);
    onGestureEnd?.();
    scheduleSuggestions();
  }, [onGestureEnd, scheduleSuggestions]);

  const selectStop = useCallback(
    (id: string) => {
      setInternalSelectedId(id);
      onSelectStop?.(id);
    },
    [onSelectStop],
  );

  const handleOrbChange = useCallback(
    (nextColor: string) => {
      const nextStops = stopsRef.current.map((s) =>
        s.id === activeId ? { ...s, color: nextColor } : s,
      );
      onChangeStops(nextStops, activeId);
    },
    [activeId, onChangeStops],
  );

  const handleAddSuggestionStop = useCallback(
    (hex: string) => {
      if (!allowGradient || stopsRef.current.length >= 12) return;
      const base = stopsRef.current;
      const newId = `s${Date.now().toString(36).slice(-4)}${base.length + 1}`;
      const nextStops: GradientStop[] =
        base.length === 1
          ? [
              { ...base[0], offset: 0 },
              { id: newId, offset: 1, color: hex, midpoint: 0.5 },
            ]
          : [...base, { id: newId, offset: 0.5, color: hex, midpoint: 0.5 }].sort(
              (a, b) => a.offset - b.offset,
            );
      setInternalSelectedId(newId);
      onChangeStops(nextStops, newId);
    },
    [allowGradient, onChangeStops],
  );

  const handleSelectPalette = useCallback(
    (colors: string[]) => {
      if (!allowGradient || colors.length < 2) return;
      const nextStops: GradientStop[] = colors.map((color, idx) => ({
        id: `s${Date.now().toString(36).slice(-3)}${idx + 1}`,
        offset: Math.round((idx / (colors.length - 1)) * 1000) / 1000,
        color,
        midpoint: 0.5,
      }));
      setInternalSelectedId(nextStops[0].id);
      onChangeStops(nextStops, nextStops[0].id);
    },
    [allowGradient, onChangeStops],
  );

  return (
    <div
      className={className ? `pixerate-luminous-fill-editor ${className}` : "pixerate-luminous-fill-editor"}
      style={{
        position: "relative",
        display: "flex",
        flexDirection: "column",
        gap: "9px",
        width: compact ? "100%" : "280px",
      }}
    >
      <ColorOrb
        value={activeStop.color}
        onChange={handleOrbChange}
        alpha={alpha}
        showSuggestions={false}
        pulseEffect={pulseEffect}
        onReleasePulse={onReleasePulse}
        onEyedropper={onEyedropper}
        eyedropperActive={eyedropperActive}
        compact={compact}
        onGestureStart={handleGestureStart}
        onGestureEnd={handleGestureEnd}
        disabled={disabled}
      />

      {allowGradient && (
        <GradientStopBar
          stops={stops}
          selectedStopId={activeId}
          interpolation={interpolation}
          onSelectStop={selectStop}
          onChangeStops={(nextStops, nextSel) => {
            if (nextSel) setInternalSelectedId(nextSel);
            onChangeStops(nextStops, nextSel);
          }}
          onChangeInterpolation={onChangeInterpolation}
          onGestureStart={handleGestureStart}
          onGestureEnd={handleGestureEnd}
          disabled={disabled}
        />
      )}

      {showSuggestions && (
        <ColorSuggestionsTray
          baseColor={activeStop.color}
          visible={suggestionsVisible && !dragging}
          position={suggestionsPosition}
          onSelectColor={(hex) => {
            handleOrbChange(hex);
            onReleasePulse?.(hex);
          }}
          onAddStop={allowGradient ? handleAddSuggestionStop : undefined}
          onSelectPalette={allowGradient ? handleSelectPalette : undefined}
        />
      )}
    </div>
  );
}
