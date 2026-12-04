import React, { useState } from "react";
import type { Editor } from "@tiptap/core";
import {
  CITATION_SOURCE_FIELDS,
  CITATION_SOURCE_TYPES,
  CITATION_STYLE_OPTIONS,
  citationSourceToForm,
  importCitationSources,
  removeCitationSource,
  saveCitationSource,
  type CitationSourceForm,
  type CitationStyleId,
} from "@pixerate/editor";
import { useCitationSources } from "../hooks/useCitationSources";

export interface CitationSourcesPanelProps {
  editor: Editor | null;
  /** Heading shown above the list. Pass `null` to hide it. */
  title?: React.ReactNode;
  /** Content shown when the document has no sources. */
  emptyState?: React.ReactNode;
  /** Show the citation style menu. Defaults to `true`. */
  showStyle?: boolean;
  /** Offer importing CSL-JSON, BibTeX or RIS. Defaults to `true`. */
  showImport?: boolean;
  /** Custom class name for the wrapper. */
  className?: string;
  /** Called after a source is added, changed or removed, with its id. */
  onChange?: (event: { action: "add" | "update" | "remove" | "import"; ids: string[] }) => void;
}

type Editing = { id: string | null; form: CitationSourceForm };

/**
 * The document's source manager: lists its sources (works it can cite) with
 * their reference entry and how often they are cited, and adds, edits,
 * imports and removes them. A cited source can't be removed. Also switches
 * the citation style. Needs the citations extension.
 */
export const CitationSourcesPanel: React.FC<CitationSourcesPanelProps> = ({
  editor,
  title = "Sources",
  emptyState = "No sources yet. Add the works you cite.",
  showStyle = true,
  showImport = true,
  className = "flex flex-col gap-2 text-sm",
  onChange,
}) => {
  const snapshot = useCitationSources(editor);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [importText, setImportText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  if (!snapshot.available) return null;
  const { editable, sources, style } = snapshot;

  const startEdit = (id: string | null) => {
    const source = id ? sources.find((s) => s.id === id)?.source : null;
    setEditing({ id, form: citationSourceToForm(source) });
    setImportText(null);
    setError(null);
    setNotice(null);
  };
  const setField = (key: keyof CitationSourceForm, value: string) =>
    setEditing((current) => (current ? { ...current, form: { ...current.form, [key]: value } } : current));
  const save = () => {
    if (!editor || !editing) return;
    const result = saveCitationSource(editor, editing.form, editing.id);
    if (!result.ok) return setError(result.error);
    setEditing(null);
    setError(null);
    onChange?.({ action: editing.id ? "update" : "add", ids: [result.id] });
  };
  const remove = (id: string) => {
    if (!editor) return;
    const result = removeCitationSource(editor, id);
    if (!result.ok) return setError(result.error);
    setError(null);
    onChange?.({ action: "remove", ids: [id] });
  };
  const runImport = () => {
    if (!editor || importText == null) return;
    const result = importCitationSources(editor, importText);
    if (!result.ok) return setError(result.error);
    setImportText(null);
    setError(null);
    setNotice(
      [`Added ${result.added.length} source${result.added.length === 1 ? "" : "s"}.`, result.skipped.length ? `Skipped ${result.skipped.join(", ")} (already there).` : "", ...result.warnings]
        .filter(Boolean)
        .join(" "),
    );
    if (result.added.length) onChange?.({ action: "import", ids: result.added });
  };

  const fields = editing ? CITATION_SOURCE_FIELDS.filter((f) => !f.types || f.types.includes(editing.form.type)) : [];

  return (
    <section className={className} aria-label="Citation sources" data-citation-sources-panel="">
      {title != null && <div className="pixerate-citation-sources-title">{title}</div>}
      {showStyle && (
        <label className="pixerate-citation-style">
          Style{" "}
          <select
            value={style}
            disabled={!editable}
            data-citation-style=""
            onChange={(event) => editor?.chain().focus().setCitationStyle(event.target.value as CitationStyleId).run()}
          >
            {CITATION_STYLE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && (
        <div role="alert" className="pixerate-citation-error" data-citation-error="">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="pixerate-citation-notice">
          {notice}
        </div>
      )}
      {sources.length === 0 ? (
        <div className="pixerate-citation-sources-empty">{emptyState}</div>
      ) : (
        <ul role="list" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {sources.map((s) => (
            <li key={s.id} data-source-id={s.id} className="pixerate-citation-source">
              <div className="pixerate-citation-source-entry">{s.entry || s.description}</div>
              <div className="pixerate-citation-source-meta">
                <code>@{s.id}</code> · {s.citedBy === 0 ? "not cited" : s.citedBy === 1 ? "cited once" : `cited ${s.citedBy} times`}
              </div>
              {editable && (
                <div className="pixerate-citation-source-actions">
                  <button type="button" data-action="edit" onClick={() => startEdit(s.id)}>
                    Edit
                  </button>
                  <button
                    type="button"
                    data-action="remove"
                    disabled={s.citedBy > 0}
                    title={s.citedBy > 0 ? "Cited: remove its citations first" : undefined}
                    onClick={() => remove(s.id)}
                  >
                    Remove
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {editable && !editing && importText == null && (
        <div className="pixerate-citation-sources-actions">
          <button type="button" data-action="add" onClick={() => startEdit(null)}>
            Add source
          </button>
          {showImport && (
            <button type="button" data-action="import" onClick={() => { setImportText(""); setEditing(null); setError(null); setNotice(null); }}>
              Import…
            </button>
          )}
        </div>
      )}
      {editing && (
        <form
          className="pixerate-citation-source-form flex flex-col gap-1"
          data-citation-source-form=""
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <label>
            Type{" "}
            <select name="type" value={editing.form.type} onChange={(event) => setField("type", event.target.value)}>
              {CITATION_SOURCE_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          {fields.map((f) => (
            <label key={f.key}>
              {f.label}{" "}
              {f.multiline ? (
                <textarea name={f.key} rows={2} placeholder={f.placeholder} value={editing.form[f.key]} onChange={(event) => setField(f.key, event.target.value)} />
              ) : (
                <input name={f.key} placeholder={f.placeholder} value={editing.form[f.key]} onChange={(event) => setField(f.key, event.target.value)} />
              )}
            </label>
          ))}
          <div>
            <button type="submit" data-action="save">
              {editing.id ? "Save" : "Add"}
            </button>
            <button type="button" data-action="cancel" onClick={() => { setEditing(null); setError(null); }}>
              Cancel
            </button>
          </div>
        </form>
      )}
      {importText != null && (
        <div className="pixerate-citation-import flex flex-col gap-1" data-citation-import="">
          <textarea
            name="import"
            rows={6}
            aria-label="References to import"
            placeholder="Paste CSL-JSON, BibTeX or RIS from Zotero, Mendeley or EndNote"
            value={importText}
            onChange={(event) => setImportText(event.target.value)}
          />
          <div>
            <button type="button" data-action="run-import" disabled={!importText.trim()} onClick={runImport}>
              Import
            </button>
            <button type="button" data-action="cancel" onClick={() => { setImportText(null); setError(null); }}>
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
