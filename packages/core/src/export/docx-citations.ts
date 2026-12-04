import type { CitationStyleId, CiteItem, CslDate, CslItem, CslName } from "../extensions/document-structure/citation-styles";
import { XmlWriter } from "./xml";

/**
 * Word's own citations (#1036): the document's sources as Word's source list
 * (a `customXml` part in the bibliography namespace), citations as `CITATION`
 * fields in citation content controls, and the bibliography as a
 * `BIBLIOGRAPHY` field. Each field keeps the editor's rendered text as its
 * result, so Word shows it as exported until the fields are updated.
 *
 * Dependency-free (no TipTap): it reads the document JSON.
 */

const BIB_NS = "http://schemas.openxmlformats.org/officeDocument/2006/bibliography";
const CUSTOM_XML_NS = "http://schemas.openxmlformats.org/officeDocument/2006/customXml";

/** Word source tags for the document's sources. */
export interface WordSources {
  items: CslItem[];
  /** CSL id → Word tag (letters, digits and `_`, unique). */
  tags: Map<string, string>;
}

interface JsonNode {
  type?: string;
  attrs?: Record<string, any>;
  content?: JsonNode[];
}

/** The document's sources (`doc.attrs.citationSources`, plus copies carried by citations) with Word tags. */
export function wordSourcesOf(doc: JsonNode): WordSources {
  const items: CslItem[] = [];
  const seen = new Set<string>();
  const add = (item: unknown) => {
    const s = item as CslItem;
    if (!s || typeof s.id !== "string" || !s.id || seen.has(s.id)) return;
    seen.add(s.id);
    items.push(s);
  };
  if (Array.isArray(doc.attrs?.citationSources)) doc.attrs!.citationSources.forEach(add);
  const visit = (node: JsonNode, depth: number) => {
    if (depth > 64) return;
    if ((node.type === "citation" || node.type === "bibliography") && Array.isArray(node.attrs?.sources)) node.attrs!.sources.forEach(add);
    node.content?.forEach((child) => visit(child, depth + 1));
  };
  visit(doc, 0);
  const tags = new Map<string, string>();
  const used = new Set<string>();
  for (const item of items) {
    const base = item.id.replace(/[^A-Za-z0-9_]/g, "").slice(0, 40) || "Source";
    let tag = base;
    for (let i = 2; used.has(tag.toLowerCase()); i++) tag = `${base}${i}`;
    used.add(tag.toLowerCase());
    tags.set(item.id, tag);
  }
  return { items, tags };
}

/** The runs that open a complex field and separate its instruction from its result. */
export function fieldBegin(instr: string): string {
  return new XmlWriter(false)
    .open("w:r").empty("w:fldChar", { "w:fldCharType": "begin" }).close("w:r")
    .open("w:r").leaf("w:instrText", { "xml:space": "preserve" }, instr).close("w:r")
    .open("w:r").empty("w:fldChar", { "w:fldCharType": "separate" }).close("w:r")
    .toString();
}

/** The run that closes a complex field. */
export function fieldEnd(): string {
  return new XmlWriter(false).open("w:r").empty("w:fldChar", { "w:fldCharType": "end" }).close("w:r").toString();
}

const quote = (value: string) => `"${value.replace(/"/g, "'").replace(/\\/g, "/")}"`;

const SHORT_LABELS: Record<string, string> = {
  chapter: "chap.",
  section: "sec.",
  paragraph: "par.",
  figure: "fig.",
  line: "line",
};

/**
 * The instruction of a `CITATION` field for a citation node's attributes,
 * or `null` when a cited source is unknown (the citation is then written as
 * text). Word's switches: `\p` pages, `\v` volume, `\f` prefix, `\s` suffix,
 * `\n` no author, `\m` another source (with its own switches), `\l` language.
 */
