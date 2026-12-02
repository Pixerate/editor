import { InputRule, Node, PasteRule } from "@tiptap/core";
import { DOMSerializer, type DOMOutputSpec, type Node as ProsemirrorNode } from "@tiptap/pm/model";
import type { NodeView } from "@tiptap/pm/view";
import { safeMergeAttributes } from "./safe-merge-attributes";

/** Default rendered size (in px) for inline stickers inside text editors/composers. */
export const DEFAULT_INLINE_STICKER_SIZE = 24;

/** Pattern matching `:shortcode:` tokens (e.g. `:slop-machine-slop-bucket:`). */
export const INLINE_STICKER_SHORTCODE_INPUT_REGEX = /:([a-z][a-z0-9-]*):$/;
export const INLINE_STICKER_SHORTCODE_PASTE_REGEX = /:([a-z][a-z0-9-]*):/g;

/** Attributes stored on an `inlineSticker` ProseMirror node. */
export interface InlineStickerAttrs {
  id: string;
  shortcode: string;
  label?: string | null;
  size?: number | null;
}

/** Resolved sticker metadata returned by `resolveShortcode`. */
export interface InlineStickerMatch {
  id: string;
  shortcode: string;
  label?: string;
}

/** What a framework inline sticker node view draws. A new object is passed on every change. */
export interface InlineStickerViewState {
  /** Sticker id or ref (`data-id`). */
  id: string;
  /** Plain-text shortcode (`data-shortcode`), e.g. `:slop-machine-slop-bucket:`. */
  shortcode: string;
  /** Accessible / human-readable label (`data-label`), or null. */
  label: string | null;
  /** Rendered size in pixels (defaults to `options.size`, 24). */
  size: number;
}

/** A mounted framework component for an `inlineSticker` node. */
export interface InlineStickerViewRenderer {
  update(state: InlineStickerViewState): void;
  destroy(): void;
}

/** Mounts a framework component into an `inlineSticker` element. */
export type InlineStickerViewMount = (
  dom: HTMLElement,
  state: InlineStickerViewState,
) => InlineStickerViewRenderer;

export interface InlineStickerOptions {
  /** Default rendered size in px when a node has no explicit `size` attr (default `24`). */
  size: number;
  /** Extra attributes merged onto `<span data-type="sticker">`. */
  HTMLAttributes: Record<string, unknown>;
  /**
   * Optional resolver for `:shortcode:` input and paste rules. Return `null` for
   * unknown shortcodes so TipTap leaves them as plain text.
   */
  resolveShortcode: ((shortcode: string) => InlineStickerMatch | null) | null;
  /**
   * Optional framework mount (`createReactInlineStickerNodeView` or
   * `createSvelteInlineStickerNodeView`). `getHTML()` still uses `renderFallback`.
   */
  nodeView: InlineStickerViewMount | null;
  /**
   * Fallback `DOMOutputSpec` rendered inside `<span data-type="sticker">` when no
   * `nodeView` is mounted and in `getHTML()` (defaults to `state.shortcode`).
   */
  renderFallback: ((state: InlineStickerViewState) => DOMOutputSpec) | null;
}

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    inlineSticker: {
      /** Insert an atomic `inlineSticker` node at the current selection. */
      insertInlineSticker: (attrs: InlineStickerAttrs) => ReturnType;
    };
  }
}

const viewState = (
  node: ProsemirrorNode,
  options: InlineStickerOptions,
): InlineStickerViewState => {
  const rawSize = node.attrs.size;
  const parsedSize = typeof rawSize === "number" && rawSize > 0 ? rawSize : options.size;
  return {
    id: String(node.attrs.id ?? ""),
    shortcode: String(node.attrs.shortcode ?? ""),
    label: node.attrs.label ? String(node.attrs.label) : null,
    size: parsedSize,
  };
};

const stickerAttributes = (
  options: InlineStickerOptions,
  state: InlineStickerViewState,
  HTMLAttributes: Record<string, unknown>,
) =>
  safeMergeAttributes(
    {
      "data-type": "sticker",
      class: "pixerate-inline-sticker inline-flex items-center align-middle select-none",
      "aria-label": state.label || state.shortcode || state.id || "Sticker",
    },
    options.HTMLAttributes,
    HTMLAttributes,
  );

/**
 * Atomic inline sticker node for TipTap editors and rich composers.
 *
 * Serializes to `:shortcode:` in `editor.getText({ blockSeparator: "\n" })` and
 * `<span data-type="sticker" data-id="…" data-shortcode="…">` in HTML.
 */
