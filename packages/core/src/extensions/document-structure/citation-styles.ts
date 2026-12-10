/**
 * Citation formatting for the rich-text citations (#575). Sources are CSL-JSON
 * items (the format Zotero, Mendeley and Pandoc use); a small built-in
 * renderer formats them in APA 7, MLA 9, Chicago 17 (author-date and notes)
 * and IEEE. It covers the common source types (journal articles, books,
 * chapters, conference papers, reports, theses and web pages), not every rule
 * of every style: there is no full CSL processor here.
 *
 * Dependency-free: no TipTap or ProseMirror.
 */

/** A CSL-JSON name. */
export interface CslName {
  family?: string;
  given?: string;
  /** A name that is not split, e.g. an organisation. */
  literal?: string;
}

/** A CSL-JSON date. */
export interface CslDate {
  "date-parts"?: Array<Array<number | string>>;
  literal?: string;
  raw?: string;
}

/** A source, as a CSL-JSON item. `id` doubles as the citation key (`@id` in Pandoc). */
export interface CslItem {
  id: string;
  /** CSL type: "article-journal", "book", "chapter", "paper-conference", "report", "thesis", "webpage", ... */
  type: string;
  title?: string;
  author?: CslName[];
  editor?: CslName[];
  issued?: CslDate;
  accessed?: CslDate;
  "container-title"?: string;
  volume?: string | number;
  issue?: string | number;
  page?: string;
  publisher?: string;
  "publisher-place"?: string;
  edition?: string | number;
  genre?: string;
  URL?: string;
  DOI?: string;
  [key: string]: unknown;
}

/** Locator kinds a citation can point at. */
export type CitationLocatorLabel = "page" | "chapter" | "section" | "paragraph" | "figure" | "line" | "volume";

export const CITATION_LOCATOR_LABELS: readonly CitationLocatorLabel[] = ["page", "chapter", "section", "paragraph", "figure", "line", "volume"];

/** One source cited in a citation. */
export interface CiteItem {
  /** Source id. */
  id: string;
  /** Where in the source, e.g. "4" or "4-7". */
  locator?: string;
  /** What the locator counts (default "page"). */
  label?: CitationLocatorLabel;
  /** Text before this source, e.g. "see". */
  prefix?: string;
  /** Text after this source, e.g. "for a review". */
  suffix?: string;
}

/** A citation: one or more sources cited together. */
export interface CitationInput {
  items: CiteItem[];
  /** Leave the author out ("Smith (2020) says" style: shows "(2020)"). Author-date styles only. */
  suppressAuthor?: boolean;
  /** The citation sits in a footnote: note styles write the note there. */
  inNote?: boolean;
}

/** A piece of formatted text. */
export interface CitationRun {
  text: string;
  italic?: boolean;
}

export type CitationStyleId = "apa" | "mla" | "chicago-author-date" | "chicago-note" | "ieee";

export interface CitationStyleInfo {
  id: CitationStyleId;
  name: string;
  /** "note" styles put citations in footnotes; "numeric" ones number sources. */
  kind: "author-date" | "note" | "numeric";
  /** Default bibliography title. */
  bibliographyTitle: string;
}

export const CITATION_STYLES: readonly CitationStyleInfo[] = [
  { id: "apa", name: "APA (7th edition)", kind: "author-date", bibliographyTitle: "References" },
  { id: "mla", name: "MLA (9th edition)", kind: "author-date", bibliographyTitle: "Works Cited" },
  { id: "chicago-author-date", name: "Chicago (17th edition, author-date)", kind: "author-date", bibliographyTitle: "References" },
  { id: "chicago-note", name: "Chicago (17th edition, notes and bibliography)", kind: "note", bibliographyTitle: "Bibliography" },
  { id: "ieee", name: "IEEE", kind: "numeric", bibliographyTitle: "References" },
];

export const CITATION_STYLE_IDS: readonly CitationStyleId[] = CITATION_STYLES.map((s) => s.id);

export const DEFAULT_CITATION_STYLE: CitationStyleId = "apa";

export function citationStyleInfo(id: string | null | undefined): CitationStyleInfo {
  return CITATION_STYLES.find((s) => s.id === id) ?? CITATION_STYLES[0];
}

