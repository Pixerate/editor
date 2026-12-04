import {
  narrativeAuthors,
  type CitationLocatorLabel,
  type CitationStyleId,
  type CiteItem,
  type CslItem,
} from "./citation-styles";

/**
 * Reading Pandoc citations back from Markdown (#1036): `[@key]`,
 * `[@key, p. 12]`, `[see @a, chap. 2; @b for more]`, `[-@key]` and the
 * narrative `@key` (optionally `@key [p. 12]`). The counterpart of
 * `pandocCitation`, which writes them.
 *
 * A bracketed group becomes a citation only when every key names a known
 * source; otherwise it stays as text and its unknown keys are reported. A bare
 * `@key` is read only for a known source (anything else, like a mention or a
 * handle, is left alone and not reported). A narrative `@key` becomes the
 * authors' names followed by a citation without the author ("Smith (2020)"),
 * which Pandoc writes as `Smith [-@smith2020]`.
 *
 * Dependency-free: no TipTap or ProseMirror.
 */

/** One Pandoc citation found in text. */
export interface PandocCitationMatch {
  /** Offsets in the text (`to` exclusive). */
  from: number;
  to: number;
  /** The citation as written. */
  text: string;
  items: CiteItem[];
  suppressAuthor: boolean;
  /** The narrative form (`@key says`): the sentence names the authors. */
  narrative: boolean;
  /** Cited keys that are not known sources. A match with any is not converted. */
  unknown: string[];
}

/** What reading Pandoc citations did. */
export interface PandocCitationReport {
  /** Citations converted. */
  citations: number;
  /** Keys cited in brackets that are not sources, in order of first use. */
  unknownKeys: string[];
  /** Bracketed citations left as text, with their unknown keys. */
  unconverted: Array<{ text: string; unknown: string[] }>;
}

export interface FindPandocCitationsOptions {
  /**
   * Source ids that can be cited. Omit to accept every key in brackets; a
   * narrative `@key` is read only for a known source.
   */
  knownIds?: Iterable<string> | null;
}

