<script lang="ts">
  import type { Editor } from "@tiptap/core";
  import type { Snippet } from "svelte";
  import {
    CITATION_LOCATOR_LABELS,
    insertPickedCitation,
    previewCitation,
    searchCitationSources,
    type CitationStyleId,
    type CiteItem,
  } from "@pixerate/editor";
  import { createCitationSources } from "./citationSources.svelte.js";

  interface Props {
    editor?: Editor | null;
    /**
     * Range to replace, e.g. the `/cite` text a slash menu matched (the
     * `citation` item has `requires: "sources"`: show this picker, then insert).
     */
    range?: { from: number; to: number };
    /** Placeholder of the search box. */
    placeholder?: string;
    /** Focus the search box when shown. Defaults to `true`. */
    autoFocus?: boolean;
    /** Text shown when the document has no sources. */
    emptyText?: string;
    /** Custom empty state, rendered instead of `emptyText` (e.g. a link to the source manager). */
    empty?: Snippet;
    class?: string;
    /** Called after the citation is inserted, with what it cites. */
    onInsert?: (citation: { items: CiteItem[]; suppressAuthor: boolean }) => void;
    /** Called when the person cancels (Cancel or Escape). */
    onCancel?: () => void;
  }

  let {
    editor = null,
    range,
    placeholder = "Search sources",
    autoFocus = true,
    emptyText = "No sources yet. Add one in the source manager first.",
    empty,
    class: className = "flex flex-col gap-2 text-sm",
    onInsert,
    onCancel,
  }: Props = $props();

  let sources = $state.raw<ReturnType<typeof createCitationSources> | null>(null);
  $effect(() => {
    const instance = createCitationSources(editor);
    sources = instance;
    return () => instance.destroy();
  });

  const snapshot = $derived(sources?.current ?? { available: false, editable: false, style: "apa" as CitationStyleId, sources: [] });
  let query = $state("");
  let items = $state<CiteItem[]>([]);
  let suppressAuthor = $state(false);
  let search = $state<HTMLInputElement | null>(null);

  const matches = $derived(searchCitationSources(snapshot.sources, query));
  const chosen = $derived(new Set(items.map((it) => it.id)));
  const preview = $derived.by(() => {
    void snapshot;
    return previewCitation(editor, $state.snapshot(items), suppressAuthor);
  });

  $effect(() => {
    if (autoFocus && search) search.focus();
  });

  function toggle(id: string) {
    items = items.some((it) => it.id === id) ? items.filter((it) => it.id !== id) : [...items, { id }];
  }

  const describe = (id: string) => snapshot.sources.find((s) => s.id === id)?.description ?? id;

  function insert() {
    if (!editor || !items.length) return;
    const picked = $state.snapshot(items);
    if (insertPickedCitation(editor, picked, { suppressAuthor, range })) onInsert?.({ items: picked, suppressAuthor });
  }

  function onKeydown(event: KeyboardEvent) {
    if (event.key === "Escape") {
      event.preventDefault();
      onCancel?.();
    }
  }

  function onSearchKeydown(event: KeyboardEvent) {
    if (event.key === "Enter" && matches[0] && !items.length) {
      event.preventDefault();
      toggle(matches[0].id);
    }
  }
</script>

{#if snapshot.available}
  <div class={className} role="dialog" aria-label="Insert citation" tabindex="-1" data-citation-picker="" onkeydown={onKeydown}>
    {#if snapshot.sources.length === 0}
      <div class="pixerate-citation-picker-empty">
        {#if empty}{@render empty()}{:else}{emptyText}{/if}
      </div>
    {:else}
      <input type="search" aria-label="Search sources" {placeholder} bind:this={search} bind:value={query} onkeydown={onSearchKeydown} />
      <ul role="listbox" aria-multiselectable="true" aria-label="Sources" style="list-style: none; margin: 0; padding: 0;">
        {#each matches as s (s.id)}
          <li role="option" aria-selected={chosen.has(s.id)} data-source-id={s.id}>
            <button type="button" aria-pressed={chosen.has(s.id)} onclick={() => toggle(s.id)}>
              {s.description} <code>@{s.id}</code>
            </button>
          </li>
        {/each}
        {#if matches.length === 0}
          <li class="pixerate-citation-picker-none">No source matches “{query}”.</li>
        {/if}
      </ul>
    {/if}
    {#if items.length > 0}
      <div class="pixerate-citation-picker-items flex flex-col gap-1">
        {#each items as it (it.id)}
          <fieldset data-cite-item={it.id}>
            <legend>{describe(it.id)}</legend>
            <input aria-label="Prefix" placeholder="Prefix (see)" bind:value={it.prefix} />
            <select aria-label="Locator label" bind:value={it.label}>
              {#each CITATION_LOCATOR_LABELS as label (label)}
                <option value={label}>{label}</option>
              {/each}
            </select>
            <input aria-label="Locator" placeholder="4 or 12-14" bind:value={it.locator} />
            <input aria-label="Suffix" placeholder="Suffix" bind:value={it.suffix} />
            <button type="button" aria-label="Don't cite {it.id}" onclick={() => toggle(it.id)}>×</button>
          </fieldset>
        {/each}
        <label>
          <input type="checkbox" bind:checked={suppressAuthor} /> Leave out the author (the sentence names them)
        </label>
        <div class="pixerate-citation-preview" aria-live="polite" data-citation-preview="">{preview}</div>
      </div>
    {/if}
    <div class="pixerate-citation-picker-actions">
      <button type="button" data-action="insert" disabled={!items.length || !snapshot.editable} onclick={insert}>Insert citation</button>
      {#if onCancel}
        <button type="button" data-action="cancel" onclick={onCancel}>Cancel</button>
      {/if}
    </div>
  </div>
{/if}
