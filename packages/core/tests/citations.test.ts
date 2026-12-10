// @vitest-environment jsdom
// Citation and bibliography nodes (#575): rendering, style switching (into and out of footnotes),
// undo, HTML and Markdown round trips, DOCX output.
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import {
  createRichTextPreset,
  createDocxParts,
  getBibliographies,
  getCitations,
  getCitationSources,
  getCitationStyle,
  getDocumentStructureCommandItems,
  getEditorMarkdown,
  getFootnotes,
  type CslItem,
  type RichTextPresetOptions,
} from "../src";

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function make(content = "<p>Reading matters. Writing too.</p>", options: RichTextPresetOptions = {}) {
  const editor = new Editor({ extensions: createRichTextPreset({ citations: true, footnotes: true, ...options }), content });
  editors.push(editor);
  return editor;
}

const smith: CslItem = { id: "smith2020", type: "book", title: "A Book", author: [{ family: "Smith", given: "Jane" }], issued: { "date-parts": [[2020]] }, publisher: "Penguin" };
const lee: CslItem = { id: "lee2019", type: "article-journal", title: "An article", author: [{ family: "Lee", given: "Mo" }], issued: { "date-parts": [[2019]] }, "container-title": "Journal", volume: "2", page: "1-9" };

/** Position just before the full stop after `word`. */
function after(editor: Editor, word: string): number {
  let found = -1;
  editor.state.doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text!.includes(word)) found = pos + node.text!.indexOf(word) + word.length;
  });
  return found;
}

function withSources(editor: Editor) {
  editor.commands.addSource(smith);
  editor.commands.addSource(lee);
  editor.commands.setTextSelection(after(editor, "matters"));
  editor.commands.insertCitation({ items: [{ id: "smith2020", locator: "4" }] });
  editor.commands.setTextSelection(after(editor, "too"));
  editor.commands.insertCitation({ items: [{ id: "lee2019" }] });
  editor.commands.setTextSelection(editor.state.doc.content.size - 1);
  editor.commands.insertBibliography();
}

