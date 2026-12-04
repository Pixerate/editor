import type { AgentTool, AgentToolProvider } from '../tools/registry';
import type { JsonSchema } from '../tools/schema';
import type { SpreadsheetController } from './controller';
import {
  XLSX_MIME_TYPE,
  exportSpreadsheetToXlsx,
  importXlsxIntoSpreadsheet,
  type XlsxImportOptions
} from './xlsx';

type ParserCtor = { new (): DOMParser };

/** A file the host has opened and lets the agent read. */
export interface SpreadsheetOpenFile {
  name: string;
  data: ArrayBuffer | ArrayBufferView;
}

/** A file `export_xlsx_file` hands to the host. */
export interface SpreadsheetSavedFile {
  name: string;
  mimeType: string;
  data: Uint8Array;
}

export interface SpreadsheetFileToolProviderOptions {
  /** Provider id (unique per registry). Default `sheet-files`. */
  id?: string;
  /** Tool-name prefix; defaults to the provider id, `''` for bare names. */
  namespace?: string;
  /**
   * Files the user opened. With it, `import_xlsx_file` takes a `file` name
   * (and `list_open_files` lists them); without it, the file's bytes as base64 `data`.
   */
  files?: () => readonly SpreadsheetOpenFile[];
  /**
   * Stores an exported workbook (a download, an asset, an attachment) and
   * returns its id. Without it, `export_xlsx_file` returns the bytes as base64.
   */
  save?: (file: SpreadsheetSavedFile) => string | Promise<string>;
  /** The sheet cannot be edited: `import_xlsx_file` is hidden. A string is the reason. */
  readOnly?: boolean | string | (() => boolean | string);
  /** `DOMParser` constructor (default: the global one). */
  DOMParser?: ParserCtor;
  /** Limits for reading files. */
  importOptions?: Omit<XlsxImportOptions, 'DOMParser'>;
}

const READ = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

const fail = (message: string): never => {
  throw new Error(message);
};

function fromBase64(data: string): Uint8Array {
  const clean = data.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
  let binary: string;
  try {
    binary = atob(clean);
  } catch {
    return fail('"data" is not valid base64. Pass the whole .xlsx file encoded as base64 (a data: URL prefix is fine).');
  }
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function toBase64(data: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < data.length; i += 0x8000) binary += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return btoa(binary);
}

/**
 * Agent tools for opening and saving Excel workbooks (#571):
 * `import_xlsx_file` replaces the workbook with an `.xlsx` (one undo step)
 * and reports each sheet's used range and everything that was dropped;
 * `export_xlsx_file` writes the workbook as `.xlsx` and returns the stored
 * file's id (with `save`) or its bytes, its size and what the file cannot hold.
 */
