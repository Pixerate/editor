---
name: pixerate-rich-text
description: How to read and edit Pixerate rich text documents and prompt editors through agent tools - reading text with document positions (get_text, find_text), minimal-diff edits (replace_range, replace_text, insert_text), formatting (format_text, set_block_type for headings and lists, set_text_align), selections, tables (edit_table and table.* commands), charts and sparklines embedded in a document, footnotes, bookmarks, cross-references, tables of contents, comments and tracked changes (add_comment, accept_change), find and replace commands, and prompt editing with templates, variables and instructions (prompt_* tools, get_editor_state, view_editor). Use when asked to write, rewrite, proofread, restructure or format a document, report, note, heading, paragraph or table, to insert a chart or sparkline into text, to add footnotes, cross-references or a table of contents, to comment, suggest edits or accept changes, or to edit an image-generation or LLM prompt with {{template}}, {variable} and __instruction__ tokens.
---

# Editing rich text documents and prompts

There are three text surfaces:

- **Rich text documents** (a TipTap / ProseMirror editor) use `get_text`, `find_text` and the
  document write tools. Positions are **ProseMirror document positions**, not character
  offsets into the plain text: every block boundary counts (position 1 is already inside the
  first block). Never compute positions from `get_text` content; get them from
  `find_text` matches or from `get_text {blocks: true}` (each paragraph, heading or table cell
  as `{type, from, to, text}`). Charts in a document have ids (from `list_document_charts`).
- **Markdown source editors** (Swash and other native editors on `PixerateMarkdown`) have the
  same tools under the same names: `get_text`, `find_text`, `insert_text`, `replace_range`,
  `replace_text`, `replace_selection`, `set_selection`, `format_text` (`bold`, `italic`,
  `strike`, `code`, `link`) and `set_block_type`, the `format.*` commands through `run_command`,
  and `check_text_mechanics` / `fix_text_mechanics`. Positions are **UTF-16 offsets into the
  Markdown source**, markers included (`**`, `# `, `- `). `get_text` returns the source for
  `text` and `markdown`; `format_text` and `set_block_type` write Markdown syntax for you, so
  don't type `**` or `#` yourself to format. Still take positions from `find_text` or
  `get_text {blocks: true}`; they shift after every edit, so find again rather than adding up.
- **Prompt editors** (a prompt with a variables map, often beside a canvas) use
  `get_editor_state` and the `prompt_*` tools. Positions are host-defined; read them from
  `get_editor_state` (`document.selection`, `document.text`).

Errors, namespacing (`doc-1__find_text`) and `run_commands` batching are covered by the
`pixerate-agent-tools` skill. Chart type, axis and colour choices are covered by
`pixerate-chart`; the same spec fields apply to charts in a document.

## Workflow skills

For these jobs, load the workflow skill too: it has the method, the checks between steps and
the pitfalls, and uses the tools below.

- `pixerate-rich-text-report`: a title and heading hierarchy, lists, tables, charts and a consistency pass.
- `pixerate-rich-text-revise`: proofreading, renaming terms with exceptions, tightening, minimal edits.

## Working method

1. **Read.** `get_text` (`format: "markdown"` shows headings, lists and tables compactly;
   add `blocks: true` when you will edit by position). For a prompt, `get_editor_state` with
   `includeCanvas: false`.
2. **Locate.** `find_text` for each phrase you will change. Use `before` / `after` context to
   pick the right match when a phrase occurs more than once.
3. **Write the smallest change.** `replace_range` on the matched `{from, to}`, or
   `replace_text` with `occurrence` for one known phrase. Rewrite a whole paragraph only when
   most of it changes. Each call is one undo step.
4. **Re-anchor after every write.** Positions after the edit point move. Use the `range`
   returned by the write, or call `find_text` again; never reuse positions read before a
   write that came earlier in the document. When making several position-based edits from
   one read, apply them from the end of the document backwards.
