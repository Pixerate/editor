// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import {
  SpreadsheetController,
  applyCellStylePatch,
  cellStyleCssObject,
  cellStyleCssText,
  normalizeCellStylePatch,
  parseCellStyleCss,
  readSpreadsheetClipboard,
  SPREADSHEET_CLIPBOARD_MIME,
  type CellRange
} from '../src/spreadsheet';
import { createSpreadsheetCommands, CommandRegistry } from '../src/commands';
import { ToolRegistry, createSpreadsheetToolProvider } from '../src/agent';

function sheet(rows = 4, cols = 3) {
  return new SpreadsheetController({
    document: {
      columns: Array.from({ length: cols }, (_, i) => ({ id: `c${i}`, key: String.fromCharCode(65 + i), title: String.fromCharCode(65 + i), type: 'freeform' as const })),
      rows: Array.from({ length: rows }, (_, i) => ({ id: `r${i}`, index: i, type: 'freeform' as const }))
    }
  });
}
const R = (startRow: number, startCol: number, endRow = startRow, endCol = startCol): CellRange => ({ startRow, startCol, endRow, endCol });

describe('cell style patches and CSS', () => {
  it('checks a patch and says what is wrong', () => {
    expect(normalizeCellStylePatch({ bold: true, fill: '#FC0', align: 'center' }).patch).toEqual({ bold: true, fill: '#ffcc00', align: 'center' });
    expect(normalizeCellStylePatch({ bold: 'yes', fill: 'red', align: 'justify', size: 12, borders: {} }).issues).toEqual([
      'bold must be true, false or null.',
      'fill must be a hex colour such as "#1f4e79", or null to remove it; got "red".',
      'align must be "left", "center" or "right", or null for the default; got "justify".',
      'A cell style has no "size"; it takes bold, italic, underline, strike, wrap, color, fill, align and valign.',
      'Borders are set with set_range_borders (setRangeBorders), not in a style patch.'
    ]);
    expect(applyCellStylePatch({ bold: true, fill: '#ffffff' }, { bold: false, italic: true, fill: null })).toEqual({ italic: true });
    expect(applyCellStylePatch({ bold: true }, { bold: null })).toBeUndefined();
  });

  it('writes CSS and reads it back, with emphasis tags', () => {
    const style = { bold: true, underline: true, strike: true, color: '#c00000', fill: '#fff2cc', align: 'right' as const, wrap: true, borders: { bottom: { style: 'double' as const } } };
    expect(cellStyleCssText(style)).toBe('font-weight:700;text-decoration:underline line-through;color:#c00000;background-color:#fff2cc;text-align:right;white-space:pre-wrap;border-bottom:3px double #000000');
    expect(cellStyleCssObject({ fill: '#fff2cc' })).toEqual({ backgroundColor: '#fff2cc' });
    expect(parseCellStyleCss(cellStyleCssText(style))).toEqual(style);
    // Another app's HTML: rgb colours, font-weight 700, tags.
    expect(parseCellStyleCss('color: rgb(192, 0, 0); background-color: rgb(255,242,204); border-top: 2px solid rgb(0,0,0)', '<i>x</i>')).toEqual({
      italic: true,
      color: '#c00000',
      fill: '#fff2cc',
      borders: { top: { style: 'medium' } }
    });
    expect(parseCellStyleCss('color:#000000;background:#ffffff')).toBeUndefined();
  });
});