export function createSpreadsheetFileToolProvider(
  controller: SpreadsheetController,
  options: SpreadsheetFileToolProviderOptions = {}
): AgentToolProvider {
  const readOnlyReason = (): string | null => {
    const r = typeof options.readOnly === 'function' ? options.readOnly() : options.readOnly;
    if (!r) return null;
    return typeof r === 'string' ? r : 'This spreadsheet is read-only.';
  };
  const source: Record<string, JsonSchema> = options.files
    ? { file: { type: 'string', description: 'Name of an open .xlsx file, as list_open_files returns it.' } }
    : { data: { type: 'string', description: 'The whole .xlsx file as base64 (a data: URL prefix is allowed).' } };
  const sourceKey = options.files ? 'file' : 'data';

  const bytesOf = (args: Record<string, unknown>): ArrayBuffer | ArrayBufferView => {
    if (!options.files) return fromBase64(String(args.data));
    const files = options.files();
    const file = files.find((f) => f.name === args.file);
    if (!file) {
      return fail(
        `There is no open file "${String(args.file)}"; expected one of ${files.map((f) => JSON.stringify(f.name)).join(', ') || '(none; ask the user to open an .xlsx file)'}.`
      );
    }
    if (!/\.xls[xm]$/i.test(file.name)) fail(`"${file.name}" is not an Excel workbook; import_xlsx_file reads .xlsx files. Use import tools for CSV.`);
    return file.data;
  };

  const listOpenFiles: AgentTool = {
    name: 'list_open_files',
    title: 'List open files',
    description: 'Lists the files the user opened that a workbook can be imported from. Returns their names and sizes in bytes; pass a name to import_xlsx_file.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { title: 'List open files', ...READ },
    handler: () => ({ files: (options.files?.() ?? []).map((f) => ({ name: f.name, bytes: f.data.byteLength })) })
  };

  const importFile: AgentTool = {
    name: 'import_xlsx_file',
    title: 'Open an Excel workbook',
    description:
      'Replaces the whole workbook (every sheet and defined name) with an .xlsx file, as one undo step: values, formulas, number formats, cell styles, merges, column widths, row heights, hidden rows and columns and frozen panes. Returns each sheet\'s id, name and usedRange (e.g. "A1:F120"), the active sheet, `dropped` (features the file had that were left out: conditional formatting, data validation, charts, comments, ...) and `formulaErrors` (cells whose formulas fail here but had a value in Excel). Read the usedRange with get_range next, and tell the user what was dropped.',
    inputSchema: { type: 'object', properties: { ...source }, required: [sourceKey], additionalProperties: false },
    annotations: { title: 'Open an Excel workbook', readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false },
    handler: async (args) => {
      const reason = readOnlyReason();
      if (reason) fail(reason);
      const data = bytesOf(args);
      let result;
      try {
        result = await importXlsxIntoSpreadsheet(controller, data, { ...options.importOptions, DOMParser: options.DOMParser });
      } catch (error) {
        return fail(`${error instanceof Error ? error.message : String(error)} Nothing was changed.`);
      }
      const active = controller.getSheets().find((s) => s.active);
      return { sheets: result.sheets, activeSheet: active?.name ?? null, dropped: result.dropped, formulaErrors: result.formulaErrors };
    }
  };

  const exportFile: AgentTool = {
    name: 'export_xlsx_file',
    title: 'Save as an Excel workbook',
    description: options.save
      ? 'Writes the whole workbook as an .xlsx file (with calculated values, styles, merges, names and frozen panes) and stores it. Returns the stored file\'s `fileId`, its `fileName`, `bytes` and `dropped` (what .xlsx cannot hold from this workbook, e.g. conditional formatting). Does not change the sheet.'
      : 'Writes the whole workbook as an .xlsx file (with calculated values, styles, merges, names and frozen panes). Returns the file as base64 `data` with its `fileName`, `bytes` and `dropped` (what .xlsx cannot hold from this workbook, e.g. conditional formatting). Does not change the sheet.',
    inputSchema: {
      type: 'object',
      properties: {
        fileName: { type: 'string', description: 'File name to save as; ".xlsx" is added when missing. Default "Workbook.xlsx".' }
      },
      additionalProperties: false
    },
    annotations: { title: 'Save as an Excel workbook', readOnlyHint: !options.save, destructiveHint: false, idempotentHint: true, openWorldHint: false },
    handler: async (args) => {
      const requested = typeof args.fileName === 'string' && args.fileName.trim() ? args.fileName.trim() : 'Workbook.xlsx';
      if (/[\\/:*?"<>|]/.test(requested)) fail(`"${requested}" is not a valid file name: leave out \\ / : * ? " < > |.`);
      const fileName = /\.xlsx$/i.test(requested) ? requested : `${requested.replace(/\.[a-z0-9]+$/i, '')}.xlsx`;
      const { data, dropped } = await exportSpreadsheetToXlsx(controller);
      if (options.save) {
        const fileId = await options.save({ name: fileName, mimeType: XLSX_MIME_TYPE, data });
        return { fileId, fileName, bytes: data.byteLength, dropped };
      }
      return { fileName, bytes: data.byteLength, mimeType: XLSX_MIME_TYPE, data: toBase64(data), dropped };
    }
  };

  return {
    id: options.id ?? 'sheet-files',
    ...(options.namespace !== undefined ? { namespace: options.namespace } : {}),
    title: 'Spreadsheet files',
    description: 'Open an Excel workbook (.xlsx) in the spreadsheet and save the spreadsheet as .xlsx.',
    skill: 'pixerate-spreadsheet',
    tools: () => [...(options.files ? [listOpenFiles] : []), ...(readOnlyReason() ? [] : [importFile]), exportFile]
  };
}
