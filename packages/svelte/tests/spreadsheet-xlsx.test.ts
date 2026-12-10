import { describe, it, expect, afterEach } from 'vitest';
import { mount, unmount, flushSync } from 'svelte';
import { SpreadsheetController, exportSpreadsheetToXlsx } from '@pixerate/editor/spreadsheet';
import { SpreadsheetEditor, createReactiveSpreadsheet } from '../src/spreadsheet';

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

async function workbookBytes() {
  const source = new SpreadsheetController();
  const { rows, columns } = source.document;
  source.setCellValue(rows[0].id, columns[0].id, 'Total');
  source.setCellValue(rows[0].id, columns[1].id, '=2*21');
  source.setRangeStyle({ startRow: 0, startCol: 0, endRow: 0, endCol: 0 }, { bold: true });
  source.addSheet({ name: 'Notes', activate: false });
  return (await exportSpreadsheetToXlsx(source)).data;
}

describe('createReactiveSpreadsheet .xlsx (#571)', () => {
  it('opens a workbook into the grid and saves it back', async () => {
    const sheetState = createReactiveSpreadsheet();
    const target = document.createElement('div');
    document.body.appendChild(target);
    const component = mount(SpreadsheetEditor, { target, props: { sheetState, showSheetTabs: true } });
    cleanup = () => {
      unmount(component);
      target.remove();
    };
    const result = await sheetState.importXlsx(await workbookBytes());
    flushSync();
    expect(result.sheets.map((s) => s.name)).toEqual(['Sheet 1', 'Notes']);
    expect(sheetState.sheets.map((s) => s.name)).toEqual(['Sheet 1', 'Notes']);
    expect(target.querySelector<HTMLElement>('td[data-row="0"][data-col="1"]')!.textContent?.trim()).toBe('42');
    expect(target.querySelector<HTMLElement>('td[data-row="0"][data-col="0"]')!.style.fontWeight).toBe('700');
    const out = await sheetState.exportXlsx();
    expect(String.fromCharCode(out.data[0], out.data[1])).toBe('PK');
    sheetState.undo();
    flushSync();
    expect(sheetState.sheets).toHaveLength(1);
  });
});
