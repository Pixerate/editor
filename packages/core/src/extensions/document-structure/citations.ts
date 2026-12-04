import { Extension, Node } from "@tiptap/core";
import type { Node as ProsemirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { safeMergeAttributes } from "../safe-merge-attributes";
import {
  citationStyleInfo,
  DEFAULT_CITATION_STYLE,
  pandocCitation,
  renderCitations,
  type CitationInput,
  type CitationRun,
  type CitationStyleId,
  type CiteItem,
  type CslItem,
  type RenderedBibliographyEntry,
} from "./citation-styles";
import {
  citationsMarkdownIt,
  emptyPandocCitationReport,
  findPandocCitations,
  narrativeCitationText,
  type PandocCitationMatch,
  type PandocCitationReport,
} from "./citation-markdown";
import { syncFootnotes } from "./footnotes";
import { generateStructureId, STRUCTURE_PRIORITY, syncInitialContent, transactionsInsert } from "./utils";

/**
 * Citations and a bibliography (#575). Sources are CSL-JSON items kept on the
 * document (`doc.attrs.citationSources`, saved in the document JSON) with the
 * chosen style (`doc.attrs.citationStyle`). A `citation` inline node cites one
 * or more sources with locators; a `bibliography` block lists them. Both are
 * re-rendered on every change, so switching style is one step.
 *
 * In a note style (Chicago notes) citations live in footnotes: inserting a
 * citation adds a footnote holding it, and switching between note and
 * author-date styles moves citations in and out of footnotes. That needs the
 * footnotes extension; without it note citations read inline in parentheses.
 *
 * HTML has no document attributes, so each citation also carries copies of
 * its sources and the style (`data-sources`, `data-style`), and a bibliography
 * carries every source: pasting or reloading HTML brings them back.
 */

export const CITATION = "citation";
export const BIBLIOGRAPHY = "bibliography";
const FOOTNOTE_REFERENCE = "footnoteReference";
const FOOTNOTE = "footnote";
const FOOTNOTES = "footnotes";

export const citationsPluginKey = new PluginKey("citations");

export interface InsertCitationOptions {
  items: CiteItem[];
  suppressAuthor?: boolean;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    citations: {
      /** Adds a source (or replaces the one with its id). */
      addSource: (source: CslItem) => ReturnType;
      /** Removes a source. Citations to it show as missing. */
      removeSource: (id: string) => ReturnType;
      /** Switches the citation style; moves citations into or out of footnotes as the style needs. */
      setCitationStyle: (style: CitationStyleId) => ReturnType;
      /** Cites sources at the selection (in a new footnote with a note style). */
      insertCitation: (options: InsertCitationOptions) => ReturnType;
      /**
       * Turns Pandoc citations typed or pasted as text (`[@key, p. 4]`,
       * `@key`) into citation nodes, for known sources only. See
       * `findDocumentPandocCitations`.
       */
      convertPandocCitations: (range?: { from?: number; to?: number }) => ReturnType;
    };
    bibliography: {
      /** Inserts a bibliography at the selection. */
      insertBibliography: (options?: { title?: string | null; includeUncited?: boolean }) => ReturnType;
    };
  }
}

/** The document's sources. */
export function getCitationSources(doc: ProsemirrorNode): CslItem[] {
  const value = doc.attrs?.citationSources;
  return Array.isArray(value) ? value : [];
}

/** The document's citation style. */
export function getCitationStyle(doc: ProsemirrorNode): CitationStyleId {
  return citationStyleInfo(doc.attrs?.citationStyle ?? DEFAULT_CITATION_STYLE).id;
}

/** A citation as `getCitations` lists it. */
export interface CitationInfo {
  pos: number;
  items: CiteItem[];
  suppressAuthor: boolean;
  /** Rendered text. */
  text: string;
  /** In a footnote (note styles). */
  inNote: boolean;
  /** The footnote it is in. */
  footnoteId: string | null;
  /** Cited ids with no source. */
  missing: string[];
}

interface Found {
  node: ProsemirrorNode;
  pos: number;
  inNote: boolean;
  footnoteId: string | null;
}