5. **Format.** Write the words first, then format them: `find_text` (or the write's `range`)
   gives the positions for `format_text` (bold, italic, links, colour...), `set_block_type`
   (headings, lists, quotes, code blocks) and `set_text_align`. Never type markdown such as
   `**bold**` or `# Heading`; it is inserted as those characters.
6. **Check.** `get_text` again (or `find_text` for the new wording) and confirm the result.
   For a prompt, `view_editor` shows how tokens render when layout matters.
7. **House style.** When the host has one (`get_style` with `domain: "rich-text"`), run
   `check_rich_text_style` after writing. `fix_rich_text_style` applies every certain fix
   (heading case, list endings, quotes, terms, numbers, dates) as one undo step; fix what it
   leaves (`left`: skipped heading levels, ambiguous dates, terms with no replacement) yourself
   with `replace_range` or `set_block_type`, then check again.
8. **Suggest, don't impose.** For an edit the person did not ask for (a house-style fix while
   they write, a clearer phrase), use `propose_text_edit` where the host offers it: they see
   the suggestion and take it or leave it. Pass the range and the text you read there as
   `expected`; leave `accept_text_proposal` to them unless they ask you to apply it.

## Best practices

- **Structure.** One H1 (the title), then H2 / H3 in order without skipping levels. Headings
  are short noun phrases that let a reader scan. Keep paragraphs to one idea, roughly 3 to 5
  sentences. Use a list for three or more parallel items, a numbered list only when order
  matters.
- **Front-load.** Lead each section and paragraph with its point; put caveats after.
- **Plain language.** Prefer short, active sentences and concrete words. Keep terminology
  consistent; a renamed term must be renamed everywhere (`replace_text` with
  `wholeWord: true`, `matchCase: true`).
- **Respect the author.** Preserve the existing voice, spelling variant and formatting.
  `replace_text` keeps the found text's formatting; `replace_range` inserts plain text, so use
  it for changes inside a run, not across differently formatted spans you want to keep.
- **Accessible tables.** Use tables for data with rows and columns, not for layout. Always
  give a header row (`withHeaderRow: true`, the default), and a header column when the first
  column labels rows. Avoid merged cells: they break reading order for screen readers and
  make data hard to reuse. Keep cell text short; align numbers right
  (`setCellAlignment` with `align: "right"`). Do not rely on cell colour alone to carry
  meaning.
- **Charts in text.** Introduce a chart in the sentence before it and state the takeaway in
  its title ("Revenue doubled in Q3", not "Revenue"). Use a sparkline for a trend inside a
  sentence or table cell and give it a `label` that says what it shows.
- **Review.** When the user asks you to suggest edits rather than make them, call
  `set_track_changes {enabled: true}` first so every write shows as a suggestion they can
  accept or reject, and turn it back off only if it was off before. Comment (`add_comment`)
  when a point needs the author's decision instead of a fix; keep each comment to one point and
  say what you suggest. Resolve threads you have addressed rather than deleting them. Read
  `list_changes` before accepting or rejecting, and act on ids one at a time unless the user
  asked for all.
- **Prompt hygiene.** Put everything that changes between runs in a `{variable}` and set it
  with `prompt_set_variable` rather than editing the text. Give variables descriptive
  snake_case names and, where useful, a default and a description:
  `{subject|a red fox|Describe the main subject}`. Reuse shared phrasing as a `{{template}}`
  instead of pasting it. Use `{?name}...{/name}` (kept when `name` is set) and
  `{!name}...{/name}` (kept when unset) for optional clauses. Keep `__instruction__` tokens
  short and imperative (`__no text in image__`). State subject, then setting, then style,
  then constraints.

## Tool reference

### Read

| Tool | Use it to |
| --- | --- |
| `get_text` | Read the document. `format`: `text` (default), `html` or `markdown`. `blocks: true` adds every textblock with `{type, from, to, text}` positions. Also returns the selection and document `size`. Call first. |
| `find_text` | Get positions of a phrase: returns `{total, truncated, matches: [{from, to, text, before, after}]}`. Literal by default; `matchCase`, `wholeWord`, `regex` (JavaScript syntax) default false; `maxResults` default 50 (max 500). Feed matches to `replace_range`, `insert_text` `at` or `set_selection`. |
| `list_document_charts` | List charts in document order (id, `pos`, type, title, categories, series ids and names, width, height, a plain-language description) and inline sparklines (pos, kind, values). `includeSpec: true` adds each full spec. Call before `update_chart_in_document`. |
| `get_editor_state` | Read a prompt editor: `document` (`text`, `variables`, `selection`, `isDirty`) and, when a canvas is attached, its nodes and edges. Pass `includeCanvas: false` when you only need the prompt. Positions for the `prompt_*` tools come from here. |
| `view_editor` | Capture an image of the editor (`scope`: `viewport` default or `canvas`; `format`: `jpeg` default or `png`; `maxEdge` default 1024 px). Use once after a batch of edits to check how tokens, tables or charts render; images cost tokens. Only present when the host supports capture. |