export const InlineSticker = Node.create<InlineStickerOptions>({
  name: "inlineSticker",
  group: "inline",
  inline: true,
  selectable: true,
  atom: true,

  addOptions() {
    return {
      size: DEFAULT_INLINE_STICKER_SIZE,
      HTMLAttributes: {},
      resolveShortcode: null,
      nodeView: null,
      renderFallback: null,
    };
  },

  addAttributes() {
    return {
      id: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-id") ?? "",
        renderHTML: (attributes) => {
          if (!attributes.id) return {};
          return { "data-id": String(attributes.id) };
        },
      },
      shortcode: {
        default: "",
        parseHTML: (element) => element.getAttribute("data-shortcode") ?? "",
        renderHTML: (attributes) => {
          if (!attributes.shortcode) return {};
          return { "data-shortcode": String(attributes.shortcode) };
        },
      },
      label: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-label"),
        renderHTML: (attributes) => {
          if (!attributes.label) return {};
          return { "data-label": String(attributes.label) };
        },
      },
      size: {
        default: null,
        parseHTML: (element) => {
          const raw = element.getAttribute("data-size");
          if (!raw) return null;
          const parsed = Number(raw);
          return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
        },
        renderHTML: (attributes) => {
          if (typeof attributes.size !== "number" || attributes.size <= 0) return {};
          return { "data-size": String(attributes.size) };
        },
      },
    };
  },

  parseHTML() {
    return [
      {
        tag: 'span[data-type="sticker"]',
      },
    ];
  },

  renderHTML({ node, HTMLAttributes }) {
    const state = viewState(node, this.options);
    const child = this.options.renderFallback
      ? this.options.renderFallback(state)
      : state.shortcode || state.id || "";
    return ["span", stickerAttributes(this.options, state, HTMLAttributes), child];
  },

  renderText({ node }) {
    if (node.attrs.shortcode) return String(node.attrs.shortcode);
    if (node.attrs.id) return `:${String(node.attrs.id)}:`;
    return "";
  },

  addCommands() {
    return {
      insertInlineSticker:
        (attrs: InlineStickerAttrs) =>
        ({ commands }) => {
          return commands.insertContent({
            type: this.name,
            attrs: {
              id: attrs.id,
              shortcode: attrs.shortcode,
              label: attrs.label ?? null,
              size: attrs.size ?? null,
            },
          });
        },
    };
  },

  addInputRules() {
    const resolve = this.options.resolveShortcode;
    if (!resolve) return [];
    const nodeType = this.type;
    return [
      new InputRule({
        find: INLINE_STICKER_SHORTCODE_INPUT_REGEX,
        handler: ({ state, range, match }) => {
          const resolved = resolve(match[0]);
          if (!resolved) return null;
          const node = nodeType.create({
            id: resolved.id,
            shortcode: resolved.shortcode,
            label: resolved.label ?? null,
          });
          state.tr.replaceWith(range.from, range.to, node);
        },
      }),
    ];
  },

  addPasteRules() {
    const resolve = this.options.resolveShortcode;
    if (!resolve) return [];
    const nodeType = this.type;
    return [
      new PasteRule({
        find: INLINE_STICKER_SHORTCODE_PASTE_REGEX,
        handler: ({ state, range, match }) => {
          const resolved = resolve(match[0]);
          if (!resolved) return null;
          const node = nodeType.create({
            id: resolved.id,
            shortcode: resolved.shortcode,
            label: resolved.label ?? null,
          });
          state.tr.replaceWith(range.from, range.to, node);
        },
      }),
    ];
  },

  addNodeView() {
    const options = this.options;
    return ({ node, HTMLAttributes }): NodeView => {
      const mount = options.nodeView;
      const initialState = viewState(node, options);
      const { dom } = DOMSerializer.renderSpec(document, [
        "span",
        stickerAttributes(options, initialState, HTMLAttributes),
        ...(mount
          ? []
          : [
              options.renderFallback
                ? options.renderFallback(initialState)
                : initialState.shortcode || initialState.id || "",
            ]),
      ]);
      const element = dom as HTMLElement;
      const renderer = mount?.(element, initialState) ?? null;

      return {
        dom: element,
        update: (next) => {
          if (next.type !== node.type) return false;
          const nextState = viewState(next, options);
          if (nextState.id) element.setAttribute("data-id", nextState.id);
          else element.removeAttribute("data-id");
          if (nextState.shortcode) element.setAttribute("data-shortcode", nextState.shortcode);
          else element.removeAttribute("data-shortcode");
          if (nextState.label) element.setAttribute("data-label", nextState.label);
          else element.removeAttribute("data-label");
          if (typeof next.attrs.size === "number" && next.attrs.size > 0) {
            element.setAttribute("data-size", String(next.attrs.size));
          } else {
            element.removeAttribute("data-size");
          }
          element.setAttribute(
            "aria-label",
            nextState.label || nextState.shortcode || nextState.id || "Sticker",
          );
          renderer?.update(nextState);
          return true;
        },
        ignoreMutation: () => true,
        destroy: () => renderer?.destroy(),
      };
    };
  },
});

/** Inline sticker nodes in a document, with their ProseMirror positions. */
export interface InlineStickerNodeInfo extends InlineStickerViewState {
  pos: number;
}

type StickerEditorLike = {
  state: { doc: ProsemirrorNode };
  extensionManager?: { extensions: ReadonlyArray<{ name: string; options?: unknown }> };
};

/** The size a sticker without its own `size` is drawn at: the editor's `InlineSticker` `size` option (default 24). */
export function inlineStickerDefaultSize(editor: StickerEditorLike): number {
  const options = editor.extensionManager?.extensions.find((e) => e.name === "inlineSticker")?.options as
    | Partial<InlineStickerOptions>
    | undefined;
  const size = options?.size;
  return typeof size === "number" && size > 0 ? size : DEFAULT_INLINE_STICKER_SIZE;
}

/**
 * Every `inlineSticker` node in an editor's document, in document order. A sticker without
 * its own `size` reports the editor's configured size (see `inlineStickerDefaultSize`).
 */
export function getInlineStickerNodes(editor: StickerEditorLike): InlineStickerNodeInfo[] {
  const result: InlineStickerNodeInfo[] = [];
  const fallback = inlineStickerDefaultSize(editor);
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name !== "inlineSticker") return;
    result.push({
      pos,
      id: String(node.attrs.id ?? ""),
      shortcode: String(node.attrs.shortcode ?? ""),
      label: node.attrs.label ? String(node.attrs.label) : null,
      size: typeof node.attrs.size === "number" && node.attrs.size > 0 ? node.attrs.size : fallback,
    });
  });
  return result;
}

/**
 * Helper to configure the `InlineSticker` extension with preset options.
 */
export function createInlineStickerExtension(options: Partial<InlineStickerOptions> = {}) {
  return InlineSticker.configure(options);
}