/**
 * Citations in reading order: body text, with each footnote's citations at
 * the point of its reference.
 */
function collect(doc: ProsemirrorNode): Found[] {
  const footnotes = new Map<string, { node: ProsemirrorNode; pos: number }>();
  doc.descendants((node, pos) => {
    if (node.type.name === FOOTNOTES) {
      node.forEach((child, offset) => {
        if (child.type.name === FOOTNOTE && !footnotes.has(child.attrs.id)) footnotes.set(child.attrs.id, { node: child, pos: pos + 1 + offset });
      });
      return false;
    }
    return true;
  });
  const out: Found[] = [];
  const done = new Set<string>();
  const walk = (parent: ProsemirrorNode, base: number, footnoteId: string | null) => {
    parent.descendants((node, rel) => {
      const pos = base + rel;
      if (node.type.name === FOOTNOTES) return false;
      if (node.type.name === CITATION) out.push({ node, pos, inNote: footnoteId != null, footnoteId });
      else if (node.type.name === FOOTNOTE_REFERENCE && footnoteId == null) {
        const fn = footnotes.get(node.attrs.id);
        if (fn && !done.has(node.attrs.id)) {
          done.add(node.attrs.id);
          walk(fn.node, fn.pos + 1, node.attrs.id);
        }
      }
      return true;
    });
  };
  walk(doc, 0, null);
  return out;
}

function inputOf(f: Found): CitationInput {
  return { items: f.node.attrs.items ?? [], suppressAuthor: !!f.node.attrs.suppressAuthor, inNote: f.inNote };
}

/** Every citation in reading order, rendered in the document's style. */
export function getCitations(doc: ProsemirrorNode): CitationInfo[] {
  const found = collect(doc);
  const { citations } = renderCitations(getCitationSources(doc), found.map(inputOf), getCitationStyle(doc));
  return found.map((f, i) => ({
    pos: f.pos,
    items: f.node.attrs.items ?? [],
    suppressAuthor: !!f.node.attrs.suppressAuthor,
    text: citations[i].text,
    inNote: f.inNote,
    footnoteId: f.footnoteId,
    missing: citations[i].missing,
  }));
}

/** How many citations cite each source. */
export function citationCounts(doc: ProsemirrorNode): Map<string, number> {
  const counts = new Map<string, number>();
  doc.descendants((node) => {
    if (node.type.name === CITATION) for (const it of node.attrs.items ?? []) counts.set(it.id, (counts.get(it.id) ?? 0) + 1);
    return true;
  });
  return counts;
}

/** The bibliography a document's sources render to (cited sources, or all). */
export function getBibliography(doc: ProsemirrorNode, includeUncited = false): RenderedBibliographyEntry[] {
  return renderCitations(getCitationSources(doc), collect(doc).map(inputOf), getCitationStyle(doc), { includeUncited }).bibliography;
}

/** A Pandoc citation in the document's text, with document positions. */
export type DocumentPandocCitation = PandocCitationMatch;

/**
 * Pandoc citations written as text in the document (`[@key, p. 4]`,
 * `[see @a; @b]`, `[-@key]`, narrative `@key`), with document positions.
 * Bracketed groups citing an unknown source are listed with `unknown` set;
 * a narrative `@key` is listed only for a known source. Text in code is skipped.
 */
export function findDocumentPandocCitations(doc: ProsemirrorNode, range: { from?: number; to?: number } = {}): DocumentPandocCitation[] {
  const known = new Set(getCitationSources(doc).map((s) => s.id));
  const lo = Math.max(0, range.from ?? 0);
  const hi = Math.min(doc.content.size, range.to ?? doc.content.size);
  const out: DocumentPandocCitation[] = [];
  if (lo > hi) return out;
  doc.nodesBetween(lo, hi, (node, pos) => {
    if (!node.isTextblock) return true;
    if (node.type.spec.code) return false;
    // One character per position: other inline nodes and code become U+FFFC.
    let text = "";
    node.forEach((child) => {
      text += child.isText && !child.marks.some((m) => m.type.spec.code) ? child.text! : "￼".repeat(child.nodeSize);
    });
    for (const match of findPandocCitations(text, { knownIds: known })) {
      const from = pos + 1 + match.from;
      const to = pos + 1 + match.to;
      if (from >= lo && to <= hi) out.push({ ...match, from, to });
    }
    return false;
  });
  return out;
}

