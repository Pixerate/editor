import React from 'react';
import {
  CELL_BORDER_PRESETS,
  type CellBorderPreset,
  type CellHorizontalAlign,
  type CellStyle,
  type CellStyleFlag
} from '@pixerate/editor/spreadsheet';
import type { useSpreadsheetEditor } from './useSpreadsheetEditor';

export interface SpreadsheetFormatToolbarProps {
  state: ReturnType<typeof useSpreadsheetEditor>;
  /** Disable every control (e.g. a read-only sheet). */
  disabled?: boolean;
  className?: string;
}

const FLAGS: { flag: CellStyleFlag; label: string; text: string; style?: React.CSSProperties }[] = [
  { flag: 'bold', label: 'Bold', text: 'B', style: { fontWeight: 700 } },
  { flag: 'italic', label: 'Italic', text: 'I', style: { fontStyle: 'italic' } },
  { flag: 'underline', label: 'Underline', text: 'U', style: { textDecoration: 'underline' } },
  { flag: 'strike', label: 'Strikethrough', text: 'S', style: { textDecoration: 'line-through' } },
  { flag: 'wrap', label: 'Wrap text', text: '↵' }
];

const ALIGNS: { align: CellHorizontalAlign; label: string; text: string }[] = [
  { align: 'left', label: 'Align left', text: '⯇' },
  { align: 'center', label: 'Align center', text: '≡' },
  { align: 'right', label: 'Align right', text: '⯈' }
];

const BORDER_LABELS: Record<CellBorderPreset, string> = {
  all: 'All borders',
  outline: 'Outside borders',
  inside: 'Inside borders',
  top: 'Top border',
  bottom: 'Bottom border',
  left: 'Left border',
  right: 'Right border',
  none: 'No borders'
};

/**
 * Cell formatting for the selection (#566): bold, italic, underline, strike,
 * wrap, alignment, text and fill colour, borders and clear. Each control is
 * one undo step on the controller (`toggleRangeStyle`, `setRangeStyle`,
 * `setRangeBorders`, `clearRangeStyle`), the same operations as the
 * `set_range_style` / `set_range_borders` / `clear_range_style` agent tools.
 */
export const SpreadsheetFormatToolbar: React.FC<SpreadsheetFormatToolbarProps> = ({ state, disabled = false, className }) => {
  const range = state.selectedRange;
  const off = disabled || !range;
  // Reflect the top-left cell of the selection; read through the document so it re-renders.
  const row = range ? state.document.rows[range.startRow] : undefined;
  const col = range ? state.document.columns[range.startCol] : undefined;
  const current: CellStyle = (row && col && state.document.styles?.[row.id]?.[col.id]) || {};
  const controller = state.controller;

  const button = (key: string, label: string, pressed: boolean, onClick: () => void, children: React.ReactNode, style?: React.CSSProperties) => (
    <button
      key={key}
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      disabled={off}
      onMouseDown={(e) => e.preventDefault()}
      onClick={onClick}
      className={`h-6 min-w-[1.5rem] px-1 rounded text-xs disabled:opacity-40 ${pressed ? 'bg-primary/15 text-primary text-primary-text' : 'hover:bg-muted'}`}
      style={style}
    >
      {children}
    </button>
  );

  return (
    <div role="toolbar" aria-label="Cell formatting" className={`flex flex-wrap items-center gap-0.5 border-b border-border bg-muted/10 px-2 py-1 ${className ?? ''}`}>
      {FLAGS.map(({ flag, label, text, style }) => button(flag, label, !!current[flag], () => controller.toggleRangeStyle(flag), text, style))}
      <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
      {ALIGNS.map(({ align, label, text }) =>
        button(align, label, current.align === align, () => controller.setRangeStyle(null, { align: current.align === align ? null : align }), text)
      )}
      <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
      <label className="flex items-center gap-1 text-xs" title="Text colour">
        <span aria-hidden="true">A</span>
        <input
          type="color"
          aria-label="Text colour"
          disabled={off}
          value={current.color ?? '#000000'}
          onChange={(e) => controller.setRangeStyle(null, { color: e.target.value })}
          className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
        />
      </label>
      <label className="flex items-center gap-1 text-xs" title="Fill colour">
        <span aria-hidden="true">▧</span>
        <input
          type="color"
          aria-label="Fill colour"
          disabled={off}
          value={current.fill ?? '#ffffff'}
          onChange={(e) => controller.setRangeStyle(null, { fill: e.target.value })}
          className="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
        />
      </label>
      <select
        aria-label="Borders"
        disabled={off}
        value=""
        onChange={(e) => {
          const preset = e.target.value as CellBorderPreset;
          if (preset) controller.setRangeBorders(preset);
        }}
        className="h-6 rounded border border-border bg-background px-1 text-xs"
      >
        <option value="">Borders…</option>
        {CELL_BORDER_PRESETS.map((preset) => (
          <option key={preset} value={preset}>
            {BORDER_LABELS[preset]}
          </option>
        ))}
      </select>
      {button('clear', 'Clear formatting', false, () => controller.clearRangeStyle(), '⌫')}
    </div>
  );
};
