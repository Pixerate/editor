// @vitest-environment jsdom
// Pandoc citations read back from Markdown (#1036): the parser, both Markdown paths, round trips
// with the Markdown export, and the convert_pandoc_citations tool.
import { afterEach, describe, expect, it } from "vitest";
import { Editor } from "@tiptap/core";
import { ToolRegistry, createRichTextToolProvider } from "../src/agent";
import {
  EditorController,
  createRichTextPreset,
  findPandocCitations,
  getCitations,
  getCitationSources,
  getEditorMarkdown,
  getFootnotes,
  markdownToTipTapHtml,
  pandocCitation,
  type CitationInput,
  type CslItem,
  type PandocCitationReport,
} from "../src";

const smith: CslItem = { id: "smith2020", type: "book", title: "A Book", author: [{ family: "Smith", given: "Jane" }], issued: { "date-parts": [[2020]] }, publisher: "Penguin" };
const lee: CslItem = { id: "lee2019", type: "article-journal", title: "An article", author: [{ family: "Lee", given: "Mo" }, { family: "Park", given: "Su" }], issued: { "date-parts": [[2019]] }, "container-title": "Journal" };
const KNOWN = { knownIds: ["smith2020", "lee2019", "doe:99"] };

const editors: Editor[] = [];
afterEach(() => editors.splice(0).forEach((e) => e.destroy()));

function make(content = "<p></p>", options: Record<string, unknown> = {}) {
  const editor = new Editor({ extensions: createRichTextPreset({ citations: true, footnotes: true, markdown: true, ...options }), content });
  editors.push(editor);
  return editor;
}

describe("findPandocCitations", () => {
  it("reads bracketed citations with locators, labels, prefixes, suffixes and suppressed authors", () => {
    const text = "A [@smith2020]. B [@smith2020, p. 12]. C [see @smith2020, chap. 2 for more; also @lee2019]. D [-@lee2019, pp. 3-5]. E [@{doe:99}, sec. 4].";
    expect(findPandocCitations(text, KNOWN).map(({ text, items, suppressAuthor, narrative }) => ({ text, items, suppressAuthor, narrative }))).toEqual([
      { text: "[@smith2020]", items: [{ id: "smith2020" }], suppressAuthor: false, narrative: false },
      { text: "[@smith2020, p. 12]", items: [{ id: "smith2020", locator: "12" }], suppressAuthor: false, narrative: false },
      {
        text: "[see @smith2020, chap. 2 for more; also @lee2019]",
        items: [{ id: "smith2020", prefix: "see", locator: "2", label: "chapter", suffix: "for more" }, { id: "lee2019", prefix: "also" }],
        suppressAuthor: false,
        narrative: false,
      },
      { text: "[-@lee2019, pp. 3-5]", items: [{ id: "lee2019", locator: "3-5" }], suppressAuthor: true, narrative: false },
      { text: "[@{doe:99}, sec. 4]", items: [{ id: "doe:99", locator: "4", label: "section" }], suppressAuthor: false, narrative: false },
    ]);
  });

  it("reads a narrative @key of a known source, with an optional bracketed locator", () => {
    const found = findPandocCitations("As @smith2020 [p. 33] says, and @lee2019 agrees. Mail jo@smith2020.org or ask @someone.", KNOWN);
    expect(found.map((m) => [m.text, m.items, m.narrative])).toEqual([
      ["@smith2020 [p. 33]", [{ id: "smith2020", locator: "33" }], true],
      ["@lee2019", [{ id: "lee2019" }], true],
    ]);
  });

  it("lists unknown keys in brackets, and leaves links, footnotes, images and escapes alone", () => {
    const found = findPandocCitations("[@smith2020; @nobody] [text](http://x) [@smith2020][ref] ![@smith2020](a.png) [^1] \\[@smith2020] [no key here]", KNOWN);
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ text: "[@smith2020; @nobody]", unknown: ["nobody"] });
    // Without known ids every bracketed key is accepted, but a bare @name never is.
    expect(findPandocCitations("[@anything] @anything").map((m) => m.text)).toEqual(["[@anything]"]);
  });

  it("reads back everything pandocCitation writes", () => {
    const cases: CitationInput[] = [
      { items: [{ id: "smith2020" }] },
      { items: [{ id: "smith2020", locator: "4" }] },
      { items: [{ id: "smith2020", locator: "4-7", label: "chapter", prefix: "see", suffix: "for a review" }, { id: "lee2019", locator: "2", label: "figure" }] },
      { items: [{ id: "lee2019", locator: "iv", label: "volume" }], suppressAuthor: true },
      { items: [{ id: "smith2020", label: "line", locator: "10" }, { id: "lee2019", label: "paragraph", locator: "3" }] },
    ];
    for (const c of cases) {
      const [found] = findPandocCitations(pandocCitation(c), KNOWN);
      expect({ items: found.items, suppressAuthor: found.suppressAuthor }).toEqual({ items: c.items, suppressAuthor: !!c.suppressAuthor });
    }
  });
});

