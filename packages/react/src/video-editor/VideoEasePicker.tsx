import React from 'react';
import { VIDEO_EASE_CHOICES, videoEaseChoiceIndex, videoEaseCurvePath, isVideoSpringEase, type VideoEase } from '@pixerate/editor/video-editor';

export interface VideoEasePickerProps {
  /** The ease set, or undefined for the default. */
  value: VideoEase | undefined;
  /** The curve the default plays, drawn in the preview when nothing is set. */
  fallback?: VideoEase;
  /** Label for "no ease set" (default "Default"). */
  defaultLabel?: string;
  /** Leave the springs out (an opacity fade can't overshoot). */
  noSprings?: boolean;
  label: string;
  disabled?: boolean;
  /** The ease picked, or null for the default. */
  onChange: (ease: VideoEase | null) => void;
  className?: string;
}

/**
 * An ease picker for video animations and camera moves: the named eases and the spring presets,
 * with a small drawing of the curve (overshoot included). A custom curve set elsewhere shows as
 * "Custom" and is kept until another is picked.
 */
export function VideoEasePicker({ value, fallback, defaultLabel = 'Default', noSprings, label, disabled, onChange, className = '' }: VideoEasePickerProps) {
  const choices = VIDEO_EASE_CHOICES.map((c, i) => ({ ...c, i })).filter((c) => !noSprings || !isVideoSpringEase(c.ease));
  const index = videoEaseChoiceIndex(value, VIDEO_EASE_CHOICES);
  const custom = value !== undefined && index < 0;
  return (
    <span className={`flex min-w-0 items-center gap-1 ${className}`} data-ease-picker={label}>
      <select
        className="h-6 min-w-0 flex-1 rounded border border-border bg-background px-1 text-xs"
        aria-label={label}
        disabled={disabled}
        value={custom ? 'custom' : index < 0 ? '' : String(index)}
        onChange={(e) => {
          const v = e.target.value;
          if (v === 'custom') return;
          onChange(v === '' ? null : VIDEO_EASE_CHOICES[Number(v)].ease);
        }}
      >
        <option value="">{defaultLabel}</option>
        {custom && <option value="custom">Custom</option>}
        {choices.map((c) => (
          <option key={c.i} value={String(c.i)}>
            {c.label}
          </option>
        ))}
      </select>
      <svg width="28" height="16" viewBox="-1 -1 30 18" aria-hidden="true" className="shrink-0 text-muted-foreground" data-ease-curve="">
        <path d={videoEaseCurvePath(value ?? fallback, 28, 16)} fill="none" stroke="currentColor" strokeWidth="1.25" />
      </svg>
    </span>
  );
}
