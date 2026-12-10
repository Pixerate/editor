import type { Editor } from "@tiptap/core";
import {
  CITATION_STYLES,
  citationStyleInfo,
  cslDateFromString,
  cslDateToString,
  describeSource,
  renderCitations,
  suggestSourceId,
  type CitationStyleId,
  type CiteItem,
  type CslItem,
  type CslName,
} from "./citation-styles";
import { detectSourceFormat, normalizeCslItem, parseSources, type SourceFormat } from "./citation-import";
import { citationCounts, getCitationSources, getCitationStyle } from "./citations";
import { documentStructureCommandItems } from "./command-items";

/**
 * Shared logic of the source manager and citation picker components (#1036):
 * an observable snapshot of the sources, search, a flat form model with
 * conversion to and from CSL-JSON, and the writes they make through the
 * citation commands. React and Svelte only render it.
 */

/** A source as the source manager and picker list it. */
export interface CitationSourceEntry {
  id: string;
  /** "Smith · 2020 · Title". */
  description: string;
  /** Its bibliography entry in the current style. */
  entry: string;
  /** How many citations cite it. */
  citedBy: number;
  source: CslItem;
}

export interface CitationSourcesSnapshot {
  /** The editor has the citations extension. */
  available: boolean;
  /** The document can be changed (sources added, citations inserted). */
  editable: boolean;
  style: CitationStyleId;
  sources: CitationSourceEntry[];
}

const EMPTY: CitationSourcesSnapshot = Object.freeze({ available: false, editable: false, style: "apa", sources: [] }) as CitationSourcesSnapshot;

/** The sources of an editor's document, with their entries and citation counts. */
export function getCitationSourcesSnapshot(editor: Editor | null | undefined): CitationSourcesSnapshot {
  if (!editor || editor.isDestroyed || !editor.schema.nodes.citation) return EMPTY;
  const doc = editor.state.doc;
  const style = getCitationStyle(doc);
  const sources = getCitationSources(doc);
  const counts = citationCounts(doc);
  const entries = new Map(renderCitations(sources, [], style, { includeUncited: true }).bibliography.map((e) => [e.id, e.text]));
  return {
    available: true,
    editable: editor.isEditable,
    style,
    sources: sources.map((s) => ({ id: s.id, description: describeSource(s), entry: entries.get(s.id) ?? "", citedBy: counts.get(s.id) ?? 0, source: s })),
  };
}

export interface CitationSourcesStore {
  getSnapshot: () => CitationSourcesSnapshot;
  subscribe: (listener: () => void) => () => void;
  destroy: () => void;
}

/**
 * An observable store of the document's sources for UI bindings (React's
 * `useCitationSources`, Svelte's `createCitationSources`). The snapshot is
 * replaced only when the sources, their citation counts, the style or the
 * editable state change.
 */
export function createCitationSourcesStore(editor: Editor | null | undefined): CitationSourcesStore {
  const listeners = new Set<() => void>();
  let snapshot = getCitationSourcesSnapshot(editor);
  let key = "";
  const keyOf = () => {
    if (!editor || editor.isDestroyed) return "";
    const doc = editor.state.doc;
    return JSON.stringify([doc.attrs.citationSources ?? null, doc.attrs.citationStyle ?? null, [...citationCounts(doc)], editor.isEditable]);
  };
  const refresh = () => {
    const next = keyOf();
    if (next === key) return false;
    key = next;
    snapshot = getCitationSourcesSnapshot(editor);
    return true;
  };
  const onChange = () => {
    if (refresh()) listeners.forEach((l) => l());
  };
  return {
    getSnapshot: () => {
      if (!listeners.size) refresh();
      return snapshot;
    },
    subscribe(listener) {
      if (!listeners.size) {
        refresh();
        editor?.on("transaction", onChange);
        editor?.on("update", onChange);
      }
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size) {
          editor?.off("transaction", onChange);
          editor?.off("update", onChange);
        }
      };
    },
    destroy() {
      editor?.off("transaction", onChange);
      editor?.off("update", onChange);
      listeners.clear();
    },
  };
}

/**
 * Sources matching a search: every word must appear in the id, authors,
 * year, title or container title. Ids and authors that start with the query
 * come first. An empty query returns all, in order.
 */