/**
 * Replaces Pandoc citations found by `findDocumentPandocCitations` with
 * citation nodes in `tr` (a narrative one becomes the authors' names and a
 * citation without the author). Matches with unknown sources are skipped. In
 * a note style the new citations move into footnotes. Returns the position
 * of each new citation (its footnote reference in a note style) at the end of
 * `tr`, in the order of `matches`.
 */
export function applyPandocCitations(tr: Transaction, matches: readonly DocumentPandocCitation[]): number[] {
  const schema = tr.doc.type.schema;
  const type = schema.nodes[CITATION];
  if (!type) return [];
  const sources = new Map(getCitationSources(tr.doc).map((s) => [s.id, s]));
  const style = getCitationStyle(tr.doc);
  const todo = matches.filter((m) => !m.unknown.length && m.items.every((it) => sources.has(it.id)));
  // Last first, so earlier positions stay valid.
  const placed = new Map<DocumentPandocCitation, { pos: number; step: number }>();
  for (const m of [...todo].sort((a, b) => b.from - a.from)) {
    const marks = tr.doc.nodeAt(m.from)?.marks ?? [];
    const names = m.narrative ? narrativeCitationText(m, sources, style) : "";
    const citation = type.create({ items: m.items, suppressAuthor: m.suppressAuthor || m.narrative });
    tr.replaceWith(m.from, m.to, names ? [schema.text(`${names} `, marks), citation] : citation);
    placed.set(m, { pos: m.from + (names ? names.length + 1 : 0), step: tr.steps.length });
  }
  if (placed.size && citationStyleInfo(style).kind === "note") moveCitations(tr, true);
  return todo.map((m) => {
    const p = placed.get(m)!;
    return tr.mapping.slice(p.step).map(p.pos, -1);
  });
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Brings sources copied in HTML back into the store when they are missing. */
function recoverSources(state: EditorState, tr: Transaction | null): Transaction | null {
  const doc = tr?.doc ?? state.doc;
  const store = getCitationSources(doc);
  const have = new Set(store.map((s) => s.id));
  const added: CslItem[] = [];
  let style: string | null = null;
  doc.descendants((node) => {
    if (node.type.name !== CITATION && node.type.name !== BIBLIOGRAPHY) return true;
    for (const s of (node.attrs.sources ?? []) as CslItem[]) {
      if (s?.id && !have.has(s.id)) {
        have.add(s.id);
        added.push(s);
      }
    }
    style = style ?? node.attrs.style ?? null;
    return false;
  });
  const setStyle = doc.attrs.citationStyle == null && style != null;
  if (!added.length && !setStyle) return tr;
  tr = tr ?? state.tr;
  if (added.length) tr.setDocAttribute("citationSources", [...store, ...added]);
  if (setStyle) tr.setDocAttribute("citationStyle", style);
  return tr;
}

/** Re-renders citations and bibliographies. */
function syncCitations(state: EditorState, recover: boolean): Transaction | null {
  let tr: Transaction | null = recover ? recoverSources(state, null) : null;
  const doc = tr?.doc ?? state.doc;
  const sources = getCitationSources(doc);
  const style = getCitationStyle(doc);
  const byId = new Map(sources.map((s) => [s.id, s]));
  const found = collect(doc);
  const inputs = found.map(inputOf);
  const rendered = renderCitations(sources, inputs, style);
  found.forEach((f, i) => {
    const r = rendered.citations[i];
    const embedded = (f.node.attrs.items ?? []).map((it: CiteItem) => byId.get(it.id)).filter(Boolean);
    const attrs = { ...f.node.attrs, runs: r.runs, missing: r.missing.length > 0, style, sources: embedded };
    if (!same(attrs, f.node.attrs)) {
      tr = tr ?? state.tr;
      tr.setNodeMarkup(f.pos, undefined, attrs);
    }
  });
  // Citations in orphaned footnotes or elsewhere still need text.
  const listed = new Set(found.map((f) => f.pos));
  doc.descendants((node, pos) => {
    if (node.type.name === CITATION && !listed.has(pos) && !(node.attrs.runs ?? []).length) {
      const r = renderCitations(sources, [{ items: node.attrs.items ?? [], suppressAuthor: !!node.attrs.suppressAuthor }], style).citations[0];
      tr = tr ?? state.tr;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, runs: r.runs, missing: r.missing.length > 0, style });
    }
    if (node.type.name === BIBLIOGRAPHY) {
      const entries = node.attrs.includeUncited ? renderCitations(sources, inputs, style, { includeUncited: true }).bibliography : rendered.bibliography;
      const attrs = { ...node.attrs, entries, style, sources };
      if (!same(attrs, node.attrs)) {
        tr = tr ?? state.tr;
        tr.setNodeMarkup(pos, undefined, attrs);
      }
      return false;
    }
    return true;
  });
  return tr;
}

