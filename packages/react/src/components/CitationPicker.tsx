import React, { useMemo, useState } from "react";
import type { Editor } from "@tiptap/core";
import {
  CITATION_LOCATOR_LABELS,
  insertPickedCitation,
  previewCitation,
  searchCitationSources,
  type CiteItem,
} from "@pixerate/editor";
import { useCitationSources } from "../hooks/useCitationSources";

export interface CitationPickerProps {
  editor: Editor | null;
  /**
   * Range to replace, e.g. the `/cite` text a slash menu matched (the
   * `citation` item has `requires: "sources"`: show this picker, then insert).
   */
  range?: { from: number; to: number };
  /** Placeholder of the search box. */
  placeholder?: string;
  /** Focus the search box when shown. Defaults to `true`. */
  autoFocus?: boolean;
  /** Content shown when the document has no sources (e.g. a link to the source manager). */
  emptyState?: React.ReactNode;
  /** Custom class name for the wrapper. */
  className?: string;
  /** Called after the citation is inserted, with what it cites. */
  onInsert?: (citation: { items: CiteItem[]; suppressAuthor: boolean }) => void;
  /** Called when the person cancels (Cancel or Escape). */
  onCancel?: () => void;
}

/**
 * Picks sources to cite and inserts the citation at the selection (or in
 * place of `range`): search the document's sources, choose one or more, give
 * each a locator ("p. 4"), prefix ("see") and suffix, and leave the author
 * out when the sentence names them. Shows the citation as it will read.
 * Inserts through the `citation` slash item, so a note style puts it in a
 * footnote. Needs the citations extension.
 */
export const CitationPicker: React.FC<CitationPickerProps> = ({
  editor,
  range,
  placeholder = "Search sources",
  autoFocus = true,
  emptyState = "No sources yet. Add one in the source manager first.",
  className = "flex flex-col gap-2 text-sm",
  onInsert,
  onCancel,
}) => {
  const snapshot = useCitationSources(editor);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<CiteItem[]>([]);
  const [suppressAuthor, setSuppressAuthor] = useState(false);
  const matches = useMemo(() => searchCitationSources(snapshot.sources, query), [snapshot.sources, query]);
  const preview = useMemo(() => previewCitation(editor, items, suppressAuthor), [editor, items, suppressAuthor, snapshot]);

  if (!snapshot.available) return null;
  const chosen = new Set(items.map((it) => it.id));
  const toggle = (id: string) => setItems((list) => (list.some((it) => it.id === id) ? list.filter((it) => it.id !== id) : [...list, { id }]));
  const update = (id: string, patch: Partial<CiteItem>) => setItems((list) => list.map((it) => (it.id === id ? { ...it, ...patch } : it)));
  const describe = (id: string) => snapshot.sources.find((s) => s.id === id)?.description ?? id;
  const insert = () => {
    if (!editor || !items.length) return;
    if (insertPickedCitation(editor, items, { suppressAuthor, range })) onInsert?.({ items, suppressAuthor });
  };

  return (
    <div
      className={className}
      role="dialog"
      aria-label="Insert citation"
      data-citation-picker=""
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onCancel?.();
        }
      }}
    >
      {snapshot.sources.length === 0 ? (
        <div className="pixerate-citation-picker-empty">{emptyState}</div>
      ) : (
        <>
          <input
            type="search"
            aria-label="Search sources"
            placeholder={placeholder}
            autoFocus={autoFocus}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && matches[0] && !items.length) {
                event.preventDefault();
                toggle(matches[0].id);
              }
            }}
          />
          <ul role="listbox" aria-multiselectable="true" aria-label="Sources" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {matches.map((s) => (
              <li key={s.id} role="option" aria-selected={chosen.has(s.id)} data-source-id={s.id}>
                <button type="button" aria-pressed={chosen.has(s.id)} onClick={() => toggle(s.id)}>
                  {s.description} <code>@{s.id}</code>
                </button>
              </li>
            ))}
            {matches.length === 0 && <li className="pixerate-citation-picker-none">No source matches “{query}”.</li>}
          </ul>
        </>
      )}
      {items.length > 0 && (
        <div className="pixerate-citation-picker-items flex flex-col gap-1">
          {items.map((it) => (
            <fieldset key={it.id} data-cite-item={it.id}>
              <legend>{describe(it.id)}</legend>
              <input aria-label="Prefix" placeholder="Prefix (see)" value={it.prefix ?? ""} onChange={(event) => update(it.id, { prefix: event.target.value })} />
              <select aria-label="Locator label" value={it.label ?? "page"} onChange={(event) => update(it.id, { label: event.target.value as CiteItem["label"] })}>
                {CITATION_LOCATOR_LABELS.map((label) => (
                  <option key={label} value={label}>
                    {label}
                  </option>
                ))}
              </select>
              <input aria-label="Locator" placeholder="4 or 12-14" value={it.locator ?? ""} onChange={(event) => update(it.id, { locator: event.target.value })} />
              <input aria-label="Suffix" placeholder="Suffix" value={it.suffix ?? ""} onChange={(event) => update(it.id, { suffix: event.target.value })} />
              <button type="button" aria-label={`Don't cite ${it.id}`} onClick={() => toggle(it.id)}>
                ×
              </button>
            </fieldset>
          ))}
          <label>
            <input type="checkbox" checked={suppressAuthor} onChange={(event) => setSuppressAuthor(event.target.checked)} /> Leave out the author (the sentence names them)
          </label>
          <div className="pixerate-citation-preview" aria-live="polite" data-citation-preview="">
            {preview}
          </div>
        </div>
      )}
      <div className="pixerate-citation-picker-actions">
        <button type="button" data-action="insert" disabled={!items.length || !snapshot.editable} onClick={insert}>
          Insert citation
        </button>
        {onCancel && (
          <button type="button" data-action="cancel" onClick={onCancel}>
            Cancel
          </button>
        )}
      </div>
    </div>
  );
};