export function searchCitationSources(entries: readonly CitationSourceEntry[], query: string): CitationSourceEntry[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [...entries];
  const scored: Array<{ entry: CitationSourceEntry; score: number; index: number }> = [];
  entries.forEach((entry, index) => {
    const s = entry.source;
    const names = [...(s.author ?? []), ...(s.editor ?? [])].map((n) => `${n.family ?? ""} ${n.given ?? ""} ${n.literal ?? ""}`).join(" ");
    const hay = `${entry.id} ${names} ${entry.description} ${s["container-title"] ?? ""}`.toLowerCase();
    if (!words.every((w) => hay.includes(w))) return;
    const first = words[0];
    const score = entry.id.toLowerCase().startsWith(first) ? 0 : names.toLowerCase().split(/\s+/).some((n) => n.startsWith(first)) ? 1 : 2;
    scored.push({ entry, score, index });
  });
  return scored.sort((a, b) => a.score - b.score || a.index - b.index).map((s) => s.entry);
}

/** The citation as it would render now (for a picker's preview). */
export function previewCitation(editor: Editor | null | undefined, items: readonly CiteItem[], suppressAuthor = false): string {
  if (!editor || editor.isDestroyed || !items.length) return "";
  const doc = editor.state.doc;
  const style = getCitationStyle(doc);
  // A note style previews the full note.
  return renderCitations(getCitationSources(doc), [{ items: [...items], suppressAuthor, inNote: citationStyleInfo(style).kind === "note" }], style).citations[0]?.text ?? "";
}

/** A source as flat strings, for a form. */
export interface CitationSourceForm {
  id: string;
  type: string;
  title: string;
  /** One name per line or separated by ";": "Family, Given" for a person, otherwise an organisation. */
  author: string;
  editor: string;
  /** "YYYY", "YYYY-MM" or "YYYY-MM-DD". */
  issued: string;
  "container-title": string;
  volume: string;
  issue: string;
  page: string;
  publisher: string;
  "publisher-place": string;
  edition: string;
  genre: string;
  URL: string;
  DOI: string;
  accessed: string;
}

export type CitationSourceFormField = Exclude<keyof CitationSourceForm, "type">;

/** Source types offered in a form. */
export const CITATION_SOURCE_TYPES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "article-journal", label: "Journal article" },
  { value: "book", label: "Book" },
  { value: "chapter", label: "Book chapter" },
  { value: "paper-conference", label: "Conference paper" },
  { value: "report", label: "Report" },
  { value: "thesis", label: "Thesis" },
  { value: "webpage", label: "Web page" },
  { value: "article-magazine", label: "Magazine article" },
  { value: "article-newspaper", label: "Newspaper article" },
  { value: "document", label: "Other" },
];

/**
 * The form's fields in order, with labels; `types` limits a field to those
 * source types (all when absent).
 */
export const CITATION_SOURCE_FIELDS: ReadonlyArray<{ key: CitationSourceFormField; label: string; placeholder?: string; types?: readonly string[]; multiline?: boolean }> = [
  { key: "title", label: "Title" },
  { key: "author", label: "Authors", placeholder: "Smith, Jane; World Health Organization", multiline: true },
  { key: "issued", label: "Date", placeholder: "2020 or 2020-05-17" },
  { key: "container-title", label: "Published in", placeholder: "Journal, book, proceedings or website", types: ["article-journal", "article-magazine", "article-newspaper", "chapter", "paper-conference", "webpage"] },
  { key: "editor", label: "Editors", placeholder: "Lee, Mo", types: ["chapter", "book", "paper-conference"], multiline: true },
  { key: "volume", label: "Volume", types: ["article-journal", "article-magazine", "book", "chapter", "paper-conference", "report"] },
  { key: "issue", label: "Issue", types: ["article-journal", "article-magazine", "article-newspaper", "report"] },
  { key: "page", label: "Pages", placeholder: "45-67", types: ["article-journal", "article-magazine", "article-newspaper", "chapter", "paper-conference"] },
  { key: "edition", label: "Edition", types: ["book", "chapter"] },
  { key: "publisher", label: "Publisher", placeholder: "Publisher, institution or university", types: ["book", "chapter", "paper-conference", "report", "thesis", "document"] },
  { key: "publisher-place", label: "Place", types: ["book", "chapter", "paper-conference", "report", "thesis"] },
  { key: "genre", label: "Kind", placeholder: "Doctoral dissertation", types: ["thesis", "report"] },
  { key: "DOI", label: "DOI", placeholder: "10.1000/xyz123" },
  { key: "URL", label: "URL" },
  { key: "accessed", label: "Accessed", placeholder: "2024-03-01", types: ["webpage"] },
  { key: "id", label: "Citation key", placeholder: "Made from the author and year" },
];

