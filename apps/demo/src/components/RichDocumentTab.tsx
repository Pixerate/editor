import React, { useMemo, useState } from "react";
import {
  useEditor,
  EditorContent,
  BubbleMenu,
  OutlinePanel,
  CitationSourcesPanel,
  CitationPicker,
  useFileImport,
  useAgentToolProvider,
  FindReplaceBar,
  StylesGallery,
  InsertTableGrid,
  TableToolbar,
  TableBubbleMenu,
  useRegisterCommands,
  ExportDocxButton,
  createReactChartNodeView,
  StyleFindings,
  useRichTextStyleFindings,
} from "@pixerate/editor-react";
import { CommentStore, DEFAULT_TABLE_TOOLBAR, createTableCommands, getCrossReferenceTargets } from "@pixerate/editor";
import type { DocxExportReport } from "@pixerate/editor/export";
import { createRichTextToolProvider } from "@pixerate/editor/agent";
import { createRichTextStyleToolProvider } from "@pixerate/editor";
import { demoStyles } from "../houseStyles";
import {
  Bold,
  Italic,
  Underline as UnderlineIcon,
  Heading1,
  Heading2,
  List,
  ListOrdered,
  CheckSquare,
  Smile,
  Palette,
  ListTree,
  Superscript,
  Bookmark,
  Link2,
  Upload,
  Wand2,
  Search,
  Table as TableIcon,
  BarChart3,
  TrendingUp,
  FileText,
  FileInput,
} from "lucide-react";
import { demoCommandRegistry, demoToolRegistry } from "../agentTools";
import { RichDocumentAutosave } from "./RichDocumentAutosave";
import { AgentScriptPanel } from "./AgentScriptPanel";
import { EditorPage, EditorPanel } from "./EditorPage";
import { ReviewDemoSection } from "./ReviewDemoSection";
import { demoTextPresence } from "../agentScript";
import { DOCUMENT_SCRIPTS } from "../agentScripts";
import { samplePdfFile, samplePdfRegistry } from "../samplePdf";

/** The chart inserted by the toolbar's chart button. */
const NEW_CHART = {
  type: "bar" as const,
  title: "Quarterly revenue",
  categories: ["Q1", "Q2", "Q3", "Q4"],
  series: [
    { id: "north", name: "North", values: [42, 48, 51, 60] },
    { id: "south", name: "South", values: [30, 35, 33, 41] },
  ],
};

const DEMO_CHART = {
  type: "line",
  title: "Weekly active editors",
  categories: ["W1", "W2", "W3", "W4", "W5", "W6"],
  series: [
    { id: "react", name: "React", values: [120, 135, 150, 148, 170, 190] },
    { id: "svelte", name: "Svelte", values: [80, 92, 101, 118, 125, 140] },
  ],
};