### Write

| Tool | Use it to |
| --- | --- |
| `replace_range` | Replace the content between `from` and `to` with literal `text` (newlines start new paragraphs). `from === to` inserts; empty `text` deletes. Returns the new `range` and document `size`. The default tool for minimal-diff edits. |
| `check_rich_text_style` | Check the document against the house style: heading case and levels, list endings, quotation marks, preferred terms, number and date formats, and the brand's text colours and fonts. Returns findings with a `target` `{from, to}` for `replace_range` (with `replacement` when the fix is certain), `fixable`, the checks that `ran` and those `skipped` with the reason. Run after writing and again after fixing. |
| `fix_rich_text_style` | Apply every certain house-style fix as one undo step (pass `checks` to limit it). Returns `fixed` and the findings `left` for you. Hidden on a read-only document. Run `check_rich_text_style` after. On Markdown text it also returns the `edits` it made. |
| `check_text_mechanics` | Check Markdown text (Swash and other Markdown editors) for the small, certain fixes: capital I, missing apostrophes (`its`, `id` and `ill` only where they're contractions), capitals at the start of sentences, a full stop or question mark at the end of a finished line, `OK`, a comma before a "but" that starts a clause, and spelling when the host has a spell checker. Never touches code, math, HTML, tables, links' addresses or URLs. Returns each finding's `check`, `text`, `replacement`, `{from, to}` and a sentence. Not house style: use `check_rich_text_style` for terms, formats and tone. |
| `fix_text_mechanics` | Apply every `check_text_mechanics` fix as one undo step (pass `checks` to limit it). Returns `fixed` and the count `byCheck`. Hidden on a read-only text. |
| `propose_text_edit` | Suggest replacing `from`..`to` of a text with `replacement` without changing it: the person accepts or dismisses it. Pass `expected` (the text you read there; refused if it changed), a short `title`, a one-sentence `rationale` and the `check` id when it comes from a check. Returns `proposalId`, the range, the `original` text and the title. The proposal moves as the person writes and is dropped if they edit its text. Use it for edits nobody asked for; take positions from `check_rich_text_style`, `check_text_mechanics` or `find_text`. |
| `list_text_proposals` | List pending text proposals with their current ranges, text, replacement, title, rationale, check and proposer, and `readOnly` (why accepting is refused, or null). Call before accepting or rejecting. |
| `accept_text_proposal` | Apply a pending proposal by `proposalId` as one undo step made by its proposer. Refuses on a read-only text, or when its text changed (it is dropped). Returns the replacement's new `{from, to}`, `text` and the undo step name. Only when the person asked for it. |
| `reject_text_proposal` | Dismiss a pending proposal by `proposalId`; the text is unchanged. Use it to withdraw a suggestion that no longer fits. |
| `replace_text` | Find and replace a phrase in one undo step, keeping the found text's formatting. Replaces all matches unless `occurrence` (1-based) is given. Same `matchCase` / `wholeWord` / `regex` flags as `find_text`. Fails when nothing matches. Returns `{replaced, total, ranges}`. |
| `insert_text` | Insert literal `text` at `at` (a document position) or at the cursor. Returns the inserted `range`. Use for new sentences or paragraphs; position from `get_text {blocks: true}` (a block's `to` appends to it). |
| `replace_selection` | Replace the current selection with literal text (empty string deletes). Use after `set_selection`, or when the user asks to change what they selected. |
| `format_text` | Set or clear inline formatting on `from`..`to` (or the selection when both are omitted): `bold`, `italic`, `underline`, `strike`, `code` (true sets, false clears), `link` (a URL, or null to remove), `highlight` and `color` (CSS colours, or null), `fontSize` (e.g. `"18px"`, or null). Only the properties you pass change; the schema decides which exist. One undo step; the user's selection stays put. Returns the `range`, its `text` and the `formatting` now on it (`partly` / `mixed` where only some of the text has it). Position from `find_text`. |
| `set_block_type` | Make every block the range touches (or the one at the cursor) a `paragraph`, `heading` (with `level`, 1 to 4 by default), `bullet_list`, `ordered_list`, `task_list`, `blockquote` or `code_block`. Blocks leave any list or quote first, so one call switches a bulleted list to a numbered one; `paragraph` takes them out of lists and quotes. Returns the resulting `blocks` (type, positions, text, level, align, the list or quote they are `in`). |
| `set_text_align` | Align every paragraph and heading the range touches: `left`, `center`, `right`, `justify`, or null for the default. Returns the `blocks` with their `align`. Table cells are aligned with `edit_table` `setCellAlignment` instead. |
| `set_selection` | Select `from`..`to` (or place the cursor when `to` is omitted). Use to show the user a passage, or to aim `edit_table` and the `table.*` commands at a cell. |
| `edit_table` | Insert or edit a table. `operation` is one of the `table.*` command names (`insertTable`, `addRowAfter`, `mergeCells`, `setCellAlignment`, ...). `at` moves the cursor first (a position inside a cell). `insertTable` takes `rows` (default 3, max 100), `cols` (default 3, max 50), `withHeaderRow` (default true); `setCellAlignment` takes `align` (left, center, right, justify, null); `setCellBackground` takes `color` (CSS colour or null). Returns the table size and cursor cell. Only present when the schema has tables. |
| `insert_chart` | Insert a chart block at `at` (or the cursor; a position inside a paragraph splits it). `spec` needs `categories` and `series` (`[{name, values}]`, one value per category) and takes the chart presentation fields (`type`, `title`, axes, legend, `stacking`, `palette`, ...). `width` px or null to fill the line (default null), `height` px (default 320). Returns id, pos and stored spec. |
| `update_chart_in_document` | Change one chart by `chartId` or `pos` from `list_document_charts`. `changes` merges into the spec (axes and legend field by field); given `series` replace all series. Also `width` / `height`. All-or-nothing; invalid fields come back as sentences. |
| `insert_sparkline` | Insert a word-sized chart inside a paragraph or cell at `at`. `values` (numbers or null gaps, up to 1000), `kind`: `line` (default), `column` or `win-loss`; `width` default 80 px, `height` default 18 px; `color`; `label` (accessible text). Fails at a position between blocks. |
| `prompt_insert_text` | Insert text into the prompt at `at`, or at the cursor. Write tokens in their plain syntax (`{subject}`, `{{scene}}`, `__instruction__`). |
| `prompt_replace_range` | Replace prompt text between `from` and `to` (from `get_editor_state`); empty `text` deletes. `from` must not be after `to`. |
| `prompt_set_variable` | Set the value of a template variable (`name` without braces, `value` any JSON value). Prefer this over editing the prompt text when only a slot's value changes. |
| `prompt_select` | Select prompt text between two positions (`from === to` places the cursor), e.g. to show the user what you changed. |

### Document structure

Present when the editor has the matching extension (`createRichTextPreset({ footnotes,
bookmarks, crossReferences, tableOfContents, captions })`). Ids come from the list tools and the write
tools' results; positions are document positions, as above. The write tools are hidden while the
document is read-only. Each write is one undo step and leaves the person's selection alone.

| Tool | Use it to |
| --- | --- |
| `list_footnotes` | List footnotes in reference order: `id`, `number` (as shown), `text`, `referencePos`. Call before `update_footnote` or `remove_footnote`. |
| `insert_footnote` | Add a footnote with `text` at `at` (or the cursor), right after the word or sentence it annotates (a `find_text` match's `to`). Numbers follow document order, so inserting earlier renumbers later ones. Returns the new footnote's `id` and `number`. Fails between blocks or inside another footnote. |
| `update_footnote` | Replace a footnote's text by `footnoteId`. Returns the footnote. |
| `remove_footnote` | Remove a footnote and its number in the text by `footnoteId`. Returns the removed footnote and those left (renumbered). |
| `list_bookmarks` | List named bookmarks: `id`, `name`, `text`, `from`, `to`. |
| `add_bookmark` | Name the text `from`..`to` (from `find_text`) with `name`. An existing name moves that bookmark and keeps its id (`moved: true`), so references follow. Returns the bookmark with its `id`. |
| `remove_bookmark` | Remove a bookmark by `bookmarkId`; the text stays. Returns `brokenCrossReferences`: references to it that now show as broken. Fix or remove those. |
| `list_cross_reference_targets` | List what can be referenced: headings (with `level`), bookmarks and captions (with `label`, `number` and `captionText`), each with `id`, `name` and `text`, plus the cross-references already in the document (`pos`, target, `text`, `broken`). Call before `insert_cross_reference`, and after big edits to find `broken` ones. |
| `insert_cross_reference` | Insert a live reference to a heading, bookmark or caption by `targetId` at `at` (or the cursor). It shows the target's current text (for a caption, by `format`: `labelNumber` "Figure 3" by default, `number` "3", or `text` the caption's text) and follows renames and renumbering; write the words around it ("see ") with `insert_text`. `targetType` only when two targets share an id. Returns `pos` and `text`. |
| `list_tables_of_contents` | List tables of contents: `pos`, `title`, `minLevel`, `maxLevel` and their current `entries`. |
| `insert_table_of_contents` | Insert a table of contents at `at` (usually just after the title) listing headings `minLevel` (default 1) to `maxLevel` (default 3), with a `title` (default "Contents"). It updates itself as headings change, so never edit its entries. Returns its `pos` and `entries`. |
| `update_table_of_contents` | Change the `title`, `minLevel` or `maxLevel` of the table of contents at `pos`. Returns it with its new `entries`. |
| `list_captions` | List numbered captions in document order: `id`, `label`, `number` (as shown, "2-3" when numbered by chapter), `text`, `pos`, `deleted` (tracked deletions are not numbered), plus the lists of figures. Call before `update_caption`, `remove_caption` or a cross-reference to a caption. |
| `add_caption` | Caption the image, chart or table at `at` with `text` (without "Figure 3: ") and a `label` (default "Figure"; "Table", "Equation" or your own). Goes below by default, above a table; `placement` overrides. Numbers itself. Returns the caption with its `id` for `insert_cross_reference`. |
| `update_caption` | Change a caption's `text` and / or `label` by `id`. References and lists follow. Returns the caption with its new number. |
| `remove_caption` | Remove a caption by `id`. Later ones renumber; returns `brokenCrossReferences` to fix or remove. |
| `insert_list_of_captions` | Insert a list of figures (or tables, by `label`) at `at`, usually after the table of contents, with an optional `title` (default "List of Figures"). It keeps itself current; never edit its entries. Returns its `pos` and `entries`. |

### Citations

Present when the editor has the citations extension (`createRichTextPreset({ citations })`).
Sources are the works the document can cite, kept on the document as CSL-JSON with a citation
key `id` ("smith2020"). Citations and the bibliography render in the document's style (`apa`
by default, `mla`, `chicago-author-date`, `chicago-note`, `ieee`) and update by themselves: never
type a citation or a reference entry as text. In `chicago-note` each citation is a footnote.
Write tools are hidden while the document is read-only; each write is one undo step.

| Tool | Use it to |
| --- | --- |
| `list_sources` | List the sources with `id`, `description`, `citedBy`, their bibliography `entry` and CSL `source` fields, and the current `style`. Call before citing, to reuse a source instead of adding it twice. |
| `add_source` | Add a work from its published details (`type`, `title`, `author` as `{family, given}` or `{literal}`, `issued` "YYYY[-MM[-DD]]", `container-title`, `volume`, `issue`, `page`, `publisher`, `DOI`, `URL`, ...). Never invent missing details. Returns the new `id` and its `entry`. |
| `update_source` | Change a source's fields by `id`; an empty string or list removes a field. Returns the source and its new `entry`. |
| `remove_source` | Remove a source by `id`. Refuses while it is cited; remove those citations first. |
| `import_sources` | Add sources from a reference manager's export: `format` `csl-json`, `bibtex` or `ris`, `data` the text. Keys already present are skipped. Returns `added`, `skipped`, `warnings`. |
| `list_citations` | List citations in reading order (`pos`, cited `sources`, rendered `text`, `inNote`, `footnoteId`, `missing` ids) and the bibliographies with their entries. Use it to check every citation resolves. |
| `insert_citation` | Cite one or more `sources` (`id`, optional `locator` with `label`, `prefix`, `suffix`) at `at`, right after the claim and before its full stop (a `find_text` match's `to`). `suppressAuthor` when the sentence names the author. Returns `pos` and rendered `text`; in a note style it lands in a new footnote. |
| `convert_pandoc_citations` | Turn Pandoc citations sitting in the text as typed characters (`[@key, p. 4]`, `[see @a; @b]`, `[-@key]`, a narrative `@key`, e.g. after inserting or pasting Markdown) into live citations, in the whole document or `from`..`to`. Only known sources convert; groups naming an unknown key stay as text and come back in `unconverted` and `unknownKeys`: `add_source` or `import_sources` them, then call again. Returns each `converted` citation with its new `pos` and rendered `text`. |
| `set_citation_style` | Switch every citation and bibliography to `style`. Moving to or from `chicago-note` moves citations into or out of footnotes. Returns the re-rendered citations. |
| `insert_bibliography` | Insert the self-updating reference list at `at` (usually the end), with an optional `title` (default the style's: "References", "Works Cited", "Bibliography"; empty under your own heading) and `includeUncited`. Returns its `pos` and `entries`. |

Markdown and Word:

- **Markdown** writes Pandoc citations (`[see @smith2020, p. 4]`). Loading Markdown into an editor
  that already has the sources reads them back as citations; a narrative `@key` becomes the
  authors' names and a citation without the author ("Smith (2020)", written back as
  `Smith [-@smith2020]`). Keys that are not sources stay as text and are reported. Add or import
  the sources first, then the Markdown; for text already in the document, use
  `convert_pandoc_citations`.
- **Word (.docx)** export writes footnotes as Word footnotes, so `chicago-note` citations land in
  them. Citations and the bibliography are their rendered text by default; with the export option
  `citationFields` they are Word `CITATION` / `BIBLIOGRAPHY` fields with the sources in Word's
  source list, showing the rendered text until Word updates the fields in its own style.
- **Styles** are the five built-in ones. Arbitrary `.csl` style files are not supported: pick the
  closest built-in style, or export Markdown and let Pandoc with citeproc apply a `.csl` file.

### Inline stickers

Present when the editor has the `inlineSticker` node (`createRichTextPreset({ inlineStickers })`
or `InlineSticker`). An inline sticker is a small graphic in the line of text, like an emoji, that
reads as its `:shortcode:` in plain text, Markdown and `get_text`. Get sticker ids from
`find_stickers` (or the host app); for a free-standing sticker on a canvas, image or vector
drawing, use `insert_sticker` instead. The write tools are hidden while the document is read-only;
each write is one undo step.

| Tool | Use it to |
| --- | --- |
| `list_inline_stickers` | List inline stickers in document order: `pos`, `id`, `shortcode`, `label`, `size` (px). Call before `remove_inline_sticker`. |
| `insert_inline_sticker` | Insert a sticker by `id` at `at` (or the cursor), inside a paragraph, heading or cell. `shortcode` defaults to `:<id>:` (lowercase letters, digits, hyphens); pass one when the id has other characters. Give a `label` so screen readers name it. Returns the new sticker with its `pos`. |
| `remove_inline_sticker` | Remove the sticker at `pos` (from `list_inline_stickers`). Returns the removed sticker and those left; later positions move back by one. |

### Review

Present when the editor has the `Comments` and / or `TrackChanges` extensions (the host may give
them their own namespace, e.g. `review__list_comments`). Positions are document positions, as
above. The write tools are hidden while the document is read-only.

| Tool | Use it to |
| --- | --- |
| `list_comments` | List comment threads in document order: `id`, the commented `from` / `to` and `quote`, `author`, `body`, `replies` (`id`, `author`, `body`), `resolved`, `orphaned` (its text was deleted; `from` / `to` are null). `includeResolved` default true. Call before replying, resolving or deleting. |
| `add_comment` | Comment on `from`..`to` (from `find_text`) with a `body`. One undo step; the selection moves to the commented text. Returns the new thread with its `id`. Fails on an empty or out-of-range span. |
| `reply_to_comment` | Reply to a thread by `commentId` with a `body`. Re-opens a resolved thread. Returns `replyId` and the thread. |
| `resolve_comment` | Resolve a thread by `commentId` (`resolved: false` re-opens it). Keeps the thread and its text. Returns the thread. Prefer this over deleting once a point is addressed. |
| `delete_comment` | Delete a thread and its replies and remove its highlight (one undo step). Returns `deleted` and how many remain. Only when the user asks, or for a comment you added by mistake. |
| `list_changes` | List tracked changes in document order: `id`, `type` (`insertion`, `deletion`, `format`, `block`, `move`), `author`, `from` / `to`, `text`, a plain-language `description` (moves add `movedFrom` / `movedTo`), and `trackingEnabled`. `type` filters. Call before accepting or rejecting. |
| `accept_change` | Accept one change by `changeId` (one undo step): inserted text stays, deleted text goes, a move keeps its destination. Returns the change and how many `remaining`. Ids of other changes stay valid. |
| `reject_change` | Reject one change by `changeId` (one undo step): inserted text goes, deleted text and old formatting come back, a move returns to its source. Returns the change and `remaining`. |
| `accept_all_changes` | Accept every tracked change in one undo step. Returns how many. Only when the user asks for all; otherwise go one by one. |
| `reject_all_changes` | Reject every tracked change in one undo step. Returns how many. |
| `set_track_changes` | Turn tracking on (`enabled: true`: every later edit, yours included, becomes a suggestion) or off. Returns `trackingEnabled`. Turn it on before suggesting edits. |

### Save and open

The host may add the shared document tools (see `pixerate-agent-tools`). A rich text document is the editor's ProseMirror JSON (`{ "type": "doc", "content": [...] }`), with marks such as tracked changes and comment anchors; comment threads stay in their own store.

| Tool | Use |
| --- | --- |
| `get_rich_text_document` | Take a copy of the whole document as `{ kind, formatVersion, revision, document }` before a risky rewrite, or to hand it on. To read the document, use `get_text`: it is smaller and says more. Refuses very large documents. |
| `load_rich_text_document` | Put back a copy from `get_rich_text_document` (its `document`, or the whole result). Checked first: when anything is wrong nothing changes and the error says what. One undo step (`undo_rich_text` brings the previous document back). Refused while the document is read-only. To change text use `replace_range`, `replace_text` or `insert_text`: they keep formatting and comments. |
| `undo_rich_text` | Undo the last document edit (one tool call or one user gesture). Returns `undone` (the step's name, when it has one) and whether more can be undone. Fails with "Nothing to undo." when there is nothing. |
| `redo_rich_text` | Redo the last undone document edit. |
| `save_rich_text_document` | Save the document under a `name` in the host's storage (the same name replaces that copy). Returns the `key`. Only listed when the host has storage. Save when the user asks, not after every edit. |
| `list_saved_rich_text_documents` | List saved documents (`key`, `name`, `savedAt`), newest first. |
| `open_saved_rich_text_document` | Replace the document with a saved one by `key`. One undo step. Ask before opening over changes the user has not saved. |

## Commands

Run with `run_command` / `run_commands` when the host registers them. Check
`list_commands {enabledOnly: true}` first: table commands are disabled outside a table.

| Command | Use it to |
| --- | --- |
| `findReplace.open` | Show the find bar to the user. |
| `findReplace.openReplace` | Show the find bar with the replace field. |
| `findReplace.find` | Search with Word-style options and get `{count, truncated, matches}` (up to 200). `query` accepts Word `^` codes (`^p` paragraph mark, `^t` tab, `^#` digit) unless `literal: true`; also `matchCase`, `wholeWord`, `matchPrefix`, `matchSuffix`, `ignorePunctuation`, `ignoreWhitespace`, `wildcards`, `regex`. Prefer `find_text` when you only need positions. |
| `findReplace.next` | Move to and select the next match of the current search. |
| `findReplace.previous` | Move to and select the previous match. |
| `findReplace.replaceAll` | Replace every match in one undo step (tracked when Track Changes is on). Same options as `findReplace.find` plus `replacement` (`^&` is the found text; with `wildcards`, `\1`-`\9` are groups). Returns `{replaced}`. Use over `replace_text` when you need Word-style matching. |
| `table.insertTable` | Insert a table at the cursor (`rows`, `cols`, `withHeaderRow`). Same as `edit_table` `insertTable`. |
| `table.addRowBefore` | Add a row above the cursor row. |
| `table.addRowAfter` | Add a row below the cursor row. |
| `table.deleteRow` | Delete the selected rows. |
| `table.addColumnBefore` | Add a column left of the cursor column. |
| `table.addColumnAfter` | Add a column right of the cursor column. |
| `table.deleteColumn` | Delete the selected columns. |
| `table.deleteTable` | Delete the table around the cursor. |
| `table.mergeCells` | Merge the selected cells. Avoid in data tables. |
| `table.splitCell` | Split a merged cell back into single cells. |
| `table.toggleHeaderRow` | Turn the first row into header cells, or back. |
| `table.toggleHeaderColumn` | Turn the first column into header cells, or back. |
| `table.toggleHeaderCell` | Turn the selected cells into header cells, or back. |
| `table.goToNextCell` | Move the cursor to the next cell. |
| `table.goToPreviousCell` | Move the cursor to the previous cell. |
| `table.setCellAlignment` | Set horizontal alignment of the selected cells (`align`: left, center, right, justify, or null to clear). |
| `table.setCellBackground` | Set the background of the selected cells (`color`: CSS colour, or null to clear). |

## Pitfalls

- **Positions are not string offsets.** `get_text` content index 10 is not document position
  10. Always use positions from `find_text`, `get_text {blocks: true}` or a write's `range`.
- **Stale positions.** Every write shifts later positions. Work back to front, or re-read.
- **Literal text only.** The text tools insert plain text; markdown such as `**bold**` or
  `# Heading` is inserted as those characters. A newline in `text` starts a new paragraph.
  Format with `format_text` and `set_block_type` after writing; create tables with
  `edit_table`, not pipe characters.
- **Formatting a heading.** Headings are already bold in most themes; make a phrase a heading
  with `set_block_type`, not with `format_text` `bold` and a bigger `fontSize`.
- **Inline code.** In most schemas `code: true` removes the other marks on that text, and a
  code block drops all marks.
- **Range limits.** `from` after `to`, or a position beyond the document `size`, is a tool
  error; nothing is applied.
- **Markdown text has offsets, not positions.** On a Markdown text (Swash and other Markdown
  editors), `check_rich_text_style`, `check_text_mechanics` and the text proposal tools take and
  return UTF-16 offsets into the source. The house-style checks read only the prose: code,
  math, HTML, tables, front matter, link addresses and syntax markers are never checked or
  changed, and a certain fix is narrowed to the words it changes so `**` and links stay intact.
  Markdown has no fonts or colours, so the brand's `palette-only`, `min-contrast` and
  `fonts-allowed` are always `skipped`.
- **Read-only documents** expose only `get_text`, `find_text` and `list_document_charts` (no
  formatting tools). If
  the write tools are missing, the document is read-only; tell the user rather than working
  around it. `edit_table` exists only when tables are enabled, the chart tools only when
  charts are, `insert_sparkline` only when sparklines are.
- **Table targeting.** `edit_table` and the `table.*` commands act on the cell at the cursor.
  Pass `at` (a position inside the target cell, e.g. a cell block's `from` from
  `get_text {blocks: true}`) or call `set_selection` first. Row and column deletes act on the
  selected cells.
- **Regex.** `regex: true` uses JavaScript syntax; an invalid pattern is a tool error. In
  `replace_text` the replacement is literal (no `$1`); use `findReplace.replaceAll` with
  `wildcards` when you need group references.
- **Agent presence.** Hosts may show your caret and type text out gradually; a long insertion
  is still one undo step. Do not issue the next write before the previous call returns. How it
  looks (a text treatment from the host's effects provider) is the host's choice; the tools and
  their results are the same either way.
- **Prompt tokens.** Editing inside a token can break it (`{subj|ect}` changes its default).
  Replace whole tokens, including braces or underscores. A template that includes itself, or nests
  deeper than the resolver's limit, resolves to an error marker rather than text. A literal `|`,
  `{` or `}` inside a variable default must be escaped with a backslash.
- **Prompt writes return only `{applied, steps}`.** Call `get_editor_state` to see the new
  text and selection before a second position-based prompt edit.