const STRING_FIELDS = ["title", "container-title", "volume", "issue", "page", "publisher", "publisher-place", "edition", "genre", "URL", "DOI"] as const;

const nameToText = (n: CslName) => (n.family ? (n.given ? `${n.family}, ${n.given}` : n.family) : (n.literal ?? n.given ?? ""));

function namesFromText(value: string): CslName[] {
  return value
    .split(/[\n;]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const comma = part.indexOf(",");
      if (comma > 0) {
        const given = part.slice(comma + 1).trim();
        return { family: part.slice(0, comma).trim(), ...(given ? { given } : {}) };
      }
      // One word is a family name; several without a comma are an organisation.
      return /\s/.test(part) ? { literal: part } : { family: part };
    });
}

/** A source as form strings (an empty form for a new one). */
export function citationSourceToForm(item?: CslItem | null): CitationSourceForm {
  const form: CitationSourceForm = {
    id: item?.id ?? "",
    type: item?.type ?? "article-journal",
    title: "",
    author: (item?.author ?? []).map(nameToText).join("; "),
    editor: (item?.editor ?? []).map(nameToText).join("; "),
    issued: item?.issued ? cslDateToString(item.issued) : "",
    accessed: item?.accessed ? cslDateToString(item.accessed) : "",
    "container-title": "",
    volume: "",
    issue: "",
    page: "",
    publisher: "",
    "publisher-place": "",
    edition: "",
    genre: "",
    URL: "",
    DOI: "",
  };
  for (const key of STRING_FIELDS) if (item?.[key] != null) form[key] = String(item[key]);
  return form;
}

const DATE = /^\d{4}(-\d{1,2}(-\d{1,2})?)?$/;
const ID = /^[A-Za-z0-9_:.+-]+$/;

/**
 * A form back to a source. `original` is the source being edited (its other
 * CSL fields are kept); `taken` the ids already in use. Returns an error
 * that says what to fix instead of a source when the form is not valid.
 */
export function citationSourceFromForm(
  form: CitationSourceForm,
  options: { original?: CslItem | null; taken?: Iterable<string> } = {},
): { source: CslItem; error?: undefined } | { source?: undefined; error: string } {
  const title = form.title.trim();
  const author = namesFromText(form.author);
  if (!title && !author.length) return { error: "Give the source a title or an author." };
  for (const key of ["issued", "accessed"] as const) {
    const value = form[key].trim();
    if (value && !DATE.test(value)) return { error: `${key === "issued" ? "Date" : "Accessed"} must be YYYY, YYYY-MM or YYYY-MM-DD.` };
  }
  const item: Record<string, unknown> = { ...(options.original ?? {}), type: form.type || "document" };
  for (const key of STRING_FIELDS) {
    const value = form[key].trim();
    if (value) item[key] = value;
    else delete item[key];
  }
  if (author.length) item.author = author;
  else delete item.author;
  const editors = namesFromText(form.editor);
  if (editors.length) item.editor = editors;
  else delete item.editor;
  for (const key of ["issued", "accessed"] as const) {
    const value = form[key].trim();
    if (value) item[key] = cslDateFromString(value);
    else delete item[key];
  }
  const taken = new Set(options.taken ?? []);
  if (options.original) taken.delete(options.original.id);
  let id = form.id.trim();
  if (id && !ID.test(id)) return { error: "A citation key uses letters, digits and _ : . + - only." };
  if (id && taken.has(id)) return { error: `The citation key "${id}" is already used by another source.` };
  if (!id) id = options.original?.id ?? suggestSourceId(item as Partial<CslItem>, taken);
  item.id = id;
  const source = normalizeCslItem(item);
  if (!source) return { error: "Give the source a title or an author." };
  return { source };
}

/** What a source-manager write did. */
export type CitationSourceResult = { ok: true; id: string } | { ok: false; error: string };

/**
 * Adds a source from a form, or saves changes to the source `originalId`, as
 * one undo step. Changing the key of a cited source is refused (its citations
 * would break).
 */