export function citationInstruction(attrs: Record<string, any> | undefined, sources: WordSources): string | null {
  const items: CiteItem[] = Array.isArray(attrs?.items) ? attrs!.items : [];
  if (!items.length || items.some((it) => !it?.id || !sources.tags.has(it.id))) return null;
  const switches = (it: CiteItem, first: boolean) => {
    const out: string[] = [];
    const locator = String(it.locator ?? "").trim();
    let suffix = String(it.suffix ?? "").trim();
    if (locator) {
      if (!it.label || it.label === "page") out.push(`\\p ${quote(locator)}`);
      else if (it.label === "volume") out.push(`\\v ${quote(locator)}`);
      else suffix = [`${SHORT_LABELS[it.label] ?? it.label} ${locator}`, suffix].filter(Boolean).join(" ");
    }
    const prefix = String(it.prefix ?? "").trim();
    if (prefix) out.push(`\\f ${quote(`${prefix} `)}`);
    if (suffix) out.push(`\\s ${quote(` ${suffix}`)}`);
    if (first && attrs?.suppressAuthor) out.push("\\n");
    return out.length ? ` ${out.join(" ")}` : "";
  };
  const [first, ...rest] = items;
  return ` CITATION ${sources.tags.get(first.id)}${switches(first, true)} \\l 1033 ${rest.map((it) => ` \\m ${sources.tags.get(it.id)}${switches(it, false)}`).join("")} `;
}

/** Word's built-in bibliography styles closest to each citation style. */
const WORD_STYLES: Record<CitationStyleId, { file: string; name: string; version: string }> = {
  apa: { file: "\\APASixthEditionOfficeOnline.xsl", name: "APA", version: "6" },
  mla: { file: "\\MLASeventhEditionOfficeOnline.xsl", name: "MLA", version: "7" },
  "chicago-author-date": { file: "\\CHICAGO.XSL", name: "Chicago", version: "16" },
  "chicago-note": { file: "\\CHICAGO.XSL", name: "Chicago", version: "16" },
  ieee: { file: "\\IEEE2006OfficeOnline.xsl", name: "IEEE", version: "2006" },
};

/** Word source types for CSL types; others are `Misc`. */
const SOURCE_TYPES: Record<string, string> = {
  "article-journal": "JournalArticle",
  "article-magazine": "ArticleInAPeriodical",
  "article-newspaper": "ArticleInAPeriodical",
  book: "Book",
  chapter: "BookSection",
  "paper-conference": "ConferenceProceedings",
  report: "Report",
  thesis: "Report",
  webpage: "InternetSite",
};

/** Where the container title goes, per Word source type. */
const CONTAINER_FIELDS: Record<string, string> = {
  JournalArticle: "JournalName",
  ArticleInAPeriodical: "PeriodicalTitle",
  BookSection: "BookTitle",
  ConferenceProceedings: "ConferenceName",
  InternetSite: "InternetSiteTitle",
};

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

const text = (value: unknown) => (value == null ? "" : String(value).trim());

