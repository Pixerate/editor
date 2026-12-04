import { Node } from "@tiptap/core";
import type { Node as ProsemirrorNode } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection, type EditorState, type Transaction } from "@tiptap/pm/state";
import { safeMergeAttributes } from "../safe-merge-attributes";
import { DELETION_MARK_NAME } from "../track-changes";
import {
  arraysEqual,
  generateStructureId,
  presenceStateSpec,
  scrollDomAtPos,
  STRUCTURE_PRIORITY,
  syncInitialContent,
} from "./utils";

/**
 * Numbered captions for figures, tables, charts and equations (#570). A
 * caption is a block (`<p data-type="caption">`) whose label and number
 * ("Figure 3") are derived: they are renumbered on every change, in document
 * order, per label. Cross-references (`targetType: "caption"`) and the list of
 * figures (`listOfCaptions`) follow the numbers.
 */

/** Labels offered by default. Any non-empty label works. */
export const DEFAULT_CAPTION_LABELS = ["Figure", "Table", "Equation"] as const;

export interface CaptionNumberingOptions {
  /** Node types that count as chapters. Default `["heading"]`. */
  headingTypes: string[];
  /**
   * Number by chapter: the heading level that starts a chapter (e.g. `1` gives
   * "Figure 2-3"). `null` (default) numbers through the whole document.
   */
  chapterLevel: number | null;
  /** Between the chapter and the number (default `"-"`). */
  chapterSeparator: string;
}

export interface CaptionOptions extends CaptionNumberingOptions {
  HTMLAttributes: Record<string, any>;
  /** Labels offered in pickers and to agents (default Figure, Table, Equation). */
  labels: string[];
  /** Shown between "Figure 3" and the caption text (default `": "`). */
  separator: string;
  /** Generates caption ids (default `cap-xxxxxxxx`). */
  generateId: () => string;
}

/** A caption as `getCaptions` returns it. */
export interface CaptionInfo {
  id: string;
  label: string;
  /** Display number, e.g. "3" or "2-3" with chapter numbering. */
  number: string;
  /** The caption's own text, without "Figure 3: ". */
  text: string;
  /** Position of the caption block. */
  pos: number;
  /** True when the caption is deleted under tracked changes (it is not numbered). */
  deleted: boolean;
}

/** How a cross-reference to a caption reads. */
export type CaptionReferenceFormat = "labelNumber" | "number" | "text";

export const CAPTION_REFERENCE_FORMATS: readonly CaptionReferenceFormat[] = ["labelNumber", "number", "text"];

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    caption: {
      /**
       * Inserts a caption below (or above) the block at the selection. `label`
       * defaults to "Figure"; `text` is the caption's own text.
       */
      insertCaption: (options?: { label?: string; text?: string; placement?: "above" | "below"; pos?: number }) => ReturnType;
    };
    listOfCaptions: {
      /** Inserts a list of figures (or of another label's captions) at the selection. */
      insertListOfCaptions: (options?: { label?: string; title?: string }) => ReturnType;
    };
  }
}

export const captionPluginKey = new PluginKey<boolean>("caption");
export const listOfCaptionsPluginKey = new PluginKey<boolean>("listOfCaptions");

const CAPTION = "caption";
const LIST = "listOfCaptions";

/** Whether a caption is deleted under tracked changes (accepted view). */
function isDeleted(node: ProsemirrorNode): boolean {
  if (node.attrs.blockChange?.operation === "delete") return true;
  let text = false;
  let live = false;
  node.forEach((child) => {
    if (!child.isText) return;
    text = true;
    if (!child.marks.some((m) => m.type.name === DELETION_MARK_NAME)) live = true;
  });
  return text && !live;
}

/** The caption's text as the accepted view reads it (tracked deletions left out). */
function captionText(node: ProsemirrorNode): string {
  let out = "";
  node.forEach((child) => {
    if (child.isText) {
      if (!child.marks.some((m) => m.type.name === DELETION_MARK_NAME)) out += child.text;
    } else if (child.type.spec.leafText) out += child.type.spec.leafText(child);
    else if (typeof child.attrs?.label === "string") out += child.attrs.label;
  });
  return out.trim();
}

const DEFAULT_NUMBERING: CaptionNumberingOptions = { headingTypes: ["heading"], chapterLevel: null, chapterSeparator: "-" };

/**
 * Every caption in document order with the number it should have. Captions
 * deleted under tracked changes are listed (`deleted: true`) but not counted.
 */
