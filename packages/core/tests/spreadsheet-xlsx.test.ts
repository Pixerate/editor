// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  SpreadsheetController,
  createSpreadsheetFileToolProvider,
  exportSpreadsheetToXlsx,
  exportXlsxWorkbook,
  fromExcelFormula,
  importFileIntoSpreadsheet,
  importXlsxIntoSpreadsheet,
  importXlsxWorkbook,
  registerSpreadsheetImportAdapters,
  toExcelFormula,
  XlsxError
} from '../src/spreadsheet';
import { ImportAdapterRegistry } from '../src/import/registry';
import { readZip } from '../src/import/zip';
import { writeZip } from '../src/export/zip-writer';
import { ToolRegistry } from '../src/tools/registry';
import { excelFixture } from './fixtures/xlsx-workbook';

const loaded = async () => {
  const ctrl = new SpreadsheetController();
  const result = await importXlsxIntoSpreadsheet(ctrl, await excelFixture());
  return { ctrl, result };
};
const cellAt = (ctrl: SpreadsheetController, ref: string) => {
  const m = /^([A-Z]+)(\d+)$/.exec(ref)!;
  const col = m[1].charCodeAt(0) - 65;
  const doc = ctrl.document;
  return ctrl.getCell(doc.rows[Number(m[2]) - 1].id, doc.columns[col].id);
};

