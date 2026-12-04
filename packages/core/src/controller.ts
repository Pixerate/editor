import { Editor, EditorOptions, Content, Extensions } from "@tiptap/core";
import { Slice } from "@tiptap/pm/model";
import { Token, tokenizePrompt } from "./grammar";
import {
  plainTextToTipTapHtml,
  plainTextToSlice,
  getEditorText,
  markdownToTipTapHtml,
  getEditorMarkdown,
} from "./serializers";
import { stripPrototypeKeys } from "./tools/safe-json";
import { getCitationSources, getCitationStyle } from "./extensions/document-structure/citations";

export interface EditorControllerOptions extends Partial<
  Omit<EditorOptions, "element" | "content">
> {
  element?: Element | HTMLElement | null;
  content?: string | Content;
  plainTextMode?: boolean;
  markdownMode?: boolean;
  extensions?: Extensions;
  onPlainTextChange?: (text: string) => void;
  onMarkdownChange?: (markdown: string) => void;
  onTokensChange?: (tokens: Token[]) => void;
  onSelectionChange?: (range: { from: number; to: number } | null) => void;
}

/**
 * UI-agnostic controller managing the lifecycle, commands, and plain-text/token
 * synchronization of a rich text or prompt editor.
 */
export class EditorController {
  public readonly editor: Editor;
  private readonly plainTextMode: boolean;
  private readonly markdownMode: boolean;
  private readonly onPlainTextChange?: (text: string) => void;
  private readonly onMarkdownChange?: (markdown: string) => void;
  private readonly onTokensChange?: (tokens: Token[]) => void;
  private readonly onSelectionChange?: (
    range: { from: number; to: number } | null,
  ) => void;
  private baselineContent: string;

  constructor(options: EditorControllerOptions = {}) {
    const {
      element,
      content,
      plainTextMode = false,
      markdownMode = false,
      extensions = [],
      onPlainTextChange,
      onMarkdownChange,
      onTokensChange,
      onSelectionChange,
      ...editorOptions
    } = options;

    this.plainTextMode = plainTextMode;
    this.markdownMode = markdownMode;
    this.onPlainTextChange = onPlainTextChange;
    this.onMarkdownChange = onMarkdownChange;
    this.onTokensChange = onTokensChange;
    this.onSelectionChange = onSelectionChange;

    const initialContent =
      plainTextMode && typeof content === "string"
        ? plainTextToTipTapHtml(content)
        : markdownMode && typeof content === "string"
          ? markdownToTipTapHtml(content)
          : // JSON content may come from storage or the network: drop `__proto__` keys.
            stripPrototypeKeys(content);

    this.editor = new Editor({
      // TipTap v3: an explicit `element: undefined` overrides its detached-div
      // default and leaves the editor without a view, so only pass a real one.
      ...(element ? { element } : {}),
      content: initialContent,
      extensions,
      ...editorOptions,
      onUpdate: (props) => {
        editorOptions.onUpdate?.(props);
        this.handleUpdate();
      },
      onSelectionUpdate: (props) => {
        editorOptions.onSelectionUpdate?.(props);
        this.handleSelectionUpdate();
      },
    });

    if (plainTextMode) {
      this.enforcePlainTextClipboard();
    }

    this.baselineContent = this.getCurrentContentString();
  }

  private enforcePlainTextClipboard() {
    // Opt-in rich clipboard / file import must not bypass the plain-text invariant.
    const richClipboard = this.editor.storage?.richClipboard;
    if (richClipboard) richClipboard.plainTextMode = true;
    const fileImport = this.editor.storage?.fileImport;
    if (fileImport) fileImport.asPlainText = true;

    this.editor.setOptions({
      editorProps: {
        ...this.editor.options.editorProps,
        clipboardTextParser: (
          text: string,
          context: any,
          _plain: boolean,
          view?: any,
        ) => {
          const schema =
            context?.doc?.type?.schema ||
            context?.schema ||
            view?.state?.schema ||
            this.editor.schema;

          if (!schema) return Slice.empty;

          return plainTextToSlice(text, schema);
        },
      },
    });
  }

  private handleUpdate() {
    if (this.plainTextMode || this.onPlainTextChange || this.onTokensChange) {
      const text = this.getPlainText();
      this.onPlainTextChange?.(text);

      if (this.onTokensChange) {
        const tokens = tokenizePrompt(text);
        this.onTokensChange(tokens);
      }
    }

    if (this.markdownMode || this.onMarkdownChange) {
      const markdown = this.getMarkdown();
      this.onMarkdownChange?.(markdown);
    }
  }

  private handleSelectionUpdate() {
    if (this.onSelectionChange) {
      const { from, to } = this.editor.state.selection;
      this.onSelectionChange({ from, to });
    }
  }

  public getPlainText(): string {
    return getEditorText(this.editor);
  }

  public setPlainText(text: string, emitUpdate = true) {
    const html = plainTextToTipTapHtml(text);
    this.editor.commands.setContent(html, { emitUpdate });
  }

  public getMarkdown(): string {
    return getEditorMarkdown(this.editor);
  }

  public setMarkdown(markdown: string, emitUpdate = true) {
    if (this.editor.storage?.markdown?.parser) {
      this.editor.commands.setContent(markdown, { emitUpdate });
    } else {
      // Pandoc citations of the document's sources come back as citations.
      const doc = this.editor.state.doc;
      const html = markdownToTipTapHtml(markdown, {
        citationSources: getCitationSources(doc),
        citationStyle: getCitationStyle(doc),
      });
      this.editor.commands.setContent(html, { emitUpdate });
    }
  }

  /**
   * Replaces `from`..`to` with literal text: HTML in `text` is not parsed, and
   * newlines split paragraphs.
   */
  private insertPlainText(from: number, to: number, text: string) {
    const { state, view } = this.editor;
    const tr = text.includes("\n") || text.includes("\r")
      ? state.tr.replace(from, to, plainTextToSlice(text, state.schema))
      : text
        ? state.tr.insertText(text, from, to)
        : state.tr.delete(from, to);
    view.dispatch(tr.scrollIntoView());
  }

  /** Inserts text literally at the selection; HTML in `text` is not parsed. */
  public insertText(text: string) {
    const { from, to } = this.editor.state.selection;
    this.insertPlainText(from, to, text);
  }

  /** Inserts text literally at `pos`; HTML in `text` is not parsed. */
  public insertTextAt(pos: number, text: string) {
    this.insertPlainText(pos, pos, text);
    this.editor.commands.focus();
  }

  /** Replaces a range with literal text; HTML in `text` is not parsed. */
  public replaceRange(from: number, to: number, text: string) {
    this.insertPlainText(from, to, text);
    this.editor.commands.focus();
  }

  public getCurrentContentString(): string {
    if (this.plainTextMode) return this.getPlainText();
    if (this.markdownMode) return this.getMarkdown();
    return this.editor.getHTML();
  }

  public isDirty(): boolean {
    return this.getCurrentContentString() !== this.baselineContent;
  }

  public setCheckpoint(content?: string): void {
    this.baselineContent =
      content !== undefined ? content : this.getCurrentContentString();
  }

  public resetDirty(): void {
    this.setCheckpoint();
  }

  public getBaselineContent(): string {
    return this.baselineContent;
  }

  public destroy() {
    this.editor.destroy();
  }
}

/**
 * Creates and initializes an EditorController instance.
 */
export function createEditor(
  options: EditorControllerOptions = {},
): EditorController {
  return new EditorController(options);
}