describe('styling cells', () => {
  it('sets, toggles and clears styles as single undo steps, blank cells included', () => {
    const ctrl = sheet();
    expect(ctrl.setRangeStyle(R(0, 0, 0, 2), { bold: true, fill: '#d9e1f2' })).toBe(true);
    expect(ctrl.getRangeStyles(R(0, 0, 0, 2))).toEqual([[{ bold: true, fill: '#d9e1f2' }, { bold: true, fill: '#d9e1f2' }, { bold: true, fill: '#d9e1f2' }]]);
    expect(ctrl.setRangeStyle(R(0, 0), { bold: 'yes' } as never)).toBe(false);
    // Typing into a styled cell keeps its style.
    ctrl.setCellValue('r0', 'c0', 'Revenue');
    expect(ctrl.getCellStyle('r0', 'c0')).toEqual({ bold: true, fill: '#d9e1f2' });
    // Toggle: off when all have it, on when any lacks it.
    expect(ctrl.toggleRangeStyle('bold', R(0, 0, 0, 1))).toBe(false);
    expect(ctrl.getCellStyle('r0', 'c0')).toEqual({ fill: '#d9e1f2' });
    expect(ctrl.toggleRangeStyle('bold', R(0, 0, 0, 2))).toBe(true);
    ctrl.clearRangeStyle(R(0, 0, 0, 2));
    expect(ctrl.document.styles).toBeUndefined();
    ctrl.undo();
    expect(ctrl.getCellStyle('r0', 'c2')).toEqual({ bold: true, fill: '#d9e1f2' });
    ctrl.undo();
    expect(ctrl.getCellStyle('r0', 'c0')).toEqual({ fill: '#d9e1f2' });
    expect(ctrl.getCellStyle('r0', 'c2')).toEqual({ bold: true, fill: '#d9e1f2' });
  });

  it('draws borders as single lines between cells', () => {
    const ctrl = sheet();
    ctrl.setRangeBorders('all', { style: 'thin' }, R(0, 0, 1, 1));
    const b = (r: number, c: number) => ctrl.getCellStyleAt(r, c)?.borders;
    const thin = { style: 'thin' };
    expect(b(0, 0)).toEqual({ top: thin, left: thin, right: thin, bottom: thin });
    expect(b(1, 1)).toEqual({ right: thin, bottom: thin });
    ctrl.setRangeBorders('none', undefined, R(0, 0, 1, 1));
    expect(ctrl.document.styles).toBeUndefined();
    ctrl.setRangeBorders('outline', { style: 'medium', color: '#1f4e79' }, R(0, 0, 1, 2));
    expect(b(0, 1)).toEqual({ top: { style: 'medium', color: '#1f4e79' } });
    expect(b(1, 2)).toEqual({ right: { style: 'medium', color: '#1f4e79' }, bottom: { style: 'medium', color: '#1f4e79' } });
    ctrl.setRangeBorders('bottom', { style: 'double' }, R(3, 0, 3, 2));
    expect(b(3, 0)).toEqual({ bottom: { style: 'double' } });
  });

  it('keeps styles with their cells through sort, transpose, autofill, insert and delete', () => {
    const ctrl = sheet(4, 3);
    ['3', '1', '2'].forEach((v, i) => ctrl.setCellValue(`r${i + 1}`, 'c0', v));
    ctrl.setRangeStyle(R(1, 0), { fill: '#ff0000' }); // the 3
    // A range sort moves styles with values.
    ctrl.sortRows([{ colId: 'c0', direction: 'asc' }], { range: R(1, 0, 3, 0) });
    expect(ctrl.getCellStyleAt(3, 0)).toEqual({ fill: '#ff0000' });
    expect(ctrl.getCellStyleAt(1, 0)).toBeUndefined();
    // Transpose.
    ctrl.transposeRange(R(1, 0, 3, 0));
    expect(ctrl.getCellStyleAt(1, 2)).toEqual({ fill: '#ff0000' });
    expect(ctrl.getCellStyleAt(3, 0)).toBeUndefined();
    // Autofill repeats the source style.
    ctrl.setRangeStyle(R(0, 0), { bold: true });
    ctrl.autofill(R(0, 0), R(0, 0, 3, 0));
    expect(ctrl.getRangeStyles(R(0, 0, 3, 0)).map((r) => r[0])).toEqual([{ bold: true }, { bold: true }, { bold: true }, { bold: true }]);
    // Inserting a row moves styles down (by row id); deleting drops them.
    ctrl.insertRow(0);
    expect(ctrl.getCellStyleAt(1, 0)).toEqual({ bold: true });
    expect(ctrl.getCellStyleAt(0, 0)).toBeUndefined();
    const id = ctrl.document.rows[1].id;
    ctrl.deleteRow(id);
    expect(ctrl.document.styles?.[id]).toBeUndefined();
    ctrl.deleteColumn('c2');
    expect(JSON.stringify(ctrl.document.styles ?? {})).not.toContain('c2');
  });

  it('copies styles to HTML and the internal format, and pastes all, values only or formats only', () => {
    const ctrl = sheet();
    ctrl.setCellValue('r0', 'c0', 'Total');
    ctrl.setRangeStyle(R(0, 0), { bold: true, fill: '#ffffff' });
    const data = ctrl.copyToClipboardData(R(0, 0));
    expect(data['text/html']).toContain('<td style="font-weight:700;background-color:#ffffff">Total</td>');
    expect(JSON.parse(data[SPREADSHEET_CLIPBOARD_MIME]).cells[0][0].style).toEqual({ bold: true, fill: '#ffffff' });
    ctrl.pasteClipboardData(data, { row: 2, col: 1 });
    expect(ctrl.getCellStyleAt(2, 1)).toEqual({ bold: true, fill: '#ffffff' });
    expect(ctrl.getCell('r2', 'c1').raw).toBe('Total');
    ctrl.pasteClipboardData(data, { row: 3, col: 1 }, { only: 'formats' });
    expect(ctrl.getCell('r3', 'c1').raw).toBe('');
    expect(ctrl.getCellStyleAt(3, 1)).toEqual({ bold: true, fill: '#ffffff' });
    ctrl.pasteClipboardData(data, { row: 3, col: 2 }, { only: 'values' });
    expect(ctrl.getCellStyleAt(3, 2)).toBeUndefined();
    // One undo step per paste.
    ctrl.undo();
    ctrl.undo();
    expect(ctrl.getCellStyleAt(3, 1)).toBeUndefined();
    // Plain text keeps the target's styles; styled HTML from another app brings its own.
    ctrl.pasteClipboardData({ 'text/plain': 'x' }, { row: 2, col: 1 });
    expect(ctrl.getCellStyleAt(2, 1)).toEqual({ bold: true, fill: '#ffffff' });
    expect(readSpreadsheetClipboard({ 'text/html': '<table><tr><td><b>a</b></td><td>b</td></tr></table>' })?.styles).toEqual([[{ bold: true }, undefined]]);
    expect(ctrl.pasteClipboardData({ 'text/plain': 'x' }, { row: 0, col: 0 }, { only: 'formats' })).toBe(false);
  });
});