describe('importing an Excel-made .xlsx (#571)', () => {
  it('reads sheets, values, formulas, formats and names', async () => {
    const { ctrl, result } = await loaded();
    expect(result.sheets.map((s) => [s.name, s.usedRange])).toEqual([
      ['Data', 'A1:E6'],
      ['Summary', 'A1'],
      ['Hidden', 'A1']
    ]);
    expect(ctrl.getSheets().find((s) => s.active)?.name).toBe('Data');
    expect(cellAt(ctrl, 'A1').value).toBe('Region');
    expect(cellAt(ctrl, 'B2')).toMatchObject({ raw: '1200.5', value: 1200.5, numberFormat: '"$"#,##0.00' });
    // Shared formulas shift per cell; _xlfn. prefixes are dropped.
    expect(cellAt(ctrl, 'C2')).toMatchObject({ raw: '=B2*2', value: 2401 });
    expect(cellAt(ctrl, 'C3')).toMatchObject({ raw: '=B3*2', value: 1600 });
    expect(cellAt(ctrl, 'C4')).toMatchObject({ raw: '=XLOOKUP("South",A2:A3,B2:B3)', value: 800 });
    // Dates become ISO dates with their format; percentages keep theirs.
    expect(cellAt(ctrl, 'D2')).toMatchObject({ raw: '2026-03-04', value: '2026-03-04', numberFormat: 'm/d/yyyy' });
    expect(cellAt(ctrl, 'D3')).toMatchObject({ value: 0.25, numberFormat: '0%' });
    expect(cellAt(ctrl, 'D4').value).toBe(true);
    // Text that would type as something else stays text.
    expect(cellAt(ctrl, 'A5')).toMatchObject({ raw: "'007", value: '007' });
    expect(cellAt(ctrl, 'B5')).toMatchObject({ raw: "'=not a formula", value: '=not a formula' });
    expect(cellAt(ctrl, 'A4').value).toBe('Mixed runs');
    expect(cellAt(ctrl, 'C5').value).toBe('inline');
    expect(cellAt(ctrl, 'D5').error ?? cellAt(ctrl, 'D5').value).toBe('#N/A');
    // The array formula spills again; cross-sheet references and names work.
    expect(cellAt(ctrl, 'A6').raw).toBe('=TRANSPOSE(B2:B3)');
    expect(ctrl.getSpillAt(5, 1)?.range).toEqual({ startRow: 5, startCol: 0, endRow: 5, endCol: 1 });
    const names = ctrl.getWorkbook().names;
    expect(names).toEqual([
      { name: 'Rate', refersTo: '=0.1' },
      { name: 'Regions', refersTo: '=Data!$A$2:$A$3', sheetId: 'sheet1' }
    ]);
    ctrl.setActiveSheet('Summary');
    expect(cellAt(ctrl, 'A1').value).toBeCloseTo(200.05);
  });

  it('reads styles, layout and frozen panes', async () => {
    const { ctrl } = await loaded();
    // Theme accent1 with an 80% tint, bold, a thin bottom border.
    expect(ctrl.getCellStyleAt(0, 0)).toEqual({ bold: true, fill: '#dae3f3', borders: { bottom: { style: 'thin' } } });
    expect(ctrl.getCellStyleAt(2, 3)).toEqual({ align: 'right', wrap: true });
    expect(ctrl.getCellStyleAt(4, 4)).toEqual({ italic: true, underline: true, color: '#ff0000' });
    // E5's left border is stored once, as D5's right border.
    expect(ctrl.getCellStyleAt(4, 3)).toEqual({ borders: { right: { style: 'double', color: '#1f4e79' } } });
    const doc = ctrl.document;
    expect(doc.table).toMatchObject({ frozenRowCount: 1, merges: [{ startRow: 5, startCol: 3, endRow: 5, endCol: 4 }] });
    expect(doc.columns[0].width).toBe(108);
    expect(doc.columns[1].width).toBe(64);
    expect(doc.rows[3].height).toBe(40);
    expect(doc.rows[4].hidden).toBe(true);
  });

  it('reports everything it dropped, and formulas that fail here', async () => {
    const { result } = await loaded();
    const features = result.dropped.map((d) => `${d.feature}${d.sheet ? `@${d.sheet}` : ''}`);
    expect(features).toEqual(
      expect.arrayContaining([
        'pattern-fills',
        'rich-text',
        'conditional-formatting@Data',
        'data-validation@Data',
        'hyperlinks@Data',
        'charts-and-images@Data',
        'hidden-sheets@Hidden',
        'print-settings',
        'formula-results@Data'
      ])
    );
    expect(result.dropped.find((d) => d.feature === 'formula-results')?.cells).toEqual(['C6']);
    expect(result.formulaErrors).toEqual(['Data!C6']);
  });

  it('is one undo step', async () => {
    const ctrl = new SpreadsheetController();
    ctrl.setCellValue(ctrl.document.rows[0].id, ctrl.document.columns[0].id, 'before');
    await importXlsxIntoSpreadsheet(ctrl, await excelFixture());
    expect(ctrl.getSheets()).toHaveLength(3);
    ctrl.undo();
    expect(ctrl.getSheets()).toHaveLength(1);
    expect(cellAt(ctrl, 'A1').value).toBe('before');
  });

  it('refuses files that are not workbooks, with a reason', async () => {
    await expect(importXlsxWorkbook(new TextEncoder().encode('a,b\n1,2'))).rejects.toThrow(/not a readable \.xlsx/);
    const noWorkbook = await writeZip([{ name: 'word/document.xml', data: '<w/>' }]);
    await expect(importXlsxWorkbook(noWorkbook)).rejects.toThrow(XlsxError);
    await expect(importXlsxWorkbook(await excelFixture(), { DOMParser: undefined, maxCells: 3 })).rejects.toThrow(/more than 3 cells/);
  });
});