export function getCaptions(doc: ProsemirrorNode, options: Partial<CaptionNumberingOptions> = {}): CaptionInfo[] {
  const { headingTypes, chapterLevel, chapterSeparator } = { ...DEFAULT_NUMBERING, ...options };
  const counters = new Map<string, number>();
  let chapter = 0;
  const out: CaptionInfo[] = [];
  doc.descendants((node, pos) => {
    if (chapterLevel != null && headingTypes.includes(node.type.name) && Number(node.attrs.level) === chapterLevel) {
      if (node.attrs.blockChange?.operation !== "delete") {
        chapter++;
        counters.clear();
      }
      return false;
    }
    if (node.type.name !== CAPTION) return !node.isTextblock;
    const label = String(node.attrs.label || "Figure");
    const deleted = isDeleted(node);
    let number = String(node.attrs.number ?? "");
    if (!deleted) {
      const n = (counters.get(label) ?? 0) + 1;
      counters.set(label, n);
      number = chapterLevel != null ? `${chapter}${chapterSeparator}${n}` : String(n);
    }
    out.push({ id: node.attrs.id ?? "", label, number, text: captionText(node), pos, deleted });
    return false;
  });
  return out;
}

/** "Figure 3" (or "Figure" while the caption has no number). */
export function captionLabelNumber(caption: Pick<CaptionInfo, "label" | "number">): string {
  return caption.number ? `${caption.label} ${caption.number}` : caption.label;
}

/** How a cross-reference to `caption` reads in `format`. */
export function formatCaptionReference(caption: Pick<CaptionInfo, "label" | "number" | "text">, format: CaptionReferenceFormat | null | undefined): string {
  if (format === "number") return caption.number;
  if (format === "text") return caption.text || captionLabelNumber(caption);
  return captionLabelNumber(caption);
}

/** Gives captions unique ids and their current numbers. */
function syncCaptions(state: EditorState, options: CaptionNumberingOptions, generateId: () => string): Transaction | null {
  let tr: Transaction | null = null;
  const seen = new Set<string>();
  const numbers = new Map<number, string>();
  for (const c of getCaptions(state.doc, options)) numbers.set(c.pos, c.number);
  state.doc.descendants((node, pos) => {
    if (node.type.name !== CAPTION) return !node.isTextblock && node.type.name !== "heading";
    let id = node.attrs.id as string | null;
    if (!id || seen.has(id)) {
      do id = generateId();
      while (seen.has(id));
    }
    seen.add(id);
    const number = numbers.get(pos) ?? "";
    if (id !== node.attrs.id || number !== node.attrs.number) {
      tr = tr ?? state.tr;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, id, number });
    }
    return false;
  });
  return tr;
}

/** The numbering options of the editor's caption extension (defaults without one). */
export function captionNumberingOf(extensions: ReadonlyArray<{ name: string; options?: any }>): CaptionNumberingOptions {
  const ext = extensions.find((e) => e.name === CAPTION)?.options;
  return ext ? { headingTypes: ext.headingTypes, chapterLevel: ext.chapterLevel, chapterSeparator: ext.chapterSeparator } : DEFAULT_NUMBERING;
}

/**
 * A numbered caption block. Put it directly below a figure or chart (or above a
 * table). Its label and number render before its text and update by
 * themselves; the block keeps a stable `id` that cross-references and the list
 * of figures link to (`#id` in exported HTML).
 */
