import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { SpreadsheetEditor, SpreadsheetFormatToolbar, createReactiveSpreadsheet } from '../src/spreadsheet';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

function setup(component: any = SpreadsheetEditor, props: Record<string, unknown> = { showFormatToolbar: true }) {
  const sheetState = createReactiveSpreadsheet();
  const target = document.createElement('div');
  document.body.appendChild(target);
  const instance = mount(component, { target, props: { sheetState, ...props } });
  flushSync();
  cleanup = () => {
    unmount(instance);
    target.remove();
  };
  const td = (r: number, c: number) => target.querySelector<HTMLElement>(`td[data-row="${r}"][data-col="${c}"]`)!;
  const button = (label: string) => target.querySelector<HTMLButtonElement>(`[role="toolbar"] button[aria-label="${label}"]`)!;
  return { sheetState, target, td, button };
}
const range = { startRow: 0, startCol: 0, endRow: 1, endCol: 1 };

describe('Svelte SpreadsheetEditor cell styles (#566)', () => {
  it('renders fills, fonts, alignment and borders from the document', () => {
    const { sheetState, td } = setup();
    sheetState.setCellValue(sheetState.document.rows[0].id, sheetState.document.columns[0].id, '42');
    sheetState.controller.setRangeStyle({ startRow: 0, startCol: 0, endRow: 0, endCol: 0 }, { bold: true, italic: true, fill: '#d9e1f2', color: '#c00000', align: 'center' });
    sheetState.controller.setRangeBorders('bottom', { style: 'double' }, { startRow: 0, startCol: 0, endRow: 0, endCol: 0 });
    flushSync();
    const cell = td(0, 0);
    expect(cell.style.backgroundColor).toBe('rgb(217, 225, 242)');
    expect(cell.style.fontWeight).toBe('700');
    expect(cell.style.fontStyle).toBe('italic');
    expect(cell.style.color).toBe('rgb(192, 0, 0)');
    expect(cell.style.borderBottom).toBe('3px double rgb(0, 0, 0)');
    expect(cell.querySelector<HTMLElement>('[data-numeric]')!.style.textAlign).toBe('center');
    expect(td(0, 1).style.backgroundColor).toBe('');
  });

  it('toolbar and shortcuts style the selection as one undo step each', () => {
    const { sheetState, target, td, button } = setup();
    expect(button('Bold').disabled).toBe(true);
    sheetState.selectCell(0, 0);
    sheetState.selectCell(1, 1, true);
    flushSync();
    button('Bold').click();
    flushSync();
    expect(button('Bold').getAttribute('aria-pressed')).toBe('true');
    expect(td(1, 1).style.fontWeight).toBe('700');
    button('Align right').click();
    flushSync();
    expect(sheetState.controller.getCellStyleAt(1, 0)).toEqual({ bold: true, align: 'right' });
    target.querySelector<HTMLElement>('[role="grid"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ctrlKey: true, bubbles: true }));
    flushSync();
    expect(sheetState.controller.getCellStyleAt(0, 0)).toEqual({ bold: true, italic: true, align: 'right' });
    const borders = target.querySelector<HTMLSelectElement>('select[aria-label="Borders"]')!;
    borders.value = 'outline';
    borders.dispatchEvent(new Event('change', { bubbles: true }));
    flushSync();
    expect(sheetState.controller.getCellStyleAt(0, 0)?.borders).toEqual({ top: { style: 'thin' }, left: { style: 'thin' } });
    button('Clear formatting').click();
    flushSync();
    expect(sheetState.document.styles).toBeUndefined();
    sheetState.undo();
    flushSync();
    expect(sheetState.controller.getCellStyleAt(0, 0)?.italic).toBe(true);
  });

  it('hides the toolbar on a read-only sheet and ignores the shortcuts', () => {
    const { sheetState, target } = setup(SpreadsheetEditor, { showFormatToolbar: true, readOnly: true });
    expect(target.querySelector('[role="toolbar"]')).toBeNull();
    sheetState.selectCell(0, 0);
    sheetState.selectCell(1, 1, true);
    flushSync();
    target.querySelector<HTMLElement>('[role="grid"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', metaKey: true, bubbles: true }));
    expect(sheetState.document.styles).toBeUndefined();
  });

  it('works as a standalone toolbar', () => {
    const { sheetState, button } = setup(SpreadsheetFormatToolbar, {});
    sheetState.selectCell(0, 0);
    sheetState.selectCell(1, 1, true);
    flushSync();
    button('Wrap text').click();
    expect(sheetState.controller.getCellStyleAt(1, 1)).toEqual({ wrap: true });
  });
});