describe('writing .xlsx', () => {
  it('round-trips the fixture through the writer', async () => {
    const { ctrl } = await loaded();
    const before = ctrl.getWorkbook();
    const { data, dropped } = await exportSpreadsheetToXlsx(ctrl);
    expect(dropped).toEqual([]);
    const again = new SpreadsheetController();
    await importXlsxIntoSpreadsheet(again, data);
    const after = again.getWorkbook();
    expect(after.sheets.map((s) => s.name)).toEqual(before.sheets.map((s) => s.name));
    expect(after.names).toEqual(before.names);
    const strip = (wb: typeof before) =>
      wb.sheets.map((s) => ({
        cells: s.cells,
        styles: s.styles,
        table: s.table,
        rows: s.rows.map((r) => [r.height, r.hidden]),
        cols: s.columns.map((c) => [c.width, c.hidden])
      }));
    expect(strip(after)).toEqual(strip(before));
  });

  it('writes cached values, array ranges, prefixes and styles other apps read', async () => {
    const { ctrl } = await loaded();
    const zip = await readZip((await exportSpreadsheetToXlsx(ctrl)).data);
    const sheet = await zip.readText('xl/worksheets/sheet1.xml');
    expect(sheet).toContain('<c r="C3"><f>B3*2</f><v>1600</v></c>');
    expect(sheet).toContain('<f>_xlfn.XLOOKUP("South",A2:A3,B2:B3)</f><v>800</v>');
    expect(sheet).toContain('<c r="A6"><f t="array" ref="A6:B6">TRANSPOSE(B2:B3)</f><v>1200.5</v></c><c r="B6"><v>800</v></c>');
    expect(sheet).toContain('<c r="D2" s="3"><v>46085</v></c>');
    expect(sheet).toContain('<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>');
    const workbook = await zip.readText('xl/workbook.xml');
    expect(workbook).toContain('<definedName name="Regions" localSheetId="0">Data!$A$2:$A$3</definedName>');
    expect(workbook).toContain('fullCalcOnLoad="1"');
    const styles = await zip.readText('xl/styles.xml');
    expect(styles).toContain('<fgColor rgb="FFDAE3F3"/>');
    expect(styles).toContain('<numFmt numFmtId="164" formatCode="&quot;$&quot;#,##0.00"/>');
  });

  it('writes typed dates as serial numbers and reports what .xlsx cannot hold', async () => {
    const ctrl = new SpreadsheetController();
    const { rows, columns } = ctrl.document;
    ctrl.setCellValue(rows[0].id, columns[0].id, '3/4/2026');
    ctrl.setCellValue(rows[1].id, columns[0].id, "'2026-03-04");
    ctrl.addConditionalFormat({ type: 'expression', formula: '=$A1>10', style: { fill: '#ff0000' }, ranges: [{ startRow: 0, startCol: 0, endRow: 0, endCol: 0 }] } as never);
    const { data, dropped } = await exportXlsxWorkbook(ctrl.getWorkbook());
    const sheet = await (await readZip(data)).readText('xl/worksheets/sheet1.xml');
    expect(sheet).toMatch(/<c r="A1" s="\d+"><v>46085<\/v><\/c>/);
    expect(sheet).toContain('<c r="A2" t="s"><v>0</v></c>');
    expect(dropped).toEqual([expect.objectContaining({ feature: 'conditional-formatting', sheet: ctrl.document.name, count: 1 })]);
  });

  it('maps newer function names both ways, leaving strings alone', () => {
    expect(toExcelFormula('FILTER(A1:A9,B1:B9>0)+XLOOKUP(1,A:A,B:B)&"XLOOKUP("')).toBe('_xlfn._xlws.FILTER(A1:A9,B1:B9>0)+_xlfn.XLOOKUP(1,A:A,B:B)&"XLOOKUP("');
    expect(toExcelFormula('SUM(A1:A3)')).toBe('SUM(A1:A3)');
    expect(fromExcelFormula('_xlfn.LET(_xlpm.x,1,_xlpm.x+1)')).toBe('LET(x,1,x+1)');
  });
});

