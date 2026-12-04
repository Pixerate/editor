// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SpreadsheetEditor, SpreadsheetFormatToolbar, useSpreadsheetEditor } from '../src';

let container: HTMLDivElement;
let root: Root;
let sheet: ReturnType<typeof useSpreadsheetEditor>;

beforeAll(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
});

function Harness({ readOnly = false }: { readOnly?: boolean }) {
  sheet = useSpreadsheetEditor();
  return <SpreadsheetEditor state={sheet} showFormatToolbar readOnly={readOnly} />;
}

const td = (r: number, c: number) => container.querySelector<HTMLElement>(`td[data-row="${r}"][data-col="${c}"]`)!;
const button = (label: string) => container.querySelector<HTMLButtonElement>(`[role="toolbar"] button[aria-label="${label}"]`)!;
const range = { startRow: 0, startCol: 0, endRow: 1, endCol: 1 };

describe('SpreadsheetEditor cell styles (#566)', () => {
  it('renders fills, fonts, alignment and borders from the document', async () => {
    await act(async () => root.render(<Harness />));
    await act(async () => {
      sheet.setCellValue(sheet.document.rows[0].id, sheet.document.columns[0].id, '42');
      sheet.controller.setRangeStyle({ startRow: 0, startCol: 0, endRow: 0, endCol: 0 }, { bold: true, italic: true, fill: '#d9e1f2', color: '#c00000', align: 'center' });
      sheet.controller.setRangeBorders('bottom', { style: 'double' }, { startRow: 0, startCol: 0, endRow: 0, endCol: 0 });
    });
    const cell = td(0, 0);
    expect(cell.style.backgroundColor).toBe('rgb(217, 225, 242)');
    expect(cell.style.fontWeight).toBe('700');
    expect(cell.style.fontStyle).toBe('italic');
    expect(cell.style.color).toBe('rgb(192, 0, 0)');
    expect(cell.style.borderBottom).toBe('3px double rgb(0, 0, 0)');
    // The style's alignment wins over the right-aligned number.
    expect(cell.querySelector<HTMLElement>('[data-numeric]')!.style.textAlign).toBe('center');
    expect(td(0, 1).style.backgroundColor).toBe('');
  });

  it('toolbar and shortcuts style the selection as one undo step each', async () => {
    await act(async () => root.render(<Harness />));
    expect(button('Bold').disabled).toBe(true);
    await act(async () => { sheet.selectCell(0, 0); sheet.selectCell(1, 1, true); });
    await act(async () => button('Bold').click());
    expect(button('Bold').getAttribute('aria-pressed')).toBe('true');
    expect(td(1, 1).style.fontWeight).toBe('700');
    await act(async () => button('Align right').click());
    expect(sheet.controller.getCellStyleAt(1, 0)).toEqual({ bold: true, align: 'right' });
    const grid = container.querySelector<HTMLElement>('[role="grid"]')!;
    await act(async () => {
      grid.dispatchEvent(new KeyboardEvent('keydown', { key: 'i', ctrlKey: true, bubbles: true }));
    });
    expect(sheet.controller.getCellStyleAt(0, 0)).toEqual({ bold: true, italic: true, align: 'right' });
    const borders = container.querySelector<HTMLSelectElement>('select[aria-label="Borders"]')!;
    await act(async () => {
      borders.value = 'outline';
      borders.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(sheet.controller.getCellStyleAt(0, 0)?.borders).toEqual({ top: { style: 'thin' }, left: { style: 'thin' } });
    await act(async () => button('Clear formatting').click());
    expect(sheet.document.styles).toBeUndefined();
    await act(async () => sheet.undo());
    expect(sheet.controller.getCellStyleAt(0, 0)?.italic).toBe(true);
  });

  it('hides the toolbar on a read-only sheet and ignores the shortcuts', async () => {
    await act(async () => root.render(<Harness readOnly />));
    expect(container.querySelector('[role="toolbar"]')).toBeNull();
    await act(async () => { sheet.selectCell(0, 0); sheet.selectCell(1, 1, true); });
    await act(async () => {
      container.querySelector<HTMLElement>('[role="grid"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'b', metaKey: true, bubbles: true }));
    });
    expect(sheet.document.styles).toBeUndefined();
  });

  it('works as a standalone toolbar', async () => {
    function Standalone() {
      sheet = useSpreadsheetEditor();
      return <SpreadsheetFormatToolbar state={sheet} />;
    }
    await act(async () => root.render(<Standalone />));
    await act(async () => { sheet.selectCell(0, 0); sheet.selectCell(1, 1, true); });
    await act(async () => button('Wrap text').click());
    expect(sheet.controller.getCellStyleAt(1, 1)).toEqual({ wrap: true });
  });
});
