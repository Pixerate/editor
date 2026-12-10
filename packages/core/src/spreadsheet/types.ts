import type { ConditionalFormatRule } from './conditional-format/types';
import type { DataValidationRule } from './validation/types';

export type CellFormat =
  | 'text'
  | 'number'
  | 'currency'
  | 'percentage'
  | 'date'
  | 'badge'
  | 'status'
  | 'assignee';

export type ColumnType = 'bound' | 'freeform' | 'formula';

export interface ColumnBinding {
  dataSource: string; // e.g. "tasks"
  field: string;      // e.g. "status", "title", "priority", "assignee"
}

export interface SpreadsheetColumn {
  id: string;
  key: string; // "A", "B", "C", etc.
  title: string;
  width?: number; // default 150
  type: ColumnType;
  binding?: ColumnBinding;
  formula?: string; // column-level template/formula applied across rows
  format?: CellFormat;
  /**
   * Number format code for the column's cells (e.g. `#,##0.00`,
   * `"$"#,##0.00;[Red]("$"#,##0.00)`, `m/d/yyyy`). Cells without an explicit
   * code of their own use it instead of the automatic one chosen for typed
   * input. See `SpreadsheetController.setColumnNumberFormat`.
   */
  numberFormat?: string;
  readOnly?: boolean;
  hidden?: boolean; // hidden by the user (hide/unhide columns)
}

export type RowType = 'record' | 'freeform';

export interface SpreadsheetRow {
  id: string;
  index: number;
  height?: number; // default 32
  recordId?: string; // ID of bound record (e.g. taskId)
  type: RowType;
  hidden?: boolean; // hidden by the user (hide/unhide rows); filters do not set this
}

export interface CellCoordinate {
  row: number; // 0-indexed row index
  col: number; // 0-indexed column index
  rowId?: string;
  colId?: string;
}

export interface CellRange {
  startRow: number;
  startCol: number;
  endRow: number;
  endCol: number;
}

export interface CellData {
  raw: string; // Raw input (e.g., "120", "=SUM(A1:A5)", "In Progress")
  /**
   * Evaluated value. Typed (non-formula) input is parsed: `"120"` → 120,
   * `"TRUE"` → true, `"3/4/2026"` → `"2026-03-04"` (dates are ISO text),
   * `"10:30"` → 0.4375 (a time alone is a fraction of a day); `'120` forces
   * the text `"120"`. Formulas store their result.
   */
  value: any;
  error?: string; // Error string (e.g., "#VALUE!", "#CYCLE!", "#REF!")
  /** Why the formula failed, e.g. `Argument 2 of SUMIF must be a range.` Set alongside `error`. */
  errorMessage?: string;
  format?: CellFormat;
  /**
   * Excel number format code used to display the value (see
   * `formatCellDisplay`). Set explicitly (`explicitNumberFormat`), inherited
   * from the column's `numberFormat`, or chosen automatically for typed input,
   * e.g. `"$"#,##0.00` for `$1,200.50`, `0%` for `10%`, `#,##0` for `1,234`,
   * `m/d/yyyy` for `3/4/2026`, `h:mm` for `10:30`. Absent for General.
   */
  numberFormat?: string;
  /**
   * True when `numberFormat` was set explicitly (`setCellNumberFormat`):
   * typing into the cell keeps it instead of choosing an automatic format.
   */
  explicitNumberFormat?: boolean;
  readOnly?: boolean;
  /**
   * Set (only) on cells showing a value spilled from a dynamic array: the
   * anchor cell holding the formula, e.g. `A1`. Spilled cells keep an empty
   * `raw` and are never stored in the document.
   */
  spillAnchor?: string;
}

/** A dynamic array spilled from its anchor cell (the cell holding the formula). */
/** How a cell border is drawn. */
export type CellBorderStyle = 'thin' | 'medium' | 'thick' | 'dashed' | 'dotted' | 'double';
export type CellBorderSide = 'top' | 'right' | 'bottom' | 'left';
export interface CellBorder {
  style: CellBorderStyle;
  /** Hex colour (`#rrggbb`); absent draws the default border colour. */
  color?: string;
}
export type CellHorizontalAlign = 'left' | 'center' | 'right';
export type CellVerticalAlign = 'top' | 'middle' | 'bottom';

/**
 * How a cell looks (#566): font emphasis, colours, alignment, wrapping and
 * borders. Absent fields draw the default (plain text, no fill, numbers
 * right-aligned and text left-aligned, vertically centred, no wrap, no
 * borders). Conditional formats draw on top of it.
 */
export interface CellStyle {
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  strike?: boolean;
  /** Text colour, `#rrggbb`. */
  color?: string;
  /** Background fill, `#rrggbb`. */
  fill?: string;
  align?: CellHorizontalAlign;
  valign?: CellVerticalAlign;
  /** Wrap long text onto more lines inside the row height. */
  wrap?: boolean;
  borders?: Partial<Record<CellBorderSide, CellBorder>>;
}

export interface SpreadsheetSpill {
  /** Anchor cell key, e.g. `A1`. */
  key: string;
  anchor: { row: number; col: number };
  /** Every cell the array covers, anchor included. */
  range: CellRange;
  /** The anchor's formula. */
  formula: string;
}

