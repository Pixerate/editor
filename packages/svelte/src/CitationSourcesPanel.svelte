<script lang="ts">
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
  import { createCitationSources } from "./citationSources.svelte.js";

  interface Props {
    editor?: Editor | null;
    /** Heading shown above the list. Pass `null` to hide it. */
    title?: string | null;
    /** Text shown when the document has no sources. */
    emptyText?: string;
    /** Show the citation style menu. Defaults to `true`. */
    showStyle?: boolean;
    /** Offer importing CSL-JSON, BibTeX or RIS. Defaults to `true`. */
    showImport?: boolean;
    class?: string;
    /** Called after a source is added, changed or removed, with its id. */
    onChange?: (event: { action: "add" | "update" | "remove" | "import"; ids: string[] }) => void;
  }

  let {
    editor = null,
    title = "Sources",
    emptyText = "No sources yet. Add the works you cite.",
    showStyle = true,
    showImport = true,
    class: className = "flex flex-col gap-2 text-sm",
    onChange,
  }: Props = $props();

  let sources = $state.raw<ReturnType<typeof createCitationSources> | null>(null);
  $effect(() => {
    const instance = createCitationSources(editor);
    sources = instance;
    return () => instance.destroy();
  });

  const snapshot = $derived(sources?.current ?? { available: false, editable: false, style: "apa" as CitationStyleId, sources: [] });

  let editing = $state<{ id: string | null } | null>(null);
  // Kept apart from `editing`, so input bindings never read a closed form.
  let form = $state<CitationSourceForm>(citationSourceToForm());
  let importText = $state<string | null>(null);
  let error = $state<string | null>(null);
  let notice = $state<string | null>(null);

  const fields = $derived(editing ? CITATION_SOURCE_FIELDS.filter((f) => !f.types || f.types.includes(form.type)) : []);

  function startEdit(id: string | null) {
    const source = id ? snapshot.sources.find((s) => s.id === id)?.source : null;
    editing = { id };
    form = citationSourceToForm(source);
    importText = null;
    error = null;
    notice = null;
  }

  function save(event: SubmitEvent) {
    event.preventDefault();
    if (!editor || !editing) return;
    const result = saveCitationSource(editor, $state.snapshot(form), editing.id);
    if (!result.ok) {
      error = result.error;
      return;
    }
    const action = editing.id ? "update" : "add";
    editing = null;
    error = null;
    onChange?.({ action, ids: [result.id] });
  }

  function remove(id: string) {
    if (!editor) return;
    const result = removeCitationSource(editor, id);
    if (!result.ok) {
      error = result.error;
      return;
    }
    error = null;
    onChange?.({ action: "remove", ids: [id] });
  }

  function runImport() {
    if (!editor || importText == null) return;
    const result = importCitationSources(editor, importText);
    if (!result.ok) {
      error = result.error;
      return;
    }
    importText = null;
    error = null;
    notice = [
      `Added ${result.added.length} source${result.added.length === 1 ? "" : "s"}.`,
      result.skipped.length ? `Skipped ${result.skipped.join(", ")} (already there).` : "",
      ...result.warnings,
    ]
      .filter(Boolean)
      .join(" ");
    if (result.added.length) onChange?.({ action: "import", ids: result.added });
  }

  function setStyle(event: Event) {
    editor?.chain().focus().setCitationStyle((event.currentTarget as HTMLSelectElement).value as CitationStyleId).run();
  }

  const cited = (n: number) => (n === 0 ? "not cited" : n === 1 ? "cited once" : `cited ${n} times`);
</script>

{#if snapshot.available}
  <section class={className} aria-label="Citation sources" data-citation-sources-panel="">
    {#if title != null}
      <div class="pixerate-citation-sources-title">{title}</div>
    {/if}
    {#if showStyle}
      <label class="pixerate-citation-style">
        Style
        <select value={snapshot.style} disabled={!snapshot.editable} data-citation-style="" onchange={setStyle}>
          {#each CITATION_STYLE_OPTIONS as option (option.value)}
            <option value={option.value}>{option.label}</option>
          {/each}
        </select>
      </label>
    {/if}
    {#if error}
      <div role="alert" class="pixerate-citation-error" data-citation-error="">{error}</div>
    {/if}
    {#if notice}
      <div role="status" class="pixerate-citation-notice">{notice}</div>
    {/if}
    {#if snapshot.sources.length === 0}
      <div class="pixerate-citation-sources-empty">{emptyText}</div>
    {:else}
      <ul role="list" style="list-style: none; margin: 0; padding: 0;">
        {#each snapshot.sources as s (s.id)}
          <li data-source-id={s.id} class="pixerate-citation-source">
            <div class="pixerate-citation-source-entry">{s.entry || s.description}</div>
            <div class="pixerate-citation-source-meta"><code>@{s.id}</code> · {cited(s.citedBy)}</div>
            {#if snapshot.editable}
              <div class="pixerate-citation-source-actions">
                <button type="button" data-action="edit" onclick={() => startEdit(s.id)}>Edit</button>
                <button
                  type="button"
                  data-action="remove"
                  disabled={s.citedBy > 0}
                  title={s.citedBy > 0 ? "Cited: remove its citations first" : undefined}
                  onclick={() => remove(s.id)}>Remove</button
                >
              </div>
            {/if}
          </li>
        {/each}
      </ul>
    {/if}
    {#if snapshot.editable && !editing && importText == null}
      <div class="pixerate-citation-sources-actions">
        <button type="button" data-action="add" onclick={() => startEdit(null)}>Add source</button>
        {#if showImport}
          <button
            type="button"
            data-action="import"
            onclick={() => {
              importText = "";
              editing = null;
              error = null;
              notice = null;
            }}>Import…</button
          >
        {/if}
      </div>
    {/if}
    {#if editing}
      <form class="pixerate-citation-source-form flex flex-col gap-1" data-citation-source-form="" onsubmit={save}>
        <label>
          Type
          <select name="type" bind:value={form.type}>
            {#each CITATION_SOURCE_TYPES as t (t.value)}
              <option value={t.value}>{t.label}</option>
            {/each}
          </select>
        </label>
        {#each fields as f (f.key)}
          <label>
            {f.label}
            {#if f.multiline}
              <textarea name={f.key} rows="2" placeholder={f.placeholder} bind:value={form[f.key]}></textarea>
            {:else}
              <input name={f.key} placeholder={f.placeholder} bind:value={form[f.key]} />
            {/if}
          </label>
        {/each}
        <div>
          <button type="submit" data-action="save">{editing.id ? "Save" : "Add"}</button>
          <button
            type="button"
            data-action="cancel"
            onclick={() => {
              editing = null;
              error = null;
            }}>Cancel</button
          >
        </div>
      </form>
    {/if}
    {#if importText != null}
      <div class="pixerate-citation-import flex flex-col gap-1" data-citation-import="">
        <textarea
          name="import"
          rows="6"
          aria-label="References to import"
          placeholder="Paste CSL-JSON, BibTeX or RIS from Zotero, Mendeley or EndNote"
          bind:value={importText}
        ></textarea>
        <div>
          <button type="button" data-action="run-import" disabled={!importText.trim()} onclick={runImport}>Import</button>
          <button
            type="button"
            data-action="cancel"
            onclick={() => {
              importText = null;
              error = null;
            }}>Cancel</button
          >
        </div>
      </div>
    {/if}
  </section>
{/if}
