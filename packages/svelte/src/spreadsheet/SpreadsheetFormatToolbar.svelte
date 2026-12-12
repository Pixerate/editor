<script lang="ts">
  import {
    CELL_BORDER_PRESETS,
    type CellBorderPreset,
    type CellHorizontalAlign,
    type CellStyle,
    type CellStyleFlag
  } from '@pixerate/editor/spreadsheet';
  import type { createReactiveSpreadsheet } from './spreadsheet.svelte.js';

  /**
   * Cell formatting for the selection (#566): bold, italic, underline, strike,
   * wrap, alignment, text and fill colour, borders and clear. Each control is
   * one undo step on the controller, the same operations as the
   * `set_range_style` / `set_range_borders` / `clear_range_style` agent tools.
   */
  interface Props {
    sheetState: ReturnType<typeof createReactiveSpreadsheet>;
    /** Disable every control (e.g. a read-only sheet). */
    disabled?: boolean;
    class?: string;
  }

  let { sheetState, disabled = false, class: className = '' }: Props = $props();

  const FLAGS: { flag: CellStyleFlag; label: string; text: string; style?: string }[] = [
    { flag: 'bold', label: 'Bold', text: 'B', style: 'font-weight: 700;' },
    { flag: 'italic', label: 'Italic', text: 'I', style: 'font-style: italic;' },
    { flag: 'underline', label: 'Underline', text: 'U', style: 'text-decoration: underline;' },
    { flag: 'strike', label: 'Strikethrough', text: 'S', style: 'text-decoration: line-through;' },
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

  let range = $derived(sheetState.selectedRange);
  let off = $derived(disabled || !range);
  // Reflect the top-left cell of the selection.
  let current = $derived.by((): CellStyle => {
    if (!range) return {};
    const row = sheetState.document.rows[range.startRow];
    const col = sheetState.document.columns[range.startCol];
    return (row && col && sheetState.document.styles?.[row.id]?.[col.id]) || {};
  });

  const keep = (e: MouseEvent) => e.preventDefault();
  const btn = (pressed: boolean) =>
    `h-6 min-w-[1.5rem] px-1 rounded text-xs disabled:opacity-40 ${pressed ? 'bg-primary/15 text-primary text-primary-text' : 'hover:bg-muted'}`;
</script>

<div role="toolbar" aria-label="Cell formatting" class="flex flex-wrap items-center gap-0.5 border-b border-border bg-muted/10 px-2 py-1 {className}">
  {#each FLAGS as f (f.flag)}
    <button
      type="button"
      aria-label={f.label}
      title={f.label}
      aria-pressed={!!current[f.flag]}
      disabled={off}
      onmousedown={keep}
      onclick={() => sheetState.controller.toggleRangeStyle(f.flag)}
      class={btn(!!current[f.flag])}
      style={f.style}>{f.text}</button
    >
  {/each}
  <span class="mx-1 h-4 w-px bg-border" aria-hidden="true"></span>
  {#each ALIGNS as a (a.align)}
    <button
      type="button"
      aria-label={a.label}
      title={a.label}
      aria-pressed={current.align === a.align}
      disabled={off}
      onmousedown={keep}
      onclick={() => sheetState.controller.setRangeStyle(null, { align: current.align === a.align ? null : a.align })}
      class={btn(current.align === a.align)}>{a.text}</button
    >
  {/each}
  <span class="mx-1 h-4 w-px bg-border" aria-hidden="true"></span>
  <label class="flex items-center gap-1 text-xs" title="Text colour">
    <span aria-hidden="true">A</span>
    <input
      type="color"
      aria-label="Text colour"
      disabled={off}
      value={current.color ?? '#000000'}
      onchange={(e) => sheetState.controller.setRangeStyle(null, { color: e.currentTarget.value })}
      class="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
    />
  </label>
  <label class="flex items-center gap-1 text-xs" title="Fill colour">
    <span aria-hidden="true">▧</span>
    <input
      type="color"
      aria-label="Fill colour"
      disabled={off}
      value={current.fill ?? '#ffffff'}
      onchange={(e) => sheetState.controller.setRangeStyle(null, { fill: e.currentTarget.value })}
      class="h-5 w-6 cursor-pointer border-0 bg-transparent p-0"
    />
  </label>
  <select
    aria-label="Borders"
    disabled={off}
    value=""
    onchange={(e) => {
      const preset = e.currentTarget.value as CellBorderPreset;
      if (preset) sheetState.controller.setRangeBorders(preset);
      e.currentTarget.value = '';
    }}
    class="h-6 rounded border border-border bg-background px-1 text-xs"
  >
    <option value="">Borders…</option>
    {#each CELL_BORDER_PRESETS as preset (preset)}
      <option value={preset}>{BORDER_LABELS[preset]}</option>
    {/each}
  </select>
  <button
    type="button"
    aria-label="Clear formatting"
    title="Clear formatting"
    aria-pressed={false}
    disabled={off}
    onmousedown={keep}
    onclick={() => sheetState.controller.clearRangeStyle()}
    class={btn(false)}>⌫</button
  >
</div>