/** A rendered citation. */
export interface RenderedCitation {
  /** Plain text as shown: "(Smith, 2020, p. 4)", "[3]", or a note's text. */
  text: string;
  /** With italics (notes can have italic titles). */
  runs: CitationRun[];
  /** Ids of the cited sources that do not exist. */
  missing: string[];
}

/** A rendered bibliography entry. */
export interface RenderedBibliographyEntry {
  id: string;
  /** "[3]" for numeric styles. */
  number?: string;
  runs: CitationRun[];
  text: string;
}

export interface CitationRenderResult {
  citations: RenderedCitation[];
  /** Cited sources (or all with `includeUncited`), in the style's order. */
  bibliography: RenderedBibliographyEntry[];
}

// ---- Text helpers ---------------------------------------------------------------------------

class Out {
  runs: CitationRun[] = [];
  add(text: string | undefined | null, italic = false): this {
    if (!text) return this;
    const last = this.runs[this.runs.length - 1];
    if (last && !!last.italic === italic) last.text += text;
    else this.runs.push(italic ? { text, italic: true } : { text });
    return this;
  }
  /** Adds punctuation unless the text already ends with a stop. */
  punct(p: string): this {
    const text = this.text();
    if (!text) return this;
    // "Title." or “Title.” already ends the sentence.
    if (p === "." && /[.?!][”’"]?$/.test(text)) return this;
    // American style: a full stop or comma goes inside closing quotes.
    const last = this.runs[this.runs.length - 1];
    if ((p === "." || p === ",") && last.text.endsWith("”")) {
      last.text = `${last.text.slice(0, -1)}${p}”`;
      return this;
    }
    return this.add(p);
  }
  text(): string {
    return this.runs.map((r) => r.text).join("");
  }
  append(other: Out): this {
    for (const r of other.runs) this.add(r.text, !!r.italic);
    return this;
  }
}

const str = (v: unknown): string => (v == null ? "" : String(v).trim());

function dashes(range: string): string {
  return range.replace(/\s*-{1,2}\s*/g, "–");
}

/** Text before a colon: the short title. */
function shortTitle(title: string): string {
  const short = title.split(/[:?.!]\s/)[0].trim();
  const words = short.split(/\s+/);
  return words.length > 4 ? words.slice(0, 4).join(" ") : short;
}

/** "Title." inside quotes, keeping a final ? or !. */
function quoted(title: string, punct: string): string {
  return /[?!]$/.test(title) ? `“${title}”` : `“${title}${punct}”`;
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const MLA_MONTHS = ["Jan.", "Feb.", "Mar.", "Apr.", "May", "June", "July", "Aug.", "Sept.", "Oct.", "Nov.", "Dec."];

function dateParts(date: CslDate | undefined): number[] {
  const parts = date?.["date-parts"]?.[0];
  if (parts?.length) return parts.map((p) => Number(p)).filter((n) => Number.isFinite(n));
  const raw = date?.raw ?? date?.literal;
  const m = raw?.match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?/);
  return m ? [m[1], m[2], m[3]].filter(Boolean).map(Number) : [];
}

function yearOf(item: CslItem): string {
  const [y] = dateParts(item.issued);
  if (y) return String(y);
  return item.issued?.literal ? str(item.issued.literal) : "";
}

/** Parses "2020", "2020-05" or "2020-05-01" into a CSL date. */
export function cslDateFromString(value: string): CslDate {
  const m = value.trim().match(/^(\d{4})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/);
  if (!m) return { literal: value.trim() };
  return { "date-parts": [[m[1], m[2], m[3]].filter(Boolean).map(Number)] };
}

/** A CSL date as "2020", "2020-05" or "2020-05-01". */
export function cslDateToString(date: CslDate | undefined): string {
  const parts = dateParts(date);
  if (!parts.length) return str(date?.literal);
  return parts.map((p, i) => (i ? String(p).padStart(2, "0") : String(p))).join("-");
}

// ---- Names ----------------------------------------------------------------------------------

function family(n: CslName): string {
  return str(n.literal) || str(n.family) || str(n.given);
}

function initials(given: string): string {
  return given
    .split(/\s+/)
    .filter(Boolean)
    .map((word) =>
      word
        .split("-")
        .map((part) => (/^[A-Z]\.$/.test(part) ? part : part ? `${part[0].toUpperCase()}.` : ""))
        .join("-"),
    )
    .join(" ");
}

/** "Smith, J. R." */
function apaName(n: CslName): string {
  if (n.literal || !n.given) return family(n);
  return `${family(n)}, ${initials(str(n.given))}`;
}

/** "Smith, John" */
function invertedName(n: CslName): string {
  if (n.literal || !n.given) return family(n);
  return `${family(n)}, ${str(n.given)}`;
}

/** "John Smith" */
function directName(n: CslName): string {
  if (n.literal || !n.given) return family(n);
  return `${str(n.given)} ${family(n)}`;
}

/** "J. R. Smith" */
function initialsFirst(n: CslName): string {
  if (n.literal || !n.given) return family(n);
  return `${initials(str(n.given))} ${family(n)}`;
}

/** "A, B, and C" */
function andList(names: string[], and = "and", serialComma = true): string {
  if (names.length <= 1) return names.join("");
  if (names.length === 2) return `${names[0]} ${and} ${names[1]}`;
  return `${names.slice(0, -1).join(", ")}${serialComma ? "," : ""} ${and} ${names[names.length - 1]}`;
}

function authorsOf(item: CslItem): CslName[] {
  return (item.author ?? []).filter((n) => family(n));
}

/** Families for in-text use: "Smith", "Smith & Jones", "Smith et al.". */
function inTextAuthors(item: CslItem, style: CitationStyleId): string {
  const names = authorsOf(item).map(family);
  if (!names.length) return "";
  if (style === "apa") {
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} & ${names[1]}`;
    return `${names[0]} et al.`;
  }
  if (style === "mla") {
    if (names.length === 1) return names[0];
    if (names.length === 2) return `${names[0]} and ${names[1]}`;
    return `${names[0]} et al.`;
  }
  // Chicago author-date: up to three named.
  if (names.length <= 3) return andList(names);
  return `${names[0]} et al.`;
}

/**
 * The authors as a sentence names them ("Smith", "Smith and Jones", "Smith
 * et al."), for narrative citations such as Pandoc's `@smith2020 says`;
 * the title when there are no authors.
 */
export function narrativeAuthors(item: CslItem, style: CitationStyleId = DEFAULT_CITATION_STYLE): string {
  const names = inTextAuthors(item, style === "ieee" || style === "chicago-note" ? "chicago-author-date" : style);
  return names.replace(" & ", " and ") || str(item.title);
}

/** A sort key: authors (or title), year, title. */
function sortKey(item: CslItem): string {
  const who = authorsOf(item).map((n) => `${family(n)} ${str(n.given)}`).join(" ") || str(item.title);
  return `${who.toLowerCase()}\u0000${yearOf(item)}\u0000${str(item.title).toLowerCase()}`;
}

// ---- Locators -------------------------------------------------------------------------------

const APA_LABELS: Record<CitationLocatorLabel, [string, string]> = {
  page: ["p.", "pp."],
  chapter: ["Chapter", "Chapters"],
  section: ["Section", "Sections"],
  paragraph: ["para.", "paras."],
  figure: ["Figure", "Figures"],
  line: ["line", "lines"],
  volume: ["Vol.", "Vols."],
};
const SHORT_LABELS: Record<CitationLocatorLabel, [string, string]> = {
  page: ["", ""],
  chapter: ["chap.", "chaps."],
  section: ["sec.", "secs."],
  paragraph: ["par.", "pars."],
  figure: ["fig.", "figs."],
  line: ["line", "lines"],
  volume: ["vol.", "vols."],
};
const IEEE_LABELS: Record<CitationLocatorLabel, [string, string]> = {
  page: ["p.", "pp."],
  chapter: ["Ch.", "Chs."],
  section: ["Sec.", "Secs."],
  paragraph: ["para.", "paras."],
  figure: ["Fig.", "Figs."],
  line: ["l.", "ll."],
  volume: ["vol.", "vols."],
};

function locatorText(cite: CiteItem, table: Record<CitationLocatorLabel, [string, string]>): string {
  const loc = str(cite.locator);
  if (!loc) return "";
  const plural = /[-–,&]|\band\b/.test(loc);
  const label = table[cite.label ?? "page"]?.[plural ? 1 : 0] ?? "";
  return label ? `${label} ${dashes(loc)}` : dashes(loc);
}

// ---- Bibliography entries -------------------------------------------------------------------

const CONTAINED = new Set(["article-journal", "article-magazine", "article-newspaper", "chapter", "paper-conference", "entry-encyclopedia", "entry-dictionary", "webpage", "post", "post-weblog"]);
const isArticle = (t: string) => t.startsWith("article");
const isChapter = (t: string) => t === "chapter" || t === "paper-conference" || t.startsWith("entry");

function doiUrl(doi: string): string {
  return /^https?:\/\//.test(doi) ? doi : `https://doi.org/${doi.replace(/^doi:\s*/i, "")}`;
}

function ordinalEdition(edition: string): string {
  if (!/^\d+$/.test(edition)) return edition;
  const n = Number(edition);
  const suffix = n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th";
  return `${n}${suffix}`;
}

function apaEntry(item: CslItem, yearSuffix: string): Out {
  const out = new Out();
  const authors = authorsOf(item).map(apaName);
  const title = str(item.title);
  const italicTitle = !CONTAINED.has(item.type) || item.type === "webpage";
  const titleOut = (o: Out) => {
    o.add(title, italicTitle && !isArticle(item.type) && !isChapter(item.type));
    const ed = str(item.edition);
    if (ed && !isArticle(item.type)) o.add(` (${ordinalEdition(ed)} ed.)`);
    if (item.genre && !isArticle(item.type)) o.add(` [${str(item.genre)}]`);
    o.punct(".");
  };
  if (authors.length) {
    let names: string;
    if (authors.length === 1) names = authors[0];
    else if (authors.length <= 20) names = `${authors.slice(0, -1).join(", ")}, & ${authors[authors.length - 1]}`;
    else names = `${authors.slice(0, 19).join(", ")}, . . . ${authors[authors.length - 1]}`;
    out.add(names).punct(".");
  } else if (title) {
    titleOut(out);
  }
  const [y, m, d] = dateParts(item.issued);
  let date = y ? String(y) : "n.d.";
  if (y && yearSuffix) date += yearSuffix;
  else if (!y && yearSuffix) date += `-${yearSuffix}`;
  if (y && m && (item.type === "webpage" || item.type === "article-magazine" || item.type === "article-newspaper" || item.type.startsWith("post"))) {
    date += `, ${MONTHS[m - 1]}${d ? ` ${d}` : ""}`;
  }
  out.add(` (${date}).`);
  if (authors.length && title) {
    out.add(" ");
    titleOut(out);
  }
  const container = str(item["container-title"]);
  if (isArticle(item.type)) {
    if (container) {
      out.add(" ").add(container, true);
      const vol = str(item.volume);
      if (vol) out.add(", ").add(vol, true);
      if (str(item.issue)) out.add(`(${str(item.issue)})`);
      if (str(item.page)) out.add(`, ${dashes(str(item.page))}`);
      out.punct(".");
    }
  } else if (isChapter(item.type)) {
    const editors = (item.editor ?? []).filter((n) => family(n)).map(initialsFirst);
    if (container || editors.length) {
      out.add(" In ");
      if (editors.length) out.add(`${editors.length > 2 ? `${editors.slice(0, -1).join(", ")}, & ${editors[editors.length - 1]}` : editors.join(" & ")} (${editors.length > 1 ? "Eds." : "Ed."}), `);
      out.add(container, true);
      if (str(item.page)) out.add(` (pp. ${dashes(str(item.page))})`);
      out.punct(".");
    }
    if (str(item.publisher)) out.add(` ${str(item.publisher)}`).punct(".");
  } else if (item.type === "webpage") {
    if (container && container !== authors.join("")) out.add(` ${container}`).punct(".");
  } else if (str(item.publisher)) {
    out.add(` ${str(item.publisher)}`).punct(".");
  }
  if (str(item.DOI)) out.add(` ${doiUrl(str(item.DOI))}`);
  else if (str(item.URL)) out.add(` ${str(item.URL)}`);
  return out;
}

function mlaEntry(item: CslItem): Out {
  const out = new Out();
  const authors = authorsOf(item);
  if (authors.length === 1) out.add(invertedName(authors[0]));
  else if (authors.length === 2) out.add(`${invertedName(authors[0])}, and ${directName(authors[1])}`);
  else if (authors.length > 2) out.add(`${invertedName(authors[0])}, et al`);
  if (authors.length) out.punct(".");
  const title = str(item.title);
  if (title) {
    if (out.runs.length) out.add(" ");
    if (CONTAINED.has(item.type)) out.add(quoted(title, "."));
    else out.add(title, true).punct(".");
  }
  const parts: Out[] = [];
  const container = str(item["container-title"]);
  if (container && CONTAINED.has(item.type)) parts.push(new Out().add(container, true));
  const editors = (item.editor ?? []).filter((n) => family(n)).map(directName);
  if (editors.length && isChapter(item.type)) parts.push(new Out().add(`edited by ${andList(editors)}`));
  if (str(item.edition)) parts.push(new Out().add(`${ordinalEdition(str(item.edition))} ed.`));
  if (str(item.volume)) parts.push(new Out().add(`vol. ${str(item.volume)}`));
  if (str(item.issue)) parts.push(new Out().add(`no. ${str(item.issue)}`));
  if (str(item.publisher) && !isArticle(item.type)) parts.push(new Out().add(str(item.publisher)));
  const [y, m, d] = dateParts(item.issued);
  if (y) parts.push(new Out().add(m ? `${d ? `${d} ` : ""}${MLA_MONTHS[m - 1]} ${y}` : String(y)));
  if (str(item.page)) parts.push(new Out().add(`${/[-–,]/.test(str(item.page)) ? "pp." : "p."} ${dashes(str(item.page))}`));
  if (str(item.DOI)) parts.push(new Out().add(doiUrl(str(item.DOI))));
  else if (str(item.URL)) parts.push(new Out().add(str(item.URL).replace(/^https?:\/\//, "")));
  if (parts.length) {
    if (out.runs.length) out.add(" ");
    parts.forEach((p, i) => {
      if (i) out.add(", ");
      out.append(p);
    });
    out.punct(".");
  }
  return out;
}

/** Chicago bibliography names: first inverted, the rest direct; seven then et al. past ten. */
function chicagoBibNames(item: CslItem): string {
  const authors = authorsOf(item);
  if (!authors.length) return "";
  const shown = authors.length > 10 ? authors.slice(0, 7) : authors;
  const names = shown.map((n, i) => (i === 0 ? invertedName(n) : directName(n)));
  if (authors.length > 10) return `${names.join(", ")}, et al`;
  if (names.length === 2) return `${names[0]}, and ${names[1]}`;
  return andList(names);
}

function chicagoPublication(item: CslItem): string {
  const place = str(item["publisher-place"]);
  const publisher = str(item.publisher);
  return place && publisher ? `${place}: ${publisher}` : publisher || place;
}

function chicagoEntry(item: CslItem, mode: "author-date" | "note", yearSuffix: string): Out {
  const out = new Out();
  const names = chicagoBibNames(item);
  const title = str(item.title);
  const year = (yearOf(item) || "n.d.") + yearSuffix;
  const titleOut = () => {
    if (CONTAINED.has(item.type)) out.add(quoted(title, "."));
    else out.add(title, true).punct(".");
  };
  if (names) out.add(names).punct(".");
  else if (title) titleOut();
  if (mode === "author-date") out.add(` ${year}.`);
  if (names && title) {
    out.add(" ");
    titleOut();
  }
  const container = str(item["container-title"]);
  if (isArticle(item.type)) {
    if (container) {
      out.add(" ").add(container, true);
      if (str(item.volume)) out.add(` ${str(item.volume)}`);
      if (mode === "note") {
        if (str(item.issue)) out.add(`, no. ${str(item.issue)}`);
        out.add(` (${year})`);
      } else if (str(item.issue)) out.add(` (${str(item.issue)})`);
      if (str(item.page)) out.add(`: ${dashes(str(item.page))}`);
      out.punct(".");
    }
  } else {
    if (isChapter(item.type) && container) {
      out.add(" In ").add(container, true);
      const editors = (item.editor ?? []).filter((n) => family(n)).map(directName);
      if (editors.length) out.add(`, edited by ${andList(editors)}`);
      if (str(item.page)) out.add(`, ${dashes(str(item.page))}`);
      out.punct(".");
    } else if (item.type === "webpage" && container) {
      out.add(` ${container}`).punct(".");
    }
    if (str(item.edition)) out.add(` ${ordinalEdition(str(item.edition))} ed.`);
    const pub = chicagoPublication(item);
    if (pub) out.add(` ${pub}${mode === "note" ? `, ${year}` : ""}.`);
    else if (mode === "note" && item.type !== "webpage") out.add(` ${year}.`);
  }
  if (str(item.DOI)) out.add(` ${doiUrl(str(item.DOI))}`).punct(".");
  else if (str(item.URL)) out.add(` ${str(item.URL)}`).punct(".");
  return out;
}

function ieeeEntry(item: CslItem): Out {
  const out = new Out();
  const authors = authorsOf(item).map(initialsFirst);
  const names = authors.length > 6 ? `${authors[0]} et al.` : andList(authors);
  if (names) out.add(`${names}, `);
  const title = str(item.title);
  const container = str(item["container-title"]);
  const tail: string[] = [];
  if (CONTAINED.has(item.type)) {
    out.add(`“${title},”`);
    if (container) {
      out.add(isChapter(item.type) ? " in " : " ");
      out.add(container, true);
    }
    if (str(item.volume)) tail.push(`vol. ${str(item.volume)}`);
    if (str(item.issue)) tail.push(`no. ${str(item.issue)}`);
    if (str(item.page)) tail.push(`${/[-–,]/.test(str(item.page)) ? "pp." : "p."} ${dashes(str(item.page))}`);
    if (!isArticle(item.type) && chicagoPublication(item)) tail.push(chicagoPublication(item));
    const [y, m] = dateParts(item.issued);
    if (y) tail.push(m ? `${MLA_MONTHS[m - 1]} ${y}` : String(y));
    if (tail.length) out.add(`, ${tail.join(", ")}`);
  } else {
    out.add(title, true);
    if (str(item.edition)) out.add(`, ${ordinalEdition(str(item.edition))} ed`);
    const pub = chicagoPublication(item);
    const year = yearOf(item);
    out.add(pub || year ? `. ${[pub, year].filter(Boolean).join(", ")}` : "");
  }
  out.punct(".");
  if (str(item.DOI)) out.add(` doi: ${str(item.DOI).replace(/^https?:\/\/(dx\.)?doi\.org\//, "")}.`);
  else if (str(item.URL)) out.add(` [Online]. Available: ${str(item.URL)}`);
  return out;
}

// ---- Citations ------------------------------------------------------------------------------

function withAffixes(cite: CiteItem, body: string): string {
  return [str(cite.prefix), body, ""].filter(Boolean).join(" ") + (str(cite.suffix) ? `${body ? ", " : ""}${str(cite.suffix)}` : "");
}

function authorDateCite(item: CslItem | undefined, cite: CiteItem, style: "apa" | "chicago-author-date", suppressAuthor: boolean, suffix: string): string {
  if (!item) return withAffixes(cite, `${cite.id}?`);
  const who = suppressAuthor ? "" : inTextAuthors(item, style) || (item.title ? (CONTAINED.has(item.type) ? `“${shortTitle(str(item.title))}”` : shortTitle(str(item.title))) : "");
  const year = (yearOf(item) || "n.d.") + suffix;
  const loc = locatorText(cite, style === "apa" ? APA_LABELS : SHORT_LABELS);
  const body = style === "apa" ? [who, year, loc].filter(Boolean).join(", ") : `${[who, year].filter(Boolean).join(" ")}${loc ? `, ${loc}` : ""}`;
  return withAffixes(cite, body);
}

function mlaCite(item: CslItem | undefined, cite: CiteItem, suppressAuthor: boolean): string {
  if (!item) return withAffixes(cite, `${cite.id}?`);
  const who = suppressAuthor ? "" : inTextAuthors(item, "mla") || (item.title ? (CONTAINED.has(item.type) ? `“${shortTitle(str(item.title))}”` : shortTitle(str(item.title))) : "");
  const loc = locatorText(cite, SHORT_LABELS);
  // Without a page, a narrative citation would be empty: keep the author.
  const name = who || (loc ? "" : inTextAuthors(item, "mla") || shortTitle(str(item.title)));
  return withAffixes(cite, [name, loc].filter(Boolean).join(" "));
}

/** A Chicago note (full the first time a source is cited, short after). */
function chicagoNote(item: CslItem | undefined, cite: CiteItem, first: boolean): Out {
  const out = new Out();
  if (str(cite.prefix)) out.add(`${str(cite.prefix)} `);
  if (!item) return out.add(`${cite.id}?`);
  const authors = authorsOf(item);
  const title = str(item.title);
  const loc = locatorText(cite, SHORT_LABELS);
  const titleOut = (t: string, punctInside: boolean) => {
    if (CONTAINED.has(item.type)) out.add(punctInside ? quoted(t, ",") : `“${t}”`);
    else out.add(t, true);
  };
  if (!first) {
    const names = authors.map(family);
    const who = names.length > 3 ? `${names[0]} et al.` : andList(names);
    if (who) out.add(`${who}, `);
    titleOut(shortTitle(title), !!loc);
    if (loc) out.add(` ${loc}`);
  } else {
    const names = authors.map(directName);
    const who = names.length > 3 ? `${names[0]} et al.` : andList(names);
    if (who) out.add(`${who}, `);
    const container = str(item["container-title"]);
    const year = yearOf(item) || "n.d.";
    if (isArticle(item.type)) {
      titleOut(title, true);
      if (container) {
        out.add(" ").add(container, true);
        if (str(item.volume)) out.add(` ${str(item.volume)}`);
        if (str(item.issue)) out.add(`, no. ${str(item.issue)}`);
        out.add(` (${year})`);
        if (loc) out.add(`: ${loc}`);
      } else if (loc) out.add(` ${loc}`);
    } else if (item.type === "webpage") {
      titleOut(title, !!container || !!loc);
      if (container) out.add(` ${container}`);
      if (loc) out.add(`, ${loc}`);
    } else {
      titleOut(title, isChapter(item.type));
      if (isChapter(item.type) && container) {
        out.add(" in ").add(container, true);
        const editors = (item.editor ?? []).filter((n) => family(n)).map(directName);
        if (editors.length) out.add(`, ed. ${andList(editors)}`);
      }
      const pub = chicagoPublication(item);
      out.add(` (${[pub, year].filter(Boolean).join(", ")})`);
      if (loc) out.add(`, ${loc}`);
    }
    if (str(item.DOI)) out.add(`, ${doiUrl(str(item.DOI))}`);
    else if (str(item.URL) && item.type === "webpage") out.add(`, ${str(item.URL)}`);
  }
  if (str(cite.suffix)) out.add(`, ${str(cite.suffix)}`);
  return out;
}

/**
 * Formats every citation of a document, in reading order, and its
 * bibliography. Whole-document so that numbering (IEEE), "2020a" / "2020b"
 * disambiguation and first / later notes (Chicago) come out right.
 */
export function renderCitations(
  sources: readonly CslItem[],
  citations: readonly CitationInput[],
  styleId: CitationStyleId,
  options: { includeUncited?: boolean } = {},
): CitationRenderResult {
  const style = citationStyleInfo(styleId).id;
  const byId = new Map(sources.map((s) => [s.id, s]));
  const citedOrder: string[] = [];
  for (const c of citations) for (const it of c.items) if (byId.has(it.id) && !citedOrder.includes(it.id)) citedOrder.push(it.id);
  const listed = options.includeUncited ? [...citedOrder, ...sources.map((s) => s.id).filter((id) => !citedOrder.includes(id))] : citedOrder;
  const items = listed.map((id) => byId.get(id)!);

  // "2020a", "2020b" for the same authors and year (author-date styles).
  const suffixes = new Map<string, string>();
  if (style === "apa" || style === "chicago-author-date") {
    const groups = new Map<string, CslItem[]>();
    for (const item of items) {
      const key = `${authorsOf(item).map(family).join("|").toLowerCase() || str(item.title).toLowerCase()}\u0000${yearOf(item)}`;
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    for (const group of groups.values()) {
      if (group.length < 2) continue;
      [...group].sort((a, b) => str(a.title).localeCompare(str(b.title))).forEach((item, i) => suffixes.set(item.id, String.fromCharCode(97 + i)));
    }
  }

  const numbers = new Map<string, number>();
  if (style === "ieee") items.forEach((item, i) => numbers.set(item.id, i + 1));

  const seenInNotes = new Set<string>();
  const rendered: RenderedCitation[] = citations.map((c) => {
    const missing = c.items.filter((it) => !byId.has(it.id)).map((it) => it.id);
    let out: Out;
    if (style === "ieee") {
      const parts = c.items.map((it) => {
        const n = numbers.get(it.id);
        const loc = locatorText(it, IEEE_LABELS);
        return withAffixes(it, `[${n ?? "?"}${loc ? `, ${loc}` : ""}]`);
      });
      out = new Out().add(parts.join(", "));
    } else if (style === "chicago-note") {
      out = new Out();
      c.items.forEach((it, i) => {
        if (i) out.add("; ");
        out.append(chicagoNote(byId.get(it.id), it, !seenInNotes.has(it.id)));
        if (c.inNote !== false) seenInNotes.add(it.id);
      });
      if (!c.inNote) {
        // A note citation outside a footnote reads as an inline parenthetical.
        const inner = out;
        out = new Out().add("(").append(inner).add(")");
      } else out.punct(".");
    } else if (style === "mla") {
      out = new Out().add(`(${c.items.map((it) => mlaCite(byId.get(it.id), it, !!c.suppressAuthor)).join("; ")})`);
    } else {
      const ordered = style === "apa" ? [...c.items].sort((a, b) => sortKey(byId.get(a.id) ?? ({ id: a.id, type: "" } as CslItem)).localeCompare(sortKey(byId.get(b.id) ?? ({ id: b.id, type: "" } as CslItem)))) : c.items;
      out = new Out().add(`(${ordered.map((it) => authorDateCite(byId.get(it.id), it, style, !!c.suppressAuthor, suffixes.get(it.id) ?? "")).join("; ")})`);
    }
    return { text: out.text(), runs: out.runs, missing };
  });

  const sorted = style === "ieee" ? items : [...items].sort((a, b) => sortKey(a).localeCompare(sortKey(b)) || (suffixes.get(a.id) ?? "").localeCompare(suffixes.get(b.id) ?? ""));
  const bibliography = sorted.map((item): RenderedBibliographyEntry => {
    let out: Out;
    if (style === "apa") out = apaEntry(item, suffixes.get(item.id) ?? "");
    else if (style === "mla") out = mlaEntry(item);
    else if (style === "chicago-author-date") out = chicagoEntry(item, "author-date", suffixes.get(item.id) ?? "");
    else if (style === "chicago-note") out = chicagoEntry(item, "note", "");
    else out = ieeeEntry(item);
    const number = style === "ieee" ? `[${numbers.get(item.id)}]` : undefined;
    return { id: item.id, ...(number ? { number } : {}), runs: out.runs, text: out.text() };
  });
  return { citations: rendered, bibliography };
}

/** "Smith 2020", for pickers and agent listings. */
export function describeSource(item: CslItem): string {
  const who = authorsOf(item).map(family);
  const names = who.length > 2 ? `${who[0]} et al.` : who.join(" & ");
  return [names, yearOf(item), str(item.title)].filter(Boolean).join(" · ");
}

/** A citation key from the first author and year ("smith2020"), unique among `taken`. */
export function suggestSourceId(item: Partial<CslItem>, taken: ReadonlySet<string>): string {
  const first = (item.author ?? []).find((n) => family(n));
  const base =
    ((first ? family(first) : str(item.title).split(/\s+/)[0]) || "source")
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "") + yearOf(item as CslItem);
  const key = base || "source";
  if (!taken.has(key)) return key;
  for (let i = 0; i < 26 * 26; i++) {
    const s = i < 26 ? String.fromCharCode(97 + i) : `${String.fromCharCode(97 + Math.floor(i / 26) - 1)}${String.fromCharCode(97 + (i % 26))}`;
    if (!taken.has(key + s)) return key + s;
  }
  return `${key}-${Date.now().toString(36)}`;
}

/** Turns citations into Pandoc Markdown: `[see @smith2020, p. 4; @lee2019]`, `[-@smith2020]`. */
export function pandocCitation(citation: CitationInput): string {
  const parts = citation.items.map((it) => {
    const loc = str(it.locator);
    const label = it.label && it.label !== "page" ? `${SHORT_LABELS[it.label][0]} ` : "p. ";
    return [str(it.prefix), `${citation.suppressAuthor ? "-" : ""}@${it.id}${loc ? `, ${label}${loc}` : ""}${str(it.suffix) ? ` ${str(it.suffix)}` : ""}`].filter(Boolean).join(" ");
  });
  return `[${parts.join("; ")}]`;
}