export const Caption = Node.create<CaptionOptions>({
  name: CAPTION,
  // Above CrossReference and ListOfCaptions so numbers exist before they read them.
  priority: STRUCTURE_PRIORITY - 2,
  group: "block",
  content: "inline*",
  defining: true,

  addOptions() {
    return {
      HTMLAttributes: {},
      labels: [...DEFAULT_CAPTION_LABELS],
      separator: ": ",
      headingTypes: ["heading"],
      chapterLevel: null,
      chapterSeparator: "-",
      generateId: () => generateStructureId("cap"),
    };
  },

  addAttributes() {
    return {
      id: {
        default: null,
        keepOnSplit: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("id") || element.getAttribute("data-id"),
        renderHTML: (attributes: Record<string, any>) => (attributes.id ? { id: attributes.id } : {}),
      },
      label: {
        default: "Figure",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-label") || "Figure",
        renderHTML: (attributes: Record<string, any>) => ({ "data-label": attributes.label }),
      },
      number: {
        default: "",
        keepOnSplit: false,
        // Derived: recomputed after parsing.
        parseHTML: () => "",
        renderHTML: (attributes: Record<string, any>) => (attributes.number ? { "data-number": attributes.number } : {}),
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'p[data-type="caption"]',
        priority: 60,
        contentElement: (element: HTMLElement) => (element.querySelector(".caption-text") as HTMLElement | null) ?? element,
      },
      {
        tag: "figcaption",
        contentElement: (element: HTMLElement) => (element.querySelector(".caption-text") as HTMLElement | null) ?? element,
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const prefix = `${captionLabelNumber({ label: node.attrs.label, number: node.attrs.number })}${this.options.separator}`;
    return [
      "p",
      safeMergeAttributes(this.options.HTMLAttributes, HTMLAttributes, { "data-type": "caption", class: "pixerate-caption" }),
      ["span", { class: "caption-label", contenteditable: "false" }, prefix],
      ["span", { class: "caption-text" }, 0],
    ];
  },

  renderText({ node }) {
    return `${captionLabelNumber({ label: node.attrs.label, number: node.attrs.number })}${this.options.separator}${node.textContent}`;
  },

  addStorage() {
    return {
      markdown: {
        // Markdown has no captions: they are written as an emphasised paragraph ("*Figure 3:* text").
        serialize(state: any, node: any) {
          state.write(`*${state.esc(captionLabelNumber({ label: node.attrs.label, number: node.attrs.number }))}:* `);
          state.renderInline(node);
          state.closeBlock(node);
        },
      },
    };
  },

  addCommands() {
    return {
      insertCaption:
        (options = {}) =>
        ({ state, tr, dispatch }) => {
          const type = state.schema.nodes[CAPTION];
          if (!type) return false;
          const label = (options.label ?? "Figure").trim();
          if (!label) return false;
          const at = options.pos ?? state.selection.from;
          const target = captionTargetAt(state.doc, at);
          if (!target) return false;
          const placement = options.placement ?? (target.node.type.name === "table" ? "above" : "below");
          const insertAt = placement === "above" ? target.pos : target.pos + target.node.nodeSize;
          const content = options.text ? state.schema.text(options.text) : undefined;
          if (dispatch) {
            tr.insert(insertAt, type.create({ label }, content));
            tr.setSelection(TextSelection.create(tr.doc, insertAt + 1 + (options.text?.length ?? 0)));
          }
          return true;
        },
    };
  },

  addProseMirrorPlugins() {
    const { headingTypes, chapterLevel, chapterSeparator, generateId } = this.options;
    const numbering = { headingTypes, chapterLevel, chapterSeparator };
    return [
      new Plugin<boolean>({
        key: captionPluginKey,
        state: presenceStateSpec([CAPTION]),
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          if (!captionPluginKey.getState(newState)) return null;
          return syncCaptions(newState, numbering, generateId);
        },
      }),
    ];
  },

  onBeforeCreate() {
    const { headingTypes, chapterLevel, chapterSeparator, generateId } = this.options;
    syncInitialContent(this.editor, (state) => syncCaptions(state, { headingTypes, chapterLevel, chapterSeparator }, generateId));
  },
});

/**
 * The block a caption at `pos` belongs to: the image, table or chart at `pos`,
 * else the top-level block containing it.
 */
export function captionTargetAt(doc: ProsemirrorNode, pos: number): { node: ProsemirrorNode; pos: number } | null {
  if (pos < 0 || pos > doc.content.size) return null;
  const direct = doc.nodeAt(pos);
  const $pos = doc.resolve(pos);
  if (direct && direct.isBlock && $pos.depth === 0) return { node: direct, pos };
  if ($pos.depth === 0) {
    const before = $pos.nodeBefore;
    return before ? { node: before, pos: pos - before.nodeSize } : null;
  }
  return { node: $pos.node(1), pos: $pos.before(1) };
}

// ---- List of figures ------------------------------------------------------------------------

export interface ListOfCaptionsEntry {
  id: string;
  number: string;
  text: string;
}

export interface ListOfCaptionsOptions {
  HTMLAttributes: Record<string, any>;
  /** Text shown while there are no captions with the label. */
  emptyText: string;
}

const sameEntry = (a: ListOfCaptionsEntry, b: ListOfCaptionsEntry) => a.id === b.id && a.number === b.number && a.text === b.text;

/** Default title of a list of `label` captions ("List of Figures", "List of Tables"). */
export function listOfCaptionsTitle(label: string): string {
  const plural = /[^aeiou]y$/i.test(label) ? `${label.slice(0, -1)}ies` : /(s|x|ch|sh)$/i.test(label) ? `${label}es` : `${label}s`;
  return `List of ${plural}`;
}

function syncListsOfCaptions(state: EditorState, numbering: CaptionNumberingOptions): Transaction | null {
  let captions: CaptionInfo[] | null = null;
  let tr: Transaction | null = null;
  state.doc.descendants((node, pos) => {
    if (node.type.name !== LIST) return !node.isTextblock;
    captions ??= getCaptions(state.doc, numbering);
    const entries = captions
      .filter((c) => c.label === node.attrs.label && !c.deleted)
      .map((c) => ({ id: c.id, number: c.number, text: c.text }));
    if (!arraysEqual(node.attrs.entries ?? [], entries, sameEntry)) {
      tr = tr ?? state.tr;
      tr.setNodeMarkup(pos, undefined, { ...node.attrs, entries });
    }
    return false;
  });
  return tr;
}

/**
 * A list of figures (or tables, or any caption label): an atom block whose
 * linked entries ("Figure 3: text") follow the captions by themselves.
 */
export const ListOfCaptions = Node.create<ListOfCaptionsOptions>({
  name: LIST,
  priority: STRUCTURE_PRIORITY - 5,
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,

  addOptions() {
    return { HTMLAttributes: {}, emptyText: "Add captions to build this list." };
  },

  addAttributes() {
    return {
      label: {
        default: "Figure",
        parseHTML: (element: HTMLElement) => element.getAttribute("data-label") || "Figure",
        renderHTML: (attributes: Record<string, any>) => ({ "data-label": attributes.label }),
      },
      title: {
        default: null,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-title"),
        renderHTML: (attributes: Record<string, any>) => (attributes.title != null ? { "data-title": attributes.title } : {}),
      },
      entries: { default: [], rendered: false, parseHTML: () => [] },
    };
  },

  parseHTML() {
    return [{ tag: 'nav[data-type="list-of-captions"]', priority: 60 }];
  },

  renderHTML({ node, HTMLAttributes }) {
    const entries: ListOfCaptionsEntry[] = node.attrs.entries ?? [];
    const label: string = node.attrs.label;
    const title = node.attrs.title ?? listOfCaptionsTitle(label);
    const list = entries.length
      ? [
          "ol",
          { class: "loc-list" },
          ...entries.map((e) => [
            "li",
            { class: "loc-entry" },
            ["a", { href: `#${e.id}`, "data-caption-id": e.id }, `${label} ${e.number}${e.text ? `: ${e.text}` : ""}`],
          ]),
        ]
      : ["p", { class: "loc-empty" }, this.options.emptyText];
    return [
      "nav",
      safeMergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        "data-type": "list-of-captions",
        "aria-label": title,
        class: "pixerate-list-of-captions",
      }),
      ["p", { class: "loc-title" }, title],
      list,
    ];
  },

  renderText({ node }) {
    const entries: ListOfCaptionsEntry[] = node.attrs.entries ?? [];
    return [node.attrs.title ?? listOfCaptionsTitle(node.attrs.label), ...entries.map((e) => `${node.attrs.label} ${e.number}${e.text ? `: ${e.text}` : ""}`)].join("\n");
  },

  addStorage() {
    return {
      markdown: {
        // Written as its current lines; markdown has no live list of figures.
        serialize(state: any, node: any) {
          const entries: ListOfCaptionsEntry[] = node.attrs.entries ?? [];
          state.write(`**${state.esc(node.attrs.title ?? listOfCaptionsTitle(node.attrs.label))}**`);
          state.closeBlock(node);
          for (const e of entries) {
            state.write(`- [${state.esc(`${node.attrs.label} ${e.number}${e.text ? `: ${e.text}` : ""}`)}](#${e.id})`);
            state.ensureNewLine();
          }
          state.closeBlock(node);
        },
      },
    };
  },

  addCommands() {
    return {
      insertListOfCaptions:
        (options = {}) =>
        ({ commands }) =>
          commands.insertContent({
            type: this.name,
            attrs: { label: options.label ?? "Figure", title: options.title ?? null },
          }),
    };
  },

  addProseMirrorPlugins() {
    const editor = this.editor;
    const numbering = () => captionNumberingOf(editor.extensionManager.extensions);
    return [
      new Plugin<boolean>({
        key: listOfCaptionsPluginKey,
        state: presenceStateSpec([LIST]),
        appendTransaction: (transactions, _oldState, newState) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          if (!listOfCaptionsPluginKey.getState(newState)) return null;
          return syncListsOfCaptions(newState, numbering());
        },
        props: {
          handleDOMEvents: {
            click: (view, event) => {
              const link = (event.target as HTMLElement | null)?.closest?.('nav[data-type="list-of-captions"] a[data-caption-id]');
              if (!link) return false;
              event.preventDefault();
              const id = link.getAttribute("data-caption-id");
              const caption = getCaptions(view.state.doc, numbering()).find((c) => c.id === id);
              if (!caption) return true;
              if (editor.isEditable) {
                view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, caption.pos + 1)).scrollIntoView());
                view.focus();
              }
              scrollDomAtPos(view, caption.pos);
              return true;
            },
          },
        },
      }),
    ];
  },

  onBeforeCreate() {
    const editor = this.editor;
    syncInitialContent(editor, (state) => syncListsOfCaptions(state, captionNumberingOf(editor.extensionManager?.extensions ?? [])));
  },
});