describe("Markdown import of Pandoc citations", () => {
  it("round-trips through the editor's Markdown (tiptap-markdown) when the sources are known", () => {
    const editor = make();
    editor.commands.addSource(smith);
    editor.commands.addSource(lee);
    const markdown = "Reading matters [see @smith2020, p. 4; @lee2019]. Writing too [-@lee2019].\n\nUnknown [@nobody, p. 2] and @someone stay.";
    editor.commands.setContent(markdown);
    expect(getCitations(editor.state.doc).map((c) => c.text)).toEqual(["(Lee & Park, 2019; see Smith, 2020, p. 4)", "(2019)"]);
    expect(editor.getText()).toContain("Unknown [@nobody, p. 2] and @someone stay.");
    expect((editor.storage as any).citation.markdownImport).toEqual({ citations: 2, unknownKeys: ["nobody"], unconverted: [{ text: "[@nobody, p. 2]", unknown: ["nobody"] }] });
    // Sources survive setContent (each citation carries its own).
    expect(getCitationSources(editor.state.doc).map((s) => s.id).sort()).toEqual(["lee2019", "smith2020"]);
    expect(getEditorMarkdown(editor)).toContain("Reading matters [see @smith2020, p. 4; @lee2019]. Writing too [-@lee2019].");
  });

  it("writes a narrative @key as the authors and a citation without the author", () => {
    const editor = make();
    editor.commands.addSource(lee);
    editor.commands.setContent("As @lee2019 [p. 3] shows, `@lee2019` in code stays.");
    expect(editor.getText()).toContain("As Lee and Park (2019, p. 3) shows, @lee2019 in code stays.");
    expect(getEditorMarkdown(editor)).toContain("As Lee and Park [-@lee2019, p. 3] shows");
  });

  it("leaves citations as text when the document has no sources", () => {
    const editor = make();
    editor.commands.setContent("See [@smith2020].");
    expect(getCitations(editor.state.doc)).toEqual([]);
    expect(editor.getText()).toContain("See [@smith2020].");
  });

  it("reads citations in markdownToTipTapHtml with citationSources, and reports unknown keys", () => {
    let report: PandocCitationReport | null = null;
    const html = markdownToTipTapHtml("Text [@smith2020, p. 4] and [@ghost].", { citationSources: [smith], onCitations: (r) => (report = r) });
    expect(html).toContain('<span data-type="citation" data-items="[{&quot;id&quot;:&quot;smith2020&quot;,&quot;locator&quot;:&quot;4&quot;}]"');
    expect(report).toEqual({ citations: 1, unknownKeys: ["ghost"], unconverted: [{ text: "[@ghost]", unknown: ["ghost"] }] });
    // Without sources nothing changes.
    expect(markdownToTipTapHtml("Text [@smith2020].")).toBe("<p>Text [@smith2020].</p>\n");
    // Loaded into a fresh editor, the citation brings its source.
    const editor = make(html, { markdown: false });
    expect(getCitationSources(editor.state.doc).map((s) => s.id)).toEqual(["smith2020"]);
    expect(getCitations(editor.state.doc)[0].text).toBe("(Smith, 2020, p. 4)");
  });

  it("uses the document's sources in EditorController.setMarkdown", () => {
    const controller = new EditorController({ extensions: createRichTextPreset({ citations: true }) });
    editors.push(controller.editor);
    controller.editor.commands.addSource(smith);
    controller.setMarkdown("New text [@smith2020].");
    expect(getCitations(controller.editor.state.doc).map((c) => c.text)).toEqual(["(Smith, 2020)"]);
  });
});