export interface SpreadsheetDocument {
  id: string;
  name: string;
  columns: SpreadsheetColumn[];
  rows: SpreadsheetRow[];
  cells: Record<string, Record<string, CellData>>; // cells[rowId][colId]
  /** Cell styles by row id then column id (`styles[rowId][colId]`); absent cells are unstyled. */
  styles?: Record<string, Record<string, CellStyle>>;
  createdAt?: number;
  updatedAt?: number;
  table?: SpreadsheetTableSettings; // sort/filter/freeze/merge/grouping state
  /**
   * The defined names formulas on this sheet can use, so a document saved on
   * its own (from `onDocumentChange`) reloads with them: every
   * workbook-scoped name (no `sheetId`) plus this sheet's own sheet-scoped
   * names (`sheetId` set). Written by `SpreadsheetController` on every
   * change; read by `new SpreadsheetController({ document })`,
   * `loadDocument`, `addSheet({ document })` and, for `workbook.sheets`,
   * `loadWorkbook` (where `workbook.names` wins). Any `sheetId` in a
   * document's names means "this sheet", whatever its value. Absent when
   * there are no names. `getWorkbook()` leaves it out of its sheets, because
   * `workbook.names` holds them all.
   */
  names?: SpreadsheetDefinedName[];
}

// --- Table operations (sort, filters, freeze, merges, categories) ---

export type SortDirection = 'asc' | 'desc';

export interface SortKey {
  colId: string;
  direction?: SortDirection; // default 'asc'
}

export type FilterOperator =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'notContains'
  | 'greaterThan'
  | 'greaterThanOrEqual'
  | 'lessThan'
  | 'lessThanOrEqual'
  | 'between'
  | 'isBlank'
  | 'isNotBlank'
  | 'oneOf';

export interface FilterRule {
  id: string;
  colId: string;
  operator: FilterOperator;
  value?: string | number; // equals/contains/comparisons; lower bound of `between`
  value2?: string | number; // upper bound of `between`
  values?: string[]; // `oneOf`
}

export interface SpreadsheetFilterState {
  enabled: boolean;
  rules: FilterRule[]; // combined with AND
}

export type GroupAggregate = 'sum' | 'count' | 'average' | 'min' | 'max';

export interface GroupSummary {
  colId: string;
  aggregate: GroupAggregate;
}

export interface SpreadsheetGrouping {
  colId: string; // rows are grouped by this column's value
  summaries: GroupSummary[];
  collapsed: string[]; // keys of collapsed groups
}

export interface SpreadsheetTableSettings {
  headerRowCount?: number; // header rows: never sorted, filtered or grouped
  footerRowCount?: number; // footer rows at the bottom: never sorted, filtered or grouped
  headerColumnCount?: number;
  frozenRowCount?: number; // rows kept visible while scrolling (sticky)
  frozenColumnCount?: number; // columns kept visible while scrolling (sticky)
  merges?: CellRange[]; // normalized (start <= end), non-overlapping
  filter?: SpreadsheetFilterState;
  grouping?: SpreadsheetGrouping;
  /**
   * Conditional formats of this sheet, highest priority first. Kept with the
   * other per-sheet table state (undoable through document snapshots).
   */
  conditionalFormats?: ConditionalFormatRule[];
  /** Data validation rules of this sheet; a cell uses the first rule containing it. */
  dataValidations?: DataValidationRule[];
}

export interface SpreadsheetDataSourceField {
  key: string;
  label: string;
  type: 'string' | 'number' | 'date' | 'boolean' | 'enum';
  options?: Array<{ key: string; label: string; color?: string }>;
}

export interface SpreadsheetDataSource {
  id: string;
  name: string;
  getRecords(): Array<{ id: string; [key: string]: any }>;
  getFields(): SpreadsheetDataSourceField[];
  updateRecord(recordId: string, field: string, value: any): Promise<void> | void;
}

// --- Workbooks: sheets and defined names ---

/**
 * A defined name (Formulas › Name Manager): a range, constant, formula or
 * LAMBDA that formulas can use by name, e.g. `=Price*(1+Rate)`,
 * `=SUM(Sales)`, `=Double(4)`.
 */
export interface SpreadsheetDefinedName {
  /** The name, e.g. `Rate`. Unique per scope, compared case-insensitively. */
  name: string;
  /**
   * What the name refers to, as a formula: `=Data!$A$2:$A$20`, `=0.07`,
   * `=Rate*2` or `=LAMBDA(x, x*2)`. Unqualified references refer to the
   * name's sheet (sheet scope) or to the sheet of the formula using it.
   */
  refersTo: string;
  /** Id of the sheet for a sheet-scoped name; unset for workbook scope. */
  sheetId?: string;
  comment?: string;
}

/**
 * A workbook: several sheets plus defined names. A `SpreadsheetController`
 * created from a single document is a workbook with one sheet.
 */
export interface SpreadsheetWorkbook {
  /** The sheets in tab order. A sheet's `name` is its tab name (unique, case-insensitively). */
  sheets: SpreadsheetDocument[];
  /** Id of the sheet shown (default: the first). */
  activeSheetId?: string;
  /**
   * Every defined name. When loading, these win over the same names found in
   * `sheets[*].names`; names found only in a sheet's `names` are added too
   * (first sheet in tab order wins for workbook-scoped duplicates).
   */
  names?: SpreadsheetDefinedName[];
}

/** A sheet tab: what sheet-tab bars render. */
export interface SpreadsheetSheetInfo {
  id: string;
  name: string;
  /** Position in tab order (0-based). */
  index: number;
  active: boolean;
}