describe('cell styles through the agent tools and commands', () => {
  const setup = () => {
    const ctrl = sheet();
    const registry = new ToolRegistry({ validateArguments: true });
    registry.register(createSpreadsheetToolProvider(ctrl, { id: 'sheet' }));
    return { ctrl, registry };
  };

  it('styles, borders and clears a range, and get_range reports the styles', async () => {
    const { ctrl, registry } = setup();
    const res = await registry.callTool('set_range_style', { range: 'A1:C1', style: { bold: true, fill: '#D9E1F2', align: 'center' } });
    expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
    expect(res.structuredContent).toEqual({ range: 'A1:C1', style: { bold: true, fill: '#d9e1f2', align: 'center' } });
    const borders = await registry.callTool('set_range_borders', { range: 'A4:C4', borders: 'top', style: 'double' });
    expect(borders.structuredContent).toEqual({ range: 'A4:C4', topLeft: { top: { style: 'double' } }, bottomRight: { top: { style: 'double' } } });
    const read = (await registry.callTool('get_range', { range: 'A1:B4' })).structuredContent as { styles: unknown[] };
    expect(read.styles).toEqual([
      { cell: 'A1', style: { bold: true, fill: '#d9e1f2', align: 'center' } },
      { cell: 'B1', style: { bold: true, fill: '#d9e1f2', align: 'center' } },
      { cell: 'A4', style: { borders: { top: { style: 'double' } } } },
      { cell: 'B4', style: { borders: { top: { style: 'double' } } } }
    ]);
    expect((await registry.callTool('clear_range_style', { range: 'A1:C1' })).structuredContent).toEqual({ range: 'A1:C1', cleared: 3 });
    expect(ctrl.getCellStyleAt(0, 0)).toBeUndefined();
  });

  it('refuses bad styles, ranges and borders without changing anything', async () => {
    const { ctrl, registry } = setup();
    const bad = await registry.callTool('set_range_style', { range: 'A1', style: { fill: '#zzz' } });
    expect(bad.isError).toBe(true);
    expect(JSON.stringify((await registry.callTool('set_range_style', { range: 'A1', style: {} })).content)).toMatch(/The style is empty/);
    expect(JSON.stringify(bad.content)).toMatch(/fill must be a hex colour/);
    for (const args of [{ range: 'A1', style: {} }, { range: 'A1', style: { size: 3 } }, { range: 'A1:Z99', style: { bold: true } }, { range: 'nope', style: { bold: true } }]) {
      expect((await registry.callTool('set_range_style', args)).isError, JSON.stringify(args)).toBe(true);
    }
    expect((await registry.callTool('set_range_borders', { range: 'A1', borders: 'all', color: 'blue' })).isError).toBe(true);
    expect((await registry.callTool('set_range_borders', { range: 'A1', borders: 'diagonal' })).isError).toBe(true);
    expect(ctrl.document.styles).toBeUndefined();
  });

  it('toggles bold, italic, underline and wrap, and clears formatting, on the selection', () => {
    const ctrl = sheet();
    const registry = new CommandRegistry();
    registry.register(createSpreadsheetCommands(ctrl));
    expect(registry.execute('spreadsheet.toggleBold')).toMatchObject({ code: 'disabled', message: 'Select a range first.' });
    ctrl.selectRange(R(0, 0, 1, 1));
    expect(registry.execute('spreadsheet.toggleBold')).toEqual({ ok: true, id: 'spreadsheet.toggleBold', result: true });
    registry.execute('spreadsheet.toggleWrap');
    expect(ctrl.getCellStyleAt(1, 1)).toEqual({ bold: true, wrap: true });
    registry.execute('spreadsheet.clearFormatting');
    expect(ctrl.document.styles).toBeUndefined();
  });
});
