/**
 * Reads sources for the rich-text citations (#575) from CSL-JSON, BibTeX and
 * RIS, the formats reference managers (Zotero, Mendeley, EndNote, Google
 * Scholar) export. Dependency-free.
 */
import { cslDateFromString, type CslDate, type CslItem, type CslName } from "./citation-styles";

export type SourceFormat = "csl-json" | "bibtex" | "ris";

export const SOURCE_FORMATS: readonly SourceFormat[] = ["csl-json", "bibtex", "ris"];

export interface SourceImportResult {
  sources: CslItem[];
  /** Entries that could not be read, with the reason. */
  warnings: string[];
}

const str = (v: unknown): string => (v == null ? "" : String(v).trim());

/** Reads sources in `format`. Throws when the text is not that format at all. */
export function parseSources(text: string, format: SourceFormat): SourceImportResult {
  if (format === "csl-json") return parseCslJson(text);
  if (format === "bibtex") return parseBibtex(text);
  if (format === "ris") return parseRis(text);
  throw new Error(`Unknown source format "${format}". Use one of: ${SOURCE_FORMATS.join(", ")}.`);
}

/** Guesses the format of exported references. */
export function detectSourceFormat(text: string): SourceFormat | null {
  const t = text.trimStart();
  if (t.startsWith("[") || t.startsWith("{")) return "csl-json";
  if (/^@\w+\s*[{(]/m.test(t)) return "bibtex";
  if (/^TY {2}- /m.test(t)) return "ris";
  return null;
}

// ---- CSL-JSON -------------------------------------------------------------------------------

function normalizeName(n: unknown): CslName | null {
  if (typeof n === "string") return splitName(n);
  if (!n || typeof n !== "object") return null;
  const o = n as Record<string, unknown>;
  const out: CslName = {};
  if (str(o.family)) out.family = str(o.family);
  if (str(o.given)) out.given = str(o.given);
  if (str(o.literal)) out.literal = str(o.literal);
  return out.family || out.literal || out.given ? out : null;
}

function normalizeDate(d: unknown): CslDate | undefined {
  if (d == null || d === "") return undefined;
  if (typeof d === "string" || typeof d === "number") return cslDateFromString(String(d));
  if (typeof d !== "object") return undefined;
  const o = d as Record<string, unknown>;
  const parts = o["date-parts"];
  if (Array.isArray(parts) && Array.isArray(parts[0])) {
    const first = (parts[0] as unknown[]).map((p) => Number(p)).filter((n) => Number.isFinite(n));
    if (first.length) return { "date-parts": [first] };
  }
  if (str(o.raw)) return cslDateFromString(str(o.raw));
  if (str(o.literal)) return { literal: str(o.literal) };
  return undefined;
}

/**
 * Cleans one CSL-JSON item: names and dates in CSL shape, numbers kept as
 * text, unknown fields kept. Returns null without a type or a title.
 */
export function normalizeCslItem(raw: unknown): CslItem | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const o = raw as Record<string, unknown>;
  const item: CslItem = { ...(o as any), id: str(o.id), type: str(o.type) || "document" };
  for (const role of ["author", "editor", "translator"]) {
    if (o[role] === undefined) continue;
    const list = (Array.isArray(o[role]) ? (o[role] as unknown[]) : [o[role]]).map(normalizeName).filter(Boolean) as CslName[];
    if (list.length) item[role] = list;
    else delete item[role];
  }
  for (const key of ["issued", "accessed"]) {
    if (o[key] === undefined) continue;
    const date = normalizeDate(o[key]);
    if (date) item[key] = date;
    else delete item[key];
  }
  for (const key of ["volume", "issue", "edition", "page"]) if (typeof item[key] === "number") item[key] = String(item[key]);
  if (!str(item.title) && !item.author?.length) return null;
  return item;
}

function parseCslJson(text: string): SourceImportResult {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch (error) {
    throw new Error(`Not CSL-JSON: ${(error as Error).message}.`);
  }
  if (data && typeof data === "object" && !Array.isArray(data) && Array.isArray((data as any).items)) data = (data as any).items;
  const list = Array.isArray(data) ? data : [data];
  const sources: CslItem[] = [];
  const warnings: string[] = [];
  list.forEach((raw, i) => {
    const item = normalizeCslItem(raw);
    if (item) sources.push(item);
    else warnings.push(`Item ${i + 1} has no title or author; skipped.`);
  });
  return { sources, warnings };
}

// ---- Names ----------------------------------------------------------------------------------

/** "Smith, John", "John Smith", "{World Health Organization}". */
function splitName(raw: string): CslName {
  const name = raw.trim();
  if (/^\{.*\}$/.test(name)) return { literal: cleanLatex(name) };
  const clean = cleanLatex(name);
  if (clean.includes(",")) {
    const [familyPart, ...rest] = clean.split(",");
    const given = rest.join(",").trim();
    return given ? { family: familyPart.trim(), given } : { family: familyPart.trim() };
  }
  const words = clean.split(/\s+/);
  if (words.length === 1) return { family: words[0] };
  // "Ludwig van Beethoven": lower-case particles stay with the family name.
  let i = words.length - 1;
  while (i > 1 && /^[a-z]/.test(words[i - 1])) i--;
  return { given: words.slice(0, i).join(" "), family: words.slice(i).join(" ") };
}

// ---- BibTeX ---------------------------------------------------------------------------------

const ACCENTS: Record<string, Record<string, string>> = {
  "'": { a: "á", e: "é", i: "í", o: "ó", u: "ú", y: "ý", c: "ć", n: "ń", s: "ś", z: "ź", A: "Á", E: "É", I: "Í", O: "Ó", U: "Ú", C: "Ć", S: "Ś", Z: "Ź" },
  "`": { a: "à", e: "è", i: "ì", o: "ò", u: "ù", A: "À", E: "È", O: "Ò" },
  '"': { a: "ä", e: "ë", i: "ï", o: "ö", u: "ü", y: "ÿ", A: "Ä", E: "Ë", O: "Ö", U: "Ü" },
  "^": { a: "â", e: "ê", i: "î", o: "ô", u: "û", A: "Â", E: "Ê", O: "Ô" },
  "~": { a: "ã", n: "ñ", o: "õ", A: "Ã", N: "Ñ", O: "Õ" },
  c: { c: "ç", C: "Ç", s: "ş", S: "Ş" },
  v: { c: "č", s: "š", z: "ž", r: "ř", e: "ě", C: "Č", S: "Š", Z: "Ž" },
};
const SYMBOLS: Record<string, string> = { ss: "ß", o: "ø", O: "Ø", aa: "å", AA: "Å", ae: "æ", AE: "Æ", l: "ł", L: "Ł", i: "ı" };

/** Turns the common LaTeX in BibTeX values into text and drops grouping braces. */
function cleanLatex(value: string): string {
  return value
    .replace(/\\([`'"^~]|[cv](?=[\s{]))\s*\{?\\?([A-Za-z])\}?/g, (m, accent: string, letter: string) => ACCENTS[accent.trim()]?.[letter] ?? letter)
    .replace(/\\(ss|aa|AA|ae|AE|o|O|l|L|i)\b\s*(\{\})?/g, (_m, sym: string) => SYMBOLS[sym] ?? sym)
    .replace(/\\&/g, "&")
    .replace(/\\%/g, "%")
    .replace(/\\_/g, "_")
    .replace(/\\\$/g, "$")
    .replace(/--/g, "–")
    .replace(/\\(textit|emph|textbf|textrm|textsc|mathrm|url)\s*\{/g, "{")
    .replace(/[{}]/g, "")
    .replace(/~/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const BIBTEX_MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const BIBTEX_TYPES: Record<string, string> = {
  article: "article-journal",
  book: "book",
  booklet: "book",
  inbook: "chapter",
  incollection: "chapter",
  inproceedings: "paper-conference",
  conference: "paper-conference",
  proceedings: "book",
  techreport: "report",
  report: "report",
  phdthesis: "thesis",
  mastersthesis: "thesis",
  thesis: "thesis",
  online: "webpage",
  electronic: "webpage",
  www: "webpage",
  manual: "book",
  unpublished: "manuscript",
};

/** Reads a braced or quoted BibTeX value starting at `i`. */
function readValue(src: string, i: number, strings: Record<string, string>): { value: string; end: number } {
  let value = "";
  for (;;) {
    while (/\s/.test(src[i] ?? "")) i++;
    const ch = src[i];
    if (ch === "{") {
      let depth = 0;
      const start = i;
      for (; i < src.length; i++) {
        if (src[i] === "\\") {
          i++;
          continue;
        }
        if (src[i] === "{") depth++;
        else if (src[i] === "}" && --depth === 0) break;
      }
      value += src.slice(start + 1, i);
      i++;
    } else if (ch === '"') {
      let depth = 0;
      const start = ++i;
      for (; i < src.length; i++) {
        if (src[i] === "\\") {
          i++;
          continue;
        }
        if (src[i] === "{") depth++;
        else if (src[i] === "}") depth--;
        else if (src[i] === '"' && depth === 0) break;
      }
      value += src.slice(start, i);
      i++;
    } else {
      const m = /^[^,}#)\s]+/.exec(src.slice(i));
      const word = m?.[0] ?? "";
      i += word.length;
      const lower = word.toLowerCase();
      value += strings[lower] ?? (BIBTEX_MONTHS[lower] ? String(BIBTEX_MONTHS[lower]) : word);
    }
    while (/\s/.test(src[i] ?? "")) i++;
    if (src[i] === "#") {
      i++;
      continue;
    }
    return { value, end: i };
  }
}

function parseBibtex(text: string): SourceImportResult {
  const sources: CslItem[] = [];
  const warnings: string[] = [];
  const strings: Record<string, string> = {};
  const entry = /@(\w+)\s*([{(])/g;
  let match: RegExpExecArray | null;
  let found = false;
  while ((match = entry.exec(text))) {
    found = true;
    const kind = match[1].toLowerCase();
    let i = match.index + match[0].length;
    if (kind === "comment" || kind === "preamble") continue;
    if (kind === "string") {
      const m = /^\s*([\w-]+)\s*=\s*/.exec(text.slice(i));
      if (m) {
        const { value, end } = readValue(text, i + m[0].length, strings);
        strings[m[1].toLowerCase()] = value;
        entry.lastIndex = end;
      }
      continue;
    }
    const keyMatch = /^\s*([^,\s]+)\s*,/.exec(text.slice(i));
    if (!keyMatch) {
      warnings.push(`@${kind} at character ${match.index} has no citation key; skipped.`);
      continue;
    }
    const key = keyMatch[1];
    i += keyMatch[0].length;
    const fields: Record<string, string> = {};
    for (;;) {
      const f = /^\s*([\w:-]+)\s*=\s*/.exec(text.slice(i));
      if (!f) break;
      const { value, end } = readValue(text, i + f[0].length, strings);
      fields[f[1].toLowerCase()] = value;
      i = end;
      if (text[i] === ",") i++;
      else break;
    }
    entry.lastIndex = i;
    const item = bibtexToCsl(key, kind, fields);
    if (item) sources.push(item);
    else warnings.push(`@${kind}{${key}} has no title or author; skipped.`);
  }
  if (!found) throw new Error("Not BibTeX: no @type{key, ...} entries found.");
  return { sources, warnings };
}

function splitNames(value: string): CslName[] {
  // Split on " and " outside braces.
  const out: string[] = [];
  let depth = 0;
  let current = "";
  const words = value.split(/(\s+and\s+|[{}])/i);
  for (const w of words) {
    if (w === "{") depth++;
    else if (w === "}") depth--;
    if (depth === 0 && /^\s+and\s+$/i.test(w)) {
      out.push(current);
      current = "";
    } else current += w;
  }
  out.push(current);
  return out.map((n) => n.trim()).filter((n) => n && n.toLowerCase() !== "others").map(splitName);
}

function bibtexToCsl(id: string, kind: string, f: Record<string, string>): CslItem | null {
  const type = kind === "misc" ? (f.url ? "webpage" : "document") : BIBTEX_TYPES[kind] ?? "document";
  const item: CslItem = { id, type };
  if (f.title) item.title = cleanLatex(f.title);
  if (f.author) item.author = splitNames(f.author);
  if (f.editor) item.editor = splitNames(f.editor);
  const container = f.journal ?? f.journaltitle ?? f.booktitle ?? (type === "webpage" ? f.organization ?? f.howpublished : undefined);
  if (container && !/^\\url/.test(container)) item["container-title"] = cleanLatex(container);
  if (f.date) item.issued = cslDateFromString(f.date);
  else if (f.year) {
    const parts = [Number(f.year.replace(/\D/g, ""))];
    const month = f.month ? Number(f.month) || BIBTEX_MONTHS[f.month.toLowerCase().slice(0, 3)] : 0;
    if (month) parts.push(month);
    if (f.day && month) parts.push(Number(f.day));
    if (parts[0]) item.issued = { "date-parts": [parts] };
  }
  if (f.volume) item.volume = cleanLatex(f.volume);
  if (f.number) item.issue = cleanLatex(f.number);
  if (f.pages) item.page = cleanLatex(f.pages).replace(/–/g, "-");
  const publisher = f.publisher ?? f.institution ?? f.school ?? (type !== "webpage" ? f.organization : undefined);
  if (publisher) item.publisher = cleanLatex(publisher);
  if (f.address ?? f.location) item["publisher-place"] = cleanLatex((f.address ?? f.location)!);
  if (f.edition) item.edition = cleanLatex(f.edition);
  if (kind === "phdthesis") item.genre = "Doctoral dissertation";
  if (kind === "mastersthesis") item.genre = "Master's thesis";
  if (f.type && type === "thesis") item.genre = cleanLatex(f.type);
  if (f.doi) item.DOI = f.doi.trim();
  if (f.url) item.URL = f.url.replace(/[{}]/g, "").trim();
  if (f.urldate) item.accessed = cslDateFromString(f.urldate);
  return normalizeCslItem(item);
}

// ---- RIS ------------------------------------------------------------------------------------

const RIS_TYPES: Record<string, string> = {
  JOUR: "article-journal",
  JFULL: "article-journal",
  EJOUR: "article-journal",
  MGZN: "article-magazine",
  NEWS: "article-newspaper",
  BOOK: "book",
  EBOOK: "book",
  EDBOOK: "book",
  CHAP: "chapter",
  ECHAP: "chapter",
  CONF: "paper-conference",
  CPAPER: "paper-conference",
  RPRT: "report",
  THES: "thesis",
  ELEC: "webpage",
  WEB: "webpage",
  BLOG: "post-weblog",
};

function risDate(value: string): CslDate | undefined {
  const [y, m, d] = value.split("/").map((p) => Number(p.replace(/\D/g, "")));
  if (!y) return undefined;
  return { "date-parts": [[y, m, d].filter((n) => n)] };
}

function parseRis(text: string): SourceImportResult {
  const sources: CslItem[] = [];
  const warnings: string[] = [];
  let record: Array<[string, string]> | null = null;
  let found = false;
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const m = /^([A-Z][A-Z0-9])  -\s?(.*)$/.exec(line);
    if (!m) {
      // Continuation of the previous value.
      if (record?.length && line.trim()) record[record.length - 1][1] += ` ${line.trim()}`;
      continue;
    }
    const [, tag, value] = m;
    if (tag === "TY") {
      found = true;
      record = [[tag, value.trim()]];
    } else if (tag === "ER") {
      if (record) {
        const item = risToCsl(record, sources.length + 1);
        if (item) sources.push(item);
        else warnings.push(`Record ${sources.length + warnings.length + 1} has no title or author; skipped.`);
      }
      record = null;
    } else record?.push([tag, value.trim()]);
  }
  if (!found) throw new Error("Not RIS: no 'TY  - ' records found.");
  return { sources, warnings };
}

function risToCsl(record: Array<[string, string]>, index: number): CslItem | null {
  const get = (...tags: string[]) => record.find(([t]) => tags.includes(t))?.[1];
  const all = (...tags: string[]) => record.filter(([t]) => tags.includes(t)).map(([, v]) => v);
  const ty = get("TY") ?? "GEN";
  const type = RIS_TYPES[ty] ?? "document";
  const item: CslItem = { id: get("ID") || `ris${index}`, type };
  const title = get("TI", "T1", "CT");
  if (title) item.title = title;
  const authors = all("AU", "A1");
  if (authors.length) item.author = authors.map(splitName);
  const editors = type === "chapter" ? all("ED", "A2") : all("ED");
  if (editors.length) item.editor = editors.map(splitName);
  const container = get("T2", "JO", "JF", "JA", "BT");
  if (container && type !== "book") item["container-title"] = container;
  const date = get("PY", "Y1", "DA");
  const da = get("DA");
  const issued = (da && risDate(da)) || (date ? risDate(date) : undefined);
  if (issued) item.issued = issued;
  if (get("VL")) item.volume = get("VL");
  if (get("IS")) item.issue = get("IS");
  const sp = get("SP");
  const ep = get("EP");
  if (sp) item.page = ep ? `${sp}-${ep}` : sp;
  if (get("PB")) item.publisher = get("PB");
  if (get("CY")) item["publisher-place"] = get("CY");
  if (get("ET")) item.edition = get("ET");
  if (get("DO")) item.DOI = get("DO");
  if (get("UR")) item.URL = get("UR");
  if (get("M3") && type === "thesis") item.genre = get("M3");
  return normalizeCslItem(item);
}
