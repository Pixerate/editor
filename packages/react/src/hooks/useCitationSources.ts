import { useMemo, useSyncExternalStore } from "react";
import type { Editor } from "@tiptap/core";
import { createCitationSourcesStore, type CitationSourcesSnapshot } from "@pixerate/editor";

export type { CitationSourceEntry, CitationSourcesSnapshot } from "@pixerate/editor";

/**
 * Subscribes to the document's citation sources (the counterpart of Svelte's
 * `createCitationSources`): each source with its bibliography entry and
 * citation count, the style, and whether the document can be changed.
 * Re-renders only when those change. Needs the citations extension
 * (`createRichTextPreset({ citations: true })`); `available` is false without it.
 */
export function useCitationSources(editor: Editor | null | undefined): CitationSourcesSnapshot {
  const store = useMemo(() => createCitationSourcesStore(editor), [editor]);
  return useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