describe("citations", () => {
  it("renders citations and a bibliography in APA by default, keeping sources on the document", () => {
    const editor = make();
    withSources(editor);
    expect(getCitationStyle(editor.state.doc)).toBe("apa");
    expect(getCitationSources(editor.state.doc).map((s) => s.id)).toEqual(["smith2020", "lee2019"]);
    expect(editor.getJSON().attrs).toMatchObject({ citationSources: [smith, lee] });
    expect(editor.getText()).toContain("Reading matters(Smith, 2020, p. 4). Writing too(Lee, 2019).");
    const [bib] = getBibliographies(editor.state.doc);
    expect(bib.title).toBe("References");
    expect(bib.entries.map((e) => e.text)).toEqual(["Lee, M. (2019). An article. Journal, 2, 1–9.", "Smith, J. (2020). A Book. Penguin."]);
    expect(editor.getHTML()).toContain("<em>A Book</em>");
  });

  it("switches style in one undoable step, re-rendering everything", () => {
    const editor = make();
    withSources(editor);
    editor.commands.setCitationStyle("mla");
    expect(getCitations(editor.state.doc).map((c) => c.text)).toEqual(["(Smith 4)", "(Lee)"]);
    expect(getBibliographies(editor.state.doc)[0].title).toBe("Works Cited");
    editor.commands.setCitationStyle("ieee");
    expect(getCitations(editor.state.doc).map((c) => c.text)).toEqual(["[1, p. 4]", "[2]"]);
    editor.commands.undo();
    expect(getCitations(editor.state.doc).map((c) => c.text)).toEqual(["(Smith 4)", "(Lee)"]);
    expect(editor.commands.setCitationStyle("vancouver" as any)).toBe(false);
  });

  it("moves citations into footnotes for a note style and back out again", () => {
    const editor = make();
    withSources(editor);
    editor.commands.setCitationStyle("chicago-note");
    const notes = getCitations(editor.state.doc);
    expect(notes.every((c) => c.inNote)).toBe(true);
    expect(getFootnotes(editor.state.doc).map((f) => [f.number, f.text])).toEqual([
      [1, "Jane Smith, A Book (Penguin, 2020), 4."],
      [2, "Mo Lee, “An article,” Journal 2 (2019)."],
    ]);
    expect(editor.getText()).toContain("Reading matters[1]. Writing too[2].");
    // A new citation in a note style gets its own footnote; a later one is a short note.
    editor.commands.setTextSelection(after(editor, "Reading"));
    editor.commands.insertCitation({ items: [{ id: "lee2019", locator: "3" }] });
    expect(getFootnotes(editor.state.doc).map((f) => f.text)).toEqual(["Mo Lee, “An article,” Journal 2 (2019): 3.", "Jane Smith, A Book (Penguin, 2020), 4.", "Lee, “An article.”"]);
    editor.commands.setCitationStyle("apa");
    expect(getFootnotes(editor.state.doc)).toEqual([]);
    expect(editor.getText()).toContain("Reading(Lee, 2019, p. 3) matters(Smith, 2020, p. 4). Writing too(Lee, 2019).");
  });

  it("keeps a footnote that has other text when leaving a note style", () => {
    const editor = make();
    withSources(editor);
    editor.commands.setCitationStyle("chicago-note");
    const fn = getFootnotes(editor.state.doc)[0];
    editor.commands.updateFootnote(fn.id, "Compare");
    // The footnote now holds plain text only: the citation went with the replaced content.
    expect(getCitations(editor.state.doc)).toHaveLength(1);
    editor.commands.setCitationStyle("mla");
    expect(getFootnotes(editor.state.doc).map((f) => f.text)).toEqual(["Compare"]);
  });

  it("brings sources and style back from HTML, and survives a copy into another editor", () => {
    const editor = make();
    withSources(editor);
    editor.commands.setCitationStyle("chicago-author-date");
    const copy = make(editor.getHTML());
    expect(getCitationStyle(copy.state.doc)).toBe("chicago-author-date");
    expect(getCitationSources(copy.state.doc).map((s) => s.id).sort()).toEqual(["lee2019", "smith2020"]);
    expect(getCitations(copy.state.doc).map((c) => c.text)).toEqual(["(Smith 2020, 4)", "(Lee 2019)"]);
  });

  it("lists every source with includeUncited, and shows missing sources", () => {
    const editor = make();
    editor.commands.addSource(smith);
    editor.commands.addSource(lee);
    editor.commands.setTextSelection(after(editor, "matters"));
    editor.commands.insertCitation({ items: [{ id: "smith2020" }] });
    editor.commands.setTextSelection(editor.state.doc.content.size - 1);
    editor.commands.insertBibliography({ includeUncited: true, title: "Sources" });
    expect(getBibliographies(editor.state.doc)[0]).toMatchObject({ title: "Sources", includeUncited: true });
    expect(getBibliographies(editor.state.doc)[0].entries).toHaveLength(2);
    editor.commands.removeSource("smith2020");
    expect(getCitations(editor.state.doc)[0].missing).toEqual(["smith2020"]);
    expect(editor.getHTML()).toContain('data-missing="true"');
    expect(getCitationSources(editor.state.doc).map((s) => s.id)).toEqual(["lee2019"]);
  });

  it("writes Pandoc citations to Markdown", () => {
    const editor = make(undefined, { markdown: true });
    withSources(editor);
    const md = getEditorMarkdown(editor);
    expect(md).toContain("Reading matters[@smith2020, p. 4]. Writing too[@lee2019].");
    expect(md).toContain("**References**");
    expect(md).toContain("Smith, J. (2020). *A Book*. Penguin.");
  });

  it("writes citations and the bibliography to DOCX as text, with italics", () => {
    const editor = make();
    withSources(editor);
    const { parts, report } = createDocxParts(editor);
    const data = parts.find((p) => p.name === "word/document.xml")!.data;
    const xml = typeof data === "string" ? data : new TextDecoder().decode(data);
    expect(xml).toContain("(Smith, 2020, p. 4)");
    expect(xml).toContain("References");
    expect(xml).toMatch(/<w:i\/>.*A Book/);
    expect(JSON.stringify(report.dropped)).not.toMatch(/citation|bibliography/);
  });

  it("offers citation and bibliography menu items", () => {
    const editor = make();
    editor.commands.addSource(smith);
    const items = getDocumentStructureCommandItems(editor, "cit");
    expect(items.map((i) => i.id)).toEqual(["citation"]);
    expect(items[0].requires).toBe("sources");
    editor.commands.setTextSelection(after(editor, "matters"));
    expect(items[0].run(editor, { items: [{ id: "smith2020" }] })).toBe(true);
    expect(getDocumentStructureCommandItems(editor, "bib").map((i) => i.id)).toEqual(["bibliography"]);
  });
});