const attr = (value: unknown) => JSON.stringify(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** Charts are edited in place by the React node view (read-only until clicked). */
const CHART_NODE_VIEW = createReactChartNodeView();

const INITIAL_CONTENT = `
  <h1 id="h-welcome">Welcome to Rich Text Document Editing</h1>
  <nav data-type="table-of-contents" data-title="Contents"></nav>
  <p>This editor demonstrates standard document rich text capabilities shared across React and Svelte packages.<sup data-type="footnote-reference" data-id="fn-demo"></sup></p>
  <h2 id="h-typing">Typing aids</h2>
  <p>Try typing smilies like <code>:)</code> or <code>&lt;3</code> or <code>/shrug</code> to see auto-conversion!</p>
  <p>Hex colors like #ef4444 or #3b82f6 are highlighted automatically in real time.</p>
  <p>Autocorrect is on: type <code>"quotes"</code>, <code>--</code>, <code>(c)</code>, <code>1/2</code> or start a sentence in lower case.</p>
  <h2 id="h-structure">Document structure</h2>
  <p>The <span data-bookmark-id="bm-demo" data-bookmark-name="structure-note">outline panel</span> on the left follows the headings. Insert a table of contents, footnotes, bookmarks and cross-references from the toolbar. This sentence refers back to <a data-type="cross-reference" data-target-type="bookmark" data-target-id="bm-demo"></a>.</p>
  <h3 id="h-lists">Lists</h3>
  <ul>
    <li>Interactive bubble menu on text selection</li>
    <li>Task lists and rich formatting</li>
  </ul>
  <h2 id="h-tables">Tables</h2>
  <p>Insert a table from the grid picker in the toolbar. With the cursor in a table, the table toolbar adds and deletes rows and columns, merges and splits cells, toggles header rows, columns and cells, and aligns cells; Tab moves to the next cell. Drag a column border to resize it.</p>
  <table><tbody>
    <tr><th><p>Feature</p></th><th><p>React</p></th><th><p>Svelte</p></th></tr>
    <tr><td><p>Table toolbar and bubble menu</p></td><td><p>TableToolbar</p></td><td><p>TableToolbar</p></td></tr>
    <tr><td><p>Insert-table grid</p></td><td colspan="2"><p>InsertTableGrid (both)</p></td></tr>
  </tbody></table>
  <h2 id="h-charts">Charts</h2>
  <p>Charts are live document nodes: click one to edit it on the canvas, in the inspector or in the data grid; undo works like any other edit. Markdown export writes a <code>mermaid</code> block, DOCX import inserts embedded Word charts as charts, and agents use <code>insert_chart</code>, <code>list_document_charts</code> and <code>update_chart_in_document</code>. Sparklines sit inline: signups <span data-type="sparkline" data-values="[3,5,4,8,9,12]" data-kind="line"></span> and margin <span data-type="sparkline" data-values="[2,-1,3,4,-2,5]" data-kind="column"></span>.</p>
  <div data-type="chart" data-chart-id="chart-demo" data-height="280" data-chart="${attr(DEMO_CHART)}"></div>
  <h2 id="h-review">Review and Word export</h2>
  <p>This paragraph carries <span data-comment-id="demo-comment">a comment thread with a reply</span> and tracked changes: <del data-change-type="deletion" data-change-id="demo-del" data-author-id="ana" data-author-name="Ana Editor" data-created-at="1767225600000">old wording</del><ins data-change-type="insertion" data-change-id="demo-ins" data-author-id="ana" data-author-name="Ana Editor" data-created-at="1767225600000">new wording</ins>. “Export to Word” writes them to a <code>.docx</code> with authors, dates, replies and resolved state.</p>
  <h2 id="h-import">Import and clipboard</h2>
  <p>Drop a <code>.md</code>, <code>.html</code>, <code>.txt</code> or <code>.rtf</code> file onto the editor (it lands at the drop position) or use “Import file”. “Import sample PDF” runs PDF layout analysis (columns, headings, lists, tables, running headers) on a generated fixture; untick “Detect structure” for the plain fallback. Copy and paste keeps footnotes, bookmarks and cross-references intact between editors (rich clipboard).</p>
  <section data-type="footnotes"><ol><li data-type="footnote" data-id="fn-demo"><p>Footnotes are numbered automatically and listed at the end of the document.</p></li></ol></section>
`;

/** A compact subset of the table toolbar for the bubble menu. */
const QUICK_TABLE_ITEMS = DEFAULT_TABLE_TOOLBAR.filter((item) =>
  ["addRowAfter", "addColumnAfter", "deleteRow", "deleteColumn", "toggleHeaderRow"].includes(item.id),
);

const RichDocumentDemo: React.FC = () => {
  const [corrections, setCorrections] = useState<string[]>([]);
  const [importMessage, setImportMessage] = useState<string | null>(null);
  const [bookmarkName, setBookmarkName] = useState("");
  const [crossRefTarget, setCrossRefTarget] = useState("");
  const [citing, setCiting] = useState(false);
  const [tablePickerOpen, setTablePickerOpen] = useState(false);
  const [exportMessage, setExportMessage] = useState<string | null>(null);
  const commentStore = useMemo(
    () =>
      new CommentStore({
        threads: [
          {
            id: "demo-comment",
            anchor: null,
            author: { id: "ana", name: "Ana Editor" },
            createdAt: 1767225600000,
            body: "Should this mention the export?",
            replies: [{ id: "demo-reply", author: { id: "you", name: "You" }, body: "Yes, it now does.", createdAt: 1767229200000 }],
            resolved: false,
            orphaned: false,
          },
        ],
      }),
    [],
  );

  const editor = useEditor({
    content: INITIAL_CONTENT,
    richTextOptions: {
      placeholder: "Write something extraordinary...",
      enableSmilies: true,
      enableColorHighlighter: true,
      outline: true,
      tableOfContents: true,
      footnotes: true,
      bookmarks: true,
      crossReferences: true,
      citations: true,
      findReplace: true,
      paragraphStyles: true,
      chart: { nodeView: CHART_NODE_VIEW },
      inlineStickers: true,
      comments: { store: commentStore, author: { id: "you", name: "You" } },
      trackChanges: { enabled: false, author: { id: "you", name: "You" } },
      autocorrect: {
        onCorrection: (c) =>
          setCorrections((prev) => [`${c.original} → ${c.replacement}`, ...prev].slice(0, 5)),
      },
    },
    fileImport: {
      onImport: (outcome, file) =>
        setImportMessage(`Imported ${file.name ?? "file"} with the ${outcome.adapterId} adapter.`),
      onImportError: (error, file) =>
        setImportMessage(`Could not import ${file.name ?? "file"}: ${error.message}`),
    },
    richClipboard: true,
    editorProps: {
      attributes: {
        class:
          "pixerate-doc w-full bg-slate-900 border border-slate-800 rounded-lg p-6 font-sans text-sm leading-relaxed text-slate-100 min-h-[220px] focus:outline-none",
      },
    },
  });

  const fileImport = useFileImport(editor, {
    onImport: (outcome, file) =>
      setImportMessage(`Imported ${file.name ?? "file"} with the ${outcome.adapterId} adapter.`),
  });

  // PDF structure detection on a generated two-page fixture (no pdf.js needed).
  const [detectPdfStructure, setDetectPdfStructure] = useState(true);
  const sampleImport = useFileImport(editor, {
    registry: samplePdfRegistry,
    adapterOptions: { pdf: { structure: detectPdfStructure } },
  });
  const pdfSummary = sampleImport.structureSummary;

  const provider = useMemo(
    () => (editor ? createRichTextToolProvider(editor, { id: "document", namespace: "doc", presence: demoTextPresence() }) : null),
    [editor]
  );
  useAgentToolProvider(demoToolRegistry, provider);
  // House style for documents: check_rich_text_style / fix_rich_text_style join the doc toolset.
  const styleProvider = useMemo(() => (editor ? createRichTextStyleToolProvider(editor, demoStyles, { namespace: "doc" }) : null), [editor]);
  useAgentToolProvider(demoToolRegistry, styleProvider);
  const houseStyle = useRichTextStyleFindings(demoStyles, editor);

  // Table commands in the command palette (⌘K) and for agents (commands__run_command).
  const tableCommands = useMemo(() => (editor ? createTableCommands(editor) : null), [editor]);
  useRegisterCommands(demoCommandRegistry, tableCommands);

  if (!editor) return null;

  const targets = getCrossReferenceTargets(editor.state.doc);
  const selectedTarget = targets.find((t) => `${t.type}:${t.id}` === crossRefTarget) ?? targets[0];

  const btn = (active = false) =>
    `p-2 rounded hover:bg-slate-800 transition-colors ${
      active ? "bg-rose-500/20 text-rose-300" : "text-slate-400"
    }`;

  return (
    <div className="space-y-4">
      <RichDocumentAutosave editor={editor} />
      {/* Editor Toolbar */}
      <div className="bg-slate-900/80 border border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-1 shadow-md">
        <StylesGallery
          editor={editor}
          itemClassName="rounded px-2 py-1 text-left text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-40"
          activeItemClassName="bg-rose-500/20 text-rose-300"
        />

        <div className="w-px h-5 bg-slate-800 mx-1" />

        <button onClick={() => editor.chain().focus().toggleBold().run()} className={btn(editor.isActive("bold"))} title="Bold">
          <Bold className="w-4 h-4" />
        </button>
        <button onClick={() => editor.chain().focus().toggleItalic().run()} className={btn(editor.isActive("italic"))} title="Italic">
          <Italic className="w-4 h-4" />
        </button>
        <button onClick={() => editor.chain().focus().toggleUnderline().run()} className={btn(editor.isActive("underline"))} title="Underline">
          <UnderlineIcon className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-slate-800 mx-1" />

        <button onClick={() => editor.chain().focus().toggleHeading({ level: 1 }).run()} className={btn(editor.isActive("heading", { level: 1 }))} title="Heading 1">
          <Heading1 className="w-4 h-4" />
        </button>
        <button onClick={() => editor.chain().focus().toggleHeading({ level: 2 }).run()} className={btn(editor.isActive("heading", { level: 2 }))} title="Heading 2">
          <Heading2 className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-slate-800 mx-1" />

        <button onClick={() => editor.chain().focus().toggleBulletList().run()} className={btn(editor.isActive("bulletList"))} title="Bullet List">
          <List className="w-4 h-4" />
        </button>
        <button onClick={() => editor.chain().focus().toggleOrderedList().run()} className={btn(editor.isActive("orderedList"))} title="Ordered List">
          <ListOrdered className="w-4 h-4" />
        </button>
        <button onClick={() => editor.chain().focus().toggleTaskList().run()} className={btn(editor.isActive("taskList"))} title="Task List">
          <CheckSquare className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-slate-800 mx-1" />

        <div className="relative">
          <button
            onClick={() => setTablePickerOpen((open) => !open)}
            className={btn(tablePickerOpen || editor.isActive("table"))}
            title="Insert table"
            aria-expanded={tablePickerOpen}
          >
            <TableIcon className="w-4 h-4" />
          </button>
          {tablePickerOpen && (
            <div className="absolute left-0 top-full z-30 mt-1">
              <InsertTableGrid
                editor={editor}
                className="inline-flex flex-col gap-1 rounded-md border border-slate-700 bg-slate-900 p-2 text-xs text-slate-300 shadow-xl"
                cellClassName="h-4 w-4 rounded-sm border border-slate-700 bg-slate-950 disabled:opacity-40 data-[active=true]:border-rose-400 data-[active=true]:bg-rose-500/30"
                activeCellClassName=""
                onInsert={() => setTablePickerOpen(false)}
              />
            </div>
          )}
        </div>
        <button onClick={() => editor.chain().focus().insertChart({ spec: NEW_CHART }).run()} className={btn(editor.isActive("chart"))} title="Insert chart">
          <BarChart3 className="w-4 h-4" />
        </button>
        <button
          onClick={() => editor.chain().focus().insertSparkline({ values: [4, 6, 5, 9, 7, 11] }).run()}
          className={btn()}
          title="Insert sparkline"
        >
          <TrendingUp className="w-4 h-4" />
        </button>
        <button onClick={() => editor.chain().focus().insertTableOfContents().run()} className={btn()} title="Insert table of contents">
          <ListTree className="w-4 h-4" />
        </button>
        <button onClick={() => editor.chain().focus().insertFootnote().run()} className={btn()} title="Insert footnote">
          <Superscript className="w-4 h-4" />
        </button>

        <div className="w-px h-5 bg-slate-800 mx-1" />

        <button
          onClick={() => editor.chain().focus().openFindReplace({ mode: "replace" }).run()}
          className={btn()}
          title="Find and replace (Mod+F / Mod+H)"
        >
          <Search className="w-4 h-4" />
        </button>
      </div>

      {/* Table toolbar: shown while the cursor is in a table */}
      <TableToolbar
        editor={editor}
        className="bg-slate-900/80 border border-slate-800 rounded-xl px-3 py-2 flex flex-wrap items-center gap-1 text-xs"
        buttonClassName="whitespace-nowrap px-2 py-1 rounded text-slate-300 hover:bg-slate-800 disabled:opacity-40 disabled:hover:bg-transparent"
        activeButtonClassName="bg-rose-500/20 text-rose-300"
        separatorClassName="w-px h-4 bg-slate-700 mx-1"
      />

      {/* Import and export results (a dropped file imports too, so these show next to the editor). */}
      {(exportMessage || importMessage || fileImport.error || pdfSummary) && (
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
          {exportMessage && (
            <span className="text-emerald-300" data-testid="export-status">
              {exportMessage}
            </span>
          )}
          {(importMessage || fileImport.error) && (
            <span className={fileImport.error ? "text-red-400" : "text-emerald-300"} data-testid="import-status">
              {fileImport.error ? fileImport.error.message : importMessage}
            </span>
          )}
          {pdfSummary && (
            <span className="text-emerald-300" data-testid="pdf-structure-summary">
              {pdfSummary.mode === "plain"
                ? `Plain import: ${pdfSummary.paragraphs} paragraphs`
                : `${pdfSummary.headings} headings, ${pdfSummary.lists} lists, ${pdfSummary.tables} tables, ` +
                  `${pdfSummary.multiColumnPages} multi-column page(s) · confidence ${Math.round(pdfSummary.confidence * 100)}%`}
            </span>
          )}
        </div>
      )}

      <EditorPanel id="references" label="References" icon={Bookmark}>
        <div className="space-y-3 text-xs">
          <form
            className="space-y-1.5"
            onSubmit={(e) => {
              e.preventDefault();
              if (!bookmarkName.trim()) return;
              if (editor.chain().focus().setBookmark({ name: bookmarkName.trim() }).run()) {
                setBookmarkName("");
              }
            }}
          >
            <label className="flex items-center gap-1.5 text-slate-400">
              <Bookmark className="w-3.5 h-3.5 text-amber-400" /> Bookmark the selection
            </label>
            <div className="flex gap-1.5">
              <input
                value={bookmarkName}
                onChange={(e) => setBookmarkName(e.target.value)}
                placeholder="Bookmark name"
                aria-label="Bookmark name"
                className="min-w-0 flex-1 bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-200 focus:outline-none focus:ring-1 focus:ring-rose-500/50"
              />
              <button type="submit" className="px-2 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50">
                Bookmark selection
              </button>
            </div>
          </form>

          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-slate-400">
              <Link2 className="w-3.5 h-3.5 text-sky-400" /> Cross-reference a heading or bookmark
            </div>
            <div className="flex gap-1.5">
              <select
                value={selectedTarget ? `${selectedTarget.type}:${selectedTarget.id}` : ""}
                onChange={(e) => setCrossRefTarget(e.target.value)}
                aria-label="Cross-reference target"
                className="min-w-0 flex-1 bg-slate-950 border border-slate-800 rounded px-2 py-1 text-slate-200"
              >
                {targets.length === 0 && <option value="">No headings or bookmarks</option>}
                {targets.map((t) => (
                  <option key={`${t.type}:${t.id}`} value={`${t.type}:${t.id}`}>
                    {t.type === "heading" ? `H${t.level}: ${t.text}` : `Bookmark: ${t.name}`}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!selectedTarget}
                onClick={() =>
                  selectedTarget &&
                  editor
                    .chain()
                    .focus()
                    .insertCrossReference({ targetType: selectedTarget.type, targetId: selectedTarget.id })
                    .run()
                }
                className="px-2 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50"
              >
                Insert cross-reference
              </button>
            </div>
          </div>
        </div>
      </EditorPanel>

      <EditorPanel id="import" label="Import & export" icon={FileInput}>
        <div className="space-y-3 text-xs">
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => void fileImport.openFilePicker()}
              disabled={fileImport.isImporting}
              className="flex items-center gap-1.5 px-2 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50"
              title={`Accepts ${fileImport.accept}`}
            >
              <Upload className="w-3.5 h-3.5" /> {fileImport.isImporting ? "Importing…" : "Import file"}
            </button>
            <ExportDocxButton
              editor={editor}
              title="Rich document demo"
              author={{ id: "you", name: "You" }}
              className="flex items-center gap-1.5 px-2 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50"
              onExported={(report: DocxExportReport) =>
                setExportMessage(
                  `Exported ${report.written.paragraphs} paragraphs, ${report.written.comments} comment(s), ` +
                    `${report.written.trackedChanges} tracked change(s)` +
                    (report.dropped.length ? `; left out: ${report.dropped.map((d) => `${d.name} (${d.reason})`).join(", ")}` : ""),
                )
              }
            />
          </div>
          <p className="text-slate-400">Or drop a <code>.md</code>, <code>.html</code>, <code>.txt</code> or <code>.rtf</code> file onto the editor.</p>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void sampleImport.importFiles([samplePdfFile()])}
              disabled={sampleImport.isImporting}
              className="flex items-center gap-1.5 px-2 py-1 rounded border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-200 disabled:opacity-50"
              title="Imports a generated two-column PDF fixture through the PDF adapter"
            >
              <Upload className="w-3.5 h-3.5" /> Import sample PDF
            </button>
            <label className="flex items-center gap-1 text-slate-300">
              <input
                type="checkbox"
                checked={detectPdfStructure}
                onChange={(e) => setDetectPdfStructure(e.target.checked)}
              />
              Detect structure
            </label>
          </div>
        </div>
      </EditorPanel>

      <EditorPanel id="house-style" label="House style">
        <div className="text-slate-200" data-testid="document-house-style">
          <StyleFindings
            report={houseStyle.report}
            title="Org: Acme writing style"
            onSelect={(f) => {
              const t = f.target as { from: number; to: number } | undefined;
              if (editor && t) editor.chain().focus().setTextSelection({ from: t.from, to: t.to }).run();
            }}
          />
          {houseStyle.error && <p className="text-xs text-rose-400">{houseStyle.error}</p>}
        </div>
      </EditorPanel>

      <EditorPanel id="tips" label="Tips">
        <ul className="space-y-1.5 text-xs leading-relaxed text-slate-400">
          <li className="flex gap-1.5"><Smile className="mt-0.5 w-3.5 h-3.5 shrink-0 text-amber-400" /> Smilies: type <code>:)</code>, <code>&lt;3</code> or <code>/shrug</code>.</li>
          <li className="flex gap-1.5"><Palette className="mt-0.5 w-3.5 h-3.5 shrink-0 text-blue-400" /> Hex colours like #ef4444 are highlighted as you type.</li>
          <li className="flex gap-1.5"><Wand2 className="mt-0.5 w-3.5 h-3.5 shrink-0 text-emerald-400" /> Autocorrect fixes quotes, dashes, fractions and sentence case; the outline lists what it changed.</li>
          <li>Mod+F finds, Mod+H replaces. Tab moves between table cells; drag a column border to resize it.</li>
          <li>Click a chart to edit it on its canvas, in the inspector or in the data grid.</li>
          <li>Copy and paste between editors keeps footnotes, bookmarks and cross-references (rich clipboard).</li>
        </ul>
      </EditorPanel>

      <div className="grid gap-4 md:grid-cols-[14rem_minmax(0,1fr)]">
        <aside className="bg-slate-900/60 border border-slate-800 rounded-xl p-3 h-fit md:sticky md:top-32 space-y-4">
          <OutlinePanel
            editor={editor}
            title={
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Outline
              </span>
            }
            className="flex flex-col gap-1 text-xs text-slate-300"
            itemClassName="w-full truncate rounded px-2 py-1 text-left hover:bg-slate-800"
            activeItemClassName="bg-rose-500/15 text-rose-300 font-semibold"
          />
          <CitationSourcesPanel
            editor={editor}
            title={
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Sources
              </span>
            }
            className="flex flex-col gap-1 text-xs text-slate-300"
          />
          <div className="text-xs text-slate-300">
            {citing ? (
              <CitationPicker editor={editor} onInsert={() => setCiting(false)} onCancel={() => setCiting(false)} />
            ) : (
              <button type="button" className="rounded px-2 py-1 hover:bg-slate-800" onClick={() => setCiting(true)}>
                Cite a source…
              </button>
            )}
          </div>
          <div>
            <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mb-1">
              Autocorrections
            </div>
            {corrections.length === 0 ? (
              <div className="text-xs text-slate-500 italic">None yet</div>
            ) : (
              <ul className="text-xs font-mono text-emerald-300 space-y-0.5" data-testid="autocorrect-log">
                {corrections.map((c, i) => (
                  <li key={i}>{c}</li>
                ))}
              </ul>
            )}
          </div>
        </aside>

        {/* Editor Content Area */}
        <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-5 shadow-xl relative min-w-0">
          <BubbleMenu editor={editor} className="bg-slate-800 text-slate-100 border border-slate-700 shadow-xl rounded-md p-1 flex items-center gap-1">
            <button
              onClick={() => editor.chain().focus().toggleBold().run()}
              className={`px-2 py-1 text-xs rounded hover:bg-slate-700 ${editor.isActive("bold") ? "font-bold text-rose-400" : ""}`}
            >
              Bold
            </button>
            <button
              onClick={() => editor.chain().focus().toggleItalic().run()}
              className={`px-2 py-1 text-xs rounded hover:bg-slate-700 ${editor.isActive("italic") ? "italic text-rose-400" : ""}`}
            >
              Italic
            </button>
            <button
              onClick={() => editor.chain().focus().toggleUnderline().run()}
              className={`px-2 py-1 text-xs rounded hover:bg-slate-700 ${editor.isActive("underline") ? "underline text-rose-400" : ""}`}
            >
              Underline
            </button>
          </BubbleMenu>

          <TableBubbleMenu
            editor={editor}
            className="bg-slate-800 text-slate-100 border border-slate-700 shadow-xl rounded-md p-1"
            options={{ placement: "bottom" }}
          >
            <TableToolbar
              editor={editor}
              items={QUICK_TABLE_ITEMS}
              className="flex items-center gap-1 text-xs"
              buttonClassName="whitespace-nowrap px-2 py-1 rounded hover:bg-slate-700 disabled:opacity-40"
              activeButtonClassName="text-rose-400"
            />
          </TableBubbleMenu>

          <FindReplaceBar editor={editor} className="mb-3 flex flex-col gap-1 rounded-md border border-border bg-background p-1 text-sm shadow-sm" />
          <EditorContent editor={editor} />
        </div>
      </div>
      <AgentScriptPanel scripts={DOCUMENT_SCRIPTS} hint="Plays a scripted agent turn with the doc__* tools: it edits a sentence by position and inserts a live chart block." />
    </div>
  );
};

const RICH_VIEWS = [
  { id: "document", label: "Document", render: () => <RichDocumentDemo /> },
  { id: "review", label: "Review mode", render: () => <ReviewDemoSection /> },
];

export const RichDocumentTab: React.FC = () => (
  <EditorPage
    tab="rich"
    title="Documents"
    icon={FileText}
    description="A rich-text document editor with tables, charts, footnotes, comments and tracked changes, that imports Markdown, HTML and PDF and exports Word."
    views={RICH_VIEWS}
  />
);