describe("convert_pandoc_citations", () => {
  function setup(content: string) {
    const editor = make(content, { markdown: false });
    const registry = new ToolRegistry();
    registry.register(createRichTextToolProvider(editor, { id: "doc", presence: false }));
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const result: any = await registry.callTool(name, args);
      return { error: result.isError ? (result.content[0].text as string) : null, value: result.structuredContent as any };
    };
    return { editor, call };
  }

  it("converts known citations in one undo step and reports unknown keys", async () => {
    const { editor, call } = setup("<p>Reading matters [@smith2020, p. 4]. As @lee2019 shows, [@ghost] is unknown. <code>[@smith2020]</code></p>");
    editor.commands.addSource(smith);
    editor.commands.addSource(lee);
    const before = editor.getText();
    const { error, value } = await call("convert_pandoc_citations");
    expect(error).toBeNull();
    expect(value.converted).toEqual([
      { text: "[@smith2020, p. 4]", sources: [{ id: "smith2020", locator: "4" }], citation: expect.objectContaining({ text: "(Smith, 2020, p. 4)" }) },
      { text: "@lee2019", sources: [{ id: "lee2019" }], narrative: true, citation: expect.objectContaining({ text: "(2019)", suppressAuthor: true }) },
    ]);
    expect(value.unconverted).toEqual([{ pos: expect.any(Number), text: "[@ghost]", unknownKeys: ["ghost"] }]);
    expect(value.unknownKeys).toEqual(["ghost"]);
    expect(editor.getText()).toContain("Reading matters (Smith, 2020, p. 4). As Lee and Park (2019) shows, [@ghost] is unknown. [@smith2020]");
    const pos = value.converted[0].citation.pos;
    expect(editor.state.doc.nodeAt(pos)?.type.name).toBe("citation");
    editor.commands.undo();
    expect(editor.getText()).toBe(before);
  });

  it("puts converted citations in footnotes with a note style", async () => {
    const { editor, call } = setup("<p>Reading matters [@smith2020].</p>");
    editor.commands.addSource(smith);
    editor.commands.setCitationStyle("chicago-note");
    const { value } = await call("convert_pandoc_citations");
    expect(value.converted[0].citation).toMatchObject({ inNote: true, text: "Jane Smith, A Book (Penguin, 2020)." });
    expect(getFootnotes(editor.state.doc)).toHaveLength(1);
  });

  it("limits to a range, and fails usefully", async () => {
    const { editor, call } = setup("<p>One [@smith2020].</p><p>Two [@smith2020].</p>");
    expect((await call("convert_pandoc_citations")).error).toMatch(/Nothing converted: "smith2020" is not a source\. The document has no sources\. Add it with add_source or import_sources/);
    editor.commands.addSource(smith);
    let second = 0;
    editor.state.doc.forEach((node, offset) => {
      if (node.textContent.startsWith("Two")) second = offset;
    });
    const { value } = await call("convert_pandoc_citations", { from: second, to: editor.state.doc.content.size });
    expect(value.converted).toHaveLength(1);
    expect(editor.getText()).toContain("One [@smith2020].");
    expect((await call("convert_pandoc_citations", { from: second, to: editor.state.doc.content.size })).error).toMatch(/No Pandoc citations .* in that range/);
    expect((await call("convert_pandoc_citations", { from: 5, to: 2 })).error).toMatch(/"from" \(5\) must not be after "to" \(2\)/);
    expect((await call("convert_pandoc_citations", { to: 9999 })).error).toMatch(/outside the document/);
    expect((await call("convert_pandoc_citations", { from: "a" })).error).toMatch(/from/);
  });
});