/** A stable GUID from a string (FNV-1a), so the same document exports the same file. */
export function stableGuid(seed: string): string {
  let hex = "";
  for (let round = 0; hex.length < 32; round++) {
    let h = 0x811c9dc5 ^ round;
    for (let i = 0; i < seed.length; i++) {
      h ^= seed.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    hex += h.toString(16).padStart(8, "0");
  }
  hex = hex.toUpperCase();
  return `{${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}}`;
}

function dateFields(w: XmlWriter, date: CslDate | undefined, suffix = ""): void {
  const parts = date?.["date-parts"]?.[0];
  if (parts?.length) {
    const [year, month, day] = parts;
    if (text(year)) w.leaf(`b:Year${suffix}`, undefined, text(year));
    const m = Number(month);
    if (m >= 1 && m <= 12) w.leaf(`b:Month${suffix}`, undefined, MONTHS[m - 1]);
    if (text(day)) w.leaf(`b:Day${suffix}`, undefined, text(day));
  } else if (text(date?.literal ?? date?.raw)) {
    w.leaf(`b:Year${suffix}`, undefined, text(date?.literal ?? date?.raw));
  }
}

function names(w: XmlWriter, role: "Author" | "Editor", list: CslName[] | undefined): void {
  const valid = (list ?? []).filter((n) => text(n?.family) || text(n?.literal));
  if (!valid.length) return;
  w.open(`b:${role}`);
  const corporate = valid.length === 1 && !text(valid[0].family) ? text(valid[0].literal) : "";
  if (corporate) {
    w.leaf("b:Corporate", undefined, corporate);
  } else {
    w.open("b:NameList");
    for (const n of valid) {
      w.open("b:Person");
      w.leaf("b:Last", undefined, text(n.family) || text(n.literal));
      const given = text(n.given).split(/\s+/).filter(Boolean);
      if (given[0]) w.leaf("b:First", undefined, given[0]);
      if (given.length > 1) w.leaf("b:Middle", undefined, given.slice(1).join(" "));
      w.close("b:Person");
    }
    w.close("b:NameList");
  }
  w.close(`b:${role}`);
}

/** `customXml/item1.xml` (Word's source list) and its properties part. */
export function sourcesXml(sources: WordSources, style: CitationStyleId): { item: string; props: string } {
  const word = WORD_STYLES[style] ?? WORD_STYLES.apa;
  const w = new XmlWriter();
  w.open("b:Sources", { SelectedStyle: word.file, StyleName: word.name, Version: word.version, "xmlns:b": BIB_NS, xmlns: BIB_NS });
  sources.items.forEach((item, i) => {
    const type = SOURCE_TYPES[item.type] ?? "Misc";
    w.open("b:Source");
    w.leaf("b:Tag", undefined, sources.tags.get(item.id)!);
    w.leaf("b:SourceType", undefined, type);
    w.leaf("b:Guid", undefined, stableGuid(`source:${item.id}`));
    if (item.author?.length || item.editor?.length) {
      w.open("b:Author");
      names(w, "Author", item.author);
      names(w, "Editor", item.editor);
      w.close("b:Author");
    }
    if (text(item.title)) w.leaf("b:Title", undefined, text(item.title));
    if (text(item["container-title"])) w.leaf(`b:${CONTAINER_FIELDS[type] ?? "PublicationTitle"}`, undefined, text(item["container-title"]));
    dateFields(w, item.issued);
    if (text(item.volume)) w.leaf("b:Volume", undefined, text(item.volume));
    if (text(item.issue)) w.leaf("b:Issue", undefined, text(item.issue));
    if (text(item.page)) w.leaf("b:Pages", undefined, text(item.page));
    if (text(item.edition)) w.leaf("b:Edition", undefined, text(item.edition));
    if (text(item.publisher)) w.leaf(type === "Report" ? "b:Institution" : "b:Publisher", undefined, text(item.publisher));
    if (text(item["publisher-place"])) w.leaf("b:City", undefined, text(item["publisher-place"]));
    if (type === "Report") {
      const kind = text(item.genre) || (item.type === "thesis" ? "Thesis" : "");
      if (kind) w.leaf("b:ThesisType", undefined, kind);
    }
    if (text(item.URL)) w.leaf("b:URL", undefined, text(item.URL));
    if (text(item.DOI)) w.leaf("b:DOI", undefined, text(item.DOI));
    dateFields(w, item.accessed, "Accessed");
    w.leaf("b:RefOrder", undefined, String(i + 1));
    w.close("b:Source");
  });
  w.close("b:Sources");
  const props = new XmlWriter();
  props.open("ds:datastoreItem", { "ds:itemID": stableGuid(`sources:${sources.items.map((s) => s.id).join(",")}`), "xmlns:ds": CUSTOM_XML_NS });
  props.open("ds:schemaRefs").empty("ds:schemaRef", { "ds:uri": BIB_NS }).close("ds:schemaRefs").close("ds:datastoreItem");
  return { item: w.toString(), props: props.toString() };
}