// Pandoc keys: a letter, digit or `_`, then those and internal punctuation; or `{anything}`.
const KEY = /^(?:\{([^{}]+)\}|([A-Za-z0-9_](?:[A-Za-z0-9_:.#$%&+?<>~/-]*[A-Za-z0-9_])?))/;
const WORD = /[\p{L}\p{N}_]/u;

const LABELS: Record<string, CitationLocatorLabel> = {};
for (const [label, words] of Object.entries({
  page: ["p", "pp", "page", "pages", "pg", "pgs"],
  chapter: ["chap", "chaps", "ch", "chs", "chapter", "chapters"],
  section: ["sec", "secs", "section", "sections", "§", "§§"],
  paragraph: ["par", "pars", "para", "paras", "paragraph", "paragraphs", "¶", "¶¶"],
  figure: ["fig", "figs", "figure", "figures"],
  line: ["l", "ll", "line", "lines"],
  volume: ["vol", "vols", "volume", "volumes", "v", "vv"],
} as Record<CitationLocatorLabel, string[]>)) {
  for (const w of words) LABELS[w] = label as CitationLocatorLabel;
}

const NUMBER = "[0-9A-Za-z]*\\d[0-9A-Za-z]*";
const RANGE = `${NUMBER}(?:\\s*[-–—]\\s*${NUMBER})?`;
const NUMERIC_LOCATOR = new RegExp(`^(?:${RANGE})(?:\\s*,\\s*${RANGE})*(?=$|[\\s,;])`);
const ROMAN_LOCATOR = /^[ivxlcdm]+(?:\s*[-–—]\s*[ivxlcdm]+)?(?=$|[\s,;])/i;

/** Locator, label and suffix from the text after a key (`, p. 4 for a review`). */
function parseAfterKey(rest: string): Pick<CiteItem, "locator" | "label" | "suffix"> {
  let s = rest.trim();
  if (!s.startsWith(",")) return s ? { suffix: s } : {};
  s = s.slice(1).trim();
  let label: CitationLocatorLabel | undefined;
  let afterLabel = s;
  const word = /^([A-Za-z§¶]+)\.?\s*/.exec(s);
  if (word && LABELS[word[1].toLowerCase()]) {
    label = LABELS[word[1].toLowerCase()];
    afterLabel = s.slice(word[0].length);
  }
  const locBraced = /^\{([^{}]*)\}/.exec(afterLabel);
  const locMatch = locBraced ?? NUMERIC_LOCATOR.exec(afterLabel) ?? (label ? ROMAN_LOCATOR.exec(afterLabel) : null);
  if (!locMatch) return s ? { suffix: s } : {};
  const locator = (locBraced ? locBraced[1] : locMatch[0]).trim();
  const suffix = afterLabel.slice(locMatch[0].length).trim().replace(/^,\s*/, "");
  return {
    locator,
    ...(label && label !== "page" ? { label } : {}),
    ...(suffix ? { suffix } : {}),
  };
}

/** The items of a bracketed group's content, or null when it is not a citation. */
function parseGroup(content: string): { items: CiteItem[]; suppressAuthor: boolean } | null {
  if (!content.includes("@")) return null;
  const items: CiteItem[] = [];
  let suppressAuthor = false;
  const parts = content.split(";");
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i];
    // The key: the first `@` not inside a word (so e-mail addresses are prefix text).
    let at = -1;
    for (let j = 0; j < part.length; j++) {
      if (part[j] === "@" && (j === 0 || !WORD.test(part[j - 1]))) {
        at = j;
        break;
      }
    }
    if (at < 0) return null;
    const key = KEY.exec(part.slice(at + 1));
    if (!key) return null;
    let prefix = part.slice(0, at);
    // `-@key`: the dash right before the key, at the start or after a space.
    if (prefix.endsWith("-") && (prefix.length === 1 || /\s/.test(prefix[prefix.length - 2]))) {
      prefix = prefix.slice(0, -1);
      if (i === 0) suppressAuthor = true;
    }
    const id = (key[1] ?? key[2]).trim();
    const after = parseAfterKey(part.slice(at + 1 + key[0].length));
    const item: CiteItem = { id };
    if (prefix.trim()) item.prefix = prefix.trim();
    Object.assign(item, after);
    items.push(item);
  }
  return items.length ? { items, suppressAuthor } : null;
}

/** The bracketed group around `pos` (`[` … `]` with no brackets between), if any. */
function enclosingGroup(text: string, pos: number): { from: number; to: number } | null {
  let open = -1;
  for (let i = pos - 1; i >= 0; i--) {
    if (text[i] === "]") return null;
    if (text[i] === "[") {
      open = i;
      break;
    }
  }
  if (open < 0) return null;
  for (let i = pos; i < text.length; i++) {
    if (text[i] === "[") return null;
    if (text[i] === "]") return { from: open, to: i + 1 };
  }
  return null;
}

const isEscaped = (text: string, pos: number) => {
  let n = 0;
  for (let i = pos - 1; i >= 0 && text[i] === "\\"; i--) n++;
  return n % 2 === 1;
};

/**
 * The Pandoc citation starting at `pos` (a `[` or `@`), or null. Narrative
 * `@key` matches only known sources; bracketed groups match with unknown keys
 * listed in `unknown`.
 */
export function matchPandocCitationAt(text: string, pos: number, known: ReadonlySet<string> | null): PandocCitationMatch | null {
  const ch = text[pos];
  if (isEscaped(text, pos)) return null;
  if (ch === "[") {
    if (pos > 0 && (text[pos - 1] === "!" || text[pos - 1] === "]")) return null;
    let close = -1;
    for (let i = pos + 1; i < text.length; i++) {
      if (text[i] === "[") return null;
      if (text[i] === "]" && !isEscaped(text, i)) {
        close = i;
        break;
      }
    }
    if (close < 0) return null;
    // `[text](url)`, `[text][ref]` and `[ref]: url` are links.
    const next = text[close + 1];
    if (next === "(" || next === "[" || next === ":") return null;
    const group = parseGroup(text.slice(pos + 1, close));
    if (!group) return null;
    const unknown = known ? [...new Set(group.items.map((it) => it.id).filter((id) => !known.has(id)))] : [];
    return { from: pos, to: close + 1, text: text.slice(pos, close + 1), ...group, narrative: false, unknown };
  }
  if (ch === "@") {
    if (pos > 0 && WORD.test(text[pos - 1])) return null;
    const key = KEY.exec(text.slice(pos + 1));
    if (!key) return null;
    const id = (key[1] ?? key[2]).trim();
    if (!known?.has(id)) return null;
    // Inside a bracketed group that is a citation: the group is the match.
    const group = enclosingGroup(text, pos);
    if (group && parseGroup(text.slice(group.from + 1, group.to - 1))) return null;
    let to = pos + 1 + key[0].length;
    const item: CiteItem = { id };
    // `@key [p. 4]`: a locator and suffix in brackets right after.
    const locator = /^ ?\[([^\[\]@]*)\]/.exec(text.slice(to));
    if (locator && text[to + locator[0].length] !== "(") {
      Object.assign(item, parseAfterKey(`, ${locator[1]}`));
      to += locator[0].length;
    }
    return { from: pos, to, text: text.slice(pos, to), items: [item], suppressAuthor: false, narrative: true, unknown: [] };
  }
  return null;
}

/** Every Pandoc citation in `text`, in order, without overlaps. */
export function findPandocCitations(text: string, options: FindPandocCitationsOptions = {}): PandocCitationMatch[] {
  const known = options.knownIds ? new Set(options.knownIds) : null;
  const out: PandocCitationMatch[] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== "[" && text[i] !== "@") continue;
    const match = matchPandocCitationAt(text, i, known);
    if (!match) continue;
    out.push(match);
    i = match.to - 1;
  }
  return out;
}