export function saveCitationSource(editor: Editor, form: CitationSourceForm, originalId?: string | null): CitationSourceResult {
  if (!editor.isEditable) return { ok: false, error: "The document is read-only." };
  const sources = getCitationSources(editor.state.doc);
  const original = originalId ? sources.find((s) => s.id === originalId) : undefined;
  if (originalId && !original) return { ok: false, error: `No source with id "${originalId}".` };
  const result = citationSourceFromForm(form, { original, taken: sources.map((s) => s.id) });
  if (!result.source) return { ok: false, error: result.error };
  const source = result.source;
  if (original && source.id !== original.id && (citationCounts(editor.state.doc).get(original.id) ?? 0) > 0) {
    return { ok: false, error: `"${original.id}" is cited, so its key can't change. Keep the key, or remove its citations first.` };
  }
  const next = original ? sources.map((s) => (s.id === original.id ? source : s)) : [...sources, source];
  editor
    .chain()
    .command(({ tr }) => {
      tr.setDocAttribute("citationSources", next);
      return true;
    })
    .run();
  return { ok: true, id: source.id };
}

/** Removes a source, as one undo step. Refused while citations cite it. */
export function removeCitationSource(editor: Editor, id: string): CitationSourceResult {
  if (!editor.isEditable) return { ok: false, error: "The document is read-only." };
  const cited = citationCounts(editor.state.doc).get(id) ?? 0;
  if (cited) return { ok: false, error: `"${id}" is cited ${cited === 1 ? "once" : `${cited} times`}; remove those citations first.` };
  if (!editor.commands.removeSource(id)) return { ok: false, error: `No source with id "${id}".` };
  return { ok: true, id };
}

/**
 * Adds sources from a reference manager's export (CSL-JSON, BibTeX or RIS;
 * detected when `format` is omitted), as one undo step. Ids already present
 * are skipped.
 */
export function importCitationSources(
  editor: Editor,
  text: string,
  format?: SourceFormat,
): { ok: true; added: string[]; skipped: string[]; warnings: string[] } | { ok: false; error: string } {
  if (!editor.isEditable) return { ok: false, error: "The document is read-only." };
  const kind = format ?? detectSourceFormat(text);
  if (!kind) return { ok: false, error: "Paste CSL-JSON, BibTeX or RIS." };
  let parsed: ReturnType<typeof parseSources>;
  try {
    parsed = parseSources(text, kind);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  const sources = getCitationSources(editor.state.doc);
  const taken = new Set(sources.map((s) => s.id));
  const added: CslItem[] = [];
  const skipped: string[] = [];
  for (const item of parsed.sources) {
    if (!item.id) item.id = suggestSourceId(item, taken);
    if (taken.has(item.id)) {
      skipped.push(item.id);
      continue;
    }
    taken.add(item.id);
    added.push(item);
  }
  if (!added.length && !skipped.length) return { ok: false, error: `No sources found.${parsed.warnings.length ? ` ${parsed.warnings.join(" ")}` : ""}` };
  if (added.length) {
    editor
      .chain()
      .command(({ tr }) => {
        tr.setDocAttribute("citationSources", [...sources, ...added]);
        return true;
      })
      .run();
  }
  return { ok: true, added: added.map((s) => s.id), skipped, warnings: parsed.warnings };
}

/** The citation styles for a style menu. */
export const CITATION_STYLE_OPTIONS: ReadonlyArray<{ value: CitationStyleId; label: string }> = CITATION_STYLES.map((s) => ({ value: s.id, label: s.name }));

/**
 * Inserts a citation from a picker through the `citation` slash item (which
 * deletes `range`, e.g. the typed `/cite`, first). Empty fields are dropped.
 */
export function insertPickedCitation(editor: Editor, items: readonly CiteItem[], options: { suppressAuthor?: boolean; range?: { from: number; to: number } } = {}): boolean {
  const clean = items
    .filter((it) => it?.id)
    .map((it) => {
      const out: CiteItem = { id: it.id };
      for (const key of ["locator", "prefix", "suffix"] as const) {
        const value = it[key]?.trim();
        if (value) out[key] = value;
      }
      if (out.locator && it.label && it.label !== "page") out.label = it.label;
      return out;
    });
  if (!clean.length) return false;
  const item = documentStructureCommandItems.find((i) => i.id === "citation")!;
  return item.run(editor, { items: clean, suppressAuthor: !!options.suppressAuthor, range: options.range });
}
