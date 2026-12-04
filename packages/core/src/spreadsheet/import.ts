/**
 * `spreadsheet` import adapters for the import registry: CSV and TSV files
 * parsed with the RFC 4180 parser in `csv.ts`.
 *
 * They are not registered by default (the default registry only knows
 * `document` adapters). Registries are passed in explicitly so this entry
 * point does not pull in the document adapters (markdown, TipTap):
 *
 *   registerSpreadsheetImportAdapters(defaultImportRegistry);
 *   await importFileIntoSpreadsheet(controller, file, { registry: defaultImportRegistry });
 */
import type {
  ImportAdapter,
  ImportAdapterRegistry,
  ImportInput,
  ImportOutcome,
} from '../import/registry';
import type { SpreadsheetController } from './controller';
import { parseCsv } from './csv';
import type { SpreadsheetWorkbook } from './types';
import {
  XLSX_MIME_TYPE,
  importXlsxWorkbook,
  loadXlsxResult,
  type XlsxDroppedFeature,
  type XlsxImportOptions,
  type XlsxSheetSummary,
} from './xlsx';

/** Result of every `spreadsheet` adapter. */
export interface SpreadsheetImport {
  /** Parsed records, one array of raw cell inputs per row. */
  rows: string[][];
  /** Field separator the file was parsed with (empty for workbooks). */
  delimiter: string;
  /** Set by workbook adapters (`.xlsx`): every sheet. `rows` then holds the first sheet's raw input. */
  workbook?: SpreadsheetWorkbook;
  /** Workbook adapters: each sheet's name and used range. */
  sheets?: XlsxSheetSummary[];
  /** Workbook adapters: what the file had that could not be kept. */
  dropped?: XlsxDroppedFeature[];
}

export type SpreadsheetImportAdapter = ImportAdapter<SpreadsheetImport>;

function delimitedAdapter(
  id: string,
  label: string,
  delimiter: string,
  mimeTypes: string[],
  extensions: string[],
): SpreadsheetImportAdapter {
  return {
    id,
    label,
    mimeTypes,
    extensions,
    target: 'spreadsheet',
    async import(_input, context) {
      return { rows: parseCsv(await context.readText(), { delimiter }), delimiter };
    },
  };
}

export const csvImportAdapter = delimitedAdapter(
  'csv',
  'CSV',
  ',',
  ['text/csv', 'application/csv', 'text/comma-separated-values'],
  ['.csv'],
);

export const tsvImportAdapter = delimitedAdapter(
  'tsv',
  'Tab-separated values',
  '\t',
  ['text/tab-separated-values'],
  ['.tsv', '.tab'],
);

/**
 * Excel workbooks (`.xlsx`, and `.xlsm` without its macros). Reading needs a
 * `DOMParser`: the global one, or `adapterOptions.xlsx = { DOMParser }`.
 */
export const xlsxImportAdapter: SpreadsheetImportAdapter = {
  id: 'xlsx',
  label: 'Excel workbook',
  mimeTypes: [XLSX_MIME_TYPE, 'application/vnd.ms-excel.sheet.macroEnabled.12'],
  extensions: ['.xlsx', '.xlsm'],
  target: 'spreadsheet',
  async import(_input, context) {
    const result = await importXlsxWorkbook(await context.readArrayBuffer(), (context.options ?? {}) as XlsxImportOptions);
    const first = result.workbook.sheets[0];
    const rows = first.rows.map((row) => first.columns.map((col) => first.cells[row.id]?.[col.id]?.raw ?? ''));
    while (rows.length && rows[rows.length - 1].every((v) => v === '')) rows.pop();
    return { rows, delimiter: '', workbook: result.workbook, sheets: result.sheets, dropped: result.dropped };
  },
};

export const SPREADSHEET_IMPORT_ADAPTERS: readonly SpreadsheetImportAdapter[] = [
  csvImportAdapter,
  tsvImportAdapter,
  xlsxImportAdapter,
];

/** Registers the CSV, TSV and `.xlsx` adapters; returns a function that unregisters them. */
export function registerSpreadsheetImportAdapters(registry: ImportAdapterRegistry): () => void {
  const unregisters = SPREADSHEET_IMPORT_ADAPTERS.map((adapter) =>
    registry.register(adapter, { replace: true }),
  );
  return () => unregisters.forEach((unregister) => unregister());
}

export interface ImportFileIntoSpreadsheetOptions {
  /** Registry to resolve the adapter from (e.g. `defaultImportRegistry`). */
  registry: ImportAdapterRegistry;
  /** Force an adapter instead of matching by file name / MIME type. */
  adapterId?: string;
  fileName?: string;
  mimeType?: string;
  /** Top-left cell to write to (0-based). Default A1. */
  startRow?: number;
  startCol?: number;
  /** Sheet (id or name) to import into; default the active sheet. */
  sheet?: string;
  /** Per-adapter options, e.g. `{ xlsx: { DOMParser } }` in Node. */
  adapterOptions?: Record<string, unknown>;
}

/**
 * Imports a CSV/TSV file (or any registered `spreadsheet` adapter that
 * returns `SpreadsheetImport`) into the controller as one undoable change.
 * A workbook (`.xlsx`) replaces the whole workbook instead (`startRow`,
 * `startCol` and `sheet` do not apply), and its `dropped` report gains the
 * formula check of `loadXlsxResult`.
 */
export async function importFileIntoSpreadsheet(
  controller: SpreadsheetController,
  input: ImportInput,
  options: ImportFileIntoSpreadsheetOptions,
): Promise<ImportOutcome<SpreadsheetImport>> {
  const { registry, startRow, startCol, sheet, ...rest } = options;
  const outcome = await registry.importFile<SpreadsheetImport>(input, { ...rest, target: 'spreadsheet' });
  const { workbook, sheets, dropped } = outcome.result;
  if (workbook) {
    const loaded = loadXlsxResult(controller, { workbook, sheets: sheets ?? [], dropped: dropped ?? [] });
    outcome.result.dropped = loaded.dropped;
    return outcome;
  }
  controller.importRows(outcome.result.rows, { startRow, startCol, sheet });
  return outcome;
}