function runsToDOM(runs: CitationRun[]): any[] {
  return runs.map((r) => (r.italic ? ["em", {}, r.text] : r.text));
}

function runsToMarkdown(state: any, runs: CitationRun[]): string {
  return runs.map((r) => (r.italic ? `*${state.esc(r.text)}*` : state.esc(r.text))).join("");
}

const jsonAttr = (name: string, fallback: unknown) => ({
  parseHTML: (element: HTMLElement) => {
    const raw = element.getAttribute(name);
    if (!raw) return fallback;
    try {
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
});

/**
 * Wraps each body citation in a footnote (switching to a note style), or
 * moves citations that are a footnote's only content back into the text.
 */
function moveCitations(tr: Transaction, toNotes: boolean): void {
  const schema = tr.doc.type.schema;
  const refType = schema.nodes[FOOTNOTE_REFERENCE];
  if (!refType || !schema.nodes[FOOTNOTE]) return;
  if (toNotes) {
    const body = collect(tr.doc).filter((f) => !f.inNote);
    const ids: Array<{ id: string; node: ProsemirrorNode }> = [];
    for (const f of [...body].reverse()) {
      const id = generateStructureId("fn");
      ids.push({ id, node: f.node });
      tr.replaceWith(f.pos, f.pos + f.node.nodeSize, refType.create({ id }));
    }
    syncFootnotes(tr);
    for (const { id, node } of ids) {
      tr.doc.descendants((n, pos) => {
        if (n.type.name === FOOTNOTE && n.attrs.id === id) {
          tr.replaceWith(pos + 1, pos + n.nodeSize - 1, schema.nodes.paragraph.create(null, node));
          return false;
        }
        return true;
      });
    }
    return;
  }
  // Footnotes whose only content is one citation (and maybe a full stop).
  const solo = new Map<string, ProsemirrorNode>();
  tr.doc.descendants((n) => {
    if (n.type.name !== FOOTNOTE) return true;
    if (n.childCount === 1) {
      const para = n.firstChild!;
      let citation: ProsemirrorNode | null = null;
      let other = false;
      para.forEach((child) => {
        if (child.type.name === CITATION && !citation) citation = child;
        else if (!(child.isText && /^[\s.]*$/.test(child.text ?? ""))) other = true;
      });
      if (citation && !other) solo.set(n.attrs.id, citation);
    }
    return false;
  });
  if (!solo.size) return;
  const refs: Array<{ pos: number; size: number; citation: ProsemirrorNode }> = [];
  tr.doc.descendants((n, pos) => {
    if (n.type.name === FOOTNOTES) return false;
    if (n.type.name === FOOTNOTE_REFERENCE && solo.has(n.attrs.id)) refs.push({ pos, size: n.nodeSize, citation: solo.get(n.attrs.id)! });
    return true;
  });
  for (const r of refs.reverse()) tr.replaceWith(r.pos, r.pos + r.size, r.citation.type.create({ ...r.citation.attrs }));
  syncFootnotes(tr);
}

/**
 * Keeps the document's sources and citation style (document attributes), and
 * re-renders citations and bibliographies when either changes. Installed by
 * `Citation`; add it alone only to keep sources without citations.
 */
export const CitationSources = Extension.create({
  name: "citationSources",

  addGlobalAttributes() {
    return [
      {
        types: ["doc"],
        attributes: {
          citationSources: { default: null, rendered: false },
          citationStyle: { default: null, rendered: false },
        },
      },
    ];
  },
});

/**
 * An inline citation of one or more sources. Shows the rendered citation in
 * the document's style ("(Smith, 2020, p. 4)", "[3]", or a note in a
 * footnote) and updates when sources, style or order change.
 *
 * Markdown: Pandoc citations (`[see @smith2020, p. 4; @lee2019]`), read back
 * for the document's sources (see `citation-markdown.ts`).
 */
export const Citation = Node.create<{ HTMLAttributes: Record<string, any> }>({
  name: CITATION,
  priority: STRUCTURE_PRIORITY - 3,
  group: "inline",
  inline: true,
  atom: true,
  selectable: true,

  addOptions() {
    return { HTMLAttributes: {} };
  },

  addExtensions() {
    return [CitationSources];
  },

  addAttributes() {
    return {
      items: {
        default: [],
        ...jsonAttr("data-items", []),
        renderHTML: (attributes: Record<string, any>) => ({ "data-items": JSON.stringify(attributes.items ?? []) }),
      },
      suppressAuthor: {
        default: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-suppress-author") === "true",
        renderHTML: (attributes: Record<string, any>) => (attributes.suppressAuthor ? { "data-suppress-author": "true" } : {}),
      },
      // Derived on every change.
      runs: { default: [], rendered: false, parseHTML: () => [] },
      missing: {
        default: false,
        parseHTML: () => false,
        renderHTML: (attributes: Record<string, any>) => (attributes.missing ? { "data-missing": "true" } : {}),
      },
      style: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-style"),
        renderHTML: (attributes: Record<string, any>) => (attributes.style ? { "data-style": attributes.style } : {}),
      },
      sources: {
        default: [],
        ...jsonAttr("data-sources", []),
        renderHTML: (attributes: Record<string, any>) => ((attributes.sources ?? []).length ? { "data-sources": JSON.stringify(attributes.sources) } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'span[data-type="citation"]', priority: 60 }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const runs: CitationRun[] = node.attrs.runs ?? [];
    return [
      "span",
      safeMergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { "data-type": "citation", class: "pixerate-citation" }),
      ...(runs.length ? runsToDOM(runs) : [(node.attrs.items ?? []).map((it: CiteItem) => `@${it.id}`).join("; ")]),
    ];
  },

  renderText({ node }) {
    return (node.attrs.runs ?? []).map((r: CitationRun) => r.text).join("");
  },

  addStorage() {
    return {
      /** What the last Markdown parse read: citations converted, and unknown keys left as text. */
      markdownImport: emptyPandocCitationReport() as PandocCitationReport,
      markdown: {
        serialize(state: any, node: any) {
          state.write(pandocCitation({ items: node.attrs.items ?? [], suppressAuthor: node.attrs.suppressAuthor }));
        },
        parse: {
          // Pandoc citations of the document's sources (as they are before the parse) become citations.
          setup(this: { editor?: any }, markdownit: any) {
            citationsMarkdownIt(markdownit);
            const report = emptyPandocCitationReport();
            let doc: ProsemirrorNode | null = null;
            try {
              doc = this.editor?.state?.doc ?? null;
            } catch {
              doc = null;
            }
            markdownit.pixerateCitations = { sources: doc ? getCitationSources(doc) : [], style: doc ? getCitationStyle(doc) : undefined, report };
            const storage = this.editor?.storage?.[CITATION];
            if (storage) storage.markdownImport = report;
          },
        },
      },
    };
  },

  addCommands() {
    return {
      addSource:
        (source) =>
        ({ state, tr, dispatch }) => {
          if (!source?.id || !source.type) return false;
          const store = getCitationSources(state.doc);
          const next = store.some((s) => s.id === source.id) ? store.map((s) => (s.id === source.id ? source : s)) : [...store, source];
          if (dispatch) tr.setDocAttribute("citationSources", next);
          return true;
        },
      removeSource:
        (id) =>
        ({ state, tr, dispatch }) => {
          const store = getCitationSources(state.doc);
          if (!store.some((s) => s.id === id)) return false;
          if (dispatch) {
            tr.setDocAttribute("citationSources", store.filter((s) => s.id !== id));
            // Bibliographies and citations carry copies; drop them so it is not brought back.
            tr.doc.descendants((node, pos) => {
              if ((node.type.name === BIBLIOGRAPHY || node.type.name === CITATION) && (node.attrs.sources ?? []).some((s: CslItem) => s.id === id)) {
                tr.setNodeMarkup(pos, undefined, { ...node.attrs, sources: node.attrs.sources.filter((s: CslItem) => s.id !== id) });
              }
              return node.type.name !== BIBLIOGRAPHY && node.type.name !== CITATION;
            });
          }
          return true;
        },
      setCitationStyle:
        (style) =>
        ({ state, tr, dispatch }) => {
          const next = citationStyleInfo(style);
          if (next.id !== style) return false;
          const before = citationStyleInfo(getCitationStyle(state.doc));
          if (dispatch) {
            tr.setDocAttribute("citationStyle", next.id);
            if ((before.kind === "note") !== (next.kind === "note")) moveCitations(tr, next.kind === "note");
          }
          return true;
        },
      insertCitation:
        (options) =>
        ({ state, tr, dispatch }) => {
          const items = (options?.items ?? []).filter((it) => it?.id);
          if (!items.length) return false;
          const type = state.schema.nodes[CITATION];
          const citation = type.create({ items, suppressAuthor: !!options.suppressAuthor });
          const { from, to, $from } = state.selection;
          if (!$from.parent.inlineContent) return false;
          let inFootnote = false;
          for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === FOOTNOTE) inFootnote = true;
          const noteStyle = citationStyleInfo(getCitationStyle(state.doc)).kind === "note";
          const refType = state.schema.nodes[FOOTNOTE_REFERENCE];
          if (!dispatch) return true;
          if (noteStyle && refType && state.schema.nodes[FOOTNOTE] && !inFootnote) {
            const id = generateStructureId("fn");
            tr.replaceWith(from, to, refType.create({ id }));
            syncFootnotes(tr);
            tr.doc.descendants((n, pos) => {
              if (n.type.name === FOOTNOTE && n.attrs.id === id) {
                tr.replaceWith(pos + 1, pos + n.nodeSize - 1, state.schema.nodes.paragraph.create(null, citation));
                return false;
              }
              return true;
            });
            tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(from)));
          } else {
            tr.replaceWith(from, to, citation);
          }
          return true;
        },
      convertPandocCitations:
        (range = {}) =>
        ({ state, tr, dispatch }) => {
          const matches = findDocumentPandocCitations(state.doc, range).filter((m) => !m.unknown.length);
          if (!matches.length) return false;
          if (dispatch) applyPandocCitations(tr, matches);
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: citationsPluginKey,
        appendTransaction: (transactions, oldState, newState) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          const inserted = transactionsInsert(transactions, [CITATION, BIBLIOGRAPHY]);
          const attrsChanged = oldState.doc.attrs.citationSources !== newState.doc.attrs.citationSources || oldState.doc.attrs.citationStyle !== newState.doc.attrs.citationStyle;
          // Skip documents without citations unless something that changes them happened.
          if (!inserted && !attrsChanged && !hasCitations(newState.doc)) return null;
          return syncCitations(newState, inserted);
        },
      }),
    ];
  },

  onBeforeCreate() {
    syncInitialContent(this.editor, (state) => syncCitations(state, true));
  },
});