describe('.xlsx through the import registry and agent tools', () => {
  it('opens a workbook through importFileIntoSpreadsheet', async () => {
    const registry = new ImportAdapterRegistry();
    registerSpreadsheetImportAdapters(registry);
    const ctrl = new SpreadsheetController();
    const outcome = await importFileIntoSpreadsheet(ctrl, new Blob([await excelFixture()]), { registry, fileName: 'sales.xlsx' });
    expect(outcome.result.workbook?.sheets).toHaveLength(3);
    expect(outcome.result.rows[0]).toEqual(['Region', 'Sales', '', '', '', '', '', '', '', '']);
    expect(outcome.result.dropped?.some((d) => d.feature === 'formula-results')).toBe(true);
    expect(ctrl.getSheets().map((s) => s.name)).toEqual(['Data', 'Summary', 'Hidden']);
  });

  it('import_xlsx_file and export_xlsx_file round-trip through the tools', async () => {
    const bytes = await excelFixture();
    const ctrl = new SpreadsheetController();
    const saved: Array<{ name: string; data: Uint8Array }> = [];
    const registry = new ToolRegistry({ validateArguments: true });
    registry.register(
      createSpreadsheetFileToolProvider(ctrl, {
        files: () => [{ name: 'sales.xlsx', data: bytes }, { name: 'notes.csv', data: new Uint8Array(3) }],
        save: (file) => {
          saved.push(file);
          return `file-${saved.length}`;
        }
      })
    );
    expect((await registry.callTool('list_open_files', {})).structuredContent).toEqual({
      files: [
        { name: 'sales.xlsx', bytes: bytes.byteLength },
        { name: 'notes.csv', bytes: 3 }
      ]
    });
    const opened = await registry.callTool('import_xlsx_file', { file: 'sales.xlsx' });
    expect(opened.isError, JSON.stringify(opened.content)).toBeFalsy();
    const out = opened.structuredContent as { sheets: unknown[]; activeSheet: string; formulaErrors: string[] };
    expect(out.activeSheet).toBe('Data');
    expect(out.sheets[0]).toEqual({ id: 'sheet1', name: 'Data', usedRange: 'A1:E6', rows: 20, columns: 10 });
    expect(out.formulaErrors).toEqual(['Data!C6']);

    const exported = await registry.callTool('export_xlsx_file', { fileName: 'Q1 report' });
    expect(exported.structuredContent).toMatchObject({ fileId: 'file-1', fileName: 'Q1 report.xlsx' });
    expect(saved[0].name).toBe('Q1 report.xlsx');
    const back = await importXlsxWorkbook(saved[0].data);
    expect(back.sheets.map((s) => s.name)).toEqual(['Data', 'Summary', 'Hidden']);
  });

  it('fails usefully and hides import on a read-only sheet', async () => {
    const ctrl = new SpreadsheetController();
    const registry = new ToolRegistry({ validateArguments: true });
    registry.register(createSpreadsheetFileToolProvider(ctrl, { files: () => [{ name: 'notes.csv', data: new Uint8Array(3) }] }));
    const missing = await registry.callTool('import_xlsx_file', { file: 'nope.xlsx' });
    expect(missing.isError).toBe(true);
    expect(JSON.stringify(missing.content)).toMatch(/There is no open file \\"nope.xlsx\\"; expected one of \\"notes.csv\\"/);
    expect(JSON.stringify((await registry.callTool('import_xlsx_file', { file: 'notes.csv' })).content)).toMatch(/not an Excel workbook/);
    expect((await registry.callTool('export_xlsx_file', { fileName: 'a/b' })).isError).toBe(true);
    expect((await registry.callTool('import_xlsx_file', {})).isError).toBe(true);

    const base64 = new ToolRegistry({ validateArguments: true });
    base64.register(createSpreadsheetFileToolProvider(ctrl));
    const bad = await base64.callTool('import_xlsx_file', { data: btoa('not a zip') });
    expect(JSON.stringify(bad.content)).toMatch(/not a readable \.xlsx file.*Nothing was changed/);
    const exported = (await base64.callTool('export_xlsx_file', {})).structuredContent as { data: string; fileName: string };
    expect(exported.fileName).toBe('Workbook.xlsx');
    expect(atob(exported.data).slice(0, 2)).toBe('PK');

    const ro = new ToolRegistry();
    ro.register(createSpreadsheetFileToolProvider(ctrl, { readOnly: 'Viewing only.', namespace: '' }));
    expect(ro.listTools().tools.map((t) => t.name)).toEqual(['export_xlsx_file']);
  });
});
