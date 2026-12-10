/**
 * `.xlsx` workbooks in and out (#571): sheets, values, formulas (shared and
 * array formulas included), number formats, cell styles (#566), merges,
 * defined names, column widths, row heights, hidden rows and columns and
 * frozen panes. What does not map is listed in a `dropped` report, never lost
 * silently.
 *
 * Reading needs a `DOMParser` (the global one in browsers; pass jsdom's or
 * xmldom's in Node). Writing needs nothing.
 */
import { readZip, type ZipArchive, type ZipReadOptions } from '../import/zip';
import { writeZip, type ZipWriteEntry } from '../export/zip-writer';
import { XmlWriter } from '../export/xml';
import type {
  CellBorder,
  CellBorderSide,
  CellBorderStyle,
  CellData,
  CellRange,
  CellStyle,
  SpreadsheetColumn,
  SpreadsheetDefinedName,
  SpreadsheetDocument,
  SpreadsheetRow,
  SpreadsheetWorkbook
} from './types';
import type { SpreadsheetController } from './controller';
import { colNameToIndex, indexToColName } from './formula/values';
import { offsetFormulaReferences } from './formula/references';
import { parseCellInput } from './formula/parse-input';
import { builtinNumberFormat, builtinNumberFormatId } from './numfmt/builtin';
import { NumberFormat, dateValueToSerial } from './numfmt';
import { dateFromSerial } from './numfmt/render';
import { isEmptyCellStyle } from './cell-style';

type ParserCtor = { new (): DOMParser };

/** Something in the file (or the workbook) that the other side cannot hold. */
export interface XlsxDroppedFeature {
  /** Stable id, e.g. `conditional-formatting`, `charts-and-images`, `formula-results`. */
  feature: string;
  /** Sheet name, when the loss is on one sheet. */
  sheet?: string;
  /** How many items were dropped (rules, objects, cells...). */
  count: number;
  /** What was dropped and what the user sees instead. */
  detail: string;
  /** A few affected cells (A1), when known. */
  cells?: string[];
}

export interface XlsxImportOptions {
  /** `DOMParser` constructor (default: the global one). */
  DOMParser?: ParserCtor;
  /** Limits for the ZIP reader. */
  zip?: ZipReadOptions;
  /** Refuse sheets with more cells than this (default 2,000,000). */
  maxCells?: number;
}

export interface XlsxSheetSummary {
  id: string;
  name: string;
  /** The cells holding data, e.g. `A1:F120`; null for an empty sheet. */
  usedRange: string | null;
  rows: number;
  columns: number;
}

export interface XlsxImportResult {
  workbook: SpreadsheetWorkbook;
  sheets: XlsxSheetSummary[];
  dropped: XlsxDroppedFeature[];
}

export interface XlsxExportOptions {
  /**
   * Dynamic arrays per sheet id with their values, so array formulas are
   * written over their whole range with cached results
   * (`controller.getSheetSpills`). Without it an array formula keeps only its
   * anchor value.
   */
  spills?: (sheetId: string) => Array<{ range: CellRange; values: unknown[][] }>;
}

export interface XlsxExportResult {
  data: Uint8Array;
  dropped: XlsxDroppedFeature[];
}

export class XlsxError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'XlsxError';
  }
}

export const XLSX_MIME_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';
const REL_OFFICE_DOC = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument';

/** Excel's default column width (8.43 characters) in pixels. */
const DEFAULT_COLUMN_PX = 64;
const MIN_ROWS = 20;
const MIN_COLUMNS = 10;

// --- Small DOM helpers (namespace-agnostic) ---

const kids = (el: Element | null | undefined, name: string): Element[] =>
  el ? Array.from(el.children).filter((c) => c.localName === name) : [];
const kid = (el: Element | null | undefined, name: string): Element | undefined => kids(el, name)[0];
const attr = (el: Element | null | undefined, name: string): string | null => {
  if (!el) return null;
  return el.getAttribute(name) ?? el.getAttributeNS(NS_REL, name.replace(/^r:/, ''));
};
const num = (value: string | null): number | undefined => {
  if (value === null || value === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
};
const on = (el: Element | undefined): boolean => {
  if (!el) return false;
  const v = el.getAttribute('val');
  return v === null || (v !== '0' && v.toLowerCase() !== 'false');
};

function parseXml(Parser: ParserCtor, text: string, path: string): Document {
  const doc = new Parser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new XlsxError(`${path} in the .xlsx is not well-formed XML.`);
  return doc;
}

/** `A1` → 0-based row and column; null when malformed. */
function parseRef(ref: string): { row: number; col: number } | null {
  const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref.trim());
  if (!m) return null;
  return { row: Number(m[2]) - 1, col: colNameToIndex(m[1]) };
}

function parseRangeRef(ref: string): CellRange | null {
  const [a, b = a] = ref.split(':');
  const s = parseRef(a);
  const e = parseRef(b);
  if (!s || !e) return null;
  return {
    startRow: Math.min(s.row, e.row),
    startCol: Math.min(s.col, e.col),
    endRow: Math.max(s.row, e.row),
    endCol: Math.max(s.col, e.col)
  };
}

const a1 = (row: number, col: number): string => `${indexToColName(col)}${row + 1}`;
const rangeA1 = (r: CellRange): string =>
  r.startRow === r.endRow && r.startCol === r.endCol ? a1(r.startRow, r.startCol) : `${a1(r.startRow, r.startCol)}:${a1(r.endRow, r.endCol)}`;

// --- Colours ---

/** The legacy indexed palette (indices 0-63). */
const INDEXED = (
  '000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF 000000 FFFFFF FF0000 00FF00 0000FF FFFF00 FF00FF 00FFFF ' +
  '800000 008000 000080 808000 800080 008080 C0C0C0 808080 9999FF 993366 FFFFCC CCFFFF 660066 FF8080 0066CC CCCCFF ' +
  '000080 FF00FF FFFF00 00FFFF 800080 800000 008080 0000FF 00CCFF CCFFFF CCFFCC FFFF99 99CCFF FF99CC CC99FF FFCC99 ' +
  '3366FF 33CCCC 99CC00 FFCC00 FF9900 FF6600 666699 969696 003366 339966 003300 333300 993300 993366 333399 333333'
).split(' ');