function hasCitations(doc: ProsemirrorNode): boolean {
  let found = false;
  doc.descendants((node) => {
    if (node.type.name === CITATION || node.type.name === BIBLIOGRAPHY) found = true;
    return !found;
  });
  return found;
}

/**
 * A bibliography (reference list, works cited): the cited sources, or every
 * source with `includeUncited`, in the document's style. It updates itself;
 * its title defaults to the style's ("References", "Works Cited",
 * "Bibliography").
 */
export const Bibliography = Node.create<{ HTMLAttributes: Record<string, any> }>({
  name: BIBLIOGRAPHY,
  priority: STRUCTURE_PRIORITY - 3,
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return { HTMLAttributes: {} };
  },

  addAttributes() {
    return {
      title: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-title"),
        renderHTML: (attributes: Record<string, any>) => (attributes.title != null ? { "data-title": attributes.title } : {}),
      },
      includeUncited: {
        default: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-include-uncited") === "true",
        renderHTML: (attributes: Record<string, any>) => (attributes.includeUncited ? { "data-include-uncited": "true" } : {}),
      },
      entries: { default: [], rendered: false, parseHTML: () => [] },
      style: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-style"),
        renderHTML: (attributes: Record<string, any>) => (attributes.style ? { "data-style": attributes.style } : {}),
      },
      sources: {
        default: [],
        ...jsonAttr("data-sources", []),
        renderHTML: (attributes: Record<string, any>) => ((attributes.sources ?? []).length ? { "data-sources": JSON.stringify(attributes.sources) } : {}),
      },
    };
  },

  parseHTML() {
    return [{ tag: 'section[data-type="bibliography"]', priority: 60 }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const entries: RenderedBibliographyEntry[] = node.attrs.entries ?? [];
    const title = bibliographyTitle(node);
    return [
      "section",
      safeMergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { "data-type": "bibliography", class: "pixerate-bibliography csl-bib-body", "aria-label": title || "Bibliography" }),
      ["p", { class: "bibliography-title" }, title],
      ...(entries.length
        ? entries.map((e) => ["div", { class: "csl-entry", "data-source-id": e.id }, ...(e.number ? [`${e.number} `] : []), ...runsToDOM(e.runs)])
        : [["p", { class: "bibliography-empty" }, "Cite a source to add it here."]]),
    ];
  },

  renderText({ node }) {
    const entries: RenderedBibliographyEntry[] = node.attrs.entries ?? [];
    return [bibliographyTitle(node), ...entries.map((e) => (e.number ? `${e.number} ${e.text}` : e.text))].filter(Boolean).join("\n");
  },

  addStorage() {
    return {
      markdown: {
        // Written as its current entries; Pandoc users can let Pandoc build it instead.
        serialize(state: any, node: any) {
          const entries: RenderedBibliographyEntry[] = node.attrs.entries ?? [];
          state.write(`**${state.esc(bibliographyTitle(node))}**`);
          state.ensureNewLine();
          for (const e of entries) {
            state.write("\n");
            state.write(`${e.number ? `${state.esc(e.number)} ` : ""}${runsToMarkdown(state, e.runs)}`);
            state.ensureNewLine();
          }
          state.closeBlock(node);
        },
      },
    };
  },

  addCommands() {
    return {
      insertBibliography:
        (options = {}) =>
        ({ commands }) =>
          commands.insertContent({ type: this.name, attrs: { title: options.title ?? null, includeUncited: !!options.includeUncited } }),
    };
  },
});

/** The bibliography's title: its own, or the style's default. */
export function bibliographyTitle(node: ProsemirrorNode): string {
  return node.attrs.title ?? citationStyleInfo(node.attrs.style ?? DEFAULT_CITATION_STYLE).bibliographyTitle;
}

/** Bibliographies in the document. */
export function getBibliographies(doc: ProsemirrorNode): Array<{ pos: number; title: string; includeUncited: boolean; entries: RenderedBibliographyEntry[] }> {
  const out: Array<{ pos: number; title: string; includeUncited: boolean; entries: RenderedBibliographyEntry[] }> = [];
  doc.descendants((node, pos) => {
    if (node.type.name === BIBLIOGRAPHY) {
      out.push({ pos, title: bibliographyTitle(node), includeUncited: !!node.attrs.includeUncited, entries: node.attrs.entries ?? [] });
      return false;
    }
    return !node.isTextblock;
  });
  return out;
}