/** An empty report, to fill while reading. */
export function emptyPandocCitationReport(): PandocCitationReport {
  return { citations: 0, unknownKeys: [], unconverted: [] };
}

/** Records a match in a report (converted, or left as text with its unknown keys). */
export function recordPandocCitation(report: PandocCitationReport, match: PandocCitationMatch): void {
  if (!match.unknown.length) {
    report.citations++;
    return;
  }
  report.unconverted.push({ text: match.text, unknown: match.unknown });
  for (const key of match.unknown) if (!report.unknownKeys.includes(key)) report.unknownKeys.push(key);
}

/** The authors a narrative citation names, from its source. */
export function narrativeCitationText(match: PandocCitationMatch, sources: ReadonlyMap<string, CslItem>, style?: CitationStyleId): string {
  const source = sources.get(match.items[0]?.id ?? "");
  return source ? narrativeAuthors(source, style) : "";
}

const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** What the Markdown citation rule reads: the sources that can be cited, the style and a report to fill. */
export interface MarkdownCitationEnv {
  sources: readonly CslItem[];
  style?: CitationStyleId;
  report?: PandocCitationReport;
}

/**
 * The HTML the `citation` node parses, for a converted match: a narrative
 * citation is the authors' names, a space and a citation without the author.
 * Each citation carries its sources (`data-sources`), so loading the HTML
 * into a fresh document brings them back.
 */
export function pandocCitationHtml(match: PandocCitationMatch, env: MarkdownCitationEnv): string {
  const byId = new Map(env.sources.map((s) => [s.id, s]));
  const sources = match.items.map((it) => byId.get(it.id)).filter(Boolean);
  const suppressAuthor = match.suppressAuthor || match.narrative;
  const names = match.narrative ? narrativeCitationText(match, byId, env.style) : "";
  const attrs = [
    'data-type="citation"',
    `data-items="${escapeHtml(JSON.stringify(match.items))}"`,
    ...(suppressAuthor ? ['data-suppress-author="true"'] : []),
    ...(sources.length ? [`data-sources="${escapeHtml(JSON.stringify(sources))}"`] : []),
  ];
  return `${names ? `${escapeHtml(names)} ` : ""}<span ${attrs.join(" ")}>${escapeHtml(match.text)}</span>`;
}

const installed = new WeakSet<object>();

/**
 * A markdown-it plugin that reads Pandoc citations of known sources into the
 * HTML of `citation` nodes. The sources come from `env.pixerateCitations`
 * (`md.render(src, { pixerateCitations })`) or from
 * `md.pixerateCitations` (set before each parse); without either, it does
 * nothing.
 */
export function citationsMarkdownIt(md: any): void {
  if (installed.has(md)) return;
  installed.add(md);
  md.inline.ruler.before("link", "pixerate_citation", (state: any, silent: boolean) => {
    const ch = state.src[state.pos];
    if (ch !== "[" && ch !== "@") return false;
    const env: MarkdownCitationEnv | undefined = state.env?.pixerateCitations ?? state.md.pixerateCitations;
    if (!env?.sources?.length) return false;
    const known = new Set(env.sources.map((s) => s.id));
    const match = matchPandocCitationAt(state.src, state.pos, known);
    if (!match) return false;
    if (match.unknown.length) {
      // Left as text (the link rule and plain text take it); reported once.
      if (!silent && env.report) recordPandocCitation(env.report, match);
      return false;
    }
    if (!silent) {
      const token = state.push("pixerate_citation", "span", 0);
      token.meta = { match };
      if (env.report) recordPandocCitation(env.report, match);
    }
    state.pos = match.to;
    return true;
  });
  md.renderer.rules.pixerate_citation = (tokens: any[], idx: number, _options: unknown, env: any) => {
    const citations: MarkdownCitationEnv | undefined = env?.pixerateCitations ?? md.pixerateCitations;
    return pandocCitationHtml(tokens[idx].meta.match, citations ?? { sources: [] });
  };
}
