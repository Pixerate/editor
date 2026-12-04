// @vitest-environment jsdom
import { describe, it, expect, beforeAll, beforeEach, afterEach } from 'vitest';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { SpreadsheetController, exportSpreadsheetToXlsx } from '@pixerate/editor/spreadsheet';
import { SpreadsheetEditor, useSpreadsheetEditor } from '../src';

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

function Harness() {
  sheet = useSpreadsheetEditor();
  return <SpreadsheetEditor state={sheet} showSheetTabs />;
}

async function workbookBytes() {
  const source = new SpreadsheetController();
  const { rows, columns } = source.document;
  source.setCellValue(rows[0].id, columns[0].id, 'Total');
  source.setCellValue(rows[0].id, columns[1].id, '=2*21');
  source.setRangeStyle({ startRow: 0, startCol: 0, endRow: 0, endCol: 0 }, { bold: true });
  source.addSheet({ name: 'Notes', activate: false });
  return (await exportSpreadsheetToXlsx(source)).data;
}

describe('useSpreadsheetEditor .xlsx (#571)', () => {
  it('opens a workbook into the grid and saves it back', async () => {
    await act(async () => root.render(<Harness />));
    const bytes = await workbookBytes();
    let result: Awaited<ReturnType<typeof sheet.importXlsx>> | undefined;
    await act(async () => {
      result = await sheet.importXlsx(bytes);
    });
    expect(result!.sheets.map((s) => s.name)).toEqual(['Sheet 1', 'Notes']);
    expect(sheet.sheets.map((s) => s.name)).toEqual(['Sheet 1', 'Notes']);
    const td = container.querySelector<HTMLElement>('td[data-row="0"][data-col="1"]')!;
    expect(td.textContent).toBe('42');
    expect(container.querySelector<HTMLElement>('td[data-row="0"][data-col="0"]')!.style.fontWeight).toBe('700');
    const out = await sheet.exportXlsx();
    expect(String.fromCharCode(out.data[0], out.data[1])).toBe('PK');
    await act(async () => sheet.undo());
    expect(sheet.sheets).toHaveLength(1);
  });
});