function rgbToHsl(hex: string): [number, number, number] {
  const r = parseInt(hex.slice(0, 2), 16) / 255;
  const g = parseInt(hex.slice(2, 4), 16) / 255;
  const b = parseInt(hex.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h / 6, s, l];
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  let r = l;
  let g = l;
  let b = l;
  if (s !== 0) {
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    r = hue(p, q, h + 1 / 3);
    g = hue(p, q, h);
    b = hue(p, q, h - 1 / 3);
  }
  return [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
}

/** Applies an OOXML tint (-1 darker … 1 lighter) to `RRGGBB`. */
function applyTint(hex: string, tint: number): string {
  if (!tint) return hex;
  const [h, s, l] = rgbToHsl(hex);
  const lum = tint < 0 ? l * (1 + tint) : l * (1 - tint) + tint;
  return hslToHex(h, s, Math.min(1, Math.max(0, lum)));
}

/** A `<color>` element as `#rrggbb`; undefined for auto / unknown. */
function readColor(el: Element | undefined, theme: string[]): string | undefined {
  if (!el) return undefined;
  let hex: string | undefined;
  const rgb = el.getAttribute('rgb');
  const indexed = num(el.getAttribute('indexed'));
  const themeIndex = num(el.getAttribute('theme'));
  if (rgb && /^[0-9a-f]{6,8}$/i.test(rgb)) hex = rgb.slice(-6);
  else if (themeIndex !== undefined) hex = theme[themeIndex];
  else if (indexed !== undefined) hex = indexed === 64 ? '000000' : indexed === 65 ? 'FFFFFF' : INDEXED[indexed];
  if (!hex) return undefined;
  const tint = num(el.getAttribute('tint')) ?? 0;
  return `#${applyTint(hex, tint).toLowerCase()}`;
}

/** Theme colours in `theme="n"` order: lt1, dk1, lt2, dk2, accent1-6, hlink, folHlink. */
function readTheme(doc: Document | null): string[] {
  const fallback = ['FFFFFF', '000000', 'E7E6E6', '44546A', '4472C4', 'ED7D31', 'A5A5A5', 'FFC000', '5B9BD5', '70AD47', '0563C1', '954F72'];
  if (!doc) return fallback;
  const scheme = doc.getElementsByTagNameNS('*', 'clrScheme')[0];
  if (!scheme) return fallback;
  const slot = (name: string, i: number): string => {
    const el = kid(scheme, name);
    const srgb = kid(el, 'srgbClr')?.getAttribute('val');
    const sys = kid(el, 'sysClr')?.getAttribute('lastClr');
    return (srgb ?? sys ?? fallback[i]).toUpperCase();
  };
  const order = ['dk1', 'lt1', 'dk2', 'lt2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6', 'hlink', 'folHlink'];
  const raw = order.map(slot);
  // theme="0" is lt1 and theme="1" is dk1 (the pairs are swapped), as are 2 and 3.
  return [raw[1], raw[0], raw[3], raw[2], ...raw.slice(4)];
}

// --- Styles ---

interface XfInfo {
  numberFormat?: string;
  style?: CellStyle;
}

const BORDER_IN: Record<string, CellBorderStyle> = {
  thin: 'thin',
  hair: 'thin',
  medium: 'medium',
  thick: 'thick',
  dashed: 'dashed',
  mediumDashed: 'dashed',
  dashDot: 'dashed',
  mediumDashDot: 'dashed',
  dashDotDot: 'dotted',
  mediumDashDotDot: 'dotted',
  slantDashDot: 'dashed',
  dotted: 'dotted',
  double: 'double'
};

const BORDER_OUT: Record<CellBorderStyle, string> = {
  thin: 'thin',
  medium: 'medium',
  thick: 'thick',
  dashed: 'dashed',
  dotted: 'dotted',
  double: 'double'
};

const SIDES: CellBorderSide[] = ['left', 'right', 'top', 'bottom'];

class DropLog {
  private readonly map = new Map<string, XlsxDroppedFeature>();
  add(feature: string, detail: string, count = 1, sheet?: string, cell?: string): void {
    const key = `${feature}\u0000${sheet ?? ''}`;
    const entry = this.map.get(key);
    if (entry) {
      entry.count += count;
      if (cell && entry.cells && entry.cells.length < 10) entry.cells.push(cell);
      return;
    }
    this.map.set(key, { feature, ...(sheet !== undefined ? { sheet } : {}), count, detail, ...(cell ? { cells: [cell] } : {}) });
  }
  list(): XlsxDroppedFeature[] {
    return Array.from(this.map.values());
  }
}

function readStyles(doc: Document | null, theme: string[], drop: DropLog): XfInfo[] {
  if (!doc) return [];
  const root = doc.documentElement;
  const customFormats = new Map<number, string>();
  for (const f of kids(kid(root, 'numFmts'), 'numFmt')) {
    const id = num(f.getAttribute('numFmtId'));
    const code = f.getAttribute('formatCode');
    if (id !== undefined && code !== null) customFormats.set(id, code);
  }
  const fonts: CellStyle[] = kids(kid(root, 'fonts'), 'font').map((font) => {
    const style: CellStyle = {};
    if (on(kid(font, 'b'))) style.bold = true;
    if (on(kid(font, 'i'))) style.italic = true;
    const u = kid(font, 'u');
    if (u && u.getAttribute('val') !== 'none') style.underline = true;
    if (on(kid(font, 'strike'))) style.strike = true;
    const color = readColor(kid(font, 'color'), theme);
    if (color && color !== '#000000') style.color = color;
    return style;
  });
  const fills: Array<string | undefined> = kids(kid(root, 'fills'), 'fill').map((fill) => {
    const pattern = kid(fill, 'patternFill');
    if (!pattern) {
      if (kid(fill, 'gradientFill')) drop.add('gradient-fills', 'Gradient fills became no fill.');
      return undefined;
    }
    const type = pattern.getAttribute('patternType') ?? 'none';
    if (type === 'none' || type === 'gray125') return undefined;
    if (type !== 'solid') drop.add('pattern-fills', 'Pattern fills (hatching, dots) became a solid fill of their foreground colour.');
    return readColor(kid(pattern, 'fgColor'), theme) ?? readColor(kid(pattern, 'bgColor'), theme);
  });
  const borders: Array<Partial<Record<CellBorderSide, CellBorder>> | undefined> = kids(kid(root, 'borders'), 'border').map((border) => {
    const out: Partial<Record<CellBorderSide, CellBorder>> = {};
    for (const side of SIDES) {
      const el = kid(border, side) ?? kid(border, side === 'left' ? 'start' : side === 'right' ? 'end' : '');
      const type = el?.getAttribute('style');
      if (!el || !type || type === 'none') continue;
      const color = readColor(kid(el, 'color'), theme);
      out[side] = { style: BORDER_IN[type] ?? 'thin', ...(color && color !== '#000000' ? { color } : {}) };
    }
    const diagonal = kid(border, 'diagonal');
    if (diagonal?.getAttribute('style') && diagonal.getAttribute('style') !== 'none') {
      drop.add('diagonal-borders', 'Diagonal borders were left out.');
    }
    return Object.keys(out).length ? out : undefined;
  });
  return kids(kid(root, 'cellXfs'), 'xf').map((xf) => {
    const info: XfInfo = {};
    const fmtId = num(xf.getAttribute('numFmtId')) ?? 0;
    const code = customFormats.get(fmtId) ?? builtinNumberFormat(fmtId);
    if (code && code.toLowerCase() !== 'general') info.numberFormat = code;
    const style: CellStyle = { ...(fonts[num(xf.getAttribute('fontId')) ?? 0] ?? {}) };
    const fill = fills[num(xf.getAttribute('fillId')) ?? 0];
    if (fill) style.fill = fill;
    const border = borders[num(xf.getAttribute('borderId')) ?? 0];
    if (border) style.borders = JSON.parse(JSON.stringify(border));
    const align = kid(xf, 'alignment');
    if (align) {
      const h = align.getAttribute('horizontal');
      if (h === 'left' || h === 'right' || h === 'center') style.align = h;
      else if (h === 'centerContinuous') style.align = 'center';
      else if (h && h !== 'general') drop.add('alignment', `"${h}" alignment became the default alignment.`);
      const v = align.getAttribute('vertical');
      if (v === 'top' || v === 'bottom') style.valign = v;
      else if (v === 'center') style.valign = 'middle';
      const wrap = align.getAttribute('wrapText');
      if (wrap === '1' || wrap === 'true') style.wrap = true;
      if (num(align.getAttribute('textRotation'))) drop.add('text-rotation', 'Rotated text is shown horizontally.');
      if (num(align.getAttribute('indent'))) drop.add('indent', 'Indents were left out.');
    }
    if (!isEmptyCellStyle(style)) info.style = style;
    return info;
  });
}

// --- Formulas ---

/** Excel's storage prefixes for newer functions and LAMBDA parameters. */
export function fromExcelFormula(formula: string): string {
  return formula.replace(/_xl(?:fn|ws|pm|udf)\./gi, '');
}

const FUTURE_FUNCTIONS = new Set(
  (
    'XLOOKUP XMATCH SORTBY UNIQUE SEQUENCE RANDARRAY LET LAMBDA IFS SWITCH MAXIFS MINIFS CONCAT TEXTJOIN IFNA XOR DAYS ' +
    'ISOWEEKNUM STDEV.S STDEV.P VAR.S VAR.P PERCENTILE.INC PERCENTILE.EXC QUARTILE.INC QUARTILE.EXC RANK.EQ RANK.AVG ' +
    'MODE.SNGL MODE.MULT NORM.DIST NORM.INV NORM.S.DIST NORM.S.INV CEILING.MATH FLOOR.MATH TEXTBEFORE TEXTAFTER TEXTSPLIT ' +
    'VSTACK HSTACK TOCOL TOROW WRAPROWS WRAPCOLS TAKE DROP CHOOSECOLS CHOOSEROWS EXPAND MAP REDUCE SCAN MAKEARRAY BYROW ' +
    'BYCOL ISOMITTED ARRAYTOTEXT VALUETOTEXT COVARIANCE.S COVARIANCE.P T.DIST T.INV T.TEST CHISQ.DIST CHISQ.TEST F.DIST ' +
    'EXPON.DIST GAMMA.DIST LOGNORM.DIST POISSON.DIST WEIBULL.DIST BINOM.DIST CONFIDENCE.NORM CONFIDENCE.T FORECAST.LINEAR'
  ).split(' ')
);
const WORKSHEET_FUNCTIONS = new Set(['FILTER', 'SORT']);

/** Adds the `_xlfn.` / `_xlfn._xlws.` prefixes Excel stores newer functions with. */
export function toExcelFormula(formula: string): string {
  // Leave string literals ("...", with "" escapes) alone.
  return formula
    .split(/("(?:[^"]|"")*")/)
    .map((part, i) =>
      i % 2 === 1
        ? part
        : part.replace(/(^|[^A-Za-z0-9_.])([A-Za-z][A-Za-z0-9.]*)(\s*\()/g, (match, before: string, name: string, paren: string) => {
            const upper = name.toUpperCase();
            if (WORKSHEET_FUNCTIONS.has(upper)) return `${before}_xlfn._xlws.${name}${paren}`;
            if (FUTURE_FUNCTIONS.has(upper)) return `${before}_xlfn.${name}${paren}`;
            return match;
          })
    )
    .join('');
}

// --- Values ---

/** Raw input that types back as exactly `text`. */
function textToRaw(text: string): string {
  if (text === '') return '';
  if (text.startsWith('=') || text.startsWith("'")) return `'${text}`;
  return parseCellInput(text).type === 'text' ? text : `'${text}`;
}

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** Raw input for a number shown with `code`: ISO dates for date formats. */
function numberToRaw(value: number, code: string | undefined): string {
  if (code) {
    const kind = NumberFormat.parseCached(code).kind();
    // 60 is the fictitious 1900-02-29, which ISO text cannot hold.
    if (kind === 'date' && value >= 1 && value < 2958466 && Math.floor(value) !== 60) {
      const day = Math.floor(value);
      const { year, month, day: d } = dateFromSerial(day);
      const date = `${year}-${pad(month)}-${pad(d)}`;
      const seconds = Math.round((value - day) * 86400);
      if (seconds <= 0 || seconds >= 86400) return date;
      const hh = Math.floor(seconds / 3600);
      const mm = Math.floor((seconds % 3600) / 60);
      const ss = seconds % 60;
      return `${date} ${pad(hh)}:${pad(mm)}${ss ? `:${pad(ss)}` : ''}`;
    }
  }
  return String(value);
}

// --- Import ---

/** Column width in characters → pixels. */
const charsToPx = (chars: number) => Math.round(chars * 7 + 5);
/** Pixels → column width in characters. */
const pxToChars = (px: number) => Math.max(0, Math.round(((px - 5) / 7) * 100) / 100);
const ptToPx = (pt: number) => Math.round((pt * 96) / 72);
const pxToPt = (px: number) => Math.round(((px * 72) / 96) * 100) / 100;

function resolvePath(base: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = base.split('/');
  parts.pop();
  for (const piece of target.split('/')) {
    if (piece === '..') parts.pop();
    else if (piece !== '.') parts.push(piece);
  }
  return parts.join('/');
}

async function readRels(zip: ZipArchive, Parser: ParserCtor, partPath: string): Promise<Map<string, { target: string; type: string }>> {
  const slash = partPath.lastIndexOf('/');
  const relsPath = `${partPath.slice(0, slash + 1)}_rels/${partPath.slice(slash + 1)}.rels`;
  const out = new Map<string, { target: string; type: string }>();
  if (!zip.has(relsPath)) return out;
  const doc = parseXml(Parser, await zip.readText(relsPath), relsPath);
  for (const rel of kids(doc.documentElement, 'Relationship')) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    if (!id || !target || rel.getAttribute('TargetMode') === 'External') continue;
    out.set(id, { target: resolvePath(partPath, target), type: rel.getAttribute('Type') ?? '' });
  }
  return out;
}

function richText(si: Element, drop: DropLog): string {
  const t = kid(si, 't');
  if (t) return t.textContent ?? '';
  const runs = kids(si, 'r');
  if (runs.some((r) => kid(r, 'rPr'))) drop.add('rich-text', 'Text with mixed formatting inside one cell kept its text but not its formatting.');
  return runs.map((r) => kid(r, 't')?.textContent ?? '').join('');
}

/** The features of a worksheet that are reported rather than read. */
const SHEET_EXTRAS: Array<[string, string, string]> = [
  ['conditionalFormatting', 'conditional-formatting', 'Conditional formatting rules were left out; cells show their own styles.'],
  ['dataValidations', 'data-validation', 'Data validation rules (drop-down lists, input limits) were left out.'],
  ['hyperlinks', 'hyperlinks', 'Hyperlinks were left out; the cells keep their text.'],
  ['drawing', 'charts-and-images', 'Charts, images and shapes were left out (open charts with the chart editor\'s load_file_chart).'],
  ['legacyDrawing', 'comments', 'Comments and notes were left out.'],
  ['tableParts', 'tables', 'Excel tables became plain ranges; structured references such as Table1[Sales] do not calculate.'],
  ['autoFilter', 'auto-filter', 'The AutoFilter was left out; all rows show.'],
  ['sheetProtection', 'protection', 'Sheet protection was removed.']
];

/**
 * Reads an `.xlsx` workbook into a `SpreadsheetWorkbook` (load it with
 * `controller.loadWorkbook`, or use `importXlsxIntoSpreadsheet`), with a
 * summary of each sheet and everything that was dropped.
 */
export async function importXlsxWorkbook(data: ArrayBuffer | ArrayBufferView, options: XlsxImportOptions = {}): Promise<XlsxImportResult> {
  const Parser = options.DOMParser ?? (globalThis as { DOMParser?: ParserCtor }).DOMParser;
  if (!Parser) throw new XlsxError('Reading .xlsx files needs a DOMParser. In Node, pass one (e.g. from jsdom or @xmldom/xmldom) as { DOMParser }.');
  let zip: ZipArchive;
  try {
    zip = await readZip(data, options.zip);
  } catch (error) {
    throw new XlsxError(`This is not a readable .xlsx file (${error instanceof Error ? error.message : String(error)}). Save it from Excel as an Excel Workbook (.xlsx).`);
  }
  const maxCells = options.maxCells ?? 2_000_000;
  const drop = new DropLog();

  // Find the workbook part from the package relationships.
  let workbookPath = 'xl/workbook.xml';
  const pkgRels = await readRels(zip, Parser, '');
  for (const rel of pkgRels.values()) if (rel.type === REL_OFFICE_DOC) workbookPath = rel.target;
  if (!zip.has(workbookPath)) {
    throw new XlsxError(zip.has('xl/workbook.bin') ? 'This is a binary workbook (.xlsb), which cannot be read. Save it as .xlsx.' : 'This file has no workbook part; it is not an .xlsx workbook.');
  }
  const workbookDoc = parseXml(Parser, await zip.readText(workbookPath), workbookPath);
  const rels = await readRels(zip, Parser, workbookPath);
  const relOfType = (suffix: string) => Array.from(rels.values()).find((r) => r.type.endsWith(suffix))?.target;

  const readPart = async (path: string | undefined): Promise<Document | null> =>
    path && zip.has(path) ? parseXml(Parser, await zip.readText(path), path) : null;
  const theme = readTheme(await readPart(relOfType('/theme')));
  const xfs = readStyles(await readPart(relOfType('/styles')), theme, drop);
  const sharedDoc = await readPart(relOfType('/sharedStrings'));
  const shared = sharedDoc ? kids(sharedDoc.documentElement, 'si').map((si) => richText(si, drop)) : [];

  const wbRoot = workbookDoc.documentElement;
  const date1904 = kid(wbRoot, 'workbookPr')?.getAttribute('date1904');
  if (date1904 === '1' || date1904 === 'true') {
    drop.add('date-1904', 'The workbook uses the 1904 date system; dates were read in the 1900 system and are 4 years and a day early.');
  }
  if (zip.has('xl/vbaProject.bin')) drop.add('macros', 'Macros (VBA) were left out and are not saved back.');
  if (kid(wbRoot, 'externalReferences')) drop.add('external-links', 'Links to other workbooks were left out; formulas using them show #REF!.');
  if (kid(wbRoot, 'pivotCaches')) drop.add('pivot-tables', 'Pivot tables became their last values.');

  const sheetEls = kids(kid(wbRoot, 'sheets'), 'sheet');
  if (!sheetEls.length) throw new XlsxError('The workbook has no sheets.');
  const sheets: SpreadsheetDocument[] = [];
  const summaries: XlsxSheetSummary[] = [];
  const sheetIds: string[] = [];
  let activeTab = num(kid(kid(wbRoot, 'bookViews'), 'workbookView')?.getAttribute('activeTab') ?? null) ?? 0;

  for (const [index, sheetEl] of sheetEls.entries()) {
    const name = sheetEl.getAttribute('name') ?? `Sheet${index + 1}`;
    const id = `sheet${index + 1}`;
    sheetIds.push(id);
    const state = sheetEl.getAttribute('state');
    if (state === 'hidden' || state === 'veryHidden') drop.add('hidden-sheets', 'Hidden sheets are shown.', 1, name);
    const relId = attr(sheetEl, 'r:id') ?? sheetEl.getAttributeNS(NS_REL, 'id');
    const rel = relId ? rels.get(relId) : undefined;
    if (!rel || !zip.has(rel.target)) {
      drop.add('missing-sheets', 'A sheet whose part is missing was left out.', 1, name);
      continue;
    }
    if (!rel.type.endsWith('/worksheet')) {
      drop.add('chart-sheets', 'Chart sheets and macro sheets were left out.', 1, name);
      continue;
    }
    const doc = parseXml(Parser, await zip.readText(rel.target), rel.target);
    const result = readWorksheet(doc.documentElement, { id, name, shared, xfs, drop, maxCells });
    sheets.push(result.doc);
    summaries.push({ id, name, usedRange: result.used ? rangeA1(result.used) : null, rows: result.doc.rows.length, columns: result.doc.columns.length });
  }
  if (!sheets.length) throw new XlsxError('None of the workbook\'s sheets could be read.');
  activeTab = Math.min(Math.max(0, activeTab), sheetEls.length - 1);

  // Defined names.
  const names: SpreadsheetDefinedName[] = [];
  for (const el of kids(kid(wbRoot, 'definedNames'), 'definedName')) {
    const name = el.getAttribute('name') ?? '';
    const text = (el.textContent ?? '').trim();
    if (!name || !text) continue;
    if (name.startsWith('_xlnm.')) {
      if (name !== '_xlnm._FilterDatabase') drop.add('print-settings', 'Print areas and print titles were left out.');
      continue;
    }
    if (el.getAttribute('hidden') === '1' || el.getAttribute('hidden') === 'true') continue;
    const local = num(el.getAttribute('localSheetId'));
    names.push({
      name,
      refersTo: `=${fromExcelFormula(text)}`,
      ...(local !== undefined && sheetIds[local] ? { sheetId: sheetIds[local] } : {}),
      ...(el.getAttribute('comment') ? { comment: el.getAttribute('comment')! } : {})
    });
  }

  const active = sheetIds[activeTab];
  return {
    workbook: {
      sheets,
      ...(active && sheets.some((s) => s.id === active) ? { activeSheetId: active } : {}),
      ...(names.length ? { names } : {})
    },
    sheets: summaries,
    dropped: drop.list()
  };
}

interface SheetContext {
  id: string;
  name: string;
  shared: string[];
  xfs: XfInfo[];
  drop: DropLog;
  maxCells: number;
}

function readWorksheet(root: Element, ctx: SheetContext): { doc: SpreadsheetDocument; used: CellRange | null } {
  const { drop, name } = ctx;
  const cells = new Map<string, { row: number; col: number; data: CellData; style?: CellStyle }>();
  const sharedFormulas = new Map<string, { formula: string; row: number; col: number }>();
  const arrayCovered = new Set<string>();
  let maxRow = -1;
  let maxCol = -1;
  const rowInfo = new Map<number, { height?: number; hidden?: boolean }>();
  let count = 0;

  for (const rowEl of kids(kid(root, 'sheetData'), 'row')) {
    const rIndex = (num(rowEl.getAttribute('r')) ?? maxRow + 2) - 1;
    const ht = num(rowEl.getAttribute('ht'));
    const custom = rowEl.getAttribute('customHeight') === '1' || rowEl.getAttribute('customHeight') === 'true';
    const hidden = rowEl.getAttribute('hidden') === '1' || rowEl.getAttribute('hidden') === 'true';
    if ((ht !== undefined && custom) || hidden) {
      rowInfo.set(rIndex, { ...(ht !== undefined && custom ? { height: ptToPx(ht) } : {}), ...(hidden ? { hidden: true } : {}) });
      maxRow = Math.max(maxRow, rIndex);
    }
    let nextCol = 0;
    for (const c of kids(rowEl, 'c')) {
      const pos = parseRef(c.getAttribute('r') ?? '') ?? { row: rIndex, col: nextCol };
      nextCol = pos.col + 1;
      if (++count > ctx.maxCells) throw new XlsxError(`Sheet "${name}" has more than ${ctx.maxCells} cells, which is too many to open.`);
      const key = a1(pos.row, pos.col);
      const xf = ctx.xfs[num(c.getAttribute('s')) ?? 0];
      const type = c.getAttribute('t') ?? 'n';
      const v = kid(c, 'v')?.textContent ?? null;
      const f = kid(c, 'f');
      let raw = '';

      if (f) {
        const fType = f.getAttribute('t');
        let formula = f.textContent ?? '';
        if (fType === 'shared') {
          const si = f.getAttribute('si') ?? '';
          if (formula && f.getAttribute('ref')) sharedFormulas.set(si, { formula, row: pos.row, col: pos.col });
          else {
            const base = sharedFormulas.get(si);
            // offsetFormulaReferences works on formulas with their leading "=".
            formula = base ? offsetFormulaReferences(`=${base.formula}`, pos.row - base.row, pos.col - base.col).slice(1) : formula;
          }
        } else if (fType === 'array') {
          const ref = parseRangeRef(f.getAttribute('ref') ?? key);
          if (ref) {
            for (let r = ref.startRow; r <= ref.endRow; r++) for (let cc = ref.startCol; cc <= ref.endCol; cc++) if (r !== pos.row || cc !== pos.col) arrayCovered.add(a1(r, cc));
          }
        } else if (fType === 'dataTable') {
          drop.add('data-tables', 'What-if data tables became their last values.', 1, name, key);
          formula = '';
        }
        if (formula) raw = `=${fromExcelFormula(formula)}`;
      }
      if (!raw && arrayCovered.has(key)) continue; // a value spilled by an array formula: recalculated
      if (!raw) {
        if (type === 's') raw = textToRaw(ctx.shared[Number(v)] ?? '');
        else if (type === 'inlineStr') raw = textToRaw(kids(kid(c, 'is'), 't').map((t) => t.textContent ?? '').join('') || richText(kid(c, 'is')!, drop));
        else if (type === 'str') raw = textToRaw(v ?? '');
        else if (type === 'b') raw = v === '1' || v === 'true' ? 'TRUE' : 'FALSE';
        else if (type === 'e') raw = v ?? '';
        else if (type === 'd') raw = v ? textToRaw(v.slice(0, 10)).replace(/^'/, '') : '';
        else if (v !== null && v !== '') {
          const n = Number(v);
          raw = Number.isFinite(n) ? numberToRaw(n, xf?.numberFormat) : textToRaw(v);
        }
      }
      if (!raw && !xf?.style) continue;
      const data: CellData = { raw, value: raw.startsWith('=') ? (type === 'e' ? v : null) : raw };
      if (xf?.numberFormat) {
        data.numberFormat = xf.numberFormat;
        data.explicitNumberFormat = true;
      }
      cells.set(key, { row: pos.row, col: pos.col, data, ...(xf?.style ? { style: JSON.parse(JSON.stringify(xf.style)) } : {}) });
      maxRow = Math.max(maxRow, pos.row);
      maxCol = Math.max(maxCol, pos.col);
    }
  }

  // Columns.
  const sheetFormat = kid(root, 'sheetFormatPr');
  const defaultChars = num(sheetFormat?.getAttribute('defaultColWidth') ?? null);
  const defaultWidth = defaultChars !== undefined ? charsToPx(defaultChars) : DEFAULT_COLUMN_PX;
  const colInfo = new Map<number, { width?: number; hidden?: boolean }>();
  for (const col of kids(kid(root, 'cols'), 'col')) {
    const min = (num(col.getAttribute('min')) ?? 1) - 1;
    const max = Math.min((num(col.getAttribute('max')) ?? min + 1) - 1, 16383);
    const width = num(col.getAttribute('width'));
    const hidden = col.getAttribute('hidden') === '1' || col.getAttribute('hidden') === 'true';
    // A <col> often runs to the last column (XFD) to style whole rows: keep at most 256 columns of it.
    const last = Math.min(max, min + 255);
    for (let i = min; i <= last; i++) {
      colInfo.set(i, { ...(width !== undefined ? { width: charsToPx(width) } : {}), ...(hidden ? { hidden: true } : {}) });
    }
    if (hidden) maxCol = Math.max(maxCol, last);
  }

  // Merges.
  const merges: CellRange[] = [];
  for (const m of kids(kid(root, 'mergeCells'), 'mergeCell')) {
    const r = parseRangeRef(m.getAttribute('ref') ?? '');
    if (!r) continue;
    merges.push(r);
    maxRow = Math.max(maxRow, r.endRow);
    maxCol = Math.max(maxCol, r.endCol);
  }

  // Frozen panes.
  let frozenRows = 0;
  let frozenCols = 0;
  const pane = kid(kid(kid(root, 'sheetViews'), 'sheetView'), 'pane');
  if (pane && (pane.getAttribute('state') === 'frozen' || pane.getAttribute('state') === 'frozenSplit')) {
    frozenRows = Math.round(num(pane.getAttribute('ySplit')) ?? 0);
    frozenCols = Math.round(num(pane.getAttribute('xSplit')) ?? 0);
  } else if (pane) {
    drop.add('split-panes', 'Split (not frozen) panes were left out.', 1, name);
  }

  for (const [element, feature, detail] of SHEET_EXTRAS) {
    const el = kid(root, element);
    if (!el) continue;
    const n = element === 'conditionalFormatting' ? kids(root, element).length : element === 'dataValidations' ? kids(el, 'dataValidation').length || 1 : element === 'hyperlinks' ? kids(el, 'hyperlink').length || 1 : element === 'tableParts' ? kids(el, 'tablePart').length || 1 : 1;
    drop.add(feature, detail, n, name);
  }

  const used: CellRange | null = cells.size
    ? Array.from(cells.values()).reduce<CellRange>(
        (r, c) => ({ startRow: Math.min(r.startRow, c.row), startCol: Math.min(r.startCol, c.col), endRow: Math.max(r.endRow, c.row), endCol: Math.max(r.endCol, c.col) }),
        { startRow: Infinity, startCol: Infinity, endRow: -1, endCol: -1 }
      )
    : null;

  const rowCount = Math.max(maxRow + 1, MIN_ROWS);
  const colCount = Math.max(maxCol + 1, MIN_COLUMNS);
  const columns: SpreadsheetColumn[] = Array.from({ length: colCount }, (_, i) => {
    const info = colInfo.get(i);
    const key = indexToColName(i);
    return { id: `c${i}`, key, title: key, type: 'freeform', width: info?.width ?? defaultWidth, ...(info?.hidden ? { hidden: true } : {}) };
  });
  const rows: SpreadsheetRow[] = Array.from({ length: rowCount }, (_, i) => {
    const info = rowInfo.get(i);
    return { id: `r${i}`, index: i, type: 'freeform', ...(info?.height !== undefined ? { height: info.height } : {}), ...(info?.hidden ? { hidden: true } : {}) };
  });

  const cellMap: SpreadsheetDocument['cells'] = {};
  const styles: NonNullable<SpreadsheetDocument['styles']> = {};
  for (const { row, col, data, style } of cells.values()) {
    if (data.raw || data.numberFormat) (cellMap[`r${row}`] ??= {})[`c${col}`] = data;
    if (style) (styles[`r${row}`] ??= {})[`c${col}`] = style;
  }
  normalizeBorders(styles);

  const table: NonNullable<SpreadsheetDocument['table']> = {};
  if (merges.length) table.merges = merges;
  if (frozenRows > 0) table.frozenRowCount = frozenRows;
  if (frozenCols > 0) table.frozenColumnCount = frozenCols;

  return {
    doc: {
      id: ctx.id,
      name,
      columns,
      rows,
      cells: cellMap,
      ...(Object.keys(styles).length ? { styles } : {}),
      ...(Object.keys(table).length ? { table } : {})
    },
    used
  };
}

/**
 * Stores each line between two cells once, on the right / bottom of the
 * earlier cell, as `setRangeBorders` does: a left border moves to the cell on
 * the left (unless it has a right border), a top border to the cell above.
 */
function normalizeBorders(styles: Record<string, Record<string, CellStyle>>): void {
  const ensure = (r: number, c: number): CellStyle => ((styles[`r${r}`] ??= {})[`c${c}`] ??= {});
  for (const rowId of Object.keys(styles)) {
    const r = Number(rowId.slice(1));
    for (const colId of Object.keys(styles[rowId])) {
      const c = Number(colId.slice(1));
      const style = styles[rowId][colId];
      const borders = style.borders;
      if (!borders) continue;
      if (borders.left && c > 0) {
        const left = ensure(r, c - 1);
        if (!left.borders?.right) left.borders = { ...left.borders, right: borders.left };
        delete borders.left;
      }
      if (borders.top && r > 0) {
        const above = ensure(r - 1, c);
        if (!above.borders?.bottom) above.borders = { ...above.borders, bottom: borders.top };
        delete borders.top;
      }
      if (!Object.keys(borders).length) delete style.borders;
      if (isEmptyCellStyle(style)) delete styles[rowId][colId];
    }
  }
  for (const rowId of Object.keys(styles)) if (!Object.keys(styles[rowId]).length) delete styles[rowId];
}

// --- Export ---

const FONT_KEYS = ['bold', 'italic', 'underline', 'strike', 'color'] as const;

class StyleTable {
  readonly fonts: string[] = ['<font><sz val="11"/><name val="Calibri"/><family val="2"/></font>'];
  readonly fills: string[] = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
  readonly borders: string[] = ['<border><left/><right/><top/><bottom/><diagonal/></border>'];
  readonly numFmts = new Map<string, number>();
  readonly xfs: string[] = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>'];
  private readonly xfIndex = new Map<string, number>([[this.xfs[0], 0]]);

  private index(list: string[], markup: string): number {
    const i = list.indexOf(markup);
    if (i >= 0) return i;
    list.push(markup);
    return list.length - 1;
  }

  private numFmtId(code: string | undefined): number {
    if (!code) return 0;
    const builtin = builtinNumberFormatId(code);
    if (builtin !== undefined) return builtin;
    let id = this.numFmts.get(code);
    if (id === undefined) {
      id = 164 + this.numFmts.size;
      this.numFmts.set(code, id);
    }
    return id;
  }

  xf(style: CellStyle | undefined, numberFormat: string | undefined): number {
    const w = new XmlWriter(false);
    let fontId = 0;
    if (style && FONT_KEYS.some((k) => style[k])) {
      const font = new XmlWriter(false).open('font');
      if (style.bold) font.empty('b');
      if (style.italic) font.empty('i');
      if (style.strike) font.empty('strike');
      if (style.underline) font.empty('u');
      font.empty('sz', { val: 11 });
      if (style.color) font.empty('color', { rgb: `FF${style.color.slice(1).toUpperCase()}` });
      font.empty('name', { val: 'Calibri' }).empty('family', { val: 2 }).close('font');
      fontId = this.index(this.fonts, font.toString());
    }
    let fillId = 0;
    if (style?.fill) {
      const rgb = `FF${style.fill.slice(1).toUpperCase()}`;
      fillId = this.index(this.fills, `<fill><patternFill patternType="solid"><fgColor rgb="${rgb}"/><bgColor indexed="64"/></patternFill></fill>`);
    }
    let borderId = 0;
    if (style?.borders && Object.keys(style.borders).length) {
      const b = new XmlWriter(false).open('border');
      for (const side of SIDES) {
        const border = style.borders[side];
        if (!border) b.empty(side);
        else b.open(side, { style: BORDER_OUT[border.style] }).empty('color', { rgb: `FF${(border.color ?? '#000000').slice(1).toUpperCase()}` }).close(side);
      }
      b.empty('diagonal').close('border');
      borderId = this.index(this.borders, b.toString());
    }
    const numFmtId = this.numFmtId(numberFormat);
    const hasAlign = !!(style?.align || style?.valign || style?.wrap);
    w.open('xf', {
      numFmtId,
      fontId,
      fillId,
      borderId,
      xfId: 0,
      applyNumberFormat: numFmtId ? 1 : undefined,
      applyFont: fontId ? 1 : undefined,
      applyFill: fillId ? 1 : undefined,
      applyBorder: borderId ? 1 : undefined,
      applyAlignment: hasAlign ? 1 : undefined
    });
    if (hasAlign) {
      w.empty('alignment', {
        horizontal: style?.align,
        vertical: style?.valign === 'middle' ? 'center' : style?.valign,
        wrapText: style?.wrap ? 1 : undefined
      });
    }
    w.close('xf');
    const markup = hasAlign ? w.toString() : w.toString().replace(/><\/xf>$/, '/>');
    let i = this.xfIndex.get(markup);
    if (i === undefined) {
      i = this.xfs.length;
      this.xfs.push(markup);
      this.xfIndex.set(markup, i);
    }
    return i;
  }

  toXml(): string {
    const w = new XmlWriter().open('styleSheet', { xmlns: NS_MAIN });
    if (this.numFmts.size) {
      w.open('numFmts', { count: this.numFmts.size });
      for (const [code, id] of this.numFmts) w.empty('numFmt', { numFmtId: id, formatCode: code });
      w.close('numFmts');
    }
    w.open('fonts', { count: this.fonts.length }).raw(this.fonts.join('')).close('fonts');
    w.open('fills', { count: this.fills.length }).raw(this.fills.join('')).close('fills');
    w.open('borders', { count: this.borders.length }).raw(this.borders.join('')).close('borders');
    w.open('cellStyleXfs', { count: 1 }).empty('xf', { numFmtId: 0, fontId: 0, fillId: 0, borderId: 0 }).close('cellStyleXfs');
    w.open('cellXfs', { count: this.xfs.length }).raw(this.xfs.join('')).close('cellXfs');
    w.open('cellStyles', { count: 1 }).empty('cellStyle', { name: 'Normal', xfId: 0, builtinId: 0 }).close('cellStyles');
    return w.close('styleSheet').toString();
  }
}

class SharedStrings {
  readonly list: string[] = [];
  private readonly index = new Map<string, number>();
  count = 0;
  id(text: string): number {
    this.count++;
    let i = this.index.get(text);
    if (i === undefined) {
      i = this.list.length;
      this.list.push(text);
      this.index.set(text, i);
    }
    return i;
  }
  toXml(): string {
    const w = new XmlWriter().open('sst', { xmlns: NS_MAIN, count: this.count, uniqueCount: this.list.length });
    for (const text of this.list) {
      w.open('si').leaf('t', /^\s|\s$/.test(text) ? { 'xml:space': 'preserve' } : undefined, text).close('si');
    }
    return w.close('sst').toString();
  }
}

const ERROR_VALUES = new Set(['#NULL!', '#DIV/0!', '#VALUE!', '#REF!', '#NAME?', '#NUM!', '#N/A', '#GETTING_DATA', '#SPILL!', '#CALC!']);

/** Writes a value cell's `<v>` with the right `t`. */
function writeValue(w: XmlWriter, ref: string, s: number, value: unknown, strings: SharedStrings, formula?: { text: string; attrs?: Record<string, string> }): void {
  const sAttr = s ? s : undefined;
  let t: string | undefined;
  let v: string | null = null;
  if (typeof value === 'number' && Number.isFinite(value)) v = String(value);
  else if (typeof value === 'boolean') {
    t = 'b';
    v = value ? '1' : '0';
  } else if (typeof value === 'string' && ERROR_VALUES.has(value)) {
    t = 'e';
    v = value;
  } else if (typeof value === 'string' && value !== '') {
    const serial = dateValueToSerial(value);
    if (serial !== null && formula) v = String(serial);
    else if (formula) {
      t = 'str';
      v = value;
    } else {
      t = 's';
      v = String(strings.id(value));
    }
  }
  w.open('c', { r: ref, s: sAttr, t });
  if (formula) w.leaf('f', formula.attrs, formula.text);
  if (v !== null) w.leaf('v', undefined, v);
  w.close('c');
}

function writeWorksheet(
  doc: SpreadsheetDocument,
  active: boolean,
  styleTable: StyleTable,
  strings: SharedStrings,
  spills: Array<{ range: CellRange; values: unknown[][] }>,
  drop: DropLog
): string {
  const rowIndex = new Map(doc.rows.map((r, i) => [r.id, i]));
  const colIndex = new Map(doc.columns.map((c, i) => [c.id, i]));
  type Out = { col: number; write: (w: XmlWriter) => void };
  const byRow = new Map<number, Out[]>();
  const push = (row: number, out: Out) => (byRow.get(row) ?? byRow.set(row, []).get(row)!).push(out);
  const spillAt = new Map(spills.map((s) => [`${s.range.startRow}:${s.range.startCol}`, s]));
  const covered = new Set<string>();
  for (const s of spills) {
    for (let r = s.range.startRow; r <= s.range.endRow; r++) for (let c = s.range.startCol; c <= s.range.endCol; c++) if (r !== s.range.startRow || c !== s.range.startCol) covered.add(`${r}:${c}`);
  }

  const keys = new Set<string>();
  for (const [rowId, row] of Object.entries(doc.cells ?? {})) for (const colId of Object.keys(row)) keys.add(`${rowId}\u0000${colId}`);
  for (const [rowId, row] of Object.entries(doc.styles ?? {})) for (const colId of Object.keys(row)) keys.add(`${rowId}\u0000${colId}`);

  for (const key of keys) {
    const [rowId, colId] = key.split('\u0000');
    const r = rowIndex.get(rowId);
    const c = colIndex.get(colId);
    if (r === undefined || c === undefined) continue;
    const cell = doc.cells?.[rowId]?.[colId];
    const style = doc.styles?.[rowId]?.[colId];
    const ref = a1(r, c);
    const raw = cell?.raw ?? '';
    if (raw.startsWith('=')) {
      const spill = spillAt.get(`${r}:${c}`);
      const s = styleTable.xf(style, cell?.numberFormat);
      const text = toExcelFormula(raw.slice(1));
      const value = cell?.error ?? (spill ? spill.values[0]?.[0] : cell?.value);
      push(r, { col: c, write: (w) => writeValue(w, ref, s, value, strings, { text, ...(spill ? { attrs: { t: 'array', ref: rangeA1(spill.range) } } : {}) }) });
      if (spill) {
        for (let dr = 0; dr <= spill.range.endRow - spill.range.startRow; dr++) {
          for (let dc = 0; dc <= spill.range.endCol - spill.range.startCol; dc++) {
            if (!dr && !dc) continue;
            const rr = spill.range.startRow + dr;
            const cc = spill.range.startCol + dc;
            const sr = doc.rows[rr];
            const sc = doc.columns[cc];
            const spillStyle = sr && sc ? doc.styles?.[sr.id]?.[sc.id] : undefined;
            const si = styleTable.xf(spillStyle, undefined);
            push(rr, { col: cc, write: (w) => writeValue(w, a1(rr, cc), si, spill.values[dr]?.[dc], strings) });
          }
        }
      }
      continue;
    }
    if (covered.has(`${r}:${c}`)) continue;
    let value: unknown = raw === '' ? '' : cell?.value;
    let numberFormat = cell?.numberFormat;
    if (typeof value === 'string' && !raw.startsWith("'")) {
      const serial = dateValueToSerial(value);
      if (serial !== null) {
        value = serial;
        if (!numberFormat) {
          numberFormat = /\d:\d/.test(String(cell?.value)) ? 'yyyy-mm-dd hh:mm' : 'yyyy-mm-dd';
        }
      }
    }
    const s = styleTable.xf(style, numberFormat);
    if (value === '' || value === null || value === undefined) {
      if (s) push(r, { col: c, write: (w) => w.empty('c', { r: ref, s }) });
      continue;
    }
    push(r, { col: c, write: (w) => writeValue(w, ref, s, value, strings) });
  }

  const table = doc.table ?? {};
  const w = new XmlWriter().open('worksheet', { xmlns: NS_MAIN, 'xmlns:r': NS_REL });
  let maxR = doc.rows.length - 1;
  let maxC = doc.columns.length - 1;
  if (maxR < 0 || maxC < 0) maxR = maxC = 0;
  w.empty('dimension', { ref: rangeA1({ startRow: 0, startCol: 0, endRow: Math.max(0, maxR), endCol: Math.max(0, maxC) }) });
  w.open('sheetViews').open('sheetView', { tabSelected: active ? 1 : undefined, workbookViewId: 0 });
  const fr = table.frozenRowCount ?? 0;
  const fc = table.frozenColumnCount ?? 0;
  if (fr > 0 || fc > 0) {
    w.empty('pane', {
      xSplit: fc || undefined,
      ySplit: fr || undefined,
      topLeftCell: a1(fr, fc),
      activePane: fr && fc ? 'bottomRight' : fr ? 'bottomLeft' : 'topRight',
      state: 'frozen'
    });
  }
  w.close('sheetView').close('sheetViews');
  w.empty('sheetFormatPr', { defaultRowHeight: 15 });
  if (doc.columns.length) {
    w.open('cols');
    doc.columns.forEach((col, i) => {
      w.empty('col', { min: i + 1, max: i + 1, width: pxToChars(col.width ?? 150), customWidth: 1, hidden: col.hidden ? 1 : undefined });
    });
    w.close('cols');
  }
  w.open('sheetData');
  const rowNumbers = new Set<number>([...byRow.keys()]);
  doc.rows.forEach((row, i) => {
    if (row.hidden || row.height !== undefined) rowNumbers.add(i);
  });
  for (const r of Array.from(rowNumbers).sort((a, b) => a - b)) {
    const row = doc.rows[r];
    w.open('row', {
      r: r + 1,
      ht: row?.height !== undefined ? pxToPt(row.height) : undefined,
      customHeight: row?.height !== undefined ? 1 : undefined,
      hidden: row?.hidden ? 1 : undefined
    });
    for (const out of (byRow.get(r) ?? []).sort((a, b) => a.col - b.col)) out.write(w);
    w.close('row');
  }
  w.close('sheetData');
  if (table.merges?.length) {
    w.open('mergeCells', { count: table.merges.length });
    for (const m of table.merges) w.empty('mergeCell', { ref: rangeA1(m) });
    w.close('mergeCells');
  }
  w.close('worksheet');

  const sheetName = doc.name;
  if (table.conditionalFormats?.length) drop.add('conditional-formatting', 'Conditional formatting rules are not written to .xlsx yet.', table.conditionalFormats.length, sheetName);
  if (table.dataValidations?.length) drop.add('data-validation', 'Data validation rules are not written to .xlsx yet.', table.dataValidations.length, sheetName);
  if (table.filter?.rules?.length) drop.add('filters', 'Filters are not written; every row shows.', table.filter.rules.length, sheetName);
  if (table.grouping) drop.add('grouping', 'Row grouping is not written.', 1, sheetName);
  if (doc.columns.some((c) => c.binding || c.formula)) drop.add('column-bindings', 'Bound and formula columns are written as their current values.', 1, sheetName);
  return w.toString();
}

/**
 * Writes a workbook as `.xlsx`, with cached values so other apps show results
 * without recalculating (and `fullCalcOnLoad` so Excel recalculates anyway).
 */
export async function exportXlsxWorkbook(workbook: SpreadsheetWorkbook, options: XlsxExportOptions = {}): Promise<XlsxExportResult> {
  if (!workbook.sheets.length) throw new XlsxError('The workbook has no sheets to write.');
  const drop = new DropLog();
  const styleTable = new StyleTable();
  const strings = new SharedStrings();
  const activeIndex = Math.max(0, workbook.sheets.findIndex((s) => s.id === workbook.activeSheetId));
  const sheetXml = workbook.sheets.map((doc, i) => writeWorksheet(doc, i === activeIndex, styleTable, strings, options.spills?.(doc.id) ?? [], drop));

  const wb = new XmlWriter().open('workbook', { xmlns: NS_MAIN, 'xmlns:r': NS_REL });
  wb.open('bookViews').empty('workbookView', { activeTab: activeIndex || undefined }).close('bookViews');
  wb.open('sheets');
  workbook.sheets.forEach((doc, i) => wb.empty('sheet', { name: doc.name.slice(0, 31), sheetId: i + 1, 'r:id': `rId${i + 1}` }));
  wb.close('sheets');
  const names = workbook.names ?? workbook.sheets.flatMap((s) => (s.names ?? []).map((n) => (n.sheetId ? { ...n, sheetId: s.id } : n)));
  if (names.length) {
    wb.open('definedNames');
    for (const n of names) {
      const local = n.sheetId ? workbook.sheets.findIndex((s) => s.id === n.sheetId) : -1;
      const text = toExcelFormula(n.refersTo.replace(/^=/, ''));
      wb.leaf('definedName', { name: n.name, localSheetId: local >= 0 ? local : undefined, comment: n.comment }, text);
    }
    wb.close('definedNames');
  }
  wb.empty('calcPr', { calcId: 191029, fullCalcOnLoad: 1 });
  wb.close('workbook');

  const wbRels = new XmlWriter().open('Relationships', { xmlns: NS_PKG_REL });
  workbook.sheets.forEach((_, i) =>
    wbRels.empty('Relationship', { Id: `rId${i + 1}`, Type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet', Target: `worksheets/sheet${i + 1}.xml` })
  );
  const n = workbook.sheets.length;
  wbRels.empty('Relationship', { Id: `rId${n + 1}`, Type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles', Target: 'styles.xml' });
  wbRels.empty('Relationship', { Id: `rId${n + 2}`, Type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings', Target: 'sharedStrings.xml' });
  wbRels.close('Relationships');

  const types = new XmlWriter().open('Types', { xmlns: 'http://schemas.openxmlformats.org/package/2006/content-types' });
  types.empty('Default', { Extension: 'rels', ContentType: 'application/vnd.openxmlformats-package.relationships+xml' });
  types.empty('Default', { Extension: 'xml', ContentType: 'application/xml' });
  types.empty('Override', { PartName: '/xl/workbook.xml', ContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml' });
  workbook.sheets.forEach((_, i) =>
    types.empty('Override', { PartName: `/xl/worksheets/sheet${i + 1}.xml`, ContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml' })
  );
  types.empty('Override', { PartName: '/xl/styles.xml', ContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml' });
  types.empty('Override', { PartName: '/xl/sharedStrings.xml', ContentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml' });
  types.close('Types');

  const rootRels = new XmlWriter()
    .open('Relationships', { xmlns: NS_PKG_REL })
    .empty('Relationship', { Id: 'rId1', Type: REL_OFFICE_DOC, Target: 'xl/workbook.xml' })
    .close('Relationships');

  const entries: ZipWriteEntry[] = [
    { name: '[Content_Types].xml', data: types.toString() },
    { name: '_rels/.rels', data: rootRels.toString() },
    { name: 'xl/workbook.xml', data: wb.toString() },
    { name: 'xl/_rels/workbook.xml.rels', data: wbRels.toString() },
    ...sheetXml.map((xml, i) => ({ name: `xl/worksheets/sheet${i + 1}.xml`, data: xml })),
    { name: 'xl/styles.xml', data: styleTable.toXml() },
    { name: 'xl/sharedStrings.xml', data: strings.toXml() }
  ];
  return { data: await writeZip(entries), dropped: drop.list() };
}

// --- Controller helpers ---

export interface ImportXlsxIntoSpreadsheetResult extends XlsxImportResult {
  /**
   * Formula cells that calculate to an error here but held a value in the
   * file (a function this engine lacks, a structured reference...), as a
   * `formula-results` entry in `dropped`.
   */
  formulaErrors: string[];
}

/**
 * Replaces the controller's workbook with an `.xlsx` file as one undo step,
 * then checks every formula: cells that calculate to an error here although
 * the file held a value are reported in `dropped` (`formula-results`).
 */
export async function importXlsxIntoSpreadsheet(
  controller: SpreadsheetController,
  data: ArrayBuffer | ArrayBufferView,
  options: XlsxImportOptions = {}
): Promise<ImportXlsxIntoSpreadsheetResult> {
  return loadXlsxResult(controller, await importXlsxWorkbook(data, options));
}

/**
 * Loads a read `.xlsx` (`importXlsxWorkbook`) into the controller as one undo
 * step and adds the formula check to its `dropped` report.
 */
export function loadXlsxResult(controller: SpreadsheetController, result: XlsxImportResult): ImportXlsxIntoSpreadsheetResult {
  // Remember which formula cells were not errors in the file.
  const fine = new Set<string>();
  for (const sheet of result.workbook.sheets) {
    for (const [rowId, row] of Object.entries(sheet.cells)) {
      for (const [colId, cell] of Object.entries(row)) if (cell.raw.startsWith('=') && cell.value === null) fine.add(`${sheet.id}\u0000${rowId}\u0000${colId}`);
    }
  }
  controller.loadWorkbook(result.workbook, { undoable: true });
  const workbook = controller.getWorkbook();
  const formulaErrors: string[] = [];
  const drop = new DropLog();
  for (const d of result.dropped) drop.add(d.feature, d.detail, d.count, d.sheet);
  for (const sheet of workbook.sheets) {
    sheet.rows.forEach((row, r) => {
      sheet.columns.forEach((col, c) => {
        const cell = sheet.cells[row.id]?.[col.id];
        if (!cell?.error || !fine.has(`${sheet.id}\u0000${row.id}\u0000${col.id}`)) return;
        const ref = `${sheet.name}!${a1(r, c)}`;
        formulaErrors.push(ref);
        drop.add('formula-results', 'Formulas that calculate to an error here but had a value in the file (a function or reference this engine does not support). Their last values are lost; check and rewrite them.', 1, sheet.name, a1(r, c));
      });
    });
  }
  return { ...result, dropped: drop.list(), formulaErrors };
}

/** Writes the controller's workbook as `.xlsx`, array formulas and their values included. */
export function exportSpreadsheetToXlsx(controller: SpreadsheetController): Promise<XlsxExportResult> {
  return exportXlsxWorkbook(controller.getWorkbook(), { spills: (sheetId) => controller.getSheetSpills(sheetId) });
}
